// Command music-jeopardy runs a music Jeopardy quiz: a projector board, a host remote, and phone buzzers.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"github.com/bjoernaagaard/music-jeopardy/internal/quiz"
	"github.com/bjoernaagaard/music-jeopardy/internal/server"
)

func main() {
	if err := run(); err != nil {
		say(os.Stderr, "music-jeopardy: %v\n", err)
		os.Exit(1)
	}
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	cfg, err := loadConfig(os.Args[1:])
	if err != nil {
		return err
	}
	app, err := startApp(cfg)
	if err != nil {
		return err
	}
	defer app.srv.Close() //nolint:errcheck // process exiting

	ln, err := (&net.ListenConfig{}).Listen(ctx, "tcp", cfg.addr)
	if err != nil {
		return fmt.Errorf("listen on %s: %w (is another copy already running? try -addr :8081)", cfg.addr, err)
	}
	httpServer := &http.Server{Handler: app.srv.Handler(), ReadHeaderTimeout: 10 * time.Second}
	errCh := make(chan error, 1)
	go func() {
		if err := httpServer.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	printBanner(os.Stdout, app.banner)
	var tunnel sync.WaitGroup
	if cfg.tunnel {
		tunnel.Go(func() {
			runTunnel(ctx, cfg.port, func(url string) {
				app.srv.SetPublicURL(url)
				say(os.Stdout, "\n  Internet link: %s\n  The QR code on the projector now points here. The link can take up to a minute to start working.\n\n", url)
			})
		})
	}
	if cfg.openBrowser {
		openBrowser(app.banner.localURL + "/host")
	}

	var runErr error
	select {
	case <-ctx.Done():
		say(os.Stdout, "%s\n", "\nStopping Music Jeopardy.")
	case runErr = <-errCh:
		stop()
	}
	shutdownCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	runErr = errors.Join(runErr, httpServer.Shutdown(shutdownCtx))
	tunnel.Wait()
	return runErr
}

type app struct {
	srv    *server.Server
	banner banner
}

// startApp prepares the data folder, passcode, and quiz engine, and builds the HTTP server.
func startApp(cfg config) (app, error) {
	logger := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelWarn}))
	created, err := quiz.EnsureQuiz(cfg.dataDir)
	if err != nil {
		return app{}, err
	}
	passcode, err := resolvePasscode(cfg)
	if err != nil {
		return app{}, err
	}
	publicURL := cfg.publicURL
	if publicURL == "" {
		publicURL = lanURL(cfg.port)
	}
	engine, err := quiz.NewEngine(filepath.Join(cfg.dataDir, "quiz.json"), filepath.Join(cfg.dataDir, "state.json"), publicURL, logger)
	if err != nil {
		return app{}, err
	}
	srv, err := server.New(engine, server.Config{
		DataDir:      cfg.dataDir,
		MediaDir:     filepath.Join(cfg.dataDir, "game-media"),
		SourceDir:    cfg.sourceDir,
		PublicURL:    publicURL,
		HostPasscode: passcode,
		Logger:       logger,
	})
	if err != nil {
		return app{}, err
	}
	return app{srv: srv, banner: banner{
		joinURL:     publicURL,
		localURL:    "http://localhost:" + cfg.port,
		passcode:    passcode,
		dataDir:     cfg.dataDir,
		exampleQuiz: created,
		tunnel:      cfg.tunnel,
	}}, nil
}
