// Named teaching paths, in the neutral atlas frame. Coordinates approximate
// trunk courses. The spinal fan is a segment diagram, not foraminal detail.
import * as T from 'three'
import { femalePoint } from './female.js'

const cranial = [
  ['Ⅰ 嗅神经', [9, 1615, 32], [10, 1602, 52], [8, 1589, 60], [8, 1577, 61]],
  ['Ⅱ 视神经', [2, 1599, 5], [15, 1598, 19], [24, 1592, 34], [32, 1592, 52]],
  ['Ⅲ 动眼神经', [5, 1594, -13], [14, 1594, -4], [22, 1594, 16], [29, 1598, 37]],
  ['Ⅳ 滑车神经', [5, 1594, -30], [17, 1596, -19], [20, 1599, 8], [28, 1602, 25], [24, 1604, 43]],
  [
    'Ⅴ 三叉神经',
    [13, 1584, -24],
    [24, 1584, -8],
    [29, 1583, 3],
    [27, 1587, 15],
    [36, 1609, 41],
    [35, 1613, 69],
    [30, 1634, 68],
  ],
  ['Ⅴ 三叉神经', [29, 1583, 3], [33, 1570, 24], [34, 1566, 57], [32, 1564, 74]],
  ['Ⅴ 三叉神经', [29, 1583, 3], [42, 1559, 9], [46, 1534, 17], [37, 1516, 36], [23, 1515, 65]],
  ['Ⅵ 展神经', [5, 1572, -22], [9, 1581, -12], [17, 1592, 5], [31, 1591, 27], [41, 1591, 43]],
  [
    'Ⅶ 面神经',
    [15, 1571, -29],
    [34, 1574, -20],
    [50, 1553, -17],
    [57, 1540, 2],
    [60, 1544, 21],
    [54, 1540, 49],
    [33, 1533, 71],
  ],
  ['Ⅶ 面神经', [57, 1540, 2], [65, 1565, 17], [59, 1592, 32], [48, 1612, 51]],
  ['Ⅷ 前庭蜗神经', [17, 1573, -31], [27, 1573, -26], [40, 1573, -19], [46, 1570, -14]],
  ['Ⅸ 舌咽神经', [10, 1566, -31], [25, 1564, -27], [30, 1543, -8], [23, 1532, 12], [14, 1537, 29]],
  [
    'Ⅹ 迷走神经',
    [11, 1562, -32],
    [28, 1557, -26],
    [29, 1510, -12],
    [27, 1460, -2],
    [33, 1412, 0],
    [27, 1360, -23],
    [12, 1314, -28],
    [7, 1245, -9],
    [18, 1209, 18],
  ],
  [
    'Ⅺ 副神经',
    [8, 1504, -44],
    [10, 1545, -41],
    [14, 1564, -33],
    [28, 1557, -26],
    [36, 1510, -27],
    [48, 1463, -45],
    [92, 1417, -72],
  ],
  ['Ⅻ 舌下神经', [8, 1556, -33], [20, 1552, -21], [26, 1523, -4], [22, 1514, 23], [13, 1530, 54]],
]
const levels = [
  ['C', [1546, 1528, 1510, 1492, 1475, 1458, 1441, 1424]],
  ['T', [1405, 1383, 1361, 1338, 1315, 1292, 1268, 1244, 1220, 1196, 1172, 1148]],
  ['L', [1119, 1087, 1055, 1023, 991]],
  ['S', [959, 935, 912, 890, 869]],
  ['Co', [848]],
]
const spine = [
  [1550, -42],
  [1476, -40],
  [1390, -61],
  [1251, -86],
  [1151, -65],
  [1096, -49],
  [1000, -52],
  [950, -75],
  [840, -97],
]
function depth(y) {
  const i = spine.findIndex((v) => v[0] <= y)
  if (i <= 0) return spine[0][1]
  const [a, z] = spine[i - 1],
    [b, w] = spine[i]
  return T.MathUtils.lerp(z, w, (a - y) / (a - b))
}
const routes = [...cranial]
const hubs = { 颈丛: [28, 1492, -25], 臂丛: [49, 1440, -20], 腰丛: [43, 1005, -24], 骶丛: [43, 923, -31] }
for (const [prefix, heights] of levels)
  heights.forEach((y, i) => {
    const code = prefix + (i + 1)
    const group =
      prefix === 'C'
        ? i < 4
          ? '颈丛'
          : '臂丛'
        : code === 'T1'
          ? '臂丛'
          : prefix === 'L' && i < 4
            ? '腰丛'
            : code === 'L5' || (prefix === 'S' && i < 4)
              ? '骶丛'
              : null
    const root = Math.max(y + 6, 1100)
    const exit = [prefix === 'C' ? 18 : 24, y, depth(y) + 7]
    const branch = [[4, root, depth(root)], [7, (y + root) / 2, depth((y + root) / 2)], exit]
    if (prefix === 'T' && i > 0) {
      const side = i === 11 ? 116 : Math.min(137, 90 + i * 10)
      branch.push(
        [60, y - 5, depth(y) - 7],
        [side - 16, y - 15, -56],
        [side, y - 27, 0],
        [side - 14, y - 40, 45],
      )
    } else if (group) branch.push(hubs[group])
    else branch.push([33, y - 12, depth(y) + 14])
    routes.push([code + ' 脊神经', ...branch])
    if (group) routes.push([group, exit, hubs[group]])
  })
routes.push([
  '膈神经',
  hubs.颈丛,
  [25, 1450, -11],
  [36, 1406, 23],
  [39, 1343, 36],
  [46, 1292, 37],
  [54, 1235, 26],
])
export const axialNames = [...new Set(routes.map((r) => r[0]))]
export function axialTracks(female) {
  return routes.flatMap(([name, ...points]) =>
    [1, -1].map((side) => {
      const curve = new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x * side, y, z)))
      return {
        name,
        side,
        path: curve.getSpacedPoints(Math.ceil(curve.getLength() / 2.2)).map((v, i, a) => ({
          p: female ? femalePoint(v) : v,
          r:
            (name.startsWith('Ⅱ ') ? 1.96 : name.startsWith('Ⅴ ') ? 1.24 : 1.03) *
            (1 - (0.49 * i) / a.length),
        })),
      }
    }),
  )
}
