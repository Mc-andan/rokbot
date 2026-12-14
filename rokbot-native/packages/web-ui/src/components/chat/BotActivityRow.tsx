import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { TolerantTranscriptEntry, ToolCallTranscriptEntry, ToolResultTranscriptEntry } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';

export type BotActivityState =
  | 'spawning'
  | 'thinking'
  | 'working'
  | 'typing'
  | 'needs-you'
  | 'celebrating'
  | 'turn-failed';

const TOOL_ACTIVITY_LABELS: ReadonlyArray<{
  match: (name: string) => boolean;
  zh: string;
  en: string;
}> = [
  { match: (n) => /web_?search|search_?web|tavily|perplexity|bing|google_search/.test(n), zh: '正在搜索网页…', en: 'Searching the web…' },
  { match: (n) => /web_?fetch|fetch_?url|read_?webpage|scrape|crawl/.test(n), zh: '正在阅读网页…', en: 'Reading webpage…' },
  { match: (n) => /browser_?nav|browser_?open|playwright|puppeteer|^browser/.test(n), zh: '正在操作浏览器…', en: 'Using browser…' },
  { match: (n) => /read_?file|view_?file|^cat$|get_file/.test(n), zh: '正在读取文件…', en: 'Reading file…' },
  { match: (n) => /write_?file|edit_?file|create_?file|patch_?file|replace_file/.test(n), zh: '正在编写文件…', en: 'Writing file…' },
  { match: (n) => /list_?dir|find_?by_?name|find_?files|glob|grep|ripgrep/.test(n), zh: '正在查找文件…', en: 'Searching files…' },
  { match: (n) => /move_?file|organize|rename_?file|delete_?file/.test(n), zh: '正在整理文件…', en: 'Organizing files…' },
  { match: (n) => /box_?exec|run_?command|^bash$|^shell$|^exec$|terminal/.test(n), zh: '正在运行命令…', en: 'Running command…' },
  { match: (n) => /python|node_eval|code_?interpreter|sandbox_run/.test(n), zh: '正在运行代码…', en: 'Running code…' },
  { match: (n) => /cua_?screenshot|screenshot|capture_screen/.test(n), zh: '正在查看屏幕…', en: 'Capturing screen…' },
  { match: (n) => /^cua_|^computer_|click|type_text|hotkey|launch_app/.test(n), zh: '正在操作电脑…', en: 'Using computer…' },
  { match: (n) => /generate_?image|image_?gen|dall_?e|imagen/.test(n), zh: '正在生成图片…', en: 'Generating image…' },
  { match: (n) => /generate_?video|video_?gen|veo/.test(n), zh: '正在生成视频…', en: 'Generating video…' },
  { match: (n) => /synthesize_?speech|^tts$|audio_?gen/.test(n), zh: '正在生成语音…', en: 'Generating audio…' },
  { match: (n) => /transcribe|whisper|speech_to_text/.test(n), zh: '正在转写语音…', en: 'Transcribing audio…' },
  { match: (n) => /message_?agent|send_?agent_?message|ask_?agent/.test(n), zh: '正在联系其他 Bot…', en: 'Messaging another Bot…' },
  { match: (n) => /subagent|spawn_?agent|delegate/.test(n), zh: '正在委派子任务…', en: 'Delegating task…' },
  { match: (n) => /memory_?search|search_?memory|recall/.test(n), zh: '正在检索记忆…', en: 'Searching memory…' },
  { match: (n) => /memory_?write|save_?memory|remember|store_memory/.test(n), zh: '正在记录重点…', en: 'Saving to memory…' },
  { match: (n) => /automation|schedule|routine|cron/.test(n), zh: '正在配置例行任务…', en: 'Configuring routine…' },
  { match: (n) => /emit_?widget|emit_?user_?form/.test(n), zh: '正在准备选项卡片…', en: 'Preparing choice card…' },
  { match: (n) => /canvas/.test(n), zh: '正在构建画布…', en: 'Building canvas…' },
  { match: (n) => /^git_|git_status|git_diff|git_commit/.test(n), zh: '正在操作 Git…', en: 'Running Git operation…' },
  { match: (n) => /sql|query_?db|postgres|sqlite/.test(n), zh: '正在查询数据…', en: 'Querying database…' },
  { match: (n) => /http_?request|^curl$|fetch_api|webhook/.test(n), zh: '正在请求接口…', en: 'Calling API…' },
  { match: (n) => /install_?package|npm|pnpm|pip/.test(n), zh: '正在安装依赖…', en: 'Installing dependencies…' },
  { match: (n) => /^mcp_|:/.test(n), zh: '正在调用连接器…', en: 'Using connector…' },
];

const GENERIC_WORKING_PHRASES: ReadonlyArray<{ zh: string; en: string }> = [
  { zh: '正在一点点推进…', en: 'Making steady progress…' },
  { zh: '正在梳理思路与步骤…', en: 'Working through the steps…' },
  { zh: '正在整理上下文信息…', en: 'Synthesizing context…' },
  { zh: '正在核对细节并准备回复…', en: 'Checking details…' },
];

const THINKING_PHRASES: ReadonlyArray<{ zh: string; en: string }> = [
  { zh: '正在思考…', en: 'Thinking…' },
  { zh: '正在推理分析…', en: 'Reasoning through this…' },
  { zh: '正在权衡方案…', en: 'Weighing options…' },
];

export function resolveToolActivityLabel(
  toolName: string | undefined,
  lang: 'zh' | 'en',
): string | null {
  if (!toolName) return null;
  const norm = toolName.trim().toLowerCase();
  if (!norm) return null;
  for (const rule of TOOL_ACTIVITY_LABELS) {
    if (rule.match(norm)) {
      return bi(rule.zh, rule.en, lang);
    }
  }
  return bi(`正在执行 ${toolName}…`, `Running ${toolName}…`, lang);
}

export function formatElapsedCompact(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${String(rem).padStart(2, '0')}s`;
}

export interface ActivityEvaluation {
  active: boolean;
  state: BotActivityState;
  activeToolName: string | null;
  graceMs: number;
}

export function evaluateBotActivity(params: {
  entries: readonly TolerantTranscriptEntry[];
  isRunning: boolean;
  isComposingMessage?: boolean;
  needsUser?: boolean;
  hasFailedSend?: boolean;
  runStartedAtMs?: number | null;
  nowMs?: number;
}): ActivityEvaluation {
  const {
    entries,
    isRunning,
    isComposingMessage = false,
    needsUser = false,
    hasFailedSend = false,
    runStartedAtMs,
    nowMs = Date.now(),
  } = params;

  // Suppressed on failed user send
  if (hasFailedSend) {
    return { active: false, state: 'working', activeToolName: null, graceMs: 0 };
  }

  // Hidden immediately when any entry has isStreaming === true (or streaming === true)
  const hasStreamingEntry = entries.some((e) => {
    const rec = e as { isStreaming?: boolean; streaming?: boolean };
    return rec.isStreaming === true || rec.streaming === true;
  });
  if (hasStreamingEntry) {
    return { active: false, state: 'typing', activeToolName: null, graceMs: 0 };
  }

  // Check tail turn-ended error
  const lastEntry = entries[entries.length - 1];
  if (!isRunning && lastEntry?.kind === 'turn-ended' && (lastEntry as { status?: string }).status === 'error') {
    return { active: true, state: 'turn-failed', activeToolName: null, graceMs: 0 };
  }

  if (needsUser && !isRunning) {
    return { active: true, state: 'needs-you', activeToolName: null, graceMs: 0 };
  }

  if (!isRunning && !isComposingMessage) {
    return { active: false, state: 'working', activeToolName: null, graceMs: 0 };
  }

  if (isComposingMessage) {
    return { active: true, state: 'typing', activeToolName: null, graceMs: 0 };
  }

  // Detect active pending/running tool-call at tail
  const completedIds = new Set<string>();
  for (const e of entries) {
    if (e.kind === 'tool-result') {
      const tr = e as ToolResultTranscriptEntry;
      const key = tr.toolCallId ?? tr.callId;
      if (key) completedIds.add(key);
    }
  }
  let activeToolName: string | null = null;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const e = entries[i]!;
    if (e.kind === 'message' && (e as { role?: string }).role === 'user') break;
    if (e.kind === 'tool-call') {
      const tc = e as ToolCallTranscriptEntry;
      const key = tc.toolCallId ?? tc.callId ?? tc.id;
      const done =
        tc.status === 'done' ||
        tc.status === 'completed' ||
        tc.status === 'error' ||
        tc.status === 'failed' ||
        tc.status === 'cancelled' ||
        (key ? completedIds.has(key) : false);
      if (!done) {
        activeToolName = tc.name ?? tc.toolName ?? null;
        break;
      }
    }
  }

  if (activeToolName) {
    return { active: true, state: 'working', activeToolName, graceMs: 0 };
  }

  // Recent reasoning -> thinking (2500ms grace)
  if (lastEntry?.kind === 'reasoning') {
    return { active: true, state: 'thinking', activeToolName: null, graceMs: 2500 };
  }

  // Initial spawning window (< 2500ms) vs generic working (5000ms grace)
  const elapsed = runStartedAtMs ? nowMs - runStartedAtMs : 0;
  if (elapsed < 2500) {
    return { active: true, state: 'spawning', activeToolName: null, graceMs: 2500 };
  }
  return { active: true, state: 'working', activeToolName: null, graceMs: 5000 };
}

export interface BotActivityRowProps {
  agentId: string;
  agentName: string;
  avatarStyle?: string | null;
  avatarShape?: string | null;
  avatarColor?: string | null;
  avatarUrl?: string | null;
  avatarDataUrl?: string | null;
  entries: readonly TolerantTranscriptEntry[];
  isRunning: boolean;
  isComposingMessage?: boolean;
  needsUser?: boolean;
  hasFailedSend?: boolean;
  lang: 'zh' | 'en';
  /** Skip quiet-onset grace in unit tests or when immediately visible. */
  immediate?: boolean;
}

export const BotActivityRow: React.FC<BotActivityRowProps> = ({
  agentId,
  agentName,
  avatarStyle,
  avatarShape,
  avatarColor,
  avatarUrl,
  avatarDataUrl,
  entries,
  isRunning,
  isComposingMessage = false,
  needsUser = false,
  hasFailedSend = false,
  lang,
  immediate = false,
}) => {
  const [runStartedAtMs, setRunStartedAtMs] = useState<number | null>(() =>
    isRunning || isComposingMessage ? Date.now() : null,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [pokeTick, setPokeTick] = useState(0);

  // Debounce tool -> generic reversion by 800ms
  const [debouncedToolName, setDebouncedToolName] = useState<string | null>(null);
  const toolHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Celebrating flash & 140ms exit fade
  const [celebratingUntilMs, setCelebratingUntilMs] = useState<number>(0);
  const prevRunningRef = useRef(isRunning);
  const [mounted, setMounted] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (isRunning || isComposingMessage) {
      setRunStartedAtMs((prev) => prev ?? Date.now());
    } else {
      if (prevRunningRef.current && !hasFailedSend && !needsUser) {
        const tail = entries[entries.length - 1];
        const failed = tail?.kind === 'turn-ended' && (tail as { status?: string }).status === 'error';
        if (!failed) {
          setCelebratingUntilMs(Date.now() + 900);
        }
      }
      setRunStartedAtMs(null);
    }
    prevRunningRef.current = isRunning;
  }, [isRunning, isComposingMessage, hasFailedSend, needsUser, entries]);

  const evalResult = useMemo(
    () =>
      evaluateBotActivity({
        entries,
        isRunning,
        isComposingMessage,
        needsUser,
        hasFailedSend,
        runStartedAtMs,
        nowMs,
      }),
    [entries, isRunning, isComposingMessage, needsUser, hasFailedSend, runStartedAtMs, nowMs],
  );

  // 800ms tool -> generic debounce
  useEffect(() => {
    if (toolHoldTimerRef.current) {
      clearTimeout(toolHoldTimerRef.current);
      toolHoldTimerRef.current = null;
    }
    if (evalResult.activeToolName) {
      setDebouncedToolName(evalResult.activeToolName);
    } else if (debouncedToolName && evalResult.active) {
      toolHoldTimerRef.current = setTimeout(() => {
        setDebouncedToolName(null);
      }, 800);
    } else {
      setDebouncedToolName(null);
    }
    return () => {
      if (toolHoldTimerRef.current) clearTimeout(toolHoldTimerRef.current);
    };
  }, [evalResult.activeToolName, evalResult.active]);

  // Tick elapsed timer & phrase rotation while active
  useEffect(() => {
    if (!evalResult.active && celebratingUntilMs <= Date.now()) return;
    const t = setInterval(() => {
      const n = Date.now();
      setNowMs(n);
    }, 500);
    return () => clearInterval(t);
  }, [evalResult.active, celebratingUntilMs]);

  useEffect(() => {
    if (!evalResult.active) return;
    const t = setInterval(() => setPhraseIdx((i) => i + 1), 3500);
    return () => clearInterval(t);
  }, [evalResult.active]);

  const isCelebrating = !evalResult.active && celebratingUntilMs > nowMs;
  const effectiveTool = evalResult.activeToolName ?? debouncedToolName;
  const effectiveGraceMs = immediate || effectiveTool ? 0 : evalResult.graceMs;
  const elapsedMs = runStartedAtMs ? Math.max(0, nowMs - runStartedAtMs) : 0;

  const hasStreamingEntry = entries.some((e) => {
    const rec = e as { isStreaming?: boolean; streaming?: boolean };
    return rec.isStreaming === true || rec.streaming === true;
  });

  const shouldBeVisible =
    !hasFailedSend &&
    !hasStreamingEntry &&
    (isCelebrating ||
      (evalResult.active &&
        (effectiveGraceMs === 0 || elapsedMs >= effectiveGraceMs)));

  // Schedule wakeup when grace period expires
  useEffect(() => {
    if (!evalResult.active || shouldBeVisible || effectiveGraceMs <= elapsedMs) return;
    const remaining = Math.max(16, effectiveGraceMs - elapsedMs);
    const t = setTimeout(() => setNowMs(Date.now()), remaining);
    return () => clearTimeout(t);
  }, [evalResult.active, shouldBeVisible, effectiveGraceMs, elapsedMs]);

  // Immediate hide when streaming or failed send; 140ms cubic exit fade otherwise
  useEffect(() => {
    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (shouldBeVisible) {
      setMounted(true);
      setFadingOut(false);
    } else if (hasStreamingEntry || hasFailedSend) {
      setMounted(false);
      setFadingOut(false);
    } else if (mounted) {
      setFadingOut(true);
      exitTimerRef.current = setTimeout(() => {
        setMounted(false);
        setFadingOut(false);
      }, 140);
    }
    return () => {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
    };
  }, [shouldBeVisible, hasStreamingEntry, hasFailedSend, mounted]);

  if (!mounted) return null;

  const displayState: BotActivityState = isCelebrating ? 'celebrating' : evalResult.state;

  const label = (() => {
    if (displayState === 'celebrating') return bi('已完成', 'Done', lang);
    if (displayState === 'turn-failed') return bi('这一轮遇到了一点问题', 'Turn ran into an issue', lang);
    if (displayState === 'needs-you') return bi('等待你的确认…', 'Needs your input…', lang);
    if (displayState === 'typing') return bi('正在输入回复…', 'Typing reply…', lang);
    if (effectiveTool) return resolveToolActivityLabel(effectiveTool, lang)!;
    if (displayState === 'thinking' || displayState === 'spawning') {
      const p = THINKING_PHRASES[phraseIdx % THINKING_PHRASES.length]!;
      return bi(p.zh, p.en, lang);
    }
    const p = GENERIC_WORKING_PHRASES[phraseIdx % GENERIC_WORKING_PHRASES.length]!;
    return bi(p.zh, p.en, lang);
  })();

  const elapsedSec = Math.floor(elapsedMs / 1000);
  const showTimer =
    runStartedAtMs !== null &&
    elapsedSec >= 1 &&
    displayState !== 'turn-failed' &&
    displayState !== 'needs-you';

  return (
    <div
      data-testid="chat-progress-indicator"
      data-activity-state={displayState}
      style={{
        transition: 'opacity 140ms cubic-bezier(0.22, 1, 0.36, 1), transform 140ms cubic-bezier(0.22, 1, 0.36, 1)',
        opacity: fadingOut ? 0 : 1,
        transform: fadingOut ? 'translateY(3px)' : 'translateY(0)',
      }}
      className="px-3 sm:px-5 py-1.5 flex items-center gap-2.5 select-none"
    >
      <button
        type="button"
        data-testid="chat-activity-avatar-poke"
        onClick={() => setPokeTick((n) => n + 1)}
        title={bi('点一下互动', 'Tap to poke', lang)}
        className={`relative shrink-0 rounded-full cursor-pointer focus:outline-none ${
          pokeTick > 0 ? 'rok-poke-bounce' : ''
        }`}
        key={pokeTick}
      >
        <RokBotLivingAvatar
          id={agentId}
          name={agentName}
          avatarStyle={avatarStyle}
          avatarShape={avatarShape}
          avatarColor={avatarColor}
          avatarUrl={avatarUrl}
          avatarDataUrl={avatarDataUrl}
          size={28}
          thinking={displayState === 'thinking' || displayState === 'working' || displayState === 'spawning'}
          showPendingDot={displayState === 'needs-you'}
        />
      </button>

      <div className="flex items-center gap-1.5 min-w-0 text-[13.5px]">
        <span
          data-testid="chat-activity-label"
          className={`truncate font-medium ${
            displayState === 'turn-failed'
              ? 'text-[var(--rok-danger)]'
              : displayState === 'celebrating'
                ? 'text-[var(--rok-success)]'
                : 'rok-activity-shimmer'
          }`}
        >
          {label}
        </span>
        {showTimer && (
          <span
            data-testid="chat-activity-timer"
            className="text-[12px] text-[var(--rok-text-muted)] tabular-nums shrink-0"
          >
            · {formatElapsedCompact(elapsedSec)}
          </span>
        )}
      </div>
    </div>
  );
};
