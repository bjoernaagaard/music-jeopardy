package server

import (
	"context"
	"encoding/json"
	"log/slog"
	"sync"
	"time"

	"github.com/coder/websocket"

	"github.com/bjoernaagaard/music-jeopardy/internal/quiz"
)

type clientRole int

const (
	roleBoard clientRole = iota + 1
	roleHost
	rolePlayer
)

type client struct {
	role   clientRole
	teamID quiz.TeamID
	send   chan []byte
}

// broadcastHub fans out real-time quiz state snapshots to connected boards, hosts, and players.
type broadcastHub struct {
	engine *quiz.Engine
	logger *slog.Logger

	mu      sync.Mutex
	clients map[*client]struct{}
}

// newBroadcastHub constructs a broadcastHub backed by engine.
func newBroadcastHub(engine *quiz.Engine, logger *slog.Logger) *broadcastHub {
	return &broadcastHub{
		engine:  engine,
		logger:  logger,
		clients: make(map[*client]struct{}),
	}
}

func (h *broadcastHub) register(role clientRole) *client {
	c := &client{
		role: role,
		send: make(chan []byte, 16),
	}
	h.mu.Lock()
	h.clients[c] = struct{}{}
	h.mu.Unlock()
	return c
}

func (h *broadcastHub) unregister(c *client) {
	h.mu.Lock()
	teamID := c.teamID
	_, exists := h.clients[c]
	if exists {
		delete(h.clients, c)
		close(c.send)
	}
	h.mu.Unlock()

	if exists && c.role == rolePlayer && teamID != "" {
		h.engine.SetTeamConnected(teamID, -1)
		h.broadcastAll()
	}
}

func (h *broadcastHub) bindPlayer(c *client, teamID quiz.TeamID) {
	h.mu.Lock()
	prev := c.teamID
	c.teamID = teamID
	h.mu.Unlock()

	if prev != "" && prev != teamID {
		h.engine.SetTeamConnected(prev, -1)
	}
	if prev != teamID {
		h.engine.SetTeamConnected(teamID, 1)
	}
}

// dropTeam unbinds every phone on teamID and tells it the team is gone, so it forgets its saved team.
func (h *broadcastHub) dropTeam(teamID quiz.TeamID) {
	h.mu.Lock()
	var dropped []*client
	for c := range h.clients {
		if c.role == rolePlayer && c.teamID == teamID {
			c.teamID = ""
			dropped = append(dropped, c)
		}
	}
	h.mu.Unlock()
	for _, c := range dropped {
		h.sendOne(c, "team_removed", struct{}{})
	}
}

func (h *broadcastHub) playerTeamID(c *client) quiz.TeamID {
	h.mu.Lock()
	defer h.mu.Unlock()
	return c.teamID
}

// broadcastAll pushes fresh role-scoped snapshots to every connected client.
func (h *broadcastHub) broadcastAll() {
	boardMsg, err := marshalEnvelope("state", h.engine.BoardSnapshot())
	if err != nil {
		h.logger.Error("marshal board snapshot", "err", err)
		return
	}
	hostMsg, err := marshalEnvelope("state", h.engine.HostSnapshot())
	if err != nil {
		h.logger.Error("marshal host snapshot", "err", err)
		return
	}

	h.mu.Lock()
	snapshot := make([]*client, 0, len(h.clients))
	playerTeams := make(map[*client]quiz.TeamID)
	for c := range h.clients {
		snapshot = append(snapshot, c)
		if c.role == rolePlayer {
			playerTeams[c] = c.teamID
		}
	}
	h.mu.Unlock()

	playerCache := make(map[quiz.TeamID][]byte)
	for _, c := range snapshot {
		var payload []byte
		switch c.role {
		case roleBoard:
			payload = boardMsg
		case roleHost:
			payload = hostMsg
		case rolePlayer:
			tid := playerTeams[c]
			cached, ok := playerCache[tid]
			if !ok {
				b, merr := marshalEnvelope("state", h.engine.PlayerSnapshot(tid))
				if merr != nil {
					h.logger.Error("marshal player snapshot", "err", merr)
					continue
				}
				cached = b
				playerCache[tid] = cached
			}
			payload = cached
		}
		h.tryEnqueue(c, payload)
	}
}

// sendOne sends a single JSON envelope to one client without blocking.
func (h *broadcastHub) sendOne(c *client, msgType string, data any) {
	payload, err := marshalEnvelope(msgType, data)
	if err != nil {
		h.logger.Error("marshal message", "type", msgType, "err", err)
		return
	}
	h.tryEnqueue(c, payload)
}

func (h *broadcastHub) tryEnqueue(c *client, payload []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, ok := h.clients[c]; !ok {
		return
	}
	select {
	case c.send <- payload:
	default:
		// Drop oldest unread state so live buzzers never stall behind a slow socket.
		select {
		case <-c.send:
		default:
		}
		select {
		case c.send <- payload:
		default:
		}
	}
}

// scheduleRaceFinalize schedules winner lock-in after window, then starts the answer countdown timer.
func (h *broadcastHub) scheduleRaceFinalize(raceID int64, window time.Duration) {
	time.AfterFunc(window, func() {
		if seq, duration, ok := h.engine.FinalizeRace(raceID); ok {
			h.scheduleAnswerExpire(seq, duration)
			h.broadcastAll()
		}
	})
}

// scheduleLeadInStart starts clue audio and buzzers when the pre-track lead-in finishes.
func (h *broadcastHub) scheduleLeadInStart(seq int64, duration time.Duration) {
	time.AfterFunc(duration, func() {
		if h.engine.StartCluePlayback(seq) {
			h.broadcastAll()
		}
	})
}

// scheduleAnswerExpire marks the post-buzz answer timer expired after duration.
func (h *broadcastHub) scheduleAnswerExpire(seq int64, duration time.Duration) {
	time.AfterFunc(duration, func() {
		if h.engine.ExpireAnswerTimer(seq) {
			h.broadcastAll()
		}
	})
}

func writePump(ctx context.Context, conn *websocket.Conn, c *client) {
	for {
		select {
		case <-ctx.Done():
			return
		case msg, ok := <-c.send:
			if !ok {
				return
			}
			writeCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
			err := conn.Write(writeCtx, websocket.MessageText, msg)
			cancel()
			if err != nil {
				return
			}
		}
	}
}

type wsEnvelope struct {
	Type string `json:"type"`
	Data any    `json:"data"`
}

func marshalEnvelope(msgType string, data any) ([]byte, error) {
	return json.Marshal(wsEnvelope{Type: msgType, Data: data})
}
