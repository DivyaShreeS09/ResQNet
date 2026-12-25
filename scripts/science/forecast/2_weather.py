"""Rain, thunder and heat: fitted before October 2025, tested on later days only. Writes res.json.

Forecasts: Open-Meteo previous model runs of ECMWF, GFS and ICON made 1 to 7 days earlier, so nothing newer than the forecast is used.
Rain is judged by the NOAA CPC gauge analysis (every day present). Station gauges alone are biased: a missing reading usually means a dry day.
Heat is judged by reports of four airports and NOAA GHCN-Daily elsewhere; thunder by airport reports.
Every warning line is chosen inside the fitting period, one month held out at a time. Baselines: the season average and the last full day known when the forecast was made.
Likely ranges come from drawing ten-day blocks again. The gfs* results use only what the server can always get; they are the ones in use."""
import json,glob,os,csv,sys,datetime as dt,collections
import numpy as np, warnings; warnings.filterwarnings('ignore')
from sklearn.linear_model import LogisticRegression,Ridge
from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import make_pipeline
from sklearn.ensemble import HistGradientBoostingClassifier
L=[1,2,3,5,7]; SPLIT='2025-10-01'; D=dt.date.fromisoformat; M=['ecmwf_ifs025','gfs_seamless','icon_seamless']
st={s['id']:s for s in json.load(open('/f/stations.json'))}; cpc=json.load(open('/d/cpc.json')); minus=lambda x,n:(D(x)-dt.timedelta(days=n)).isoformat()
num=lambda v: float(v) if v not in (None,'','M') else None
AIR={'IN020040900':'VOMM','IN020031700':'VOCB','IN020081700':'VOMD','IN020130700':'VOTR'}
def conf(p,y):
    tp,fp,fn,tn=int((p&y).sum()),int((p&~y).sum()),int((~p&y).sum()),int((~p&~y).sum()); r=lambda a,b: round(a/b,3) if b else None
    return dict(tp=tp,fp=fp,tn=tn,fn=fn,precision=r(tp,tp+fp),recall=r(tp,tp+fn),falseAlarmRatio=r(fp,tp+fp),falsePositiveRate=r(fp,fp+tn),missRate=r(fn,tp+fn),csi=r(tp,tp+fp+fn))
def csi(p,y): c=conf(p,y); return c['csi'] or 0
def boot(fn,day,n=300):
    rng=np.random.default_rng(1); mo=np.array([x[:7]+('a' if x[8:]<'11' else 'b' if x[8:]<'21' else 'c') for x in day]); u=np.unique(mo); ix={k:np.where(mo==k)[0] for k in u}
    v=[fn(np.concatenate([ix[k] for k in rng.choice(u,len(u))])) for _ in range(n)]; return [round(float(np.nanpercentile(v,q)),3) for q in (5,95)]
# METAR: day in India, highest temperature, thunder seen, strongest wind
met={}
for a in set(AIR.values())|{'VOTK','VOPC','VOSM'}:
    q=collections.defaultdict(lambda:[[],0,0,0])
    for r in csv.DictReader(open(f'/d/metar-{a}.csv')):
        t=dt.datetime.fromisoformat(r['valid'])+dt.timedelta(hours=5.5); x=q[t.date().isoformat()]; x[3]+=1
        if num(r['tmpf']) is not None: x[0].append((t.hour,(float(r['tmpf'])-32)/1.8))
        x[1]|='TS' in r['wxcodes']; x[2]=max(x[2],num(r['sknt']) or 0,num(r['gust']) or 0)
    met[a]={d:dict(max=max(v for _,v in x[0]) if len({h for h,_ in x[0] if 10<=h<=17})>=6 else None,ts=bool(x[1]),wind=x[2]*1.852,n=x[3]) for d,x in q.items()}
rows=[]; ghcn={}
for i in cpc:
    if not os.path.exists(f'/d/mm-{i}.json'): print('no forecasts yet',i); continue
    h=json.load(open(f'/d/mm-{i}.json'))['hourly']; g=json.load(open(f'/d/cg-{i}.json'))['hourly'] if os.path.exists(f'/d/cg-{i}.json') else None; b=json.load(open(f'/f/fc-{i}.json'))['hourly']; off=b['time'].index(h['time'][0])
    ob={o['DATE']:(num(o.get('PRCP')),num(o.get('TMAX'))) for o in json.load(open(f'/f/obs-{i}.json'))}; ghcn[i]=ob
    for k,t in enumerate(h['time']):
        if k<24 or not t.endswith('T00:00') or k+24>len(h['time']): continue
        d=t[:10]
        for l in L:
            def s(H,n,f,k0,a,z):
                v=H.get(n); v=v and v[k0+a:k0+z]; return f(v) if v and len(v)==z-a and None not in v else np.nan
            rain=[s(h,f'precipitation_previous_day{l}_{m}',sum,k,-15,9) for m in M]+[s(b,f'precipitation_previous_day{l}',sum,k+off,-15,9)]
            hot=[s(h,f'temperature_2m_previous_day{l}_{m}',max,k,0,24) for m in M]+[s(b,f'temperature_2m_previous_day{l}',max,k+off,0,24)]
            cape=s(g,f'cape_previous_day{l}',max,k,0,24) if g and l in(1,3) else np.nan
            rows.append(dict(i=i,d=d,l=l,rain=rain,hot=hot,cape=cape,day24=sum(rain)))
print('rows',len(rows)); res={}
A=lambda f:np.array([f(r) for r in rows]); I=A(lambda r:r['i']); Dy=A(lambda r:r['d']); Ld=A(lambda r:r['l']); Rn=A(lambda r:r['rain']); Ht=A(lambda r:r['hot']); Cp=A(lambda r:r['cape'])
# which CPC day fits the Indian rain day best: learned on the past only
bst=max((float(np.corrcoef(np.sqrt([cpc[r['i']].get(minus(r['d'],-s)) or 0 for r in rows if r['l']==1 and r['d']<SPLIT and not np.isnan(r['rain'][1])]),np.sqrt([r['rain'][1] for r in rows if r['l']==1 and r['d']<SPLIT and not np.isnan(r['rain'][1])]))[0,1]),s) for s in (-1,0,1)); print('cpc day shift',bst); S=bst[1]
C=A(lambda r:cpc[r['i']].get(minus(r['d'],-S)) if cpc[r['i']].get(minus(r['d'],-S)) is not None else np.nan); G=A(lambda r:(ghcn[r['i']].get(r['d'],(None,None))[0]) if (ghcn[r['i']].get(r['d'],(None,None))[0]) is not None else np.nan)
Cprev=A(lambda r:cpc[r['i']].get(minus(r['d'],r['l']+1-S)) or 0)
q=(Ld==1); print('GHCN rain days present',int((~np.isnan(G[q])).sum()),'CPC',int((~np.isnan(C[q])).sum()),'of',int(q.sum()))
w=q&~np.isnan(G)&~np.isnan(C); print('gauge vs CPC corr',np.corrcoef(np.sqrt(G[w]),np.sqrt(C[w]))[0,1],'CPC mean on days gauge present',C[w].mean(),'absent',C[q&np.isnan(G)&~np.isnan(C)].mean(),'ghcn zero share',(G[w]==0).mean())
mon=np.array([int(x[5:7]) for x in Dy]); doy=np.array([D(x).timetuple().tm_yday for x in Dy]); tr=Dy<SPLIT; te=~tr; print('nan by model',np.isnan(Rn).mean(0),np.isnan(Ht).mean(0))
ic=np.isnan(Rn[:,2]); Rn[ic,2]=np.nanmean(Rn[ic][:,[0,1]],1); ih=np.isnan(Ht[:,2]); Ht[ih,2]=np.nanmean(Ht[ih][:,[0,1]],1); Rn=np.where(np.isnan(Rn),np.nan,np.maximum(Rn,0))
ok=~np.isnan(Rn).any(1); sr=np.sqrt(np.nan_to_num(Rn)); seas=np.c_[np.sin(2*np.pi*doy/365),np.cos(2*np.pi*doy/365),np.sin(4*np.pi*doy/365),np.cos(4*np.pi*doy/365)]; X=np.c_[sr,sr.mean(1),sr.max(1),seas,np.sqrt(Cprev)]
def blocks(day): return np.array([int(x[:4])*12+int(x[5:7]) for x in day])
def classify(name,X,y,ok,base_raw,persist,leads=L,keep=False):
    out={}
    for l in leads:
        a=ok&tr&(Ld==l); b=ok&te&(Ld==l); ya,yb=y[a],y[b]; mk=lambda:make_pipeline(StandardScaler(),LogisticRegression(C=.1,max_iter=3000))
        if ya.sum()<8 or yb.sum()<3: out[l]=dict(trainEvents=int(ya.sum()),testEvents=int(yb.sum()),note='too few events'); continue
        bl=blocks(Dy[a]); pa=np.zeros(len(ya)); ga=np.zeros(len(ya))
        for m in np.unique(bl):
            t=np.abs(bl-m)>0; v=bl==m
            pa[v]=mk().fit(X[a][t],ya[t]).predict_proba(X[a][v])[:,1]
            
        grid=np.quantile(pa,np.linspace(.5,.999,60)); thr=max(grid,key=lambda z:csi(pa>=z,ya))
        raws={k:max(np.quantile(v[a],np.linspace(.5,.999,60)),key=lambda z:csi(v[a]>=z,ya)) for k,v in base_raw.items()}
        pb=mk().fit(X[a],ya).predict_proba(X[b])[:,1]
        cl=np.array([ya[mon[a]==m].mean() if (mon[a]==m).any() else ya.mean() for m in mon[b]])
        cla=np.array([ya[(mon[a]==m)].mean() for m in mon[a]]); ct=max(np.unique(cla),key=lambda z:csi(cla>=z,ya))
        bs=lambda p,q=slice(None):((p[q]-yb[q])**2).mean(); day=Dy[b]
        out[l]=dict(days=int(len(yb)),events=int(yb.sum()),trainEvents=int(ya.sum()),model=conf(pb>=thr,yb),chance=round(float(thr),3),brierSkill=round(1-bs(pb)/bs(cl),3),brierSkill90=boot(lambda z:1-bs(pb,z)/bs(cl,z),day),persistence=conf(persist[b],yb),climatology=conf(cl>=ct,yb),**{'raw_'+k:conf(v[b]>=raws[k],yb) for k,v in base_raw.items()})
        if keep:
            ab=ok&(Ld==l); fm=mk().fit(X[ab],y[ab]); q_=fm[0]; w_=fm[1].coef_[0]/q_.scale_; out[l]['coef']=[float('%.5g'%v) for v in w_]; out[l]['intercept']=float('%.5g'%(fm[1].intercept_[0]-(w_*q_.mean_).sum()))
        u=np.unique(day); ev=np.array([yb[day==x].any() for x in u]); fc=np.array([(pb>=thr)[day==x].any() for x in u]); out[l]['anyStationDay']=conf(fc,ev)
        out[l]['csi90']=boot(lambda z:csi((pb>=thr)[z],yb[z]),day)
        cb=[(0,.02),(.02,.05),(.05,.1),(.1,.25),(.25,1.01)]; out[l]['calibration']=[[round(float(pb[z].mean()),3),round(float(yb[z].mean()),3),int(z.sum())] for lo,hi in cb if (z:=(pb>=lo)&(pb<hi)).sum()]
    res[name]=out; print('\n##',name)
    for l,v in out.items():
        if 'model' not in v: print(l,v); continue
        f=lambda c:f"tp{c['tp']} fp{c['fp']} fn{c['fn']} csi{c['csi']}"
        print(l,'ev',v['events'],'/',v['days'],'MODEL',f(v['model']),'BSS',v['brierSkill'],v['brierSkill90'],'| pers',f(v['persistence']),'| clim',f(v['climatology']),'|',{k:f(z) for k,z in v.items() if k.startswith('raw_')},'| any',f(v['anyStationDay']))
raw=dict(gfs=Rn[:,1],ecmwf=Rn[:,0],best=Rn[:,3],mean=np.nan_to_num(Rn).mean(1)); o2=ok&~np.isnan(C)
for t in (64.5,35,15.6): classify(f'rain{t}',X,np.nan_to_num(C)>=t,o2,raw,Cprev>=t)
og=ok&~np.isnan(G); classify('gauge35',X,np.nan_to_num(G)>=35,og,raw,Cprev>=35)
g1=np.sqrt(np.nan_to_num(Rn[:,1])); XG=np.c_[g1,seas]
for t in (64.5,35): classify(f'gfs{t}',XG,np.nan_to_num(C)>=t,o2,dict(gfs=Rn[:,1]),Cprev>=t,keep=True)
# raw 64.5 on raw model without tuning: what the site did before
for l in (1,3,7):
    b=o2&te&(Ld==l); print('old rule 35mm->64.5',l,conf(Rn[b,3]>=35,C[b]>=64.5))
# heat
T=A(lambda r:(met[AIR[r['i']]].get(r['d'],{}).get('max') if r['i'] in AIR else ghcn[r['i']].get(r['d'],(None,None))[1]) or np.nan)
src=lambda i,d:(met[AIR[i]].get(d,{}).get('max') if i in AIR else ghcn[i].get(d,(None,None))[1])
P1=A(lambda r:src(r['i'],minus(r['d'],r['l']+1)) or np.nan); P0=A(lambda r:src(r['i'],minus(r['d'],r['l'])) or np.nan)
print('\nTmax days',int((~np.isnan(T[q])).sum()),'of',int(q.sum())); heat={}
ids=sorted(set(I)); clim={}
for i in ids:
    z=tr&(I==i)&(Ld==1)&~np.isnan(T); F=lambda dd:np.c_[np.ones(len(dd)),np.sin(2*np.pi*dd/365),np.cos(2*np.pi*dd/365),np.sin(4*np.pi*dd/365),np.cos(4*np.pi*dd/365)]
    clim[i]=np.linalg.lstsq(F(doy[z]),T[z],rcond=None)[0]
Cl=np.array([float((np.r_[1,np.sin(2*np.pi*x/365),np.cos(2*np.pi*x/365),np.sin(4*np.pi*x/365),np.cos(4*np.pi*x/365)]*clim[i]).sum()) for i,x in zip(I,doy)])
okh=~np.isnan(Ht).any(1)&~np.isnan(T)&~np.isnan(P1); XH=np.c_[Ht-Cl[:,None],P1-Cl]
for l in L:
    a=okh&tr&(Ld==l); b=okh&te&(Ld==l); pr=np.full(len(T),np.nan)
    for i in ids:
        ai=a&(I==i); bi=b&(I==i)
        if ai.sum()>60 and bi.any(): pr[bi]=Ridge(alpha=20).fit(XH[ai],T[ai]-Cl[ai]).predict(XH[bi])+Cl[bi]
        # rolling hold-out residuals for the hot-day line come from the training part
    b&=~np.isnan(pr); m=lambda v:round(float(np.abs(v[b]-T[b]).mean()),2); p0=b&~np.isnan(P0)
    # hot day: the line is set on training predictions
    tp=np.full(len(T),np.nan)
    for i in ids:
        ai=a&(I==i)
        if ai.sum()>60:
            bl=blocks(Dy[ai]); zz=np.zeros(ai.sum())
            for mm in np.unique(bl): t=bl!=mm; zz[~t]=Ridge(alpha=20).fit(XH[ai][t],(T-Cl)[ai][t]).predict(XH[ai][~t])
            tp[ai]=zz+Cl[ai]
    a2=a&~np.isnan(tp); line=max(np.arange(35,39,.1),key=lambda z:csi(tp[a2]>=z,T[a2]>=38)); err=np.abs(tp[a2]-T[a2]); w90=float(np.percentile(err,90))
    heat[l]=dict(days=int(b.sum()),mae=m(pr),raw=dict(ecmwf=m(Ht[:,0]),gfs=m(Ht[:,1]),icon=m(Ht[:,2]),best=m(Ht[:,3])),persistenceLastKnown=m(P1),persistenceSameDay=round(float(np.abs(P0[p0]-T[p0]).mean()),2),modelOnThoseDays=round(float(np.abs(pr[p0]-T[p0]).mean()),2),climatology=m(Cl),within90=round(w90,1),covered=round(float((np.abs(pr[b]-T[b])<=w90).mean()),3),skill90=boot(lambda z:1-np.abs(pr[b][z]-T[b][z]).mean()/np.abs(P1[b][z]-T[b][z]).mean(),Dy[b]),hotEvents=int((T[b]>=38).sum()),trainHot=int((T[a2]>=38).sum()),line=round(float(line),1),hot=conf(pr[b]>=line,T[b]>=38),hotPersistence=conf(P1[b]>=38,T[b]>=38),hotOld=conf(Ht[b][:,3]>=38,T[b]>=38)); print(l,heat[l])
res['heat']=heat
# thunder and wind at airports
isA=np.array([i in AIR for i in I]); n=A(lambda r:met[AIR[r['i']]].get(r['d'],{}).get('n',0) if r['i'] in AIR else 0); TS=A(lambda r:bool(r['i'] in AIR and met[AIR[r['i']]].get(r['d'],{}).get('ts'))); WD=A(lambda r:met[AIR[r['i']]].get(r['d'],{}).get('wind',0) if r['i'] in AIR else 0); TP=A(lambda r:bool(r['i'] in AIR and met[AIR[r['i']]].get(minus(r['d'],r['l']+1),{}).get('ts')))
okt=isA&(n>=36)&ok&~np.isnan(Cp); print('airport days complete',int((isA&(n>=36)&q).sum()),'of',int((isA&q).sum()))
classify('thunder',np.c_[X,np.sqrt(np.nan_to_num(Cp))],TS,okt,dict(cape=np.nan_to_num(Cp),best=Rn[:,3]),TP,leads=[1,3])
classify('gfsthunder',np.c_[XG,np.sqrt(np.nan_to_num(Cp))],TS,okt,dict(cape=np.nan_to_num(Cp)),TP,leads=[1,3],keep=True)
# heat from GFS alone; the last reading is used only at the four airports, whose reports arrive within the hour
gh={}
for l in L:
    okg=~np.isnan(Ht[:,1])&~np.isnan(T); pr=np.full(len(T),np.nan); tp=np.full(len(T),np.nan); co={}
    for i in ids:
        air=i in AIR; XX=np.c_[Ht[:,1]-Cl]+0. if not air else np.c_[Ht[:,1]-Cl,P1-Cl]; o3=okg&(I==i)&(Ld==l)&~np.isnan(XX).any(1); a,b=o3&tr,o3&te
        if a.sum()<60 or not b.any(): continue
        pr[b]=Ridge(alpha=20).fit(XX[a],(T-Cl)[a]).predict(XX[b])+Cl[b]; bl=blocks(Dy[a]); zz=np.zeros(a.sum())
        for mm in np.unique(bl): z=bl!=mm; zz[~z]=Ridge(alpha=20).fit(XX[a][z],(T-Cl)[a][z]).predict(XX[a][~z])
        tp[a]=zz+Cl[a]; m=Ridge(alpha=20).fit(XX[a|b],(T-Cl)[a|b]); co[i]=[round(float(v),4) for v in (m.intercept_,*m.coef_)]
    a2=~np.isnan(tp); b=~np.isnan(pr)&~np.isnan(P1); line=max(np.arange(35,39,.1),key=lambda z:csi(tp[a2]>=z,T[a2]>=38)); w90=float(np.percentile(np.abs(tp[a2]-T[a2]),90)); m=lambda v:round(float(np.abs(v[b]-T[b]).mean()),2)
    gh[l]=dict(days=int(b.sum()),mae=m(pr),raw=m(Ht[:,1]),persistence=m(P1),climatology=m(Cl),skill90=boot(lambda z:1-np.abs(pr[b][z]-T[b][z]).mean()/np.abs(P1[b][z]-T[b][z]).mean(),Dy[b]),within90=round(w90,1),covered=round(float((np.abs(pr[b]-T[b])<=w90).mean()),3),line=round(float(line),1),hot=conf(pr[b]>=line,T[b]>=38),hotPersistence=conf(P1[b]>=38,T[b]>=38),hotRaw=conf(Ht[b][:,1]>=38,T[b]>=38),coef=co); print('gfsheat',l,{k:v for k,v in gh[l].items() if k!='coef'})
res['gfsheat']=gh; res['clim']={i:[round(float(v),4) for v in clim[i]] for i in ids}
res['completeness']=dict(rainGauges=round(float((~np.isnan(G[q])).mean()),3),rainAnalysis=round(float((~np.isnan(C[q])).mean()),3),meanWhenGauged=round(float(np.nanmean(C[q&~np.isnan(G)])),2),meanWhenMissing=round(float(np.nanmean(C[q&np.isnan(G)])),2),tmax=round(float((~np.isnan(T[q])).mean()),3),airports=round(float((isA&(n>=36)&q).sum()/(isA&q).sum()),3),tmaxGhcnOnly=round(float(np.mean([ghcn[r['i']].get(r['d'],(None,None))[1] is not None for r,z in zip(rows,q) if z])),3))
print(res['completeness']); json.dump(res,open('/d/res.json','w'))
