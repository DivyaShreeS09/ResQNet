import { useEffect, useState } from 'react';
import { nice, t } from '../../lib/i18n';
import L from 'leaflet';
import { api, apiBlobUrl } from '../../lib/api';
import { EDGE, mark } from '../../lib/localMap';
import LocalMap from '../../components/LocalMap';
import { useAuth } from '../../lib/auth';
import { btn } from '../../components/ui';
import { EmergencyHelp } from '../../components/EmergencyHelp';
import { emergency } from '../../shared/emergency';
import { Status, useGet } from '../../lib/useApi';
import type { HazardCapability } from '../../shared/hazards';

/** Historical and supplementary analysis for authorised staff. Every number comes from the server with its source; nothing here is a warning or a forecast. */
const box = 'max-w-full';
const cell = 'border-t border-op-border align-top';
export const IntelNote = () => (
  <div role="note" className="border-l-4 border-gold bg-gold/8 px-4 py-2.5 text-[13px]">
    <b>{t('HISTORICAL ANALYSIS.')}</b>{' '}
    {t(
      'Not a warning, forecast or current situation report. Records from NASA, NOAA, USGS, Copernicus and OpenStreetMap are not Government of India observations.',
    )}
  </div>
);

/** One series, one hue. Hover shows the value; the same numbers are in the table underneath. */
function Bars({
  title,
  unit,
  rows,
}: {
  title: string;
  unit: string;
  rows: { label: string; value: number }[];
  key?: string;
}) {
  if (!rows.length) return <p className="text-sm">{t('{0}: no data.', [title])}</p>;
  const W = 720,
    H = 180,
    B = 22,
    T = 18,
    L0 = 44,
    max = Math.max(...rows.map(r => r.value), 1),
    step = (W - L0) / rows.length,
    w = Math.min(24, step - 2),
    every = Math.ceil(rows.length / 12);
  return (
    <figure className="max-w-3xl">
      <figcaption className="text-sm font-semibold">{title}</figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={t('{0}. Highest {1} {2}. Values are in the table below.', [
          title,
          max.toLocaleString(),
          unit,
        ])}
        className="w-full"
      >
        <line x1={L0} x2={W} y1={T} y2={T} stroke="var(--color-op-border)" />
        <line x1={L0} x2={W} y1={H - B} y2={H - B} stroke="var(--color-text-muted)" />
        <text x={L0 - 4} y={T + 4} fontSize={11} textAnchor="end" fill="var(--color-text-muted)">
          {max.toLocaleString()}
        </text>
        <text x={L0 - 4} y={H - B} fontSize={11} textAnchor="end" fill="var(--color-text-muted)">
          0
        </text>
        {rows.map((r, i) => {
          const x = L0 + i * step,
            h = (r.value / max) * (H - B - T),
            y = H - B - h,
            k = Math.min(4, h),
            x0 = x + (step - w) / 2;
          return (
            <g key={r.label}>
              <path
                d={`M${x0},${H - B}V${y + k}Q${x0},${y} ${x0 + k},${y}H${x0 + w - k}Q${x0 + w},${y} ${x0 + w},${y + k}V${H - B}Z`}
                fill="var(--color-info)"
              />
              <rect x={x} y={T} width={step} height={H - B - T} fill="transparent">
                <title>
                  {r.label}: {r.value.toLocaleString()} {unit}
                </title>
              </rect>
              {i % every === 0 && (
                <text
                  x={x + step / 2}
                  y={H - 7}
                  fontSize={11}
                  textAnchor={i === rows.length - 1 && step < 40 ? 'end' : 'middle'}
                  fill="var(--color-text-muted)"
                >
                  {r.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <details className="text-xs">
        <summary>{t('Table')}</summary>
        <table className="mt-1">
          <thead>
            <tr>
              <th className="pr-4 text-left">{t('Label')}</th>
              <th className="text-right">{unit}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.label}>
                <td className="pr-4">{r.label}</td>
                <td className="text-right tabular-nums">{r.value.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

const tip = (s: string) => {
  const e = document.createElement('span');
  e.textContent = s;
  return e;
};

interface Holding {
  kind: string;
  organisation: string;
  source: string;
  classification: string;
  records: number;
  first: string;
  last: string;
}
const STATUS: Record<HazardCapability['status'], string> = {
  historical_analysis: 'Past records only',
  reference_only: 'Reference only',
  no_data: 'No data held',
};
export function Overview() {
  const s = useGet<{ hazards: HazardCapability[]; holdings: Holding[] }>('/intel/hazards');
  if (!s.value) return <Status s={s} what={t('the hazard register')} />;
  const withData = s.value.hazards.filter(h => h.status !== 'no_data').length;
  return (
    <div className="space-y-5">
      <p className="text-sm">
        {t('ResQNet holds past records for {0} of {1} hazards.', [withData, s.value.hazards.length])}{' '}
        <b>{t('The tables below are about past records only. Forecasts are listed above.')}</b>
      </p>
      <section aria-labelledby="iv-h">
        <h2 id="iv-h" className="mb-1 font-semibold">
          {t('What is held')}
        </h2>
        <div
          tabIndex={0}
          role="group"
          aria-label={t('Table, scrolls sideways or down')}
          className="overflow-x-auto"
        >
          <table className="w-full text-left text-xs">
            <thead>
              <tr>
                <th className="p-1">{t('Records')}</th>
                <th>{t('Source')}</th>
                <th>{t('Type of source')}</th>
                <th className="text-right">{t('Count')}</th>
                <th className="pl-3">{t('First')}</th>
                <th>{t('Newest')}</th>
              </tr>
            </thead>
            <tbody>
              {s.value.holdings.map(h => (
                <tr key={h.source} className={cell}>
                  <td className="p-1">{nice(h.kind)}</td>
                  <td>
                    {h.source} ({h.organisation})
                  </td>
                  <td>
                    {h.classification.startsWith('official')
                      ? t('Government of India')
                      : t('Supplementary, not Indian government')}
                  </td>
                  <td className="text-right tabular-nums">{h.records.toLocaleString()}</td>
                  <td className="pl-3">{h.first}</td>
                  <td>{h.last}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {s.value.holdings.length === 0 && (
          <p className="text-sm">{t('No hazard records are loaded in this database.')}</p>
        )}
      </section>
      <section aria-labelledby="iv-c">
        <h2 id="iv-c" className="mb-1 font-semibold">
          {t('Capability by hazard')}
        </h2>
        <div
          tabIndex={0}
          role="group"
          aria-label={t('Table, scrolls sideways or down')}
          className="overflow-x-auto"
        >
          <table className="w-full min-w-[56rem] text-left text-xs" data-testid="hazard-matrix">
            <thead>
              <tr>
                <th className="p-1">{t('Hazard')}</th>
                <th>{t('Status')}</th>
                <th>{t('What you can do here')}</th>
                <th>{t('Evidence needed')}</th>
                <th>{t('Monitoring')}</th>
                <th>{t('Limits')}</th>
                <th>{t('Responsible body')}</th>
              </tr>
            </thead>
            <tbody>
              {s.value.hazards.map(h => (
                <tr key={h.key} className={cell}>
                  <th scope="row" className="p-1 font-semibold">
                    {t(h.name)}
                  </th>
                  <td className="pr-2">{t(STATUS[h.status])}</td>
                  <td className="pr-2">
                    {h.analysis.length ? h.analysis.map(x => t(x)).join('; ') : t('Nothing yet')}
                  </td>
                  <td className="pr-2">{t(h.evidence)}</td>
                  <td className="pr-2">{t(h.monitoring)}</td>
                  <td className="pr-2">{t(h.limits)}</td>
                  <td>{t(h.authority)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

interface Ev {
  slug: string;
  name: string;
  hazards: string[];
  startsOn: string;
  endsOn: string;
  datesBasis: string;
  areas: string[];
  facts: { statement: string; ref: string }[];
  uncertainty: string;
  cycloneSid: string | null;
  evidence: { satellite?: string };
  refs: {
    ref: string;
    organisation: string;
    title: string;
    url: string;
    authority: string;
    excerpt: string;
  }[];
  hydrology: { quantity: string; readings: number; stations: number }[] | null;
}
interface Rec {
  id: string;
  observedAt: string | null;
  observedOn: string;
  lat: number;
  lon: number;
  properties: Record<string, any>;
  source: string;
  official: boolean;
}
const AUTH: Record<string, string> = {
  government_of_india: 'Government of India',
  intergovernmental: 'Intergovernmental',
  supplementary_scientific: 'Supplementary scientific',
};
function Track({ sid, zoom = 5 }: { sid: string; zoom?: number; key?: string }) {
  const track = useGet<{ data: Rec[] }>(`/intel/records?kind=cyclone_position&sid=${sid}`);
  return (
    <>
      <LocalMap
        label={t('Cyclone track')}
        center={[11, 82]}
        zoom={zoom}
        deps={[track.value]}
        draw={(g, m) => {
          const p = [...(track.value?.data ?? [])].reverse();
          if (!p.length) return;
          const ll = p.map(x => [x.lat, x.lon] as [number, number]);
          L.polyline(ll, { color: mark(), weight: 2 }).addTo(g);
          p.forEach(x =>
            L.circleMarker([x.lat, x.lon], {
              radius: 4,
              color: EDGE,
              weight: 1,
              fillColor: mark(),
              fillOpacity: 1,
            })
              .bindTooltip(
                tip(
                  t('{0} UTC. Wind: {1}', [
                    (x.observedAt ?? '').replace('T', ' ').slice(0, 16),
                    x.properties.windNewDelhiKt != null
                      ? t('{0} kt (New Delhi)', [x.properties.windNewDelhiKt])
                      : x.properties.windUsaKt != null
                        ? t('{0} kt (US)', [x.properties.windUsaKt])
                        : t('not given'),
                  ]),
                ),
              )
              .addTo(g),
          );
          m.fitBounds(L.latLngBounds(ll).pad(0.1));
        }}
      />
      <p className="text-xs text-text-muted">
        {t('Track: IBTrACS v04r01, NOAA. Supplementary; not an official IMD publication.')}
      </p>
      {track.error && <Status s={track} what={t('the track')} />}
    </>
  );
}
export function Events() {
  const s = useGet<{ data: Ev[] }>('/intel/events');
  const [a, setA] = useState<string | null>(null);
  const [b, setB] = useState('');
  if (!s.value) return <Status s={s} what={t('past events')} />;
  const ev = s.value.data;
  if (!ev.length)
    return (
      <p className="text-sm" data-testid="no-events">
        {t('No event records are loaded in this database.')}
      </p>
    );
  const one = ev.find(e => e.slug === a) ?? ev[0],
    two = ev.find(e => e.slug === b);
  const card = (e: Ev) => (
    <article key={e.slug} className="max-w-4xl space-y-3 text-sm" data-testid="event-card">
      <h2 className="text-base font-semibold">{e.name}</h2>
      <p>{t('{0} to {1}. {2}.', [e.startsOn, e.endsOn, e.areas.join(', ')])}</p>
      <p className="text-xs text-text-muted">{t('Dates: {0}', [e.datesBasis])}</p>
      <ul className="list-disc pl-5">
        {e.facts.map((f, i) => (
          <li key={i}>
            {f.statement} <span className="text-xs text-text-muted">[{f.ref}]</span>
          </li>
        ))}
      </ul>
      <p>
        <b>{t('Uncertain:')}</b> {e.uncertainty}
      </p>
      <p>
        <b>{t('Readings we hold for these dates (all Tamil Nadu gauges):')}</b>{' '}
        {e.hydrology
          ? e.hydrology
              .map(h =>
                t('{0}: {1} from {2} stations', [nice(h.quantity), h.readings.toLocaleString(), h.stations]),
              )
              .join('; ')
          : t('none')}
        . {e.hydrology ? t('They fall in the same dates; that does not show the event caused them.') : ''}
      </p>
      {e.evidence?.satellite && <p>{t('Radar maps for this event are in the Satellite view.')}</p>}
      <div>
        <b>{t('Sources')}</b>
        <ul className="space-y-1 text-xs">
          {e.refs.map(r => (
            <li key={r.ref}>
              [{r.ref}]{' '}
              <a className="underline" href={r.url} target="_blank" rel="noreferrer">
                {r.title}
              </a>
              . {r.organisation} ({t(AUTH[r.authority])}). “{r.excerpt}”
            </li>
          ))}
        </ul>
      </div>
      {e.cycloneSid && <Track key={e.cycloneSid} sid={e.cycloneSid} />}
    </article>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-4 text-sm">
        <label>
          {t('Event')}{' '}
          <select className={box} value={one.slug} onChange={e => setA(e.target.value)}>
            {ev.map(e => (
              <option key={e.slug} value={e.slug}>
                {e.name}, {e.startsOn.slice(0, 4)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('Compare with')}{' '}
          <select className={box} value={b} onChange={e => setB(e.target.value)}>
            <option value="">{t('nothing')}</option>
            {ev
              .filter(e => e.slug !== one.slug)
              .map(e => (
                <option key={e.slug} value={e.slug}>
                  {e.name}, {e.startsOn.slice(0, 4)}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className={two ? 'grid gap-6 lg:grid-cols-2' : ''}>
        {card(one)}
        {two && two.slug !== one.slug && card(two)}
      </div>
    </div>
  );
}

const KINDS = {
  earthquake: 'Earthquakes',
  cyclone_position: 'Cyclones',
  tsunami_observation: 'Tsunami heights',
  fire_detection: 'Satellite heat detections',
} as const;
type Kind = keyof typeof KINDS;
const lineFor = (k: Kind, r: Rec) => {
  const p = r.properties;
  return k === 'earthquake'
    ? t('Magnitude {0}, {1} km deep. {2}', [p.magnitude, p.depthKm ?? '?', p.place])
    : k === 'tsunami_observation'
      ? `${p.place}: ${p.heightM != null ? t('{0} m high', [p.heightM]) : t('height not given')}`
      : t('Confidence {0}, {1} MW', [p.confidence === 'h' ? t('high') : t('normal'), p.frpMw ?? '?']);
};
export function Records() {
  const [k, setK] = useState<Kind>('earthquake');
  const [year, setYear] = useState('2025');
  const [sid, setSid] = useState('');
  const cy = useGet<{ data: { sid: string; name: string; startsOn: string; positions: number }[] }>(
    k === 'cyclone_position' ? '/intel/cyclones' : null,
  );
  const fc = useGet<{ data: { year: number; month: number; n: number }[] }>(
    k === 'fire_detection' ? '/intel/fire-counts' : null,
  );
  const s = useGet<{ data: Rec[]; total: number; shown: number }>(
    k === 'cyclone_position'
      ? null
      : `/intel/records?kind=${k}&limit=5000${k === 'fire_detection' ? `&from=${year}-01-01&to=${year}-12-31` : ''}`,
  );
  const rows = s.value?.data ?? [];
  const storms = cy.value?.data ?? [];
  const storm = sid || storms[0]?.sid;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-4 text-sm">
        <label>
          {t('Show')}{' '}
          <select className={box} value={k} onChange={e => setK(e.target.value as Kind)}>
            {(Object.keys(KINDS) as Kind[]).map(x => (
              <option key={x} value={x}>
                {t(KINDS[x])}
              </option>
            ))}
          </select>
        </label>
        {k === 'fire_detection' && (
          <label>
            {t('Year')}{' '}
            <select className={box} value={year} onChange={e => setYear(e.target.value)}>
              {[2025, 2024, 2023, 2022, 2021, 2020, 2019].map(y => (
                <option key={y}>{y}</option>
              ))}
            </select>
          </label>
        )}
        {k === 'cyclone_position' && (
          <label>
            {t('Storm')}{' '}
            <select className={box} value={storm ?? ''} onChange={e => setSid(e.target.value)}>
              {storms.map(c => (
                <option key={c.sid} value={c.sid}>
                  {c.startsOn} {c.name === 'UNNAMED' || c.name === 'NOT_NAMED' ? t('unnamed') : c.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {k === 'cyclone_position' ? (
        cy.value ? (
          storm ? (
            <Track key={storm} sid={storm} />
          ) : (
            <p className="text-sm">{t('No storms are loaded.')}</p>
          )
        ) : (
          <Status s={cy} what={t('storms')} />
        )
      ) : (
        <>
          <Status s={s} what={t(KINDS[k])} />
          {s.value && (
            <p className="text-sm" data-testid="record-count">
              {t('{0} of {1} records shown.{2}', [
                s.value.shown.toLocaleString(),
                s.value.total.toLocaleString(),
                k === 'fire_detection'
                  ? t(
                      ' Newest first. A detection may be crop burning or industry; clusters are not confirmed fires.',
                    )
                  : '',
              ])}
            </p>
          )}
          <LocalMap
            label={t('Map of {0}', [t(KINDS[k])])}
            center={[11, 79]}
            zoom={7}
            deps={[s.value]}
            draw={g =>
              rows.forEach(r =>
                L.circleMarker([r.lat, r.lon], {
                  radius:
                    k === 'earthquake'
                      ? Math.max(4, (r.properties.magnitude ?? 1) * 1.6)
                      : k === 'fire_detection'
                        ? 2
                        : 5,
                  color: k === 'fire_detection' ? mark() : EDGE,
                  fillColor: mark(),
                  weight: 1,
                  fillOpacity: 0.65,
                })
                  .bindTooltip(
                    tip(
                      `${r.observedOn}. ${lineFor(k, r)}. ${r.source}${r.official ? t(' (official)') : t(' (supplementary)')}`,
                    ),
                  )
                  .addTo(g),
              )
            }
          />
          {fc.value && (
            <Bars
              title={t('Heat detections in Tamil Nadu by month, all years 2019 to 2025')}
              unit={t('detections')}
              rows={['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map(
                (m, i) => ({
                  label: t(m),
                  value: fc.value!.data.filter(x => x.month === i + 1).reduce((a, x) => a + x.n, 0),
                }),
              )}
            />
          )}
          {k !== 'fire_detection' && rows.length > 0 && (
            <div
              tabIndex={0}
              role="group"
              aria-label={t('Table, scrolls sideways or down')}
              className="max-h-72 overflow-auto"
            >
              <table className="w-full text-left text-xs">
                <thead>
                  <tr>
                    <th className="p-1">{t('Date')}</th>
                    <th>{t('Record')}</th>
                    <th>{t('Source')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.source + r.id} className={cell}>
                      <td className="p-1">{r.observedOn}</td>
                      <td>{lineFor(k, r)}</td>
                      <td>
                        {r.source}
                        {r.official ? '' : t(' (supplementary)')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function useImages(names: (string | undefined)[]) {
  const [s, set] = useState<{ key: string; urls: (string | null)[]; error: boolean }>({
    key: '',
    urls: [],
    error: false,
  });
  const key = names.join('|');
  useEffect(() => {
    let live = true;
    const made: string[] = [];
    Promise.all(
      names.map(n =>
        n
          ? apiBlobUrl(`/intel/science-image/${n}`).then(u => {
              made.push(u);
              return u;
            })
          : null,
      ),
    ).then(
      urls => {
        if (live) set({ key, urls, error: false });
        else made.forEach(u => URL.revokeObjectURL(u));
      },
      () => live && set({ key, urls: [], error: true }),
    );
    return () => {
      live = false;
      made.forEach(u => URL.revokeObjectURL(u));
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { urls: s.key === key ? s.urls : [], loading: s.key !== key, error: s.key === key && s.error };
}
type Bounds = [[number, number], [number, number]];
interface S1 {
  referenceDate: string;
  resolutionM: number;
  minMappingUnitHa: number;
  calibration: { heldOutPermanentWaterRecall: number; heldOutDryLandFalseWater: number };
  scenes: {
    date: string;
    radarImage: string;
    bounds: Bounds;
    overlay?: string;
    overlayBounds?: Bounds;
    newWaterHa?: number;
  }[];
}
interface S2 {
  scenes: {
    date: string;
    falseColour: string;
    water: string;
    bounds: Bounds;
    reservoirs: Record<string, { waterHa: number; clearViewShare: number }>;
  }[];
}
interface Exp {
  limits: string;
  dates: {
    date: string;
    roads: { c: string; km: number }[];
    places: {
      osm: string;
      kind: string;
      name: string | null;
      metresFromMappedWater: number;
      lat: number;
      lon: number;
    }[];
  }[];
}
export function SatelliteStudies() {
  const [v, setV] = useState<'flood' | 'reservoir'>('flood');
  return (
    <div className="space-y-3">
      <label className="text-sm">
        {t('Study')}{' '}
        <select className={box} value={v} onChange={e => setV(e.target.value as 'flood' | 'reservoir')}>
          <option value="flood">{t('Chennai floods 2015, radar')}</option>
          <option value="reservoir">{t('Chennai reservoirs 2018 and 2019, optical')}</option>
        </select>
      </label>
      {v === 'flood' ? <Flood /> : <Reservoirs />}
    </div>
  );
}
function Flood() {
  const s = useGet<{ result: S1 }>('/intel/science/s1-flood-2015'),
    x = useGet<{ result: Exp }>('/intel/science/exposure-2015');
  const [i, setI] = useState(3);
  const [radar, setRadar] = useState(true);
  const [water, setWater] = useState(true);
  const r = s.value?.result,
    sc = r?.scenes[i];
  const im = useImages([sc?.radarImage, sc?.overlay]);
  const ex = x.value?.result.dates.find(d => d.date === sc?.date);
  if (!r || !sc) return <Status s={s} what={t('the radar study')} />;
  return (
    <div className="space-y-3">
      <p className="text-sm">
        {t(
          "Red areas are open water that was not there on {0}; blue lines and shapes are rivers and lakes on today's map. Red areas include lakes filling normally in the monsoon and wet fields.",
          [r.referenceDate],
        )}{' '}
        <b>{t('Water between buildings is mostly missed, so a dry-looking street may have been flooded.')}</b>
      </p>
      <div className="flex flex-wrap gap-4 text-sm">
        <label>
          {t('Date')}{' '}
          <select className={box} value={i} onChange={e => setI(+e.target.value)}>
            {r.scenes.map((q, n) => (
              <option key={q.date} value={n}>
                {q.date}
                {q.overlay ? '' : t(' (before)')}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={radar} onChange={e => setRadar(e.target.checked)} />{' '}
          {t('Radar image')}
        </label>
        <label>
          <input type="checkbox" checked={water} onChange={e => setWater(e.target.checked)} />{' '}
          {t('New water')}
        </label>
        <span role="status">
          {im.loading ? t('Loading image…') : im.error ? t('Image not available.') : ''}
        </span>
      </div>
      <LocalMap
        label={t('Radar water map of the Chennai area')}
        center={[13.05, 80.17]}
        zoom={11}
        chennai
        deps={[im.urls, radar, water]}
        draw={g => {
          if (radar && im.urls[0]) L.imageOverlay(im.urls[0], sc.bounds, { opacity: 0.75 }).addTo(g);
          if (water && im.urls[1] && sc.overlayBounds)
            L.imageOverlay(im.urls[1], sc.overlayBounds, { opacity: 0.9 }).addTo(g);
          ex?.places.forEach(p =>
            L.circleMarker([p.lat, p.lon], {
              radius: 5,
              color: '#000',
              weight: 2,
              fillColor: '#fff',
              fillOpacity: 1,
            })
              .bindTooltip(
                tip(
                  t('{0}: {1}, {2} m from mapped water', [
                    nice(p.kind),
                    p.name ?? t('unnamed'),
                    p.metresFromMappedWater,
                  ]),
                ),
              )
              .addTo(g),
          );
        }}
      />
      <p className="text-xs text-text-muted">
        {t(
          'Contains modified Copernicus Sentinel data 2015, processed by ResQNet at {0} m; patches under {1} ha are left out.',
          [r.resolutionM, r.minMappingUnitHa],
        )}
      </p>
      <Bars
        title={t('New open water by date (hectares)')}
        unit={t('hectares')}
        rows={r.scenes
          .filter(q => q.newWaterHa)
          .map(q => ({ label: q.date, value: Math.round(q.newWaterHa!) }))}
      />
      <p className="text-sm">
        {t(
          'Check against pixels kept aside: the method found {0}% of known permanent water and wrongly marked {1}% of dry land.',
          [
            Math.round(r.calibration.heldOutPermanentWaterRecall * 100),
            (r.calibration.heldOutDryLandFalseWater * 100).toFixed(1),
          ],
        )}
      </p>
      <section aria-labelledby="ex-h">
        <h2 id="ex-h" className="font-semibold">
          {t('Roads and public places near this water')}
        </h2>
        {!x.value ? (
          <Status s={x} what={t('the comparison')} />
        ) : !ex ? (
          <p className="text-sm">{t('Choose a date after {0}.', [r.referenceDate])}</p>
        ) : (
          <>
            <p className="text-sm">
              {t('{0} km of main road and {1} mapped public places within 100 m.', [
                ex.roads.reduce((a, q) => a + q.km, 0).toFixed(1),
                ex.places.length,
              ])}{' '}
              {t(x.value.result.limits)}
            </p>
            <table className="text-left text-xs">
              <tbody>
                {ex.places.map(p => (
                  <tr key={p.osm} className={cell}>
                    <td className="p-1">{nice(p.kind)}</td>
                    <td className="pr-3">{p.name ?? t('unnamed')}</td>
                    <td>{p.metresFromMappedWater} m</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>
    </div>
  );
}
function Reservoirs() {
  const s = useGet<{ result: S2 }>('/intel/science/s2-reservoirs-2019');
  const [i, setI] = useState(0);
  const [water, setWater] = useState(true);
  const sc = s.value?.result.scenes[i];
  const im = useImages([sc?.falseColour, sc?.water]);
  if (!s.value || !sc) return <Status s={s} what={t('the reservoir study')} />;
  const all = s.value.result.scenes;
  return (
    <div className="space-y-3">
      <p className="text-sm">
        {t(
          'Water seen from space on three clear days. Area is not stored volume. In the image, plants are red. Blue is water the method found. Dark ground it did not mark, such as Red Hills on 2019-06-15, may be mud or very shallow water.',
        )}
      </p>
      <div className="flex flex-wrap gap-4 text-sm">
        <label>
          {t('Date')}{' '}
          <select className={box} value={i} onChange={e => setI(+e.target.value)}>
            {all.map((q, n) => (
              <option key={q.date} value={n}>
                {q.date}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={water} onChange={e => setWater(e.target.checked)} />{' '}
          {t('Water found')}
        </label>
        <span role="status">
          {im.loading ? t('Loading image…') : im.error ? t('Image not available.') : ''}
        </span>
      </div>
      <LocalMap
        label={t('Satellite image of the reservoirs west of Chennai')}
        center={[13.1, 80.12]}
        zoom={11}
        deps={[im.urls, water]}
        draw={g => {
          if (im.urls[0]) L.imageOverlay(im.urls[0], sc.bounds).addTo(g);
          if (water && im.urls[1]) L.imageOverlay(im.urls[1], sc.bounds).addTo(g);
        }}
      />
      <p className="text-xs text-text-muted">
        {t(
          'Contains modified Copernicus Sentinel data 2018 and 2019, processed by ResQNet. Reservoir outlines © OpenStreetMap contributors. Poondi is not included because no outline was found.',
        )}
      </p>
      <div className="grid gap-4 md:grid-cols-3">
        {Object.keys(all[0].reservoirs).map(k => (
          <Bars
            key={k}
            title={t('{0}: water area', [k])}
            unit={t('hectares')}
            rows={all.map(q => ({ label: q.date, value: q.reservoirs[k].waterHa }))}
          />
        ))}
      </div>
    </div>
  );
}

interface City {
  city: string;
  rainNormalMm: number;
  years: {
    year: number;
    hottestC: number;
    unusuallyHotDays: number;
    rainMm: number;
    rainPercentOfNormal: number;
  }[];
}
export function Climate() {
  const s = useGet<{ result: { source: string; method: string; limits: string; cities: City[] } }>(
    '/intel/science/climate-power',
  );
  const [c, setC] = useState('chennai');
  if (!s.value) return <Status s={s} what={t('climate history')} />;
  const r = s.value.result,
    city = r.cities.find(x => x.city === c) ?? r.cities[0];
  return (
    <div className="space-y-3">
      <p className="text-sm">{t(r.limits)}</p>
      <label className="text-sm">
        {t('City')}{' '}
        <select className={box} value={city.city} onChange={e => setC(e.target.value)}>
          {r.cities.map(x => (
            <option key={x.city} value={x.city}>
              {x.city[0].toUpperCase() + x.city.slice(1)}
            </option>
          ))}
        </select>
      </label>
      <Bars
        title={t('Unusually hot days each year')}
        unit={t('days')}
        rows={city.years.map(y => ({ label: String(y.year), value: y.unusuallyHotDays }))}
      />
      <Bars
        title={t('Rain each year (1991 to 2020 average: {0} mm)', [city.rainNormalMm.toLocaleString()])}
        unit={t('mm')}
        rows={city.years.map(y => ({ label: String(y.year), value: y.rainMm }))}
      />
      <p className="text-xs text-text-muted">
        {r.source}. {t(r.method)}
      </p>
    </div>
  );
}

const METHODS = {
  straightLine: 'Straight line between readings',
  gradientBoosting: 'Machine learning (gradient boosting)',
  ridge: 'Linear model (ridge)',
  carryLastReadingForward: 'Repeat the last reading',
};
export function Model() {
  const s = useGet<{
    result: {
      laterPeriod: Record<
        string,
        { all: Record<string, { n: number; maeM: number; interval90?: { coverageOnTest: number } }> }
      >;
    };
  }>('/intel/science/ml-river-gap');
  if (!s.value) return <Status s={s} what={t('the model study')} />;
  const g = s.value.result.laterPeriod;
  const gaps = Object.keys(g);
  return (
    <div className="space-y-3 text-sm">
      <p>
        {t(
          'Question: when a river gauge stops reporting, can missing hours be filled in? Hours were hidden from four gauges and each method guessed them. All tests use dates after the training data.',
        )}
      </p>
      <p>
        <b>
          {t('Result: machine learning was barely better than a straight line, so ResQNet does not use it.')}
        </b>{' '}
        {t('This is not a flood forecast.')}
      </p>
      <div
        tabIndex={0}
        role="group"
        aria-label={t('Table, scrolls sideways or down')}
        className="overflow-x-auto"
      >
        <table className="text-left text-xs">
          <caption className="text-left">{t('Average error in metres, by length of the gap')}</caption>
          <thead>
            <tr>
              <th className="p-1">{t('Method')}</th>
              {gaps.map(k => (
                <th key={k} className="px-3 text-right">
                  {k}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(Object.keys(METHODS) as (keyof typeof METHODS)[]).map(m => (
              <tr key={m} className={cell}>
                <td className="p-1">{t(METHODS[m])}</td>
                {gaps.map(k => (
                  <td key={k} className="px-3 text-right tabular-nums">
                    {g[k].all[m].maeM.toFixed(2)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        {t(
          'Ranges meant to hold the true value 90% of the time held it {0} to {1}% of the time, so they are too narrow. The gauges also contain impossible jumps, which raise every error.',
          [
            Math.round(
              100 * Math.min(...gaps.map(k => g[k].all.gradientBoosting.interval90!.coverageOnTest)),
            ),
            Math.round(
              100 * Math.max(...gaps.map(k => g[k].all.gradientBoosting.interval90!.coverageOnTest)),
            ),
          ],
        )}
      </p>
      <p>
        {t(
          'No flood prediction model was trained: ResQNet has no dated, located flood records it is allowed to learn from, and labels were not invented.',
        )}
      </p>
    </div>
  );
}

interface Ans {
  statements: { text: string; facts: { id: string; text: string; source: string }[] }[];
  removed: { reason: string }[];
  answered: boolean;
  notAnswerable: string | null;
  model: string;
}
const ASK = [
  'What happened in the Chennai floods of 2015?',
  'How did Chembarambakkam change between 2018 and 2019?',
  'Which river gauge had the longest gap in reporting?',
];
export function Assistant() {
  const { config } = useAuth();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [a, setA] = useState<Ans | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function ask(text: string) {
    setQ(text);
    setBusy(true);
    setA(null);
    setErr(null);
    try {
      setA(await api<Ans>('/ai/evidence', { method: 'POST', body: { question: text } }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (config?.features.ai === 'none')
    return (
      <p className="text-sm" data-testid="ai-off">
        {t('AI is switched off on this server. Everything else works without it.')}
      </p>
    );
  return (
    <div className="max-w-3xl space-y-3 text-sm">
      <p>
        {t(
          'Answers use only facts held by ResQNet. The wording is written by AI and can be wrong: read the fact under each sentence. It cannot issue warnings, approve data or say a place is safe.',
        )}
      </p>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={e => {
          e.preventDefault();
          void ask(q);
        }}
      >
        <label className="grow">
          {t('Question')}
          <input
            required
            minLength={3}
            maxLength={400}
            value={q}
            onChange={e => setQ(e.target.value)}
            className="w-full"
          />
        </label>
        <button
          disabled={busy}
          className="self-end rounded-md bg-brand px-4 py-2 font-semibold text-ink disabled:opacity-60"
        >
          {t('Ask')}
        </button>
      </form>
      {emergency(q) && <EmergencyHelp message={q} />}
      <div className="flex flex-wrap gap-2">
        {ASK.map(x => (
          <button key={x} disabled={busy} onClick={() => void ask(x)} className={btn}>
            {t(x)}
          </button>
        ))}
      </div>
      {busy && <p role="status">{t('Reading the evidence. This can take a minute.')}</p>}
      {err && <p role="alert">{err}</p>}
      {a && (
        <div role="status" className="space-y-3" data-testid="ai-answer">
          {a.answered ? (
            <ol className="space-y-3">
              {a.statements.map((s, i) => (
                <li key={i} className="panel p-3">
                  {s.text !== s.facts[0]?.text && <p lang="en">{s.text}</p>}
                  <ul className="mt-2 space-y-1 text-xs text-text-muted">
                    {s.facts.map(f => (
                      <li key={f.id}>
                        {t('Fact: {0}', [f.text])} <b>{t('Source:')}</b> {f.source}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          ) : (
            <p>{t(a.notAnswerable ?? '')}</p>
          )}
          {a.removed.length > 0 && (
            <p className="text-xs text-warning">
              {t('{0} AI sentence(s) were removed:', [a.removed.length])}{' '}
              {[...new Set(a.removed.map(r => t(r.reason)))].join('; ')}.
            </p>
          )}
          <p className="text-xs text-text-muted">
            {t('AI-written by {0}, not official. A person must check it.', [a.model])}
          </p>
        </div>
      )}
    </div>
  );
}
