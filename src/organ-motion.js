import * as T from 'three'

const { smoothstep: smooth, clamp, lerp } = T.MathUtils

// Nominal quiet breathing and postprandial gastric motility at 1x.
// The other tubular organs still use accelerated teaching cycles.
const breath = {
  title: '呼吸模拟',
  period: 4,
  stage: (u) => (u < 0.4 ? '吸气' : '呼气'),
  note: '静息示意 · 每分钟 15 次，吸气时膈肌下移',
}
// Reference path from the body to the distal antrum, in mm. The
// interval between successive waves is shorter than their transit time.
const gastricLength = 120
const gastricSpeed = 3
const gastricPeriod = 20
const gastric = {
  title: '胃蠕动',
  period: gastricPeriod,
  cycles: gastricLength / (gastricSpeed * gastricPeriod),
  width: 0.34,
  stage: () => '餐后',
  note: '约每分钟 3 次 · 胃体向胃窦推进',
}
export function gastricStrength(u) {
  return (0.12 + 0.21 * smooth(u, 0.22, 0.84)) * smooth(u, 0, 0.21) * (1 - smooth(u, 0.91, 1))
}
export function contractionAt(phase, site, width) {
  if (!width) return 0
  const d = Math.abs(phase - site)
  return 1 - smooth(Math.abs(d - Math.round(d)), 0, width)
}
const tubeStage = (u) => (u < 1 / 3 ? '上段' : u < 2 / 3 ? '中段' : '下段')
const swallow = { title: '食管蠕动', period: 4, width: 0.16, stage: tubeStage, note: '收缩波沿食管向下推进' }
const colon = {
  title: '大肠蠕动',
  period: 8,
  width: 0.14,
  stage: (u) => (u < 0.3 ? '升结肠' : u < 0.58 ? '横结肠' : '降结肠'),
  note: '观察结肠的推进性收缩',
}
const ureter = { title: '输尿管蠕动', period: 5, width: 0.17, stage: tubeStage, note: '收缩波向膀胱方向推进' }
const hepatic = { ...breath, title: '呼吸联动', note: '观察肝脏随膈肌上下移动' }
export const motions = {
  lung: breath,
  trachea: breath,
  skeleton: { ...breath, title: '胸廓运动', note: '吸气时胸廓向上、向外展开' },
  diaphragm: breath,
  liver: hepatic,
  liverBack: hepatic,
  stomach: gastric,
  stomachShell: gastric,
  food: swallow,
  foodWall: swallow,
  colon,
  gutWall: { ...colon, stage: tubeStage, note: '观察肠壁各层的收缩与舒张' },
  bowel: {
    title: '小肠分节运动',
    period: 3.6,
    width: 0.46,
    stage: () => '交替',
    note: '相邻肠段交替收缩与舒张',
  },
  ureter,
  ureterWall: ureter,
}

export function breathing(t) {
  const phase = (t / breath.period) % 1
  return phase < 0.4 ? smooth(phase, 0, 0.4) : 1 - smooth(phase, 0.4, 1)
}

// Shared by the ribs, intercostal muscle envelope, skin, depth masks
// and meridian lines. Keep the spine and arms fixed. The lower ribs
// widen laterally while the front of the chest lifts and moves forward.
export const chestVertex = `
uniform vec2 chest;
vec3 chestPosition(vec3 p) {
  float x=abs(p.x)/(1.-.1*chest.y);
  float y=p.y+chest.y*mix(43.,86.,smoothstep(1250.,1350.,p.y));
  float trunk=(1.-smoothstep(124.,168.,x))*smoothstep(935.,1140.,y)*(1.-smoothstep(1325.,1430.,y));
  trunk*=max(smoothstep(7.,22.,x),smoothstep(-32.,-14.,p.z));
  float front=smoothstep(-85.,55.,p.z);
  float rib=smoothstep(1085.,1225.,y);
  float side=smoothstep(18.,110.,x)*smoothstep(-88.,-14.,p.z);
  return p+chest.x*trunk*vec3(sign(p.x)*side*4.4,3.8*front*rib,front*(4.8+1.2*rib));
}`

// Same projection for the interactive point labels as the line shader.
export function moveChestPoint(p, chest) {
  const x = Math.abs(p.x) / (1 - 0.1 * chest.y),
    y = p.y + chest.y * (43 + 43 * smooth(p.y, 1250, 1350))
  const trunk = (1 - smooth(x, 124, 168)) * smooth(y, 935, 1140) * (1 - smooth(y, 1325, 1430))
  const front = smooth(p.z, -85, 55),
    rib = smooth(y, 1085, 1225)
  const side = smooth(x, 18, 110) * smooth(p.z, -88, -14)
  const a = chest.x * trunk * Math.max(smooth(x, 7, 22), smooth(p.z, -32, -14))
  return p.set(
    p.x + a * Math.sign(p.x) * side * 4.4,
    p.y + a * 3.8 * front * rib,
    p.z + a * front * (4.8 + 1.2 * rib),
  )
}

export const chestExcursion = (t) => breathing(t) - 0.84

// Use the same millimetre frame for isolated organs and their in-body
// counterparts, including the oblique orientation of the diaphragm study.
export const thoraxPoses = {
  lung: [
    [0, 1335, -5],
    [1.56, 1.49, 1.52],
  ],
  trachea: [
    [4, 1339, -1],
    [1.35, 1.35, 1.35],
  ],
  diaphragm: [
    [0, 1167, 15],
    [1.215, 1.215, 1.215],
    [-32, 0, 0],
  ],
}

function breathingFrame(mesh, key, assembled) {
  if (assembled) return mesh.matrix
  if (!thoraxPoses[key]) return new T.Matrix4()
  const [p, s, [tilt = 0] = []] = thoraxPoses[key]
  return new T.Matrix4()
    .makeRotationX(T.MathUtils.degToRad(tilt))
    .scale(new T.Vector3(...s))
    .setPosition(...p)
}

// The motion is greatest at the two domes and the dependent lung bases.
// Keep the trachea, apices, spinal attachments and pulmonary roots steady.
export function inspiration(key, p, assembled, out) {
  const { x, y, z } = p
  if (!assembled && (key === 'liver' || key === 'liverBack'))
    return out.set(0, -7 - 3 * smooth(y, -60, 55), 1)
  const side = Math.abs(x)
  const hilum = 1 - smooth(y, 1260, 1320) * (1 - smooth(side, 41, 69))
  const dome = smooth(y, 1090, 1190) * (1 - smooth(y, 1250, 1360))
  const free = (0.78 + 0.22 * smooth(side, 5, 36)) * (1 - 0.4 * smooth(side, 89, 126))
  // The shared cardiac border slides less than the free chest wall.
  // Match the diaphragm at the base and taper to the fixed mediastinum.
  const lung = assembled && key === 'lung'
  const notch = lung
    ? smooth(x, 20, 49) *
      (1 - smooth(x, 75, 105)) *
      smooth(z, 1, 26) *
      smooth(y, 1225, 1246) *
      (1 - smooth(y, 1273, 1310))
    : 0
  const wall = lung ? 1 + 0.89 * smooth(y, 1218, 1251) : 1
  const expand =
    wall *
    (1 - 0.85 * notch) *
    smooth(y, 1160, 1260) *
    (1 - smooth(y, 1345, 1410)) *
    smooth(side, 8, 54) *
    hilum
  out.set(
    x * 0.052 * expand,
    -16 * dome * (1 - 0.65 * notch) * free * smooth(z, -94, -39) * hilum,
    z * (z > 0 ? 0.096 : 0.056) * expand,
  )
  // The costal margins follow the ribs. Only the dome descends freely.
  if (key === 'diaphragm' && assembled) {
    const posterior = (1 - smooth(y, 1153, 1203)) * (1 - smooth(z, -18, 32))
    const anterior = smooth(z, 60, 88) * (1 - smooth(y, 1184, 1222))
    const attached = Math.max(
      posterior,
      anterior,
      smooth(z, 80, 91),
      smooth(side, 87, 110) * (1 - smooth(y, 1145, 1180)),
    )
    if (attached > 0) out.lerp(moveChestPoint(p.clone(), { x: 1, y: 0 }).sub(p), attached)
  }
  return out
}

// Use polar coordinates around the lesser curvature. The external specimen
// sweeps forward in Z towards the antrum. The cutaway has a flat anterior rim.
function stomach(key, x, y, z, out) {
  const shell = key === 'stomachShell'
  const dx = x + (shell ? 36 : 21),
    dy = (shell ? 14 : 0) - y
  const angle = Math.atan2(dy, dx)
  const radius = Math.sqrt(dx * dx + dy * dy)
  const antrum = smooth(angle, 0.22, 1.95)
  const centre = shell ? 75 - 10 * antrum : 65 - 11 * antrum
  const depth = shell ? -8 + 56 * smooth(angle, 0, 1.6) : 2
  // A train of locally narrowing rings. Attenuate the fundus and fade
  // out before the downstream duodenal segment, even at phase wrapping.
  const u = clamp((angle + 0.34) / 2.5, 0, 1)
  // The cutaway spans 210 mm rather than the 150 mm external specimen.
  // Reduce distal displacement to keep the two antral excursions comparable.
  const scale = shell ? 1 : 0.91 - 0.29 * smooth(u, 0.32, 0.65)
  const strength = gastricStrength(u) * smooth(radius, 8, 36) * scale
  const radial = strength * (centre / Math.max(radius, 1) - 1)
  out.set(dx * radial, -dy * radial, (depth - z) * strength * 0.76, u * gastric.cycles)
}

// Centres of successive turns from the ascending to the descending colon.
const turns = [
  [-60, 7, 7],
  [-61, 24, 6],
  [-59, 41, 5],
  [-55, 63, 6],
  [-41, 78, 24],
  [-19, 71, 40],
  [0, 68, 46],
  [17, 68, 46],
  [45, 80, 23],
  [59, 69, 7],
  [61, 43, 4],
  [64, 24, 1],
  [65, 10, 2],
  [63, -9, 6],
  [54, -24, 8],
]
function largeIntestine(x, y, z, out) {
  let a = (Math.atan2(y - 7, -x) * 12) / Math.PI
  if (a < -6) a += 24
  const i = clamp(Math.floor(a), 0, turns.length - 2)
  const v = clamp(a - i, 0, 1),
    start = turns[i],
    end = turns[i + 1]
  const k = 0.34 * smooth(a, 0, 1.6) * (1 - smooth(a, 12, 14))
  out.set(
    (lerp(start[0], end[0], v) - x) * k,
    (lerp(start[1], end[1], v) - y) * k,
    (lerp(start[2], end[2], v) - z) * k,
    clamp(a / 14, 0, 1),
  )
}

// Interleaved contraction sites inside distinct coils. A smooth compact
// support keeps neighbouring folds and surface vessels continuous.
const segments = [
  [-32, -88, -7],
  [15, -50, 15],
  [-1, -81, -9],
  [-56, -15, -7],
  [-24, 23, 18],
  [-15, -59, 3],
  [31, -24, 11],
  [-1, -10, 21],
  [-40, 88, -17],
  [54, -9, -1],
  [-58, -65, -9],
  [39, 41, 9],
  [46, -56, 2],
  [15, 25, 17],
  [0, 63, -3],
  [-59, 46, -6],
  [-24, 41, -6],
  [-25, -34, 13],
  [-40, 1, 9],
  [-50, 25, 13],
]
function smallIntestine(x, y, z, out) {
  let best = 14 * 14
  out.set(0, 0, 0, 0)
  for (let i = 0; i < segments.length; i++) {
    const c = segments[i],
      dx = c[0] - x,
      dy = c[1] - y,
      dz = c[2] - z
    const d = dx * dx + dy * dy + dz * dz
    if (d >= best) continue
    best = d
    const k = 0.31 * (1 - smooth(d, 32, 196))
    out.set(dx * k, dy * k, dz * k, (i % 2) * 0.5)
  }
}

// Fit a cross-section centre along each tube so the wave doesn't pull a
// curved oesophagus or either ureter towards the midline.
function tube(key, positions) {
  const paired = key === 'ureter'
  const centres = Array.from({ length: paired ? 2 : 1 }, () =>
    Array.from({ length: 51 }, () => new T.Vector3()),
  )
  const row = (x) => centres[paired && x > 0 ? 1 : 0]
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i)
    const c = row(x)[clamp(Math.round((positions.getY(i) + 100) / 4), 0, 50)]
    c.x += x
    c.z += positions.getZ(i)
    c.y++
  }
  for (const path of centres) for (const c of path) c.divideScalar(c.y || 1)
  return (x, y, z, out) => {
    const v = clamp((y + 100) / 4, 0, 50),
      i = Math.min(49, Math.floor(v))
    const path = row(x),
      a = path[i],
      b = path[i + 1]
    const high = paired ? 23 : 100
    const k = 0.4 * smooth(y, -97, -74) * (1 - smooth(y, high - 18, high))
    out.set(
      (lerp(a.x, b.x, v - i) - x) * k,
      0,
      (lerp(a.z, b.z, v - i) - z) * k,
      clamp((high - y) / (high + 97), 0, 1),
    )
  }
}

function wallSection(x, y, z, out) {
  // The layer cutaways share the oblique cylinder axis from sculpt.py.
  const u = 0.7473 * x + 0.3808 * y + 0.5446 * z
  const k = 0.23 * smooth(u, -92, -57) * (1 - smooth(u, 52, 92))
  out.set((0.7473 * u - x) * k, (0.3808 * u - y) * k, (0.5446 * u - z) * k, clamp((u + 92) / 184, 0, 1))
}

export function bindContraction(mesh, key) {
  const { geometry: g, material: m } = mesh
  const positions = g.attributes.position,
    count = positions.count
  const field =
    key === 'stomachShell' || key === 'stomach'
      ? stomach.bind(null, key)
      : key === 'colon'
        ? largeIntestine
        : key === 'bowel'
          ? smallIntestine
          : key.endsWith('Wall')
            ? wallSection
            : tube(key, positions)
  const offset = new T.BufferAttribute(new Float32Array(count * 4), 4)
  const d = new T.Vector4()
  for (let i = 0; i < count; i++) {
    field(positions.getX(i), positions.getY(i), positions.getZ(i), d)
    offset.setXYZW(i, d.x, d.y, d.z, d.w)
  }
  g.setAttribute('contraction', offset)
  m.defines.CONTRACTION = 1
}

export function bindMotion(mesh, key, assembled = false) {
  const profile = motions[key]
  const wave = profile?.width
  const breathe =
    (profile && !wave) ||
    (assembled && ['stomachShell', 'bowel', 'food', 'gall', 'abdominalBranch'].includes(key))
  if (!wave && !breathe) return
  const { geometry: g, material: m } = mesh
  const positions = g.attributes.position
  const count = positions.count
  if (breathe) {
    const offset = new T.BufferAttribute(new Float32Array(count * 3), 3)
    const frame = breathingFrame(mesh, key, assembled)
    const fromWorld = new T.Matrix3().setFromMatrix4(frame).invert()
    const point = new T.Vector3(),
      delta = new T.Vector3()
    for (let i = 0; i < count; i++) {
      point.fromBufferAttribute(positions, i)
      point.applyMatrix4(frame)
      inspiration(key, point, assembled, delta)
      // Follow the stomach at both junctions, fading along the oesophagus
      // and descending duodenum before reaching their more distant segments.
      if (key === 'food') delta.multiplyScalar(1 - smooth(point.y, 1215, 1270))
      if (key === 'bowel') delta.multiplyScalar(smooth(point.y, 1100, 1132))
      delta.applyMatrix3(fromWorld)
      if (g.attributes.route && key === 'abdominalBranch')
        delta.multiplyScalar(smooth(g.attributes.route.getZ(i), 3, 25))
      offset.setXYZ(i, delta.x, delta.y, delta.z)
    }
    g.setAttribute('inspiration', offset)
    m.defines.BREATHING = 1
  }
  if (wave && !g.attributes.contraction) bindContraction(mesh, key)
  m.uniforms.motion = { value: new T.Vector3() }
  mesh.userData.motion = { profile }
}

export function animateOrgan(mesh, t, enabled) {
  const { profile } = mesh.userData.motion
  const state = mesh.material.uniforms.motion.value
  const phase = profile?.width ? (t / profile.period) % 1 : 0
  // The fitted body pose is near full inspiration. Limit expansion beyond it.
  state.set(enabled ? chestExcursion(t) : 0, phase, enabled ? profile?.width || 0 : 0)
}

// Adjacent structures can use a different landmark in a close-up.
// Find the nearest material point only when the landmark changes.
export function moveBodyAnchor(mesh, point) {
  const geometry = mesh.geometry
  const previous = geometry.userData.motionPoint
  if (!previous || point.some((value, i) => value !== previous[i])) {
    geometry.userData.motionPoint = point
    const target = new T.Vector3().fromArray(point).applyMatrix4(mesh.matrix.clone().invert())
    const p = new T.Vector3()
    const positions = geometry.attributes.position
    let best = Infinity
    for (let i = 0; i < positions.count; i++) {
      const d = p.fromBufferAttribute(positions, i).distanceToSquared(target)
      if (d < best) {
        best = d
        geometry.userData.motionVertex = i
      }
    }
  }
  const delta = moveAnchor(mesh, geometry.userData.motionVertex, new T.Vector3())
  return delta
    .multiply(mesh.scale)
    .applyQuaternion(mesh.quaternion)
    .add(new T.Vector3().fromArray(point))
    .toArray()
}

// Apply the same weights to the exact surface vertex used for a label.
export function moveAnchor(mesh, i, p) {
  const { inspiration, contraction } = mesh.geometry.attributes
  const { x: volume, y: phase, z: width } = mesh.material.uniforms.motion.value
  if (inspiration) p.addScaledVector(new T.Vector3().fromBufferAttribute(inspiration, i), volume)
  if (contraction && width) {
    p.addScaledVector(
      new T.Vector3().fromBufferAttribute(contraction, i),
      contractionAt(phase, contraction.getW(i), width),
    )
  }
  return p
}

export const motionVertex = `
#if defined(BREATHING) || defined(CONTRACTION)
uniform vec3 motion;
varying vec3 offsetView;
#ifdef BREATHING
attribute vec3 inspiration;
#endif
#ifdef CONTRACTION
attribute vec4 contraction;
#endif
vec3 animateOrgan(vec3 point) {
  vec3 delta = vec3(0.);
  #ifdef BREATHING
  delta += inspiration * motion.x;
  #endif
  #ifdef CONTRACTION
  float d=abs(fract(motion.y-contraction.w+.5)-.5);
  if(motion.z>0.) delta+=contraction.xyz*(1.-smoothstep(0.,motion.z,d));
  #endif
  offsetView = mat3(modelViewMatrix)*delta;
  return point+delta;
}
#else
vec3 animateOrgan(vec3 point){return point;}
#endif`

// Use the change in surface tangents to bend the smooth normal with the wall.
export const motionFragment = `
#if defined(BREATHING) || defined(CONTRACTION)
varying vec3 offsetView;
vec3 motionNormal(vec3 n,vec3 viewPoint){
  vec3 dx=dFdx(viewPoint),dy=dFdy(viewPoint);
  vec3 a=cross(dy,n),b=cross(n,dx);
  float det=dot(dx,a);
  vec3 slope=dot(n,dFdx(offsetView))*a+dot(n,dFdy(offsetView))*b;
  return normalize(n-clamp(slope*sign(det)/max(abs(det),1.e-8),vec3(-.65),vec3(.65)));
}
#else
vec3 motionNormal(vec3 n,vec3 viewPoint){return n;}
#endif`

// Shared by the heart surface and its coronary microcirculation.
export const cardiacVertex = `
vec3 cardiacPosition(vec3 p,float squeeze,float atrial,out mat2 turn) {
    float base=1.-smoothstep(-22.,14.,p.y);
    float apex=1.-smoothstep(-60.,-8.,p.y);
    float phase=base*squeeze;
    float twist=apex*.107*squeeze;
    float c=cos(twist),s=sin(twist);
    turn=mat2(c,s,-s,c);
    float contraction=1.-phase*.061-atrial*.029*smoothstep(-4.,13.,p.y)*(1.-smoothstep(18.,38.,p.y));
    p.xz=turn*p.xz*contraction;
    p.y+=phase*(1.15-.052*p.y);
    p.x-=apex*squeeze*1.28;
    return p;
}`
