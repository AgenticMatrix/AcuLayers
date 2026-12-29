import * as T from 'three'
import { modelGeometry, femaleLandmark, sexFor, chestScale } from './female'
import { heartOrigin, heartScale } from './circulation'
import { motionVertex, motions, chestExcursion } from './organ-motion'

export const palette = {
  central: 0xf1ae6f,
  skin: 0xe6b699,
  muscle: 0xbe5949,
  bones: 0xeadbbb,
  vessel: 0xff716b,
  artery: 0xf04943,
  vein: 0x568aff,
  nerve: 0xffce52,
  lymph: 0x45dab1,
  organ: 0xb56b66,
  heart: 0xc03d35,
  lung: 0xe38487,
  brain: 0xe69f96,
  liver: 0x973d41,
  food: 0xefa983,
  bowel: 0xe58765,
  colon: 0xd57c5e,
  trachea: 0x9ccac5,
  stomach: 0xdb8057,
  uterus: 0xe27292,
  kidney: 0x9b3941,
}
export const vector = (...xyz) => new T.Vector3(...xyz)
export const axes = { axial: [0, 1, 0], coronal: [0, 0, 1], sagittal: [1, 0, 0] }
export const subjects = {
  all: ['全身', 0, 865, 0, 1860],
  head: ['头颈', 0, 1570, -15, 380],
  chest: ['胸部', 0, 1310, 0, 475],
  belly: ['腹部', 0, 1080, 0, 425],
  pelvis: ['盆腔', 0, 892, -5, 380],
  knee: ['膝部', 0, 486, -10, 360],
  hand: ['手腕', 255, 860, 32, 300],
}
// The inspection camera never reparents a live atlas mesh, nor changes its
// draw range or material. Keep refitted geometry shared between contexts.
export function anatomy(body, female, groups) {
  const model = body.ensureModel(female ? 'female' : 'male')
  const items = []
  const add = (kind, id, geo, matrix) => {
    if (groups.includes(kind)) items.push({ kind, id, geo, matrix })
  }
  add('skin', 'skin', model.geometry.skin)
  add('muscle', 'muscle', model.muscle.high)
  add('bones', 'skeleton', model.geometry.skeleton)
  add('bones', 'skull', model.geometry.skull)
  if (groups.includes('central') || groups.includes('organ')) {
    for (const m of [...body.assembly.parts.values()].flat()) {
      const sex = sexFor(m.name)
      if ((sex && sex !== (female ? 'female' : 'male')) || ['hindbrain', 'trachea'].includes(m.name)) continue
      if (groups.includes('central') && ['brain', 'spinal'].includes(m.name))
        add('central', m.name, modelGeometry(m, female, true), m.matrix)
      add('organ', m.name, modelGeometry(m, female, true), m.matrix)
    }
    const size = female ? chestScale : [1, 1, 1]
    add(
      'organ',
      'heart',
      body.hearts.heart.low,
      new T.Matrix4()
        .makeScale(...size.map((v) => v * heartScale))
        .setPosition(...(female ? femaleLandmark(heartOrigin) : heartOrigin)),
    )
  }
  if (groups.includes('vessel'))
    for (const [key, b] of body.network.batches) {
      const sex = sexFor(b.regions[0])
      if (!sex || sex === (female ? 'female' : 'male')) add('vessel', key, modelGeometry(b.mesh, female))
    }
  if (groups.includes('nerve')) for (const geo of body.nerves.geometries(female)) add('nerve', geo.name, geo)
  if (groups.includes('lymph')) items.push(...body.lymph.parts(female))
  return items
}
export const tint = ({ kind, id }) =>
  kind === 'vessel' ? palette['AR'.includes(id[0]) ? 'artery' : 'vein'] : palette[id] || palette[kind]

export function specimen(item, opacity = 1) {
  const { id, kind, geo, matrix } = item
  const mat = new T.MeshPhongMaterial({
    color: tint(item),
    specular: 0x19191a,
    shininess: 22,
    side: opacity === 1 ? T.DoubleSide : T.FrontSide,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity === 1,
    flatShading: !geo.attributes.normal,
  })
  const mesh = new T.Mesh(geo, mat)
  mesh.name = id
  mesh.userData.layer = kind
  if (matrix) matrix.decompose(mesh.position, mesh.quaternion, mesh.scale)
  return mesh
}

// Mark the signed winding of the retained shell on the stencil buffer.
// A plane then colours just its cross section. Clear before the next organ.
export function cutSurface(group, mesh, plane, order, owned, coverNeeded = true) {
  const material = mesh.material
  material.clippingPlanes = [plane]
  if (material.transparent) return
  let cap
  if (coverNeeded) {
    const cover = new T.PlaneGeometry(3900, 3900)
    owned.add(cover)
    cap = new T.Mesh(
      cover,
      new T.MeshBasicMaterial({
        color: material.color.clone().multiplyScalar(0.81),
        side: T.DoubleSide,
        stencilWrite: true,
        stencilRef: 0,
        stencilFunc: T.NotEqualStencilFunc,
        stencilFail: T.ZeroStencilOp,
        stencilZFail: T.ZeroStencilOp,
        stencilZPass: T.ZeroStencilOp,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -order,
      }),
    )
    cap.renderOrder = order * 3 + 2
    cap.frustumCulled = false
  }
  for (const [i, side, op] of [
    [0, T.BackSide, T.IncrementWrapStencilOp],
    [1, T.FrontSide, T.DecrementWrapStencilOp],
  ]) {
    const stencil = new T.MeshBasicMaterial({
      depthWrite: false,
      depthTest: false,
      colorWrite: false,
      stencilWrite: true,
      side,
      clippingPlanes: [plane],
      stencilFunc: T.AlwaysStencilFunc,
      stencilFail: op,
      stencilZFail: op,
      stencilZPass: op,
    })
    const mask = new T.Mesh(mesh.geometry, stencil)
    mask.position.copy(mesh.position)
    mask.quaternion.copy(mesh.quaternion)
    mask.scale.copy(mesh.scale)
    mask.renderOrder = order * 3 + i
    group.add(mask)
  }
  if (!cap) return
  cap.onAfterRender = (renderer) => renderer.clearStencil()
  group.add(cap)
  return cap
}

// Cut the two external layers only inside a movable screen-space circle.
// All visible interior objects still participate in normal depth testing.
export function portal(mesh, circle) {
  mesh.material.onBeforeCompile = (s) => {
    s.uniforms.lens = circle
    s.fragmentShader =
      'uniform vec3 lens;\n' +
      s.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        '#include <clipping_planes_fragment>\nif(distance(gl_FragCoord.xy,lens.xy)<lens.z)discard;',
      )
  }
  mesh.material.side = T.FrontSide
}

export function animateTissue(mesh) {
  const attrs = mesh.geometry.attributes
  if (!attrs.inspiration && !attrs.contraction) return
  const motion = { value: vector() }
  const mat = mesh.material
  mat.defines = {}
  if (attrs.inspiration) mat.defines.BREATHING = 1
  if (attrs.contraction) mat.defines.CONTRACTION = 1
  mat.onBeforeCompile = (s) => {
    s.uniforms.motion = motion
    if (attrs.contraction) {
      // Highlight only peristaltic displacement, independent of respiration.
      const baseline = attrs.inspiration ? 'position + inspiration * motion.x' : 'position'
      const light = 'varying float contractionLight;\n'
      s.fragmentShader =
        light +
        s.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(0.85,0.42,0.12) * contractionLight * opacity;`,
        )
      s.vertexShader =
        light +
        s.vertexShader.replace(
          '#include <project_vertex>',
          `contractionLight = smoothstep(0.05, 1.7, distance(transformed, ${baseline}));
        #include <project_vertex>`,
        )
    }
    s.vertexShader =
      motionVertex +
      '\n' +
      s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed=animateOrgan(position);')
  }
  return (t) => {
    const profile = motions[mesh.name]
    motion.value.set(
      chestExcursion(t),
      (t % (profile?.period || 1)) / (profile?.period || 1),
      profile?.width || 0,
    )
  }
}
