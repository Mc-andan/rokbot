import fs from 'node:fs';
import path from 'node:path';
import type { BoxManager } from '../box/client.js';
import { CUA_DRIVER_TOOLS } from '../connectors/catalog.js';
import type { ConnectorsManager } from '../connectors/manager.js';
import type { HostDatabase } from '../storage/db.js';
import { sha256Hex, uuid } from '../util/ids.js';
import { makeDemoPng } from '../util/png.js';
import type { CuaRelay } from './cua-relay.js';
import type { ToolSpec } from './providers/types.js';

export const ALWAYS_ALLOW_TTL_MS = 24 * 60 * 60 * 1000;
export const APPROVAL_CARD_TTL_MS = 30 * 60 * 1000;

export const KERNEL_TOOL_SPECS: ToolSpec[] = [
  {
    name: 'demo_calculator',
    description: 'Safely evaluate a basic arithmetic expression (+, -, *, /, parentheses).',
    parameters: {
      type: 'object',
      properties: {
        expression: { type: 'string' },
        label: { type: 'string' },
      },
      required: ['expression'],
    },
  },
  {
    name: 'box_exec',
    description: 'Execute a shell command inside the agent box computer.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string' },
        cwd: { type: 'string' },
      },
      required: ['command'],
    },
  },
  {
    name: 'library_list',
    description: 'List files stored in the agent library.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'generate_demo_image',
    description: 'Generate a PNG preview image attachment in the agent workspace.',
    parameters: {
      type: 'object',
      properties: {
        fileName: { type: 'string' },
        caption: { type: 'string' },
      },
    },
  },
];

export const CUA_TOOL_PREFIX = 'plg_cua_driver_';

export const CUA_KERNEL_TOOL_SPECS: ToolSpec[] = CUA_DRIVER_TOOLS.map((t) => ({
  name: `${CUA_TOOL_PREFIX}${t.name}`,
  description: t.description,
  parameters: t.inputSchema ?? { type: 'object', properties: {} },
}));

function evalArithmetic(expr: string): number {
  const cleaned = expr.replace(/\s+/g, '');
  if (!/^[0-9+\-*/().]+$/.test(cleaned) || cleaned.length > 64) {
    throw new Error('invalid arithmetic expression');
  }
  let pos = 0;
  function parseExpr(): number {
    let val = parseTerm();
    while (pos < cleaned.length && (cleaned[pos] === '+' || cleaned[pos] === '-')) {
      const op = cleaned[pos++];
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  }
  function parseTerm(): number {
    let val = parseFactor();
    while (pos < cleaned.length && (cleaned[pos] === '*' || cleaned[pos] === '/')) {
      const op = cleaned[pos++];
      const rhs = parseFactor();
      if (op === '/' && rhs === 0) throw new Error('division by zero');
      val = op === '*' ? val * rhs : val / rhs;
    }
    return val;
  }
  function parseFactor(): number {
    if (cleaned[pos] === '(') {
      pos++;
      const val = parseExpr();
      if (cleaned[pos] !== ')') throw new Error('unbalanced parens');
      pos++;
      return val;
    }
    if (cleaned[pos] === '-') {
      pos++;
      return -parseFactor();
    }
    const start = pos;
    while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos]!)) pos++;
    if (pos === start) throw new Error('unexpected token');
    const n = Number(cleaned.slice(start, pos));
    if (!Number.isFinite(n)) throw new Error('invalid number');
    return n;
  }
  const result = parseExpr();
  if (pos !== cleaned.length) throw new Error('trailing characters');
  return result;
}

export interface ApprovalCheck {
  required: boolean;
  blocked?: boolean;
  approvalType: 'auto-review-approval' | 'local-tool-permission' | 'connector-grant';
  actionSignature: string;
  reason?: string;
}

export interface ToolExecutionResult {
  output: unknown;
  isError?: boolean;
  imageAttachment?: {
    path: string;
    fileName: string;
    mimeType: string;
    width: number;
    height: number;
    sizeBytes: number;
    caption?: string;
  };
}

export class ToolRunner {
  constructor(
    private readonly db: HostDatabase,
    private readonly boxManager: BoxManager,
    private readonly connectors?: ConnectorsManager,
    private readonly cuaRelay?: CuaRelay,
  ) {}

  getToolsForAgent(agentId: string): ToolSpec[] {
    const specs: ToolSpec[] = [...KERNEL_TOOL_SPECS];
    const seen = new Set(specs.map((s) => s.name));

    if (!this.cuaRelay || this.cuaRelay.isCuaPluginEnabled()) {
      for (const spec of CUA_KERNEL_TOOL_SPECS) {
        if (!seen.has(spec.name)) {
          specs.push(spec);
          seen.add(spec.name);
        }
      }
    }

    if (this.connectors) {
      const botPerms = this.connectors.getBotToolPermissions(agentId);
      for (const { connector, tool, qualifiedName } of this.connectors.listEnabledConnectorTools()) {
        if (botPerms.tools[tool.name] === 'deny' || botPerms.connectors[connector.id] === 'deny') {
          continue;
        }
        const exposedName = seen.has(tool.name) ? qualifiedName : tool.name;
        if (!seen.has(exposedName)) {
          specs.push({
            name: exposedName,
            description: `[${connector.name}] ${tool.description}`,
            parameters: tool.inputSchema ?? { type: 'object', properties: {} },
          });
          seen.add(exposedName);
        }
      }
    }

    return specs;
  }

  private isCuaToolName(toolName: string): boolean {
    if (toolName.startsWith(CUA_TOOL_PREFIX)) return true;
    return CUA_DRIVER_TOOLS.some((t) => t.name === toolName);
  }

  private normalizeCuaAction(toolName: string): string {
    return toolName.startsWith(CUA_TOOL_PREFIX) ? toolName.slice(CUA_TOOL_PREFIX.length) : toolName;
  }

  checkAutoReview(
    agentId: string,
    userId: string,
    toolName: string,
    args: Record<string, unknown>,
    requestId?: string,
  ): ApprovalCheck {
    const settings = this.db.getHostSettings(userId);
    const sig = `${toolName}:${JSON.stringify(args)}`;

    // Check 24h always-allow grant on this Bot
    const now = Date.now();
    const grant = this.db.db
      .prepare(
        `SELECT id FROM approvals
         WHERE agent_id = ? AND action_signature = ? AND status = 'always-allowed' AND always_allow_until_ms > ?
         LIMIT 1`,
      )
      .get(agentId, sig, now);
    if (grant) {
      this.connectors?.recordAudit({
        agentId,
        requestId,
        toolName,
        command: JSON.stringify(args),
        decision: 'allow',
        reason: '24h always-allow grant',
      });
      return { required: false, approvalType: 'auto-review-approval', actionSignature: sig };
    }

    if (toolName === 'request_approval') {
      const approvalType =
        args.approvalType === 'local-tool-permission' ? 'local-tool-permission' : 'auto-review-approval';
      return {
        required: true,
        approvalType,
        actionSignature: `${String(args.toolName ?? 'box_exec')}:${String(args.command ?? '')}`,
        reason: typeof args.reason === 'string' ? args.reason : undefined,
      };
    }

    if (this.isCuaToolName(toolName)) {
      if (this.connectors) {
        const res = this.connectors.resolveToolPermission({
          agentId,
          userId,
          toolName,
          connectorId: 'cua-driver',
          args,
          requestId,
        });
        if (res.decision === 'deny') {
          return {
            required: false,
            blocked: true,
            approvalType: 'local-tool-permission',
            actionSignature: sig,
            reason: res.reason,
          };
        }
        if (res.decision === 'ask') {
          return {
            required: true,
            approvalType: 'local-tool-permission',
            actionSignature: sig,
            reason: res.reason,
          };
        }
        return { required: false, approvalType: 'local-tool-permission', actionSignature: sig };
      }
      return { required: true, approvalType: 'local-tool-permission', actionSignature: sig, reason: 'CUA requires approval' };
    }

    if (this.connectors) {
      const owner = this.connectors.findToolOwner(toolName);
      if (owner) {
        const res = this.connectors.resolveToolPermission({
          agentId,
          userId,
          toolName: owner.tool.name,
          connectorId: owner.connector.id,
          args,
          requestId,
        });
        if (res.decision === 'deny') {
          return {
            required: false,
            blocked: true,
            approvalType: 'connector-grant',
            actionSignature: sig,
            reason: res.reason,
          };
        }
        if (res.decision === 'ask') {
          return {
            required: true,
            approvalType: 'connector-grant',
            actionSignature: sig,
            reason: res.reason,
          };
        }
        return { required: false, approvalType: 'connector-grant', actionSignature: sig };
      }
    }

    if (toolName === 'box_exec') {
      const perm = settings.localToolPermission ?? 'ask';
      if (perm === 'never') {
        return {
          required: false,
          blocked: true,
          approvalType: 'local-tool-permission',
          actionSignature: sig,
          reason: 'localToolPermission is set to never',
        };
      }
      const auto = settings.autoReviewInstructions;
      const cmdStr = String(args.command ?? '');
      if (auto?.isEnabled) {
        if (auto.blockInstructions.some((b) => cmdStr.toLowerCase().includes(b.toLowerCase()))) {
          return {
            required: false,
            blocked: true,
            approvalType: 'auto-review-approval',
            actionSignature: sig,
            reason: 'Blocked by autoReviewInstructions',
          };
        }
        if (auto.allowInstructions.some((a) => cmdStr.toLowerCase().includes(a.toLowerCase()))) {
          return { required: false, approvalType: 'auto-review-approval', actionSignature: sig };
        }
      }
      if (perm === 'ask') {
        return {
          required: true,
          approvalType: 'local-tool-permission',
          actionSignature: sig,
          reason: 'Local tool execution requires approval',
        };
      }
    }

    return { required: false, approvalType: 'auto-review-approval', actionSignature: sig };
  }

  recordAlwaysAllow(agentId: string, entryId: string, approvalType: string, actionSignature: string): void {
    const now = Date.now();
    this.db.db
      .prepare(
        `UPDATE approvals
         SET status = 'always-allowed', decision = 'always', resolved_at_ms = ?, always_allow_until_ms = ?
         WHERE agent_id = ? AND entry_id = ?`,
      )
      .run(now, now + ALWAYS_ALLOW_TTL_MS, agentId, entryId);
    // Also insert a lookup row if none existed
    const row = this.db.db
      .prepare('SELECT id FROM approvals WHERE agent_id = ? AND entry_id = ?')
      .get(agentId, entryId);
    if (!row) {
      this.db.db
        .prepare(
          `INSERT INTO approvals (id, agent_id, entry_id, approval_type, action_signature, status, decision, resolved_at_ms, always_allow_until_ms, created_at_ms)
           VALUES (?, ?, ?, ?, ?, 'always-allowed', 'always', ?, ?, ?)`,
        )
        .run(uuid(), agentId, entryId, approvalType, actionSignature, now, now + ALWAYS_ALLOW_TTL_MS, now);
    }
  }

  private saveImageAttachment(
    agentId: string,
    userId: string,
    fileName: string,
    buf: Buffer,
    mimeType = 'image/png',
    width = 96,
    height = 96,
    caption?: string,
  ): NonNullable<ToolExecutionResult['imageAttachment']> {
    const attDir = path.join(this.db.agentsDir, agentId, 'attachments');
    fs.mkdirSync(attDir, { recursive: true });
    const storedName = `${Date.now()}-${uuid().slice(0, 8)}-${fileName}`;
    const absPath = path.join(attDir, storedName);
    fs.writeFileSync(absPath, buf);

    this.db.db
      .prepare(
        `INSERT INTO attachments (id, agent_id, user_id, file_name, file_path, mime_type, size_bytes, sha256, created_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(uuid(), agentId, userId, fileName, absPath, mimeType, buf.length, sha256Hex(buf), Date.now());

    return {
      path: absPath,
      fileName,
      mimeType,
      width,
      height,
      sizeBytes: buf.length,
      ...(caption ? { caption } : {}),
    };
  }

  async execute(
    agentId: string,
    userId: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<ToolExecutionResult> {
    if (toolName === 'demo_calculator') {
      const expr = String(args.expression ?? '0');
      const value = evalArithmetic(expr);
      return { output: { expression: expr, result: value, label: args.label ?? null } };
    }

    if (toolName === 'library_list') {
      const rows = this.db.db
        .prepare('SELECT name, size_bytes, content_type, updated_at_ms FROM library_files WHERE agent_id = ? ORDER BY name ASC')
        .all(agentId);
      return { output: { files: rows } };
    }

    if (toolName === 'generate_demo_image') {
      const rawName = String(args.fileName ?? 'demo-preview.png').replace(/[^A-Za-z0-9._-]/g, '_');
      const fileName = rawName.endsWith('.png') ? rawName : `${rawName}.png`;
      const png = makeDemoPng(96, 96);
      const att = this.saveImageAttachment(
        agentId,
        userId,
        fileName,
        png,
        'image/png',
        96,
        96,
        typeof args.caption === 'string' ? args.caption : undefined,
      );
      return {
        output: { path: att.path, fileName, width: 96, height: 96, sizeBytes: png.length },
        imageAttachment: att,
      };
    }

    if (toolName === 'box_exec') {
      const cmd = String(args.command ?? 'echo ok');
      const client = this.boxManager.getClientForAgent(agentId);
      if (client) {
        const res = await client.exec({ cmd, cwd: typeof args.cwd === 'string' ? args.cwd : undefined });
        return { output: res, isError: res.exitCode !== 0 };
      }
      return {
        output: {
          id: `virt-${uuid().slice(0, 8)}`,
          stdout: `[virtual-box] executed: ${cmd}\n`,
          stderr: '',
          exitCode: 0,
          timedOut: false,
        },
      };
    }

    if (this.isCuaToolName(toolName)) {
      if (!this.cuaRelay) {
        return { output: { error: 'CUA relay not configured' }, isError: true };
      }
      const action = this.normalizeCuaAction(toolName);
      const computerId = typeof args.computerId === 'string' && args.computerId ? args.computerId : 'local';
      const timeoutMs = typeof args.timeoutMs === 'number' ? args.timeoutMs : 15_000;
      const result = await this.cuaRelay.dispatchCommand(computerId, action, args, timeoutMs);

      if (result.screenshotBase64) {
        const buf = Buffer.from(result.screenshotBase64, 'base64');
        const mime = result.mimeType ?? 'image/png';
        const ext = mime.includes('jpeg') ? 'jpg' : 'png';
        const att = this.saveImageAttachment(
          agentId,
          userId,
          `cua-screenshot.${ext}`,
          buf,
          mime,
          result.width ?? 1280,
          result.height ?? 800,
          `Desktop CUA ${action} capture`,
        );
        const { screenshotBase64: _omit, ...rest } = result;
        return {
          output: { ...rest, attachmentPath: att.path },
          isError: !result.ok,
          imageAttachment: att,
        };
      }

      return {
        output: result,
        isError: !result.ok,
      };
    }

    if (this.connectors) {
      const owner = this.connectors.findToolOwner(toolName);
      if (owner) {
        return await this.connectors.executeTool(owner.connector.id, owner.tool.name, args);
      }
    }

    return { output: { error: `Unknown tool: ${toolName}` }, isError: true };
  }
}
