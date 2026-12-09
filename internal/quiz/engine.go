package quiz

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"sync"
	"time"
)

var teamPalette = []string{
	"#f59e0b", // amber
	"#38bdf8", // sky
	"#86efac", // mint
	"#fb7185", // coral
	"#fde047", // yellow
	"#818cf8", // indigo
	"#f1f5f9", // ice
	"#ec4899", // magenta
}

// persistedState is written atomically to state.json after score/tile/team changes.
type persistedState struct {
	Teams     []Team   `json:"teams"`
	UsedClues []ClueID `json:"used_clues"`
}

// ErrLobbyLocked is returned when a new team tries to join after the host locked the lobby.
var ErrLobbyLocked = errors.New("værten har lukket for nye hold")

// ErrInvalidName is returned when a team name is blank or too long.
var ErrInvalidName = errors.New("holdnavnet skal være 1 til 32 tegn")

// ErrTeamRemoved is returned when a phone rejoins with a saved team ID the host has removed.
var ErrTeamRemoved = errors.New("holdet er fjernet af værten")

// ErrClueNotFound is returned when selecting a clue ID not on the board.
var ErrClueNotFound = errors.New("spørgsmålet findes ikke")

// ErrInterludeNotFound is returned when showing a break video ID not in quiz.json.
var ErrInterludeNotFound = errors.New("pausevideoen findes ikke")

// Engine owns the authoritative live state of one Music Jeopardy quiz.
type Engine struct {
	mu            sync.Mutex
	quizPath      string
	statePath     string
	publicURL     string
	board         Board
	phase         Phase
	lobbyLocked   bool
	autoArm       bool
	deductOnWrong bool
	teams         map[TeamID]*Team
	usedClues     map[ClueID]bool
	wrongTeams    map[TeamID]bool
	activeClueID  ClueID
	// interludeID is the break video on the projector while phase is PhaseInterlude.
	interludeID string
	// interludeReturn is the phase restored when the host closes the break video.
	interludeReturn Phase
	buzzersArmed    bool
	raceSeq         int64
	race            *Race
	audio           AudioCommand
	timerSeq        int64
	timerKind       TimerKind
	timerDuration   time.Duration
	timerEndsAt     time.Time
	timerExpired    bool
	logger          *slog.Logger
	now             func() time.Time
}

// NewEngine loads quiz.json and any saved state.json into a ready Engine.
func NewEngine(quizPath, statePath, publicURL string, logger *slog.Logger) (*Engine, error) {
	if logger == nil {
		logger = slog.New(slog.DiscardHandler)
	}
	board, err := LoadBoard(quizPath)
	if err != nil {
		return nil, err
	}
	e := &Engine{
		quizPath:  quizPath,
		statePath: statePath,
		publicURL: strings.TrimRight(publicURL, "/"),
		board:     board,
		phase:     PhaseLobby,
		autoArm:   true,
		// deductOnWrong matches Jeopardy!: a wrong answer subtracts the clue value.
		deductOnWrong: true,
		teams:         make(map[TeamID]*Team),
		usedClues:     make(map[ClueID]bool),
		wrongTeams:    make(map[TeamID]bool),
		audio:         AudioCommand{Action: AudioActionIdle},
		logger:        logger,
		now:           time.Now,
	}
	if err := e.loadState(); err != nil {
		return nil, err
	}
	return e, nil
}

// Board returns a deep copy of the current quiz configuration for the organizer UI.
func (e *Engine) Board() Board {
	e.mu.Lock()
	defer e.mu.Unlock()
	out := Board{
		Title:      e.board.Title,
		Subtitle:   e.board.Subtitle,
		Categories: make([]Category, len(e.board.Categories)),
		Interludes: slices.Clone(e.board.Interludes),
	}
	if e.board.Warmup != nil {
		w := *e.board.Warmup
		out.Warmup = &w
	}
	for i, cat := range e.board.Categories {
		out.Categories[i] = Category{
			Name:  cat.Name,
			Clues: slices.Clone(cat.Clues),
		}
	}
	return out
}

// SaveBoard validates b, persists it atomically to quiz.json, and updates the live board.
func (e *Engine) SaveBoard(b Board) error {
	if err := normalizeAndValidateBoard(&b); err != nil {
		return err
	}
	data, err := json.MarshalIndent(b, "", "  ")
	if err != nil {
		return fmt.Errorf("encode quiz: %w", err)
	}
	data = append(data, '\n')

	e.mu.Lock()
	defer e.mu.Unlock()
	if err := writeFileAtomic(e.quizPath, data); err != nil {
		return fmt.Errorf("write quiz %s: %w", e.quizPath, err)
	}
	e.board = b
	if e.activeClueID != "" {
		if _, ok := e.board.ClueByID(e.activeClueID); !ok {
			e.clearActiveClueLocked()
			e.phase = PhaseBoard
		}
	}
	if _, ok := e.board.InterludeByID(e.interludeID); !ok {
		e.closeInterludeLocked()
	}
	return nil
}

// SetPublicURL changes the join address shown in the lobby, for example once a tunnel is up.
func (e *Engine) SetPublicURL(publicURL string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.publicURL = strings.TrimRight(publicURL, "/")
}

// PublicURL returns the join address shown in the lobby.
func (e *Engine) PublicURL() string {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.publicURL
}

// SetDeductOnWrong configures whether wrong answers subtract clue points.
func (e *Engine) SetDeductOnWrong(deduct bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.deductOnWrong = deduct
}

// ReloadBoard reloads quiz.json from disk while preserving teams and scores.
func (e *Engine) ReloadBoard() error {
	board, err := LoadBoard(e.quizPath)
	if err != nil {
		return err
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	e.board = board
	if e.activeClueID != "" {
		if _, ok := e.board.ClueByID(e.activeClueID); !ok {
			e.clearActiveClueLocked()
			e.phase = PhaseBoard
		}
	}
	if _, ok := e.board.InterludeByID(e.interludeID); !ok {
		e.closeInterludeLocked()
	}
	return nil
}

// JoinTeam creates a new team or reconnects an existing team by ID.
func (e *Engine) JoinTeam(existingID TeamID, rawName string) (Team, error) {
	e.mu.Lock()
	defer e.mu.Unlock()

	if existingID != "" {
		t, ok := e.teams[existingID]
		if !ok {
			return Team{}, ErrTeamRemoved
		}
		trimmed := strings.TrimSpace(rawName)
		if trimmed != "" && len([]rune(trimmed)) <= 32 {
			t.Name = trimmed
		}
		e.persistStateLocked()
		return *t, nil
	}

	name := strings.TrimSpace(rawName)
	if name == "" || len([]rune(name)) > 32 {
		return Team{}, ErrInvalidName
	}

	// Rejoin by case-insensitive name match so refreshing on a new browser tab works cleanly.
	for _, t := range e.teams {
		if strings.EqualFold(t.Name, name) {
			return *t, nil
		}
	}

	if e.lobbyLocked {
		return Team{}, ErrLobbyLocked
	}

	id := TeamID(strings.ToLower(rand.Text()[:10]))
	color := teamPalette[len(e.teams)%len(teamPalette)]
	team := &Team{
		ID:       id,
		Name:     name,
		Color:    color,
		JoinedAt: e.now().UTC(),
	}
	e.teams[id] = team
	e.persistStateLocked()
	return *team, nil
}

// SetTeamConnected increments or decrements active socket count for a team.
func (e *Engine) SetTeamConnected(id TeamID, delta int) {
	e.mu.Lock()
	defer e.mu.Unlock()
	t, ok := e.teams[id]
	if !ok {
		return
	}
	t.connCount = max(t.connCount+delta, 0)
	t.Connected = t.connCount > 0
}

// UpdateTeamRTT updates a team's smoothed minimum RTT measurement.
func (e *Engine) UpdateTeamRTT(id TeamID, rtt time.Duration) {
	if rtt < 0 || rtt > 5*time.Second {
		return
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	t, ok := e.teams[id]
	if !ok {
		return
	}
	if t.minRTT == 0 || rtt < t.minRTT {
		t.minRTT = rtt
	} else {
		// Slowly relax minRTT upward so changing networks (Wi-Fi -> 4G) adapts over ~10 pings.
		t.minRTT = (t.minRTT*9 + rtt) / 10
	}
	t.RTTMs = t.minRTT.Milliseconds()
}
