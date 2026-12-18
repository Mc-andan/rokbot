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
