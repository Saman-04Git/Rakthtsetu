'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  createEmergencyAlertClientStore,
  type EmergencyAlertApi,
} from '@/lib/alerts/client-state';

const ALERT_REFRESH_INTERVAL_MS = 15_000;

export function useEmergencyAlerts(api: EmergencyAlertApi) {
  const [store] = useState(() => createEmergencyAlertClientStore(api));
  const state = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot
  );

  useEffect(() => {
    let requestPending = false;
    let refreshRequested = false;
    let cancelled = false;
    const refresh = async () => {
      if (cancelled) return;
      if (requestPending) {
        refreshRequested = true;
        return;
      }
      if (!navigator.onLine) {
        store.setOffline();
        return;
      }

      requestPending = true;
      try {
        await store.load();
      } finally {
        requestPending = false;
        if (!cancelled && refreshRequested) {
          refreshRequested = false;
          void refresh();
        }
      }
    };
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const refreshWhenOnline = () => void refresh();
    const showOfflineState = () => store.setOffline();

    void refresh();
    const interval = window.setInterval(refreshWhenVisible, ALERT_REFRESH_INTERVAL_MS);
    window.addEventListener('focus', refreshWhenVisible);
    window.addEventListener('online', refreshWhenOnline);
    window.addEventListener('offline', showOfflineState);
    document.addEventListener('visibilitychange', refreshWhenVisible);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshWhenVisible);
      window.removeEventListener('online', refreshWhenOnline);
      window.removeEventListener('offline', showOfflineState);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [store]);

  return {
    ...state,
    refresh: store.load,
    refreshHistory: store.loadHistory,
    acknowledge: store.acknowledge,
    retryAcknowledgement: store.retryAcknowledgement,
  };
}
