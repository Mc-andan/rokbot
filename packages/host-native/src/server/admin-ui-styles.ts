export const ADMIN_STYLES = `
:root {
  color-scheme: light;
  --bg-paper: #FCFCFC;
  --bg-sidebar: #F5F5F7;
  --bg-card: #FFFFFF;
  --bg-surface-2: #F2F2F7;
  --bg-header: #F8F9FB;
  --bg-glass: rgba(255, 255, 255, 0.82);
  --bg-code: #F6F7F9;
  --bg-code-header: #ECEEF2;
  --text-primary: #141414;
  --text-secondary: #6E6E73;
  --text-muted: #8E8E93;
  --border: #E5E5EA;
  --border-subtle: rgba(0, 0, 0, 0.06);
  --accent: #141414;
  --accent-text: #FFFFFF;
  --blue-accent: #2563EB;
  --cyan-accent: #06B6D4;
  --orange-accent: #EA580C;
  --success: #16A34A;
  --success-bg: rgba(22, 163, 74, 0.12);
  --warning: #D97706;
  --warning-bg: rgba(217, 119, 6, 0.12);
  --danger: #DC2626;
  --danger-bg: rgba(220, 38, 38, 0.12);
  --info-bg: rgba(37, 99, 235, 0.10);
  --shadow-ambient: rgba(0, 0, 0, 0.08);
  --switch-track-on: #141414;
  --switch-thumb-on: #FFFFFF;
  --switch-track-off: #E5E5EA;
  --switch-thumb-off: #FFFFFF;
  --radius-card: 18px;
  --radius-input: 12px;
  --radius-pill: 999px;
  --sidebar-width: 236px;
}

[data-theme="dark"] {
  color-scheme: dark;
  --bg-paper: #141414;
  --bg-sidebar: #16161A;
  --bg-card: #1E1E22;
  --bg-surface-2: #2C2C32;
  --bg-header: #1A1A1E;
  --bg-glass: rgba(30, 30, 36, 0.82);
  --bg-code: #181A20;
  --bg-code-header: #22252E;
  --text-primary: #F5F5F7;
  --text-secondary: #A1A1AA;
  --text-muted: #71717A;
  --border: #303038;
  --border-subtle: rgba(255, 255, 255, 0.08);
  --accent: #F5F5F7;
  --accent-text: #141414;
  --blue-accent: #60A5FA;
  --cyan-accent: #22D3EE;
  --orange-accent: #FB923C;
  --success: #4ADE80;
  --success-bg: rgba(74, 222, 128, 0.14);
  --warning: #FBBF24;
  --warning-bg: rgba(251, 191, 36, 0.14);
  --danger: #F87171;
  --danger-bg: rgba(248, 113, 113, 0.14);
  --info-bg: rgba(96, 165, 250, 0.14);
  --shadow-ambient: rgba(0, 0, 0, 0.36);
  --switch-track-on: #F5F5F7;
  --switch-thumb-on: #141414;
  --switch-track-off: #2C2C32;
  --switch-thumb-off: #A1A1AA;
}

*, *::before, *::after {
  box-sizing: border-box;
}

* {
  scrollbar-width: thin;
  scrollbar-color: var(--border) transparent;
}

::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

::-webkit-scrollbar-track {
  background: transparent;
}

::-webkit-scrollbar-thumb {
  background-color: var(--border);
  border-radius: 999px;
}

::-webkit-scrollbar-thumb:hover {
  background-color: var(--text-muted);
}

html, body {
  margin: 0;
  padding: 0;
  min-height: 100%;
  background-color: var(--bg-paper);
  color: var(--text-primary);
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  -webkit-font-smoothing: antialiased;
}

a {
  color: inherit;
  text-decoration: none;
}

button, input, select, textarea {
  font: inherit;
  color: inherit;
}

.hidden {
  display: none !important;
}

/* Unified High-Contrast Capsule Toggle Switch */
.rok-switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 44px;
  height: 24px;
  flex-shrink: 0;
  cursor: pointer;
  user-select: none;
}

.rok-switch input {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
  margin: 0;
  pointer-events: none;
}

.rok-switch-track {
  position: relative;
  width: 44px;
  height: 24px;
  border-radius: 999px;
  background-color: var(--switch-track-off);
  border: 1px solid var(--border-subtle);
  transition: background-color 180ms ease, border-color 180ms ease;
}

.rok-switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background-color: var(--switch-thumb-off);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.22);
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms ease;
}

.rok-switch input:checked + .rok-switch-track {
  background-color: var(--switch-track-on);
  border-color: transparent;
}

.rok-switch input:checked + .rok-switch-track .rok-switch-thumb {
  transform: translateX(20px);
  background-color: var(--switch-thumb-on);
}

.rok-switch input:focus-visible + .rok-switch-track {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.rok-switch input:disabled + .rok-switch-track {
  opacity: 0.45;
  cursor: not-allowed;
}

/* Living Brand Animations */
@keyframes rok-breathe {
  0%, 100% { transform: scale(1); opacity: 0.94; }
  50% { transform: scale(1.035); opacity: 1; }
}

@keyframes rok-orbit-spin {
  0% { transform: rotate(0deg); }
  100% { transform: rotate(360deg); }
}

@keyframes rok-beacon-pulse {
  0%, 100% { opacity: 0.85; transform: scale(1); }
  50% { opacity: 1; transform: scale(1.18); }
}

@keyframes rok-scan-x {
  0%, 100% { transform: translateX(-6px); opacity: 0.7; }
  50% { transform: translateX(6px); opacity: 1; }
}

.rok-living-logo {
  overflow: visible;
}

.rok-logo-breathe {
  transform-box: fill-box;
  transform-origin: center;
  animation: rok-breathe 3.2s ease-in-out infinite;
}

@keyframes rok-orb-core-drift {
  0%, 100% { transform: translate(-4px, -3px) scale(0.96); opacity: 0.78; }
  50% { transform: translate(5px, 4px) scale(1.06); opacity: 0.96; }
}

@keyframes rok-orbit-spin-rev {
  0% { transform: rotate(360deg); }
  100% { transform: rotate(0deg); }
}

.rok-logo-orbit {
  transform-box: fill-box;
  transform-origin: center;
  animation: rok-orbit-spin 12s linear infinite;
}

.rok-orb-core {
  transform-box: view-box;
  transform-origin: 50px 50px;
  animation: rok-orb-core-drift 4.6s ease-in-out infinite;
}

.rok-orb-orbit {
  transform-box: view-box;
  transform-origin: 50px 50px;
  animation: rok-orbit-spin 7.2s linear infinite;
}

.rok-orb-orbit-rev {
  transform-box: view-box;
  transform-origin: 50px 50px;
  animation: rok-orbit-spin-rev 10.6s linear infinite;
}

.rok-orb-orbit-slow {
  transform-box: view-box;
  transform-origin: 50px 50px;
  animation: rok-orbit-spin 14.2s linear infinite;
}

.rok-beacon {
  transform-box: fill-box;
  transform-origin: center;
  animation: rok-beacon-pulse 2.2s ease-in-out infinite;
}

.rok-scan-bar {
  animation: rok-scan-x 2s ease-in-out infinite;
}

/* Login / First-Run Setup View */
.auth-screen {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  background-color: var(--bg-paper);
  background-image:
    radial-gradient(circle at 50% 18%, rgba(6, 182, 212, 0.14), transparent 52%),
    radial-gradient(circle at 80% 82%, rgba(37, 99, 235, 0.08), transparent 48%);
  position: relative;
}

.auth-topbar {
  position: fixed;
  top: 18px;
  right: 20px;
  display: flex;
  align-items: center;
  gap: 8px;
  z-index: 10;
}

.auth-topbar .rok-select {
  width: auto;
  min-width: 126px;
}

.auth-card {
  width: 100%;
  max-width: 420px;
  background-color: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 24px;
  padding: 32px 28px 26px;
  box-shadow: 0 22px 60px var(--shadow-ambient);
}

.auth-brand {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  margin-bottom: 24px;
}

.auth-brand h1 {
  margin: 14px 0 4px;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.auth-brand p {
  margin: 0;
  font-size: 13px;
  color: var(--text-secondary);
}

.field-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 14px;
}

.field-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
}

.input-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.input, .select, .textarea {
  width: 100%;
  padding: 9px 12px;
  border-radius: var(--radius-input);
  border: 1px solid var(--border);
  background-color: var(--bg-surface-2);
  color: var(--text-primary);
  outline: none;
  transition: border-color 140ms ease, background-color 140ms ease;
}

.input:focus, .select:focus, .textarea:focus {
  border-color: var(--accent);
  background-color: var(--bg-card);
}

.textarea {
  min-height: 84px;
  resize: vertical;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12.5px;
}

.pw-toggle {
  position: absolute;
  right: 8px;
  background: transparent;
  border: 0;
  padding: 4px 6px;
  border-radius: 8px;
  color: var(--text-muted);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
}

.pw-toggle:hover {
  color: var(--text-primary);
  background-color: var(--border-subtle);
}

.auth-footer {
  margin-top: 18px;
  padding-top: 16px;
  border-top: 1px solid var(--border-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
}

/* App Shell Layout */
.app-shell {
  display: flex;
  min-height: 100vh;
  background-color: var(--bg-paper);
}

.sidebar {
  width: var(--sidebar-width);
  flex-shrink: 0;
  background-color: var(--bg-sidebar);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  position: sticky;
  top: 0;
  height: 100vh;
  z-index: 30;
}

.sidebar-top {
  padding: 16px 16px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.brand-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.brand-title {
  font-size: 15px;
  font-weight: 700;
  letter-spacing: -0.01em;
  display: flex;
  align-items: center;
  gap: 5px;
}

.brand-subtitle {
  font-weight: 400;
  color: var(--text-secondary);
}

.sidebar-nav {
  flex: 1;
  overflow-y: auto;
  padding: 4px 10px 12px;
}

.nav-group {
  margin-bottom: 14px;
}

.nav-group-label {
  padding: 6px 10px 4px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.03em;
  color: var(--text-muted);
  text-transform: uppercase;
}

.nav-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 0;
  background: transparent;
  color: var(--text-secondary);
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
  text-align: left;
  transition: background-color 140ms ease, color 140ms ease;
}

.nav-item:hover {
  background-color: var(--border-subtle);
  color: var(--text-primary);
}

.nav-item.active {
  background-color: var(--bg-card);
  color: var(--text-primary);
  font-weight: 600;
  box-shadow: 0 1px 3px var(--shadow-ambient);
}

.nav-item svg {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  opacity: 0.85;
}

.sidebar-bottom {
  padding: 12px 12px 14px;
  border-top: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sidebar-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
}

.sidebar-controls #sbThemeBtn {
  flex: 0 0 auto;
}

.sidebar-controls .rok-select {
  flex: 1 1 0;
  min-width: 0;
}

.pill-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 32px;
  line-height: 1;
  padding: 0 11px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border);
  background-color: var(--bg-card);
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease;
}

.pill-btn:hover {
  background-color: var(--bg-surface-2);
}

.pill-btn.active {
  background-color: var(--accent);
  color: var(--accent-text);
  border-color: var(--accent);
}

/* Custom Select Dropdown (Zero Native Controls) */
.rok-select {
  position: relative;
  display: inline-flex;
  width: 100%;
  min-width: 0;
  vertical-align: middle;
}

.rok-select-native {
  position: absolute !important;
  opacity: 0 !important;
  width: 1px !important;
  height: 1px !important;
  pointer-events: none !important;
  margin: 0 !important;
  padding: 0 !important;
  overflow: hidden !important;
  clip: rect(0 0 0 0) !important;
}

.rok-select-btn {
  width: 100%;
  min-width: 0;
  height: 36px;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 10px 0 12px;
  border-radius: var(--radius-input);
  border: 1px solid var(--border);
  background-color: var(--bg-surface-2);
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  text-align: left;
  transition: border-color 140ms ease, background-color 140ms ease, box-shadow 140ms ease;
}

.rok-select-btn:hover {
  border-color: var(--text-muted);
}

.rok-select-btn:focus-visible,
.rok-select-btn[aria-expanded="true"] {
  outline: none;
  border-color: var(--accent);
  background-color: var(--bg-card);
}

.rok-select-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.rok-select.rok-select-pill .rok-select-btn {
  height: 32px;
  border-radius: 999px;
  padding: 0 9px 0 12px;
  font-size: 12px;
  background-color: var(--bg-card);
}

.rok-select-label {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rok-select-chev {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  color: var(--text-muted);
  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.rok-select-btn[aria-expanded="true"] .rok-select-chev {
  transform: rotate(180deg);
  color: var(--text-primary);
}

@keyframes rok-pop-in {
  from { opacity: 0; transform: translateY(4px) scale(0.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

.rok-select-menu {
  position: fixed;
  z-index: 120;
  background-color: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 14px;
  box-shadow: 0 14px 40px var(--shadow-ambient);
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  animation: rok-pop-in 120ms cubic-bezier(0.22, 1, 0.36, 1);
}

.rok-select-search {
  width: 100%;
  height: 30px;
  padding: 0 10px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background-color: var(--bg-surface-2);
  color: var(--text-primary);
  font-size: 12.5px;
  outline: none;
}

.rok-select-search:focus {
  border-color: var(--accent);
  background-color: var(--bg-card);
}

.rok-select-list {
  max-height: 260px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.rok-select-option {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 10px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--text-primary);
  font-size: 12.5px;
  line-height: 1.35;
  text-align: left;
  cursor: pointer;
  transition: background-color 100ms ease;
}

.rok-select-option:hover,
.rok-select-option.is-active {
  background-color: var(--bg-surface-2);
}

.rok-select-option.is-selected {
  font-weight: 600;
}

.rok-select-option-label {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rok-select-check {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  color: var(--accent);
}

.rok-select-empty {
  padding: 10px;
  text-align: center;
  font-size: 12px;
  color: var(--text-muted);
}

/* Custom Checkbox */
.rok-check {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  color: var(--text-primary);
  cursor: pointer;
  user-select: none;
  line-height: 1.3;
}

.rok-check input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
  margin: 0;
  pointer-events: none;
}

.rok-check-box {
  width: 16px;
  height: 16px;
  border-radius: 5px;
  border: 1.5px solid var(--border);
  background-color: var(--bg-card);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: var(--accent-text);
  transition: background-color 120ms ease, border-color 120ms ease;
}

.rok-check:hover .rok-check-box {
  border-color: var(--text-muted);
}

.rok-check input:checked + .rok-check-box {
  background-color: var(--accent);
  border-color: var(--accent);
}

.rok-check input:focus-visible + .rok-check-box {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.rok-check-box svg {
  width: 11px;
  height: 11px;
  opacity: 0;
  transform: scale(0.8);
  transition: opacity 100ms ease, transform 120ms ease;
}

.rok-check input:checked + .rok-check-box svg {
  opacity: 1;
  transform: scale(1);
}

/* Custom File Picker */
.rok-file-picker {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
  flex-wrap: nowrap;
}

.rok-file-native {
  position: absolute !important;
  opacity: 0 !important;
  width: 1px !important;
  height: 1px !important;
  pointer-events: none !important;
}

.rok-file-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background-color: var(--bg-card);
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease;
}

.rok-file-btn:hover {
  background-color: var(--bg-surface-2);
}

.rok-file-name {
  font-size: 12px;
  color: var(--text-secondary);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* OAuth Wizard Cards */
.oauth-step-card {
  padding: 12px 14px;
  border-radius: 14px;
  background-color: var(--bg-surface-2);
  border: 1px solid var(--border-subtle);
  margin-bottom: 10px;
}

.oauth-code-box {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 22px;
  font-weight: 800;
  letter-spacing: 0.14em;
  padding: 10px 16px;
  border-radius: 12px;
  background-color: var(--bg-card);
  border: 1px dashed var(--border);
  user-select: all;
}

.oauth-hint-bar {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 9px 11px;
  border-radius: 10px;
  font-size: 12px;
  line-height: 1.45;
  margin-bottom: 10px;
  border: 1px solid var(--border-subtle);
  background-color: var(--bg-surface-2);
  color: var(--text-secondary);
}

.oauth-hint-bar.ok {
  background-color: var(--success-bg);
  border-color: rgba(22, 163, 74, 0.25);
  color: var(--success);
}

.oauth-adv-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: transparent;
  border: 0;
  padding: 4px 0;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.oauth-adv-toggle:hover {
  color: var(--text-primary);
}

.user-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.user-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.user-avatar-dot {
  width: 30px;
  height: 30px;
  border-radius: 999px;
  background-color: var(--accent);
  color: var(--accent-text);
  font-size: 12px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.main-area {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.mobile-header {
  display: none;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px;
  border-bottom: 1px solid var(--border);
  background-color: var(--bg-glass);
  backdrop-filter: blur(12px);
  position: sticky;
  top: 0;
  z-index: 20;
}

.page-container {
  width: 100%;
  max-width: 1140px;
  margin: 0 auto;
  padding: 32px 44px 56px;
}

.page-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 24px;
  flex-wrap: wrap;
}

.page-title {
  margin: 0;
  font-size: 26px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.page-sub {
  margin: 4px 0 0;
  font-size: 13.5px;
  color: var(--text-secondary);
}

/* Cards & Grids */
.card {
  background-color: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  padding: 18px 20px;
}

.card-flush {
  background-color: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  overflow: hidden;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 22px 0 10px;
}

.section-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-secondary);
}

.list-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--border-subtle);
}

.list-row:last-child {
  border-bottom: 0;
}

.grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.grid-5 { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }

/* Buttons & Badges */
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 15px;
  border-radius: 10px;
  border: 1px solid transparent;
  background-color: var(--accent);
  color: var(--accent-text);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: opacity 120ms ease, transform 100ms ease, background-color 120ms ease;
}

.btn:hover { opacity: 0.9; }
.btn:active { transform: scale(0.98); }
.btn:disabled { opacity: 0.45; cursor: not-allowed; }

.btn-secondary {
  background-color: var(--bg-card);
  color: var(--text-primary);
  border-color: var(--border);
}

.btn-secondary:hover {
  background-color: var(--bg-surface-2);
  opacity: 1;
}

.btn-ghost {
  background: transparent;
  color: var(--text-secondary);
  padding: 6px 10px;
}

.btn-ghost:hover {
  background-color: var(--border-subtle);
  color: var(--text-primary);
  opacity: 1;
}

.btn-danger {
  background-color: var(--danger-bg);
  color: var(--danger);
  border-color: transparent;
}

.btn-sm {
  height: 30px;
  padding: 0 12px;
  font-size: 12px;
  border-radius: 8px;
}

.btn-xs {
  height: 26px;
  padding: 0 10px;
  font-size: 11.5px;
  border-radius: 999px;
  font-weight: 500;
  gap: 4px;
}

.btn-pill {
  border-radius: var(--radius-pill);
}

.badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
  background-color: var(--bg-surface-2);
  color: var(--text-secondary);
}

.badge-success { background-color: var(--success-bg); color: var(--success); }
.badge-warning { background-color: var(--warning-bg); color: var(--warning); }
.badge-danger { background-color: var(--danger-bg); color: var(--danger); }
.badge-info { background-color: var(--bg-surface-2); color: var(--text-primary); border: 1px solid var(--border); }

/* Hero Overview Banner */
.hero-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 10px 4px 22px;
}

.hero-headline {
  margin: 0;
  font-size: 40px;
  line-height: 1.14;
  font-weight: 800;
  letter-spacing: -0.03em;
}

.hero-sub {
  margin: 10px 0 18px;
  font-size: 14.5px;
  color: var(--text-secondary);
}

.bot-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  margin: 14px 0 18px;
}

.bot-chip {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  min-width: 64px;
}

.bot-chip-name {
  font-size: 12px;
  color: var(--text-secondary);
  max-width: 84px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kpi-card {
  background-color: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 13px 15px;
}

.kpi-label {
  font-size: 12px;
  color: var(--text-secondary);
  margin-bottom: 6px;
}

.kpi-value {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.kpi-sub {
  margin-top: 3px;
  font-size: 12px;
  color: var(--text-muted);
}

/* Charts & Bars */
.chart-wrap {
  width: 100%;
  overflow-x: auto;
}

.share-row {
  display: grid;
  grid-template-columns: 160px 1fr 120px;
  align-items: center;
  gap: 14px;
  padding: 6px 0;
  font-size: 13px;
}

.share-track {
  height: 8px;
  border-radius: 999px;
  background-color: var(--bg-surface-2);
  overflow: hidden;
}

.share-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 300ms ease;
}

/* Connectors & CUA */
.cua-featured {
  background: linear-gradient(135deg, rgba(6, 182, 212, 0.09), rgba(37, 99, 235, 0.06));
  border: 1px solid rgba(6, 182, 212, 0.35);
  border-radius: var(--radius-card);
  padding: 20px;
  margin-bottom: 18px;
}

.connector-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(265px, 1fr));
  gap: 10px;
}

.connector-card {
  background-color: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 13px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tool-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.tool-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11.5px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  background-color: var(--bg-surface-2);
  border: 1px solid var(--border-subtle);
  cursor: pointer;
}

.tool-chip.disabled {
  opacity: 0.45;
  text-decoration: line-through;
}

/* Pairing OTP & QR */
.otp-display {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 32px;
  font-weight: 800;
  letter-spacing: 0.24em;
  padding: 14px 22px;
  border-radius: 16px;
  background-color: var(--bg-surface-2);
  border: 1px dashed var(--border);
  display: inline-flex;
  align-items: center;
  gap: 12px;
}

.qr-box {
  padding: 12px;
  background-color: #FFFFFF;
  border-radius: 14px;
  border: 1px solid var(--border);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

/* Tables */
.table-wrap {
  width: 100%;
  overflow-x: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
}

th, td {
  text-align: left;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border-subtle);
  font-size: 13px;
}

th {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
  background-color: var(--bg-header);
}

tr:last-child td {
  border-bottom: 0;
}

/* Modal / Drawer */
.modal-backdrop {
  position: fixed;
  inset: 0;
  background-color: rgba(0, 0, 0, 0.48);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  z-index: 60;
}

.modal-card {
  width: 100%;
  max-width: 540px;
  max-height: 88vh;
  overflow-y: auto;
  background-color: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 20px;
  padding: 22px;
  box-shadow: 0 24px 64px var(--shadow-ambient);
}

/* Toast */
.toast-host {
  position: fixed;
  bottom: 20px;
  right: 20px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 80;
}

.toast {
  padding: 10px 16px;
  border-radius: 12px;
  background-color: var(--accent);
  color: var(--accent-text);
  font-size: 13px;
  font-weight: 500;
  box-shadow: 0 10px 28px var(--shadow-ambient);
}

.toast.danger { background-color: var(--danger); color: #FFFFFF; }
.toast.success { background-color: var(--success); color: #FFFFFF; }

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.spacer { flex: 1; }

.icon-tile {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background-color: var(--bg-surface-2);
  border: 1px solid var(--border-subtle);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-size: 14px;
  font-weight: 700;
}

/* Models & Routing Studio */
.model-hero {
  background-color: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 20px;
  padding: 18px 20px;
  margin-bottom: 16px;
}

.model-brand-tile {
  width: 40px;
  height: 40px;
  border-radius: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: #FFFFFF;
  font-weight: 700;
  font-size: 14px;
  letter-spacing: -0.02em;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
}

.model-brand-tile.sm {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  font-size: 12px;
}

.subtab-bar {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border-radius: 999px;
  background-color: var(--bg-surface-2);
  border: 1px solid var(--border-subtle);
  margin-bottom: 16px;
  flex-wrap: wrap;
}

.subtab-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 14px;
  border-radius: 999px;
  border: 0;
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}

.subtab-btn.active {
  background-color: var(--bg-card);
  color: var(--text-primary);
  box-shadow: 0 1px 4px var(--shadow-ambient);
}

.subtab-count {
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 999px;
  background-color: var(--bg-surface-2);
  color: var(--text-muted);
  font-weight: 600;
}

.subtab-btn.active .subtab-count {
  background-color: var(--bg-surface-2);
  color: var(--text-primary);
}

.effort-pills {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background-color: var(--bg-surface-2);
  border: 1px solid var(--border-subtle);
}

.effort-pill {
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  border: 0;
  background: transparent;
  color: var(--text-secondary);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 130ms ease, color 130ms ease;
}

.effort-pill.active {
  background-color: var(--accent);
  color: var(--accent-text);
}

.provider-group-card {
  background-color: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 18px;
  overflow: hidden;
  margin-bottom: 14px;
}

.provider-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  background-color: var(--bg-header);
  border-bottom: 1px solid var(--border-subtle);
  flex-wrap: wrap;
}

.model-profile-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 16px;
  border-bottom: 1px solid var(--border-subtle);
  transition: background-color 120ms ease;
  flex-wrap: wrap;
}

.model-profile-row:last-child {
  border-bottom: 0;
}

.model-profile-row:hover {
  background-color: var(--bg-surface-2);
}

.model-profile-row.is-default {
  background-color: var(--bg-surface-2);
}

.model-radio {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  border: 2px solid var(--border);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  cursor: pointer;
  background: var(--bg-card);
}

.model-radio.checked {
  border-color: var(--accent);
  background-color: var(--accent);
}

.model-radio.checked::after {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background-color: var(--accent-text);
}

.scenario-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.scenario-card {
  padding: 12px 14px;
  border-radius: 14px;
  background-color: var(--bg-surface-2);
  border: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

@media (max-width: 900px) {
  .scenario-grid {
    grid-template-columns: 1fr;
  }
  .sidebar {
    position: fixed;
    left: -260px;
    transition: left 200ms ease;
  }
  .sidebar.open {
    left: 0;
  }
  .mobile-header {
    display: flex;
  }
  .page-container {
    padding: 20px 16px 44px;
  }
  .hero-banner {
    flex-direction: column-reverse;
    align-items: flex-start;
  }
  .hero-headline {
    font-size: 30px;
  }
  .grid-2, .grid-3, .grid-5 {
    grid-template-columns: 1fr;
  }
  .share-row {
    grid-template-columns: 120px 1fr 90px;
  }
}
`;
