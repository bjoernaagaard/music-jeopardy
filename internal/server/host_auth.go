package server

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"html"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	hostSessionCookieName = "mj_host_session"
	hostSessionTTL        = 7 * 24 * time.Hour
	maxLoginFailuresPerIP = 10
	loginFailureWindow    = time.Minute
)

type hostAuth struct {
	passcodeHash [32]byte
	signingKey   []byte

	mu       sync.Mutex
	failures map[string][]time.Time
}

func newHostAuth(passcode string) *hostAuth {
	passHash := sha256.Sum256([]byte(passcode))
	mac := hmac.New(sha256.New, []byte(passcode))
	_, _ = mac.Write([]byte("music-jeopardy-host-session-v1"))
	return &hostAuth{
		passcodeHash: passHash,
		signingKey:   mac.Sum(nil),
		failures:     make(map[string][]time.Time),
	}
}

func (a *hostAuth) verifyPasscode(candidate string) bool {
	sum := sha256.Sum256([]byte(candidate))
	return subtle.ConstantTimeCompare(sum[:], a.passcodeHash[:]) == 1
}

func (a *hostAuth) issueCookieValue(now time.Time) string {
	exp := strconv.FormatInt(now.Add(hostSessionTTL).Unix(), 10)
	sig := a.sign(exp)
	return exp + "." + sig
}

func (a *hostAuth) validRequest(r *http.Request) bool {
	c, err := r.Cookie(hostSessionCookieName)
	if err != nil || c.Value == "" {
		return false
	}
	expStr, sigHex, ok := strings.Cut(c.Value, ".")
	if !ok || expStr == "" || sigHex == "" {
		return false
	}
	expUnix, err := strconv.ParseInt(expStr, 10, 64)
	if err != nil || time.Now().Unix() >= expUnix {
		return false
	}
	expected := a.sign(expStr)
	return hmac.Equal([]byte(sigHex), []byte(expected))
}

func (a *hostAuth) sign(payload string) string {
	mac := hmac.New(sha256.New, a.signingKey)
	_, _ = mac.Write([]byte(payload))
	return hex.EncodeToString(mac.Sum(nil))
}

func (a *hostAuth) allowAttempt(ip string, now time.Time) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	cutoff := now.Add(-loginFailureWindow)
	recent := a.failures[ip][:0]
	for _, ts := range a.failures[ip] {
		if ts.After(cutoff) {
			recent = append(recent, ts)
		}
	}
	if len(recent) == 0 {
		delete(a.failures, ip)
		return true
	}
	a.failures[ip] = recent
	return len(recent) < maxLoginFailuresPerIP
}

func (a *hostAuth) recordFailure(ip string, now time.Time) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.failures[ip] = append(a.failures[ip], now)
}

func (a *hostAuth) clearFailures(ip string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	delete(a.failures, ip)
}

func clientIP(r *http.Request) string {
	if cf := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); cf != "" {
		return cf
	}
	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		first, _, _ := strings.Cut(xff, ",")
		if trimmed := strings.TrimSpace(first); trimmed != "" {
			return trimmed
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil && host != "" {
		return host
	}
	return r.RemoteAddr
}

func isSecureRequest(r *http.Request) bool {
	if r.TLS != nil {
		return true
	}
	return strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
}

func sanitizeNextPath(raw string) string {
	switch strings.TrimSpace(raw) {
	case "/board":
		return "/board"
	case "/clipper":
		return "/clipper"
	case "/host":
		return "/host"
	default:
		return "/host"
	}
}

func (s *Server) requireHostPageAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if s.auth.validRequest(r) {
			next(w, r)
			return
		}
		target := sanitizeNextPath(r.URL.Path)
		http.Redirect(w, r, "/login?next="+url.QueryEscape(target), http.StatusSeeOther)
	}
}

func (s *Server) requireHostAPIAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if s.auth.validRequest(r) {
			next(w, r)
			return
		}
		writeJSONError(r.Context(), s.logger, w, http.StatusUnauthorized, "host sign-in required")
	}
}

func (s *Server) handleLoginGet(w http.ResponseWriter, r *http.Request) {
	nextPath := sanitizeNextPath(r.URL.Query().Get("next"))
	if s.auth.validRequest(r) {
		http.Redirect(w, r, nextPath, http.StatusSeeOther)
		return
	}
	s.renderLoginPage(w, r, http.StatusOK, nextPath, "")
}

func (s *Server) handleLoginPost(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 4<<10)
	if err := r.ParseForm(); err != nil {
		s.renderLoginPage(w, r, http.StatusBadRequest, "/host", "Ugyldig formular.")
		return
	}
	nextPath := sanitizeNextPath(r.FormValue("next"))
	ip := clientIP(r)
	now := time.Now()
	if !s.auth.allowAttempt(ip, now) {
		s.renderLoginPage(w, r, http.StatusTooManyRequests, nextPath, "For mange forkerte forsøg. Prøv igen om et minut.")
		return
	}
	passcode := strings.TrimSpace(r.FormValue("passcode"))
	if !s.auth.verifyPasscode(passcode) {
		s.auth.recordFailure(ip, now)
		s.renderLoginPage(w, r, http.StatusUnauthorized, nextPath, "Forkert kode.")
		return
	}
	s.auth.clearFailures(ip)
	http.SetCookie(w, s.newHostCookie(r, s.auth.issueCookieValue(now), int(hostSessionTTL.Seconds())))
	http.Redirect(w, r, nextPath, http.StatusSeeOther)
}

func (s *Server) handleLogoutPost(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, s.newHostCookie(r, "", -1))
	http.Redirect(w, r, "/login", http.StatusSeeOther)
}

func (s *Server) newHostCookie(r *http.Request, value string, maxAge int) *http.Cookie {
	return &http.Cookie{ //nolint:gosec // G124: Secure tracks TLS/X-Forwarded-Proto so HTTPS behind Cloudflare sets Secure while local HTTP tests work
		Name:     hostSessionCookieName,
		Value:    value,
		Path:     "/",
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   isSecureRequest(r),
		SameSite: http.SameSiteLaxMode,
	}
}

func (s *Server) renderLoginPage(w http.ResponseWriter, r *http.Request, status int, nextPath, errMsg string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Referrer-Policy", "same-origin")
	w.WriteHeader(status)

	errBlock := ""
	if errMsg != "" {
		errBlock = fmt.Sprintf(`<p class="err" role="alert">%s</p>`, html.EscapeString(errMsg))
	}
	destLabel := "Værtsstudie"
	if nextPath == "/board" {
		destLabel = "Projektortavle"
	}

	page := fmt.Sprintf(`<!doctype html>
<html lang="da">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content">
<meta name="theme-color" content="#141210">
<meta name="color-scheme" content="dark">
<title>Log ind — %s</title>
<style>
:root{color-scheme:dark;--bg:#141210;--card:#1b1816;--fg:#f2ece2;--muted:#a39b90;--accent:#d96b43;--border:rgba(242,236,226,.14)}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html{overscroll-behavior:none;-webkit-text-size-adjust:100%%}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:calc(24px + env(safe-area-inset-top,0px)) 24px calc(24px + env(safe-area-inset-bottom,0px));background:var(--bg);color:var(--fg);font-family:ui-sans-serif,system-ui,-apple-system,sans-serif}
main{width:100%%;max-width:380px;background:var(--card);border:1px solid var(--border);border-radius:4px;padding:28px}
.kicker{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted);margin:0 0 8px}
h1{font-family:Georgia,"Times New Roman",serif;font-weight:400;font-size:28px;margin:0 0 20px;letter-spacing:-.015em}
label{display:block;font-size:12px;color:var(--muted);margin-bottom:6px}
input[type=password]{width:100%%;height:44px;padding:0 12px;border-radius:4px;border:1px solid var(--border);background:var(--bg);color:var(--fg);font-size:16px}
input[type=password]:focus{outline:2px solid var(--accent);outline-offset:1px}
button{margin-top:16px;width:100%%;height:44px;border:0;border-radius:4px;background:var(--fg);color:var(--bg);font-size:14px;font-weight:600;cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none}
button:active{transform:scale(.98)}
.err{margin:12px 0 0;font-size:13px;color:var(--accent)}
.back{display:inline-flex;align-items:center;min-height:44px;margin-top:8px;font-size:12px;color:var(--muted);text-decoration:none;touch-action:manipulation}
.back:hover{color:var(--fg)}
</style>
</head>
<body>
<main>
<p class="kicker">%s</p>
<h1>Indtast værtens kode</h1>
<form method="post" action="/login">
<input type="hidden" name="next" value="%s">
<label for="passcode">Kode</label>
<input id="passcode" name="passcode" type="password" autocomplete="current-password" required autofocus>
%s
<button type="submit">Fortsæt</button>
</form>
<a class="back" href="/">← Tilbage til buzzeren</a>
</main>
</body>
</html>`, html.EscapeString(destLabel), html.EscapeString(destLabel), html.EscapeString(nextPath), errBlock)
	if _, err := w.Write([]byte(page)); err != nil {
		s.logger.DebugContext(r.Context(), "write login page", "err", err)
	}
}
