import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { samples, createBed, bloodPaths, oxygen, wallMix } from '../src/capillary-bed.js'
import { vesselWall } from '../src/capillary-wall.js'
import { buildExchange, exchangeRadius, flowCells } from '../src/capillary-scene.js'

// Weld duplicate marching-cubes vertices to 1 nm. Every oriented edge
// must have a reversed partner, including at boundaries between tiles.
function checkSurface(geometry, kind) {
  const attr = geometry.attributes.position
  const ids = new Map(),
    balance = new Map()
  assert(attr.count > 0)
  function id(i) {
    const p = [attr.getX(i), attr.getY(i), attr.getZ(i)]
    assert(p.every(Number.isFinite))
    const key = p.map((x) => Math.round(x * 1000)).join()
    if (!ids.has(key)) ids.set(key, ids.size)
    return ids.get(key)
  }
  for (let i = 0; i < attr.count; i += 3) {
    const v = [id(i), id(i + 1), id(i + 2)]
    if (new Set(v).size < 3) continue
    for (let j = 0; j < 3; j++) {
      const a = v[j],
        b = v[(j + 1) % 3]
      const key = Math.min(a, b) * attr.count + Math.max(a, b)
      balance.set(key, (balance.get(key) || 0) + (a < b ? 1 : -1))
    }
  }
  assert.equal([...balance.values()].filter((n) => n !== 0).length, 0, kind + ' has an open wall')
}
// Compare cell vertices (including curved rims) with the same union of
// swept spheres that defines each lumen. Bin centres to keep queries local.
function checkCells(kind, bed) {
  const bins = new Map()
  const key = (x, y, z) => x * 10000 + y * 100 + z
  for (const { points } of bed.edges)
    for (const { pos, radius } of points) {
      const lo = pos.clone().subScalar(radius).divideScalar(8).floor()
      const hi = pos.clone().addScalar(radius).divideScalar(8).floor()
      for (let x = lo.x; x <= hi.x; x++)
        for (let y = lo.y; y <= hi.y; y++)
          for (let z = lo.z; z <= hi.z; z++) {
            const id = key(x, y, z)
            if (!bins.has(id)) bins.set(id, [])
            bins.get(id).push({ pos, radius })
          }
    }
  const { cells, update } = flowCells(kind, bed)
  const attr = cells.geometry.attributes.position
  const v = new Vector3()
  for (let step = 0; step < 8; step++) {
    update(step * 1.73)
    for (let i = 0; i < attr.count; i++) {
      v.fromBufferAttribute(attr, i)
      const bin = bins.get(key(Math.floor(v.x / 8), Math.floor(v.y / 8), Math.floor(v.z / 8)))
      assert(
        bin?.some((s) => v.distanceToSquared(s.pos) < s.radius * s.radius),
        kind + ' cell outside lumen',
      )
    }
  }
}

let total = 0
for (const kind of Object.keys(samples)) {
  const bed = createBed(kind)
  assert.equal(bed.roots.length, kind === 'liver' ? 2 : 1)
  const paths = bloodPaths(bed)
  for (const path of paths) {
    assert(bed.roots.includes(path[0].a))
    assert.equal(path.at(-1).b, bed.outlet)
    for (let i = 1; i < path.length; i++) assert.equal(path[i - 1].b, path[i].a)
  }
  const visited = new Set(paths.flat())
  assert(
    bed.edges.every((e) => visited.has(e)),
    kind + ' has a stagnant branch',
  )
  for (const edge of bed.edges) {
    assert(edge.length > 0 && edge.a.p <= edge.b.p)
    assert(edge.points[0].pos.distanceTo(edge.a.pos) < 1e-5)
    assert(edge.points.at(-1).pos.distanceTo(edge.b.pos) < 1e-5)
    if (kind === 'lung' && edge.a.p !== edge.b.p) {
      for (const { radius } of edge.points) assert(radius * 2 >= 5 && radius * 2 <= 8)
    }
  }
  checkCells(kind, bed)
  total += bed.edges.length
  const wall = vesselWall(kind, bed.edges)
  checkSurface(wall, kind)
  wall.dispose()
}
// Cells can finish oxygenating while the inlet wall is still blue. Check
// the route at the same six intervals used by the in-body lung fields.
assert.equal(oxygen('lung', 0), 0)
assert.equal(oxygen('lung', 1 / 3), 1)
const lungWall = Array.from({ length: 7 }, (_, i) => wallMix('lung', i / 6))
assert(lungWall[2] < 0.25 && lungWall[4] > 0.75)
assert(lungWall[3] > 0.35 && lungWall[3] < 0.65)
assert(lungWall.every((mix, i) => i === 0 || mix >= lungWall[i - 1]))
assert(oxygen('heart', 0) > oxygen('heart', 1))
assert(oxygen('kidney', 1) > 0.85)

const { update, cells, beads } = buildExchange()
const cross = new Vector3()
let clearance = Infinity,
  min = Infinity,
  max = 0
// Test the rendered, rotated and deformed surface, not just cell centres.
for (let step = 0; step < 120; step++) {
  update(step * 0.05)
  for (const cell of cells) {
    if (cell.position.x > 20 || cell.position.x < -21) continue
    cell.updateMatrix()
    const { index, attributes } = cell.geometry
    const pts = Array.from({ length: attributes.position.count }, (_, i) => {
      const p = cell.getVertexPosition(i, new Vector3()).applyMatrix4(cell.matrix)
      clearance = Math.min(clearance, exchangeRadius(p.x) - Math.hypot(p.y + 2.5, p.z))
      return p
    })
    let volume = 0
    for (let i = 0; i < index.count; i += 3)
      volume += pts[index.getX(i)].dot(cross.crossVectors(pts[index.getX(i + 1)], pts[index.getX(i + 2)])) / 6
    min = Math.min(min, volume)
    max = Math.max(max, volume)
  }
}
console.log(
  'Checked',
  total,
  'perfused branches. Exchange view minimum clearance',
  clearance.toFixed(3),
  'µm; cell volume',
  min.toFixed(2),
  max.toFixed(2),
  'µm³.',
)
assert(clearance > 0)
assert(min > 85 && max < 95 && max / min < 1.01)
update(0)
const before = beads.map(({ bead }) => bead.position.y)
update(0.001)
for (const [i, { bead, sign }] of beads.entries()) assert((before[i] - bead.position.y) * sign > 0)
