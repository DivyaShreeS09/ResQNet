"""How good are the forecasts ResQNet shows? Writes src/shared/forecast-skill.json.  forecast_skill.py <folder filled by forecast_data.mjs> <out.json>

Weather.
Forecast: Open-Meteo previous model runs, made 1 to 7 days earlier. Truth: NOAA GHCN-Daily gauges and thermometers.
An Indian rain day ends at 08:30, so forecast hours 09:00 (day before) to 08:00 are added up.
Rain readings are sparse, so the chance model is judged by leaving out one two-month block of time after another, with 7 days cut off around it.
The heat correction of each station is learned before October 2025 and judged on later days only.

Rivers. Truth: flood events at Central Water Commission gauges, INDOFLOODS (CC BY 4.0). Signal: modelled flow (GloFAS) above a line.
For each gauge the line that worked best in 2003-2011 is chosen from its own past, then judged on 2012 to May 2020 only.
This tests the model's picture of past days, so real river forecasts can only be worse."""
import json,sys,glob,os,csv,datetime as dt
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import HistGradientBoostingClassifier
D=sys.argv[1]; L=[1,2,3,5,7]; HEAVY=64.5; SPLIT='2025-10-01'; day_=dt.date.fromisoformat
st={s['id']:s for s in json.load(open(f'{D}/stations.json'))}; R=[]; T=[]; used={}
def num(v):
    try: return float(v)
    except (TypeError,ValueError): return None
for f in sorted(glob.glob(f'{D}/fc-*.json')):
    i=os.path.basename(f)[3:-5]; s=st[i]
    if 'BANGALORE' in s['name'] or 'THIRU' in s['name']: continue   # outside Tamil Nadu
    h=json.load(open(f))['hourly']; at={x[:10]:k for k,x in enumerate(h['time']) if x.endswith('T00:00')}; used[i]=s
    for o in json.load(open(f'{D}/obs-{i}.json')):
        k=at.get(o['DATE'])
        if k is None or k<24: continue
        p,m=num(o.get('PRCP')),num(o.get('TMAX'))
        for d in L:
            if p is not None:
                v=h[f'precipitation_previous_day{d}'][k-15:k+9]
                if len(v)==24 and None not in v: R.append((i,o['DATE'],d,sum(v),p))
            if m is not None:
                v=h[f'temperature_2m_previous_day{d}'][k:k+24]
                if len(v)==24 and None not in v: T.append((i,o['DATE'],d,max(v),m))
def score(fc,ob): return dict(hits=int((fc&ob).sum()),missed=int((~fc&ob).sum()),falseAlarms=int((fc&~ob).sum()))
cols=lambda Q:(np.array([x[0] for x in Q]),np.array([x[1] for x in Q]),np.array([x[2] for x in Q]),np.array([x[3] for x in Q]),np.array([x[4] for x in Q]))
s,day,d,f,o=cols(R); y=o>=HEAVY; X=np.c_[np.sqrt(f),d]; num_=np.array([day_(x).toordinal() for x in day]); blk=np.array([(int(x[:4])*12+int(x[5:7])-1)//2 for x in day])
P=np.zeros(len(y)); G=np.zeros(len(y)); C=np.zeros(len(y)); wet=np.array([x[5:7] in ('10','11','12') for x in day])
for b in np.unique(blk):
    te=blk==b; lo,hi=num_[te].min()-7,num_[te].max()+7; tr=(num_<lo)|(num_>hi)
    P[te]=LogisticRegression(C=1,max_iter=2000).fit(X[tr],y[tr]).predict_proba(X[te])[:,1]
    G[te]=HistGradientBoostingClassifier(max_iter=100,max_leaf_nodes=6,min_samples_leaf=80,learning_rate=.05,random_state=0).fit(X[tr],y[tr]).predict_proba(X[te])[:,1]
    for w in (False,True):
        q=te&(wet==w); r=tr&(wet==w)
        if q.any(): C[q]=y[r].mean() if r.any() else y[tr].mean()
brier=lambda z,q:float(((z[q]-y[q])**2).mean()); rng=np.random.default_rng(1); out=dict(split=SPLIT,rain={},heat={})
for k in L:
    q=d==k; days=np.unique(day[q]); idx={x:np.where(q&(day==x))[0] for x in days}; B=[]
    for _ in range(400):
        z=np.concatenate([idx[x] for x in rng.choice(days,len(days))]); B.append(1-((P[z]-y[z])**2).mean()/max(1e-9,((C[z]-y[z])**2).mean()))
    out['rain'][k]=dict(stationDays=int(q.sum()),heavyDays=int(y[q].sum()),**score(f[q]>=35,y[q]),brierSkill=round(1-brier(P,q)/brier(C,q),3),brierSkill90=[round(float(np.percentile(B,x)),3) for x in (5,95)],boostedSkill=round(1-brier(G,q)/brier(C,q),3),corr=round(float(np.corrcoef(np.sqrt(f[q]),np.sqrt(o[q]))[0,1]),2))
bins=[0,.01,.02,.04,.08,1]; out['calibration']=[dict(said=round(float(P[w].mean()),3),happened=round(float(y[w].mean()),3),n=int(w.sum())) for a,b in zip(bins,bins[1:]) if (w:=(P>=a)&(P<b)).sum()]
M=LogisticRegression(C=1,max_iter=2000).fit(X,y); out['coefficients']=[round(float(v),4) for v in (*M.coef_[0],M.intercept_[0])]
out['rainFrom'],out['rainTo']=min(day),max(day)
s,day,d,f,o=cols(T); tr=day<SPLIT; bias={i:{k:float((o-f)[tr&(s==i)&(d==k)].mean()) for k in L} for i in used if (tr&(s==i)).any()}
fix=np.array([bias.get(a,{}).get(k,0) for a,k in zip(s,d)])
for k in L:
    q=(~tr)&(d==k); w={(a,b):v for a,b,v in zip(s[q],day[q],o[q])}; prev=lambda b:(day_(b)-dt.timedelta(days=k)).isoformat()
    pe=[abs(v-w[(a,prev(b))]) for (a,b),v in w.items() if (a,prev(b)) in w]; e=np.abs(f[q]-o[q]); c=np.abs(f[q]+fix[q]-o[q])
    out['heat'][k]=dict(stationDays=int(q.sum()),mae=round(float(e.mean()),2),tooCool=round(float((o[q]-f[q]).mean()),2),maeCorrected=round(float(c.mean()),2),within=round(float(np.percentile(c,90)),1),yesterday=round(float(np.mean(pe)),2),hotDays=int((o[q]>=38).sum()),hot=score(f[q]+fix[q]>=38,o[q]>=38))
out['stations']=[dict(id=i,name=v['name'].split('/')[-1].title().replace('Minambakkam','Chennai (Minambakkam)').replace('Peelamed','Coimbatore'),lat=round(v['la'],3),lng=round(v['lo'],3)) for i,v in used.items()]

ev={}
for r in csv.DictReader(open(f'{D}/floodevents_indofloods.csv',encoding='utf8')):
    ev.setdefault('-'.join(r['EventID'].split('-')[:3]),[]).append((r['Start Date'],r['End Date'],r['Flood Type']))
g=dt.timedelta(days=3); gauges=[]
def judge(q,thr,E,lo,hi):
    runs=[]
    for t,v in q.items():
        if lo<=t<hi and v is not None and v>=thr:
            x=day_(t)
            if runs and (x-runs[-1][1]).days<=5: runs[-1][1]=x
            else: runs.append([x,x])
    E=[(a,b) for a,b in E if lo<=a.isoformat()<hi]; near=lambda a,b,c,e: a<=e+g and b>=c-g
    hit=sum(any(near(a,b,c,e) for c,e in runs) for a,b in E); good=sum(any(near(a,b,c,e) for a,b in E) for c,e in runs)
    return dict(floods=len(E),caught=hit,missed=len(E)-hit,falseRises=len(runs)-good,rises=len(runs))
csi=lambda r: r['caught']/max(1,r['floods']+r['falseRises'])
for f in sorted(glob.glob(f'{D}/flow-*.json')):
    j=json.load(open(f)); q=dict(zip(j['time'],j['river_discharge'])); E=[(day_(a),day_(b)) for a,b,_ in ev.get(j['gauge'],[])]
    v=sorted(x for t,x in q.items() if t<'2012' and x is not None); lines=[v[int(len(v)*p)] for p in (.8,.85,.9,.93,.95,.97,.98,.99,.995,.998)]
    train=[(csi(judge(q,l,E,'2003','2012')),l) for l in lines]; best=max(train)
    if best[0]==0: best=(0,lines[-2])
    gauges.append(dict(gauge=j['name'],line=round(best[1]),fitScore=round(best[0],2),**judge(q,best[1],E,'2012','2021')))
tot={k:sum(o[k] for o in gauges) for k in ('floods','caught','missed','falseRises','rises')}; tot['csi']=round(csi(tot),2)
out['river']=dict(gauges=gauges,total=tot); json.dump(out,open(sys.argv[2],'w'),indent=1); print(json.dumps(out))
