"""Build the shared full skeleton and cranium in atlas millimetres."""

import numpy as np
import trimesh
from embreex.mesh_construction import TriangleMesh
from embreex.rtcore_scene import EmbreeScene
import igl
from scipy import ndimage
from scipy.interpolate import CubicSpline
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

from neutral_surface import neighbor_average
from tongue import hyoid_pose


def smooth(v, f, n, strength=0.45):
    avg = neighbor_average(len(v), f)
    for _ in range(n):
        v += strength * (avg @ v - v)
    return avg


def main_solid(mesh):
    # A few teeth and phalanges include detached, sub-voxel slivers.
    return max(
        mesh.split(only_watertight=False, repair=False), key=lambda s: len(s.faces)
    )


def occupancy(mesh, origin, step, grid):
    # Fill each solid separately by counting the crossings along a set of
    # parallel rays. Clipping to its own bounds keeps small parts inexpensive.
    v = (np.asarray(mesh.vertices) - origin) / step
    x, y, z = np.floor(v.min(0)).astype(int)
    i, j, k = np.ceil(v.max(0)).astype(int) + 1
    scene = EmbreeScene()
    _geometry = TriangleMesh(scene, v.astype("f"), mesh.faces.astype("i"))
    m, n = np.mgrid[x:i, y:j]
    p = np.column_stack((m.ravel(), n.ravel(), np.full(m.size, z - 1))).astype("f")
    p[:, :2] += [0.0013, 0.0027]
    hit = np.zeros((i - x, j - y, k - z), dtype=bool)
    for _ in range(100):
        distance = scene.run(p, np.full_like(p, [0, 0, 1]), query="DISTANCE")
        use = (distance >= 0) & (distance < k - z + 2)
        if not np.any(use):
            break
        p = p[use]
        p[:, 2] += distance[use]
        ix, iy, iz = np.ceil(p - [x + 0.5, y + 0.5, z]).astype(int).T
        hit[ix, iy, iz] ^= True
        p[:, 2] += 0.001
    # Ignore rays that just grazed a triangle and have no matching exit.
    solid = np.logical_xor.accumulate(hit, axis=2)
    solid[solid[:, :, -1]] = False
    grid[x:i, y:j, z:k] |= solid


def join_shell(parts, step, limit, *, thoracic=False):
    # Remove internal contact faces without merging other anatomy (notably
    # the mandible and teeth). Round sub-millimetre fissures before reducing.
    points = np.vstack([m.vertices for m in parts])
    origin = points.min(0) - step * 6
    size = np.ceil(np.ptp(points, axis=0) / step).astype(int) + 13
    grid = np.zeros(size, dtype=bool)
    for m in parts:
        occupancy(m, origin, step, grid)
    ball = np.sum(np.mgrid[-2:3, -2:3, -2:3] ** 2, axis=0) <= 4
    grid = ndimage.binary_closing(grid, structure=ball)
    density = ndimage.gaussian_filter(grid.astype("f"), 1.13)
    if thoracic:
        # The flat upper ribs are only a few grid cells thick. Preserve
        # the full cross-section through the subclavian grooves.
        upper = int((1374 - origin[1]) / step)
        field = ndimage.gaussian_filter(grid[:, upper:].astype("f"), 0.79)
        density[:, upper:] = field + 0.13
    v, f, _, _ = marching_cubes(density, 0.47, allow_degenerate=False)
    shell = trimesh.Trimesh(v * step + origin, f[:, ::-1], process=False)
    groups = shell.split(only_watertight=False, repair=False)
    keep = max(groups, key=lambda m: len(m.faces))
    if keep.volume < 0:
        keep.invert()
    smooth(keep.vertices, keep.faces, 5)
    if len(keep.faces) > limit:
        v, f, *_ = igl.qslim(
            np.asfortranarray(keep.vertices),
            np.asfortranarray(keep.faces, dtype=np.int32),
            limit,
        )
        keep = trimesh.Trimesh(v, f, process=False)
    smooth(keep.vertices, keep.faces, 3, 0.36)
    if not keep.is_volume:
        raise ValueError("Open or inconsistently wound bone surface")
    return keep


def nearest_label(mesh, parts, labels):
    samples = []
    codes = []
    for m, label in zip(parts, labels):
        p = np.vstack([m.vertices, m.triangles_center])
        samples.append(p)
        codes.append(np.full(len(p), label))
    ids = cKDTree(np.vstack(samples)).query(mesh.vertices)[1]
    return np.concatenate(codes)[ids]


def suture_lines(shell, labels):
    # Split only edges crossing a plate boundary. Both adjacent triangles
    # use the same new vertex, so a suture never opens a crack in the vault.
    v, f = np.asarray(shell.vertices), np.asarray(shell.faces)
    x, y, z = v.T
    cap = np.clip((y - 1590 - 0.3 * np.maximum(z + 10, 0)) / 10, 0, 1)
    edges, indices = np.unique(
        np.sort(np.stack((f, np.roll(f, -1, axis=1)), axis=2), axis=2).reshape(-1, 2),
        axis=0,
        return_inverse=True,
    )
    a, b = edges.T
    cut = (labels[a] != labels[b]) & (cap[a] + cap[b] > 0)
    mid = np.full(len(edges), -1)
    mid[cut] = len(v) + np.arange(cut.sum())
    ids = mid[indices.reshape(-1, 3)]
    split = (ids >= 0).any(1)
    centers = len(v) + cut.sum() + np.arange(split.sum())
    new = np.vstack((v, v[edges[cut]].mean(1), v[f[split]].mean(1)))
    new_faces = [f[~split]]
    for i in range(3):
        a, b = f[split, i], f[split, (i + 1) % 3]
        c = ids[split, i]
        hit = c >= 0
        new_faces.extend(
            [
                np.c_[a[hit], c[hit], centers[hit]],
                np.c_[c[hit], b[hit], centers[hit]],
                np.c_[a[~hit], b[~hit], centers[~hit]],
            ]
        )
    lines = np.r_[np.zeros(len(v)), cap[edges[cut]].mean(1), cap[f[split]].mean(1)]
    folded = trimesh.Trimesh(new, np.vstack(new_faces), process=False)
    folded.vertices -= folded.vertex_normals * lines[:, None] * 0.055
    return folded, lines


def skull(parts, source):
    names = (
        "frontal bone",
        "parietal bone",
        "occipital bone",
        "temporal bone",
        "sphenoid bone",
        "ethmoid",
        "vomer",
        "inferior nasal concha",
        "maxilla",
        "nasal bone",
        "zygomatic bone",
        "lacrimal bone",
        "palatine bone",
    )
    plates = [source(k) for name in names for k in sorted(parts[name])]
    shell = join_shell(plates, 0.7, 92000)
    v, f = shell.vertices, shell.faces
    # Follow the original plate boundaries across the vault with a shallow
    # suture. Do not mark interfaces inside the orbits or nasal passages.
    ids = nearest_label(shell, plates, np.arange(len(plates)))
    # Remove isolated labels inside an adjacent plate before tracing seams.
    avg = neighbor_average(len(v), f)
    weights = np.eye(len(plates))[ids]
    for _ in range(4):
        weights = 0.35 * weights + 0.65 * (avg @ weights)
    ids = weights.argmax(1)
    # Allow for the coarser muscle layer at the temples.
    x, y, z = v.T
    v[:, 0] -= (
        np.sign(x) * 0.72 * np.exp(-(((y - 1638) / 16) ** 2) - ((z + 18) / 19) ** 2)
    )
    shell, suture = suture_lines(shell, ids)
    # The previous head mesh also included the free hyoid. BodyParts3D
    # lists the same geometry twice (FJ2772 and FJ3201), so retain one.
    extra = [source(min(parts["hyoid bone"]))]
    extra[0].vertices = hyoid_pose(extra[0].vertices)
    for name in ["mandible", "tooth"]:
        for k in sorted(parts[name]):
            m = main_solid(source(k))
            smooth(m.vertices, m.faces, 2, 0.35)
            extra.append(m)
    joined = trimesh.util.concatenate([shell] + extra)
    return joined, np.pad(suture, (0, len(joined.vertices) - len(suture)))


def costal_branch(points, side):
    # Sweep an oval section from the cut face of a rib towards the
    # cartilage above it. The end sections sit inside the adjoining solids.
    samples = np.array(points, dtype=float)
    curve = CubicSpline(np.arange(len(samples)), samples, bc_type="natural")
    t = np.linspace(0, len(samples) - 1, 54)
    path = curve(t)
    tangent = curve(t, 1)[:, :3]
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    normal = np.cross(tangent, [0, 1, 0])
    normal /= np.linalg.norm(normal, axis=1)[:, None]
    up = np.cross(normal, tangent)
    a = np.arange(24) * np.pi / 12
    rings = path[:, None, :3] + path[:, None, 3:4] * (
        0.76 * normal[:, None, :] * np.cos(a)[:, None]
        + up[:, None, :] * np.sin(a)[:, None]
    )
    rings[:, :, 0] *= side
    v = np.vstack([rings.reshape(-1, 3), path[[0, -1], :3] * [side, 1, 1]])
    ids = np.arange(rings.size // 3).reshape(len(path), -1)
    i = ids[:-1].ravel()
    j = np.roll(ids[:-1], -1, axis=1).ravel()
    f = np.vstack([np.c_[i, j, i + 24], np.c_[j, j + 24, i + 24]])
    for k, edge in enumerate([ids[0], ids[-1, ::-1]]):
        f = np.vstack(
            [f, np.c_[edge, np.full(len(edge), len(v) - 2 + k), np.roll(edge, -1)]]
        )
    return trimesh.Trimesh(v, f, process=False)


def skeleton(parts, source):
    ribs = parts["rib"] - parts["floating rib"]
    sternum = parts["manubrium"] | parts["body of sternum"] | parts["xiphoid process"]
    bone = [source(k) for k in sorted(ribs | sternum)]
    cartilage = [source(k) for k in sorted(parts["costal cartilage"])]
    # The source contains pairs 1-7. Continue the costal margin with the
    # indirect attachments for 8-10, retaining the two free pairs below.
    branches = [
        [
            (117, 1165, 55, 8),
            (110, 1161, 64, 8.5),
            (98, 1158, 74, 8),
            (84, 1161, 83, 7.6),
            (69, 1174, 89, 7.5),
            (58, 1197, 98, 6.5),
        ],
        [
            (120, 1137, 28, 7),
            (115, 1131, 42, 7.6),
            (107, 1129, 56, 7.8),
            (97, 1132, 70, 7.2),
            (87, 1144, 79, 6.8),
            (80, 1165, 84, 6.5),
        ],
        [
            (118, 1111, 10, 6.2),
            (115, 1106, 26, 6.4),
            (111, 1106, 40, 6),
            (106, 1113, 52, 5.8),
            (103, 1121, 59, 5.4),
            (101, 1130, 63, 5),
        ],
    ]
    cartilage.extend(costal_branch(p, s) for s in (-1, 1) for p in branches)
    cage = join_shell(bone + cartilage, 0.94, 63000, thoracic=True)
    material = nearest_label(
        cage, bone + cartilage, [0] * len(bone) + [1] * len(cartilage)
    ).astype(float)
    avg = neighbor_average(len(cage.vertices), cage.faces)
    material = 0.45 * material + 0.55 * (avg @ material)
    # Fit the anterior costal arch just behind the pectoral/abdominal wall.
    x, y, z = cage.vertices.T.copy()
    ax = abs(x)
    recess = 9.6 * np.exp(-(((ax - 65) / 33) ** 2) - ((y - 1234) / 22) ** 2)
    recess += 7.2 * np.exp(-(((ax - 70) / 28) ** 2) - ((y - 1187) / 36) ** 2)
    cage.vertices[:, 2] -= recess * np.clip((z - 59) / 30, 0, 1)

    # Leave space for the chest wall at the manubrium and the lateral arch.
    def bell(distance):
        return np.exp(-(distance**2))

    cage.vertices[:, 2] -= (
        np.clip((z - 15) / 18, 0, 1)
        * bell(ax / 18)
        * (1.6 * bell((y - 1334) / 15) + 1.35 * bell((y - 1396) / 13))
    )
    cage.vertices[:, 0] -= (
        np.sign(x)
        * 1.3
        * bell((ax - 129) / 13)
        * bell((y - 1204) / 18)
        * bell((z - 42) / 19)
    )
    cage.vertices[:, 2] -= (
        1.1 * bell((ax - 99) / 15) * bell((y - 1131) / 14) * bell((z - 76) / 15)
    )
    cage.vertices[:, 2] += (
        9.5
        * bell((y - 1386) / 15)
        * bell(x / 18)
        * np.clip((56 - z) / 21, 0, 1)
        * np.clip((z - 12) / 15, 0, 1)
    )
    cage.vertices[:, 1] -= (
        1.9 * bell(ax / 20) * bell((y - 1403) / 10) * bell((z - 40) / 18)
    )
    separate = []
    for k in sorted(parts["floating rib"]):
        m = source(k)
        smooth(m.vertices, m.faces, 3)
        separate.append(m.simplify_quadric_decimation(face_count=1800))
    # Load individual solids at source resolution. Decimating an entire
    # limb as one mesh loses finger joints, vertebral arches and thin edges.
    groups = (
        "cervical vertebra",
        "thoracic vertebra",
        "lumbar vertebra",
        "intervertebral disk",
        "sacrum",
        "hip bone",
        "clavicle",
        "scapula",
        "humerus",
        "radius",
        "ulna",
        "carpal bone",
        "metacarpal bone",
        "phalanx of finger",
        "femur",
        "tibia",
        "fibula",
        "patella",
        "tarsal bone",
        "metatarsal bone",
        "phalanx of toe",
        "sesamoid bone of foot",
    )
    for k in sorted(set.union(*(parts[name] for name in groups))):
        m = source(k)
        if k in parts["intervertebral disk"]:
            # These very thin surfaces include sub-voxel fragments which
            # turn into zero-area faces after packing the atlas.
            m = join_shell([m], 0.45, 1550)
        elif len(m.faces) < 1000:
            m = main_solid(m).subdivide_loop(iterations=1)
        else:
            smooth(m.vertices, m.faces, 2, 0.35)
        fit_bone(m, k, parts)
        separate.append(m)
    mesh = trimesh.util.concatenate([cage] + separate)
    return mesh, np.pad(material, (0, len(mesh.vertices) - len(material)))


def fit_bone(mesh, key, parts):
    # Local clearances under the registered muscle envelope. Restrict the
    # adjustments to surface prominences and leave the joint centres fixed.
    v = mesh.vertices
    x, y, z = v.T.copy()
    ax = abs(x)

    def falloff(*distances):
        return np.exp(-sum(d**2 for d in distances))

    if key in parts["lumbar vertebra"] or key in parts["thoracic vertebra"]:
        v[:, 2] += (
            12.5 * falloff(x / 16, (y - 1135) / 74) * np.clip((-z - 39) / 22, 0, 1)
        )
    elif key in parts["clavicle"]:
        v[:, 1] -= 1.3 * falloff((ax - 138) / 17, (y - 1433) / 12)
    elif key in parts["hip bone"]:
        v[:, 0] -= np.sign(x) * 2 * falloff((ax - 137) / 19, (y - 1018) / 16)
        v[:, 1] -= 1.5 * falloff((ax - 107) / 20, (y - 1034) / 18)
    elif key in parts["tibia"]:
        v[:, 2] -= 7.4 * falloff((y - 193) / 113, (z + 7) / 18)
    elif key in parts["fibula"]:
        v[:, 0] -= np.sign(x) * 2 * falloff((y - 102) / 42)
    elif key in parts["femur"]:
        v[:, 0] += np.sign(x) * 1.2 * falloff((ax - 35) / 14, (y - 470) / 19)
    elif key in parts["phalanx of toe"]:
        # Fit the lateral toe tips without altering the big toe or the ankle.
        lateral = np.clip((ax - 125) / 19, 0, 1)
        if any(
            key in ids
            for name, ids in parts.items()
            if name.startswith("distal phalanx of ")
        ):
            v[:] += (v.mean(axis=0) - v) * (0.14 * lateral[:, None])
        v[:, 2] -= 2.75 * lateral * np.clip((z - 52) / 24, 0, 1)
    elif key in parts["phalanx of finger"]:
        v[:] += (v.mean(axis=0) - v) * 0.09
        v[:, 2] += 0.6 * falloff((ax - 312) / 14, (y - 810) / 18)
    elif key in parts["metacarpal bone"] or key in parts["carpal bone"]:
        v[:, 0] -= np.sign(x) * 1.25 * falloff((ax - 292) / 28, (y - 857) / 29)
        v[:, 2] += 1.1 * falloff((ax - 299) / 20, (y - 844) / 29) + 0.65 * falloff(
            (ax - 283) / 16, (y - 800) / 15
        )
