// Highest temperature: does taking off a station's own recent errors help? node 12_recent_error.mjs [out.json]
// Settings chosen on the test days before CUT, judged on the days from CUT on. A measurement counts as known three days after its day.
import fs from 'node:fs';
const { rows } = JSON.parse(fs.readFileSync('docs/evaluation/temperature-daily.json', 'utf8')),
  CUT = '2026-05-01',
  DELAY = 3,
  day = d => Date.parse(d) / 864e5,
  mean = a => a.reduce((x, y) => x + y, 0) / a.length,
  by = {};
for (const [lead, station, d, f, m] of rows) ((by[lead] ??= {})[station] ??= []).push({ d, n: day(d), f, m });
const off = (x, all, lead, days, prior) => {
    const issued = x.n - lead,
      e = all.filter(y => y.n <= issued - DELAY && y.n > issued - DELAY - days).map(y => y.f - y.m);
    return e.length < 5 ? 0 : e.reduce((a, b) => a + b, 0) / (e.length + prior);
  },
  run = (lead, days, prior) =>
    Object.values(by[lead]).flatMap(a =>
      a.map(x => ({ ...x, c: x.f - (days ? off(x, a, lead, days, prior) : 0) })),
    ),
  mae = r => mean(r.map(x => Math.abs(x.c - x.m))),
  before = r => r.filter(x => x.d < CUT),
  after = r => r.filter(x => x.d >= CUT);
/** 90% range of the gain, drawing whole blocks of ten days for all stations together. */
function range(r) {
  const g = {};
  for (const x of r) (g[Math.floor(x.n / 10)] ??= []).push(Math.abs(x.f - x.m) - Math.abs(x.c - x.m));
  const k = Object.values(g).map(a => [a.reduce((x, y) => x + y, 0), a.length]),
    o = [];
  let s = 1;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 1000; i++) {
    let a = 0,
      b = 0;
    for (let j = 0; j < k.length; j++) {
      const q = k[Math.floor(rnd() * k.length)];
      a += q[0];
      b += q[1];
    }
    o.push(a / b);
  }
  o.sort((a, b) => a - b);
  return [o[50], o[950]].map(v => +v.toFixed(3));
}
const LEADS = Object.keys(by).map(Number),
  tries = [10, 15, 20, 30, 45, 60, 90].flatMap(days => [0, 5, 10, 20].map(prior => ({ days, prior }))),
  best = tries
    .map(s => ({ ...s, mae: mean(LEADS.map(l => mae(before(run(l, s.days, s.prior))))) }))
    .sort((a, b) => a.mae - b.mae)[0],
  out = {
    chosenOn: `days before ${CUT}`,
    judgedOn: `days from ${CUT} on`,
    delayDays: DELAY,
    chosen: { days: best.days, prior: best.prior },
    leads: Object.fromEntries(
      LEADS.map(l => {
        const r = after(run(l, best.days, best.prior)),
          raw = after(run(l, 0));
        return [
          l,
          {
            days: r.length,
            before: +mae(raw).toFixed(3),
            after: +mae(r).toFixed(3),
            gain90: range(r),
            biasBefore: +mean(raw.map(x => x.f - x.m)).toFixed(2),
            biasAfter: +mean(r.map(x => x.c - x.m)).toFixed(2),
          },
        ];
      }),
    ),
  };
console.log(JSON.stringify(out, null, 1));
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1) + '\n');
