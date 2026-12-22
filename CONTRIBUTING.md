# 贡献指南 / Contributing

感谢关注 RokBot！在提交 PR 或 Issue 前，请确认以下事项：

## 许可协议

本仓库采用 **[RokBot Noncommercial License 1.0](LICENSE)**（`LicenseRef-RokBot-Noncommercial-1.0`），**仅允许非商业用途**。提交贡献即表示你同意你的代码在相同许可证下发布。

## 开发环境

- `Node.js >= 24.22.1`
- `pnpm >= 12.16.1`
- Android：JDK 17 + Android SDK 36
- iOS / macOS：Xcode + Swift 6

## 工作流

1. Fork 仓库并从主分支创建特性分支。
2. 保持改动聚焦，跨端交互问题请在 Web/Desktop/Android/iOS 同步考虑。
3. 为新增或修复的逻辑补充单元测试：
   ```bash
   pnpm --filter @rokbot/protocol test
   pnpm --filter @rokbot/host-native test
   pnpm --filter @rokbot/web-ui test
   pnpm --filter @rokbot/desktop-app test
   cd android-native && ./gradlew :app:testDebugUnitTest
   ```
4. 不要提交 `dist/`、`release-artifacts/`、`node_modules/`、本地构建产物或任何签名/密钥文件。
5. 提交信息建议采用 Conventional Commits 格式（如 `feat:`、`fix:`、`docs:`）。
