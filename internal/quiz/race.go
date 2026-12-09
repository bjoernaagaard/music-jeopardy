package quiz

import (
	"cmp"
	"slices"
	"time"
)

const (
	// MaxRTTCredit caps the one-way latency credit any client can claim.
	MaxRTTCredit = 250 * time.Millisecond
	// JitterAllowance absorbs small Wi-Fi timing variance when bounding client reports.
	JitterAllowance = 50 * time.Millisecond
	// MinCollectionWindow is the minimum fair race window after the first buzz arrives.
	MinCollectionWindow = 40 * time.Millisecond
	// MaxCollectionWindow caps how long the server waits before crowning a winner.
	MaxCollectionWindow = 180 * time.Millisecond
	// HumanFloor flags implausibly fast reactions for host visibility without dropping them.
	HumanFloor = 100 * time.Millisecond
)

// Race judges a single buzzer race with RTT-bounded client reaction times.
type Race struct {
	ID            int64
	ArmedAt       time.Time
	Window        time.Duration
	Decided       bool
	WindowStarted bool
	entries       []BuzzEntry
	byTeam        map[TeamID]bool
}

// NewRace starts a fresh buzzer race with a collection window sized to maxRTT.
func NewRace(id int64, armedAt time.Time, maxRTT time.Duration) *Race {
	halfRTT := min(max(maxRTT, 0)/2, MaxRTTCredit)
	window := min(max(halfRTT+40*time.Millisecond, MinCollectionWindow), MaxCollectionWindow)
	return &Race{
		ID:      id,
		ArmedAt: armedAt,
		Window:  window,
		entries: []BuzzEntry{},
		byTeam:  make(map[TeamID]bool),
	}
}

// BuzzOutcome reports the state transitions triggered by a recorded buzz.
type BuzzOutcome struct {
	Accepted       bool
	StartWindow    bool
	WindowDuration time.Duration
}

// Record records a team's buzz and computes its RTT-bounded fair reaction time.
func (r *Race) Record(team Team, now time.Time, reportedReaction time.Duration, hasReported bool, minRTT time.Duration) BuzzOutcome {
	if r.byTeam[team.ID] {
		return BuzzOutcome{}
	}
	r.byTeam[team.ID] = true

	serverElapsed := max(now.Sub(r.ArmedAt), 0)
	credit := min(max(minRTT, 0)/2, MaxRTTCredit)

	var fair time.Duration
	if hasReported && reportedReaction >= 0 {
		floor := max(serverElapsed-credit-JitterAllowance, 0)
		fair = min(max(reportedReaction, floor), serverElapsed)
	} else {
		fair = max(serverElapsed-credit, 0)
	}

	reportedMs := int64(-1)
	if hasReported && reportedReaction >= 0 {
		reportedMs = reportedReaction.Milliseconds()
	}

	entry := BuzzEntry{
		TeamID:       team.ID,
		TeamName:     team.Name,
		Color:        team.Color,
		FairMs:       fair.Milliseconds(),
		RawServerMs:  serverElapsed.Milliseconds(),
		ReportedMs:   reportedMs,
		RTTMs:        max(minRTT, 0).Milliseconds(),
		Suspicious:   fair < HumanFloor,
		LateArrival:  r.Decided,
		fairDuration: fair,
		rawDuration:  serverElapsed,
	}
	r.entries = append(r.entries, entry)

	if r.Decided {
		// Keep decided winner locked at index 0; sort late buzzes behind decided ones by arrival.
		r.assignPlaces()
		return BuzzOutcome{Accepted: true}
	}

	r.sortPending()
	r.assignPlaces()

	startWindow := !r.WindowStarted
	if startWindow {
		r.WindowStarted = true
	}
	return BuzzOutcome{
		Accepted:       true,
		StartWindow:    startWindow,
		WindowDuration: r.Window,
	}
}

// Finalize locks the current leader as the winner once the collection window ends.
func (r *Race) Finalize() (BuzzEntry, bool) {
	if r.Decided || len(r.entries) == 0 {
		if len(r.entries) == 0 {
			return BuzzEntry{}, false
		}
		return r.entries[0], false
	}
	r.sortPending()
	r.Decided = true
	r.assignPlaces()
	return r.entries[0], true
}

// Winner returns the decided winning entry, if a winner has been locked in.
func (r *Race) Winner() (BuzzEntry, bool) {
	if !r.Decided || len(r.entries) == 0 {
		return BuzzEntry{}, false
	}
	return r.entries[0], true
}

// Entries returns a cloned slice of all buzz entries ranked in place order.
func (r *Race) Entries() []BuzzEntry {
	return slices.Clone(r.entries)
}

func (r *Race) sortPending() {
	slices.SortFunc(r.entries, func(a, b BuzzEntry) int {
		if c := cmp.Compare(a.fairDuration, b.fairDuration); c != 0 {
			return c
		}
		if c := cmp.Compare(a.rawDuration, b.rawDuration); c != 0 {
			return c
		}
		return cmp.Compare(a.TeamID, b.TeamID)
	})
}

func (r *Race) assignPlaces() {
	if len(r.entries) == 0 {
		return
	}
	best := r.entries[0].fairDuration
	for i := range r.entries {
		r.entries[i].Place = i + 1
		if i == 0 {
			r.entries[i].MarginMs = 0
			continue
		}
		margin := max(r.entries[i].fairDuration-best, 0)
		r.entries[i].MarginMs = margin.Milliseconds()
	}
}
