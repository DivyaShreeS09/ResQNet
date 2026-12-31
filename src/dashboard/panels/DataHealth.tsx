import React, { useState } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { t, when } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { go } from '../../lib/router';
import { useGet, useListing } from '../../lib/useApi';
import { btn } from '../../components/ui';
import { Waiting } from '../../components/OpenSource';
import { KIND, type H } from '../../components/SourceHealth';
import { type Src } from './DataCoverage';
import {
  IN_LIBRARY,
  LIVE_AGE,
  LIVE_COVER,
  LIVE_FALLBACK,
  LIVE_HAZARD,
  LIVE_USE,
  REQUEST,
  STATES,
  stateOfLive,
  stateOfRegistered,
  twinOf,
  WOULD_GIVE,
  type State,
} from '../../shared/sources';
import { KINDS, LIBRARY, PROPOSED, type LibraryCount } from '../../shared/library';

const DOT: Record<State, string> = {
  working: 'bg-safe',
  copy: 'bg-info',
  old: 'bg-warning',
  idle: 'bg-text-muted',
  failed: 'bg-critical',
  past: 'bg-info',
  permission: 'bg-warning',
  blocked: 'bg-critical',
  none: 'bg-text-muted',
};
const PARTS = [
  ['live', 'Connected'],
  ['library', 'Dataset library'],
  ['roadmap', 'Not connected yet'],
] as const;
type Part = (typeof PARTS)[number][0];
/** Sources whose answer changes what the outlook says stand first. */
const KEY = ['weather', 'gfs', 'airport', 'river', 'marine', 'quake', 'fire', 'gdacs'];
const rank = (k: string) => KEY.indexOf(k) + 1 || 99;
const n = (x: number) => x.toLocaleString('en-IN');
/** A code without words of its own, such as http_502, is shown with its number. */
const requestOf = (h: H) =>
  h.lastError
    ? `${REQUEST[h.lastError] ? t(REQUEST[h.lastError]) : t('The source gave an error: {0}', [h.lastError.replace(/_/g, ' ')])}${h.lastAttemptAt ? `, ${when(h.lastAttemptAt)}` : ''}`
    : h.lastAttemptAt
      ? t('Answered, {0}', [when(h.lastAttemptAt)])
      : t('Not asked since the server started');

/** One line that opens to its details. */
const Row = ({
  name,
  use,
  side,
  dot,
  facts,
  url,
  children,
}: {
  name: string;
  use: string;
  side: React.ReactNode;
  dot?: State;
  facts: readonly (readonly [string, string])[];
  url?: string | null;
  children?: React.ReactNode;
}) => (
  <li>
    <details className="group py-2.5 text-sm">
      <summary className="grid cursor-pointer list-none grid-cols-[1rem_1fr] items-baseline gap-x-2 gap-y-0.5 md:grid-cols-[1rem_minmax(0,1.1fr)_minmax(0,1.4fr)_12rem]">
        <ChevronDown size={14} aria-hidden className="self-center group-open:rotate-180" />
        <b className="wrap-anywhere">{name}</b>
        <span className="text-text-muted max-md:col-start-2">{use}</span>
        <span className="flex items-center gap-2 text-xs max-md:col-start-2 md:justify-end md:text-right">
          {dot && <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${DOT[dot]}`} />}
          {side}
        </span>
      </summary>
      <dl className="mt-2 grid gap-x-6 gap-y-1 pl-6 text-sm sm:grid-cols-[11rem_1fr]">
        {facts
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-text-muted">{k}</dt>
              <dd className="wrap-anywhere">{v}</dd>
            </div>
          ))}
        {url && (
          <div className="contents">
            <dt className="text-text-muted">{t('Website')}</dt>
            <dd>
              <a className="underline wrap-anywhere" href={url} target="_blank" rel="noreferrer">
                {url}
              </a>
            </dd>
          </div>
        )}
      </dl>
      {children}
    </details>
  </li>
);
const Pick = ({
  label,
  value,
  set,
  options,
}: {
  label: string;
  value: string;
  set: (v: string) => void;
  options: readonly (readonly [string, string])[];
}) => (
  <label className="flex items-center gap-2 text-sm">
    {label}
    <select className={btn} value={value} onChange={e => set(e.target.value)}>
      <option value="">{t('All')}</option>
      {options.map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  </label>
);

function Live({ rows }: { rows: H[] }) {
  const state = (h: H) => stateOfLive(h, Date.now()),
    count = (s: State) => rows.filter(h => state(h) === s).length;
  return (
    <>
      <p className="text-sm">
        <b>{t('{0} of {1} sources answered recently.', [count('working'), rows.length])}</b>{' '}
        {(['copy', 'old', 'idle', 'failed'] as const)
          .filter(s => count(s))
          .map(s => `${t(STATES[s][0])}: ${count(s)}.`)
          .join(' ')}
      </p>
      <ul className="divide-y divide-op-border">
        {[...rows]
          .sort((a, b) => rank(a.key) - rank(b.key))
          .map(h => (
            <Row
              key={h.key}
              name={h.name}
              use={t(LIVE_USE[h.key] ?? '')}
              dot={state(h)}
              side={
                <>
                  {t(STATES[state(h)][0])}
                  {h.lastSuccessAt && `, ${when(h.lastSuccessAt)}`}
                </>
              }
              url={h.url}
              facts={[
                [t('Status'), t(STATES[state(h)][1])],
                [t('Newest request'), requestOf(h)],
                [t('Age of the data'), t(LIVE_AGE[h.key] ?? '')],
                ...(h.newestDay ? [[t('Newest day held'), h.newestDay] as [string, string]] : []),
                [t('Last answer'), h.lastSuccessAt ? when(h.lastSuccessAt) : t('None yet')],
                [
                  t('Refreshed every'),
                  h.everyMin < 60 ? t('{0} min', [h.everyMin]) : t('{0} h', [Math.round(h.everyMin / 60)]),
                ],
                [t('Area and time covered'), t(LIVE_COVER[h.key]?.[0] ?? '')],
                [t('How complete'), t(LIVE_COVER[h.key]?.[1] ?? '')],
                [t('Known limits'), t(h.limits)],
                [t('If it does not answer'), t(LIVE_FALLBACK[h.key] ?? '')],
                [t('Hazards'), (LIVE_HAZARD[h.key] ?? []).map(x => t(x)).join(', ')],
                [t('Kind'), t(KIND[h.kind] ?? h.kind)],
                [t('Provider'), h.attribution ?? ''],
                [t('Licence'), h.licence],
              ]}
            />
          ))}
      </ul>
    </>
  );
}

function Library() {
  const s = useGet<{ countedAt: string; data: Record<string, LibraryCount> }>('/open/library'),
    [kind, setKind] = useState(''),
    [hazard, setHazard] = useState(''),
    [q, setQ] = useState('');
  const held = s.value && LIBRARY.filter(x => x.fixed || s.value!.data[x.key]?.n);
  const shown = LIBRARY.filter(
    x =>
      (!kind || x.kind === kind) &&
      (!hazard || x.hazards.includes(hazard)) &&
      (!q ||
        [x.name, t(x.name), x.provider, x.fields, x.covers]
          .join(' ')
          .toLowerCase()
          .includes(q.toLowerCase())),
  );
  return (
    <>
      <p className="text-sm">
        {held && (
          <>
            <b>{t('{0} of {1} datasets are held here.', [held.length, LIBRARY.length])}</b>{' '}
            {Object.entries(KINDS)
              .map(([k, v]) => `${t(v)}: ${held.filter(x => x.kind === k).length}.`)
              .join(' ')}
          </>
        )}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          className={`${btn} min-w-56 grow sm:grow-0`}
          aria-label={t('Search the datasets')}
          placeholder={t('Search the datasets')}
          value={q}
          onChange={e => setQ(e.target.value)}
        />
        <Pick
          label={t('Kind')}
          value={kind}
          set={setKind}
          options={Object.entries(KINDS).map(([k, v]) => [k, t(v)])}
        />
        <Pick
          label={t('Hazard')}
          value={hazard}
          set={setHazard}
          options={[...new Set(LIBRARY.flatMap(x => x.hazards))].map(h => [h, t(h)])}
        />
      </div>
      {!s.value && <Waiting s={s} what={t('Record counts')} />}
      {!shown.length && <p className="text-sm">{t('No dataset fits this choice.')}</p>}
      <ul className="divide-y divide-op-border" data-testid="library">
        {shown.map(x => {
          const c = s.value?.data[x.key],
            size = x.fixed?.n ?? c?.n,
            from = x.fixed?.from ?? c?.from,
            to = x.fixed?.to ?? c?.to;
          return (
            <Row
              key={x.key}
              name={t(x.name)}
              use={t(x.use)}
              side={
                size ? (
                  <b>{`${n(size)} ${t(x.unit)}`}</b>
                ) : s.value ? (
                  t('Not held on this server')
                ) : (
                  t('Not counted')
                )
              }
              url={x.url}
              facts={[
                [t('Period covered'), from && to ? t('{0} to {1}', [from, to]) : ''],
                [t('Area'), t(x.covers)],
                [t('What it holds'), t(x.fields)],
                [
                  t('Missing values'),
                  x.gap && c?.missing != null && c.n
                    ? `${n(c.missing)} ${t(x.gap)} (${Math.round((100 * c.missing) / c.n)}%)`
                    : '',
                ],
                [t('Known limits'), t(x.limits)],
                [t('Provider'), x.provider],
                [t('Licence'), t(x.licence)],
              ]}
            >
              <button className={`${btn} ml-6 mt-2`} onClick={() => go(x.to)}>
                {t('Open the page that uses it')}
              </button>
            </Row>
          );
        })}
      </ul>
    </>
  );
}

function Roadmap({ rows }: { rows: (Src & { temporal_coverage?: string | null })[] }) {
  const [state, setState] = useState(''),
    of = (r: Src) => stateOfRegistered(r.access_status, r.licence),
    order: State[] = ['permission', 'blocked', 'none', 'past'],
    shown = rows.filter(r => !state || of(r) === state);
  return (
    <>
      <p className="text-sm">
        {t('Nothing from these sources is shown as current data. Each says what stands in the way.')}
      </p>
      <Pick
        label={t('Reason')}
        value={state}
        set={setState}
        options={[
          ...order
            .filter(s => rows.some(r => of(r) === s))
            .map(s => [s, `${t(STATES[s][0])} (${rows.filter(r => of(r) === s).length})`] as const),
          ['proposed', `${t('Could be added')} (${PROPOSED.length})`] as const,
        ]}
      />
      <ul className="divide-y divide-op-border">
        {(!state || state === 'proposed') &&
          PROPOSED.map(p => (
            <Row
              key={p.name}
              name={p.name}
              use={t(p.gives)}
              side={t('Could be added')}
              url={p.url}
              facts={[
                [t('Provider'), p.owner],
                [t('What we found'), t(p.found)],
                [t('What is needed'), t(p.needs)],
              ]}
            />
          ))}
        {[...shown]
          .sort((a, b) => order.indexOf(of(a)) - order.indexOf(of(b)))
          .map(r => (
            <Row
              key={r.id}
              name={r.name}
              use={t(WOULD_GIVE.find(([re]) => re.test(`${r.organisation} ${r.name}`))?.[1] ?? '')}
              dot={of(r)}
              side={t(STATES[of(r)][0])}
              url={r.website}
              facts={[
                [t('Provider'), r.organisation],
                [t('Why it is not in use'), t(STATES[of(r)][1])],
                [t('Period covered'), r.temporal_coverage ?? ''],
                [t('Checked'), r.access_verified_on ? String(r.access_verified_on).slice(0, 10) : ''],
                [t('Known limits'), r.known_limitations ?? ''],
                [t('Licence'), r.licence_note ?? ''],
              ]}
            />
          ))}
      </ul>
    </>
  );
}

/** Data in three parts that are never counted together: what answers now, what is held, and what is missing. */
export default function DataHealth() {
  const { configError } = useAuth(),
    [again, setAgain] = useState(0),
    [part, setPart] = useState<Part>(
      () => PARTS.find(p => p[0] === new URLSearchParams(window.location.search).get('part'))?.[0] ?? 'live',
    ),
    live = useGet<{ data: H[] }>(`/open/sources?v=${again}`),
    reg = useListing<Src & { temporal_coverage?: string | null }>('/sources'),
    missing = (reg.value?.data ?? []).filter(r => !twinOf(r.name) && !IN_LIBRARY.test(r.name)),
    count: Partial<Record<Part, number>> = {
      live: live.value?.data.length,
      roadmap: reg.value ? missing.length + PROPOSED.length : undefined,
    };
  return (
    <div className="space-y-4" data-testid="source-health">
      <p className="font-semibold" data-testid="health-short">
        {t('No official warning, river gauge or dam report is connected.')}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t('Show')} className="flex flex-wrap gap-1.5">
          {PARTS.map(([k, label]) => (
            <button
              key={k}
              aria-pressed={part === k}
              onClick={() => setPart(k)}
              className={`${btn} min-h-11! ${part === k ? 'border-brand! bg-brand/15! font-semibold' : ''}`}
            >
              {t(label)}
              {k !== 'library' && ` (${count[k] ?? '…'})`}
            </button>
          ))}
        </div>
        <button className={`${btn} ml-auto`} onClick={() => setAgain(again + 1)}>
          <RefreshCw size={13} aria-hidden className="inline" /> {t('Check again')}
        </button>
      </div>
      <section className="panel space-y-3 p-5" aria-label={t(PARTS.find(p => p[0] === part)![1])}>
        {part === 'library' ? (
          <Library />
        ) : part === 'roadmap' ? (
          reg.value ? (
            <Roadmap rows={missing} />
          ) : (
            <Waiting s={reg} what={t('Source registry')} />
          )
        ) : live.value ? (
          <Live rows={live.value.data} />
        ) : (
          <Waiting s={live} what={t('Source list')} />
        )}
      </section>
      {configError && <p role="alert">{t('No connection')}</p>}
    </div>
  );
}
