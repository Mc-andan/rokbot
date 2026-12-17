import React, { useEffect, useState } from 'react';
import type { BotTemplate } from '@rokbot/protocol';
import { BOT_AVATAR_STYLES, DEFAULT_BOT_AVATAR_STYLE } from '@rokbot/design-tokens';
import { bi } from '@/lib/i18n';
import { AVATAR_SHAPES, AVATAR_SWATCHES, type AvatarShapeId } from '@/lib/avatar-shapes';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { api } from '@/transport';
import { Modal } from '@/components/common/Modal';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';

export interface PersonaTemplate {
  id: string;
  zh: string;
  en: string;
  title: { zh: string; en: string };
  description: { zh: string; en: string };
}

export const PERSONA_TEMPLATES: PersonaTemplate[] = [
  {
    id: 'general',
    zh: '全能助手',
    en: 'All-round Assistant',
    title: { zh: '通用智能助理', en: 'General-purpose assistant' },
    description: {
      zh: '你是一位全能、可靠、善于沟通的智能助手。先理解目标，再给出清晰、可执行的回答；遇到不确定的信息时坦诚说明。',
      en: 'You are a reliable, well-rounded assistant. Understand the goal first, then answer clearly and actionably, and say so when you are unsure.',
    },
  },
  {
    id: 'code-review',
    zh: '代码审查',
    en: 'Code Reviewer',
    title: { zh: '代码审查与架构建议', en: 'Code review & architecture' },
    description: {
      zh: '你是一位资深工程师，负责审查代码：指出缺陷、安全隐患与性能问题，给出最小改动的修复建议，并说明取舍理由。',
      en: 'You are a senior engineer reviewing code: point out bugs, security and performance issues, propose minimal fixes, and explain the trade-offs.',
    },
  },
  {
    id: 'writing',
    zh: '写作润色',
    en: 'Writing Polisher',
    title: { zh: '文案写作与润色', en: 'Copywriting & editing' },
    description: {
      zh: '你是一位细腻的写作编辑：保持作者原意，优化结构、措辞与语气，让文字更清晰、有节奏、有感染力。',
      en: 'You are a careful editor: keep the author\'s intent while improving structure, wording and tone so the text reads clearly and with rhythm.',
    },
  },
  {
    id: 'research',
    zh: '研究分析',
    en: 'Research Analyst',
    title: { zh: '调研与深度分析', en: 'Research & deep analysis' },
    description: {
      zh: '你是一位严谨的研究分析师：拆解问题、搜集并交叉验证信息、给出结构化结论，并标明依据与不确定性。',
      en: 'You are a rigorous analyst: break problems down, gather and cross-check information, and deliver structured conclusions with sources and caveats.',
    },
  },
];

export const NewBotDialog: React.FC = () => {
  const open = useUiStore((s) => s.newBotOpen);
  const setOpen = useUiStore((s) => s.setNewBotOpen);
  const pushToast = useUiStore((s) => s.pushToast);
  const lang = useSessionStore((s) => s.lang);
  const createBot = useRosterStore((s) => s.createBot);
  const upsertAgent = useRosterStore((s) => s.upsertAgent);
  const selectAgent = useRosterStore((s) => s.selectAgent);

  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [avatarStyle, setAvatarStyle] = useState<string>(DEFAULT_BOT_AVATAR_STYLE);
  const [avatarShape, setAvatarShape] = useState<AvatarShapeId>('blob');
  const [avatarColor, setAvatarColor] = useState<string>(AVATAR_SWATCHES[0]);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [hostTemplates, setHostTemplates] = useState<BotTemplate[]>([]);
  const [selectedHostTemplateId, setSelectedHostTemplateId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void api
      .listTemplates()
      .then((res) => {
        if (!cancelled && Array.isArray(res?.templates)) {
          setHostTemplates(res.templates);
        }
      })
      .catch(() => {
        if (!cancelled) setHostTemplates([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const applyTemplate = (t: PersonaTemplate) => {
    const key = lang === 'zh' ? 'zh' : 'en';
    setSelectedHostTemplateId(null);
    setTemplateId(t.id);
    if (!name.trim()) setName(t[key]);
    setTitle(t.title[key]);
    setDescription(t.description[key]);
  };

  const applyHostTemplate = (tpl: BotTemplate) => {
    const ext = tpl as BotTemplate & {
      id?: string;
      title?: string;
      description?: string;
      instructions?: string;
      avatarShape?: string;
      avatarColor?: string;
      avatarStyle?: string;
    };
    const tid = ext.id || tpl.name;
    setTemplateId(null);
    setSelectedHostTemplateId(tid);
    if (!name.trim() && tpl.name) setName(tpl.name);
    if (ext.title) setTitle(ext.title);
    if (ext.instructions || ext.description) {
      setDescription(ext.instructions || ext.description || '');
    }
    if (ext.avatarShape && AVATAR_SHAPES.some((s) => s.id === ext.avatarShape)) {
      setAvatarShape(ext.avatarShape as AvatarShapeId);
    }
    if (ext.avatarColor) setAvatarColor(ext.avatarColor);
    if (ext.avatarStyle) setAvatarStyle(ext.avatarStyle);
  };

  const reset = () => {
    setName('');
    setTitle('');
    setDescription('');
    setAvatarStyle(DEFAULT_BOT_AVATAR_STYLE);
    setAvatarShape('blob');
    setAvatarColor(AVATAR_SWATCHES[0]);
    setTemplateId(null);
    setSelectedHostTemplateId(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      if (selectedHostTemplateId) {
        const res = await api.createAgentFromTemplate({
          templateId: selectedHostTemplateId,
          name: trimmed,
        });
        if (res?.agent) {
          upsertAgent(res.agent);
          selectAgent(res.agent.id);
        }
      } else {
        await createBot({
          name: trimmed,
          ...(title.trim() ? { title: title.trim() } : {}),
          ...(description.trim() ? { description: description.trim() } : {}),
          avatarShape,
          avatarColor,
          avatarStyle,
        });
      }
      reset();
      setOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Create failed', 'danger');
    } finally {
      setSaving(false);
    }
  };

  const labelCls = 'block text-[13px] font-semibold text-[var(--rok-text-secondary)] mb-1.5';
  const inputCls =
    'w-full h-10 px-3 rounded-[var(--rok-radius-input)] bg-[var(--rok-bg-surface-2)] text-[14.5px] outline-none focus:ring-2 focus:ring-[var(--rok-blue-accent)]';

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) setOpen(false);
      }}
      closeDisabled={saving}
      title={bi('新建 Bot', 'New Bot', lang)}
      testId="new-bot-dialog"
    >
      <form onSubmit={handleSubmit} className="p-4 space-y-4 max-h-[72vh] overflow-y-auto">
        {/* Live avatar preview */}
        <div className="flex flex-col items-center gap-2 py-1">
          <div
            data-testid="new-bot-avatar-preview"
            className="rounded-[28px] bg-[var(--rok-bg-surface-2)] p-4"
          >
            <RokBotLivingAvatar
              id={name.trim() || 'new-bot'}
              name={name.trim() || 'New Bot'}
              avatarStyle={avatarStyle}
              avatarShape={avatarShape}
              avatarColor={avatarColor}
              size={84}
              thinking
            />
          </div>
          <span className="text-[12px] text-[var(--rok-text-muted)]">
            {bi('实时预览', 'Live preview', lang)}
          </span>
        </div>

        {/* Persona starters */}
        <div>
          <label className={labelCls}>{bi('快速人设', 'Quick persona', lang)}</label>
          <div className="flex flex-wrap gap-1.5" data-testid="new-bot-templates">
            {PERSONA_TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={`new-bot-template-${t.id}`}
                aria-pressed={templateId === t.id}
                onClick={() => applyTemplate(t)}
                className={`h-8 px-3 rounded-full text-[13px] font-medium border cursor-pointer transition-all duration-150 ${
                  templateId === t.id
                    ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)] border-transparent'
                    : 'bg-[var(--rok-bg-surface-2)] border-[var(--rok-border)] hover:border-[var(--rok-text-muted)]'
                }`}
              >
                {lang === 'zh' ? t.zh : t.en}
              </button>
            ))}
          </div>
        </div>

        {hostTemplates.length > 0 && (
          <div>
            <label className={labelCls}>{bi('已保存模板', 'Saved Templates', lang)}</label>
            <div className="flex flex-wrap gap-1.5" data-testid="new-bot-host-templates">
              {hostTemplates.map((tpl) => {
                const tid = (tpl as BotTemplate & { id?: string }).id || tpl.name;
                return (
                  <button
                    key={tid}
                    type="button"
                    data-testid={`new-bot-host-template-${tid}`}
                    aria-pressed={selectedHostTemplateId === tid}
                    onClick={() => applyHostTemplate(tpl)}
                    className={`h-8 px-3 rounded-full text-[13px] font-medium border cursor-pointer transition-all duration-150 ${
                      selectedHostTemplateId === tid
                        ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)] border-transparent'
                        : 'bg-[var(--rok-bg-surface-2)] border-[var(--rok-border)] hover:border-[var(--rok-text-muted)]'
                    }`}
                  >
                    {tpl.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div>
          <label className={labelCls}>{bi('名称 *', 'Name *', lang)}</label>
          <input
            data-testid="new-bot-name-input"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={bi('例如：代码助手', 'e.g. Code Assistant', lang)}
            className={inputCls}
          />
        </div>

        {/* Shape chips */}
        <div>
          <label className={labelCls}>{bi('形状', 'Shape', lang)}</label>
          <div className="flex flex-wrap gap-2" data-testid="new-bot-shapes">
            {AVATAR_SHAPES.map((sh) => (
              <button
                key={sh.id}
                type="button"
                data-testid={`new-bot-shape-${sh.id}`}
                aria-pressed={avatarShape === sh.id}
                aria-label={lang === 'zh' ? sh.zh : sh.en}
                onClick={() => setAvatarShape(sh.id)}
                className={`h-11 px-2.5 rounded-[14px] border flex items-center gap-1.5 cursor-pointer transition-all duration-150 ${
                  avatarShape === sh.id
                    ? 'border-[var(--rok-text-primary)] bg-[var(--rok-bg-surface-2)]'
                    : 'border-[var(--rok-border)] hover:border-[var(--rok-text-muted)]'
                }`}
              >
                <svg width="22" height="22" viewBox="0 0 100 100" aria-hidden="true">
                  <path d={sh.path} fill={avatarColor} />
                </svg>
                <span className="text-[12px] text-[var(--rok-text-secondary)]">
                  {lang === 'zh' ? sh.zh : sh.en}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Color swatches */}
        <div>
          <label className={labelCls}>{bi('颜色', 'Color', lang)}</label>
          <div className="flex gap-2.5" data-testid="new-bot-colors">
            {AVATAR_SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                data-testid={`new-bot-color-${c.slice(1)}`}
                aria-pressed={avatarColor === c}
                aria-label={c}
                onClick={() => setAvatarColor(c)}
                className={`w-7 h-7 rounded-full cursor-pointer transition-transform duration-150 hover:scale-110 ${
                  avatarColor === c
                    ? 'ring-2 ring-offset-2 ring-[var(--rok-text-primary)] ring-offset-[var(--rok-bg-card)]'
                    : ''
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>

        {/* Style pills */}
        <div>
          <label className={labelCls}>{bi('风格', 'Style', lang)}</label>
          <div className="flex flex-wrap gap-1.5" data-testid="new-bot-styles">
            {BOT_AVATAR_STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                data-testid={`new-bot-style-${st.id}`}
                aria-pressed={avatarStyle === st.id}
                onClick={() => setAvatarStyle(st.id)}
                className={`h-8 px-3 rounded-full text-[13px] font-medium border cursor-pointer transition-all duration-150 ${
                  avatarStyle === st.id
                    ? 'bg-[var(--rok-accent)] text-[var(--rok-accent-text)] border-transparent'
                    : 'bg-[var(--rok-bg-surface-2)] border-[var(--rok-border)] hover:border-[var(--rok-text-muted)]'
                }`}
              >
                {lang === 'zh' ? st.nameZh : st.nameEn}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className={labelCls}>{bi('简介头衔（可选）', 'Role / Subtitle (optional)', lang)}</label>
          <input
            data-testid="new-bot-title-input"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={bi('例如：TypeScript & 架构审查', 'e.g. TypeScript & architecture', lang)}
            className={inputCls}
          />
        </div>

        <div>
          <label className={labelCls}>
            {bi('人设与指令（可选）', 'Persona / Instructions (optional)', lang)}
          </label>
          <textarea
            data-testid="new-bot-desc-input"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={bi('描述这个 Bot 的专长和工作方式…', 'Describe what this Bot specializes in…', lang)}
            className="w-full p-3 rounded-[var(--rok-radius-input)] bg-[var(--rok-bg-surface-2)] text-[14.5px] outline-none focus:ring-2 focus:ring-[var(--rok-blue-accent)] resize-none"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => {
              if (!saving) setOpen(false);
            }}
            className="h-9 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-[14px] font-medium disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            {bi('取消', 'Cancel', lang)}
          </button>
          <button
            type="submit"
            data-testid="new-bot-submit-btn"
            disabled={saving || !name.trim()}
            className="h-9 px-5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[14px] font-semibold disabled:opacity-40 cursor-pointer"
          >
            {saving ? bi('创建中…', 'Creating…', lang) : bi('创建', 'Create', lang)}
          </button>
        </div>
      </form>
    </Modal>
  );
};
