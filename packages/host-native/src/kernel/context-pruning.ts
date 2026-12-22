import type { ChatMessage } from './providers/types.js';

/**
 * Context-window budget estimation and historical tool-output pruning.
 *
 * Keeps recent turns full-fidelity while compacting oversized older tool results
 * so long agent sessions fit comfortably within provider context limits.
 */

export function estimateMessageTokens(msg: ChatMessage): number {
  let chars = (msg.content ?? '').length + 16;
  if (msg.role === 'assistant') {
    if (msg.reasoning) chars += msg.reasoning.length;
    if (msg.toolCalls) chars += JSON.stringify(msg.toolCalls).length;
  }
  const textTokens = Math.ceil(chars / 3.5);
  const imgTokens = msg.role === 'user' && msg.images ? msg.images.length * 1000 : 0;
  return textTokens + imgTokens;
}

export function estimateMessagesTokens(messages: ChatMessage[]): number {
  let sum = 0;
  for (const m of messages) sum += estimateMessageTokens(m);
  return sum;
}

export function pruneToolMessagesForWindow(
  messages: ChatMessage[],
  opts: { maxContextTokens?: number; protectTailMessages?: number; maxOldToolChars?: number } = {},
): { messages: ChatMessage[]; prunedCount: number; estimatedTokens: number } {
  const maxTokens = Math.max(8_000, opts.maxContextTokens ?? 128_000);
  const protectTail = Math.max(4, opts.protectTailMessages ?? 12);
  const maxOldChars = Math.max(200, opts.maxOldToolChars ?? 600);

  const initialTokens = estimateMessagesTokens(messages);
  if (initialTokens <= Math.floor(maxTokens * 0.78)) {
    return { messages, prunedCount: 0, estimatedTokens: initialTokens };
  }

  const cutoff = Math.max(1, messages.length - protectTail);
  let prunedCount = 0;
  const out = messages.map((m, idx) => {
    if (idx < cutoff && m.role === 'tool' && m.content.length > maxOldChars) {
      prunedCount += 1;
      const head = m.content.slice(0, Math.floor(maxOldChars * 0.7));
      return {
        ...m,
        content: `${head}\n...[pruned old tool output (${m.content.length} chars) to preserve context budget]`,
      };
    }
    return m;
  });

  return {
    messages: out,
    prunedCount,
    estimatedTokens: estimateMessagesTokens(out),
  };
}
