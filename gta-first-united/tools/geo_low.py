import ifcopenshell,ifcopenshell.geom,pickle,time,numpy as np,sys,threading,os
import ifcopenshell.util.element as ue
part=sys.argv[1]; t=time.time()
f=ifcopenshell.open(os.environ["IFC_PATH"])
def st(e):
    c=ue.get_container(e)
    if c is None:
        p=ue.get_aggregate(e)
        if p: return st(p) if not p.is_a('IfcSpatialStructureElement') else p.Name
    return c.Name if c else None
low={'LEVEL P1','LEVEL 01','LEVEL 02','LEVEL 03','LEVEL 04'}
els=[(e,st(e)) for e in f.by_type('IfcElement') if e.Representation and not e.is_a('IfcFeatureElement')]
def pick(e,s):
    if s in('LEGEND',): return None
    sl='slant' in (e.Name or '').lower() or 'brick' in (e.Name or '').lower()
    if sl: return 'brick'
    return 'low' if s in low else 'high'
inc=[e for e,s in els if pick(e,s)==part]; S={e.id():s for e,s in els}
print(part,len(inc),time.time()-t,flush=True)
s=ifcopenshell.geom.settings(); s.set('use-world-coords',True)
out=[];last=[time.time()]
def save():
    pickle.dump(list(out),open(f'geo/{part}.pkl','wb'),4)
    miss=set(e.id() for e in inc)-{o['id'] for o in out}
    print('saved',part,len(out),'missing',len(miss),[(i,f.by_id(i).is_a(),f.by_id(i).Name) for i in list(miss)[:12]],round(time.time()-t),flush=True)
def dog():
    while True:
        time.sleep(2)
        if time.time()-last[0]>25: save(); os._exit(0)
it=ifcopenshell.geom.iterator(s,f,3,include=inc)
threading.Thread(target=dog,daemon=True).start()
if it.initialize():
    while True:
        o=it.get(); g=o.geometry; e=f.by_id(o.id)
        mats=[(m.name,tuple(m.diffuse.components) if hasattr(m.diffuse,'components') else None,m.transparency) for m in g.materials]
        out.append(dict(id=o.id,cls=e.is_a(),name=e.Name or '',st=S[o.id],v=np.array(g.verts,'f4').reshape(-1,3),f=np.array(g.faces,'i4').reshape(-1,3),mi=np.array(g.material_ids,'i2'),mats=mats)); last[0]=time.time()
        if not it.next(): break
save()
