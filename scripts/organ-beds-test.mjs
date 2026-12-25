import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { readBeds, bedGeometry } from '../src/organ-beds.js'
import { perfusion, inflow } from '../src/perfusion.js'
import { sexFor, showModel } from '../src/female.js'
import { sources, terminals } from './organ-source.mjs'

const raw = readFileSync('public/models/organ-beds.bin')
const data = readBeds(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
assert.deepEqual(new Set(Object.keys(data)), new Set(Object.keys(perfusion).filter((id) => id !== 'lung')))
const { vessels } = await sources()
const femaleTips = {}
for (const { mesh } of vessels.batches.values()) showModel(mesh, true)
for (const id of Object.keys(data)) femaleTips[id] = terminals(id, vessels)
for (const { mesh } of vessels.batches.values()) showModel(mesh, false)
let total = 0,
  fields = 0,
  connections = 0,
  maxGap = 0
for (const [id, entry] of Object.entries(data)) {
  const { count, segments, nodes, stride, edges } = entry
  const progress = (i) => nodes[i * stride + 3]
  const firstIn = new Uint16Array(count).fill(65535),
    firstOut = firstIn.slice()
  const indegree = new Uint16Array(count),
    successors = Array.from({ length: count }, () => [])
  let last = -1
  for (let i = 0; i < segments; i++) {
    const a = edges[3 * i],
      b = edges[3 * i + 1],
      rank = edges[3 * i + 2] & 32767
    assert(a < count && b < count && a !== b, id)
    assert(rank >= last, id + ' rank order')
    last = rank
    firstIn[b] = Math.min(firstIn[b], rank)
    firstOut[a] = Math.min(firstOut[a], rank)
    indegree[b]++
    successors[a].push(b)
    assert(progress(a) <= progress(b), id + ' reversed flow')
    if (edges[3 * i + 2] & 32768) assert(id === 'liver' && progress(b) <= 0)
  }
  const tips = terminals(id, vessels)
  const queue = [],
    linked = new Set(),
    endpoints = new Map()
  for (let i = 0; i < count; i++) {
    const p = progress(i)
    if (!indegree[i]) queue.push(i)
    if (!indegree[i] || !successors[i].length) {
      assert.equal(p, indegree[i] ? 24000 : -12000, id + ' floating endpoint')
      const pos = new T.Vector3().fromArray(nodes, i * stride).divideScalar(64)
      if (id !== 'heart') pos.y += 1240
      const match = tips.find((t) => inflow(t.type, id) === p < 0 && t.p.distanceTo(pos) < 0.015)
      assert(match, id + ' missing registered connection at ' + pos.toArray())
      maxGap = Math.max(maxGap, match.p.distanceTo(pos))
      linked.add(match)
      endpoints.set(i, tips.indexOf(match))
    } else {
      assert.equal(firstIn[i], firstOut[i], id + ' path vanishes at partial zoom')
      if (p === 0) {
        fields++
        assert.equal(indegree[i], id === 'liver' ? 2 : 1, id + ' inlet count')
      }
    }
    if (['kidney', 'adrenal', 'ureter', 'ovary', 'eyes'].includes(id)) {
      for (const b of successors[i]) assert(nodes[i * stride] * nodes[b * stride] > 0, id + ' crossed sides')
    }
  }
  for (const tip of tips) {
    // The thoracic segmental branch at T-level ends far from the cord.
    if (id === 'spinal' && tip.type === 'A' && tip.p.y < 1300) {
      assert(!linked.has(tip))
    } else if (!tip.optional) assert(linked.has(tip), id + ' unconnected branch ' + tip.p.toArray())
  }
  connections += linked.size
  for (const i of queue) for (const j of successors[i]) if (--indegree[j] === 0) queue.push(j)
  assert.equal(queue.length, count, id + ' cyclic path')
  for (const female of [false, true]) {
    if (sexFor(id) && sexFor(id) !== (female ? 'female' : 'male')) continue
    const g = bedGeometry(entry, female)
    assert.equal(g.instanceCount, segments)
    for (const a of Object.values(g.attributes)) assert(a.array.every(Number.isFinite), id)
    for (const [j, key] of ['start', 'finish'].entries()) {
      const attr = g.attributes[key]
      for (let i = 0; i < segments; i++) {
        const n = edges[i * 3 + j]
        assert.equal(Math.round(attr.getW(i) * 12000), progress(n))
        assert(g.attributes.radii.getComponent(i, j) > 0)
        if (endpoints.has(n)) {
          const tip = (female ? femaleTips[id] : tips)[endpoints.get(n)]
          const position = new T.Vector3().fromBufferAttribute(attr, i)
          const shift = new T.Vector3()
          if (entry.breath) shift.fromBufferAttribute(g.attributes[key + 'Shift'], i)
          for (const f of [-0.84, 0, 0.16]) {
            const gap = position
              .clone()
              .addScaledVector(shift, f)
              .distanceTo(tip.p.clone().addScaledVector(tip.breath, f))
            assert(gap < tip.radius * 0.5, id + ' displaced terminal ' + gap)
            maxGap = Math.max(gap, maxGap)
          }
        }
      }
    }
    g.dispose()
  }
  total += segments
}
console.log(
  Object.keys(data).length,
  'organs,',
  total,
  'segments,',
  fields,
  'fields,',
  connections,
  'registered connections, max gap',
  maxGap.toFixed(4),
  'mm',
)
