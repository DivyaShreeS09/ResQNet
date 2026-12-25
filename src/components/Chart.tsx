import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { t } from '../lib/i18n';

export interface Line {
  name: string;
  colour: string;
  values: (number | null)[];
  kind?: 'line' | 'bar';
  dash?: boolean;
}
const nicer = (max: number) => {
  const p = 10 ** Math.floor(Math.log10(max || 1)),
    m = max / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
};
/** One measure over time on one axis. A missing value is a gap, never a zero. Arrow keys and touch read single values; the table holds them all. */
export default function Chart({
  title,
  unit,
  labels,
  lines,
  now,
  height = 190,
  tick,
  zero = true,
  note,
}: {
  title: string;
  unit: string;
  labels: string[];
  lines: Line[];
  now?: number;
  height?: number;
  tick: (l: string, i: number) => string | null;
  zero?: boolean;
  note?: string;
}) {
  const id = useId(),
    [at, setAt] = useState<number | null>(null),
    box = useRef<HTMLElement>(null),
    [W, setW] = useState(560),
    H = height,
    L = 44,
    R = 10,
    T = 12,
    B = 24,
    n = labels.length;
  useEffect(() => {
    const o = new ResizeObserver(e => setW(Math.max(260, Math.round(e[0].contentRect.width))));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []); // drawn at its real width, so text keeps its size
  const { lo, hi } = useMemo(() => {
    const v = lines.flatMap(l => l.values).filter((x): x is number => x !== null && Number.isFinite(x));
    if (!v.length) return { lo: 0, hi: 1 };
    const mx = Math.max(...v),
      mn = Math.min(...v);
    if (zero) return { lo: Math.min(0, mn), hi: nicer(Math.max(mx, 0.5)) };
    const pad = Math.max((mx - mn) * 0.12, 0.5);
    return { lo: Math.floor(mn - pad), hi: Math.ceil(mx + pad) };
  }, [lines, zero]);
  const step = (W - L - R) / Math.max(1, n),
    x = (i: number) => L + (i + 0.5) * step,
    y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B),
    grid = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
  const path = (v: (number | null)[]) => {
    let d = '',
      pen = false;
    v.forEach((q, i) => {
      if (q === null || !Number.isFinite(q)) {
        pen = false;
        return;
      }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(q).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const show = (v: number | null) => (v === null ? t('no value') : `${Math.round(v * 100) / 100} ${unit}`),
    move = (e: React.PointerEvent<SVGSVGElement>) => {
      const b = e.currentTarget.getBoundingClientRect();
      setAt(Math.max(0, Math.min(n - 1, Math.floor((((e.clientX - b.left) / b.width) * W - L) / step))));
    };
  const empty = lines.every(l => l.values.every(v => v === null));
  const bars = lines.filter(l => l.kind === 'bar'),
    bw = Math.max(1, Math.min(24, step - 2) / Math.max(1, bars.length));
  return (
    <figure ref={box} className="min-w-0">
      <figcaption id={id} className="mb-1 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
        <b className="font-semibold">{title}</b>
        <span className="text-xs text-text-muted">{unit}</span>
        {lines.length > 1 &&
          lines.map(l => (
            <span key={l.name} className="flex items-center gap-1.5 text-xs">
              <span
                aria-hidden
                className="inline-block w-3"
                style={{
                  borderTop: `${l.kind === 'bar' ? 8 : 2}px ${l.dash ? 'dashed' : 'solid'} ${l.colour}`,
                }}
              />
              {l.name}
            </span>
          ))}
      </figcaption>
      {empty ? (
        <p className="text-sm text-text-muted">{t('No values for this period.')}</p>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="block w-full touch-pan-y"
            role="img"
            aria-labelledby={id}
            tabIndex={0}
            onPointerMove={move}
            onPointerDown={move}
            onPointerLeave={() => setAt(null)}
            onBlur={() => setAt(null)}
            onKeyDown={e => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                e.preventDefault();
                setAt(a => Math.max(0, Math.min(n - 1, (a ?? now ?? 0) + (e.key === 'ArrowRight' ? 1 : -1))));
              }
            }}
          >
            {grid.map(g => (
              <g key={g}>
                <line
                  x1={L}
                  x2={W - R}
                  y1={y(g)}
                  y2={y(g)}
                  stroke="var(--color-op-border)"
                  strokeWidth={g === 0 ? 1.4 : 0.7}
                />
                <text x={L - 6} y={y(g) + 4} textAnchor="end" fontSize="11" fill="var(--color-text-muted)">
                  {Math.round(g * 10) / 10}
                </text>
              </g>
            ))}
            {labels.map((l, i) => {
              const q = tick(l, i);
              return (
                q &&
                (W > 420 || i % 2 === 0 || n < 14) && (
                  <text
                    key={i}
                    x={x(i)}
                    y={H - 7}
                    textAnchor="middle"
                    fontSize="11"
                    fill="var(--color-text-muted)"
                  >
                    {q}
                  </text>
                )
              );
            })}
            {now !== undefined && now >= 0 && (
              <>
                <rect
                  x={x(now)}
                  y={T}
                  width={Math.max(0, W - R - x(now))}
                  height={H - T - B}
                  fill="var(--color-brand)"
                  opacity="0.05"
                />
                <line
                  x1={x(now)}
                  x2={x(now)}
                  y1={T}
                  y2={H - B}
                  stroke="var(--color-text-muted)"
                  strokeDasharray="3 3"
                />
                <text x={x(now) + 4} y={T + 9} fontSize="10" fill="var(--color-text-muted)">
                  {t('now')}
                </text>
              </>
            )}
            {bars.map((l, k) =>
              l.values.map(
                (v, i) =>
                  v !== null &&
                  v !== 0 && (
                    <path
                      key={`${k}-${i}`}
                      d={`M${x(i) - (bw * bars.length) / 2 + k * bw} ${y(0)}V${Math.min(y(v), y(0) - 1)}h${Math.max(1, bw - 1)}V${y(0)}z`}
                      fill={l.colour}
                    />
                  ),
              ),
            )}
            {lines
              .filter(l => l.kind !== 'bar')
              .map(l => (
                <path
                  key={l.name}
                  d={path(l.values)}
                  fill="none"
                  stroke={l.colour}
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeDasharray={l.dash ? '5 4' : undefined}
                />
              ))}
            {at !== null && (
              <>
                <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="var(--color-text)" strokeWidth="0.8" />
                {lines.map(l => {
                  const v = l.values[at];
                  return (
                    l.kind !== 'bar' &&
                    v !== null && (
                      <circle
                        key={l.name}
                        cx={x(at)}
                        cy={y(v)}
                        r="4"
                        fill={l.colour}
                        stroke="var(--color-surface)"
                        strokeWidth="2"
                      />
                    )
                  );
                })}
              </>
            )}
          </svg>
          {at !== null && (
            <div
              role="status"
              className="pointer-events-none absolute top-1 z-10 border border-op-border bg-surface px-2 py-1 text-xs shadow-lg"
              style={
                x(at) > W / 2
                  ? { right: `${100 - (x(at) / W) * 100 + 1.5}%` }
                  : { left: `${(x(at) / W) * 100 + 1.5}%` }
              }
            >
              <b>{labels[at].replace('T', ' ')}</b>
              {lines.map(l => (
                <span key={l.name} className="block whitespace-nowrap">
                  {lines.length > 1 && `${l.name}: `}
                  {show(l.values[at])}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      {note && <p className="mt-1 text-xs text-text-muted">{note}</p>}
      {!empty && (
        <details className="mt-1 text-xs">
          <summary className="cursor-pointer text-text-muted">{t('Show as a table')}</summary>
          <div
            className="mt-1 max-h-56 overflow-auto"
            tabIndex={0}
            role="group"
            aria-label={t('Table, scrolls sideways or down')}
          >
            <table className="w-full text-left">
              <thead>
                <tr>
                  <th className="pr-3">{t('Time')}</th>
                  {lines.map(l => (
                    <th key={l.name} className="pr-3">
                      {l.name} ({unit})
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="font-mono">
                {labels.map((l, i) => (
                  <tr key={l} className="border-t border-op-border">
                    <td className="pr-3">{l.replace('T', ' ')}</td>
                    {lines.map(q => (
                      <td key={q.name} className="pr-3">
                        {q.values[i] ?? '–'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </figure>
  );
}
