package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/coder/websocket"

	"github.com/bjoernaagaard/music-jeopardy/internal/quiz"
)

// playerMessage is one JSON message from a phone buzzer WebSocket.
type playerMessage struct {
	Type       string      `json:"type"`
	TeamID     quiz.TeamID `json:"team_id,omitempty"`
	Name       string      `json:"name,omitempty"`
	T1         float64     `json:"t1,omitzero"`
	RTTMs      float64     `json:"rtt_ms,omitzero"`
	RaceID     int64       `json:"race_id,omitzero"`
	ReactionMs *float64    `json:"reaction_ms,omitempty"`
}

type pongPayload struct {
	T1       float64 `json:"t1"`
	ServerMs int64   `json:"server_ms"`
}

type joinedPayload struct {
	Team quiz.Team `json:"team"`
}

// handlePlayerWS streams spoiler-free player state to a phone and applies its join, ping, and buzz messages.
func (s *Server) handlePlayerWS(w http.ResponseWriter, r *http.Request) {
	spec := socketSession{
		role:         rolePlayer,
		readLimit:    4096,
		initialState: func() any { return s.engine.PlayerSnapshot("") },
	}
	s.serveClientSocket(w, r, spec, func(ctx context.Context, conn *websocket.Conn, c *client) {
		for {
			_, data, err := conn.Read(ctx)
			if err != nil {
				if !errors.Is(err, io.EOF) && websocket.CloseStatus(err) == -1 {
					s.logger.DebugContext(ctx, "player websocket closed", "err", err)
				}
				return
			}
			var msg playerMessage
			if err := json.Unmarshal(data, &msg); err != nil {
				continue
			}
			s.handlePlayerMessage(c, msg)
		}
	})
}

func (s *Server) handlePlayerMessage(c *client, msg playerMessage) {
	switch msg.Type {
	case "ping":
		s.hub.sendOne(c, "pong", pongPayload{
			T1:       msg.T1,
			ServerMs: time.Now().UnixMilli(),
		})
	case "rtt":
		tid := s.hub.playerTeamID(c)
		if tid == "" {
			return
		}
		s.engine.UpdateTeamRTT(tid, time.Duration(msg.RTTMs*float64(time.Millisecond)))
	case "join":
		team, err := s.engine.JoinTeam(msg.TeamID, msg.Name)
		if errors.Is(err, quiz.ErrTeamRemoved) {
			s.hub.sendOne(c, "team_removed", struct{}{})
			return
		}
		if err != nil {
			s.hub.sendOne(c, "error", map[string]string{"message": err.Error()})
			return
		}
		s.hub.bindPlayer(c, team.ID)
		s.hub.sendOne(c, "joined", joinedPayload{Team: team})
		s.hub.broadcastAll()
	case "buzz":
		tid := s.hub.playerTeamID(c)
		if tid == "" {
			return
		}
		var reported time.Duration
		hasReported := false
		if msg.ReactionMs != nil && *msg.ReactionMs >= 0 {
			reported = time.Duration(*msg.ReactionMs * float64(time.Millisecond))
			hasReported = true
		}
		outcome, raceID := s.engine.Buzz(tid, msg.RaceID, reported, hasReported)
		if !outcome.Accepted {
			return
		}
		if outcome.StartWindow {
			s.hub.scheduleRaceFinalize(raceID, outcome.WindowDuration)
		}
		s.hub.broadcastAll()
	}
}
