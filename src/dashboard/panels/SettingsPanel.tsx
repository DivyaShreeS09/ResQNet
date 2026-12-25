import { Bug, Database, Radio, Settings, Sparkles } from 'lucide-react';
import { nice, t } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { emitLive, useLiveState } from '../../lib/live';
import { setPrefs, usePrefs, type Prefs } from '../../lib/prefs';
import { LangButton, ThemeSelect } from '../../components/Chrome';
import { btn, Head } from '../../components/ui';
import { faults } from '../../lib/diagnostics';
import { download } from '../../lib/download';
import { OfflineCopy } from './MapPanel';

/** The original settings, limited to controls that do something. They are kept on this device. */
export default function SettingsPanel() {
  const p = usePrefs(),
    live = useLiveState(),
    { me, may, config } = useAuth();
  const f = config?.features;
  const row = 'flex flex-wrap items-center justify-between gap-3 border-b border-op-border py-3 text-sm';
  return (
    <div className="grid max-w-5xl items-start gap-4 lg:grid-cols-2" data-testid="settings">
      <section className="panel p-5">
        <Head icon={Settings} title={t('This device')} />
        <div className={row}>
          <span>{t('Language')}</span>
          <LangButton />
        </div>
        <div className={row}>
          <span>{t('Colours')}</span>
          <ThemeSelect />
        </div>
        <div className="py-3">
          <OfflineCopy />
        </div>
      </section>
      <section className="panel p-5">
        <Head icon={Radio} title={t('Updates')} />
        <label className={row}>
          <span>
            {t('Automatic updates')}
            <span className="block text-xs text-text-muted">
              {t('Incidents appear as soon as staff save them.')}
            </span>
          </span>
          <input type="checkbox" checked={p.live} onChange={e => setPrefs({ live: e.target.checked })} />
        </label>
        <p className={row}>
          <span>{t('Connection')}</span>
          <b className="font-mono">
            {!me
              ? t('After sign-in')
              : live === 'open'
                ? t('Connected')
                : p.live
                  ? t('Connecting')
                  : t('Switched off')}
          </b>
        </p>
        <label className={row}>
          <span>{t('Reload the figures')}</span>
          <select
            value={p.everySeconds}
            onChange={e => setPrefs({ everySeconds: Number(e.target.value) as Prefs['everySeconds'] })}
          >
            <option value={15}>{t('every 15 seconds')}</option>
            <option value={60}>{t('every minute')}</option>
            <option value={300}>{t('every 5 minutes')}</option>
            <option value={0}>{t('only when I ask')}</option>
          </select>
        </label>
        <button className={`${btn} mt-3`} onClick={() => emitLive('incident.refresh', null)}>
          {t('Reload now')}
        </button>
      </section>
      <section className="panel p-5">
        <Head icon={Sparkles} title={t('AI')} />
        {may('ai.use') && (
          <label className={row}>
            <span>
              {t('Let the AI model write plans in Authority HQ')}
              <span className="block text-xs text-text-muted">
                {t('When off, fixed rules write the plan. The checks are the same.')}
              </span>
            </span>
            <input
              type="checkbox"
              disabled={f?.ai === 'none'}
              checked={p.useModel && f?.ai !== 'none'}
              onChange={e => setPrefs({ useModel: e.target.checked })}
            />
          </label>
        )}
        <p className={row}>
          <span>{t('Provider on this server')}</span>
          <b className="font-mono">{!f || f.ai === 'none' ? t('Switched off') : f.ai}</b>
        </p>
        <p className={row}>
          <span>{t('Randomness')}</span>
          <b className="font-mono">
            0 <span className="font-normal">({t('fixed by the server')})</span>
          </b>
        </p>
      </section>
      <section className="panel p-5">
        <Head icon={Database} title={t('What this server can do')} />
        <dl>
          {(
            [
              [t('Route engine'), f?.routing],
              [t('Simulations'), f?.simulation],
              [t('SMS'), f?.sms],
              [t('Push messages'), f?.push],
              [t('Cell broadcast'), f?.cellBroadcast],
            ] as [string, boolean | undefined][]
          ).map(([k, v]) => (
            <div key={k} className={row}>
              <dt>{k}</dt>
              <dd className={`font-mono font-bold ${v ? 'text-safe' : 'text-text-muted'}`}>
                {v ? t('On') : t('Off')}
              </dd>
            </div>
          ))}
          <div className={row}>
            <dt>{t('Kind of copy')}</dt>
            <dd className="font-mono">
              {config
                ? nice(config.demo ? 'demonstration' : config.training ? 'training' : config.environment)
                : ''}
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-text-muted">
          {t('Message channels stay off until an authorised provider approves them.')}
        </p>
      </section>
      <section className="panel p-5">
        <Head icon={Bug} title={t('Fault record')} />
        <p className="text-sm">
          {t('Faults noted in this tab: {0}.', [faults().length])}{' '}
          {t(
            'The record stays in this browser and is sent to nobody. It holds the page, the time and the kind of fault, no names and no places.',
          )}
        </p>
        <button
          className={`${btn} mt-3`}
          onClick={() =>
            download('resqnet-fault-record.json', { browser: navigator.userAgent, faults: faults() })
          }
        >
          {t('Download the fault record')}
        </button>
      </section>
    </div>
  );
}
