"""Restore the shared edges of the BodyParts3D bowel wall before smoothing."""
import numpy as np
import trimesh
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components


def _trim_cap(mesh, center, axis, depth):
    # The duodenum bends across the cutting plane twice. Only cut the patch
    # connected to the end disk, leaving the opposite limb of the bend intact.
    intersects = ((mesh.vertices - center) @ axis < depth)[mesh.faces].any(axis=1)
    edges = mesh.face_adjacency
    edges = edges[intersects[edges].all(axis=1)]
    graph = coo_matrix((np.ones(len(edges)), edges.T), shape=(len(mesh.faces),) * 2)
    _, label = connected_components(graph, directed=False)
    seed = np.linalg.norm(mesh.triangles_center - center, axis=1).argmin()
    local = np.flatnonzero(label == label[seed])
    v, f, _ = trimesh.intersections.slice_faces_plane(
        mesh.vertices, mesh.faces, axis, center + axis * depth, face_index=local
    )
    cut = trimesh.Trimesh(v, f)
    boundary = cut.edges_unique[np.bincount(cut.edges_unique_inverse) == 1]
    ring = np.unique(boundary)
    points = cut.vertices[ring]
    x, _, z = (points - points.mean(axis=0)).T
    return cut, ring, np.arctan2(z, x)


def _join_duodenum(duodenum, jejunum):
    # Centre and normal of the two opposing cut faces in atlas millimetres.
    center = np.array([25.4, 1098.9, 37.6])
    axis = np.array([-.218, .976, 0.])
    a, upper, first = _trim_cap(duodenum, center, axis, 1.95)
    b, lower, second = _trim_cap(jejunum, center, -axis, 3.2)
    lower += len(a.vertices)
    # Connect two rings with different vertex counts in angular order.
    cursor = [upper[first.argmax()], lower[second.argmax()]]
    bridge = []
    for _, side, index in sorted([(angle, 0, i) for angle, i in zip(first, upper)]
                                 + [(angle, 1, i) for angle, i in zip(second, lower)]):
        bridge.append([cursor[side], index, cursor[1-side]])
        cursor[side] = index
    joined = trimesh.Trimesh(np.vstack([a.vertices, b.vertices]),
                             np.vstack([a.faces, b.faces + len(a.vertices), bridge]))
    joined.fix_normals()
    if not joined.is_volume or joined.euler_number != 2:
        raise ValueError("Invalid duodenum to jejunum junction")
    return joined


def wall(name, ids, source):
    # OBJ normals split many coincident vertex positions. Weld each source
    # independently so neighbouring coils that touch do not get fused.
    parts = {key: source(key) for key in sorted(ids)}
    for piece in parts.values():
        piece.merge_vertices()
    if name == 'bowel':
        parts['FJ2573'] = _join_duodenum(parts['FJ2573'], parts.pop('FJ2606'))
    # The thin taeniae are supplied as hundreds of overlapping fragments.
    # Transfer their relief to the intact colon wall instead of decimating
    # those fragments as if they were part of the wall itself.
    bands = None
    if name == 'colon':
        bands = cKDTree(np.vstack([parts.pop(key).vertices for key in ('FJ2568','FJ2569','FJ2570')]))
    result = trimesh.util.concatenate(list(parts.values()))
    if not result.is_volume:
        raise ValueError(f"{name}: open or incorrectly oriented intestinal surface")
    return result, bands
