"""Research experiment: how well can a missing stretch of an hourly river-level record be reconstructed?

ml_river_level.py <river.csv> <out.json>     (run in the resqnet-science image)
This is NOT flood prediction: it uses readings from after the gap as well as before it. No flood labels exist for these gauges,
so no flood classifier is trained. Results stay in this file; nothing is written back to the observations.

Leakage controls: training gaps end before the first test hour with a 30-day buffer; interval widths come from a separate
calibration period; a second test holds out one whole gauge at a time.
"""
import csv, json, sys, datetime as dt
from collections import defaultdict
import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import RidgeCV
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

rng = np.random.default_rng(20261224); CTX = [1, 2, 3, 6, 12, 24]; GAPS = [6, 24, 72]; PER = 1500
H = lambda s: int((dt.datetime.fromisoformat(s) - dt.datetime(2020, 1, 1)).total_seconds() // 3600)
CAL_FROM, TEST_FROM, BUF = H('2025-01-01T00:00'), H('2025-07-01T00:00'), 30 * 24

series = defaultdict(dict)
for r in csv.DictReader(open(sys.argv[1], encoding='utf8')):
    if r['t'].endswith(':00'): series[r['name']][H(r['t'])] = float(r['value'])

def samples(name, lo, hi, gap, n):
    """Artificial gaps placed only where the true readings exist, with full context on both sides."""
    s = series[name]; X, y, base, last, span = [], [], [], [], []
    starts = np.array([t for t in s if lo <= t - 24 and t + gap + 24 < hi]); rng.shuffle(starts)
    for t0 in starts:
        a, b = t0 - 1, t0 + gap                       # last reading before and first reading after the gap
        k = int(rng.integers(0, gap)); t = t0 + k
        need = [a - c + 1 for c in CTX] + [b + c - 1 for c in CTX] + [t]
        if any(q not in s for q in need): continue
        A, B, f = s[a], s[b], (t - a) / (b - a); lin = A + (B - A) * f
        X.append([s[a - c + 1] - lin for c in CTX] + [s[b + c - 1] - lin for c in CTX] + [f, gap]); y.append(s[t] - lin); base.append(lin); last.append(A - lin)
        w = [s[q] for q in range(t0 - 24, b + 24) if q in s]; span.append(max(w) - min(w))
        if len(y) >= n: break
    return np.array(X), np.array(y), np.array(last), np.array(span)

def cat(parts): return [np.concatenate(z) for z in zip(*[p for p in parts if len(p[1])])]
def metrics(e, span):
    a = np.abs(e); moving = span > 0.5
    return {'n': len(e), 'maeM': round(float(a.mean()), 4), 'medianAbsErrorM': round(float(np.median(a)), 4), 'rmseM': round(float(np.sqrt((e ** 2).mean())), 4), 'p95AbsErrorM': round(float(np.percentile(a, 95)), 3),
            'maeWhenLevelMovedOver50cm': round(float(a[moving].mean()), 4) if moving.sum() >= 30 else None, 'nMoved': int(moving.sum())}
def models(): return {'ridge': make_pipeline(StandardScaler(), RidgeCV(np.logspace(-3, 3, 13))), 'gradientBoosting': HistGradientBoostingRegressor(loss='absolute_error', max_iter=300, learning_rate=0.05, min_samples_leaf=40, random_state=0)}
def evaluate(tr, ca, te):
    out = {'carryLastReadingForward': metrics(te[1] - te[2], te[3]), 'straightLine': metrics(te[1], te[3])}
    q = float(np.quantile(np.abs(ca[1]), 0.9)); out['straightLine']['interval90'] = {'halfWidthM': round(q, 3), 'coverageOnTest': round(float((np.abs(te[1]) <= q).mean()), 3)}
    for k, m in models().items():
        m.fit(tr[0], tr[1]); e = te[1] - m.predict(te[0]); out[k] = metrics(e, te[3])
        q = float(np.quantile(np.abs(ca[1] - m.predict(ca[0])), 0.9)); out[k]['interval90'] = {'halfWidthM': round(q, 3), 'coverageOnTest': round(float((np.abs(e) <= q).mean()), 3)}
    return out

names = sorted(series); END = 10 ** 9; res = {'laterPeriod': {}, 'unseenGauge': {}}
for g in GAPS:
    tr = {n: samples(n, 0, CAL_FROM - BUF, g, PER) for n in names}; ca = {n: samples(n, CAL_FROM, TEST_FROM - BUF, g, PER // 2) for n in names}; te = {n: samples(n, TEST_FROM, END, g, PER // 2) for n in names}
    res['laterPeriod'][f'{g}h'] = {'all': evaluate(cat(tr.values()), cat(ca.values()), cat(te.values())), 'byGauge': {n: {k: v['maeM'] for k, v in evaluate(cat(tr.values()), cat(ca.values()), te[n]).items()} for n in names if len(te[n][1]) >= 50}}
    res['unseenGauge'][f'{g}h'] = {n: {k: v['maeM'] for k, v in evaluate(cat([tr[m] for m in names if m != n]), cat([ca[m] for m in names if m != n]), te[n]).items()} for n in names if len(te[n][1]) >= 50}
res['data'] = {n: {'hourlyReadings': len(series[n]), 'levelRangeM': [min(series[n].values()), max(series[n].values())]} for n in names}
res['design'] = {'task': 'reconstruct one hidden hour inside an artificial gap', 'trainBefore': '2024-12-02', 'calibration': '2025-01-01 to 2025-06-01', 'test': '2025-07-01 onwards', 'seed': 20261224, 'inputsAreUnverified': True}
json.dump(res, open(sys.argv[2], 'w'), indent=1); print(json.dumps(res)[:6000])
