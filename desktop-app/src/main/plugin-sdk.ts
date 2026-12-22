import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const PLUGIN_API_VERSION = 1;
export const TOOL_NAMESPACE_PREFIX = 'plg_';
export const RESERVED_PLUGIN_IDS = new Set(['__host__', 'system', 'core', 'marketplace']);

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/;
const RAW_TOOL_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/;
const NAMESPACED_TOOL_RE = /^plg_[a-z][a-z0-9_]{1,63}$/;
const PLATFORM_SET = new Set(['darwin', 'win32', 'linux']);
const CATEGORY_SET = new Set(['development', 'automation', 'productivity', 'utilities', 'ai', 'other']);

export interface PluginActionDef {
  id: string;
  label: string | Record<string, string>;
  description?: string;
  tone?: string;
}

export interface PluginManifestV1 {
  id: string;
  apiVersion: 1;
  version: string;
  name: string | Record<string, string>;
  description: string | Record<string, string>;
  entry: string;
  category: string;
  tags: string[];
  author: string;
  homepage?: string;
  license?: string;
  icon?: string;
  experimental: boolean;
  platforms: string[];
  slot: string;
  permissions: {
    network: string[];
    filesystem: 'none' | 'workspace' | 'profile';
    shell: boolean;
  };
  ui?: { entry: string; title?: string | Record<string, string> };
  actions?: PluginActionDef[];
  settingsSchema?: unknown;
}

export interface PluginToolDef {
  name: string;
  namespacedName: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run?: (input: unknown, ctx?: unknown) => Promise<unknown> | unknown;
}

export interface LoadedPluginRecord {
  id: string;
  dir: string;
  manifest: PluginManifestV1;
  tools: PluginToolDef[];
  callTool(name: string, input: unknown): Promise<unknown>;
  runAction(actionId: string, payload?: unknown): Promise<unknown>;
  close(): Promise<void>;
}

export function normalizePluginId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const id = raw.trim().toLowerCase();
  if (!PLUGIN_ID_RE.test(id) || RESERVED_PLUGIN_IDS.has(id)) return '';
  return id;
}

export function normalizeRelativeAssetPath(rawPath: unknown): string {
  if (typeof rawPath !== 'string') throw new Error('Invalid plugin file path');
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('\\') || trimmed.includes('\0') || trimmed.startsWith('/')) {
    throw new Error(`Invalid relative plugin path: ${String(rawPath)}`);
  }
  const normalized = path.posix.normalize(trimmed).replace(/^\.\//, '');
  if (!normalized || normalized === '.' || normalized === '..' || normalized.startsWith('../')) {
    throw new Error(`Path traversal rejected: ${rawPath}`);
  }
  return normalized;
}

export function namespaceToolName(pluginId: string, rawName: string): string {
  const cleanPlugin = normalizePluginId(pluginId);
  if (!cleanPlugin) throw new Error(`Invalid plugin id: ${pluginId}`);
  const cleanRaw = rawName.trim();
  if (!RAW_TOOL_RE.test(cleanRaw)) {
    throw new Error(`Invalid tool name "${rawName}" for plugin ${cleanPlugin}`);
  }
  const slug = cleanPlugin.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const prefix = `${TOOL_NAMESPACE_PREFIX}${slug}_`;
  const candidate = (cleanRaw.startsWith(prefix) ? cleanRaw : `${prefix}${cleanRaw.toLowerCase()}`).slice(0, 67);
  if (!NAMESPACED_TOOL_RE.test(candidate)) {
    throw new Error(`Namespaced tool name "${candidate}" invalid`);
  }
  return candidate;
}

function normalizeLocalizedText(value: unknown, maxLen: number, fieldName: string, required = false): string | Record<string, string> {
  if (typeof value === 'string') {
    const s = value.trim();
    if (required && !s) throw new Error(`${fieldName} is required`);
    if (s.length > maxLen) throw new Error(`${fieldName} exceeds ${maxLen} chars`);
    return s;
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        out[k] = v.trim().slice(0, maxLen);
      }
    }
    if (required && Object.keys(out).length === 0) throw new Error(`${fieldName} is required`);
    return out;
  }
  if (required) throw new Error(`${fieldName} is required`);
  return '';
}

export function validatePluginManifest(raw: unknown): PluginManifestV1 {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Plugin manifest must be a JSON object');
  }
  const r = raw as Record<string, unknown>;
  const id = normalizePluginId(r.id);
  if (!id) throw new Error(`Invalid or reserved plugin id: ${String(r.id)}`);

  const apiVersion = r.apiVersion === undefined ? PLUGIN_API_VERSION : Number(r.apiVersion);
  if (apiVersion !== PLUGIN_API_VERSION) {
    throw new Error(`Unsupported plugin apiVersion: ${String(r.apiVersion)}`);
  }

  const version = typeof r.version === 'string' ? r.version.trim() : '';
  if (!SEMVER_RE.test(version)) {
    throw new Error(`Invalid semver plugin version: ${String(r.version)}`);
  }

  const name = normalizeLocalizedText(r.name, 120, 'manifest.name', true);
  const description = normalizeLocalizedText(r.description ?? '', 1000, 'manifest.description', false);
  const entry = normalizeRelativeAssetPath(r.entry);
  if (!/\.m?js$/i.test(entry)) {
    throw new Error('manifest.entry must point to an .mjs or .js module');
  }

  const platforms =
    Array.isArray(r.platforms) && r.platforms.length > 0
      ? r.platforms.filter((p): p is string => typeof p === 'string' && PLATFORM_SET.has(p))
      : ['darwin', 'win32', 'linux'];
  if (platforms.length === 0) throw new Error('manifest.platforms contains no supported OS');

  const rawPerms = (r.permissions && typeof r.permissions === 'object' ? r.permissions : {}) as Record<string, unknown>;
  const network: string[] = [];
  if (Array.isArray(rawPerms.network)) {
    for (const item of rawPerms.network.slice(0, 30)) {
      if (typeof item !== 'string' || !item.trim()) continue;
      const u = new URL(item.trim());
      if (u.protocol !== 'https:') throw new Error('Plugin network permission must use https:');
      if (!network.includes(u.origin)) network.push(u.origin);
    }
  }
  const fsPerm =
    rawPerms.filesystem === 'workspace' || rawPerms.filesystem === 'profile' ? rawPerms.filesystem : 'none';

  let ui: PluginManifestV1['ui'];
  if (r.ui && typeof r.ui === 'object' && !Array.isArray(r.ui)) {
    const uiObj = r.ui as Record<string, unknown>;
    ui = {
      entry: normalizeRelativeAssetPath(uiObj.entry),
      ...(uiObj.title !== undefined ? { title: normalizeLocalizedText(uiObj.title, 120, 'manifest.ui.title') } : {}),
    };
  }

  return {
    id,
    apiVersion: 1,
    version,
    name,
    description,
    entry,
    category: typeof r.category === 'string' && CATEGORY_SET.has(r.category.trim().toLowerCase())
      ? r.category.trim().toLowerCase()
      : 'other',
    tags: Array.isArray(r.tags) ? r.tags.filter((t): t is string => typeof t === 'string').slice(0, 16) : [],
    author: typeof r.author === 'string' ? r.author.trim().slice(0, 120) : 'Community',
    ...(typeof r.homepage === 'string' && /^https:\/\//i.test(r.homepage.trim())
      ? { homepage: r.homepage.trim().slice(0, 512) }
      : {}),
    ...(typeof r.license === 'string' && r.license.trim() ? { license: r.license.trim().slice(0, 64) } : {}),
    ...(typeof r.icon === 'string' && r.icon.trim() ? { icon: r.icon.trim() } : {}),
    experimental: r.experimental === true,
    platforms,
    slot: typeof r.slot === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(r.slot.trim()) ? r.slot.trim() : 'extension',
    permissions: { network, filesystem: fsPerm, shell: rawPerms.shell === true },
    ...(ui ? { ui } : {}),
    ...(Array.isArray(r.actions) ? { actions: r.actions.slice(0, 16) as PluginActionDef[] } : {}),
    ...(r.settingsSchema !== undefined ? { settingsSchema: r.settingsSchema } : {}),
  };
}

/**
 * Discovers, loads and manages RokBot v1 desktop plugins from `<profileDir>/plugins`.
 */
export class PluginHost {
  private readonly pluginsDir: string;
  private readonly loaded = new Map<string, LoadedPluginRecord>();

  constructor(pluginsDir: string) {
    this.pluginsDir = pluginsDir;
  }

  async reload(): Promise<LoadedPluginRecord[]> {
    await this.closeAll();
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(this.pluginsDir, { withFileTypes: true });
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return [];
      throw err;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const dir = path.join(this.pluginsDir, entry.name);
      try {
        const raw = await fs.readFile(path.join(dir, 'rokbot-plugin.json'), 'utf8');
        const manifest = validatePluginManifest(JSON.parse(raw));
        if (manifest.id !== entry.name) continue;
        if (!manifest.platforms.includes(process.platform)) continue;

        const realDir = await fs.realpath(dir);
        const realEntry = await fs.realpath(path.join(dir, manifest.entry));
        const rel = path.relative(realDir, realEntry);
        if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
          continue;
        }

        const mod = (await import(`${pathToFileURL(realEntry).href}?t=${Date.now()}`)) as Record<string, unknown>;
        const exported = mod.default ?? mod.plugin ?? mod.createPlugin;
        const ctx = { pluginId: manifest.id, dir: realDir, manifest };
        const instance = (typeof exported === 'function' ? await (exported as (c: unknown) => Promise<unknown>)(ctx) : exported) as Record<
          string,
          unknown
        >;
        if (!instance || typeof instance !== 'object') continue;

        if (typeof instance.setup === 'function') {
          await (instance.setup as (c: unknown) => Promise<unknown>)(ctx);
        }
        if (typeof instance.start === 'function') {
          await (instance.start as (c: unknown) => Promise<unknown>)(ctx);
        }

        const rawTools = Array.isArray(instance.tools) ? instance.tools : [];
        const tools: PluginToolDef[] = [];
        const toolMap = new Map<string, PluginToolDef>();
        for (const t of rawTools) {
          if (!t || typeof t !== 'object') continue;
          const toolObj = t as Record<string, unknown>;
          const rawName = typeof toolObj.name === 'string' ? toolObj.name.trim() : '';
          if (!rawName) continue;
          const namespacedName = namespaceToolName(manifest.id, rawName);
          const def: PluginToolDef = {
            name: rawName,
            namespacedName,
            description: typeof toolObj.description === 'string' ? toolObj.description : '',
            inputSchema:
              toolObj.inputSchema && typeof toolObj.inputSchema === 'object'
                ? (toolObj.inputSchema as Record<string, unknown>)
                : { type: 'object', properties: {} },
            run: typeof toolObj.run === 'function' ? (toolObj.run as PluginToolDef['run']) : undefined,
          };
          tools.push(def);
          toolMap.set(rawName, def);
          toolMap.set(namespacedName, def);
        }

        const record: LoadedPluginRecord = {
          id: manifest.id,
          dir: realDir,
          manifest,
          tools,
          async callTool(name: string, input: unknown): Promise<unknown> {
            const found = toolMap.get(name);
            if (found?.run) {
              return found.run(input, ctx);
            }
            if (typeof instance.callTool === 'function') {
              return (instance.callTool as (n: string, i: unknown, c: unknown) => Promise<unknown>)(name, input, ctx);
            }
            throw new Error(`Tool "${name}" not found in plugin ${manifest.id}`);
          },
          async runAction(actionId: string, payload?: unknown): Promise<unknown> {
            if (typeof instance.runAction !== 'function') {
              throw new Error(`Plugin ${manifest.id} does not implement runAction`);
            }
            return (instance.runAction as (a: string, p: unknown, c: unknown) => Promise<unknown>)(actionId, payload, ctx);
          },
          async close(): Promise<void> {
            if (typeof instance.stop === 'function') {
              await (instance.stop as () => Promise<void> | void)();
            }
            if (typeof instance.close === 'function') {
              await (instance.close as () => Promise<void> | void)();
            }
          },
        };

        this.loaded.set(manifest.id, record);
      } catch {
        // Ignore malformed plugins so one broken extension never breaks desktop boot.
      }
    }

    return Array.from(this.loaded.values());
  }

  listPublic(): Array<{
    id: string;
    version: string;
    name: string | Record<string, string>;
    description: string | Record<string, string>;
    slot: string;
    tools: Array<{ name: string; namespacedName: string; description: string; inputSchema: Record<string, unknown> }>;
    actions: PluginActionDef[];
  }> {
    return Array.from(this.loaded.values()).map((p) => ({
      id: p.id,
      version: p.manifest.version,
      name: p.manifest.name,
      description: p.manifest.description,
      slot: p.manifest.slot,
      tools: p.tools.map((t) => ({
        name: t.name,
        namespacedName: t.namespacedName,
        description: t.description,
        inputSchema: t.inputSchema,
      })),
      actions: p.manifest.actions ?? [],
    }));
  }

  async callTool(pluginId: string, tool: string, input: unknown): Promise<unknown> {
    const rec = this.loaded.get(pluginId);
    if (!rec) throw new Error(`Plugin not loaded: ${pluginId}`);
    return rec.callTool(tool, input);
  }

  async runAction(pluginId: string, actionId: string, payload?: unknown): Promise<unknown> {
    const rec = this.loaded.get(pluginId);
    if (!rec) throw new Error(`Plugin not loaded: ${pluginId}`);
    return rec.runAction(actionId, payload);
  }

  async closeAll(): Promise<void> {
    for (const rec of this.loaded.values()) {
      await rec.close().catch(() => {});
    }
    this.loaded.clear();
  }
}
