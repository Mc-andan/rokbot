#!/usr/bin/env bash
# Build only the redistributable project stage, not the original Host or Box.
set -euo pipefail
cd "$(dirname "$0")/../.."
image="${1:-rokbot-patch:local}"
docker build --platform linux/amd64 -f host/release/Dockerfile.base -t rokbot-patch-base:local host
dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT
cp -a LICENSE NOTICE LICENSES "$dir/"
cat > "$dir/Dockerfile" <<'EOF'
FROM rokbot-patch-base:local
COPY LICENSE NOTICE /opt/rokbot/
COPY LICENSES /opt/rokbot/LICENSES/
EOF
docker build --platform linux/amd64 -t "$image" "$dir"
