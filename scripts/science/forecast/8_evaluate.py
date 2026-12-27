"""Full evaluation of every chance the app shows. Writes evaluation.json and one table of test-day predictions per hazard.

Nothing here is chosen on the test days. Warning lines come from the fitting period only, one month (fires: one year) held out at a time, by rules written down before the test days were read:
  f1        highest F1 (the line in use for heavy rain until 26 December 2026)
  f2        highest F2, where a missed day weighs more
  precise   the lowest line at which half of the warnings are right
  cost N    warn when the chance is above 1/N: right when a missed day costs N times as much as a false alarm (no fitting at all)
The same test days were already looked at in earlier work, so this is not a fresh test. Only the stored daily forecasts can give one.
Ranges (5% to 95%) come from drawing ten-day blocks again, because neighbouring stations and days are not independent."""
import json,csv,os,collections,datetime as dt
import numpy as np,warnings; warnings.filterwarnings('ignore')
from sklearn.linear_model import LogisticRegression,Ridge
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.metrics import average_precision_score as AP,roc_auc_score as AUC
D=dt.date.fromisoformat; SPLIT='2025-10-01'; OUT='/o/'; N=600
cpc=json.load(open('/d/cpc.json')); st={s['id']:s for s in json.load(open('/f/stations.json'))}
minus=lambda x,n:(D(x)-dt.timedelta(days=n)).isoformat()
r3=lambda v:None if v is None or not np.isfinite(v) else round(float(v),3)
def seas(d): n=(D(d)-D(d[:4]+'-01-01')).days+1; a=2*np.pi*n/365; return [np.sin(a),np.cos(a),np.sin(2*a),np.cos(2*a)]
def conf(p,y): return dict(tp=int((p&y).sum()),fp=int((p&~y).sum()),fn=int((~p&y).sum()),tn=int((~p&~y).sum()))
def full(p,y):
    c=conf(p,y); tp,fp,fn=c['tp'],c['fp'],c['fn']; q=lambda a,b:r3(a/b) if b else None
    return {**c,'precision':q(tp,tp+fp),'recall':q(tp,tp+fn),'f1':q(2*tp,2*tp+fp+fn),'f2':q(5*tp,5*tp+4*fn+fp),'csi':q(tp,tp+fp+fn)}
def fb(p,y,b): c=conf(p,y); return (1+b*b)*c['tp']/max(1e-9,(1+b*b)*c['tp']+b*b*c['fn']+c['fp'])
def lines(o,y):
    g=np.unique(np.quantile(o,np.linspace(.5,.9995,400))); half=[z for z in g if (o>=z).sum()>=5 and y[o>=z].mean()>=.5]
    return {'f1':max(g,key=lambda z:fb(o>=z,y,1)),'f2':max(g,key=lambda z:fb(o>=z,y,2)),**({'precise':min(half)} if half else {}),**{f'cost{n}':1/n for n in(5,10,20,50)}}
def draws(day,n=N):
    b=np.array([d[:7]+str(min(2,(int(d[8:])-1)//10)) for d in day]); u=np.unique(b); ix={k:np.where(b==k)[0] for k in u}; g=np.random.default_rng(1)
    return [np.concatenate([ix[k] for k in g.choice(u,len(u))]) for _ in range(n)]
def rng(f,dr):
    v=[]
    for k in dr:
        try: v.append(f(k))
        except Exception: pass
    v=[x for x in v if x is not None and np.isfinite(x)]; return [r3(np.percentile(v,q)) for q in(5,95)] if v else None
def spells(day,flag):
    """Runs of days (any place) at most one day apart."""
    o=[]
    for d in sorted({x for x,f in zip(day,flag) if f}):
        if o and (D(d)-D(o[-1][1])).days<=2: o[-1][1]=d
        else: o.append([d,d])
    return o
def calib(p,y):
    e=np.log(np.clip(p,1e-6,1-1e-6)/(1-np.clip(p,1e-6,1-1e-6))).reshape(-1,1); m=LogisticRegression(C=1e6,max_iter=5000).fit(e,y); c=[(0,.01),(.01,.03),(.03,.1),(.1,.3),(.3,.6),(.6,1.01)]
    return dict(expectedEvents=r3(p.sum()),observedEvents=int(y.sum()),slope=r3(m.coef_[0][0]),intercept=r3(m.intercept_[0]),bins=[dict(said=r3(p[z].mean()),happened=r3(y[z].mean()),days=int(z.sum()),events=int(y[z].sum())) for lo,hi in c if (z:=(p>=lo)&(p<hi)).sum()])
def judge(p,y,day,base,ln,oof,yt,other=None):
    """base: named chances to beat (season average, yesterday); other: named rival chances for a paired comparison."""
    dr=draws(day); bs=lambda q,k=slice(None):((q[k]-y[k])**2).mean(); ev=spells(day,y); sd=sorted(set(day)); at={d:i for i,d in enumerate(sd)}
    o=dict(days=len(y),events=int(y.sum()),eventDates=len(set(day[y])),spells=len(ev),averagePrecision=r3(AP(y,p)),averagePrecision90=rng(lambda k:AP(y[k],p[k]) if y[k].any() else None,dr),rocArea=r3(AUC(y,p)),baseRate=r3(y.mean()),calibration=calib(p,y),fittingAveragePrecision=r3(AP(yt,oof)))
    o['calibration']['slope90']=rng(lambda k:calib(p[k],y[k])['slope'] if y[k].sum()>2 else None,dr[:200])
    for n,b in base.items(): o['brierSkillAgainst'+n]=r3(1-bs(p)/bs(b)); o['brierSkillAgainst'+n+'90']=rng(lambda k:1-bs(p,k)/bs(b,k),dr)
    for n,q in (other or {}).items(): o['against'+n]=dict(averagePrecision=r3(AP(y,q)),gain90=rng(lambda k:AP(y[k],p[k])-AP(y[k],q[k]) if y[k].any() else None,dr))
    c=np.argsort(-p); tp=np.cumsum(y[c]); o['curve']=[dict(chance=r3(p[c[i]]),recall=r3(tp[i]/y.sum()),precision=r3(tp[i]/(i+1)),falseAlarms=int(i+1-tp[i])) for i in [int(np.argmax(tp>=k)) for k in sorted(set(np.linspace(1,y.sum(),min(27,int(y.sum()))).astype(int)))]]
    o['lines']={}
    for n,z in ln.items():
        w=p>=z; f=full(w,y); warn=spells(day,w); near=lambda a,b:(D(a[0])-D(b[1])).days<=1 and (D(b[0])-D(a[1])).days<=1
        f.update(line=r3(z) if z>=.001 else float('%.2g'%z),fitting={k:v for k,v in full(oof>=z,yt).items() if k!='tn'},precision90=rng(lambda k:y[k][w[k]].mean() if w[k].any() else None,dr),recall90=rng(lambda k:w[k][y[k]].mean() if y[k].any() else None,dr),spells=dict(caught=sum(any(near(e,x) for x in warn) for e in ev),of=len(ev),falseSpells=sum(not any(near(x,e) for e in ev) for x in warn),warnedSpells=len(warn)))
        v=np.array([y[day==d].any() for d in sd]); s=np.array([w[day==d].any() for d in sd]); f['anyPlace']=conf(s,v); o['lines'][n]=f
    # value to a user who loses N when unwarned and pays 1 for each warning, against the better of always or never warning
    o['value']={str(n):r3((min(y.mean(),1/n)-((w:=p>=1/n).mean()/n+(~w&y).mean()))/(min(y.mean(),1/n)-y.mean()/n)) for n in(5,10,20,50,100)}
    return o
def table(name,head,rows):
    with open(OUT+name+'.csv','w',newline='') as f: w=csv.writer(f); w.writerow(head); w.writerows(rows)
res={'note':'Lines are chosen on the fitting period only. The test days were seen in earlier work, so only the stored daily forecasts give a fresh test.'}
# ---- heavy rain: three models, and the one-model and two-model rivals
M=['ecmwf_ifs025','gfs_seamless','icon_seamless']; SHIFT=None; HEAVY=64.5; T=[]
R={}; mm={i:json.load(open(f'/d/mm-{i}.json'))['hourly'] for i in cpc}
for l in(1,2,3,5):
    I,Dy,X=[],[],[]
    for i in cpc:
        h=mm[i]
        for k,t in enumerate(h['time']):
            if k<24 or not t.endswith('T00:00') or k+24>len(h['time']): continue
            v=[h[f'precipitation_previous_day{l}_{m}'][k-15:k+9] for m in M]; I.append(i); Dy.append(t[:10]); X.append([sum(x) if None not in x else np.nan for x in v])
    I,Dy,X=np.array(I),np.array(Dy),np.array(X,float); X[:,2]=np.where(np.isnan(X[:,2]),np.nanmean(X[:,:2],1),X[:,2])
    if SHIFT is None: z=Dy<SPLIT; SHIFT=max((np.corrcoef(np.sqrt([cpc[i].get(minus(d,-s)) or 0 for i,d in zip(I[z],Dy[z])]),np.sqrt(np.nan_to_num(X[z,1])))[0,1],s) for s in(-1,0,1))[1]
    C=np.array([np.nan if (v:=cpc[i].get(minus(d,-SHIFT))) is None else v for i,d in zip(I,Dy)]); ok=~np.isnan(X).any(1)&~np.isnan(C); I,Dy,X,C=I[ok],Dy[ok],np.maximum(X[ok],0),C[ok]
    y=C>=HEAVY; s=np.sqrt(X); S=np.array([seas(d) for d in Dy]); mo=np.array([d[:7] for d in Dy]); tr=Dy<SPLIT; te=~tr; fit=lambda a,b:LogisticRegression(C=1,max_iter=5000).fit(a,b)
    F={'three':np.c_[s.mean(1),s.max(1),S],'Gfs':np.c_[s[:,1],S],'Ecmwf':np.c_[s[:,0],S]}; P={}; O={}
    for n,Z in F.items():
        a,b,yt=Z[tr],mo[tr],y[tr]; O[n]=np.zeros(tr.sum())
        for m in np.unique(b): O[n][b==m]=fit(a[b!=m],yt[b!=m]).predict_proba(a[b==m])[:,1]
        P[n]=fit(a,yt).predict_proba(Z[te])[:,1]
    m2=np.array([d[5:7] for d in Dy]); clim=np.array([y[tr&(m2==m)].mean() for m in m2[te]]); p,yy,dd,cc,ii=P['three'],y[te],Dy[te],C[te],I[te]
    o=R[l]=judge(p,yy,dd,{'Season':clim},lines(O['three'],y[tr]),O['three'],y[tr],{'Gfs':P['Gfs'],'Ecmwf':P['Ecmwf']}); o['trainEvents']=int(y[tr].sum())
    g=lines(O['Gfs'],y[tr])['f1']; o['againstGfs']['f1']=full(P['Gfs']>=g,yy); k7=int((P['Gfs']>=g).sum()); top=np.zeros(len(p),bool); top[np.argsort(-p)[:k7]]=True; o['sameNumberOfWarningsAsGfs']=full(top,yy)
    w=p>=lines(O['three'],y[tr])['f1']; fa=w&~yy; around=np.array([any(cpc[j].get(minus(d,-SHIFT-e)) is not None and cpc[j][minus(d,-SHIFT-e)]>=HEAVY for j in cpc for e in(-1,0,1)) for d in dd[fa]])
    o['falseAlarmsWhatFell']=dict(all=int(fa.sum()),atLeast35mm=int((cc[fa]>=35).sum()),from15to35mm=int(((cc[fa]>=15.6)&(cc[fa]<35)).sum()),less=int((cc[fa]<15.6).sum()),heavyAtAnyStationWithinOneDay=int(around.sum()) if fa.any() else 0)
    T+=[(l,st[i]['name'],d,round(float(q),4),round(float(v),1),int(e)) for i,d,q,v,e in zip(ii,dd,p,cc,yy)]
    print('rain',l,'AP',o['averagePrecision'],o['averagePrecision90'],'gfs',o['againstGfs']['averagePrecision'],o['againstGfs']['gain90'],'cal',o['calibration']['expectedEvents'],o['calibration']['observedEvents'],o['calibration']['slope'],o['calibration']['slope90'],'value',o['value'])
    for n,f in o['lines'].items(): print('   ',n,f['line'],{k:f[k] for k in('tp','fn','fp','precision','recall','f1','f2','precision90','recall90','spells')},'fit',{k:f['fitting'][k] for k in('tp','fn','fp')})
    print('   false alarms',o['falseAlarmsWhatFell'],'same warnings as gfs',o['sameNumberOfWarningsAsGfs'],o['againstGfs']['f1'])
res['rain']=R; table('rain',['days_ahead','station','rain_day','chance','measured_mm','heavy'],T)
# ---- highest temperature and thunder: NOAA model only, as in use
num=lambda v: float(v) if v not in(None,'','M') else None
AIR={'IN020040900':'VOMM','IN020031700':'VOCB','IN020081700':'VOMD','IN020130700':'VOTR'}; met={}
for i,a in AIR.items():
    q=collections.defaultdict(lambda:[[],0,0])
    for r in csv.DictReader(open(f'/d/metar-{a}.csv')):
        t=dt.datetime.fromisoformat(r['valid'])+dt.timedelta(hours=5.5); x=q[t.date().isoformat()]; x[2]+=1
        if num(r['tmpf']) is not None: x[0].append((t.hour,(float(r['tmpf'])-32)/1.8))
        x[1]|='TS' in r['wxcodes']
    met[i]={d:(max(v for _,v in x[0]) if len({h for h,_ in x[0] if 10<=h<=17})>=6 else None,bool(x[1]),x[2]) for d,x in q.items()}
obs={i:{o['DATE']:num(o.get('TMAX')) for o in json.load(open(f'/f/obs-{i}.json'))} for i in cpc}; seen=lambda i,d:(met[i].get(d,(None,))[0] if i in AIR else obs[i].get(d))
H={}; TH=[]; TT=[]; W={}
clim={}; days=sorted({t[:10] for t in mm[next(iter(cpc))]['time']})
for i in cpc:
    v=[(d,seen(i,d)) for d in days if d<SPLIT and seen(i,d) is not None]; clim[i]=np.linalg.lstsq(np.array([[1,*seas(d)] for d,_ in v]),np.array([x for _,x in v]),rcond=None)[0]
cl=lambda i,d:float(np.dot([1,*seas(d)],clim[i])); mn=lambda d:int(d[:4])*12+int(d[5:7])
for l in(1,2,3,5,7):
    A=[]
    for i in cpc:
        h=mm[i]; E=[]
        for k,t in enumerate(h['time']):
            if k<24 or not t.endswith('T00:00') or k+24>len(h['time']): continue
            d=t[:10]; v=h[f'temperature_2m_previous_day{l}_gfs_seamless'][k:k+24]; y=seen(i,d); last=seen(i,minus(d,l+1))
            if None in v or y is None or (i in AIR and last is None): continue
            c=cl(i,d); E.append((d,[max(v)-c]+([last-c] if i in AIR else []),y,c,last if last is not None else np.nan,max(v)))
        tr=[e for e in E if e[0]<SPLIT]; te=[e for e in E if e[0]>=SPLIT]
        if len(tr)<60 or not te: continue
        x=np.array([e[1] for e in tr]); t=np.array([e[2]-e[3] for e in tr]); b=np.array([mn(e[0]) for e in tr]); oo=np.zeros(len(tr))
        for m in np.unique(b): oo[b==m]=Ridge(alpha=20).fit(x[b!=m],t[b!=m]).predict(x[b==m])
        g=Ridge(alpha=20).fit(x,t).predict(np.array([e[1] for e in te]))
        A+=[(i,e[0],e[2],e[3]+q,e[3],e[4],e[5],0) for e,q in zip(te,g)]+[(i,e[0],e[2],e[3]+q,e[3],e[4],e[5],1) for e,q in zip(tr,oo)]
    a=lambda k,z:np.array([r[k] for r in A if r[7]==z]); y,p,c,la,raw,dy,ids=a(2,0),a(3,0),a(4,0),a(5,0),a(6,0),a(1,0),a(0,0); yt,ot=a(2,1),a(3,1)
    w90=np.percentile(np.abs(ot-yt),90); dr=draws(dy); mae=lambda v,k=slice(None):np.nanmean(np.abs(v[k]-y[k])); hasl=~np.isnan(la); ln=max(np.arange(35,39,.1),key=lambda z:fb(ot>=z,yt>=38,1)); hot=y>=38; sea=lambda d:{'12':'Dec-Feb','01':'Dec-Feb','02':'Dec-Feb','03':'Mar-May','04':'Mar-May','05':'Mar-May','06':'Jun-Sep','07':'Jun-Sep','08':'Jun-Sep','09':'Jun-Sep'}.get(d[5:7],'Oct-Nov')
    H[l]=dict(days=len(y),stations=len(set(ids)),averageError=r3(mae(p)),averageError90=rng(lambda k:mae(p,k),dr),bias=r3((p-y).mean()),rmse=r3(np.sqrt(((p-y)**2).mean())),
      seasonAverageError=r3(mae(c)),gainOverSeason90=rng(lambda k:1-mae(p,k)/mae(c,k),dr),lastReadingError=r3(mae(la)),errorOnThoseDays=r3(np.abs(p-y)[hasl].mean()),gainOverLastReading90=rng(lambda k:1-np.abs(p-y)[k][hasl[k]].mean()/np.nanmean(np.abs(la-y)[k]),dr),modelAloneError=r3(mae(raw)),
      saidWithin90=r3(w90),reallyWithin=r3((np.abs(p-y)<=w90).mean()),
      byStation={st[i]['name']:dict(days=int((ids==i).sum()),error=r3(np.abs(p-y)[ids==i].mean()),season=r3(np.abs(c-y)[ids==i].mean()),bias=r3((p-y)[ids==i].mean())) for i in sorted(set(ids))},
      bySeason={s:dict(days=int(z.sum()),error=r3(np.abs(p-y)[z].mean()),season=r3(np.abs(c-y)[z].mean())) for s in('Dec-Feb','Mar-May','Jun-Sep','Oct-Nov') if (z:=np.array([sea(d)==s for d in dy])).any()},
      hotDay=dict(line=r3(ln),eventDates=len(set(dy[hot])),**full(p>=ln,hot),precision90=rng(lambda k:hot[k][(p>=ln)[k]].mean(),dr),recall90=rng(lambda k:(p>=ln)[k][hot[k]].mean(),dr),lastReading=full(np.nan_to_num(la)>=38,hot)))
    TH+=[(l,st[i]['name'],d,round(float(q),1),round(float(v),1)) for i,d,q,v in zip(ids,dy,p,y)]
    print('heat',l,{k:v for k,v in H[l].items() if k not in('byStation',)})
res['heat']=H; table('temperature',['days_ahead','station','day','forecast_c','measured_c'],TH)
for l in(1,3):
    X,Y,Dy,Ps,Id=[],[],[],[],[]
    for i in AIR:
        h=mm[i]; g=json.load(open(f'/d/cg-{i}.json'))['hourly']; assert g['time'][0]==h['time'][0]
        for k,t in enumerate(h['time']):
            if k<24 or not t.endswith('T00:00') or k+24>len(h['time']): continue
            d=t[:10]; r=h[f'precipitation_previous_day{l}_gfs_seamless'][k-15:k+9]; c=g[f'cape_previous_day{l}'][k:k+24]; m=met[i].get(d)
            if not m or m[2]<36 or None in r or None in c or len(c)<24: continue
            X.append([np.sqrt(max(0,sum(r))),*seas(d),np.sqrt(max(c))]); Y.append(m[1]); Dy.append(d); Ps.append(met[i].get(minus(d,l+1),(0,False,0))[1]); Id.append(i)
    X,Y,Dy,Ps,Id=np.array(X),np.array(Y),np.array(Dy),np.array(Ps),np.array(Id); tr=Dy<SPLIT; te=~tr; mk=lambda:make_pipeline(StandardScaler(),LogisticRegression(C=.1,max_iter=3000)); b=np.array([mn(d) for d in Dy[tr]]); oo=np.zeros(tr.sum())
    for m in np.unique(b): oo[b==m]=mk().fit(X[tr][b!=m],Y[tr][b!=m]).predict_proba(X[tr][b==m])[:,1]
    m2=np.array([d[5:7] for d in Dy]); season=np.array([Y[tr&(m2==m)].mean() for m in m2[te]]); keep=np.array([Y[tr&(m2==m)&(Ps==q)].mean() if (tr&(m2==m)&(Ps==q)).sum()>9 else Y[tr&(m2==m)].mean() for m,q in zip(m2[te],Ps[te])]); p=mk().fit(X[tr],Y[tr]).predict_proba(X[te])[:,1]
    W[l]=judge(p,Y[te],Dy[te],{'Season':season,'LastReport':keep},lines(oo,Y[tr]),oo,Y[tr]); W[l]['trainEvents']=int(Y[tr].sum()); W[l]['byAirport']={st[i]['name']:dict(days=int(z.sum()),events=int(Y[te][z].sum()),brierSkillAgainstSeason=r3(1-((p-Y[te])[z]**2).mean()/((season-Y[te])[z]**2).mean())) for i in AIR if (z:=Id[te]==i).any()}
    TT+=[(l,st[i]['name'],d,round(float(q),4),int(e)) for i,d,q,e in zip(Id[te],Dy[te],p,Y[te])]; print('thunder',l,{k:v for k,v in W[l].items() if k not in('curve','lines')},W[l]['lines']['f1'])
res['thunder']=W; table('thunder',['days_ahead','airport','day','chance','thunder_reported'],TT)
# ---- forest fires
Cn=[[11.6,76.6],[11.6,77.2],[10.3,77.5],[9.7,77.3],[12.6,78.8],[8.7,77.3],[11.3,78.4],[12.2,77.8]]; Nm=['Mudumalai','Sathyamangalam','Kodaikanal','Meghamalai','Javadi Hills','Mundanthurai','Kolli Hills','Dharmapuri']; n=[collections.Counter() for _ in Cn]
for yr in range(2019,2026):
    for r in csv.DictReader(open(f'/d/fire-{yr}.csv')):
        if r['confidence'][0]=='l': continue
        a,b=float(r['latitude']),float(r['longitude'])
        for i,c in enumerate(Cn):
            if abs(a-c[0])<=.3 and abs(b-c[1])<=.3: n[i][r['acq_date']]+=1
X,Y,Dy,Cl,Ps=[],[],[],[],[]
for i in range(8):
    d=json.load(open(f'/d/era-{i}.json'))['daily']; t=d['time']; Rn,Tm,Hu,Wi=(np.array(d[k],float) for k in('precipitation_sum','temperature_2m_max','relative_humidity_2m_min','wind_speed_10m_max')); K=np.array([n[i][x] for x in t])
    for k in range(60,len(t)):
        if not '2019'<=t[k][:4]<='2025' or t[k-8][:4]<'2019': continue
        z=k-6; X.append([np.sqrt(Rn[z-29:z+1].sum()),np.sqrt(Rn[z-6:z+1].sum()),Hu[z-6:z+1].mean(),Tm[z-6:z+1].mean(),Wi[z-6:z+1].mean(),np.log1p(K[k-7:k].sum()),np.log1p(K[k-1]),np.sin(2*np.pi*k/365.25),np.cos(2*np.pi*k/365.25)]+[float(i==j) for j in range(8)]); Y.append(K[k]>=5); Dy.append(t[k]); Cl.append(i); Ps.append(K[k-1]>=5)
X,Y,Dy,Cl=np.array(X),np.array(Y),np.array(Dy),np.array(Cl); tr=Dy<'2024'; te=~tr; Yr=np.array([d[:4] for d in Dy]); Mo=np.array([d[5:7] for d in Dy]); Z=(X-X[tr].mean(0))/(X[tr].std(0)+1e-9); fit=lambda a,b,c=slice(None):LogisticRegression(C=.3,max_iter=4000).fit(Z[a][:,c],Y[a]).predict_proba(Z[b][:,c])[:,1]; oo=np.zeros(len(Y))
for v in range(2019,2024): oo[tr&(Yr==str(v))]=fit(tr&(Yr!=str(v)),tr&(Yr==str(v)))
p=fit(tr,te); season=np.array([Y[tr&(Mo==m)&(Cl==c)].mean() for m,c in zip(Mo[te],Cl[te])]); y=Y[te]; o=judge(p,y,Dy[te],{'Season':season,'Yesterday':fit(tr,te,[6,7,8])},lines(oo[tr],Y[tr]),oo[tr],Y[tr]); o['trainEvents']=int(Y[tr].sum())
o['byForest']={Nm[i]:dict(days=int(z.sum()),events=int(y[z].sum()),brierSkillAgainstSeason=r3(1-((p-y)[z]**2).mean()/((season-y)[z]**2).mean())) for i in range(8) if (z:=Cl[te]==i).any()}; o['byYear']={v:dict(events=int(y[z].sum()),brierSkillAgainstSeason=r3(1-((p-y)[z]**2).mean()/((season-y)[z]**2).mean())) for v in('2024','2025') if (z:=Yr[te]==v).any()}
res['fire']=o; table('fire',['forest','day','chance','five_or_more_detections'],[(Nm[i],d,round(float(q),4),int(e)) for i,d,q,e in zip(Cl[te],Dy[te],p,y)]); print('fire',{k:v for k,v in o.items() if k!='curve'})
json.dump(res,open(OUT+'evaluation.json','w'),indent=1)
