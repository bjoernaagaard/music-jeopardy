package server

import (
	"context"
	"net/http"
	"sync"

	"github.com/coder/websocket"
)

// socketSession describes one WebSocket endpoint: its client role, origin policy, and first message.
type socketSession struct {
	role         clientRole
	readLimit    int64
	initialState func() any
}

// serveClientSocket accepts a WebSocket, registers it with the broadcast hub, sends the initial
// state, and runs readLoop until the socket closes; the write pump stops before it returns.
func (s *Server) serveClientSocket(w http.ResponseWriter, r *http.Request, spec socketSession, readLoop func(ctx context.Context, conn *websocket.Conn, c *client)) {
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer conn.CloseNow() //nolint:errcheck // best-effort cleanup on exit
	if spec.readLimit > 0 {
		conn.SetReadLimit(spec.readLimit)
	}

	ctx, cancel := context.WithCancel(context.WithoutCancel(r.Context()))
	defer cancel()

	c := s.hub.register(spec.role)
	defer s.hub.unregister(c)

	var wg sync.WaitGroup
	wg.Go(func() { writePump(ctx, conn, c) })
	defer func() {
		cancel()
		wg.Wait()
	}()

	s.hub.sendOne(c, "state", spec.initialState())
	readLoop(ctx, conn, c)
}

// handleBoardWS streams projector board state; the board never sends commands.
func (s *Server) handleBoardWS(w http.ResponseWriter, r *http.Request) {
	spec := socketSession{role: roleBoard, initialState: func() any { return s.engine.BoardSnapshot() }}
	s.serveClientSocket(w, r, spec, func(ctx context.Context, conn *websocket.Conn, _ *client) {
		for {
			if _, _, err := conn.Read(ctx); err != nil {
				return
			}
		}
	})
}
