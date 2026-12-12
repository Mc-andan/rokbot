# RokBot Native

Cleanroom native specification, protocol SDK, and design tokens for RokBot clients (Web, Android/Compose, iOS/macOS/SwiftUI).

## Packages

- `packages/protocol` (`@rokbot/protocol`): TypeScript types, Zod runtime validation schemas, JSON Schema artifacts, golden fixtures, and cleanroom `HostHttpClient` / `SseStreamClient`.
- `packages/design-tokens` (`@rokbot/design-tokens`): Unified light/dark design tokens (`tokens.json`), build generators for CSS variables, Kotlin Compose `Theme` constants, SwiftUI `Color`/`Token` constants, RokBot logo assets, and synthesized notification sound effects.
- `spec/`: Cleanroom API contract (`API_CONTRACT.md`) and UX specification (`UX_SPEC.md`).

## Requirements

- Node.js >= 24.22.1
- pnpm >= 12.16.1

## Verification

```bash
cd rokbot-native
pnpm install
pnpm --filter @rokbot/protocol test
pnpm --filter @rokbot/protocol build
pnpm --filter @rokbot/design-tokens build
```

## License

Apache-2.0
