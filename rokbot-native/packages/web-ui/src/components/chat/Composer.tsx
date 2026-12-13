import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  AudioLines,
  FilePlus,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Phone,
  Plus,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { AgentSummary } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { generateNonce, useChatStore } from '@/stores/chat-store';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import type { AgentDraft } from '@/storage/local-cache';
import { api } from '@/transport';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';

const CHUNK_SIZE = 512 * 1024; // 512 KiB per API_CONTRACT §2.3
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const VIDEO_EXT = /\.(mp4|mov|webm|mkv|avi|m4v|mpeg|mpg|ogv)$/i;

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

interface ComposerProps {
  agent: AgentSummary;
}

const EMPTY_DRAFT: AgentDraft = { text: '', attachments: [], updatedAt: 0 };
const EMPTY_ENTRIES: never[] = [];

export const Composer: React.FC<ComposerProps> = ({ agent }) => {
  const lang = useSessionStore((s) => s.lang);
  const agents = useRosterStore((s) => s.agents);
  const draft = useChatStore((s) => s.draftByAgent[agent.id] ?? EMPTY_DRAFT);
  const setDraftText = useChatStore((s) => s.setDraftText);
  const setQuote = useChatStore((s) => s.setQuote);
  const addDraftAttachment = useChatStore((s) => s.addDraftAttachment);
  const updateDraftAttachment = useChatStore((s) => s.updateDraftAttachment);
  const removeDraftAttachment = useChatStore((s) => s.removeDraftAttachment);
  const flushDraftSave = useChatStore((s) => s.flushDraftSave);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const interruptRun = useChatStore((s) => s.interruptRun);
  const entries = useChatStore((s) => s.entriesByAgent[agent.id] ?? EMPTY_ENTRIES);

  const setVoiceCallAgentId = useUiStore((s) => s.setVoiceCallAgentId);
  const pushToast = useUiStore((s) => s.pushToast);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const completionAbortRef = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  const [attachOpen, setAttachOpen] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [ghostCompletion, setGhostCompletion] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const [pluginCommands, setPluginCommands] = useState<Array<{ cmd: string; desc: string }>>([]);

  const isRunning = agent.isRunning || agent.isComposingMessage;
  const hasUploading = draft.attachments.some((a) => a.status === 'uploading');
  const canSend =
    !hasUploading &&
    (draft.text.trim().length > 0 || draft.attachments.some((a) => a.status === 'ready'));

  // Auto-grow textarea up to 6 lines
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [draft.text]);

  // Flush draft on unmount / switch
  useEffect(() => {
    return () => {
      flushDraftSave(agent.id);
    };
  }, [agent.id, flushDraftSave]);

  // Load suggestions on open / after bot turn
  const lastEntryId = entries[entries.length - 1]?.id;
  useEffect(() => {
    setSuggestionsDismissed(false);
    let cancelled = false;
    setSuggestionsLoading(true);
    void api
      .getSuggestions({
        agentId: agent.id,
        ...(lastEntryId ? { lastEntryId } : {}),
        locale: lang,
      })
      .then((res) => {
        if (cancelled) return;
        if (!res.enabled) {
          setSuggestions([]);
        } else {
          const ordered = [
            ...(res.quickPhrases ?? []).map((p) => p.text),
            ...(res.aiSuggestions ?? []).slice(0, 3),
            ...(res.frequentSuggestions ?? []),
          ];
          const deduped = Array.from(new Set(ordered.filter(Boolean))).slice(0, 8);
          setSuggestions(deduped.length > 0 ? deduped : (res.suggestions ?? []).slice(0, 8));
        }
      })
      .catch(() => {
        if (!cancelled) setSuggestions([]);
      })
      .finally(() => {
        if (!cancelled) setSuggestionsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [agent.id, lastEntryId, lang]);

  // Load plugin commands for `/` menu
  useEffect(() => {
    void api
      .listPlugins()
      .then((res) => {
        const cmds: Array<{ cmd: string; desc: string }> = [
          { cmd: '/fresh', desc: bi('开始新对话', 'Start fresh conversation', lang) },
          { cmd: '/compact', desc: bi('压缩上下文', 'Compact context', lang) },
        ];
        for (const m of res.machines ?? []) {
          for (const p of m.plugins ?? []) {
            if (p.enabled) {
              cmds.push({ cmd: `/${p.id}`, desc: p.name || p.description });
            }
          }
        }
        setPluginCommands(cmds);
      })
      .catch(() => {
        setPluginCommands([
          { cmd: '/fresh', desc: bi('开始新对话', 'Start fresh conversation', lang) },
          { cmd: '/compact', desc: bi('压缩上下文', 'Compact context', lang) },
        ]);
      });
  }, [lang]);

  // Inline ghost completion with request cancellation per keystroke
  useEffect(() => {
    completionAbortRef.current?.abort();
    const text = draft.text;
    if (text.trim().length < 4 || text.endsWith('\n')) {
      setGhostCompletion('');
      return;
    }
    const timer = setTimeout(() => {
      const ctrl = new AbortController();
      completionAbortRef.current = ctrl;
      void api
        .getInlineCompletion({ agentId: agent.id, text, locale: lang }, ctrl.signal)
        .then((res) => {
          if (!ctrl.signal.aborted && res.enabled && res.completion) {
            setGhostCompletion(res.completion);
          } else if (!ctrl.signal.aborted) {
            setGhostCompletion('');
          }
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setGhostCompletion('');
        });
    }, 260);

    return () => {
      clearTimeout(timer);
      completionAbortRef.current?.abort();
    };
  }, [agent.id, draft.text, lang]);

  // `@` mention and `/` plugin menus
  const mentionQuery = useMemo(() => {
    const m = /(?:^|\s)@([^\s@]*)$/.exec(draft.text);
    return m ? m[1]!.toLowerCase() : null;
  }, [draft.text]);

  const slashQuery = useMemo(() => {
    if (!draft.text.startsWith('/') || draft.text.includes(' ')) return null;
    return draft.text.toLowerCase();
  }, [draft.text]);

  const groupMembers = useMemo(() => {
    if (!agent.isGroup || !agent.memberIds?.length) return [];
    const byId = new Map(agents.map((a) => [a.id, a]));
    return agent.memberIds
      .map((id) => byId.get(id))
      .filter((a): a is AgentSummary => Boolean(a));
  }, [agent.isGroup, agent.memberIds, agents]);

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const matches = (a: AgentSummary) => a.name.toLowerCase().includes(mentionQuery);
    if (agent.isGroup && groupMembers.length > 0) {
      const memberSet = new Set(groupMembers.map((m) => m.id));
      const matchedMembers = groupMembers.filter(matches);
      const otherBots = mentionQuery
        ? agents.filter((a) => !a.isGroup && !memberSet.has(a.id) && matches(a))
        : [];
      return [...matchedMembers, ...otherBots].slice(0, 6);
    }
    return agents.filter((a) => !a.isGroup && matches(a)).slice(0, 6);
  }, [mentionQuery, agent.isGroup, groupMembers, agents]);

  const insertQuickMention = (memberName: string) => {
    const cur = draft.text;
    const prefix = cur.length > 0 && !/\s$/.test(cur) ? `${cur} ` : cur;
    setDraftText(agent.id, `${prefix}@${memberName} `);
    textareaRef.current?.focus();
  };

  const slashCandidates = useMemo(() => {
    if (slashQuery === null) return [];
    return pluginCommands.filter((c) => c.cmd.toLowerCase().startsWith(slashQuery)).slice(0, 6);
  }, [slashQuery, pluginCommands]);

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setAttachOpen(false);
    for (const file of Array.from(files)) {
      const limit = VIDEO_EXT.test(file.name) ? MAX_VIDEO_BYTES : MAX_FILE_BYTES;
      if (file.size > limit) {
        pushToast(
          bi(`${file.name} 超出大小限制`, `${file.name} exceeds size limit`, lang),
          'danger',
        );
        continue;
      }

      const attId = generateNonce();
      const uploadId = generateNonce();
      let previewDataUrl: string | undefined;
      if (file.type.startsWith('image/')) {
        previewDataUrl = URL.createObjectURL(file);
      }

      addDraftAttachment(agent.id, {
        id: attId,
        name: file.name,
        size: file.size,
        mimeType: file.type || 'application/octet-stream',
        previewDataUrl,
        uploadProgress: 0,
        status: 'uploading',
      });

      try {
        let committedPath: string | undefined;
        let offset = 0;
        const totalSize = file.size;

        if (totalSize === 0) {
          const res = await api.uploadAttachment({
            agentId: agent.id,
            filename: file.name,
            bytesBase64: '',
          });
          committedPath = res.path;
        } else {
          while (offset < totalSize) {
            const slice = file.slice(offset, Math.min(totalSize, offset + CHUNK_SIZE));
            const buf = await slice.arrayBuffer();
            const res = await api.uploadAttachmentChunk({
              agentId: agent.id,
              uploadId,
              filename: file.name,
              offset,
              totalSize,
              bytesBase64: arrayBufferToBase64(buf),
            });
            offset += slice.size;
            updateDraftAttachment(agent.id, attId, {
              uploadProgress: Math.round((offset / totalSize) * 100),
            });
            if (res.committedPath) committedPath = res.committedPath;
          }
        }

        updateDraftAttachment(agent.id, attId, {
          status: 'ready',
          uploadProgress: 100,
          committedPath,
        });
      } catch (err) {
        updateDraftAttachment(agent.id, attId, {
          status: 'error',
          error: err instanceof Error ? err.message : 'Upload failed',
        });
        pushToast(bi(`上传失败: ${file.name}`, `Upload failed: ${file.name}`, lang), 'danger');
      }
    }
  };

  const toggleDictation = async () => {
    if (dictating && recorderRef.current) {
      recorderRef.current.stop();
      setDictating(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      pushToast(bi('浏览器不支持录音', 'Microphone recording unavailable', lang), 'warning');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        const b64 = arrayBufferToBase64(await blob.arrayBuffer());
        try {
          const res = await api.transcribeAudio(b64, blob.type);
          if (res.text) {
            setDraftText(agent.id, draft.text ? `${draft.text} ${res.text}` : res.text);
          }
        } catch {
          pushToast(bi('语音识别失败', 'Transcription failed', lang), 'danger');
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setDictating(true);
    } catch {
      pushToast(bi('无法访问麦克风', 'Microphone permission denied', lang), 'danger');
    }
  };

  const showSuggestionsBar =
    !suggestionsDismissed &&
    draft.text.length === 0 &&
    (suggestionsLoading || suggestions.length > 0);

  return (
    <div data-testid="composer-container" className="px-3 sm:px-5 pb-3 pt-1.5 relative">
      {/* Suggestions bar (UX_SPEC §4.3) */}
      {showSuggestionsBar && (
        <div
          data-testid="suggestions-bar"
          className="mb-2 flex items-center gap-2 h-8"
        >
          <Sparkles className="w-3.5 h-3.5 text-[var(--rok-blue-accent)] shrink-0" />
          <div className="flex-1 flex items-center gap-1.5 overflow-x-auto rok-no-scrollbar">
            {suggestionsLoading && suggestions.length === 0 ? (
              [1, 2, 3].map((k) => (
                <div key={k} className="h-[26px] w-24 rounded-full rok-shimmer shrink-0" />
              ))
            ) : (
              suggestions.map((text, idx) => (
                <button
                  key={`${text}-${idx}`}
                  type="button"
                  style={{ animationDelay: `${idx * 45}ms` }}
                  onClick={() => {
                    setDraftText(agent.id, text);
                    textareaRef.current?.focus();
                    void api
                      .sendSuggestionFeedback({
                        agentId: agent.id,
                        action: 'tap',
                        text,
                        shown: suggestions,
                      })
                      .catch(() => undefined);
                  }}
                  className="rok-chip-in h-[26px] max-w-[200px] px-3 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] text-[12px] truncate shrink-0 hover:bg-[var(--rok-bg-surface-2)] cursor-pointer"
                >
                  {text}
                </button>
              ))
            )}
          </div>
          <button
            type="button"
            aria-label={bi('收起建议', 'Dismiss suggestions', lang)}
            onClick={() => {
              setSuggestionsDismissed(true);
              void api
                .sendSuggestionFeedback({
                  agentId: agent.id,
                  action: 'dismiss',
                  text: '',
                  shown: suggestions,
                })
                .catch(() => undefined);
            }}
            className="w-6 h-6 rounded-full hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-center text-[var(--rok-text-muted)] shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Quick @Member strip for Group Chats */}
      {agent.isGroup && groupMembers.length > 0 && (
        <div
          data-testid="composer-group-mention-strip"
          className="mb-2 flex items-center gap-1.5 overflow-x-auto rok-no-scrollbar"
        >
          <span className="text-[11px] font-semibold text-[var(--rok-text-muted)] shrink-0 pr-0.5">
            {bi('快速 @', 'Mention', lang)}
          </span>
          {groupMembers.map((m) => (
            <button
              key={m.id}
              type="button"
              data-testid={`quick-mention-${m.id}`}
              onClick={() => insertQuickMention(m.name)}
              className="h-[26px] pl-1.5 pr-2.5 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-[12px] font-medium flex items-center gap-1.5 shrink-0 transition cursor-pointer"
            >
              <RokBotLivingAvatar
                id={m.id}
                name={m.name}
                avatarStyle={(m as { avatarStyle?: string }).avatarStyle}
                avatarShape={(m as { avatarShape?: string }).avatarShape}
                avatarColor={(m as { avatarColor?: string }).avatarColor}
                avatarUrl={m.avatarUrl}
                avatarDataUrl={m.avatarDataUrl}
                size={16}
              />
              <span className="truncate max-w-[110px]">@{m.name}</span>
            </button>
          ))}
        </div>
      )}

      {/* `@` mention popup */}
      {mentionCandidates.length > 0 && (
        <div
          data-testid="composer-mention-menu"
          className="mb-2 bg-[var(--rok-bg-card)] border border-[var(--rok-border)] rounded-[14px] shadow-lg overflow-hidden divide-y divide-[var(--rok-border)]"
        >
          {mentionCandidates.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                const updated = draft.text.replace(/@([^\s@]*)$/, `@${m.name} `);
                setDraftText(agent.id, updated);
                textareaRef.current?.focus();
              }}
              className="w-full px-3.5 py-2 text-left text-[13.5px] hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-between gap-2 cursor-pointer"
            >
              <span className="flex items-center gap-2 font-medium min-w-0">
                <RokBotLivingAvatar
                  id={m.id}
                  name={m.name}
                  avatarStyle={(m as { avatarStyle?: string }).avatarStyle}
                  avatarShape={(m as { avatarShape?: string }).avatarShape}
                  avatarColor={(m as { avatarColor?: string }).avatarColor}
                  avatarUrl={m.avatarUrl}
                  avatarDataUrl={m.avatarDataUrl}
                  size={20}
                />
                <span className="truncate">@{m.name}</span>
              </span>
              {m.title && (
                <span className="text-[12px] text-[var(--rok-text-muted)] truncate ml-2">
                  {m.title}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* `/` plugin command popup */}
      {slashCandidates.length > 0 && (
        <div
          data-testid="composer-slash-menu"
          className="mb-2 bg-[var(--rok-bg-card)] border border-[var(--rok-border)] rounded-[14px] shadow-lg overflow-hidden divide-y divide-[var(--rok-border)]"
        >
          {slashCandidates.map((c) => (
            <button
              key={c.cmd}
              type="button"
              onClick={() => {
                setDraftText(agent.id, `${c.cmd} `);
                textareaRef.current?.focus();
              }}
              className="w-full px-3.5 py-2 text-left text-[13.5px] hover:bg-[var(--rok-bg-surface-2)] flex items-center justify-between cursor-pointer"
            >
              <span className="font-mono font-semibold text-[var(--rok-blue-accent)]">{c.cmd}</span>
              <span className="text-[12px] text-[var(--rok-text-muted)] truncate ml-2">{c.desc}</span>
            </button>
          ))}
        </div>
      )}

      {/* Quote strip */}
      {draft.quote && (
        <div
          data-testid="composer-quote-strip"
          className="mb-2 px-3 py-2 rounded-[14px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] flex items-center justify-between gap-2"
        >
          <div className="min-w-0 border-l-2 border-[var(--rok-blue-accent)] pl-2.5 text-[12.5px] text-[var(--rok-text-secondary)] truncate">
            {draft.quote.excerpt}
          </div>
          <button
            type="button"
            onClick={() => setQuote(agent.id, undefined)}
            aria-label="Clear quote"
            className="text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Attachment preview row */}
      {draft.attachments.length > 0 && (
        <div className="mb-2 flex items-center gap-2 overflow-x-auto pb-1">
          {draft.attachments.map((att) => (
            <div
              key={att.id}
              data-testid={`composer-attachment-${att.id}`}
              className="relative w-16 h-16 rounded-[12px] border border-[var(--rok-border)] bg-[var(--rok-bg-card)] overflow-hidden shrink-0 flex items-center justify-center"
            >
              {att.previewDataUrl ? (
                <img src={att.previewDataUrl} alt={att.name} className="w-full h-full object-cover" />
              ) : (
                <div className="p-1.5 text-center">
                  <FilePlus className="w-4 h-4 mx-auto text-[var(--rok-text-muted)]" />
                  <div className="text-[10px] truncate w-12 mt-0.5">{att.name}</div>
                </div>
              )}

              {att.status === 'uploading' && (
                <div className="absolute inset-0 bg-black/50 text-white flex flex-col items-center justify-center text-[10px] font-mono">
                  <Loader2 className="w-4 h-4 animate-spin mb-0.5" />
                  <span>{att.uploadProgress ?? 0}%</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => removeDraftAttachment(agent.id, att.id)}
                aria-label="Remove attachment"
                className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Main composer pill */}
      <div className="relative bg-[var(--rok-bg-card)] border border-[var(--rok-border)] rounded-[26px] px-2 py-1.5 flex items-end gap-2 shadow-sm">
        {/* Leading + button */}
        <div className="relative">
          <button
            type="button"
            data-testid="composer-attach-btn"
            onClick={() => setAttachOpen((o) => !o)}
            aria-label={bi('添加附件或语音通话', 'Attach or voice call', lang)}
            className="w-9 h-9 rounded-full bg-[var(--rok-bg-surface-2)] flex items-center justify-center hover:opacity-80 transition cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
          </button>

          {attachOpen && (
            <div className="absolute bottom-12 left-0 w-44 bg-[var(--rok-bg-card)] border border-[var(--rok-border)] rounded-[16px] shadow-xl py-1.5 z-30 text-[13.5px]">
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[var(--rok-bg-surface-2)] text-left cursor-pointer"
              >
                <ImageIcon className="w-4 h-4" />
                <span>{bi('图片', 'Photos', lang)}</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[var(--rok-bg-surface-2)] text-left cursor-pointer"
              >
                <FilePlus className="w-4 h-4" />
                <span>{bi('文件', 'Files', lang)}</span>
              </button>
              <button
                type="button"
                data-testid="composer-voice-call-btn"
                onClick={() => {
                  setAttachOpen(false);
                  setVoiceCallAgentId(agent.id);
                }}
                className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-[var(--rok-bg-surface-2)] text-left cursor-pointer"
              >
                <Phone className="w-4 h-4 text-[var(--rok-success)]" />
                <span>{bi('语音通话', 'Voice call', lang)}</span>
              </button>
            </div>
          )}
        </div>

        {/* Hidden file inputs */}
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleUploadFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleUploadFiles(e.target.files);
            e.target.value = '';
          }}
        />

        {/* Textarea + ghost completion */}
        <div className="flex-1 min-w-0 relative py-1.5">
          <textarea
            ref={textareaRef}
            data-testid="composer-input"
            rows={1}
            value={draft.text}
            onChange={(e) => setDraftText(agent.id, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Tab' && ghostCompletion) {
                e.preventDefault();
                setDraftText(agent.id, draft.text + ghostCompletion);
                setGhostCompletion('');
                return;
              }
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (canSend) void sendMessage(agent.id);
              }
            }}
            placeholder={bi(`向 ${agent.name} 提问`, `Ask ${agent.name}`, lang)}
            className="w-full bg-transparent text-[15px] leading-[1.45] outline-none resize-none max-h-[144px] placeholder:text-[var(--rok-text-muted)] block"
          />
          {ghostCompletion && (
            <div className="text-[12px] text-[var(--rok-text-muted)] truncate mt-0.5">
              Tab → {ghostCompletion}
            </div>
          )}
        </div>

        {/* Trailing smart action */}
        {canSend ? (
          <button
            type="button"
            data-testid="composer-send-btn"
            onClick={() => void sendMessage(agent.id)}
            aria-label={bi('发送', 'Send', lang)}
            className="w-9 h-9 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] flex items-center justify-center hover:opacity-90 transition cursor-pointer shrink-0"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        ) : isRunning ? (
          <button
            type="button"
            data-testid="composer-stop-btn"
            onClick={() => void interruptRun(agent.id)}
            aria-label={bi('停止生成', 'Stop', lang)}
            className="w-9 h-9 rounded-full bg-[var(--rok-danger)] text-white flex items-center justify-center hover:opacity-90 transition cursor-pointer shrink-0"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
          </button>
        ) : (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="composer-mic-btn"
              onClick={() => void toggleDictation()}
              aria-label={bi('语音输入', 'Dictate', lang)}
              title={bi('语音输入', 'Voice dictation', lang)}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${
                dictating
                  ? 'bg-[var(--rok-danger)] text-white animate-pulse'
                  : 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-primary)] hover:opacity-80'
              }`}
            >
              {dictating ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button
              type="button"
              data-testid="composer-voice-wave-btn"
              onClick={() => setVoiceCallAgentId(agent.id)}
              aria-label={bi('语音通话', 'Voice call', lang)}
              title={bi('语音通话', 'Start voice call', lang)}
              className="w-9 h-9 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] flex items-center justify-center hover:opacity-90 transition cursor-pointer shrink-0"
            >
              <AudioLines className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
