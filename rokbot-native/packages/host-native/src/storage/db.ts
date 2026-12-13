import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import {
  BOT_AVATAR_STYLE_IDS,
  derivePendingAction,
  type AgentSummary,
  type BotAvatarStyle,
  type HostSettings,
  type LastEntry,
  type ModelRoutingConfig,
  type PushMessageContent,
  type TolerantTranscriptEntry,
} from '@rokbot/protocol';
import { openSqlite } from './schema.js';
import { badRequest } from '../util/http.js';
import { uuid } from '../util/ids.js';

export type UserRole = 'admin' | 'member';

export interface UserRow {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  passwordHash: string;
  avatarDataUrl: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface DeviceRow {
  id: string;
  userId: string;
  deviceName: string;
  platform: string;
  clientKind: string;
  clientDeviceId: string;
  bundleId: string;
  appVersion: string;
  tokenHash: string;
  adminTrusted: boolean;
  pushCapable: boolean;
  pushConfig: Record<string, unknown>;
  revokedAtMs: number | null;
  createdAtMs: number;
  lastSeenAtMs: number;
}

export interface AgentRecord {
  id: string;
  ownerUserId: string;
  name: string;
  title: string;
  description: string;
  role: string;
  avatarPath: string | null;
  avatarVersion: number;
  avatarShape: string;
  avatarColor: string;
  avatarStyle?: BotAvatarStyle;
  isActive: boolean;
  isRunning: boolean;
  isComposingMessage: boolean;
  hasUnread: boolean;
  unreadCount: number;
  lastViewedAtMs: number;
  lastActivityAtMs: number;
  awaitingUserResponse: unknown | null;
  activeProgress: Record<string, unknown> | null;
  notificationsEnabled: boolean;
  notifyOnUpdatesEnabled: boolean;
  isHiddenFromSidebar: boolean;
  origin: string;
  isGroup: boolean;
  voice: Record<string, unknown>;
  createdAtMs: number;
  updatedAtMs: number;
}

export const DEFAULT_HOST_SETTINGS: HostSettings = {
  notifications: { isEnabled: true },
  mcpCustomInstructions: {},
  mcpCustomInstructionsByServerId: {},
  mcpDisabledToolsByServerId: {},
  mcpHeldAccountScopes: [],
  mcpBoxServers: [],
  autoReviewInstructions: { isEnabled: false, allowInstructions: [], blockInstructions: [] },
  localToolPermission: 'ask',
  webauthnProxyEnabled: true,
  pinnedAgentIds: [],
  sidebarSections: [],
  userTimeZone: 'Asia/Shanghai',
  userTimeZoneOverride: false,
  hasSeenOnboarding: true,
  publicCanvasSharingEnabled: true,
  defaultBotAvatarStyle: 'orb',
};

export const USER_SCOPED_SETTING_KEYS = new Set<string>([
  'pinnedAgentIds',
  'sidebarSections',
  'userTimeZone',
  'userTimeZoneOverride',
  'notifications',
]);

const OFF_CHAT_PREFIXES = ['voice:', 'meeting:', 'meeting-request:'];

function isChatEntry(entry: TolerantTranscriptEntry): boolean {
  if (!entry || typeof entry !== 'object') return false;
  if ((entry as { branched?: boolean }).branched === true) return false;
  if (entry.kind === 'message') {
    const ch = (entry as { channel?: string }).channel;
    if (typeof ch === 'string' && OFF_CHAT_PREFIXES.some((p) => ch.startsWith(p))) return false;
    if ((entry as { fromAgent?: unknown }).fromAgent) return false;
    return true;
  }
  return entry.kind === 'send-message' || entry.kind === 'user-attachment';
}

function extensionToKind(name: string, mime?: string): string {
  const m = (mime ?? '').toLowerCase();
  const ext = path.extname(name).toLowerCase().replace(/^\./, '');
  if (m.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
  if (m.startsWith('video/') || ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', 'mpeg', 'mpg', 'ogv'].includes(ext)) return 'video';
  if (m.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac'].includes(ext)) return 'audio';
  if (ext === 'pdf' || m === 'application/pdf') return 'pdf';
  if (['md', 'markdown'].includes(ext)) return 'markdown';
  if (ext === 'csv' || ext === 'tsv') return 'table';
  if (ext === 'json') return 'json';
  if (['txt', 'log'].includes(ext) || m.startsWith('text/')) return 'text';
  if (['doc', 'docx', 'rtf', 'odt'].includes(ext)) return 'document';
  if (['zip', 'tar', 'gz', 'tgz', '7z', 'rar'].includes(ext)) return 'archive';
  return 'file';
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface SidebarSectionEntry {
  id: string;
  name: string;
  agentIds: string[];
  collapsed?: boolean;
}

export function normalizeSidebarSections(raw: unknown): SidebarSectionEntry[] {
  if (!Array.isArray(raw)) {
    throw badRequest('sidebarSections must be an array');
  }
  const seenIds = new Set<string>();
  const result: SidebarSectionEntry[] = [];
  for (let i = 0; i < raw.length && result.length < 64; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw badRequest(`sidebarSections[${i}] must be an object`);
    }
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!id || id.length > 80) {
      throw badRequest(`sidebarSections[${i}].id must be a non-empty string (<= 80 chars)`);
    }
    if (!name || name.length > 120) {
      throw badRequest(`sidebarSections[${i}].name must be a non-empty string (<= 120 chars)`);
    }
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    if (obj.agentIds !== undefined && !Array.isArray(obj.agentIds)) {
      throw badRequest(`sidebarSections[${i}].agentIds must be an array of strings`);
    }
    const agentIds: string[] = [];
    const seenAgents = new Set<string>();
    if (Array.isArray(obj.agentIds)) {
      for (const a of obj.agentIds) {
        if (typeof a !== 'string') continue;
        const trimmed = a.trim();
        if (trimmed && !seenAgents.has(trimmed)) {
          seenAgents.add(trimmed);
          agentIds.push(trimmed);
        }
      }
    }
    const entry: SidebarSectionEntry = { id, name, agentIds };
    if (typeof obj.collapsed === 'boolean') {
      entry.collapsed = obj.collapsed;
    }
    result.push(entry);
  }
  return result;
}

export function normalizeAvatarStyle(raw: string | null | undefined): BotAvatarStyle {
  if (raw && (BOT_AVATAR_STYLE_IDS as readonly string[]).includes(raw)) {
    return raw as BotAvatarStyle;
  }
  return 'orb';
}

export class HostDatabase {
  readonly db: Database.Database;
  readonly dataDir: string;
  readonly dbPath: string;
  readonly agentsDir: string;

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.agentsDir = path.join(this.dataDir, 'agents');
    fs.mkdirSync(this.agentsDir, { recursive: true });
    this.dbPath = path.join(this.dataDir, 'host.db');
    this.db = openSqlite(this.dbPath);
    this.seedDefaults();
  }

  close(): void {
    this.db.close();
  }

  private seedDefaults(): void {
    const now = Date.now();
    const existingSettings = this.db.prepare('SELECT scope FROM host_settings WHERE scope = ?').get('global');
    if (!existingSettings) {
      this.db
        .prepare('INSERT INTO host_settings (scope, settings_json, updated_at_ms) VALUES (?, ?, ?)')
        .run('global', JSON.stringify(DEFAULT_HOST_SETTINGS), now);
    }

    const existingModel = this.db.prepare('SELECT id FROM model_config WHERE id = 1').get();
    if (!existingModel) {
      const defaultModelCfg: ModelRoutingConfig = {
        version: 1,
        providers: [
          {
            id: 'prov-demo',
            name: 'Built-in Demo Provider',
            apiFormat: 'openai',
            baseUrl: 'demo://local',
          },
        ],
        profiles: [
          {
            id: 'prof-demo',
            name: 'Demo Model',
            providerId: 'prov-demo',
            model: 'rokbot-demo-1',
            efforts: ['default', 'low', 'medium', 'high'],
            contextWindowTokens: 128_000,
            summaryThresholdTokens: 96_000,
          },
        ],
        defaultRoute: {
          profileId: 'prof-demo',
          effort: 'default',
          fallbacks: [],
        },
        botRoutes: {},
        scenarioRoutes: {},
      };
      this.db
        .prepare(
          'INSERT INTO model_config (id, config_json, revision, reload_status, updated_at_iso) VALUES (1, ?, 1, ?, ?)',
        )
        .run(JSON.stringify(defaultModelCfg), 'ok', new Date(now).toISOString());
    }

    const existingSuggestions = this.db.prepare('SELECT scope FROM host_settings WHERE scope = ?').get('suggestions');
    if (!existingSuggestions) {
      this.db
        .prepare('INSERT INTO host_settings (scope, settings_json, updated_at_ms) VALUES (?, ?, ?)')
        .run(
          'suggestions',
          JSON.stringify({
            enabled: true,
            aiEnabled: true,
            completionEnabled: true,
            learningEnabled: true,
            localCompletionEnabled: true,
            quickPhrases: [
              { id: 'qp-1', text: 'Summarize our status' },
              { id: 'qp-2', text: 'Run checks and report' },
            ],
            updatedAt: new Date(now).toISOString(),
          }),
          now,
        );
    }

    const existingCua = this.db.prepare('SELECT id FROM plugins WHERE id = ?').get('cua-driver');
    if (!existingCua) {
      this.db
        .prepare(
          `INSERT INTO plugins (
             id, machine_id, name, description, icon, category, version,
             experimental, third_party, removable, enabled, available, running,
             has_ui, ui_json, capabilities_json, created_at_ms
           ) VALUES (?, 'local', ?, ?, 'monitor', 'automation', '1.0.0', 0, 0, 0, 1, 1, 1, 0, NULL, ?, ?)`,
        )
        .run(
          'cua-driver',
          'CUA 图形驱动 / CUA GUI Driver',
          'Built-in cleanroom Desktop CUA GUI automation, screen capture, input, and accessibility driver',
          JSON.stringify(['cua', 'screen', 'input', 'accessibility']),
          now,
        );
    }
  }

  /* -------------------------------- Users -------------------------------- */

  countUsers(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number };
    return row.c;
  }

  hasAdminUser(): boolean {
    const row = this.db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'").get() as { c: number };
    return row.c > 0;
  }

  getUserById(id: string): UserRow | null {
    const r = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? this.mapUser(r) : null;
  }

  getUserByUsername(username: string): UserRow | null {
    const r = this.db.prepare('SELECT * FROM users WHERE username = ?').get(username) as Record<string, unknown> | undefined;
    return r ? this.mapUser(r) : null;
  }

  getFirstAdminUser(): UserRow | null {
    const r = this.db
      .prepare("SELECT * FROM users WHERE role = 'admin' ORDER BY created_at_ms ASC LIMIT 1")
      .get() as Record<string, unknown> | undefined;
    return r ? this.mapUser(r) : null;
  }

  listUsers(): UserRow[] {
    const rows = this.db.prepare('SELECT * FROM users ORDER BY created_at_ms ASC').all() as Record<string, unknown>[];
    return rows.map((r) => this.mapUser(r));
  }

  insertUser(user: UserRow): void {
    this.db
      .prepare(
        `INSERT INTO users (id, username, display_name, role, password_hash, avatar_data_url, created_at_ms, updated_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        user.id,
        user.username,
        user.displayName,
        user.role,
        user.passwordHash,
        user.avatarDataUrl,
        user.createdAtMs,
        user.updatedAtMs,
      );
  }

  updateUserProfile(userId: string, patch: { displayName?: string; avatarDataUrl?: string | null }): UserRow | null {
    const u = this.getUserById(userId);
    if (!u) return null;
    const now = Date.now();
    const displayName = patch.displayName !== undefined ? patch.displayName : u.displayName;
    const avatarDataUrl = patch.avatarDataUrl !== undefined ? patch.avatarDataUrl : u.avatarDataUrl;
    this.db
      .prepare('UPDATE users SET display_name = ?, avatar_data_url = ?, updated_at_ms = ? WHERE id = ?')
      .run(displayName, avatarDataUrl, now, userId);
    return this.getUserById(userId);
  }

  updateUserPassword(userId: string, passwordHash: string): void {
    this.db
      .prepare('UPDATE users SET password_hash = ?, updated_at_ms = ? WHERE id = ?')
      .run(passwordHash, Date.now(), userId);
  }

  updateUserAdmin(userId: string, patch: { displayName?: string; role?: UserRole }): UserRow | null {
    const u = this.getUserById(userId);
    if (!u) return null;
    const nextDisplay = patch.displayName !== undefined ? patch.displayName : u.displayName;
    const nextRole = patch.role !== undefined ? patch.role : u.role;
    this.db
      .prepare('UPDATE users SET display_name = ?, role = ?, updated_at_ms = ? WHERE id = ?')
      .run(nextDisplay, nextRole, Date.now(), userId);
    return this.getUserById(userId);
  }

  deleteUser(userId: string): boolean {
    const res = this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    return res.changes > 0;
  }

  private mapUser(r: Record<string, unknown>): UserRow {
    return {
      id: String(r.id),
      username: String(r.username),
      displayName: String(r.display_name),
      role: r.role as UserRole,
      passwordHash: String(r.password_hash),
      avatarDataUrl: typeof r.avatar_data_url === 'string' ? r.avatar_data_url : null,
      createdAtMs: Number(r.created_at_ms),
      updatedAtMs: Number(r.updated_at_ms),
    };
  }

  /* ------------------------------- Devices ------------------------------- */

  countActiveDevices(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS c FROM devices WHERE revoked_at_ms IS NULL').get() as { c: number };
    return row.c;
  }

  getDeviceByTokenHash(tokenHash: string): DeviceRow | null {
    const r = this.db
      .prepare('SELECT * FROM devices WHERE token_hash = ? AND revoked_at_ms IS NULL')
      .get(tokenHash) as Record<string, unknown> | undefined;
    return r ? this.mapDevice(r) : null;
  }

  getDeviceById(id: string): DeviceRow | null {
    const r = this.db.prepare('SELECT * FROM devices WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? this.mapDevice(r) : null;
  }

  findDeviceByInstall(platform: string, clientDeviceId: string, userId: string): DeviceRow | null {
    const r = this.db
      .prepare('SELECT * FROM devices WHERE platform = ? AND client_device_id = ? AND user_id = ?')
      .get(platform, clientDeviceId, userId) as Record<string, unknown> | undefined;
    return r ? this.mapDevice(r) : null;
  }

  upsertDevice(dev: DeviceRow): void {
    const existing = this.getDeviceById(dev.id);
    if (existing) {
      this.db
        .prepare(
          `UPDATE devices
           SET device_name = ?, client_kind = ?, bundle_id = ?, app_version = ?, token_hash = ?,
               admin_trusted = ?, push_capable = ?, push_config_json = ?, revoked_at_ms = NULL, last_seen_at_ms = ?
           WHERE id = ?`,
        )
        .run(
          dev.deviceName,
          dev.clientKind,
          dev.bundleId,
          dev.appVersion,
          dev.tokenHash,
          dev.adminTrusted ? 1 : 0,
          dev.pushCapable ? 1 : 0,
          JSON.stringify(dev.pushConfig),
          dev.lastSeenAtMs,
          dev.id,
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO devices
           (id, user_id, device_name, platform, client_kind, client_device_id, bundle_id, app_version, token_hash,
            admin_trusted, push_capable, push_config_json, revoked_at_ms, created_at_ms, last_seen_at_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
        )
        .run(
          dev.id,
          dev.userId,
          dev.deviceName,
          dev.platform,
          dev.clientKind,
          dev.clientDeviceId,
          dev.bundleId,
          dev.appVersion,
          dev.tokenHash,
          dev.adminTrusted ? 1 : 0,
          dev.pushCapable ? 1 : 0,
          JSON.stringify(dev.pushConfig),
          dev.createdAtMs,
          dev.lastSeenAtMs,
        );
    }
  }

  touchDevice(deviceId: string): void {
    this.db.prepare('UPDATE devices SET last_seen_at_ms = ? WHERE id = ?').run(Date.now(), deviceId);
  }

  revokeDevice(deviceId: string): void {
    this.db.prepare('UPDATE devices SET revoked_at_ms = ? WHERE id = ?').run(Date.now(), deviceId);
  }

  listDevices(userId?: string): DeviceRow[] {
    const rows = userId
      ? (this.db.prepare('SELECT * FROM devices WHERE user_id = ? ORDER BY created_at_ms DESC').all(userId) as Record<string, unknown>[])
      : (this.db.prepare('SELECT * FROM devices ORDER BY created_at_ms DESC').all() as Record<string, unknown>[]);
    return rows.map((r) => this.mapDevice(r));
  }

  private mapDevice(r: Record<string, unknown>): DeviceRow {
    return {
      id: String(r.id),
      userId: String(r.user_id),
      deviceName: String(r.device_name),
      platform: String(r.platform),
      clientKind: String(r.client_kind),
      clientDeviceId: String(r.client_device_id),
      bundleId: String(r.bundle_id ?? ''),
      appVersion: String(r.app_version ?? ''),
      tokenHash: String(r.token_hash),
      adminTrusted: Boolean(r.admin_trusted),
      pushCapable: Boolean(r.push_capable),
      pushConfig: safeJsonParse(String(r.push_config_json ?? '{}'), { provider: 'none' }),
      revokedAtMs: r.revoked_at_ms !== null && r.revoked_at_ms !== undefined ? Number(r.revoked_at_ms) : null,
      createdAtMs: Number(r.created_at_ms),
      lastSeenAtMs: Number(r.last_seen_at_ms),
    };
  }

  /* -------------------------------- Agents ------------------------------- */

  getAgentRecord(id: string): AgentRecord | null {
    const r = this.db.prepare('SELECT * FROM agents WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? this.mapAgentRecord(r) : null;
  }

  listAgentRecordsForUser(userId: string, role: UserRole): AgentRecord[] {
    const rows =
      role === 'admin'
        ? (this.db.prepare('SELECT * FROM agents ORDER BY updated_at_ms DESC').all() as Record<string, unknown>[])
        : (this.db
            .prepare('SELECT * FROM agents WHERE owner_user_id = ? ORDER BY updated_at_ms DESC')
            .all(userId) as Record<string, unknown>[]);
    return rows.map((r) => this.mapAgentRecord(r));
  }

  canUserAccessAgent(userId: string, role: UserRole, agentId: string): AgentRecord | null {
    const rec = this.getAgentRecord(agentId);
    if (!rec) return null;
    if (role !== 'admin' && rec.ownerUserId !== userId) return null;
    return rec;
  }

  insertAgent(rec: AgentRecord, memberIds: string[] = []): void {
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO agents (
             id, owner_user_id, name, title, description, role,
             avatar_path, avatar_version, avatar_shape, avatar_color, avatar_style,
             is_active, is_running, is_composing_message, has_unread, unread_count,
             last_viewed_at_ms, last_activity_at_ms, awaiting_user_response_json, active_progress_json,
             notifications_enabled, notify_on_updates_enabled, is_hidden_from_sidebar, origin, is_group,
             voice_json, created_at_ms, updated_at_ms
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          rec.id,
          rec.ownerUserId,
          rec.name,
          rec.title,
          rec.description,
          rec.role,
          rec.avatarPath,
          rec.avatarVersion,
          rec.avatarShape,
          rec.avatarColor,
          normalizeAvatarStyle(rec.avatarStyle),
          rec.isActive ? 1 : 0,
          rec.isRunning ? 1 : 0,
          rec.isComposingMessage ? 1 : 0,
          rec.hasUnread ? 1 : 0,
          rec.unreadCount,
          rec.lastViewedAtMs,
          rec.lastActivityAtMs,
          rec.awaitingUserResponse === null ? null : JSON.stringify(rec.awaitingUserResponse),
          rec.activeProgress === null ? null : JSON.stringify(rec.activeProgress),
          rec.notificationsEnabled ? 1 : 0,
          rec.notifyOnUpdatesEnabled ? 1 : 0,
          rec.isHiddenFromSidebar ? 1 : 0,
          rec.origin,
          rec.isGroup ? 1 : 0,
          JSON.stringify(rec.voice),
          rec.createdAtMs,
          rec.updatedAtMs,
        );
      if (memberIds.length > 0) {
        const ins = this.db.prepare('INSERT INTO group_members (group_id, member_agent_id, position) VALUES (?, ?, ?)');
        memberIds.forEach((m, idx) => ins.run(rec.id, m, idx));
      }
    });
    tx();
  }

  updateAgentFields(id: string, patch: Partial<AgentRecord>): AgentRecord | null {
    const cur = this.getAgentRecord(id);
    if (!cur) return null;
    const next: AgentRecord = {
      ...cur,
      ...patch,
      updatedAtMs: patch.updatedAtMs ?? Date.now(),
    };
    this.db
      .prepare(
        `UPDATE agents SET
           name = ?, title = ?, description = ?, role = ?,
           avatar_path = ?, avatar_version = ?, avatar_shape = ?, avatar_color = ?, avatar_style = ?,
           is_active = ?, is_running = ?, is_composing_message = ?,
           has_unread = ?, unread_count = ?, last_viewed_at_ms = ?, last_activity_at_ms = ?,
           awaiting_user_response_json = ?, active_progress_json = ?,
           notifications_enabled = ?, notify_on_updates_enabled = ?,
           is_hidden_from_sidebar = ?, voice_json = ?, updated_at_ms = ?
         WHERE id = ?`,
      )
      .run(
        next.name,
        next.title,
        next.description,
        next.role,
        next.avatarPath,
        next.avatarVersion,
        next.avatarShape,
        next.avatarColor,
        normalizeAvatarStyle(next.avatarStyle),
        next.isActive ? 1 : 0,
        next.isRunning ? 1 : 0,
        next.isComposingMessage ? 1 : 0,
        next.hasUnread ? 1 : 0,
        next.unreadCount,
        next.lastViewedAtMs,
        next.lastActivityAtMs,
        next.awaitingUserResponse === null ? null : JSON.stringify(next.awaitingUserResponse),
        next.activeProgress === null ? null : JSON.stringify(next.activeProgress),
        next.notificationsEnabled ? 1 : 0,
        next.notifyOnUpdatesEnabled ? 1 : 0,
        next.isHiddenFromSidebar ? 1 : 0,
        JSON.stringify(next.voice),
        next.updatedAtMs,
        id,
      );
    return this.getAgentRecord(id);
  }

  setActiveAgent(id: string): void {
    const tx = this.db.transaction(() => {
      this.db.prepare('UPDATE agents SET is_active = 0').run();
      this.db.prepare('UPDATE agents SET is_active = 1 WHERE id = ?').run(id);
    });
    tx();
  }

  deleteAgents(ids: string[]): string[] {
    const deleted: string[] = [];
    const tx = this.db.transaction(() => {
      const del = this.db.prepare('DELETE FROM agents WHERE id = ?');
      for (const id of ids) {
        const res = del.run(id);
        if (res.changes > 0) deleted.push(id);
      }
    });
    tx();
    return deleted;
  }

  getGroupMemberIds(groupId: string): string[] {
    const rows = this.db
      .prepare('SELECT member_agent_id FROM group_members WHERE group_id = ? ORDER BY position ASC')
      .all(groupId) as { member_agent_id: string }[];
    return rows.map((r) => r.member_agent_id);
  }

  setGroupMembers(groupId: string, memberIds: string[]): void {
    const tx = this.db.transaction(() => {
      this.db.prepare('DELETE FROM group_members WHERE group_id = ?').run(groupId);
      const ins = this.db.prepare('INSERT INTO group_members (group_id, member_agent_id, position) VALUES (?, ?, ?)');
      memberIds.forEach((m, idx) => ins.run(groupId, m, idx));
      this.db.prepare('UPDATE agents SET updated_at_ms = ? WHERE id = ?').run(Date.now(), groupId);
    });
    tx();
  }

  toAgentSummary(rec: AgentRecord, slimAvatar = false): AgentSummary {
    const tail = this.getTranscriptTail(rec.id, undefined, 48).entries;
    const chatEntries = tail.filter(isChatEntry);
    const newestChat = chatEntries.length > 0 ? chatEntries[chatEntries.length - 1]! : null;
    const newestAny = tail.length > 0 ? tail[tail.length - 1]! : null;

    let lastEntry: LastEntry | null = null;
    let lastMessageId: string | null = null;
    let lastMessagePreview: string | null = null;
    let lastMessageAuthorId: string | null = null;
    let lastMessageAt: number | null = null;

    if (newestChat) {
      lastMessageAt = newestChat.timestampMs ?? null;
      lastMessageId = newestChat.id ?? null;
      const author = (newestChat as { author?: { id?: string } }).author;
      lastMessageAuthorId = typeof author?.id === 'string' && author.id.length > 0 ? author.id : null;

      if (newestChat.kind === 'message') {
        const text = String((newestChat as { content?: string }).content ?? '');
        lastEntry = { kind: 'text', text };
        lastMessagePreview = text.slice(0, 200);
      } else if (newestChat.kind === 'send-message') {
        const msg = (newestChat as { message?: Record<string, unknown> }).message ?? {};
        const msgType = String(msg.type ?? 'text');
        const atts = Array.isArray(msg.attachments) ? (msg.attachments as Record<string, unknown>[]) : [];
        if (msgType === 'image' || atts.length > 0) {
          const counts = new Map<string, number>();
          for (const a of atts) {
            const k = String(a.kind ?? extensionToKind(String(a.fileName ?? ''), String(a.mimeType ?? '')));
            counts.set(k, (counts.get(k) ?? 0) + 1);
          }
          if (counts.size === 0) counts.set('image', 1);
          const kinds = [...counts.entries()].map(([kind, count]) => ({ kind, count }));
          const total = kinds.reduce((acc, k) => acc + k.count, 0);
          lastEntry = { kind: 'attachment', count: total, kinds };
          lastMessagePreview = String(msg.content ?? msg.caption ?? `[${kinds[0]?.kind ?? 'attachment'}]`);
        } else {
          const text = String(msg.content ?? msg.text ?? msg.title ?? '');
          lastEntry = { kind: 'text', text };
          lastMessagePreview = text.slice(0, 200);
        }
      } else if (newestChat.kind === 'user-attachment') {
        const fileName = String((newestChat as { file_name?: string }).file_name ?? 'file');
        const mime = (newestChat as { mimeType?: string }).mimeType;
        const k = extensionToKind(fileName, mime);
        lastEntry = { kind: 'attachment', count: 1, kinds: [{ kind: k, count: 1 }] };
        lastMessagePreview = `[${k}] ${fileName}`;
      }
    }

    const sendMessages = tail.filter((e) => e.kind === 'send-message');
    let pushMessageContent: PushMessageContent | null = null;
    if (sendMessages.length >= 2) {
      const pred = sendMessages[sendMessages.length - 2]!;
      const latest = sendMessages[sendMessages.length - 1]! as Record<string, unknown>;
      pushMessageContent = {
        v: 1,
        predecessorMessageId: pred.id ?? '',
        message: {
          kind: 'send-message',
          id: String(latest.id),
          message: (latest.message as Record<string, unknown>) ?? { type: 'text', content: '' },
          ...(latest.author ? { author: latest.author as { id: string; name: string; kind?: string } } : {}),
          ...(typeof latest.replyTo === 'string' ? { replyTo: latest.replyTo } : {}),
          ...(typeof latest.batchId === 'string' ? { batchId: latest.batchId } : {}),
          timestampMs: Number(latest.timestampMs),
        },
      };
    }

    let avatarDataUrl: string | null = null;
    const hasAvatarFile = Boolean(rec.avatarPath && fs.existsSync(rec.avatarPath));
    if (!slimAvatar && hasAvatarFile && rec.avatarPath) {
      const b64 = fs.readFileSync(rec.avatarPath).toString('base64');
      avatarDataUrl = `data:image/png;base64,${b64}`;
    }

    const pendingAction = derivePendingAction(tail, Date.now());
    const memberIds = rec.isGroup ? this.getGroupMemberIds(rec.id) : [];

    return {
      id: rec.id,
      name: rec.name,
      title: rec.title,
      description: rec.description,
      role: rec.role,
      avatarDataUrl,
      avatarUrl: hasAvatarFile ? `/avatars/${rec.id}?v=${rec.avatarVersion}` : null,
      avatarVersion: rec.avatarVersion,
      avatarShape: rec.avatarShape,
      avatarColor: rec.avatarColor,
      avatarStyle: normalizeAvatarStyle(rec.avatarStyle),
      createdAt: rec.createdAtMs,
      createdAtMs: rec.createdAtMs,
      updatedAt: rec.updatedAtMs,
      updatedAtMs: rec.updatedAtMs,
      isActive: rec.isActive,
      isRunning: rec.isRunning,
      isComposingMessage: rec.isComposingMessage,
      lastEntry,
      lastMessageId,
      lastMessagePreview,
      lastMessagePreviewSource: null,
      lastMessageAuthorId,
      lastMessageAt,
      pushMessageContent,
      newestEntryId: newestAny?.id ?? null,
      hasUnread: rec.hasUnread,
      unreadCount: rec.unreadCount,
      lastViewedAt: rec.lastViewedAtMs,
      lastActivityAt: rec.lastActivityAtMs || rec.updatedAtMs,
      awaitingUserResponse: rec.awaitingUserResponse,
      pendingAction,
      activeProgress: rec.activeProgress,
      notificationsEnabled: rec.notificationsEnabled,
      notifyOnUpdatesEnabled: rec.notifyOnUpdatesEnabled,
      isHiddenFromSidebar: rec.isHiddenFromSidebar,
      origin: rec.origin,
      isGroup: rec.isGroup,
      memberIds,
    };
  }

  private mapAgentRecord(r: Record<string, unknown>): AgentRecord {
    return {
      id: String(r.id),
      ownerUserId: String(r.owner_user_id),
      name: String(r.name),
      title: String(r.title ?? ''),
      description: String(r.description ?? ''),
      role: String(r.role ?? 'assistant'),
      avatarPath: typeof r.avatar_path === 'string' ? r.avatar_path : null,
      avatarVersion: Number(r.avatar_version ?? 1),
      avatarShape: String(r.avatar_shape ?? 'circle'),
      avatarColor: String(r.avatar_color ?? 'blue'),
      avatarStyle: normalizeAvatarStyle(typeof r.avatar_style === 'string' ? r.avatar_style : undefined),
      isActive: Boolean(r.is_active),
      isRunning: Boolean(r.is_running),
      isComposingMessage: Boolean(r.is_composing_message),
      hasUnread: Boolean(r.has_unread),
      unreadCount: Number(r.unread_count ?? 0),
      lastViewedAtMs: Number(r.last_viewed_at_ms ?? 0),
      lastActivityAtMs: Number(r.last_activity_at_ms ?? 0),
      awaitingUserResponse: r.awaiting_user_response_json
        ? safeJsonParse(String(r.awaiting_user_response_json), null)
        : null,
      activeProgress: r.active_progress_json
        ? safeJsonParse(String(r.active_progress_json), null)
        : null,
      notificationsEnabled: Boolean(r.notifications_enabled),
      notifyOnUpdatesEnabled: Boolean(r.notify_on_updates_enabled),
      isHiddenFromSidebar: Boolean(r.is_hidden_from_sidebar),
      origin: String(r.origin ?? 'user'),
      isGroup: Boolean(r.is_group),
      voice: safeJsonParse(String(r.voice_json ?? '{}'), {}),
      createdAtMs: Number(r.created_at_ms),
      updatedAtMs: Number(r.updated_at_ms),
    };
  }

  /* ------------------------------ Transcript ----------------------------- */

  nextSeq(agentId: string): number {
    const row = this.db
      .prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM transcript_entries WHERE agent_id = ?')
      .get(agentId) as { m: number };
    return row.m + 1;
  }

  appendTranscriptEntry(agentId: string, entry: TolerantTranscriptEntry): TolerantTranscriptEntry {
    const tx = this.db.transaction(() => {
      const seq = typeof entry.seq === 'number' && entry.seq > 0 ? entry.seq : this.nextSeq(agentId);
      const ts = typeof entry.timestampMs === 'number' ? entry.timestampMs : Date.now();
      const id = typeof entry.id === 'string' && entry.id.length > 0 ? entry.id : uuid();
      const full = { ...entry, id, seq, timestampMs: ts } as TolerantTranscriptEntry;
      this.db
        .prepare(
          `INSERT INTO transcript_entries
           (id, agent_id, seq, kind, timestamp_ms, branched, client_nonce, batch_id, request_id, reply_to, payload_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          agentId,
          seq,
          full.kind,
          ts,
          (full as { branched?: boolean }).branched ? 1 : 0,
          (full as { clientNonce?: string }).clientNonce ?? null,
          (full as { batchId?: string }).batchId ?? null,
          (full as { requestId?: string }).requestId ?? null,
          (full as { replyTo?: string }).replyTo ?? null,
          JSON.stringify(full),
        );
      return full;
    });
    return tx();
  }

  updateTranscriptEntry(agentId: string, entry: TolerantTranscriptEntry): TolerantTranscriptEntry {
    const id = String(entry.id);
    const existing = this.getTranscriptEntry(agentId, id);
    const seq = typeof entry.seq === 'number' ? entry.seq : existing?.seq ?? this.nextSeq(agentId);
    const ts = typeof entry.timestampMs === 'number' ? entry.timestampMs : existing?.timestampMs ?? Date.now();
    const full = { ...entry, id, seq, timestampMs: ts } as TolerantTranscriptEntry;
    this.db
      .prepare(
        `INSERT INTO transcript_entries
           (id, agent_id, seq, kind, timestamp_ms, branched, client_nonce, batch_id, request_id, reply_to, payload_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(agent_id, id) DO UPDATE SET
           kind = excluded.kind,
           branched = excluded.branched,
           payload_json = excluded.payload_json`,
      )
      .run(
        id,
        agentId,
        seq,
        full.kind,
        ts,
        (full as { branched?: boolean }).branched ? 1 : 0,
        (full as { clientNonce?: string }).clientNonce ?? null,
        (full as { batchId?: string }).batchId ?? null,
        (full as { requestId?: string }).requestId ?? null,
        (full as { replyTo?: string }).replyTo ?? null,
        JSON.stringify(full),
      );
    return full;
  }

  getTranscriptEntry(agentId: string, entryId: string): TolerantTranscriptEntry | null {
    const r = this.db
      .prepare('SELECT payload_json FROM transcript_entries WHERE agent_id = ? AND id = ?')
      .get(agentId, entryId) as { payload_json: string } | undefined;
    return r ? safeJsonParse<TolerantTranscriptEntry | null>(r.payload_json, null) : null;
  }

  getTranscriptTail(
    agentId: string,
    beforeSeq?: number,
    limit = 500,
  ): { entries: TolerantTranscriptEntry[]; nextBeforeSeq?: number } {
    const capped = Math.max(1, Math.min(5000, limit));
    const rows =
      beforeSeq !== undefined
        ? (this.db
            .prepare(
              'SELECT seq, payload_json FROM transcript_entries WHERE agent_id = ? AND seq < ? ORDER BY seq DESC LIMIT ?',
            )
            .all(agentId, beforeSeq, capped + 1) as { seq: number; payload_json: string }[])
        : (this.db
            .prepare(
              'SELECT seq, payload_json FROM transcript_entries WHERE agent_id = ? ORDER BY seq DESC LIMIT ?',
            )
            .all(agentId, capped + 1) as { seq: number; payload_json: string }[]);

    const hasMore = rows.length > capped;
    const sliced = hasMore ? rows.slice(0, capped) : rows;
    sliced.reverse(); // ascending by seq
    const entries = sliced.map((r) => JSON.parse(r.payload_json) as TolerantTranscriptEntry);
    const nextBeforeSeq = hasMore && entries.length > 0 ? entries[0]!.seq : undefined;
    return nextBeforeSeq !== undefined ? { entries, nextBeforeSeq } : { entries };
  }

  deleteTranscriptEntries(agentId: string, ids: string[]): string[] {
    const deleted: string[] = [];
    const tx = this.db.transaction(() => {
      const del = this.db.prepare('DELETE FROM transcript_entries WHERE agent_id = ? AND id = ?');
      for (const id of ids) {
        const res = del.run(agentId, id);
        if (res.changes > 0) deleted.push(id);
      }
    });
    tx();
    return deleted;
  }

  countTranscriptEntries(agentId: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS c FROM transcript_entries WHERE agent_id = ?')
      .get(agentId) as { c: number };
    return row.c;
  }

  markBranchedAfter(agentId: string, toEntryId: string): boolean {
    const target = this.getTranscriptEntry(agentId, toEntryId);
    if (!target || typeof target.seq !== 'number') return false;
    const rows = this.db
      .prepare('SELECT id, payload_json FROM transcript_entries WHERE agent_id = ? AND seq > ?')
      .all(agentId, target.seq) as { id: string; payload_json: string }[];
    const tx = this.db.transaction(() => {
      const upd = this.db.prepare(
        'UPDATE transcript_entries SET branched = 1, payload_json = ? WHERE agent_id = ? AND id = ?',
      );
      for (const r of rows) {
        const obj = JSON.parse(r.payload_json) as Record<string, unknown>;
        obj.branched = true;
        upd.run(JSON.stringify(obj), agentId, r.id);
      }
    });
    tx();
    return true;
  }

  clearTranscript(agentId: string): void {
    this.db.prepare('DELETE FROM transcript_entries WHERE agent_id = ?').run(agentId);
  }

  /* ---------------------------- Host Settings ---------------------------- */

  getHostSettings(userId: string): HostSettings {
    const globalRow = this.db
      .prepare('SELECT settings_json FROM host_settings WHERE scope = ?')
      .get('global') as { settings_json: string } | undefined;
    const globalSettings = safeJsonParse<Record<string, unknown>>(globalRow?.settings_json, { ...DEFAULT_HOST_SETTINGS });

    const userRow = this.db
      .prepare('SELECT settings_json FROM host_settings WHERE scope = ?')
      .get(`user:${userId}`) as { settings_json: string } | undefined;
    const userSettings = safeJsonParse<Record<string, unknown>>(userRow?.settings_json, {});

    const merged = {
      ...DEFAULT_HOST_SETTINGS,
      ...globalSettings,
      ...userSettings,
    } as HostSettings;
    if (!Array.isArray(merged.sidebarSections)) {
      merged.sidebarSections = [];
    }
    return merged;
  }

  setHostSettings(userId: string, role: UserRole, patch: Record<string, unknown>): { settings: HostSettings; fields: string[] } {
    const now = Date.now();
    const fields: string[] = [];

    const globalRow = this.db
      .prepare('SELECT settings_json FROM host_settings WHERE scope = ?')
      .get('global') as { settings_json: string } | undefined;
    const globalSettings = safeJsonParse<Record<string, unknown>>(globalRow?.settings_json, { ...DEFAULT_HOST_SETTINGS });

    const userRow = this.db
      .prepare('SELECT settings_json FROM host_settings WHERE scope = ?')
      .get(`user:${userId}`) as { settings_json: string } | undefined;
    const userSettings = safeJsonParse<Record<string, unknown>>(userRow?.settings_json, {});

    let globalDirty = false;
    let userDirty = false;

    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      if (USER_SCOPED_SETTING_KEYS.has(k)) {
        userSettings[k] = k === 'sidebarSections' ? normalizeSidebarSections(v) : v;
        userDirty = true;
        fields.push(k);
      } else if (role === 'admin') {
        globalSettings[k] = v;
        globalDirty = true;
        fields.push(k);
      }
    }

    if (globalDirty) {
      this.db
        .prepare(
          'INSERT INTO host_settings (scope, settings_json, updated_at_ms) VALUES (?, ?, ?) ON CONFLICT(scope) DO UPDATE SET settings_json = excluded.settings_json, updated_at_ms = excluded.updated_at_ms',
        )
        .run('global', JSON.stringify(globalSettings), now);
    }
    if (userDirty) {
      this.db
        .prepare(
          'INSERT INTO host_settings (scope, settings_json, updated_at_ms) VALUES (?, ?, ?) ON CONFLICT(scope) DO UPDATE SET settings_json = excluded.settings_json, updated_at_ms = excluded.updated_at_ms',
        )
        .run(`user:${userId}`, JSON.stringify(userSettings), now);
    }

    return { settings: this.getHostSettings(userId), fields };
  }

  getJsonScope<T>(scope: string, fallback: T): T {
    const r = this.db.prepare('SELECT settings_json FROM host_settings WHERE scope = ?').get(scope) as
      | { settings_json: string }
      | undefined;
    return safeJsonParse<T>(r?.settings_json, fallback);
  }

  setJsonScope(scope: string, val: unknown): void {
    this.db
      .prepare(
        'INSERT INTO host_settings (scope, settings_json, updated_at_ms) VALUES (?, ?, ?) ON CONFLICT(scope) DO UPDATE SET settings_json = excluded.settings_json, updated_at_ms = excluded.updated_at_ms',
      )
      .run(scope, JSON.stringify(val), Date.now());
  }

  /* ----------------------------- Model Config ---------------------------- */

  getModelConfigRow(): {
    config: ModelRoutingConfig;
    revision: number;
    status: string;
    error: string | null;
    updatedAt: string;
  } {
    const r = this.db.prepare('SELECT * FROM model_config WHERE id = 1').get() as Record<string, unknown>;
    return {
      config: JSON.parse(String(r.config_json)) as ModelRoutingConfig,
      revision: Number(r.revision),
      status: String(r.reload_status),
      error: typeof r.reload_error === 'string' ? r.reload_error : null,
      updatedAt: String(r.updated_at_iso),
    };
  }

  saveModelConfig(config: ModelRoutingConfig, status = 'ok', error: string | null = null): {
    revision: number;
    status: string;
    error: string | null;
    updatedAt: string;
  } {
    const cur = this.getModelConfigRow();
    const revision = cur.revision + 1;
    const updatedAt = new Date().toISOString();
    this.db
      .prepare(
        'UPDATE model_config SET config_json = ?, revision = ?, reload_status = ?, reload_error = ?, updated_at_iso = ? WHERE id = 1',
      )
      .run(JSON.stringify(config), revision, status, error, updatedAt);
    return { revision, status, error, updatedAt };
  }

  /* ----------------------------- Usage Ledger ---------------------------- */

  recordUsage(entry: {
    userId: string;
    agentId: string;
    providerId: string;
    profileId: string;
    model: string;
    kind?: string;
    status?: string;
    input: number;
    output: number;
    cacheRead?: number;
    cacheWrite?: number;
    reasoning?: number;
    latencyMs?: number;
    costUsd?: number;
  }): void {
    const id = uuid();
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO usage_ledger
         (id, user_id, agent_id, provider_id, profile_id, model, kind, status, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, reasoning_tokens, created_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        entry.userId,
        entry.agentId,
        entry.providerId,
        entry.profileId,
        entry.model,
        entry.kind ?? 'chat',
        entry.status ?? 'ok',
        entry.input,
        entry.output,
        entry.cacheRead ?? 0,
        entry.cacheWrite ?? 0,
        entry.reasoning ?? 0,
        now,
      );

    this.db
      .prepare(
        `INSERT INTO token_usage_events
         (id, user_id, agent_id, provider_id, profile_id, model, kind, status, input_tokens, output_tokens, cached_tokens, reasoning_tokens, latency_ms, cost_usd, created_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        entry.userId,
        entry.agentId,
        entry.providerId,
        entry.profileId,
        entry.model,
        entry.kind ?? 'chat',
        entry.status ?? 'ok',
        entry.input,
        entry.output,
        entry.cacheRead ?? 0,
        entry.reasoning ?? 0,
        entry.latencyMs ?? null,
        entry.costUsd ?? null,
        now,
      );
  }
}
