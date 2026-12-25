import { useEffect, useState } from 'react';
import { emergencyLikely } from '../../shared/nearby';
import { Navigation, Phone, Users } from 'lucide-react';
import { nice, t, when } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useListing } from '../../lib/useApi';
import L from 'leaflet';
import LocalMap from '../../components/LocalMap';
import { DataGate } from '../../components/Provenance';
import { Head } from '../../components/ui';
import { drawRoute, RouteCard, useRoutePlan, type Destination } from '../../components/RoutePlanner';
import ReportForm from './ReportForm';

/** The original citizen portal: helplines, routes, reporting and what others reported. No account is needed. */
export default function CitizenPortal() {
  const plan = useRoutePlan();
  const sites =
      useListing<{ id: string; kind: string; name: string; lat: number | null; lng: number | null }>(
        '/facilities',
      ).value?.data ?? [],
    reports = useListing<{ id: string; hazardType: string; summary: string | null; createdAt: string }>(
      '/reports/public',
    );
  const [mapped, setMapped] = useState<Destination[]>([]);
  useEffect(() => {
    let live = true;
    api<GeoJSON.FeatureCollection<GeoJSON.Point>>('/basemap/osm-infrastructure', { auth: false }).then(
      g =>
        live &&
        setMapped(
          g.features
            .filter(
              f => f.properties!.k === 'hospital' && f.properties!.n && emergencyLikely(f.properties!.n),
            )
            .map(f => ({
              id: f.properties!.id,
              label: f.properties!.n,
              lat: f.geometry.coordinates[1],
              lng: f.geometry.coordinates[0],
              group: 'mapped',
            })),
        ),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  const call = 'micro rounded-md inline-flex min-h-10 items-center gap-2 px-4 font-bold';
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center gap-4">
        <div className="grow basis-72">
          <p className="micro flex items-center gap-2 text-brand">
            <Users size={13} aria-hidden />
            {t('Citizen emergency and evacuation portal')}
          </p>
          <h2 className="text-lg font-semibold">{t('Evacuation routes and incident reporting')}</h2>
          <p className="text-sm text-text-muted">
            {t('Find a way to a relief centre or hospital, and report stranded people, flooding or damage.')}
          </p>
        </div>
        <p className="flex flex-wrap gap-2">
          <a href="tel:112" className={`${call} bg-critical text-ink`}>
            <Phone size={14} aria-hidden />
            {t('Emergency: 112')}
          </a>
          <a href="tel:1070" className={`${call} border border-op-border`}>
            <Phone size={14} aria-hidden />
            {t('State disaster helpline: 1070')}
          </a>
        </p>
      </header>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <section className="panel p-5 xl:order-last">
          <ReportForm />
        </section>
        <section className="panel space-y-4 p-5">
          <Head icon={Navigation} title={t('Evacuation route engine')} />
          <LocalMap
            label={t('Map of the route')}
            center={[12.99, 80.225]}
            zoom={13}
            chennai
            className="h-80"
            deps={[plan.from, plan.to, plan.avoid, plan.reply, plan.reach, plan.chosen, plan.aim]}
            draw={(g, m) => {
              drawRoute(g, plan);
              m.off('click').on('click', e => plan.place(e.latlng.lat, e.latlng.lng));
              const o = plan.options[plan.chosen];
              if (plan.reach && !o)
                m.fitBounds(L.geoJSON(plan.reach.data).getBounds(), { padding: [20, 20] });
              if (o)
                m.fitBounds(
                  o.geometry.coordinates.map(([x, y]) => [y, x] as [number, number]),
                  { maxZoom: 15, padding: [30, 30] },
                );
            }}
          />
          <RouteCard
            plan={plan}
            destinations={[
              ...sites
                .filter(s => s.lat !== null && ['shelter', 'hospital'].includes(s.kind))
                .map(s => ({
                  id: s.id,
                  label: s.name,
                  lat: s.lat!,
                  lng: s.lng!,
                  group: 'verified' as const,
                })),
              ...mapped,
            ]}
          />
        </section>
      </div>
      <section className="panel p-5">
        <Head icon={Users} title={t('Verified community reports')} />
        <DataGate label={t('Verified reports')} state={reports}>
          {rows => (
            <ul className="grid gap-3 text-sm md:grid-cols-2 xl:grid-cols-3">
              {rows.slice(0, 12).map(r => (
                <li key={r.id} className="border border-op-border bg-bg p-3">
                  <b>{nice(r.hazardType)}</b>
                  <p>{r.summary ?? t('no summary')}</p>
                  <p className="mt-1 font-mono text-xs text-text-muted">{when(r.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </DataGate>
      </section>
    </div>
  );
}
