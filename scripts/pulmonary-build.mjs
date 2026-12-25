// Bake the overview plexuses in atlas millimetres. Both lung meshes and
// the registered vascular end rings are inputs. Re-run after fitting either.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'vite'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { createBed } from '../src/capillary-bed.js'
import { Vasculature } from '../src/vessels.js'

globalThis.document = { getElementById: () => null }
globalThis.fetch = async (path) => new Response(readFileSync('public/' + path))
globalThis.createImageBitmap = async () => ({ close() {} })
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const { loadAssembly } = await server.ssrLoadModule('/src/assembled.js')
await server.close()
const assembly = await loadAssembly()
const root = new T.Group()
assembly.attach(root)
const vessels = new Vasculature(root, assembly.fit)
await assembly.detail('lung', () => {})
const v = (...p) => new T.Vector3(...p)
const boundaries = [assembly.parts.get('lung')[0], assembly.full[0]].map((mesh) => {
  const g = mesh.geometry
  const surface = new T.BufferGeometry()
  surface.setAttribute('position', g.attributes.position.clone().applyMatrix4(mesh.matrix))
  surface.setIndex(new T.BufferAttribute(g.index.array.slice(0, g.userData.primaryCount), 1))
  return new MeshBVH(surface)
})
let seed = 45388
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const jitter = (r) => r * (2 * random() - 1)
const axis = () => v(jitter(1), jitter(1), jitter(1)).normalize()
const ray = new T.Ray(v(), v(0.082, 0.073, 1).normalize())
function clearance(p) {
  ray.origin.copy(p)
  let d = Infinity
  for (const tree of boundaries) {
    const hit = tree.raycastFirst(ray, T.DoubleSide)
    if (!hit || hit.face.normal.dot(ray.direction) <= 0) return 0
    d = Math.min(d, tree.closestPointToPoint(p).distance)
  }
  return d
}
const line = new T.Ray()
const chord = new T.Line3(),
  bounds = new T.Box3()
const hit = v(),
  margin = 0.44
// Allow for the branch radius, coordinate quantisation and motion of the
// lung surface between adjacent displacement samples.
const nearShell = {
  intersectsBounds: (box) => {
    const region = bounds.copy(box).expandByScalar(margin)
    return (
      region.containsPoint(line.origin) ||
      (line.intersectBox(region, hit) && hit.distanceToSquared(line.origin) <= chord.distanceSq())
    )
  },
  intersectsTriangle: (tri) => tri.closestPointToSegment(chord) < margin,
}
function clear(a, b) {
  line.origin.copy(a)
  line.direction.subVectors(b, a).normalize()
  chord.set(a, b)
  return boundaries.every(
    (tree) => !tree.raycastFirst(line, T.DoubleSide, 0, a.distanceTo(b)) && !tree.shapecast(nearShell),
  )
}
function terminals(type) {
  const { mesh, spans } = vessels.batches.get(type + ':lung')
  return spans.map(({ end, sides }) => {
    const pos = v()
    // Start one cap length back, inside the terminal ring.
    for (let i = end - 4 * sides; i < end - 3 * sides; i++)
      pos.add(v().fromBufferAttribute(mesh.geometry.attributes.position, i))
    const route = mesh.geometry.attributes.route,
      ring = end - 4 * sides
    return { pos: pos.divideScalar(sides), targets: [], radius: route.getY(ring), arc: route.getX(ring) }
  })
}
const intake = terminals('P'),
  drain = terminals('R')
const sites = []
for (let x = -118; x < 121; x += 7.4)
  for (let y = 1198; y < 1440; y += 7.4)
    for (let z = -70; z < 69; z += 7.4) {
      const p = v(x + jitter(2.93), y + jitter(2.93), z + jitter(2.93))
      if (Math.abs(p.x) < 16) continue
      const d = clearance(p)
      if (d < 3.35) continue
      const size = Math.min(d - 1.1, 2.65 + random() * 1.35)
      const u = axis(),
        w = axis().cross(u).normalize(),
        n = u.clone().cross(w)
      // A curved mesh of anastomoses represents many alveolar septa at
      // this scale. The supplying and collecting trees use different poles.
      const point = (t, s) =>
        p
          .clone()
          .addScaledVector(u, size * t)
          .addScaledVector(w, size * s)
          .addScaledVector(n, size * (0.36 - 0.55 * t * t - 0.52 * s * s + jitter(0.07)))
      const a = point(-0.92, 0),
        b = point(0.92, 0)
      sites.push({ p, point, a, b })
    }
function candidates(tips, point) {
  return tips
    .filter((t) => t.pos.x * point.x > 0)
    .sort((a, b) => a.pos.distanceToSquared(point) - b.pos.distanceToSquared(point))
    .filter((t) => t.pos.distanceToSquared(point) < 95 ** 2)
    .filter((t) => clear(t.pos, point))
}
for (const s of sites) {
  s.arrive = candidates(intake, s.a)
  s.depart = candidates(drain, s.b)
}
const live = sites.filter((s) => s.arrive.length && s.depart.length)
console.log('Sites', live.length, 'of', sites.length)
function assign(tips, options, key) {
  // Match the most constrained terminal first. Cover every existing tip.
  const targets = tips.map((t) =>
    live
      .filter((s) => s[options].includes(t))
      .sort((a, b) => a[key].distanceToSquared(t.pos) - b[key].distanceToSquared(t.pos)),
  )
  const used = new Set()
  for (const i of tips.map((_, i) => i).sort((a, b) => targets[a].length - targets[b].length)) {
    const s = targets[i].find((x) => !used.has(x))
    assert(s, 'No free lung site at ' + tips[i].pos.toArray())
    tips[i].targets.push(s[key])
    used.add(s)
  }
  for (const s of live)
    if (!used.has(s)) {
      const cost = (t) => t.pos.distanceTo(s[key]) + t.targets.length * 0.34
      const best = s[options].reduce((a, b) => (cost(a) < cost(b) ? a : b))
      best.targets.push(s[key])
    }
}
assign(intake, 'arrive', 'a')
assign(drain, 'depart', 'b')
// Give each exchange field one visibility rank for both of its trees.
// Keep a complete supply/return path at every original tip at low zoom.
const sitesByEnd = new Map()
const target = v(-80, 1282, 48)
const specimen = live
  .filter((s) => clearance(s.p) > 5)
  .sort((a, b) => a.p.distanceToSquared(target) - b.p.distanceToSquared(target))[0]
for (const [i, s] of live.entries()) {
  s.rank = s === specimen ? -1 : Math.round((((i + 1) * 0.61803398875) % 1) * 32767)
  sitesByEnd.set(s.a, s)
  sitesByEnd.set(s.b, s)
}
for (const tip of [...intake, ...drain]) {
  const fields = tip.targets.map((t) => sitesByEnd.get(t))
  const first = fields.reduce((a, b) => (a.rank < b.rank ? a : b))
  first.rank = Math.min(first.rank, 0)
  for (const [i, field] of fields.entries())
    field[field.a === tip.targets[i] ? 'inflow' : 'outflow'] = tip.arc
}
const segments = []
function add(a, p, b, q, field, r0 = 0.048, r1 = 0.048) {
  // Two 8-bit radii (mm/255), rank and arc lengths along the original
  // artery and vein. These drive taper, LOD and continuous flow highlights.
  const pack = (r) => Math.round(255 * r)
  segments.push([
    a.x * 128,
    (a.y - 1310) * 128,
    a.z * 128,
    p * 12000,
    b.x * 128,
    (b.y - 1310) * 128,
    b.z * 128,
    q * 12000,
    pack(r0) | (pack(r1) << 8),
    field.rank,
    field.inflow * 64,
    field.outflow * 64,
  ])
}
function fan(start, ends, phase, direction, tip, parentAxis) {
  const field = ends.map((p) => sitesByEnd.get(p)).reduce((a, b) => (a.rank < b.rank ? a : b))
  const fraction = ends.length / tip.targets.length
  const radius = (p) =>
    p === (direction === 1 ? -1 : 2)
      ? tip.radius
      : 0.069 +
        (tip.radius - 0.069) *
          Math.pow(fraction, 0.33) *
          Math.pow(Math.abs(p - (direction > 0 ? 0 : 1)), 0.58)
  function branch(end, value) {
    const length = start.distanceTo(end)
    const count = Math.max(3, Math.ceil(length / 2.2))
    const turn = end.clone().sub(start).normalize()
    const incoming = parentAxis ? parentAxis.clone().lerp(turn, 0.55).normalize() : turn
    const bend = axis()
      .projectOnPlane(turn)
      .multiplyScalar(Math.min(3.7, length * 0.18))
    const curve = new T.CubicBezierCurve3(
      start,
      start.clone().addScaledVector(incoming, length * 0.38),
      end
        .clone()
        .addScaledVector(turn, -0.36 * length)
        .add(bend),
      end,
    )
    const pts = [start]
    // Match the parent tangent, reducing curvature near a fissure. Fall
    // back to a pre-validated chord only when the curved path cannot fit.
    for (const weight of [1, 0.55, 0.2, 0]) {
      pts.length = 1
      for (let j = 1; j < count; j++) {
        const t = j / count
        const next = start.clone().lerp(end, t).lerp(curve.getPoint(t), weight)
        if (weight && !clear(pts.at(-1), next)) break
        pts.push(next)
      }
      if (pts.length === count && clear(pts.at(-1), end)) break
    }
    pts.push(end)
    const startRadius = phase === -1 || phase === 2 ? tip.radius : radius(phase)
    for (let i = 1; i < pts.length; i++) {
      const p = T.MathUtils.lerp(phase, value, (i - 1) / (pts.length - 1)),
        q = T.MathUtils.lerp(phase, value, i / (pts.length - 1))
      if (direction > 0) add(pts[i - 1], p, pts[i], q, field, i === 1 ? startRadius : radius(p), radius(q))
      else add(pts[i], q, pts[i - 1], p, field, radius(q), i === 1 ? startRadius : radius(p))
    }
  }
  if (ends.length === 1) return branch(ends[0], direction > 0 ? 0 : 1)
  const center = ends.reduce((c, p) => c.add(p), v()).divideScalar(ends.length)
  // Split along the principal direction of these particular targets,
  // not a fixed frontal/sagittal plane. Stagger the split as it fans out.
  const principal = axis()
  for (let pass = 0; pass < 5; pass++) {
    const sum = v()
    for (const p of ends) {
      const d = p.clone().sub(center)
      sum.addScaledVector(d, d.dot(principal))
    }
    principal.copy(sum.normalize())
  }
  ends.sort((a, b) => a.dot(principal) - b.dot(principal))
  let next = start,
    level = phase
  // Fork in the common interior. Never bridge across a fissure or the
  // concave cardiac notch simply because two targets are nearby in 3-D.
  for (const fraction of [0.46 + jitter(0.09), 0.27, 0.15]) {
    const trial = start.clone().lerp(center, fraction).addScaledVector(axis(), 1.2)
    if (
      trial.distanceTo(start) < 1 ||
      clearance(trial) < 1.6 ||
      !clear(start, trial) ||
      !ends.every((e) => clear(trial, e))
    )
      continue
    next = trial
    level = T.MathUtils.lerp(phase, direction > 0 ? 0 : 1, fraction)
    branch(next, level)
    break
  }
  const i = T.MathUtils.clamp(Math.round(ends.length * (0.5 + jitter(0.115))), 1, ends.length - 1)
  const tangent = next === start ? parentAxis : next.clone().sub(start).normalize()
  fan(next, ends.slice(0, i), level, direction, tip, tangent)
  fan(next, ends.slice(i), level, direction, tip, tangent)
}
for (const t of intake) fan(t.pos, t.targets, -1, 1, t)
for (const t of drain) fan(t.pos, t.targets, 2, -1, t)
// Use the same branching graph in the annotated right-lung field and the
// microscopy view. Magnify it to the field width in the overview only.
function septum(field) {
  const { a, b } = field
  const bed = createBed('lung')
  const inlet = bed.roots[0],
    outlet = bed.outlet
  const axis = outlet.pos.clone().sub(inlet.pos),
    chord = b.clone().sub(a)
  const scale = chord.length() / axis.length()
  const rotation = new T.Quaternion().setFromUnitVectors(axis.normalize(), chord.normalize())
  const place = (node) =>
    node === inlet
      ? a
      : node === outlet
        ? b
        : node.pos.clone().sub(inlet.pos).multiplyScalar(scale).applyQuaternion(rotation).add(a)
  // Topological depth also orders the bifurcations before the first row
  // and collecting venules after the last row of the alveolar sheet.
  const levels = new Map()
  function remaining(node) {
    if (!levels.has(node))
      levels.set(node, node.next.length ? 1 + Math.max(...node.next.map((e) => remaining(e.b))) : 0)
    return levels.get(node)
  }
  const depth = remaining(inlet)
  for (const { a: u, b: w } of bed.edges)
    add(
      place(u),
      1 - remaining(u) / depth,
      place(w),
      1 - remaining(w) / depth,
      field,
      u.radius * 0.012,
      w.radius * 0.012,
    )
}
for (const field of live) {
  if (field === specimen) {
    septum(field)
    continue
  }
  const { point, a, b } = field
  // Curved septal channels split and reconverge around air spaces. Vary
  // the opening, number of channels and cross-links from field to field.
  const strands = 3 + Number(random() > 0.36)
  const width = 0.62 + jitter(0.12),
    shift = jitter(0.16)
  const inlet = point(-0.69, shift),
    outlet = point(0.69, -shift)
  add(a, 0, inlet, 0.09, field, 0.069, 0.059)
  add(outlet, 0.91, b, 1, field, 0.059, 0.069)
  let last
  for (let j = 0; j < strands; j++) {
    const y = (2 * j) / (strands - 1) - 1
    const phase = random() * Math.PI * 2
    const strand = [{ p: inlet, t: 0.09, r: 0.059 }]
    for (let k = 1; k <= 5; k++) {
      const u = (k + jitter(0.22)) / 6
      const p = point(
        -0.7 * Math.cos(Math.PI * u) + jitter(0.047),
        width * y * Math.sin(Math.PI * u) + 0.067 * Math.sin(7 * u + phase) + shift * (1 - 2 * u),
      )
      strand.push({ p, t: 0.09 + 0.82 * u, r: 0.038 + jitter(0.005) })
    }
    strand.push({ p: outlet, t: 0.91, r: 0.059 })
    const join = (q, r) => add(q.p, q.t, r.p, r.t, field, q.r, r.r)
    for (let k = 0; k < 6; k++) join(strand[k], strand[k + 1])
    if (last) {
      for (const k of random() < 0.48 ? [1, 4] : [2 + Number(random() > 0.5)]) {
        if (random() > 0.5) join(last[k], strand[k + 1])
        else join(strand[k], last[k + 1])
      }
    }
    last = strand
  }
}
// Signed 16-bit fixed point, centring Y at chest height. 1/128 mm steps
// keep the first bead inside the smallest registered terminal.
// Blend the diffuse septal fields first, then interleave the arterial
// and venous trees by calibre. Do not paint all red branches over blue.
const order = (e) => (e[3] < 0 || e[7] > 12000 ? 65536 : 0) - e[9] + ((e[8] & 255) + (e[8] >>> 8)) * 4
segments.sort((a, b) => order(a) - order(b))
const data = Int16Array.from(segments.flat(), Math.round)
writeFileSync('public/models/pulmonary.bin', data)
console.log(intake.length, 'arterial tips,', drain.length, 'venous tips,', segments.length, 'segments')
console.log('Sample', specimen.p.toArray(), specimen.inflow, specimen.outflow)
