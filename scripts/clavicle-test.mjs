// Test the actual swept tubes against the moving shoulder girdle, in atlas mm.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { loadGeometry } from '../src/atlas.js'
import { femalePoint, showModel } from '../src/female.js'
import { chestExcursion, moveChestPoint } from '../src/organ-motion.js'
import { Vasculature } from '../src/vessels.js'

const { skeleton } = await loadGeometry(readFileSync('public/models/atlas.bin').buffer)
// The diaphragm fit has zero displacement above y=1340. The respiratory
// branches still receive their normal lung motion from Vasculature.
const network = new Vasculature(new T.Group(), () => {})
const identity = new T.Matrix4()
const point = new T.Vector3(),
  delta = new T.Vector3()

// Retain triangles touching the test area, including those straddling an edge.
// Give the skeleton a wider margin for the shoulder and for breathing motion.
function section(g, margin = 0) {
  const { position: p } = g.attributes
  const inside = (i) =>
    p.getY(i) >= 1340 - margin && p.getY(i) <= 1445 + margin && Math.abs(p.getX(i)) <= 190 + margin
  const indices = [],
    f = g.index.array
  for (let i = 0; i < f.length; i += 3) {
    if (inside(f[i]) || inside(f[i + 1]) || inside(f[i + 2])) indices.push(f[i], f[i + 1], f[i + 2])
  }
  if (!indices.length) return null
  const source = [...new Set(indices)]
  const target = new Map(source.map((i, j) => [i, j]))
  const mesh = new T.BufferGeometry()
  const out = new T.BufferAttribute(new Float32Array(source.length * 3), 3)
  mesh.setAttribute('position', out)
  mesh.setIndex(indices.map((i) => target.get(i)))
  return (chest, posed = g) => {
    const { position, route, normal, inspiration } = posed.attributes
    assert.equal(position.count, p.count)
    for (const [j, i] of source.entries()) {
      point.fromBufferAttribute(position, i)
      if (chest.y && !route) femalePoint(point)
      if (route) {
        if (inspiration) point.addScaledVector(delta.fromBufferAttribute(inspiration, i), chest.x)
        // Upper bound on the pulse and the wall texture at any zoom.
        const r = route.getY(i)
        const swell = (0.014 + 0.019 + 0.016) * r
        point.addScaledVector(delta.fromBufferAttribute(normal, i), swell)
      } else moveChestPoint(point, chest)
      out.setXYZ(j, point.x, point.y, point.z)
    }
    if (mesh.boundsTree) mesh.boundsTree.refit()
    else mesh.boundsTree = new MeshBVH(mesh)
    return mesh.boundsTree
  }
}

const bones = section(skeleton, 40)
const vessels = new Map()
for (const [key, { mesh }] of network.batches) {
  const at = section(mesh.geometry)
  if (at) vessels.set(key, at)
}
for (const key of ['A:aorta', 'V:cava', 'A:arm', 'V:arm', 'A:neck', 'V:neck']) assert(vessels.has(key), key)
for (const female of [false, true]) {
  // The registered arm and neck have their own cross-sections. Select
  // the same variant as the viewer while retaining the atlas face IDs.
  for (const name of vessels.keys()) showModel(network.batches.get(name).mesh, female)
  for (const phase of [0, chestExcursion(0), chestExcursion(0.8), chestExcursion(1.6)]) {
    const chest = new T.Vector2(phase, Number(female))
    const bone = bones(chest)
    for (const [name, at] of vessels) {
      const hit = bone.bvhcast(at(chest, network.batches.get(name).mesh.geometry), identity, {
        intersectsTriangles: (a, b) => a.intersectsTriangle(b),
      })
      assert(!hit, `${female ? 'female' : 'male'} ${name} intersects bone at chest excursion ${phase}`)
    }
  }
}
console.log('Clavicles and upper sternum clear of vessels on both models at rest and during breathing')
