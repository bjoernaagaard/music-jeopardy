# The web frontend is prebuilt in internal/web/dist, so the image only needs Go.
FROM docker.io/library/golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/music-jeopardy ./cmd/music-jeopardy

FROM docker.io/cloudflare/cloudflared:latest AS cloudflared

FROM docker.io/library/alpine:3.22
RUN apk add --no-cache ca-certificates ffmpeg
COPY --from=cloudflared /usr/local/bin/cloudflared /usr/local/bin/cloudflared
COPY --from=build /out/music-jeopardy /usr/local/bin/music-jeopardy
ENV MUSIC_JEOPARDY_DATA=/data \
    MUSIC_JEOPARDY_OPEN=false
VOLUME /data
EXPOSE 8080
ENTRYPOINT ["music-jeopardy"]
