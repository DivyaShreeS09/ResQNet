"""Heavy rain from three weather models together, for any place. Writes rain3.json.

Same forecasts, judge (NOAA CPC gauge map) and split as 2_weather.py. Two things differ:
- only values a live forecast has are used (no measured rain of the day before, which arrives late);
- a second test leaves the station out of the fitting as well, because the app uses the chance away from the stations.
Two lines are chosen inside the fitting period, one month held out at a time, and never on the test days:
  balance = highest F1; watch = highest line that still finds 80% of the heavy days."""
import json,os,sys,datetime as dt
import numpy as np,warnings; warnings.filterwarnings('ignore')
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier,HistGradientBoostingClassifier
D=dt.date.fromisoformat; M=['ecmwf_ifs025','gfs_seamless','icon_seamless']; SPLIT='2025-10-01'; HEAVY=64.5
cpc=json.load(open('/d/cpc.json')); st=json.load(open('/f/stations.json')); minus=lambda x,n:(D(x)-dt.timedelta(days=n)).isoformat()
SHIFT=int(sys.argv[1]) if len(sys.argv)>1 else None
def rows(l,m=M):
    o=[]
    for i in cpc:
        h=json.load(open(f'/d/mm-{i}.json'))['hourly']
        for k,t in enumerate(h['time']):
            if k<24 or not t.endswith('T00:00') or k+24>len(h['time']): continue
            v=[h[f'precipitation_previous_day{l}_{x}'][k-15:k+9] for x in m]; v=[sum(x) if None not in x else np.nan for x in v]
            o.append((i,t[:10],v))
    return o
def seas(d): n=(D(d)-D(d[:4]+'-01-01')).days+1; a=2*np.pi*n/365; return [np.sin(a),np.cos(a),np.sin(2*a),np.cos(2*a)]
def conf(p,y): return dict(tp=int((p&y).sum()),fp=int((p&~y).sum()),fn=int((~p&y).sum()),tn=int((~p&~y).sum()))
def full(c):
    r=lambda a,b:round(a/b,3) if b else None; tp,fp,fn=c['tp'],c['fp'],c['fn']
    return {**c,'precision':r(tp,tp+fp),'recall':r(tp,tp+fn),'f1':r(2*tp,2*tp+fp+fn),'csi':r(tp,tp+fp+fn),'falseAlarmRatio':r(fp,tp+fp)}
def f1(p,y): c=conf(p,y); return 2*c['tp']/max(1,2*c['tp']+c['fp']+c['fn'])
res={}
for l in (1,2,3,5):
    R=rows(l); I=np.array([r[0] for r in R]); Dy=np.array([r[1] for r in R]); X=np.array([r[2] for r in R]); X[:,2]=np.where(np.isnan(X[:,2]),np.nanmean(X[:,:2],1),X[:,2])
    if SHIFT is None:
        z=Dy<SPLIT; SHIFT=max((np.corrcoef(np.sqrt([cpc[i].get(minus(d,-s)) or 0 for i,d in zip(I[z],Dy[z])]),np.sqrt(np.nan_to_num(X[z,1])))[0,1],s) for s in(-1,0,1))[1]; print('day shift',SHIFT)
    C=np.array([np.nan if (v:=cpc[i].get(minus(d,-SHIFT))) is None else v for i,d in zip(I,Dy)]); ok=~np.isnan(X).any(1)&~np.isnan(C); I,Dy,X,C=I[ok],Dy[ok],np.maximum(X[ok],0),C[ok]
    y=C>=HEAVY; s=np.sqrt(X); S=np.array([seas(d) for d in Dy]); mo=np.array([d[:7] for d in Dy]); tr=Dy<SPLIT; te=~tr
    F={'three':np.c_[s.mean(1),s.max(1),S],'gfs':np.c_[s[:,1],S],'ecmwf':np.c_[s[:,0],S]}
    LR=lambda:LogisticRegression(C=1,max_iter=5000)
    mk={'three':LR,'gfs':LR,'ecmwf':LR}
    if l==1: F['forest']=F['boost']=np.c_[s,S]; mk['forest']=lambda:RandomForestClassifier(400,min_samples_leaf=5,random_state=1,n_jobs=4); mk['boost']=lambda:HistGradientBoostingClassifier(max_depth=3,learning_rate=.05,max_iter=120,random_state=1)
    clim=np.array([y[tr&(np.array([d[5:7] for d in Dy])==d[5:7])].mean() for d in Dy[te]]); out={'events':int(y[te].sum()),'days':int(te.sum()),'eventDates':len(set(Dy[te&y])),'trainEvents':int(y[tr].sum())}
    for n in F:
        oof=np.zeros(tr.sum()); a=F[n][tr]; b=mo[tr]; yt=y[tr]
        for m in np.unique(b): oof[b==m]=mk[n]().fit(a[b!=m],yt[b!=m]).predict_proba(a[b==m])[:,1]
        g=np.unique(np.quantile(oof,np.linspace(.5,.9995,400))); bal=max(g,key=lambda z:f1(oof>=z,yt)); wat=max([z for z in g if (oof>=z)[yt].mean()>=.8] or [g[0]])
        p=mk[n]().fit(a,yt).predict_proba(F[n][te])[:,1]; q=np.zeros(te.sum()); yy=y[te]
        for i in np.unique(I): q[I[te]==i]=mk[n]().fit(a[I[tr]!=i],yt[I[tr]!=i]).predict_proba(F[n][te&(I==i)])[:,1]
        bs=lambda v,k=slice(None):((v[k]-yy[k])**2).mean(); blk=np.array([d[:7]+str(min(2,(int(d[8:])-1)//10)) for d in Dy[te]]); u=np.unique(blk); ix={k:np.where(blk==k)[0] for k in u}; rng=np.random.default_rng(1); dr=[np.concatenate([ix[k] for k in rng.choice(u,len(u))]) for _ in range(400)]
        rg=lambda f:[round(float(np.nanpercentile([f(k) for k in dr],z)),3) for z in(5,95)]
        o=out[n]=dict(balance=dict(line=round(float(bal),4),**full(conf(p>=bal,yy))),watch=dict(line=round(float(wat),4),**full(conf(p>=wat,yy))),brierSkill=round(1-bs(p)/bs(clim),3),brierSkill90=rg(lambda k:1-bs(p,k)/bs(clim,k)),
          otherPlaces=dict(balance=full(conf(q>=bal,yy)),watch=full(conf(q>=wat,yy)),brierSkill=round(1-bs(q)/bs(clim),3),brierSkill90=rg(lambda k:1-bs(q,k)/bs(clim,k))),
          recall90=dict(balance=rg(lambda k:(p>=bal)[k][yy[k]].mean() if yy[k].any() else np.nan),watch=rg(lambda k:(p>=wat)[k][yy[k]].mean() if yy[k].any() else np.nan)),
          calibration=[[round(float(p[z].mean()),3),round(float(yy[z].mean()),3),int(z.sum())] for lo,hi in [(0,.02),(.02,.05),(.05,.15),(.15,1.01)] if (z:=(p>=lo)&(p<hi)).sum()])
        if n=='three':
            c=mk[n]().fit(F[n],y); o['coef']=[round(float(v),5) for v in c.coef_[0]]; o['intercept']=round(float(c.intercept_[0]),5)
        print(l,n,'balance',{k:o['balance'][k] for k in('tp','fn','fp','precision','recall','f1')},'watch',{k:o['watch'][k] for k in('tp','fn','fp','precision','recall','f1')},'BSS',o['brierSkill'],o['brierSkill90'],'other places',{k:o['otherPlaces']['watch'][k] for k in('tp','fn','fp')},o['otherPlaces']['brierSkill'],o['otherPlaces']['brierSkill90'])
    print(l,{k:v for k,v in out.items() if not isinstance(v,dict)}); res[l]=out
json.dump(res,open('/d/rain3.json','w'))
