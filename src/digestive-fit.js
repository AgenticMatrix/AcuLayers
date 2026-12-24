import * as T from 'three'
import { register } from './thorax-fit'

// Atlas millimetres, after costal and mesenteric registration. The outlet
// and inlet must agree even when only one of the two studies is upgraded.
const cardia = {
  center: new T.Vector3(18, 1209, 18),
  axis: new T.Vector3(-0.42, 0.9, 0.16).normalize(),
  radius: 9.2,
}
const pylorus = {
  center: new T.Vector3(-21, 1141.5, 55.8),
  axis: new T.Vector3(0.775, -0.08, 0.63).normalize(),
  radius: 8.8,
}
const ileum = {
  center: new T.Vector3(-69.8, 955, 31.7),
  axis: new T.Vector3(0.27, 0.958, -0.1).normalize(),
  radius: 8.9,
}
const ileocecal = {
  center: new T.Vector3(-62, 984, 19),
  axis: new T.Vector3(0.88, -0.39, 0.28).normalize(),
  radius: 7.9,
}
const sides = 32
const step = (2 * Math.PI) / sides
const capSize = 3 * (sides - 2)
const smooth = T.MathUtils.smoothstep

// Only take the connected end disc. The adjacent loop and the blind pouch
// can come within a millimetre of it, as can the superficial vessels.
function cutPatch(mesh, center, seed, reach, normal, depth) {
  const g = mesh.geometry
  const { position, kind } = g.attributes
  const wall = mesh.name === 'food' ? 7 : mesh.name === 'bowel' ? 6 : 19
  const p = new T.Vector3()
  const at = (i) => p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrix)
  const origin = seed && new T.Vector3(...seed)
  const candidate = new Map()
  let start,
    near = Infinity
  for (let i = 0; i < position.count; i++) {
    if (kind.getX(i) !== wall || at(i).distanceToSquared(center) > reach * reach) continue
    if (normal && p.dot(normal) - center.dot(normal) >= depth) continue
    candidate.set(i, origin ? [] : null)
    if (!origin) continue
    const d = p.distanceToSquared(origin)
    if (d < near) {
      near = d
      start = i
    }
  }
  const f = g.index.array
  const triangles = []
  for (let i = 0; i < f.length; i += 3) {
    const a = f[i],
      b = f[i + 1],
      c = f[i + 2]
    if (!candidate.has(a) && !candidate.has(b) && !candidate.has(c)) continue
    triangles.push(i)
    candidate.get(a)?.push(b, c)
    candidate.get(b)?.push(c, a)
    candidate.get(c)?.push(a, b)
  }
  if (!candidate.size) throw new Error('Missing digestive patch on ' + mesh.name)
  // The isolated oesophagus includes an extra recessed end disc, separate
  // from its wall. At this end only, take all components below the cut.
  const removed = new Set(origin ? [start] : candidate.keys())
  if (origin) {
    for (const i of removed) for (const j of candidate.get(i)) if (candidate.has(j)) removed.add(j)
  }
  const rim = new Map()
  let n = 0,
    last = 0
  for (const i of triangles) {
    const a = f[i],
      b = f[i + 1],
      c = f[i + 2]
    if (!removed.has(a) && !removed.has(b) && !removed.has(c)) continue
    if (!removed.has(a) && !removed.has(b)) rim.set(a, b)
    if (!removed.has(b) && !removed.has(c)) rim.set(b, c)
    if (!removed.has(c) && !removed.has(a)) rim.set(c, a)
    f.copyWithin(n, last, i)
    n += i - last
    last = i + 3
  }
  f.copyWithin(n, last)
  n += f.length - last

  g.setIndex(new T.BufferAttribute(f.subarray(0, n), 1))
  return { removed, rim, at }
}

// Each plane faces the tissue we retain. The terminal ileum approaches
// obliquely so its cut plane differs from the opening on the caecum.
function connect(
  mesh,
  joint,
  neighbor,
  { sign, depth, reach, seed, normal = joint.axis, rimCenter = joint.center, shared },
) {
  const { center, axis, radius } = joint
  const { removed, rim, at } = cutPatch(mesh, center, seed, reach, normal.clone().multiplyScalar(sign), depth)
  if (removed.size < sides || !rim.size) throw new Error('Missing digestive rim on ' + mesh.name)
  const g = mesh.geometry
  const { position, contraction, ambient, relief } = g.attributes
  const local = mesh.matrix.clone().invert()
  const p = new T.Vector3()
  // Reuse vertices of the discarded disc. Matched openings have opposite
  // winding. Two sections of the same mesh can share the actual indices.
  const ring = shared
    ? shared.map((_, j) => shared[(sides - j) % sides])
    : Array.from(removed).slice(0, sides)
  const u = new T.Vector3().crossVectors(axis, new T.Vector3(0, 0, 1)).normalize()
  const v = new T.Vector3().crossVectors(axis, u).multiplyScalar(-sign)
  for (const [j, i] of ring.entries()) {
    p.copy(center)
      .addScaledVector(u, radius * Math.cos(j * step))
      .addScaledVector(v, radius * Math.sin(j * step))
      .applyMatrix4(local)
    position.setXYZ(i, p.x, p.y, p.z)
    contraction.setXYZW(i, 0, 0, 0, 0)
    ambient.setX(i, 0.9)
    relief.setX(i, 0)
  }
  // Stitch each directed boundary edge to the closest angular sector.
  const sectors = new Map()
  for (const [a, b] of rim) {
    const middle = at(a).clone().add(at(b)).multiplyScalar(0.5).sub(rimCenter)
    // The coarse oesophagus has long, oblique triangles. Measure around
    // the centreline at the edge's own height before turning into the cardia.
    const angle =
      mesh.name === 'food'
        ? Math.atan2(middle.z + 0.52 * middle.y, middle.x - 0.13 * middle.y)
        : Math.atan2(middle.dot(v), middle.dot(u))
    const j = Math.round(angle / step)
    sectors.set(a, (j + sides) % sides)
  }
  const n = g.index.count
  const f = new Uint32Array(n + 3 * (rim.size + sides))
  f.set(g.index.array)
  let cursor = n
  for (const [a, b] of rim) {
    let j = sectors.get(a)
    f[cursor++] = a
    f[cursor++] = b
    f[cursor++] = ring[j]
    for (let count = 0; j !== sectors.get(b); count++) {
      if (count >= sides / 2) throw new Error('Invalid digestive rim on ' + mesh.name)
      const next = (j + 1) % sides
      f[cursor++] = b
      f[cursor++] = ring[next]
      f[cursor++] = ring[j]
      j = next
    }
  }
  if (cursor !== f.length) throw new Error('Incomplete digestive seam on ' + mesh.name)
  g.setIndex(new T.BufferAttribute(f, 1))
  return { neighbor, ring }
}

// FJ2599 (ileocecal junction) belongs to both BodyParts3D groups.
// Keep it on the small bowel. The duplicate and its decorative capillaries
// are separate from the caecal wall and the body's animated vascular tree.
function removeDuplicate(mesh) {
  const g = mesh.geometry
  const { rim } = cutPatch(mesh, ileum.center, [-54, 977, 23], 70)
  if (rim.size) throw new Error('Unexpected boundary on duplicate ileum')
  const { position, kind } = g.attributes
  const p = new T.Vector3()
  const remove = new Uint8Array(position.count)
  for (let i = 0; i < position.count; i++) {
    if (![0, 28].includes(kind.getX(i))) continue
    p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrix)
    if (p.distanceToSquared(ileum.center) < 54 ** 2) remove[i] = 1
  }
  const index = g.index.array
  let n = 0
  for (let i = 0; i < index.length; i += 3) {
    if (remove[index[i]]) continue
    index[n++] = index[i]
    index[n++] = index[i + 1]
    index[n++] = index[i + 2]
  }
  g.setIndex(new T.BufferAttribute(index.subarray(0, n), 1))
}

// Recess the superficial gastric twigs that ran across the old end disc.
function tuckTwigs(mesh) {
  const g = mesh.geometry
  const { position, kind } = g.attributes
  const p = new T.Vector3()
  const local = mesh.matrix.clone().invert()
  for (let i = 0; i < position.count; i++) {
    if (kind.getX(i) === 19) continue
    p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrix).sub(pylorus.center)
    const d = p.dot(pylorus.axis)
    if (d > 9 || p.lengthSq() > 24 ** 2) continue
    const weight = (1 - smooth(d, 0, 9)) * (1 - smooth(p.length(), 17, 24))
    p.multiplyScalar(1 - 0.56 * weight)
      .addScaledVector(pylorus.axis, weight * (3 - 0.3 * d))
      .add(pylorus.center)
      .applyMatrix4(local)
    position.setXYZ(i, p.x, p.y, p.z)
  }
}

// Turn the distal tube gradually into the cardia. Leave the new common
// ring in place, and taper the superficial muscle fibres into the wall.
function fitEsophagus(mesh) {
  const { position, kind, contraction } = mesh.geometry.attributes
  const local = mesh.matrix.clone().invert()
  const tip = new T.Vector3(20, 1215, 18)
  const p = new T.Vector3()
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrix)
    if (p.y >= 1242) continue
    if (p.y >= 1220) {
      const turn = 1 - smooth(p.y, 1210, 1242)
      p.x -= 5.8 * turn
      p.z -= 6.2 * turn
    }
    if (kind.getX(i) !== 7) {
      const weight = 1 - smooth(p.y, 1216, 1230)
      p.lerp(tip, weight * 0.85)
      contraction.setXYZ(i, contraction.getX(i) * (1 - weight), 0, contraction.getZ(i) * (1 - weight))
    }
    p.applyMatrix4(local)
    position.setXYZ(i, p.x, p.y, p.z)
  }
}

function openings(mesh) {
  switch (mesh.name) {
    case 'food':
      return [
        connect(mesh, cardia, 'stomach', {
          sign: 1,
          depth: 11,
          reach: 45,
          normal: new T.Vector3(0, 1, 0),
          rimCenter: new T.Vector3(26.5, 1220, 23.3),
        }),
      ]
    case 'stomach':
      tuckTwigs(mesh)
      return [
        connect(mesh, pylorus, 'bowel', { sign: 1, depth: 4, reach: 22, seed: [-18, 1142, 52] }),
        connect(mesh, cardia, 'food', { sign: -1, depth: 20, reach: 19, seed: [14, 1204, 18] }),
      ]
    case 'bowel': {
      // Join FJ2598 to the retained copy of FJ2599 first.
      const { ring } = connect(mesh, ileum, null, { sign: -1, depth: 6, reach: 17, seed: [-70, 960, 32] })
      connect(mesh, ileum, null, { sign: 1, depth: 6, reach: 16, seed: [-75, 951, 31], shared: ring })
      return [
        connect(mesh, pylorus, 'stomach', { sign: -1, depth: 6, reach: 20, seed: [-19, 1146, 57] }),
        connect(mesh, ileocecal, 'colon', {
          sign: 1,
          depth: 5,
          reach: 28,
          seed: [-71, 990, 12],
          normal: new T.Vector3(0.68, -0.6, 0.42).normalize(),
          rimCenter: new T.Vector3(-59, 978, 24),
        }),
      ]
    }
    case 'colon':
      removeDuplicate(mesh)
      return [connect(mesh, ileocecal, 'bowel', { sign: -1, depth: 20, reach: 13, seed: [-64, 984, 19] })]
  }
}

export function fitDigestiveJunctions(mesh) {
  const seams = openings(mesh)
  if (!seams) return
  const g = mesh.geometry
  if (mesh.name === 'food') fitEsophagus(mesh)
  else if (mesh.name !== 'colon') {
    // Give the pylorus and duodenal bulb a common bed in front of
    // the pancreatic head. Carry surface vessels and wave offsets with them.
    register(mesh, (p) => {
      const { x, y, z } = p
      if (mesh.name === 'bowel' && y < 1000)
        p.x +=
          3.6 *
          (1 - smooth(Math.hypot(x + 67, y - 973, z - 24), 4, 14)) *
          smooth(p.distanceTo(ileocecal.center), 8, 11)
      if (y <= 1098 || y >= 1185 || x <= -72 || x >= 26) return
      const bulb =
        smooth(x, -60, -26) * (1 - smooth(x, -9, 26)) * smooth(y, 1098, 1132) * (1 - smooth(y, 1155, 1185))
      p.z += bulb * (41 - 0.35 * z)
      if (x < -27) {
        const bend = smooth(-x, 27, 47) * smooth(x, -72, -55) * smooth(y, 1100, 1135)
        p.x += bend * (4 - 0.16 * (z - 39))
        p.y -= bend * 8
      }
    })
  }
  g.deleteAttribute('normal')
  g.computeVertexNormals()
  // Put optional closing faces before and after the wall so hiding either
  // neighbour never leaves a hole. The assembled passage itself stays open.
  const caps = seams.map(({ ring }) => {
    const cap = []
    for (let i = 1; i < ring.length - 1; i++) cap.push(ring[0], ring[i], ring[i + 1])
    return cap
  })
  const index = g.index.array
  const all = new Uint32Array(index.length + caps.length * capSize)
  all.set(caps[0])
  all.set(index, capSize)
  if (caps[1]) all.set(caps[1], capSize + index.length)
  g.setIndex(new T.BufferAttribute(all, 1))
  g.userData.seams = seams
  showDigestiveEnds(g)
}

export function showDigestiveEnds(g, hidden) {
  const [first, last] = g.userData.seams
  const start = hidden?.has(first.neighbor) ? 0 : capSize
  const end = last && !hidden?.has(last.neighbor) ? capSize : 0
  g.setDrawRange(start, g.index.count - start - end)
}
