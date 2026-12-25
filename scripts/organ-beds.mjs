// Generate connected, representative microcirculation on the fitted anatomy.
// Graph distances follow the triangulation, never a shortcut from one fold
// of the bowel, or one side of a paired organ, to another.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import * as T from 'three'
import { perfusion } from '../src/perfusion.js'
import { regionalBeds } from '../src/regional-beds.js'
import {
  subcutaneous,
  chestBoundary,
  interior,
  limbBoundary,
  limbGroups,
  solid,
  wallGroup,
  envelope,
} from './bed-space.mjs'
import { anastomose, refineTrees } from './branching.mjs'
import { exchange } from './exchange-fields.mjs'
import { sources, surface, terminals, coronaryTracks, coronaryBranches } from './organ-source.mjs'

const vec = (...a) => new T.Vector3(...a)
const { lerp } = T.MathUtils
const unit = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647
// Minimum spacing between displayed fields in atlas mm, not vessel calibre.
const pitch = {
  chestWall: 10,
  arm: 10,
  leg: 12,
  brain: 10,
  heart: 5,
  liver: 9,
  stomach: 7,
  kidney: 6,
  pancreas: 5,
  spleen: 6,
  bowel: 10,
  colon: 10,
  gall: 4,
  bladder: 5,
  trachea: 6,
  diaphragm: 11,
  food: 5,
  tongue: 4,
  ureter: 4,
  hindbrain: 6,
  spinal: 5,
  eyes: 2.8,
  thyroid: 3,
  pituitary: 1.35,
  adrenal: 3.5,
  thymus: 4,
  uterus: 4,
  ovary: 2.5,
  prostate: 2.8,
}
const components = {
  kidney: 2,
  eyes: 2,
  ovary: 2,
  adrenal: 2,
  thyroid: 2,
  ureter: 2,
  hindbrain: 2,
  pituitary: 2,
  uterus: 4,
  prostate: 2,
  thymus: 2,
  colon: 4,
  bowel: 54,
}
function usable(id, p) {
  if (id === 'heart') return p.y < 2 && !(p.x < -8 && p.y < -30 && (p.z < -5 || (p.y < -44 && p.z < 6)))
  if (id === 'eyes') return p.z < 44
  return true
}
// Multiple sources propagate along the edges. Each track retains its own
// arterial, portal or venous predecessor and the actual terminal ring.
function route(id, group, tips, channel, random, maxEntry) {
  const queue = []
  for (const tip of tips) {
    let best = maxEntry ** 2,
      origin
    for (const v of group) {
      const d = v.p.distanceToSquared(tip.p)
      if (d < best && !v[channel]) {
        if (id === 'kidney' && v.depth > 6.5) continue
        if (group.limb && !group.limb.clear(tip.p, v.p)) continue
        best = d
        origin = v
      }
    }
    if (!origin || best > maxEntry ** 2) continue
    const cost = 0
    origin[channel] = { tip, cost }
    queue.push(origin)
  }
  if (!queue.length) return false
  // Perturb the two trees independently so they do not trace the same edges.
  const weight = new Map()
  for (const node of group) {
    // Pial and coronary routes run superficially before penetrating;
    // interlobar renal vessels approach the cortex from the sinus.
    let factor = 1
    if (id === 'brain' || id === 'heart') factor += Math.min(2, node.depth / 7)
    if (id === 'kidney' && node.depth < 4) factor += 0.85
    weight.set(node, factor * (0.86 + random() * 0.29))
  }
  // First assign drainage territories, then make it cheaper to extend
  // existing trunks than to fan hundreds of long independent rays out
  // from a single ring. Positive costs preserve acyclic backtracking.
  const roots = queue.length
  const delta = vec(),
    incoming = vec()
  for (let pass = 0; pass < 3; pass++) {
    if (pass) {
      queue.length = roots
      for (const node of group) {
        const branch = node[channel]
        if (!branch?.prev) continue
        for (let p = node; p[channel].prev; p = p[channel].prev) p[channel].load = (p[channel].load || 0) + 1
      }
      for (const node of group) {
        const branch = node[channel]
        if (!branch?.prev) continue
        node.preferred = branch.prev
        node.discount = 0.17 + 0.83 / Math.pow(branch.load, 0.54)
        node[channel] = null
      }
    }
    for (let i = 0; i < queue.length; i++) {
      const node = queue[i],
        state = node[channel]
      if (state.prev) incoming.subVectors(node.p, state.prev.p).normalize()
      for (const v of node.neighbors) {
        if (v[channel]?.cost <= state.cost) continue
        const d = delta.subVectors(v.p, node.p).length()
        const turn = state.prev ? 1 - incoming.dot(delta) / d : 0
        const trunk = pass && v.preferred === node ? v.discount : 1
        const cost = state.cost + d * weight.get(v) * (node.bends?.has(v) ? 40 : trunk + 0.43 * turn)
        if (cost >= (v[channel]?.cost ?? Infinity)) continue
        v[channel] = { tip: state.tip, prev: node, cost }
        queue.push(v)
      }
    }
  }
  return true
}

function place(id, group, tips, random) {
  const step = regionalBeds[id]?.pitch ?? pitch[id]
  const reach =
    regionalBeds[id]?.reach ??
    ({
      chestWall: 34,
      brain: 28,
      bowel: 27,
      colon: 24,
      spinal: 12,
      uterus: 19,
      eyes: 12,
      kidney: 21,
      thymus: 18,
      ovary: 9,
    }[id] ||
      23)
  const channels = id === 'liver' ? ['A', 'H', 'V'] : ['A', 'V']
  for (const c of channels) {
    const candidates = tips.filter((t) => (t.type === 'H' && id !== 'liver' ? 'V' : t.type) === c)
    if (!route(id, group, candidates, c, random, reach)) return []
  }
  const nodes = group.filter(
    (a) => usable(id, a.p) && a.normal.lengthSq() > 0.9 && channels.every((c) => a[c]),
  )
  for (let i = nodes.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[nodes[i], nodes[j]] = [nodes[j], nodes[i]]
  }
  // Retain the roots of every tree at all levels of detail.
  nodes.sort((a, b) => Number(channels.some((c) => !b[c].prev)) - Number(channels.some((c) => !a[c].prev)))
  const sites = []
  const limit =
    {
      chestWall: 320,
      arm: 2040,
      leg: 2880,
      liver: 700,
      brain: 900,
      heart: 540,
      kidney: 300,
      hindbrain: 220,
      thyroid: 150,
      pancreas: 455,
      spleen: 315,
      pituitary: 72,
      adrenal: 118,
      thymus: 65,
      ovary: 95,
      prostate: 118,
      tongue: 240,
    }[id] ?? Infinity
  for (const node of nodes) {
    if (sites.length >= limit) break
    if (node.usable === false && channels.every((c) => node[c].prev)) continue
    const spacing = node.distal ? (id === 'arm' ? 5.8 : 7.4) : step
    if (
      channels.every((c) => node[c].prev) &&
      (sites.some((s) => s.node.p.distanceToSquared(node.p) < spacing ** 2) ||
        (id === 'kidney' && node.depth > 6.5) ||
        (id === 'brain' && node.depth > 11 && random() < 0.56))
    )
      continue
    const rank = channels.some((c) => !node[c].prev) ? 0 : random()
    for (const c of channels) {
      // Mark the entire supply and return route with the minimum display rank
      // of its downstream fields. Count descendants to taper shared branches.
      for (let a = node; a; a = a[c].prev) {
        const r = a[c]
        r.rank = Math.min(rank, r.rank ?? 1)
        r.count = (r.count || 0) + 1
      }
    }
    sites.push({ node, rank })
  }
  return sites
}
function bake(id, meshes, tips, bounds) {
  const random = unit(389 + ids.indexOf(id))
  const jitter = (r) => (random() * 2 - 1) * r
  let groups
  if (regionalBeds[id]) {
    groups = regionalBeds[id].levels
      ? subcutaneous(id, bounds, random, regionalBeds[id].step)
      : limbGroups(id, bounds, random)
  } else {
    groups = surface(id, meshes)
    bounds = envelope(groups, id !== 'heart' && id !== 'prostate')
    groups = groups.slice(0, components[id] || 1)
    groups = groups.map((g) => (solid[id] ? interior(id, g, random) : wallGroup(id, g, bounds)))
    if (solid[id]) {
      for (const g of groups)
        for (const node of g) {
          node.free = bounds.clearance(node.p)
          node.usable = node.free > 0.27 * node.spacing
        }
    }
  }
  // Continue the lower mesenteric fan behind the pelvic ileal loops. Only
  // use these arcades for loops without a closer existing mesenteric ring.
  if (id === 'bowel') {
    const rings = tips.slice()
    for (const type of ['A', 'H'])
      for (const [x, y, z] of [
        [-40, 923, 37],
        [-14, 927, 29],
        [9, 931, 30],
        [51, 936, 40],
      ]) {
        const p = vec(x + (type === 'A' ? 0 : 3), y, z + (type === 'A' ? 3 : 0))
        const root = rings
          .filter((t) => t.type === type)
          .reduce((a, b) => (a.p.distanceTo(p) < b.p.distanceTo(p) ? a : b))
        tips.push({ ...root, p, optional: true, root })
      }
  }
  // Assign a tip to its own surface component. A disconnected coil
  // can take a short side branch from the closest mesenteric ring.
  for (const tip of tips) {
    if (regionalBeds[id]) continue
    tip.distance = groups.map((g) => g.reduce((d, n) => Math.min(d, tip.p.distanceTo(n.p)), Infinity))
    tip.nearest = tip.distance.indexOf(Math.min(...tip.distance))
  }
  const sites = groups.flatMap((g, i) => {
    if (regionalBeds[id]) {
      if (!g.length) return []
      const local = tips.filter((t) => t.p.x * g[0].p.x > 0 && (id !== 'arm' || Math.abs(t.p.x) > 157))
      return place(id, g, local, random)
    }
    const local = tips.filter((t) => t.nearest === i && !t.optional)
    for (const arterial of [true, false]) {
      const match = (t) => (t.type === 'A') === arterial
      if (!local.some(match)) {
        const options = tips.filter(match)
        local.push(options.reduce((a, b) => (a.distance[i] < b.distance[i] ? a : b)))
      }
    }
    return place(id, g, local, random)
  })
  assert(sites.length, 'No sites at ' + id)
  const nodes = [],
    edges = []
  const heart = id === 'heart'
  const step = regionalBeds[id]?.pitch ?? pitch[id]
  const width = Math.min(1, step / 5)
  function add(p, at, r, progress, delay) {
    const index = nodes.length
    nodes.push({ p, at, r, progress, delay })
    return index
  }
  function link(a, b, rank, portal = false) {
    edges.push({ a, b, rank, portal })
  }
  // Continue the cardiac branches along the same moving coronary
  // grooves. Share each branch vertex rather than overlaying a line.
  if (heart) {
    for (const track of [...coronaryTracks, ...coronaryBranches]) {
      const first = tips[track.find(Number.isInteger)]
      const venous = first.type === 'V'
      const side = Number.isInteger(track[0])
      let prev,
        arc = 0
      for (const [i, point] of track.entries()) {
        const fork = Number.isInteger(point) ? tips[point] : null
        if (side && i === 0) {
          prev = fork.index
          arc = Math.abs(nodes[prev].delay[0]) * 92
          continue
        }
        const p = fork ? fork.p : vec(...point)
        if (prev != null) arc += nodes[prev].p.distanceTo(p)
        const phase = (venous ? -arc : arc) / 92
        const radius = lerp(side ? 0.86 : venous ? 1.47 : 1.52, side ? 0.26 : 0.58, i / (track.length - 1))
        const index = add(p, first, radius, venous ? 2 : -1, [phase, phase])
        if (fork) fork.index = index
        if (prev != null) link(venous ? index : prev, venous ? prev : index, 0)
        prev = index
      }
    }
  }
  // Follow the signed wave at the registered ring, in both normal and
  // supply tracing mode. Flow along a vein runs towards its root.
  function stem(node, c) {
    const state = node[c],
      { tip, prev, rank, count } = state
    if (state.index != null) return state.index
    const drain = c === 'V',
      sign = drain ? -1 : 1
    if (tip.index == null) {
      const phase = heart ? [0, (-sign * tip.p.y) / 23] : [tip.arc / tip.period, tip.arc / 55]
      tip.index = add(
        tip.root?.p || tip.p,
        tip,
        Math.min(1.14, tip.radius * (tip.optional ? (id === 'chestWall' ? 0.66 : 0.4) : 1)),
        drain ? 2 : -1,
        phase,
      )
    }
    let parent = prev ? stem(prev, c) : tip.index
    if (!prev && tip.root) {
      if (!tip.arcade) {
        tip.arcade = []
        const from = tip.root.p
        const d = from.distanceTo(tip.p)
        const steps = Math.ceil(d / 4)
        for (let i = 1; i <= steps; i++) {
          const t = i / steps
          const p = from.clone().lerp(tip.p, t)
          p.z -= Math.sin(Math.PI * t) * 4
          const delay = nodes[tip.index].delay.map((v, j) => v + (sign * d * t) / (j ? 55 : tip.period))
          const fork = add(
            p,
            tip,
            lerp(nodes[tip.index].r, 0.18, t),
            drain ? 2 - 0.08 * t : -1 + 0.08 * t,
            delay,
          )
          link(drain ? fork : parent, drain ? parent : fork, rank)
          tip.arcade.push(edges.at(-1))
          parent = fork
        }
        tip.end = parent
      }
      for (const edge of tip.arcade) edge.rank = Math.min(edge.rank, rank)
      parent = tip.end
    }
    const base = nodes[parent]
    const dir = vec().subVectors(node.p, base.p).normalize()
    const side = vec().crossVectors(dir, node.normal)
    const inset = node.depth ? 0 : (c === 'A' ? 0.24 : 0.35) * node.wall
    const p = node.p
      .clone()
      .addScaledVector(node.normal, -inset)
      .addScaledVector(
        side,
        node.depth ? jitter(0.2) * Math.min(node.depth, node.spacing) : jitter(0.13) * node.wall,
      )
    // Separate inflow and outflow even when the two trees
    // share a lattice edge. Check both the trunk and the next fork.
    if (regionalBeds[id]) {
      const axis = vec().crossVectors(node.normal, node.axis).normalize()
      p.copy(node.p).addScaledVector(axis, sign * Math.min(0.72, node.depth * 0.22))
      if (
        !bounds.clear(base.p, p) ||
        [...node.neighbors].some((b) => b[c]?.prev === node && b[c].count && !bounds.clear(p, b.p))
      )
        p.copy(node.p)
    }
    if (!node.depth && (!bounds.clear(p, node.center) || (prev && !bounds.clear(base.p, p))))
      p.copy(node.center)
    const start = base.p.distanceTo(p)
    const growth = id === 'chestWall' ? 1.7 : regionalBeds[id] ? 1.39 : 1.16
    const r = Math.min(base.r, width * growth * ((drain ? 0.101 : 0.093) * Math.pow(count, 0.385) + 0.019))
    const delay = base.delay.map((phase, i) => phase + (sign * start) / (i ? 55 : tip.period))
    const progress = (drain ? 1 : 0) - sign * Math.max(0.02, Math.min(0.95, (r / 1.22) * 0.9))
    state.index = add(p, node, r, progress, delay)
    link(drain ? state.index : parent, drain ? parent : state.index, rank, c === 'H')
    return state.index
  }
  const fields = []
  for (const { node, rank } of sites) {
    const input = stem(node, 'A'),
      output = stem(node, 'V')
    const portal = id === 'liver' ? stem(node, 'H') : null
    const start = nodes[input].delay.map((t) => t + 0.08)
    const end = nodes[output].delay.map((t, i) => t - 0.08 + Math.ceil(start[i] + 0.52 - (t - 0.08)))
    const firstNode = nodes.length,
      firstEdge = edges.length
    exchange(
      id,
      node,
      step,
      jitter,
      (p, t, r) =>
        add(
          p,
          node,
          r * width,
          t,
          start.map((v, i) => lerp(v, end[i], t)),
        ),
      (a, b) => link(a, b, rank),
      input,
      output,
      portal,
      (first) => link(portal, first, rank, true),
    )
    if (
      regionalBeds[id] ||
      ['heart', 'brain', 'tongue', 'hindbrain', 'liver', 'pancreas', 'thyroid', 'prostate'].includes(id)
    ) {
      const port = (t) => {
        let best = firstNode
        for (let i = firstNode; i < nodes.length; i++)
          if (Math.abs(nodes[i].progress - t) < Math.abs(nodes[best].progress - t)) best = i
        return best
      }
      fields.push({ node, rank, channels: 0, early: port(0.205), late: port(0.795) })
    }
    // Reduce only the local patch at a bend, preserving every strand
    // and its junctions. Do this before smoothing the larger feeders.
    const pivot = node.center ?? node.p
    const check = () => {
      for (let i = firstEdge; i < edges.length; i++) {
        const { a, b } = edges[i]
        if (a < firstNode || b < firstNode) continue
        if (!bounds.clear(nodes[a].p, nodes[b].p)) return false
      }
      for (let i = firstNode; i < nodes.length; i++) if (!bounds.clear(pivot, nodes[i].p)) return false
      return true
    }
    if (!regionalBeds[id] || regionalBeds[id].levels) {
      for (let j = 0; j < 22 && !check(); j++)
        for (let i = firstNode; i < nodes.length; i++) nodes[i].p.lerp(pivot, 0.23)
    }
  }
  refineTrees(nodes, edges, bounds, step, add)
  anastomose(fields, nodes, bounds, step, random, add, link)
  const ys = nodes.map((n) => n.p.y)
  const coverage = tips.filter((t) => (regionalBeds[id] || !t.optional) && t.index != null).length
  console.log(
    id,
    sites.length,
    'fields',
    edges.length,
    'segments',
    coverage + '/' + tips.filter((t) => regionalBeds[id] || !t.optional).length,
    'tips',
    'range',
    Math.round(ys.reduce((a, b) => Math.min(a, b))),
    Math.round(ys.reduce((a, b) => Math.max(a, b))),
  )
  edges.sort((a, b) => a.rank - b.rank)
  return { nodes, edges }
}

// Each node is stored once so a moving fork has one position at all zooms.
// 1/64 mm atlas coordinates. Only moving organs need displacement vectors.
const { meshes, vessels } = await sources()
const index = {},
  buffers = []
const ids = [...Object.keys(perfusion), ...Object.keys(regionalBeds)]
let bounds
for (const id of ids) {
  if (id === 'lung') continue
  if (regionalBeds[id]) bounds ??= await limbBoundary()
  const parts = meshes(id)
  const tips = terminals(id, vessels)
  const { nodes, edges } = bake(id, parts, tips, id === 'chestWall' ? chestBoundary(bounds, meshes) : bounds)
  const breath = nodes.some((n) => n.at.breath?.lengthSq() > 0)
  const wave = !!parts[0]?.geometry.attributes.contraction
  const stride = 7 + (breath ? 3 : 0) + (wave ? 4 : 0)
  const data = new Int16Array(stride * nodes.length)
  const wide = nodes.length > 65535
  const indices = new (wide ? Uint32Array : Uint16Array)(3 * edges.length)
  let i = 0
  function put(x, k) {
    const value = Math.round(x * k)
    assert(value >= -32768 && value <= 32767, id + ' overflow ' + value)
    data[i++] = value
  }
  const origin = regionalBeds[id]?.origin ?? (id === 'heart' ? 0 : 1240)
  for (const { p, at, r, progress, delay } of nodes) {
    put(p.x, 64)
    put(p.y - origin, 64)
    put(p.z, 64)
    put(progress, 12000)
    put(r, 10000)
    for (const t of delay) put(t, 512)
    if (breath) for (const d of at.breath.toArray()) put(d, 256)
    if (wave) {
      for (const d of at.wave?.toArray() || [0, 0, 0]) put(d, 256)
      put(at.phase || 0, 8192)
    }
  }
  assert.equal(i, data.length)
  i = 0
  for (const { a, b, rank, portal } of edges) {
    indices[i++] = a
    indices[i++] = b
    indices[i++] = Math.round(rank * 32767) | (portal ? 32768 : 0)
  }
  index[id] = { count: nodes.length, segments: edges.length, breath, wave, origin, wide }
  buffers.push(Buffer.from(data.buffer), Buffer.from(indices.buffer))
}
const header = Buffer.from(JSON.stringify(index))
const size = Buffer.alloc(4)
size.writeUInt32LE(header.length)
writeFileSync(
  'public/models/organ-beds.bin',
  Buffer.concat([size, header, Buffer.alloc(header.length % 2), ...buffers]),
)
