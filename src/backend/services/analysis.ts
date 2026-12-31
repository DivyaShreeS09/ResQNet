import type { OpenSources } from '../open/sources.js';
import type { Queryable } from '../db.js';
import type { RoutingProvider } from './routing.js';
import {
  collectFacts,
  evidenceSchema,
  EVIDENCE_SYSTEM,
  groundStatements,
  selectFacts,
  type Fact,
} from './evidence.js';
import { indiaHour, SKILL } from '../../shared/outlook.js';
import type { RainDay } from '../../shared/chances.js';
import { runStructured, sanitizeUntrusted, type AiProvider } from './ai.js';
import { needOf } from '../../shared/emergency.js';
import { matchEvents } from './match.js';
import { NOT_A_HOSPITAL, NOT_EMERGENCY, cellAt, metres, nearArea } from '../../shared/places.js';
import {
  BEDS,
  betweenTowns,
  choose,
  NOTICE,
  notices,
  placeNamed,
  read,
  PAST,
  relevance,
  tidy,
  together,
  unanswered,
  DAM,
  PREPARE,
  TRUST,
  WANT,
  BLOCKED,
  FIRES,
} from './question.js';
import { MISSED } from '../../shared/notices.js';
import type { TwinData, PastEvent } from '../../shared/simulation.js';
import {
  fill,
  type AgentRun,
  type Analyst,
  type AnalysisEvent,
  type Finding,
  type Tool,
  type Verdict,
} from '../../shared/agents.js';

export interface AnalysisDeps {
  open: OpenSources | null;
  service: <T>(f: (q: Queryable) => Promise<T>) => Promise<T>;
  caller: <T>(f: (q: Queryable) => Promise<T>) => Promise<T>;
  routing: RoutingProvider | null;
  twin: TwinData | null;
  now: () => Date;
  may: { reports: boolean; stock: boolean; hydrology: boolean; intel: boolean };
}
export interface Ask {
  question: string;
  lat: number;
  lng: number;
  name: string;
}
const r1 = (n: number) => Math.round(n * 10) / 10;
const TOOL_MS = 9000; // a person in trouble must not wait for a slow source; its answer is kept for the next question
class Bench {
  // one agent's tools and findings; a tool that fails leaves a gap, never a guess
  tools: Tool[] = [];
  findings: Finding[] = [];
  gaps: string[] = [];
  constructor(
    public agent: Analyst,
    private id: () => string,
  ) {}
  next() {
    return this.id();
  }
  async use<T>(name: string, f: () => Promise<T>): Promise<T | null> {
    const t = performance.now();
    try {
      const x = await Promise.race([
        f(),
        new Promise<never>((_, no) => {
          setTimeout(() => no({ reason: 'timeout' }), TOOL_MS).unref();
        }),
      ]);
      this.tools.push({ name, ok: true, ms: Math.round(performance.now() - t), note: null });
      return x;
    } catch (e) {
      this.tools.push({
        name,
        ok: false,
        ms: Math.round(performance.now() - t),
        note: String((e as { reason?: string }).reason ?? 'failed').slice(0, 60),
      });
      return null;
    }
  }
  say(
    k: string,
    v: (string | number)[],
    source: string,
    nature: Finding['nature'],
    o: { at?: string | null; url?: string | null; weight?: number } = {},
  ) {
    this.findings.push({
      id: this.id(),
      agent: this.agent,
      k,
      v,
      source,
      nature,
      at: o.at ?? null,
      url: o.url ?? null,
      weight: o.weight ?? 1,
    });
  }
}
const OSM = 'OpenStreetMap contributors';
/** Hazards with no records here. Saying so is the answer. */
const NONE: [RegExp, string][] = [
  [
    /landslide|land ?slip|mudslide|slope|நிலச்சரிவு|भूस्खलन|ഉരുൾപൊട്ട/i,
    'ResQNet holds no records of landslides. The Geological Survey of India keeps the national landslide maps.',
  ],
  [/lightning|மின்னல்/i, 'ResQNet holds no records of lightning strikes.'],
  [
    /chemical|industrial|toxic|refinery|nuclear/i,
    'ResQNet holds no records of industrial or chemical accidents.',
  ],
  [/erosion/i, 'ResQNet holds no records of coastal erosion.'],
  [/storm surge|surge height/i, 'ResQNet holds no records of storm surge heights.'],
  [/epidemic|cholera|dengue|disease|outbreak/i, 'ResQNet holds no records of disease outbreaks.'],
  [
    /drought|வறட்சி/i,
    'ResQNet holds no records of declared droughts. The weather agent shows how dry the last 30 days were.',
  ],
];
/** Everyday words that are also storm names in the lists. */
const NOT_STORM = new Set(
  'unnamed the and are was did has how what when here this that near rain wind road will can people water flood storm cyclone relief hospital centre there with from have your any past place sea river helen not named'.split(
    ' ',
  ),
);
const STORM_TA: Record<string, string> = {
  கஜா: 'gaja',
  ஓகி: 'ockhi',
  ஒக்கி: 'ockhi',
  நிவர்: 'nivar',
  புரெவி: 'burevi',
  வர்தா: 'vardah',
  மிக்ஜாம்: 'michaung',
  பெஞ்சல்: 'fengal',
  ஃபெங்கல்: 'fengal',
  தானே: 'thane',
};
const STORM = /cyclone|storm|புயல்|puyal|तूफ़?ान/,
  TOMORROW = /tomorrow|நாளை|\bnaa?lai|कल\b/;
type Work = (b: Bench, a: Ask, d: AnalysisDeps, m: Memo) => Promise<void>;
export interface Memo {
  /** Heavy rain from three models: the strongest signal of the next five days. */
  wet?: { signal: RainDay['signal']; day: string; id: string };
  gust?: { kmh: number; id: string };
  hot?: { c: number; id: string };
  rain24?: { mm: number; id: string };
  rank?: { p: number; id: string };
  low?: { id: string };
  reportsFlood?: { n: number; id: string };
  mapHosp?: { n: number; id: string };
  listHosp?: { n: number; id: string };
  gdacs?: { id: string; name: string };
  weatherAt?: string;
  stale?: boolean;
}
const WORK: Record<Exclude<Analyst, 'check'>, Work> = {
  async weather(b, a, d, m) {
    const q = tidy(a.question.toLowerCase());
    if (!d.open) {
      b.gaps.push('Open weather sources are switched off on this server.');
      return;
    }
    const o = d.open;
    const [w, n, al, three] = await Promise.all([
      b.use('weather model', () => o.weather(a.lat, a.lng)),
      b.use('rain of earlier years', () => o.normal(a.lat, a.lng)),
      b.use('international alerts', () => o.alerts()),
      b.use('rain of three models', () => o.rain(a.lat, a.lng)),
    ]);
    if (DAM.test(q))
      b.say(
        'Water level and gates of dams: not known. No dam report reaches ResQNet. Ask the district control room on 1077, and stay off the river bed below a dam.',
        [],
        'ResQNet source list',
        'record',
        { weight: 20 },
      );
    if (TRUST.test(q))
      b.say(
        'How far to trust it: a computer forecast, tested on past days only. One day ahead the highest temperature was wrong by {0}°C on average, and {1} of {2} days of heavy rain were caught, with {3} false alarms.',
        [1.2, 18, 27, 40],
        'ResQNet test on October 2025 to December 2026',
        'computed',
        { weight: 20 },
      );
    const seenNow = b.use('airport measurement', () => o.observed(a.lat, a.lng)),
      wet = three?.data.reduce<RainDay | null>((x, y) => (!x || y.chance > x.chance ? y : x), null);
    if (wet && three) {
      b.say(
        'Three weather models together give {0}% as the highest chance of 64.5 mm or more in the next 5 days, on {1}.',
        [r1(100 * wet.chance), wet.day],
        'ECMWF, NOAA and DWD models via Open-Meteo, chance worked out by ResQNet',
        'computed',
        { at: three.fetchedAt, weight: 3 },
      );
      m.wet = { signal: wet.signal, day: wet.day, id: b.findings.at(-1)!.id };
    }
    if (w) {
      const c = w.data.current,
        h = w.data.hourly,
        i = h.time.findIndex(t => t >= indiaHour()),
        // An older copy is dated in the sentence itself, so no reader can take it for the present.
        older = w.stale || Date.now() - Date.parse(w.fetchedAt) > 3 * 3_600_000,
        sum = (k: number) =>
          r1(
            (h.precipitation as (number | null)[]).slice(i, i + k).reduce<number>((x, y) => x + (y ?? 0), 0),
          ),
        S = 'Open-Meteo forecast model';
      m.weatherAt = w.fetchedAt;
      m.stale = w.stale;
      b.say(
        older
          ? 'An older saved forecast, for {0}: {1}°C, humidity {2}%, wind {3} km/h. This is not the present weather.'
          : 'Now, by the model: {0}°C, humidity {1}%, wind {2} km/h, rain {3} mm in the last 15 minutes.',
        older
          ? [c.time.replace('T', ' '), c.temperatureC, c.humidityPct, Math.round(c.windKmh)]
          : [c.temperatureC, c.humidityPct, Math.round(c.windKmh), c.rainMm],
        S,
        'model',
        { at: c.time },
      );
      b.say(
        'The model expects {0} mm of rain in 24 hours and {1} mm in 72 hours.',
        [sum(24), sum(72)],
        S,
        'model',
        { at: w.fetchedAt, weight: 3 },
      );
      m.rain24 = { mm: sum(24), id: b.findings.at(-1)!.id };
      const ahead = TOMORROW.test(q),
        dd = w.data.daily,
        k = dd.time.indexOf(
          new Date(Date.now() + (ahead ? 29.5 : 5.5) * 3_600_000).toISOString().slice(0, 10),
        ),
        lo = dd.temperature_2m_min?.[k],
        hi = dd.temperature_2m_max?.[k],
        mm = dd.precipitation_sum?.[k];
      if (lo != null && hi != null && mm != null)
        b.say(
          ahead
            ? 'Tomorrow, {0}, by the model: {1} to {2}°C and {3} mm of rain.'
            : 'Today, {0}, by the model: {1} to {2}°C and {3} mm of rain.',
          [dd.time[k], Math.round(lo), Math.round(hi), r1(mm)],
          S,
          'model',
          { at: w.fetchedAt, weight: ahead || /weather|வானிலை|vaanilai|मौसम|mausam/.test(q) ? 7 : 3 },
        );
      if (/thunder|lightning|மின்னல்|minnal/i.test(q) && dd.weather_code) {
        const on = dd.time.find((x, j) => j >= Math.max(0, k) && (dd.weather_code?.[j] ?? 0) >= 95);
        b.say(
          on
            ? 'The weather model shows thunder here on {0}. When lightning is near, stay inside and away from trees and open water.'
            : 'The weather model shows no thunder here up to {0}. A single storm can still form without being seen by the model.',
          [on ?? dd.time.at(-1)!],
          S,
          'model',
          { at: w.fetchedAt, weight: 5 },
        );
      }
      const g = Math.max(...(h.wind_gusts_10m as (number | null)[]).slice(i, i + 48).map(x => x ?? 0));
      b.say('Strongest gust expected in 48 hours: {0} km/h.', [Math.round(g)], S, 'model', {
        at: w.fetchedAt,
        weight: g > 60 ? 3 : 1,
      });
      m.gust = { kmh: g, id: b.findings.at(-1)!.id };
      if (!older && c.heatIndexC !== null && c.heatIndexC >= 32) {
        b.say(
          'The heat index is {0}°C now. Long work outside can cause heat exhaustion.',
          [c.heatIndexC],
          'Rothfusz equation on Open-Meteo values',
          'computed',
          { at: c.time, weight: 2 },
        );
        m.hot = { c: c.heatIndexC, id: b.findings.at(-1)!.id };
      }
    } else {
      b.gaps.push('No current weather could be read.');
      // NOAA's model is read from its own server, for the square that holds the place itself. Another town never stands in.
      const own = await b.use('NOAA forecast for this place', () => o.local(a.lat, a.lng)),
        days = own?.data.days.slice(0, 3) ?? [];
      if (own && days.length) {
        const f = own.data,
          wettest = days.reduce((x, y) => (y.rainMm > x.rainMm ? y : x)),
          warm = days.flatMap(x => x.maxC ?? []);
        b.say(
          'By the NOAA model run of {0}, for the square of about 28 km around this place: up to {1} mm of rain in the 24 hours to 08:30 on {2}, the wettest of the {3} days still ahead. This is a forecast, not the present weather.',
          [f.runOn, wettest.rainMm, wettest.day, days.length],
          'NOAA GFS model',
          'model',
          { at: own.fetchedAt, weight: 3 },
        );
        if (warm.length)
          b.say(
            f.corrected
              ? 'Highest temperature in these days: about {0}°C, corrected for the height of this place, {1} m. In our test at three hill stations this was usually wrong by 1.5 to 2°C.'
              : 'Highest temperature in these days: about {0}°C.',
            f.corrected ? [Math.round(Math.max(...warm)), f.groundM!] : [Math.round(Math.max(...warm))],
            'NOAA GFS model',
            f.corrected ? 'computed' : 'model',
            { at: own.fetchedAt, weight: 3 },
          );
      } else
        b.gaps.push(
          'No forecast for this place could be read. A forecast for another town is not used instead.',
        );
    }
    const seen = await seenNow;
    if (seen?.data)
      b.say(
        'Measured at {0} airport, {1} km away: {2}°C.',
        [seen.data.station, seen.data.km, seen.data.tempC],
        'Airport weather report, passed on by NOAA',
        'record',
        { at: seen.data.at, weight: 3 },
      );
    if (/drought|dry|soil|crop|farm|வறட்சி|பயிர்|varatchi|payir/i.test(a.question)) {
      const g = await b.use('soil moisture', () => o.soil(a.lat, a.lng));
      if (g)
        b.say(
          'Soil in the week to {0}: wetter than in {1}% of the same weeks of {2} earlier years, by a NASA model. It does not see wells, reservoirs or irrigation.',
          [g.data.to, g.data.percentile, g.data.years],
          'NASA POWER soil moisture',
          'model',
          { at: g.data.to, weight: 4 },
        );
    }
    if (n?.data.last30Mm != null && n.data.percentile != null) {
      b.say(
        'Last 30 days to {0}: {1} mm of rain. Of {2} earlier years, {3}% were drier in the same days.',
        [n.data.to, n.data.last30Mm, n.data.years, n.data.percentile],
        'ERA5 reanalysis via Open-Meteo',
        'model',
        { at: n.data.to, weight: 2 },
      );
      m.rank = { p: n.data.percentile, id: b.findings.at(-1)!.id };
    } else b.gaps.push('The rain of earlier years could not be read, so this month cannot be compared.');
    if (/\bair\b|pollut|smog|breath|dust|smoke/i.test(a.question)) {
      const q = await b.use('air quality model', () => o.air(a.lat, a.lng));
      if (q?.data.pm25 != null)
        b.say(
          'Fine dust in the air by the model: {0} µg/m³ now. The World Health Organization advises no more than 15 on average over a day.',
          [r1(q.data.pm25)],
          'CAMS via Open-Meteo',
          'model',
          { at: q.data.time, weight: 3 },
        );
    }
    if (/(?<!above (the )?)\bsea\b(?! level)|(?<!heat ?)\bwaves?\b|கடல்|அலை|\bkadal\b/i.test(q)) {
      const s = await b.use('wave model', () => o.sea(a.lat, a.lng)),
        top = s?.data.highM.reduce<number>((x, y, j, all) => ((y ?? -1) > (all[x] ?? -1) ? j : x), 0) ?? 0;
      if (s?.data.waveM != null && s.data.highM[top] != null)
        b.say(
          'Waves at sea near here, by the model: {0} m at {1}, at most {2} m on {3}. Before going to sea, read the INCOIS warnings.',
          [r1(s.data.waveM), s.data.time.replace('T', ' '), r1(s.data.highM[top]!), s.data.days[top]],
          'Open-Meteo wave model',
          'model',
          { at: s.fetchedAt, weight: 6 },
        );
      else if (s)
        b.say(
          'This place is not by the sea, so there are no wave figures for it.',
          [],
          'Open-Meteo wave model',
          'model',
          {
            at: s.fetchedAt,
            weight: 6,
          },
        );
    }
    if (FIRES.test(q)) {
      const f = await b.use('fires seen by satellite', () => o.fires()),
        close = f?.data.filter(x => metres(a.lat, a.lng, x.lat, x.lng) <= 25_000);
      if (f && close)
        b.say(
          close.length
            ? 'Satellites saw heat at {0} points within 25 km in the last 7 days, the newest on {1}. It can be a fire, crop burning or a factory.'
            : 'Satellites saw no heat within 25 km in the last 7 days. Small fires and fires under cloud are missed.',
          close.length ? [close.length, close[0].at.slice(0, 10)] : [],
          'NASA (VIIRS satellite sensor)',
          'satellite',
          { at: f.fetchedAt, weight: 6 },
        );
    }
    const cur = al?.data.filter(x => x.current) ?? [];
    if (al && STORM.test(q) && !PAST.test(q) && !cur.some(x => x.kind === 'TC'))
      b.say(
        'No cyclone near India is on the international list now. New ones can form within days: IMD gives the official cyclone warnings.',
        [],
        'GDACS',
        'record',
        { at: al.fetchedAt, weight: 8 },
      );
    if (cur.length) {
      b.say(
        'An international system lists a current event for India: {0} ({1}).',
        [cur[0].name, cur[0].level],
        'GDACS',
        'record',
        { at: cur[0].from, url: cur[0].url, weight: STORM.test(q) ? 18 : 3 },
      );
      m.gdacs = { id: b.findings.at(-1)!.id, name: cur[0].name };
    }
    if (
      /\briver|flow|cauvery|kaveri|kaaveri|vaigai|palar|adyar|thamirabarani|ponnaiyar|ஆறு|ஆற்ற|காவிரி|aathula/i.test(
        q,
      )
    ) {
      const all = await b.use('river flow model', () => o.rivers()),
        r = all?.data
          .map(x => ({ ...x, km: Math.round(metres(a.lat, a.lng, x.lat, x.lng) / 1000) }))
          .sort((x, y) => x.km - y.km)[0],
        k = r?.time.indexOf(new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10)) ?? -1;
      if (all && r && r.km <= 40 && r.flow[k] != null)
        b.say(
          'River {0} at {1}, {2} km away: about {3} m³ of water a second today, by a flood model. It is not a gauge reading and does not know what dams release.',
          [r.river, r.place, r.km, r.flow[k]!],
          'GloFAS via Open-Meteo',
          'model',
          { at: all.fetchedAt, weight: 5 },
        );
      else if (all)
        b.say(
          'No river point of the flood model lies within 40 km of here.',
          [],
          'GloFAS via Open-Meteo',
          'model',
          { weight: 3 },
        );
    }
    if (d.may.hydrology) {
      const g = await b.use('river gauge records', () =>
        d.service(
          async q =>
            (
              await q.query(
                `SELECT s.name, round(ST_Distance(s.location::geography, ST_SetSRID(ST_MakePoint($1,$2),4326)::geography)/1000)::int km, o.value, o.observed_local::text t FROM hydro_stations s JOIN LATERAL (SELECT value, observed_local FROM hydro_observations WHERE station_id=s.id ORDER BY observed_local DESC LIMIT 1) o ON true WHERE s.quantity='river_water_level_m' ORDER BY s.location <-> ST_SetSRID(ST_MakePoint($1,$2),4326) LIMIT 1`,
                [a.lng, a.lat],
              )
            ).rows[0],
        ),
      );
      // a gauge farther away measures another river
      if (g && g.km <= 30)
        b.say(
          'Nearest river gauge on record: {0}, {1} km away. Its newest held reading is {2} m on {3}. It is unapproved and has no danger level.',
          [g.name, g.km, g.value, String(g.t).slice(0, 10)],
          'National Water Data Portal (validation copy)',
          'record',
          { at: String(g.t).slice(0, 10), weight: 2 },
        );
    }
    b.gaps.push('No live river or rain gauge is connected.');
  },
  async place(b, a, d, m) {
    const p = [a.lng, a.lat],
      rows = await b.use('street map', () =>
        d.service(
          async q =>
            (
              await q.query(
                `SELECT DISTINCT ON (kind) kind, name, round(ST_Distance(location::geography, ST_SetSRID(ST_MakePoint($1,$2),4326)::geography))::int m FROM (SELECT kind, name, location FROM osm_places WHERE kind = ANY('{hospital,pharmacy,police,fire_station}') AND NOT (kind='hospital' AND coalesce(name,'') ~* '${NOT_A_HOSPITAL}') AND NOT (kind='hospital' AND (coalesce(care,'') IN ('special','basic') OR name ~* '${NOT_EMERGENCY}')) AND ST_DWithin(location, ST_SetSRID(ST_MakePoint($1,$2),4326), 0.25)) x ORDER BY kind, m`,
                p,
              )
            ).rows as { kind: string; name: string; m: number }[],
        ),
      );
    const NAME: Record<string, string> = {
      hospital: 'Nearest mapped hospital: {0}, {1} km in a straight line.',
      pharmacy: 'Nearest mapped pharmacy: {0}, {1} km in a straight line.',
      police: 'Nearest mapped police station: {0}, {1} km in a straight line.',
      fire_station: 'Nearest mapped fire station: {0}, {1} km in a straight line.',
    };
    if (rows)
      for (const k of ['hospital', 'pharmacy', 'police', 'fire_station']) {
        const x = rows.find(r => r.kind === k);
        if (x) b.say(NAME[k], [x.name, r1(x.m / 1000)], OSM, 'map', { weight: k === 'hospital' ? 2 : 1 });
        if (x && k === 'hospital')
          b.gaps.push(
            'No official list says which hospitals take emergencies; the map marks only some. Phone 108 or 112 first.',
          );
        if (!x) b.gaps.push('Not every kind of help is on the volunteer map near here.');
      }
    const MISSING: [string, RegExp, string][] = [
      [
        'fire_station',
        /fire ?(station|brigade|service|engine)|தீயணைப்பு/i,
        'No fire station is on the volunteer map within about 25 km. There may still be one. For a fire call 101.',
      ],
      [
        'police',
        /police|காவல்|पुलिस|పోలీసు|പോലീസ്|ಪೊಲೀಸ್/i,
        'No police station is on the volunteer map within about 25 km. There may still be one. For the police call 100 or 112.',
      ],
      [
        'pharmacy',
        /pharmac|chemist|medicine|மருந்த|marun(th|dh|t|d)u|दवा|మందుల/i,
        'No pharmacy is on the volunteer map within about 25 km. There may still be one.',
      ],
    ];
    if (rows)
      for (const [k, asked, say] of MISSING)
        if (asked.test(a.question) && !rows.some(r => r.kind === k))
          b.say(say, [], OSM, 'map', { weight: 8 });
    if (BEDS.test(a.question))
      b.say(
        'Free hospital beds: not known. No live bed count reaches ResQNet, so this is not a count of zero. Phone the hospital, or 108 for an ambulance.',
        [],
        'ResQNet facility list',
        'staff',
        { weight: 15 },
      );
    const cared = await b.use('hospitals marked for emergencies', () =>
      d.service(
        async q =>
          (
            await q.query(
              `SELECT DISTINCT ON (care) care, name, round(ST_Distance(location::geography, ST_SetSRID(ST_MakePoint($1,$2),4326)::geography))::int m FROM osm_places WHERE kind='hospital' AND care IN ('emergency','public') AND name !~* '${NOT_EMERGENCY}' AND NOT (kind='hospital' AND coalesce(name,'') ~* '${NOT_A_HOSPITAL}') AND ST_DWithin(location, ST_SetSRID(ST_MakePoint($1,$2),4326), 0.45) ORDER BY care, m`,
              p,
            )
          ).rows as { care: 'emergency' | 'public'; name: string; m: number }[],
      ),
    );
    const CARED = {
      emergency:
        'Nearest hospital that volunteers marked as taking emergencies: {0}, {1} km in a straight line.',
      public: 'Nearest mapped government hospital: {0}, {1} km in a straight line.',
    };
    for (const x of (cared ?? []).sort((x, y) => x.m - y.m))
      b.findings.push({
        id: b.next(),
        agent: 'place',
        k: CARED[x.care],
        v: [x.name, r1(x.m / 1000)],
        source: OSM,
        nature: 'map',
        at: null,
        url: null,
        weight: 4,
      });
    const cnt = await b.use('count of hospitals', () =>
      d.service(
        async q =>
          (
            await q.query(
              `SELECT count(*) FILTER (WHERE kind='hospital')::int h, count(*) FILTER (WHERE kind='school')::int s FROM osm_places WHERE kind IN ('hospital','school') AND NOT (kind='hospital' AND coalesce(name,'') ~* '${NOT_A_HOSPITAL}') AND ST_DWithin(location, ST_SetSRID(ST_MakePoint($1,$2),4326), 0.045)`,
              p,
            )
          ).rows[0],
      ),
    );
    if (cnt) {
      b.say('Mapped within about 5 km: {0} hospitals and {1} schools.', [cnt.h, cnt.s], OSM, 'map');
      m.mapHosp = { n: cnt.h, id: b.findings.at(-1)!.id };
    }
    const t = d.twin,
      c = t ? cellAt(t, a.lat, a.lng) : -1;
    if (
      !(t && c >= 0) &&
      d.open &&
      /height|elevation|\bsteep|high is|above (the )?sea|உயரம்/i.test(a.question)
    ) {
      const high = await b.use('ground height', () => d.open!.height(a.lat, a.lng));
      if (high != null)
        b.say(
          'The ground here is about {0} m above the sea. How steep it is around has not been worked out for this place.',
          [high],
          'Copernicus GLO-90 elevation',
          'computed',
          { weight: 3 },
        );
      else
        b.say(
          'How high this place is above the sea could not be read just now.',
          [],
          'Copernicus GLO-90 elevation',
          'computed',
          {
            weight: 3,
          },
        );
    }
    if (t && c >= 0) {
      const R = Math.round(1000 / (t.stepDeg * 111_195));
      let lower = 0,
        all = 0;
      for (let y = -R; y <= R; y++)
        for (let x = -R; x <= R; x++) {
          const i = c + y * t.width + x;
          if (x * x + y * y > R * R || i < 0 || i >= t.grid.length) continue;
          all++;
          if (t.grid[i] < t.grid[c]) lower++;
        }
      const pc = Math.round((100 * lower) / all);
      b.tools.push({ name: 'terrain', ok: true, ms: 0, note: null });
      b.say(
        'The ground here is about {0} m above the sea. {1}% of the ground within 1 km is lower.',
        [r1(t.grid[c] / 10), pc],
        'Copernicus GLO-30 elevation',
        'computed',
        { weight: pc < 25 ? 3 : 1 },
      );
      if (pc < 25) m.low = { id: b.findings.at(-1)!.id };
      const r = t.radar2015;
      if (r) {
        let wet = 0,
          n = 0;
        const k = Math.round(1000 / (r.stepDeg * 111_195)),
          y0 = Math.floor((t.north - a.lat) / r.stepDeg),
          x0 = Math.floor((a.lng - t.west) / r.stepDeg);
        for (let y = -k; y <= k; y++)
          for (let x = -k; x <= k; x++) {
            const yy = y0 + y,
              xx = x0 + x;
            if (yy < 0 || xx < 0 || yy >= r.height || xx >= r.width) continue;
            n++;
            if (r.mask[yy * r.width + xx]) wet++;
          }
        if (n)
          b.say(
            'In November and December 2015 radar saw new open water on {0}% of the ground within about 1 km. It misses water between buildings.',
            [r1((100 * wet) / n)],
            'Sentinel-1, processed by ResQNet',
            'satellite',
            { at: '2015-12', weight: 2 },
          );
      }
    } else b.gaps.push('Ground heights are held only for the Chennai area.');
  },
  async network(b, a, d) {
    if (BLOCKED.test(a.question))
      b.say(
        'Road closures and blocks now: not known. No live list reaches ResQNet. Phone 1077, the district control room, or the police on 100.',
        [],
        'ResQNet',
        'staff',
        { weight: 15 },
      );
    const r = await b.use('street map', () =>
      d.service(
        async q =>
          (
            await q.query(
              `SELECT kind, count(*)::int n, (array_agg(name ORDER BY location <-> ST_SetSRID(ST_MakePoint($1,$2),4326)))[1] AS name FROM osm_places WHERE kind = ANY('{power,waterworks,telecom,bridge,rail}') AND ST_DWithin(location, ST_SetSRID(ST_MakePoint($1,$2),4326), 0.045) GROUP BY 1`,
              [a.lng, a.lat],
            )
          ).rows as { kind: string; n: number; name: string }[],
      ),
    );
    if (r) {
      const n = (k: string) => r.find(x => x.kind === k)?.n ?? 0;
      b.say(
        'Mapped within about 5 km: {0} power sites, {1} water works, {2} telephone sites, {3} named bridges and {4} railway or metro stations.',
        [n('power'), n('waterworks'), n('telecom'), n('bridge'), n('rail')],
        OSM,
        'map',
      );
    }
    const h = await b.use('nearest hospitals', () =>
      d.service(
        async q =>
          (
            await q.query(
              `SELECT name, lat, lng FROM (SELECT name, care, ST_Y(location) lat, ST_X(location) lng, row_number() OVER (ORDER BY location <-> ST_SetSRID(ST_MakePoint($1,$2),4326)) n, row_number() OVER (PARTITION BY care ORDER BY location <-> ST_SetSRID(ST_MakePoint($1,$2),4326)) k FROM osm_places WHERE kind='hospital' AND coalesce(care,'') NOT IN ('special','basic') AND name !~* '${NOT_EMERGENCY}' AND NOT (kind='hospital' AND coalesce(name,'') ~* '${NOT_A_HOSPITAL}') AND ST_DWithin(location, ST_SetSRID(ST_MakePoint($1,$2),4326), 0.25)) x WHERE (care IN ('emergency','public') AND k <= 2) OR n = 1 ORDER BY n LIMIT 5`,
              [a.lng, a.lat],
            )
          ).rows as { name: string; lat: number; lng: number }[],
      ),
    );
    if (d.routing?.plan && h?.length) {
      const go = await b.use('street routing', () =>
        Promise.all(
          h.map(async x => ({ x, p: await d.routing!.plan!([a.lat, a.lng], [x.lat, x.lng], [], 'auto') })),
        ),
      );
      const ok =
        go
          ?.filter(g => g.p?.options.length)
          .sort((x, y) => x.p!.options[0].durationS - y.p!.options[0].durationS) ?? [];
      if (ok[0]) {
        const o = ok[0].p!.options[0],
          alt = ok[0].p!.options.length;
        b.say(
          'Quickest of the nearest hospitals by road: {0}, {1} km, about {2} min without traffic. Flooding and closures are not known.',
          [ok[0].x.name, r1(o.distanceM / 1000), Math.max(1, Math.round(o.durationS / 60))],
          'Valhalla on OpenStreetMap',
          'computed',
          { weight: 3 },
        );
        if (alt === 1)
          b.say(
            'Only one way there was found by the route engine.',
            [],
            'Valhalla on OpenStreetMap',
            'computed',
            { weight: 2 },
          );
      }
    } else if (!d.routing) b.gaps.push('No route engine is running.');
    b.gaps.push('No live road closures, power cuts or traffic are connected.');
  },
  async history(b, a, d) {
    b.gaps.push('Records of past events are incomplete, above all before 1990.');
    const ev = await b.use('past events', () =>
      d.service(
        async q =>
          (
            await q.query(
              `SELECT e.slug, e.name, e.starts_on::text AS "startsOn", e.ends_on::text AS "endsOn", e.hazards, e.areas, e.facts, e.uncertainty, (SELECT string_agg(organisation, '; ') FROM hazard_event_references r WHERE r.event_id = e.id) AS source FROM hazard_events e`,
            )
          ).rows as PastEvent[],
      ),
    );
    const q = tidy(a.question.toLowerCase()),
      hazards = [
        (STORM.test(q) || /wind/.test(q)) && 'cyclone',
        /flood|water|வெள்ள/.test(q) && 'urban_flood',
        /flood|rain|மழை|வெள்ள/.test(q) && 'heavy_rain',
        /tsunami|சுனாமி/.test(q) && 'tsunami',
        /quake|நிலநடு/.test(q) && 'earthquake',
      ].filter((x): x is string => Boolean(x)),
      year = /(19|20)\d\d/.exec(q)?.[0];
    const stormOf = (x: PastEvent) => /cyclone (\w+)/i.exec(x.name)?.[1].toLowerCase() ?? '',
      words = [
        ...new Set([
          ...(q.match(/[a-z]{3,}/g) ?? []),
          ...Object.entries(STORM_TA)
            .filter(([k]) => q.includes(k))
            .map(([, v]) => v),
        ]),
      ].map(w => (w === 'okhi' ? 'ockhi' : w)),
      byName = (ev ?? []).filter(x => stormOf(x) && words.includes(stormOf(x)));
    if (ev) {
      const ms = matchEvents(
          {
            hazards: hazards.length ? hazards : ['urban_flood', 'heavy_rain', 'cyclone'],
            month: d.now().getMonth() + 1,
            windKmh: null,
            area: '',
          },
          ev.filter(x => nearArea(x.areas, a.lat, a.lng)),
        ),
        list = year
          ? ev.filter(x => x.startsOn.startsWith(year) || x.endsOn.startsWith(year)).slice(0, 2)
          : byName.length
            ? byName.slice(0, 2)
            : ms.slice(0, 2);
      for (const x of list) {
        b.say(
          'Past event: {0}, {1} to {2}. {3}',
          [x.name, x.startsOn, x.endsOn, x.facts[0]?.statement ?? ''],
          x.source ?? 'cited public documents',
          'record',
          { at: x.startsOn, weight: year || byName.length ? 5 : 2 },
        );
        if (year || byName.length)
          for (const f of x.facts.slice(1, 4))
            b.say('{0}: {1}', [x.name, f.statement], x.source ?? 'cited public documents', 'record', {
              at: x.startsOn,
              weight: 3,
            });
      }
      if (!list.length)
        b.say(
          year || byName.length
            ? 'No written-up past event matches this question.'
            : 'No written-up past event of this kind names a place within 60 km of here.',
          [],
          'ResQNet event records',
          'record',
          { weight: PAST.test(q) || /happen/.test(q) ? 12 : 1 },
        );
    }
    const own = words.filter(w => !NOT_STORM.has(w)).map(w => w.toUpperCase()),
      tr = own.length
        ? await b.use('storm by name', () =>
            d.service(
              async c =>
                (
                  await c.query(
                    `SELECT max(properties->>'name') AS name, min(observed_on)::text a, max(observed_on)::text b, max(greatest((properties->>'windNewDelhiKt')::float, (properties->>'windUsaKt')::float)) AS kt, round(min(ST_Distance(location::geography, ST_SetSRID(ST_MakePoint($1,$2),4326)::geography))/1000)::int km FROM hazard_records WHERE kind='cyclone_position' AND observed_on > '1960-01-01' AND upper(properties->>'name') = ANY($3) GROUP BY properties->>'sid' HAVING min(ST_Distance(location::geography, ST_SetSRID(ST_MakePoint($1,$2),4326)::geography)) < 1500000 ORDER BY 2 DESC LIMIT 2`,
                    [a.lng, a.lat, own],
                  )
                ).rows as { name: string; a: string; b: string; kt: number | null; km: number }[],
            ),
          )
        : null;
    for (const x of tr ?? [])
      if (x.kt !== null)
        b.say(
          'Storm {0}, {1} to {2}: its recorded centre came within {3} km of here. Strongest wind on its whole path: {4} km/h.',
          [x.name[0] + x.name.slice(1).toLowerCase(), x.a, x.b, x.km, Math.round(x.kt * 1.852)],
          'NOAA IBTrACS',
          'record',
          { at: x.a, weight: 6 },
        );
    const st = await b.use('storm tracks', () =>
      d.service(
        async c =>
          (
            await c.query(
              `SELECT count(*)::int n, (array_agg(name ORDER BY d DESC))[1] AS name, (array_agg(d::text ORDER BY d DESC))[1] AS d FROM (SELECT properties->>'sid' sid, max(properties->>'name') AS name, min(observed_on) d FROM hazard_records WHERE kind='cyclone_position' AND observed_on > '1980-01-01' AND ST_DWithin(location, ST_SetSRID(ST_MakePoint($1,$2),4326), 1.35) GROUP BY 1) x`,
              [a.lng, a.lat],
            )
          ).rows[0],
      ),
    );
    if (st?.n)
      b.say(
        'Since 1980, {0} recorded storms passed within about 150 km. The latest was {1}, {2}.',
        [
          st.n,
          st.name && !/unnamed/i.test(st.name)
            ? st.name[0] + st.name.slice(1).toLowerCase()
            : 'without a name',
          st.d,
        ],
        'NOAA IBTrACS',
        'record',
        { at: st.d, weight: 2 },
      );
    else if (st)
      b.say('No recorded storm centre passed within about 150 km since 1980.', [], 'NOAA IBTrACS', 'record');
    if (/tsunami|சுனாமி|2004/.test(q)) {
      const w = await b.use('tsunami heights', () =>
        d.service(
          async c =>
            (
              await c.query(
                `SELECT count(*)::int n, max((properties->>'heightM')::float) AS top FROM hazard_records WHERE kind='tsunami_observation' AND properties->>'heightM' IS NOT NULL AND observed_on='2004-12-26' AND ST_DWithin(location, ST_SetSRID(ST_MakePoint($1,$2),4326), 0.27)`,
                [a.lng, a.lat],
              )
            ).rows[0],
        ),
      );
      if (w?.n)
        b.say(
          'Tsunami of 26 December 2004: {0} water heights were measured within about 30 km, up to {1} m.',
          [w.n, r1(w.top)],
          'NOAA tsunami database',
          'record',
          { at: '2004-12-26', weight: 5 },
        );
      else if (w)
        b.say(
          'Tsunami of 26 December 2004: the NOAA list holds no water height measured within about 30 km of here. That does not mean the wave did not reach it.',
          [],
          'NOAA tsunami database',
          'record',
          { at: '2004-12-26', weight: 7 },
        );
    }
    if (/quake|tremor|நிலநடு|nilanadu|भूकंप|భూకంప|ഭൂകമ്പ|ಭೂಕಂಪ/i.test(q)) {
      const e = await b.use('earthquake records', () =>
        d.service(
          async c =>
            (
              await c.query(
                `SELECT count(*)::int n, min(observed_on)::text a, (array_agg(properties->>'magnitude' ORDER BY (properties->>'magnitude')::float DESC))[1] AS mag, (array_agg(observed_on::text ORDER BY (properties->>'magnitude')::float DESC))[1] AS d FROM hazard_records WHERE kind='earthquake' AND properties->>'magnitude' IS NOT NULL AND ST_DWithin(location::geography, ST_SetSRID(ST_MakePoint($1,$2),4326)::geography, 300000)`,
                [a.lng, a.lat],
              )
            ).rows[0],
        ),
      );
      if (e?.n)
        b.say(
          'The earthquake lists held here show {1} within 300 km, the first in {0}. The strongest was magnitude {2} on {3}. Older and smaller ones can be missing.',
          [e.a.slice(0, 4), e.n, e.mag, e.d],
          'National Center for Seismology and US Geological Survey',
          'record',
          { at: e.d, weight: 5 },
        );
      else if (e)
        b.say(
          'The earthquake lists held here show none within 300 km. Older and smaller ones can be missing.',
          [],
          'National Center for Seismology and US Geological Survey',
          'record',
          { weight: 5 },
        );
    }
    if (/(forest|wild|bush|crop) ?fires?|காட்டுத்/i.test(q)) {
      const e = await b.use('heat detection records', () =>
        d.service(
          async c =>
            (
              await c.query(
                `SELECT count(*)::int n, max(observed_on)::text d FROM hazard_records WHERE kind='fire_detection' AND observed_on >= '2019-01-01' AND ST_DWithin(location::geography, ST_SetSRID(ST_MakePoint($1,$2),4326)::geography, 25000)`,
                [a.lng, a.lat],
              )
            ).rows[0],
        ),
      );
      if (e)
        b.say(
          'Satellites recorded {0} heat detections within 25 km from 2019 to 2025. Each may be a forest fire, crop burning or industry.',
          [e.n],
          'NASA (VIIRS satellite sensor)',
          'satellite',
          { at: e.d, weight: 5 },
        );
    }
    for (const [r, k] of NONE)
      if (r.test(q)) b.say(k, [], 'ResQNet hazard register', 'record', { weight: 5 });
    if (d.may.intel) {
      const f = await b.use('stored evidence', () => d.service(q2 => collectFacts(q2, d.may.hydrology)));
      if (f)
        for (const x of selectFacts(a.question, f, 4).filter(
          x => x.topic !== 'past events' && x.topic !== 'coverage',
        ))
          b.say(x.text.replace(/[{}]/g, ''), [], x.source, 'record', { weight: 2 });
    }
  },
  async supply(b, a, d, m) {
    if (PREPARE.test(tidy(a.question)))
      b.say(
        'Before a disaster: store {0} litres of drinking water for each person, enough for {1} days, dry food, medicines, a torch, a charged phone and your papers in a dry bag. The page Be ready has the full checklist.',
        [12, 3],
        'ResQNet household checklist',
        'record',
        { weight: 20 },
      );
    const c = await b.use('relief centres', () =>
      d.service(
        async q =>
          (
            await q.query(
              `SELECT count(*) FILTER (WHERE kind='shelter')::int n, count(*) FILTER (WHERE kind='shelter' AND capacity_available IS NOT NULL)::int told, coalesce(sum(capacity_available) FILTER (WHERE kind='shelter'),0)::int free, count(*) FILTER (WHERE kind='hospital')::int hosp, max(capacity_as_of)::text at FROM public_facilities WHERE location IS NOT NULL AND ST_DWithin(location, ST_SetSRID(ST_MakePoint($1,$2),4326), 0.09)`,
              [a.lng, a.lat],
            )
          ).rows[0],
      ),
    );
    if (c && !c.n) {
      b.say(
        'Relief centres near here: not known. ResQNet holds no checked list for this area, so this is not a count of zero.',
        [],
        'ResQNet facility list',
        'staff',
        { weight: 3 },
      );
      b.gaps.push('No relief centre near here has reported free places.');
      m.listHosp = { n: c.hosp, id: b.findings.at(-1)!.id };
    } else if (c) {
      b.say(
        c.told
          ? 'Relief centres on the checked list within about 10 km: {0}. {1} of them have reported free places, {2} places in all.'
          : 'Relief centres on the checked list within about 10 km: {0}. None of them has reported how many places are free.',
        c.told ? [c.n, c.told, c.free] : [c.n],
        'ResQNet facility list',
        'staff',
        { at: c.at, weight: 3 },
      );
      if (!c.told) b.gaps.push('No relief centre near here has reported free places.');
      m.listHosp = { n: c.hosp, id: b.findings.at(-1)!.id };
    }
    const k = await b.use('mapped halls and schools', () =>
      d.service(
        async q =>
          (
            await q.query(
              `SELECT count(*)::int n FROM osm_places WHERE kind IN ('community','school') AND ST_DWithin(location, ST_SetSRID(ST_MakePoint($1,$2),4326), 0.027)`,
              [a.lng, a.lat],
            )
          ).rows[0],
      ),
    );
    if (k)
      b.say(
        '{0} schools and halls are on the map within about 3 km. They are not relief centres unless officials open them.',
        [k.n],
        OSM,
        'map',
      );
    if (d.may.stock) {
      const s = await b.use('stock', () =>
        d.caller(
          async q =>
            (
              await q.query(
                `SELECT label, unit, (quantity - app.allocated(id))::int free FROM resources WHERE quantity - app.allocated(id) > 0 AND coalesce(status, 'available') = 'available' ORDER BY free DESC LIMIT 4`,
              )
            ).rows as { label: string; unit: string; free: number }[],
        ),
      );
      if (s?.length)
        b.say(
          'Largest stock marked available in your areas: {0}.',
          [s.map(x => `${x.label} (${x.free} ${x.unit})`).join(', ')],
          'ResQNet inventory',
          'staff',
          { weight: 2 },
        );
    }
  },
  async reports(b, a, d, m) {
    if (!d.may.reports) {
      b.gaps.push('Citizen reports are private. Only staff can read them.');
      return;
    }
    const r = await b.use('citizen reports', () =>
      d.caller(
        async q =>
          (
            await q.query(
              `WITH x AS (SELECT id, hazard_type, location, created_at, duplicate_of FROM reports WHERE status NOT IN ('dismissed','resolved')), g AS (SELECT id, ST_ClusterDBSCAN(location, 0.0045, 2) OVER () c FROM x WHERE location IS NOT NULL) SELECT count(*)::int n, count(*) FILTER (WHERE x.location IS NULL)::int noplace, count(*) FILTER (WHERE duplicate_of IS NOT NULL)::int dup, count(DISTINCT g.c)::int groups, count(*) FILTER (WHERE hazard_type IN ('flood','waterlogging'))::int flood, max(created_at) AS at FROM x LEFT JOIN g USING (id)`,
            )
          ).rows[0],
      ),
    );
    if (r) {
      b.gaps.push('Reports are what people wrote. Most are not checked, and many events are never reported.');
      b.say(
        '{0} open citizen reports in your areas, {1} about water. {2} have no place and {3} are marked as repeats.',
        [r.n, r.flood, r.noplace, r.dup],
        'ResQNet reports',
        'citizen',
        { at: r.at ? new Date(r.at).toISOString() : null, weight: 3 },
      );
      m.reportsFlood = { n: r.flood, id: b.findings.at(-1)!.id };
      if (r.groups)
        b.say(
          '{0} groups of reports lie within 500 m of each other and may be the same event.',
          [r.groups],
          'ResQNet reports',
          'computed',
          { weight: 2 },
        );
    }
  },
};
/** Fixed rules, separate from the agents: they see only the findings. */
export function judge(runs: AgentRun[], m: Memo, now: Date): Verdict {
  const all = runs.flatMap(r => r.findings),
    conflicts: Verdict['conflicts'] = [],
    old = m.weatherAt ? now.getTime() - Date.parse(m.weatherAt) > 3 * 3_600_000 : false;
  if (m.reportsFlood && m.rain24 && m.reportsFlood.n > 0 && m.rain24.mm < 5)
    conflicts.push({
      k: '{0} open reports speak of water, but the model expects little rain. The reports may be old, or water may have another cause. Check by phone.',
      v: [m.reportsFlood.n],
      ids: [m.reportsFlood.id, m.rain24.id],
    });
  if (m.rank && m.rain24 && m.rank.p < 35 && m.rain24.mm >= 35)
    conflicts.push({
      k: 'The past month was drier than usual, but heavy rain is expected. Dry ground does not rule out waterlogging in streets.',
      v: [],
      ids: [m.rank.id, m.rain24.id],
    });
  if (m.mapHosp && m.listHosp && m.mapHosp.n > 0 && m.listHosp.n === 0)
    conflicts.push({
      k: 'The volunteer map shows {0} hospitals nearby, but none is on the checked list. Phone before you travel.',
      v: [m.mapHosp.n],
      ids: [m.mapHosp.id, m.listHosp.id],
    });
  if (m.gdacs && m.rain24 && m.rain24.mm < 5)
    conflicts.push({
      k: 'An international system lists {0}, but the local model is calm. The event may be in another state.',
      v: [m.gdacs.name],
      ids: [m.gdacs.id, m.rain24.id],
    });
  return {
    conflicts,
    checks: [
      { k: 'Every finding names its source', ok: all.every(f => f.source.length > 0), n: all.length },
      ...(runs.some(r => r.agent === 'weather')
        ? [{ k: 'Weather is less than three hours old', ok: Boolean(m.weatherAt) && !old && !m.stale }]
        : []),
      { k: 'At least two kinds of source were used', ok: new Set(all.map(f => f.nature)).size >= 2 },
      { k: 'Every tool answered', ok: runs.every(r => r.tools.every(t => t.ok)) },
      {
        k: 'No finding claims safety, a warning or a dispatch',
        ok: groundStatements(
          {
            statements: all.map(f => ({ text: fill(f.k, f.v).slice(0, 600), factIds: [f.id] })),
            notAnswerable: null,
          } as never,
          all.map(f => (f.nature === 'record' ? toFact(f) : { ...toFact(f), text: '' })),
          false,
        ).removed.every(x => !x.reason.startsWith('made')),
      },
    ],
    limits: [...new Set(runs.flatMap(r => r.gaps))],
  };
}
/** What the findings mean here and what a person can do. Fixed rules; nothing is said that no finding carries. */
export function interpret(m: Memo, urgent: boolean) {
  const means: { k: string; v: (string | number)[]; ids: string[] }[] = [],
    does: string[] = [],
    heavy = m.wet?.signal === 'warn' || (m.rain24?.mm ?? 0) >= 35;
  if (m.wet?.signal === 'warn')
    means.push({
      k: 'Heavy rain on {0} has a chance of 20% or more. In the test about half of such calls came true, so prepare, but do not take it as certain.',
      v: [m.wet.day],
      ids: [m.wet.id],
    });
  else if (m.wet?.signal === 'watch')
    means.push({
      k: 'Heavy rain on {0} has a chance of 5% or more. In the test about one such call in five came true. Watch the official forecast.',
      v: [m.wet.day],
      ids: [m.wet.id],
    });
  else if (m.wet?.signal === 'possible')
    means.push({
      k: 'Heavy rain in the next 5 days: low chance by the models, but it cannot be ruled out.',
      v: [],
      ids: [m.wet.id],
    });
  else if (m.wet)
    means.push({
      k: 'The models give little chance of heavy rain. In the test {0} of {1} heavy days still came after such a reading.',
      v: [SKILL.three['1'].watch.fn, SKILL.three['1'].events],
      ids: [m.wet.id],
    });
  if (m.low)
    means.push({
      k: heavy
        ? 'This point lies lower than most ground around it, so water can collect here first. Whether this street floods is not known.'
        : 'This point lies lower than most ground around it. In long rain, water can collect here.',
      v: [],
      ids: [m.low.id],
    });
  if (m.gust && m.gust.kmh >= 60)
    means.push({
      k: 'Gusts near {0} km/h can break branches and lift loose roofing.',
      v: [Math.round(m.gust.kmh)],
      ids: [m.gust.id],
    });
  if (urgent) does.push('Call 112 now if anyone is in danger, or 108 for an ambulance.');
  if (heavy) {
    does.push('Read the IMD warning for your district today.');
    does.push('Put papers and electrical things above knee height and choose where to go if water comes.');
  }
  if (m.gust && m.gust.kmh >= 60)
    does.push('Bring in loose things and keep away from trees, hoardings and old walls.');
  if (m.hot && m.hot.c >= 32) does.push('Stay in the shade from 12 to 3 and drink water often.');
  if (!heavy) does.push('Look at the official forecast once a day; this answer grows old within hours.');
  does.push('Phone 1077 to ask which relief centre is open and which roads are closed.');
  return { means, does };
}
const toFact = (f: Finding): Fact => ({
  id: f.id,
  topic: f.agent,
  text: `${fill(f.k, f.v)}${f.at ? ` (${f.at.slice(0, 16)})` : ''}`,
  source: f.source,
});
/** Plans, runs the agents side by side, checks them, then words an answer. With no model the answer is the weightiest findings, unchanged. */
export async function analyse(
  a: Ask,
  d: AnalysisDeps,
  ai: AiProvider | null,
  timeoutMs: number,
  emit: (e: AnalysisEvent) => void,
  reader: AiProvider | null = null,
) {
  const t0 = performance.now(),
    byRule = notices(a.question),
    meaning = byRule[0] === 'urgent' ? null : await read(reader, a.question),
    kinds = together(byRule, meaning),
    asked = [tidy(a.question), ...(meaning?.about ?? [])].join(' '),
    agents = choose(asked, kinds),
    refused = kinds.map(k => NOTICE[k]),
    named = await d.service(q => placeNamed(q, a.question, a)).catch(() => null);
  if (named) a = { ...a, ...named };
  let n = 0;
  const id = () => `F${++n}`,
    memo: Memo = {};
  emit({
    type: 'plan',
    place: { lat: a.lat, lng: a.lng, name: a.name, moved: Boolean(named) },
    agents: agents.map(x => ({
      agent: x,
      why: WANT[x].test(asked)
        ? 'The question mentions this'
        : 'The question is general, so every agent looks',
    })),
    refused,
    read: Boolean(meaning),
  });
  const runs = await Promise.all(
    agents.map(async (k): Promise<AgentRun> => {
      const t = performance.now(),
        b = new Bench(k, id);
      try {
        await WORK[k](b, a, d, memo);
      } catch {
        b.gaps.push('This agent stopped early.');
      }
      const bad = b.tools.filter(x => !x.ok).length,
        run: AgentRun = {
          agent: k,
          state: !b.findings.length
            ? b.tools.length && bad
              ? 'failed'
              : 'skipped'
            : bad
              ? 'partial'
              : 'done',
          ms: Math.round(performance.now() - t),
          tools: b.tools,
          findings: b.findings,
          gaps: b.gaps,
        };
      emit({ type: 'agent', ...run });
      return run;
    }),
  );
  const v = judge(runs, memo, d.now());
  if (
    (named && betweenTowns(asked)) ||
    unanswered(
      asked,
      runs.flatMap(r => r.findings.map(f => fill(f.k, f.v))),
    )
  )
    v.limits.unshift(MISSED);
  emit({ type: 'check', ...v });
  emit({ type: 'meaning', ...interpret(memo, byRule[0] === 'urgent') });
  // a question that names nothing gets the weather of the place first, not the nearest hospital
  const general = agents.every(x => !WANT[x].test(asked)),
    rank = (f: Finding) =>
      f.weight + relevance(asked, fill(f.k, f.v)) + (general && f.agent === 'weather' ? 5 : 0);
  const all = runs.flatMap(r => r.findings).sort((x, y) => rank(y) - rank(x)),
    // facts about another subject only hide the answer; with nothing on the subject, the notice above says so
    onTopic = all.filter((f, i) => i === 0 || relevance(asked, fill(f.k, f.v)) > 0),
    rules = (reason: string | null, removed: { reason: string }[] = []) =>
      emit({
        type: 'answer',
        by: 'rules',
        statements: (needOf(a.question) !== 'alarm' && onTopic.length > 1 ? onTopic : all)
          .slice(0, 6)
          .map(f => ({ text: '', ids: [f.id] })),
        removed,
        reason,
      });
  if (!ai) rules(null);
  else if (refused.length) rules('the_question_needs_plain_facts');
  else {
    // a model rewords "no records" as "none expected"; that must not happen where someone may act on it
    const facts = all.map(toFact),
      out = await runStructured(
        ai,
        timeoutMs,
        {
          system: EVIDENCE_SYSTEM,
          user: `Facts:\n${facts.map(f => `${f.id} [${f.topic}] ${f.text} (source: ${f.source})`).join('\n')}\nConflicts found by a checking program: ${v.conflicts.map(c => fill(c.k, c.v)).join(' ') || 'none'}\nWrite 3 to 5 short statements, most useful first. Say when a number comes from a model.\n<untrusted_question>${sanitizeUntrusted(a.question, 400)}</untrusted_question>`,
        },
        evidenceSchema,
      );
    if (out.status !== 'ok') rules(out.reason ?? 'ai_unavailable');
    else {
      const g = groundStatements(out.data, facts);
      if (g.kept.length) {
        const told = [
          ...g.kept.map(s => ({ text: s.text, ids: s.facts.map(f => f.id) })),
          ...g.instead.map(f => ({ text: '', ids: [f.id] })),
        ];
        if (g.removed.length)
          for (const f of all)
            if (told.length < 4 && !told.some(x => x.ids.includes(f.id)))
              told.push({ text: '', ids: [f.id] }); // what was removed leaves its facts, or the weightiest findings, in its place
        emit({ type: 'answer', by: out.model, statements: told, removed: g.removed, reason: null });
      } else rules('no_statement_passed_the_checks', g.removed);
    }
  }
  emit({ type: 'end', ms: Math.round(performance.now() - t0) });
}

export { allocate, driveTimes, type Need, type Store } from './allocate.js';
