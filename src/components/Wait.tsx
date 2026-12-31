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
    // A browser short of memory can stop fetching files without an error. One reload for each tab, only when nothing has arrived lately.
    const j = setTimeout(() => {
      const last = Math.max(
        0,
        ...performance
          .getEntriesByType('resource')
          .map(x => (x.name.includes('/assets/') ? (x as PerformanceResourceTiming).responseEnd : 0)),
      );
      if (!/^(page file|application)$/.test(what) || !navigator.onLine || performance.now() - last < 15_000)
        return;
      try {
        if (sessionStorage.getItem('resqnet-reloaded')) return;
        sessionStorage.setItem('resqnet-reloaded', '1');
      } catch {
        return; // without this mark it could reload for ever
      }
      window.location.reload();
    }, 40_000);
    return () => {
      clearTimeout(i);
      clearTimeout(j);
    };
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

/** Keeps the rest of the app usable when one page cannot be loaded, for example without a connection. */
export class Guard extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  declare props: Readonly<{ children: React.ReactNode }>;
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: Error) {
    noteFault('page failed', e.message);
  }
  render() {
    return this.state.failed ? (
      <div role="alert" className="m-4 border border-warning/50 bg-warning/10 p-3 text-sm">
        <p>{t('This page could not be opened. It may need a connection, or a newer version of the app.')}</p>
        <button className={`${btn} mt-2`} onClick={() => window.location.reload()}>
          {t('Try again')}
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
