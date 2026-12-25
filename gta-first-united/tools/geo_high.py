import os
import ifcopenshell,ifcopenshell.geom,pickle,time,numpy as np,sys
import ifcopenshell.util.element as ue
k=int(sys.argv[1]); t=time.time()
f=ifcopenshell.open(os.environ["IFC_PATH"])
def st(e):
    c=ue.get_container(e)
    if c is None:
        p=ue.get_aggregate(e)
        if p: return st(p) if not p.is_a('IfcSpatialStructureElement') else p.Name
    return c.Name if c else None
cl=[['IfcPlate','IfcWindow','IfcRailing','IfcColumn','IfcRoof'],['IfcMember','IfcStairFlight'],['IfcWallStandardCase','IfcWall'],['IfcSlab','IfcBuildingElementProxy']][k]
low={'LEVEL P1','LEVEL 01','LEVEL 02','LEVEL 03','LEVEL 04','LEGEND'}
inc=[];S={}
for c in cl:
    for e in f.by_type(c):
        if not e.Representation: continue
        s=st(e); S[e.id()]=s
        n=e.Name or ''
        if s in low or any(q in n for q in('CabinetHandle','Model Text','Microwave','Dishwasher','Partition 4','Partition 3','ACC-','Bobrick','Fridge','RANGE','slantedPANEL')): continue
        inc.append(e)
print(k,len(inc),round(time.time()-t),flush=True)
s=ifcopenshell.geom.settings(); s.set('use-world-coords',True)
it=ifcopenshell.geom.iterator(s,f,2,include=inc); w=open(f'geo/high{k}.pks','wb'); n=0
if it.initialize():
    while True:
        o=it.get(); g=o.geometry; e=f.by_id(o.id)
        mats=[(m.name,tuple(m.diffuse.components) if hasattr(m.diffuse,'components') else None,m.transparency) for m in g.materials]
        pickle.dump(dict(id=o.id,cls=e.is_a(),name=e.Name or '',st=S[o.id],v=np.array(g.verts,'f4').reshape(-1,3),f=np.array(g.faces,'i4').reshape(-1,3),mi=np.array(g.material_ids,'i2'),mats=mats),w,4); w.flush(); n+=1
        if not it.next(): break
print(k,'complete',n,round(time.time()-t),flush=True)
