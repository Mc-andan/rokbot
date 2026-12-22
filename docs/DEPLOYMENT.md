# 服务端部署与运维指南 (Deployment)

## 1. Docker Compose 部署（推荐）

`box-native/docker-compose.native.yml` 提供开箱即用的 `host-native` + `box-native` 组合：

```bash
# 1. 先构建 Host 与 Web UI
pnpm install
pnpm --filter @rokbot/protocol build
pnpm --filter @rokbot/design-tokens build
pnpm --filter @rokbot/web-ui build
pnpm --filter @rokbot/host-native build

# 2. 启动容器
cd box-native
docker compose -f docker-compose.native.yml up -d --build
```

启动完成后访问：
- Web 客户端：`http://<你的地址>:18990/web/`
- 管理后台：`http://<你的地址>:18990/admin/`

## 2. 常用环境变量

| 变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `PORT` | `18990` | Host 监听端口 |
| `ROKBOT_BIND_IP` | `0.0.0.0` | 宿主机绑定 IP |
| `ROKBOT_DATA_DIR` | `/data` | SQLite、记忆、附件与插件数据目录 |
| `ROKBOT_PUBLIC_URL` | - | 对外可访问的 Host 基地址（用于分享链接与 OAuth 回调） |
| `ROKBOT_ADMIN_PASSWORD` | - | 首次初始化管理员密码 |
| `ROKBOT_BOX_EXEC_URL` | `http://box-native:1337` | `boxd` 执行服务地址 |
| `ROKBOT_BOX_WINDOW_URL` | `http://box-native:1339` | `boxd` 窗口/GUI 服务地址 |
| `ROKBOT_BOX_VNC_URL` | `http://box-native:6081` | noVNC 服务地址 |
| `ROKBOT_BOX_TOKEN` | - | Host 与 Box 之间的鉴权令牌（生产环境务必修改） |
| `ROKBOT_TTS_URL` | - | 可选 TTS 语音合成接口 |
| `ROKBOT_TTS_API_KEY` | - | 可选 TTS API Key |
| `ROKBOT_AGY_REMOTE_URL` | `auto` | 可选 `agy-remote` 上游代理地址 |
| `TZ` | `Asia/Shanghai` | 容器时区 |

## 3. 模型配置（热生效）

- 在客户端 **设置 → 模型** 或 `/admin/` 中添加服务商（支持 OpenAI 兼容 API Key 及 OAuth 授权接入）。
- 可为每个 Bot 单独指定专属模型与推理深度；Bot 空闲时切换立即生效，**无需重启 Host**。

## 4. 数据持久化与备份

Docker Compose 默认挂载以下命名卷：
- `host-data`：数据库、用户记忆（`agents/<id>/memory/`）、上传附件、插件配置
- `box-workspace` / `box-home`：云电脑工作目录与用户主目录

建议定期备份 `host-data` 卷，并妥善保管 `.env` 与管理员凭证。
