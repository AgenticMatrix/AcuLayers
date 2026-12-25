// Refine the paired routing trees in tissue space. The routing samples are
// waypoints, not final bifurcations. Keep the field ports and vessel rings
// fixed and separate crowded junctions into successive asymmetric forks.
import * as T from 'three'

const vec = () => new T.Vector3()
const { lerp } = T.MathUtils

export function refineTrees(nodes, edges, bounds, step, add) {
  const trunk = (n) => n.progress === -1 || n.progress === 2
  const exchange = (n) => n.progress >= 0 && n.progress <= 1
  const adjacency = () => {
    const before = nodes.map(() => []),
      after = nodes.map(() => [])
    for (const e of edges) {
      before[e.b].push(e)
      after[e.a].push(e)
    }
    return { before, after }
  }
  const direction = (i, j) => vec().subVectors(nodes[j].p, nodes[i].p).normalize()
  const blend = (a, b, t) => {
    const at = t < 0.5 ? a.at : b.at
    if (!a.at.breath || !b.at.breath) return at
    if (!a.at.wave && !b.at.wave && a.at.breath.equals(b.at.breath)) return at
    const motion = { breath: a.at.breath.clone().lerp(b.at.breath, t) }
    if (a.at.wave && b.at.wave) {
      motion.wave = a.at.wave.clone().lerp(b.at.wave, t)
      const d = b.at.phase - a.at.phase
      motion.phase = (1 + a.at.phase + (d - Math.round(d)) * t) % 1
    }
    return motion
  }
  // Merge the most similarly directed daughters first. Every new sub-tree
  // inherits the earliest visibility rank of the leaves that it serves.
  const { before, after } = adjacency()
  for (let i = 0; i < before.length; i++) {
    const n = nodes[i]
    if (exchange(n) || trunk(n)) continue
    const venous = n.progress > 1
    const key = venous ? 'a' : 'b',
      base = venous ? 'b' : 'a'
    const branches = venous ? before[i] : after[i]
    while (branches.length > 2) {
      let best = -Infinity,
        pair
      for (let k = 0; k < branches.length; k++) {
        for (let j = 0; j < k; j++) {
          const a = branches[k][key],
            b = branches[j][key]
          const cosine = direction(i, a).dot(direction(i, b))
          if (cosine <= best) continue
          const mid = nodes[a].p.clone().lerp(nodes[b].p, 0.5)
          const p = n.p.clone().lerp(mid, 0.48)
          if (
            p.distanceTo(n.p) < 0.12 ||
            !bounds.clear(n.p, p) ||
            !bounds.clear(p, nodes[a].p) ||
            !bounds.clear(p, nodes[b].p)
          )
            continue
          best = cosine
          pair = { k, j, p }
        }
      }
      if (!pair) break
      const { k, j, p } = pair
      const [x] = branches.splice(k, 1),
        [y] = branches.splice(j, 1)
      const a = nodes[x[key]],
        b = nodes[y[key]]
      const next = venous ? Math.max(a.progress, b.progress) : Math.min(a.progress, b.progress)
      const r = Math.min(n.r, Math.cbrt(a.r ** 3 + b.r ** 3))
      const fork = add(
        p,
        n.at,
        r,
        lerp(n.progress, next, 0.32),
        n.delay.map((t, k) => t + ((venous ? -1 : 1) * n.p.distanceTo(p)) / (k ? 55 : 112)),
      )
      x[base] = y[base] = fork
      const edge = { [base]: i, [key]: fork, rank: Math.min(x.rank, y.rank), portal: x.portal }
      edges.push(edge)
      branches.push(edge)
    }
  }
  const graph = adjacency()
  const neighbors = nodes.map((n, i) =>
    graph.before[i].map((e) => e.a).concat(graph.after[i].map((e) => e.b)),
  )
  // Minimise kinks for each route, with stronger tension on thicker
  // continuations. Keep a short leash on thin walls and at the capsule.
  const moving = []
  for (const [i, n] of nodes.entries()) {
    if (trunk(n) || exchange(n)) continue
    const limit = n.at.wall
      ? Math.min(0.55 * n.at.wall, 0.16 * step)
      : Math.min(0.84 * step, Math.max(0.45, n.at.depth * 0.85))
    moving.push({ n, origin: n.p.clone(), limit, adj: neighbors[i].map((j) => nodes[j]) })
  }
  for (let pass = 0; pass < 6; pass++)
    for (const { n, origin, limit, adj } of moving) {
      const m = vec()
      let sum = 0
      for (const a of adj) {
        const weight = Math.min(1.2, a.r / n.r) ** 1.65 / Math.max(0.4, n.p.distanceTo(a.p)) ** 0.45
        sum += weight
        m.addScaledVector(a.p, weight)
      }
      m.divideScalar(sum).lerp(n.p, 0.37).sub(origin).clampLength(0, limit).add(origin)
      if (m.distanceToSquared(n.p) < 0.0004) continue
      if (adj.every((q) => m.distanceToSquared(q.p) > 0.0064 && bounds.clear(m, q.p))) n.p.copy(m)
    }

  // Correlated curvature between successive forks. Vary by position
  // and channel, not per vertex, so long runs bend together and remain
  // inside their tissue envelope. Keep delicate mural bands stationary.
  for (const { n, adj } of moving) {
    if (!n.at.depth) continue
    const { x, y, z } = n.p
    const k = n.progress < 0 ? 1 : -1
    const s = 4.5 / step
    const bend = new T.Vector3(
      Math.sin((y + 0.64 * z) * s * 0.38 + k * 2),
      Math.cos((x - 0.45 * z) * s * 0.4 + 2 * k),
      Math.sin((x + 0.9 * y) * s * 0.24 + k),
    )
    const p = n.p.clone().addScaledVector(bend, Math.min(n.at.depth * 0.23, step * 0.135))
    if (adj.every((q) => p.distanceToSquared(q.p) > 0.06 && bounds.clear(p, q.p))) n.p.copy(p)
  }

  // Cubic centre lines with a common tangent on the through path. A
  // smaller side branch peels away from this path, never from a flat cap.
  const original = edges.splice(0)
  const tangent = (i, j, list, key) => {
    const d = direction(i, j)
    let score = -Infinity,
      continuation
    for (const e of list) {
      const other = e[key],
        c = direction(other, i)
      const s = c.dot(d) + 0.28 * Math.min(1, nodes[other].r / nodes[i].r)
      if (s > score) {
        score = s
        continuation = c
      }
    }
    if (!continuation) return d
    // A smooth through-curve can still turn tightly at a capillary
    // hairpin. Keep the shorter arm of that turn from doubling back.
    const weight = neighbors[i].length === 2 ? 0.5 : 0.38
    return d.lerp(continuation, weight).normalize()
  }
  for (const edge of original) {
    const { a, b } = edge,
      from = nodes[a],
      to = nodes[b]
    const d = from.p.distanceTo(to.p)
    const field = exchange(from) && exchange(to)
    const track = trunk(from) && trunk(to)
    const dir = direction(a, b)
    const t1 = tangent(a, b, graph.before[a], 'a'),
      t2 = tangent(b, a, graph.after[b], 'b')
    const bend = Math.max(0, 1 - t1.dot(dir), 1 + t2.dot(dir))
    const n = track
      ? Math.max(6, Math.ceil(d / 1.3))
      : field
        ? d < 0.28 || bend < 0.035
          ? 1
          : d > 1.2 && bend > 0.125
            ? 4
            : d > 0.75 && bend > 0.075
              ? 3
              : 2
        : Math.min(12, Math.max(Math.ceil(d / 2.6), d < 0.35 ? 1 : Math.ceil(6 * Math.sqrt(bend))))
    if (n <= 1) {
      edges.push(edge)
      continue
    }
    const path = new T.CubicBezierCurve3(
      from.p,
      from.p.clone().addScaledVector(t1, d * 0.35),
      to.p.clone().addScaledVector(t2, d * 0.35),
      to.p,
    )
    const points = path.getPoints(n)
    if (!track && points.slice(1).some((p, i) => !bounds.clear(points[i], p))) {
      edges.push(edge)
      continue
    }
    let prev = a
    for (let j = 1; j < n; j++) {
      const f = j / n,
        p = points[j]
      // Avoid a conical spike where a fine tributary meets a large trunk.
      const taper = from.r > 1.45 * to.r ? 1 - (1 - f) ** 3 : to.r > 1.45 * from.r ? f ** 3 : f
      const index = add(
        p,
        blend(from, to, f),
        lerp(from.r, to.r, taper),
        lerp(from.progress, to.progress, f),
        from.delay.map((u, k) => lerp(u, to.delay[k], f)),
      )
      edges.push({ ...edge, a: prev, b: index })
      prev = index
    }
    edges.push({ ...edge, a: prev })
  }
}

// Link neighbouring perfusion territories through tortuous channels.
// A bridge starts on the inflow side and returns via a different field.
// It inherits the less visible rank, so neither end can be left hanging.
export function anastomose(fields, nodes, bounds, step, random, add, link) {
  const bins = new Map(),
    width = step * 2
  const hash = (x, y, z) => (x * 8192 + y) * 8192 + z
  const jitter = () => 2 * random() - 1
  for (const field of fields) {
    const { p, normal } = field.node
    const { x, y, z } = p.clone().divideScalar(width).floor()
    const options = []
    for (let i = x - 1; i <= x + 1; i++)
      for (let j = y - 1; j <= y + 1; j++)
        for (let k = z - 1; k <= z + 1; k++) {
          const bin = bins.get(hash(i, j, k))
          if (!bin) continue
          for (const f of bin) {
            if (f.node.group !== field.node.group || f.channels >= 4 || f.node.normal.dot(normal) < -0.1)
              continue
            const d = f.node.p.distanceTo(p)
            const span = field.node.distal ? 0.6 * step : step
            if (d > span * 0.46 && d < 1.93 * span) options.push({ f, score: d * (1 + 0.18 * jitter()) })
          }
        }
    const key = hash(x, y, z)
    if (!bins.has(key)) bins.set(key, [])
    bins.get(key).push(field)
    options.sort((a, b) => a.score - b.score)
    const budget = random() < 0.64 ? 2 : 1
    for (const { f } of options.slice(0, 6)) {
      const [from, to] = random() > 0.5 ? [field, f] : [f, field]
      const a = from.early,
        b = to.late
      const src = nodes[a],
        end = nodes[b]
      const axis = vec().subVectors(end.p, src.p)
      const length = axis.length()
      if (length < 1.5) continue
      const side = vec().crossVectors(axis, normal).normalize()
      const bend = jitter() * 0.24 * length,
        sin = jitter() * 0.091 * length
      const at = (t, offset = 0) =>
        src.p
          .clone()
          .addScaledVector(axis, t)
          .addScaledVector(side, (bend + offset) * Math.sin(Math.PI * t) + sin * Math.sin(Math.PI * 2 * t))
          .addScaledVector(normal, Math.sin(Math.PI * t) * Math.min(0.78, 0.19 * field.node.depth))
      const count = Math.max(6, Math.ceil(length / 1.7))
      const points = Array.from({ length: count + 1 }, (_, i) => at(i / count))
      points[0] = src.p
      points[count] = end.p
      const valid = (pts) => pts.every((q, i) => !i || bounds.clear(pts[i - 1], q))
      if (!valid(points)) continue
      const rank = Math.max(field.rank, f.rank)
      const r = 0.039 + 0.009 * jitter()
      const mid = (q, t, rad) =>
        add(
          q,
          field.node,
          rad,
          lerp(src.progress, end.progress, t),
          src.delay.map((u, k) => lerp(u, end.delay[k] + Math.ceil(u + 0.14 - end.delay[k]), t)),
        )
      const path = points.map((q, i) =>
        !i ? a : i === count ? b : mid(q, i / count, r * (1 + 0.085 * jitter())),
      )
      for (let i = 1; i <= count; i++) link(path[i - 1], path[i], rank)
      // A local collateral peels away and rejoins the same run.
      if (random() < 0.62) {
        const delta = length * (0.12 + 0.09 * random()) * (random() < 0.5 ? -1 : 1)
        const alt = points
          .slice(1, -1)
          .map((q, i) =>
            i && i < count - 2 ? at((i + 1) / count, delta * Math.sin((Math.PI * i) / (count - 2))) : q,
          )
        if (valid(alt)) {
          let prev = path[1]
          for (let i = 1; i < alt.length; i++) {
            const n = i === alt.length - 1 ? path[count - 1] : mid(alt[i], (i + 1) / count, r * 0.84)
            link(prev, n, rank)
            prev = n
          }
        }
      }
      f.channels++
      if (++field.channels === budget) break
    }
  }
}
