import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../auth/middleware.js';
import { auditIn } from '../audit.js';
import { HttpError, notFound, wrap } from '../errors.js';
import { assistSchema, briefSchema, runStructured, sanitizeUntrusted, SYSTEM_GUARD } from '../services/ai.js';
import { briefPrompt, collectFacts, evidenceSchema, EVIDENCE_SYSTEM, groundBrief, groundStatements, selectFacts } from '../services/evidence.js';
import { userMay } from '../auth/scope.js';
import { lat, lng, idParam, userCtx, uuid, type Deps } from './shared.js';
import { runScenario } from '../../simulation/twin.js';
import { scenarioSchema, SIMULATION_BANNER } from '../../shared/twin.js';
import { loadTwin } from '../services/twinData.js';

const DISCLAIMER = 'AI-generated draft for human review. Not verified, not an official instruction, not a prediction.';

export function aiRoutes(d: Deps): Router {
  const r = Router();
  r.use(requireAuth);
  r.get('/status', (_req, res) => { res.json({ success: true, provider: d.ai?.name ?? 'none', available: Boolean(d.ai), note: 'Core emergency workflows do not depend on AI.' }); });

  // Summarise the caller's own open incidents and the reports not yet in one. Citations are checked against what was actually supplied.
  r.post('/situation-brief', requirePermission('ai.use', d.audit), wrap(async (req, res) => {
    const { incidents, reports } = await d.db.withContext(userCtx(req), async q => ({
      incidents: (await q.query(`SELECT i.id, i.number::int, i.title, i.hazard_type, i.priority, i.status, i.location_text, (SELECT count(*)::int FROM reports r WHERE r.incident_id = i.id) AS reports, (SELECT u.note FROM incident_updates u WHERE u.incident_id = i.id AND u.note IS NOT NULL ORDER BY u.at DESC LIMIT 1) AS note
        FROM incidents i WHERE i.status <> 'closed' ORDER BY array_position(ARRAY['critical','high','medium','low'], i.priority), i.created_at DESC LIMIT 20`)).rows,
      reports: (await q.query(`SELECT id, hazard_type, reported_severity, description, location_text, status FROM reports WHERE status NOT IN ('dismissed','resolved') AND incident_id IS NULL AND duplicate_of IS NULL ORDER BY created_at DESC LIMIT 20`)).rows }));
    if (!incidents.length && !reports.length) return void res.json({ success: true, availability: 'no_data', reason: 'no_open_reports_in_scope', aiGenerated: false });
    const place = (x: any) => sanitizeUntrusted(x.location_text ?? 'coordinates only', 120);
    const records = [
      ...incidents.map((x: any) => ({ id: x.id as string, ref: `INC-${x.number}`, text: `incident | ${x.hazard_type} | priority ${x.priority} | ${x.status} | ${sanitizeUntrusted(x.title, 160)} | place: ${place(x)} | ${x.reports} citizen report(s) linked${x.note ? ` | latest note: ${sanitizeUntrusted(x.note, 300)}` : ''}` })),
      ...reports.map((x: any, i: number) => ({ id: x.id as string, ref: `REP-${i + 1}`, text: `unreviewed citizen report | ${x.hazard_type} | reported severity ${x.reported_severity} | ${x.status} | ${sanitizeUntrusted(x.description)} | place: ${place(x)}` }))];
    const ids = new Map(records.map(x => [x.ref, x.id]));
    const out = await runStructured(d.ai, d.config.ai.timeoutMs, { system: SYSTEM_GUARD, user: briefPrompt(records) }, briefSchema);
    await d.audit.record({ actorId: req.principal!.id, action: 'ai.situation_brief', outcome: out.status === 'ok' ? 'success' : 'failure', requestId: req.requestId, meta: { status: out.status, reports: ids.size } });
    if (out.status !== 'ok') return void res.status(503).json({ success: false, availability: 'unavailable', reason: out.reason, error: { code: 'ai_' + out.status, message: 'AI assistance is unavailable. Review reports directly.' } });
    // Drop any claim citing evidence that was not supplied; refuse to present uncited output.
    const g = groundBrief(out.data, records), items = g.items.map(i => ({ ...i, evidenceReportIds: i.evidenceReportIds.map(e => ids.get(e)!), refs: i.evidenceReportIds }));
    if (!items.length) return void res.status(502).json({ success: false, availability: 'unavailable', reason: 'no_claim_cited_supplied_evidence', error: { code: 'ai_invalid_output', message: 'AI output could not be tied to the supplied reports and was discarded.' } });
    res.json({ success: true, availability: 'available', aiGenerated: true, humanReviewRequired: true, official: false, disclaimer: DISCLAIMER,
      provider: out.provider, model: out.model, inputReportIds: [...ids.values()], summary: g.summary, items, removed: g.removed, notCovered: records.map(x => x.ref).filter(x => !items.some(i => i.refs.includes(x))), dataGaps: ['No live weather, gauge, or satellite sources are integrated.', ...out.data.dataGaps] });
  }));

  /** Question answering over facts that code retrieved. Statements without valid citations, or with numbers not in the cited facts, are removed. */
  r.post('/evidence', requirePermission('ai.use', d.audit), requirePermission('intel.read', d.audit), wrap(async (req, res) => {
    const b = z.object({ question: z.string().trim().min(3).max(400) }).strict().parse(req.body);
    const hydrology = await userMay(d.db, req.principal!.id, 'hydrology.validation.read', null);   // unapproved readings only for people already allowed to see them
    const facts = selectFacts(b.question, await d.db.withContext({ kind: 'service' }, q => collectFacts(q, hydrology)));
    const user = `Facts:\n${facts.map(f => `${f.id} [${f.topic}] ${f.text} (source: ${f.source})`).join('\n')}\n<untrusted_question>${sanitizeUntrusted(b.question, 400)}</untrusted_question>`;
    const out = await runStructured(d.ai, d.config.ai.timeoutMs, { system: EVIDENCE_SYSTEM, user }, evidenceSchema);
    await d.audit.record({ actorId: req.principal!.id, action: 'ai.evidence_question', outcome: out.status === 'ok' ? 'success' : 'failure', requestId: req.requestId, meta: { status: out.status } });
    if (out.status !== 'ok') return void res.status(503).json({ success: false, availability: 'unavailable', reason: out.reason, error: { code: 'ai_' + out.status, message: 'AI assistance is unavailable. Use the event, satellite and hydrology pages directly.' } });
    const g = groundStatements(out.data, facts);
    res.json({ success: true, aiGenerated: true, humanReviewRequired: true, official: false, disclaimer: DISCLAIMER, provider: out.provider, model: out.model,
      statements: g.kept, removed: g.removed, answered: g.kept.length > 0,
      notAnswerable: g.kept.length ? null : 'The information ResQNet holds does not answer this question.' });
  }));

  r.post('/report-assist/:id', requirePermission('ai.use', d.audit), wrap(async (req, res) => {
    const id = idParam(req);
    const row = await d.db.withContext(userCtx(req), q => q.query('SELECT id, hazard_type, reported_severity, description, location_text FROM reports WHERE id = $1', [id]));
    if (!row.rowCount) throw notFound('Report');
    const x = row.rows[0];
    const user = `<untrusted_report id="${x.id}" hazard="${x.hazard_type}">${sanitizeUntrusted(x.description, 1000)}</untrusted_report>\nReturn JSON: {"suggestedHazardType": one of the allowed hazard types, "summaryForTriager": string, "clarifyingQuestions": string[], "uncertainty": string}`;
    const out = await runStructured(d.ai, d.config.ai.timeoutMs, { system: SYSTEM_GUARD, user }, assistSchema);
    if (out.status !== 'ok') return void res.status(503).json({ success: false, availability: 'unavailable', reason: out.reason, error: { code: 'ai_' + out.status, message: 'AI assistance is unavailable. Triage manually.' } });
    // Advisory only: nothing is written, no status changes, no credibility score exists.
    res.json({ success: true, aiGenerated: true, humanReviewRequired: true, official: false, disclaimer: DISCLAIMER, provider: out.provider, model: out.model, suggestion: out.data });
  }));
  return r;
}

const routeBody = z.object({ origin: z.object({ lat, lng }), destinationFacilityId: uuid.optional(), destination: z.object({ lat, lng }).optional() }).strict()
  .refine(v => v.destinationFacilityId || v.destination, { message: 'destinationFacilityId or destination required' });

export function routingRoutes(d: Deps): Router {
  const r = Router();
  r.post('/route', wrap(async (req, res) => {
    const b = routeBody.parse(req.body);
    if (!d.routing) return void res.status(503).json({ success: false, availability: 'unavailable', reason: 'routing_provider_not_configured', routeAvailable: false, message: 'No route could be computed. Do not rely on this service for evacuation; follow official instructions or call 112.' });
    let dest = b.destination ?? null;
    if (b.destinationFacilityId) {
      const f = await d.db.withContext({ kind: 'anon' }, q => q.query('SELECT ST_Y(location) AS lat, ST_X(location) AS lng FROM public_facilities WHERE id = $1 AND location IS NOT NULL', [b.destinationFacilityId]));
      if (!f.rowCount) throw notFound('Verified facility with a location');
      dest = { lat: f.rows[0].lat, lng: f.rows[0].lng };
    }
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), d.config.routing.timeoutMs);
    let route;
    try { route = await d.routing.route([b.origin.lat, b.origin.lng], [dest!.lat, dest!.lng], ctl.signal); }
    catch { return void res.status(503).json({ success: false, availability: 'unavailable', reason: 'routing_provider_failed', routeAvailable: false, message: 'Routing service did not return a route. No substitute route is offered.' }); }
    finally { clearTimeout(t); }
    // Compare against verified, unexpired hazard boundaries that actually exist in the database.
    const hz = await d.db.withContext({ kind: 'anon' }, q => q.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE ST_Intersects(geom, ST_SetSRID(ST_GeomFromGeoJSON($1),4326)))::int AS hit
       FROM public_data_records WHERE record_type = 'hazard_boundary' AND verification = 'verified' AND geom IS NOT NULL AND expires_at IS NOT NULL AND expires_at > now()`, [JSON.stringify(route.geometry)]));
    const { total, hit } = hz.rows[0];
    const classification = hit > 0 ? 'intersects_known_hazard' : 'hazard_information_incomplete';
    res.json({
      success: true, availability: 'available', routeAvailable: true, classification,
      safe: false,   // never asserted: no route is labelled safe in this version
      hazardInformation: total === 0 ? { status: 'unavailable', reason: 'no_current_verified_hazard_boundaries' } : { status: 'partial', currentBoundariesChecked: total, intersections: hit },
      reviewedByOfficial: false,
      warning: classification === 'intersects_known_hazard'
        ? 'This route crosses a known hazard boundary. Do not use it.'
        : 'Ordinary navigation route. Road closures, flooding and other hazards may not be reflected. Follow official instructions.',
      provider: d.routing.name, distanceKm: Math.round(route.distanceM / 100) / 10, durationMin: Math.round(route.durationS / 60), geometry: route.geometry,
    });
  }));
  return r;
}

const simBody = z.object({ kind: z.literal('terrain_scenario'), params: scenarioSchema }).strict();

export function simulationRoutes(d: Deps): Router {
  const r = Router();
  r.use((_req, res, next) => { res.setHeader('X-ResQNet-Mode', 'simulation'); next(); });
  r.use((req, res, next) => d.config.simulationEnabled ? next() : void res.status(404).json({ success: false, error: { code: 'simulation_disabled', message: 'Simulation is disabled on this deployment' } }));
  r.use(requireAuth, requirePermission('simulation.access', d.audit));

  r.post('/run', wrap(async (req, res) => {
    const b = simBody.parse(req.body);
    const twin = await loadTwin();
    if (!twin) return void res.status(503).json({ success: false, availability: 'unavailable', reason: 'terrain_not_installed', error: { code: 'terrain_not_installed', message: 'The terrain and map layers are not installed on this server.' } });
    const result = runScenario(twin, b.params);
    const id = await d.db.withContext(userCtx(req), async q => {
      const ins = await q.query('INSERT INTO simulation.runs (created_by, kind, seed, params, result) VALUES (auth.uid(),$1,$2,$3,$4) RETURNING id', [b.kind, 0, JSON.stringify(b.params), JSON.stringify(result)]);
      await auditIn(q, { actorId: req.principal!.id, action: 'simulation.run', targetType: 'simulation_run', targetId: ins.rows[0].id, outcome: 'success', requestId: req.requestId, meta: { kind: b.kind } });
      return ins.rows[0].id as string;
    });
    res.json({ success: true, mode: 'simulation', isSimulation: true, runId: id, banner: SIMULATION_BANNER, result });
  }));

  r.get('/runs', wrap(async (req, res) => {
    const rows = await d.db.withContext(userCtx(req), q => q.query('SELECT id, kind, params, created_at AS "createdAt" FROM simulation.runs ORDER BY created_at DESC LIMIT 50'));
    res.json({ success: true, mode: 'simulation', data: rows.rows });
  }));
  return r;
}

export function eventRoutes(d: Deps, authenticateMw: import('express').RequestHandler): Router {
  const r = Router();
  // Public stream carries only deliberately public events (currently only the handshake).
  r.get('/public', (req, res) => { d.hub.open(req, res); });
  // Private stream: Authorization header only (no credentials in URLs); events filtered by jurisdiction.
  r.get('/private', authenticateMw, requireAuth, (req, res) => { d.hub.open(req, res, req.principal); });
  return r;
}
void HttpError;
