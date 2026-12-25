import React, { useEffect, useState } from 'react';
import { t } from '../lib/i18n';
import { drawing, noteFault } from '../lib/diagnostics';
import { btn } from './ui';

/** "Loading…" that cannot last for ever without a word: after ten seconds it says so, offers a reload and keeps a diagnostic record. */
export default function Wait({
  what,
  className = '',
  children,
}: {
  what: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const i = setTimeout(() => {
      setSlow(true);
      void drawing().then(d => {
        const r = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
        noteFault(
          'still loading',
          `${what}; browser draws: ${d ? 'yes' : 'no'}; files: ${r.length}; last file after ${Math.round(Math.max(0, ...r.map(x => x.responseEnd)))} ms`,
        );
      });
    }, 10_000);
    return () => clearTimeout(i);
  }, [what]);
  return (
    <div role="status" className={className}>
      {children ?? t('Loading…')}
      {slow && (
        <p className="mt-2 text-sm">
          {t('This is taking longer than it should. In danger, do not wait: call 112.')}{' '}
          <button className={`${btn} mt-1`} onClick={() => window.location.reload()}>
            {t('Try again')}
          </button>
        </p>
      )}
    </div>
  );
}
