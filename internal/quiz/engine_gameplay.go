package quiz

import (
	"cmp"
	"strings"
	"time"
)

const (
	// LeadInDuration is the pre-track countdown before starting audio and opening buzzers.
	LeadInDuration = 3 * time.Second
	// AnswerDuration is the official Jeopardy! response countdown after a team buzzes first.
	AnswerDuration = 5 * time.Second
)

// SetPhase switches between lobby and board views cleanly.
func (e *Engine) SetPhase(phase Phase) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if phase == PhaseLobby || phase == PhaseBoard {
		e.clearActiveClueLocked()
		e.interludeID = ""
		e.phase = phase
	}
}

// ShowInterlude stops any clue and plays the break video id full screen on the projector.
func (e *Engine) ShowInterlude(id string) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	if _, ok := e.board.InterludeByID(id); !ok {
		return ErrInterludeNotFound
	}
	if e.phase != PhaseInterlude {
		e.interludeReturn = PhaseBoard
		if e.phase == PhaseLobby || e.board.IsWarmup(e.activeClueID) {
			e.interludeReturn = PhaseLobby
		}
	}
	e.clearActiveClueLocked()
	e.interludeID = id
	e.phase = PhaseInterlude
	return nil
}

// HideInterlude closes the break video and returns the projector to the lobby or board it came from.
func (e *Engine) HideInterlude() {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.closeInterludeLocked()
}

func (e *Engine) closeInterludeLocked() {
	if e.phase != PhaseInterlude {
		return
	}
	e.interludeID = ""
	e.phase = cmp.Or(e.interludeReturn, PhaseBoard)
}

// SetLobbyLocked toggles whether new teams may join.
func (e *Engine) SetLobbyLocked(locked bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.lobbyLocked = locked
}

// SetAutoArm toggles whether opening a clue automatically arms buzzers.
func (e *Engine) SetAutoArm(autoArm bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.autoArm = autoArm
}

// SelectClue opens a board tile and starts the 3-second lead-in countdown before playback and buzzing.
func (e *Engine) SelectClue(id ClueID) (int64, time.Duration, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	clue, ok := e.board.ClueByID(id)
	if !ok {
		return 0, 0, ErrClueNotFound
	}
	e.activeClueID = clue.ID
	e.phase = PhaseClue
	clear(e.wrongTeams)
	e.race = nil
	e.buzzersArmed = false

	e.audio.Seq++
	e.audio.Clip = clue.Clip
	e.audio.Playing = false
	e.audio.Action = AudioActionIdle

	seq := e.startTimerLocked(TimerKindLeadIn, LeadInDuration)
	return seq, LeadInDuration, nil
}

// StartCluePlayback ends the lead-in countdown, starts the clip if present, and auto-arms buzzers.
// Pass expectedSeq == 0 for a host-initiated immediate start.
func (e *Engine) StartCluePlayback(expectedSeq int64) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.phase != PhaseClue || e.activeClueID == "" || e.timerKind != TimerKindLeadIn {
		return false
	}
	if expectedSeq != 0 && e.timerSeq != expectedSeq {
		return false
	}
	e.clearTimerLocked()
	if e.audio.Clip != "" {
		e.audio.Seq++
		e.audio.Playing = true
		e.audio.Action = AudioActionRestart
	}
	if e.autoArm {
		e.armBuzzersLocked()
	}
	return true
}

// ExpireAnswerTimer marks the active post-buzz answer timer as expired without auto-judging.
func (e *Engine) ExpireAnswerTimer(expectedSeq int64) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.phase != PhaseClue || e.timerKind != TimerKindAnswer || e.timerSeq != expectedSeq || e.timerExpired {
		return false
	}
	e.timerExpired = true
	return true
}

// ArmBuzzers opens a new buzzer race on the active clue.
func (e *Engine) ArmBuzzers() {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.phase != PhaseClue || e.activeClueID == "" {
		return
	}
	e.clearTimerLocked()
	e.armBuzzersLocked()
}

// LockBuzzers disables buzzing without leaving the clue.
func (e *Engine) LockBuzzers() {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.buzzersArmed = false
}

// ControlAudio sends a play, pause, or restart command to the projector.
// When source is "clue" or "answer", it switches the active clip first (answer clips require PhaseAnswer).
func (e *Engine) ControlAudio(action AudioAction, source string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if source != "" && !e.switchAudioSourceLocked(source) {
		return
	}
	if e.audio.Clip == "" {
		return
	}
	if e.timerKind == TimerKindLeadIn && (action == AudioActionPlay || action == AudioActionRestart) {
		e.clearTimerLocked()
	}
	e.audio.Seq++
	e.audio.Action = action
	switch action {
	case AudioActionPlay, AudioActionRestart:
		e.audio.Playing = true
	case AudioActionPause, AudioActionIdle:
		e.audio.Playing = false
	}
}

func (e *Engine) switchAudioSourceLocked(source string) bool {
	clue, ok := e.board.ClueByID(e.activeClueID)
	if !ok {
		return false
	}
	switch source {
	case "answer":
		if e.phase != PhaseAnswer || clue.AnswerClip == "" {
			return false
		}
		e.audio.Clip = clue.AnswerClip
		return true
	case "clue":
		if clue.Clip == "" {
			return false
		}
		e.audio.Clip = clue.Clip
		return true
	default:
		return false
	}
}

// Buzz processes a smartphone buzz press and returns whether a collection window should be scheduled.
func (e *Engine) Buzz(id TeamID, raceID int64, reportedReaction time.Duration, hasReported bool) (BuzzOutcome, int64) {
	e.mu.Lock()
	defer e.mu.Unlock()

	if e.phase != PhaseClue || e.race == nil || e.race.ID != raceID {
		return BuzzOutcome{}, 0
	}
	if !e.buzzersArmed && !e.race.Decided {
		return BuzzOutcome{}, 0
	}
	if e.wrongTeams[id] {
		return BuzzOutcome{}, 0
	}
	team, ok := e.teams[id]
	if !ok {
		return BuzzOutcome{}, 0
	}

	outcome := e.race.Record(*team, e.now(), reportedReaction, hasReported, team.minRTT)
	return outcome, e.race.ID
}

// FinalizeRace locks in the winner for raceID, pauses projector audio, and starts the 5-second answer timer.
func (e *Engine) FinalizeRace(raceID int64) (int64, time.Duration, bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.race == nil || e.race.ID != raceID {
		return 0, 0, false
	}
	_, newlyDecided := e.race.Finalize()
	if !newlyDecided {
		return 0, 0, false
	}
	e.buzzersArmed = false
	if e.audio.Clip != "" && e.audio.Playing {
		e.audio.Seq++
		e.audio.Action = AudioActionPause
		e.audio.Playing = false
	}
	seq := e.startTimerLocked(TimerKindAnswer, AnswerDuration)
	return seq, AnswerDuration, true
}

// JudgeCorrect awards points to the current winner (or specified team), marks the tile used, and reveals the answer.
func (e *Engine) JudgeCorrect(teamID TeamID) {
	e.mu.Lock()
	defer e.mu.Unlock()
	clue, ok := e.board.ClueByID(e.activeClueID)
	if !ok {
		return
	}
	if teamID == "" && e.race != nil {
		if w, has := e.race.Winner(); has {
			teamID = w.TeamID
		}
	}
	if t, ok := e.teams[teamID]; ok {
		t.Score += clue.Points
	}
	e.enterAnswerPhaseLocked(clue)
	e.persistStateLocked()
}

// JudgeWrong locks out the answering team for this clue, optionally deducts points, and either resumes for remaining teams
// or pauses and waits for the host to reveal if every team is now locked out.
func (e *Engine) JudgeWrong(teamID TeamID, deductOverride *bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	clue, ok := e.board.ClueByID(e.activeClueID)
	if !ok {
		return
	}
	deduct := e.deductOnWrong
	if deductOverride != nil {
		deduct = *deductOverride
	}
	if teamID == "" && e.race != nil {
		if w, has := e.race.Winner(); has {
			teamID = w.TeamID
		}
	}
	if t, ok := e.teams[teamID]; ok {
		e.wrongTeams[t.ID] = true
		if deduct {
			t.Score -= clue.Points
		}
	}
	e.clearTimerLocked()
	if e.hasEligibleTeamLocked() {
		if e.audio.Clip != "" {
			e.audio.Seq++
			e.audio.Action = AudioActionPlay
			e.audio.Playing = true
		}
		e.armBuzzersLocked()
	} else {
		e.buzzersArmed = false
		e.race = nil
		if e.audio.Clip != "" && e.audio.Playing {
			e.audio.Seq++
			e.audio.Action = AudioActionPause
			e.audio.Playing = false
		}
	}
	e.persistStateLocked()
}

// RevealAnswer marks the active clue as used, enters the answer reveal phase, and starts any answer clip.
func (e *Engine) RevealAnswer() {
	e.mu.Lock()
	defer e.mu.Unlock()
	clue, ok := e.board.ClueByID(e.activeClueID)
	if !ok {
		return
	}
	e.enterAnswerPhaseLocked(clue)
	e.persistStateLocked()
}

func (e *Engine) enterAnswerPhaseLocked(clue Clue) {
	if !e.board.IsWarmup(clue.ID) {
		e.usedClues[clue.ID] = true
	}
	e.buzzersArmed = false
	e.clearTimerLocked()
	e.phase = PhaseAnswer
	if clue.AnswerClip != "" {
		e.audio.Seq++
		e.audio.Clip = clue.AnswerClip
		e.audio.Playing = true
		e.audio.Action = AudioActionRestart
		return
	}
	if e.audio.Clip != "" && e.audio.Playing {
		e.audio.Seq++
		e.audio.Action = AudioActionPause
		e.audio.Playing = false
	}
}

// BackToBoard closes the active clue and returns to the Jeopardy board, or to the lobby after the practice clue.
// During a break video it closes the video instead.
func (e *Engine) BackToBoard() {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.phase == PhaseInterlude {
		e.closeInterludeLocked()
		return
	}
	next := PhaseBoard
	if e.board.IsWarmup(e.activeClueID) {
		next = PhaseLobby
	}
	e.clearActiveClueLocked()
	e.phase = next
}

// AdjustScore adds delta to a team's score.
func (e *Engine) AdjustScore(id TeamID, delta int) {
	e.mu.Lock()
	defer e.mu.Unlock()
	t, ok := e.teams[id]
	if !ok {
		return
	}
	t.Score += delta
	e.persistStateLocked()
}

// RemoveTeam removes a team from the roster and returns the removed snapshot for undo.
func (e *Engine) RemoveTeam(id TeamID) (Team, bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	t, ok := e.teams[id]
	if !ok {
		return Team{}, false
	}
	removed := *t
	delete(e.teams, id)
	delete(e.wrongTeams, id)
	e.persistStateLocked()
	return removed, true
}

// RestoreTeam restores a previously removed team (preserving ID, color, and score).
func (e *Engine) RestoreTeam(team Team) {
	if team.ID == "" || strings.TrimSpace(team.Name) == "" {
		return
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if _, exists := e.teams[team.ID]; exists {
		return
	}
	if team.Color == "" {
		team.Color = teamPalette[len(e.teams)%len(teamPalette)]
	}
	if team.JoinedAt.IsZero() {
		team.JoinedAt = e.now().UTC()
	}
	copyTeam := team
	copyTeam.Connected = false
	copyTeam.connCount = 0
	e.teams[team.ID] = &copyTeam
	e.persistStateLocked()
}

// ResetGame clears scores and completed tiles while keeping connected teams in the room.
func (e *Engine) ResetGame() {
	e.mu.Lock()
	defer e.mu.Unlock()
	for _, t := range e.teams {
		t.Score = 0
	}
	clear(e.usedClues)
	e.clearActiveClueLocked()
	e.phase = PhaseBoard
	e.persistStateLocked()
}

func (e *Engine) armBuzzersLocked() {
	var maxRTT time.Duration
	for _, t := range e.teams {
		if t.Connected && t.minRTT > maxRTT {
			maxRTT = t.minRTT
		}
	}
	e.raceSeq++
	e.race = NewRace(e.raceSeq, e.now(), maxRTT)
	e.buzzersArmed = true
}

func (e *Engine) clearActiveClueLocked() {
	e.activeClueID = ""
	e.buzzersArmed = false
	e.race = nil
	clear(e.wrongTeams)
	e.clearTimerLocked()
	e.audio.Seq++
	e.audio.Clip = ""
	e.audio.Playing = false
	e.audio.Action = AudioActionIdle
}

func (e *Engine) startTimerLocked(kind TimerKind, duration time.Duration) int64 {
	e.timerSeq++
	e.timerKind = kind
	e.timerDuration = duration
	e.timerEndsAt = e.now().Add(duration)
	e.timerExpired = false
	return e.timerSeq
}

func (e *Engine) clearTimerLocked() {
	e.timerSeq++
	e.timerKind = ""
	e.timerDuration = 0
	e.timerEndsAt = time.Time{}
	e.timerExpired = false
}

func (e *Engine) hasEligibleTeamLocked() bool {
	hasConnected := false
	for _, t := range e.teams {
		if t.Connected {
			hasConnected = true
			if !e.wrongTeams[t.ID] {
				return true
			}
		}
	}
	if hasConnected {
		return false
	}
	for _, t := range e.teams {
		if !e.wrongTeams[t.ID] {
			return true
		}
	}
	return false
}
