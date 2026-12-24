export const ADMIN_UI_PAGES_OPS_JS = `
  /* ========================== OPS HELPERS & SAFE FALLBACKS ========================== */
  function opsEnsureState() {
    if (typeof state.execBoxDraft === 'undefined') state.execBoxDraft = null;
    if (!Array.isArray(state.vncViewers)) state.vncViewers = [];
    if (!state.updatesData) state.updatesData = null;
    if (!Array.isArray(state.invites)) state.invites = [];
    if (!Array.isArray(state.securityAudit)) state.securityAudit = [];
    if (!state.auditSubTab) state.auditSubTab = 'rules';
    if (!state.diagSubTab) state.diagSubTab = 'system';
    if (!state.legacyMigrateRemoteDraft) {
      state.legacyMigrateRemoteDraft = {
        baseUrl: '',
        username: '',
        password: '',
        includeCredentials: true,
        includeTranscripts: true,
        includeAttachments: true,
        pauseImportedAutomations: true
      };
    }
    if (!state.legacyMigrateArchiveDraft) {
      state.legacyMigrateArchiveDraft = {
        localPath: '',
        includeTranscripts: true,
        includeAttachments: true,
        pauseImportedAutomations: true
      };
    }
    if (typeof state.pushTestFeedback === 'undefined') state.pushTestFeedback = null;
  }

  function opsBuildBoxDraft(boxConfig, diag) {
    var bc = (boxConfig && boxConfig.config) || {};
    var d = diag || {};
    var mode = (boxConfig && boxConfig.mode) || bc.mode || d.boxMode || 'host';
    if (mode !== 'none' && mode !== 'host' && mode !== 'remote') mode = 'host';
    return {
      mode: mode,
      hostWorkspaceDir: bc.hostWorkspaceDir || '',
      hostAllowedRoots: Array.isArray(bc.hostAllowedRoots) ? bc.hostAllowedRoots.join(':') : (bc.hostAllowedRoots || ''),
      hostVncUrl: bc.hostVncUrl || '',
      hostGuiEnabled: bc.hostGuiEnabled !== false,
      hostFullFs: Boolean(bc.hostFullFs),
      remoteExecUrl: bc.remoteExecUrl || '',
      remoteWindowUrl: bc.remoteWindowUrl || '',
      remoteVncUrl: bc.remoteVncUrl || '',
      remoteDesktopVncUrl: bc.remoteDesktopVncUrl || '',
      remoteToken: '',
      hasRemoteToken: Boolean(bc.hasRemoteToken)
    };
  }

  function opsSyncBoxDraftFromDom() {
    if (!state.execBoxDraft) return;
    var el;
    el = document.getElementById('boxHostWorkspace');
    if (el) state.execBoxDraft.hostWorkspaceDir = el.value;
    el = document.getElementById('boxHostRoots');
    if (el) state.execBoxDraft.hostAllowedRoots = el.value;
    el = document.getElementById('boxHostVncUrl');
    if (el) state.execBoxDraft.hostVncUrl = el.value;
    el = document.getElementById('boxHostGuiEnabled');
    if (el) state.execBoxDraft.hostGuiEnabled = Boolean(el.checked);
    el = document.getElementById('boxHostFullFs');
    if (el) state.execBoxDraft.hostFullFs = Boolean(el.checked);
    el = document.getElementById('boxRemoteExecUrl');
    if (el) state.execBoxDraft.remoteExecUrl = el.value;
    el = document.getElementById('boxRemoteWindowUrl');
    if (el) state.execBoxDraft.remoteWindowUrl = el.value;
    el = document.getElementById('boxRemoteVncUrl');
    if (el) state.execBoxDraft.remoteVncUrl = el.value;
    el = document.getElementById('boxRemoteDesktopVncUrl');
    if (el) state.execBoxDraft.remoteDesktopVncUrl = el.value;
    el = document.getElementById('boxRemoteToken');
    if (el) state.execBoxDraft.remoteToken = el.value;
  }

  function opsSvgIcon(kind, color, size) {
    var sz = size || 16;
    var st = color ? ' style="color:' + color + ';flex-shrink:0"' : ' style="flex-shrink:0"';
    if (kind === 'check') {
      return '<svg viewBox="0 0 24 24" width="' + sz + '" height="' + sz + '" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"' + st + ' aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.2l2.3 2.3 4.7-4.8"/></svg>';
    }
    if (kind === 'warn') {
      return '<svg viewBox="0 0 24 24" width="' + sz + '" height="' + sz + '" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"' + st + ' aria-hidden="true"><path d="M12 3L2.8 19a1.4 1.4 0 0 0 1.2 2h16a1.4 1.4 0 0 0 1.2-2L12 3z"/><line x1="12" y1="9" x2="12" y2="13.5"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
    }
    if (kind === 'error') {
      return '<svg viewBox="0 0 24 24" width="' + sz + '" height="' + sz + '" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"' + st + ' aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>';
    }
    if (kind === 'box-none') {
      return '<svg viewBox="0 0 24 24" width="' + sz + '" height="' + sz + '" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"' + st + ' aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
    }
    if (kind === 'box-host') {
      return '<svg viewBox="0 0 24 24" width="' + sz + '" height="' + sz + '" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"' + st + ' aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><line x1="8" y1="20" x2="16" y2="20"/><line x1="12" y1="16" x2="12" y2="20"/><polyline points="8 9 10.5 11 8 13"/><line x1="12.5" y1="13" x2="16" y2="13"/></svg>';
    }
    if (kind === 'box-remote') {
      return '<svg viewBox="0 0 24 24" width="' + sz + '" height="' + sz + '" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"' + st + ' aria-hidden="true"><path d="M12 2l8.5 4.9v9.8L12 21.6 3.5 16.7V6.9L12 2z"/><polyline points="3.5 6.9 12 11.8 20.5 6.9"/><line x1="12" y1="11.8" x2="12" y2="21.6"/></svg>';
    }
    if (kind === 'info') {
      return '<svg viewBox="0 0 24 24" width="' + sz + '" height="' + sz + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' + st + ' aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';
    }
    return RokBotSvg.icon(kind, sz);
  }

  function opsFmtBytes(bytes) {
    var n = Number(bytes || 0);
    if (!isFinite(n) || n <= 0) return '-';
    if (n >= 1073741824) return (n / 1073741824).toFixed(1) + ' GB';
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.round(n / 1024) + ' KB';
    return Math.round(n) + ' B';
  }

  function opsRenderQrSafe(primaryText, fallbackText, size) {
    var sz = size || 148;
    try {
      if (RokBotSvg && typeof RokBotSvg.qrSvg === 'function') {
        var svg = RokBotSvg.qrSvg(primaryText, sz);
        if (svg) return svg;
      }
    } catch (e) {}
    try {
      if (fallbackText && RokBotSvg && typeof RokBotSvg.qrSvg === 'function') {
        var svg2 = RokBotSvg.qrSvg(fallbackText, sz);
        if (svg2) return svg2;
      }
    } catch (e2) {}
    return '<div style="width:' + sz + 'px;height:' + sz + 'px;display:flex;align-items:center;justify-content:center;text-align:center;font-size:11.5px;color:var(--text-muted);padding:10px">' + t('地址过长，请直接复制链接', 'URL too long for QR; copy link instead') + '</div>';
  }

  function opsParseDoctorItems(doc) {
    var items = [];
    if (!doc || typeof doc !== 'object') return items;

    if (Array.isArray(doc.checks) && doc.checks.length > 0) {
      for (var i = 0; i < doc.checks.length; i++) {
        var ch = doc.checks[i] || {};
        var st = String(ch.status || (ch.ok === false ? 'error' : (ch.warn ? 'warn' : 'ok'))).toLowerCase();
        var level = (st === 'error' || st === 'fail' || st === 'failed' || ch.ok === false)
          ? 'error'
          : ((st === 'warn' || st === 'warning') ? 'warn' : 'ok');
        items.push({
          level: level,
          label: ch.label || ch.name || ch.id || ('Check #' + (i + 1)),
          detail: ch.detail || ch.message || (ch.ok === false ? t('检查未通过', 'Check failed') : t('正常', 'OK')),
          hint: ch.hint || ''
        });
      }
      return items;
    }

    var mode = doc.mode || (state.execBoxDraft && state.execBoxDraft.mode) || 'unknown';
    if (doc.error) {
      items.push({
        level: 'error',
        label: t('运行环境连接异常', 'Runtime Check Failed'),
        detail: String(doc.error),
        hint: mode === 'remote'
          ? t('请检查 boxd 服务是否在线、URL 与 Token 是否正确，或切换至宿主模式 (host)', 'Verify boxd service, URL & Token, or switch to host mode.')
          : t('请查看上方配置参数后重新运行自检', 'Review the configuration on the left and retry.')
      });
    }

    if (mode === 'none') {
      items.push({
        level: 'ok',
        label: t('无 Box 轻量模式 (none)', 'No-Box Mode (none)'),
        detail: doc.message || t('已关闭云电脑执行工具，仅保留对话与 MCP 连接器', 'Cloud computer tools disabled; chat & MCP connectors active.'),
        hint: t('如需终端/文件或桌面操作能力，可随时切换至宿主模式 (host) 或远程 boxd', 'Switch to host or remote mode to enable terminal/file/GUI tools.')
      });
      return items;
    }

    if (mode === 'host') {
      items.push({
        level: doc.ok === false ? 'error' : 'ok',
        label: t('宿主运行环境', 'Host Runtime'),
        detail: (doc.hostname ? doc.hostname + ' · ' : '') + (doc.os || '-') + ' / ' + (doc.arch || '-') + (doc.cpus ? (' · ' + doc.cpus + ' vCPU') : ''),
        hint: doc.memoryTotalBytes ? (t('内存可用 ', 'Free RAM ') + opsFmtBytes(doc.memoryFreeBytes) + ' / ' + opsFmtBytes(doc.memoryTotalBytes)) : ''
      });
      items.push({
        level: doc.workspaceRoot ? 'ok' : 'warn',
        label: t('工作目录与授权范围', 'Workspace & Allowed Roots'),
        detail: doc.workspaceRoot || t('未设置工作目录', 'Workspace root not set'),
        hint: Array.isArray(doc.allowedRoots) && doc.allowedRoots.length > 0
          ? (t('额外允许目录: ', 'Extra roots: ') + doc.allowedRoots.join(', '))
          : t('未配置额外允许目录，仅限工作目录内读写', 'Restricted to workspace directory only.')
      });
      items.push({
        level: doc.fullFs ? 'warn' : 'ok',
        label: t('完整文件系统权限', 'Full Filesystem Access'),
        detail: doc.fullFs ? t('已开启（高风险）', 'Enabled (high risk)') : t('已关闭（推荐）', 'Disabled (recommended)'),
        hint: doc.fullFs
          ? t('Bot 可读写整台部署机文件，仅建议个人可信环境使用', 'Bot can access the entire host filesystem; use only in trusted personal environments.')
          : t('文件访问受沙箱目录保护', 'File operations stay within allowed roots.')
      });
      var gui = doc.gui;
      var guiAvail = gui && (gui.available === true || gui.enabled === true || gui.ok === true);
      var guiDesc = typeof gui === 'object' && gui !== null
        ? (gui.reason || gui.backend || gui.status || (guiAvail ? t('桌面工具可用', 'GUI tools available') : t('未检测到桌面控制能力', 'GUI tools unavailable')))
        : (guiAvail ? t('可用', 'Available') : t('不可用', 'Unavailable'));
      items.push({
        level: guiAvail ? 'ok' : 'warn',
        label: t('桌面 GUI 工具能力', 'Host GUI Capability'),
        detail: String(guiDesc),
        hint: doc.vncAvailable ? t('VNC 会话已就绪', 'VNC available') : t('可选：在左侧填写宿主 VNC 地址以支持实时画面预览', 'Optional: configure Host VNC URL for live viewer.')
      });
      if (doc.timezone) {
        items.push({
          level: 'ok',
          label: t('时区配置', 'Timezone'),
          detail: String(doc.timezone),
          hint: ''
        });
      }
      return items;
    }

    if (mode === 'remote') {
      items.push({
        level: doc.ok ? 'ok' : 'error',
        label: t('远程 boxd 连通性', 'Remote boxd Health'),
        detail: doc.ok ? t('健康检查通过', 'Health check passed') : (doc.error || t('无法连接 boxd 服务', 'Cannot reach boxd')),
        hint: doc.health && typeof doc.health === 'object'
          ? (doc.health.version ? ('boxd v' + doc.health.version) : (doc.health.status ? ('status: ' + doc.health.status) : ''))
          : ''
      });
      if (doc.vncOrigin) {
        items.push({
          level: 'ok',
          label: t('noVNC 桌面预览网关', 'noVNC Desktop Origin'),
          detail: String(doc.vncOrigin),
          hint: ''
        });
      } else if (doc.ok) {
        items.push({
          level: 'warn',
          label: t('noVNC 桌面预览网关', 'noVNC Desktop Origin'),
          detail: t('未配置 VNC 地址', 'No VNC URL configured'),
          hint: t('如需在客户端实时观看云电脑画面，请填写 noVNC Desktop URL', 'Fill in noVNC Desktop URL to enable live screen view.')
        });
      }
    }

    if (items.length === 0) {
      items.push({
        level: doc.ok === false ? 'error' : 'ok',
        label: t('自检结果', 'Doctor Result'),
        detail: doc.message || (doc.ok === false ? t('发现异常，请展开原始 JSON 排查', 'Issue detected; expand raw JSON below.') : t('运行正常', 'Healthy')),
        hint: ''
      });
    }
    return items;
  }

  function opsOpenVncViewer(agentId, slot) {
    var safeAgent = agentId || 'main';
    var safeSlot = slot === 'fork' ? 'fork' : 'desktop';
    var baseWeb = (state.sessionMeta && state.sessionMeta.webLoginUrl)
      ? state.sessionMeta.webLoginUrl.replace(/\\/login\\/?$/, '')
      : '/web';
    var directUrl = baseWeb + '/?agent=' + encodeURIComponent(safeAgent) + '&view=screen&slot=' + encodeURIComponent(safeSlot);
    localApi('/agents/' + encodeURIComponent(safeAgent) + '/vnc-ticket', {
      method: 'POST',
      body: JSON.stringify({ slot: safeSlot })
    }).then(function (r) {
      var target = (r && (r.viewerUrl || r.url || r.vncUrl)) || directUrl;
      window.open(target, '_blank', 'noopener');
      toast(t('已打开 VNC 画面', 'Opened VNC viewer'), 'success');
    }).catch(function () {
      window.open(directUrl, '_blank', 'noopener');
      toast(t('已在新窗口打开工作区屏幕视图', 'Opened workspace screen view'), 'success');
    });
  }

  /* ========================== 1. EXECUTION ENVIRONMENT PAGE ========================== */
  async function loadExecution() {
    opsEnsureState();
    var res = await Promise.all([
      api('/box/config').catch(function () { return null; }),
      api('/diagnostics').catch(function () { return null; }),
      api('/computers').catch(function () { return localApi('/computers').catch(function () { return { computers: [] }; }); }),
      api('/vnc/viewer').catch(function () { return { viewers: [] }; })
    ]);
    state.boxConfig = res[0] || null;
    if (res[1]) state.diagnostics = res[1];
    state.computers = (res[2] && res[2].computers) || [];
    state.vncViewers = (res[3] && (res[3].viewers || res[3].sessions)) || [];
    if (!state.execBoxDraft) {
      state.execBoxDraft = opsBuildBoxDraft(state.boxConfig, state.diagnostics);
    }
  }

  function renderExecutionDoctorCard() {
    var doc = state.boxDoctor;
    if (!doc) {
      return (
        '<div class="card" id="boxDoctorCard" style="display:flex;flex-direction:column;justify-content:center;align-items:flex-start;min-height:240px">' +
        '<div class="row" style="gap:8px;margin-bottom:8px">' + opsSvgIcon('info', 'var(--blue-accent)', 18) + '<strong style="font-size:15px">' + t('健康自检报告', 'Box Doctor Report') + '</strong></div>' +
        '<p style="margin:0 0 14px;font-size:13px;color:var(--text-secondary)">' + t('点击右上角「运行自检」检查当前执行环境连通性、权限边界、桌面 GUI 能力与 VNC 可用性。', 'Click Run Doctor to inspect connectivity, filesystem boundaries, GUI capabilities & VNC status.') + '</p>' +
        '<button type="button" class="btn btn-secondary btn-sm" id="doctorEmptyRunBtn">' + t('立即运行自检', 'Run Doctor Now') + '</button>' +
        '</div>'
      );
    }

    var allOk = doc.ok !== false && !doc.error;
    var items = opsParseDoctorItems(doc);
    var rowsHtml = items.map(function (it) {
      var ic = it.level === 'error'
        ? opsSvgIcon('error', 'var(--danger)', 18)
        : (it.level === 'warn' ? opsSvgIcon('warn', 'var(--warning)', 18) : opsSvgIcon('check', 'var(--success)', 18));
      var bg = it.level === 'error'
        ? 'var(--danger-bg)'
        : (it.level === 'warn' ? 'var(--warning-bg)' : 'var(--bg-surface-2)');
      return (
        '<div class="doctor-row" style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-radius:12px;background:' + bg + ';border:1px solid var(--border-subtle)">' +
        '<div style="margin-top:2px">' + ic + '</div>' +
        '<div style="min-width:0;flex:1">' +
        '<div style="font-size:13px;font-weight:600;color:var(--text-primary)">' + esc(it.label) + '</div>' +
        '<div style="font-size:12.5px;color:var(--text-secondary);margin-top:2px;word-break:break-word">' + esc(it.detail) + '</div>' +
        (it.hint ? '<div style="font-size:11.5px;color:var(--text-muted);margin-top:4px">' + esc(it.hint) + '</div>' : '') +
        '</div>' +
        '</div>'
      );
    }).join('');

    return (
      '<div class="card" id="boxDoctorCard">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:12px">' +
      '<div class="row" style="gap:8px">' +
      '<strong style="font-size:15px">' + t('健康自检报告', 'Box Doctor Report') + '</strong>' +
      (allOk
        ? '<span class="badge badge-success">' + t('通过', 'Healthy') + '</span>'
        : '<span class="badge badge-danger">' + t('存在异常', 'Attention') + '</span>') +
      '</div>' +
      '<span class="badge">' + esc(String(doc.mode || (state.execBoxDraft && state.execBoxDraft.mode) || '-')) + '</span>' +
      '</div>' +
      '<div class="doctor-list" style="display:flex;flex-direction:column;gap:8px">' + rowsHtml + '</div>' +
      '<details style="margin-top:12px">' +
      '<summary style="cursor:pointer;font-size:12px;color:var(--text-secondary);user-select:none">' + t('查看原始 JSON 诊断输出', 'Inspect raw JSON output') + '</summary>' +
      '<pre class="mono" style="margin:8px 0 0;padding:10px;border-radius:10px;background:var(--bg-surface-2);border:1px solid var(--border-subtle);font-size:11.5px;overflow:auto;max-height:200px">' + esc(JSON.stringify(doc, null, 2)) + '</pre>' +
      '</details>' +
      '</div>'
    );
  }

  function renderExecutionPage() {
    opsEnsureState();
    var bc = (state.boxConfig && state.boxConfig.config) || {};
    var bRt = (state.boxConfig && state.boxConfig.runtime) || {};
    var savedMode = (state.boxConfig && state.boxConfig.mode) || bc.mode || (state.diagnostics && state.diagnostics.boxMode) || 'host';
    if (!state.execBoxDraft) {
      state.execBoxDraft = opsBuildBoxDraft(state.boxConfig, state.diagnostics);
    }
    var draft = state.execBoxDraft;
    var activeMode = draft.mode || 'host';

    var modes = [
      {
        id: 'none',
        icon: 'box-none',
        title: t('无 Box 模式 (none)', 'No-Box Mode (none)'),
        badge: '',
        desc: t('纯对话与 MCP 连接器，零额外容器与权限，最轻量', 'Pure chat & MCP connectors with zero containers or extra permissions')
      },
      {
        id: 'host',
        icon: 'box-host',
        title: t('宿主模式 (host)', 'Host Mode (host)'),
        badge: t('推荐', 'Recommended'),
        desc: t('部署机直接作为工作环境，支持终端、文件与可选 VNC 桌面', 'Run directly on deployment host with terminal, files & optional VNC') + (bRt.hostname ? (' · ' + bRt.hostname) : '')
      },
      {
        id: 'remote',
        icon: 'box-remote',
        title: t('独立远程 Box (remote)', 'Remote Box (remote)'),
        badge: '',
        desc: t('连接隔离容器 boxd 云电脑，适合多租户强隔离场景', 'Connect isolated boxd cloud container for strict multi-tenant isolation')
      }
    ];

    var modeCardsHtml = modes.map(function (m) {
      var selected = activeMode === m.id;
      var isSaved = savedMode === m.id;
      return (
        '<button type="button" class="mode-card' + (selected ? ' selected active' : '') + '" data-select-box-mode="' + m.id + '" ' +
        'style="text-align:left;cursor:pointer;padding:16px;border-radius:16px;border:' + (selected ? '2px solid var(--accent)' : '1px solid var(--border)') + ';background:' + (selected ? 'var(--bg-card)' : 'var(--bg-surface-2)') + ';display:flex;flex-direction:column;gap:8px;transition:border-color 140ms ease,background-color 140ms ease;box-shadow:' + (selected ? '0 6px 20px var(--shadow-ambient)' : 'none') + '">' +
        '<div class="row" style="justify-content:space-between;width:100%;align-items:center">' +
        '<span class="icon-tile" style="width:34px;height:34px;background:' + (selected ? 'var(--accent)' : 'var(--bg-card)') + ';color:' + (selected ? 'var(--accent-text)' : 'var(--text-primary)') + '">' + opsSvgIcon(m.icon, '', 17) + '</span>' +
        '<div class="row" style="gap:6px">' +
        (m.badge ? '<span class="badge badge-success">' + m.badge + '</span>' : '') +
        (isSaved ? '<span class="badge badge-info">' + t('当前生效', 'Active') + '</span>' : '') +
        '</div>' +
        '</div>' +
        '<div style="font-size:14.5px;font-weight:700;color:var(--text-primary)">' + m.title + '</div>' +
        '<div style="font-size:12.5px;line-height:1.45;color:var(--text-secondary)">' + esc(m.desc) + '</div>' +
        '</button>'
      );
    }).join('');

    var configFormHtml = '';
    if (activeMode === 'host') {
      var calloutBg = draft.hostFullFs ? 'var(--danger-bg)' : 'var(--warning-bg)';
      var calloutBorder = draft.hostFullFs ? 'rgba(220,38,38,0.35)' : 'rgba(217,119,6,0.35)';
      var calloutColor = draft.hostFullFs ? 'var(--danger)' : 'var(--warning)';
      configFormHtml =
        '<div class="card" id="boxHostFields">' +
        '<div style="font-size:15px;font-weight:600;margin-bottom:4px">' + t('宿主模式配置', 'Host Mode Configuration') + '</div>' +
        '<div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:14px">' + t('配置部署机的工作区边界、桌面能力与文件系统权限上限', 'Configure host workspace boundaries, GUI capabilities & filesystem ceiling') + '</div>' +
        '<div class="field-group"><label class="field-label">' + t('宿主工作目录', 'Host Workspace Dir') + '</label><input class="input mono" id="boxHostWorkspace" value="' + esc(draft.hostWorkspaceDir || '') + '" placeholder="./.data/host-workspace" /></div>' +
        '<div class="field-group"><label class="field-label">' + t('允许访问的额外目录（冒号分隔）', 'Allowed Extra Roots (colon-separated)') + '</label><input class="input mono" id="boxHostRoots" value="' + esc(draft.hostAllowedRoots || '') + '" placeholder="/path/to/projects:/tmp" /></div>' +
        '<div class="field-group"><label class="field-label">' + t('可选宿主 VNC 地址', 'Optional Host VNC URL') + '</label><input class="input mono" id="boxHostVncUrl" value="' + esc(draft.hostVncUrl || '') + '" placeholder="http://127.0.0.1:6080" /></div>' +
        '<div style="display:flex;flex-direction:column;gap:12px;margin-top:6px;padding-top:12px;border-top:1px solid var(--border-subtle)">' +
        '<div class="row" style="justify-content:space-between;flex-wrap:nowrap"><div><div style="font-size:13px;font-weight:600">' + t('启用宿主桌面 GUI 工具', 'Enable Host GUI Tools') + '</div><div style="font-size:11.5px;color:var(--text-muted)">' + t('允许具备桌面权限的 Bot 操作屏幕与键鼠（若宿主机支持）', 'Allow bots to control host desktop GUI when supported') + '</div></div>' + switchHtml('boxHostGuiEnabled', Boolean(draft.hostGuiEnabled)) + '</div>' +
        '<div class="row" style="justify-content:space-between;flex-wrap:nowrap"><div><div style="font-size:13px;font-weight:600">' + t('允许访问部署机完整文件系统', 'Allow Full Host Filesystem Access') + '</div><div style="font-size:11.5px;color:var(--text-muted)">' + t('解除工作目录与额外目录沙箱限制', 'Bypass workspace & extra-root directory jail') + '</div></div>' + switchHtml('boxHostFullFs', Boolean(draft.hostFullFs)) + '</div>' +
        '</div>' +
        '<div class="danger-callout" style="margin-top:14px;display:flex;align-items:flex-start;gap:9px;padding:11px 13px;border-radius:12px;background:' + calloutBg + ';border:1px solid ' + calloutBorder + ';color:' + calloutColor + ';font-size:12.5px;line-height:1.45">' +
        opsSvgIcon('warn', calloutColor, 17) +
        '<span>' + t('高危权限提示：开启后 Bot 可读写整台部署机文件，仅建议个人可信环境使用。', 'High-risk permission notice: when enabled, bots can read and write the entire host filesystem. Use only in trusted personal environments.') + '</span>' +
        '</div>' +
        '</div>';
    } else if (activeMode === 'remote') {
      configFormHtml =
        '<div class="card" id="boxRemoteFields">' +
        '<div style="font-size:15px;font-weight:600;margin-bottom:4px">' + t('独立远程 Box 配置', 'Remote boxd Configuration') + '</div>' +
        '<div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:14px">' + t('连接到独立部署的 boxd 守护进程与 noVNC 画面网关', 'Connect to an isolated boxd daemon and noVNC streaming endpoints') + '</div>' +
        '<div class="field-group"><label class="field-label">' + t('boxd Exec URL', 'boxd Exec URL') + '</label><input class="input mono" id="boxRemoteExecUrl" value="' + esc(draft.remoteExecUrl || '') + '" placeholder="http://127.0.0.1:1337" /></div>' +
        '<div class="field-group"><label class="field-label">' + t('boxd Window URL', 'boxd Window URL') + '</label><input class="input mono" id="boxRemoteWindowUrl" value="' + esc(draft.remoteWindowUrl || '') + '" placeholder="http://127.0.0.1:1339" /></div>' +
        '<div class="grid-2">' +
        '<div class="field-group"><label class="field-label">' + t('noVNC Fork URL', 'noVNC Fork URL') + '</label><input class="input mono" id="boxRemoteVncUrl" value="' + esc(draft.remoteVncUrl || '') + '" placeholder="http://127.0.0.1:6081" /></div>' +
        '<div class="field-group"><label class="field-label">' + t('noVNC Desktop URL', 'noVNC Desktop URL') + '</label><input class="input mono" id="boxRemoteDesktopVncUrl" value="' + esc(draft.remoteDesktopVncUrl || '') + '" placeholder="http://127.0.0.1:6080" /></div>' +
        '</div>' +
        '<div class="field-group" style="margin-bottom:0"><label class="field-label">' + t('boxd Token（留空保持不变）', 'boxd Token (leave blank to keep)') + '</label><input class="input mono" type="password" id="boxRemoteToken" value="' + esc(draft.remoteToken || '') + '" placeholder="' + (draft.hasRemoteToken ? '••••••••' : 'BOXD_TOKEN') + '" /></div>' +
        '</div>';
    } else {
      configFormHtml =
        '<div class="card" id="boxNoneFields" style="display:flex;flex-direction:column;justify-content:center;gap:12px">' +
        '<div class="row" style="gap:10px">' +
        '<span class="icon-tile" style="background:var(--info-bg);color:var(--blue-accent)">' + opsSvgIcon('box-none', '', 18) + '</span>' +
        '<div><div style="font-size:15px;font-weight:600">' + t('轻量无容器模式 (none)', 'Lightweight No-Box Mode (none)') + '</div><div style="font-size:12.5px;color:var(--text-secondary)">' + t('不挂载云电脑，不赋予宿主机终端或文件读写能力', 'No cloud sandbox attached; zero host shell or file permissions') + '</div></div>' +
        '</div>' +
        '<p style="margin:0;font-size:13px;color:var(--text-secondary);line-height:1.55">' + t('该模式下 Bot 仍可正常进行对话、调用模型路由、使用内置知识与 MCP 连接器工具（如 GitHub、Notion、飞书、SQLite MCP 等）。适合只需纯问答或 SaaS 办公自动化的低权限部署。', 'In this mode, Bots keep full chat, model routing & MCP connector capabilities (GitHub, Notion, Feishu, etc.) with minimal attack surface.') + '</p>' +
        '<div><button type="button" class="btn btn-secondary btn-sm" id="execGoConnectorsBtn">' + t('前往 MCP 连接器', 'Open MCP Connectors') + '</button></div>' +
        '</div>';
    }

    var cuaRows = (state.computers || []).map(function (c) {
      var dispCount = Array.isArray(c.displays) ? c.displays.length : 0;
      return (
        '<tr>' +
        '<td data-private><strong>' + esc(c.label || c.id) + '</strong><div class="mono" style="font-size:11px;color:var(--text-muted)">' + esc(c.id) + '</div></td>' +
        '<td><span class="badge">' + esc(c.platform || '-') + '</span></td>' +
        '<td>' + (c.connected ? '<span class="badge badge-success">' + t('在线', 'Online') + '</span>' : '<span class="badge">' + t('离线', 'Offline') + '</span>') + '</td>' +
        '<td>' + switchHtml('', Boolean(c.cuaEnabled), 'data-toggle-comp-cua="' + esc(c.id) + '"') + '</td>' +
        '<td>' + dispCount + ' ' + t('块屏幕', 'display(s)') + '</td>' +
        '<td><div class="row" style="gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-xs" data-rename-comp="' + esc(c.id) + '">' + t('重命名', 'Rename') + '</button>' +
        '<button type="button" class="btn btn-danger btn-xs" data-del-comp="' + esc(c.id) + '">' + t('移除', 'Remove') + '</button>' +
        '</div></td>' +
        '</tr>'
      );
    }).join('');

    var vncRows = (state.vncViewers || []).map(function (v) {
      var agentId = v.agentId || 'main';
      var slot = v.slot === 'fork' ? 'fork' : 'desktop';
      return (
        '<tr>' +
        '<td class="mono">' + esc(agentId) + '</td>' +
        '<td><span class="badge badge-info">' + esc(slot) + '</span></td>' +
        '<td data-private class="mono">' + esc(v.userId || '-') + '</td>' +
        '<td data-private class="mono">' + esc(v.remoteAddr || '-') + '</td>' +
        '<td>' + esc(fmtTime(v.connectedAtMs)) + '</td>' +
        '<td><button type="button" class="btn btn-secondary btn-xs" data-open-vnc-agent="' + esc(agentId) + '" data-open-vnc-slot="' + esc(slot) + '">' + t('打开 VNC 画面', 'Open VNC') + '</button></td>' +
        '</tr>'
      );
    }).join('');

    return (
      '<section data-page="execution">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('执行环境', 'Execution Environment') + '</h1><p class="page-sub">' + t('统一配置云电脑 Box 运行模式、宿主权限、健康自检与桌面 CUA 节点', 'Configure Box runtime mode, host permissions, health diagnostics & Desktop CUA nodes') + '</p></div>' +
      '<div class="row" style="gap:8px">' +
      '<button type="button" class="btn btn-secondary btn-sm" id="runBoxDoctorBtn">' + t('运行自检', 'Run Doctor') + '</button>' +
      '<button type="button" class="btn btn-sm" id="saveBoxConfigBtn">' + t('保存并生效', 'Save & Apply') + '</button>' +
      '</div>' +
      '</div>' +

      '<div class="mode-cards-grid" style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-bottom:16px">' + modeCardsHtml + '</div>' +

      '<div class="grid-2" style="margin-bottom:18px;align-items:stretch">' +
      configFormHtml +
      renderExecutionDoctorCard() +
      '</div>' +

      '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:12px">' +
      '<div><div style="font-size:15px;font-weight:600">' + t('桌面 CUA 节点与实时 VNC 会话', 'Desktop CUA Nodes & Live VNC Sessions') + '</div><div style="font-size:12.5px;color:var(--text-secondary)">' + t('管理已注册桌面操控节点并查看活跃屏幕流会话', 'Manage registered desktop CUA nodes and active screen viewer sessions') + '</div></div>' +
      '<button type="button" class="btn btn-secondary btn-xs" id="execOpenMainVncBtn">' + t('打开 VNC 画面', 'Open VNC') + '</button>' +
      '</div>' +
      '<div style="font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:8px">' + t('桌面 CUA 节点', 'Desktop CUA Nodes') + ' (' + (state.computers || []).length + ')</div>' +
      '<div class="table-wrap" style="margin-bottom:16px"><table><thead><tr><th>' + t('节点名称', 'Machine') + '</th><th>' + t('平台', 'Platform') + '</th><th>' + t('连接状态', 'Status') + '</th><th>CUA</th><th>' + t('显示器', 'Displays') + '</th><th></th></tr></thead><tbody>' + (cuaRows || '<tr><td colspan="6" style="color:var(--text-muted)">' + t('暂无已注册桌面 CUA 节点', 'No Desktop CUA nodes registered') + '</td></tr>') + '</tbody></table></div>' +
      '<div style="font-size:12px;font-weight:600;color:var(--text-secondary);margin-bottom:8px">' + t('活跃 VNC 会话', 'Active VNC Sessions') + ' (' + (state.vncViewers || []).length + ')</div>' +
      '<div class="table-wrap"><table><thead><tr><th>Bot</th><th>' + t('槽位', 'Slot') + '</th><th>' + t('用户', 'User') + '</th><th>' + t('来源 IP', 'Remote IP') + '</th><th>' + t('连接时间', 'Connected At') + '</th><th></th></tr></thead><tbody>' + (vncRows || '<tr><td colspan="6" style="color:var(--text-muted)">' + t('当前无活跃 VNC 会话', 'No active VNC viewer sessions') + '</td></tr>') + '</tbody></table></div>' +
      '</div>' +
      '</section>'
    );
  }

  function bindExecutionEvents() {
    var modeBtns = document.querySelectorAll('[data-select-box-mode]');
    for (var mi = 0; mi < modeBtns.length; mi++) {
      modeBtns[mi].onclick = function () {
        opsSyncBoxDraftFromDom();
        state.execBoxDraft = state.execBoxDraft || opsBuildBoxDraft(state.boxConfig, state.diagnostics);
        state.execBoxDraft.mode = this.getAttribute('data-select-box-mode');
        renderPartial();
      };
    }

    var liveIds = [
      'boxHostWorkspace', 'boxHostRoots', 'boxHostVncUrl',
      'boxRemoteExecUrl', 'boxRemoteWindowUrl', 'boxRemoteVncUrl',
      'boxRemoteDesktopVncUrl', 'boxRemoteToken'
    ];
    for (var li = 0; li < liveIds.length; li++) {
      var inp = document.getElementById(liveIds[li]);
      if (inp) inp.oninput = opsSyncBoxDraftFromDom;
    }

    var guiSw = document.getElementById('boxHostGuiEnabled');
    if (guiSw) guiSw.onchange = opsSyncBoxDraftFromDom;

    var fullFsSw = document.getElementById('boxHostFullFs');
    if (fullFsSw) fullFsSw.onchange = function () {
      opsSyncBoxDraftFromDom();
      renderPartial();
    };

    var goConn = document.getElementById('execGoConnectorsBtn');
    if (goConn) goConn.onclick = function () { navigate('connectors'); };

    async function runDoctorAction() {
      var btn = document.getElementById('runBoxDoctorBtn');
      if (btn) btn.disabled = true;
      try {
        var r = await api('/box/doctor', { method: 'POST', body: JSON.stringify({ agentId: 'main' }) });
        state.boxDoctor = r.doctor || r;
        var passed = state.boxDoctor && state.boxDoctor.ok !== false && !state.boxDoctor.error;
        toast(passed ? t('Box 自检通过', 'Box doctor passed') : t('Box 自检发现问题', 'Box doctor reported an issue'), passed ? 'success' : 'danger');
        renderPartial();
      } catch (e) {
        toast(e.message, 'danger');
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    var docBtn = document.getElementById('runBoxDoctorBtn');
    if (docBtn) docBtn.onclick = runDoctorAction;
    var docEmptyBtn = document.getElementById('doctorEmptyRunBtn');
    if (docEmptyBtn) docEmptyBtn.onclick = runDoctorAction;

    var saveBtn = document.getElementById('saveBoxConfigBtn');
    if (saveBtn) saveBtn.onclick = async function () {
      opsSyncBoxDraftFromDom();
      var draft = state.execBoxDraft || opsBuildBoxDraft(state.boxConfig, state.diagnostics);
      var rootsRaw = String(draft.hostAllowedRoots || '');
      var payload = {
        mode: draft.mode || 'host',
        hostWorkspaceDir: String(draft.hostWorkspaceDir || '').trim(),
        hostAllowedRoots: rootsRaw.split(':').map(function (s) { return s.trim(); }).filter(Boolean),
        hostFullFs: Boolean(draft.hostFullFs),
        hostGuiEnabled: Boolean(draft.hostGuiEnabled),
        hostVncUrl: String(draft.hostVncUrl || '').trim(),
        remoteExecUrl: String(draft.remoteExecUrl || '').trim(),
        remoteWindowUrl: String(draft.remoteWindowUrl || '').trim(),
        remoteVncUrl: String(draft.remoteVncUrl || '').trim(),
        remoteDesktopVncUrl: String(draft.remoteDesktopVncUrl || '').trim()
      };
      if (draft.remoteToken && String(draft.remoteToken).trim()) {
        payload.remoteToken = String(draft.remoteToken).trim();
      }
      saveBtn.disabled = true;
      try {
        state.boxConfig = await api('/box/config', { method: 'PUT', body: JSON.stringify(payload) });
        state.boxDoctor = null;
        state.execBoxDraft = opsBuildBoxDraft(state.boxConfig, state.diagnostics);
        toast(t('Box 运行模式已保存并生效', 'Box runtime mode saved & applied'), 'success');
        await loadExecution();
        renderPartial();
      } catch (e) {
        toast(e.message, 'danger');
      } finally {
        saveBtn.disabled = false;
      }
    };

    var compToggles = document.querySelectorAll('[data-toggle-comp-cua]');
    for (var ct = 0; ct < compToggles.length; ct++) {
      compToggles[ct].onchange = async function () {
        var cid = this.getAttribute('data-toggle-comp-cua');
        var checked = Boolean(this.checked);
        try {
          await api('/computers/' + encodeURIComponent(cid), { method: 'PATCH', body: JSON.stringify({ cuaEnabled: checked }) });
          toast(checked ? t('节点 CUA 已开启', 'Node CUA enabled') : t('节点 CUA 已暂停', 'Node CUA disabled'), 'success');
          await loadExecution();
          renderPartial();
        } catch (e) { toast(e.message, 'danger'); }
      };
    }

    var renBtns = document.querySelectorAll('[data-rename-comp]');
    for (var rn = 0; rn < renBtns.length; rn++) {
      renBtns[rn].onclick = function () {
        var cid = this.getAttribute('data-rename-comp');
        var comp = (state.computers || []).find(function (x) { return x.id === cid; });
        var body =
          '<form id="renameCompForm">' +
          '<div class="field-group"><label class="field-label">' + t('节点名称', 'Machine Label') + '</label><input class="input" id="rcLabel" value="' + esc((comp && comp.label) || cid) + '" required /></div>' +
          '<div class="row" style="justify-content:flex-end;margin-top:14px"><button type="submit" class="btn btn-sm">' + t('保存', 'Save') + '</button></div>' +
          '</form>';
        openModal(t('重命名桌面节点', 'Rename Desktop Node'), body, function (close) {
          document.getElementById('renameCompForm').onsubmit = async function (ev) {
            ev.preventDefault();
            try {
              await api('/computers/' + encodeURIComponent(cid), { method: 'PATCH', body: JSON.stringify({ label: document.getElementById('rcLabel').value.trim() }) });
              close();
              toast(t('节点已重命名', 'Machine renamed'), 'success');
              await loadExecution();
              renderPartial();
            } catch (e) { toast(e.message, 'danger'); }
          };
        });
      };
    }

    var delComps = document.querySelectorAll('[data-del-comp]');
    for (var dc = 0; dc < delComps.length; dc++) {
      delComps[dc].onclick = function () {
        var cid = this.getAttribute('data-del-comp');
        var comp = (state.computers || []).find(function (x) { return x.id === cid; });
        var label = (comp && comp.label) || cid;
        confirmModal(
          t('移除桌面节点', 'Remove Desktop Node'),
          t('确认移除桌面 CUA 节点「', 'Remove Desktop CUA node "') + esc(label) + t('」？移除后需重新配对接入。', '"? It must re-pair to reconnect.'),
          async function () {
            try {
              await api('/computers/' + encodeURIComponent(cid), { method: 'DELETE' });
              toast(t('桌面节点已移除', 'Desktop node removed'), 'success');
              await loadExecution();
              renderPartial();
            } catch (e) { toast(e.message, 'danger'); }
          },
          { danger: true, confirmLabel: t('确认移除', 'Remove') }
        );
      };
    }

    var mainVncBtn = document.getElementById('execOpenMainVncBtn');
    if (mainVncBtn) mainVncBtn.onclick = function () { opsOpenVncViewer('main', 'desktop'); };

    var vncBtns = document.querySelectorAll('[data-open-vnc-agent]');
    for (var vi = 0; vi < vncBtns.length; vi++) {
      vncBtns[vi].onclick = function () {
        opsOpenVncViewer(this.getAttribute('data-open-vnc-agent'), this.getAttribute('data-open-vnc-slot'));
      };
    }
  }

  /* ========================== 2. DEVICES & SESSIONS PAGE ========================== */
  async function loadDevices() {
    opsEnsureState();
    var res = await Promise.all([
      api('/devices'),
      api('/users').catch(function () { return { users: [] }; }),
      api('/computers').catch(function () { return localApi('/computers').catch(function () { return { computers: [] }; }); })
    ]);
    state.devices = res[0].devices || [];
    state.users = res[1].users || [];
    state.computers = res[2].computers || [];
  }

  function renderDevicesPage() {
    opsEnsureState();
    var hostOrigin = (state.sessionMeta && state.sessionMeta.publicUrl) || window.location.origin;
    var deepLink = 'rokbot-local://connect?url=' + encodeURIComponent(hostOrigin);
    var userById = {};
    (state.users || []).forEach(function (u) { userById[u.id] = u; });

    var devRows = (state.devices || []).map(function (d) {
      var active = !d.revokedAtMs;
      var owner = userById[d.userId];
      var ownerLabel = d.ownerUsername || d.username || (owner && owner.username) || d.userId || '-';
      var ownerDisplay = d.ownerDisplayName || d.displayName || (owner && owner.displayName) || '';
      return (
        '<tr>' +
        '<td data-private><strong>' + esc(d.deviceName) + '</strong></td>' +
        '<td data-private><span class="mono">@' + esc(ownerLabel) + '</span>' + (ownerDisplay && ownerDisplay !== ownerLabel ? ' <span style="font-size:11.5px;color:var(--text-muted)">(' + esc(ownerDisplay) + ')</span>' : '') + '</td>' +
        '<td><span class="badge">' + esc(d.platform) + '</span></td>' +
        '<td>' + esc(d.clientKind) + '</td>' +
        '<td>' + esc(fmtTime(d.lastSeenAtMs)) + '</td>' +
        '<td>' + (active ? '<span class="badge badge-success">' + t('活跃', 'Active') + '</span>' : '<span class="badge badge-danger">' + t('已吊销', 'Revoked') + '</span>') + '</td>' +
        '<td>' + (active ? '<button type="button" class="btn btn-danger btn-xs" data-revoke-dev="' + esc(d.id) + '">' + t('撤销', 'Revoke') + '</button>' : '') + '</td>' +
        '</tr>'
      );
    }).join('');

    var pushFb = state.pushTestFeedback;
    var pushFbHtml = '';
    if (pushFb) {
      var fbClass = pushFb.ok ? 'badge-success' : 'badge-danger';
      pushFbHtml = '<div id="pushTestFeedback" style="margin-top:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
        '<span class="badge ' + fbClass + '">' + esc(pushFb.label) + '</span>' +
        '<span style="font-size:12.5px;color:var(--text-secondary)">' + esc(pushFb.detail) + '</span>' +
        '</div>';
    }

    return (
      '<section data-page="devices">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('设备与会话', 'Devices & Sessions') + '</h1><p class="page-sub">' + t('查看客户端连接地址、扫码配对，并管理所有已登录设备会话与推送通道测试', 'Share client host address & QR code, manage logged-in devices & test push delivery') + '</p></div>' +
      '<button type="button" class="btn btn-secondary btn-sm" id="devGoExecBtn">' + t('桌面 CUA 节点', 'Desktop CUA Nodes') + '</button>' +
      '</div>' +

      '<div class="card" style="margin-bottom:16px">' +
      '<div class="grid-2" style="align-items:center;gap:20px">' +
      '<div>' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">' +
      '<h2 style="margin:0;font-size:16px">' + t('客户端连接地址', 'Client Host Address') + '</h2>' +
      '<button type="button" class="btn btn-secondary btn-xs" id="devGoUsersBtn">' + t('成员', 'Users') + '</button>' +
      '</div>' +
      '<p style="margin:0 0 14px;font-size:13px;color:var(--text-secondary)">' + t('客户端请使用管理员或成员账号密码登录', 'Clients should sign in with an admin or member username and password.') + '</p>' +
      '<div class="field-group">' +
      '<label class="field-label">' + t('Host 服务地址', 'Host URL') + '</label>' +
      '<div class="row" style="gap:8px;flex-wrap:nowrap">' +
      '<input class="input mono" style="flex:1;font-size:12.5px" readonly value="' + esc(hostOrigin) + '" id="clientHostUrlInput" />' +
      '<button type="button" class="btn btn-secondary btn-xs" id="copyHostUrlBtn">' + t('复制', 'Copy') + '</button>' +
      '</div>' +
      '</div>' +
      '<div class="field-group" style="margin-bottom:10px">' +
      '<label class="field-label">' + t('客户端唤起链接', 'Client Deep Link') + '</label>' +
      '<div class="row" style="gap:8px;flex-wrap:nowrap">' +
      '<input class="input mono" style="flex:1;font-size:12.5px" readonly value="' + esc(deepLink) + '" id="clientDeepLinkInput" />' +
      '<button type="button" class="btn btn-secondary btn-xs" id="copyDeepLinkBtn">' + t('复制', 'Copy') + '</button>' +
      '</div>' +
      '</div>' +
      '<div style="font-size:12px;color:var(--text-muted);line-height:1.45">' + t('支持局域网 / Tailscale / Tailcat 或反向代理公网地址；请确保手机或桌面端可访问该 Host。', 'Supports LAN / Tailscale / Tailcat or reverse-proxied public origins reachable by client devices.') + '</div>' +
      '</div>' +
      '<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px">' +
      '<div class="qr-box">' + opsRenderQrSafe(deepLink, hostOrigin, 148) + '</div>' +
      '<span style="font-size:12px;color:var(--text-secondary)">' + t('扫码一键填入 Host 地址', 'Scan to fill Host URL') + '</span>' +
      '</div>' +
      '</div>' +
      '</div>' +

      '<div class="section-head"><span class="section-title">' + t('已登录设备与会话', 'Logged-in Devices & Sessions') + '</span></div>' +
      '<div class="card-flush table-wrap" style="margin-bottom:18px"><table><thead><tr><th>' + t('设备名', 'Device') + '</th><th>' + t('所属用户', 'Owner') + '</th><th>' + t('平台', 'Platform') + '</th><th>' + t('客户端', 'Client') + '</th><th>' + t('最近活跃', 'Last Seen') + '</th><th>' + t('状态', 'Status') + '</th><th></th></tr></thead><tbody>' + (devRows || '<tr><td colspan="7" style="color:var(--text-muted)">' + t('暂无已登录设备', 'No logged-in devices') + '</td></tr>') + '</tbody></table></div>' +

      '<div class="card" id="pushTestCard">' +
      '<div class="row" style="justify-content:space-between;align-items:center">' +
      '<div><div style="font-size:15px;font-weight:600">' + t('通知与推送测试', 'Notifications & Push Test') + '</div><div style="font-size:12.5px;color:var(--text-secondary);margin-top:2px">' + t('向当前管理员已绑定设备发送一条测试推送，验证 SSE / APNs / FCM 投递链路。', 'Send a test push notification to verify SSE / APNs / FCM delivery across devices.') + '</div></div>' +
      '<button type="button" class="btn btn-secondary btn-sm" id="testPushBtn">' + t('发送测试推送', 'Send Test Push') + '</button>' +
      '</div>' +
      pushFbHtml +
      '</div>' +
      '</section>'
    );
  }

  function bindDevicesEvents() {
    var cpHost = document.getElementById('copyHostUrlBtn');
    if (cpHost) cpHost.onclick = function () {
      var inp = document.getElementById('clientHostUrlInput');
      if (inp) copyText(inp.value);
    };

    var cpLink = document.getElementById('copyDeepLinkBtn');
    if (cpLink) cpLink.onclick = function () {
      var inp = document.getElementById('clientDeepLinkInput');
      if (inp) copyText(inp.value);
    };

    var goUsers = document.getElementById('devGoUsersBtn');
    if (goUsers) goUsers.onclick = function () { navigate('users'); };

    var goExec = document.getElementById('devGoExecBtn');
    if (goExec) goExec.onclick = function () { navigate('execution'); };

    var revDevs = document.querySelectorAll('[data-revoke-dev]');
    for (var j = 0; j < revDevs.length; j++) {
      revDevs[j].onclick = function () {
        var did = this.getAttribute('data-revoke-dev');
        var dev = (state.devices || []).find(function (x) { return x.id === did; });
        confirmModal(
          t('撤销设备会话', 'Revoke Device Session'),
          t('确认吊销设备「', 'Revoke active session for "') + esc((dev && dev.deviceName) || did) + t('」？该设备将立即退出登录。', '"? The device will be signed out immediately.'),
          async function () {
            try {
              await api('/devices/' + encodeURIComponent(did) + '/revoke', { method: 'POST' });
              toast(t('会话已撤销', 'Session revoked'), 'success');
              await loadDevices();
              renderPartial();
            } catch (e) { toast(e.message, 'danger'); }
          },
          { danger: true, confirmLabel: t('确认撤销', 'Revoke') }
        );
      };
    }

    var testPushBtn = document.getElementById('testPushBtn');
    if (testPushBtn) testPushBtn.onclick = async function () {
      testPushBtn.disabled = true;
      try {
        var r = await api('/notifications/test', { method: 'POST', body: JSON.stringify({ bypassForeground: true }) });
        var count = 0;
        if (typeof r.deliveredCount === 'number') count = r.deliveredCount;
        else if (typeof r.sent === 'number') count = r.sent;
        else if (typeof r.count === 'number') count = r.count;
        else if (Array.isArray(r.pushResults)) count = r.pushResults.filter(function (x) { return x && x.ok !== false; }).length;
        else if (r.delivered) count = 1;
        state.pushTestFeedback = {
          ok: true,
          label: t('推送测试已发送', 'Test Push Sent'),
          detail: t('投递设备/通道数: ', 'Delivered count: ') + count + (r.provider ? (' · provider: ' + r.provider) : '')
        };
        toast(t('测试推送已发送（投递 ', 'Test push sent (delivered: ') + count + ')', 'success');
      } catch (e) {
        state.pushTestFeedback = {
          ok: false,
          label: t('发送失败', 'Failed'),
          detail: e.message || String(e)
        };
        toast(e.message, 'danger');
      } finally {
        testPushBtn.disabled = false;
        renderPartial();
      }
    };
  }

  /* ========================== 3. UPDATES PAGE ========================== */
  async function loadUpdates() {
    opsEnsureState();
    try {
      state.updatesData = await api('/updates/config');
    } catch (e) {
      state.updatesData = { unavailable: true, error: e.message || 'updates service unavailable' };
    }
  }

  function renderUpdatesPage() {
    opsEnsureState();
    var data = state.updatesData || {};
    if (data.unavailable) {
      return (
        '<section data-page="updates">' +
        '<div class="page-header"><div><h1 class="page-title">' + t('版本与更新', 'Updates & Releases') + '</h1><p class="page-sub">' + t('管理 Host 更新源、自动同步与各平台客户端更新推送', 'Manage update feeds, auto-sync & client update notifications') + '</p></div></div>' +
        '<div class="card"><div class="row" style="gap:10px">' + opsSvgIcon('warn', 'var(--warning)', 18) + '<div><div style="font-weight:600">' + t('更新服务当前不可用', 'Updates service unavailable') + '</div><div style="font-size:12.5px;color:var(--text-secondary)">' + esc(data.error || '') + '</div></div></div></div>' +
        '</section>'
      );
    }

    var cfg = data.config || {};
    var st = data.status || {};
    var plats = st.platforms || {};
    var desktopMac = plats.mac || {};
    var desktopWin = plats.win || {};
    var desktopVer = desktopMac.versionName || desktopWin.versionName || '-';
    var desktopSub = 'macOS: ' + (desktopMac.versionName || '-') + ' · Windows: ' + (desktopWin.versionName || '-');
    var desktopErr = desktopMac.lastError || desktopWin.lastError || '';
    var desktopTime = desktopMac.fetchedAt || desktopWin.fetchedAt || desktopMac.publishedAt || '';

    var android = plats.android || {};
    var web = plats.web || {};

    var platformRows = [
      {
        key: 'desktop',
        name: t('桌面端 (macOS / Windows)', 'Desktop (macOS / Windows)'),
        version: desktopVer,
        meta: desktopSub + (desktopTime ? (' · ' + desktopTime.slice(0, 19).replace('T', ' ')) : ''),
        err: desktopErr,
        pushed: desktopMac.lastPushedVersion || desktopWin.lastPushedVersion || ''
      },
      {
        key: 'android',
        name: t('Android 客户端', 'Android Client'),
        version: android.versionName || '-',
        meta: (android.versionCode ? ('code ' + android.versionCode) : t('暂无清单', 'No manifest yet')) +
          (android.size ? (' · ' + opsFmtBytes(android.size)) : '') +
          (android.deltaCount ? (' · ' + android.deltaCount + ' delta') : '') +
          (android.fetchedAt ? (' · ' + android.fetchedAt.slice(0, 19).replace('T', ' ')) : ''),
        err: android.lastError || '',
        pushed: android.lastPushedVersion || ''
      },
      {
        key: 'web',
        name: t('Web 工作区 (/web/)', 'Web Workspace (/web/)'),
        version: web.versionName || '-',
        meta: (web.publishedAt ? (t('发布: ', 'Published: ') + web.publishedAt.slice(0, 19).replace('T', ' ')) : '') +
          (web.fetchedAt ? ((web.publishedAt ? ' · ' : '') + t('检查: ', 'Checked: ') + web.fetchedAt.slice(0, 19).replace('T', ' ')) : t('等待首次同步', 'Pending first sync')),
        err: web.lastError || '',
        pushed: web.lastPushedVersion || ''
      }
    ];

    var rowsHtml = platformRows.map(function (p) {
      var statusBadge = p.err
        ? '<span class="badge badge-danger">' + t('同步失败', 'Error') + '</span>'
        : (p.version !== '-' ? '<span class="badge badge-success">' + t('已同步', 'Synced') + '</span>' : '<span class="badge">' + t('未知', 'Pending') + '</span>');
      return (
        '<div class="list-row">' +
        '<div style="min-width:0;flex:1">' +
        '<div class="row" style="gap:8px;align-items:center">' +
        '<strong style="font-size:14px">' + esc(p.name) + '</strong>' +
        statusBadge +
        (p.pushed ? '<span class="badge badge-info">' + t('已推送 ', 'Pushed ') + esc(p.pushed) + '</span>' : '') +
        '</div>' +
        '<div style="font-size:12px;color:var(--text-secondary);margin-top:3px">' + esc(p.err || p.meta) + '</div>' +
        '</div>' +
        '<div class="mono" style="font-size:15px;font-weight:700;flex-shrink:0">' + esc(p.version) + '</div>' +
        '</div>'
      );
    }).join('');

    return (
      '<section data-page="updates">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('版本与更新', 'Updates & Releases') + '</h1><p class="page-sub">' + t('管理更新源地址、自动同步策略、各平台版本清单与客户端更新推送', 'Configure update feeds, auto-sync policy, platform versions & push broadcasts') + '</p></div>' +
      '<div class="row" style="gap:8px">' +
      '<button type="button" class="btn btn-secondary btn-sm" id="syncUpdatesBtn">' + t('立即同步', 'Sync Now') + '</button>' +
      '<button type="button" class="btn btn-sm" id="saveUpdatesConfigBtn">' + t('保存配置', 'Save Config') + '</button>' +
      '</div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:16px">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:14px">' +
      '<div><div style="font-size:15px;font-weight:600">' + t('更新源与同步策略', 'Feed Source & Sync Policy') + '</div><div style="font-size:12.5px;color:var(--text-secondary)">' + t('上次同步：', 'Last synced: ') + esc(st.lastSyncedAt ? st.lastSyncedAt.slice(0, 19).replace('T', ' ') : '-') + '</div></div>' +
      '<div class="row" style="gap:8px">' +
      '<span style="font-size:12.5px;font-weight:600">' + t('启用自动同步', 'Auto-sync') + '</span>' +
      switchHtml('updAutoCheck', cfg.autoCheckEnabled !== false) +
      '</div>' +
      '</div>' +
      '<div class="grid-3">' +
      '<div class="field-group" style="grid-column:span 2"><label class="field-label">' + t('更新源 URL (Upstream Feed Base URL)', 'Update Feed URL') + '</label><input class="input mono" id="updUpstreamUrl" value="' + esc(cfg.upstreamBaseUrl || '') + '" placeholder="https://updates.rokbot.cosfoc.com" /></div>' +
      '<div class="field-group"><label class="field-label">' + t('发布通道 (Track)', 'Release Track') + '</label><select class="select" id="updTrack">' +
      '<option value="stable"' + ((cfg.track || 'stable') === 'stable' ? ' selected' : '') + '>stable</option>' +
      '<option value="beta"' + (cfg.track === 'beta' ? ' selected' : '') + '>beta</option>' +
      '</select></div>' +
      '</div>' +
      '<div class="row" style="justify-content:space-between;margin-top:4px">' +
      '<div class="row" style="gap:18px;flex-wrap:wrap">' +
      '<div class="row" style="gap:8px">' + switchHtml('updEnabled', cfg.enabled !== false) + '<span style="font-size:12.5px">' + t('启用更新服务', 'Updates enabled') + '</span></div>' +
      '<div class="row" style="gap:8px">' + switchHtml('updAutoPush', Boolean(cfg.autoPushEnabled)) + '<span style="font-size:12.5px">' + t('发现新版本自动推送', 'Auto-push notifications') + '</span></div>' +
      '<div class="row" style="gap:8px">' + switchHtml('updAllowProxy', cfg.allowProxyDownload !== false) + '<span style="font-size:12.5px">' + t('允许 Host 代理下载', 'Allow proxy download') + '</span></div>' +
      '</div>' +
      '<div class="row" style="gap:8px">' +
      '<span style="font-size:12px;color:var(--text-secondary)">' + t('检查间隔(分钟)', 'Interval (min)') + '</span>' +
      '<input class="input" id="updIntervalMin" type="number" min="5" max="1440" style="width:84px;padding:6px 10px" value="' + esc(String(cfg.autoCheckIntervalMinutes || 30)) + '" />' +
      '</div>' +
      '</div>' +
      '</div>' +

      '<div class="section-head"><span class="section-title">' + t('平台版本清单', 'Platform Versions') + '</span></div>' +
      '<div class="card-flush" style="margin-bottom:16px">' + rowsHtml + '</div>' +

      '<div class="card">' +
      '<div class="row" style="justify-content:space-between;align-items:center">' +
      '<div><div style="font-size:15px;font-weight:600">' + t('广播更新通知', 'Broadcast Update Notification') + '</div><div style="font-size:12.5px;color:var(--text-secondary)">' + t('向已登录的对应平台客户端发送版本升级提示。', 'Notify connected clients that a new version is available.') + '</div></div>' +
      '<div class="row" style="gap:8px">' +
      '<select class="select" id="updNotifyPlatform" style="width:140px">' +
      '<option value="all">' + t('全部平台 (all)', 'All platforms') + '</option>' +
      '<option value="mac">macOS</option>' +
      '<option value="win">Windows</option>' +
      '<option value="android">Android</option>' +
      '<option value="web">Web</option>' +
      '</select>' +
      '<button type="button" class="btn btn-secondary btn-sm" id="notifyUpdatesBtn">' + t('推送更新通知', 'Push Update Notification') + '</button>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '</section>'
    );
  }

  function bindUpdatesEvents() {
    var saveBtn = document.getElementById('saveUpdatesConfigBtn');
    if (saveBtn) saveBtn.onclick = async function () {
      var payload = {
        enabled: Boolean(document.getElementById('updEnabled') && document.getElementById('updEnabled').checked),
        autoCheckEnabled: Boolean(document.getElementById('updAutoCheck') && document.getElementById('updAutoCheck').checked),
        autoPushEnabled: Boolean(document.getElementById('updAutoPush') && document.getElementById('updAutoPush').checked),
        allowProxyDownload: Boolean(document.getElementById('updAllowProxy') && document.getElementById('updAllowProxy').checked),
        upstreamBaseUrl: (document.getElementById('updUpstreamUrl') && document.getElementById('updUpstreamUrl').value.trim()) || '',
        track: (document.getElementById('updTrack') && document.getElementById('updTrack').value) || 'stable',
        autoCheckIntervalMinutes: Number((document.getElementById('updIntervalMin') && document.getElementById('updIntervalMin').value) || 30)
      };
      saveBtn.disabled = true;
      try {
        state.updatesData = await api('/updates/config', { method: 'PUT', body: JSON.stringify(payload) });
        toast(t('更新配置已保存', 'Updates config saved'), 'success');
        renderPartial();
      } catch (e) {
        toast(e.message, 'danger');
      } finally {
        saveBtn.disabled = false;
      }
    };

    var syncBtn = document.getElementById('syncUpdatesBtn');
    if (syncBtn) syncBtn.onclick = async function () {
      syncBtn.disabled = true;
      try {
        var r = await api('/updates/sync', { method: 'POST', body: JSON.stringify({ notify: false }) });
        toast(t('版本清单同步完成', 'Update manifests synced') + (r && r.status && r.status.lastSyncedAt ? '' : ''), 'success');
        await loadUpdates();
        renderPartial();
      } catch (e) {
        toast(e.message, 'danger');
      } finally {
        syncBtn.disabled = false;
      }
    };

    var notifyBtn = document.getElementById('notifyUpdatesBtn');
    if (notifyBtn) notifyBtn.onclick = function () {
      var platEl = document.getElementById('updNotifyPlatform');
      var platform = (platEl && platEl.value) || 'all';
      confirmModal(
        t('推送更新通知', 'Push Update Notification'),
        t('确认向「', 'Send update notification to platform "') + esc(platform) + t('」所有在线客户端广播升级提示？', '"?'),
        async function () {
          try {
            var r = await api('/updates/notify', { method: 'POST', body: JSON.stringify({ platform: platform, force: true }) });
            toast(t('更新通知已广播', 'Update notification broadcasted') + (typeof r.notifiedCount === 'number' ? (' (' + r.notifiedCount + ')') : ''), 'success');
            await loadUpdates();
            renderPartial();
          } catch (e) { toast(e.message, 'danger'); }
        },
        { danger: false, confirmLabel: t('确认推送', 'Push Now') }
      );
    };
  }

  /* ========================== 4. USERS, INVITES & PROFILE PAGE ========================== */
  async function loadUsers() {
    opsEnsureState();
    var res = await Promise.all([
      api('/users'),
      api('/invites').catch(function () { return { invites: [] }; })
    ]);
    state.users = res[0].users || [];
    state.invites = res[1].invites || [];
  }

  function renderUsersPage() {
    opsEnsureState();
    var me = state.user || {};
    var meId = me.id;
    var rows = (state.users || []).map(function (u) {
      var roleBadge = u.role === 'admin'
        ? '<span class="badge badge-info">admin</span>'
        : '<span class="badge">member</span>';
      return (
        '<tr>' +
        '<td data-private><strong>' + esc(u.username) + '</strong></td>' +
        '<td>' + esc(u.displayName || u.username) + '</td>' +
        '<td>' + roleBadge + '</td>' +
        '<td>' + esc(fmtTime(u.createdAtMs)) + '</td>' +
        '<td><div class="row" style="gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-xs" data-edit-user="' + esc(u.id) + '">' + t('编辑', 'Edit') + '</button>' +
        '<button type="button" class="btn btn-secondary btn-xs" data-reset-pw="' + esc(u.id) + '">' + t('改密', 'Reset') + '</button>' +
        (u.id !== meId ? '<button type="button" class="btn btn-danger btn-xs" data-del-user="' + esc(u.id) + '">' + t('删除', 'Delete') + '</button>' : '') +
        '</div></td>' +
        '</tr>'
      );
    }).join('');

    var nowMs = Date.now();
    var inviteRows = (state.invites || []).map(function (inv) {
      var revoked = Boolean(inv.revokedAtMs);
      var expired = !revoked && inv.expiresAtMs && inv.expiresAtMs < nowMs;
      var exhausted = !revoked && !expired && inv.maxUses && Number(inv.uses || 0) >= Number(inv.maxUses);
      var stBadge = revoked
        ? '<span class="badge badge-danger">' + t('已撤销', 'Revoked') + '</span>'
        : (expired
          ? '<span class="badge badge-warning">' + t('已过期', 'Expired') + '</span>'
          : (exhausted
            ? '<span class="badge">' + t('已用完', 'Used') + '</span>'
            : '<span class="badge badge-success">' + t('有效', 'Active') + '</span>'));
      var active = !revoked && !expired && !exhausted;
      return (
        '<tr>' +
        '<td><strong>' + esc(inv.label || t('账号邀请', 'Account Invite')) + '</strong></td>' +
        '<td><span class="badge ' + (inv.role === 'admin' ? 'badge-info' : '') + '">' + esc(inv.role || 'member') + '</span></td>' +
        '<td class="mono">' + esc(String(inv.uses || 0)) + ' / ' + esc(String(inv.maxUses || 1)) + '</td>' +
        '<td>' + esc(fmtTime(inv.expiresAtMs)) + '</td>' +
        '<td>' + stBadge + '</td>' +
        '<td><div class="row" style="gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-xs" data-copy-invite="' + esc(inv.token || '') + '">' + t('复制链接', 'Copy Link') + '</button>' +
        (active ? '<button type="button" class="btn btn-danger btn-xs" data-revoke-invite="' + esc(inv.id) + '">' + t('撤销', 'Revoke') + '</button>' : '') +
        '</div></td>' +
        '</tr>'
      );
    }).join('');

    return (
      '<section data-page="users">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('成员与权限', 'Users & Roles') + '</h1><p class="page-sub">' + t('创建主机管理员或普通成员账号、管理邀请链接与当前管理员个人资料', 'Manage accounts, invite links & your personal profile') + '</p></div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:16px">' +
      '<div style="font-weight:600;margin-bottom:10px">' + t('创建新成员', 'Create User') + '</div>' +
      '<form id="newUserForm" class="row">' +
      '<input class="input" id="newUserUsername" style="width:150px" placeholder="' + t('用户名', 'Username') + '" required />' +
      '<input class="input" id="newUserDisplay" style="width:160px" placeholder="' + t('显示名称', 'Display name') + '" />' +
      '<input class="input" id="newUserPassword" type="password" style="width:180px" placeholder="' + t('初始密码', 'Password') + '" required />' +
      '<select class="select" id="newUserRole" style="width:120px"><option value="member">member</option><option value="admin">admin</option></select>' +
      '<button type="submit" class="btn btn-sm">' + t('创建', 'Create') + '</button>' +
      '</form>' +
      '</div>' +

      '<div class="card-flush table-wrap" style="margin-bottom:18px"><table><thead><tr><th>' + t('用户名', 'Username') + '</th><th>' + t('显示名称', 'Display Name') + '</th><th>' + t('角色', 'Role') + '</th><th>' + t('创建时间', 'Created') + '</th><th></th></tr></thead><tbody>' + (rows || '') + '</tbody></table></div>' +

      '<div class="card" style="margin-bottom:18px" id="invitesCard">' +
      '<div style="font-size:15px;font-weight:600;margin-bottom:4px">' + t('邀请链接管理', 'Invite Links') + '</div>' +
      '<div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:12px">' + t('生成带有效期与使用次数上限的注册邀请链接，成员打开后即可自行设定密码加入。', 'Create time-limited invite links with max-use caps for self-service onboarding.') + '</div>' +
      '<form id="newInviteForm" class="row" style="margin-bottom:14px">' +
      '<input class="input" id="invLabel" style="flex:1;min-width:160px" placeholder="' + t('备注名称（例如：设计团队）', 'Label (e.g. Design Team)') + '" />' +
      '<select class="select" id="invRole" style="width:116px"><option value="member">member</option><option value="admin">admin</option></select>' +
      '<input class="input" id="invTtlHours" type="number" min="1" max="720" value="72" style="width:110px" title="' + t('有效小时数', 'TTL Hours') + '" placeholder="72h" />' +
      '<input class="input" id="invMaxUses" type="number" min="1" max="100" value="1" style="width:100px" title="' + t('最大使用次数', 'Max Uses') + '" placeholder="1" />' +
      '<button type="submit" class="btn btn-sm">+ ' + t('生成邀请链接', 'Create Invite') + '</button>' +
      '</form>' +
      '<div class="table-wrap"><table><thead><tr><th>' + t('备注', 'Label') + '</th><th>' + t('角色', 'Role') + '</th><th>' + t('使用次数', 'Uses') + '</th><th>' + t('过期时间', 'Expires') + '</th><th>' + t('状态', 'Status') + '</th><th></th></tr></thead><tbody>' + (inviteRows || '<tr><td colspan="6" style="color:var(--text-muted)">' + t('暂无邀请链接', 'No invite links yet') + '</td></tr>') + '</tbody></table></div>' +
      '</div>' +

      '<div class="card" id="profileCard">' +
      '<div style="font-size:15px;font-weight:600;margin-bottom:4px">' + t('个人资料与密码修改', 'Profile & Password') + '</div>' +
      '<div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:12px">' + t('更新当前登录管理员的显示名称或登录密码。', 'Update your display name and/or account password.') + '</div>' +
      '<form id="profileForm">' +
      '<div class="grid-2">' +
      '<div class="field-group"><label class="field-label">' + t('显示名称', 'Display Name') + '</label><input class="input" id="profDisplayName" value="' + esc(me.displayName || me.username || '') + '" /></div>' +
      '<div class="field-group"><label class="field-label">' + t('当前密码（修改密码时填写）', 'Current Password (when changing)') + '</label><input class="input" id="profCurrentPw" type="password" autocomplete="current-password" /></div>' +
      '<div class="field-group"><label class="field-label">' + t('新密码（留空不改）', 'New Password (optional)') + '</label><input class="input" id="profNewPw" type="password" autocomplete="new-password" minlength="4" maxlength="128" /></div>' +
      '<div class="field-group"><label class="field-label">' + t('确认新密码', 'Confirm New Password') + '</label><input class="input" id="profConfirmPw" type="password" autocomplete="new-password" minlength="4" maxlength="128" /></div>' +
      '</div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:6px"><button type="submit" class="btn btn-sm" id="saveProfileBtn">' + t('保存资料', 'Save Profile') + '</button></div>' +
      '</form>' +
      '</div>' +
      '</section>'
    );
  }

  function bindUsersEvents() {
    var form = document.getElementById('newUserForm');
    if (form) form.onsubmit = async function (e) {
      e.preventDefault();
      try {
        await api('/users', {
          method: 'POST',
          body: JSON.stringify({
            username: document.getElementById('newUserUsername').value.trim(),
            displayName: document.getElementById('newUserDisplay').value.trim() || undefined,
            password: document.getElementById('newUserPassword').value,
            role: document.getElementById('newUserRole').value
          })
        });
        toast(t('成员创建成功', 'User created'), 'success');
        await loadUsers();
        renderPartial();
      } catch (err) { toast(err.message, 'danger'); }
    };

    var editBtns = document.querySelectorAll('[data-edit-user]');
    for (var i = 0; i < editBtns.length; i++) {
      editBtns[i].onclick = function () {
        var uid = this.getAttribute('data-edit-user');
        var u = (state.users || []).find(function (x) { return x.id === uid; });
        if (!u) return;
        var body =
          '<form id="editUserForm">' +
          '<div class="field-group"><label class="field-label">' + t('显示名称', 'Display Name') + '</label><input class="input" id="euDisplay" value="' + esc(u.displayName || u.username) + '" /></div>' +
          '<div class="field-group"><label class="field-label">' + t('角色', 'Role') + '</label><select class="select" id="euRole"><option value="member"' + (u.role === 'member' ? ' selected' : '') + '>member</option><option value="admin"' + (u.role === 'admin' ? ' selected' : '') + '>admin</option></select></div>' +
          '<div class="field-group"><label class="field-label">' + t('重置密码（留空不改）', 'New Password (optional)') + '</label><input class="input" id="euPassword" type="password" /></div>' +
          '<div class="row" style="justify-content:flex-end;margin-top:14px"><button type="submit" class="btn btn-sm">' + t('保存修改', 'Save') + '</button></div>' +
          '</form>';
        openModal(t('编辑成员: ', 'Edit User: ') + u.username, body, function (close) {
          document.getElementById('editUserForm').onsubmit = async function (ev) {
            ev.preventDefault();
            var payload = { displayName: document.getElementById('euDisplay').value.trim(), role: document.getElementById('euRole').value };
            var pw = document.getElementById('euPassword').value;
            if (pw) payload.password = pw;
            try {
              await api('/users/' + encodeURIComponent(uid), { method: 'PATCH', body: JSON.stringify(payload) });
              close();
              toast(t('成员信息已更新', 'User updated'), 'success');
              await loadUsers();
              renderPartial();
            } catch (err) { toast(err.message, 'danger'); }
          };
        });
      };
    }

    var resetBtns = document.querySelectorAll('[data-reset-pw]');
    for (var rp = 0; rp < resetBtns.length; rp++) {
      resetBtns[rp].onclick = function () {
        var uid = this.getAttribute('data-reset-pw');
        var u = (state.users || []).find(function (x) { return x.id === uid; });
        if (!u) return;
        var body =
          '<form id="resetPwForm">' +
          '<div class="field-group"><label class="field-label">' + t('新密码 (4..128 字符)', 'New Password (4..128 chars)') + '</label><input class="input" id="rpNewPw" type="password" minlength="4" maxlength="128" required /></div>' +
          '<div class="field-group"><label class="row" style="gap:8px;font-size:13px">' + switchHtml('rpRevokeDevices', false) + '<span>' + t('同时撤销该用户所有活跃设备会话', 'Also revoke all active device sessions') + '</span></label></div>' +
          '<div class="row" style="justify-content:flex-end;margin-top:14px"><button type="submit" class="btn btn-sm">' + t('确认重置密码', 'Reset Password') + '</button></div>' +
          '</form>';
        openModal(t('重置密码: ', 'Reset Password: ') + u.username, body, function (close) {
          document.getElementById('resetPwForm').onsubmit = async function (ev) {
            ev.preventDefault();
            var password = document.getElementById('rpNewPw').value;
            var revokeDevices = Boolean(document.getElementById('rpRevokeDevices') && document.getElementById('rpRevokeDevices').checked);
            try {
              await api('/users/' + encodeURIComponent(uid) + '/password', {
                method: 'POST',
                body: JSON.stringify({ password: password, revokeDevices: revokeDevices })
              });
              close();
              toast(t('密码已重置', 'Password reset'), 'success');
            } catch (err) { toast(err.message, 'danger'); }
          };
        });
      };
    }

    var delBtns = document.querySelectorAll('[data-del-user]');
    for (var j = 0; j < delBtns.length; j++) {
      delBtns[j].onclick = function () {
        var uid = this.getAttribute('data-del-user');
        var u = (state.users || []).find(function (x) { return x.id === uid; });
        confirmModal(
          t('删除成员账号', 'Delete User'),
          t('确认永久删除成员「', 'Permanently delete user "') + esc((u && u.username) || uid) + t('」？此操作不可撤销。', '"? This action cannot be undone.'),
          async function () {
            try {
              await api('/users/' + encodeURIComponent(uid), { method: 'DELETE' });
              toast(t('成员已删除', 'User deleted'), 'success');
              await loadUsers();
              renderPartial();
            } catch (err) { toast(err.message, 'danger'); }
          },
          { danger: true, confirmLabel: t('确认删除', 'Delete') }
        );
      };
    }

    var invForm = document.getElementById('newInviteForm');
    if (invForm) invForm.onsubmit = async function (e) {
      e.preventDefault();
      var label = (document.getElementById('invLabel') && document.getElementById('invLabel').value.trim()) || '';
      var role = (document.getElementById('invRole') && document.getElementById('invRole').value) || 'member';
      var ttlHours = Number((document.getElementById('invTtlHours') && document.getElementById('invTtlHours').value) || 72);
      var maxUses = Number((document.getElementById('invMaxUses') && document.getElementById('invMaxUses').value) || 1);
      try {
        var r = await api('/invites', {
          method: 'POST',
          body: JSON.stringify({ label: label || undefined, role: role, ttlHours: ttlHours, maxUses: maxUses })
        });
        var hostBase = (state.sessionMeta && state.sessionMeta.publicUrl) || window.location.origin;
        var inviteUrl = r.inviteUrl || (hostBase.replace(/\\/+$/, '') + '/invite/' + (r.invite && r.invite.token ? r.invite.token : ''));
        var body =
          '<p style="margin:0 0 12px;font-size:13px;color:var(--text-secondary)">' + t('将下方链接发送给受邀成员，对方打开即可注册账号。', 'Share this link so the invitee can create an account.') + '</p>' +
          '<div class="row" style="gap:8px;flex-wrap:nowrap;margin-bottom:14px">' +
          '<input class="input mono" id="createdInviteUrlInp" readonly value="' + esc(inviteUrl) + '" style="flex:1;font-size:12.5px" />' +
          '<button type="button" class="btn btn-sm" id="copyCreatedInviteBtn">' + t('复制', 'Copy') + '</button>' +
          '</div>' +
          '<div style="display:flex;justify-content:center"><div class="qr-box">' + opsRenderQrSafe(inviteUrl, '', 140) + '</div></div>';
        openModal(t('邀请链接已生成', 'Invite Link Created'), body, function () {
          var cb = document.getElementById('copyCreatedInviteBtn');
          if (cb) cb.onclick = function () { copyText(inviteUrl); };
        });
        await loadUsers();
        renderPartial();
      } catch (err) { toast(err.message, 'danger'); }
    };

    var copyInvBtns = document.querySelectorAll('[data-copy-invite]');
    for (var ci = 0; ci < copyInvBtns.length; ci++) {
      copyInvBtns[ci].onclick = function () {
        var token = this.getAttribute('data-copy-invite') || '';
        if (!token) return toast(t('邀请令牌不可用', 'Invite token unavailable'), 'danger');
        var hostBase = (state.sessionMeta && state.sessionMeta.publicUrl) || window.location.origin;
        copyText(hostBase.replace(/\\/+$/, '') + '/invite/' + token);
      };
    }

    var revInvBtns = document.querySelectorAll('[data-revoke-invite]');
    for (var ri = 0; ri < revInvBtns.length; ri++) {
      revInvBtns[ri].onclick = function () {
        var iid = this.getAttribute('data-revoke-invite');
        confirmModal(
          t('撤销邀请链接', 'Revoke Invite Link'),
          t('确认撤销该邀请链接？撤销后未注册成员将无法再使用此链接。', 'Revoke this invite link? Unused invitees will no longer be able to sign up with it.'),
          async function () {
            try {
              await api('/invites/' + encodeURIComponent(iid), { method: 'DELETE' });
              toast(t('邀请链接已撤销', 'Invite link revoked'), 'success');
              await loadUsers();
              renderPartial();
            } catch (err) { toast(err.message, 'danger'); }
          },
          { danger: true, confirmLabel: t('确认撤销', 'Revoke') }
        );
      };
    }

    var profForm = document.getElementById('profileForm');
    if (profForm) profForm.onsubmit = async function (e) {
      e.preventDefault();
      var displayName = (document.getElementById('profDisplayName') && document.getElementById('profDisplayName').value.trim()) || '';
      var currentPassword = (document.getElementById('profCurrentPw') && document.getElementById('profCurrentPw').value) || '';
      var newPassword = (document.getElementById('profNewPw') && document.getElementById('profNewPw').value) || '';
      var confirmPw = (document.getElementById('profConfirmPw') && document.getElementById('profConfirmPw').value) || '';
      if (newPassword && newPassword !== confirmPw) {
        return toast(t('两次输入的新密码不一致', 'New passwords do not match'), 'danger');
      }
      var payload = {};
      if (displayName) payload.displayName = displayName;
      if (newPassword) {
        payload.newPassword = newPassword;
        payload.password = newPassword;
        if (currentPassword) payload.currentPassword = currentPassword;
      }
      if (Object.keys(payload).length === 0) {
        return toast(t('请填写要更新的内容', 'Nothing to update'), 'danger');
      }
      var saveBtn = document.getElementById('saveProfileBtn');
      if (saveBtn) saveBtn.disabled = true;
      try {
        var r = await api('/profile', { method: 'PATCH', body: JSON.stringify(payload) });
        if (state.user) {
          state.user.displayName = (r && r.user && r.user.displayName) || (r && r.displayName) || displayName || state.user.displayName;
        }
        toast(t('个人资料已更新', 'Profile updated'), 'success');
        var cpEl = document.getElementById('profCurrentPw');
        var npEl = document.getElementById('profNewPw');
        var cfEl = document.getElementById('profConfirmPw');
        if (cpEl) cpEl.value = '';
        if (npEl) npEl.value = '';
        if (cfEl) cfEl.value = '';
        await loadUsers();
        renderPartial();
      } catch (err) {
        toast(err.message, 'danger');
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    };
  }

  /* ========================== 5. AUTO-APPROVE & SECURITY AUDIT PAGE ========================== */
  var OPS_RULE_TEMPLATES = [
    {
      id: 'allow-readonly-git',
      action: 'allow',
      nameZh: '放行只读 git/ls',
      nameEn: 'Allow read-only git/ls',
      instZh: '允许执行只读命令，如 git status、git diff、git log、ls、cat、pwd',
      instEn: 'Allow read-only inspection commands such as git status, git diff, git log, ls, cat, pwd'
    },
    {
      id: 'block-rm-rf',
      action: 'block',
      nameZh: '拦截危险 rm -rf',
      nameEn: 'Block destructive rm -rf',
      instZh: '严格拦截递归强制删除命令（如 rm -rf /、rm -rf ~ 或删除关键系统目录）',
      instEn: 'Block destructive recursive deletions such as rm -rf /, rm -rf ~, or system directories'
    },
    {
      id: 'block-sudo',
      action: 'block',
      nameZh: '拦截 sudo 提权',
      nameEn: 'Block sudo escalation',
      instZh: '拦截所有 sudo、su、chmod 777 等提权与高危权限变更命令',
      instEn: 'Block privilege escalation commands including sudo, su, and chmod 777'
    },
    {
      id: 'allow-check-cmds',
      action: 'allow',
      nameZh: '放行只读构建检查',
      nameEn: 'Allow read-only checks',
      instZh: '允许运行只读类型检查与单元测试（如 tsc --noEmit、pnpm test）',
      instEn: 'Allow read-only typecheck and test commands such as tsc --noEmit and pnpm test'
    }
  ];

  async function loadAudit() {
    opsEnsureState();
    var secPromise = api('/security/audit?limit=120').catch(function () { return { entries: [] }; });
    try {
      var res = await api('/auto-approve');
      state.autoApprove = {
        enabled: Boolean(res.enabled),
        rules: res.rules || [],
        audit: res.audit || res.entries || []
      };
    } catch (e) {
      var ts = await api('/tenant-settings').catch(function () { return {}; });
      var ari = ts.autoReviewInstructions || { isEnabled: false, allowInstructions: [], blockInstructions: [] };
      var rules = [];
      (ari.allowInstructions || []).forEach(function (inst, idx) {
        rules.push({ id: 'allow-' + idx, name: 'Allow #' + (idx + 1), action: 'allow', instruction: inst, enabled: true });
      });
      (ari.blockInstructions || []).forEach(function (inst, idx) {
        rules.push({ id: 'block-' + idx, name: 'Block #' + (idx + 1), action: 'block', instruction: inst, enabled: true });
      });
      state.autoApprove = { enabled: Boolean(ari.isEnabled), rules: rules, audit: [] };
    }
    var secRes = await secPromise;
    state.securityAudit = (secRes && (secRes.entries || secRes.logs)) || [];
  }

  function renderAuditPage() {
    opsEnsureState();
    var subTab = state.auditSubTab || 'rules';
    var aa = state.autoApprove || { enabled: false, rules: [], audit: [] };
    var secList = state.securityAudit || [];

    var rulesHtml = '';
    if (subTab === 'rules') {
      var tplPills = OPS_RULE_TEMPLATES.map(function (tpl) {
        var cls = tpl.action === 'block' ? 'btn-danger' : 'btn-secondary';
        return '<button type="button" class="btn ' + cls + ' btn-xs" data-rule-template="' + tpl.id + '">+ ' + t(tpl.nameZh, tpl.nameEn) + '</button>';
      }).join('');

      var rulesRows = (aa.rules || []).map(function (r) {
        var actBadge = r.action === 'block' || r.action === 'deny'
          ? '<span class="badge badge-danger">BLOCK</span>'
          : '<span class="badge badge-success">ALLOW</span>';
        return (
          '<tr>' +
          '<td><strong>' + esc(r.name || r.id) + '</strong></td>' +
          '<td>' + actBadge + '</td>' +
          '<td style="max-width:340px">' + esc(r.instruction) + '</td>' +
          '<td>' + switchHtml('', r.enabled !== false, 'data-toggle-rule="' + esc(r.id) + '"') + '</td>' +
          '<td><button type="button" class="btn btn-danger btn-xs" data-del-rule="' + esc(r.id) + '">' + t('删除', 'Delete') + '</button></td>' +
          '</tr>'
        );
      }).join('');

      rulesHtml =
        '<div class="card" style="margin-bottom:16px">' +
        '<div style="font-weight:600;margin-bottom:8px">' + t('一键安全规则模板', 'Quick Safe Rule Templates') + '</div>' +
        '<div class="row" style="gap:8px;margin-bottom:14px">' + tplPills + '</div>' +
        '<div style="font-weight:600;margin-bottom:10px;padding-top:12px;border-top:1px solid var(--border-subtle)">' + t('新增自动审批规则', 'Add Auto-Approve Rule') + '</div>' +
        '<form id="newRuleForm" class="row">' +
        '<input class="input" id="ruleName" style="width:160px" placeholder="' + t('规则名称', 'Rule name') + '" required />' +
        '<select class="select" id="ruleAction" style="width:128px"><option value="allow">' + t('允许 (Allow)', 'Allow') + '</option><option value="block">' + t('拦截 (Block)', 'Block') + '</option></select>' +
        '<input class="input" id="ruleInstruction" style="flex:1;min-width:220px" placeholder="' + t('例如：允许只读 git status 与 ls 命令', 'e.g. Allow read-only git status & ls commands') + '" required />' +
        '<button type="submit" class="btn btn-sm">' + t('添加', 'Add') + '</button>' +
        '</form>' +
        '</div>' +
        '<div class="card-flush table-wrap"><table><thead><tr><th>' + t('名称', 'Name') + '</th><th>' + t('动作', 'Action') + '</th><th>' + t('规则说明 / 匹配指令', 'Instruction') + '</th><th>' + t('启用', 'Enabled') + '</th><th></th></tr></thead><tbody>' + (rulesRows || '<tr><td colspan="5" style="color:var(--text-muted)">' + t('暂无自动审批规则', 'No rules configured') + '</td></tr>') + '</tbody></table></div>';
    }

    var approvalsHtml = '';
    if (subTab === 'approvals') {
      var auditRows = (aa.audit || []).map(function (a) {
        var decBadge = a.decision === 'allow'
          ? '<span class="badge badge-success">allow</span>'
          : (a.decision === 'deny' ? '<span class="badge badge-danger">deny</span>' : '<span class="badge badge-info">ask</span>');
        return (
          '<tr>' +
          '<td>' + esc(fmtTime(a.decidedAtMs)) + '</td>' +
          '<td class="mono">' + esc(a.agentId) + '</td>' +
          '<td class="mono">' + esc(a.toolName) + '</td>' +
          '<td>' + decBadge + '</td>' +
          '<td>' + esc(a.reason || a.command || '-') + '</td>' +
          '</tr>'
        );
      }).join('');
      approvalsHtml =
        '<div class="card-flush table-wrap"><table><thead><tr><th>' + t('时间', 'Time') + '</th><th>Bot</th><th>' + t('工具', 'Tool') + '</th><th>' + t('决策', 'Decision') + '</th><th>' + t('原因 / 详情', 'Reason / Command') + '</th></tr></thead><tbody>' + (auditRows || '<tr><td colspan="5" style="color:var(--text-muted)">' + t('暂无审批日志', 'No approval audit entries yet') + '</td></tr>') + '</tbody></table></div>';
    }

    var securityHtml = '';
    if (subTab === 'security') {
      var secRows = secList.map(function (s) {
        var outcome = String(s.outcome || 'allowed');
        var outBadge = outcome === 'allowed' || outcome === 'ok' || outcome === 'success'
          ? '<span class="badge badge-success">' + esc(outcome) + '</span>'
          : '<span class="badge badge-danger">' + esc(outcome) + '</span>';
        var actor = s.actorUserId || s.actorDeviceId || '-';
        return (
          '<tr>' +
          '<td>' + esc(fmtTime(s.createdAtMs)) + '</td>' +
          '<td><span class="badge badge-info mono">' + esc(s.eventType || '-') + '</span></td>' +
          '<td data-private class="mono">' + esc(actor) + '</td>' +
          '<td class="mono">' + esc(s.targetId || '-') + '</td>' +
          '<td data-private class="mono">' + esc(s.remoteIp || '-') + '</td>' +
          '<td>' + outBadge + '</td>' +
          '</tr>'
        );
      }).join('');
      securityHtml =
        '<div class="card-flush table-wrap"><table><thead><tr><th>' + t('时间', 'Time') + '</th><th>' + t('事件类型', 'Event Type') + '</th><th>' + t('操作者', 'Actor') + '</th><th>' + t('目标对象', 'Target') + '</th><th>' + t('来源 IP', 'Remote IP') + '</th><th>' + t('结果', 'Outcome') + '</th></tr></thead><tbody>' + (secRows || '<tr><td colspan="6" style="color:var(--text-muted)">' + t('暂无安全审计记录', 'No security audit entries yet') + '</td></tr>') + '</tbody></table></div>';
    }

    return (
      '<section data-page="audit">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('自动审批与审计', 'Auto-Approve & Audit') + '</h1><p class="page-sub">' + t('配置高风险工具自动放行/拦截规则，审查审批决策与系统安全审计事件', 'Configure auto-approve rules, tool decisions & security audit logs') + '</p></div>' +
      '<div class="row" style="gap:12px">' +
      '<div class="row" style="gap:8px"><span style="font-size:13px;font-weight:600">' + t('启用自动审批', 'Enable Auto-Approve') + '</span>' + switchHtml('aaGlobalSwitch', Boolean(aa.enabled)) + '</div>' +
      '<button type="button" class="btn btn-secondary btn-sm" id="refreshAuditBtn">' + t('刷新', 'Refresh') + '</button>' +
      '</div>' +
      '</div>' +

      '<div class="subtab-bar">' +
      '<button type="button" class="subtab-btn' + (subTab === 'rules' ? ' active' : '') + '" data-audit-tab="rules">' + t('规则管理', 'Rules') + '<span class="subtab-count">' + (aa.rules || []).length + '</span></button>' +
      '<button type="button" class="subtab-btn' + (subTab === 'approvals' ? ' active' : '') + '" data-audit-tab="approvals">' + t('审批日志', 'Approvals') + '<span class="subtab-count">' + (aa.audit || []).length + '</span></button>' +
      '<button type="button" class="subtab-btn' + (subTab === 'security' ? ' active' : '') + '" data-audit-tab="security">' + t('安全审计', 'Security') + '<span class="subtab-count">' + secList.length + '</span></button>' +
      '</div>' +

      rulesHtml + approvalsHtml + securityHtml +
      '</section>'
    );
  }

  function bindAuditEvents() {
    var tabBtns = document.querySelectorAll('[data-audit-tab]');
    for (var ti = 0; ti < tabBtns.length; ti++) {
      tabBtns[ti].onclick = function () {
        state.auditSubTab = this.getAttribute('data-audit-tab');
        renderPartial();
      };
    }

    var sw = document.getElementById('aaGlobalSwitch');
    if (sw) sw.onchange = async function () {
      var enabled = this.checked;
      state.autoApprove.enabled = enabled;
      try {
        await api('/auto-approve', { method: 'PUT', body: JSON.stringify({ enabled: enabled }) });
      } catch (e) {
        await api('/tenant-settings', { method: 'PUT', body: JSON.stringify({ autoReviewInstructions: { isEnabled: enabled, allowInstructions: [], blockInstructions: [] } }) }).catch(function () {});
      }
      toast(enabled ? t('已启用自动审批', 'Auto-approve enabled') : t('已停用自动审批', 'Auto-approve disabled'), 'success');
    };

    var refBtn = document.getElementById('refreshAuditBtn');
    if (refBtn) refBtn.onclick = async function () {
      await loadAudit();
      renderPartial();
    };

    var tplBtns = document.querySelectorAll('[data-rule-template]');
    for (var tp = 0; tp < tplBtns.length; tp++) {
      tplBtns[tp].onclick = async function () {
        var tid = this.getAttribute('data-rule-template');
        var tpl = OPS_RULE_TEMPLATES.find(function (x) { return x.id === tid; });
        if (!tpl) return;
        var name = t(tpl.nameZh, tpl.nameEn);
        var instruction = t(tpl.instZh, tpl.instEn);
        var dup = (state.autoApprove && state.autoApprove.rules || []).some(function (r) {
          return r.name === name || r.instruction === instruction;
        });
        if (dup) return toast(t('该模板规则已存在', 'Template rule already exists'), 'success');
        try {
          await api('/auto-approve/rules', {
            method: 'POST',
            body: JSON.stringify({ name: name, action: tpl.action, instruction: instruction, enabled: true })
          });
          toast(t('已添加模板规则：', 'Added template rule: ') + name, 'success');
          await loadAudit();
          renderPartial();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var form = document.getElementById('newRuleForm');
    if (form) form.onsubmit = async function (e) {
      e.preventDefault();
      var name = document.getElementById('ruleName').value.trim();
      var action = document.getElementById('ruleAction').value;
      var instruction = document.getElementById('ruleInstruction').value.trim();
      try {
        await api('/auto-approve/rules', { method: 'POST', body: JSON.stringify({ name: name, action: action, instruction: instruction, enabled: true }) });
        toast(t('规则已添加', 'Rule added'), 'success');
        await loadAudit();
        renderPartial();
      } catch (err) { toast(err.message, 'danger'); }
    };

    var delBtns = document.querySelectorAll('[data-del-rule]');
    for (var i = 0; i < delBtns.length; i++) {
      delBtns[i].onclick = function () {
        var rid = this.getAttribute('data-del-rule');
        var rule = ((state.autoApprove && state.autoApprove.rules) || []).find(function (x) { return x.id === rid; });
        confirmModal(
          t('删除自动审批规则', 'Delete Rule'),
          t('确认删除规则「', 'Delete rule "') + esc((rule && rule.name) || rid) + t('」？', '"?'),
          async function () {
            try {
              await api('/auto-approve/rules/' + encodeURIComponent(rid), { method: 'DELETE' });
              toast(t('规则已删除', 'Rule deleted'), 'success');
              await loadAudit();
              renderPartial();
            } catch (err) { toast(err.message, 'danger'); }
          },
          { danger: true, confirmLabel: t('确认删除', 'Delete') }
        );
      };
    }

    var togBtns = document.querySelectorAll('[data-toggle-rule]');
    for (var j = 0; j < togBtns.length; j++) {
      togBtns[j].onchange = async function () {
        var rid = this.getAttribute('data-toggle-rule');
        try {
          await api('/auto-approve/rules/' + encodeURIComponent(rid), { method: 'PUT', body: JSON.stringify({ enabled: this.checked }) });
        } catch (err) { toast(err.message, 'danger'); }
      };
    }
  }

  /* ========================== 6. BACKUP & DIAGNOSTICS PAGE ========================== */
  async function loadDiagnostics() {
    opsEnsureState();
    var res = await Promise.all([
      api('/diagnostics'),
      api('/boxes').catch(function () { return { boxes: [] }; }),
      api('/webhooks').catch(function () { return { webhooks: [] }; }),
      api('/computers').catch(function () { return localApi('/computers').catch(function () { return { computers: [] }; }); }),
      api('/tenant-settings').catch(function () { return {}; }),
      api('/box/config').catch(function () { return null; })
    ]);
    state.diagnostics = res[0];
    state.boxes = res[1].boxes || [];
    state.webhooks = res[2].webhooks || [];
    state.computers = res[3].computers || [];
    state.tenantSettings = res[4] || {};
    state.boxConfig = res[5] || null;
  }

  function opsSyncMigrateDraftsFromDom() {
    opsEnsureState();
    var r = state.legacyMigrateRemoteDraft;
    var el;
    el = document.getElementById('lmRemoteUrl'); if (el) r.baseUrl = el.value;
    el = document.getElementById('lmRemoteUser'); if (el) r.username = el.value;
    el = document.getElementById('lmRemotePass'); if (el) r.password = el.value;
    el = document.getElementById('lmIncludeCreds'); if (el) r.includeCredentials = Boolean(el.checked);
    el = document.getElementById('lmIncludeTranscripts'); if (el) r.includeTranscripts = Boolean(el.checked);
    el = document.getElementById('lmIncludeAttachments'); if (el) r.includeAttachments = Boolean(el.checked);
    el = document.getElementById('lmPauseAutos'); if (el) r.pauseImportedAutomations = Boolean(el.checked);

    var a = state.legacyMigrateArchiveDraft;
    el = document.getElementById('lmLocalPath'); if (el) a.localPath = el.value;
    el = document.getElementById('lmArchTranscripts'); if (el) a.includeTranscripts = Boolean(el.checked);
    el = document.getElementById('lmArchAttachments'); if (el) a.includeAttachments = Boolean(el.checked);
    el = document.getElementById('lmArchPauseAutos'); if (el) a.pauseImportedAutomations = Boolean(el.checked);
  }

  function renderDiagnosticsPage() {
    opsEnsureState();
    var subTab = state.diagSubTab || 'system';
    var d = state.diagnostics || {};
    var ts = state.tenantSettings || {};
    var tsNotif = ts.notifications || {};
    var tsSugg = ts.suggestions || {};
    var boxCount = (state.boxes || []).length;
    var compCount = (state.computers || []).length;
    var oh = d.oauthHealth || null;

    var contentHtml = '';
    if (subTab === 'system') {
      contentHtml =
        '<div class="grid-3" style="margin-bottom:16px">' +
        '<div class="kpi-card"><div class="kpi-label">' + t('Host 版本 / Node', 'Host / Node') + '</div><div class="kpi-value" style="font-size:18px">' + esc(d.hostVersion || '0.1.0-native') + '</div><div class="kpi-sub">Node ' + esc(d.nodeVersion || '-') + (d.pid ? (' · PID ' + esc(String(d.pid))) : '') + '</div></div>' +
        '<div class="kpi-card"><div class="kpi-label">' + t('运行时长 / 模型模式', 'Uptime / LLM Mode') + '</div><div class="kpi-value" style="font-size:18px">' + fmtUptime(d.uptimeSec) + '</div><div class="kpi-sub">' + (d.demoLlm ? 'Demo LLM' : 'Real LLM') + (oh ? (' · OAuth ' + (oh.connected || 0) + '/' + (oh.total || 0)) : '') + '</div></div>' +
        '<div class="kpi-card"><div class="kpi-label">' + t('SQLite / Box / 桌面', 'SQLite / Boxes / CUA') + '</div><div class="kpi-value" style="font-size:18px">' + (d.users || 0) + ' ' + t('用户', 'users') + ' · ' + (d.activeDevices || 0) + ' ' + t('设备', 'dev') + '</div><div class="kpi-sub">Mode: ' + esc(d.boxMode || (state.boxConfig && state.boxConfig.mode) || 'host') + ' · Box: ' + boxCount + ' · CUA: ' + compCount + '</div></div>' +
        '</div>' +

        '<div class="card" style="margin-bottom:18px" id="tenantSettingsCard">' +
        '<div class="row" style="justify-content:space-between;margin-bottom:12px">' +
        '<div><div style="font-size:15px;font-weight:600">' + t('租户与主机默认设置', 'Tenant Settings') + '</div><div style="font-size:12.5px;color:var(--text-secondary)">' + t('配置默认时区、本地工具权限上限、通知与输入建议策略', 'Configure host timezone, local tool permission ceiling, notifications & suggestions defaults') + '</div></div>' +
        '<button type="button" class="btn btn-sm" id="saveTenantSettingsBtn">' + t('保存', 'Save') + '</button>' +
        '</div>' +
        '<div class="grid-2">' +
        '<div class="field-group"><label class="field-label">' + t('默认时区 (IANA)', 'Default Timezone') + '</label><input class="input" id="tsTimeZone" value="' + esc(ts.timeZone || 'UTC') + '" placeholder="Asia/Shanghai / UTC" /></div>' +
        '<div class="field-group"><label class="field-label">' + t('本地工具权限策略', 'Local Tool Permission') + '</label><select class="select" id="tsLocalToolPerm">' +
        '<option value="ask"' + ((ts.localToolPermission || 'ask') === 'ask' ? ' selected' : '') + '>' + t('每次询问 (ask)', 'Ask (ask)') + '</option>' +
        '<option value="always"' + (ts.localToolPermission === 'always' ? ' selected' : '') + '>' + t('始终允许 (always)', 'Always (always)') + '</option>' +
        '<option value="never"' + (ts.localToolPermission === 'never' ? ' selected' : '') + '>' + t('禁止执行 (never)', 'Never (never)') + '</option>' +
        '</select></div>' +
        '<div class="field-group"><label class="field-label">' + t('通知默认频率', 'Notification Frequency') + '</label><select class="select" id="tsNotifFreq">' +
        '<option value="every-reply"' + ((tsNotif.frequency || 'every-reply') === 'every-reply' ? ' selected' : '') + '>' + t('每条回复', 'Every reply') + '</option>' +
        '<option value="task-complete"' + (tsNotif.frequency === 'task-complete' ? ' selected' : '') + '>' + t('仅任务完成', 'Task complete only') + '</option>' +
        '</select></div>' +
        '<div class="field-group" style="display:flex;flex-direction:column;justify-content:center;gap:10px">' +
        '<div class="row">' + switchHtml('tsNotifEnabled', tsNotif.isEnabled !== false) + '<span style="font-size:13px">' + t('默认开启桌面/主机通知', 'Enable notifications by default') + '</span></div>' +
        '<div class="row">' + switchHtml('tsSuggEnabled', tsSugg.enabled !== false) + '<span style="font-size:13px">' + t('默认开启输入建议与补全', 'Enable input suggestions & completion') + '</span></div>' +
        '</div>' +
        '</div>' +
        '</div>' +

        '<div class="card">' +
        '<div class="row" style="justify-content:space-between;align-items:center">' +
        '<div><div style="font-size:14.5px;font-weight:600">' + t('Box 执行环境与健康自检', 'Box Execution Environment & Doctor') + '</div><div style="font-size:12.5px;color:var(--text-secondary)">' + t('已迁移至独立「执行环境」页面统一管理运行模式、宿主权限与 VNC 会话。', 'Mode selection, host permissions & VNC sessions are now managed in Execution Environment.') + '</div></div>' +
        '<button type="button" class="btn btn-secondary btn-sm" id="diagGoExecBtn">' + t('前往执行环境', 'Open Execution Env') + '</button>' +
        '</div>' +
        '</div>';
    } else if (subTab === 'backup') {
      contentHtml =
        '<div class="grid-2">' +
        '<div class="card">' +
        '<div style="font-size:15px;font-weight:600;margin-bottom:8px">' + t('导出配置备份', 'Export Configuration Backup') + '</div>' +
        '<p style="font-size:13px;color:var(--text-secondary);margin:0 0 14px;line-height:1.5">' + t('将 Bot、模型路由、连接器、技能、定时任务、自动审批规则、Webhook 与系统设置导出为完整 JSON 快照。默认脱敏凭据，仅勾选下方开关时包含 API Key / Webhook Secret。', 'Download Bots, model routing, connectors, skills, automations, auto-approve rules, webhooks & settings. Credentials are redacted unless explicitly included below.') + '</p>' +
        '<div class="row" style="justify-content:space-between">' +
        '<div class="row">' + switchHtml('exportIncludeCreds', false) + '<span style="font-size:12.5px">' + t('显式包含 API Key 与 Webhook Secret', 'Explicitly include API keys & secrets') + '</span></div>' +
        '<button type="button" class="btn btn-sm" id="exportBackupBtn">' + t('导出', 'Export') + '</button>' +
        '</div>' +
        '</div>' +

        '<div class="card">' +
        '<div style="font-size:15px;font-weight:600;margin-bottom:8px">' + t('恢复配置（预检确认）', 'Restore Configuration (with Preview)') + '</div>' +
        '<p style="font-size:13px;color:var(--text-secondary);margin:0 0 14px;line-height:1.5">' + t('选择之前导出的 RokBot Host JSON 备份文件。系统将先调用预检接口解析内容数量，经确认后再执行恢复。', 'Select a RokBot Host JSON backup. We first run a server preview showing item counts and only restore after confirmation.') + '</p>' +
        '<div class="row">' +
        '<input type="file" id="restoreFileInput" accept=".json,application/json" style="flex:1;font-size:12.5px" />' +
        '<button type="button" class="btn btn-secondary btn-sm" id="restoreBackupBtn">' + t('预检并恢复', 'Preview & Restore') + '</button>' +
        '</div>' +
        '</div>' +
        '</div>';
    } else {
      contentHtml = (function () {
        var tab = state.legacyMigrateTab || 'remote';
        var pv = state.legacyMigratePreview;
        var res = state.legacyMigrateResult;
        var busy = Boolean(state.legacyMigrateBusy);
        var rd = state.legacyMigrateRemoteDraft;
        var ad = state.legacyMigrateArchiveDraft;
        var sectionItems = [
          ['modelRouting', t('模型路由与 API Key', 'Model Routing & API Keys')],
          ['externalServices', t('语音/搜索/媒体服务', 'Voice / Speech / Media')],
          ['users', t('多用户账号', 'Users')],
          ['agents', t('Bot 与头像', 'Bots & Avatars')],
          ['transcripts', t('聊天记录', 'Chat Transcripts')],
          ['memories', t('长期记忆', 'Memories')],
          ['attachments', t('附件文件', 'Attachments')],
          ['skills', t('技能', 'Skills')],
          ['automations', t('定时任务', 'Automations')],
          ['connectors', t('连接器', 'Connectors')],
          ['autoApproveRules', t('自动审批规则', 'Auto-approve Rules')],
          ['webhooks', t('Webhook', 'Webhooks')],
          ['canvases', t('画布', 'Canvases')],
          ['proactive', t('主动消息', 'Proactive')],
          ['settings', t('系统设置', 'Settings')]
        ];

        var html = '<div class="card" id="legacyMigrateCard">' +
          '<div class="row" style="justify-content:space-between;align-items:flex-start;margin-bottom:12px">' +
          '<div>' +
          '<div style="font-weight:600;font-size:15px">' + t('从旧版 Host 一键迁移', 'One-Click Migrate from Legacy Host') + '</div>' +
          '<div style="font-size:12.5px;color:var(--text-secondary);margin-top:2px">' + t('支持在线拉取（含 API Key、Bot、历史消息、附件与配置）及离线导入旧版 rokbot_host-data.tgz / ZIP / 数据目录。', 'Pull online (including API keys, bots, transcripts & attachments) or import an offline rokbot_host-data.tgz / ZIP / data directory.') + '</div>' +
          '</div>' +
          '<div class="row" style="gap:6px">' +
          '<button type="button" class="btn btn-sm' + (tab === 'remote' ? '' : ' btn-secondary') + '" id="legacyMigTabRemote">' + t('在线一键迁移', 'Online Pull') + '</button>' +
          '<button type="button" class="btn btn-sm' + (tab === 'archive' ? '' : ' btn-secondary') + '" id="legacyMigTabArchive">' + t('离线备份包 / 目录', 'Offline Archive / Dir') + '</button>' +
          '</div>' +
          '</div>';

        if (tab === 'remote') {
          html += '<div class="grid-3" style="margin-bottom:10px">' +
            '<div class="field-group"><label class="field-label">' + t('旧版 Host 地址', 'Legacy Host URL') + '</label><input class="input mono" id="lmRemoteUrl" value="' + esc(rd.baseUrl || '') + '" placeholder="http://192.168.1.10:3000" /></div>' +
            '<div class="field-group"><label class="field-label">' + t('管理员用户名（可选）', 'Admin Username (optional)') + '</label><input class="input" id="lmRemoteUser" value="' + esc(rd.username || '') + '" placeholder="admin" /></div>' +
            '<div class="field-group"><label class="field-label">' + t('管理员密码', 'Admin Password') + '</label><input class="input" id="lmRemotePass" type="password" value="' + esc(rd.password || '') + '" placeholder="••••••••" /></div>' +
            '</div>' +
            '<div class="row" style="flex-wrap:wrap;gap:14px;margin-bottom:12px">' +
            checkboxHtml('lmIncludeCreds', rd.includeCredentials !== false, t('包含 API Key 与凭据', 'Include API keys & secrets')) +
            checkboxHtml('lmIncludeTranscripts', rd.includeTranscripts !== false, t('导入聊天记录', 'Include transcripts')) +
            checkboxHtml('lmIncludeAttachments', rd.includeAttachments !== false, t('导入附件与头像', 'Include attachments & avatars')) +
            checkboxHtml('lmPauseAutos', rd.pauseImportedAutomations !== false, t('定时任务默认暂停', 'Pause imported automations')) +
            '</div>' +
            '<div class="row" style="gap:8px">' +
            '<button type="button" class="btn btn-secondary btn-sm" id="lmRemotePreviewBtn"' + (busy ? ' disabled' : '') + '>' + t('连接并预览', 'Connect & Preview') + '</button>' +
            '<button type="button" class="btn btn-sm" id="lmRemoteDirectBtn"' + (busy ? ' disabled' : '') + '>' + t('一键完整迁移', 'One-Click Full Migrate') + '</button>' +
            '</div>';
        } else {
          html += '<div class="grid-2" style="margin-bottom:10px">' +
            '<div class="field-group"><label class="field-label">' + t('上传旧版备份文件 (.tgz / .tar.gz / .zip / .json)', 'Upload Archive (.tgz / .tar.gz / .zip / .json)') + '</label><input type="file" id="lmArchiveFile" accept=".tgz,.tar.gz,.tar,.zip,.json" style="font-size:12.5px;width:100%" /></div>' +
            '<div class="field-group"><label class="field-label">' + t('或填写服务端本地路径 / backup.py 目录', 'Or Server Local Path / Data Dir') + '</label><input class="input mono" id="lmLocalPath" value="' + esc(ad.localPath || '') + '" placeholder="/data-legacy 或 /backup/rokbot_host-data.tgz" /></div>' +
            '</div>' +
            '<div class="row" style="flex-wrap:wrap;gap:14px;margin-bottom:12px">' +
            checkboxHtml('lmArchTranscripts', ad.includeTranscripts !== false, t('导入聊天记录', 'Include transcripts')) +
            checkboxHtml('lmArchAttachments', ad.includeAttachments !== false, t('导入附件与头像', 'Include attachments & avatars')) +
            checkboxHtml('lmArchPauseAutos', ad.pauseImportedAutomations !== false, t('定时任务默认暂停', 'Pause imported automations')) +
            '</div>' +
            '<div class="row" style="gap:8px">' +
            '<button type="button" class="btn btn-sm" id="lmArchivePreviewBtn"' + (busy ? ' disabled' : '') + '>' + t('解析预览', 'Parse & Preview') + '</button>' +
            '</div>';
        }

        if (pv) {
          var c = pv.counts || {};
          var badgeText = pv.sourceKind === 'remote-full'
            ? t('完整在线迁移（含 API Key）', 'Full Online Export (with API Keys)')
            : pv.sourceKind === 'remote-compat'
              ? t('兼容在线模式（API Key 需补填）', 'Compat Online Mode (fill missing keys)')
              : t('离线包解析: ', 'Offline Source: ') + esc(pv.sourceKind || '');
          html += '<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border)">' +
            '<div class="row" style="justify-content:space-between;margin-bottom:10px">' +
            '<div style="font-weight:600">' + t('迁移预览', 'Migration Preview') + ' <span style="font-size:12px;font-weight:500;color:var(--blue-accent);margin-left:8px">' + badgeText + '</span></div>' +
            '<div class="row" style="gap:8px">' +
            '<select class="select" id="lmConflictStrategy" style="width:auto;padding:4px 8px;font-size:12.5px">' +
            '<option value="merge">' + t('合并 (merge)', 'Merge') + '</option>' +
            '<option value="overwrite">' + t('覆盖 (overwrite)', 'Overwrite') + '</option>' +
            '<option value="skip">' + t('跳过已存在 (skip)', 'Skip existing') + '</option>' +
            '</select>' +
            '<button type="button" class="btn btn-sm" id="lmConfirmImportBtn"' + (busy ? ' disabled' : '') + '>' + t('确认一键导入', 'Confirm One-Click Import') + '</button>' +
            '</div>' +
            '</div>' +
            '<div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:10px">' +
            'Providers=' + (c.providers || 0) + ' · Profiles=' + (c.profiles || 0) +
            ' · Users=' + (c.users || 0) + ' · Bots=' + (c.agents || 0) +
            ' · Messages=' + (c.transcripts || 0) + ' · Memories=' + (c.memories || 0) +
            ' · Attachments=' + (c.attachments || 0) + ' · Skills=' + (c.skills || 0) +
            ' · Automations=' + (c.automations || 0) + ' · Connectors=' + (c.connectors || 0) +
            ' · Rules=' + (c.autoApproveRules || 0) + ' · Webhooks=' + (c.webhooks || 0) +
            ' · Canvases=' + (c.canvases || 0) +
            '</div>';

          if (pv.providers && pv.providers.length > 0) {
            html += '<div style="margin-bottom:10px"><div style="font-size:12.5px;font-weight:600;margin-bottom:6px">' + t('模型服务商与 API Key 状态', 'Model Providers & API Key Status') + '</div>';
            for (var pi = 0; pi < pv.providers.length; pi++) {
              var pr = pv.providers[pi];
              html += '<div class="row" style="justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid var(--border-subtle);font-size:12.5px">' +
                '<div><strong>' + esc(pr.name) + '</strong> <span style="color:var(--text-secondary)">(' + esc(pr.apiFormat) + ' · ' + esc(pr.baseUrl) + ')</span></div>' +
                (pr.hasApiKey
                  ? '<span style="color:var(--success);font-weight:600">' + t('✓ 已包含 API Key', '✓ Key included') + '</span>'
                  : '<input class="input" type="password" data-lm-apikey="' + esc(pr.id) + '" value="' + esc((state.legacyMigrateOverrides && state.legacyMigrateOverrides[pr.id]) || '') + '" placeholder="' + t('补填 API Key', 'Fill API Key') + '" style="max-width:240px;padding:4px 8px;font-size:12px" />') +
                '</div>';
            }
            html += '</div>';
          }

          html += '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:10px">';
          for (var si = 0; si < sectionItems.length; si++) {
            html += checkboxHtml('', true, sectionItems[si][1], 'data-lm-section="' + sectionItems[si][0] + '"');
          }
          html += '</div>';

          if (pv.warnings && pv.warnings.length > 0) {
            html += '<div style="background:var(--warning-bg);border:1px solid rgba(217,119,6,0.3);border-radius:10px;padding:8px 11px;font-size:12px;color:var(--warning)">';
            for (var wi = 0; wi < pv.warnings.length; wi++) {
              html += '<div>• ' + esc(pv.warnings[wi]) + '</div>';
            }
            html += '</div>';
          }
          html += '</div>';
        }

        if (res && res.restored) {
          var rr = res.restored;
          html += '<div style="margin-top:12px;padding:10px 12px;border-radius:10px;background:var(--success-bg);border:1px solid rgba(22,163,74,0.3);font-size:12.5px">' +
            '<div style="font-weight:600;color:var(--success);margin-bottom:4px">' + t('迁移完成', 'Migration Complete') + ' (' + esc(res.sourceKind || '') + ')</div>' +
            '<div>models=' + (rr.modelRouting || 0) + ' (keys=' + (rr.modelProvidersWithKeys || 0) + ')' +
            ', users=' + (rr.users || 0) + ', bots=' + (rr.agents || 0) +
            ', msgs=' + (rr.transcripts || 0) + ', memories=' + (rr.memories || 0) +
            ', attachments=' + (rr.attachments || 0) + ', avatars=' + (rr.avatars || 0) +
            ', skills=' + (rr.skills || 0) + ', autos=' + (rr.automations || 0) +
            ', conns=' + (rr.connectors || 0) + ', rules=' + (rr.autoApproveRules || 0) +
            ', hooks=' + (rr.webhooks || 0) + ', canvases=' + (rr.canvases || 0) +
            ', extSvc=' + (rr.externalServices || 0) + '</div>' +
            '</div>';
        }

        html += '</div>';
        return html;
      })();
    }

    return (
      '<section data-page="diagnostics">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('备份与诊断', 'Backup & Diagnostics') + '</h1><p class="page-sub">' + t('系统运行状态监控、热重载、租户默认设置、JSON 快照备份与旧版 Host 迁移', 'Host diagnostics, hot-reload, tenant settings, JSON backup/restore & legacy migration') + '</p></div>' +
      '<button type="button" class="btn btn-secondary btn-sm" id="diagHotReloadBtn">' + t('重载', 'Reload') + '</button>' +
      '</div>' +

      '<div class="subtab-bar">' +
      '<button type="button" class="subtab-btn' + (subTab === 'system' ? ' active' : '') + '" data-diag-tab="system">' + t('系统状态', 'System') + '</button>' +
      '<button type="button" class="subtab-btn' + (subTab === 'backup' ? ' active' : '') + '" data-diag-tab="backup">' + t('备份与恢复', 'Backup & Restore') + '</button>' +
      '<button type="button" class="subtab-btn' + (subTab === 'migrate' ? ' active' : '') + '" data-diag-tab="migrate">' + t('旧版迁移', 'Legacy Migrate') + '</button>' +
      '</div>' +

      contentHtml +
      '</section>'
    );
  }

  function bindDiagnosticsEvents() {
    var tabBtns = document.querySelectorAll('[data-diag-tab]');
    for (var ti = 0; ti < tabBtns.length; ti++) {
      tabBtns[ti].onclick = function () {
        opsSyncMigrateDraftsFromDom();
        state.diagSubTab = this.getAttribute('data-diag-tab');
        renderPartial();
      };
    }

    var hotReloadBtn = document.getElementById('diagHotReloadBtn');
    if (hotReloadBtn) hotReloadBtn.onclick = async function () {
      try {
        var res = await api('/reload', { method: 'POST', body: JSON.stringify({ scope: 'all' }) });
        toast(t('已热重载配置 (PID ', 'Hot-reloaded config (PID ') + (res.pid || '-') + ')', 'success');
        await loadDiagnostics();
        renderPartial();
      } catch (e) { toast(e.message, 'danger'); }
    };

    var goExec = document.getElementById('diagGoExecBtn');
    if (goExec) goExec.onclick = function () { navigate('execution'); };

    var saveTsBtn = document.getElementById('saveTenantSettingsBtn');
    if (saveTsBtn) saveTsBtn.onclick = async function () {
      var patch = {
        timeZone: (document.getElementById('tsTimeZone').value || 'UTC').trim(),
        localToolPermission: document.getElementById('tsLocalToolPerm').value,
        notifications: {
          isEnabled: Boolean(document.getElementById('tsNotifEnabled').checked),
          frequency: document.getElementById('tsNotifFreq').value
        },
        suggestions: {
          enabled: Boolean(document.getElementById('tsSuggEnabled').checked),
          aiEnabled: Boolean(document.getElementById('tsSuggEnabled').checked)
        }
      };
      try {
        state.tenantSettings = await api('/tenant-settings', { method: 'PUT', body: JSON.stringify(patch) });
        toast(t('租户设置已保存', 'Tenant settings saved'), 'success');
        renderPartial();
      } catch (e) { toast(e.message, 'danger'); }
    };

    var expBtn = document.getElementById('exportBackupBtn');
    if (expBtn) expBtn.onclick = async function () {
      var inc = document.getElementById('exportIncludeCreds') && document.getElementById('exportIncludeCreds').checked;
      try {
        var bundle = await api('/backup/export?includeCredentials=' + (inc ? '1' : '0'));
        var blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
        var objUrl = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = objUrl;
        a.download = 'rokbot-host-backup-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { try { URL.revokeObjectURL(objUrl); } catch (e) {} }, 2000);
        toast(t('配置备份已导出', 'Backup exported'), 'success');
      } catch (e) { toast(e.message, 'danger'); }
    };

    var resBtn = document.getElementById('restoreBackupBtn');
    if (resBtn) resBtn.onclick = async function () {
      var inp = document.getElementById('restoreFileInput');
      var file = inp && inp.files && inp.files[0];
      if (!file) return toast(t('请先选择备份 JSON 文件', 'Select a backup JSON file first'), 'danger');
      resBtn.disabled = true;
      try {
        var text = await file.text();
        var parsed = JSON.parse(text);
        var pv = await api('/backup/preview', { method: 'POST', body: JSON.stringify(parsed) });
        var s = (pv && pv.summary) || {};
        var detailLines = [
          'Bots: ' + (s.agents || 0),
          t('模型路由', 'Model Routing') + ': ' + (pv.legacyFormat ? (s.providers || 0) + ' providers' : (s.modelRouting ? '✓' : '0')),
          t('连接器', 'Connectors') + ': ' + (s.connectors || 0),
          t('技能', 'Skills') + ': ' + (s.skills || 0),
          t('定时任务', 'Automations') + ': ' + (s.automations || 0),
          t('审批规则', 'Rules') + ': ' + (s.autoApproveRules || 0),
          'Webhooks: ' + (s.webhooks || 0),
          t('系统设置', 'Settings') + ': ' + (s.settings ? '✓' : '0')
        ];
        var msgHtml =
          (pv.legacyFormat ? ('<div style="margin-bottom:8px;color:var(--warning);font-weight:600">' + t('检测到旧版 Host 备份格式，将自动兼容转换导入。', 'Legacy Host backup detected; will import via compatibility converter.') + '</div>') : '') +
          '<div style="margin-bottom:8px">' + t('预检通过，确认导入以下配置项？', 'Preview passed. Restore the following items?') + '</div>' +
          '<div class="mono" style="font-size:12px;background:var(--bg-surface-2);border:1px solid var(--border-subtle);border-radius:10px;padding:10px 12px;line-height:1.7">' +
          esc(detailLines.join(' · ')) +
          '</div>';
        confirmModal(
          t('确认恢复配置备份', 'Confirm Backup Restore'),
          msgHtml,
          async function () {
            try {
              var res = await api('/backup/import', { method: 'POST', body: JSON.stringify(parsed) });
              var r = (res && res.restored) || {};
              toast(
                t('配置已恢复: ', 'Restored: ') +
                'bots=' + (r.agents || 0) + ', models=' + (r.modelRouting || 0) + ', rules=' + (r.autoApproveRules || 0) + ', webhooks=' + (r.webhooks || 0),
                'success'
              );
              await loadDiagnostics();
              renderPartial();
            } catch (e2) { toast(e2.message, 'danger'); }
          },
          { danger: false, confirmLabel: t('确认恢复', 'Restore Now') }
        );
      } catch (e) {
        toast(e.message, 'danger');
      } finally {
        resBtn.disabled = false;
      }
    };

    var migIds = [
      'lmRemoteUrl', 'lmRemoteUser', 'lmRemotePass', 'lmLocalPath',
      'lmIncludeCreds', 'lmIncludeTranscripts', 'lmIncludeAttachments', 'lmPauseAutos',
      'lmArchTranscripts', 'lmArchAttachments', 'lmArchPauseAutos'
    ];
    for (var mi = 0; mi < migIds.length; mi++) {
      var mel = document.getElementById(migIds[mi]);
      if (mel) {
        mel.oninput = opsSyncMigrateDraftsFromDom;
        mel.onchange = opsSyncMigrateDraftsFromDom;
      }
    }

    var tabRemote = document.getElementById('legacyMigTabRemote');
    if (tabRemote) tabRemote.onclick = function () { opsSyncMigrateDraftsFromDom(); state.legacyMigrateTab = 'remote'; renderPartial(); };
    var tabArchive = document.getElementById('legacyMigTabArchive');
    if (tabArchive) tabArchive.onclick = function () { opsSyncMigrateDraftsFromDom(); state.legacyMigrateTab = 'archive'; renderPartial(); };

    var lmRemotePreviewBtn = document.getElementById('lmRemotePreviewBtn');
    if (lmRemotePreviewBtn) lmRemotePreviewBtn.onclick = async function () {
      opsSyncMigrateDraftsFromDom();
      var baseUrl = (document.getElementById('lmRemoteUrl') || {}).value || '';
      var username = (document.getElementById('lmRemoteUser') || {}).value || '';
      var password = (document.getElementById('lmRemotePass') || {}).value || '';
      if (!baseUrl.trim() || !password) return toast(t('请填写旧版 Host 地址与管理员密码', 'Enter legacy Host URL and admin password'), 'danger');
      var incCredsEl = document.getElementById('lmIncludeCreds');
      var incTransEl = document.getElementById('lmIncludeTranscripts');
      var incAttachEl = document.getElementById('lmIncludeAttachments');
      var incCreds = incCredsEl ? Boolean(incCredsEl.checked) : true;
      var incTrans = incTransEl ? Boolean(incTransEl.checked) : true;
      var incAttach = incAttachEl ? Boolean(incAttachEl.checked) : true;
      state.legacyMigrateBusy = true;
      state.legacyMigrateResult = null;
      renderPartial();
      try {
        var r = await api('/migrate/legacy/remote/preview', {
          method: 'POST',
          body: JSON.stringify({
            baseUrl: baseUrl.trim(),
            username: username.trim() || undefined,
            password: password,
            includeCredentials: incCreds,
            includeTranscripts: incTrans,
            includeAttachments: incAttach
          })
        });
        state.legacyMigratePreview = r.preview;
        state.legacyMigrateOverrides = {};
        toast(t('已连接旧版 Host 并生成迁移预览', 'Preview ready'), 'success');
      } catch (e) {
        toast(e.message, 'danger');
      } finally {
        state.legacyMigrateBusy = false;
        renderPartial();
      }
    };

    var lmRemoteDirectBtn = document.getElementById('lmRemoteDirectBtn');
    if (lmRemoteDirectBtn) lmRemoteDirectBtn.onclick = function () {
      opsSyncMigrateDraftsFromDom();
      var baseUrl = (document.getElementById('lmRemoteUrl') || {}).value || '';
      var username = (document.getElementById('lmRemoteUser') || {}).value || '';
      var password = (document.getElementById('lmRemotePass') || {}).value || '';
      if (!baseUrl.trim() || !password) return toast(t('请填写旧版 Host 地址与管理员密码', 'Enter legacy Host URL and admin password'), 'danger');
      var incCredsEl = document.getElementById('lmIncludeCreds');
      var incTransEl = document.getElementById('lmIncludeTranscripts');
      var incAttachEl = document.getElementById('lmIncludeAttachments');
      var pauseAutosEl = document.getElementById('lmPauseAutos');
      var includeCredentials = incCredsEl ? Boolean(incCredsEl.checked) : false;
      var includeTranscripts = incTransEl ? Boolean(incTransEl.checked) : false;
      var includeAttachments = incAttachEl ? Boolean(incAttachEl.checked) : false;
      var pauseImportedAutomations = pauseAutosEl ? Boolean(pauseAutosEl.checked) : false;

      var summaryText =
        t('将从 ', 'Pull from ') + esc(baseUrl.trim()) + t(' 直接执行在线迁移（冲突策略：merge）。', ' and merge into this Host.') +
        '<div class="mono" style="margin-top:8px;font-size:12px;color:var(--text-secondary)">' +
        'credentials=' + includeCredentials + ' · transcripts=' + includeTranscripts + ' · attachments=' + includeAttachments + ' · pauseAutos=' + pauseImportedAutomations +
        '</div>';

      confirmModal(
        t('确认一键完整迁移', 'Confirm One-Click Full Migrate'),
        summaryText,
        async function () {
          state.legacyMigrateBusy = true;
          renderPartial();
          try {
            var r = await api('/migrate/legacy/remote/execute', {
              method: 'POST',
              body: JSON.stringify({
                baseUrl: baseUrl.trim(),
                username: username.trim() || undefined,
                password: password,
                includeCredentials: includeCredentials,
                includeTranscripts: includeTranscripts,
                includeAttachments: includeAttachments,
                pauseImportedAutomations: pauseImportedAutomations,
                conflictStrategy: 'merge'
              })
            });
            state.legacyMigrateResult = r;
            state.legacyMigratePreview = null;
            toast(t('在线一键迁移完成', 'Online migration complete'), 'success');
            await loadDiagnostics();
          } catch (e) {
            toast(e.message, 'danger');
          } finally {
            state.legacyMigrateBusy = false;
            renderPartial();
          }
        },
        { danger: true, confirmLabel: t('确认迁移', 'Start Migration') }
      );
    };

    var lmArchivePreviewBtn = document.getElementById('lmArchivePreviewBtn');
    if (lmArchivePreviewBtn) lmArchivePreviewBtn.onclick = async function () {
      opsSyncMigrateDraftsFromDom();
      var fileInp = document.getElementById('lmArchiveFile');
      var file = fileInp && fileInp.files && fileInp.files[0];
      var localPath = ((document.getElementById('lmLocalPath') || {}).value || '').trim();
      if (!file && !localPath) return toast(t('请选择备份文件或填写服务端路径', 'Select an archive file or enter a local path'), 'danger');
      var incTEl = document.getElementById('lmArchTranscripts');
      var incAEl = document.getElementById('lmArchAttachments');
      var incT = incTEl ? Boolean(incTEl.checked) : true;
      var incA = incAEl ? Boolean(incAEl.checked) : true;
      state.legacyMigrateBusy = true;
      state.legacyMigrateResult = null;
      renderPartial();
      try {
        var r;
        if (file) {
          var q = '?filename=' + encodeURIComponent(file.name) + '&includeTranscripts=' + (incT ? '1' : '0') + '&includeAttachments=' + (incA ? '1' : '0');
          var resp = await fetch('/admin/api/migrate/legacy/archive/preview' + q, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'x-rokbot-csrf': '1', 'Content-Type': 'application/octet-stream' },
            body: file
          });
          r = await resp.json();
          if (!resp.ok) throw new Error((r && (r.error || r.message)) || ('HTTP ' + resp.status));
        } else {
          r = await api('/migrate/legacy/archive/preview', {
            method: 'POST',
            body: JSON.stringify({ localPath: localPath, includeTranscripts: incT, includeAttachments: incA })
          });
        }
        state.legacyMigratePreview = r.preview;
        state.legacyMigrateOverrides = {};
        toast(t('备份解析完成，请确认后导入', 'Archive parsed, review and import'), 'success');
      } catch (e) {
        toast(e.message, 'danger');
      } finally {
        state.legacyMigrateBusy = false;
        renderPartial();
      }
    };

    var keyInputs = document.querySelectorAll('[data-lm-apikey]');
    for (var ki = 0; ki < keyInputs.length; ki++) {
      keyInputs[ki].oninput = function () {
        var pid = this.getAttribute('data-lm-apikey');
        state.legacyMigrateOverrides = state.legacyMigrateOverrides || {};
        state.legacyMigrateOverrides[pid] = this.value;
      };
    }

    var lmConfirmBtn = document.getElementById('lmConfirmImportBtn');
    if (lmConfirmBtn) lmConfirmBtn.onclick = function () {
      var pv = state.legacyMigratePreview;
      if (!pv || !pv.previewId) return;
      opsSyncMigrateDraftsFromDom();
      var secBoxes = document.querySelectorAll('[data-lm-section]');
      var selectedSections = [];
      for (var bi = 0; bi < secBoxes.length; bi++) {
        if (secBoxes[bi].checked) selectedSections.push(secBoxes[bi].getAttribute('data-lm-section'));
      }
      var csEl = document.getElementById('lmConflictStrategy');
      var conflictStrategy = csEl ? csEl.value : 'merge';
      var isRemote = pv.sourceKind === 'remote-full' || pv.sourceKind === 'remote-compat';
      var pauseEl = isRemote ? document.getElementById('lmPauseAutos') : document.getElementById('lmArchPauseAutos');
      var pauseAutos = pauseEl
        ? Boolean(pauseEl.checked)
        : (isRemote ? Boolean(state.legacyMigrateRemoteDraft.pauseImportedAutomations) : Boolean(state.legacyMigrateArchiveDraft.pauseImportedAutomations));
      var endpoint = isRemote ? '/migrate/legacy/remote/execute' : '/migrate/legacy/archive/execute';

      var msg =
        t('确认导入所选 ', 'Import ') + selectedSections.length + t(' 个模块（冲突策略：', ' selected section(s) with strategy: ') +
        '<strong>' + esc(conflictStrategy) + '</strong>' + t('）？', ')?') +
        (conflictStrategy === 'overwrite'
          ? ('<div style="margin-top:8px;color:var(--danger);font-size:12.5px">' + t('注意：覆盖策略会替换同 ID 的现有数据。', 'Warning: overwrite replaces existing items with the same ID.') + '</div>')
          : '');

      confirmModal(
        t('确认执行迁移导入', 'Confirm Migration Import'),
        msg,
        async function () {
          state.legacyMigrateBusy = true;
          renderPartial();
          try {
            var r = await api(endpoint, {
              method: 'POST',
              body: JSON.stringify({
                previewId: pv.previewId,
                selectedSections: selectedSections,
                conflictStrategy: conflictStrategy,
                apiKeyOverrides: state.legacyMigrateOverrides || {},
                pauseImportedAutomations: pauseAutos
              })
            });
            state.legacyMigrateResult = r;
            state.legacyMigratePreview = null;
            state.legacyMigrateOverrides = {};
            toast(t('一键迁移完成', 'Migration complete'), 'success');
            await loadDiagnostics();
          } catch (e) {
            toast(e.message, 'danger');
          } finally {
            state.legacyMigrateBusy = false;
            renderPartial();
          }
        },
        { danger: conflictStrategy === 'overwrite', confirmLabel: t('确认导入', 'Import Now') }
      );
    };
  }
`;
