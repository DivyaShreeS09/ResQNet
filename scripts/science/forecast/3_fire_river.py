"""Forest fires (fitted 2019-2023, tested 2024-2025) and rivers (line chosen 2003-2011, tested 2012-2020). Writes res2.json.

Fires: NOAA-20 VIIRS heat detections; weather only up to six days before, as the reanalysis is published late.
Rivers: flood records less than six days apart are one flood, and each modelled rise can match one flood only. Gauges without a past record, with too many missing levels or with fewer than two past floods are left out."""
import json,glob,csv,datetime as dt,collections,os
import numpy as np,warnings; warnings.filterwarnings('ignore')
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import HistGradientBoostingClassifier
D=dt.date.fromisoformat
def conf(p,y):
    tp,fp,fn,tn=int((p&y).sum()),int((p&~y).sum()),int((~p&y).sum()),int((~p&~y).sum()); r=lambda a,b: round(a/b,3) if b else None
    return dict(tp=tp,fp=fp,tn=tn,fn=fn,precision=r(tp,tp+fp),recall=r(tp,tp+fn),falseAlarmRatio=r(fp,tp+fp),falsePositiveRate=r(fp,fp+tn),missRate=r(fn,tp+fn),csi=r(tp,tp+fp+fn))
res={}
C=[[11.6,76.6],[11.6,77.2],[10.3,77.5],[9.7,77.3],[12.6,78.8],[8.7,77.3],[11.3,78.4],[12.2,77.8]]
n=[collections.Counter() for _ in C]; yrs=[]
for y in range(2019,2026):
    f=f'/d/fire-{y}.csv'
    if not os.path.exists(f) or os.path.getsize(f)<1000: continue
    yrs.append(y)
    for r in csv.DictReader(open(f)):
        if r['confidence'][0]=='l': continue
        a,b=float(r['latitude']),float(r['longitude'])
        for i,c in enumerate(C):
            if abs(a-c[0])<=.3 and abs(b-c[1])<=.3: n[i][r['acq_date']]+=1
print('fire years',yrs)
X=[];Y=[];Yr=[];Dy=[];Mo=[];Cl=[];Ps=[]
for i in range(8):
    if not os.path.exists(f'/d/era-{i}.json'): continue
    d=json.load(open(f'/d/era-{i}.json'))['daily']; t=d['time']; R=np.array(d['precipitation_sum'],float); T=np.array(d['temperature_2m_max'],float); H=np.array(d['relative_humidity_2m_min'],float); W=np.array(d['wind_speed_10m_max'],float); N=np.array([n[i][x] for x in t]); mo=np.array([int(x[5:7]) for x in t])
    yy=np.array([int(x[:4]) for x in t]); 
    for k in range(60,len(t)):
        if yy[k] not in yrs or yy[k-8] not in yrs: continue
        z=k-6 # reanalysis is published five days late: nothing newer is used
        X.append([np.sqrt(R[z-29:z+1].sum()),np.sqrt(R[z-6:z+1].sum()),H[z-6:z+1].mean(),T[z-6:z+1].mean(),W[z-6:z+1].mean(),np.log1p(N[k-7:k].sum()),np.log1p(N[k-1]),np.sin(2*np.pi*k/365.25),np.cos(2*np.pi*k/365.25)]+[float(i==j) for j in range(8)])
        Y.append(N[k]>=5); Yr.append(yy[k]); Dy.append(t[k]); Mo.append(mo[k]); Cl.append(i); Ps.append(N[k-1]>=5)
X=np.array(X);Y=np.array(Y);Yr=np.array(Yr);Mo=np.array(Mo);Cl=np.array(Cl);Ps=np.array(Ps);Dy=np.array(Dy)
a=Yr<=2023; b=Yr>=2024; best=lambda p,y:max(np.quantile(p,np.linspace(.5,.999,80)),key=lambda z:conf(p>=z,y)['csi'] or 0)
mu,sd=X[a].mean(0),X[a].std(0)+1e-9; Z=(X-mu)/sd
def fit(tr,te): return LogisticRegression(C=.3,max_iter=4000).fit(Z[tr],Y[tr]).predict_proba(Z[te])[:,1]
oof=np.zeros(len(Y))
for y in range(2019,2024): oof[a&(Yr==y)]=fit(a&(Yr!=y),a&(Yr==y))
thr=best(oof[a],Y[a]); p=fit(a,b); base={(m,c):Y[a&(Mo==m)&(Cl==c)].mean() for m in range(1,13) for c in range(8) if (a&(Mo==m)&(Cl==c)).any()}
cl=np.array([base.get((m,c),0) for m,c in zip(Mo,Cl)]); ct=best(cl[a],Y[a]); y=Y[b]; bs=lambda q,z=slice(None):((q[z]-y[z])**2).mean()
rng=np.random.default_rng(1); wk=np.array([x[:7] for x in Dy[b]]); u=np.unique(wk); ix={k:np.where(wk==k)[0] for k in u}; B=[]
for _ in range(400): z=np.concatenate([ix[k] for k in rng.choice(u,len(u))]); B.append(1-bs(p,z)/bs(cl[b],z))
PS=[6,7,8]; sp=lambda tr,te:LogisticRegression(C=.3,max_iter=4000).fit(Z[tr][:,PS],Y[tr]).predict_proba(Z[te][:,PS])[:,1]; pp=sp(a,b); print('vs yesterday+season',1-bs(p)/bs(pp)); BP=[1-bs(p,z)/bs(pp,z) for z in [np.concatenate([ix[k] for k in rng.choice(u,len(u))]) for _ in range(400)]]; res['fireVsYesterday']=dict(brierSkill=round(1-bs(p)/bs(pp),3),brierSkill90=[round(float(np.percentile(BP,q)),3) for q in(5,95)]); print(res['fireVsYesterday'])
c1=LogisticRegression(C=.3,max_iter=4000).fit(Z,Y)
res['fire']=dict(event='5 or more heat detections (NOAA-20 VIIRS, not low confidence) in a day within a forest box of about 65 km',leadDays=1,train='2019-2023',test='2024-2025',days=int(b.sum()),events=int(y.sum()),trainEvents=int(Y[a].sum()),model=conf(p>=thr,y),persistence=conf(Ps[b],y),climatology=conf(cl[b]>=ct,y),brierSkill=round(1-bs(p)/bs(cl[b]),3),brierSkill90=[round(float(np.percentile(B,q)),3) for q in(5,95)],line=round(float(thr),3),perForest={str(C[i]):conf((p>=thr)[Cl[b]==i],y[Cl[b]==i]) for i in sorted(set(Cl))},calibration=[[round(float(p[z].mean()),3),round(float(y[z].mean()),3),int(z.sum())] for lo,hi in [(0,.05),(.05,.15),(.15,.3),(.3,.5),(.5,1.01)] if (z:=(p>=lo)&(p<hi)).sum()],mean=mu.round(4).tolist(),sd=sd.round(4).tolist(),coef=c1.coef_[0].round(4).tolist(),intercept=round(float(c1.intercept_[0]),4))
q=dict(res['fire']); [q.pop(k) for k in('mean','sd','coef')]; print(json.dumps(q))
# rivers: distinct floods, one-to-one matching, only gauges with a past to learn from and near-complete level records
meta={r['GaugeID']:r for r in csv.DictReader(open('/f/metadata_indofloods.csv',encoding='utf8'))}; ev=collections.defaultdict(list)
for r in csv.DictReader(open('/f/floodevents_indofloods.csv',encoding='utf8')): ev['-'.join(r['EventID'].split('-')[:3])].append((D(r['Start Date']),D(r['End Date'])))
def merge(E,gap=5):
    o=[]
    for a,b in sorted(E):
        if o and (a-o[-1][1]).days<=gap: o[-1][1]=max(o[-1][1],b)
        else: o.append([a,b])
    return o
G=[];out=[]; tot=np.zeros(3,int); DP=[];DY=[];DC=[]
def match(runs,E,tol=3):
    used=set(); hit=0
    for a,b in E:
        for j,(c,e) in enumerate(runs):
            if j not in used and a<=e+dt.timedelta(tol) and b>=c-dt.timedelta(tol): used.add(j); hit+=1; break
    return hit,len(E)-hit,len(runs)-hit
for f in sorted(glob.glob('/f/flow-*.json')):
    j=json.load(open(f)); m=meta[j['gauge']]; s=D(m['Start_date']); e=D(m['End_date']); comp=int(m['Level_Entries'])/((e-s).days+1); E0=[x for x in ev[j['gauge']]]
    test=[x for x in E0 if x[0]>=D('2012-01-01')]; past=[x for x in E0 if D('2003-01-01')<=x[0]<D('2012-01-01')]
    row=dict(gauge=j['name'],completeness=round(comp,2),recordFrom=m['Start_date'],rawRecords=len(test),pastFloods=len(merge(past)))
    if s>D('2008-01-01') or comp<.7 or len(merge(past))<2: row['excluded']='no past record' if s>D('2008-01-01') else 'levels missing on too many days' if comp<.7 else 'fewer than two past floods to learn from'; out.append(row); continue
    t=[D(x) for x in j['time']]; v=np.array([np.nan if x is None else x for x in j['river_discharge']]); A=np.array([x<D('2012-01-01') and x>=s for x in t]); 
    def runs(l,mask): return merge([(x,x) for x,q,k in zip(t,v,mask) if k and q>=l])
    lines=np.nanquantile(v[A],[.8,.85,.9,.93,.95,.97,.98,.99,.995,.998]); sc=lambda l:(lambda h,mi,fa:h/max(1,h+mi+fa))(*match(runs(l,A),merge(past))); best_=max(lines,key=sc)
    hit,mi,fa=match(runs(best_,~A),merge(test)); tot+= [hit,mi,fa]
    y=np.array([any(a<=x<=b for a,b in test) for x in t]); yp=np.array([any(a<=x<=b for a,b in past) for x in t]); mon=np.array([x.month for x in t]); clim=np.array([yp[A&(mon==k)].mean() if (A&(mon==k)).any() else 0 for k in range(1,13)])[mon-1]
    ct=max(np.unique(clim),key=lambda z:conf(clim[A]>=z,yp[A])['csi'] or 0)
    DP.append((v>=best_)[~A]); DY.append(y[~A]); DC.append((clim>=max(ct,1e-9))[~A]); row.update(line=round(float(best_)),floods=len(merge(test)),caught=hit,missed=mi,falseRises=fa,days=conf(DP[-1],DY[-1]),climatologyDays=conf(DC[-1],DY[-1])); out.append(row)
P,Y2,CC=map(np.concatenate,(DP,DY,DC)); r=lambda a,b:round(float(a)/float(b),3) if b else None
res['river']=dict(gauges=out,events=dict(floods=int(tot[0]+tot[1]),tp=int(tot[0]),fn=int(tot[1]),fp=int(tot[2]),precision=r(tot[0],tot[0]+tot[2]),recall=r(tot[0],tot[0]+tot[1]),falseAlarmRatio=r(tot[2],tot[0]+tot[2]),csi=r(tot[0],tot.sum())),days=conf(P,Y2),climatologyDays=conf(CC,Y2))
for o in out: print({k:v for k,v in o.items() if k not in('days','climatologyDays')})
print({k:v for k,v in res['river'].items() if k!='gauges'}); json.dump(res,open('/d/res2.json','w'))
