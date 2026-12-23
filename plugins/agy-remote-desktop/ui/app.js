const params = new URLSearchParams(location.search);
const themeParam = params.get('theme');
if (themeParam === 'dark' || themeParam === 'light') {
  document.documentElement.dataset.theme = themeParam;
}

const state = {
  machineId: params.get('machine') || '',
  status: null,
  openInfo: null,
  ports: [],
};

const el = (id) => document.getElementById(id);

function showBanner(msg) {
  const banner = el('error-banner');
  if (!msg) {
    banner.hidden = true;
    banner.textContent = '';
    return;
  }
  banner.textContent = msg;
  banner.hidden = false;
}

function showToast(msg) {
  const toast = el('action-toast');
  if (!msg) {
    toast.hidden = true;
    toast.textContent = '';
    return;
  }
  toast.textContent = msg;
  toast.hidden = false;
}

async function resolveMachineId() {
  if (state.machineId) return state.machineId;
  const res = await fetch('/local/plugins', { cache: 'no-store' });
  if (!res.ok) throw new Error(`获取设备列表失败 (HTTP ${res.status})`);
  const data = await res.json();
  const machines = Array.isArray(data?.machines) ? data.machines : [];
  const withPlugin = machines.find((m) =>
    Array.isArray(m?.plugins) && m.plugins.some((p) => p?.id === 'agy-remote' && p?.enabled !== false),
  ) || machines.find((m) =>
    Array.isArray(m?.plugins) && m.plugins.some((p) => p?.id === 'agy-remote'),
  ) || machines[0];
  if (!withPlugin?.machineId) {
    throw new Error('未检测到在线且已安装 AGY Remote 插件的桌面设备');
  }
  state.machineId = withPlugin.machineId;
  return state.machineId;
}

async function runCommand(command, args = {}) {
  const machineId = await resolveMachineId();
  const res = await fetch(`/local/plugins/${encodeURIComponent(machineId)}/agy-remote/command`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ command, args }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `命令 ${command} 失败 (HTTP ${res.status})`);
  }
  return data?.result ?? data;
}

function openExternal(url) {
  if (!url) return;
  window.open(url, '_blank', 'noopener,noreferrer');
}

function renderStatus() {
  const s = state.status;
  const dot = el('status-dot');
  dot.classList.remove('is-online', 'is-offline');
  if (!s) {
    el('val-proxy').textContent = '未知';
    return;
  }
  dot.classList.add(s.online ? 'is-online' : 'is-offline');
  el('val-proxy').textContent = s.online ? '在线' : '离线';
  el('meta-proxy').textContent = s.online
    ? `版本 ${s.version || 'local'} · 运行中任务 ${s.runningCount ?? 0}`
    : (s.error || '本机代理未启动');

  el('val-hub').textContent = s.hubOnline ? '已连接' : '未检测到';
  el('meta-hub').textContent = s.hubPid ? `PID ${s.hubPid}` : 'Antigravity 桌面端';

  const caffOn = Boolean(s.caffeinate?.enabled);
  el('val-caff').textContent = caffOn ? '已开启' : '已关闭';
  el('meta-caff').textContent = caffOn && s.caffeinate?.pid
    ? `PID ${s.caffeinate.pid}`
    : '防止 Mac 自动休眠';
  const toggle = el('toggle-caff');
  toggle.checked = caffOn;
  toggle.disabled = !s.online;

  el('btn-test-push').disabled = !s.online;
  el('subtitle').textContent = s.online
    ? '反重力本机远程代理已连接'
    : '代理离线，请确认本机 proxy.mjs 正在运行';
}

function renderOpenButtons() {
  const info = state.openInfo;
  el('btn-open-public').disabled = !info?.publicUrl;
  el('btn-open-lan').disabled = !(info?.lanUrl || info?.localUrl);
  el('btn-open-console').disabled = !(info?.publicUrl || info?.lanUrl || info?.localUrl);
}

function renderPorts() {
  const container = el('ports-list');
  container.textContent = '';
  const list = Array.isArray(state.ports) ? state.ports : [];
  if (list.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = state.status?.online ? '未发现可访问的本地服务端口' : '代理离线，无法扫描端口';
    container.appendChild(empty);
    return;
  }
  for (const item of list) {
    const row = document.createElement('div');
    row.className = 'port-row';
    const main = document.createElement('div');
    main.className = 'port-main';
    const title = document.createElement('div');
    title.className = 'port-title';
    title.textContent = `${item.label || item.command || '服务'} · :${item.port}`;
    const detail = document.createElement('div');
    detail.className = 'port-detail';
    detail.textContent = item.detail || item.url || `${item.host || '127.0.0.1'}:${item.port}`;
    main.append(title, detail);

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'btn btn-secondary btn-sm';
    openBtn.textContent = '打开';
    const targetUrl = state.openInfo?.publicUrl && item.url
      ? item.url
      : (item.url || `http://127.0.0.1:${item.port}`);
    openBtn.addEventListener('click', () => openExternal(targetUrl));

    row.append(main, openBtn);
    container.appendChild(row);
  }
}

async function refreshAll() {
  showBanner('');
  try {
    const [status, openInfo] = await Promise.all([
      runCommand('status'),
      runCommand('openInfo'),
    ]);
    state.status = status;
    state.openInfo = openInfo;
    renderStatus();
    renderOpenButtons();
    await refreshPorts();
  } catch (err) {
    showBanner(err?.message || String(err));
  }
}

async function refreshPorts() {
  try {
    const res = await runCommand('ports');
    state.ports = Array.isArray(res?.ports) ? res.ports : [];
    renderPorts();
  } catch (err) {
    state.ports = [];
    renderPorts();
  }
}

el('btn-refresh').addEventListener('click', refreshAll);
el('btn-refresh-ports').addEventListener('click', refreshPorts);

el('btn-open-console').addEventListener('click', () => {
  const url = state.openInfo?.publicUrl || state.openInfo?.lanUrl || state.openInfo?.localUrl;
  openExternal(url);
});
el('btn-open-public').addEventListener('click', () => openExternal(state.openInfo?.publicUrl));
el('btn-open-lan').addEventListener('click', () => openExternal(state.openInfo?.lanUrl || state.openInfo?.localUrl));

el('toggle-caff').addEventListener('change', async (e) => {
  const enabled = Boolean(e.target.checked);
  try {
    const res = await runCommand('caffeinate', { enabled });
    state.status = { ...(state.status ?? {}), caffeinate: res?.caffeinate ?? { enabled } };
    renderStatus();
    showToast(enabled ? '已开启防休眠' : '已关闭防休眠');
  } catch (err) {
    e.target.checked = !enabled;
    showBanner(err?.message || String(err));
  }
});

el('btn-test-push').addEventListener('click', async () => {
  try {
    const res = await runCommand('testPush');
    showToast(res?.ok ? '测试通知已发送' : '测试通知发送失败');
  } catch (err) {
    showBanner(err?.message || String(err));
  }
});

refreshAll();
