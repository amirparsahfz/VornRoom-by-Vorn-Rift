import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { authFetch, setMemorySessionToken } from '../lib/authClient.ts';
import type { Locale, ThemeMode } from '../shared/i18n.ts';
import type {
  AnnouncementItem,
  OrganizationSummary,
  PlatformFeatureFlags,
  UserProfile,
} from '../shared/types.ts';

export interface PublicPlatformConfig {
  identity: {
    productName: string;
    descriptionFa: string;
    descriptionEn: string;
    supportEmail: string;
    supportPhone: string;
    defaultTheme: ThemeMode;
    defaultLocale: Locale;
  };
  registration: {
    allowRegistration: boolean;
    allowGuestMode: boolean;
    allowOptionalGoogleOAuth: boolean;
    minUsernameLength: number;
    minPasswordLength: number;
    requireStrongPassword: boolean;
  };
  featureFlags: PlatformFeatureFlags;
  paymentMode: 'zarinpal' | 'simulation' | 'unconfigured';
}

interface LoginPayload {
  username: string;
  password: string;
  rememberMe?: boolean;
  mfaCode?: string;
}

interface RegisterPayload {
  username: string;
  password: string;
  confirmPassword: string;
  displayName?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  avatarUrl?: string;
  rememberMe?: boolean;
}

interface AppContextValue {
  locale: Locale;
  setLocale: (loc: Locale) => void;
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  resolvedDark: boolean;
  /** Non-null whenever the user is authenticated (local, guest, or optional Google). Kept as compatibility alias alongside profile. */
  firebaseUser: UserProfile | null;
  authLoading: boolean;
  profile: UserProfile | null;
  isGuest: boolean;
  needsBootstrap: boolean;
  platformConfig: PublicPlatformConfig | null;
  activeAnnouncements: AnnouncementItem[];
  organizations: OrganizationSummary[];
  activeOrg: OrganizationSummary | null;
  setActiveOrgId: (id: string) => void;
  route: string;
  navigate: (to: string) => void;
  refreshMe: () => Promise<void>;
  refreshBootstrapStatus: () => Promise<void>;
  loginLocal: (payload: LoginPayload) => Promise<{ ok: boolean; mfaRequired?: boolean; error?: string }>;
  registerLocal: (payload: RegisterPayload) => Promise<{ ok: boolean; error?: string }>;
  enterGuestMode: (displayName?: string) => Promise<{ ok: boolean; error?: string }>;
  bootstrapSuperAdmin: (payload: {
    username: string;
    password: string;
    confirmPassword: string;
    displayName?: string;
    email?: string;
    setupSecret?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  signIn: () => Promise<boolean>;
  signOut: () => Promise<void>;
  signOutAll: () => Promise<void>;
  ensureAuth: () => void;
  authError: string | null;
  clearAuthError: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

/** Storage can throw (private mode, blocked cookies, sandboxed frames); the app must not. */
const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* preference simply won't persist */
    }
  },
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<Locale>(() => {
    const saved = store.get('fv_locale');
    return saved === 'en' ? 'en' : 'fa';
  });

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = store.get('fv_theme');
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    return 'system';
  });

  const [systemDark, setSystemDark] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : false,
  );

  const [route, setRoute] = useState<string>(() => window.location.pathname + window.location.search);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [activeOrgId, setActiveOrgIdState] = useState<string | null>(() => store.get('fv_org_id'));
  const [authError, setAuthError] = useState<string | null>(null);
  const localeRef = useRef<Locale>(locale);
  localeRef.current = locale;
  /** Picks the message in the language the visitor is actually reading. */
  const tr = (fa: string, en: string) => (localeRef.current === 'fa' ? fa : en);
  const [needsBootstrap, setNeedsBootstrap] = useState<boolean>(false);
  const [platformConfig, setPlatformConfig] = useState<PublicPlatformConfig | null>(null);
  const [activeAnnouncements, setActiveAnnouncements] = useState<AnnouncementItem[]>([]);

  const resolvedDark = theme === 'dark' || (theme === 'system' && systemDark);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', resolvedDark);
  }, [resolvedDark]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'fa' ? 'rtl' : 'ltr';
  }, [locale]);

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname + window.location.search);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to !== window.location.pathname + window.location.search) {
      window.history.pushState({}, '', to);
      setRoute(to);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const applyOrgSelection = useCallback((orgs: OrganizationSummary[]) => {
    setOrganizations(orgs);
    if (orgs.length > 0) {
      const saved = store.get('fv_org_id');
      const exists = orgs.some((o) => o.id === saved);
      if (!exists) {
        const firstId = orgs[0].id;
        store.set('fv_org_id', firstId);
        setActiveOrgIdState(firstId);
      }
    }
  }, []);

  const refreshBootstrapStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/auth/bootstrap-status', { credentials: 'include' });
      if (resp.ok) {
        const data = await resp.json();
        setNeedsBootstrap(Boolean(data.needsBootstrap));
        if (data.platformConfig) {
          setPlatformConfig(data.platformConfig);
        }
      }
    } catch {
      // ignore transient network check
    }
  }, []);

  const refreshAnnouncements = useCallback(async () => {
    try {
      const resp = await authFetch('/api/announcements/active');
      if (resp.ok) {
        const data = await resp.json();
        setActiveAnnouncements(data.announcements || []);
      }
    } catch {
      // ignore
    }
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const resp = await authFetch('/api/auth/me');
      if (!resp.ok) {
        setProfile(null);
        setOrganizations([]);
        void refreshAnnouncements();
        return;
      }
      const data = await resp.json();
      if (!data.authenticated || !data.user) {
        setProfile(null);
        setOrganizations([]);
        void refreshAnnouncements();
        return;
      }
      setProfile(data.user);
      applyOrgSelection(data.organizations || []);
      void refreshAnnouncements();
    } catch (err) {
      console.error('refreshMe error:', err);
    }
  }, [applyOrgSelection, refreshAnnouncements]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await Promise.all([refreshBootstrapStatus(), refreshMe()]);
      } finally {
        if (active) setAuthLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshBootstrapStatus, refreshMe]);

  const ensureAuth = useCallback(() => {
    // Native cookie + memory session requires no external SDK warmup
  }, []);

  const setLocale = (loc: Locale) => {
    store.set('fv_locale', loc);
    setLocaleState(loc);
    if (profile && !profile.isGuest) {
      void authFetch('/api/me/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ preferredLocale: loc }),
      });
    }
  };

  const setTheme = (t: ThemeMode) => {
    store.set('fv_theme', t);
    setThemeState(t);
    if (profile && !profile.isGuest) {
      void authFetch('/api/me/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ preferredTheme: t }),
      });
    }
  };

  const setActiveOrgId = (id: string) => {
    store.set('fv_org_id', id);
    setActiveOrgIdState(id);
  };

  const loginLocal = async (
    payload: LoginPayload,
  ): Promise<{ ok: boolean; mfaRequired?: boolean; error?: string }> => {
    setAuthError(null);
    try {
      const resp = await authFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (data.mfaRequired && !data.user) {
        return { ok: false, mfaRequired: true, error: data.error };
      }
      if (!resp.ok) {
        setAuthError(data.error || tr('ورود نشد. نام کاربری و رمزت رو یه بار دیگه چک کن.', 'Sign-in failed. Check your username and password.'));
        return { ok: false, error: data.error || tr('ورود نشد. نام کاربری و رمزت رو یه بار دیگه چک کن.', 'Sign-in failed. Check your username and password.') };
      }
      if (data.sessionToken) setMemorySessionToken(data.sessionToken);
      setProfile(data.user);
      applyOrgSelection(data.organizations || []);
      void refreshAnnouncements();
      return { ok: true };
    } catch {
      const msg = tr('به سرور وصل نشدم. اینترنتت رو چک کن و دوباره بزن.', 'Could not reach the server. Check your connection and try again.');
      setAuthError(msg);
      return { ok: false, error: msg };
    }
  };

  const registerLocal = async (payload: RegisterPayload): Promise<{ ok: boolean; error?: string }> => {
    setAuthError(null);
    try {
      const resp = await authFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAuthError(data.error || tr('ثبت‌نام انجام نشد. اطلاعاتت رو یه نگاه دیگه بنداز.', 'Sign-up failed. Please review your details.'));
        return { ok: false, error: data.error || tr('ثبت‌نام انجام نشد. اطلاعاتت رو یه نگاه دیگه بنداز.', 'Sign-up failed. Please review your details.') };
      }
      if (data.sessionToken) setMemorySessionToken(data.sessionToken);
      setProfile(data.user);
      applyOrgSelection(data.organizations || []);
      void refreshAnnouncements();
      return { ok: true };
    } catch {
      const msg = tr('وسط ثبت‌نام یه مشکلی پیش اومد. دوباره امتحان کن.', 'Something went wrong while signing you up. Try again.');
      setAuthError(msg);
      return { ok: false, error: msg };
    }
  };

  const enterGuestMode = async (displayName?: string): Promise<{ ok: boolean; error?: string }> => {
    setAuthError(null);
    try {
      const resp = await authFetch('/api/auth/guest', {
        method: 'POST',
        body: JSON.stringify({ displayName }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAuthError(data.error || tr('ورود به‌عنوان مهمان انجام نشد.', 'Guest entry failed.'));
        return { ok: false, error: data.error || tr('ورود به‌عنوان مهمان انجام نشد.', 'Guest entry failed.') };
      }
      if (data.sessionToken) setMemorySessionToken(data.sessionToken);
      setProfile(data.user);
      setOrganizations([]);
      return { ok: true };
    } catch {
      const msg = tr('نشست مهمان ساخته نشد. دوباره امتحان کن.', 'Could not start a guest session. Try again.');
      setAuthError(msg);
      return { ok: false, error: msg };
    }
  };

  const bootstrapSuperAdmin = async (payload: {
    username: string;
    password: string;
    confirmPassword: string;
    displayName?: string;
    email?: string;
    setupSecret?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    setAuthError(null);
    try {
      const resp = await authFetch('/api/auth/bootstrap-super-admin', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAuthError(data.error || tr('مدیر ارشد اولیه ساخته نشد.', 'Could not create the first super admin.'));
        return { ok: false, error: data.error || tr('مدیر ارشد اولیه ساخته نشد.', 'Could not create the first super admin.') };
      }
      if (data.sessionToken) setMemorySessionToken(data.sessionToken);
      setProfile(data.user);
      setNeedsBootstrap(false);
      applyOrgSelection(data.organizations || []);
      return { ok: true };
    } catch {
      const msg = tr('راه‌اندازی مدیر ارشد با مشکل روبه‌رو شد.', 'Super admin setup hit a problem.');
      setAuthError(msg);
      return { ok: false, error: msg };
    }
  };

  const signIn = async (): Promise<boolean> => {
    setAuthError(null);
    try {
      const { signInWithGoogle } = await import('../lib/firebase.ts');
      const idToken = await signInWithGoogle();
      if (!idToken) return false;
      const resp = await authFetch('/api/auth/oauth/firebase', {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAuthError(data.error || tr('گوگل ورودت رو تأیید نکرد.', 'Google sign-in was not approved.'));
        return false;
      }
      if (data.sessionToken) setMemorySessionToken(data.sessionToken);
      setProfile(data.user);
      applyOrgSelection(data.organizations || []);
      return true;
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : tr('ورود با گوگل لغو شد یا الان در دسترس نیست. با نام کاربری وارد شو.', 'Google sign-in was cancelled or is unavailable. Use your username instead.');
      setAuthError(msg);
      return false;
    }
  };

  const signOut = async () => {
    await authFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    await import('../lib/firebase.ts').then((m) => m.logOut()).catch(() => {});
    setMemorySessionToken(null);
    setProfile(null);
    setOrganizations([]);
    navigate('/');
  };

  const signOutAll = async () => {
    await authFetch('/api/auth/logout-all', { method: 'POST' }).catch(() => {});
    await import('../lib/firebase.ts').then((m) => m.logOut()).catch(() => {});
    setMemorySessionToken(null);
    setProfile(null);
    setOrganizations([]);
    navigate('/');
  };

  const activeOrg = organizations.find((o) => o.id === activeOrgId) ?? organizations[0] ?? null;

  const value = useMemo<AppContextValue>(
    () => ({
    locale,
    setLocale,
    theme,
    setTheme,
    resolvedDark,
    firebaseUser: profile,
    authLoading,
    profile,
    isGuest: Boolean(profile?.isGuest || profile?.platformRole === 'GUEST'),
    needsBootstrap,
    platformConfig,
    activeAnnouncements,
    organizations,
    activeOrg,
    setActiveOrgId,
    route,
    navigate,
    refreshMe,
    refreshBootstrapStatus,
    loginLocal,
    registerLocal,
    enterGuestMode,
    bootstrapSuperAdmin,
    signIn,
    signOut,
    signOutAll,
    ensureAuth,
    authError,
    clearAuthError: () => setAuthError(null),
  }),
    // The action functions close over `profile`/`locale`; they are listed through their state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      locale,
      theme,
      resolvedDark,
      profile,
      authLoading,
      needsBootstrap,
      platformConfig,
      activeAnnouncements,
      organizations,
      activeOrg,
      route,
      navigate,
      refreshMe,
      refreshBootstrapStatus,
      authError,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
