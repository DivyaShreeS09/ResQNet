import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { log } from '../logger.js';

export interface SourceInfo {
  key: string;
  name: string;
  kind: 'model' | 'satellite' | 'instrument' | 'alert' | 'map';
  hosts: string[];
  licence: string;
  attribution: string;
  url: string;
  everyMin: number;
  /** The oldest saved copy that may still stand in when the source fails. None: the answer does not age. */
  maxAgeH?: number;
  limits: string;
}
/** Openly accessible sources used without an account or key. Each says what it is, so a model is never read as a measurement. */
export const OPEN_SOURCES: Record<string, SourceInfo> = {
  weather: {
    key: 'weather',
    name: 'Open-Meteo forecast',
    kind: 'model',
    hosts: ['api.open-meteo.com'],
    licence: 'CC BY 4.0',
    attribution: 'Weather data by Open-Meteo.com',
    url: 'https://open-meteo.com/',
    everyMin: 30,
    maxAgeH: 6,
    limits: 'Weather models on squares of 9 to 25 km. Free for non-commercial use, up to 10,000 calls a day.',
  },
  gfs: {
    key: 'gfs',
    name: 'NOAA GFS forecast',
    kind: 'model',
    hosts: ['nomads.ncep.noaa.gov'],
    licence: 'Public domain (US NOAA)',
    attribution: 'NOAA National Centers for Environmental Prediction',
    url: 'https://www.nco.ncep.noaa.gov/pmb/products/gfs/',
    everyMin: 1440,
    limits: 'One world weather model on squares of about 28 km. The midnight (UTC) run is read once a day.',
  },
  airport: {
    key: 'airport',
    name: 'Airport weather reports',
    kind: 'instrument',
    hosts: ['aviationweather.gov'],
    licence: 'Public domain (US NOAA)',
    attribution: 'Reports of Indian airports, passed on by NOAA Aviation Weather Center',
    url: 'https://aviationweather.gov/data/api/',
    everyMin: 30,
    maxAgeH: 72,
    limits: 'Six airports in or near Tamil Nadu. Temperature in whole degrees, no rain amount.',
  },
  gauge: {
    key: 'gauge',
    name: 'NOAA CPC daily rain from gauges',
    kind: 'instrument',
    hosts: ['ftp.cpc.ncep.noaa.gov'],
    licence: 'Public domain (US NOAA)',
    attribution: 'NOAA Climate Prediction Center, Global Unified Gauge-Based Analysis',
    url: 'https://psl.noaa.gov/data/gridded/data.cpc.globalprecip.html',
    everyMin: 1440,
    limits:
      'Rain gauges averaged over squares of about 50 km. A cloudburst over one town looks smaller here.',
  },
  station: {
    key: 'station',
    name: 'Weather stations (NOAA GHCN-Daily)',
    kind: 'instrument',
    hosts: ['www.ncei.noaa.gov'],
    licence: 'Public domain (US NOAA)',
    attribution: 'NOAA National Centers for Environmental Information, GHCN-Daily',
    url: 'https://www.ncei.noaa.gov/products/land-based-station/global-historical-climatology-network-daily',
    everyMin: 1440,
    limits:
      'Rain gauges and thermometers, published some days late and with gaps. Used only to check forecasts.',
  },
  archive: {
    key: 'archive',
    name: 'Open-Meteo historical weather (ERA5)',
    kind: 'model',
    hosts: ['archive-api.open-meteo.com'],
    licence: 'CC BY 4.0',
    attribution: 'Open-Meteo; Copernicus Climate Change Service ERA5',
    url: 'https://open-meteo.com/en/docs/historical-weather-api',
    everyMin: 1440,
    limits:
      'A reanalysis: past weather rebuilt by a model. It smooths out local cloudbursts and usually shows less rain than a gauge in one.',
  },
  soil: {
    key: 'soil',
    name: 'NASA POWER soil moisture',
    kind: 'model',
    hosts: ['power.larc.nasa.gov'],
    licence: 'Open, credit requested',
    attribution: 'NASA Langley Research Center, POWER project',
    url: 'https://power.larc.nasa.gov/',
    everyMin: 1440,
    limits:
      'Water in the top metre of soil, worked out by a model on squares of about 55 km, one to two months late. It does not see irrigation, wells or reservoirs.',
  },
  air: {
    key: 'air',
    name: 'Open-Meteo air quality (CAMS)',
    kind: 'model',
    hosts: ['air-quality-api.open-meteo.com'],
    licence: 'CC BY 4.0',
    attribution: 'Open-Meteo; Copernicus Atmosphere Monitoring Service',
    url: 'https://open-meteo.com/en/docs/air-quality-api',
    everyMin: 60,
    maxAgeH: 6,
    limits: 'A global model on squares of about 40 km. It does not see single streets or factories.',
  },
  river: {
    key: 'river',
    name: 'GloFAS river discharge via Open-Meteo',
    kind: 'model',
    hosts: ['flood-api.open-meteo.com'],
    licence: 'CC BY 4.0',
    attribution: 'Open-Meteo; Copernicus Emergency Management Service GloFAS',
    url: 'https://open-meteo.com/en/docs/flood-api',
    everyMin: 360,
    maxAgeH: 48,
    limits:
      'Modelled river flow on squares of about 5 km. It does not know about reservoirs being opened or closed.',
  },
  marine: {
    key: 'marine',
    name: 'Open-Meteo marine',
    kind: 'model',
    hosts: ['marine-api.open-meteo.com'],
    licence: 'CC BY 4.0',
    attribution: 'Open-Meteo',
    url: 'https://open-meteo.com/en/docs/marine-weather-api',
    everyMin: 180,
    maxAgeH: 12,
    limits: 'Modelled waves offshore. Not a sea-state warning.',
  },
  gibs: {
    key: 'gibs',
    name: 'NASA GIBS satellite imagery',
    kind: 'satellite',
    hosts: ['gibs.earthdata.nasa.gov'],
    licence: 'Open, credit requested',
    attribution: 'NASA EOSDIS GIBS / Worldview',
    url: 'https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api',
    everyMin: 180,
    limits:
      'Daily pictures of 250 m or coarser, and radar water maps of 30 m. Clouds hide the ground in optical pictures.',
  },
  sentinel: {
    key: 'sentinel',
    name: 'Copernicus Sentinel-2 via Earth Search',
    kind: 'satellite',
    hosts: ['earth-search.aws.element84.com', 'sentinel-cogs.s3.us-west-2.amazonaws.com'],
    licence: 'Copernicus free and open',
    attribution: 'Contains modified Copernicus Sentinel data',
    url: 'https://earth-search.aws.element84.com/v1',
    everyMin: 360,
    limits:
      '10 to 20 m pixels, about every 3 to 5 days, daytime and cloud-free only. It cannot show water in single streets.',
  },
  fire: {
    key: 'fire',
    name: 'NASA FIRMS VIIRS heat detections, last 7 days',
    kind: 'satellite',
    hosts: ['firms.modaps.eosdis.nasa.gov'],
    licence: 'Open, credit requested',
    attribution: 'NASA LANCE FIRMS',
    url: 'https://firms.modaps.eosdis.nasa.gov/',
    everyMin: 60,
    maxAgeH: 24,
    limits:
      'Heat seen in a 375 m pixel. It may be crop burning, industry or a wildfire, and clouds hide fires.',
  },
  quake: {
    key: 'quake',
    name: 'USGS earthquake catalogue',
    kind: 'instrument',
    hosts: ['earthquake.usgs.gov'],
    licence: 'Public domain',
    attribution: 'U.S. Geological Survey',
    url: 'https://earthquake.usgs.gov/fdsnws/event/1/',
    everyMin: 15,
    maxAgeH: 24,
    limits: 'Small earthquakes in India are often missing. First magnitudes are revised later.',
  },
  gdacs: {
    key: 'gdacs',
    name: 'GDACS disaster alerts',
    kind: 'alert',
    hosts: ['www.gdacs.org'],
    licence: 'Free with credit',
    attribution: 'Global Disaster Alert and Coordination System, EC and UN',
    url: 'https://www.gdacs.org/',
    everyMin: 30,
    maxAgeH: 12,
    limits: 'Automatic international estimates for aid planning. Not a warning by an Indian authority.',
  },
};
export interface Held<T> {
  data: T;
  fetchedAt: string;
  stale: boolean;
}
export interface Health {
  key: string;
  lastSuccessAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  failures: number;
  heldItems: number;
}
export class OpenDataError extends Error {
  constructor(public reason: string) {
    super(reason);
  }
}

/** A second, lasting place for small answers. A free host loses its disk at every restart. */
export interface AnswerStore {
  get(key: string): Promise<{ at: number; body: Buffer } | null>;
  put(key: string, v: { at: number; body: Buffer }): Promise<void>;
}
const LASTING = ['weather', 'river', 'station', 'fire', 'archive', 'gfs', 'soil'];

/** When a source that refused for "too many requests" may be asked again. Open-Meteo names the limit that was reached; a daily one ends at midnight UTC. */
export function restUntil(now: number, retryAfterS: number, said: string): number {
  if (/daily/i.test(said)) return Math.ceil((now + 1) / 86_400_000) * 86_400_000 + 60_000;
  if (/hourly/i.test(said)) return Math.ceil((now + 1) / 3_600_000) * 3_600_000 + 30_000;
  return now + (retryAfterS > 0 ? Math.min(retryAfterS, 3600) : 60) * 1000;
}

/**
 * Fetches from the fixed hosts above only, keeps every answer on disk, and serves the kept copy (marked stale, with its time) when a source fails.
 * After failures it waits longer each time before asking again. Addresses are built by this server, never taken from a request.
 */
export function createOpenCache(
  dir: string | null,
  get: typeof fetch = fetch,
  now: () => number = Date.now,
  store?: AnswerStore,
) {
  const mem = new Map<string, { at: number; body: Buffer }>(),
    busy = new Map<string, Promise<{ at: number; body: Buffer }>>(),
    health = new Map<string, Health>(),
    wait = new Map<string, number>();
  let bytes = 0;
  const marked = new Map<string, number>();
  const h = (k: string) => {
    let x = health.get(k);
    if (!x) {
      x = { key: k, lastSuccessAt: null, lastAttemptAt: null, lastError: null, failures: 0, heldItems: 0 };
      health.set(k, x);
    }
    return x;
  };
  const id = (source: string, url: string, body = '') =>
    `${source}-${createHash('sha256')
      .update(url + body)
      .digest('hex')
      .slice(0, 32)}`;
  const keep = (k: string, v: { at: number; body: Buffer }) => {
    const old = mem.get(k);
    if (old) bytes -= old.body.length;
    mem.delete(k);
    mem.set(k, v);
    bytes += v.body.length;
    for (const [o, x] of mem) {
      if (bytes < 80_000_000) break;
      mem.delete(o);
      bytes -= x.body.length;
    }
  };
  const held = async (k: string) => {
    const m = mem.get(k);
    if (m) return m;
    const lasting = async () => {
      if (!store || !LASTING.includes(k.split('-')[0])) return null;
      const v = await store.get(k).catch(() => null);
      if (v) keep(k, v);
      return v;
    };
    if (!dir) return lasting();
    try {
      const f = path.join(dir, k),
        [body, s] = await Promise.all([fs.readFile(f), fs.stat(f)]);
      const v = { at: s.mtimeMs, body };
      keep(k, v);
      return v;
    } catch {
      return lasting();
    }
  };
  async function raw(
    source: string,
    url: string,
    ttlMin: number,
    o: { body?: string; maxBytes?: number; timeoutMs?: number } = {},
  ): Promise<{ body: Buffer; fetchedAt: string; stale: boolean }> {
    const s = OPEN_SOURCES[source],
      u = new URL(url);
    if (u.protocol !== 'https:' || !s.hosts.includes(u.hostname)) throw new OpenDataError('host_not_allowed');
    const k = id(source, url, o.body),
      kept = await held(k),
      // Too old to stand in: an old forecast must never look like the present one.
      old = kept && now() - kept.at < (s.maxAgeH ?? Infinity) * 3_600_000 ? kept : null,
      out = (v: { at: number; body: Buffer }, stale: boolean) => ({
        body: v.body,
        fetchedAt: new Date(v.at).toISOString(),
        stale,
      });
    const x = h(source);
    if (kept && !(Date.parse(x.lastSuccessAt ?? '') >= kept.at))
      x.lastSuccessAt = new Date(kept.at).toISOString(); // a copy kept from before a restart still counts as the last answer
    if (old && now() - old.at < ttlMin * 60_000) return out(old, false);
    if ((wait.get(source) ?? 0) > now()) {
      if (old) return out(old, true);
      throw new OpenDataError('source_resting_after_errors');
    }
    let job = busy.get(k);
    if (!job) {
      job = (async () => {
        x.lastAttemptAt = new Date(now()).toISOString();
        const r = await get(url, {
          method: o.body ? 'POST' : 'GET',
          body: o.body,
          redirect: 'error',
          signal: AbortSignal.timeout(o.timeoutMs ?? 20_000),
          headers: {
            'User-Agent': 'disaster-research-client',
            ...(o.body ? { 'Content-Type': 'application/json' } : {}),
          },
        });
        if (r.status === 404 || r.status === 400) throw new OpenDataError(`not_found_${r.status}`); // no picture for this square or day: not a fault of the source
        if (!r.ok) {
          const after = Number(r.headers.get('retry-after')),
            said = r.status === 429 ? (await r.text().catch(() => '')).slice(0, 200) : '';
          if (r.status === 429) {
            wait.set(source, restUntil(now(), after, said));
            log.warn('source_limit_reached', { source, said, retryAfter: after || null });
          } else if (after) wait.set(source, now() + Math.min(after, 3600) * 1000);
          throw new OpenDataError(`http_${r.status}`);
        }
        const body = Buffer.from(await r.arrayBuffer());
        if (body.length > (o.maxBytes ?? 20_000_000)) throw new OpenDataError('too_large');
        const v = { at: now(), body };
        keep(k, v);
        if (dir) {
          await fs.mkdir(dir, { recursive: true });
          const tmp = path.join(dir, `${k}.${process.pid}.${Math.round(performance.now())}.tmp`);
          await fs.writeFile(tmp, body);
          await fs.rename(tmp, path.join(dir, k)).catch(() => fs.rm(tmp, { force: true }));
        }
        if (store && LASTING.includes(source) && body.length < 2_000_000)
          await store.put(k, v).catch(() => log.warn('answer_not_kept', { source }));
        else if (store && v.at - (marked.get(source) ?? 0) > 600_000) {
          // Pictures and large lists are not kept over a restart, but the time of the answer is.
          marked.set(source, v.at);
          await store.put(id(source, 'last answer'), { at: v.at, body: Buffer.from('{}') }).catch(() => {});
        }
        x.lastSuccessAt = new Date(v.at).toISOString();
        x.failures = 0;
        x.lastError = null;
        x.heldItems++;
        wait.delete(source);
        return v;
      })().finally(() => busy.delete(k));
      busy.set(k, job);
    }
    try {
      return out(await job, false);
    } catch (e) {
      const why =
        e instanceof OpenDataError
          ? e.reason
          : /timeout|abort/i.test(String((e as Error).name))
            ? 'timeout'
            : 'network_error';
      if (!why.startsWith('not_found')) {
        x.failures++;
        x.lastError = why;
        if (!((wait.get(source) ?? 0) > now()) && x.failures >= 3)
          wait.set(source, now() + Math.min(30_000 * 2 ** (x.failures - 3), 1_800_000));
        const cause = (e as { cause?: { code?: string } }).cause?.code;
        log.warn('open_source_failed', { source, why, ...(cause ? { cause } : {}) });
      }
      if (old) return out(old, true);
      throw e instanceof OpenDataError ? e : new OpenDataError(why);
    }
  }
  return {
    raw,
    async json<T>(
      source: string,
      url: string,
      ttlMin: number,
      parse: (x: any) => T,
      body?: unknown,
      timeoutMs?: number,
    ): Promise<Held<T>> {
      const r = await raw(source, url, ttlMin, {
        timeoutMs,
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { data: parse(JSON.parse(r.body.toString('utf8'))), fetchedAt: r.fetchedAt, stale: r.stale };
    },
    async text<T>(source: string, url: string, ttlMin: number, parse: (x: string) => T): Promise<Held<T>> {
      const r = await raw(source, url, ttlMin);
      return { data: parse(r.body.toString('utf8')), fetchedAt: r.fetchedAt, stale: r.stale };
    },
    health: () =>
      Object.values(OPEN_SOURCES).map(s => ({ ...s, ...h(s.key), waiting: (wait.get(s.key) ?? 0) > now() })),
    /** Pictures nobody asked for in 45 days are removed, so the folder cannot grow for ever. */
    async prune() {
      if (!dir) return;
      for (const f of await fs.readdir(dir).catch(() => [] as string[]))
        if (/^[a-z]+-[0-9a-f]{32}$/.test(f)) {
          const p = path.join(dir, f),
            s = await fs.stat(p).catch(() => null);
          if (s && now() - Math.max(s.mtimeMs, s.atimeMs) > 45 * 86_400_000) await fs.rm(p, { force: true });
        }
    },
  };
}
export type OpenCache = ReturnType<typeof createOpenCache>;
