<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/zh-CN/banner-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/screenshots/zh-CN/banner-light.png" />
    <img src="docs/assets/screenshots/zh-CN/banner-light.png" alt="RokBot — 私有化多 Bot 协作 AI 工作空间" width="100%" />
  </picture>

  <p>
    <a href="README.md">English</a> ·
    <strong>简体中文</strong> ·
    <a href="README.zh-TW.md">繁體中文</a> ·
    <a href="README.ja.md">日本語</a> ·
    <a href="README.ko.md">한국어</a>
  </p>

  <p>
    <a href="https://rokbot.cosfoc.com"><img src="https://img.shields.io/badge/Website-rokbot.cosfoc.com-0A84FF?style=flat-square" alt="官方网站" /></a>
    <a href="https://github.com/hongfaqiu/rokbot/releases/latest"><img src="https://img.shields.io/badge/Releases-完整安装包-111111?style=flat-square" alt="GitHub Releases" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-PolyForm%20NC%201.0.0%20%2B%20No%20Claude-111111?style=flat-square" alt="License" /></a>
    <a href="LICENSE#no-claude-exclusion-rider"><img src="https://img.shields.io/badge/Rider-No%20Claude-DC2626?style=flat-square" alt="No Claude Rider" /></a>
    <img src="https://img.shields.io/badge/Node-%3E%3D24.22.1-339933?style=flat-square" alt="Node.js" />
    <img src="https://img.shields.io/badge/pnpm-%3E%3D12.16.1-F69220?style=flat-square" alt="pnpm" />
    <img src="https://img.shields.io/badge/Platforms-Web%20%7C%20macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20iOS%20%7C%20Android-0A84FF?style=flat-square" alt="Platforms" />
    <img src="https://img.shields.io/badge/Updates-RBDELTA1%20OTA-6366F1?style=flat-square" alt="Delta OTA" />
  </p>
</div>

**RokBot** 是一款面向个人与团队的私有化、可自托管**多 Bot 协作 AI 工作空间**。你可以为每个 Bot 配置独立角色、持久化 Markdown 记忆、专属模型路由与沙箱云电脑，并在 **Web、macOS、Windows、Linux、iOS 与 Android** 全端获得一致的原生体验、实时语音通话、交互式画布与免公网端口的加密远程连接。

---

## 产品介绍视频

<div align="center">
  <a href="docs/assets/rokbot-intro-zh.mp4">
    <img src="docs/assets/intro-poster-zh.png" alt="观看 RokBot 中文 1080p 产品宣传片（1:33 · 旁白、音效与配乐）" width="90%" />
  </a>
  <p><sub>点击封面观看 <strong>1080p HD 九幕中文宣传片</strong>（1:33 · 自然人声旁白、定制音效与配乐 · 交互画布/卡片、群聊、<code>boxd</code> 云电脑与审批、语音通话记录与路由热切、用量统计、上下文统计、主动关怀与插件工作台）— <a href="docs/assets/rokbot-intro-zh.mp4">中文版 (rokbot-intro-zh.mp4)</a> · <a href="docs/assets/rokbot-intro.mp4">English Version (rokbot-intro.mp4, 1:42)</a></sub></p>
</div>

## 实机动态演示

| 桌面端工作台 | 移动端原生体验 |
| :---: | :---: |
| <img src="docs/assets/demo.webp" alt="RokBot 桌面端演示：多 Bot 列表、交互表单卡片、代码高亮、OAuth 模型路由与插件市场" width="540" /> | <img src="docs/assets/demo-mobile.webp" alt="RokBot 原生 Android 客户端实机录屏（Jetpack Compose）：Bot 列表、Nova 对话与交互画布卡片、Bot 详情、用量统计图表与 Atlas 代码对话" width="215" /> |

*基于实机环境录制：展示多个角色 Bot（`Nova`、`Atlas`、`Pixel`、`Scout`）切换、交互式部署表单卡片、语法高亮代码块、API/OAuth 实时热重载路由及统一插件市场。*

---

## 核心特性

| 模块 | 能力说明 |
| :--- | :--- |
| **多 Bot 团队与协作** | 支持独立有机轮廓头像、角色分工、持久化 **Markdown 记忆与指令编辑**、Bot 间协作记录折叠展示、全文检索与富文本引用回复。 |
| **沙箱云电脑 (`boxd`)** | 隔离的 Linux 桌面容器，提供 exec/窗口接口（`rokbot-box/v1`）、**noVNC** 实时预览与键鼠接管、多开 Fork 实例与剪贴板同步。 |
| **多模型接入 + OAuth 热重载** | 同时支持 API Key 与 **OAuth 直接登录**（OpenAI、Claude、Gemini、GitHub Copilot、Qwen 及自定义端点），**单 Bot 模型切换即时生效，无需重启 Host**。 |
| **实时语音与语音条** | 低延迟实时语音通话（支持 VAD）、气泡内就地展开语音转写与复制、自动连续播放以及自定义 TTS。 |
| **交互式画布 (Canvas)** | 在对话中实时生成、预览与分享可交互 HTML/JS 应用与图表，支持受控可见性的独立分享链接。 |
| **全端原生体验** | **Web**（React 19 + Vite）、**桌面端**（Electron）、**iOS**（SwiftUI）、**Android**（Kotlin + Jetpack Compose）共享统一协议与设计令牌。 |
| **内置 Tailcat 远程穿透** | 无需暴露公网端口或手动搭建 VPN，手机与桌面客户端即可安全直连私有 Host。 |
| **统一插件平台** | 支持主题令牌覆盖、声明式 UI 插槽、斜杠命令与远程桥接插件（含内置 `agy-remote`）。 |
| **增量自动更新 (`RBDELTA1`)** | 基于 Cloudflare R2 + CDN 分发二进制差分补丁，桌面端与移动端仅下载数 MB 增量即可完成升级。 |

---

## 同类产品对比

基于公开文档与产品定位，以下是 RokBot 与主流 AI Agent 工作空间的客观对比（截至 2026 年 12 月）：

| 维度 | **RokBot** | **Grok Bot** | **Rakazo** | **OpenBot** *(CopilotKit)* | **OpenClaw** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **部署与数据主权** | 自托管（本机 / Docker / VPS） | 云端 SaaS（仅托管） | 自托管（Docker）或官方云 | 本机 / Docker / K8s 或云 | 自托管（本机 / VPS） |
| **多 Bot 团队与记忆** | 支持 — 独立角色、群聊与 Markdown 记忆 | 支持 — 多 Bot 并行与任务委派 | 支持 — 角色模板与共享记忆 | 支持 — 结构化团队与频道 | 会话路由与 Markdown 工作流 |
| **沙箱云电脑** | 支持 — `boxd` + GUI + **noVNC** 接管 | 支持 — 持久云端虚拟机 | 支持 — Docker / E2B / Daytona | 支持 — 沙箱浏览器与 Shell | 宿主机 / 容器 Shell（自管安全） |
| **交互打磨与流畅度** | **深度打磨，对齐 Grok Bot 一致体验** — 灵动头像、顺滑手势、零抖动滚动 | 消费级标杆体验 | 偏开发者工具风格 | 偏企业看板风格 | CLI / 聊天软件原生 |
| **移动端完成度** | **成熟原生 SwiftUI & Compose** — 全功能对齐、震动反馈、手势、原生看图 | 成熟原生移动端 | 移动端体验仍较粗糙 | 移动端体验仍较粗糙 | 依赖第三方聊天软件 |
| **原生客户端覆盖** | Web、macOS、Win、Linux、**iOS & Android** | Web、桌面端、移动端、Slack/Teams/X | Web、桌面端、iOS & Android | Web、桌面端、iOS & Android | 聊天软件（WhatsApp/Telegram/Discord 等）+ Web/CLI |
| **实时语音与转写** | 支持 — 通话 + 气泡内转写与连播 | 支持 — 原生端到端语音 | 支持 — 可插拔 TTS/STT | 多模态语音支持 | 依赖聊天渠道 / 插件 |
| **模型灵活性与 OAuth** | API Key + **OAuth 热重载** + 单 Bot 路由 | 封闭（仅限 xAI 模型） | BYOM（API Key + Ollama / LM Studio） | BYOM + 现有 AI 订阅 + AG-UI | BYOM（API Key + Ollama） |
| **交互画布 / GenUI** | 支持 — 实时 HTML/JS 画布 + 分享链接 | 有限 | Artifacts / Markdown 例程 | 支持 — 生成式 UI 组件 | 以文本 / 附件为主 |
| **内置内网穿透** | **支持 — 集成 Tailcat** | 不适用（云端托管） | 用户自配 / 官方云 | 用户自配 / 官方云 | 用户自配 / VPS |
| **插件 UI 扩展** | 支持 — 市场 + 声明式 UI 插槽 | 闭源集成 | MCP 与应用连接器 | MCP、Composio 与 AG-UI | 20+ 消息渠道与技能 |
| **增量 OTA 更新** | **支持 — `RBDELTA1` + Cloudflare CDN** | 厂商托管更新 | 常规发版 | 常规发版 | 手动 / 镜像拉取 |
| **定价模式** | 非商业自托管免费 | 付费订阅 | 自托管免费 / 云端 `$15–$199+/月` | 核心免费 / 云端 `~$5/月` 起 + 企业版 | 自托管免费（仅付模型/服务器费用） |
| **许可证** | `PolyForm-Noncommercial-1.0.0 + No Claude`（支持商业授权） | 闭源专有 | Apache-2.0 | MIT（核心模板） | 开源 |

### RokBot 的核心优势

- **与 Grok Bot 一致的深度打磨体验，同时完全自托管**：灵动有机 Bot 动效、丝滑零抖动滚动、交互式表单与 Canvas 画布、实时语音通话 + 气泡内转写连播、Markdown 持久化记忆一应俱全，且数据主权、模型与 OAuth 热重载完全掌握在你自己手里。
- **真正打磨到位的原生移动端**：相比之下，**Rakazo** 与 **OpenBot** 的移动端体验目前仍相对粗糙、偏早期伴侣应用；RokBot 提供了全功能对齐的原生 **iOS（SwiftUI）** 与 **Android（Kotlin + Jetpack Compose）** 客户端，具备细腻震动反馈、流畅手势、原生可滑动看图控件、后台秒同步、触控友好的 noVNC 云电脑控制、内置 Tailcat 免配置穿透与 `RBDELTA1` 增量 OTA。

### 如何选择？

- **选择 RokBot**：想要**与 Grok Bot 一致的消费级体验**、**成熟好用的原生 iOS/Android 客户端**、**私有化自托管**、**OAuth + 单 Bot 免重启热切模型**、**内置 noVNC 云电脑**与**增量 OTA 更新**。
- **选择 Grok Bot**：偏好零运维云端 SaaS，且完全依赖 xAI 生态、无需自托管或第三方模型。
- **选择 Rakazo**：主要在桌面端办公、需要 Apache-2.0 许可，且希望同时使用官方托管云或 E2B/Daytona 沙箱。
- **选择 OpenBot**：面向企业级 Kubernetes 部署，需要与 AG-UI 自定义 Agent 框架和 SSO 治理深度集成。
- **选择 OpenClaw**：希望助手直接常驻 WhatsApp、Telegram、Discord 等现有聊天软件中。

---

## 界面预览

| 桌面端工作台 | 移动端对话 | 移动端 Bot 列表 |
| :---: | :---: | :---: |
| <img src="docs/assets/screenshots/zh-CN/desktop-chat.webp" width="380" alt="桌面端工作台（简体中文）" /> | <img src="docs/assets/screenshots/zh-CN/mobile-chat.webp" width="175" alt="移动端对话（简体中文）" /> | <img src="docs/assets/screenshots/zh-CN/mobile-workspace.webp" width="175" alt="移动端 Bot 列表（简体中文）" /> |

| 交互式画布 | 模型用量分析 | 插件市场 |
| :---: | :---: | :---: |
| <img src="docs/assets/screenshots/zh-CN/canvas-share.webp" width="260" alt="交互式画布（简体中文）" /> | <img src="docs/assets/screenshots/zh-CN/usage-analytics.webp" width="260" alt="模型用量分析（简体中文）" /> | <img src="docs/assets/screenshots/zh-CN/plugins-marketplace.webp" width="260" alt="插件市场（简体中文）" /> |

---

## 系统架构

```mermaid
flowchart LR
  subgraph Clients["全端原生客户端"]
    Web["Web UI (React 19)"]
    Desktop["Desktop (Electron)"]
    Android["Android (Compose)"]
    iOS["iOS (SwiftUI)"]
  end

  subgraph Core["自托管服务端"]
    Host["@rokbot/host<br/>(HTTP / SSE / WS / SQLite)"]
    Box["box (boxd)<br/>(Exec / GUI / noVNC)"]
  end

  CDN["Cloudflare R2 + CDN<br/>(RBDELTA1 增量更新)"]

  Web & Desktop & Android & iOS <-->|"REST / SSE / WebSocket"| Host
  Host <-->|"rokbot-box/v1"| Box
  Desktop & Android & iOS -.->|"检查更新 / 差分补丁"| CDN
```

---

## 快速开始

> **安装包与下载**
> - **官方网站**：[https://rokbot.cosfoc.com](https://rokbot.cosfoc.com)
> - **全平台完整安装包（GitHub Releases）**：[https://github.com/hongfaqiu/rokbot/releases/latest](https://github.com/hongfaqiu/rokbot/releases/latest)
> - **Cloudflare R2 CDN 与增量更新站**：[https://updates.rokbot.cosfoc.com/](https://updates.rokbot.cosfoc.com/)

### 1. Docker Compose 一键部署（Host + Box）

```bash
cd box
docker compose up -d --build
```

默认端口：
- **Host Web 与 API**：`http://127.0.0.1:18990`（工作台 `/web/`，管理面板 `/admin/`）
- **Box Exec / Window**：`127.0.0.1:13370` / `127.0.0.1:13390`
- **Box noVNC**：`127.0.0.1:16080` / `127.0.0.1:16081`

环境变量、模型接入、Tailcat 穿透与备份说明见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。

### 2. 本地开发

环境要求：**Node.js ≥ 24.22.1**、**pnpm ≥ 12.16.1**

```bash
pnpm install
pnpm --filter @rokbot/protocol build && pnpm --filter @rokbot/protocol test
pnpm --filter @rokbot/design-tokens build
pnpm --filter @rokbot/host build && pnpm --filter @rokbot/host test
pnpm --filter @rokbot/web-ui build && pnpm --filter @rokbot/web-ui test
pnpm --filter @rokbot/desktop build && pnpm --filter @rokbot/desktop test
```

### 3. 移动端构建

- **Android**：`cd android && ./gradlew :app:testDebugUnitTest`（发行包：`:app:assembleRelease`）
- **iOS**：使用 Xcode 打开 `ios/` 或运行 `swift test`

完整签名与打包说明见 [docs/CLIENTS.md](docs/CLIENTS.md)。

---

## 文档导航

- [系统架构说明](docs/ARCHITECTURE.md)
- [服务端部署与运维指南](docs/DEPLOYMENT.md)
- [全端客户端构建与签名](docs/CLIENTS.md)
- [插件系统与开发指南](docs/PLUGINS.md)
- [API 契约规范](spec/API_CONTRACT.md) · [交互设计规范](spec/UX_SPEC.md)
- [安全政策](SECURITY.md) · [贡献指南](CONTRIBUTING.md)

---

## 许可证

Copyright © 2026 RokBot contributors.

本项目基于 **[PolyForm Noncommercial License 1.0.0 + No Claude Exclusion Rider](LICENSE)**（`PolyForm-Noncommercial-1.0.0 + No Claude`，[官方文本](https://polyformproject.org/licenses/noncommercial/1.0.0)）发布，允许个人使用、自托管、学习研究与非商业分享。任何商业用途须另行获取商业授权，请通过仓库主页联系版权人。
