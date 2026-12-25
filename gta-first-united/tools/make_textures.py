"""Brick weave (Debra Sparrow design, from drawing ASK-18-01) -> clean per-brick textures; house post photo -> cutouts."""
import sys,numpy as np,cv2
ref,out=sys.argv[1],sys.argv[2]
im=cv2.imread(ref+'/Brick-outdoor&lightwell mangle page 2.pdf.png')[:,:,:3]; k=im.shape[1]/1700
PAL=np.array([[250,247,240],[222,188,124],[146,70,70],[58,58,60]],float)  # aspen, goldenrod, ruby, charcoal (rgb)
REF=np.array([[252,252,252],[225,192,131],[149,74,74],[65,65,65]],float)
def weave(x0,x1,y0,y1,cols,rows,name,windows=()):
    a=im[int(y0*k):int(y1*k),int(x0*k):int(x1*k),::-1].astype(float); H,W=a.shape[:2]
    pw,ph=26,18; t=np.zeros((rows*ph,cols*pw,4),'u1'); rng=np.random.default_rng(3); idx=np.zeros((rows,cols),int)
    for r in range(rows):
        for c in range(cols):
            b=a[int((r+.2)*H/rows):max(int((r+.8)*H/rows),int((r+.2)*H/rows)+1),int((c+.12)*W/cols):int((c+.88)*W/cols)+1].reshape(-1,3)
            d=((b[:,None]-REF[None])**2).sum(2); near=d.min(1)<2600; v=np.bincount(d.argmin(1)[near],minlength=4) if near.any() else [1,0,0,0]; idx[r,c]=int(np.argmax(v))
    if name=='weave_long': idx[37:43,126:138]=3; idx[35,28:44]=np.where(idx[36,28:44]==3,3,idx[35,28:44])
    for r in range(1,rows-1):  # dashed drafting lines leave alternating bricks: take the row below
        if (np.diff(idx[r])!=0).sum()>cols*.3 and cols<20: idx[r]=idx[r+1]
    for r in range(rows):
        for c in range(cols):
            col=PAL[idx[r,c]]*(1+rng.normal(0,.025)); y,x=r*ph,c*pw
            t[y:y+ph,x:x+pw]=[*(np.clip(col,0,255)),255]; t[y+ph-2:y+ph,x:x+pw]=[188,184,176,255]
            if (c+r)%2==0: t[y:y+ph,x:x+2]=[188,184,176,255]
    for (a0,b0,a1,b1) in windows:
        X=lambda q:int((q-x0)/(x1-x0)*t.shape[1]);Yy=lambda q:int((q-y0)/(y1-y0)*t.shape[0]); t[Yy(b0)-10:Yy(b1)+16,X(a0)-8:X(a1)+8,3]=0
    cv2.imwrite(f'{out}/{name}.png',t[:,:,[2,1,0,3]]); print(name,t.shape,np.bincount(idx.ravel()))
W=[(345,348,411,449),(553,348,620,449),(769,348,835,449),(979,348,1045,449),(1195,348,1261,449)]
weave(265,1322,198,547,157,80,'weave_long',W)
weave(827,904,728,1079,11,80,'weave_endL'); weave(1283,1355,728,1079,11,80,'weave_endR')
# posts: hand-traced outlines on the 867px-wide photo, so no carving detail is lost
p=cv2.imread(ref+'/posts_full.jpg'); f=p.shape[1]/867
POLY=[[(165,250),(207,247),(212,282),(249,280),(250,243),(305,250),(302,345),(306,395),(294,402),(294,464),(315,480),(316,515),(306,523),(301,640),(308,885),(314,985),(313,1019),(153,1019),(155,980),(161,890),(154,880),(158,840),(163,700),(160,522),(156,480),(183,466),(183,397),(168,392)],
[(379,312),(382,262),(400,232),(425,224),(455,232),(472,262),(477,318),(468,325),(477,365),(475,400),(462,440),(474,455),(482,560),(482,650),(475,665),(477,860),(498,866),(498,893),(494,898),(495,1019),(368,1019),(374,896),(363,893),(363,866),(384,860),(383,665),(371,600),(376,540),(380,480),(378,455),(398,440),(388,402),(376,398),(376,362),(388,350),(386,322)],
[(557,246),(600,242),(615,238),(670,238),(706,236),(707,280),(711,330),(704,420),(712,470),(712,520),(708,525),(708,910),(715,925),(714,1022),(559,1022),(559,925),(562,915),(562,525),(557,520),(557,470),(564,460),(558,420),(557,330)]]
for i,q in enumerate(POLY):
    q=np.array(q); x0,y0=q.min(0);x1,y1=q.max(0)
    c=p[int(y0*f):int(y1*f),int(x0*f):int(x1*f)]; m=np.zeros(c.shape[:2],'u1'); cv2.fillPoly(m,[((q-[x0,y0])*f).astype(int)],255); m=cv2.GaussianBlur(m,(5,5),0)
    r=cv2.resize(np.dstack([c,m]),(320,int(320*c.shape[0]/c.shape[1])),interpolation=cv2.INTER_AREA); cv2.imwrite(f'{out}/post{i}.png',r); print('post',r.shape)
