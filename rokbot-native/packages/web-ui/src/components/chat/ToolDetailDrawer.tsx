import React from 'react';
import { AlertCircle, CheckCircle2, Loader2, Wrench, X } from 'lucide-react';
import type { ToolCallTranscriptEntry, ToolResultTranscriptEntry } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { useSessionStore } from '@/stores/session-store';

interface ToolDetailDrawerProps {
  toolCall: ToolCallTranscriptEntry | null;
  toolResult?: ToolResultTranscriptEntry | null;
  onClose: () => void;
}

export const ToolDetailDrawer: React.FC<ToolDetailDrawerProps> = ({
  toolCall,
  toolResult,
  onClose,
}) => {
  const lang = useSessionStore((s) => s.lang);
  if (!toolCall) return null;

  const name = toolCall.name ?? toolCall.toolName ?? toolCall.title ?? 'Tool';
  const status = toolResult?.isError ? 'error' : toolCall.status ?? (toolResult ? 'done' : 'running');

  return (
    <div
      data-testid="tool-detail-drawer"
      className="fixed inset-0 z-50 bg-black/40 flex justify-end"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg h-full bg-[var(--rok-bg-card)] border-l border-[var(--rok-border)] flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-[var(--rok-border)] bg-[var(--rok-bg-header)] flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <Wrench className="w-4 h-4 text-[var(--rok-text-secondary)] shrink-0" />
            <span className="font-semibold text-[15px] truncate">{name}</span>
            {status === 'running' || status === 'pending' ? (
              <Loader2 className="w-4 h-4 animate-spin text-[var(--rok-blue-accent)]" />
            ) : status === 'error' || status === 'failed' ? (
              <AlertCircle className="w-4 h-4 text-[var(--rok-danger)]" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[var(--rok-success)]" />
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rok-circle-btn !w-8 !h-8"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div>
            <div className="text-[12px] font-bold text-[var(--rok-text-secondary)] uppercase mb-1.5">
              {bi('输入参数', 'Input', lang)}
            </div>
            <pre className="p-3 rounded-[12px] bg-[var(--rok-bg-surface-2)] text-[12.5px] font-mono overflow-x-auto whitespace-pre-wrap break-all">
              {JSON.stringify(toolCall.input ?? {}, null, 2)}
            </pre>
          </div>

          {toolResult && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[12px] font-bold text-[var(--rok-text-secondary)] uppercase">
                  {toolResult.isError ? bi('错误输出', 'Error Output', lang) : bi('输出结果', 'Output', lang)}
                </span>
                {toolResult.durationMs !== undefined && (
                  <span className="text-[11.5px] text-[var(--rok-text-muted)] font-mono">
                    {toolResult.durationMs} ms
                  </span>
                )}
              </div>
              <pre
                className={`p-3 rounded-[12px] text-[12.5px] font-mono overflow-x-auto whitespace-pre-wrap break-all ${
                  toolResult.isError
                    ? 'bg-[var(--rok-danger)]/10 text-[var(--rok-danger)]'
                    : 'bg-[var(--rok-bg-surface-2)]'
                }`}
              >
                {typeof toolResult.output === 'string'
                  ? toolResult.output
                  : JSON.stringify(toolResult.output ?? toolResult.error ?? '', null, 2)}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
