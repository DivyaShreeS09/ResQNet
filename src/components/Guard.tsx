import React from 'react';
import { t } from '../lib/i18n';
import { noteFault } from '../lib/diagnostics';
import { btn } from './ui';

/** Keeps the rest of the app usable when one page cannot be loaded, for example without a connection. */
export default class Guard extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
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
