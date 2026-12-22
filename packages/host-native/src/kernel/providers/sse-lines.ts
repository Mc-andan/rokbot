/**
 * Server-Sent Events parsing plus the shared HTTP driver used by every streaming adapter.
 *
 * `parseSse` follows the WHATWG event-stream rules: lines end in CRLF, LF or CR (a CR at the
 * end of one chunk followed by LF at the start of the next counts as one line break), `data:`
 * lines are joined with "\n", comment lines (leading ":") are ignored, one space after the
 * colon is stripped, and an event is dispatched on a blank line. For robustness a pending
 * event is also dispatched when the stream ends without a trailing blank line.
 */

import { ProviderError, type FetchLike, type StreamEvent } from './types.js';

export interface SseEvent {
  event?: string;
  data: string;
  id?: string;
}

export async function* parseSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buf = '';
  let dataLines: string[] = [];
  let hasData = false;
  let eventName: string | undefined;
  let lastId: string | undefined;

  const takeEvent = (): SseEvent | undefined => {
    const ev: SseEvent | undefined = hasData ? { data: dataLines.join('\n') } : undefined;
    if (ev) {
      if (eventName !== undefined && eventName !== '') ev.event = eventName;
      if (lastId !== undefined) ev.id = lastId;
    }
    dataLines = [];
    hasData = false;
    eventName = undefined;
    return ev;
  };

  const processLine = (line: string): SseEvent | undefined => {
    if (line === '') return takeEvent();
    if (line.charCodeAt(0) === 58 /* ':' */) return undefined;
    const colon = line.indexOf(':');
    let field: string;
    let value: string;
    if (colon === -1) {
      field = line;
      value = '';
    } else {
      field = line.slice(0, colon);
      value = line.slice(colon + 1);
      if (value.charCodeAt(0) === 32 /* ' ' */) value = value.slice(1);
    }
    switch (field) {
      case 'data':
        dataLines.push(value);
        hasData = true;
        break;
      case 'event':
        eventName = value;
        break;
      case 'id':
        if (!value.includes('\0')) lastId = value;
        break;
      default:
        // `retry` and unknown fields are ignored.
        break;
    }
    return undefined;
  };

  let finishedCleanly = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buf += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let start = 0;
      for (let i = 0; i < buf.length; i++) {
        const c = buf.charCodeAt(i);
        if (c !== 10 && c !== 13) continue;
        // A trailing CR may be the first half of a CRLF split across chunks: wait for more.
        if (c === 13 && i === buf.length - 1 && !done) break;
        const line = buf.slice(start, i);
        if (c === 13 && buf.charCodeAt(i + 1) === 10) i++;
        start = i + 1;
        const ev = processLine(line);
        if (ev) yield ev;
      }
      buf = buf.slice(start);
      if (done) {
        if (buf.length > 0) {
          const ev = processLine(buf);
          buf = '';
          if (ev) yield ev;
        }
        const tail = takeEvent();
        if (tail) yield tail;
        finishedCleanly = true;
        return;
      }
    }
  } finally {
    if (finishedCleanly) {
      reader.releaseLock();
    } else {
      // Early exit (consumer stopped or read failed): tear the connection down.
      reader.cancel().catch(() => undefined);
    }
  }
}

// ---------------------------------------------------------------------------
// Shared helpers for the HTTP adapters.
// ---------------------------------------------------------------------------

export type DoneReason = Extract<StreamEvent, { type: 'done' }>['stopReason'];

/** Per-format state machine that turns SSE events into normalised stream events. */
export interface StreamDecoder {
  /** May throw ProviderError for in-stream error events. */
  push(ev: SseEvent): StreamEvent[];
  /** True once the decoder saw the format's terminal event; the driver stops reading. */
  readonly finished: boolean;
  /** Trailing events (e.g. pending tool calls) and the final stop reason. */
  finish(): { events: StreamEvent[]; stopReason: DoneReason };
}

export interface DriveOptions {
  providerId: string;
  fetchImpl: FetchLike;
  url: string;
  headers: Record<string, string>;
  payload: unknown;
  signal?: AbortSignal;
  idleTimeoutMs?: number;
}

export function joinUrl(baseUrl: string, path: string): string {
  return baseUrl.replace(/\/+$/, '') + path;
}

export function isRetryableStatus(status: number): boolean {
  return status >= 500 || status === 429;
}

export function errorMessageFromBody(text: string, status: number): string {
  const trimmed = text.trim();
  if (trimmed) {
    try {
      const j = JSON.parse(trimmed) as unknown;
      const msg = pickErrorMessage(j);
      if (msg) return msg;
    } catch {
      // not JSON
    }
    return trimmed.length > 500 ? `${trimmed.slice(0, 500)}…` : trimmed;
  }
  return `HTTP ${status}`;
}

/** Extracts a human-readable message from common error envelope shapes. */
export function pickErrorMessage(j: unknown): string | undefined {
  if (!j || typeof j !== 'object') return typeof j === 'string' && j ? j : undefined;
  const o = j as Record<string, unknown>;
  const err = o.error;
  if (typeof err === 'string' && err) return err;
  if (err && typeof err === 'object') {
    const m = (err as Record<string, unknown>).message;
    if (typeof m === 'string' && m) return m;
  }
  if (typeof o.message === 'string' && o.message) return o.message;
  if (typeof o.detail === 'string' && o.detail) return o.detail;
  return undefined;
}

function isAbortError(e: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  const name = (e as { name?: unknown } | null)?.name;
  return name === 'AbortError';
}

function describe(e: unknown): string {
  if (e instanceof Error) {
    const cause = (e as Error & { cause?: unknown }).cause;
    const causeMsg = cause instanceof Error ? cause.message : undefined;
    return causeMsg && causeMsg !== e.message ? `${e.message} (${causeMsg})` : e.message;
  }
  return String(e);
}

export function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Parses tool-call arguments; falls back to `{ _raw }` when the JSON is invalid or not an object. */
export function parseToolArgs(raw: string): Record<string, unknown> {
  if (raw.trim() === '') return {};
  const v = safeJson(raw);
  if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  return { _raw: raw };
}

let idCounter = 0;
export function makeCallId(prefix = 'call'): string {
  idCounter = (idCounter + 1) % 1_000_000;
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * POSTs `payload` as JSON, validates the response and feeds the SSE body through `decoder`.
 * - abort (before or during the stream) → yields `done: cancelled` and returns quietly;
 * - non-2xx → throws ProviderError (retryable for 5xx / 429);
 * - network failure → throws retryable ProviderError (status null).
 * On success the stream always ends with exactly one `done` event.
 */
export async function* driveSseStream(opts: DriveOptions, decoder: StreamDecoder): AsyncGenerator<StreamEvent> {
  const { signal, providerId } = opts;
  const cancelled: StreamEvent = { type: 'done', stopReason: 'cancelled' };
  if (signal?.aborted) {
    yield cancelled;
    return;
  }

  let res: Response;
  try {
    res = await opts.fetchImpl(opts.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'text/event-stream', ...opts.headers },
      body: JSON.stringify(opts.payload),
      signal,
    });
  } catch (e) {
    if (isAbortError(e, signal)) {
      yield cancelled;
      return;
    }
    throw new ProviderError(`Network error: ${describe(e)}`, null, true, providerId);
  }

  if (!res.ok) {
    let text = '';
    try {
      text = await res.text();
    } catch (e) {
      if (isAbortError(e, signal)) {
        yield cancelled;
        return;
      }
    }
    throw new ProviderError(errorMessageFromBody(text, res.status), res.status, isRetryableStatus(res.status), providerId);
  }
  const ct = (res.headers?.get?.('content-type') ?? '').toLowerCase();
  if (ct.includes('text/html')) {
    throw new ProviderError('Upstream returned HTML instead of an API stream', 502, true, providerId);
  }
  if (!res.body) {
    throw new ProviderError('Upstream returned an empty body', res.status, true, providerId);
  }

  const idleTimeoutMs = opts.idleTimeoutMs ?? 90_000;
  let idleTimedOut = false;
  const combinedController = new AbortController();
  const onCallerAbort = () => combinedController.abort();
  signal?.addEventListener('abort', onCallerAbort, { once: true });

  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const resetIdleTimer = () => {
    if (idleTimer) clearTimeout(idleTimer);
    if (idleTimeoutMs > 0) {
      idleTimer = setTimeout(() => {
        idleTimedOut = true;
        combinedController.abort();
      }, idleTimeoutMs);
    }
  };
  resetIdleTimer();

  try {
    for await (const ev of parseSse(res.body)) {
      resetIdleTimer();
      if (combinedController.signal.aborted) break;
      for (const out of decoder.push(ev)) yield out;
      if (decoder.finished) break;
    }
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    if (idleTimedOut && !signal?.aborted) {
      throw new ProviderError(`Stream idle timeout after ${idleTimeoutMs}ms`, 504, true, providerId);
    }
    if (isAbortError(e, signal)) {
      yield cancelled;
      return;
    }
    throw new ProviderError(`Stream error: ${describe(e)}`, null, true, providerId);
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    signal?.removeEventListener('abort', onCallerAbort);
  }

  if (idleTimedOut && !signal?.aborted) {
    throw new ProviderError(`Stream idle timeout after ${idleTimeoutMs}ms`, 504, true, providerId);
  }
  if (signal?.aborted) {
    yield cancelled;
    return;
  }
  const { events, stopReason } = decoder.finish();
  for (const ev of events) yield ev;
  yield { type: 'done', stopReason };
}
