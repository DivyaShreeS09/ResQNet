import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { GoTrueClient, type Session } from '@supabase/auth-js';
import type { DemoRole } from '../shared/demo';
import { go } from './router';
import { t } from './i18n';
import { noteFault } from './diagnostics';
import { api, ApiError, forgetRequests, setAuthExpiredHandler, setTokenProvider } from './api';

interface Assignment {
  roleKey: string;
  areaId: string | null;
  permissions?: string[];
}
export interface PublicConfig {
  environment: string;
  training: boolean;
  demo: boolean;
  auth: { enabled: boolean; url?: string; anonKey?: string };
  features: {
    simulation: boolean;
    ai: string;
    routing: boolean;
    reach: boolean;
    openData: boolean;
    sms: boolean;
    cellBroadcast: boolean;
    push: boolean;
  };
  notice: string;
}
interface Me {
  id: string;
  email: string | null;
  displayName: string | null;
  assignments: Assignment[];
}

interface Ctx {
  config: PublicConfig | null;
  configError: string | null;
  /** The server has not answered yet; a free one that slept needs about a minute. Pages are open meanwhile. */
  waking: boolean;
  me: Me | null;
  loading: boolean;
  /** A stored sign-in or a role change is not settled yet, so nothing may say who this person is. */
  checking: boolean;
  sessionExpired: boolean;
  signIn(email: string, password: string): Promise<string | null>;
  signUp(email: string, password: string): Promise<string | null>;
  recover(email: string): Promise<string | null>;
  /** Public demonstration only: a temporary account of the visitor's own, with one practice role. */
  tryRole(role: DemoRole): Promise<string | null>;
  signOut(): Promise<void>;
  /** For showing or hiding controls only. The server decides. */
  may(permission: string): boolean;
  /** Staff can look at the site as a citizen sees it. Only this screen changes; the account keeps its permissions. */
  asCitizen: boolean;
  setAsCitizen(on: boolean): void;
  isStaff: boolean;
  /** Changes with the person or the role. Screens are rebuilt when it does, so nothing of the old role stays. */
  who: string;
  token(): Promise<string | null>;
  refresh(): Promise<void>;
}
const STORE = 'resqnet-auth';
const held = () => {
  try {
    return Boolean(localStorage.getItem(STORE));
  } catch {
    return false;
  }
};
const AuthCtx = createContext<Ctx | null>(null);
export const useAuth = () => {
  const c = useContext(AuthCtx);
  if (!c) throw new Error('AuthProvider missing');
  return c;
};

/** Only the public anon key is ever used in the browser; privileges are decided by the server from verified database assignments. */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [waking, setWaking] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(held);
  const choosing = useRef(false);
  const [sessionExpired, setExpired] = useState(false);
  const [asCitizen, setAsCitizen] = useState(false);
  const sb = useRef<GoTrueClient | null>(null);
  const session = useRef<Session | null>(null);

  const loadMe = useCallback(async (tries = 3): Promise<void> => {
    try {
      const r = await api('/me');
      setMe({
        id: r.user.id,
        email: r.user.email,
        displayName: r.user.displayName,
        assignments: r.assignments,
      });
      setExpired(false);
    } catch (e) {
      // A server that does not answer says nothing about the person; only a refusal does.
      if (tries > 0 && session.current && !(e instanceof ApiError && [401, 403].includes(e.status))) {
        await new Promise(r => setTimeout(r, 4000));
        return loadMe(tries - 1);
      }
      setMe(null);
    }
    setChecking(false);
  }, []);

  useEffect(() => {
    setTokenProvider(async () => session.current?.access_token ?? null);
    setAuthExpiredHandler(() => {
      if (session.current) {
        setExpired(true);
        setMe(null);
        void sb.current?.signOut();
      }
    });
    let gone = false;
    const slow = setTimeout(() => {
      setWaking(true);
      setLoading(false);
    }, 2500);
    /** A free server that has been asleep needs about a minute, so this keeps asking. The pages open meanwhile. */
    const askForConfig = async (): Promise<PublicConfig | null> => {
      while (!gone) {
        try {
          return await api('/config/public', { auth: false });
        } catch (e) {
          if ((e as ApiError).code !== 'timeout') setConfigError((e as Error).message);
          setLoading(false);
          await new Promise(r => setTimeout(r, 5000));
        }
      }
      return null;
    };
    (async () => {
      try {
        const cfg = await askForConfig();
        if (!cfg || gone) return;
        clearTimeout(slow);
        setWaking(false);
        setConfigError(null);
        setConfig(cfg);
        if (cfg.auth.enabled && cfg.auth.url) {
          // url is the auth server base (hosted Supabase: https://<ref>.supabase.co/auth/v1; local GoTrue: its root). The anon key is public by design.
          const client = new GoTrueClient({
            url: cfg.auth.url,
            headers: cfg.auth.anonKey ? { apikey: cfg.auth.anonKey } : {},
            persistSession: true,
            autoRefreshToken: true,
            storageKey: STORE,
          });
          sb.current = client;
          // A stored sign-in that does not answer must not keep the public pages closed; a late answer still arrives through the listener below.
          const held = await Promise.race([
            client.getSession().then(x => x.data.session),
            new Promise<undefined>(r => setTimeout(r, 6000)),
          ]);
          if (held === undefined) noteFault('sign-in check slow');
          session.current = held ?? null;
          if (held === null) setChecking(false);
          client.onAuthStateChange((_e, s) => {
            session.current = s;
            if (choosing.current) return; // the role comes a moment after the account
            if (s) void loadMe();
            else {
              setMe(null);
              setChecking(false);
            }
          });
          if (held) await loadMe();
        } else setChecking(false);
      } catch (e) {
        setConfigError((e as Error).message);
      } finally {
        setLoading(false);
      }
    })();
    return () => {
      gone = true;
      clearTimeout(slow);
    };
  }, [loadMe]);

  const wrap = (f: () => Promise<{ error: { message: string } | null }>) => async () => {
    try {
      return t((await f()).error?.message ?? '') || null;
    } catch (e) {
      return (e as Error).message;
    }
  };
  const value = useMemo<Ctx>(
    () => ({
      config,
      configError,
      waking,
      me,
      loading,
      checking,
      sessionExpired,
      signIn: (email, password) =>
        !sb.current
          ? Promise.resolve(t('Sign-in is not configured on this deployment.'))
          : wrap(() => sb.current!.signInWithPassword({ email, password }))(),
      signUp: (email, password) =>
        !sb.current
          ? Promise.resolve(t('Sign-in is not configured on this deployment.'))
          : wrap(() =>
              sb.current!.signUp({
                email,
                password,
                options: { emailRedirectTo: window.location.origin + '/app' },
              }),
            )(),
      recover: email =>
        !sb.current
          ? Promise.resolve(t('Sign-in is not configured on this deployment.'))
          : wrap(() =>
              sb.current!.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/app' }),
            )(),
      tryRole: async role => {
        if (!sb.current) return t('Sign-in is not configured on this deployment.');
        choosing.current = true;
        setChecking(true);
        try {
          if (!session.current) {
            const { data, error } = await sb.current.signInAnonymously();
            if (error) return t(error.message);
            session.current = data.session;
          }
          await api('/demo/role', { method: 'POST', body: { role } });
          forgetRequests();
          setAsCitizen(false);
          await loadMe();
          return null;
        } catch (e) {
          return (e as Error).message;
        } finally {
          choosing.current = false;
          setChecking(false);
        }
      },
      signOut: async () => {
        // this device first, so closing the page or losing the connection cannot leave someone signed in
        const access = session.current?.access_token;
        localStorage.removeItem(STORE);
        session.current = null;
        forgetRequests();
        setMe(null);
        setAsCitizen(false);
        go('/app');
        await Promise.allSettled([
          access ? sb.current?.admin.signOut(access) : null,
          sb.current?.signOut({ scope: 'local' }),
        ]);
      },
      token: async () => session.current?.access_token ?? null,
      may: p => !asCitizen && Boolean(me?.assignments.some(a => a.permissions?.includes(p))),
      asCitizen,
      setAsCitizen,
      isStaff: Boolean(me?.assignments.some(a => a.permissions?.length)),
      who: me ? [me.id, ...me.assignments.map(a => `${a.roleKey}@${a.areaId}`).sort()].join(' ') : '',
      refresh: loadMe,
    }),
    [config, configError, waking, me, loading, checking, sessionExpired, asCitizen, loadMe],
  );
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
