import * as T from 'three'
import roots from './arterial-roots.json' with { type: 'json' }
import { outflows, valveKnot } from './cardiac-outflow.js'

const { PI, sin, cos, abs, exp } = Math
const { lerp, smoothstep } = T.MathUtils
const width = 60
const rows = 28
const roll = 6
const steps = 2 * rows + roll

// The two sets of commissures are fitted to the cutaway, in the tangent
// frame of each vessel. Each sector spans a slightly different angle.
// https://pmc.ncbi.nlm.nih.gov/articles/PMC8147821/
// https://pubmed.ncbi.nlm.nih.gov/9581744/
function root({ points, side }) {
  const path = points.map((p) => new T.Vector3(...p))
  const center = path[valveKnot]
  const axis = path[valveKnot + 1]
    .clone()
    .sub(path[valveKnot - 1])
    .normalize()
  const up = axis
    .clone()
    .cross(new T.Vector3(1, 0, 0))
    .normalize()
  const right = up.clone().cross(axis)
  const aorta = side > 0
  // The offline wall reconstruction uses the same sectors and cusp depths.
  const { angles: degrees, heights } = aorta ? roots.aorta : roots.pulmonary
  const angles = degrees.map((a) => (a * PI) / 180)
  const attachment = 4.875,
    commissure = 4.27
  const crown = (a) => 1.28 + 1.04 * smoothstep(sin(a), -0.61, 0.37)
  const polar = (a, r, z) =>
    center
      .clone()
      .addScaledVector(right, r * cos(a))
      .addScaledVector(up, r * sin(a))
      .addScaledVector(axis, z)
  const hub = polar(aorta ? 1.07 : 2.94, aorta ? 0.29 : 0.18, 0)
  // Both neighbours sample the very same curved free margin at closure.
  function seam(angle, u) {
    const a = angle + (aorta ? 0.238 : -0.158) * (1 - u * u)
    const rim = polar(a, commissure, 0)
    const z = lerp(2.7, crown(angle), u) - 0.39 * sin(PI * u) + 0.19 * exp(-u * u * 30)
    return hub.clone().lerp(rim, u).addScaledVector(axis, z)
  }
  function section(k, s) {
    const a = lerp(angles[k], angles[k + 1], (s + 1) / 2)
    const h = Math.pow(1 - s * s, 0.69)
    const top = crown(a)
    const base = top - (top + 0.74 - 0.62 * smoothstep(sin(a), -0.4, 0.7)) * heights[k] * h
    const hinge = polar(a, attachment, base - 0.22 * (1 - h))
    const edge = seam(angles[k + Number(s > 0)], s * s * (1.98 - 0.98 * abs(s)))
    // The crown wraps into the wall, which is 4.4–4.8 mm from
    // the bore axis at this depth. The attachment stays inside muscle.
    function leaflet(t, thickness) {
      const bow = sin(PI * t)
      const lip = smoothstep(t, 0.77, 1)
      const nodule = exp(-s * s * 58)
      const q = t * (1 + 0.15 * (1 - t))
      const ripple =
        0.071 * sin(3 * PI * s + 1.5 * t) + 0.037 * sin(6 * PI * s + 3.2 * t) + 0.014 * sin(11 * PI * s + t)
      const z = h * (-1.26 * bow + 0.19 * sin(2 * PI * t) + ripple * bow)
      const p = hinge.clone().lerp(edge, q).addScaledVector(axis, z)
      const spread = a + 0.05 * sin(PI * s) * t
      const openR = lerp(attachment, commissure, q) - h * ((aorta ? 1.11 : 1.17) * t + 0.29 * bow)
      const openZ =
        lerp(base, top + 0.53 * h, t) -
        0.22 * (1 - h) * (1 - q) +
        h * (-0.17 * bow + 0.087 * lip * nodule + ripple * 0.43 * bow)
      const opened = polar(spread, openR, openZ)
      // The two surfaces join around a rounded edge with a small central
      // thickening. The annular attachment is stationary throughout the beat.
      const depth = h * thickness * (0.066 + 0.028 * bow + 0.046 * lip + 0.073 * lip * nodule)
      p.addScaledVector(axis, depth)
      opened
        .addScaledVector(axis, depth * 0.39)
        .addScaledVector(right, depth * cos(a))
        .addScaledVector(up, depth * sin(a))
      return [p, opened]
    }
    return leaflet
  }
  return section
}

export function arterialCusps() {
  const rest = [],
    opened = [],
    uv = [],
    ambient = [],
    faces = []
  for (const vessel of outflows) {
    const section = root(vessel)
    for (let k = 0; k < 3; k++) {
      const samples = Array.from({ length: width + 1 }, (_, i) => section(k, (2 * i) / width - 1))
      const grid = []
      // Walk over the arterial surface, around the free edge and back
      // along the ventricular surface. Weld the underside to the hinge
      // and both commissures, leaving a closed mesh on each leaflet.
      for (let j = 0; j < steps; j++) {
        const turn = PI * T.MathUtils.clamp((j - rows) / roll, 0, 1)
        const t = 0.948 * Math.min(1, j / rows, (steps - j) / rows) + 0.052 * sin(turn)
        const row = samples.map((leaflet, i) => {
          if ((i === 0 || i === width) && j > steps / 2) return grid[steps - j][i]
          const [p, q] = leaflet(t, cos(turn) * smoothstep(t, 0, 0.19))
          const id = rest.length / 3
          rest.push(...p.toArray())
          opened.push(...q.toArray())
          uv.push(i / width, t)
          ambient.push(0.26 + 0.48 * smoothstep(t, 0, 0.66) + 0.16 * smoothstep(t, 0.77, 1))
          return id
        })
        grid.push(row)
      }
      for (let j = 0; j < steps; j++) {
        const row = grid[j],
          next = grid[(j + 1) % steps]
        for (let i = 1; i <= width; i++)
          faces.push(row[i - 1], row[i], next[i], row[i - 1], next[i], next[i - 1])
      }
    }
  }
  const g = new T.BufferGeometry()
  g.setIndex(faces)
  const normals = (data) => {
    g.setAttribute('position', new T.Float32BufferAttribute(data, 3))
    g.computeVertexNormals()
    return new T.BufferAttribute(
      Int8Array.from(g.attributes.normal.array, (x) => Math.round(x * 127)),
      3,
      true,
    )
  }
  const count = rest.length / 3
  const move = new T.BufferAttribute(new Int16Array(count * 4), 4)
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) move.array[4 * i + c] = Math.round((opened[3 * i + c] - rest[3 * i + c]) * 2048)
    move.setW(i, -1)
  }
  const attributes = {
    position: new T.Float32BufferAttribute(rest, 3),
    normal: normals(rest),
    valveNormal: normals(opened),
    valveMove: move,
    ambient: new T.Uint8BufferAttribute(
      ambient.map((a) => Math.round(a * 255)),
      1,
      true,
    ),
    lumen: new T.BufferAttribute(new Int8Array(count).fill(64), 1, true),
    uv: new T.Uint16BufferAttribute(
      uv.map((u) => Math.round(u * 65535)),
      2,
      true,
    ),
  }
  return { attributes, indices: faces, count }
}
