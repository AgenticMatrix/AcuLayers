import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// All coordinates are millimetres in the standing atlas. Use one continuous
// registration for both mesh resolutions, the vascular tree and landmarks.
// These dimensions describe a second teaching subject, not population means.
const smooth = T.MathUtils.smoothstep
const bell = (x) => Math.exp(-x * x)
export const femaleHeight = 1623
export const sexFor = (id) =>
  ['uterus', 'ovary'].includes(id) ? 'female' : id === 'prostate' ? 'male' : null
export const chestScale = [0.9, 0.91, 0.91]

export function femalePoint(p, skin = false) {
  const { x, y, z } = p
  const a = Math.abs(x)
  const sign = Math.sign(x)
  if (y > 1440) {
    const head = smooth(y, 1440, 1500)
    const front = smooth(z, -8, 54)
    const jaw = front * smooth(y, 1462, 1494) * (1 - smooth(y, 1498, 1583))
    p.x *= 0.72 + 0.234 * head + 0.16 * smooth(a, 48, 132) * (1 - head) - 0.045 * jaw
    p.x -= sign * 5 * smooth(a, 64, 87) * (1 - smooth(z, 0, 40)) * bell((y - 1570) / 55)
    // Taper the chin lift out below the mouth so the lower lip and
    // the groove beneath it keep the spacing of the source mesh.
    const chin = smooth(z, -33, 35) * smooth(y, 1445, 1477) * (1 - smooth(y, 1478, 1518))
    p.x += 0.07 * x * chin * bell(a / 38)
    p.y = y + 5 * jaw + (6.5 - 2 * smooth(a, 11, 31)) * chin
    p.z = z * (0.89 + 0.055 * head) - (2.4 + 1.9 * smooth(y, 1511, 1536)) * jaw
    if (front && y > 1475 && y < 1650) {
      // Rounded malar contour, tapered chin and a small lift at the corners
      // of the mouth. Carry these landmarks through to the facial muscles.
      const cheek = bell((a - 42) / 20) * bell((y - 1562) / 24)
      const smile = smooth(a, 10, 28) * (1 - smooth(a, 26, 42)) * bell((y - 1527) / 16)
      const tip = bell((y - 1558) / 14) * bell(a / 20)
      const eye = bell((a - 32) / 18) * bell((y - 1596) / 11)
      p.x += front * (sign * (1.7 * cheek + 1.15 * smile) - 0.16 * x * tip)
      p.y += front * (1.65 * smile + (0.2 * (y - 1596) + 0.09 * (a - 32)) * eye - 2.1 * tip)
      p.z += front * (2.9 * cheek - 3.9 * tip)
    }
    p.x *= 0.91
    p.z *= 0.92
    p.y = femaleHeight + 0.9 * (p.y - 1720)
    return p
  }

  // The free arm and the flank have different cross-sections at the
  // same height. Blend across the gap to keep the elbows and wrists slim.
  const lower = 1 - smooth(y, 945, 1125)
  const arm = smooth(a, 150 + 23 * lower, 174 + 29 * lower) * smooth(y, 660, 724)
  const hip = bell((y - 824) / 150)
  const waist = bell((y - 1085) / 111)
  const upper = smooth(y, 980, 1220)
  const neck = smooth(y, 1390, 1440)
  const limb = 1 - smooth(y, 550, 789)
  const shoulder = smooth(a, 115, 185) * smooth(y, 1120, 1360)
  const trunkX = a * (0.94 - 0.04 * upper + 0.082 * hip - 0.074 * waist - 0.047 * shoulder)
  // The forearm opens progressively from the elbow, with a smaller wrist
  // and the fingertips level with the upper thigh in the reference pose.
  const hand = 1 - smooth(y, 834, 956)
  const handX = 284 + 0.92 * (a - 250) + 0.064 * (900 - y)
  const armX = T.MathUtils.lerp(0.74 * a + 94 + 0.155 * (920 - y), handX, hand)
  const neckWidth = T.MathUtils.lerp(0.6552, 0.8, smooth(a, 48, 132))
  p.x = sign * T.MathUtils.lerp(T.MathUtils.lerp(trunkX, armX, arm), neckWidth * a, neck)
  const medial = 1 - smooth(a, 48, 114)
  p.x -= 5 * limb * Math.tanh(x / 26) + 7 * medial * bell((y - 647) / 151) * Math.tanh(x / 26)
  const depth = T.MathUtils.lerp(0.935 - 0.025 * upper - 0.055 * waist + 0.077 * hip, 0.8, arm)
  // On the back, taper from the shoulder blades up to the nape. Using
  // the short neck transition here leaves a ridge above each scapula.
  const upperBack = smooth(-z, 65, 123) * (1 - arm)
  const neckDepth = T.MathUtils.lerp(neck, smooth(y, 1315, 1410), upperBack)
  p.z = z * T.MathUtils.lerp(depth, 0.8188, neckDepth)
  p.y = T.MathUtils.lerp(y * (0.95 - 0.04 * upper) + 72 * upper, femaleHeight + 0.9 * (y - 1720), neck)
  p.y += arm * (1 - upper) * (23 + 0.13 * (a - 245))
  if (p.y > 963 && p.y < 1354 && a > 80) {
    const axilla = bell((Math.abs(p.x) - 145) / 65) * bell((p.z + 38) / 110)
    p.y +=
      70 *
      axilla *
      smooth(Math.abs(p.x), 106, 127) *
      (1 - smooth(Math.abs(p.x), 153, 205)) *
      smooth(p.y, 963, 1128) *
      (1 - smooth(p.y, 1148, 1354))
  }
  if (y > 750 && y < 1110 && a < 185) {
    // Widen the inlet, shorten the sacrum and open the inferior pubic arch.
    const pelvis = smooth(y, 750, 830) * (1 - smooth(y, 1040, 1110)) * (1 - smooth(a, 138, 185))
    const inlet = pelvis * (1 - smooth(a, 46, 112))
    const arch = smooth(z, -44, 20) * (1 - smooth(y, 839, 898))
    p.x += inlet * Math.tanh(x / 30) * (6 + 13 * arch)
    p.y += pelvis * ((934 - y) * 0.113 + 7 * arch)
    p.z -= inlet * smooth(y, 880, 970) * (1 - smooth(z, -69, -19)) * 6
    p.z -= 10 * pelvis * (1 - smooth(z, -124, -49))
  }
  // Round the transition from the lumbar region to the back of the
  // thigh. Apply it in the registered pose so the layers move together.
  if (p.z < -52 && p.y > 600 && p.y < 1100) {
    const back = smooth(-p.z, 52, 128) * (1 - smooth(Math.abs(p.x), 130, 175))
    const relief = 15 * bell((p.y - 887) / 68) - 5 * bell((p.y - 954) / 58) - 6 * bell((p.y - 765) / 74)
    p.z += back * relief
    if (skin) p.z -= 7 * back * bell((Math.abs(p.x) - 81) / 51) * bell((p.y - 830) / 91)
  }
  if (skin && arm && p.y < 815)
    p.z -= 1.25 * (1 - smooth(Math.hypot(Math.abs(p.x) - 299, p.y - 791, p.z - 19), 5, 16))
  if (skin && p.y > 1090 && p.y < 1350 && p.z > 0) fitChest(p)
  return p
}

// Measure the chest in its final pose, after the movement of the arm.
function fitChest(p) {
  const a = Math.abs(p.x)
  const h = p.y - 1191 + 0.05 * (a - 68)
  const front = smooth(p.z, 0, 65) * (1 - smooth(a, 119, 153))
  const weight = front * smooth(p.y, 1090, 1144) * (1 - smooth(p.y, 1276, 1350))
  const base = 108 - 0.0018 * (a - 30) ** 2 - 0.0036 * Math.max(0, p.y - 1243) ** 2
  const flank = 1 - smooth(a, 78, 136)
  const radius = ((a - 69 - 0.08 * h) / 60) ** 2 + (h / (h < 0 ? 61 : 51)) ** 2
  const tissue =
    weight * Math.exp(-1.2 * radius ** 1.13) * (1 - smooth(-h, 24, 52)) * (0.25 + 0.75 * smooth(a, 0, 32))
  p.z += weight * flank * (base - p.z) + 43 * tissue
  p.x += Math.sign(p.x) * 10 * smooth(a, 59, 123) * tissue
}

export const femaleLandmark = (point) => femalePoint(new T.Vector3(...point)).toArray()

function facialTone(x, y, z, tone) {
  if (z < 40 || y <= 1605 || y > 1642) return tone
  const a = Math.abs(x)
  const line = 1614 + 1.65 * bell((a - 37) / 13) - 0.04 * Math.max(0, a - 40) ** 2
  const width = 1.7 + 0.65 * bell((a - 27) / 11)
  const brow =
    (1 - smooth(Math.abs(y - line), width - 1.3, width + 1.3)) * smooth(a, 10, 20) * (1 - smooth(a, 40, 54))
  return T.MathUtils.lerp(tone, 0.515 * brow, smooth(y, 1605, 1609))
}

// Keep local skin folds clear of the high and low muscle meshes.
function fitSkin(geometry) {
  const p = geometry.attributes.position
  const faces = geometry.index.array
  const rings = new Map()
  const strength = new Float32Array(p.count)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const a = Math.abs(x)
    if (Math.abs(y - 1224) < 75 && Math.abs(a - 146) < 18 && Math.abs(z + 39) < 50) strength[i] = 0.45
    else if (y > 1270 && y < 1410 && z < -60 && a < 155)
      strength[i] =
        0.66 *
        smooth(-z, 60, 97) *
        smooth(y, 1270, 1310) *
        (1 - smooth(y, 1360, 1410)) *
        (1 - smooth(a, 115, 155))
    else if (y > 1100 && y < 1340 && z > 16 && a < 142)
      strength[i] = 0.41 * smooth(z, 16, 65) * smooth(y, 1100, 1150) * (1 - smooth(y, 1280, 1340))
    else if (y > 685 && y < 1040 && z < -22 && a < 165)
      strength[i] = 0.48 * smooth(-z, 22, 88) * smooth(y, 685, 775) * (1 - smooth(y, 954, 1040))
    if (strength[i]) rings.set(i, [])
    if (a > 255 && y < 850) {
      const height = 760 + 0.76 * (y - 760) - 0.4 * (z - 45)
      const outer = Math.abs(a - (299.4 - 0.155 * (y - 768)))
      const inner = Math.abs(a - 279)
      const fold = 1 - smooth(outer, 3, 5) + 0.61 * (1 - smooth(inner, 2, 5))
      const d = (x < 0 ? 21.5 : 20) * fold * smooth(height, 696, 749) * (1 - smooth(height, 777, 810))
      if (height > 701 && height < 805 && Math.min(inner, outer) < 7) rings.set(i, [])
      const thumb = bell((a - 331) / 11) * bell((y - 822) / 11) * bell((z - 45) / 9)
      const knuckle = bell((a - 322) / 7) * bell((y - 778) / 7) * bell((z - 39) / 7)
      p.setXYZ(
        i,
        x + Math.sign(x) * ((a > 289 ? 0.155 * d : 0) - 0.55 * knuckle),
        y - d - 1.2 * thumb,
        z + 0.57 * d + 1.2 * thumb + 0.55 * knuckle,
      )
    }
    // Leave a small margin over the ankle and navel in the overview mesh.
    if (Math.abs(y - 81) < 35 && Math.abs(a - 88) < 25)
      p.setX(i, x + Math.sign(x) * 0.9 * bell((a - 88) / 9) * bell((y - 81) / 12) * bell(z / 15))
    if (Math.abs(y - 974) < 35 && a < 25 && z > 68) p.setZ(i, z + 1.1 * bell(a / 10) * bell((y - 974) / 12))
  }
  // Soften creases locally. The transition weights keep each patch continuous.
  for (let i = 0; i < faces.length; i += 3) {
    for (let j = 0; j < 3; j++) rings.get(faces[i + j])?.push(faces[i + ((j + 1) % 3)])
  }
  const v = new T.Vector3()
  const mean = new T.Vector3()
  for (let pass = 0; pass < 7; pass++) {
    for (const [i, ring] of rings) {
      if (!strength[i] && pass >= 3) continue
      mean.set(0, 0, 0)
      for (const j of ring) mean.add(v.fromBufferAttribute(p, j))
      v.fromBufferAttribute(p, i).lerp(mean.divideScalar(ring.length), strength[i] || 0.35)
      p.setXYZ(i, v.x, v.y, v.z)
    }
  }
  // Soften the lighting across the stretched triangles of the torso.
  geometry.deleteAttribute('normal')
  geometry.computeVertexNormals()
  const normal = geometry.attributes.normal
  for (let pass = 0; pass < 3; pass++) {
    for (const [i, ring] of rings) {
      if (!strength[i]) continue
      mean.set(0, 0, 0)
      for (const j of ring) mean.add(v.fromBufferAttribute(normal, j))
      v.fromBufferAttribute(normal, i).lerp(mean.normalize(), strength[i]).normalize()
      normal.setXYZ(i, v.x, v.y, v.z)
    }
  }
}

// Submillimetre clearance under the gluteal fascia at the iliac crest.
function fitIlium(point) {
  const { x, y, z } = point
  if (y > 938 && y < 1008 && z < -15)
    point.y -= 0.45 * bell((Math.abs(x) - 89) / 18) * bell((y - 972) / 12) * bell((z + 44) / 15)
}

// A second position buffer shares topology, UVs and material channels with
// its source. Never modify the male geometry or re-fit an already fitted mesh.
export function femaleGeometry(g, { matrix, skin, skeleton } = {}) {
  const result = new T.BufferGeometry()
  result.setIndex(g.index)
  result.setDrawRange(g.drawRange.start, g.drawRange.count)
  for (const [key, attr] of Object.entries(g.attributes)) result.setAttribute(key, attr)
  result.userData = { ...g.userData }
  const p = g.attributes.position
  const position = new T.BufferAttribute(new Float32Array(p.count * 3), 3)
  const inverse = matrix?.clone().invert()
  const point = new T.Vector3()
  const surface = skin && g.attributes.surface.clone()
  for (let i = 0; i < p.count; i++) {
    point.fromBufferAttribute(p, i)
    if (matrix) point.applyMatrix4(matrix)
    if (skin) surface.setY(i, facialTone(point.x, point.y, point.z, surface.getY(i)))
    femalePoint(point, skin)
    if (skeleton) fitIlium(point)
    if (inverse) point.applyMatrix4(inverse)
    position.setXYZ(i, point.x, point.y, point.z)
  }
  result.setAttribute('position', position)
  if (skin) {
    fitSkin(result)
    result.setAttribute('surface', surface)
  }
  result.computeBoundingBox()
  return result
}

// Sample the front surface on a 1 mm grid under the two glands. The
// pectoral and skin meshes have different topology and triangle density.
function chestDepth(g) {
  const width = 257,
    y0 = 1130,
    y1 = 1290
  const depth = new Float32Array(width * (y1 - y0 + 1))
  const f = g.index.array
  const p = g.attributes.position.array
  for (let i = 0; i < f.length; i += 3) {
    const a = f[i] * 3,
      b = f[i + 1] * 3,
      c = f[i + 2] * 3
    if (p[a + 2] <= 0 && p[b + 2] <= 0 && p[c + 2] <= 0) continue
    const top = Math.min(y1, Math.floor(Math.max(p[a + 1], p[b + 1], p[c + 1])))
    const bottom = Math.max(y0, Math.ceil(Math.min(p[a + 1], p[b + 1], p[c + 1])))
    if (bottom > top) continue
    const left = Math.max(-128, Math.ceil(Math.min(p[a], p[b], p[c])))
    const right = Math.min(128, Math.floor(Math.max(p[a], p[b], p[c])))
    const bx = p[b] - p[a],
      by = p[b + 1] - p[a + 1]
    const cx = p[c] - p[a],
      cy = p[c + 1] - p[a + 1]
    const area = bx * cy - by * cx
    if (Math.abs(area) < 1e-8) continue
    for (let y = bottom; y <= top; y++) {
      for (let x = left; x <= right; x++) {
        const u = ((x - p[a]) * cy - (y - p[a + 1]) * cx) / area
        const v = ((y - p[a + 1]) * bx - (x - p[a]) * by) / area
        if (u < 0 || v < 0 || u + v > 1) continue
        const j = (y - y0) * width + x + 128
        depth[j] = Math.max(depth[j], (1 - u - v) * p[a + 2] + u * p[b + 2] + v * p[c + 2])
      }
    }
  }
  return (x, y) => {
    const j = (Math.floor(y) - y0) * width + Math.floor(x) + 128
    const t = x - Math.floor(x)
    const lower = T.MathUtils.lerp(depth[j], depth[j + 1], t)
    const upper = T.MathUtils.lerp(depth[j + width], depth[j + width + 1], t)
    return T.MathUtils.lerp(lower, upper, y - Math.floor(y))
  }
}

// Fit each lobe between the actual layers, including around the side of
// the chest. The negative tissue mask selects its teaching colour.
function mammaryTissue(side, segments, inner, outer) {
  const g = new T.SphereGeometry(1, segments, segments / 2)
  const p = g.attributes.position
  const ao = new Uint8Array(p.count)
  const uv = new Uint16Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * side,
      v = p.getY(i),
      w = p.getZ(i)
    const x = side * (64 + 51 * u + 5 * v + 6 * v * v * v)
    const y = 1206 + 56 * v + 4 * u + 8 * Math.max(0, v) ** 2
    const angle = Math.atan2(v, u)
    const ridges = Math.cos(13 * angle + 1.8 * v + Math.sin(6 * u)) * (1 - w * w)
    const grain = Math.sin(x * 0.48 + Math.sin(y * 0.36)) * Math.sin(y * 0.55 + Math.cos(x * 0.58))
    // Bridge the narrow groove at the lateral edge of the pectoral muscle.
    const back = Math.max(inner(x, y), inner(x - side * 12, y) - 12, inner(x - side * 22, y) - 21)
    const space = outer(x, y) - back
    const inset = Math.min(1.8, 0.24 * space)
    const thickness = space - inset - Math.min(4.5, 0.32 * space)
    const relief = 1.85 * ridges + grain + 1.2 * Math.sin(0.29 * x) * Math.cos(0.22 * y)
    const fraction = w < 0 ? 0.34 * (w + 1) ** 2 : 0.34 + 0.66 * w * (1.41 - 0.41 * w)
    const z = back + inset + thickness * fraction + Math.max(w, 0) * relief * smooth(thickness, 4, 20)
    p.setXYZ(i, x, y, z)
    ao[i] = Math.round(218 + 19 * ridges + 16 * grain)
    uv[i * 2] = Math.round((u + 1) * 32767)
    uv[i * 2 + 1] = Math.round((v + 1) * 32767)
  }
  g.computeVertexNormals()
  const n = Int8Array.from(g.attributes.normal.array, (a) => Math.round(127 * a))
  g.setAttribute('normal', new T.BufferAttribute(n, 3, true))
  g.setAttribute('uv', new T.BufferAttribute(uv, 2, true))
  g.setAttribute('ambient', new T.BufferAttribute(ao, 1, true))
  g.setAttribute('lumen', new T.BufferAttribute(new Int8Array(p.count).fill(-127), 1, true))
  return g
}

export function femaleMuscle(g, skin, segments) {
  const muscle = femaleGeometry(g)
  const inner = chestDepth(muscle)
  const outer = chestDepth(skin)
  const mesh = mergeGeometries([
    muscle,
    ...[-1, 1].map((side) => mammaryTissue(side, segments, inner, outer)),
  ])
  mesh.computeBoundingBox()
  return mesh
}

// An organ may be replaced by a newly loaded high-detail specimen while
// the user switches models. Cache the pair on that mesh, not on its name.
const pairs = new WeakMap()
// Tubes built directly around a registered centreline already have their
// own geometry. Preserve it when switching back and forth between models.
export function registerFemaleModel(mesh, geometry) {
  pairs.set(mesh, [mesh.geometry, geometry])
}

export function modelGeometry(mesh, female, local = false) {
  let pair = pairs.get(mesh)
  if (!pair && female) {
    pair = [mesh.geometry, femaleGeometry(mesh.geometry, { matrix: local ? mesh.matrix : null })]
    pairs.set(mesh, pair)
  }
  return pair ? pair[Number(female)] : mesh.geometry
}
export function showModel(mesh, female, local = false) {
  mesh.geometry = modelGeometry(mesh, female, local)
}

export function releaseModel(mesh) {
  const pair = pairs.get(mesh)
  if (!pair) return
  pairs.delete(mesh)
  pair[1].dispose()
  mesh.geometry = pair[0]
}
