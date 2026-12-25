import * as T from 'three'

const v = (...a) => new T.Vector3(...a)
const { lerp } = T.MathUtils
// Positions and spacing are enlarged for teaching. Every strand must
// rejoin the collecting tree.
export function exchange(id, node, step, jitter, add, link, input, output, portal, joinPortal) {
  const n = node.normal
  const muscle = node.axis || id === 'heart' || id === 'diaphragm' || id === 'tongue'
  const skin = node.dermis < (node.distal ? 2.8 : 4.6)
  const axial = ['food', 'ureter', 'spinal', 'trachea'].includes(id)
  const axis = node.axis?.clone() ?? (axial ? v(0, 1, 0) : v(jitter(1), jitter(1), jitter(1)))
  if (id === 'heart') {
    // Circumferential fibres twist in opposite directions across the wall.
    axis.crossVectors(v(0.36, -1, 0), n).applyAxisAngle(n, 0.92 - 0.24 * node.depth)
  } else if (id === 'diaphragm') axis.set(node.p.x, 0, node.p.z + 15)
  else if (id === 'tongue') axis.set(jitter(0.22), 0, 1)
  if (!node.axis || skin) axis.projectOnPlane(n)
  if (axis.lengthSq() < 1e-5) axis.set(1, 0, 0).projectOnPlane(n)
  const u = axis.normalize()
  const w = v().crossVectors(n, u).normalize()
  const inward = v().crossVectors(w, u).normalize()
  // Fit each volume field in an inscribed ball. The centre lies within
  // parenchyma, not on a triangle of the organ's outer mesh.
  const wall = !node.depth
  const size = wall
    ? Math.min(step * (0.4 + jitter(0.075)), node.patch ?? Infinity)
    : Math.min((node.free ?? node.depth) * 0.87, step * (node.distal ? 0.23 : 0.52) * (1 + jitter(0.18)))
  const thickness = node.wall ?? 0
  function point(x, y, z) {
    const delta = u.clone().multiplyScalar(x).addScaledVector(w, y)
    if (wall) {
      delta.multiplyScalar(size)
      const depth = thickness * (0.52 + z * 0.42) + size * 0.12 * (x * x + y * y)
      delta.addScaledVector(n, -depth)
    } else {
      delta.addScaledVector(inward, z)
      if (id !== 'kidney' || z < 0.7) delta.clampLength(0, 1)
      delta.multiplyScalar(size)
    }
    return node.p.clone().add(delta)
  }
  // Local ports and curved strands are specified in a tissue frame.
  // Split/collect at staggered locations instead of repeating a fixed grid.
  const { sin, cos, PI } = Math
  const vein = 0.071 + jitter(0.005)
  const tip = 0.062 + jitter(0.004)
  const caliber =
    (id === 'liver' || id === 'spleen' || id === 'pituitary' ? 0.054 : 0.036) * (1 + jitter(0.1))
  const bead = (q, t, r = caliber) => add(point(...q), t, r)
  const inlet = (q) => {
    const k = bead(q, 0, tip)
    link(input, k)
    if (portal != null) joinPortal(k)
    return k
  }
  const outlet = (q) => {
    const k = bead(q, 1, vein)
    link(k, output)
    return k
  }
  // Each trajectory has its own curvature, length, branching depth and
  // anastomoses. Side connections always advance along the flow coordinate.
  function bundle(a, b, t0, t1, count, path, { samples = 5, bridges = 0.58 } = {}) {
    let previous
    const lanes = []
    for (let j = 0; j < count; j++) {
      const s = (2 * j) / (count - 1) - 1
      const phase = jitter(PI),
        amp = 0.045 + jitter(0.02)
      const knots = []
      for (let i = 0; i < samples; i++) {
        const f = (i + 1 + jitter(0.19)) / (samples + 1)
        const q = path(s, f, phase, amp)
        knots.push(bead(q, lerp(t0, t1, f), caliber * (1 + 0.105 * sin(phase + f * 5))))
      }
      for (let i = 1; i < samples; i++) link(knots[i - 1], knots[i])
      if (previous && jitter(1) < 2 * bridges - 1) {
        const k = Math.floor((0.5 + jitter(0.499)) * (samples - 1))
        if (jitter(1) > 0) link(previous[k], knots[k + 1])
        else link(knots[k], previous[k + 1])
      }
      previous = knots
      lanes.push(knots)
    }
    // Connect neighbouring terminals progressively, leaving a single
    // afferent and efferent port on the tissue side of each patch.
    function fork(root, lo, hi, drain, depth) {
      const n = hi - lo
      const connect = (k) => (drain ? link(k, root) : link(root, k))
      if (n === 1) return connect(lanes[lo].at(drain ? -1 : 0))
      let parent = root
      if (n !== count) {
        const f = (0.15 + depth * 0.28) / (samples + 1)
        const s = (lo + hi - 1) / (count - 1) - 1
        const t = drain ? 1 - f : f
        parent = bead(path(s, t, 0, 0), lerp(t0, t1, t), caliber * n ** 0.29)
        connect(parent)
      }
      const mid = lo + Math.floor(n / 2 + (n % 2 && jitter(1) > 0 ? 1 : 0))
      fork(parent, lo, mid, drain, depth + 1)
      fork(parent, mid, hi, drain, depth + 1)
    }
    fork(a, 0, count, false, 0)
    fork(b, 0, count, true, 0)
  }
  const few = jitter(1) < -0.25 ? 2 : 3,
    many = 3 + Number(jitter(1) > -0.33) + Number(jitter(1) > 0.6)
  if (id === 'liver') {
    // Portal and arterial blood enters at the lobular rim. Sinusoids
    // converge towards a central collecting venule at a different depth.
    const a = inlet([-0.93, 0, -0.13]),
      b = outlet([0.14, 0.05, 0.25])
    const openness = 0.99 + jitter(0.26)
    bundle(
      a,
      b,
      0,
      1,
      many,
      (s, f, phi, amp) => {
        const theta = openness * s + 0.17 * sin(phi + 6 * f)
        const r = 1 - f
        return [
          0.14 * f - r * cos(theta),
          r * sin(theta) + amp * sin(10 * f + phi),
          -0.13 + 0.38 * f + s * 0.27 + amp * cos(7 * f + phi),
        ]
      },
      { bridges: 0.85 },
    )
  } else if (id === 'kidney') {
    const a = inlet([-0.8, -0.14, -0.38]),
      b = outlet([0.85, 0.02, -0.07])
    const efferent = bead([-0.12, 0.07, -0.31], 0.27, 0.056)
    bundle(
      a,
      efferent,
      0,
      0.27,
      few,
      (s, f, phi) => {
        const q = PI * (1.68 * f + s * 0.64) + phi * 0.26
        return [-0.77 + 0.64 * f + 0.15 * sin(q), 0.29 * cos(q), -0.34 + 0.23 * sin(q)]
      },
      { samples: 5, bridges: 0.45 },
    )
    const deep = node.depth > 4
    const length = Math.min(2.6, (node.depth + 2.6) / size)
    bundle(
      efferent,
      b,
      0.27,
      1,
      deep ? 2 : few,
      (s, f, phi, amp) => {
        if (deep)
          return [
            0.34 - 0.42 * cos(PI * f),
            s * 0.21 + amp * sin(phi + 6 * f),
            -0.23 + length * (1 - Math.abs(1 - 2 * f) ** 1.8),
          ]
        return [
          -0.11 + f * 0.94,
          s * 0.42 * sin(PI * f) + amp * sin(9 * f + phi),
          -0.24 + 0.33 * f + 0.27 * sin(f * 6 + phi),
        ]
      },
      { samples: deep ? 7 : 4, bridges: deep ? 0 : 0.72 },
    )
  } else if (skin || id === 'bowel') {
    // A paired ascending and descending limb at each dermal papilla or
    // villus, with a rounded turn. Supply and drainage run along the base.
    const z = skin ? 0.22 : -0.52,
      sign = skin ? -1 : 1
    let feed = inlet([-0.86, -0.11, z]),
      drain
    const count = few
    for (let j = 0; j < count; j++) {
      const x = (j / (count - 1) - 0.5) * 1.19 + jitter(0.046)
      const rise = (skin ? 0.97 : 1.24) + jitter(0.13),
        tilt = jitter(0.13)
      const start = bead([x - 0.1, -0.1, z], 0.035 + 0.032 * j, 0.054)
      const end = bead([x + 0.1, 0.1, z], 0.895 + 0.032 * j, 0.058)
      link(feed, start)
      if (drain != null) link(drain, end)
      let prev = start
      for (let i = 1; i <= 5; i++) {
        const f = i / 6,
          q = PI * f
        const k = bead(
          [x - 0.105 * cos(q) + tilt * sin(q), -0.09 * cos(q) + 0.032 * sin(q * 2), z + sign * rise * sin(q)],
          0.1 + 0.8 * f,
        )
        link(prev, k)
        prev = k
      }
      link(prev, end)
      feed = start
      drain = end
    }
    link(drain, outlet([0.86, 0.12, z]))
  } else if (muscle) {
    const a = inlet([-0.95, -0.2, 0.09]),
      b = outlet([0.95, 0.18, -0.1])
    const twist = jitter(0.27),
      bend = jitter(0.16)
    bundle(
      a,
      b,
      0,
      1,
      few,
      (s, f, phi, amp) => [
        1.93 * f - 0.97,
        s * 0.31 + bend * sin(f * PI) + amp * sin(8 * f + phi),
        twist * s + 0.075 * cos(6 * f + phi),
      ],
      { samples: 4, bridges: 0.32 },
    )
  } else if (['thyroid', 'ovary', 'prostate', 'colon', 'stomach', 'pancreas'].includes(id)) {
    const a = inlet([-0.92, 0, wall ? -0.65 : -0.24]),
      b = outlet([0.92, 0, wall ? -0.51 : 0.19])
    const h = 0.62 + jitter(0.15)
    bundle(
      a,
      b,
      0,
      1,
      jitter(1) > 0 ? 4 : 2,
      (s, f, phi, amp) => {
        const q = PI * f
        return [
          -0.83 * cos(q) + amp * sin(phi + 8 * f),
          Math.sign(s) * (0.24 + 0.51 * Math.abs(s)) * sin(q) + amp * cos(q * 2 + phi),
          wall ? h * sin(q) ** 0.36 - 0.44 * cos(q) ** 4 : 0.38 * cos(s * PI) + 0.19 * sin(q + phi),
        ]
      },
      { bridges: 0.38 },
    )
  } else {
    const radial = id === 'adrenal' || id === 'uterus'
    const a = inlet(radial ? [-0.22, 0, -0.94] : [-0.94, 0, -0.18]),
      b = outlet(radial ? [0.24, 0, 0.94] : [0.94, 0, 0.17])
    bundle(
      a,
      b,
      0,
      1,
      many,
      (s, f, phi, amp) => {
        const x = 1.87 * f - 0.94
        const y = 0.58 * s * sin(PI * f) + 0.145 * cos(7 * f + phi)
        const z = 0.41 * sin(5 * f + phi) * sin(PI * f) + amp * cos(13 * f)
        return radial ? [z, y, x] : [x, y, wall ? z * 1.58 : z]
      },
      { samples: 4, bridges: 0.71 },
    )
  }
}
