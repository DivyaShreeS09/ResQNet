import path from 'node:path';
import { parentPort, Worker, workerData } from 'node:worker_threads';
import type { z } from 'zod';
import type { cascadeSchema } from '../../shared/cascade.js';
import type { scenarioSchema, studioSchema } from '../../shared/simulation.js';
import { runCascade } from '../../simulation/cascade.js';
import { runScenario } from '../../simulation/scenario.js';
import { runStudio, virtualSensors } from '../../simulation/studio.js';
import { loadTwin } from './twinData.js';

export type Job =
  | { kind: 'terrain_scenario'; params: z.infer<typeof scenarioSchema> }
  | { kind: 'studio'; params: z.infer<typeof studioSchema> }
  | { kind: 'cascade'; params: z.infer<typeof cascadeSchema>; sites: any[] };

/** Null when the terrain is not installed. */
async function calculate(j: Job): Promise<object | null> {
  const twin = await loadTwin();
  if (!twin) return null;
  if (j.kind === 'terrain_scenario') return runScenario(twin, j.params);
  if (j.kind === 'cascade') return runCascade({ ...twin, sites: j.sites }, j.params);
  return { ...runStudio(twin, j.params), sensors: virtualSensors(twin, j.params) };
}

/** The other side: this file, built on its own and started as a second thread. */
if (workerData === 'simulate')
  parentPort!.on('message', ({ id, job }: { id: number; job: Job }) =>
    calculate(job).then(
      result => parentPort!.postMessage({ id, result }),
      e => parentPort!.postMessage({ id, error: (e as Error).message }),
    ),
  );

let worker: Worker | null = null,
  next = 0;
const waiting = new Map<number, { ok: (r: object | null) => void; bad: (e: Error) => void }>();
function send(job: Job): Promise<object | null> {
  if (!worker) {
    const w = (worker = new Worker(path.join(path.dirname(process.argv[1]), 'simulate.cjs'), {
      workerData: 'simulate',
    }));
    w.unref();
    w.on('message', (m: { id: number; result: object | null; error?: string }) => {
      const x = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) x?.bad(new Error(m.error));
      else x?.ok(m.result);
    });
    const lost = () => {
      if (worker !== w) return;
      worker = null;
      for (const x of waiting.values()) x.bad(new Error('The calculation stopped'));
      waiting.clear();
    };
    w.on('error', lost);
    w.on('exit', lost);
  }
  return new Promise((ok, bad) => {
    waiting.set(++next, { ok, bad });
    worker!.postMessage({ id: next, job });
  });
}

const recent = new Map<string, Promise<object | null>>();
/**
 * Runs a simulation on a second thread: on a small host one run takes seconds, and the server must keep answering meanwhile.
 * The same input always gives the same result, so the last few are kept.
 */
export function simulate(job: Job): Promise<object | null> {
  const key = JSON.stringify(job);
  let r = recent.get(key);
  if (!r) {
    r = process.argv[1]?.endsWith('server.cjs') ? send(job) : calculate(job); // tests and `npm run dev` have no bundle to start
    recent.set(key, r);
    r.then(
      x => x || recent.delete(key),
      () => recent.delete(key),
    );
    if (recent.size > 8) recent.delete(recent.keys().next().value!);
  }
  return r;
}
