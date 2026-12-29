import { fitHiatus } from './hiatus.js'
import { fitRoots } from './spinal-fit.js'
import { MathUtils } from 'three'
import { register } from './thorax-fit.js'

// Corrections use the standing atlas axes (+X subject left, +Z anterior)
// after the organ pose, rib-cage fit and digestive registration. All
// distances below are measured in mm on this mesh, including blend radii.
const { smoothstep: s, lerp } = MathUtils
const band = (x, a, b, c, d) => s(x, a, b) * (1 - s(x, c, d))
const bell = (x, r) => 1 - s(Math.abs(x), 0, r)
// The contact side yields more than the opposite wall. Keep a positive
// slope through the transition so compressed folds retain thickness.
function ceiling(x, limit, r) {
  const t = (x - limit + r) / r
  return t <= 0 ? x : limit - r / (1 + t)
}

function airway(p, x, y, z) {
  const w = s(y, 1396, 1432) * bell(x, 46)
  p.x -= w * (1.55 + x * 0.58)
  p.z += w * (2 - z * 0.7)
}
function pelvicLoop(p, x, y, z) {
  const low = 1 - s(y, 912, 985)
  p.z += low * (8 * s(-z, 41, 80) - 4)
}
function intestinalFrame(p, x, y, z) {
  const peripheral = s(Math.abs(x), 48, 90)
  const rim = band(y, 994, 1040, 1090, 1144)
  p.x -= Math.sign(x) * peripheral * rim * 8
  p.y -= s(y, 1025, 1090) * (19 + 12 * s(x, 5, 78))
  p.z += 9 * s(z, 0, 50) * s(y, 1043, 1084)
}

// Difference between the registered specimen and the spinal canal
// centre, sampled on transverse sections through the vertebral column.
const canal = [
  [1090, 18],
  [1150, 21],
  [1180, 24],
  [1210, 23],
  [1240, 24],
  [1250, 24],
  [1270, 20],
  [1290, 14],
  [1310, 12],
  [1340, 9],
  [1360, 9],
  [1380, 7],
  [1410, 10],
  [1440, 11],
  [1470, 10],
  [1490, 4],
  [1510, 1],
  [1540, -2],
]
function interpolate(rows, y) {
  const next = rows.findIndex(([h]) => h >= y)
  const i = next < 0 ? rows.length - 1 : Math.max(1, next)
  const [a, u] = rows[i - 1],
    [b, v] = rows[i]
  return lerp(u, v, (y - a) / (b - a))
}
const adjust = {
  diaphragm(p, x, y, z) {
    const side = Math.abs(x)
    const flank = s(side, 82, 108)
    const low = 1 - s(y, 1118, 1152)
    const rim = 1 - s(y, 1154, 1198)
    p.x -= Math.sign(x) * flank * low * 13 * (1 - s(z, -22, 7))
    p.z += s(side, 18, 48) * (1 - s(y, 1150, 1200)) * 16 * s(-z, 32, 65)
    p.z += low * flank * 8 * s(-z, 13, 39)
    p.z += bell(x, 40) * 23 * rim * (1 - s(-z, 0, 51))
    // Follow the lumbar spine between the crura and the renal upper poles.
    p.z -= 5 * band(x, 57, 77, 98, 118) * band(y, 1106, 1134, 1161, 1190) * s(-z, 28, 49)
    p.z -= 5 * bell(x + 40, 23) * bell(y - 1158, 28) * s(-z, 25, 47)
    p.x -= Math.sign(x) * 6 * band(side, 76, 88, 100, 119) * low * s(-z, 25, 47)
    p.x -= Math.sign(x) * 4 * bell(side - 111, 18) * bell(y - 1140, 25) * s(-z, 4, 28)
    p.x += Math.sign(x) * 6 * bell(side - 20, 16) * rim * s(-z, 5, 31)
    p.z += 8 * bell(x + 16, 18) * bell(y - 1134, 51) * s(-z, 1, 25)
    p.x -= 4.8 * bell(x + 20, 10) * bell(y - 1121, 16) * bell(z + 13, 17)
    p.x += 5 * s(x, 67, 89) * band(y, 1088, 1107, 1136, 1167) * band(-z, 7, 22, 49, 64)
    p.z += 6 * bell(x + 31, 12) * bell(y - 1124, 27) * s(-z, 26, 43)
    p.x -= Math.sign(x) * 5 * bell(side - 24, 13) * band(y, 1127, 1141, 1170, 1192)
    p.z += 6 * bell(x + 23, 17) * bell(y - 1145, 24) * s(-z, 7, 21)
    p.z += 6 * bell(x + 34, 12) * bell(y - 1134, 20) * s(-z, 30, 40)
    p.y -= 2.3 * bell(x, 30) * bell(z - 20, 35) * s(y, 1200, 1247)
    p.z -= 3 * s(z, 71, 94) * bell(y - 1234, 54) * bell(x, 42)
    p.z += 6 * bell(x + 13, 18) * bell(y - 1185, 32) * bell(z + 22, 23)
    p.z += 1.5 * bell(p.x - 20, 10) * bell(p.y - 1149, 14) * bell(p.z + 10, 12)
    p.x -= 2 * bell(x - 26, 18) * bell(y - 1161, 26) * bell(z + 24, 22)
  },
  brain(p, x, y, z) {
    p.x *= 0.943
    p.z = -22 + (z + 22) * 0.942
    p.y = 1630 + (y - 1629) * 0.925 + 18 * bell(y - 1611, 50) * s(z, -13, 18)
  },
  eyes(p, x, y, z) {
    p.x = Math.sign(x) * 29.8 + (x - Math.sign(x) * 31.4) * 0.895
    p.y = 1595 + (y - 1593) * 0.85
    p.z = 52 + (z - 42) * 0.84
    p.x -= Math.sign(x) * 6 * (1 - s(z, 26, 44))
  },
  pituitary(p, x, y, z) {
    p.y = 1611 + 0.63 * (y - 1607)
    p.z -= 1
  },
  spinal(p, x, y, z) {
    const d = interpolate(canal, y)
    p.z += d * (1 - s(Math.abs(x), 6, 13))
  },
  lung(p, x, y, z) {
    airway(p, x, y, z)
    // Open the cardiac notch and carry the hilar branches with the lung.
    const region = band(y, 1244, 1298, 1340, 1387)
    const anterior = s(z, 8, 52)
    const flank = 1 - s(Math.abs(x), 45, 105)
    const crest = band(y, 1306, 1336, 1367, 1410)
    p.z += region * anterior * flank * (15 + 4 * s(x, -10, 30))
    p.z -= crest * bell(x - 7, 57) * (1 - s(z, 13, 37)) * 15
    p.x += region * flank * (x < 0 ? -15 : 28) * s(Math.abs(x), 3, 28) * band(z, -39, -4, 33, 65)
    const airwayWall = band(y, 1298, 1329, 1361, 1400) * bell(x, 62) * (1 - s(z, 16, 25))
    p.z = lerp(p.z, -13 + 0.35 * (z - 1) + 12 * s(y, 1329, 1360), airwayWall)
    p.z += s(y, 1420, 1453) * bell(x, 30) * 1.8
    p.z += 7 * s(-z, 39, 70) * (1 - s(Math.abs(x), 38, 63)) * s(y, 1220, 1250)
    p.x -= 6 * bell(x + 27, 15) * bell(y - 1227, 25) * s(-z, 45, 55)
    const wall = s(y, 1236, 1295)
    p.x -= Math.sign(x) * 10 * s(Math.abs(p.x), 76, 115) * wall * s(z, -51, 1)
    p.z -= 7 * bell(y - 1366, 23) * bell(Math.abs(x) - 69, 34) * s(z, 4, 32)
    p.z = ceiling(p.z, 79 - 20 * s(y, 1310, 1370) - 0.0035 * x * x, 7 * s(z, 5, 25) + 0.1)
    p.x -= 10 * band(y, 1237, 1275, 1338, 1357) * bell(x - 51, 44) * s(z, 5, 32)
    p.z -= 6 * band(y, 1311, 1330, 1340, 1359) * bell(x - 23, 28) * bell(z - 4, 29)
    p.z -= 5 * bell(y - 1311, 23) * bell(x + 8, 16) * (1 - s(z, -8, 6))
    p.x -= 17 * band(y, 1290, 1311, 1343, 1368) * bell(x + 8, 19) * (1 - s(z, -7, 2))
    p.z += 3 * bell(x - 29, 34) * band(y, 1306, 1330, 1357, 1380) * bell(p.z + 16, 20)
    p.x += 25 * band(y, 1287, 1313, 1366, 1386) * band(p.x, 5, 18, 38, 98) * (1 - s(p.z, -24, -12))
    p.z += 5 * bell(p.x - 73, 20) * bell(y - 1314, 22) * s(-z, 48, 63)
    p.z += 5 * bell(x - 30, 17) * bell(y - 1234, 26) * s(-z, 42, 55)
    // Allow clearance for the cartilages as the sternum moves posteriorly.
    const parasternal = band(y, 1241, 1279, 1343, 1370) * bell(Math.abs(p.x) - 23, 29)
    p.z = lerp(p.z, ceiling(p.z, 67 - 20 * s(y, 1300, 1360), 7), parasternal)
    p.z += 5 * bell(y - 1393, 27) * bell(x, 32)
    p.z -= 2 * bell(y - 1350, 21) * bell(x + 14, 17)
    p.x -= Math.sign(x) * 8 * s(Math.abs(x), 62, 90) * band(y, 1305, 1335, 1365, 1387) * s(z, 0, 27)
    p.z -= 9 * band(y, 1334, 1361, 1375, 1401) * bell(Math.abs(x) - 63, 33) * s(z, 10, 39)
    p.z -= 5 * s(z, 27, 63) * s(Math.abs(x), 49, 94) * wall
    p.z += 10 * bell(p.x - 58, 25) * bell(y - 1272, 30) * s(p.z, 20, 39)
    p.z += 6 * bell(x - 75, 36) * bell(y - 1293, 35) * s(z, 36, 56)
  },
  trachea(p, x, y, z) {
    const stem = bell(x, 41) * s(y, 1323, 1366)
    p.z += stem * (10 - 0.51 * z)
    p.x -= band(x, 3, 22, 37, 63) * s(y, 1390, 1423) * 14
    p.z += 8 * bell(x + 72, 25) * s(-z, 20, 47)
    p.z -=
      band(y, 1280, 1303, 1356, 1384) * band(x, -68, -31, 58, 88) * (10 + 0.51 * (z + 6) + 7 * s(x, 2, 41))
    p.x += 16 * bell(x - 39, 34) * bell(y - 1331, 52)
    p.z += 9 * bell(x, 23) * band(y, 1291, 1320, 1364, 1390)
    p.x -= 10 * bell(x + 30, 32) * bell(y - 1343, 25)
    p.z -= 9 * bell(x - 46, 23) * bell(y - 1342, 20)
    p.z -= band(y, 1294, 1320, 1340, 1361) * bell(p.x - 15, 36) * (5 + 0.46 * (p.z + 15))
    p.x -= 10 * bell(p.x + 33, 21) * bell(y - 1340, 28)
    p.z += 9 * bell(x - 106, 25) * bell(y - 1224, 31) * s(-z, 20, 46)
    p.z += 4 * bell(p.x - 22, 19) * bell(y - 1332, 28)
    p.z -= 6 * bell(p.x + 9, 11) * bell(y - 1430, 38)
    p.x -= 5 * bell(x - 106, 20) * bell(y - 1303, 28)
    p.z -= 3 * bell(p.x + 9, 19) * bell(y - 1284, 24)
    p.z -= 9 * bell(x + 44, 15) * bell(y - 1417, 22)
  },
  hindbrain(p, x, y, z) {
    p.x = (x + 1) * 0.86
    p.y = 1590 + (y - 1583) * 0.84
    p.z = -46 + (z + 44) * 0.82
  },
  food(p, x, y, z) {
    const neck = s(y, 1358, 1459)
    const thorax = band(y, 1260, 1292, 1331, 1372)
    p.z += neck * (18 - 0.69 * (z + 22)) - thorax * (7 + 0.42 * (z + 19))
  },
  thyroid(p, x, y, z) {
    p.y -= 24
    p.x = x * 0.84 + Math.tanh(x / 5) * 3.3
    p.z = 6.4 + 0.62 * (z - 5) + 6 * bell(x, 15) + 1.8 * bell(x - 8, 9) * bell(y - 1438, 19)
    p.z = ceiling(p.z, 15 - 2 * s(Math.abs(x), 12, 22), 1.8)
  },
  thymus(p, x, y, z) {
    p.z = 62 + 0.47 * (z - 51) - 18 * s(y, 1319, 1382)
    p.y += 2
  },
  adrenal(p, x, y, z) {
    p.y += 12 - 6 * s(y, 1125, 1180)
    p.x = x > 0 ? 40 + (x - 46) * 0.7 : -46 + (x + 47) * 0.6
    p.z = x > 0 ? -22 + (z + 21) * 0.75 : -41 + (z + 20) * 0.62
  },
  spleen(p, x, y, z) {
    p.x = 83 + (x - 85) * 0.72 - 5 * s(x, 94, 115)
    p.y -= 5
    p.z -= 8
  },
  kidney(p, x, y, z) {
    const top = s(y, 1090, 1150)
    // Flatten the lateral renal surface adjacent to the right crus.
    p.x += 2.4 * s(-x, 64, 80) * band(y, 1070, 1098, 1120, 1145)
    p.y -= 9 * top
    p.z -= 13 * top * s(-x, 20, 57)
  },
  pancreas(p, x, y, z) {
    // The tail passes behind the stomach; the head is inside the C of the duodenum.
    const head = 1 - s(x, -35, 12)
    p.x += head * 14
    p.z -= 18 + 10 * bell(x + 18, 40)
    const right = band(p.x, -43, -29, -5, 6)
    const front = 34 + 7 * right - 5 * s(y, 1128, 1152)
    const margin = 0.2 * bell(y - 1082, 22) + 0.29 * bell(p.x + 23, 13) * bell(y - 1133, 20)
    p.z += band(p.x, -48, -30, 15, 42) * (front - p.z * (0.38 + margin))
    p.y -= 10 * head + 9 * bell(x + 37, 26) * s(y, 1120, 1155)
  },
  liver(p, x, y, z) {
    // Subcostal surface at end-expiration.
    const edge = bell(x + 25, 26) * s(y, 1190, 1223) * s(z, 51, 82)
    p.y -= 4 * edge
    p.z -= 3 * edge
    // Model the gallbladder fossa on the inferior surface.
    p.y += 13 * bell(x + 36, 29) * bell(z - 46, 29) * band(y, 1108, 1140, 1161, 1206)
    p.z += 5 * bell(x + 39, 26) * s(-z, 8, 31) * bell(y - 1168, 41)
  },
  gall(p, x, y, z) {
    p.y -= 6
    p.z += 14 - 24 * s(z, 43, 85) - 7 * s(-x, 43, 68)
    p.x -= 10 * s(x, -70, -29) - 4 * s(-x, 50, 67)
    p.y -= 10 * s(x, -70, -40)
  },
  stomach(p, x, y, z) {
    p.x -= 10 * s(x, 46, 89)
    p.z += 18 * band(x, -23, -10, 19, 51) * band(y, 1100, 1117, 1142, 1181) * (1 - s(z, 39, 70))
    p.z += 8 * band(x, -6, 21, 60, 90) * band(y, 1105, 1122, 1147, 1180)
  },
  colon(p, x, y, z) {
    intestinalFrame(p, x, y, z)
    pelvicLoop(p, x, y, z)
    p.x -= Math.sign(x) * 11 * s(Math.abs(x), 90, 126) * band(y, 885, 958, 1000, 1040)
    p.z += 18 * s(y, 1000, 1060) * s(Math.abs(x), 47, 72) * (1 - s(z, 0, 54))
    const sigmoid = band(y, 876, 913, 978, 1012) * s(x, -26, 4)
    p.z -= sigmoid * 22 * s(z, -20, 49)
    p.x -= sigmoid * (0.5 * x + 3) * (1 - s(x, 23, 64)) * (1 - s(z, -4, 32))
    p.y += sigmoid * 17 * band(x, -17, 5, 19, 42) * (1 - s(y, 927, 968))
    p.z += sigmoid * (6 + 11 * s(x, 4, 33) - 16 * s(z, 17, 44))
    p.z -= 7 * bell(x, 25) * bell(y - 912, 35) * s(z, -79, -41)
    p.z += 6 * s(z, 25, 56) * s(y, 1000, 1060)
    p.z = ceiling(p.z, 85 - 15 * s(Math.abs(x), 5, 74), 9)
    p.x -= Math.sign(x) * 6 * s(Math.abs(x), 75, 102) * band(y, 1010, 1088, 1120, 1149)
    const d = Math.hypot(x + 62, y - 984, z - 19)
    p.lerp({ x, y, z }, 1 - s(d, 10, 39))
  },
  bowel(p, x, y, z) {
    // Preserve the identical ileocaecal rings across independently loaded LODs.
    const common = 1 - s(Math.hypot(x + 62, y - 984, z - 19), 11, 50)
    const duodenum = s(y, 1062, 1110) * (1 - s(x, -18, 1))
    p.x += (-0.29 * x + 1) * (1 - common) * (1 - duodenum)
    // Keep the spacing of successive coils uniform. Reduce depth near
    // the mesocolon without flattening individual loops against a plane.
    const lower = 1 - s(y, 886, 1013)
    const shift = 52 - 0.42 * (y - 883)
    p.y += shift * (1 - common) * (1 - duodenum)
    p.z += 14 * lower * s(x, -29, 6)
    p.z -= (z - 23) * 0.52 * s(y, 1007, 1072) * (1 - duodenum)
    p.z -= 3.8 * bell(p.x + 26, 21) * bell(p.y - 1078, 21) * s(p.z, 34, 59)
    p.z += 6 * bell(x + 56, 21) * s(y, 1106, 1130)
    p.x = ceiling(p.x, 61, 8)
    p.x += 5 * bell(y - 1085, 34) * bell(x + 66, 25)
    const d = Math.hypot(x + 21, y - 1141.5, z - 77.27)
    p.lerp({ x, y, z }, 1 - s(d, 13, 35))
  },
  bladder(p, x, y, z) {
    p.y += 14
    p.z = 6 + (z - 10) * 0.61 - 11 * (1 - s(y, 862, 892))
  },
  prostate(p, x, y, z) {
    p.y += 4
    p.z -= 19
  },
  uterus(p, x, y, z) {
    p.x *= 0.88
    p.z -= 13 - 9 * s(-z, 17, 38)
    p.y -= 6
  },
  ovary(p, x, y, z) {
    adjust.uterus(p, x, y, z)
  },
  ureter(p, x, y, z) {
    const w = 1 - s(y, 889, 951)
    p.x += Math.sign(x) * band(y, 890, 909, 929, 951) * 6
    p.z += w * 2 - band(y, 944, 969, 983, 1039) * s(x, 0, 14)
    p.y += w * 12
  },
}
export function fitContacts(mesh, key) {
  const transform = adjust[mesh.name]
  if (!transform || key === 'tongueMuscles') return
  register(mesh, (p, i) => {
    const { x, y, z } = p
    if (mesh.geometry.attributes.route) {
      const w = s(Math.abs(x), 41, 63)
      transform(p, x, y, z)
      p.lerp({ x, y, z }, 1 - w)
      p.z -= w * (5 * s(z, 9, 33) + 12 * s(z, 49, 69) * s(x, 37, 72))

      p.x += 7 * bell(p.x - 75, 21) * bell(y - 1288, 23) * s(p.z, 23, 42)
      p.z -= 5 * bell(p.x - 82, 22) * bell(y - 1291, 25) * s(p.z, 30, 50)
      p.x += 2 * band(y, 1230, 1266, 1320, 1346) * bell(x - 94, 34) * s(z, 15, 42)
      p.x += 4 * bell(x - 66, 22) * bell(y - 1350, 26) * (1 - s(z, -7, 1))
    } else {
      transform(p, x, y, z)
      if (mesh.name === 'stomach' && mesh.geometry.attributes.kind?.getX(i) === 0)
        p.y -= 8 * bell(x - 26, 18) * s(y, 1186, 1209)
    }
  })
  if (!mesh.geometry.attributes.route) {
    if (key === 'diaphragm') fitHiatus(mesh)
    if (key === 'spinal') fitRoots(mesh)
    mesh.geometry.deleteAttribute('normal')
    mesh.geometry.computeVertexNormals()
  }
}

// Follow the registered organ at the peripheral end. Forks always start
// at the final parent knot, including compound vascular territories.
export function seatBranches(paths) {
  const supported = new Set([
    'kidney',
    'adrenal',
    'pituitary',
    'eyes',
    'thyroid',
    'thymus',
    'gall',
    'food',
    'prostate',
    'ovary',
  ])
  const moved = new Map()
  for (const { region, points, from } of paths) {
    if (!from) continue
    points[0].splice(0, 3, ...from.slice(0, 3))
    if (!supported.has(region)) continue
    for (let i = 1; i < points.length; i++) {
      const [x, y, z] = points[i]
      const p = { x, y, z }
      adjust[region](p, x, y, z)
      let w = from.path.region === region ? 1 : s(i / (points.length - 1), 0.38, 1)
      if (region === 'kidney') w = s(Math.abs(x), 25, 49)
      if (['thymus', 'prostate'].includes(region) && i < points.length - 1) w = 0
      if (region === 'eyes') w = s(z, 23, 42)
      if (region === 'ovary')
        w = (1 - s(y, 916, 946)) * (from.path.type === 'A' || i === points.length - 1 ? 1 : 0)
      if (region === 'ovary' && from.path.type === 'V' && i === points.length - 1) {
        p.x += Math.sign(x) * (x > 0 ? 12 : 7)
        p.z += 6
      }
      if (!w) continue
      points[i].splice(0, 3, lerp(x, p.x, w), lerp(y, p.y, w), lerp(z, p.z, w))
      moved.set([x, y, z].join(), points[i].slice(0, 3))
    }
  }
  return moved
}
