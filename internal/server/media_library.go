package server

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
)

const (
	mediaKindAudio = "audio"
	mediaKindImage = "image"
)

// allowedAudioExts lists the audio file extensions accepted in game-media/.
var allowedAudioExts = map[string]bool{
	".mp3":  true,
	".wav":  true,
	".m4a":  true,
	".ogg":  true,
	".opus": true,
}

// allowedImageExts lists the image file extensions accepted in game-media/.
var allowedImageExts = map[string]bool{
	".png":  true,
	".jpg":  true,
	".jpeg": true,
	".webp": true,
	".avif": true,
	".gif":  true,
}

func mediaKindForExt(ext string) (string, bool) {
	if allowedAudioExts[ext] {
		return mediaKindAudio, true
	}
	if allowedImageExts[ext] {
		return mediaKindImage, true
	}
	return "", false
}

// mediaFile describes one audio clip or reveal image available inside game-media/.
type mediaFile struct {
	Name  string `json:"name"`
	Bytes int64  `json:"bytes"`
	Kind  string `json:"kind"`
}

func (s *Server) listMedia() ([]mediaFile, error) {
	entries, err := os.ReadDir(s.cfg.MediaDir)
	if err != nil {
		return nil, err
	}
	files := make([]mediaFile, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		ext := strings.ToLower(filepath.Ext(entry.Name()))
		kind, ok := mediaKindForExt(ext)
		if !ok {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		files = append(files, mediaFile{Name: entry.Name(), Bytes: info.Size(), Kind: kind})
	}
	slices.SortFunc(files, func(a, b mediaFile) int {
		return cmp.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	return files, nil
}

func sanitizeMediaFilename(requested, original string, forceMP3 bool) (string, string, error) {
	base := filepath.Base(strings.TrimSpace(requested))
	ext := strings.ToLower(filepath.Ext(base))
	if ext == "" {
		ext = strings.ToLower(filepath.Ext(filepath.Base(original)))
	}
	kind, ok := mediaKindForExt(ext)
	if !ok {
		return "", "", fmt.Errorf("unsupported media format %q (use mp3, wav, m4a, ogg, opus, png, jpg, webp, avif, or gif)", ext)
	}
	if forceMP3 {
		if kind != mediaKindAudio {
			return "", "", errors.New("start time and clip length only apply to audio files")
		}
		ext = ".mp3"
	}
	stem := strings.TrimSuffix(base, filepath.Ext(base))
	return cleanMediaStem(stem, kind) + ext, kind, nil
}

func cleanMediaStem(stem, kind string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(stem) {
		switch {
		case (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' || r == '_':
			b.WriteRune(r)
		case r == ' ' || r == '.':
			b.WriteByte('-')
		}
	}
	clean := strings.Trim(b.String(), "-_")
	if clean == "" {
		prefix := "clip"
		if kind == mediaKindImage {
			prefix = "image"
		}
		clean = fmt.Sprintf("%s-%d", prefix, time.Now().Unix())
	}
	if len(clean) > 64 {
		clean = clean[:64]
	}
	return clean
}

func parseOptionalSeconds(raw string) (float64, bool, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return 0, false, nil
	}
	if parts := strings.Split(s, ":"); len(parts) == 2 {
		mins, err1 := strconv.ParseFloat(parts[0], 64)
		secs, err2 := strconv.ParseFloat(parts[1], 64)
		if err1 != nil || err2 != nil || mins < 0 || secs < 0 || secs >= 60 {
			return 0, false, errors.New("invalid mm:ss timestamp")
		}
		return mins*60 + secs, true, nil
	}
	v, err := strconv.ParseFloat(s, 64)
	if err != nil || v < 0 {
		return 0, false, errors.New("invalid seconds")
	}
	return v, true, nil
}

// audioTrimRange selects the slice of an uploaded clip to keep; zero startSec or durSec means unbounded.
type audioTrimRange struct {
	startSec float64
	durSec   float64
}

// saveUploadedAudio writes src into game-media/filename, re-encoding to MP3 through ffmpeg when trim is set.
func (s *Server) saveUploadedAudio(ctx context.Context, src io.Reader, filename string, trim *audioTrimRange) (err error) {
	tmpInName := fmt.Sprintf(".upload-%d.tmp", time.Now().UnixNano())
	tmpIn, err := s.mediaRoot.Create(tmpInName)
	if err != nil {
		return err
	}
	defer func() {
		if rerr := s.mediaRoot.Remove(tmpInName); rerr != nil && !errors.Is(rerr, os.ErrNotExist) {
			err = errors.Join(err, rerr)
		}
	}()

	if _, err = io.Copy(tmpIn, src); err != nil {
		_ = tmpIn.Close() //nolint:errcheck // returning earlier copy error
		return err
	}
	if err = tmpIn.Close(); err != nil {
		return err
	}

	if trim == nil {
		return s.mediaRoot.Rename(tmpInName, filename)
	}

	trimCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()

	tmpOutName := fmt.Sprintf(".trim-%d.mp3", time.Now().UnixNano())
	defer func() {
		if err != nil {
			if rerr := s.mediaRoot.Remove(tmpOutName); rerr != nil && !errors.Is(rerr, os.ErrNotExist) {
				err = errors.Join(err, rerr)
			}
		}
	}()

	args := []string{"-y", "-v", "error"}
	if trim.startSec > 0 {
		args = append(args, "-ss", strconv.FormatFloat(trim.startSec, 'f', 2, 64))
	}
	if trim.durSec > 0 {
		args = append(args, "-t", strconv.FormatFloat(trim.durSec, 'f', 2, 64))
	}
	args = append(args, "-i", filepath.Join(s.cfg.MediaDir, tmpInName), "-vn", "-c:a", "libmp3lame", "-b:a", "192k", filepath.Join(s.cfg.MediaDir, tmpOutName))

	cmd := exec.CommandContext(trimCtx, "ffmpeg", args...)
	if out, cerr := cmd.CombinedOutput(); cerr != nil {
		return fmt.Errorf("ffmpeg trim: %s", strings.TrimSpace(string(out)))
	}
	return s.mediaRoot.Rename(tmpOutName, filename)
}
