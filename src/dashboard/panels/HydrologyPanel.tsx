import React, { useEffect, useMemo, useRef, useState } from 'react';
import { nice, t, useLang } from '../../lib/i18n';
import L from 'leaflet';
import { api } from '../../lib/api';
import { addLocalLayers } from '../../lib/localMap';
import { Status, useGet } from '../../lib/useApi';
import { isDark, useDark } from '../../lib/theme';
import Chart from '../../components/Chart';
import { SourceNote, Waiting, type OpenReply } from '../../components/OpenSource';

/**
 * Restricted VALIDATION workspace for hydrological telemetry (National Water Data Portal, Tamil Nadu SW&GW Department).
 * Everything shown is unapproved. Times are the publisher's wall-clock text (timezone unconfirmed). A missing reading is never
 * drawn as zero, readings that are not contiguous are never joined by one line, and no danger level, threshold or risk score is
 * shown because none is published. The map uses a LOCAL context layer (no remote tile server is contacted).
 */
type Q =
  'rainfall_mm' | 'river_water_level_m' | 'rainfall_daily_mm' | 'air_temperature_c' | 'river_discharge_m3s';
const QL: Record<Q, string> = {
  rainfall_mm: 'Rainfall gauge (hourly)',
  rainfall_daily_mm: 'Rainfall (manual, daily)',
  river_water_level_m: 'River water-level gauge',
  air_temperature_c: 'Air temperature',
  river_discharge_m3s: 'River discharge (manual, daily)',
};
const QS: Record<Q, string> = {
  rainfall_mm: 'Rainfall (hourly)',
  rainfall_daily_mm: 'Rainfall (daily)',
  river_water_level_m: 'River level',
  air_temperature_c: 'Temperature',
  river_discharge_m3s: 'Discharge',
};
/** [light, dark]: five series that stay apart for colour-blind readers on either background (checked with a palette validator). */
const PAIR: Record<Q, [string, string]> = {
  rainfall_mm: ['#1d5f96', '#4f9bd9'],
  river_water_level_m: ['#c2571a', '#e0702f'],
  rainfall_daily_mm: ['#1b7f5c', '#2fa37a'],
  river_discharge_m3s: ['#8a4fb5', '#a77bd6'],
  air_temperature_c: ['#a8730a', '#c08a1e'],
};
const colour = (q: Q) => PAIR[q][isDark() ? 1 : 0];
const isRain = (q: Q) => q === 'rainfall_mm' || q === 'rainfall_daily_mm';
interface Snapshot {
  id: string;
  quantity: Q;
  fileName: string;
  fileSha256: string;
  rowsTotal: number | null;
  rowsImported: number;
  rowsDuplicate: number;
  rowsRejected: number;
  rowsFlagged: number;
  status: string;
  timezoneStatus: string;
  licence: string;
}
interface Overview {
  caveats: string[];
  snapshots: Snapshot[];
  totals: {
    quantity: Q;
    observations: number;
    stations: number;
    firstLocal: string;
    latestLocal: string;
    flagged: number;
  }[];
  districts: { quantity: Q; code: number; name: string; stations: number }[];
  flags: { quantity: Q; flag: string; n: number }[];
  chennai: { quantity: Q; observations: number; stations: number }[];
  rejects: number;
}
interface Station {
  id: string;
  quantity: Q;
  name: string;
  districtName: string | null;
  lat: number;
  lon: number;
  positionVariants: number;
  firstLocal: string;
  lastLocal: string;
  observations: number;
  flagged: number;
}
interface Pt {
  t: string;
  n?: number;
  min?: number;
  max?: number;
  sum?: number;
  mean?: number;
  flagged?: number;
}
interface Series {
  station: { name: string; quantity: Q; gauge: Record<string, string> };
  unit: string;
  range: { observations: number };
  coverage: {
    observations: number;
    daysWithData: number;
    firstLocal: string;
    lastLocal: string;
    longestGapHours: number | null;
    gapAnalysis: string;
  };
  truncated: boolean;
  data: Pt[];
}
interface QRow {
  id: string;
  name: string;
  provisionalId: string;
  districtName: string | null;
  quantity: Q;
  observations: number;
  firstLocal: string;
  lastLocal: string;
  daysWithData: number;
  medianIntervalMin: number | null;
  shareExactlyHourly: number | null;
  flaggedRows: number;
  longestGapHours: number | null;
  longestGapFrom: string | null;
  longestGapTo: string | null;
  gapsOver24h: number;
  valueMax: number;
  rowsOverReviewLevel: number;
  distinctPositions: number;
  snapshots: number;
}
interface QDetail {
  quality: {
    largestGaps: { from: string; to: string; hours: number }[];
    yearly: { year: number; n: number; days: number }[];
  } | null;
  versions: { fileName: string; name: string; lat: number; lon: number; rows: number }[];
  aliases: { alias: string; files: number }[];
  station: { provisionalId: string; governmentStationId: string | null; identityStatus: string };
}
interface Flag {
  station: string;
  districtName: string | null;
  t: string;
  value: number;
  flag: string;
  assessment: string;
  evidence: Record<string, any>;
}
interface Finding {
  id: number;
  kind: string;
  status: string;
  detail: Record<string, any>;
  stations: string[];
}
interface Health {
  scheduler: string;
  note: string;
  resources: {
    quantity: Q;
    fileName: string;
    lastCheckedAt: string | null;
    lastChangedAt: string | null;
    lastHttpStatus: number | null;
    lastErrorClass: string | null;
    consecutiveFailures: number;
  }[];
  runs: { trigger: string; status: string; startedAt: string; source: string }[];
  newest: { quantity: Q; newestReading: string }[];
  sourcesEnabled: { enabled: number; total: number };
}
const esc = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const day = (t: string) => Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10)) / 86400000;
const txt = (t: string | null | undefined) => (t ?? '').replace('T', ' ').slice(0, 16);

/** Daily chart (SVG, no dependency). Days without data are left empty, never drawn as zero; non-contiguous days are never joined. */
function DayChart({ s }: { s: Series }) {
  const q = s.station.quantity;
  const rain = isRain(q);
  const pts = s.data.filter(p => p.t.length === 10);
  if (!pts.length)
    return (
      <p className="text-sm" role="status">
        {t(
          'No readings in this date range. (This does not mean the value was zero: absence of a reading is not a measurement.)',
        )}
      </p>
    );
  const d0 = day(pts[0].t),
    d1 = day(pts[pts.length - 1].t),
    span = Math.max(1, d1 - d0);
  const vmax = Math.max(...pts.map(p => (rain ? p.sum! : p.max!))),
    vmin = rain ? 0 : Math.min(...pts.map(p => p.min!));
  const W = 720,
    H = 220,
    L0 = 48,
    B = 26,
    T = 8,
    R = 8;
  const x = (t: string) => L0 + ((day(t) - d0) / span) * (W - L0 - R);
  const y = (v: number) => T + (1 - (v - vmin) / Math.max(1e-9, vmax - vmin)) * (H - T - B);
  const segs: Pt[][] = [];
  pts.forEach((p, i) => {
    if (i === 0 || day(p.t) - day(pts[i - 1].t) > 1) segs.push([p]);
    else segs[segs.length - 1].push(p);
  });
  const missing = segs.length - 1;
  const c = colour(q);
  useDark();
  return (
    <figure className="space-y-1">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        className="w-full max-w-3xl border border-op-border bg-surface"
        data-testid="day-chart"
        aria-label={t('{0} for {1}, {2} to {3}, breaks in the record: {4}', [
          rain ? t('Daily sum of published rainfall readings') : t('Daily minimum to maximum value'),
          s.station.name,
          pts[0].t,
          pts[pts.length - 1].t,
          missing,
        ])}
      >
        <line x1={L0} y1={H - B} x2={W - R} y2={H - B} stroke="currentColor" opacity={0.4} />
        <line x1={L0} y1={T} x2={L0} y2={H - B} stroke="currentColor" opacity={0.4} />
        <text x={4} y={T + 10} fontSize={10} fill="currentColor">
          {vmax.toFixed(1)}
        </text>
        <text x={4} y={H - B} fontSize={10} fill="currentColor">
          {vmin.toFixed(1)}
        </text>
        <text x={L0} y={H - 8} fontSize={10} fill="currentColor">
          {pts[0].t}
        </text>
        <text x={W - R} y={H - 8} fontSize={10} textAnchor="end" fill="currentColor">
          {pts[pts.length - 1].t}
        </text>
        {rain
          ? pts.map(p => (
              <rect
                key={p.t}
                x={x(p.t) - 1}
                y={y(p.sum!)}
                width={2}
                height={Math.max(1, H - B - y(p.sum!))}
                fill={p.flagged ? 'var(--color-warning)' : c}
              >
                <title>
                  {t('{0}: {1} mm from {2} reading(s){3}', [
                    p.t,
                    p.sum!.toFixed(1),
                    p.n,
                    p.flagged ? t(' (includes readings flagged for review)') : '',
                  ])}
                </title>
              </rect>
            ))
          : segs.map((sg, i) =>
              sg.length === 1 ? (
                <circle key={i} cx={x(sg[0].t)} cy={y(sg[0].mean!)} r={2.5} fill={c}>
                  <title>{t('{0}: {1} (isolated reading)', [sg[0].t, sg[0].mean!.toFixed(2)])}</title>
                </circle>
              ) : (
                <g key={i}>
                  <polygon
                    fill={c}
                    opacity={0.25}
                    points={[
                      ...sg.map(p => `${x(p.t)},${y(p.max!)}`),
                      ...[...sg].reverse().map(p => `${x(p.t)},${y(p.min!)}`),
                    ].join(' ')}
                  />
                  <polyline
                    fill="none"
                    stroke={c}
                    strokeWidth={1.5}
                    points={sg.map(p => `${x(p.t)},${y(p.mean!)}`).join(' ')}
                  />
                </g>
              ),
            )}
      </svg>
      <figcaption className="text-xs text-text-muted">
        {rain
          ? t(
              'Bars: daily sum of the readings published (mm). Not official daily rainfall. Amber = day includes readings flagged for review.',
            )
          : t(
              'Line: daily mean; band: daily min to max. Isolated dots are single days with no neighbouring reading.',
            )}{' '}
        {t(
          'Breaks in the drawing are days with no published reading ({0} in all); they are not zero, and readings either side of a break are not joined.',
          [missing],
        )}
      </figcaption>
    </figure>
  );
}

/** Calendar of days that have at least one published reading. A blank day means NO READING, not zero and not dry. */
function Calendar({ station, years }: { station: string; years: number[]; key?: string }) {
  const [year, setYear] = useState<number | null>(null);
  const y = year ?? years[years.length - 1];
  const cal = useGet<{ days: { t: string; n: number }[] }>(
    y ? `/validation/hydrology/calendar?station=${station}&year=${y}` : null,
  );
  if (!years.length) return <p className="text-sm">{t('No readings for this station.')}</p>;
  const counts = new Map<string, number>((cal.value?.days ?? []).map(d => [d.t, d.n] as [string, number]));
  const max = Math.max(1, ...counts.values());
  const jan1 = Date.UTC(y, 0, 1);
  const offset = new Date(jan1).getUTCDay();
  const cells: React.ReactNode[] = [];
  for (let i = 0; i < 366; i++) {
    const dt = new Date(jan1 + i * 86400000);
    if (dt.getUTCFullYear() !== y) break;
    const day = dt.toISOString().slice(0, 10);
    const n = counts.get(day);
    const col = Math.floor((i + offset) / 7),
      row = (i + offset) % 7;
    cells.push(
      <rect
        key={day}
        x={col * 12}
        y={row * 12}
        width={10}
        height={10}
        rx={1}
        fill={n ? 'var(--color-info)' : 'transparent'}
        fillOpacity={n ? 0.25 + 0.75 * Math.min(1, n / max) : 1}
        stroke="currentColor"
        strokeOpacity={n ? 0 : 0.2}
      >
        <title>
          {day}: {n ? t('{0} reading(s)', [n]) : t('no published reading')}
        </title>
      </rect>,
    );
  }
  return (
    <div className="space-y-1" data-testid="calendar">
      <div className="flex flex-wrap gap-1 text-xs" role="group" aria-label={t('Year')}>
        {years.map(yy => (
          <button
            key={yy}
            className={`border border-op-border px-1.5 ${yy === y ? 'bg-surface-2 font-semibold' : ''}`}
            aria-pressed={yy === y}
            onClick={() => setYear(yy)}
          >
            {yy}
          </button>
        ))}
      </div>
      {cal.loading ? (
        <p role="status" className="text-xs">
          {t('Loading calendar…')}
        </p>
      ) : cal.error ? (
        <p role="alert" className="text-xs">
          {t('Could not load calendar: {0}', [cal.error])}
        </p>
      ) : (
        <div
          tabIndex={0}
          role="group"
          aria-label={t('Table, scrolls sideways or down')}
          className="overflow-x-auto"
        >
          <svg
            viewBox="0 0 650 90"
            className="min-w-[640px] max-w-3xl"
            role="img"
            aria-label={t('Days with at least one reading in {0}: {1}', [y, counts.size])}
          >
            {cells}
          </svg>
        </div>
      )}
      <p className="text-xs text-text-muted">
        {t(
          'Filled = at least one reading that day (darker = more readings). Empty = no reading published; this is not zero and not "dry".',
        )}
      </p>
    </div>
  );
}

/** Reporting gaps for one station drawn on a time axis. */
function GapBar({ q, first, last }: { q: QDetail['quality']; first: string; last: string }) {
  if (!q) return null;
  const a = Date.parse(first.slice(0, 10)),
    b = Date.parse(last.slice(0, 10)),
    span = Math.max(1, b - a);
  return (
    <figure>
      <svg
        viewBox="0 0 720 40"
        className="w-full max-w-3xl border border-op-border bg-surface"
        role="img"
        aria-label={t('The {0} longest reporting gaps between {1} and {2}', [
          q.largestGaps.length,
          first.slice(0, 10),
          last.slice(0, 10),
        ])}
        data-testid="gap-bar"
      >
        <rect x={8} y={14} width={704} height={12} fill="var(--color-info)" fillOpacity={0.3} />
        {q.largestGaps.map((g, i) => {
          const x0 = 8 + ((Date.parse(g.from.slice(0, 10)) - a) / span) * 704,
            x1 = 8 + ((Date.parse(g.to.slice(0, 10)) - a) / span) * 704;
          return (
            <rect
              key={i}
              x={x0}
              y={10}
              width={Math.max(1.5, x1 - x0)}
              height={20}
              fill="var(--color-critical)"
              fillOpacity={0.8}
            >
              <title>{t('{0} to {1}: {2} h with no reading', [g.from, g.to, g.hours])}</title>
            </rect>
          );
        })}
      </svg>
      <figcaption className="text-xs text-text-muted">
        {t(
          'Red = the ten longest intervals between consecutive readings. For rainfall gauges that publish no zero readings a gap may be dry weather, not an outage.',
        )}
      </figcaption>
    </figure>
  );
}

type Tab = 'stations' | 'quality' | 'flags' | 'identity' | 'compare' | 'health' | 'changes';
const TABS: [Tab, string][] = [
  ['stations', 'Stations and series'],
  ['quality', 'Data quality'],
  ['flags', 'Flagged readings'],
  ['identity', 'Station identity'],
  ['compare', 'Dataset comparison'],
  ['health', 'Source health'],
  ['changes', 'Changes and day map'],
];

export default function HydrologyPanel() {
  const ov = useGet<Overview>('/validation/hydrology/overview');
  const dark = useDark(),
    lang = useLang();
  const [tab, setTab] = useState<Tab>('stations');
  const [qf, setQf] = useState<'' | Q>('');
  const [chennai, setChennai] = useState(false);
  const st = useGet<{ data: Station[] }>(
    `/validation/hydrology/stations?${new URLSearchParams({ ...(qf ? { quantity: qf } : {}), ...(chennai ? { chennai: '1' } : {}) })}`,
  );
  const [find, setFind] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const ser = useGet<Series>(
    sel
      ? `/validation/hydrology/series?${new URLSearchParams({ station: sel, bucket: 'day', ...(from ? { from } : {}), ...(to ? { to } : {}) })}`
      : null,
  );
  const qd = useGet<QDetail>(sel ? `/validation/hydrology/quality/station?station=${sel}` : null);
  const stations = useMemo(() => {
    const w = find.trim().toLowerCase();
    return (st.value?.data ?? []).filter(
      s => !w || `${s.name} ${s.districtName ?? ''}`.toLowerCase().includes(w),
    );
  }, [st.value, find]);
  const selected = stations.find(s => s.id === sel);
  const years = useMemo(() => {
    if (!selected) return [] as number[];
    const a = +selected.firstLocal.slice(0, 4),
      b = +selected.lastLocal.slice(0, 4);
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  }, [selected]);

  // Offline map: local context layers only. No tile server is contacted.
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const [base, setBase] = useState<'loading' | 'local' | 'unavailable'>('loading');
  useEffect(() => {
    if (tab !== 'stations' || !el.current) return;
    if (map.current && map.current.getContainer() === el.current) return;
    map.current?.remove();
    const m = L.map(el.current, {
      center: [11.1, 78.7],
      zoom: 7,
      minZoom: 5,
      maxZoom: 14,
      attributionControl: true,
    });
    map.current = m;
    layer.current = L.layerGroup().addTo(m);
    addLocalLayers(m).then(
      () => {
        if (map.current === m) setBase('local');
      },
      () => {
        if (map.current === m) setBase('unavailable');
      },
    );
  });
  useEffect(
    () => () => {
      map.current?.remove();
      map.current = null;
    },
    [],
  );
  useEffect(() => {
    const g = layer.current;
    if (!g || !map.current) return;
    g.clearLayers();
    stations.forEach(s =>
      L.circleMarker([s.lat, s.lon], {
        radius: s.id === sel ? 9 : 6,
        color: colour(s.quantity),
        weight: s.id === sel ? 3 : 1,
        fillOpacity: 0.6,
      })
        .bindTooltip(esc(`${s.name} (${t(QL[s.quantity])})`))
        .on('click', () => setSel(s.id))
        .addTo(g),
    );
    if (stations.length)
      map.current.fitBounds(L.latLngBounds(stations.map(s => [s.lat, s.lon] as [number, number])).pad(0.1), {
        maxZoom: chennai ? 12 : 9,
      });
  }, [stations, sel, chennai, tab, dark, lang]);
  const flagNote = useMemo(
    () => (ov.value?.flags ?? []).map(f => `${nice(f.flag)}: ${f.n.toLocaleString()} (${t(QS[f.quantity])})`),
    [ov.value],
  );

  return (
    <div className="space-y-4" data-testid="hydrology-panel">
      <div role="note" className="border-l-4 border-gold bg-gold/8 px-4 py-2.5 text-[13px]">
        <b>{t('VALIDATION WORKSPACE.')}</b>{' '}
        {t(
          'Unapproved hydrological telemetry from the Tamil Nadu Surface Water and Ground Water Department, published on the National Water Data Portal. Not an official warning, forecast or flood assessment. Restricted to authorised validation users.',
        )}
      </div>
      {ov.loading ? (
        <p role="status">{t('Loading overview…')}</p>
      ) : ov.error || !ov.value ? (
        <p role="alert">
          {t('Could not load the validation data: {0}. Nothing is substituted.', [
            ov.error ?? t('unavailable'),
          ])}
        </p>
      ) : (
        <>
          {ov.value.snapshots.length === 0 ? (
            <p role="status" className="text-sm">
              {t('No hydrological snapshot has been imported into this database. Nothing is shown.')}
            </p>
          ) : (
            <>
              <ul className="list-disc pl-5 text-xs text-text-muted">
                {ov.value.caveats.map(c => (
                  <li key={c}>{t(c)}</li>
                ))}
              </ul>
              <section aria-labelledby="h-s">
                <h2 id="h-s" className="mb-1 text-sm font-semibold">
                  {t('Dataset status')}
                </h2>
                <div
                  tabIndex={0}
                  role="group"
                  aria-label={t('Table, scrolls sideways or down')}
                  className="overflow-x-auto"
                >
                  <table className="w-full text-left text-xs" data-testid="hydro-snapshots">
                    <thead>
                      <tr>
                        <th className="p-1">{t('File (SHA-256)')}</th>
                        <th>{t('Kind')}</th>
                        <th>{t('Rows in file')}</th>
                        <th>{t('Imported')}</th>
                        <th>{t('Duplicate')}</th>
                        <th>{t('Rejected')}</th>
                        <th>{t('Flagged')}</th>
                        <th>{t('Import')}</th>
                        <th>{t('Timezone')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ov.value.snapshots.map(s => (
                        <tr key={s.id} className="border-t border-op-border">
                          <td className="p-1">
                            <span className="break-all">{s.fileName}</span>
                            <br />
                            <code title={s.fileSha256}>{s.fileSha256.slice(0, 12)}…</code>
                          </td>
                          <td>{t(QS[s.quantity])}</td>
                          <td>{s.rowsTotal?.toLocaleString()}</td>
                          <td>{s.rowsImported.toLocaleString()}</td>
                          <td>{s.rowsDuplicate}</td>
                          <td>{s.rowsRejected}</td>
                          <td>{s.rowsFlagged.toLocaleString()}</td>
                          <td>{nice(s.status)}</td>
                          <td>{nice(s.timezoneStatus)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-1 text-xs">
                  {t('Review status:')}{' '}
                  <b>
                    {t(
                      'structurally validated and imported for validation; independently reviewed: no; operationally approved: no; published: no.',
                    )}
                  </b>{' '}
                  {t('Licence in the registry: {0}.', [
                    ov.value.snapshots[0].licence === 'unknown'
                      ? t(
                          'not yet cleared (the portal policy allows reproduction with acknowledgement; a reviewer has not confirmed it covers these files)',
                        )
                      : ov.value.snapshots[0].licence,
                  ])}
                </p>
              </section>
              <section aria-labelledby="h-c">
                <h2 id="h-c" className="mb-1 text-sm font-semibold">
                  {t('Coverage and freshness')}
                </h2>
                <ul className="text-sm">
                  {ov.value.totals.map(x => (
                    <li key={x.quantity}>
                      {t(
                        "{0}: {1} readings, {2} stations, {3} to {4} (publisher's clock, timezone unconfirmed)",
                        [
                          t(QS[x.quantity]),
                          x.observations.toLocaleString(),
                          x.stations,
                          txt(x.firstLocal),
                          txt(x.latestLocal),
                        ],
                      )}
                    </li>
                  ))}
                </ul>
                <p className="text-xs">
                  {t('Chennai: {0}.', [
                    ov.value.chennai
                      .map(c =>
                        t('{0}, {1} readings at {2} station(s)', [
                          t(QS[c.quantity]),
                          c.observations.toLocaleString(),
                          c.stations,
                        ]),
                      )
                      .join('; ') || t('none'),
                  ])}{' '}
                  {t('Districts with at least one station: {0}.', [
                    new Set(ov.value.districts.map(d => d.code)).size,
                  ])}{' '}
                  {t('Rows rejected as invalid: {0}. Import flags: {1}.', [
                    ov.value.rejects,
                    flagNote.join('; ') || t('none'),
                  ])}
                </p>
                <p className="text-xs text-text-muted">
                  {t(
                    'There is no live feed: the newest reading is the end of a downloaded file, not the current condition.',
                  )}
                </p>
              </section>
            </>
          )}

          <div
            role="tablist"
            aria-label={t('Validation views')}
            className="flex gap-1 overflow-x-auto border-b border-op-border"
          >
            {TABS.map(([k, label]) => (
              <button
                key={k}
                role="tab"
                id={`tab-${k}`}
                aria-selected={tab === k}
                aria-controls={`panel-${k}`}
                className={`-mb-px shrink-0 border-b-[3px] px-3 py-2 text-sm -outline-offset-2 ${tab === k ? 'border-brand font-semibold' : 'border-transparent text-text-muted hover:text-text'}`}
                onClick={() => setTab(k)}
              >
                {t(label)}
              </button>
            ))}
          </div>

          {tab === 'stations' && (
            <div role="tabpanel" id="panel-stations" aria-labelledby="tab-stations" className="space-y-3">
              <section aria-labelledby="h-m">
                <h2 id="h-m" className="mb-1 text-sm font-semibold">
                  {t('Monitoring stations')}
                </h2>
                <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
                  <label>
                    {t('Type')}{' '}
                    <select
                      value={qf}
                      onChange={e => {
                        setQf(e.target.value as '' | Q);
                        setSel(null);
                      }}
                      className="ml-1"
                    >
                      <option value="">{t('All')}</option>
                      {(Object.keys(QL) as Q[]).map(k => (
                        <option key={k} value={k}>
                          {t(QL[k])}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t('Find a station or district')}{' '}
                    <input
                      type="search"
                      value={find}
                      onChange={e => setFind(e.target.value)}
                      className="ml-1 w-44"
                      data-testid="station-search"
                    />
                  </label>
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={chennai}
                      onChange={e => {
                        setChennai(e.target.checked);
                        setSel(null);
                      }}
                    />{' '}
                    {t('Chennai only')}
                  </label>
                  <span className="text-xs text-text-muted">
                    {t(
                      '{0} station(s). Positions are as published (datum not stated); no administrative boundary is applied.',
                      [stations.length],
                    )}
                  </span>
                </div>
                <div className="mb-1 text-xs" data-testid="basemap-status" role="status">
                  {base === 'loading'
                    ? t('Loading local map layers…')
                    : base === 'local'
                      ? t(
                          'Map drawn from the copy on this server. Outlines are for orientation and are not government boundaries. No other site is contacted for the map.',
                        )
                      : t(
                          'Map layers unavailable (BASEMAP_DIR not configured on the server). Stations are listed in the table; nothing is drawn.',
                        )}
                </div>
                <div
                  ref={el}
                  className="h-96 w-full border border-op-border"
                  role="application"
                  aria-label={t('Map of hydrological monitoring stations')}
                />
                <ul className="mt-1 flex flex-wrap gap-3 text-xs" aria-label={t('Map legend')}>
                  {(Object.keys(QL) as Q[]).map(k => (
                    <li key={k}>
                      <span aria-hidden style={{ color: colour(k) }}>
                        ●
                      </span>{' '}
                      {t(QL[k])}
                    </li>
                  ))}
                </ul>
                <div
                  tabIndex={0}
                  role="group"
                  aria-label={t('Table, scrolls sideways or down')}
                  className="mt-2 max-h-56 overflow-auto"
                >
                  <table className="w-full text-left text-xs">
                    <caption className="sr-only">{t('Monitoring stations')}</caption>
                    <thead>
                      <tr>
                        <th className="p-1">{t('Station')}</th>
                        <th>{t('Type')}</th>
                        <th>{t('District (as published)')}</th>
                        <th>{t('Readings')}</th>
                        <th>{t('First')}</th>
                        <th>{t('Newest')}</th>
                        <th>{t('Flags')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stations.map(s => (
                        <tr
                          key={s.id}
                          className={`border-t border-op-border ${s.id === sel ? 'bg-surface-2' : ''}`}
                        >
                          <td className="p-1">
                            <button
                              className="underline"
                              onClick={() => setSel(s.id)}
                              aria-pressed={s.id === sel}
                            >
                              {s.name}
                            </button>
                            {s.positionVariants > 1 && (
                              <span title={t('Published coordinates differ between files')}> ⚠</span>
                            )}
                          </td>
                          <td>{t(QL[s.quantity])}</td>
                          <td>{s.districtName ?? '—'}</td>
                          <td>{s.observations.toLocaleString()}</td>
                          <td>{s.firstLocal?.slice(0, 10)}</td>
                          <td>{s.lastLocal?.slice(0, 10)}</td>
                          <td>{s.flagged || ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              <section aria-labelledby="h-t">
                <h2 id="h-t" className="mb-1 text-sm font-semibold">
                  {t('Time series{0}', [selected ? `: ${selected.name}` : ''])}
                </h2>
                {!selected ? (
                  <p className="text-sm text-text-muted">
                    {t('Select a station on the map or in the table.')}
                  </p>
                ) : (
                  <>
                    <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
                      <label>
                        {t('From')}{' '}
                        <input
                          type="date"
                          value={from}
                          onChange={e => setFrom(e.target.value)}
                          className="ml-1"
                        />
                      </label>
                      <label>
                        {t('To')}{' '}
                        <input
                          type="date"
                          value={to}
                          onChange={e => setTo(e.target.value)}
                          className="ml-1"
                        />
                      </label>
                      {(from || to) && (
                        <button
                          className="underline"
                          onClick={() => {
                            setFrom('');
                            setTo('');
                          }}
                        >
                          {t('Clear range')}
                        </button>
                      )}
                    </div>
                    <Status s={ser} what={t('this series')} />
                    {ser.value && (
                      <>
                        <DayChart s={ser.value} />
                        <dl className="mt-2 grid max-w-3xl grid-cols-2 gap-x-4 text-xs sm:grid-cols-4">
                          <div>
                            <dt className="text-text-muted">{t('Readings (whole station)')}</dt>
                            <dd>{ser.value.coverage.observations.toLocaleString()}</dd>
                          </div>
                          <div>
                            <dt className="text-text-muted">{t('Readings in selected range')}</dt>
                            <dd data-testid="range-readings">
                              {ser.value.range.observations.toLocaleString()}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-text-muted">{t('Days with data')}</dt>
                            <dd>{ser.value.coverage.daysWithData}</dd>
                          </div>
                          <div>
                            <dt className="text-text-muted">{t('First (local text)')}</dt>
                            <dd>{ser.value.coverage.firstLocal.slice(0, 16)}</dd>
                          </div>
                          <div>
                            <dt className="text-text-muted">{t('Newest (local text)')}</dt>
                            <dd>{ser.value.coverage.lastLocal.slice(0, 16)}</dd>
                          </div>
                          <div>
                            <dt className="text-text-muted">{t('Longest gap between readings')}</dt>
                            <dd>
                              {ser.value.coverage.longestGapHours === null
                                ? t('not computable')
                                : `${ser.value.coverage.longestGapHours} h`}
                            </dd>
                          </div>
                          <div className="col-span-3">
                            <dt className="text-text-muted">{t('Unit and gap analysis')}</dt>
                            <dd>
                              {t(ser.value.unit)}. {t(ser.value.coverage.gapAnalysis)}
                            </dd>
                          </div>
                        </dl>
                        {ser.value.station.quantity === 'river_water_level_m' && (
                          <p className="text-xs text-text-muted">
                            {t('Gauge fields as published: {0}. Their meaning (datum) is not confirmed.', [
                              Object.entries(ser.value.station.gauge ?? {})
                                .map(([k, v]) => `${k}=${v}`)
                                .join(', '),
                            ])}
                          </p>
                        )}
                        {ser.value.truncated && (
                          <p role="status" className="text-xs">
                            {t('Result truncated at 5,000 points; narrow the date range.')}
                          </p>
                        )}
                        {selected && isRain(selected.quantity) && (
                          <ModelCheck
                            key={`model-${sel}`}
                            st={selected}
                            days={ser.value.data}
                            from={from}
                            to={to}
                          />
                        )}
                        <h3 className="mt-3 text-sm font-semibold">{t('Days with published readings')}</h3>
                        <Calendar key={sel!} station={sel!} years={years} />
                      </>
                    )}
                  </>
                )}
              </section>
            </div>
          )}

          {tab === 'quality' && (
            <QualityTab chennai={chennai} setChennai={setChennai} sel={sel} setSel={setSel} qd={qd} />
          )}
          {tab === 'flags' && <FlagsTab />}
          {tab === 'identity' && <IdentityTab />}
          {tab === 'compare' && <CompareTab />}
          {tab === 'health' && <HealthTab />}
          {tab === 'changes' && (
            <ChangesTab gauges={stations.filter(x => x.quantity === 'river_water_level_m')} />
          )}
        </>
      )}
    </div>
  );
}

/** The gauge beside a weather model on the days both hold. A large difference is a reason to look, not a proof of a fault on either side. */
function ModelCheck({ st, days, from, to }: { st: Station; days: Pt[]; from: string; to: string }) {
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10),
    latest = iso(Date.now() - 7 * 864e5),
    last = to && to < st.lastLocal.slice(0, 10) ? to : st.lastLocal.slice(0, 10),
    end = last < latest ? last : latest,
    first = from > st.firstLocal.slice(0, 10) ? from : st.firstLocal.slice(0, 10),
    year = iso(Date.parse(end) - 364 * 864e5),
    start = first > year ? first : year;
  const dark = useDark();
  const m = useGet<OpenReply<{ daily: { time: string[]; precipitation_sum: (number | null)[] } }>>(
    start < end ? `/open/weather/past?lat=${st.lat}&lng=${st.lon}&from=${start}&to=${end}` : null,
  );
  const d = m.value?.data.daily,
    held = new Map(days.filter(p => p.t.length === 10).map(p => [p.t, p.sum ?? null])),
    rows = (d?.time ?? []).map((x, i) => ({
      day: x,
      gauge: held.get(x) ?? null,
      model: d!.precipitation_sum[i],
    })),
    both = rows.filter(x => x.gauge !== null && x.model !== null),
    sum = (k: 'gauge' | 'model') => Math.round(both.reduce((a, x) => a + x[k]!, 0));
  const odd = both
      .filter(x => Math.abs(x.gauge! - x.model!) >= 50)
      .sort((a, b) => Math.abs(b.gauge! - b.model!) - Math.abs(a.gauge! - a.model!))
      .slice(0, 8),
    step = Math.ceil(rows.length / 8) || 1;
  return (
    <section className="mt-4 space-y-2" data-testid="model-check">
      <h3 className="text-sm font-semibold">{t('The gauge beside a weather model')}</h3>
      {!d ? (
        <Waiting s={m} what={t('Past weather')} />
      ) : !both.length ? (
        <p className="text-sm">{t('The gauge and the model share no day in this range.')}</p>
      ) : (
        <>
          <p className="max-w-prose text-sm">
            {t(
              '{0} to {1}: on {2} days with both, the gauge file adds up to {3} mm and the model to {4} mm.',
              [start, end, both.length, sum('gauge'), sum('model')],
            )}
          </p>
          <Chart
            title={t('Rain each day')}
            unit="mm"
            labels={rows.map(x => x.day)}
            lines={[
              {
                name: t('Gauge (unapproved)'),
                colour: dark ? '#4f9bd9' : '#1d5f96',
                values: rows.map(x => x.gauge),
              },
              {
                name: t('Weather model'),
                colour: dark ? '#e0702f' : '#c2571a',
                values: rows.map(x => x.model),
                dash: true,
              },
            ]}
            tick={(l, i) => (i % step ? null : l.slice(2))}
          />
          {odd.length > 0 && (
            <div className="text-sm">
              <b>{t('Days that differ by 50 mm or more')}</b>
              <ul className="mt-1 grid gap-x-6 text-xs sm:grid-cols-2">
                {odd.map(x => (
                  <li key={x.day} className="font-mono">
                    {t('{0}: gauge {1} mm, model {2} mm', [x.day, x.gauge!.toFixed(1), x.model!.toFixed(1)])}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-text-muted">
            {t(
              'A difference is a reason to look, not proof of a fault. The model smooths local cloudbursts, and the gauge may count its day from the morning, not from midnight.',
            )}
          </p>
          {m.value && <SourceNote r={m.value} />}
        </>
      )}
    </section>
  );
}

function QualityTab({
  chennai,
  setChennai,
  sel,
  setSel,
  qd,
}: {
  chennai: boolean;
  setChennai: (b: boolean) => void;
  sel: string | null;
  setSel: (s: string) => void;
  qd: { loading: boolean; error: string | null; value: QDetail | null };
}) {
  const [qf, setQf] = useState<'' | Q>('');
  const [sort, setSort] = useState<'gap' | 'obs' | 'flagged'>('gap');
  const r = useGet<{
    run: {
      method: string;
      finishedAt: string;
      observationsAssessed: number;
      stationsAssessed: number;
    } | null;
    rows: QRow[];
    note: string;
  }>(
    `/validation/hydrology/quality?${new URLSearchParams({ ...(qf ? { quantity: qf } : {}), ...(chennai ? { chennai: '1' } : {}) })}`,
  );
  const rows = useMemo(
    () =>
      [...(r.value?.rows ?? [])].sort((a, b) =>
        sort === 'gap'
          ? (b.longestGapHours ?? -1) - (a.longestGapHours ?? -1)
          : sort === 'obs'
            ? b.observations - a.observations
            : b.flaggedRows - a.flaggedRows,
      ),
    [r.value, sort],
  );
  const row = rows.find(x => x.id === sel);
  return (
    <div role="tabpanel" id="panel-quality" aria-labelledby="tab-quality" className="space-y-2">
      <Status s={r} what={t('quality analysis')} />
      {r.value && !r.value.run ? (
        <p className="text-sm" role="status">
          {t('No quality analysis has been run.')} <code>scripts/analyze/hydro-quality.ts</code>
        </p>
      ) : (
        r.value && (
          <>
            <p className="text-xs text-text-muted">
              {t('Analysis {0} of {1} readings at {2} stations.', [
                r.value.run!.method,
                r.value.run!.observationsAssessed.toLocaleString(),
                r.value.run!.stationsAssessed,
              ])}{' '}
              {t(r.value.note)} {t('A long gap is not an outage for gauges that publish no dry readings.')}
            </p>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <label>
                {t('Type')}{' '}
                <select value={qf} onChange={e => setQf(e.target.value as '' | Q)} className="ml-1">
                  <option value="">{t('All')}</option>
                  {(Object.keys(QL) as Q[]).map(k => (
                    <option key={k} value={k}>
                      {t(QL[k])}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={chennai} onChange={e => setChennai(e.target.checked)} />{' '}
                {t('Chennai only')}
              </label>
              <label>
                {t('Sort by')}{' '}
                <select value={sort} onChange={e => setSort(e.target.value as 'gap')} className="ml-1">
                  <option value="gap">{t('longest gap')}</option>
                  <option value="obs">{t('readings')}</option>
                  <option value="flagged">{t('flagged readings')}</option>
                </select>
              </label>
              <span className="text-xs">{t('{0} station(s)', [rows.length])}</span>
            </div>
            <div
              tabIndex={0}
              role="group"
              aria-label={t('Table, scrolls sideways or down')}
              className="max-h-72 overflow-auto"
            >
              <table className="w-full text-left text-xs" data-testid="quality-table">
                <caption className="sr-only">{t('Per-station data quality')}</caption>
                <thead>
                  <tr>
                    <th className="p-1">{t('Station (provisional id)')}</th>
                    <th>{t('Type')}</th>
                    <th>{t('Readings')}</th>
                    <th>{t('Days')}</th>
                    <th>{t('Median interval (min)')}</th>
                    <th>{t('Exactly hourly')}</th>
                    <th>{t('Longest gap (h)')}</th>
                    <th>{t('Gaps >24 h')}</th>
                    <th>{t('Flagged')}</th>
                    <th>{t('Max')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(x => (
                    <tr
                      key={x.id}
                      className={`border-t border-op-border ${x.id === sel ? 'bg-surface-2' : ''}`}
                    >
                      <td className="p-1">
                        <button
                          className="underline"
                          onClick={() => setSel(x.id)}
                          aria-pressed={x.id === sel}
                        >
                          {x.name}
                        </button>
                        <br />
                        <code className="text-text-muted">{x.provisionalId}</code>
                      </td>
                      <td>{t(QS[x.quantity])}</td>
                      <td>{x.observations.toLocaleString()}</td>
                      <td>{x.daysWithData}</td>
                      <td>{x.medianIntervalMin === null ? '—' : Math.round(x.medianIntervalMin)}</td>
                      <td>
                        {x.shareExactlyHourly === null ? '—' : `${Math.round(x.shareExactlyHourly * 100)}%`}
                      </td>
                      <td>{x.longestGapHours === null ? '—' : Math.round(x.longestGapHours)}</td>
                      <td>{x.gapsOver24h}</td>
                      <td>{x.flaggedRows || ''}</td>
                      <td>{x.valueMax}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {row && (
              <div className="space-y-2 border border-op-border p-2" data-testid="quality-detail">
                <h3 className="text-sm font-semibold">
                  {t('{0}: {1} to {2}', [row.name, txt(row.firstLocal), txt(row.lastLocal)])}
                </h3>
                <Status s={qd} what={t('station detail')} />
                {qd.value && (
                  <>
                    <GapBar q={qd.value.quality} first={row.firstLocal} last={row.lastLocal} />
                    <p className="text-xs">
                      {t('Readings per year:')}{' '}
                      {qd.value.quality?.yearly
                        .map(y => t('{0}: {1} ({2} days)', [y.year, y.n.toLocaleString(), y.days]))
                        .join('; ')}
                    </p>
                    <p className="text-xs">
                      {t('Identity: provisional id {0}; government station id: {1}; status {2}.', [
                        qd.value.station.provisionalId,
                        qd.value.station.governmentStationId ?? t('none published'),
                        nice(qd.value.station.identityStatus),
                      ])}{' '}
                      {t('Names as published:')}{' '}
                      {qd.value.aliases.map(a => `"${a.alias}" (${t('{0} file(s)', [a.files])})`).join(', ')}.{' '}
                      {t('Positions:')}{' '}
                      {qd.value.versions
                        .map(v => `${v.lat.toFixed(4)}, ${v.lon.toFixed(4)}`)
                        .filter((v, i, a) => a.indexOf(v) === i)
                        .join(' | ')}
                      .
                    </p>
                  </>
                )}
              </div>
            )}
          </>
        )
      )}
    </div>
  );
}

function FlagsTab() {
  const f = useGet<{ total: number; shown: number; note: string; data: Flag[] }>(
    '/validation/hydrology/flags?limit=100',
  );
  return (
    <div role="tabpanel" id="panel-flags" aria-labelledby="tab-flags" className="space-y-2">
      <Status s={f} what={t('flagged readings')} />
      {f.value && (
        <>
          <p className="text-xs">
            {t(
              '{0} readings exceed the provisional 300 mm review level (a prompt to look, not a physical limit). Showing the {1} largest.',
              [f.value.total.toLocaleString(), f.value.shown],
            )}{' '}
            {t(f.value.note)}
          </p>
          <div
            tabIndex={0}
            role="group"
            aria-label={t('Table, scrolls sideways or down')}
            className="max-h-96 overflow-auto"
          >
            <table className="w-full text-left text-xs" data-testid="flags-table">
              <thead>
                <tr>
                  <th className="p-1">{t('Station')}</th>
                  <th>{t('Reading time (local text)')}</th>
                  <th>{t('Value (mm)')}</th>
                  <th>{t('Previous reading')}</th>
                  <th>{t('Next reading')}</th>
                  <th>{t('Neighbouring stations reporting')}</th>
                  <th>{t('Neighbour ≥ 20 mm')}</th>
                  <th>{t('Assessment')}</th>
                </tr>
              </thead>
              <tbody>
                {f.value.data.map((x, i) => (
                  <tr key={i} className="border-t border-op-border">
                    <td className="p-1">
                      {x.station}
                      <br />
                      <span className="text-text-muted">{x.districtName}</span>
                    </td>
                    <td>{x.t.replace('T', ' ')}</td>
                    <td>{x.value}</td>
                    <td>
                      {x.evidence.previous_reading_gap_hours != null
                        ? t('{0} h earlier: {1}', [
                            x.evidence.previous_reading_gap_hours,
                            x.evidence.previous_value,
                          ])
                        : '—'}
                    </td>
                    <td>
                      {x.evidence.next_reading_gap_hours != null
                        ? t('{0} h later: {1}', [x.evidence.next_reading_gap_hours, x.evidence.next_value])
                        : '—'}
                    </td>
                    <td>{x.evidence.same_district_other_stations_reporting_within_30min ?? '—'}</td>
                    <td>{x.evidence.same_district_other_stations_at_least_20mm_within_30min ?? '—'}</td>
                    <td>{nice(x.assessment)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function IdentityTab() {
  const [kind, setKind] = useState('same_position_different_names');
  const f = useGet<{ counts: { kind: string; status: string; n: number }[]; note: string; data: Finding[] }>(
    `/validation/hydrology/findings?kind=${kind}&limit=100`,
  );
  return (
    <div role="tabpanel" id="panel-identity" aria-labelledby="tab-identity" className="space-y-2">
      <Status s={f} what={t('identity findings')} />
      {f.value && (
        <>
          <p className="text-xs">
            {t(f.value.note)}{' '}
            {t('Internal ids are provisional; no government station id is published in these files.')}
          </p>
          <label className="text-sm">
            {t('Finding')}{' '}
            <select value={kind} onChange={e => setKind(e.target.value)} className="ml-1">
              {Array.from(new Set<string>(f.value.counts.map(c => c.kind))).map((k: string) => (
                <option key={k} value={k}>
                  {nice(k)} ({f.value!.counts.filter(c => c.kind === k).reduce((s, c) => s + c.n, 0)})
                </option>
              ))}
            </select>
          </label>
          <div
            tabIndex={0}
            role="group"
            aria-label={t('Table, scrolls sideways or down')}
            className="max-h-80 overflow-auto"
          >
            <table className="w-full text-left text-xs" data-testid="findings-table">
              <thead>
                <tr>
                  <th className="p-1">{t('Stations')}</th>
                  <th>{t('Detail')}</th>
                  <th>{t('Status')}</th>
                </tr>
              </thead>
              <tbody>
                {f.value.data.map(x => (
                  <tr key={x.id} className="border-t border-op-border">
                    <td className="p-1">{x.stations.join(' ↔ ')}</td>
                    <td className="break-all">{JSON.stringify(x.detail).slice(0, 220)}</td>
                    <td>{nice(x.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function CompareTab() {
  const c = useGet<{ data: { quantity: Q; year: number; observations: number; stations: number }[] }>(
    '/validation/hydrology/coverage-by-year',
  );
  const qs = useMemo(() => [...new Set((c.value?.data ?? []).map(d => d.quantity))], [c.value]);
  const years = useMemo(() => [...new Set((c.value?.data ?? []).map(d => d.year))].sort(), [c.value]);
  const cell = (q: Q, y: number) => c.value?.data.find(d => d.quantity === q && d.year === y);
  return (
    <div role="tabpanel" id="panel-compare" aria-labelledby="tab-compare" className="space-y-2">
      <Status s={c} what={t('dataset comparison')} />
      {c.value && (
        <>
          <p className="text-xs">
            {t(
              'Readings published per dataset per year (stations reporting in brackets). These are counts of what the files contain. They are not completeness percentages: no authoritative expected count exists, and a rainfall file with no zero readings cannot be compared with an hourly gauge schedule.',
            )}
          </p>
          <div
            tabIndex={0}
            role="group"
            aria-label={t('Table, scrolls sideways or down')}
            className="overflow-auto"
          >
            <table className="text-left text-xs" data-testid="compare-table">
              <thead>
                <tr>
                  <th className="p-1">{t('Year')}</th>
                  {qs.map(q => (
                    <th key={q} className="px-2">
                      {t(QS[q])}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {years.map(y => (
                  <tr key={y} className="border-t border-op-border">
                    <td className="p-1">{y}</td>
                    {qs.map(q => {
                      const v = cell(q, y);
                      return (
                        <td key={q} className="px-2">
                          {v ? (
                            `${v.observations.toLocaleString()} (${v.stations})`
                          ) : (
                            <span className="text-text-muted">{t('no readings')}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function HealthTab() {
  const h = useGet<Health>('/validation/hydrology/health');
  return (
    <div role="tabpanel" id="panel-health" aria-labelledby="tab-health" className="space-y-2">
      <Status s={h} what={t('source health')} />
      {h.value && (
        <>
          <p className="text-xs" data-testid="scheduler-note">
            {t('Scheduler: {0}. Sources enabled: {1} of {2}.', [
              t(h.value.scheduler),
              h.value.sourcesEnabled.enabled,
              h.value.sourcesEnabled.total,
            ])}{' '}
            {t(h.value.note)}
          </p>
          <h3 className="text-sm font-semibold">{t('Newest reading held, per dataset')}</h3>
          <ul className="text-xs">
            {h.value.newest.map(n => (
              <li key={n.quantity}>
                {t("{0}: {1} (publisher's clock)", [t(QS[n.quantity]), txt(n.newestReading)])}
              </li>
            ))}
          </ul>
          <h3 className="text-sm font-semibold">{t('Refresh watch (manual refresh only)')}</h3>
          {h.value.resources.length === 0 ? (
            <p className="text-xs">{t('No refresh has been run, so no resource has been checked.')}</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr>
                  <th className="p-1">{t('Resource')}</th>
                  <th>{t('Last checked')}</th>
                  <th>{t('Last changed')}</th>
                  <th>{t('Last HTTP')}</th>
                  <th>{t('Failures in a row')}</th>
                  <th>{t('Last error')}</th>
                </tr>
              </thead>
              <tbody>
                {h.value.resources.map(r => (
                  <tr key={r.fileName} className="border-t border-op-border">
                    <td className="p-1 break-all">{r.fileName}</td>
                    <td>{r.lastCheckedAt?.slice(0, 19).replace('T', ' ') ?? '—'}</td>
                    <td>{r.lastChangedAt?.slice(0, 19).replace('T', ' ') ?? t('never')}</td>
                    <td>{r.lastHttpStatus ?? '—'}</td>
                    <td>{r.consecutiveFailures}</td>
                    <td>{r.lastErrorClass ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <h3 className="text-sm font-semibold">{t('Recent runs')}</h3>
          <ul className="text-xs">
            {h.value.runs.map((r, i) => (
              <li key={i}>
                {t('{0} UTC: {1}, {2}', [
                  String(r.startedAt).slice(0, 19).replace('T', ' '),
                  nice(r.trigger),
                  nice(r.status),
                ])}
              </li>
            ))}
            {h.value.runs.length === 0 && <li>{t('none')}</li>}
          </ul>
        </>
      )}
    </div>
  );
}

interface Revision {
  id: string;
  kind: string;
  status: string;
  station: string;
  quantity: Q;
  t: string;
  heldValue: number;
  publishedValue: number | null;
  fileName: string;
  reviewNote: string | null;
  reinstated: boolean;
}
interface LevelChange {
  hours: number;
  pairs: number;
  medianAbsChangeM: number | null;
  p99AbsChangeM: number | null;
  largestRises: { t: string; changeM: number }[];
}
/** Readings the publisher later took back, how fast river levels moved, and where rain gauges reported on one day. */
function ChangesTab({ gauges }: { gauges: Station[] }) {
  const dark = useDark();
  const [n, setN] = useState(0);
  const rv = useGet<{ note: string; data: Revision[] }>(`/validation/hydrology/revisions?v=${n}`);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [g, setG] = useState('');
  const gauge = g || gauges[0]?.id;
  const ch = useGet<{ note: string; windows: LevelChange[] }>(
    gauge ? `/validation/hydrology/changes?station=${gauge}` : null,
  );
  const [date, setDate] = useState('2021-11-11');
  const dm = useGet<{
    accumulation: { reason: string };
    data: {
      id: string;
      name: string;
      quantity: Q;
      lat: number;
      lon: number;
      readings: number;
      largestReadingMm: number;
      flagged: boolean;
    }[];
  }>(`/validation/hydrology/day-map?date=${date}`);
  const el = useRef<HTMLDivElement>(null);
  const [m, setM] = useState<{ map: L.Map; g: L.LayerGroup } | null>(null);
  useEffect(() => {
    const x = L.map(el.current!, { center: [11.1, 78.7], zoom: 7, minZoom: 5, maxZoom: 14 });
    void addLocalLayers(x).catch(() => {});
    setM({ map: x, g: L.layerGroup().addTo(x) });
    return () => {
      x.remove();
    };
  }, []);
  useEffect(() => {
    if (!m) return;
    m.g.clearLayers();
    dm.value?.data.forEach(s =>
      L.circleMarker([s.lat, s.lon], {
        radius: 4 + Math.min(12, Math.sqrt(s.largestReadingMm)),
        color: colour(s.quantity),
        fillOpacity: 0.5,
        weight: 1,
      })
        .bindTooltip(
          esc(t('{0}: largest reading {1} mm, {2} reading(s)', [s.name, s.largestReadingMm, s.readings])),
        )
        .addTo(m.g),
    );
  }, [m, dm.value, dark]);
  async function review(id: string) {
    setErr(null);
    try {
      await api(`/validation/hydrology/revisions/${id}`, {
        method: 'PATCH',
        body: { note: notes[id] ?? '' },
      });
      setN(x => x + 1);
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  return (
    <div role="tabpanel" id="panel-changes" aria-labelledby="tab-changes" className="space-y-6 text-sm">
      <section aria-labelledby="cg-r">
        <h2 id="cg-r" className="font-semibold">
          {t('Readings the publisher later removed or changed')}
        </h2>
        {!rv.value ? (
          <Status s={rv} what={t('publisher changes')} />
        ) : (
          <>
            <p className="text-xs text-text-muted">{t(rv.value.note)}</p>
            {err && <p role="alert">{err}</p>}
            {rv.value.data.length === 0 ? (
              <p>{t('None found.')}</p>
            ) : (
              <ul className="space-y-2" data-testid="revisions">
                {rv.value.data.map(r => (
                  <li key={r.id} className="border border-op-border p-2">
                    <b>{r.station}</b>
                    {', '}
                    {t('{0}: we hold {1}; {2}.{3}', [
                      txt(r.t),
                      r.heldValue,
                      r.kind === 'withdrawn'
                        ? t('the newer file no longer contains it')
                        : t('the newer file says {0}', [r.publishedValue]),
                      r.reinstated ? t(' A later file contains it again.') : '',
                    ])}{' '}
                    {r.status === 'reviewed' ? (
                      t('Reviewed: {0}', [r.reviewNote])
                    ) : (
                      <span className="flex flex-wrap gap-2">
                        <label>
                          {t('Your conclusion')}{' '}
                          <input
                            maxLength={500}
                            value={notes[r.id] ?? ''}
                            onChange={e => setNotes({ ...notes, [r.id]: e.target.value })}
                          />
                        </label>
                        <button className="underline" onClick={() => void review(r.id)}>
                          {t('Save review')}
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
      <section aria-labelledby="cg-l">
        <h2 id="cg-l" className="font-semibold">
          {t('How fast river levels changed')}
        </h2>
        {gauges.length === 0 ? (
          <p>{t('Set the station type filter to All or River to choose a gauge.')}</p>
        ) : (
          <>
            <label>
              {t('Gauge')}{' '}
              <select value={gauge} onChange={e => setG(e.target.value)}>
                {gauges.map(x => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            <Status s={ch} what={t('level changes')} />
            {ch.value && (
              <>
                <table className="mt-2 text-left text-xs">
                  <thead>
                    <tr>
                      <th className="p-1">{t('Over')}</th>
                      <th className="px-2">{t('Typical change')}</th>
                      <th className="px-2">{t('99% are below')}</th>
                      <th className="px-2">{t('Largest rises')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ch.value.windows.map(w => (
                      <tr key={w.hours} className="border-t border-op-border align-top">
                        <td className="p-1">{w.hours} h</td>
                        <td className="px-2">{w.medianAbsChangeM?.toFixed(3) ?? '—'} m</td>
                        <td className="px-2">{w.p99AbsChangeM?.toFixed(2) ?? '—'} m</td>
                        <td className="px-2">
                          {w.largestRises
                            .slice(0, 3)
                            .map(x => t('{0} m by {1}', [x.changeM.toFixed(2), txt(x.t)]))
                            .join('; ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="text-xs text-text-muted">{t(ch.value.note)}</p>
              </>
            )}
          </>
        )}
      </section>
      <section aria-labelledby="cg-d">
        <h2 id="cg-d" className="font-semibold">
          {t('Rain gauges that reported on one day')}
        </h2>
        <label>
          {t('Date')}{' '}
          <input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} />
        </label>
        <p>
          {t(
            'Circle size is the largest single reading, not a total. A place with no circle has no reading, which does not mean it was dry.',
          )}
        </p>
        <div
          ref={el}
          className="h-96 w-full border border-op-border"
          role="application"
          aria-label={t('Map of rain gauges reporting on the chosen day')}
        />
        <Status s={dm} what={t('that day')} />
        {dm.value && (
          <>
            <p data-testid="day-count">
              {t('{0} gauge(s) reported. {1}', [dm.value.data.length, t(dm.value.accumulation.reason)])}
            </p>
            <ul className="columns-2 text-xs md:columns-3">
              {dm.value.data.slice(0, 60).map(s => (
                <li key={s.id}>
                  {t('{0}: {1} mm{2}', [s.name, s.largestReadingMm, s.flagged ? t(' (flagged)') : ''])}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
