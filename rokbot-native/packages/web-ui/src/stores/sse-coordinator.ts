import { playNotificationSound } from '@/lib/sounds';
import { api } from '@/transport';
import type { Unsub } from '@/transport/desktop-bridge';
import { useChatStore } from './chat-store';
import { useOutboxStore } from './outbox-store';
import { useRosterStore } from './roster-store';
import { useSessionStore } from './session-store';
import { useUiStore } from './ui-store';

let activeUnsub: Unsub | null = null;

export function startRealtimeSync(): Unsub {
  if (activeUnsub) {
    activeUnsub();
    activeUnsub = null;
  }

  let wasClosed = false;

  const unsub = api.transport.subscribeEvents({
    onConnection: (status) => {
      if (status.stream !== 'events') return;
      useSessionStore.getState().setConnectionState(status.state);
      if (status.state === 'open' && wasClosed) {
        wasClosed = false;
        void useRosterStore.getState().loadAgents();
        const selected = useRosterStore.getState().selectedAgentId;
        if (selected) {
          void useChatStore.getState().refreshTail(selected);
        }
        void useOutboxStore.getState().retryAllOnReconnect();
      } else if (status.state === 'closed' || status.state === 'connecting') {
        wasClosed = true;
      }
    },

    onAuthError: () => {
      useUiStore.getState().pushToast('认证已过期，请重新登录 / Session expired', 'warning');
      void useSessionStore.getState().logout(false);
    },

    onNotification: (notif) => {
      const session = useSessionStore.getState();
      session.pushNotification(notif);
      if (session.hostSettings.notifications?.isEnabled !== false) {
        void playNotificationSound(session.soundId);
      }
    },

    onEvent: (env) => {
      switch (env.channel) {
        case 'agents': {
          useRosterStore.getState().replaceAgents(env.payload.agents);
          break;
        }
        case 'agent-upserted': {
          useRosterStore.getState().upsertAgent(env.payload.agent);
          break;
        }
        case 'agent-deleted': {
          useRosterStore.getState().removeAgent(env.payload.id);
          break;
        }
        case 'transcript': {
          const p = env.payload;
          if (p.type === 'appended' || p.type === 'updated') {
            useChatStore.getState().queueStreamingEntry(p.agentId, p.type, p.entry);
          } else if (p.type === 'snapshot') {
            useChatStore.getState().applyTranscriptSnapshot(p.activeAgentId, p.entries);
          } else if (p.type === 'removed') {
            useChatStore.getState().applyTranscriptRemoved(p.agentId, p.entryIds);
          }
          break;
        }
        case 'reasoning': {
          useChatStore
            .getState()
            .queueReasoningDelta(env.payload.agentId, env.payload.entryId, env.payload.delta);
          break;
        }
        case 'host-settings': {
          if ('fields' in env.payload) {
            void api.getHostSettings().then((s) => {
              useSessionStore.getState().setHostSettingsLocal(s);
            });
          } else {
            useSessionStore.getState().setHostSettingsLocal(env.payload);
          }
          break;
        }
        case 'box-disk-pressure': {
          useSessionStore.getState().setBoxDiskPressure(env.payload);
          break;
        }
        case 'tray': {
          void api.getTrays().then((trays) => {
            useSessionStore.setState({ trays: Array.isArray(trays) ? trays : [] });
          });
          break;
        }
        default:
          break;
      }
    },
  });

  activeUnsub = unsub;
  return unsub;
}

export function stopRealtimeSync(): void {
  if (activeUnsub) {
    activeUnsub();
    activeUnsub = null;
  }
}
