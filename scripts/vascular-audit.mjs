// Whole-body mesh audit. Run with --strict to fail on any unresolved contact.
// Use the viewer's registered overview meshes and both resolutions of the lungs.
import { strict as assert } from 'node:assert'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'vite'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { loadGeometry, oralBones } from '../src/atlas.js'
import { femaleGeometry, femaleLandmark, sexFor, showModel } from '../src/female.js'
import { animateOrgan, chestExcursion, moveAnchor, moveChestPoint } from '../src/organ-motion.js'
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
const network = new Vasculature(root, assembly.fit, (p, key, first, end, sides) => {
  if (!ranges.has(key)) ranges.set(key, [])
  const id = paths.push(p)
  ranges.get(key).push({ id, first, end, sides })
})
const identity = new T.Matrix4()
const point = new T.Vector3(),
  delta = point.clone(),
  seed = new T.Vector3(0.37, 0.23, 0.27)
const { smoothstep } = T.MathUtils
const directory = 'work/vascular-audit'
mkdirSync(directory, { recursive: true })
const incidental = [],
  issues = [],
  contacts = [],
  adjacent = [],
  diameters = [],
  counts = []
const treeFor = (g) => {
  const mesh = new T.BufferGeometry()
  mesh.setAttribute('position', g.attributes.position.clone())
  mesh.setIndex(g.index.clone())
  return new MeshBVH(mesh)
}

function vesselsFor(sex, include) {
  const groups = []
  for (const [key, { mesh, regions, type }] of network.batches) {
    if (include && !include.has(key)) continue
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

// Measure registered rings, not the source radii. The female warp can
// stretch and tilt a ring. Project its area onto the plane normal to the
// local centreline before converting it to an equivalent circular diameter.
function measureDiameters(sex, { key, mesh }, measured) {
  const { position, route } = mesh.geometry.attributes
  const a = new T.Vector3(),
    b = a.clone(),
    area = a.clone(),
    axis = a.clone()
  for (const { id, first, end, sides } of ranges.get(key)) {
    const path = paths[id - 1]
    // Even the thinnest rendered vessels must have a rounded cap. Its
    // final rings share the terminal flow phase and decrease in radius.
    for (let j = end - sides; j >= end - 3 * sides; j -= sides) {
      assert.equal(route.getX(j), route.getX(j - sides), 'Missing cap on path ' + id)
      assert(route.getY(j) < route.getY(j - sides), 'Invalid cap on path ' + id)
    }
    const center = (i) => {
      const c = new T.Vector3()
      for (let j = 0; j < sides; j++) c.add(a.fromBufferAttribute(position, i + j))
      return c.divideScalar(sides)
    }
    let i = first
    for (const [k, knot] of path.points.entries()) {
      const phase = Math.fround(knot.phase * (path.outward ? 1 : -1))
      while (i < end && route.getX(i) !== phase) i += sides
      assert(i < end, 'Missing ring for ' + id + '/' + k)
      const c = center(i)
      const start = k === 0 ? c : center(i - sides)
      const finish = k === path.points.length - 1 ? c : center(i + sides)
      axis.subVectors(finish, start).normalize()
      area.set(0, 0, 0)
      for (let j = 0; j < sides; j++) {
        a.fromBufferAttribute(position, i + j).sub(c)
        b.fromBufferAttribute(position, i + ((j + 1) % sides)).sub(c)
        area.add(a.cross(b))
      }
      const diameter = Math.sqrt((2 * Math.abs(area.dot(axis))) / Math.PI)
      assert(Number.isFinite(diameter) && diameter > 0, 'Collapsed ring ' + id + '/' + k)
      measured.set(knot, diameter)
      diameters.push([
        sex,
        id,
        path.type,
        path.region,
        k + 1,
        (2 * knot[3]).toFixed(2),
        diameter.toFixed(2),
        ...c.toArray().map((v) => v.toFixed(1)),
      ])
    }
  }
}

// Reproduce the animated wall offsets. Zoom no longer changes the mesh.
function deform(vessels, layers, female, t) {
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
      point.addScaledVector(delta.fromBufferAttribute(normal, i), r * (wave + tissue))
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

// A wall can graze an organ without the vessel traversing it. Count the
// distinct surface hits along its registered centreline as a second signal.
// Compound/open studies can yield several hits at an anatomical junction.
function centrelineHits(v, id, tree) {
  const { first, end, sides } = ranges.get(v.key).find((r) => r.id === id)
  const pos = v.tree.geometry.attributes.position
  const line = new T.Ray()
  const centre = new T.Vector3()
  const distances = []
  let travelled = 0
  for (let i = first; i < end; i += sides) {
    centre.setScalar(0)
    for (let j = i; j < i + sides; j++) centre.add(point.fromBufferAttribute(pos, j))
    centre.divideScalar(sides)
    if (i !== first) {
      line.direction.subVectors(centre, line.origin)
      const length = line.direction.length()
      if (length > 0) {
        line.direction.normalize()
        for (const hit of tree.raycast(line, T.DoubleSide, 0, length))
          distances.push(travelled + hit.distance)
        travelled += length
      }
    }
    line.origin.copy(centre)
  }
  distances.sort((a, b) => a - b)
  return distances.filter((s, i) => i === 0 || s - distances[i - 1] > 0.05).length
}

// A surface contact is only a coarse prerequisite. It cannot verify the
// correct hilum, segmental distribution or a capillary connection.
function organContacts(sex, vessels) {
  const results = new Map()
  const trunks = vessels.filter((v) =>
    ['A:aorta', 'V:cava', 'A:iliac', 'V:iliac', 'A:neck', 'V:neck'].includes(v.key),
  )
  const seen = new Set()
  for (const m of [...assembly.parts.values()].flat()) {
    const organ = m.name === 'stomachShell' ? 'stomach' : m.name
    if (sexFor(organ) && sexFor(organ) !== sex) continue
    const selected = vessels.filter((v) => v.regions.includes(organ))
    showModel(m, sex === 'female', true)
    const g = m.geometry.clone().applyMatrix4(m.matrix)
    const tree = new MeshBVH(g)
    // Keep incidental contacts separate from expected organ supply/drainage.
    // A surface hit alone cannot distinguish a natural hiatus from a collision.
    for (const v of vessels) {
      if (selected.includes(v)) continue
      v.tree.bvhcast(tree, identity, {
        intersectsTriangles: (a, b, i) => {
          const id = v.idAt(i)
          const key = organ + ',' + id
          if (!seen.has(key) && a.intersectsTriangle(b)) {
            seen.add(key)
            const xyz = a
              .getMidpoint(point)
              .toArray()
              .map((x) => x.toFixed(1))
            const row = [sex, id, v.key, organ, ...xyz]
            incidental.push([...row, centrelineHits(v, id, tree)])
            if (trunks.includes(v)) adjacent.push(row)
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
// The attached upper airway has its own blood supply. Use the same
// lung-only index range that the viewer draws with the trachea hidden.
function lungSurface(mesh, female) {
  showModel(mesh, female, true)
  const g = mesh.geometry
  const primary = g.userData.primaryCount
  assert(primary > 0 && primary < g.index.count)
  const surface = new T.BufferGeometry()
  surface.setAttribute('position', g.attributes.position.clone())
  surface.setIndex(new T.BufferAttribute(g.index.array.slice(0, primary), 1))
  return { mesh, tree: new MeshBVH(surface) }
}

const pulmonary = []
function inspectLung(sex, frame, t, level, { mesh, tree }, vessels) {
  const { position, inspiration } = mesh.geometry.attributes
  const excursion = t == null ? 0 : chestExcursion(t)
  const out = tree.geometry.attributes.position
  for (let i = 0; i < out.count; i++) {
    point
      .fromBufferAttribute(position, i)
      .addScaledVector(delta.fromBufferAttribute(inspiration, i), excursion)
      .applyMatrix4(mesh.matrix)
    out.setXYZ(i, point.x, point.y, point.z)
  }
  tree.refit()
  const crossed = new Set(),
    outside = []
  let checked = 0
  for (const v of vessels) {
    const wall = v.tree.geometry
    v.tree.bvhcast(tree, identity, {
      intersectsTriangles: (a, b, i) => {
        const id = v.idAt(i)
        if (crossed.has(id) || !a.intersectsTriangle(b)) return false
        const path = paths[id - 1]
        // Only the proximal pulmonary roots may cross the medial surface.
        // Stop that allowance at the first intrapulmonary landmark.
        if (path.region === 'lung' && !path.from) {
          const entry = path.points.find((p) => Math.abs(p[0]) >= 60)
          if (v.mesh.geometry.attributes.route.getX(wall.index.getX(3 * i)) < entry.distance) return false
        }
        crossed.add(id)
        return false
      },
    })
    if (!v.regions.includes('lung')) continue
    for (const { id, end, sides } of ranges.get(v.key)) {
      // Also detect a whole twig outside the lung without a surface hit.
      if (!insideTip(v, tree, end, sides)) outside.push(id)
      checked++
    }
  }
  assert.equal(checked, paths.filter((p) => p.region === 'lung').length)
  assert(checked > 0)
  pulmonary.push([
    sex,
    level,
    frame,
    checked,
    outside.length,
    crossed.size,
    outside.join(' '),
    [...crossed].join(' '),
  ])
}
// Surfaces which must remain separate from the great vessels, including
// the anterior crossings of the oesophagus and ureters. The diaphragm
// and retrohepatic cava require their own passage tests, not this rule.
const controls = ['food', 'trachea', 'thymus', 'pancreas', 'bowel', 'colon', 'ureter', 'kidneys']
const frames = [null, 0, 0.8, 1.6, 3]
const tissueChecks = []
function organSurface(mesh) {
  const { position, kind } = mesh.geometry.attributes
  const g = new T.BufferGeometry()
  g.setAttribute('position', position.clone())
  const index = mesh.geometry.index
  if (mesh.name === 'kidney') {
    // Use the renal capsule, not the vessels included in the study.
    const faces = []
    for (let i = 0; i < index.count; i += 3) {
      if (kind.getX(index.getX(i)) === 12) faces.push(index.getX(i), index.getX(i + 1), index.getX(i + 2))
    }
    assert(faces.length > 0)
    g.setIndex(faces)
  } else g.setIndex(index.clone())
  g.applyMatrix4(mesh.matrix)
  return new MeshBVH(g)
}

function inspectTissue(mesh, tree, sex, level, t, vessels) {
  const { position, inspiration, contraction } = mesh.geometry.attributes
  if (t !== null && (inspiration || contraction)) {
    animateOrgan(mesh, t, true)
    const out = tree.geometry.attributes.position
    for (let i = 0; i < position.count; i++) {
      moveAnchor(mesh, i, point.fromBufferAttribute(position, i)).applyMatrix4(mesh.matrix)
      out.setXYZ(i, point.x, point.y, point.z)
    }
    tree.refit()
  }
  const hits = new Set(),
    outside = []
  let checked = 0
  for (const v of vessels) {
    if (v.regions.includes('kidney')) {
      if (mesh.name !== 'kidney') continue
      for (const { id, end, sides } of ranges.get(v.key)) {
        if (!insideTip(v, tree, end, sides)) outside.push(id)
        checked++
      }
      continue
    }
    v.tree.bvhcast(tree, identity, {
      intersectsTriangles: (a, b, i) => {
        const id = v.idAt(i)
        if (!hits.has(id) && a.intersectsTriangle(b)) hits.add(id)
        return false
      },
    })
  }
  if (mesh.name === 'kidney') assert(checked > 0)
  tissueChecks.push([
    sex,
    level,
    mesh.name,
    t == null ? 'rest' : t + 's',
    checked,
    outside.join(' '),
    [...hits].join(' '),
  ])
}

// Evaluate the actual pipe ends after wall displacement. An outward-facing
// first hit from the cap centre means the tip is inside this organ.
const ray = new T.Ray(new T.Vector3(), new T.Vector3(0.082, 0.073, 1).normalize())
function insideTip(v, tree, end, sides) {
  ray.origin.set(0, 0, 0)
  for (let i = end - sides; i < end; i++)
    ray.origin.add(point.fromBufferAttribute(v.tree.geometry.attributes.position, i))
  ray.origin.divideScalar(sides)
  const hit = tree.raycastFirst(ray, T.DoubleSide)
  return hit && hit.face.normal.dot(ray.direction) > 0
}

// The muscle origins should meet the symphysis and hyoid, while the free
// tongue surface stays clear of the bone. Check each side independently.
function tongueAttachments(female, skull, hyoid, vessels) {
  const mesh = assembly.parts.get('tongueMuscles')[0]
  showModel(mesh, female, true)
  const muscles = organSurface(mesh)
  // The body uses the atlas bone. The dissection keeps a copy in its
  // own coordinates, so detect a stale bake even if the muscles still fit.
  const { kind, position } = mesh.geometry.attributes
  const boneSurface = treeFor(hyoid)
  const bounds = boneSurface.getBoundingBox(new T.Box3()).expandByScalar(1)
  let samples = 0
  for (let i = 0; i < kind.count; i++) {
    if (kind.getX(i) !== 5) continue
    point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrix)
    if (!bounds.containsPoint(point)) continue
    assert(boneSurface.closestPointToPoint(point).distance < 0.05, 'study hyoid differs from atlas')
    samples++
  }
  assert.equal(samples, new Set(hyoid.index.array).size, 'incomplete study hyoid')
  const contacts = (target, bone) => {
    const found = new Set()
    muscles.bvhcast(target, identity, {
      intersectsTriangles: (a, b, i) => {
        if (!a.intersectsTriangle(b)) return false
        const index = muscles.geometry.index.getX(i * 3)
        const slot = kind.getX(index)
        const p = a.getMidpoint(point)
        // In both registrations the posterior greater horns extend
        // behind z=9 mm and the mandibular attachment lies above z=40.
        const part = !bone ? 'tongue' : p.z > 40 ? 'jaw' : p.z < 9 ? 'horn' : 'body'
        found.add(part + ':' + slot * Math.sign(p.x))
        return false
      },
    })
    return found
  }
  const origins = contacts(skull, true)
  for (const side of [-1, 1]) {
    assert(origins.has('jaw:' + side * 7), 'genioglossus detached from mandible')
    assert(origins.has('jaw:' + side * 8), 'geniohyoid detached from mandible')
    assert(origins.has('body:' + side * 8), 'geniohyoid detached from hyoid body')
    assert(origins.has('body:' + side * 19), 'hyoglossus detached from hyoid body')
    assert(origins.has('horn:' + side * 19), 'hyoglossus detached from greater horn')
  }
  for (const v of vessels) {
    const crosses = muscles.bvhcast(v.tree, identity, { intersectsTriangles: (a, b) => a.intersectsTriangle(b) })
    assert(!crosses, v.key + ' crosses a muscle of the oral floor')
  }
  return (tree) => {
    const insertions = contacts(tree, false)
    for (const slot of [-7, 7, -19, 19])
      assert(insertions.has('tongue:' + slot), 'muscle detached from tongue ' + slot)
  }
}

// A thinner blade must still contain both pairs of lingual vessel tips.
// Check the same surfaces the viewer uses before and after selecting the tongue.
async function checkTongue() {
  await assembly.detail('tongue', () => {})
  assert.equal(assembly.full[0]?.name, 'tongue')
  for (const sex of ['male', 'female']) {
    const female = sex === 'female'
    const head = female ? femaleGeometry(atlas.skull) : atlas.skull
    const skull = treeFor(head)
    const display = oralBones(head, atlas.skull)
    const hyoid = new Set(display.hyoid.index.array)
    assert(hyoid.size > 0 && !display.skull.index.array.some((v) => hyoid.has(v)), 'partial hyoid in jaw pass')
    assert.equal(display.hyoid.index.count + display.skull.index.count, head.index.count)
    const vessels = vesselsFor(sex, new Set(['A:tongue', 'V:tongue']))
    assert.equal(vessels.length, 2)
    const overlaps = vessels[0].tree.bvhcast(vessels[1].tree, identity, {
      intersectsTriangles: (a, b) => a.intersectsTriangle(b),
    })
    assert(!overlaps, sex + ' lingual artery and vein overlap')
    const checkInsertion = tongueAttachments(female, skull, display.hyoid, vessels)
    for (const mesh of [assembly.parts.get('tongue')[0], assembly.full[0]]) {
      showModel(mesh, female, true)
      const tree = organSurface(mesh)
      checkInsertion(tree)
      const crossesJaw = skull.bvhcast(tree, identity, { intersectsTriangles: (a, b) => a.intersectsTriangle(b) })
      assert(!crossesJaw, sex + ' tongue crosses the dental arch')
      for (const v of vessels) {
        for (const { id, end, sides } of ranges.get(v.key)) {
          assert(insideTip(v, tree, end, sides), sex + ' detached tongue vessel ' + id)
          assert.equal(centrelineHits(v, id, tree), 1, sex + ' tongue vessel traverses the surface ' + id)
        }
      }
    }
  }
  console.log('Tongue clear of the skull, muscle attachments and lingual vessels seated at both resolutions')
}

async function checkTissues() {
  for (const key of controls) {
    await assembly.detail(key, () => {})
    const overview = assembly.parts.get(key)[0],
      detail = assembly.full[0]
    assert.equal(detail?.name, overview.name)
    for (const sex of ['male', 'female']) {
      const female = sex === 'female'
      const vessels = vesselsFor(
        sex,
        new Set(['A:aorta', 'V:cava', 'A:iliac', 'V:iliac', 'A:kidney', 'V:kidney']),
      )
      const specimens = [overview, detail].map((m) => {
        showModel(m, female, true)
        return { mesh: m, tree: organSurface(m) }
      })
      for (const t of frames) {
        deform(vessels, [], female, t)
        for (const { mesh, tree } of specimens)
          inspectTissue(mesh, tree, sex, mesh === overview ? 'overview' : 'detail', t, vessels)
      }
    }
    console.log(key, 'checked')
  }
  csv('tissues', '模型,精度,组织,帧,肾血管末端数,肾外末端路径,主动脉腔静脉或髂血管相交路径', tissueChecks)
  const problems = tissueChecks.filter((r) => r[5] || r[6])
  console.log('Tissue checks:', tissueChecks.length, 'frames,', problems.length, 'failed')
  if (problems.length) {
    console.error(problems.slice(0, 6))
    process.exitCode = 1
  }
}
await checkTongue()
if (process.argv.includes('--tongue')) process.exit(0)
await checkTissues()
if (process.argv.includes('--tissues')) process.exit(process.exitCode || 0)

await assembly.detail('lung', () => {})
assert.equal(assembly.full[0]?.name, 'lung')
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
  const overview = lungSurface(assembly.parts.get('lung')[0], female)
  const detail = lungSurface(assembly.full[0], female)
  const measured = new Map()
  for (const v of vessels) measureDiameters(sex, v, measured)
  // Small projection differences at oblique take-offs are expected. This
  // tolerance detects mesh discontinuities, not abnormal clinical values.
  let branches = 0
  for (const [index, path] of paths.entries()) {
    const mouth = measured.get(path.points[0])
    if (!mouth || !path.from || path.confluence) continue
    assert(mouth <= 1.05 * measured.get(path.from), sex + ' oversized branch on path ' + (index + 1))
    branches++
  }
  console.log(sex, measured.size, 'sections and', branches, 'branch diameters checked')
  for (const t of frames) {
    const frame = t == null ? 'rest' : t + 's'
    deform(vessels, layers, female, t)
    inspect(sex, frame, vessels, layers)
    inspectLung(sex, frame, t, 'overview', overview, vessels)
    inspectLung(sex, frame, t, 'detail', detail, vessels)
  }
}
function csv(file, header, rows) {
  writeFileSync(
    directory + '/' + file + '.csv',
    '\uFEFF' + header + '\n' + rows.map((row) => row.join(',')).join('\n') + '\n',
  )
}
csv('pulmonary', '模型,精度,帧,肺血管末端数,肺外末端数,非肺门相交路径数,肺外末端路径,相交路径', pulmonary)
const failed = pulmonary.filter((row) => row[4] || row[5])
console.log('Lung surface checks:', pulmonary.length, 'frames,', failed.length, 'failed')
if (failed.length) {
  console.error(failed)
  process.exitCode = 1
}
csv('summary', '模型,帧,皮肤相交路径,躯干四肢及颈椎相交路径,颅骨相交路径,不同血管类型相交对', counts)
csv('contacts', '模型,器官,血管类型,管壁与器官表面', contacts)
csv(
  'diameters',
  '模型,路径序号,类型,区域,节点,基础直径_毫米,截面等效直径_毫米,X_毫米,Y_毫米,Z_毫米',
  diameters,
)
csv(
  'incidental',
  '模型,路径序号,分组,非目标器官,代表三角形中心X_毫米,Y_毫米,Z_毫米,中心线与表面交点数',
  incidental,
)
csv('adjacent', '模型,路径序号,主干分组,邻近器官,代表三角形中心X_毫米,Y_毫米,Z_毫米', adjacent)
csv(
  'intersections',
  '模型,帧,相交类别,路径序号,血管类型,区域,另一路径序号,另一类型,另一区域,代表三角形中心X_毫米,Y_毫米,Z_毫米',
  issues,
)
if (
  process.argv.includes('--strict') &&
  (issues.length || incidental.length || contacts.some((row) => row[3] === '未检出接触'))
)
  process.exitCode = 1
