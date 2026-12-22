/**
 * OpenAI Chat Completions streaming adapter (`apiFormat: 'openai'`).
 * POSTs to `{baseUrl}/chat/completions` and decodes SSE `chat.completion.chunk` deltas.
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

interface PendingToolCall {
  index: number;
  id: string;
  name: string;
  args: string;
}

function mapMessage(m: ChatMessage): Record<string, unknown> {
  switch (m.role) {
    case 'system':
      return { role: 'system', content: m.content };
    case 'user': {
      if (!m.images || m.images.length === 0) {
        return { role: 'user', content: m.content };
      }
      const parts: Record<string, unknown>[] = [];
      if (m.content !== '') {
        parts.push({ type: 'text', text: m.content });
      }
      for (const img of m.images) {
        parts.push({
          type: 'image_url',
          image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
        });
      }
      return { role: 'user', content: parts };
    }
    case 'assistant': {
      const out: Record<string, unknown> = {
        role: 'assistant',
        content: m.content === '' && m.toolCalls && m.toolCalls.length > 0 ? null : m.content,
      };
      if (m.toolCalls && m.toolCalls.length > 0) {
        out.tool_calls = m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.arguments),
          },
        }));
      }
      return out;
    }
    case 'tool':
      return {
        role: 'tool',
        tool_call_id: m.toolCallId,
        content: m.content,
      };
  }
}

function mapFinishReason(raw: unknown, hasToolCalls: boolean): DoneReason {
  switch (raw) {
    case 'tool_calls':
    case 'function_call':
      return 'tool_calls';
    case 'length':
      return 'length';
    case 'stop':
    case 'content_filter':
      return 'stop';
    default:
      return hasToolCalls ? 'tool_calls' : 'stop';
  }
}

function parseUsage(raw: Record<string, unknown>): Usage {
  const input = typeof raw.prompt_tokens === 'number' ? raw.prompt_tokens : 0;
  const output = typeof raw.completion_tokens === 'number' ? raw.completion_tokens : 0;
  const promptDetails = raw.prompt_tokens_details as Record<string, unknown> | undefined;
  const completionDetails = raw.completion_tokens_details as Record<string, unknown> | undefined;
  const usage: Usage = { input, output };
  if (typeof promptDetails?.cached_tokens === 'number') {
    usage.cacheRead = promptDetails.cached_tokens;
  }
  if (typeof completionDetails?.reasoning_tokens === 'number') {
    usage.reasoning = completionDetails.reasoning_tokens;
  }
  return usage;
}

class OpenAiChatDecoder implements StreamDecoder {
  finished = false;
  private readonly pendingCalls = new Map<number, PendingToolCall>();
  private finishReason: unknown;

  constructor(private readonly providerId: string) {}

  push(ev: SseEvent): StreamEvent[] {
    const trimmed = ev.data.trim();
    if (!trimmed) return [];
    if (trimmed === '[DONE]') {
      this.finished = true;
      return [];
    }

    const parsed = safeJson(trimmed);
    if (!parsed || typeof parsed !== 'object') return [];
    const chunk = parsed as Record<string, unknown>;

    if (chunk.error) {
      const msg = pickErrorMessage(chunk) ?? 'Upstream stream error';
      throw new ProviderError(msg, null, true, this.providerId);
    }

    const out: StreamEvent[] = [];
    const choices = Array.isArray(chunk.choices) ? chunk.choices : [];
    const choice = choices[0] as Record<string, unknown> | undefined;
    if (choice) {
      const delta = choice.delta as Record<string, unknown> | undefined;
      if (delta) {
        const reasoning =
          typeof delta.reasoning_content === 'string'
            ? delta.reasoning_content
            : typeof delta.reasoning === 'string'
              ? delta.reasoning
              : undefined;
        if (reasoning) {
          out.push({ type: 'reasoning', delta: reasoning });
        }

        if (typeof delta.content === 'string' && delta.content.length > 0) {
          out.push({ type: 'text', delta: delta.content });
        }

        if (Array.isArray(delta.tool_calls)) {
          for (const item of delta.tool_calls) {
            if (!item || typeof item !== 'object') continue;
            const tc = item as Record<string, unknown>;
            const idx = typeof tc.index === 'number' ? tc.index : 0;
            let acc = this.pendingCalls.get(idx);
            if (!acc) {
              acc = { index: idx, id: '', name: '', args: '' };
              this.pendingCalls.set(idx, acc);
            }
            if (typeof tc.id === 'string' && tc.id) acc.id = tc.id;
            const fn = tc.function as Record<string, unknown> | undefined;
            if (fn) {
              if (typeof fn.name === 'string' && fn.name) acc.name += fn.name;
              if (typeof fn.arguments === 'string') acc.args += fn.arguments;
            }
          }
        }
      }

      if (choice.finish_reason !== undefined && choice.finish_reason !== null) {
        this.finishReason = choice.finish_reason;
      }
    }

    if (chunk.usage && typeof chunk.usage === 'object') {
      out.push({ type: 'usage', usage: parseUsage(chunk.usage as Record<string, unknown>) });
    }

    return out;
  }

  finish(): { events: StreamEvent[]; stopReason: DoneReason } {
    const sorted = [...this.pendingCalls.values()].sort((a, b) => a.index - b.index);
    const events: StreamEvent[] = sorted.map((tc) => ({
      type: 'tool-call',
      call: {
        id: tc.id || makeCallId(),
        name: tc.name,
        arguments: parseToolArgs(tc.args),
      },
    }));
    return {
      events,
      stopReason: mapFinishReason(this.finishReason, sorted.length > 0),
    };
  }
}

export function createOpenAiChatProvider(
  cfg: ProviderConfig,
  fetchImpl: FetchLike = globalThis.fetch as FetchLike,
): LlmProvider {
  const url = joinUrl(cfg.baseUrl, '/chat/completions');

  return {
    id: cfg.id,
    apiFormat: 'openai',
    stream(req: StreamRequest): AsyncIterable<StreamEvent> {
      const payload: Record<string, unknown> = {
        model: req.model,
        messages: req.messages.map(mapMessage),
        stream: true,
        stream_options: { include_usage: true },
      };

      if (req.tools && req.tools.length > 0) {
        payload.tools = req.tools.map((t) => ({
          type: 'function',
          function: {
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          },
        }));
      }

      if (req.effort && req.effort !== 'default') {
        payload.reasoning_effort = req.effort;
      }
      if (req.maxOutputTokens !== undefined) {
        payload.max_tokens = req.maxOutputTokens;
      }
      if (req.temperature !== undefined) {
        payload.temperature = req.temperature;
      }

      const headers: Record<string, string> = {};
      if (cfg.apiKey) {
        headers.authorization = `Bearer ${cfg.apiKey}`;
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
        new OpenAiChatDecoder(cfg.id),
      );
    },
  };
}
