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
    { id: 'gemini', label: 'Gemini', apiFormat: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', defaultModel: 'gemini-2.5-flash' },
    { id: 'groq', label: 'Groq', apiFormat: 'openai', baseUrl: 'https://api.groq.com/openai/v1', defaultModel: 'llama-3.3-70b-versatile' },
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

  var SUPPORTED_LOCALES = [
    ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'], ['en', 'English'],
    ['af', 'Afrikaans'], ['ar', 'العربية'], ['bn', 'বাংলা'],
    ['cs', 'Čeština'], ['da', 'Dansk'], ['de', 'Deutsch'],
    ['el', 'Ελληνικά'], ['es', 'Español'], ['fi', 'Suomi'],
    ['fr', 'Français'], ['ha', 'Hausa'], ['he', 'עברית'],
    ['hi', 'हिन्दी'], ['hu', 'Magyar'], ['id', 'Bahasa Indonesia'],
    ['it', 'Italiano'], ['ja', '日本語'], ['ko', '한국어'],
    ['mr', 'मराठी'], ['nb', 'Norsk bokmål'], ['nl', 'Nederlands'],
    ['pl', 'Polski'], ['pt', 'Português (Brasil)'], ['pt-PT', 'Português (Portugal)'],
    ['ru', 'Русский'], ['sl', 'Slovenščina'], ['sv', 'Svenska'],
    ['sw', 'Kiswahili'], ['ta', 'தமிழ்'], ['te', 'తెలుగు'],
    ['th', 'ไทย'], ['tr', 'Türkçe'], ['uk', 'Українська'],
    ['ur', 'اردو'], ['vi', 'Tiếng Việt']
  ];
  var RTL_LOCALES = { ar: true, he: true, ur: true };
  var localePacks = {};
  function normalizeLang(raw) {
    if (!raw || raw === 'zh') return 'zh-CN';
    var s = String(raw).trim().replace(/_/g, '-');
    var low = s.toLowerCase();
    if (low === 'zh-cn' || low === 'zh-sg' || low.indexOf('zh-hans') === 0) return 'zh-CN';
    if (low === 'zh-tw' || low === 'zh-hk' || low === 'zh-mo' || low.indexOf('zh-hant') === 0) return 'zh-TW';
    if (low === 'pt-pt') return 'pt-PT';
    if (low === 'pt' || low === 'pt-br') return 'pt';
    if (low === 'no' || low === 'nb' || low === 'nn') return 'nb';
    if (low === 'iw') return 'he';
    if (low === 'in') return 'id';
    for (var i = 0; i < SUPPORTED_LOCALES.length; i++) {
      if (SUPPORTED_LOCALES[i][0].toLowerCase() === low) return SUPPORTED_LOCALES[i][0];
    }
    var pri = low.split('-')[0];
    for (var j = 0; j < SUPPORTED_LOCALES.length; j++) {
      if (SUPPORTED_LOCALES[j][0].toLowerCase() === pri) return SUPPORTED_LOCALES[j][0];
    }
    return 'en';
  }
  function applyDocLocale(code) {
    document.documentElement.lang = code;
    document.documentElement.dir = RTL_LOCALES[code] ? 'rtl' : 'ltr';
  }
  async function loadAdminLocalePack(code) {
    var norm = normalizeLang(code);
    if (norm === 'zh-CN' || norm === 'en' || localePacks[norm]) return;
    try {
      var res = await fetch('/admin/api/locales/' + encodeURIComponent(norm));
      if (res.ok) {
        var j = await res.json();
        if (j && j.messages && typeof j.messages === 'object') {
          localePacks[norm] = j.messages;
        }
      }
    } catch (e) {}
  }
  function langSelectHtml(id) {
    var cur = normalizeLang(state.lang);
    var opts = SUPPORTED_LOCALES.map(function (entry) {
      return '<option value="' + esc(entry[0]) + '"' + (cur === entry[0] ? ' selected' : '') + '>' + esc(entry[1]) + '</option>';
    }).join('');
    return '<select id="' + esc(id) + '" class="select" data-select-pill="1">' + opts + '</select>';
  }

  var state = {
    lang: normalizeLang(localStorage.getItem(LANG_KEY) || 'zh-CN'),
    theme: localStorage.getItem(THEME_KEY) || 'auto',
    page: localStorage.getItem(NAV_KEY) || 'overview',
    authenticated: false,
    initialized: true,
    legacyMigrateTab: 'remote',
    legacyMigratePreview: null,
    legacyMigrateResult: null,
    legacyMigrateBusy: false,
    legacyMigrateOverrides: {},
    user: null,
    sessionMeta: { publicUrl: '', webLoginUrl: '/web/login', webClientAvailable: true },
    status: { hostVersion: '0.1.0-native', demoLlm: true },
    showLoginPw: false,
    overviewRange: 'today',
    chartGranularity: 'hour',
    overview: null,
    bots: [],
    selectedBotId: null,
    botPermissionsById: {},
    modelResp: null,
    modelPresets: [],
    oauthCatalog: [],
    oauthAccounts: [],
    modelsSubTab: 'providers',
    modelsSearch: '',
    routingLog: [],
    routingLogOpen: false,
    profileTestResults: {},
    mediaConfig: null,
    connectors: [],
    connectorCatalog: BUILTIN_CONNECTOR_CATALOG,
    connectorCategory: 'all',
    connectorSearch: '',
    plugins: [],
    pluginCatalog: [],
    pluginCategory: 'all',
    pluginSearch: '',
    computers: [],
    devices: [],
    autoApprove: { enabled: false, rules: [], audit: [] },
    users: [],
    diagnostics: null,
    tenantSettings: null,
    boxConfig: null,
    boxDoctor: null,
    boxes: [],
    webhooks: [],
    sidebarOpen: false
  };

  function t(zh, en) {
    var code = normalizeLang(state.lang);
    if (code === 'zh-CN') return zh;
    if (code === 'en') return en;
    var pack = localePacks[code];
    if (pack && typeof pack[en] === 'string' && pack[en]) return pack[en];
    return en;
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

  async function setLang(nextLang) {
    var code = normalizeLang(nextLang);
    state.lang = code;
    try { localStorage.setItem(LANG_KEY, code); } catch (e) {}
    applyDocLocale(code);
    await loadAdminLocalePack(code);
    render();
  }

  function toggleLang() {
    var code = normalizeLang(state.lang);
    void setLang(code === 'zh-CN' ? 'en' : 'zh-CN');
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

  var CHECK_SVG = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="2.2 6.2 4.8 8.8 9.8 3.2"/></svg>';
  var CHEV_SVG = '<svg class="rok-select-chev" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 6 8 10 12 6"/></svg>';
  var activeCustomSelectCleanup = null;

  function closeAllCustomSelects() {
    if (activeCustomSelectCleanup) {
      var fn = activeCustomSelectCleanup;
      activeCustomSelectCleanup = null;
      fn();
    }
  }

  function enhanceCustomSelects(container) {
    var scope = container || document;
    var selects = scope.querySelectorAll('select.select:not([data-rok-enhanced])');
    for (var i = 0; i < selects.length; i++) {
      (function (sel) {
        sel.setAttribute('data-rok-enhanced', '1');
        var isPill = sel.getAttribute('data-select-pill') === '1' || (sel.style.borderRadius && sel.style.borderRadius.indexOf('999') !== -1);
        var wrap = document.createElement('div');
        wrap.className = 'rok-select' + (isPill ? ' rok-select-pill' : '');
        var layoutProps = ['flex', 'width', 'minWidth', 'maxWidth'];
        for (var p = 0; p < layoutProps.length; p++) {
          var prop = layoutProps[p];
          if (sel.style[prop]) {
            wrap.style[prop] = sel.style[prop];
            sel.style[prop] = '';
          }
        }
        if (sel.parentNode) {
          sel.parentNode.insertBefore(wrap, sel);
        }
        wrap.appendChild(sel);
        sel.classList.add('rok-select-native');
        sel.setAttribute('tabindex', '-1');
        sel.setAttribute('aria-hidden', 'true');

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rok-select-btn';
        btn.setAttribute('aria-haspopup', 'listbox');
        btn.setAttribute('aria-expanded', 'false');
        if (sel.disabled) btn.disabled = true;

        var labelSpan = document.createElement('span');
        labelSpan.className = 'rok-select-label';
        btn.appendChild(labelSpan);
        btn.insertAdjacentHTML('beforeend', CHEV_SVG);
        wrap.appendChild(btn);

        var syncLabel = function () {
          var opt = sel.options[sel.selectedIndex];
          labelSpan.textContent = opt ? opt.textContent : '';
          btn.disabled = sel.disabled;
        };
        syncLabel();
        sel.addEventListener('change', syncLabel);

        var openMenu = function () {
          if (sel.disabled) return;
          var alreadyOpen = btn.getAttribute('aria-expanded') === 'true';
          closeAllCustomSelects();
          if (alreadyOpen) return;

          var rect = btn.getBoundingClientRect();
          var menu = document.createElement('div');
          menu.className = 'rok-select-menu';
          menu.setAttribute('role', 'listbox');
          var minW = Math.max(150, Math.round(rect.width));
          menu.style.minWidth = minW + 'px';
          menu.style.maxWidth = Math.min(340, window.innerWidth - 16) + 'px';

          var totalOpts = sel.options.length;
          var searchInput = null;
          if (totalOpts >= 10) {
            searchInput = document.createElement('input');
            searchInput.type = 'text';
            searchInput.className = 'rok-select-search';
            searchInput.placeholder = t('搜索选项...', 'Search...');
            menu.appendChild(searchInput);
          }

          var listEl = document.createElement('div');
          listEl.className = 'rok-select-list';
          menu.appendChild(listEl);

          var activeIdx = -1;
          var visibleBtns = [];

          var renderOpts = function (filter) {
            var q = String(filter || '').trim().toLowerCase();
            listEl.innerHTML = '';
            visibleBtns = [];
            activeIdx = -1;
            var curVal = sel.value;
            for (var k = 0; k < sel.options.length; k++) {
              (function (opt) {
                var txt = String(opt.textContent || '');
                if (q && txt.toLowerCase().indexOf(q) === -1 && String(opt.value || '').toLowerCase().indexOf(q) === -1) {
                  return;
                }
                var isSel = opt.value === curVal;
                var optBtn = document.createElement('button');
                optBtn.type = 'button';
                optBtn.className = 'rok-select-option' + (isSel ? ' is-selected' : '');
                optBtn.setAttribute('role', 'option');
                optBtn.setAttribute('aria-selected', isSel ? 'true' : 'false');
                if (opt.disabled) optBtn.disabled = true;

                var lbl = document.createElement('span');
                lbl.className = 'rok-select-option-label';
                lbl.textContent = txt;
                optBtn.appendChild(lbl);
                if (isSel) {
                  var chk = document.createElement('span');
                  chk.className = 'rok-select-check';
                  chk.innerHTML = CHECK_SVG;
                  optBtn.appendChild(chk);
                }
                optBtn.onclick = function (ev) {
                  ev.stopPropagation();
                  var changed = sel.value !== opt.value;
                  sel.value = opt.value;
                  syncLabel();
                  closeAllCustomSelects();
                  if (changed) {
                    sel.dispatchEvent(new Event('change', { bubbles: true }));
                  }
                  btn.focus();
                };
                listEl.appendChild(optBtn);
                if (isSel) activeIdx = visibleBtns.length;
                visibleBtns.push(optBtn);
              })(sel.options[k]);
            }
            if (visibleBtns.length === 0) {
              var empty = document.createElement('div');
              empty.className = 'rok-select-empty';
              empty.textContent = t('无匹配项', 'No matches');
              listEl.appendChild(empty);
            }
          };

          renderOpts('');
          document.body.appendChild(menu);
          btn.setAttribute('aria-expanded', 'true');

          // Position with automatic upward flip when near viewport bottom
          var positionMenu = function () {
            var r = btn.getBoundingClientRect();
            var spaceBelow = window.innerHeight - r.bottom - 10;
            var spaceAbove = r.top - 10;
            var menuH = Math.min(310, menu.offsetHeight || 240);
            var menuW = Math.max(minW, menu.offsetWidth || minW);
            var left = r.left;
            if (left + menuW > window.innerWidth - 8) {
              left = Math.max(8, r.right - menuW);
            }
            menu.style.left = Math.round(left) + 'px';
            if (spaceBelow < Math.min(240, menuH) && spaceAbove > spaceBelow) {
              menu.style.top = 'auto';
              menu.style.bottom = Math.round(window.innerHeight - r.top + 6) + 'px';
              listEl.style.maxHeight = Math.max(120, Math.min(260, spaceAbove - 52)) + 'px';
            } else {
              menu.style.bottom = 'auto';
              menu.style.top = Math.round(r.bottom + 6) + 'px';
              listEl.style.maxHeight = Math.max(120, Math.min(260, spaceBelow - 52)) + 'px';
            }
          };
          positionMenu();

          var selectedEl = listEl.querySelector('.is-selected');
          if (selectedEl && typeof selectedEl.scrollIntoView === 'function') {
            selectedEl.scrollIntoView({ block: 'nearest' });
          }
          if (searchInput) {
            searchInput.focus();
            searchInput.oninput = function () {
              renderOpts(searchInput.value);
              positionMenu();
            };
          }

          var setActive = function (idx) {
            if (visibleBtns.length === 0) return;
            if (activeIdx >= 0 && visibleBtns[activeIdx]) visibleBtns[activeIdx].classList.remove('is-active');
            activeIdx = (idx + visibleBtns.length) % visibleBtns.length;
            var target = visibleBtns[activeIdx];
            target.classList.add('is-active');
            if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'nearest' });
          };

          var onDocClick = function (ev) {
            if (!menu.contains(ev.target) && !wrap.contains(ev.target)) {
              closeAllCustomSelects();
            }
          };
          var onKey = function (ev) {
            if (ev.key === 'Escape') {
              ev.preventDefault();
              closeAllCustomSelects();
              btn.focus();
            } else if (ev.key === 'ArrowDown') {
              ev.preventDefault();
              setActive(activeIdx + 1);
            } else if (ev.key === 'ArrowUp') {
              ev.preventDefault();
              setActive(activeIdx - 1);
            } else if (ev.key === 'Enter' && activeIdx >= 0 && visibleBtns[activeIdx] && document.activeElement !== btn) {
              ev.preventDefault();
              visibleBtns[activeIdx].click();
            }
          };
          var onResize = function () { closeAllCustomSelects(); };
          var onScroll = function (ev) {
            if (ev && menu.contains(ev.target)) return;
            positionMenu();
          };

          setTimeout(function () {
            document.addEventListener('mousedown', onDocClick, true);
          }, 0);
          document.addEventListener('keydown', onKey, true);
          window.addEventListener('resize', onResize);
          window.addEventListener('scroll', onScroll, true);

          activeCustomSelectCleanup = function () {
            btn.setAttribute('aria-expanded', 'false');
            document.removeEventListener('mousedown', onDocClick, true);
            document.removeEventListener('keydown', onKey, true);
            window.removeEventListener('resize', onResize);
            window.removeEventListener('scroll', onScroll, true);
            if (menu.parentNode) menu.parentNode.removeChild(menu);
          };
        };

        btn.onclick = function (ev) {
          ev.stopPropagation();
          openMenu();
        };
      })(selects[i]);
    }
  }

  function enhanceCustomFileInputs(container) {
    var scope = container || document;
    var inputs = scope.querySelectorAll('input[type="file"]:not([data-rok-enhanced])');
    for (var i = 0; i < inputs.length; i++) {
      (function (inp) {
        inp.setAttribute('data-rok-enhanced', '1');
        var wrap = document.createElement('div');
        wrap.className = 'rok-file-picker';
        if (inp.style.flex) { wrap.style.flex = inp.style.flex; inp.style.flex = ''; }
        if (inp.style.marginBottom) { wrap.style.marginBottom = inp.style.marginBottom; inp.style.marginBottom = ''; }
        if (inp.style.width === '100%') { wrap.style.width = '100%'; inp.style.width = ''; }
        if (inp.parentNode) inp.parentNode.insertBefore(wrap, inp);
        inp.classList.add('rok-file-native');
        inp.setAttribute('tabindex', '-1');
        wrap.appendChild(inp);

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rok-file-btn';
        btn.textContent = t('选择文件', 'Choose file');
        btn.onclick = function () { inp.click(); };
        var nameEl = document.createElement('span');
        nameEl.className = 'rok-file-name';
        nameEl.textContent = t('未选择文件', 'No file selected');
        wrap.appendChild(btn);
        wrap.appendChild(nameEl);

        inp.addEventListener('change', function () {
          var files = inp.files;
          if (files && files.length > 0) {
            nameEl.textContent = files.length === 1 ? files[0].name : files.length + t(' 个文件', ' files');
          } else {
            nameEl.textContent = t('未选择文件', 'No file selected');
          }
        });
      })(inputs[i]);
    }
  }

  function checkboxHtml(id, checked, label, dataAttr) {
    return (
      '<label class="rok-check">' +
      '<input type="checkbox" ' + (id ? 'id="' + esc(id) + '" ' : '') + (dataAttr || '') + (checked ? ' checked' : '') + ' />' +
      '<span class="rok-check-box">' + CHECK_SVG + '</span>' +
      '<span>' + label + '</span>' +
      '</label>'
    );
  }

  function openModal(title, bodyHtml, onMount) {
    closeAllCustomSelects();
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
    enhanceCustomSelects(root);
    enhanceCustomFileInputs(root);
    var close = function () {
      closeAllCustomSelects();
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
      state.sessionMeta = {
        publicUrl: sess.publicUrl || window.location.origin,
        webLoginUrl: sess.webLoginUrl || '/web/login',
        webClientAvailable: sess.webClientAvailable !== false
      };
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
      } else if (page === 'bots') {
        await loadBots();
      } else if (page === 'models') {
        await loadModels();
      } else if (page === 'media') {
        await loadMedia();
      } else if (page === 'connectors') {
        await loadConnectors();
      } else if (page === 'plugins') {
        await loadPlugins();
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
    var results = await Promise.all([
      api('/model'),
      api('/models/presets').catch(function () { return { presets: [] }; }),
      api('/model/oauth/catalog').catch(function () { return { catalog: [], accounts: [] }; })
    ]);
    state.modelResp = results[0];
    state.modelPresets = results[1].presets || [];
    state.oauthCatalog = results[2].catalog || [];
    state.oauthAccounts = results[2].accounts || [];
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

  function isMcpConnectorDuplicate(id) {
    if (!id || id === 'cua-driver') return false;
    if (id.indexOf('mcp-') === 0) return true;
    return BUILTIN_CONNECTOR_CATALOG.some(function (c) { return c.id === id; });
  }

  async function loadPlugins() {
    var res = await Promise.all([
      api('/plugins').catch(function () { return { plugins: [] }; }),
      api('/plugins/marketplace').catch(function () { return { items: [] }; })
    ]);
    state.plugins = (res[0].plugins || []).filter(function (p) { return !isMcpConnectorDuplicate(p.id); });
    state.pluginCatalog = (res[1].items || []).filter(function (p) { return !isMcpConnectorDuplicate(p.id); });
  }

  async function loadBots() {
    var res = await Promise.all([
      api('/agents').catch(function () { return { agents: [] }; }),
      api('/model').catch(function () { return null; }),
      api('/connectors').catch(function () { return { connectors: [] }; }),
      api('/webhooks').catch(function () { return { webhooks: [] }; })
    ]);
    state.bots = res[0].agents || [];
    if (res[1]) state.modelResp = res[1];
    state.connectors = res[2].connectors || res[2].items || [];
    state.webhooks = res[3].webhooks || [];
    if (!state.selectedBotId && state.bots.length > 0) {
      state.selectedBotId = state.bots[0].id;
    }
    var permsEntries = await Promise.all(
      state.bots.map(function (b) {
        return api('/agents/' + encodeURIComponent(b.id) + '/tool-permissions')
          .then(function (p) { return [b.id, p]; })
          .catch(function () { return [b.id, { agentId: b.id, defaultLevel: 'ask', tools: {}, connectors: {} }]; });
      })
    );
    var map = {};
    permsEntries.forEach(function (pair) { map[pair[0]] = pair[1]; });
    state.botPermissionsById = map;
  }

  async function loadDevices() {
    var res = await Promise.all([
      api('/devices'),
      api('/users').catch(function () { return { users: [] }; }),
      api('/computers').catch(function () { return localApi('/computers').catch(function () { return { computers: [] }; }); })
    ]);
    state.devices = res[0].devices || [];
    state.users = res[1].users || [];
    state.computers = res[2].computers || [];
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

  function render() {
    closeAllCustomSelects();
    var root = document.getElementById('app');
    if (!root) return;
    if (!state.authenticated) {
      root.innerHTML = renderLoginScreen();
      bindLoginEvents();
      enhanceCustomSelects(root);
      enhanceCustomFileInputs(root);
      return;
    }
    root.innerHTML = renderShell();
    bindShellEvents();
    bindPageEvents();
    enhanceCustomSelects(root);
    enhanceCustomFileInputs(root);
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
      langSelectHtml('loginLangSelect') +
      '</div>' +
      '<div class="auth-card">' +
      '<div class="auth-brand">' +
      RokBotSvg.livingLogo(68, 'login-logo', true) +
      '<h1>' + (isSetup ? t('初始化 RokBot Host', 'Set up RokBot Host') : t('RokBot Host 管理台', 'RokBot Host Admin')) + '</h1>' +
      '<p>' + (isSetup ? t('创建首个管理员账号以启用远程控制与客户端登录', 'Create the first administrator account to manage bots & client sign-in') : t('登录主机控制台管理模型、连接器与安全策略', 'Sign in to manage models, connectors & security')) + '</p>' +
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
      '<a href="/web/" style="color:var(--text-primary);font-weight:600;text-decoration:underline">' + t('打开工作区 (/web/) →', 'Open Workspace (/web/) →') + '</a>' +
      '</div>' +
      '</div>' +
      '</div>'
    );
  }

  function bindLoginEvents() {
    var themeBtn = document.getElementById('loginThemeBtn');
    if (themeBtn) themeBtn.onclick = toggleTheme;
    var langSel = document.getElementById('loginLangSelect');
    if (langSel) langSel.onchange = function () { void setLang(this.value); };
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
          { id: 'overview', icon: 'overview', label: t('总览', 'Overview') },
          { id: 'bots', icon: 'bots', label: t('Bot 与权限', 'Bots & Permissions') }
        ]
      },
      {
        label: t('能力配置', 'Capabilities'),
        items: [
          { id: 'models', icon: 'models', label: t('模型与路由', 'Models & Routing') },
          { id: 'media', icon: 'media', label: t('语音与媒体', 'Voice & Media') },
          { id: 'connectors', icon: 'connectors', label: t('连接器与 CUA', 'Connectors & CUA') },
          { id: 'plugins', icon: 'connectors', label: t('插件扩展平台', 'Plugins & UI Slots') }
        ]
      },
      {
        label: t('安全与设备', 'Security & Devices'),
        items: [
          { id: 'devices', icon: 'devices', label: t('设备与会话', 'Devices & Sessions') },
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
      '<button type="button" class="pill-btn" id="sbThemeBtn">' + RokBotSvg.icon(dark ? 'sun' : 'moon', 13) + '<span>' + (dark ? t('浅色', 'Light') : t('深色', 'Dark')) + '</span></button>' +
      langSelectHtml('sbLangSelect') +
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
    var sbLang = document.getElementById('sbLangSelect');
    if (sbLang) sbLang.onchange = function () { void setLang(this.value); };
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
    if (state.page === 'bots') return renderBotsPage();
    if (state.page === 'models') return renderModelsPage();
    if (state.page === 'media') return renderMediaPage();
    if (state.page === 'connectors') return renderConnectorsPage();
    if (state.page === 'plugins') return renderPluginsPage();
    if (state.page === 'devices') return renderDevicesPage();
    if (state.page === 'audit') return renderAuditPage();
    if (state.page === 'users') return renderUsersPage();
    if (state.page === 'diagnostics') return renderDiagnosticsPage();
    return renderOverviewPage();
  }

  /* ========================== 1B. BOTS & PERMISSIONS PAGE ========================== */
  var CUA_PERM_TOOLS = [
    'cua_screenshot',
    'cua_ui_tree',
    'cua_click',
    'cua_type_text',
    'cua_hotkey',
    'cua_launch_app',
    'cua_clipboard_write'
  ];

  function renderBotsPage() {
    var bots = state.bots || [];
    var modelCfg = (state.modelResp && state.modelResp.config) || {};
    var profiles = modelCfg.profiles || [];
    var botRoutes = modelCfg.botRoutes || {};
    var defRoute = modelCfg.defaultRoute || {};
    var profileName = function (pid) {
      var p = profiles.find(function (x) { return x.id === pid; });
      return p ? (p.name || p.model || pid) : (pid || t('默认路由', 'Default route'));
    };

    var selected = bots.find(function (b) { return b.id === state.selectedBotId; }) || bots[0] || null;
    var selectedPerms = selected
      ? (state.botPermissionsById[selected.id] || { agentId: selected.id, defaultLevel: 'ask', tools: {}, connectors: {} })
      : null;

    var botRows = bots.map(function (b) {
      var perms = state.botPermissionsById[b.id] || { defaultLevel: 'ask', tools: {}, connectors: {} };
      var route = botRoutes[b.id] || defRoute;
      var isSel = selected && selected.id === b.id;
      var lvlBadge = perms.defaultLevel === 'allow'
        ? '<span class="badge badge-success">allow</span>'
        : (perms.defaultLevel === 'deny' ? '<span class="badge badge-danger">deny</span>' : '<span class="badge badge-info">ask</span>');
      return (
        '<tr style="' + (isSel ? 'background:var(--bg-hover)' : '') + '">' +
        '<td><div class="row" style="gap:10px;flex-wrap:nowrap">' +
        RokBotSvg.botAvatar(b.avatarStyle || 'orb', b.avatarColor || 'blue', 34) +
        '<div><strong>' + esc(b.name || b.id) + '</strong><div style="font-size:11.5px;color:var(--text-muted)" class="mono">' + esc(b.id) + '</div></div>' +
        '</div></td>' +
        '<td>' + (b.isGroup ? '<span class="badge badge-info">' + t('群聊', 'Group') + '</span>' : '<span class="badge">Bot</span>') + '</td>' +
        '<td style="font-size:12.5px">' + esc(profileName(route && route.profileId)) + '</td>' +
        '<td>' + lvlBadge + '</td>' +
        '<td><button type="button" class="btn btn-secondary btn-xs" data-select-bot="' + esc(b.id) + '">' + t('权限', 'Policy') + '</button></td>' +
        '</tr>'
      );
    }).join('');

    var permEditorHtml = '';
    if (selected && selectedPerms) {
      var connList = [{ id: 'cua-driver', name: 'CUA GUI Driver (cua-driver)' }].concat(
        (state.connectors || []).filter(function (c) { return c.id !== 'cua-driver'; }).map(function (c) { return { id: c.id, name: c.name || c.id }; })
      );
      var connRows = connList.map(function (c) {
        var cur = (selectedPerms.connectors && selectedPerms.connectors[c.id]) || '';
        return (
          '<div class="row" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border-subtle)">' +
          '<span style="font-size:13px">' + esc(c.name) + ' <span class="mono" style="font-size:11px;color:var(--text-muted)">(' + esc(c.id) + ')</span></span>' +
          '<select class="select" style="width:140px" data-bot-conn-perm="' + esc(c.id) + '">' +
          '<option value=""' + (!cur ? ' selected' : '') + '>' + t('继承默认', 'Inherit') + '</option>' +
          '<option value="allow"' + (cur === 'allow' ? ' selected' : '') + '>allow</option>' +
          '<option value="ask"' + (cur === 'ask' ? ' selected' : '') + '>ask</option>' +
          '<option value="deny"' + (cur === 'deny' ? ' selected' : '') + '>deny</option>' +
          '</select>' +
          '</div>'
        );
      }).join('');

      var toolNames = CUA_PERM_TOOLS.slice();
      Object.keys(selectedPerms.tools || {}).forEach(function (tk) {
        if (toolNames.indexOf(tk) < 0) toolNames.push(tk);
      });
      var toolRows = toolNames.map(function (tn) {
        var cur = (selectedPerms.tools && selectedPerms.tools[tn]) || '';
        return (
          '<div class="row" style="justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--border-subtle)">' +
          '<span class="mono" style="font-size:12.5px">' + esc(tn) + '</span>' +
          '<select class="select" style="width:140px" data-bot-tool-perm="' + esc(tn) + '">' +
          '<option value=""' + (!cur ? ' selected' : '') + '>' + t('继承默认', 'Inherit') + '</option>' +
          '<option value="allow"' + (cur === 'allow' ? ' selected' : '') + '>allow</option>' +
          '<option value="ask"' + (cur === 'ask' ? ' selected' : '') + '>ask</option>' +
          '<option value="deny"' + (cur === 'deny' ? ' selected' : '') + '>deny</option>' +
          '</select>' +
          '</div>'
        );
      }).join('');

      var botWebhooks = (state.webhooks || []).filter(function (w) {
        return (w.agent_id || w.agentId) === selected.id;
      });
      var botWhRows = botWebhooks.map(function (w) {
        return (
          '<tr>' +
          '<td><strong>' + esc(w.name) + '</strong></td>' +
          '<td class="mono" style="max-width:220px;overflow:hidden;text-overflow:ellipsis">' + esc(w.target_url || w.targetUrl || '') + '</td>' +
          '<td>' + switchHtml('', Boolean(w.enabled), 'data-toggle-wh="' + esc(w.id) + '"') + '</td>' +
          '<td>' + esc(w.last_status || '-') + '</td>' +
          '<td class="row" style="gap:6px">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-test-wh="' + esc(w.id) + '">' + t('测试', 'Test') + '</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-logs-wh="' + esc(w.id) + '">' + t('日志', 'Logs') + '</button>' +
          '<button type="button" class="btn btn-danger btn-sm" data-del-wh="' + esc(w.id) + '">' + t('删除', 'Delete') + '</button>' +
          '</td>' +
          '</tr>'
        );
      }).join('');

      var botWebhooksHtml = (
        '<div class="card" style="margin-top:16px" id="botWebhooksCard">' +
        '<div class="row" style="justify-content:space-between;margin-bottom:10px">' +
        '<div><strong style="font-size:15px">' + esc(selected.name || selected.id) + ' · ' + t('任务 Webhooks', 'Per-Bot Task Webhooks') + '</strong>' +
        '<div style="font-size:12px;color:var(--text-secondary)">' + t('仅绑定当前 Bot 的入站/出站任务触发器', 'Scoped inbound & outbound task triggers for this Bot only') + '</div></div>' +
        '</div>' +
        '<form id="newBotWebhookForm" data-bot-webhook-agent="' + esc(selected.id) + '" class="row" style="margin-bottom:12px">' +
        '<input class="input" id="botWhName" style="width:180px" placeholder="' + t('Webhook 名称', 'Webhook name') + '" required />' +
        '<input class="input" id="botWhUrl" style="flex:1;min-width:220px" placeholder="https://example.com/hooks/rokbot (' + t('可选，留空为入站触发', 'optional for inbound-only') + ')" />' +
        '<button type="submit" class="btn btn-sm">' + t('添加 Webhook', 'Add') + '</button>' +
        '</form>' +
        '<div class="table-wrap"><table><thead><tr><th>' + t('名称', 'Name') + '</th><th>Target URL</th><th>' + t('启用', 'Enabled') + '</th><th>' + t('状态', 'Status') + '</th><th></th></tr></thead><tbody>' +
        (botWhRows || '<tr><td colspan="5" style="color:var(--text-muted)">' + t('该 Bot 暂无任务 Webhook', 'No webhooks for this Bot') + '</td></tr>') +
        '</tbody></table></div>' +
        '</div>'
      );

      permEditorHtml = (
        '<div class="card" style="margin-top:16px" id="botPermissionsCard">' +
        '<div class="row" style="justify-content:space-between;margin-bottom:12px">' +
        '<div class="row" style="gap:10px">' +
        RokBotSvg.botAvatar(selected.avatarStyle || 'orb', selected.avatarColor || 'blue', 38) +
        '<div><strong style="font-size:15px">' + esc(selected.name || selected.id) + ' · ' + t('工具权限策略', 'Tool Permission Policy') + '</strong>' +
        '<div style="font-size:12px;color:var(--text-secondary)">' + esc(selected.title || selected.description || selected.id) + '</div></div>' +
        '</div>' +
        '<button type="button" class="btn" id="saveBotPermsBtn" data-save-bot-perms="' + esc(selected.id) + '">' + t('保存权限策略', 'Save Permissions') + '</button>' +
        '</div>' +
        '<div class="field-group">' +
        '<label class="field-label">' + t('默认工具审批策略', 'Default Tool Permission Level') + '</label>' +
        '<select class="select" id="botDefaultPermLevel" style="max-width:220px">' +
        '<option value="allow"' + (selectedPerms.defaultLevel === 'allow' ? ' selected' : '') + '>' + t('允许 (allow)', 'Allow (allow)') + '</option>' +
        '<option value="ask"' + (selectedPerms.defaultLevel === 'ask' ? ' selected' : '') + '>' + t('每次询问 (ask)', 'Ask (ask)') + '</option>' +
        '<option value="deny"' + (selectedPerms.defaultLevel === 'deny' ? ' selected' : '') + '>' + t('禁止 (deny)', 'Deny (deny)') + '</option>' +
        '</select>' +
        '</div>' +
        '<div class="grid-2">' +
        '<div><div style="font-weight:600;font-size:13px;margin-bottom:6px">' + t('连接器级权限覆盖', 'Connector Overrides') + '</div>' + connRows + '</div>' +
        '<div><div style="font-weight:600;font-size:13px;margin-bottom:6px">' + t('工具级权限覆盖 (CUA / 工具)', 'Per-Tool Overrides (CUA / Tools)') + '</div>' + toolRows + '</div>' +
        '</div>' +
        '</div>' +
        botWebhooksHtml
      );
    }

    return (
      '<section data-page="bots">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('Bot 与权限管理', 'Bots & Permissions') + '</h1><p class="page-sub">' + t('查看主机全部 Bot、模型路由与逐 Bot 工具/连接器权限策略', 'Inspect all Bots, model routes & configure per-Bot connector and tool permissions') + '</p></div>' +
      '<button type="button" class="btn btn-secondary" id="refreshBotsBtn">' + t('刷新列表', 'Refresh') + '</button>' +
      '</div>' +
      '<div class="card-flush table-wrap"><table><thead><tr><th>Bot</th><th>' + t('类型', 'Type') + '</th><th>' + t('模型路由', 'Model Route') + '</th><th>' + t('默认权限', 'Default Policy') + '</th><th></th></tr></thead><tbody>' +
      (botRows || '<tr><td colspan="5" style="color:var(--text-muted)">' + t('暂无 Bot', 'No bots found') + '</td></tr>') +
      '</tbody></table></div>' +
      permEditorHtml +
      '</section>'
    );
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
        RokBotSvg.botAvatar(styleId, a.avatarColor, 54, a.avatarShape) +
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
      '<button type="button" class="btn btn-pill" id="ovGoUsersBtn">' + t('管理成员账号', 'Manage Users') + '</button>' +
      '<a href="/web/" class="btn btn-secondary btn-pill">' + t('打开工作区 (/web/) →', 'Open Workspace (/web/) →') + '</a>' +
      '</div>' +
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
      '<strong>' + t('已登录设备与会话', 'Devices & Active Sessions') + '</strong>' +
      '<span class="spacer"></span>' +
      '<button type="button" class="btn btn-secondary btn-xs" id="ovGoDevices">' + t('会话', 'Sessions') + '</button>' +
      '</div>' +
      '<div style="font-size:28px;font-weight:700;margin:6px 0">' + activeDevicesCount + '</div>' +
      '<div style="font-size:13px;color:var(--text-secondary)">' +
      t('活跃会话设备数 · 共 ', 'Active device sessions · ') + agents.length + t(' 个 Bot/群组', ' Bots & Groups') +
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
  function resolveModelBrandKey(name, baseUrl, extra) {
    var nameExtra = ((name || '') + ' ' + (extra || '')).toLowerCase();
    var url = (baseUrl || '').toLowerCase();
    var hay = nameExtra + ' ' + url;
    if (hay.indexOf('copilot') !== -1 || hay.indexOf('github') !== -1) return 'github-copilot';
    if (hay.indexOf('gemini') !== -1 || hay.indexOf('google') !== -1 || hay.indexOf('antigravity') !== -1) return 'google';
    if (hay.indexOf('anthropic') !== -1 || hay.indexOf('claude') !== -1) return 'anthropic';
    if (hay.indexOf('deepseek') !== -1) return 'deepseek';
    if (hay.indexOf('qwen') !== -1 || hay.indexOf('dashscope') !== -1 || hay.indexOf('tongyi') !== -1) return 'qwen';
    if (hay.indexOf('xai') !== -1 || hay.indexOf('grok') !== -1) return 'xai';
    if (hay.indexOf('groq') !== -1) return 'groq';
    if (hay.indexOf('openrouter') !== -1) return 'openrouter';
    if (hay.indexOf('ollama') !== -1 || hay.indexOf('11434') !== -1) return 'ollama';
    if (hay.indexOf('moonshot') !== -1 || hay.indexOf('kimi') !== -1) return 'moonshot';
    if (hay.indexOf('zhipu') !== -1 || hay.indexOf('glm') !== -1 || hay.indexOf('bigmodel') !== -1) return 'zhipu';
    if (hay.indexOf('minimax') !== -1) return 'minimax';
    if (hay.indexOf('silicon') !== -1) return 'siliconflow';
    if (hay.indexOf('lm studio') !== -1 || hay.indexOf('1234') !== -1) return 'lmstudio';
    if (nameExtra.indexOf('openai') !== -1 || url.indexOf('api.openai.com') !== -1 || hay.indexOf('chatgpt') !== -1 || hay.indexOf('codex') !== -1 || hay.indexOf('gpt') !== -1) return 'openai';
    if (hay.indexOf('demo') !== -1) return 'demo';
    return 'custom-oauth';
  }

  function renderBrandLogoTile(key, label, sizeCls) {
    var k = String(key || '').toLowerCase();
    var px = sizeCls === 'sm' ? 34 : (sizeCls === 'lg' ? 44 : 40);
    var br = sizeCls === 'sm' ? 10 : 12;
    var bg = '#F4F4F5';
    var border = '1px solid rgba(15,23,42,0.08)';
    var svg = '';

    if (k === 'openai') {
      bg = '#10A37F'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2c2.1 0 3.9 1.2 4.7 3 1.9.3 3.5 1.8 3.9 3.7.4 1.9-.4 3.9-2 5 .3 1.9-.7 3.8-2.4 4.7-1.7.9-3.8.6-5.2-.7-1.4 1.3-3.5 1.6-5.2.7-1.7-.9-2.7-2.8-2.4-4.7-1.6-1.1-2.4-3.1-2-5 .4-1.9 2-3.4 3.9-3.7.8-1.8 2.6-3 4.7-3z"/><circle cx="12" cy="12" r="2.6"/></svg>';
    } else if (k === 'anthropic' || k === 'claude') {
      bg = '#D97757'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none"><path d="M14.2 5.2h2.4L21 18.8h-2.5l-1.1-3.3h-4.1l-1.1 3.3H9.7l4.5-13.6zm-.1 8.1h2.5l-1.2-3.9-1.3 3.9zM7.6 5.2H10L5.5 18.8H3L7.6 5.2z" fill="#fff"/></svg>';
    } else if (k === 'google' || k === 'gemini' || k === 'gemini-cli') {
      bg = '#FFFFFF';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%"><defs><linearGradient id="rbGem" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#4285F4"/><stop offset="50%" stop-color="#8B5CF6"/><stop offset="100%" stop-color="#EC4899"/></linearGradient></defs><path d="M12 2.5C12.8 7.5 16.5 11.2 21.5 12C16.5 12.8 12.8 16.5 12 21.5C11.2 16.5 7.5 12.8 2.5 12C7.5 11.2 11.2 7.5 12 2.5Z" fill="url(#rbGem)"/></svg>';
    } else if (k === 'github' || k === 'github-copilot') {
      bg = '#18181B'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="#fff"><path d="M12 2C6.48 2 2 6.58 2 12.22c0 4.52 2.86 8.35 6.84 9.7.5.1.68-.22.68-.48v-1.7c-2.78.62-3.37-1.2-3.37-1.2-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.9 1.57 2.35 1.12 2.92.85.09-.66.35-1.12.64-1.38-2.22-.26-4.55-1.14-4.55-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05A9.4 9.4 0 0112 6.84c.85 0 1.71.12 2.51.34 1.91-1.32 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.9v2.82c0 .27.18.59.69.48A10.22 10.22 0 0022 12.22C22 6.58 17.52 2 12 2z"/></svg>';
    } else if (k === 'qwen' || k === 'qwen-portal') {
      bg = '#615CED'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"><polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5"/><path d="M12 8.2L15.4 10.2V14L12 16L8.6 14V10.2Z"/></svg>';
    } else if (k === 'deepseek') {
      bg = '#4D6BFE'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="62%" height="62%" fill="#fff"><path d="M19.2 10.4c-.7-3.1-3.4-5.2-6.7-5.2-3.8 0-6.9 3-6.9 6.8 0 3.8 3.1 6.8 7 6.8 2.8 0 5.1-1.5 6.2-3.9.2-.4-.1-.8-.5-.7-1.1.3-2.2.1-3.1-.6 1.5-.2 2.9-1.2 4-3.2zM10.5 11a1.1 1.1 0 110 2.2 1.1 1.1 0 010-2.2z"/></svg>';
    } else if (k === 'xai' || k === 'grok') {
      bg = '#09090B'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round"><path d="M6.5 17.5L17.5 6.5"/><path d="M7 7.5l9.5 9.5"/><circle cx="12" cy="12" r="7.5" stroke-opacity="0.4"/></svg>';
    } else if (k === 'openrouter') {
      bg = '#6366F1'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="12" r="2.2"/><circle cx="18" cy="7" r="2.2"/><circle cx="18" cy="17" r="2.2"/><path d="M8.2 11.4l7.6-3.6M8.2 12.6l7.6 3.6"/></svg>';
    } else if (k === 'groq') {
      bg = '#F55036'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16.5 8.5A6 6 0 1018 12h-5.5v3.5"/></svg>';
    } else if (k === 'ollama') {
      bg = '#18181B'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="#fff"><path d="M8.5 4.5c1 0 1.8 1.1 2.1 2.6.9-.2 1.9-.2 2.8 0 .3-1.5 1.1-2.6 2.1-2.6 1.1 0 1.8 1.3 1.7 3 1.2 1.1 1.8 2.7 1.8 4.6 0 3.7-3 6.4-7 6.4s-7-2.7-7-6.4c0-1.9.6-3.5 1.8-4.6-.1-1.7.6-3 1.7-3z"/><circle cx="9.6" cy="11.6" r="1" fill="#18181B"/><circle cx="14.4" cy="11.6" r="1" fill="#18181B"/></svg>';
    } else if (k === 'moonshot' || k === 'kimi') {
      bg = '#0F172A'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="#fff"><path d="M14.8 4.4A7.6 7.6 0 1019.6 16a6.4 6.4 0 01-4.8-11.6z"/></svg>';
    } else if (k === 'zhipu') {
      bg = '#2563EB'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12L6 17h12"/></svg>';
    } else if (k === 'minimax') {
      bg = '#E11D48'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16V8l4.5 5L12 8l3.5 5L20 8v8"/></svg>';
    } else if (k === 'gmail') {
      bg = '#FFFFFF';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%"><path d="M3 7.5v9A1.5 1.5 0 004.5 18H7v-6.5l5 3.8 5-3.8V18h2.5a1.5 1.5 0 001.5-1.5v-9L12 13.8 3 7.5z" fill="#EA4335"/><path d="M3 7.5L7 10.5V18H4.5A1.5 1.5 0 013 16.5v-9z" fill="#4285F4"/><path d="M21 7.5L17 10.5V18h2.5a1.5 1.5 0 001.5-1.5v-9z" fill="#34A853"/></svg>';
    } else if (k.indexOf('google-calendar') !== -1) {
      bg = '#FFFFFF';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%"><rect x="4" y="4" width="16" height="16" rx="3" fill="#fff" stroke="#4285F4" stroke-width="2"/><path d="M4 9h16" stroke="#4285F4" stroke-width="2"/><text x="12" y="16.5" text-anchor="middle" font-size="7.5" font-weight="800" fill="#1A73E8">31</text></svg>';
    } else if (k.indexOf('google-drive') !== -1) {
      bg = '#FFFFFF';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%"><polygon points="12,4 5.5,15.5 9,15.5 15.5,4" fill="#0F9D58"/><polygon points="12,4 18.5,15.5 15,15.5 8.5,4" fill="#F4B400"/><polygon points="5.5,15.5 18.5,15.5 16.5,19 7.5,19" fill="#4285F4"/></svg>';
    } else if (k.indexOf('google-docs') !== -1) {
      bg = '#FFFFFF';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%"><rect x="5" y="3" width="14" height="18" rx="2" fill="#4285F4"/><path d="M8.5 9h7M8.5 12.5h7M8.5 16h4.5" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>';
    } else if (k.indexOf('google-sheets') !== -1) {
      bg = '#FFFFFF';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%"><rect x="5" y="3" width="14" height="18" rx="2" fill="#0F9D58"/><path d="M8.5 9h7M8.5 13h7M12 9v8" stroke="#fff" stroke-width="1.6"/></svg>';
    } else if (k.indexOf('outlook') !== -1) {
      bg = '#FFFFFF';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%"><rect x="4" y="5" width="16" height="14" rx="2.5" fill="#0078D4"/><circle cx="12" cy="12" r="3.4" fill="none" stroke="#fff" stroke-width="1.9"/></svg>';
    } else if (k === 'notion') {
      bg = '#FFFFFF';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%"><rect x="4" y="4" width="16" height="16" rx="2.5" fill="#18181B"/><path d="M8.5 16.5v-9h2l3.8 5.8V7.5h1.7v9h-2l-3.8-5.8v5.8H8.5z" fill="#fff"/></svg>';
    } else if (k === 'slack') {
      bg = '#FFFFFF';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%"><rect x="9.5" y="3" width="2.4" height="7" rx="1.2" fill="#E01E5A"/><rect x="12.5" y="14" width="2.4" height="7" rx="1.2" fill="#2EB67D"/><rect x="3" y="12.5" width="7" height="2.4" rx="1.2" fill="#36C5F0"/><rect x="14" y="9.5" width="7" height="2.4" rx="1.2" fill="#ECB22E"/></svg>';
    } else if (k === 'discord') {
      bg = '#5865F2'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="#fff"><path d="M19.5 6.4A14 14 0 0016 5.2l-.4.8a12.5 12.5 0 00-7.2 0L8 5.2a14 14 0 00-3.5 1.2C2.3 9.7 1.8 13 2 16.2a14.5 14.5 0 004.3 2.2l.9-1.5c-.6-.2-1.1-.5-1.6-.8l.4-.3c3 1.4 6.5 1.4 9.5 0l.4.3c-.5.3-1 .6-1.6.8l.9 1.5a14.5 14.5 0 004.3-2.2c.3-3.6-.5-6.9-2-9.8zM9.2 14.1c-.9 0-1.6-.8-1.6-1.7s.7-1.7 1.6-1.7c.9 0 1.6.8 1.6 1.7s-.7 1.7-1.6 1.7zm5.6 0c-.9 0-1.6-.8-1.6-1.7s.7-1.7 1.6-1.7c.9 0 1.6.8 1.6 1.7s-.7 1.7-1.6 1.7z"/></svg>';
    } else if (k === 'telegram') {
      bg = '#229ED9'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="#fff"><path d="M20.4 5.2L3.8 11.6c-1.1.4-1.1 1.1-.2 1.4l4.3 1.3 1.6 5c.2.5.4.7.8.7.4 0 .6-.2.9-.5l2.1-2 4.3 3.2c.8.4 1.4.2 1.6-.7L21.9 6.6c.3-1.2-.5-1.7-1.5-1.4z"/></svg>';
    } else if (k === 'feishu') {
      bg = '#00D6B9'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="#fff"><path d="M4.5 17.5L13 4.5l6.5 5.2-6 5.8-9 2z"/><path d="M13.5 15.5l5.5 3-7.5 1z" fill="#2563EB"/></svg>';
    } else if (k === 'linear') {
      bg = '#5E6AD2'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="7.5"/><path d="M7.5 16.5l9-9"/></svg>';
    } else if (k === 'jira') {
      bg = '#0052CC'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="#fff"><path d="M12.3 3.5l6 6a1.5 1.5 0 010 2.1l-4.2 4.2-4-4 2.2-2.2-2.2-2.2 2.2-3.9zM7.5 8.5l4.2 4.2-2.2 2.2 2.2 2.2-2.2 3.4-6-6a1.5 1.5 0 010-2.1l4-3.9z"/></svg>';
    } else if (k === 'sentry') {
      bg = '#362D59'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.5l7.5 13H15M9.5 9l4 7M6.5 14l2.5 3.5H4.5z"/></svg>';
    } else if (k === 'figma') {
      bg = '#1E1E1E'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="56%" height="56%"><rect x="7" y="4" width="5" height="5" rx="2.5" fill="#F24E1E"/><rect x="12" y="4" width="5" height="5" rx="2.5" fill="#FF7262"/><rect x="7" y="9" width="5" height="5" rx="2.5" fill="#A259FF"/><circle cx="14.5" cy="11.5" r="2.5" fill="#1ABCFE"/><path d="M7 14h5v2.5a2.5 2.5 0 11-5 0V14z" fill="#0ACF83"/></svg>';
    } else if (k === 'stripe') {
      bg = '#635BFF'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="56%" height="56%" fill="#fff"><path d="M11.6 9.3c0-.8.7-1.1 1.7-1.1 1.5 0 3.3.5 4.7 1.2V5.3c-1.6-.6-3.1-.9-4.7-.9-3.8 0-6.4 2-6.4 5.3 0 5.1 7 4.3 7 6.5 0 .9-.8 1.2-1.9 1.2-1.6 0-3.7-.7-5.3-1.6v4.2c1.8.8 3.6 1.1 5.3 1.1 3.9 0 6.6-1.9 6.6-5.3 0-5.5-7-4.5-7-6.5z"/></svg>';
    } else if (k === 'postgresql' || k === 'duckdb' || k === 'mcp-sqlite') {
      bg = k === 'duckdb' ? '#FFF000' : (k === 'mcp-sqlite' ? '#0F766E' : '#336791'); border = 'none';
      var dbStroke = k === 'duckdb' ? '#18181B' : '#fff';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="' + dbStroke + '" stroke-width="2"><ellipse cx="12" cy="7" rx="6.5" ry="2.6"/><path d="M5.5 7v10c0 1.4 2.9 2.6 6.5 2.6s6.5-1.2 6.5-2.6V7M5.5 12c0 1.4 2.9 2.6 6.5 2.6s6.5-1.2 6.5-2.6"/></svg>';
    } else if (k === 'hubspot') {
      bg = '#FF7A59'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="#fff" stroke-width="2"><circle cx="13" cy="11" r="3"/><circle cx="6.5" cy="14" r="1.5" fill="#fff"/><circle cx="18.5" cy="6.5" r="1.5" fill="#fff"/><path d="M10.5 12.2l-2.8 1.3M15.2 9l2.4-1.8"/></svg>';
    } else if (k === 'salesforce') {
      bg = '#00A1E0'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="#fff"><path d="M9.5 7.5A4.2 4.2 0 0117 9.2a3.3 3.3 0 01.7 6.5H7.2A3.6 3.6 0 017 8.7c.7-.8 1.6-1.2 2.5-1.2z"/></svg>';
    } else if (k === 'cua-driver') {
      bg = '#2563EB'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="12" rx="2.5"/><path d="M8.5 20h7M12 16.5V20"/></svg>';
    } else if (k === 'mcp-filesystem') {
      bg = '#0284C7'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 7.5a2 2 0 012-2H10l2 2h6.5a2 2 0 012 2V17a2 2 0 01-2 2h-13a2 2 0 01-2-2V7.5z"/></svg>';
    } else if (k === 'mcp-git') {
      bg = '#F05032'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><circle cx="7.5" cy="7" r="2"/><circle cx="7.5" cy="17" r="2"/><circle cx="16.5" cy="10" r="2"/><path d="M7.5 9v6M16.5 12c0 2-3.5 2.5-9 3"/></svg>';
    } else if (k === 'mcp-fetch') {
      bg = '#0EA5E9'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="#fff" stroke-width="2"><circle cx="12" cy="12" r="7.5"/><path d="M4.5 12h15M12 4.5a11 11 0 010 15M12 4.5a11 11 0 000 15"/></svg>';
    } else if (k === 'aurora-theme' || k.indexOf('theme') !== -1) {
      bg = 'linear-gradient(135deg,#06B6D4,#6366F1)'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="#fff" stroke-width="2"><path d="M12 4.2l1.8 4.2 4.4 1.8-4.4 1.8L12 16.2l-1.8-4.2-4.4-1.8 4.4-1.8z"/></svg>';
    } else if (k === 'prompt-templates' || k.indexOf('prompt') !== -1) {
      bg = '#F59E0B'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><rect x="6" y="4.5" width="12" height="15" rx="2"/><path d="M9.5 9.5h5M9.5 13h5M9.5 16.5h3"/></svg>';
    } else if (k === 'custom-oauth' || k === 'demo') {
      bg = '#18181B'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round"><circle cx="8" cy="14" r="3.5"/><path d="M10.8 11.5L18.5 5M16 7.2l2 2"/></svg>';
    } else if (k === 'coding-agents' || k.indexOf('cod') !== -1 || k.indexOf('dev') !== -1) {
      bg = '#10B981'; border = 'none';
      svg = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 8.5L4.5 12l4 3.5M15.5 8.5l4 3.5-4 3.5M13.5 6.5l-3 11"/></svg>';
    } else {
      var cols = ['#2563EB', '#06B6D4', '#7C3AED', '#EA580C', '#059669'];
      var codeSum = 0;
      for (var ci = 0; ci < k.length; ci++) codeSum += k.charCodeAt(ci);
      bg = cols[codeSum % cols.length]; border = 'none';
      var glyphs = (label || key || 'AI').slice(0, 2).toUpperCase();
      svg = '<span style="color:#fff;font-weight:700;font-size:' + (px <= 34 ? '12' : '14') + 'px">' + esc(glyphs) + '</span>';
    }
    return '<div class="model-brand-tile' + (sizeCls ? ' ' + sizeCls : '') + '" style="width:' + px + 'px;height:' + px + 'px;border-radius:' + br + 'px;background:' + bg + ';border:' + border + '">' + svg + '</div>';
  }

  function renderProviderBrandTile(name, baseUrl, sizeCls) {
    return renderBrandLogoTile(resolveModelBrandKey(name, baseUrl, ''), name, sizeCls);
  }

  function renderModelsPage() {
    var resp = state.modelResp;
    if (!resp || !resp.config) {
      return '<section data-page="models"><h1 class="page-title">' + t('模型配置', 'Models & Routing') + '</h1><div class="card">' + t('加载中...', 'Loading...') + '</div></section>';
    }
    var cfg = resp.config;
    var providers = cfg.providers || [];
    var profiles = cfg.profiles || [];
    var defRoute = cfg.defaultRoute || { profileId: (profiles[0] && profiles[0].id) || '', effort: 'default', fallbacks: [] };
    var scRoutes = cfg.scenarioRoutes || {};
    var defProfile = profiles.find(function (pr) { return pr.id === defRoute.profileId; }) || profiles[0] || null;
    var defProvider = defProfile ? providers.find(function (p) { return p.id === defProfile.providerId; }) : null;
    var defTest = defProfile ? state.profileTestResults[defProfile.id] : null;
    var overrideCount = SCENARIOS.filter(function (sc) { return Boolean(scRoutes[sc.key] && scRoutes[sc.key].profileId); }).length;
    var fbCount = (defRoute.fallbacks || []).length;

    var effortPillsHtml = ['default', 'low', 'medium', 'high'].map(function (ef) {
      var label = ef === 'default' ? t('默认', 'Default') : ef === 'low' ? t('低', 'Low') : ef === 'medium' ? t('中', 'Med') : t('高', 'High');
      var isAct = (defRoute.effort || 'default') === ef;
      return '<button type="button" class="effort-pill' + (isAct ? ' active' : '') + '" data-hero-effort="' + ef + '">' + label + '</button>';
    }).join('');

    var heroTestHtml = '';
    if (defTest) {
      heroTestHtml = defTest.ok
        ? '<div style="margin-top:10px;padding:8px 12px;border-radius:10px;background:var(--success-bg);font-size:12.5px;display:flex;align-items:center;gap:8px"><span class="badge badge-success">' + esc(String(defTest.latencyMs || 0)) + 'ms</span><span style="color:var(--text-primary)">' + esc((defTest.replyPreview || defTest.reply || 'OK').slice(0, 96)) + '</span></div>'
        : '<div style="margin-top:10px;padding:8px 12px;border-radius:10px;background:var(--danger-bg);font-size:12.5px;display:flex;align-items:center;gap:8px"><span class="badge badge-danger">' + t('测试失败', 'Failed') + '</span><span style="color:var(--danger)">' + esc(defTest.error || defTest.message || 'Error') + '</span></div>';
    }

    var heroHtml =
      '<div class="model-hero">' +
      '<div class="row" style="justify-content:space-between;align-items:center;gap:14px">' +
      '<div class="row" style="gap:12px;min-width:0;flex:1">' +
      renderProviderBrandTile(defProvider ? defProvider.name : (defProfile ? defProfile.name : 'AI'), defProvider ? defProvider.baseUrl : '') +
      '<div style="min-width:0;flex:1">' +
      '<div class="row" style="gap:6px"><span style="font-size:12px;color:var(--text-muted);font-weight:600">' + t('当前默认主模型', 'Active Primary Model') + '</span>' +
      (defProfile ? '<span class="badge badge-success">' + t('已就绪', 'Active') + '</span>' : '<span class="badge badge-warning">' + t('未指定', 'Unset') + '</span>') +
      (fbCount > 0 ? '<span class="badge">' + fbCount + t(' 个备用', ' fallback') + '</span>' : '') +
      '</div>' +
      '<div class="row" style="gap:8px;margin-top:3px"><strong style="font-size:16px">' + esc(defProfile ? defProfile.name : t('尚未配置模型', 'None selected')) + '</strong>' +
      (defProfile ? '<span class="badge mono">' + esc(defProfile.model) + '</span>' : '') +
      '</div>' +
      '<div style="font-size:12px;color:var(--text-secondary);margin-top:2px">' + esc(defProvider ? (defProvider.name + ' · ' + defProvider.apiFormat) : (profiles.length + t(' 个可用档案', ' profiles'))) + '</div>' +
      '</div>' +
      '</div>' +
      '<div class="row" style="gap:8px">' +
      '<div class="effort-pills" title="' + t('推理强度', 'Reasoning effort') + '">' + effortPillsHtml + '</div>' +
      (defProfile ? '<button type="button" class="btn btn-secondary btn-sm" id="testDefaultModelBtn">' + t('测试', 'Test') + '</button>' : '') +
      '</div>' +
      '</div>' +
      heroTestHtml +
      '</div>';

    var subTabsHtml =
      '<div class="subtab-bar">' +
      '<button type="button" class="subtab-btn' + (state.modelsSubTab === 'providers' ? ' active' : '') + '" data-models-subtab="providers">' + t('服务商与模型', 'Providers & Models') + '<span class="subtab-count">' + providers.length + ' / ' + profiles.length + '</span></button>' +
      '<button type="button" class="subtab-btn' + (state.modelsSubTab === 'routing' ? ' active' : '') + '" data-models-subtab="routing">' + t('场景与回退路由', 'Routing & Fallbacks') + '<span class="subtab-count">' + overrideCount + '</span></button>' +
      '<button type="button" class="subtab-btn' + (state.modelsSubTab === 'presets' ? ' active' : '') + '" data-models-subtab="presets">' + t('免费 / 本地预设', 'Free & Local Presets') + '<span class="subtab-count">' + (state.modelPresets || []).length + '</span></button>' +
      '</div>';

    var bodyHtml = '';
    if (state.modelsSubTab === 'providers') {
      var mq = (state.modelsSearch || '').trim().toLowerCase();
      var searchBarHtml = profiles.length >= 4
        ? '<div class="row" style="margin-bottom:12px"><input class="input" id="modelsSearchInput" style="max-width:340px" value="' + esc(state.modelsSearch || '') + '" placeholder="' + t('搜索服务商或模型 ID...', 'Search provider or model ID...') + '" /></div>'
        : '';

      var renderProfileRow = function (pr) {
        var isDefault = defRoute && defRoute.profileId === pr.id;
        var testRes = state.profileTestResults[pr.id];
        var testBadge = '';
        if (testRes) {
          testBadge = testRes.ok
            ? '<span class="badge badge-success">' + esc(String(testRes.latencyMs || 0)) + 'ms</span>'
            : '<span class="badge badge-danger">' + t('失败', 'Failed') + '</span>';
        }
        var ctxK = Math.round((pr.contextWindowTokens || 128000) / 1000) + 'K';
        return (
          '<div class="model-profile-row' + (isDefault ? ' is-default' : '') + '">' +
          '<div class="row" style="gap:10px;min-width:0;flex:1;cursor:pointer" data-default-profile="' + esc(pr.id) + '">' +
          '<span class="model-radio' + (isDefault ? ' checked' : '') + '"></span>' +
          '<div style="min-width:0;flex:1">' +
          '<div class="row" style="gap:6px"><strong>' + esc(pr.name) + '</strong><span class="badge mono">' + esc(pr.model) + '</span><span class="badge">' + ctxK + '</span>' + testBadge + '</div>' +
          (testRes && !testRes.ok ? '<div style="font-size:11.5px;color:var(--danger);margin-top:2px">' + esc(testRes.error || 'Error') + '</div>' : '') +
          '</div>' +
          '</div>' +
          '<div class="row" style="gap:6px">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-test-profile="' + esc(pr.id) + '">' + t('测试', 'Test') + '</button>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-edit-profile="' + esc(pr.id) + '">' + t('编辑', 'Edit') + '</button>' +
          (profiles.length > 1 ? '<button type="button" class="btn btn-danger btn-sm" data-del-profile="' + esc(pr.id) + '">' + t('删除', 'Delete') + '</button>' : '') +
          '</div>' +
          '</div>'
        );
      };

      var groupCardsHtml = providers.map(function (p) {
        var provProfiles = profiles.filter(function (pr) { return pr.providerId === p.id; });
        if (mq) {
          var provMatch = (p.name + ' ' + p.baseUrl).toLowerCase().indexOf(mq) !== -1;
          if (!provMatch) {
            provProfiles = provProfiles.filter(function (pr) {
              return (pr.name + ' ' + pr.model).toLowerCase().indexOf(mq) !== -1;
            });
            if (provProfiles.length === 0) return '';
          }
        }
        var isDemo = p.baseUrl === 'demo://local';
        var isOAuth = p.authType === 'oauth';
        var statusBadge = isDemo
          ? '<span class="badge badge-info">Demo</span>'
          : isOAuth
            ? (p.oauthStatus === 'expired' || p.oauthStatus === 'error'
                ? '<span class="badge badge-warning">' + t('OAuth 已过期', 'OAuth Expired') + '</span>'
                : '<span class="badge badge-success">OAuth · ' + esc(p.accountLabel || t('已连接', 'Connected')) + '</span>')
            : (p.hasApiKey ? '<span class="badge badge-success">' + t('Key 已配', 'Key Ready') + '</span>' : '<span class="badge badge-warning">' + t('未设 Key', 'No Key') + '</span>');
        return (
          '<div class="provider-group-card">' +
          '<div class="provider-group-head">' +
          '<div class="row" style="gap:10px;min-width:0;flex:1">' +
          renderProviderBrandTile(p.name, p.baseUrl, 'sm') +
          '<div style="min-width:0;flex:1">' +
          '<div class="row" style="gap:6px"><strong>' + esc(p.name) + '</strong><span class="badge">' + esc(p.apiFormat) + '</span>' + statusBadge + '</div>' +
          '<div class="mono" style="font-size:11.5px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:440px">' + esc(p.baseUrl) + '</div>' +
          '</div>' +
          '</div>' +
          '<div class="row" style="gap:6px">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-add-profile-for="' + esc(p.id) + '">+ ' + t('模型', 'Model') + '</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-sync-provider="' + esc(p.id) + '">' + t('同步', 'Sync') + '</button>' +
          '<button type="button" class="btn btn-ghost btn-xs" data-edit-provider="' + esc(p.id) + '">' + t('编辑', 'Edit') + '</button>' +
          (providers.length > 1 ? '<button type="button" class="btn btn-danger btn-xs" data-del-provider="' + esc(p.id) + '">' + t('删除', 'Delete') + '</button>' : '') +
          '</div>' +
          '</div>' +
          (provProfiles.length > 0
            ? provProfiles.map(renderProfileRow).join('')
            : '<div style="padding:14px 16px;font-size:12.5px;color:var(--text-muted)">' + t('该服务商下暂无模型档案，点击右上角「+ 添加模型」或「同步目录」。', 'No model profiles yet. Click + Add Model or Sync.') + '</div>') +
          '</div>'
        );
      }).join('');

      var knownProviderIds = {};
      providers.forEach(function (p) { knownProviderIds[p.id] = true; });
      var orphanProfiles = profiles.filter(function (pr) { return !knownProviderIds[pr.providerId]; });
      if (orphanProfiles.length > 0) {
        groupCardsHtml += '<div class="provider-group-card"><div class="provider-group-head"><strong>' + t('其他模型档案', 'Other Profiles') + '</strong></div>' + orphanProfiles.map(renderProfileRow).join('') + '</div>';
      }

      var oauthCatalog = state.oauthCatalog || [];
      var oauthAccounts = state.oauthAccounts || [];
      var cleanOAuthDisplayName = function (rawName, pid) {
        var cleaned = String(rawName || pid || '').split(' (OAuth)').join('').split(' / ChatGPT').join(' / Codex').trim();
        if (cleaned.indexOf('Google Gemini') === 0) return 'Gemini';
        if (cleaned.indexOf('Qwen Portal') === 0) return 'Qwen Portal';
        if (cleaned.indexOf('Anthropic / Claude') === 0) return 'Claude';
        if (cleaned.indexOf('Custom OAuth') === 0) return t('自定义 OAuth', 'Custom');
        return cleaned;
      };
      var oauthCardsHtml = oauthCatalog.map(function (tpl) {
        var linked = oauthAccounts.filter(function (a) { return a.oauthProviderId === tpl.oauthProviderId; });
        var activeAcc = linked[0] || null;
        var expiryBadge = '';
        if (activeAcc && typeof activeAcc.expiresAtMs === 'number') {
          var remMs = activeAcc.expiresAtMs - Date.now();
          if (remMs <= 0 || activeAcc.status === 'expired') {
            expiryBadge = ' <span class="badge badge-danger">' + esc(t('已过期', 'Expired')) + '</span>';
          } else if (remMs <= 30 * 60 * 1000) {
            expiryBadge = ' <span class="badge badge-warning">' + esc(t('即将过期', 'Expiring soon')) + ' (' + Math.max(1, Math.ceil(remMs / 60000)) + 'm)</span>';
          } else {
            var remHrs = Math.round(remMs / 3600000);
            expiryBadge = ' <span class="badge">' + esc(remHrs >= 1 ? remHrs + 'h' : Math.max(1, Math.ceil(remMs / 60000)) + 'm') + '</span>';
          }
        }
        var badgeHtml = activeAcc
          ? (activeAcc.status === 'connected' || activeAcc.status === 'expiring'
              ? '<span class="badge badge-success">' + esc(activeAcc.accountLabel || t('已连接', 'Connected')) + '</span>' + expiryBadge
              : '<span class="badge badge-warning">' + esc(activeAcc.status) + '</span>' + expiryBadge)
          : '<span class="badge" style="white-space:nowrap;flex-shrink:0">' + esc(tpl.flowType === 'device' ? 'Device' : (tpl.flowType === 'custom' ? 'OAuth' : 'PKCE')) + '</span>';
        var actionsHtml = activeAcc
          ? '<button type="button" class="btn btn-secondary btn-xs" data-oauth-refresh="' + esc(activeAcc.id) + '">' + t('刷新', 'Refresh') + '</button>' +
            '<button type="button" class="btn btn-danger btn-xs" data-oauth-disconnect="' + esc(activeAcc.id) + '">' + t('断开', 'Disconnect') + '</button>' +
            '<button type="button" class="btn btn-secondary btn-xs" data-oauth-start="' + esc(tpl.oauthProviderId) + '">' + t('重连', 'Reconnect') + '</button>'
          : '<button type="button" class="btn btn-secondary btn-xs" data-oauth-start="' + esc(tpl.oauthProviderId) + '">' + t('授权', 'Connect') + '</button>';
        var oauthBrandKey = resolveModelBrandKey(tpl.displayName, tpl.defaultBaseUrl, tpl.oauthProviderId);
        var oauthLabel = cleanOAuthDisplayName(tpl.displayName, tpl.oauthProviderId);
        return (
          '<div class="connector-card">' +
          '<div class="row" style="gap:10px;align-items:center;flex-wrap:nowrap">' +
          renderBrandLogoTile(oauthBrandKey, oauthLabel, 'sm') +
          '<div style="min-width:0;flex:1">' +
          '<div class="row" style="justify-content:space-between;gap:6px;flex-wrap:nowrap"><strong style="font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(oauthLabel) + '</strong>' + badgeHtml + '</div>' +
          '<div class="mono" style="font-size:11px;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:2px">' + esc(tpl.defaultBaseUrl || 'Custom endpoint') + '</div>' +
          '</div>' +
          '</div>' +
          (activeAcc && activeAcc.expiresAtMs ? '<div style="font-size:11px;color:var(--text-secondary)">' + t('过期时间: ', 'Expires: ') + esc(fmtTime(activeAcc.expiresAtMs)) + '</div>' : '') +
          '<div class="row" style="margin-top:auto;justify-content:flex-end;gap:6px">' + actionsHtml + '</div>' +
          '</div>'
        );
      }).join('');

      var oauthPanelHtml =
        '<div class="card" style="margin-bottom:14px" id="oauthOnboardingPanel">' +
        '<div class="row" style="justify-content:space-between;margin-bottom:10px">' +
        '<strong style="font-size:14.5px">' + t('OAuth 账号', 'OAuth Accounts') + '</strong>' +
        '<div class="row" style="gap:8px">' +
        '<span class="badge badge-info">' + oauthAccounts.length + t(' 个已连账号', ' connected') + '</span>' +
        (oauthAccounts.length > 0 ? '<button class="btn btn-secondary btn-xs" type="button" id="oauthRefreshAllBtn">' + t('刷新', 'Refresh') + '</button>' : '') +
        '</div>' +
        '</div>' +
        '<div class="grid-3">' + oauthCardsHtml + '</div>' +
        '</div>';

      bodyHtml = oauthPanelHtml + searchBarHtml + (groupCardsHtml || '<div class="card" style="color:var(--text-muted)">' + t('没有匹配的服务商或模型', 'No matching providers or models') + '</div>');
    } else if (state.modelsSubTab === 'routing') {
      var profileOpts = function (selectedId) {
        return profiles.map(function (pr) {
          return '<option value="' + esc(pr.id) + '"' + (pr.id === selectedId ? ' selected' : '') + '>' + esc(pr.name + ' (' + pr.model + ')') + '</option>';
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
          '<span class="badge" style="min-width:74px;justify-content:center">' + t('备用 ', 'Fallback ') + (idx + 1) + '</span>' +
          '<select class="select" style="flex:1;min-width:180px" data-fb-profile="' + idx + '">' + profileOpts(fb.profileId) + '</select>' +
          '<select class="select" style="width:116px" data-fb-effort="' + idx + '">' + effortOpts(fb.effort) + '</select>' +
          '<button type="button" class="btn btn-ghost btn-sm" data-del-fb="' + idx + '">&times;</button>' +
          '</div>'
        );
      }).join('');

      var scenariosHtml = SCENARIOS.map(function (sc) {
        var cur = scRoutes[sc.key] || { profileId: '', effort: 'default' };
        return (
          '<div class="scenario-card">' +
          '<div class="row" style="justify-content:space-between"><strong style="font-size:13px">' + esc(t(sc.zh, sc.en)) + '</strong>' + (cur.profileId ? '<span class="badge badge-info">' + t('自定义', 'Custom') + '</span>' : '') + '</div>' +
          '<div class="row" style="gap:8px">' +
          '<select class="select" style="flex:1;min-width:140px" data-sc-profile="' + esc(sc.key) + '">' +
          '<option value="">' + t('沿用默认路由', 'Follow Default Route') + '</option>' +
          profileOpts(cur.profileId) +
          '</select>' +
          '<select class="select" style="width:104px" data-sc-effort="' + esc(sc.key) + '">' + effortOpts(cur.effort) + '</select>' +
          '</div>' +
          '</div>'
        );
      }).join('');

      var logRows = state.routingLog.map(function (e) {
        return '<tr><td>' + esc(fmtTime(e.atMs)) + '</td><td class="mono">' + esc(e.agentId) + '</td><td>' + esc(e.scenario || 'chat') + '</td><td class="mono">' + esc(e.model) + '</td><td>' + esc(String(e.attempt || 1)) + '</td><td>' + (e.ok ? '<span class="badge badge-success">OK</span>' : '<span class="badge badge-danger">' + esc(e.error || 'ERR') + '</span>') + '</td></tr>';
      }).join('');

      bodyHtml =
        '<div class="card" style="margin-bottom:14px">' +
        '<div class="row" style="justify-content:space-between;margin-bottom:12px"><div><strong>' + t('主路由与备用链', 'Primary Route & Fallbacks') + '</strong><div style="font-size:12px;color:var(--text-muted)">' + t('仅在主模型未输出内容或失败时按顺序降级尝试备用模型', 'Fallbacks trigger sequentially only when primary emits no output') + '</div></div><button type="button" class="btn btn-sm" id="saveRoutingBtn">' + t('保存路由', 'Save Routing') + '</button></div>' +
        '<div class="row"><span class="badge badge-info" style="min-width:74px;justify-content:center">' + t('主模型', 'Primary') + '</span><select class="select" id="defRouteProfile" style="flex:1;min-width:180px">' + profileOpts(defRoute.profileId) + '</select><select class="select" id="defRouteEffort" style="width:116px">' + effortOpts(defRoute.effort) + '</select></div>' +
        fallbacksHtml +
        '<div class="row" style="margin-top:12px;justify-content:flex-end"><button type="button" class="btn btn-secondary btn-sm" id="addFallbackBtn">+ ' + t('添加备用模型', 'Add Fallback') + '</button></div>' +
        '</div>' +

        '<div class="section-head"><span class="section-title">' + t('6 大场景专属路由', '6 Scenario Routes') + '</span></div>' +
        '<div class="scenario-grid" style="margin-bottom:16px">' + scenariosHtml + '</div>' +

        '<div class="section-head">' +
        '<span class="section-title">' + t('路由日志', 'Routing Log') + '</span>' +
        '<button type="button" class="btn btn-secondary btn-sm" id="toggleRoutingLogBtn">' + (state.routingLogOpen ? t('收起日志', 'Collapse Log') : t('展开日志', 'Show Routing Log')) + '</button>' +
        '</div>' +
        (state.routingLogOpen
          ? '<div class="card-flush table-wrap"><table><thead><tr><th>' + t('时间', 'Time') + '</th><th>Bot</th><th>' + t('场景', 'Scenario') + '</th><th>' + t('模型', 'Model') + '</th><th>' + t('尝试', 'Attempt') + '</th><th>' + t('状态', 'Status') + '</th></tr></thead><tbody>' + (logRows || '<tr><td colspan="6" style="color:var(--text-muted)">' + t('暂无路由记录', 'No routing logs yet') + '</td></tr>') + '</tbody></table></div>'
          : '');
    } else {
      var presetsHtml = (state.modelPresets || []).map(function (pr) {
        var provId = 'prov-' + pr.id;
        var existingProv = providers.find(function (p) { return p.id === provId; });
        var connected = Boolean(existingProv && (!pr.requiresKey || existingProv.hasApiKey));
        var keyBadge = pr.requiresKey
          ? '<span class="badge">' + t('需 API Key', 'API Key') + '</span>'
          : '<span class="badge badge-success">' + t('免 Key 本地', 'No Key') + '</span>';
        var connBadge = connected
          ? '<span class="badge badge-success">' + t('已接入', 'Connected') + '</span>'
          : (pr.badge ? '<span class="badge badge-info">' + esc(pr.badge) + '</span>' : '');
        var modelChips = (pr.models || []).slice(0, 4).map(function (m) {
          return '<span class="tool-chip">' + esc(m) + '</span>';
        }).join('');
        return (
          '<div class="connector-card">' +
          '<div class="row" style="gap:10px;align-items:flex-start">' +
          renderProviderBrandTile(pr.name, pr.baseUrl, 'sm') +
          '<div style="min-width:0;flex:1">' +
          '<div class="row" style="gap:6px"><strong>' + esc(pr.name) + '</strong>' + connBadge + keyBadge + '</div>' +
          '<div class="mono" style="font-size:11.5px;color:var(--text-muted);margin-top:3px;overflow:hidden;text-overflow:ellipsis">' + esc(pr.baseUrl) + '</div>' +
          '</div>' +
          '</div>' +
          '<div style="font-size:12px;color:var(--text-secondary)">' + esc(t(pr.descriptionZh || pr.description || '', pr.description || '')) + '</div>' +
          (modelChips ? '<div class="tool-chips">' + modelChips + '</div>' : '') +
          '<div class="row" style="margin-top:auto;padding-top:6px;justify-content:flex-end">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-quick-connect-preset="' + esc(pr.id) + '">' + (connected ? t('配置', 'Edit') : t('接入', 'Connect')) + '</button>' +
          '</div>' +
          '</div>'
        );
      }).join('');
      bodyHtml =
        '<div class="section-head"><span class="section-title">' + t('免费 / 本地模型一键接入', 'Free & Local Model Quick-Connect') + '</span><span style="font-size:12px;color:var(--text-muted)">' + t('安全追加服务与档案，不会覆盖现有默认主模型（除非勾选设为默认）', 'Safely adds providers & profiles without clobbering active defaultRoute') + '</span></div>' +
        '<div class="connector-grid">' + (presetsHtml || '<div class="card" style="grid-column:1/-1;color:var(--text-muted)">' + t('暂无预设列表', 'No presets available') + '</div>') + '</div>';
    }

    return (
      '<section data-page="models">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('模型配置', 'Models & Routing') + '</h1><p class="page-sub">' + t('统一管理服务商通道、模型档案、测试连通性与场景路由', 'Manage providers, model profiles, connectivity tests & scenario routing') + '</p></div>' +
      '<div class="row" style="gap:8px">' +
      '<button type="button" class="btn btn-secondary btn-sm" id="reloadModelsBtn">' + t('重载', 'Reload') + '</button>' +
      '<button type="button" class="btn btn-sm" id="addProviderBtn">+ ' + t('添加', 'Add') + '</button>' +
      '</div>' +
      '</div>' +
      heroHtml +
      subTabsHtml +
      bodyHtml +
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
        '<div class="row" style="justify-content:space-between;flex-wrap:nowrap;align-items:flex-start;gap:10px">' +
        '<div class="row" style="gap:10px;min-width:0;flex:1;align-items:flex-start;flex-wrap:nowrap">' +
        renderBrandLogoTile(item.id, item.name, 'sm') +
        '<div style="min-width:0;flex:1">' +
        '<div class="row" style="gap:6px"><strong>' + esc(t(item.nameZh || item.name, item.name)) + '</strong>' + statusBadge + '</div>' +
        '<div style="font-size:12px;color:var(--text-secondary);margin-top:3px">' + esc(t(item.descriptionZh || item.description || '', item.description || '')) + '</div>' +
        '</div>' +
        '</div>' +
        switchHtml('', enabled, 'data-conn-toggle="' + esc(item.id) + '"') +
        '</div>' +
        (chipsHtml ? '<div class="tool-chips">' + chipsHtml + '</div>' : '') +
        '<div class="row" style="margin-top:auto;padding-top:4px;gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-xs" data-conn-test="' + esc(inst ? inst.id : item.id) + '">' + t('测试', 'Test') + '</button>' +
        '<button type="button" class="btn btn-secondary btn-xs" data-conn-cfg="' + esc(item.id) + '">' + (item.authType === 'oauth' || item.kind === 'oauth' ? t('授权', 'Auth') : t('配置', 'Config')) + '</button>' +
        (inst && (item.category === 'custom' || !BUILTIN_CONNECTOR_CATALOG.some(function (b) { return b.id === item.id; }))
          ? '<button type="button" class="btn btn-danger btn-xs" data-conn-del="' + esc(inst.id) + '">' + t('删除', 'Delete') + '</button>'
          : '') +
        '</div>' +
        '</div>'
      );
    }).join('');

    return (
      '<section data-page="connectors">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('连接器与 CUA', 'Connectors & CUA') + '</h1><p class="page-sub">' + t('连接器 (Connectors/MCP) 专注外部服务 OAuth/API、MCP 工具与桌面 CUA 驱动；UI 槽位与功能扩展请使用「插件扩展平台」。', 'Connectors/MCP handle external OAuth/API integrations, MCP servers & Desktop CUA; UI slots & extensions live in Plugins Platform.') + '</p></div>' +
      '<div class="row">' +
      '<button type="button" class="btn btn-secondary btn-sm" id="connGoPluginsBtn">' + t('插件', 'Plugins') + '</button>' +
      '<button type="button" class="btn btn-secondary btn-sm" id="importRokAppBtn">' + t('导入', 'Import') + '</button>' +
      '<button type="button" class="btn btn-sm" id="addCustomMcpBtn">+ MCP</button>' +
      '</div>' +
      '</div>' +

      '<div class="cua-featured" data-connector="cua-driver">' +
      '<div class="row" style="justify-content:space-between;align-items:flex-start">' +
      '<div class="row" style="gap:14px;align-items:flex-start">' +
      renderBrandLogoTile('cua-driver', 'CUA', 'lg') +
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
      '<button type="button" class="btn btn-secondary btn-xs" id="testCuaBtn">' + t('测试', 'Test') + '</button>' +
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

  /* ========================== 4B. PLUGINS & UI EXTENSIONS PAGE ========================== */
  var PLUGIN_CATEGORIES = [
    { id: 'all', zh: '全部', en: 'All' },
    { id: 'ui', zh: 'UI 槽位与主题', en: 'UI & Themes' },
    { id: 'productivity', zh: '效率工具', en: 'Productivity' },
    { id: 'development', zh: '研发扩展', en: 'Development' },
    { id: 'automation', zh: '自动化', en: 'Automation' },
    { id: 'ai', zh: 'AI 能力', en: 'AI' }
  ];

  function renderPluginsPage() {
    var installed = (state.plugins || []).filter(function (p) { return !isMcpConnectorDuplicate(p.id); });
    var catalog = (state.pluginCatalog || []).filter(function (p) { return !isMcpConnectorDuplicate(p.id); });
    var q = (state.pluginSearch || '').trim().toLowerCase();

    var catPills = PLUGIN_CATEGORIES.map(function (c) {
      return '<button type="button" class="pill-btn' + (state.pluginCategory === c.id ? ' active' : '') + '" data-plugin-cat="' + esc(c.id) + '">' + esc(t(c.zh, c.en)) + '</button>';
    }).join('');

    var installedHtml = installed.map(function (p) {
      var caps = (p.capabilities || []).map(function (c) { return '<span class="badge">' + esc(c) + '</span>'; }).join('');
      return (
        '<div class="list-row">' +
        '<div class="row" style="gap:12px;min-width:0;flex:1">' +
        renderBrandLogoTile(p.id, p.name, 'sm') +
        '<div style="min-width:0;flex:1">' +
        '<div class="row" style="gap:6px"><strong>' + esc(p.name) + '</strong><span class="badge">v' + esc(p.version || '1.0.0') + '</span><span class="badge badge-info">' + esc(p.source || 'marketplace') + '</span>' + caps + '</div>' +
        '<div style="font-size:12px;color:var(--text-secondary);margin-top:3px">' + esc(p.description || '') + '</div>' +
        '</div>' +
        '</div>' +
        '<div class="row" style="gap:8px">' +
        switchHtml('', Boolean(p.enabled), 'data-plugin-toggle="' + esc(p.id) + '"') +
        (p.removable !== false ? '<button type="button" class="btn btn-danger btn-sm" data-plugin-uninstall="' + esc(p.id) + '">' + t('卸载', 'Uninstall') + '</button>' : '') +
        '</div>' +
        '</div>'
      );
    }).join('');

    var filteredMarket = catalog.filter(function (item) {
      if (state.pluginCategory !== 'all' && item.category !== state.pluginCategory) return false;
      if (q) {
        var nm = typeof item.name === 'object' ? (item.name.zh + ' ' + item.name.en) : String(item.name || '');
        var ds = typeof item.description === 'object' ? (item.description.zh + ' ' + item.description.en) : String(item.description || '');
        if ((item.id + ' ' + nm + ' ' + ds).toLowerCase().indexOf(q) === -1) return false;
      }
      return true;
    });

    var marketHtml = filteredMarket.map(function (item) {
      var nm = typeof item.name === 'object' ? t(item.name.zh || item.name.en, item.name.en || item.name.zh) : String(item.name || item.id);
      var ds = typeof item.description === 'object' ? t(item.description.zh || item.description.en, item.description.en || item.description.zh) : String(item.description || '');
      var slotChips = (item.slots || []).map(function (s) { return '<span class="tool-chip">' + esc(s) + '</span>'; }).join('');
      return (
        '<div class="connector-card">' +
        '<div class="row" style="gap:10px;align-items:flex-start;flex-wrap:nowrap">' +
        renderBrandLogoTile(item.id, nm, 'sm') +
        '<div style="min-width:0;flex:1">' +
        '<div class="row" style="gap:6px"><strong>' + esc(nm) + '</strong><span class="badge">' + esc(item.category || 'ui') + '</span>' + (item.installed ? '<span class="badge badge-success">' + t('已安装', 'Installed') + '</span>' : '') + '</div>' +
        '<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">v' + esc(item.version || '1.0.0') + ' · ' + esc(item.author || 'RokBot') + '</div>' +
        '</div>' +
        '</div>' +
        '<div style="font-size:12.5px;color:var(--text-secondary)">' + esc(ds) + '</div>' +
        (slotChips ? '<div class="tool-chips">' + slotChips + '</div>' : '') +
        '<div class="row" style="margin-top:auto;padding-top:4px;justify-content:flex-end">' +
        (item.installed
          ? '<span style="font-size:12px;color:var(--text-muted)">' + t('已安装', 'Installed') + '</span>'
          : '<button type="button" class="btn btn-secondary btn-xs" data-plugin-install="' + esc(item.id) + '">' + t('安装', 'Install') + '</button>') +
        '</div>' +
        '</div>'
      );
    }).join('');

    return (
      '<section data-page="plugins">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('插件扩展平台 (Plugins & UI Slots)', 'Plugins & UI Extensions') + '</h1><p class="page-sub">' + t('支持声明式 UI 槽位、主题 Token、斜杠命令与自定义插件 JSON 安装（不包含重复 MCP 连接器）', 'Declarative UI slots, theme tokens, slash commands & custom plugin JSON installer (distinct from Connectors/MCP)') + '</p></div>' +
      '<div class="row">' +
      '<button type="button" class="btn btn-secondary btn-sm" id="pluginsGoConnectorsBtn">' + t('连接器', 'Connectors') + '</button>' +
      '<button type="button" class="btn btn-sm" id="installCustomPluginBtn">+ ' + t('导入插件', 'Import') + '</button>' +
      '</div>' +
      '</div>' +

      '<div class="section-head"><span class="section-title">' + t('已安装插件', 'Installed Plugins') + '</span></div>' +
      '<div class="card-flush" style="margin-bottom:18px">' +
      (installedHtml || '<div class="list-row" style="color:var(--text-muted)">' + t('暂无已安装扩展插件', 'No plugins installed yet') + '</div>') +
      '</div>' +

      '<div class="section-head"><span class="section-title">' + t('插件市场 (Plugins Marketplace)', 'Plugins Marketplace') + '</span></div>' +
      '<div class="row" style="margin-bottom:14px;gap:10px">' +
      '<input class="input" id="pluginSearchInput" style="max-width:260px" placeholder="' + t('搜索插件与 UI 扩展...', 'Search plugins...') + '" value="' + esc(state.pluginSearch) + '" />' +
      '<div class="row" style="gap:6px;flex:1">' + catPills + '</div>' +
      '</div>' +
      '<div class="connector-grid">' +
      (marketHtml || '<div class="card" style="grid-column:1/-1;color:var(--text-muted)">' + t('没有匹配的插件', 'No matching plugins') + '</div>') +
      '</div>' +
      '</section>'
    );
  }

  /* ========================== 5. DEVICES & SESSIONS PAGE ========================== */
  function renderDevicesPage() {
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
        '<td><strong>' + esc(d.deviceName) + '</strong></td>' +
        '<td><span class="mono">@' + esc(ownerLabel) + '</span>' + (ownerDisplay && ownerDisplay !== ownerLabel ? ' <span style="font-size:11.5px;color:var(--text-muted)">(' + esc(ownerDisplay) + ')</span>' : '') + '</td>' +
        '<td><span class="badge">' + esc(d.platform) + '</span></td>' +
        '<td>' + esc(d.clientKind) + '</td>' +
        '<td>' + esc(fmtTime(d.lastSeenAtMs)) + '</td>' +
        '<td>' + (active ? '<span class="badge badge-success">' + t('活跃', 'Active') + '</span>' : '<span class="badge badge-danger">' + t('已吊销', 'Revoked') + '</span>') + '</td>' +
        '<td>' + (active ? '<button type="button" class="btn btn-danger btn-xs" data-revoke-dev="' + esc(d.id) + '">' + t('撤销', 'Revoke') + '</button>' : '') + '</td>' +
        '</tr>'
      );
    }).join('');

    var cuaRows = (state.computers || []).map(function (c) {
      var dispCount = Array.isArray(c.displays) ? c.displays.length : 0;
      return (
        '<tr>' +
        '<td><strong>' + esc(c.label || c.id) + '</strong><div class="mono" style="font-size:11px;color:var(--text-muted)">' + esc(c.id) + '</div></td>' +
        '<td><span class="badge">' + esc(c.platform || '-') + '</span></td>' +
        '<td>' + (c.connected ? '<span class="badge badge-success">' + t('在线', 'Online') + '</span>' : '<span class="badge">' + t('离线', 'Offline') + '</span>') + '</td>' +
        '<td>' + switchHtml('', Boolean(c.cuaEnabled), 'data-toggle-comp-cua="' + esc(c.id) + '"') + '</td>' +
        '<td>' + dispCount + ' ' + t('块屏幕', 'display(s)') + '</td>' +
        '<td class="row" style="gap:6px">' +
        '<button type="button" class="btn btn-secondary btn-sm" data-rename-comp="' + esc(c.id) + '">' + t('重命名', 'Rename') + '</button>' +
        '<button type="button" class="btn btn-danger btn-sm" data-del-comp="' + esc(c.id) + '">' + t('移除', 'Remove') + '</button>' +
        '</td>' +
        '</tr>'
      );
    }).join('');

    return (
      '<section data-page="devices">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('设备与会话', 'Devices & Sessions') + '</h1><p class="page-sub">' + t('查看客户端连接地址，并管理所有已登录设备、会话与桌面 CUA 节点', 'Share client host address and manage logged-in devices, sessions & Desktop CUA nodes') + '</p></div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:16px">' +
      '<div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">' +
      '<h2 style="margin:0;font-size:16px">' + t('客户端连接地址', 'Client Host Address') + '</h2>' +
      '<button type="button" class="btn btn-secondary btn-xs" id="devGoUsersBtn">' + t('成员', 'Users') + '</button>' +
      '</div>' +
      '<p style="margin:0 0 14px;font-size:13px;color:var(--text-secondary)">' + t('客户端请使用管理员或成员账号密码登录', 'Clients should sign in with an admin or member username and password.') + '</p>' +
      '<div class="field-group">' +
      '<label class="field-label">' + t('Host 服务地址', 'Host URL') + '</label>' +
      '<div class="row" style="gap:8px">' +
      '<input class="input mono" style="flex:1;font-size:12.5px" readonly value="' + esc(hostOrigin) + '" id="clientHostUrlInput" />' +
      '<button type="button" class="btn btn-secondary btn-xs" id="copyHostUrlBtn">' + t('复制', 'Copy') + '</button>' +
      '</div>' +
      '</div>' +
      '<div class="field-group" style="margin-bottom:0">' +
      '<label class="field-label">' + t('客户端唤起链接', 'Client Deep Link') + '</label>' +
      '<div class="row" style="gap:8px">' +
      '<input class="input mono" style="flex:1;font-size:12.5px" readonly value="' + esc(deepLink) + '" id="clientDeepLinkInput" />' +
      '<button type="button" class="btn btn-secondary btn-xs" id="copyDeepLinkBtn">' + t('复制', 'Copy') + '</button>' +
      '</div>' +
      '</div>' +
      '</div>' +

      '<div class="section-head"><span class="section-title">' + t('已登录设备与会话', 'Logged-in Devices & Sessions') + '</span></div>' +
      '<div class="card-flush table-wrap" style="margin-bottom:18px"><table><thead><tr><th>' + t('设备名', 'Device') + '</th><th>' + t('所属用户', 'Owner') + '</th><th>' + t('平台', 'Platform') + '</th><th>' + t('客户端', 'Client') + '</th><th>' + t('最近活跃', 'Last Seen') + '</th><th>' + t('状态', 'Status') + '</th><th></th></tr></thead><tbody>' + (devRows || '<tr><td colspan="7" style="color:var(--text-muted)">' + t('暂无已登录设备', 'No logged-in devices') + '</td></tr>') + '</tbody></table></div>' +

      '<div class="section-head"><span class="section-title">' + t('桌面 CUA 节点', 'Desktop CUA Nodes') + '</span></div>' +
      '<div class="card-flush table-wrap"><table><thead><tr><th>' + t('节点名称', 'Machine') + '</th><th>' + t('平台', 'Platform') + '</th><th>' + t('连接状态', 'Status') + '</th><th>CUA</th><th>' + t('显示器', 'Displays') + '</th><th></th></tr></thead><tbody>' + (cuaRows || '<tr><td colspan="6" style="color:var(--text-muted)">' + t('暂无已注册桌面 CUA 节点', 'No Desktop CUA nodes registered') + '</td></tr>') + '</tbody></table></div>' +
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
      '<button type="button" class="btn btn-secondary btn-sm" id="refreshAuditBtn">' + t('刷新', 'Refresh') + '</button>' +
      '<button type="submit" class="btn btn-sm">' + t('添加', 'Add') + '</button>' +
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
        '<button type="button" class="btn btn-secondary btn-xs" data-edit-user="' + esc(u.id) + '">' + t('编辑', 'Edit') + '</button>' +
        '<button type="button" class="btn btn-secondary btn-xs" data-reset-pw="' + esc(u.id) + '">' + t('改密', 'Reset') + '</button>' +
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
      '<button type="submit" class="btn btn-sm">' + t('创建', 'Create') + '</button>' +
      '</form>' +
      '</div>' +

      '<div class="card-flush table-wrap"><table><thead><tr><th>' + t('用户名', 'Username') + '</th><th>' + t('显示名称', 'Display Name') + '</th><th>' + t('角色', 'Role') + '</th><th>' + t('创建时间', 'Created') + '</th><th></th></tr></thead><tbody>' + (rows || '') + '</tbody></table></div>' +
      '</section>'
    );
  }

  /* ========================== 8. BACKUP & DIAGNOSTICS PAGE ========================== */
  function renderDiagnosticsPage() {
    var d = state.diagnostics || {};
    var ts = state.tenantSettings || {};
    var tsNotif = ts.notifications || {};
    var tsSugg = ts.suggestions || {};
    var boxCount = (state.boxes || []).length;
    var compCount = (state.computers || []).length;

    return (
      '<section data-page="diagnostics">' +
      '<div class="page-header">' +
      '<div><h1 class="page-title">' + t('备份与诊断', 'Backup & Diagnostics') + '</h1><p class="page-sub">' + t('系统运行状态监控、热重载、租户默认设置与配置 JSON 备份恢复', 'Host diagnostics, in-process hot-reload, tenant settings & JSON backup/restore') + '</p></div>' +
      '<button type="button" class="btn btn-secondary btn-sm" id="diagHotReloadBtn">' + t('重载', 'Reload') + '</button>' +
      '</div>' +

      '<div class="grid-3" style="margin-bottom:16px">' +
      '<div class="kpi-card"><div class="kpi-label">' + t('Host 版本 / Node', 'Host / Node') + '</div><div class="kpi-value" style="font-size:17px">' + esc(d.hostVersion || '0.1.0-native') + '</div><div class="kpi-sub">Node ' + esc(d.nodeVersion || '-') + (d.pid ? (' · PID ' + esc(String(d.pid))) : '') + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">' + t('运行时长 / 模式', 'Uptime / LLM Mode') + '</div><div class="kpi-value" style="font-size:17px">' + fmtUptime(d.uptimeSec) + '</div><div class="kpi-sub">' + (d.demoLlm ? 'Demo LLM' : 'Real LLM') + '</div></div>' +
      '<div class="kpi-card"><div class="kpi-label">' + t('SQLite / Box / 桌面', 'SQLite / Boxes / CUA') + '</div><div class="kpi-value" style="font-size:17px">' + (d.users || 0) + ' ' + t('用户', 'users') + ' · ' + (d.activeDevices || 0) + ' ' + t('设备', 'dev') + '</div><div class="kpi-sub">Mode: ' + esc(d.boxMode || (state.boxConfig && state.boxConfig.mode) || 'remote') + ' · Box: ' + boxCount + ' · Desktop: ' + compCount + '</div></div>' +
      '</div>' +

      (function () {
        var bc = (state.boxConfig && state.boxConfig.config) || {};
        var bMode = (state.boxConfig && state.boxConfig.mode) || bc.mode || d.boxMode || 'remote';
        var bRt = (state.boxConfig && state.boxConfig.runtime) || {};
        var rootsStr = Array.isArray(bc.hostAllowedRoots) ? bc.hostAllowedRoots.join(':') : '';
        var docOut = state.boxDoctor ? '<pre style="margin:10px 0 0;padding:10px;border-radius:10px;background:var(--bg-surface-2,rgba(128,128,128,0.08));font-size:11.5px;overflow:auto;max-height:180px">' + esc(JSON.stringify(state.boxDoctor, null, 2)) + '</pre>' : '';
        return (
          '<div class="card" style="margin-bottom:18px" id="boxModeConfigCard">' +
          '<div class="row" style="justify-content:space-between;margin-bottom:12px">' +
          '<div><div style="font-weight:600">' + t('Box 运行模式', 'Box Runtime Mode') + '</div><div style="font-size:12.5px;color:var(--text-secondary)">' + t('支持无 Box 模式（纯对话/连接器）、宿主模式（部署机直接作为 Box）与独立远程 boxd 模式', 'Choose No-Box mode, Host-as-Box (deployment machine), or remote boxd daemon') + '</div></div>' +
          '<div class="row" style="gap:8px">' +
          '<button type="button" class="btn btn-secondary btn-sm" id="runBoxDoctorBtn">' + t('运行自检', 'Run Doctor') + '</button>' +
          '<button type="button" class="btn btn-sm" id="saveBoxConfigBtn">' + t('保存配置', 'Save') + '</button>' +
          '</div></div>' +
          '<div class="field-group"><label class="field-label">' + t('当前运行模式', 'Runtime Mode') + '</label>' +
          '<select class="select" id="boxModeSelect">' +
          '<option value="none"' + (bMode === 'none' ? ' selected' : '') + '>' + t('无 Box 模式 (none) — 关闭云电脑工具', 'No-Box Mode (none) — disable cloud computer tools') + '</option>' +
          '<option value="host"' + (bMode === 'host' ? ' selected' : '') + '>' + t('宿主模式 (host) — 部署机即 Box', 'Host Mode (host) — deployment machine as Box') + (bRt.hostname ? (' (' + esc(bRt.hostname) + ')') : '') + '</option>' +
          '<option value="remote"' + (bMode === 'remote' ? ' selected' : '') + '>' + t('独立远程 Box (remote) — 连接 boxd', 'Remote Box (remote) — external boxd daemon') + '</option>' +
          '</select></div>' +
          '<div id="boxHostFields" style="' + (bMode === 'host' ? '' : 'display:none') + '">' +
          '<div class="grid-2">' +
          '<div class="field-group"><label class="field-label">' + t('宿主工作目录', 'Host Workspace Dir') + '</label><input class="input" id="boxHostWorkspace" value="' + esc(bc.hostWorkspaceDir || '') + '" placeholder="./.data/host-workspace" /></div>' +
          '<div class="field-group"><label class="field-label">' + t('允许访问的额外目录（冒号分隔）', 'Allowed Extra Roots (colon-separated)') + '</label><input class="input" id="boxHostRoots" value="' + esc(rootsStr) + '" placeholder="/path/to/projects:/tmp" /></div>' +
          '<div class="field-group"><label class="field-label">' + t('可选宿主 VNC 地址', 'Optional Host VNC URL') + '</label><input class="input" id="boxHostVncUrl" value="' + esc(bc.hostVncUrl || '') + '" placeholder="http://127.0.0.1:6080" /></div>' +
          '<div class="field-group" style="display:flex;flex-direction:column;justify-content:center;gap:8px">' +
          '<div class="row">' + switchHtml('boxHostFullFs', Boolean(bc.hostFullFs)) + '<span style="font-size:13px">' + t('允许访问部署机完整文件系统', 'Allow full host filesystem access') + '</span></div>' +
          '<div class="row">' + switchHtml('boxHostGuiEnabled', bc.hostGuiEnabled !== false) + '<span style="font-size:13px">' + t('启用宿主桌面 GUI 工具（若可用）', 'Enable host GUI tools (when available)') + '</span></div>' +
          '</div></div></div>' +
          '<div id="boxRemoteFields" style="' + (bMode === 'remote' ? '' : 'display:none') + '">' +
          '<div class="grid-2">' +
          '<div class="field-group"><label class="field-label">' + t('boxd Exec URL', 'boxd Exec URL') + '</label><input class="input" id="boxRemoteExecUrl" value="' + esc(bc.remoteExecUrl || '') + '" placeholder="http://127.0.0.1:1337" /></div>' +
          '<div class="field-group"><label class="field-label">' + t('boxd Window URL', 'boxd Window URL') + '</label><input class="input" id="boxRemoteWindowUrl" value="' + esc(bc.remoteWindowUrl || '') + '" placeholder="http://127.0.0.1:1339" /></div>' +
          '<div class="field-group"><label class="field-label">' + t('noVNC Fork URL', 'noVNC Fork URL') + '</label><input class="input" id="boxRemoteVncUrl" value="' + esc(bc.remoteVncUrl || '') + '" placeholder="http://127.0.0.1:6081" /></div>' +
          '<div class="field-group"><label class="field-label">' + t('noVNC Desktop URL', 'noVNC Desktop URL') + '</label><input class="input" id="boxRemoteDesktopVncUrl" value="' + esc(bc.remoteDesktopVncUrl || '') + '" placeholder="http://127.0.0.1:6080" /></div>' +
          '<div class="field-group"><label class="field-label">' + t('boxd Token（留空保持不变）', 'boxd Token (leave blank to keep)') + '</label><input class="input" type="password" id="boxRemoteToken" placeholder="' + (bc.hasRemoteToken ? '••••••••' : 'BOXD_TOKEN') + '" /></div>' +
          '</div></div>' +
          docOut +
          '</div>'
        );
      })() +

      '<div class="card" style="margin-bottom:18px" id="tenantSettingsCard">' +
      '<div class="row" style="justify-content:space-between;margin-bottom:12px">' +
      '<div><div style="font-weight:600">' + t('租户与主机默认设置', 'Tenant Settings') + '</div><div style="font-size:12.5px;color:var(--text-secondary)">' + t('配置默认时区、本地工具权限上限、通知与输入建议策略', 'Configure host timezone, local tool permission ceiling, notifications & suggestions defaults') + '</div></div>' +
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
      '<div class="field-group" style="display:flex;flex-direction:column;justify-content:center;gap:8px">' +
      '<div class="row">' + switchHtml('tsNotifEnabled', tsNotif.isEnabled !== false) + '<span style="font-size:13px">' + t('默认开启桌面/主机通知', 'Enable notifications by default') + '</span></div>' +
      '<div class="row">' + switchHtml('tsSuggEnabled', tsSugg.enabled !== false) + '<span style="font-size:13px">' + t('默认开启输入建议与补全', 'Enable input suggestions & completion') + '</span></div>' +
      '</div>' +
      '</div>' +
      '</div>' +

      '<div class="grid-2" style="margin-bottom:18px">' +
      '<div class="card">' +
      '<div style="font-weight:600;margin-bottom:8px">' + t('导出配置备份', 'Export Configuration Backup') + '</div>' +
      '<p style="font-size:13px;color:var(--text-secondary);margin:0 0 12px">' + t('将 Bot、模型路由、连接器、技能、定时任务、自动审批规则、Webhook 与系统设置导出为完整 JSON 快照。默认脱敏凭据，仅勾选下方开关时包含 API Key / Webhook Secret。', 'Download Bots, model routing, connectors, skills, automations, auto-approve rules, webhooks & settings. Credentials are redacted unless explicitly included below.') + '</p>' +
      '<div class="row" style="justify-content:space-between">' +
      '<div class="row">' + switchHtml('exportIncludeCreds', false) + '<span style="font-size:12.5px">' + t('显式包含 API Key 与 Webhook Secret', 'Explicitly include API keys & secrets') + '</span></div>' +
      '<button type="button" class="btn btn-sm" id="exportBackupBtn">' + t('导出', 'Export') + '</button>' +
      '</div>' +
      '</div>' +

      '<div class="card">' +
      '<div style="font-weight:600;margin-bottom:8px">' + t('恢复配置', 'Restore Configuration') + '</div>' +
      '<p style="font-size:13px;color:var(--text-secondary);margin:0 0 12px">' + t('选择之前导出的 RokBot Host JSON 备份文件并立即恢复全部配置项。', 'Upload a previously exported RokBot Host JSON backup file to restore settings, models, bots, rules & webhooks.') + '</p>' +
      '<div class="row">' +
      '<input type="file" id="restoreFileInput" accept=".json,application/json" style="flex:1;font-size:12.5px" />' +
      '<button type="button" class="btn btn-secondary btn-sm" id="restoreBackupBtn">' + t('恢复', 'Restore') + '</button>' +
      '</div>' +
      '</div>' +
      '</div>' +

      (function () {
        var tab = state.legacyMigrateTab || 'remote';
        var pv = state.legacyMigratePreview;
        var res = state.legacyMigrateResult;
        var busy = Boolean(state.legacyMigrateBusy);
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

        var html = '<div class="card" id="legacyMigrateCard" style="margin-bottom:18px">' +
          '<div class="row" style="justify-content:space-between;align-items:flex-start;margin-bottom:10px">' +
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
            '<div class="field-group"><label class="field-label">' + t('旧版 Host 地址', 'Legacy Host URL') + '</label><input class="input" id="lmRemoteUrl" placeholder="http://192.168.1.10:3000" /></div>' +
            '<div class="field-group"><label class="field-label">' + t('管理员用户名（可选）', 'Admin Username (optional)') + '</label><input class="input" id="lmRemoteUser" placeholder="admin" /></div>' +
            '<div class="field-group"><label class="field-label">' + t('管理员密码', 'Admin Password') + '</label><input class="input" id="lmRemotePass" type="password" placeholder="••••••••" /></div>' +
            '</div>' +
            '<div class="row" style="flex-wrap:wrap;gap:14px;margin-bottom:12px">' +
            checkboxHtml('lmIncludeCreds', true, t('包含 API Key 与凭据', 'Include API keys & secrets')) +
            checkboxHtml('lmIncludeTranscripts', true, t('导入聊天记录', 'Include transcripts')) +
            checkboxHtml('lmIncludeAttachments', true, t('导入附件与头像', 'Include attachments & avatars')) +
            checkboxHtml('lmPauseAutos', true, t('定时任务默认暂停', 'Pause imported automations')) +
            '</div>' +
            '<div class="row" style="gap:8px">' +
            '<button type="button" class="btn btn-secondary btn-sm" id="lmRemotePreviewBtn"' + (busy ? ' disabled' : '') + '>' + t('连接并预览', 'Connect & Preview') + '</button>' +
            '<button type="button" class="btn btn-sm" id="lmRemoteDirectBtn"' + (busy ? ' disabled' : '') + '>' + t('一键完整迁移', 'One-Click Full Migrate') + '</button>' +
            '</div>';
        } else {
          html += '<div class="grid-2" style="margin-bottom:10px">' +
            '<div class="field-group"><label class="field-label">' + t('上传旧版备份文件 (.tgz / .tar.gz / .zip / .json)', 'Upload Archive (.tgz / .tar.gz / .zip / .json)') + '</label><input type="file" id="lmArchiveFile" accept=".tgz,.tar.gz,.tar,.zip,.json" style="font-size:12.5px;width:100%" /></div>' +
            '<div class="field-group"><label class="field-label">' + t('或填写服务端本地路径 / backup.py 目录', 'Or Server Local Path / Data Dir') + '</label><input class="input" id="lmLocalPath" placeholder="/data-legacy 或 /backup/rokbot_host-data.tgz" /></div>' +
            '</div>' +
            '<div class="row" style="flex-wrap:wrap;gap:14px;margin-bottom:12px">' +
            checkboxHtml('lmArchTranscripts', true, t('导入聊天记录', 'Include transcripts')) +
            checkboxHtml('lmArchAttachments', true, t('导入附件与头像', 'Include attachments & avatars')) +
            checkboxHtml('lmArchPauseAutos', true, t('定时任务默认暂停', 'Pause imported automations')) +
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
            '<div style="font-weight:600">' + t('迁移预览', 'Migration Preview') + ' <span style="font-size:12px;font-weight:500;color:var(--accent);margin-left:8px">' + badgeText + '</span></div>' +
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
              html += '<div class="row" style="justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid var(--border);font-size:12.5px">' +
                '<div><strong>' + esc(pr.name) + '</strong> <span style="color:var(--text-secondary)">(' + esc(pr.apiFormat) + ' · ' + esc(pr.baseUrl) + ')</span></div>' +
                (pr.hasApiKey
                  ? '<span style="color:#10b981;font-weight:500">' + t('✓ 已包含 API Key', '✓ Key included') + '</span>'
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
            html += '<div style="background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.3);border-radius:8px;padding:8px 10px;font-size:12px;color:#b45309">';
            for (var wi = 0; wi < pv.warnings.length; wi++) {
              html += '<div>• ' + esc(pv.warnings[wi]) + '</div>';
            }
            html += '</div>';
          }
          html += '</div>';
        }

        if (res && res.restored) {
          var rr = res.restored;
          html += '<div style="margin-top:12px;padding:10px 12px;border-radius:8px;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.3);font-size:12.5px">' +
            '<div style="font-weight:600;color:#059669;margin-bottom:4px">' + t('迁移完成', 'Migration Complete') + ' (' + esc(res.sourceKind || '') + ')</div>' +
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
      })() +
      '</section>'
    );
  }

  /* ========================== PAGE EVENT BINDINGS ========================== */
  function bindPageEvents() {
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
      var goUsers = document.getElementById('ovGoUsersBtn');
      if (goUsers) goUsers.onclick = function () {
        state.page = 'users';
        try { localStorage.setItem(NAV_KEY, 'users'); } catch (e) {}
        render();
        loadPageData('users');
      };
      var goDev = document.getElementById('ovGoDevices');
      if (goDev) goDev.onclick = function () {
        state.page = 'devices';
        try { localStorage.setItem(NAV_KEY, 'devices'); } catch (e) {}
        render();
        loadPageData('devices');
      };
    }

    if (state.page === 'bots') {
      bindBotsEvents();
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

    if (state.page === 'plugins') {
      bindPluginsEvents();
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

    var subTabBtns = document.querySelectorAll('[data-models-subtab]');
    for (var st = 0; st < subTabBtns.length; st++) {
      subTabBtns[st].onclick = function () {
        state.modelsSubTab = this.getAttribute('data-models-subtab') || 'providers';
        render();
      };
    }

    var searchModelsEl = document.getElementById('modelsSearchInput');
    if (searchModelsEl) searchModelsEl.oninput = function () {
      state.modelsSearch = this.value;
      render();
      var nextIn = document.getElementById('modelsSearchInput');
      if (nextIn) { nextIn.focus(); nextIn.setSelectionRange(nextIn.value.length, nextIn.value.length); }
    };

    var reloadBtn = document.getElementById('reloadModelsBtn');
    if (reloadBtn) reloadBtn.onclick = async function () {
      try {
        await api('/model/reload', { method: 'POST', body: '{}' });
        await loadModels();
        toast(t('已触发配置重载', 'Model reload triggered'), 'info');
        render();
      } catch (e) { toast(e.message, 'danger'); }
    };

    var heroEffortBtns = document.querySelectorAll('[data-hero-effort]');
    for (var he = 0; he < heroEffortBtns.length; he++) {
      heroEffortBtns[he].onclick = async function () {
        var ef = this.getAttribute('data-hero-effort') || 'default';
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        var fallbackId = cfg.profiles[0] ? cfg.profiles[0].id : '';
        cfg.defaultRoute = cfg.defaultRoute || { profileId: fallbackId, effort: ef, fallbacks: [] };
        cfg.defaultRoute.effort = ef;
        await saveCfg(cfg);
      };
    }

    var heroTestBtn = document.getElementById('testDefaultModelBtn');
    if (heroTestBtn) heroTestBtn.onclick = async function () {
      var cfg = state.modelResp && state.modelResp.config;
      var pid = cfg && cfg.defaultRoute && cfg.defaultRoute.profileId;
      if (!pid) return;
      this.disabled = true;
      try {
        state.profileTestResults[pid] = await api('/model/test', { method: 'POST', body: JSON.stringify({ profileId: pid }) });
      } catch (e) {
        state.profileTestResults[pid] = { ok: false, error: e.message };
      }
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

    var addProfForBtns = document.querySelectorAll('[data-add-profile-for]');
    for (var ap = 0; ap < addProfForBtns.length; ap++) {
      addProfForBtns[ap].onclick = function () {
        openProfileModal(null, this.getAttribute('data-add-profile-for'));
      };
    }

    var editProfBtns = document.querySelectorAll('[data-edit-profile]');
    for (var epf = 0; epf < editProfBtns.length; epf++) {
      editProfBtns[epf].onclick = function () {
        var prId = this.getAttribute('data-edit-profile');
        var prof = (state.modelResp.config.profiles || []).find(function (p) { return p.id === prId; });
        if (prof) openProfileModal(prof, prof.providerId);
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

    function pruneRemovedProfilesFromRoutes(cfg) {
      var valid = {};
      for (var i = 0; i < (cfg.profiles || []).length; i++) valid[cfg.profiles[i].id] = true;
      var firstValid = cfg.profiles && cfg.profiles[0] ? cfg.profiles[0].id : '';
      if (cfg.defaultRoute) {
        if (!valid[cfg.defaultRoute.profileId] && firstValid) cfg.defaultRoute.profileId = firstValid;
        cfg.defaultRoute.fallbacks = (cfg.defaultRoute.fallbacks || []).filter(function (f) { return f && valid[f.profileId]; });
      }
      if (cfg.botRoutes) {
        var nextBots = {};
        Object.keys(cfg.botRoutes).forEach(function (bid) {
          var br = cfg.botRoutes[bid];
          if (!br) return;
          if (!valid[br.profileId]) return;
          br.fallbacks = (br.fallbacks || []).filter(function (f) { return f && valid[f.profileId]; });
          nextBots[bid] = br;
        });
        cfg.botRoutes = nextBots;
      }
      if (cfg.scenarioRoutes) {
        Object.keys(cfg.scenarioRoutes).forEach(function (sk) {
          var sr = cfg.scenarioRoutes[sk];
          if (!sr || !valid[sr.profileId]) delete cfg.scenarioRoutes[sk];
        });
      }
    }

    var delProvs = document.querySelectorAll('[data-del-provider]');
    for (var dp = 0; dp < delProvs.length; dp++) {
      delProvs[dp].onclick = async function () {
        var pid = this.getAttribute('data-del-provider');
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        cfg.providers = cfg.providers.filter(function (p) { return p.id !== pid; });
        cfg.profiles = cfg.profiles.filter(function (pr) { return pr.providerId !== pid; });
        if (cfg.profiles.length === 0) return toast(t('至少保留一个模型档案', 'Keep at least one profile'), 'danger');
        pruneRemovedProfilesFromRoutes(cfg);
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
        var nextProfiles = cfg.profiles.filter(function (pr) { return pr.id !== prId; });
        if (nextProfiles.length === 0) return toast(t('至少保留一个模型档案', 'Keep at least one profile'), 'danger');
        cfg.profiles = nextProfiles;
        pruneRemovedProfilesFromRoutes(cfg);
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

    var qcBtns = document.querySelectorAll('[data-quick-connect-preset]');
    for (var q = 0; q < qcBtns.length; q++) {
      qcBtns[q].onclick = function () {
        var pid = this.getAttribute('data-quick-connect-preset');
        var preset = (state.modelPresets || []).find(function (p) { return p.id === pid; });
        if (preset) openQuickConnectModal(preset);
      };
    }

    var oauthStartBtns = document.querySelectorAll('[data-oauth-start]');
    for (var oa = 0; oa < oauthStartBtns.length; oa++) {
      oauthStartBtns[oa].onclick = function () {
        var opid = this.getAttribute('data-oauth-start');
        var tpl = (state.oauthCatalog || []).find(function (x) { return x.oauthProviderId === opid; });
        if (tpl) openOAuthOnboardingModal(tpl);
      };
    }

    var oauthRefreshAllBtn = document.getElementById('oauthRefreshAllBtn');
    if (oauthRefreshAllBtn) {
      oauthRefreshAllBtn.onclick = async function () {
        oauthRefreshAllBtn.disabled = true;
        try {
          var res = await api('/model/oauth/refresh-all', { method: 'POST', body: '{}' });
          toast(
            t('已刷新 ', 'Refreshed ') + (res.refreshed || 0) + (res.failed ? (', ' + t('失败 ', 'failed ') + res.failed) : ''),
            res.failed && !res.refreshed ? 'danger' : 'success'
          );
          await loadModels();
          render();
        } catch (err) {
          toast(err.message || t('批量刷新失败', 'Refresh all failed'), 'danger');
        } finally {
          oauthRefreshAllBtn.disabled = false;
        }
      };
    }

    var oauthRefBtns = document.querySelectorAll('[data-oauth-refresh]');
    for (var orf = 0; orf < oauthRefBtns.length; orf++) {
      oauthRefBtns[orf].onclick = async function () {
        var aid = this.getAttribute('data-oauth-refresh');
        try {
          await api('/model/oauth/accounts/' + encodeURIComponent(aid) + '/refresh', { method: 'POST', body: '{}' });
          toast(t('OAuth 令牌已刷新', 'OAuth token refreshed'), 'success');
          await loadModels();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var oauthDiscBtns = document.querySelectorAll('[data-oauth-disconnect]');
    for (var odc = 0; odc < oauthDiscBtns.length; odc++) {
      oauthDiscBtns[odc].onclick = async function () {
        var aid = this.getAttribute('data-oauth-disconnect');
        try {
          await api('/model/oauth/accounts/' + encodeURIComponent(aid), { method: 'DELETE' });
          toast(t('OAuth 账号已断开', 'OAuth account disconnected'), 'info');
          await loadModels();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }
  }

  function openOAuthOnboardingModal(tpl) {
    var isCustom = tpl.oauthProviderId === 'custom-oauth';
    var advExpanded = isCustom;
    var body =
      '<div id="oauthWizardWrap">' +
      '<div id="oaModalError" class="hidden" role="alert" style="margin-bottom:10px;padding:9px 11px;border-radius:10px;border:1px solid rgba(220,38,38,0.28);color:var(--danger,#dc2626);background:var(--danger-bg,rgba(220,38,38,0.08));font-size:12.5px"></div>' +
      '<div id="oauthPendingBox" class="' + (isCustom ? 'hidden' : '') + '">' +
      (!isCustom ? '<div style="padding:18px 8px;text-align:center;color:var(--text-secondary);font-size:13px">' + t('正在创建授权会话...', 'Preparing authorization session...') + '</div>' : '') +
      '</div>' +
      (isCustom
        ? ''
        : '<div style="margin-top:8px"><button type="button" class="oauth-adv-toggle" id="oaToggleAdvBtn">' + t('▸ 高级设置 / 自定义参数', '▸ Advanced / Custom Overrides') + '</button></div>') +
      '<form id="oauthStartForm" class="' + (isCustom ? '' : 'hidden') + '" style="margin-top:10px">' +
      '<div class="field-group"><label class="field-label">' + t('服务商显示名称', 'Provider Name') + '</label><input class="input" id="oaProvName" value="' + esc(tpl.displayName) + '" required /></div>' +
      (isCustom
        ? '<div class="row"><div class="field-group" style="flex:1"><label class="field-label">' + t('授权流程', 'Flow Type') + '</label><select class="select" id="oaFlowType"><option value="pkce">PKCE (S256)</option><option value="device">Device Code (RFC 8628)</option></select></div>' +
          '<div class="field-group" style="flex:1"><label class="field-label">' + t('协议格式', 'API Format') + '</label><select class="select" id="oaApiFormat"><option value="openai">openai</option><option value="openai-responses">openai-responses</option><option value="anthropic">anthropic</option></select></div></div>' +
          '<div class="field-group"><label class="field-label">Base URL</label><input class="input mono" id="oaBaseUrl" placeholder="https://api.example.com/v1" required /></div>' +
          '<div class="field-group"><label class="field-label">Auth / Device URL</label><input class="input mono" id="oaAuthUrl" placeholder="https://auth.example.com/oauth/authorize" required /></div>' +
          '<div class="field-group"><label class="field-label">Token URL</label><input class="input mono" id="oaTokenUrl" placeholder="https://auth.example.com/oauth/token" required /></div>' +
          '<div class="field-group"><label class="field-label">Client ID</label><input class="input mono" id="oaClientId" required /></div>' +
          '<div class="field-group"><label class="field-label">Redirect URI (' + t('可选', 'optional') + ')</label><input class="input mono" id="oaRedirectUri" placeholder="https://your-host/oauth/callback" /></div>'
        : '<div class="field-group"><label class="field-label">Client ID (' + t('可选覆盖', 'optional override') + ')</label><input class="input mono" id="oaClientId" placeholder="' + esc(t('留空使用内置官方客户端', 'Leave blank to use built-in client')) + '" /></div>' +
          '<div class="field-group"><label class="field-label">Redirect URI (' + t('可选覆盖', 'optional override') + ')</label><input class="input mono" id="oaRedirectUri" placeholder="' + esc(t('留空使用默认回调地址', 'Leave blank for default callback')) + '" /></div>' +
          '<div class="field-group"><label class="field-label">Base URL (' + t('可选覆盖', 'optional override') + ')</label><input class="input mono" id="oaBaseUrl" placeholder="' + esc(tpl.defaultBaseUrl || '') + '" /></div>') +
      (tpl.supportsClientSecret
        ? '<div class="field-group"><label class="field-label">Client Secret (' + t('可选', 'optional') + ')</label><input class="input" id="oaClientSecret" type="password" /></div>'
        : '') +
      '<div class="row" style="justify-content:flex-end;margin-top:12px"><button type="submit" class="btn btn-sm">' + (isCustom ? t('开始 OAuth 授权', 'Start Authorization') : t('重新生成授权', 'Restart Authorization')) + '</button></div>' +
      '</form>' +
      '</div>';

    var pollTimer = null;
    var onMsg = null;
    var closed = false;
    var setModalError = function (msg) {
      var errEl = document.getElementById('oaModalError');
      if (!errEl) return;
      if (msg) {
        errEl.textContent = String(msg);
        errEl.classList.remove('hidden');
      } else {
        errEl.textContent = '';
        errEl.classList.add('hidden');
      }
    };
    var stopMonitors = function () {
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      if (onMsg) { window.removeEventListener('message', onMsg); onMsg = null; }
    };

    openModal('OAuth · ' + cleanOAuthDisplayName(tpl.displayName, tpl.oauthProviderId), body, function (close) {
      var backdrop = document.getElementById('modalBackdrop');
      var closeBtn = document.getElementById('modalCloseBtn');
      var origClose = close;
      var wrappedClose = function () { closed = true; stopMonitors(); origClose(); };
      if (closeBtn) closeBtn.onclick = wrappedClose;
      if (backdrop) backdrop.onclick = function (e) { if (e.target && e.target.id === 'modalBackdrop') wrappedClose(); };

      var advBtn = document.getElementById('oaToggleAdvBtn');
      if (advBtn) {
        advBtn.onclick = function () {
          advExpanded = !advExpanded;
          var formEl = document.getElementById('oauthStartForm');
          if (formEl) formEl.classList.toggle('hidden', !advExpanded);
          advBtn.textContent = advExpanded
            ? t('▾ 收起高级设置', '▾ Hide Advanced')
            : t('▸ 高级设置 / 自定义参数', '▸ Advanced / Custom Overrides');
          if (advExpanded) enhanceCustomSelects(formEl);
        };
      }

      var startOAuthFlow = async function () {
        stopMonitors();
        setModalError('');
        var payload = {
          oauthProviderId: tpl.oauthProviderId,
          providerName: (document.getElementById('oaProvName') && document.getElementById('oaProvName').value.trim()) || tpl.displayName,
          autoCreateProfiles: true
        };
        var cidEl = document.getElementById('oaClientId');
        if (cidEl && cidEl.value.trim()) payload.clientId = cidEl.value.trim();
        var csEl = document.getElementById('oaClientSecret');
        if (csEl && csEl.value.trim()) payload.clientSecret = csEl.value.trim();
        var ruEl = document.getElementById('oaRedirectUri');
        if (ruEl && ruEl.value.trim()) payload.redirectUri = ruEl.value.trim();
        var buEl = document.getElementById('oaBaseUrl');
        if (buEl && buEl.value.trim()) payload.baseUrl = buEl.value.trim();
        if (isCustom) {
          payload.flowType = document.getElementById('oaFlowType').value;
          payload.apiFormat = document.getElementById('oaApiFormat').value;
          payload.authUrl = document.getElementById('oaAuthUrl').value.trim();
          payload.tokenUrl = document.getElementById('oaTokenUrl').value.trim();
        }
        try {
          var res = await api('/model/oauth/start', { method: 'POST', body: JSON.stringify(payload) });
          if (closed) return;
          var box = document.getElementById('oauthPendingBox');
          if (!box) return;
          box.classList.remove('hidden');
          if (isCustom) {
            document.getElementById('oauthStartForm').classList.add('hidden');
          } else if (advExpanded) {
            advExpanded = false;
            document.getElementById('oauthStartForm').classList.add('hidden');
            if (advBtn) advBtn.textContent = t('▸ 高级设置 / 自定义参数', '▸ Advanced / Custom Overrides');
          }

          if (res.flow === 'device') {
            box.innerHTML =
              '<div class="oauth-step-card">' +
              '<div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:8px">' + t('1. 打开授权页面并输入以下设备验证码：', '1. Open the verification page and enter this code:') + '</div>' +
              '<div class="row" style="gap:8px;margin-bottom:12px"><div class="oauth-code-box">' + esc(res.userCode) + '</div><button type="button" class="btn btn-secondary btn-sm" id="oaCopyUserCode">' + t('复制验证码', 'Copy Code') + '</button></div>' +
              '<div class="row" style="gap:8px">' +
              '<a class="btn btn-sm" href="' + esc(res.verificationUriComplete || res.verificationUri) + '" target="_blank" rel="noopener">' + t('打开授权页面', 'Open Verification Page') + '</a>' +
              '<span id="oaPollStatus" style="font-size:12px;color:var(--text-secondary)">' + t('等待授权确认中...', 'Waiting for authorization...') + '</span>' +
              '</div></div>';
            var cpBtn = document.getElementById('oaCopyUserCode');
            if (cpBtn) cpBtn.onclick = function () { copyText(res.userCode); };
          } else {
            var hintHtml = '';
            if (res.loopbackListening) {
              hintHtml = '<div class="oauth-hint-bar ok"><span>✓</span><span>' +
                esc(t('本地回调端口已就绪 (', 'Local callback ready (') + res.redirectUri + t(')，本机浏览器授权后将自动完成。如在远程机器操作，请复制浏览器跳转后的完整地址粘贴到下方。', '). In remote browsers, paste the redirected URL below.')) +
                '</span></div>';
            } else if (tpl.oauthProviderId === 'anthropic-claude') {
              hintHtml = '<div class="oauth-hint-bar"><span>ℹ</span><span>' +
                esc(t('授权后 Anthropic 页面将显示 code#state，点击复制并粘贴到下方即可完成。', 'After authorizing, Anthropic displays code#state. Copy and paste it below.')) +
                '</span></div>';
            }
            box.innerHTML =
              hintHtml +
              '<div class="oauth-step-card">' +
              '<div style="font-size:12.5px;font-weight:600;margin-bottom:8px">' + t('1. 前往浏览器完成登录授权', '1. Complete sign-in in your browser') + '</div>' +
              '<div class="row" style="gap:8px">' +
              '<a class="btn btn-sm" href="' + esc(res.authorizeUrl) + '" target="_blank" rel="noopener">' + t('打开授权页面', 'Open Authorization Page') + '</a>' +
              '<button type="button" class="btn btn-secondary btn-sm" id="oaCopyAuthUrl">' + t('复制授权链接', 'Copy Link') + '</button>' +
              '</div></div>' +
              '<div class="oauth-step-card">' +
              '<div style="font-size:12.5px;font-weight:600;margin-bottom:6px">' + t('2. 自动回调或手动粘贴', '2. Auto-callback or manual paste') + '</div>' +
              '<div style="font-size:12px;color:var(--text-secondary);margin-bottom:8px">' + t('粘贴跳转后的完整 URL（含 ?code=...&state=...）或授权码（支持 Claude code#state）：', 'Paste full callback URL or authorization code (supports Claude code#state):') + '</div>' +
              '<form id="oauthCompleteForm">' +
              '<div class="field-group" style="margin-bottom:10px"><input class="input mono" id="oaManualInput" placeholder="' + esc(tpl.oauthProviderId === 'anthropic-claude' ? 'code#state' : (res.redirectUri || 'http://localhost:1455/auth/callback') + '?code=...&state=...') + '" required /></div>' +
              '<div class="row" style="justify-content:space-between"><span id="oaPollStatus" style="font-size:12px;color:var(--text-muted)">' + t('监听回调中...', 'Waiting for callback...') + '</span><button type="submit" class="btn btn-sm">' + t('完成授权', 'Complete OAuth') + '</button></div>' +
              '</form></div>';
            var cpUrlBtn = document.getElementById('oaCopyAuthUrl');
            if (cpUrlBtn) cpUrlBtn.onclick = function () { copyText(res.authorizeUrl); };
            document.getElementById('oauthCompleteForm').onsubmit = async function (ev) {
              ev.preventDefault();
              setModalError('');
              var rawVal = document.getElementById('oaManualInput').value.trim();
              var bodyComplete = { sessionId: res.sessionId };
              if (rawVal.indexOf('http://') === 0 || rawVal.indexOf('https://') === 0 || rawVal.indexOf('code=') !== -1) {
                bodyComplete.callbackUrl = rawVal;
              } else {
                bodyComplete.code = rawVal;
              }
              try {
                await api('/model/oauth/complete', { method: 'POST', body: JSON.stringify(bodyComplete) });
                wrappedClose();
                toast(t('OAuth 接入成功', 'OAuth connected'), 'success');
                await loadModels();
                render();
              } catch (err2) {
                var msg2 = (err2 && err2.message) || t('OAuth 完成失败', 'OAuth completion failed');
                setModalError(msg2);
                toast(msg2, 'danger');
              }
            };
          }

          onMsg = async function (msgEv) {
            if (msgEv && msgEv.data && msgEv.data.type === 'rokbot-model-oauth-callback' && msgEv.data.ok) {
              wrappedClose();
              toast(t('OAuth 自动回调成功', 'OAuth connected via callback'), 'success');
              await loadModels();
              render();
            }
          };
          window.addEventListener('message', onMsg);

          var intervalMs = Math.max(2000, Number(res.intervalSec || 2) * 1000);
          pollTimer = setInterval(async function () {
            try {
              var st = await api('/model/oauth/sessions/' + encodeURIComponent(res.sessionId));
              if (st.status === 'completed') {
                wrappedClose();
                toast(t('OAuth 授权已完成', 'OAuth connected'), 'success');
                await loadModels();
                render();
              } else if (st.status === 'failed' || st.status === 'expired') {
                stopMonitors();
                var errTxt = st.error || st.status;
                var stEl = document.getElementById('oaPollStatus');
                if (stEl) stEl.textContent = errTxt;
                setModalError(errTxt);
              }
            } catch (pollErr) {
              // ignore transient poll errors
            }
          }, intervalMs);
        } catch (err) {
          var msg = (err && err.message) || t('OAuth 启动失败', 'OAuth start failed');
          var pbox = document.getElementById('oauthPendingBox');
          if (!isCustom && /clientId is required/i.test(msg)) {
            setModalError('');
            advExpanded = true;
            var formEl = document.getElementById('oauthStartForm');
            if (formEl) {
              formEl.classList.remove('hidden');
              enhanceCustomSelects(formEl);
            }
            if (advBtn) advBtn.textContent = t('▾ 收起高级设置', '▾ Hide Advanced');
            if (pbox) {
              pbox.classList.remove('hidden');
              pbox.innerHTML =
                '<div class="oauth-hint-bar"><span>ℹ</span><span>' +
                esc(
                  tpl.oauthProviderId === 'google-gemini'
                    ? t(
                        '请填写 Google Cloud 桌面端 OAuth Client ID 与 Client Secret（或在 Host 环境变量设置 GEMINI_OAUTH_CLIENT_ID / GEMINI_OAUTH_CLIENT_SECRET），授权回调 URI 请配置为 http://localhost:8085/oauth2callback',
                        'Enter your Google Desktop OAuth Client ID & Client Secret (or set GEMINI_OAUTH_CLIENT_ID / GEMINI_OAUTH_CLIENT_SECRET on Host). Authorized redirect URI: http://localhost:8085/oauth2callback'
                      )
                    : t('请填写 OAuth Client ID 后点击重试。', 'Enter your OAuth Client ID below and retry.')
                ) +
                '</span></div>';
            }
            var cidFocus = document.getElementById('oaClientId');
            if (cidFocus) cidFocus.focus();
            return;
          }
          setModalError(msg);
          if (pbox) {
            pbox.innerHTML = '<div style="padding:8px 0;font-size:12.5px;color:var(--text-secondary)">' + esc(t('可展开下方高级设置检查参数后重试。', 'Open Advanced settings below to adjust parameters and retry.')) + '</div>';
          }
          toast(msg, 'danger');
        }
      };

      document.getElementById('oauthStartForm').onsubmit = function (e) {
        e.preventDefault();
        void startOAuthFlow();
      };

      if (!isCustom) {
        void startOAuthFlow();
      }
    });
  }

  function openQuickConnectModal(preset) {
    var modelOpts = (preset.models || []).map(function (m) {
      return '<option value="' + esc(m) + '">' + esc(m) + '</option>';
    }).join('');
    var providers = (state.modelResp && state.modelResp.config && state.modelResp.config.providers) || [];
    var existingProv = providers.find(function (p) { return p.id === ('prov-' + preset.id); });
    var keyPlaceholder = preset.requiresKey
      ? (existingProv && existingProv.hasApiKey ? t('已配置（留空保持不变）', 'Configured (leave blank to keep)') : 'sk-... / API Key')
      : t('本地模型无需 API Key（可留空）', 'Optional for local servers');
    var keyRequired = preset.requiresKey && !(existingProv && existingProv.hasApiKey);

    var body =
      '<div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:12px">' +
      esc(t(preset.descriptionZh || preset.description || '', preset.description || '')) +
      '<div class="mono" style="font-size:11.5px;margin-top:4px">' + esc(preset.baseUrl) + '</div>' +
      '</div>' +
      '<form id="quickConnectForm">' +
      '<div class="field-group"><label class="field-label">' + t('选择模型 (Model)', 'Select Model') + '</label><select class="select mono" id="qcModel">' + modelOpts + '</select></div>' +
      '<div class="field-group"><label class="field-label">API Key</label><input class="input" id="qcApiKey" type="password" placeholder="' + esc(keyPlaceholder) + '"' + (keyRequired ? ' required' : '') + ' /></div>' +
      '<div class="field-group"><label class="row" style="gap:10px;font-size:13px">' + switchHtml('qcSetAsDefault', false) + '<span>' + t('设为当前默认主模型 (不勾选则保留现有默认路由)', 'Set as default primary model (preserves existing defaultRoute if off)') + '</span></label></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:16px"><button type="submit" class="btn">' + t('立即接入', 'Connect Now') + '</button></div>' +
      '</form>';

    openModal(t('一键接入: ', 'Quick Connect: ') + preset.name, body, function (close) {
      document.getElementById('quickConnectForm').onsubmit = async function (e) {
        e.preventDefault();
        var model = document.getElementById('qcModel').value;
        var apiKey = document.getElementById('qcApiKey').value.trim();
        var setAsDefault = Boolean(document.getElementById('qcSetAsDefault') && document.getElementById('qcSetAsDefault').checked);
        try {
          var res = await api('/models/quick-connect', {
            method: 'POST',
            body: JSON.stringify({
              presetId: preset.id,
              model: model,
              apiKey: apiKey || undefined,
              setAsDefault: setAsDefault
            })
          });
          state.modelResp = {
            ok: true,
            config: res.config,
            configured: res.configured,
            reload: res.reload
          };
          close();
          toast(t('模型接入成功: ', 'Connected: ') + preset.name + ' (' + model + ')', 'success');
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    });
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

  function openProfileModal(existing, defaultProviderId) {
    var providers = state.modelResp.config.providers || [];
    var chosenProvId = (existing && existing.providerId) || defaultProviderId || (providers[0] && providers[0].id) || '';
    var curCtx = (existing && existing.contextWindowTokens) || 128000;
    var curSum = (existing && existing.summaryThresholdTokens) || Math.round(curCtx * 0.75);
    var ctxChips = [64, 128, 200, 1000].map(function (k) {
      return '<button type="button" class="pill-btn" data-ctx-k="' + k + '">' + (k >= 1000 ? '1M' : k + 'K') + '</button>';
    }).join('');
    var body =
      '<form id="profileModalForm">' +
      '<div class="field-group"><label class="field-label">' + t('所属模型服务', 'Provider') + '</label><select class="select" id="prfProvider">' +
      providers.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === chosenProvId ? ' selected' : '') + '>' + esc(p.name) + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field-group"><label class="field-label">' + t('档案显示名称', 'Profile Name') + '</label><input class="input" id="prfName" value="' + esc(existing ? existing.name : '') + '" placeholder="GPT-4o / Claude Sonnet" required /></div>' +
      '<div class="field-group"><label class="field-label">Model ID</label><input class="input mono" id="prfModel" value="' + esc(existing ? existing.model : '') + '" placeholder="gpt-4o" required /></div>' +
      '<div class="field-group"><div class="row" style="justify-content:space-between;margin-bottom:6px"><label class="field-label" style="margin:0">' + t('上下文窗口 (Tokens)', 'Context Window') + '</label><div class="row" style="gap:4px">' + ctxChips + '</div></div>' +
      '<div class="row"><input class="input mono" id="prfCtx" type="number" min="4096" step="1024" style="flex:1" value="' + esc(String(curCtx)) + '" /><input class="input mono" id="prfSum" type="number" min="2048" step="1024" style="flex:1" value="' + esc(String(curSum)) + '" title="' + t('自动摘要阈值', 'Summary threshold') + '" /></div></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:16px"><button type="submit" class="btn">' + (existing ? t('保存修改', 'Save Changes') : t('添加档案', 'Add Profile')) + '</button></div>' +
      '</form>';
    openModal(existing ? t('编辑模型档案', 'Edit Model Profile') : t('添加模型档案', 'Add Model Profile'), body, function (close) {
      var chipBtns = document.querySelectorAll('[data-ctx-k]');
      for (var ci = 0; ci < chipBtns.length; ci++) {
        chipBtns[ci].onclick = function () {
          var k = Number(this.getAttribute('data-ctx-k') || 128);
          var tokens = k * 1000;
          document.getElementById('prfCtx').value = String(tokens);
          document.getElementById('prfSum').value = String(Math.round(tokens * 0.75));
        };
      }
      document.getElementById('profileModalForm').onsubmit = async function (e) {
        e.preventDefault();
        var cfg = JSON.parse(JSON.stringify(state.modelResp.config));
        var ctxVal = Number(document.getElementById('prfCtx').value) || 128000;
        var sumVal = Number(document.getElementById('prfSum').value) || Math.round(ctxVal * 0.75);
        var nextItem = {
          id: existing ? existing.id : ('prof-' + Date.now().toString(36)),
          name: document.getElementById('prfName').value.trim(),
          providerId: document.getElementById('prfProvider').value,
          model: document.getElementById('prfModel').value.trim(),
          efforts: (existing && existing.efforts) || ['low', 'medium', 'high'],
          contextWindowTokens: ctxVal,
          summaryThresholdTokens: sumVal
        };
        if (existing) {
          cfg.profiles = cfg.profiles.map(function (p) { return p.id === existing.id ? nextItem : p; });
        } else {
          cfg.profiles.push(nextItem);
        }
        try {
          state.modelResp = await api('/model', { method: 'PUT', body: JSON.stringify(cfg) });
          close();
          toast(existing ? t('模型档案已保存', 'Profile updated') : t('模型档案已添加', 'Profile added'), 'success');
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
    var goPluginsBtn = document.getElementById('connGoPluginsBtn');
    if (goPluginsBtn) goPluginsBtn.onclick = function () {
      state.page = 'plugins';
      try { localStorage.setItem(NAV_KEY, 'plugins'); } catch (e) {}
      render();
      loadPageData('plugins');
    };
  }

  function bindPluginsEvents() {
    var goConnBtn = document.getElementById('pluginsGoConnectorsBtn');
    if (goConnBtn) goConnBtn.onclick = function () {
      state.page = 'connectors';
      try { localStorage.setItem(NAV_KEY, 'connectors'); } catch (e) {}
      render();
      loadPageData('connectors');
    };

    var searchEl = document.getElementById('pluginSearchInput');
    if (searchEl) searchEl.oninput = function () {
      state.pluginSearch = this.value;
      render();
      var nextInput = document.getElementById('pluginSearchInput');
      if (nextInput) { nextInput.focus(); nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length); }
    };

    var catBtns = document.querySelectorAll('[data-plugin-cat]');
    for (var i = 0; i < catBtns.length; i++) {
      catBtns[i].onclick = function () {
        state.pluginCategory = this.getAttribute('data-plugin-cat');
        render();
      };
    }

    var instBtns = document.querySelectorAll('[data-plugin-install]');
    for (var j = 0; j < instBtns.length; j++) {
      instBtns[j].onclick = async function () {
        var pid = this.getAttribute('data-plugin-install');
        try {
          await api('/plugins/install', { method: 'POST', body: JSON.stringify({ pluginId: pid }) });
          toast(t('插件已安装: ', 'Installed plugin: ') + pid, 'success');
          await loadPlugins();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var togEls = document.querySelectorAll('[data-plugin-toggle]');
    for (var k = 0; k < togEls.length; k++) {
      togEls[k].onchange = async function () {
        var pid = this.getAttribute('data-plugin-toggle');
        try {
          await api('/plugins/toggle', { method: 'POST', body: JSON.stringify({ pluginId: pid, enabled: this.checked }) });
          toast(this.checked ? t('插件已启用', 'Plugin enabled') : t('插件已停用', 'Plugin disabled'), 'success');
          await loadPlugins();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var uninstBtns = document.querySelectorAll('[data-plugin-uninstall]');
    for (var u = 0; u < uninstBtns.length; u++) {
      uninstBtns[u].onclick = async function () {
        var pid = this.getAttribute('data-plugin-uninstall');
        try {
          await api('/plugins/uninstall', { method: 'POST', body: JSON.stringify({ pluginId: pid }) });
          toast(t('插件已卸载', 'Plugin uninstalled'), 'success');
          await loadPlugins();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    }

    var customBtn = document.getElementById('installCustomPluginBtn');
    if (customBtn) customBtn.onclick = function () { openCustomPluginModal(); };
  }

  function openCustomPluginModal() {
    var starter = JSON.stringify({
      id: 'custom-hello-slot',
      name: { zh: '自定义欢迎扩展', en: 'Custom Greeting Plugin' },
      description: { zh: '在聊天顶部展示自定义状态横幅', en: 'Adds a custom banner slot in chat' },
      version: '1.0.0',
      category: 'ui',
      ui: {
        slots: [
          {
            id: 'greeting-badge',
            slot: 'chat.banner',
            title: { zh: '自定义扩展就绪', en: 'Custom Extension Ready' },
            kind: 'badge'
          }
        ]
      }
    }, null, 2);
    var body =
      '<form id="customPluginForm">' +
      '<div class="field-group"><label class="field-label">' + t('选择或粘贴插件 Manifest JSON', 'Upload or paste Plugin Manifest JSON') + '</label>' +
      '<input type="file" id="cpFilePick" accept=".json,application/json" style="margin-bottom:8px" />' +
      '<textarea class="textarea mono" id="cpJsonText" style="min-height:220px">' + esc(starter) + '</textarea></div>' +
      '<div class="row" style="justify-content:flex-end;margin-top:12px"><button type="submit" class="btn">' + t('安装自定义插件', 'Install Custom Plugin') + '</button></div>' +
      '</form>';
    openModal(t('安装自定义插件 JSON', 'Install Custom Plugin JSON'), body, function (close) {
      document.getElementById('cpFilePick').onchange = function () {
        var f = this.files && this.files[0];
        if (!f) return;
        var reader = new FileReader();
        reader.onload = function () { document.getElementById('cpJsonText').value = String(reader.result || ''); };
        reader.readAsText(f);
      };
      document.getElementById('customPluginForm').onsubmit = async function (e) {
        e.preventDefault();
        try {
          var parsed = JSON.parse(document.getElementById('cpJsonText').value);
          await api('/plugins/custom', { method: 'POST', body: JSON.stringify({ manifest: parsed }) });
          close();
          toast(t('自定义插件已安装', 'Custom plugin installed'), 'success');
          await loadPlugins();
          render();
        } catch (err) { toast(err.message, 'danger'); }
      };
    });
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

  function bindBotsEvents() {
    var refBtn = document.getElementById('refreshBotsBtn');
    if (refBtn) refBtn.onclick = function () { loadPageData('bots'); };

    var selBtns = document.querySelectorAll('[data-select-bot]');
    for (var i = 0; i < selBtns.length; i++) {
      selBtns[i].onclick = function () {
        state.selectedBotId = this.getAttribute('data-select-bot');
        render();
      };
    }

    var saveBtn = document.getElementById('saveBotPermsBtn');
    if (saveBtn) saveBtn.onclick = async function () {
      var botId = this.getAttribute('data-save-bot-perms');
      var defaultLevel = document.getElementById('botDefaultPermLevel').value;
      var connectors = {};
      var connEls = document.querySelectorAll('[data-bot-conn-perm]');
      for (var c = 0; c < connEls.length; c++) {
        var cid = connEls[c].getAttribute('data-bot-conn-perm');
        if (connEls[c].value) connectors[cid] = connEls[c].value;
      }
      var tools = {};
      var toolEls = document.querySelectorAll('[data-bot-tool-perm]');
      for (var k = 0; k < toolEls.length; k++) {
        var tid = toolEls[k].getAttribute('data-bot-tool-perm');
        if (toolEls[k].value) tools[tid] = toolEls[k].value;
      }
      try {
        var updated = await api('/agents/' + encodeURIComponent(botId) + '/tool-permissions', {
          method: 'PUT',
          body: JSON.stringify({ defaultLevel: defaultLevel, connectors: connectors, tools: tools })
        });
        state.botPermissionsById[botId] = updated;
        toast(t('Bot 工具权限已保存', 'Bot tool permissions saved'), 'success');
        render();
      } catch (e) { toast(e.message, 'danger'); }
    };

    var botWhForm = document.getElementById('newBotWebhookForm');
    if (botWhForm) botWhForm.onsubmit = async function (e) {
      e.preventDefault();
      var agentId = this.getAttribute('data-bot-webhook-agent');
      try {
        var r = await api('/webhooks', {
          method: 'POST',
          body: JSON.stringify({
            agentId: agentId,
            name: document.getElementById('botWhName').value.trim(),
            targetUrl: document.getElementById('botWhUrl').value.trim()
          })
        });
        openModal(t('Bot Webhook 已创建', 'Bot Webhook Created'), '<p style="font-size:13px">' + t('请妥善保存签名 Secret：', 'Save your signing secret:') + '</p><div class="otp-display" style="font-size:14px;letter-spacing:0.04em;width:100%;word-break:break-all">' + esc(r.secret) + '</div>');
        await loadBots();
        render();
      } catch (err) { toast(err.message, 'danger'); }
    };

    var togWh = document.querySelectorAll('[data-toggle-wh]');
    for (var tw = 0; tw < togWh.length; tw++) {
      togWh[tw].onchange = async function () {
        var wid = this.getAttribute('data-toggle-wh');
        try {
          await api('/webhooks/' + encodeURIComponent(wid), { method: 'PATCH', body: JSON.stringify({ enabled: this.checked }) });
          toast(this.checked ? t('Webhook 已启用', 'Webhook enabled') : t('Webhook 已停用', 'Webhook disabled'), 'success');
        } catch (e) { toast(e.message, 'danger'); }
      };
    }

    var delWh = document.querySelectorAll('[data-del-wh]');
    for (var dw = 0; dw < delWh.length; dw++) {
      delWh[dw].onclick = async function () {
        var wid = this.getAttribute('data-del-wh');
        try {
          await api('/webhooks/' + encodeURIComponent(wid), { method: 'DELETE' });
          toast(t('Webhook 已删除', 'Webhook deleted'), 'success');
          await loadBots();
          render();
        } catch (e) { toast(e.message, 'danger'); }
      };
    }

    var testWh = document.querySelectorAll('[data-test-wh]');
    for (var ti = 0; ti < testWh.length; ti++) {
      testWh[ti].onclick = async function () {
        var wid = this.getAttribute('data-test-wh');
        try {
          var r = await api('/webhooks/' + encodeURIComponent(wid) + '/test', { method: 'POST', body: '{}' });
          toast(t('Webhook 测试投递: ', 'Webhook test: ') + (r.ok ? 'OK' : (r.error || 'Done')), r.ok !== false ? 'success' : 'danger');
        } catch (e) { toast(e.message, 'danger'); }
      };
    }

    var logWh = document.querySelectorAll('[data-logs-wh]');
    for (var li = 0; li < logWh.length; li++) {
      logWh[li].onclick = async function () {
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
    if (goUsers) goUsers.onclick = function () {
      state.page = 'users';
      try { localStorage.setItem(NAV_KEY, 'users'); } catch (e) {}
      render();
      loadPageData('users');
    };

    var revDevs = document.querySelectorAll('[data-revoke-dev]');
    for (var j = 0; j < revDevs.length; j++) {
      revDevs[j].onclick = async function () {
        await api('/devices/' + encodeURIComponent(this.getAttribute('data-revoke-dev')) + '/revoke', { method: 'POST' });
        toast(t('会话已撤销', 'Session revoked'), 'success');
        await loadDevices();
        render();
      };
    }

    var compToggles = document.querySelectorAll('[data-toggle-comp-cua]');
    for (var ct = 0; ct < compToggles.length; ct++) {
      compToggles[ct].onchange = async function () {
        var cid = this.getAttribute('data-toggle-comp-cua');
        try {
          await api('/computers/' + encodeURIComponent(cid), { method: 'PATCH', body: JSON.stringify({ cuaEnabled: this.checked }) });
          toast(this.checked ? t('节点 CUA 已开启', 'Node CUA enabled') : t('节点 CUA 已暂停', 'Node CUA disabled'), 'success');
          await loadDevices();
          render();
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
          '<div class="row" style="justify-content:flex-end;margin-top:14px"><button type="submit" class="btn">' + t('保存', 'Save') + '</button></div>' +
          '</form>';
        openModal(t('重命名桌面节点', 'Rename Desktop Node'), body, function (close) {
          document.getElementById('renameCompForm').onsubmit = async function (ev) {
            ev.preventDefault();
            try {
              await api('/computers/' + encodeURIComponent(cid), { method: 'PATCH', body: JSON.stringify({ label: document.getElementById('rcLabel').value.trim() }) });
              close();
              toast(t('节点已重命名', 'Machine renamed'), 'success');
              await loadDevices();
              render();
            } catch (e) { toast(e.message, 'danger'); }
          };
        });
      };
    }

    var delComps = document.querySelectorAll('[data-del-comp]');
    for (var dc = 0; dc < delComps.length; dc++) {
      delComps[dc].onclick = async function () {
        var cid = this.getAttribute('data-del-comp');
        try {
          await api('/computers/' + encodeURIComponent(cid), { method: 'DELETE' });
          toast(t('桌面节点已移除', 'Desktop node removed'), 'success');
          await loadDevices();
          render();
        } catch (e) { toast(e.message, 'danger'); }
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

    var resetBtns = document.querySelectorAll('[data-reset-pw]');
    for (var rp = 0; rp < resetBtns.length; rp++) {
      resetBtns[rp].onclick = function () {
        var uid = this.getAttribute('data-reset-pw');
        var u = state.users.find(function (x) { return x.id === uid; });
        if (!u) return;
        var body =
          '<form id="resetPwForm">' +
          '<div class="field-group"><label class="field-label">' + t('新密码 (4..128 字符)', 'New Password (4..128 chars)') + '</label><input class="input" id="rpNewPw" type="password" minlength="4" maxlength="128" required /></div>' +
          '<div class="field-group"><label class="row" style="gap:8px;font-size:13px">' + switchHtml('rpRevokeDevices', false) + '<span>' + t('同时撤销该用户所有活跃设备会话', 'Also revoke all active device sessions') + '</span></label></div>' +
          '<div class="row" style="justify-content:flex-end;margin-top:14px"><button type="submit" class="btn">' + t('确认重置密码', 'Reset Password') + '</button></div>' +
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
    var boxModeSel = document.getElementById('boxModeSelect');
    if (boxModeSel) boxModeSel.onchange = function () {
      var m = this.value;
      var hf = document.getElementById('boxHostFields');
      var rf = document.getElementById('boxRemoteFields');
      if (hf) hf.style.display = m === 'host' ? '' : 'none';
      if (rf) rf.style.display = m === 'remote' ? '' : 'none';
    };

    var saveBoxBtn = document.getElementById('saveBoxConfigBtn');
    if (saveBoxBtn) saveBoxBtn.onclick = async function () {
      var modeEl = document.getElementById('boxModeSelect');
      var rootsRaw = (document.getElementById('boxHostRoots') && document.getElementById('boxHostRoots').value) || '';
      var tokenVal = (document.getElementById('boxRemoteToken') && document.getElementById('boxRemoteToken').value) || '';
      var payload = {
        mode: modeEl ? modeEl.value : 'remote',
        hostWorkspaceDir: (document.getElementById('boxHostWorkspace') && document.getElementById('boxHostWorkspace').value.trim()) || '',
        hostAllowedRoots: rootsRaw.split(':').map(function (s) { return s.trim(); }).filter(Boolean),
        hostFullFs: Boolean(document.getElementById('boxHostFullFs') && document.getElementById('boxHostFullFs').checked),
        hostGuiEnabled: Boolean(document.getElementById('boxHostGuiEnabled') && document.getElementById('boxHostGuiEnabled').checked),
        hostVncUrl: (document.getElementById('boxHostVncUrl') && document.getElementById('boxHostVncUrl').value.trim()) || '',
        remoteExecUrl: (document.getElementById('boxRemoteExecUrl') && document.getElementById('boxRemoteExecUrl').value.trim()) || '',
        remoteWindowUrl: (document.getElementById('boxRemoteWindowUrl') && document.getElementById('boxRemoteWindowUrl').value.trim()) || '',
        remoteVncUrl: (document.getElementById('boxRemoteVncUrl') && document.getElementById('boxRemoteVncUrl').value.trim()) || '',
        remoteDesktopVncUrl: (document.getElementById('boxRemoteDesktopVncUrl') && document.getElementById('boxRemoteDesktopVncUrl').value.trim()) || ''
      };
      if (tokenVal.trim()) payload.remoteToken = tokenVal.trim();
      try {
        state.boxConfig = await api('/box/config', { method: 'PUT', body: JSON.stringify(payload) });
        state.boxDoctor = null;
        toast(t('Box 运行模式已保存并生效', 'Box runtime mode saved'), 'success');
        await loadDiagnostics();
        render();
      } catch (e) { toast(e.message, 'danger'); }
    };

    var docBoxBtn = document.getElementById('runBoxDoctorBtn');
    if (docBoxBtn) docBoxBtn.onclick = async function () {
      try {
        var r = await api('/box/doctor', { method: 'POST', body: JSON.stringify({ agentId: 'main' }) });
        state.boxDoctor = r.doctor || r;
        toast(r.doctor && r.doctor.ok ? t('Box 自检通过', 'Box doctor passed') : t('Box 自检发现问题', 'Box doctor reported an issue'), r.doctor && r.doctor.ok ? 'success' : 'danger');
        render();
      } catch (e) { toast(e.message, 'danger'); }
    };

    var hotReloadBtn = document.getElementById('diagHotReloadBtn');
    if (hotReloadBtn) hotReloadBtn.onclick = async function () {
      try {
        var res = await api('/reload', { method: 'POST', body: JSON.stringify({ scope: 'all' }) });
        toast(t('已热重载配置 (PID ', 'Hot-reloaded config (PID ') + (res.pid || '-') + ')', 'success');
        await loadDiagnostics();
        render();
      } catch (e) { toast(e.message, 'danger'); }
    };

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
        render();
      } catch (e) { toast(e.message, 'danger'); }
    };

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
        var res = await api('/backup/import', { method: 'POST', body: JSON.stringify(parsed) });
        var r = (res && res.restored) || {};
        toast(
          t('配置已恢复: ', 'Restored: ') +
          'bots=' + (r.agents || 0) + ', models=' + (r.modelRouting || 0) + ', rules=' + (r.autoApproveRules || 0) + ', webhooks=' + (r.webhooks || 0),
          'success'
        );
        await loadDiagnostics();
        render();
      } catch (e) { toast(e.message, 'danger'); }
    };

    var tabRemote = document.getElementById('legacyMigTabRemote');
    if (tabRemote) tabRemote.onclick = function () { state.legacyMigrateTab = 'remote'; render(); };
    var tabArchive = document.getElementById('legacyMigTabArchive');
    if (tabArchive) tabArchive.onclick = function () { state.legacyMigrateTab = 'archive'; render(); };

    var lmRemotePreviewBtn = document.getElementById('lmRemotePreviewBtn');
    if (lmRemotePreviewBtn) lmRemotePreviewBtn.onclick = async function () {
      var baseUrl = (document.getElementById('lmRemoteUrl') || {}).value || '';
      var username = (document.getElementById('lmRemoteUser') || {}).value || '';
      var password = (document.getElementById('lmRemotePass') || {}).value || '';
      if (!baseUrl.trim() || !password) return toast(t('请填写旧版 Host 地址与管理员密码', 'Enter legacy Host URL and admin password'), 'danger');
      state.legacyMigrateBusy = true;
      state.legacyMigrateResult = null;
      render();
      try {
        var r = await api('/migrate/legacy/remote/preview', {
          method: 'POST',
          body: JSON.stringify({
            baseUrl: baseUrl.trim(),
            username: username.trim() || undefined,
            password: password,
            includeCredentials: Boolean((document.getElementById('lmIncludeCreds') || {}).checked !== false),
            includeTranscripts: Boolean((document.getElementById('lmIncludeTranscripts') || {}).checked !== false),
            includeAttachments: Boolean((document.getElementById('lmIncludeAttachments') || {}).checked !== false)
          })
        });
        state.legacyMigratePreview = r.preview;
        state.legacyMigrateOverrides = {};
        toast(t('已连接旧版 Host 并生成迁移预览', 'Preview ready'), 'success');
      } catch (e) {
        toast(e.message, 'danger');
      } finally {
        state.legacyMigrateBusy = false;
        render();
      }
    };

    var lmRemoteDirectBtn = document.getElementById('lmRemoteDirectBtn');
    if (lmRemoteDirectBtn) lmRemoteDirectBtn.onclick = async function () {
      var baseUrl = (document.getElementById('lmRemoteUrl') || {}).value || '';
      var username = (document.getElementById('lmRemoteUser') || {}).value || '';
      var password = (document.getElementById('lmRemotePass') || {}).value || '';
      if (!baseUrl.trim() || !password) return toast(t('请填写旧版 Host 地址与管理员密码', 'Enter legacy Host URL and admin password'), 'danger');
      state.legacyMigrateBusy = true;
      render();
      try {
        var r = await api('/migrate/legacy/remote/execute', {
          method: 'POST',
          body: JSON.stringify({
            baseUrl: baseUrl.trim(),
            username: username.trim() || undefined,
            password: password,
            includeCredentials: true,
            includeTranscripts: true,
            includeAttachments: true,
            pauseImportedAutomations: true,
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
        render();
      }
    };

    var lmArchivePreviewBtn = document.getElementById('lmArchivePreviewBtn');
    if (lmArchivePreviewBtn) lmArchivePreviewBtn.onclick = async function () {
      var fileInp = document.getElementById('lmArchiveFile');
      var file = fileInp && fileInp.files && fileInp.files[0];
      var localPath = ((document.getElementById('lmLocalPath') || {}).value || '').trim();
      if (!file && !localPath) return toast(t('请选择备份文件或填写服务端路径', 'Select an archive file or enter a local path'), 'danger');
      var incT = (document.getElementById('lmArchTranscripts') || {}).checked !== false;
      var incA = (document.getElementById('lmArchAttachments') || {}).checked !== false;
      state.legacyMigrateBusy = true;
      state.legacyMigrateResult = null;
      render();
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
        render();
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
    if (lmConfirmBtn) lmConfirmBtn.onclick = async function () {
      var pv = state.legacyMigratePreview;
      if (!pv || !pv.previewId) return;
      var secBoxes = document.querySelectorAll('[data-lm-section]');
      var selectedSections = [];
      for (var bi = 0; bi < secBoxes.length; bi++) {
        if (secBoxes[bi].checked) selectedSections.push(secBoxes[bi].getAttribute('data-lm-section'));
      }
      var csEl = document.getElementById('lmConflictStrategy');
      var conflictStrategy = csEl ? csEl.value : 'merge';
      var endpoint = (pv.sourceKind === 'remote-full' || pv.sourceKind === 'remote-compat')
        ? '/migrate/legacy/remote/execute'
        : '/migrate/legacy/archive/execute';
      state.legacyMigrateBusy = true;
      render();
      try {
        var r = await api(endpoint, {
          method: 'POST',
          body: JSON.stringify({
            previewId: pv.previewId,
            selectedSections: selectedSections,
            conflictStrategy: conflictStrategy,
            apiKeyOverrides: state.legacyMigrateOverrides || {},
            pauseImportedAutomations: true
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
        render();
      }
    };
  }

  applyTheme();
  applyDocLocale(state.lang);
  loadAdminLocalePack(state.lang).then(function () { if (state.lang !== 'zh-CN' && state.lang !== 'en') render(); });
  boot();
})();
`;
