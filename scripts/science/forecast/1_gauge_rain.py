"""Daily rain around each station from the NOAA CPC gauge analysis (yearly files, needs h5py). /d: working folder, /f: folder with stations.json."""
import sys; sys.path.insert(0,'/d/py')
import h5py,json,numpy as np,datetime as dt
st=[s for s in json.load(open('/f/stations.json')) if 'BANGALORE' not in s['name'] and 'THIRU' not in s['name']]
out={s['id']:{} for s in st}
for y in (2024,2025,2026):
    h=h5py.File(f'/d/cpc-{y}.nc'); la,lo,t=h['lat'][:],h['lon'][:],h['time'][:]; p=h['precip']; print(y,len(t),dict(h['time'].attrs).get('units'),p.shape)
    for s in st:
        # nearest land cell: coastal stations sit beside sea cells without a value
        c=sorted(((a-s['la'])**2+(b-s['lo'])**2,i,j) for i,a in enumerate(la) for j,b in enumerate(lo) if abs(a-s['la'])<.8 and abs(b-s['lo'])<.8)
        for _,i,j in c:
            v=p[:,i,j]; 
            if (v>=0).mean()>.5: break
        for k,x in enumerate(v): out[s['id']][(dt.datetime(1900,1,1)+dt.timedelta(hours=float(t[k]))).date().isoformat()]=None if x<0 else round(float(x),1)
json.dump(out,open('/d/cpc.json','w')); print({s['name']:(sum(v is not None for v in out[s['id']].values()),len(out[s['id']]),sum((v or 0)>=64.5 for v in out[s['id']].values())) for s in st})
