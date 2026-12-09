package quiz

import (
	_ "embed"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
)

//go:embed example_quiz.json
var exampleQuizJSON []byte

// EnsureQuiz creates dataDir and writes the example quiz to quiz.json when no quiz exists yet.
// It reports whether it wrote the example.
func EnsureQuiz(dataDir string) (bool, error) {
	if err := os.MkdirAll(filepath.Join(dataDir, "game-media"), 0o750); err != nil {
		return false, fmt.Errorf("create data dir %s: %w", dataDir, err)
	}
	quizPath := filepath.Join(dataDir, "quiz.json")
	if _, err := os.Stat(quizPath); err == nil {
		return false, nil
	} else if !errors.Is(err, fs.ErrNotExist) {
		return false, fmt.Errorf("check quiz %s: %w", quizPath, err)
	}
	if err := writeFileAtomic(quizPath, exampleQuizJSON); err != nil {
		return false, fmt.Errorf("write example quiz %s: %w", quizPath, err)
	}
	return true, nil
}
