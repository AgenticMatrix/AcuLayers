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
  const g = new T.BufferGeometry()
  g.setIndex(original.index)
  g.setAttribute('position', new T.BufferAttribute(position, 3))
  g.setAttribute('normal', new T.BufferAttribute(normal, 3, true))
  for (const key of ['uv', 'ambient', 'lumen']) g.setAttribute(key, original.attributes[key])
  g.computeBoundingBox()
  return g
}

export async function loadMuscle() {
  const [study, fit] = await Promise.all([loadHeart('muscle'), meshBytes('muscle-fit')])
  const [high, low, size] = new Uint32Array(fit, 0, 3)
  return {
    study,
    high: registered(study.high, new Uint8Array(fit, 12, size), high),
    low: registered(study.low, new Uint8Array(fit, 12 + size), low),
  }
}
