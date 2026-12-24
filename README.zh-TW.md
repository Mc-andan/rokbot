<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/zh-TW/banner-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/screenshots/zh-TW/banner-light.png" />
    <img src="docs/assets/screenshots/zh-TW/banner-light.png" alt="RokBot — 私有化多 Bot 協作 AI 工作空間" width="100%" />
  </picture>

  <p>
    <a href="README.md">English</a> ·
    <a href="README.zh-CN.md">简体中文</a> ·
    <strong>繁體中文</strong> ·
    <a href="README.ja.md">日本語</a> ·
    <a href="README.ko.md">한국어</a>
  </p>

  <p>
    <a href="https://rokbot.cosfoc.com"><img src="https://img.shields.io/badge/Website-rokbot.cosfoc.com-0A84FF?style=flat-square" alt="官方網站" /></a>
    <a href="https://github.com/hongfaqiu/rokbot/releases/latest"><img src="https://img.shields.io/badge/Releases-完整安裝檔-111111?style=flat-square" alt="GitHub Releases" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-PolyForm%20NC%201.0.0%20%2B%20No%20Claude-111111?style=flat-square" alt="License" /></a>
    <a href="LICENSE#no-claude-exclusion-rider"><img src="https://img.shields.io/badge/Rider-No%20Claude-DC2626?style=flat-square" alt="No Claude Rider" /></a>
    <img src="https://img.shields.io/badge/Node-%3E%3D24.22.1-339933?style=flat-square" alt="Node.js" />
    <img src="https://img.shields.io/badge/pnpm-%3E%3D12.16.1-F69220?style=flat-square" alt="pnpm" />
    <img src="https://img.shields.io/badge/Platforms-Web%20%7C%20macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20iOS%20%7C%20Android-0A84FF?style=flat-square" alt="Platforms" />
    <img src="https://img.shields.io/badge/Updates-RBDELTA1%20OTA-6366F1?style=flat-square" alt="Delta OTA" />
  </p>
</div>

**RokBot** 是一款專為個人與團隊打造的私有化、可自託管**多 Bot 協作 AI 工作空間**。你可以為每個 Bot 設定獨立角色、持久化 Markdown 記憶、專屬模型路由與沙盒雲端電腦，並在 **Web、macOS、Windows、Linux、iOS 與 Android** 全端享有流暢的原生體驗、即時語音通話、互動式畫布以及免公網連接埠的加密遠端連線。

---

## 產品介紹影片

<div align="center">
  <a href="docs/assets/rokbot-intro-zh.mp4">
    <img src="docs/assets/intro-poster-zh.png" alt="觀看 RokBot 中文 1080p 產品宣傳片（1:33 · 旁白、音效與配樂）" width="90%" />
  </a>
  <p><sub>點擊封面觀看 <strong>1080p HD 九幕中文宣傳片</strong>（1:33 · 自然人聲旁白、客製音效與配樂 · 互動畫布/卡片、群聊、<code>boxd</code> 雲端電腦與審批、語音通話紀錄與路由熱切換、用量統計、上下文統計、主動關懷與外掛工作台）— <a href="docs/assets/rokbot-intro-zh.mp4">中文版 (rokbot-intro-zh.mp4)</a> · <a href="docs/assets/rokbot-intro.mp4">English Version (rokbot-intro.mp4, 1:42)</a></sub></p>
</div>

## 實機動態展示

| 桌面端工作台 | 行動端原生體驗 |
| :---: | :---: |
| <img src="docs/assets/demo.webp" alt="RokBot 桌面端展示：多 Bot 清單、互動表單卡片、程式碼高亮、OAuth 模型路由與外掛市集" width="540" /> | <img src="docs/assets/demo-mobile.webp" alt="RokBot 原生 Android 客戶端實機錄影（Jetpack Compose）：Bot 清單、Nova 對話與互動畫布卡片、Bot 詳情、用量統計圖表與 Atlas 程式碼對話" width="215" /> |

*基於實機環境錄製：展示多個角色 Bot（`Nova`、`Atlas`、`Pixel`、`Scout`）切換、互動式部署表單卡片、語法高亮程式碼區塊、API/OAuth 即時熱重載路由與統一外掛市集。*

---

## 核心特色

| 模組 | 功能說明 |
| :--- | :--- |
| **多 Bot 團隊與協作** | 支援獨立有機輪廓頭像、角色分工、持久化 **Markdown 記憶與指令編輯器**、Bot 間協作紀錄摺疊顯示、全文檢索與富文本回覆。 |
| **沙盒雲端電腦 (`boxd`)** | 隔離的 Linux 桌面容器，提供 exec/視窗介面（`rokbot-box/v1`）、**noVNC** 即時畫面預覽與鍵鼠接管、多開 Fork 執行個體與剪貼簿同步。 |
| **多模型接入 + OAuth 熱重載** | 同時支援 API Key 與 **OAuth 直接登入**（OpenAI、Claude、Gemini、GitHub Copilot、Qwen 與自訂端點），**單一 Bot 切換模型即時生效，無需重啟 Host**。 |
| **即時語音與語音訊息** | 低延遲即時語音通話（支援 VAD）、氣泡內展開語音轉文字與複製、自動連續播放與自訂 TTS。 |
| **互動式畫布 (Canvas)** | 於對話中即時生成、預覽並分享可互動 HTML/JS 應用與圖表，支援受控可見性的獨立分享連結。 |
| **全端原生體驗** | **Web**（React 19 + Vite）、**桌面端**（Electron）、**iOS**（SwiftUI）、**Android**（Kotlin + Jetpack Compose）共用同一套型別協議與設計權杖。 |
| **內建 Tailcat 遠端穿透** | 無需開放公網連接埠或繁瑣設定 VPN，手機與電腦客戶端皆可安全連線至私有 Host。 |
| **統一外掛平台** | 支援主題樣式覆寫、宣告式 UI 插槽、斜線指令與遠端橋接外掛（內建 `agy-remote`）。 |
| **增量自動更新 (`RBDELTA1`)** | 透過 Cloudflare R2 + CDN 分發二進位差分修補程式，客戶端僅需下載數 MB 即可完成升級。 |

---

## 同類產品比較

以下依據公開文件與產品定位，客觀比較 RokBot 與主流 AI Agent 工作空間（截至 2026 年 12 月）：

| 項目 | **RokBot** | **Grok Bot** | **Rakazo** | **OpenBot** *(CopilotKit)* | **OpenClaw** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **部署與資料自主** | 自託管（本機 / Docker / VPS） | 雲端 SaaS（僅託管） | 自託管（Docker）或官方雲 | 本機 / Docker / K8s 或雲端 | 自託管（本機 / VPS） |
| **多 Bot 團隊與記憶** | 支援 — 獨立角色、群聊與 Markdown 記憶 | 支援 — 多 Bot 並行與任務委派 | 支援 — 角色範本與共享記憶 | 支援 — 結構化團隊與頻道 | 工作階段路由與 Markdown 工作流 |
| **沙盒雲端電腦** | 支援 — `boxd` + GUI + **noVNC** 接管 | 支援 — 持久雲端虛擬機 | 支援 — Docker / E2B / Daytona | 支援 — 沙盒瀏覽器與 Shell | 主機 / 容器 Shell（自管安全） |
| **互動打磨與流暢度** | **深度打磨，對齊 Grok Bot 一致體驗** — 靈動頭像、順滑手勢、零抖動捲動 | 消費級標竿體驗 | 偏開發者工具風格 | 偏企業儀表板風格 | CLI / 聊天軟體原生 |
| **行動端成熟度** | **成熟原生 SwiftUI & Compose** — 全功能對齊、震動回饋、手勢、原生看圖 | 成熟原生行動端 | 行動端體驗仍較粗糙 | 行動端體驗仍較粗糙 | 依賴第三方聊天軟體 |
| **原生客戶端支援** | Web、macOS、Win、Linux、**iOS & Android** | Web、桌面端、行動端、Slack/Teams/X | Web、桌面端、iOS & Android | Web、桌面端、iOS & Android | 聊天軟體（WhatsApp/Telegram/Discord 等）+ Web/CLI |
| **即時語音與轉寫** | 支援 — 通話 + 氣泡內轉寫與連播 | 支援 — 原生端對端語音 | 支援 — 可插拔 TTS/STT | 多模態語音支援 | 依賴聊天通路 / 外掛 |
| **模型彈性與 OAuth** | API Key + **OAuth 熱重載** + 單 Bot 路由 | 封閉（僅限 xAI 模型） | BYOM（API Key + Ollama / LM Studio） | BYOM + 現有 AI 訂閱 + AG-UI | BYOM（API Key + Ollama） |
| **互動畫布 / GenUI** | 支援 — 即時 HTML/JS 畫布 + 分享連結 | 有限 | Artifacts / Markdown 例程 | 支援 — 生成式 UI 元件 | 以文字 / 附件為主 |
| **內建內網穿透** | **支援 — 整合 Tailcat** | 不適用（雲端託管） | 使用者自配 / 官方雲 | 使用者自配 / 官方雲 | 使用者自配 / VPS |
| **外掛 UI 擴充** | 支援 — 市集 + 宣告式 UI 插槽 | 閉源整合 | MCP 與應用連接器 | MCP、Composio 與 AG-UI | 20+ 訊息通路與技能 |
| **增量 OTA 更新** | **支援 — `RBDELTA1` + Cloudflare CDN** | 廠商託管更新 | 一般發版 | 一般發版 | 手動 / 映像檔拉取 |
| **定價模式** | 非商業自託管免費 | 付費訂閱 | 自託管免費 / 雲端 `$15–$199+/月` | 核心免費 / 雲端 `~$5/月` 起 + 企業版 | 自託管免費（僅付模型/伺服器費用） |
| **授權條款** | `PolyForm-Noncommercial-1.0.0 + No Claude`（提供商業授權） | 閉源專有 | Apache-2.0 | MIT（核心範本） | 開源 |

### RokBot 的核心優勢

- **與 Grok Bot 一致的深度打磨體驗，同時完全自託管**：靈動有機 Bot 動效、零抖動捲動、互動表單與 Canvas 畫布、即時語音通話 + 氣泡內轉寫連播與 Markdown 記憶一次到位，並完整保留資料主權與 OAuth 熱重載自由。
- **真正打磨到位的原生行動端**：相較於 **Rakazo** 與 **OpenBot** 目前仍較粗糙的行動端體驗，RokBot 提供全功能對齊的原生 **iOS（SwiftUI）** 與 **Android（Kotlin + Jetpack Compose）** 客戶端，具備細膩震動回饋、流暢手勢、原生滑動看圖、背景即時同步、觸控友善的 noVNC 雲端電腦控制、內建 Tailcat 穿透與 `RBDELTA1` 增量 OTA。

---

## 介面預覽

| 桌面端工作台 | 行動端對話 | 行動端 Bot 清單 |
| :---: | :---: | :---: |
| <img src="docs/assets/screenshots/zh-TW/desktop-chat.webp" width="380" alt="桌面端工作台（繁體中文）" /> | <img src="docs/assets/screenshots/zh-TW/mobile-chat.webp" width="175" alt="行動端對話（繁體中文）" /> | <img src="docs/assets/screenshots/zh-TW/mobile-workspace.webp" width="175" alt="行動端 Bot 清單（繁體中文）" /> |

| 互動式畫布 | 模型用量分析 | 外掛市集 |
| :---: | :---: | :---: |
| <img src="docs/assets/screenshots/zh-TW/canvas-share.webp" width="260" alt="互動式畫布（繁體中文）" /> | <img src="docs/assets/screenshots/zh-TW/usage-analytics.webp" width="260" alt="模型用量分析（繁體中文）" /> | <img src="docs/assets/screenshots/zh-TW/plugins-marketplace.webp" width="260" alt="外掛市集（繁體中文）" /> |

---

## 系統架構

```mermaid
flowchart LR
  subgraph Clients["全端原生客戶端"]
    Web["Web UI (React 19)"]
    Desktop["Desktop (Electron)"]
    Android["Android (Compose)"]
    iOS["iOS (SwiftUI)"]
  end

  subgraph Core["自託管服務端"]
    Host["@rokbot/host<br/>(HTTP / SSE / WS / SQLite)"]
    Box["box (boxd)<br/>(Exec / GUI / noVNC)"]
  end

  CDN["Cloudflare R2 + CDN<br/>(RBDELTA1 增量更新)"]

  Web & Desktop & Android & iOS <-->|"REST / SSE / WebSocket"| Host
  Host <-->|"rokbot-box/v1"| Box
  Desktop & Android & iOS -.->|"檢查更新 / 差分修補"| CDN
```

---

## 快速開始

> **安裝檔與下載**
> - **官方網站**：[https://rokbot.cosfoc.com](https://rokbot.cosfoc.com)
> - **全平台完整安裝檔（GitHub Releases）**：[https://github.com/hongfaqiu/rokbot/releases/latest](https://github.com/hongfaqiu/rokbot/releases/latest)
> - **Cloudflare R2 CDN 與增量更新站**：[https://updates.rokbot.cosfoc.com/](https://updates.rokbot.cosfoc.com/)

```bash
# 1. Docker Compose 一鍵部署（Host + Box）
cd box
docker compose up -d --build
```

預設端點：
- **Host Web 與 API**：`http://127.0.0.1:18990`（工作台 `/web/`、管理後台 `/admin/`）
- **Box Exec / Window**：`127.0.0.1:13370` / `127.0.0.1:13390`
- **Box noVNC**：`127.0.0.1:16080` / `127.0.0.1:16081`

本地開發與行動端建置請參考 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) 與 [docs/CLIENTS.md](docs/CLIENTS.md)。

---

## 文件導覽

- [系統架構說明](docs/ARCHITECTURE.md)
- [服務端部署與維運指南](docs/DEPLOYMENT.md)
- [全端客戶端建置與簽章](docs/CLIENTS.md)
- [外掛系統與開發指南](docs/PLUGINS.md)
- [API 契約規範](spec/API_CONTRACT.md) · [互動設計規範](spec/UX_SPEC.md)
- [安全政策](SECURITY.md) · [貢獻指南](CONTRIBUTING.md)

---

## 授權條款

Copyright © 2026 RokBot contributors.

本專案採用 **[PolyForm Noncommercial License 1.0.0 + No Claude Exclusion Rider](LICENSE)**（`PolyForm-Noncommercial-1.0.0 + No Claude`，[官方全文](https://polyformproject.org/licenses/noncommercial/1.0.0)）授權，允許個人使用、自託管、研究學習與非商業分享。任何商業用途須另行取得商業授權，請透過倉庫頁面聯繫著作權人。
