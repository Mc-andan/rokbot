#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const CHROME_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const OUTPUT_DIR = path.join(REPO_ROOT, 'docs', 'images', 'readme');
const MAX_SOCIAL_BYTES = 1024 * 1024;

const LOGO_SVG = readFileSync(path.join(REPO_ROOT, 'assets', 'logo', 'rokbot-logo.svg'), 'utf8');
const LOGO_DATA_URI = `data:image/svg+xml;base64,${Buffer.from(LOGO_SVG, 'utf8').toString('base64')}`;

const HERO_BG_BUF = readFileSync(path.join(OUTPUT_DIR, 'hero-art-bg.webp'));
const HERO_BG_DATA_URI = `data:image/webp;base64,${HERO_BG_BUF.toString('base64')}`;

const ICON_SHIELD = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>`;
const ICON_SLIDERS = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 2 7l10 5 10-5-10-5z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>`;
const ICON_WAVE = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/></svg>`;

const VARIANTS = [
  {
    id: 'zh',
    outFile: 'hero-card.png',
    rounded: true,
    lang: 'zh-CN',
    badgeText: '开源自托管',
    headlineLine1: '你的私有 AI 团队，',
    headlineLine2: '跑在自己服务器上。',
    headlineSize: '52px',
    headlineWeight: '600',
    tagline: '数据留本地 · 模型自由选 · 六端无缝接力',
    chips: ['本地隐私部署', '多模型自由路由', '语音与云桌面'],
    deployTag: 'Docker 一键部署',
    platformText: 'macOS · Windows · Linux · iOS · Android · Web',
  },
  {
    id: 'en',
    outFile: 'hero-card-en.png',
    rounded: true,
    lang: 'en',
    badgeText: 'Self-Hosted',
    headlineLine1: 'Your private AI team,',
    headlineLine2: 'on your own server.',
    headlineSize: '48px',
    headlineWeight: '700',
    tagline: 'Local data · Bring your own models · 6 native platforms',
    chips: ['Local Privacy', 'Any Model', 'Voice & Cloud Box'],
    deployTag: 'Docker Compose',
    platformText: 'macOS · Windows · Linux · iOS · Android · Web',
  },
  {
    id: 'tr',
    outFile: 'hero-card-tr.png',
    rounded: true,
    lang: 'tr',
    badgeText: 'Self-Hosted',
    headlineLine1: 'Özel AI ekibiniz,',
    headlineLine2: 'kendi sunucunuzda.',
    headlineSize: '46px',
    headlineWeight: '700',
    tagline: 'Yerel veri · Kendi modelleriniz · 6 yerel platform',
    chips: ['Yerel Gizlilik', 'Özgür Model', 'Ses ve Bulut PC'],
    deployTag: 'Docker Compose',
    platformText: 'macOS · Windows · Linux · iOS · Android · Web',
  },
  {
    id: 'social',
    outFile: 'social-preview.png',
    rounded: false,
    lang: 'zh-CN',
    badgeText: '开源自托管',
    headlineLine1: '你的私有 AI 团队，',
    headlineLine2: '跑在自己服务器上。',
    headlineSize: '52px',
    headlineWeight: '600',
    tagline: '数据留本地 · 模型自由选 · 六端无缝接力',
    chips: ['本地隐私部署', '多模型自由路由', '语音与云桌面'],
    deployTag: 'Docker 一键部署',
    platformText: 'macOS · Windows · Linux · iOS · Android · Web',
  },
];

function escapeHtml(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function buildHtml(variant) {
  const cardClass = variant.rounded ? 'card is-rounded' : 'card is-fullbleed';

  return `<!DOCTYPE html>
<html lang="${variant.lang}">
<head>
<meta charset="utf-8" />
<style>
  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }
  html, body {
    width: 1280px;
    height: 640px;
    overflow: hidden;
    background: #eef7fc;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", Inter, sans-serif;
    -webkit-font-smoothing: antialiased;
    text-rendering: geometricPrecision;
  }
  .card {
    position: relative;
    width: 1280px;
    height: 640px;
    overflow: hidden;
    background: #eef7fc;
  }
  .card.is-rounded {
    border-radius: 24px;
  }
  .card.is-rounded::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: 24px;
    border: 1px solid rgba(15, 23, 42, 0.09);
    pointer-events: none;
    z-index: 20;
  }

  .bg-art {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center;
    display: block;
    z-index: 1;
  }

  .left-scrim {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      90deg,
      rgba(244, 249, 252, 0.52) 0%,
      rgba(244, 249, 252, 0.26) 40%,
      transparent 58%
    );
    pointer-events: none;
    z-index: 2;
  }

  .left-col {
    position: relative;
    z-index: 10;
    width: 690px;
    height: 100%;
    padding: 52px 20px 46px 64px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }

  /* 1. Brand Lockup */
  .brand-lockup {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .brand-logo {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    filter: drop-shadow(0 8px 20px rgba(14, 74, 92, 0.14));
  }
  .brand-name {
    font-size: 28px;
    font-weight: 700;
    color: #0f172a;
    letter-spacing: -0.03em;
    line-height: 1;
  }
  .brand-badge {
    margin-left: 2px;
    padding: 5px 12px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.88);
    border: 1px solid rgba(15, 23, 42, 0.08);
    box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }
  .badge-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: #0ea5e9;
    box-shadow: 0 0 8px rgba(14, 165, 233, 0.55);
  }
  .badge-text {
    font-size: 12.5px;
    font-weight: 600;
    color: #334155;
    line-height: 1;
    letter-spacing: 0.01em;
  }

  /* 2. Two-Tone Sculpted Hero Copy */
  .hero-copy {
    margin: auto 0;
    padding-bottom: 12px;
  }
  .headline {
    font-size: ${variant.headlineSize};
    font-weight: ${variant.headlineWeight};
    line-height: 1.18;
    letter-spacing: -0.035em;
  }
  .headline-line {
    display: block;
    white-space: nowrap;
  }
  .headline-line-1 {
    color: #0f172a;
  }
  .headline-line-2 {
    background: linear-gradient(100deg, #0369a1 0%, #0ea5e9 55%, #0284c7 100%);
    -webkit-background-clip: text;
    color: transparent;
  }

  .tagline {
    margin-top: 18px;
    font-size: 18.5px;
    font-weight: 500;
    color: #475569;
    line-height: 1.4;
    letter-spacing: 0.005em;
  }

  .chips-row {
    margin-top: 26px;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 9px 15px;
    border-radius: 12px;
    font-size: 13.5px;
    font-weight: 600;
    line-height: 1;
    white-space: nowrap;
  }
  .chip-primary {
    background: linear-gradient(180deg, #1e2430 0%, #11151d 100%);
    color: #f8fafc;
    border: 1px solid rgba(255, 255, 255, 0.08);
    box-shadow: 0 10px 22px -8px rgba(15, 23, 42, 0.35);
  }
  .chip-primary svg {
    color: #38bdf8;
  }
  .chip-glass {
    background: rgba(255, 255, 255, 0.88);
    color: #0f172a;
    border: 1px solid rgba(15, 23, 42, 0.08);
    box-shadow: 0 4px 14px -4px rgba(15, 23, 42, 0.07);
  }
  .chip-glass svg {
    color: #0284c7;
  }

  /* 3. Anchored Bottom Platform Strip */
  .bottom-block {
    display: flex;
    flex-direction: column;
  }
  .bottom-divider {
    width: 520px;
    height: 1px;
    margin-bottom: 16px;
    background: linear-gradient(
      90deg,
      rgba(15, 23, 42, 0.11) 0%,
      rgba(15, 23, 42, 0.04) 75%,
      transparent 100%
    );
  }
  .platform-strip {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .deploy-tag {
    padding: 3px 9px;
    border-radius: 6px;
    background: rgba(14, 165, 233, 0.09);
    border: 1px solid rgba(14, 165, 233, 0.18);
    color: #0369a1;
    font-size: 12.5px;
    font-weight: 600;
    line-height: 1.3;
    white-space: nowrap;
  }
  .strip-sep {
    width: 1px;
    height: 12px;
    background: rgba(15, 23, 42, 0.14);
    flex-shrink: 0;
  }
  .platform-text {
    font-size: 13.5px;
    font-weight: 500;
    color: #475569;
    line-height: 1.4;
    letter-spacing: 0.01em;
    white-space: nowrap;
  }
</style>
</head>
<body>
  <div class="${cardClass}">
    <img class="bg-art" src="${HERO_BG_DATA_URI}" alt="" />
    <div class="left-scrim"></div>

    <div class="left-col">
      <div class="brand-lockup">
        <img class="brand-logo" src="${LOGO_DATA_URI}" alt="RokBot" />
        <span class="brand-name">RokBot</span>
        <span class="brand-badge">
          <span class="badge-dot"></span>
          <span class="badge-text">${escapeHtml(variant.badgeText)}</span>
        </span>
      </div>

      <div class="hero-copy">
        <h1 class="headline">
          <span class="headline-line headline-line-1">${escapeHtml(variant.headlineLine1)}</span>
          <span class="headline-line headline-line-2">${escapeHtml(variant.headlineLine2)}</span>
        </h1>
        <p class="tagline">${escapeHtml(variant.tagline)}</p>

        <div class="chips-row">
          <span class="chip chip-primary">${ICON_SHIELD}<span>${escapeHtml(variant.chips[0])}</span></span>
          <span class="chip chip-glass">${ICON_SLIDERS}<span>${escapeHtml(variant.chips[1])}</span></span>
          <span class="chip chip-glass">${ICON_WAVE}<span>${escapeHtml(variant.chips[2])}</span></span>
        </div>
      </div>

      <div class="bottom-block">
        <div class="bottom-divider"></div>
        <div class="platform-strip">
          <span class="deploy-tag">${escapeHtml(variant.deployTag)}</span>
          <span class="strip-sep"></span>
          <span class="platform-text">${escapeHtml(variant.platformText)}</span>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function renderChromeScreenshot(htmlPath, rawPngPath, scaleFactor) {
  execFileSync(
    CHROME_BIN,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      '--window-size=1280,640',
      `--force-device-scale-factor=${scaleFactor}`,
      `--screenshot=${rawPngPath}`,
      pathToFileURL(htmlPath).href,
    ],
    { stdio: 'pipe' },
  );
}

function postprocessWithPillow(rawPngPath, finalPngPath, rounded) {
  const pyScript = `
import sys
from PIL import Image, ImageDraw

raw_path, out_path, rounded_flag = sys.argv[1], sys.argv[2], sys.argv[3] == '1'
img = Image.open(raw_path)

if rounded_flag:
    img = img.convert('RGBA')
    w, h = img.size
    mask_hi = Image.new('L', (w * 2, h * 2), 0)
    draw = ImageDraw.Draw(mask_hi)
    draw.rounded_rectangle([(0, 0), (w * 2 - 1, h * 2 - 1)], radius=96, fill=255)
    mask = mask_hi.resize((w, h), Image.Resampling.LANCZOS)
    img.putalpha(mask)
    img.save(out_path, format='PNG', optimize=True, compress_level=9)
else:
    img = img.convert('RGB')
    img.save(out_path, format='PNG', optimize=True, compress_level=9)
`;
  execFileSync('python3', ['-c', pyScript, rawPngPath, finalPngPath, rounded ? '1' : '0'], {
    stdio: 'inherit',
  });
}

function main() {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'rokbot-hero-'));
  try {
    for (const variant of VARIANTS) {
      const htmlPath = path.join(tmpDir, `${variant.id}.html`);
      const outPngPath = path.join(OUTPUT_DIR, variant.outFile);

      writeFileSync(htmlPath, buildHtml(variant), 'utf8');

      if (variant.rounded) {
        const rawPngPath = path.join(tmpDir, `${variant.id}-2x.png`);
        renderChromeScreenshot(htmlPath, rawPngPath, 2);
        postprocessWithPillow(rawPngPath, outPngPath, true);
        const kb = (statSync(outPngPath).size / 1024).toFixed(1);
        console.log(`Generated ${path.relative(REPO_ROOT, outPngPath)} (${kb} KB @ 2x)`);
      } else {
        const scales = [2, 1.5, 1.25, 1];
        let picked = false;
        for (const scale of scales) {
          const rawPngPath = path.join(tmpDir, `${variant.id}-${scale}x.png`);
          const candPngPath = path.join(tmpDir, `${variant.id}-${scale}x-opt.png`);
          renderChromeScreenshot(htmlPath, rawPngPath, scale);
          postprocessWithPillow(rawPngPath, candPngPath, false);
          const bytes = statSync(candPngPath).size;
          if (bytes < MAX_SOCIAL_BYTES || scale === 1) {
            copyFileSync(candPngPath, outPngPath);
            const kb = (bytes / 1024).toFixed(1);
            console.log(`Generated ${path.relative(REPO_ROOT, outPngPath)} (${kb} KB @ ${scale}x)`);
            picked = true;
            break;
          }
        }
        if (!picked) {
          throw new Error(`Failed to generate ${variant.outFile} under ${MAX_SOCIAL_BYTES} bytes`);
        }
      }
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
