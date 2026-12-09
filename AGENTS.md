# Music Jeopardy

Go server (`cmd/music-jeopardy`, `internal/quiz`, `internal/server`) with an embedded React frontend (`internal/web/src`, built into `internal/web/dist`). See [README.md](README.md) for gameplay, options and the quiz format.

## Working on the code

- After editing `internal/web/src`, run `pnpm run build:web` and commit `internal/web/dist/`; the Go binary embeds it with `go:embed`.
- After changing Go wire types in `internal/quiz/wire_types.go` or `board.go`, run `tygo generate`.
- Run `mise run ci` before pushing. It fails if `internal/web/dist` or generated types are stale.
- Test against a scratch data folder (`go run ./cmd/music-jeopardy -data ./dev-data -addr :18080 -open=false`), never a real quiz folder.
- Screen text is Danish; keep new strings Danish and short.
