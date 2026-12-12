# Cleanroom @rokbot/host-native container image.
# Build from packages/host-native after `pnpm --filter @rokbot/host-native build`,
# or from rokbot-native/ workspace root.
FROM node:22-bookworm-slim AS build

RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
RUN node -e "const p=JSON.parse(require('fs').readFileSync('package.json','utf8')); delete p.dependencies['@rokbot/protocol']; p.dependencies.zod='^4.0.0'; require('fs').writeFileSync('package.json', JSON.stringify(p,null,2));" \
  && npm install --omit=dev --no-audit --no-fund

COPY . .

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

CMD ["sh", "-c", "node dist/cli.js --host ${HOST} --port ${PORT} --data ${ROKBOT_DATA_DIR}"]
