/**
 * LLM provider abstraction used by the turn loop.
 * Every adapter (OpenAI Chat Completions, OpenAI Responses, Anthropic Messages, Demo)
 * turns a normalised request into a stream of normalised events.
 */

export type ApiFormat = 'openai' | 'openai-responses' | 'anthropic' | 'demo';

export interface ToolCall {
  id: string;
  name: string;
  /** Parsed JSON arguments. */
  arguments: Record<string, unknown>;
}

export interface ThinkingBlock {
  thinking: string;
  signature?: string;
}

export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string; images?: { mimeType: string; base64: string }[] }
  | {
      role: 'assistant';
      content: string;
      toolCalls?: ToolCall[];
      reasoning?: string;
      thinkingBlocks?: ThinkingBlock[];
    }
  | { role: 'tool'; toolCallId: string; name: string; content: string; isError?: boolean };

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema object for the arguments. */
  parameters: Record<string, unknown>;
}

export interface StreamRequest {
  model: string;
  messages: ChatMessage[];
  tools?: ToolSpec[];
  /** "default" or a provider-specific effort string such as "low" | "medium" | "high". */
  effort?: string;
  maxOutputTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  /** Free-form metadata (agent id, group context) that the Demo provider can use. */
  metadata?: Record<string, unknown>;
}

export interface Usage {
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite?: number;
  reasoning?: number;
}

export type StreamEvent =
  | { type: 'text'; delta: string }
  | { type: 'reasoning'; delta: string }
  | { type: 'reasoning-signature'; signature: string; thinking?: string }
  /** Emitted once a tool call is complete (arguments fully parsed). */
  | { type: 'tool-call'; call: ToolCall }
  | { type: 'usage'; usage: Usage }
  | { type: 'done'; stopReason: 'stop' | 'tool_calls' | 'length' | 'error' | 'cancelled' };

export interface ProviderConfig {
  id: string;
  name: string;
  apiFormat: ApiFormat;
  baseUrl: string;
  apiKey?: string;
  authMode?: 'api-key' | 'oauth';
  /** Extra headers (optional). */
  headers?: Record<string, string>;
}

export interface LlmProvider {
  readonly id: string;
  readonly apiFormat: ApiFormat;
  stream(req: StreamRequest): AsyncIterable<StreamEvent>;
}

/** Error thrown by adapters for non-2xx upstream responses. `retryable` drives fallback routing. */
export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly status: number | null,
    public readonly retryable: boolean,
    public readonly providerId?: string,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
