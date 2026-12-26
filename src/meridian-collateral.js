import { DoubleSide, Ray, Triangle, Vector3 } from 'three'
import { exposed, viewRotation } from './meridian-surface.js'

// Follow the connected skin, including around elbows and between the arm and
// chest. Nearest-point projection of a chord can jump across the armpit.
const meshes = new WeakMap()
function skinGraph(tree) {
  if (meshes.has(tree)) return meshes.get(tree)
  const {
    index,
    attributes: { position, normal },
  } = tree.geometry
  const ids = index.array
  // Link the corners incident to each vertex. The atlas skin is closed and
  // consistently wound, so each outgoing edge occurs once.
  const first = new Int32Array(position.count).fill(-1)
  const next = new Int32Array(ids.length)
  for (let i = 0; i < ids.length; i++) {
    next[i] = first[ids[i]]
    first[ids[i]] = i
  }
  const triangle = new Triangle()
  const bary = new Vector3()
  function sample(p) {
    const { point, faceIndex } = tree.closestPointToPoint(p)
    const face = faceIndex * 3
    const a = ids[face],
      b = ids[face + 1],
      c = ids[face + 2]
    triangle.setFromAttributeAndIndices(position, a, b, c)
    triangle.getBarycoord(point, bary)
    const n = Triangle.getInterpolatedAttribute(normal, a, b, c, bary, new Vector3()).normalize()
    return { position: point, normal: n, face }
  }

  // A* from the start triangle to the end triangle. Keep the two exact
  // pin positions, not the nearest vertices, at the ends of each leg.
  function walk(start, end) {
    const queue = []
    const best = new Map()
    const target = ids.subarray(end.face, end.face + 3)
    const p = new Vector3()
    function visit(id, prev) {
      p.fromBufferAttribute(position, id)
      const cost = prev.cost + p.distanceTo(prev.position)
      if (cost >= (best.get(id) ?? Infinity)) return
      best.set(id, cost)
      const score = cost + p.distanceTo(end.position)
      let i = queue.length
      while (i && queue[i - 1].score < score) i--
      queue.splice(i, 0, { id, cost, score, position: p.clone(), prev })
    }
    const source = { position: start.position, cost: 0 }
    for (let i = start.face; i < start.face + 3; i++) visit(ids[i], source)
    while (queue.length) {
      const step = queue.pop()
      if (step.cost > best.get(step.id)) continue
      if (target.includes(step.id)) {
        const path = [end.position]
        for (let s = step; s; s = s.prev) path.push(s.position)
        return path.reverse()
      }
      for (let j = first[step.id]; j !== -1; j = next[j]) {
        visit(ids[j % 3 === 2 ? j - 2 : j + 1], step)
      }
    }
    throw new Error('Disconnected skin in collateral course')
  }

  function resample(path) {
    const samples = []
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i]
      const count = Math.ceil(a.distanceTo(b) / 2)
      for (let j = 1; j <= count; j++) samples.push(sample(a.clone().lerp(b, j / count)))
    }
    return samples
  }
  function leg(start, end) {
    const path = walk(start, end)
    // Relax the mesh-edge staircase, projecting back after every pass.
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 1; i < path.length - 1; i++) {
        const mid = path[i - 1].clone().lerp(path[i + 1], 0.5)
        path[i] = tree.closestPointToPoint(mid.lerp(path[i], 0.25)).point
      }
    }
    // At a tight fold (especially the axilla) relaxation can cross the
    // gap. Keep the original mesh edges just for those intervals.
    const samples = []
    let prev = start
    for (const p of resample(path)) {
      if (p.position.distanceToSquared(prev.position) > 5 || p.normal.dot(prev.normal) < 0.2)
        samples.push(...resample(walk(prev, p)))
      else samples.push(p)
      prev = p
    }
    return samples
  }
  const graph = { sample, leg, routes: new Map() }
  meshes.set(tree, graph)
  return graph
}

// Internal regional names in the traditional description are surface
// projections here. Keep them on the front, even near the jaw or flank.
export function surfaceRegion(tree, name, p) {
  if (!['下齿', '小肠', '胃', '心', '舌根', '眼系', '心包', '胸中'].includes(name)) return p
  const ray = new Ray(new Vector3(p.x, p.y, 350), new Vector3(0, 0, -1))
  return tree.raycastFirst(ray, DoubleSide)?.point ?? p
}

export function fitCollateral(tree, anchors, key, palm) {
  const graph = skinGraph(tree)
  if (graph.routes.has(key)) return graph.routes.get(key)
  const points = anchors.map(graph.sample)
  const samples = [points[0]]
  const stops = [0]
  for (let i = 1; i < points.length; i++) {
    samples.push(...graph.leg(points[i - 1], points[i]))
    stops.push(samples.length - 1)
  }
  const surface = { tree, samples, stops, palm }
  graph.routes.set(key, surface)
  return surface
}

export function visibleSamples(surface, dir) {
  if (!surface.eye || surface.eye.distanceToSquared(dir) > 1e-12) {
    surface.eye = dir.clone()
    surface.visible = surface.samples.map((p) => exposed(surface.tree, p, dir))
  }
  return surface.visible
}

// Some routes wrap round a limb. Prefer an upright view showing the
// origin and as many landmarks as possible, also during step playback.
export function collateralRotation({ tree, samples, stops }, back, currentYaw = 0) {
  const landmarks = stops.map((i) => samples[i])
  const trail = samples.filter((_, i) => i % Math.ceil(samples.length / 16) === 0)
  let best = -Infinity,
    eye
  for (let i = 0; i < 24; i++) {
    const angle = (i * Math.PI) / 12
    for (const tilt of [0, 0.24, -0.24, 0.5, -0.5]) {
      const dir = new Vector3(Math.sin(angle), tilt, Math.cos(angle)).normalize()
      let score = (back ? -dir.z : dir.z) * 0.45 - Math.abs(tilt)
      for (const [j, p] of landmarks.entries()) {
        if (exposed(tree, p, dir)) score += (j === 0 ? 2 : 1) + 0.35 * p.normal.dot(dir)
      }
      for (const p of trail) if (exposed(tree, p, dir)) score += 3 / trail.length
      if (score > best) {
        best = score
        eye = dir
      }
    }
  }
  return viewRotation(eye, currentYaw)
}
