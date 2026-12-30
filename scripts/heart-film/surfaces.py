"""Prepare display meshes for the film. Run once at the repository root."""
import gzip
import subprocess
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from skimage.measure import marching_cubes

dest = Path('work/beat/structures')
dest.mkdir(exist_ok=True, parents=True)


def coords(code):
    file = dest / (code + '.cif.gz')
    if not file.exists():
        subprocess.run(['curl','-fsSL','--retry','3','https://files.rcsb.org/download/'+file.name,'-o',file],check=True)
    entries = {}
    with gzip.open(file,'rt') as f:
        for line in f:
            if line.startswith('ATOM '):
                v = line.split()
                entries.setdefault(v[6],[]).append([float(x) for x in v[10:13]])
    return {k: np.array(v) for k,v in entries.items()}


def surface(name, groups, step):
    # Smooth the density over ~2 Å, bake soft crevice shading and keep normals across seams.
    with open(dest/(name+'.bin'),'wb') as f:
        for key,xyz in groups:
            origin = xyz.min(0)-10
            grid = (xyz-origin)/step
            density = np.zeros(np.ceil(grid.max(0)+11).astype(int),np.float32)
            np.add.at(density,tuple(grid.round().astype(int).T),1)
            field = gaussian_filter(density,1.94/step) / step**3
            pos,faces,n,_ = marching_cubes(field,0.032,gradient_direction='ascent')
            shade = map_coordinates(gaussian_filter(field,4.75/step),(pos+n*(2/step)).T,order=1)
            np.array([key,len(pos),faces.size],'<u4').tofile(f)
            np.column_stack([pos*step+origin,n,np.clip(1.19-12*shade,0.38,1)]).astype('<f4').tofile(f)
            faces.astype('<u4').tofile(f)


def fit(a,b):
    # Place the bound motor in the actin reference frame using matched backbone landmarks.
    u,_,v = np.linalg.svd((a-a.mean(0)).T@(b-b.mean(0)))
    if np.linalg.det(u@v)<0:
        u[:,-1] *= -1
    return lambda x: (x-a.mean(0))@u@v+b.mean(0)


def ca(code):
    result={}
    for line in gzip.open(dest/(code+'.cif.gz'),'rt'):
        if line.startswith('ATOM '):
            v = line.split()
            if v[3]=='CA':
                result.setdefault(v[6],{})[v[16]]=list(map(float,v[10:13]))
    return result


hcn=coords('6GYN')
surface('hcn', [(i,(p-[147.5,147.5,136])[:,[0,2,1]]*[1,-1,1]) for i,p in enumerate(hcn.values())],1.34)
thin=coords('6KN8')
motor=coords('8EFH')
a,b=ca('8EFH')['B'],ca('6KN8')
def local(q):
    return (q-[224,220,202])[:,[2,0,1]]

parts=[(i%2,local(thin[k])) for i,k in enumerate('ABCDEFGHIJKLMNO')]
for i,chains in enumerate([['P','Q','R','S'],['W','X','Y','Z'],['T','U','V'],['AA','BA','CA']]):
    parts.append((2+i,local(np.concatenate([thin[k] for k in chains]))))
for k in ['I']:
    keys=a.keys()&b[k].keys()
    x,y=[np.array([p[j] for j in keys]) for p in (a,b[k])]
    align=fit(x,y)
    q=local(align(motor['A']))
    print(k,len(keys),round(np.sqrt(np.square(align(x)-y).sum(1).mean()),1),q.mean(0).round())
    parts.append((12,q))
surface('filament',parts,1.55)


cav=coords('8HLP')
up=np.array([1.,0.,1.])/np.sqrt(2)
across=np.array([0.,1.,0.])
basis=np.column_stack([across,up,np.cross(across,up)])
surface('cav',[(i,(p-[163,164,164])@basis) for i,p in enumerate(cav.values())],1.48)
