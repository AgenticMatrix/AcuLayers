import { localMarks, dorsalForearm, thigh } from './meridian-landmarks.js'
import * as T from 'three'
import { scales } from './meridian-study.js'
import { MeshBVH } from 'three-mesh-bvh'

// Guide the schematic curves around joints and across the surfaces
// between modeled points. These bends never appear as named locations.
const bends = {
  LU2: [
    [158, 1356, 45],
    [195, 1293, 20],
  ],
  LI16: [
    [93, 1430, -26],
    [58, 1440, -10],
  ],
  ST8: [
    [65, 1599, 45],
    [58, 1524, 40],
  ],
  ST18: [[69, 1231, 102]],
  SP10: [[37, 682, 46]],
  HT1: [[161, 1200, -19]],
  SI15: [[55, 1457, -56]],
  BL8: [[25, 1661, -114]],
  BL10: [[38, 1440, -102]],
  BL54: [
    [83, 719, -98],
    [94, 579, -88],
  ],
  KI1: [[73, 10, 39]],
  KI10: [
    [29, 634, -43],
    [31, 756, 13],
    [34, 818, 50],
  ],
  PC1: [[160, 1304, 39]],
  TE15: [[65, 1446, -71]],
  GB12: [
    [70, 1595, -62],
    [69, 1655, -1],
  ],
  GB18: [[45, 1661, -90]],
  GB21: [
    [132, 1391, -15],
    [147, 1340, -23],
  ],
  LR8: [[21, 535, -20]],
  CV1: [[0, 815, 42]],
  GV1: [[0, 822, -119]],
}
const vec = (x, y, z) => new T.Vector3(x, y, z)

// Separate, unnumbered orientation marks. Coordinates are projected on
// the same mesh as the pins and do not participate in meridian paths.
const landmarks = {
  ...localMarks,
  眉间: [0, 1609, 91],
  眼外角: [53, 1593, 63],
  鼻翼: [18, 1557, 92],
  耳屏: [73, 1567, 8],
  耳尖: [89, 1600, -2],
  口角: [29, 1527, 75],
  下颌角: [58, 1518, 10],
  颏部: [0, 1498, 85],
  头顶: [0, 1720, -21],
  枕外隆凸: [0, 1570, -113],
  前发际中点: [0, 1651, 69],
  后发际中点: [0, 1500, -97],
  眉弓: [34, 1611, 86],
  颧弓: [66, 1575, 54],
  第一二掌骨间: [292, 845, 11],
  食指末节: [309, 752, 80],
  拇指末节: [323, 817, 60],
  小指末节: [196, 776, 68],
  大趾末节: [86, 29, 151],
  第五趾外侧: [141, 27, 117],
  足背中部: [98, 49, 65],
  胸背正中: [0, 1278, -140],
  第七胸椎区: [0, 1225, -130],
  第二腰椎区: [0, 1012, -104],
  第四腰椎区: [0, 948, -121],
  后颈根部: [0, 1431, -110],
  胸骨上窝: [0, 1405, 66],
  锁骨中段: [83, 1399, 73],
  肩峰: [184, 1410, -13],
  腋前襞: [156, 1304, 38],
  肩胛下角: [96, 1229, -138],
  胸剑联合: [0, 1248, 117],
  脐中: [0, 1010, 100],
  髂嵴: [137, 986, -62],
  髂前上棘: [114, 952, 65],
  骶部中线: [0, 905, -136],
  臀沟: [78, 795, -122],
  肘尖: [216, 1100, -88],
  肘横纹中部: [217, 1101, 11],
  肘外侧: [274, 1105, -38],
  桡骨茎突: [273, 916, 16],
  腕掌侧横纹: [250, 903, 39],
  腕背侧横纹: [250, 900, -22],
  大鱼际: [286, 852, 52],
  掌心: [264, 829, 59],
  手背中部: [263, 831, 9],
  中指尖: [279, 728, 103],
  髌骨上缘: [84, 516, 55],
  髌韧带: [87, 482, 51],
  腘横纹: [78, 486, -87],
  腓骨头: [135, 443, -36],
  胫骨内侧髁: [20, 458, -32],
  小腿后侧: [82, 308, -112],
  内踝尖: [39, 89, -26],
  外踝尖: [115, 80, -27],
  踝前横纹: [84, 84, 26],
  跟腱内侧: [63, 89, -83],
  跟腱外侧: [99, 82, -83],
  食指掌指关节: [286, 808, 28],
  第二掌骨基底: [271, 872, -1],
  鼻下缘: [0, 1553, 94],
  上唇缘: [0, 1534, 91],
  足跟: [79, 25, -80],
  足底前部: [116, -5, 66],
  足背: [108, 45, 90],
  足外缘: [151, 34, 44],
}
function surfaceBinding(skin) {
  const tri = new T.Triangle()
  return (hit) => {
    const face = 3 * hit.faceIndex
    const ids = skin.index.array.subarray(face, face + 3)
    tri.setFromAttributeAndIndices(skin.attributes.position, ...ids)
    const weights = tri.getBarycoord(hit.point, vec())
    return { ids, weights: weights.toArray() }
  }
}

// Keep atlas indices in their original order: male and female use the
// same triangles. Each route sample is bound by barycentric coordinates.
export function registerSurface(skin, points) {
  const tree = new MeshBVH(skin, { indirect: true })
  const project = (v) => tree.closestPointToPoint(v)
  const attach = surfaceBinding(skin)
  const pins = [],
    lines = [],
    branches = []
  function bindCurve(knots) {
    const curve = new T.CatmullRomCurve3(knots)
    const path = curve.getSpacedPoints(Math.max(4, Math.ceil(curve.getLength() / 4))).map(project)
    // Relax small projection jumps without moving either endpoint.
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < path.length - 1; i++) {
        const mid = path[i - 1].point.clone().lerp(path[i + 1].point, 0.5)
        path[i] = project(mid.lerp(path[i].point, 0.23))
      }
    }
    return path.map(attach)
  }
  for (const side of [1, -1]) {
    let prev, wrist
    const main = new Map()
    const mirrored = ([x, y, z]) => vec(side * x, y, z)
    for (const point of points) {
      if (!point.pos) continue
      if (point.channel === 'EX') {
        for (const [site, pos] of (point.sites || [point.pos]).entries()) {
          if (!pos[0] && side < 0) continue
          pins.push({ point, side, site, ...attach(project(mirrored(pos))) })
        }
        continue
      }
      if (!point.bilateral && side < 0) continue
      const hit = project(mirrored(point.pos))
      pins.push({ point, side, site: 0, ...attach(hit) })
      main.set(point.code, { point, hit })
      // Two dorsal chains meet in the popliteal fossa. The order in a
      // printed catalogue does not describe a path from the knee to T2.
      if (point.code === 'BL41') prev = main.get('BL10')
      if (point.code === 'BL55') prev = main.get('BL40')
      if (point.code === 'BL31') prev = main.get('BL27')
      if (point.code === 'BL54' || point.code === 'BL34') {
        const dest = point.code === 'BL54' ? main.get('BL40') : main.get('BL30')
        lines.push({
          channel: 'BL',
          side,
          from: point.code,
          to: dest.point.code,
          path: bindCurve([hit.point, ...(bends[point.code] || []).map(mirrored), dest.hit.point]),
        })
      }
      // The hand branch goes to the index finger. Keep it separate from
      // the numbered LU chain, which ends on the thumb.
      if (point.code === 'LU7') wrist = hit.point
      if (point.code === 'LI1' && wrist) {
        const bends = [
          [260, 899, 40],
          [271, 845, 57],
          [289, 798, 58],
          [304, 768, 66],
        ]
        branches.push({
          side,
          from: 'LU7',
          to: 'LI1',
          path: bindCurve([wrist, ...bends.map(mirrored), hit.point]),
        })
      }
      if (prev && prev.point.channel === point.channel) {
        const path = bindCurve([prev.hit.point, ...(bends[prev.point.code] || []).map(mirrored), hit.point])
        lines.push({
          channel: point.channel,
          from: prev.point.code,
          to: point.code,
          side,
          path,
        })
      }
      prev = { point, hit }
    }
  }
  const references = []
  for (const [name, [x, y, z]] of Object.entries(landmarks)) {
    for (const side of x ? [1, -1] : [1])
      references.push({ name, side, paired: !!x, ...attach(project(vec(x * side, y, z))) })
  }
  return { tree, pins, lines, branches, references }
}

export function fitSurface(registration, skin) {
  const tree = registration.tree.geometry === skin ? registration.tree : new MeshBVH(skin, { indirect: true })
  const scratch = vec()
  function fit({ ids, weights }) {
    const position = vec(),
      normal = vec()
    for (let i = 0; i < 3; i++) {
      position.addScaledVector(scratch.fromBufferAttribute(skin.attributes.position, ids[i]), weights[i])
      normal.addScaledVector(scratch.fromBufferAttribute(skin.attributes.normal, ids[i]), weights[i])
    }
    return { position, normal: normal.normalize() }
  }
  const pins = registration.pins.map((p) => ({ point: p.point, side: p.side, site: p.site, ...fit(p) }))
  // A curve that was sampled densely on the base mesh can stretch over
  // the jaw or armpit on the other body. Refine those intervals on its skin.
  const attach = surfaceBinding(skin)
  // Calibrate relative heights after fitting each subject. Reproject along
  // the local skin, preserving the landmark's transverse placement.
  const references = registration.references.map(({ name, side, paired, ...sample }) => ({
    name,
    side,
    paired,
    ...fit(sample),
  }))
  const offsets = new Map()
  // Corresponding midline and paired dorsal sites share a transverse
  // level. Keep the lateral distance on each subject's own fitted surface.
  const dorsal = new Map(
    pins
      .filter((p) => p.point.channel === 'GV' && p.position.y > 870)
      .map((p) => [p.point.pos[1], p.position.y]),
  )
  function align(pin, side, y) {
    const before = pin.position.clone()
    for (let i = 0; i < 10 && Math.abs(pin.position.y - y) > 0.01; i++) {
      const sample = pin.position.clone()
      sample.y = y
      Object.assign(pin, fit(attach(tree.closestPointToPoint(sample))))
    }
    offsets.set(pin.point.code + '/' + side, pin.position.clone().sub(before))
  }
  for (const pin of pins) {
    if (pin.point.channel !== 'BL' || pin.point.region !== '背部' || Number(pin.point.code.slice(2)) >= 41)
      continue
    const y = dorsal.get(pin.point.pos[1])
    if (y !== undefined) align(pin, pin.side, y)
  }
  for (const side of [1, -1]) {
    const anchors = new Map(pins.filter((p) => p.side === side && !p.site).map((p) => [p.point.code, p]))
    // Heights only. Keep radial / ulnar and medial / lateral offsets on
    // their own skin tracks. The pubic reference is the midline CV2.
    const reference = (name) => references.find((r) => r.name === name && r.side === side)
    const height = (name) => reference(name).position.y
    const wrist = reference('腕背侧横纹')
    wrist.position.copy(anchors.get('TE4').position)
    wrist.normal.copy(anchors.get('TE4').normal)
    for (const [code, units] of Object.entries(dorsalForearm)) {
      align(
        anchors.get(code),
        side,
        T.MathUtils.lerp(anchors.get('TE4').position.y, height('肘尖'), units / 12),
      )
    }
    const pubic = pins.find((pin) => pin.point.code === 'CV2').position.y
    for (const [code, units] of Object.entries(thigh)) {
      const base = height(code === 'SP10' ? '髌底内端' : '髌底外端')
      align(anchors.get(code), side, T.MathUtils.lerp(base, pubic, units / 18))
    }
    for (const { a, b, count, offsets: units } of scales) {
      const start = anchors.get(a),
        end = anchors.get(b)
      if (!start || !end) continue
      for (const [code, unit] of Object.entries(units)) {
        const pin = anchors.get(code)
        if (!pin) continue
        align(pin, side, T.MathUtils.lerp(start.position.y, end.position.y, unit / count))
      }
    }
  }
  // Use the fitted umbilicus and upper/lower abdominal endpoints, even
  // when the reference acupoint is absent from the 365 reading list.
  const midline = new Map(
    pins.filter((p) => p.point.channel === 'CV').map((p) => [p.point.code, p.position.y]),
  )
  const rowHeights = new Map()
  for (const pin of pins) {
    const { channel, code, pos } = pin.point
    const n = Number(code.slice(2))
    const height =
      channel === 'ST' && n >= 19 && n <= 30
        ? 25 - n
        : channel === 'KI' && n >= 11 && n <= 21
          ? n - 16 + (n >= 17 ? 1 : 0)
          : code === 'SP15'
            ? 0
            : code === 'SP16'
              ? 3
              : null
    if (height !== null) {
      const y = T.MathUtils.lerp(
        midline.get('CV8'),
        midline.get(height >= 0 ? 'CV16' : 'CV2'),
        Math.abs(height) / (height >= 0 ? 8 : 5),
      )
      align(pin, pin.side, y)
    }
    if (channel === 'BL' && n >= 11 && n <= 30) rowHeights.set(pos[1], pin.position.y)
  }
  for (const pin of pins) {
    const { channel, code, pos } = pin.point
    if (
      channel === 'BL' &&
      Number(code.slice(2)) >= 41 &&
      Number(code.slice(2)) <= 54 &&
      rowHeights.has(pos[1])
    ) {
      align(pin, pin.side, rowHeights.get(pos[1]))
    }
  }
  function route({ path: samples, side, from, to }) {
    const start = offsets.get(from + '/' + side),
      end = offsets.get(to + '/' + side)
    function moved(i) {
      const sample = fit(samples[i])
      if (!start && !end) return sample
      const t = i / (samples.length - 1)
      if (start) sample.position.addScaledVector(start, 1 - t)
      if (end) sample.position.addScaledVector(end, t)
      return fit(attach(tree.closestPointToPoint(sample.position)))
    }
    const path = []
    function add(a, b, depth) {
      if (depth < 5 && a.position.distanceToSquared(b.position) > 36) {
        const hit = tree.closestPointToPoint(a.position.clone().lerp(b.position, 0.5))
        const mid = fit(attach(hit))
        if (
          Math.max(mid.position.distanceToSquared(a.position), mid.position.distanceToSquared(b.position)) <
          a.position.distanceToSquared(b.position) * 0.9
        ) {
          add(a, mid, depth + 1)
          add(mid, b, depth + 1)
          return
        }
      }
      path.push(b)
    }
    let last = moved(0)
    path.push(last)
    for (let i = 1; i < samples.length; i++) {
      const next = moved(i)
      add(last, next, 0)
      last = next
    }
    return path.map(({ position, normal }) => position.addScaledVector(normal, 1.25))
  }
  const fitted = (line) => ({ ...line, path: route(line) })
  return {
    tree,
    skin,
    pins,
    references,
    lines: registration.lines.map(fitted),
    branches: registration.branches.map(fitted),
  }
}

const ray = new T.Ray()
export function exposed(tree, pin, dir) {
  if (pin.normal.dot(dir) < 0.025) return false
  ray.origin.copy(pin.position).addScaledVector(pin.normal, 0.5)
  ray.direction.copy(dir)
  return !tree.raycastFirst(ray, T.DoubleSide, 0, 2300)
}

// A wrist, the opposite leg or the ear may conceal a point even when its
// normal faces the camera. Choose a clear viewing direction before zooming.
export function pointView(tree, pin, other) {
  const { normal } = pin
  const best = normal.clone()
  let score = -Infinity
  function consider(v) {
    const s =
      (other && exposed(tree, other, v) ? 2 : 0) + normal.dot(v) + 0.18 * Math.abs(v.z) - 0.1 * Math.abs(v.y)
    if (s > score && exposed(tree, pin, v)) {
      best.copy(v)
      score = s
    }
  }
  consider(normal)
  for (let i = 0; i < 320; i++) {
    const y = (i + 0.5) / 160 - 1,
      r = Math.sqrt(1 - y * y)
    consider(vec(r * Math.cos(i * 2.4), y, r * Math.sin(i * 2.4)))
  }
  return best
}

// The anatomy camera looks down -Z. Rotate the selected surface direction
// to +Z using Body's YXZ order and take the shorter turn from the current yaw.
export function pointRotation(tree, pin, currentYaw, other) {
  return viewRotation(pointView(tree, pin, other), currentYaw)
}

export function viewRotation({ x, y, z }, currentYaw) {
  const back = z < 0 ? -1 : 1
  const delta = Math.atan2(-x, back * Math.hypot(y, z)) - currentYaw
  return new T.Vector2(
    currentYaw + Math.atan2(Math.sin(delta), Math.cos(delta)),
    Math.atan2(y * back, Math.abs(z)),
  )
}
