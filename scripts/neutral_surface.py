"""Construct a continuous, non-detailed outer surface for the teaching model."""
import numpy as np
from scipy import sparse
from scipy.sparse.linalg import spsolve


def neighbor_average(size, faces):
    links = sparse.coo_matrix((np.ones(faces.size), (faces.ravel(), np.roll(faces,1,axis=1).ravel())),
                              shape=(size, size)).tocsr()
    links = links + links.T
    return sparse.diags(1 / np.maximum(1, links.sum(1).A1)) @ links


def neutral_surface(vertices, faces):
    points = vertices.copy()
    # Close open seams in the source mesh before relaxing it. Follow each
    # oriented loop separately, including at narrow seams with a shared vertex.
    half = np.vstack([faces[:, [0,1]], faces[:, [1,2]], faces[:, [2,0]]])
    _, first, count = np.unique(np.sort(half, axis=1), axis=0, return_index=True, return_counts=True)
    boundary = half[first[count == 1]]
    remaining = {}
    for a, b in boundary:
        remaining.setdefault(a, []).append(b)
    caps, centers = [], []
    while remaining:
        chain = [next(iter(remaining))]
        while chain[-1] in remaining:
            last = chain[-1]
            nxt = remaining[last].pop()
            if not remaining[last]:
                del remaining[last]
            if nxt in chain:
                at = chain.index(nxt)
                ring = chain[at:]
                if len(ring) == 3:
                    caps.append(ring[::-1])
                elif len(ring) > 3:
                    center = points[ring].mean(axis=0)
                    if center[1] > 1580:
                        center[2] += 1.4
                    idx = len(points)+len(centers)
                    centers.append(center)
                    caps.extend([b,a,idx] for a,b in zip(ring,ring[1:]+ring[:1]))
                chain = chain[:at+1]
            else:
                chain.append(nxt)
    if centers:
        points = np.vstack([points, centers])
    if caps:
        faces = np.vstack([faces, caps]).astype(np.int32)
    x, y, z = points.T.copy()
    region = (abs(x) < 62) & (y > 710) & (y < 914) & (z > -24)
    average = neighbor_average(len(points), faces)
    # Solve from the fixed boundary only. Include both upper thighs to
    # produce a single contour that also works for oblique and inferior views.
    laplace = sparse.eye(len(points),format='csr') - average
    points[region] = spsolve(laplace[region][:,region], average[region][:,~region] @ points[~region])
    border = np.minimum.reduce([75-abs(x), y-693, 932-y, z+41])
    fade = np.clip(border/15,0,1)[:,None]
    for _ in range(12):
        points += .35 * fade * (average @ points - points)
    return points, faces


def neutral_muscle(vertices, normals, faces):
    """Smooth the independent, 200-unit muscle study across UV seams."""
    # Weld coincident positions for relaxation only, retaining original UVs
    # and the index order for the baked material and its lower detail mesh.
    points, ids = np.unique(np.rint(vertices * 256), axis=0, return_inverse=True)
    points = points.astype(float) / 256
    ids = ids.ravel()
    tri = ids[faces]
    x, y, z = points.T.copy()
    width = 3.2 + 1.3*np.clip((y+5)/7, 0, 1)
    margin = np.minimum.reduce([width-abs(x), y+7.5, 5.3-y-.28*abs(x), z+3.5])
    region = margin > 0
    average = neighbor_average(len(points), tri)
    laplace = sparse.eye(len(points), format='csr') - average
    points[region] = spsolve(laplace[region][:, region], average[region][:, ~region] @ points[~region])
    fade = np.clip((margin + 1.2)/1.6, 0, 1)[:, None]
    for _ in range(9):
        points += .45 * fade * (average @ points - points)
    a, b, c = points[tri].transpose(1, 0, 2)
    face_normals = np.cross(b - a, c - a)
    smooth = np.zeros_like(points)
    for j in range(3):
        np.add.at(smooth, tri[:, j], face_normals)
    smooth += average @ smooth
    smooth /= np.maximum(1.e-8, np.linalg.norm(smooth, axis=1)[:, None])
    change = fade[ids, 0] > 0
    vertices[change] = points[ids[change]]
    normals[change] = smooth[ids[change]]
    # Blend to a single fascia colour through the centre of the new surface.
    return np.clip((margin[ids]+.35)/1.7, 0, 1)
