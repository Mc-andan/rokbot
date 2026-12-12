export const ADMIN_SCRIPTS = `
(function () {
  var THEME_KEY = 'rokbot_admin_theme';
  var LANG_KEY = 'rokbot_admin_lang';
  var NAV_KEY = 'rokbot_admin_page';

  var BUILTIN_CONNECTOR_CATALOG = [
    { id: 'mcp-filesystem', name: 'Filesystem MCP', nameZh: '本地文件系统 MCP', category: 'local', transport: 'stdio', authType: 'none', description: 'Read, write, list and search files inside jailed workspace root.', descriptionZh: '在安全沙箱工作区内读写、列出和检索本地文件。', tools: ['fs_list_dir', 'fs_read_file', 'fs_write_file', 'fs_search'], configHint: 'rootDir' },
    { id: 'mcp-git', name: 'Git MCP', nameZh: 'Git 仓库 MCP', category: 'local', transport: 'stdio', authType: 'none', description: 'Inspect git status, commit history and diffs safely.', descriptionZh: '安全查看 Git 状态、提交日志与代码差异。', tools: ['git_status', 'git_log', 'git_diff'], configHint: 'repoDir' },
    { id: 'mcp-sqlite', name: 'SQLite MCP', nameZh: 'SQLite 数据库 MCP', category: 'local', transport: 'stdio', authType: 'none', description: 'List tables and run read-only SQLite queries.', descriptionZh: '列出数据表并执行只读 SQLite 查询。', tools: ['sqlite_list_tables', 'sqlite_query'], configHint: 'dbPath' },
    { id: 'mcp-fetch', name: 'Web Fetch MCP', nameZh: '网页抓取 MCP', category: 'local', transport: 'stdio', authType: 'none', description: 'Fetch HTTP web pages with built-in SSRF protection.', descriptionZh: '抓取网页内容并内置 SSRF 内网防护。', tools: ['http_fetch'], configHint: 'allowLocalhost' },
    { id: 'gmail', name: 'Gmail', nameZh: 'Gmail 邮件', category: 'office', transport: 'oauth', authType: 'oauth', description: 'Search, read, draft and send emails.', descriptionZh: '检索、阅读、起草与发送邮件。', tools: ['gmail_search', 'gmail_read', 'gmail_send'] },
    { id: 'google-calendar', name: 'Google Calendar', nameZh: 'Google 日历', category: 'office', transport: 'oauth', authType: 'oauth', description: 'List events, check availability and schedule meetings.', descriptionZh: '查看日程、空闲时段与创建会议。', tools: ['gcal_list_events', 'gcal_create_event'] },
    { id: 'google-drive', name: 'Google Drive', nameZh: 'Google 云端硬盘', category: 'office', transport: 'oauth', authType: 'oauth', description: 'Search and read files in Google Drive.', descriptionZh: '检索并读取 Google Drive 文档与文件。', tools: ['gdrive_search', 'gdrive_read'] },
    { id: 'google-docs', name: 'Google Docs', nameZh: 'Google 文档', category: 'office', transport: 'oauth', authType: 'oauth', description: 'Read and append collaborative Google Docs.', descriptionZh: '读取并协作编辑 Google 文档。', tools: ['gdocs_get', 'gdocs_append'] },
    { id: 'google-sheets', name: 'Google Sheets', nameZh: 'Google 表格', category: 'office', transport: 'oauth', authType: 'oauth', description: 'Query ranges and update spreadsheet cells.', descriptionZh: '读取与更新电子表格数据。', tools: ['gsheets_read', 'gsheets_write'] },
    { id: 'outlook-mail', name: 'Outlook Mail', nameZh: 'Outlook 邮箱', category: 'office', transport: 'oauth', authType: 'oauth', description: 'Microsoft 365 inbox read and compose.', descriptionZh: '读取并回复 Microsoft 365 邮件。', tools: ['outlook_list', 'outlook_send'] },
    { id: 'outlook-calendar', name: 'Outlook Calendar', nameZh: 'Outlook 日历', category: 'office', transport: 'oauth', authType: 'oauth', description: 'Manage Microsoft 365 calendar events.', descriptionZh: '管理 Microsoft 365 会议与日程。', tools: ['outlook_events', 'outlook_create_event'] },
    { id: 'notion', name: 'Notion', nameZh: 'Notion 知识库', category: 'office', transport: 'oauth', authType: 'oauth', description: 'Query Notion databases and update workspace pages.', descriptionZh: '检索 Notion 数据库并更新页面。', tools: ['notion_search', 'notion_page_read', 'notion_page_create'] },
    { id: 'slack', name: 'Slack', nameZh: 'Slack 协作', category: 'comm', transport: 'oauth', authType: 'oauth', description: 'Read channels, threads and post team updates.', descriptionZh: '读取频道消息并发送团队通知。', tools: ['slack_channels', 'slack_post_message'] },
    { id: 'discord', name: 'Discord', nameZh: 'Discord 社区', category: 'comm', transport: 'oauth', authType: 'oauth', description: 'Send and read Discord guild messages.', descriptionZh: '收发 Discord 服务器频道消息。', tools: ['discord_channels', 'discord_send'] },
    { id: 'telegram', name: 'Telegram', nameZh: 'Telegram 机器人', category: 'comm', transport: 'oauth', authType: 'api-key', description: 'Relay messages via Telegram Bot API.', descriptionZh: '通过 Telegram Bot API 收发消息。', tools: ['telegram_send', 'telegram_updates'] },
    { id: 'feishu', name: 'Feishu / Lark', nameZh: '飞书 / Lark', category: 'comm', transport: 'oauth', authType: 'oauth', description: 'Read Feishu docs, messages and approval cards.', descriptionZh: '接入飞书消息、文档与审批卡片。', tools: ['feishu_send', 'feishu_docs_read'] },
    { id: 'github', name: 'GitHub', nameZh: 'GitHub 代码平台', category: 'dev', transport: 'oauth', authType: 'oauth', description: 'Inspect repos, issues, pull requests and CI checks.', descriptionZh: '管理仓库、Issue、PR 与 CI 状态。', tools: ['github_repos', 'github_issues', 'github_prs'] },
    { id: 'linear', name: 'Linear', nameZh: 'Linear 项目追踪', category: 'dev', transport: 'oauth', authType: 'oauth', description: 'Create and triage Linear issues and cycles.', descriptionZh: '创建与追踪 Linear 任务与迭代。', tools: ['linear_issues', 'linear_create_issue'] },
    { id: 'jira', name: 'Jira', nameZh: 'Atlassian Jira', category: 'dev', transport: 'oauth', authType: 'oauth', description: 'Query sprints, tickets and workflow transitions.', descriptionZh: '查询 Jira 工单、Sprint 与流转状态。', tools: ['jira_search', 'jira_update'] },
    { id: 'sentry', name: 'Sentry', nameZh: 'Sentry 错误监控', category: 'dev', transport: 'oauth', authType: 'api-key', description: 'Inspect production error traces and release health.', descriptionZh: '排查线上异常堆栈与版本健康度。', tools: ['sentry_issues', 'sentry_events'] },
    { id: 'postgresql', name: 'PostgreSQL', nameZh: 'PostgreSQL 数据库', category: 'data', transport: 'stdio', authType: 'api-key', description: 'Inspect schemas and execute read-only SQL.', descriptionZh: '查看表结构并执行只读 SQL 分析。', tools: ['pg_tables', 'pg_query'] },
    { id: 'duckdb', name: 'DuckDB', nameZh: 'DuckDB 分析引擎', category: 'data', transport: 'stdio', authType: 'none', description: 'Analyze Parquet/CSV datasets locally.', descriptionZh: '本地高性能分析 Parquet / CSV 数据集。', tools: ['duckdb_query'] },
    { id: 'hubspot', name: 'HubSpot', nameZh: 'HubSpot CRM', category: 'sales', transport: 'oauth', authType: 'oauth', description: 'Sync contacts, deals and pipeline stages.', descriptionZh: '同步联系人、商机与销售管道。', tools: ['hubspot_contacts', 'hubspot_deals'] },
    { id: 'salesforce', name: 'Salesforce', nameZh: 'Salesforce CRM', category: 'sales', transport: 'oauth', authType: 'oauth', description: 'Query SOQL records and customer accounts.', descriptionZh: '查询客户档案与 SOQL 商机记录。', tools: ['sf_query', 'sf_accounts'] },
    { id: 'stripe', name: 'Stripe', nameZh: 'Stripe 支付财务', category: 'finance', transport: 'oauth', authType: 'api-key', description: 'Inspect invoices, payouts and subscriptions.', descriptionZh: '查询账单、结算与订阅状态。', tools: ['stripe_invoices', 'stripe_customers'] },
    { id: 'figma', name: 'Figma', nameZh: 'Figma 设计协作', category: 'design', transport: 'oauth', authType: 'oauth', description: 'Read Figma frames, tokens and comments.', descriptionZh: '读取 Figma 设计稿节点、变量与评论。', tools: ['figma_file', 'figma_comments'] }
  ];

  var PROVIDER_PRESETS = [
    { id: 'openai', label: 'OpenAI', apiFormat: 'openai', baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4o' },
    { id: 'anthropic', label: 'Anthropic', apiFormat: 'anthropic', baseUrl: 'https://api.anthropic.com', defaultModel: 'claude-sonnet-4-20250514' },
    { id: 'deepseek', label: 'DeepSeek', apiFormat: 'openai', baseUrl: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat' },
    { id: 'openrouter', label: 'OpenRouter', apiFormat: 'openai', baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'anthropic/claude-3.5-sonnet' },
    { id: 'ollama', label: 'Ollama', apiFormat: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', defaultModel: 'qwen2.5:14b' },
    { id: 'custom', label: 'Custom', apiFormat: 'openai', baseUrl: '', defaultModel: 'gpt-4o-mini' }
  ];

  var SCENARIOS = [
    { key: 'suggestions', zh: '输入框建议', en: 'Input suggestions' },
    { key: 'compaction', zh: '上下文压缩', en: 'Context compaction' },
    { key: 'memory', zh: '记忆提取', en: 'Memory extraction' },
    { key: 'autoReview', zh: '自动审核', en: 'Auto review' },
    { key: 'subagent', zh: '子 Agent 执行', en: 'Subagent execution' },
    { key: 'automation', zh: '定时任务', en: 'Automations' }
  ];

  var BOT_STYLES = [
    { id: 'orb', zh: '流体光球 (官方默认)', en: 'Fluid Orb (Official Default)', accent: '#06B6D4' },
    { id: 'chassis', zh: '机甲灵偶', en: 'Mecha Chassis', accent: '#2563EB' },
    { id: 'antenna', zh: '双天线波波', en: 'Twin Antenna', accent: '#7C3AED' },
    { id: 'visor', zh: '赛博护目镜', en: 'Cyber Visor', accent: '#F97316' },
    { id: 'pixel', zh: '像素精灵', en: 'Pixel Sprite', accent: '#10B981' }
  ];

  var CATEGORY_LABELS = [
    { id: 'all', zh: '全部', en: 'All' },
    { id: 'office', zh: '办公效率', en: 'Office' },
    { id: 'comm', zh: '即时通讯', en: 'Comm' },
    { id: 'dev', zh: '研发工具', en: 'Dev' },
    { id: 'data', zh: '数据分析', en: 'Data' },
    { id: 'sales', zh: '销售 CRM', en: 'Sales' },
    { id: 'finance', zh: '财务支付', en: 'Finance' },
    { id: 'design', zh: '设计协作', en: 'Design' },
    { id: 'local', zh: '本地 MCP', en: 'Local MCP' },
    { id: 'custom', zh: '自定义', en: 'Custom' }
  ];

  var state = {
    lang: (localStorage.getItem(LANG_KEY) === 'en') ? 'en' : 'zh',
    theme: localStorage.getItem(THEME_KEY) || 'auto',
    page: localStorage.getItem(NAV_KEY) || 'overview',
    authenticated: false,
    initialized: true,
    user: null,
    status: { hostVersion: '0.1.0-native', demoLlm: true },
    showLoginPw: false,
    overviewRange: 'today',
    chartGranularity: 'hour',
    overview: null,
    modelResp: null,
    routingLog: [],
    routingLogOpen: false,
    profileTestResults: {},
    mediaConfig: null,
    connectors: [],
    connectorCatalog: BUILTIN_CONNECTOR_CATALOG,
    connectorCategory: 'all',
    connectorSearch: '',
    computers: [],
    pairingKeys: [],
    devices: [],
    latestCode: null,
    latestCodeExpiresAtMs: 0,
    autoApprove: { enabled: false, rules: [], audit: [] },
    users: [],
    diagnostics: null,
    boxes: [],
    webhooks: [],
    sidebarOpen: false,
    countdownTimer: null
  };

  function t(zh, en) {
    return state.lang === 'en' ? en : zh;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function effectiveTheme() {
    if (state.theme === 'dark' || state.theme === 'light') return state.theme;
    return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  }

  function applyTheme(next) {
    if (next) {
      state.theme = next;
      try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
    }
    var resolved = effectiveTheme();
    document.documentElement.setAttribute('data-theme', resolved);
    document.documentElement.style.colorScheme = resolved;
    document.documentElement.style.background = resolved === 'dark' ? '#141414' : '#FCFCFC';
  }

  function toggleTheme() {
    var cur = effectiveTheme();
    applyTheme(cur === 'dark' ? 'light' : 'dark');
    render();
  }

  function toggleLang() {
    state.lang = state.lang === 'zh' ? 'en' : 'zh';
    try { localStorage.setItem(LANG_KEY, state.lang); } catch (e) {}
    render();
  }

  function toast(msg, kind) {
    var host = document.getElementById('toastHost');
    if (!host) return;
    var el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3200);
  }

  function switchHtml(id, checked, dataAttr) {
    return (
      '<label class="rok-switch">' +
      '<input type="checkbox" ' + (id ? 'id="' + esc(id) + '" ' : '') + (dataAttr || '') + (checked ? ' checked' : '') + ' />' +
      '<span class="rok-switch-track"><span class="rok-switch-thumb"></span></span>' +
      '</label>'
    );
  }

  function fmtTokens(n) {
    n = Number(n || 0);
    if (state.lang === 'zh') {
      if (n >= 100000000) return (n / 100000000).toFixed(2) + ' 亿';
      if (n >= 10000) return (n / 10000).toFixed(1) + ' 万';
      return n.toLocaleString();
    }
    if (n >= 1000000) return (n / 1000000).toFixed(2) + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
    return n.toLocaleString();
  }

  function fmtUptime(sec) {
    sec = Math.max(0, Number(sec || 0));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = Math.floor(sec % 60);
    if (h > 0) return h + 'h ' + m + 'm';
    if (m > 0) return m + 'm ' + s + 's';
    return s + 's';
  }

  function fmtTime(ms) {
    if (!ms) return '-';
    try { return new Date(ms).toLocaleString(); } catch (e) { return String(ms); }
  }

  async function reqJson(fullPath, opts) {
    opts = opts || {};
    var res = await fetch(fullPath, {
      credentials: 'same-origin',
      headers: Object.assign(
        { 'Content-Type': 'application/json', 'x-rokbot-csrf': '1' },
        opts.headers || {}
      ),
      method: opts.method || 'GET',
      body: opts.body
    });
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) {
      var err = new Error(data.error || data.message || ('HTTP ' + res.status));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function api(sub, opts) {
    return reqJson('/admin/api' + sub, opts);
  }

  function localApi(sub, opts) {
    return reqJson('/local' + sub, opts);
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        var ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      toast(t('已复制到剪贴板', 'Copied to clipboard'), 'success');
    } catch (e) {
      toast(t('复制失败', 'Copy failed'), 'danger');
    }
  }

  function openModal(title, bodyHtml, onMount) {
    var root = document.getElementById('modalRoot');
    if (!root) return;
    root.innerHTML =
      '<div class="modal-backdrop" id="modalBackdrop">' +
      '<div class="modal-card" role="dialog" aria-modal="true">' +
      '<div class="row" style="margin-bottom:14px">' +
      '<strong style="font-size:16px">' + esc(title) + '</strong>' +
      '<span class="spacer"></span>' +
      '<button type="button" class="btn btn-ghost btn-sm" id="modalCloseBtn">&times;</button>' +
      '</div>' +
      '<div id="modalBody">' + bodyHtml + '</div>' +
      '</div>' +
      '</div>';
    root.classList.remove('hidden');
    var close = function () {
      root.classList.add('hidden');
      root.innerHTML = '';
    };
    document.getElementById('modalCloseBtn').onclick = close;
    document.getElementById('modalBackdrop').onclick = function (e) {
      if (e.target && e.target.id === 'modalBackdrop') close();
    };
    if (onMount) onMount(close);
  }

  async function boot() {
    try {
      var results = await Promise.all([
        api('/session'),
        api('/status').catch(function () { return { hostVersion: '0.1.0-native', demoLlm: true }; })
      ]);
      var sess = results[0];
      state.initialized = sess.initialized !== false;
      state.authenticated = Boolean(sess.authenticated);
      state.user = sess.user || null;
      state.status = results[1] || state.status;
    } catch (e) {
      state.authenticated = false;
    }
    render();
    if (state.authenticated) {
      await loadPageData(state.page);
    }
  }

  async function loadPageData(page) {
    try {
      if (page === 'overview') {
        await loadOverview();
      } else if (page === 'models') {
        await loadModels();
      } else if (page === 'media') {
        await loadMedia();
      } else if (page === 'connectors') {
        await loadConnectors();
      } else if (page === 'devices') {
        await loadDevices();
      } else if (page === 'audit') {
        await loadAudit();
      } else if (page === 'users') {
        await loadUsers();
      } else if (page === 'diagnostics') {
        await loadDiagnostics();
      }
    } catch (e) {
      toast(e.message || 'Load failed', 'danger');
    }
    render();
  }

  async function loadOverview() {
    try {
      var ov = await api('/overview?range=' + encodeURIComponent(state.overviewRange));
      state.overview = ov;
      return;
    } catch (e) {
      if (e.status && e.status !== 404) throw e;
    }
    // Graceful fallback if /admin/api/overview is not registered yet
    var res = await Promise.all([
      api('/diagnostics').catch(function () { return {}; }),
      api('/agents').catch(function () { return { agents: [] }; }),
      api('/devices').catch(function () { return { devices: [] }; }),
      api('/boxes').catch(function () { return { boxes: [] }; }),
      localApi('/computers').catch(function () { return { computers: [] }; })
    ]);
    state.overview = {
      diagnostics: res[0],
      agents: res[1].agents || [],
      devices: res[2].devices || [],
      boxes: res[3].boxes || [],
      computers: res[4].computers || [],
      kpis: {
        today: { totalTokens: 0, requests: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0 },
        days7: { totalTokens: 0, requests: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0 },
        days30: { totalTokens: 0, requests: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0 }
      },
      hourly: [],
      daily: [],
      byModel: []
    };
  }

  async function loadModels() {
    var r = await api('/model');
    state.modelResp = r;
    if (state.routingLogOpen) {
      var logRes = await api('/model/routing-log').catch(function () { return { entries: [] }; });
      state.routingLog = logRes.entries || [];
    }
  }

  async function loadMedia() {
    try {
      state.mediaConfig = await api('/media-config');
    } catch (e) {
      var settings = await api('/tenant-settings').catch(function () { return {}; });
      state.mediaConfig = settings.mediaConfig || {
        realtimeVoice: { enabled: false, baseUrl: '', apiKey: '', model: 'gpt-4o-realtime-preview', voice: 'alloy' },
        stt: { enabled: false, baseUrl: '', apiKey: '', model: 'whisper-1' },
        tts: { enabled: false, baseUrl: '', apiKey: '', model: 'tts-1', voice: 'alloy' },
        imageGen: { enabled: false, baseUrl: '', apiKey: '', model: 'gpt-image-1' },
        webSearch: { enabled: false, provider: 'tavily', apiKey: '', maxResults: 5 }
      };
    }
  }

  async function loadConnectors() {
    var res = await Promise.all([
      api('/connectors').catch(function () { return localApi('/connectors').catch(function () { return { connectors: [] }; }); }),
      api('/connectors/catalog').catch(function () { return localApi('/connectors/catalog').catch(function () { return { catalog: [] }; }); }),
      localApi('/computers').catch(function () { return api('/boxes').catch(function () { return { computers: [] }; }); })
    ]);
    state.connectors = res[0].connectors || res[0].items || [];
    var srvCatalog = res[1].catalog || res[1].items || [];
    if (srvCatalog.length > 0) {
      var byId = {};
      BUILTIN_CONNECTOR_CATALOG.forEach(function (c) { byId[c.id] = c; });
      srvCatalog.forEach(function (c) { byId[c.id] = Object.assign({}, byId[c.id] || {}, c); });
      state.connectorCatalog = Object.keys(byId).map(function (k) { return byId[k]; });
    }
    state.computers = res[2].computers || res[2].boxes || [];
  }

  async function loadDevices() {
    var res = await Promise.all([
      api('/pairing-keys'),
      api('/devices'),
      api('/users').catch(function () { return { users: [] }; })
    ]);
    state.pairingKeys = res[0].keys || [];
    state.devices = res[1].devices || [];
    state.users = res[2].users || [];
  }

  async function loadAudit() {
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
  }

  async function loadUsers() {
    var r = await api('/users');
    state.users = r.users || [];
  }

  async function loadDiagnostics() {
    var res = await Promise.all([
      api('/diagnostics'),
      api('/boxes').catch(function () { return { boxes: [] }; }),
      api('/webhooks').catch(function () { return { webhooks: [] }; }),
      localApi('/computers').catch(function () { return { computers: [] }; })
    ]);
    state.diagnostics = res[0];
    state.boxes = res[1].boxes || [];
    state.webhooks = res[2].webhooks || [];
    state.computers = res[3].computers || [];
  }

  function render() {
    var root = document.getElementById('app');
    if (!root) return;
    if (!state.authenticated) {
      root.innerHTML = renderLoginScreen();
      bindLoginEvents();
      return;
    }
    root.innerHTML = renderShell();
    bindShellEvents();
    bindPageEvents();
  }

  function renderLoginScreen() {
    var dark = effectiveTheme() === 'dark';
    var isSetup = !state.initialized;
    return (
      '<div class="auth-screen">' +
      '<div class="auth-topbar">' +
      '<button type="button" class="pill-btn" id="loginThemeBtn">' +
      RokBotSvg.icon(dark ? 'sun' : 'moon', 14) + '<span>' + (dark ? t('浅色', 'Light') : t('深色', 'Dark')) + '</span>' +
      '</button>' +
      '<button type="button" class="pill-btn" id="loginLangBtn">' +
      RokBotSvg.icon('globe', 14) + '<span>' + (state.lang === 'zh' ? 'EN' : '中文') + '</span>' +
      '</button>' +
      '</div>' +
      '<div class="auth-card">' +
      '<div class="auth-brand">' +
      RokBotSvg.livingLogo(68, 'login-logo', true) +
      '<h1>' + (isSetup ? t('初始化 RokBot Host', 'Set up RokBot Host') : t('RokBot Host 管理台', 'RokBot Host Admin')) + '</h1>' +
      '<p>' + (isSetup ? t('创建首个管理员账号以启用远程控制与设备配对', 'Create the first administrator account to manage bots & devices') : t('登录主机控制台管理模型、连接器与安全策略', 'Sign in to manage models, connectors & security')) + '</p>' +
      '</div>' +
      '<form id="authForm">' +
      '<div class="field-group">' +
      '<label class="field-label">' + t('用户名', 'Username') + '</label>' +
      '<input class="input" id="loginUsername" value="admin" autocomplete="username" required />' +
      '</div>' +
      (isSetup
        ? '<div class="field-group"><label class="field-label">' + t('显示名称', 'Display Name') + '</label>' +
          '<input class="input" id="loginDisplayName" value="Admin" required /></div>'
        : '') +
      '<div class="field-group">' +
      '<label class="field-label">' + t('密码', 'Password') + '</label>' +
      '<div class="input-wrap">' +
      '<input class="input" id="loginPassword" type="' + (state.showLoginPw ? 'text' : 'password') + '" placeholder="' + t('输入管理员密码', 'Enter password') + '" autocomplete="' + (isSetup ? 'new-password' : 'current-password') + '" style="padding-right:38px" required />' +
      '<button type="button" class="pw-toggle" id="toggleLoginPw" aria-label="Toggle password">' + RokBotSvg.icon(state.showLoginPw ? 'eyeOff' : 'eye', 16) + '</button>' +
      '</div>' +
      '</div>' +
      '<div id="authError" style="color:var(--danger);font-size:12.5px;min-height:18px;margin-bottom:8px"></div>' +
      '<button type="submit" class="btn" style="width:100%;height:40px">' + (isSetup ? t('完成初始化并登录', 'Complete Setup') : t('登录管理台', 'Sign In')) + '</button>' +
      '</form>' +
      '<div class="auth-footer">' +
      '<span class="badge">' + esc(state.status.hostVersion || '0.1.0-native') + '</span>' +
      '<a href="/web/" style="color:var(--blue-accent);font-weight:600">' + t('打开工作区 (/web/) →', 'Open Workspace (/web/) →') + '</a>' +
      '</div>' +
      '</div>' +
      '</div>'
    );
  }

  function bindLoginEvents() {
    var themeBtn = document.getElementById('loginThemeBtn');
    if (themeBtn) themeBtn.onclick = toggleTheme;
    var langBtn = document.getElementById('loginLangBtn');
    if (langBtn) langBtn.onclick = toggleLang;
    var pwBtn = document.getElementById('toggleLoginPw');
    if (pwBtn) pwBtn.onclick = function () {
      var pwEl = document.getElementById('loginPassword');
      var curVal = pwEl ? pwEl.value : '';
      state.showLoginPw = !state.showLoginPw;
      render();
      var nextEl = document.getElementById('loginPassword');
      if (nextEl) nextEl.value = curVal;
    };
    var form = document.getElementById('authForm');
    if (form) form.onsubmit = async function (e) {
      e.preventDefault();
      var errEl = document.getElementById('authError');
      if (errEl) errEl.textContent = '';
      var username = document.getElementById('loginUsername').value.trim();
      var password = document.getElementById('loginPassword').value;
      var dnEl = document.getElementById('loginDisplayName');
      var displayName = dnEl ? dnEl.value.trim() : 'Admin';
      try {
        await api(state.initialized ? '/login' : '/setup', {
          method: 'POST',
          body: JSON.stringify({ username: username, displayName: displayName, password: password })
        });
        await boot();
      } catch (err) {
        if (errEl) errEl.textContent = err.message || 'Auth failed';
      }
    };
  }

  function navGroups() {
    return [
      {
        label: t('概览', 'Overview'),
        items: [
          { id: 'overview', icon: 'overview', label: t('总览', 'Overview') }
        ]
      },
      {
        label: t('能力配置', 'Capabilities'),
        items: [
          { id: 'models', icon: 'models', label: t('模型与路由', 'Models & Routing') },
          { id: 'media', icon: 'media', label: t('语音与媒体', 'Voice & Media') },
          { id: 'connectors', icon: 'connectors', label: t('连接器与 CUA', 'Connectors & CUA') }
        ]
      },
      {
        label: t('安全与设备', 'Security & Devices'),
        items: [
          { id: 'devices', icon: 'devices', label: t('设备与配对', 'Devices & Pairing') },
          { id: 'audit', icon: 'audit', label: t('自动审批与审计', 'Auto-Approve & Audit') }
        ]
      },
      {
        label: t('租户与系统', 'Tenant & System'),
        items: [
          { id: 'users', icon: 'users', label: t('成员与权限', 'Users & Roles') },
          { id: 'diagnostics', icon: 'diagnostics', label: t('备份与诊断', 'Backup & Diagnostics') }
        ]
      }
    ];
  }

  function renderShell() {
    var dark = effectiveTheme() === 'dark';
    var groups = navGroups();
    var navHtml = groups.map(function (g) {
      return (
        '<div class="nav-group">' +
        '<div class="nav-group-label">' + esc(g.label) + '</div>' +
        g.items.map(function (it) {
          var cls = 'nav-item' + (state.page === it.id ? ' active' : '');
          return '<button type="button" class="' + cls + '" data-nav="' + esc(it.id) + '">' + RokBotSvg.icon(it.icon, 16) + '<span>' + esc(it.label) + '</span></button>';
        }).join('') +
        '</div>'
      );
    }).join('');

    var uname = (state.user && (state.user.displayName || state.user.username)) || 'Admin';
    var uInit = uname.slice(0, 1).toUpperCase();
    var demoBadge = state.status.demoLlm
      ? '<span class="badge badge-warning">Demo LLM</span>'
      : '<span class="badge badge-success">Real LLM</span>';

    return (
      '<div class="app-shell">' +
      '<aside class="sidebar' + (state.sidebarOpen ? ' open' : '') + '" id="sidebar">' +
      '<div class="sidebar-top">' +
      '<div class="brand-row">' +
      RokBotSvg.livingLogo(32, 'sb-logo', true) +
      '<div class="brand-title"><span>RokBot</span><span class="brand-subtitle">Host</span></div>' +
      '</div>' +
      '<a href="/web/" class="btn btn-ghost btn-sm" title="' + t('打开工作区', 'Open Web UI') + '">' + RokBotSvg.icon('external', 15) + '</a>' +
      '</div>' +
      '<nav class="sidebar-nav">' + navHtml + '</nav>' +
      '<div class="sidebar-bottom">' +
      '<div class="sidebar-controls">' +
      '<button type="button" class="pill-btn" id="sbThemeBtn" style="flex:1;justify-content:center">' + RokBotSvg.icon(dark ? 'sun' : 'moon', 13) + '<span>' + (dark ? t('浅色', 'Light') : t('深色', 'Dark')) + '</span></button>' +
      '<button type="button" class="pill-btn" id="sbLangBtn" style="flex:1;justify-content:center">' + RokBotSvg.icon('globe', 13) + '<span>' + (state.lang === 'zh' ? 'EN' : '中文') + '</span></button>' +
      '</div>' +
      '<div class="row" style="justify-content:space-between;gap:6px">' +
      '<span class="badge">' + esc(state.status.hostVersion || '0.1.0-native') + '</span>' +
      demoBadge +
      '</div>' +
      '<div class="user-strip">' +
      '<div class="user-meta">' +
      '<div class="user-avatar-dot">' + esc(uInit) + '</div>' +
      '<div style="min-width:0">' +
      '<div style="font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(uname) + '</div>' +
      '<div style="font-size:11px;color:var(--text-muted)">' + esc((state.user && state.user.role) || 'admin') + '</div>' +
      '</div>' +
      '</div>' +
      '<button type="button" class="btn btn-ghost btn-sm" id="logoutBtn" title="' + t('退出登录', 'Log out') + '">' + RokBotSvg.icon('logout', 15) + '</button>' +
      '</div>' +
      '</div>' +
      '</aside>' +
      '<div class="main-area">' +
      '<div class="mobile-header">' +
      '<button type="button" class="btn btn-ghost btn-sm" id="mobileMenuBtn">' + RokBotSvg.icon('menu', 18) + '</button>' +
      '<div class="brand-title"><span>RokBot</span><span class="brand-subtitle">Host</span></div>' +
      '<a href="/web/" class="btn btn-ghost btn-sm">' + RokBotSvg.icon('external', 16) + '</a>' +
      '</div>' +
      '<main class="page-container" id="pageContainer">' + renderActivePage() + '</main>' +
      '</div>' +
      '</div>'
    );
  }

  function bindShellEvents() {
    var navBtns = document.querySelectorAll('[data-nav]');
    for (var i = 0; i < navBtns.length; i++) {
      navBtns[i].onclick = function () {
        var next = this.getAttribute('data-nav');
        state.page = next;
        state.sidebarOpen = false;
        try { localStorage.setItem(NAV_KEY, next); } catch (e) {}
        render();
        loadPageData(next);
      };
    }
    var sbTheme = document.getElementById('sbThemeBtn');
    if (sbTheme) sbTheme.onclick = toggleTheme;
    var sbLang = document.getElementById('sbLangBtn');
    if (sbLang) sbLang.onclick = toggleLang;
    var mobileBtn = document.getElementById('mobileMenuBtn');
    if (mobileBtn) mobileBtn.onclick = function () {
      state.sidebarOpen = !state.sidebarOpen;
      var sb = document.getElementById('sidebar');
      if (sb) sb.classList.toggle('open', state.sidebarOpen);
    };
    var logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) logoutBtn.onclick = async function () {
      await api('/logout', { method: 'POST' });
      state.authenticated = false;
      state.user = null;
      render();
    };
  }

  function renderActivePage() {
    if (state.page === 'overview') return renderOverviewPage();
    if (state.page === 'models') return renderModelsPage();
    if (state.page === 'media') return renderMediaPage();
    if (state.page === 'connectors') return renderConnectorsPage();
    if (state.page === 'devices') return renderDevicesPage();
    if (state.page === 'audit') return renderAuditPage();
    if (state.page === 'users') return renderUsersPage();
    if (state.page === 'diagnostics') return renderDiagnosticsPage();
    return renderOverviewPage();
  }

  /* ========================== 1. OVERVIEW PAGE ========================== */
  function normKpi(raw) {
    raw = raw || {};
    return {
      totalTokens: Number(raw.totalTokens != null ? raw.totalTokens : (raw.total || 0)),
      inputTokens: Number(raw.inputTokens != null ? raw.inputTokens : (raw.input || 0)),
      outputTokens: Number(raw.outputTokens != null ? raw.outputTokens : (raw.output || 0)),
      cachedTokens: Number(raw.cachedTokens != null ? raw.cachedTokens : (raw.cached || 0)),
      requests: Number(raw.requests || 0),
      cacheHitRate: raw.cacheHitRate
    };
  }

  function renderOverviewPage() {
    var ov = state.overview || {};
    var tu = ov.tokenUsage || {};
    var agents = ov.agents || ov.bots || [];
    var runningAgents = agents.filter(function (a) { return a.isRunning; });
    var showAgents = runningAgents.length > 0 ? runningAgents : agents.slice(0, 6);
    var activeBotsCount = ov.activeBotsCount != null ? Number(ov.activeBotsCount) : runningAgents.length;
    var kpis = ov.kpis || {};
    var kToday = normKpi(tu.today || kpis.today || ov.today);
    var k7d = normKpi(tu.d7 || tu.days7 || kpis.days7 || kpis['7d']);
    var k30d = normKpi(tu.d30 || tu.days30 || kpis.days30 || kpis['30d']);
    var activeRangeKpi = state.overviewRange === '30d' ? k30d : (state.overviewRange === '7d' ? k7d : kToday);
    var cacheRate = activeRangeKpi.inputTokens > 0
      ? Math.round(((activeRangeKpi.cachedTokens || 0) / activeRangeKpi.inputTokens) * 100)
      : (activeRangeKpi.cacheHitRate != null ? Math.round(activeRangeKpi.cacheHitRate * 100) : 0);

    var headline = activeBotsCount > 0
      ? t(activeBotsCount + ' 个 Bot<br>正在工作', activeBotsCount + ' Bot(s)<br>Running')
      : t('一切就绪', 'All Systems<br>Ready');

    var botChipsHtml = showAgents.map(function (a) {
      var styleId = a.avatarStyle || 'orb';
      return (
        '<div class="bot-chip" title="' + esc(a.name) + ' (' + esc(styleId) + ')">' +
        RokBotSvg.botAvatar(styleId, a.avatarColor, 54) +
        '<span class="bot-chip-name">' + esc(a.name || a.id) + '</span>' +
        '</div>'
      );
    }).join('');

    var styleShowcaseHtml = BOT_STYLES.map(function (st) {
      return (
        '<div class="bot-chip" title="' + esc(t(st.zh, st.en)) + '">' +
        RokBotSvg.botAvatar(st.id, st.accent, 38) +
        '<span class="bot-chip-name" style="font-size:11px">' + esc(st.id) + '</span>' +
        '</div>'
      );
    }).join('');

    var devicesList = ov.devices || [];
    var activeDevicesCount = ov.devicesCount != null
      ? Number(ov.devicesCount)
      : (devicesList.filter(function (d) { return !d.revokedAtMs; }).length || (ov.diagnostics && ov.diagnostics.activeDevices) || 0);
    var computers = ov.computers || ov.boxes || [];
    var connectedDesktopsCount = ov.connectedDesktopsCount != null ? Number(ov.connectedDesktopsCount) : computers.length;
    var byModel = ov.byModel || tu.byModel || ov.modelShares || [];

    return (
      '<section data-page="overview">' +
      '<div class="hero-banner">' +
      '<div style="flex:1;min-width:260px">' +
      '<h1 class="hero-headline">' + headline + '</h1>' +
      '<p class="hero-sub">' + t('今天 ', 'Today ') + fmtTokens(kToday.totalTokens) + ' Token, ' + (kToday.requests || 0) + t(' 次请求', ' requests') + '</p>' +
      (botChipsHtml ? '<div class="bot-strip">' + botChipsHtml + '</div>' : '') +
      '<div class="row">' +
      '<button type="button" class="btn btn-pill" id="ovGenCodeBtn">' + t('生成 6 位配对码', 'Generate 6-Digit Code') + '</button>' +
      '<a href="/web/" class="btn btn-secondary btn-pill">' + t('打开工作区 (/web/) →', 'Open Workspace (/web/) →') + '</a>' +
      '</div>' +
      '<div id="ovQuickCode" class="hidden" style="margin-top:12px"></div>' +
      '</div>' +
      '<div style="flex-shrink:0">' + RokBotSvg.livingLogo(156, 'hero-logo', false) + '</div>' +
      '</div>' +

      '<div class="section-head" style="margin-top:4px">' +
      '<span class="section-title">' + t('按模型用量', 'Usage by Model') + '</span>' +
      '<div class="row" style="gap:6px">' +
      '<button type="button" class="pill-btn' + (state.overviewRange === 'today' ? ' active' : '') + '" data-ov-range="today">' + t('今天', 'Today') + '</button>' +
      '<button type="button" class="pill-btn' + (state.overviewRange === '7d' ? ' active' : '') + '" data-ov-range="7d">' + t('近 7 天', '7 Days') + '</button>' +
      '<button type="button" class="pill-btn' + (state.overviewRange === '30d' ? ' active' : '') + '" data-ov-range="30d">' + t('近 30 天', '30 Days') + '</button>' +
      '</div>' +
      '</div>' +

      '<div class="grid-3" style="margin-bottom:12px">' +
      '<div class="kpi-card"><div class="kpi-label">' + t('今日 Token', 'Today Tokens') + '</div><div class="kpi-value">' + fmtTokens(kToday.totalTokens) + '</div><div class="kpi-sub">' + (kToday.requests || 0) + t(' 次请求', ' requests') + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">' + t('近 7 天 Token', '7-Day Tokens') + '</div><div class="kpi-value">' + fmtTokens(k7d.totalTokens) + '</div><div class="kpi-sub">' + (k7d.requests || 0) + t(' 次请求', ' requests') + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">' + t('近 30 天 Token', '30-Day Tokens') + '</div><div class="kpi-value">' + fmtTokens(k30d.totalTokens) + '</div><div class="kpi-sub">' + (k30d.requests || 0) + t(' 次请求', ' requests') + '</div></div>' +
      '</div>' +

      '<div class="grid-5" style="margin-bottom:14px">' +
      '<div class="kpi-card"><div class="kpi-label">' + t('总 Token', 'Total Tokens') + '</div><div class="kpi-value">' + fmtTokens(activeRangeKpi.totalTokens) + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">' + t('请求数', 'Requests') + '</div><div class="kpi-value">' + (activeRangeKpi.requests || 0) + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">' + t('输入', 'Input') + '</div><div class="kpi-value">' + fmtTokens(activeRangeKpi.inputTokens) + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">' + t('输出', 'Output') + '</div><div class="kpi-value">' + fmtTokens(activeRangeKpi.outputTokens) + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">' + t('缓存命中率', 'Cache Hit') + '</div><div class="kpi-value">' + cacheRate + '%</div></div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:14px">' +
      '<div class="row" style="margin-bottom:12px">' +
      '<strong style="font-size:13.5px">' + (state.chartGranularity === 'hour' ? t('每小时 Token', 'Hourly Tokens') : t('每日 Token', 'Daily Tokens')) + '</strong>' +
      '<span class="spacer"></span>' +
      '<button type="button" class="pill-btn' + (state.chartGranularity === 'hour' ? ' active' : '') + '" data-gran="hour">' + t('按小时', 'Hourly') + '</button>' +
      '<button type="button" class="pill-btn' + (state.chartGranularity === 'day' ? ' active' : '') + '" data-gran="day">' + t('按天', 'Daily') + '</button>' +
      '</div>' +
      renderStackedBarChart(ov) +
      '</div>' +

      '<div class="card" style="margin-bottom:14px">' +
      '<div style="font-size:13.5px;font-weight:600;margin-bottom:10px">' + t('模型占比', 'Model Share Breakdown') + '</div>' +
      renderModelShareBars(byModel) +
      '</div>' +

      '<div class="grid-2">' +
      '<div class="card">' +
      '<div class="row" style="margin-bottom:8px">' +
      RokBotSvg.icon('desktop', 16) +
      '<strong>' + t('桌面 CUA 与执行节点', 'Desktop CUA & Nodes') + '</strong>' +
      '<span class="spacer"></span>' +
      '<span class="badge badge-success">' + t('cua-driver 已就绪', 'cua-driver Ready') + '</span>' +
      '</div>' +
      '<div style="font-size:13px;color:var(--text-secondary)">' +
      t('已连接桌面节点: ', 'Connected nodes: ') + '<strong>' + connectedDesktopsCount + '</strong>' +
      ' &middot; ' + t('Bot 灵动样式 (官方默认 orb #1)', 'Bot Living Styles (orb #1 default)') +
      '</div>' +
      '<div class="bot-strip" style="margin-top:12px;margin-bottom:0">' + styleShowcaseHtml + '</div>' +
      '</div>' +

      '<div class="card">' +
      '<div class="row" style="margin-bottom:8px">' +
      RokBotSvg.icon('devices', 16) +
      '<strong>' + t('已配对设备与安全', 'Paired Devices & Security') + '</strong>' +
      '<span class="spacer"></span>' +
      '<button type="button" class="btn btn-secondary btn-sm" id="ovGoDevices">' + t('管理设备', 'Manage') + '</button>' +
      '</div>' +
      '<div style="font-size:28px;font-weight:700;margin:6px 0">' + activeDevicesCount + '</div>' +
      '<div style="font-size:13px;color:var(--text-secondary)">' +
      t('活跃会话设备数 · 共 ', 'Active paired devices · ') + agents.length + t(' 个 Bot/群组', ' Bots & Groups') +
      '</div>' +
      '</div>' +
      '</div>' +
      '</section>'
    );
  }

  function renderStackedBarChart(ov) {
    var palette = ['#2563EB', '#EA580C', '#06B6D4', '#7C3AED', '#10B981'];
    var tu = ov.tokenUsage || {};
    var buckets = state.chartGranularity === 'day'
      ? (tu.dailyBuckets || ov.daily || ov.dailyBuckets || [])
      : (tu.hourlyBuckets || ov.hourly || ov.hourlyBuckets || ov.buckets || []);
    var hasAny = buckets && buckets.some(function (b) { return Number(b.total || b.totalTokens || 0) > 0; });
    if (!buckets || buckets.length === 0 || !hasAny) {
      return '<div style="padding:30px 12px;text-align:center;color:var(--text-muted);font-size:13px">' + t('暂无用量桶数据，发送对话后将自动汇总展示', 'No token usage buckets yet. Start a chat to populate analytics.') + '</div>';
    }
    var maxTotal = 10;
    buckets.forEach(function (b) {
      var tot = Number(b.total || b.totalTokens || 0);
      if (tot > maxTotal) maxTotal = tot;
    });
    var w = 780, h = 210, padL = 48, padR = 16, padT = 14, padB = 28;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;
    var step = plotW / Math.max(1, buckets.length);
    var barW = Math.min(22, Math.max(6, step * 0.62));

    var gridSvg = '';
    for (var g = 0; g <= 3; g++) {
      var gy = padT + (plotH * g) / 3;
      var val = Math.round((maxTotal * (3 - g)) / 3);
      gridSvg += '<line x1="' + padL + '" y1="' + gy + '" x2="' + (w - padR) + '" y2="' + gy + '" stroke="var(--border-subtle)" stroke-width="1"/>';
      gridSvg += '<text x="' + (padL - 8) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="10.5" fill="var(--text-muted)">' + esc(fmtTokens(val)) + '</text>';
    }

    var modelIndex = {};
    var modelCounter = 0;
    var barsSvg = '';
    buckets.forEach(function (b, idx) {
      var cx = padL + idx * step + (step - barW) / 2;
      var models = b.models || [];
      if (models.length === 0 && (b.total || b.totalTokens || 0) > 0) {
        models = [{ model: 'default', total: b.total || b.totalTokens || 0 }];
      }
      var curY = padT + plotH;
      models.forEach(function (m) {
        var key = m.model || 'default';
        if (modelIndex[key] == null) modelIndex[key] = modelCounter++;
        var color = palette[modelIndex[key] % palette.length];
        var mVal = Number(m.total || m.totalTokens || 0);
        var bh = maxTotal > 0 ? Math.max(2, (mVal / maxTotal) * plotH) : 0;
        curY -= bh;
        barsSvg += '<rect x="' + cx.toFixed(1) + '" y="' + curY.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="3" fill="' + color + '"><title>' + esc(b.label || b.start || '') + ' · ' + esc(key) + ': ' + fmtTokens(mVal) + '</title></rect>';
      });

      var showLabel = buckets.length <= 12 || idx % Math.ceil(buckets.length / 10) === 0;
      if (showLabel) {
        var lbl = b.label || String(b.start || '').slice(11, 16) || String(b.start || '').slice(5, 10) || String(idx);
        barsSvg += '<text x="' + (cx + barW / 2).toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle" font-size="10.5" fill="var(--text-muted)">' + esc(lbl) + '</text>';
      }
    });

    return (
      '<div class="chart-wrap">' +
      '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" style="min-width:480px;display:block">' +
      gridSvg + barsSvg +
      '</svg>' +
      '</div>'
    );
  }

  function renderModelShareBars(items) {
    if (!items || items.length === 0) {
      return '<div style="color:var(--text-muted);font-size:13px">' + t('暂无模型分布统计', 'No model distribution data yet.') + '</div>';
    }
    var palette = ['#2563EB', '#EA580C', '#06B6D4', '#7C3AED', '#10B981'];
    var totalAll = items.reduce(function (acc, it) { return acc + Number(it.totalTokens || it.total || 0); }, 0) || 1;
    return items.map(function (it, idx) {
      var color = palette[idx % palette.length];
      var tok = Number(it.totalTokens || it.total || 0);
      var pct = it.share != null ? Math.round(Number(it.share) * 100) : Math.round((tok / totalAll) * 100);
      return (
        '<div class="share-row">' +
        '<div class="row" style="gap:8px;flex-wrap:nowrap;overflow:hidden">' +
        '<span style="width:9px;height:9px;border-radius:3px;background:' + color + ';flex-shrink:0"></span>' +
        '<span class="mono" style="font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(it.model || it.key || 'unknown') + '</span>' +
        '</div>' +
        '<div class="share-track"><div class="share-fill" style="width:' + Math.max(2, pct) + '%;background:' + color + '"></div></div>' +
        '<div style="text-align:right;font-size:12.5px;color:var(--text-secondary)"><strong>' + pct + '%</strong> · ' + fmtTokens(tok) + '</div>' +
        '</div>'
      );
    }).join('');
  }

  /* ========================== 2. MODELS PAGE ========================== */
  function renderModelsPage() {
    var resp = state.modelResp;
    if (!resp || !resp.config) {
      return '<section data-page="models"><h1 class="page-title">' + t('对话模型与路由', 'Models & Routing') + '</h1><div class="card">' + t('加载中...', 'Loading...') + '</div></section>';
    }
    var cfg = resp.config;
    var providers = cfg.providers || [];
    var profiles = cfg.profiles || [];
    var defRoute = cfg.defaultRoute || { profileId: (profiles[0] && profiles[0].id) || '', effort: 'default', fallbacks: [] };
    var scRoutes = cfg.scenarioRoutes || {};

    var providersHtml = providers.map(function (p) {
      var pCount = profiles.filter(function (pr) { return pr.providerId === p.id; }).length;
      var isDemo = p.baseUrl === 'demo://local';
      var statusBadge = isDemo
        ? '<span class="badge badge-info">Demo</span>'
        : (p.hasApiKey ? '<span class="badge badge-success">' + t('已配置', 'Configured') + '</span>' : '<span class="badge badge-warning">' + t('未设 Key', 'No Key') + '</span>');
      return (
        '<div class="list-row">' +
        '<div class="row" style="gap:12px;min-width:0">' +
        '<div class="icon-tile">' + RokBotSvg.icon('models', 16) + '</div>' +
        '<div style="min-width:0">' +
        '<div class="row" style="gap:6px"><strong>' + esc(p.name) + '</strong><span class="badge">' + esc(p.apiFormat) + '</span>' + statusBadge + '</div>' +
        '<div class="mono" style="font-size:12px;color:var(--text-secondary);overflow:hidden;text-overflow:ellipsis">' + esc(p.baseUrl) + '</div>' +
        '<div style="font-size:12px;color:var(--text-muted)">' + pCount + t(' 个模型档案', ' profile(s)') + '</div>' +
        '</div>' +
        '</div>' +
        '<div class="row" style="gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-sync-provider="' + esc(p.id) + '">' + t('同步模型列表', 'Sync Models') + '</button>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-edit-provider="' + esc(p.id) + '">' + t('编辑', 'Edit') + '</button>' +
        (providers.length > 1 ? '<button type="button" class="btn btn-danger btn-sm" data-del-provider="' + esc(p.id) + '">' + t('删除', 'Delete') + '</button>' : '') +
        '</div>' +
        '</div>'
      );
    }).join('');

    var profilesHtml = profiles.map(function (pr) {
      var prov = providers.find(function (p) { return p.id === pr.providerId; });
      var isDefault = defRoute && defRoute.profileId === pr.id;
      var testRes = state.profileTestResults[pr.id];
      var testBadge = '';
      if (testRes) {
        testBadge = testRes.ok
          ? '<div style="margin-top:6px"><span class="badge badge-success">' + esc(String(testRes.latencyMs || 0)) + 'ms</span> <span style="font-size:12px;color:var(--text-secondary)">' + esc((testRes.replyPreview || testRes.reply || 'OK').slice(0, 72)) + '</span></div>'
          : '<div style="margin-top:6px"><span class="badge badge-danger">' + t('连接失败', 'Failed') + '</span> <span style="font-size:12px;color:var(--danger)">' + esc(testRes.error || 'Error') + '</span></div>';
      }
      var ctxStr = t('上下文 ', 'Context ') + Math.round((pr.contextWindowTokens || 128000) / 1000) + 'K · ' + t('摘要 ', 'Summary ') + Math.round((pr.summaryThresholdTokens || 96000) / 1000) + 'K';
      return (
        '<div class="list-row">' +
        '<div class="row" style="gap:12px;min-width:0;flex:1">' +
        '<div class="icon-tile">' + RokBotSvg.icon('models', 16) + '</div>' +
        '<div style="min-width:0;flex:1">' +
        '<div class="row" style="gap:6px"><strong>' + esc(pr.name) + '</strong><span class="badge mono">' + esc(pr.model) + '</span>' + (isDefault ? '<span class="badge badge-info">' + t('默认主模型', 'Default') + '</span>' : '') + '</div>' +
        '<div style="font-size:12px;color:var(--text-secondary)">' + esc(prov ? prov.name : pr.providerId) + ' · ' + ctxStr + '</div>' +
        testBadge +
        '</div>' +
        '</div>' +
        '<div class="row" style="gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-test-profile="' + esc(pr.id) + '">' + t('测试连通性', 'Test') + '</button>' +
        (!isDefault ? '<button type="button" class="btn btn-secondary btn-sm" data-default-profile="' + esc(pr.id) + '">' + t('设为默认', 'Set Default') + '</button>' : '') +
        (profiles.length > 1 ? '<button type="button" class="btn btn-danger btn-sm" data-del-profile="' + esc(pr.id) + '">' + t('删除', 'Delete') + '</button>' : '') +
        '</div>' +
        '</div>'
      );
    }).join('');

    var profileOpts = function (selectedId) {
      return profiles.map(function (pr) {
        return '<option value="' + esc(pr.id) + '"' + (pr.id === selectedId ? ' selected' : '') + '>' + esc(pr.name + ' · ' + pr.model) + '</option>';
      }).join('');
    };
    var effortOpts = function (selectedEffort) {
      return ['default', 'low', 'medium', 'high'].map(function (ef) {
        return '<option value="' + ef + '"' + (ef === (selectedEffort || 'default') ? ' selected' : '') + '>' + ef + '</option>';
      }).join('');
    };

    var fallbacksHtml = (defRoute.fallbacks || []).map(function (fb, idx) {
      return (
        '<div class="row" style="margin-top:10px">' +
        '<span style="width:92px;font-size:13px;color:var(--text-secondary)">' + t('备用模型 ', 'Fallback ') + (idx + 1) + '</span>' +
        '<select class="select" style="flex:1;min-width:180px" data-fb-profile="' + idx + '">' + profileOpts(fb.profileId) + '</select>' +
        '<select class="select" style="width:120px" data-fb-effort="' + idx + '">' + effortOpts(fb.effort) + '</select>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-del-fb="' + idx + '">&times;</button>' +
        '</div>'
      );
    }).join('');

    var scenariosHtml = SCENARIOS.map(function (sc) {
      var cur = scRoutes[sc.key] || { profileId: '', effort: 'default' };
      return (
        '<div class="row" style="padding:8px 0;border-bottom:1px solid var(--border-subtle)">' +
        '<span style="width:150px;font-size:13px;font-weight:500">' + esc(t(sc.zh, sc.en)) + '</span>' +
        '<select class="select" style="flex:1;min-width:170px" data-sc-profile="' + esc(sc.key) + '">' +
        '<option value="">' + t('跟随默认路由', 'Follow Default Route') + '</option>' +
        profileOpts(cur.profileId) +
        '</select>' +
        '<select class="select" style="width:120px" data-sc-effort="' + esc(sc.key) + '">' + effortOpts(cur.effort) + '</select>' +
        '</div>'
      );
    }).join('');

    var logRows = state.routingLog.map(function (e) {
      return '<tr><td>' + esc(fmtTime(e.atMs)) + '</td><td class="mono">' + esc(e.agentId) + '</td><td>' + esc(e.scenario || 'chat') + '</td><td class="mono">' + esc(e.model) + '</td><td>' + esc(String(e.attempt || 1)) + '</td><td>' + (e.ok ? '<span class="badge badge-success">OK</span>' : '<span class="badge badge-danger">' + esc(e.error || 'ERR') + '</span>') + '</td></tr>';
    }).join('');

    return (
      '<section data-page="models">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('模型与路由', 'Models & Routing') + '</h1><p class="page-sub">' + t('管理上游供应商、同步模型目录、测试连通性与回退路由', 'Manage LLM providers, sync catalogs, test connectivity & fallback routing') + '</p></div>' +
      '<button type="button" class="btn" id="saveRoutingBtn">' + t('保存路由配置', 'Save Routing') + '</button>' +
      '</div>' +

      '<div class="section-head"><span class="section-title">' + t('模型服务', 'Model Providers') + '</span><button type="button" class="btn btn-secondary btn-sm" id="addProviderBtn">+ ' + t('添加服务', 'Add Provider') + '</button></div>' +
      '<div class="card-flush">' + providersHtml + '</div>' +

      '<div class="section-head"><span class="section-title">' + t('模型档案', 'Model Profiles') + '</span><button type="button" class="btn btn-secondary btn-sm" id="addProfileBtn">+ ' + t('添加档案', 'Add Profile') + '</button></div>' +
      '<div class="card-flush">' + profilesHtml + '</div>' +

      '<div class="section-head"><span class="section-title">' + t('默认路由', 'Default Route') + '</span></div>' +
      '<div class="card">' +
      '<div class="row">' +
      '<span style="width:92px;font-size:13px;font-weight:600">' + t('主模型', 'Primary') + '</span>' +
      '<select class="select" id="defRouteProfile" style="flex:1;min-width:180px">' + profileOpts(defRoute.profileId) + '</select>' +
      '<select class="select" id="defRouteEffort" style="width:120px">' + effortOpts(defRoute.effort) + '</select>' +
      '</div>' +
      fallbacksHtml +
      '<div class="row" style="margin-top:12px">' +
      '<span style="font-size:12px;color:var(--text-muted)">' + t('仅在主模型未输出任何内容时，才会按顺序尝试备用模型。', 'Fallbacks are tried in order only if the primary model emits no output.') + '</span>' +
      '<span class="spacer"></span>' +
      '<button type="button" class="btn btn-secondary btn-sm" id="addFallbackBtn">+ ' + t('添加备用模型', 'Add Fallback') + '</button>' +
      '</div>' +
      '</div>' +

      '<div class="section-head"><span class="section-title">' + t('6 大场景专用路由', '6 Scenario Routes') + '</span></div>' +
      '<div class="card">' + scenariosHtml + '</div>' +

      '<div class="section-head">' +
      '<span class="section-title">' + t('路由日志', 'Routing Log') + '</span>' +
      '<button type="button" class="btn btn-secondary btn-sm" id="toggleRoutingLogBtn">' + (state.routingLogOpen ? t('收起日志', 'Collapse Log') : t('展开日志', 'Show Routing Log')) + '</button>' +
      '</div>' +
      (state.routingLogOpen
        ? '<div class="card-flush table-wrap"><table><thead><tr><th>' + t('时间', 'Time') + '</th><th>Bot</th><th>' + t('场景', 'Scenario') + '</th><th>' + t('模型', 'Model') + '</th><th>' + t('尝试', 'Attempt') + '</th><th>' + t('状态', 'Status') + '</th></tr></thead><tbody>' + (logRows || '<tr><td colspan="6" style="color:var(--text-muted)">' + t('暂无路由记录', 'No routing logs yet') + '</td></tr>') + '</tbody></table></div>'
        : '') +
      '</section>'
    );
  }

  /* ========================== 3. VOICE & MEDIA PAGE ========================== */
  function renderMediaPage() {
    var mc = state.mediaConfig || {};
    var rv = mc.realtimeVoice || {};
    var stt = mc.stt || {};
    var tts = mc.tts || {};
    var img = mc.imageGen || {};
    var ws = mc.webSearch || {};

    return (
      '<section data-page="media">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('语音与媒体', 'Voice & Media') + '</h1><p class="page-sub">' + t('配置实时语音通话、STT/TTS 引擎、图像生成与联网搜索', 'Configure Realtime Voice, STT/TTS, Image Generation & Web Search') + '</p></div>' +
      '<button type="button" class="btn" id="saveMediaBtn">' + t('保存配置', 'Save Settings') + '</button>' +
      '</div>' +

      '<div class="grid-2">' +
      '<div class="card">' +
      '<div class="row" style="margin-bottom:14px"><strong>' + t('实时语音 (Realtime Voice)', 'Realtime Voice') + '</strong><span class="spacer"></span>' + switchHtml('mcRvEnabled', Boolean(rv.enabled)) + '</div>' +
      '<div class="field-group"><label class="field-label">' + t('WebSocket / API 地址', 'Base / WS URL') + '</label><input class="input" id="mcRvUrl" value="' + esc(rv.baseUrl || rv.websocketUrl || '') + '" placeholder="wss://api.openai.com/v1/realtime" /></div>' +
      '<div class="field-group"><label class="field-label">API Key</label><input class="input" id="mcRvKey" type="password" value="' + esc(rv.apiKey || '') + '" placeholder="' + (rv.hasApiKey ? t('已配置（留空保持不变）', 'Configured (leave blank to keep)') : 'sk-...') + '" /></div>' +
      '<div class="row"><div class="field-group" style="flex:1"><label class="field-label">' + t('模型', 'Model') + '</label><input class="input" id="mcRvModel" value="' + esc(rv.model || 'gpt-4o-realtime-preview') + '" /></div><div class="field-group" style="width:130px"><label class="field-label">' + t('音色', 'Voice') + '</label><input class="input" id="mcRvVoice" value="' + esc(rv.voice || 'alloy') + '" /></div></div>' +
      '</div>' +

      '<div class="card">' +
      '<div class="row" style="margin-bottom:14px"><strong>' + t('语音识别与合成 (STT / TTS)', 'STT / TTS') + '</strong><span class="spacer"></span>' + switchHtml('mcSttEnabled', Boolean(stt.enabled !== false)) + '</div>' +
      '<div class="field-group"><label class="field-label">STT ' + t('模型与地址', 'Model & Base URL') + '</label><div class="row"><input class="input" id="mcSttModel" style="width:140px" value="' + esc(stt.model || 'whisper-1') + '" /><input class="input" id="mcSttUrl" style="flex:1" value="' + esc(stt.baseUrl || '') + '" placeholder="https://api.openai.com/v1" /></div></div>' +
      '<div class="field-group"><label class="field-label">TTS ' + t('模型与音色', 'Model & Voice') + '</label><div class="row"><input class="input" id="mcTtsModel" style="flex:1" value="' + esc(tts.model || 'tts-1') + '" /><input class="input" id="mcTtsVoice" style="width:130px" value="' + esc(tts.voice || 'alloy') + '" /></div></div>' +
      '<div class="field-group"><label class="field-label">STT/TTS API Key</label><input class="input" id="mcTtsKey" type="password" value="' + esc(tts.apiKey || stt.apiKey || '') + '" placeholder="' + ((tts.hasApiKey || stt.hasApiKey) ? t('已配置', 'Configured') : 'sk-...') + '" /></div>' +
      '</div>' +

      '<div class="card">' +
      '<div class="row" style="margin-bottom:14px"><strong>' + t('图像生成 (Image Gen)', 'Image Generation') + '</strong><span class="spacer"></span>' + switchHtml('mcImgEnabled', Boolean(img.enabled)) + '</div>' +
      '<div class="field-group"><label class="field-label">' + t('接口地址', 'Base URL') + '</label><input class="input" id="mcImgUrl" value="' + esc(img.baseUrl || '') + '" placeholder="https://api.openai.com/v1" /></div>' +
      '<div class="field-group"><label class="field-label">API Key</label><input class="input" id="mcImgKey" type="password" value="' + esc(img.apiKey || '') + '" placeholder="' + (img.hasApiKey ? t('已配置', 'Configured') : 'sk-...') + '" /></div>' +
      '<div class="field-group"><label class="field-label">' + t('模型', 'Model') + '</label><input class="input" id="mcImgModel" value="' + esc(img.model || 'gpt-image-1') + '" /></div>' +
      '</div>' +

      '<div class="card">' +
      '<div class="row" style="margin-bottom:14px"><strong>' + t('联网搜索 (Web Search)', 'Web Search') + '</strong><span class="spacer"></span>' + switchHtml('mcWsEnabled', Boolean(ws.enabled)) + '</div>' +
      '<div class="field-group"><label class="field-label">' + t('搜索引擎', 'Provider') + '</label>' +
      '<select class="select" id="mcWsProvider">' +
      ['tavily', 'brave', 'serper', 'duckduckgo'].map(function (p) {
        return '<option value="' + p + '"' + ((ws.provider || 'tavily') === p ? ' selected' : '') + '>' + p + '</option>';
      }).join('') +
      '</select></div>' +
      '<div class="field-group"><label class="field-label">API Key</label><input class="input" id="mcWsKey" type="password" value="' + esc(ws.apiKey || '') + '" placeholder="' + (ws.hasApiKey ? t('已配置', 'Configured') : 'tvly-...') + '" /></div>' +
      '<div class="field-group"><label class="field-label">' + t('最大返回条数', 'Max Results') + '</label><input class="input" id="mcWsMax" type="number" min="1" max="20" value="' + esc(String(ws.maxResults || 5)) + '" /></div>' +
      '</div>' +
      '</div>' +
      '</section>'
    );
  }

  /* ========================== 4. CONNECTORS & CUA PAGE ========================== */
  function renderConnectorsPage() {
    var installedById = {};
    var customInstalled = [];
    (state.connectors || []).forEach(function (c) {
      var key = c.catalogId || c.id;
      installedById[key] = c;
      installedById[c.id] = c;
      var inCatalog = state.connectorCatalog.some(function (cat) { return cat.id === key || cat.id === c.id; });
      if (!inCatalog) customInstalled.push(c);
    });

    var cuaConn = installedById['cua-driver'];
    var cuaEnabled = cuaConn ? cuaConn.enabled !== false : true;
    var computers = state.computers || [];

    var filterPills = CATEGORY_LABELS.map(function (cat) {
      return '<button type="button" class="pill-btn' + (state.connectorCategory === cat.id ? ' active' : '') + '" data-conn-cat="' + esc(cat.id) + '">' + esc(t(cat.zh, cat.en)) + '</button>';
    }).join('');

    var q = (state.connectorSearch || '').trim().toLowerCase();
    var allItems = state.connectorCatalog.concat(customInstalled.map(function (c) {
      return { id: c.id, name: c.name, nameZh: c.name, category: c.category || 'custom', transport: c.kind || 'mcp-http', description: c.url || c.command || 'Custom MCP connector', descriptionZh: c.url || c.command || '自定义 MCP 连接器', tools: c.tools || [] };
    }));

    var filtered = allItems.filter(function (item) {
      if (item.id === 'cua-driver') return false;
      if (state.connectorCategory !== 'all' && (item.category || 'custom') !== state.connectorCategory) return false;
      if (q) {
        var hay = (item.id + ' ' + item.name + ' ' + (item.nameZh || '') + ' ' + (item.description || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var cardsHtml = filtered.map(function (item) {
      var inst = installedById[item.id];
      var enabled = inst ? Boolean(inst.enabled) : false;
      var disabledTools = (inst && inst.disabledTools) || [];
      var tools = (inst && inst.tools && inst.tools.length > 0) ? inst.tools : (item.tools || []);
      var statusBadge = inst
        ? (inst.status === 'connected' || enabled
            ? '<span class="badge badge-success">' + t('已启用', 'Active') + '</span>'
            : '<span class="badge">' + t('已安装', 'Installed') + '</span>')
        : '<span class="badge">' + esc(item.transport || 'mcp') + '</span>';

      var chipsHtml = tools.map(function (tl) {
        var tName = typeof tl === 'string' ? tl : tl.name;
        var isDis = disabledTools.indexOf(tName) >= 0;
        return '<button type="button" class="tool-chip' + (isDis ? ' disabled' : '') + '" data-toggle-tool="' + esc(inst ? inst.id : item.id) + '" data-tool-name="' + esc(tName) + '">' + esc(tName) + '</button>';
      }).join('');

      return (
        '<div class="connector-card">' +
        '<div class="row" style="justify-content:space-between;flex-wrap:nowrap">' +
        '<div style="min-width:0">' +
        '<div class="row" style="gap:6px"><strong>' + esc(t(item.nameZh || item.name, item.name)) + '</strong>' + statusBadge + '</div>' +
        '<div style="font-size:12px;color:var(--text-secondary);margin-top:3px">' + esc(t(item.descriptionZh || item.description || '', item.description || '')) + '</div>' +
        '</div>' +
        switchHtml('', enabled, 'data-conn-toggle="' + esc(item.id) + '"') +
        '</div>' +
        (chipsHtml ? '<div class="tool-chips">' + chipsHtml + '</div>' : '') +
        '<div class="row" style="margin-top:auto;padding-top:6px;gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-conn-test="' + esc(inst ? inst.id : item.id) + '">' + t('测试连接', 'Test') + '</button>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-conn-cfg="' + esc(item.id) + '">' + t('配置 / 账号', 'Configure') + '</button>' +
        (inst && (item.category === 'custom' || !BUILTIN_CONNECTOR_CATALOG.some(function (b) { return b.id === item.id; }))
          ? '<button type="button" class="btn btn-danger btn-sm" data-conn-del="' + esc(inst.id) + '">' + t('删除', 'Delete') + '</button>'
          : '') +
        '</div>' +
        '</div>'
      );
    }).join('');

    return (
      '<section data-page="connectors">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('连接器与 CUA', 'Connectors & CUA') + '</h1><p class="page-sub">' + t('管理桌面 CUA 图形驱动、本地沙箱 MCP、OAuth 应用与自定义 MCP 服务', 'Manage Desktop CUA GUI Driver, local MCP presets, OAuth apps & custom MCP servers') + '</p></div>' +
      '<div class="row">' +
      '<button type="button" class="btn btn-secondary" id="importRokAppBtn">' + t('导入 rokbot-app', 'Import rokbot-app') + '</button>' +
      '<button type="button" class="btn" id="addCustomMcpBtn">+ ' + t('添加自定义 MCP', 'Add Custom MCP') + '</button>' +
      '</div>' +
      '</div>' +

      '<div class="cua-featured" data-connector="cua-driver">' +
      '<div class="row" style="justify-content:space-between;align-items:flex-start">' +
      '<div class="row" style="gap:14px;align-items:flex-start">' +
      '<div class="icon-tile" style="width:46px;height:46px;background:var(--bg-card)">' + RokBotSvg.icon('desktop', 22) + '</div>' +
      '<div>' +
      '<div class="row" style="gap:8px">' +
      '<strong style="font-size:16px">' + t('CUA 图形驱动 (cua-driver)', 'CUA GUI Driver (cua-driver)') + '</strong>' +
      '<span class="badge badge-success">' + t('默认已开启', 'Enabled by Default') + '</span>' +
      '<span class="badge badge-info">' + computers.length + t(' 台在线桌面', ' Desktop(s)') + '</span>' +
      '</div>' +
      '<p style="margin:6px 0 10px;font-size:13px;color:var(--text-secondary)">' +
      t('原生跨平台桌面视觉与键鼠驱动，支持屏幕截图、UI 树识别、点击输入、快捷键与窗口管理。', 'Native desktop vision & input driver supporting screenshots, UI tree inspection, clicks, hotkeys & window control.') +
      '</p>' +
      '<div class="tool-chips">' +
      ['cua_displays', 'cua_list_windows', 'cua_screenshot', 'cua_click', 'cua_type_text', 'cua_hotkey', 'cua_scroll'].map(function (fn) {
        return '<span class="tool-chip">' + esc(fn) + '</span>';
      }).join('') +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="row" style="gap:8px">' +
      switchHtml('cuaDriverSwitch', cuaEnabled) +
      '<button type="button" class="btn btn-secondary btn-sm" id="testCuaBtn">' + t('测试 CUA', 'Test CUA') + '</button>' +
      '</div>' +
      '</div>' +
      '</div>' +

      '<div class="row" style="margin-bottom:14px;gap:10px">' +
      '<input class="input" id="connSearchInput" style="max-width:260px" placeholder="' + t('搜索连接器或工具...', 'Search connectors...') + '" value="' + esc(state.connectorSearch) + '" />' +
      '<div class="row" style="gap:6px;flex:1">' + filterPills + '</div>' +
      '</div>' +

      '<div class="connector-grid">' +
      (cardsHtml || '<div class="card" style="grid-column:1/-1;color:var(--text-muted)">' + t('没有匹配的连接器', 'No matching connectors') + '</div>') +
      '</div>' +
      '</section>'
    );
  }

  /* ========================== 5. DEVICES & PAIRING PAGE ========================== */
  function renderDevicesPage() {
    var code = state.latestCode;
    var remainingSec = code ? Math.max(0, Math.floor((state.latestCodeExpiresAtMs - Date.now()) / 1000)) : 0;
    var mm = String(Math.floor(remainingSec / 60)).padStart(2, '0');
    var ss = String(remainingSec % 60).padStart(2, '0');
    var deepLink = code
      ? ('rokbot-local://connect?url=' + encodeURIComponent(window.location.origin) + '&code=' + encodeURIComponent(code))
      : '';

    var userOpts = (state.users || []).map(function (u) {
      return '<option value="' + esc(u.id) + '">' + esc(u.displayName || u.username) + ' (' + esc(u.role) + ')</option>';
    }).join('');

    var keyRows = (state.pairingKeys || []).map(function (k) {
      var status = k.usedAtMs
        ? '<span class="badge">' + t('已使用', 'Used') + '</span>'
        : (k.expiresAtMs < Date.now()
            ? '<span class="badge badge-danger">' + t('已过期', 'Expired') + '</span>'
            : '<span class="badge badge-success">' + t('有效', 'Active') + '</span>');
      return '<tr><td class="mono">' + esc(k.id.slice(0, 8)) + '</td><td>' + status + '</td><td>' + esc(fmtTime(k.expiresAtMs)) + '</td><td>' + (!k.usedAtMs ? '<button type="button" class="btn btn-danger btn-sm" data-del-pk="' + esc(k.id) + '">' + t('吊销', 'Revoke') + '</button>' : '') + '</td></tr>';
    }).join('');

    var devRows = (state.devices || []).map(function (d) {
      var active = !d.revokedAtMs;
      return '<tr><td><strong>' + esc(d.deviceName) + '</strong></td><td><span class="badge">' + esc(d.platform) + '</span></td><td>' + esc(d.clientKind) + '</td><td>' + esc(fmtTime(d.lastSeenAtMs)) + '</td><td>' + (active ? '<span class="badge badge-success">' + t('活跃', 'Active') + '</span>' : '<span class="badge badge-danger">' + t('已吊销', 'Revoked') + '</span>') + '</td><td>' + (active ? '<button type="button" class="btn btn-danger btn-sm" data-revoke-dev="' + esc(d.id) + '">' + t('吊销', 'Revoke') + '</button>' : '') + '</td></tr>';
    }).join('');

    return (
      '<section data-page="devices">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('设备与配对', 'Devices & Pairing') + '</h1><p class="page-sub">' + t('生成 5 分钟一次性 6 位配对码与扫码深度链接，管理已绑定终端', 'Generate 5-min one-time 6-digit pairing codes, QR links & manage paired devices') + '</p></div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:16px">' +
      '<div class="row" style="justify-content:space-between;align-items:flex-start">' +
      '<div style="flex:1;min-width:260px">' +
      '<h2 style="margin:0 0 8px;font-size:16px">' + t('生成 6 位配对码', 'Generate 6-Digit Pairing Code') + '</h2>' +
      '<p style="margin:0 0 14px;font-size:13px;color:var(--text-secondary)">' + t('适用于 iOS / Android / 桌面端 / Web 端快速安全绑定。有效期 5 分钟，使用一次后自动失效。', 'For fast pairing across iOS, Android, Desktop and Web clients. Valid for 5 minutes.') + '</p>' +
      '<div class="row" style="margin-bottom:14px">' +
      (userOpts ? '<select class="select" id="pairUserId" style="width:200px">' + userOpts + '</select>' : '') +
      '<button type="button" class="btn" id="genPairingBtn">' + t('生成 6 位配对码', 'Generate 6-Digit Code') + '</button>' +
      '</div>' +
      (code
        ? '<div class="row" style="margin-bottom:12px">' +
          '<div class="otp-display"><span>' + esc(code) + '</span></div>' +
          '<div>' +
          '<div class="badge badge-info" id="pairCountdown">' + t('剩余 ', 'Expires in ') + mm + ':' + ss + '</div>' +
          '<div style="margin-top:6px"><button type="button" class="btn btn-secondary btn-sm" id="copyCodeBtn">' + t('复制配对码', 'Copy Code') + '</button></div>' +
          '</div>' +
          '</div>' +
          '<div class="row" style="gap:8px">' +
          '<input class="input mono" style="flex:1;font-size:12px" readonly value="' + esc(deepLink) + '" id="pairDeepLinkInput" />' +
          '<button type="button" class="btn btn-secondary btn-sm" id="copyDeepLinkBtn">' + t('复制链接', 'Copy Link') + '</button>' +
          '</div>'
        : '') +
      '</div>' +
      (code ? '<div class="qr-box" id="pairQrBox">' + RokBotSvg.qrSvg(deepLink, 156) + '</div>' : '') +
      '</div>' +
      '</div>' +

      '<div class="section-head"><span class="section-title">' + t('当前配对密钥', 'Active Pairing Keys') + '</span></div>' +
      '<div class="card-flush table-wrap" style="margin-bottom:16px"><table><thead><tr><th>ID</th><th>' + t('状态', 'Status') + '</th><th>' + t('过期时间', 'Expires') + '</th><th></th></tr></thead><tbody>' + (keyRows || '<tr><td colspan="4" style="color:var(--text-muted)">' + t('暂无配对密钥', 'No pairing keys') + '</td></tr>') + '</tbody></table></div>' +

      '<div class="section-head"><span class="section-title">' + t('已配对设备', 'Paired Devices') + '</span></div>' +
      '<div class="card-flush table-wrap"><table><thead><tr><th>' + t('设备名', 'Device') + '</th><th>' + t('平台', 'Platform') + '</th><th>' + t('客户端', 'Client') + '</th><th>' + t('最近活跃', 'Last Seen') + '</th><th>' + t('状态', 'Status') + '</th><th></th></tr></thead><tbody>' + (devRows || '<tr><td colspan="6" style="color:var(--text-muted)">' + t('暂无已配对设备', 'No paired devices') + '</td></tr>') + '</tbody></table></div>' +
      '</section>'
    );
  }

  /* ========================== 6. AUTO-APPROVE & AUDIT PAGE ========================== */
  function renderAuditPage() {
    var aa = state.autoApprove || { enabled: false, rules: [], audit: [] };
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
        '<td><button type="button" class="btn btn-danger btn-sm" data-del-rule="' + esc(r.id) + '">' + t('删除', 'Delete') + '</button></td>' +
        '</tr>'
      );
    }).join('');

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

    return (
      '<section data-page="audit">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('自动审批与审计', 'Auto-Approve & Audit') + '</h1><p class="page-sub">' + t('配置高风险工具自动放行/拦截规则，并实时审查每次审批决策记录', 'Configure tool auto-approve allow/block rules & inspect live audit logs') + '</p></div>' +
      '<div class="row">' +
      '<span style="font-size:13px;font-weight:600">' + t('启用自动审批', 'Enable Auto-Approve') + '</span>' +
      switchHtml('aaGlobalSwitch', Boolean(aa.enabled)) +
      '</div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:16px">' +
      '<div style="font-weight:600;margin-bottom:10px">' + t('新增自动审批规则', 'Add Auto-Approve Rule') + '</div>' +
      '<form id="newRuleForm" class="row">' +
      '<input class="input" id="ruleName" style="width:160px" placeholder="' + t('规则名称', 'Rule name') + '" required />' +
      '<select class="select" id="ruleAction" style="width:120px"><option value="allow">' + t('允许 (Allow)', 'Allow') + '</option><option value="block">' + t('拦截 (Block)', 'Block') + '</option></select>' +
      '<input class="input" id="ruleInstruction" style="flex:1;min-width:220px" placeholder="' + t('例如：允许只读 git status 与 ls 命令', 'e.g. Allow read-only git status & ls commands') + '" required />' +
      '<button type="button" class="btn btn-secondary" id="refreshAuditBtn">' + t('刷新日志', 'Refresh') + '</button>' +
      '<button type="submit" class="btn">' + t('添加规则', 'Add Rule') + '</button>' +
      '</form>' +
      '</div>' +

      '<div class="section-head"><span class="section-title">' + t('生效规则列表', 'Active Rules') + '</span></div>' +
      '<div class="card-flush table-wrap" style="margin-bottom:18px"><table><thead><tr><th>' + t('名称', 'Name') + '</th><th>' + t('动作', 'Action') + '</th><th>' + t('规则说明 / 匹配指令', 'Instruction') + '</th><th>' + t('启用', 'Enabled') + '</th><th></th></tr></thead><tbody>' + (rulesRows || '<tr><td colspan="5" style="color:var(--text-muted)">' + t('暂无自动审批规则', 'No rules configured') + '</td></tr>') + '</tbody></table></div>' +

      '<div class="section-head"><span class="section-title">' + t('实时审计日志', 'Live Audit Log') + '</span></div>' +
      '<div class="card-flush table-wrap"><table><thead><tr><th>' + t('时间', 'Time') + '</th><th>Bot</th><th>' + t('工具', 'Tool') + '</th><th>' + t('决策', 'Decision') + '</th><th>' + t('原因 / 详情', 'Reason / Command') + '</th></tr></thead><tbody>' + (auditRows || '<tr><td colspan="5" style="color:var(--text-muted)">' + t('暂无审计日志', 'No audit entries yet') + '</td></tr>') + '</tbody></table></div>' +
      '</section>'
    );
  }

  /* ========================== 7. USERS & ROLES PAGE ========================== */
  function renderUsersPage() {
    var meId = state.user && state.user.id;
    var rows = (state.users || []).map(function (u) {
      var roleBadge = u.role === 'admin'
        ? '<span class="badge badge-info">admin</span>'
        : '<span class="badge">member</span>';
      return (
        '<tr>' +
        '<td><strong>' + esc(u.username) + '</strong></td>' +
        '<td>' + esc(u.displayName || u.username) + '</td>' +
        '<td>' + roleBadge + '</td>' +
        '<td>' + esc(fmtTime(u.createdAtMs)) + '</td>' +
        '<td class="row" style="gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-edit-user="' + esc(u.id) + '">' + t('编辑角色', 'Edit') + '</button>' +
        (u.id !== meId ? '<button type="button" class="btn btn-danger btn-sm" data-del-user="' + esc(u.id) + '">' + t('删除', 'Delete') + '</button>' : '') +
        '</td>' +
        '</tr>'
      );
    }).join('');

    return (
      '<section data-page="users">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('成员与权限', 'Users & Roles') + '</h1><p class="page-sub">' + t('创建主机管理员或普通成员账号，分配操作权限', 'Manage host admin and member accounts') + '</p></div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:16px">' +
      '<div style="font-weight:600;margin-bottom:10px">' + t('创建新成员', 'Create User') + '</div>' +
      '<form id="newUserForm" class="row">' +
      '<input class="input" id="newUserUsername" style="width:150px" placeholder="' + t('用户名', 'Username') + '" required />' +
      '<input class="input" id="newUserDisplay" style="width:160px" placeholder="' + t('显示名称', 'Display name') + '" />' +
      '<input class="input" id="newUserPassword" type="password" style="width:180px" placeholder="' + t('初始密码', 'Password') + '" required />' +
      '<select class="select" id="newUserRole" style="width:120px"><option value="member">member</option><option value="admin">admin</option></select>' +
      '<button type="submit" class="btn">' + t('创建成员', 'Create') + '</button>' +
      '</form>' +
      '</div>' +

      '<div class="card-flush table-wrap"><table><thead><tr><th>' + t('用户名', 'Username') + '</th><th>' + t('显示名称', 'Display Name') + '</th><th>' + t('角色', 'Role') + '</th><th>' + t('创建时间', 'Created') + '</th><th></th></tr></thead><tbody>' + (rows || '') + '</tbody></table></div>' +
      '</section>'
    );
  }

  /* ========================== 8. BACKUP & DIAGNOSTICS PAGE ========================== */
  function renderDiagnosticsPage() {
    var d = state.diagnostics || {};
    var boxCount = (state.boxes || []).length;
    var compCount = (state.computers || []).length;
    var whRows = (state.webhooks || []).map(function (w) {
      return (
        '<tr>' +
        '<td><strong>' + esc(w.name) + '</strong></td>' +
        '<td class="mono" style="max-width:260px;overflow:hidden;text-overflow:ellipsis">' + esc(w.target_url || w.targetUrl || '') + '</td>' +
        '<td>' + (w.enabled ? '<span class="badge badge-success">ON</span>' : '<span class="badge">OFF</span>') + '</td>' +
        '<td>' + esc(w.last_status || '-') + '</td>' +
        '<td class="row" style="gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-test-wh="' + esc(w.id) + '">' + t('测试投递', 'Test') + '</button>' +
        '<button type="button" class="btn btn-secondary btn-sm" data-logs-wh="' + esc(w.id) + '">' + t('日志', 'Logs') + '</button>' +
        '</td>' +
        '</tr>'
      );
    }).join('');

    return (
      '<section data-page="diagnostics">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('备份与诊断', 'Backup & Diagnostics') + '</h1><p class="page-sub">' + t('系统运行状态监控、配置 JSON 备份恢复与 Webhook 集成管理', 'Host diagnostics, JSON backup/restore & Webhook management') + '</p></div>' +
      '</div>' +

      '<div class="grid-3" style="margin-bottom:16px">' +
      '<div class="kpi-card"><div class="kpi-label">' + t('Host 版本 / Node', 'Host / Node') + '</div><div class="kpi-value" style="font-size:17px">' + esc(d.hostVersion || '0.1.0-native') + '</div><div class="kpi-sub">Node ' + esc(d.nodeVersion || '-') + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">' + t('运行时长 / 模式', 'Uptime / LLM Mode') + '</div><div class="kpi-value" style="font-size:17px">' + fmtUptime(d.uptimeSec) + '</div><div class="kpi-sub">' + (d.demoLlm ? 'Demo LLM' : 'Real LLM') + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">' + t('SQLite / Box / 桌面', 'SQLite / Boxes / CUA') + '</div><div class="kpi-value" style="font-size:17px">' + (d.users || 0) + ' ' + t('用户', 'users') + ' · ' + (d.activeDevices || 0) + ' ' + t('设备', 'dev') + '</div><div class="kpi-sub">Box: ' + boxCount + ' · Desktop: ' + compCount + '</div></div>' +
      '</div>' +

      '<div class="grid-2" style="margin-bottom:18px">' +
      '<div class="card">' +
      '<div style="font-weight:600;margin-bottom:8px">' + t('导出配置备份', 'Export Configuration Backup') + '</div>' +
      '<p style="font-size:13px;color:var(--text-secondary);margin:0 0 12px">' + t('将模型路由、连接器、自动审批规则与系统设置导出为 JSON 快照。', 'Download model routing, connectors, rules & host settings as JSON.') + '</p>' +
      '<div class="row" style="justify-content:space-between">' +
      '<div class="row">' + switchHtml('exportIncludeCreds', false) + '<span style="font-size:12.5px">' + t('包含加密凭据', 'Include credentials') + '</span></div>' +
      '<button type="button" class="btn" id="exportBackupBtn">' + t('导出配置备份', 'Export JSON') + '</button>' +
      '</div>' +
      '</div>' +

      '<div class="card">' +
      '<div style="font-weight:600;margin-bottom:8px">' + t('恢复配置', 'Restore Configuration') + '</div>' +
      '<p style="font-size:13px;color:var(--text-secondary);margin:0 0 12px">' + t('选择之前导出的 RokBot Host JSON 备份文件并立即恢复。', 'Upload a previously exported RokBot Host JSON backup file.') + '</p>' +
      '<div class="row">' +
      '<input type="file" id="restoreFileInput" accept=".json,application/json" style="flex:1;font-size:12.5px" />' +
      '<button type="button" class="btn btn-secondary" id="restoreBackupBtn">' + t('恢复配置', 'Restore JSON') + '</button>' +
      '</div>' +
      '</div>' +
      '</div>' +

      '<div class="section-head"><span class="section-title">Webhooks</span></div>' +
      '<div class="card" style="margin-bottom:12px">' +
      '<form id="newWebhookForm" class="row">' +
      '<input class="input" id="whName" style="width:160px" placeholder="' + t('Webhook 名称', 'Name') + '" required />' +
      '<input class="input" id="whUrl" style="flex:1;min-width:220px" placeholder="https://example.com/hooks/rokbot" required />' +
      '<button type="submit" class="btn">' + t('创建 Webhook', 'Create Webhook') + '</button>' +
      '</form>' +
      '</div>' +
      '<div class="card-flush table-wrap"><table><thead><tr><th>' + t('名称', 'Name') + '</th><th>Target URL</th><th>' + t('状态', 'Enabled') + '</th><th>' + t('最近状态', 'Last Status') + '</th><th></th></tr></thead><tbody>' + (whRows || '<tr><td colspan="5" style="color:var(--text-muted)">' + t('暂无 Webhook', 'No webhooks configured') + '</td></tr>') + '</tbody></table></div>' +
      '</section>'
    );
  }

  /* ========================== PAGE EVENT BINDINGS ========================== */
  function bindPageEvents() {
    if (state.countdownTimer) {
      clearInterval(state.countdownTimer);
      state.countdownTimer = null;
    }

    if (state.page === 'overview') {
      var rBtns = document.querySelectorAll('[data-ov-range]');
      for (var i = 0; i < rBtns.length; i++) {
        rBtns[i].onclick = function () {
          state.overviewRange = this.getAttribute('data-ov-range');
          loadPageData('overview');
        };
      }
      var gBtns = document.querySelectorAll('[data-gran]');
      for (var j = 0; j < gBtns.length; j++) {
        gBtns[j].onclick = function () {
          state.chartGranularity = this.getAttribute('data-gran');
          render();
        };
      }
      var ovGen = document.getElementById('ovGenCodeBtn');
      if (ovGen) ovGen.onclick = async function () {
        try {
          var r = await api('/pairing-keys', { method: 'POST', body: '{}' });
          state.latestCode = r.code;
          state.latestCodeExpiresAtMs = r.expiresAtMs || (Date.now() + 300000);
          var box = document.getElementById('ovQuickCode');
          if (box) {
            box.classList.remove('hidden');
            box.innerHTML = '<div class="otp-display" style="font-size:22px;padding:8px 16px">' + esc(r.code) + '</div>';
          }
          toast(t('配对码已生成: ', 'Pairing code: ') + r.code, 'success');
        } catch (e) { toast(e.message, 'danger'); }
      };
      var goDev = document.getElementById('ovGoDevices');
      if (goDev) goDev.onclick = function () {
        state.page = 'devices';
        render();
        loadPageData('devices');
      };
    }

    if (state.page === 'models') {
      bindModelEvents();
    }

    if (state.page === 'media') {
      var saveMedia = document.getElementById('saveMediaBtn');
      if (saveMedia) saveMedia.onclick = async function () {
        var payload = {
          realtimeVoice: {
            enabled: document.getElementById('mcRvEnabled').checked,
            baseUrl: document.getElementById('mcRvUrl').value.trim(),
            model: document.getElementById('mcRvModel').value.trim(),
            voice: document.getElementById('mcRvVoice').value.trim(),
            apiKey: document.getElementById('mcRvKey').value.trim() || undefined
          },
          stt: {
            enabled: document.getElementById('mcSttEnabled').checked,
            baseUrl: document.getElementById('mcSttUrl').value.trim(),
            model: document.getElementById('mcSttModel').value.trim(),
            apiKey: document.getElementById('mcTtsKey').value.trim() || undefined
          },
          tts: {
            enabled: document.getElementById('mcSttEnabled').checked,
            baseUrl: document.getElementById('mcSttUrl').value.trim(),
            model: document.getElementById('mcTtsModel').value.trim(),
            voice: document.getElementById('mcTtsVoice').value.trim(),
            apiKey: document.getElementById('mcTtsKey').value.trim() || undefined
          },
          imageGen: {
            enabled: document.getElementById('mcImgEnabled').checked,
            baseUrl: document.getElementById('mcImgUrl').value.trim(),
            model: document.getElementById('mcImgModel').value.trim(),
            apiKey: document.getElementById('mcImgKey').value.trim() || undefined
          },
          webSearch: {
            enabled: document.getElementById('mcWsEnabled').checked,
            provider: document.getElementById('mcWsProvider').value,
            maxResults: Number(document.getElementById('mcWsMax').value || 5),
            apiKey: document.getElementById('mcWsKey').value.trim() || undefined
          }
        };
        try {
          state.mediaConfig = await api('/media-config', { method: 'PUT', body: JSON.stringify(payload) });
          toast(t('语音与媒体配置已保存', 'Media settings saved'), 'success');
          render();
        } catch (e) {
          try {
            await api('/tenant-settings', { method: 'PUT', body: JSON.stringify({ mediaConfig: payload }) });
            toast(t('配置已保存', 'Saved'), 'success');
          } catch (err2) {
            toast(err2.message || e.message, 'danger');
          }
        }
      };
    }

    if (state.page === 'connectors') {
      bindConnectorEvents();
    }

    if (state.page === 'devices') {
      bindDevicesEvents();
    }

    if (state.page === 'audit') {
      bindAuditEvents();
    }

    if (state.page === 'users') {
      bindUsersEvents();
    }

    if (state.page === 'diagnostics') {
      bindDiagnosticsEvents();
    }
  }

  function bindModelEvents() {
    var saveCfg = async function (nextCfg) {
      state.modelResp = await api('/model', { method: 'PUT', body: JSON.stringify(nextCfg) });
      toast(t('模型与路由配置已应用', 'Model routing applied'), 'success');
      render();
    };

    var saveBtn = document.getElementById('saveRoutingBtn');
    if (saveBtn) saveBtn.onclick = async function () {
      try {
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        cfg.defaultRoute = cfg.defaultRoute || { profileId: cfg.profiles[0].id, effort: 'default', fallbacks: [] };
        cfg.defaultRoute.profileId = document.getElementById('defRouteProfile').value;
        cfg.defaultRoute.effort = document.getElementById('defRouteEffort').value;
        var fbEls = document.querySelectorAll('[data-fb-profile]');
        cfg.defaultRoute.fallbacks = [];
        for (var i = 0; i < fbEls.length; i++) {
          var idx = fbEls[i].getAttribute('data-fb-profile');
          var efEl = document.querySelector('[data-fb-effort="' + idx + '"]');
          cfg.defaultRoute.fallbacks.push({ profileId: fbEls[i].value, effort: efEl ? efEl.value : 'default', order: i });
        }
        cfg.scenarioRoutes = cfg.scenarioRoutes || {};
        SCENARIOS.forEach(function (sc) {
          var pEl = document.querySelector('[data-sc-profile="' + sc.key + '"]');
          var eEl = document.querySelector('[data-sc-effort="' + sc.key + '"]');
          if (pEl && pEl.value) {
            cfg.scenarioRoutes[sc.key] = { profileId: pEl.value, effort: eEl ? eEl.value : 'default' };
          } else {
            delete cfg.scenarioRoutes[sc.key];
          }
        });
        await saveCfg(cfg);
      } catch (e) { toast(e.message, 'danger'); }
    };

    var addFbBtn = document.getElementById('addFallbackBtn');
    if (addFbBtn) addFbBtn.onclick = function () {
      var cfg = state.modelResp.config;
      cfg.defaultRoute = cfg.defaultRoute || { profileId: cfg.profiles[0].id, effort: 'default', fallbacks: [] };
      cfg.defaultRoute.fallbacks = cfg.defaultRoute.fallbacks || [];
      var fallbackCandidate = cfg.profiles[1] || cfg.profiles[0];
      cfg.defaultRoute.fallbacks.push({ profileId: fallbackCandidate.id, effort: 'default' });
      render();
    };

    var delFbs = document.querySelectorAll('[data-del-fb]');
    for (var f = 0; f < delFbs.length; f++) {
      delFbs[f].onclick = function () {
        var idx = Number(this.getAttribute('data-del-fb'));
        state.modelResp.config.defaultRoute.fallbacks.splice(idx, 1);
        render();
      };
    }

    var addProvBtn = document.getElementById('addProviderBtn');
    if (addProvBtn) addProvBtn.onclick = function () { openProviderModal(null); };

    var editProvs = document.querySelectorAll('[data-edit-provider]');
    for (var ep = 0; ep < editProvs.length; ep++) {
      editProvs[ep].onclick = function () {
        var pid = this.getAttribute('data-edit-provider');
        var prov = state.modelResp.config.providers.find(function (p) { return p.id === pid; });
        openProviderModal(prov || null);
      };
    }

    var delProvs = document.querySelectorAll('[data-del-provider]');
    for (var dp = 0; dp < delProvs.length; dp++) {
      delProvs[dp].onclick = async function () {
        var pid = this.getAttribute('data-del-provider');
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        cfg.providers = cfg.providers.filter(function (p) { return p.id !== pid; });
        cfg.profiles = cfg.profiles.filter(function (pr) { return pr.providerId !== pid; });
        if (cfg.profiles.length === 0) return toast(t('至少保留一个模型档案', 'Keep at least one profile'), 'danger');
        if (!cfg.profiles.some(function (pr) { return pr.id === cfg.defaultRoute.profileId; })) cfg.defaultRoute.profileId = cfg.profiles[0].id;
        await saveCfg(cfg);
      };
    }

    var syncProvs = document.querySelectorAll('[data-sync-provider]');
    for (var sp = 0; sp < syncProvs.length; sp++) {
      syncProvs[sp].onclick = async function () {
        var pid = this.getAttribute('data-sync-provider');
        try {
          var res;
          try {
            res = await api('/model/sync', { method: 'POST', body: JSON.stringify({ providerId: pid }) });
          } catch (err) {
            res = await api('/model/catalog', { method: 'POST', body: JSON.stringify({ providerId: pid }) });
          }
          var ids = res.modelIds || (res.models || []).map(function (m) { return m.id; });
          toast(t('已同步模型数: ', 'Synced models: ') + ids.length, 'success');
          if (ids.length > 0) openSyncedModelsModal(pid, ids);
        } catch (e) { toast(e.message, 'danger'); }
      };
    }

    var addProfBtn = document.getElementById('addProfileBtn');
    if (addProfBtn) addProfBtn.onclick = function () { openProfileModal(); };

    var testProfs = document.querySelectorAll('[data-test-profile]');
    for (var tp = 0; tp < testProfs.length; tp++) {
      testProfs[tp].onclick = async function () {
        var prId = this.getAttribute('data-test-profile');
        this.disabled = true;
        try {
          var res = await api('/model/test', { method: 'POST', body: JSON.stringify({ profileId: prId }) });
          state.profileTestResults[prId] = res;
        } catch (e) {
          state.profileTestResults[prId] = { ok: false, error: e.message };
        }
        render();
      };
    }

    var defProfs = document.querySelectorAll('[data-default-profile]');
    for (var df = 0; df < defProfs.length; df++) {
      defProfs[df].onclick = async function () {
        var prId = this.getAttribute('data-default-profile');
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        cfg.defaultRoute = cfg.defaultRoute || { profileId: prId, effort: 'default', fallbacks: [] };
        cfg.defaultRoute.profileId = prId;
        await saveCfg(cfg);
      };
    }

    var delProfs = document.querySelectorAll('[data-del-profile]');
    for (var dlp = 0; dlp < delProfs.length; dlp++) {
      delProfs[dlp].onclick = async function () {
        var prId = this.getAttribute('data-del-profile');
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        cfg.profiles = cfg.profiles.filter(function (pr) { return pr.id !== prId; });
        if (cfg.defaultRoute && cfg.defaultRoute.profileId === prId && cfg.profiles[0]) cfg.defaultRoute.profileId = cfg.profiles[0].id;
        await saveCfg(cfg);
      };
    }

    var logBtn = document.getElementById('toggleRoutingLogBtn');
    if (logBtn) logBtn.onclick = async function () {
      state.routingLogOpen = !state.routingLogOpen;
      if (state.routingLogOpen) {
        var lr = await api('/model/routing-log').catch(function () { return { entries: [] }; });
        state.routingLog = lr.entries || [];
      }
      render();
    };
  }

  function openProviderModal(existing) {
    var presetBtns = PROVIDER_PRESETS.map(function (p) {
      return '<button type="button" class="pill-btn" data-preset="' + esc(p.id) + '">' + esc(p.label) + '</button>';
    }).join('');
    var body =
      '<div class="row" style="gap:6px;margin-bottom:14px">' + presetBtns + '</div>' +
      '<form id="providerModalForm">' +
      '<div class="field-group"><label class="field-label">' + t('服务名称', 'Provider Name') + '</label><input class="input" id="pmName" value="' + esc(existing ? existing.name : 'OpenAI') + '" required /></div>' +
      '<div class="field-group"><label class="field-label">' + t('协议格式', 'API Format') + '</label><select class="select" id="pmFormat">' +
      ['openai', 'openai-responses', 'anthropic'].map(function (fmt) {
        return '<option value="' + fmt + '"' + ((existing ? existing.apiFormat : 'openai') === fmt ? ' selected' : '') + '>' + fmt + '</option>';
      }).join('') +
      '</select></div>' +
      '<div class="field-group"><label class="field-label">Base URL</label><input class="input mono" id="pmBaseUrl" value="' + esc(existing ? existing.baseUrl : 'https://api.openai.com/v1') + '" required /></div>' +
      '<div class="field-group"><label class="field-label">API Key</label><input class="input" id="pmApiKey" type="password" placeholder="' + (existing && existing.hasApiKey ? t('已配置（留空保持原 Key）', 'Configured (leave blank to preserve)') : 'sk-...') + '" /></div>' +
      (!existing ? '<div class="field-group"><label class="field-label">' + t('默认创建模型档案 (Model ID)', 'Initial Model Profile ID') + '</label><input class="input mono" id="pmInitModel" value="gpt-4o" /></div>' : '') +
      '<div class="row" style="justify-content:flex-end;margin-top:16px"><button type="submit" class="btn">' + t('保存服务', 'Save Provider') + '</button></div>' +
      '</form>';

    openModal(existing ? t('编辑模型服务', 'Edit Provider') : t('添加模型服务', 'Add Provider'), body, function (close) {
      var presets = document.querySelectorAll('[data-preset]');
      for (var i = 0; i < presets.length; i++) {
        presets[i].onclick = function () {
          var pid = this.getAttribute('data-preset');
          var pr = PROVIDER_PRESETS.find(function (x) { return x.id === pid; });
          if (!pr) return;
          document.getElementById('pmName').value = pr.label;
          document.getElementById('pmFormat').value = pr.apiFormat;
          document.getElementById('pmBaseUrl').value = pr.baseUrl;
          var im = document.getElementById('pmInitModel');
          if (im) im.value = pr.defaultModel;
        };
      }
      document.getElementById('providerModalForm').onsubmit = async function (e) {
        e.preventDefault();
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        var name = document.getElementById('pmName').value.trim();
        var apiFormat = document.getElementById('pmFormat').value;
        var baseUrl = document.getElementById('pmBaseUrl').value.trim();
        var apiKey = document.getElementById('pmApiKey').value.trim();
        var provId = existing ? existing.id : ('prov-' + Date.now().toString(36));
        var nextProv = { id: provId, name: name, apiFormat: apiFormat, baseUrl: baseUrl };
        if (apiKey) nextProv.apiKey = apiKey;
        if (existing) {
          cfg.providers = cfg.providers.map(function (p) { return p.id === provId ? nextProv : p; });
        } else {
          cfg.providers.push(nextProv);
          var initModelEl = document.getElementById('pmInitModel');
          var initModel = initModelEl ? initModelEl.value.trim() : '';
          if (initModel) {
            var newProfId = 'prof-' + Date.now().toString(36);
            cfg.profiles.push({ id: newProfId, name: name + ' · ' + initModel, providerId: provId, model: initModel, efforts: ['low', 'medium', 'high'], contextWindowTokens: 128000, summaryThresholdTokens: 96000 });
          }
        }
        try {
          state.modelResp = await api('/model', { method: 'PUT', body: JSON.stringify(cfg) });
          close();
          toast(t('模型服务已保存', 'Provider saved'), 'success');
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    });
  }

  function openProfileModal() {
    var providers = state.modelResp.config.providers || [];
    var body =
      '<form id="profileModalForm">' +
      '<div class="field-group"><label class="field-label">' + t('所属模型服务', 'Provider') + '</label><select class="select" id="prfProvider">' +
      providers.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field-group"><label class="field-label">' + t('档案显示名称', 'Profile Name') + '</label><input class="input" id="prfName" placeholder="GPT-4o / Claude Sonnet" required /></div>' +
      '<div class="field-group"><label class="field-label">Model ID</label><input class="input mono" id="prfModel" placeholder="gpt-4o" required /></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:16px"><button type="submit" class="btn">' + t('添加档案', 'Add Profile') + '</button></div>' +
      '</form>';
    openModal(t('添加模型档案', 'Add Model Profile'), body, function (close) {
      document.getElementById('profileModalForm').onsubmit = async function (e) {
        e.preventDefault();
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        cfg.profiles.push({
          id: 'prof-' + Date.now().toString(36),
          name: document.getElementById('prfName').value.trim(),
          providerId: document.getElementById('prfProvider').value,
          model: document.getElementById('prfModel').value.trim(),
          efforts: ['low', 'medium', 'high'],
          contextWindowTokens: 128000,
          summaryThresholdTokens: 96000
        });
        try {
          state.modelResp = await api('/model', { method: 'PUT', body: JSON.stringify(cfg) });
          close();
          toast(t('模型档案已添加', 'Profile added'), 'success');
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    });
  }

  function openSyncedModelsModal(providerId, modelIds) {
    var list = modelIds.slice(0, 40).map(function (m) {
      return '<button type="button" class="tool-chip" data-quick-add-model="' + esc(m) + '">+ ' + esc(m) + '</button>';
    }).join('');
    openModal(t('已同步模型列表 (点击添加到档案)', 'Synced Models (click to add profile)'), '<div class="tool-chips">' + list + '</div>', function (close) {
      var btns = document.querySelectorAll('[data-quick-add-model]');
      for (var i = 0; i < btns.length; i++) {
        btns[i].onclick = async function () {
          var mid = this.getAttribute('data-quick-add-model');
          var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
          cfg.profiles.push({ id: 'prof-' + Date.now().toString(36), name: mid, providerId: providerId, model: mid, efforts: ['low', 'medium', 'high'] });
          state.modelResp = await api('/model', { method: 'PUT', body: JSON.stringify(cfg) });
          close();
          toast(t('已添加模型档案: ', 'Added profile: ') + mid, 'success');
          render();
        };
      }
    });
  }

  function bindConnectorEvents() {
    var searchEl = document.getElementById('connSearchInput');
    if (searchEl) searchEl.oninput = function () {
      state.connectorSearch = this.value;
      render();
      var nextInput = document.getElementById('connSearchInput');
      if (nextInput) { nextInput.focus(); nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length); }
    };

    var catBtns = document.querySelectorAll('[data-conn-cat]');
    for (var i = 0; i < catBtns.length; i++) {
      catBtns[i].onclick = function () {
        state.connectorCategory = this.getAttribute('data-conn-cat');
        render();
      };
    }

    var cuaSw = document.getElementById('cuaDriverSwitch');
    if (cuaSw) cuaSw.onchange = async function () {
      try {
        await api('/connectors', { method: 'POST', body: JSON.stringify({ id: 'cua-driver', catalogId: 'cua-driver', name: 'CUA GUI Driver', kind: 'builtin', category: 'local', enabled: this.checked }) });
        toast(this.checked ? t('CUA 驱动已启用', 'CUA driver enabled') : t('CUA 驱动已暂停', 'CUA driver paused'), 'success');
        await loadConnectors();
        render();
      } catch (e) { toast(e.message, 'danger'); }
    };

    var testCua = document.getElementById('testCuaBtn');
    if (testCua) testCua.onclick = async function () {
      try {
        var res = await api('/connectors/cua-driver/test', { method: 'POST', body: '{}' }).catch(function () { return localApi('/computers'); });
        toast(t('CUA 图形驱动状态正常', 'CUA Driver healthy') + (res.computers ? (' (' + res.computers.length + ' nodes)') : ''), 'success');
      } catch (e) { toast(e.message, 'danger'); }
    };

    var toggles = document.querySelectorAll('[data-conn-toggle]');
    for (var tg = 0; tg < toggles.length; tg++) {
      toggles[tg].onchange = async function () {
        var cid = this.getAttribute('data-conn-toggle');
        var enabled = this.checked;
        var cat = state.connectorCatalog.find(function (c) { return c.id === cid; }) || { id: cid, name: cid, kind: 'mcp-http' };
        try {
          await api('/connectors', { method: 'POST', body: JSON.stringify({ id: cid, catalogId: cid, name: cat.name, kind: cat.transport === 'stdio' ? 'mcp-stdio' : (cat.transport || 'mcp-http'), category: cat.category || 'custom', enabled: enabled }) });
          toast((enabled ? t('已启用 ', 'Enabled ') : t('已停用 ', 'Disabled ')) + cat.name, 'success');
          await loadConnectors();
          render();
        } catch (e) { toast(e.message, 'danger'); }
      };
    }

    var tests = document.querySelectorAll('[data-conn-test]');
    for (var ts = 0; ts < tests.length; ts++) {
      tests[ts].onclick = async function () {
        var cid = this.getAttribute('data-conn-test');
        try {
          var r = await api('/connectors/' + encodeURIComponent(cid) + '/test', { method: 'POST', body: '{}' });
          toast((r.ok !== false ? t('连接正常: ', 'Connected: ') : t('连接异常: ', 'Error: ')) + (r.message || r.status || cid), r.ok !== false ? 'success' : 'danger');
          await loadConnectors();
          render();
        } catch (e) { toast(e.message, 'danger'); }
      };
    }

    var cfgs = document.querySelectorAll('[data-conn-cfg]');
    for (var cf = 0; cf < cfgs.length; cf++) {
      cfgs[cf].onclick = function () {
        var cid = this.getAttribute('data-conn-cfg');
        openConnectorConfigModal(cid);
      };
    }

    var dels = document.querySelectorAll('[data-conn-del]');
    for (var dl = 0; dl < dels.length; dl++) {
      dels[dl].onclick = async function () {
        var cid = this.getAttribute('data-conn-del');
        try {
          await api('/connectors/' + encodeURIComponent(cid), { method: 'DELETE' });
          toast(t('连接器已移除', 'Connector deleted'), 'success');
          await loadConnectors();
          render();
        } catch (e) { toast(e.message, 'danger'); }
      };
    }

    var toolBtns = document.querySelectorAll('[data-toggle-tool]');
    for (var tb = 0; tb < toolBtns.length; tb++) {
      toolBtns[tb].onclick = async function () {
        var cid = this.getAttribute('data-toggle-tool');
        var tName = this.getAttribute('data-tool-name');
        var inst = (state.connectors || []).find(function (c) { return c.id === cid || c.catalogId === cid; });
        var curDisabled = (inst && inst.disabledTools) ? inst.disabledTools.slice() : [];
        var idx = curDisabled.indexOf(tName);
        if (idx >= 0) curDisabled.splice(idx, 1); else curDisabled.push(tName);
        try {
          await api('/connectors', { method: 'POST', body: JSON.stringify({ id: cid, catalogId: cid, name: (inst && inst.name) || cid, enabled: true, disabledTools: curDisabled }) });
          await loadConnectors();
          render();
        } catch (e) { toast(e.message, 'danger'); }
      };
    }

    var addMcpBtn = document.getElementById('addCustomMcpBtn');
    if (addMcpBtn) addMcpBtn.onclick = function () { openCustomMcpModal(); };
    var impBtn = document.getElementById('importRokAppBtn');
    if (impBtn) impBtn.onclick = function () { openImportAppModal(); };
  }

  function openConnectorConfigModal(cid) {
    var cat = state.connectorCatalog.find(function (c) { return c.id === cid; }) || { id: cid, name: cid, transport: 'http', authType: 'api-key' };
    var inst = (state.connectors || []).find(function (c) { return c.id === cid || c.catalogId === cid; });
    var body =
      '<form id="connCfgForm">' +
      '<div class="field-group"><label class="field-label">' + t('名称', 'Name') + '</label><input class="input" id="ccName" value="' + esc((inst && inst.name) || cat.name) + '" required /></div>' +
      (cat.transport === 'stdio'
        ? '<div class="field-group"><label class="field-label">' + t('工作目录 / 参数 (JSON 或路径)', 'Root Dir / Path') + '</label><input class="input mono" id="ccRootDir" value="' + esc((inst && inst.url) || '') + '" placeholder="/workspace" /></div>'
        : '<div class="field-group"><label class="field-label">URL / Endpoint</label><input class="input mono" id="ccUrl" value="' + esc((inst && inst.url) || cat.endpointUrl || '') + '" placeholder="https://mcp.example.com/sse" /></div>') +
      '<div class="field-group"><label class="field-label">' + t('账号标签 / 邮箱 (OAuth 或 PAT)', 'Account Label / Email') + '</label><input class="input" id="ccAccLabel" placeholder="work@company.com" /></div>' +
      '<div class="field-group"><label class="field-label">' + t('凭据 / Token / API Key', 'Token / API Key') + '</label><input class="input" id="ccToken" type="password" placeholder="ghp_... / pat_..." /></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:14px"><button type="submit" class="btn">' + t('保存并启用', 'Save & Enable') + '</button></div>' +
      '</form>';
    openModal(t('配置连接器: ', 'Configure: ') + cat.name, body, function (close) {
      document.getElementById('connCfgForm').onsubmit = async function (e) {
        e.preventDefault();
        var rootEl = document.getElementById('ccRootDir');
        var urlEl = document.getElementById('ccUrl');
        var token = document.getElementById('ccToken').value.trim();
        var accLabel = document.getElementById('ccAccLabel').value.trim();
        try {
          await api('/connectors', {
            method: 'POST',
            body: JSON.stringify({
              id: cid,
              catalogId: cid,
              name: document.getElementById('ccName').value.trim(),
              kind: cat.transport === 'stdio' ? 'mcp-stdio' : (cat.transport || 'oauth'),
              category: cat.category || 'custom',
              enabled: true,
              url: urlEl ? urlEl.value.trim() : (rootEl ? rootEl.value.trim() : ''),
              config: rootEl ? { rootDir: rootEl.value.trim() } : {}
            })
          });
          if (accLabel || token) {
            await api('/connectors/' + encodeURIComponent(cid) + '/accounts', {
              method: 'POST',
              body: JSON.stringify({ label: accLabel || 'default', token: token || 'demo-oauth-token' })
            }).catch(function () {});
          }
          close();
          toast(t('连接器配置已保存', 'Connector saved'), 'success');
          await loadConnectors();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    });
  }

  function openCustomMcpModal() {
    var body =
      '<form id="customMcpForm">' +
      '<div class="field-group"><label class="field-label">' + t('MCP 服务名称', 'Server Name') + '</label><input class="input" id="cmName" placeholder="My Internal MCP" required /></div>' +
      '<div class="field-group"><label class="field-label">' + t('传输方式', 'Transport') + '</label><select class="select" id="cmKind"><option value="mcp-http">HTTP / Streamable HTTP</option><option value="mcp-sse">SSE</option><option value="mcp-stdio">Stdio</option></select></div>' +
      '<div class="field-group"><label class="field-label">' + t('Endpoint URL 或命令', 'URL or Command') + '</label><input class="input mono" id="cmUrl" placeholder="http://127.0.0.1:8080/mcp" required /></div>' +
      '<div class="field-group"><label class="field-label">Bearer Token (' + t('可选', 'Optional') + ')</label><input class="input" id="cmToken" type="password" /></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:14px"><button type="submit" class="btn">' + t('添加服务', 'Add MCP Server') + '</button></div>' +
      '</form>';
    openModal(t('添加自定义 MCP', 'Add Custom MCP'), body, function (close) {
      document.getElementById('customMcpForm').onsubmit = async function (e) {
        e.preventDefault();
        var name = document.getElementById('cmName').value.trim();
        var kind = document.getElementById('cmKind').value;
        var url = document.getElementById('cmUrl').value.trim();
        var token = document.getElementById('cmToken').value.trim();
        try {
          await api('/connectors', { method: 'POST', body: JSON.stringify({ id: 'mcp-' + Date.now().toString(36), name: name, kind: kind, category: 'custom', url: url, enabled: true, config: token ? { token: token } : {} }) });
          close();
          toast(t('自定义 MCP 已添加', 'Custom MCP added'), 'success');
          await loadConnectors();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    });
  }

  function openImportAppModal() {
    var body =
      '<form id="importAppForm">' +
      '<div class="field-group"><label class="field-label">' + t('选择或粘贴 rokbot-app JSON 包', 'Select or paste rokbot-app JSON') + '</label>' +
      '<input type="file" id="appFilePick" accept=".json,application/json" style="margin-bottom:8px" />' +
      '<textarea class="textarea" id="appJsonText" placeholder="{&quot;id&quot;:&quot;my-app&quot;,&quot;name&quot;:&quot;My App&quot;,&quot;version&quot;:&quot;1.0.0&quot;,&quot;connectors&quot;:[]}"></textarea></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:12px"><button type="submit" class="btn">' + t('导入应用包', 'Import Package') + '</button></div>' +
      '</form>';
    openModal(t('导入 rokbot-app', 'Import rokbot-app'), body, function (close) {
      document.getElementById('appFilePick').onchange = function () {
        var f = this.files && this.files[0];
        if (!f) return;
        var reader = new FileReader();
        reader.onload = function () { document.getElementById('appJsonText').value = String(reader.result || ''); };
        reader.readAsText(f);
      };
      document.getElementById('importAppForm').onsubmit = async function (e) {
        e.preventDefault();
        try {
          var parsed = JSON.parse(document.getElementById('appJsonText').value);
          await api('/connectors/import-app', { method: 'POST', body: JSON.stringify(parsed) });
          close();
          toast(t('rokbot-app 已导入', 'rokbot-app imported'), 'success');
          await loadConnectors();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    });
  }

  function bindDevicesEvents() {
    if (state.latestCode && state.latestCodeExpiresAtMs > Date.now()) {
      state.countdownTimer = setInterval(function () {
        var el = document.getElementById('pairCountdown');
        if (!el) return;
        var sec = Math.max(0, Math.floor((state.latestCodeExpiresAtMs - Date.now()) / 1000));
        var mm = String(Math.floor(sec / 60)).padStart(2, '0');
        var ss = String(sec % 60).padStart(2, '0');
        el.textContent = t('剩余 ', 'Expires in ') + mm + ':' + ss;
        if (sec <= 0) clearInterval(state.countdownTimer);
      }, 1000);
    }

    var genBtn = document.getElementById('genPairingBtn');
    if (genBtn) genBtn.onclick = async function () {
      var uEl = document.getElementById('pairUserId');
      var body = uEl && uEl.value ? JSON.stringify({ userId: uEl.value }) : '{}';
      try {
        var r = await api('/pairing-keys', { method: 'POST', body: body });
        state.latestCode = r.code;
        state.latestCodeExpiresAtMs = r.expiresAtMs || (Date.now() + 300000);
        await loadDevices();
        render();
      } catch (e) { toast(e.message, 'danger'); }
    };

    var cpCode = document.getElementById('copyCodeBtn');
    if (cpCode) cpCode.onclick = function () { copyText(state.latestCode || ''); };

    var cpLink = document.getElementById('copyDeepLinkBtn');
    if (cpLink) cpLink.onclick = function () {
      var inp = document.getElementById('pairDeepLinkInput');
      if (inp) copyText(inp.value);
    };

    var delPks = document.querySelectorAll('[data-del-pk]');
    for (var i = 0; i < delPks.length; i++) {
      delPks[i].onclick = async function () {
        await api('/pairing-keys/' + encodeURIComponent(this.getAttribute('data-del-pk')), { method: 'DELETE' });
        await loadDevices();
        render();
      };
    }

    var revDevs = document.querySelectorAll('[data-revoke-dev]');
    for (var j = 0; j < revDevs.length; j++) {
      revDevs[j].onclick = async function () {
        await api('/devices/' + encodeURIComponent(this.getAttribute('data-revoke-dev')) + '/revoke', { method: 'POST' });
        await loadDevices();
        render();
      };
    }
  }

  function bindAuditEvents() {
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
    if (refBtn) refBtn.onclick = function () { loadPageData('audit'); };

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
        render();
      } catch (err) { toast(err.message, 'danger'); }
    };

    var delBtns = document.querySelectorAll('[data-del-rule]');
    for (var i = 0; i < delBtns.length; i++) {
      delBtns[i].onclick = async function () {
        var rid = this.getAttribute('data-del-rule');
        try {
          await api('/auto-approve/rules/' + encodeURIComponent(rid), { method: 'DELETE' });
          await loadAudit();
          render();
        } catch (err) { toast(err.message, 'danger'); }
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
        render();
      } catch (err) { toast(err.message, 'danger'); }
    };

    var editBtns = document.querySelectorAll('[data-edit-user]');
    for (var i = 0; i < editBtns.length; i++) {
      editBtns[i].onclick = function () {
        var uid = this.getAttribute('data-edit-user');
        var u = state.users.find(function (x) { return x.id === uid; });
        if (!u) return;
        var body =
          '<form id="editUserForm">' +
          '<div class="field-group"><label class="field-label">' + t('显示名称', 'Display Name') + '</label><input class="input" id="euDisplay" value="' + esc(u.displayName || u.username) + '" /></div>' +
          '<div class="field-group"><label class="field-label">' + t('角色', 'Role') + '</label><select class="select" id="euRole"><option value="member"' + (u.role === 'member' ? ' selected' : '') + '>member</option><option value="admin"' + (u.role === 'admin' ? ' selected' : '') + '>admin</option></select></div>' +
          '<div class="field-group"><label class="field-label">' + t('重置密码（留空不改）', 'New Password (optional)') + '</label><input class="input" id="euPassword" type="password" /></div>' +
          '<div class="row" style="justify-content:flex-end;margin-top:14px"><button type="submit" class="btn">' + t('保存修改', 'Save') + '</button></div>' +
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
              render();
            } catch (err) { toast(err.message, 'danger'); }
          };
        });
      };
    }

    var delBtns = document.querySelectorAll('[data-del-user]');
    for (var j = 0; j < delBtns.length; j++) {
      delBtns[j].onclick = async function () {
        var uid = this.getAttribute('data-del-user');
        try {
          await api('/users/' + encodeURIComponent(uid), { method: 'DELETE' });
          toast(t('成员已删除', 'User deleted'), 'success');
          await loadUsers();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }
  }

  function bindDiagnosticsEvents() {
    var expBtn = document.getElementById('exportBackupBtn');
    if (expBtn) expBtn.onclick = async function () {
      var inc = document.getElementById('exportIncludeCreds') && document.getElementById('exportIncludeCreds').checked;
      try {
        var bundle = await api('/backup/export?includeCredentials=' + (inc ? '1' : '0'));
        var blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'rokbot-host-backup-' + new Date().toISOString().slice(0, 10) + '.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        toast(t('配置备份已导出', 'Backup exported'), 'success');
      } catch (e) { toast(e.message, 'danger'); }
    };

    var resBtn = document.getElementById('restoreBackupBtn');
    if (resBtn) resBtn.onclick = async function () {
      var inp = document.getElementById('restoreFileInput');
      var file = inp && inp.files && inp.files[0];
      if (!file) return toast(t('请先选择备份 JSON 文件', 'Select a backup JSON file first'), 'danger');
      try {
        var text = await file.text();
        var parsed = JSON.parse(text);
        await api('/backup/import', { method: 'POST', body: JSON.stringify(parsed) });
        toast(t('配置已恢复', 'Configuration restored'), 'success');
        await loadDiagnostics();
        render();
      } catch (e) { toast(e.message, 'danger'); }
    };

    var whForm = document.getElementById('newWebhookForm');
    if (whForm) whForm.onsubmit = async function (e) {
      e.preventDefault();
      try {
        var r = await api('/webhooks', {
          method: 'POST',
          body: JSON.stringify({ name: document.getElementById('whName').value.trim(), targetUrl: document.getElementById('whUrl').value.trim() })
        });
        openModal(t('Webhook 已创建', 'Webhook Created'), '<p style="font-size:13px">' + t('请妥善保存签名 Secret：', 'Save your signing secret:') + '</p><div class="otp-display" style="font-size:14px;letter-spacing:0.04em;width:100%;word-break:break-all">' + esc(r.secret) + '</div>');
        await loadDiagnostics();
        render();
      } catch (err) { toast(err.message, 'danger'); }
    };

    var testWh = document.querySelectorAll('[data-test-wh]');
    for (var i = 0; i < testWh.length; i++) {
      testWh[i].onclick = async function () {
        var wid = this.getAttribute('data-test-wh');
        try {
          var r = await api('/webhooks/' + encodeURIComponent(wid) + '/test', { method: 'POST', body: '{}' });
          toast(t('Webhook 测试投递: ', 'Webhook test: ') + (r.ok ? 'OK' : (r.error || 'Done')), r.ok !== false ? 'success' : 'danger');
        } catch (e) { toast(e.message, 'danger'); }
      };
    }

    var logWh = document.querySelectorAll('[data-logs-wh]');
    for (var j = 0; j < logWh.length; j++) {
      logWh[j].onclick = async function () {
        var wid = this.getAttribute('data-logs-wh');
        try {
          var r = await api('/webhooks/' + encodeURIComponent(wid) + '/logs');
          var logs = r.logs || r.deliveries || [];
          var html = logs.length
            ? '<table><thead><tr><th>Time</th><th>Status</th><th>Latency</th></tr></thead><tbody>' + logs.map(function (l) {
                return '<tr><td>' + esc(fmtTime(l.receivedAtMs || l.createdAtMs)) + '</td><td>' + esc(String(l.statusCode || l.status || '-')) + '</td><td>' + esc(String(l.latencyMs || 0)) + 'ms</td></tr>';
              }).join('') + '</tbody></table>'
            : '<div style="color:var(--text-muted)">' + t('暂无投递日志', 'No delivery logs yet') + '</div>';
          openModal(t('Webhook 投递日志', 'Webhook Delivery Logs'), html);
        } catch (e) { toast(e.message, 'danger'); }
      };
    }
  }

  applyTheme();
  boot();
})();
`;
