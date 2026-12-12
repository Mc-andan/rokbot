import React, { useState } from 'react';
import { bi } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { Modal } from '@/components/common/Modal';

export const NewBotDialog: React.FC = () => {
  const open = useUiStore((s) => s.newBotOpen);
  const setOpen = useUiStore((s) => s.setNewBotOpen);
  const pushToast = useUiStore((s) => s.pushToast);
  const lang = useSessionStore((s) => s.lang);
  const createBot = useRosterStore((s) => s.createBot);

  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await createBot({
        name: trimmed,
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
      });
      setName('');
      setTitle('');
      setDescription('');
      setOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Create failed', 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title={bi('新建 Bot', 'New Bot', lang)}
      testId="new-bot-dialog"
    >
      <form onSubmit={handleSubmit} className="p-4 space-y-4">
        <div>
          <label className="block text-[13px] font-semibold text-[var(--rok-text-secondary)] mb-1">
            {bi('名称 *', 'Name *', lang)}
          </label>
          <input
            data-testid="new-bot-name-input"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={bi('例如：代码助手', 'e.g. Code Assistant', lang)}
            className="w-full h-10 px-3 rounded-[var(--rok-radius-input)] bg-[var(--rok-bg-surface-2)] text-[14.5px] outline-none focus:ring-2 focus:ring-[var(--rok-blue-accent)]"
          />
        </div>

        <div>
          <label className="block text-[13px] font-semibold text-[var(--rok-text-secondary)] mb-1">
            {bi('简介头衔（可选）', 'Role / Subtitle (optional)', lang)}
          </label>
          <input
            data-testid="new-bot-title-input"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={bi('例如：TypeScript & 架构审查', 'e.g. TypeScript & architecture', lang)}
            className="w-full h-10 px-3 rounded-[var(--rok-radius-input)] bg-[var(--rok-bg-surface-2)] text-[14.5px] outline-none focus:ring-2 focus:ring-[var(--rok-blue-accent)]"
          />
        </div>

        <div>
          <label className="block text-[13px] font-semibold text-[var(--rok-text-secondary)] mb-1">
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
            onClick={() => setOpen(false)}
            className="h-9 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-[14px] font-medium"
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
