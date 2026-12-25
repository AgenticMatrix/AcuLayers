"""Oral surface and extrinsic tongue muscles in atlas millimetres (+Z anterior)."""

import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.spatial import cKDTree


def fade(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bell(x):
    return np.exp(-x * x)


def hyoid_pose(points):
    """Fit the source hyoid and its muscle origins to the resting jaw."""
    # In this atlas the inferior anterior C3 margin is at (y,z)=(1510,-13.6)
    # and retrognathion at (1505.9,58.7). Bring the anterosuperior body
    # just below their line. Reference landmarks: PMC8357209, Table 1.
    # Rotate rigidly about the body to preserve the paired horns.
    pivot = np.array([0, 1506, 25])
    a = np.deg2rad(-8)
    c, s = np.cos(a), np.sin(a)
    return (points - pivot) @ [[1, 0, 0], [0, c, s], [0, -s, c]] + pivot + [0, -7, -4.5]


def tongue(rng):
    # Posterior wall, root, body, free blade and rounded apex. Interpolate
    # squared radii to meet the end poles with a smooth tangent.
    stations = [5, 8, 14, 22, 28, 34, 41, 49, 56, 62, 66, 69, 70]
    width = np.array([0, 11, 16.5, 19.4, 19.7, 18.9, 17.2, 15.3, 14.2, 13.1, 10.7, 6, 0])
    # Sagittal sweep of the oral surface, excluding the deep floor-of-mouth
    # attachment. Regional shape references: Sanders & Mu, Anat Rec (2013),
    # Fig. 7 (PMC3687025), and the section depths in PMC3787083. These are
    # fitted atlas coordinates, not measurements from a single subject.
    roof = np.array(
        [1526, 1533, 1539, 1542.4, 1543.6, 1544.1, 1543.6, 1541.8, 1539.5, 1537.5, 1536.1, 1535, 1533.8]
    )
    floor = np.array(
        [1526, 1521, 1521.8, 1524.6, 1527.2, 1529, 1530.1, 1531, 1531.6, 1531.8, 1532, 1532.6, 1533.8]
    )
    cols, rows = 432, 356
    u = np.linspace(0, 1, rows + 2)[1:-1]
    q = 5 + 65 * (0.2 * u + 0.4 * (1 - np.cos(np.pi * u)))
    a, z = np.meshgrid(2 * np.pi * np.arange(cols) / cols, q)
    sn, cs = np.sin(a.ravel()), np.cos(a.ravel())
    z = z.ravel()

    def curve(arr):
        return PchipInterpolator(stations, arr)(z)

    w = np.sqrt(curve(width**2))
    h = np.sqrt(curve(((roof - floor) / 2) ** 2))
    mid = curve((roof + floor) / 2)
    dorsal = fade(cs, -0.05, 0.48)
    ventral = fade(-cs, 0.05, 0.65)
    ends = fade(z, 5, 10) * fade(z, 70, 67)
    # Keep a gently convex dorsum and taper the lateral borders on both
    # sides. The ventral midline fold is added separately below.
    x = w * sn * (1 + 0.09 * cs**2 - 0.115 * ventral * fade(z, 66, 46))
    # The lateral rim rolls toward the floor, leaving a shallow blade.
    y = mid + h * cs * (1 + (0.01 + dorsal * 0.1) * sn**2) - 0.82 * sn**2 * ends
    x += ends * (0.28 * np.sin(z * 0.14) + 0.12 * sn**2 * np.sin(0.49 * z + sn))
    ax = np.abs(x)
    y += ends * (0.17 * np.sin(x * 0.35 + z * 0.14) + 0.09 * np.sin(0.26 * z - 0.4 * x))
    # A shallow V separates the lymphoid relief at the root from the
    # papillary surface. The point of the V faces the pharynx.
    border = 19.3 + 0.64 * np.hypot(x, 0.7) + 0.25 * np.sin(0.76 * x)
    oral = fade(z - border, 0.2, 2.2)
    root = dorsal * (1 - oral) * ends
    sulcus = bell((z - border) / 0.64) * dorsal * ends
    pit = bell(x / 0.68) * bell((z - 19.7) / 0.81) * dorsal
    y -= 0.46 * sulcus + 0.53 * pit
    # Low, irregular nodules and crypts blend into the root, with a
    # shallower midline leading into the body.
    centres = rng.uniform([-20, 5], [20, 33], (235, 2))
    d, i = cKDTree(centres).query(np.c_[x, z], k=5)
    r = d / rng.uniform(0.86, 1.53, len(centres))[i]
    nodules = np.tanh((bell(r) - 0.33 * bell(r / 0.24)).sum(axis=1))
    y += root * (0.86 * nodules + 0.18 * np.sin(0.98 * x + 0.3 * z) * np.cos(z * 1.3) - 0.52 * bell(x / 2.3))
    seam = x - 0.21 * np.sin(z * 0.32) - 0.12 * np.sin(z * 0.82)
    median = dorsal * fade(z, 20, 27) * fade(z, 69, 59)
    groove = median * (0.65 * bell(seam / 1.52) + 0.35 * bell(seam / 0.43))
    y -= 0.89 * groove
    # Faint, oblique creases fade out before reaching the midline.
    for side in (-1, 1):
        for j in range(6):
            t = j * 4.2 + 33 + 1.3 * side
            k = z - t - (0.24 + 0.09 * np.cos(t)) * (ax - 10) - 0.44 * np.sin(x * 0.54 + t)
            y -= 0.12 * bell(k / 0.42) * dorsal * fade(x * side, 2, 9) * bell((ax - 11) / 6)
    # Nine circumvallate papillae, each with a low platform, a trench
    # and a raised rim, all part of the same manifold as the dorsum.
    moat = np.zeros_like(z)
    disc = np.zeros_like(z)
    for j, px in enumerate([-13.8, -10.6, -7.1, -3.5, 0.16, 3.8, 7.4, 10.7, 13.95]):
        pz = 22.8 + abs(px) * 0.64 + 0.51 * np.cos(1.7 * j)
        r = np.hypot(x - px, (z - pz) * 1.08) / (0.89 + 0.115 * np.sin(j * 4.7))
        ring = bell((r - 1.03) / 0.235) * dorsal
        cap = fade(r, 0.91, 0.41) * dorsal
        y += 0.34 * cap - 0.28 * ring + 0.1 * bell((r - 1.4) / 0.3) * dorsal
        moat += ring
        disc += cap
    # Short foliate folds run down the posterolateral margins.
    edge = fade(np.abs(sn), 0.81, 0.98) * fade(cs, -0.38, 0.18) * ends
    folds = edge * fade(z, 23, 26) * fade(z, 38, 34)
    ribs = (0.5 + 0.5 * np.cos(3.34 * z + cs * 2.12 + sn)) ** 3
    x *= 1 - 0.02 * folds * ribs
    # Scattered low fungiform papillae favour the apex and margins.
    spots = rng.uniform([-18, 26], [18, 70], (580, 2))
    spots = spots[(np.abs(spots[:, 0]) > 10) | (spots[:, 1] > 54) | (rng.random(len(spots)) < 0.25)]
    d, i = cKDTree(spots).query(np.c_[x, z])
    dots = (
        bell(d / rng.uniform(0.2, 0.36, len(spots))[i])
        * oral
        * dorsal
        * ends
        * (1 - np.minimum(1, moat + disc))
    )
    y += 0.10 * dots
    # Midline frenulum, paired veins visible through the ventral mucosa,
    # and fine lateral tributaries. Use subsurface colour, not loose tubes.
    under = ventral * ends
    fold = under * fade(z, 35, 49) * fade(z, 62, 51)
    frenulum = fold * (0.37 * bell(x / 2.65) + 0.63 * bell(x / (0.84 + 0.75 * fade(z, 54, 39))))
    y -= 1.65 * frenulum
    line = 4.2 + 0.185 * (58 - z) + 0.38 * np.sin(0.41 * z + sn) + 0.17 * np.cos(0.77 * z + sn)
    veins = bell((ax - line) / (0.36 + 0.46 * fade(z, 65, 38)))
    for pos, slope in [(44, 0.69), (50, -0.2), (54, 0.82), (59, 0.44)]:
        t = (z - pos - 0.56 * np.sign(x)) / 6
        veins += (
            0.53
            * bell((ax - line - slope * t * 5 - 0.23 * np.sin(7 * t)) / 0.36)
            * fade(t, 0, 0.12)
            * fade(t, 1, 0.37)
        )
    veins *= under * fade(z, 25, 41) * fade(z, 67, 58)
    fringe = (
        under * bell((ax - line - 2.4 - 0.18 * np.sin(z * 2.1)) / 0.48) * fade(z, 37, 46) * fade(z, 63, 55)
    )
    y -= 0.38 * veins + fringe * (0.36 + 0.18 * np.sin(3.1 * z + x))
    # One continuous pigmentation mask for both levels of detail. The
    # lower range encodes translucent veins, the upper range the dorsal coat.
    coat = oral * dorsal * fade(z, 70, 51) * fade(np.abs(sn), 0.97, 0.51) * ends
    tone = 0.465 + 0.025 * np.sin(x * 0.38 + z * 0.11) * np.cos(z * 0.45) + 0.064 * under
    tone += (
        coat * (0.39 + 0.03 * np.sin(x * 0.42 - z * 0.54)) - 0.21 * groove - 0.1 * dots - 0.25 * coat * dots
    )
    tone += 0.05 * root * nodules - 0.075 * root - 0.038 * sulcus - 0.052 * pit - 0.20 * disc - 0.105 * moat
    tone += 0.046 * frenulum - 0.43 * veins - 0.092 * folds * ribs
    # Wrap the seam, then close both ends with single shared poles.
    v = np.vstack([np.c_[x, y, z], [0, roof[0], stations[0]], [0, roof[-1], stations[-1]]])
    j = np.arange((rows - 1) * cols)
    n = j + 1 - cols * (j % cols == cols - 1)
    u = np.arange(cols)
    t = (u + 1) % cols
    last = (rows - 1) * cols
    pole = np.full(cols, rows * cols)
    f = np.vstack(
        [
            np.c_[j, j + cols, n],
            np.c_[n, j + cols, n + cols],
            np.c_[pole, u, t],
            np.c_[pole + 1, last + t, last + u],
        ]
    )
    return v, f, np.r_[np.clip(tone, 0.06, 1), 0.46, 0.47]


def posterior_hyoglossus(side):
    """Reconstruct the missing sheet from the greater horn to the lateral root."""
    import trimesh

    # The body-only source leaves the greater horn bare. Sweep the posterior
    # fascicles up and slightly medially, following the upper border of the
    # registered horn. See Sanders & Mu (2013), figs. 2B and 6B.
    mesh = trimesh.creation.box()
    for _ in range(5):
        mesh = mesh.subdivide()
    trimesh.smoothing.filter_laplacian(mesh, iterations=6, volume_constraint=False)
    depth, t, u = (np.asarray(mesh.vertices) + 0.5).T
    z0 = -7 + u * 21
    x0, y0 = PchipInterpolator(
        [-7, -4, 0, 3, 7, 11, 14],
        [[17, 1505.7], [16.5, 1504.2], [16.2, 1503], [16.1, 1502.2],
         [15.5, 1501.9], [14.2, 1501.7], [12.6, 1501.1]],
    )(z0).T
    arch = np.sin(t * np.pi)
    x = (1 - t) * x0 + t * (9.5 + 2.5 * u)
    x += (depth - 0.5) * (0.96 + 1.3 * arch) + 1.34 * np.sin(np.pi * u) * arch
    x += arch * (0.09 * np.sin(u * 53) + 0.06 * np.sin(u * 97 + t))
    y = (1 - t) * y0 + t * (1530 + 3.6 * u)
    z = (1 - t) * z0 + t * (13 + 14 * u) - 2.4 * arch
    mesh.vertices = np.c_[side * x, y, z]
    if side < 0:
        mesh.invert()
    return mesh, 2.1 * u + 0.01 * np.sin(27 * u + t), fade(t, 0.3, 0)


def tongue_muscles(emit, skull):
    """Fit the paired tongue and floor-of-mouth muscles to the actual skull."""
    from io import BytesIO
    from zipfile import ZipFile

    import igl
    import trimesh

    # The two lowest separate solids in skull.base are the hyoid and mandible.
    bones = trimesh.Trimesh(*skull, process=False).split(only_watertight=False, repair=False)
    hyoid, jaw = sorted((b for b in bones if b.bounds[0, 1] < 1501), key=lambda b: len(b.faces))
    # Retain anterior teeth and the far side of the dental arch for orientation.
    # The near cut exposes the mental spines and both muscle origins.
    chin = jaw
    for edge in (-7.2, 23.7):
        chin = chin.slice_plane([edge, 0, 0], [-np.sign(edge), 0, 0], cap=True, engine="earcut")
    for bone in (hyoid, chin):
        assert bone.is_volume
        emit(bone.vertices, bone.faces, "bone")
    for tooth in bones:
        lo, hi = tooth.bounds
        if lo[0] > -7.2 and hi[0] < 23.7 and lo[2] > 50 and hi[1] < 1534:
            emit(tooth.vertices, tooth.faces, "white")

    def attach(mesh, kind, fibers, tendon):
        # Seat broad attachment surfaces without burying the lower muscles
        # several millimetres in the hyoid, as in the unadjusted source.
        v = np.asarray(mesh.vertices)
        lower = (v[:, 1] < 1509) & (v[:, 2] < 26)
        d, _, _, n = igl.signed_distance(
            v[lower], np.asarray(hyoid.vertices), np.asarray(hyoid.faces, dtype="i"),
            igl.SIGNED_DISTANCE_TYPE_PSEUDONORMAL,
        )
        # Retain a small fraction of the separation between adjacent
        # vertices so that packing cannot collapse a row to a single edge.
        v[lower] += 0.94 * np.maximum(0, -d - 0.07)[:, None] * n
        assert mesh.is_volume
        stripe = 0.5 + 0.5 * np.sin(116 * fibers + 0.64 * np.sin(39 * fibers + 0.26 * v[:, 0]))
        emit(v, mesh.faces, kind, 0.42 * stripe + 0.56 * tendon)

    for side in (-1, 1):
        sheet, fibers, tendon = posterior_hyoglossus(side)
        attach(sheet, "pink", fibers, tendon)

    with ZipFile("work/source.zip") as archive:
        for number in (2738, 2750, 2739, 2751, 1559, 1580):
            gg = number in (2738, 2750)
            gh = number in (1559, 1580)
            side = 1 if number in (2738, 2739, 1559) else -1
            data = archive.read(f"isa_BP3D_4.0_obj_99/FJ{number}.obj")
            mesh = trimesh.load_mesh(BytesIO(data), file_type="obj")
            mesh.merge_vertices()
            # BodyParts3D 4.0 origin from the standing skin, as in atlas.py.
            mesh.vertices = mesh.vertices[:, [0, 2, 1]] * [1, 1, -1] + [0.647, 78.1112, -100.7677]
            mesh = mesh.subdivide()
            trimesh.smoothing.filter_laplacian(mesh, iterations=3, lamb=0.4, volume_constraint=False)
            v = np.asarray(mesh.vertices)
            x, y, z = v.T
            # Follow the repositioned hyoid only at its attachments. Keep
            # the mandibular origins and insertions in the tongue fixed.
            weight = fade(z, 59, 28) * fade(y, 1525, 1511)
            v += weight[:, None] * (hyoid_pose(v) - v)
            if gg:
                # Keep a thin lingual septum. Seat the short anterior tendon
                # against the inner chin while leaving the free blade mobile.
                x[:] = side * (0.08 + np.logaddexp(0, side * x * 6) / 6)
                z += 0.82 * fade(z, 55, 60) * fade(y, 1525, 1518)
                anterior = fade(z, 43, 64) * fade(y, 1519, 1531)
                z -= 6.5 * anterior
                y += 2.1 * anterior
                fibers = np.arctan2(y - 1516, 61 - z)
                tendon = fade(z, 51, 60) * fade(y, 1528, 1519)
            elif gh:
                # Geniohyoid lies below genioglossus, from the inferior
                # mental spine to the anterior surface of the hyoid body.
                z += 1.04 * fade(z, 52, 59) + 3.5 * fade(z, 36, 16)
                fibers = (y - 1499 - 0.36 * (z - 21) + 0.22 * x) / 22
                tendon = fade(z, 51, 60) + 0.6 * fade(z, 31, 21)
            else:
                # The lateral sheet ascends outside the central fan and
                # interdigitates with the tongue along its posterolateral rim.
                insertion = fade(y, 1510, 1527)
                x += side * 2.1 * insertion
                y += (5.6 + 1.8 * fade(z, 26, 44)) * insertion
                z -= 2.8 * insertion
                fibers = (z - 0.48 * (y - 1510)) / 26
                tendon = fade(y, 1516, 1506)
            attach(mesh, "muscle" if gg else "tendon" if gh else "pink", fibers, tendon)
