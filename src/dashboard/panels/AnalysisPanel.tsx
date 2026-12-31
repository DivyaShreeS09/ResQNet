import { useRef, useState } from 'react';
import {
  BookOpen,
  CircleCheck,
  CloudRain,
  Cpu,
  FileSearch,
  MapPin,
  Network,
  Scale,
  TriangleAlert,
  Truck,
  Users,
} from 'lucide-react';
import { t, when } from '../../lib/i18n';
import { apiLines, download } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { PlaceBar, usePlace } from '../../components/Place';
import { OfficialLinks } from '../../components/OpenSource';
import { btn, field, Head, primary } from '../../components/ui';
import { HelpFor } from '../../components/EmergencyHelp';
import { needOf } from '../../shared/emergency';
import { MISSED, NOTICE } from '../../shared/notices';
import {
  ANALYSTS,
  NATURE,
  type AgentRun,
  type AnalysisEvent,
  type Analyst,
  type Finding,
  type Verdict,
} from '../../shared/agents';

const ICON: Record<Analyst, typeof Cpu> = {
  weather: CloudRain,
  place: MapPin,
  network: Network,
  history: BookOpen,
  supply: Truck,
  reports: Users,
  check: Scale,
};
const STATE = {
  done: 'Finished',
  partial: 'Finished, one source did not answer',
  failed: 'No source answered',
  skipped: 'Nothing to add',
} as const;
const EX = [
  'What should I know about heavy rain here?',
  'Which hospital is nearest and how long is the drive?',
  'What happened here in past floods?',
  'How strong could the wind be in the next two days?',
];
const stamp = (s: string) => (/^\d{4}-\d\d-\d\dT.*(Z|\+)/.test(s) ? when(s) : s.replace('T', ' '));
/** Agents that each read their own sources side by side, then one that checks them. Works for everyone, with or without an AI model. */
export default function AnalysisPanel() {
  const { may, config } = useAuth(),
    model = may('ai.use') && config?.features.ai !== 'none';
  const [place] = usePlace(),
    [q, setQ] = useState(''),
    [asked, setAsked] = useState(''),
    [use, setUse] = useState(true),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(''),
    [plan, setPlan] = useState<Extract<AnalysisEvent, { type: 'plan' }> | null>(null),
    [runs, setRuns] = useState<AgentRun[]>([]),
    [check, setCheck] = useState<Verdict | null>(null),
    [ans, setAns] = useState<Extract<AnalysisEvent, { type: 'answer' }> | null>(null),
    [tells, setTells] = useState<Extract<AnalysisEvent, { type: 'meaning' }> | null>(null),
    [ms, setMs] = useState(0);
  const ctl = useRef<AbortController | null>(null);
  async function ask(text: string) {
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setQ(text);
    setAsked(text);
    setBusy(true);
    setErr('');
    setPlan(null);
    setRuns([]);
    setCheck(null);
    setAns(null);
    setTells(null);
    setMs(0);
    let quiet = 0;
    const heard = () => {
      clearTimeout(quiet);
      quiet = window.setTimeout(
        () => {
          c.abort();
          setErr(
            t(
              'The agents stopped answering. What they had found so far is shown. Please ask again in a minute.',
            ),
          );
        },
        model && use ? 180_000 : 45_000,
      );
    };
    heard();
    try {
      await apiLines<AnalysisEvent>(
        '/analysis/ask',
        { question: text, lat: place.lat, lng: place.lng, name: place.name, useModel: model && use },
        e => {
          if (c.signal.aborted) return;
          heard();
          if (e.type === 'plan') setPlan(e);
          else if (e.type === 'agent') setRuns(r => [...r, e]);
          else if (e.type === 'check') setCheck(e);
          else if (e.type === 'answer') setAns(e);
          else if (e.type === 'meaning') setTells(e);
          else setMs(e.ms);
        },
        c.signal,
      );
    } catch (e) {
      if (!c.signal.aborted) setErr((e as Error).message);
    } finally {
      clearTimeout(quiet);
      if (ctl.current === c) setBusy(false);
    }
  }
  const need = needOf(asked),
    danger = need === 'alarm' || need === 'ask';
  const all = new Map(runs.flatMap(r => r.findings).map(f => [f.id, f]));
  const Fact = ({ f, id }: { f: Finding; id?: boolean; key?: string }) => (
    <>
      <span lang={f.k.includes('{') || f.v.length ? undefined : 'en'}>{t(f.k, f.v)}</span>{' '}
      <span className="text-xs text-text-muted">
        {id && <b className="font-mono">{f.id} · </b>}
        {t(NATURE[f.nature])} ·{' '}
        {f.url ? (
          <a className="underline" href={f.url} target="_blank" rel="noreferrer">
            {f.source}
          </a>
        ) : (
          f.source
        )}
        {f.at && ` · ${stamp(f.at)}`}
      </span>
    </>
  );
  /** One sentence of the answer with where it comes from. The first one is the answer itself and stands large. */
  const said = (s: NonNullable<typeof ans>['statements'][number], i: number, more: boolean) => (
    <li key={i} className={`border-l-2 border-brand pl-3 ${i === 0 && !more ? 'text-lg font-semibold' : ''}`}>
      {s.text ? (
        <>
          <p lang="en">{s.text}</p>
          <ul className="mt-1 space-y-0.5 text-sm text-text-muted">
            {s.ids.map(
              x =>
                all.get(x) && (
                  <li key={x}>
                    <Fact f={all.get(x)!} id />
                  </li>
                ),
            )}
          </ul>
        </>
      ) : (
        all.get(s.ids[0]) && (
          <p>
            <Fact f={all.get(s.ids[0])!} />
          </p>
        )
      )}
    </li>
  );
  return (
    <div className="space-y-5" data-testid="analysis">
      <PlaceBar />
      <section className="panel space-y-3 p-5">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={e => {
            e.preventDefault();
            void ask(q.trim());
          }}
        >
          <label className="min-w-64 grow text-sm">
            {t('Ask about this place')}
            <input
              required
              minLength={3}
              maxLength={400}
              className={field}
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder={t('What should I know about heavy rain here?')}
            />
          </label>
          <button className={primary} disabled={busy}>
            {busy ? t('Agents are working…') : t('Ask the agents')}
          </button>
        </form>
        <div className="flex flex-wrap items-center gap-2">
          {EX.map(x => (
            <button key={x} type="button" className={btn} disabled={busy} onClick={() => void ask(t(x))}>
              {t(x)}
            </button>
          ))}
          {model && (
            <label className="flex min-h-9 items-center gap-2 text-sm">
              <input type="checkbox" checked={use} onChange={e => setUse(e.target.checked)} />
              {t('Let the local AI model word the answer')}
            </label>
          )}
        </div>
        <p className="text-xs text-text-muted">
          {t(
            'How it works: each agent looks things up in its own sources, fixed rules check and join the findings{0}.',
            [
              model && use
                ? t(', and an AI model on this server words the answer')
                : t('. No AI language model is used for this answer'),
            ],
          )}
        </p>
        <p className="text-sm font-semibold" data-testid="danger">
          {t('In danger? Call 112 now. This page cannot send help.')}{' '}
          <a className="underline" href="tel:112">
            112
          </a>
        </p>
        <HelpFor key={asked} message={asked} need={need} />
        {err && (
          <p role="alert" className="text-sm text-critical">
            {err}
          </p>
        )}
      </section>
      {plan && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_25rem]">
          <div className="space-y-5">
            <section className="panel space-y-3 p-5" aria-live="polite" data-testid="answer">
              <Head icon={FileSearch} title={t('Answer')}>
                {ans && !busy && (
                  <button
                    className={btn}
                    onClick={() =>
                      download('resqnet-analysis.json', {
                        question: asked,
                        place: plan.place,
                        runs,
                        check,
                        meaning: tells,
                        answer: ans,
                      })
                    }
                  >
                    {t('Download')}
                  </button>
                )}
              </Head>
              {plan.refused
                .filter(x => !(danger && x === NOTICE.urgent))
                .map(x => (
                  <p
                    key={x}
                    className="border-l-4 border-critical bg-critical/8 p-3 text-sm font-semibold"
                    data-testid="refused"
                  >
                    {t(x)}
                  </p>
                ))}
              {plan.place.moved && (
                <p className="text-sm" data-testid="moved">
                  {t('Your question names {0}, so the agents looked there.', [t(plan.place.name)])}
                </p>
              )}
              {!ans && !busy ? (
                <p>{t('No answer was put together. The findings below are all there is.')}</p>
              ) : !ans ? (
                <>
                  <p role="status" className="text-sm text-text-muted">
                    {check
                      ? t(
                          'The model is wording the answer. This can take a minute; the findings below are ready.',
                        )
                      : t('Agents are working…')}
                  </p>
                  <div aria-hidden className="skeleton h-20" />
                </>
              ) : (
                <>
                  {check?.limits.includes(MISSED) && (
                    <p
                      className="border-l-4 border-warning bg-warning/10 p-3 text-sm font-semibold"
                      data-testid="missed"
                    >
                      {t(MISSED)}
                    </p>
                  )}
                  <ol className="space-y-3" data-testid="known">
                    {ans.statements.slice(0, 3).map((s, i) => said(s, i, false))}
                  </ol>
                  {ans.statements.length > 3 && (
                    <details className="text-sm">
                      <summary className="cursor-pointer font-semibold">
                        {t('More findings ({0})', [ans.statements.length - 3])}
                      </summary>
                      <ol className="mt-3 space-y-3">
                        {ans.statements.slice(3).map((s, i) => said(s, i, true))}
                      </ol>
                    </details>
                  )}
                  {tells && (
                    <>
                      <h3 className="font-semibold">{t('What you can do')}</h3>
                      <ul className="list-disc space-y-1.5 pl-5" data-testid="does">
                        {tells.does.map(x => (
                          <li key={x}>{t(x)}</li>
                        ))}
                      </ul>
                    </>
                  )}
                  {tells && tells.means.length > 0 && (
                    <>
                      <h3 className="font-semibold">{t('What this means here')}</h3>
                      <ul className="list-disc space-y-1.5 pl-5" data-testid="means">
                        {tells.means.map(x => (
                          <li key={x.k}>
                            {t(x.k, x.v)}{' '}
                            <span className="font-mono text-xs text-text-muted">{x.ids.join(', ')}</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  {check && check.limits.length > 0 && (
                    <details className="text-sm">
                      <summary className="cursor-pointer font-semibold">{t('What is not known')}</summary>
                      <ul className="mt-2 list-disc space-y-1 pl-5">
                        {check.limits.map(x => (
                          <li key={x}>{t(x)}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                  <p className="text-xs text-text-muted">
                    {ans.by === 'rules'
                      ? t('Put together by fixed rules from the findings. No AI wording.')
                      : t('AI-written by {0}, not official. A person must check it.', [ans.by])}
                    {ans.reason &&
                      ` ${t('The model was not used: {0}.', [t(ans.reason.replaceAll('_', ' '))])}`}
                    {ans.removed.length > 0 &&
                      ` ${t('{0} AI sentence(s) were removed:', [ans.removed.length])} ${[...new Set(ans.removed.map(r => t(r.reason)))].join('; ')}.`}
                    {ms > 0 && ` ${t('{0} seconds.', [(ms / 1000).toFixed(1)])}`}
                  </p>
                </>
              )}
            </section>
            {check && check.conflicts.length > 0 && (
              <section className="panel border-gold/60! p-5" data-testid="conflicts">
                <Head icon={TriangleAlert} title={t('Sources that do not agree')} />
                <ul className="space-y-2 text-sm">
                  {check.conflicts.map((c, i) => (
                    <li key={i}>
                      {t(c.k, c.v)}{' '}
                      <span className="font-mono text-xs text-text-muted">{c.ids.join(', ')}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className="panel p-5">
              <details open={busy || !ans}>
                <summary className="cursor-pointer">
                  <Cpu size={16} aria-hidden className="mr-2 inline text-brand" />
                  <b>{t('What each agent found')}</b>
                </summary>
                <div className="mt-3 space-y-4">
                  {plan.agents.map(({ agent, why }) => {
                    const r = runs.find(x => x.agent === agent),
                      I = ICON[agent];
                    return (
                      <article
                        key={agent}
                        className="border-t border-op-border pt-3"
                        data-testid={`agent-${agent}`}
                      >
                        <h3 className="flex flex-wrap items-center gap-2 font-semibold">
                          <I size={16} aria-hidden className="text-brand" />
                          {t(ANALYSTS[agent].name)}
                          <span
                            className={`ml-auto text-xs font-normal ${r?.state === 'failed' ? 'text-critical' : r?.state === 'partial' ? 'text-warning' : 'text-text-muted'}`}
                          >
                            {r
                              ? `${t(STATE[r.state])}, ${(r.ms / 1000).toFixed(1)} s`
                              : busy
                                ? t('Working…')
                                : t('No answer')}
                          </span>
                        </h3>
                        <p className="text-xs text-text-muted">
                          {t(ANALYSTS[agent].job)}. {t(why)}.
                        </p>
                        {r && (
                          <>
                            <ul className="mt-2 space-y-1.5 text-sm">
                              {r.findings.map(f => (
                                <li key={f.id}>
                                  <Fact f={f} id />
                                </li>
                              ))}
                            </ul>
                            {r.tools.length > 0 && (
                              <details className="mt-1 text-xs text-text-muted">
                                <summary className="cursor-pointer">
                                  {t('Tools used ({0})', [r.tools.length])}
                                </summary>
                                <ul className="mt-1">
                                  {r.tools.map((x, i) => (
                                    <li key={i}>
                                      {x.ok ? '✓' : '✕'} {t(x.name)}, {x.ms} ms
                                      {x.note && ` (${x.note.replaceAll('_', ' ')})`}
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            )}
                          </>
                        )}
                      </article>
                    );
                  })}
                </div>
              </details>
            </section>
          </div>
          <aside className="space-y-5">
            <section className="panel p-5">
              <Head icon={Scale} title={t(ANALYSTS.check.name)} />
              {!check ? (
                <p className="text-sm text-text-muted">{t('Waits for the other agents.')}</p>
              ) : (
                <div className="space-y-3 text-sm" data-testid="checks">
                  <ul className="space-y-1.5">
                    {check.checks.map(c => (
                      <li key={c.k} className="flex gap-2">
                        {c.ok ? (
                          <CircleCheck
                            size={16}
                            aria-label={t('yes')}
                            className="mt-0.5 shrink-0 text-safe"
                          />
                        ) : (
                          <TriangleAlert
                            size={16}
                            aria-label={t('no')}
                            className="mt-0.5 shrink-0 text-warning"
                          />
                        )}
                        {t(c.k)}
                        {c.n !== undefined && ` (${c.n})`}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
            <section className="panel p-5">
              <Head icon={TriangleAlert} title={t('Official warnings')} />
              <OfficialLinks />
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
