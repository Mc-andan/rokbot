import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Bot, Cpu, Monitor, Plug, Sparkles } from 'lucide-react';
import { bi } from '@/lib/i18n';
import { useSessionStore } from '@/stores/session-store';
import { useUiStore } from '@/stores/ui-store';
import { openHostAdminUrl } from '@/transport/desktop-bridge';
import { Modal } from './Modal';

export function getOnboardingStorageKey(accountId?: string | null): string {
  return `rokbot.onboarding.done:${accountId || 'browser'}`;
}

export function isOnboardingCompleted(accountId?: string | null): boolean {
  try {
    return localStorage.getItem(getOnboardingStorageKey(accountId)) === '1';
  } catch {
    return true;
  }
}

export function markOnboardingCompleted(accountId?: string | null): void {
  try {
    localStorage.setItem(getOnboardingStorageKey(accountId), '1');
  } catch {
    // ignore
  }
}

export const OnboardingTour: React.FC = () => {
  const open = useUiStore((s) => s.onboardingOpen);
  const setOpen = useUiStore((s) => s.setOnboardingOpen);
  const openSettings = useUiStore((s) => s.openSettings);
  const lang = useSessionStore((s) => s.lang);
  const activeAccount = useSessionStore((s) => s.activeAccount);

  const [step, setStep] = useState(0);

  const steps = [
    {
      icon: <Sparkles className="w-7 h-7 text-[var(--rok-blue-accent)]" />,
      titleZh: '欢迎使用 RokBot 私有 AI 工作区',
      titleEn: 'Welcome to RokBot Workspace',
      descZh:
        'RokBot 为你打造全天候在线的专属 AI Bot 团队。所有对话、记忆与工具执行均运行在你自己的 Host 上，数据完全自主可控。',
      descEn:
        'RokBot gives you an always-on team of personal AI Bots running on your own Host with full privacy and control.',
      actionLabelZh: '',
      actionLabelEn: '',
      onAction: undefined as (() => void) | undefined,
    },
    {
      icon: <Cpu className="w-7 h-7 text-[var(--rok-blue-accent)]" />,
      titleZh: '在 Host Admin 中统一管理模型与密钥',
      titleEn: 'Manage Models & Providers in Host Admin',
      descZh:
        '所有模型供应商、API Key 与路由策略均由宿主机后台 Host Admin (/admin/) 统一托管与配额控制，客户端无需单独配置模型。',
      descEn:
        'Model providers, API keys, and routing rules are centrally managed on your Host Admin console (/admin/).',
      actionLabelZh: '打开 Host Admin (/admin/)',
      actionLabelEn: 'Open Host Admin (/admin/)',
      onAction: () => {
        finishTour();
        void openHostAdminUrl(activeAccount?.gatewayUrl);
      },
    },
    {
      icon: <Monitor className="w-7 h-7 text-[var(--rok-blue-accent)]" />,
      titleZh: 'Bot 详情、例行任务与独立云电脑',
      titleEn: 'Bot Detail, Routines & Cloud Computer',
      descZh:
        '点击右上角进入 Bot 详情，可随时查看记忆与上下文、配置定时或 Webhook 触发的例行任务，或在需要时打开 Bot 的独立云电脑屏幕。',
      descEn:
        'Open Bot Detail anytime to manage memory, schedule or webhook-triggered Routines, or inspect and take control of the Bot Cloud Computer.',
      actionLabelZh: '',
      actionLabelEn: '',
      onAction: undefined as (() => void) | undefined,
    },
    {
      icon: <Plug className="w-7 h-7 text-[var(--rok-blue-accent)]" />,
      titleZh: '插件扩展与连接应用',
      titleEn: 'Unified Plugins & Connected Apps',
      descZh:
        '在「插件与集成」安装极光主题、提示词工坊、实时指标等 UI 插件或自建自定义插件；在连接应用中心接入 MCP 服务与 CUA 桌面操控。',
      descEn:
        'Install UI & workflow plugins or build custom manifests in Plugin Studio, and connect MCP / OAuth apps in the Connectors Center.',
      actionLabelZh: '浏览插件市场',
      actionLabelEn: 'Browse Plugins',
      onAction: () => {
        finishTour();
        openSettings('connectors');
      },
    },
  ];

  const finishTour = () => {
    markOnboardingCompleted(activeAccount?.id);
    setStep(0);
    setOpen(false);
  };

  if (!open) return null;

  const current = steps[step] ?? steps[0]!;
  const isLast = step === steps.length - 1;

  return (
    <Modal
      open={open}
      onClose={finishTour}
      title={bi('新手引导', 'Getting Started', lang)}
      testId="onboarding-tour-modal"
    >
      <div className="p-5 space-y-5">
        {/* Progress dots */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            {steps.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setStep(idx)}
                aria-label={`Step ${idx + 1}`}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  idx === step
                    ? 'w-6 bg-[var(--rok-blue-accent)]'
                    : 'w-2 bg-[var(--rok-border)]'
                }`}
              />
            ))}
          </div>
          <span className="text-xs font-mono text-[var(--rok-text-muted)]">
            {step + 1} / {steps.length}
          </span>
        </div>

        {/* Step Card */}
        <div className="p-5 rounded-[18px] bg-[var(--rok-bg-paper)] border border-[var(--rok-border-subtle)] space-y-3 text-center flex flex-col items-center">
          <div className="w-14 h-14 rounded-2xl bg-[var(--rok-blue-accent)]/12 flex items-center justify-center">
            {current.icon ?? <Bot className="w-7 h-7 text-[var(--rok-blue-accent)]" />}
          </div>
          <h3 className="text-[17px] font-bold text-[var(--rok-text-primary)]">
            {bi(current.titleZh, current.titleEn, lang)}
          </h3>
          <p className="text-[13.5px] leading-relaxed text-[var(--rok-text-secondary)] max-w-sm">
            {bi(current.descZh, current.descEn, lang)}
          </p>
          {current.onAction && (
            <button
              type="button"
              data-testid="onboarding-action-btn"
              onClick={current.onAction}
              className="h-8 px-3.5 rounded-full border border-[var(--rok-border)] bg-[var(--rok-bg-card)] hover:bg-[var(--rok-bg-surface-2)] text-xs font-semibold cursor-pointer transition"
            >
              {bi(current.actionLabelZh, current.actionLabelEn, lang)}
            </button>
          )}
        </div>

        {/* Footer controls */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            data-testid="onboarding-skip-btn"
            onClick={finishTour}
            className="h-9 px-3.5 rounded-full text-xs font-medium text-[var(--rok-text-muted)] hover:text-[var(--rok-text-primary)] cursor-pointer"
          >
            {bi('跳过引导', 'Skip', lang)}
          </button>

          <div className="flex items-center gap-2">
            {step > 0 && (
              <button
                type="button"
                data-testid="onboarding-prev-btn"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="h-9 px-4 rounded-full bg-[var(--rok-bg-surface-2)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{bi('上一步', 'Back', lang)}</span>
              </button>
            )}
            {isLast ? (
              <button
                type="button"
                data-testid="onboarding-finish-btn"
                onClick={finishTour}
                className="h-9 px-5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold cursor-pointer"
              >
                {bi('开始使用', 'Get Started', lang)}
              </button>
            ) : (
              <button
                type="button"
                data-testid="onboarding-next-btn"
                onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))}
                className="h-9 px-5 rounded-full bg-[var(--rok-accent)] text-[var(--rok-accent-text)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{bi('下一步', 'Next', lang)}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
