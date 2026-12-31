import { lazy, Suspense, useState } from 'react';
import LandingPage from './landing/LandingPage';
import { AuthProvider, useAuth } from './lib/auth';
import { t, useLang } from './lib/i18n';
import { Logo } from './components/Chrome';
import Wait from './components/Wait';
import { go, usePath } from './lib/router';
const DashboardApp = lazy(() => import('./dashboard/DashboardApp'));

/** Shown while the application code is fetched. */
const Splash = () => (
  <Wait what="application" className="grid min-h-screen place-content-center text-center">
    <span>
      <span className="block motion-safe:animate-pulse">
        <Logo kind="emblem" className="mx-auto h-28 w-28" />
      </span>
      <span className="text-sm text-text-muted">{t('Loading…')}</span>
    </span>
  </Wait>
);
/** On every page, and it cannot be closed: nobody may mistake practice data for the real thing. */
function PracticeBanner() {
  const { config } = useAuth();
  // Until the server says which copy this is, a line of the same height keeps the page from jumping.
  const text = !config
    ? t('Research project, not an emergency service. In danger, call 112.')
    : config.demo
      ? t(
          'DEMONSTRATION. Areas, people, incidents and stock here are made up. Reports reach nobody. In danger, call 112.',
        )
      : config.training
        ? t('TRAINING COPY. Areas, accounts, incidents and stock here are made up for practice.')
        : null;
  return (
    text && (
      <aside
        aria-label={t('Practice notice')}
        className="relative z-[1300] bg-gold flex min-h-10 items-center justify-center px-4 py-1 text-center sm:min-h-6 text-xs font-semibold text-ink"
        data-testid={!config ? 'start-banner' : config.demo ? 'demo-banner' : 'training-banner'}
      >
        {text}
      </aside>
    )
  );
}
/** Rebuilt when the person or the role changes: lists, notices and live updates of the old role are gone at once. */
const Workspace = ({ entered }: { entered: boolean }) => (
  <DashboardApp key={useAuth().who} entered={entered} />
);
export default function App() {
  const path = usePath();
  const [entered, setEntered] = useState(false);
  const open = (to: string) => {
    setEntered(true);
    go(to);
    window.scrollTo(0, 0);
  };
  useLang(); // redraws everything when the language changes
  return (
    <AuthProvider>
      <PracticeBanner />
      {path[0] === 'app' ? (
        <Suspense fallback={<Splash />}>
          <Workspace entered={entered} />
        </Suspense>
      ) : (
        <LandingPage onOpen={open} />
      )}
    </AuthProvider>
  );
}
