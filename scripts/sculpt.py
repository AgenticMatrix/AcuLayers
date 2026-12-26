"""Generate independent 3-D teaching studies in millimetres. Y up, +Z anterior."""
from pathlib import Path
import sys
import numpy as np
from numpy import sin,cos,pi,exp,sqrt
from scipy import sparse
from scipy.interpolate import CubicSpline, PchipInterpolator
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter1d
from scipy.spatial.transform import Rotation
import trimesh
from embreex.rtcore_scene import EmbreeScene
from embreex.mesh_construction import TriangleMesh

P=Path('work')
A=np.array
pieces=[]
# Material slots match src/tissue.js. The last vertex byte stores local relief.
M='red blue duct fat cartilage bone gut muscle tendon nerve lung gland kidney spleen bile testis tongue follicle cord pink lining liver orange grey dark pulp white mucosa vein iris'.split()
def emit(v,f,kind,relief=0):
    v=np.asarray(v).reshape(-1,3)
    pieces.append([v,np.asarray(f,dtype='i4').reshape(-1,3),M.index(kind),np.broadcast_to(relief,(len(v),)).copy()])
    return v
def normals(v,f):
    tri=v[f]
    face=np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
    n=np.column_stack([np.bincount(f.ravel(),weights=np.repeat(c,3),minlength=len(v)) for c in face.T])
    return unit(n)
def unit(v):
    return v/np.maximum(1e-10,np.linalg.norm(v,axis=-1,keepdims=True))
def rot(deg):
    return Rotation.from_euler('xyz',deg,degrees=True).as_matrix().T
def wave(v,s):
    x,y,z=(v/s).T
    return (sin(x+sin(y*1.7)+z*.62)*cos(y-z*.72)+.55*cos(y*1.6+x*.73)*sin(z*1.53)+.37*cos(2.6*x-y+.48*z))
def grid(rows,cols):
    a=np.arange((rows-1)*cols)
    b=a+1-(a%cols==cols-1)*cols
    return np.concatenate([np.stack([a,b,a+cols],1),np.stack([b,b+cols,a+cols],1)])
def ball(c,r,kind,tilt=(0,0,0),n=72,warp=None,grain=0):
    rows=n//2+1
    a,b=np.meshgrid(np.arange(n)*2*pi/n,np.linspace(-pi/2+.0001,pi/2-.0001,rows))
    v=np.stack([sin(a)*cos(b),sin(b),cos(a)*cos(b)],-1).reshape(-1,3)
    if warp is not None:v=warp(*v.T)
    if grain:v*=1+grain*wave(v,.19)[:,None]+grain*.37*wave(v,.064)[:,None]
    return emit((v*r)@rot(tilt)+c,grid(rows,n),kind)
def tube(path,r,kind,n=18,steps=0,rings=None,ridge=0,openend=False,capped=False):
    if openend and capped:raise ValueError("A tube end cannot be both open and capped")
    p=A(path,dtype=float)
    if not steps:steps=max(len(p)*5,14)
    t=np.linspace(0,1,steps)
    points=CubicSpline(np.linspace(0,1,len(p)),p,bc_type='natural')(t)
    def interp(x):
        if np.isscalar(x):return np.full(steps,x)
        return PchipInterpolator(np.linspace(0,1,len(x)),x)(t)
    radii=interp(r)
    tangent=unit(np.gradient(points,axis=0))
    bx=np.zeros_like(tangent)
    bx[0]=unit(np.cross(tangent[0],np.eye(3)[np.argmin(abs(tangent[0]))]))
    for i in range(1,steps):
        tmp=bx[i-1]-tangent[i]*np.dot(tangent[i],bx[i-1])
        bx[i]=tmp/max(1.e-9,np.linalg.norm(tmp))
    by=np.cross(tangent,bx)
    a=np.arange(n)*2*pi/n
    basis=cos(a)[None,:,None]*bx[:,None,:]+sin(a)[None,:,None]*by[:,None,:]
    rel=0
    R=radii[:,None]*(1+ridge*(sin(a*9+.8*sin(t[:,None]*9))+.44*sin(a*13+t[:,None]*2)))
    if rings:
        freq,amp=rings
        rel=np.broadcast_to((.5+.5*cos(t[:,None]*2*pi*freq+.25*sin(3*a)))**2,(steps,n))
        R=R*(1-amp*rel)
    v=points[:,None,:]+basis*R[:,:,None]
    faces=grid(steps,n)
    if capped:
        # Close the two ends of a small surface vessel using its rim vertices.
        start=np.arange(n)
        end=start+(steps-1)*n
        faces=np.vstack([faces,
                         np.stack([np.roll(start,-1),start,np.full(n,steps*n)],1),
                         np.stack([end,np.roll(end,-1),np.full(n,steps*n+1)],1)])
        if rings:rel=np.append(rel,[0,0])
        v=np.vstack([v.reshape(-1,3),points[[0,-1]]])
    emit(v,faces,kind,np.asarray(rel).reshape(-1))
    if openend:
        for end,sign in [(0,1),(-1,-1)]:
            rim=v[end]-points[end]
            # Turn a tube end inward, ending in a recessed dark disk.
            levels=np.array([1,.96,.80,.74,.72,.69,.001])
            depth=np.array([0,-.035,-.05,.015,.22,.7,.72])
            vv=points[end]+levels[:,None,None]*rim[None,:,:]+(depth*sign*radii[end])[:,None,None]*tangent[end]
            ff=grid(len(levels),n)
            emit(vv,ff[:,::sign],kind,np.repeat([0,0,0,.23,.72,1,1],n))
    return points
def read(name,attributes=None):
    with open(P/(name+'.base'),'rb') as fp:
        n,k=np.fromfile(fp,'<u4',2)
        raw=np.fromfile(fp,'<i2',n*6).reshape(-1,6)
        v=raw[:,:3].astype(float)/16
        if name=='colon' and attributes is not None:
            attributes['band']=raw[:,5].view('<u2')/32
        f=np.fromfile(fp,'<i4',k).reshape(-1,3)
    return v,f
def atlas(name,kind,levels=2,tilt=(0,0,0),grain=0,scale=1,offset=0):
    attributes={}
    v,f=read(name,attributes)
    v=((v-(v.max(0)+v.min(0))/2)*scale)@rot(tilt)
    for _ in range(levels):
        v,f,attributes=trimesh.remesh.subdivide(v,f,vertex_attributes=attributes)
        links=adj(v,f,False)
        avg=sparse.diags(1/np.maximum(1,links.sum(1).A1))@links
        for j in range(3):
            v+=.49*(avg@v-v)
            v-=.15*(avg@v-v)
    if grain:
        q=max(np.ptp(v,axis=0))
        v+=normals(v,f)*(grain*(wave(v,q/25)+wave(v,q/77)*.35))[:,None]
    relief=0
    if 'band' in attributes:
        distance=attributes['band']
        for _ in range(2):
            distance=.5*distance+.5*(avg@distance)
        relief=np.clip((3.4-distance)/2.4,0,1)
        relief=relief*relief*(3-2*relief)
        v+=normals(v,f)*(.78*relief[:,None])
    emit(v+offset,f,kind,relief)
    return pieces[-1]
def adj(v,f,weighted=True):
    a=np.sort(np.vstack((f[:,[0,1]],f[:,[1,2]],f[:,[0,2]])),1)
    i,j=np.unique(a,axis=0).T
    w=np.linalg.norm(v[i]-v[j],axis=1) if weighted else np.ones(len(i))
    g=sparse.coo_matrix((w,(i,j)),shape=(len(v),len(v))).tocsr()
    return g+g.T
def network(obj,origin,rad,num=26,maxlen=1.2,kind='red',organic=False):
    """Grow a tapering vascular tree along the mesh, sharing branch segments."""
    v,f=obj[:2]
    size=np.ptp(v,axis=0).max()
    center=(v.min(0)+v.max(0))/2
    anchor=np.argmin(np.linalg.norm((v-center)/np.maximum(np.ptp(v,axis=0),1)-origin,axis=1))
    graph=adj(v,f)
    graph.data*=rng.uniform(.84,1.24,len(graph.data))
    d,prev=dijkstra(graph,indices=anchor,return_predecessors=True,limit=maxlen*size)
    ends=np.where(np.isfinite(d)&(d>.12*size))[0]
    if len(ends)<2:return
    used={anchor:rad}
    N=normals(v,f)
    if organic:
        tree=cKDTree(v)
    for j in rng.choice(ends,min(num,len(ends)),replace=False):
        path=[]
        while j not in used and j>=0:
            path.append(j)
            j=prev[j]
        if len(path)<5 or j<0:continue
        path.append(j)
        path.reverse()
        start=used[j]*rng.uniform(.56,.97)
        if start<.095*rad:continue
        rr=np.linspace(start,rad*.034,len(path))
        pts=v[path]+N[path]*(rr*.23)[:,None]
        if organic:
            # Offset branches along the wall, then project back to the local
            # tangent plane. Shared vertices receive the same displacement.
            u=v[path]
            delta=np.stack([wave(u+a,6) for a in (0,41,84)],1)*2.7
            u=gaussian_filter1d(u+delta,1.65,axis=0,mode='nearest')
            hit=tree.query(u)[1]
            d=((u-v[hit])*N[hit]).sum(1)
            pts=u+(rr*.17-d)[:,None]*N[hit]
        pts=gaussian_filter1d(pts,.85,axis=0,mode='nearest')
        tube(pts,rr,kind,n=9,steps=len(path)*2)
        used.update(zip(path[1:],rr[1:]))
def bake(name):
    nv=np.cumsum([0]+[len(p[0]) for p in pieces])
    v=np.concatenate([p[0] for p in pieces])
    f=np.concatenate([p[1]+i for i,p in zip(nv,pieces)])
    slot=np.concatenate([np.full(len(p[0]),p[2]) for p in pieces])
    rel=np.concatenate([p[3] for p in pieces])
    if name in ('tongue','tongueMuscles'):
        # Both meshes share the skull's frame, including the dissection's
        # hyoid and mandibular landmarks. Never centre the two independently.
        scale,center=80,[0,1524,34]
    else:
        scale,center=np.ptp(v,axis=0).max(),(v.min(0)+v.max(0))/2
    v=(v-center)*(200/scale)
    n=normals(v,f)
    scene=EmbreeScene()
    mesh=TriangleMesh(scene,np.float32(v),np.int32(f))
    orig=np.float32(v+.05*n)
    ao=np.zeros(len(v))
    rays=22
    for _ in range(rays):
        ray=unit(rng.standard_normal(v.shape))+n
        ao+=scene.run(orig,np.float32(ray))<0
    ao/=rays
    links=sparse.coo_matrix((np.ones(f.size),(f.ravel(),np.roll(f,1,axis=1).ravel())),shape=(len(v),len(v))).tocsr()
    links=links+links.T
    avg=sparse.diags(1/np.maximum(1,links.sum(1).A1))@links
    for _ in range(3):ao=ao*.48+.52*(avg@ao)
    out=np.zeros((len(v),12),'u1')
    out[:,:6]=np.ascontiguousarray(np.rint(v*256),dtype='<i2').view('u1')
    out[:,6:9]=np.rint(n*127).astype('i1').view('u1')
    out[:,9]=np.rint(255*ao)
    out[:,10]=slot
    out[:,11]=np.rint(255*rel)
    print(name,len(f),len(v),'scale',scale,flush=True)
    with open(P/(name+'.study'),'wb') as fp:
        np.array([len(v),f.size],'<u4').tofile(fp)
        out.tofile(fp)
        f.astype("<u4").tofile(fp)
def digestive(name):
    if name=='spleen':
        sh=atlas('spleen','spleen',4,(6,26,0),.31)
        for slot,y,d in [('red',6,3),('blue',0,5)]:
            tube([[-49,y,19],[-38,y-2,17],[-30,y+1,19],[-19,y,14],[-10,y-3,3]],[d,d,d*.9,d*.72,1],slot,40,58,openend=True)
            for i in range(5):
                yy=(i-2)*7
                tube([[-26,y,17],[-19,y+yy*.38,16],[-14+i*3,y+yy*.74,13],[-11+i*4,y+yy,2]],[2,1.6,.9,.22],slot)
        network(sh,[-.17,.08,.45],1.15,64,kind='vein')
        network(sh,[-.11,-.04,.4],.9,58)
    elif name in ['bowel','colon']:
        sh=atlas(name,'gut' if name=='bowel' else 'pink',2,grain=.47)
        for i in range(8):
            network(sh,[rng.uniform(-.39,.39),rng.uniform(-.4,.38),.34],1.1,22,.28,'vein' if i%2 else 'red')
        if name=='colon':
            # Small fat-filled appendages following two longitudinal bands.
            v=sh[0]
            for s in [-1,1]:
                for y in np.linspace(4,116,14):
                    a=v[(abs(v[:,1]-y)<2)&(v[:,0]*s>58)]
                    if len(a):
                        p=a[np.argmax(a[:,2]-.58*abs(a[:,0]-s*84))]
                        ball(p,A([3,5,3])*rng.uniform(.76,1.25)*np.ones(3),'fat',(0,0,16*s),20,grain=.07)
    elif name=='gall':
        sh=atlas('gall','bile',3,(17,-30,0),.13)
        v=sh[0]
        x,y,z=v[v[:,1].argmax()]
        tube([[x-1,y-2,z],[x+4,y+1,z],[x+9,y+.6,z-1],[x+15,y-2,z-1],[x+18,y-6,z-2]],2.1,'duct',32,48,(7,.16))
        tube([[x+17,y+8,z-2],[x+18,y,z-2],[x+18,y-8,z-2],[x+17,y-15,z-1],[x+19,y-25,z]],[2.6,2.3,2.7,3,3.2],'bile',40,48,openend=True)
        network(sh,[.49,.5,.12],1.2,80,1.5)
        network(sh,[.39,.35,-.2],.92,38,1.1,'vein')
    elif name=='stomachShell':
        sh=atlas('stomach','pink',4,grain=.53)
        network(sh,[-.19,.46,.2],2.8,110,1.3)
        network(sh,[.22,-.41,.3],2.35,115,1.1,'vein')
    elif name=='food':
        path=[[0,124,-3],[-3,97,0],[0,50,0],[1,0,2],[-2,-55,7],[3,-102,4],[13,-127,12]]
        tube(path,[12,9,10,11,9,12,14],'muscle',108,340,ridge=.043,openend=True)
        for i in range(28):
            t=np.linspace(0,1,72)
            v=CubicSpline(np.linspace(0,1,len(path)),path,bc_type='natural')(t)
            a=i*pi/14+1.1*t+.125*sin(t*12+i)
            r=PchipInterpolator(np.linspace(0,1,len(path)),[12,9,10,11,9,12,14])(t)
            v[:,0]+=r*sin(a)
            v[:,2]+=r*cos(a)
            tube(v,.49 if i%11 else .89,'pink' if i%11 else 'vein',9,96)
    elif name=='tongue':
        from tongue import tongue
        v,f,tone=tongue(rng)
        emit(v,f,'tongue',tone)
    elif name=='tongueMuscles':
        from tongue import tongue_muscles
        tongue_muscles(emit,read('skull'))
    elif name=='villi':
        # A small patch of intestinal mucosa with villi sharing a common base.
        ball([0,-.31,0],[1.65,.38,1.1],'muscle',n=144,grain=.04)
        ball([0,-.18,0],[1.65,.35,1.11],'pink',n=144,grain=.045)
        for j in range(-5,6):
            for i in range(-8,9):
                x,z=.188*i+.04*(j%2),j*.18
                d=(x/1.58)**2+(z/1.04)**2
                if d>.95:continue
                y=-.20+.33*sqrt(1-d)
                h=rng.uniform(.44,.83)
                dx=rng.uniform(-.08,.08)
                tube([[x,y-.04,z],[x+dx*.3,y+h*.36,z],[x+dx*.85,y+h*.76,z+.02],[x+dx,y+h,z+.04]],[.088,.096,.086,.071,.058,.048,.006],'lining' if i%3 else 'pink',28,36,ridge=.04)
    elif name=='diaphragm':
        sh=atlas(name,'muscle',3,(32,0,0),.51)
        v=sh[0]
        sh[3]=np.clip(1.7-np.hypot(v[:,0]/80,(v[:,1]-37)/68),0,1)
        network(sh,[0,.3,.36],1.9,105)
        network(sh,[0,.19,.4],1.4,68,kind='vein')
def renal(name):
    if name=='kidneys':
        sh=atlas('kidney','kidney',3,grain=.29)
        for s in [-1,1]:
            network(sh,[.21*s,.06,.2],1.75,72)
            for y,z,k,r in [(4,0,'red',3.6),(-4,7,'blue',5.3)]:
                tube([[s*9,y,z],[s*26,y+1,z],[s*39,y+s*4,z-3],[s*53,y+s*5,z-1]],[r,r*.94,r*.85,r*.5],k,40,54,openend=True)
            tube([[s*54,-1,0],[s*39,-9,6],[s*42,-28,9],[s*40,-58,13]],[9,5,3.7,3.3,3.1],'duct',38,56,openend=True)
    if name=='ureter':
        atlas(name,'duct',3,grain=.14)
    if name=='bladder':
        def shape(x,y,z):return np.stack([x*(1+.16*y),y+.06*z,z*(1+.19*y)],1)
        v=ball([0,0,0],[42,40,34],'pink',n=240,warp=shape,grain=.025)
        sh=pieces[-1]
        tube([[0,-28,0],[0,-37,-1],[0,-45,0],[0,-62,1]],[16,11,7,6,5],'duct',56,64,ridge=.028)
        for s in [-1,1]:
            tube([[s*51,38,-17],[s*47,14,-21],[s*42,-9,-21],[s*31,-20,-18],[s*19,-18,-8]],[3.6,3.2,3.6,3.4,2.6],'duct',40,64,ridge=.03,openend=True)
            network(sh,[s*.39,-.18,.22],.61,43,.82,'vein',True)
            network(sh,[s*.32,-.16,.22],.86,53,.83,organic=True)
    if name=='adrenal':
        sh=atlas('adrenal','fat',3,grain=.26)
        for s in [-1,1]:
            network(sh,[s*.29,-.12,.14],1.2,65,.38)
            network(sh,[s*.29,-.17,.1],.86,38,.38,'vein')
def nervous(name):
    if name=='hindbrain':
        sh=atlas(name,'pink',2,(0,163,0),.4)
        v=sh[0]
        ridge=cos(v[:,1]*2.96+.029*v[:,0]**2+.13*v[:,2]+wave(v,5))
        amount=np.clip((np.abs(v[:,0])-6)/10,0,1)
        v+=normals(v,sh[1])*(amount*ridge*.48)[:,None]
        sh[3]=amount*(.5-.5*ridge)
        for s in [-1,1]:network(sh,[s*.145,0,.24],1.34,90,1.05)
    if name=='spinal':
        path=[[0,220,13],[0,165,10],[0,92,-9],[0,-45,-17],[0,-139,-8],[0,-203,5],[0,-229,9]]
        p=tube(path,[5,7.6,5.8,4.8,5,7.2,5,.2],'cord',96,460,ridge=.016)
        tube(p[::5]+[0,0,5.2],.62,'red',14,180)
        for s in [-1,1]:
            for i,y in enumerate(np.r_[np.linspace(208,122,8),np.linspace(111,-92,12),np.linspace(-110,-195,11)]):
                z=p[np.argmin(abs(p[:,1]-y)),2]
                drop=5+max(0,110-y)*.1+(max(0,-98-y)*.36)
                for j in [-1,1]:
                    for b in [-2,0,2]:
                        tube([[s*3,y+b,z+2*j],[s*8,y+b*.72-1,z+4*j],[s*15,y-drop*.64,z+j*2],[s*20,y-drop,z]],[.62,.78,1,1.5],'nerve',10,18)
                ball([s*18.5,y-drop*.91,z+1],[4.6,2.1,2.2],'nerve',(0,0,-s*34),28)
                tube([[s*20,y-drop,z],[s*26,y-drop-2,z-2],[s*33,y-drop-6,z-4]],[1.5,1.66,1.04],'nerve',14)
            for a in np.arange(8):
                tube([[s*2,-178+a*3,2],[s*(5+a),-212,6+a],[s*(2+a*.9),-250,8+a],[s*(2+a*1.3),-290+a*3,14+a]],.67,'nerve',10,40)
    if name=='pituitary':
        for s,kind in [(1,'gland'),(-1,'pink')]:
            v=ball([s*2.1,0,0],[3.7 if s>0 else 4.9,4.7,6.5],kind,(0,0,s*12),174,grain=.018)
            network(pieces[-1],[0,.38,.22],.136,78,.98)
        tube([[0,10,-1],[.4,7,0],[1,5,0],[1,2,0]],[1.9,1.35,1.65,2.4],'cord',68,76,ridge=.04,openend=True)
        for s in [-1,1]:
            tube([[1.7*s,9,.35],[1.4*s,7,1],[2*s,4,1.9],[4*s,2,2.2]],[.18,.24,.31,.23],'red',18,54)
    if name=='thymus':
        sh=atlas('thymus','pink',3,grain=.46)
        network(sh,[.21,.04,.35],.64,60)
        network(sh,[-.1,.11,.35],.54,68,1.3,'vein')
        v,f=sh[:2]
        for i in rng.choice(len(v),530,False):
            pos=v[i]
            ball(pos*.946,[1.4,2.25,1.5]*np.ones(3)*rng.uniform(.63,1.22),'pink',n=14,grain=.05)
def airway(name):
    if name=='trachea':
        from airway import study_surface
        v,f=study_surface(read)
        emit(v,f,'cartilage')
    if name=='thyroid':
        tube([[0,33,-9],[0,13,-7],[0,-19,-7],[0,-40,-5]],10,'cartilage',72,240,(13,.125),openend=True)
        # Thyroid cartilage: thin paired laminae and a superior notch.
        n,m=144,58
        b,a=np.meshgrid(np.linspace(0,1,m),np.linspace(-1.87,1.87,n),indexing='ij')
        y=25+15*b-5.8*exp(-a*a*17)*b**3+3*abs(a/1.87)**4
        r=12+4.6*b+2*exp(-a*a*8)
        x=r*sin(a)
        z=(r*.91)*cos(a)-7
        outer=np.stack([x,y,z],2)
        inner=outer.copy()
        inner[:,:,0]*=.91
        inner[:,:,2]=(inner[:,:,2]+7)*.91-7
        v=np.concatenate([outer,inner[::-1],outer[0:1]],axis=0)
        ff=grid(2*m+1,n)
        ff=ff[np.ptp(ff%n,axis=1)<n-1]
        emit(v,ff,'cartilage')
        for s in (-1,1):
            tube([[s*15,39,-11],[s*16,43,-12],[s*16,48,-14]],[1.9,1.6,.7],'cartilage',24,24)
        tube([[0,24,-7],[0,21,-7],[0,18,-7]],[11.7,12,11],'cartilage',72,30,openend=True)
        tube([[-20,-6,7],[-10,-8,7],[0,-9,6],[11,-7,7],[20,-6,7]],[9,6,5,6,9],'gland',48,76)
        for s in [-1,1]:
            v=ball([s*16,0,2],[10.4,26,11.7],'gland',(0,0,-s*11),184,grain=.051)
            sh=pieces[-1]
            network(sh,[0,.4,.18],.68,72,organic=True)
            network(sh,[0,-.4,.18],.56,54,1.2,'vein',True)
            tube([[s*24,33,0],[s*20,27,4],[s*18,20,8],[s*17,13,8]],[1.4,1,1,.5],'red',24,44,openend=True)
            for y in [10,-14]: ball([s*17,y,-8],[2.2,3.6,1.86],'fat',(0,0,s*12),48,grain=.035)
def vessels(name):
    if name=='aorta':
        tube([[-16,60,32],[-24,108,26],[-21,143,12],[4,163,0],[26,144,-13],[24,110,-20],[15,40,-19],[13,-65,-22],[6,-152,-22]],[15,14,13,13,12,11,10,9,8.4],'red',88,256,ridge=.008,openend=True)
        for x,y,z,m in [(-16,149,8,-36),(0,159,2,4),(17,153,-5,40)]:
            tube([[x,y,z],[x+(.5*m-x)*.44,169,z],[m*.85,185,z+5],[m,198,z+4]],[6,5,4,4],'red',40,50,openend=True)
        for s in [-1,1]:
            tube([[6,-150,-22],[6+s*9,-164,-20],[s*28,-184,-16],[s*41,-209,-17]],[7.8,6.9,6,5.2],'red',44,60,openend=True)
            tube([[14,-57,-21],[s*24,-58,-19],[s*54,-59,-18],[s*75,-65,-12]],[4,3.8,3.3,3.2],'red',36,40,openend=True)
            for i in range(9):
                y=106-17*i
                x=15+max(0,y)*.066
                tube([[x,y,-20],[x+s*13,y-2,-27],[x+s*27,y-4,-32],[x+s*51,y+3,-32],[x+s*61,y+1,-25]],[2,1.6,1.2,.77,.33],'red',14,38)
        for y in [-27,-44,-114]:
            tube([[12,y,-19],[12,y,-3],[12,y-7,8],[3,y-26,16]],[4.4,4.3,3.5,3],'red',32,44,openend=True)
    if name=='cava':
        tube([[-9,56,2],[-12,90,1],[-15,128,-3]],11,'blue',64,95,openend=True)
        tube([[-9,1,0],[-11,-43,-7],[-4,-95,-9],[0,-155,-10]],[13,11,11,10],'blue',64,160,openend=True)
        for s in [-1,1]:
            tube([[-15,124,-3],[s*26,133,0],[s*51,156,-6],[s*99,150,-4]],[8,7.6,7,5.8],'blue',44,90,openend=True)
            tube([[s*49,154,-6],[s*47,170,-6],[s*45,203,1]],[6,5.8,6.2],'blue',40,56,openend=True)
            tube([[0,-149,-10],[s*15,-164,-12],[s*41,-177,-16],[s*58,-206,-9]],[8,7.5,6.1,5.5],'blue',44,62,openend=True)
            tube([[-6,-67,-7],[s*24,-72,-7],[s*46,-71,-11],[s*68,-79,-15]],[6.5,5.8,5,4.6],'blue',38,60,openend=True)
            for i in range(4):
                y=-89-i*13
                tube([[-3,y,-9],[s*13,y-2,-12],[s*29,y-5,-22],[s*45,y,-17]],[2.1,1.6,1.1,.7],'blue',20,46)
def pelvic(name):
    if name in ('uterus',):
        if name=='uterus':
            def shape(x,y,z):
                return np.stack([x*(1+.36*y),y,z*(1+.29*y)],1)
            ball([0,1,0],[24,27,17],'pink',n=220,warp=shape,grain=.009)
            sh=pieces[-1]
            for s in [-1,1]:
                network(sh,[s*.37,-.2,.18],1.16,86)
                network(sh,[s*.35,.1,-.21],.76,50,kind='vein')
            tube([[0,-13,0],[0,-23,-2],[0,-28,-2],[0,-39,1]],[14,10,10,11,8],'pink',88,75,ridge=.018,openend=True)
        for s in [-1,1]:
            ball([s*47,-1,0],[10,14,8],'lining',(12,0,-s*32),116,grain=.046)
            sh=pieces[-1]
            network(sh,[s*-.32,-.1,.4],.6,53)
            for i in range(18):
                p=sh[0][rng.integers(0,len(sh[0]))]
                ball(p*.982,rng.uniform(.91,1.85),'lining',n=26)
            tube([[s*19,-1,-3],[s*27,-4,-3],[s*36,-7,-2],[s*45,-6,-2]],[2,2.4,2,1.5],'tendon',24,35)
            tube([[s*19,15,1],[s*32,21,-1],[s*40,20,1],[s*51,25,0],[s*61,22,-1],[s*65,12,0],[s*62,6,3]],[1.8,1.9,2,2.46,2.8,3.44,4.5],'pink',44,120,ridge=.027)
            for a in np.linspace(0,2*pi,22,endpoint=False):
                r=rng.uniform(7,13)
                tube([[s*(62+3*cos(a)),7,2+3*sin(a)],[s*(60+5*cos(a)),3,4+5*sin(a)],[s*(59+8*cos(a)),0,4+6*sin(a)],[s*(56+9*cos(a)),4-r,4+7*sin(a)]],[1.3,1.24,.88,.12],'gland',12,23,ridge=.04)
    if name=='prostate':
        tube([[0,35,-2],[0,12,0],[0,-7,2],[0,-29,6]],[8,4,3,3.4],'duct',56,72,openend=True)
        for s in [-1,1]:
            def shape(x,y,z):return np.stack([x*(1+.28*y),y,z*(1+.25*y)],1)
            ball([s*7,0,1],[14,16,15],'gland',(0,0,-s*10),176,shape,.02)
            network(pieces[-1],[s*.35,.31,.2],.68,58)
            tube([[s*4,1,-7],[s*11,12,-9],[s*19,22,-16],[s*20,34,-13]],[1.5,2,2.2,1.8],'duct',28,68,openend=True)
            for a in np.arange(7):
                ball([s*(10+1.7*a),12+2.8*a,-8-.38*a],[6-a*.39,5,5],'fat',(0,0,s*20),50,grain=.14)
    if name=='testis':
        for s in [-1,1]:
            y=-s*2
            ball([s*19,y,0],[13.4,20.5,14],'testis',(12,0,-s*7),180,grain=.011)
            sh=pieces[-1]
            network(sh,[s*.2,.43,.11],.61,68,1.09,'vein')
            network(sh,[s*.25,.33,.18],.45,61)
            tube([[s*18,20+y,0],[s*26,16+y,-6],[s*32,4+y,-4],[s*30,-11+y,-4],[s*24,-17+y,-4]],[5,5,3,3,4.4],'duct',56,190,(36,.24),.079)
            tube([[s*24,-17+y,-4],[s*32,-14+y,-6],[s*36,-7+y,-9],[s*32,14+y,-9],[s*23,26+y,-8],[s*20,44+y,-8]],[2.6,2,1.6,1.5,1.5,1.7],'duct',24,90,ridge=.04,openend=True)
            for j in range(9):
                y1=np.linspace(16,45,52)
                a=np.linspace(j*2.5,j*2.5+6,52)
                path=np.stack([s*(21-(y1-16)*.28)+cos(a)*2,y+y1,sin(a)*2+1],1)
                tube(path,.93,'vein' if j%4 else 'red',12,64)
def section(name):
    # Dissected ends of a short segment with the inner tubes extending past the outer layers.
    if name in ('arterialWall','venousWall','gutWall','ureterWall','foodWall'):
        vein=name=='venousWall'
        vessel=vein or name=='arterialWall'
        r={'arterialWall':11,'venousWall':12,'gutWall':23,'ureterWall':3,'foodWall':10}[name]
        kinds=['tendon','blue' if vein else 'red','lining'] if vessel else ['pink','muscle','fat','lining']
        sizes=([1,.925,.86] if vein else [1,.91,.73]) if vessel else [1,.93,.82,.735]
        for i,(k,q) in enumerate(zip(kinds,sizes)):
            n,m=220,142
            t,a=np.meshgrid(np.linspace(-1,1,m),np.arange(n)*2*pi/n,indexing='ij')
            last=i==len(kinds)-1
            end=(1.58-(len(kinds)-1-i)*.63)
            radius=q+.006*cos(37*a+3*t)+.009*sin(7*a+5*t)
            if not vessel and last:
                radius+=.047*cos(9*a+sin(5*t)) if name!='gutWall' else .077*cos(t*34+sin(3*a))
            sides=[]
            for thickness in [0,-.075 if last else sizes[i+1]-q-.015]:
                rr=radius+thickness
                x=(1.5+end)*.5*t+(end-1.5)*.5
                sides.append(np.stack([x,rr*cos(a),rr*sin(a)],-1))
            v=np.concatenate([sides[0],sides[1][::-1],sides[0][0:1]],0).reshape(-1,3)
            faces=grid(2*m+1,n)
            if name=='ureterWall':
                # Join each layer around its cut rim, leaving the lumen open.
                v=v[:-n]
                faces%=len(v)
            emit(v@rot((0,-33,27))*r,faces,k)
        for i in range(4):
            t=np.linspace(-1.42,-.35,50)
            a=.32*i+1+.18*cos(t*5+i)
            v=np.stack([t,cos(a),sin(a)],1)
            tube(v@rot((0,-33,27))*r,r*.021,'vein' if i%2 else 'red',12,50,capped=name=='ureterWall')
    if name in ('ovary','adrenalCut','bladderCut','spleenCut','uterusCut','testisCut'):
        # Concentric closed tissue shells with a front-facing dissection plane.
        dims,kinds,scales={
        'ovary':([18,10,8],['lining','pink','gland'],[1,.94,.57]),
        'adrenalCut':([20,11,6],['fat','orange','gland'],[1,.92,.55]),
        'bladderCut':([42,42,34],['pink','muscle','lining'],[1,.96,.84]),
        'spleenCut':([42,56,34],['spleen','pulp'],[1,.94]),
        'uterusCut':([24,36,17],['pink','muscle','lining','dark'],[1,.92,.64,.47]),
        'testisCut':([13,21,13],['testis','duct','orange'],[1,.93,.87])
        }[name]
        n=260
        for i,(kind,q) in enumerate(zip(kinds,scales)):
            m=108
            b,a=np.meshgrid(np.linspace(-pi/2,0,m),np.arange(n)*2*pi/n,indexing='ij')
            x,y,z=cos(b)*cos(a),cos(b)*sin(a),sin(b)
            if name=='uterusCut':
                x*=1+.50*y
                if i>1:x*=.7+.42*y
            if name=='adrenalCut':y+=.42*(1-x*x)
            if name=='bladderCut':x*=1+.12*y
            v=np.stack([x,y,z],-1)*dims*q
            v[:,:,2]+=i*dims[2]*.025
            cap=v[-1:]*[.0001,.0001,1]
            if name=='bladderCut':
                # Annular cut surface, with exposed mucosa inside.
                cap=v[-1:]*([.946,.946,1] if i==0 else [.864,.864,1] if i==1 else [.99,.99,1])
            if name=='uterusCut' and i==3:
                v[:,:,0]*=np.clip((v[:,:,1]+14)/22,.24,1.15)
            v=np.concatenate([v,np.broadcast_to(cap,(1,n,3))],0).reshape(-1,3)
            v+=.002*min(dims)*wave(v,min(dims)/7)[:,None]
            emit(v,grid(m+1,n),kind)
        if name=='ovary':
            for j in range(60):
                a=rng.uniform(0,2*pi)
                r=rng.uniform(.63,.88)
                ball([r*17*cos(a),r*9*sin(a),.35],rng.uniform(.26,.6),'lining',n=16)
            for x,y,r in [(-12,1,3.8),(-6,-5,2.1),(-7,5,2.4),(0,6,1.7),(8,1,4.7),(4,-6,1.5)]:
                ball([x,y,.5],[r,r,r*.32],'fat',n=50,grain=.04)
                ball([x,y,.68],[r*.81,r*.81,r*.31],'follicle',n=52)
                ball([x-r*.37,y,.7+r*.3],r*.19,'lining',n=32)
        if name=='spleenCut':
            for i in range(200):
                a=rng.uniform(0,pi*2)
                r=sqrt(rng.uniform(0,.81))
                ball([40*r*cos(a),54*r*sin(a),.78],rng.uniform(.48,1.86),'lining',n=16,grain=.122)
        if name=='bladderCut':
            tube([[0,-32,-3],[0,-40,-3],[0,-57,0]],[8,6,5],'duct',48,48,openend=True)
            for s in [-1,1]:
                tube([[s*52,36,-16],[s*44,0,-19],[s*31,-19,-12],[s*17,-16,-23]],3.8,'duct',36,60,openend=True)
            for a in np.linspace(0,2*pi,23,endpoint=False):
                t=np.linspace(.21,.832,31)
                path=np.stack([t*34*cos(a+.07*cos(t*18+a)),t*34*sin(a+.07*cos(t*17)),-26*sqrt(1.-t*t)+1.5],1)
                tube(path,[.4,1.3,1.7,1.1,.33],'lining',16,35)
        if name=='uterusCut':
            for s in [-1,1]:
                tube([[0,10,1],[s*9,13,1],[s*14,17,1],[s*23,18,1]],[3,2,1.5,.45],'dark',34,50)
            tube([[0,-9,1],[0,-19,1],[0,-27,1],[0,-35,1]],[2.6,1.9,1.3,1.8],'dark',26,42)
        if name=='testisCut':
            for i in range(67):
                t=np.linspace(0,1,53)
                a=rng.uniform(-2.3,2.3)
                v=np.stack([5-t*12*cos(a)+.61*sin(13*pi*t+i),t*14*sin(a)+.62*cos(10*pi*t+i),1.+.42*sin(9*t)],1)
                tube(v,.225,'fat',9,54)
            for a in np.linspace(-1.8,1.8,19):
                tube([[6,0,.9],[2,6*sin(a),1],[-11*cos(a),17*sin(a),1.2]],[.28,.22,.15],'tendon',14,27)
            tube([[-4,18,1],[8,17,0],[14,4,0],[13,-11,1],[6,-18,1]],[3,3.6,2,2.7,4],'duct',48,154,(37,.26),.079)
