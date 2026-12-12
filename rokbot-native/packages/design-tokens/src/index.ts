import tokensData from '../tokens.json' with { type: 'json' };

export type ThemeMode = 'light' | 'dark';

export interface RokBotColorPalette {
  bgPaper: string;
  bgCard: string;
  bgSurface2: string;
  bgHeader: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  border: string;
  accent: string;
  accentText: string;
  blueAccent: string;
  userBubble: string;
  userBubbleText: string;
  assistantBubble: string;
  assistantBubbleText: string;
  toolBubble: string;
  danger: string;
  success: string;
  warning: string;
}

export interface TypographyStyle {
  size: number;
  weight: number;
  lineHeight: number;
}

export interface SoundAssetDescriptor {
  id: string;
  file: string;
  durationMs: number;
}

export interface RokBotDesignTokens {
  version: string;
  colors: Record<ThemeMode, RokBotColorPalette>;
  avatarPalette: readonly string[];
  brand: {
    tileGradientStart: string;
    tileGradientEnd: string;
    androidIconBackground: string;
    tileGradientAngleDeg: number;
  };
  radii: {
    sm: number;
    md: number;
    card: number;
    pill: number;
    full: number;
  };
  spacing: {
    xs: number;
    sm: number;
    md: number;
    lg: number;
    xl: number;
    xxl: number;
    headerHorizontal: number;
    headerVertical: number;
    cardHorizontal: number;
    cardVertical: number;
  };
  sizes: {
    iconButton: number;
    navRowMinHeight: number;
    avatarSm: number;
    avatarMd: number;
    avatarLg: number;
    dividerHairline: number;
    borderWidth: number;
  };
  typography: {
    headerTitle: TypographyStyle;
    navRow: TypographyStyle;
    body: TypographyStyle;
    pillButton: TypographyStyle;
    caption: TypographyStyle;
    sectionLabel: TypographyStyle;
  };
  motion: {
    busySpinMs: number;
    fastMs: number;
    normalMs: number;
  };
  sounds: readonly SoundAssetDescriptor[];
}

export const tokens: RokBotDesignTokens = tokensData;

export function getPalette(mode: ThemeMode): RokBotColorPalette {
  return tokens.colors[mode];
}

export function avatarColorForLabel(label: string): string {
  const safe = label.trim() || 'G';
  let hash = 0;
  for (let i = 0; i < safe.length; i += 1) {
    hash = (Math.imul(31, hash) + safe.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % tokens.avatarPalette.length;
  return tokens.avatarPalette[index] ?? '#2563EB';
}
