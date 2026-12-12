# `@rokbot/host-native`

Cleanroom unified RokBot Host server and Agent kernel written from scratch in TypeScript + Node.js 22+ + `better-sqlite3` (SQLite WAL).

Implements `rokbot-native/spec/API_CONTRACT.md`, uses `@rokbot/protocol`, and integrates with `boxd` (`rokbot-box/v1`).

## Quick Start

```bash
# From rokbot-native/
pnpm install
pnpm --filter @rokbot/host-native build
pnpm --filter @rokbot/host-native test

# Start on port 18990 with the built-in Demo LLM enabled by default:
node packages/host-native/dist/cli.js --port 18990 --data ./.data
# or:
pnpm --filter @rokbot/host-native start
```

On startup, the CLI auto-initializes the `admin` user (if not yet initialized), prints a 5-minute 6-digit pairing code, and serves:
- Health: `GET /health`
- Web UI: `GET /web/` and `/web/login` (from `ROKBOT_WEB_DIST`, default `../web-ui/dist`)
- Admin Console: `GET /admin/`
- Device RPCs: `POST /api/<method>` and `GET|POST|PUT|DELETE /local/*`
- SSE Streams: `GET /events` and `GET /notifications/events`
- Voice WebSocket: `GET /local/voice/realtime`
- VNC Proxy: `GET /vnc/<slot>/*` and `websockify`

## Built-in Demo LLM Trigger Keywords

When no external API key is configured (or `ROKBOT_DEMO_LLM=1`), the deterministic Demo LLM provider handles turns based on case-insensitive keywords in the prompt:

| Keyword(s) in prompt | Behaviour produced |
|---|---|
| `table`, `markdown`, `code`, `report` | Streams a Markdown table and a fenced TypeScript code block. |
| `think`, `reasoning`, `analyze` | Streams a `reasoning` / thinking transcript block before the reply. |
| `tool`, `calc`, `search`, `exec` | Emits a `demo_calculator` tool call, executes it, appends `tool-call` + `tool-result`, then streams the final answer. |
| `approve`, `approval`, `permission`, `sudo` | Creates an interactive approval card (`auto-review-approval`, or `local-tool-permission` if `local-tool` is in prompt) with a 30-minute TTL (`allow-once` / `always-allow` / `deny`). |
| `form`, `survey`, `question`, `widget` | Creates a `user-form` card (`fields` for select/text/boolean), or a `widget` choice card when `widget` is present. |
| `image`, `picture`, `photo`, `chart`, `screenshot` | Generates a valid PNG in the agent attachments directory and emits a `send-message` image card (`type: "image"`) fetchable via `readAttachmentImage`. |
| `slow` | Streams chunks slowly so `interruptAgentRun` can abort mid-turn. |
| Group chat (`isGroup: true`) | Sequential multi-bot turn-taking (`author: { id, name, kind: "agent" }`), respecting `@Name` mentions or cycling through group members. |

## Environment Variables

- `PORT` (default `18990`), `HOST` (default `127.0.0.1`)
- `ROKBOT_DATA_DIR` (default `./.data`)
- `ROKBOT_DEMO_LLM` (`1` forces Demo LLM; defaults to Demo when no real provider API key is set)
- `ROKBOT_WEB_DIST` (default `../web-ui/dist`)
- `ROKBOT_ADMIN_PASSWORD` (optional initial admin password for CLI auto-init)
- `ROKBOT_BOX_EXEC_URL`, `ROKBOT_BOX_WINDOW_URL`, `ROKBOT_BOX_VNC_URL` / `ROKBOT_BOX_NOVNC_URL`, `ROKBOT_BOX_TOKEN`
