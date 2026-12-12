import fs from 'node:fs';
import path from 'node:path';
import type { HostDatabase } from '../storage/db.js';
import type { BoxManager } from '../box/client.js';
import type { ToolSpec } from './providers/types.js';
import { makeDemoPng } from '../util/png.js';
import { sha256Hex, uuid } from '../util/ids.js';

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
  approvalType: 'auto-review-approval' | 'local-tool-permission';
  actionSignature: string;
  reason?: string;
}

export class ToolRunner {
  constructor(
    private readonly db: HostDatabase,
    private readonly boxManager: BoxManager,
  ) {}

  checkAutoReview(agentId: string, userId: string, toolName: string, args: Record<string, unknown>): ApprovalCheck {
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

  async execute(
    agentId: string,
    userId: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<{ output: unknown; isError?: boolean; imageAttachment?: { path: string; fileName: string; mimeType: string; width: number; height: number; sizeBytes: number; caption?: string } }> {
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
      const attDir = path.join(this.db.agentsDir, agentId, 'attachments');
      fs.mkdirSync(attDir, { recursive: true });
      const storedName = `${Date.now()}-${uuid().slice(0, 8)}-${fileName}`;
      const absPath = path.join(attDir, storedName);
      fs.writeFileSync(absPath, png);

      this.db.db
        .prepare(
          `INSERT INTO attachments (id, agent_id, user_id, file_name, file_path, mime_type, size_bytes, sha256, created_at_ms)
           VALUES (?, ?, ?, ?, ?, 'image/png', ?, ?, ?)`,
        )
        .run(uuid(), agentId, userId, fileName, absPath, png.length, sha256Hex(png), Date.now());

      return {
        output: { path: absPath, fileName, width: 96, height: 96, sizeBytes: png.length },
        imageAttachment: {
          path: absPath,
          fileName,
          mimeType: 'image/png',
          width: 96,
          height: 96,
          sizeBytes: png.length,
          ...(typeof args.caption === 'string' ? { caption: args.caption } : {}),
        },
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

    return { output: { error: `Unknown tool: ${toolName}` }, isError: true };
  }
}
