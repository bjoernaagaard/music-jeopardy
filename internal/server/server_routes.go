package server

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"

	qrcode "github.com/skip2/go-qrcode"

	"github.com/bjoernaagaard/music-jeopardy/internal/quiz"
	"github.com/bjoernaagaard/music-jeopardy/internal/web"
)

// Config holds the runtime parameters for the Music Jeopardy HTTP and WebSocket server.
type Config struct {
	DataDir   string
	MediaDir  string
	SourceDir string
	// PublicURL is the join address shown as the lobby QR code; SetPublicURL can change it later.
	PublicURL    string
	HostPasscode string
	Logger       *slog.Logger
}

// ErrMissingPasscode is returned when the server is started without a host passcode.
var ErrMissingPasscode = errors.New("host passcode must not be empty")

// Server serves the phone buzzer publicly and the projector, host, and quiz API behind the host passcode.
type Server struct {
	cfg        Config
	engine     *quiz.Engine
	hub        *broadcastHub
	logger     *slog.Logger
	dataRoot   *os.Root
	mediaRoot  *os.Root
	sourceRoot *os.Root
	clipperMu  sync.Mutex
	auth       *hostAuth
	qrMu       sync.Mutex
	qrURL      string
	qrPNG      []byte
}

// New constructs a Server bound to engine and opens mediaDir with os.OpenRoot.
func New(engine *quiz.Engine, cfg Config) (*Server, error) {
	if cfg.Logger == nil {
		cfg.Logger = slog.New(slog.DiscardHandler)
	}
	passcode := strings.TrimSpace(cfg.HostPasscode)
	if passcode == "" {
		return nil, ErrMissingPasscode
	}
	if cfg.DataDir == "" {
		cfg.DataDir = filepath.Dir(cfg.MediaDir)
	}
	if err := os.MkdirAll(cfg.MediaDir, 0o750); err != nil {
		return nil, fmt.Errorf("create media dir %s: %w", cfg.MediaDir, err)
	}
	mediaRoot, err := os.OpenRoot(cfg.MediaDir)
	if err != nil {
		return nil, fmt.Errorf("open media root %s: %w", cfg.MediaDir, err)
	}
	dataRoot, err := openOptionalRoot(cfg.DataDir)
	if err != nil {
		_ = mediaRoot.Close() //nolint:errcheck // returning open error
		return nil, err
	}
	sourceRoot, err := openOptionalRoot(cfg.SourceDir)
	if err != nil {
		_ = mediaRoot.Close() //nolint:errcheck // returning open error
		closeRoot(dataRoot)
		return nil, err
	}
	return &Server{
		cfg:        cfg,
		engine:     engine,
		hub:        newBroadcastHub(engine, cfg.Logger),
		logger:     cfg.Logger,
		dataRoot:   dataRoot,
		mediaRoot:  mediaRoot,
		sourceRoot: sourceRoot,
		auth:       newHostAuth(passcode),
	}, nil
}

func openOptionalRoot(dir string) (*os.Root, error) {
	if strings.TrimSpace(dir) == "" {
		return nil, nil
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return nil, nil
		}
		return nil, fmt.Errorf("open root %s: %w", dir, err)
	}
	return root, nil
}

func closeRoot(root *os.Root) {
	if root != nil {
		_ = root.Close() //nolint:errcheck // cleanup on initialization failure
	}
}

// Close releases all opened directory roots.
func (s *Server) Close() error {
	var err error
	for _, root := range []*os.Root{s.mediaRoot, s.dataRoot, s.sourceRoot} {
		if root != nil {
			err = errors.Join(err, root.Close())
		}
	}
	return err
}

// Handler serves the phone buzzer at / and puts /board, /host, /clipper, /api/*, /media/*, the QR code,
// and the host and board WebSockets behind the host passcode.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", s.serveEmbeddedPage("dist/player.html"))
	mux.HandleFunc("GET /assets/{file}", s.serveEmbeddedAsset)
	mux.HandleFunc("GET /healthz", s.serveHealth)
	mux.HandleFunc("GET /ws/player", s.handlePlayerWS)
	mux.HandleFunc("GET /login", s.handleLoginGet)
	mux.HandleFunc("POST /login", s.handleLoginPost)
	mux.HandleFunc("POST /logout", s.handleLogoutPost)
	mux.HandleFunc("GET /board", s.requireHostPageAuth(s.serveEmbeddedPage("dist/board.html")))
	mux.HandleFunc("GET /host", s.requireHostPageAuth(s.serveEmbeddedPage("dist/host.html")))
	mux.HandleFunc("GET /clipper", s.requireHostPageAuth(s.serveClipperPage))
	mux.HandleFunc("GET /media/{file}", s.requireHostAPIAuth(s.serveMedia))
	mux.HandleFunc("GET /qr.png", s.requireHostAPIAuth(s.serveQR))
	mux.HandleFunc("GET /api/quiz", s.requireHostAPIAuth(s.handleGetQuiz))
	mux.HandleFunc("PUT /api/quiz", s.requireHostAPIAuth(s.handlePutQuiz))
	mux.HandleFunc("GET /api/media", s.requireHostAPIAuth(s.handleListMedia))
	mux.HandleFunc("POST /api/media", s.requireHostAPIAuth(s.handleUploadMedia))
	mux.HandleFunc("GET /api/clipper/tracks", s.requireHostAPIAuth(s.handleGetClipperTracks))
	mux.HandleFunc("GET /api/clipper/source/{clip}", s.requireHostAPIAuth(s.handleServeClipperSource))
	mux.HandleFunc("POST /api/clipper/render", s.requireHostAPIAuth(s.handleRenderClipperClip))
	mux.HandleFunc("GET /ws/board", s.requireHostAPIAuth(s.handleBoardWS))
	mux.HandleFunc("GET /ws/host", s.requireHostAPIAuth(s.handleHostWS))
	return http.NewCrossOriginProtection().Handler(mux)
}

func (s *Server) serveEmbeddedPage(assetPath string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		data, err := fs.ReadFile(web.Assets, assetPath)
		if err != nil {
			http.Error(w, "page not found", http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "same-origin")
		http.ServeContent(w, r, path.Base(assetPath), time.Time{}, bytes.NewReader(data))
	}
}

func (s *Server) serveEmbeddedAsset(w http.ResponseWriter, r *http.Request) {
	file := r.PathValue("file")
	if file == "" || strings.Contains(file, "/") || strings.Contains(file, "..") {
		http.NotFound(w, r)
		return
	}
	data, err := fs.ReadFile(web.Assets, path.Join("dist/assets", file))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	switch path.Ext(file) {
	case ".css":
		w.Header().Set("Content-Type", "text/css; charset=utf-8")
	case ".js":
		w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
	case ".svg":
		w.Header().Set("Content-Type", "image/svg+xml")
	case ".woff2":
		w.Header().Set("Content-Type", "font/woff2")
	case ".png":
		w.Header().Set("Content-Type", "image/png")
	default:
		w.Header().Set("Content-Type", "application/octet-stream")
	}
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeContent(w, r, file, time.Time{}, bytes.NewReader(data))
}

func (s *Server) serveMedia(w http.ResponseWriter, r *http.Request) {
	file := r.PathValue("file")
	if file == "" || strings.Contains(file, "/") || strings.Contains(file, "\\") || strings.Contains(file, "..") {
		http.NotFound(w, r)
		return
	}
	f, err := s.mediaRoot.Open(file)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			http.NotFound(w, r)
			return
		}
		http.Error(w, "cannot open media", http.StatusInternalServerError)
		return
	}
	defer f.Close() //nolint:errcheck // read-only media file close

	info, err := f.Stat()
	if err != nil || info.IsDir() {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeContent(w, r, file, info.ModTime(), f)
}

// SetPublicURL changes the join address shown in the lobby and encoded in the QR code.
func (s *Server) SetPublicURL(publicURL string) {
	s.engine.SetPublicURL(publicURL)
	s.hub.broadcastAll()
}

// qrPNGFor returns the QR code for the current join address, re-encoding only when it changed.
func (s *Server) qrPNGFor(publicURL string) ([]byte, error) {
	s.qrMu.Lock()
	defer s.qrMu.Unlock()
	if s.qrPNG != nil && s.qrURL == publicURL {
		return s.qrPNG, nil
	}
	png, err := qrcode.Encode(publicURL, qrcode.Medium, 512)
	if err != nil {
		return nil, err
	}
	s.qrURL, s.qrPNG = publicURL, png
	return png, nil
}

func (s *Server) serveQR(w http.ResponseWriter, r *http.Request) {
	png, err := s.qrPNGFor(s.engine.PublicURL())
	if err != nil {
		s.logger.ErrorContext(r.Context(), "encode qr code", "err", err)
		http.Error(w, "failed to render qr code", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeContent(w, r, "qr.png", time.Time{}, bytes.NewReader(png))
}

func (s *Server) serveHealth(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	if _, err := w.Write([]byte(`{"ok":true}`)); err != nil {
		s.logger.DebugContext(r.Context(), "write health response", "err", err)
	}
}
