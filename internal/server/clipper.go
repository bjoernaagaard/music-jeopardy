package server

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"math"
	"net/http"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

//go:embed clipper.html
var clipperPageHTML []byte

const (
	clipsManifestName   = "clips-manifest.json"
	minClipDurationSec  = 3.0
	maxClipDurationSec  = 90.0
	maxFadeDurationSec  = 10.0
	clipRenderTimeout   = 45 * time.Second
	maxClipperBodyBytes = 64 << 10
)

type clipperManifest struct {
	Clips []clipperEntry `json:"clips"`
}

type clipperEntry struct {
	Category          string  `json:"category"`
	Points            int     `json:"points"`
	Role              string  `json:"role"`
	Clip              string  `json:"clip"`
	Label             string  `json:"label"`
	Source            string  `json:"source"`
	SourceDurationSec float64 `json:"source_duration_sec"`
	StartSec          float64 `json:"start_sec"`
	DurationSec       float64 `json:"duration_sec"`
	FadeInSec         float64 `json:"fade_in_sec"`
	FadeOutSec        float64 `json:"fade_out_sec"`
	SavedBytes        int64   `json:"saved_bytes,omitempty"`
	UpdatedAt         string  `json:"updated_at,omitempty"`
}

type clipperRenderRequest struct {
	Clip        string  `json:"clip"`
	StartSec    float64 `json:"start_sec"`
	DurationSec float64 `json:"duration_sec"`
	FadeInSec   float64 `json:"fade_in_sec"`
	FadeOutSec  float64 `json:"fade_out_sec"`
}

type clipperTracksResponse struct {
	Clips []clipperEntry `json:"clips"`
}

type clipperRenderResponse struct {
	Entry clipperEntry `json:"entry"`
}

func (s *Server) serveClipperPage(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "same-origin")
	http.ServeContent(w, r, "clipper.html", time.Time{}, bytes.NewReader(clipperPageHTML))
}

func (s *Server) handleGetClipperTracks(w http.ResponseWriter, r *http.Request) {
	s.clipperMu.Lock()
	manifest, err := s.loadClipperManifestLocked()
	s.clipperMu.Unlock()
	if err != nil {
		s.logger.ErrorContext(r.Context(), "load clipper manifest", "err", err)
		writeJSONError(r.Context(), s.logger, w, http.StatusInternalServerError, "could not load clips manifest")
		return
	}
	for i := range manifest.Clips {
		s.attachSavedMediaInfo(&manifest.Clips[i])
	}
	writeJSON(r.Context(), s.logger, w, http.StatusOK, clipperTracksResponse(manifest))
}

func (s *Server) handleServeClipperSource(w http.ResponseWriter, r *http.Request) {
	if s.sourceRoot == nil {
		writeJSONError(r.Context(), s.logger, w, http.StatusNotFound, "source audio directory is not configured")
		return
	}
	clipName := r.PathValue("clip")
	if !isPlainFilename(clipName) {
		http.NotFound(w, r)
		return
	}

	s.clipperMu.Lock()
	manifest, err := s.loadClipperManifestLocked()
	s.clipperMu.Unlock()
	if err != nil {
		http.Error(w, "manifest unavailable", http.StatusInternalServerError)
		return
	}

	entry, ok := findClipperEntry(manifest.Clips, clipName)
	if !ok || !isPlainFilename(entry.Source) {
		http.NotFound(w, r)
		return
	}
	f, err := s.sourceRoot.Open(entry.Source)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			http.NotFound(w, r)
			return
		}
		http.Error(w, "cannot open source audio", http.StatusInternalServerError)
		return
	}
	defer f.Close() //nolint:errcheck // read-only audio stream close

	info, err := f.Stat()
	if err != nil || info.IsDir() {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeContent(w, r, entry.Source, info.ModTime(), f)
}

func (s *Server) handleRenderClipperClip(w http.ResponseWriter, r *http.Request) {
	if s.sourceRoot == nil {
		writeJSONError(r.Context(), s.logger, w, http.StatusBadRequest, "source audio directory is not configured")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxClipperBodyBytes)
	var req clipperRenderRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONError(r.Context(), s.logger, w, http.StatusBadRequest, "invalid render payload: "+err.Error())
		return
	}
	if err := validateRenderRequest(req); err != nil {
		writeJSONError(r.Context(), s.logger, w, http.StatusBadRequest, err.Error())
		return
	}

	updated, err := s.renderAndSaveClip(r.Context(), req)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			writeJSONError(r.Context(), s.logger, w, http.StatusNotFound, "clip or source track not found")
			return
		}
		s.logger.ErrorContext(r.Context(), "render clipper clip", "clip", req.Clip, "err", err)
		writeJSONError(r.Context(), s.logger, w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(r.Context(), s.logger, w, http.StatusOK, clipperRenderResponse{Entry: updated})
}

func (s *Server) renderAndSaveClip(ctx context.Context, req clipperRenderRequest) (clipperEntry, error) {
	s.clipperMu.Lock()
	defer s.clipperMu.Unlock()

	manifest, err := s.loadClipperManifestLocked()
	if err != nil {
		return clipperEntry{}, err
	}
	idx := findClipperIndex(manifest.Clips, req.Clip)
	if idx < 0 {
		return clipperEntry{}, fs.ErrNotExist
	}
	entry := manifest.Clips[idx]
	if !isPlainFilename(entry.Source) || !isPlainFilename(entry.Clip) {
		return clipperEntry{}, errors.New("manifest contains invalid filename")
	}
	if _, err := s.sourceRoot.Stat(entry.Source); err != nil {
		return clipperEntry{}, err
	}
	if entry.SourceDurationSec > 0 && req.StartSec >= entry.SourceDurationSec-1.0 {
		return clipperEntry{}, errors.New("start time must be earlier than the end of the song")
	}

	if err := s.runClipperFFmpeg(ctx, entry.Source, entry.Clip, req); err != nil {
		return clipperEntry{}, err
	}

	entry.StartSec = roundTenth(req.StartSec)
	entry.DurationSec = roundTenth(req.DurationSec)
	entry.FadeInSec = roundHundredth(req.FadeInSec)
	entry.FadeOutSec = roundHundredth(req.FadeOutSec)
	manifest.Clips[idx] = entry
	if err := s.saveClipperManifestLocked(manifest); err != nil {
		return clipperEntry{}, err
	}
	s.attachSavedMediaInfo(&entry)
	return entry, nil
}

func (s *Server) runClipperFFmpeg(ctx context.Context, srcName, dstName string, req clipperRenderRequest) error {
	renderCtx, cancel := context.WithTimeout(ctx, clipRenderTimeout)
	defer cancel()

	tmpName := fmt.Sprintf(".clipper-%d.mp3", time.Now().UnixNano())
	defer func() {
		_ = s.mediaRoot.Remove(tmpName) //nolint:errcheck // best-effort cleanup after rename or failure
	}()

	srcPath := filepath.Join(s.cfg.SourceDir, srcName)
	dstTmpPath := filepath.Join(s.cfg.MediaDir, tmpName)
	args := buildClipperFFmpegArgs(srcPath, dstTmpPath, req)

	cmd := exec.CommandContext(renderCtx, "ffmpeg", args...) //nolint:gosec // G204: fixed ffmpeg binary and validated filenames
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("ffmpeg render: %s", strings.TrimSpace(string(out)))
	}
	if err := s.mediaRoot.Rename(tmpName, dstName); err != nil {
		return fmt.Errorf("replace clip %s: %w", dstName, err)
	}
	return nil
}

func buildClipperFFmpegArgs(srcPath, dstPath string, req clipperRenderRequest) []string {
	args := []string{
		"-y", "-v", "error",
		"-ss", strconv.FormatFloat(req.StartSec, 'f', 2, 64),
		"-t", strconv.FormatFloat(req.DurationSec, 'f', 2, 64),
		"-i", srcPath,
		"-vn",
	}
	if filter := buildFadeFilter(req.DurationSec, req.FadeInSec, req.FadeOutSec); filter != "" {
		args = append(args, "-af", filter)
	}
	args = append(args, "-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "192k", dstPath)
	return args
}

func buildFadeFilter(durationSec, fadeInSec, fadeOutSec float64) string {
	var parts []string
	if fadeInSec > 0.01 {
		parts = append(parts, fmt.Sprintf("afade=t=in:st=0:d=%.2f", fadeInSec))
	}
	if fadeOutSec > 0.01 {
		fadeOutStart := max(0.0, durationSec-fadeOutSec)
		parts = append(parts, fmt.Sprintf("afade=t=out:st=%.2f:d=%.2f", fadeOutStart, fadeOutSec))
	}
	return strings.Join(parts, ",")
}

func validateRenderRequest(req clipperRenderRequest) error {
	if !isPlainFilename(req.Clip) || !strings.HasSuffix(strings.ToLower(req.Clip), ".mp3") {
		return errors.New("clip must be a plain .mp3 filename")
	}
	vals := []float64{req.StartSec, req.DurationSec, req.FadeInSec, req.FadeOutSec}
	for _, v := range vals {
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return errors.New("timing values must be finite numbers")
		}
	}
	if req.StartSec < 0 {
		return errors.New("start_sec must be >= 0")
	}
	if req.DurationSec < minClipDurationSec || req.DurationSec > maxClipDurationSec {
		return fmt.Errorf("duration_sec must be between %.0f and %.0f", minClipDurationSec, maxClipDurationSec)
	}
	if req.FadeInSec < 0 || req.FadeInSec > maxFadeDurationSec || req.FadeOutSec < 0 || req.FadeOutSec > maxFadeDurationSec {
		return fmt.Errorf("fade durations must be between 0 and %.0f seconds", maxFadeDurationSec)
	}
	if req.FadeInSec+req.FadeOutSec > req.DurationSec {
		return errors.New("fade_in_sec + fade_out_sec cannot exceed duration_sec")
	}
	return nil
}

func (s *Server) loadClipperManifestLocked() (clipperManifest, error) {
	if s.dataRoot == nil {
		return clipperManifest{}, errors.New("data directory not configured")
	}
	data, err := s.dataRoot.ReadFile(clipsManifestName)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return clipperManifest{Clips: []clipperEntry{}}, nil
		}
		return clipperManifest{}, err
	}
	var m clipperManifest
	if err := json.Unmarshal(data, &m); err != nil {
		return clipperManifest{}, fmt.Errorf("parse %s: %w", clipsManifestName, err)
	}
	return m, nil
}

func (s *Server) saveClipperManifestLocked(m clipperManifest) (err error) {
	if s.dataRoot == nil {
		return errors.New("data directory not configured")
	}
	data, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')

	tmpName := fmt.Sprintf(".%s.%d.tmp", clipsManifestName, time.Now().UnixNano())
	f, err := s.dataRoot.Create(tmpName)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = s.dataRoot.Remove(tmpName) //nolint:errcheck // best-effort cleanup on write failure
		}
	}()
	if _, err = f.Write(data); err != nil {
		_ = f.Close() //nolint:errcheck // returning write error
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return s.dataRoot.Rename(tmpName, clipsManifestName)
}

func (s *Server) attachSavedMediaInfo(entry *clipperEntry) {
	if !isPlainFilename(entry.Clip) {
		return
	}
	info, err := s.mediaRoot.Stat(entry.Clip)
	if err != nil {
		return
	}
	entry.SavedBytes = info.Size()
	entry.UpdatedAt = info.ModTime().UTC().Format(time.RFC3339)
}

func findClipperEntry(clips []clipperEntry, name string) (clipperEntry, bool) {
	idx := findClipperIndex(clips, name)
	if idx < 0 {
		return clipperEntry{}, false
	}
	return clips[idx], true
}

func findClipperIndex(clips []clipperEntry, name string) int {
	for i := range clips {
		if clips[i].Clip == name {
			return i
		}
	}
	return -1
}

func isPlainFilename(name string) bool {
	if name == "" || strings.Contains(name, "/") || strings.Contains(name, "\\") || strings.Contains(name, "..") {
		return false
	}
	return filepath.Base(name) == name
}

func roundTenth(v float64) float64 {
	return math.Round(v*10) / 10
}

func roundHundredth(v float64) float64 {
	return math.Round(v*100) / 100
}
