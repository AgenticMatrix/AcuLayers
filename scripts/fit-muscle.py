"""Register the textured muscle study to the atlas pose, in millimetres.

Only positions and normals change. Work across welded UV boundaries so the
same deformation can be applied to both original index buffers.
"""
from pathlib import Path

import igl
import numpy as np
from scipy import sparse
from scipy.interpolate import PchipInterpolator, RBFInterpolator

from face import fit_contour

root = Path('work')


def atlas(name):
    with (root / (name + '.base')).open('rb') as f:
        n, k = map(int, np.fromfile(f, '<u4', 2))
        p = np.fromfile(f, '<i2', n*6).reshape(-1, 6)[:, :3]/16.
        t = np.fromfile(f, '<u4', k).reshape(-1, 3).astype(np.int64)
    return p, t


def ramp(x, a, b):
    t = np.clip((x-a)/(b-a), 0., 1.)
    return t*t*(3-2*t)


def profile(y, rows):
    a = np.array(rows)
    return PchipInterpolator(a[:, 0], a[:, 1:], extrapolate=False)(
        np.clip(y, a[0, 0], a[-1, 0])).T


def pose(p):
    # Symmetric deformation, with separate ankle, knee and hip offsets.
    # Positions are control sections measured on these two specific meshes.
    x, y, z = p.T
    x = np.abs(x)
    sx, dx, dy, sz, dz = profile(y, [
        # height, transverse scale and shift, vertical shift, depth scale and shift
        [0, .97, -54, 3, .88, 13],
        [80, .93, -54, 1, .87, 12],
        [180, .97, -52, 1, .92, 5],
        [310, .87, -33, 0, .97, 1],
        [445, .93, -37, 4, 1.00, 9],
        [520, .96, -31, 4, 1.02, 8],
        [630, .96, -14, -2, 1.01, 2],
        [735, .92, -5, -10, .96, -11],
        [810, .90, 0, -12, .87, -14],
        [880, .92, 0, -7, .92, -8],
        [955, .97, 0, 0, .96, -3],
        [1050, .96, 0, 1, 1.00, -10],
        [1140, .98, 0, 0, 1.01, -5],
        [1230, .94, 0, 0, 1.01, 4],
        [1320, .94, 0, -3, .99, 5],
        [1410, .96, 0, -5, .98, 6],
        [1470, .97, 0, -5, .96, 7],
        [1510, .97, 0, -9, .99, 6],
        [1580, .96, 0, -5, 1.04, 6],
        [1660, 1.00, 0, -4, 1.04, 2],
        [1720, .99, 0, -3, 1., 2],
    ])
    body = np.column_stack([x*sx+dx*ramp(x, 0, 62), y+dy, z*sz+dz])

    # The atlas feet turn out at the ankles.
    foot = np.column_stack([
        65 + .84*(x-132) + .28*(z+72),
        y*(1.-.22*ramp(z,-50,85))+3,
        -54 + .88*(z+72) - .30*(x-132),
    ])
    body += ramp(y, 180, 62)[:, None]*(foot-body)

    # Straighten the arms about their own centre lines. Blend over the
    # shoulder only, keeping forearms separate from the abdominal wall.
    inner, outer = profile(y, [
        [700, 200, 350], [1100, 159, 221], [1170, 155, 199],
        [1210, 169, 186], [1250, 149, 205], [1320, 132, 210], [1430, 140, 240],
    ])
    arm = ramp(x, inner, outer)*ramp(y, 640, 710)*ramp(y, 1445, 1370)
    use = arm > 0
    a, h, d = x[use], y[use], z[use]
    cx, cz, tx, tz, wx, wz, rot, lift = profile(h, [
        # source centre, destination centre, scales, in-plane rotation, elevation
        [900, 411, 34, 257, 15, .86, .96, -.36, -21],
        [955, 370, 12, 240, -5, .92, .98, -.38, -15],
        [1030, 322, 1, 229, -23, .92, 1., -.31, -8],
        [1100, 295, -9, 221, -39, .90, .94, -.24, -3],
        [1160, 264, -22, 210, -41, .91, .94, -.27, 0],
        [1220, 229, -30, 201, -40, .92, .94, -.20, 0],
        [1280, 211, -34, 194, -38, .91, .93, -.12, 0],
        [1340, 197, -36, 186, -34, .93, .94, -.04, -4],
        [1420, 180, -30, 171, -24, .95, .97, 0, -5],
    ])
    limb = np.column_stack([tx+wx*(a-cx), h+lift+rot*(a-cx), tz+wz*(d-cz)])

    # The reference hand is extended and the atlas fingers curl forward.
    # Fit knuckles and individual fingertips, blending back into the wrist.
    controls = np.array([
        [501, 858, 104, 327, 799, 74], [481, 876, 80, 307, 823, 61],
        [495, 765, 56, 312, 743, 89], [472, 747, 62, 279, 732, 99],
        [446, 746, 66, 251, 744, 99], [414, 759, 67, 222, 757, 85],
        [478, 800, 47, 297, 773, 55], [451, 800, 49, 272, 776, 55],
        [427, 800, 50, 247, 777, 58], [405, 800, 56, 225, 782, 64],
        [457, 848, 43, 288, 815, 36], [421, 850, 40, 256, 828, 32],
        [388, 850, 46, 225, 840, 36], [397, 915, 22, 254, 895, 12],
        [368, 920, 26, 227, 906, 12], [429, 916, 27, 279, 885, 17],
        [370, 955, 12, 240, 940, -5], [421, 858, 18, 255, 826, 12],
        [421, 858, 63, 255, 835, 54], [400, 913, -1, 253, 884, -9],
        [400, 913, 45, 253, 902, 33],
    ])
    hand = h < 958
    fit = RBFInterpolator(controls[:, :3], controls[:, 3:], smoothing=24)
    limb[hand] += ramp(h[hand], 958, 900)[:, None]*(
        fit(np.column_stack([a[hand], h[hand], d[hand]]))-limb[hand])
    body[use] += arm[use, None]*(limb-body[use])
    # Bring the two armpits into the narrower space below the shoulders.
    body[:, 0] -= 6*np.exp(-((y-1240)/58)**2-((x-177)/30)**2)
    body[:, 0] *= np.sign(p[:, 0])
    # Lift the midline with the skin before fitting the two inner thighs.
    # Otherwise the closest-point pass can pull adjacent vertices to opposite legs.
    x, y, z = body.T
    medial = ramp(abs(x), 50, 4) * ramp(y, 665, 784) * ramp(y, 935, 811)
    body[:, 1] += 33 * medial * ramp(z, -66, -19) * ramp(z, 38, -1)

    # Register the study's painted eyes and lips to the atlas landmarks.
    # Shift the front of the face only, keeping the ears and scalp in place.
    face = ramp(z, 8, 49) * ramp(y, 1490, 1540) * ramp(y, 1670, 1621)
    orbit = np.exp(-((y-1612)/26)**2 - ((abs(x)-29)/26)**2)
    body[:, 1] -= face * (7.5 + 9*orbit)
    body[:, 0] += face * 3 * orbit * np.tanh(x/14)
    body[:, 2] += face * (4 + 8*orbit)
    fit_contour(body)

    # Seed the muscle study below the scalp at the ear roots. Otherwise a
    # closest-point fit can snap adjacent vertices to opposite sides of the
    # free rim and leave triangles crossing the groove behind the ear.
    ears = ramp(y, 1519, 1541) * ramp(y, 1620, 1601) * ramp(z, -56, -40) * ramp(z, 0, -14)
    temple = np.interp(y, [1540, 1555, 1569, 1590, 1602], [57, 57, 61.3, 68, 70])
    body[:, 0] -= np.sign(x) * ears * .83 * np.logaddexp(0, abs(x)-temple)
    return body


def topology(v, faces):
    edges = np.stack([faces.ravel(), np.roll(faces, 1, axis=1).ravel()])
    adj = sparse.coo_matrix((np.ones(edges.shape[1]), edges), shape=(len(v),)*2).tocsr()
    adj = (adj+adj.T).astype(bool).astype(float)
    return sparse.diags(1./np.maximum(1., adj.sum(1).A1)) @ adj


def distance(pts, mesh):
    v, f = mesh
    squared, idx, nearest = igl.point_mesh_squared_distance(pts, v, f)
    sign = np.where(abs(igl.fast_winding_number(v, f, pts)) > .5, -1., 1.)
    return np.sqrt(squared)*sign, idx, nearest


def register(v, faces):
    skin = atlas('skin')
    bones = np.vstack([atlas(k)[0] for k in ('skull', 'skeleton')])
    average = topology(v, faces)
    p = pose(v)
    # Fit broad areas first. Diffuse the displacements, not the surface
    # positions, to retain muscle relief and continuous normals at UV seams.
    for iteration, width in enumerate([64, 36, 24, 15, 9, 5, 3, 2, 1]):
        d, _, target = distance(p, skin)
        out = (p-target)/np.where(abs(d)>.01, d, 1)[:, None]
        x, y, z = p.T
        fine = (y<135) | ((y<950) & (abs(x)>190)) | (y>1470)
        gap = np.where(fine, 1.55, 3.6) if iteration<4 else np.where(fine, .85, 1.4)
        # The low-detail triangles span the crease under each buttock.
        # Leave room for their edges as well as the registered vertices.
        fold = ramp(abs(x), 96, 60) * ramp(y, 747, 793) * ramp(y, 883, 836)
        gap += 1.8 * fold * ramp(z, -67, -91)
        # Allow for the coarser triangles behind the earlobes.
        gap += 1.4 * ramp(abs(x), 35, 52) * np.exp(-((y-1545)/19)**2 - ((z+40)/20)**2)
        move = -out*np.maximum(0., d+gap)[:, None]
        if iteration < 5:
            # On thin tissue at the forehead, elbows and feet use the
            # actual skeleton as the inner constraint.
            b, idx, foot = distance(bones, (p, faces))
            use = (b>-.9) & (abs(b)>.01)
            push = (bones[use]-foot[use])*((b[use]+1.)/b[use])[:, None]
            ids = faces[idx[use]].ravel()
            load = np.zeros((len(v), 4))
            np.add.at(load, ids, np.repeat(np.column_stack([push, np.ones(len(push))]), 3, axis=0))
            for _ in range(width):
                load = .5*(load+average@load)
            delta = load[:, :3]/np.maximum(.006, load[:, 3:])
            move += delta*np.clip((-d-.5)/2, 0., 1.)[:, None]
        else:
            # Follow the scalp closely over the thin tissue at the forehead
            # and temples so that the skull stays beneath both mesh levels.
            scalp = ramp(y, 1618, 1638) * ramp(y, 1690, 1664) * ramp(z, -60, -22)
            move += out * (scalp * np.maximum(0., -d-.45))[:, None]
        for _ in range(width):
            move = .45*move+.55*(average@move)
        p += move
        print('pass',iteration,'outside skin',np.sum(d>0),round(d.max(),2),
              'bone constraints',np.sum(use) if iteration < 5 else 0,flush=True)
    # Resolve the last sub-millimetre contacts at the finger webs.
    d, _, target = distance(p, skin)
    outside = d > -.05
    n = p[outside]-target[outside]
    p[outside] -= n*(1.+.05/np.where(abs(d[outside])>1e-9, d[outside], 1.))[:, None]

    # Behind each ear a fold in the muscle can intersect a skull triangle
    # even when all skull vertices are inside. Check the reverse distance
    # here, limiting the lateral correction by the space under the skin.
    x, y, z = p.T
    roots = (abs(x)>49) & (abs(y-1575)<28) & (abs(z+34)<20)
    depth = distance(p[roots], atlas('skull'))[0]
    lift = np.clip(1.12*(1.2-depth), 0., np.maximum(0., -d[roots]-.64))
    lift *= ramp(abs(z[roots]+34), 20, 11)*ramp(abs(y[roots]-1575), 28, 16)
    p[roots, 0] += np.sign(x[roots])*lift
    return p


def pack(v, tri, levels):
    # Area-weighted normals on the welded surface keep the lighting continuous.
    a, b, c = v[tri].transpose(1, 0, 2)
    cross = np.cross(b-a, c-a)
    normals = np.zeros_like(v)
    for col in tri.T:
        np.add.at(normals, col, cross)
    normals += topology(v, tri) @ normals
    normals /= np.maximum(np.linalg.norm(normals, axis=1)[:, None], 1e-10)
    scaled = np.rint((v-[0, 860, 0])*32)
    assert np.abs(scaled).max() < 32768
    fitted = scaled/32+[0,860,0]
    assert distance(fitted, atlas('skin'))[0].max() < .05, 'muscle protrudes from skin'
    data = np.zeros((len(v), 12), dtype='u1')
    data[:, :6] = scaled.astype('<i2').view('u1')
    data[:, 6:9] = np.rint(normals*127).astype('i1').view('u1')
    for level, indices in levels.items():
        data[indices].tofile(root / ('fit-' + level + '.bin'))


def main():
    raw = [np.fromfile(root / ('muscle-' + key + '.verts'), '<i2').reshape(-1, 8)[:, :3]
           for key in ('high', 'low')]
    positions, inverse = np.unique(np.vstack(raw), axis=0, return_inverse=True)
    hi, lo = np.split(inverse.ravel(), [len(raw[0])])
    assert len(np.unique(hi)) == len(positions)
    tri = hi[np.fromfile(root / 'muscle-high.idx', '<u4').reshape(-1, 3)]
    p = (positions.astype(float) - (positions.min(0)+positions.max(0))/2.)*(8.6/256.)+[0,860,0]
    fitted = register(p, tri)
    pack(fitted, tri, {'high': hi, 'low': lo})


if __name__ == '__main__':
    main()
