package quiz

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// ClueID uniquely identifies a clue on the Jeopardy board.
type ClueID string

// TeamID uniquely identifies a team joined to the quiz.
type TeamID string

// Board is the static quiz configuration loaded from quiz.json.
type Board struct {
	Title      string     `json:"title"`
	Subtitle   string     `json:"subtitle"`
	Categories []Category `json:"categories"`
	// Warmup is an optional practice clue played from the lobby; it scores 0 and never marks a tile used.
	Warmup *Clue `json:"warmup,omitempty"`
	// Interludes are videos the host can show full screen on the projector during breaks.
	Interludes []Interlude `json:"interludes,omitempty"`
}

// WarmupClueID is the default ID of the practice clue.
const WarmupClueID ClueID = "warmup"

// Interlude is a break video in game-media/ that the host can show on the projector.
type Interlude struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Video string `json:"video"`
}

var allowedInterludeExts = map[string]bool{".mp4": true, ".webm": true, ".m4v": true}

// Category groups clues in a single column on the Jeopardy board.
type Category struct {
	Name  string `json:"name"`
	Clues []Clue `json:"clues"`
}

// Clue is a single Jeopardy tile.
type Clue struct {
	ID          ClueID `json:"id,omitempty"`
	Category    string `json:"category,omitempty"`
	Points      int    `json:"points"`
	Prompt      string `json:"prompt"`
	Clip        string `json:"clip,omitempty"`
	Answer      string `json:"answer"`
	AnswerClip  string `json:"answer_clip,omitempty"`
	AnswerImage string `json:"answer_image,omitempty"`
	DailyDouble bool   `json:"daily_double,omitzero"`
}

// LoadBoard reads and validates a quiz.json file.
func LoadBoard(path string) (Board, error) {
	data, err := os.ReadFile(path) //nolint:gosec // G304: operator-configured quiz file path
	if err != nil {
		return Board{}, err
	}

	var b Board
	if err := json.Unmarshal(data, &b); err != nil {
		return Board{}, fmt.Errorf("parse quiz %s: %w", path, err)
	}
	if err := normalizeAndValidateBoard(&b); err != nil {
		return Board{}, fmt.Errorf("validate quiz %s: %w", path, err)
	}
	return b, nil
}

func normalizeAndValidateBoard(b *Board) error {
	if strings.TrimSpace(b.Title) == "" {
		b.Title = "Music Jeopardy"
	}
	if len(b.Categories) == 0 {
		return errors.New("quiz must define at least one category")
	}

	seen := make(map[ClueID]bool)
	for ci := range b.Categories {
		cat := &b.Categories[ci]
		cat.Name = strings.TrimSpace(cat.Name)
		if cat.Name == "" {
			return fmt.Errorf("category %d has empty name", ci)
		}
		if len(cat.Clues) == 0 {
			return fmt.Errorf("category %q has no clues", cat.Name)
		}
		for ri := range cat.Clues {
			if err := normalizeAndValidateClue(&cat.Clues[ri], cat.Name, ci, ri, seen); err != nil {
				return err
			}
		}
	}
	if err := normalizeAndValidateWarmup(b.Warmup, seen); err != nil {
		return err
	}
	return normalizeAndValidateInterludes(b.Interludes)
}

// normalizeAndValidateWarmup fills the practice clue defaults; unlike board tiles, 0 points stays 0.
func normalizeAndValidateWarmup(w *Clue, seen map[ClueID]bool) error {
	if w == nil {
		return nil
	}
	if w.ID == "" {
		w.ID = WarmupClueID
	}
	if seen[w.ID] {
		return fmt.Errorf("duplicate clue id %q", w.ID)
	}
	seen[w.ID] = true
	if strings.TrimSpace(w.Category) == "" {
		w.Category = "Warm-up"
	}
	w.Points = max(w.Points, 0)
	for field, name := range map[string]string{"clip": w.Clip, "answer_clip": w.AnswerClip, "answer_image": w.AnswerImage} {
		if err := validateMediaFilename(w.ID, field, name); err != nil {
			return err
		}
	}
	return nil
}

// normalizeAndValidateInterludes fills default interlude IDs and labels, then rejects duplicates and non-video files.
func normalizeAndValidateInterludes(items []Interlude) error {
	seen := make(map[string]bool, len(items))
	for i := range items {
		it := &items[i]
		if it.ID == "" {
			it.ID = fmt.Sprintf("interlude-%d", i+1)
		}
		if seen[it.ID] {
			return fmt.Errorf("duplicate interlude id %q", it.ID)
		}
		seen[it.ID] = true
		if it.Video == "" {
			return fmt.Errorf("interlude %s has no video", it.ID)
		}
		if err := validateMediaFilename(ClueID(it.ID), "video", it.Video); err != nil {
			return err
		}
		if !allowedInterludeExts[strings.ToLower(filepath.Ext(it.Video))] {
			return fmt.Errorf("interlude %s video %q must be .mp4, .m4v, or .webm", it.ID, it.Video)
		}
		if strings.TrimSpace(it.Label) == "" {
			it.Label = strings.TrimSuffix(it.Video, filepath.Ext(it.Video))
		}
	}
	return nil
}

// InterludeByID returns the interlude for id and whether it exists.
func (b Board) InterludeByID(id string) (Interlude, bool) {
	for _, it := range b.Interludes {
		if it.ID == id {
			return it, true
		}
	}
	return Interlude{}, false
}

// IsWarmup reports whether id is the practice clue.
func (b Board) IsWarmup(id ClueID) bool {
	return b.Warmup != nil && b.Warmup.ID == id
}

// normalizeAndValidateClue fills default clue ID and points, then rejects duplicate IDs and clip paths.
func normalizeAndValidateClue(clue *Clue, categoryName string, ci, ri int, seen map[ClueID]bool) error {
	if clue.ID == "" {
		clue.ID = ClueID(fmt.Sprintf("c%d-r%d", ci, ri))
	}
	if seen[clue.ID] {
		return fmt.Errorf("duplicate clue id %q", clue.ID)
	}
	seen[clue.ID] = true
	clue.Category = categoryName
	if clue.Points <= 0 {
		clue.Points = (ri + 1) * 100
	}
	if err := validateMediaFilename(clue.ID, "clip", clue.Clip); err != nil {
		return err
	}
	if err := validateMediaFilename(clue.ID, "answer_clip", clue.AnswerClip); err != nil {
		return err
	}
	if err := validateMediaFilename(clue.ID, "answer_image", clue.AnswerImage); err != nil {
		return err
	}
	return nil
}

func validateMediaFilename(id ClueID, field, name string) error {
	if name == "" {
		return nil
	}
	clean := filepath.Base(name)
	if clean != name || strings.Contains(name, "..") || strings.Contains(name, "\\") {
		return fmt.Errorf("clue %s %s %q must be a plain filename", id, field, name)
	}
	return nil
}

// ClueByID returns the clue for id and whether it exists.
func (b Board) ClueByID(id ClueID) (Clue, bool) {
	for _, cat := range b.Categories {
		for _, c := range cat.Clues {
			if c.ID == id {
				return c, true
			}
		}
	}
	if b.IsWarmup(id) {
		return *b.Warmup, true
	}
	return Clue{}, false
}
