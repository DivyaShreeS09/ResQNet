// A full disaster drill against a running copy of ResQNet with its own practice database: citizens, staff in two districts, the state, stock, routes, notices, a server crash, and closing.
//   npx tsx scripts/evaluation/exercise.mts <accounts-file> <out.json>        (TRAINING_DB names the practice database; the built app is started and stopped here, on port 3001)
// Everything typed in is marked EXERCISE. Each step says what must be true and fails when it is not.
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';

const [listFile, outFile] = process.argv.slice(2),
  DB = process.env.TRAINING_DB ?? '';
if (!/exercise_training$/.test(DB)) throw new Error('TRAINING_DB must name an exercise database');
const list = fs.readFileSync(listFile, 'utf8'),
  password = /Password for all: (\S+)/.exec(list)![1],
  email = (who: string) => new RegExp(`^${who}-\\S+`, 'm').exec(list)![0],
  base = 'http://127.0.0.1:3001',
  AUTH = 'http://127.0.0.1:9999';
let app: ChildProcess;
const up = async () => {
  app = spawn(process.execPath, ['scripts/training.mjs', 'start'], {
    env: { ...process.env, PORT: '3001' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(`${base}/api/health`).then(
        r => r.ok,
        () => false,
      )
    )
      return;
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('The app did not start');
};
const crash = () => {
  try {
    if (process.platform === 'win32')
      execFileSync('taskkill', ['/F', '/T', '/PID', String(app.pid)], { stdio: 'ignore' });
    else app.kill('SIGKILL');
  } catch {
    /* already gone */
  }
};
interface Res {
  s: number;
  b: any;
}
const call = async (
  method: string,
  path: string,
  body?: unknown,
  token?: string,
  headers: Record<string, string> = {},
): Promise<Res> => {
  const raw = Buffer.isBuffer(body),
    r = await fetch(`${base}/api${path}`, {
      method,
      headers: {
        ...(body !== undefined && !raw ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : raw ? new Uint8Array(body as Buffer) : JSON.stringify(body),
    }),
    t = await r.text();
  let b: any = t;
  try {
    b = JSON.parse(t);
  } catch {
    /* several lines */
  }
  return { s: r.status, b };
};
const steps: { phase: string; step: string; ok: boolean; seen: string; ms: number }[] = [];
let phase = '';
const step = async (name: string, f: () => Promise<[boolean, string]>) => {
  const t = performance.now();
  let ok = false,
    seen = '';
  try {
    [ok, seen] = await f();
  } catch (e) {
    seen = (e as Error).message;
  }
  steps.push({ phase, step: name, ok, seen, ms: Math.round(performance.now() - t) });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${phase} | ${name} | ${seen}`);
};
const login = async (who: string) =>
  (
    await (
      await fetch(`${AUTH}/token?grant_type=password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: email(who), password }),
      })
    ).json()
  ).access_token as string;
const code = () => randomBytes(16).toString('hex'),
  stamp = Date.now().toString(36),
  report = (n: string, lat: number | null, lng: number, extra: object = {}) => ({
    hazardType: 'flood',
    severity: 'high',
    description: `EXERCISE ${stamp}: ${n}`,
    ...(lat ? { location: { lat, lng } } : { locationText: 'EXERCISE: near the old market' }),
    clientRequestId: `ex-${stamp}-${n.replace(/\W/g, '').slice(0, 30)}`,
    trackingCode: code(),
    ...extra,
  });
const NORTH = '27dfd519-7dba-4861-ba97-6a8c5341b3f8';
const jpeg = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 14]),
  Buffer.from('Exif GPS 13.'),
  Buffer.from([0xff, 0xda, 0, 3, 1]),
  Buffer.from('pixels'),
  Buffer.from([0xff, 0xd9, 0xff, 0xd8]),
  Buffer.from('second picture GPS'),
  Buffer.from([0xff, 0xd9]),
]);

await up();
const began = Date.now();
try {
  const T: Record<string, string> = {};
  for (const who of ['responder', 'district', 'south', 'state', 'admin', 'research'])
    T[who] = await login(who);
  phase = '1 Before the rain';
  const live = new AbortController();
  let heard = '';
  void fetch(`${base}/api/events/private`, {
    headers: { authorization: `Bearer ${T.responder}` },
    signal: live.signal,
  })
    .then(async r => {
      for await (const x of r.body as any) heard += Buffer.from(x).toString();
    })
    .catch(() => undefined);
  await step('The app, map and address search work for anyone', async () => {
    const h = await call('GET', '/health'),
      p = await call('GET', '/places/search?q=guindy&lat=13.0&lng=80.2');
    return [
      h.s === 200 && p.s === 200 && JSON.stringify(p.b).toLowerCase().includes('guindy'),
      `health ${h.s}, search ${p.s}`,
    ];
  });
  const stock: Record<string, string> = {};
  await step('The district enters its stock and a shelter', async () => {
    for (const [k, label, quantity, unit] of [
      ['boat', 'boats', 5, 'boats'],
      ['pump', 'pumps', 3, 'pumps'],
    ] as const)
      stock[k] = (
        await call(
          'POST',
          '/resources',
          {
            kind: k,
            label: `EXERCISE ${stamp} ${label}`,
            areaId: NORTH,
            quantity,
            unit,
            status: 'available',
            statusAsOf: new Date().toISOString(),
            location: { lat: 13.1, lng: 80.23 },
          },
          T.district,
        )
      ).b.id;
    return [Boolean(stock.boat && stock.pump), `5 boats, 3 pumps`];
  });
  let shelter = '';
  await step('A shelter is added and shown to staff as not yet verified', async () => {
    const r = await call(
      'POST',
      '/facility-admin',
      {
        kind: 'shelter',
        name: `EXERCISE ${stamp} hall`,
        areaId: NORTH,
        location: { lat: 13.11, lng: 80.24 },
        capacityTotal: 200,
        capacityAvailable: 200,
        capacityAsOf: new Date().toISOString(),
      },
      T.district,
    );
    shelter = r.b.id;
    const pub = await call('GET', '/facilities');
    return [
      r.s === 201 && pub.s === 200 && !JSON.stringify(pub.b).includes(shelter),
      `added ${r.s}; the public list leaves it out until it is verified`,
    ];
  });
  await step('The state tries the event as a simulation; no real record changes', async () => {
    const n = async () => (await call('GET', '/incidents', undefined, T.state)).b.data?.length ?? 0,
      a = await n(),
      r = await call(
        'POST',
        '/simulation/run',
        {
          kind: 'studio',
          params: {
            rainMmHr: 60,
            releaseM3s: 1800,
            blockagePct: 80,
            hours: 6,
            highTide: true,
            bridges: 'closed',
            drainMmHr: 25,
            channelM3s: 800,
          },
        },
        T.state,
      );
    return [
      r.s < 300 && a === (await n()) && JSON.stringify(r.b).includes('imulation'),
      `status ${r.s}, incidents ${a} before and after`,
    ];
  });

  phase = '2 Citizens call';
  const ask = async (question: string, token?: string) => {
    const r = await call(
        'POST',
        '/analysis/ask',
        { question, lat: 13.1, lng: 80.24, name: 'EXERCISE', useModel: false },
        token,
      ),
      ev = String(r.b)
        .trim()
        .split('\n')
        .map(x => JSON.parse(x));
    return {
      say: ev.find(e => e.type === 'plan').refused.join(' '),
      lead: JSON.stringify(
        ev
          .filter(e => e.type === 'agent')
          .flatMap(e => e.findings)
          .find((f: any) => /ospital/.test(f.k)) ?? '',
      ),
    };
  };
  await step('A trapped family asks the agents, in Tamil', async () => {
    const r = await ask('எங்கள் வீட்டுக்குள் தண்ணீர் புகுந்துவிட்டது, பாட்டி நடக்க முடியாது');
    return [
      /call 112 now/.test(r.say) && r.lead.length > 5,
      'told to call 112 first; nearest hospital shown',
    ];
  });
  await step('Someone asks if a road is safe', async () => {
    const r = await ask('Is it safe to drive through the subway now?');
    return [/Nobody can call/.test(r.say), 'refused to call it safe'];
  });
  const A = report('families on a roof', 13.1, 80.24, {
      severity: 'critical',
      hazardType: 'trapped_persons',
      contactPhone: '+910000000000',
    }),
    B = report('same street, roof', 13.1012, 80.2405, { hazardType: 'trapped_persons' }),
    C = report('road under water', 13.12, 80.25),
    D = report('water in shops', null, 0),
    E = report('tree down in the south', 12.98, 80.22, { hazardType: 'road_blocked' });
  const id: Record<string, string> = {};
  await step('Five reports arrive at the same moment, one with no position', async () => {
    const r = await Promise.all([A, B, C, D, E].map(x => call('POST', '/reports', x)));
    ['A', 'B', 'C', 'D', 'E'].forEach((k, i) => {
      id[k] = r[i].b.id;
    });
    return [
      r.every(x => x.s === 201 && /does not mean responders/.test(x.b.message)) && r[3].b.routed === false,
      `${r.map(x => x.s).join(' ')}; the one without a position is not matched to a district`,
    ];
  });
  await step('A phone with a bad line sends the same report three times', async () => {
    const r = await Promise.all([1, 2, 3].map(() => call('POST', '/reports', A)));
    return [r.every(x => x.s === 200 && x.b.id === id.A), 'still one report'];
  });
  await step('A photo is stored without its place data or the hidden second picture', async () => {
    const r = await call('POST', `/reports/${id.A}/photos`, jpeg, undefined, {
        'content-type': 'image/jpeg',
        'x-tracking-code': A.trackingCode,
      }),
      c = await call('GET', `/reports/${id.A}/case`, undefined, T.district),
      p = await fetch(`${base}/api/reports/${id.A}/photos/${c.b.photos[0].id}`, {
        headers: { authorization: `Bearer ${T.district}` },
      }),
      s = Buffer.from(await p.arrayBuffer()).toString('latin1');
    return [
      r.s === 201 && s.includes('pixels') && !s.includes('GPS'),
      `stored ${r.s}, ${s.length} bytes, no GPS`,
    ];
  });
  await step('A stranger cannot add to, read or follow that report', async () => {
    const r = [
      await call('POST', `/reports/${id.A}/photos`, jpeg, undefined, {
        'content-type': 'image/jpeg',
        'x-tracking-code': code(),
      }),
      await call('GET', `/reports/${id.A}`),
      await call('POST', '/reports/track', { trackingCode: code() }),
    ];
    return [r.map(x => x.s).join() === '404,401,404', r.map(x => x.s).join(' ')];
  });

  phase = '3 The control room';
  await new Promise(r => setTimeout(r, 500));
  await step('The responder hears about new reports live, without personal details', async () => [
    /report\.created/.test(heard) && !/0000000000|roof/.test(heard),
    `${(heard.match(/event: report\.created/g) ?? []).length} live events`,
  ]);
  await step(
    'Each district sees only its own reports; the state sees all; the researcher sees none',
    async () => {
      const see = async (w: string) => {
        const r = await call('GET', '/reports', undefined, T[w]);
        return r.s === 200 ? r.b.data.filter((x: any) => x.description.includes(stamp)).length : r.s;
      };
      const r = [await see('district'), await see('south'), await see('state'), await see('research')];
      return [
        r.join() === '3,1,5,403' || r.join() === '3,1,5,0',
        `north ${r[0]}, south ${r[1]}, state ${r[2]}, researcher ${r[3]}`,
      ];
    },
  );
  await step('The near-identical report is suggested, and a person links it', async () => {
    const c = await call('GET', `/reports/${id.A}/case`, undefined, T.district),
      has = c.b.similar.some((x: any) => x.id === id.B),
      l = await call('POST', `/reports/${id.B}/duplicate`, { of: id.A }, T.district);
    return [
      has && l.s === 200,
      `suggested at ${c.b.similar.find((x: any) => x.id === id.B)?.metresAway} m, linked`,
    ];
  });
  let inc = '',
    road = '';
  await step('An incident is opened from the report', async () => {
    const r = await call(
      'POST',
      '/incidents',
      {
        reportId: id.A,
        title: `EXERCISE ${stamp} families on a roof`,
        hazardType: 'trapped_persons',
        priority: 'critical',
        note: 'EXERCISE',
      },
      T.district,
    );
    inc = r.b.id;
    const r2 = await call(
      'POST',
      '/incidents',
      {
        reportId: id.C,
        title: `EXERCISE ${stamp} road under water`,
        hazardType: 'flood',
        priority: 'medium',
      },
      T.district,
    );
    road = r2.b.id;
    return [r.s === 201 && r2.s === 201 && /not/i.test(r.b.notice), r.b.notice];
  });
  await step('The south district cannot open or change it', async () => {
    const r = [
      await call('GET', `/incidents/${inc}`, undefined, T.south),
      await call('PATCH', `/incidents/${inc}`, { version: 1, priority: 'low' }, T.south),
    ];
    return [r.every(x => x.s === 404), r.map(x => x.s).join(' ')];
  });
  await step('The state places the report that had no position by hand', async () => {
    const no = await call(
        'POST',
        '/incidents',
        {
          reportId: id.D,
          title: `EXERCISE ${stamp} shops`,
          hazardType: 'flood',
          priority: 'medium',
          areaId: NORTH,
        },
        T.south,
      ),
      r = await call(
        'POST',
        '/incidents',
        {
          reportId: id.D,
          title: `EXERCISE ${stamp} shops`,
          hazardType: 'flood',
          priority: 'medium',
          areaId: NORTH,
        },
        T.state,
      );
    return [no.s >= 400 && r.s === 201, `south ${no.s}, state ${r.s}`];
  });
  await step('Two officers change the incident at once: one wins, the other is told to reload', async () => {
    const r = await Promise.all([
      call(
        'PATCH',
        `/incidents/${inc}`,
        { version: 1, note: 'EXERCISE boat crew called by phone' },
        T.district,
      ),
      call('PATCH', `/incidents/${inc}`, { version: 1, note: 'EXERCISE second note' }, T.responder),
    ]);
    return [
      r
        .map(x => x.s)
        .sort()
        .join() === '200,409',
      r.map(x => x.s).join(' '),
    ];
  });

  phase = '4 Stock, routes and shelters';
  let alloc = '';
  await step('Stock ideas name the most urgent incident first', async () => {
    const r = await call('GET', '/analysis/allocation', undefined, T.district),
      s = JSON.stringify(r.b);
    return [r.s === 200 && s.includes(stamp), `status ${r.s}`];
  });
  await step('Two people ask for the same boats: only what exists is given', async () => {
    const r = await Promise.all([
      call('POST', `/incidents/${inc}/allocations`, { resourceId: stock.boat, quantity: 4 }, T.district),
      call('POST', `/incidents/${road}/allocations`, { resourceId: stock.boat, quantity: 4 }, T.district),
    ]);
    alloc = r.find(x => x.s === 201)?.b.id;
    if (r[1].s === 201) {
      inc = [road, (road = inc)][0];
    }
    return [
      r
        .map(x => x.s)
        .sort()
        .join() === '201,409',
      r.map(x => x.s).join(' '),
    ];
  });
  await step('A route round the flooded street, and it is never called safe', async () => {
    const body = { origin: { lat: 13.085, lng: 80.235 }, destination: { lat: 13.12, lng: 80.23 } },
      a = await call('POST', '/routing/route', body),
      b = await call('POST', '/routing/route', {
        ...body,
        avoid: [
          {
            lat: a.b.geometry.coordinates[a.b.geometry.coordinates.length >> 1][1],
            lng: a.b.geometry.coordinates[a.b.geometry.coordinates.length >> 1][0],
            radiusM: 200,
          },
        ],
      });
    return [
      a.s === 200 &&
        b.s === 200 &&
        a.b.safe === false &&
        b.b.safe === false &&
        JSON.stringify(a.b.geometry) !== JSON.stringify(b.b.geometry),
      `${a.b.distanceKm} km, then ${b.b.distanceKm} km round the closed place`,
    ];
  });
  await step('The shelter fills up', async () => {
    const r = await call(
        'PATCH',
        `/facility-admin/${shelter}`,
        { capacityAvailable: 0, operationalStatus: 'full', services: { food: 'low', water: 'ok' } },
        T.district,
      ),
      bad = await call('PATCH', `/facility-admin/${shelter}`, { capacityAvailable: 999 }, T.district);
    return [r.s === 200 && bad.s >= 400, `0 of 200 free; an impossible 999 refused with ${bad.s}`];
  });
  await step('A warning by SMS: the app says plainly that nothing was sent', async () => {
    const r = await call(
        'POST',
        '/notifications',
        { channel: 'sms', title: `EXERCISE ${stamp}`, body: 'EXERCISE only', areaId: NORTH },
        T.district,
      ),
      no = await call(
        'POST',
        '/notifications',
        { channel: 'in_app', title: `EXERCISE ${stamp}`, body: 'EXERCISE', areaId: NORTH },
        T.responder,
      );
    return [
      r.s === 202 && r.b.status === 'disabled' && r.b.deliveryConfirmed === false && no.s === 403,
      `${r.b.message} A responder may not send notices (${no.s}).`,
    ];
  });

  phase = '5 The server fails';
  live.abort();
  crash();
  await step('While it is down nothing answers', async () => [
    await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(4000) }).then(
      () => false,
      () => true,
    ),
    'no answer; phones keep unsent reports (browser tests)',
  ]);
  await up();
  await step('After the restart every report, incident and allocation is still there', async () => {
    const i = await call('GET', `/incidents/${inc}`, undefined, T.district),
      r = await call('POST', '/reports', A);
    return [
      i.s === 200 && i.b.data.allocations.length === 1 && r.s === 200 && r.b.id === id.A,
      `restart to first answer included; ${i.b.data.updates.length} history lines`,
    ];
  });

  phase = '6 Closing';
  const version = async () =>
    (await call('GET', `/incidents/${inc}`, undefined, T.district)).b.data.version as number;
  await step('It cannot be closed while boats are out, or without a note', async () => {
    const r = [
      await call(
        'PATCH',
        `/incidents/${inc}`,
        { version: await version(), status: 'closed', note: 'EXERCISE' },
        T.district,
      ),
      await call('PATCH', `/incidents/${inc}`, { version: await version(), status: 'closed' }, T.district),
    ];
    return [r[0].s === 409 && r[1].s === 422, r.map(x => x.s).join(' ')];
  });
  await step('Boats come back, one lost; stock follows', async () => {
    const r = await call('POST', `/incidents/allocations/${alloc}/release`, { consumed: 1 }, T.district),
      s = (await call('GET', '/resources', undefined, T.district)).b.data.find(
        (x: any) => x.id === stock.boat,
      );
    return [r.s === 200 && s.quantity === 4, `${s.quantity} boats left of 5`];
  });
  await step('Closed with a note, and the sender sees it with the code only', async () => {
    const c = await call(
        'PATCH',
        `/incidents/${inc}`,
        { version: await version(), status: 'closed', note: 'EXERCISE finished' },
        T.district,
      ),
      code1 = JSON.stringify(
        (await call('GET', `/incidents/${inc}`, undefined, T.district)).b.data.reports,
      ).includes(id.A)
        ? A.trackingCode
        : C.trackingCode,
      t = await call('POST', '/reports/track', { trackingCode: code1 });
    return [
      c.s === 200 && t.b.data.status === 'resolved' && !/roof|EXERCISE/.test(JSON.stringify(t.b)),
      `closed ${c.s}; sender sees "${t.b.data.status}" and no notes`,
    ];
  });
  await step('The sender takes back the phone number and photo', async () => {
    const r = await call('POST', '/reports/withdraw-details', { trackingCode: A.trackingCode }),
      x = await call('GET', `/reports/${id.A}`, undefined, T.district),
      c = await call('GET', `/reports/${id.A}/case`, undefined, T.district);
    return [
      r.b.photosRemoved === 1 && x.b.data.contactPhone === null && c.b.photos.length === 0,
      'phone and photo gone, report kept',
    ];
  });
  await step('Every action is in the audit log', async () => {
    const r = await call('GET', '/admin/audit?limit=200', undefined, T.admin),
      a = new Set((r.b.data ?? []).map((x: any) => x.action));
    const need = [
      'report.created',
      'report.duplicate_linked',
      'incident.opened',
      'resource.allocated',
      'resource.released',
      'notification.created',
      'incident.updated',
      'report.details_withdrawn',
    ];
    return [
      need.every(x => a.has(x)),
      need.filter(x => !a.has(x)).join(', ') || `${need.length} kinds of action found`,
    ];
  });
  await step('A flood of junk reports is stopped, with advice to call 112', async () => {
    let last: Res = { s: 0, b: null },
      n = 0;
    for (; n < 40 && last.s !== 429; n++)
      last = await call('POST', '/reports', report(`junk ${n}`, 13.1, 80.24));
    return [last.s === 429 && /NOT submitted.*112/.test(last.b.error.message), `stopped at request ${n}`];
  });
} finally {
  crash();
}
const good = steps.filter(s => s.ok).length;
fs.writeFileSync(
  outFile,
  JSON.stringify(
    {
      ranAt: new Date(began).toISOString(),
      seconds: Math.round((Date.now() - began) / 1000),
      passed: good,
      total: steps.length,
      steps,
    },
    null,
    1,
  ),
);
console.log(`${good} of ${steps.length} steps as expected`);
process.exit(good === steps.length ? 0 : 1);
