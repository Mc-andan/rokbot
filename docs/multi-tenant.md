# 多用户（多租户）

一台 Host 可以让多个人共用：管理员管 Host，普通用户（成员）只用自己名下的 Bot。每个人的 Bot、记忆、笔记、资料库、画布、设备和会话互相看不到，对方的资源与不存在的资源同样返回 404。本文说明怎么开、怎么用，以及目前还做不到的事。

> 这是**阶段一**。每用户独立的执行容器（box）已经落地，但 Host 级连接器凭据、配置备份、自动审批仍然是全 Host 共用，见文末「已知局限」。

## 角色

| 角色 | 能做什么 |
| --- | --- |
| 管理员（`admin`） | 登录管理页；增删改用户、改角色、禁用启用、签发配对码、改密码；读写所有 Host 级配置；看全 Host 的用量报表 |
| 普通用户（`member`） | **不能登录管理页**（拿到 403，不建立会话）；用自己的用户名密码或管理员签发的配对码登录客户端和网页版；只管自己名下的 Bot、记忆、笔记、资料库、画布、设备；Host 级配置只能经客户端只读读取 |

管理员除了主管理员（`id: default`）外可以有多名；管理员不能禁用或降级自己当前登录的账号，也不能移除最后一名管理员。

## 添加用户

两种方式，都需要管理员登录管理页（「用户」页）。

1. **管理员直接建号**：「用户」页新建，填用户名和密码。不填角色的默认是成员。建号时会一并建立该用户的目录，失败会回滚，不会留下没有工作目录的账号。
2. **邀请链接自助注册**：「用户」页生成一条邀请链接（单次有效，可吊销）。把链接发给对方，对方打开公开落地页（`/invite/<token>`）自己设用户名和密码完成注册。链接用过一次即失效。

成员登录后不能自己改 Host 后台的东西，但可以**改自己的密码**（客户端 / 网页版的账号设置里）。管理员也能替任何用户重置密码或签发配对码——反过来，这也意味着管理员能以该用户身份登录，这是目前成员入门的主要途径。

## 数据隔离

- Bot 的归属记录在 `tenants.json`，并镜像到 `host-data/tenants/bot-owners.json` 给 Bot 运行时读取（运行时靠它决定用哪个用户的记忆目录）。
- 每个用户的数据在 `tenants/<用户 id>/` 下：记忆（`user-memory/`）、资料库（`library/`）、笔记（`notes/`）。主管理员（`default`）的个人资料仍在 `user-profile.json`。
- 网关的每个入口都按 Bot 归属校验：成员的 Bot 读不到、写不到别人的 Bot（转录、改名、回滚对话、删除、附加文件、群聊、发消息）；`/events` 推送按频道和 Bot 过滤；成员的连接器状态检查不再会替别人发起 OAuth 授权。
- 他人的资源和不存在的东西返回同一个 404，Host 级写操作对成员返回 403。

## 升级与迁移

第一次启动多用户版本时，Host 会把存量数据迁移到主管理员名下：

- `agents/*` 记为主管理员名下；
- `user-memory/`、`library/`、`library-index.json` 原子拷贝到 `tenants/default/`，原文件保留，保留修改时间；符号链接不跟随，并记进 `tenants-migration.json`。

迁移是幂等的，重复启动不会重复拷贝。

### 回滚

升级之后如果想退回旧版本，除了切回旧镜像（`rokbot rollback`），还可以先把多用户数据合并回旧路径：

```bash
rokbot tenants status      # 查看迁移状态：completed / rolled_back / pending
rokbot tenants rollback    # 把各用户数据合并回旧路径，并标记为 rolled_back
```

`tenants rollback` 会先停 Host，用同一镜像的临时容器完成合并，再启回来；各用户的数据仍保留在 `tenants/<id>/`，没有删除，再次升级会自动重新迁移（源码模式下直接在 Host 上运行 `node host/tools/host-tenant.mjs rollback`）。

## 多用户 Box 分配模式（三档可配置）

Host 支持在配置文件（`tenants.json` 的 `tenantBox` 字段）及管理后台「用户」页实时配置和切换 Box 分配模式，老配置缺省 `tenantBox` 时自动回填默认 `per-user`（无需重启 Host 即可生效）：

```jsonc
{
  "tenantBox": {
    "mode": "per-user",
    "shared": {
      "image": "rokbot-box:latest",
      "cpuLimit": 4,
      "memoryMb": 8192,
      "idleStopMinutes": 60
    },
    "perUser": {
      "defaultPreset": "standard",
      "maxRunning": 8
    },
    "advanced": {
      "provider": "local-docker",
      "externalUrl": null,
      "pool": { "maxContainers": 8, "defaultPreset": "standard" },
      "perUserOverrides": {}
    }
  }
}
```

### 三档语义说明

1. **`shared`（共享模式 / 穷鬼版）**：
   - 全 Host 只运行一个固定名字的容器（如 `rokbot-tenant-box-shared`），所有用户共用该容器，空闲超时按整个共享容器回收。
   - **文件系统隔离方案与原因**：采用 **Docker 命名卷（`/data/users`）+ `0711` 根目录 + 确定性非 root POSIX UID（`20000–59999`）+ `0700` 每用户工作目录（`/data/users/<userId>`）+ 按请求注入 `--user <uid>:<uid> -w /data/users/<userId>`**。之所以不采用宿主机 bind mount，是因为 macOS Docker Desktop (VirtioFS) 等挂载层会忽略或改写容器内 `chown`/`chmod`；而命名卷由 Linux 内核 ext4 原生强制执行 POSIX 权限——用户不仅 `cat` 不到别人文件，连 `ls /data/users` 也因 `0711` 被内核直接拒绝（`Permission denied`）。相比单纯 `-w` 切换 workdir，即使进程执行 `cd ..` 或绝对路径访问也无法越界。
   - 边界说明：共享模式下同一容器内共享进程命名空间与外网出口，强容器/网络隔离场景请使用 `per-user` 或 `advanced`。

2. **`per-user`（每用户独立模式，默认）**：
   - 每个用户按需拉起独立容器与独立 Docker bridge 网络，一个用户的容器在网络上碰不到另一个用户的容器；
   - 所有用户共用 Host 配置的同一张 box 镜像，不接受用户自定义镜像；
   - 默认配额（`perUser.defaultPreset`：`standard` 2核4G / `high` 4核8G）与最大并发容器数（`perUser.maxRunning`）可在 Host 配置中调整。

3. **`advanced`（进阶模式）**：
   - 支持 `provider=local-docker`（本地 Docker 池）与 `provider=external`（外部 Box 管理服务 `externalUrl` / `ROKBOT_BOX_MANAGER_URL`）两种后端；
   - 支持 `perUserOverrides` 按用户覆盖配额规格（如 `"u_alice": "high"`）或指定独立主机（`{"preset": "high", "dedicatedHost": "https://..."}`）；
   - 当活跃容器达到 `pool.maxContainers` 上限时，新请求不再直接报错，而是进入 **FIFO 排队状态**（`HTTP 202` + `state: "queued"` 与队列序号），待已有容器停止或空闲回收后自动按序拉起。

### 管理接口与后台交互

- `GET / PUT /admin/api/tenant-settings`：读写 `tenantBox` 配置，切换模式时立即清理旧模式遗留的容器与独立网络（例如切到 `shared` 时立即停掉所有每用户容器；切离 `shared` 时停掉共享容器）。
- `GET /admin/api/users`：每个用户的 `box` 状态对象附带 `effectiveMode`、`provider` 与排队信息 `queue`。
- 后台「用户」页顶部展示当前模式、活跃/排队统计，切换模式或执行提供方会弹出二次确认并写明清理影响，确认后立即生效。

## 已知局限（阶段一）

1. **Host 级连接器凭据全 Host 共用**：成员不能写入或重新授权 Host 级连接器；每用户凭据留到后续阶段。
2. **配置备份、自动审批规则是全 Host 的**：管理员能导出所有用户的 Webhook 列表等；自动审批的「始终允许」和审计日志目前只有管理员能看。
3. **成员的 Bot 不能通过对话里的工具再建 Bot**：运行时无法写归属记录，先拒绝，避免建出来的 Bot 落到主用户名下。
4. **没有归属记录的 Bot 归主管理员**：由导入、迁移网关等途径创建的 Bot 默认属于主管理员。
5. **闭源 harness 内置工具未审计**：阶段一只限定了 RokBot 运行时提供给核心端口。
6. **降级到旧版本时**：旧版不认识 `users[]`，成员的会话和设备在旧版里等同管理员；回滚后再升级，降级期间写进旧路径的数据会被旧拷贝遮住。数据不会丢，但版本来回切时要注意。
