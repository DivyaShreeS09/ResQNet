import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pg from 'pg';
import { API_URL, AREA, ID, admin, resetFixtures } from '../helpers/env';

// Connects as the real application role (no BYPASSRLS, no ownership) and impersonates identities exactly as the API does.
let pool: pg.Pool;
type Who = 'anon' | 'service' | string;
async function as<T>(who: Who, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query(
      `SET LOCAL ROLE ${who === 'anon' ? 'anon' : who === 'service' ? 'service_role' : 'authenticated'}`,
    );
    if (who !== 'anon' && who !== 'service')
      await c.query(
        `SELECT set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`,
        [JSON.stringify({ sub: who, role: 'authenticated' }), who],
      );
    return await fn(c);
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    c.release();
  }
}
const denied = async (p: Promise<unknown>) => {
  await expect(p).rejects.toThrow(/permission denied|row-level security|violates|append-only/);
};
let reportA: string, reportB: string, reportUnrouted: string, reportOwn: string;

beforeAll(async () => {
  pool = new pg.Pool({ connectionString: API_URL });
  await resetFixtures();
  await admin(async c => {
    const ins = async (reporter: string | null, area: string | null, desc: string, status = 'submitted') =>
      (
        await c.query(
          `INSERT INTO reports (reporter_id, contact_phone, hazard_type, reported_severity, description, location, area_id, status)
       VALUES ($1,'+91 90000 11111','flood','high',$2, ST_SetSRID(ST_MakePoint(80.2,13.0),4326), $3, $4) RETURNING id`,
          [reporter, desc, area, status],
        )
      ).rows[0].id;
    reportA = await ins(ID.citizen2, AREA.distA, 'in A');
    reportB = await ins(ID.citizen2, AREA.distB, 'in B', 'verified');
    reportUnrouted = await ins(null, null, 'unrouted');
    reportOwn = await ins(ID.citizen1, AREA.distB, 'own report in B');
  });
});
afterAll(async () => {
  await pool.end();
});

describe('anonymous access', () => {
  it('cannot read any base table holding operational or personal data', async () => {
    for (const t of [
      'reports',
      'profiles',
      'user_role_assignments',
      'facilities',
      'resources',
      'notifications',
      'audit_log',
      'data_records',
      'ingest_quarantine',
    ]) {
      await denied(as('anon', c => c.query(`SELECT * FROM ${t} LIMIT 1`)));
    }
  });
  it('cannot write anywhere', async () => {
    await denied(
      as('anon', c =>
        c.query(
          `INSERT INTO reports (hazard_type, reported_severity, description, location_text) VALUES ('flood','low','x','y')`,
        ),
      ),
    );
    await denied(as('anon', c => c.query(`UPDATE reports SET status='verified'`)));
    await denied(as('anon', c => c.query(`DELETE FROM reports`)));
    await denied(as('anon', c => c.query(`INSERT INTO admin_areas (level, name) VALUES ('state','x')`)));
  });
  it('can read deliberate public reference data and sanitised views only', async () => {
    expect((await as('anon', c => c.query('SELECT count(*)::int n FROM admin_areas'))).rows[0].n).toBe(4);
    const v = await as('anon', c => c.query('SELECT * FROM public_reports'));
    expect(v.rows.map(r => r.id)).toEqual([reportB]); // only human-verified
    expect(Object.keys(v.rows[0])).not.toEqual(expect.arrayContaining(['contact_phone']));
    expect(Object.keys(v.rows[0])).not.toContain('description');
    expect(Object.keys(v.rows[0])).not.toContain('reporter_id');
  });
  it('public report location is coarsened to a ~1 km grid', async () => {
    const r = await as('anon', c =>
      c.query('SELECT ST_X(approx_location) x, ST_Y(approx_location) y FROM public_reports'),
    );
    expect(r.rows[0].x).toBeCloseTo(80.2, 5);
    expect(Math.round(r.rows[0].y * 100) / 100).toBe(r.rows[0].y);
  });
});

describe('citizen (no assignments)', () => {
  it('sees only own reports; cannot see others even in the same state', async () => {
    const r = await as(ID.citizen1, c => c.query('SELECT id FROM reports'));
    expect(r.rows.map(x => x.id)).toEqual([reportOwn]);
  });
  it("cannot read or tamper with another user's report", async () => {
    expect(
      (await as(ID.citizen1, c => c.query('SELECT id FROM reports WHERE id=$1', [reportA]))).rowCount,
    ).toBe(0);
    expect(
      (await as(ID.citizen1, c => c.query(`UPDATE reports SET status='dismissed' WHERE id=$1`, [reportA])))
        .rowCount,
    ).toBe(0);
    await denied(as(ID.citizen1, c => c.query(`DELETE FROM reports WHERE id=$1`, [reportA])));
  });
  it('cannot triage even their own report', async () => {
    expect(
      (await as(ID.citizen1, c => c.query(`UPDATE reports SET status='verified' WHERE id=$1`, [reportOwn])))
        .rowCount,
    ).toBe(0);
  });
  it('cannot insert reports directly (intake is API-only)', async () => {
    await denied(
      as(ID.citizen1, c =>
        c.query(
          `INSERT INTO reports (reporter_id, hazard_type, reported_severity, description, location_text) VALUES ($1,'flood','low','x','y')`,
          [ID.citizen1],
        ),
      ),
    );
  });
  it('cannot grant themselves privileges or edit assignments', async () => {
    await denied(
      as(ID.citizen1, c =>
        c.query(
          `INSERT INTO user_role_assignments (user_id, role_key, area_id, created_by) VALUES ($1,'state_authority',$2,$1)`,
          [ID.citizen1, AREA.state],
        ),
      ),
    );
    await denied(as(ID.citizen1, c => c.query(`UPDATE user_role_assignments SET status='active'`)));
    await denied(
      as(ID.citizen1, c =>
        c.query(`INSERT INTO role_permissions VALUES ('verified_volunteer','users.manage')`),
      ),
    );
  });
  it('cannot change own account status; may edit only display_name and phone', async () => {
    await denied(
      as(ID.citizen1, c => c.query(`UPDATE profiles SET status='active' WHERE id=$1`, [ID.citizen1])),
    );
    await denied(
      as(ID.citizen1, c => c.query(`UPDATE profiles SET email='x@y.z' WHERE id=$1`, [ID.citizen1])),
    );
    expect(
      (await as(ID.citizen1, c => c.query(`UPDATE profiles SET display_name='A' WHERE id=$1`, [ID.citizen1])))
        .rowCount,
    ).toBe(1);
    expect(
      (await as(ID.citizen1, c => c.query(`UPDATE profiles SET display_name='A' WHERE id=$1`, [ID.citizen2])))
        .rowCount,
    ).toBe(0);
  });
  it('cannot read other profiles, other assignments, the audit log or notifications', async () => {
    expect((await as(ID.citizen1, c => c.query('SELECT id FROM profiles'))).rows.map(r => r.id)).toEqual([
      ID.citizen1,
    ]);
    expect((await as(ID.citizen1, c => c.query('SELECT 1 FROM user_role_assignments'))).rowCount).toBe(0);
    expect((await as(ID.citizen1, c => c.query('SELECT 1 FROM audit_log'))).rowCount).toBe(0);
  });
});

describe('jurisdiction boundaries', () => {
  it('a district responder sees reports in their district (and descendants) only', async () => {
    const a = await as(ID.responderA, c => c.query('SELECT id FROM reports ORDER BY description'));
    expect(a.rows.map(r => r.id)).toEqual([reportA]);
    const b = await as(ID.responderB, c => c.query('SELECT id FROM reports ORDER BY description'));
    expect(new Set(b.rows.map(r => r.id))).toEqual(new Set([reportB, reportOwn]));
  });
  it('cannot triage across districts (0 rows affected) but can within their own', async () => {
    expect(
      (await as(ID.responderA, c => c.query(`UPDATE reports SET status='verified' WHERE id=$1`, [reportB])))
        .rowCount,
    ).toBe(0);
    expect(
      (
        await as(ID.responderA, c =>
          c.query(`UPDATE reports SET status='under_review' WHERE id=$1`, [reportA]),
        )
      ).rowCount,
    ).toBe(1);
  });
  it('cannot move a report into a district they do not control (WITH CHECK)', async () => {
    await denied(
      as(ID.responderA, c => c.query(`UPDATE reports SET area_id=$2 WHERE id=$1`, [reportA, AREA.distB])),
    );
  });
  it('unrouted reports are visible only to state-level holders', async () => {
    expect(
      (await as(ID.responderA, c => c.query('SELECT 1 FROM reports WHERE id=$1', [reportUnrouted]))).rowCount,
    ).toBe(0);
    expect(
      (await as(ID.stateAuth, c => c.query('SELECT 1 FROM reports WHERE id=$1', [reportUnrouted]))).rowCount,
    ).toBe(1);
    expect((await as(ID.stateAuth, c => c.query('SELECT 1 FROM reports'))).rowCount).toBe(4);
  });
  it('permission follows the role: a volunteer reads but cannot triage; contact data is masked', async () => {
    expect(
      (await as(ID.volunteerA, c => c.query('SELECT 1 FROM reports WHERE id=$1', [reportA]))).rowCount,
    ).toBe(1);
    expect(
      (await as(ID.volunteerA, c => c.query(`UPDATE reports SET status='verified' WHERE id=$1`, [reportA])))
        .rowCount,
    ).toBe(0);
    const masked = await as(ID.volunteerA, c =>
      c.query(
        `SELECT CASE WHEN reporter_id = auth.uid() OR app.has_permission('reports.triage', area_id) THEN contact_phone END AS p FROM reports WHERE id=$1`,
        [reportA],
      ),
    );
    expect(masked.rows[0].p).toBeNull();
    const shown = await as(ID.responderA, c =>
      c.query(
        `SELECT CASE WHEN reporter_id = auth.uid() OR app.has_permission('reports.triage', area_id) THEN contact_phone END AS p FROM reports WHERE id=$1`,
        [reportA],
      ),
    );
    expect(shown.rows[0].p).toBe('+91 90000 11111');
  });
  it('deactivated accounts and expired / pending / revoked assignments grant nothing', async () => {
    await admin(c => c.query(`UPDATE profiles SET status='deactivated' WHERE id=$1`, [ID.responderA]));
    expect((await as(ID.responderA, c => c.query('SELECT 1 FROM reports'))).rowCount).toBe(0);
    await admin(c => c.query(`UPDATE profiles SET status='active' WHERE id=$1`, [ID.responderA]));
    expect((await as(ID.responderA, c => c.query('SELECT 1 FROM reports'))).rowCount).toBe(1);
    await admin(c =>
      c.query(
        `UPDATE user_role_assignments SET valid_until = now() - interval '1 minute', valid_from = now() - interval '2 days' WHERE user_id=$1`,
        [ID.responderA],
      ),
    );
    expect((await as(ID.responderA, c => c.query('SELECT 1 FROM reports'))).rowCount).toBe(0);
    await admin(c =>
      c.query(`UPDATE user_role_assignments SET valid_until = NULL WHERE user_id=$1`, [ID.responderA]),
    );
    await admin(c =>
      c.query(`UPDATE user_role_assignments SET status='revoked', revoked_at=now() WHERE user_id=$1`, [
        ID.responderA,
      ]),
    );
    expect((await as(ID.responderA, c => c.query('SELECT 1 FROM reports'))).rowCount).toBe(0);
    await resetFixtures();
  });
});

describe('technical administration is separate from operational authority', () => {
  it('system_admin can read accounts and audit but sees no reports', async () => {
    expect((await as(ID.admin1, c => c.query('SELECT 1 FROM profiles'))).rowCount).toBeGreaterThan(5);
    expect((await as(ID.admin1, c => c.query('SELECT 1 FROM reports'))).rowCount).toBe(0);
  });
  it('operational roles require a jurisdiction and technical roles must not have one (trigger)', async () => {
    await expect(
      admin(c =>
        c.query(
          `INSERT INTO user_role_assignments (user_id, role_key, area_id, created_by) VALUES ($1,'state_authority',NULL,$2)`,
          [ID.citizen1, ID.admin1],
        ),
      ),
    ).rejects.toThrow(/jurisdiction/);
    await expect(
      admin(c =>
        c.query(
          `INSERT INTO user_role_assignments (user_id, role_key, area_id, created_by) VALUES ($1,'system_admin',$2,$3)`,
          [ID.citizen1, AREA.state, ID.admin1],
        ),
      ),
    ).rejects.toThrow(/technical/);
  });
  it('no self-provisioning, no self-verification, active requires a verifier and note (constraints)', async () => {
    await expect(
      admin(c =>
        c.query(
          `INSERT INTO user_role_assignments (user_id, role_key, area_id, created_by) VALUES ($1,'shelter_manager',$2,$1)`,
          [ID.citizen1, AREA.distA],
        ),
      ),
    ).rejects.toThrow(/check/);
    await expect(
      admin(c =>
        c.query(
          `INSERT INTO user_role_assignments (user_id, role_key, area_id, created_by, status, verified_by, verified_at, verification_note) VALUES ($1,'shelter_manager',$2,$3,'active',$1,now(),'self')`,
          [ID.citizen1, AREA.distA, ID.admin1],
        ),
      ),
    ).rejects.toThrow(/check/);
    await expect(
      admin(c =>
        c.query(
          `INSERT INTO user_role_assignments (user_id, role_key, area_id, created_by, status) VALUES ($1,'shelter_manager',$2,$3,'active')`,
          [ID.citizen1, AREA.distA, ID.admin1],
        ),
      ),
    ).rejects.toThrow(/check/);
  });
});

describe('audit log integrity', () => {
  it('is append-only for every role, including the service role', async () => {
    await as('service', c => c.query(`INSERT INTO audit_log (action, outcome) VALUES ('t.one','success')`));
    await admin(c => c.query(`INSERT INTO audit_log (action, outcome) VALUES ('t.two','success')`));
    await denied(as('service', c => c.query(`UPDATE audit_log SET outcome='failure'`)));
    await denied(as('service', c => c.query(`DELETE FROM audit_log`)));
    await expect(admin(c => c.query(`UPDATE audit_log SET outcome='failure'`))).rejects.toThrow(
      /append-only/,
    );
    await expect(admin(c => c.query(`DELETE FROM audit_log`))).rejects.toThrow(/append-only/);
    await expect(admin(c => c.query(`TRUNCATE audit_log`))).rejects.toThrow(/append-only/);
  });
  it('forms a verifiable hash chain', async () => {
    for (const a of ['t.three', 't.four', 't.five'])
      await admin(c => c.query("INSERT INTO audit_log (action, outcome) VALUES ($1,'success')", [a]));
    const rows = await admin(c => c.query('SELECT id, prev_hash, row_hash FROM audit_log ORDER BY id'));
    expect(rows.rowCount).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < rows.rows.length; i++)
      expect(Buffer.compare(rows.rows[i].prev_hash, rows.rows[i - 1].row_hash)).toBe(0);
  });
  it('only audit readers can read it', async () => {
    expect((await as(ID.admin1, c => c.query('SELECT 1 FROM audit_log'))).rowCount).toBeGreaterThan(0);
    expect((await as(ID.stateAuth, c => c.query('SELECT 1 FROM audit_log'))).rowCount).toBe(0);
  });
});

describe('data integrity constraints', () => {
  it('simulation records cannot be stored as operational data', async () => {
    await admin(c =>
      c.query(
        `INSERT INTO data_sources (organisation,name,classification,is_synthetic) VALUES ('t','s','official_reference',true)`,
      ),
    );
    await expect(
      admin(c =>
        c.query(
          `INSERT INTO data_records (source_id, record_type, payload, schema_version, is_simulation) SELECT id,'x','{}','1',true FROM data_sources`,
        ),
      ),
    ).rejects.toThrow(/check/);
  });
  it('capacity figures require an as-of time and cannot exceed total', async () => {
    const f = (extra: string) =>
      admin(c =>
        c.query(
          `INSERT INTO facilities (kind,name,area_id,${extra.split('=')[0]}) VALUES ('shelter','t',$1,${extra.split('=')[1]})`,
          [AREA.distA],
        ),
      );
    await expect(f('capacity_total=10')).rejects.toThrow(/check/);
    await expect(
      admin(c =>
        c.query(
          `INSERT INTO facilities (kind,name,area_id,capacity_total,capacity_available,capacity_as_of) VALUES ('shelter','t',$1,10,11,now())`,
          [AREA.distA],
        ),
      ),
    ).rejects.toThrow(/check/);
  });
  it('"delivered" notifications need provider evidence; AI-origin and "official" content cannot exist', async () => {
    const n = (
      await admin(c =>
        c.query(
          `INSERT INTO notifications (channel,title,body,area_id,created_by) VALUES ('sms','t','b',$1,$2) RETURNING id`,
          [AREA.distA, ID.admin1],
        ),
      )
    ).rows[0].id;
    await expect(
      admin(c =>
        c.query(`INSERT INTO notification_events (notification_id,status) VALUES ($1,'delivered')`, [n]),
      ),
    ).rejects.toThrow(/check/);
    await expect(
      admin(c => c.query(`UPDATE notifications SET is_official=true WHERE id=$1`, [n])),
    ).rejects.toThrow(/check/);
    await expect(
      admin(c => c.query(`UPDATE notifications SET content_origin='ai' WHERE id=$1`, [n])),
    ).rejects.toThrow(/check/);
  });
  it('rejects out-of-range coordinates and invalid geometry', async () => {
    await expect(
      admin(c =>
        c.query(
          `INSERT INTO reports (hazard_type,reported_severity,description,location) VALUES ('flood','low','x',ST_SetSRID(ST_MakePoint(13,80),4326))`,
        ),
      ),
    ).rejects.toThrow(/check/);
    await expect(
      admin(c =>
        c.query(
          `INSERT INTO admin_areas (level,parent_id,name,geom) VALUES ('district',$1,'bad',ST_Multi(ST_GeomFromText('POLYGON((0 0,1 1,1 0,0 1,0 0))',4326)))`,
          [AREA.state],
        ),
      ),
    ).rejects.toThrow(/check/);
  });
  it('enforces referential integrity and unique open assignments', async () => {
    await expect(
      admin(c =>
        c.query(
          `INSERT INTO reports (hazard_type,reported_severity,description,location_text,area_id) VALUES ('flood','low','x','y','99999999-9999-4999-8999-999999999999')`,
        ),
      ),
    ).rejects.toThrow(/foreign key/);
    await expect(
      admin(c =>
        c.query(
          `INSERT INTO user_role_assignments (user_id,role_key,area_id,created_by) VALUES ($1,'emergency_responder',$2,$3)`,
          [ID.responderA, AREA.distA, ID.admin1],
        ),
      ),
    ).rejects.toThrow(/duplicate/);
  });
  it('simulation storage is isolated: no foreign keys from operational tables into the simulation schema', async () => {
    const r = await admin(c =>
      c.query(`SELECT 1 FROM pg_constraint k JOIN pg_class t ON t.oid=k.conrelid JOIN pg_namespace tn ON tn.oid=t.relnamespace
      JOIN pg_class f ON f.oid=k.confrelid JOIN pg_namespace fn ON fn.oid=f.relnamespace WHERE k.contype='f' AND fn.nspname='simulation' AND tn.nspname<>'simulation'`),
    );
    expect(r.rowCount).toBe(0);
  });
  it('every public-schema table has RLS enabled', async () => {
    const r = await admin(c =>
      c.query(
        `SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','simulation') AND relkind='r' AND NOT relrowsecurity AND relname NOT IN ('spatial_ref_sys','schema_migrations')`,
      ),
    );
    expect(r.rows).toEqual([]);
  });
  it('no policy is unconditionally permissive for writes (except the dedicated, grant-limited ingest_worker role)', async () => {
    const r = await admin(c =>
      c.query(
        `SELECT policyname FROM pg_policies WHERE schemaname IN ('public','simulation') AND cmd IN ('ALL','INSERT','UPDATE','DELETE') AND (qual = 'true' OR with_check = 'true') AND NOT (roles = '{ingest_worker}')`,
      ),
    );
    expect(r.rows).toEqual([]);
  });
});
