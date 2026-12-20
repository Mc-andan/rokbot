import { createHmac } from 'node:crypto';
import { assertSafeFetchUrl } from '../connectors/local-mcp.js';
import type { EventBus } from '../events/bus.js';
import type { ToolExecutionResult } from '../kernel/tools.js';
import type { FetchLike } from '../kernel/providers/types.js';
import type { HostDatabase } from '../storage/db.js';
import { badRequest, forbidden, notFound } from '../util/http.js';
import { newToken, uuid } from '../util/ids.js';
import {
  AURORA_PRESETS,
  BUILTIN_PLUGIN_CATALOG,
  BUILTIN_PLUGIN_MAP,
  PROMPT_STUDIO_TEMPLATES,
} from './catalog.js';
import {
  AGY_REMOTE_MOUNT_PREFIX,
  AGY_REMOTE_PLUGIN_ID,
  discoverAgyLanPorts,
  fetchAgyHealth,
  invalidateAgyUpstreamCache,
  testAgyPush,
  toggleAgyCaffeinate,
} from './agy-remote.js';
import {
  PLUGIN_CATEGORIES,
  PLUGIN_SLOTS,
  sanitizePanelHtml,
  validatePluginManifest,
  type I18nText,
  type InstalledPluginRecord,
  type MarketplacePluginItem,
  type PluginActionResult,
  type PluginManifest,
  type PluginRuntimePayload,
  type PluginRuntimeSlotItem,
  type PluginSlotDef,
  type PluginSlotName,
  type PluginToolDef,
  type PluginWidgetPayload,
} from './types.js';

const UI_TICKET_TTL_MS = 5 * 60_000;

interface UiTicketEntry {
  pluginId: string;
  userId: string;
  expiresAtMs: number;
}

const PHRASE_GLOSSARY: Record<string, Record<string, string>> = {
  hello: { zh: '你好', ja: 'こんにちは', es: 'Hola', fr: 'Bonjour', de: 'Hallo', en: 'Hello' },
  'hello world': { zh: '你好，世界', ja: 'こんにちは、世界', es: 'Hola, mundo', fr: 'Bonjour le monde', de: 'Hallo Welt', en: 'Hello world' },
  'thank you': { zh: '谢谢', ja: 'ありがとうございます', es: 'Gracias', fr: 'Merci', de: 'Danke', en: 'Thank you' },
  'good morning': { zh: '早上好', ja: 'おはようございます', es: 'Buenos días', fr: 'Bonjour', de: 'Guten Morgen', en: 'Good morning' },
  '你好': { en: 'Hello', ja: 'こんにちは', es: 'Hola', fr: 'Bonjour', de: 'Hallo', zh: '你好' },
  '谢谢': { en: 'Thank you', ja: 'ありがとうございます', es: 'Gracias', fr: 'Merci', de: 'Danke', zh: '谢谢' },
  '早上好': { en: 'Good morning', ja: 'おはようございます', es: 'Buenos días', fr: 'Bonjour', de: 'Guten Morgen', zh: '早上好' },
  '部署成功': { en: 'Deployment succeeded', ja: 'デプロイが成功しました', es: 'Despliegue exitoso', fr: 'Déploiement réussi', de: 'Bereitstellung erfolgreich', zh: '部署成功' },
};

const LANG_LABEL: Record<string, string> = {
  zh: '中文',
  en: 'English',
  ja: '日本語',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
};

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[<>&"']/g, (ch) =>
    ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '&' ? '&amp;' : ch === '"' ? '&quot;' : '&#39;',
  );
}

function defaultConfigFromSchema(manifest: PluginManifest): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of manifest.configSchema ?? []) {
    if (field.defaultValue !== undefined) {
      out[field.key] = field.defaultValue;
    }
  }
  return out;
}

function detectLanguage(text: string): string {
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
  if (/[\u3040-\u30ff]/.test(text)) return 'ja';
  return 'en';
}

function translateOffline(
  text: string,
  targetLang: string,
  sourceLangInput?: string,
): { sourceLang: string; targetLang: string; translatedText: string } {
  const trimmed = text.trim();
  const sourceLang = sourceLangInput && sourceLangInput !== 'auto' ? sourceLangInput.toLowerCase() : detectLanguage(trimmed);
  const target = (targetLang || 'en').toLowerCase();
  if (!trimmed) {
    return { sourceLang, targetLang: target, translatedText: '' };
  }
  if (sourceLang === target) {
    return { sourceLang, targetLang: target, translatedText: trimmed };
  }
  const exact = PHRASE_GLOSSARY[trimmed.toLowerCase()] ?? PHRASE_GLOSSARY[trimmed];
  if (exact?.[target]) {
    return { sourceLang, targetLang: target, translatedText: exact[target]! };
  }

  // Word-level phrase replacement for mixed sentences when exact phrase is absent
  const wordDict: Record<string, Record<string, string>> = {
    status: { zh: '状态', ja: 'ステータス', es: 'estado', fr: 'statut', de: 'Status' },
    report: { zh: '报告', ja: 'レポート', es: 'informe', fr: 'rapport', de: 'Bericht' },
    summary: { zh: '总结', ja: '要約', es: 'resumen', fr: 'résumé', de: 'Zusammenfassung' },
    success: { zh: '成功', ja: '成功', es: 'éxito', fr: 'succès', de: 'Erfolg' },
    error: { zh: '错误', ja: 'エラー', es: 'error', fr: 'erreur', de: 'Fehler' },
    build: { zh: '构建', ja: 'ビルド', es: 'compilación', fr: 'compilation', de: 'Build' },
    test: { zh: '测试', ja: 'テスト', es: 'prueba', fr: 'test', de: 'Test' },
  };
  let translated = trimmed;
  let replacedAny = false;
  for (const [word, map] of Object.entries(wordDict)) {
    const rep = map[target];
    if (rep && new RegExp(`\\b${word}\\b`, 'i').test(translated)) {
      translated = translated.replace(new RegExp(`\\b${word}\\b`, 'gi'), rep);
      replacedAny = true;
    }
  }
  if (replacedAny && translated !== trimmed) {
    return { sourceLang, targetLang: target, translatedText: translated };
  }
  const tag = LANG_LABEL[target] ?? target.toUpperCase();
  return {
    sourceLang,
    targetLang: target,
    translatedText: `[${tag}] ${trimmed}`,
  };
}

export class PluginEngine {
  private readonly tickets = new Map<string, UiTicketEntry>();
  private bus?: EventBus;
  private fetchImpl: FetchLike;

  constructor(
    private readonly db: HostDatabase,
    opts: { bus?: EventBus; fetchImpl?: FetchLike } = {},
  ) {
    this.bus = opts.bus;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.ensureDefaultSeededPlugins();
  }

  private ensureDefaultSeededPlugins(): void {
    try {
      const seeded = this.db.getJsonScope<boolean>('agy_remote_seeded', false);
      if (seeded) return;
      if (!this.getInstalled(AGY_REMOTE_PLUGIN_ID)) {
        const manifest = BUILTIN_PLUGIN_MAP.get(AGY_REMOTE_PLUGIN_ID);
        if (manifest) {
          this.upsertManifestPlugin(manifest, { source: 'marketplace', enabled: true });
        }
      }
      this.db.setJsonScope('agy_remote_seeded', true);
    } catch {
      // ignore on read-only or uninitialized DB
    }
  }

  attachBus(bus: EventBus): void {
    this.bus = bus;
  }

  setFetchImpl(fetchImpl: FetchLike): void {
    this.fetchImpl = fetchImpl;
  }

  private emitPluginEvent(payload: unknown): void {
    this.bus?.publishPluginEvent(payload);
  }

  private mapPluginRow(row: Record<string, unknown>): InstalledPluginRecord {
    const id = String(row.id);
    const catalogManifest = BUILTIN_PLUGIN_MAP.get(id) ?? null;
    const rawManifest = safeJsonParse<Record<string, unknown>>(row.manifest_json, {});
    const manifest: PluginManifest | null =
      rawManifest && typeof rawManifest.id === 'string'
        ? (rawManifest as unknown as PluginManifest)
        : catalogManifest;

    const rawConfig = safeJsonParse<Record<string, unknown>>(row.config_json, {});
    const config = manifest ? { ...defaultConfigFromSchema(manifest), ...rawConfig } : rawConfig;

    const sourceRaw = String(row.source ?? '');
    const source: InstalledPluginRecord['source'] =
      id === 'cua-driver'
        ? 'builtin'
        : sourceRaw === 'custom'
          ? 'custom'
          : sourceRaw === 'builtin'
            ? 'builtin'
            : 'marketplace';

    const fallbackName = String(row.name ?? id);
    const fallbackDesc = String(row.description ?? '');
    const nameI18n: I18nText = manifest?.name ?? { zh: fallbackName, en: fallbackName };
    const descriptionI18n: I18nText = manifest?.description ?? { zh: fallbackDesc, en: fallbackDesc };

    const capabilities = safeJsonParse<string[]>(row.capabilities_json, []);
    const permissions = manifest?.permissions ?? capabilities;
    const hasUi =
      Boolean(row.has_ui) ||
      Boolean(manifest?.ui?.panelHtml || manifest?.ui?.slots?.length || (manifest?.ui?.themeTokens && Object.keys(manifest.ui.themeTokens).length > 0));

    return {
      id,
      name: id === 'cua-driver' ? fallbackName : nameI18n.en,
      nameI18n,
      description: id === 'cua-driver' ? fallbackDesc : descriptionI18n.en,
      descriptionI18n,
      icon: String(row.icon ?? manifest?.icon ?? 'puzzle'),
      category: String(row.category ?? manifest?.category ?? 'general'),
      version: String(row.version ?? manifest?.version ?? '1.0.0'),
      author: manifest?.author ?? (id === 'cua-driver' ? 'RokBot Official' : 'Community'),
      experimental: Boolean(row.experimental),
      thirdParty: Boolean(row.third_party),
      removable: row.removable !== undefined ? Boolean(row.removable) : id !== 'cua-driver',
      enabled: Boolean(row.enabled),
      available: row.available !== undefined ? Boolean(row.available) : true,
      running: Boolean(row.running ?? row.enabled),
      hasUi,
      source,
      capabilities,
      permissions,
      config,
      manifest,
      updatedAtMs: Number(row.updated_at_ms ?? row.created_at_ms ?? 0),
      createdAtMs: Number(row.created_at_ms ?? 0),
    };
  }

  listInstalled(): InstalledPluginRecord[] {
    const rows = this.db.db.prepare('SELECT * FROM plugins ORDER BY name ASC').all() as Record<string, unknown>[];
    return rows.map((r) => this.mapPluginRow(r));
  }

  getInstalled(pluginId: string): InstalledPluginRecord | null {
    const row = this.db.db.prepare('SELECT * FROM plugins WHERE id = ?').get(pluginId) as Record<string, unknown> | undefined;
    return row ? this.mapPluginRow(row) : null;
  }

  listMarketplace(query = '', category = 'all'): {
    items: MarketplacePluginItem[];
    registries: unknown[];
    categories: string[];
  } {
    const q = query.trim().toLowerCase();
    const cat = category.trim().toLowerCase();
    const installedMap = new Map(this.listInstalled().map((p) => [p.id, p]));
    const cuaRow = installedMap.get('cua-driver');

    const cuaItem: MarketplacePluginItem = {
      id: 'cua-driver',
      name: { zh: 'CUA 图形驱动', en: 'CUA GUI Driver' },
      description: {
        zh: '官方桌面屏幕截图、无障碍控件树与键鼠操作驱动（默认开启）',
        en: 'Built-in cleanroom Desktop CUA screen capture, UI tree & input driver (enabled by default)',
      },
      version: cuaRow?.version ?? '1.0.0',
      author: 'RokBot Official',
      icon: 'monitor',
      category: 'automation',
      builtin: true,
      installed: Boolean(cuaRow),
      enabled: cuaRow?.enabled ?? true,
      experimental: false,
      permissions: ['cua', 'screen', 'input', 'accessibility'],
      config: cuaRow?.config ?? {},
      configSchema: [],
      hasUi: false,
      tools: [],
      slashCommands: [],
      slots: [],
      themeTokens: {},
    };

    const catalogItems: MarketplacePluginItem[] = BUILTIN_PLUGIN_CATALOG.map((manifest) => {
      const installed = installedMap.get(manifest.id);
      return {
        id: manifest.id,
        name: manifest.name,
        description: manifest.description,
        version: manifest.version,
        author: manifest.author,
        icon: manifest.icon,
        category: manifest.category,
        builtin: false,
        installed: Boolean(installed),
        enabled: installed?.enabled ?? false,
        experimental: false,
        permissions: manifest.permissions,
        config: installed?.config ?? defaultConfigFromSchema(manifest),
        configSchema: manifest.configSchema ?? [],
        hasUi: Boolean(
          manifest.ui?.panelHtml ||
            manifest.ui?.slots?.length ||
            (manifest.ui?.themeTokens && Object.keys(manifest.ui.themeTokens).length > 0),
        ),
        tools: manifest.tools ?? [],
        slashCommands: manifest.slashCommands ?? [],
        slots: manifest.ui?.slots ?? [],
        themeTokens: manifest.ui?.themeTokens ?? {},
      };
    });

    const items = [cuaItem, ...catalogItems].filter((item) => {
      if (cat && cat !== 'all' && item.category.toLowerCase() !== cat) return false;
      if (q) {
        const hay = `${item.id} ${item.name.en} ${item.name.zh} ${item.description.en} ${item.description.zh} ${item.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const registries = this.db.getJsonScope<unknown[]>('plugin_registries', []);
    return {
      items,
      registries,
      categories: ['all', ...PLUGIN_CATEGORIES],
    };
  }

  private upsertManifestPlugin(
    manifest: PluginManifest,
    opts: {
      source: 'marketplace' | 'custom';
      config?: Record<string, unknown>;
      enabled?: boolean;
      machineId?: string;
    },
  ): InstalledPluginRecord {
    const existing = this.getInstalled(manifest.id);
    const now = Date.now();
    const baseConfig = defaultConfigFromSchema(manifest);
    const mergedConfig = this.validateConfigValues(manifest, {
      ...baseConfig,
      ...(existing?.config ?? {}),
      ...(opts.config ?? {}),
    });

    const hasUi = Boolean(
      manifest.ui?.panelHtml ||
        manifest.ui?.slots?.length ||
        (manifest.ui?.themeTokens && Object.keys(manifest.ui.themeTokens).length > 0),
    );
    const enabled = opts.enabled !== false ? 1 : 0;
    const thirdParty = opts.source === 'custom' ? 1 : 0;

    this.db.db
      .prepare(
        `INSERT INTO plugins (
           id, machine_id, name, description, icon, category, version,
           experimental, third_party, removable, enabled, available, running,
           has_ui, ui_json, capabilities_json, manifest_json, config_json, source,
           updated_at_ms, created_at_ms
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 1, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           machine_id = excluded.machine_id,
           name = excluded.name,
           description = excluded.description,
           icon = excluded.icon,
           category = excluded.category,
           version = excluded.version,
           third_party = excluded.third_party,
           enabled = excluded.enabled,
           running = excluded.running,
           has_ui = excluded.has_ui,
           ui_json = excluded.ui_json,
           capabilities_json = excluded.capabilities_json,
           manifest_json = excluded.manifest_json,
           config_json = excluded.config_json,
           source = excluded.source,
           updated_at_ms = excluded.updated_at_ms`,
      )
      .run(
        manifest.id,
        opts.machineId ?? 'local',
        manifest.name.en,
        manifest.description.en,
        manifest.icon,
        manifest.category,
        manifest.version,
        thirdParty,
        enabled,
        enabled,
        hasUi ? 1 : 0,
        manifest.ui ? JSON.stringify(manifest.ui) : null,
        JSON.stringify(manifest.permissions),
        JSON.stringify(manifest),
        JSON.stringify(mergedConfig),
        opts.source,
        now,
        existing?.createdAtMs ?? now,
      );

    const record = this.getInstalled(manifest.id)!;
    this.emitPluginEvent({
      type: opts.source === 'custom' ? 'custom_upserted' : 'installed',
      ok: true,
      pluginId: manifest.id,
      installed: manifest.id,
      enabled: record.enabled,
    });
    return record;
  }

  installPlugin(input: {
    pluginId?: string;
    manifest?: unknown;
    config?: Record<string, unknown>;
    machineId?: string;
  }): InstalledPluginRecord {
    if (input.manifest !== undefined) {
      const manifest = validatePluginManifest(input.manifest);
      return this.upsertManifestPlugin(manifest, {
        source: 'marketplace',
        config: input.config,
        machineId: input.machineId,
      });
    }

    const pluginId = String(input.pluginId ?? '').trim();
    if (!pluginId) throw badRequest('pluginId or manifest is required');

    if (pluginId === 'cua-driver') {
      const existing = this.getInstalled('cua-driver');
      if (!existing) throw notFound('cua-driver is not seeded');
      this.db.db
        .prepare('UPDATE plugins SET enabled = 1, running = 1, updated_at_ms = ? WHERE id = ?')
        .run(Date.now(), 'cua-driver');
      const updated = this.getInstalled('cua-driver')!;
      this.emitPluginEvent({ type: 'installed', ok: true, pluginId, installed: pluginId });
      return updated;
    }

    const catalogManifest = BUILTIN_PLUGIN_MAP.get(pluginId);
    if (!catalogManifest) {
      throw notFound(`unknown marketplace plugin: ${pluginId}`);
    }

    return this.upsertManifestPlugin(catalogManifest, {
      source: 'marketplace',
      config: input.config,
      machineId: input.machineId,
    });
  }

  createCustomPlugin(input: { manifest: unknown; config?: Record<string, unknown>; enabled?: boolean }): InstalledPluginRecord {
    const manifest = validatePluginManifest(input.manifest);
    return this.upsertManifestPlugin(manifest, {
      source: 'custom',
      config: input.config,
      enabled: input.enabled,
    });
  }

  private validateConfigValues(manifest: PluginManifest | null, candidate: Record<string, unknown>): Record<string, unknown> {
    const schemaMap = new Map((manifest?.configSchema ?? []).map((f) => [f.key, f]));
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(candidate)) {
      const field = schemaMap.get(k);
      if (!field) {
        out[k] = v;
        continue;
      }
      if (field.type === 'boolean') {
        if (typeof v === 'boolean') out[k] = v;
        else if (v === 'true' || v === 1) out[k] = true;
        else if (v === 'false' || v === 0) out[k] = false;
        else throw badRequest(`config.${k} must be a boolean`);
      } else if (field.type === 'select') {
        const s = String(v ?? '');
        if (field.options && field.options.length > 0 && !field.options.includes(s)) {
          throw badRequest(`config.${k} must be one of: ${field.options.join(', ')}`);
        }
        out[k] = s;
      } else {
        if (typeof v !== 'string' && typeof v !== 'number') {
          throw badRequest(`config.${k} must be a string`);
        }
        out[k] = String(v);
      }
    }
    return out;
  }

  updateConfig(pluginId: string, patch: Record<string, unknown>): InstalledPluginRecord {
    const existing = this.getInstalled(pluginId);
    if (!existing) throw notFound(`plugin not found: ${pluginId}`);
    const nextConfig = this.validateConfigValues(existing.manifest, {
      ...existing.config,
      ...patch,
    });
    const now = Date.now();
    this.db.db
      .prepare('UPDATE plugins SET config_json = ?, updated_at_ms = ? WHERE id = ?')
      .run(JSON.stringify(nextConfig), now, pluginId);
    const updated = this.getInstalled(pluginId)!;
    if (pluginId === AGY_REMOTE_PLUGIN_ID) {
      invalidateAgyUpstreamCache();
    }
    this.emitPluginEvent({ type: 'configured', ok: true, pluginId, config: updated.config });
    return updated;
  }

  togglePlugin(pluginId: string, enabled: boolean): InstalledPluginRecord {
    const existing = this.getInstalled(pluginId);
    if (!existing) throw notFound(`plugin not found: ${pluginId}`);
    const flag = enabled ? 1 : 0;
    this.db.db
      .prepare('UPDATE plugins SET enabled = ?, running = ?, updated_at_ms = ? WHERE id = ?')
      .run(flag, flag, Date.now(), pluginId);
    const updated = this.getInstalled(pluginId)!;
    this.emitPluginEvent({ type: 'toggled', ok: true, pluginId, toggled: pluginId, enabled: Boolean(enabled) });
    return updated;
  }

  uninstallPlugin(pluginId: string): void {
    const existing = this.getInstalled(pluginId);
    if (!existing) return;
    if (!existing.removable || pluginId === 'cua-driver') {
      throw forbidden(`builtin plugin "${pluginId}" cannot be uninstalled; disable it instead`);
    }
    this.db.db.prepare('DELETE FROM plugins WHERE id = ?').run(pluginId);
    this.emitPluginEvent({ type: 'uninstalled', ok: true, pluginId, uninstalled: pluginId });
  }

  private resolveAuroraState(config: Record<string, unknown>): {
    presetKey: string;
    accentHex: string;
    paperHex: string;
    label: I18nText;
    showBannerBadge: boolean;
  } {
    const presetKey = typeof config.accentPreset === 'string' && AURORA_PRESETS[config.accentPreset]
      ? config.accentPreset
      : 'aurora-cyan';
    const preset = AURORA_PRESETS[presetKey]!;
    const rawHex = typeof config.accentHex === 'string' ? config.accentHex.trim() : '';
    const customHex = /^#[0-9a-fA-F]{3,8}$/.test(rawHex) ? rawHex : '';
    // Explicit custom hex overrides default preset only if user changed it from default or selected custom
    const accentHex =
      customHex && (presetKey === 'aurora-cyan' || customHex !== '#0EA5E9')
        ? customHex
        : preset.accentHex;
    return {
      presetKey,
      accentHex,
      paperHex: preset.paperHex,
      label: preset.label,
      showBannerBadge: config.showBannerBadge !== false,
    };
  }

  private queryWorkspaceMetrics(agentId: string, goalRaw: unknown): {
    totalAgents: number;
    totalMessages: number;
    totalTools: number;
    totalTokens: number;
    dailyGoal: number;
    agentMessages: number;
    agentToolCalls: number;
    agentTasksDone: number;
    agentTasksTotal: number;
  } {
    const agentsCount = (this.db.db.prepare('SELECT COUNT(*) AS c FROM agents').get() as { c: number }).c;
    const msgCount = (this.db.db.prepare('SELECT COUNT(*) AS c FROM transcript_entries').get() as { c: number }).c;
    const tokenRow = this.db.db
      .prepare('SELECT COALESCE(SUM(input_tokens + output_tokens), 0) AS total FROM token_usage_events')
      .get() as { total: number };
    const agentMsgCount = (
      this.db.db.prepare('SELECT COUNT(*) AS c FROM transcript_entries WHERE agent_id = ?').get(agentId) as { c: number }
    ).c;
    const agentToolCount = (
      this.db.db
        .prepare("SELECT COUNT(*) AS c FROM transcript_entries WHERE agent_id = ? AND kind IN ('tool-call', 'tool-use')")
        .get(agentId) as { c: number }
    ).c;
    const taskTotal = (
      this.db.db.prepare('SELECT COUNT(*) AS c FROM agent_tasks WHERE agent_id = ?').get(agentId) as { c: number }
    ).c;
    const taskDone = (
      this.db.db.prepare('SELECT COUNT(*) AS c FROM agent_tasks WHERE agent_id = ? AND done = 1').get(agentId) as { c: number }
    ).c;

    const pluginToolCount = this.listEnabledTools().length;
    const connectorRows = this.db.db
      .prepare('SELECT tools_json FROM connectors WHERE enabled = 1')
      .all() as { tools_json: string }[];
    let connectorToolCount = 0;
    for (const r of connectorRows) {
      connectorToolCount += safeJsonParse<unknown[]>(r.tools_json, []).length;
    }
    const cuaEnabled = this.getInstalled('cua-driver')?.enabled ? 13 : 0;
    // 11 core kernel tools + cua + connectors + plugin tools
    const totalTools = 11 + cuaEnabled + connectorToolCount + pluginToolCount;

    const parsedGoal = Number(goalRaw);
    const dailyGoal = Number.isFinite(parsedGoal) && parsedGoal > 0 ? Math.round(parsedGoal) : 50;

    return {
      totalAgents: agentsCount,
      totalMessages: msgCount,
      totalTools,
      totalTokens: Number(tokenRow.total ?? 0),
      dailyGoal,
      agentMessages: agentMsgCount,
      agentToolCalls: agentToolCount,
      agentTasksDone: taskDone,
      agentTasksTotal: taskTotal,
    };
  }

  private hydrateSlotDefs(plugin: InstalledPluginRecord, agentId: string): PluginSlotDef[] {
    const slots = plugin.manifest?.ui?.slots ?? [];
    if (plugin.id === AGY_REMOTE_PLUGIN_ID) {
      const showHome = plugin.config.showHomeShortcut !== false;
      return showHome ? slots : slots.filter((s) => s.slot !== 'home.banner');
    }

    if (plugin.id === 'ui-aurora-theme') {
      const aurora = this.resolveAuroraState(plugin.config);
      if (!aurora.showBannerBadge) return [];
      return slots.map((s) =>
        s.id === 'aurora-chat-banner'
          ? {
              ...s,
              badgeText: aurora.label,
              widget: {
                type: 'kv_list',
                title: { zh: '极光主题配置', en: 'Aurora Theme' },
                items: [
                  { key: { zh: '当前预设', en: 'Preset' }, value: aurora.presetKey },
                  { key: { zh: '强调色', en: 'Accent' }, value: aurora.accentHex },
                ],
              },
            }
          : s,
      );
    }

    if (plugin.id === 'workspace-metrics') {
      const m = this.queryWorkspaceMetrics(agentId, plugin.config.dailyMessageGoal);
      const showBot = plugin.config.showBotBreakdown !== false;
      const out: PluginSlotDef[] = [];
      for (const s of slots) {
        if (s.slot === 'botDetail.sections' && !showBot) continue;
        if (s.id === 'workspace-metrics-home-stats') {
          out.push({
            ...s,
            widget: {
              type: 'stat_grid',
              title: { zh: '工作区实时统计', en: 'Live Workspace Metrics' },
              items: [
                { label: { zh: '智能体', en: 'Bots' }, value: m.totalAgents, tone: 'accent' },
                { label: { zh: '总消息', en: 'Messages' }, value: m.totalMessages, tone: 'default' },
                { label: { zh: '可用工具', en: 'Tools' }, value: m.totalTools, tone: 'success' },
                { label: { zh: 'Tokens', en: 'Tokens' }, value: m.totalTokens, tone: 'default' },
              ],
            },
          });
        } else if (s.id === 'workspace-metrics-home-progress') {
          out.push({
            ...s,
            widget: {
              type: 'progress',
              label: { zh: '对话消息目标', en: 'Conversation Activity' },
              value: Math.min(m.totalMessages, m.dailyGoal),
              max: m.dailyGoal,
              unit: 'msgs',
              hint: {
                zh: `${m.totalMessages} / ${m.dailyGoal} 条消息`,
                en: `${m.totalMessages} / ${m.dailyGoal} messages`,
              },
            },
          });
        } else if (s.id === 'workspace-metrics-bot-stats') {
          out.push({
            ...s,
            widget: {
              type: 'stat_grid',
              title: { zh: '当前 Bot 统计', en: 'Bot Telemetry' },
              items: [
                { label: { zh: '会话消息', en: 'Messages' }, value: m.agentMessages, tone: 'accent' },
                { label: { zh: '工具调用', en: 'Tool Calls' }, value: m.agentToolCalls, tone: 'default' },
                { label: { zh: '可用工具', en: 'Tools' }, value: m.totalTools, tone: 'success' },
              ],
            },
          });
        } else if (s.id === 'workspace-metrics-bot-progress') {
          const maxTasks = Math.max(1, m.agentTasksTotal);
          out.push({
            ...s,
            widget: {
              type: 'progress',
              label: { zh: '任务完成进度', en: 'Task Completion' },
              value: m.agentTasksDone,
              max: maxTasks,
              unit: 'tasks',
              hint: {
                zh: `${m.agentTasksDone} / ${m.agentTasksTotal} 已完成`,
                en: `${m.agentTasksDone} / ${m.agentTasksTotal} completed`,
              },
            },
          });
        } else {
          out.push(s);
        }
      }
      return out;
    }

    return slots;
  }

  buildRuntime(agentId = 'main'): PluginRuntimePayload {
    const installed = this.listInstalled();
    const enabledPlugins = installed.filter((p) => p.enabled);

    const themeTokens: Record<string, string> = {};
    const slots: Record<PluginSlotName, PluginRuntimeSlotItem[]> = {
      'home.banner': [],
      'chat.banner': [],
      'chat.header.actions': [],
      'chat.composer.actions': [],
      'botDetail.sections': [],
      'settings.panel': [],
      'message.card': [],
    };
    const slashCommands: PluginRuntimePayload['slashCommands'] = [];
    const tools: PluginRuntimePayload['tools'] = [];

    for (const plugin of enabledPlugins) {
      if (plugin.id === 'ui-aurora-theme') {
        const aurora = this.resolveAuroraState(plugin.config);
        themeTokens['--rok-blue-accent'] = aurora.accentHex;
        themeTokens['--rok-bg-paper'] = aurora.paperHex;
        themeTokens.accentHex = aurora.accentHex;
      } else if (plugin.manifest?.ui?.themeTokens) {
        Object.assign(themeTokens, plugin.manifest.ui.themeTokens);
      }

      const hydratedSlots = this.hydrateSlotDefs(plugin, agentId);
      for (const s of hydratedSlots) {
        slots[s.slot].push({
          pluginId: plugin.id,
          pluginName: plugin.nameI18n,
          slotDefId: s.id,
          slot: s.slot,
          title: s.title,
          kind: s.kind,
          ...(s.icon ? { icon: s.icon } : {}),
          ...(s.badgeText ? { badgeText: s.badgeText } : {}),
          ...(s.widget ? { widget: s.widget } : {}),
          ...(s.actionId ? { actionId: s.actionId } : {}),
        });
      }

      for (const cmd of plugin.manifest?.slashCommands ?? []) {
        slashCommands.push({
          ...cmd,
          pluginId: plugin.id,
          pluginName: plugin.nameI18n,
        });
      }

      for (const tool of plugin.manifest?.tools ?? []) {
        tools.push({
          ...tool,
          pluginId: plugin.id,
        });
      }
    }

    return {
      ok: true,
      themeTokens,
      slots,
      slashCommands,
      tools,
      plugins: enabledPlugins,
    };
  }

  getEffectiveUserPlugins(): Array<{
    id: string;
    name: string;
    nameI18n: I18nText;
    description: string;
    version: string;
    category: string;
    enabled: boolean;
    hasUi: boolean;
    source: string;
    config: Record<string, unknown>;
    themeTokens: Record<string, string>;
    slots: PluginSlotDef[];
    slashCommands: NonNullable<PluginManifest['slashCommands']>;
    tools: PluginToolDef[];
  }> {
    return this.listInstalled().map((p) => {
      const hydratedSlots = p.enabled ? this.hydrateSlotDefs(p, 'main') : p.manifest?.ui?.slots ?? [];
      const themeTokens =
        p.id === 'ui-aurora-theme'
          ? {
              '--rok-blue-accent': this.resolveAuroraState(p.config).accentHex,
              '--rok-bg-paper': this.resolveAuroraState(p.config).paperHex,
              accentHex: this.resolveAuroraState(p.config).accentHex,
            }
          : p.manifest?.ui?.themeTokens ?? {};
      return {
        id: p.id,
        name: p.name,
        nameI18n: p.nameI18n,
        description: p.description,
        version: p.version,
        category: p.category,
        enabled: p.enabled,
        hasUi: p.hasUi,
        source: p.source,
        config: p.config,
        themeTokens,
        slots: hydratedSlots,
        slashCommands: p.manifest?.slashCommands ?? [],
        tools: p.manifest?.tools ?? [],
      };
    });
  }

  listEnabledTools(): Array<{ pluginId: string; tool: PluginToolDef }> {
    const out: Array<{ pluginId: string; tool: PluginToolDef }> = [];
    for (const plugin of this.listInstalled()) {
      if (!plugin.enabled || !plugin.manifest?.tools?.length) continue;
      for (const tool of plugin.manifest.tools) {
        out.push({ pluginId: plugin.id, tool });
      }
    }
    return out;
  }

  findEnabledTool(toolName: string): { plugin: InstalledPluginRecord; tool: PluginToolDef } | null {
    for (const plugin of this.listInstalled()) {
      if (!plugin.enabled || !plugin.manifest?.tools?.length) continue;
      const found = plugin.manifest.tools.find((t) => t.name === toolName);
      if (found) return { plugin, tool: found };
    }
    return null;
  }

  async executeTool(
    agentId: string,
    _userId: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionResult> {
    const match = this.findEnabledTool(toolName);
    if (!match) {
      return { output: { error: `Plugin tool "${toolName}" is not installed or enabled` }, isError: true };
    }

    if (toolName === 'plugin_translate_text') {
      const text = typeof args.text === 'string' ? args.text : String(args.text ?? '');
      if (!text.trim()) {
        return { output: { error: 'text is required for plugin_translate_text' }, isError: true };
      }
      const defaultLang = String(match.plugin.config.defaultTargetLang ?? 'en');
      const targetLang = typeof args.targetLang === 'string' && args.targetLang.trim() ? args.targetLang.trim() : defaultLang;
      const sourceLang = typeof args.sourceLang === 'string' ? args.sourceLang.trim() : undefined;
      const tone = typeof args.tone === 'string' ? args.tone : 'neutral';
      const result = translateOffline(text, targetLang, sourceLang);
      return {
        output: {
          ok: true,
          pluginId: match.plugin.id,
          sourceLang: result.sourceLang,
          targetLang: result.targetLang,
          tone,
          originalText: text,
          translatedText: result.translatedText,
          engine: 'host-builtin-translator',
        },
      };
    }

    if (toolName === 'plugin_fire_webhook') {
      const dispatched = await this.fireWebhook(match.plugin, agentId, args);
      return {
        output: dispatched,
        isError: !dispatched.ok,
      };
    }

    if (toolName === 'plugin_agy_remote_status') {
      const [health, portsRes] = await Promise.all([
        fetchAgyHealth(match.plugin.config),
        discoverAgyLanPorts(match.plugin.config),
      ]);
      return {
        output: {
          ...health,
          mountUrl: `${AGY_REMOTE_MOUNT_PREFIX}/`,
          ports: portsRes.ports.map((p) => ({
            ...p,
            proxiedUrl: `${AGY_REMOTE_MOUNT_PREFIX}${p.url}`,
          })),
        },
        isError: !health.online,
      };
    }

    if (toolName === 'plugin_agy_remote_caffeinate') {
      const desired = typeof args.enabled === 'boolean' ? args.enabled : undefined;
      const res = await toggleAgyCaffeinate(match.plugin.config, desired);
      return {
        output: res,
        isError: !res.ok,
      };
    }

    return {
      output: {
        ok: true,
        pluginId: match.plugin.id,
        toolName,
        agentId,
        args,
      },
    };
  }

  private async fireWebhook(
    plugin: InstalledPluginRecord,
    agentId: string,
    args: Record<string, unknown>,
  ): Promise<{
    ok: boolean;
    statusCode?: number;
    webhookId?: string;
    targetUrl?: string;
    event: string;
    responsePreview?: string;
    error?: string;
  }> {
    const webhookId = typeof args.webhookId === 'string' ? args.webhookId.trim() : '';
    let targetUrl = typeof args.url === 'string' ? args.url.trim() : '';
    let secret = typeof plugin.config.secretToken === 'string' ? plugin.config.secretToken : '';
    const eventName = typeof args.event === 'string' && args.event.trim() ? args.event.trim() : 'plugin.webhook';
    const payloadObj =
      args.payload && typeof args.payload === 'object' && !Array.isArray(args.payload)
        ? (args.payload as Record<string, unknown>)
        : {};

    let dbHook: Record<string, unknown> | undefined;
    if (webhookId) {
      dbHook = this.db.db.prepare('SELECT * FROM webhooks WHERE id = ?').get(webhookId) as
        | Record<string, unknown>
        | undefined;
      if (!dbHook) {
        return { ok: false, webhookId, event: eventName, error: `Webhook not found: ${webhookId}` };
      }
      if (!dbHook.enabled) {
        return { ok: false, webhookId, event: eventName, error: `Webhook is disabled: ${webhookId}` };
      }
      if (!targetUrl && typeof dbHook.target_url === 'string') {
        targetUrl = dbHook.target_url.trim();
      }
      if (!secret && typeof dbHook.secret === 'string') {
        secret = dbHook.secret;
      }
    }

    if (!targetUrl && typeof plugin.config.webhookUrl === 'string') {
      targetUrl = plugin.config.webhookUrl.trim();
    }
    if (!targetUrl) {
      return { ok: false, event: eventName, error: 'No target webhook URL configured or provided' };
    }

    const allowLocalhost = Boolean(plugin.config.allowLocalhost);
    try {
      const parsed = await assertSafeFetchUrl(targetUrl, allowLocalhost);
      const bodyStr = JSON.stringify({
        event: eventName,
        agentId,
        pluginId: plugin.id,
        timestamp: new Date().toISOString(),
        payload: payloadObj,
      });
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'User-Agent': 'RokBot-Plugin-Webhook/1.0',
        'x-rokbot-event': eventName,
      };
      if (secret) {
        const sig = createHmac('sha256', secret).update(bodyStr).digest('hex');
        headers['x-rokbot-signature-256'] = `sha256=${sig}`;
      }

      const started = Date.now();
      const resp = await this.fetchImpl(parsed.toString(), {
        method: 'POST',
        headers,
        body: bodyStr,
      });
      const text = await resp.text();
      const latencyMs = Date.now() - started;

      if (dbHook) {
        const now = Date.now();
        this.db.db
          .prepare('UPDATE webhooks SET last_delivery_at_ms = ?, last_status = ? WHERE id = ?')
          .run(now, resp.status, webhookId);
        this.db.db
          .prepare(
            `INSERT INTO webhook_deliveries (id, webhook_id, automation_id, status_code, ok, latency_ms, error, payload_json, received_at_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            uuid(),
            webhookId,
            dbHook.automation_id ? String(dbHook.automation_id) : null,
            resp.status,
            resp.ok ? 1 : 0,
            latencyMs,
            resp.ok ? null : `HTTP ${resp.status}`,
            bodyStr.slice(0, 4096),
            now,
          );
      }

      return {
        ok: resp.ok,
        statusCode: resp.status,
        ...(webhookId ? { webhookId } : {}),
        targetUrl: parsed.toString(),
        event: eventName,
        responsePreview: text.slice(0, 500),
        ...(!resp.ok ? { error: `Webhook returned HTTP ${resp.status}` } : {}),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        ...(webhookId ? { webhookId } : {}),
        targetUrl,
        event: eventName,
        error: msg,
      };
    }
  }

  async executeAction(
    pluginId: string,
    input: {
      actionId?: string;
      slotId?: string;
      agentId?: string;
      payload?: Record<string, unknown>;
    },
  ): Promise<PluginActionResult> {
    const plugin = this.getInstalled(pluginId);
    if (!plugin) throw notFound(`plugin not found: ${pluginId}`);
    if (!plugin.enabled) throw forbidden(`plugin "${pluginId}" is disabled`);

    const agentId = input.agentId?.trim() || 'main';
    const payload = input.payload ?? {};
    const actionId = input.actionId?.trim() || '';

    if (pluginId === AGY_REMOTE_PLUGIN_ID) {
      if (actionId === 'open-remote' || !actionId) {
        const ticketRes = this.issueUiTicket(pluginId, 'action');
        return {
          ok: true,
          toast: {
            zh: '正在通过 RokBot 通道打开反重力远程…',
            en: 'Opening Antigravity Remote via RokBot tunnel…',
          },
          openPanelUrl: ticketRes.url,
          data: { url: ticketRes.url, ticket: ticketRes.ticket },
        };
      }
      if (actionId === 'toggle-caffeinate') {
        const desired = typeof payload.enabled === 'boolean' ? payload.enabled : undefined;
        const caff = await toggleAgyCaffeinate(plugin.config, desired);
        return {
          ok: caff.ok,
          toast: caff.ok
            ? {
                zh: caff.enabled ? 'Mac 防休眠已开启' : 'Mac 防休眠已关闭',
                en: caff.enabled ? 'Mac caffeinate enabled' : 'Mac caffeinate disabled',
              }
            : {
                zh: `操作失败：${caff.error ?? '未连接'}`,
                en: `Failed: ${caff.error ?? 'offline'}`,
              },
          data: caff,
        };
      }
      if (actionId === 'test-push') {
        const pushRes = await testAgyPush(plugin.config);
        return {
          ok: pushRes.ok,
          toast: pushRes.ok
            ? { zh: '已发送 agy-remote 测试通知', en: 'Sent agy-remote test notification' }
            : { zh: `发送失败：${pushRes.error ?? '未连接'}`, en: `Failed: ${pushRes.error ?? 'offline'}` },
          data: pushRes,
        };
      }
      const [health, portsRes] = await Promise.all([
        fetchAgyHealth(plugin.config),
        discoverAgyLanPorts(plugin.config),
      ]);
      const portLines = portsRes.ports.slice(0, 12).map((p) => {
        const label = p.label || p.command || `:${p.port}`;
        return `- **${label}** (\`:${p.port}\`) — \`${AGY_REMOTE_MOUNT_PREFIX}${p.url}\``;
      });
      return {
        ok: health.online,
        toast: health.online
          ? {
              zh: health.hubOnline ? '反重力远程在线' : '反代在线，等待桌面端启动',
              en: health.hubOnline ? 'Antigravity Remote online' : 'Proxy online, waiting for Desktop Hub',
            }
          : {
              zh: '未检测到 agy-remote 反代 (55999)',
              en: 'agy-remote proxy (55999) unreachable',
            },
        widget: {
          type: 'markdown',
          title: { zh: '反重力远程状态与本地端口', en: 'Antigravity Remote Status & Ports' },
          content: [
            `- **反代状态**: ${health.online ? '在线' : '离线'}${health.upstreamUrl ? ` (\`${health.upstreamUrl}\`)` : ''}`,
            `- **桌面端 Hub**: ${health.hubOnline ? `在线 (PID ${health.hubPid ?? '-'})` : '未运行'}`,
            `- **运行中任务**: ${health.runningCount}`,
            `- **Mac 防休眠**: ${health.caffeinate.enabled ? '已开启' : '未开启'}`,
            ...(health.error ? [`- **错误**: ${health.error}`] : []),
            '',
            '### 可通过 RokBot 转发的本地端口',
            ...(portLines.length > 0 ? portLines : ['- 暂无发现的本地开发服务端口']),
          ].join('\n'),
        },
        data: { health, ports: portsRes.ports },
      };
    }

    if (pluginId === 'ui-aurora-theme') {
      const presetKeys = Object.keys(AURORA_PRESETS);
      const current = this.resolveAuroraState(plugin.config).presetKey;
      const requested = typeof payload.preset === 'string' && AURORA_PRESETS[payload.preset] ? payload.preset : '';
      const nextPreset = requested || presetKeys[(presetKeys.indexOf(current) + 1) % presetKeys.length]!;
      const nextConfig = AURORA_PRESETS[nextPreset]!;
      const updated = this.updateConfig(pluginId, {
        accentPreset: nextPreset,
        accentHex: nextConfig.accentHex,
      });
      const aurora = this.resolveAuroraState(updated.config);
      return {
        ok: true,
        toast: {
          zh: `已切换极光预设：${aurora.label.zh}`,
          en: `Switched theme preset: ${aurora.label.en}`,
        },
        widget: {
          type: 'kv_list',
          title: { zh: '极光主题已更新', en: 'Aurora Theme Updated' },
          items: [
            { key: { zh: '预设', en: 'Preset' }, value: aurora.presetKey },
            { key: { zh: '强调色', en: 'Accent' }, value: aurora.accentHex },
            { key: { zh: '纸张底色', en: 'Paper' }, value: aurora.paperHex },
          ],
        },
        data: {
          themeTokens: {
            '--rok-blue-accent': aurora.accentHex,
            '--rok-bg-paper': aurora.paperHex,
            accentHex: aurora.accentHex,
          },
        },
      };
    }

    if (pluginId === 'prompt-studio') {
      if (actionId === 'apply-template') {
        const templateId =
          typeof payload.templateId === 'string' && payload.templateId
            ? payload.templateId
            : String(plugin.config.defaultTemplateId ?? 'code-review');
        const found = PROMPT_STUDIO_TEMPLATES.find((t) => t.id === templateId) ?? PROMPT_STUDIO_TEMPLATES[0]!;
        const text = typeof payload.text === 'string' && payload.text.trim() ? payload.text : found.text;
        return {
          ok: true,
          toast: {
            zh: `已插入模板：${found.label.zh}`,
            en: `Inserted template: ${found.label.en}`,
          },
          insertText: text,
          data: { templateId: found.id },
        };
      }
      return {
        ok: true,
        toast: { zh: '请选择提示词模板', en: 'Choose a prompt template' },
        widget: {
          type: 'button_row',
          title: { zh: '精选提示词模板', en: 'Prompt Studio Templates' },
          buttons: PROMPT_STUDIO_TEMPLATES.map((t) => ({
            id: t.id,
            label: t.label,
            actionId: 'apply-template',
            payload: { templateId: t.id },
            style: 'secondary',
            insertText: t.text,
          })),
        },
      };
    }

    if (pluginId === 'workspace-metrics') {
      const m = this.queryWorkspaceMetrics(agentId, plugin.config.dailyMessageGoal);
      return {
        ok: true,
        toast: { zh: '工作区指标已刷新', en: 'Workspace metrics refreshed' },
        widget: {
          type: 'stat_grid',
          title: { zh: '工作区实时统计', en: 'Live Workspace Metrics' },
          items: [
            { label: { zh: '智能体', en: 'Bots' }, value: m.totalAgents, tone: 'accent' },
            { label: { zh: '总消息', en: 'Messages' }, value: m.totalMessages, tone: 'default' },
            { label: { zh: '可用工具', en: 'Tools' }, value: m.totalTools, tone: 'success' },
            { label: { zh: '当前 Bot 消息', en: 'Bot Messages' }, value: m.agentMessages, tone: 'default' },
          ],
        },
        data: m,
      };
    }

    if (pluginId === 'quick-translate') {
      if (actionId === 'open-translate-form' && typeof payload.text !== 'string') {
        return {
          ok: true,
          widget: {
            type: 'form',
            title: { zh: '快速翻译', en: 'Quick Translate' },
            actionId: 'translate',
            submitLabel: { zh: '立即翻译', en: 'Translate' },
            fields: [
              { key: 'text', label: { zh: '待翻译文本', en: 'Text' }, type: 'string', required: true },
              {
                key: 'targetLang',
                label: { zh: '目标语言', en: 'Target Language' },
                type: 'select',
                options: ['en', 'zh', 'ja', 'es', 'fr', 'de'],
                defaultValue: plugin.config.defaultTargetLang ?? 'en',
              },
            ],
          },
        };
      }
      const text = typeof payload.text === 'string' ? payload.text : '';
      if (!text.trim()) throw badRequest('payload.text is required for translate action');
      const targetLang =
        typeof payload.targetLang === 'string' && payload.targetLang.trim()
          ? payload.targetLang.trim()
          : String(plugin.config.defaultTargetLang ?? 'en');
      const res = translateOffline(text, targetLang, typeof payload.sourceLang === 'string' ? payload.sourceLang : undefined);
      return {
        ok: true,
        toast: { zh: '翻译完成', en: 'Translation complete' },
        insertText: res.translatedText,
        widget: {
          type: 'kv_list',
          title: { zh: '翻译结果', en: 'Translation' },
          items: [
            { key: { zh: '源语言', en: 'Source' }, value: res.sourceLang },
            { key: { zh: '目标语言', en: 'Target' }, value: res.targetLang },
            { key: { zh: '译文', en: 'Result' }, value: res.translatedText },
          ],
        },
        data: res,
      };
    }

    if (pluginId === 'markdown-exporter') {
      const agent = this.db.getAgentRecord(agentId);
      const botName = agent?.name ?? agentId;
      const includeTimestamps = plugin.config.includeTimestamps !== false;
      const includeToolCalls = plugin.config.includeToolCalls !== false;
      const rows = this.db.db
        .prepare('SELECT kind, timestamp_ms, payload_json FROM transcript_entries WHERE agent_id = ? ORDER BY seq ASC')
        .all(agentId) as { kind: string; timestamp_ms: number; payload_json: string }[];

      const lines: string[] = [
        `# ${botName} Conversation Export`,
        '',
        `- Agent ID: \`${agentId}\``,
        `- Entries: ${rows.length}`,
        `- Exported: ${new Date().toISOString()}`,
        '',
      ];

      let exportedCount = 0;
      for (const r of rows) {
        const entry = safeJsonParse<Record<string, unknown>>(r.payload_json, {});
        const kind = r.kind || String(entry.kind ?? '');
        if (!includeToolCalls && (kind === 'tool-call' || kind === 'tool-use' || kind === 'tool-result')) {
          continue;
        }
        const tsPrefix = includeTimestamps ? `[${new Date(r.timestamp_ms).toISOString()}] ` : '';
        const text =
          typeof entry.text === 'string'
            ? entry.text
            : typeof entry.content === 'string'
              ? entry.content
              : typeof entry.toolName === 'string'
                ? `Tool \`${entry.toolName}\``
                : JSON.stringify(entry);
        const roleLabel =
          kind === 'user-message' || kind === 'user'
            ? 'User'
            : kind === 'assistant-message' || kind === 'assistant'
              ? botName
              : kind || 'Event';
        lines.push(`### ${tsPrefix}${roleLabel}`, '', text, '');
        exportedCount += 1;
      }
      if (exportedCount === 0) {
        lines.push('_No messages recorded yet._');
      }

      const markdown = lines.join('\n');
      const fileName = `${agentId.replace(/[^a-zA-Z0-9_-]/g, '_')}-transcript.md`;
      return {
        ok: true,
        toast: { zh: 'Markdown 对话导出已生成', en: 'Markdown transcript export ready' },
        widget: {
          type: 'markdown',
          title: { zh: `${botName} 导出预览`, en: `${botName} Export` },
          content: markdown,
        },
        data: { agentId, fileName, messageCount: exportedCount, markdown },
      };
    }

    if (pluginId === 'webhook-automator') {
      if (actionId === 'fire-webhook' || payload.url || payload.webhookId) {
        const result = await this.fireWebhook(plugin, agentId, payload);
        return {
          ok: result.ok,
          toast: result.ok
            ? { zh: 'Webhook 已触发', en: 'Webhook dispatched' }
            : { zh: `Webhook 触发失败: ${result.error ?? 'error'}`, en: `Webhook failed: ${result.error ?? 'error'}` },
          widget: {
            type: 'kv_list',
            title: { zh: 'Webhook 执行结果', en: 'Webhook Dispatch' },
            items: [
              { key: { zh: '状态', en: 'Status' }, value: result.ok ? `OK (${result.statusCode ?? 200})` : `Error: ${result.error}` },
              { key: { zh: '目标地址', en: 'Target' }, value: result.targetUrl ?? '(none)' },
              { key: { zh: '事件', en: 'Event' }, value: result.event },
            ],
          },
          data: result,
        };
      }
      const hooks = this.db.db
        .prepare('SELECT id, name, target_url FROM webhooks WHERE enabled = 1 ORDER BY created_at_ms DESC')
        .all() as { id: string; name: string; target_url: string }[];
      return {
        ok: true,
        widget: {
          type: 'form',
          title: { zh: '触发 Webhook', en: 'Trigger Webhook' },
          actionId: 'fire-webhook',
          submitLabel: { zh: '发送事件', en: 'Dispatch' },
          fields: [
            ...(hooks.length > 0
              ? [
                  {
                    key: 'webhookId',
                    label: { zh: '已保存 Webhook', en: 'Saved Webhook' },
                    type: 'select' as const,
                    options: hooks.map((h) => h.id),
                    defaultValue: hooks[0]!.id,
                  },
                ]
              : []),
            {
              key: 'url',
              label: { zh: '目标 URL', en: 'Target URL' },
              type: 'string' as const,
              defaultValue: plugin.config.webhookUrl ?? '',
              placeholder: 'https://example.com/webhook',
            },
            {
              key: 'event',
              label: { zh: '事件名称', en: 'Event Name' },
              type: 'string' as const,
              defaultValue: 'chat.manual_trigger',
            },
          ],
        },
      };
    }

    // Custom / generic plugin action fallback
    const slotMatch = (plugin.manifest?.ui?.slots ?? []).find(
      (s) => (input.slotId && s.id === input.slotId) || (actionId && s.actionId === actionId),
    );
    const hasPanel = Boolean(plugin.manifest?.ui?.panelHtml);
    return {
      ok: true,
      toast: {
        zh: `${plugin.nameI18n.zh} 动作已执行`,
        en: `${plugin.nameI18n.en} action executed`,
      },
      ...(slotMatch?.widget ? { widget: slotMatch.widget } : {}),
      ...(hasPanel ? { openPanelUrl: `/plugin-ui/${encodeURIComponent(pluginId)}/` } : {}),
      data: {
        pluginId,
        actionId: actionId || slotMatch?.actionId || 'default',
        agentId,
        payload,
      },
    };
  }

  issueUiTicket(pluginId: string, userId: string): { ticket: string; url: string; expiresAt: number } {
    const cleanId = pluginId.trim();
    if (!cleanId) throw badRequest('pluginId required');
    const plugin = this.getInstalled(cleanId);
    if (!plugin) throw notFound(`plugin not found: ${cleanId}`);

    const now = Date.now();
    for (const [k, v] of this.tickets.entries()) {
      if (v.expiresAtMs <= now) this.tickets.delete(k);
    }

    const ticket = newToken();
    const expiresAt = now + UI_TICKET_TTL_MS;
    this.tickets.set(ticket, { pluginId: cleanId, userId, expiresAtMs: expiresAt });
    const url =
      cleanId === AGY_REMOTE_PLUGIN_ID
        ? `${AGY_REMOTE_MOUNT_PREFIX}/?ticket=${ticket}`
        : `/plugin-ui/${encodeURIComponent(cleanId)}/?ticket=${ticket}`;
    return {
      ticket,
      url,
      expiresAt,
    };
  }

  verifyUiTicket(pluginId: string, ticket: string | null | undefined): boolean {
    if (!ticket) return false;
    const entry = this.tickets.get(ticket);
    if (!entry) return false;
    if (entry.expiresAtMs <= Date.now()) {
      this.tickets.delete(ticket);
      return false;
    }
    return entry.pluginId === pluginId;
  }

  renderPluginUiHtml(pluginId: string, theme: 'light' | 'dark' = 'light'): { html: string; csp: string } {
    const plugin = this.getInstalled(pluginId);
    if (!plugin) throw notFound(`plugin not found: ${pluginId}`);
    if (!plugin.enabled) throw forbidden(`plugin "${pluginId}" is disabled`);

    const bg = theme === 'dark' ? '#141414' : '#FCFCFC';
    const fg = theme === 'dark' ? '#F5F5F7' : '#141414';
    const safeTitle = escapeHtml(plugin.nameI18n.en);
    const rawPanel = plugin.manifest?.ui?.panelHtml;
    const bodyHtml = rawPanel
      ? sanitizePanelHtml(rawPanel)
      : `<main style="padding:20px"><h2>${safeTitle}</h2><p>${escapeHtml(plugin.descriptionI18n.en)}</p></main>`;

    const hasDocShell = /<!doctype|<html\b/i.test(bodyHtml);
    const html = hasDocShell
      ? bodyHtml.replace(/<html\b([^>]*)>/i, `<html$1 data-theme="${theme}">`)
      : `<!doctype html>
<html lang="en" data-theme="${theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>html,body{margin:0;padding:0;background:${bg};color:${fg};font-family:system-ui,-apple-system,sans-serif;}</style>
</head>
<body>${bodyHtml}</body>
</html>`;

    const csp =
      `sandbox; default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; ` +
      `img-src data: blob:; font-src data:; connect-src 'none'; form-action 'none'; ` +
      `base-uri 'none'; frame-ancestors 'self'`;
    return { html, csp };
  }
}

const enginesByDb = new WeakMap<HostDatabase, PluginEngine>();

export function getPluginEngine(
  db: HostDatabase,
  opts: { bus?: EventBus; fetchImpl?: FetchLike } = {},
): PluginEngine {
  let engine = enginesByDb.get(db);
  if (!engine) {
    engine = new PluginEngine(db, opts);
    enginesByDb.set(db, engine);
  } else {
    if (opts.bus) engine.attachBus(opts.bus);
    if (opts.fetchImpl) engine.setFetchImpl(opts.fetchImpl);
  }
  return engine;
}
