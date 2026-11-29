import { withIndexedDbRefreshLock } from '@/lib/auth/refresh-lock';

export type RefreshOutcome = 'refreshed' | 'unauthorized' | 'unavailable';

const REFRESH_LOCK_NAME = 'rakhtsetu-auth-refresh';

let refreshInFlight: Promise<RefreshOutcome> | null = null;

export interface RefreshLockManager {
  request(
    name: string,
    callback: () => Promise<RefreshOutcome>
  ): Promise<RefreshOutcome>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function getBrowserLockManager(): RefreshLockManager | undefined {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    const locks = navigator.locks;
    return {
      request: (name, callback) =>
        locks
          .request<Promise<RefreshOutcome>>(name, () => callback())
          .then((outcome) => outcome),
    };
  }
  return undefined;
}

async function requestRefresh(
  fetcher: typeof fetch,
  lockManager: RefreshLockManager | undefined
): Promise<RefreshOutcome> {
  const sendRequest = async (signal?: AbortSignal): Promise<RefreshOutcome> => {
    const response = await fetcher('/api/auth/refresh', {
      method: 'POST',
      cache: 'no-store',
      signal,
    });

    if (response.status === 401 || response.status === 403) {
      return 'unauthorized';
    }
    if (!response.ok) return 'unavailable';

    const payload: unknown = await response.json();
    return isRecord(payload) && payload.success === true
      ? 'refreshed'
      : 'unavailable';
  };

  try {
    if (lockManager) {
      return await lockManager.request(
        REFRESH_LOCK_NAME,
        () => sendRequest()
      );
    }
    return await withIndexedDbRefreshLock(sendRequest);
  } catch {
    return 'unavailable';
  }
}

export function requestSessionRefresh(
  fetcher: typeof fetch = fetch,
  lockManager: RefreshLockManager | undefined = getBrowserLockManager()
): Promise<RefreshOutcome> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = requestRefresh(fetcher, lockManager).finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}
