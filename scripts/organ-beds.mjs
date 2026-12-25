// Generate representative exchange fields along the registered organ walls.
// Graph distances follow the triangulation, never a shortcut from one fold
// of the bowel, or one side of a paired organ, to another.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import * as T from 'three'
import { perfusion } from '../src/perfusion.js'
import { sources, surface, terminals } from './organ-source.mjs'

const vec = (...a) => new T.Vector3(...a)
const { lerp } = T.MathUtils
const unit = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647
// Minimum spacing between displayed fields in atlas mm, not vessel calibre.
const pitch = {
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
function route(group, tips, channel, random, maxEntry) {
  const queue = []
  for (const tip of tips) {
    let best = Infinity,
      origin
    for (const v of group) {
      const d = v.p.distanceToSquared(tip.p)
      if (d < best && !v[channel]) {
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
  for (const node of group) weight.set(node, 0.7 + random() * 0.65)
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i],
      state = node[channel]
    for (const v of node.neighbors) {
      const cost = state.cost + node.p.distanceTo(v.p) * weight.get(v)
      if (cost >= (v[channel]?.cost ?? Infinity)) continue
      v[channel] = { tip: state.tip, prev: node, cost }
      queue.push(v)
    }
  }
  return true
}

function place(id, group, tips, random) {
  const step = pitch[id]
  const reach =
    { brain: 28, bowel: 27, colon: 24, spinal: 12, uterus: 19, eyes: 12, kidney: 21, thymus: 18, ovary: 9 }[
      id
    ] || 23
  const channels = id === 'liver' ? ['A', 'H', 'V'] : ['A', 'V']
  for (const c of channels) {
    const candidates = tips.filter((t) => (t.type === 'H' && id !== 'liver' ? 'V' : t.type) === c)
    if (!route(group, candidates, c, random, reach)) return []
  }
  const nodes = group.filter(
    (a) => usable(id, a.p) && a.normal.lengthSq() > 0.9 && channels.every((c) => a[c]),
  )
  for (let i = nodes.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[nodes[i], nodes[j]] = [nodes[j], nodes[i]]
  }
  // Seed each territory before thinning the remaining surface.
  nodes.sort((a, b) => Number(channels.some((c) => !b[c].prev)) - Number(channels.some((c) => !a[c].prev)))
  const sites = []
  for (const node of nodes) {
    if (
      channels.every((c) => node[c].prev) &&
      sites.some((s) => s.node.p.distanceToSquared(node.p) < step ** 2)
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
function bake(id, meshes, tips) {
  const random = unit(389 + Object.keys(perfusion).indexOf(id))
  const jitter = (r) => (random() * 2 - 1) * r
  const groups = surface(id, meshes).slice(0, components[id] || 1)
  if (id === 'heart') {
    // Keep paths below the great vessels, away from the caval sleeve.
    for (const v of groups[0])
      for (const w of v.neighbors) if (w.p.y > 8 || (!usable(id, w.p) && w.p.y < 0)) v.neighbors.delete(w)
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
    tip.distance = groups.map((g) => g.reduce((d, n) => Math.min(d, tip.p.distanceTo(n.p)), Infinity))
    tip.nearest = tip.distance.indexOf(Math.min(...tip.distance))
  }
  const sites = groups.flatMap((g, i) => {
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
  const heart = id === 'heart',
    liver = id === 'liver',
    kidney = id === 'kidney'
  const step = pitch[id]
  const width = Math.min(1, step / 5)
  function add(p, at, r, progress, delay) {
    const index = nodes.length
    nodes.push({ p, at, r, progress, delay })
    return index
  }
  function link(a, b, rank, portal = false) {
    edges.push({ a, b, rank, portal })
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
      tip.index = add(tip.root?.p || tip.p, tip, Math.min(0.58, tip.radius), drain ? 2 : -1, phase)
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
    const inset = (c === 'A' ? 0.21 : c === 'H' ? 0.09 : 0.15) * step
    const p = node.p
      .clone()
      .addScaledVector(node.normal, -inset)
      .addScaledVector(side, jitter(0.075) * step)
    const start = base.p.distanceTo(p)
    const r = Math.min(base.r, width * (0.074 + 0.056 * Math.cbrt(count)))
    const delay = base.delay.map((phase, i) => phase + (sign * start) / (i ? 55 : tip.period))
    const progress = (drain ? 1 : 0) - sign * Math.max(0.02, Math.min(0.95, (r / 0.58) * 0.9))
    state.index = add(p, node, r, progress, delay)
    link(drain ? state.index : parent, drain ? parent : state.index, rank, c === 'H')
    return state.index
  }
  function field({ node, rank }) {
    const input = stem(node, 'A'),
      output = stem(node, 'V')
    const portal = liver ? stem(node, 'H') : null
    const muscle = heart || id === 'diaphragm'
    const n = node.normal
    const axis = heart
      ? vec(0.46, -1, 0.18)
      : ['food', 'ureter', 'spinal', 'trachea'].includes(id)
        ? vec(0, 1, 0)
        : vec(jitter(1), jitter(1), jitter(1))
    let u = axis.projectOnPlane(n).normalize()
    if (u.lengthSq() < 0.5) u = vec(1, 0, 0).projectOnPlane(n).normalize()
    const w = vec().crossVectors(n, u).normalize()
    const size = step * (0.43 + jitter(0.078)) * (id === 'trachea' && node.p.y < 1330 ? 0.58 : 1)
    const start = nodes[input].delay.map((t) => t + 0.08)
    const end = nodes[output].delay.map((t, i) => t - 0.08 + Math.ceil(start[i] + 0.52 - (t - 0.08)))
    // Coordinates on a small tangent patch, set back from the outer surface.
    function bead(x, y, t, z = 0, r = 0.05) {
      const p = node.p
        .clone()
        .addScaledVector(u, size * x)
        .addScaledVector(w, size * y)
      p.addScaledVector(n, -size * (0.32 + 0.14 * (x * x + y * y) + z))
      return add(
        p,
        node,
        r * width,
        t,
        start.map((v, i) => lerp(v, end[i], t)),
      )
    }
    const first = bead(-1, 0, 0, 0, 0.074)
    link(input, first, rank)
    if (liver) link(portal, first, rank, true)
    let previous = [first]
    function row(next) {
      for (let j = 0; j < previous.length; j++) {
        link(previous[j], next[Math.min(j, next.length - 1)], rank)
        const k = j + Math.sign(next.length - previous.length)
        if (k !== j && k >= 0 && k < next.length) link(previous[j], next[k], rank)
      }
      previous = next
    }
    if (kidney) {
      // A tuft, one efferent arteriole and a second peritubular bed in series.
      for (let i = 1; i <= 3; i++)
        row(
          [-1, 1].map((s) =>
            bead(-0.86 + 0.14 * i, s * (0.23 + jitter(0.1)), i * 0.044, 0.2 * Math.sin(i * 2 + s)),
          ),
        )
      row([bead(-0.38, 0, 0.16)])
      row([bead(-0.21, 0.06, 0.21, 0, 0.068)])
    }
    if (liver) {
      // A periportal inlet divides into sinusoids converging on a central venule.
      for (let i = 1; i <= 4; i++)
        row(
          Array.from({ length: Math.min(3, i + 1) }, (_, j) =>
            bead(
              -1 + i * 0.4,
              (j - Math.min(2, i) / 2) * (1.02 - i * 0.18) + jitter(0.09),
              i * 0.2,
              jitter(0.12),
              0.07,
            ),
          ),
        )
    } else {
      const counts = muscle ? [2, 3, 3, 3, 2] : [2, 3, 2, 3, 2]
      for (const [i, count] of counts.entries()) {
        const f = (i + 1) / 6
        const x = lerp(kidney ? -0.21 : -1, 1, f)
        row(
          Array.from({ length: count }, (_, j) =>
            bead(
              x + jitter(0.058),
              (j - (count - 1) / 2) * (muscle ? 0.305 : 0.55) + jitter(muscle ? 0.038 : 0.124),
              lerp(kidney ? 0.21 : 0, 1, f),
              jitter(0.086),
            ),
          ),
        )
      }
    }
    const last = bead(1, 0, 1, 0, 0.078)
    row([last])
    link(last, output, rank)
  }
  // Keep at least one complete path per supplied territory visible from afar.
  for (const s of sites) field(s)
  assert(nodes.length < 65536)
  // Round single-path bends without moving junctions or endpoints. Original
  // field positions constrain the smoothing near a fold or small duct.
  const incoming = nodes.map(() => []),
    outgoing = nodes.map(() => [])
  for (const { a, b } of edges) {
    incoming[b].push(a)
    outgoing[a].push(b)
  }
  const smooth = nodes.map(({ p }, i) => {
    if (incoming[i].length !== 1 || outgoing[i].length !== 1) return p
    const prev = nodes[incoming[i][0]].p,
      next = nodes[outgoing[i][0]].p
    const delta = prev.clone().lerp(next, 0.5).sub(p).multiplyScalar(0.53)
    return p.clone().add(delta.clampLength(0, Math.min(0.78, step * 0.105)))
  })
  for (const [i, n] of nodes.entries()) n.p = smooth[i]
  const coverage = tips.filter((t) => !t.optional && t.index != null).length
  console.log(
    id,
    sites.length,
    'fields',
    edges.length,
    'segments',
    coverage + '/' + tips.filter((t) => !t.optional).length,
    'tips',
    'range',
    Math.round(Math.min(...nodes.map((n) => n.p.y))),
    Math.round(Math.max(...nodes.map((n) => n.p.y))),
  )
  edges.sort((a, b) => a.rank - b.rank)
  return { nodes, edges }
}

// Each node is stored once so a moving fork has one position at all zooms.
// 1/64 mm atlas coordinates. Only moving organs need displacement vectors.
const { meshes, vessels } = await sources()
const index = {},
  buffers = []
for (const id of Object.keys(perfusion)) {
  if (id === 'lung') continue
  const parts = meshes(id)
  const tips = terminals(id, vessels)
  const { nodes, edges } = bake(id, parts, tips)
  const breath = nodes.some((n) => n.at.breath.lengthSq() > 0)
  const wave = !!parts[0].geometry.attributes.contraction
  const stride = 7 + (breath ? 3 : 0) + (wave ? 4 : 0)
  const data = new Int16Array(stride * nodes.length + 3 * edges.length)
  let i = 0
  function put(x, k) {
    const value = Math.round(x * k)
    assert(value >= -32768 && value <= 32767, id + ' overflow ' + value)
    data[i++] = value
  }
  for (const { p, at, r, progress, delay } of nodes) {
    put(p.x, 64)
    put(p.y - (id === 'heart' ? 0 : 1240), 64)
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
  for (const { a, b, rank, portal } of edges) {
    data[i++] = a
    data[i++] = b
    data[i++] = Math.round(rank * 32767) | (portal ? 32768 : 0)
  }
  assert.equal(i, data.length)
  index[id] = { count: nodes.length, segments: edges.length, breath, wave }
  buffers.push(Buffer.from(data.buffer))
}
const header = Buffer.from(JSON.stringify(index))
const size = Buffer.alloc(4)
size.writeUInt32LE(header.length)
writeFileSync(
  'public/models/organ-beds.bin',
  Buffer.concat([size, header, Buffer.alloc(header.length % 2), ...buffers]),
)
