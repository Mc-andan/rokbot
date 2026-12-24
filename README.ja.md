<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/ja/banner-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/screenshots/ja/banner-light.png" />
    <img src="docs/assets/screenshots/ja/banner-light.png" alt="RokBot — プライベート マルチ Bot AI ワークスペース" width="100%" />
  </picture>

  <p>
    <a href="README.md">English</a> ·
    <a href="README.zh-CN.md">简体中文</a> ·
    <a href="README.zh-TW.md">繁體中文</a> ·
    <strong>日本語</strong> ·
    <a href="README.ko.md">한국어</a>
  </p>

  <p>
    <a href="https://rokbot.cosfoc.com"><img src="https://img.shields.io/badge/Website-rokbot.cosfoc.com-0A84FF?style=flat-square" alt="公式サイト" /></a>
    <a href="https://github.com/hongfaqiu/rokbot/releases/latest"><img src="https://img.shields.io/badge/Releases-フルインストーラー-111111?style=flat-square" alt="GitHub Releases" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-PolyForm%20NC%201.0.0%20%2B%20No%20Claude-111111?style=flat-square" alt="License" /></a>
    <a href="LICENSE#no-claude-exclusion-rider"><img src="https://img.shields.io/badge/Rider-No%20Claude-DC2626?style=flat-square" alt="No Claude Rider" /></a>
    <img src="https://img.shields.io/badge/Node-%3E%3D24.22.1-339933?style=flat-square" alt="Node.js" />
    <img src="https://img.shields.io/badge/pnpm-%3E%3D12.16.1-F69220?style=flat-square" alt="pnpm" />
    <img src="https://img.shields.io/badge/Platforms-Web%20%7C%20macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20iOS%20%7C%20Android-0A84FF?style=flat-square" alt="Platforms" />
    <img src="https://img.shields.io/badge/Updates-RBDELTA1%20OTA-6366F1?style=flat-square" alt="Delta OTA" />
  </p>
</div>

**RokBot** は、データ主権を手元に保ちながら専門特化した複数の AI チームメイトを常駐運用できる、セルフホスト型**マルチ Bot AI ワークスペース**です。Bot ごとに独立したキャラクター、永続 Markdown メモリ、個別モデルルーティング、サンドボックス化された仮想コンピュータを割り当て、**Web・macOS・Windows・Linux・iOS・Android** からリアルタイム音声、インタラクティブ Canvas、暗号化リモート接続で快適に協働できます。

---

## 製品紹介動画

<div align="center">
  <a href="docs/assets/rokbot-intro.mp4">
    <img src="docs/assets/intro-poster.png" alt="RokBot 1080p 製品紹介ムービーを見る（1:42・ナレーション、SFX & BGM）" width="90%" />
  </a>
  <p><sub>サムネイルをクリックして <strong>1080p HD 9幕紹介動画</strong>（1:42・自然なナレーション、カスタムSFX &amp; BGM・インタラクティブCanvas、グループチャット、<code>boxd</code> クラウドPC &amp; 承認、通話履歴とルーティング切替、使用量統計、コンテキスト内訳、プロアクティブケア、プラグインワークベンチ）を再生 — <a href="docs/assets/rokbot-intro.mp4">English (rokbot-intro.mp4)</a> · <a href="docs/assets/rokbot-intro-zh.mp4">中国語版 (rokbot-intro-zh.mp4, 1:33)</a></sub></p>
</div>

## ライブ製品デモ

| デスクトップワークスペース | モバイルネイティブ体験 |
| :---: | :---: |
| <img src="docs/assets/demo.webp" alt="RokBot デスクトップデモ：マルチ Bot、対話型フォームカード、コードハイライト、OAuth ルーティング、プラグインマーケット" width="540" /> | <img src="docs/assets/demo-mobile.webp" alt="RokBot ネイティブ Android アプリ実機録画（Jetpack Compose）：Bot 一覧、Nova チャット＆Canvas プレビュー、Bot 詳細、使用量グラフ、Atlas コードチャット" width="215" /> |

*実機録画デモ：役割別の Bot（`Nova`、`Atlas`、`Pixel`、`Scout`）切替、対話型デプロイ設定カード、シンタックスハイライト、API/OAuth ライブモデルルーティング、統合プラグインマーケットプレイス。*

---

## 主な特徴

| 機能 | 概要 |
| :--- | :--- |
| **マルチ Bot チーム & ルーム** | 個別の有機的シルエットアバター、役割分担、永続 **Markdown メモリ・指示エディタ**、Bot 間コラボレーション履歴、全文検索、リッチ返信カード。 |
| **サンドボックス仮想 PC (`boxd`)** | 隔離 Linux デスクトップコンテナ、exec / ウィンドウ API（`rokbot-box/v1`）、**noVNC** リアルタイムプレビューと操作引き継ぎ、Fork インスタンス、クリップボード同期。 |
| **BYOM + OAuth ホットリロード** | API キーと **OAuth ログイン**（OpenAI、Claude、Gemini、GitHub Copilot、Qwen、カスタムエンドポイント）に対応。**Host 再起動なしで Bot 単位に即時切替**。 |
| **リアルタイム音声 & ボイスノート** | VAD 対応の低遅延音声通話、吹き出し内での文字起こし展開・コピー、連続自動再生、TTS カスタマイズ。 |
| **インタラクティブ Canvas** | チャット内で HTML/JS の対話型ミニアプリやダッシュボードを即時生成・プレビュー・限定リンク共有。 |
| **ネイティブクロスプラットフォーム** | **Web**（React 19 + Vite）、**Desktop**（Electron）、**iOS**（SwiftUI）、**Android**（Kotlin + Jetpack Compose）が単一プロトコルとデザイントークンを共有。 |
| **内蔵 Tailcat リモート接続** | パブリックポート開放や複雑な VPN 設定なしで、モバイル / デスクトップから自宅・社内 Host へ安全に接続。 |
| **統合プラグイン基盤** | テーマトークン、宣言的 UI スロット、スラッシュコマンド、リモートブリッジ（内蔵 `agy-remote` 含む）をマーケットから導入。 |
| **差分 OTA アップデート (`RBDELTA1`)** | Cloudflare R2 + CDN 経由のバイナリ差分パッチで、数 MB のダウンロードで各クライアントを高速更新。 |

---

## 競合製品との比較

公開ドキュメントと製品情報に基づく客観的な比較です（2026 年 12 月時点）：

| 項目 | **RokBot** | **Grok Bot** | **Rakazo** | **OpenBot** *(CopilotKit)* | **OpenClaw** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **ホスティング & データ管理** | セルフホスト（ローカル / Docker / VPS） | クラウド SaaS のみ | セルフホスト（Docker）または Cloud | ローカル / Docker / K8s または Cloud | セルフホスト（ローカル / VPS） |
| **マルチ Bot & メモリ** | 対応 — 役割別・ルーム・Markdown メモリ | 対応 — 並列 Bot と委譲 | 対応 — 役割テンプレート・共有学習 | 対応 — 構造化チーム・チャンネル | セッションルーティング・Markdown 定義 |
| **サンドボックス仮想 PC** | 対応 — `boxd` + GUI + **noVNC** 操作 | 対応 — 永続クラウド VM | 対応 — Docker / E2B / Daytona | 対応 — サンドボックスブラウザ・Shell | ホスト / コンテナ Shell（自前管理） |
| **UX の磨き込み** | **Grok Bot 同等の洗練された体験** — 動きのあるアバター、滑らかな操作、ガタつきゼロ | コンシューマー向けリファレンス UX | 開発者ツール寄り | 企業向けダッシュボード寄り | CLI / チャットアプリ標準 |
| **モバイルアプリの完成度** | **成熟したネイティブ SwiftUI & Compose** — フル機能、触覚フィードバック、ジェスチャー | 洗練されたネイティブアプリ | まだ粗削りなコンパニオン | まだ粗削りなコンパニオン | 外部チャットアプリ依存 |
| **ネイティブアプリ** | Web、macOS、Win、Linux、**iOS & Android** | Web、デスクトップ、モバイル、Slack/Teams/X | Web、デスクトップ、iOS & Android | Web、デスクトップ、iOS & Android | チャットアプリ（WhatsApp/Telegram/Discord 等）+ Web/CLI |
| **リアルタイム音声** | 対応 — 通話 + インライン文字起こし・連播 | 対応 — ネイティブ音声対話 | 対応 — 選択可能な TTS/STT | マルチモーダル音声対応 | チャット連携 / プラグイン経由 |
| **モデル柔軟性 & OAuth** | API キー + **OAuth ホットリロード** + Bot 別割当 | クローズド（xAI のみ） | BYOM（API キー + Ollama / LM Studio） | BYOM + 既存サブスク + AG-UI | BYOM（API キー + Ollama） |
| **インタラクティブ Canvas** | 対応 — HTML/JS Canvas + 共有リンク | 限定的 | Artifacts / Markdown ルーチン | 対応 — Generative UI | 主にテキスト / 添付ファイル |
| **内蔵 NAT 越え** | **対応 — Tailcat 統合** | 非該当（クラウド） | ユーザー設定 / Cloud | ユーザー設定 / Cloud | ユーザー設定 / VPS |
| **プラグイン UI 拡張** | 対応 — マーケット + UI スロット | クローズド連携 | MCP・コネクタ | MCP・Composio・AG-UI | 20+ メッセージング連携・スキル |
| **差分 OTA 更新** | **対応 — `RBDELTA1` + Cloudflare CDN** | ベンダー管理 | 通常リリース | 通常リリース | 手動 / イメージ更新 |
| **価格** | 非商用セルフホスト無料 | 有料サブスク | セルフホスト無料 / Cloud `$15–$199+/月` | コア無料 / Cloud `~$5/月〜` + Enterprise | セルフホスト無料（API/VPS 実費のみ） |
| **ライセンス** | `PolyForm-Noncommercial-1.0.0 + No Claude`（商用ライセンス別） | プロプライエタリ | Apache-2.0 | MIT（コアテンプレート） | オープンソース |

### RokBot が選ばれる理由

- **Grok Bot 水準の洗練された UX をセルフホストで**：有機的アニメーション、滑らかなスクロール、対話型フォーム＆Canvas、インライン文字起こし付きリアルタイム音声、Markdown メモリを備えつつ、データ主権と OAuth ホットリロードを完全に確保。
- **妥協のないネイティブモバイル品質**：**Rakazo** や **OpenBot** のモバイルアプリがまだ粗削りな段階にある中、RokBot は触覚フィードバック、流暢なジェスチャー、ネイティブメディアビューア、バックグラウンド同期、タッチ最適化 noVNC、Tailcat 接続、`RBDELTA1` 差分 OTA を備えた **iOS (SwiftUI) / Android (Compose)** を提供します。

---

## スクリーンショット

| デスクトップ | モバイルチャット | モバイル Bot 一覧 |
| :---: | :---: | :---: |
| <img src="docs/assets/screenshots/ja/desktop-chat.webp" width="380" alt="デスクトップ画面（日本語）" /> | <img src="docs/assets/screenshots/ja/mobile-chat.webp" width="175" alt="モバイルチャット（日本語）" /> | <img src="docs/assets/screenshots/ja/mobile-workspace.webp" width="175" alt="モバイル Bot 一覧（日本語）" /> |

| インタラクティブ Canvas | トークン使用量分析 | プラグインマーケット |
| :---: | :---: | :---: |
| <img src="docs/assets/screenshots/ja/canvas-share.webp" width="260" alt="インタラクティブ Canvas（日本語）" /> | <img src="docs/assets/screenshots/ja/usage-analytics.webp" width="260" alt="トークン使用量分析（日本語）" /> | <img src="docs/assets/screenshots/ja/plugins-marketplace.webp" width="260" alt="プラグインマーケット（日本語）" /> |

---

## アーキテクチャ

```mermaid
flowchart LR
  subgraph Clients["ネイティブクライアント"]
    Web["Web UI (React 19)"]
    Desktop["Desktop (Electron)"]
    Android["Android (Compose)"]
    iOS["iOS (SwiftUI)"]
  end

  subgraph Core["セルフホスト基盤"]
    Host["@rokbot/host<br/>(HTTP / SSE / WS / SQLite)"]
    Box["box (boxd)<br/>(Exec / GUI / noVNC)"]
  end

  CDN["Cloudflare R2 + CDN<br/>(RBDELTA1 差分更新)"]

  Web & Desktop & Android & iOS <-->|"REST / SSE / WebSocket"| Host
  Host <-->|"rokbot-box/v1"| Box
  Desktop & Android & iOS -.->|"更新確認 / 差分パッチ"| CDN
```

---

## クイックスタート

> **インストーラー・ダウンロード**
> - **公式サイト**：[https://rokbot.cosfoc.com](https://rokbot.cosfoc.com)
> - **全プラットフォーム フルインストーラー（GitHub Releases）**：[https://github.com/hongfaqiu/rokbot/releases/latest](https://github.com/hongfaqiu/rokbot/releases/latest)
> - **Cloudflare R2 CDN & 差分 OTA ハブ**：[https://updates.rokbot.cosfoc.com/](https://updates.rokbot.cosfoc.com/)

```bash
# Docker Compose で Host + Box を一括起動
cd box
docker compose up -d --build
```

デフォルトエンドポイント：
- **Host Web UI & API**: `http://127.0.0.1:18990`（ワークスペース `/web/`、管理画面 `/admin/`）
- **Box Exec / Window**: `127.0.0.1:13370` / `127.0.0.1:13390`
- **Box noVNC**: `127.0.0.1:16080` / `127.0.0.1:16081`

詳細は [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) および [docs/CLIENTS.md](docs/CLIENTS.md) を参照してください。

---

## ドキュメント

- [アーキテクチャ概要](docs/ARCHITECTURE.md)
- [デプロイ・運用ガイド](docs/DEPLOYMENT.md)
- [クライアントビルド・署名手順](docs/CLIENTS.md)
- [プラグイン開発ガイド](docs/PLUGINS.md)
- [API 契約](spec/API_CONTRACT.md) · [UX 仕様](spec/UX_SPEC.md)
- [セキュリティポリシー](SECURITY.md) · [コントリビューション](CONTRIBUTING.md)

---

## ライセンス

Copyright © 2026 RokBot contributors.

本プロジェクトは **[PolyForm Noncommercial License 1.0.0 + No Claude Exclusion Rider](LICENSE)**（`PolyForm-Noncommercial-1.0.0 + No Claude`、[公式テキスト](https://polyformproject.org/licenses/noncommercial/1.0.0)）の下で提供されます。個人利用、セルフホスト、研究・学習、非商用での共有が許可されています。商用利用には別途商用ライセンスが必要です。
