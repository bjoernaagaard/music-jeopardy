package server

import (
	"context"
	"fmt"
	"net/http"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"github.com/bjoernaagaard/music-jeopardy/internal/quiz"
)

// hostCommand is one JSON command from the host console WebSocket.
type hostCommand struct {
	Type   string      `json:"type"`
	Phase  string      `json:"phase,omitempty"`
	ClueID quiz.ClueID `json:"clue_id,omitempty"`
	Action string      `json:"action,omitempty"`
	Source string      `json:"source,omitempty"`
	TeamID quiz.TeamID `json:"team_id,omitempty"`
	Team   *quiz.Team  `json:"team,omitempty"`
	Delta  int         `json:"delta,omitzero"`
	Deduct *bool       `json:"deduct,omitempty"`
	Value  bool        `json:"value,omitzero"`
	// InterludeID names the break video for show_interlude.
	InterludeID string `json:"interlude_id,omitempty"`
}

// handleHostWS streams host console state and applies host commands, broadcasting after each.
func (s *Server) handleHostWS(w http.ResponseWriter, r *http.Request) {
	spec := socketSession{role: roleHost, initialState: func() any { return s.engine.HostSnapshot() }}
	s.serveClientSocket(w, r, spec, func(ctx context.Context, conn *websocket.Conn, c *client) {
		for {
			var cmd hostCommand
			if err := wsjson.Read(ctx, conn, &cmd); err != nil {
				return
			}
			if err := s.applyHostCommand(c, cmd); err != nil {
				s.hub.sendOne(c, "error", map[string]string{"message": err.Error()})
				continue
			}
			s.hub.broadcastAll()
		}
	})
}

// applyHostCommand routes one host console command to the round, team, or setting handler.
func (s *Server) applyHostCommand(c *client, cmd hostCommand) error {
	if handled, err := s.applyRoundCommand(cmd); handled {
		return err
	}
	if handled, err := s.applyInterludeCommand(cmd); handled {
		return err
	}
	if s.applyTeamCommand(c, cmd) {
		return nil
	}
	if handled, err := s.applySettingCommand(cmd); handled {
		return err
	}
	return fmt.Errorf("unknown host command %q", cmd.Type)
}

// applyRoundCommand handles host commands that move the current clue round forward.
func (s *Server) applyRoundCommand(cmd hostCommand) (bool, error) {
	switch cmd.Type {
	case "set_phase":
		switch cmd.Phase {
		case "lobby":
			s.engine.SetPhase(quiz.PhaseLobby)
		case "board":
			s.engine.SetPhase(quiz.PhaseBoard)
		}
	case "select_clue":
		seq, duration, err := s.engine.SelectClue(cmd.ClueID)
		if err != nil {
			return true, err
		}
		s.hub.scheduleLeadInStart(seq, duration)
		return true, nil
	case "start_clue":
		s.engine.StartCluePlayback(0)
	case "arm":
		s.engine.ArmBuzzers()
	case "lock":
		s.engine.LockBuzzers()
	case "audio":
		switch cmd.Action {
		case "play":
			s.engine.ControlAudio(quiz.AudioActionPlay, cmd.Source)
		case "pause":
			s.engine.ControlAudio(quiz.AudioActionPause, cmd.Source)
		case "restart":
			s.engine.ControlAudio(quiz.AudioActionRestart, cmd.Source)
		}
	case "reveal":
		s.engine.RevealAnswer()
	case "back":
		s.engine.BackToBoard()
	default:
		return false, nil
	}
	return true, nil
}

// applyInterludeCommand shows or closes a break video on the projector.
func (s *Server) applyInterludeCommand(cmd hostCommand) (bool, error) {
	switch cmd.Type {
	case "show_interlude":
		return true, s.engine.ShowInterlude(cmd.InterludeID)
	case "hide_interlude":
		s.engine.HideInterlude()
		return true, nil
	default:
		return false, nil
	}
}

// applyTeamCommand handles host commands that judge, score, remove, or restore a team.
func (s *Server) applyTeamCommand(c *client, cmd hostCommand) bool {
	switch cmd.Type {
	case "correct":
		s.engine.JudgeCorrect(cmd.TeamID)
	case "wrong":
		s.engine.JudgeWrong(cmd.TeamID, cmd.Deduct)
	case "adjust_score":
		s.engine.AdjustScore(cmd.TeamID, cmd.Delta)
	case "remove_team":
		if removed, ok := s.engine.RemoveTeam(cmd.TeamID); ok {
			s.hub.dropTeam(removed.ID)
			s.hub.sendOne(c, "team_removed", removed)
		}
	case "restore_team":
		if cmd.Team != nil {
			s.engine.RestoreTeam(*cmd.Team)
		}
	default:
		return false
	}
	return true
}

// applySettingCommand handles host commands that toggle game settings, reload the quiz, or reset.
func (s *Server) applySettingCommand(cmd hostCommand) (bool, error) {
	switch cmd.Type {
	case "lobby_lock":
		s.engine.SetLobbyLocked(cmd.Value)
	case "auto_arm":
		s.engine.SetAutoArm(cmd.Value)
	case "deduct_on_wrong":
		s.engine.SetDeductOnWrong(cmd.Value)
	case "reload_quiz":
		return true, s.engine.ReloadBoard()
	case "reset_game":
		s.engine.ResetGame()
	default:
		return false, nil
	}
	return true, nil
}
