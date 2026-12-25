import type { Held, OpenCache } from './cache.js';
import { RIVERS, TOWNS } from '../../shared/towns.js';
import { heatBand, heatIndexC, percentileOf } from '../../shared/weather.js';

/** Places are rounded to about 5 km before they leave this server, so nobody's exact position is passed on. */
const near = (n: number) => Math.round(n * 20) / 20;
const T = 'timezone=Asia%2FKolkata';
const CUR =
  'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m';
const day = (d: Date) => d.toISOString().slice(0, 10);
const round = (n: number | null | undefined, p = 10) => (n == null ? null : Math.round(n * p) / p);
export interface Series {
  time: string[];
  [k: string]: (number | null)[] | string[];
}

export function openSources(c: OpenCache, now: () => Date = () => new Date()) {
  const current = (x: any) => {
    const h =
      x.temperature_2m == null || x.relative_humidity_2m == null
        ? null
        : heatIndexC(x.temperature_2m, x.relative_humidity_2m);
    return {
      time: x.time as string,
      temperatureC: x.temperature_2m,
      humidityPct: x.relative_humidity_2m,
      feelsLikeC: x.apparent_temperature,
      heatIndexC: h,
      heatBand: h === null ? null : heatBand(h),
      rainMm: x.precipitation,
      code: x.weather_code,
      cloudPct: x.cloud_cover,
      pressureHpa: x.pressure_msl,
      windKmh: x.wind_speed_10m,
      windFromDeg: x.wind_direction_10m,
      gustKmh: x.wind_gusts_10m,
    };
  };
  const s = {
    weather: (lat: number, lng: number) =>
      c.json(
        'weather',
        `https://api.open-meteo.com/v1/forecast?latitude=${near(lat)}&longitude=${near(lng)}&current=${CUR}&hourly=temperature_2m,relative_humidity_2m,precipitation,precipitation_probability,wind_speed_10m,wind_gusts_10m,pressure_msl&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max,wind_direction_10m_dominant&past_days=2&forecast_days=7&${T}`,
        30,
        x => ({
          lat: x.latitude as number,
          lng: x.longitude as number,
          elevationM: x.elevation as number,
          current: current(x.current),
          hourly: x.hourly as Series,
          daily: x.daily as Series,
        }),
      ),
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
    /** Current model values and the next three days of rain at the 38 district head towns, in one request. */
    state: () =>
      c.json(
        'weather',
        `https://api.open-meteo.com/v1/forecast?latitude=${TOWNS.map(t => t[1]).join(',')}&longitude=${TOWNS.map(t => t[2]).join(',')}&current=${CUR}&daily=precipitation_sum,temperature_2m_max,wind_gusts_10m_max&forecast_days=3&${T}`,
        60,
        x =>
          (x as any[]).map((r, i) => ({
            name: TOWNS[i][0],
            lat: TOWNS[i][1],
            lng: TOWNS[i][2],
            ...current(r.current),
            days: (r.daily.time as string[]).map((t, k) => ({
              day: t,
              rainMm: r.daily.precipitation_sum[k] as number | null,
              maxC: r.daily.temperature_2m_max[k] as number | null,
              gustKmh: r.daily.wind_gusts_10m_max[k] as number | null,
            })),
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
        h: Held<{ daily: Series }> = await s.past(lat, lng, '1991-01-01', to);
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
    sea: () =>
      c.json(
        'marine',
        `https://marine-api.open-meteo.com/v1/marine?latitude=13.1&longitude=80.5&current=wave_height,wave_direction,wave_period,sea_surface_temperature&${T}`,
        180,
        x => ({
          time: x.current.time as string,
          waveM: x.current.wave_height as number | null,
          periodS: x.current.wave_period as number | null,
          fromDeg: x.current.wave_direction as number | null,
          seaC: x.current.sea_surface_temperature as number | null,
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
export type OpenSources = ReturnType<typeof openSources>;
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
