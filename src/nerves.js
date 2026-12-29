import { axialNames, axialTracks } from './axial-nerves.js'
import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { femalePoint } from './female.js'

// Atlas coordinates. Trunks start at the plexuses, not at an invented
// spinal cord exit. The knots shared at a fork are identical on both sides.
const axilla = [157, 1342, -22],
  elbow = [210, 1103, -12],
  sciaticFork = [83, 531, -56]
export const pathways = [
  [
    '臂丛',
    2.3,
    2.5,
    [25, 1448, -30],
    [49, 1440, -20],
    [74, 1420, -17],
    [96, 1409, -15],
    [129, 1389, -17],
    axilla,
  ],
  ['臂丛', 1.7, 1.9, [34, 1430, -32], [52, 1425, -25], [74, 1420, -17]],
  ['臂丛', 1.6, 1.9, [32, 1412, -41], [58, 1416, -21], [76, 1414, -14], [96, 1409, -15]],
  [
    '正中神经',
    2.35,
    1.48,
    axilla,
    [167, 1307, -22],
    [178, 1252, -24],
    [190, 1194, -14],
    [200, 1146, -10],
    elbow,
    [224, 1062, -10],
    [236, 1002, 3],
    [248, 944, 14],
    [257, 893, 29],
    [261, 857, 37],
    [263, 830, 43],
    [264, 810, 49],
  ],
  [
    '尺神经',
    2,
    1.1,
    axilla,
    [167, 1300, -27],
    [181, 1232, -36],
    [184, 1170, -45],
    [193, 1116, -48],
    [201, 1094, -45],
    [211, 1059, -22],
    [220, 1006, -4],
    [231, 940, 15],
    [240, 891, 31],
    [246, 854, 38],
    [248, 821, 46],
    [249, 799, 51],
  ],
  [
    '桡神经',
    2.2,
    1.05,
    axilla,
    [177, 1294, -51],
    [198, 1259, -62],
    [217, 1227, -64],
    [229, 1183, -50],
    [238, 1145, -29],
    [241, 1109, -17],
    [246, 1062, -8],
    [258, 1007, -4],
    [269, 950, 7],
    [280, 907, 7],
    [284, 872, 14],
    [288, 837, 24],
  ],
  [
    '股神经',
    3,
    1.75,
    [43, 1005, -24],
    [55, 933, 2],
    [66, 890, 23],
    [64, 844, 40],
    [61, 815, 41],
    [72, 776, 40],
    [90, 725, 36],
    [102, 667, 29],
  ],
  [
    '隐神经',
    1.5,
    0.92,
    [61, 815, 41],
    [57, 761, 39],
    [51, 699, 30],
    [51, 608, 6],
    [51, 542, -14],
    [33, 488, -14],
    [34, 441, -17],
    [38, 411, -17],
    [48, 356, -15],
    [50, 264, -20],
    [53, 177, -25],
    [52, 108, -19],
    [49, 78, -6],
    [61, 61, 25],
  ],
  [
    '坐骨神经',
    4.3,
    3.55,
    [43, 923, -31],
    [46, 887, -50],
    [47, 879, -64],
    [62, 873, -78],
    [76, 847, -76],
    [82, 797, -70],
    [86, 723, -64],
    [86, 635, -59],
    sciaticFork,
  ],
  [
    '胫神经',
    3.15,
    1.45,
    sciaticFork,
    [80, 475, -60],
    [80, 414, -56],
    [69, 350, -48],
    [66, 272, -39],
    [60, 203, -41],
    [54, 120, -46],
    [46, 73, -39],
    [48, 47, -22],
    [70, 21, 7],
    [81, 16, 45],
    [90, 14, 65],
  ],
  ['腓总神经', 2.4, 1.75, sciaticFork, [100, 496, -56], [114, 459, -49], [124, 427, -34], [116, 405, -19]],
  [
    '腓深神经',
    1.58,
    0.91,
    [116, 405, -19],
    [102, 367, -20],
    [100, 319, -7],
    [96, 250, -2],
    [87, 145, -7],
    [84, 96, 2],
    [89, 76, 23],
    [100, 57, 52],
    [105, 42, 76],
  ],
  [
    '腓浅神经',
    1.4,
    0.88,
    [116, 405, -19],
    [116, 360, -22],
    [112, 290, -18],
    [104, 212, -12],
    [95, 147, -11],
    [91, 96, -1],
    [96, 83, 8],
    [109, 65, 27],
    [122, 45, 61],
  ],
]
export function nerveTracks(female) {
  return pathways.flatMap(([name, a, b, ...knots]) =>
    [1, -1].map((side) => {
      const spline = new T.CatmullRomCurve3(knots.map(([x, y, z]) => new T.Vector3(x * side, y, z)))
      const path = spline.getSpacedPoints(Math.ceil(spline.getLength() / 3))
      return {
        name,
        side,
        path: path.map((p, i) => ({
          p: female ? femalePoint(p) : p,
          r: T.MathUtils.lerp(a, b, i / (path.length - 1)) * (female ? 0.91 : 1),
        })),
      }
    }),
  )
}

// Transport a ring along each sampled centreline, respecting its local
// radius. Keep coincident rims and use the ring itself for the end caps.
export function nerveGeometry(path) {
  const n = path.length - 1,
    sides = 10
  const curve = new T.CatmullRomCurve3(path.map((t) => t.p))
  const frames = curve.computeFrenetFrames(n, false)
  const positions = [],
    normals = [],
    indices = []
  const v = new T.Vector3()
  for (let i = 0; i <= n; i++) {
    const { p, r } = path[i]
    for (let j = 0; j < sides; j++) {
      const a = (j * Math.PI * 2) / sides
      v.copy(frames.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a))
      normals.push(...v.toArray())
      positions.push(...v.multiplyScalar(r).add(p).toArray())
      if (i === n) continue
      const x = i * sides + j,
        y = i * sides + ((j + 1) % sides)
      indices.push(x, y, x + sides, y, y + sides, x + sides)
    }
  }
  for (let j = 1; j < sides - 1; j++) {
    const last = n * sides
    indices.push(0, j + 1, j, last, last + j, last + j + 1)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geo.setIndex(indices)
  return geo
}

export const nerveNames = [...new Set(pathways.map((row) => row[0]))]
export const allNerves = [...new Set([...nerveNames, ...axialNames])]
export class NerveLayer {
  constructor(parent) {
    this.group = new T.Group()
    parent.add(this.group)
    this.cache = new Map()
    this.selected = ''
    this.material = new T.MeshMatcapMaterial({ color: 0xffca55, transparent: true })
  }
  geometries(female) {
    if (!this.cache.has(female)) {
      const tracks = [...nerveTracks(female), ...axialTracks(female)]
      this.cache.set(
        female,
        allNerves.map((name) => {
          const geometry = mergeGeometries(
            tracks.filter((t) => t.name === name).map((t) => nerveGeometry(t.path)),
          )
          geometry.name = name
          return geometry
        }),
      )
    }
    return this.cache.get(female)
  }
  show(body) {
    const { layers, mode, focus } = body.state
    this.group.visible = !!layers.nerves && !focus && mode === 0 && !body.cast
    if (!this.group.visible) return
    this.material.opacity = (layers.nerves / 100) * (body.meridianCourse ? 0.14 : 1)
    this.material.depthWrite = this.material.opacity === 1
    if (this.female !== body.female) {
      this.female = body.female
      this.group.clear()
      for (const geo of this.geometries(body.female)) {
        const mesh = new T.Mesh(geo, this.material)
        mesh.renderOrder = 1
        this.group.add(mesh)
      }
    }
    for (const mesh of this.group.children)
      mesh.visible = !this.selected || mesh.geometry.name === this.selected
  }
}
