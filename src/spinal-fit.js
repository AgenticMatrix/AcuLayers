import * as T from 'three'

// Bilateral corridors measured through the atlas vertebral column, in mm.
// Each row gives the root level, canal depth, then optional bends at the
// pedicle and the outer end. The isolated specimen has a different pitch.
const exits = [
  [1539, -38, 1539, -39, 1539, -39],
  [1525, -34, 1524, -34, 1524, -34],
  [1506, -35, 1504, -38, 1503, -39],
  [1485, -31, 1481, -27, 1481, -23],
  [1467, -33, 1466, -29, 1465, -27],
  [1450, -37, 1450, -34, 1451, -31],
  [1434, -44, 1436, -45, 1434, -45],
  [1415, -46, 1415, -45, 1416, -45],
  [1397, -55],
  [1376, -65],
  [1349, -69],
  [1324, -73],
  [1292, -72],
  [1263, -68],
  [1237, -64],
  [1207, -55],
  [1178, -47],
  [1145, -39],
  [1119, -33],
  [1086, -27],
  [1062, -29],
  [1032, -39],
  [1006, -51, 1006, -49, 1006, -47],
]
// Lower roots descend together. The sacrum in this atlas does not have a
// continuous canal, so the cauda equina study ends above its upper surface.
const descent = [
  [1178, -47],
  [1160, -42],
  [1145, -39],
  [1119, -33],
  [1086, -27],
  [1062, -29],
  [1048, -33],
  [1032, -39],
  [1018, -46],
  [1006, -51],
]

export function fitRoots(mesh) {
  const g = mesh.geometry
  const { position, kind, relief, ambient } = g.attributes
  const detail = g.index.count > 100000
  const indices = [],
    vertices = [],
    light = [],
    slots = [],
    texture = []
  const used = new Map()
  const inverse = mesh.matrix.clone().invert()
  function vertex(p, slot, ao, r) {
    vertices.push(p.x, p.y, p.z)
    slots.push(slot)
    light.push(ao)
    texture.push(r)
    return slots.length - 1
  }
  // Keep the cord and its arterial stripe intact. Replace the stock fan,
  // including its distal ganglia, only in the assembled subject.
  for (let i = 0; i < g.index.count; i += 3) {
    if (kind.getX(g.index.getX(i)) === 9) continue
    for (let j = i; j < i + 3; j++) {
      const k = g.index.getX(j)
      if (!used.has(k))
        used.set(
          k,
          vertex(
            new T.Vector3().fromBufferAttribute(position, k),
            kind.getX(k),
            ambient.array[k],
            relief.array[k],
          ),
        )
      indices.push(used.get(k))
    }
  }
  function strand(path, radius, ganglion) {
    const curve = new T.CatmullRomCurve3(path)
    const length = curve.getLength()
    const n = Math.max(detail ? 18 : 10, Math.ceil(length / (detail ? 2 : 4)))
    const sides = detail ? 10 : 6
    const { normals, binormals } = curve.computeFrenetFrames(n, false)
    const base = slots.length
    for (let i = 0; i <= n; i++) {
      const u = i / n,
        center = curve.getPointAt(u)
      const r = radius * (ganglion ? 1 + 0.55 * Math.exp(-((((1 - u) * length - 3) / 2) ** 2)) : 1)
      for (let j = 0; j < sides; j++) {
        const angle = (2 * Math.PI * j) / sides
        const p = center
          .clone()
          .addScaledVector(normals[i], r * Math.cos(angle))
          .addScaledVector(binormals[i], r * Math.sin(angle))
        const a = vertex(p.applyMatrix4(inverse), 9, 220, 90),
          b = base + i * sides + ((j + 1) % sides)
        if (i) indices.push(a - sides, b - sides, a, b - sides, b, a)
      }
    }
    const end = base + n * sides
    for (let j = 1; j < sides - 1; j++) indices.push(base, base + j + 1, base + j, end, end + j, end + j + 1)
  }
  for (const side of [-1, 1]) {
    const p = (x, y, z) => new T.Vector3(side * x, y, z)
    for (const [i, [y, z, my = y, mz = z, ey = my, ez = mz]] of exits.entries()) {
      const cervical = i < 8
      const reach = cervical ? 16 : 21
      const path = []
      if (y < 1178) {
        const lane = 1 + (22 - i) * 0.37
        for (const [h, d] of descent) if (h > y) path.push(p(lane, h, d + ((i % 3) - 1) * 1.35))
      } else path.push(p(2, y + (i === 0 ? 0 : 3), z))
      path.push(p(6, y, z), p(11, my, mz), p(reach, ey, ez))
      strand(path, 0.63, true)
    }
    for (let i = 0; i < 8; i++)
      strand(
        descent.map(([y, z]) => p(0.55 + (i % 2) * 1.2, y, z - 2.9 + Math.floor(i / 2) * 1.7)),
        0.38,
        false,
      )
  }
  g.setIndex(indices)
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
  g.setAttribute('ambient', new T.Uint8BufferAttribute(light, 1, true))
  g.setAttribute('kind', new T.Uint8BufferAttribute(slots, 1))
  g.setAttribute('relief', new T.Uint8BufferAttribute(texture, 1, true))
  g.computeBoundingBox()
  g.computeBoundingSphere()
}
