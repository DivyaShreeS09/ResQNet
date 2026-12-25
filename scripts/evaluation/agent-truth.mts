// Works out again what each agent said in an evaluation run, by other means: plain arithmetic over the stored tables, and fresh requests to the public weather services and the route engine.
//   npx tsx scripts/evaluation/agent-truth.mts <run.json> <out.json> [database] [staff user id]
// Distances assume a round Earth. The agents count inside circles drawn in degrees, so counts may differ by 8% or 2; weather may have been updated in between, so 1.5 units or 25% counts as equal.
import fs from 'node:fs';
import pg from 'pg';
import { RIVERS } from '../../src/shared/places';
const [file, out, db = 'resqnet_agents_training', user = '900f65d0-7755-451d-8b4e-2d386197f72d'] =
    process.argv.slice(2),
  run = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    results: {
      id: string;
      looked: { lat: number; lng: number; name: string };
      said: Record<string, string[]>;
    }[];
  };
const c = new pg.Client({ connectionString: `postgres://postgres:resqnet_local_only@127.0.0.1:55440/${db}` });
await c.connect();
const q = async (s: string, v: unknown[] = []) => (await c.query(s, v)).rows as any[];
const rad = Math.PI / 180,
  km = (a: number, b: number, x: number, y: number) => {
    const h =
      Math.sin(((x - a) * rad) / 2) ** 2 +
      Math.cos(a * rad) * Math.cos(x * rad) * Math.sin(((y - b) * rad) / 2) ** 2;
    return 12742.0176 * Math.asin(Math.sqrt(h));
  };
const osm = await q('SELECT kind, name, care, ST_Y(location) lat, ST_X(location) lng FROM osm_places'),
  rec = await q(
    'SELECT kind, properties p, observed_on::text d, ST_Y(location) lat, ST_X(location) lng FROM hazard_records',
  ),
  halls = await q(
    `SELECT kind, capacity_available free, ST_Y(location) lat, ST_X(location) lng FROM public_facilities`,
  ),
  events = await q('SELECT name, starts_on::text a, ends_on::text b, facts FROM hazard_events');
const area = (await q('SELECT area_id FROM user_role_assignments WHERE user_id=$1', [user]))[0]?.area_id,
  reports = (
    await q(
      `SELECT hazard_type h, status::text s, duplicate_of dup, ST_Y(location) lat, ST_X(location) lng FROM reports WHERE area_id=$1`,
      [area],
    )
  ).filter(r => !['dismissed', 'resolved'].includes(r.s)),
  stock = await q('SELECT label, quantity, unit FROM resources WHERE area_id=$1', [area]);
await c.end();
const spots = new Map(run.results.map(r => [`${r.looked.lat},${r.looked.lng}`, r.looked])),
  near = (n: number) => Math.round(n * 100) / 100,
  list = [...spots.values()],
  get = async (u: string) => {
    const r = await fetch(u);
    if (!r.ok) throw new Error(`${r.status} ${u.slice(0, 60)}`);
    return r.json() as Promise<any>;
  };
const wx = [
    await get(
      `https://api.open-meteo.com/v1/forecast?latitude=${list.map(p => near(p.lat))}&longitude=${list.map(p => near(p.lng))}&current=temperature_2m,relative_humidity_2m,wind_speed_10m&hourly=precipitation,wind_gusts_10m&forecast_days=5&timezone=Asia%2FKolkata`,
    ),
  ].flat(),
  sky = new Map(list.map((p, i) => [`${p.lat},${p.lng}`, wx[i]])),
  flow = await get(
    `https://flood-api.open-meteo.com/v1/flood?latitude=${RIVERS.map(r => r[2])}&longitude=${RIVERS.map(r => r[3])}&daily=river_discharge&forecast_days=8`,
  );
const tally: Record<string, [number, number]> = {},
  wrong: string[] = [],
  unread = new Set<string>();
const like = (a: number, b: number, t: number, p: number) => Math.abs(a - b) <= Math.max(t, Math.abs(b) * p);
const kept = new Map<string, any[]>(),
  local = (a: number, b: number) => {
    const k = `${a},${b}`;
    if (!kept.has(k))
      kept.set(
        k,
        osm.filter(x => Math.abs(x.lat - a) < 0.6 && Math.abs(x.lng - b) < 0.6),
      );
    return kept.get(k)!;
  };
for (const r of run.results)
  for (const [agent, lines] of Object.entries(r.said))
    for (const s of lines) {
      const { lat, lng } = r.looked,
        around = (l: any[], k: number) => l.filter(x => km(lat, lng, x.lat, x.lng) <= k),
        of = (kind: string) => local(lat, lng).filter(x => x.kind === kind),
        n = (s.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
      let ok: boolean | null = null,
        want = '';
      const w = sky.get(`${lat},${lng}`),
        t0 = w.hourly.time.findIndex((t: string) => t >= w.current.time.slice(0, 13)),
        next = (k: string, h: number) =>
          w.hourly[k].slice(t0, t0 + h).map((x: number | null) => x ?? 0) as number[],
        sum = (h: number) => next('precipitation', h).reduce((a, b) => a + b, 0);
      let m: RegExpExecArray | null;
      if (/^Now, by the model/.test(s)) {
        want = `${w.current.temperature_2m}, ${w.current.relative_humidity_2m}`;
        ok = like(n[0], w.current.temperature_2m, 2, 0) && like(n[1], w.current.relative_humidity_2m, 12, 0);
      } else if (/^The model expects/.test(s)) {
        want = `${sum(24).toFixed(1)}, ${sum(72).toFixed(1)}`;
        ok = like(n[0], sum(24), 1.5, 0.25) && like(n[2], sum(72), 1.5, 0.25);
      } else if (/^Strongest gust/.test(s)) {
        const g = Math.max(...next('wind_gusts_10m', 48));
        want = String(g);
        ok = like(n[1], g, 5, 0.15);
      } else if ((m = /^Modelled flow of the (\w+)/.exec(s))) {
        const i = RIVERS.findIndex(x => x[0] === m![1]),
          f = flow[i].daily.river_discharge.slice(0, 7) as number[];
        want = `${f[0]}, ${Math.max(...f)}; nearest ${[...RIVERS].sort((a, b) => km(lat, lng, a[2], a[3]) - km(lat, lng, b[2], b[3]))[0][0]}`;
        ok =
          want.endsWith(m[1]) && like(n.at(-2)!, f[0], 0.3, 0.1) && like(n.at(-1)!, Math.max(...f), 0.3, 0.1);
      } else if ((m = /^Nearest (mapped|hospital)([^:]*): (.+), ([\d.]+) km/.exec(s))) {
        const what = m[2],
          pool = /government/.test(what)
            ? of('hospital').filter(x => x.care === 'public')
            : /emergencies/.test(what)
              ? of('hospital').filter(x => x.care === 'emergency')
              : of(
                  /pharmacy/.test(what)
                    ? 'pharmacy'
                    : /police/.test(what)
                      ? 'police'
                      : /fire/.test(what)
                        ? 'fire_station'
                        : 'hospital',
                ),
          named = pool.filter(x => x.name === m![3]).map(x => km(lat, lng, x.lat, x.lng)),
          best = Math.min(...pool.map(x => km(lat, lng, x.lat, x.lng))),
          d = Number(m[4]);
        want = `nearest of any kind ${best.toFixed(2)}`;
        ok =
          named.some(x => like(d, x, 0.06, 0.01)) &&
          (like(d, best, 0.06, 0.01) || (m[0].includes('hospital') && best < d));
      } // a nearer eye or dental hospital is passed over on purpose
      else if (/^Mapped within about 5 km: \d+ hospitals/.test(s)) {
        const a = ['hospital', 'school'].map(k => around(of(k), 5).length);
        want = String(a);
        ok = a.every((x, i) => like(n[i + 1], x, 2, 0.08));
      } else if (/^Mapped within about 5 km: \d+ power/.test(s)) {
        const a = ['power', 'waterworks', 'telecom', 'bridge', 'rail'].map(k => around(of(k), 5).length);
        want = String(a);
        ok = a.every((x, i) => like(n[i + 1], x, 2, 0.08));
      } else if (
        (m = /^Quickest of the nearest hospitals by road: (.+), ([\d.]+) km, about (\d+) min/.exec(s))
      ) {
        const ds: [number, number][] = [];
        for (const h of of('hospital')
          .filter(x => x.name === m![1] && km(lat, lng, x.lat, x.lng) < 30)
          .slice(0, 4)) {
          const x = (await fetch('http://127.0.0.1:8002/route', {
            method: 'POST',
            body: JSON.stringify({
              locations: [
                { lat, lon: lng },
                { lat: h.lat, lon: h.lng },
              ],
              costing: 'auto',
            }),
          })
            .then(r => r.json())
            .catch(() => null)) as any;
          if (x?.trip) ds.push([x.trip.summary.length, x.trip.summary.time / 60]);
        }
        want = JSON.stringify(ds);
        ok = ds.some(x => like(Number(m![2]), x[0], 0.1, 0.02) && like(Number(m![3]), x[1], 1, 0.1));
      } else if ((m = /^Since 1980, (\d+) recorded storms/.exec(s))) {
        const x = new Set(
          rec
            .filter(
              x => x.kind === 'cyclone_position' && x.d > '1980-01-01' && km(lat, lng, x.lat, x.lng) <= 150,
            )
            .map(x => x.p.sid),
        ).size;
        want = String(x);
        ok = like(Number(m[1]), x, 2, 0.05);
      } else if (/^No recorded storm centre/.test(s)) {
        ok = !rec.some(
          x => x.kind === 'cyclone_position' && x.d > '1980-01-01' && km(lat, lng, x.lat, x.lng) <= 145,
        );
      } else if ((m = /^Storm (\w+), (\S+) to (\S+): its recorded centre came within (\d+) km/.exec(s))) {
        const p = rec.filter(
            x =>
              x.kind === 'cyclone_position' &&
              String(x.p.name).toLowerCase() === m![1].toLowerCase() &&
              x.d >= m![2] &&
              x.d <= m![3],
          ),
          d = Math.min(...p.map(x => km(lat, lng, x.lat, x.lng)));
        want = d.toFixed(0);
        ok = like(Number(m[4]), d, 2, 0.01);
      } else if (/^Tsunami of 26/.test(s)) {
        const a = rec.filter(
          x =>
            x.kind === 'tsunami_observation' &&
            x.d === '2004-12-26' &&
            x.p.heightM != null &&
            km(lat, lng, x.lat, x.lng) <= 30,
        );
        want = `${a.length}, ${Math.max(...a.map(x => x.p.heightM))}`;
        ok =
          like(n[2], a.length, 1, 0.08) &&
          like(n.at(-1)!, Math.max(...a.map(x => Number(x.p.heightM))), 0.06, 0);
      } else if (/^The earthquake lists held here show/.test(s)) {
        const a = rec.filter(
            x => x.kind === 'earthquake' && x.p.magnitude != null && km(lat, lng, x.lat, x.lng) <= 300,
          ),
          top = Math.max(...a.map(x => Number(x.p.magnitude)));
        want = `${a.length}, ${top}`;
        ok = a.length ? like(n[0], a.length, 2, 0.05) && s.includes(`magnitude ${top}`) : /show none/.test(s);
      } else if (/^Satellites recorded/.test(s)) {
        const x = rec.filter(
          x => x.kind === 'fire_detection' && x.d >= '2019-01-01' && km(lat, lng, x.lat, x.lng) <= 25,
        ).length;
        want = String(x);
        ok = like(n[0], x, 2, 0.02);
      } else if ((m = /^Past event: (.+?), (\S+) to (\S+)\. /.exec(s))) {
        const e = events.find(x => x.name === m![1]);
        want = `${e?.a} ${e?.b}`;
        ok = e?.a === m[2] && e?.b === m[3] && s.includes(e.facts[0].statement);
      } else if ((m = /^(Cyclone \w+[^:]*|Chennai floods|Indian Ocean tsunami): /.exec(s)))
        ok = events.some(x => x.name === m![1] && x.facts.some((f: any) => s.includes(f.statement)));
      else if (/^Relief centres on/.test(s)) {
        const a = around(
            halls.filter(x => x.kind === 'shelter'),
            10,
          ),
          told = a.filter(x => x.free != null);
        want = `${a.length}, ${told.length}`;
        ok =
          n[1] === a.length &&
          (told.length || !a.length
            ? n[2] === told.length && n[3] === told.reduce((x, y) => x + y.free, 0)
            : /None of them/.test(s));
      } else if (/schools and halls are on the map/.test(s)) {
        const x = around([...of('community'), ...of('school')], 3).length;
        want = String(x);
        ok = like(n[0], x, 2, 0.08);
      } else if (/^Largest free stock/.test(s)) {
        want = stock.map(x => `${x.label} ${x.quantity}`).join('; ');
        ok = stock.every(x => s.includes(x.label));
      } else if (/open citizen reports in your areas/.test(s)) {
        const a = [
          reports.length,
          reports.filter(x => ['flood', 'waterlogging'].includes(x.h)).length,
          reports.filter(x => x.lat == null).length,
          reports.filter(x => x.dup).length,
        ];
        want = String(a);
        ok = String(a) === String(n);
      } else if (/groups of reports lie within/.test(s)) {
        const p = reports.filter(x => x.lat != null).map(x => ({ ...x, g: -1 })),
          link = (a: any, b: any) => Math.hypot(a.lat - b.lat, a.lng - b.lng) <= 0.0045;
        let g = 0;
        for (const a of p) {
          if (a.g >= 0) continue;
          const todo = [a];
          let size = 0;
          a.g = g;
          while (todo.length) {
            const x = todo.pop()!;
            size++;
            for (const y of p)
              if (y.g < 0 && link(x, y)) {
                y.g = g;
                todo.push(y);
              }
          }
          if (size > 1) g++;
          else a.g = 1e9;
        }
        want = String(g);
        ok = n[0] === g;
      }
      if (ok === null) {
        unread.add(`${agent}: ${s.replace(/[\d.]+/g, '#').slice(0, 90)}`);
        continue;
      }
      const t = (tally[agent] ??= [0, 0]);
      t[1]++;
      if (ok) t[0]++;
      else wrong.push(`${r.id} ${agent}: "${s.slice(0, 170)}" but worked out ${want}`);
    }
console.log(
  Object.entries(tally)
    .map(([k, [a, b]]) => `${k}: ${a} of ${b} agree`)
    .join('\n'),
);
for (const x of [...new Set(wrong)].slice(0, 40)) console.log('DIFFERS', x);
console.log('not worked out again:', [...unread].slice(0, 25).join('\n  '));
if (out)
  fs.writeFileSync(
    out,
    JSON.stringify({ ranAt: new Date().toISOString(), tally, wrong, unread: [...unread] }, null, 1),
  );
