import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { readBeds, bedGeometry } from '../src/organ-beds.js'
import { perfusion, inflow } from '../src/perfusion.js'
import { sexFor, showModel } from '../src/female.js'
import { regionalBeds } from '../src/regional-beds.js'
import { sources, terminals, coronaryTracks } from './organ-source.mjs'

const raw = readFileSync('public/models/organ-beds.bin')
const data = readBeds(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
assert.deepEqual(
  new Set(Object.keys(data)),
  new Set([...Object.keys(perfusion).filter((id) => id !== 'lung'), ...Object.keys(regionalBeds)]),
)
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
  const taps = terminals(id, vessels)
  const tips =
    id === 'heart'
      ? coronaryTracks.map((track) => ({
          ...taps[track.find(Number.isInteger)],
          p: new T.Vector3(...track[0]),
        }))
      : taps
  if (id === 'heart')
    for (const tap of taps) {
      let joined = false
      for (let i = 0; i < count; i++) {
        if (indegree[i] + successors[i].length < 2) continue
        if (
          new T.Vector3()
            .fromArray(nodes, i * stride)
            .divideScalar(64)
            .distanceTo(tap.p) < 0.015
        ) {
          const branch = tap.type === 'A' ? successors[i].some((j) => progress(j) > -12000) : indegree[i] > 0
          if (branch) joined = true
        }
      }
      assert(joined, 'disconnected coronary tap ' + tap.p.toArray())
    }
  const queue = [],
    linked = new Set(),
    endpoints = new Map()
  for (let i = 0; i < count; i++) {
    const p = progress(i)
    if (!indegree[i]) queue.push(i)
    if (!indegree[i] || !successors[i].length) {
      assert.equal(p, indegree[i] ? 24000 : -12000, id + ' floating endpoint')
      const pos = new T.Vector3().fromArray(nodes, i * stride).divideScalar(64)
      pos.y += entry.origin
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
    if (['kidney', 'adrenal', 'ureter', 'ovary', 'eyes', 'arm', 'leg', 'chestWall'].includes(id)) {
      for (const b of successors[i]) assert(nodes[i * stride] * nodes[b * stride] > 0, id + ' crossed sides')
    }
  }
  for (const tip of tips) {
    if (!tip.optional) assert(linked.has(tip), id + ' unconnected branch ' + tip.p.toArray())
  }
  connections += linked.size
  // A small cutaneous loop can curve across the midline. Track its actual
  // feeding side through every fork and verify it returns to that same side.
  const pitch = regionalBeds[id]?.pitch
  const sides = pitch && new Int8Array(count)
  for (const i of queue) {
    if (sides) {
      const x = nodes[i * stride] / 64
      if (sides[i] === 0) sides[i] = Math.sign(x)
      assert(sides[i] * x > -pitch / 2, id + ' crossed into the opposite territory')
      if (!successors[i].length) assert(sides[i] * x > 0, id + ' contralateral drainage')
    }
    for (const j of successors[i]) {
      if (sides) {
        assert(!sides[j] || sides[j] === sides[i], id + ' mixed feeding territories')
        sides[j] = sides[i]
      }
      if (--indegree[j] === 0) queue.push(j)
    }
  }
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
          const tip = (female && id !== 'heart' ? femaleTips[id] : tips)[endpoints.get(n)]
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
  'systemic territories,',
  total,
  'segments,',
  fields,
  'fields,',
  connections,
  'registered connections, max gap',
  maxGap.toFixed(4),
  'mm',
)
