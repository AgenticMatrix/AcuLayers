// Audit the triangles drawn in the whole body, including single-organ LOD swaps.
// Run with --quick for resting overviews only, --strict to fail on unresolved contacts.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'vite'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { sources } from './organ-source.mjs'
import { loadGeometry } from '../src/atlas.js'
import { heartOrigin, heartScale, archFit } from '../src/circulation.js'
import { femaleGeometry, femaleMuscle, femaleLandmark, chestScale, sexFor, showModel } from '../src/female.js'
import { animateOrgan, moveAnchor, chestExcursion, moveChestPoint } from '../src/organ-motion.js'

const quick = process.argv.includes('--quick')
const filter = process.argv
  .find((v) => v.startsWith('--only='))
  ?.slice(7)
  .split(',')
const dir = process.env.AUDIT_DIR || 'work/organ-audit'
mkdirSync(dir, { recursive: true })
const { assembly, meshes } = await sources()
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const { loadMuscle } = await server.ssrLoadModule('/src/muscle.js')
const { animateHeart } = await server.ssrLoadModule('/src/heart.js')
await server.close()
const atlas = await loadGeometry()
const muscle = await loadMuscle()
const heart = meshes('heart')[0]
heart.name = 'heart'
heart.material = { uniforms: { squeeze: {}, atrial: {} } }
const frames =
  quick || process.argv.includes('--rest') ? [null] : [null, 0, 0.3, 0.8, 1.6, 2.5, 3, 5.6, 9.6, 13.6, 17.6]
const id = new T.Matrix4(),
  point = new T.Vector3()
const latched = new Set(['skin', 'skeleton', 'skull', 'muscle'])
const rows = [],
  shapes = [],
  tests = new Map()
const folds = []
const pair = (a, b) => [a, b].sort().join('+')
// --only expands to all neighbours. --pair isolates a single interface
// through both poses, every animation phase and all applicable LOD swaps.
const requested = process.argv.find((v) => v.startsWith('--pair='))?.slice(7).split(',')
if (requested) assert(requested.length === 2 && !filter, 'Use --pair=heart,lung without --only')
const interfaceKey = requested && pair(...requested)
// Expected entries still go in contacts.csv. Limit them to the measured
// corridors of the two subjects so a new intersection elsewhere fails.
const entrance = new Map([
  ['bladder+ureter', ['输尿管膀胱入口', 22, 850, 910, -16, -6]],
  ['kidney+ureter', ['肾盂与集合系统', 68, 1018, 1126, -36, 3]],
  ['tongue+tongueMuscles', ['舌肌止点', 18, 1440, 1538, 1, 62]],
  ['skull+tongueMuscles', ['下颌与舌骨附着', 21, 1420, 1525, -11, 66]],
  ['ovary+uterus', ['卵巢与附件', 54, 829, 849, -40, -22]],
  ['skeleton+skull', ['枕寰关节', 25, 1471, 1564, -42, -13]],
  ['lung+trachea', ['支气管与肺内分支', 126, 1168, 1420, -78, 73]],
  ['brain+hindbrain', ['脑与后脑分界', 24, 1506, 1627, -75, -4]],
])
function entryContact(key, { min, max }) {
  const entry = entrance.get(key)
  if (!entry) return
  const [name, x, y0, y1, z0, z1] = entry
  if (min.x >= -x && max.x <= x && min.y >= y0 && max.y <= y1 && min.z >= z0 && max.z <= z1) return name
}
// Match the local-space vertex shader before applying the assembled heart pose.
function beatPosition(p, beat, atrial) {
  const smooth = T.MathUtils.smoothstep
  const base = 1 - smooth(p.y, -22, 14),
    apex = 1 - smooth(p.y, -60, -8),
    phase = base * beat,
    angle = apex * 0.107 * beat
  p.z -= (archFit.depth / heartScale) * smooth(p.y, archFit.start, archFit.end)
  const k = 1 - phase * 0.061 - atrial * 0.029 * smooth(p.y, -4, 13) * (1 - smooth(p.y, 18, 38))
  const c = Math.cos(angle),
    s = Math.sin(angle)
  p.set(
    (p.x * c - p.z * s) * k - apex * beat * 1.28,
    p.y + phase * (1.15 - 0.052 * p.y),
    (p.x * s + p.z * c) * k,
  )
}
function specimen(mesh, name, level, sex, primary = false) {
  const source = mesh.geometry,
    g = new T.BufferGeometry()
  const { position: original, kind } = source.attributes
  const p = original.clone()
  const { start, count } = source.drawRange
  const end = primary ? source.userData.primaryCount : start + count
  g.setIndex(new T.BufferAttribute(source.index.array.slice(start, end), 1))
  g.setAttribute('position', p)
  const shell = latched.has(name) && name !== 'skull'
  const seams = new Map(source.userData.seams?.map(({ neighbor, ring }) => [neighbor, new Set(ring)]))
  const moving = mesh.userData.motion || shell || mesh === heart
  let tree, box, lastExcursion
  function at(t) {
    if (tree && !moving) return
    // At the same phase of breathing the torso shell is unchanged.
    if (shell || (mesh.userData.motion && !mesh.userData.motion.profile?.width)) {
      const excursion = t === null ? 0 : chestExcursion(t)
      if (tree && lastExcursion === excursion) return
      lastExcursion = excursion
    }
    if (mesh.userData.motion) animateOrgan(mesh, t ?? 0, t !== null)
    const chest = new T.Vector2(t === null ? 0 : chestExcursion(t), Number(sex === 'female'))
    if (mesh === heart) animateHeart(mesh, t ?? 0, t !== null)
    for (let i = 0; i < p.count; i++) {
      point.fromBufferAttribute(original, i)
      if (mesh.userData.motion) moveAnchor(mesh, i, point)
      if (shell) moveChestPoint(point, chest)
      if (mesh === heart)
        beatPosition(point, mesh.material.uniforms.squeeze.value, mesh.material.uniforms.atrial.value)
      point.applyMatrix4(mesh.matrix)
      p.setXYZ(i, point.x, point.y, point.z)
    }
    if (tree) tree.refit()
    else tree = new MeshBVH(g, { indirect: true, maxLeafTris: 6, maxDepth: 60 })
    box = tree.getBoundingBox(new T.Box3())
    if (t === null) {
      const size = box.getSize(point)
      assert(
        size.toArray().every((v) => v > 0 && Number.isFinite(v)),
        name,
      )
      shapes.push([
        sex,
        name,
        level,
        g.index.count / 3,
        ...size.toArray(),
        ...box.getCenter(point).toArray(),
        ...box.min.toArray(),
        ...box.max.toArray(),
      ])
    }
  }
  return {
    name,
    mesh,
    g,
    seams,
    level,
    kind,
    at,
    moving,
    get tree() {
      return tree
    },
    get box() {
      return box
    },
  }
}
function jointFace(a, i, b) {
  const ring = a.seams.get(b.name)
  if (!ring) return false
  const n = a.tree.resolveTriangleIndex(i) * 3
  for (let k = 0; k < 3; k++) if (ring.has(a.g.index.getX(n + k))) return true
  return false
}
function separated(a, b, k) {
  return (
    Math.max(a.a[k], a.b[k], a.c[k]) < Math.min(b.a[k], b.b[k], b.c[k]) ||
    Math.min(a.a[k], a.b[k], a.c[k]) > Math.max(b.a[k], b.b[k], b.c[k])
  )
}
// A nested solid need not cut the outer surface. Three independent
// parity rays from a triangle centroid flag possible complete enclosure.
// Exclude intentional outer envelopes and the bronchial/cranial inserts.
function enclosed(a, b) {
  if (latched.has(a.name) || latched.has(b.name) || !a.box.containsBox(b.box)) return false
  const p = b.g.attributes.position
  const origin = new T.Vector3()
  for (let i = 0; i < 3; i++) origin.add(point.fromBufferAttribute(p, b.g.index.getX(i)))
  origin.divideScalar(3)
  return [
    [1, 0.23, 0.37],
    [0.18, 1, -0.43],
    [-0.24, 0.41, 1],
  ].every((axis) => {
    const ray = new T.Ray(origin, new T.Vector3(...axis).normalize())
    const hits = a.tree.raycast(ray, T.DoubleSide)
    return hits.length % 2 === 1
  })
}
function seamGap(a, b) {
  const left = a.seams.get(b.name),
    right = b.seams.get(a.name)
  if (!left || !right) return 0
  const p = new T.Vector3(),
    q = new T.Vector3()
  let max = 0
  for (const i of left) {
    p.fromBufferAttribute(a.g.attributes.position, i)
    let min = Infinity
    for (const j of right)
      min = Math.min(min, p.distanceToSquared(q.fromBufferAttribute(b.g.attributes.position, j)))
    max = Math.max(max, min)
  }
  return Math.sqrt(max)
}
function check(a, b, t, sex) {
  if (filter && !filter.includes(a.name) && !filter.includes(b.name)) return
  if (a.name === b.name || (t !== null && !a.moving && !b.moving)) return
  const key = pair(a.name, b.name)
  tests.set(sex, (tests.get(sex) || 0) + 1)
  const gap = seamGap(a, b)
  if (gap > 0.01)
    rows.push([
      sex,
      t ?? 'rest',
      a.name,
      a.level,
      b.name,
      b.level,
      0,
      0,
      '接环偏离',
      ...Array(6).fill(''),
      gap,
    ])
  if (!a.box.intersectsBox(b.box)) return
  const bounds = new T.Box3(),
    line = new T.Line3()
  let n = 0,
    rim = 0
  const slots = new Set()
  const slot = (s, i) => s.kind?.getX(s.g.index.getX(s.tree.resolveTriangleIndex(i) * 3)) ?? '-'
  a.tree.bvhcast(b.tree, id, {
    intersectsTriangles: (x, y, i, j) => {
      if (
        separated(x, y, 'y') ||
        separated(x, y, 'x') ||
        separated(x, y, 'z') ||
        !x.intersectsTriangle(y, line, true)
      )
        return false
      if (jointFace(a, i, b) && jointFace(b, j, a)) {
        const ring = a.seams.get(b.name)
        const r = a.tree.resolveTriangleIndex(i) * 3
        const l = b.tree.resolveTriangleIndex(j) * 3
        let touch = false
        for (let k = 0; k < 3; k++) {
          const u = a.g.index.getX(r + k)
          if (!ring.has(u)) continue
          const p = new T.Vector3().fromBufferAttribute(a.g.attributes.position, u)
          for (let h = 0; h < 3; h++)
            if (
              p.distanceToSquared(point.fromBufferAttribute(b.g.attributes.position, b.g.index.getX(l + h))) <
              1e-5
            )
              touch = true
        }
        if (touch) {
          rim++
          return false
        }
      }
      slots.add(slot(a, i) + '/' + slot(b, j))
      bounds.expandByPoint(line.start).expandByPoint(line.end)
      n++
      return false
    },
  })
  if (!n && !rim) {
    if (!entrance.has(key) && (enclosed(a, b) || enclosed(b, a)))
      rows.push([sex, t ?? 'rest', a.name, a.level, b.name, b.level, 0, 0, '疑似包埋', ...Array(7).fill('')])
    return
  }
  // Only the urethral duct may run through the gland. Treat any
  // bladder-wall / gland crossing as a separate, unresolved collision.
  const duct = key === 'bladder+prostate' && Array.from(slots).every((s) => s === '11/2' || s === '2/11')
  const state = !n ? '共用接环' : duct ? '前列腺段尿道' : entryContact(key, bounds) || '待核'
  rows.push([
    sex,
    t ?? 'rest',
    a.name,
    a.level,
    b.name,
    b.level,
    n,
    rim,
    state,
    ...(n ? [...bounds.min.toArray(), ...bounds.max.toArray()] : Array(6).fill('')),
    Array.from(slots).join(' '),
  ])
}
// Advisory same-wall check. Imported tissues can have multiple overlapping
// sections inside one organ. Exclude shared vertices and near-point contacts.
function checkWall(item, sex) {
  const slot = { bowel: 6, colon: 19, diaphragm: 7, gall: 14, ureter: 2, food: 7, bladder: 19, stomach: 19 }[
    item.name
  ]
  if (slot === undefined) return
  const { g, kind, tree } = item
  const wall = (i) => kind.getX(g.index.getX(tree.resolveTriangleIndex(i) * 3)) === slot
  let count = 0
  const line = new T.Line3()
  tree.bvhcast(tree, id, {
    intersectsTriangles: (a, b, i, j) => {
      if (i >= j || !wall(i) || !wall(j)) return false
      for (const v of [a.a, a.b, a.c])
        for (const w of [b.a, b.b, b.c]) if (v.distanceToSquared(w) < 0.00001) return false
      if (a.intersectsTriangle(b, line, true) && line.distance() > 0.05) count++
      return false
    },
  })
  folds.push([sex, item.name, count])
}
function csv(file, header, values) {
  writeFileSync(
    dir + '/' + file + '.csv',
    '\uFEFF' +
      header +
      '\n' +
      values.map((row) => row.map((v) => (typeof v === 'number' ? +v.toFixed(3) : v)).join(',')).join('\n') +
      '\n',
  )
}
for (const sex of ['male', 'female']) {
  const female = sex === 'female'
  const skin = female ? femaleGeometry(atlas.skin, { skin: true }) : atlas.skin
  const shell = {
    skin,
    skull: female ? femaleGeometry(atlas.skull) : atlas.skull,
    skeleton: female ? femaleGeometry(atlas.skeleton, { skeleton: true }) : atlas.skeleton,
    muscle: female ? femaleMuscle(muscle.high, skin, 144) : muscle.high,
  }
  const base = Object.entries(shell).map(([name, g]) => specimen(new T.Mesh(g), name, 'atlas', sex))
  heart.position.fromArray(female ? femaleLandmark(heartOrigin) : heartOrigin)
  heart.scale.fromArray(female ? chestScale : [1, 1, 1]).multiplyScalar(heartScale)
  heart.updateMatrix()
  base.push(specimen(heart, 'heart', 'atlas', sex))
  const make = (m, key, level, primary = false) => {
    showModel(m, female, true)
    const name =
      key === 'tongueMuscles' ? key : key === 'eyes' ? (m.position.x < 0 ? 'eyeR' : 'eyeL') : m.name
    return specimen(m, name, level, sex, primary)
  }
  const replacements = { trachea: 'lung', hindbrain: 'brain' }
  for (const [key, list] of assembly.parts)
    if (!replacements[key])
      for (const m of list) {
        if (!sexFor(m.name) || sex === sexFor(m.name)) base.push(make(m, key, 'atlas'))
      }
  const scenarios = []
  const add = (a, b) => {
    if (a.name !== b.name && (!interfaceKey || pair(a.name, b.name) === interfaceKey)) scenarios.push([a, b])
  }
  for (const [i, a] of base.entries()) for (const b of base.slice(i + 1)) add(a, b)
  const instances = [...base]
  const coarseMuscle = specimen(
    new T.Mesh(female ? femaleMuscle(muscle.low, skin, 68) : muscle.low),
    'muscle',
    'coarse',
    sex,
  )
  for (const other of base) add(coarseMuscle, other)
  instances.push(coarseMuscle)
  if (!quick) {
    for (const [key, list] of assembly.parts) {
      if (key === 'tongueMuscles' || (sexFor(key) && sexFor(key) !== sex)) continue
      const alt = replacements[key]
      await assembly.detail(key, () => {})
      assert(assembly.full.length, key)
      const group = assembly.full.map((m) => make(m, key, 'detail'))
      if (alt) {
        group.push(make(assembly.parts.get(alt)[0], alt, 'split', true))
        group.push(make(list[0], key, 'split'))
      }
      const others = base.filter((b) => !group.some((a) => a.name === b.name))
      for (const [i, a] of group.entries()) {
        for (const b of others) add(a, b)
        for (const b of group.slice(i + 1)) add(a, b)
      }
      instances.push(...group)
    }
  }
  const active = requested && !process.argv.includes('--walls') ? new Set(scenarios.flat()) : instances
  const excursions = new Set()
  for (const t of frames) {
    for (const item of active) item.at(t)
    if (t === null && process.argv.includes('--walls')) for (const item of base) checkWall(item, sex)
    // The same respiratory displacement gives identical shell geometry.
    const phase = t === null ? 0 : chestExcursion(t)
    for (const [a, b] of scenarios) {
      if (latched.has(a.name) && latched.has(b.name) && excursions.has(phase)) continue
      check(a, b, t, sex)
    }
    excursions.add(phase)
    csv(
      'overview-' + sex,
      '模型,秒,甲,精度,乙,精度,相交面片对,共环接触,分类,X小,Y小,Z小,X大,Y大,Z大,材质组合或接环偏离毫米',
      rows.filter((r) => r[0] === sex && r[3] === 'atlas' && r[5] === 'atlas'),
    )
    csv(
      'progress',
      '模型,秒,甲,精度,乙,精度,相交面片对,共环接触,分类,X小,Y小,Z小,X大,Y大,Z大,材质组合或接环偏离毫米',
      rows,
    )
    console.log(sex, t, tests.get(sex))
  }
  console.log(sex, tests.get(sex), 'pair checks')
}
if (folds.length) csv('walls', '模型,结构,同一壁材质下非相邻面相交对', folds)
csv(
  'contacts',
  '模型,秒,甲,精度,乙,精度,相交面片对,共环接触,分类,X小,Y小,Z小,X大,Y大,Z大,材质组合或接环偏离毫米',
  rows,
)
csv('shapes', '模型,结构,精度,三角面,宽,高,深,中心X,中心Y,中心Z,X小,Y小,Z小,X大,Y大,Z大', shapes)
for (const sex of ['male', 'female']) {
  const pending = rows.filter((r) => r[0] === sex && ['待核', '接环偏离', '疑似包埋'].includes(r[8]))
  const pairs = new Set(pending.map((r) => pair(r[2], r[4])))
  console.log(sex, pairs.size, 'unresolved pairs', ...pairs)
  if (pairs.size && process.argv.includes('--strict')) process.exitCode = 1
}

if (requested) assert(tests.get('male') || tests.get('female'), 'No matching pair ' + interfaceKey)
