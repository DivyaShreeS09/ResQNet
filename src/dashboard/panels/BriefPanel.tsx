import { useState } from 'react';
import { t } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { primary, useAction } from '../../components/ui';

interface Brief {
  availability: string;
  summary: string | null;
  items: { statement: string; refs: string[]; uncertainty: string }[];
  dataGaps: string[];
  notCovered: string[];
  removed: number;
  model: string;
}
/** AI draft over the reader's own open incidents and unread reports. The server drops sentences that cite nothing real. */
export default function BriefPanel() {
  const [b, setB] = useState<Brief | null>(null);
  const a = useAction();
  const { config } = useAuth();
  if (config?.features.ai === 'none')
    return (
      <p className="text-sm" data-testid="ai-off">
        {t('AI is switched off on this server. Everything else works without it.')}
      </p>
    );
  return (
    <div className="max-w-3xl space-y-3 text-sm">
      <h2 className="text-lg font-semibold">{t('Incident summary')}</h2>
      <p>
        {t(
          'Drafts a summary of the open incidents and unread reports in your area. The wording is written by AI and can be wrong. It decides nothing and contacts nobody.',
        )}
      </p>
      <button
        className={primary}
        disabled={a.busy}
        onClick={() => {
          setB(null);
          void a.run(async () => setB(await api<Brief>('/ai/situation-brief', { method: 'POST', body: {} })));
        }}
      >
        {a.busy ? t('Reading the records…') : t('Draft a summary')}
      </button>
      {a.busy && <p role="status">{t('This can take a minute.')}</p>}
      {a.note}
      {b?.availability === 'no_data' && (
        <p role="status">{t('There are no open incidents or reports in your area.')}</p>
      )}
      {b?.items && (
        <div data-testid="brief" className="space-y-3">
          {b.summary && <p className="border border-op-border p-3">{b.summary}</p>}
          <ol className="space-y-2">
            {b.items.map((i, k) => (
              <li key={k} lang="en" className="border border-op-border p-3">
                {i.statement}
                <p className="text-xs text-text-muted">
                  {t('From {0}. Uncertain: {1}', [i.refs.join(', '), i.uncertainty])}
                </p>
              </li>
            ))}
          </ol>
          {b.notCovered.length > 0 && (
            <p role="alert" className="text-warning">
              {t('Not covered by this summary: {0}. Read them yourself.', [b.notCovered.join(', ')])}
            </p>
          )}
          {b.removed > 0 && (
            <p className="text-xs text-warning">
              {t(
                '{0} AI sentence(s) were removed because they could not be tied to a record or made a claim AI must not make.',
                [b.removed],
              )}
            </p>
          )}
          <p className="text-xs text-text-muted">
            {t('AI draft by {0}, not official. A person must check it.', [b.model])}
          </p>
        </div>
      )}
    </div>
  );
}
