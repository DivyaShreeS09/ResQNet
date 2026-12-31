import { OpenDataError, type Held, type OpenCache } from './cache.js';
import { RIVERS } from '../../shared/places.js';
import { percentileOf } from '../../shared/weather.js';
import { gfsDays, gfsGround } from './gfs.js';
import { groundHeight } from './ground.js';
import { metres } from '../../shared/places.js';
import {
  AIRPORTS,
  atHeight,
  HEIGHT_NOTE_M,
  settledUntil,
  speaksFor,
  type LocalForecast,
  type Observed,
  type Soil,
} from '../../shared/local.js';
import { FOREST_HALF_DEG, FORESTS, fireChance, plusDays, threeModelRain } from '../../shared/chances.js';
import {
  FORECAST,
  covers,
  placeUrl,
  rainUrl,
  readPlace,
  readState,
  stateUrl,
  STATIONS,
} from '../../shared/outlook.js';

/** Places are rounded to about 5 km before they leave this server, so nobody's exact position is passed on. */
const near = (n: number) => Math.round(n * 20) / 20;
const T = 'timezone=Asia%2FKolkata';
const day = (d: Date) => d.toISOString().slice(0, 10);
const indiaDay = (d: Date) => day(new Date(d.getTime() + 5.5 * 3_600_000));
const round = (n: number | null | undefined, p = 10) => (n == null ? null : Math.round(n * p) / p);
interface Series {
  time: string[];
  [k: string]: (number | null)[] | string[];
}

export function openSources(
  c: OpenCache,
  now: () => Date = () => new Date(),
  ground: typeof groundHeight = groundHeight,
) {
  const s = {
    async weather(lat: number, lng: number) {
      const h = await c.json('weather', placeUrl(lat, lng), 30, readPlace);
      if (!covers(h.data, now())) throw new OpenDataError('forecast_expired');
      return h;
    },
    air: (lat: number, lng: number) =>
      c.json(
        'air',
        `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${near(lat)}&longitude=${near(lng)}&current=pm2_5,pm10,ozone,nitrogen_dioxide&${T}`,
        60,
        x => ({
          time: x.current.time as string,
          pm25: x.current.pm2_5 as number | null,
          pm10: x.current.pm10 as number | null,
          ozone: x.current.ozone as number | null,
          no2: x.current.nitrogen_dioxide as number | null,
        }),
      ),
    /** Chance of heavy rain from three models, at one place. */
    rain: (lat: number, lng: number) =>
      c.json('weather', rainUrl([{ lat, lng }]), 60, x => threeModelRain(x.hourly, indiaDay(now()))),
    /** The same at every weather station, for the record. */
    stationRain: () =>
      c.json('weather', rainUrl(STATIONS), 180, x =>
        (x as any[]).map((r, i) => ({
          station: STATIONS[i].id as string,
          days: threeModelRain(r.hourly, indiaDay(now())),
        })),
      ),
    /** Current model values and the next three days of rain at the 38 district head towns, in one request. */
    async state() {
      const h = await c.json('weather', stateUrl(), 60, readState);
      // The same rule as for one place: "now" values over six hours old are not shown as now.
      if (!(now().getTime() - Date.parse(`${h.data[0]?.time}+05:30`) <= 6 * 3_600_000))
        throw new OpenDataError('forecast_expired');
      return h;
    },
    /** The next seven days at each weather station: rain from 08:30 to 08:30, as Indian gauges are read, and the highest temperature. */
    stationForecast: () =>
      c.json(
        'weather',
        `${FORECAST}?latitude=${STATIONS.map(x => x.lat).join(',')}&longitude=${STATIONS.map(x => x.lng).join(',')}&hourly=precipitation,temperature_2m&past_days=1&forecast_days=8&${T}`,
        180,
        x =>
          (x as any[]).map((r, i) => ({
            station: STATIONS[i].id as string,
            days: (r.hourly.time as string[]).flatMap((t, k) => {
              if (k < 24 || !t.endsWith('T00:00')) return [];
              const rain = r.hourly.precipitation.slice(k - 15, k + 9) as (number | null)[],
                temp = r.hourly.temperature_2m.slice(k, k + 24) as (number | null)[];
              return [
                {
                  day: t.slice(0, 10),
                  rainMm: rain.includes(null) ? null : round((rain as number[]).reduce((a, b) => a + b, 0)),
                  maxC: temp.includes(null) ? null : Math.max(...(temp as number[])),
                },
              ];
            }),
          })),
      ),
    /** NOAA's own files, read directly: rain, highest temperature and storm energy at each station for seven days. */
    gfsForecast: async (run: string) =>
      gfsDays(run, STATIONS, async u => (await c.raw('gfs', u, 43_200)).body),
    /** NOAA's forecast for the square of about 28 km that holds the place itself, with the temperature corrected for its height. */
    async local(lat: number, lng: number): Promise<Held<LocalForecast>> {
      const newest = new Date(now().getTime() - 5 * 3_600_000).toISOString().slice(0, 10);
      let last: unknown;
      for (const run of [newest, plusDays(newest, -1)])
        try {
          let at = '';
          const get = async (u: string) => {
              const r = await c.raw('gfs', u, 43_200);
              at = r.fetchedAt;
              return r.body;
            },
            [modelM, groundM] = await Promise.all([gfsGround(run, lat, lng, get), ground(lat, lng)]);
          if (!Number.isFinite(modelM)) throw new OpenDataError('not_found_outside');
          const days = await gfsDays(run, [{ id: 'here', lat, lng }], get);
          return {
            data: {
              runOn: run,
              groundM,
              modelM,
              corrected: groundM !== null && Math.abs(groundM - modelM) > HEIGHT_NOTE_M,
              // The rain of a day is counted to 08:30 in the morning; once that has passed it is no forecast.
              days: days
                .filter(d => Date.parse(`${d.day}T03:00:00Z`) > now().getTime())
                .map(d => ({
                  day: d.day,
                  rainMm: d.rainMm,
                  maxC: groundM === null ? null : atHeight(d.maxC, modelM, groundM),
                })),
            },
            fetchedAt: at,
            stale: run !== newest,
          };
        } catch (e) {
          last = e;
          if (e instanceof OpenDataError && e.reason === 'not_found_outside') break;
        }
      throw last instanceof OpenDataError ? last : new OpenDataError('unexpected_format');
    },
    /** The newest measurement of an airport that lies close to the place and at a similar height. None is an answer too. */
    async observed(lat: number, lng: number): Promise<Held<Observed | null>> {
      const [r, groundM] = await Promise.all([
        c.json(
          'airport',
          `https://aviationweather.gov/api/data/metar?ids=${Object.keys(AIRPORTS).join(',')}&format=json&hours=3`,
          20,
          x =>
            x as {
              icaoId: string;
              obsTime: number;
              temp: number | null;
              wspd: number | null;
              wxString?: string | null;
              lat: number;
              lon: number;
              elev: number;
            }[],
        ),
        ground(lat, lng),
      ]);
      const near = r.data
        .filter(m => typeof m.temp === 'number' && now().getTime() - m.obsTime * 1000 < 2 * 3_600_000)
        .map(m => ({ m, km: metres(lat, lng, m.lat, m.lon) / 1000 }))
        .filter(x => speaksFor(x.km, x.m.elev, groundM))
        .sort((a, b) => a.km - b.km || b.m.obsTime - a.m.obsTime)[0];
      if (!near) return { ...r, data: null };
      const wx = near.m.wxString ?? '';
      return {
        ...r,
        data: {
          station: AIRPORTS[near.m.icaoId],
          at: new Date(near.m.obsTime * 1000).toISOString(),
          km: Math.round(near.km),
          tempC: Math.round(near.m.temp!),
          windKmh: near.m.wspd == null ? null : Math.round(near.m.wspd * 1.852),
          sky: /TS/.test(wx)
            ? 'thunder'
            : /RA|DZ|SH/.test(wx)
              ? 'rain'
              : /BR|FG/.test(wx)
                ? 'mist'
                : /HZ|FU|DU/.test(wx)
                  ? 'haze'
                  : null,
        },
      };
    },
    /** How wet the soil is, against the same week of every year since 1991. */
    soil: (lat: number, lng: number): Promise<Held<Soil>> => {
      const to = settledUntil(day(now()));
      return c.json(
        'soil',
        `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=GWETROOT&community=AG&longitude=${near(lng)}&latitude=${near(lat)}&start=19910101&end=${to.replaceAll('-', '')}&format=JSON`,
        1440,
        x => {
          const v = x.properties.parameter.GWETROOT as Record<string, number>,
            key = (d: string) => d.replaceAll('-', ''),
            last = Object.keys(v)
              .filter(k => v[k] >= 0)
              .sort()
              .at(-1);
          if (!last) throw new OpenDataError('not_found_empty');
          const end = `${last.slice(0, 4)}-${last.slice(4, 6)}-${last.slice(6)}`,
            week = (e: string) => {
              const w = Array.from({ length: 7 }, (_, i) => v[key(plusDays(e, -i))]).filter(n => n >= 0);
              return w.length >= 4 ? w.reduce((a, b) => a + b, 0) / w.length : null;
            },
            year = +last.slice(0, 4),
            // 29 February has no partner in most years; the day before stands in for it.
            same = end.endsWith('02-29') ? '02-28' : end.slice(5),
            wetness = week(end)!,
            past = Array.from({ length: year - 1991 }, (_, i) => ({
              year: 1991 + i,
              v: week(`${1991 + i}-${same}`),
            })).flatMap(p => (p.v === null ? [] : [{ year: p.year, v: Math.round(p.v * 100) / 100 }]));
          if (wetness === null || past.length < 20) throw new OpenDataError('not_found_empty');
          return {
            to: end,
            wetness: Math.round(wetness * 100) / 100,
            percentile: percentileOf(
              wetness,
              past.map(p => p.v),
            ),
            years: past.length,
            past,
          };
        },
        undefined,
        25_000, // 35 years of days take the source 5 to 15 seconds; the answer is then kept for a day
      );
    },
    /** Highest temperature and thunder at four airports, per day in India. Days with too few reports are left out. */
    airportDays: () =>
      c.json(
        'airport',
        `https://aviationweather.gov/api/data/metar?ids=${STATIONS.flatMap(x => x.airport ?? []).join(',')}&format=json&hours=60`,
        360,
        x => {
          const seen = new Map<
            string,
            { station: string; day: string; t: number[]; hours: Set<number>; storm: boolean; n: number }
          >();
          for (const m of x as any[]) {
            const at = new Date(m.obsTime * 1000 + 5.5 * 3_600_000).toISOString(),
              s = STATIONS.find(q => q.airport === m.icaoId);
            if (!s) continue;
            const k = s.id + at.slice(0, 10),
              d = seen.get(k) ?? {
                station: s.id,
                day: at.slice(0, 10),
                t: [],
                hours: new Set(),
                storm: false,
                n: 0,
              };
            d.n++;
            if (typeof m.temp === 'number') {
              d.t.push(m.temp);
              const h = +at.slice(11, 13);
              if (h >= 10 && h <= 17) d.hours.add(h);
            }
            if (/TS/.test(m.wxString ?? '')) d.storm = true;
            seen.set(k, d);
          }
          return [...seen.values()]
            .filter(d => d.n >= 36 && d.hours.size >= 6)
            .map(d => ({ station: d.station, day: d.day, maxC: Math.max(...d.t), storm: d.storm }));
        },
      ),
    /** Rain of one Indian rain day (ending 08:30 on `day`) around each station. */
    async areaRain(day: string) {
      const d = plusDays(day, -1),
        { body } = await c.raw(
          'gauge',
          `https://ftp.cpc.ncep.noaa.gov/precip/CPC_UNI_PRCP/GAUGE_GLB/RT/${d.slice(0, 4)}/PRCP_CU_GAUGE_V1.0GLB_0.50deg.lnx.${d.replaceAll('-', '')}.RT`,
          43_200,
          { timeoutMs: 60_000 },
        );
      return readCpc(body, STATIONS).map(r => ({ ...r, day }));
    },
    /** Chance of several satellite heat detections today in each forest box; null where an input is missing. */
    async forestFires() {
      const today = day(now()),
        end = plusDays(today, -6),
        [w, f] = await Promise.all([
          c.json(
            'archive',
            `https://archive-api.open-meteo.com/v1/archive?latitude=${FORESTS.map(x => x.lat).join(',')}&longitude=${FORESTS.map(x => x.lng).join(',')}&start_date=${plusDays(end, -29)}&end_date=${end}&daily=precipitation_sum,relative_humidity_2m_min,temperature_2m_max,wind_speed_10m_max&${T}`,
            1440,
            x => (x as any[]).map(r => r.daily as Record<string, number[]>),
          ),
          s.fires(),
        ]);
      const heat = f.data.filter(x => x.satellite === 'NOAA-20' && !/^l/i.test(x.confidence));
      if (!heat.length || f.stale) throw new Error('no_recent_heat_list');
      return {
        fetchedAt: f.fetchedAt,
        stale: w.stale,
        data: FORESTS.map((p, i) => {
          const mine = heat.filter(
              x => Math.abs(x.lat - p.lat) <= FOREST_HALF_DEG && Math.abs(x.lng - p.lng) <= FOREST_HALF_DEG,
            ),
            count = (a: string, b: string) =>
              mine.filter(x => x.at.slice(0, 10) >= a && x.at.slice(0, 10) <= b).length,
            yesterday = plusDays(today, -1),
            seen = { week: count(plusDays(today, -7), yesterday), yesterday: count(yesterday, yesterday) },
            d = w.data[i];
          return {
            ...p,
            day: today,
            ...seen,
            chance: fireChance(
              i,
              today,
              {
                rain: d.precipitation_sum,
                humidity: d.relative_humidity_2m_min,
                maxC: d.temperature_2m_max,
                windKmh: d.wind_speed_10m_max,
              },
              seen,
            ),
          };
        }),
      };
    },
    /** What the stations measured, a few days late. */
    stationReadings: (from: string, to: string) =>
      c.json(
        'station',
        `https://www.ncei.noaa.gov/access/services/data/v1?dataset=daily-summaries&stations=${STATIONS.map(x => x.id).join(',')}&startDate=${from}&endDate=${to}&dataTypes=PRCP,TMAX&format=json&units=metric`,
        720,
        x =>
          (x as any[]).map(r => ({
            station: r.STATION as string,
            day: r.DATE as string,
            rain: r.PRCP === undefined || r.PRCP === '' ? null : Number(r.PRCP),
            max: r.TMAX === undefined || r.TMAX === '' ? null : Number(r.TMAX),
          })),
      ),
    past: (lat: number, lng: number, from: string, to: string) =>
      c.json(
        'archive',
        `https://archive-api.open-meteo.com/v1/archive?latitude=${near(lat)}&longitude=${near(lng)}&start_date=${from}&end_date=${to}&daily=precipitation_sum,temperature_2m_max,temperature_2m_min,wind_gusts_10m_max&${T}`,
        to > day(new Date(now().getTime() - 10 * 86_400_000)) ? 720 : 43_200,
        x => ({ lat: x.latitude as number, lng: x.longitude as number, daily: x.daily as Series }),
      ),
    /** The last 30 days of rain against the same 30 days of each year since 1991: a rank, not a probability. */
    async normal(lat: number, lng: number) {
      const end = new Date(now().getTime() - 6 * 86_400_000),
        to = day(end),
        // Rain only: 35 years of all four quantities took up to 33 s, longer than the 20 s a request may take.
        h: Held<{ daily: Series }> = await c.json(
          'archive',
          `https://archive-api.open-meteo.com/v1/archive?latitude=${near(lat)}&longitude=${near(lng)}&start_date=1991-01-01&end_date=${to}&daily=precipitation_sum&${T}`,
          1440,
          x => ({ daily: x.daily as Series }),
          undefined,
          60_000,
        );
      const d = h.data.daily,
        rain = d.precipitation_sum as (number | null)[],
        at = new Map(d.time.map((t, i) => [t, i]));
      const sum = (last: string) => {
        const i = at.get(last);
        if (i === undefined || i < 29) return null;
        const w = rain.slice(i - 29, i + 1);
        return w.some(v => v == null) ? null : round((w as number[]).reduce((a, b) => a + b, 0));
      };
      const y = end.getUTCFullYear(),
        tail = to.slice(4) === '-02-29' ? '-02-28' : to.slice(4),
        past = Array.from({ length: y - 1991 }, (_, i) => ({
          year: 1991 + i,
          mm: sum(`${1991 + i}${tail}`),
        })).filter((x): x is { year: number; mm: number } => x.mm !== null),
        mm = sum(to),
        v = past.map(p => p.mm).sort((a, b) => a - b);
      const month = Array.from({ length: 12 }, () => ({ mm: 0, years: new Set<string>() }));
      d.time.forEach((t, i) => {
        if (+t.slice(0, 4) < y && rain[i] != null) {
          const m = month[+t.slice(5, 7) - 1];
          m.mm += rain[i]!;
          m.years.add(t.slice(0, 4));
        }
      });
      const top = d.time
          .map((t, i) => ({ day: t, mm: rain[i] ?? 0 }))
          .sort((a, b) => b.mm - a.mm)
          .slice(0, 10),
        median = v.length ? v[Math.floor(v.length / 2)] : null;
      return {
        fetchedAt: h.fetchedAt,
        stale: h.stale,
        data: {
          to,
          last30Mm: mm,
          medianMm: median,
          percentile: mm === null ? null : percentileOf(mm, v),
          years: past.length,
          past,
          monthMm: month.map(m => round(m.years.size ? m.mm / m.years.size : null)),
          wettest: top,
        },
      };
    },
    rivers: () =>
      c.json(
        'river',
        `https://flood-api.open-meteo.com/v1/flood?latitude=${RIVERS.map(r => r[2]).join(',')}&longitude=${RIVERS.map(r => r[3]).join(',')}&daily=river_discharge,river_discharge_max,river_discharge_min&past_days=30&forecast_days=10`,
        360,
        x =>
          (x as any[]).map((r, i) => ({
            river: RIVERS[i][0],
            place: RIVERS[i][1],
            lat: RIVERS[i][2],
            lng: RIVERS[i][3],
            time: r.daily.time as string[],
            flow: (r.daily.river_discharge as (number | null)[]).map(v => round(v, 100)),
            high: (r.daily.river_discharge_max ?? []) as (number | null)[],
          })),
      ),
    /** Metres above the sea, or null when it cannot be read. */
    height: (lat: number, lng: number) => ground(lat, lng),
    sea: (lat = 13.1, lng = 80.5) =>
      c.json(
        'marine',
        `https://marine-api.open-meteo.com/v1/marine?latitude=${near(lat)}&longitude=${near(lng)}&current=wave_height,wave_direction,wave_period,sea_surface_temperature&hourly=sea_level_height_msl&daily=wave_height_max&forecast_days=7&${T}`,
        180,
        x => ({
          time: x.current.time as string,
          waveM: x.current.wave_height as number | null,
          periodS: x.current.wave_period as number | null,
          fromDeg: x.current.wave_direction as number | null,
          seaC: x.current.sea_surface_temperature as number | null,
          days: (x.daily?.time ?? []) as string[],
          highM: (x.daily?.wave_height_max ?? []) as (number | null)[],
          level: topOf(x.hourly?.time ?? [], x.hourly?.sea_level_height_msl ?? []),
        }),
      ),
    /** Heat seen by VIIRS on NOAA-20 and NOAA-21 in the last seven days, inside the box around Tamil Nadu. */
    async fires() {
      const parts = await Promise.allSettled(
        [
          ['noaa-20-viirs-c2', 'J1_VIIRS_C2'],
          ['noaa-21-viirs-c2', 'J2_VIIRS_C2'],
        ].map(([a, b]) =>
          c.text(
            'fire',
            `https://firms.modaps.eosdis.nasa.gov/data/active_fire/${a}/csv/${b}_South_Asia_7d.csv`,
            60,
            parseFires,
          ),
        ),
      );
      const ok = parts
        .filter(p => p.status === 'fulfilled')
        .map(p => (p as PromiseFulfilledResult<Held<Fire[]>>).value);
      if (!ok.length) throw (parts[0] as PromiseRejectedResult).reason;
      return {
        fetchedAt: ok.map(o => o.fetchedAt).sort()[0],
        stale: ok.some(o => o.stale),
        data: ok.flatMap(o => o.data).sort((a, b) => (a.at < b.at ? 1 : -1)),
      };
    },
    quakes: () =>
      c.json(
        'quake',
        `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=1960-01-01&minlatitude=5&maxlatitude=17&minlongitude=74&maxlongitude=95&minmagnitude=4.5&orderby=time&limit=5000`,
        60,
        x =>
          (x.features as any[]).map(f => ({
            id: f.id as string,
            at: new Date(f.properties.time).toISOString(),
            magnitude: f.properties.mag as number,
            place: f.properties.place as string | null,
            lat: f.geometry.coordinates[1] as number,
            lng: f.geometry.coordinates[0] as number,
            depthKm: f.geometry.coordinates[2] as number,
            url: f.properties.url as string,
          })),
      ),
    alerts: () => {
      const to = now(),
        from = new Date(to.getTime() - 365 * 86_400_000);
      return c.json(
        'gdacs',
        `https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC;FL;EQ;DR;WF&fromdate=${day(from)}&todate=${day(to)}&country=India`,
        30,
        x =>
          ((x.features as any[]) ?? [])
            .map(f => {
              const p = f.properties;
              return {
                id: `${p.eventtype}${p.eventid}`,
                kind: p.eventtype as string,
                name: (p.eventname || p.name || p.description) as string,
                level: p.alertlevel as string,
                from: p.fromdate as string,
                to: p.todate as string,
                current: String(p.iscurrent) === 'true',
                country: p.country as string,
                severity: (p.severitydata?.severitytext ?? null) as string | null,
                lat: f.geometry?.coordinates?.[1] as number,
                lng: f.geometry?.coordinates?.[0] as number,
                url: (p.url?.report ?? null) as string | null,
              };
            })
            .sort((a, b) => (a.from < b.from ? 1 : -1)),
      );
    },
  };
  return s;
}
/** The daily file of the Climate Prediction Center: 360 rows from the south, 720 columns from Greenwich, tenths of a millimetre. The nearest square with a value counts, because the sea has none. */
export function readCpc(b: Buffer, places: { id: string; lat: number; lng: number }[]) {
  if (b.length !== 360 * 720 * 8) throw new Error('unexpected_format');
  return places.map(p => {
    let best = { d: Infinity, mm: null as number | null };
    for (let j = Math.floor((p.lat + 90) / 0.5) - 1; j <= Math.floor((p.lat + 90) / 0.5) + 1; j++)
      for (let i = Math.floor(p.lng / 0.5) - 1; i <= Math.floor(p.lng / 0.5) + 1; i++) {
        const v = b.readFloatLE((j * 720 + i) * 4),
          d = (j * 0.5 - 89.75 - p.lat) ** 2 + (i * 0.5 + 0.25 - p.lng) ** 2;
        if (v >= 0 && d < best.d) best = { d, mm: Math.round(v) / 10 };
      }
    return { station: p.id, areaMm: best.mm };
  });
}
export type OpenSources = ReturnType<typeof openSources>;
/** The highest modelled sea level of the coming days, tide included, in metres above the mean sea level. */
const topOf = (time: string[], v: (number | null)[]) =>
  v.reduce<{ at: string; m: number } | null>(
    (a, m, i) => (m != null && (!a || m > a.m) ? { at: time[i], m: Math.round(m * 100) / 100 } : a),
    null,
  );
export interface Fire {
  lat: number;
  lng: number;
  at: string;
  satellite: string;
  confidence: string;
  frpMw: number;
  night: boolean;
}
export function parseFires(csv: string): Fire[] {
  const [head, ...rows] = csv.trim().split(/\r?\n/),
    col = Object.fromEntries(head.split(',').map((h, i) => [h, i]));
  if (col.latitude === undefined || col.acq_date === undefined) throw new Error('unexpected_format');
  return rows
    .map(r => r.split(','))
    .filter(r => {
      const la = +r[col.latitude],
        ln = +r[col.longitude];
      return la >= 8 && la <= 13.6 && ln >= 76.2 && ln <= 80.4;
    })
    .map(r => ({
      lat: +r[col.latitude],
      lng: +r[col.longitude],
      at: `${r[col.acq_date]}T${r[col.acq_time].padStart(4, '0').replace(/(..)(..)/, '$1:$2')}:00Z`,
      satellite:
        ({ N20: 'NOAA-20', N21: 'NOAA-21' } as Record<string, string>)[r[col.satellite]] ?? r[col.satellite],
      confidence: r[col.confidence],
      frpMw: +r[col.frp],
      night: r[col.daynight] === 'N',
    }));
}
