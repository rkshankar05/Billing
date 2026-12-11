import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiFetch, setAccessToken, USE_MOCKS } from '@/lib/api/client';
import type {
  AuthUser,
  OtpPurpose,
  OtpRequestResult,
  ShopCategory,
  ShopSettings,
  ShopSummary,
} from '@/lib/types/domain';

export interface SignupInput {
  ownerName: string;
  shopName: string;
  identifier: string;
  password: string;
  shopCategory: ShopCategory;
  otpCode?: string;
}

export interface CreateShopInput {
  shopName: string;
  shopCategory: string;
  copyFromCurrentShop: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isAdmin: boolean;
  canEditPrice: boolean;
  settings: ShopSettings | null;
  shops: ShopSummary[];
  refreshSettings: () => Promise<void>;
  refreshShops: () => Promise<void>;
  login: (identifier: string, password: string) => Promise<void>;
  loginWithOtp: (identifier: string, otpCode: string) => Promise<void>;
  requestOtp: (identifier: string, purpose: OtpPurpose) => Promise<OtpRequestResult>;
  resetPasswordWithOtp: (identifier: string, otpCode: string, newPassword: string) => Promise<void>;
  signup: (input: SignupInput) => Promise<void>;
  switchShop: (shopId: string) => Promise<void>;
  createShop: (input: CreateShopInput) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [shops, setShops] = useState<ShopSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const refreshSettings = useCallback(async () => {
    try {
      const s = await apiFetch<ShopSettings>('/api/settings');
      setSettings(s);
    } catch {
      // Ignore if unauthenticated
    }
  }, []);

  const refreshShops = useCallback(async () => {
    try {
      const list = await apiFetch<ShopSummary[]>('/api/shops');
      setShops(list);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{ accessToken: string; user: AuthUser }>('/api/auth/refresh', {
          method: 'POST',
          skipRefresh: true,
          maxRetries: 0,
        });
        if (!active) return;
        setAccessToken(res.accessToken);
        setUser(res.user);
        await Promise.all([refreshSettings(), refreshShops()]);
      } catch {
        if (!active) return;
        setAccessToken(null);
        setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshSettings, refreshShops]);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const res = await apiFetch<{ accessToken: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: { identifier, username: identifier, password },
        skipRefresh: true,
        maxRetries: USE_MOCKS ? 0 : 1,
      });
      setAccessToken(res.accessToken);
      setUser(res.user);
      queryClient.clear();
      await Promise.all([refreshSettings(), refreshShops()]);
    },
    [queryClient, refreshSettings, refreshShops]
  );

  const requestOtp = useCallback(async (identifier: string, purpose: OtpPurpose) => {
    return apiFetch<OtpRequestResult>('/api/auth/otp/request', {
      method: 'POST',
      body: { identifier, purpose },
      skipRefresh: true,
      maxRetries: 0,
    });
  }, []);

  const loginWithOtp = useCallback(
    async (identifier: string, otpCode: string) => {
      const res = await apiFetch<{ accessToken: string; user: AuthUser }>('/api/auth/otp/login', {
        method: 'POST',
        body: { identifier, otpCode },
        skipRefresh: true,
        maxRetries: 0,
      });
      setAccessToken(res.accessToken);
      setUser(res.user);
      queryClient.clear();
      await Promise.all([refreshSettings(), refreshShops()]);
    },
    [queryClient, refreshSettings, refreshShops]
  );

  const resetPasswordWithOtp = useCallback(
    async (identifier: string, otpCode: string, newPassword: string) => {
      await apiFetch<{ ok: boolean }>('/api/auth/password/reset', {
        method: 'POST',
        body: { identifier, otpCode, newPassword },
        skipRefresh: true,
        maxRetries: 0,
      });
    },
    []
  );

  const signup = useCallback(
    async (input: SignupInput) => {
      const res = await apiFetch<{ accessToken: string; user: AuthUser }>('/api/auth/signup', {
        method: 'POST',
        body: input,
        skipRefresh: true,
        maxRetries: 0,
      });
      setAccessToken(res.accessToken);
      setUser(res.user);
      queryClient.clear();
      await Promise.all([refreshSettings(), refreshShops()]);
    },
    [queryClient, refreshSettings, refreshShops]
  );

  const switchShop = useCallback(
    async (shopId: string) => {
      const res = await apiFetch<{ accessToken: string; user: AuthUser }>('/api/auth/switch-shop', {
        method: 'POST',
        body: { shopId },
        maxRetries: 0,
      });
      setAccessToken(res.accessToken);
      setUser(res.user);
      queryClient.clear();
      await Promise.all([refreshSettings(), refreshShops()]);
    },
    [queryClient, refreshSettings, refreshShops]
  );

  const createShop = useCallback(
    async (input: CreateShopInput) => {
      const res = await apiFetch<{ accessToken: string; user: AuthUser }>('/api/shops', {
        method: 'POST',
        body: input,
        maxRetries: 0,
      });
      setAccessToken(res.accessToken);
      setUser(res.user);
      queryClient.clear();
      await Promise.all([refreshSettings(), refreshShops()]);
    },
    [queryClient, refreshSettings, refreshShops]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', maxRetries: 0, skipRefresh: true });
    } catch {
      // ignore
    }
    setAccessToken(null);
    setUser(null);
    setSettings(null);
    setShops([]);
    queryClient.clear();
  }, [queryClient]);

  const isAdmin = user?.role === 'admin';
  const canEditPrice = Boolean(user && (user.role === 'admin' || user.canEditPrice));

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAdmin,
        canEditPrice,
        settings,
        shops,
        refreshSettings,
        refreshShops,
        login,
        loginWithOtp,
        requestOtp,
        resetPasswordWithOtp,
        signup,
        switchShop,
        createShop,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
