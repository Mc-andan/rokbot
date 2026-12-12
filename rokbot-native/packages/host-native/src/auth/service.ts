import type { IncomingMessage } from 'node:http';
import { HostDatabase, type DeviceRow, type UserRole, type UserRow } from '../storage/db.js';
import { hashPassword, verifyPassword } from './passwords.js';
import {
  AGENT_ID_RE,
  TOKEN_RE,
  newPairingCode,
  newToken,
  sha256Hex,
  uuid,
} from '../util/ids.js';
import { HttpError, parseCookies } from '../util/http.js';

export const ADMIN_COOKIE_NAME = 'rokbot_admin';
export const WEB_COOKIE_NAME = 'rokbot_web';
const PAIRING_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
const DEFAULT_PAIRING_TTL_MS = 5 * 60 * 1000;
const ADMIN_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AuthContext {
  user: UserRow;
  device: DeviceRow | null;
  via: 'bearer' | 'web-cookie' | 'admin-session';
  hasAdminStepUp: boolean;
}

export interface PairRequest {
  deviceName: string;
  platform: string;
  clientKind?: string;
  clientDeviceId?: string;
  bundleId?: string;
  appVersion?: string;
  pairingKey?: string;
  password?: string;
  username?: string;
}

export interface PairResult {
  deviceId: string;
  token: string;
  gatewayUrl: string;
  notificationUrl: string;
  platform: string;
  user: {
    id: string;
    username: string;
    displayName: string;
    role: UserRole;
  };
}

export class AuthService {
  private readonly pairFailures = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly db: HostDatabase,
    private readonly opts: { maxDevices?: number; pairRateLimit?: number } = {},
  ) {}

  isInitialized(): boolean {
    return this.db.hasAdminUser();
  }

  setupFirstRun(params: { username?: string; displayName?: string; password: string }): UserRow {
    if (this.isInitialized()) {
      throw new HttpError(409, 'host is already initialized');
    }
    if (!params.password || params.password.length < 4 || params.password.length > 128) {
      throw new HttpError(400, 'password must be 4..128 characters');
    }
    const now = Date.now();
    const username = (params.username ?? 'admin').trim() || 'admin';
    const displayName = (params.displayName ?? 'Admin').trim() || 'Admin';
    const user: UserRow = {
      id: uuid(),
      username,
      displayName,
      role: 'admin',
      passwordHash: hashPassword(params.password),
      avatarDataUrl: null,
      createdAtMs: now,
      updatedAtMs: now,
    };
    this.db.insertUser(user);
    this.ensureDefaultAgentForUser(user.id);
    return user;
  }

  createUser(params: {
    username: string;
    displayName?: string;
    password: string;
    role?: UserRole;
  }): UserRow {
    const username = params.username.trim();
    if (!username || username.length > 64) {
      throw new HttpError(400, 'username must be 1..64 characters');
    }
    if (!params.password || params.password.length < 4 || params.password.length > 128) {
      throw new HttpError(400, 'password must be 4..128 characters');
    }
    if (this.db.getUserByUsername(username)) {
      throw new HttpError(409, 'username already exists');
    }
    const now = Date.now();
    const user: UserRow = {
      id: uuid(),
      username,
      displayName: (params.displayName ?? username).trim() || username,
      role: params.role === 'admin' ? 'admin' : 'member',
      passwordHash: hashPassword(params.password),
      avatarDataUrl: null,
      createdAtMs: now,
      updatedAtMs: now,
    };
    this.db.insertUser(user);
    this.ensureDefaultAgentForUser(user.id);
    return user;
  }

  ensureDefaultAgentForUser(userId: string): void {
    const existing = this.db.listAgentRecordsForUser(userId, 'member');
    if (existing.length > 0) return;
    const now = Date.now();
    const id = this.db.getAgentRecord('main') ? `bot-${uuid().slice(0, 8)}` : 'main';
    this.db.insertAgent({
      id,
      ownerUserId: userId,
      name: 'RokBot',
      title: 'Personal Assistant',
      description: 'Cleanroom RokBot assistant',
      role: 'assistant',
      avatarPath: null,
      avatarVersion: 1,
      avatarShape: 'circle',
      avatarColor: 'blue',
      isActive: id === 'main',
      isRunning: false,
      isComposingMessage: false,
      hasUnread: false,
      unreadCount: 0,
      lastViewedAtMs: now,
      lastActivityAtMs: now,
      awaitingUserResponse: null,
      activeProgress: null,
      notificationsEnabled: true,
      notifyOnUpdatesEnabled: true,
      isHiddenFromSidebar: false,
      origin: 'system',
      isGroup: false,
      voice: {},
      createdAtMs: now,
      updatedAtMs: now,
    });
  }

  createPairingKey(forUserId: string, createdByUserId: string, ttlMs = DEFAULT_PAIRING_TTL_MS): {
    id: string;
    code: string;
    expiresAtMs: number;
  } {
    const code = newPairingCode();
    const id = uuid();
    const now = Date.now();
    const expiresAtMs = now + ttlMs;
    this.db.db
      .prepare(
        `INSERT INTO pairing_keys (id, code_hash, user_id, created_by_user_id, expires_at_ms, created_at_ms)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, sha256Hex(code), forUserId, createdByUserId, expiresAtMs, now);
    return { id, code, expiresAtMs };
  }

  listPairingKeys(): { id: string; userId: string; expiresAtMs: number; usedAtMs: number | null; createdAtMs: number }[] {
    const rows = this.db.db
      .prepare('SELECT id, user_id, expires_at_ms, used_at_ms, created_at_ms FROM pairing_keys ORDER BY created_at_ms DESC LIMIT 50')
      .all() as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      expiresAtMs: Number(r.expires_at_ms),
      usedAtMs: r.used_at_ms !== null && r.used_at_ms !== undefined ? Number(r.used_at_ms) : null,
      createdAtMs: Number(r.created_at_ms),
    }));
  }

  revokePairingKey(id: string): void {
    this.db.db.prepare('DELETE FROM pairing_keys WHERE id = ?').run(id);
  }

  private checkPairRateLimit(ip: string): void {
    const limit = this.opts.pairRateLimit ?? 25;
    const now = Date.now();
    const rec = this.pairFailures.get(ip);
    if (rec && now < rec.resetAt && rec.count >= limit) {
      throw new HttpError(429, 'too many pairing attempts, try again later');
    }
  }

  private recordPairFailure(ip: string): void {
    const now = Date.now();
    const rec = this.pairFailures.get(ip);
    if (!rec || now >= rec.resetAt) {
      this.pairFailures.set(ip, { count: 1, resetAt: now + 60_000 });
    } else {
      rec.count += 1;
    }
  }

  pair(req: PairRequest, origin: string, remoteIp = '127.0.0.1'): PairResult {
    this.checkPairRateLimit(remoteIp);

    if (!this.isInitialized()) {
      throw new HttpError(401, 'host not initialized');
    }

    const deviceName = typeof req.deviceName === 'string' ? req.deviceName.trim() : '';
    if (deviceName.length < 1 || deviceName.length > 80) {
      throw new HttpError(400, 'deviceName must be 1..80 characters');
    }

    const hasPairingKey = typeof req.pairingKey === 'string' && req.pairingKey.trim().length > 0;
    const hasPassword = typeof req.password === 'string' && req.password.length > 0;
    if (hasPairingKey === hasPassword) {
      throw new HttpError(400, 'send exactly one of pairingKey or password');
    }

    let user: UserRow | null = null;
    let pairingRowId: string | null = null;

    if (hasPairingKey) {
      const normalized = req.pairingKey!.toUpperCase().replace(/[\s-]+/g, '');
      if (!PAIRING_CODE_RE.test(normalized)) {
        this.recordPairFailure(remoteIp);
        throw new HttpError(401, 'invalid pairingKey');
      }
      const codeHash = sha256Hex(normalized);
      const row = this.db.db
        .prepare('SELECT * FROM pairing_keys WHERE code_hash = ?')
        .get(codeHash) as Record<string, unknown> | undefined;
      if (!row || row.used_at_ms !== null || Number(row.expires_at_ms) <= Date.now()) {
        this.recordPairFailure(remoteIp);
        throw new HttpError(401, 'pairingKey expired or invalid');
      }
      user = this.db.getUserById(String(row.user_id));
      pairingRowId = String(row.id);
    } else {
      const password = req.password!;
      if (password.length > 128) {
        throw new HttpError(400, 'password too long');
      }
      if (typeof req.username === 'string' && req.username.trim().length > 0) {
        user = this.db.getUserByUsername(req.username.trim());
      } else {
        user = this.db.getFirstAdminUser();
      }
      if (!user || !verifyPassword(password, user.passwordHash)) {
        this.recordPairFailure(remoteIp);
        throw new HttpError(401, 'invalid credentials');
      }
    }

    if (!user) {
      throw new HttpError(401, 'user not found');
    }

    const rawPlatform = typeof req.platform === 'string' ? req.platform.toLowerCase() : 'desktop';
    const clientKind = typeof req.clientKind === 'string' ? req.clientKind.toLowerCase() : rawPlatform;
    // Per API_CONTRACT §1.2: Android client sends platform="desktop" with clientKind="android"
    const resolvedPlatform =
      clientKind === 'android'
        ? 'android'
        : ['desktop', 'android', 'ios', 'web'].includes(rawPlatform)
          ? rawPlatform
          : 'desktop';

    const clientDeviceId =
      typeof req.clientDeviceId === 'string' && req.clientDeviceId.trim().length > 0
        ? req.clientDeviceId.trim()
        : uuid();

    const existingDevice = this.db.findDeviceByInstall(resolvedPlatform, clientDeviceId, user.id);
    const maxDevices = this.opts.maxDevices ?? 64;
    if (!existingDevice && this.db.countActiveDevices() >= maxDevices) {
      throw new HttpError(409, 'device limit reached');
    }

    const now = Date.now();
    const deviceId = existingDevice ? existingDevice.id : uuid();
    const token = newToken();
    const tokenHash = sha256Hex(token);

    const deviceRow: DeviceRow = {
      id: deviceId,
      userId: user.id,
      deviceName,
      platform: resolvedPlatform,
      clientKind,
      clientDeviceId,
      bundleId: typeof req.bundleId === 'string' ? req.bundleId : '',
      appVersion: typeof req.appVersion === 'string' ? req.appVersion : '',
      tokenHash,
      adminTrusted: user.role === 'admin',
      pushCapable: existingDevice?.pushCapable ?? false,
      pushConfig: existingDevice?.pushConfig ?? { provider: 'none' },
      revokedAtMs: null,
      createdAtMs: existingDevice?.createdAtMs ?? now,
      lastSeenAtMs: now,
    };

    const tx = this.db.db.transaction(() => {
      if (pairingRowId) {
        const res = this.db.db
          .prepare('UPDATE pairing_keys SET used_at_ms = ?, used_by_device_id = ? WHERE id = ? AND used_at_ms IS NULL')
          .run(now, deviceId, pairingRowId);
        if (res.changes === 0) {
          throw new HttpError(401, 'pairingKey already used');
        }
      }
      this.db.upsertDevice(deviceRow);
    });
    tx();

    this.ensureDefaultAgentForUser(user.id);

    return {
      deviceId,
      token,
      gatewayUrl: origin,
      notificationUrl: `${origin}/notifications/events`,
      platform: resolvedPlatform,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
      },
    };
  }

  /* -------------------------- Request Auth Checks ------------------------- */

  hasValidAdminStepUp(req: IncomingMessage): boolean {
    const header = req.headers['x-rokbot-admin-password'];
    const pw = Array.isArray(header) ? header[0] : header;
    if (!pw || typeof pw !== 'string') return false;
    const admins = this.db.listUsers().filter((u) => u.role === 'admin');
    return admins.some((a) => verifyPassword(pw, a.passwordHash));
  }

  authenticateDeviceRequest(req: IncomingMessage): AuthContext {
    const authHeader = req.headers.authorization;
    const stepUp = this.hasValidAdminStepUp(req);

    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (!TOKEN_RE.test(token)) {
        throw new HttpError(401, 'invalid bearer token');
      }
      const device = this.db.getDeviceByTokenHash(sha256Hex(token));
      if (!device) {
        throw new HttpError(401, 'invalid or revoked token');
      }
      const user = this.db.getUserById(device.userId);
      if (!user) {
        throw new HttpError(401, 'user not found');
      }
      this.db.touchDevice(device.id);
      return { user, device, via: 'bearer', hasAdminStepUp: stepUp || user.role === 'admin' };
    }

    // Browser cookie auth (`rokbot_web`) + `x-rokbot-web: 1` for non-GET
    const cookies = parseCookies(req.headers.cookie);
    const webToken = cookies[WEB_COOKIE_NAME];
    if (webToken && TOKEN_RE.test(webToken)) {
      const method = (req.method ?? 'GET').toUpperCase();
      if (method !== 'GET' && method !== 'HEAD') {
        const hdr = req.headers['x-rokbot-web'];
        if (hdr !== '1') {
          throw new HttpError(403, 'missing x-rokbot-web header');
        }
      }
      const device = this.db.getDeviceByTokenHash(sha256Hex(webToken));
      if (!device) {
        throw new HttpError(401, 'invalid web session');
      }
      const user = this.db.getUserById(device.userId);
      if (!user) {
        throw new HttpError(401, 'user not found');
      }
      this.db.touchDevice(device.id);
      return { user, device, via: 'web-cookie', hasAdminStepUp: stepUp || user.role === 'admin' };
    }

    throw new HttpError(401, 'missing authorization');
  }

  /* ---------------------------- Admin Sessions --------------------------- */

  createAdminSession(username: string | undefined, password: string): { sessionId: string; user: UserRow } {
    const user = username ? this.db.getUserByUsername(username) : this.db.getFirstAdminUser();
    if (!user || user.role !== 'admin' || !verifyPassword(password, user.passwordHash)) {
      throw new HttpError(401, 'invalid admin credentials');
    }
    const sessionId = newToken();
    const now = Date.now();
    this.db.db
      .prepare('INSERT INTO admin_sessions (id, user_id, expires_at_ms, created_at_ms) VALUES (?, ?, ?, ?)')
      .run(sha256Hex(sessionId), user.id, now + ADMIN_SESSION_TTL_MS, now);
    return { sessionId, user };
  }

  authenticateAdminSession(req: IncomingMessage, requireCsrf = true): AuthContext {
    const cookies = parseCookies(req.headers.cookie);
    const sessionId = cookies[ADMIN_COOKIE_NAME];
    if (!sessionId) {
      throw new HttpError(401, 'admin session required');
    }
    const method = (req.method ?? 'GET').toUpperCase();
    if (requireCsrf && method !== 'GET' && method !== 'HEAD') {
      if (req.headers['x-rokbot-csrf'] !== '1') {
        throw new HttpError(403, 'missing x-rokbot-csrf: 1 header');
      }
    }
    const row = this.db.db
      .prepare('SELECT user_id, expires_at_ms FROM admin_sessions WHERE id = ?')
      .get(sha256Hex(sessionId)) as { user_id: string; expires_at_ms: number } | undefined;
    if (!row || row.expires_at_ms <= Date.now()) {
      throw new HttpError(401, 'admin session expired');
    }
    const user = this.db.getUserById(row.user_id);
    if (!user || user.role !== 'admin') {
      throw new HttpError(403, 'admin role required');
    }
    return { user, device: null, via: 'admin-session', hasAdminStepUp: true };
  }

  destroyAdminSession(req: IncomingMessage): void {
    const cookies = parseCookies(req.headers.cookie);
    const sessionId = cookies[ADMIN_COOKIE_NAME];
    if (!sessionId) return;
    this.db.db.prepare('DELETE FROM admin_sessions WHERE id = ?').run(sha256Hex(sessionId));
  }

  assertAgentAccess(auth: AuthContext, agentId: string) {
    if (!AGENT_ID_RE.test(agentId)) {
      throw new HttpError(400, `invalid agent id: ${agentId}`);
    }
    const rec = this.db.canUserAccessAgent(auth.user.id, auth.user.role, agentId);
    if (!rec) {
      throw new HttpError(404, `unknown agent: ${agentId}`);
    }
    return rec;
  }

  assertAdmin(auth: AuthContext): void {
    if (auth.user.role !== 'admin') {
      throw new HttpError(403, 'admin permission required');
    }
  }
}
