import * as T from 'three'
import { heartMesh, animateHeart } from './heart'
import { releaseModel } from './female'
import { destroyStudy } from './studies'
import { lungPortrait } from './pulmonary'
import { organPortrait } from './organ-beds'
import { regionalBeds } from './regional-beds'

// These materials and geometries belong to a different renderer from the
// body. Only the heart textures and the vascular buffers are borrowed.
export function disposeField(model) {
  if (!model) return
  const meshes = []
  model.group.traverse((obj) => {
    if (obj.geometry) meshes.push(obj)
  })
  const disposed = new Set()
  for (const m of meshes) {
    if (m.userData.portrait) {
      releaseModel(m)
      disposed.add(m.material)
      destroyStudy(m)
      continue
    }
    for (const resource of [m.material, !m.userData.shared && m.geometry]) {
      if (resource && !disposed.has(resource)) {
        resource.dispose()
        disposed.add(resource)
      }
    }
    if (m.isInstancedMesh) m.dispose()
  }
}

export async function loadPortrait(body, id, stream) {
  const female = body.female
  const lung = id === 'lung' || id === 'pulm'
  if ((await stream.bed(lung ? 'lung' : id)) === false) throw new Error('血管数据加载失败')
  if (regionalBeds[id]) return organPortrait(body, id)
  if (id === 'heart') {
    if ((await stream.refineHeart()) === false) throw new Error('心脏精细模型加载失败')
    const heart = heartMesh(body.hearts.heart)
    heart.userData.shared = true
    const portrait = organPortrait(body, id, [heart])
    const update = portrait.update
    portrait.update = (t) => {
      update(t)
      animateHeart(heart, t, body.state.flow)
    }
    return portrait
  }
  const owned = []
  async function study(key) {
    const parts = await body.assembly.portrait(key, female)
    if (!parts.length) throw new Error('缺少特写模型 ' + key)
    for (const m of parts) {
      m.userData.portrait = true
      owned.push(m)
    }
    return parts
  }
  try {
    const shells = await study(lung ? 'lung' : id)
    if (lung) return lungPortrait(body, shells[0], (await study('trachea'))[0])
    return organPortrait(body, id, shells)
  } catch (error) {
    for (const mesh of owned) {
      releaseModel(mesh)
      destroyStudy(mesh)
    }
    throw error
  }
}
