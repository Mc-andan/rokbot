import { contextBridge, ipcRenderer } from 'electron';

export type ToastActionType = 'click' | 'close' | 'pause' | 'resume';

contextBridge.exposeInMainWorld('rokbotToast', {
  action: (type: ToastActionType, id: string) => {
    ipcRenderer.send('rokbot:toast-action', { type, id });
  },
});
