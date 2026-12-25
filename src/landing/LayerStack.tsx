import React, { useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n';

const LAYERS: [file: string, name: string, text: string][] = [
  [
    'response',
    'Resources and response',
    'Hospitals, fire stations and substations as mapped, with the stock and beds staff enter.',
  ],
  [
    'scenario',
    'Hazard and scenario analysis',
    'Water from one run of the Simulation Studio: 110 mm of rain an hour for three hours. An exercise.',
  ],
  [
    'satellite',
    'Satellite intelligence',
    'A Sentinel-2 photo of 20 November 2026. Radar images from 2015 show where water stood.',
  ],
  ['water', 'Water and observations', 'Rivers, lakes and canals, with past readings from government gauges.'],
  [
    'roads',
    'Roads and infrastructure',
    'Main roads, railways and public buildings that people and power depend on.',
  ],
  ['terrain', 'Terrain', 'Ground height every 30 metres. It decides where water goes.'],
];
/** South Chennai taken apart. Every plane is drawn from the same stored data the application uses. Scrolling lifts them apart and lays them back. */
export default function LayerStack() {
  const box = useRef<HTMLDivElement>(null),
    [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current!;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.style.setProperty('--open', '1');
      return;
    }
    let frame = 0;
    const run = () => {
      frame = 0;
      const r = el.getBoundingClientRect(),
        p = Math.min(1, Math.max(0, (innerHeight * 0.75 - r.top) / (r.height - innerHeight * 0.25)));
      el.style.setProperty('--open', String(Math.min(1, Math.min(p * 3.2, (1 - p) * 5 + 0.35))));
    };
    const ask = () => {
      frame ||= requestAnimationFrame(run);
    };
    run();
    addEventListener('scroll', ask, { passive: true });
    addEventListener('resize', ask);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('scroll', ask);
      removeEventListener('resize', ask);
    };
  }, []);
  return (
    <div ref={box} className="stack-track">
      <div className="stack-view mx-auto grid max-w-7xl items-center gap-6 px-4 sm:px-6 lg:grid-cols-[1.35fr_1fr]">
        <div
          className="stack-stage"
          role="img"
          aria-label={t(
            'Six map layers of south Chennai floating above each other: terrain, roads, water, satellite, scenario and response',
          )}
        >
          <div className="stack-tilt">
            {LAYERS.map(([f], i) => (
              <div
                key={f}
                className="stack-plane"
                data-dim={at !== null && at !== i}
                style={{ '--n': LAYERS.length - 1 - i } as React.CSSProperties}
              >
                <img src={`/scene/layer-${f}.webp`} alt="" loading="lazy" width={760} height={760} />
              </div>
            ))}
          </div>
        </div>
        <div>
          <p className="text-sm font-semibold text-brand">{t('Intelligence in layers')}</p>
          <h2 className="mt-2 text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">
            {t('See the Connections Others Miss.')}
          </h2>
          <p className="mt-4 max-w-md text-text-muted">
            {t(
              'Heavy rain matters because of the ground it falls on, the roads it cuts and the hospitals those roads serve. ResQNet keeps these layers together, so one question can cross all of them.',
            )}
          </p>
          <ol className="mt-6">
            {LAYERS.map(([f, n, d], i) => (
              <li key={f}>
                <button
                  className="stack-row"
                  aria-pressed={at === i}
                  onClick={() => setAt(at === i ? null : i)}
                  onMouseEnter={() => setAt(i)}
                  onMouseLeave={() => setAt(null)}
                >
                  <b>{t(n)}</b>
                  <span>{t(d)}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
