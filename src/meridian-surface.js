import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'

// Guide the schematic curves around joints and across the surfaces
// between modeled points. These bends never appear as named locations.
const bends = {
  LU2: [[158, 1356, 45]],
  LI16: [
    [94, 1440, -19],
    [60, 1479, 7],
    [51, 1515, 57],
  ],
  ST8: [
    [73, 1600, 40],
    [67, 1534, 23],
    [53, 1484, 36],
    [74, 1390, 73],
    [78, 1260, 110],
  ],
  SP10: [
    [42, 735, 56],
    [61, 870, 67],
  ],
  HT1: [
    [156, 1205, -19],
    [170, 1160, -20],
  ],
  SI11: [
    [90, 1418, -104],
    [56, 1460, -60],
    [56, 1490, -6],
  ],
  BL2: [
    [26, 1678, 46],
    [33, 1716, -31],
    [36, 1640, -123],
    [36, 1547, -99],
  ],
  BL32: [[58, 856, -145]],
  KI1: [[64, 10, 32]],
  KI10: [
    [36, 616, -55],
    [19, 745, 24],
    [40, 861, 68],
    [20, 927, 87],
  ],
  PC1: [
    [160, 1312, 38],
    [183, 1247, 4],
    [194, 1176, 8],
  ],
  TE14: [
    [144, 1415, -95],
    [74, 1451, -72],
  ],
  TE17: [[72, 1544, 0]],
  GB2: [[88, 1567, -8]],
  GB14: [
    [66, 1664, 2],
    [71, 1620, -68],
    [62, 1540, -74],
  ],
  GB21: [
    [127, 1390, 36],
    [135, 1280, 68],
  ],
  GB26: [[160, 920, -52]],
  LR8: [
    [30, 640, 23],
    [45, 778, 62],
    [121, 900, 46],
    [142, 1005, 4],
  ],
  GV16: [
    [0, 1598, -122],
    [0, 1680, -92],
  ],
  GV20: [[0, 1706, 18]],
  CV22: [
    [0, 1462, 49],
    [0, 1480, 76],
  ],
}
const vec = (x, y, z) => new T.Vector3(x, y, z)

function surfaceBinding(skin) {
  const tri = new T.Triangle()
  return (hit) => {
    const face = 3 * hit.faceIndex
    const ids = skin.index.array.subarray(face, face + 3)
    tri.setFromAttributeAndIndices(skin.attributes.position, ...ids)
    const weights = tri.getBarycoord(hit.point, vec())
    return { ids, weights: weights.toArray() }
  }
}

// Keep atlas indices in their original order: male and female use the
// same triangles. Each route sample is bound by barycentric coordinates.
export function registerSurface(skin, points) {
  const tree = new MeshBVH(skin, { indirect: true })
  const project = (v) => tree.closestPointToPoint(v)
  const attach = surfaceBinding(skin)
  const pins = [],
    lines = []
  for (const side of [1, -1]) {
    let prev
    const mirrored = ([x, y, z]) => vec(side * x, y, z)
    for (const point of points) {
      if (!point.pos || (!point.bilateral && side < 0)) continue
      const hit = project(mirrored(point.pos))
      pins.push({ point, side, ...attach(hit) })
      if (prev && point.channel !== 'EX' && prev.point.channel === point.channel) {
        const curve = new T.CatmullRomCurve3([
          prev.hit.point,
          ...(bends[prev.point.code] || []).map(mirrored),
          hit.point,
        ])
        const path = curve.getSpacedPoints(Math.max(4, Math.ceil(curve.getLength() / 4))).map(project)
        // Relax small projection jumps without moving either endpoint.
        for (let pass = 0; pass < 3; pass++) {
          for (let i = 1; i < path.length - 1; i++) {
            const mid = path[i - 1].point.clone().lerp(path[i + 1].point, 0.5)
            path[i] = project(mid.lerp(path[i].point, 0.23))
          }
        }
        lines.push({
          channel: point.channel,
          from: prev.point.code,
          to: point.code,
          side,
          path: path.map(attach),
        })
      }
      prev = { point, hit }
    }
  }
  return { tree, pins, lines }
}

export function fitSurface(registration, skin) {
  const tree = registration.tree.geometry === skin ? registration.tree : new MeshBVH(skin, { indirect: true })
  const scratch = vec()
  function fit({ ids, weights }) {
    const position = vec(),
      normal = vec()
    for (let i = 0; i < 3; i++) {
      position.addScaledVector(scratch.fromBufferAttribute(skin.attributes.position, ids[i]), weights[i])
      normal.addScaledVector(scratch.fromBufferAttribute(skin.attributes.normal, ids[i]), weights[i])
    }
    return { position, normal: normal.normalize() }
  }
  const pins = registration.pins.map((p) => ({ point: p.point, side: p.side, ...fit(p) }))
  // A curve that was sampled densely on the base mesh can stretch over
  // the jaw or armpit on the other body. Refine those intervals on its skin.
  const attach = surfaceBinding(skin)
  function route(samples) {
    const path = []
    function add(a, b, depth) {
      if (depth < 5 && a.position.distanceToSquared(b.position) > 36) {
        const hit = tree.closestPointToPoint(a.position.clone().lerp(b.position, 0.5))
        const mid = fit(attach(hit))
        if (
          Math.max(mid.position.distanceToSquared(a.position), mid.position.distanceToSquared(b.position)) <
          a.position.distanceToSquared(b.position) * 0.9
        ) {
          add(a, mid, depth + 1)
          add(mid, b, depth + 1)
          return
        }
      }
      path.push(b)
    }
    let last = fit(samples[0])
    path.push(last)
    for (let i = 1; i < samples.length; i++) {
      const next = fit(samples[i])
      add(last, next, 0)
      last = next
    }
    return path.map(({ position, normal }) => position.addScaledVector(normal, 1.25))
  }
  const lines = registration.lines.map((line) => ({ ...line, path: route(line.path) }))
  return { tree, skin, pins, lines }
}

const ray = new T.Ray()
export function exposed(tree, pin, dir) {
  if (pin.normal.dot(dir) < 0.025) return false
  ray.origin.copy(pin.position).addScaledVector(pin.normal, 0.5)
  ray.direction.copy(dir)
  return !tree.raycastFirst(ray, T.DoubleSide, 0, 2300)
}

// A wrist, the opposite leg or the ear may conceal a point even when its
// normal faces the camera. Choose a clear viewing direction before zooming.
export function pointView(tree, pin) {
  const { normal } = pin
  const best = normal.clone()
  let score = -Infinity
  function consider(v) {
    const s = normal.dot(v) + 0.18 * Math.abs(v.z) - 0.1 * Math.abs(v.y)
    if (s > score && exposed(tree, pin, v)) {
      best.copy(v)
      score = s
    }
  }
  consider(normal)
  for (let i = 0; i < 320; i++) {
    const y = (i + 0.5) / 160 - 1,
      r = Math.sqrt(1 - y * y)
    consider(vec(r * Math.cos(i * 2.4), y, r * Math.sin(i * 2.4)))
  }
  return best
}

// The anatomy camera looks down -Z. Rotate the selected surface direction
// to +Z using Body's YXZ order and take the shorter turn from the current yaw.
export function pointRotation(tree, pin, currentYaw) {
  const { x, y, z } = pointView(tree, pin)
  const back = z < 0 ? -1 : 1
  const delta = Math.atan2(-x, back * Math.hypot(y, z)) - currentYaw
  return new T.Vector2(
    currentYaw + Math.atan2(Math.sin(delta), Math.cos(delta)),
    Math.atan2(y * back, Math.abs(z)),
  )
}
