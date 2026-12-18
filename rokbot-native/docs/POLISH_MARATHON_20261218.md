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
