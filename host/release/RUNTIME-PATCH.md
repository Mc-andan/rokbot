# Experimental runtime patch deployment (amd64)

This mode distributes only RokBot's patch stage, project code and dependencies. The original execution image is pulled directly from its pinned upstream registry and the original Host archive is downloaded and verified by the existing patch-host.py on the deployment machine. Generated files stay in a local volume; do not publish or redistribute them.

## Test locally

From the repository root, on a Linux amd64 Docker host:

```bash
python3 -m unittest discover -s host/tests -p runtime_prepare_test.py
bash host/release/build-patch-image.sh
```

For a local test without publishing the patch image, create a local Compose override that uses the local image for the prepare service. Use the local image ID as a cache identity:

```bash
export ROKBOT_PATCH_IMAGE="local/rokbot-patch@$(docker image inspect --format '{{.Id}}' rokbot-patch:local)"
export ROKBOT_PATCH_REVISION="$(git rev-parse --short HEAD)"
cat > /tmp/rokbot-patch-local.yaml <<'EOF'
services:
  prepare:
    image: rokbot-patch:local
    pull_policy: never
EOF
docker compose -f host/release/compose.runtime-patch.yaml -f /tmp/rokbot-patch-local.yaml config --quiet
docker compose -f host/release/compose.runtime-patch.yaml -f /tmp/rokbot-patch-local.yaml up -d
docker compose -f host/release/compose.runtime-patch.yaml -f /tmp/rokbot-patch-local.yaml ps -a
docker compose -f host/release/compose.runtime-patch.yaml -f /tmp/rokbot-patch-local.yaml logs prepare host
```

The local override uses the actual local image, with its ID as the cache key. For a registry deployment set ROKBOT_PATCH_IMAGE to the published immutable repository digest instead, choose a unique ROKBOT_PATCH_REVISION, and omit the local override. The workflow can publish only the patch image on version tags if the maintainer sets ROKBOT_PUBLISH_PATCH_IMAGE=1 after reviewing redistribution permissions.

The default admin endpoint is http://127.0.0.1:18080/admin. Read the setup key using the same Compose files with `exec -T host cat /data/setup-key`. Configure the model and test a conversation and execution desktop. Restart the stack and confirm prepare reuses the same volume. Use a fresh Compose project for initial testing; do not reuse existing production data until migration has been verified. Use a new revision and digest together for updates. Do not use down -v on an installation containing data.

This experimental topology is not yet validated end-to-end; it does not bundle the official web client or support direct Docker socket management. Existing source/image modes remain unchanged.
