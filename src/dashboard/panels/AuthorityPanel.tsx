import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Camera,
  CircleCheck,
  CircleX,
  UserCheck,
  Download,
  MapPin,
  Package,
  RefreshCw,
  Zap,
} from 'lucide-react';
import { nice, t, when } from '../../lib/i18n';
import { api, download } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { usePrefs } from '../../lib/prefs';
import { go } from '../../lib/router';
import { btn, field, Head, Hypothetical, Modal, primary, Priority, useAction } from '../../components/ui';
import { actionText, AGENT_LOOK, AgentStream, factorText, STRENGTH } from '../../components/Plan';
import { AGENTS, CHECKS, PRESETS, type CommandPlan, type Preset } from '../../shared/agents';

const PRESET = { normal: 'Normal', moderate: 'Moderate', flood: 'Flood' } as const;
/** The original three-agent pipeline. Live mode reads the person's own records; drills use made-up ones. A person always decides. */
export default function AuthorityPanel() {
  const { may, config } = useAuth(),
    prefs = usePrefs();
  const drills = may('simulation.access') && Boolean(config?.features.simulation),
    ai = config?.features.ai !== 'none' && prefs.useModel;
  const [mode, setMode] = useState<'live' | Preset>('live'),
    [p, setP] = useState<CommandPlan | null>(null),
    [explain, setExplain] = useState(false),
    [send, setSend] = useState(false),
    [site, setSite] = useState<string | null>(null);
  const act = useAction();
  const sync = (m: typeof mode, useModel: boolean) => {
    setMode(m);
    void act.run(async () => {
      const r = await api<{ plan: CommandPlan }>('/ai/command', {
        method: 'POST',
        body: { mode: m === 'live' ? 'live' : 'drill', ...(m === 'live' ? {} : { preset: m }), useModel },
      });
      setP(r.plan);
      setSite(null);
    });
  };
  useEffect(() => sync('live', false), []); // eslint-disable-line react-hooks/exhaustive-deps
  const target = p?.evidence.find(e => e.ref === p.target),
    top = p?.ranked[0],
    drill = p?.mode === 'drill';
  const reports = p?.evidence.filter(e => e.kind === 'report') ?? [],
    seen = reports.find(e => e.ref === site) ?? reports[0],
    stock = p?.evidence.filter(e => e.kind === 'stock') ?? [];
  const units = p?.actions.filter(a => a.stockRef) ?? [];
  return (
    <div className="space-y-4" data-testid="authority">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="grow basis-80">
          <h2 className="text-lg font-semibold">{t('Plan by three agents')}</h2>
          <p className="text-[13px] text-text-muted">
            {t('Evidence, planning and verification are separate steps. A person approves every action.')}
          </p>
        </div>
        <div role="group" aria-label={t('Records to use')} className="flex flex-wrap items-center gap-1.5">
          <button
            className={`${btn} ${mode === 'live' ? 'border-brand! text-brand' : ''}`}
            aria-pressed={mode === 'live'}
            disabled={act.busy}
            onClick={() => sync('live', false)}
          >
            {t('Your records')}
          </button>
          {drills &&
            PRESETS.map(k => (
              <button
                key={k}
                className={`${btn} ${mode === k ? 'border-brand! text-brand' : ''}`}
                aria-pressed={mode === k}
                disabled={act.busy}
                onClick={() => sync(k, false)}
              >
                {t('Drill: {0}', [t(PRESET[k])])}
              </button>
            ))}
        </div>
        <button className={primary} disabled={act.busy} onClick={() => sync(mode, ai)}>
          <RefreshCw
            size={14}
            aria-hidden
            className={`inline ${act.busy ? 'motion-safe:animate-spin' : ''}`}
          />{' '}
          {act.busy ? t('Agents at work…') : ai ? t('Sync agents with AI') : t('Sync agents')}
        </button>
      </header>
      <Pipeline p={p} busy={act.busy} />
      {act.busy && ai && (
        <p role="status" className="text-sm">
          {t('The AI model runs on this server. This can take a minute.')}
        </p>
      )}
      {act.note}
      {drill && <Hypothetical>{t('Made-up records for a drill. None of this is happening.')}</Hypothetical>}
      {p && (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_28rem]">
          <div className="space-y-4">
            {!target || !top ? (
              <section className="panel p-6 text-sm">
                {t(
                  'No open incident or unread report was found in your area. This does not mean there is no hazard.',
                )}
              </section>
            ) : (
              <section className="panel space-y-4 border-brand/60! p-5" data-testid="recommendation">
                <p className="flex flex-wrap items-center gap-3 border-b border-op-border pb-4">
                  {target.priority && <Priority p={target.priority} />}
                  <b className="flex items-center gap-1.5 text-sm text-brand">
                    <MapPin size={14} aria-hidden />
                    {t('Target:')} <span className="font-mono">{target.ref}</span>
                  </b>
                  <span className="ml-auto text-sm">
                    {t('Evidence strength:')}{' '}
                    <b className={p.strength === 'low' ? 'text-warning' : 'text-brand'}>
                      {t(STRENGTH[p.strength])}
                    </b>
                  </span>
                </p>
                {seen && (
                  <div className="border border-warning/50 bg-warning/5 p-4">
                    <h3 className="micro flex items-center gap-2 border-b border-op-border pb-2 font-bold text-warning">
                      <Camera size={14} aria-hidden />
                      {t('Citizen report nobody has read')}
                    </h3>
                    <p className="mt-2 text-sm">{seen.text}</p>
                    {seen.lat == null && (
                      <p className="mt-1 text-xs text-warning">{t('No place on the map was given.')}</p>
                    )}
                    {reports.length > 1 && (
                      <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                        {t('Show another report')}
                        <select value={seen.ref} onChange={e => setSite(e.target.value)}>
                          {reports.map(x => (
                            <option key={x.ref} value={x.ref}>
                              {x.ref}: {nice(x.hazard ?? '')}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                )}
                <div>
                  <h3 className="text-xl font-semibold">{target.title}</h3>
                  <p className="mt-1 text-sm">
                    {p.rationale ? (
                      <span lang="en">{p.rationale}</span>
                    ) : (
                      <>
                        {t('Ranked first with {0} points:', [top.points])}{' '}
                        {top.factors.map(f => factorText(f)).join('; ')}.
                      </>
                    )}
                  </p>
                </div>
                <div className="border-l-2 border-brand pl-4">
                  <h3 className="micro mb-2 text-text-muted">{t('Suggested actions')}</h3>
                  {p.actions.length ? (
                    <ol className="list-decimal space-y-1.5 pl-5 text-sm">
                      {p.actions.map((a, i) => (
                        <li key={i} lang={a.rule ? undefined : 'en'}>
                          {actionText(a)}{' '}
                          <span className="text-xs text-text-muted">[{a.refs.join(', ')}]</span>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-sm">{t('No action passed the checks.')}</p>
                  )}
                </div>
                {units.length > 0 && (
                  <div>
                    <h3 className="micro mb-2 text-text-muted">{t('Suggested units')}</h3>
                    <ul className="grid gap-2 sm:grid-cols-2">
                      {units.map((a, i) => {
                        const s = stock.find(x => x.ref === a.stockRef);
                        return (
                          <li
                            key={i}
                            className="flex justify-between gap-2 border border-op-border bg-bg px-3 py-2 text-sm"
                          >
                            <span>{s?.title}</span>
                            <b className="text-brand">×{a.quantity}</b>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <p className="grow font-mono text-xs text-text-muted">
                    {p.madeBy === 'rules'
                      ? t('Plan written by fixed rules')
                      : t('Plan written by {0}, then checked by rules', [p.madeBy])}{' '}
                    · {when(p.at)}
                  </p>
                  <button className={btn} onClick={() => setExplain(true)}>
                    {t('Why this? Show the evidence')}
                  </button>
                  <button className={primary} onClick={() => setSend(true)}>
                    <Zap size={14} aria-hidden className="inline" />{' '}
                    {drill ? t('Approve in the drill') : t('Review and set aside')}
                  </button>
                </div>
              </section>
            )}
            <section className="panel p-4">
              <Head icon={Package} title={t('Quick actions')}>
                <span className="micro text-warning">{t('Nothing here contacts anyone')}</span>
              </Head>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {(
                  [
                    [t('Reports queue'), '/app/respond/queue', may('reports.read')],
                    [t('Post a notice to staff'), '/app/respond/notices', may('notifications.send')],
                    [t('Fleet and supplies'), '/app/respond/fleet', may('resources.read')],
                    [t('Shelters'), '/app/prepare/shelters', true],
                    [
                      t('Plan a route'),
                      target?.lat != null && !drill
                        ? `/app/maps/map?at=${target.lat},${target.lng}`
                        : '/app/maps/map',
                      true,
                    ],
                    [t('Trace cascading impacts'), '/app/research/cascading', drills],
                    [t('Ask past records'), '/app/research/ask', may('intel.read') && !config?.demo],
                    [t('Draft a summary'), '/app/research/brief', true],
                  ] as [string, string, boolean][]
                )
                  .filter(x => x[2])
                  .map(([l, to]) => (
                    <button key={to} className={`${btn} py-3 text-left`} onClick={() => go(to)}>
                      {l} →
                    </button>
                  ))}
              </div>
            </section>
          </div>
          <section className="panel p-4">
            <Head icon={Activity} title={t('3-agent activity stream')}>
              <span className="text-xs text-text-muted">{t('{0} steps', [p.stream.length])}</span>
            </Head>
            <AgentStream plan={p} />
            {p.checks.length > 0 && (
              <>
                <h3 className="micro mb-2 mt-4 font-bold">{t('What the verification agent checked')}</h3>
                <ul className="space-y-1 text-sm" data-testid="checks">
                  {p.checks.map(c => (
                    <li key={c.k} className="flex items-start gap-2">
                      {c.ok ? (
                        <CircleCheck size={15} aria-hidden className="mt-0.5 shrink-0 text-safe" />
                      ) : (
                        <CircleX size={15} aria-hidden className="mt-0.5 shrink-0 text-critical" />
                      )}
                      <span>
                        {t(CHECKS[c.k])} <b>{c.ok ? t('(passed)') : t('(failed)')}</b>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>
      )}
      {explain && p && target && (
        <Explain
          p={p}
          onClose={() => setExplain(false)}
          onApprove={() => {
            setExplain(false);
            setSend(true);
          }}
        />
      )}
      {send && p && target && (
        <Approve
          p={p}
          preset={mode === 'live' ? null : mode}
          onClose={() => setSend(false)}
          onDone={() => sync(mode, false)}
        />
      )}
    </div>
  );
}
/** The path a plan takes. Every figure is counted from the plan on the screen; before there is one, no figure is shown. */
/** Records of the area and similar past events are different things, so they are never added up. */
const used = (p: CommandPlan) => {
  const past = p.evidence.filter(e => e.kind === 'history').length;
  return past
    ? t('{0} records read, {1} past events for comparison', [p.evidence.length - past, past])
    : t('{0} records read', [p.evidence.length]);
};
function Pipeline({ p, busy }: { p: CommandPlan | null; busy: boolean }) {
  const ok = p?.checks.filter(c => c.ok).length ?? 0;
  const nodes = [
    ...AGENT_LOOK.map((l, i) => ({ ...l, name: t(AGENTS[i]) })),
    { icon: UserCheck, ink: 'text-text', edge: 'border-text', name: t('A person decides') },
  ];
  const facts = p
    ? [
        used(p),
        t('{0} ranked, {1} actions kept', [p.ranked.length, p.actions.length]),
        p.checks.length ? t('{0} of {1} checks passed', [ok, p.checks.length]) : t('Nothing to check'),
        p.actions.length ? t('Waiting for you') : t('Nothing to approve'),
      ]
    : null;
  const role = [
    t('Gathers and ranks the records'),
    t('Writes a plan from them'),
    t('Tests every line of the plan'),
    t('Reads, changes or refuses it'),
  ];
  return (
    <ol aria-label={t('How a plan is made')} aria-busy={busy} className="pipeline panel dot-grid">
      {nodes.map((n, i) => (
        <li key={n.name} className={`pipe-node ${n.ink}`}>
          <span aria-hidden className={`pipe-ring ${n.edge}`}>
            <n.icon size={22} />
          </span>
          <span className="min-w-0">
            <b className="block font-display text-[15px]">{n.name}</b>
            <span className="block text-xs text-text-muted">{role[i]}</span>
            <span className="mt-1 block text-[13px] font-semibold text-text">
              {busy ? '…' : (facts?.[i] ?? '')}
            </span>
          </span>
          {i < 3 && <ArrowRight size={16} aria-hidden className="pipe-arrow" />}
        </li>
      ))}
    </ol>
  );
}
function Explain({ p, onClose, onApprove }: { p: CommandPlan; onClose: () => void; onApprove: () => void }) {
  const title = (ref: string) => p.evidence.find(e => e.ref === ref)?.title ?? ref;
  const [first, second] = p.ranked,
    max = first.points || 1;
  return (
    <Modal title={t('Why the agents suggest this')} onClose={onClose}>
      <div className="grid gap-5 text-sm lg:grid-cols-2" data-testid="explain">
        <section>
          <h2 className="micro mb-2 font-bold">{t('Decision factors')}</h2>
          <ul className="space-y-2">
            {first.factors.map((f, i) => (
              <li key={i}>
                <span className="flex justify-between gap-3">
                  <span>{factorText(f)}</span>
                  <b className="font-mono">+{f.pts}</b>
                </span>
                <span aria-hidden className="mt-1 block h-1.5 bg-surface-2">
                  <span className="block h-full bg-brand" style={{ width: `${(100 * f.pts) / max}%` }} />
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-text-muted">
            {t('The points are fixed rules, not a probability.')}{' '}
            {t(
              'Priority: critical 40, high 25, medium 10; half for a report nobody has checked. Danger to life 20. Nobody assigned 15. Linked reports 5 each, at most 15. Waiting two hours or more 10.',
            )}
          </p>
        </section>
        <section>
          <h2 className="micro mb-2 font-bold">{t('What would change this')}</h2>
          <p>
            {second
              ? t(
                  '{0} is next with {1} points, {2} fewer. New reports or a changed priority could put it first.',
                  [`${second.ref} (${title(second.ref)})`, second.points, p.gapToNext],
                )
              : t('No other record competes with it.')}
          </p>
          <h2 className="micro mb-1 mt-4 font-bold">{t('What is uncertain')}</h2>
          <p>
            {p.uncertainty ? (
              <span lang="en">{p.uncertainty}</span>
            ) : (
              t('Records may be old or incomplete. No live weather, river or road information is held.')
            )}
          </p>
          {p.removed > 0 && (
            <p className="mt-2 text-warning">
              {t('{0} AI suggestions were removed because they failed a check.', [p.removed])}
            </p>
          )}
        </section>
        <section className="lg:col-span-2">
          <h2 className="micro mb-2 font-bold">{t('Reasoning, step by step')}</h2>
          <ol className="flex flex-wrap items-center gap-2">
            {[
              used(p),
              t('{0} ranked', [p.ranked.length]),
              p.target!,
              t('{0} actions kept', [p.actions.length]),
              t('A person decides'),
            ].map((x, i) => (
              <li key={i} className="flex items-center gap-2">
                {i > 0 && (
                  <span aria-hidden className="text-brand">
                    →
                  </span>
                )}
                <span className="border border-op-border bg-bg px-2.5 py-1.5 font-mono text-xs">{x}</span>
              </li>
            ))}
          </ol>
        </section>
        <section className="lg:col-span-2">
          <h2 className="micro mb-2 font-bold">{`${t('Evidence')}: ${used(p)}`}</h2>
          <ul
            className="max-h-64 space-y-1.5 overflow-y-auto"
            tabIndex={0}
            aria-label={`${t('Evidence')}: ${used(p)}`}
          >
            {p.evidence.map(e => (
              <li key={e.ref} className="border border-op-border bg-bg p-2">
                <b className="font-mono text-brand">{e.ref}</b> {e.text}
              </li>
            ))}
          </ul>
        </section>
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-op-border pt-4">
        <button
          className={btn}
          onClick={() =>
            download('resqnet-decision-record.json', {
              notice: 'Advisory only. Not official. A person must decide.',
              ...p,
            })
          }
        >
          <Download size={13} aria-hidden className="inline" /> {t('Export audit record')}
        </button>
        <button className={primary} onClick={onApprove}>
          {t('Continue to approval')}
        </button>
      </div>
    </Modal>
  );
}
function Approve({
  p,
  preset,
  onClose,
  onDone,
}: {
  p: CommandPlan;
  preset: Preset | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { may } = useAuth();
  const drill = p.mode === 'drill',
    stock = p.evidence.filter(e => e.kind === 'stock' && (e.free ?? 0) > 0),
    places = p.evidence.filter(e => e.kind === 'incident');
  const [to, setTo] = useState(places.find(x => x.ref === p.target)?.ref ?? places[0]?.ref ?? ''),
    [q, setQ] = useState<Record<string, number>>(() =>
      Object.fromEntries(p.actions.filter(a => a.stockRef).map(a => [a.stockRef!, a.quantity ?? 0])),
    ),
    [note, setNote] = useState(''),
    [sure, setSure] = useState(false),
    [done, setDone] = useState<string | null>(null);
  const act = useAction();
  const chosen = stock.filter(s => (q[s.ref] ?? 0) > 0),
    target = places.find(x => x.ref === to),
    blocked = !drill && !may('resources.write');
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const made: string[] = [];
    await act.run(async () => {
      if (drill)
        await api('/simulation/decisions', {
          method: 'POST',
          body: {
            preset,
            target: target!.title,
            units: chosen.map(s => `${q[s.ref]} ${s.unit ?? ''} ${s.title}`.trim()),
            note,
          },
        });
      else
        for (const s of chosen) {
          try {
            await api(`/incidents/${target!.id}/allocations`, {
              method: 'POST',
              body: { resourceId: s.id, quantity: q[s.ref] },
            });
            made.push(s.title);
          } catch (err) {
            throw new Error(
              `${made.length ? `${t('Already set aside: {0}.', [made.join(', ')])} ` : ''}${s.title}: ${(err as Error).message}`,
            );
          }
        }
      setDone(
        drill
          ? t('Recorded as an exercise. Nobody has been contacted and no stock has moved.')
          : t('Set aside. Nobody has been contacted.'),
      );
      onDone();
    });
  }
  return (
    <Modal title={drill ? t('Approve in the drill') : t('Set units aside for an incident')} onClose={onClose}>
      {done ? (
        <div className="space-y-3">
          <p role="status" className="flex items-center gap-2 font-bold">
            <CircleCheck size={18} aria-hidden className="text-safe" />
            {done}
          </p>
          {!drill && (
            <p className="text-sm">
              {t('Phone or radio your teams yourself. The incident history shows what was set aside.')}
            </p>
          )}
          <button className={primary} onClick={onClose}>
            {t('Done')}
          </button>
        </div>
      ) : places.length === 0 ? (
        <p className="text-sm">
          {t('Open an incident from the report first. Stock can only be set aside for an incident.')}{' '}
          <button className="underline" onClick={() => go('/app/respond/queue')}>
            {t('Reports queue')}
          </button>
        </p>
      ) : (
        <form onSubmit={save} className="space-y-4 text-sm" data-testid="approve">
          <p role="note" className="border-l-4 border-warning pl-3 font-semibold">
            {drill
              ? t('This records a practice decision only.')
              : t(
                  'This reserves stock in ResQNet. It does not send anyone. You must contact teams yourself.',
                )}
          </p>
          <label className="block">
            {t('Incident')}
            <select className={field} value={to} onChange={e => setTo(e.target.value)}>
              {places.map(x => (
                <option key={x.ref} value={x.ref}>
                  {x.ref}: {x.title}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend className="micro mb-2 font-bold">{t('Units')}</legend>
            {stock.length === 0 ? (
              <p>{t('No free stock is on record in your area.')}</p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {stock.map(s => (
                  <li key={s.ref}>
                    <label className="flex items-center justify-between gap-3 border border-op-border bg-bg p-2.5">
                      <span>
                        {s.title}
                        <span className="block text-xs text-text-muted">
                          {t('{0} {1} free', [s.free, s.unit])}
                        </span>
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={s.free ?? 0}
                        className="w-20"
                        value={q[s.ref] ?? 0}
                        onChange={e => setQ({ ...q, [s.ref]: Number(e.target.value) })}
                      />
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
          {drill && (
            <label className="block">
              {t('Note')}
              <input maxLength={500} className={field} value={note} onChange={e => setNote(e.target.value)} />
            </label>
          )}
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={sure}
              onChange={e => setSure(e.target.checked)}
            />
            {t('I have read the evidence and this is my decision, not the AI’s.')}
          </label>
          {blocked && <p role="alert">{t('Your role cannot set stock aside. Ask a colleague who can.')}</p>}
          {act.note}
          <div className="flex justify-end gap-2">
            <button type="button" className={btn} onClick={onClose}>
              {t('Cancel')}
            </button>
            <button className={primary} disabled={act.busy || !sure || !chosen.length || !target || blocked}>
              {drill ? t('Record the drill decision') : t('Set aside')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
