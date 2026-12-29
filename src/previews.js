import * as T from 'three'
import { heartMesh } from './heart'
import { heartOrigin, heartScale } from './circulation'
import { material } from './atlas'

// A single offscreen renderer supplies all catalogue and lesson illustrations.
export function previews(geo, micro, hearts, network) {
  const r = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true })
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 5000)
  cam.position.z = 2000
  const holder = new T.Group()
  scene.add(holder)
  const sources = {}
  const cache = new Map()
  for (const [key, g] of Object.entries(geo)) {
    const m = (sources[key] = new T.Mesh(g, material(key)))
    if (key.startsWith('lung')) {
      m.material.uniforms.alpha.value = 0.91
      m.renderOrder = 7
      m.material.depthWrite = false
    }
    if (key === 'crown' || key === 'cardiac') m.material.uniforms.expand.value = 0.3
  }
  Object.assign(sources, micro.sample)
  sources.exterior = heartMesh(hearts.heart, false)

  const render = (item, large, section = false) => {
    if (section && !sources.interior) sources.interior = heartMesh(hearts.open, false)
    const key = item.id + large + section
    if (cache.has(key)) return cache.get(key)
    const sz = large ? 416 : 112
    r.setSize(sz, sz, false)
    holder.clear()
    const parts = ['heart', 'total'].includes(item.id) ? [section ? 'interior' : 'exterior'] : [...item.parts]
    if (item.id === 'lung') parts.push('trachea')
    const box = new T.Box3()
    const center = new T.Vector3(),
      ext = new T.Vector3()
    if (['pulm', 'body'].includes(item.id)) {
      const lung = item.id === 'pulm'
      const heart = sources.exterior.clone()
      heart.scale.setScalar(heartScale)
      heart.position.fromArray(heartOrigin)
      holder.add(heart)
      for (const b of network.batches.values()) {
        if (lung !== ['P', 'R'].includes(b.type) || ['uterus', 'ovary'].includes(b.regions[0])) continue
        const m = b.mesh.clone()
        m.material = m.material.clone()
        m.material.uniforms.enabled.value = 0
        m.material.uniforms.studying.value = 0
        m.material.uniforms.alpha.value = 1
        m.material.uniforms.accent.value = 1
        m.material.depthWrite = true
        m.visible = true
        holder.add(m)
      }
      holder.rotation.set(0, 0, 0)
      box.setFromObject(holder, true)
    } else
      for (const part of parts) {
        const m = sources[part].clone()
        m.visible = true
        holder.add(m)
        box.union(m.geometry.boundingBox)
      }
    box.getCenter(center)
    box.getSize(ext)
    for (const m of holder.children) m.position.sub(center)
    const [rx, ry, rz] = {
      heart: section ? [0, 0, 0] : [0.08, -0.19, -0.02],
      total: [0.19, -0.35, -0.07],
      brain: [0.35, -0.93, 0.03],
      lung: [0.12, -0.16, 0],
      liver: [0.22, -0.31, -0.1],
      stomach: [0.06, -0.29, -0.21],
      gall: [0.1, 0.62, -0.15],
      pancreas: [0.56, 0.2, 0.13],
      red: [0.82, 0.1, 0.35],
      platelet: [0.8, 0.6, 0.3],
      spleen: [0.16, 0.95, -0.2],
      colon: [0.22, -0.15, 0],
      skeletal: [0, 0, 0],
      uterus: [1, 0, 0.2],
      skin: [0, -0.32, 0],
    }[item.id] || [0.1, -0.17, 0.04]
    holder.rotation.set(rx, ry, rz)
    const span = Math.max(ext.x, ext.y, ext.z) * 0.57
    cam.left = -span
    cam.right = span
    cam.top = span
    cam.bottom = -span
    cam.updateProjectionMatrix()
    r.render(scene, cam)
    const url = r.domElement.toDataURL('image/png')
    cache.set(key, url)
    return url
  }
  // Draw the actual registered layers. Static study thumbnails have a
  // different stance, and the skin study is a histological section.
  let muscle
  function bodyLayer(body, id, large, face, back) {
    const key = [body.activeModel, id, large, face, back].join('/')
    if (cache.has(key)) return cache.get(key)
    holder.clear()
    if (id === 'muscle' && !muscle) muscle = heartMesh(body.muscle.study).material
    const bounds = new T.Box3()
    for (const part of id === 'skeleton' ? ['skeleton', 'skull'] : [id]) {
      const g = body.geometry[part]
      const mat = part === 'muscle' ? muscle : material(part, part === 'skin' ? 'shell' : 'anatomy')
      mat.uniforms.female.value = Number(body.female)
      bounds.union(g.boundingBox)
      holder.add(new T.Mesh(g, mat))
    }
    const center = bounds.getCenter(new T.Vector3())
    if (face) center.fromArray(body.landmark([0, 1603, -12]))
    for (const m of holder.children) m.position.sub(center)
    holder.rotation.set(0, back ? Math.PI : face ? -0.36 : -0.12, 0)
    const extent = face ? 146 : bounds.getSize(new T.Vector3()).y * 0.56
    cam.left = -extent
    cam.right = extent
    cam.top = extent
    cam.bottom = -extent
    cam.updateProjectionMatrix()
    const size = large ? 416 : 112
    r.setSize(size, size, false)
    r.render(scene, cam)
    const url = r.domElement.toDataURL('image/png')
    cache.set(key, url)
    for (const m of holder.children) if (m.material !== muscle) m.material.dispose()
    return url
  }
  return { render, bodyLayer }
}
