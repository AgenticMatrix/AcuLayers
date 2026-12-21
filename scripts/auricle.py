"""Auricular relief, built into the temporal part of the atlas skin."""

import numpy as np
from scipy.interpolate import CubicSpline, LinearNDInterpolator
from scipy.spatial import cKDTree


def fade(x, a, b):
    u = np.clip((x - a) / (b - a), 0, 1)
    return u * u * (3 - 2 * u)


def bell(t):
    return np.exp(-t * t)


def ridge(u, h, points):
    """Sample a tapered fold along a spline in the ear's local plane."""
    path = np.asarray(points)
    length = np.linalg.norm(np.diff(path[:, :2], axis=0), axis=1)
    d = np.r_[0, np.cumsum(length)]
    curve = CubicSpline(d, path, bc_type="natural")(
        np.linspace(0, d[-1], int(d[-1] * 6) + 2)
    )
    distance, idx = cKDTree(curve[:, :2]).query(np.column_stack((u, h)))
    return curve[idx, 2] * bell(distance / curve[idx, 3])


def outline(u, h):
    # Anterior at right, superior at top. The upper arc is wider than the
    # attachment of the lobule. Interpolate radius so each ray stays ordered.
    points = np.array(
        [
            [13, 0],
            [14, 6],
            [14, 14],
            [11, 21],
            [4, 25.6],
            [-4, 26.5],
            [-11, 24],
            [-15, 17],
            [-16, 8],
            [-14.5, 0],
            [-12, -8],
            [-8, -17],
            [-5, -24],
            [0, -27],
            [6, -26],
            [10, -22],
            [10.8, -16],
            [10, -10],
            [12, -6],
            [13, 0],
        ]
    )
    angle = np.unwrap(np.arctan2(points[:, 1], points[:, 0]))
    radius = CubicSpline(angle, np.linalg.norm(points, axis=1), bc_type="periodic")
    return radius(np.arctan2(h, u))


def cartilage(u, h):
    # Fold centreline samples are (anterior, superior, relief, width), in mm.
    stem = ridge(
        u,
        h,
        [
            [1, -13, 1.6, 3.5],
            [-4, -9, 3.7, 3.3],
            [-7, -4, 4.4, 3.2],
            [-8, 2, 4.6, 3.2],
            [-6, 7, 4.3, 3.0],
            [-4, 10, 3.5, 3.1],
            [-5.0, 16, 3.7, 2.7],
            [-3, 21, 1.7, 2.2],
        ],
    )
    fork = ridge(
        u,
        h,
        [
            [-6, 8, 3.7, 2.7],
            [-2, 8.7, 4.2, 2.3],
            [3, 10.7, 3.6, 2.1],
            [9, 14, 0.8, 2.0],
        ],
    )
    root = ridge(
        u,
        h,
        [
            [12, 10, 2.2, 3.4],
            [10, 6, 4.4, 2.9],
            [7, 4, 4.0, 2.3],
            [2, 2, 2.1, 1.9],
            [-2, 2, 0.6, 1.7],
        ],
    )
    antihelix = (stem**4 + fork**4) ** 0.25
    # Triangular fossa above the bifurcation, concha below the crus.
    bowl = 6.6 * bell((u - 2) / 7.2) * bell((h + 3.6) / 7.9)
    bowl += 5.3 * bell((u - 6) / 3.3) * bell((h + 3) / 3.9)
    bowl += 3.3 * bell((u - 2) / 5.0) * bell((h - 15.3) / 3.5)
    bowl += 2.5 * bell((u - 1) / 6.3) * bell((h - 5.5) / 3.4)
    tragus = 6.8 * bell((u - 10.2) / 3.35) * bell((h + 3) / 4.2)
    antitragus = 5.0 * bell((u - 3.5) / 3.2) * bell((h + 11.7) / 3.3)
    notch = 3.8 * bell((u - 8) / 2.8) * bell((h + 9.4) / 2.9)
    return antihelix + root + tragus + antitragus - bowl - notch


def ear_coordinates(y, z):
    """The upper pole leans back relative to the earlobe."""
    h = y - 1569
    u = z + 21 + 0.19 * h
    return u, h, np.hypot(u / 15, h / 26)


def concha_tone(a, y, z):
    """Local shading at the closed auditory opening and under the tragus."""
    u, h, _ = ear_coordinates(y, z)
    entrance = 0.51 * bell((u - 7.2) / 2.75) * bell((h + 3.25) / 3.75)
    bowl = 0.11 * bell((u - 4.2) / 6.0) * bell((h + 3.0) / 6.1)
    return (entrance + bowl) * fade(a, 63, 67) * fade(a, 76, 70)


def sculpt_ears(v):
    x, y, z = v.T
    u, h, r = ear_coordinates(y, z)
    use = (abs(x) > 43) & (r < 1.64)
    a, r, u, h = abs(x[use]), r[use], u[use], h[use]
    d = np.maximum(np.hypot(u, h), 1e-8)
    outer = 1.64 * d / np.maximum(r, 1e-8)
    # Reserve separate bands for the bowl, the folded rim and the return to
    # the scalp. Each band shares the same vertices along the next seam.
    r = np.interp(r, [0, 0.73, 1.03, 1.64], [0, 1, 1.36, 1.64])
    size = outline(u, h)
    du, dh = u / d, h / d
    edge_u, edge_h = size * du, size * dh
    # A free helix rolls behind the ear. Anteriorly it flattens into the
    # temple, and inferiorly it becomes the soft volume of the lobule.
    free = 1 - fade(edge_u, 3, 14) * fade(edge_h, 20, 6)
    curl = free * fade(edge_h, -22, -9)
    prominence = 76.45 + 0.172 * edge_h - 0.45 * edge_u
    crest = prominence + 5.15 * curl + 1.7 * (1 - free)
    top = r <= 1
    ur, hr = r * edge_u, r * edge_h
    inset = size * (1 - r)
    soft = 4.75 * bell((ur - 1.0) / 10) * bell((hr + 20.5) / 9.5)
    base = 76.45 + 0.172 * hr - 0.45 * ur
    rim = 5.45 * curl * bell(inset / 2.82) - 2.55 * curl * bell((inset - 3.65) / 1.63)
    body = base + rim + soft + cartilage(ur, hr) * fade(inset, 0, 3.5)
    body += 1.7 * (1 - free) * bell(inset / 3)
    # Radial cross-section from the crest around the back to the scalp.
    knots = [1, 1.07, 1.14, 1.21, 1.28, 1.36, 1.64]
    weights = CubicSpline(knots, np.eye(len(knots)), bc_type="clamped")(
        np.clip(r, 1, 1.64)
    )

    def blend(*values):
        return sum(c * w for c, w in zip(values, weights.T))

    crest += 4.75 * bell((edge_u - 1.0) / 10) * bell((edge_h + 20.5) / 9.5)
    free *= 0.73 + 0.27 * fade(edge_h, -20, 10)
    root = size + 1.0 - free * size * 0.46
    radius = blend(
        size,
        size + 2.0,
        size + 2.5,
        size + 1.0 - 2.1 * free,
        size + 0.7 - 7.3 * free,
        root,
        root,
    )
    t = np.clip((r - 1.36) / 0.28, 0, 1)
    radius = np.where(
        r > 1.36,
        root
        + (outer - root) * t * t * (3 - 2 * t)
        + (outer * 0.61 / 1.64) * t * t * (t - 1),
        radius,
    )
    radius = np.where(top, r * size, radius)
    # Follow the original scalp at the new location of each surface point.
    us, hs = du * radius, dh * radius
    scalp = a.copy()
    for side in (-1, 1):
        m = side * x[use] > 0
        f = LinearNDInterpolator(np.column_stack((u[m], h[m])), a[m])
        scalp[m] = f(us[m], hs[m])
    scalp = np.where(np.isfinite(scalp), scalp, a)
    crest = np.maximum(crest, scalp + 2.8)
    height = blend(
        crest,
        crest - 0.95,
        crest - 3.2,
        scalp + 0.61 * (crest - scalp),
        scalp + 0.35 * (crest - scalp),
        scalp + 2.2,
        scalp,
    )
    height = np.where(r > 1.36, scalp + 2.2 * (1 - fade(t, 0, 0.58)), height)
    height = np.where(top, np.maximum(body, scalp + 0.35), height)
    dx = height - scalp
    v[use, 0] = np.sign(x[use]) * height
    v[use, 1] = 1569 + hs
    v[use, 2] = -21 + us - 0.19 * hs + 0.12 * dx
