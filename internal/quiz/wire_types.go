package quiz

import "time"

// Quiz wire types: the JSON sent to the board, host, and player pages over WebSocket.
// go tool tygo generates internal/web/src/quiz-wire.gen.ts from this file and board.go.

// Phase is the high-level screen shown on the projector; the value is its JSON wire name.
type Phase string

const (
	// PhaseLobby displays the QR code join screen and live team roster.
	PhaseLobby Phase = "lobby"
	// PhaseBoard displays the Jeopardy category and point grid.
	PhaseBoard Phase = "board"
	// PhaseClue displays the active clue, audio visualizer, and buzzer race.
	PhaseClue Phase = "clue"
	// PhaseAnswer reveals the track answer after grading or skipping.
	PhaseAnswer Phase = "answer"
	// PhaseInterlude plays a host-chosen break video full screen on the projector.
	PhaseInterlude Phase = "interlude"
)

// AudioAction instructs the projector audio element what transition to apply.
type AudioAction string

const (
	// AudioActionIdle means no clip is active.
	AudioActionIdle AudioAction = "idle"
	// AudioActionPlay resumes or starts playback of the current clip.
	AudioActionPlay AudioAction = "play"
	// AudioActionPause pauses playback immediately (for example on a buzz-in).
	AudioActionPause AudioAction = "pause"
	// AudioActionRestart seeks to 0:00 and plays from the start.
	AudioActionRestart AudioAction = "restart"
)

// BuzzerState describes what a specific phone buzzer should display.
type BuzzerState string

const (
	// BuzzerStateStandby waits for the host to open a clue.
	BuzzerStateStandby BuzzerState = "standby"
	// BuzzerStateArmed accepts a buzz press.
	BuzzerStateArmed BuzzerState = "armed"
	// BuzzerStateWinner tells this team it buzzed first.
	BuzzerStateWinner BuzzerState = "winner"
	// BuzzerStateLocked tells this team another team buzzed first.
	BuzzerStateLocked BuzzerState = "locked"
	// BuzzerStateWrong locks this team out after a wrong guess on the clue.
	BuzzerStateWrong BuzzerState = "wrong"
)

// TimerKind identifies which server-authoritative countdown is running on the active clue.
type TimerKind string

const (
	// TimerKindLeadIn counts down 3 seconds after selecting a clue before starting audio and buzzers.
	TimerKindLeadIn TimerKind = "lead_in"
	// TimerKindAnswer counts down 5 seconds after a team buzzes first to answer.
	TimerKindAnswer TimerKind = "answer"
)

// TimerState describes the active countdown so every client renders the same clockwise dial without clock skew.
type TimerState struct {
	Kind        TimerKind `json:"kind"`
	Seq         int64     `json:"seq"`
	DurationMs  int64     `json:"duration_ms"`
	RemainingMs int64     `json:"remaining_ms"`
	Expired     bool      `json:"expired,omitzero"`
}

// Team represents a player or table competing in the quiz.
type Team struct {
	ID        TeamID    `json:"id"`
	Name      string    `json:"name"`
	Color     string    `json:"color"`
	Score     int       `json:"score"`
	Connected bool      `json:"connected"`
	RTTMs     int64     `json:"rtt_ms"`
	JoinedAt  time.Time `json:"joined_at"`
	minRTT    time.Duration
	connCount int
}

// BuzzEntry records one team's buzz in a race with raw and latency-adjusted timings.
type BuzzEntry struct {
	TeamID       TeamID `json:"team_id"`
	TeamName     string `json:"team_name"`
	Color        string `json:"color"`
	Place        int    `json:"place"`
	FairMs       int64  `json:"fair_ms"`
	RawServerMs  int64  `json:"raw_server_ms"`
	ReportedMs   int64  `json:"reported_ms"`
	RTTMs        int64  `json:"rtt_ms"`
	MarginMs     int64  `json:"margin_ms"`
	Suspicious   bool   `json:"suspicious,omitzero"`
	LateArrival  bool   `json:"late_arrival,omitzero"`
	fairDuration time.Duration
	rawDuration  time.Duration
}

// AudioCommand tells the projector what clip to load and whether it should play.
type AudioCommand struct {
	Clip    string      `json:"clip,omitempty"`
	Playing bool        `json:"playing"`
	Action  AudioAction `json:"action"`
	Seq     int64       `json:"seq"`
}

// PublicClue omits Answer and answer media unless revealed, preventing leaks to projectors or phones.
type PublicClue struct {
	ID          ClueID `json:"id"`
	Category    string `json:"category"`
	Points      int    `json:"points"`
	Prompt      string `json:"prompt"`
	Clip        string `json:"clip,omitempty"`
	Answer      string `json:"answer,omitempty"`
	AnswerClip  string `json:"answer_clip,omitempty"`
	AnswerImage string `json:"answer_image,omitempty"`
	DailyDouble bool   `json:"daily_double,omitzero"`
	Used        bool   `json:"used,omitzero"`
}

// PublicCategory is a board column view safe for the projector.
type PublicCategory struct {
	Name  string       `json:"name"`
	Clues []PublicClue `json:"clues"`
}

// Snapshot is the state payload broadcast to the projector or host UI.
type Snapshot struct {
	Title         string           `json:"title"`
	Subtitle      string           `json:"subtitle"`
	PublicURL     string           `json:"public_url"`
	Phase         Phase            `json:"phase"`
	LobbyLocked   bool             `json:"lobby_locked"`
	AutoArm       bool             `json:"auto_arm"`
	DeductOnWrong bool             `json:"deduct_on_wrong"`
	BuzzersArmed  bool             `json:"buzzers_armed"`
	RaceID        int64            `json:"race_id"`
	Categories    []PublicCategory `json:"categories"`
	Warmup        *PublicClue      `json:"warmup,omitempty"`
	Interludes    []Interlude      `json:"interludes"`
	Interlude     *Interlude       `json:"interlude,omitempty"`
	ActiveClue    *PublicClue      `json:"active_clue,omitempty"`
	Audio         AudioCommand     `json:"audio"`
	Teams         []Team           `json:"teams"`
	Winner        *BuzzEntry       `json:"winner,omitempty"`
	RaceEntries   []BuzzEntry      `json:"race_entries"`
	WrongTeams    []TeamID         `json:"wrong_teams"`
	Timer         *TimerState      `json:"timer,omitempty"`
}

// PlayerSnapshot is the minimal, spoiler-free state payload sent to one phone.
type PlayerSnapshot struct {
	Title       string      `json:"title"`
	Phase       Phase       `json:"phase"`
	Team        *Team       `json:"team,omitempty"`
	BuzzerState BuzzerState `json:"buzzer_state"`
	RaceID      int64       `json:"race_id"`
	Category    string      `json:"category,omitempty"`
	Points      int         `json:"points,omitzero"`
	Prompt      string      `json:"prompt,omitempty"`
	Answer      string      `json:"answer,omitempty"`
	WinnerName  string      `json:"winner_name,omitempty"`
	WinnerColor string      `json:"winner_color,omitempty"`
	OwnPlace    int         `json:"own_place,omitzero"`
	OwnFairMs   int64       `json:"own_fair_ms,omitzero"`
	OwnMarginMs int64       `json:"own_margin_ms,omitzero"`
	Teams       []Team      `json:"teams"`
	LobbyLocked bool        `json:"lobby_locked"`
	Timer       *TimerState `json:"timer,omitempty"`
}
