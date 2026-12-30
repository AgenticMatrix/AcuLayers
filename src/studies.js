import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { loadTissue, tonguePose } from './tissue'
import { femaleGeometry } from './female'
import { loadHeart, heartMesh } from './heart'
import { loadGeometry, material } from './atlas'
import scans from '../scripts/models.json'
import { bindMotion, breathing } from './organ-motion'
import { annotations } from './landmarks'
import { bones, subset } from './bones'

// Each key is a distinct study, with front-facing annotations in its own view.
export const catalogue = {
  brain: [
    ['brain', '正面'],
    ['brainSide', '侧面'],
    ['brainBack', '后面'],
  ],
  lung: [
    ['lung', '肺叶'],
    ['trachea', '支气管树'],
  ],
  liver: [
    ['liver', '前面'],
    ['liverBack', '后面'],
  ],
  stomach: [
    ['stomachShell', '外部形态'],
    ['stomach', '内部剖面'],
  ],
  kidney: [
    ['kidneys', '双肾外观'],
    ['kidney', '内部剖面'],
  ],
  pancreas: [['pancreas', '胰腺']],
  spleen: [
    ['spleen', '外部形态'],
    ['spleenCut', '组织剖面'],
  ],
  bowel: [
    ['bowel', '小肠全貌'],
    ['villi', '肠绒毛'],
  ],
  colon: [
    ['colon', '大肠全貌'],
    ['gutWall', '肠壁分层'],
  ],
  gall: [['gall', '胆囊与胆管']],
  bladder: [
    ['bladder', '外部形态'],
    ['bladderCut', '内部剖面'],
  ],
  trachea: [
    ['trachea', '支气管树'],
    ['lung', '肺叶'],
    ['lining', '气道内壁'],
  ],
  diaphragm: [['diaphragm', '膈肌']],
  food: [
    ['food', '食管全貌'],
    ['foodWall', '食管壁'],
  ],
  tongue: [
    ['tongue', '舌背'],
    ['tongueUnder', '舌腹'],
    ['tongueSide', '侧面'],
    ['tongueMuscles', '肌肉连接'],
  ],
  ureter: [
    ['ureter', '输尿管'],
    ['ureterWall', '管壁分层'],
  ],
  hindbrain: [
    ['hindbrain', '局部形态'],
    ['brainBack', '脑后面'],
  ],
  spinal: [['spinal', '脊髓与神经根']],
  eyes: [
    ['eyes', '正面'],
    ['eyesSide', '侧面'],
  ],
  thyroid: [
    ['thyroid', '前面'],
    ['thyroidBack', '后面'],
  ],
  pituitary: [['pituitary', '垂体与垂体柄']],
  adrenal: [
    ['adrenal', '双侧形态'],
    ['adrenalCut', '腺体剖面'],
  ],
  thymus: [['thymus', '胸腺']],
  aorta: [
    ['aorta', '主动脉'],
    ['arterialWall', '动脉壁'],
  ],
  cava: [
    ['cava', '腔静脉'],
    ['venousWall', '静脉壁'],
  ],
  uterus: [
    ['uterus', '外部形态'],
    ['uterusCut', '内部剖面'],
  ],
  ovary: [
    ['ovary', '卵巢剖面'],
    ['uterus', '所在位置'],
  ],
  prostate: [['prostate', '前列腺及周围结构']],
  skeleton: [
    ['skeleton', '全身'],
    ['skull', '颅骨'],
    ['ribs', '胸廓'],
  ],
  muscle: [
    ['muscle', '前面'],
    ['muscleBack', '后面'],
  ],
  skin: [['skin', '皮肤分层']],
}
const orientations = {
  brainSide: ['brain', -75],
  brainBack: ['brain', 180],
  liver: ['liver', 180],
  liverBack: ['liver', 0],
  stomach: ['stomach', 180],
  pancreas: ['pancreas', 90],
  eyesSide: ['eyes', 90],
  tongue: ['tongue', 0, 84],
  tongueUnder: ['tongue', 0, -77],
  tongueSide: ['tongue', 90],
  tongueMuscles: ['tongueMuscles', 74, -15],
  thyroidBack: ['thyroid', 180],
  muscleBack: ['muscle', 180],
}
const dimensions = {
  spleen: 87,
  bladder: 109,
  tongue: 80,
  tongueMuscles: 80,
  gall: 63,
  bowel: 271,
  colon: 307,
  diaphragm: 243,
  stomachShell: 150,
  kidneys: 178,
  adrenal: 138,
  ureter: 261,
  food: 264,
  villi: 3.4,
  hindbrain: 107,
  spinal: 510,
  pituitary: 15.5,
  thymus: 72,
  thyroid: 90,
  trachea: 270,
  aorta: 411,
  cava: 413,
  uterus: 137,
  prostate: 66,
  arterialWall: 38,
  venousWall: 43,
  gutWall: 80,
  ureterWall: 10.4,
  foodWall: 35,
  ovary: 36,
  adrenalCut: 40,
  bladderCut: 111,
  spleenCut: 112,
  uterusCut: 72,
}
export const thumb = (id, tab = 0) => {
  const view = catalogue[id]?.[tab]?.[0]
  const key = view === 'lining' ? 'trachea' : view
  return key ? window.__thumbs?.[key] || './thumbs/' + key + '.webp' : null
}
export function destroyStudy(m) {
  if (!m) return
  m.removeFromParent()
  if (m.isGroup) {
    // The skeleton study borrows the two buffers used by the body layers.
    for (const child of m.children) {
      child.material.dispose()
      if (m.name === 'ribs') child.geometry.dispose()
    }
    return
  }
  m.userData.disposeAir?.()
  m.geometry.dispose()
  for (const u of Object.values(m.material.uniforms))
    if (!m.userData.sharedTextures && u.value?.isTexture) {
      u.value.image.close?.()
      u.value.dispose()
    }
  m.material.dispose()
}
// Find the foremost surface at a requested illustration coordinate, even on
// a fine tube. The actual anchor follows the mesh during rotation and zoom.
function landmarks(key, bounds, geometries) {
  const size = bounds.getSize(new T.Vector3())
  const center = bounds.getCenter(new T.Vector3())
  const span = Math.max(size.x, size.y) * 1.1
  return (annotations[key] || []).map(([name, u, v, side, dy, desc, tissue]) => {
    const x = center.x + (u / 100 - 0.5) * span,
      y = center.y + (0.5 - v / 100) * span
    let best = Infinity
    let vertex
    const hit = new T.Vector3()
    for (const g of geometries) {
      const pos = g.attributes.position.array
      const indices = key === 'ribs' && g.attributes.surface ? g.index.array : null
      for (let j = 0; j < (indices ? indices.length : pos.length / 3); j++) {
        const i = 3 * (indices ? indices[j] : j)
        if (tissue != null && g.attributes.kind.getX(i / 3) !== tissue) continue
        const d = (x - pos[i]) ** 2 + (y - pos[i + 1]) ** 2 - pos[i + 2] * 0.034
        if (d < best) {
          best = d
          vertex = i / 3
          hit.fromArray(pos, i)
        }
      }
    }
    return { name, point: hit.sub(center).toArray(), vertex, side, dy, desc }
  })
}
function skeletonStudy(atlas, female, view, chest) {
  const group = new T.Group()
  group.name = view
  const parts = view === 'skull' ? ['skull'] : view === 'ribs' ? ['skeleton'] : ['skeleton', 'skull']
  if (view === 'ribs') {
    atlas = {
      skeleton: subset(
        atlas.skeleton,
        bones.filter((b) => b.tab === 2),
      ),
    }
  }
  const bounds = new T.Box3()
  for (const key of parts) bounds.union(atlas[key].boundingBox)
  const center = bounds.getCenter(new T.Vector3())
  for (const key of parts) {
    const mesh = new T.Mesh(atlas[key], material(key, 'anatomy'))
    mesh.material.uniforms.female.value = Number(female)
    if (key === 'skeleton' && chest) {
      mesh.material.defines.CHEST_WALL = 1
      mesh.material.uniforms.chest = chest
    }
    // Centre the display objects only. The shared geometry stays in atlas space.
    mesh.position.sub(center)
    group.add(mesh)
  }
  group.userData.pins = landmarks(
    group.name,
    bounds,
    parts.map((key) => atlas[key]),
  )
  group.userData.bounds = bounds.translate(center.negate())
  return group
}
// Follow the centre of the upper third of the registered trachea. Estimate
// it separately for each model so the air markers never use a male offset
// in the female airway. The distal bronchi are not straight tubes.
function airwayLining(lining) {
  lining.material.transparent = false
  lining.material.side = T.BackSide
  lining.material.fragmentShader = `
    varying vec3 p, normalV;
    void main() {
      vec3 n = normalize(normalV);
      float folds = sin(p.x*3.8 + .15*sin(p.y*.6));
      float depth = abs(n.z);
      vec3 color = mix(vec3(.94,.58,.46),vec3(.56,.19,.16),depth);
      gl_FragColor=vec4(color*(.96+.04*folds)+.07*n.y,1.);
    }`
  const { position } = lining.geometry.attributes
  const bounds = new T.Box3().setFromBufferAttribute(position)
  const height = bounds.max.y - bounds.min.y
  const slices = Array.from({ length: 12 }, () => new T.Box3())
  const p = new T.Vector3()
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i)
    const slice = Math.floor(((bounds.max.y - p.y) * 36) / height)
    if (slice >= slices.length || Math.abs(p.x) > 15) continue
    slices[slice].expandByPoint(p)
  }
  const path = new T.CatmullRomCurve3(
    slices.filter((b) => !b.isEmpty()).map((b) => b.getCenter(new T.Vector3())),
  )
  const geometry = new T.SphereGeometry(0.95, 12, 8),
    material = new T.MeshBasicMaterial({ color: 0x83f2ff })
  const air = Array.from({ length: 10 }, () => new T.Mesh(geometry, material))
  lining.add(...air)
  lining.userData.moveAir = (t, enabled) => {
    for (const m of air) m.visible = enabled
    if (!enabled) return
    const position = breathing(t)
    air.forEach((m, i) => {
      const u = (position + i / air.length) % 1
      path.getPointAt(u, m.position)
      m.position.x += 1.25 * Math.sin(i * 3.5)
      m.scale.setScalar(Math.min(1, 9 * u, 9 * (1 - u)))
    })
  }
  lining.userData.disposeAir = () => {
    geometry.dispose()
    material.dispose()
  }
}

export async function buildStudy(view, muscle, atlas, female = false, chest, specimen = false) {
  if (view === 'skeleton' || (!specimen && ['skull', 'ribs'].includes(view)) || (female && view === 'skull'))
    return skeletonStudy(atlas || (await loadGeometry()), female, view, chest)
  const model = view === 'lining' ? 'trachea' : view
  const [key, angle, pitch] = orientations[model] || [model, 0]
  const scan = scans[key]
  const shared = key === 'muscle' && muscle
  const mesh = scan ? heartMesh(shared || (await loadHeart(key))) : await loadTissue(key)
  if (key === 'tongueMuscles') {
    // Use the same oral surface as the dorsal, ventral and lateral views.
    const surface = await loadTissue('tongue')
    const combined = mergeGeometries([mesh.geometry, surface.geometry])
    mesh.geometry.dispose()
    mesh.geometry = combined
    destroyStudy(surface)
  }
  if (shared) {
    // Rotation and centring below must never mutate the source or its body pose.
    mesh.geometry = (female ? atlas.muscle : mesh.geometry).clone()
    mesh.userData.sharedTextures = true
  }
  const g = mesh.geometry
  if (female && (key === 'tongue' || key === 'tongueMuscles')) {
    const [origin, scale] = tonguePose
    const matrix = new T.Matrix4().makeScale(...scale).setPosition(...origin)
    g.setAttribute('position', femaleGeometry(g, { matrix }).attributes.position)
  }
  if (female && view === 'ribs') g.scale(0.9, 0.91, 0.91)
  if (angle) g.rotateY(T.MathUtils.degToRad(angle))
  if (pitch) g.rotateX(T.MathUtils.degToRad(pitch))
  g.computeBoundingBox()
  g.center()
  g.computeBoundingBox()
  mesh.name = view
  bindMotion(mesh, model)
  if (view === 'lining') airwayLining(mesh)
  mesh.userData.bounds = g.boundingBox
  mesh.userData.pins = landmarks(female && view === 'muscle' ? 'femaleMuscle' : model, g.boundingBox, [g])
  if (!shared || !female) mesh.scale.setScalar((scan?.[1] || dimensions[key]) / 200)
  // Keep the procedural relief in proportion to the small wall specimen.
  // Its texture uses local coordinates but lighting gradients use millimetres.
  if (key === 'ureterWall') mesh.material.defines.BUMP_SCALE = mesh.scale.x
  return mesh
}
