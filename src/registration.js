import { MathUtils, Vector3 } from 'three'
import fields from './registration.json' with { type: 'json' }
import { fitHiatus } from './hiatus.js'
import { fitRoots } from './spinal-fit.js'
import { register } from './thorax-fit.js'

// Displacement of a quadratic B-spline lattice, in the standing atlas frame.
// One set of controls per specimen for both mesh resolutions. A single
// control means rigid translation. Preserve the original study and its UVs.
const weights = new Float64Array(9)
function axis(value, origin, count, step, offset) {
  const u = MathUtils.clamp((value - origin) / step, 0, count - 3)
  const i = Math.floor(u)
  const t = u - i
  weights[offset] = 0.5 * (1 - t) ** 2
  weights[offset + 1] = 0.5 + t - t * t
  weights[offset + 2] = 0.5 * t * t
  return i
}
function displacement(id, p, out) {
  const [step, origin, size, data] = fields[id]
  if (!step) return out.fromArray(data).multiplyScalar(0.01)
  const x = axis(p.x, origin[0], size[0], step, 0)
  const y = axis(p.y, origin[1], size[1], step, 3)
  const z = axis(p.z, origin[2], size[2], step, 6)
  out.set(0, 0, 0)
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const w = weights[i] * weights[3 + j]
      let n = 3 * (((x + i) * size[1] + y + j) * size[2] + z)
      for (let k = 0; k < 3; k++, n += 3) {
        const a = w * weights[6 + k]
        out.x += data[n] * a
        out.y += data[n + 1] * a
        out.z += data[n + 2] * a
      }
    }
  }
  return out.multiplyScalar(0.01)
}

// Difference between the registered specimen and the spinal canal
// centre, sampled on transverse sections through the vertebral column.
const canal = [
  [1090, 18],
  [1150, 21],
  [1180, 24],
  [1210, 23],
  [1240, 24],
  [1250, 24],
  [1270, 20],
  [1290, 14],
  [1310, 12],
  [1340, 9],
  [1360, 9],
  [1380, 7],
  [1410, 10],
  [1440, 11],
  [1470, 10],
  [1490, 4],
  [1510, 1],
  [1540, -2],
]
function interpolate(rows, y) {
  const next = rows.findIndex(([h]) => h >= y)
  const i = next < 0 ? rows.length - 1 : Math.max(1, next)
  const [a, u] = rows[i - 1],
    [b, v] = rows[i]
  return MathUtils.lerp(u, v, (y - a) / (b - a))
}

const borders = [
  ['food', 'stomach', new Vector3(18, 1209, 18)],
  // Post-registration pylorus, including the bulb offset in digestive-fit.
  ['stomach', 'bowel', new Vector3(-21, 1141.5, 77.27)],
  ['bowel', 'colon', new Vector3(-62, 984, 19)],
]
const s = MathUtils.smoothstep
const falloff = (a, w) => 1 - s(Math.abs(a), 0, w)
const delta = new Vector3()
const other = new Vector3()
export function placePoint(id, p, strength = 1) {
  if (id === 'spinal') {
    p.z += interpolate(canal, p.y) * strength
    return p
  }
  if (id === 'ovary') id = 'uterus'
  if (!fields[id]) return p
  displacement(id, p, delta)
  // Both studies use identical coordinates and displacement at the ring,
  // even when only one neighbour has loaded its detailed mesh.
  for (const [a, b, center] of borders) {
    if (id !== a && id !== b) continue
    const w = 1 - MathUtils.smoothstep(p.distanceTo(center), 12, 26)
    if (w) delta.lerp(displacement(id === a ? b : a, p, other), 0.5 * w)
  }
  p.addScaledVector(delta, strength)
  // Let the pancreatic neck follow the front of the great vessels.
  // Keep the inferior head seated inside the duodenal curve.
  if (id === 'pancreas') {
    const neck = s(p.x, -9, 6) * (1 - s(p.x, 22, 56))
    const head = s(p.x, -39, -22) * (1 - s(p.x, -9, 6))
    p.z += strength * (8.5 * neck + 3.25 * head * (1 - s(p.z, 23, 44)))
  }
  if (id === 'bladder') p.y -= 1.4 * strength * s(p.y, 888, 910)
  if (id === 'bowel') p.y += 3 * strength * (1 - s(p.y, 914, 949))
  if (id === 'gall') p.y -= 2.5 * strength * s(p.y, 1130, 1165)
  if (id === 'food') {
    p.z += strength * 2.2 * falloff(p.y - 1457, 25)
    p.z -= strength * 3.4 * falloff(p.y - 1326, 23)
  }
  if (id === 'colon') {
    p.z += strength * 2.5 * (1 - s(p.z, -81, -49))
    p.y -= strength * 3.5 * (1 - s(p.x, -100, -70)) * falloff(p.y - 1091, 44)
  }
  if (id === 'lung') {
    // Clear the chest wall over the anterior apex.
    p.z -= 5 * strength * falloff(p.y - 1389, 35) * falloff(p.x - 76, 38) * s(p.z, 15, 55)
    // The posterior left lower lobe can expand anteriorly behind the hilum.
    // Keep the pleural boundary, the cardiac notch and the bronchus still.
    const { x, y, z } = p
    const lobe = s(x, 32, 54) * (1 - s(x, 76, 98)) * s(y, 1230, 1275) * (1 - s(y, 1330, 1385))
    p.z += strength * 18 * lobe * s(z, -73, -46) * (1 - s(z, -43, -5))
    // Let the medial margins slide over the pericardium during the beat.
    p.x -= strength * 6 * s(x, 68, 83) * (1 - s(x, 87, 112)) * falloff(z - 16, 33) * lobe
    const medial = s(y, 1260, 1290) * (1 - s(y, 1350, 1375))
    p.z += strength * 3.25 * medial * (1 - s(Math.abs(x), 52, 81)) * s(z, 14, 42) * (1 - s(z, 50, 71))
    p.x -= strength * 9 * medial * (1 - s(Math.abs(x + 26), 3, 32)) * (1 - s(Math.abs(z - 3), 2, 30))
  }
  return p
}

export function placeOrgan(mesh) {
  const id = mesh.name === 'eyes' ? (mesh.position.x < 0 ? 'eyeR' : 'eyeL') : mesh.name
  if (!fields[id] && id !== 'ovary' && id !== 'spinal') return
  register(mesh, (p) => placePoint(id, p))
  if (id === 'stomach') {
    // Recess the short surface vessels at the cardia without moving the wall or ring.
    const { kind } = mesh.geometry.attributes
    register(mesh, (p, i) => {
      if (kind.getX(i) !== 0) return
      p.y -= 7 * (1 - MathUtils.smoothstep(Math.abs(p.x - 25), 3, 17)) * MathUtils.smoothstep(p.y, 1195, 1214)
    })
  }
  if (id === 'spinal') fitRoots(mesh)
  if (id === 'diaphragm') fitHiatus(mesh)
  mesh.geometry.deleteAttribute('normal')
  mesh.geometry.computeVertexNormals()
}
