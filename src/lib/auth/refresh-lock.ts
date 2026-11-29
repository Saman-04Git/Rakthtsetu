interface RefreshLockLease {
  name: string;
  ownerId: string;
  expiresAt: number;
}

export interface RefreshLockStore {
  tryAcquire(ownerId: string, expiresAt: number): Promise<boolean>;
  renew(ownerId: string, expiresAt: number): Promise<boolean>;
  release(ownerId: string): Promise<void>;
  close(): void;
}

const DATABASE_NAME = 'rakhtsetu-auth-coordination';
const STORE_NAME = 'locks';
const LOCK_NAME = 'refresh-session';
const LEASE_DURATION_MS = 5 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = 30 * 1000;
const WAIT_TIMEOUT_MS = 30 * 1000;
const POLL_INTERVAL_MS = 100;

function openRefreshLockStore(): Promise<RefreshLockStore> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable'));
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    let settled = false;

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'name' });
      }
    };

    request.onsuccess = () => {
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      resolve(createRefreshLockStore(request.result));
    };

    request.onerror = () => {
      if (settled) return;
      settled = true;
      reject(request.error || new Error('Unable to open IndexedDB lock store'));
    };

    request.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new Error('IndexedDB lock store upgrade is blocked'));
    };
  });
}

function createRefreshLockStore(database: IDBDatabase): RefreshLockStore {
  const updateLease = (
    ownerId: string,
    expiresAt: number,
    mode: 'acquire' | 'renew'
  ): Promise<boolean> =>
    new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(LOCK_NAME);
      let updated = false;

      request.onsuccess = () => {
        const lease = request.result as RefreshLockLease | undefined;
        const canAcquire = !lease || lease.expiresAt <= Date.now();
        const ownsLease = lease?.ownerId === ownerId;

        if ((mode === 'acquire' && (canAcquire || ownsLease)) ||
            (mode === 'renew' && ownsLease)) {
          store.put({ name: LOCK_NAME, ownerId, expiresAt } satisfies RefreshLockLease);
          updated = true;
        }
      };

      transaction.oncomplete = () => resolve(updated);
      transaction.onerror = () => {
        reject(transaction.error || new Error('IndexedDB lock transaction failed'));
      };
      transaction.onabort = () => {
        reject(transaction.error || new Error('IndexedDB lock transaction aborted'));
      };
    });

  const release = (ownerId: string): Promise<void> =>
    new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(LOCK_NAME);

      request.onsuccess = () => {
        const lease = request.result as RefreshLockLease | undefined;
        if (lease?.ownerId === ownerId) store.delete(LOCK_NAME);
      };

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => {
        reject(transaction.error || new Error('Unable to release IndexedDB lock'));
      };
      transaction.onabort = () => {
        reject(transaction.error || new Error('IndexedDB lock release aborted'));
      };
    });

  return {
    tryAcquire: (ownerId, expiresAt) => updateLease(ownerId, expiresAt, 'acquire'),
    renew: (ownerId, expiresAt) => updateLease(ownerId, expiresAt, 'renew'),
    release,
    close: () => database.close(),
  };
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function withIndexedDbRefreshLock<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  storeFactory: () => Promise<RefreshLockStore> = openRefreshLockStore
): Promise<T> {
  const store = await storeFactory();
  const ownerId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const deadline = Date.now() + WAIT_TIMEOUT_MS;

  try {
    while (Date.now() < deadline) {
      const acquired = await store.tryAcquire(
        ownerId,
        Date.now() + LEASE_DURATION_MS
      );
      if (acquired) {
        const controller = new AbortController();
        const heartbeat = setInterval(() => {
          void store
            .renew(ownerId, Date.now() + LEASE_DURATION_MS)
            .then((renewed) => {
              if (!renewed) controller.abort();
            })
            .catch(() => controller.abort());
        }, HEARTBEAT_INTERVAL_MS);

        try {
          return await operation(controller.signal);
        } finally {
          clearInterval(heartbeat);
          await store.release(ownerId);
        }
      }

      await delay(POLL_INTERVAL_MS);
    }

    throw new Error('Timed out waiting for the refresh lock');
  } finally {
    store.close();
  }
}
