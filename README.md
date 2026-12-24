<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/en/banner-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/screenshots/en/banner-light.png" />
    <img src="docs/assets/screenshots/en/banner-light.png" alt="RokBot — Your Private Multi-Bot AI Workspace" width="100%" />
  </picture>

  <p>
    <strong>English</strong> ·
    <a href="README.zh-CN.md">简体中文</a> ·
    <a href="README.zh-TW.md">繁體中文</a> ·
    <a href="README.ja.md">日本語</a> ·
    <a href="README.ko.md">한국어</a>
  </p>

  <p>
    <a href="https://rokbot.cosfoc.com"><img src="https://img.shields.io/badge/Website-rokbot.cosfoc.com-0A84FF?style=flat-square" alt="Official Website" /></a>
    <a href="https://github.com/hongfaqiu/rokbot/releases/latest"><img src="https://img.shields.io/badge/Releases-Full%20Installers-111111?style=flat-square" alt="GitHub Releases" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-PolyForm%20NC%201.0.0%20%2B%20No%20Claude-111111?style=flat-square" alt="License" /></a>
    <a href="LICENSE#no-claude-exclusion-rider"><img src="https://img.shields.io/badge/Rider-No%20Claude-DC2626?style=flat-square" alt="No Claude Rider" /></a>
    <img src="https://img.shields.io/badge/Node-%3E%3D24.22.1-339933?style=flat-square" alt="Node.js" />
    <img src="https://img.shields.io/badge/pnpm-%3E%3D12.16.1-F69220?style=flat-square" alt="pnpm" />
    <img src="https://img.shields.io/badge/Platforms-Web%20%7C%20macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20iOS%20%7C%20Android-0A84FF?style=flat-square" alt="Platforms" />
    <img src="https://img.shields.io/badge/Updates-RBDELTA1%20OTA-6366F1?style=flat-square" alt="Delta OTA" />
  </p>
</div>

**RokBot** is a private, self-hosted **multi-bot AI workspace** built for running specialized, always-on AI teammates under your full control. Give each bot its own persona, persistent Markdown memory, dedicated model route, and sandboxed computer — then collaborate across **Web, macOS, Windows, Linux, iOS, and Android** with native speed, realtime voice, interactive Canvas, and encrypted remote access.

---

## Product Intro Video

<div align="center">
  <a href="docs/assets/rokbot-intro.mp4">
    <img src="docs/assets/intro-poster.png" alt="Watch the RokBot Launch Film (1:42 · 1080p HD · Voice, SFX & BGM)" width="90%" />
  </a>
  <p><sub>Click the poster to watch the <strong>1080p HD 9-act launch film</strong> (1:42 · natural voiceover, custom SFX &amp; BGM · Interactive Canvas, Group Chat, <code>boxd</code> Cloud Computer &amp; Approvals, Realtime Voice Receipt &amp; Routing, Usage Analytics, Context Window Breakdown, Proactive Check-ins &amp; Plugin Workbench) — <a href="docs/assets/rokbot-intro.mp4">English (rokbot-intro.mp4)</a> · <a href="docs/assets/rokbot-intro-zh.mp4">中文版 (rokbot-intro-zh.mp4, 1:33)</a></sub></p>
</div>

## Live Product Demos

| Desktop Workspace | Mobile App Experience |
| :---: | :---: |
| <img src="docs/assets/demo.webp" alt="RokBot desktop demo — multi-bot sidebar, interactive cards, syntax-highlighted code, OAuth model routing, and plugin marketplace" width="540" /> | <img src="docs/assets/demo-mobile.webp" alt="RokBot real native Android app demo (Jetpack Compose) — Bot roster, Nova chat with Q4 table & Canvas preview card, Bot Detail, Usage analytics charts, and Atlas code chat" width="215" /> |

*Recorded from the live workspace: specialized bots (`Nova`, `Atlas`, `Pixel`, `Scout`), interactive deployment forms, syntax-highlighted code blocks, live OAuth/API model routing, and the unified plugin marketplace across both desktop and mobile.*

---

## Why RokBot?

| Capability | What You Get |
| :--- | :--- |
| **Multi-Bot Teams & Rooms** | Deploy specialized teammates with distinct organic avatars, roles, persistent **Markdown memory & instructions**, inter-bot collaboration records, full-text search, and rich reply cards. |
| **Sandboxed Bot Computers (`boxd`)** | Isolated Linux desktop containers with exec/window APIs (`rokbot-box/v1`), live **noVNC** screen previews, interactive keyboard/mouse takeover, forked instances, and clipboard sync. |
| **BYOM + OAuth Hot-Reload** | Connect API keys or sign in directly via **OAuth** (OpenAI, Claude, Gemini, GitHub Copilot, Qwen, custom endpoints). Switch models **per bot without restarting the Host**. |
| **Realtime Voice & Notes** | Low-latency voice calls with VAD, live voice-note transcription expanded inline under the bubble, continuous playlist playback, and customizable TTS. |
| **Interactive Canvas** | Generate, preview, and share live HTML/JS interactive mini-apps and dashboards directly inside chat with controlled visibility links. |
| **Native Cross-Platform Apps** | Crafted experiences on **Web** (React 19 + Vite), **Desktop** (Electron), **iOS** (SwiftUI), and **Android** (Kotlin + Jetpack Compose) sharing one typed protocol and design-token system. |
| **Built-in Tailcat Remote Access** | Connect your mobile and desktop apps to your private Host across NAT/firewalls without exposing public ports or managing complex VPN configs. |
| **Unified Plugin Platform** | Extend themes, declarative UI slots, slash commands, and remote bridges (including built-in `agy-remote`) via the in-app marketplace. |
| **Delta OTA Updates (`RBDELTA1`)** | Binary delta patches served from Cloudflare R2 + CDN keep desktop and mobile clients updated in megabytes instead of full redownloads. |

---

## Product Comparison

How does RokBot compare with leading AI agent workspaces? Below is an objective comparison based on publicly available documentation and product positioning as of December 2026.

| Feature | **RokBot** | **Grok Bot** | **Rakazo** | **OpenBot** *(CopilotKit)* | **OpenClaw** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Hosting & Data Control** | Self-hosted (local / Docker / VPS) | Hosted SaaS (cloud only) | Self-hosted (Docker) or Cloud | Local / Docker / K8s or Cloud | Self-hosted (local / VPS) |
| **Multi-Bot Teams & Memory** | Yes — dedicated roles, rooms & Markdown memory | Yes — parallel bots & delegation | Yes — role templates & shared learning | Yes — structured teams & channels | Session routing & Markdown workflows |
| **Sandboxed Bot Computers** | Yes — `boxd` + GUI + **noVNC** takeover | Yes — persistent cloud VMs | Yes — Docker / E2B / Daytona | Yes — sandboxed browser & shell | Host / container shell (user-managed) |
| **UX Polish & Fluidity** | **Grok Bot–caliber polish** — living avatars, smooth motion, zero-jank scrolling | Consumer-grade flagship reference UX | Functional, developer-oriented UI | Structured dashboard / enterprise UI | CLI & chat-app native |
| **Mobile App Maturity** | **Mature native SwiftUI & Compose** — full parity, haptics, gestures, media lightbox | Polished native mobile apps | Early/rough companion experience | Early/rough companion experience | Relies on 3rd-party chat apps |
| **Native Clients** | Web, macOS, Win, Linux, **iOS & Android** | Web, Desktop, Mobile, Slack/Teams/X | Web, Desktop, iOS & Android | Web, Desktop, iOS & Android | Chat apps (WhatsApp/Telegram/Discord/etc.) + Web/CLI |
| **Realtime Voice & Notes** | Yes — calls + inline transcript & auto-play | Yes — native speech-to-speech | Yes — pluggable TTS/STT providers | Multimodal voice support | Via chat channels / plugins |
| **Model Flexibility & OAuth** | API keys + **OAuth hot-reload** + per-bot routing | Closed (xAI models only) | BYOM (API keys + Ollama / LM Studio) | BYOM + existing AI subscriptions + AG-UI | BYOM (API keys + Ollama) |
| **Interactive Canvas / GenUI** | Yes — live HTML/JS Canvas + share links | Limited | Artifacts / Markdown routines | Yes — Generative UI widgets | Primarily text / chat attachments |
| **Built-in NAT Traversal** | **Yes — integrated Tailcat** | N/A (cloud-hosted) | User-configured / Cloud | User-configured / Cloud | User-configured / VPS |
| **Plugin UI Extensions** | Yes — marketplace + declarative UI slots | Proprietary integrations | MCP & app connectors | MCP, Composio & AG-UI | 20+ messaging channels & skills |
| **Delta OTA Updates** | **Yes — `RBDELTA1` + Cloudflare CDN** | Managed by vendor | Standard releases | Standard releases | Manual / container pull |
| **Pricing** | Free for non-commercial self-hosting | Paid subscription | Free self-host / Cloud `$15–$199+/mo` | Free core / Cloud from `~$5/mo` + Enterprise | Free self-host (pay LLM/VPS only) |
| **License** | `PolyForm-Noncommercial-1.0.0 + No Claude` (commercial available) | Proprietary | Apache-2.0 | MIT (core template) | Open source |

### What Sets RokBot Apart

- **Grok Bot–level UX, fully self-hosted**: RokBot pairs the deeply polished, fluid consumer experience of **Grok Bot** — living organic bot animations, zero-jank scrolling, interactive forms & Canvas, realtime voice with inline transcription and continuous playback, and Markdown memory — with full data sovereignty, open model routing, and OAuth hot-reload.
- **Best-in-class native mobile experience**: While **Rakazo** and **OpenBot** currently offer relatively rough/early mobile companions, RokBot ships deeply crafted native **iOS (SwiftUI)** and **Android (Kotlin + Jetpack Compose)** apps with haptics, fluid gesture navigation, a native swipeable media lightbox, instant background sync, touch-friendly noVNC computer control, built-in Tailcat traversal, and `RBDELTA1` delta OTA updates.

### Choosing the Right Tool

- **Choose RokBot** if you want **Grok Bot–grade UX polish** and **mature native mobile apps** with **private self-hosting**, **OAuth + per-bot live model switching**, **noVNC bot computers**, **Tailcat traversal**, and **delta OTA updates**.
- **Choose Grok Bot** if you prefer a zero-ops hosted SaaS tied to the xAI ecosystem and don't need self-hosting or custom models.
- **Choose Rakazo** if you want an Apache-2.0 open-source option with hosted cloud tiers and managed E2B/Daytona sandboxes and primarily work on desktop.
- **Choose OpenBot** if you are building enterprise workspaces on Kubernetes with AG-UI custom agent frameworks and SSO governance.
- **Choose OpenClaw** if you want your assistant to live inside existing messaging apps like WhatsApp, Telegram, and Discord rather than a dedicated workspace UI.

---

## Screenshots

| Desktop Workspace | Mobile Chat | Mobile Bot Roster |
| :---: | :---: | :---: |
| <img src="docs/assets/screenshots/en/desktop-chat.webp" width="380" alt="Desktop Chat (English)" /> | <img src="docs/assets/screenshots/en/mobile-chat.webp" width="175" alt="Mobile Chat (English)" /> | <img src="docs/assets/screenshots/en/mobile-workspace.webp" width="175" alt="Mobile Bot Roster (English)" /> |

| Interactive Canvas | Token & Cost Analytics | Plugin Marketplace |
| :---: | :---: | :---: |
| <img src="docs/assets/screenshots/en/canvas-share.webp" width="260" alt="Interactive Canvas (English)" /> | <img src="docs/assets/screenshots/en/usage-analytics.webp" width="260" alt="Usage Analytics (English)" /> | <img src="docs/assets/screenshots/en/plugins-marketplace.webp" width="260" alt="Plugin Marketplace (English)" /> |

---

## Architecture

```mermaid
flowchart LR
  subgraph Clients["Native Clients"]
    Web["Web UI (React 19)"]
    Desktop["Desktop (Electron)"]
    Android["Android (Compose)"]
    iOS["iOS (SwiftUI)"]
  end

  subgraph Core["Self-Hosted Backend"]
    Host["@rokbot/host<br/>(HTTP / SSE / WS / SQLite)"]
    Box["box (boxd)<br/>(Exec / GUI / noVNC)"]
  end

  CDN["Cloudflare R2 + CDN<br/>(RBDELTA1 Delta OTA)"]

  Web & Desktop & Android & iOS <-->|"REST / SSE / WebSocket"| Host
  Host <-->|"rokbot-box/v1"| Box
  Desktop & Android & iOS -.->|"Update Check / Delta Patch"| CDN
```

---

## Quick Start

> **Prebuilt Installers & Downloads**
> - **Official Website**: [https://rokbot.cosfoc.com](https://rokbot.cosfoc.com)
> - **Full Multi-Platform Installers (GitHub Releases)**: [https://github.com/hongfaqiu/rokbot/releases/latest](https://github.com/hongfaqiu/rokbot/releases/latest)
> - **Cloudflare R2 CDN & Delta OTA Hub**: [https://updates.rokbot.cosfoc.com/](https://updates.rokbot.cosfoc.com/)

### 1. Docker Compose (Host + Box)

```bash
cd box
docker compose up -d --build
```

Default endpoints:
- **Host Web UI & API**: `http://127.0.0.1:18990` (Workspace `/web/`, Admin Console `/admin/`)
- **Box Exec / Window**: `127.0.0.1:13370` / `127.0.0.1:13390`
- **Box noVNC**: `127.0.0.1:16080` / `127.0.0.1:16081`

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for environment variables, OAuth/API provider setup, Tailcat remote access, and backups.

### 2. Local Development

Requirements: **Node.js ≥ 24.22.1**, **pnpm ≥ 12.16.1**

```bash
pnpm install
pnpm --filter @rokbot/protocol build && pnpm --filter @rokbot/protocol test
pnpm --filter @rokbot/design-tokens build
pnpm --filter @rokbot/host build && pnpm --filter @rokbot/host test
pnpm --filter @rokbot/web-ui build && pnpm --filter @rokbot/web-ui test
pnpm --filter @rokbot/desktop build && pnpm --filter @rokbot/desktop test
```

### 3. Mobile Clients

- **Android**: `cd android && ./gradlew :app:testDebugUnitTest` (release APK: `:app:assembleRelease`)
- **iOS**: Open `ios/` with Xcode or run `swift test`

Full packaging and code-signing instructions live in [docs/CLIENTS.md](docs/CLIENTS.md).

---

## Documentation

- [Architecture Overview](docs/ARCHITECTURE.md)
- [Deployment & Operations Guide](docs/DEPLOYMENT.md)
- [Cross-Platform Client Builds & Signing](docs/CLIENTS.md)
- [Plugin System & Developer Guide](docs/PLUGINS.md)
- [API Contract](spec/API_CONTRACT.md) · [UX Specification](spec/UX_SPEC.md)
- [Security Policy](SECURITY.md) · [Contributing](CONTRIBUTING.md)

---

## License

Copyright © 2026 RokBot contributors.

Licensed under the **[PolyForm Noncommercial License 1.0.0 + No Claude Exclusion Rider](LICENSE)** (`PolyForm-Noncommercial-1.0.0 + No Claude`, [official text](https://polyformproject.org/licenses/noncommercial/1.0.0)). Personal use, self-hosting, research, and non-commercial sharing are permitted. Commercial use requires a separate commercial license — contact the copyright holder via the repository page.
