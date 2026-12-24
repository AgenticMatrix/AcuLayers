// Whole-body mesh audit. Run with --strict to fail on any unresolved contact.
// Measurements use the viewer's registered overview meshes, not the isolated studies.
import { strict as assert } from 'node:assert'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'vite'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { loadGeometry } from '../src/atlas.js'
import { femaleGeometry, femaleLandmark, sexFor, showModel } from '../src/female.js'
import { chestExcursion, moveChestPoint } from '../src/organ-motion.js'
import { Vasculature } from '../src/vessels.js'

globalThis.document = { getElementById: () => null }
globalThis.fetch = async (path) => new Response(readFileSync('public/' + path))
globalThis.createImageBitmap = async () => ({ close() {} })
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const { loadAssembly } = await server.ssrLoadModule('/src/assembled.js')
const { animateHeart } = await server.ssrLoadModule('/src/heart.js')
await server.close()
const assembly = await loadAssembly()
const root = new T.Group()
assembly.attach(root)
const atlas = await loadGeometry()
const ranges = new Map()
const paths = []
const network = new Vasculature(root, assembly.fit, (p, key, first, end) => {
  if (!ranges.has(key)) ranges.set(key, [])
  const id = paths.push(p)
  ranges.get(key).push({ id, first, end })
})
const identity = new T.Matrix4()
const point = new T.Vector3(),
  delta = point.clone(),
  seed = new T.Vector3(0.37, 0.23, 0.27)
const { smoothstep } = T.MathUtils
const directory = 'work/vascular-audit'
mkdirSync(directory, { recursive: true })
const issues = [],
  contacts = [],
  adjacent = [],
  counts = []
const treeFor = (g) => {
  const mesh = new T.BufferGeometry()
  mesh.setAttribute('position', g.attributes.position.clone())
  mesh.setIndex(g.index.clone())
  return new MeshBVH(mesh)
}

function vesselsFor(sex) {
  const groups = []
  for (const [key, { mesh, regions, type }] of network.batches) {
    const only = regions.length === 1 && sexFor(regions[0])
    if (only && only !== sex) continue
    showModel(mesh, sex === 'female')
    const ids = new Uint16Array(mesh.geometry.attributes.position.count)
    for (const { id, first, end } of ranges.get(key)) ids.fill(id, first, end)
    assert(!ids.includes(0), key)
    const tree = treeFor(mesh.geometry)
    groups.push({ key, mesh, regions, type, tree, idAt: (i) => ids[tree.geometry.index.getX(i * 3)] })
  }
  return groups
}

// Reproduce vertex offsets at the requested time. The reference pose has
// no shader enlargement, so intrinsic and zoom-dependent contacts stay distinct.
function deform(vessels, layers, female, t, pixel) {
  const chest = new T.Vector2(t == null ? 0 : chestExcursion(t), Number(female))
  for (const { g, tree, name } of layers) {
    if (name === 'skull') continue
    const out = tree.geometry.attributes.position
    for (let i = 0; i < out.count; i++) {
      moveChestPoint(point.fromBufferAttribute(g.attributes.position, i), chest)
      out.setXYZ(i, point.x, point.y, point.z)
    }
    tree.refit()
  }
  if (t == null) return
  const joint = new T.Vector3().fromArray(female ? femaleLandmark([4, 1260, 17]) : [4, 1260, 17])
  const beat = animateHeart({ material: { uniforms: { squeeze: {}, atrial: {} } } }, t, true)
  for (const { tree, mesh, type } of vessels) {
    const { position, route, normal, inspiration } = mesh.geometry.attributes
    const out = tree.geometry.attributes.position
    for (let i = 0; i < out.count; i++) {
      point.fromBufferAttribute(position, i)
      const distance = route.getX(i),
        r = route.getY(i)
      const wave =
        type === 'A' || type === 'P' ? 0.014 * Math.sin(2 * Math.PI * (t * 1.2 - distance / 188)) : 0
      const tissue = 0.019 * Math.sin(distance * 0.147) + 0.016 * Math.sin(point.dot(seed))
      const shift = (1 - smoothstep(point.distanceTo(joint), 8, 26)) * beat
      if (inspiration) point.addScaledVector(delta.fromBufferAttribute(inspiration, i), chest.x)
      point.addScaledVector(delta.set(0.23, 4.65, -1.16), shift)
      point.addScaledVector(
        delta.fromBufferAttribute(normal, i),
        r * (wave + tissue) + pixel * 0.245 * smoothstep(r, 0.2, 1.35),
      )
      out.setXYZ(i, point.x, point.y, point.z)
    }
    tree.refit()
  }
}

function inspect(sex, frame, vessels, layers) {
  const found = new Map()
  function compare(a, b, kind) {
    a.tree.bvhcast(b.tree, identity, {
      intersectsTriangles: (x, y, i, j) => {
        if (!x.intersectsTriangle(y)) return false
        const id = a.idAt(i),
          other = b.idAt?.(j)
        const key = kind + '-' + id + '-' + other
        if (!found.has(key)) {
          const path = paths[id - 1],
            p = paths[other - 1]
          const row = [
            sex,
            frame,
            kind,
            id,
            path.type,
            path.region,
            other || '',
            p?.type || '',
            p?.region || '',
            ...x
              .getMidpoint(point)
              .toArray()
              .map((x) => x.toFixed(1)),
          ]
          found.set(key, kind)
          issues.push(row)
        }
        return false
      },
    })
  }
  for (const [i, v] of vessels.entries()) {
    for (const b of layers) compare(v, b, b.name)
    for (const other of vessels.slice(i + 1)) {
      if (v.type !== other.type) compare(v, other, 'cross')
    }
  }
  const total = [
    sex,
    frame,
    ...['skin', 'skeleton', 'skull', 'cross'].map((k) => [...found.values()].filter((x) => x === k).length),
  ]
  counts.push(total)
  console.log(total.join(' '))
}

// A surface contact is only a coarse prerequisite. It cannot verify the
// correct hilum, segmental distribution or a capillary connection.
function organContacts(sex, vessels) {
  const results = new Map()
  const trunks = vessels.filter((v) =>
    ['A:aorta', 'V:cava', 'A:iliac', 'V:iliac', 'A:neck', 'V:neck'].includes(v.key),
  )
  const seen = new Set()
  for (const m of assembly.meshes) {
    const organ = m.name === 'stomachShell' ? 'stomach' : m.name
    if (sexFor(organ) && sexFor(organ) !== sex) continue
    const selected = vessels.filter((v) => v.regions.includes(organ))
    showModel(m, sex === 'female', true)
    const g = m.geometry.clone().applyMatrix4(m.matrix)
    const tree = new MeshBVH(g)
    // Keep incidental contacts separate from expected organ supply/drainage.
    // A surface hit alone cannot distinguish a natural hiatus from a collision.
    for (const v of trunks) {
      if (selected.includes(v)) continue
      v.tree.bvhcast(tree, identity, {
        intersectsTriangles: (a, b, i) => {
          const id = v.idAt(i)
          const key = organ + ',' + id
          if (!seen.has(key) && a.intersectsTriangle(b)) {
            seen.add(key)
            const xyz = a.getMidpoint(point).toArray().map((x) => x.toFixed(1))
            adjacent.push([sex, id, v.key, organ, ...xyz])
          }
          return false
        },
      })
    }
    for (const v of selected) {
      const key = organ + ',' + v.type
      if (results.get(key)) continue
      const hit = tree.bvhcast(v.tree, identity, { intersectsTriangles: (a, b) => a.intersectsTriangle(b) })
      results.set(key, Boolean(hit))
    }
  }
  assert(results.size > 30)
  for (const [key, ok] of results) contacts.push([sex, ...key.split(','), ok ? '接触' : '未检出接触'])
  console.log(
    sex,
    'organ / type pairs',
    results.size,
    'without contact',
    [...results].filter(([, ok]) => !ok).map(([key]) => key),
  )
}
for (const sex of ['male', 'female']) {
  const female = sex === 'female'
  const vessels = vesselsFor(sex)
  const layers = ['skin', 'skeleton', 'skull'].map((name) => {
    const g = female
      ? femaleGeometry(atlas[name], { skin: name === 'skin', skeleton: name === 'skeleton' })
      : atlas[name]
    return { name, g, tree: treeFor(g) }
  })
  organContacts(sex, vessels)
  for (const [t, pixel] of [
    [null, 0],
    [0, 0.4],
    [0.8, 0.4],
    [1.6, 0.4],
    [3, 0.4],
    [1.6, 3],
  ]) {
    const frame = t == null ? 'rest' : t + 's@' + pixel
    deform(vessels, layers, female, t, pixel)
    inspect(sex, frame, vessels, layers)
  }
}
function csv(file, header, rows) {
  writeFileSync(
    directory + '/' + file + '.csv',
    '\uFEFF' + header + '\n' + rows.map((row) => row.join(',')).join('\n') + '\n',
  )
}
csv('summary', '模型,帧,皮肤相交路径,躯干四肢及颈椎相交路径,颅骨相交路径,不同血管类型相交对', counts)
csv('contacts', '模型,器官,血管类型,管壁与器官表面', contacts)
csv('adjacent', '模型,路径序号,主干分组,邻近器官,代表三角形中心X_毫米,Y_毫米,Z_毫米', adjacent)
csv(
  'intersections',
  '模型,帧,相交类别,路径序号,血管类型,区域,另一路径序号,另一类型,另一区域,代表三角形中心X_毫米,Y_毫米,Z_毫米',
  issues,
)
if (
  process.argv.includes('--strict') &&
  (issues.length || adjacent.length || contacts.some((row) => row[3] === '未检出接触'))
)
  process.exitCode = 1
