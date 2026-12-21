"""Sculpt one adult East Asian face on the atlas shell, in millimetres.

The eyelids, cheekbones, nose, lips and ears are part of the skin mesh.
The internal eyeballs and the standalone eye study remain separate.
"""

import numpy as np
from scipy import sparse
from scipy.sparse.linalg import spsolve

from neutral_surface import neighbor_average


def ramp(x, a, b):
    u = np.clip((x - a) / (b - a), 0.0, 1.0)
    return u * u * (3 - 2 * u)


def target_spacing(v, outer_ear):
    """Maximum edge length in each region, in millimetres."""
    x, y, z = v.T
    if outer_ear:
        ear = (abs(x) > 63) & (z > -35) & (z < 8) & (y > 1535) & (y < 1605)
        return np.where(ear, 1.25, np.inf)
    face = (y > 1495) & (y < 1641) & (z > 38) & (abs(x) < 63)
    ear = (y > 1521) & (y < 1624) & (z > -53) & (z < 8) & (abs(x) > 46)
    detail = (
        ((abs(y - 1605) < 21) & (abs(abs(x) - 32) < 23))
        | ((abs(y - 1567) < 13) & (abs(x) < 23))
        | ((abs(y - 1536) < 15) & (abs(x) < 31))
    )
    # Ease out of the ear patch toward the unrefined scalp.
    spacing = 1.4 + 5 * ramp(y, 1608, 1624) + 4 * ramp(y, 1535, 1521)
    spacing += 5 * (ramp(z, -42, -53) + ramp(z, 0, 8))
    return np.where(face, np.where(detail, 1.0, 2.7), np.where(ear, spacing, np.inf))


def refine(v, f, outer_ear=False):
    # Split locally, bisecting shared edges on both incident triangles.
    for _ in range(20):
        size = target_spacing(v, outer_ear)
        idx = np.flatnonzero(np.isfinite(size)[f].any(1))
        tri = f[idx]
        edges = np.sort(np.stack((tri, np.roll(tri, -1, axis=1)), axis=2), axis=2)
        edges, inv = np.unique(edges.reshape(-1, 2), axis=0, return_inverse=True)
        inv = inv.reshape(-1, 3)
        a, b = edges.T
        length = np.linalg.norm(v[a] - v[b], axis=1)
        want = length > np.maximum(size[a], size[b])
        if not want.any():
            break
        # Only split a longest edge shared by both incident faces this pass.
        split = want.copy()
        score = (length + np.arange(len(length)) * 1e-12)[inv] * want[inv]
        split[inv[score < score.max(axis=1)[:, None]]] = False
        active = np.flatnonzero(split[inv].any(1))
        edge = split[inv[active]].argmax(1)
        ids = np.full(len(edges), -1)
        ids[split] = len(v) + np.arange(split.sum())
        midpoint = ids[inv[active, edge]]
        v = np.vstack((v, (v[a[split]] + v[b[split]]) * 0.5))
        a, b, c = tri[active[:, None], (edge[:, None] + np.arange(3)) % 3].T
        f[idx[active]] = np.column_stack((a, midpoint, c))
        f = np.vstack((f, np.column_stack((midpoint, b, c))))
    return v, f


def g(x):
    return np.exp(-x * x)


def brow_height(a):
    return 1614.5 + 1.55 * g((a - 39) / 10) - 0.018 * np.maximum(a - 39, 0) ** 2


def lip_offset(a, y):
    return (
        y - 1535.6 - 0.44 * g((a - 7) / 6) + 0.38 * g(a / 2.9) + 0.62 * g((a - 22) / 5)
    )


def eyes(x, y):
    u = (x - 32.2) / 15.7
    h = y - 1594.2 - 1.05 * u
    arch = np.clip(1 - u * u, 0, 1) ** 0.87
    top = h - 6.15 * arch * (1 - 0.32 * u)
    low = h + 2.38 * arch * (1 + 0.39 * u)
    window = ramp(abs(u), 1.07, 0.85)
    return u, h, top, low, window


def sculpt(p):
    v = p.copy()
    x, y, z = p.T
    a = abs(x)
    mask = (z > 29) & (y > 1485) & (y < 1660) & (a < 70)
    a, y, z = a[mask], y[mask], z[mask]
    # Transition across the brow, temples, cheekbones and chin.
    cheek = 7.6 * g((a - 43) / 20) * g((y - 1574) / 23)
    socket = 5.6 * g((a - 30) / 21) * g((y - 1598) / 18)
    bridge = 1.6 * g((a - 14) / 8) * g((y - 1598) / 24)
    jaw = 2.7 * g((a - 36) / 19) * g((y - 1535) / 25)
    chin = 1.35 * g((a - 7) / 22) * g((y - 1511) / 12)
    browline = brow_height(a)
    brow = 2.15 * g((y - browline) / 6.2) * ramp(a, 9, 21) * ramp(a, 56, 41)
    shift = cheek + socket + bridge + jaw + chin + brow
    # Orbital planes and eyelid folds.
    u, h, top, low, window = eyes(a, y)
    shift += 1.95 * g(u / 0.82) * g(h / 9) - 1.25 * g((h + 0.1) / 3.1) * g(u / 0.95)
    shift += window * (
        1.1 * g((top - 1.3) / 2.28)
        + 0.5 * g((low + 1.4) / 1.8)
        - 0.56 * g(top / 0.94)
        - 0.23 * g(low / 0.85)
        - 0.44 * g((top - 3.35) / 1.13)
    )
    shift += (
        0.86 * g((u + 0.95) / 0.15) * g((h - 1.0) / 4)
        - 0.43 * g((low + 5.9) / 1.84) * g((u - 0.15) / 0.8)
        + 1.35 * g((h + 7) / 4.1) * g(u / 0.8)
    )
    # Nasal tip, wings and alar crease.
    shift += -1.3 * g(a / 12) * g((y - 1574) / 14) + 3.8 * g(a / 9) * g((y - 1568) / 6)
    shift += 5.35 * g((a - 14) / 5.9) * g((y - 1566) / 6.1)
    shift -= 1.85 * g((a - 19.1 + 0.042 * (y - 1566) ** 2) / 1.9) * g((y - 1566) / 7.2)
    shift -= 3.6 * g((a - 9) / 4.1) * g((y - 1563 + 0.07 * (a - 9)) / 1.74)
    shift += 1.8 * g(a / 3.1) * g((y - 1559) / 4)
    shift -= 1.7 * g((a - 13) / 6.2) * g((y - 1559) / 2.7)
    # Lip line and philtrum.
    shift += 2.0 * g(a / 19) * g((y - 1542) / 15)
    shift += 0.66 * g((a - 4) / 2.2) * g((y - 1550) / 6.6)
    shift -= 0.5 * g(a / 2.7) * g((y - 1550) / 6.6)
    t = lip_offset(a, y)
    shape = ramp(a, 27, 9)
    peak = g((a - 6) / 4.2)
    shift += shape * (
        3.15 * g((t - 3.4 - 0.7 * peak) / 4.1)
        + 4.55 * g((t + 4.1) / 5.1)
        - 1.6 * g(t / 1.1)
    )
    shift -= 1.55 * g((a - 24.8) / 3.2) * g(t / 2.5)
    shift -= 1.25 * g((t + 12.4) / 3.7) * g(a / 16)
    # Blend the under-eye and cheek contours into the silhouette.
    front = ramp(z, 32, 55) * ramp(y, 1487, 1506) * ramp(y, 1660, 1642)
    shift += 1.7 * g((a - 22) / 10) * g((y - 1586) / 13)
    shift -= 0.8 * g((a - 23 + 0.35 * (y - 1556)) / 3) * g((y - 1555) / 11)
    v[mask, 2] += front * shift
    v[mask, 0] += (
        np.sign(x[mask]) * 3.1 * ramp(a, 27, 52) * g((y - 1574) / 44) * ramp(z, 24, 54)
    )
    # Keep a soft tissue margin above the frontal bone.
    x, y, z = p.T
    v[:, 2] += 2.15 * g((y - 1654) / 17) * g(x / 56) ** 0.5 * ramp(z, 19, 52)
    # Pinna relief on the two sides of the same continuous mesh.
    a = abs(x)
    mask = (a > 44) & (y > 1526) & (y < 1623) & (z > -55) & (z < 8)
    a, y, z = a[mask], y[mask], z[mask]
    h = (y - 1569) / 35
    u = (z + 21 + 6 * h) / (18 + 3.2 * h)
    r = np.sqrt((h + 0.02 * u) ** 2 + u * u)
    pad = ramp(r, 1.13, 0.5)
    helix = 86.8 + 7.3 * h - 7.3 * h * h
    ear = (helix - 6.3 - a - 4.2 * u) * pad
    ear += 5.75 * g((r - 0.74) / 0.17) * ramp(h, -0.82, -0.42)
    ear += 4.6 * g((r - 0.45) / 0.145) * ramp(u, 0.32, -0.14)
    ear += 2.1 * g((u - 0.12) / 0.125) * g((h - 0.47) / 0.21)
    ear -= 7.2 * g((u - 0.07) / 0.33) * g((h + 0.04) / 0.30)
    ear += 4.0 * g((u - 0.48) / 0.2) * g((h + 0.09) / 0.21)
    ear += 4.7 * g((h + 0.58) / 0.36) * g(u / 0.55)
    # Roll the front edge into the cheek and expose the concha from the front.
    ear *= 1 - 0.85 * ramp(u, -0.36, 0.61) * ramp(h, -0.79, -0.26)
    ear *= ramp(a, 44, 58) * ramp(h, 1.03, 0.53) * ramp(h, -1.07, -0.63)
    v[mask, 2] += 0.34 * ear
    v[mask, 0] += np.sign(x[mask]) * ear
    return v


def ear_folds(v, faces):
    # The ear has stretched sideways. Redistribute long triangles across
    # its anterior face before carving the rim and bowl into that surface.
    v, faces = refine(v, faces, outer_ear=True)
    avg = neighbor_average(len(v), faces)
    x, y, z = v.T
    weight = (
        ramp(abs(x), 63, 70)
        * ramp(z, -36, -26)
        * ramp(z, 5, -6)
        * ramp(y, 1536, 1549)
        * ramp(y, 1605, 1592)
    )[:, None]
    for _ in range(6):
        v += 0.43 * weight * (avg @ v - v)
    h = (y - 1568) / 26
    u = (abs(x) - 77.3 - 4.1 * h) / 10.7
    r = np.hypot(u, h)
    rim = 3.9 * g((r - 0.83) / 0.17) * ramp(u, -0.9, -0.25)
    bowl = 4.0 * g((u + 0.19) / 0.41) * g((h + 0.07) / 0.39)
    ridge = 2.1 * g((r - 0.39) / 0.17) * ramp(u, -0.46, 0.18)
    v[:, 2] += weight[:, 0] * (rim + ridge - bowl)
    return v, faces


def face_tone(v):
    """Monochrome surface accents on the same landmarks as the relief."""
    x, y, z = v.T
    a = abs(x)
    _, _, top, low, window = eyes(a, y)
    lid = ramp(top, 0.3, -0.85) * ramp(low, -0.32, 0.82) * window
    r = np.hypot(a - 31.4, y - 1596.3)
    iris = (
        0.75 * ramp(r, 6.45, 5.35)
        + 0.12 * g((r - 5.32) / 0.58)
        + 0.20 * ramp(r, 3.2, 2.1)
    )
    iris *= 1 - 0.98 * g(np.hypot(x - np.sign(x) * 31.4 + 1.75, y - 1598.1) / 1.14)
    pigment = lid * iris + window * (
        0.76 * g(top / 1.4) + 0.17 * g(low / 0.74) + 0.13 * g((top - 3.4) / 1.1)
    )
    pigment += 0.13 * g((a - 32) / 20) * g((y - 1597) / 12)
    browline = brow_height(a)
    arch = g((a - 40) / 9)
    depth = 4.25 + 1.0 * arch - 0.21 * np.maximum(a - 40, 0)
    pigment += (
        (0.63 - 0.09 * arch)
        * ramp(abs(y - browline) - depth, 3.2, -2.9)
        * ramp(a + 0.21 * (browline - y), 8, 23)
        * ramp(a + 0.5 * (y - browline), 57, 47)
    )
    pigment += 0.82 * g(((a - 9) / 4.2) ** 2) * g((y - 1563 + 0.07 * (a - 9)) / 1.85)
    pigment += 0.105 * g((a - 14) / 6.8) * g((y - 1560) / 4)
    t = lip_offset(a, y)
    upper = (7.7 + 1.25 * g((a - 7) / 5.2)) * ramp(a, 27, 7)
    lower = 10.1 * ramp(a, 26, 7)
    vermilion = ramp(t - upper, 3.2, -2) * ramp(t + lower, -2, 1)
    pigment += 0.55 * g(t / 1.13) * ramp(a, 27, 21)
    pigment += (0.18 + 0.10 * ramp(t, -2, 2)) * vermilion * ramp(a, 26, 19)
    return np.clip(pigment, 0, 1) * ramp(z, 46, 59)


def fit_contour(v):
    """Apply the same jaw contour in place to the skin and facial muscles."""
    x, y, z = v.T.copy()
    jaw = ramp(z, -16, 25) * ramp(y, 1460, 1490) * ramp(y, 1608, 1564)
    width = 2.2 * g((y - 1564) / 23) + 4.75 * g((y - 1511) / 16)
    width += 3.0 * g((y - 1497) / 19) * ramp(z, 33, 63)
    v[:, 0] += np.sign(x) * jaw * width * ramp(abs(x), 5, 43)
    v[:, 1] -= 8.25 * jaw * ramp(y, 1593, 1569)
    v[:, 1] -= 2.8 * jaw * g((y - 1497) / 20) * g(x / 24)
    v[:, 2] += 3.2 * g((y - 1505) / 14) * g(x / 22) * ramp(z, 45, 70)


def shape_face(vertices, faces):
    """Return the refined shell, triangles and per-vertex facial tone."""
    # Relax the recessed caps over the orbits before sculpting eyelids.
    v = vertices.copy()
    x, y, z = v.T.copy()
    avg = neighbor_average(len(v), faces)
    mask = (((abs(x) - 32) / 21) ** 2 + ((y - 1596) / 11) ** 2 < 1) & (z > 43)
    laplace = sparse.eye(len(v), format="csr") - avg
    v[mask] = spsolve(laplace[mask][:, mask], avg[mask][:, ~mask] @ v[~mask])
    front = ramp(z, 30, 45) * ramp(y, 1491, 1525) * ramp(y, 1656, 1624)
    for _ in range(8):
        v += 0.28 * front[:, None] * (avg @ v - v)

    # Redistribute the split edges before applying the fine relief.
    v, faces = refine(v, faces.copy())
    x, y, z = v.T.copy()
    avg = neighbor_average(len(v), faces)
    front = ramp(z, 29, 47) * ramp(y, 1488, 1510) * ramp(y, 1658, 1630)
    sides = (
        ramp(abs(x), 44, 63)
        * ramp(y, 1520, 1545)
        * ramp(y, 1625, 1612)
        * ramp(z, -54, -41)
        * ramp(z, 16, -2)
    )
    weight = np.maximum(front, sides)[:, None]
    for _ in range(12):
        v += 0.55 * weight * (avg @ v - v)

    result = sculpt(v)
    x, y, z = v.T
    front = ramp(y, 1510, 1535) * ramp(z, 23, 48) * ramp(y, 1653, 1635) * 0.27
    sides = (
        ramp(abs(x), 42, 53)
        * ramp(y, 1515, 1535)
        * ramp(y, 1632, 1615)
        * ramp(z, -56, -41)
        * ramp(z, 15, 0)
    )
    weight = np.maximum(front, sides)[:, None]
    for _ in range(5):
        result += 0.49 * weight * (avg @ result - result)
    result, faces = ear_folds(result, faces)
    # Pigment follows the same vertices as the relief through the final fit.
    tone = face_tone(result)
    fit_contour(result)
    return result, faces, tone
