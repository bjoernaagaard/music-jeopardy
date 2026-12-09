package main

import (
	"crypto/rand"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// config is the resolved startup configuration; every flag also reads a MUSIC_JEOPARDY_* environment variable.
type config struct {
	addr        string
	port        string
	dataDir     string
	passcode    string
	publicURL   string
	sourceDir   string
	tunnel      bool
	openBrowser bool
}

const passcodeFileName = "passcode.txt"

func envOr(name, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(name)); v != "" {
		return v
	}
	return fallback
}

func envBool(name string, fallback bool) bool {
	v, err := strconv.ParseBool(strings.TrimSpace(os.Getenv(name)))
	if err != nil {
		return fallback
	}
	return v
}

func defaultDataDir() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return "music-jeopardy"
	}
	return filepath.Join(home, "music-jeopardy")
}

func loadConfig(args []string) (config, error) {
	var c config
	fs := flag.NewFlagSet("music-jeopardy", flag.ContinueOnError)
	fs.StringVar(&c.addr, "addr", envOr("MUSIC_JEOPARDY_ADDR", ":8080"), "address to listen on; the default accepts phones on the same network")
	fs.StringVar(&c.dataDir, "data", envOr("MUSIC_JEOPARDY_DATA", defaultDataDir()), "folder for quiz.json, scores, and game-media/")
	fs.StringVar(&c.passcode, "passcode", envOr("MUSIC_JEOPARDY_PASSCODE", ""), "host passcode; generated and saved in the data folder when empty")
	fs.StringVar(&c.publicURL, "public-url", envOr("MUSIC_JEOPARDY_PUBLIC_URL", ""), "address players join, shown as the QR code; detected when empty")
	fs.StringVar(&c.sourceDir, "source-dir", envOr("MUSIC_JEOPARDY_SOURCE_DIR", ""), "folder of full-length tracks for the /clipper trimming tool (optional)")
	fs.BoolVar(&c.tunnel, "tunnel", envBool("MUSIC_JEOPARDY_TUNNEL", false), "share over the internet with a free Cloudflare quick tunnel (needs cloudflared)")
	fs.BoolVar(&c.openBrowser, "open", envBool("MUSIC_JEOPARDY_OPEN", true), "open the host page in your browser at startup")
	if err := fs.Parse(args); err != nil {
		return config{}, err
	}
	_, port, err := net.SplitHostPort(c.addr)
	if err != nil || port == "" {
		return config{}, fmt.Errorf("-addr %q must look like :8080 or 0.0.0.0:8080", c.addr)
	}
	c.port = port
	c.publicURL = strings.TrimRight(c.publicURL, "/")
	return c, nil
}

// resolvePasscode uses the configured passcode, else the saved one, else generates and saves a new one.
func resolvePasscode(c config) (string, error) {
	if p := strings.TrimSpace(c.passcode); p != "" {
		return p, nil
	}
	path := filepath.Join(c.dataDir, passcodeFileName)
	data, err := os.ReadFile(path) //nolint:gosec // G304: passcode file inside the configured data folder
	if err == nil {
		if p := strings.TrimSpace(string(data)); p != "" {
			return p, nil
		}
	} else if !errors.Is(err, fs.ErrNotExist) {
		return "", fmt.Errorf("read %s: %w", path, err)
	}
	p, err := newPasscode()
	if err != nil {
		return "", err
	}
	if err := os.WriteFile(path, []byte(p+"\n"), 0o600); err != nil {
		return "", fmt.Errorf("save passcode to %s: %w", path, err)
	}
	return p, nil
}

// newPasscode returns an eight-digit code grouped as 1234-5678, easy to type on a phone.
func newPasscode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(100_000_000))
	if err != nil {
		return "", fmt.Errorf("generate passcode: %w", err)
	}
	digits := fmt.Sprintf("%08d", n.Int64())
	return digits[:4] + "-" + digits[4:], nil
}
