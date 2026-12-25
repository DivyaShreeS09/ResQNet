import { afterEach, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const none = { getItem: () => null, setItem: () => {} };
  Object.assign(globalThis, { window: globalThis, localStorage: none, document: { documentElement: {} } });
});
import { api } from '../../src/lib/api';

afterEach(() => vi.unstubAllGlobals());
const answers = (...status: number[]) => {
  const f = vi.fn(async () => new Response('{"ok":1}', { status: status.shift() ?? 502 }));
  vi.stubGlobal('fetch', f);
  return f;
};

it('reads once more after a 502, and no more than once', async () => {
  answers(502, 200);
  expect(await api('/x', { auth: false })).toEqual({ ok: 1 });
  const f = answers(502, 502, 200);
  await expect(api('/x', { auth: false })).rejects.toMatchObject({ status: 502 });
  expect(f).toHaveBeenCalledTimes(2);
});
it('never sends a change twice', async () => {
  const f = answers(502, 200);
  await expect(api('/x', { method: 'POST', body: {}, auth: false })).rejects.toMatchObject({ status: 502 });
  expect(f).toHaveBeenCalledTimes(1);
});
