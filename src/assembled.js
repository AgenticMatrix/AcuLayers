import * as T from 'three'
import { placeOrgan, placePoint } from './registration.js'
import { meshBytes } from './asset'
import { heartMesh, loadHeart } from './heart'
import { loadTissue, tonguePose } from './tissue'
import { releaseModel, sexFor, showModel } from './female.js'
import { register, thoraxFit, fitCostalMargin, fitVascularRelations } from './thorax-fit'
import { fitDigestiveJunctions, showDigestiveEnds } from './digestive-fit'
import { bindMotion, bindContraction, thoraxPoses } from './organ-motion'
import { destroyStudy } from './studies'
import { showSupply } from './supply-surface'

// Registration into the atlas frame (millimetres). The stand-alone studies
// use a centred, 200-unit box. Keep that same local space at both resolutions.
// Placement is approximate. Do not put isolated cutaways into a whole body.
const poses = {
  ...thoraxPoses,
  brain: [
    [0, 1629, -21],
    [0.86, 0.87, 0.88],
  ],
  liver: [
    [-12, 1189, 30],
    [1.05, 1.02, 1.35],
    [0, 180, 0],
  ],
  eyes: [
    [31.4, 1593, 40],
    [0.197, 0.197, 0.185],
  ],
  pancreas: [
    [9, 1121, 19],
    [0.53, 0.7, 0.66],
    [0, 90, 0],
  ],
  stomachShell: [
    [39, 1176, 37],
    [0.673, 0.67, 0.67],
  ],
  kidneys: [
    [2, 1107, -15],
    [0.89, 0.89, 0.89],
  ],
  spleen: [
    [81, 1165, -9],
    [0.45, 0.43, 0.43],
    [-6, -26, 0],
  ],
  gall: [
    [-36, 1150, 55],
    [0.29, 0.285, 0.29],
    [-17, 30, 0],
  ],
  bowel: [
    [10.5, 1019.3, 42.9],
    [1.36, 1.36, 1.36],
  ],
  colon: [
    [-4, 988.9, 3.3],
    [1.54, 1.54, 1.54],
  ],
  adrenal: [
    [7.1, 1155, -18],
    [0.69, 0.69, 0.69],
  ],
  bladder: [
    [0, 883, 10],
    [0.42, 0.31, 0.46],
  ],
  prostate: [
    [0, 862, 0],
    [0.253, 0.24, 0.28],
  ],
  uterus: [
    [-4, 879, -22],
    [0.538, 0.535, 0.53],
    [22, 0, 0],
  ],
  thyroid: [
    [0, 1459, 6],
    [0.398, 0.396, 0.375],
  ],
  thymus: [
    [-1, 1372, 39],
    [0.356, 0.36, 0.355],
  ],
  spinal: [
    [0, 1318, -60],
    [2.14, 2.22, 2.08],
  ],
  food: [
    [7, 1330, -13],
    [1.18, 1.35, 1.31],
  ],
  tongue: tonguePose,
  tongueMuscles: tonguePose,
  pituitary: [
    [0, 1607, 5],
    [0.071, 0.067, 0.056],
    [0, 85, 0],
  ],
  hindbrain: [
    [0, 1583, -46],
    [0.53, 0.52, 0.54],
    [0, -163, 0],
  ],
  ureter: [
    [4, 1020, -11],
    [1.31, 1.31, 1.31],
  ],
}
const textured = new Set(['brain', 'lung', 'liver', 'eyes', 'pancreas'])
const alias = { kidney: 'kidneys', stomach: 'stomachShell', ovary: 'uterus' }
const organIds = { kidneys: 'kidney', stomachShell: 'stomach', tongueMuscles: 'tongue' }
const radians = T.MathUtils.degToRad

const courseContext = { lung: 1, trachea: 1, diaphragm: 0.48, stomach: 0.87, colon: 0.58 }
// The selected specimen (including the airways on the combined lung mesh)
// uses the organ slider directly. Keep its neighbours for orientation.
const neighbours = {
  lung: { diaphragm: 0.32 },
  trachea: { lung: 0.22 },
  diaphragm: { lung: 0.28 },
  stomach: { food: 0.88, bowel: 0.18 },
  food: { stomach: 0.68 },
  bowel: { stomach: 0.28, colon: 0.32 },
  colon: { bowel: 0.2 },
  liver: { gall: 0.48 },
  gall: { liver: 0.19 },
  kidney: { ureter: 0.54, adrenal: 0.32 },
  adrenal: { kidney: 0.28 },
  ureter: { kidney: 0.42, bladder: 0.42 },
  bladder: { ureter: 0.44 },
  uterus: { ovary: 0.72 },
  ovary: { uterus: 0.54 },
}

// Exclude the whole disconnected tube from the solo study, keeping the
// fine vessels on the capsule. Cutting triangles at a plane leaves a stump.
function isolatedStubs(key, g) {
  if (!['kidneys', 'spleen', 'thyroid'].includes(key)) return
  const { position: p, kind } = g.attributes
  const parent = Uint32Array.from({ length: p.count }, (_, i) => i)
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  const f = g.index.array
  for (let i = 0; i < f.length; i += 3) {
    if (kind.getX(f[i]) > 1) continue
    parent[find(f[i + 1])] = parent[find(f[i + 2])] = find(f[i])
  }
  const cut = new Set()
  for (let i = 0; i < p.count; i++) {
    if (kind.getX(i) > 1) continue
    const x = p.getX(i)
    if (
      (key === 'kidneys' && Math.abs(x) < 29) ||
      (key === 'spleen' && (x < -39 || kind.getX(i) === 1)) ||
      (key === 'thyroid' && p.getY(i) > 58)
    )
      cut.add(find(i))
  }
  return (i) => cut.has(find(i))
}
// Remove structures which are already supplied by adjacent meshes. The
// female study includes both ovaries, so split out their own pickable mesh.
function partition(key, mesh) {
  const g = mesh.geometry
  const { position: p, kind } = g.attributes
  const src = g.index.array
  if (key === 'tongueMuscles') {
    // The skull already includes the hyoid, mandible and lower teeth.
    g.setIndex(
      new T.BufferAttribute(
        src.filter((i) => ![5, 26].includes(kind.getX(i))),
        1,
      ),
    )
    return [mesh]
  }
  const main = [],
    paired = [],
    attached = []
  const stub = isolatedStubs(key, g)
  if (['thyroid', 'spleen', 'uterus', 'kidneys', 'bladder', 'lung', 'brain', 'liver'].includes(key)) {
    for (let i = 0; i < src.length; i += 3) {
      const a = src[i],
        b = src[i + 1],
        c = src[i + 2],
        k = kind?.getX(a)
      const x = p.getX(a),
        y = p.getY(a),
        z = p.getZ(a)
      if (stub?.(a)) continue
      if (key === 'thyroid' && k === 4) continue
      if (key === 'bladder' && k === 2 && y > -48) continue
      if (key === 'kidneys' && k === 2) continue
      if (key === 'lung' && y > 13 && Math.abs(x) < Math.min(20, 11 + (y - 13) * 0.14)) {
        attached.push(a, b, c)
        continue
      }
      if (key === 'brain' && y < -37 - 0.17 * z && z < 19) {
        attached.push(a, b, c)
        continue
      }
      if (key === 'liver' && x > 27 && x < 67 && y < -40 && z > 0) continue
      const isOvary = key === 'uterus' && (k === 20 || (k === 0 && Math.abs(x) > 48))
      const list = isOvary ? paired : main
      list.push(a, b, c)
    }
    g.userData.primaryCount = main.length
    g.setIndex(new T.BufferAttribute(new Uint32Array(main.concat(attached)), 1))
  }
  const meshes = [mesh]
  if (paired.length) {
    const other = new T.Mesh(g.clone(), mesh.material.clone())
    other.geometry.setIndex(new T.BufferAttribute(new Uint32Array(paired), 1))
    other.name = 'ovary'
    meshes.push(other)
  }
  return meshes
}
function alignPath(key, g) {
  const p = g.attributes.position
  // The liver specimen includes two cut tubes above the dome. Recess
  // them under the fitted caval junction only on the assembled copy.
  if (key === 'liver') {
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i)
      if (y < 39) continue
      const distance = Math.hypot(p.getX(i) + 5, p.getZ(i) + 3)
      p.setY(i, y - (y - 39) * 0.97 * (1 - T.MathUtils.smoothstep(distance, 17, 29)))
    }
    g.computeBoundingBox()
  }
  // Follow the spinal curve and the oesophageal passage of the atlas.
  const curves = {
    spinal: [
      [93, -42],
      [71, -40],
      [33, -61],
      [-30, -86],
      [-75, -65],
      [-100, -49],
    ],
    food: [
      [100, -15],
      [50, -22],
      [0, -19],
      [-55, -17],
      [-100, 9],
    ],
  }
  const path = curves[key]
  if (!path) return
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    const j = Math.max(
      1,
      path.findIndex((v) => y >= v[0]),
    )
    const [y1, z1] = path[j - 1],
      [y2, z2] = path[j]
    const spine = T.MathUtils.lerp(z1, z2, T.MathUtils.clamp((y - y1) / (y2 - y1), 0, 1))
    p.setZ(i, p.getZ(i) * 0.58 + (spine - poses[key][0][2]) / poses[key][1][2])
  }
  g.computeBoundingBox()
}
async function instantiate(key, raw) {
  const source = textured.has(key) ? heartMesh(await loadHeart(key, raw), !raw) : await loadTissue(key, raw)
  const [center, scale, rotation = [0, 0, 0]] = poses[key]
  source.name = organIds[key] || key
  alignPath(key, source.geometry)
  const group = partition(key, source)
  if (key === 'eyes') {
    const right = source.clone()
    right.geometry = source.geometry.clone()
    group.push(right)
  }
  for (const [i, m] of group.entries()) {
    m.position.fromArray(center)
    if (key === 'eyes' && i) m.position.x *= -1
    m.scale.fromArray(scale)
    // The optic nerve on the shared eye study exits medially on the right.
    if (key === 'eyes' && !i) m.scale.x *= -1
    m.rotation.set(...rotation.map(radians), 'ZYX')
    m.material.transparent = true
    m.material.forceSinglePass = true
    m.updateMatrix()
    if (['stomachShell', 'bowel', 'colon', 'food', 'ureter'].includes(key)) bindContraction(m, key)
    fitVascularRelations(m)
    fitCostalMargin(m)
  }
  return group
}
export async function loadAssembly(placement = placeOrgan) {
  const buf = await meshBytes('assembled')
  const size = new DataView(buf).getUint32(0, true)
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size)))
  let offset = size + 4
  const parts = new Map()
  // The small muscle meshes stay registered across tongue detail changes.
  await Promise.all([
    instantiate('tongueMuscles').then((meshes) => parts.set('tongueMuscles', meshes)),
    ...Object.entries(index).map(async ([key, len]) => {
      const chunk = buf.slice(offset, offset + len)
      offset += len
      parts.set(key, await instantiate(key, chunk))
    }),
  ])
  return new Assembly(parts, placement)
}
export class Assembly {
  constructor(parts, placement = placeOrgan) {
    this.placement = placement
    this.thorax = thoraxFit(parts)
    this.fit = (name, center, entry) => {
      const follow = T.MathUtils.smoothstep(entry, 3, 25)
      if (name !== 'lung') {
        const start = center.clone()
        this.thorax(name, center, true)
        center.lerp(start, 1 - follow)
      }
      placePoint(name, center, follow)
    }
    for (const [key, meshes] of parts) this.prepare(key, meshes)
    this.parts = parts
    this.animated = new Map()
    this.surfaces = new Map()
    this.full = []
    this.request = 0
  }
  prepare(key, meshes) {
    for (const mesh of meshes) {
      // Register lungs and their vessels directly from the isolated scan.
      // Do not apply a second costal or diaphragm correction on top of it.
      if (['liver', 'diaphragm', 'stomach'].includes(mesh.name))
        register(mesh, (p) => this.thorax(mesh.name, p))
      fitDigestiveJunctions(mesh)
      if (key !== 'tongueMuscles') this.placement(mesh)
      bindMotion(mesh, key, true)
    }
  }
  attach(root) {
    this.root = root
    for (const meshes of this.parts.values()) root.add(...meshes)
  }
  get meshes() {
    return [...this.parts.values()].flat().concat(this.full)
  }
  // The normal assembly removes the adjacent cartilage from the gland.
  // Keep the full study available on demand for the local laryngeal view.
  async thyroidStudy() {
    const mesh = await loadTissue('thyroid')
    mesh.material.dispose()
    const [center, scale] = poses.thyroid
    return { geometry: mesh.geometry, center, scale }
  }
  // A portrait owns its study. Changing the body selection can unload
  // this.full, including the texture bitmaps, at any time.
  async portrait(id, female) {
    const key = alias[id] || id
    const meshes = await instantiate(key)
    this.prepare(key, meshes)
    const parts = []
    for (const mesh of meshes) {
      if (mesh.name !== id) {
        destroyStudy(mesh)
        continue
      }
      showModel(mesh, female, true)
      mesh.material.transparent = false
      mesh.material.depthWrite = true
      mesh.material.side = T.DoubleSide
      parts.push(mesh)
    }
    return parts
  }
  // Only keep a single high-resolution organ in memory alongside the body.
  async detail(id, update) {
    const key = alias[id] || id
    if (this.key === key) return
    this.key = key
    const request = ++this.request
    for (const m of this.full) {
      releaseModel(m)
      destroyStudy(m)
    }
    this.full = []
    if (!this.parts.has(key)) return
    try {
      const meshes = await instantiate(key)
      if (request !== this.request) {
        meshes.forEach(destroyStudy)
        return
      }
      this.prepare(key, meshes)
      this.full = meshes
      this.root.add(...meshes)
      update()
    } catch (err) {
      console.warn('保留人体概览网格', key, err)
    }
  }
  // Triangle order in the packed studies is optimised for the vertex cache.
  // Blending those triangles directly can paint the far side over the near
  // side. Resolve only the selected surface, after its context has drawn.
  // Share the vertex shader and uniforms so the two passes breathe in sync.
  nearestSurface(mesh) {
    let pass = this.surfaces.get(mesh)
    if (!pass) {
      const { vertexShader, uniforms, defines } = mesh.material
      const depth = new T.ShaderMaterial({
        vertexShader,
        uniforms,
        defines,
        fragmentShader: 'void main(){gl_FragColor=vec4(0.);}',
        transparent: true,
        colorWrite: false,
        depthWrite: true,
        side: T.DoubleSide,
        forceSinglePass: true,
      })
      pass = new T.Mesh(mesh.geometry, depth)
      pass.matrixAutoUpdate = false
      this.surfaces.set(mesh, pass)
      this.root.add(pass)
      mesh.material.addEventListener('dispose', () => {
        pass.removeFromParent()
        depth.dispose()
        this.surfaces.delete(mesh)
      })
    }
    pass.geometry = mesh.geometry
    pass.matrix.copy(mesh.matrix)
    pass.matrixWorldNeedsUpdate = true
    pass.renderOrder = mesh.renderOrder - 0.5
    pass.visible = true
  }
  show(body) {
    const { id, hidden, mode, focus, sex, layers } = body.state
    const cycle = mode === 1
    const anatomy = !body.cast && !focus && (mode === 0 || cycle)
    const selected = body.located
    const gastroesophageal = selected && (id === 'food' || id === 'stomach') && !body.tracingSupply
    const active = new Set()
    this.animated.clear()
    for (const pass of this.surfaces.values()) pass.visible = false
    // Use the continuous specimen at the airway and cerebellum junctions.
    // Switch to the independent structures for isolation or layer removal.
    const pairedBrain = cycle || (id !== 'hindbrain' && !hidden.has('hindbrain') && !hidden.has('brain'))
    const pairedLung = cycle || (id !== 'trachea' && !hidden.has('lungL') && !hidden.has('trachea'))
    for (const [key, list] of this.parts) {
      const useFull = key === this.key && this.full.length && anatomy
      const group = useFull ? this.full : list
      if (useFull) for (const m of list) m.visible = false
      for (const m of group) {
        const name = m.name
        const target = body.pointFocus?.organs.includes(name)
        const on = name === (body.meridianCourse ? body.courseOrgans[0] : id)
        const highlight = on || (gastroesophageal && (name === 'food' || name === 'stomach'))
        const gender = sexFor(name)
        m.visible =
          anatomy &&
          (!gender || gender === sex) &&
          (cycle ||
            target ||
            (layers.organs > 0 && !hidden.has({ ovary: 'ovary_l', lung: 'lungL' }[name] || name)))
        if (!m.visible) continue
        showModel(m, sex === 'female', true)
        if (m.geometry.userData.seams) showDigestiveEnds(m.geometry, cycle ? null : hidden)
        active.add(name)
        if ((name === 'hindbrain' && pairedBrain) || (name === 'trachea' && pairedLung)) {
          m.visible = false
          continue
        }
        if (m.userData.motion) this.animated.set(name, m)
        if (name === 'brain' || name === 'lung') {
          const attached = name === 'brain' ? pairedBrain : pairedLung
          m.geometry.setDrawRange(0, attached ? Infinity : m.geometry.userData.primaryCount)
        }
        let alpha = 1
        if (cycle) {
          alpha = name === 'lung' ? (id === 'pulm' ? 0.215 : 0.105) : id === 'pulm' ? 0.021 : 0.063
        } else {
          if (body.meridianCourse) {
            alpha = body.courseOrgans.includes(name) ? (on ? 1 : (courseContext[name] ?? 0.78)) : 0.045
          } else if (selected) {
            const context = body.tracingSupply ? 0.057 : 0.095
            alpha = on ? 1 : (neighbours[id]?.[name] ?? context)
          } else if (body.arterialFocus) alpha = 0.18
          else if (name === 'lung' && !on) alpha = 0.71
          else if (!on && ['diaphragm', 'thymus'].includes(name)) alpha = 0.23
          alpha *= layers.organs / 100
          if (body.pointFocus) alpha = target ? 1 : alpha * 0.65
        }
        const mat = m.material
        showSupply(
          m,
          body.network,
          on &&
            body.network?.organ === name &&
            !(name === 'lung' && body.network.plexus) &&
            !(body.network.beds?.data[name] && layers.capillaries),
        )
        mat.uniforms.alpha.value = alpha
        mat.uniforms.glow.value =
          gastroesophageal && name === 'food' ? 0.38 : on ? (selected ? 0.22 : 0.07) : 0
        // Draw an opaque selected specimen in the depth-tested pass. A
        // translucent neighbour must never determine its visible triangles.
        mat.transparent = !(selected && on && alpha === 1)
        const translucent = on && !cycle && alpha > 0 && alpha < 1
        mat.depthWrite = alpha === 1
        mat.side = alpha === 1 || translucent ? T.DoubleSide : T.FrontSide
        if (selected) m.renderOrder = on ? 10 : highlight ? 6 : 0
        else if (cycle) m.renderOrder = name === 'lung' ? 6 : 0
        else if (body.canStyleVessels) m.renderOrder = 6
        else m.renderOrder = on ? 20 : alpha > 0.98 ? 2 : 7
        if (translucent) this.nearestSurface(m)
      }
    }
    this.visible = active
    if (!anatomy) return
    // Remove every replaced proxy, including those hidden by layer controls.
    for (const list of this.parts.values())
      for (const m of list) {
        const keys = {
          lung: ['lungL', 'lungR'],
          trachea: ['trachea', 'bronchi'],
          uterus: ['uterus', 'fallopian_tubes'],
          ovary: ['ovary_l', 'ovary_r'],
        }[m.name] || [m.name]
        for (const k of keys) body.nodes[k].visible = false
      }
  }
}
