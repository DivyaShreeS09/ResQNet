import { useCallback, useEffect, useState } from 'react';
import { t } from './i18n';
import { api, type Listing } from './api';
import { useAuth } from './auth';

export interface ListingState<T> {
  loading: boolean;
  error: string | null;
  value: Listing<T> | null;
  reload: () => Promise<void>;
}
export function useListing<T>(path: string | null, deps: unknown[] = []): ListingState<T> {
  const [state, setState] = useState<{ loading: boolean; error: string | null; value: Listing<T> | null }>({
    loading: Boolean(path),
    error: null,
    value: null,
  });
  const load = useCallback(async () => {
    if (!path) return;
    setState(s => ({ ...s, loading: true }));
    try {
      setState({ loading: false, error: null, value: await api<Listing<T>>(path) });
    } catch (e) {
      setState({ loading: false, error: (e as Error).message, value: null });
    }
  }, [path, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void load();
  }, [load]);
  return { ...state, reload: load };
}

export function useGet<T>(path: string | null) {
  const { config } = useAuth(),
    open = Boolean(path?.startsWith('/open/')),
    off = open && config?.features.openData === false,
    wait = open && !config; // a server without open sources is not asked for them
  const [s, set] = useState<{ loading: boolean; error: string | null; value: T | null }>({
    loading: Boolean(path),
    error: null,
    value: null,
  });
  useEffect(() => {
    if (!path) {
      set({ loading: false, error: null, value: null });
      return;
    }
    if (off || wait) {
      set({
        loading: wait,
        error: off ? t('Open weather sources are switched off on this server.') : null,
        value: null,
      });
      return;
    }
    let live = true;
    set({ loading: true, error: null, value: null }); // never show the previous selection's numbers under a new label
    api<T>(path).then(
      v => live && set({ loading: false, error: null, value: v }),
      e => live && set({ loading: false, error: (e as Error).message, value: null }),
    );
    return () => {
      live = false;
    };
  }, [path, off, wait]);
  return s;
}
/** Loading and failure text for useGet. */
export const Status = ({
  s,
  what,
}: {
  s: { loading: boolean; error: string | null; value: unknown };
  what: string;
}) =>
  s.loading ? (
    <p role="status" className="text-sm">
      {t('Loading {0}…', [what])}
    </p>
  ) : s.error || !s.value ? (
    <p role="alert" className="text-sm">
      {t('Could not load {0}: {1}. Nothing is substituted.', [
        what,
        (s.error ?? t('unavailable')).replace(/\.$/, ''),
      ])}
    </p>
  ) : null;
