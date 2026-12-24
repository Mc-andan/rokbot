/**
 * OpenAI Responses API streaming adapter (`apiFormat: 'openai-responses'`).
 * POSTs to `{baseUrl}/responses` and decodes semantic SSE events.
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

interface PendingResponseCall {
  itemId: string;
  outputIndex: number;
  callId: string;
  name: string;
  args: string;
  emitted: boolean;
}

function buildInputAndInstructions(messages: ChatMessage[]): {
  instructions?: string;
  input: Record<string, unknown>[];
} {
  const systemParts: string[] = [];
  const input: Record<string, unknown>[] = [];

  for (const m of messages) {
    switch (m.role) {
      case 'system':
        if (m.content) systemParts.push(m.content);
        break;
      case 'user': {
        if (!m.images || m.images.length === 0) {
          input.push({ type: 'message', role: 'user', content: m.content });
        } else {
          const parts: Record<string, unknown>[] = [];
          if (m.content !== '') {
            parts.push({ type: 'input_text', text: m.content });
          }
          for (const img of m.images) {
            parts.push({
              type: 'input_image',
              image_url: `data:${img.mimeType};base64,${img.base64}`,
            });
          }
          input.push({ type: 'message', role: 'user', content: parts });
        }
        break;
      }
      case 'assistant': {
        if (m.content !== '' || !m.toolCalls || m.toolCalls.length === 0) {
          input.push({ type: 'message', role: 'assistant', content: m.content });
        }
        if (m.toolCalls) {
          for (const tc of m.toolCalls) {
            input.push({
              type: 'function_call',
              call_id: tc.id,
              name: tc.name,
              arguments: JSON.stringify(tc.arguments),
            });
          }
        }
        break;
      }
      case 'tool':
        input.push({
          type: 'function_call_output',
          call_id: m.toolCallId,
          output: m.content,
        });
        break;
    }
  }

  const instructions = systemParts.length > 0 ? systemParts.join('\n\n') : undefined;
  return { instructions, input };
}

function parseResponsesUsage(raw: Record<string, unknown>): Usage {
  const input = typeof raw.input_tokens === 'number' ? raw.input_tokens : 0;
  const output = typeof raw.output_tokens === 'number' ? raw.output_tokens : 0;
  const inputDetails = raw.input_tokens_details as Record<string, unknown> | undefined;
  const outputDetails = raw.output_tokens_details as Record<string, unknown> | undefined;
  const usage: Usage = { input, output };
  if (typeof inputDetails?.cached_tokens === 'number') {
    usage.cacheRead = inputDetails.cached_tokens;
  }
  if (typeof outputDetails?.reasoning_tokens === 'number') {
    usage.reasoning = outputDetails.reasoning_tokens;
  }
  return usage;
}

class OpenAiResponsesDecoder implements StreamDecoder {
  finished = false;
  private readonly callsByItemId = new Map<string, PendingResponseCall>();
  private readonly callsByIndex = new Map<number, PendingResponseCall>();
  private emittedToolCalls = 0;
  private stopReason: DoneReason | undefined;

  constructor(private readonly providerId: string) {}

  private findCall(data: Record<string, unknown>): PendingResponseCall | undefined {
    const itemId = typeof data.item_id === 'string' ? data.item_id : undefined;
    if (itemId && this.callsByItemId.has(itemId)) {
      return this.callsByItemId.get(itemId);
    }
    const idx = typeof data.output_index === 'number' ? data.output_index : undefined;
    if (idx !== undefined && this.callsByIndex.has(idx)) {
      return this.callsByIndex.get(idx);
    }
    return undefined;
  }

  push(ev: SseEvent): StreamEvent[] {
    const trimmed = ev.data.trim();
    if (!trimmed || trimmed === '[DONE]') {
      if (trimmed === '[DONE]') this.finished = true;
      return [];
    }

    const parsed = safeJson(trimmed);
    if (!parsed || typeof parsed !== 'object') return [];
    const data = parsed as Record<string, unknown>;
    const eventType =
      typeof data.type === 'string' && data.type
        ? data.type
        : ev.event ?? '';

    switch (eventType) {
      case 'response.output_text.delta': {
        if (typeof data.delta === 'string' && data.delta.length > 0) {
          return [{ type: 'text', delta: data.delta }];
        }
        return [];
      }

      case 'response.reasoning_summary_text.delta':
      case 'response.reasoning_text.delta': {
        if (typeof data.delta === 'string' && data.delta.length > 0) {
          return [{ type: 'reasoning', delta: data.delta }];
        }
        return [];
      }

      case 'response.output_item.added': {
        const item = data.item as Record<string, unknown> | undefined;
        if (item?.type !== 'function_call') return [];
        const outputIndex = typeof data.output_index === 'number' ? data.output_index : this.callsByIndex.size;
        const itemId = typeof item.id === 'string' && item.id ? item.id : `idx_${outputIndex}`;
        const callId = typeof item.call_id === 'string' && item.call_id ? item.call_id : itemId;
        const name = typeof item.name === 'string' ? item.name : '';
        const args = typeof item.arguments === 'string' ? item.arguments : '';
        const entry: PendingResponseCall = {
          itemId,
          outputIndex,
          callId,
          name,
          args,
          emitted: false,
        };
        this.callsByItemId.set(itemId, entry);
        this.callsByIndex.set(outputIndex, entry);
        return [];
      }

      case 'response.function_call_arguments.delta': {
        const entry = this.findCall(data);
        if (entry && typeof data.delta === 'string') {
          entry.args += data.delta;
        }
        return [];
      }

      case 'response.function_call_arguments.done': {
        const entry = this.findCall(data);
        if (entry && typeof data.arguments === 'string' && entry.args === '') {
          entry.args = data.arguments;
        }
        return [];
      }

      case 'response.output_item.done': {
        const item = data.item as Record<string, unknown> | undefined;
        if (!item || item.type !== 'function_call') return [];
        const itemId = typeof item.id === 'string' ? item.id : undefined;
        const outputIndex = typeof data.output_index === 'number' ? data.output_index : undefined;
        const entry =
          (itemId ? this.callsByItemId.get(itemId) : undefined) ??
          (outputIndex !== undefined ? this.callsByIndex.get(outputIndex) : undefined);

        if (entry?.emitted) return [];

        const callId =
          (typeof item.call_id === 'string' && item.call_id) ||
          entry?.callId ||
          (typeof item.id === 'string' && item.id) ||
          makeCallId();
        const name =
          (typeof item.name === 'string' && item.name) ||
          entry?.name ||
          '';
        const rawArgs =
          (typeof item.arguments === 'string' && item.arguments.length > 0
            ? item.arguments
            : undefined) ??
          entry?.args ??
          '';

        if (entry) entry.emitted = true;
        this.emittedToolCalls++;
        return [
          {
            type: 'tool-call',
            call: {
              id: callId,
              name,
              arguments: parseToolArgs(rawArgs),
            },
          },
        ];
      }

      case 'response.completed':
      case 'response.incomplete': {
        const out: StreamEvent[] = [];
        const resp = data.response as Record<string, unknown> | undefined;
        if (resp?.usage && typeof resp.usage === 'object') {
          out.push({ type: 'usage', usage: parseResponsesUsage(resp.usage as Record<string, unknown>) });
        }
        const incompleteDetails = resp?.incomplete_details as Record<string, unknown> | undefined;
        if (
          eventType === 'response.incomplete' ||
          (resp?.status === 'incomplete' && incompleteDetails?.reason === 'max_output_tokens')
        ) {
          this.stopReason = 'length';
        }
        this.finished = true;
        return out;
      }

      case 'response.failed':
      case 'error': {
        const resp = data.response as Record<string, unknown> | undefined;
        const errPayload = resp?.error ?? data.error ?? data;
        const msg = pickErrorMessage(errPayload) ?? 'Responses stream error';
        throw new ProviderError(msg, null, true, this.providerId);
      }

      default:
        return [];
    }
  }

  finish(): { events: StreamEvent[]; stopReason: DoneReason } {
    const events: StreamEvent[] = [];
    const remaining = [...this.callsByIndex.values()]
      .filter((c) => !c.emitted)
      .sort((a, b) => a.outputIndex - b.outputIndex);
    for (const c of remaining) {
      c.emitted = true;
      this.emittedToolCalls++;
      events.push({
        type: 'tool-call',
        call: {
          id: c.callId || makeCallId(),
          name: c.name,
          arguments: parseToolArgs(c.args),
        },
      });
    }
    const stopReason: DoneReason =
      this.stopReason ?? (this.emittedToolCalls > 0 ? 'tool_calls' : 'stop');
    return { events, stopReason };
  }
}

function extractChatGptAccountId(jwt?: string): string | null {
  if (!jwt) return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')) as Record<string, unknown>;
    const authClaim = payload['https://api.openai.com/auth'] as Record<string, unknown> | undefined;
    const id = authClaim?.chatgpt_account_id;
    return typeof id === 'string' && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
}

export function createOpenAiResponsesProvider(
  cfg: ProviderConfig,
  fetchImpl: FetchLike = globalThis.fetch as FetchLike,
): LlmProvider {
  const url = joinUrl(cfg.baseUrl, '/responses');
  const isCodexOAuth = cfg.authMode === 'oauth' && cfg.baseUrl.includes('chatgpt.com/backend-api/codex');

  return {
    id: cfg.id,
    apiFormat: 'openai-responses',
    stream(req: StreamRequest): AsyncIterable<StreamEvent> {
      const { instructions, input } = buildInputAndInstructions(req.messages);
      const payload: Record<string, unknown> = {
        model: req.model,
        input,
        stream: true,
      };
      if (isCodexOAuth) {
        payload.store = false;
        payload.instructions =
          instructions && instructions.trim() ? instructions : 'You are a helpful AI assistant.';
      } else if (instructions !== undefined) {
        payload.instructions = instructions;
      }
      if (req.tools && req.tools.length > 0) {
        payload.tools = req.tools.map((t) => ({
          type: 'function',
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        }));
      }
      if (req.effort && req.effort !== 'default') {
        payload.reasoning = { effort: req.effort };
      }
      if (!isCodexOAuth && req.maxOutputTokens !== undefined) {
        payload.max_output_tokens = req.maxOutputTokens;
      }
      if (!isCodexOAuth && req.temperature !== undefined) {
        payload.temperature = req.temperature;
      }

      const headers: Record<string, string> = {};
      if (cfg.apiKey) {
        headers.authorization = `Bearer ${cfg.apiKey}`;
      }
      if (isCodexOAuth) {
        headers.originator = 'codex_cli_rs';
        headers['OpenAI-Beta'] = 'responses=experimental';
        headers.Accept = 'text/event-stream';
        const acctId = extractChatGptAccountId(cfg.apiKey);
        if (acctId) {
          headers['ChatGPT-Account-Id'] = acctId;
        }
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
        new OpenAiResponsesDecoder(cfg.id),
      );
    },
  };
}
