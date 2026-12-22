<div align="center">
  <img src="scripts/site-assets/logo-256.png" width="96" height="96" alt="RokBot Logo" />
  <h1>RokBot</h1>
  <p><strong>100% 自研的多 Bot 协作 AI 工作空间</strong></p>
  <p>支持自托管 Host · 沙箱云电脑 Box · Web · macOS / Windows / Linux · Android · iOS</p>
  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-RokBot%20Noncommercial%201.0-111111?style=flat-square" alt="License" /></a>
    <img src="https://img.shields.io/badge/Node-%3E%3D24.22.1-339933?style=flat-square" alt="Node" />
    <img src="https://img.shields.io/badge/pnpm-%3E%3D12.16.1-F69220?style=flat-square" alt="pnpm" />
    <img src="https://img.shields.io/badge/Platforms-Web%20%7C%20Desktop%20%7C%20Android%20%7C%20iOS-2563EB?style=flat-square" alt="Platforms" />
  </p>
  <p>
    <strong>简体中文</strong> · <a href="README.en.md">English</a>
  </p>
</div>

---

> **重要许可说明**：本仓库采用 **[RokBot Noncommercial License 1.0](LICENSE)**，**仅允许非商业用途**（个人使用、自部署、学习研究、非商业修改与免费分享）。严禁任何形式的商业使用、收费托管、SaaS、商业集成或企业项目使用。

## 界面预览

| 桌面端（macOS / Windows / Linux） | Android 原生客户端 | iOS 原生客户端 |
| :---: | :---: | :---: |
| <img src="scripts/site-assets/desktop-chat.png" width="380" alt="Desktop Chat" /> | <img src="scripts/site-assets/android-chat.png" width="180" alt="Android Chat" /> | <img src="scripts/site-assets/ios-chat.png" width="180" alt="iOS Chat" /> |

| 交互式画布与分享 | 模型用量分析 | 插件市场 |
| :---: | :---: | :---: |
| <img src="scripts/site-assets/canvas-share.png" width="260" alt="Canvas Share" /> | <img src="scripts/site-assets/usage-analytics.png" width="260" alt="Usage Analytics" /> | <img src="scripts/site-assets/web-plugins.png" width="260" alt="Web Plugins" /> |

## 核心特性

| 模块 | 说明 |
| :--- | :--- |
| **多 Bot 协作与对话** | 独立记忆、Markdown 指令编辑器、Bot 间对话折叠与只读协作记录、Skill 富文本徽章（`sand-workflow:` / `sand-skill:`）、链接长按菜单、全文检索与引用回复。 |
| **自研 Host 运行时** | Node.js + TypeScript + SQLite，支持多用户租户隔离、多模型服务商（API Key / OAuth）、热重载路由、Bot 专属模型分配、详细用量统计与 CSV 导出。 |
| **沙箱云电脑 (Box)** | 基于 `boxd` (`rokbot-box/v1`) 的隔离桌面环境，提供 exec、窗口控制、noVNC 实时画面预览与键鼠接管、多开 Fork 实例与剪贴板同步。 |
| **交互画布 (Canvas)** | 实时 HTML/JS 交互式画布生成、内联预览、独立分享链接与可见性控制。 |
| **全端原生客户端** | Web（React 19 + Vite）、桌面端（Electron）、Android（Kotlin + Jetpack Compose）、iOS（SwiftUI），共享 `@rokbot/protocol` 与 `@rokbot/design-tokens`。 |
| **语音通话与消息推送** | 实时语音通话、语音条转写展开与连续播放、TTS 合成、后台 SSE 推送与多账号切换。 |
| **插件体系** | 支持内置插件（如 `agy-remote` 远程控制台代理）、插件市场、第三方注册表与安全沙箱命令通道。 |
| **增量自动更新** | 内置 `RBDELTA1` 增量补丁生成与 Cloudflare R2 + CDN 分发方案，客户端自动检测与差分升级。 |

## 系统架构

```mermaid
flowchart LR
  subgraph Clients["客户端 (全端原生)"]
    Web["Web UI (React 19)"]
    Desktop["Desktop (Electron)"]
    Android["Android (Compose)"]
    iOS["iOS (SwiftUI)"]
  end

  subgraph Core["服务端"]
    Host["@rokbot/host-native<br/>(HTTP / SSE / WS / SQLite)"]
    Box["box-native (boxd)<br/>(Exec / GUI / noVNC)"]
  end

  CDN["Cloudflare R2 + CDN<br/>(RBDELTA1 增量更新)"]

  Web & Desktop & Android & iOS <-->|"REST / SSE / WebSocket"| Host
  Host <-->|"rokbot-box/v1"| Box
  Desktop & Android & iOS -.->|"检查更新 / 差分补丁"| CDN
```

## 仓库结构

```text
.
├── packages/
│   ├── protocol/         # @rokbot/protocol — 类型定义、Zod 校验、JSON Schema 与 HTTP/SSE 客户端
│   ├── design-tokens/    # @rokbot/design-tokens — 浅/深色主题令牌、CSS/Kotlin/Swift 代码生成与资源
│   ├── host-native/      # @rokbot/host-native — 自研 Host 服务端、多模型路由、插件引擎与 SQLite 存储
│   └── web-ui/           # @rokbot/web-ui — React 19 + Vite Web 工作台（桌面端复用）
├── desktop-app/          # @rokbot/desktop-app — Electron 桌面端（macOS / Windows / Linux）
├── android-native/       # Kotlin + Jetpack Compose 原生 Android 客户端
├── ios-native/           # SwiftUI 原生 iOS 客户端
├── box-native/           # boxd 守护进程、Docker 镜像与 Compose 部署编排
├── cloudflare/           # Cloudflare Workers CDN 与 R2 更新分发服务
├── scripts/              # 多端发布、RBDELTA1 增量补丁生成与官网资源脚本
├── spec/                 # API 契约 (API_CONTRACT.md) 与交互规范 (UX_SPEC.md)
└── docs/                 # 架构、部署、客户端构建与插件开发文档
```

## 快速开始

### 1. Docker Compose 一键部署（Host + Box）

```bash
cd box-native
docker compose -f docker-compose.native.yml up -d --build
```

默认服务端口：
- Host Web 与 API：`http://127.0.0.1:18990`（浏览器打开 `/web/`，管理面板 `/admin/`）
- Box Exec / Window：`127.0.0.1:13370` / `127.0.0.1:13390`
- Box noVNC：`127.0.0.1:16080` / `127.0.0.1:16081`

详细环境变量、模型接入、Tailcat 远程穿透与备份策略见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。

### 2. 本地开发

环境要求：
- `Node.js >= 24.22.1`
- `pnpm >= 12.16.1`

```bash
pnpm install
pnpm --filter @rokbot/protocol build && pnpm --filter @rokbot/protocol test
pnpm --filter @rokbot/design-tokens build
pnpm --filter @rokbot/host-native build && pnpm --filter @rokbot/host-native test
pnpm --filter @rokbot/web-ui build && pnpm --filter @rokbot/web-ui test
pnpm --filter @rokbot/desktop-app build && pnpm --filter @rokbot/desktop-app test
```

### 3. 原生移动端构建

- **Android**：`cd android-native && ./gradlew :app:testDebugUnitTest`（发行版 `:app:assembleRelease`）
- **iOS**：使用 Xcode / SwiftPM 打开 `ios-native/`

详细签名与打包流程见 [docs/CLIENTS.md](docs/CLIENTS.md)。

## 文档导航

- [系统架构说明](docs/ARCHITECTURE.md)
- [服务端部署与运维指南](docs/DEPLOYMENT.md)
- [全端客户端构建与签名](docs/CLIENTS.md)
- [插件系统与开发指南](docs/PLUGINS.md)
- [API 契约规范](spec/API_CONTRACT.md) · [交互设计规范](spec/UX_SPEC.md)
- [安全政策](SECURITY.md) · [贡献指南](CONTRIBUTING.md)

## 许可证

Copyright (c) 2026 RokBot contributors.

本项目基于 **[RokBot Noncommercial License 1.0](LICENSE)**（`LicenseRef-RokBot-Noncommercial-1.0`）发布，**严禁任何商业用途**。如需商业授权，请通过仓库主页联系版权人。
