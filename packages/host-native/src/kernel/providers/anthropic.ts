/**
 * Anthropic Messages API streaming adapter (`apiFormat: 'anthropic'`).
 * POSTs to `{baseUrl}/messages` with `x-api-key` and `anthropic-version: 2023-06-01`.
 */

import {
  driveSseStream,
  joinUrl,
  makeCallId,
  parseToolArgs,
  pickErrorMessage,
  safeJson,
  type DoneReason,
  type SseEvent,
  type StreamDecoder,
} from './sse-lines.js';
import {
  ProviderError,
  type ChatMessage,
  type FetchLike,
  type LlmProvider,
  type ProviderConfig,
  type StreamEvent,
  type StreamRequest,
  type Usage,
} from './types.js';

const ANTHROPIC_VERSION = '2023-06-01';
const DEFAULT_MAX_TOKENS = 4096;

const THINKING_BUDGETS: Record<string, number> = {
  low: 2048,
  medium: 8192,
  high: 16384,
};

interface PendingToolBlock {
  index: number;
  id: string;
  name: string;
  argsJson: string;
}

function buildMessagesAndSystem(messages: ChatMessage[]): {
  system?: string;
  mapped: Record<string, unknown>[];
} {
  const systemParts: string[] = [];
  const mapped: Record<string, unknown>[] = [];

  for (const m of messages) {
    switch (m.role) {
      case 'system':
        if (m.content) systemParts.push(m.content);
        break;
      case 'user': {
        if (!m.images || m.images.length === 0) {
          mapped.push({ role: 'user', content: m.content });
        } else {
          const blocks: Record<string, unknown>[] = m.images.map((img) => ({
            type: 'image',
            source: {
              type: 'base64',
              media_type: img.mimeType,
              data: img.base64,
            },
          }));
          if (m.content !== '') {
            blocks.push({ type: 'text', text: m.content });
          }
          mapped.push({ role: 'user', content: blocks });
        }
        break;
      }
      case 'assistant': {
        if ((!m.toolCalls || m.toolCalls.length === 0) && (!m.thinkingBlocks || m.thinkingBlocks.length === 0)) {
          mapped.push({ role: 'assistant', content: m.content });
        } else {
          const blocks: Record<string, unknown>[] = [];
          if (m.thinkingBlocks && m.thinkingBlocks.length > 0) {
            for (const tb of m.thinkingBlocks) {
              if (tb.thinking) {
                blocks.push({
                  type: 'thinking',
                  thinking: tb.thinking,
                  ...(tb.signature ? { signature: tb.signature } : {}),
                });
              }
            }
          }
          if (m.content !== '') {
            blocks.push({ type: 'text', text: m.content });
          }
          for (const tc of m.toolCalls ?? []) {
            blocks.push({
              type: 'tool_use',
              id: tc.id,
              name: tc.name,
              input: tc.arguments,
            });
          }
          mapped.push({ role: 'assistant', content: blocks });
        }
        break;
      }
      case 'tool': {
        const block: Record<string, unknown> = {
          type: 'tool_result',
          tool_use_id: m.toolCallId,
          content: m.content,
        };
        if (m.isError) block.is_error = true;

        const prev = mapped[mapped.length - 1];
        if (
          prev &&
          prev.role === 'user' &&
          Array.isArray(prev.content) &&
          (prev.content as Record<string, unknown>[]).every((b) => b.type === 'tool_result')
        ) {
          (prev.content as Record<string, unknown>[]).push(block);
        } else {
          mapped.push({ role: 'user', content: [block] });
        }
        break;
      }
    }
  }

  return {
    system: systemParts.length > 0 ? systemParts.join('\n\n') : undefined,
    mapped,
  };
}

function mapStopReason(raw: unknown, sawToolUse: boolean): DoneReason {
  switch (raw) {
    case 'tool_use':
      return 'tool_calls';
    case 'max_tokens':
      return 'length';
    case 'end_turn':
    case 'stop_sequence':
    case 'pause_turn':
    case 'refusal':
      return 'stop';
    default:
      return sawToolUse ? 'tool_calls' : 'stop';
  }
}

function isRetryableStreamError(data: Record<string, unknown>): boolean {
  const err = data.error as Record<string, unknown> | undefined;
  const kind = typeof err?.type === 'string' ? err.type : undefined;
  if (
    kind === 'invalid_request_error' ||
    kind === 'authentication_error' ||
    kind === 'permission_error' ||
    kind === 'not_found_error'
  ) {
    return false;
  }
  return true;
}

class AnthropicDecoder implements StreamDecoder {
  finished = false;
  private readonly pendingBlocks = new Map<number, PendingToolBlock>();
  private readonly pendingThinking = new Map<number, { thinking: string; signature: string }>();
  private sawToolUse = false;
  private stopReason: unknown;
  private usage: Usage | undefined;
  private usageEmitted = false;

  constructor(private readonly providerId: string) {}

  private mergeUsage(raw: Record<string, unknown>): void {
    const prev = this.usage ?? { input: 0, output: 0 };
    const next: Usage = {
      input: typeof raw.input_tokens === 'number' ? raw.input_tokens : prev.input,
      output: typeof raw.output_tokens === 'number' ? raw.output_tokens : prev.output,
    };
    const cacheRead =
      typeof raw.cache_read_input_tokens === 'number'
        ? raw.cache_read_input_tokens
        : prev.cacheRead;
    const cacheWrite =
      typeof raw.cache_creation_input_tokens === 'number'
        ? raw.cache_creation_input_tokens
        : prev.cacheWrite;
    if (cacheRead !== undefined) next.cacheRead = cacheRead;
    if (cacheWrite !== undefined) next.cacheWrite = cacheWrite;
    this.usage = next;
  }

  push(ev: SseEvent): StreamEvent[] {
    const trimmed = ev.data.trim();
    if (!trimmed) return [];

    const parsed = safeJson(trimmed);
    if (!parsed || typeof parsed !== 'object') return [];
    const data = parsed as Record<string, unknown>;
    const eventType =
      typeof data.type === 'string' && data.type
        ? data.type
        : ev.event ?? '';

    switch (eventType) {
      case 'message_start': {
        const msg = data.message as Record<string, unknown> | undefined;
        if (msg?.usage && typeof msg.usage === 'object') {
          this.mergeUsage(msg.usage as Record<string, unknown>);
        }
        return [];
      }

      case 'content_block_start': {
        const index = typeof data.index === 'number' ? data.index : 0;
        const block = data.content_block as Record<string, unknown> | undefined;
        if (!block) return [];
        switch (block.type) {
          case 'tool_use': {
            this.sawToolUse = true;
            this.pendingBlocks.set(index, {
              index,
              id: typeof block.id === 'string' && block.id ? block.id : makeCallId('toolu'),
              name: typeof block.name === 'string' ? block.name : '',
              argsJson: '',
            });
            return [];
          }
          case 'text':
            if (typeof block.text === 'string' && block.text.length > 0) {
              return [{ type: 'text', delta: block.text }];
            }
            return [];
          case 'thinking': {
            const sig = typeof block.signature === 'string' ? block.signature : '';
            const txt = typeof block.thinking === 'string' ? block.thinking : '';
            this.pendingThinking.set(index, { thinking: txt, signature: sig });
            if (txt.length > 0) {
              return [{ type: 'reasoning', delta: txt }];
            }
            return [];
          }
          default:
            return [];
        }
      }

      case 'content_block_delta': {
        const index = typeof data.index === 'number' ? data.index : 0;
        const delta = data.delta as Record<string, unknown> | undefined;
        if (!delta) return [];
        switch (delta.type) {
          case 'text_delta':
            if (typeof delta.text === 'string' && delta.text.length > 0) {
              return [{ type: 'text', delta: delta.text }];
            }
            return [];
          case 'thinking_delta': {
            if (typeof delta.thinking === 'string' && delta.thinking.length > 0) {
              const cur = this.pendingThinking.get(index) ?? { thinking: '', signature: '' };
              cur.thinking += delta.thinking;
              this.pendingThinking.set(index, cur);
              return [{ type: 'reasoning', delta: delta.thinking }];
            }
            return [];
          }
          case 'signature_delta': {
            if (typeof delta.signature === 'string' && delta.signature.length > 0) {
              const cur = this.pendingThinking.get(index) ?? { thinking: '', signature: '' };
              cur.signature += delta.signature;
              this.pendingThinking.set(index, cur);
            }
            return [];
          }
          case 'input_json_delta': {
            const pending = this.pendingBlocks.get(index);
            if (pending && typeof delta.partial_json === 'string') {
              pending.argsJson += delta.partial_json;
            }
            return [];
          }
          default:
            return [];
        }
      }

      case 'content_block_stop': {
        const index = typeof data.index === 'number' ? data.index : 0;
        const think = this.pendingThinking.get(index);
        if (think) {
          this.pendingThinking.delete(index);
          if (think.signature) {
            return [{ type: 'reasoning-signature', signature: think.signature, thinking: think.thinking }];
          }
          return [];
        }
        const pending = this.pendingBlocks.get(index);
        if (!pending) return [];
        this.pendingBlocks.delete(index);
        return [
          {
            type: 'tool-call',
            call: {
              id: pending.id,
              name: pending.name,
              arguments: parseToolArgs(pending.argsJson),
            },
          },
        ];
      }

      case 'message_delta': {
        const out: StreamEvent[] = [];
        const delta = data.delta as Record<string, unknown> | undefined;
        if (delta?.stop_reason !== undefined && delta.stop_reason !== null) {
          this.stopReason = delta.stop_reason;
        }
        if (data.usage && typeof data.usage === 'object') {
          this.mergeUsage(data.usage as Record<string, unknown>);
          if (this.usage) {
            this.usageEmitted = true;
            out.push({ type: 'usage', usage: this.usage });
          }
        }
        return out;
      }

      case 'message_stop':
        this.finished = true;
        return [];

      case 'error': {
        const msg = pickErrorMessage(data) ?? 'Anthropic stream error';
        throw new ProviderError(msg, null, isRetryableStreamError(data), this.providerId);
      }

      default:
        return [];
    }
  }

  finish(): { events: StreamEvent[]; stopReason: DoneReason } {
    const events: StreamEvent[] = [];
    const remaining = [...this.pendingBlocks.values()].sort((a, b) => a.index - b.index);
    for (const pending of remaining) {
      events.push({
        type: 'tool-call',
        call: {
          id: pending.id,
          name: pending.name,
          arguments: parseToolArgs(pending.argsJson),
        },
      });
    }
    this.pendingBlocks.clear();
    if (this.usage && !this.usageEmitted) {
      this.usageEmitted = true;
      events.push({ type: 'usage', usage: this.usage });
    }
    return {
      events,
      stopReason: mapStopReason(this.stopReason, this.sawToolUse),
    };
  }
}

export function buildAnthropicMessagesUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  if (trimmed.endsWith('/messages')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.pathname === '' || parsed.pathname === '/') {
      return `${trimmed}/v1/messages`;
    }
  } catch {
    // non-URL relative base path
  }
  return joinUrl(trimmed, '/messages');
}

export function createAnthropicProvider(
  cfg: ProviderConfig,
  fetchImpl: FetchLike = globalThis.fetch as FetchLike,
): LlmProvider {
  const url = buildAnthropicMessagesUrl(cfg.baseUrl);

  return {
    id: cfg.id,
    apiFormat: 'anthropic',
    stream(req: StreamRequest): AsyncIterable<StreamEvent> {
      const { system, mapped } = buildMessagesAndSystem(req.messages);
      const thinkingBudget = req.effort ? THINKING_BUDGETS[req.effort] : undefined;
      const maxTokens =
        req.maxOutputTokens ??
        (thinkingBudget !== undefined ? Math.max(DEFAULT_MAX_TOKENS, thinkingBudget + 4096) : DEFAULT_MAX_TOKENS);

      const payload: Record<string, unknown> = {
        model: req.model,
        messages: mapped,
        max_tokens: maxTokens,
        stream: true,
      };
      if (system !== undefined) {
        payload.system = system;
      }
      if (req.tools && req.tools.length > 0) {
        payload.tools = req.tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.parameters,
        }));
      }
      if (thinkingBudget !== undefined) {
        payload.thinking = { type: 'enabled', budget_tokens: thinkingBudget };
      } else if (req.temperature !== undefined) {
        payload.temperature = req.temperature;
      }

      const headers: Record<string, string> = {
        'anthropic-version': ANTHROPIC_VERSION,
      };
      if (cfg.authMode === 'oauth') {
        if (cfg.apiKey) {
          headers.Authorization = `Bearer ${cfg.apiKey}`;
        }
        headers['anthropic-beta'] = 'oauth-2025-04-20';
      } else if (cfg.apiKey) {
        headers['x-api-key'] = cfg.apiKey;
      }
      if (cfg.headers) {
        Object.assign(headers, cfg.headers);
      }

      return driveSseStream(
        {
          providerId: cfg.id,
          fetchImpl,
          url,
          headers,
          payload,
          signal: req.signal,
        },
        new AnthropicDecoder(cfg.id),
      );
    },
  };
}
