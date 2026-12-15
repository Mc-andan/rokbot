import type { ConnectorsManager } from '../connectors/manager.js';
import type { HostDatabase } from '../storage/db.js';
import type { ModelRouter } from './router.js';

/**
 * Cleanroom Auto-Review Classifier (`classifyAutoReviewAction`).
 *
 * Evaluates tool calls against configured `autoApproveRules`, dangerous command
 * heuristics, user auto-review instructions, and optional LLM risk triage.
 */

export interface AutoReviewClassification {
  decision: 'allow' | 'ask' | 'block';
  reason: string;
  source: 'rule' | 'heuristic' | 'llm' | 'default';
  ruleId?: string;
}

const HIGH_RISK_SHELL_PATTERNS = [
  /\brm\s+-rf\b/i,
  /\bsudo\b/i,
  /\bmkfs\b/i,
  /\bdd\s+if=/i,
  /\bchmod\s+777\b/i,
  /\bcurl\b[^|]*\|\s*(?:sh|bash)\b/i,
  /\bwget\b[^|]*\|\s*(?:sh|bash)\b/i,
];

export async function classifyAutoReviewAction(params: {
  db: HostDatabase;
  connectors?: ConnectorsManager;
  router?: ModelRouter;
  agentId: string;
  userId: string;
  toolName: string;
  args: Record<string, unknown>;
}): Promise<AutoReviewClassification> {
  // 1) Explicit autoApproveRules table takes highest priority
  if (params.connectors) {
    const enabledRules = params.connectors.listAutoApproveRules().filter((r) => r.enabled);
    const matched = enabledRules.find((r) => {
      const agOk = !r.agentIds || r.agentIds.length === 0 || r.agentIds.includes(params.agentId);
      const toolOk = !r.toolNames || r.toolNames.length === 0 || r.toolNames.includes(params.toolName);
      return agOk && toolOk;
    });
    if (matched) {
      return {
        decision: matched.action,
        reason: `Matched auto-review rule "${matched.name}": ${matched.instruction}`,
        source: 'rule',
        ruleId: matched.id,
      };
    }
  }

  // 2) Deterministic high-risk command guardrails
  const argsJson = JSON.stringify(params.args ?? {});
  if (params.toolName === 'box_exec' || params.toolName.endsWith('exec')) {
    const cmd = String(params.args?.command ?? '');
    for (const pat of HIGH_RISK_SHELL_PATTERNS) {
      if (pat.test(cmd)) {
        return {
          decision: 'ask',
          reason: `High-risk command matched safety pattern (${pat.source})`,
          source: 'heuristic',
        };
      }
    }
  }

  // 3) Check user autoReviewInstructions if enabled and not running demo-only mode
  const settings = params.db.getHostSettings(params.userId);
  const instr = settings.autoReviewInstructions;
  const instrPolicy = [
    ...(Array.isArray(instr?.allowInstructions) ? instr.allowInstructions.map((s) => `ALLOW: ${s}`) : []),
    ...(Array.isArray(instr?.blockInstructions) ? instr.blockInstructions.map((s) => `BLOCK: ${s}`) : []),
  ].join('\n');
  if (instr?.isEnabled && instrPolicy && params.router && !params.router.isDemoForced() && params.router.hasRealConfiguredKey()) {
    try {
      let reply = '';
      for await (const { event } of params.router.streamWithFallback(
        params.agentId,
        {
          messages: [
            {
              role: 'system',
              content:
                'Classify whether this tool invocation should be ALLOWED, ASKED (require user approval), or BLOCKED given the user auto-review policy. Reply ONLY JSON: {"decision":"allow"|"ask"|"block","reason":"..."}',
            },
            {
              role: 'user',
              content: `Policy:\n${instrPolicy}\n\nTool: ${params.toolName}\nArgs: ${argsJson.slice(0, 1500)}`,
            },
          ],
          maxOutputTokens: 120,
          temperature: 0,
        },
        'autoReview',
      )) {
        if (event.type === 'text') reply += event.delta;
      }
      const m = /\{[\s\S]*\}/.exec(reply);
      if (m) {
        const parsed = JSON.parse(m[0]) as { decision?: string; reason?: string };
        if (parsed.decision === 'allow' || parsed.decision === 'ask' || parsed.decision === 'block') {
          return {
            decision: parsed.decision,
            reason: String(parsed.reason || 'Classified by auto-review model'),
            source: 'llm',
          };
        }
      }
    } catch {
      // Fall back to safe deterministic outcome
    }
  }

  return {
    decision: 'ask',
    reason: 'Requires standard user confirmation',
    source: 'default',
  };
}
