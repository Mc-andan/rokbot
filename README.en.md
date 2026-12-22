<div align="center">
  <img src="scripts/site-assets/logo-256.png" width="96" height="96" alt="RokBot Logo" />
  <h1>RokBot</h1>
  <p><strong>Self-hosted multi-Bot AI workspace built 100% from scratch</strong></p>
  <p>Host Runtime · Sandboxed Cloud Computer (Box) · Web · macOS / Windows / Linux · Android · iOS</p>
  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-RokBot%20Noncommercial%201.0-111111?style=flat-square" alt="License" /></a>
    <img src="https://img.shields.io/badge/Node-%3E%3D24.22.1-339933?style=flat-square" alt="Node" />
    <img src="https://img.shields.io/badge/pnpm-%3E%3D12.16.1-F69220?style=flat-square" alt="pnpm" />
    <img src="https://img.shields.io/badge/Platforms-Web%20%7C%20Desktop%20%7C%20Android%20%7C%20iOS-2563EB?style=flat-square" alt="Platforms" />
  </p>
  <p>
    <a href="README.md">简体中文</a> · <strong>English</strong>
  </p>
</div>

---

> **License Notice**: This repository is licensed under the **[RokBot Noncommercial License 1.0](LICENSE)** (`LicenseRef-RokBot-Noncommercial-1.0`). **Commercial use of any kind is strictly prohibited.** Personal use, self-hosting, research, modification, and free sharing under the same noncommercial terms are permitted.

## Screenshots

| Desktop (macOS / Windows / Linux) | Android (Compose) | iOS (SwiftUI) |
| :---: | :---: | :---: |
| <img src="scripts/site-assets/desktop-chat.png" width="380" alt="Desktop Chat" /> | <img src="scripts/site-assets/android-chat.png" width="180" alt="Android Chat" /> | <img src="scripts/site-assets/ios-chat.png" width="180" alt="iOS Chat" /> |

| Interactive Canvas | Usage Analytics | Plugin Marketplace |
| :---: | :---: | :---: |
| <img src="scripts/site-assets/canvas-share.png" width="260" alt="Canvas Share" /> | <img src="scripts/site-assets/usage-analytics.png" width="260" alt="Usage Analytics" /> | <img src="scripts/site-assets/web-plugins.png" width="260" alt="Web Plugins" /> |

## Features

- **Multi-Bot Collaboration**: Persistent Markdown memory & instructions editors, collapsible inter-Bot exchanges with read-only transcript viewer, rich-text Skill chips (`sand-workflow:` / `sand-skill:`), link long-press action menus, quote replies, and in-chat search.
- **Self-Hosted Host Runtime**: Node.js + TypeScript + SQLite with multi-tenant isolation, API key & OAuth model providers, hot-reloading per-Bot model routing, usage ledger analytics, and CSV export.
- **Sandboxed Cloud Computer (`box-native`)**: Isolated `boxd` (`rokbot-box/v1`) desktop container supporting exec, window management, noVNC live viewing & takeover, fork instances, and clipboard sync.
- **Interactive Canvas**: Generate, preview, and share interactive HTML/JS apps with visibility controls.
- **Native Clients**: Shared `@rokbot/protocol` and `@rokbot/design-tokens` powering Web (React 19 + Vite), Electron Desktop, Android (Kotlin + Jetpack Compose), and iOS (SwiftUI).
- **Voice & Notifications**: Realtime voice calls, voice memo transcription & continuous playback, TTS synthesis, SSE notifications, and multi-account switching.
- **Incremental Updates**: `RBDELTA1` binary delta generator and Cloudflare R2 + Workers CDN distribution pipeline.

## Repository Layout

```text
.
├── packages/
│   ├── protocol/         # @rokbot/protocol — TypeScript types, Zod schemas, HTTP/SSE client
│   ├── design-tokens/    # @rokbot/design-tokens — Tokens, CSS/Kotlin/Swift generators & assets
│   ├── host-native/      # @rokbot/host-native — Self-hosted server, model router, plugins, SQLite
│   └── web-ui/           # @rokbot/web-ui — React 19 + Vite web workspace
├── desktop-app/          # @rokbot/desktop-app — Electron desktop app
├── android-native/       # Native Android client (Kotlin + Jetpack Compose)
├── ios-native/           # Native iOS client (SwiftUI)
├── box-native/           # boxd daemon, Docker image, and Compose stack
├── cloudflare/           # Cloudflare Workers CDN & R2 updater backend
├── scripts/              # Release publishing & RBDELTA1 delta tools
├── spec/                 # API contract & UX specification
└── docs/                 # Architecture, deployment, clients, and plugin guides
```

## Quick Start

### Docker Compose (Host + Box)

```bash
cd box-native
docker compose -f docker-compose.native.yml up -d --build
```

Default endpoint: `http://127.0.0.1:18990` (Web UI at `/web/`, Admin Console at `/admin/`).

### Local Development

Requirements: `Node.js >= 24.22.1`, `pnpm >= 12.16.1`.

```bash
pnpm install
pnpm --filter @rokbot/protocol build && pnpm --filter @rokbot/protocol test
pnpm --filter @rokbot/design-tokens build
pnpm --filter @rokbot/host-native build && pnpm --filter @rokbot/host-native test
pnpm --filter @rokbot/web-ui build && pnpm --filter @rokbot/web-ui test
pnpm --filter @rokbot/desktop-app build && pnpm --filter @rokbot/desktop-app test
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Client Builds & Signing](docs/CLIENTS.md)
- [Plugin System & Authoring](docs/PLUGINS.md)
- [API Contract](spec/API_CONTRACT.md) · [UX Specification](spec/UX_SPEC.md)
- [Security Policy](SECURITY.md) · [Contributing](CONTRIBUTING.md)

## License

Copyright (c) 2026 RokBot contributors.

Licensed under the **[RokBot Noncommercial License 1.0](LICENSE)** (`LicenseRef-RokBot-Noncommercial-1.0`). Commercial use is **not** permitted without a separate written commercial license from the copyright holder.
