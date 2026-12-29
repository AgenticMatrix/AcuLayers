// Three-dimensional routing domains in atlas millimetres. The display
// spacing deliberately subsamples the tissue; it is not a capillary diameter.
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { heartOrigin, heartScale } from '../src/circulation.js'
import { loadGeometry } from '../src/atlas.js'
import { femaleGeometry, femalePoint } from '../src/female.js'

const v = (...a) => new T.Vector3(...a)
const ray = new T.Ray()
const direction = v(0.173, 0.281, 1).normalize()
const segment = (tree, a, b) => {
  ray.origin.copy(a)
  ray.direction.subVectors(b, a).normalize()
  return tree.raycastFirst(ray, T.DoubleSide, 0, a.distanceTo(b))
}
function inside(tree, p) {
  ray.origin.copy(p)
  ray.direction.copy(direction)
  return tree.raycast(ray, T.DoubleSide).length % 2 === 1
}

export function boundary(group) {
  const geometry = new T.BufferGeometry()
  const attr = new T.Float32BufferAttribute(new Float32Array(3 * group.length), 3)
  for (const [i, node] of group.entries()) {
    node.index = i
    attr.setXYZ(i, ...node.p.toArray())
  }
  geometry.setAttribute('position', attr)
  geometry.setIndex(group.faces.flatMap((tri) => tri.map((n) => n.index)))
  return new MeshBVH(geometry)
}

// Nonuniform sampling prevents a cubic lattice from showing through the
// cast. Nearby vertices are joined only if their chord stays in tissue.
function lattice(nodes, min, max, step, random, accept) {
  for (let y = min.y; y < max.y; y += step)
    for (let x = min.x; x < max.x; x += step)
      for (let z = min.z; z < max.z; z += step) {
        const offset = () => (0.12 + 0.76 * random()) * step
        const p = v(x + offset(), y + offset(), z + offset())
        const sample = accept(p)
        if (sample) nodes.push({ p, spacing: step, neighbors: new Set(), ...sample })
      }
}

function connect(nodes, step, clear) {
  const buckets = new Map()
  const hash = (x, y, z) => (x * 8192 + y) * 8192 + z
  for (const a of nodes) {
    const x = Math.floor(a.p.x / step),
      y = Math.floor(a.p.y / step),
      z = Math.floor(a.p.z / step)
    for (let i = x - 1; i <= x + 1; i++)
      for (let j = y - 1; j <= y + 1; j++)
        for (let k = z - 1; k <= z + 1; k++) {
          const near = buckets.get(hash(i, j, k))
          if (!near) continue
          for (const b of near) {
            const d = a.p.distanceToSquared(b.p)
            if (d > (1.72 * Math.max(a.spacing, b.spacing)) ** 2 || !clear(a, b, d)) continue
            a.neighbors.add(b)
            b.neighbors.add(a)
          }
        }
    const key = hash(x, y, z)
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(a)
  }
  // Separate fragments that are not connected to this organ's main
  // tissue must never acquire shortcuts across an empty gap.
  const groups = []
  for (const a of nodes) {
    if (a.group) continue
    const group = [a]
    a.group = group
    for (const b of group)
      for (const n of b.neighbors)
        if (!n.group) {
          n.group = group
          group.push(n)
        }
    groups.push(group)
  }
  return groups.sort((a, b) => b.length - a.length)[0] || []
}

export const solid = {
  liver: 6.3,
  brain: 5.8,
  kidney: 3.2,
  heart: 2.55,
  pancreas: 2.9,
  spleen: 3.9,
  tongue: 2.35,
  hindbrain: 3.3,
  thyroid: 1.65,
  pituitary: 0.8,
  adrenal: 1.45,
  thymus: 1.9,
  ovary: 1.4,
  prostate: 1.7,
  spinal: 1.3,
}

export function interior(id, group, random) {
  const tree = boundary(group)
  const { min, max } = tree.getBoundingBox(new T.Box3())
  const step = solid[id]
  const nodes = []
  const nearest = {}
  lattice(nodes, min, max, step, random, (p) => {
    if (!inside(tree, p)) return
    tree.closestPointToPoint(p, nearest)
    const depth = nearest.distance
    if (depth < 0.39 * step) return
    const normal = nearest.point.clone().sub(p).normalize()
    // The external cardiac mesh has no segmented endocardium. Use a
    // limited myocardial band, thinner at the base and RV free wall.
    if (id === 'heart' && (p.y > 3 || depth > (p.y > -12 ? 3.6 : p.x < 0 ? 4.4 : 8.6))) return
    const i = tree.geometry.index.getX(nearest.faceIndex * 3)
    return { normal, depth, breath: group[i].breath }
  })
  const connected = connect(
    nodes,
    step * 1.73,
    (a, b, d) => d < (a.depth + b.depth) ** 2 || !segment(tree, a.p, b.p),
  )
  if (connected.length < 3) throw Error('No continuous tissue for ' + id)
  return connected
}

// Test the skin envelope and the free space around bones in both fitted
// subjects. Cast rays in atlas coordinates; no view or screen masks.
export async function limbBoundary() {
  const { skin, skeleton, skull } = await loadGeometry()
  const tree = (g) => {
    const model = new T.BufferGeometry()
    model.setAttribute('position', g.attributes.position)
    model.setIndex(g.index.clone())
    return new MeshBVH(model)
  }
  const bounds = [false, true].map((female) => ({
    skin: tree(female ? femaleGeometry(skin, { skin: true }) : skin),
    skull: tree(female ? femaleGeometry(skull) : skull),
    bone: tree(female ? femaleGeometry(skeleton, { skeleton: true }) : skeleton),
  }))
  const pose = (p, i) => (i ? femalePoint(p.clone()) : p)
  function clear(a, b) {
    return bounds.every(({ skin, bone, skull }, i) => {
      const u = pose(storedPoint(a), i),
        w = pose(storedPoint(b), i)
      return (
        !segment(skin, u, w) && !segment(bone, u, w) && (Math.max(a.y, b.y) < 1480 || !segment(skull, u, w))
      )
    })
  }
  function sample(p, margin) {
    let depth = Infinity,
      normal,
      dermis
    for (const [i, { skin, bone, skull }] of bounds.entries()) {
      const q = pose(p, i)
      if (!inside(skin, q) || inside(bone, q)) return
      if (p.y >= 1480) {
        if (inside(skull, q)) return
        depth = Math.min(depth, skull.closestPointToPoint(q).distance)
      }
      const surface = skin.closestPointToPoint(q)
      const boneDistance = bone.closestPointToPoint(q).distance
      depth = Math.min(depth, surface.distance, boneDistance)
      if (depth < margin) return
      if (!i) {
        normal = surface.point.sub(q).normalize()
        dermis = surface.distance
      }
    }
    return { normal, depth, dermis }
  }
  return { sample, clear, skin }
}

export function limbGroups(id, bounds, random) {
  const chest = id === 'chestWall'
  const arm = id === 'arm'
  return [-1, 1].map((side) => {
    const nodes = []
    // Finer distal lattice follows the palm, sole and individual digits.
    function region(x, y, z, dx, dy, dz, step, distal) {
      const min = v(side > 0 ? x : -dx, y, z)
      const max = v(side > 0 ? dx : -x, dy, dz)
      lattice(nodes, min, max, step, random, (p) => {
        const a = Math.abs(p.x)
        if (chest && (p.z < 46 - Math.max(0, a - 64) * 0.64 || a > 141 || a < 12)) return
        if (arm && a < 164 + Math.max(0, 1175 - p.y) * 0.093 - 0.1 * Math.max(0, p.y - 1260)) return
        if (!arm && a > 180) return
        const sample = bounds.sample(p, distal ? 0.82 : 1.9)
        if (!sample) return
        if (chest && sample.normal.z < 0.18) return
        const axis = chest
          ? v(side, 0.13, -a / 145)
          : arm
            ? v(0.22 * side, -1, p.y < 870 ? 0.56 : 0.07)
            : p.y < 92
              ? v(0.41 * side, -0.13, 1)
              : v(0.03 * side, -1, -0.03)
        return { ...sample, axis: axis.normalize(), distal }
      })
    }
    if (chest) region(11, 1160, 0, 142, 1394, 135, 5.6, false)
    else if (arm) {
      region(144, 891, -110, 315, 1435, 66, 7.5, false)
      region(198, 710, 0, 351, 891, 122, 3.25, true)
    } else {
      region(9, 103, -115, 181, 828, 106, 9.6, false)
      region(22, 0, -89, 184, 103, 160, 4.2, true)
    }
    const group = connect(
      nodes,
      17,
      (a, b, d) => d < (0.67 * (a.depth + b.depth) - 0.5) ** 2 || bounds.clear(a.p, b.p),
    )
    group.limb = bounds
    return group
  })
}

// No lumen mesh is stored for these overview specimens. Use a shallow
// mural band, capped locally at tight bends and small peripheral branches.
export function wallGroup(id, group, envelope) {
  const width = {
    stomach: 3.5,
    colon: 2.5,
    bowel: 2.2,
    gall: 1.5,
    bladder: 3.2,
    trachea: 1.2,
    diaphragm: 1.9,
    food: 2.7,
    ureter: 1.05,
    eyes: 0.74,
    uterus: 6,
  }[id]
  if (!width) throw Error('Missing wall profile: ' + id)
  const tree = boundary(group)
  for (const a of group) {
    ray.direction.copy(a.normal).negate()
    ray.origin.copy(a.p).addScaledVector(ray.direction, 0.04)
    const hit = tree.raycastFirst(ray, T.DoubleSide, 0, 4 * width)
    const span = hit && hit.face.normal.dot(ray.direction) > 0 ? hit.distance : 4 * width
    a.wall = Math.min(width, span * 0.33)
    // The local normal also changes on the inner radius of a coil.
    // Keep a safe retreat point within the same wall at its mid-depth.
    a.center = a.p.clone().addScaledVector(a.normal, -0.48 * a.wall)
    const free = id === 'food' ? envelope.wallClearance(a.center) : envelope.clearance(a.center)
    a.patch = Math.min(span * 0.55, Math.max(1.2, width * 1.52), 4.5 * free)
    a.usable = free > Math.min(0.18, width * 0.16) && a.wall > 0.24
    for (const b of a.neighbors) {
      if (!b.center) continue
      if (!envelope.clear(a.center, b.center)) {
        // Prefer an alternate route on the same wall, without cutting
        // off distal fields where the source surface has a seam.
        ;(a.bends ??= new Set()).add(b)
        ;(b.bends ??= new Set()).add(a)
      }
    }
  }
  return group
}

// Validate the stored fixed-point segments, not just the higher precision
// construction points. Folds can be closer than the drawing tolerance.
export const storedPoint = (p) => p.clone().multiplyScalar(64).round().divideScalar(64)
export function envelope(groups, fitted = false) {
  const combined = groups.flat()
  combined.faces = groups.flatMap((g) => g.faces)
  const tree = boundary(combined)
  const posed = fitted ? new MeshBVH(femaleGeometry(tree.geometry.clone())) : null
  const clear = (a, b) => {
    const u = storedPoint(a),
      w = storedPoint(b)
    if (segment(tree, u, w)) return false
    if (!posed) return true
    femalePoint(u)
    femalePoint(w)
    return !segment(posed, u, w)
  }
  const intersects = (a, b) => !!segment(tree, a, b)
  const clearance = (p) => tree.closestPointToPoint(p).distance
  // A narrow oesophageal fold may collapse to one quantization step
  // in the second subject. Check its wall before choosing a network site.
  const wallClearance = (p) =>
    posed
      ? Math.min(clearance(p), posed.closestPointToPoint(femalePoint(storedPoint(p))).distance)
      : clearance(p)
  return { clear, clearance, intersects, wallClearance }
}

// Anterior chest wall between the skin and the rib cage. Exclude the
// thoracic viscera and the upper surface of the adjacent abdominal organs.
export function chestBoundary(bounds, meshes) {
  const obstacles = []
  for (const id of ['lung', 'liver', 'stomach', 'heart']) {
    for (const part of meshes(id)) {
      const source = part.geometry
      const g = new T.BufferGeometry()
      const position = source.attributes.position.clone()
      if (id === 'heart')
        position.applyMatrix4(
          new T.Matrix4().makeScale(heartScale, heartScale, heartScale).setPosition(...heartOrigin),
        )
      else position.applyMatrix4(part.matrix)
      g.setAttribute('position', position)
      g.setIndex(
        new T.BufferAttribute(
          source.index.array.slice(0, source.userData.primaryCount ?? source.index.count),
          1,
        ),
      )
      obstacles.push(new MeshBVH(g))
    }
  }
  return {
    clear(a, b) {
      return bounds.clear(a, b) && obstacles.every((tree) => !segment(tree, storedPoint(a), storedPoint(b)))
    },
    sample(p, margin) {
      const q = bounds.sample(p, margin)
      if (!q || q.dermis > 42) return
      for (const tree of obstacles) {
        if (inside(tree, p)) return
        q.depth = Math.min(q.depth, tree.closestPointToPoint(p).distance)
        if (q.depth < margin) return
      }
      return q
    },
  }
}

// Trace a shallow plexus under the fitted skin rather than connecting
// landmarks by straight chords across the neck, pelvis or abdominal cavity.
export function subcutaneous(id, bounds, random, step) {
  const { position, normal } = bounds.skin.attributes
  const regions = [[], []]
  const head = id === 'headNeck'
  function accept(x, y, z) {
    if (head) return y > 1421 && (y > 1500 || x < 89)
    if (id === 'back') return y > 962 && y < 1471 && x < 181 && (z < 0 || y > 1388 || x > 135)
    if (id === 'abdomenWall') return y > 826 && y < 1174 && x < 159 && (z > 0 || (x > 106 && z > -48))
    return y > 769 && y < 981 && x < 177 && (z < 1 || x > 106)
  }
  const seen = new Set()
  const point = (i) => v().fromBufferAttribute(position, i)
  function sample(p, n) {
    if (!accept(Math.abs(p.x), p.y, p.z)) return
    const key = p
      .toArray()
      .map((x) => Math.floor((1.59 * x) / step))
      .join()
    if (seen.has(key)) return
    n.normalize()
    for (const d of head ? [2.2 + random() * 2.4, 1.1, 5.4] : [4 + random() * 7, 2.5, 15]) {
      const q = p.clone().addScaledVector(n, -d)
      if (q.x * p.x <= 0 || Math.abs(q.x) < 0.55) continue
      const tissue = bounds.sample(q, head ? 0.56 : 1.25)
      if (!tissue || tissue.dermis > d + 2) continue
      seen.add(key)
      const axis = (id === 'hip' ? v(Math.sign(q.x), -0.35, 0.22) : v(-0.18 * Math.sign(q.x), 1, 0.16))
        .projectOnPlane(tissue.normal)
        .normalize()
      regions[Number(q.x > 0)].push({ p: q, ...tissue, axis, spacing: step, neighbors: new Set() })
      break
    }
  }
  for (let i = 0; i < position.count; i++) sample(point(i), v().fromBufferAttribute(normal, i))
  const indices = bounds.skin.index.array
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2]
    const p = point(a)
    if (!accept(Math.abs(p.x), p.y, p.z)) continue
    const tri = new T.Triangle(p, point(b), point(c))
    const count = Math.min(14, Math.ceil((2 * tri.getArea()) / (step * step)))
    for (let k = 0; k < count; k++) {
      const f = Math.sqrt(random()),
        g = random()
      const q = p
        .clone()
        .multiplyScalar(1 - f)
        .addScaledVector(tri.b, f * (1 - g))
        .addScaledVector(tri.c, f * g)
      sample(q, tri.getNormal(v()))
    }
  }
  return regions.map((region) => {
    const group = connect(region, step * 1.73, (a, b) => bounds.clear(a.p, b.p))
    group.limb = bounds
    return group
  })
}
