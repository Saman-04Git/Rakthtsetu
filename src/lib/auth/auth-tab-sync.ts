export const AUTH_CHANNEL_NAME = 'rakhtsetu-auth-events';
const STORAGE_EVENT_KEY = 'rakhtsetu-auth-event';

let authChannel: BroadcastChannel | null = null;
let channelSubscribers = 0;

function getAuthChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') {
    return null;
  }

  try {
    if (!authChannel) authChannel = new BroadcastChannel(AUTH_CHANNEL_NAME);
    return authChannel;
  } catch {
    return null;
  }
}

function isLogoutMessage(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'logout'
  );
}

export function notifyLogoutAcrossTabs(): void {
  getAuthChannel()?.postMessage({ type: 'logout' });
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(
      STORAGE_EVENT_KEY,
      `${Date.now()}-${Math.random().toString(36).slice(2)}`
    );
  } catch {
    // Cross-tab notification is best-effort if browser storage is disabled.
  }
}

export function subscribeToLogoutAcrossTabs(
  onLogout: () => void
): () => void {
  const channel = getAuthChannel();
  const targetWindow = typeof window === 'undefined' ? null : window;
  const handleMessage = (event: MessageEvent<unknown>) => {
    if (isLogoutMessage(event.data)) onLogout();
  };
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_EVENT_KEY && event.newValue) onLogout();
  };

  channel?.addEventListener('message', handleMessage);
  if (channel) channelSubscribers += 1;
  targetWindow?.addEventListener('storage', handleStorage);

  return () => {
    channel?.removeEventListener('message', handleMessage);
    targetWindow?.removeEventListener('storage', handleStorage);
    if (channel) {
      channelSubscribers -= 1;
      if (channelSubscribers === 0) {
        channel.close();
        if (authChannel === channel) authChannel = null;
      }
    }
  };
}
