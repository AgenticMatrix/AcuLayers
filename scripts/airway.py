"""One continuous external tracheobronchial surface in atlas millimetres."""
import numpy as np
import trimesh
from scipy.ndimage import gaussian_filter
from skimage.measure import marching_cubes

from neutral_surface import neighbor_average


def _occupancy(mesh, pitch):
    # Sample each column through the oriented triangles. Count entries and
    # exits rather than toggling parity: neighbouring segments overlap at a
    # bifurcation and their overlap must stay inside the solid.
    origin = mesh.bounds[0] - 4.251 * pitch
    p = (mesh.vertices - origin) / pitch
    grid = np.zeros(np.ceil(p.max(0)).astype(int) + 5, dtype=np.int8)
    for faces in np.array_split(mesh.faces, 64):
        a, b, c = p[faces].transpose(1, 0, 2)
        u, v = b - a, c - a
        det = u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]

        # Project a batch of triangles onto XY. Only the integer columns
        # inside each projected bounding box need barycentric tests.
        lo = np.ceil(p[faces, :2].min(1)).astype(int)
        size = np.ceil(p[faces, :2].max(1)).astype(int) - lo
        count = size[:, 0] * size[:, 1]
        count[abs(det) < 1.e-10] = 0
        i = np.repeat(np.arange(len(faces)), count)
        j = np.arange(len(i)) - (count.cumsum() - count)[i]
        x, y = lo[i].T
        x += j // size[i, 1]
        y += j % size[i, 1]
        dx, dy = x - a[i, 0], y - a[i, 1]
        s = (dx * v[i, 1] - dy * v[i, 0]) / det[i]
        t = (u[i, 0] * dy - u[i, 1] * dx) / det[i]
        hit = (s >= 0) & (t >= 0) & (s + t <= 1)
        z = np.ceil(a[i, 2] + s * u[i, 2] + t * v[i, 2]).astype(int)
        np.add.at(grid, (x[hit], y[hit], z[hit]), -np.sign(det[i[hit]]).astype(np.int8))

    np.cumsum(grid, axis=2, dtype=np.int8, out=grid)
    if grid[:, :, -1].any() or grid.min() < 0:
        raise ValueError("Unbalanced airway surface crossings")
    return grid > 0, origin


def check_tree(mesh):
    if not mesh.is_volume or mesh.body_count != 1 or mesh.euler_number != 2:
        raise ValueError("Expected a single closed, branching airway without tunnels")


def airway_parts(ids, source):
    segments = []
    for key in sorted(ids):
        # Weld the OBJ normal seams before any smoothing or decimation.
        # The main bronchi also have a few isolated submillimetre slivers.
        part = source(key)
        part.merge_vertices()
        if part.body_count > 1:
            pieces = part.split(only_watertight=False, repair=False)
            part = max(pieces, key=lambda p: len(p.faces))
        if not part.is_volume:
            raise ValueError(f"Open airway segment {key}")
        segments.append(part)

    pitch = 0.36
    mask, origin = _occupancy(trimesh.util.concatenate(segments), pitch)
    field = gaussian_filter(mask, 0.86, output=np.float32)
    del mask
    # A slightly outward isosurface compensates for smoothing narrow tips.
    v, f, _, _ = marching_cubes(field, 0.43, gradient_direction="ascent", allow_degenerate=False)
    del field
    v = v * pitch + origin
    avg = neighbor_average(len(v), f)
    for _ in range(3):
        v += 0.56 * (avg @ v - v)
    mesh = trimesh.Trimesh(v, f, process=False).simplify_quadric_decimation(face_count=78000, aggression=5)
    avg = neighbor_average(len(mesh.vertices), mesh.faces)
    v = np.asarray(mesh.vertices).copy()
    for _ in range(4):
        v += 0.51 * (avg @ v - v)
        v -= 0.41 * (avg @ v - v)
    mesh.vertices = np.rint(v * 16) / 16
    mesh.merge_vertices()
    check_tree(mesh)

    # Keep the two catalogue keys, splitting only after the last geometry
    # change. Both sides of the cut retain identical 1/16 mm coordinates.
    x, y, z = mesh.triangles_center.T
    trunk = (y > 1378) & (abs(x) < 17) & (z > -30)
    for name, keep in (("trachea", trunk), ("bronchi", ~trunk)):
        yield name, mesh.submesh([keep], append=True, repair=False)


def study_surface(read):
    # Reunite the shared ring before subdividing the close-up. Smoothing
    # the two halves independently would pull the cut edges apart.
    mesh = trimesh.util.concatenate([trimesh.Trimesh(*read(k), process=False) for k in ("trachea", "bronchi")])
    mesh.merge_vertices()
    check_tree(mesh)
    refined = mesh.subdivide()
    v, f = np.asarray(refined.vertices).copy(), refined.faces
    avg = neighbor_average(len(v), f)
    for _ in range(3):
        v += 0.49 * (avg @ v - v)
        v -= 0.26 * (avg @ v - v)
    return v, f
