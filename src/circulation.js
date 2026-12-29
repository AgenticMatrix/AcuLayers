import { MathUtils, Vector3 } from 'three'
import { placePoint } from './registration.js'
import { alignBranches } from './branch-fit.js'
// Atlas mm, +X is the subject's left, +Z anterior. Every path runs from its
// central attachment to the periphery. Venous flow follows it in reverse.
// A / V: systemic, P / R: pulmonary artery / vein, H: hepatic portal inflow.
export const heartOrigin = [19, 1325, 22]
export const heartScale = 1.11

// Recess only the top of the arch in the assembled chest. Use the same
// smooth falloff as the heart shader to keep every outlet seated in its rim.
export const archFit = { start: 37, end: 50, depth: 13.5 }
function archZ(y, z) {
  const { start, end, depth } = archFit
  const t = Math.min(1, Math.max(0, ((y - heartOrigin[1]) / heartScale - start) / (end - start)))
  return z - depth * t * t * (3 - 2 * t)
}
const archStart = [15, 1374, archZ(1374, 18)]
const cavalBend = [-26.8, 1386, 20]

// Measured openings on the textured specimen, in heart-local coordinates.
// Start inside each lumen. The continuation overlaps its rim during systole.
const sockets = {
  brachiocephalic: [[-28.23, 50.11, 11.42], [-0.52, 0.77, 0.37], 3.95],
  carotid: [[-14.4, 57.8, 11.05], [-0.19, 0.91, 0.38], 3.35],
  subclavian: [[-2.94, 59.67, 4.12], [0.06, 0.94, 0.35], 3.1],
  superior: [[-42.04, 37.95, 0.97], [-0.41, 0.83, 0.38], 6.6],
  leftPulmonary: [[22.94, 35.29, 16.01], [0.88, 0.2, 0.44], 5.1],
  leftUpper: [[33.15, 24.22, -0.78], [0.88, 0.26, 0.4], 4.2],
  leftLower: [[36.8, 12.7, -6.4], [0.84, 0.026, 0.54], 4.8],
  inferior: [[-13, -59, -4], [0.25, -0.96, 0.11], 6.95],
  rightUpper: [[-47.51, 7.28, -14.77], [-0.87, -0.5, -0.01], 4.45],
}
function socket(name) {
  const [center, normal, radius] = sockets[name]
  const wide = name === 'inferior' || name === 'superior'
  return [wide ? -10 : -4, 0, 3].map((d) => {
    const [x, y, z] = center.map((v, i) => heartOrigin[i] + heartScale * v + normal[i] * d)
    return [x, y, archZ(y, z), radius * (d < 0 ? 0.84 : 1)]
  })
}

// Move only the distal supply. Keep shared trunks, forks and labelled knots
// coincident. Pulmonary, hepatic and gastric meshes follow assembly.fit.
const terminals = new Set([
  'kidney',
  'adrenal',
  'eyes',
  'pituitary',
  'thyroid',
  'thymus',
  'food',
  'spleen',
  'gall',
  'pancreas',
  'bowel',
  'colon',
  'bladder',
  'prostate',
  'ovary',
  'uterus',
  'ureter',
])
let registeredPins
function placeTerminals(paths) {
  const p = new Vector3()
  registeredPins = new Map()
  for (const { region, points, from } of paths) {
    if (!from) continue
    points[0].splice(0, 3, ...from.slice(0, 3))
    if (!terminals.has(region)) continue
    for (let i = 1; i < points.length; i++) {
      const knot = points[i]
      p.fromArray(knot)
      let follow = from.path.region === region ? 1 : MathUtils.smoothstep(i / (points.length - 1), 0.2, 1)
      if (region === 'kidney') follow = MathUtils.smoothstep(Math.abs(p.x), 24, 52)
      if (region === 'ovary') follow *= 1 - MathUtils.smoothstep(p.y, 913, 968)
      const key = region === 'eyes' ? (p.x < 0 ? 'eyeR' : 'eyeL') : region
      placePoint(key, p, follow)
      registeredPins.set(knot.slice(0, 3).join(), p.toArray())
      p.toArray(knot)
    }
  }
}

export function vascularTree() {
  const paths = []
  // A fork references an actual control point of the parent. Both use
  // that exact vertex and its accumulated length, including at bifurcations.
  function draw(region, base, ...points) {
    const root = typeof base === 'string'
    const from = root ? null : base[0]
    if (!root) points.unshift([...from.slice(0, 3), base[1]])
    const type = root ? base : from.path.type
    // Intrahepatic portal branches diverge again after entering the liver.
    const outward = type === 'A' || type === 'P' || (type === 'H' && region === 'liver')
    const path = { region, type, from, points, outward }
    points.forEach((p) => {
      p.path = path
    })
    paths.push(path)
    return points
  }
  // Follow the anterior surface of the packed vertebral bodies through
  // the lumbar curve. The caval confluence is below the aortic fork.
  const a = draw(
    'aorta',
    'A',
    [...archStart, 8.3],
    [17, 1369, 10, 9.8],
    [27.4, 1350, -2.15, 11.15],
    [35, 1331, -22, 11.85],
    [34, 1283, -30, 11.35],
    [20, 1222, -14, 9.58],
    [10.5, 1176, 6.15, 9.38],
    [12, 1150, 13, 9.32],
    [16, 1131, 12, 9.26],
    [17, 1120, 13, 9.22],
    [16, 1111, 14, 9.12],
    [10, 1083, 24, 8.62],
    [7, 1054, 24, 8.42],
    [5, 1025, 23, 8.12],
  )
  const v = draw(
    'cava',
    'V',
    ...socket('inferior'),
    [4, 1246, 16, 8.4],
    [-7, 1227, 10, 9.8],
    [-13, 1204, 5, 10.7],
    [-16, 1178, 12, 10.4],
    [-16, 1144, 14, 10],
    [-13, 1112, 13, 9.7],
    [-14, 1101, 14, 9.4],
    [-13, 1084, 17, 9],
    [-15, 1043, 20, 8.5],
    [-14, 1027, 14, 8.35],
    [-9, 1002, 6, 8.1],
  )
  const svc = draw('cava', 'V', ...socket('superior'), [...cavalBend, 7.5], [-28, 1401, 17, 7.4])
  const inn = draw('aorta', 'A', ...socket('brachiocephalic'), [-13.5, 1397, 7, 4.8], [-23, 1417, 2, 4.96])
  pulmonary(draw)
  // The pulmonary segments turn around the cardiac notch and the domes
  // of the diaphragm. Keep their side twigs local to the parent segment.
  const lobar = paths.filter((p) => p.region === 'lung')
  for (const [i, path] of lobar.entries()) {
    const [b, c, d] = path.points.slice(-3)
    const side = Math.sign(d[0])
    const branch = (p, next, sign, r) => {
      const x = Math.abs(p[0])
      const offset = [
        side * (sign * 6 + (x > 96 ? -2 : 0)),
        p[1] > 1360 ? -5 : p[1] < 1250 ? 5 : sign * ((i % 3) - 1) * 6,
        p[2] > 31 ? -4 : p[2] < -30 ? 4 : sign * 6,
      ]
      const end = offset.map((v, j) => p[j] + (next[j] - p[j]) * 0.7 + v)
      const mid = end.map((v, j) => 0.5 * (p[j] + v) + 0.12 * offset[j])
      draw('lung', [p, r], [...mid, r * 0.68], [...end, Math.min(0.4, r * 0.44)])
    }
    const flip = i % 2 ? 1 : -1
    branch(c, d, flip, Math.min(1.22, c[3] * 0.65))
    if (path.points.length > 3) branch(b, c, -flip, Math.min(1.64, b[3] * 0.54))
  }
  for (const p of paths.filter((p) => p.region === 'lung')) {
    for (const knot of p.from ? p.points : p.points.slice(3))
      knot[3] *= p.from ? 0.84 : p.type === 'P' ? 0.99 : 0.87
  }
  const renal = renalBed(draw, a, v)
  abdomen(draw, a, v)
  const vertebral = []
  for (const s of [-1, 1]) {
    // The left brachiocephalic vein crosses in front of the arch branches.
    const bv =
      s > 0
        ? draw(
            'cava',
            [svc.at(-1), 6.8],
            [-16, 1408, 17, 6.1],
            [-4, 1413, 24.5, 5.9],
            [10, 1417, 24.5, 5.85],
            [24, 1415.5, 18, 5.95],
            [35, 1417.5, 15, 6.3],
          )
        : draw('cava', [svc.at(-1), 6.7], [-35, 1411, 17, 6.6], [-37, 1417.5, 15, 6.3])
    const sc =
      s > 0
        ? draw('aorta', 'A', ...socket('subclavian'), [27, 1409, 3, 4.2], [39, 1428, 0, 4.1])
        : draw('aorta', [inn.at(-1), 4.2], [-40, 1428, 0, 4])
    const ca =
      s > 0
        ? draw('aorta', 'A', ...socket('carotid'), [17, 1405, 12.5, 3.6], [21, 1429, 3, 3.6])
        : draw('aorta', [inn.at(-1), 3.7], [-21, 1432, 5, 3.6])
    vertebral.push(head(draw, s, ca.at(-1), bv.at(-1), sc.at(-1)))
    arms(draw, s, sc.at(-1), bv.at(-1))
    pelvis(draw, s, a, v, renal.left)
    // Posterior intercostal branches wind around the vertebral bodies
    // before turning laterally between the ribs and parietal pleura.
    const intercostal = (origin, ...points) =>
      draw('thorax', [origin, 1.45], ...points.map(([x, y, z, r]) => [s * x, y, z, r]))
    const right = s < 0
    intercostal(
      a[3],
      ...(right ? [[0, 1329, -32, 1.38]] : []),
      [19, 1325, -40, 1.3],
      [21, 1324, -60, 1.21],
      [31, 1323, -73, 1.16],
      [57, 1320, -79, 1.05],
      [83, 1313, -69, 0.93],
      [106, 1308, -47, 0.77],
      [120, 1300, -28, 0.59],
      [128, 1299, -13, 0.38],
    )
    intercostal(
      a[4],
      ...(right ? [[0, 1284, -25, 1.38]] : []),
      [17.5, 1285, -42, 1.3],
      [18.5, 1291, -60, 1.21],
      [18, 1290, -69, 1.17],
      [24, 1282, -78, 1.16],
      [46, 1278, -84, 1.06],
      [75, 1269, -77, 0.91],
      [101, 1264, -55, 0.77],
      [120, 1260, -30, 0.61],
      [132, 1253, -10, 0.38],
    )
    intercostal(
      a[5],
      ...(right
        ? [
            [0, 1233, -14, 1.36],
            [22, 1232, -28, 1.3],
            [32, 1219, -48, 1.21],
            [39, 1214, -60, 1.18],
          ]
        : [
            [25, 1233, -32, 1.3],
            [26, 1236, -54, 1.2],
            [23, 1235, -65, 1.18],
            [24, 1228, -73, 1.16],
          ]),
      [48, 1226, -75, 1.09],
      [71, 1224, right ? -66 : -70, 0.94],
      [96, 1223, -55, 0.79],
      [115, 1220, -36, 0.66],
      [132, 1207, -10, 0.38],
    )
    intercostal(
      a[6],
      ...(right ? [[10, 1183, -4, 1.35]] : []),
      [21, 1198, -27, 1.3],
      [29, 1196, -53, 1.2],
      [58, 1182, -65, 1.05],
      [88, 1172, -60, 0.86],
      [110, 1166, -47, 0.7],
      [114, 1163, -34, 0.38],
    )
  }
  draw('food', [a[4], 1.4], [16, 1289, -32, 1], [7, 1318, -21.8, 0.36])
  draw(
    'thymus',
    [vertebral[0].sc, 1.23],
    [-29, 1411, 4, 1.18],
    [-16, 1399, 9, 1.05],
    [-11, 1386, 22, 0.93],
    [-6, 1359, 41, 0.48],
  )
  draw('thymus', [vertebral[1].bv, 1.45], [21, 1400, 18, 1.27], [5, 1380, 25, 1.1], [-9, 1357, 41, 0.52])
  draw('trachea', [a[3], 1.65], [15, 1344, -21, 1.3], [6, 1362, -14, 0.58])
  // Segmental branch around the vertebral body, through the foramen
  // to the cord. Keep the turn clear of both registered skeletons.
  draw(
    'spinal',
    [a[4], 1.6],
    [24, 1282, -53, 1.1],
    [20, 1281, -59, 0.4],
    [22, 1277, -60, 0.39],
    [22, 1268, -67, 0.37],
    [22, 1262, -68, 0.36],
    [18, 1262, -68, 0.34],
    [9, 1262, -68, 0.31],
    [3, 1262, -68, 0.28],
  )
  // The two vertebral arteries converge. Only one basilar trunk ascends
  // before it divides into the posterior cerebral arteries. The two small
  // spinal branches similarly join on the ventral surface of the cord.
  const basilar = draw('hindbrain', [vertebral[0].artery, 1.96], [0, 1585, -24, 1.9], [0, 1594, -20, 1.84])
  basilar[0].path.confluence = vertebral[1].artery
  const anteriorSpinal = draw(
    'spinal',
    [vertebral[0].spinal, 0.72],
    [0, 1533, -33, 0.68],
    [0, 1510, -32, 0.6],
    [0, 1485, -33, 0.52],
    [0, 1468, -37, 0.36],
  )
  anteriorSpinal[0].path.confluence = vertebral[1].spinal
  for (const s of [-1, 1])
    draw(
      'brain',
      [basilar.at(-1), 1.34],
      [s * 16, 1599, -26, 1.22],
      [s * 25, 1606, -54, 0.99],
      [s * 21, 1619, -78, 0.5],
    )
  // Representative drainage territories. Keep the tributaries on the same
  // centreline knots as their receiving veins, including the azygos arch.
  const azygos = draw(
    'azygos',
    [svc[2], 3.2],
    [-24, 1377, 8, 3],
    [-18.05, 1378, -8, 2.65],
    [-14.5, 1376.05, -20.01, 2.37],
    [-13.57, 1367, -28, 2.25],
    [-14.73, 1347, -30, 2.18],
    [-16, 1321, -30, 2.12],
  )
  draw('food', [azygos.at(-1), 1.02], [-12, 1319, -24, 0.78], [-8.3, 1313, -20, 0.39])
  for (const s of [-1, 1]) {
    const { thyroid } = vertebral[s > 0 ? 1 : 0]
    draw(
      'trachea',
      [thyroid[1], 1.04],
      [s * 13, 1428, 14, 0.85],
      [s * 5, 1428, 11, 0.69],
      [s * 2, 1434, 1, 0.38],
    )
    draw(
      'diaphragm',
      [v[3], 1.68],
      [s * 14, s < 0 ? 1245 : 1238, s < 0 ? 10 : 29, 1.24],
      [s * 24, s < 0 ? 1245 : 1236, s < 0 ? 7 : 30, 0.91],
      [s * 34, s < 0 ? 1250 : 1237, s < 0 ? 10 : 28, 0.43],
    )
  }
  // A radicular vein through a lower cervical intervertebral foramen,
  // into the vertebral vein and then the brachiocephalic vein.
  draw(
    'spinal',
    [vertebral[1].bv, 1.8],
    [31.57, 1431.23, 0.46, 1.4],
    [24.45, 1439.04, -16.2, 1.28],
    [22.08, 1447.75, -24.52, 1.11],
    [15, 1450, -31, 1],
    [8, 1450, -33, 0.78],
    [4, 1450, -36, 0.54],
    [3, 1450, -38, 0.37],
  )
  // Upper ureteric tributaries accompany branches from the renal pedicle.
  draw('ureter', [renal.right, 1.08], [-26, 1081, 4, 0.82], [-29, 1063, -2, 0.46])
  draw('ureter', [renal.left, 1.1], [35, 1092, 9, 0.89], [32, 1078, -5, 0.48])
  draw('trachea', [azygos[4], 0.94], [-9, 1373, -24, 0.7], [-6, 1375, -19, 0.38])
  for (const { thyroidArtery } of vertebral) {
    const s = Math.sign(thyroidArtery[2][0])
    draw(
      'trachea',
      [thyroidArtery[1], 0.84],
      [s * 21, 1438, -8, 0.71],
      [s * 13, 1435, -6, 0.57],
      [s < 0 ? -9 : 3, 1434, -4, 0.33],
    )
  }
  alignBranches(paths)
  placeTerminals(paths)
  return paths
}

function renalBed(draw, a, v) {
  // Right renal artery passes behind the cava. The left renal vein lies
  // in front of the aorta, behind the superior mesenteric artery.
  const ra = draw(
    'kidney',
    [a[10], 3.75],
    [-11, 1110, -1, 3.4],
    [-24, 1105, -4, 3.2],
    [-39, 1103, -8, 3],
    [-55, 1105, -14, 2.2],
    [-69, 1110, -10, 0.8],
  )
  const la = draw(
    'kidney',
    [a[9], 3.65],
    [27, 1121, 6, 3.3],
    [36, 1119, -6, 3.1],
    [48, 1118, -16, 2.7],
    [64, 1126, -19, 1.4],
    [72, 1139, -19, 0.52],
  )
  const rv = draw(
    'kidney',
    [v[9], 5.7],
    [-30, 1099, 9, 5.1],
    [-41, 1097, 3, 4.5],
    [-55, 1098, -4, 3.5],
    [-69, 1096, -12, 1],
  )
  const lv = draw(
    'kidney',
    [v[8], 5.9],
    [-2, 1105, 32, 5.7],
    [13, 1104, 34, 5.5],
    [29, 1110, 26, 5.1],
    [46, 1112, 3, 4.3],
    [61, 1113, -8, 3.5],
    [76, 1112, -16, 0.9],
  )
  for (const s of [-1, 1]) {
    const left = s > 0,
      y = left ? 1114 : 1097
    const art = left ? la : ra,
      vein = left ? lv : rv
    for (const k of [-1, 1]) {
      // The right lower pole curves anteriorly. On the left the upper
      // pole is deeper. Veins fan out anterior to the segmental arteries.
      const lowerRight = k < 0 && !left
      const upperLeft = k > 0 && left
      const segment = draw(
        'kidney',
        [art[3], 2],
        [s * 52, y + 6 + k * 8, lowerRight ? -21 : -23, 1.7],
        [s * 58, y + 4 + k * 19, lowerRight ? -23 : -26, 1.2],
        [s * 65, y + k * 32, lowerRight ? -19 : -25, 0.5],
      )
      const tributary = draw(
        'kidney',
        [vein[left ? 4 : 2], 2.8],
        [s * 57, y + k * 9, upperLeft ? -9 : -5, 2.45],
        [s * 62, y + k * 18, upperLeft ? -11 : -8, 1.6],
        [s * 69, y + k * 26, upperLeft ? -14 : -11, 0.6],
      )
      for (const [parent, d] of [
        [segment, 0],
        [tributary, 4],
      ]) {
        const z = d ? (k > 0 ? -14 : -10) : lowerRight ? -20 : -23
        const lateral = d ? 76 : 78
        const cortical = draw(
          'kidney',
          [parent[2], 1.16 + d * 0.07],
          [s * (66 + d), y + k * 17, z - (d ? 1 : 5), 1.02],
          [s * (d ? 73 : 74), y + k * 18, z - 0.4, 0.84],
          [s * lateral, y + k * 20, z, 0.25],
        )
        draw(
          'kidney',
          [cortical[1], 0.77],
          [s * (72 + d), y + k * 11, z - 4, 0.56],
          [s * lateral, y + k * 9, z - 1, 0.19],
        )
        draw(
          'kidney',
          [parent[2], 1.01 + d * 0.08],
          [s * (56 + d), y + k * 28, z + 1, 0.98],
          [s * (55 + d), y + k * 33, lowerRight ? z + 3 : z, 0.66],
          [s * (57 + d), y + k * 38, lowerRight ? z + 3 : z, 0.24],
        )
        draw(
          'kidney',
          [parent[1], 1.03 + d * 0.06],
          [s * (56 + d), y + k * 13, z + 3, 0.86],
          [s * (61 + d), y + k * 17, z + 4, 0.5],
          [s * (67 + d), y + k * 18, z + 4, 0.21],
        )
      }
    }
    draw('adrenal', [art[2], 1.45], [s * 34, y + 27, -24, 1.2], [s * 42, y + 45, left ? -27 : -13, 0.67])
    draw(
      'ureter',
      [art[3], 0.96],
      [left ? 36 : -29, y - 14, left ? -14 : -8, 0.82],
      [s * (left ? 32 : 28), y - 30, left ? -11 : -5, 0.44],
    )
    draw(
      'adrenal',
      left ? [lv[3], 2.1] : [v[7], 2.2],
      [s * 31, y + 35, left ? 6 : 5, 1.8],
      [s * 39, y + 48, left ? -22 : -14, 1.2],
    )
    draw(
      'diaphragm',
      [a[6], 1.7],
      [s * 27, 1196, -12, 1.46],
      [s * 60, 1223, -12, 0.98],
      [s * 83, 1220, 5, 0.41],
    )
  }
  return { left: lv[3], right: rv[1] }
}

function abdomen(draw, a, v) {
  const c = draw('liver stomach pancreas spleen gall', [a[7], 4.45], [10, 1151, 26, 4.2], [5, 1154, 40, 3.9])
  const ha = draw(
    'liver gall',
    [c[2], 3.1],
    [-9, 1159, 52, 2.9],
    [-21, 1167, 46, 2.7],
    [-24, 1181, 41, 2.65],
    [-42, 1192, 30, 2.3],
    [-61, 1198, 24, 1.6],
    [-89, 1203, 12, 0.48],
  )
  draw('liver', [ha[3], 1.88], [-5, 1195, 45, 1.6], [17, 1198, 50, 1.2], [47, 1206, 40, 0.32])
  draw('liver', [ha[4], 1.75], [-54, 1186, 42, 1.25], [-70, 1164, 49, 0.4])
  draw('gall', [ha[2], 1.25], [-29, 1160, 46, 1], [-38, 1153, 52, 0.48])
  const ga = draw(
    'stomach',
    [c[2], 2.2],
    [13, 1171, 29, 1.9],
    [20, 1197, 20, 1.7],
    [30, 1205, 24, 1.6],
    [36, 1190, 42, 1.5],
    [32, 1167, 45, 1.25],
    [17, 1149, 54, 0.52],
  )
  draw('stomach', [ga[4], 1.15], [49, 1186, 49, 0.85], [63, 1173, 52, 0.34])
  const sa = draw(
    'spleen pancreas',
    [c[2], 3.2],
    [16, 1158, 34, 2.95],
    [26, 1156, 28, 2.85],
    [38, 1163, 16, 2.62],
    [47, 1160, 6, 2.55],
    [59, 1168, -1, 2.48],
    [71, 1167, 2, 2.2],
    [91, 1174, 0, 0.76],
  )
  draw('spleen', [sa[5], 1.7], [77, 1153, -1, 1.52], [88, 1146, 13, 0.63])
  draw('spleen', [sa[6], 1.75], [80, 1181, -7, 1.2], [93, 1186, -15, 0.58])
  draw('pancreas', [sa[4], 1.3], [48, 1152, 20, 1], [44, 1140, 31, 0.42])
  draw('pancreas', [ha[1], 1.7], [-32, 1140, 55, 1.4], [-33, 1121, 33, 1.15], [-36, 1102, 35, 0.46])
  // Portal venous tree is a separate bed. Blood goes from gut/spleen
  // through the portal confluence into the liver, then via hepatic veins.
  const pv = draw(
    'liver spleen pancreas stomach bowel colon gall',
    'H',
    [-77, 1196, 19, 1.1],
    [-54, 1191, 17, 3.2],
    [-36, 1189, 23, 4.3],
    [-22, 1180, 30, 5.6],
    [-21, 1162, 35, 5.95],
    [-12, 1145, 43, 5.85],
    [-3, 1135, 40, 5.55],
  )
  const portalLeft = draw('liver', [pv[3], 4], [-1, 1193, 23, 3.8], [21, 1208, 28, 2.9], [51, 1218, 31, 1])
  const portalRight = draw('liver', [pv[2], 3.5], [-52, 1177, 26, 3], [-76, 1164, 35, 1.93])
  draw('liver', [portalLeft[2], 2.22], [27, 1210, 40, 1.76], [38, 1207, 48, 1.21], [51, 1210, 50, 0.4])
  draw('liver', [portalRight[1], 2.33], [-73, 1181, 32, 2], [-89, 1174, 26, 1.26], [-100, 1159, 27, 0.41])
  draw('liver', [portalRight[2], 1.78], [-79, 1150, 31, 1.27], [-93, 1136, 35, 0.48])
  draw('liver', [pv[1], 2.45], [-52, 1204, 5, 1.94], [-74, 1214, 5, 1.35], [-92, 1217, 16, 0.57])
  draw('gall', [pv[3], 1.45], [-35, 1171, 28, 1.1], [-43, 1152, 56, 0.57])
  const sv = draw(
    'spleen pancreas colon',
    [pv[6], 4.65],
    [18, 1137, 35, 4.45],
    [38, 1141, 24, 4.1],
    [56, 1147, 14, 3.85],
    [72, 1158, 11, 3.65],
    [92, 1161, 0, 1.6],
  )
  draw('spleen', [sv[4], 2.15], [90, 1173, 10, 1.97], [94, 1180, -9, 0.74])
  draw('pancreas', [sv[2], 1.8], [36, 1132, 27, 1.5], [26, 1129, 42, 0.6])
  draw(
    'stomach',
    [pv[4], 2.3],
    [2, 1173, 27, 2.15],
    [18, 1191, 31, 1.9],
    [37, 1183, 38, 1.56],
    [42, 1154, 56, 0.54],
  )
  for (const [x, y, z] of [
    [-92, 1190, 15],
    [-44, 1191, 58],
    [38, 1219, 45],
  ]) {
    const drainage = draw(
      'liver',
      [v[4], 5.3],
      [(x - 30) * 0.31, 1220, z * 0.42, 4.55],
      [x * 0.71, (y + 1220) / 2, z * 0.72, 3.8],
      [x, y, z, 1.4],
    )
    draw(
      'liver',
      [drainage[2], 2.78],
      [x * 0.78, 1215, z * 0.92, 2.42],
      [x * 0.98, 1220, z * 1.17, 1.58],
      [x * 1.03, 1215, z * 1.39, 0.57],
    )
    draw('liver', [drainage[2], 2.36], [x * 0.9, y + 10, z * 0.18, 1.81], [x, y - 3, z * 0.11, 0.56])
  }
  const ma = draw(
    'bowel colon',
    [a[8], 4],
    [11, 1124, 34, 3.73],
    [11, 1110, 51, 3.55],
    [6, 1087, 48, 3.28],
    [1, 1058, 43, 3],
    [-10, 1030, 36, 2.65],
    [-18, 998, 29, 2.16],
    [-32, 969, 33, 1.58],
    [-52, 947, 49, 0.52],
  )
  const mv = draw(
    'bowel colon',
    [pv[6], 4.7],
    [-4, 1111, 51, 4.32],
    [-4, 1083, 47, 4.05],
    [-10, 1056, 43, 3.68],
    [-21, 1028, 35, 3.32],
    [-31, 997, 39, 2.95],
    [-45, 974, 37, 2.27],
    [-66, 949, 43, 0.8],
  )
  const ia = draw(
    'colon',
    [a[12], 2.7],
    [18, 1041, 27, 2.38],
    [40, 1025, 18, 2.1],
    [50, 992, 11, 1.94],
    [32, 957, -5, 1.74],
    [16, 918, -34, 1.44],
    [6, 898, -46, 0.63],
  )
  const iv = draw(
    'colon',
    [sv[1], 3.3],
    [30, 1115, 42, 3.2],
    [42, 1061, 30, 2.94],
    [52, 1029, 17, 2.7],
    [59, 991, 9, 2.55],
    [67, 953, -7, 2.26],
    [37, 918, -35, 1.7],
    [7, 886, -51, 0.74],
  )
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const y = 1084 - 37 * i + (s > 0 ? 6 : -6)
      for (const vein of [false, true]) {
        const parent = vein ? mv[i + 2] : ma[i + 3],
          dy = vein ? -8 : 3
        // Fan out anterior to the neighbouring return branch at the root.
        const venousDepth = s < 0 ? [53, 37, 37, 37] : [33, 57, 57, 57]
        const b = draw(
          'bowel',
          [parent, vein ? 2.45 : 1.78],
          ...(!vein && s < 0 && i > 0
            ? [[parent[0] - 5, parent[1] - 4, parent[2] + (i === 3 ? 21 : 14), 1.71]]
            : []),
          [parent[0] + s * 20, y + dy - 2, vein ? venousDepth[i] : 61, 1.52],
          [s * (28 + i * 4), y + dy, vein ? (i === 0 ? 37 : 34) : 51, 1.2],
          [s * 59, y + dy + 9, vein ? (i === 0 ? 39 : 33) : 54, 0.77],
          [s * 63, y + dy + 12, vein ? 40 : 53, 0.39],
        )
        draw(
          'bowel',
          [b.at(-3), 0.99],
          [s * 49, y + dy - 11, vein ? 38 : 53, 0.81],
          [s * 54, y + dy - 20, vein ? 43 : 49, 0.28],
        )
      }
    }
    for (const [trunk, idx, offset] of [
      [s > 0 ? ia : ma, s > 0 ? 2 : 4, 0],
      [s > 0 ? iv : mv, 3, 9],
    ]) {
      const col = draw(
        'colon',
        [trunk[idx], offset ? 2.15 : 2],
        ...(s < 0 && !offset ? [[-13, 1064, 56, 2]] : []),
        ...(s < 0 && offset ? [[-34, 1058, 38, 2.04]] : []),
        [s * 66, 1055 + offset, offset ? 12 : 41, 1.88],
        [s * 89, 1065 + offset, offset ? 15 : 26, 1.62],
        [s * 98, 1087 + offset, 43, 1.32],
        [s * 76, 1098 + offset, 62, 0.61],
      )
      draw(
        'colon',
        [col.at(-3), 1.53],
        [s * 98, 1037 + offset, offset ? 16 : 27, 1.35],
        [s * 100, 999 + offset, offset ? 12 : 25, 1.04],
        [s * 90, 965 + offset, offset ? 12 : 19, 0.37],
      )
    }
  }
}

function pulmonary(draw) {
  // Pulmonary roots share the fitted heart. The opposite PA and inferior
  // right PV are recessed on its posterior side, without cut rims.
  for (const s of [-1, 1]) {
    const left = s > 0
    const pa = draw(
      'lung',
      'P',
      ...(left
        ? [...socket('leftPulmonary'), [52, 1365, 35, 5.55], [56, 1368, 22, 5.85], [60, 1360, 5, 5.75]]
        : [
            [18, 1358, 24, 4.2],
            [11, 1354, 25, 5.12],
            [4, 1350, 30, 5.55],
            [-10, 1344, 19, 6.5],
            [-31, 1341, 2, 6.85],
            [-50, 1345, -9, 6.45],
          ]),
      [s * 66, 1339, -8, 5.9],
      [s * (left ? 76 : 68), 1319, -12, 5.14],
      [s * (left ? 83 : 74), 1296, -24, 4.45],
      [s * 86, 1271, -34, 3.68],
      [s * 82, 1248, -43, 2.6],
      [s * 75, 1224, -49, 0.83],
    )
    const upper = draw(
      'lung',
      'R',
      ...socket(left ? 'leftUpper' : 'rightUpper'),
      ...(left
        ? [
            [67, 1355, 27, 4.6],
            [75, 1343, 23, 4.8],
          ]
        : [
            [-47, 1330, 8, 4.9],
            [-63, 1334, 12, 5.3],
          ]),
      [s * (left ? 78 : 73), 1352, 17, 3.68],
      [s * (left ? 73 : 69), 1369, 8, 2.5],
      [s * (left ? 61 : 54), 1386, 4, 0.82],
    )
    // Continue from the left atrial rim into the hilum, then turn
    // inferiorly. Both basal fans branch at the same level below it.
    const lower = draw(
      'lung',
      'R',
      ...(left
        ? [...socket('leftLower').slice(0, 2), [72, 1332, 19, 5.15]]
        : [
            [1, 1321, -1, 3.8],
            [-20, 1316, 1, 4.73],
            [-39, 1316, -7, 5.6],
            [-53, 1312, -5, 5.33],
          ]),
      [s * (left ? 80 : 69), 1303, 12, 5],
      [s * 89, 1285, 7, 4.5],
      [s * 99, 1264, 2, 3.58],
      [s * 106, 1241, -3, 2.27],
      [s * 108, 1218, -6, 0.85],
    )
    const apex = draw(
      'lung',
      [pa[6], 3.97],
      [s * 58, 1354, -8, 3.5],
      [s * 56, 1371, -17, 2.59],
      [s * 49, 1388, -13, 1.82],
      [s * 47, 1403, -7, 0.57],
    )
    draw('lung', [apex[1], 2.48], [s * 57, 1368, 12, 2.1], [s * 49, 1384, 13, 1.35], [s * 46, 1392, 7, 0.51])
    draw('lung', [apex[2], 2], [s * 67, 1370, -21, 1.52], [s * 71, 1363, -28, 0.51])
    draw('lung', [upper[6], 2.14], [s * 63, 1376, 19, 1.7], [s * 52, 1391, 11, 0.56])
    draw(
      'lung',
      [upper[5], 2.76],
      [s * 83, 1344, -4, 2.13],
      [s * 88, 1337, -20, 1.48],
      [s * 85, 1332, -31, 0.54],
    )
    const anterior = draw(
      'lung',
      [upper[4], 3.62],
      [s * 84, 1321, 33, 3],
      [s * (left ? 92 : 89), 1305, 33, 2.45],
      [s * 89, 1285, 38, 1.9],
      [s * 80, 1260, 46, 0.62],
    )
    draw('lung', [anterior[1], 2.1], [s * 76, 1304, 43, 1.6], [s * 72, 1287, 50, 0.66])
    draw('lung', [anterior[2], 1.8], [s * 99, 1301, 25, 1.42], [s * 102, 1283, 17, 0.63])
    const lateral = draw(
      'lung',
      [pa[7], 3.43],
      [s * 90, 1315, 3, 3.1],
      [s * 98, 1305, 9, 2.35],
      [s * 106, 1283, 8, 1.6],
      [s * 110, 1256, 0, 0.5],
    )
    draw(
      'lung',
      [lateral[1], 2.24],
      left ? [86.5, 1311, 21, 1.81] : [-84, 1315, 20, 1.81],
      [s * 76, 1293, 39, 1.4],
      [s * 72, 1276, 48, 0.47],
    )
    draw('lung', [lateral[2], 1.9], [s * 102, 1313, -7, 1.68], [s * 98, 1326, -22, 0.64])
    // Posterior and anterior basal fans follow opposite faces of the
    // concave base. A straight medial shortcut would leave the lower lobe.
    for (const [trunk, k, vein] of [
      [pa, 8, false],
      [lower, left ? 4 : 5, true],
    ]) {
      const twig = (parent, radius, ...points) =>
        draw('lung', [parent, radius], ...points.map(([x, y, z, r]) => [s * x, y, z, r]))
      const outward = vein
        ? twig(
            trunk[k],
            3.1,
            [96, 1280, -8, 2.6],
            [104, 1267, -16, 2.04],
            [105, 1247, -19, 1.23],
            [101, 1225, -24, 0.52],
          )
        : twig(
            trunk[k],
            3.1,
            [90, 1292, -22, 2.6],
            [97, 1280, -26, 2.04],
            [97, 1254, -30, 1.23],
            [93, 1231, -37, 0.55],
          )
      if (vein) {
        twig(outward[1], 1.86, [98, 1290, -13, 1.49], [97, 1300, -20, 0.57])
        twig(trunk[k], 2.74, [89, 1277, 21, 2.3], [87, 1272, 32, 1.87], [76, 1265, 50, 0.62])
      } else {
        twig(outward[1], 1.86, [91, 1304, -30, 1.49], [82, 1318, -39, 0.57])
        twig(trunk[k], 2.74, [76, 1287, -37, 2.3], [66, 1280, -52, 1.87], [53, 1263, -64, 0.62])
      }
      if (vein) {
        const basal = twig(
          trunk[k + 1],
          2.6,
          [102, 1251, 13, 2.14],
          [102, 1238, 21, 1.6],
          [90, 1221, 34, 0.6],
        )
        twig(basal[1], 1.65, [109, 1241, 9, 1.41], [112, 1223, 4, 0.53])
        twig(trunk[k + 2], 1.98, [101, 1232, -11, 1.6], [94, 1217, -26, 0.58])
      } else {
        const basal = twig(
          trunk[k + 1],
          2.6,
          [81, 1259, -46, 2.14],
          [71, 1244, -51, 1.6],
          [62, 1226, -57, 0.58],
        )
        twig(basal[1], 1.65, [76, 1263, -50, 1.41], [74, 1273, -56, 0.53])
        twig(trunk[k + 2], 1.98, [88, 1234, -40, 1.6], [87, 1215, -42, 0.58])
      }
    }
  }
}

function head(draw, s, ca, bv, sc) {
  const car = draw(
    'neck',
    [ca, 3.55],
    [s * 24, 1451, -2, 3.42],
    [s * 24, 1484, -11, 3.39],
    [s * 23, 1510, -6, 3.58],
    [s * 24, 1546, 1, 2.89],
    [s * 23, 1567, 2, 2.66],
    [s * 18, 1575, -1, 2.57],
    [s * 15, 1581, -5, 2.51],
    [s * 13, 1591, -5, 2.48],
    [s * 13, 1599, 3, 2.37],
    [s * 15, 1609, -2, 2.16],
  )
  const j = draw(
    'neck',
    [bv, 5.95],
    [s * 35, 1451, 5, 5.77],
    [s * 34, 1486, -6, 5.35],
    [s * 32, 1521, -12, 5.03],
    [s * 30.9, 1556, -12, 4.76],
    [s * 29.3, 1569.3, -19.6, 4],
    [s * 32.6, 1576.1, -34.8, 3.77],
    [s * 43, 1587, -55, 3.74],
    [s * 35, 1590, -77, 3.77],
    [0, 1594, -90, 3.47],
  )
  // Sample the transverse foramina of the registered cervical spine.
  // The V3 segment turns posteriorly over C1 before entering the cranium.
  const vert = draw(
    'hindbrain spinal',
    [sc, 2.25],
    [s * 22, 1450, -20, 2.11],
    [s * 17.6, 1470.3, -19.8, 1.8],
    [s * 15.9, 1480, -20.2, 1.71],
    [s * 16.65, 1493, -21.2, 1.71],
    [s * 16.12, 1505, -22.92, 1.71],
    [s * 18.2, 1517.9, -25.9, 1.7],
    [s * 17.98, 1529.3, -27.58, 1.7],
    [s * 26.14, 1540.2, -28.16, 1.7],
    [s * 28.87, 1552.1, -27.92, 1.69],
    [s * 27.28, 1556.3, -38.73, 1.69],
    [s * 18.36, 1557.1, -42.48, 1.69],
    [s * 10, 1564, -39, 1.69],
    [s * 6, 1568, -34, 1.62],
    [0, 1574, -29, 1.56],
  )
  draw('hindbrain', [vert.at(-2), 1.27], [s * 13, 1567, -51, 1.08], [s * 24, 1580, -62, 0.39])
  const spinal = draw('spinal', [vert.at(-2), 0.75], [s * 3, 1555, -35, 0.68], [0, 1546, -34, 0.54])
  draw('hindbrain', [j[7], 2.2], [s * 38, 1576, -54, 1.7], [s * 29, 1574, -50, 0.62])
  const face = draw(
    'tongue thyroid',
    [car[2], 2.38],
    [s * 24, 1503.3, 0.3, 2.24],
    [s * 38.65, 1516.5, 3.62, 1.97],
    [s * 47.64, 1540.3, 7.25, 1.8],
    [s * 51.2, 1560.15, 3.74, 1.42],
    [s * 55.83, 1589.8, 7.43, 0.56],
  )
  const fv = draw(
    'face',
    [j[2], 3.2],
    [s * 40.17, 1512.41, 8.1, 2.82],
    [s * 48.06, 1535, 26.04, 2.45],
    [s * 45.49, 1562.1, 36.69, 1.6],
    [s * 39.81, 1579.9, 40.92, 0.71],
  )
  // Loop over the greater horn, pass behind the posterior border of
  // hyoglossus, then travel forward between it and genioglossus.
  draw(
    'tongue',
    [face[1], 1.23],
    [s * 20, 1509, -6.5, 1.12],
    [s * 13, 1511, -5.5, 1.05],
    [s * 10, 1515, 9, 0.96],
    [s * 8.9, 1523, 23, 0.86],
    [s * 8, 1533, 38, 0.74],
    [s * 5, 1534, 57, 0.5],
  )
  draw(
    'tongue',
    [fv[1], 1.72],
    [s * 25, 1520, 29, 1.3],
    [s * 14, 1528, 38, 1.09],
    [s * 11.6, 1531.4, 48, 0.76],
    [s * 8.55, 1533.4, 54, 0.56],
  )
  draw('thyroid', [face[1], 1.43], [s * 21, 1495, 6, 1.3], [s * 19, 1485, 8, 1.24], [s * 16, 1471, 11, 0.69])
  draw('thyroid', [j[1], 2], [s * 24, 1453, 10, 1.7], [s * 14, 1458, 12, 1.1])
  const thyroid = draw('thyroid', [bv, 1.85], [s * 22, 1434, 16, 1.65], [s * 12, 1445, 14, 0.72])
  const thyroidArtery = draw(
    'thyroid',
    [sc, 1.32],
    [s * 34, 1441, -6, 1.17],
    [s * 20, 1446, 3, 0.77],
    [s * 14, 1449, 10, 0.36],
  )
  draw(
    'eyes',
    [car.at(-2), 1.27],
    [s * 20, 1596, 14, 1.06],
    [s * 27, 1592, 28, 0.87],
    [s * 31, 1590, 43, 0.38],
  )
  // A shared representative sinus outflow to the jugular bulb. Keep the
  // orbital and hypophyseal branches separate distal to the cavernous region.
  const orbitalReturn = draw(
    'eyes',
    [j[6], 1.65],
    [s * 29, 1579.5, -31.5, 1.45],
    [s * 27, 1583, -29.5, 1.28],
    [s * 26, 1586.5, -28.5, 1.26],
    [s * 26, 1590, -27, 1.25],
    [s * 26, 1593.5, -26, 1.24],
    [s * 25.5, 1596, -22.5, 1.23],
    [s * 25, 1596.5, -19, 1.22],
    [s * 24.5, 1596.5, -15.5, 1.21],
    [s * 23, 1596.5, -12, 1.2],
    [s * 20.5, 1596.5, -8.5, 1.19],
    [s * 17.5, 1596.5, -5, 1.18],
    [s * 20, 1593, -2.5, 1.16],
    [s * 23, 1589.5, 0, 1.14],
    [s * 24, 1586, 0.5, 1.12],
    [s * 25, 1583, 4, 1.1],
    [s * 26, 1582.5, 7.5, 1.08],
    [s * 26, 1585, 11, 1.07],
    [s * 26.5, 1586.5, 14.5, 1.06],
    [s * 27.5, 1587, 18, 1.05],
    [s * 30, 1587, 21.5, 1.04],
    [s * 30.5, 1587, 25, 1.03],
    [s * 31, 1588, 28.5, 1.02],
    [s * 31.5, 1588, 35.5, 0.88],
    [s * 35, 1588, 45, 0.45],
  )
  draw('pituitary', [car.at(-2), 0.87], [s * 7, 1604, 6, 0.71], [s * 2, 1608, 5, 0.34])
  draw(
    'pituitary',
    [orbitalReturn[11], 1.03],
    [s * 14, 1599.5, -1.5, 0.94],
    [s * 10.5, 1601, 0, 0.87],
    [s * 7.5, 1603.5, 2, 0.72],
    [s * 4, 1603.5, 2.5, 0.55],
    [s * 2, 1605, 4, 0.4],
  )
  for (const [root, offset] of [
    [car.at(-1), 0],
    [j[7], -9],
  ]) {
    const mid = draw(
      'brain',
      [root, offset ? 2.4 : 1.86],
      [s * 39, 1610 + offset / 2, -11 + offset * 2, offset ? 2.22 : 1.76],
      [s * (offset ? 55 : 52), 1617 + offset / 2, -5 + offset * 2, offset ? 2.05 : 1.63],
      [s * 59, 1637 + offset, -15 + offset * 2, offset ? 1.91 : 1.54],
      [s * 55, 1653 + offset, -32 + offset, offset ? 1.6 : 1.32],
      [s * 42, 1674 + offset, -39 + offset, 0.8],
    )
    for (let i = 0; i < 3; i++) {
      for (const d of [-1, 1]) {
        const z = mid[i + 1][2]
        const b = draw(
          'brain',
          [mid[i + 1], offset ? 1.48 : 1.28],
          [
            s * (44 + 5 * i + (offset ? (i === 2 ? -2 : 3) : 0)),
            1628 + 13 * i + offset,
            z + d * (offset && i === 2 ? 11 : 17),
            offset ? 1.32 : 1.14,
          ],
          [s * (39 + i * 3 + (offset ? -8 : 0)), 1640 + 12 * i + offset, z + d * 29, 1.02],
          [s * (offset ? 26 : 32), 1653 + 10 * i + offset, z + d * 36, 0.39],
        )
        draw(
          'brain',
          [b[1], 0.77],
          [s * (offset ? 43 : 53), 1634 + 12 * i + offset, z + d * 23, 0.59],
          [s * (offset ? 41 : 51), 1643 + 12 * i + offset, z + d * 30, 0.25],
        )
      }
    }
  }
  const front = draw(
    'brain',
    [car.at(-1), 1.82],
    [s * 5, 1616, 6, 1.64],
    [s * 4, 1625, 28, 1.45],
    [s * 7, 1647, 36, 1.33],
    [s * 6, 1669, 16, 1.08],
    [s * 9, 1680, -22, 0.56],
  )
  draw('brain', [front[2], 1.09], [s * 17, 1631, 46, 0.94], [s * 26, 1645, 48, 0.43])
  if (s > 0)
    draw(
      'brain',
      [j[8], 3.14],
      [0, 1617, -101, 3.4],
      [0, 1656, -94, 3.25],
      [0, 1692, -60, 2.92],
      [0, 1701, -16, 2.67],
      [0, 1681, 26, 1.85],
      [0, 1641, 53, 0.77],
    )
  return { artery: vert.at(-1), spinal: spinal.at(-1), bv, sc, thyroid, thyroidArtery }
}

function arms(draw, s, sc, bv) {
  const lateral = (name, [base, r], ...knots) =>
    draw(name, [base, r], ...knots.map(([x, y, z, w]) => [s * x, y, z, w]))
  // Cross the first rib under the clavicle. Keep the vein anterior to the
  // artery and bring both back out toward the axilla beyond the rib.
  const a = lateral(
    'arm',
    [sc, sc[3]],
    [55, 1429, -2, 4.1],
    [68, 1426, -9, 3.92],
    [76, 1419, -14, 3.65],
    [84, 1411, -7.6, 3.6],
    [94, 1408, -5.5, 3.9],
    [111, 1398, -9, 4.02],
    [132, 1387, -12, 3.98],
    [151, 1363, -15, 3.72],
    [166, 1315, -18, 3.19],
    [179, 1253, -31, 2.73],
    [193, 1190, -19, 2.54],
    [204, 1147, -14, 2.42],
    [220, 1100, -9, 2.32],
  )
  const v = lateral(
    'arm',
    [bv, 6.25],
    [54, 1416, 12, 5.95],
    [63, 1416, 8, 5.3],
    [70, 1416.2, 2.5, 4.35],
    [76, 1410, 0.2, 4.15],
    [81, s > 0 ? 1408 : 1405, 4, 4.35],
    [97, s > 0 ? 1401 : 1398, 9, 5.2],
    [138, 1380, 1, 5.9],
    [156, 1347, -4, 5.55],
    [161, 1305, -8, 5.14],
    [170, 1250, -24, 4.51],
    [185, 1188, -13, 4.17],
    [199, 1130, -8, 3.65],
    [209, 1095, -2, 3.18],
  )
  const cv = lateral(
    'arm',
    [v[6], 3.25],
    [133, 1393, 13, 3],
    [175, 1379, 13, 2.91],
    [204, 1326, -11, 2.71],
    [221, 1241, -17, 2.65],
    [231, 1158, -8, 2.61],
    [249, 1092, 1, 2.49],
    [261, 1012, 8, 2.37],
    [265, 927, 19, 2.07],
    [264, 889, 32, 1.78],
  )
  lateral('arm', [cv[6], 2], [230, 1101, 2, 1.94], [209, 1095, -2, 1.61])
  lateral(
    'arm',
    [a[6], 2.16],
    [129, 1393, -3.5, 1.99],
    [143, 1396, 5, 1.8],
    [157, 1405, 5, 1.63],
    [179, 1389, 1, 0.78],
  )
  lateral(
    'arm',
    [a[9], 1.78],
    [181, 1280, -36, 1.63],
    [199, 1213, -62, 1.42],
    [221, 1167, -63, 1.05],
    [235, 1113, -40, 0.45],
  )
  // Internal thoracic vessels behind the anterior chest wall. The
  // companion vein ascends to the ipsilateral brachiocephalic vein.
  lateral(
    'chestWall',
    [bv, 1.75],
    [29, 1405, 20, 1.65],
    [23, 1394, 26, 1.6],
    [20, 1376, 32, 1.54],
    [s < 0 ? 12 : 18, 1367, 41, 1.51],
    [s < 0 ? 11 : 19, 1358, s < 0 ? 51 : 54, 1.45],
    [s < 0 ? 6 : 18, 1344, s < 0 ? 58 : 61, 1.4],
    [s < 0 ? 6 : 23, 1328, s < 0 ? 66 : 69, 1.33],
    [s < 0 ? 12 : 29, 1293, s < 0 ? 77 : 74, 1.18],
    [s < 0 ? 26 : 37, 1242, s < 0 ? 67 : 65, 0.71],
  )
  lateral(
    'chestWall',
    [a[1], 1.78],
    [46, 1420, 1, 1.72],
    [43.5, 1408.1, 8, 1.65],
    [43.5, 1403.2, 20, 1.58],
    [36, 1400, 24.8, 1.55],
    [26, 1391, 30.5, 1.5],
    [24, 1375, 31, 1.5],
    [s < 0 ? 16 : 22, 1367, 40, 1.48],
    [s < 0 ? 15 : 23, 1358, s < 0 ? 52 : 55, 1.45],
    [s < 0 ? 10 : 22, 1344, s < 0 ? 58 : 61, 1.4],
    [s < 0 ? 10 : 27, 1328, s < 0 ? 66 : 69, 1.31],
    [s < 0 ? 16 : 33, 1293, s < 0 ? 77 : 74, 1.17],
    [s < 0 ? 30 : 41, 1242, s < 0 ? 67 : 65, 0.61],
  )
  for (const [root, off] of [
    [a.at(-1), 0],
    [v.at(-1), -6],
  ]) {
    const radial = lateral(
      'arm',
      [root, off ? 1.94 : 1.69],
      [240 + off, 1076, -3, off ? 1.82 : 1.56],
      [258 + off, 1004, 3, off ? 1.69 : 1.46],
      [268 + off, 937, 14, off ? 1.53 : 1.36],
      [273 + off, 891, 28.8, off ? 1.49 : 1.3],
      [281 + off, 873, 41, off ? 1.39 : 1.23],
      [284 + off, 855, 42, off ? 1.31 : 1.16],
    )
    const ulnar = lateral(
      'arm',
      [root, off ? 1.91 : 1.66],
      [217 + off, 1052, -6 - off, off ? 1.8 : 1.55],
      [224 + off, 990, 3, off ? 1.66 : 1.44],
      [238 + off, 919, 20, off ? 1.53 : 1.35],
      [243 + off, 892, 28, off ? 1.45 : 1.31],
      [246 + off, 881, 36, off ? 1.42 : 1.26],
      [249 + off, 868, 40, off ? 1.36 : 1.21],
      [250 + off, 854, 38, off ? 1.32 : 1.15],
    )
    lateral(
      'arm',
      [ulnar[1], 1.1],
      [233 + off, 1027, off ? 0 : -7, 0.93],
      [246 + off, 981, -1, 0.71],
      [258 + off, 918, 14, 0.34],
    )
    const arch = lateral(
      'arm',
      [ulnar.at(-1), 1.14],
      [257 + off, 838, 39 + off, 1.11],
      [270 + off, 834, 38 + off * 0.7, 1.06],
      [283 + off, 840, 39 + off, 1.01],
      [284 + off, 855, 42, 0.96],
    )
    for (const [k, x0, x1, z1, x2, y2, z2] of [
      [0, 232, 227, 66, 223, 763, 80],
      [1, 250, 249, 62, 251, 745, 94],
      [2, 268, 271, 58, 279, 729, 101],
      [3, 291, 298, 54, 310, 742, 89],
    ]) {
      const p = arch[k],
        delta = off * 0.5
      lateral(
        'arm',
        [p, 0.86],
        [x0 + delta, 813, 49 + off * 0.15, 0.81],
        [x1 + delta * 0.94, 780, z1 + off * 0.16, 0.64],
        [(x1 + x2) * 0.5 + delta, (780 + y2) * 0.5, z1 + 0.46 * (z2 - z1) + off * 0.16, 0.49],
        [x2 + delta, y2, z2, 0.24],
      )
    }
    lateral(
      'arm',
      [radial[5], 0.89],
      [299 + off, 864, 51, 0.8],
      [315 + off, 836, 59, 0.65],
      [322 + off, 808, 76, 0.28],
    )
  }
}

function pelvis(draw, s, a, v, leftRenal) {
  const branch = (name, [base, r], ...knots) =>
    draw(name, [base, r], ...knots.map(([x, y, z, w]) => [s * x, y, z, w]))
  const ia = branch(
    'iliac',
    [a.at(-1), 5.03],
    [19, 1009, 28, 5.16],
    [35, 985, 6, 5.14],
    [46, 966, -6, 4.85],
    [54, 932, -1, 4.55],
    [52, 904, 16, 4.23],
    [50, 868, 40, 4.15],
  )
  const iv = branch(
    'iliac',
    [v.at(-1), 6.6],
    [s > 0 ? 11 : 22, 989, -1, 6.72],
    [34, 962, -22, 6.54],
    [36, 946, -22, 6.26],
    [37, 921, -7, 6.12],
    [38, 899, 22, 5.92],
    [38, 869, 45, 5.45],
  )
  // Gonadal drainage is asymmetric. Left into the renal vein, right into IVC.
  for (const [base, off] of [
    [a[11], 0],
    [s > 0 ? leftRenal : v[10], 5],
  ]) {
    const g = branch(
      'ovary',
      [base, off ? 2.09 : 1.48],
      ...(s < 0 && !off
        ? [
            [16, 1072, 41, 1.42],
            [24, 1061, 34, 1.4],
          ]
        : [[21 + off, 1072, off ? 32 : 17, off ? 1.91 : 1.42]]),
      [31 + off, 1050, off ? 18 : s < 0 ? 25 : 10, off ? 1.86 : 1.38],
      [39 + off, 1008, off ? 3 : 13, off ? 1.86 : 1.32],
      [53 + off, 963, 1, off ? 1.81 : 1.27],
    )
    branch(
      'ovary',
      [g.at(-1), off ? 1.79 : 1.26],
      [58 + off, 935, 4, 1.35],
      [45 + off, 910, -16 - off, 1.21],
      [s > 0 ? 34 : 39, 884, -20 - off, 0.99],
    )
  }
  for (const [base, off] of [
    [ia[2], 0],
    [iv[2], -7],
  ]) {
    const inner = branch(
      'pelvic',
      [base, off ? 4.8 : 3.6],
      [43 + off * 0.6, 955, -20 + off * 2, 3.49],
      [43 + (off ? -7 : 0), 927, -36 + off * 1.9, 3.11],
      [38 + off, 902, -50 + off * 0.69, 2.91],
      [42, 883 + off * 0.65, -39 + off, 2.18],
    )
    branch(
      'bladder',
      [inner[3], 1.97],
      [39 + off, 901, -28 + off, 1.74],
      [29, 899, -5 + off, 1.45],
      [17, 890, 10 + off, 0.69],
    )
    branch(
      'bladder',
      [inner[4], 1.53],
      ...(off
        ? [
            [38, 866, -34, 1.41],
            [31, 868, -21, 1.24],
            [16, 878, 0, 0.65],
          ]
        : [
            [29, 875, -19, 1.24],
            [17, 879, 7, 0.65],
          ]),
    )
    branch(
      'prostate',
      [inner[4], 1.66],
      [38, 866 + off * 0.65, -25 + off, 1.35],
      [25, 861 + off * 0.65, -22 + off, 1.14],
      [off ? 10 : 13, 860 + off * 0.27, off ? -9.5 : -8, 0.55],
    )
    const ut = branch(
      'uterus',
      [inner[4], 1.94],
      [29, 873 + off * 0.65, -34 + off, 1.87],
      [17 - off * 0.27, 867 + off * 1.35, -25 + off * 1.75, 1.59],
      [(s > 0 ? 8 : 15) - off * 0.33, 875, -15 + off * 1.7, 1.45],
      [(s > 0 ? 12 : 19) - off * 0.65, 884, -13 + off, 1.13],
      [s > 0 ? 10 : 16, 891, -17 + off, 0.61],
    )
    branch(
      'uterus',
      [ut[4], 1.03],
      [21, off ? 895 : 900, -16 + off, 0.84],
      [off ? 31 : 33, off ? 899 : 905, off ? -21 : -13, 0.47],
    )
    branch(
      'ureter',
      [inner[2], 1.04],
      [33, 927, -29 + off * 2, 0.91],
      [22, off ? 931 : 934, (s > 0 ? -31 : -34) + (off ? -2 : 0), 0.41],
    )
    branch(
      'gluteal',
      [inner[2], 2.75],
      [56, 930 + off * 1.4, -67 + off, 2.21],
      [85, 924 + off, -86 + off, 1.8],
      [114, 905, -74 + off, 0.83],
    )
    branch(
      'gluteal',
      [inner[3], 2.23],
      [59, 863, -74 + off, 1.91],
      [97, 853, -74 + off, 1.52],
      [102, 819, -64 + off, 0.41],
    )
  }
  for (const [root, d] of [
    [ia[6], 0],
    [iv[6], -9],
  ]) {
    const fem = branch(
      'leg',
      [root, root[3]],
      [49 + d, 820, 37 + d * 0.57, d ? 5.38 : 4.1],
      [47 + d, 750, 34 + d * 0.77, d ? 5.16 : 3.76],
      [43 + d, 677, 19 + d, d ? 4.91 : 3.55],
      [47 + d, 590, -4 + d, d ? 4.61 : 3.36],
      [63 + d, 512, -36 + d, d ? 4.3 : 3.12],
      [78 + d, 458, -48 + d, d ? 4.05 : 2.99],
      [82 + d * 0.85, 413, -47 + d, d ? 3.6 : 2.82],
    )
    const deep = branch(
      'leg',
      [fem[1], 3.12],
      [d ? 60 : 71, 800, 13 - d, 3],
      [79 + d, 752, 5 + d, 2.73],
      [77 + d, 683, -11 + d, 2.34],
      [75 + d, 612, -25 + d, 1.76],
      [82 + d, 548, -36 + d, 0.5],
    )
    branch(
      'leg',
      [deep[1], 2.52],
      [96 + d, 787, 16 - d, 2.19],
      [115 + d, 731, 21 - d * 0.5, 2.05],
      [113 + d, 632, 19 - d * 0.4, 1.57],
      [116 + d, 526, -9, 0.66],
    )
    for (let i = 0; i < 3; i++)
      branch(
        'leg',
        [deep[i + 1], 1.39],
        [95 + d, 761 - 65 * i, -27 + d, 1.26],
        [110 + d, 725 - 65 * i, -47 + d, 0.94],
        [116 + d, 700 - 65 * i, -39 + d, 0.38],
      )
    branch(
      'leg',
      [fem[4], 1.82],
      [47 + d, 551, -18 + d, 1.69],
      [39 + d, 500, -12 + d, 1.24],
      [43 + d, 473, 4 + d, 0.77],
      [61 + d, 454, 22 + d, 0.44],
    )
    branch(
      'leg',
      [fem[5], 1.7],
      [101, 490, -44 + d, 1.5],
      [120, 470 + d, -19 + d, 1.25],
      [114, 452 + d, 6 + d, 0.8],
      [101, 446 + d, 22 + d / 2, 0.33],
    )
    // Popliteal vessels pass behind the knee. The anterior tibial pair
    // emerges between the tibia and fibula and continues over the ankle.
    const offset = d ? 6 : 0
    const tib = branch(
      'leg',
      [fem[7], d ? 2.2 : 1.93],
      [95 + offset, 374 + d, -25, d ? 2.12 : 1.86],
      [98 + offset, 326, -5, d ? 2.04 : 1.77],
      [91 + offset, 253, -3, d ? 1.97 : 1.68],
      [83 + offset, 143, -7, d ? 1.86 : 1.57],
      [79 + offset, 98, 0, d ? 1.74 : 1.46],
      [82 + offset, 79, 23, 1.36],
      [94 + offset, 58, 50, 1.23],
      [109 + offset * 0.5, d ? 38 : 35, 76, 1.07],
    )
    const post = branch(
      'leg',
      [fem[7], d ? 2.57 : 2.21],
      [75 + d, 394, -39 + d, d ? 2.48 : 2.11],
      [66 + d, 349, -40 + d, d ? 2.36 : 1.97],
      [66 + d, 272, -31 + d, d ? 2.13 : 1.75],
      [61 + d, 200, -36 + d, d ? 2.02 : 1.66],
      [56 + d, 112, -42 + d, d ? 1.88 : 1.61],
      [46 + d * 0.35, 66, -31 + d, 1.52],
      [71 + d * 0.6, d ? 26 : 25, 6 + d, 1.34],
      [90 + d, d ? 16 : 21, 39 + d, 1.07],
      [114 + d, 18, 61 + d, 0.46],
    )
    branch(
      'leg',
      [post[2], 1.57],
      [91 + d, 298, -49 + d, 1.43],
      [91 + d, 239, -48 + d, 1.31],
      [89 + d, 149, -53 + d, 1.15],
      [88 + d, 86, -54 + d, 0.36],
    )
    for (let i = 0; i < 5; i++)
      branch(
        'leg',
        [tib[8], 0.76],
        [111 + i * 9 + d * 0.32, d ? 26.3 - i * 0.3 : 24 - i * 0.55, 104 - 8 * i, 0.67],
        [112 + i * 11 + d * 0.35, d ? 21 : 18, 127 - 15 * i, 0.29],
      )
  }
  branch(
    'leg',
    [iv[6], 3.38],
    [27, 838, 39, 3.3],
    [26, 791, 23, 3.28],
    [25, 690, -6, 3.15],
    [27, 592, -22, 2.97],
    [27, 493, -25, 2.81],
    [36, 396, -39, 2.67],
    [47, 270, -29, 2.47],
    [51, 136, -29, 2.18],
    [51, 100, -15, 2.04],
    [56, 90, -5, 2],
    [59, 81, -1, 1.97],
    [67, 65, 21, 1.71],
    [89, 52, 57, 1.17],
    [100, 45, 69, 0.68],
  )
}

// Leader lines terminate on vessel centrelines. The sign chooses the
// screen side when facing the model, independently of anatomical laterality.
const mainPins = [
  ['主动脉弓', archStart, 1, -0.11, 'red'],
  ['上腔静脉', cavalBend, -1, -0.07, 'blue'],
  ['下腔静脉', [-13, 1204, 5], -1, 0.05, 'blue'],
]
const lungPins = [
  ['肺动脉', [-50, 1345, -9], -1, -0.07, 'blue'],
  ['肺静脉', [72, 1332, 19], 1, 0.07, 'red'],
]
const renalPins = [
  ['肾动脉', [36, 1119, -6], 1, -0.085, 'red'],
  ['左肾静脉', [29, 1110, 26], 1, 0.075, 'blue'],
  ['下腔静脉', [-14, 1101, 14], -1, 0.15, 'blue'],
  ['腹主动脉', [12, 1150, 13], -1, -0.095, 'red'],
]
const portal = ['肝门静脉', [-21, 1162, 35], -1, 0.09, 'blue']
const splenic = [
  ['脾动脉', [47, 1160, 6], -1, -0.12, 'red'],
  ['脾静脉', [56, 1147, 14], -1, 0.09, 'blue'],
]
const supply = {
  heart: [mainPins[0]],
  lung: [...lungPins, ['心脏', [21, 1300, 55], 1, 0.15]],
  kidney: renalPins,
  uterus: [
    ['子宫动脉', [29, 873, -34], 1, 0.082, 'red'],
    ['子宫静脉', [-29, 868.45, -41], -1, 0.065, 'blue'],
  ],
  ovary: [
    ['卵巢动脉', [45, 910, -16], 1, -0.062, 'red'],
    ['卵巢静脉', [-50, 910, -21], -1, -0.064, 'blue'],
  ],
  bladder: [
    ['膀胱上动脉', [28, 900, -5], 1, -0.055, 'red'],
    ['膀胱静脉', [-28, 894, -13], -1, 0.08, 'blue'],
  ],
  gall: [
    ['胆囊动脉', [-29, 1160, 46], 1, -0.061, 'red'],
    ['胆囊静脉', [-35, 1171, 28], -1, -0.08, 'blue'],
  ],
  adrenal: [
    ['肾上腺下动脉', [34, 1141, -24], 1, -0.09, 'red'],
    ['肾上腺静脉', [-23, 1134, 1], -1, -0.1, 'blue'],
    renalPins[1],
  ],
  trachea: [
    ['支气管动脉', [15, 1344, -21], 1, 0.07, 'red'],
    ['甲状腺下静脉', [-22, 1434, 16], -1, -0.08, 'blue'],
  ],
  diaphragm: [
    ['膈下动脉', [60, 1223, -12], 1, 0.09, 'red'],
    ['膈下静脉', [-24, 1245, 7], -1, -0.09, 'blue'],
  ],
  food: [
    ['食管动脉支', [16, 1289, -32], 1, 0.05, 'red'],
    ['食管静脉', [-12, 1319, -24], -1, 0.06, 'blue'],
    ['奇静脉', [-14.73, 1347, -30], -1, -0.08, 'blue'],
  ],
  tongue: [
    ['舌动脉', [10, 1515, 9], 1, 0.09, 'red'],
    ['舌静脉', [-25, 1520, 29], -1, -0.07, 'blue'],
  ],
  ureter: [
    ['输尿管动脉支', [-29, 1083, -8], -1, -0.06, 'red'],
    ['输尿管静脉', [33, 927, -43], 1, 0.06, 'blue'],
  ],
  hindbrain: [
    ['基底动脉', [0, 1585, -24], 1, -0.1, 'red'],
    ['小脑静脉', [-38, 1576, -54], -1, 0.1, 'blue'],
  ],
  spinal: [
    ['脊髓前动脉', [0, 1485, -33], -1, -0.05, 'red'],
    ['椎静脉', [24.45, 1439.04, -16.2], 1, 0.07, 'blue'],
  ],
  eyes: [
    ['眼动脉', [27, 1592, 28], 1, -0.08, 'red'],
    ['眼静脉', [-26.5, 1586.5, 14.5], -1, 0.08, 'blue'],
  ],
  pituitary: [
    ['垂体动脉', [7, 1604, 6], 1, -0.08, 'red'],
    ['垂体静脉', [-10.5, 1601, 0], -1, 0.09, 'blue'],
  ],
  thymus: [
    ['胸腺动脉支', [-11, 1386, 22], -1, -0.07, 'red'],
    ['胸腺静脉', [5, 1380, 25], 1, 0.08, 'blue'],
  ],
  prostate: [
    ['前列腺动脉支', [25, 861, -22], 1, -0.07, 'red'],
    ['前列腺静脉', [-25, 856.45, -29], -1, 0.09, 'blue'],
  ],
  liver: [['肝静脉', [-7, 1227, 10], -1, -0.085, 'blue'], ['肝动脉', [-9, 1159, 52], 1, 0.03, 'red'], portal],
  spleen: [...splenic, portal],
  pancreas: [
    ['脾动脉胰支', [48, 1152, 20], 1, -0.1, 'red'],
    ['胰静脉', [36, 1132, 27], 1, 0.09, 'blue'],
    portal,
  ],
  stomach: [
    ['胃左动脉', [20, 1197, 20], -1, -0.09, 'red'],
    ['胃左静脉', [37, 1183, 38], 1, 0.08, 'blue'],
    portal,
  ],
  bowel: [
    ['肠系膜上动脉', [6, 1087, 48], 1, -0.048, 'red'],
    ['肠系膜上静脉', [-10, 1056, 43], -1, -0.068, 'blue'],
  ],
  colon: [
    ['肠系膜下动脉', [40, 1025, 18], 1, -0.079, 'red'],
    ['肠系膜下静脉', [59, 991, 9], 1, 0.09, 'blue'],
  ],
  thyroid: [
    ['甲状腺上动脉', [19, 1485, 8], 1, -0.048, 'red'],
    ['甲状腺下动脉', [-20, 1446, 3], -1, 0.08, 'red'],
    ['甲状腺静脉', [24, 1453, 10], 1, 0.08, 'blue'],
  ],
  brain: [
    ['颈内动脉', [24, 1546, 1], 1, 0.05, 'red'],
    ['颈内静脉', [-30.9, 1556, -12], -1, 0.05, 'blue'],
  ],
  aorta: [
    ['腹主动脉', [12, 1150, 13], 1, 0.09, 'red'],
    ['髂总动脉', [-19, 1009, 28], -1, 0.02, 'red'],
  ],
  cava: [mainPins[2], ['左肾静脉', [29, 1110, 26], 1, 0.075, 'blue']],
}
export function vesselPins(id, local) {
  const pins = local
    ? supply[id] || []
    : [mainPins[1], mainPins[2], ['腹主动脉', [12, 1150, 13], 1, 0.03, 'red']]
  if (!registeredPins) vascularTree()
  return pins.map(([name, point, side, dy, vessel]) => ({
    name,
    point: registeredPins.get(point.join()) || point,
    side,
    dy,
    vessel,
  }))
}
