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

it('reads again after a 502, at most twice, and then says so', async () => {
  vi.useFakeTimers();
  const wait = async <T>(p: Promise<T>) => {
    const seen = p.then(
      v => ({ v }),
      e => ({ e }),
    );
    await vi.advanceTimersByTimeAsync(5000);
    return seen;
  };
  answers(502, 200);
  expect(await wait(api('/x', { auth: false }))).toEqual({ v: { ok: 1 } });
  const f = answers(502, 502, 502, 200);
  expect(await wait(api('/x', { auth: false }))).toMatchObject({ e: { status: 502 } });
  expect(f).toHaveBeenCalledTimes(3);
  vi.useRealTimers();
});
it('asks once when two parts of a page want the same thing', async () => {
  const f = answers(200);
  await Promise.all([api('/y', { auth: false }), api('/y', { auth: false })]);
  expect(f).toHaveBeenCalledTimes(1);
});
it('never sends a change twice', async () => {
  const f = answers(502, 200);
  await expect(api('/x', { method: 'POST', body: {}, auth: false })).rejects.toMatchObject({ status: 502 });
  expect(f).toHaveBeenCalledTimes(1);
});
