"""Suite 1111 (accessible one-bedroom, level 11) from the IFC -> home.bin/json + grid6.png.
usage: export_home.py level11.pkl outdir   (level11.pkl: list of dict(cls,name,v,f,mi,mats) in IFC world metres)"""
import sys,pickle,json,re,numpy as np
import fast_simplification as fs
from PIL import Image
src,out=sys.argv[1:3]; Z1=53.7083333*.3048; FL=163.92*.3048-Z1-.08; B=(31.2,38.3,-27.75,-18.2); O=np.array([30.,FL-1,-29.])
SKIP=re.compile(r'Text|Drain|Paper|Hook|soapholder|Soap Holder|Curtain|KL-A-1|12-FURN|Medicine|PLMB-RES|Light Fixture|COOKTOP',re.I); OPEN=re.compile(r'Pocket door - Frosted|F-Flush Wood - 3\'-0" x 7\'-0" \(')
pal=[(r'^IBI-06-CASE-CB',(.90,.88,.84)),(r'^IBI-06-CASE',(.78,.60,.42)),(r'Fridge|WallOven|Hood|Dishwasher|Microwave',(.55,.57,.6)),(r'COOKTOP',(.12,.12,.14)),(r'Faucet|Grab|Shower System|Grohe|Handle|Rod',(.75,.77,.8)),(r'Sink|Toilet|BA-A',(.96,.96,.95)),(r'Shower Seat',(.85,.55,.28)),(r'Mirror',(.72,.82,.88)),(r'Suite Entry',(.55,.36,.22)),(r'Door',(.86,.80,.70)),(r'Shelf',(.8,.68,.5))]
T=[];C=[];GT=[];low=np.zeros((460,400),bool);high=low.copy();seen=set();n=0
def ras(g,t):
    for p in t:
        x0,z0=p[:,0].min(),p[:,2].min(); x1,z1=p[:,0].max(),p[:,2].max(); k=max(2,int(max(x1-x0,z1-z0)/.04)+2); u,v=np.meshgrid(np.linspace(0,1,k),np.linspace(0,1,k)); m=u+v<=1.0001; u,v=u[m],v[m]
        q=p[0]+u[:,None]*(p[1]-p[0])+v[:,None]*(p[2]-p[0]); yield q
for q in pickle.load(open(src,'rb')):
    nm,cl=q['name'],q['cls']
    if cl in('IfcSlab',) or SKIP.search(nm): continue
    v=np.c_[q['v'][:,0],q['v'][:,2]-Z1,-q['v'][:,1]]; f=q['f']; lo,hi=v.min(0),v.max(0)
    if hi[0]<B[0] or lo[0]>B[1] or hi[2]<B[2] or lo[2]>B[3] or not len(f): continue
    if not('Wall' in cl or cl in('IfcCovering','IfcMember','IfcPlate')) and (hi[0]<31.45 or lo[2]<-28): continue
    if cl=='IfcDoor' and OPEN.search(nm): continue
    key=(nm.split(':')[0],tuple(lo.round(2)),tuple(hi.round(2)))
    if key in seen: continue
    seen.add(key); mi=q['mi']; mats=q['mats']
    if len(f)>500: v,f=fs.simplify(v.astype('f4'),f.astype('i4'),target_reduction=min(.95,1-350/len(f))); mi=np.zeros(len(f),int)
    t=v[f].astype('f4'); c=next((c for r,c in pal if re.search(r,nm)),None) if 'Wall' not in cl or 'Oven' in nm else None
    glass=cl=='IfcPlate' or any('lass' in (m[0] or '') for m in mats) and cl in('IfcPlate','IfcWindow'); near=(t[:,:,0].max(1)>B[0])&(t[:,:,0].min(1)<B[1])&(t[:,:,2].max(1)>B[2])&(t[:,:,2].min(1)<B[3]); t=t[near]
    if not len(t): continue
    if glass and cl=='IfcPlate': GT.append(t)
    else:
        T.append(t); base=c or ((.93,.91,.87) if 'Wall' in cl or cl=='IfcCovering' else (.25,.22,.22)); C.append(np.broadcast_to(np.array(base,'f4'),(len(t),3)))
    n+=1
    if cl=='IfcCovering': continue
    for g,a,b in((low,.25,1.5),(high,1.88,2.05)):
        for p in ras(g,t):
            y=p[:,1]-FL; p=p[(y>a)&(y<b)]; i=(p[:,0]*10).astype(int); k=((p[:,2]+44)*10).astype(int); ok=(i>=0)&(i<400)&(k>=0)&(k<460); g[k[ok],i[ok]]=True
# flood the interior from just inside the entry door
from collections import deque
cell=lambda x,z:(int((z+44)*10),int(x*10)); free=np.zeros_like(low); dq=deque([cell(33.2,-26.4)])
while dq:
    k,i=dq.popleft()
    if free[k,i] or low[k,i] or not(312<=i<383 and 162<=k<258): continue
    free[k,i]=True; dq.extend([(k+1,i),(k-1,i),(k,i+1),(k,i-1)])
im=np.zeros((460,400,3),'u1'); im[...,0]=np.where(free,0,np.where(low,1,2))*100; im[...,1]=high*255; Image.fromarray(im).save(out+'/grid6.png')
S=np.concatenate(T); G=np.concatenate(GT) if GT else np.zeros((0,3,3)); q=lambda t:np.clip((t-O)*4000,0,65535).round().astype('<u2').tobytes()
c=(np.clip(np.concatenate(C),0,1)*255).astype('u1').tobytes(); open(out+'/home.bin','wb').write(q(S)+q(G)+c); json.dump(dict(o=O.tolist(),s=1/4000,floor=FL,solid=len(S),glass=len(G)),open(out+'/home.json','w'))
print('elements',n,'tris',len(S),len(G),'floor',round(FL,3),'free m2',free.sum()/100)
