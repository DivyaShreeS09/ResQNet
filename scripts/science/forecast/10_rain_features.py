"""Do neighbouring places, neighbouring days, terrain or another method make the heavy rain chance better?

Same forecasts, judge (NOAA CPC gauge map) and split as 6_three_models.py. Every candidate is compared by average
precision on the fitting months only, one month held out at a time. The best of each lead time is then read once on the
test days, beside the chance in use and four simple baselines. The test days had been seen by earlier studies.
docker run --rm -v <forecast2>:/d -v <forecast>:/f -v <repo>/scripts/science/forecast:/s resqnet-science python /s/10_rain_features.py <days ahead>"""
import json,sys,datetime as dt
import numpy as np,warnings; warnings.filterwarnings('ignore')
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import average_precision_score as AP
D=dt.date.fromisoformat; M=['ecmwf_ifs025','gfs_seamless','icon_seamless']; SPLIT='2025-10-01'; HEAVY=64.5; L=int(sys.argv[1])
cpc=json.load(open('/d/cpc.json')); st=json.load(open('/f/stations.json')); go=lambda x,n:(D(x)+dt.timedelta(days=n)).isoformat()
at={}
for i in cpc:
    j=json.load(open(f'/d/mm-{i}.json')); h=j['hourly']
    at[i]=(j['latitude'],j['longitude'],j.get('elevation',0),{})
    for k,t in enumerate(h['time']):
        if k<24 or not t.endswith('T00:00') or k+24>len(h['time']): continue
        v=[h[f'precipitation_previous_day{L}_{m}'][k-15:k+9] for m in M]; v=[sum(x) if None not in x else np.nan for x in v]
        if np.isnan(v[2]): v[2]=np.nanmean(v[:2])
        if not np.isnan(v).any(): at[i][3][t[:10]]=np.sqrt(np.maximum(v,0))
ids=list(at); km=lambda a,b:111*np.hypot(a[0]-b[0],(a[1]-b[1])*.98)
near={i:sorted((j for j in ids if j!=i),key=lambda j:km(at[i],at[j]))[:3] for i in ids}
R=[(i,d) for i in ids for d in sorted(at[i][3])]
def raw(shift): return np.array([np.nan if (v:=cpc[i].get(go(d,shift))) is None else v for i,d in R])
g=np.array([at[i][3][d][1] for i,d in R]); z=np.array([d<SPLIT for _,d in R])
def corr(s): c=raw(s); k=z&~np.isnan(c); return np.corrcoef(np.sqrt(c[k]),g[k])[0,1]
shift=max((-1,0,1),key=corr); C=raw(shift); before=raw(shift-L)
def one(i,d): return at[i][3].get(d)
rows=[]
for i,d in R:
    s=at[i][3][d]; n=(D(d)-D(d[:4]+'-01-01')).days+1; a=2*np.pi*n/365; se=[np.sin(a),np.cos(a),np.sin(2*a),np.cos(2*a)]
    o=[x for j in near[i] if (x:=one(j,d)) is not None] or [s]; o=np.array(o)
    p=[x for q in (-1,1) if (x:=one(i,go(d,q))) is not None] or [s]; p=np.array(p)
    rows.append(dict(use=[s.mean(),s.max(),*se],spread=[s.min(),s.std()],near=[o.mean(),o.max()],days=[p.mean(),p.max()],land=[at[i][0],at[i][1],np.sqrt(max(at[i][2],0))]))
ok=~np.isnan(C); y=(C>=HEAVY)[ok]; Dy=np.array([d for _,d in R])[ok]; mo=np.array([d[:7] for d in Dy]); tr=Dy<SPLIT; te=~tr
F=lambda *k:np.array([sum((r[x] for x in k),[]) for r in rows])[ok]
lr=lambda c:lambda:make_pipeline(StandardScaler(),LogisticRegression(C=c,max_iter=5000)); hb=lambda:HistGradientBoostingClassifier(max_depth=3,learning_rate=.05,max_iter=120,random_state=1)
cand={'in use':(F('use'),lr(1)),'+spread':(F('use','spread'),lr(.1)),'+neighbours':(F('use','near'),lr(.1)),'+days beside':(F('use','days'),lr(.1)),'+terrain':(F('use','land'),lr(.1)),'+all':(F('use','spread','near','days','land'),lr(.1)),'boosted trees, all':(F('use','spread','near','days','land'),hb)}
def cv(X,mk):
    o=np.zeros(tr.sum()); a,b,t=X[tr],mo[tr],y[tr]
    for m in np.unique(b): o[b==m]=mk().fit(a[b!=m],t[b!=m]).predict_proba(a[b==m])[:,1]
    return o
O={k:cv(*v) for k,v in cand.items()}; S={k:round(float(AP(y[tr],o)),3) for k,o in O.items()}; best=max(S,key=S.get)
T=y[te]; r3=lambda v:round(float(v),3)
def show(w,n=int(T.sum())): tp=int((w&T).sum()); fp=int((w&~T).sum()); return dict(caught=tp,missed=n-tp,falseAlarms=fp,precision=r3(tp/max(1,tp+fp)),recall=r3(tp/n),f1=r3(2*tp/max(1,2*tp+fp+n-tp)),falseAlarmRatio=r3(fp/max(1,tp+fp)))
P={k:cand[k][1]().fit(cand[k][0][tr],y[tr]).predict_proba(cand[k][0][te])[:,1] for k in dict.fromkeys(['in use',best])}
sq=F('use')[te]; allm=np.array([at[i][3][d] for i,d in R])[ok][te]
clim=np.array([y[tr&(np.array([d[5:7] for d in Dy])==d[5:7])].mean() for d in Dy[te]]); bf=before[ok][te]
base={'rain forecast of NOAA alone, 64.5 mm':show(allm[:,1]**2>=HEAVY),'average of three models, 64.5 mm':show(allm.mean(1)**2>=HEAVY),f'heavy rain {L} day(s) before repeated':show(np.nan_to_num(bf)>=HEAVY)}
blk=np.array([d[:7]+str(min(2,(int(d[8:])-1)//10)) for d in Dy[te]]); u=np.unique(blk); ix=[np.where(blk==b)[0] for b in u]; rng=np.random.default_rng(1)
dr=[k for _ in range(400) if T[k:=np.concatenate([ix[q] for q in rng.integers(0,len(u),len(u))])].any()]; q=lambda f:[r3(np.percentile([f(k) for k in dr],p)) for p in (5,95)]
out=dict(daysAhead=L,testDays=int(te.sum()),heavy=int(T.sum()),fittingHeavy=int(y[tr].sum()),fittingScore=S,chosen=best,averagePrecision={**{k:r3(AP(T,p)) for k,p in P.items()},'season average':r3(AP(T,clim)),'last measured rain':r3(AP(T,np.nan_to_num(bf)))},brierSkill={k:r3(1-((p-T)**2).mean()/((clim-T)**2).mean()) for k,p in P.items()},
  gainOfChosen90=q(lambda k:AP(T[k],P[best][k])-AP(T[k],P['in use'][k])),inUse={'20%':show(P['in use']>=.2),'5%':show(P['in use']>=.05)},baselines=base)
print(json.dumps(out))
