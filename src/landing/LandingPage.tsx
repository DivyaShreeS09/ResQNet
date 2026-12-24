import React, { lazy, Suspense, useEffect } from 'react';
import { NonOfficialNotice } from '../components/Provenance';
import { Brand, LangButton, ThemeSelect } from '../components/Chrome';
import { primary } from '../components/ui';
import { t } from '../lib/i18n';
const LocalMap = lazy(() => import('../components/LocalMap'));

/** Honest landing page: states what exists today and what does not. No simulated feeds, no accuracy or "real-time" claims. */
export default function LandingPage({ onOpenApp }: { onOpenApp: () => void }) {
  useEffect(() => { document.title = `${t('Disaster information for Tamil Nadu')} · ResQNet`; });
  const list = (id: string, title: string, rows: string[]) => <section aria-labelledby={id}><h2 id={id} className="mb-3 border-b-2 border-brand pb-1 text-lg font-semibold">{title}</h2><ul className="space-y-2.5">{rows.map(x => <li key={x}>{x}</li>)}</ul></section>;
  return (
    <div className="min-h-screen bg-bg text-text">
      <header className="bg-nav text-nav-text"><div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2.5"><span className="text-white"><Brand /></span><span className="text-xs">{t('Research build, not operational')}</span><div className="ml-auto flex items-center gap-2"><LangButton /><ThemeSelect /></div></div></header>
      <aside aria-label={t('Emergency notice')} className="border-b border-critical/50 bg-critical/10 px-4 py-2.5 text-center text-sm"><strong>{t('In an emergency call 112.')}</strong> {t('ResQNet is an independent development project. It is not an official alerting or dispatch service and is not affiliated with any government body.')}</aside>
      <main className="mx-auto max-w-6xl px-4 pb-16">
        <section className="grid items-center gap-8 py-10 lg:grid-cols-[1fr_1.1fr] lg:py-14">
          <div className="space-y-5"><h1 className="text-3xl font-semibold leading-tight md:text-[2.6rem]">{t('Disaster information and incident coordination for Tamil Nadu')}</h1>
            <p className="max-w-prose text-text-muted">{t('ResQNet keeps citizen reports, incidents, relief stock and past disaster records in one place. It starts with Chennai and is designed for all 38 districts. No official source is connected, so it shows no current weather, river or risk information.')}</p>
            <button onClick={onOpenApp} className={`${primary} px-6 py-3 text-base`}>{t('Open the application')}</button></div>
          <Suspense fallback={<div className="h-80 lg:h-[26rem]" />}><LocalMap label={t('Map of Tamil Nadu: coast, rivers and main towns')} center={[10.9, 78.6]} zoom={7} still className="h-80 lg:h-[26rem]" deps={[]} /></Suspense>
        </section>
        <div className="grid gap-x-12 gap-y-8 md:grid-cols-2">
          {list('w', t('What works now'), [t('Anyone can send an incident report without an account. It is stored even if the connection drops, and sent when it returns.'), t('Verified staff review reports for their own area only, open incidents, assign them and set stock aside. None of this contacts an emergency service.'), t('Relief centres show how full they are, with the time staff last entered it.'), t('A map and a 3D terrain view of Chennai keep working offline once saved.'), t('Past floods, cyclones, earthquakes and gauge records can be studied, each with its source.'), t('What-if scenarios for drills are clearly labelled and kept apart from real records.')])}
          {list('x', t('What does not exist yet'), [t('No official alerts, SMS or cell broadcast. Those channels stay off until an authorised provider approves them.'), t('No live weather, river levels or satellite images, and no flood forecasts. Downloaded government files are still being checked and only authorised staff can see them.'), t('No verified evacuation routes. No route is ever labelled safe.'), t('No guarantee that anyone reads a report in time. A received report does not mean help is on the way.')])}
        </div>
        <section className="mt-10 max-w-prose"><h2 className="mb-2 text-lg font-semibold">{t('How AI is used')}</h2><p>{t('AI is optional. When it is on, it only drafts text for staff, cites the records it was given, and is labelled as unofficial. It never rejects a report, calls a route safe, orders an evacuation or sends an alert.')}</p></section>
        <div className="mt-10 border-t border-op-border pt-4"><NonOfficialNotice /></div>
      </main>
    </div>
  );
}
