// Made-up areas, people, incidents, stock and reports for the training copy and the public demonstration. Everything is marked EXERCISE.
import { randomBytes, randomUUID } from 'node:crypto';

/** c: open database connection with owner rights. auth: { url, key } of the sign-in service and its service key; null makes no accounts, only one label that cannot sign in. Returns the random password and the account list. */
export async function addPracticeData(c, auth, tag) {
  const one = async (q, p) => (await c.query(q, p)).rows[0]?.id;
  const area = (level, name, parent, box) =>
    one(
      `INSERT INTO admin_areas (level, name, parent_id, geom, verification) VALUES ($1,$2,$3, CASE WHEN $4::float8[] IS NOT NULL THEN ST_Multi(ST_MakeEnvelope(($4)[1],($4)[2],($4)[3],($4)[4],4326)) END, $5) RETURNING id`,
      [level, name, parent, box, box ? 'verified' : 'unverified'],
    );
  const state = await area('state', `${tag} State (made up)`, null, null),
    north = await area('district', `${tag} North (made up)`, state, [80.1, 13.05, 80.35, 13.3]),
    south = await area('district', `${tag} South (made up)`, state, [80.1, 12.8, 80.35, 13.05]);
  const password = !auth ? null : `Drill-${randomBytes(9).toString('base64url')}`,
    stamp = Date.now().toString(36),
    id = {},
    lines = [];
  if (!auth) {
    const nobody = randomUUID();
    await c.query(
      `INSERT INTO profiles (id, email, display_name, status, deactivated_at) VALUES ($1, NULL, 'Practice desk (nobody)', 'deactivated', now())`,
      [nobody],
    );
    id.state = nobody;
  } // incidents need an author
  else
    for (const [key, name, role, where, what] of [
      ['citizen', 'Trainee Citizen', null, null, 'reports and tracking'],
      ['responder', 'Trainee Responder', 'emergency_responder', north, 'incidents in the north'],
      [
        'district',
        'Trainee District Officer',
        'district_authority',
        north,
        'incidents, stock, drills, assistant in the north',
      ],
      [
        'south',
        'Trainee South Officer',
        'district_authority',
        south,
        'the same in the south; cannot see the north',
      ],
      [
        'state',
        'Trainee State Officer',
        'state_authority',
        state,
        'everything operational, and places unmatched reports',
      ],
      ['admin', 'Trainee Administrator', 'system_admin', null, 'people, areas, data quality, audit'],
      [
        'admin2',
        'Trainee Second Administrator',
        'system_admin',
        null,
        'verifies roles the first one creates',
      ],
      [
        'research',
        'Trainee Researcher',
        'research_analyst',
        state,
        'past and unreviewed records, drills, assistant; no reports or incidents',
      ],
    ]) {
      const email = `${key}-${stamp}@training.invalid`;
      const r = await fetch(`${auth.url}/admin/users`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${auth.key}`,
          apikey: auth.key,
        },
        body: JSON.stringify({ email, password, email_confirm: true }),
      });
      if (!r.ok) throw new Error(`The sign-in service answered ${r.status}`);
      id[key] = (await r.json()).id;
      await c.query('INSERT INTO profiles (id, email, display_name) VALUES ($1,$2,$3)', [
        id[key],
        email,
        name,
      ]);
      id[`${key}Role`] = role && [role, where];
      lines.push(`${email.padEnd(38)} ${name}: ${what}`);
    }
  for (const k of Object.keys(id).filter(x => id[`${x}Role`]))
    await c.query(
      `INSERT INTO user_role_assignments (user_id, role_key, area_id, status, created_by, verified_by, verified_at, verification_note) VALUES ($1,$2,$3,'active',$4,$4,now(),'Practice account, no real person')`,
      [id[k], ...id[`${k}Role`], k === 'admin' ? id.admin2 : id.admin],
    );
  const inc = async (areaId, title, type, pri, lat, lng, who) => {
    const i = await one(
      `INSERT INTO incidents (area_id, title, hazard_type, priority, location, assigned_to, created_by) VALUES ($1,$2,$3,$4,ST_SetSRID(ST_MakePoint($6,$5),4326),$7,$8) RETURNING id`,
      [areaId, `EXERCISE: ${title}`, type, pri, lat, lng, who, id.state],
    );
    await c.query(
      `INSERT INTO incident_updates (incident_id, actor_id, change, note) VALUES ($1,$2,$3,'Made-up record for practice')`,
      [i, id.state, JSON.stringify({ opened: true, priority: pri })],
    );
  };
  await inc(north, 'water over the underpass', 'waterlogging', 'high', 13.09, 80.25, id.responder);
  await inc(north, 'families on a roof', 'trapped_persons', 'critical', 13.12, 80.21, null);
  await inc(south, 'tree across the main road', 'road_blocked', 'medium', 12.98, 80.22, id.south);
  for (const [a, kind, label, n, unit, supply, crew, gear, status] of [
    [north, 'boat', 'inflatable boats', 6, 'boats', 85, 16, 'life jackets, ropes, radio', 'available'],
    [north, 'pump', 'diesel pumps', 4, 'pumps', 35, 6, 'hoses, fuel cans', 'deployed'],
    [north, 'food', 'food packets', 2000, 'packets', null, null, null, null],
    [north, 'ambulance', 'ambulances', 3, 'vehicles', 92, 9, 'stretcher, oxygen', 'available'],
    [south, 'boat', 'inflatable boats', 3, 'boats', 70, 8, 'life jackets', 'available'],
  ])
    await c.query(
      'INSERT INTO resources (area_id, kind, label, quantity, unit, supply_pct, supply_as_of, crew, equipment, status, status_as_of, location) VALUES ($1,$2,$3,$4,$5,$6::int, CASE WHEN $6::int IS NOT NULL THEN now() END,$7,$8,$9::text, CASE WHEN $9::text IS NOT NULL THEN now() END, ST_SetSRID(ST_MakePoint($11,$10),4326))',
      [
        a,
        kind,
        `EXERCISE ${label}`,
        n,
        unit,
        supply,
        crew,
        gear,
        status,
        ...(a === north ? [13.1, 80.27] : [12.97, 80.24]),
      ],
    );
  for (const [kind, d] of Object.entries({
    boat: { carries: '8', motor: 'yes', jackets: '10' },
    pump: { flow: '1200', power: 'diesel', hose: '30' },
    ambulance: { carries: '2', road: '30' },
    food: { expiry: '2027-03-31', serves: '650', store: 'EXERCISE store' },
  }))
    await c.query("UPDATE resources SET details = $2 WHERE kind = $1 AND label LIKE 'EXERCISE %'", [kind, d]);
  for (const [a, kind, name, total, free, lat, lng, services] of [
    [
      north,
      'shelter',
      'school hall',
      300,
      120,
      13.105,
      80.235,
      { food: 'ok', water: 'low', medical: 'ok', power: 'ok' },
    ],
    [north, 'shelter', 'community centre', 150, 0, 13.085, 80.26, { food: 'low', water: 'ok', power: 'out' }],
    [south, 'shelter', 'college block', 400, 400, 12.99, 80.225, {}],
    [
      north,
      'hospital',
      'field hospital',
      120,
      16,
      13.11,
      80.25,
      { power: 'ok', water: 'ok', icuTotal: 15, icuFree: 2, trauma: true },
    ],
  ])
    await c.query(
      `INSERT INTO facilities (area_id, kind, name, capacity_total, capacity_available, capacity_as_of, location, services, services_as_of) VALUES ($1,$2,$3,$4,$5,now(),ST_SetSRID(ST_MakePoint($7,$6),4326),$8::jsonb, CASE WHEN $8::jsonb <> '{}'::jsonb THEN now() END)`,
      [a, kind, `EXERCISE ${name}`, total, free, lat, lng, JSON.stringify(services)],
    );
  for (const [a, type, text, lat, lng] of [
    [north, 'flood', 'water has entered ground-floor homes', 13.1, 80.24],
    [north, 'flood', 'same street, water at knee height', 13.1015, 80.241],
    [null, 'fire', 'smoke seen behind the market; place given in words only', null, null],
  ])
    await c.query(
      `INSERT INTO reports (hazard_type, reported_severity, description, location, location_text, area_id) VALUES ($1,'high',$2, CASE WHEN $3::float8 IS NOT NULL THEN ST_SetSRID(ST_MakePoint($4,$3),4326) END,$5,$6)`,
      [type, `EXERCISE: ${text}`, lat, lng, lat ? null : 'EXERCISE market', a],
    );
  await addRecovery(c, id.state);
  return { password, lines };
}

/** Made-up needs and repairs for the first two practice incidents, one of them finished. */
export async function addRecovery(c, by) {
  for (const [incident, kind, category, title, quantity, unit, delivered, status, days, note] of [
    [
      'water over the underpass',
      'need',
      'water',
      'drinking water',
      5000,
      'litres',
      3500,
      'in_progress',
      6,
      'Two tankers could not pass the underpass. Send smaller vehicles first.',
    ],
    [
      'water over the underpass',
      'repair',
      'road',
      'underpass road surface',
      null,
      null,
      0,
      'in_progress',
      5,
      null,
    ],
    [
      'water over the underpass',
      'repair',
      'power',
      'street transformer',
      null,
      null,
      0,
      'done',
      6,
      'Work started only after the water was pumped out. Pump first, then call the repair team.',
    ],
    ['families on a roof', 'need', 'shelter', 'blankets', 200, 'pieces', 40, 'in_progress', 4, null],
    ['families on a roof', 'need', 'medicine', 'first-aid kits', 50, 'kits', 50, 'done', 5, null],
    [
      'families on a roof',
      'repair',
      'housing',
      'roof and wall check of 12 homes',
      null,
      null,
      0,
      'open',
      3,
      null,
    ],
  ])
    await c.query(
      `WITH x AS (INSERT INTO recovery_items (area_id, incident_id, kind, category, title, quantity, unit, delivered, status, created_by, created_at)
         SELECT area_id, id, $2, $3, $4, $5, $6, $7, $8, $11, now() - make_interval(days => $9) FROM incidents WHERE title = $1 RETURNING id)
       INSERT INTO recovery_updates (item_id, actor_id, status, delivered, note) SELECT id, $11, $8, $7, $10 FROM x`,
      [
        `EXERCISE: ${incident}`,
        kind,
        category,
        `EXERCISE: ${title}`,
        quantity,
        unit,
        delivered,
        status,
        days,
        note,
        by,
      ],
    );
}
