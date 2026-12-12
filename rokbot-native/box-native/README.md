# RokBot Native Box (`box-native`)

Cleanroom multi-arch (`linux/amd64`, `linux/arm64`) execution computer for RokBot Native (Track B):

- `PROTOCOL.md` — HTTP/1.1 + NDJSON wire contract (`rokbot-box/v1`).
- `daemon/` — `boxd` Go daemon (`cmd/boxd`, `internal/{httpx,pathguard,execsvc,filesvc,gui,forksvc,server}`).
- `docker/` — Multi-stage Debian Bookworm image with `boxd`, Xvnc, Openbox, noVNC + websockify (`:6080` and token-routed `:6081`), Chromium, Node.js, Python 3, Playwright MCP, and `supervisord`.
- `docker-compose.native.yml` — Runs `host-native` (`../packages/host-native`) alongside `box-native`.

## Local development & verification

```bash
cd daemon
go vet ./...
go test -v ./...
go build ./cmd/boxd
```

Run `boxd` locally (uses the `fake` GUI backend on macOS):

```bash
BOXD_TOKEN="0123456789abcdef0123456789abcdef" \
BOXD_EXEC_ADDR="127.0.0.1:1337" \
BOXD_WINDOW_ADDR="127.0.0.1:1339" \
BOXD_VNC_TOKEN_FILE="/tmp/boxd-vnc-tokens" \
./boxd
```

## Multi-arch Docker build & Compose

```bash
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -f docker/Dockerfile \
  -t rokbot/box-native:dev .

docker compose -f docker-compose.native.yml up --build
```
