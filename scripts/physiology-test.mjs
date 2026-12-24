// Exercise the actual registered meshes, with no browser or texture decoding.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { animateOrgan, moveAnchor, motions, breathing } from '../src/organ-motion.js'
import { showModel } from '../src/female.js'

globalThis.document = { getElementById: () => null }
globalThis.fetch = async (path) => new Response(readFileSync('public/' + path))
globalThis.createImageBitmap = async () => ({ close() {} })
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const { loadAssembly } = await server.ssrLoadModule('/src/assembled.js')
const { buildStudy } = await server.ssrLoadModule('/src/studies.js')
await server.close()
const assembly = await loadAssembly()
assembly.attach(new T.Group())

// Compute each frame from the original mesh. Refit only the acceleration
// structure. Keep the atlas triangle order and the rest pose untouched.
function specimen(mesh) {
  const g = new T.BufferGeometry()
  const rest = mesh.geometry.attributes.position
  const p = rest.clone()
  g.setAttribute('position', p)
  g.setIndex(mesh.geometry.index.clone())
  const v = new T.Vector3()
  return {
    name: mesh.name,
    g,
    at(t) {
      animateOrgan(mesh, t, true)
      for (let i = 0; i < rest.count; i++) {
        moveAnchor(mesh, i, v.fromBufferAttribute(rest, i)).applyMatrix4(mesh.matrix)
        p.setXYZ(i, v.x, v.y, v.z)
      }
      if (g.boundsTree) g.boundsTree.refit()
      else g.boundsTree = new MeshBVH(g)
      return g
    },
  }
}

// Signed swept mesh volume in mL is a geometry comparison, not spirometry.
function volume(g) {
  const a = new T.Vector3(),
    b = a.clone(),
    c = a.clone()
  const p = g.attributes.position,
    f = g.index.array
  let sum = 0
  for (let i = 0; i < f.length; i += 3) {
    a.fromBufferAttribute(p, f[i])
    b.fromBufferAttribute(p, f[i + 1])
    c.fromBufferAttribute(p, f[i + 2])
    sum += a.dot(b.cross(c))
  }
  return sum / 6000
}
function excursion(lung) {
  const end = volume(lung.at(0))
  const peak = volume(lung.at(1.6))
  assert(end < volume(lung.at(0.8)) && volume(lung.at(3)) < peak)
  assert(Math.abs(volume(lung.at(4)) - end) < 0.01)
  return peak - end
}
const identity = new T.Matrix4()
const keys = ['lung', 'diaphragm', 'liver', 'stomachShell']
const times = [...Array.from({ length: 20 }, (_, i) => i), 1.6, 5.6, 9.6, 13.6, 17.6]
assert.equal(60 / motions.lung.period, 15)
assert.equal(60 / motions.stomach.period, 3)
assert.equal(breathing(0), 0)
assert.equal(breathing(1.6), 1)
const study = await buildStudy('lung')
study.updateMatrix()
const isolated = excursion(specimen(study))
console.log('Isolated lung mesh volume change (mL)', isolated.toFixed(1))
for (const key of ['stomach', 'stomachShell']) {
  const m = await buildStudy(key)
  const c = m.geometry.attributes.contraction
  const distal = [],
    fundus = []
  // Follow one crest through three sampled rings, across the cycle boundary.
  const samples = [0.28, 0.52, 0.78].map((u) => ({ u, i: -1, d: 0 }))
  for (let i = 0; i < c.count; i++) {
    const u = c.getW(i) / motions[key].cycles
    const d = new T.Vector3().fromBufferAttribute(c, i).multiply(m.scale).length()
    if (u > 0.65 && u < 0.9) distal.push(d)
    if (u === 0) fundus.push(d)
    for (const sample of samples)
      if (Math.abs(u - sample.u) < 0.002 && d > sample.d) Object.assign(sample, { i, d })
  }
  for (const { u, i, d } of samples) {
    assert(i >= 0 && d > 0)
    const peak = u * motions[key].cycles * motions[key].period
    const displacement = (t) => {
      animateOrgan(m, t, true)
      return moveAnchor(m, i, new T.Vector3()).multiply(m.scale).length()
    }
    assert(displacement(peak) > 0.99 * d)
    assert(displacement(peak + 10) < 0.01 * d)
    assert(displacement(peak + 20) > 0.99 * d)
  }
  assert(fundus.length && fundus.every((v) => v === 0))
  distal.sort((a, b) => a - b)
  const d = distal[Math.floor(0.95 * distal.length)]
  assert(d > 5 && d < 10, key + ' antral displacement')
  console.log(key, 'distal wall excursion, p95 (mm)', d.toFixed(1))
}
const meshes = keys.map((key) => assembly.parts.get(key)[0])
for (const key of keys) {
  await assembly.detail(key, () => {})
  assert(assembly.full[0], key)
  meshes.push(assembly.full[0])
}
for (const female of [false, true]) {
  const list = meshes.map((m) => {
    showModel(m, female, true)
    return specimen(m)
  })
  for (const offset of [0, keys.length]) {
    const delta = excursion(list[offset])
    if (!female) assert(Math.abs(delta / isolated - 1) < 0.05)
    assert(delta > 280 && delta < 550)
    const dome = list[offset + 1]
    const top = new T.Box3().setFromBufferAttribute(dome.at(0).attributes.position).max.y
    const drop = top - new T.Box3().setFromBufferAttribute(dome.at(1.6).attributes.position).max.y
    assert(drop > 12 && drop < 20)
    console.log(
      female ? 'female' : 'male',
      offset ? 'detail' : 'overview',
      delta.toFixed(1),
      'mL mesh change',
      drop.toFixed(1),
      'mm diaphragm descent',
    )
  }
  // Include mixed resolution pairs. Locating an organ replaces only its own mesh.
  for (const t of times) {
    for (const m of list) m.at(t)
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        if (i % keys.length === j % keys.length) continue
        const a = list[i],
          b = list[j]
        const hit = a.g.boundsTree.bvhcast(b.g.boundsTree, identity, {
          intersectsTriangles: (x, y) => x.intersectsTriangle(y),
        })
        assert(!hit, [female ? 'female' : 'male', a.name, i, b.name, j, t].join(' '))
      }
  }
  console.log(times.length, 'phases with no pairwise intersections at either resolution')
}
