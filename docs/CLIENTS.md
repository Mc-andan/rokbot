# 全端客户端构建与签名指南 (Clients)

## Web UI (`@rokbot/web-ui`)

```bash
pnpm --filter @rokbot/web-ui dev      # 本地开发服务器
pnpm --filter @rokbot/web-ui build    # 类型检查 + Vite 生产构建 -> packages/web-ui/dist
pnpm --filter @rokbot/web-ui test     # 运行 Vitest 单元测试
```

## 桌面端 (`@rokbot/desktop-app`)

基于 Electron，自动复用 `packages/web-ui/dist`：

```bash
pnpm --filter @rokbot/desktop-app build   # 编译主进程/预加载脚本并拷贝 web-dist
pnpm --filter @rokbot/desktop-app test    # 运行桌面端单元测试
```

如需打包 macOS 的 `rokbot-tailcat` sidecar，可通过环境变量指定路径：

```bash
ROKBOT_TAILCAT_BIN=/path/to/rokbot-tailcat pnpm --filter @rokbot/desktop-app build
```

## Android (`android-native`)

环境要求：JDK 17、Android SDK 36。

```bash
cd android-native
./gradlew :app:testDebugUnitTest   # 运行单元测试
./gradlew :app:assembleRelease     # 生成 R8 压缩后的未签名 APK
```

使用 `~/.rokbot-local/android-signing.json` 进行 V1/V2/V3 签名后，可配合 `scripts/publish-cf-release.mjs` 生成 `RBDELTA1` 增量补丁并发布至 Cloudflare R2：

```bash
node scripts/publish-cf-release.mjs \
  --apk dist/RokBot-android-v0.1.45-release-signed.apk \
  --baseline-dir dist \
  --max-baselines 5 \
  --notes "Release notes here"
```

## iOS (`ios-native`)

- 核心库位于 `ios-native/Sources/RokBotCore`，应用视图位于 `ios-native/App/Sources`。
- 使用 Xcode 打开工程并配置自己的 Apple Developer Team 进行真机签名与调试。
- 运行核心单元测试：

```bash
cd ios-native
swift test
```
