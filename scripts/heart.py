"""Extract CC0 glTF data and bake contact shading for each heart model."""
import json, sys
import subprocess
from pathlib import Path
import numpy as np
from scipy import sparse
from embreex.rtcore_scene import EmbreeScene
from embreex.mesh_construction import TriangleMesh

work = Path('work')
work.mkdir(exist_ok=True)

def occlusion(pos, normals, faces):
    scene = EmbreeScene()
    obj = TriangleMesh(scene, pos, faces)
    vertices = pos + normals * .045
    count = np.zeros(len(pos), np.float32)
    rng = np.random.default_rng(502)
    for _ in range(48):
        directions = rng.standard_normal(size=pos.shape, dtype=np.float32)
        directions /= np.linalg.norm(directions, axis=1)[:, None]
        count += scene.run(vertices, directions + normals) < 0
    ao = count / 48
    # Weld duplicate samples along UV seams for the ambient shading only.
    _, inverse = np.unique(np.rint(pos * 1000), axis=0, return_inverse=True)
    inverse = inverse.ravel()
    tri = inverse[faces]
    links = sparse.coo_matrix((np.ones(tri.size), (tri.ravel(), np.roll(tri,1,axis=1).ravel()))).tocsr()
    links = links + links.T
    weights = np.maximum(1,links.sum(1).A1)
    ao = np.bincount(inverse, weights=ao)/np.bincount(inverse)
    for _ in range(3):
        ao = ao*.42 + .58*(links@ao)/weights
    return ao[inverse]

options=json.loads(Path('scripts/models.json').read_text())
targets=[(key, options[key][0]) for key in sys.argv[1:]] or [('heart','human-heart'),('open','human-heart-cutaway')]
for key,slug in targets:
    path = work/((slug if key in options else key)+'.glb')
    if not path.is_file():
        url=f'https://grab3d.com/dl/{slug}/{slug}.glb'
        subprocess.run(['curl','--fail','--location','--retry','2',url,'-o',str(path)],check=True)
    data = path.read_bytes()
    length = int.from_bytes(data[12:16],'little')
    gltf = json.loads(data[20:20+length])
    assert gltf['nodes'][0]['extras']['license'] == 'CC0-1.0'
    def view(n):
        block = gltf['bufferViews'][n]
        offset = 28 + length + block.get('byteOffset',0)
        return data[offset:offset+block['byteLength']]
    mesh = gltf['meshes'][0]['primitives'][0]
    accessors = gltf['accessors']
    def array(accessor,width):
        a=accessors[accessor]
        b=a['bufferView']
        dtype=np.dtype({5126:'<f4',5125:'<u4',5123:'<u2'}[a['componentType']])
        return np.ndarray((a['count'],width),dtype,view(b),a.get('byteOffset',0),
          strides=(gltf['bufferViews'][b].get('byteStride',width*dtype.itemsize),dtype.itemsize))
    v=np.column_stack([array(mesh['attributes'][name],width) for name,width in [('POSITION',3),('NORMAL',3),('TEXCOORD_0',2)]])
    f=array(mesh['indices'],1).reshape(-1,3).astype('<i4')
    pos = np.ascontiguousarray(v[:,:3]*1000)
    normals = np.ascontiguousarray(v[:,3:6])
    if key in options:
        pos-=(pos.max(0)+pos.min(0))/2
        pos*=200/np.ptp(pos,axis=0).max()
    if key == 'muscle':
        from neutral_surface import neutral_muscle
        fascia = neutral_muscle(pos,normals,f)
    ao = occlusion(pos,normals,f)
    print(key,len(f),pos.min(0),pos.max(0),ao.mean(),flush=True)
    # 16-byte stride, millimetre positions encoded at 1/256 mm.
    out = np.zeros((len(pos),16),'u1')
    if key not in options: pos[:,1]-=65
    out[:,:6]=np.rint(pos*256).astype('<i2').view('u1').reshape(-1,6)
    out[:,6:9]=np.rint(normals*127).astype('i1').view('u1')
    out[:,9]=np.rint(ao*255)
    out[:,10:14]=np.ascontiguousarray(np.rint(v[:,6:8]*65535),dtype='<u2').view('u1')
    if key == 'muscle':
        out[:,14] = np.rint(fascia * 127)
    out.tofile(work/(key+'.verts'))
    f.tofile(work/(key+'.index'))
    for i,texture in enumerate(gltf['textures']):
        img=gltf['images'][texture['source']]
        assert img['mimeType']=='image/jpeg'
        (work/f'{key}{i}.jpg').write_bytes(view(img['bufferView']))
