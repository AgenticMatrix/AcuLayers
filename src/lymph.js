import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { femalePoint } from './female.js'

// Direction of each path is distal to proximal. +X is the subject's left.
// These are representative drainage territories, not a reconstruction of
// individual collecting vessels or of a patient's lymph nodes.
const cisterna = [-7, 1104, -28]
const junction = [24, 1423, 20]
const ducts = [
  [
    '胸导管',
    cisterna,
    [-8, 1160, -37],
    [-10, 1235, -47],
    [2, 1310, -53],
    [14, 1370, -35],
    [19, 1424, -14],
    [30, 1440, 6],
    junction,
  ],
  ['右淋巴导管', [-33, 1432, -3], [-31, 1426, 9], [-24, 1423, 20]],
  ['腹腔', [-78, 1140, 18], [-39, 1114, 7], cisterna],
  ['腹腔', [66, 1062, 33], [30, 1055, 4], [7, 1080, -18], cisterna],
  ['腹腔', [-47, 1000, 29], [-15, 1023, 6], [7, 1080, -18]],
]
const nodes = [...ducts.slice(2).map(([name, , p]) => [name, p])]
for (const side of [1, -1]) {
  const at = ([x, y, z]) => [x * side, y, z]
  const route = (name, ...path) => ducts.push([name, ...path.map(at)])
  const end = side === 1 ? junction : [33, 1432, -3]
  const axilla = [132, 1346, 2],
    groin = [77, 872, 43],
    neck = [31, 1472, -7]
  route('颈部', [49, 1559, -23], [43, 1515, 2], neck, end)
  route(
    '上肢',
    [265, 813, 43],
    [249, 943, 17],
    [222, 1060, -7],
    [211, 1102, -15],
    [191, 1190, -18],
    [175, 1250, -25],
    [163, 1302, -19],
    axilla,
    [89, 1395, 21],
    end,
  )
  route('胸壁', [90, 1224, 57], [116, 1283, 32], axilla)
  route(
    '下肢',
    [96, 54, 47],
    [82, 95, -1],
    [76, 180, -10],
    [83, 305, -8],
    [83, 479, -55],
    [62, 643, -8],
    groin,
    [41, 942, 8],
    [28, 1019, -21],
    [7 * -side, 1104, -28],
  )
  for (const [label, p] of [
    ['颈部', neck],
    ['上肢', axilla],
    ['下肢', groin],
    ['下肢', [83, 479, -55]],
    ['下肢', [41, 942, 8]],
  ]) {
    nodes.push(
      [label, at(p)],
      [label, at([p[0] + 4, p[1] + 10, p[2] + 2])],
      [label, at([p[0] - 4, p[1] - 9, p[2] - 1])],
    )
  }
}
export class LymphLayer {
  constructor(parent) {
    this.group = new T.Group()
    parent.add(this.group)
    this.cache = new Map()
  }
  parts(female) {
    if (this.cache.has(female)) return this.cache.get(female)
    const fit = (p) => (female ? femalePoint(new T.Vector3(...p)) : new T.Vector3(...p))
    const parts = []
    for (const [name, ...path] of ducts) {
      const curve = new T.CatmullRomCurve3(path.map(fit))
      const geo = new T.TubeGeometry(
        curve,
        Math.ceil(curve.getLength() / 4),
        name.endsWith('管') ? 2.3 : 1.4,
        8,
      )
      parts.push({ kind: 'lymph', id: name, geo, curve })
    }
    for (const id of new Set(nodes.map((n) => n[0]))) {
      const geo = mergeGeometries(
        nodes
          .filter((n) => n[0] === id)
          .map(([, p]) => new T.SphereGeometry(1, 14, 12).scale(4, 5.5, 3).translate(...fit(p).toArray())),
      )
      parts.push({ kind: 'lymph', id, geo, nodes: true })
    }
    this.cache.set(female, parts)
    return parts
  }
  show(body) {
    const { layers, mode, focus } = body.state
    this.group.visible = !!layers.lymph && !mode && !focus && !body.cast
    if (!this.group.visible) return
    if (this.female !== body.female) {
      this.female = body.female
      this.group.children.forEach((m) => m.material.dispose())
      this.group.clear()
      for (const { geo, nodes } of this.parts(body.female)) {
        this.group.add(
          new T.Mesh(
            geo,
            new T.MeshMatcapMaterial({ color: nodes ? 0xb4ef84 : 0x30e6bb, transparent: true }),
          ),
        )
      }
    }
    for (const m of this.group.children) {
      m.material.opacity = (layers.lymph / 100) * (body.meridianCourse ? 0.14 : 1)
      m.material.depthWrite = m.material.opacity === 1
    }
  }
}
