import React, { useState } from 'react';
import {
  Activity,
  CloudRain,
  Flame,
  Mountain,
  Sun,
  Tornado,
  TreeDeciduous,
  Waves,
  Droplets,
} from 'lucide-react';
import { t } from '../lib/i18n';
import { HAZARDS } from '../shared/hazards';
import type { Disaster } from '../shared/cascade';

/** One drawn cross-section of Tamil Nadu, from the hills to the sea. Each hazard sits where it happens. It is a drawing, never an observation. */
const SPOTS: {
  k: string;
  hazard: string;
  name: string;
  icon: typeof Sun;
  x: number;
  y: number;
  drill?: Disaster;
}[] = [
  {
    k: 'landslide',
    hazard: 'landslide',
    name: 'Landslides',
    icon: Mountain,
    x: 9,
    y: 34,
    drill: 'landslide',
  },
  { k: 'fire', hazard: 'forest_fire', name: 'Fires', icon: Flame, x: 20, y: 50, drill: 'wildfire' },
  { k: 'heat', hazard: 'heatwave', name: 'Heatwaves', icon: Sun, x: 30, y: 17 },
  { k: 'drought', hazard: 'drought', name: 'Drought', icon: Droplets, x: 37, y: 60 },
  {
    k: 'quake',
    hazard: 'earthquake',
    name: 'Earthquakes',
    icon: Activity,
    x: 46,
    y: 86,
    drill: 'earthquake',
  },
  { k: 'rain', hazard: 'heavy_rain', name: 'Heavy rainfall', icon: CloudRain, x: 54, y: 17 },
  { k: 'flood', hazard: 'urban_flood', name: 'Floods', icon: Waves, x: 63, y: 62, drill: 'flood' },
  { k: 'cyclone', hazard: 'cyclone', name: 'Cyclones', icon: Tornado, x: 80, y: 22, drill: 'cyclone' },
  { k: 'tsunami', hazard: 'tsunami', name: 'Tsunamis', icon: Waves, x: 91, y: 56, drill: 'tsunami' },
];
const TOWERS = [
  [772, 60, 34],
  [812, 104, 30],
  [848, 76, 38],
  [892, 150, 32],
  [930, 92, 40],
  [976, 122, 28],
  [1088, 86, 36],
  [1130, 132, 30],
  [1166, 70, 40],
  [1212, 98, 30],
  [1248, 54, 36],
];
export default function HazardScene() {
  const [at, setAt] = useState(6);
  const s = SPOTS[at],
    h = HAZARDS.find(x => x.key === s.hazard)!;
  const on = (k: string) => `hz hz-${k} ${s.k === k ? 'on' : ''}`;
  const row = (name: string, body: React.ReactNode, held: boolean) => (
    <div className="border-t border-op-border pt-3">
      <dt className="flex items-center gap-2 text-xs font-semibold text-text-muted">
        <span
          aria-hidden
          className={`h-2 w-2 rounded-full ${held ? 'bg-safe' : 'border border-text-muted'}`}
        />
        {name}
      </dt>
      <dd className="mt-1 text-sm">{body}</dd>
    </div>
  );
  return (
    <div>
      <div className="hz-stage" data-hazard={s.k} style={{ '--at': s.x } as React.CSSProperties}>
        <div className="hz-wide">
          <svg
            viewBox="0 0 1600 640"
            preserveAspectRatio="xMidYMax slice"
            aria-hidden
            className="absolute inset-0 h-full w-full"
          >
            <defs>
              <linearGradient id="hz-sea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--sea1)" />
                <stop offset="1" stopColor="var(--sea2)" />
              </linearGradient>
              <linearGradient id="hz-hill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--hill1)" />
                <stop offset="1" stopColor="var(--hill2)" />
              </linearGradient>
              <radialGradient id="hz-glow">
                <stop offset="0" stopColor="#ffb347" stopOpacity=".95" />
                <stop offset=".4" stopColor="#ff7a2f" stopOpacity=".45" />
                <stop offset="1" stopColor="#ff7a2f" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="hz-sun">
                <stop offset="0" stopColor="#fff3cf" />
                <stop offset=".25" stopColor="#ffd884" stopOpacity=".9" />
                <stop offset="1" stopColor="#ffb347" stopOpacity="0" />
              </radialGradient>
            </defs>
            <g className={on('heat')}>
              <circle cx="480" cy="120" r="230" fill="url(#hz-sun)" />
              <circle cx="480" cy="120" r="44" fill="#ffe9b0" />
            </g>
            <path
              d="M0 250C60 190 110 150 160 118C200 146 230 196 280 214C330 180 372 214 430 262C500 300 580 330 680 352L680 640L0 640Z"
              fill="var(--far)"
            />
            <path
              d="M0 330C50 262 96 208 150 178C190 214 214 268 262 292C306 268 350 300 410 340C480 380 580 404 720 414L720 640L0 640Z"
              fill="url(#hz-hill)"
            />
            <path
              d="M150 178C176 210 196 250 230 280M96 208C120 250 130 300 180 340M262 292C280 330 330 350 360 384M20 300C60 330 100 380 160 410"
              stroke="var(--line)"
              strokeWidth="1.5"
              fill="none"
            />
            <g className={on('landslide')}>
              <path
                d="M150 178C142 226 128 262 104 300C88 330 84 372 110 414L214 414C222 372 208 330 192 296C180 262 170 222 150 178Z"
                fill="#a8703a"
              />
              <path
                d="M150 200C146 250 134 290 118 330M160 240C164 290 178 330 176 390M132 340a9 7 0 1 0 18 0a9 7 0 1 0-18 0M160 366a12 9 0 1 0 24 0a12 9 0 1 0-24 0M118 384a11 8 0 1 0 22 0a11 8 0 1 0-22 0"
                fill="#7c4d24"
                stroke="#5f3a1a"
                strokeWidth="2"
              />
            </g>
            <g fill="var(--tree)">
              {[250, 272, 296, 318, 344, 366, 392, 416, 440].map((x, i) => (
                <path
                  key={x}
                  d={`M${x} ${350 + i * 7 + (i % 3) * 5}l-11 34h22zM${x} ${334 + i * 7 + (i % 3) * 5}l-8 26h16z`}
                />
              ))}
            </g>
            <g className={on('fire')}>
              <ellipse cx="330" cy="372" rx="170" ry="92" fill="url(#hz-glow)" />
              {[276, 304, 332, 360, 388].map((x, i) => (
                <path
                  key={x}
                  className="flame"
                  style={{ animationDelay: `${i * -0.31}s` }}
                  d={`M${x} ${392 + i * 5}c-16-18-6-34 0-52c4 14 20 22 14 40c-2 10-8 14-14 12z`}
                  fill="#ffc35c"
                  stroke="#ff7a2f"
                  strokeWidth="3"
                />
              ))}
              <path
                d="M330 330C318 280 360 250 338 200C326 170 356 140 344 100"
                stroke="var(--smoke)"
                strokeWidth="26"
                strokeLinecap="round"
                fill="none"
                opacity=".4"
              />
            </g>
            <path
              d="M430 402C520 412 640 420 760 420L1310 420C1340 424 1352 440 1376 452L1600 640L0 640L0 430C140 392 300 392 430 402Z"
              fill="var(--soil)"
            />
            <path d="M0 470C200 440 420 470 700 466S1180 460 1400 476L1600 500V640H0Z" fill="var(--rock1)" />
            <path d="M0 536C260 510 520 540 800 530S1300 540 1600 560V640H0Z" fill="var(--rock2)" />
            <path d="M0 594C300 578 620 604 940 590S1400 600 1600 606V640H0Z" fill="var(--rock3)" />
            <path
              d="M690 436L742 640M690 436l12 46-10 14 24 64-8 12 34 68"
              stroke="var(--rock3)"
              strokeWidth="4"
              fill="none"
            />
            <g className={on('quake')} fill="none" stroke="#f4b247" strokeWidth="3">
              {[26, 62, 102, 146].map((r, i) => (
                <circle
                  key={r}
                  className="ring"
                  style={{ animationDelay: `${i * 0.35}s` }}
                  cx="736"
                  cy="560"
                  r={r}
                  opacity={1 - i * 0.2}
                />
              ))}
              <circle cx="736" cy="560" r="8" fill="#f4b247" />
            </g>
            <g className={on('drought')}>
              <path d="M500 414C560 404 680 404 736 418L720 452C640 440 560 442 512 450Z" fill="#c99a5e" />
              <path
                d="M512 430l28-6 16 14 34-12 20 14 36-14 22 14 32-10M556 438l-6 10M610 440l6 8M668 440l-4 10M590 426l-6-14M646 426l8-14"
                stroke="#7c5426"
                strokeWidth="2.5"
                fill="none"
              />
            </g>
            <g>
              <path
                d="M560 418v-44M560 392l-16-16M560 386l14-18M640 420v-34M640 404l12-14"
                stroke="var(--tree)"
                strokeWidth="5"
                strokeLinecap="round"
              />
            </g>
            <g fill="var(--city)">
              {TOWERS.map(([x, hh, w]) => (
                <path key={x} d={`M${x} 424V${424 - hh}h${w}V424z`} />
              ))}
              <path d="M1010 424V392h12v-24h8v-24h8v-22h8v-20h6l6-16 6 16h6v20h8v22h8v24h8v24h12v32z" />
            </g>
            <g className="windows" fill="var(--lit)">
              {TOWERS.flatMap(([x, hh, w], i) =>
                [...Array(Math.floor(hh / 16))].flatMap((_, r) =>
                  [0, 1, 2]
                    .filter(c => (r * 3 + c * 5 + i * 7) % 4)
                    .map(c => (
                      <rect
                        key={`${x}${r}${c}`}
                        x={x + 6 + (c * (w - 12)) / 3}
                        y={424 - hh + 8 + r * 16}
                        width="4"
                        height="6"
                      />
                    )),
                ),
              )}
            </g>
            <path
              d="M1030 368h48M1022 392h64M1038 344h32M1046 322h16"
              stroke="var(--lit)"
              strokeWidth="2"
              opacity=".7"
            />
            <path
              d="M740 430C860 422 960 440 1080 430S1260 424 1330 436L1376 452L1330 462C1180 446 1080 460 960 450S800 446 740 452Z"
              fill="url(#hz-sea)"
            />
            <g className={on('flood')}>
              <path
                className="swell"
                d="M684 452Q712 402 786 398T846 398T906 398T966 398T1026 398T1086 398T1146 398T1206 398T1266 398T1320 398Q1362 410 1392 458L684 458Z"
                fill="#1fa6cf"
                opacity=".78"
              />
              <path
                className="swell"
                style={{ animationDelay: '-1.2s' }}
                d="M676 460Q712 414 786 412T846 412T906 412T966 412T1026 412T1086 412T1146 412T1206 412T1266 412T1320 412Q1362 424 1392 462L676 462Z"
                fill="#0d6d96"
                opacity=".7"
              />
            </g>
            <path
              d="M1340 436C1420 428 1500 436 1600 430V640H1560C1500 560 1420 480 1340 436Z"
              fill="url(#hz-sea)"
            />
            <path
              d="M1380 452Q1410 444 1440 452T1500 452T1560 452T1620 452M1430 482Q1460 474 1490 482T1550 482T1610 482M1480 516Q1510 508 1540 516T1600 516"
              stroke="var(--foam)"
              strokeWidth="2"
              fill="none"
            />
            <g className={on('tsunami')}>
              <path
                d="M1330 446C1370 440 1380 400 1404 360C1424 326 1466 310 1500 328C1478 330 1462 346 1470 370C1484 344 1520 340 1540 362C1520 366 1512 384 1524 404C1556 420 1580 424 1600 424V470H1380C1360 462 1340 456 1330 446Z"
                fill="#127ba4"
              />
              <path
                d="M1404 360C1424 326 1466 310 1500 328C1478 330 1462 346 1470 370C1484 344 1520 340 1540 362M1392 400C1410 380 1430 372 1450 384M1384 426C1420 404 1470 412 1510 420"
                stroke="#e6f8fe"
                strokeWidth="4"
                fill="none"
                strokeLinecap="round"
              />
            </g>
            <g className={on('rain')}>
              <path
                d="M724 118C700 116 700 88 734 86C732 60 772 44 802 60C822 24 900 16 926 58C964 42 1006 62 1000 92C1036 92 1040 120 1006 122Z"
                fill="var(--cloud)"
              />
              <path
                className="fall"
                d="M740 140l-26 70M790 136l-40 108M840 140l-30 82M884 136l-42 116M934 140l-30 84M982 136l-40 108M770 230l-30 82M862 236l-28 76M950 238l-28 78"
                stroke="#4fc3e6"
                strokeWidth="4"
                strokeLinecap="round"
              />
            </g>
            <g className={on('cyclone')}>
              <g className="spin" fill="none" stroke="var(--cloud)" strokeLinecap="round">
                {[0, 120, 240].map(a => (
                  <g key={a} transform={`rotate(${a} 1290 160) `}>
                    <path
                      d="M1290 142C1330 120 1376 140 1386 188C1392 226 1366 262 1330 270"
                      strokeWidth="26"
                      opacity=".85"
                    />
                    <path d="M1300 128C1356 100 1416 130 1424 196" strokeWidth="9" opacity=".6" />
                  </g>
                ))}
              </g>
              <circle cx="1290" cy="160" r="13" fill="var(--sky-b)" />
            </g>
          </svg>
          {SPOTS.map((x, i) => (
            <button
              key={x.k}
              aria-pressed={i === at}
              onClick={() => setAt(i)}
              onMouseEnter={() => setAt(i)}
              className="hz-pin"
              style={{ left: `${x.x}%`, top: `${x.y}%` }}
            >
              <x.icon size={16} aria-hidden />
              <span>{t(x.name)}</span>
            </button>
          ))}
        </div>
      </div>
      <div
        className="mx-auto grid max-w-7xl gap-x-10 gap-y-6 px-4 py-8 sm:px-6 lg:grid-cols-[1fr_2.2fr]"
        aria-live="polite"
      >
        <div>
          <h3 className="flex items-center gap-3 text-3xl font-semibold tracking-tight">
            <s.icon size={28} aria-hidden className="text-gold" />
            {t(s.name)}
          </h3>
          <p className="mt-3 text-sm text-text-muted">{t(h.limits)}</p>
          <p className="mt-2 text-xs text-text-muted">{t('Responsible: {0}', [t(h.authority)])}</p>
        </div>
        <dl className="grid content-start gap-5 sm:grid-cols-3">
          {row(t('Monitoring'), t(h.monitoring), false)}
          {row(
            t('Past records and analysis'),
            h.analysis.length ? (
              <ul className="space-y-1">
                {h.analysis.map(a => (
                  <li key={a}>{t(a)}</li>
                ))}
              </ul>
            ) : (
              t('No data held')
            ),
            h.analysis.length > 0,
          )}
          {row(
            t('What-if simulation'),
            s.drill
              ? t('Available to staff in Cascading AI, on real terrain and mapped places')
              : t('Not available for this hazard'),
            Boolean(s.drill),
          )}
        </dl>
      </div>
      <p className="mx-auto max-w-7xl px-4 text-xs text-text-muted sm:px-6">
        <TreeDeciduous size={13} aria-hidden className="mr-1 inline" />
        {t(
          'The landscape is a drawing and shows no current event. Earthquakes, tsunamis, landslides and street floods cannot be forecast here.',
        )}
      </p>
    </div>
  );
}
