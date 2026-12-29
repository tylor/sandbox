# native model -> metres: x ahead of the front axle, y out to the left, z up. Wheels stay round, ends and axles land on the official sizes.
import numpy as np,sys
from scipy.optimize import least_squares
from scipy.interpolate import PchipInterpolator as PC
D=sys.argv[1]; IN=.0254
SPEC={"o26":dict(L=191.7,W=74.0,M=82.9,H=67.5,wb=108.1,R=.362,ahead=.975,tr=(62.4,63.4)),"f26":dict(L=183.3,W=72.0,M=81.2,H=68.1,wb=105.1,R=.356,ahead=.955,tr=(61.8,62.0))}
for c,s in SPEC.items():
    v=np.fromfile(f"{D}/{c}.v.bin",np.float32).reshape(-1,8).astype(float);p=v[:,:3];p[:,1]-=(np.percentile(p[:,1],99.99)+np.percentile(p[:,1],.01))/2;p[:,2]-=p[:,2].min();ax={}
    for nm,g in(("r",-.322),("f",.322)):
        pts=[]
        for a in np.arange(g-.09,g+.09,.004):
            q=p[(p[:,0]>=a)&(p[:,0]<a+.004)&(np.abs(p[:,1])>.2)]
            if len(q):pts.append((a+.002,q[:,2].min()))
        pts=np.array(pts);pts=pts[pts[:,1]<.06];r=least_squares(lambda t:np.hypot(pts[:,0]-t[0],pts[:,1]-t[1])-t[2],[g,.09,.09],loss="soft_l1",f_scale=.001);ax[nm]=r.x
    R=(ax["f"][2]+ax["r"][2])/2; sw=s["R"]/R; Z=1.2*R; x0,x1=p[:,0].min(),p[:,0].max(); L=s["L"]*IN; wb=s["wb"]*IN; H=s["H"]*IN
    xf,xr=ax["f"][0],ax["r"][0]; behind=L-wb-s["ahead"]
    raw_ahead=(x1-xf)*L/(x1-x0)
    # split the overhangs the way the model does, unless told
    ah=s["ahead"]; print("==",c,"axles",ax["f"].round(4),ax["r"].round(4),"raw wheelbase as built",round((xf-xr)*L/(x1-x0),3),"official",round(wb,3),"front overhang",round(ah,3))
    fx=PC([x0,xr-Z,xr,xr+Z,xf-Z,xf,xf+Z,x1],[-wb-(L-wb-ah),-wb-Z*sw,-wb,-wb+Z*sw,-Z*sw,0,Z*sw,ah])
    zt=p[:,2].max(); body=np.percentile(np.abs(p[(p[:,2]>.5*R)&(p[:,2]<2.6*R),1]),99.6); sy=s["W"]/2*IN/body
    fz=PC([0,R,2.1*R,zt],[0,s["R"],s["R"]*2.1,H]); m=np.abs(p[:,1]).max(); print("scale wheels",round(sw,3),"length",round(L/(x1-x0),3),"width",round(sy,3),"height",round(H/zt,3),"| mirrors",round(m*sy*2/IN,1),"official",s["M"])
    q=np.stack([fx(p[:,0]),p[:,1]*sy,fz(p[:,2])],1); n=v[:,3:6]/np.stack([fx(p[:,0],1),np.full(len(p),sy),fz(p[:,2],1)],1); n/=np.linalg.norm(n,axis=1,keepdims=True)+1e-9
    np.concatenate([q,n,v[:,6:]],1).astype(np.float32).tofile(f"{D}/{c}.m.bin"); print("x",q[:,0].min().round(3),q[:,0].max().round(3),"stretch between axles",round(float(fx((xf+xr)/2,1)),2),"nose",round(float(fx(x1-.02,1)),2),"tail",round(float(fx(x0+.02,1)),2))
