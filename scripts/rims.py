"""Inset teaching lumens at the otherwise sealed ends of external heart vessels."""
from pathlib import Path
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

# Centre and outward normal of the end, estimated radius (mm), vessel colour.
ends = [
    ([-28.23,50.11,11.42],[-.52,.77,.37],3.52,1),
    ([-14.4,57.8,11.05],[-.19,.91,.38],2.88,1),
    ([-2.94,59.67,4.12],[.06,.94,.35],2.59,1),
    ([-42.04,37.95,.97],[-.41,.83,.38],5.59,-1),
    ([22.94,35.29,16.01],[.88,.20,.44],4.16,-1),
    ([33.15,24.22,-.78],[.88,.26,.4],3.44,1),
    ([36.8,12.7,-6.4],[.84,.026,.54],4.1,1),
    ([-13.,-59.,-4.],[.25,-.96,.11],5.8,-1),
    ([-47.51,7.28,-14.77],[-.87,-.50,-.01],3.68,1)
]

def apply(data,faces):
    pts=np.array(data[:,:6].copy().view('<i2'),float)/256
    shift=(pts.max(0)+pts.min(0))/2
    pts-=shift
    ns=data[:,6:9].view('i1').astype(float)/127
    uv=data[:,10:14].copy().view('<u2')/65535.
    rows=np.column_stack((pts,ns,uv,data[:,9],np.zeros(len(pts))))
    def unit(v):
        return v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-7)
    for o,d,r,col in ends:
        d=unit(np.array(d))
        # Locate the isolated tip in a local cylinder. Clip triangles precisely
        # at its base while interpolating the original seam-split UVs.
        center=np.array(o)-d*(1.5 if r>5.7 or o[0]==37.1 else .97)
        delta=rows[:,:3]-center
        height=np.einsum('ij,j->i',delta,d)
        near=np.einsum('ij,ij->i',delta,delta)<(r*1.55)**2
        above=(height>0)&near
        flags=above[faces]
        crossed=flags.any(1)&~flags.all(1)
        sub=faces[crossed]
        assert not np.any(~near[sub]), 'cut overlaps a neighbouring vessel'
        new=[]; end=[]; edge={}; segment=[]
        for face in sub:
            ids=[]; line=[]
            for a,b in zip(face,np.roll(face,-1)):
                if not above[a]:ids.append(a)
                if above[a]!=above[b]:
                    k=(min(a,b),max(a,b))
                    if k not in edge:
                        t=height[a]/(height[a]-height[b])
                        row=rows[a]*(1-t)+rows[b]*t
                        row[3:6]=unit(row[3:6])
                        edge[k]=len(rows)+len(new)
                        new.append(row)
                    ids.append(edge[k])
                    line.append(edge[k])
            end.extend([[ids[0],ids[i],ids[i+1]] for i in range(1,len(ids)-1)])
            segment.append(line)
        section=np.array(new)
        cut=np.asarray(segment)-len(rows)
        radius=section[:,:3]-center
        angle=unit(radius)
        # Check continuity across duplicated UV vertices.
        _,m=np.unique(np.rint(radius*512),axis=0,return_inverse=True)
        graph=m.ravel()[cut]
        n,c=connected_components(coo_matrix((np.ones(len(graph)),graph.T),shape=(m.max()+1,)*2),directed=False)
        print('tip',o[0],len(cut),'segments',n,'loop(s)',np.linalg.norm(radius,axis=1).min().round(1),np.linalg.norm(radius,axis=1).max().round(1))
        assert n==1
        # The incision transitions through a rounded lip to the shaded inner wall.
        layers=[section]
        for ratio,h,tint,light,nrad,nax in [
            (.995,.29,.06,234,1,.05),(.980,.43,.26,249,.91,.42),
            (.951,.51,.60,252,.52,.86),(.91,.54,.93,250,.04,1),
            (.79,.54,1.,233,-.06,1),(.762,.49,1.,208,-.7,.65),
            (.743,.35,1.,172,-1,.25),(.74,.10,1.,123,-1,0),
            (.735,-.55,1.,72,-1,0),(.73,-1.4,1.,46,-1,0),
            (.65,-r*.68,1.,13,-1,.1),(.52,-r*.82,1.,0,-.7,.5)]:
            add=section.copy()
            add[:,:3]=center+ratio*radius+h*d
            add[:,3:6]=unit(angle*nrad+nax*d)
            add[:,8]=light
            add[:,9]=col*tint
            layers.append(add)
        ids0=np.arange(len(section))+len(rows)
        bottom=len(rows)+len(section)*len(layers)
        for u,v in cut:
            a,b=ids0[u],ids0[v]
            if np.cross(section[v,:3]-section[u,:3],d)@radius[u]<0:a,b=b,a
            for _ in range(len(layers)-1):
                l=len(section)
                end.extend([[a,b,b+l],[a,b+l,a+l]])
                a+=l;b+=l
            end.append([a,b,bottom])
        rows=np.vstack([rows,*layers,np.r_[center-d*r*.82,d,0,0,0,col]])
        faces=np.vstack([faces[~flags.any(1)],np.array(end,dtype=np.int32)])
    out=np.zeros((len(rows),16),np.uint8)
    out[:,:6]=np.rint((rows[:,:3]+shift)*256).astype('<i2').view('u1')
    out[:,6:9]=np.rint(127*rows[:,3:6]).astype('i1').view('u1')
    out[:,9]=np.rint(rows[:,8])
    out[:,10:14]=np.rint(65535*rows[:,6:8]).astype('<u2').view('u1')
    out[:,14]=np.rint(rows[:,9]*127).astype('i1').view('u1')
    return out,faces

if __name__=='__main__':
    data=np.fromfile('work/heart.verts','u1').reshape(-1,16)
    faces=np.fromfile('work/heart.index','<i4').reshape(-1,3)
    out,f=apply(data,faces)
    out.tofile('work/tips.verts')
    f.tofile('work/tips.index')
