import React, { useState } from 'react';
import { Check, CheckCircle2 } from 'lucide-react';
import type { FormTranscriptEntry } from '@rokbot/protocol';
import { bi } from '@/lib/i18n';
import { useChatStore } from '@/stores/chat-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { normaliseWidgetResponseValue } from '@/transport';
import { RokBotSwitch } from '@/components/common/RokBotSwitch';

export function resolveWidgetOptionLabel(opt: unknown): string {
  if (typeof opt === 'string') return opt;
  if (opt && typeof opt === 'object') {
    const rec = opt as Record<string, unknown>;
    for (const key of ['label', 'text', 'title', 'value', 'id'] as const) {
      const v = rec[key];
      if (typeof v === 'string' && v.trim().length > 0) return v;
    }
  }
  return normaliseWidgetResponseValue(opt) || JSON.stringify(opt);
}

export function resolveWidgetOptionValue(opt: unknown): string {
  return normaliseWidgetResponseValue(opt);
}

function optionLetterBadge(index: number): string {
  if (index >= 0 && index < 26) {
    return String.fromCharCode(65 + index);
  }
  return String(index + 1);
}

export interface InteractiveFormCardProps {
  agentId: string;
  entry: FormTranscriptEntry;
}

export const InteractiveFormCard: React.FC<InteractiveFormCardProps> = ({ agentId, entry }) => {
  const lang = useSessionStore((s) => s.lang);
  const respondToWidget = useChatStore((s) => s.respondToWidget);
  const dismissWidget = useChatStore((s) => s.dismissWidget);
  const submitUserForm = useChatStore((s) => s.submitUserForm);
  const dismissUserForm = useChatStore((s) => s.dismissUserForm);
  const pushToast = useUiStore((s) => s.pushToast);

  const [values, setValues] = useState<Record<string, unknown>>(() => {
    const init: Record<string, unknown> = {};
    for (const f of entry.fields ?? []) {
      if (f.defaultValue !== undefined) init[f.id] = f.defaultValue;
    }
    return init;
  });
  const [stepIdx, setStepIdx] = useState(0);
  const [stepSelections, setStepSelections] = useState<Record<number, string[]>>({});
  const [stepCustomInputs, setStepCustomInputs] = useState<Record<number, string>>({});
  const [validationError, setValidationError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (entry.resolved) {
    const isDismissed = entry.status === 'dismissed';
    const summaryText = isDismissed
      ? bi('已跳过', 'Dismissed', lang)
      : typeof entry.value === 'string' && entry.value.trim()
        ? entry.value.trim()
        : entry.resolution && Object.keys(entry.resolution).length > 0
          ? Object.values(entry.resolution)
              .map((v) => (typeof v === 'string' ? v : JSON.stringify(v)))
              .join(', ')
          : null;
    return (
      <div
        data-testid={`form-card-${entry.id}`}
        data-resolved="true"
        className="my-2 max-w-md px-3.5 py-2.5 rounded-[16px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] shadow-xs flex items-center justify-between gap-2.5 text-[13px] text-[var(--rok-text-secondary)]"
      >
        <div className="flex items-center gap-2 min-w-0">
          <CheckCircle2
            className={`w-4 h-4 shrink-0 ${
              isDismissed ? 'text-[var(--rok-text-muted)]' : 'text-[var(--rok-success)]'
            }`}
          />
          <div className="min-w-0">
            <div className="font-semibold text-[var(--rok-text-primary)] truncate">
              {entry.title || entry.prompt || bi('已回答', 'Answered', lang)}
            </div>
            {summaryText && (
              <div className="text-[12px] text-[var(--rok-text-muted)] truncate">
                {summaryText}
              </div>
            )}
          </div>
        </div>
        <span
          className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-medium ${
            isDismissed
              ? 'bg-[var(--rok-bg-surface-2)] text-[var(--rok-text-muted)]'
              : 'bg-[var(--rok-success)]/12 text-[var(--rok-success)]'
          }`}
        >
          {isDismissed ? bi('已跳过', 'Skipped', lang) : bi('已提交', 'Submitted', lang)}
        </span>
      </div>
    );
  }

  const options = Array.isArray(entry.options) ? entry.options : [];
  const fieldsCount = entry.fields?.length ?? 0;
  const steps = Array.isArray(entry.steps) && entry.steps.length >= 2 ? entry.steps : null;
  const isWidgetCard = fieldsCount === 0 && (entry.formType === 'widget' || options.length > 0 || Boolean(steps));
  const activeStepIndex = steps ? Math.min(stepIdx, steps.length - 1) : 0;
  const currentStep = steps
    ? steps[activeStepIndex]!
    : {
        prompt: entry.prompt ?? '',
        options,
        multiSelect: entry.multiSelect,
        allowCustom: entry.allowCustom,
      };
  const stepOptions = Array.isArray(currentStep.options) ? currentStep.options : [];
  const isMultiSelect = currentStep.multiSelect === true;
  const allowsCustom = currentStep.allowCustom === true || (isWidgetCard && stepOptions.length === 0);
  const currentSelected = stepSelections[activeStepIndex] ?? [];
  const currentCustom = stepCustomInputs[activeStepIndex] ?? '';

  const showSendError = (err: unknown) => {
    const msg = err instanceof Error && err.message.trim() ? err.message : bi('发送失败', 'Failed to send', lang);
    pushToast(msg, 'danger');
  };

  const sendWidgetValue = async (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      await respondToWidget(agentId, entry.id, trimmed);
    } catch (err) {
      showSendError(err);
    } finally {
      setBusy(false);
    }
  };

  const commitStepAnswer = async (answerLines: string[]) => {
    const cleaned = answerLines.map((l) => l.trim()).filter((l) => l.length > 0);
    if (cleaned.length === 0) return;
    const nextSelections = { ...stepSelections, [activeStepIndex]: cleaned };
    setStepSelections(nextSelections);
    if (!steps) {
      await sendWidgetValue(cleaned.join('\n'));
      return;
    }
    if (activeStepIndex < steps.length - 1) {
      setStepIdx(activeStepIndex + 1);
      return;
    }
    const merged = steps
      .map((s, idx) => {
        const promptLine = s.prompt.replace(/\s+/g, ' ').trim();
        const ans = (nextSelections[idx] ?? []).join('\n');
        return `${promptLine}\n${ans}`;
      })
      .join('\n\n');
    await sendWidgetValue(merged);
  };

  const handleWidgetOption = async (opt: unknown) => {
    const val = resolveWidgetOptionValue(opt).trim();
    if (!val) return;
    if (isMultiSelect) {
      setStepSelections((prev) => {
        const existing = prev[activeStepIndex] ?? [];
        const next = existing.includes(val)
          ? existing.filter((x) => x !== val)
          : [...existing, val];
        return { ...prev, [activeStepIndex]: next };
      });
      return;
    }
    await commitStepAnswer([val]);
  };

  const handleStepSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parts: string[] = isMultiSelect ? [...currentSelected] : [];
    const customTrimmed = currentCustom.trim();
    if (customTrimmed) parts.push(customTrimmed);
    await commitStepAnswer(parts);
  };

  const handleDismiss = async () => {
    setBusy(true);
    try {
      if (entry.formType === 'widget') {
        await dismissWidget(agentId, entry.id);
      } else {
        await dismissUserForm(agentId, entry.id);
      }
    } catch (err) {
      showSendError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    for (const field of entry.fields ?? []) {
      if (!field.required) continue;
      const v = values[field.id];
      const missing =
        v === undefined ||
        v === null ||
        (typeof v === 'string' && v.trim().length === 0) ||
        (Array.isArray(v) && v.length === 0);
      if (missing) {
        setValidationError(bi(`请填写必填项：${field.label}`, `Please complete required field: ${field.label}`, lang));
        return;
      }
    }
    setBusy(true);
    try {
      await submitUserForm(agentId, entry.id, values);
    } catch (err) {
      showSendError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid={`form-card-${entry.id}`}
      className="my-2 max-w-md bg-[var(--rok-bg-card)] border border-[var(--rok-border)] rounded-[var(--rok-radius-card)] p-4 shadow-sm space-y-3"
    >
      {entry.title && <div className="text-[16px] font-bold text-[var(--rok-text-primary)]">{entry.title}</div>}
      {entry.prompt && (!steps || entry.prompt !== currentStep.prompt) && (
        <div className="text-[14.5px] font-medium text-[var(--rok-text-primary)]">{entry.prompt}</div>
      )}
      {entry.description && (
        <p className="text-[13px] text-[var(--rok-text-secondary)] m-0">{entry.description}</p>
      )}

      {isWidgetCard && (
        <div className="space-y-2.5">
          {steps && (
            <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--rok-text-muted)]">
              <span className="font-medium text-[var(--rok-text-primary)] text-[14px]">
                {currentStep.prompt}
              </span>
              <span className="shrink-0 font-mono tabular-nums px-2 py-0.5 rounded-full bg-[var(--rok-bg-surface-2)]">
                {activeStepIndex + 1} / {steps.length}
              </span>
            </div>
          )}

          {stepOptions.length > 0 && (
            <div className="space-y-2">
              {stepOptions.map((opt, idx) => {
                const label = resolveWidgetOptionLabel(opt);
                const val = resolveWidgetOptionValue(opt).trim();
                const optObj = opt && typeof opt === 'object' ? (opt as Record<string, unknown>) : null;
                const desc = typeof optObj?.description === 'string' ? optObj.description : undefined;
                const style = typeof optObj?.style === 'string' ? optObj.style : 'default';
                const selectedOpt = isMultiSelect && val.length > 0 && currentSelected.includes(val);
                const variantClass = selectedOpt
                  ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)] border-[var(--rok-accent)] shadow-xs'
                  : style === 'primary'
                    ? 'bg-[var(--rok-blue-accent)]/10 border-[var(--rok-blue-accent)]/35 hover:bg-[var(--rok-blue-accent)]/18 text-[var(--rok-text-primary)]'
                    : style === 'danger'
                      ? 'bg-[var(--rok-danger)]/8 border-[var(--rok-danger)]/35 hover:bg-[var(--rok-danger)]/15 text-[var(--rok-danger)]'
                      : 'bg-[var(--rok-bg-surface-2)]/80 border-[var(--rok-border-subtle)] hover:bg-[var(--rok-bg-surface-2)] hover:border-[var(--rok-border)] text-[var(--rok-text-primary)]';

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={busy}
                    aria-pressed={isMultiSelect ? selectedOpt : undefined}
                    onClick={() => void handleWidgetOption(opt)}
                    className={`w-full py-2.5 px-3 rounded-[14px] border text-[14px] font-medium text-left transition active:scale-[0.99] cursor-pointer disabled:opacity-50 ${variantClass}`}
                  >
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          aria-hidden="true"
                          data-testid={`choice-badge-${idx}`}
                          className={`w-6 h-6 rounded-[8px] font-mono text-[12px] font-bold flex items-center justify-center shrink-0 transition-colors ${
                            selectedOpt
                              ? 'bg-white/20 text-current'
                              : 'bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-[var(--rok-text-secondary)]'
                          }`}
                        >
                          {optionLetterBadge(idx)}
                        </span>
                        <span className="truncate">{label}</span>
                      </div>
                      {selectedOpt && <Check className="w-4 h-4 shrink-0" />}
                    </div>
                    {desc && (
                      <div className="text-[12px] opacity-75 font-normal mt-1 pl-[34px]">{desc}</div>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {(allowsCustom || isMultiSelect) && (
            <form onSubmit={handleStepSubmit} className="space-y-2 pt-0.5">
              {allowsCustom && (
                <input
                  type="text"
                  data-testid={`form-custom-input-${entry.id}`}
                  disabled={busy}
                  value={currentCustom}
                  onChange={(e) =>
                    setStepCustomInputs((prev) => ({ ...prev, [activeStepIndex]: e.target.value }))
                  }
                  placeholder={
                    stepOptions.length > 0
                      ? bi('其他回答（可选）…', 'Other (optional)…', lang)
                      : bi('输入回答…', 'Type your reply…', lang)
                  }
                  className="w-full h-10 px-3.5 rounded-[12px] bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] text-[14px] outline-none focus:border-[var(--rok-blue-accent)] transition"
                />
              )}
              <div className="flex items-center justify-end gap-2">
                {steps && activeStepIndex > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                    className="h-8 px-3.5 rounded-full bg-[var(--rok-bg-surface-2)] text-[13px] font-medium cursor-pointer"
                  >
                    {bi('上一步', 'Back', lang)}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={
                    busy ||
                    ((!isMultiSelect || currentSelected.length === 0) && currentCustom.trim().length === 0)
                  }
                  className="h-8 px-4 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[13px] font-semibold cursor-pointer disabled:opacity-40"
                >
                  {steps && activeStepIndex < steps.length - 1
                    ? bi('下一步', 'Next', lang)
                    : bi('提交', 'Submit', lang)}
                </button>
              </div>
            </form>
          )}

          <div className="flex items-center justify-between pt-0.5">
            <div>
              {steps && activeStepIndex > 0 && !allowsCustom && !isMultiSelect && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                  className="text-[12.5px] text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] cursor-pointer"
                >
                  {bi('上一步', 'Back', lang)}
                </button>
              )}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDismiss()}
              className="text-[12.5px] text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] cursor-pointer"
            >
              {bi('忽略此问题', 'Dismiss', lang)}
            </button>
          </div>
        </div>
      )}

      {fieldsCount > 0 && (
        <form onSubmit={handleFormSubmit} className="space-y-3" noValidate>
          {entry.fields.map((field) => {
            const extra = field as typeof field & { min?: number; max?: number; step?: number };
            const hasSliderRange =
              field.type === 'number' &&
              typeof extra.min === 'number' &&
              typeof extra.max === 'number' &&
              extra.max > extra.min;

            return (
              <div key={field.id}>
                <label className="block text-[12.5px] font-semibold text-[var(--rok-text-secondary)] mb-1">
                  {field.label}
                  {field.required ? ' *' : ''}
                </label>

                {field.type === 'textarea' ? (
                  <textarea
                    rows={3}
                    required={field.required}
                    placeholder={field.placeholder}
                    value={String(values[field.id] ?? '')}
                    onChange={(e) => setValues((v) => ({ ...v, [field.id]: e.target.value }))}
                    className="w-full p-2.5 rounded-[12px] bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] text-[14px] outline-none focus:border-[var(--rok-blue-accent)]"
                  />
                ) : field.type === 'select' ? (
                  <select
                    required={field.required}
                    value={String(values[field.id] ?? '')}
                    onChange={(e) => setValues((v) => ({ ...v, [field.id]: e.target.value }))}
                    className="w-full h-10 px-3 rounded-[12px] bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] text-[14px] outline-none focus:border-[var(--rok-blue-accent)]"
                  >
                    <option value="">{bi('请选择', 'Select…', lang)}</option>
                    {(field.options ?? []).map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : field.type === 'multi-select' ? (
                  <div className="flex flex-wrap gap-1.5">
                    {(field.options ?? []).map((o) => {
                      const arr = Array.isArray(values[field.id]) ? (values[field.id] as string[]) : [];
                      const checked = arr.includes(o.value);
                      return (
                        <button
                          key={o.value}
                          type="button"
                          aria-pressed={checked}
                          onClick={() => {
                            const next = checked
                              ? arr.filter((x) => x !== o.value)
                              : [...arr, o.value];
                            setValues((v) => ({ ...v, [field.id]: next }));
                          }}
                          className={`h-8 px-3 rounded-full text-[13px] font-medium border inline-flex items-center gap-1.5 cursor-pointer transition ${
                            checked
                              ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)] border-[var(--rok-accent)]'
                              : 'bg-[var(--rok-bg-surface-2)] border-[var(--rok-border-subtle)] text-[var(--rok-text-primary)]'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                          <span>{o.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : field.type === 'boolean' ? (
                  <div className="flex items-center justify-between gap-3 py-1 px-2.5 rounded-[12px] bg-[var(--rok-bg-surface-2)]/70">
                    <span className="text-[13.5px] text-[var(--rok-text-primary)]">
                      {field.placeholder || bi('启用', 'Enabled', lang)}
                    </span>
                    <RokBotSwitch
                      checked={Boolean(values[field.id])}
                      onChange={(next) => setValues((v) => ({ ...v, [field.id]: next }))}
                      ariaLabel={field.label}
                      testId={`form-switch-${field.id}`}
                      size="sm"
                    />
                  </div>
                ) : hasSliderRange ? (
                  <div className="flex items-center gap-2.5 px-3 py-2 rounded-[12px] bg-[var(--rok-bg-surface-2)]">
                    <input
                      type="range"
                      min={extra.min}
                      max={extra.max}
                      step={extra.step ?? 1}
                      value={Number(values[field.id] ?? extra.min)}
                      onChange={(e) => setValues((v) => ({ ...v, [field.id]: Number(e.target.value) }))}
                      className="flex-1 accent-[var(--rok-blue-accent)] cursor-pointer"
                    />
                    <input
                      type="number"
                      min={extra.min}
                      max={extra.max}
                      step={extra.step ?? 1}
                      value={String(values[field.id] ?? extra.min ?? '')}
                      onChange={(e) => setValues((v) => ({ ...v, [field.id]: Number(e.target.value) }))}
                      className="w-16 h-7 px-2 rounded-[8px] bg-[var(--rok-bg-card)] border border-[var(--rok-border)] text-[13px] font-mono tabular-nums text-right outline-none"
                    />
                  </div>
                ) : (
                  <input
                    type={
                      field.type === 'secret'
                        ? 'password'
                        : field.type === 'number'
                          ? 'number'
                          : 'text'
                    }
                    required={field.required}
                    placeholder={field.placeholder}
                    value={String(values[field.id] ?? '')}
                    onChange={(e) =>
                      setValues((v) => ({
                        ...v,
                        [field.id]: field.type === 'number' ? Number(e.target.value) : e.target.value,
                      }))
                    }
                    className="w-full h-10 px-3 rounded-[12px] bg-[var(--rok-bg-surface-2)] border border-[var(--rok-border-subtle)] text-[14px] outline-none focus:border-[var(--rok-blue-accent)]"
                  />
                )}
              </div>
            );
          })}

          {validationError && (
            <div
              data-testid={`form-validation-error-${entry.id}`}
              className="text-[12px] text-[var(--rok-danger)] font-medium"
            >
              {validationError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDismiss()}
              className="h-9 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-[13.5px] font-medium cursor-pointer"
            >
              {bi('忽略', 'Dismiss', lang)}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[13.5px] font-semibold cursor-pointer"
            >
              {bi('提交', 'Submit', lang)}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
