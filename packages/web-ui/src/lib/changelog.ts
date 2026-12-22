export interface ChangelogRelease {
  version: string;
  date: string;
  highlightsZh: string[];
  highlightsEn: string[];
}

export const BUILTIN_CHANGELOG: ChangelogRelease[] = [
  {
    version: '0.1.7',
    date: '2026-12-23',
    highlightsZh: [
      'macOS 桌面端对齐修复：修复未聚焦窗口误清未读/Dock 角标、App Translocation 场景自动更新失败、空闲自动更新未安装、透明 Toast 遮挡点击、Cmd+H 唤醒与菜单本地化。',
      'macOS 窗口交互优化：修复紧凑宽度及顶部横幅与交通灯重叠、弹窗全屏状态动态同步、独立窗口重复按钮与拖拽遮罩。',
      'Web 浏览器端修复：修复重载丢 Token 与重复账号、CORS 预检拦截二进制上传（迁移包/测速）、HTTPS 下 VNC 混合内容拦截、旧版 Host SSE 通知/PDF/语音/测速/更新检查兼容。',
    ],
    highlightsEn: [
      'macOS desktop parity: fixed unfocused window clearing unread/Dock badges, App Translocation auto-update swap safety, idle auto-update install, click-blocking toast overlay, Cmd+H wake, and localized Dock/app menus.',
      'macOS window polish: fixed traffic-light clearance in compact mode and top banners, dynamic fullscreen padding, duplicate popout controls, and modal no-drag backdrops.',
      'Browser Web fixes: fixed reload token loss and duplicate accounts, base64 upload CORS preflight (migrate/speedtest), HTTPS VNC mixed content, and Legacy Host SSE notifications/PDF/audio/diagnostics/update checks.',
    ],
  },
  {
    version: '0.1.6',
    date: '2026-12-23',
    highlightsZh: [
      '秒开冷启动缓存：持久记忆上次选中的 Bot、头像与最近对话尾部，重启客户端无需重新加载。',
      '桌面端应用内增量更新：Windows 支持 app.asar RBDELTA1 差分补丁，macOS 支持原子替换，实时显示进度并自动重启。',
      '精简「关于与更新」页面冗余卡片，新增独立更新日志弹窗，并优化进行中状态原始工具名展示。',
      'Android 修复连接旧版 Host 打开文件/视频附件报错 ENOENT 的问题。',
    ],
    highlightsEn: [
      'Instant cold-start caching: persists last selected Bot, avatar, and recent transcript tails across restarts.',
      'In-app desktop delta updates: Windows app.asar RBDELTA1 patches and atomic macOS replacement with live progress and auto-relaunch.',
      'Cleaned up redundant cards in About & Updates, added dedicated Changelog modal, and formatted raw active tool names.',
      'Android: fixed ENOENT errors when opening remote file/video attachments on legacy Host.',
    ],
  },
  {
    version: '0.1.5',
    date: '2026-12-22',
    highlightsZh: [
      '兼容旧版 Host 实时事件流与列表字段，左侧 Bot 列表预览与运行状态实时同步。',
      '修复聊天底部左下角 Bot 实时动态效果。',
      '新消息完整自动弹出，快速滚动到底部不再回弹抖动。',
      '新增开机自启动设置，修复通知点击跳转与当前会话重复弹窗。',
    ],
    highlightsEn: [
      'Tolerant SSE & roster parsing for legacy Host with live sidebar preview and running-state sync.',
      'Fixed bottom-left animated Bot living indicator in active chats.',
      'Auto-revealed incoming messages fully and eliminated jump-to-bottom rebound jitter.',
      'Added desktop auto-start setting and fixed notification click focus & active-chat suppression.',
    ],
  },
  {
    version: '0.1.4',
    date: '2026-12-22',
    highlightsZh: [
      '全新桌面端定制安装/卸载引导，默认优先尝试 Tailcat 直连。',
      '强化图片/视频查看器（拖拽平移、工具栏点击与右键菜单）及链接悬停预览卡片。',
      '延迟测速新增上下行带宽测试，数据迁移支持从旧版导入。',
    ],
    highlightsEn: [
      'Redesigned desktop setup/uninstall wizard with Tailcat-first direct connection.',
      'Enhanced image/video lightbox (pan drag, toolbar actions, context menu) and link hover preview cards.',
      'Added upload/download speed tests to diagnostics and legacy import guidance.',
    ],
  },
  {
    version: '0.1.3',
    date: '2026-12-21',
    highlightsZh: [
      '私有部署多端原生工作区与 Cloudflare R2 增量更新通道上线。',
      '支持多 Bot 对话、语音条展开转写与连续播放、Bot 专属模型配置与云电脑体验优化。',
    ],
    highlightsEn: [
      'Launched self-hosted multi-platform workspace with Cloudflare R2 incremental update feeds.',
      'Added multi-Bot exchanges, inline voice transcript & continuous playback, per-Bot models, and cloud computer polish.',
    ],
  },
];

function splitNotesToBullets(raw: string): string[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];
  const lines = cleaned
    .split(/\r?\n|;\s+|；/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)、])\s*/, '').trim())
    .filter(Boolean);
  return lines.length > 0 ? lines : [cleaned];
}

function normalizeVersion(v: string): string {
  return v.trim().replace(/^v/i, '');
}

function compareVersionsDesc(a: string, b: string): number {
  const pa = normalizeVersion(a).split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = normalizeVersion(b).split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export async function fetchRemoteChangelogRelease(
  baseUrl = 'https://updates.rokbot.cosfoc.com',
): Promise<ChangelogRelease | null> {
  if (typeof fetch !== 'function') return null;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 4000) : null;
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/releases.json`, {
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      updatedAt?: string;
      win?: { versionName?: string; version?: string; releaseNotes?: string; notes?: string; publishedAt?: string };
      mac?: { versionName?: string; version?: string; releaseNotes?: string; notes?: string; publishedAt?: string };
    };
    const pick = data?.win?.releaseNotes || data?.win?.notes ? data.win : data?.mac;
    const versionRaw = pick?.versionName || pick?.version;
    const notesRaw = pick?.releaseNotes || pick?.notes;
    if (!versionRaw || !notesRaw) return null;
    const bullets = splitNotesToBullets(notesRaw);
    if (bullets.length === 0) return null;
    const dateRaw = pick?.publishedAt || data?.updatedAt || '';
    const dateMatch = /^\d{4}-\d{2}-\d{2}/.exec(dateRaw);
    return {
      version: normalizeVersion(versionRaw),
      date: dateMatch ? dateMatch[0] : '',
      highlightsZh: bullets,
      highlightsEn: bullets,
    };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function mergeChangelog(
  remote: ChangelogRelease | null,
  builtin: ChangelogRelease[] = BUILTIN_CHANGELOG,
): ChangelogRelease[] {
  const base = [...builtin];
  if (!remote) return base.sort((a, b) => compareVersionsDesc(a.version, b.version));
  const remoteVer = normalizeVersion(remote.version);
  const existingIdx = base.findIndex((r) => normalizeVersion(r.version) === remoteVer);
  if (existingIdx >= 0) {
    return base.sort((a, b) => compareVersionsDesc(a.version, b.version));
  }
  return [
    { ...remote, version: remoteVer },
    ...base,
  ].sort((a, b) => compareVersionsDesc(a.version, b.version));
}
