import { getDesktopBridge } from '@/transport/desktop-bridge';

export type AppearanceMode = 'light' | 'dark' | 'auto';
export type LocaleMode = 'zh' | 'en' | 'auto';
export type UserBubbleAccent = 'monochrome' | 'blue';

const APPEARANCE_KEY = 'rb:global:appearance';
const LOCALE_KEY = 'rb:global:locale';
const USER_BUBBLE_ACCENT_KEY = 'rb:global:userBubbleAccent';

export function readStoredUserBubbleAccent(): UserBubbleAccent {
  try {
    const v = localStorage.getItem(USER_BUBBLE_ACCENT_KEY);
    if (v === 'blue' || v === 'monochrome') return v;
  } catch {
    // ignore
  }
  return 'monochrome';
}

export function applyUserBubbleAccent(mode: UserBubbleAccent): void {
  try {
    localStorage.setItem(USER_BUBBLE_ACCENT_KEY, mode);
  } catch {
    // ignore
  }
  if (typeof document !== 'undefined') {
    if (mode === 'blue') {
      document.documentElement.setAttribute('data-user-bubble', 'blue');
    } else {
      document.documentElement.removeAttribute('data-user-bubble');
    }
  }
}

export function readStoredAppearance(): AppearanceMode {
  try {
    const v = localStorage.getItem(APPEARANCE_KEY);
    if (v === 'light' || v === 'dark' || v === 'auto') return v;
  } catch {
    // ignore
  }
  return 'auto';
}

export function resolveEffectiveTheme(mode: AppearanceMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';
  }
  return 'light';
}

export function applyAppearance(mode: AppearanceMode): void {
  try {
    localStorage.setItem(APPEARANCE_KEY, mode);
  } catch {
    // ignore
  }
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (mode === 'auto') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', mode);
    }
    const effective = resolveEffectiveTheme(mode);
    root.classList.toggle('dark', effective === 'dark');
    root.style.colorScheme = effective;
    root.style.backgroundColor = effective === 'dark' ? '#141414' : '#FCFCFC';
  }
  const bridge = getDesktopBridge();
  const effective = resolveEffectiveTheme(mode);
  bridge?.window.setThemeSource?.(mode === 'auto' ? 'system' : mode);
  bridge?.window.setTitleBarOverlayTone?.(effective);
}

export function readStoredLocale(): LocaleMode {
  try {
    const v = localStorage.getItem(LOCALE_KEY);
    if (v === 'zh' || v === 'en' || v === 'auto') return v;
  } catch {
    // ignore
  }
  return 'zh';
}

export function saveLocale(mode: LocaleMode): void {
  try {
    localStorage.setItem(LOCALE_KEY, mode);
  } catch {
    // ignore
  }
}

export function resolveLanguage(mode: LocaleMode): 'zh' | 'en' {
  if (mode === 'zh' || mode === 'en') return mode;
  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }
  return 'zh';
}
