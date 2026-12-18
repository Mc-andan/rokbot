# RokBot 5-Hour Deep Polish Marathon Log (2026-12-18)

Started: `2026-12-18 16:37 +08:00` | Target window: `~21:35 +08:00`  
Branch: `feat/rokbot-native-track-b`  
Apple Developer Team ID: `33R6USA42W` (`Developer ID Application: hongfa qiu (33R6USA42W)` + App Store Connect API `Q94W878YZC`)

Each round appends exact file changes, build/test verification results, and screenshot capture status below.

## Round 7 — Apple Developer Signing, Notarization & Baseline Audit (16:37–16:54 +08:00)
- **macOS (`desktop-app`)**:
  - Updated `build/entitlements.mac.plist` (`allow-unsigned-executable-memory`, `disable-library-validation`), `electron-builder.yml` (`hardenedRuntime: true`, `gatekeeperAssess: false`, `notarize: false`, `assets/logo/rokbot-icon-mac.icns`), generated `.icns`, added `scripts/sign-notarize-mac.sh`.
  - Built, signed (`Developer ID Application: hongfa qiu (33R6USA42W)`), Apple-notarized, stapled, and restaged DMG (`NOTARIZED=1`, CDHash `6aa04ed616ea749fb38dcefc8021d5a5a9aab0e7`, `spctl --assess` `accepted`).
- **iOS (`ios-native`)**:
  - Added `DEVELOPMENT_TEAM = 33R6USA42W` in `scripts/gen_xcodeproj.py` + regenerated `RokBotNative.xcodeproj/project.pbxproj`.
  - Added `scripts/build-signed-ios.sh` supporting automatic ASC provisioning when iOS device UDIDs exist, and Release `iphoneos` archive + `Apple Development: Created via API (Q94W878YZC)` (`TeamIdentifier=33R6USA42W`) deep signing (`dist/RokBot-ios-v0.1.32-devsigned.ipa` verified via `codesign --verify --deep --strict`; `PROVISIONED=0` since Team `33R6USA42W` has 0 registered iOS devices).
- **Verification**: `@rokbot/desktop-app` 18 files / 68 tests PASS; `ios-native` `swift test` 31 suites / 129 tests PASS; captured baseline screenshots in `polish_rounds/round_7/`.

## Round 8 — Account Switch Sync, Unread State, Composer/Marketplace Compactness, Image Scroll Perf & Settings IA (16:54–17:32 +08:00)
- **Composer model switcher removal**: Removed `QuickModelSwitcher` / `QuickModelTriggerChip` / `quickModelComposerStrip` from `packages/web-ui/src/components/chat/Composer.tsx`, `SpotlightShell.tsx`, `android-native/.../ChatScreen.kt`, and `ios-native/App/Sources/ChatView.swift` (model switching remains exclusively in Bot Settings & global Model settings).
- **Compact Plugin Marketplace cards**: Tightened Web 2-column marketplace cards (`PluginMarketplacePanel.tsx`), Android compact plugin rows (`54.dp`, `104.dp` shelf cards in `PluginMarketplaceScreen.kt`), and iOS compact marketplace rows/shelf cards (`58pt`, `256pt` in `ConnectorsView.swift`).
- **Mobile image scroll performance**: Configured Coil 3 memory/disk caches without crossfade in `RokBotApp.kt` + added binary stream preference, `720px` size clamp, and `inSampleSize` decoding in `MessageRenderers.kt`; added `ChatAttachmentImageCache` (64MB `NSCache`) + `CGImageSourceCreateThumbnailAtIndex` (`960px`) off-main-thread downsampling in `ChatView.swift` & `ThemeComponents.swift`.
- **Account switching, unread state, 0 MB storage banner & Settings IA**: Added `sessionEpoch` / account-switch cache reset & profile/avatar/username/role sync across Web (`session-store.ts`), Android (`LocalCacheDb.kt`, `HostApiService.kt`, `ChatRepository.kt`, `AccountSwitcherSheet.kt`), and iOS (`AppSessionViewModel.swift`). Suppressed false "0 MB disk pressure" warnings (`sanitizeDiskPressure` / `isActiveWarning` / `parseDiskPressureWarning`). Prevented stale NEW divider on already-read chats (`chat-store.ts`, `ChatRepository.kt`, `ChatViewModel.swift`). Tightened jump-to-bottom FAB size/bottom offset (`TranscriptList.tsx`, `ChatScreen.kt`, `ChatView.swift`) and consolidated duplicate connection/account rows into the unified Account hub (`SettingsHomeScreen.kt`, `SettingsSubpages.kt`, `SettingsView.swift`).
- **Verification**: `@rokbot/web-ui` 29 files / 188 PASS (`vite build` PASS + hot-deployed); `@rokbot/host-native` 38 files / 172 PASS; `@rokbot/desktop-app` 18 files / 68 PASS; Android `./gradlew testDebugUnitTest assembleDebug` PASS (verified on `emulator-5554`); iOS `swift test` 31 suites / 131 PASS + Simulator build PASS (verified on `iPhone 18 Pro`); 11 Round 8 screenshots captured & visually inspected in `polish_rounds/round_8/`.

## Round 9 — Canvas Protocol, Stage Mermaid SVG, Rich Card Charts/Interactions, Inline Seekable Karaoke & VNC Liveness (17:32–17:45 +08:00)
- **Desktop (`desktop-app`)**: Updated `canvas-protocol.ts`, `index.ts`, `scripts/build.mjs`, and `test/desktop-hardening.test.ts` to support `/frame` + `?theme=light|dark` propagation with strict CSP headers and auto-ensure `rokbot-icon-mac.icns` in packaging builds.
- **Web (`packages/web-ui`)**: Rendered real Mermaid SVGs in `StageViewers.tsx` + propagated theme to sandboxed HTML/Canvas iframes; added interactive `°C / °F` toggle + forecast range bars (`WeatherCard.tsx`), `PortfolioPriceChart` + `FinanceSpendingDonut` (`FinanceCards.tsx`), quoted-post & media thumbnails (`XPostCard.tsx`), click-to-seek karaoke words (`AudioWaveformBubble.tsx`), and 5-point `firstPaint` liveness + Teach Recording toggle (`vnc-helpers.ts`, `CloudComputerModal.tsx`).
- **Android (`android-native`)**: Replaced hardcoded sunny icon in `WeatherCard.kt` with dynamic condition glyphs + `°C / °F` toggle + clickable range bars; added `FinanceSpendingDonut` (`FinanceCards.kt`), quoted post & inline media (`XCards.kt`), and inline `CC` seekable karaoke strip (`AudioWaveformBubble.kt`).
- **iOS (`ios-native`)**: Added `StockQuoteCardData.sparkline` + `XPostCardData` quoted/media extraction (`Models.swift`), `PortfolioPriceChart` + `FinanceSpendingDonut` + interactive `WeatherCardView` (`RichCardViews.swift`), inline `CC` seekable karaoke strip (`ThemeComponents.swift`), and 5-point `firstPaint` JS probe + Teach Recording toggle (`VNCWebView.swift`).
- **Verification**: `@rokbot/desktop-app` 18 files / 69 PASS; `@rokbot/web-ui` 29 files / 189 PASS (`vite build` PASS + hot-deployed); Android `./gradlew testDebugUnitTest assembleDebug` PASS (verified on `emulator-5554`); iOS `swift test` 31 suites / 131 PASS + Simulator build PASS (verified on `iPhone 18 Pro`); Round 9 screenshots captured & inspected in `polish_rounds/round_9/`.

## Round 10 — Voice MP3 Queue & Callee Call Pill, Unread Notification Retention, CreateBot Style/Description & Deep Link Parity (17:45–17:58 +08:00)
- **Web (`packages/web-ui`)**: Upgraded `VoiceCallOverlay.tsx` live call mode to `native-aec-v1`, added FIFO `mp3QueueRef` playback queue + callee `RokBotLivingAvatar` inside `HiddenCallButton`, and exposed `HiddenCallButton` in `PopoutChatShell.tsx`; preserved unread notification badges when opening `NotificationsDrawer.tsx`; added outside-click (`pointerdown`), `Escape` dismiss, and upward flip to `Sidebar.tsx` section menu; added Round 10 unit assertions in `r6-round6-polish.test.tsx`.
- **Android (`android-native`)**: Preserved per-item unread dots in `NotificationCenter.kt` on open; enabled `rokbot://` push notification deep links in `NotificationService.java`; passed callee `AgentSummary` into `MinimizedCallTopBarButton` / `HiddenCallButton` (`VoiceCallOverlay.kt`, `HomeScreen.kt`); added optional `description` input & 5-style `BotAvatarStyle` strip to `CreateBotSheet.kt`.
- **iOS (`ios-native`)**: Guarded `VoiceCallEngine.swift` `response.done` against resetting to `.listening` while MP3 playback/queue is still draining (tested in `TrackDRound6Tests.swift`); added callee `RokBotLivingAvatar` to `HiddenCallButton` (`VoiceCallView.swift`, `HomeView.swift`, `ChatView.swift`); aligned swipe Read/Unread state and added `description` + 5-style `BotAvatarStyle` strip to `CreateBotSheet` (`HomeView.swift`).
- **Verification**: `@rokbot/web-ui` 29 files / 190 PASS (`vite build` PASS + hot-deployed to `rokbot-host-native`); Android `./gradlew testDebugUnitTest assembleDebug` PASS & installed on `emulator-5554`; iOS `swift test` PASS & Simulator build installed on `iPhone 18 Pro`; Round 10 screenshots captured & inspected in `polish_rounds/round_10/`.

## Round 11 — Host Connector OAuth, Desktop Deep Links & Legacy Host 404 Compatibility (17:58–18:14 +08:00)
- **Host (`packages/host-native`)**: Added `POST /local/connectors/:id/authorize` in `connectors/routes.ts` & `server/local-routes.ts` (PKCE S256 or demo fallback + env/catalog resolution); unified `renderOAuthHtml` with strict `< > &` JSON script escaping and Accept-negotiated HTML `postMessage('rokbot-oauth-callback')` + `rokbot://oauth/callback` deep-link output in `server/app.ts`; verified in `connectors.test.ts` and deployed compiled `dist/` into `rokbot-host-native`.
- **Desktop (`desktop-app` + `web-ui`)**: Added `oauth-callback` & `template-import` deep-link variants across `desktop-bridge.ts`, `deep-link.ts`, and `App.tsx`, covered in `desktop-hardening.test.ts`.
- **Legacy Host Compatibility**: Added 404/405/501 graceful fallbacks for `getModelSummary` & `getModelConfig` across Web (`api-client.ts`), Android (`HostApiService.kt`), and iOS (`RokBotHTTPClient.swift`), plus Web `searchMessages` (`searchAgents` fallback) & `searchMedia` (`{ items: [] }`), tested in `r6-round6-polish.test.tsx` & `TrackDRound6Tests.swift`.
- **Verification**: `@rokbot/host-native` 38 files / 173 PASS + container `/healthz` & `/admin/` 200; `@rokbot/desktop-app` 18 files / 70 PASS; `@rokbot/web-ui` 29 files / 191 PASS + hot-deployed; Android `./gradlew testDebugUnitTest assembleDebug` PASS; iOS `swift test` & Simulator build PASS; Round 11 screenshots (`web_admin_r11.png`, `web_connectors_r11.png`) inspected.

## Round 12 — Dark Mode Visual Contrast Sweep, Weather Range Fallback & Connector/Marketplace Layout Fixes (18:14–18:21 +08:00)
- **Rich Weather Cards (Web/Android/iOS)**: Added `tempC` / `currentTemp` aliases and `low~high` headline fallback (`3~6°C`) when current point temperature is absent, plus explicit dark-mode `°C` pill contrast (`WeatherCard.tsx`, `WeatherCard.kt`, `RichCardViews.swift`, unit test in `r6-round6-polish.test.tsx`).
- **Web Connectors & Plugin Marketplace**: Changed `ConnectorsModal.tsx` catalog grid from 3-column to 2-column (`sm:grid-cols-2`) to prevent connector name truncation and added explicit dark-mode button text color; moved `PluginMarketplacePanel.tsx` search input to a full-width row above category pills so placeholders never clip.
- **Verification**: `@rokbot/web-ui` 29 files / 192 PASS + hot-deployed; Android `./gradlew testDebugUnitTest assembleDebug` PASS & verified on `emulator-5554`; iOS `swift test` + Simulator build PASS & verified on `iPhone 18 Pro`; Dark Mode screenshots captured & inspected in `polish_rounds/round_12/`.

## Round 13 — Light Mode / EN-ZH Sweep, CloudComputer Iframe Escape Fix & Android Progress Bar Polish (18:21–18:30 +08:00)
- **Web CloudComputerModal (`CloudComputerModal.tsx`)**: Added same-origin VNC iframe `Escape` forwarding & focus guard in watch-only mode (`CLOUD_MODAL_CLOSED_BY_ESC: true` verified live in `ego-browser`) while preserving interactive control-mode key passthrough; improved top-right exit-fullscreen button contrast (`bg-white/10 hover:bg-white/20`).
- **Android BotDetail (`BotDetailScreen.kt`)**: Removed Material3 default `stopIndicator` trailing dot from the `Context Window` `LinearProgressIndicator` (`gapSize = 0.dp`, `drawStopIndicator = {}`), verified on `emulator-5554`.
- **Verification**: `@rokbot/web-ui` 29 files / 192 PASS + hot-deployed; Android `./gradlew testDebugUnitTest assembleDebug` PASS & verified; Light/EN/ZH screenshots captured & inspected in `polish_rounds/round_13/`.

## Round 14 — Bot Detail Subtabs, Reasoning Effort Wrapping & Webhook Credentials Polish (18:26–18:33 +08:00)
- **Web BotDetail (`BotDetailPanel.tsx`, `BotDetailSubTabs.tsx`)**: Fixed horizontal overflow and 2-line `"默认"` character wrap on the 7/8-item Reasoning Effort pill strip inside the 300px Bot Detail drawer by converting it to a stacked `flex-wrap` pill group with `whitespace-nowrap`; ensured explicit secondary foreground color on Webhook reveal toggles; verified Skills, Memory, Tools & Permissions, and Routines subtabs via live screenshots.
- **Verification**: `@rokbot/web-ui` 29 files / 192 PASS (`vite build` PASS + hot-deployed); Android `emulator-5554` verified Bot Model & Effort sheet + lower Bot Detail list; screenshots inspected in `polish_rounds/round_14/`.


## Round 15 — Voice Call Minimized Pill Callee Avatar, Cross-Mode Image Lightbox & Media Verification (18:33–19:13 +08:00)
- **Android Chat Header (`ChatScreen.kt`)**: Passed `agent = activeCallee` into `MinimizedCallTopBarButton` at the chat top bar call pill so active minimized voice calls display the callee `AgentAvatar` consistently across `HomeScreen`, `ChatScreen`, and floating pills (`android_voice_minimized_fixed_r15.png`).
- **Verification**: Android `./gradlew :app:testDebugUnitTest :app:assembleDebug` PASS & installed on `emulator-5554`; verified Web Dark Voice Call Overlay, Web Light/Dark Image Lightbox, Web cross-bot `HiddenCallButton`, Android Fullscreen Lightbox & Dark Mode Chat/Weather, and iOS Light/Dark Chat/Weather/Voice Call Receipt (`polish_rounds/round_15/`).


## Round 16 — Host Admin Console Subpages, Auth/Account Switcher, Create Bot/Group & iOS Marketplace Shelf Fix (19:13–19:23 +08:00)
- **iOS Marketplace (`ios-native/App/Sources/ConnectorsView.swift`)**: Fixed duplicate leading connectors (`Gmail` / `Google Calendar`) across `For You`, `Team`, `Featured`, and `Popular` shelves by prioritizing `.comm` in `Team` and excluding `For You` top picks from `Featured` & `Popular`; widened shelf preview cards from `256pt` to `288pt` and added `.layoutPriority(1)` on title text + `fixedSize` on version badges so multi-character Chinese plugin names render without premature ellipsis.
- **Host `/admin/`, Web & Android Audits**: Inspected Light & Dark `/admin/` subpages (`models`, `voice`, `connectors`, `plugins`, `devices`), password-only Login/Add Account, Account Switcher, New Bot/Group sheets, and Light/Dark Plugin Marketplace across Web & Android.
- **Verification**: iOS `swift test` 31 suites / 133 PASS + `xcodebuild` Simulator build verified on `iPhone 18 Pro` (`ios_connectors_fixed_r16.png`, `ios_connectors_dark_fixed_r16.png`); `@rokbot/desktop-app` 18 files / 70 PASS + build PASS; screenshots inspected in `polish_rounds/round_16/`.


## Round 17 — Desktop Hardening, Shortcuts Copy Polish & Markdown Preview Stripping (19:23–19:32 +08:00)
- **Web UI (`ShortcutsDialog.tsx`, `i18n.ts`, `Sidebar.tsx`, `SearchDialog.tsx`, `NotificationsDrawer.tsx`)**: Removed internal labels (`(Sand Shortcuts)`, `(CSS Highlight)`) from `ShortcutsDialog.tsx`; added shared `stripMarkdownForPreview` helper in `i18n.ts` and applied it across Sidebar row subtitles, Global Search Bot previews, and Notifications/Activity drawer snippets (`web_shortcuts_fixed_r17.png`, `web_global_search_fixed_r17.png`).
- **Android (`NotificationCenter.kt`)**: Reused `TranscriptNormalizer.stripMarkdownForPreview` inside `NotificationRow` & `ActivityRow` so notification cards no longer surface raw `**` or fenced code backticks (`android_notification_drawer_fixed_r17.png`).
- **Verification**: `@rokbot/web-ui` 29 files / 192 PASS + hot-deployed to `rokbot-host-native`; `@rokbot/desktop-app` 18 files / 70 PASS + `build.mjs` PASS; Android `./gradlew :app:testDebugUnitTest :app:assembleDebug` PASS & verified on `emulator-5554`; iOS Dark Home & Settings verified (`ios_home_dark_r17.png`, `ios_settings_r17.png`).


## Round 18 — Host Admin Remaining Subpages, Mobile Responsive Web & iOS Markdown Preview Cleanup (19:32–19:42 +08:00)
- **iOS (`Models.swift`, `HomeView.swift`, `SettingsView.swift`, `TrackDRound6Tests.swift`)**: Added `String.strippedMarkdownPreview` with unit test coverage and applied it across `AgentSummary.previewText` + Notification/Activity body previews so Home rows no longer show raw list bullets (`ios_home_clean_preview_r18.png`); replaced internal `"Cleanroom"` architecture label in `AboutSettingsView`.
- **Web (`SettingsPanelsB.tsx`)**: Replaced internal `"Cleanroom"` description in About settings with `"私有部署多端原生工作区"` / `"Self-hosted multi-platform workspace"` (`web_settings_about_fixed_r18.png`), verified `prefers-reduced-motion` rules across `app.css` & `LoginPage.tsx`, and inspected remaining `/admin/` tabs (`overview`, `bots`, `audit`, `members`, `backup`), Settings Usage (`1,560,870 tokens`), and `390×844` mobile Web view.
- **Verification**: `@rokbot/web-ui` 29 files / 192 PASS + hot-deployed; `@rokbot/desktop-app` 18 files / 70 PASS + build PASS; iOS `swift test` 31 suites / 134 PASS + `RokBotNative` Simulator build verified on `iPhone 18 Pro`.


## Round 19 — Host EN Mode, Web Dark Settings Subpanels & Mobile Dark Mode Sweep (19:47–19:56 +08:00)
- **Host `/admin/` EN Mode**: Verified complete bilingual coverage and dark contrast across `Overview`, `Models & Routing`, `Connectors & CUA`, and `Backup & Diagnostics` (`round_19/`).
- **Web Dark & EN Settings**: Verified `Auto Review + Vault Secrets`, `Diagnostics`, and `Account & Appearance` (EN Dark Mode) render cleanly with proper contrast and restored Light/ZH defaults.
- **Android & iOS Dark Mode**: Captured and inspected `android_settings_dark_r19.png`, `android_marketplace_ext_dark_r19.png`, `ios_settings_dark_r19.png`, and `ios_avatar_style_dark_r19.png` (`5` Bot Living Styles & shapes), restoring Light Mode after verification.


## Round 20 — Web Live SSE Stream & Host/Android Runtime Check (19:50–19:58 +08:00)
- **Reconnect Banner Root Cause**: Identified stale `http://192.168.31.169:18990` account entry in `rb:global:accounts` returning `401` on `/events` and `/notifications`; switched active profile to `http://127.0.0.1:18990` (`SSE: open`, `Last-Event-ID` live, zero reconnect banner).
- **Verification**: Captured `web_live_connected_r20.png`, `web_diagnostics_live_r20.png` (`orderedReplicasV1`, `sendAcceptanceV1`, `windowedTranscript`), `web_bot_skills_live_dark_r20.png`, and `web_mobile_live_r20.png`; confirmed Host `/healthz`, `/admin/`, `/web/` all return HTTP `200` and Android `emulator-5554` logcat has no fatal errors.


## Round 21 — Usage v2 Report Parsing, VoiceCall Receipt Filter, Default Bio Cleanup & Canvas/Streaming Verification (19:59–20:15 +08:00)
- **Android Usage (`UsageScreen.kt`, `Round16ProductCompletenessTest.kt`)**: Added Host v2 `/local/usage/report` schema support (`totals`, `previousTotals`, `dimensions.{model,kind,agent}`, `buckets[].start` labels, and `buckets[].models` arrays) with unit test coverage; verified live on `emulator-5554` (`1.6M` tokens, `108` requests, dated X-axis, per-model bars) alongside `Vault Secrets`, `Device Tools`, and `Coding Workbench`.
- **iOS (`VoiceCallView.swift`, `SettingsViewModel.swift`)**: Ignored redundant English `"Voice call (N turns)"` summary strings in `VoiceCallReceiptCard.previewLine` so Chinese receipt cards surface the first real call turn (`ios_chat_clean_r21.png`), and updated `loadUsage` to select active period `buckets` + `start` labels.
- **Host & Web (`packages/host-native/src/auth/service.ts`)**: Replaced default seeded `"Cleanroom RokBot assistant"` bio with `"RokBot personal AI assistant"`, rebuilt and deployed to `rokbot-host-native`, updated `/data/host.db`, verified live Web streaming auto-scroll (`web_live_stream_r21.png`) and Light/Dark 20-city Canvas Stage (`web_canvas_light_r21.png`, `web_canvas_dark_r21.png`).
- **Verification**: `@rokbot/host-native` 38/173 PASS; Android `:app:testDebugUnitTest :app:assembleDebug` PASS; iOS `swift test` 31/134 PASS + Simulator build verified.


## Round 22 — 5-Surface Pre-Release Parity & UX Sweep (20:15–20:21 +08:00)
- **Web & Desktop**: Built `@rokbot/web-ui` and `@rokbot/desktop-app`, synced `web-dist/` to `rokbot-host-native`, and verified password-only Account Switcher (`web_account_switcher_r22.png`), `Settings -> Model` 9-model catalog (`web_settings_model_r22.png`), no composer model pill (`composerHasModelPill: false`), and clean Light layout (`web_showcase_r22.png`).
- **Android (`emulator-5554`)**: Verified centered compact jump-to-bottom button while scrolled up (`android_chat_scroll_r22.png`), `Bot Detail` (`android_bot_detail_r22.png`), and instant unread clear + zero spurious `0 MB` banner upon returning Home (`android_home_clean_r22.png`).
- **iOS (`iPhone 18 Pro`)**: Verified clean Light Home (`ios_home_clean_r22.png`), deduplicated Marketplace shelves (`ios_connectors_r22.png`), and 5 Living Styles selector (`ios_avatar_style_r22.png`).


## Round 23 — Host Admin & Runtime Health Final Sweep (20:16–20:19 +08:00)
- **Web Runtime**: Scrolled center transcript viewport (`812px`), verified embedded Canvas preview card (`全国天气速览 · 2026-12-17`) + Markdown weather table rendering cleanly (`web_chat_jump_pill_r23.png`) with `consoleErrors: []`.
- **Host `/admin/` & Endpoints**: Verified `/admin/` Models/OAuth layout (`admin_models_zh_r23.png`) and restored Chinese default UI (`admin_overview_zh_r23.png`); confirmed `/healthz`, `/admin/`, `/web/` HTTP `200` and clean `emulator-5554` logcat (`android_logcat=CLEAN`).


## Final Signing & 7-Suite Verification Ledger (Post-Commit `5c821780`)

### Official Release Artifacts (`dist/`)
- **macOS Desktop**: `dist/RokBot-mac-arm64-signed.dmg` (`123M`) & `dist/RokBot-mac-arm64-signed.zip` (`123M`) — Developer ID signed (`TeamIdentifier=33R6USA42W`), notarized & stapled (`xcrun stapler validate`: `The validate action worked!`, `spctl --assess`: `accepted, source=Notarized Developer ID`).
- **iOS Native**: `dist/RokBot-ios-v0.1.32-devsigned.ipa` (`7.5M`) — Release `iphoneos` archive signed with `Apple Development: Created via API (Q94W878YZC)` (`TeamIdentifier=33R6USA42W`, `Identifier=dev.rokbot.app`); embedded `RokBotNative.app` verified via `codesign --verify --deep --strict` (`PROVISIONED=0` since Team `33R6USA42W` has 0 registered devices).
- **Android Release**: `dist/RokBot-android-v0.1.32-marathon-release-signed.apk` (`17M`) — Signed via `android-native/scripts/sign-release.mjs` (`cert SHA-256: 46214d3d1737ebdf1c0cde3ba29671f5ae057c87570e29daaa74da6558e9fe79`); verified via `apksigner verify --verbose` (v3 scheme).

### All 7 Test Suites (0 Failures, 0 Skips After Final Code Edit)
- `@rokbot/protocol`: 5 files / 27 passed (0 failed, 0 skipped)
- `@rokbot/design-tokens`: `build-tokens.mjs --check` PASS
- `@rokbot/host-native`: 38 files / 173 passed (0 failed, 0 skipped)
- `@rokbot/web-ui`: 29 files / 192 passed (0 failed, 0 skipped)
- `@rokbot/desktop-app`: 18 files / 70 passed (0 failed, 0 skipped)
- `android-native` (`:app:testDebugUnitTest`): 32 files / 175 passed (0 failed, 0 skipped)
- `ios-native` (`swift test`): 31 suites / 134 passed (0 failed, 0 skipped)
- **Total**: **771 automated tests + token/asset check passing with 0 failures & 0 skips**; `/healthz`, `/admin/`, `/web/` HTTP `200`; Light Mode restored on Android & iOS.


## Round 24 — Official Brand Cards, Rich Bot Previews, Jump Threshold, CreateBot & Mobile Push End-to-End
- **Official Brand Logo Compact Cards**: Added full-color official SVG/Compose/SwiftUI brand logos (`OpenAI`, `Claude/Anthropic`, `Google Gemini`, `GitHub Copilot`, `Qwen Portal`, `DeepSeek`, `xAI`, `OpenRouter`, `Groq`, `Ollama`, `Moonshot`, `Zhipu`, `MiniMax`, `SiliconFlow`, connectors & plugins) across Host `/admin/`, Web/Desktop, Android, and iOS (`BrandLogoTile.swift`), tightening marketplace & OAuth card density.
- **Jump-to-Bottom Threshold**: Raised scroll-up activation threshold across Web (`distFromBottom >= 340`), Android (`320.dp`), and iOS (`distanceFromBottom > 320`, centered `34pt` FAB) so slight scrolls do not prematurely reveal the jump button.
- **Create Bot & Bot List Rich Previews**: Removed persona/template suggestion chips near Name input and displayed full living Bot avatars inside shape cells across Web, Android, and iOS; added safe inline Markdown rich-text rendering (`**bold**`, `*italic*`, `` `code` ``, `~~strike~~`, `[label](url)`) in Bot list latest-message previews without exposing raw `**` markers.
- **iOS <-> Android Chat & Marketplace Alignment**: Raised iOS Chat top safe-area header fade to `104pt`, converted `VoiceCallReceiptCard` to match Android's compact centered `12pt` pill (`Voice chat · MM:SS`), and tightened iOS Marketplace horizontal cards to `236pt` with full-color `BrandLogoTile`.
- **End-to-End Mobile Push Notifications**: Added `unifiedpush` & `dispatchToUserDevices(userId, msg)` in Host `PushDispatcher` wired into `AgentKernel` replies/approvals & test routes; added Android `POST_NOTIFICATIONS` auto-request + SSE fallback (`dumpsys notification` verified real high-importance `Test Notification` banner on `emulator-5554`); added iOS `LocalNotificationManager.swift` (`UNUserNotificationCenterDelegate` + APNs `PUT /local/device` registration) & `Info.plist` `UIBackgroundModes`.
- **All 7 Test Suites (0 Failures, 0 Skips After Final Code Edit)**: `@rokbot/protocol` (27/27), `@rokbot/design-tokens` (check PASS), `@rokbot/host-native` (173/173), `@rokbot/web-ui` (193/193), `@rokbot/desktop-app` (70/70), `android-native` (177/177), `ios-native` (`swift test` 135/135) — **775 automated tests passing**, Docker `rokbot-host-native` updated (`/healthz=200`), and `dist/RokBot-ios-v0.1.32-devsigned.ipa` (`TeamIdentifier=33R6USA42W`) built & verified (`xcrun` device install requires Team Admin UDID registration for `00008130-001119D10E04001C` and enabling Developer Mode on iPhone).
