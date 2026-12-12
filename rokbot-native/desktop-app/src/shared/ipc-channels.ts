/**
 * IPC channel constants shared between main and preload.
 * Keeping every channel name in one place prevents drift.
 */
export const IPC = {
  APP_INFO: 'rokbot:app:info',
  APP_CHECK_UPDATES: 'rokbot:app:check-updates',
  APP_INSTALL_UPDATE: 'rokbot:app:install-update',
  APP_OPEN_EXTERNAL: 'rokbot:app:open-external',

  ACCOUNTS_LIST: 'rokbot:accounts:list',
  ACCOUNTS_ACTIVE: 'rokbot:accounts:active',
  ACCOUNTS_ACTIVE_ID_SYNC: 'rokbot:accounts:active-id-sync',
  ACCOUNTS_PAIR: 'rokbot:accounts:pair',
  ACCOUNTS_SWITCH: 'rokbot:accounts:switch',
  ACCOUNTS_REMOVE: 'rokbot:accounts:remove',
  ACCOUNTS_CHANGED: 'rokbot:accounts:changed',

  HOST_REQUEST: 'rokbot:host:request',
  HOST_RPC: 'rokbot:host:rpc',
  HOST_STREAM_SUBSCRIBE: 'rokbot:host:stream-subscribe',
  HOST_STREAM_UNSUBSCRIBE: 'rokbot:host:stream-unsubscribe',
  HOST_STREAM_EVENT: 'rokbot:host:stream-event',
  HOST_CONNECTION_STATE: 'rokbot:host:connection-state',

  NOTIFY_SHOW: 'rokbot:notify:show',
  NOTIFY_PLAY_SOUND: 'rokbot:notify:play-sound',
  NOTIFY_SET_BADGE: 'rokbot:notify:set-badge',
  NOTIFY_SOUND_RENDERER_PLAY: 'rokbot:notify:renderer-play-sound',

  WINDOW_MINIMIZE: 'rokbot:window:minimize',
  WINDOW_TOGGLE_MAXIMIZE: 'rokbot:window:toggle-maximize',
  WINDOW_CLOSE: 'rokbot:window:close',
  WINDOW_SET_THEME_SOURCE: 'rokbot:window:set-theme-source',
  WINDOW_FOCUS_CHANGED: 'rokbot:window:focus-changed',

  NAV_DEEP_LINK: 'rokbot:nav:deep-link',
  NAV_CONSUME_DEEP_LINK: 'rokbot:nav:consume-deep-link',
  NAV_MENU_COMMAND: 'rokbot:nav:menu-command',

  FILES_SAVE: 'rokbot:files:save',
  EXEC_RUN: 'rokbot:exec:run',

  PLUGINS_LIST: 'rokbot:plugins:list',
  PLUGINS_CALL_TOOL: 'rokbot:plugins:call-tool',
  PLUGINS_RUN_ACTION: 'rokbot:plugins:run-action',

  CUA_STATUS: 'rokbot:cua:status',
  CUA_SET_ENABLED: 'rokbot:cua:set-enabled',
  CUA_DISPLAYS: 'rokbot:cua:displays',
  CUA_PERMISSIONS: 'rokbot:cua:permissions',
  CUA_OPEN_PERMISSION_SETTINGS: 'rokbot:cua:open-permission-settings',
  CUA_EXECUTE: 'rokbot:cua:execute',
  CUA_SCREENSHOT: 'rokbot:cua:screenshot',
  CUA_UI_TREE: 'rokbot:cua:ui-tree',
  CUA_ACTION_LOG: 'rokbot:cua:action-log',
  CUA_EMERGENCY_STOP: 'rokbot:cua:emergency-stop',
  CUA_RESET_EMERGENCY_STOP: 'rokbot:cua:reset-emergency-stop',
  CUA_STATUS_CHANGED: 'rokbot:cua:status-changed',

  CODEX_STATUS: 'rokbot:codex:status',
} as const;
