import { useState } from 'react';
import { ChevronDown, DatabaseZap, RefreshCw } from 'lucide-react';
import { t, when } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { useGet, useListing } from '../../lib/useApi';
import { btn, Head } from '../../components/ui';
import { Waiting } from '../../components/OpenSource';
import { KIND, type H } from '../../components/SourceHealth';
import { LICENCE, type Src } from './DataCoverage';
import {
  IN_MAPS,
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

const DOT: Record<State, string> = {
  working: 'bg-safe',
  old: 'bg-warning',
  idle: 'bg-text-muted',
  failed: 'bg-critical',
  past: 'bg-info',
  permission: 'bg-warning',
  blocked: 'bg-critical',
  none: 'bg-text-muted',
};
interface Row {
  key: string;
  name: string;
  owner: string;
  url?: string | null;
  state: State;
  use: string;
  kind: string;
  last: string | null;
  every: string;
  licence: string;
  limits: string;
  /** The notes of registered sources are kept in English, as they were checked. */
  official?: boolean;
  covers: string;
  complete: string;
  hazards: readonly string[];
  fallback: string;
  /** Whether this server holds the files of a registered source. */
  here?: string;
  /** Result of the newest request. Empty for files that are never asked. */
  request: string;
  more: string[];
}
/** Sources whose answer changes what the outlook says stand first. */
const KEY = ['weather', 'gfs', 'river', 'marine', 'quake', 'fire', 'gdacs'];
const rank = (k: string) => KEY.indexOf(k) + 1 || 99;
/** A code without words of its own, such as http_502, is shown with its number. */
const requestOf = (h: H) =>
  h.lastError
    ? `${REQUEST[h.lastError] ? t(REQUEST[h.lastError]) : t('The source gave an error: {0}', [h.lastError.replace(/_/g, ' ')])}${h.lastAttemptAt ? `, ${when(h.lastAttemptAt)}` : ''}`
    : h.lastAttemptAt
      ? t('Answered, {0}', [when(h.lastAttemptAt)])
      : t('Not asked since the server started');
/** The one list of every source: those that answer now, those that hold past records, and those that are missing. A registered source is not a working one, so they are counted apart. */
export default function DataHealth() {
  const { configError } = useAuth(),
    [n, again] = useState(0),
    [show, setShow] = useState<State | 'all'>('all'),
    [hazard, setHazard] = useState(''),
    live = useGet<{ data: H[] }>(`/open/sources?v=${n}`),
    held = useListing<{ title: string; authority: string; imported: boolean }>('/evidence'),
    reg = useListing<Src & { geographic_coverage?: string; temporal_coverage?: string | null }>('/sources');
  const rows: Row[] = [
    ...(live.value?.data ?? []).map(h => ({
      key: h.key,
      name: h.name,
      owner: h.attribution ?? '',
      url: h.url,
      state: stateOfLive(h, Date.now()),
      use: LIVE_USE[h.key] ?? '',
      kind: KIND[h.kind] ?? h.kind,
      last: h.lastSuccessAt,
      every: h.everyMin < 60 ? t('{0} min', [h.everyMin]) : t('{0} h', [Math.round(h.everyMin / 60)]),
      licence: h.licence,
      limits: h.limits,
      covers: t(LIVE_COVER[h.key]?.[0] ?? '–'),
      complete: t(LIVE_COVER[h.key]?.[1] ?? '–'),
      request: requestOf(h),
      hazards: LIVE_HAZARD[h.key] ?? [],
      fallback: LIVE_FALLBACK[h.key] ?? '',
      more: (reg.value?.data ?? []).filter(r => twinOf(r.name) === h.key).map(r => r.name),
    })),
    ...(reg.value?.data ?? [])
      .filter(r => !live.value?.data.some(h => h.key === twinOf(r.name)))
      .map(r => ({
        key: r.id,
        name: r.name,
        owner: r.organisation,
        url: r.website,
        state: stateOfRegistered(r.access_status, r.licence),
        use: WOULD_GIVE.find(([re]) => re.test(`${r.organisation} ${r.name}`))?.[1] ?? '',
        kind: r.classification.startsWith('official')
          ? 'Government source'
          : 'Not an Indian government source',
        last: null,
        every: r.temporal_coverage ?? '–',
        licence: t(LICENCE[r.licence] ?? r.licence),
        limits: r.known_limitations ?? '',
        covers: r.geographic_coverage ?? '',
        complete: '',
        request: '',
        hazards: [],
        fallback: '',
        here:
          stateOfRegistered(r.access_status, r.licence) !== 'past'
            ? 'No. Nothing from it is held or shown.'
            : IN_MAPS.test(r.name)
              ? 'Yes, as part of the maps and the terrain.'
              : held.value?.data.some(x => x.imported)
                ? 'Loaded on this server for study.'
                : 'No. The files are kept on the computer of the developer only.',
        official: true,
        more: [
          ...(r.access_verified_on ? [t('checked {0}', [String(r.access_verified_on).slice(0, 10)])] : []),
          ...(r.licence_note ? [r.licence_note] : []),
        ],
      })),
  ];
  rows.sort((a, b) => rank(a.key) - rank(b.key));
  // Nothing is counted before both lists have come or failed; an early count would be a false one.
  const both = !live.loading && !reg.loading && (live.value || reg.value);
  const hazards = [...new Set(Object.values(LIVE_HAZARD).flat())],
    shown = rows.filter(r => !hazard || r.hazards.includes(hazard));
  const count = (s: State) => rows.filter(r => r.state === s).length,
    list = (Object.keys(STATES) as State[]).filter(s => show === 'all' || s === show);
  return (
    <div className="space-y-5" data-testid="source-health">
      <section className="panel p-5">
        <Head icon={DatabaseZap} title={t('In short')}>
          <button className={btn} onClick={() => again(n + 1)}>
            <RefreshCw size={13} aria-hidden className="inline" /> {t('Check again')}
          </button>
        </Head>
        {!live.value ? (
          <Waiting s={live} what={t('Source list')} />
        ) : (
          !reg.value && <Waiting s={reg} what={t('Source registry')} />
        )}
        {both && (
          <p className="max-w-prose text-sm" data-testid="health-short">
            {live.value && (
              <>
                <b>
                  {t('{0} sources deliver data now or on request.', [
                    count('working') + count('old') + count('idle'),
                  ])}
                </b>{' '}
                {count('failed') > 0
                  ? t('{0} did not answer when last asked.', [count('failed')])
                  : t('None of them failed when last asked.')}{' '}
              </>
            )}
            {t(
              '{0} more hold past files only, {1} need permission or a key, {2} refuse automatic access and {3} offer no data feed we could find. No official warning, river gauge or dam feed is connected.',
              [count('past'), count('permission'), count('blocked'), count('none')],
            )}
          </p>
        )}
        <p className="mt-2 text-sm">
          {t(
            'Each request is judged by itself: a page can miss one answer while the source works for others. The page then says so.',
          )}
        </p>
        <p className="mt-2 text-sm">
          {t('ResQNet server')}: <b>{configError ? t('No connection') : t('Server answers')}</b>
        </p>
      </section>
      {both && (
        <div role="group" aria-label={t('Show')} className="flex flex-wrap gap-1.5">
          {(['all', ...Object.keys(STATES)] as (State | 'all')[])
            .filter(s => s === 'all' || count(s))
            .map(s => (
              <button
                key={s}
                aria-pressed={show === s}
                onClick={() => setShow(s)}
                className={`${btn} ${show === s ? 'border-brand! bg-brand/15!' : ''}`}
              >
                {s === 'all' ? t('All') : t(STATES[s][0])} ({s === 'all' ? rows.length : count(s)})
              </button>
            ))}
        </div>
      )}
      {both && (
        <label className="flex flex-wrap items-center gap-2 text-sm">
          {t('Hazard')}
          <select className={btn} value={hazard} onChange={e => setHazard(e.target.value)}>
            <option value="">{t('All')}</option>
            {hazards.map(h => (
              <option key={h} value={h}>
                {t(h)}
              </option>
            ))}
          </select>
          {hazard && (
            <span className="text-text-muted">{t('Only sources in use are listed by hazard.')}</span>
          )}
        </label>
      )}
      {list.map(s => {
        const own = shown.filter(r => r.state === s);
        return (
          own.length > 0 && (
            <section key={s} aria-labelledby={`dh-${s}`} className="panel p-5">
              <h2 id={`dh-${s}`} className="flex items-center gap-2 text-[15px] font-semibold">
                <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${DOT[s]}`} />
                {t(STATES[s][0])} ({own.length})
              </h2>
              <p className="mb-2 text-sm text-text-muted">{t(STATES[s][1])}</p>
              <ul className="divide-y divide-op-border">
                {own.map(r => (
                  <li key={r.key}>
                    <details className="group py-2 text-sm">
                      <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-0.5">
                        <ChevronDown
                          size={14}
                          aria-hidden
                          className="shrink-0 self-center group-open:rotate-180"
                        />
                        <b className="min-w-0 basis-60 wrap-anywhere">{r.name}</b>
                        <span className="min-w-0 grow basis-52 text-text-muted">{t(r.use)}</span>
                        <span className="text-xs text-text-muted">
                          {r.last ? t('last answer {0}', [when(r.last)]) : t(STATES[s][0])}
                        </span>
                      </summary>
                      <dl className="mt-2 grid gap-x-6 gap-y-1 pl-6 text-xs sm:grid-cols-[10rem_1fr]">
                        {(
                          [
                            [t('Provider'), r.owner],
                            [t('Connection'), t(STATES[s][0])],
                            [t('Newest request'), r.request],
                            [t('Last answer'), r.last ? when(r.last) : r.official ? '' : t('None yet')],
                            [t('On this website'), r.here ? t(r.here) : ''],
                            [t('Kind'), t(r.kind)],
                            [t('Area and time covered'), r.covers],
                            [t('How complete'), r.complete],
                            [t('Used for'), t(r.use)],
                            [t('Hazards'), r.hazards.map(h => t(h)).join(', ')],
                            [t('If it does not answer'), r.fallback ? t(r.fallback) : ''],
                            [r.official ? t('Period covered') : t('Refreshed every'), r.every],
                            [t('Licence'), r.licence],
                            [t('Known limits'), r.official ? r.limits : t(r.limits)],
                            [t('More'), r.more.join(' · ')],
                          ] as const
                        )
                          .filter(([, v]) => v)
                          .map(([k, v]) => (
                            <div key={k} className="contents">
                              <dt className="text-text-muted">{k}</dt>
                              <dd className="wrap-anywhere">{v}</dd>
                            </div>
                          ))}
                        {r.url && (
                          <div className="contents">
                            <dt className="text-text-muted">{t('Website')}</dt>
                            <dd>
                              <a
                                className="underline wrap-anywhere"
                                href={r.url}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {r.url}
                              </a>
                            </dd>
                          </div>
                        )}
                      </dl>
                    </details>
                  </li>
                ))}
              </ul>
            </section>
          )
        );
      })}
    </div>
  );
}
