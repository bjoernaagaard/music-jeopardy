# Music Jeopardy

A music quiz in the style of Jeopardy. The board and music play on a projector, the host runs the game from a phone or laptop, and every team buzzes in on their own phones. The screens are in Danish.

Everything runs from one small program on one computer. There is nothing to install besides that program, and nothing is sent to anyone else.

## Start a quiz

1. Download the file for your computer from [Releases](https://github.com/bjoernaagaard/music-jeopardy/releases/latest):
   - Mac: `music-jeopardy_<version>_macos_arm64.tar.gz` (Apple silicon) or `_amd64` (Intel)
   - Windows: `music-jeopardy_<version>_windows_amd64.zip`
   - Linux: `music-jeopardy_<version>_linux_amd64.tar.gz`
2. Unpack it and double-click `music-jeopardy`.
   - Mac, first time only: right-click the file, choose **Open**, then **Open** again.
   - Windows, first time only: choose **More info**, then **Run anyway**.
3. A window opens with your addresses and a **host passcode**, and your browser opens the host page. Log in with the passcode.
4. On the computer connected to the projector and speakers, open the **Projector screen** address from the window and click **Slå lyd til**.
5. Players scan the QR code on the projector with their phones and join with a team name.

Your quiz lives in a folder called `music-jeopardy` in your home folder. The first start creates an example quiz there, so you can try everything straight away. The passcode is saved in the same folder, so it stays the same next time.

### Phones on another network

By default, phones must be on the same Wi-Fi as the computer running the quiz. If that does not work (many office and guest networks block it), start the program with `-tunnel`:

```sh
./music-jeopardy -tunnel
```

This opens a free, temporary internet address through [Cloudflare](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/), and the QR code switches to it automatically. It needs the `cloudflared` program ([download](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)); the container image below already includes it. The address can take up to a minute to start working.

### Run it in a container

```sh
docker run -p 8080:8080 -v "$PWD/music-jeopardy-data:/data" -e MUSIC_JEOPARDY_TUNNEL=true ghcr.io/bjoernaagaard/music-jeopardy
```

Or use [compose.yaml](compose.yaml) with `docker compose up`. The passcode appears in the logs and in `music-jeopardy-data/passcode.txt`. Inside a container the program cannot see your computer's network address, so either keep the tunnel on or set `MUSIC_JEOPARDY_PUBLIC_URL` to the address phones should use, for example `http://192.168.1.20:8080`.

## Make your own quiz

Open **Rediger** on the host page. Tap a tile to change its question, answer and points, and upload a sound clip, an answer clip and an answer picture. Tap a category name to rename it. Changes save straight away.

You can also edit `quiz.json` in the quiz folder with any text editor and choose **Genindlæs quiz** on the host page. Sound, pictures and videos go in the `game-media` folder next to it.

| Field in `quiz.json` | What it does |
| --- | --- |
| `categories[].clues[].prompt` | Question shown on the projector and phones |
| `clip` | Sound played when the tile opens (mp3, m4a, wav, ogg, opus) |
| `answer` | Answer shown to the host, and to everyone on reveal |
| `answer_clip`, `answer_image` | Sound and picture used on reveal, for example the original song behind a sample |
| `warmup` | A practice question for testing phones before the game; it scores nothing |
| `interludes` | Videos (mp4, webm) you can show full screen during breaks from **Genveje** |

Clips can be trimmed while uploading if `ffmpeg` is installed. Bring your own music: the program ships with no audio.

## How a round works

1. The host taps a tile. The projector counts down 3 seconds, then the clip starts and buzzers open.
2. The first team to buzz wins the race. The music pauses and the team has 5 seconds to answer out loud. Buzz times are corrected for each phone's network delay.
3. The host taps **Rigtigt** or **Forkert**. A wrong answer subtracts the points, as in Jeopardy (turn this off under **Genveje**), and the other teams can buzz again.
4. **Vis svar** reveals the answer with its picture and answer clip.

Several screens can show the board at once. On every screen except the one with speakers, choose **Kun skærm (uden lyd)** so the sound does not echo.

## Options

Every option can also be set with an environment variable.

| Option | Environment variable | Default | Meaning |
| --- | --- | --- | --- |
| `-data` | `MUSIC_JEOPARDY_DATA` | `~/music-jeopardy` | Folder with `quiz.json`, scores and `game-media` |
| `-addr` | `MUSIC_JEOPARDY_ADDR` | `:8080` | Address and port to listen on |
| `-passcode` | `MUSIC_JEOPARDY_PASSCODE` | generated | Host passcode for the projector and host pages |
| `-public-url` | `MUSIC_JEOPARDY_PUBLIC_URL` | detected | Address encoded in the QR code |
| `-tunnel` | `MUSIC_JEOPARDY_TUNNEL` | off | Share over the internet with a Cloudflare quick tunnel |
| `-open` | `MUSIC_JEOPARDY_OPEN` | on | Open the host page in the browser at startup |
| `-source-dir` | `MUSIC_JEOPARDY_SOURCE_DIR` | none | Full-length tracks for the `/clipper` trimming tool |

## Development

The server is Go and the screens are React, built into the program. [mise](https://mise.jdx.dev) installs the pinned tools.

```sh
mise install
pnpm install
pnpm run build:web            # rebuild internal/web/dist after changing internal/web/src
go run ./cmd/music-jeopardy -data ./dev-data
mise run ci                   # format, lint, types, build and vulnerability checks
```

Run `tygo generate` after changing the Go types in `internal/quiz/wire_types.go` or `board.go`. Releases are built by GoReleaser when a `v*` tag is pushed.

## License

[MIT](LICENSE)
