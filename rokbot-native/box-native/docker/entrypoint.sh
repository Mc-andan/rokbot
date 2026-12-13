#!/usr/bin/env bash
set -euo pipefail

export BOXD_SCREEN_GEOMETRY="${BOXD_SCREEN_GEOMETRY:-1280x800}"

if [[ -z "${BOXD_TOKEN:-}" && -z "${BOXD_TOKEN_FILE:-}" ]]; then
  echo "boxd-entrypoint: WARNING: BOXD_TOKEN not set; generating ephemeral dev token" >&2
  export BOXD_TOKEN
  BOXD_TOKEN="$(python3 -c 'import secrets; print(secrets.token_hex(24))')"
fi

rm -f /tmp/.X*-lock /tmp/.X11-unix/X* 2>/dev/null || true
mkdir -p /run/boxd /home/box/forks /workspace /tmp/.X11-unix
chmod 1777 /tmp/.X11-unix
if [[ ! -f /run/boxd/vnc-tokens ]]; then
  printf '1: 127.0.0.1:5901\n' > /run/boxd/vnc-tokens
fi
chown -R box:box /run/boxd /home/box /workspace

exec /usr/bin/supervisord -n -c /etc/supervisor/conf.d/boxd.conf
