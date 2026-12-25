import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { Vasculature } from '../src/vessels.js'
import { showModel } from '../src/female.js'
import { createBed } from '../src/capillary-bed.js'
import { pulmonaryGeometry } from '../src/pulmonary.js'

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
const group = new T.Group()
assembly.attach(group)
const network = new Vasculature(group, assembly.fit)
await assembly.detail('lung', () => {})
const buffer = readFileSync('public/models/pulmonary.bin')
const data = new Int16Array(buffer.buffer, buffer.byteOffset, buffer.length / 2)
assert.equal(data.length % 12, 0)
const starts = new Map(),
  ends = new Map(),
  startRank = new Map(),
  endRank = new Map()
let detailed = 0
const key = (i) => data.slice(i, i + 4).join()
for (let i = 0; i < data.length; i += 12) {
  assert(data[i + 3] < data[i + 7], 'Non-forward edge at ' + i / 12)
  assert(data[i] * data[i + 4] > 0, 'Midline crossing')
  const rank = data[i + 9]
  if (rank < 0 && data[i + 3] >= 0 && data[i + 7] <= 12000) detailed++
  assert(data[i + 10] > 0 && data[i + 11] > 0, 'Missing artery or vein phase')
  startRank.set(key(i), Math.min(startRank.get(key(i)) ?? Infinity, rank))
  endRank.set(key(i + 4), Math.min(endRank.get(key(i + 4)) ?? Infinity, rank))
  starts.set(key(i), i / 12)
  ends.set(key(i + 4), i / 12)
}
// No zoom threshold may expose a branch without its continuation.
for (const [point, rank] of startRank) {
  if (endRank.has(point)) assert.equal(rank, endRank.get(point))
  else assert(rank <= 0)
}
assert.equal(detailed, createBed('lung').edges.length)
// Progress is strictly increasing. With no internal sources or sinks,
// every segment belongs to a path from a pulmonary artery to a vein.
const roots = [...starts].filter(([point]) => !ends.has(point)).map(([, i]) => i)
const drains = [...ends].filter(([point]) => !starts.has(point)).map(([, i]) => i)
const vec = () => new T.Vector3()
let errors = 0,
  gap = 0
for (const female of [false, true]) {
  const geometry = pulmonaryGeometry(data, female)
  const { start, finish, startShift, finishShift } = geometry.attributes
  for (const [type, samples, attr, shift] of [
    ['P', roots, start, startShift],
    ['R', drains, finish, finishShift],
  ]) {
    const { mesh, spans } = network.batches.get(type + ':lung')
    showModel(mesh, female)
    assert.equal(samples.length, spans.length)
    const { position, inspiration, route } = mesh.geometry.attributes
    const unmatched = new Set(samples)
    for (const { end, sides } of spans) {
      const base = vec(),
        offset = vec()
      for (let k = end - 4 * sides; k < end - 3 * sides; k++) {
        base.add(vec().fromBufferAttribute(position, k))
        offset.add(vec().fromBufferAttribute(inspiration, k))
      }
      const sample = [...unmatched].find(
        (j) => vec().fromBufferAttribute(attr, j).multiplyScalar(sides).distanceTo(base) < sides * 0.05,
      )
      assert(unmatched.delete(sample), 'A branch does not meet a registered vessel ring')
      const arterial = type === 'P'
      const { radii, branch } = geometry.attributes
      const arc = arterial ? branch.getY(sample) : branch.getZ(sample)
      const radius = arterial ? radii.getX(sample) : radii.getY(sample)
      assert(Math.abs(arc - route.getX(end - 4 * sides)) < 0.01, 'Flow phase mismatch')
      assert(Math.abs(radius - route.getY(end - 4 * sides)) < 0.002, 'Calibre mismatch')
      for (const f of [-0.84, 0, 0.16]) {
        const point = base.clone().addScaledVector(offset, f).divideScalar(sides)
        const actual = vec()
          .fromBufferAttribute(attr, sample)
          .addScaledVector(vec().fromBufferAttribute(shift, sample), f)
        gap = Math.max(gap, actual.distanceTo(point))
      }
    }
  }
  for (const organ of [assembly.parts.get('lung')[0], assembly.full[0]]) {
    showModel(organ, female, true)
    const g = organ.geometry
    const { position, inspiration } = g.attributes
    const shell = new T.BufferGeometry()
    const points = position.clone()
    shell.setAttribute('position', points)
    shell.setIndex(new T.BufferAttribute(g.index.array.slice(0, g.userData.primaryCount), 1))
    const tree = new MeshBVH(shell)
    const a = vec(),
      b = vec(),
      delta = vec(),
      ray = new T.Ray()
    for (const f of [-0.84, 0, 0.16]) {
      for (let i = 0; i < position.count; i++) {
        a.fromBufferAttribute(position, i)
          .addScaledVector(delta.fromBufferAttribute(inspiration, i), f)
          .applyMatrix4(organ.matrix)
        points.setXYZ(i, a.x, a.y, a.z)
      }
      tree.refit()
      let count = 0
      for (const index of roots) {
        ray.origin
          .fromBufferAttribute(start, index)
          .addScaledVector(delta.fromBufferAttribute(startShift, index), f)
        ray.direction.set(0.082, 0.073, 1).normalize()
        const hit = tree.raycastFirst(ray, T.DoubleSide)
        assert(hit && hit.face.normal.dot(ray.direction) > 0, 'Exterior root')
      }
      // A connected run beginning inside can only escape through a face.
      for (let i = 0; i < start.count; i++) {
        a.fromBufferAttribute(start, i).addScaledVector(delta.fromBufferAttribute(startShift, i), f)
        b.fromBufferAttribute(finish, i).addScaledVector(delta.fromBufferAttribute(finishShift, i), f)
        ray.origin.copy(a)
        ray.direction.subVectors(b, a).normalize()
        if (tree.raycastFirst(ray, T.DoubleSide, 0, a.distanceTo(b))) {
          if (count < 5) console.log('crossing', i, a.toArray(), b.toArray())
          count++
        }
      }
      errors += count
      console.log(female ? 'female' : 'male', position.count, f, 'crossings', count)
    }
  }
}
console.log(data.length / 12, 'directed segments, max junction gap', gap, 'mm')
assert(gap < 0.05)
assert.equal(errors, 0)
