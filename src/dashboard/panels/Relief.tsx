import { useEffect, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw, RotateCw } from 'lucide-react';
import { t } from '../../lib/i18n';
import { loadPhoto } from '../../lib/localMap';
import { useDark } from '../../lib/prefs';
import type { Terrain } from '../../lib/terrain';

const W = 720,
  H = 400;
/** The land in 3D without a graphics card: each column of the picture is walked from near to far, and only ground that rises above what is already drawn is painted. */
function draw(
  c: CanvasRenderingContext2D,
  g: Terrain,
  skin: ImageData | null,
  turn: number,
  near: number,
  tall: number,
  dark: boolean,
) {
  const img = c.createImageData(W, H),
    px = new Uint32Array(img.data.buffer),
    cell = g.stepDeg * 111_000, // metres
    span = Math.max(g.width, g.height),
    far = span * near,
    cx = g.width / 2 - Math.sin(turn) * -far,
    cy = g.height / 2 + Math.cos(turn) * far,
    eye = (far * 0.62 * cell) | 0,
    tilt = 0.62,
    lens = H * 1.15,
    rgb = (r: number, gg: number, b: number) => (255 << 24) | (b << 16) | (gg << 8) | r;
  for (let y = 0; y < H; y++) {
    const k = y / H;
    px.fill(
      dark ? rgb(12 + 16 * k, 28 + 26 * k, 46 + 34 * k) : rgb(143 + 50 * k, 184 + 34 * k, 214 + 20 * k),
      y * W,
      (y + 1) * W,
    );
  }
  const top = new Int32Array(W).fill(H);
  for (let d = far * 0.25; d < far + span * 0.8; d += Math.max(0.6, d / 700))
    for (let x = 0; x < W; x++) {
      const side = ((x - W / 2) / lens) * d,
        gx = (cx + Math.sin(turn) * -d + Math.cos(turn) * side) | 0,
        gy = (cy - Math.cos(turn) * d - Math.sin(turn) * -side) | 0;
      if (gx < 1 || gy < 1 || gx >= g.width || gy >= g.height) continue;
      const i = gy * g.width + gx,
        h = Math.max(0, g.grid[i] / 10) * tall,
        y = Math.max(0, (H * 0.5 + ((eye - h) / (d * cell) - tilt) * lens) | 0);
      if (y >= top[x]) continue;
      const slope = Math.max(-1, Math.min(1, ((g.grid[i] - g.grid[i - 1]) / 10) * 0.12)),
        light = (dark ? 0.72 : 1) * (1 + slope * 0.6);
      let r = 60,
        gg = 96,
        b = 78;
      if (skin) {
        const j = i * 4;
        r = skin.data[j];
        gg = skin.data[j + 1];
        b = skin.data[j + 2];
      }
      const p = rgb(Math.min(255, r * light), Math.min(255, gg * light), Math.min(255, b * light));
      for (let q = y; q < top[x]; q++) px[q * W + x] = p;
      top[x] = y;
    }
  c.putImageData(img, 0, 0);
}
/** The satellite photo cut to the heights, one colour for each measured height. */
async function loadSkin(g: Terrain): Promise<ImageData | null> {
  const p = await loadPhoto();
  if (!p) return null;
  const img = new Image();
  img.src = `/api/basemap/${p.wide.file}`;
  await img.decode();
  const [[south, west], [north, east]] = p.wide.bounds as [[number, number], [number, number]],
    c = document.createElement('canvas');
  c.width = g.width;
  c.height = g.height;
  const x = (lng: number) => (lng - g.west) / g.stepDeg,
    y = (lat: number) => (g.north - lat) / g.stepDeg,
    k = c.getContext('2d', { willReadFrequently: true })!;
  k.fillStyle = '#2f5f6b';
  k.fillRect(0, 0, g.width, g.height);
  k.drawImage(img, x(west), y(north), x(east) - x(west), y(south) - y(north));
  return k.getImageData(0, 0, g.width, g.height);
}
export default function Relief({ terrain: g, tall }: { terrain: Terrain; tall: number }) {
  const el = useRef<HTMLCanvasElement>(null),
    [turn, setTurn] = useState(-0.1),
    [near, setNear] = useState(0.95),
    [skin, setSkin] = useState<ImageData | null>(null),
    dark = useDark();
  useEffect(() => {
    let live = true;
    loadSkin(g).then(
      s => live && setSkin(s),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [g]);
  useEffect(() => {
    const c = el.current?.getContext('2d');
    if (c) draw(c, g, skin, turn, near, tall, dark);
  }, [g, skin, turn, near, tall, dark]);
  return (
    <div className="relative mx-4 lg:mx-6">
      <canvas
        ref={el}
        width={W}
        height={H}
        role="img"
        data-testid="relief"
        aria-label={t('Ground around Chennai in 3D, heights stretched {0} times.', [tall])}
        className="w-full border border-op-border"
      />
      <div className="absolute right-3 top-3 grid overflow-hidden rounded-md border border-op-border bg-surface/95">
        {(
          [
            [Plus, 'Zoom in', () => setNear(n => Math.max(0.5, n - 0.12))],
            [Minus, 'Zoom out', () => setNear(n => Math.min(1.4, n + 0.12))],
            [RotateCcw, 'Turn left', () => setTurn(a => a - 0.35)],
            [RotateCw, 'Turn right', () => setTurn(a => a + 0.35)],
          ] as const
        ).map(([I, l, f]) => (
          <button
            key={l}
            type="button"
            aria-label={t(l)}
            title={t(l)}
            onClick={f}
            className="grid h-11 w-11 place-items-center -outline-offset-2 hover:bg-surface-2 hover:text-brand"
          >
            <I size={17} aria-hidden />
          </button>
        ))}
      </div>
    </div>
  );
}
