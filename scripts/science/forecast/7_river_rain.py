"""River floods from modelled flow plus measured upstream rain (NASA POWER). Writes river3.json.

Same gauges, floods, matching rule and test years (2012-2020) as 3_fire_river.py. Everything else is learned on 2003-2011:
the rain squares that feed a gauge, the kind of model and the line (one year held out at a time). The test years are used once, at the end.
The second test also leaves the gauge out of the fitting. Same-day rain is used, so this is the best case: a real forecast would be worse."""
import json,glob,csv,datetime as dt,collections
import numpy as np,warnings; warnings.filterwarnings('ignore')
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.ensemble import RandomForestClassifier,HistGradientBoostingClassifier
D=dt.date.fromisoformat; T0=D('2003-01-01'); N=(D('2020-05-27')-T0).days+1; days=[T0+dt.timedelta(i) for i in range(N)]
cell=collections.defaultdict(lambda:np.full(N,np.nan))
for f in sorted(glob.glob('/r/pw-*.json')):
    for x in json.load(open(f))['features']:
        c=tuple(x['geometry']['coordinates'][:2])
        for k,v in x['properties']['parameter']['PRECTOTCORR'].items():
            i=(dt.date(int(k[:4]),int(k[4:6]),int(k[6:]))-T0).days
            if i<N and v>=0: cell[c][i]=v
keys=sorted(cell); P=np.array([cell[k] for k in keys]); print('rain squares',P.shape,'missing',round(float(np.isnan(P).mean()),4)); P=np.nan_to_num(P)
def back(a,n): c=np.cumsum(np.concatenate([np.zeros(a.shape[:-1]+(1,)),a],-1),-1); o=c[...,1:].copy(); o[...,n:]=c[...,n+1:]-c[...,1:-n]; return o
meta={r['GaugeID']:r for r in csv.DictReader(open('/f/metadata_indofloods.csv',encoding='utf8'))}; ev=collections.defaultdict(list)
for r in csv.DictReader(open('/f/floodevents_indofloods.csv',encoding='utf8')): ev['-'.join(r['EventID'].split('-')[:3])].append((D(r['Start Date']),D(r['End Date'])))
def merge(E,gap=5):
    o=[]
    for a,b in sorted(E):
        if o and (a-o[-1][1]).days<=gap: o[-1][1]=max(o[-1][1],b)
        else: o.append([a,b])
    return o
def match(runs,E,tol=3):
    used=set(); hit=0; t=dt.timedelta(tol)
    for a,b in E:
        for j,(c,e) in enumerate(runs):
            if j not in used and a<=e+t and b>=c-t: used.add(j); hit+=1; break
    return np.array([hit,len(E)-hit,len(runs)-hit])
S='2012-01-01'; X=[];Y=[];G=[];K=[];E={};names=[]
for f in sorted(glob.glob('/f/flow-*.json')):
    j=json.load(open(f)); m=meta[j['gauge']]; s=D(m['Start_date']); comp=int(m['Level_Entries'])/((D(m['End_date'])-s).days+1); e0=ev[j['gauge']]
    past=[x for x in e0 if D('2003-01-01')<=x[0]<D(S)]; test=[x for x in e0 if x[0]>=D(S)]
    if s>D('2008-01-01') or comp<.7 or len(merge(past))<2: continue
    g=len(names); names.append(j['name']); v=np.array([np.nan if x is None else x for x in j['river_discharge']],float)[:N]; lf=np.log1p(np.nan_to_num(v)); tr=np.array([s<=d<D(S) for d in days])
    r5=np.sqrt(back(P,5)); cc=np.array([np.corrcoef(r5[k][tr],lf[tr])[0,1] for k in range(len(keys))]); far=np.array([abs(k[0]-j['lng'])+abs(k[1]-j['lat'])>3 for k in keys]); cc[far]=-1; top=np.argsort(-cc)[:6]; r=P[top].mean(0)
    pc=np.searchsorted(np.sort(v[tr]),v)/tr.sum(); mx=lambda n:np.max([np.r_[np.full(i,pc[0]),pc[:len(pc)-i]] for i in range(n)],0)
    R=[np.sqrt(back(r,n)) for n in(1,3,7,15,30)]; R=[x/x[tr].std() for x in R]; doy=np.array([d.timetuple().tm_yday for d in days])*2*np.pi/365
    up=[-np.log(1-np.minimum(q,.9995)) for q in(pc,mx(3),mx(7))]; rate=np.log(len(merge(past))/9)
    X.append(np.c_[np.array(up).T,up[0]-np.r_[np.full(3,up[0][0]),up[0][:-3]],np.array(R).T,R[1]*up[0],np.sin(doy),np.cos(doy),np.full(N,rate)]); Y.append(np.array([any(a<=d<=b for a,b in e0) for d in days])); G.append(np.full(N,g)); K.append([(0 if d<s else 1 if d<D(S) else 2) for d in days]); E[g]=(merge(past),merge(test))
    print(names[-1],'past',len(E[g][0]),'test',len(E[g][1]),'rain squares',[keys[k] for k in top[:3]],round(float(cc[top[0]]),2))
X,Y,G,K=np.concatenate(X),np.concatenate(Y),np.concatenate(G),np.concatenate(K); DI=np.tile(np.arange(N),len(names)); YR=np.tile([d.year for d in days],len(names))
def runs(p,l,g,k): z=(G==g)&(K==k)&(p>=l); return merge([(days[i],days[i]) for i in DI[z]])
def total(p,l,k): return sum(match(runs(p,l,g,k),E[g][k-1]) for g in range(len(names)))
sc=lambda c:dict(floods=int(c[0]+c[1]),tp=int(c[0]),fn=int(c[1]),fp=int(c[2]),precision=round(c[0]/max(1,c[0]+c[2]),3),recall=round(c[0]/max(1,c[0]+c[1]),3),f1=round(2*c[0]/max(1,2*c[0]+c[1]+c[2]),3),csi=round(c[0]/max(1,sum(c)),3))
mk=dict(logistic=lambda:make_pipeline(StandardScaler(),LogisticRegression(C=.3,max_iter=4000)),forest=lambda:RandomForestClassifier(300,min_samples_leaf=20,max_features=.4,random_state=1,n_jobs=6),boost=lambda:HistGradientBoostingClassifier(max_depth=3,learning_rate=.05,max_iter=150,random_state=1))
a=K==1; b=K==2; best=None; inside={}
for n,f in mk.items():
    o=np.zeros(len(Y))
    for y in range(2003,2012):
        z=a&(YR==y)
        if z.any(): o[z]=f().fit(X[a&(YR!=y)],Y[a&(YR!=y)]).predict_proba(X[z])[:,1]
    l=max(np.unique(np.quantile(o[a],np.linspace(.8,.9995,80))),key=lambda q:sc(total(np.where(a,o,0),q,1))['f1']); s=sc(total(np.where(a,o,0),l,1)); inside[n]=s; print('inside fitting years',n,round(float(l),3),s)
    if best is None or s['f1']>best[2]['f1']: best=(n,l,s)
n,l,_=best; m=mk[n]().fit(X[a],Y[a]); p=np.zeros(len(Y)); p[b]=m.predict_proba(X[b])[:,1]; q=np.zeros(len(Y))
for g in range(len(names)): z=b&(G==g); q[z]=mk[n]().fit(X[a&(G!=g)],Y[a&(G!=g)]).predict_proba(X[z])[:,1]
clim=np.zeros(len(Y)); mo=np.tile([d.month for d in days],len(names))
for g in range(len(names)):
    for k in range(1,13): clim[b&(G==g)&(mo==k)]=Y[a&(G==g)&(mo==k)].mean()
bs=lambda v:((v[b]-Y[b])**2).mean()
per=np.array([match(runs(p,l,g,2),E[g][1]) for g in range(len(names))]); rng=np.random.default_rng(1); yrs=range(2012,2021)
def yearly(y): return sum(match([r for r in runs(p,l,g,2) if r[0].year==y],[e for e in E[g][1] if e[0].year==y]) for g in range(len(names)))
Yt=np.array([yearly(y) for y in yrs]); d=[Yt[rng.integers(0,len(Yt),len(Yt))].sum(0) for _ in range(500)]; rg=lambda f:[round(float(x),3) for x in np.percentile([f(c) for c in d],(5,95))]
res=dict(model=n,line=round(float(l),3),insideFitting=inside,events=sc(per.sum(0)),recall90=rg(lambda c:c[0]/max(1,c[0]+c[1])),f190=rg(lambda c:2*c[0]/max(1,2*c[0]+c[1]+c[2])),otherGauges=sc(total(q,l,2)),brierSkill=round(1-bs(p)/bs(clim),3),gauges=[dict(gauge=x,**sc(c)) for x,c in zip(names,per)])
print(json.dumps(res,indent=0)); json.dump(res,open('/d/river3.json','w'))
