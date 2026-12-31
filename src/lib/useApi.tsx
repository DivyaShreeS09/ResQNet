import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from './i18n';
import { api, ApiError, type Listing } from './api';
import {
  covers,
  placeUrl,
  rainUrl,
  readPlace,
  readState,
  stateUrl,
  type PlaceForecast,
} from '../shared/outlook';
import { threeModelRain } from '../shared/chances';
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
  const turn = useRef(0),
    held = useRef(path);
  const load = useCallback(async () => {
    const n = ++turn.current,
      same = held.current === path;
    held.current = path;
    if (!path) return setState({ loading: false, error: null, value: null }); // a list the person may no longer read must not stay on the screen
    setState(s => ({ ...s, loading: true, value: same ? s.value : null }));
    const next = await api<Listing<T>>(path).then(
      value => ({ loading: false, error: null, value }),
      e => ({ loading: false, error: (e as Error).message, value: null }),
    );
    if (n === turn.current) setState(next); // a late answer to an older question is dropped
  }, [path, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void load();
  }, [load]);
  return { ...state, reload: load };
}

const WORLD = {
  success: true,
  availability: 'available',
  stale: false,
  direct: true,
  source: {
    name: 'Open-Meteo forecast',
    kind: 'model',
    licence: 'CC BY 4.0',
    attribution: 'Weather data by Open-Meteo.com',
    url: 'https://open-meteo.com/',
    limits: 'Weather models on squares of 9 to 25 km. Free for non-commercial use, up to 10,000 calls a day.',
  },
};
/** When the weather service refuses the server, or the server is still starting, the browser asks it, with the place rounded to about 5 km. The page says so (see SourceNote). */
async function direct<T>(path: string): Promise<T | null> {
  const u = new URL(path, location.origin),
    lat = +u.searchParams.get('lat')!,
    lng = +u.searchParams.get('lng')!,
    ask: Record<string, [() => string, (x: any) => unknown]> = {
      '/open/weather': [() => placeUrl(lat, lng), readPlace],
      '/open/weather/state': [stateUrl, readState],
      '/open/rain': [
        () => rainUrl([{ lat, lng }]),
        x => threeModelRain(x.hourly, new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10)),
      ],
    },
    q = ask[u.pathname];
  if (!q) return null;
  const r = await fetch(q[0](), {
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!r?.ok) return null;
  const data = q[1](await r.json());
  if (u.pathname === '/open/weather' && !covers(data as PlaceForecast)) return null; // out of date is not an answer
  return { ...WORLD, fetchedAt: new Date().toISOString(), data } as T;
}
/** The first answer counts: the server's own, or after four seconds of silence the weather service's. */
const first = <T,>(path: string) =>
  new Promise<T>((ok, no) => {
    const late = setTimeout(
      () =>
        void direct<T>(path).then(
          v => v && ok(v),
          () => {},
        ),
      4000,
    );
    api<T>(path)
      .finally(() => clearTimeout(late))
      .then(ok, async e => {
        const v =
          e instanceof ApiError && [0, 503].includes(e.status)
            ? await direct<T>(path).catch(() => null)
            : null;
        if (v) ok(v);
        else no(e);
      });
  });
export function useGet<T>(path: string | null) {
  const { config, waking } = useAuth(),
    open = Boolean(path?.startsWith('/open/')),
    off = open && config?.features.openData === false,
    wait = open && !config && !waking; // a server without open sources is not asked for them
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
    first<T>(path).then(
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
