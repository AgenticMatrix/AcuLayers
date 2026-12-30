import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { MeshoptDecoder } from 'meshoptimizer'
import { MeshBVH } from 'three-mesh-bvh'
import { cardiacCycle, cardiacDelta, phaseAt, prepareValves, heartRate } from '../src/cardiac-cycle.js'
import { arterialCusps } from '../src/arterial-cusps.js'
import { createChamberFlow } from '../src/cardiac-flow.js'

import { outflows, valveKnot } from '../src/cardiac-outflow.js'

// The rate changes the next increment, not the accumulated phase.
assert.equal(phaseAt(cardiacDelta(0.5, 60)), 0.5)
assert.equal(phaseAt(cardiacDelta(0.5, 60) + cardiacDelta(0.25, 120)), 0)
assert.equal(phaseAt(cardiacDelta(0.25, 72)), 0.3)

// Check which chamber feeds each root and the anterior/posterior separation
// where the two centrelines cross in a frontal projection.
const paths = outflows.map(({ side, points }) => {
  assert.equal(Math.sign(points[0][0]), side)
  assert.equal(Math.sign(points[valveKnot][0]), -side)
  assert(points.at(-1)[1] > points[valveKnot][1])
  return new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x, y, z))).getPoints(200)
})
const [aorta, pulmonary] = paths
for (const a of aorta) for (const p of pulmonary) assert(a.distanceTo(p) > 5)
const crossing = aorta.flatMap((a) =>
  pulmonary.filter((p) => Math.hypot(a.x - p.x, a.y - p.y) < 0.5).map((p) => p.z - a.z),
)
assert(crossing.length && crossing.every((depth) => depth > 7))
const ports = outflows.map(({ points }) => {
  const axis = new T.Vector3(...points[valveKnot + 1]).sub(new T.Vector3(...points[valveKnot - 1])).normalize()
  const center = new T.Vector3(...points[valveKnot]).addScaledVector(axis, 1.42)
  return { center, axis }
})
assert(
  ports[1].center.z > ports[0].center.z && ports[1].center.y > ports[0].center.y,
  'pulmonary root should be anterior and superior to the aortic root',
)
const flow = createChamberFlow({ squeeze: { value: 0 }, atrial: { value: 0 } })
const { head, tail, style } = flow.geometry.attributes
const seen = new Set()
const hits = new Set()
for (let i = 0; i < 2000; i++) {
  const phase = i / 2000
  const cycle = cardiacCycle(phase)
  seen.add(cycle.stage)
  assert.equal(cycle.inlet * cycle.outlet, 0)
  if (cycle.stage.startsWith('等容')) assert.equal(cycle.inlet + cycle.outlet, 0)
  for (const key of ['inlet', 'outlet', 'squeeze', 'atrial']) {
    assert(cycle[key] >= -1e-8 && cycle[key] <= 1 + 1e-8)
    assert(Math.abs(cycle[key] - cardiacCycle((phase + 0.0005) % 1)[key]) < 0.025)
  }
  flow.update(phase, cycle)
  for (let k = 0; k < flow.geometry.instanceCount; ++k) {
    const x = head.getX(k),
      y = head.getY(k),
      z = head.getZ(k)
    const right = style.getY(k) < 0
    assert(Number.isFinite(x + y + z))
    // Jets through valve planes, in the same local space as the mesh.
    const { center, axis } = ports[right ? 1 : 0]
    const a = new T.Vector3().fromBufferAttribute(head, k)
    if (
      a.distanceTo(center) < 6 &&
      a.sub(center).dot(axis) > 0 &&
      new T.Vector3().fromBufferAttribute(tail, k).sub(center).dot(axis) <= 0
    ) {
      assert(cycle.outlet > 0 && y > tail.getY(k))
      assert.equal(right, x > 0)
      hits.add(right ? 'pulmonary' : 'aortic')
    }
    const gate = right ? -11.3 : -6.45
    if (y < gate && tail.getY(k) >= gate) {
      assert(cycle.inlet > 0)
      assert.equal(right, x < 0)
      hits.add(right ? 'tricuspid' : 'mitral')
    }
  }
}
assert.equal(hits.size, 4)
assert.equal(seen.size, 6)
assert.equal(phaseAt(60 / heartRate), 0)
assert.equal(cardiacCycle(0.31, false).outlet, 0)
assert.equal(cardiacCycle(0.65, false).inlet, 0)

// Measure depth through all four orifices on the actual distributed high mesh.
// A change to shading alone must never pass this test.
await MeshoptDecoder.ready
const bin = readFileSync(new URL('../public/models/open.bin', import.meta.url))
const [count, n, vb, ib] = new Uint32Array(bin.buffer, bin.byteOffset, 4)
const xyz = new Float32Array(count * 3)
const vertices = new Int16Array(count * 8)
const indices = new Uint32Array(n)
MeshoptDecoder.decodeVertexBuffer(new Uint8Array(vertices.buffer), count, 16, bin.subarray(44, 44 + vb))
MeshoptDecoder.decodeIndexBuffer(new Uint8Array(indices.buffer), n, 4, bin.subarray(44 + vb, 44 + vb + ib))
for (let i = 0; i < count; i++) for (let j = 0; j < 3; j++) xyz[3 * i + j] = vertices[8 * i + j] / 256
const mesh = new T.BufferGeometry()
mesh.setAttribute('position', new T.BufferAttribute(xyz, 3))
const bytes = new Int8Array(vertices.buffer)
const packed = new Uint8Array(vertices.buffer)
mesh.userData.leaflet = Uint8Array.from({ length: count }, (_, i) => packed[16 * i + 15] & 3)
const fibres = Uint8Array.from({ length: count }, (_, i) => packed[16 * i + 15] >> 2)
mesh.setAttribute('chord', new T.BufferAttribute(fibres, 1))
mesh.setAttribute(
  'lumen',
  new T.BufferAttribute(
    Int8Array.from({ length: count }, (_, i) => bytes[16 * i + 14]),
    1,
    true,
  ),
)
mesh.setIndex(new T.BufferAttribute(indices, 1))
mesh.center()
mesh.computeVertexNormals()
const seats = [
  [18.9, -6.45],
  [-17.3, -11.3],
]
const depths = (tree) =>
  seats.map(
    ([x, y]) =>
      tree.raycastFirst(new T.Ray(new T.Vector3(x, y, 55), new T.Vector3(0, 0, -1)), T.FrontSide).point.z,
  )
// Verify the bare wall before adding the semilunar leaflets. Every basal
// attachment must be stationary, past the lumen and inside the outer wall.
function checkAttachments(wall) {
  const {
    attributes: { position, uv, valveMove },
    indices,
    count,
  } = arterialCusps()
  const links = new Map(),
    margins = new Map()
  const perRoot = [0, 0]
  const sinuses = [[], []]
  for (let i = 0; i < indices.length; i += 3)
    for (let j = 0; j < 3; j++) {
      const a = indices[i + j],
        b = indices[i + ((j + 1) % 3)]
      const key = Math.min(a, b) * count + Math.max(a, b)
      links.set(key, (links.get(key) || 0) + 1)
    }
  for (const n of links.values()) assert.equal(n, 2, 'open or nonmanifold cusp edge')
  for (let i = 0; i < count; i++) {
    const t = uv.getY(i),
      s = uv.getX(i)
    const p = new T.Vector3().fromBufferAttribute(position, i)
    if (t === 0 || s === 0 || s === 1)
      assert.equal(new T.Vector3().fromBufferAttribute(valveMove, i).lengthSq(), 0, 'moving hinge')
    if (t === 0) {
      const side = p.x < 0 ? 0 : 1
      const { center, axis } = ports[side]
      const radial = p.clone().sub(center).projectOnPlane(axis)
      const ray = new T.Ray(p.clone().sub(radial), radial.clone().normalize())
      const hits = wall
        .raycast(ray, T.DoubleSide)
        .map((h) => h.distance)
        .sort((a, b) => a - b)
      assert(hits[0] < radial.length() && radial.length() < hits[1], 'detached cusp at ' + p.toArray())
      // Across a single plane just above the base, the lumen should
      // widen behind each belly and narrow again at the commissures.
      // Take the directions from the actual leaflet, not the wall recipe.
      if (s === 0 || s === 1 || Math.abs(s - 0.5) < 1e-4) {
        ray.origin.copy(center).addScaledVector(axis, -0.42)
        const radius = wall.raycastFirst(ray, T.DoubleSide)?.distance
        assert(radius > 4 && radius < 5.8, 'missing sinus wall or constricted outlet')
        sinuses[side].push(radius)
      }
      perRoot[side]++
    }
    if (t === 1) {
      const key = p
        .toArray()
        .map((x) => Math.round(x * 1e4))
        .join(',')
      margins.set(key, (margins.get(key) || 0) + 1)
    }
  }
  for (const radii of sinuses) {
    assert.equal(radii.length, 9)
    for (let i = 0; i < 9; i += 3) {
      const [left, middle, right] = radii.slice(i, i + 3)
      assert(middle > (left + right) / 2 + 0.12, 'straight sleeve in place of an arterial sinus')
    }
  }
  assert(perRoot.every((n) => n > 30))
  assert.equal([...margins.values()].filter((n) => n === 3).length, 2, 'one three-way junction per valve')
  for (const n of margins.values()) assert(n === 2 || n === 3, 'free edges must meet at closure')
  console.log('Fixed aortic / pulmonary hinge samples:', perRoot)
}
const wall = new MeshBVH(mesh, { indirect: true })
checkAttachments(wall)
// Scan the posterior bend above the pulmonary valve. A puncture here
// can reveal tissue behind the artery even while the jet passes normally.
const posteriorRay = new T.Ray(new T.Vector3(), new T.Vector3(0, 0, -1))
for (let x = 7.75; x <= 12.75; x += 0.125) {
  let previous
  for (let y = 26; y <= 31.25; y += 0.125) {
    posteriorRay.origin.set(x, y, 18.4)
    const inside = wall.raycastFirst(posteriorRay, T.FrontSide)
    const outside = wall.raycastFirst(posteriorRay, T.BackSide)
    assert(inside && inside.distance < 5.6, 'missing pulmonary artery wall at ' + [x, y])
    assert(outside && outside.distance - inside.distance > 0.1, 'thin pulmonary wall at ' + [x, y])
    if (previous !== undefined)
      assert(Math.abs(inside.distance - previous) < 0.3, 'step in pulmonary lining at ' + [x, y])
    previous = inside.distance
  }
}
// Probe the cut tissue on both sides of the pulmonary window. Inspect
// depth, not colour, so a backing surface cannot hide a missing wall.
for (const [x, y, minZ] of [
  [-10, 5, 17],
  [-9, 4, 17],
  [-6, 2, 19],
  [-5, 3, 19],
  [2, -1, 21],
  [3, 1, 21],
  [4, 3, 21],
  [5, 4, 21],
]) {
  const ray = new T.Ray(new T.Vector3(x, y, 32), new T.Vector3(0, 0, -1))
  const hit = wall.raycastFirst(ray, T.DoubleSide)
  assert(hit && hit.point.z > minZ, 'recess beside the outflow window at ' + [x, y])
}
// Look up the LV from inside the ventricle, medial to the mitral cords.
// The vestibule should sweep into the septum without an annular trench.
const eye = new T.Vector3(0.105, -0.92, 0.995).normalize()
const across = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), eye).normalize()
const up = eye.clone().cross(across)
for (const [x, y] of [[-4, 0], [-2, 4], [0, 5.5]]) {
  const origin = new T.Vector3(8, -12, 17).addScaledVector(across, x).addScaledVector(up, y)
  const ray = new T.Ray(origin.addScaledVector(eye, 40), eye.clone().negate())
  const hit = wall.raycastFirst(ray, T.DoubleSide)
  assert(hit && hit.distance < 46, 'recess around the LV outflow at ' + [x, y])
}
// Scan from the outflow centre towards the septum while stepping back
// into the LV. The entrance should flare gradually, without a projecting
// lip. The upper bound catches a missing wall or an over-cut vestibule.
const vestibule = new T.Vector3(...outflows[0].points[4])
const towardsLV = new T.Vector3(0.3, -0.8, 0.6).normalize()
const septal = new T.Vector3(-7, 3, 7).normalize()
const lateral = new T.Vector3().crossVectors(septal, towardsLV).normalize()
for (const offset of [-1, 0, 1]) {
  const ray = new T.Ray(new T.Vector3(), septal)
  let first, previous
  for (let i = -4; i <= 12; i++) {
    ray.origin.copy(vestibule).addScaledVector(lateral, offset).addScaledVector(towardsLV, i / 4)
    const hit = wall.raycastFirst(ray, T.DoubleSide)
    assert(hit && hit.distance > 3 && hit.distance < 9, 'missing or obstructed LV vestibule')
    first ??= hit.distance
    if (previous !== undefined) {
      const step = hit.distance - previous
      assert(step > 0 && step < 0.55, 'ridge or step at the LV outlet')
    }
    previous = hit.distance
  }
  assert(previous - first > 2, 'insufficient flare at the LV outlet')
}
// The cut exposes the front of the outflows. Their floors must still
// be continuous where they join the original ventricular endocardium.
// A broken floor can return a valid hit on the far side of the heart.
for (const { points, labels } of outflows) {
  const track = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
    .getPoints(900)
    .filter(({ y }) => y >= -14 && y <= 2)
  assert(track.length > 100)
  for (let dx = -1.5; dx <= 1.5; dx += 0.5) {
    const ray = new T.Ray(new T.Vector3(), new T.Vector3(0, 0, -1))
    let last
    for (const point of track) {
      ray.origin.copy(point)
      ray.origin.x += dx
      const hit = wall.raycastFirst(ray, T.DoubleSide)
      assert(hit && hit.distance > 1.5 && hit.distance < 7, labels[0] + ' missing outflow wall')
      if (last) assert(hit.point.distanceTo(last) < 0.35, labels[0] + ' step in outflow wall')
      last = hit.point
    }
  }
}
const original = depths(wall)
prepareValves(mesh)
const { position, valveMove } = mesh.attributes
prepareValves(mesh)
assert.equal(mesh.attributes.position, position)
// A separating cut may run through the leaflets, never down the cords.
// Duplicate vertices at UV seams must follow exactly the same trajectory.
// The shader multiplies this displacement by a single inlet factor, so
// equal vectors keep the seam closed at every intermediate opening too.
function checkChordae() {
  const { chord, lumen } = mesh.attributes
  const joints = new Map()
  const fans = seats.map(() => ({ moving: 0, roots: 0, seams: 0 }))
  for (let i = 0; i < count; i++) {
    const cut = lumen.getX(i) > 0.7
    if (!cut && chord.getX(i) < 32) continue
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
    const side = x > 0 ? 0 : 1
    const [cx, cy] = seats[side]
    const down = cy - y + (x - cx) * (side === 0 ? -0.045 : 0.31)
    if (cut) {
      // Allow for quantization at 1/256 mm.
      assert(down <= 6.71 && z >= (side === 0 ? 13.99 : 13.44), 'blade entered chordal fan')
    }
    if (down <= 6.71) continue
    const fan = fans[side]
    if (valveMove.getW(i) > 0) fan.moving++
    if (down > 10) fan.roots++
    const key = [x, y, z].join(',')
    const delta = new T.Vector3().fromBufferAttribute(valveMove, i)
    if (joints.has(key)) {
      assert(joints.get(key).equals(delta), 'chordal seam tears at ' + key)
      fan.seams++
    } else joints.set(key, delta)
  }
  for (const fan of fans) {
    assert(fan.moving > 1000 && fan.roots > 1000 && fan.seams > 1000, 'missing chordal fan')
  }
  console.log('Mitral / tricuspid chordal seams checked:', fans.map((fan) => fan.seams))
}
checkChordae()

// Follow the two pairs of deep mitral branches next to the aortic outlet.
// A cut through a branch can leave a closed stump with intact UV seams.
// Test actual triangle connectivity in two depth bands, excluding the wall.
function checkMitralBranches(near, far) {
  const parent = new Int32Array(count).fill(-1)
  const welded = new Map()
  for (let i = 0; i < count; i++) {
    const y = position.getY(i), z = position.getZ(i)
    if (y <= -13 || y >= -7.8 || z <= near || z >= far) continue
    const x = position.getX(i)
    const across = x + 0.645 * y // oblique axis of the bundle in the resting mesh
    if (across <= 4.3 || across >= 6.43 || Math.abs(mesh.attributes.lumen.getX(i)) >= 0.23) continue
    // Only weld UV duplicates that stay coincident during opening.
    const key = [x, y, z, valveMove.getX(i), valveMove.getY(i), valveMove.getZ(i)].join(',')
    if (!welded.has(key)) welded.set(key, i)
    parent[i] = welded.get(key)
  }
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  for (let k = 0; k < indices.length; k += 3) {
    const a = indices[k], b = indices[k + 1], c = indices[k + 2]
    if (parent[a] < 0 || parent[b] < 0 || parent[c] < 0) continue
    parent[root(a)] = root(b)
    parent[root(c)] = root(b)
  }
  const stems = new Set(), insertions = new Set()
  for (const i of welded.values()) {
    if (position.getY(i) < -12.5) stems.add(root(i))
    if (position.getY(i) > -8.2) insertions.add(root(i))
  }
  const intact = [...stems].filter((id) => insertions.has(id))
  assert(intact.length >= 2, 'interrupted mitral branches at depth ' + near + '–' + far)
}
checkMitralBranches(12, 14.2)
checkMitralBranches(14.6, 16.15)

// Leaflet IDs are baked into the mesh. Each moving body must have its
// own direction and a substantial area on the textured surface.
const leaflets = [new Map(), new Map()]
for (let i = 0; i < count; i++) {
  if (valveMove.getW(i) <= 0 || Math.abs(mesh.attributes.lumen.getX(i)) > 0.1) continue
  const side = position.getX(i) > 0 ? 0 : 1
  const id = mesh.userData.leaflet[i]
  const directions = leaflets[side]
  if (!directions.has(id)) directions.set(id, new T.Vector3())
  directions.get(id).add(new T.Vector3().fromBufferAttribute(valveMove, i))
}
for (const [i, byId] of leaflets.entries()) {
  assert.equal(byId.size, i + 2)
  const dirs = [...byId.values()]
  for (const [k, d] of dirs.entries()) {
    assert(d.length() > 2048 * 20)
    for (const other of dirs.slice(k + 1)) assert(d.angleTo(other) > 0.7)
  }
}
const bvh = new MeshBVH(mesh)
const closed = depths(bvh)
const rest = position.array.slice()
function trace(a, b) {
  const d = b.clone().sub(a)
  const length = d.length()
  return bvh.raycastFirst(new T.Ray(a, d.normalize()), T.DoubleSide, 0, length)
}
// Check the entire swept venous volume in the same rest coordinates as
// the chamber wall. Each triangle between rings lies inside the ball at
// their midpoint enlarged by half the centre spacing and the larger radius.
const { position: centers, radial, stream } = flow.children[0].geometry.attributes
let previous, previousRadius
let leftReturns = 0
for (let i = 0; i < centers.count; i++) {
  if (stream.getW(i) !== 0 || stream.getZ(i) < 0) continue
  if (i && stream.getX(i) === stream.getX(i - 1)) continue
  const center = new T.Vector3().fromBufferAttribute(centers, i)
  const radius = new T.Vector3().fromBufferAttribute(radial, i).length()
  if (stream.getX(i) === 0) leftReturns++
  else {
    const midpoint = center.clone().lerp(previous, 0.5)
    const bound = Math.max(previousRadius, radius) + center.distanceTo(previous) * 0.5
    assert(bvh.closestPointToPoint(midpoint).distance > bound, 'atrial jet reaches muscle near ' + center.toArray())
  }
  previous = center
  previousRadius = radius
}
assert.equal(leftReturns, 3)

// Follow both edges of the moving highlights around the three mouths.
// A positive z crossing means travel from the throat into the atrium.
const arrivals = new Set()
for (let i = 0; i < 1000; i++) {
  const phase = i / 1000
  flow.update(phase, cardiacCycle(phase))
  for (let k = 0; k < flow.geometry.instanceCount; k++) {
    if (style.getY(k) < 0) continue
    const a = new T.Vector3().fromBufferAttribute(head, k)
    const b = new T.Vector3().fromBufferAttribute(tail, k)
    if (Math.min(a.x, b.x) < 15 || Math.max(a.y, b.y) < 3) continue
    if (Math.max(a.y, b.y) < 15 && Math.max(a.x, b.x) < 22) continue
    assert(!trace(a, b), 'atrial highlight crosses tissue at ' + i)
    const width = style.getX(k)
    const steps = Math.max(1, Math.ceil(a.distanceTo(b) / 0.5))
    for (let j = 0; j <= steps; j++) {
      const p = a.clone().lerp(b, j / steps)
      assert(bvh.closestPointToPoint(p).distance > width + 0.25, 'atrial highlight brushes the rim at ' + i)
    }
    const upper = Math.min(a.y, b.y) > 21
    if (!upper && Math.min(a.x, b.x) < 24) continue
    const plane = upper ? 11.6 : 10.5
    if ((a.z - plane) * (b.z - plane) < 0) {
      assert(a.z > b.z, 'reversed left atrial stream at ' + i)
      arrivals.add(upper ? 'upper' : a.y > 8 ? 'middle' : 'lower')
    }
  }
}
assert.equal(arrivals.size, 3, 'missing inflow through a left atrial opening')

// Trace entire paths from inside each ventricle, through the crossing,
// past the valve and into the great vessel, with and without the cusps shut.
function checkTracts(open) {
  for (const [i, points] of paths.entries()) {
    const { center, axis } = ports[i]
    const perpendicular = axis
      .clone()
      .cross(new T.Vector3(1, 0, 0))
      .normalize()
    // Test the orifice and the annulus. When shut, a ray near the
    // edge must meet tissue too. There must be no leak around the cusps.
    for (let j = 0; j < 120; j++) {
      const radial = perpendicular.clone().applyAxisAngle(axis, (Math.PI * j) / 60)
      for (const r of open ? [2.5] : [2.5, 3.7, 4.35, 4.6]) {
        const spot = center.clone().addScaledVector(radial, r)
        const hit = trace(spot.clone().addScaledVector(axis, -2.8), spot.clone().addScaledVector(axis, 2.6))
        assert.equal(Boolean(hit), !open, 'check valve clearance at radius ' + r)
      }
      if (open) {
        const hit = trace(center, center.clone().addScaledVector(radial, 7))
        assert(hit && hit.distance > 2.5, 'missing or obstructed arterial wall')
      }
    }
    const offsets = [
      new T.Vector3(),
      ...Array.from({ length: 8 }, (_, j) => perpendicular.clone().applyAxisAngle(axis, (j * Math.PI) / 4)),
    ]
    for (const offset of offsets) {
      let before = points[0].clone().add(offset)
      const stops = []
      for (const point of points.slice(1)) {
        const after = point.clone().add(offset)
        const hit = trace(before, after)
        if (hit) stops.push(hit.point)
        before = after
      }
      if (open) assert.equal(stops.length, 0, 'tissue blocking ' + outflows[i].labels.join(' → '))
      else assert(stops.length && stops.every((p) => p.distanceTo(center) < 4), 'flow not stopped at the cusps')
    }
  }
  const septum = [outflows[0].points[6], outflows[1].points[7]].map((p) => new T.Vector3(...p))
  assert(trace(...septum) && trace(...septum.reverse()), 'wall separating the outflows is missing')
}
checkTracts(false)
for (const [phase, gate] of [
  [0.65, 1],
  [0.31, -1],
]) {
  function moveTo(amount) {
    for (let i = 0; i < position.count; i++) {
      const multiplier = Math.sign(valveMove.getW(i)) === gate ? amount / 2048 : 0
      for (let j = 0; j < 3; j++)
        position.array[i * 3 + j] = rest[i * 3 + j] + valveMove.array[i * 4 + j] * multiplier
    }
    bvh.refit()
  }
  const sides = new Set()
  // A straight tail between two points on a spline can clip a bent
  // passage. Check the segments actually emitted by the renderer.
  // Sample partial openings too. Round the current opening down
  // to the preceding 5% so we test clearance conservatively.
  for (let step = 1; step <= 20; step++) {
    if (step < 7 || (gate === 1 && step < 12)) continue
    moveTo(step / 20)
    for (let j = 0; j < 1000; j++) {
      const cycle = cardiacCycle(j / 1000)
      if (Math.floor(20 * (gate === 1 ? cycle.inlet : cycle.outlet)) !== step) continue
      flow.update(j / 1000, cycle)
      for (let k = 0; k < flow.geometry.instanceCount; k++) {
        const side = style.getY(k) < 0 ? 1 : 0
        const a = new T.Vector3().fromBufferAttribute(head, k)
        const b = new T.Vector3().fromBufferAttribute(tail, k)
        if (gate === 1) {
          const y = seats[side][1]
          if (a.y > y || b.y < y) continue
        } else {
          if (a.y < -14 || Math.abs(a.x) > 14) continue
          // Below the arterial roots only the ascending jets enter these tracts.
          if (a.y < 6 && a.y <= b.y) continue
        }
        sides.add(side)
        assert(!trace(a, b), 'flow hits a leaflet or wall at ' + j)
      }
    }
  }
  checkTracts(gate === -1)
  assert.equal(sides.size, 2)
  const delta = depths(bvh).map((value, i) => closed[i] - value)
  console.log(
    cardiacCycle(phase).stage,
    'mitral / tricuspid depth gain (mm)',
    delta.map((d) => d.toFixed(2)),
  )
  for (let i = 0; i < 2; i++) {
    assert(Math.abs(original[i] - closed[i]) < 0.005)
    assert(gate === 1 ? delta[i] > 2 : Math.abs(delta[i]) < 0.005)
  }
}
console.log('Cardiac cycle, valve geometry and flow direction passed.')
