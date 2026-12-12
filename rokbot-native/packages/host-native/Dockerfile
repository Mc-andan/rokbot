# Cleanroom @rokbot/host-native container image.
# Supports build context = packages/host-native (used by docker-compose.native.yml)
# or rokbot-native/ workspace root, after `pnpm --filter @rokbot/host-native build`.
FROM node:22-bookworm-slim AS build

RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY . /src
WORKDIR /app

RUN set -e; \
  if [ -f /src/packages/host-native/package.json ]; then \
    PKG=/src/packages/host-native; \
  else \
    PKG=/src; \
  fi; \
  cp "$PKG/package.json" /app/package.json; \
  cp -r "$PKG/dist" /app/dist; \
  node -e "const p=JSON.parse(require('fs').readFileSync('/app/package.json','utf8')); delete p.dependencies['@rokbot/protocol']; delete p.devDependencies; require('fs').writeFileSync('/app/package.json', JSON.stringify(p,null,2));"; \
  npm install --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=18990 \
    ROKBOT_DATA_DIR=/data \
    ROKBOT_DEMO_LLM=1

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./package.json

VOLUME ["/data"]
EXPOSE 18990

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||18990)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["sh", "-c", "node dist/cli.standalone.mjs --host ${HOST} --port ${PORT} --data ${ROKBOT_DATA_DIR}"]
