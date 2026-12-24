import React, { lazy, Suspense, useState } from 'react';
import LandingPage from './landing/LandingPage';
import { AuthProvider, useAuth } from './lib/auth';
import { t, useLang } from './lib/i18n';
import { go, usePath } from './lib/router';
const DashboardApp = lazy(() => import('./dashboard/DashboardApp'));

/** On every page, and it cannot be closed: nobody may mistake practice data for the real thing. */
function PracticeBanner() {
  const { config } = useAuth(); const text = config?.demo ? t('DEMONSTRATION. Areas, people, incidents and stock here are made up. Reports reach nobody. In danger, call 112.') : config?.training ? t('TRAINING COPY. Areas, accounts, incidents and stock here are made up for practice.') : null;
  return text && <aside aria-label={t('Practice notice')} className="bg-info px-4 py-1.5 text-center text-sm font-bold text-ink" data-testid={config?.demo ? 'demo-banner' : 'training-banner'}>{text}</aside>;
}
export default function App() {
  const path = usePath(); const [entered, setEntered] = useState(false); const open = (to: string) => { setEntered(true); go(to); window.scrollTo(0, 0); }; useLang();   // redraws everything when the language changes
  return <AuthProvider><PracticeBanner />{path[0] === 'app' ? <Suspense fallback={null}><DashboardApp entered={entered} /></Suspense> : <LandingPage onOpen={open} />}</AuthProvider>;
}
