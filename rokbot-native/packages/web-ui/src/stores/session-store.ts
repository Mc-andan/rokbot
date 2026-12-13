import { create } from 'zustand';
import type { HostSettings, NotificationItem } from '@rokbot/protocol';
import {
  applyAppearance,
  readStoredAppearance,
  readStoredLocale,
  resolveLanguage,
  saveLocale,
  type AppearanceMode,
  type LocaleMode,
} from '@/lib/theme';
import type { Lang } from '@/lib/i18n';
import { computeHostId, HostLocalCache } from '@/storage/local-cache';
import {
  api,
  type PairParams,
  type TransportAccount,
} from '@/transport';
import type { HostConnectionState, SoundName } from '@/transport/desktop-bridge';
import { navigateUrlForRoute, useUiStore } from './ui-store';

export interface DiskPressureState {
  level?: string;
  freeBytes?: number;
  totalBytes?: number;
}

export interface TrayAlert {
  id: string;
  title?: string;
  message?: string;
  level?: string;
}

interface SessionState {
  initialized: boolean;
  authenticated: boolean;
  /** True once this runtime has actually held a live authenticated session (login or stream open). */
  hadSession: boolean;
  accounts: TransportAccount[];
  activeAccount: TransportAccount | null;
  hostId: string | null;
  cache: HostLocalCache | null;

  appearance: AppearanceMode;
  localeMode: LocaleMode;
  lang: Lang;
  soundId: SoundName;
  hapticsEnabled: boolean;

  routeType: 'direct' | 'relay' | null;
  needsModel: boolean;
  canConfigureModel: boolean;
  hostVersion: string | null;
  connectionState: HostConnectionState['state'];
  boxDiskPressure: DiskPressureState | null;
  trays: TrayAlert[];

  hostSettings: HostSettings;
  profile: { displayName?: string; avatarDataUrl?: string | null };
  notifications: NotificationItem[];
  unreadNotificationCount: number;
  unreadNotificationIds: string[];

  markSessionActive: () => void;
  markNotificationRead: (id: string) => void;
  clearNotifications: () => Promise<void>;
  setNotificationsEnabled: (enabled: boolean) => Promise<void>;
  initSession: () => Promise<TransportAccount | null>;
  pair: (params: PairParams) => Promise<TransportAccount>;
  login: (params: PairParams) => Promise<TransportAccount>;
  switchAccount: (id: string) => Promise<void>;
  removeAccount: (id: string) => Promise<void>;
  logout: (revokeOnHost?: boolean) => Promise<void>;
  refreshHostContext: () => Promise<void>;
  updateHostSettings: (patch: Partial<HostSettings>) => Promise<void>;
  setAppearance: (mode: AppearanceMode) => void;
  setLocaleMode: (mode: LocaleMode) => void;
  setSoundId: (id: SoundName) => void;
  setHapticsEnabled: (enabled: boolean) => void;
  setConnectionState: (state: HostConnectionState['state']) => void;
  setBoxDiskPressure: (p: DiskPressureState | null) => void;
  setHostSettingsLocal: (s: HostSettings) => void;
  pushNotification: (n: NotificationItem) => void;
  clearUnreadNotifications: () => void;
  dismissTray: (id: string) => Promise<void>;
}

const DEFAULT_SETTINGS: HostSettings = {
  pinnedAgentIds: [],
  sidebarSections: [],
  notifications: { isEnabled: false },
  localToolPermission: 'ask',
};

export const useSessionStore = create<SessionState>((set, get) => {
  const initialAppearance = readStoredAppearance();
  applyAppearance(initialAppearance);
  const initialLocale = readStoredLocale();

  return {
    initialized: false,
    authenticated: false,
    hadSession: false,
    accounts: [],
    activeAccount: null,
    hostId: null,
    cache: null,

    appearance: initialAppearance,
    localeMode: initialLocale,
    lang: resolveLanguage(initialLocale),
    soundId: 'ping-1-open-blip',
    hapticsEnabled: true,

    routeType: null,
    needsModel: false,
    canConfigureModel: false,
    hostVersion: null,
    connectionState: 'closed',
    boxDiskPressure: null,
    trays: [],

    hostSettings: DEFAULT_SETTINGS,
    profile: {},
    notifications: [],
    unreadNotificationCount: 0,
    unreadNotificationIds: [],

    markSessionActive: () => set({ hadSession: true }),

    initSession: async () => {
      const active = await api.transport.init();
      const accounts = await api.transport.listAccounts();
      if (!active) {
        set({
          initialized: true,
          authenticated: false,
          accounts,
          activeAccount: null,
          hostId: null,
          cache: null,
        });
        useUiStore.getState().setRoute('login');
        return null;
      }

      const hostId = computeHostId(active.gatewayUrl, active.deviceId);
      const cache = new HostLocalCache(hostId);
      const rightOpen = cache.readRightPanelOpen();
      useUiStore.getState().setRightPanelOpen(rightOpen);

      const snap = cache.readHomeSnapshot();
      set({
        initialized: true,
        authenticated: true,
        accounts,
        activeAccount: active,
        hostId,
        cache,
        soundId: cache.readSoundPref(),
        hapticsEnabled: cache.readHapticsEnabled(),
        hostSettings: snap ? { ...DEFAULT_SETTINGS, ...snap.snapshot.hostSettings } : DEFAULT_SETTINGS,
        profile: snap?.snapshot.profile ?? {},
        routeType: api.transport.routeType,
      });

      useUiStore.getState().setRoute('workspace');
      return active;
    },

    pair: async (params) => {
      const account = await api.transport.pair(params);
      const accounts = await api.transport.listAccounts();
      const hostId = computeHostId(account.gatewayUrl, account.deviceId);
      const cache = new HostLocalCache(hostId);
      set({
        initialized: true,
        authenticated: true,
        hadSession: true,
        accounts,
        activeAccount: account,
        hostId,
        cache,
        soundId: cache.readSoundPref(),
        hapticsEnabled: cache.readHapticsEnabled(),
        routeType: api.transport.routeType,
      });
      useUiStore.getState().setRoute('workspace');
      navigateUrlForRoute('workspace');
      return account;
    },

    login: async (params) => get().pair(params),

    switchAccount: async (id) => {
      const account = await api.transport.switchAccount(id);
      const accounts = await api.transport.listAccounts();
      const hostId = computeHostId(account.gatewayUrl, account.deviceId);
      const cache = new HostLocalCache(hostId);
      const snap = cache.readHomeSnapshot();
      set({
        authenticated: true,
        hadSession: true,
        accounts,
        activeAccount: account,
        hostId,
        cache,
        soundId: cache.readSoundPref(),
        hapticsEnabled: cache.readHapticsEnabled(),
        hostSettings: snap ? { ...DEFAULT_SETTINGS, ...snap.snapshot.hostSettings } : DEFAULT_SETTINGS,
        profile: snap?.snapshot.profile ?? {},
      });
      useUiStore.getState().setRoute('workspace');
      navigateUrlForRoute('workspace');
    },

    removeAccount: async (id) => {
      const wasActive = get().activeAccount?.id === id;
      await api.transport.removeAccount(id);
      const accounts = await api.transport.listAccounts();
      const next = await api.transport.getActiveAccount();
      if (!next) {
        set({
          authenticated: false,
          hadSession: false,
          accounts,
          activeAccount: null,
          hostId: null,
          cache: null,
        });
        useUiStore.getState().setRoute('login');
        navigateUrlForRoute('login');
      } else if (wasActive) {
        await get().switchAccount(next.id);
      } else {
        set({ accounts });
      }
    },

    logout: async (revokeOnHost = false) => {
      const current = get().activeAccount;
      if (revokeOnHost) {
        try {
          await api.revokeDevice();
        } catch {
          // ignore
        }
      } else if (api.transport.mode === 'browser') {
        try {
          await api.webLogout();
        } catch {
          // ignore
        }
      }
      if (current) {
        await get().removeAccount(current.id);
      } else {
        set({ authenticated: false, hadSession: false, activeAccount: null, hostId: null, cache: null });
        useUiStore.getState().setRoute('login');
        navigateUrlForRoute('login');
      }
    },

    refreshHostContext: async () => {
      if (!get().authenticated) return;
      const [statusRes, settingsRes, profileRes, notifRes, traysRes] = await Promise.allSettled([
        api.localStatus(),
        api.getHostSettings(),
        api.getProfile(),
        api.getNotifications(),
        api.getTrays(),
      ]);

      set((s) => ({
        routeType: api.transport.routeType ?? s.routeType,
        needsModel: statusRes.status === 'fulfilled' ? Boolean(statusRes.value.needsModel) : s.needsModel,
        canConfigureModel:
          statusRes.status === 'fulfilled' ? Boolean(statusRes.value.canConfigureModel) : s.canConfigureModel,
        hostVersion: statusRes.status === 'fulfilled' ? statusRes.value.hostVersion ?? s.hostVersion : s.hostVersion,
        hostSettings: settingsRes.status === 'fulfilled' ? settingsRes.value : s.hostSettings,
        profile: profileRes.status === 'fulfilled' ? profileRes.value : s.profile,
        notifications: notifRes.status === 'fulfilled' ? notifRes.value : s.notifications,
        trays: traysRes.status === 'fulfilled' && Array.isArray(traysRes.value) ? traysRes.value : s.trays,
      }));
    },

    updateHostSettings: async (patch) => {
      const updated = await api.setHostSettings(patch);
      set({ hostSettings: updated });
    },

    setAppearance: (appearance) => {
      applyAppearance(appearance);
      set({ appearance });
    },

    setLocaleMode: (localeMode) => {
      saveLocale(localeMode);
      set({ localeMode, lang: resolveLanguage(localeMode) });
    },

    setSoundId: (soundId) => {
      get().cache?.writeSoundPref(soundId);
      set({ soundId });
    },

    setHapticsEnabled: (hapticsEnabled) => {
      get().cache?.writeHapticsEnabled(hapticsEnabled);
      set({ hapticsEnabled });
    },

    setConnectionState: (connectionState) => set({ connectionState }),
    setBoxDiskPressure: (boxDiskPressure) => set({ boxDiskPressure }),
    setHostSettingsLocal: (hostSettings) => set({ hostSettings }),
    pushNotification: (n) =>
      set((s) => {
        const ids = [n.id, ...s.unreadNotificationIds.filter((x) => x !== n.id)];
        return {
          notifications: [n, ...s.notifications.filter((x) => x.id !== n.id)].slice(0, 100),
          unreadNotificationIds: ids,
          unreadNotificationCount: Math.max(ids.length, s.unreadNotificationCount + 1),
        };
      }),
    clearUnreadNotifications: () => set({ unreadNotificationCount: 0, unreadNotificationIds: [] }),
    markNotificationRead: (id) =>
      set((s) => {
        const ids = s.unreadNotificationIds.filter((x) => x !== id);
        const removed = ids.length !== s.unreadNotificationIds.length;
        return {
          unreadNotificationIds: ids,
          unreadNotificationCount: removed
            ? Math.max(0, s.unreadNotificationCount - 1)
            : s.unreadNotificationCount,
        };
      }),
    clearNotifications: async () => {
      const prev = { notifications: get().notifications, ids: get().unreadNotificationIds, count: get().unreadNotificationCount };
      set({ notifications: [], unreadNotificationCount: 0, unreadNotificationIds: [] });
      try {
        await api.clearNotifications();
      } catch (err) {
        set({
          notifications: prev.notifications,
          unreadNotificationIds: prev.ids,
          unreadNotificationCount: prev.count,
        });
        throw err;
      }
    },
    setNotificationsEnabled: async (isEnabled) => {
      const before = get().hostSettings;
      set({ hostSettings: { ...before, notifications: { ...before.notifications, isEnabled } } });
      try {
        await get().updateHostSettings({ notifications: { isEnabled } });
      } catch (err) {
        set({ hostSettings: before });
        throw err;
      }
    },
    dismissTray: async (id) => {
      set((s) => ({ trays: s.trays.filter((t) => t.id !== id) }));
      try {
        await api.dismissTray(id);
      } catch {
        // ignore
      }
    },
  };
});
