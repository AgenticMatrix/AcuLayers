import * as T from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { meshBytes } from './asset'
import { loadHeart } from './heart'

// Keep the isolated study in its original stance. The atlas pose has the
// same vertices in the same order, so both views can share the texture maps.
function registered(original, bytes, count) {
  if (count !== original.attributes.position.count) throw Error('Muscle registration does not match study')
  const packed = new Uint8Array(count * 12)
  MeshoptDecoder.decodeVertexBuffer(packed, count, 12, bytes)
  const xyz = new Int16Array(packed.buffer)
  const position = new Float32Array(count * 3)
  const normal = new Int8Array(count * 3)
  for (let i = 0; i < count; i++) {
    for (let j = 0; j < 3; j++) {
      position[i * 3 + j] = xyz[i * 6 + j] / 32 + (j === 1 ? 860 : 0)
      normal[i * 3 + j] = packed[i * 12 + 6 + j]
    }
  }
  // Fold the finger webs inward and lift the deltoid off the clavicle.
  // A few triangles in the simplified hand and ankle bridge narrow folds.
  const coarse = count < 150000
  const smooth = T.MathUtils.smoothstep
  for (let i = 0; i < position.length; i += 3) {
    const side = Math.abs(position[i]),
      y = position[i + 1]
    if (y > 750 && y < 804 && side > 228 && side < 272) {
      const gap = side - 259.8 + 0.15 * (y - 773)
      const neck = 1 - smooth(Math.abs(gap), 1.9, 5.5)
      const web = 20 * neck * smooth(y, 751, 763) * (1 - smooth(y, 764, 803))
      const dx =
        4 *
        (1 - smooth(Math.abs(side - 237 - 0.09 * (y - 790)), 1, 5)) *
        smooth(y, 780, 787) *
        (1 - smooth(y, 788, 804))
      position[i] -= Math.sign(position[i]) * (web * 0.124 - dx * 0.09)
      position[i + 1] += web + dx
      position[i + 2] -= 0.48 * web + 0.52 * dx
    }
    if (coarse) {
      const z = position[i + 2],
        sign = Math.sign(position[i])
      const local = (a, b, c, r) => 1 - smooth(Math.hypot(side - a, y - b, z - c), r * 0.42, r)
      if (y > 740 && y < 870 && side > 213) {
        const thumb = local(298, 831, 52, 20)
        const outer = local(284, 790, 57, 15)
        const ring = local(237, 784, 57, 12)
        const web = local(261, 776, 60, 23)
        position[i] += sign * (2 * thumb + 1.5 * outer + 1.1 * ring)
        position[i + 1] += 2.5 * thumb + 9 * web + 2 * ring
        position[i + 2] -= 2 * thumb + 1.5 * outer + 6 * web + 2 * ring
      }
      if (side < 22 && z > 75) position[i + 2] -= 2 * local(2, 1033, 96, 18) + 0.8 * local(5, 1274, 112, 14)
      if (y < 110 && side > 78) {
        const ankle = local(99, 85, 5, 19)
        position[i] -= sign * 2 * ankle
        position[i + 1] -= 2 * ankle
      }
    }
    if (y > 1374 && y < 1465 && side < 137) {
      const upper =
        smooth(y, 1374, 1404) *
        (1 - smooth(y, 1436, 1465)) *
        smooth(side, 30, 58) *
        (1 - smooth(side, 109, 137))
      position[i + 1] += 5 * upper * smooth(position[i + 2], -52, -26)
      position[i + 2] += 2 * upper * smooth(position[i + 2], -5, 25)
    }
  }
  const g = new T.BufferGeometry()
  g.setIndex(original.index)
  g.setAttribute('position', new T.BufferAttribute(position, 3))
  g.setAttribute('normal', new T.BufferAttribute(normal, 3, true))
  for (const key of ['uv', 'ambient', 'lumen']) g.setAttribute(key, original.attributes[key])
  g.computeBoundingBox()
  return g
}

export async function loadMuscle(progressive = false) {
  const [study, fit] = await Promise.all([
    loadHeart('muscle', null, progressive),
    meshBytes(progressive ? 'parts/fit-base' : 'muscle-fit'),
  ])
  const [high, low, size] = new Uint32Array(fit, 0, 3)
  if (progressive) {
    const base = registered(study.low, new Uint8Array(fit, 12), low)
    return {
      study,
      low: base,
      high: base,
      async refine() {
        const bytes = await meshBytes('parts/fit-detail')
        await study.refine?.()
        this.high = registered(study.high, new Uint8Array(bytes), high)
        delete this.refine
      },
    }
  }
  return {
    study,
    high: registered(study.high, new Uint8Array(fit, 12, size), high),
    low: registered(study.low, new Uint8Array(fit, 12 + size), low),
  }
}
