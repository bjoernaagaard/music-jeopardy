package server

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"

	"github.com/bjoernaagaard/music-jeopardy/internal/quiz"
)

const maxMediaUploadBytes = 40 << 20 // 40 MiB

type quizAPIResponse struct {
	Board quiz.Board  `json:"board"`
	Media []mediaFile `json:"media"`
}

type mediaUploadResponse struct {
	File  mediaFile   `json:"file"`
	Media []mediaFile `json:"media"`
}

func (s *Server) handleGetQuiz(w http.ResponseWriter, r *http.Request) {
	media, err := s.listMedia()
	if err != nil {
		s.logger.ErrorContext(r.Context(), "list media files", "err", err)
		writeJSONError(r.Context(), s.logger, w, http.StatusInternalServerError, "could not list media files")
		return
	}
	writeJSON(r.Context(), s.logger, w, http.StatusOK, quizAPIResponse{
		Board: s.engine.Board(),
		Media: media,
	})
}

func (s *Server) handlePutQuiz(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 2<<20)
	var board quiz.Board
	if err := json.NewDecoder(r.Body).Decode(&board); err != nil {
		writeJSONError(r.Context(), s.logger, w, http.StatusBadRequest, "invalid quiz JSON: "+err.Error())
		return
	}
	if err := s.engine.SaveBoard(board); err != nil {
		writeJSONError(r.Context(), s.logger, w, http.StatusBadRequest, err.Error())
		return
	}
	s.hub.broadcastAll()
	media, err := s.listMedia()
	if err != nil {
		media = []mediaFile{}
	}
	writeJSON(r.Context(), s.logger, w, http.StatusOK, quizAPIResponse{
		Board: s.engine.Board(),
		Media: media,
	})
}

func (s *Server) handleListMedia(w http.ResponseWriter, r *http.Request) {
	media, err := s.listMedia()
	if err != nil {
		s.logger.ErrorContext(r.Context(), "list media files", "err", err)
		writeJSONError(r.Context(), s.logger, w, http.StatusInternalServerError, "could not list media files")
		return
	}
	writeJSON(r.Context(), s.logger, w, http.StatusOK, map[string][]mediaFile{"media": media})
}

func (s *Server) handleUploadMedia(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxMediaUploadBytes)
	if err := r.ParseMultipartForm(8 << 20); err != nil {
		writeJSONError(r.Context(), s.logger, w, http.StatusBadRequest, "upload must be multipart form data under 40 MB")
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeJSONError(r.Context(), s.logger, w, http.StatusBadRequest, "select an audio or image file to upload")
		return
	}
	defer file.Close() //nolint:errcheck // uploaded multipart file read complete

	rawName := strings.TrimSpace(r.FormValue("name"))
	if rawName == "" {
		rawName = header.Filename
	}
	startSec, hasStart, err := parseOptionalSeconds(r.FormValue("start_sec"))
	if err != nil {
		writeJSONError(r.Context(), s.logger, w, http.StatusBadRequest, "start time must be seconds (for example 30) or mm:ss")
		return
	}
	durSec, hasDur, err := parseOptionalSeconds(r.FormValue("duration_sec"))
	if err != nil {
		writeJSONError(r.Context(), s.logger, w, http.StatusBadRequest, "clip length must be seconds (for example 25)")
		return
	}

	var trim *audioTrimRange
	if hasStart || hasDur {
		trim = &audioTrimRange{startSec: startSec, durSec: durSec}
	}
	filename, kind, err := sanitizeMediaFilename(rawName, header.Filename, trim != nil)
	if err != nil {
		writeJSONError(r.Context(), s.logger, w, http.StatusBadRequest, err.Error())
		return
	}

	if err := s.saveUploadedAudio(r.Context(), file, filename, trim); err != nil {
		s.logger.ErrorContext(r.Context(), "save uploaded media", "file", filename, "err", err)
		writeJSONError(r.Context(), s.logger, w, http.StatusInternalServerError, "could not process media: "+err.Error())
		return
	}

	info, err := s.mediaRoot.Stat(filename)
	if err != nil {
		writeJSONError(r.Context(), s.logger, w, http.StatusInternalServerError, "saved file could not be inspected")
		return
	}
	media, err := s.listMedia()
	if err != nil {
		media = []mediaFile{}
	}
	writeJSON(r.Context(), s.logger, w, http.StatusCreated, mediaUploadResponse{
		File:  mediaFile{Name: filename, Bytes: info.Size(), Kind: kind},
		Media: media,
	})
}

// writeJSON writes v as a no-store JSON response; write failures are logged at debug level.
func writeJSON(ctx context.Context, logger *slog.Logger, w http.ResponseWriter, status int, v any) {
	data, err := json.Marshal(v)
	if err != nil {
		http.Error(w, "json encode error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if _, err := w.Write(data); err != nil {
		logger.DebugContext(ctx, "write json response", "err", err)
	}
}

// writeJSONError writes {"error": msg} with the given HTTP status.
func writeJSONError(ctx context.Context, logger *slog.Logger, w http.ResponseWriter, status int, msg string) {
	writeJSON(ctx, logger, w, status, map[string]string{"error": msg})
}
