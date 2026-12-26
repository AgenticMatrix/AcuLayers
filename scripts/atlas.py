"""Build web meshes from BodyParts3D 4.0 and the open-anatomy-3d meshes."""
import numpy as np
import bones
from neutral_surface import neutral_surface, neighbor_average, weld_skin
from face import shape_face
from intestine import wall
from pathlib import Path
import zipfile, collections, re, sys
import trimesh
from embreex.rtcore_scene import EmbreeScene
from embreex.mesh_construction import TriangleMesh
P=Path('work/processed')
P.mkdir(exist_ok=True)
parts=collections.defaultdict(set)
files={}
for nm,path in [('pele','parts'),('ele','source')]:
    for ln in open('work/'+nm):
        _,name,key=ln.strip().split('\t')
        parts[name].add(key)
    if zipfile.is_zipfile('work/'+path+'.zip'):
        z=zipfile.ZipFile('work/'+path+'.zip')
        for f in z.namelist():
            if f.endswith('.obj'): files[Path(f).stem]=(z,f)

def source(fid):
    z,f=files[fid]
    data=z.read(f).decode()
    vert=np.fromstring(data[data.index('\nv '):data.index('\nvn ')].replace('v ',''),sep=' ').reshape(-1,3)
    faces=np.fromstring(re.sub('//[0-9]+','',data[data.index('\nf '):].replace('f ','')),dtype=np.int32,sep=' ').reshape(-1,3)-1
    return trimesh.Trimesh(vert[:,[0,2,1]]*[1,1,-1]+shift,faces,process=False)
shift=0
s=source('FJ2810')
shift=-(s.bounds[0]+s.bounds[1])*.5
shift[1]=-s.bounds[0,1]
print('origin',shift,'meshes',len(files))

def raw(key,sex='male'):
    f=open('work/raw/'+sex+'_'+key+'.bin','rb')
    n,k=np.fromfile(f,'<u4',2)
    v=np.fromfile(f,'<f4',n*3).reshape(-1,3)
    ind=np.fromfile(f,'<u4',k).reshape(-1,3)
    return trimesh.Trimesh(v,ind,process=False)
def group(*names):
    return set.union(*(parts[name] for name in names))

def combine(ids):
    return trimesh.util.concatenate([source(k) for k in sorted(ids) if k in files])
def welded_part(fid):
    mesh=source(fid)
    mesh.merge_vertices()
    return mesh
def occlusion(v,f,norms,rays):
    scene=EmbreeScene()
    geom=TriangleMesh(scene,np.float32(v),np.int32(f))
    rng=np.random.default_rng(12)
    vl=np.float32(v+norms*.1)
    count=np.zeros(len(v))
    for _ in range(rays):
        d=rng.standard_normal((len(v),3))
        d/=np.linalg.norm(d,axis=1)[:,None]
        d=d+norms
        count+=scene.run(vl,np.float32(d))<0
    return count/rays
def bake(name,mesh,num=0,smooth=0,ao=0,flow=False):
    if len(sys.argv)>1 and name not in sys.argv[1:]: return
    bands=None
    tone=None
    if name == 'skull':
        mesh,tone=bones.skull(parts,welded_part)
    elif name == 'skeleton':
        mesh,tone=bones.skeleton(parts,welded_part)
    elif name == 'ureter':
        # OBJ normal seams split coincident vertices along both ducts and
        # their calyces. Join each side before the first smoothing pass.
        ducts=[welded_part(fid) for fid in sorted(mesh)]
        if len(ducts)!=2 or any(not m.is_volume or m.euler_number!=2 for m in ducts):
            raise ValueError("Expected two closed ureter surfaces")
        mesh=trimesh.util.concatenate(ducts)
    elif name in ('bowel', 'colon'):
        mesh,bands=wall(name,mesh,source)
    elif isinstance(mesh,set): mesh=combine(mesh)
    if num and len(mesh.faces)>num:mesh=mesh.simplify_quadric_decimation(face_count=num)
    mesh.remove_unreferenced_vertices()
    v=np.array(mesh.vertices)
    f=np.array(mesh.faces,dtype=np.int32)
    avg=neighbor_average(len(v),f)
    for _ in range(smooth):
        v+=.51*(avg@v-v)
        v-=.48*(avg@v-v)
    if name == 'skin':
        v,f=neutral_surface(v,f)
        v,f,tone=shape_face(v,f)
        mesh=trimesh.Trimesh(v,f,process=False)
        avg=neighbor_average(len(v),f)
    mesh.vertices=v
    n=np.asarray(mesh.vertex_normals)
    n=n*.64+.36*(avg@n)
    n/=np.maximum(.0001,np.linalg.norm(n,axis=1)[:,None])
    occ=np.ones(len(v))
    if ao:
        occ=occlusion(v,f,n,ao)
        for _ in range(3): occ=occ*.52+.48*(avg@occ)
    # Last two bytes store distance from the heart, smoothed on each vessel.
    x,y,z=v.T
    dist=np.sqrt((y-1310)**2+(x-13)**2+(z-10)**2)
    if flow:
        dist=np.where((abs(x)>154)&(y<1380),dist*.65+(1380-y+150)*.35,dist)
        for _ in range(18):dist=.4*dist+.6*(avg@dist)
    if name=='arch':dist=60+(y-1362)*.53+(31-z)*.72
    if name=='aorta':dist=118+1378-y
    if name=='cava':dist=np.where(y>1330,y-1320,1310-y)
    if name=='trunk':dist=35+(y-1334)*.76+(45-z)*.34
    if name in ('pulmA','pulmV'):dist=72+np.sqrt((x-14)**2+((y-1346)*.77)**2+((z-10)*.6)**2)
    # Colon vertices use the unused vascular distance channel for band
    # proximity. This survives compression and can be interpolated in studies.
    if bands is not None:
        dist=bands.query(v)[0]
    arr=np.zeros((len(v),12),np.uint8)
    arr[:,:6]=np.rint(v*16).astype('<i2').view(np.uint8).reshape(-1,6)
    arr[:,6:9]=np.rint(n*127).astype('i1').view(np.uint8)
    arr[:,9]=np.rint(occ*255)
    arr[:,10:]=np.rint(dist*32).astype('<u2').view(np.uint8).reshape(-1,2)
    if tone is not None:
        # Skin and bones carry material masks in the spare flow channel.
        arr[:,10:]=np.rint(tone*65535).astype('<u2').view(np.uint8).reshape(-1,2)
    if name == 'skin':
        arr,f=weld_skin(arr,f)
    with open(P/(name+'.bin'),'wb') as out:
        np.array([len(arr),f.size],'<u4').tofile(out)
        arr.tofile(out)
        f.tofile(out)
    print(name,len(f),np.round(mesh.bounds).astype(int).ravel(),round(occ.mean(),2),flush=True)

# Two renal branches are also listed under a pulmonary group in the source.
parts['pulmonary artery']-={'FJ2041','FJ2044'}
def build():
    outer=max(s.split(only_watertight=False,repair=False),key=lambda o:len(o.faces))
    outer.vertices+=shift
    bake('skin',outer,80000,5,96)
    bake('skeleton',None,ao=48)
    bake('skull',None,ao=48)
    bake('muscle',trimesh.util.concatenate([raw(line.split()[0]) for line in open('work/sizes').readlines()[29:70] if not 'diaphragm' in line]),125000,1)
    bake('diaphragm',raw('diaphragm'),6200,2,16)
    bake('brain',parts['brain']-group('cerebellum','brainstem'),87000,2,46)
    bake('hindbrain',group('cerebellum','brainstem'),18000,2,30)
    bake('heart',set('FJ'+str(i) for i in range(2417,2441))&parts['heart'],54000,2,64)
    bake('liver',set('FJ'+str(i) for i in range(2816,2825))&parts['liver'],26000,3,40)
    bake('bowel',parts['small intestine'],0,1,58)
    bake('colon',parts['large intestine'],0,1,50)
    if len(sys.argv) == 1 or {'trachea', 'bronchi'}.intersection(sys.argv):
        from airway import airway_parts
        for key, mesh in airway_parts(parts['segment of tracheobronchial tree'], source):
            bake(key, mesh, ao=20)
    bake('crown',group('coronary artery'),11500,1,10,True)
    bake('cardiac',group('cardiac vein','coronary sinus'),8500,1,10,True)
    bake('pulmA',parts['pulmonary artery'],17400,1,0,True)
    bake('pulmV',parts['pulmonary vein'],11100,1,0,True)
    bake('trunk',parts['pulmonary trunk'],0,1,20,True)
    bake('arch',group('arch of aorta','ascending aorta'),0,1,20,True)
    bake('aorta',parts['aorta']-group('arch of aorta','ascending aorta'),5000,1,10,True)
    for k,n in [('kidney','kidney'),('adrenal','adrenal gland'),('bladder','urinary bladder'),('pancreas','pancreas'),('thymus','thymus'),('stomach','stomach'),('gall','gallbladder'),('food','esophagus'),('ureter','ureter'),('prostate','prostate')]:
        if parts[n]&files.keys():bake(k,parts[n],14000,1,30)
    for k in ['spleen','pituitary gland']:
        if parts[k]&files.keys():bake(k.split()[0],parts[k],9000,1,24)
    for k in ['uterus','ovary_l','ovary_r','fallopian_tubes']:
        bake(k,raw(k,'female'),10000,1,20)
    bake('tongue',raw('tongue'),0,1,24)
    bake('eyes',trimesh.util.concatenate([raw(k) for k in ['eye_l','eye_r']]),12500,2,16)
    if 'FJ3645' in files:
        exc=group('pulmonary artery','pulmonary vein','coronary artery','cardiac vein','coronary sinus','pulmonary trunk','aorta','inferior vena cava','superior vena cava')
        bake('cava',group('inferior vena cava','superior vena cava'),8400,1,10,True)
        bake('artery',parts['artery']-exc,136000,1,0,True)
        bake('vein',parts['vein']-exc,99000,1,0,True)

if __name__=='__main__':build()
def cardiac_surface():
    # Reconstruct a continuous outer wall across the spaces between individual
    # ventricular wall segments. Limit the reconstruction to the lower heart.
    from scipy.spatial import ConvexHull
    from scipy.ndimage import gaussian_filter
    from skimage.measure import marching_cubes
    ids=group('left ventricle','right ventricle','coronary artery','cardiac vein')
    mesh=combine(ids)
    x,y,z=mesh.vertices.T
    pts=np.stack([x,y+.15*x,z],axis=1)
    origin=np.array([-40,1244,-44])
    resolution=.85
    vol=np.zeros((163,135,158))
    xx,zz=np.indices((163,158))*resolution
    xx+=origin[0];zz+=origin[2]
    for i in range(10,115):
        yp=i*resolution+origin[1]
        p=pts[abs(pts[:,1]-yp)<2.2][:,[0,2]]
        if len(p)<4: continue
        q=ConvexHull(p).equations
        interior=np.ones(xx.shape,dtype=bool)
        for a,b,c in q:
            interior&=(a*xx+b*zz+c<-1.35)
        vol[:,i,:]=interior
    v,f,_,_=marching_cubes(gaussian_filter(vol,3),.5)
    v=v*resolution+origin
    v[:,1]-=.15*v[:,0]
    m=trimesh.Trimesh(v,f)
    if m.volume<0:m.invert()
    base=combine(set('FJ'+str(i) for i in range(2417,2441))&parts['heart'])
    bake('heart',trimesh.util.concatenate([base,m]),44000,2,42)
    bake('crown',group('coronary artery','anterior interventricular branch of left coronary artery','trunk of right coronary artery','trunk of left coronary artery'),16600,2,10,True)
    def trim(m,limits):
        for i,(a,b) in enumerate(limits):
            for sign,num in [(1,a),(-1,b)]:
                o=np.zeros(3);o[i]=num
                m=m.slice_plane(o,np.eye(3)[i]*sign)
        return m
    bake('topA',trim(combine({'FJ3417','FJ3479','FJ3483'}), [(-19,40),(1372,1407),(-38,22)]),5000,0,10)
    bake('topV',combine(parts['superior vena cava']),0,1,12)
    base=trim(combine(parts['pulmonary artery']),[(-20,57),(1327,1380),(-23,47)])
    # Only keep the branches adjoining the trunk at the cut.
    pieces=base.split(only_watertight=False,repair=False)
    bake('pBase',trimesh.util.concatenate([m for m in pieces if len(m.faces)>100 and m.bounds[0,0]<37 and m.bounds[1,0]>9]),5700,0,10)
if __name__=='__main__' and (len(sys.argv)==1 or 'topA' in sys.argv):cardiac_surface()
