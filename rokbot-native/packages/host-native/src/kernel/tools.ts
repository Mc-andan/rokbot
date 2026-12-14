import fs from 'node:fs';
import path from 'node:path';
import type { BoxdClient, BoxManager } from '../box/client.js';
import { CUA_DRIVER_TOOLS } from '../connectors/catalog.js';
import type { ConnectorsManager } from '../connectors/manager.js';
import type { HostDatabase } from '../storage/db.js';
import { sha256Hex, uuid } from '../util/ids.js';
import { makeDemoPng } from '../util/png.js';
import type { CuaRelay } from './cua-relay.js';
import type { ToolSpec } from './providers/types.js';
import { getPluginEngine } from '../plugins/engine.js';

export const ALWAYS_ALLOW_TTL_MS = 24 * 60 * 60 * 1000;
export const APPROVAL_CARD_TTL_MS = 30 * 60 * 1000;

const BOX_UNCONFIGURED_MSG = 'Cloud computer (boxd) is not configured — set ROKBOT_BOX_EXEC_URL';
const BOX_MUTATING_TOOLS = new Set(['box_exec', 'box_write_file', 'box_mkdir']);
const BOX_READ_ONLY_TOOLS = new Set(['box_list_files', 'box_read_file', 'box_screenshot']);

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
    description: 'Execute a shell command inside the agent cloud computer (boxd).',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string' },
        cwd: { type: 'string' },
        timeoutMs: { type: 'number' },
      },
      required: ['command'],
    },
  },
  {
    name: 'box_read_file',
    description: 'Read UTF-8 text content from a file inside the agent cloud computer.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        offset: { type: 'number' },
        length: { type: 'number' },
      },
      required: ['path'],
    },
  },
  {
    name: 'box_write_file',
    description: 'Write UTF-8 text content to a file inside the agent cloud computer.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        content: { type: 'string' },
        mkdirs: { type: 'boolean' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'box_list_files',
    description: 'List files and directories inside the agent cloud computer.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        hidden: { type: 'boolean' },
      },
      required: ['path'],
    },
  },
  {
    name: 'box_mkdir',
    description: 'Create a directory inside the agent cloud computer.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string' },
      },
      required: ['path'],
    },
  },
  {
    name: 'box_screenshot',
    description: 'Capture a screenshot from the cloud computer display and attach it in chat.',
    parameters: {
      type: 'object',
      properties: {
        format: { type: 'string', enum: ['png', 'jpeg'] },
        scale: { type: 'number' },
      },
    },
  },
  {
    name: 'box_gui_action',
    description:
      'Perform GUI/window/mouse/keyboard/browser actions inside the cloud computer display.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'screen',
            'windows',
            'focus_window',
            'move',
            'click',
            'double_click',
            'drag',
            'scroll',
            'type',
            'key',
            'open_url',
          ],
        },
        windowId: { type: 'string' },
        x: { type: 'number' },
        y: { type: 'number' },
        fromX: { type: 'number' },
        fromY: { type: 'number' },
        toX: { type: 'number' },
        toY: { type: 'number' },
        button: { type: 'string', enum: ['left', 'right', 'middle'] },
        count: { type: 'number' },
        dx: { type: 'number' },
        dy: { type: 'number' },
        durationMs: { type: 'number' },
        text: { type: 'string' },
        delayMs: { type: 'number' },
        keys: { type: 'array', items: { type: 'string' } },
        url: { type: 'string' },
      },
      required: ['action'],
    },
  },
  {
    name: 'box_request_takeover',
    description:
      'Request the user to take over the cloud computer desktop via live noVNC (e.g. for login, 2FA, or CAPTCHA).',
    parameters: {
      type: 'object',
      properties: {
        reason: { type: 'string' },
      },
      required: ['reason'],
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
  {
    name: 'emit_widget',
    description:
      'Present an interactive choice card (single/multi-select, optional custom input, or multi-step choices) and pause for the user to respond.',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string' },
        helpText: { type: 'string' },
        description: { type: 'string' },
        multiSelect: { type: 'boolean' },
        allowCustom: { type: 'boolean' },
        options: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string' },
              value: {},
              description: { type: 'string' },
            },
            required: ['label'],
          },
        },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              prompt: { type: 'string' },
              helpText: { type: 'string' },
              multiSelect: { type: 'boolean' },
              allowCustom: { type: 'boolean' },
              options: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    label: { type: 'string' },
                    value: {},
                    description: { type: 'string' },
                  },
                  required: ['label'],
                },
              },
            },
            required: ['prompt', 'options'],
          },
        },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'emit_user_form',
    description:
      'Present a structured user form or choice card and pause until the user submits or dismisses it.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        prompt: { type: 'string' },
        helpText: { type: 'string' },
        multiSelect: { type: 'boolean' },
        allowCustom: { type: 'boolean' },
        fields: {
          type: 'array',
          items: { type: 'object' },
        },
        options: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              label: { type: 'string' },
              value: {},
              description: { type: 'string' },
            },
            required: ['label'],
          },
        },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              prompt: { type: 'string' },
              helpText: { type: 'string' },
              multiSelect: { type: 'boolean' },
              allowCustom: { type: 'boolean' },
              options: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    label: { type: 'string' },
                    value: {},
                    description: { type: 'string' },
                  },
                  required: ['label'],
                },
              },
            },
            required: ['prompt', 'options'],
          },
        },
      },
    },
  },
  {
    name: 'message_agent',
    description:
      'Send a message to another Bot/agent (recording toAgent on sender and fromAgent on recipient) and optionally trigger a turn on the recipient.',
    parameters: {
      type: 'object',
      properties: {
        toAgentId: { type: 'string', description: 'Target agent ID.' },
        targetAgentId: { type: 'string', description: 'Alias for toAgentId.' },
        toAgentName: { type: 'string', description: 'Target agent name if ID is unknown.' },
        message: { type: 'string', description: 'Message content to deliver to the target agent.' },
        content: { type: 'string', description: 'Alias for message.' },
        dispatchTurn: { type: 'boolean', description: 'Whether to run a response turn on the recipient agent (default true).' },
      },
      required: ['message'],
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
  handoffCard?: {
    boxId: string;
    vncUrl: string;
    reason: string;
  };
}

export type AgentMessageDispatchFn = (params: {
  fromAgentId: string;
  userId: string;
  toAgentId?: string;
  toAgentName?: string;
  message: string;
  dispatchTurn?: boolean;
}) => {
  ok: boolean;
  error?: string;
  fromAgentId?: string;
  toAgentId?: string;
  senderEntryId?: string;
  recipientEntryId?: string;
  dispatched?: boolean;
};

export class ToolRunner {
  constructor(
    private readonly db: HostDatabase,
    private readonly boxManager: BoxManager,
    private readonly connectors?: ConnectorsManager,
    private readonly cuaRelay?: CuaRelay,
    private readonly agentMessageFn?: AgentMessageDispatchFn,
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

    const pluginEngine = getPluginEngine(this.db);
    const botPerms = this.connectors?.getBotToolPermissions(agentId);
    for (const { pluginId, tool } of pluginEngine.listEnabledTools()) {
      if (botPerms?.tools[tool.name] === 'deny') {
        continue;
      }
      if (!seen.has(tool.name)) {
        specs.push({
          name: tool.name,
          description: `[plugin:${pluginId}] ${tool.description}`,
          parameters: tool.parameters ?? { type: 'object', properties: {} },
        });
        seen.add(tool.name);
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
      const pluginMatch = getPluginEngine(this.db).findEnabledTool(toolName);
    if (pluginMatch) {
      const botPerms = this.connectors?.getBotToolPermissions(agentId);
      if (botPerms?.tools[toolName] === 'deny') {
        return {
          required: false,
          blocked: true,
          approvalType: 'auto-review-approval',
          actionSignature: sig,
          reason: `Tool "${toolName}" is denied for agent "${agentId}"`,
        };
      }
      const auto = settings.autoReviewInstructions;
      const cmdStr = `${toolName} ${JSON.stringify(args)}`;
      if (auto?.isEnabled && auto.blockInstructions.some((b) => cmdStr.toLowerCase().includes(b.toLowerCase()))) {
        return {
          required: false,
          blocked: true,
          approvalType: 'auto-review-approval',
          actionSignature: sig,
          reason: 'Blocked by autoReviewInstructions',
        };
      }
      return { required: false, approvalType: 'auto-review-approval', actionSignature: sig };
    }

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

    const isBoxGui = toolName === 'box_gui_action';
    const guiAction = isBoxGui ? String(args.action ?? '') : '';
    const isReadOnlyBoxGui = isBoxGui && (guiAction === 'screen' || guiAction === 'windows');

    if (BOX_MUTATING_TOOLS.has(toolName) || BOX_READ_ONLY_TOOLS.has(toolName) || isBoxGui) {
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
      const cmdStr = toolName === 'box_exec' ? String(args.command ?? '') : `${toolName} ${JSON.stringify(args)}`;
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
          const pluginMatch = getPluginEngine(this.db).findEnabledTool(toolName);
    if (pluginMatch) {
      const botPerms = this.connectors?.getBotToolPermissions(agentId);
      if (botPerms?.tools[toolName] === 'deny') {
        return {
          required: false,
          blocked: true,
          approvalType: 'auto-review-approval',
          actionSignature: sig,
          reason: `Tool "${toolName}" is denied for agent "${agentId}"`,
        };
      }
      const auto = settings.autoReviewInstructions;
      const cmdStr = `${toolName} ${JSON.stringify(args)}`;
      if (auto?.isEnabled && auto.blockInstructions.some((b) => cmdStr.toLowerCase().includes(b.toLowerCase()))) {
        return {
          required: false,
          blocked: true,
          approvalType: 'auto-review-approval',
          actionSignature: sig,
          reason: 'Blocked by autoReviewInstructions',
        };
      }
      return { required: false, approvalType: 'auto-review-approval', actionSignature: sig };
    }

    return { required: false, approvalType: 'auto-review-approval', actionSignature: sig };
        }
      }
      const isReadOnly = BOX_READ_ONLY_TOOLS.has(toolName) || isReadOnlyBoxGui;
      if (!isReadOnly && perm === 'ask') {
        return {
          required: true,
          approvalType: 'local-tool-permission',
          actionSignature: sig,
          reason: 'Local tool execution requires approval',
        };
      }
      return { required: false, approvalType: 'local-tool-permission', actionSignature: sig };
    }

    const pluginMatch = getPluginEngine(this.db).findEnabledTool(toolName);
    if (pluginMatch) {
      const botPerms = this.connectors?.getBotToolPermissions(agentId);
      if (botPerms?.tools[toolName] === 'deny') {
        return {
          required: false,
          blocked: true,
          approvalType: 'auto-review-approval',
          actionSignature: sig,
          reason: `Tool "${toolName}" is denied for agent "${agentId}"`,
        };
      }
      const auto = settings.autoReviewInstructions;
      const cmdStr = `${toolName} ${JSON.stringify(args)}`;
      if (auto?.isEnabled && auto.blockInstructions.some((b) => cmdStr.toLowerCase().includes(b.toLowerCase()))) {
        return {
          required: false,
          blocked: true,
          approvalType: 'auto-review-approval',
          actionSignature: sig,
          reason: 'Blocked by autoReviewInstructions',
        };
      }
      return { required: false, approvalType: 'auto-review-approval', actionSignature: sig };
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

  private async ensureBoxClient(agentId: string): Promise<BoxdClient | null> {
    const existingClient = this.boxManager.getClientForAgent(agentId);
    if (!existingClient) return null;
    const row = this.db.db.prepare('SELECT state FROM boxes WHERE agent_id = ?').get(agentId) as
      | { state?: string }
      | undefined;
    if (!row || row.state !== 'running') {
      await this.boxManager.ensureBox(agentId);
      return this.boxManager.getClientForAgent(agentId);
    }
    return existingClient;
  }

  private async executeBoxGuiAction(client: BoxdClient, args: Record<string, unknown>): Promise<ToolExecutionResult> {
    const action = String(args.action ?? '');
    const hasCoords = args.x !== undefined && args.y !== undefined;
    const coords = hasCoords ? { x: Number(args.x), y: Number(args.y) } : {};

    switch (action) {
      case 'screen':
        return { output: await client.screenInfo() };
      case 'windows':
        return { output: await client.listWindows() };
      case 'focus_window': {
        const windowId = String(args.windowId ?? '').trim();
        if (!windowId) return { output: { error: 'windowId is required for focus_window' }, isError: true };
        return { output: await client.focusWindow(windowId) };
      }
      case 'move':
        return { output: await client.windowAction('/v1/mouse/move', { x: Number(args.x ?? 0), y: Number(args.y ?? 0) }) };
      case 'click':
        return {
          output: await client.windowAction('/v1/mouse/click', {
            ...coords,
            button: String(args.button ?? 'left'),
            ...(typeof args.count === 'number' ? { count: args.count } : {}),
          }),
        };
      case 'double_click':
        return {
          output: await client.windowAction('/v1/mouse/double', {
            ...coords,
            button: String(args.button ?? 'left'),
          }),
        };
      case 'drag':
        return {
          output: await client.windowAction('/v1/mouse/drag', {
            fromX: Number(args.fromX ?? 0),
            fromY: Number(args.fromY ?? 0),
            toX: Number(args.toX ?? 0),
            toY: Number(args.toY ?? 0),
            button: String(args.button ?? 'left'),
            ...(typeof args.durationMs === 'number' ? { durationMs: args.durationMs } : {}),
          }),
        };
      case 'scroll':
        return {
          output: await client.windowAction('/v1/mouse/scroll', {
            ...coords,
            dx: Number(args.dx ?? 0),
            dy: Number(args.dy ?? 0),
          }),
        };
      case 'type':
        return {
          output: await client.windowAction('/v1/keyboard/type', {
            text: String(args.text ?? ''),
            ...(typeof args.delayMs === 'number' ? { delayMs: args.delayMs } : {}),
          }),
        };
      case 'key': {
        const keys =
          typeof args.keys === 'string'
            ? [args.keys]
            : Array.isArray(args.keys)
              ? args.keys.map(String)
              : [];
        if (keys.length === 0) return { output: { error: 'keys is required for key action' }, isError: true };
        return { output: await client.windowAction('/v1/keyboard/key', { keys }) };
      }
      case 'open_url': {
        const rawUrl = String(args.url ?? '').trim();
        let parsed: URL;
        try {
          parsed = new URL(rawUrl);
        } catch {
          return { output: { error: `Invalid URL: ${rawUrl}` }, isError: true };
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return { output: { error: 'open_url requires an http:// or https:// URL' }, isError: true };
        }
        const res = await client.exec({
          cmd: [
            'sh',
            '-c',
            'BIN="$(command -v chromium || command -v chromium-browser || echo chromium)"; if command -v setsid >/dev/null 2>&1; then setsid -f "$BIN" --no-sandbox --disable-dev-shm-usage --disable-gpu --no-first-run "$1" >/tmp/chromium.log 2>&1 </dev/null; else nohup "$BIN" --no-sandbox --disable-dev-shm-usage --disable-gpu --no-first-run "$1" >/tmp/chromium.log 2>&1 </dev/null & fi; sleep 0.25',
            '_',
            parsed.toString(),
          ],
          env: { DISPLAY: ':1' },
        });
        return { output: { ok: res.exitCode === 0, url: parsed.toString(), exec: res }, isError: res.exitCode !== 0 };
      }
      default:
        return { output: { error: `Unsupported box_gui_action: ${action}` }, isError: true };
    }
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

    if (toolName === 'message_agent') {
      if (!this.agentMessageFn) {
        return { output: { error: 'Inter-agent messaging is not configured' }, isError: true };
      }
      const message = String(args.message ?? args.content ?? args.text ?? '').trim();
      if (!message) {
        return { output: { error: 'message is required' }, isError: true };
      }
      const toAgentId =
        typeof args.toAgentId === 'string' && args.toAgentId.trim()
          ? args.toAgentId.trim()
          : typeof args.targetAgentId === 'string' && args.targetAgentId.trim()
            ? args.targetAgentId.trim()
            : typeof args.agentId === 'string' && args.agentId.trim()
              ? args.agentId.trim()
              : undefined;
      const toAgentName =
        typeof args.toAgentName === 'string' && args.toAgentName.trim()
          ? args.toAgentName.trim()
          : typeof args.name === 'string' && args.name.trim()
            ? args.name.trim()
            : undefined;
      const dispatchTurn = args.dispatchTurn !== false;
      const res = this.agentMessageFn({
        fromAgentId: agentId,
        userId,
        toAgentId,
        toAgentName,
        message,
        dispatchTurn,
      });
      return { output: res, isError: !res.ok };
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
      const client = await this.ensureBoxClient(agentId);
      if (client) {
        try {
          const res = await client.exec({
            cmd,
            cwd: typeof args.cwd === 'string' ? args.cwd : undefined,
            timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined,
          });
          const stdout = res.stdoutBase64 ? Buffer.from(res.stdout, 'base64').toString('utf8') : res.stdout;
          const stderr = res.stderrBase64 ? Buffer.from(res.stderr, 'base64').toString('utf8') : res.stderr;
          return { output: { ...res, stdout, stderr }, isError: res.exitCode !== 0 };
        } catch (err) {
          return { output: { error: err instanceof Error ? err.message : String(err) }, isError: true };
        }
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

    if (
      toolName === 'box_read_file' ||
      toolName === 'box_write_file' ||
      toolName === 'box_list_files' ||
      toolName === 'box_mkdir' ||
      toolName === 'box_screenshot' ||
      toolName === 'box_gui_action' ||
      toolName === 'box_request_takeover'
    ) {
      const client = await this.ensureBoxClient(agentId);
      if (!client) {
        return { output: { error: BOX_UNCONFIGURED_MSG }, isError: true };
      }

      try {
        if (toolName === 'box_read_file') {
          const filePath = String(args.path ?? '');
          const offset = typeof args.offset === 'number' ? Math.max(0, Math.floor(args.offset)) : 0;
          const length = typeof args.length === 'number' ? Math.max(1, Math.floor(args.length)) : 1048576;
          const res = await client.readFileChunk(filePath, offset, length);
          const content = Buffer.from(res.data, 'base64').toString('utf8');
          return {
            output: {
              path: res.path,
              content,
              offset: res.offset,
              length: res.length,
              size: res.size,
              eof: res.eof,
              sha256: res.sha256,
            },
          };
        }

        if (toolName === 'box_write_file') {
          const filePath = String(args.path ?? '');
          const content = String(args.content ?? '');
          const mkdirs = args.mkdirs !== false;
          const res = await client.writeFileChunk({
            path: filePath,
            offset: 0,
            data: Buffer.from(content, 'utf8').toString('base64'),
            truncate: true,
            mkdirs,
            final: true,
          });
          return { output: res };
        }

        if (toolName === 'box_list_files') {
          const dirPath = String(args.path ?? '/workspace');
          const hidden = Boolean(args.hidden);
          return { output: await client.listFiles(dirPath, hidden) };
        }

        if (toolName === 'box_mkdir') {
          const dirPath = String(args.path ?? '');
          return { output: await client.mkdir(dirPath) };
        }

        if (toolName === 'box_screenshot') {
          const format = args.format === 'jpeg' ? 'jpeg' : 'png';
          const scale = typeof args.scale === 'number' && args.scale > 0 && args.scale <= 1 ? args.scale : 1;
          const shot = await client.screenshot(format, 80, scale);
          const att = this.saveImageAttachment(
            agentId,
            userId,
            `box-screenshot.${format === 'jpeg' ? 'jpg' : 'png'}`,
            shot.bytes,
            shot.contentType,
            shot.width,
            shot.height,
            'Cloud computer screenshot',
          );
          return {
            output: {
              path: att.path,
              fileName: att.fileName,
              mimeType: att.mimeType,
              width: shot.width,
              height: shot.height,
              sizeBytes: shot.bytes.length,
            },
            imageAttachment: att,
          };
        }

        if (toolName === 'box_gui_action') {
          return await this.executeBoxGuiAction(client, args);
        }

        // box_request_takeover
        const status = await this.boxManager.ensureBox(agentId);
        const reason = String(args.reason ?? 'User takeover requested');
        const boxId = `box-${agentId}`;
        this.boxManager.setHandoff(agentId, {
          boxId,
          reason,
          vncUrl: status.vncUrl,
          requestedAtMs: Date.now(),
          active: true,
        });
        return {
          output: { ok: true, boxId, state: status.state, vncUrl: status.vncUrl, reason },
          handoffCard: { boxId, vncUrl: status.vncUrl, reason },
        };
      } catch (err) {
        return { output: { error: err instanceof Error ? err.message : String(err) }, isError: true };
      }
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

    const pluginEngine = getPluginEngine(this.db);
    if (pluginEngine.findEnabledTool(toolName)) {
      return await pluginEngine.executeTool(agentId, userId, toolName, args);
    }

    return { output: { error: `Unknown tool: ${toolName}` }, isError: true };
  }
}
