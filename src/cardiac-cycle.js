import { arterialCusps } from './arterial-cusps.js'
import * as T from 'three'

const { smoothstep: ramp } = T.MathUtils

// One resting cycle at 72 bpm. Phase 0 is late diastole. The intervals
// illustrate the sequence of events, not a patient's pressure measurements.
// https://openstax.org/books/anatomy-and-physiology-2e/pages/19-3-cardiac-cycle
// The mesh, vascular shaders and tracer paths all use the same 72 BPM
// reference clock. Integrate changes in rate without moving the current frame.
export const heartRate = 72
export const bpmLimits = { min: 40, max: 160 }
export const cardiacDelta = (elapsed, bpm) => elapsed * (bpm / heartRate)
export const phaseAt = (t) => ((t * heartRate) / 60) % 1
export function cardiacCycle(phase, moving = true) {
  if (!moving) return { squeeze: 0, atrial: 0, inlet: 0, outlet: 0, stage: '静态观察' }
  const u = phase
  // Early filling (E), diastasis and the atrial contribution (A).
  const inlet =
    (1 - ramp(u, 0.06, 0.115) + ramp(u, 0.535, 0.6)) *
    (1 - 0.29 * ramp(u, 0.73, 0.87) + 0.29 * ramp(u, 0.88, 0.99))
  const outlet = ramp(u, 0.17, 0.205) * (1 - ramp(u, 0.402, 0.45))
  // Ventricular volume is held through the two closed-valve intervals.
  // Wrap late filling across phase zero to avoid a jump in the beat.
  const v = u < 0.115 ? u + 1 : u
  const squeeze = ramp(v, 0.17, 0.45) * (1 - 0.78 * ramp(v, 0.535, 0.78) - 0.22 * ramp(v, 0.88, 1.09))
  const atrial = Math.pow(Math.max(0, Math.cos(2 * Math.PI * (u - 0.055))), 10)
  const stage =
    u < 0.115 || u >= 0.89
      ? '心房收缩'
      : u < 0.17
        ? '等容收缩'
        : u < 0.45
          ? '心室射血'
          : u < 0.535
            ? '等容舒张'
            : u < 0.77
              ? '快速充盈'
              : '缓慢充盈'
  return { squeeze, atrial, inlet, outlet, stage }
}

// Oblique annular frames on the textured cutaway. The mitral anterior
// leaflet is on the aortic side. On the right the septal leaflet faces
// the septum, and the anterior/posterior commissure extends laterally.
const seats = [
  [18.9, -6.45, -0.045, 9.25, 9.4, 14.0],
  [-17.3, -11.3, 0.31, 5.73, 7.12, 13.45],
]
function valveAt(x, y, z) {
  if (z < 9 || y < -29) return -1
  if (x > 8 && x < 32 && y < 1) return 0
  if (x < -8 && x > -33 && y < -3) return 1
  return -1
}

function scores(k, x, y) {
  const [cx, cy, tilt] = seats[k]
  const u = x - cx + tilt * (y - cy)
  const v = y - cy - tilt * (x - cx)
  if (k === 0) {
    // Curved coaptation with shallow indentations of the posterior scallops.
    const seam = T.MathUtils.lerp(0.94 - 0.056 * v * v + 0.26 * Math.cos(v * 1.29), 0.46, ramp(-v, 2, 5))
    return [seam - u, u - seam]
  }
  return [u, -0.52 * u + 1.03 * v, -0.28 * u - 1.13 * v]
}

function displacement(k, x, y, z, d, leaf) {
  const [cx, cy, tilt, left, right, rear] = seats[k]
  const u = x - cx + tilt * (y - cy)
  const v = y - cy - tilt * (x - cx)
  const hinge = 1 - ramp(Math.abs(u), 0.85, u < 0 ? left : right)
  const weight = hinge * ramp(z, rear, rear + (k === 0 ? 2.1 : 2.05))
  const t = Math.min(1, Math.abs(v) / (v > 0 ? 5.76 : 6.38))
  const edge = weight * (1 - t * t) ** 2 * (k === 0 ? 1 - 0.32 * ramp(-v, 3, 5.8) : 1)
  const cord =
    hinge * ramp(z, 10, 14.8) * ramp(v, -14, -6.3) * ramp(-v, 1.65, 5.3) * Math.tanh((u - 0.55) / 3.9)
  // Only the leaflets separate. Chordae pull towards their respective
  // papillary attachments and taper to zero displacement at the muscle.
  let dx, dy
  if (k === 0) {
    dx = leaf === 0 ? -4.77 : 3.48
    dy = leaf === 0 ? -1.58 : -1.05
  } else {
    dx = [3.38, -2.24, -1.82][leaf]
    dy = [-0.76, 1.18, -2.35][leaf]
  }
  const lateral = dx * edge + 1.42 * cord
  const along = dy * edge * (1 - t * t) - 0.8 * Math.abs(cord)
  const s = scores(k, x, y).sort((a, b) => b - a)
  const fold = edge * (1 - ramp(s[0] - s[1], 0, 1.54))
  d.set(lateral - tilt * along, along + tilt * lateral, -0.62 * fold)
  return fold
}

// The packed cutaway carries a leaflet id per vertex, including the
// narrow edge faces left by the solid cuts in reconstruct-heart.py.
export function prepareValves(geometry) {
  if (geometry.attributes.valveMove) return
  const end = geometry.attributes.position.count
  const leaf = geometry.userData.leaflet
  const cusps = arterialCusps()
  const indices = geometry.index.array
  const out = new Uint32Array(indices.length + cusps.indices.length)
  out.set(indices)
  out.set(
    cusps.indices.map((i) => i + end),
    indices.length,
  )
  geometry.setIndex(new T.BufferAttribute(out, 1))
  for (const [name, attr] of Object.entries(geometry.attributes)) {
    const { array, itemSize: size, normalized } = attr
    const data = new array.constructor((end + cusps.count) * size)
    data.set(array)
    const buffer = new T.BufferAttribute(data, size, normalized)
    const j = array.length
    geometry.setAttribute(name, buffer)
    if (name === 'chord') continue // Semilunar valves have no chordae.
    const source = cusps.attributes[name]
    if (source.array.constructor === data.constructor) data.set(source.array, j)
    else
      for (let k = 0; k < cusps.count; k++)
        for (let l = 0; l < size; l++) buffer.setComponent(end + k, l, source.getComponent(k, l))
  }
  const { position, normal } = geometry.attributes
  const move = new Int16Array(position.count * 4)
  const normals = new Int8Array(position.count * 3)
  move.set(cusps.attributes.valveMove.array, end * 4)
  normals.set(cusps.attributes.valveNormal.array, end * 3)
  const d = new T.Vector3(),
    n = new T.Vector3()
  const dx = new T.Vector3(),
    dy = new T.Vector3(),
    dz = new T.Vector3()
  const J = new T.Matrix3()
  for (let i = 0; i < end; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i)
    const k = valveAt(x, y, z)
    if (k < 0 || geometry.attributes.lumen.getX(i) < -0.4) continue
    const sign = leaf[i]
    const shade = displacement(k, x, y, z, d, sign)
    if (d.lengthSq() < 1e-7) continue
    move[i * 4] = Math.round(d.x * 2048)
    move[i * 4 + 1] = Math.round(d.y * 2048)
    move[i * 4 + 2] = Math.round(d.z * 2048)
    move[i * 4 + 3] = Math.round(1 + shade * 4096)
    // Inverse-transpose of the opening deformation, evaluated only once.
    const h = 0.01
    displacement(k, x + h, y, z, dx, sign)
    displacement(k, x, y + h, z, dy, sign)
    displacement(k, x, y, z + h, dz, sign)
    dx.sub(d).divideScalar(h)
    dy.sub(d).divideScalar(h)
    dz.sub(d).divideScalar(h)
    J.set(1 + dx.x, dy.x, dz.x, dx.y, 1 + dy.y, dz.y, dx.z, dy.z, 1 + dz.z)
    n.fromBufferAttribute(normal, i).applyMatrix3(J.invert().transpose()).normalize()
    if (n.x * normal.getX(i) + n.y * normal.getY(i) + n.z * normal.getZ(i) < 0) n.negate()
    normals[i * 3] = Math.round(127 * n.x)
    normals[i * 3 + 1] = Math.round(127 * n.y)
    normals[i * 3 + 2] = Math.round(127 * n.z)
  }
  geometry.setAttribute('valveMove', new T.BufferAttribute(move, 4))
  geometry.setAttribute('valveNormal', new T.BufferAttribute(normals, 3, true))
}

export function moveValvePin(point, cycle) {
  const k = valveAt(...point)
  if (k < 0) return point
  const s = scores(k, ...point)
  const d = new T.Vector3()
  displacement(k, ...point, d, s.indexOf(Math.max(...s)))
  return d
    .multiplyScalar(cycle.inlet)
    .add(new T.Vector3(...point))
    .toArray()
}
