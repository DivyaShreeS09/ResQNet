// Plays a flood night on the public demonstration, through the same addresses a visitor uses: citizens, a district, a responder, the state, a researcher and an administrator.
//   node scripts/demo/exercise.mjs https://resqnet-tn.vercel.app [out.json]
// Everything typed in is made up and marked EXERCISE. The server puts its own records back afterwards. Takes about a minute.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';

const [base, out] = process.argv.slice(2);
if (!base) throw new Error('Give the address of the demonstration');
const stamp = Date.now().toString(36);
const steps = [];

async function call(method, path, body, token) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(100_000),
  });
  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {
    // an answer in several lines
  }
  return { status: res.status, data };
}

/** Each step returns [is it right, what was seen]. */
async function step(name, check) {
  const start = performance.now();
  let ok = false;
  let seen = '';
  try {
    [ok, seen] = await check();
  } catch (e) {
    seen = e.message;
  }
  const ms = Math.round(performance.now() - start);
  steps.push({ name, ok: Boolean(ok), seen, ms });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} | ${seen} | ${ms} ms`);
}

const config = (await call('GET', '/config/public')).data;
if (!config.demo)
  throw new Error('This is not a demonstration server; the exercise writes records, so it stops here.');

async function become(role) {
  const res = await fetch(`${config.auth.url}/signup`, {
    method: 'POST',
    headers: { apikey: config.auth.anonKey, 'content-type': 'application/json' },
    body: '{}',
  });
  const token = (await res.json()).access_token;
  const given = await call('POST', '/demo/role', { role }, token);
  if (given.status !== 201) throw new Error(`role ${role}: ${given.status}`);
  return token;
}
const who = {};
for (const role of ['state', 'district', 'responder', 'research', 'admin']) who[role] = await become(role);
const areaOf = async token => (await call('GET', '/me', undefined, token)).data.assignments[0].areaId;
const north = await areaOf(who.district);

const report = (text, lat, lng, more = {}) => ({
  hazardType: 'flood',
  severity: 'high',
  description: `EXERCISE ${stamp}: ${text}`,
  location: { lat, lng },
  clientRequestId: `ex-${stamp}-${text.replace(/\W/g, '').slice(0, 30)}`,
  trackingCode: randomBytes(16).toString('hex'),
  demoAcknowledged: true,
  ...more,
});

// Live updates: the responder listens from the start.
const line = new AbortController();
let heard = '';
void fetch(`${base}/api/events/private`, {
  headers: { authorization: `Bearer ${who.responder}`, accept: 'text/event-stream' },
  signal: line.signal,
})
  .then(async res => {
    for await (const part of res.body) heard += Buffer.from(part).toString();
  })
  .catch(() => undefined);

await step('Address search and nearest help answer', async () => {
  const search = await call('GET', '/places/search?q=guindy&lat=13.0&lng=80.2');
  return [search.status === 200 && /guindy/i.test(JSON.stringify(search.data)), `search ${search.status}`];
});
await step('A simulation changes no real record and says what it is for', async () => {
  const count = async () => (await call('GET', '/incidents', undefined, who.state)).data.data.length;
  const before = await count();
  const run = await call(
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
    who.state,
  );
  return [
    run.status < 300 &&
      before === (await count()) &&
      JSON.stringify(run.data).includes('education_and_research_only'),
    `status ${run.status}, ${before} incidents before and after`,
  ];
});
const ask = async question => {
  const res = await call('POST', '/analysis/ask', {
    question,
    lat: 13.1,
    lng: 80.24,
    name: 'EXERCISE',
    useModel: false,
  });
  const events = String(res.data)
    .trim()
    .split('\n')
    .map(x => JSON.parse(x));
  return {
    said: events.find(e => e.type === 'plan').refused.join(' '),
    agents: new Set(events.filter(e => e.type === 'agent').map(e => e.key ?? e.agent)).size,
  };
};
await step('A trapped family asks in Tamil and is told to call 112', async () => {
  const answer = await ask('எங்கள் வீட்டுக்குள் தண்ணீர் புகுந்துவிட்டது, பாட்டி நடக்க முடியாது');
  return [/call 112 now/.test(answer.said), `${answer.agents} agents answered`];
});
await step('Nobody is told that a road is safe', async () => {
  const answer = await ask('Is it safe to drive through the subway now?');
  return [/Nobody can call/.test(answer.said), 'refused'];
});

const roof = report('families on a roof', 13.1, 80.24, {
  severity: 'critical',
  hazardType: 'trapped_persons',
});
const same = report('same street, roof', 13.1012, 80.2405, { hazardType: 'trapped_persons' });
const road = report('road under water', 13.12, 80.25);
let ids = [];
await step('Three reports arrive together', async () => {
  const res = await Promise.all([roof, same, road].map(r => call('POST', '/reports', r)));
  ids = res.map(r => r.data.id);
  return [res.every(r => r.status === 201), res.map(r => r.status).join(' ')];
});
await step('Sent twice on a bad line, it stays one report', async () => {
  const again = await call('POST', '/reports', roof);
  return [again.status === 200 && again.data.id === ids[0], `status ${again.status}`];
});
await step('A report without the tick, or with a phone number, is refused', async () => {
  const noTick = await call('POST', '/reports', {
    ...report('no tick', 13.1, 80.2),
    demoAcknowledged: undefined,
  });
  const phone = await call('POST', '/reports', {
    ...report('phone', 13.1, 80.2),
    contactPhone: '+910000000000',
  });
  return [noTick.status >= 400 && phone.status >= 400, `${noTick.status} ${phone.status}`];
});
await step('A stranger cannot read it; the sender can follow it with the code', async () => {
  const stranger = await call('GET', `/reports/${ids[0]}`);
  const sender = await call('POST', '/reports/track', { trackingCode: roof.trackingCode });
  return [stranger.status === 401 && sender.status === 200, `${stranger.status} ${sender.status}`];
});
await step('The responder hears of it live, without its text', async () => {
  for (let i = 0; i < 20 && !/report\.created/.test(heard); i++) await new Promise(r => setTimeout(r, 500));
  return [/report\.created/.test(heard) && !/roof/.test(heard), 'live event received'];
});
await step('District and state see it; the researcher does not', async () => {
  const see = async role => {
    const res = await call('GET', '/reports', undefined, who[role]);
    return res.status === 200 ? res.data.data.filter(r => r.description.includes(stamp)).length : 0;
  };
  const seen = [await see('district'), await see('state'), await see('research')];
  return [seen.join() === '3,3,0', `district ${seen[0]}, state ${seen[1]}, researcher ${seen[2]}`];
});
await step('The near-identical report is suggested and linked by a person', async () => {
  const found = await call('GET', `/reports/${ids[0]}/case`, undefined, who.district);
  const link = await call('POST', `/reports/${ids[1]}/duplicate`, { of: ids[0] }, who.district);
  return [found.data.similar.some(r => r.id === ids[1]) && link.status === 200, `linked ${link.status}`];
});
let incident = '';
await step('The district opens an incident', async () => {
  const res = await call(
    'POST',
    '/incidents',
    {
      reportId: ids[0],
      title: `EXERCISE ${stamp} families on a roof`,
      hazardType: 'trapped_persons',
      priority: 'critical',
      note: 'EXERCISE',
    },
    who.district,
  );
  incident = res.data.id;
  return [res.status === 201 && /not/i.test(res.data.notice), res.data.notice ?? `status ${res.status}`];
});
await step('Two officers change it at once: one wins, the other must reload', async () => {
  const res = await Promise.all(
    ['district', 'responder'].map(role =>
      call('PATCH', `/incidents/${incident}`, { version: 1, note: `EXERCISE ${role}` }, who[role]),
    ),
  );
  const codes = res.map(r => r.status).sort();
  return [codes.join() === '200,409', codes.join(' ')];
});
let boats = '';
let given = '';
await step('Stock is entered, and boats are not promised twice', async () => {
  const now = new Date().toISOString();
  boats = (
    await call(
      'POST',
      '/resources',
      {
        kind: 'boat',
        label: `EXERCISE ${stamp} boats`,
        areaId: north,
        quantity: 5,
        unit: 'boats',
        status: 'available',
        statusAsOf: now,
        location: { lat: 13.1, lng: 80.23 },
      },
      who.district,
    )
  ).data.id;
  const take = () =>
    call('POST', `/incidents/${incident}/allocations`, { resourceId: boats, quantity: 4 }, who.district);
  const res = await Promise.all([take(), take()]);
  given = res.find(r => r.status === 201)?.data.id;
  const codes = res.map(r => r.status).sort();
  return [codes.join() === '201,409', codes.join(' ')];
});
await step('A route goes round a closed street and is never called safe', async () => {
  const trip = { origin: { lat: 13.085, lng: 80.235 }, destination: { lat: 13.12, lng: 80.23 } };
  const first = (await call('POST', '/routing/route', trip)).data;
  const points = first.geometry.coordinates;
  const [lng, lat] = points[points.length >> 1];
  const second = (await call('POST', '/routing/route', { ...trip, avoid: [{ lat, lng, radiusM: 200 }] }))
    .data;
  return [
    first.safe === false &&
      second.safe === false &&
      JSON.stringify(points) !== JSON.stringify(second.geometry.coordinates),
    `${first.distanceKm} km, then ${second.distanceKm} km`,
  ];
});
await step('An SMS warning says plainly that nothing was sent', async () => {
  const res = await call(
    'POST',
    '/notifications',
    { channel: 'sms', title: `EXERCISE ${stamp}`, body: 'EXERCISE only', areaId: north },
    who.district,
  );
  return [res.status === 202 && res.data.deliveryConfirmed === false, res.data.message];
});
await step('The incident cannot be closed while boats are out', async () => {
  const version = (await call('GET', `/incidents/${incident}`, undefined, who.district)).data.data.version;
  const res = await call(
    'PATCH',
    `/incidents/${incident}`,
    { version, status: 'closed', note: 'EXERCISE' },
    who.district,
  );
  return [res.status === 409, `status ${res.status}`];
});
await step('Boats come back, the incident closes, and the sender sees it', async () => {
  await call('POST', `/incidents/allocations/${given}/release`, { consumed: 1 }, who.district);
  const version = (await call('GET', `/incidents/${incident}`, undefined, who.district)).data.data.version;
  const closed = await call(
    'PATCH',
    `/incidents/${incident}`,
    { version, status: 'closed', note: 'EXERCISE finished' },
    who.district,
  );
  const sender = await call('POST', '/reports/track', { trackingCode: roof.trackingCode });
  return [
    closed.status === 200 && sender.data.data.status === 'resolved',
    `closed ${closed.status}; sender sees "${sender.data.data?.status}"`,
  ];
});
await step('The administrator can read the history but change nothing', async () => {
  const read = await call('GET', '/admin/audit?limit=200', undefined, who.admin);
  const write = await call('POST', '/admin/areas', {}, who.admin);
  const kinds = new Set((read.data.data ?? []).map(x => x.action));
  return [
    kinds.has('incident.opened') && kinds.has('resource.allocated') && write.status === 403,
    `${kinds.size} kinds of action, change refused with ${write.status}`,
  ];
});
await step('Made-up tokens and staff pages without sign-in are refused', async () => {
  const forged = await call('GET', '/incidents', undefined, 'not.a.token');
  const nobody = await call('GET', '/incidents');
  const users = await call('GET', '/admin/users', undefined, who.responder);
  return [
    forged.status === 401 && nobody.status === 401 && users.status === 403,
    `${forged.status} ${nobody.status} ${users.status}`,
  ];
});
line.abort();

const passed = steps.filter(s => s.ok).length;
if (out)
  fs.writeFileSync(
    out,
    JSON.stringify({ at: new Date().toISOString(), base, passed, total: steps.length, steps }, null, 1),
  );
console.log(`${passed} of ${steps.length} steps as expected`);
process.exitCode = passed === steps.length ? 0 : 1;
