<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/ko/banner-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/screenshots/ko/banner-light.png" />
    <img src="docs/assets/screenshots/ko/banner-light.png" alt="RokBot — 프라이빗 멀티 Bot AI 워크스페이스" width="100%" />
  </picture>

  <p>
    <a href="README.md">English</a> ·
    <a href="README.zh-CN.md">简体中文</a> ·
    <a href="README.zh-TW.md">繁體中文</a> ·
    <a href="README.ja.md">日本語</a> ·
    <strong>한국어</strong>
  </p>

  <p>
    <a href="https://rokbot.cosfoc.com"><img src="https://img.shields.io/badge/Website-rokbot.cosfoc.com-0A84FF?style=flat-square" alt="공식 웹사이트" /></a>
    <a href="https://github.com/hongfaqiu/rokbot/releases/latest"><img src="https://img.shields.io/badge/Releases-전체%20설치%20파일-111111?style=flat-square" alt="GitHub Releases" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-PolyForm%20NC%201.0.0%20%2B%20No%20Claude-111111?style=flat-square" alt="License" /></a>
    <a href="LICENSE#no-claude-exclusion-rider"><img src="https://img.shields.io/badge/Rider-No%20Claude-DC2626?style=flat-square" alt="No Claude Rider" /></a>
    <img src="https://img.shields.io/badge/Node-%3E%3D24.22.1-339933?style=flat-square" alt="Node.js" />
    <img src="https://img.shields.io/badge/pnpm-%3E%3D12.16.1-F69220?style=flat-square" alt="pnpm" />
    <img src="https://img.shields.io/badge/Platforms-Web%20%7C%20macOS%20%7C%20Windows%20%7C%20Linux%20%7C%20iOS%20%7C%20Android-0A84FF?style=flat-square" alt="Platforms" />
    <img src="https://img.shields.io/badge/Updates-RBDELTA1%20OTA-6366F1?style=flat-square" alt="Delta OTA" />
  </p>
</div>

**RokBot**은 데이터와 자격 증명을 직접 통제하면서 전문화된 여러 AI 팀원을 상시 운영할 수 있는 셀프 호스팅 **멀티 Bot AI 워크스페이스**입니다. 각 Bot에 고유한 역할, 영구 Markdown 메모리, 전용 모델 라우팅, 샌드박스 컴퓨터를 부여하고 **Web, macOS, Windows, Linux, iOS, Android**에서 실시간 음성, 인터랙티브 Canvas, 암호화된 원격 연결로 협업하세요.

---

## 제품 소개 영상

<div align="center">
  <a href="docs/assets/rokbot-intro.mp4">
    <img src="docs/assets/intro-poster.png" alt="RokBot 1080p 제품 소개 영상 보기 (1:42 · 내레이션, SFX & BGM)" width="90%" />
  </a>
  <p><sub>썸네일을 클릭해 <strong>1080p HD 9막 런칭 필름</strong>(1:42 · 자연스러운 내레이션, 커스텀 SFX &amp; BGM · 인터랙티브 Canvas, 그룹 채팅, <code>boxd</code> 클라우드 PC &amp; 승인, 통화 기록 및 라우팅 전환, 사용량 통계, 컨텍스트 분석, 능동 케어, 플러그인 워크벤치)을 재생하세요 — <a href="docs/assets/rokbot-intro.mp4">English (rokbot-intro.mp4)</a> · <a href="docs/assets/rokbot-intro-zh.mp4">중국어 버전 (rokbot-intro-zh.mp4, 1:33)</a></sub></p>
</div>

## 라이브 제품 데모

| 데스크톱 워크스페이스 | 모바일 네이티브 경험 |
| :---: | :---: |
| <img src="docs/assets/demo.webp" alt="RokBot 데스크톱 데모: 멀티 Bot, 인터랙티브 폼 카드, 코드 하이라이팅, OAuth 라우팅, 플러그인 마켓" width="540" /> | <img src="docs/assets/demo-mobile.webp" alt="RokBot 네이티브 Android 앱 실제 녹화 (Jetpack Compose): Bot 목록, Nova 채팅 및 Canvas 미리보기 카드, Bot 상세, 사용량 차트, Atlas 코드 채팅" width="215" /> |

*실제 환경 녹화: 역할별 Bot(`Nova`, `Atlas`, `Pixel`, `Scout`) 전환, 인터랙티브 배포 폼 카드, 구문 강조 코드 블록, API/OAuth 실시간 모델 라우팅 및 통합 플러그인 마켓플레이스.*

---

## 핵심 기능

| 영역 | 설명 |
| :--- | :--- |
| **멀티 Bot 팀 & 협업룸** | 개성 있는 유기적 아바타, 역할 분리, 영구 **Markdown 메모리 및 지침 편집기**, Bot 간 협업 기록, 전문 검색 및 리치 응답 카드. |
| **샌드박스 가상 컴퓨터 (`boxd`)** | 격리된 Linux 데스크톱 컨테이너, exec/윈도우 API(`rokbot-box/v1`), **noVNC** 실시간 미리보기 및 키보드/마우스 제어, Fork 인스턴스, 클립보드 동기화. |
| **BYOM + OAuth 핫 리로드** | API 키와 **OAuth 직접 로그인**(OpenAI, Claude, Gemini, GitHub Copilot, Qwen, 커스텀 엔드포인트) 지원. **Host 재시작 없이 Bot별 모델 즉시 전환**. |
| **실시간 음성 & 음성 메모** | VAD 기반 저지연 음성 통화, 말풍선 아래 인라인 음성 전사 및 복사, 자동 연속 재생, 커스텀 TTS. |
| **인터랙티브 Canvas** | 채팅 안에서 HTML/JS 인터랙티브 미니 앱과 대시보드를 즉시 생성, 미리보기 및 공유 링크 발급. |
| **네이티브 크로스 플랫폼** | **Web**(React 19 + Vite), **Desktop**(Electron), **iOS**(SwiftUI), **Android**(Kotlin + Jetpack Compose)가 단일 프로토콜과 디자인 토큰 공유. |
| **내장 Tailcat 원격 접속** | 퍼블릭 포트 개방이나 복잡한 VPN 설정 없이 모바일·데스크톱 앱을 프라이빗 Host에 안전하게 연결. |
| **통합 플러그인 플랫폼** | 테마 토큰, 선언적 UI 슬롯, 슬래시 명령어, 원격 브리지(내장 `agy-remote` 포함)를 마켓플레이스에서 확장. |
| **증분 OTA 업데이트 (`RBDELTA1`)** | Cloudflare R2 + CDN 기반 바이너리 차분 패치로 수 MB 다운로드만으로 클라이언트 업그레이드. |

---

## 제품 비교

공개 문서 및 제품 정보를 기반으로 정리한 객관적 비교입니다(2026년 12월 기준):

| 항목 | **RokBot** | **Grok Bot** | **Rakazo** | **OpenBot** *(CopilotKit)* | **OpenClaw** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **호스팅 & 데이터 통제** | 셀프 호스팅 (로컬 / Docker / VPS) | 클라우드 SaaS 전용 | 셀프 호스팅 (Docker) 또는 Cloud | 로컬 / Docker / K8s 또는 Cloud | 셀프 호스팅 (로컬 / VPS) |
| **멀티 Bot & 메모리** | 지원 — 역할·룸·Markdown 메모리 | 지원 — 병렬 Bot 및 위임 | 지원 — 역할 템플릿·공유 학습 | 지원 — 구조화된 팀·채널 | 세션 라우팅·Markdown 워크플로우 |
| **샌드박스 컴퓨터** | 지원 — `boxd` + GUI + **noVNC** 제어 | 지원 — 영구 클라우드 VM | 지원 — Docker / E2B / Daytona | 지원 — 샌드박스 브라우저·Shell | 호스트 / 컨테이너 Shell |
| **UX 완성도 & 부드러움** | **Grok Bot 수준의 정교한 UX** — 유기적 아바타, 부드러운 제스처, 끊김 없는 스크롤 | 소비자용 레퍼런스 UX | 개발자 도구 지향 | 엔터프라이즈 대시보드 지향 | CLI / 채팅 앱 기본 |
| **모바일 앱 완성도** | **성숙한 네이티브 SwiftUI & Compose** — 풀 기능, 햅틱, 제스처, 미디어 뷰어 | 완성도 높은 네이티브 앱 | 아직 투박한 초기 동반 앱 | 아직 투박한 초기 동반 앱 | 서드파티 채팅 앱 의존 |
| **네이티브 앱** | Web, macOS, Win, Linux, **iOS & Android** | Web, 데스크톱, 모바일, Slack/Teams/X | Web, 데스크톱, iOS & Android | Web, 데스크톱, iOS & Android | 채팅 앱 (WhatsApp/Telegram/Discord 등) + Web/CLI |
| **실시간 음성** | 지원 — 통화 + 인라인 전사·연속 재생 | 지원 — 네이티브 음성 대화 | 지원 — 교체 가능한 TTS/STT | 멀티모달 음성 지원 | 채팅 채널 / 플러그인 경유 |
| **모델 유연성 & OAuth** | API 키 + **OAuth 핫 리로드** + Bot별 라우팅 | 폐쇄형 (xAI 모델 전용) | BYOM (API 키 + Ollama / LM Studio) | BYOM + 기존 구독 연동 + AG-UI | BYOM (API 키 + Ollama) |
| **인터랙티브 Canvas** | 지원 — HTML/JS Canvas + 공유 링크 | 제한적 | Artifacts / Markdown 루틴 | 지원 — Generative UI | 텍스트 / 첨부파일 위주 |
| **내장 NAT 통과** | **지원 — Tailcat 통합** | 해당 없음 (클라우드) | 사용자 설정 / Cloud | 사용자 설정 / Cloud | 사용자 설정 / VPS |
| **플러그인 UI 확장** | 지원 — 마켓 + 선언적 UI 슬롯 | 비공개 통합 | MCP 및 커넥터 | MCP, Composio, AG-UI | 20+ 메시징 채널·스킬 |
| **증분 OTA 업데이트** | **지원 — `RBDELTA1` + Cloudflare CDN** | 벤더 관리 | 일반 릴리스 | 일반 릴리스 | 수동 / 이미지 풀 |
| **요금제** | 비상업 셀프 호스팅 무료 | 유료 구독 | 셀프 호스팅 무료 / Cloud `$15–$199+/월` | 코어 무료 / Cloud `~$5/월~` + Enterprise | 셀프 호스팅 무료 (API/VPS 실비) |
| **라이선스** | `PolyForm-Noncommercial-1.0.0 + No Claude` (상업 라이선스 별도) | 독점 | Apache-2.0 | MIT (코어 템플릿) | 오픈 소스 |

### RokBot의 차별점

- **Grok Bot 수준의 완성도 높은 UX, 완전한 셀프 호스팅**: 유기적 애니메이션, 끊김 없는 스크롤, 인터랙티브 폼·Canvas, 인라인 전사 지원 실시간 음성, Markdown 메모리를 제공하면서 데이터 주권과 OAuth 핫 리로드를 온전히 유지합니다.
- **진짜 네이티브 모바일 완성도**: **Rakazo**와 **OpenBot**의 모바일 앱이 아직 다소 투박한 수준인 것과 달리, RokBot은 햅틱 피드백, 부드러운 제스처, 네이티브 미디어 뷰어, 백그라운드 동기화, 터치 친화적 noVNC 제어, 내장 Tailcat, `RBDELTA1` 증분 OTA를 갖춘 **iOS(SwiftUI) / Android(Compose)** 앱을 제공합니다.

---

## 스크린샷

| 데스크톱 워크스페이스 | 모바일 채팅 | 모바일 Bot 목록 |
| :---: | :---: | :---: |
| <img src="docs/assets/screenshots/ko/desktop-chat.webp" width="380" alt="데스크톱 워크스페이스 (한국어)" /> | <img src="docs/assets/screenshots/ko/mobile-chat.webp" width="175" alt="모바일 채팅 (한국어)" /> | <img src="docs/assets/screenshots/ko/mobile-workspace.webp" width="175" alt="모바일 Bot 목록 (한국어)" /> |

| 인터랙티브 Canvas | 토큰 사용량 분석 | 플러그인 마켓플레이스 |
| :---: | :---: | :---: |
| <img src="docs/assets/screenshots/ko/canvas-share.webp" width="260" alt="인터랙티브 Canvas (한국어)" /> | <img src="docs/assets/screenshots/ko/usage-analytics.webp" width="260" alt="토큰 사용량 분석 (한국어)" /> | <img src="docs/assets/screenshots/ko/plugins-marketplace.webp" width="260" alt="플러그인 마켓플레이스 (한국어)" /> |

---

## 아키텍처

```mermaid
flowchart LR
  subgraph Clients["네이티브 클라이언트"]
    Web["Web UI (React 19)"]
    Desktop["Desktop (Electron)"]
    Android["Android (Compose)"]
    iOS["iOS (SwiftUI)"]
  end

  subgraph Core["셀프 호스팅 백엔드"]
    Host["@rokbot/host<br/>(HTTP / SSE / WS / SQLite)"]
    Box["box (boxd)<br/>(Exec / GUI / noVNC)"]
  end

  CDN["Cloudflare R2 + CDN<br/>(RBDELTA1 증분 업데이트)"]

  Web & Desktop & Android & iOS <-->|"REST / SSE / WebSocket"| Host
  Host <-->|"rokbot-box/v1"| Box
  Desktop & Android & iOS -.->|"업데이트 확인 / 차분 패치"| CDN
```

---

## 빠른 시작

> **설치 파일 및 다운로드**
> - **공식 웹사이트**: [https://rokbot.cosfoc.com](https://rokbot.cosfoc.com)
> - **전 플랫폼 전체 설치 파일 (GitHub Releases)**: [https://github.com/hongfaqiu/rokbot/releases/latest](https://github.com/hongfaqiu/rokbot/releases/latest)
> - **Cloudflare R2 CDN & 증분 OTA 허브**: [https://updates.rokbot.cosfoc.com/](https://updates.rokbot.cosfoc.com/)

```bash
# Docker Compose로 Host + Box 한 번에 실행
cd box
docker compose up -d --build
```

기본 엔드포인트:
- **Host Web UI & API**: `http://127.0.0.1:18990` (워크스페이스 `/web/`, 관리자 `/admin/`)
- **Box Exec / Window**: `127.0.0.1:13370` / `127.0.0.1:13390`
- **Box noVNC**: `127.0.0.1:16080` / `127.0.0.1:16081`

자세한 배포 및 클라이언트 빌드 가이드는 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)와 [docs/CLIENTS.md](docs/CLIENTS.md)를 참고하세요.

---

## 문서

- [아키텍처 개요](docs/ARCHITECTURE.md)
- [배포 및 운영 가이드](docs/DEPLOYMENT.md)
- [클라이언트 빌드 및 서명](docs/CLIENTS.md)
- [플러그인 개발 가이드](docs/PLUGINS.md)
- [API 규약](spec/API_CONTRACT.md) · [UX 명세](spec/UX_SPEC.md)
- [보안 정책](SECURITY.md) · [기여 가이드](CONTRIBUTING.md)

---

## 라이선스

Copyright © 2026 RokBot contributors.

본 프로젝트는 **[PolyForm Noncommercial License 1.0.0 + No Claude Exclusion Rider](LICENSE)**(`PolyForm-Noncommercial-1.0.0 + No Claude`, [공식 전문](https://polyformproject.org/licenses/noncommercial/1.0.0))으로 배포됩니다. 개인 사용, 셀프 호스팅, 연구·학습 및 비상업적 공유가 허용되며, 상업적 이용에는 별도의 상업 라이선스가 필요합니다.
