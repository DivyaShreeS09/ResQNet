"""Heavy rain three days ahead: do the lowest model, the spread and the three nearest stations help? Writes rain-day3.json.

Rule fixed before the first run: use the richer version only if its average precision AND its Brier score beat the version
in use, with 90% ranges above zero, once with every month held out and once with every month and station held out.
Same data and judge as 6_three_models.py. Every input comes from the same forecast run; the days before and after are
not used, because the first version of this study took the day after from a later run and looked better than it was.
Place and height are not used in the app either: no station lies above 450 m, so they cannot be trusted in the hills.
usage: 11_three_days.py <days ahead>      /d = working folder, /f = folder of stations.json"""
import json,sys,datetime as dt
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import average_precision_score as AP
D=dt.date.fromisoformat; M=['ecmwf_ifs025','gfs_seamless','icon_seamless']; L=int(sys.argv[1]); SPLIT='2025-10-01'
go=lambda x,n:(D(x)+dt.timedelta(days=n)).isoformat()
cpc=json.load(open('/d/cpc.json')); at={}
for i in cpc:
    j=json.load(open(f'/d/mm-{i}.json')); h=j['hourly']; at[i]=(j['latitude'],j['longitude'],j.get('elevation',0),{})
    for k,t in enumerate(h['time']):
        if k<24 or not t.endswith('T00:00') or k+24>len(h['time']): continue
        v=[h[f'precipitation_previous_day{L}_{m}'][k-15:k+9] for m in M]; v=[sum(x) if None not in x else np.nan for x in v]
        if np.isnan(v[:2]).any(): continue
        if np.isnan(v[2]): v[2]=np.mean(v[:2])
        at[i][3][t[:10]]=np.sqrt(np.maximum(v,0))
ids=list(at); km=lambda a,b:111*np.hypot(a[0]-b[0],(a[1]-b[1])*.98)
near={i:sorted((j for j in ids if j!=i),key=lambda j:km(at[i],at[j]))[:3] for i in ids}
R=[(i,d) for i in ids for d in sorted(at[i][3])]; g=np.array([at[i][3][d][1] for i,d in R])
raw=lambda s:np.array([np.nan if (v:=cpc[i].get(go(d,s))) is None else v for i,d in R])
def corr(s): c=raw(s); k=~np.isnan(c); return np.corrcoef(np.sqrt(c[k]),g[k])[0,1]
C=raw(max((-1,0,1),key=corr)); rows=[]
for i,d in R:
    s=at[i][3][d]; n=(D(d)-D(d[:4]+'-01-01')).days+1; a=2*np.pi*n/365
    o=np.array([x for j in near[i] if (x:=at[j][3].get(d)) is not None] or [s])
    rows.append(dict(use=[s.mean(),s.max(),np.sin(a),np.cos(a),np.sin(2*a),np.cos(2*a)],more=[s.min(),s.std(),o.mean(),o.max()],land=[at[i][0],at[i][1],np.sqrt(max(at[i][2],0))]))
ok=~np.isnan(C); y=(C>=64.5)[ok]; day=np.array([d for _,d in R])[ok]; sid=np.array([i for i,_ in R])[ok]; mo=np.array([d[:7] for d in day])
F=lambda *k:np.array([sum((list(r[x]) for x in k),[]) for r in rows])[ok]
old=lambda:make_pipeline(StandardScaler(),LogisticRegression(C=1,max_iter=2000)); new=lambda:make_pipeline(StandardScaler(),LogisticRegression(C=.1,max_iter=2000))
cand={'in use':(F('use'),old),'with neighbours':(F('use','more'),new),'with neighbours and place':(F('use','more','land'),new)}
grp=np.array([ids.index(i)%4 for i in sid])
def out(X,mk,both):
    p=np.zeros(len(y))
    for m in np.unique(mo):
        for s in (range(4) if both else [None]):
            te=(mo==m)&((grp==s) if both else True); tr=(mo!=m)&((grp!=s) if both else True)
            if te.any(): p[te]=mk().fit(X[tr],y[tr]).predict_proba(X[te])[:,1]
    return p
blk=np.array([d[:7]+str(min(2,(int(d[8:])-1)//10)) for d in day]); u=np.unique(blk); ix=[np.where(blk==b)[0] for b in u]; rng=np.random.default_rng(1)
dr=[k for _ in range(400) if y[k:=np.concatenate([ix[q] for q in rng.integers(0,len(u),len(u))])].sum()>3]
rg=lambda f:[round(float(np.percentile([f(k) for k in dr],q)),6) for q in(5,95)]
conf=lambda w,z:dict(tp=int((w&z).sum()),fp=int((w&~z).sum()),tn=int((~w&~z).sum()),fn=int((~w&z).sum()))
cm=np.array([d[5:7] for d in day]); clim=np.array([y[(cm==m[5:])&(mo!=m)].mean() if ((cm==m[5:])&(mo!=m)).any() else y.mean() for m in mo])
res=dict(leadDays=L,days=int(len(y)),heavy=int(y.sum()),heldOut={})
for name,both in(('month',False),('month and station',True)):
    P={k:out(*v,both) for k,v in cand.items()}; b=P['in use']; bs=lambda q,i=slice(None):((q[i]-y[i])**2).mean(); res['heldOut'][name]={}
    for k,p in P.items():
        e=dict(averagePrecision=round(float(AP(y,p)),3),brierSkill=round(float(1-bs(p)/bs(clim)),3),at5=conf(p>=.05,y),at20=conf(p>=.2,y))
        if k!='in use': e|=dict(averagePrecisionGain90=rg(lambda i:AP(y[i],p[i])-AP(y[i],b[i])),brierGain90=rg(lambda i:bs(b,i)-bs(p,i)))
        res['heldOut'][name][k]=e; print(L,name,k,e)
# the same split in time as the published tests: fitted before SPLIT, counted after it
tr=day<SPLIT; te=~tr; yy=y[te]; res['split']={}
for k,(X,mk) in cand.items():
    p=mk().fit(X[tr],y[tr]).predict_proba(X[te])[:,1]; q=np.zeros(te.sum())
    for i in ids: q[sid[te]==i]=mk().fit(X[tr&(sid!=i)],y[tr&(sid!=i)]).predict_proba(X[te&(sid==i)])[:,1]
    oof=np.zeros(tr.sum()); bm=mo[tr]
    for m in np.unique(bm): oof[bm==m]=mk().fit(X[tr][bm!=m],y[tr][bm!=m]).predict_proba(X[tr][bm==m])[:,1]
    low=float(max([z for z in np.unique(np.quantile(oof,np.linspace(.5,.9995,400))) if (oof>=z)[y[tr]].mean()>=.8]))
    c=np.array([y[tr&(cm==m)].mean() for m in cm[te]]); b2=lambda v,k=slice(None):((v[k]-yy[k])**2).mean()
    bt=blk[te]; ut=np.unique(bt); it=[np.where(bt==z)[0] for z in ut]; r2=np.random.default_rng(1); d2=[np.concatenate([it[z] for z in r2.integers(0,len(ut),len(ut))]) for _ in range(400)]
    sk=lambda v:(round(float(1-b2(v)/b2(c)),3),[round(float(np.nanpercentile([1-b2(v,z)/b2(c,z) for z in d2],w)),3) for w in(5,95)])
    f=mk().fit(X,y); w=f[1].coef_[0]/f[0].scale_
    res['split'][k]=dict(events=int(yy.sum()),days=int(te.sum()),likely=dict(line=.2,**conf(p>=.2,yy)),possible=dict(line=.05,**conf(p>=.05,yy)),watch=dict(line=round(low,4),**conf(p>=low,yy)),brierSkill=sk(p)[0],brierSkill90=sk(p)[1],
      otherPlaces=dict(watch=conf(q>=low,yy),brierSkill=sk(q)[0],brierSkill90=sk(q)[1]),
      calibration=[[round(float(p[z].mean()),3),round(float(yy[z].mean()),3),int(z.sum())] for lo,hi in[(0,.02),(.02,.05),(.05,.15),(.15,1.01)] if (z:=(p>=lo)&(p<hi)).sum()],
      coef=[round(float(v),5) for v in w],intercept=round(float(f[1].intercept_[0]-(w*f[0].mean_).sum()),5)); print(L,k,res['split'][k])
json.dump(res,open(f'/d/rain-day{L}.json','w'),indent=1)
