import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission, userMay } from '../auth.js';
import { auditIn } from '../audit.js';
import { HttpError, notFound, wrap } from '../errors.js';
import { assistSchema, briefSchema, runStructured, sanitizeUntrusted, SYSTEM_GUARD } from '../services/ai.js';
import {
  briefPrompt,
  collectFacts,
  evidenceSchema,
  EVIDENCE_SYSTEM,
  groundBrief,
  groundStatements,
  selectFacts,
} from '../services/evidence.js';
import { lat, lng, idParam, userCtx, uuid, type Deps } from './shared.js';
import { scenarioSchema, SIM_MARK, matchSchema, studioSchema } from '../../shared/simulation.js';
import { simulate } from '../services/simulate.js';
import type { RoutePlan } from '../services/routing.js';
import { matchEvents, matchStorms } from '../services/match.js';
import { DRILLS } from '../../simulation/drills.js';
import { cascadeSchema } from '../../shared/cascade.js';
import { responseSchema, runResponse } from '../../shared/response.js';
import { cycloneSchema, moveTrack, townWinds } from '../../shared/weather.js';
import { PRESETS } from '../../shared/agents.js';
import { collectEvidence, command } from '../services/agents.js';

const PAST_EVENTS = `SELECT e.slug, e.name, e.starts_on::text AS "startsOn", e.ends_on::text AS "endsOn", e.hazards, e.areas, e.facts, e.uncertainty, (SELECT string_agg(ref || ' ' || organisation, '; ' ORDER BY ref) FROM hazard_event_references r WHERE r.event_id = e.id) AS source FROM hazard_events e`;
const DISCLAIMER =
  'AI-generated draft for human review. Not verified, not an official instruction, not a prediction.';

export function aiRoutes(d: Deps): Router {
  const r = Router();
  r.use(requireAuth);
  r.get('/status', (_req, res) => {
    res.json({
      success: true,
      provider: d.ai?.name ?? 'none',
      available: Boolean(d.ai),
      note: 'Core emergency workflows do not depend on AI.',
    });
  });

  // Summarise the caller's own open incidents and the reports not yet in one. Citations are checked against what was actually supplied.
  r.post(
    '/situation-brief',
    requirePermission('ai.use', d.audit),
    wrap(async (req, res) => {
      const { incidents, reports } = await d.db.withContext(userCtx(req), async q => ({
        incidents: (
          await q.query(`SELECT i.id, i.number::int, i.title, i.hazard_type, i.priority, i.status, i.location_text, (SELECT count(*)::int FROM reports r WHERE r.incident_id = i.id) AS reports, (SELECT u.note FROM incident_updates u WHERE u.incident_id = i.id AND u.note IS NOT NULL ORDER BY u.at DESC LIMIT 1) AS note
        FROM incidents i WHERE i.status <> 'closed' ORDER BY array_position(ARRAY['critical','high','medium','low'], i.priority), i.created_at DESC LIMIT 20`)
        ).rows,
        reports: (
          await q.query(
            `SELECT id, hazard_type, reported_severity, description, location_text, status FROM reports WHERE status NOT IN ('dismissed','resolved') AND incident_id IS NULL AND duplicate_of IS NULL ORDER BY created_at DESC LIMIT 20`,
          )
        ).rows,
      }));
      if (!incidents.length && !reports.length)
        return void res.json({
          success: true,
          availability: 'no_data',
          reason: 'no_open_reports_in_scope',
          aiGenerated: false,
        });
      const place = (x: any) => sanitizeUntrusted(x.location_text ?? 'coordinates only', 120);
      const records = [
        ...incidents.map((x: any) => ({
          id: x.id as string,
          ref: `INC-${x.number}`,
          text: `incident | ${x.hazard_type} | priority ${x.priority} | ${x.status} | ${sanitizeUntrusted(x.title, 160)} | place: ${place(x)} | ${x.reports} citizen report(s) linked${x.note ? ` | latest note: ${sanitizeUntrusted(x.note, 300)}` : ''}`,
        })),
        ...reports.map((x: any, i: number) => ({
          id: x.id as string,
          ref: `REP-${i + 1}`,
          text: `unreviewed citizen report | ${x.hazard_type} | reported severity ${x.reported_severity} | ${x.status} | ${sanitizeUntrusted(x.description)} | place: ${place(x)}`,
        })),
      ];
      const ids = new Map(records.map(x => [x.ref, x.id]));
      const out = await runStructured(
        d.ai,
        d.config.ai.timeoutMs,
        { system: SYSTEM_GUARD, user: briefPrompt(records) },
        briefSchema,
      );
      await d.audit.record({
        actorId: req.principal!.id,
        action: 'ai.situation_brief',
        outcome: out.status === 'ok' ? 'success' : 'failure',
        requestId: req.requestId,
        meta: { status: out.status, reports: ids.size },
      });
      if (out.status !== 'ok')
        return void res.status(503).json({
          success: false,
          availability: 'unavailable',
          reason: out.reason,
          error: {
            code: 'ai_' + out.status,
            message: 'AI assistance is unavailable. Review reports directly.',
          },
        });
      // Drop any claim citing evidence that was not supplied; refuse to present uncited output.
      const g = groundBrief(out.data, records),
        items = g.items.map(i => ({
          ...i,
          evidenceReportIds: i.evidenceReportIds.map(e => ids.get(e)!),
          refs: i.evidenceReportIds,
        }));
      if (!items.length)
        return void res.status(502).json({
          success: false,
          availability: 'unavailable',
          reason: 'no_claim_cited_supplied_evidence',
          error: {
            code: 'ai_invalid_output',
            message: 'AI output could not be tied to the supplied reports and was discarded.',
          },
        });
      res.json({
        success: true,
        availability: 'available',
        aiGenerated: true,
        humanReviewRequired: true,
        official: false,
        disclaimer: DISCLAIMER,
        provider: out.provider,
        model: out.model,
        inputReportIds: [...ids.values()],
        summary: g.summary,
        items,
        removed: g.removed,
        notCovered: records.map(x => x.ref).filter(x => !items.some(i => i.refs.includes(x))),
        dataGaps: [
          'This summary uses citizen reports only. It does not read weather, river gauges or satellite pictures.',
          ...out.data.dataGaps,
        ],
      });
    }),
  );

  /** Question answering over facts that code retrieved. Statements without valid citations, or with numbers not in the cited facts, are removed. */
  r.post(
    '/evidence',
    requirePermission('ai.use', d.audit),
    requirePermission('intel.read', d.audit),
    wrap(async (req, res) => {
      const b = z
        .object({ question: z.string().trim().min(3).max(400) })
        .strict()
        .parse(req.body);
      const hydrology = await userMay(d.db, req.principal!.id, 'hydrology.validation.read', null); // unapproved readings only for people already allowed to see them
      const facts = selectFacts(
        b.question,
        await d.db.withContext({ kind: 'service' }, q => collectFacts(q, hydrology)),
      );
      const user = `Facts:\n${facts.map(f => `${f.id} [${f.topic}] ${f.text} (source: ${f.source})`).join('\n')}\n<untrusted_question>${sanitizeUntrusted(b.question, 400)}</untrusted_question>`;
      const out = await runStructured(
        d.ai,
        d.config.ai.timeoutMs,
        { system: EVIDENCE_SYSTEM, user },
        evidenceSchema,
      );
      await d.audit.record({
        actorId: req.principal!.id,
        action: 'ai.evidence_question',
        outcome: out.status === 'ok' ? 'success' : 'failure',
        requestId: req.requestId,
        meta: { status: out.status },
      });
      if (out.status !== 'ok')
        return void res.status(503).json({
          success: false,
          availability: 'unavailable',
          reason: out.reason,
          error: {
            code: 'ai_' + out.status,
            message: 'AI assistance is unavailable. Use the event, satellite and hydrology pages directly.',
          },
        });
      const g = groundStatements(out.data, facts),
        statements = [...g.kept, ...g.instead.map(f => ({ text: f.text, facts: [f] }))]; // a removed sentence is replaced by the fact it was about
      res.json({
        success: true,
        aiGenerated: true,
        humanReviewRequired: true,
        official: false,
        disclaimer: DISCLAIMER,
        provider: out.provider,
        model: out.model,
        statements,
        removed: g.removed,
        answered: statements.length > 0,
        notAnswerable: statements.length
          ? null
          : 'The information ResQNet holds does not answer this question.',
      });
    }),
  );

  /** Evidence, planning and verification as three separate steps. Live mode reads only what the caller may see; drill mode uses made-up records. Nothing is changed. */
  r.post(
    '/command',
    requirePermission('ai.use', d.audit),
    wrap(async (req, res) => {
      const b = z
        .object({
          mode: z.enum(['live', 'drill']),
          preset: z.enum(PRESETS).default('normal'),
          useModel: z.boolean().default(true),
        })
        .strict()
        .parse(req.body);
      if (b.mode === 'drill' && !d.config.simulationEnabled)
        throw new HttpError(404, 'simulation_disabled', 'Simulation is disabled on this deployment');
      const { evidence, past } = await d.db.withContext(userCtx(req), async q => ({
        evidence: b.mode === 'drill' ? DRILLS[b.preset] : await collectEvidence(q, d.now()),
        past: (await q.query(PAST_EVENTS)).rows,
      })); // past events are empty for people who may not read them
      const plan = await command(
        evidence,
        b.mode,
        b.useModel ? d.ai : null,
        d.config.ai.timeoutMs,
        d.now(),
        past,
      );
      await d.audit.record({
        actorId: req.principal!.id,
        action: 'ai.command_plan',
        outcome: 'success',
        requestId: req.requestId,
        meta: {
          mode: b.mode,
          madeBy: plan.madeBy,
          records: evidence.length,
          failedChecks: plan.checks.filter(c => !c.ok).length,
        },
      });
      res.json({
        success: true,
        aiGenerated: plan.madeBy !== 'rules',
        humanReviewRequired: true,
        official: false,
        isSimulation: b.mode === 'drill',
        ...(b.mode === 'drill' ? SIM_MARK : {}),
        disclaimer: DISCLAIMER,
        plan,
      });
    }),
  );

  r.post(
    '/report-assist/:id',
    requirePermission('ai.use', d.audit),
    wrap(async (req, res) => {
      const id = idParam(req);
      const row = await d.db.withContext(userCtx(req), q =>
        q.query(
          'SELECT id, hazard_type, reported_severity, description, location_text FROM reports WHERE id = $1',
          [id],
        ),
      );
      if (!row.rowCount) throw notFound('Report');
      const x = row.rows[0];
      const user = `<untrusted_report id="${x.id}" hazard="${x.hazard_type}">${sanitizeUntrusted(x.description, 1000)}</untrusted_report>\nReturn JSON: {"suggestedHazardType": one of ${assistSchema.shape.suggestedHazardType.options.join(', ')}, "summaryForTriager": string, "clarifyingQuestions": string[], "uncertainty": string}`;
      const out = await runStructured(
        d.ai,
        d.config.ai.timeoutMs,
        { system: SYSTEM_GUARD, user },
        assistSchema,
      );
      if (out.status !== 'ok')
        return void res.status(503).json({
          success: false,
          availability: 'unavailable',
          reason: out.reason,
          error: { code: 'ai_' + out.status, message: 'AI assistance is unavailable. Triage manually.' },
        });
      // Advisory only: nothing is written, no status changes, no credibility score exists.
      res.json({
        success: true,
        aiGenerated: true,
        humanReviewRequired: true,
        official: false,
        disclaimer: DISCLAIMER,
        provider: out.provider,
        model: out.model,
        suggestion: out.data,
      });
    }),
  );
  return r;
}

const routeBody = z
  .object({
    origin: z.object({ lat, lng }),
    destinationFacilityId: uuid.optional(),
    destination: z.object({ lat, lng }).optional(),
    avoid: z
      .array(z.object({ lat, lng, radiusM: z.number().int().min(50).max(5000) }).strict())
      .max(10)
      .default([]),
    travel: z.enum(['auto', 'motor_scooter', 'pedestrian']).default('auto'),
  })
  .strict()
  .refine(v => v.destinationFacilityId || v.destination, {
    message: 'destinationFacilityId or destination required',
  });

export function routingRoutes(d: Deps): Router {
  const r = Router();
  /** Compares a line or an area with the verified, unexpired hazard boundaries that are really in the database. */
  const check = async (geometry: unknown) =>
    (
      await d.db.withContext({ kind: 'anon' }, q =>
        q.query(
          `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE ST_Intersects(geom, ST_SetSRID(ST_GeomFromGeoJSON($1),4326)))::int AS hit
     FROM public_data_records WHERE record_type = 'hazard_boundary' AND verification = 'verified' AND geom IS NOT NULL AND expires_at IS NOT NULL AND expires_at > now()`,
          [JSON.stringify(geometry)],
        ),
      )
    ).rows[0] as { total: number; hit: number };
  r.post(
    '/route',
    wrap(async (req, res) => {
      const b = routeBody.parse(req.body);
      if (!d.routing)
        return void res.status(503).json({
          success: false,
          availability: 'unavailable',
          reason: 'routing_provider_not_configured',
          routeAvailable: false,
          message:
            'No route could be computed. Do not rely on this service for evacuation; follow official instructions or call 112.',
        });
      let dest = b.destination ?? null;
      if (b.destinationFacilityId) {
        const f = await d.db.withContext({ kind: 'anon' }, q =>
          q.query(
            'SELECT ST_Y(location) AS lat, ST_X(location) AS lng FROM public_facilities WHERE id = $1 AND location IS NOT NULL',
            [b.destinationFacilityId],
          ),
        );
        if (!f.rowCount) throw notFound('Verified facility with a location');
        dest = { lat: f.rows[0].lat, lng: f.rows[0].lng };
      }
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), d.config.routing.timeoutMs);
      let route,
        plan: RoutePlan | null = null;
      try {
        if (d.routing.plan) {
          plan = await d.routing.plan(
            [b.origin.lat, b.origin.lng],
            [dest!.lat, dest!.lng],
            b.avoid,
            b.travel,
          );
          if (!plan)
            return void res.status(422).json({
              success: false,
              availability: 'no_data',
              reason: 'no_road_connection',
              routeAvailable: false,
              error: {
                code: 'no_road_connection',
                message: 'No route on the stored roads joins these two places outside the areas you closed.',
              },
            });
          route = plan.options[0];
        } else
          route = await d.routing.route([b.origin.lat, b.origin.lng], [dest!.lat, dest!.lng], ctl.signal);
      } catch {
        return void res.status(503).json({
          success: false,
          availability: 'unavailable',
          reason: 'routing_provider_failed',
          routeAvailable: false,
          message: 'Routing service did not return a route. No substitute route is offered.',
        });
      } finally {
        clearTimeout(t);
      }
      const { total, hit } = await check(route.geometry);
      const others = plan ? await Promise.all(plan.options.slice(1).map(o => check(o.geometry))) : [];
      const classification = hit > 0 ? 'intersects_known_hazard' : 'hazard_information_incomplete';
      res.json({
        success: true,
        availability: 'available',
        routeAvailable: true,
        classification,
        safe: false, // never asserted: no route is labelled safe in this version
        hazardInformation:
          total === 0
            ? { status: 'unavailable', reason: 'no_current_verified_hazard_boundaries' }
            : { status: 'partial', currentBoundariesChecked: total, intersections: hit },
        reviewedByOfficial: false,
        warning:
          classification === 'intersects_known_hazard'
            ? 'This route crosses a known hazard boundary. Do not use it.'
            : 'Ordinary navigation route. Road closures, flooding and other hazards may not be reflected. Follow official instructions.',
        provider: d.routing.name,
        distanceKm: Math.round(route.distanceM / 100) / 10,
        durationMin: Math.round(route.durationS / 60),
        geometry: route.geometry,
        ...(plan
          ? {
              startGapM: plan.startGapM,
              endGapM: plan.endGapM,
              roadsHeld: plan.roads ?? 'main_roads_only',
              closuresKnown: false,
              options: plan.options.map((o, i) => ({
                kind: o.kind,
                distanceKm: Math.round(o.distanceM / 100) / 10,
                durationMin: Math.max(1, Math.round(o.durationS / 60)),
                geometry: o.geometry,
                lowKm: o.lowKm,
                radar2015Km: o.radar2015Km,
                lowestGroundM: o.lowestGroundM,
                steps: o.steps,
                crossesKnownHazard: (i ? others[i - 1].hit : hit) > 0,
                safe: false,
              })),
            }
          : {}),
      });
    }),
  );
  /** How far one can get on open roads. It knows nothing about water, closures or traffic. */
  r.post(
    '/reach',
    wrap(async (req, res) => {
      const b = z
        .object({
          at: z.object({ lat, lng }).strict(),
          minutes: z.array(z.number().int().min(2).max(60)).min(1).max(3),
          travel: z.enum(['auto', 'motor_scooter', 'pedestrian']).default('auto'),
        })
        .strict()
        .parse(req.body);
      if (!d.routing?.reach)
        throw new HttpError(
          503,
          'reach_unavailable',
          'The street routing engine is not running on this server.',
        );
      const data = await d.routing.reach([b.at.lat, b.at.lng], b.minutes, b.travel).catch(() => {
        throw new HttpError(
          503,
          'reach_unavailable',
          'The street routing engine is not running on this server.',
        );
      });
      const wide = (f: GeoJSON.Feature) => {
        const p = (f.geometry as GeoJSON.Polygon).coordinates.flat(3) as number[],
          lngs = p.filter((_, i) => i % 2 === 0);
        return Math.max(...lngs) - Math.min(...lngs) > 0.002;
      }; // with no road near, the engine answers with a square 180 m wide around the point
      const areas = data.features.filter(f => /Polygon$/.test(f.geometry?.type) && wide(f));
      if (!areas.length)
        throw new HttpError(422, 'no_road_near', 'No mapped road was found near this place.');
      const known = await Promise.all(areas.map(f => check(f.geometry))),
        total = Math.max(...known.map(k => k.total)),
        hit = known.some(k => k.hit > 0);
      res.json({
        success: true,
        safe: false,
        reviewedByOfficial: false,
        closuresKnown: false,
        trafficKnown: false,
        hazardInformation: total ? 'partial' : 'unavailable',
        crossesKnownHazard: hit,
        warning: 'Reach on open roads without traffic. Flooding and closures are not known.',
        data: { type: 'FeatureCollection', features: areas },
      });
    }),
  );
  return r;
}

const simBody = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('terrain_scenario'), params: scenarioSchema }).strict(),
  z.object({ kind: z.literal('cascade'), params: cascadeSchema }).strict(),
  z.object({ kind: z.literal('studio'), params: studioSchema }).strict(),
  z.object({ kind: z.literal('response'), params: responseSchema }).strict(),
  z.object({ kind: z.literal('cyclone'), params: cycloneSchema }).strict(),
]);
const decision = z
  .object({
    preset: z.enum(PRESETS).nullable(),
    target: z.string().trim().min(1).max(200),
    units: z.array(z.string().trim().min(1).max(200)).max(20),
    note: z.string().trim().max(500).default(''),
  })
  .strict();

export function simulationRoutes(d: Deps): Router {
  const r = Router();
  r.use((_req, res, next) => {
    res.setHeader('X-ResQNet-Mode', 'simulation');
    next();
  });
  r.use((req, res, next) =>
    d.config.simulationEnabled
      ? next()
      : void res.status(404).json({
          success: false,
          error: { code: 'simulation_disabled', message: 'Simulation is disabled on this deployment' },
        }),
  );
  r.use(requireAuth, requirePermission('simulation.access', d.audit));

  r.post(
    '/run',
    wrap(async (req, res) => {
      // Only an explicit save leaves a record; working a scenario out never does.
      const { save, ...asked } = (req.body ?? {}) as Record<string, unknown>,
        keep = z.boolean().default(false).parse(save),
        b = simBody.parse(asked);
      const service = (f: (q: any) => Promise<any>): Promise<any> => d.db.withContext({ kind: 'service' }, f);
      const sites = async () =>
        (
          await service(q =>
            q.query(
              `SELECT id, kind, name, ST_Y(location) AS lat, ST_X(location) AS lng FROM osm_places WHERE kind IN ('waterworks','telecom','rail') AND ST_DWithin(location, ST_SetSRID(ST_MakePoint(80.17, 13.05), 4326), 0.4)`,
            ),
          )
        ).rows;
      const storm = async (p: import('../../shared/weather.js').CycloneInput) => {
        const t = (
          await service(q =>
            q.query(
              `SELECT observed_at AS at, ST_Y(location) AS lat, ST_X(location) AS lng, coalesce((properties->>'windNewDelhiKt')::float, (properties->>'windUsaKt')::float) AS kt FROM hazard_records WHERE kind='cyclone_position' AND properties->>'sid'=$1 ORDER BY observed_at`,
              [p.sid],
            ),
          )
        ).rows.map((x: any) => ({ ...x, at: new Date(x.at).toISOString() }));
        if (!t.some((x: any) => x.kt !== null))
          throw new HttpError(404, 'no_wind', 'No wind is recorded for this storm. Choose another one.');
        const track = moveTrack(t, p);
        return { track, towns: townWinds(track, p.radiusKm) };
      };
      const result =
        b.kind === 'response'
          ? runResponse(b.params)
          : b.kind === 'cyclone'
            ? await storm(b.params)
            : await simulate(b.kind === 'cascade' ? { ...b, sites: await sites() } : b);
      if (!result)
        return void res.status(503).json({
          success: false,
          availability: 'unavailable',
          reason: 'terrain_not_installed',
          error: {
            code: 'terrain_not_installed',
            message: 'The terrain and map layers are not installed on this server.',
          },
        });
      if (!keep) return void res.json({ success: true, ...SIM_MARK, runId: null, saved: false, result });
      const id = await d.db.withContext(userCtx(req), async q => {
        // Saving the same scenario twice, even at the same moment, keeps one record.
        await q.query('SELECT pg_advisory_xact_lock(hashtext(auth.uid()::text || $1 || $2))', [
          b.kind,
          JSON.stringify(b.params),
        ]);
        const same = await q.query(
          'SELECT id FROM simulation.runs WHERE created_by = auth.uid() AND kind = $1 AND params = $2::jsonb LIMIT 1',
          [b.kind, JSON.stringify(b.params)],
        );
        if (same.rows[0]) return same.rows[0].id as string;
        const ins = await q.query(
          'INSERT INTO simulation.runs (created_by, kind, seed, params, result) VALUES (auth.uid(),$1,$2,$3,$4) RETURNING id',
          [b.kind, 0, JSON.stringify(b.params), JSON.stringify(result)],
        );
        await auditIn(q, {
          actorId: req.principal!.id,
          action: 'simulation.run',
          targetType: 'simulation_run',
          targetId: ins.rows[0].id,
          outcome: 'success',
          requestId: req.requestId,
          meta: { kind: b.kind },
        });
        return ins.rows[0].id as string;
      });
      res.json({ success: true, ...SIM_MARK, runId: id, saved: true, result });
    }),
  );

  /** Past events and storms that resemble a described scenario. Read-only; similarity is arithmetic on recorded fields. */
  r.post(
    '/match',
    requirePermission('intel.read', d.audit),
    wrap(async (req, res) => {
      const b = matchSchema.parse(req.body);
      const { events, storms } = await d.db.withContext({ kind: 'service' }, async q => ({
        events: (await q.query(PAST_EVENTS)).rows,
        storms: (
          await q.query(
            `SELECT properties->>'sid' AS sid, max(properties->>'name') AS name, min(observed_on)::text AS "startsOn", max(coalesce((properties->>'windNewDelhiKt')::float, (properties->>'windUsaKt')::float)) AS "windKt", round(min(ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(80.27, 13.08), 4326)::geography)) / 1000)::int AS "nearestKm" FROM hazard_records WHERE kind = 'cyclone_position' GROUP BY 1`,
          )
        ).rows,
      }));
      res.json({
        success: true,
        ...SIM_MARK,
        held: { events: events.length, storms: storms.length },
        events: matchEvents(b, events),
        storms: matchStorms(b, storms),
      });
    }),
  );
  /** The outcome of an exercise. It is stored with the simulations and changes no stock, incident or message. */
  r.post(
    '/decisions',
    wrap(async (req, res) => {
      const b = decision.parse(req.body);
      const id = await d.db.withContext(userCtx(req), async q => {
        const ins = await q.query(
          'INSERT INTO simulation.runs (created_by, kind, seed, params, result) VALUES (auth.uid(),$1,0,$2,$3) RETURNING id',
          ['exercise_decision', JSON.stringify(b), JSON.stringify({ exercise: true })],
        );
        await auditIn(q, {
          actorId: req.principal!.id,
          action: 'simulation.exercise_decision',
          targetType: 'simulation_run',
          targetId: ins.rows[0].id,
          outcome: 'success',
          requestId: req.requestId,
          meta: { preset: b.preset, units: b.units.length },
        });
        return ins.rows[0].id as string;
      });
      res.status(201).json({
        success: true,
        ...SIM_MARK,
        id,
        message: 'Recorded as an exercise. Nobody has been contacted and no stock has moved.',
      });
    }),
  );

  r.get(
    '/runs',
    wrap(async (req, res) => {
      const rows = await d.db.withContext(userCtx(req), q =>
        q.query(
          'SELECT id, kind, params, created_at AS "createdAt" FROM simulation.runs ORDER BY created_at DESC LIMIT 50',
        ),
      );
      res.json({ success: true, ...SIM_MARK, data: rows.rows });
    }),
  );
  return r;
}

export function eventRoutes(d: Deps, authenticateMw: import('express').RequestHandler): Router {
  const r = Router();
  // Public stream carries only deliberately public events (currently only the handshake).
  r.get('/public', (req, res) => {
    d.hub.open(req, res);
  });
  // Private stream: Authorization header only (no credentials in URLs); events filtered by jurisdiction.
  r.get('/private', authenticateMw, requireAuth, (req, res) => {
    d.hub.open(req, res, req.principal);
  });
  return r;
}
void HttpError;
