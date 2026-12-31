import { placeState } from '../../components/Place';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Building2, Play } from 'lucide-react';
import * as gl from 'maplibre-gl';
import { t, useLang } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useDark } from '../../lib/prefs';
import { streetInfo } from '../../lib/localMap';
import { retryPieces } from '../../lib/streetMap';
import { fontsReady, FONTS } from '../../lib/streets';
import { streetStyle } from '../../lib/streetStyle';
import { PlaceSearch } from '../../components/PlaceFinder';
import { btn, Head, Hypothetical, Range, useAction } from '../../components/ui';
import Wait from '../../components/Wait';
import { STUDIO_START, type StudioInput, type StudioResult } from '../../shared/simulation';

const LocalMap = lazy(() => import('../../components/LocalMap'));
const VIEW: [string, number, number][] = [
  ['Marina and Fort St George', 80.2835, 13.0725],
  ['T. Nagar', 80.2335, 13.0405],
  ['Velachery', 80.2205, 12.9785],
  ['Guindy', 80.2117, 13.0067],
  ['Madurai temple town', 78.1193, 9.9195],
  ['Coimbatore', 76.9658, 11.0014],
];
type Water = { s: StudioInput; r: StudioResult };
const shape = (w: Water | null) => ({
  type: 'FeatureCollection' as const,
  features: (w?.r.steps.at(-1)?.tiles ?? []).map(x => {
    const h = w!.r.tileDeg / 2;
    return {
      type: 'Feature' as const,
      properties: { share: x.share },
      geometry: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [x.lng - h, x.lat - h],
            [x.lng + h, x.lat - h],
            [x.lng + h, x.lat + h],
            [x.lng - h, x.lat + h],
            [x.lng - h, x.lat - h],
          ],
        ],
      },
    };
  }),
});
/** Mapped streets and buildings as solids, for any town in Tamil Nadu, with modelled water of two scenarios to switch between. */
export default function City3D() {
  const el = useRef<HTMLDivElement>(null),
    m = useRef<gl.Map | null>(null),
    dark = useDark(),
    lang = useLang(),
    { may, config } = useAuth(),
    drills = may('simulation.access') && Boolean(config?.features.simulation);
  const [ok, setOk] = useState<boolean | null>(null),
    [solid, setSolid] = useState(true),
    [names, setNames] = useState(true),
    [why, setWhy] = useState(''),
    [round, setRound] = useState(0),
    [sel, setSel] = useState<string>(''),
    [rain, setRain] = useState(110),
    [runs, setRuns] = useState<Water[]>([]),
    [on, setOn] = useState(-1),
    [at, setAt] = useState<[number, number]>([placeState().spot.lat, placeState().spot.lng]),
    act = useAction();
  const cur = runs[on] ?? null,
    now = useRef(cur);
  now.current = cur;
  const water = () => {
    const g = m.current;
    if (!g?.isStyleLoaded()) return;
    const src = g.getSource('water3d') as gl.GeoJSONSource | undefined;
    if (src) src.setData(shape(now.current));
    else {
      g.addSource('water3d', { type: 'geojson', data: shape(now.current) });
      g.addLayer(
        {
          id: 'water3d',
          type: 'fill',
          source: 'water3d',
          paint: { 'fill-color': '#27a4e8', 'fill-opacity': ['+', 0.08, ['*', 0.55, ['get', 'share']]] },
        },
        g.getLayer('solid') ? 'solid' : undefined,
      );
    }
  };
  const style = () => streetStyle({ dark, lang, origin: location.origin, photo: null, solid, plain: !names });
  useEffect(() => {
    let live = true;
    void Promise.all([streetInfo(), fontsReady()]).then(([i]) => {
      if (!live) return;
      if (!i) {
        setWhy(t('The street map is not available on this server right now.'));
        return setOk(false);
      }
      try {
        const g = new gl.Map({
          container: el.current!,
          style: style(),
          center: [placeState().spot.lng, placeState().spot.lat],
          zoom: 15.6,
          pitch: 60,
          bearing: -25,
          maxPitch: 75,
          minZoom: 6,
          maxZoom: 18.5,
          localIdeographFontFamily: FONTS,
          attributionControl: { compact: false },
          cooperativeGestures: true,
        } as gl.MapOptions);
        m.current = g;
        // Maplibre rebuilds the picture when the graphics card comes back. If it does not within five seconds, the flat map takes over.
        let gone = 0;
        g.on('webglcontextlost', () => {
          clearTimeout(gone);
          gone = window.setTimeout(() => {
            if (!live) return;
            m.current = null;
            g.remove();
            setOk(false);
          }, 5000);
        });
        g.on('webglcontextrestored', () => clearTimeout(gone));
        g.on('remove', retryPieces(g));
        g.addControl(new gl.NavigationControl({ visualizePitch: true }), 'bottom-right');
        g.on('styledata', water);
        g.on('idle', water);
        g.on('click', e => {
          const f = g.queryRenderedFeatures(e.point),
            b = f.find(x => x.layer.id === 'solid'),
            n = f.find(x => x.properties.name);
          setSel(
            [
              n && String(n.properties[lang === 'ta' && n.properties['name:ta'] ? 'name:ta' : 'name']),
              b &&
                (b.properties.render_height && b.properties.render_height !== 5
                  ? t('building about {0} m high on the map', [Math.round(b.properties.render_height)])
                  : t('building, height not mapped')),
            ]
              .filter(Boolean)
              .join(' · ') || t('Nothing named here'),
          );
        });
        setOk(true);
      } catch {
        setOk(false);
      }
    });
    return () => {
      live = false;
      m.current?.remove();
      m.current = null;
    };
  }, [round]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    m.current?.setStyle(style(), { diff: false });
  }, [dark, lang, solid, names]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(water, [cur]); // eslint-disable-line react-hooks/exhaustive-deps
  const fly = (lng: number, lat: number) => {
    setAt([lat, lng]);
    m.current?.[matchMedia('(prefers-reduced-motion: reduce)').matches ? 'jumpTo' : 'flyTo']({
      center: [lng, lat],
      zoom: 15.8,
      pitch: 60,
    });
  };
  return (
    <section className="panel space-y-4 p-5" data-testid="city3d">
      <Head icon={Building2} title={t('Streets and buildings in 3D')} />
      <p className="max-w-prose text-sm">
        {t(
          'Every mapped building in Tamil Nadu. Most have no height on the map and are drawn 5 m high. Drag to move, hold the right button or two fingers to turn, and select anything to read about it.',
        )}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        {VIEW.map(([n, x, y]) => (
          <button key={n} className={btn} onClick={() => fly(x, y)}>
            {t(n)}
          </button>
        ))}
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={solid} onChange={e => setSolid(e.target.checked)} />
          {t('Buildings')}
        </label>
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" checked={names} onChange={e => setNames(e.target.checked)} />
          {t('Names and places')}
        </label>
      </div>
      <div className="max-w-md">
        <PlaceSearch near={placeState().spot} onPick={x => fly(x.lng, x.lat)} />
      </div>
      {ok === false && (
        <p role="alert" className="border border-warning/50 bg-warning/10 p-3 text-sm">
          {why || t('This browser cannot draw buildings in 3D, so the same place is shown as a flat map.')}{' '}
          <button
            className={btn}
            onClick={() => {
              setWhy('');
              setOk(null);
              setRound(round + 1);
            }}
          >
            {t('Try again')}
          </button>
        </p>
      )}
      {ok === false && (
        <Suspense fallback={<Wait what="flat map" />}>
          <LocalMap key={at.join()} label={t('Flat map of this place')} center={at} zoom={15} deps={[]} />
        </Suspense>
      )}
      <div
        ref={el}
        role="application"
        aria-label={t('Streets and buildings in 3D')}
        className={`h-[36rem] w-full border border-op-border ${ok === false ? 'hidden' : ''}`}
      />
      {sel && (
        <p role="status" className="text-sm">
          <b>{t('Selected:')}</b> {sel}
        </p>
      )}
      {drills && (
        <div className="space-y-3 border-t border-op-border pt-4">
          <Hypothetical>
            {t(
              'Lay the water model over the streets near Chennai. Run two amounts of rain and switch between them.',
            )}
          </Hypothetical>
          <div className="flex flex-wrap items-end gap-4">
            <div className="w-64">
              <Range
                label={t('Rainfall rate')}
                unit={t('mm/h')}
                min={20}
                max={200}
                step={10}
                value={rain}
                onChange={setRain}
              />
            </div>
            <button
              className={btn}
              disabled={act.busy}
              onClick={() =>
                void act.run(async () => {
                  const s = { ...STUDIO_START, rainMmHr: rain },
                    r = (
                      await api<{ result: StudioResult }>('/simulation/run', {
                        method: 'POST',
                        body: { kind: 'studio', params: s },
                      })
                    ).result;
                  const next = [...runs, { s, r }].slice(-2);
                  setRuns(next);
                  setOn(next.length - 1);
                })
              }
            >
              <Play size={13} aria-hidden className="inline" />{' '}
              {act.busy ? t('Running the scenario…') : t('Add this scenario')}
            </button>
            <div role="group" aria-label={t('Water shown')} className="flex flex-wrap gap-1.5">
              <button
                aria-pressed={on < 0}
                className={`${btn} ${on < 0 ? 'border-brand! bg-brand/15!' : ''}`}
                onClick={() => setOn(-1)}
              >
                {t('No water')}
              </button>
              {runs.map((x, i) => (
                <button
                  key={i}
                  aria-pressed={on === i}
                  className={`${btn} ${on === i ? 'border-brand! bg-brand/15!' : ''}`}
                  onClick={() => setOn(i)}
                >
                  {t('{0} mm/h: {1} km²', [x.s.rainMmHr, x.r.km2])}
                </button>
              ))}
            </div>
            {act.note}
          </div>
        </div>
      )}
    </section>
  );
}
