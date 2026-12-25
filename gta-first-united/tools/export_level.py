"""Cached IFC meshes (low.pkl/high.pkl) -> game assets: building.bin/json, doors, collision grids.
Game space: X=ifc x, Y=ifc z - level1, Z=-ifc y. Hastings St is -Z (north), Gore Ave is -X (west)."""
import pickle,sys,json,numpy as np,re,gzip
import fast_simplification as fs
from PIL import Image
src,out=sys.argv[1],sys.argv[2]
Z1=53.7083333*.3048
EL={'LEVEL P1':39.0864583,'LEVEL 01':53.7083333,'LEVEL 02':66.8333333,'LEVEL 03':78.8333333,'LEVEL 04':90.8333333,'LEVEL 05':104.4166667}
Y={k:v*.3048-Z1 for k,v in EL.items()}
low=pickle.load(open(src+'/low.pkl','rb')); hi=pickle.load(open(src+'/high.pkl','rb'))
DROP=re.compile(r'Drain|Hose|Standpipe|Mass \d|Enscape|Tactile|Shower Curtain|CabinetHandle|COOKTOP|Welded Steel|WallOven|Projector|Range-Elec|RANGE|B-72860|Washer-Front|Dryer-Front|REFRIG|Clearance|Parking|CamLock|Bracket|^\d+$|Supply Diffuser|Annunciator|Laundry|Mirror|Faucet|Grab|Hook|Toilet|Sink|Closet|Corner Guard|Mop|Shelf|Waste|Scupper|canopy line')
legend=[o for o in pickle.load(open(src+'/legend.pkl','rb')) if o['cls']=='IfcCurtainWall']  # terracotta screen, mis-filed under a LEGEND storey
for o in legend: o['mats']=[(m[0],(.52,.22,.13),0) for m in o['mats']]
hi+=legend
def lvl(o):
    if o['st'] in('LEVEL 01','LEVEL 02','LEVEL 03','LEVEL 04'): return int(o['st'][-1])
    return 0 if o['st']=='LEVEL P1' else 5
G={}; doors=[]; kept=[]
def add(level,mat,tris,col):
    if len(tris): G.setdefault((level,mat),[]).append((tris.astype('f4'),np.broadcast_to(np.asarray(col,'f4'),(len(tris),3))))
for o in low+hi:
    v=o['v'];f=o['f'];n=o['name']
    if not len(f): continue
    if DROP.search(n) or ('Text' in n and 'address' not in n and 'addres' not in n): continue
    L=lvl(o)
    if L==5 and o['cls']=='IfcStairFlight': continue
    v=np.c_[v[:,0],v[:,2]-Z1,-v[:,1]]
    lo,hh=v.min(0),v.max(0)
    if lo[0]<-2 or hh[0]>42 or lo[2]<-45 or hh[2]>4: continue
    if lo[2]<-38.6 and hh[1]<3: continue
    if L==0 and hh[1]<-.3: continue
    if o['cls']=='IfcColumn' and hh[2]<-35.4 and 6.5<lo[0]<11.5: continue   # house post placeholders, replaced by photo cutouts
    ctr=(lo+hh)/2
    if L in(0,1) and o['cls'] in('IfcPlate','IfcMember','IfcCurtainWall','IfcWallStandardCase') and 2.9<ctr[0]<5.4 and -31.9<ctr[2]<-30.9 and lo[1]<2 and max(hh-lo)<3: continue  # open the inner vestibule
    kept.append((o,L,v))
    mi=o['mi']; cols=np.array([[.7,.7,.7,0]]+[[*(m[1] or(.7,.7,.7)),(m[2] if m[2]==m[2] else 0)] for m in o['mats']],'f4')[mi+1]
    if o['cls']=='IfcDoor' and L in(1,2,3,4) and 'Access Panel' not in n and 'Overhead' not in n:
        doors.append((L,v[f],cols)); continue
    if len(f)>400:
        vv,ff=fs.simplify(v.astype('f4'),f.astype('i4'),target_reduction=min(.9,1-300/len(f)) if 'Railing' in n else .6)
        if len(ff): v,f=vv,ff; cols=np.repeat(np.median(cols,0)[None],len(f),0)
    t=v[f]; nr=np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]); a=np.linalg.norm(nr,axis=1); ok=a>1e-7; t=t[ok];nr=nr[ok]/a[ok,None];c=cols[ok]
    glass=(c[:,3]>.2)|(o['cls']=='IfcPlate')
    if 'panel' in n.lower() and o['cls']=='IfcPlate' and 'Glazed' not in n: glass=c[:,3]>.2
    add(L,'glass',t[glass],(.6,.8,.85))
    t,nr,c=t[~glass],nr[~glass],c[~glass][:,:3]
    if o['cls'] in('IfcSlab','IfcRoof'):
        cy=t[:,:,1].mean(1); cx=t[:,:,0].mean(1); cz=t[:,:,2].mean(1)
        up=nr[:,1]>.7; dn=nr[:,1]<-.7
        add(L,'slabup',t[up],(1,1,1)); add(L,'slabdn',t[dn],(1,1,1)); add(L,'solid',t[~up&~dn],(.8,.78,.74))
    else:
        for u in np.unique(c,axis=0) if len(c) else []:
            m=(c==u).all(1); add(L,'solid',t[m],u)
# ---- write meshes, int16 quantised (1mm-ish over 90m)
buf=bytearray(); hdr={'scale':90/65535,'off':[-10,-10,-50],'meshes':[],'doors':[],'levels':{str(i):Y['LEVEL 0%d'%i] for i in range(1,6)}}
def put(t,c):
    q=np.clip(np.round((t.reshape(-1,3)-np.array(hdr['off']))/hdr['scale']),0,65535).astype('<u2').tobytes()
    cc=np.clip(np.round(c*255),0,255).astype('u1').tobytes(); s=len(buf); buf.extend(q); 
    e=len(buf); buf.extend(cc)
    while len(buf)%4: buf.append(0)
    return dict(p=s,c=e,n=len(t))
for (L,m),v in sorted(G.items()):
    t=np.concatenate([a for a,_ in v]);c=np.concatenate([b for _,b in v]); hdr['meshes'].append(dict(level=L,mat=m,**put(t,c)))
for L,t,c in doors:
    lo,hh=t.reshape(-1,3).min(0),t.reshape(-1,3).max(0); d=hh-lo; ax=0 if d[0]>d[2] else 2; w=max(d[0],d[2]); ce=(lo+hh)/2
    if d[1]<1.2 or w>7: add; continue
    parts=[]
    pts=t.reshape(-1,3)[:,[0,2]]; q=pts-pts.mean(0); _,e=np.linalg.eigh(q.T@q); dr=e[:,1]; s=(t.mean(1)[:,[0,2]]-ce[[0,2]])@dr
    pp=(pts-ce[[0,2]])@dr; a,b=pp.min(),pp.max()
    halves=[(s<0,a),(s>=0,b)] if b-a>1.5 else [(np.ones(len(t),bool),a)]
    for m,h in halves:
        if not m.any(): continue
        g=c[m][:,3]>.2; piv=ce[[0,2]]+dr*h
        parts.append(dict(piv=[float(piv[0]),float(piv[1])],sgn=1 if h<0 else -1,solid=put(t[m][~g],c[m][~g][:,:3]),glass=put(t[m][g],c[m][g][:,:3])))
    hdr['doors'].append(dict(level=L,c=[float(x) for x in ce],lo=[float(x) for x in lo],hi=[float(x) for x in hh],w=float(b-a),parts=parts))
open(out+'/building.bin','wb').write(buf); 
# ---- collision grids, 10cm cells, origin (0,-44), 400x450
W,H,RES=400,460,.1; OX,OZ=0,-44
for L in(1,2,3,4):
    g=np.zeros((H,W),bool); fl=Y['LEVEL 0%d'%L]
    for o,l,v in kept:
        if o['cls'] in('IfcDoor','IfcStairFlight','IfcStair','IfcSlab','IfcCovering') or 'Elevator' in o['name']: continue
        lo,hh=v[:,1].min(),v[:,1].max()
        if hh<fl+.25 or lo>fl+1.8: continue
        t=v[o['f']]
        for z in(.3,.6,1.0,1.4,1.75):
            d=t[:,:,1]-(fl+z); s=d>0; m=s.any(1)&~s.all(1)
            for a,b in zip(t[m],d[m]):
                p=[]
                for i,j in((0,1),(1,2),(2,0)):
                    if(b[i]>0)!=(b[j]>0): k=b[i]/(b[i]-b[j]); p.append(a[i]+(a[j]-a[i])*k)
                if len(p)==2:
                    k=int(np.hypot(*(p[1]-p[0])[[0,2]])/.05)+2; q=np.linspace(p[0],p[1],k)
                    ix=((q[:,0]-OX)/RES).astype(int);iz=((q[:,2]-OZ)/RES).astype(int); ok=(ix>=0)&(ix<W)&(iz>=0)&(iz<H); g[iz[ok],ix[ok]]=True
    if L==1: g[int((-32+44)*10):int((-30.9+44)*10),32:52]=False
    Image.fromarray((g*255).astype('u1')).save(f'{out}/grid{L}.png')
hdr['grid']=dict(w=W,h=H,res=RES,ox=OX,oz=OZ)
fl=[(o['st'],o['name'],v.min(0).round(2).tolist(),v.max(0).round(2).tolist()) for o,l,v in kept if o['cls']=='IfcStairFlight' and l in(1,2,3)]
json.dump(hdr,open(out+'/building.json','w'),separators=(',',':'))
print('tris',sum(m['n'] for m in hdr['meshes']),'MB',len(buf)/1e6,'doors',len(hdr['doors']))
for m in hdr['meshes']: print(m['level'],m['mat'],m['n'])
for x in sorted(fl,key=str): print(x)
