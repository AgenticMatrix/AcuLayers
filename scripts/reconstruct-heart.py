"""Fit both arterial roots and create separated ventricular outflow tracts.
Run between heart.py and pack-heart.mjs. All coordinates are in cutaway mm.
The original CC0 surface is a thin folded shell with no open valve ports.
Keep its UV charts, thicken the outflow walls, then subtract the two lumens.
"""

from pathlib import Path
import json

from PIL import Image
import manifold3d as m
from embreex.mesh_construction import TriangleMesh
from embreex.rtcore_scene import EmbreeScene
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
import numpy as np
from scipy.interpolate import CubicSpline
from skimage.measure import marching_cubes

work = Path("work")
raw = np.fromfile(work / "open.verts", "u1").reshape(-1, 16)
index = np.fromfile(work / "open.index", "<u4").reshape(-1, 3)
pos = raw.view("<i2")[:, :3].astype(float) / 256
origin = (pos.max(0) + pos.min(0)) / 2
pos -= origin
normal = raw.view("i1")[:, 6:9].astype(float) / 127


def smooth(x):
    t = np.clip(x, 0, 1)
    return t * t * (3 - 2 * t)


def warp(p):
    x, y, z = p.T
    # Keep the pulmonary root higher and more anterior than the aortic root.
    # The roots diverge above the muscular septum, not within either atrium.
    right = smooth((x + 6.9) / 9.5)
    depth = smooth((z + 3) / 13)
    pulmonary = right * smooth((27 - x) / 16) * smooth((y + 6) / 13) * smooth((40 - y) / 22) * depth
    aorta = (1 - right) * smooth((x + 23) / 11) * smooth((y + 5) / 20) * smooth((46 - y) / 20) * depth
    return p + pulmonary[:, None] * [3, 8.75, 2.5] + aorta[:, None] * [-2, -5.8, -2.1]


def refit(p):
    # Transport normals with the inverse transpose of the displacement.
    affected = (np.abs(p[:, 0]) < 28) & (p[:, 1] > -7) & (p[:, 2] > -4) & (p[:, 1] < 47)
    x = p[affected]
    j = np.stack([(warp(x + d) - warp(x - d)) / 0.02 for d in np.eye(3) * 0.01], axis=1)
    assert np.min(np.linalg.det(j)) > 0
    n = np.linalg.solve(j, normal[affected, :, None])[:, :, 0]
    normal[affected] = n / np.linalg.norm(n, axis=1, keepdims=True).clip(0.001)
    p[affected] = warp(x)


def specimen():
    # UV seams must be welded for the solid operations. Quantization in the
    # source collapses a few triangles and leaves a triangular pinhole.
    _, reps, inv = np.unique(pos, axis=0, return_index=True, return_inverse=True)
    links = reps[inv.ravel()]
    dup = np.flatnonzero(links != np.arange(len(pos)))
    welded = links[index]
    keep = (np.diff(np.sort(welded, axis=1), axis=1) != 0).all(axis=1)
    a, b, c = welded[keep].T
    edges = np.column_stack([np.r_[a, b, c], np.r_[b, c, a]])
    edges = edges.astype("int64")
    key = edges[:, 0] * len(pos) + edges[:, 1]
    rev = edges[:, 1] * len(pos) + edges[:, 0]
    unique, counts = np.unique(np.r_[key, rev], return_inverse=True)
    counts = counts.ravel()
    net = np.bincount(counts, weights=np.repeat([1, -1], len(key)))
    need = unique[net < 0]
    faces = index[keep]
    if len(need):
        assert len(need) == 3
        sides = dict(zip(need // len(pos), need % len(pos)))
        a = next(iter(sides))
        b, c = sides[a], sides[sides[a]]
        assert sides[c] == a and np.ptp(pos[[a, b, c]], axis=0).max() < 0.15
        faces = np.vstack([faces, [a, b, c]])
    refit(pos)
    prop = np.column_stack(
        [pos, normal, raw[:, 9] / 255, raw.view("<u2")[:, 5:7] / 65535, np.zeros(len(pos))]
    )
    return m.Manifold(
        m.Mesh(prop.astype("f"), faces.astype("I"), dup.astype("I"), links[dup].astype("I"))
    )


def cut_leaflets(solid):
    # Split the thin, folded source leaflets as solids, so that both sides
    # retain their original UVs and even the free edges have thickness.
    # Outside this short coaptation zone the adjoining sides move together.
    def blade(x, y, slope, outline):
        xy = np.asarray(outline)
        xy = xy @ np.linalg.inv(np.array([[1, -slope], [slope, 1]])) + [x, y]
        if np.sum(xy[:, 0] * np.roll(xy[:, 1], -1) - xy[:, 1] * np.roll(xy[:, 0], -1)) < 0:
            xy = xy[::-1].copy()
        shape = m.CrossSection([xy]).extrude(16).translate([0, 0, 14.0 if x > 0 else 13.45])
        # The fine side faces follow the leaflets as they bend.
        return (
            shape.refine_to_length(0.46)
            .set_properties(7, lambda p, a: [0, 0, 0, 0.74, 0, 0, 0.79])
            .calculate_normals()
        )

    def leaflet(body, tool):
        # The blade can graze a neighbouring chord. Only the contiguous
        # leaflet should separate. Rejoin all isolated slivers to their stalks.
        selected, rest = body.split(tool)
        pieces = sorted(selected.decompose(), key=lambda part: part.volume(), reverse=True)
        if len(pieces) > 1:
            rest = m.Manifold.batch_boolean([rest, *pieces[1:]], m.OpType.Add)
        return pieces[0], rest

    v = np.linspace(-6.7, 6.6, 76)
    seam = 0.94 - 0.056 * v * v + 0.26 * np.cos(v * 1.29)
    seam += smooth((-v - 2) / 3) * (0.46 - seam)
    posterior, solid = leaflet(solid, blade(18.9, -6.45, -0.045, [*zip(seam, v), (11, 6.6), (11, -6.7)]))
    anterior, solid = leaflet(
        solid,
        blade(
            -17.3,
            -11.3,
            0.31,
            [(-13, -13 * 0.24 / 2.16), (0, 0), (7, 7 * 1.52 / 1.03), (-13, 7 * 1.52 / 1.03)],
        ),
    )
    inferior, solid = leaflet(
        solid,
        blade(
            -17.3,
            -11.3,
            0.31,
            [(-13, -6.7), (1.25, -6.7), (1.17, -4.4), (0.95, -1.65), (0, 0), (-13, 13 * 1.28 / 1.13)],
        ),
    )
    return [(solid, 0), (posterior, 1), (anterior, 1), (inferior, 2)]


def shape_roots(xyz, mask):
    # Flare the lumen on the arterial side of each scalloped attachment.
    # Keep both the hinge and the muscular portion of each tract fixed.
    shoulder = np.zeros(len(xyz))
    bevel = np.zeros(len(xyz))
    for key, pts in paths.items():
        p = np.asarray(pts)[:, :3]
        axis = p[11] - p[9]
        axis /= np.linalg.norm(axis)
        up = np.cross(axis, [1, 0, 0])
        up /= np.linalg.norm(up)
        right = np.cross(up, axis)
        delta = xyz - p[10]
        x, y, h = delta @ right, delta @ up, delta @ axis
        r = np.hypot(x, y)
        # Match the angular sectors and the stationary hinge in arterial-cusps.js.
        angles = np.deg2rad(roots[key]["angles"])
        heights = np.asarray(roots[key]["heights"])
        angle = (np.arctan2(y, x) - angles[0]) % (2 * np.pi) + angles[0]
        sector = np.interp(angle, angles, np.arange(4))
        k = np.minimum(2, sector.astype(int))
        s = 2 * (sector - k) - 1
        lobe = (1 - s * s).clip(0) ** 0.69
        vertical = np.sin(angle)
        top = 1.28 + 1.04 * smooth((vertical + 0.61) / 0.98)
        hinge = (
            top
            - (top + 0.74 - 0.62 * smooth((vertical + 0.4) / 1.1)) * heights[k] * lobe
            - 0.22 * (1 - lobe)
        )
        # The anterior wall is cut away here. Leave the short anterior
        # lip lower and give the intact posterior sinuses more room.
        back = smooth((vertical + 0.5) / 1.3)
        falloff = smooth((9.2 - r) / 4.1) * smooth((8.0 - h) / 4.3)
        above = (h - hinge - 0.18).clip(0)
        amount = smooth(above / (2.8 + 0.7 * back)) * falloff * mask
        flare = amount * (0.045 + 0.39 * lobe * lobe + back * (0.475 + 0.53 * lobe * lobe))
        offset = -amount * (0.75 - 0.31 * back)
        # Ease the exposed edge out into the ventricular wall, keeping
        # the original tissue beside the pulmonary trunk undisturbed.
        front = smooth((0.17 - vertical) / 0.92) * smooth((9.2 - r) / 3.3) * smooth((4.9 - h) / 2.45)
        if key == "pulmonary":
            front *= smooth((4.8 - x) / 2.05)
        outer = smooth((r - 4.8) / 0.97) * smooth((h + 5.35) / 4.45)
        spread = smooth((h - hinge - 0.2) / 2.12)
        flare += front * mask * (0.51 * spread + (0.62 - 0.5 * spread) * outer)
        offset += front * mask * 0.28 * outer
        bevel = np.maximum(bevel, front * smooth((r - 4.65) / 0.42) * smooth((h + 4.85) / 2.6))
        shoulder = np.maximum(
            shoulder,
            smooth((h - hinge - 0.35) / 2.0) * smooth((10.1 - r) / 3.8) * smooth((8.2 - h) / 3.4),
        )
        xyz += (
            flare[:, None] * (np.cos(angle)[:, None] * right + vertical[:, None] * up)
            + offset[:, None] * axis
        )
    return shoulder, bevel


def flare_lv_outlet(xyz):
    # Local frame measured at the ventricular end of the aortic tract.
    # The axis points back into the chamber, the radial towards the septum.
    # Ease the whole shoulder away from the lumen and towards the aorta.
    # A radial expansion alone leaves a raised sleeve at the entrance.
    axis = np.array([0.29, -0.745, 0.61])
    axis /= np.linalg.norm(axis)
    radial = np.array([-0.66, 0.29, 0.74])
    radial -= axis * (axis @ radial)
    radial /= np.linalg.norm(radial)
    d = xyz - paths["aorta"][4][:3]
    along, height, width = d @ axis, d @ radial, d @ np.cross(radial, axis)

    def taper(t):
        # Zero slope and curvature at the edge of the correction.
        return np.maximum(1 - t * t, 0) ** 3

    shift = taper((along - 3.35) / 7.4) * taper((height - 4.95) / 6.2) * taper(width / 7.65)
    # Stop short of the exposed septal edge and the anterior mitral leaflet.
    x, y = xyz[:, 0], xyz[:, 1]
    shift *= smooth((x - 0.65) / 2.55) * smooth((3.4 - x - y) / 2.7) * smooth((10.5 - x) / 2.5)
    xyz += shift[:, None] * (1.25 * radial - 1.55 * axis)


def blend_walls(v, faces):
    # Smooth just the new joins. Weld UV duplicates for smoothing only.
    changed = np.abs(v[:, 9]) > 0.9
    local = np.flatnonzero((np.abs(v[:, 0]) < 20) & (v[:, 1] > -38) & (v[:, 1] < 40))
    ids = np.full(len(v), -1)
    xyz, ids[local] = np.unique(v[local, :3], axis=0, return_inverse=True)
    a, b, c = ids[faces[np.all(ids[faces] >= 0, axis=1)]].T
    edges = coo_matrix(
        (np.ones(3 * len(a)), (np.r_[a, b, c], np.r_[b, c, a])), shape=(len(xyz),) * 2
    ).tocsr()
    edges += edges.T
    count = edges.sum(axis=1).A1.clip(1)[:, None]
    mask = np.zeros(len(xyz))
    mask[ids[changed]] = 1.0
    for _ in range(3):
        mask = np.maximum(mask, 0.86 * (edges @ mask) / count[:, 0])
    weight = 0.49 * mask[:, None]
    for _ in range(15):
        xyz += weight * ((edges @ xyz) / count - xyz)
    shoulder, bevel = shape_roots(xyz, mask)
    ventricular = smooth((2.0 - xyz[:, 1]) / 7.0) * smooth((xyz[:, 1] + 25) / 8)
    # Ease the exposed septal cut and the ventricular side of the aortic
    # vestibule separately, tapering away before the valve attachments.
    sx, sy, sz = xyz.T
    section = smooth((sz - 16.25) / 2.55) * smooth((11.75 - sy) / 3.05) * smooth((sy + 7.5) / 3.55)
    arch = (
        smooth((11.5 - sx) / 2.6)
        * smooth((sx - 0.6) / 2.35)
        * smooth((sy + 17.0) / 5)
        * smooth((2.0 - sy) / 5)
        * smooth((sz - 5) / 3)
        * smooth((22.65 - sz) / 2.8)
    )
    # Ease the seam where the reinforced sinus meets the thin pulmonary
    # wall. Only the narrow band of new material participates.
    bend = smooth((sy - 23.0) / 2.7) * smooth((5.6 - np.abs(sx - 8.8)) / 2.6) * smooth((sz - 13.7) / 1.9)
    weight *= np.maximum.reduce([shoulder, ventricular * 0.65, section, arch, 0.45 * bend])[:, None]
    for _ in range(66):
        xyz += weight * ((edges @ xyz) / count - xyz)
    local_weight = arch[:, None] * weight
    for _ in range(76):
        xyz += local_weight * ((edges @ xyz) / count - xyz)
    flare_lv_outlet(xyz)
    v[local, :3] = xyz[ids[local]]
    tri = np.cross(xyz[b] - xyz[a], xyz[c] - xyz[a])
    normals = np.zeros_like(xyz)
    for points in a, b, c:
        np.add.at(normals, points, tri)
    # Keep a continuous shading normal across the arterial sinus and
    # the back of the root, even where the two source meshes differ in density.
    normals /= np.linalg.norm(normals, axis=1, keepdims=True).clip(1e-8)
    for _ in range(13):
        normals += weight * ((edges @ normals) / count - normals)
    # Filter shading only along the cut face, keeping the inner lining
    # and the outer vessel edges separate.
    strength = (bevel * mask * smooth((normals[:, 2] - 0.04) / 0.59))[:, None]
    normals += 0.82 * strength * (np.array([0.0, -0.16, 0.98]) - normals)
    n = normals[ids[local]]
    n /= np.linalg.norm(n, axis=1, keepdims=True).clip(1e-6)
    w = mask[ids[local], None]
    v[local, 3:6] = n * w + (1 - w) * v[local, 3:6]
    # Bake contact shadows against adjacent muscle and the cut vessel rims.
    sel = local[w[:, 0] > 0.01]
    scene = EmbreeScene()
    _surface = TriangleMesh(scene, np.ascontiguousarray(v[:, :3]), faces.astype("i"))
    rng = np.random.default_rng(137)
    normal = v[sel, 3:6]
    start = v[sel, :3] + normal * 0.04
    ao = np.zeros(len(sel))
    for _ in range(56):
        direction = rng.normal(size=normal.shape).astype("f")
        direction /= np.linalg.norm(direction, axis=1, keepdims=True).clip(1e-7)
        ao += scene.run(start, direction + normal) < 0
    values = np.zeros(len(xyz))
    values[ids[sel]] = ao / 56
    for _ in range(4):
        values = 0.55 * values + 0.45 * (edges @ values) / count[:, 0]
    t = mask[ids[sel]]
    v[sel, 6] = v[sel, 6] * (1 - t) + t * values[ids[sel]]

    # Fade the original pigment into the repaired tissue, with a darker
    # inner lining. Share pigment across UV seams as well as the normals.
    pigment = np.zeros(len(xyz))
    pigment[ids[changed]] = np.where(v[changed, 9] > 0, 1.0, 0.52)
    for _ in range(9):
        pigment = 0.35 * pigment + 0.65 * (edges @ pigment) / count[:, 0]
    # Never sample the atlas via a new face's unrelated UV coordinates.
    pigment[ids[changed]] = np.maximum(0.43, pigment[ids[changed]])
    # Feather the reconstructed lining into the original endocardium
    # by distance along the welded surface. Avoid bleeding across the lumen.
    graph = edges.tocoo()
    graph.data = np.linalg.norm(xyz[graph.row] - xyz[graph.col], axis=1)
    sources = np.unique(ids[changed & (v[:, 1] < 2)])
    graph = graph.tocsr()
    distance = dijkstra(graph, indices=sources, min_only=True, limit=3.0)
    # At the mitral insertion the ivory leaflet meets the lining. Stop
    # the wall colour at that junction instead of staining the chordae.
    x, y, z = xyz.T
    mitral = smooth((x - 8) / 2) * smooth((-5 - y) / 3) * smooth((z - 9) / 2)
    pigment = np.maximum(pigment, 0.43 * ventricular * smooth(1 - distance / (3.0 - 2.55 * mitral)))
    # Continue the lining over the posterior bend. Follow the inside of
    # the shell by edge distance so colour cannot bleed to its outer face.
    seeds = np.array([[10.9, 35.8, 12.3], [10.2, 30.0, 14.8], [8, 26.0, 17.2]])
    lining = [np.argmin(np.sum((xyz - p) ** 2, axis=1)) for p in seeds]
    deep = dijkstra(graph, indices=lining, min_only=True, limit=10.0)
    pigment = np.maximum(pigment, 0.52 * smooth((10.0 - deep) / 5))
    # Respect the separate material on the cut atrioventricular leaflets.
    region = local[(pigment[ids[local]] > 0.005) & ((v[local, 9] == 0) | changed[local])]
    v[region, 9] = -pigment[ids[region]]


def smooth_chordae(v, faces):
    # Restrict the pass to the two subvalvular fans. The specimen's
    # ivory structures and myocardium share one material / UV atlas.
    x, y, z = v[:, :3].T
    left = x > 0
    u = np.where(left, x - 18.9 - 0.045 * (y + 6.45), x + 17.3 + 0.31 * (y + 11.3))
    down = np.where(left, -y - 6.45 - 0.045 * (x - 18.9), -y - 11.3 + 0.31 * (x + 17.3))
    region = (np.abs(u) < 10) & (down > -3) & (down < 16) & (z > 7) & (z < 23)
    local = np.flatnonzero(region)
    ids = np.full(len(v), -1)
    xyz, ids[local] = np.unique(v[local, :3], axis=0, return_inverse=True)
    a, b, c = ids[faces[region[faces].all(axis=1)]].T
    edges = coo_matrix(
        (np.ones(3 * len(a)), (np.r_[a, b, c], np.r_[b, c, a])), shape=(len(xyz),) * 2
    ).tocsr()
    edges += edges.T
    count = edges.sum(axis=1).A1.clip(1)
    # Grow the mask across thin UV seams along the actual surface.
    with Image.open(work / "open0.jpg") as atlas:
        image = np.asarray(atlas)
    uv = np.rint(v[local, 7:9] * (np.array(image.shape[1::-1]) - 1)).astype(int)
    r, g, _ = image[uv[:, 1], uv[:, 0]].astype(float).T
    ivory = smooth((g / (r + 1) - 0.588) / 0.145)
    ivory[v[local, 9] > 0.7] = 1.0
    ivory[v[local, 9] < 0] = 0.0
    m = np.zeros(len(xyz))
    remap = ids[local]
    np.maximum.at(m, remap, ivory)
    for _ in range(12):
        m = 0.44 * m + 0.56 * (edges @ m) / count
    strength = smooth((m[remap] - 0.25) / 0.4)
    strength *= smooth((down[local] + 0.7) / 3.35) * smooth((14.5 - down[local]) / 2.35)
    strength *= (
        smooth((9.5 - np.abs(u[local])) / 1.85) * smooth((z[local] - 8) / 2) * smooth((22 - z[local]) / 2)
    )
    weight = np.zeros(len(xyz))
    np.maximum.at(weight, remap, strength)
    # Keep the valve's paired cut edges coincident, even at material seams.
    fixed = np.zeros(len(xyz))
    fixed[remap[v[local, 9] != 0]] = 1.0
    for _ in range(3):
        fixed = np.maximum(fixed, (edges @ fixed) / count)
    w = (weight * (1 - fixed))[:, None]
    for _ in range(7):
        for scale in [0.48, -0.42]:
            xyz += scale * w * ((edges @ xyz) / count[:, None] - xyz)
    v[local, :3] = xyz[remap]
    n = np.zeros_like(xyz)
    tri = np.cross(xyz[b] - xyz[a], xyz[c] - xyz[a])
    for i in a, b, c:
        np.add.at(n, i, tri)
    n /= np.linalg.norm(n, axis=1, keepdims=True).clip(1e-6)
    for _ in range(3):
        n += 0.4 * w * ((edges @ n) / count[:, None] - n)
    n /= np.linalg.norm(n, axis=1, keepdims=True).clip(1e-6)
    v[local, 3:6] += w[remap] * (n[remap] - v[local, 3:6])
    result = np.zeros(len(v), dtype="u1")
    result[local] = np.rint(weight[remap] * 63).astype("u1")
    return result


def save(solid):
    verts = []
    faces = []
    leaflets = []
    offset = 0
    for part, leaf in cut_leaflets(solid):
        assert not part.is_empty() and part.status() == m.Error.NoError, part.status()
        mesh = part.to_mesh()
        verts.append(mesh.vert_properties)
        faces.append(mesh.tri_verts + offset)
        offset += len(mesh.vert_properties)
        leaflets.append(np.full(len(mesh.vert_properties), leaf))
    v = np.vstack(verts)
    faces = np.vstack(faces)
    blend_walls(v, faces)
    cords = smooth_chordae(v, faces)
    out = np.zeros((len(v), 16), "u1")
    out.view("<i2")[:, :3] = np.rint((v[:, :3] + origin) * 256)
    out.view("i1")[:, 6:9] = np.rint(v[:, 3:6] * 127).clip(-127, 127)
    out[:, 9] = np.rint(v[:, 6] * 255).clip(0, 255)
    out.view("<u2")[:, 5:7] = np.rint(v[:, 7:9] * 65535).clip(0, 65535)
    out.view("i1")[:, 14] = np.rint(v[:, 9] * 127)
    # Bits 0–1 identify the leaflet, 2–7 encode chordal shading strength.
    out[:, 15] = np.concatenate(leaflets) | (cords << 2)
    out.tofile(work / "outflow.verts")
    faces.astype("<u4").tofile(work / "outflow.index")
    print("Reconstructed", solid.status(), len(faces), flush=True)


def buttress(center, axes):
    shape = m.Manifold.sphere(1, 144).scale(axes).translate(center)
    return shape.set_properties(7, lambda p, a: [0, 0, 0, 0.63, 0, 0, -1]).calculate_normals()


def sweep(points, radius, start, end, lining, step=0.32):
    # A union of variable-radius balls avoids self-intersecting rings in
    # the bends. Only the new tissue is meshed from the distance field.
    samples = np.linspace(start, end, int((end - start) * 24) + 1)
    path = CubicSpline(np.arange(len(points)), points[:, :3])(samples)
    radii = np.interp(samples, *np.array(radius).T)
    lo = np.min(path - radii[:, None], axis=0) - 2 * step
    hi = np.max(path + radii[:, None], axis=0) + 2 * step
    grid = np.full(np.ceil((hi - lo) / step).astype(int), 10.0, dtype="f")
    for center, r in zip(path, radii):
        a = np.floor((center - lo - r) / step).astype(int) - 1
        b = np.ceil((center - lo + r) / step).astype(int) + 2
        roi = tuple(slice(i, j) for i, j in zip(a, b))
        dx, dy, dz = [
            (np.arange(i, j, dtype="f") * step + t - c) ** 2 for i, j, t, c in zip(a, b, lo, center)
        ]
        sdf = np.sqrt(dx[:, None, None] + dy[None, :, None] + dz[None, None, :]) - r
        np.minimum(grid[roi], sdf, out=grid[roi])
    # Keep the lateral edge of the LV outflow on the septal side of the
    # original mitral chordal insertions. Continue to flare towards the
    # ventricle, leaving the opposite wall and the aortic root untouched.
    if lining and points[10, 0] < 0:
        x, y, z = [np.arange(k) * step + v for k, v in zip(grid.shape, lo)]
        # Maximal x of the cut at successive y levels in specimen mm.
        edge = CubicSpline(
            [-17, -13, -10, -8, -6, -4, -2],
            [17, 12.8, 10.65, 9.32, 8.7, 8.55, 11.5],
            bc_type="natural",
        )(y.clip(-17, -2))
        # Deep to the fibres, ease back to the full lumen width.
        relief = 2.95 * smooth((11.72 - z) / 2.24)
        keep = x[:, None, None] - edge[None, :, None] - relief
        grid = np.maximum(grid, keep).astype("f")
    # In the open specimen the anterior RV wall is reflected. Continue
    # that cut along the infundibulum, stopping below the pulmonary ring.
    if lining and points[10, 0] > 0:
        xv, yv, zv = [np.arange(k) * step + v for k, v in zip(grid.shape, lo)]
        x = np.interp(yv, path[:, 1], path[:, 0])
        z = np.interp(yv, path[:, 1], path[:, 2])
        r = np.interp(yv, [-14, -10, -5, 1, 6], [0, 2.25, 2.6, 2.65, 2.9])
        # Round the end of the window and bevel the cut towards the observer.
        slot = np.hypot(xv[:, None] - x[None, :], 0.82 * (yv - 7.25).clip(0)) - r
        slot[:, r < 0.01] = 10.0
        splay = (
            0.115
            * (zv[None, :] - z[:, None]).clip(0)
            * smooth((yv[:, None] + 7) / 5)
            * smooth((10.5 - yv[:, None]) / 4)
        )
        grid = np.minimum(grid, np.maximum(slot[:, :, None] - splay, z[None, :, None] - zv)).astype("f")
        grid[:, :, -1] = 10.0
    return field_solid(grid, lo, step, lining)


def field_solid(grid, lo, step, lining):
    coords, tri, n, _ = marching_cubes(grid, 0, spacing=(step,) * 3, allow_degenerate=False)
    coords += lo
    # The outward normals of the cutter face inward after subtraction.
    n = n if lining else -n
    shading = np.zeros((len(n), 4))
    shading[:, 0] = (0.29 if lining else 0.63) + np.clip(n[:, 2], 0, 1) * 0.22
    shading[:, 1:3] = np.clip(0.5 + coords[:, :2] * 0.013 + coords[:, 2:3] * [0.006, 0.003], 0, 1)
    shading[:, 3] = 1 if lining else -1
    v = np.column_stack([coords, n, shading]).astype("f")
    shape = m.Manifold(m.Mesh(v, tri.astype("I")))
    assert shape.volume() > 0
    return shape


def septal_section():
    step = 0.21
    lo = np.array([-16.0, -10.0, 10.0])
    x, y, z = np.ogrid[lo[0] : 12.0 : step, lo[1] : 14.0 : step, lo[2] : 27.0 : step]
    # Bound the exposed section by the original atrial rims. Each row
    # gives y, the two x limits and the depth z at x = -10, 0 and 8 mm.
    # Interpolate along y, then fit a quadratic across each section.
    rows = np.array(
        [
            [-9, -2.9, 1.5, 20.0, 20.4, 22.6],
            [-7, -8.8, 2, 21.0, 22.0, 23.6],
            [-4, -9.35, 3.45, 21.1, 22.3, 23.5],
            [0, -8.5, 5.65, 20.4, 22.15, 24.3],
            [3, -10.4, 7.05, 19.1, 21.65, 24.35],
            [5, -12.3, 8.25, 18.1, 21.8, 24.25],
            [7, -13.45, 9.25, 17.6, 22.32, 24.32],
            [9, -12, 9.8, 16.4, 22.45, 24.5],
            [11, -5.2, 9.45, 14.7, 22.0, 24.35],
            [13, -4, 8.8, 14.7, 21.5, 23.7],
        ]
    )
    left, right, a, b, c = CubicSpline(rows[:, 0], rows[:, 1:])(y).transpose(3, 0, 1, 2)
    top = b + x * ((c - b) / 8 + (x - 8) / 18 * ((c - b) / 8 - (b - a) / 10))

    def join(i, j, w):
        # Rounded intersection of the two fields over a band of width w.
        return np.maximum(i, j) + 0.25 / w * np.maximum(0, w - np.abs(i - j)) ** 2

    shape = np.maximum(left - x, x - right)
    shape = join(shape, np.maximum(-8.4 - y, y - 10.45 - 1.94 * smooth(x / 5)), 1.4)
    shape = join(shape, np.maximum(13.0 - z, z - top), 2.25)
    return field_solid(shape, lo, step, False)


roots = json.loads(Path("src/arterial-roots.json").read_text())
paths = json.loads(Path("src/outflow-paths.json").read_text())
solid = specimen()
# The ventricular endocardium is a thin double shell. Back both entry
# regions before cutting, or the lumen exits through the far wall as
# the cutter enters the chamber. These ellipsoids stay behind the cut.
solid += buttress([-5.6, -7.7, 11.25], [5.1, 10.5, 3.12])
solid += buttress([7.55, -5.6, 6.42], [5.4, 9.25, 4.4])
# Continue the septal side of the infundibulum to the exposed cut edge.
solid += buttress([-1.7, -11.5, 14.25], [4.5, 12.7, 5.65])
solid += buttress([-2.7, -11, 17.72], [2.94, 9.5, 4.66])

solid += septal_section()
# Join the deeper septal tissue to the lip of the cut before coring
# the LV outlet. A hollow between them used to leave a crescent groove.
solid += buttress([3.25, -4.4, 11.55], [7.0, 8.95, 7.76])
solid += buttress([3.1, -4.65, 17.35], [4.95, 6.1, 4.24])

cutters = []
for key, pts in paths.items():
    p = np.asarray(pts)
    left = key == "aorta"
    start = 4.93 if left else 5.4
    # Join the muscular portion to the back of the root before coring.
    support = p.copy()
    support[4:12, 2] -= 0.88 if left else 0.75
    wall = [(4, 3.7), (5, 4.65), (6.2, 5.15), (8, 5.45), (9.9, 5.94)]
    solid += sweep(support, wall, start, 10.07, False)
    # Blend the posterior part of the opening into the arterial wall.
    if left:
        solid += buttress([-9.0, 16.9, 9.55], [8.65, 9.25, 6.15])
        # Join the narrow medial fold behind the cut pulmonary trunk.
        solid += buttress([-2.46, 16.95, 15.52], [2.35, 4.25, 3.03])
        support[8:11, :3] = [[-9, 7.6, 8], [-9.3, 10.5, 10.3], [-9.2, 13.4, 11.8]]
        solid += sweep(support, [(8, 5.8), (9, 6.25), (10, 6.48)], 8, 10, False)
    else:
        solid += buttress([5.9, 18.9, 17.35], [8.25, 8.6, 4.05])
        # Incorporate the old pulmonary lip into the wall of the conus.
        support[6:10] = [[-3, 0, 14, 1], [-1.5, 5, 15, 1], [-1.3, 8, 16.8, 1], [1, 12, 18, 1]]
        solid += sweep(support, [(6, 3.1), (8, 5.16), (9, 5.25)], 6.8, 9, False)
        support[7:10, :3] = [[4, 7.5, 15.1], [5, 11, 17.7], [5.55, 14, 18.85]]
        solid += sweep(support, [(7, 2.6), (8, 4.95), (9, 5.52)], 7, 9, False)
    if left:
        # Flare the vestibule anteriorly without cutting through the deep
        # wall. Leave the artery, valve and path of the jet unchanged.
        p = p.copy()
        p[2:6, 2] += [0.22, 1.63, 1.11, 0.24]
        inlet = [(0, 1.85), (1, 2.1), (2, 2.48), (3, 3.85), (4, 3.96), (5, 3.52)]
    else:
        inlet = [(0, 1.85), (3, 2.5), (4.5, 3.15)]
    radius = inlet + [
        (6, 3.55),
        (8, 3.95),
        (9.5, 4.65),
        (10.5, 4.65),
        (11.7, 3.6),
        (13, 3.45),
        (15, 3.0),
    ]
    # The native pulmonary trunk already has an open lumen beyond knot 13.
    # Continuing a full-width cut into the bend punctures its posterior
    # wall. Leave the rest of the blood flow path intact.
    cutters.append(sweep(p, radius, 0, 15 if left else 13, True))
assert (cutters[0] ^ cutters[1]).is_empty(), "outflow tracts must not communicate"
for cutter in cutters:
    solid -= cutter
parts = solid.decompose()
print("shells", len(parts), flush=True)
save(max(parts, key=lambda s: s.volume()))
