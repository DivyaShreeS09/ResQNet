/** Second, separate calculation of the published test results, straight from the raw files and without the study's code or libraries.
 *  Usage: node scripts/science/forecast/5_check.mjs <forecast folder> <forecast2 folder> */
import fs from 'node:fs';
const [F, D] = process.argv.slice(2),
  SPLIT = '2025-10-01',
  read = p => JSON.parse(fs.readFileSync(p));
const AIR = { IN020040900: 'VOMM', IN020031700: 'VOCB', IN020081700: 'VOMD', IN020130700: 'VOTR' };
const day = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const num = v => (v === undefined || v === null || v === '' || v === 'M' ? null : +v);
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const quantile = (a, q) => {
  const s = [...a].sort((x, y) => x - y),
    p = (s.length - 1) * q,
    i = Math.floor(p);
  return s[i] + (p - i) * ((s[i + 1] ?? s[i]) - s[i]);
};
function solve(A, b) {
  const n = b.length,
    M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++)
      if (r !== i) {
        const f = M[r][i] / M[i][i];
        for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c];
      }
  }
  return M.map((r, i) => r[n] / r[i]);
}
/** Logistic regression on standardised columns with a small penalty, by Newton steps. */
function logistic(X, y) {
  const k = X[0].length,
    mu = [...Array(k)].map((_, j) => mean(X.map(r => r[j]))),
    sd = mu.map((m, j) => Math.sqrt(mean(X.map(r => (r[j] - m) ** 2))) || 1),
    Z = X.map(r => [1, ...r.map((v, j) => (v - mu[j]) / sd[j])]);
  let w = Array(k + 1).fill(0);
  const P = (z, w) => 1 / (1 + Math.exp(-z.reduce((s, v, j) => s + v * w[j], 0)));
  for (let it = 0; it < 40; it++) {
    const g = w.map((v, j) => (j ? v : 0)),
      H = w.map((_, j) => w.map((_, l) => (j === l && j ? 1 : 0)));
    Z.forEach((z, i) => {
      const p = P(z, w);
      z.forEach((v, j) => {
        g[j] += 0.1 * (p - y[i]) * v;
        z.forEach((u, l) => (H[j][l] += 0.1 * p * (1 - p) * v * u));
      });
    });
    const s = solve(H, g);
    w = w.map((v, j) => v - s[j]);
    if (Math.max(...s.map(Math.abs)) < 1e-8) break;
  }
  return r => P([1, ...r.map((v, j) => (v - mu[j]) / sd[j])], w);
}
function ridge(X, y, a = 20) {
  const k = X[0].length,
    mu = [...Array(k)].map((_, j) => mean(X.map(r => r[j]))),
    my = mean(y),
    A = mu.map((_, j) =>
      mu.map((_, l) => X.reduce((s, r) => s + (r[j] - mu[j]) * (r[l] - mu[l]), 0) + (j === l ? a : 0)),
    ),
    w = solve(
      A,
      mu.map((_, j) => X.reduce((s, r, i) => s + (r[j] - mu[j]) * (y[i] - my), 0)),
    );
  return r => my + r.reduce((s, v, j) => s + (v - mu[j]) * w[j], 0);
}
const count = (p, y) => {
  const n = (a, b) => p.filter((v, i) => v === a && y[i] === b).length;
  return { caught: n(true, true), missed: n(false, true), false: n(true, false) };
};
const csi = (p, y) => {
  let t = 0,
    o = 0;
  for (let i = 0; i < p.length; i++) {
    if (p[i] && y[i]) t++;
    if (p[i] || y[i]) o++;
  }
  return o ? +(t / o).toFixed(3) : 0;
};
const top = (grid, f) => grid.reduce((b, z) => (f(z) > b[1] ? [z, f(z)] : b), [grid[0], f(grid[0])])[0];
const season = d => {
  const x =
    (2 * Math.PI * Math.round((Date.parse(d) - Date.parse(`${d.slice(0, 4)}-01-01`)) / 864e5 + 1)) / 365;
  return [Math.sin(x), Math.cos(x), Math.sin(2 * x), Math.cos(2 * x)];
};

const cpc = read(`${D}/cpc.json`),
  hot = {};
for (const [id, a] of Object.entries(AIR)) {
  const by = {};
  const [head, ...L] = fs.readFileSync(`${D}/metar-${a}.csv`, 'utf8').trim().split(/\r?\n/),
    h = head.split(','),
    v = h.indexOf('valid'),
    t = h.indexOf('tmpf');
  for (const l of L) {
    const c = l.split(','),
      T = num(c[t]);
    if (T === null) continue;
    const at = new Date(Date.parse(`${c[v].replace(' ', 'T')}Z`) + 5.5 * 36e5).toISOString();
    (by[at.slice(0, 10)] ??= []).push([+at.slice(11, 13), (T - 32) / 1.8]);
  }
  hot[id] = Object.fromEntries(
    Object.entries(by)
      .filter(([, x]) => new Set(x.map(q => q[0]).filter(q => q >= 10 && q <= 17)).size >= 6)
      .map(([d, x]) => [d, Math.max(...x.map(q => q[1]))]),
  );
}
const rows = [],
  M = ['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless'];
for (const id of Object.keys(cpc)) {
  const h = read(`${D}/mm-${id}.json`).hourly,
    b = read(`${F}/fc-${id}.json`).hourly,
    off = b.time.indexOf(h.time[0]);
  hot[id] ??= Object.fromEntries(
    read(`${F}/obs-${id}.json`)
      .map(o => [o.DATE, num(o.TMAX)])
      .filter(o => o[1]),
  );
  const part = (a, k, z) => {
    const v = a?.slice(k, z);
    return v?.length === z - k && !v.includes(null) ? v : null;
  };
  h.time.forEach((t, k) => {
    if (k < 24 || !t.endsWith('T00:00') || k + 24 > h.time.length) return;
    const sum = v =>
        v &&
        Math.max(
          0,
          v.reduce((x, y) => x + y, 0),
        ),
      max = v => v && Math.max(...v),
      rain = m => sum(part(h[`precipitation_previous_day1_${m}`], k - 15, k + 9)),
      heat = m => max(part(h[`temperature_2m_previous_day1_${m}`], k, k + 24)),
      best = sum(part(b.precipitation_previous_day1, k + off - 15, k + off + 9));
    rows.push({
      id,
      d: t.slice(0, 10),
      gfs: rain(M[1]),
      all: rain(M[0]) !== null && best !== null,
      hot: heat(M[1]),
    });
  });
}
const shift = [-1, 0, 1]
  .map(s => {
    const a = rows
        .filter(r => r.d < SPLIT && r.gfs !== null)
        .map(r => [Math.sqrt(cpc[r.id][day(r.d, s)] ?? 0), Math.sqrt(r.gfs)]),
      x = mean(a.map(q => q[0])),
      y = mean(a.map(q => q[1])),
      v = f => mean(a.map(f));
    return [
      v(q => (q[0] - x) * (q[1] - y)) / Math.sqrt(v(q => (q[0] - x) ** 2) * v(q => (q[1] - y) ** 2)),
      s,
    ];
  })
  .sort((a, b) => b[0] - a[0])[0][1];
const R = rows
  .map(r => ({ ...r, mm: cpc[r.id][day(r.d, shift)] ?? null, x: [Math.sqrt(r.gfs ?? 0), ...season(r.d)] }))
  .filter(r => r.all && r.gfs !== null && r.mm !== null);
const tr = R.filter(r => r.d < SPLIT),
  te = R.filter(r => r.d >= SPLIT),
  wet = r => r.mm >= 64.5,
  held = Array(tr.length);
for (const m of new Set(tr.map(r => r.d.slice(0, 7)))) {
  const a = tr.filter(r => r.d.slice(0, 7) !== m),
    f = logistic(
      a.map(r => r.x),
      a.map(r => +wet(r)),
    );
  tr.forEach((r, i) => r.d.startsWith(m) && (held[i] = f(r.x)));
}
const grid = [...Array(60)].map((_, i) => quantile(held, 0.5 + (0.499 * i) / 59)),
  line = top(grid, z =>
    csi(
      held.map(p => p >= z),
      tr.map(wet),
    ),
  ),
  model = logistic(
    tr.map(r => r.x),
    tr.map(r => +wet(r)),
  );
console.log(
  'Rain of 64.5 mm or more, one day ahead:',
  count(
    te.map(r => model(r.x) >= line),
    te.map(wet),
  ),
  'line',
  line.toFixed(3),
  'days',
  te.length,
);

const err = [],
  last = [];
for (const id of Object.keys(cpc)) {
  const own = rows.filter(r => r.id === id && r.hot !== null && hot[id][r.d] !== undefined),
    a = rows.filter(r => r.id === id && r.d < SPLIT && hot[id][r.d] !== undefined);
  const S = a.map(r => [1, ...season(r.d)]),
    c = solve(
      S[0].map((_, j) => S[0].map((_, l) => S.reduce((s, r) => s + r[j] * r[l], 0))),
      S[0].map((_, j) => S.reduce((s, r, i) => s + r[j] * hot[id][a[i].d], 0)),
    ),
    usual = d => [1, ...season(d)].reduce((s, v, j) => s + v * c[j], 0),
    x = r => [r.hot - usual(r.d), ...(AIR[id] ? [hot[id][day(r.d, -2)] - usual(r.d)] : [])],
    ok = own.filter(r => x(r).every(Number.isFinite)),
    fit = ok.filter(r => r.d < SPLIT);
  if (fit.length < 60) continue;
  const f = ridge(
    fit.map(x),
    fit.map(r => hot[id][r.d] - usual(r.d)),
  );
  for (const r of ok)
    if (r.d >= SPLIT && hot[id][day(r.d, -2)] !== undefined) {
      err.push(Math.abs(f(x(r)) + usual(r.d) - hot[id][r.d]));
      last.push(Math.abs(hot[id][day(r.d, -2)] - hot[id][r.d]));
    }
}
console.log(
  `Highest temperature, one day ahead: average error ${mean(err).toFixed(2)} °C; "same as the last known day" ${mean(last).toFixed(2)} °C; days ${err.length}`,
);
