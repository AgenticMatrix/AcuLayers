// Geometric regression on the exported centre lines in the resting atlas.
// Exclude the parts where a feeding or collecting vessel enters the organ.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { readBeds, bedGeometry } from '../src/organ-beds.js'
import { femalePoint, sexFor } from '../src/female.js'
import { regionalBeds } from '../src/regional-beds.js'
import { sources, surface } from './organ-source.mjs'
import { envelope, limbBoundary, chestBoundary } from './bed-space.mjs'

const { meshes, vessels } = await sources()
const raw = readFileSync('public/models/organ-beds.bin')
const data = readBeds(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
const a = new T.Vector3(),
  b = a.clone(),
  mid = a.clone()
const failures = []
let checked = 0
// These are regression floors for this atlas, not normal clinical values.
const depthFloor = {
  brain: 12,
  heart: 4,
  liver: 12,
  kidney: 6,
  pancreas: 4,
  spleen: 6,
  adrenal: 2,
  tongue: 3,
  thyroid: 2,
  hindbrain: 5,
  prostate: 2,
}
for (const [id, entry] of Object.entries(data)) {
  if (regionalBeds[id]) continue
  const groups = surface(id, meshes(id))
  for (const female of [false, true]) {
    if (sexFor(id) && sexFor(id) !== (female ? 'female' : 'male')) continue
    if (female && id !== 'heart') for (const group of groups) for (const node of group) femalePoint(node.p)
    const bounds = envelope(groups)
    const { start, finish } = bedGeometry(entry, female).attributes
    const distances = []
    let crossings = 0
    for (let i = 0; i < start.count; i++) {
      if (start.getW(i) < 0 || finish.getW(i) > 1) continue
      a.fromBufferAttribute(start, i)
      b.fromBufferAttribute(finish, i)
      if (bounds.intersects(a, b)) crossings++
      distances.push(bounds.clearance(mid.lerpVectors(a, b, 0.5)))
    }
    checked += distances.length
    distances.sort((a, b) => a - b)
    const p95 = distances[Math.floor(distances.length * 0.95)]
    if (crossings || !(p95 > (depthFloor[id] ?? 0))) failures.push({ id, female, crossings, p95 })
  }
}
const bounds = await limbBoundary()
for (const id of Object.keys(regionalBeds)) {
  const { start, finish } = bedGeometry(data[id], false).attributes
  const regionBounds = id === 'chestWall' ? chestBoundary(bounds, meshes) : bounds
  const counts = Array(6).fill(0)
  const seen = new Set()
  let crossings = 0
  for (let i = 0; i < start.count; i++) {
    a.fromBufferAttribute(start, i)
    b.fromBufferAttribute(finish, i)
    if (!regionBounds.clear(a, b)) crossings++
    if (start.getW(i) !== 0 || seen.has(data[id].edges[i * 3])) continue
    seen.add(data[id].edges[i * 3])
    // Test both sides and three height bands of each regional bed.
    const limits = regionalBeds[id].levels
    const region = limits
      ? Number(a.y > limits[0]) + Number(a.y > limits[1])
      : id === 'chestWall'
        ? a.y < 1240
          ? 0
          : a.y < 1320
            ? 1
            : 2
        : id === 'arm'
          ? a.y < 890
            ? 2
            : a.y < 1100
              ? 1
              : 0
          : a.y < 100
            ? 2
            : a.y < 450
              ? 1
              : 0
    counts[region + (a.x > 0 ? 3 : 0)]++
  }
  console.log(id, 'fields by region', counts)
  if (crossings || Math.min(...counts) < 20) failures.push({ id, crossings, counts })
  checked += start.count
}
// Check rings on the new thoracic radicular branch, not only its centreline.
for (const { spans, mesh, type } of vessels.batches.values()) {
  if (type !== 'A') continue
  const { position } = mesh.geometry.attributes
  for (const { path, first, end, sides } of spans) {
    if (path.region !== 'spinal' || path.points.at(-1)[1] >= 1300) continue
    for (let i = first; i < end; i += sides) {
      mid.set(0, 0, 0)
      for (let k = 0; k < sides; k++) mid.add(a.fromBufferAttribute(position, i + k))
      mid.divideScalar(sides)
      for (let k = 0; k < sides; k++)
        assert(bounds.clear(mid, a.fromBufferAttribute(position, i + k)), 'radicular branch through bone')
    }
  }
}
console.log('Resting tissue and regional checks:', checked, 'segments')
assert.deepEqual(failures, [])
