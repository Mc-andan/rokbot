import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { bi } from '@/lib/i18n';
import { useRosterStore } from '@/stores/roster-store';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { RokBotLivingAvatar } from '@/components/common/LivingAvatar';
import { Modal } from '@/components/common/Modal';

const MAX_GROUP_BOTS = 6;

export const NewGroupDialog: React.FC = () => {
  const open = useUiStore((s) => s.newGroupOpen);
  const setOpen = useUiStore((s) => s.setNewGroupOpen);
  const pushToast = useUiStore((s) => s.pushToast);
  const lang = useSessionStore((s) => s.lang);
  const agents = useRosterStore((s) => s.agents);
  const createGroup = useRosterStore((s) => s.createGroup);

  const [name, setName] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const eligibleBots = agents.filter((a) => !a.isGroup);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= MAX_GROUP_BOTS) {
        pushToast(bi('群聊最多选择 6 个 Bot', 'Maximum 6 bots per group', lang), 'warning');
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    setSaving(true);
    try {
      await createGroup({
        ...(name.trim() ? { name: name.trim() } : {}),
        memberAgentIds: selectedIds,
      });
      setName('');
      setSelectedIds([]);
      setOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Create group failed', 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title={bi('新建群组', 'New Group', lang)}
      testId="new-group-dialog"
    >
      <form onSubmit={handleSubmit} className="p-4 space-y-4">
        <div>
          <label className="block text-[13px] font-semibold text-[var(--rok-text-secondary)] mb-1">
            {bi('群名称（可选，默认使用成员名）', 'Group name (optional)', lang)}
          </label>
          <input
            data-testid="new-group-name-input"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={bi('例如：产品研发组', 'e.g. Engineering Squad', lang)}
            className="w-full h-10 px-3 rounded-[var(--rok-radius-input)] bg-[var(--rok-bg-surface-2)] text-[14.5px] outline-none focus:ring-2 focus:ring-[var(--rok-blue-accent)]"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[13px] font-semibold text-[var(--rok-text-secondary)]">
              {bi('选择成员 Bot', 'Select member Bots', lang)}
            </span>
            <span
              data-testid="new-group-count"
              className="text-[12px] font-mono text-[var(--rok-text-muted)]"
            >
              {selectedIds.length}/{MAX_GROUP_BOTS}
            </span>
          </div>

          <div className="max-h-60 overflow-y-auto border border-[var(--rok-border)] rounded-[14px] divide-y divide-[var(--rok-border)]">
            {eligibleBots.length === 0 ? (
              <div className="p-4 text-center text-[13px] text-[var(--rok-text-muted)]">
                {bi('暂无可用 Bot，请先创建 Bot', 'No Bots available yet', lang)}
              </div>
            ) : (
              eligibleBots.map((bot) => {
                const checked = selectedIds.includes(bot.id);
                return (
                  <button
                    key={bot.id}
                    type="button"
                    data-testid={`new-group-member-${bot.id}`}
                    onClick={() => toggleId(bot.id)}
                    className="w-full px-3 py-2.5 flex items-center gap-3 hover:bg-[var(--rok-bg-surface-2)]/60 text-left cursor-pointer"
                  >
                    <RokBotLivingAvatar
                      id={bot.id}
                      name={bot.name}
                      avatarStyle={(bot as { avatarStyle?: string }).avatarStyle}
                      avatarShape={(bot as { avatarShape?: string }).avatarShape}
                      avatarColor={(bot as { avatarColor?: string }).avatarColor}
                      avatarUrl={bot.avatarUrl}
                      avatarDataUrl={bot.avatarDataUrl}
                      size={36}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-[14px] font-medium truncate">{bot.name}</div>
                      {bot.title && (
                        <div className="text-[12px] text-[var(--rok-text-muted)] truncate">
                          {bot.title}
                        </div>
                      )}
                    </div>
                    <div
                      className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                        checked
                          ? 'bg-[var(--rok-accent)] border-[var(--rok-accent)] text-[var(--rok-accent-text)]'
                          : 'border-[var(--rok-border)]'
                      }`}
                    >
                      {checked && <Check className="w-3.5 h-3.5" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>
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
            data-testid="new-group-submit-btn"
            disabled={saving || selectedIds.length === 0}
            className="h-9 px-5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-[14px] font-semibold disabled:opacity-40 cursor-pointer"
          >
            {saving ? bi('创建中…', 'Creating…', lang) : bi('创建群组', 'Create Group', lang)}
          </button>
        </div>
      </form>
    </Modal>
  );
};
