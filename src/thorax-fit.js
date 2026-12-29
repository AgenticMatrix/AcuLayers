import * as T from 'three'

// Match the upper abdominal organs to the sloping costal margins.
// The left hepatic lobe passes anterior to the upper stomach.
function fitUpperAbdomen(p, key) {
  const { x, y, z } = p
  const smooth = T.MathUtils.smoothstep
  if (key === 'liver') {
    const flank = smooth(-x, 32, 103)
    const left = smooth(x, -19, 41)
    p.x += 7 * flank - 0.4 * Math.max(x + 23, 0)
    p.z -=
      flank * 25 * smooth(z, -14, 60) + 13 * smooth(-x, 16, 42) * (1 - smooth(-x, 59, 83)) * smooth(z, 16, 78)
    p.z += left * (48 - 0.54 * z)
    p.z += smooth(x, -38, -14) * (1 - smooth(x, 6, 40)) * 19 * (1 - smooth(z, -10, 28))
    p.y += left * (9 - 17 * smooth(y, 1195, 1239))
  } else if (key === 'stomach') {
    p.x -= 8 * smooth(x, 60, 100)
    p.z -= smooth(z, -8, 68) * (24 * smooth(x, 4, 35) + 6 * smooth(x, 58, 92))
    p.y -= 10 * smooth(y, 1170, 1235)
  }
}
// Fit both assembled resolutions against the inner face of the cartilage.
// Work in atlas millimetres, so the same smooth offsets apply to attached
// structures and to the organ surface regardless of the specimen's pose.
export function fitCostalMargin(mesh) {
  if (!['lung', 'liver', 'stomach', 'diaphragm'].includes(mesh.name)) return
  const smooth = T.MathUtils.smoothstep
  const bell = (d, width) => 1 - smooth(Math.abs(d), 0, width)
  register(mesh, (point) => {
    const { x, y, z } = point
    const side = Math.abs(x)
    if (mesh.name === 'lung') {
      const upper = smooth(y, 1340, 1380) * (1 - smooth(y, 1401, 1430))
      const firstRib = smooth(side, 8, 35) * (1 - smooth(side, 58, 90))
      point.z -= 13 * smooth(z, -10, 22) * upper * firstRib
      // The upper mediastinum is asymmetric. Fit the medial surface
      // around the caval trunk on the right and the arch over the left
      // main bronchus. Keep the anterior margin over the pulmonary outlet.
      point.x -= 10 * bell(x + 27, 25) * bell(y - 1371, 40) * bell(point.z - 21, 39)
      point.y -= 13 * bell(x - 23, 27) * bell(y - 1355, 34) * bell(point.z, 32)
      // Leave the posterior mediastinum clear of the spine and rib heads.
      const back = smooth(-z, 12, 43) * smooth(y, 1190, 1250) * (1 - smooth(y, 1345, 1380))
      point.x += (x < 0 ? -22 : 6) * back * (1 - smooth(side, 10, 59))
      point.z += 10 * back * (1 - smooth(side, 23, 58)) * smooth(-z, 45, 75)
      point.x += (4 * bell(x - 39, 18) - 3 * bell(x - 18, 14)) * bell(y - 1354, 29) * bell(point.z + 6, 29)
      point.z += 8.5 * bell(x - 46, 26) * bell(y - 1368, 32) * smooth(point.z, 15, 38)
    } else {
      const arch = smooth(y, 1070, 1122) * (1 - smooth(y, 1204, 1250))
      const flank = smooth(y, 1065, 1100) * (1 - smooth(y, 1198, 1240))
      const depth = mesh.name === 'stomach' ? 9 : 14
      point.z -= depth * smooth(z, 24, 72) * smooth(side, 24, 52) * arch
      point.x -= Math.sign(x) * 10 * smooth(side, 78, 111) * smooth(z, -32, 8) * flank
    }
    fitUpperAbdomen(point, mesh.name)
  })
}

// Register the posterior surfaces of the imported studies to the same
// retroperitoneal plane as the vascular tree. Atlas +Z is anterior.
// Apply each displacement to the complete tissue, including the back wall.
export function fitVascularRelations(mesh) {
  const { name } = mesh
  const smooth = T.MathUtils.smoothstep
  const bell = (d, w) => 1 - smooth(Math.abs(d), 0, w)
  const offsets = {
    food(p, x, y) {
      // The lower oesophagus crosses in front of the descending aorta.
      const distal = 1 - smooth(y, 1241, 1298)
      p.x += (16 + 7 * bell(y - 1241, 42)) * distal
      p.z += 25 * (1 - smooth(y, 1237, 1283))
    },
    thymus(p) {
      // Anterior mediastinum, behind the sternum and in front of the arch.
      p.x *= 0.72
      p.y -= 17
      p.z = 43 + (p.z - 32) * 0.54 - 15 * smooth(p.y, 1361, 1390)
    },
    trachea(p, x, y, z) {
      // Left main bronchus under the arch, anterior to the descending aorta.
      const arch = bell(x - 32, 42) * bell(y - 1339, 56)
      p.z += 29 * arch * bell(z + 26, 59)
      p.y -= 23 * arch
      p.x -= 8 * bell(x - 18, 28) * smooth(y, 1321, 1354)
    },
    gall(p, x, y) {
      // The fundus lies lateral to the first duodenal bend. Keep the
      // neck and its duct at the hepatic hilum.
      p.x -= 10 * smooth(-x, 19, 37) * (1 - smooth(y, 1144, 1152))
    },
    pancreas(p, x, y, z) {
      // The neck lies in front of the portal confluence. The tail runs
      // back toward the splenic hilum, and the head sits in the duodenal bend.
      const neck = 1 - smooth(Math.abs(x + 3), 6, 56)
      const body = 1 - smooth(x, 33, 77)
      p.z =
        20 +
        0.65 * (z - 19) +
        body * (9 + 14 * neck) +
        12 * bell(x + 15, 46) +
        7 * bell(x + 21, 23) * bell(y - 1106, 39)
      p.y += 3 * body
    },
    bowel(p, x, y, z) {
      // Preserve the space for the mesenteric root behind the mobile loops.
      const upper = smooth(y, 1025, 1080)
      const central = 1 - smooth(Math.abs(x), 16, 62)
      const back = 1 - smooth(z, 22, 83)
      p.z +=
        back *
        (upper * (7 + 16 * central) +
          8 * bell(x + 38, 24) * bell(y - 908, 46) +
          23 * bell(x + 38, 27) * bell(y - 886, 27))
    },
    colon(p, x, y, z) {
      // Keep the pelvic sigmoid on the medial side of the left iliac axis.
      const loop = smooth(x, -9, 23) * bell(y - 933, 81)
      p.x -= 11 * smooth(x, 4, 39) * bell(y - 917, 46)
      p.y += loop * 22
      p.z += loop * 43 * (1 - smooth(z, -18, 84))
    },
    ureter(p, x, y) {
      // Pass over the iliac bifurcation, then descend on the pelvic wall.
      const crossing = bell(y - 977, 64)
      p.z += 14 * crossing - 4 * smooth(y, 996, 1038)
      const pelvis = smooth(y, 888, 915) * (1 - smooth(y, 950, 986))
      const distal = 1 - smooth(y, 894, 914)
      p.x += Math.sign(x) * (7 * bell(y - 1001, 28) - (x > 0 ? 18 : 16) * pelvis - (x > 0 ? 8 : 0) * distal)
      // Turn anteromedially to enter the posterior bladder wall.
      p.z += 15 * distal
      p.y -= 7 * distal
    },
  }
  const offset = offsets[name]
  if (!offset) return
  register(mesh, (p) => offset(p, p.x, p.y, p.z))
  // Packed normals are signed bytes. Accumulate face normals in floating point.
  mesh.geometry.deleteAttribute('normal')
  mesh.geometry.computeVertexNormals()
}

// Map both ends of the wall displacement. This keeps a ring travelling
// through the same tissue after fitting the stomach into the abdomen.
export function register(mesh, transform) {
  const { geometry: g, matrix } = mesh
  const { position: p, contraction, route } = g.attributes
  const inv = matrix.clone().invert(),
    point = new T.Vector3(),
    end = new T.Vector3(),
    start = new T.Vector3()
  for (let i = 0; i < p.count; i++) {
    point.fromBufferAttribute(p, i)
    if (contraction) {
      end.fromBufferAttribute(contraction, i).add(point).applyMatrix4(matrix)
      transform(end, i)
      end.applyMatrix4(inv)
    }
    point.applyMatrix4(matrix)
    if (route) start.copy(point)
    transform(point, i)
    if (route && mesh.name !== 'lung') point.lerp(start, 1 - T.MathUtils.smoothstep(route.getZ(i), 3, 25))
    point.applyMatrix4(inv)
    if (contraction) {
      end.sub(point)
      contraction.setXYZ(i, end.x, end.y, end.z)
    }
    p.setXYZ(i, point.x, point.y, point.z)
  }
  g.computeBoundingBox()
  g.computeBoundingSphere()
}

// The lung and abdominal specimens come from different scans. Sample their
// opposing surfaces along the atlas Y axis, not just the bounding boxes.
// This grid also gives the detailed meshes and vessels the same registration.
const step = 3,
  n = 99,
  mid = (n - 1) / 2
function surface(m, sign, field) {
  const { geometry: g, matrix } = m
  const pos = g.attributes.position,
    f = g.index.array
  const points = new Float32Array(pos.count * 3)
  const p = new T.Vector3()
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(matrix)
    points[3 * i] = p.x / step + mid
    points[3 * i + 1] = sign * p.y
    points[3 * i + 2] = p.z / step + mid
  }
  for (let i = 0; i < f.length; i += 3) {
    const a = 3 * f[i],
      b = 3 * f[i + 1],
      c = 3 * f[i + 2]
    const x = points[a],
      z = points[a + 2],
      y = points[a + 1]
    const bx = points[b] - x,
      bz = points[b + 2] - z,
      cx = points[c] - x,
      cz = points[c + 2] - z
    const det = bx * cz - bz * cx
    if (Math.abs(det) < 1e-8) continue
    const xmax = x + Math.max(0, bx, cx),
      zmax = z + Math.max(0, bz, cz)
    for (let j = Math.ceil(z + Math.min(0, bz, cz)); j <= zmax; j++) {
      for (let k = Math.ceil(x + Math.min(0, bx, cx)); k <= xmax; k++) {
        const u = ((k - x) * cz - (j - z) * cx) / det,
          v = (bx * (j - z) - bz * (k - x)) / det
        if (u < 0 || v < 0 || u + v > 1) continue
        const index = j * n + k
        field[index] = Math.max(field[index], y + u * (points[b + 1] - y) + v * (points[c + 1] - y))
      }
    }
  }
}

export function thoraxFit(parts) {
  const base = new Float32Array(n * n).fill(-Infinity)
  const roof = new Float32Array(n * n).fill(-Infinity)
  surface(parts.get('lung')[0], -1, base)
  for (const key of ['diaphragm', 'liver', 'stomachShell']) surface(parts.get(key)[0], 1, roof)
  // Spread the correction across neighbouring columns so a lobe's thin
  // leading edge cannot leave an imprint in the diaphragm.
  const gap = base.map((v, i) => Math.max(0, v + roof[i] + 6))
  for (const dir of [1, -1]) {
    for (let i = dir > 0 ? n + 1 : n * n - n - 2; i >= n + 1 && i < n * n - n - 1; i += dir) {
      const j = i - dir * n
      gap[i] = Math.max(
        gap[i],
        Math.max(gap[i - dir], gap[j]) - step * 0.8,
        Math.max(gap[j - 1], gap[j + 1]) - step * 1.13,
      )
    }
  }
  for (let pass = 0; pass < 6; pass++) {
    const prev = gap.slice()
    for (let i = n + 1; i < gap.length - n - 1; i++)
      gap[i] = (4 * prev[i] + prev[i - 1] + prev[i + 1] + prev[i - n] + prev[i + n]) / 8
  }
  return (mesh) => {
    if (!['lung', 'liver', 'diaphragm', 'stomach'].includes(mesh.name)) return
    const lung = mesh.name === 'lung'
    register(mesh, (point) => {
      if (!lung && mesh.geometry.attributes.route) fitUpperAbdomen(point, mesh.name)
      const u = point.x / step + mid,
        v = point.z / step + mid
      if (u < 0 || v < 0 || u >= n - 1 || v >= n - 1) return
      const x = Math.floor(u),
        z = Math.floor(v),
        j = z * n + x
      const a = T.MathUtils.lerp(gap[j], gap[j + 1], u - x)
      const b = T.MathUtils.lerp(gap[j + n], gap[j + n + 1], u - x)
      const travel = T.MathUtils.lerp(a, b, v - z)
      const weight = lung
        ? 0.43 * (1 - T.MathUtils.smoothstep(point.y, 1245, 1340))
        : -0.57 * T.MathUtils.smoothstep(point.y, 1090, 1210)
      point.y += weight * travel
    })
  }
}
