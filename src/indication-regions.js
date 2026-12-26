import * as T from 'three'
import { chestVertex } from './organ-motion.js'
import { femaleGeometry } from './female.js'

// Classify whole connected bones in the common atlas pose, before the
// female registration. In particular the skull also contains the mandible,
// hyoid and 28 separate teeth.
const components = new WeakMap()
function solids(g) {
  if (components.has(g)) return components.get(g)
  const p = g.attributes.position,
    f = g.index.array
  const parent = Uint32Array.from({ length: p.count }, (_, i) => i)
  function root(i) {
    while (i !== parent[i]) i = parent[i] = parent[parent[i]]
    return i
  }
  for (let i = 0; i < f.length; i += 3) parent[root(f[i + 1])] = parent[root(f[i + 2])] = root(f[i])
  const groups = new Map()
  const v = new T.Vector3()
  for (let i = 0; i < p.count; i++) {
    const id = root(i)
    if (!groups.has(id)) groups.set(id, { box: new T.Box3(), indices: [] })
    const group = groups.get(id)
    group.box.expandByPoint(v.fromBufferAttribute(p, i))
    group.indices.push(i)
  }
  components.set(g, groups)
  return groups
}

// Do not clip teeth to a bounding box or include the airway, thyroid
// gland or surrounding vessels with the thyroid cartilage.
const whole = {
  jaw: ({ min, max }) => min.z > 24 && max.y < 1570 && min.y > 1500,
  head: ({ max }) => max.y > 1650,
  throat: ({ min, max }, kind) => kind === 4 && min.y > 47 && (max.y > 92 || max.x - min.x > 55),
  pelvis: ({ min, max }) => min.y > 810 && max.y < 1040 && max.y - min.y > 90,
  chest: ({ min, max }) =>
    max.x - min.x > 245 || (min.y > 1060 && max.y < 1205 && max.x - min.x > 52 && min.x * max.x > 0),
  neck: ({ min, max }) => min.y > 1431 && max.y < 1570 && min.x > -50 && max.x < 50,
  hand: ({ min, max }) => min.y > 705 && max.y < 900 && Math.abs(min.x + max.x) > 400,
  fingers: ({ min, max }) => min.y > 705 && max.y < 850 && Math.abs(min.x + max.x) > 400,
  foot: ({ max }) => max.y < 90,
  heel: ({ min, max }) => max.y < 70 && min.z < -60,
  // Exclude the two small sesamoids beneath the first metatarsal.
  toes: ({ min, max }) => max.y < 30 && min.z > 44 && (max.z > 85 || Math.abs(min.x + max.x) > 275),
}
const ramp = T.MathUtils.smoothstep
const band = (v, lo, hi, margin) => ramp(v, lo - margin, lo) * (1 - ramp(v, hi, hi + margin))
const oval = (a, b, c) => 1 - ramp(a * a + b * b + c * c, 0.62, 1)
// On continuous meshes use a soft boundary rather than a hard cut.
// x is distance from the midline. Show paired regions on both sides.
const weights = {
  ear: (x, y, z) => {
    const h = y - 1569,
      u = z + 21 + 0.19 * h
    return ramp(x, 63, 69) * (1 - ramp(((u + 1) / 18) ** 2 + (h / 31) ** 2, 0.79, 1.13))
  },
  nose: (x, y, z) => oval(x / 23, (y - 1569) / 35, (z - 102) / 20),
  face: (x, y, z) => band(y, 1508, 1591, 18) * ramp(z, 15, 48) * (1 - ramp(x, 53, 70)),
  shoulder: (x, y, z) => oval((x - 167) / 84, (y - 1350) / 114, (z + 25) / 117),
  abdomen: (x, y, z) => band(y, 944, 1140, 62) * (1 - ramp(x, 111, 158)) * ramp(z, -8, 57),
  waist: (x, y, z) => band(y, 965, 1267, 80) * (1 - ramp(x, 117, 159)) * (1 - ramp(z, -75, -14)),
  arm: (x, y) => ramp(x, 151, 179) * band(y, 901, 1336, 42),
  forearm: (x, y) => ramp(x, 161, 188) * band(y, 912, 1070, 38),
  leg: (x, y) => (1 - ramp(x, 154, 176)) * band(y, 97, 767, 58),
  wrist: (x, y, z) => oval((x - 252) / 59, (y - 892) / 69, (z - 10) / 60),
  elbow: (x, y, z) => oval((x - 221) / 66, (y - 1102) / 90, (z + 37) / 74),
  knee: (x, y, z) => oval((x - 82) / 81, (y - 476) / 100, (z + 19) / 83),
  ankle: (x, y, z) => oval((x - 75) / 51, (y - 77) / 58, (z + 23) / 56),
  skin: () => 1,
  general: () => 1,
}

export function regionGeometry(key, base, fitted = base) {
  const { position: p, kind } = base.attributes
  const weightsById = new Uint8Array(fitted.attributes.position.count)
  if (whole[key]) {
    for (const { box, indices } of solids(base).values()) {
      if (!whole[key](box, kind?.getX(indices[0]))) continue
      for (const i of indices) weightsById[i] = 255
    }
  } else {
    for (let i = 0; i < p.count; i++)
      weightsById[i] = Math.round(255 * weights[key](Math.abs(p.getX(i)), p.getY(i), p.getZ(i)))
  }
  const g = new T.BufferGeometry(),
    src = base.index.array,
    subset = []
  for (let i = 0; i < src.length; i += 3) {
    const a = src[i],
      b = src[i + 1],
      c = src[i + 2]
    if (weightsById[a] || weightsById[b] || weightsById[c]) subset.push(a, b, c)
  }
  for (const [name, attr] of Object.entries(fitted.attributes)) g.setAttribute(name, attr)
  g.setAttribute('strength', new T.BufferAttribute(weightsById, 1, true))
  g.setIndex(subset)
  return g
}

export function regionSource(item) {
  if (item.key === 'head' || item.key === 'jaw') return 'skull'
  return { bones: 'skeleton', shell: 'skin', muscle: 'muscle', cartilage: 'throat' }[item.layer]
}

const vertexShader = `
${chestVertex}
attribute float strength;
uniform float focusSide;
varying vec3 n;
varying float weight, shade;
varying vec2 tex;
#if defined(MUSCLE) || defined(CARTILAGE)
attribute float ambient;
#else
attribute vec2 surface;
#endif
void main(){
  n=normalMatrix*normal;
  weight=focusSide*position.x < 0. ? 0. : strength;
  tex=uv;
  #if defined(MUSCLE) || defined(CARTILAGE)
    shade=ambient;
  #else
    shade=surface.x;
  #endif
  gl_Position=projectionMatrix*modelViewMatrix*vec4(chestPosition(position),1.);
}`
const fragmentShader = `
uniform vec3 tone;
uniform float opacity;
uniform sampler2D albedo;
varying vec3 n;
varying float weight, shade;
varying vec2 tex;
void main(){
  if(weight<.02)discard;
  vec3 normal=normalize(n)*(gl_FrontFacing?1.:-1.);
  vec3 base=tone;
  #ifdef MUSCLE
    base=texture2D(albedo,tex).rgb;
  #endif
  float diffuse=dot(normal,normalize(vec3(-.46,.68,.75)))*.5+.5;
  float rim=pow(1.-abs(normal.z),2.);
  float spec=pow(max(0.,dot(normal,normalize(vec3(-.34,.45,1.)))),28.);
  vec3 rgb=base*vec3(1.04,1.,1.)*(.36+.78*diffuse)*(.43+.57*shade);
  rgb+=vec3(.13,.21,.24)*rim+vec3(.18)*spec;
  gl_FragColor=vec4(rgb,weight*opacity);
}`

function createRegion(body, item, geometry) {
  const isMuscle = item.layer === 'muscle'
  const color = { bones: 0xffdfab, cartilage: 0xffc691, shell: 0xffb188, muscle: 0xff9367 }[item.layer]
  const material = new T.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      tone: { value: new T.Color(color).convertLinearToSRGB() },
      opacity: { value: 1 },
      focusSide: { value: 0 },
      chest: body.chest,
      albedo: body.nodes.muscle.material.uniforms.albedo,
    },
    defines: isMuscle ? { MUSCLE: 1 } : item.layer === 'cartilage' ? { CARTILAGE: 1 } : {},
    side: T.DoubleSide,
    forceSinglePass: true,
    transparent: true,
    depthWrite: false,
  })
  // One depth pass per patch prevents thin translucent structures from
  // accumulating into an opaque block in a multi-region comparison.
  const depth = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      defines: material.defines,
      uniforms: material.uniforms,
      transparent: true,
      depthWrite: true,
      colorWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
    }),
  )
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'indication-' + item.key
  depth.renderOrder = 21 + { cartilage: 0, bones: 0.2, muscle: 0.4, shell: 0.6 }[item.layer]
  mesh.renderOrder = depth.renderOrder + 0.1
  mesh.add(depth)
  body.deep.add(mesh)
  return mesh
}

function cartilage(body) {
  const male = body.models.male
  if (!male.cartilage) {
    body.cartilageRequest ??= body.assembly
      .thyroidStudy()
      .then(({ geometry, center, scale }) => {
        const local = regionGeometry('throat', geometry)
        local.scale(...scale).translate(...center)
        male.cartilage = local
        showRegions(body)
        body.redraw()
      })
      .catch((error) => {
        body.cartilageRequest = null
        console.warn('喉部软骨载入失败', error)
      })
    return null
  }
  if (!body.female) return male.cartilage
  return (body.models.female.cartilage ??= femaleGeometry(male.cartilage))
}

export function showRegions(body) {
  const model = body.models[body.activeModel]
  for (const m of Object.values(body.models)) {
    for (const mesh of m.regions?.values() || []) mesh.visible = false
  }
  const items = body.pointFocus?.items
  if (!items?.length) return
  model.regions ??= new Map()
  for (const item of items) {
    if (!item.layer) continue
    const key = item.key
    if (!model.regions.has(key)) {
      const source = regionSource(item)
      const get = (m) => (source === 'muscle' ? m.muscle.high : m.geometry[source])
      const geometry =
        source === 'throat' ? cartilage(body) : regionGeometry(key, get(body.models.male), get(model))
      if (!geometry) continue
      model.regions.set(key, createRegion(body, item, geometry))
    }
    const mesh = model.regions.get(key)
    mesh.visible = true
    // Isolate the chosen side in a paired close-up. In particular the far
    // ear must not appear through the head beside the selected ear.
    mesh.material.uniforms.focusSide.value = items.length === 1 && item.center[0] ? body.pointFocus.side : 0
    const broad = ['skin', 'general'].includes(key)
    const overlap = ['abdomen', 'face', 'chest', 'head', 'waist', 'pelvis', 'leg', 'arm'].includes(key)
    mesh.material.uniforms.opacity.value = items.length === 1 ? 1 : broad ? 0.18 : overlap ? 0.53 : 0.96
  }
}
