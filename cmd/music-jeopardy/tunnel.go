package main

import (
	"bufio"
	"context"
	"os"
	"os/exec"
	"regexp"
)

var quickTunnelURL = regexp.MustCompile(`https://[a-z0-9-]+\.trycloudflare\.com`)

// runTunnel starts a Cloudflare quick tunnel to the local port and calls onReady with its public URL.
// It needs the cloudflared program and no Cloudflare account; it stops when ctx ends.
func runTunnel(ctx context.Context, port string, onReady func(url string)) {
	path, err := exec.LookPath("cloudflared")
	if err != nil {
		say(os.Stderr, "%s\n", "\n  -tunnel needs cloudflared. Install it from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/")
		say(os.Stderr, "%s\n", "  Until then, phones can join over the same Wi-Fi.")
		return
	}
	cmd := exec.CommandContext(ctx, path, "tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:"+port) //nolint:gosec // G204: fixed cloudflared arguments
	stderr, err := cmd.StderrPipe()
	if err != nil {
		say(os.Stderr, "  tunnel: %v\n", err)
		return
	}
	if err := cmd.Start(); err != nil {
		say(os.Stderr, "  tunnel: start cloudflared: %v\n", err)
		return
	}
	scanner := bufio.NewScanner(stderr)
	announced := false
	for scanner.Scan() {
		if url := quickTunnelURL.FindString(scanner.Text()); url != "" && !announced {
			announced = true
			onReady(url)
		}
	}
	if err := cmd.Wait(); err != nil && ctx.Err() == nil {
		say(os.Stderr, "  tunnel stopped: %v\n", err)
	}
}
