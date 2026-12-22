import type { PluginManifest } from './types.js';

export interface PromptTemplateItem {
  id: string;
  label: { zh: string; en: string };
  text: string;
}

export const PROMPT_STUDIO_TEMPLATES: PromptTemplateItem[] = [
  {
    id: 'code-review',
    label: { zh: '代码审查', en: 'Code Review' },
    text: 'Please review the recent changes for correctness, edge cases, security risks, and test coverage.',
  },
  {
    id: 'bug-triage',
    label: { zh: '问题排查', en: 'Bug Triage' },
    text: 'Help me diagnose the root cause of this issue, list reproduction steps, and propose a minimal fix.',
  },
  {
    id: 'summarize',
    label: { zh: '进度总结', en: 'Summarize Status' },
    text: 'Summarize our conversation so far into key decisions, completed items, and prioritized next steps.',
  },
  {
    id: 'arch-plan',
    label: { zh: '架构规划', en: 'Architecture Plan' },
    text: 'Design an implementation plan with clear milestones, module boundaries, and verification checks.',
  },
];

export const AURORA_PRESETS: Record<string, { accentHex: string; paperHex: string; label: { zh: string; en: string } }> = {
  'aurora-cyan': {
    accentHex: '#0EA5E9',
    paperHex: '#F4F9FF',
    label: { zh: '极光冰蓝', en: 'Aurora Cyan' },
  },
  'sunset-coral': {
    accentHex: '#F97316',
    paperHex: '#FFF8F3',
    label: { zh: '日落珊瑚', en: 'Sunset Coral' },
  },
  'emerald-mint': {
    accentHex: '#10B981',
    paperHex: '#F2FBF7',
    label: { zh: '翡翠薄荷', en: 'Emerald Mint' },
  },
  'violet-nebula': {
    accentHex: '#8B5CF6',
    paperHex: '#F8F5FF',
    label: { zh: '紫罗兰星云', en: 'Violet Nebula' },
  },
};

export const BUILTIN_PLUGIN_CATALOG: PluginManifest[] = [
  {
    id: 'ui-aurora-theme',
    name: { zh: '极光主题引擎', en: 'Aurora UI Theme' },
    description: {
      zh: '实时修改全局强调色、纸张背景色与设置面板极光状态徽章，支持多预设与自定义色值。',
      en: 'Live UI theme token overrides (--rok-blue-accent, --rok-bg-paper, accentHex) with settings panel badge & presets.',
    },
    version: '1.2.0',
    author: 'RokBot Official',
    category: 'ui',
    icon: 'palette',
    permissions: ['ui:theme', 'ui:slots'],
    configSchema: [
      {
        key: 'accentPreset',
        label: { zh: '主题预设', en: 'Theme Preset' },
        type: 'select',
        options: ['aurora-cyan', 'sunset-coral', 'emerald-mint', 'violet-nebula'],
        defaultValue: 'aurora-cyan',
      },
      {
        key: 'accentHex',
        label: { zh: '自定义强调色', en: 'Accent Hex' },
        type: 'string',
        defaultValue: '#0EA5E9',
      },
      {
        key: 'showBannerBadge',
        label: { zh: '显示聊天横幅徽章', en: 'Show Chat Banner Badge' },
        type: 'boolean',
        defaultValue: true,
      },
    ],
    ui: {
      themeTokens: {
        '--rok-blue-accent': '#0EA5E9',
        '--rok-bg-paper': '#F4F9FF',
        accentHex: '#0EA5E9',
      },
      slots: [
        {
          id: 'aurora-chat-banner',
          slot: 'settings.panel',
          title: { zh: '极光主题已开启', en: 'Aurora Theme Active' },
          kind: 'badge',
          icon: 'sparkles',
          badgeText: { zh: '极光冰蓝', en: 'Aurora Cyan' },
          actionId: 'cycle-preset',
        },
      ],
      panelHtml: `<section style="padding:20px;font-family:system-ui,sans-serif">
  <h2 style="margin:0 0 8px">Aurora UI Theme</h2>
  <p style="margin:0 0 16px;opacity:.78">Live CSS design-token overrides for Web, Desktop, iOS & Android surfaces.</p>
  <div style="display:flex;gap:12px;flex-wrap:wrap">
    <div style="padding:12px 16px;border-radius:12px;background:#0EA5E9;color:#fff;font-weight:600">Aurora Cyan #0EA5E9</div>
    <div style="padding:12px 16px;border-radius:12px;background:#F97316;color:#fff;font-weight:600">Sunset Coral #F97316</div>
    <div style="padding:12px 16px;border-radius:12px;background:#10B981;color:#fff;font-weight:600">Emerald Mint #10B981</div>
    <div style="padding:12px 16px;border-radius:12px;background:#8B5CF6;color:#fff;font-weight:600">Violet Nebula #8B5CF6</div>
  </div>
</section>`,
    },
  },
  {
    id: 'prompt-studio',
    name: { zh: '提示词工坊', en: 'Prompt Studio' },
    description: {
      zh: '在输入框操作栏添加提示词模板选择器与 /prompt 斜杠命令，一键插入高质量提示词。',
      en: 'Adds a chat composer prompt template picker, /prompt slash command, and instant template insertion.',
    },
    version: '1.1.0',
    author: 'RokBot Official',
    category: 'productivity',
    icon: 'wand',
    permissions: ['ui:slots', 'commands:slash', 'chat:compose'],
    configSchema: [
      {
        key: 'defaultTemplateId',
        label: { zh: '默认模板', en: 'Default Template' },
        type: 'select',
        options: PROMPT_STUDIO_TEMPLATES.map((t) => t.id),
        defaultValue: 'code-review',
      },
    ],
    slashCommands: [
      {
        command: '/prompt',
        title: { zh: '提示词模板', en: 'Prompt Templates' },
        description: { zh: '选择或插入精选提示词模板', en: 'Select and insert a curated prompt template' },
        actionId: 'open-templates',
      },
    ],
    ui: {
      slots: [
        {
          id: 'prompt-studio-composer-btn',
          slot: 'chat.composer.actions',
          title: { zh: '提示词模板', en: 'Prompts' },
          kind: 'button',
          icon: 'wand',
          actionId: 'open-templates',
        },
        {
          id: 'prompt-studio-settings',
          slot: 'settings.panel',
          title: { zh: '精选提示词模板', en: 'Curated Prompt Templates' },
          kind: 'widget',
          widget: {
            type: 'button_row',
            title: { zh: '点击插入模板', en: 'Quick Insert Templates' },
            buttons: PROMPT_STUDIO_TEMPLATES.map((t) => ({
              id: t.id,
              label: t.label,
              actionId: 'apply-template',
              payload: { templateId: t.id },
              style: 'secondary',
              insertText: t.text,
            })),
          },
        },
      ],
    },
  },
  {
    id: 'workspace-metrics',
    name: { zh: '工作区实时指标', en: 'Workspace Metrics' },
    description: {
      zh: '从宿主 SQLite 实时统计 Bot 数量、对话消息量与工具可用数，在设置面板展示工作区与 Bot 指标卡片。',
      en: 'Queries live SQLite stats (agents, messages, tools) and renders stat_grid & progress widgets in Settings Panel.',
    },
    version: '1.0.0',
    author: 'RokBot Official',
    category: 'development',
    icon: 'chart',
    permissions: ['ui:slots', 'db:read'],
    configSchema: [
      {
        key: 'dailyMessageGoal',
        label: { zh: '每日消息目标', en: 'Daily Message Goal' },
        type: 'string',
        defaultValue: '50',
      },
      {
        key: 'showBotBreakdown',
        label: { zh: '显示 Bot 详情统计', en: 'Show Bot Detail Breakdown' },
        type: 'boolean',
        defaultValue: true,
      },
    ],
    ui: {
      slots: [
        {
          id: 'workspace-metrics-home-stats',
          slot: 'settings.panel',
          title: { zh: '工作区概览', en: 'Workspace Overview' },
          kind: 'widget',
          widget: {
            type: 'stat_grid',
            title: { zh: '实时统计', en: 'Live Workspace Metrics' },
            items: [],
          },
        },
        {
          id: 'workspace-metrics-home-progress',
          slot: 'settings.panel',
          title: { zh: '消息活跃度', en: 'Activity Goal' },
          kind: 'widget',
          widget: {
            type: 'progress',
            label: { zh: '对话消息目标', en: 'Conversation Activity' },
            value: 0,
            max: 50,
          },
        },
        {
          id: 'workspace-metrics-bot-stats',
          slot: 'settings.panel',
          title: { zh: 'Bot 运行指标', en: 'Bot Activity Metrics' },
          kind: 'widget',
          widget: {
            type: 'stat_grid',
            title: { zh: '当前 Bot 统计', en: 'Bot Telemetry' },
            items: [],
          },
        },
        {
          id: 'workspace-metrics-bot-progress',
          slot: 'settings.panel',
          title: { zh: '任务完成度', en: 'Task Completion' },
          kind: 'widget',
          widget: {
            type: 'progress',
            label: { zh: '任务进度', en: 'Tasks Completed' },
            value: 0,
            max: 1,
          },
        },
      ],
    },
  },
  {
    id: 'quick-translate',
    name: { zh: '智能快译', en: 'Quick Translate' },
    description: {
      zh: '为 Bot 注册 plugin_translate_text 工具并提供 /tr 斜杠命令与一键翻译动作。',
      en: 'Registers the plugin_translate_text LLM tool, /tr slash command, and inline composer translation.',
    },
    version: '1.0.0',
    author: 'RokBot Official',
    category: 'ai',
    icon: 'languages',
    permissions: ['tools:register', 'commands:slash', 'ui:slots'],
    configSchema: [
      {
        key: 'defaultTargetLang',
        label: { zh: '默认目标语言', en: 'Default Target Language' },
        type: 'select',
        options: ['en', 'zh', 'ja', 'es', 'fr', 'de'],
        defaultValue: 'en',
      },
    ],
    slashCommands: [
      {
        command: '/tr',
        title: { zh: '快速翻译', en: 'Quick Translate' },
        description: { zh: '将输入文本翻译为目标语言', en: 'Translate text into the configured target language' },
        actionId: 'translate',
      },
    ],
    tools: [
      {
        name: 'plugin_translate_text',
        description: 'Translate text between languages (zh, en, ja, es, fr, de) with optional tone.',
        parameters: {
          type: 'object',
          properties: {
            text: { type: 'string', description: 'Text to translate' },
            targetLang: { type: 'string', description: 'Target ISO language code (zh, en, ja, es, fr, de)' },
            sourceLang: { type: 'string', description: 'Optional source language code' },
            tone: { type: 'string', enum: ['neutral', 'formal', 'casual'] },
          },
          required: ['text'],
        },
      },
    ],
    ui: {
      slots: [
        {
          id: 'quick-translate-composer-btn',
          slot: 'chat.composer.actions',
          title: { zh: '快速翻译', en: 'Translate' },
          kind: 'button',
          icon: 'languages',
          actionId: 'open-translate-form',
        },
      ],
    },
  },
  {
    id: 'markdown-exporter',
    name: { zh: 'Markdown 会话导出', en: 'Markdown Exporter' },
    description: {
      zh: '在聊天顶部操作栏添加导出按钮，将当前 Bot 的完整对话记录生成整洁的 Markdown 文档。',
      en: 'Adds a chat header action button that generates a clean Markdown transcript export for the active bot.',
    },
    version: '1.0.0',
    author: 'RokBot Official',
    category: 'productivity',
    icon: 'download',
    permissions: ['ui:slots', 'db:read'],
    configSchema: [
      {
        key: 'includeTimestamps',
        label: { zh: '包含时间戳', en: 'Include Timestamps' },
        type: 'boolean',
        defaultValue: true,
      },
      {
        key: 'includeToolCalls',
        label: { zh: '包含工具调用摘要', en: 'Include Tool Calls' },
        type: 'boolean',
        defaultValue: true,
      },
    ],
    ui: {
      slots: [
        {
          id: 'markdown-exporter-header-btn',
          slot: 'chat.header.actions',
          title: { zh: '导出 Markdown', en: 'Export MD' },
          kind: 'button',
          icon: 'download',
          actionId: 'export-transcript',
        },
      ],
    },
  },
  {
    id: 'webhook-automator',
    name: { zh: 'Webhook 自动触发器', en: 'Webhook Automator' },
    description: {
      zh: '提供输入框快捷触发按钮与 Bot LLM 工具 plugin_fire_webhook，支持 SQLite Webhook 与 SSRF 安全校验。',
      en: 'Adds composer trigger action & plugin_fire_webhook LLM tool dispatching SQLite webhooks with SSRF protection.',
    },
    version: '1.0.0',
    author: 'RokBot Official',
    category: 'automation',
    icon: 'webhook',
    permissions: ['ui:slots', 'tools:register', 'network:outbound', 'db:read'],
    configSchema: [
      {
        key: 'webhookUrl',
        label: { zh: '默认 Webhook URL', en: 'Default Webhook URL' },
        type: 'string',
        defaultValue: '',
      },
      {
        key: 'secretToken',
        label: { zh: 'HMAC 签名密钥', en: 'HMAC Signing Secret' },
        type: 'string',
        defaultValue: '',
      },
      {
        key: 'allowLocalhost',
        label: { zh: '允许本机地址 (调试)', en: 'Allow Localhost (Debug)' },
        type: 'boolean',
        defaultValue: false,
      },
    ],
    tools: [
      {
        name: 'plugin_fire_webhook',
        description:
          'Dispatch an outbound JSON webhook to a SQLite-configured webhook or public HTTP(S) URL with SSRF protection.',
        parameters: {
          type: 'object',
          properties: {
            webhookId: { type: 'string', description: 'Optional webhook ID from SQLite webhooks table' },
            url: { type: 'string', description: 'Optional target URL (overrides plugin config webhookUrl)' },
            event: { type: 'string', description: 'Event type label' },
            payload: { type: 'object', description: 'JSON payload to send' },
          },
        },
      },
    ],
    ui: {
      slots: [
        {
          id: 'webhook-automator-composer-btn',
          slot: 'chat.composer.actions',
          title: { zh: '触发 Webhook', en: 'Webhook' },
          kind: 'button',
          icon: 'webhook',
          actionId: 'open-webhook-form',
        },
      ],
    },
  },
  {
    id: 'agy-remote',
    name: { zh: '反重力远程 (Antigravity Remote)', en: 'Antigravity Remote' },
    description: {
      zh: '通过 RokBot 内网穿透/Host 通道直接转发本机 Antigravity 桌面端界面，完整保留中文汉化、/__lan/ 局域网网关、WebSocket、Mac 防休眠与任务完成通知。',
      en: 'Proxies your local Antigravity Desktop UI directly through RokBot Host / Tailcat tunnel with Chinese i18n, /__lan/ gateway, WebSockets, Mac caffeinate, and task notifications.',
    },
    version: '1.0.0',
    author: 'RokBot Official',
    category: 'development',
    icon: 'monitor',
    permissions: ['ui:slots', 'tools:register', 'commands:slash', 'network:proxy'],
    configSchema: [
      {
        key: 'upstreamUrl',
        label: { zh: 'agy-remote 上游地址 (auto 自动探测)', en: 'Upstream URL (auto)' },
        type: 'string',
        defaultValue: 'auto',
      },
      {
        key: 'defaultLang',
        label: { zh: '默认界面语言', en: 'Default Language' },
        type: 'select',
        options: ['zh', 'en'],
        defaultValue: 'zh',
      },
      {
        key: 'showHomeShortcut',
        label: { zh: '在首页顶部显示快捷入口', en: 'Show Home Shortcut' },
        type: 'boolean',
        defaultValue: true,
      },
      {
        key: 'forwardNotificationsToRokBot',
        label: { zh: '将任务完成通知转发至 RokBot', en: 'Forward Notifications to RokBot' },
        type: 'boolean',
        defaultValue: true,
      },
    ],
    slashCommands: [
      {
        command: '/agy',
        title: { zh: '反重力远程', en: 'Antigravity Remote' },
        description: { zh: '通过 RokBot 通道打开 Antigravity 桌面端', en: 'Open Antigravity Desktop via RokBot tunnel' },
        actionId: 'open-remote',
      },
    ],
    tools: [
      {
        name: 'plugin_agy_remote_status',
        description: 'Inspect local Antigravity Remote (agy-remote) hub status, running tasks, Mac anti-sleep state, and discovered local LAN ports.',
        parameters: { type: 'object', properties: {} },
      },
      {
        name: 'plugin_agy_remote_caffeinate',
        description: 'Toggle or set Mac anti-sleep (caffeinate) via the local agy-remote proxy.',
        parameters: {
          type: 'object',
          properties: {
            enabled: { type: 'boolean', description: 'Optional desired enabled state; omit to toggle.' },
          },
        },
      },
    ],
    ui: {
      slots: [
        {
          id: 'agy-remote-home-btn',
          slot: 'home.banner',
          title: { zh: '反重力远程', en: 'Antigravity Remote' },
          kind: 'button',
          icon: 'monitor',
          actionId: 'open-remote',
        },
        {
          id: 'agy-remote-control-card',
          slot: 'settings.panel',
          title: { zh: '反重力远程控制台', en: 'Antigravity Remote Control' },
          kind: 'widget',
          widget: {
            type: 'button_row',
            title: { zh: '直接经由 RokBot 通道转发本机 Antigravity', en: 'Forward local Antigravity via RokBot Host' },
            buttons: [
              { id: 'open-remote', label: { zh: '打开反重力远程', en: 'Open Remote' }, actionId: 'open-remote', style: 'primary' },
              { id: 'inspect-status', label: { zh: '查看状态与端口', en: 'Status & Ports' }, actionId: 'inspect-status', style: 'secondary' },
              { id: 'toggle-caffeinate', label: { zh: '切换 Mac 防休眠', en: 'Toggle Caffeinate' }, actionId: 'toggle-caffeinate', style: 'secondary' },
              { id: 'test-push', label: { zh: '测试通知', en: 'Test Push' }, actionId: 'test-push', style: 'secondary' },
            ],
          },
        },
      ],
      panelHtml: `<section style="padding:20px;font-family:system-ui,sans-serif"><h2>Antigravity Remote</h2><p>Loading proxied Antigravity interface via <code>/plugins/agy-remote/</code>...</p></section>`,
    },
  },
];

export const BUILTIN_PLUGIN_MAP = new Map<string, PluginManifest>(
  BUILTIN_PLUGIN_CATALOG.map((m) => [m.id, m]),
);
