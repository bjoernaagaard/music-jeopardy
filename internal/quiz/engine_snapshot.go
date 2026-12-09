package quiz

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"
)

// BoardSnapshot returns a projector-safe snapshot (answers hidden until PhaseAnswer).
func (e *Engine) BoardSnapshot() Snapshot {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.snapshotLocked(false)
}

// HostSnapshot returns the full host snapshot including answers.
func (e *Engine) HostSnapshot() Snapshot {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.snapshotLocked(true)
}

// PlayerSnapshot returns a tailored, spoiler-free snapshot for a single team.
func (e *Engine) PlayerSnapshot(id TeamID) PlayerSnapshot {
	e.mu.Lock()
	defer e.mu.Unlock()

	ps := PlayerSnapshot{
		Title:       e.board.Title,
		Phase:       e.phase,
		BuzzerState: BuzzerStateStandby,
		Teams:       e.sortedTeamsLocked(),
		LobbyLocked: e.lobbyLocked,
		Timer:       e.timerStateLocked(),
	}

	if t, ok := e.teams[id]; ok {
		copyTeam := *t
		ps.Team = &copyTeam
	}

	if clue, ok := e.board.ClueByID(e.activeClueID); ok && (e.phase == PhaseClue || e.phase == PhaseAnswer) {
		ps.Category = clue.Category
		ps.Points = clue.Points
		ps.Prompt = clue.Prompt
		if e.phase == PhaseAnswer {
			ps.Answer = clue.Answer
		}
	}

	e.fillPlayerRaceLocked(&ps, id)
	if e.phase == PhaseClue && e.activeClueID != "" {
		ps.BuzzerState = e.playerBuzzerStateLocked(id)
	}

	return ps
}

// fillPlayerRaceLocked copies the current buzz race winner and the team's own place into ps.
func (e *Engine) fillPlayerRaceLocked(ps *PlayerSnapshot, id TeamID) {
	if e.race == nil {
		return
	}
	ps.RaceID = e.race.ID
	if w, ok := e.race.Winner(); ok {
		ps.WinnerName = w.TeamName
		ps.WinnerColor = w.Color
	}
	for _, entry := range e.race.Entries() {
		if entry.TeamID == id {
			ps.OwnPlace = entry.Place
			ps.OwnFairMs = entry.FairMs
			ps.OwnMarginMs = entry.MarginMs
			return
		}
	}
}

// playerBuzzerStateLocked decides what one team's phone buzzer shows while a clue is open.
func (e *Engine) playerBuzzerStateLocked(id TeamID) BuzzerState {
	switch {
	case e.wrongTeams[id]:
		return BuzzerStateWrong
	case e.race != nil && e.race.Decided:
		if w, ok := e.race.Winner(); ok && w.TeamID == id {
			return BuzzerStateWinner
		}
		return BuzzerStateLocked
	case e.buzzersArmed:
		return BuzzerStateArmed
	default:
		return BuzzerStateStandby
	}
}

// publicClueLocked converts a board clue to its wire form; the answer is included only when withAnswer.
func (e *Engine) publicClueLocked(c Clue, withAnswer bool) PublicClue {
	pc := PublicClue{
		ID:          c.ID,
		Category:    c.Category,
		Points:      c.Points,
		Prompt:      c.Prompt,
		Clip:        c.Clip,
		DailyDouble: c.DailyDouble,
		Used:        e.usedClues[c.ID],
	}
	if withAnswer {
		pc.Answer = c.Answer
		pc.AnswerClip = c.AnswerClip
		pc.AnswerImage = c.AnswerImage
	}
	return pc
}

func (e *Engine) snapshotLocked(includeAnswers bool) Snapshot {
	cats := make([]PublicCategory, len(e.board.Categories))
	for ci, cat := range e.board.Categories {
		clues := make([]PublicClue, len(cat.Clues))
		for ri, c := range cat.Clues {
			clues[ri] = e.publicClueLocked(c, includeAnswers)
		}
		cats[ci] = PublicCategory{Name: cat.Name, Clues: clues}
	}

	var active *PublicClue
	if c, ok := e.board.ClueByID(e.activeClueID); ok && (e.phase == PhaseClue || e.phase == PhaseAnswer) {
		pc := e.publicClueLocked(c, includeAnswers || e.phase == PhaseAnswer)
		active = &pc
	}

	var winner *BuzzEntry
	entries := []BuzzEntry{}
	var raceID int64
	if e.race != nil {
		raceID = e.race.ID
		entries = e.race.Entries()
		if w, ok := e.race.Winner(); ok {
			winner = &w
		}
	}

	wrong := slices.Sorted(maps.Keys(e.wrongTeams))
	if wrong == nil {
		wrong = []TeamID{}
	}

	return Snapshot{
		Title:         e.board.Title,
		Subtitle:      e.board.Subtitle,
		PublicURL:     e.publicURL,
		Phase:         e.phase,
		LobbyLocked:   e.lobbyLocked,
		AutoArm:       e.autoArm,
		DeductOnWrong: e.deductOnWrong,
		BuzzersArmed:  e.buzzersArmed,
		RaceID:        raceID,
		Categories:    cats,
		Warmup:        e.publicWarmupLocked(includeAnswers),
		Interludes:    e.interludesLocked(),
		Interlude:     e.activeInterludeLocked(),
		ActiveClue:    active,
		Audio:         e.audio,
		Teams:         e.sortedTeamsLocked(),
		Winner:        winner,
		RaceEntries:   entries,
		WrongTeams:    wrong,
		Timer:         e.timerStateLocked(),
	}
}

// publicWarmupLocked returns the practice clue's wire form, or nil when quiz.json has none.
func (e *Engine) publicWarmupLocked(withAnswer bool) *PublicClue {
	if e.board.Warmup == nil {
		return nil
	}
	pc := e.publicClueLocked(*e.board.Warmup, withAnswer)
	return &pc
}

// interludesLocked lists the break videos, never nil so the wire field is always an array.
func (e *Engine) interludesLocked() []Interlude {
	if len(e.board.Interludes) == 0 {
		return []Interlude{}
	}
	return slices.Clone(e.board.Interludes)
}

// activeInterludeLocked returns the break video on the projector, or nil outside PhaseInterlude.
func (e *Engine) activeInterludeLocked() *Interlude {
	it, ok := e.board.InterludeByID(e.interludeID)
	if !ok || e.phase != PhaseInterlude {
		return nil
	}
	return &it
}

func (e *Engine) timerStateLocked() *TimerState {
	if e.timerKind == "" {
		return nil
	}
	remaining := int64(0)
	if !e.timerExpired {
		remaining = max(e.timerEndsAt.Sub(e.now()).Milliseconds(), 0)
	}
	return &TimerState{
		Kind:        e.timerKind,
		Seq:         e.timerSeq,
		DurationMs:  e.timerDuration.Milliseconds(),
		RemainingMs: remaining,
		Expired:     e.timerExpired,
	}
}

func (e *Engine) sortedTeamsLocked() []Team {
	teams := make([]Team, 0, len(e.teams))
	for _, t := range e.teams {
		teams = append(teams, *t)
	}
	slices.SortFunc(teams, func(a, b Team) int {
		if c := cmp.Compare(b.Score, a.Score); c != 0 {
			return c
		}
		if c := a.JoinedAt.Compare(b.JoinedAt); c != 0 {
			return c
		}
		return cmp.Compare(a.ID, b.ID)
	})
	return teams
}

func (e *Engine) loadState() error {
	if e.statePath == "" {
		return nil
	}
	data, err := os.ReadFile(e.statePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	var st persistedState
	if err := json.Unmarshal(data, &st); err != nil {
		return fmt.Errorf("parse state %s: %w", e.statePath, err)
	}
	for _, t := range st.Teams {
		t.Connected = false
		t.connCount = 0
		copyTeam := t
		e.teams[t.ID] = &copyTeam
	}
	for _, id := range st.UsedClues {
		e.usedClues[id] = true
	}
	return nil
}

func (e *Engine) persistStateLocked() {
	if err := e.saveStateLocked(); err != nil {
		e.logger.Error("persist quiz state", "path", e.statePath, "err", err)
	}
}

func (e *Engine) saveStateLocked() error {
	if e.statePath == "" {
		return nil
	}
	st := persistedState{
		Teams:     e.sortedTeamsLocked(),
		UsedClues: slices.Sorted(maps.Keys(e.usedClues)),
	}
	data, err := json.MarshalIndent(st, "", "  ")
	if err != nil {
		return err
	}
	return writeFileAtomic(e.statePath, data)
}

func writeFileAtomic(path string, data []byte) (err error) {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return err
	}
	tmp := path + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600) //nolint:gosec // G304: state file temp path beside configured statePath
	if err != nil {
		return err
	}
	defer func() {
		if cerr := f.Close(); cerr != nil {
			err = errors.Join(err, cerr)
		}
		if err != nil {
			if rerr := os.Remove(tmp); rerr != nil && !errors.Is(rerr, os.ErrNotExist) {
				err = errors.Join(err, rerr)
			}
		}
	}()
	if _, err = f.Write(data); err != nil {
		return err
	}
	if err = f.Sync(); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}
