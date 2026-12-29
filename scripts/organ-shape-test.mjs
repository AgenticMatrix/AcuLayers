// Compare each in-body study to itself immediately before contact correction.
// Values are mesh diagnostics in atlas space, not measurements of a patient.
import assert from 'node:assert/strict'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { placeOrgan, placePoint } from '../src/registration.js'
import { animateOrgan, moveAnchor } from '../src/organ-motion.js'
import { sources } from './organ-source.mjs'

function measure(mesh) {
  const g = mesh.geometry
  const p = g.attributes.position.clone().applyMatrix4(mesh.matrix)
  const f = g.index.array
  const box = new T.Box3()
  const a = new T.Vector3(),
    b = a.clone(),
    c = a.clone(),
    origin = a.clone()
  for (let i = 0; i < p.count; i++) origin.add(a.fromBufferAttribute(p, i))
  origin.divideScalar(p.count)
  let area = 0,
    volume = 0
  for (let i = 0; i < f.length; i += 3) {
    a.fromBufferAttribute(p, f[i])
    b.fromBufferAttribute(p, f[i + 1])
    c.fromBufferAttribute(p, f[i + 2])
    box.expandByPoint(a).expandByPoint(b).expandByPoint(c)
    b.sub(a).cross(c.sub(a))
    area += b.length() / 2
    volume += b.dot(a.sub(origin))
  }
  return { area, volume: Math.abs(volume / 6000), size: box.getSize(a), p }
}

// A bounding box cannot detect a hollowed-out lobe. Sum tissue intervals
// along anterior/posterior rays through the middle of each hemithorax.
function depths(mesh, positions) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', positions)
  g.setIndex(mesh.geometry.index.clone())
  const tree = new MeshBVH(g)
  const ray = new T.Ray(new T.Vector3(), new T.Vector3(0, 0, 1))
  const sums = []
  for (const side of [-1, 1]) {
    for (const y of [1270, 1300, 1330, 1360]) {
      let depth = 0
      for (let x = 54; x <= 90; x += 3) {
        ray.origin.set(side * x, y, -160)
        const hits = tree
          .raycast(ray, T.DoubleSide)
          .map((h) => h.distance)
          .sort((a, b) => a - b)
        for (let j = 1; j < hits.length; j += 2) depth += hits[j] - hits[j - 1]
      }
      sums.push(depth / 13)
    }
  }
  return sums
}

// A positive volume for the whole organ can hide a local fold. Check the
// orientation of the registration field around each overview vertex, before
// applying the body pose. Both detail levels use this same continuous field.
function checkOrientation(id, positions) {
  const point = new T.Vector3()
  const before = point.clone()
  const axes = [point.clone(), point.clone(), point.clone()]
  const step = 0.1
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i)
    for (let j = 0; j < 3; j++) {
      const value = point.getComponent(j)
      before.copy(point).setComponent(j, value - step)
      const after = axes[j].copy(point).setComponent(j, value + step)
      placePoint(id, after).sub(placePoint(id, before))
    }
    const determinant = axes[0].cross(axes[1]).dot(axes[2])
    if (!(determinant > 0)) assert.fail(id + ' registration folded at vertex ' + i)
  }
}

const failures = []
let level = 'overview'
let checked = 0
function compare(mesh) {
  const id = mesh.name
  // The cord is routed through the vertebral canal with a different root
  // topology, checked by the body contact audit. The tongue stays untouched.
  if (id === 'spinal' || id === 'tongue') return placeOrgan(mesh)
  const raw = measure(mesh)
  if (level === 'overview') {
    const key = id === 'eyes' ? (mesh.position.x < 0 ? 'eyeR' : 'eyeL') : id
    checkOrientation(key, raw.p)
  }
  placeOrgan(mesh)
  const fitted = measure(mesh)
  const volume = fitted.volume / raw.volume
  const area = fitted.area / raw.area
  const size = fitted.size.divide(raw.size).toArray()
  const label = level + ' ' + id
  console.log(
    label,
    'volume',
    volume.toFixed(3),
    'area',
    area.toFixed(3),
    'spans',
    size.map((n) => n.toFixed(2)).join(' '),
  )
  function check(name, value, low, high) {
    if (!(value >= low && value <= high)) failures.push([label, name, value])
  }
  check('volume', volume, id === 'lung' ? 0.94 : 0.89, 1.12)
  check('area', area, 0.88, 1.13)
  for (const span of size) check('span', span, 0.8, 1.2)
  if (id === 'lung') {
    const before = depths(mesh, raw.p)
    const after = depths(mesh, fitted.p)
    console.log('AP depth (mm)', before.map(Math.round), '->', after.map(Math.round))
    before.forEach((d, i) => check('lung section ' + i, after[i] / d, 0.78, 1.28))
  }
  checked++
}

const { assembly, loadHeart } = await sources(compare)
const scan = await loadHeart('lung')

// Compare to the isolated scan, before *any* of the atlas fitting stages.
// Whole-lung volume alone missed a bulge on one side of the sternum.
function checkLungContour(lung, original) {
  const source = original.attributes.position
  const fitted = lung.geometry.attributes.position
  assert.equal(fitted.count, source.count)
  const a = new T.Vector3()
  const b = new T.Vector3()
  const advance = [0, 0]
  const samples = [0, 0]
  let rightRimOffset = 0
  let rightRimSamples = 0
  for (let i = 0; i < source.count; i++) {
    a.fromBufferAttribute(source, i).applyMatrix4(lung.matrix)
    // The upper medial margin can kink laterally even without moving forward.
    // Atlas -X is the subject's right, on the left in the anterior view.
    const rightRim = a.x > -42 && a.x < -17 && a.y >= 1340 && a.y <= 1390 && a.z > 34
    const anterior = a.y >= 1270 && a.z >= 38 && Math.abs(a.x) >= 16
    if (!rightRim && !anterior) continue
    b.fromBufferAttribute(fitted, i).applyMatrix4(lung.matrix)
    if (rightRim) {
      rightRimOffset += Math.abs(b.x - a.x)
      rightRimSamples++
    }
    if (!anterior) continue
    const side = Number(a.x > 0)
    samples[side]++
    advance[side] = Math.max(advance[side], b.z - a.z)
    assert(a.distanceTo(b) < 20, 'Anterior lung contour displaced at vertex ' + i)
  }
  // Regression limits in atlas mm for this pair of scans.
  assert(samples.every((n) => n > 100))
  assert(advance[0] < 1 && advance[1] < 6, 'Anterior lung bulge ' + advance)
  assert(rightRimSamples > 100)
  const meanOffset = rightRimOffset / rightRimSamples
  assert(meanOffset < 1, 'Right upper lung margin shifted laterally by ' + meanOffset)
  console.log(level, 'mean right upper lung margin offset (mm)', meanOffset.toFixed(2))
  console.log(level, 'maximum anterior lung advance (mm)', advance.map((d) => d.toFixed(2)))
}
// The atlas and detailed study need the same occlusion at partial opacity.
// A second draw with a different pose would cause the same tearing during
// respiration, even if the geometry itself were intact.
const state = { id: 'lung', mode: 0, hidden: new Set(), layers: { organs: 90 } }
const body = { located: true, state, nodes: new Proxy({}, { get: () => ({}) }) }
function checkSelection(lung) {
  checkLungContour(lung, level === 'detail' ? scan.high : scan.low)
  for (state.sex of ['male', 'female']) {
    state.layers.organs = 90
    assembly.show(body)
    const depth = assembly.surfaces.get(lung)
    assert(lung.visible && depth?.visible)
    assert.equal(lung.material.uniforms.alpha.value, 0.9)
    assert.equal(depth.geometry, lung.geometry)
    assert(depth.matrix.equals(lung.matrix))
    assert.equal(depth.material.vertexShader, lung.material.vertexShader)
    assert.equal(depth.material.uniforms, lung.material.uniforms)
    assert(depth.material.depthWrite && !depth.material.colorWrite)
    assert(depth.renderOrder < lung.renderOrder)
    state.layers.organs = 100
    assembly.show(body)
    assert(!depth.visible && !lung.material.transparent && lung.material.depthWrite)
    state.layers.organs = 0
    assembly.show(body)
    assert(!depth.visible && !lung.visible)
  }
}
checkSelection(assembly.parts.get('lung')[0])
// Test both ends of each junction, including single-organ LOD changes.
const tract = ['food', 'stomachShell', 'bowel', 'colon']
let maxGap = 0
function seam(a, b, t) {
  animateOrgan(a, t, true)
  const { attributes, userData } = a.geometry
  const { ring } = userData.seams.find((s) => s.neighbor === b.name)
  return ring.map((i) => {
    const v = new T.Vector3().fromBufferAttribute(attributes.position, i)
    return moveAnchor(a, i, v).applyMatrix4(a.matrix)
  })
}
function checkJunctions() {
  const list = tract.map((k) => (assembly.key === k ? assembly.full : assembly.parts.get(k))[0])
  state.layers.organs = 100
  for (state.sex of ['male', 'female']) {
    assembly.show(body)
    for (const t of [0, 0.8, 1.6, 3, 5.6, 9.6, 13.6, 17.6]) {
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1],
          b = list[i]
        const left = seam(a, b, t),
          right = seam(b, a, t)
        assert.equal(left.length, right.length)
        for (const v of left) maxGap = Math.max(maxGap, Math.min(...right.map((w) => v.distanceTo(w))))
      }
    }
  }
}
checkJunctions()
level = 'detail'
for (const key of assembly.parts.keys()) {
  if (key === 'tongueMuscles') continue
  await assembly.detail(key, () => {})
  assert(assembly.full.length, key)
  if (key === 'lung') checkSelection(assembly.full[0])
  if (tract.includes(key)) checkJunctions()
}
await assembly.detail('heart', () => {})
assert.equal(assembly.surfaces.size, 1, 'Released detail must not keep a stale depth pass')
console.log('Maximum digestive seam separation (mm)', maxGap)
assert(maxGap < 0.01)
assert(checked >= 50)
assert.deepEqual(failures, [])
console.log(checked, 'registered organ meshes checked')
