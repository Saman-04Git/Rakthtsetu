'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { IUser, UserRole } from '@/types';
import { requestLogout } from '@/lib/auth/logout-client';
import { requestSessionRefresh } from '@/lib/auth/refresh-client';
import {
  notifyLogoutAcrossTabs,
  subscribeToLogoutAcrossTabs,
} from '@/lib/auth/auth-tab-sync';

const SESSION_REFRESH_INTERVAL_MS = 10 * 60 * 1000;
const SESSION_REFRESH_RETRY_MS = 60 * 1000;
type UserRefreshResult = 'authenticated' | 'unauthenticated' | 'unavailable';

interface AuthContextType {
  user: IUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<{ success: boolean; message?: string }>;
  register: (data: {
    email: string;
    password: string;
    name: string;
    phone: string;
    role: UserRole;
    profile: Record<string, unknown>;
  }) => Promise<{ success: boolean; message?: string }>;
  logout: () => Promise<{ success: boolean; message?: string }>;
  refreshUser: (renewSession?: boolean) => Promise<UserRefreshResult>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<IUser | null>(null);
  const [loading, setLoading] = useState(true);

  /**
   * Canonical user refresh — always fetches from /api/auth/me which returns
   * the full IUser shape from the database (including profileId, verificationStatus, etc.)
   */
  const refreshUser = useCallback(async (renewSession = false) => {
    try {
      let response = await fetch('/api/auth/me', { cache: 'no-store' });
      let refreshed = false;

      if (response.status === 401) {
        const outcome = await requestSessionRefresh();
        if (outcome === 'unauthorized') {
          setUser(null);
          return 'unauthenticated';
        }
        if (outcome === 'unavailable') return 'unavailable';
        refreshed = true;
        response = await fetch('/api/auth/me', { cache: 'no-store' });
      }

      if (!response.ok) {
        if (response.status === 401 || response.status === 403 || response.status === 404) {
          setUser(null);
          return 'unauthenticated';
        }
        return 'unavailable';
      }

      const data = await response.json();
      if (!data.success) {
        setUser(null);
        return 'unauthenticated';
      }
      setUser(data.data.user);

      if (renewSession && !refreshed) {
        const outcome = await requestSessionRefresh();
        if (outcome === 'unauthorized') {
          setUser(null);
          return 'unauthenticated';
        }
        if (outcome === 'unavailable') return 'unavailable';

        const renewedResponse = await fetch('/api/auth/me', { cache: 'no-store' });
        if (!renewedResponse.ok) {
          if (
            renewedResponse.status === 401 ||
            renewedResponse.status === 403 ||
            renewedResponse.status === 404
          ) {
            setUser(null);
            return 'unauthenticated';
          }
          return 'unavailable';
        }

        const renewedData = await renewedResponse.json();
        if (!renewedData.success) {
          setUser(null);
          return 'unauthenticated';
        }
        setUser(renewedData.data.user);
      }

      return 'authenticated';
    } catch {
      return 'unavailable';
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retryScheduled = false;

    const bootstrap = async () => {
      const result = await refreshUser(true);
      if (cancelled) return;

      if (result === 'unavailable' && !retryScheduled) {
        retryScheduled = true;
        retryTimer = setTimeout(() => {
          void bootstrap();
        }, SESSION_REFRESH_RETRY_MS);
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [refreshUser]);

  const isAuthenticated = user !== null;

  useEffect(() => {
    if (!isAuthenticated) return;

    let cancelled = false;
    let retryUsed = false;
    let timer: ReturnType<typeof setTimeout>;

    const schedule = (delay: number) => {
      timer = setTimeout(() => {
        void renewSession();
      }, delay);
    };

    const renewSession = async () => {
      const outcome = await requestSessionRefresh();
      if (cancelled) return;

      if (outcome === 'unauthorized') {
        setUser(null);
      } else if (outcome === 'refreshed') {
        retryUsed = false;
        schedule(SESSION_REFRESH_INTERVAL_MS);
      } else if (!retryUsed) {
        retryUsed = true;
        schedule(SESSION_REFRESH_RETRY_MS);
      } else {
        retryUsed = false;
        schedule(SESSION_REFRESH_INTERVAL_MS);
      }
    };

    schedule(SESSION_REFRESH_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;

    let lastAttemptAt = 0;
    const refreshWhenVisible = () => {
      if (
        document.visibilityState !== 'visible' ||
        Date.now() - lastAttemptAt < SESSION_REFRESH_RETRY_MS
      ) return;

      lastAttemptAt = Date.now();
      void refreshUser();
    };
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => document.removeEventListener('visibilitychange', refreshWhenVisible);
  }, [isAuthenticated, refreshUser]);

  useEffect(
    () =>
      subscribeToLogoutAcrossTabs(() => {
        setUser(null);
      }),
    []
  );

  const login = async (email: string, password: string) => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();

      if (data.success) {
        // Refresh from /api/auth/me to get canonical full user object
        await refreshUser();
        return { success: true };
      }
      return { success: false, message: data.message };
    } catch {
      return { success: false, message: 'Network error. Please try again.' };
    }
  };

  const register = async (regData: {
    email: string;
    password: string;
    name: string;
    phone: string;
    role: UserRole;
    profile: Record<string, unknown>;
  }) => {
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(regData),
      });
      const data = await res.json();

      if (data.success) {
        // After successful registration the server sets auth cookies.
        // Fetch the canonical user from /api/auth/me to populate auth state correctly.
        await refreshUser();
        return { success: true };
      }
      const fieldErrors = data.errors
        ? Object.entries(data.errors as Record<string, string[]>)
            .flatMap(([field, messages]) =>
              (messages as string[]).map((message) => `${field}: ${message}`)
            )
            .join(' ')
        : '';
      return {
        success: false,
        message: fieldErrors || data.message || 'Registration failed. Please try again.',
      };
    } catch {
      return { success: false, message: 'Network error. Please try again.' };
    }
  };

  const logout = async () => {
    const result = await requestLogout();
    if (result.success) {
      setUser(null);
      notifyLogoutAcrossTabs();
    }
    return result;
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
