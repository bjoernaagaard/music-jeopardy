package main

import (
	"context"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"runtime"
)

// lanURL returns http://<this computer's LAN address>:port so phones on the same network can join.
// It falls back to localhost when no network is up.
func lanURL(port string) string {
	return "http://" + net.JoinHostPort(lanIP(), port)
}

func lanIP() string {
	// Dialing UDP sends no packets; it only asks the OS which local address routes outward.
	if conn, err := (&net.Dialer{}).DialContext(context.Background(), "udp", "192.0.2.1:9"); err == nil {
		defer conn.Close() //nolint:errcheck // probe socket
		if addr, ok := conn.LocalAddr().(*net.UDPAddr); ok && !addr.IP.IsLoopback() {
			return addr.IP.String()
		}
	}
	addrs, err := net.InterfaceAddrs()
	if err == nil {
		for _, a := range addrs {
			if ipNet, ok := a.(*net.IPNet); ok && ipNet.IP.To4() != nil && !ipNet.IP.IsLoopback() {
				return ipNet.IP.String()
			}
		}
	}
	return "localhost"
}

// openBrowser opens url in the default browser; it does nothing when no desktop is available.
func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.CommandContext(context.Background(), "open", url) //nolint:gosec // G204: fixed program; url is our own localhost address
	case "windows":
		cmd = exec.CommandContext(context.Background(), "rundll32", "url.dll,FileProtocolHandler", url) //nolint:gosec // G204: fixed program; url is our own localhost address
	default:
		if os.Getenv("DISPLAY") == "" && os.Getenv("WAYLAND_DISPLAY") == "" {
			return
		}
		cmd = exec.CommandContext(context.Background(), "xdg-open", url) //nolint:gosec // G204: fixed program; url is our own localhost address
	}
	_ = cmd.Start() //nolint:errcheck // best effort; the banner prints the same address
}

// say writes terminal output; a closed terminal is not worth failing over.
func say(w io.Writer, format string, args ...any) {
	if _, err := fmt.Fprintf(w, format, args...); err != nil {
		return
	}
}

type banner struct {
	joinURL     string
	localURL    string
	passcode    string
	dataDir     string
	exampleQuiz bool
	tunnel      bool
}

func printBanner(w io.Writer, b banner) {
	lines := []string{
		"",
		"Music Jeopardy is running.",
		"",
		"  Host remote (this computer):  " + b.localURL + "/host",
		"  Projector screen:             " + b.joinURL + "/board",
		"  Players join on their phones: " + b.joinURL + "   (or scan the QR code on the projector)",
		"  Host passcode:                " + b.passcode,
		"",
		"  Your quiz:   " + b.dataDir + string(os.PathSeparator) + "quiz.json",
		"  Your media:  " + b.dataDir + string(os.PathSeparator) + "game-media",
	}
	if b.exampleQuiz {
		lines = append(lines, "", "  First start: an example quiz was created. Edit it under Rediger on the host page.")
	}
	if b.tunnel {
		lines = append(lines, "", "  Starting an internet link (Cloudflare quick tunnel)...")
	} else {
		lines = append(lines, "", "  Phones must be on the same Wi-Fi. Add -tunnel to share over the internet instead.")
	}
	lines = append(lines, "", "Press Ctrl+C to stop.", "")
	for _, l := range lines {
		say(w, "%s\n", l)
	}
}
