import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { api } from './api';
import type { Terrain } from './terrain';
import { loadPhoto } from './localMap';
import { PLACE_KINDS } from '../shared/places';
import type { Scenario } from '../shared/simulation';

export interface Picked {
  id: string;
  kind: string;
  name: string | null;
}
export interface Twin {
  photoDate: string | null;
  setScale(n: number): void;
  setDrape(s: Set<string>): void;
  setPlaces(kinds: Set<string>, hit: Set<string> | null): void;
  setScenario(s: Scenario): void;
  camera(c: 'in' | 'out' | 'left' | 'right' | 'top' | 'reset'): void;
  dispose(): void;
}
const STEP = 2,
  HIT = '#ff4d4d'; // every second cell is enough for the shape; the draped picture carries the detail
const RAMP: [number, number[]][] = [
  [0, [38, 70, 66]],
  [5, [58, 92, 72]],
  [15, [104, 122, 82]],
  [30, [150, 138, 92]],
  [60, [168, 122, 84]],
  [150, [214, 200, 186]],
];
const colour = (m: number) => {
  let i = 1;
  while (i < RAMP.length - 1 && m > RAMP[i][0]) i++;
  const [a, ca] = RAMP[i - 1],
    [b, cb] = RAMP[i],
    k = Math.min(1, Math.max(0, (m - a) / (b - a)));
  return ca.map((v, j) => v + (cb[j] - v) * k);
};

/** Units are kilometres: x east, z south, y up (stretched). Everything is drawn from files on the ResQNet server. */
export async function createTwin(
  el: HTMLElement,
  t: Terrain,
  on: {
    onPick: (p: Picked | null) => void;
    onGround: (lat: number, lng: number) => void;
    /** The graphics card gave up. The picture is gone and will not come back by itself. */
    onLost: () => void;
  },
): Promise<Twin> {
  const get = (n: string) =>
    api<GeoJSON.FeatureCollection>(`/basemap/${n}`, { auth: false }).then(
      g => g.features,
      () => [] as GeoJSON.Feature[],
    ); // a missing layer leaves that layer out
  let renderer: THREE.WebGLRenderer,
    weak = false;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    weak = true; // a weak graphics card may still manage without smooth edges
    renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'low-power' });
  }
  renderer.setPixelRatio(
    weak || (navigator.hardwareConcurrency ?? 8) <= 4 ? 1 : Math.min(2, devicePixelRatio),
  );
  renderer.domElement.addEventListener('webglcontextlost', () => on.onLost());
  el.appendChild(renderer.domElement);
  renderer.domElement.style.display = 'block';
  const image = async () => {
    const p = await loadPhoto();
    if (!p) return null;
    const i = new Image();
    i.src = `/api/basemap/${p.wide.file}`;
    return i.decode().then(
      () => ({ i, date: p.date, at: p.wide.bounds as [[number, number], [number, number]] }),
      () => null,
    );
  };
  const [photo, roads, ways, bodies, rail, builds, places] = (await Promise.all([
    image(),
    ...(
      [
        'osm-roads',
        'osm-waterways',
        'osm-waterbodies',
        'osm-rail',
        'osm-footprints',
        'osm-infrastructure',
      ] as const
    ).map(get),
  ])) as [Awaited<ReturnType<typeof image>>, ...GeoJSON.Feature[][]];
  const kmLat = 111.2,
    kmLng = 111.32 * Math.cos(((t.north - (t.height * t.stepDeg) / 2) * Math.PI) / 180),
    W = t.width * t.stepDeg * kmLng,
    H = t.height * t.stepDeg * kmLat;
  let scale = 12;
  const X = (lng: number) => (lng - t.west) * kmLng - W / 2,
    Z = (lat: number) => (t.north - lat) * kmLat - H / 2,
    y = (m: number) => (m / 1000) * scale;
  const ground = (lat: number, lng: number) => {
    const cx = Math.min(t.width - 1, Math.max(0, Math.floor((lng - t.west) / t.stepDeg))),
      cy = Math.min(t.height - 1, Math.max(0, Math.floor((t.north - lat) / t.stepDeg)));
    return t.grid[cy * t.width + cx] / 10;
  };

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 400);
  scene.add(new THREE.HemisphereLight('#ffffff', '#40505a', 1.6));
  const sun = new THREE.DirectionalLight('#fff4e0', 1.8);
  sun.position.set(-40, 50, -30);
  scene.add(sun);
  const c = new OrbitControls(cam, renderer.domElement);
  c.maxPolarAngle = Math.PI / 2.1;
  c.minDistance = 2;
  c.maxDistance = 160;
  c.enableDamping = false;
  const home = () => {
    cam.position.set(W * 0.75, 34, H * 0.62);
    c.target.set(4, 0, 2);
    c.update();
  };

  const nx = Math.floor((t.width - 1) / STEP) + 1,
    ny = Math.floor((t.height - 1) / STEP) + 1,
    geo = new THREE.PlaneGeometry(W, H, nx - 1, ny - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const m = Float32Array.from(
    { length: nx * ny },
    (_, i) => t.grid[Math.floor(i / nx) * STEP * t.width + (i % nx) * STEP] / 10,
  );
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = Math.round((2048 * t.height) / t.width);
  const g = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const land = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex }));
  scene.add(land);

  const base = document.createElement('canvas');
  base.width = t.width;
  base.height = t.height;
  {
    const b = base.getContext('2d')!,
      im = b.createImageData(t.width, t.height);
    t.grid.forEach((v, i) => {
      const [r, gg, bb] = v === 0 ? [20, 44, 66] : colour(v / 10);
      im.data.set([r, gg, bb, 255], i * 4);
    });
    b.putImageData(im, 0, 0);
  }
  const px = (p: number[]) =>
    [
      ((p[0] - t.west) / (t.width * t.stepDeg)) * canvas.width,
      ((t.north - p[1]) / (t.height * t.stepDeg)) * canvas.height,
    ] as const;
  const path = (line: number[][]) => {
    g.beginPath();
    line.forEach((p, i) => {
      const [a, b] = px(p);
      if (i) g.lineTo(a, b);
      else g.moveTo(a, b);
    });
  };
  const lines = (fs: GeoJSON.Feature[], stroke: string, width: (f: GeoJSON.Feature) => number) => {
    g.strokeStyle = stroke;
    for (const f of fs)
      if (f.geometry.type === 'LineString') {
        g.lineWidth = width(f);
        path(f.geometry.coordinates);
        g.stroke();
      }
  };
  const areas = (fs: GeoJSON.Feature[], fill: string) => {
    g.fillStyle = fill;
    for (const f of fs)
      if (f.geometry.type === 'Polygon') {
        path(f.geometry.coordinates[0]);
        g.fill();
      }
  };
  const ROAD: Record<string, number> = {
    motorway: 3.2,
    trunk: 2.8,
    primary: 2,
    secondary: 1.3,
    tertiary: 0.8,
  };
  function paint(s: Set<string>) {
    g.imageSmoothingEnabled = true;
    g.drawImage(base, 0, 0, canvas.width, canvas.height);
    const seen = photo && s.has('photo');
    if (seen) {
      const [[south, west], [north, east]] = photo.at,
        [x0, y0] = px([west, north]),
        [x1, y1] = px([east, south]);
      g.filter = 'brightness(1.3) saturate(1.15)';
      g.drawImage(photo.i, x0, y0, x1 - x0, y1 - y0);
      g.filter = 'none';
    }
    if (s.has('water') && seen) lines(ways, '#58c4ea', () => 1.2);
    else if (s.has('water')) {
      areas(bodies, '#2f7fb8');
      lines(ways, '#3f95d0', () => 1.6);
    }
    if (s.has('roads')) lines(roads, 'rgba(235,235,225,.75)', f => ROAD[f.properties?.c] ?? 0.8);
    if (s.has('rail')) {
      g.setLineDash([6, 4]);
      lines(rail, '#111', () => 1.8);
      g.setLineDash([]);
    }
    if (s.has('buildings')) areas(builds, '#ffffff');
    tex.needsUpdate = true;
    draw();
  }

  const dots = new THREE.Group(),
    drill = new THREE.Group();
  scene.add(dots, drill);
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#39a0ff', transparent: true, opacity: 0.45, depthWrite: false }),
  );
  water.visible = false;
  scene.add(water);
  let kinds = new Set<string>(),
    hits: Set<string> | null = null,
    sc: Scenario | null = null;
  const clear = (x: THREE.Group) => {
    x.children.forEach(o => {
      const p = o as THREE.Mesh;
      p.geometry.dispose();
      (p.material as THREE.Material).dispose();
    });
    x.clear();
  };
  function putDots() {
    clear(dots);
    for (const k of new Set([...kinds, ...(hits ? Object.keys(PLACE_KINDS) : [])]))
      for (const red of [false, true]) {
        const some = places.filter(
          p => p.properties!.k === k && Boolean(hits?.has(p.properties!.id)) === red && (red || kinds.has(k)),
        );
        if (!some.length) continue;
        const v = some.flatMap(p => {
          const [ln, la] = (p.geometry as GeoJSON.Point).coordinates;
          return [X(ln), y(ground(la, ln)) + 0.08, Z(la)];
        });
        const pts = new THREE.Points(
          new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3)),
          new THREE.PointsMaterial({
            color: red ? HIT : PLACE_KINDS[k].colour,
            size: red ? 8 : 5,
            sizeAttenuation: false,
          }),
        );
        pts.userData = some.map(p => ({ id: p.properties!.id, kind: k, name: p.properties!.n }));
        dots.add(pts);
      }
  }
  function putDrill() {
    clear(drill);
    water.visible = sc?.waterLevelM != null;
    if (sc?.waterLevelM != null) water.position.y = y(sc.waterLevelM) + 0.01;
    sc?.zones.forEach(z => {
      const r = z.radiusM / 1000,
        h = 3,
        o = new THREE.Mesh(
          new THREE.CylinderGeometry(r, r, h, 48, 1, true),
          new THREE.MeshBasicMaterial({
            color: '#ff9f43',
            transparent: true,
            opacity: 0.45,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
      o.position.set(X(z.lng), y(ground(z.lat, z.lng)) + h / 2 - 0.5, Z(z.lat));
      drill.add(o);
    });
    sc?.teams.forEach(x => {
      const o = new THREE.Mesh(
        new THREE.ConeGeometry(0.35, 1.2, 12),
        new THREE.MeshLambertMaterial({ color: '#4ade80' }),
      );
      o.position.set(X(x.lng), y(ground(x.lat, x.lng)) + 0.7, Z(x.lat));
      drill.add(o);
    });
  }
  let queued = 0;
  const draw = () => {
    queued ||= requestAnimationFrame(() => {
      queued = 0;
      renderer.render(scene, cam);
    });
  }; // drawn only when something changes
  const size = () => {
    const w = el.clientWidth,
      h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    draw();
  };
  const ro = new ResizeObserver(size);
  ro.observe(el);
  c.addEventListener('change', draw);

  let down: [number, number] = [0, 0];
  const ray = new THREE.Raycaster();
  const press = (e: PointerEvent) => {
    down = [e.clientX, e.clientY];
  };
  const click = (e: MouseEvent) => {
    if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const b = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(
      new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2),
      cam,
    );
    ray.params.Points.threshold = cam.position.distanceTo(c.target) * 0.008;
    const p = ray.intersectObjects(dots.children)[0];
    on.onPick(p ? p.object.userData[p.index!] : null);
    const l = ray.intersectObject(land)[0];
    if (l) on.onGround(t.north - (l.point.z + H / 2) / kmLat, t.west + (l.point.x + W / 2) / kmLng);
  };
  renderer.domElement.addEventListener('pointerdown', press);
  renderer.domElement.addEventListener('click', click);
  const turn = (a: number) => {
    const o = cam.position
      .clone()
      .sub(c.target)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
    cam.position.copy(c.target).add(o);
  };
  const near = (k: number) => cam.position.sub(c.target).multiplyScalar(k).add(c.target);
  size();
  home();
  return {
    photoDate: photo?.date ?? null,
    setScale(n) {
      scale = n;
      for (let i = 0; i < m.length; i++) pos.setY(i, y(m[i]));
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
      putDots();
      putDrill();
      draw();
    },
    setDrape: paint,
    setPlaces(k, h) {
      kinds = k;
      hits = h;
      putDots();
      draw();
    },
    setScenario(s) {
      sc = s;
      putDrill();
      draw();
    },
    camera(a) {
      if (a === 'in') near(0.75);
      if (a === 'out') near(1.33);
      if (a === 'left') turn(0.35);
      if (a === 'right') turn(-0.35);
      if (a === 'top') cam.position.set(c.target.x, 95, c.target.z + 0.1);
      if (a === 'reset') home();
      c.update();
      draw();
    },
    dispose() {
      ro.disconnect();
      if (queued) cancelAnimationFrame(queued);
      c.dispose();
      clear(dots);
      clear(drill);
      geo.dispose();
      tex.dispose();
      (land.material as THREE.Material).dispose();
      water.geometry.dispose();
      (water.material as THREE.Material).dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // else each visit keeps one of the browser's 16 or so contexts, and the oldest map goes blank
      renderer.domElement.remove();
    },
  };
}
