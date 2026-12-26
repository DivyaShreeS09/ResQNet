import { useEffect, useRef, useState } from 'react';
import { t } from '../../lib/i18n';
import { api } from '../../lib/api';
import { heightAt, type Terrain } from '../../lib/terrain';
import { PLACE_KINDS } from '../../shared/places';
import { Range } from '../../components/ui';

const STEPS = ['#264642', '#3a5c48', '#687a52', '#968a5c', '#a87a54', '#d6c8ba'].map(h =>
    [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)),
  ),
  TOP = [2, 5, 10, 20, 60, 1e9];
/** The same ground heights as the 3D view, drawn flat, for browsers without 3D. It answers one question: what lies below a height? */
export default function Flat2D({ terrain: g }: { terrain: Terrain }) {
  const el = useRef<HTMLCanvasElement>(null),
    [level, setLevel] = useState(5),
    [places, setPlaces] = useState<{ k: string; n: string | null; lat: number; lng: number; h: number }[]>(
      [],
    );
  useEffect(() => {
    let live = true;
    api<GeoJSON.FeatureCollection<GeoJSON.Point>>('/basemap/osm-infrastructure', { auth: false }).then(
      r =>
        live &&
        setPlaces(
          r.features.flatMap(f => {
            const [lng, lat] = f.geometry.coordinates,
              h = heightAt(g, lat, lng);
            return h === null ? [] : [{ k: f.properties!.k, n: f.properties!.n ?? null, lat, lng, h }];
          }),
        ),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [g]);
  useEffect(() => {
    const c = el.current!.getContext('2d')!,
      img = c.createImageData(g.width, g.height);
    for (let i = 0; i < g.grid.length; i++) {
      const h = g.grid[i] / 10,
        rgb = h <= 0 ? [22, 52, 84] : h <= level ? [79, 155, 217] : STEPS[TOP.findIndex(x => h <= x)];
      img.data.set([...rgb, 255], i * 4);
    }
    c.putImageData(img, 0, 0);
    const size = Math.max(2, g.width / 250);
    for (const p of places) {
      c.fillStyle = PLACE_KINDS[p.k]?.colour ?? '#fff';
      c.globalAlpha = p.h <= level ? 1 : 0.35;
      c.beginPath();
      c.arc((p.lng - g.west) / g.stepDeg, (g.north - p.lat) / g.stepDeg, size, 0, 7);
      c.fill();
    }
    c.globalAlpha = 1;
  }, [g, level, places]);
  const low = places.filter(p => p.h <= level);
  let land = 0,
    below = 0;
  for (const v of g.grid)
    if (v > 0) {
      land++;
      if (v <= level * 10) below++;
    }
  return (
    <section className="panel mx-4 grid gap-5 p-4 text-sm lg:mx-6 lg:grid-cols-2" data-testid="flat-terrain">
      <canvas
        ref={el}
        width={g.width}
        height={g.height}
        role="img"
        aria-label={t('Flat map of ground heights around Chennai. Blue is land up to {0} m.', [level])}
        className="w-full border border-op-border"
      />
      <div className="space-y-3">
        <h2 className="text-base font-semibold">{t('Which mapped places stand on low ground?')}</h2>
        <Range
          label={t('Height above the sea')}
          unit="m"
          min={1}
          max={30}
          step={1}
          value={level}
          onChange={setLevel}
        />
        <p>
          {t('{0}% of the land in this area lies at or below {1} m.', [
            Math.round((100 * below) / land),
            level,
          ])}
        </p>
        <ul className="space-y-1">
          {Object.entries(PLACE_KINDS).map(([k, v]) => {
            const all = places.filter(p => p.k === k).length;
            return (
              all > 0 && (
                <li key={k} className="flex items-center gap-2">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: v.colour }} />
                  {t('{0}: {1} of {2} on ground this low', [
                    t(v.label),
                    low.filter(p => p.k === k).length,
                    all,
                  ])}
                </li>
              )
            );
          })}
        </ul>
        <details>
          <summary className="cursor-pointer">{t('Lowest hospitals')}</summary>
          <ul className="mt-1 list-disc pl-5">
            {places
              .filter(p => p.k === 'hospital' && p.n)
              .sort((a, b) => a.h - b.h)
              .slice(0, 12)
              .map((p, i) => (
                <li key={i}>
                  {p.n}: {p.h.toFixed(1)} m
                </li>
              ))}
          </ul>
        </details>
        <p className="text-xs text-text-muted">
          {t(
            'Height alone does not show where water goes. Drains, walls and rain decide that, so this is not a flood map. Heights can be wrong by several metres between buildings.',
          )}
        </p>
      </div>
    </section>
  );
}
