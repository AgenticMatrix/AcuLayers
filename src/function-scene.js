import * as T from 'three'

// Teaching space, with a unit of animation per phase. Every pose can be
// evaluated independently so dragging the time cursor works in both directions.
const red = 0xd43852,
  rose = 0xf58b82,
  peach = 0xffbe9b,
  berry = 0x98395c
const blue = 0x509bdf,
  teal = 0x43d9c7,
  mint = 0x99f6d7,
  gold = 0xffc351
const violet = 0x9385de,
  purple = 0x59427f,
  cream = 0xffe4ad,
  cyan = 0x72e5ff
const { sin, cos, PI, exp } = Math,
  turn = 2 * PI
const ramp = T.MathUtils.smoothstep
const wave = (t) => ramp(t, 0.7, 1.85) - ramp(t, 2.04, 3)
const repeat = (n, fn) => Array.from({ length: n }, (_, i) => fn(i, i / n))
const sides = [-1, 1]

// Continuous longitudinal section with a rounded lip on both cut edges.
// Adjacent slices share vertices, even where the travelling contraction is steep.
function tubeSection(group, color, edge, radiusAt) {
  const steps = 96,
    arcs = 24
  const section = []
  for (let j = 0; j <= arcs; j++) section.push([(PI * j) / arcs, -2.5, 0])
  for (let j = 1; j < 6; j++) section.push([PI, -2.5 * cos((j * PI) / 6), 2.5 * sin((j * PI) / 6)])
  for (let j = arcs; j >= 0; j--) section.push([(PI * j) / arcs, 2.5, 0])
  for (let j = 1; j < 6; j++) section.push([0, 2.5 * cos((j * PI) / 6), 2.5 * sin((j * PI) / 6)])
  const count = section.length
  const geometry = new T.BufferGeometry()
  const points = new T.BufferAttribute(new Float32Array((steps + 1) * count * 3), 3)
  const colors = new T.BufferAttribute(new Float32Array(points.array.length), 3)
  const ids = []
  const base = new T.Color(color),
    rim = new T.Color(edge)
  for (let i = 0; i <= steps; i++) {
    const row = i * count
    section.forEach(([, , lip], j) => {
      const shade = lip ? rim : base
      const factor = 0.89 + 0.11 * cos(i * 1.8)
      colors.setXYZ(row + j, shade.r * factor, shade.g * factor, shade.b * factor)
      if (i === steps) return
      const a = row + j,
        b = row + ((j + 1) % count)
      ids.push(a, b, a + count, b, b + count, a + count)
    })
  }
  geometry.setIndex(ids)
  geometry.setAttribute('position', points)
  geometry.setAttribute('color', colors)
  group.add(
    new T.Mesh(geometry, new T.MeshPhongMaterial({ vertexColors: true, side: T.DoubleSide, shininess: 16 })),
  )
  return (t) => {
    for (let i = 0; i <= steps; i++) {
      const x = -83 + (i * 166) / steps
      const radius = radiusAt(x, t)
      for (let j = 0; j < count; j++) {
        const [angle, w, lip] = section[j]
        points.setXYZ(i * count + j, x, (radius + w) * cos(angle), lip - (radius + w) * sin(angle))
      }
    }
    points.needsUpdate = true
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
  }
}

export function buildFunction(id) {
  const group = new T.Group(),
    motions = [],
    materials = new Map()
  const sphere = new T.SphereGeometry(1, 20, 14)
  function add(parent, obj, x, y, z) {
    obj.position.set(x, y, z)
    parent.add(obj)
    return obj
  }
  const cluster = (x = 0, y = 0, z = 0, parent = group) => add(parent, new T.Group(), x, y, z)
  function material(color) {
    if (!materials.has(color))
      materials.set(
        color,
        new T.MeshPhongMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.13,
          specular: 0x4b3b47,
          shininess: 32,
        }),
      )
    return materials.get(color)
  }
  function dot(color, x, y, z, rx, ry = rx, rz = rx, parent = group) {
    const m = add(parent, new T.Mesh(sphere, material(color)), x, y, z)
    m.scale.set(rx, ry, rz)
    return m
  }
  function cell(color, x, y, z, a, b = a, parent = group) {
    const c = cluster(x, y, z, parent)
    dot(color, 0, 0, 0, a, b, a * 0.8, c)
    dot(color === violet ? purple : berry, 0, -b * 0.18, a * 0.69, a * 0.48, b * 0.39, a * 0.28, c)
    return c
  }
  const curve = (points) => new T.CatmullRomCurve3(points.map(([x, y, z = 0]) => new T.Vector3(x, y, z)))
  function tube(color, points, radius, parent = group) {
    const g = new T.TubeGeometry(curve(points), Math.max(6, points.length * 4), radius, 10)
    const m = new T.Mesh(g, material(color))
    parent.add(m)
    return m
  }
  function ring(color, x, y, z, r, thickness, parent = group, arc = turn) {
    return add(parent, new T.Mesh(new T.TorusGeometry(r, thickness, 12, 72, arc), material(color)), x, y, z)
  }
  function flow(color, points, start, end, count = 5, radius = 1.8, spread = 0.34) {
    const track = curve(points)
    const dots = repeat(count, () => dot(color, 0, 0, 0, radius))
    motions.push((t) =>
      dots.forEach((m, i) => {
        const u = (t - start - (spread * i) / count) / (end - start - spread)
        m.visible = u > 0 && u < 1
        if (!m.visible) return
        track.getPointAt(u, m.position)
        m.scale.setScalar(radius * Math.min(1, u * 10, (1 - u) * 10))
      }),
    )
  }
  function pulse(obj, start, end, amplitude = 0.22) {
    const scale = obj.scale.clone()
    motions.push((t) =>
      obj.scale
        .copy(scale)
        .multiplyScalar(1 + amplitude * sin(PI * T.MathUtils.clamp((t - start) / (end - start), 0, 1))),
    )
  }
  function blood(y, color = red) {
    const path = [
      [-84, y, 0],
      [-42, y - 2, 0],
      [21, y + 1, 0],
      [84, y, 0],
    ]
    tube(color, path, 6)
    flow(
      rose,
      path.map(([x, v]) => [x, v, 6]),
      0,
      3,
      13,
      2.6,
      1.65,
    )
  }
  const legend = []
  function key(...entries) {
    for (const [color, name] of entries)
      legend.push({ color: '#' + color.toString(16).padStart(6, '0'), name })
  }
  switch (id) {
    case 'heart':
    case 'muscle':
    case 'diaphragm': {
      key([rose, '细肌丝'], [violet, '粗肌丝'], [gold, '钙离子'])
      const y0 = id === 'heart' ? 0 : -9,
        unit = cluster(0, y0)
      for (const s of sides) {
        const end = cluster(s * 73, 0, 0, unit)
        motions.push((t) => (end.position.x = s * (73 - 18 * wave(t))))
        tube(
          teal,
          [
            [0, -37],
            [0, 37],
          ],
          2.8,
          end,
        )
        repeat(4, (i) => {
          const y = i * 22 - 33
          tube(
            rose,
            [
              [0, y],
              [-s * 50, y],
            ],
            1.6,
            end,
          )
          repeat(17, (j) => dot(j % 2 ? rose : peach, -s * j * 3.1, y + sin(j * 2), cos(j * 2), 2, 2, 2, end))
          flow(
            gold,
            [
              [s * (35 + i * 10), 49 + y0, 4],
              [s * 46, y + y0 + 6, 5],
              [s * 27, y + y0 + 3, 4],
            ],
            0.04 + i * 0.08,
            1.36,
            4,
            1.65,
          )
          flow(
            gold,
            [
              [s * 27, y + y0 + 3, 4],
              [s * 40, y + y0 + 6, 4],
              [s * (48 + i * 6), 48 + y0, 4],
            ],
            2,
            3,
            3,
            1.5,
          )
        })
      }
      for (const y of [-22, 0, 22]) {
        tube(
          violet,
          [
            [-39, y],
            [39, y],
          ],
          3.7,
          unit,
        )
        for (const s of sides)
          for (const sign of sides)
            repeat(6, (i) => {
              const head = cluster(s * (12 + i * 5.1), y, 1, unit)
              tube(
                violet,
                [
                  [0, 0],
                  [0, sign * 5],
                  [s * 1.7, sign * 7.8],
                ],
                1.05,
                head,
              )
              dot(0xb6a4ff, s * 1.9, sign * 8, 0, 1.95, 1.32, 1.58, head)
              motions.push(
                (t) => (head.rotation.z = s * sign * wave(t) * (0.35 - 0.32 * sin(t * turn * 4 + i * 0.4))),
              )
            })
      }
      if (id === 'diaphragm')
        repeat(13, (i) => {
          const x = (i - 6) * 11,
            m = dot(red, x, 0, -4, 8, 4, 5)
          motions.push((t) => (m.position.y = 34 + (1 - (x / 72) ** 2) * (17 - 14 * wave(t))))
        })
      if (id === 'muscle') {
        tube(
          cream,
          [
            [-85, 51],
            [-47, 49],
            [-26, 42],
            [0, 40],
          ],
          3,
        )
        cell(gold, 0, 39, 0, 10, 5)
        flow(
          cyan,
          [
            [-85, 51, 3],
            [-47, 49, 3],
            [0, 40, 5],
            [0, 26, 4],
          ],
          0,
          1,
          4,
          2,
        )
      }
      break
    }
    case 'brain':
    case 'hindbrain': {
      const inhibitory = id === 'hindbrain',
        color = inhibitory ? teal : violet
      key([color, '轴突末梢'], [gold, inhibitory ? 'GABA' : '神经递质'], [cyan, '突触后受体'])
      tube(
        color,
        [
          [-15, 57],
          [0, 40],
          [0, 22],
        ],
        12,
      )
      dot(color, 0, 25, -5, 49, 25, 16)
      dot(color, 0, 12, 0, 50, 14, 13)
      flow(
        cream,
        [
          [-15, 58, 14],
          [0, 37, 15],
          [0, 18, 17],
        ],
        0,
        1,
        5,
        2.8,
      )
      for (const s of sides) {
        tube(
          rose,
          [
            [0, -35],
            [s * 46, -35],
            [s * 67, -26],
            [s * 82, -12],
          ],
          7,
        )
        if (inhibitory)
          tube(
            color,
            [
              [0, 40, -4],
              [s * 32, 47, -5],
              [s * 57, 53, -6],
            ],
            3,
          )
      }
      dot(rose, 0, -38, -4, 60, 17, 14)
      repeat(7, (i) => {
        const x = (i - 3) * 11,
          start = 0.52 + (i % 3) * 0.12
        const vesicle = cluster(x, 0, 16)
        ring(peach, 0, 0, 0, 4.45, 1, vesicle)
        repeat(5, (_, u) => dot(gold, 2.5 * cos(u * turn), 2.5 * sin(u * turn), 0.4, 1.1, 1.1, 1.1, vesicle))
        motions.push((t) => {
          vesicle.position.y =
            16 + 3 * sin(i) - (13 + 3 * sin(i)) * (ramp(t, start, start + 0.56) - ramp(t, 2.57, 2.65))
          vesicle.scale.setScalar(1 - ramp(t, start + 0.55, start + 0.81) + ramp(t, 2.65, 3))
        })
        flow(
          gold,
          [
            [x, 2, 15],
            [x + sin(i) * 4, -8, 13],
            [x, -18, 11],
          ],
          start + 0.55,
          2.38,
          3,
          1.5,
        )
        const receptor = cluster(x, -24, 11)
        tube(
          cyan,
          [
            [-3, 7],
            [-2, 1],
            [0, -2],
            [2, 1],
            [3, 7],
          ],
          1.55,
          receptor,
        )
        pulse(receptor, 2, 3, 0.48)
        flow(
          inhibitory ? blue : cream,
          [
            [x, -20, 12],
            [x, -29, 14],
            [x * 1.4, -41, 14],
          ],
          2.05,
          3,
          2,
          1.8,
        )
      })
      break
    }
    case 'spinal': {
      key([teal, '感觉神经元'], [gold, '运动神经元'], [red, '肌纤维'])
      dot(violet, 38, 0, -13, 39, 50, 10)
      for (const s of sides) dot(purple, 38 + s * 14, 0, -4, 10, 34, 5).rotation.z = -s * 0.24
      dot(purple, 38, 0, -4, 20, 7, 4)
      repeat(5, (i) => {
        const m = dot(red, -66 + i * 4, 0, -2 + i, 6, 42, 5)
        motions.push((t) => (m.scale.y = 40 - 9 * sin(PI * ramp(t, 2.4, 3))))
      })
      const sensory = [
        [-56, 14],
        [-44, 32],
        [-16, 32],
        [18, 23],
        [29, 6],
        [30, -9],
      ]
      const motor = [
        [30, -13],
        [12, -27],
        [-12, -29],
        [-42, -26],
        [-53, -16],
      ]
      tube(teal, sensory, 2.4)
      cell(teal, -16, 32, 0, 9)
      tube(gold, motor, 2.7)
      pulse(cell(gold, 30, -15, 0, 9), 1.35, 2.23, 0.45)
      flow(
        cream,
        sensory.map(([x, y]) => [x, y, 8]),
        0,
        1.66,
        5,
        2.3,
      )
      flow(
        cream,
        motor.map(([x, y]) => [x, y, 8]),
        1.65,
        2.9,
        5,
        2.3,
      )
      break
    }
    case 'eyes': {
      key([gold, '入射光'], [violet, '视杆细胞'], [teal, 'ON 型双极细胞'])
      for (const y of [-27, 0, 27]) {
        tube(
          violet,
          [
            [-70, y],
            [7, y],
            [21, y],
          ],
          5,
        )
        repeat(13, (i) => dot(violet, -70 + i * 2.6, y, 0, 1.28, 9, 9))
        cell(violet, -17, y, 0, 13, 10)
        dot(violet, 15, y, 0, 7)
        flow(
          gold,
          [
            [81, y, 11],
            [0, y, 11],
            [-48, y, 11],
          ],
          0,
          1.12,
          5,
          2.1,
        )
        flow(
          cyan,
          [
            [-52, y, 12],
            [-18, y, 12],
            [15, y, 9],
          ],
          1,
          2,
          4,
          2,
        )
        flow(
          rose,
          [
            [20, y, 0],
            [26, y, 0],
          ],
          0,
          1.88,
          7,
          1.2,
          1.45,
        )
        tube(
          teal,
          [
            [27, y],
            [35, y * 0.5],
            [53, 0],
          ],
          2.5,
        )
        flow(
          cream,
          [
            [27, y, 3],
            [35, y * 0.5, 4],
            [53, 0, 11],
            [83, 0, 5],
          ],
          2,
          3,
          3,
          1.6,
        )
      }
      tube(
        teal,
        [
          [50, 0],
          [84, 0],
        ],
        4,
      )
      pulse(cell(teal, 53, 0, 0, 11, 17), 2, 3)
      break
    }
    case 'tongue': {
      key([gold, '甜味分子'], [teal, '味细胞'], [violet, '感觉神经'])
      for (const s of sides) {
        repeat(4, (i) => cell(rose, s * (38 + i * 12), 0, -6, 8, 36 + 3 * sin(i)))
        tube(
          violet,
          [
            [s * 54, -52],
            [s * 21, -39],
            [s * 10, -24],
          ],
          3,
        )
        flow(
          cream,
          [
            [s * 10, -22, 5],
            [s * 21, -39, 5],
            [s * 54, -52, 5],
          ],
          2,
          3,
        )
      }
      repeat(7, (i) => {
        const x = (i - 3) * 8
        const c = cell(i % 2 ? mint : teal, x, 0, 0, 6, 33)
        c.rotation.z = x * 0.015
        tube(
          teal,
          [
            [x * 0.58, 26],
            [x * 0.32, 37],
            [x * 0.37, 43],
          ],
          1.15,
        )
        flow(
          gold,
          [
            [x * 1.3, 56, 4],
            [x * 0.48, 45, 4],
            [x * 0.3, 37, 4],
          ],
          0,
          1.1,
          3,
          1.6,
        )
        pulse(c, 1, 2)
        flow(
          cyan,
          [
            [x, 12, 7],
            [x, -8, 7],
            [x * 0.52, -29, 7],
          ],
          1.1,
          2.22,
        )
      })
      break
    }
    case 'kidney': {
      key([red, '肾小球毛细血管'], [peach, '肾小囊'], [cyan, '滤液'])
      ring(peach, -9, 0, -8, 44, 4.5, group, turn - 0.63).rotation.z = 0.315
      for (const s of sides) {
        tube(
          peach,
          [
            [32, s * 14, -7],
            [47, s * 12, -6],
            [68, s * 16, -6],
            [85, s * 13, -7],
          ],
          4,
        )
        tube(
          red,
          [
            [-88, s * 10],
            [-61, s * 10],
            [-39, s * 7],
            [-23, s * 12],
          ],
          s === 1 ? 7 : 5,
        )
      }
      const tuft = repeat(63, (_, u) => {
        const a = u * turn,
          r = 23 + 8 * cos(7 * a)
        return [-9 + r * cos(a), r * sin(a), 4 + 8 * sin(7 * a)]
      })
      tube(red, [...tuft, tuft[0]], 5)
      tube(
        berry,
        repeat(38, (_, u) => [-9 + 16 * cos(u * turn * 3), 21 * sin(u * turn * 2), -3]),
        5,
      )
      flow(
        rose,
        [
          [-87, 10, 7],
          [-56, 10, 7],
          [-32, 7, 7],
          [-14, 28, 9],
        ],
        0,
        1.44,
        7,
        2.6,
        0.68,
      )
      flow(
        rose,
        [
          [-7, -18, 10],
          [-30, -8, 11],
          [-61, -10, 6],
          [-87, -10, 6],
        ],
        1.6,
        3,
        6,
        2.6,
        0.65,
      )
      repeat(13, (_, u) => {
        const a = (u - 0.5) * 5
        flow(
          cyan,
          [
            [27 * cos(a) - 9, 27 * sin(a), 14],
            [37 * cos(a) - 9, 37 * sin(a), 8],
            [39 * cos(a * 0.52) - 9, 39 * sin(a * 0.52), 6],
            [34, 0, 5],
          ],
          0.93 + 0.13 * sin(a),
          2.41,
          3,
          1.48,
        )
      })
      flow(
        cyan,
        [
          [31, 0, 5],
          [50, -1, 5],
          [68, 4, 5],
          [85, 0, 5],
        ],
        2,
        3,
        7,
        2.25,
        0.54,
      )
      break
    }
    case 'liver': {
      key([red, '肝血窦'], [blue, '中央静脉'], [gold, '胆小管'])
      const lobule = cluster()
      lobule.scale.set(1.22, 0.93, 1)
      repeat(6, (_, u) => {
        const a = u * turn,
          sector = cluster(0, 0, 0, lobule)
        sector.rotation.z = a
        for (const s of sides)
          repeat(4, (i) => {
            const x = 16 + i * 9
            pulse(cell(i % 2 ? rose : peach, x, s * x * 0.29, 0, 5, x * 0.18, sector), 1, 2, 0.16)
          })
        tube(
          red,
          [
            [7, 0, 2],
            [24, 1, 2],
            [50, 0, 2],
          ],
          3,
          sector,
        )
        tube(
          gold,
          [
            [11, 6, 5],
            [25, 14, 6],
            [42, 24, 6],
          ],
          1.15,
          sector,
        )
        dot(red, 52, -4, 1, 4, 4, 4, sector)
        dot(blue, 53, 4, 1, 5, 5, 5, sector)
        const pos = (x, y) => [(x * cos(a) - y * sin(a)) * 1.22, (x * sin(a) + y * cos(a)) * 0.93, 8]
        for (const s of sides)
          flow(s === 1 ? cyan : cream, [pos(55, s * 5), pos(45, 0), pos(10, 0)], 0, 1.66, 4, 1.45, 0.7)
        flow(mint, [pos(36, 0), pos(32, 4), pos(32, 10)], 1, 2, 3, 1.35)
        flow(cream, [pos(12, 6), pos(25, 14), pos(44, 25)], 2, 3, 4, 1.65)
      })
      ring(blue, 0, 0, 4, 8, 3, lobule)
      dot(0x234995, 0, 0, 2, 8)
      break
    }
    case 'stomach':
    case 'colon':
    case 'gall': {
      const gastric = id === 'stomach',
        bile = id === 'gall'
      if (gastric) key([rose, '壁细胞'], [violet, '主细胞'], [gold, '胃酸分泌'])
      else if (bile) key([teal, '胆汁'], [peach, '胆囊上皮'], [cyan, '水分'])
      else key([rose, '结肠上皮'], [gold, '钠离子'], [cyan, '水分'])
      blood(-44)
      for (const x of [-54, 0, 54]) {
        for (const s of sides) {
          repeat(8, (i) => {
            const y = 23 - i * 7.7
            const dx = bile ? 13 + 7 * sin(i * 0.7) : i < 2 ? 18 - i * 5 : 11
            const color = gastric && i > 4 ? violet : bile || i < 2 ? peach : rose
            const c = cell(color, x + s * dx, y, 0, 6.85, 5.3)
            if (gastric && i >= 2 && i < 5) {
              pulse(c, 0, 1, 0.3)
              flow(
                gold,
                [
                  [x + s * dx, y, 7],
                  [x + 2 * s, y, 6],
                  [x + s * 2, 22, 5],
                  [x + s * 17, 43, 4],
                ],
                1 + (i - 2) * 0.15,
                2.5,
                3,
                1.42,
              )
            }
          })
          if (gastric) {
            flow(
              mint,
              [
                [x + s * 10, -26, 7],
                [x + s * 2, -21, 5],
                [x + 2 * s, 21, 5],
                [x + s * 6, 42, 5],
              ],
              1.7,
              2.95,
              5,
              1.78,
              0.52,
            )
            repeat(4, (i) => {
              const m = dot(cream, x + s * (3 + i * 4), 43, 1, 2.6)
              motions.push((t) => {
                m.position.x = x + s * (3 + i * 4 + i * 3 * ramp(t, 2.28, 3))
                m.position.y = 42 + sin(i * 1.4) * 7 * ramp(t, 2.28, 3)
              })
            })
          } else
            for (const [color, start] of [
              [gold, 0.76],
              [cyan, bile ? 1.25 : 1.78],
            ])
              flow(
                color,
                [
                  [x + s * 3, 41, 7],
                  [x + s * 4, 10, 8],
                  [x + s * 20, -1, 9],
                  [x + s * 23, -42, 7],
                ],
                start,
                start + 1.2,
                6,
                1.75,
                0.52,
              )
        }
        cell(gastric ? violet : rose, x, -32, 0, 7, 5)
        if (!gastric)
          repeat(9, (i) => {
            const m = dot(bile ? teal : cream, x + (i - 4) * 5.8, 37 + sin(i * 5) * 3, 0, 2.8)
            motions.push(
              (t) => (m.position.y = 41 + sin(i * 5) * 4 - 11 * ramp(t, 1.3, 3) + 3 * sin(t * 4 + i)),
            )
          })
      }
      break
    }
    case 'bowel': {
      key([peach, '绒毛上皮'], [red, '毛细血管'], [teal, '中央乳糜管'])
      for (const x of [-55, 0, 55]) {
        const r = x ? 18 : 23
        const edge = [
          [-r, -42],
          [-r, 4],
          [-r * 0.73, 25],
          [0, 34],
          [r * 0.73, 25],
          [r, 4],
          [r, -42],
        ]
        const surface = curve(edge)
        repeat(28, (_, u) => {
          const p = surface.getPointAt(u)
          const m = cell(peach, x + p.x, p.y, 0, 4.9, 3.7)
          m.rotation.z = Math.atan2(-surface.getTangentAt(u).x, surface.getTangentAt(u).y)
          for (const y of [-2, 0, 2])
            tube(
              cream,
              [
                [-3, y],
                [-8, y],
              ],
              0.66,
              m,
            )
        })
        tube(
          red,
          edge.map(([a, b]) => [x + a * 0.57, b * 0.78 - 7, 0]),
          2.8,
        )
        tube(
          teal,
          [
            [x, 8],
            [x, -16],
            [x, -48],
          ],
          4,
        )
        dot(teal, x, 8, 0, 4)
        flow(
          gold,
          [
            [x - 21, 52, 5],
            [x - 12, 35, 6],
            [x - 11, 13, 7],
            [x - r * 0.57, -2, 4],
            [x - r * 0.57, -40, 4],
          ],
          0,
          3,
          7,
          1.9,
          0.84,
        )
        flow(
          mint,
          [
            [x + 19, 52, 6],
            [x + 9, 37, 6],
            [x + 7, 20, 7],
            [x, 7, 5],
            [x, -48, 5],
          ],
          0.18,
          3,
          5,
          2.25,
          0.82,
        )
      }
      break
    }
    case 'trachea': {
      key([rose, '纤毛细胞'], [teal, '黏液层'], [gold, '吸入颗粒'])
      repeat(15, (i) => {
        const x = (i - 7) * 10.8
        cell(i % 5 === 1 ? violet : rose, x, -22, 0, 6.1, 20)
        repeat(6, (j) => {
          const c = cluster(x + (j - 2.5) * 1.66, -4, sin(j) * 2)
          tube(
            peach,
            [
              [0, 0],
              [0, 11],
              [2, 17],
            ],
            0.72,
            c,
          )
          motions.push((t) => (c.rotation.z = -0.19 + 0.41 * sin(15 * t - i * 0.65 - j * 0.08)))
        })
      })
      tube(
        teal,
        [
          [-82, 15],
          [-44, 16],
          [0, 14],
          [43, 16],
          [82, 15],
        ],
        4,
      )
      repeat(13, (i) => {
        const dust = dot(i % 2 ? gold : cream, 0, 0, 5, 1.8 + (i % 3) * 0.58)
        motions.push((t) => {
          dust.position.x = (i - 6) * 7 - 29 + 61 * ramp(t, 0.74, 3)
          dust.position.y =
            18 + (25 + 8 * sin(i)) * (1 - ramp(t, 0, 0.7 + 0.3 * cos(i))) + 1.4 * sin(i + t * 6)
        })
      })
      break
    }
    case 'food':
    case 'ureter':
    case 'aorta':
    case 'cava': {
      const artery = id === 'aorta',
        vein = id === 'cava',
        vessel = artery || vein
      const color = vein ? blue : artery ? red : id === 'food' ? rose : peach
      const radius = vein ? 24 : artery ? 26 : 18
      const center = (t) => -67 + (134 * t) / 3
      if (vessel)
        key(
          [color, vein ? '外周静脉' : '动脉壁'],
          [rose, '血细胞'],
          [vein ? mint : gold, vein ? '静脉瓣' : '弹性层'],
        )
      else {
        const fluid = id === 'food' ? cream : gold
        key([color, '环形肌'], [fluid, id === 'food' ? '食团' : '尿液团'])
        const m = dot(fluid, 0, 0, 2, 21, 15, 14)
        motions.push((t) => (m.position.x = center(t)))
      }
      const compression = (t) => ramp(t, 0.85, 1.75) - ramp(t, 2.54, 3)
      motions.push(
        tubeSection(group, color, artery ? gold : vein ? cyan : rose, (x, t) => {
          if (artery) return radius * (1 + 0.28 * wave(t - x * 0.002))
          if (vein) return radius * (1 - 0.48 * compression(t) * exp(-((x / 34) ** 2)))
          const d = x - center(t)
          return radius * (0.75 + 0.43 * exp(-((d / 16) ** 2)) - 0.5 * exp(-(((d + 24) / 12) ** 2)))
        }),
      )
      if (vessel)
        repeat(12, (i) => {
          const m = dot(rose, 0, 0, 3, 5, 3.6, 1.9)
          motions.push((t) => {
            m.position.x = vein
              ? -82 + (i % 4) * 8 + Math.floor(i / 4) * 5 + 65 * ramp(t, 0, 0.95) + 86 * ramp(t, 1.36, 2.84)
              : 159 * ((i / 12 + (t + wave(t) * 0.22) / 3) % 1) - 79.5
            m.position.y = 7 * sin(i * 3.5 + t * 2)
            m.rotation.z = sin(i * 1.6 + t * 4) * 0.5
          })
        })
      if (vein)
        for (const s of sides) {
          const muscle = dot(red, 0, s * 36, 0, 40, 9, 9)
          motions.push((t) => (muscle.position.y = s * (36 - 12 * compression(t))))
          for (const x of [-52, 52]) {
            const valve = cluster(x, s * 22, 6)
            tube(
              mint,
              [
                [0, 0],
                [8, -s * 5],
                [13, -s * 19],
              ],
              1.72,
              valve,
            )
            motions.push((t) => (valve.rotation.z = s * (x > 0 ? compression(t) : 1 - compression(t)) * 0.75))
          }
        }
      break
    }
    case 'bladder': {
      key([rose, '逼尿肌'], [gold, '尿液'], [teal, '膀胱出口'])
      const wall = cluster(0, -24)
      ring(rose, 0, 29, 0, 29, 5, wall)
      ring(peach, 0, 29, 1, 25, 2, wall)
      dot(gold, 0, 29, -2, 24, 24, 10, wall)
      motions.push((t) => wall.scale.set(1.05 + wave(t + 0.46) * 0.55, 0.72 + wave(t + 0.46) * 0.53, 1))
      for (const s of sides) {
        tube(
          peach,
          [
            [s * 71, 47],
            [s * 54, 12],
            [s * 23, -9],
          ],
          3,
        )
        flow(
          gold,
          [
            [s * 71, 47, 4],
            [s * 54, 12, 4],
            [s * 23, -9, 4],
          ],
          0,
          1.37,
          5,
        )
        const exit = tube(
          teal,
          [
            [s * 4, -23],
            [s * 2, -35],
            [s * 4, -54],
          ],
          2.8,
        )
        motions.push((t) => (exit.position.x = s * 5 * (ramp(t, 1.3, 1.9) - ramp(t, 2.8, 3))))
      }
      flow(
        gold,
        [
          [0, -18, 4],
          [0, -40, 4],
          [0, -55, 4],
        ],
        1.6,
        3,
        10,
        2.4,
        0.92,
      )
      break
    }
    case 'pancreas':
    case 'pituitary':
    case 'adrenal': {
      const islet = id === 'pancreas',
        portal = id === 'pituitary'
      key(
        [gold, islet ? '葡萄糖' : portal ? '释放激素' : '交感神经'],
        [teal, islet ? 'β 细胞' : portal ? '前叶细胞' : '嗜铬细胞'],
        [mint, islet ? '胰岛素' : portal ? '促甲状腺激素' : '儿茶酚胺'],
      )
      blood(-36)
      if (islet || portal) blood(42, portal ? blue : red)
      else {
        tube(
          gold,
          [
            [-71, 53],
            [-47, 39],
            [0, 42],
            [59, 37],
          ],
          3,
        )
        flow(
          cream,
          [
            [-71, 53, 4],
            [-47, 39, 4],
            [0, 42, 4],
            [59, 37, 4],
          ],
          0,
          1,
        )
      }
      if (islet) repeat(15, (_, u) => cell(violet, 66 * cos(turn * u), 25 * sin(turn * u), -12, 10, 9))
      for (const x of [-44, -22, 0, 22, 44]) {
        const y = cos(x) * 4
        if (!islet && !portal)
          tube(
            gold,
            [
              [x, 40],
              [x + 3, 31],
              [x, 22],
            ],
            2.3,
          )
        const c = cell(teal, x, y, 0, 12, portal ? 17 : 19)
        pulse(c, 1, 2, 0.15)
        flow(
          gold,
          [
            [x, islet || portal ? 42 : 26, 8],
            [x + 4, 24, 10],
            [x, 8, 11],
          ],
          islet || portal ? 0 : 0.64,
          1.5,
          4,
        )
        repeat(3, (i) => {
          const vesicle = ring(peach, x + 5 * (i - 1), 0, 12, 1.85, 0.72)
          motions.push((t) => {
            vesicle.position.y = y + 7 - 24 * ramp(t, 0.87 + 0.15 * i, 1.95)
            vesicle.visible = t < 2
          })
        })
        flow(
          mint,
          [
            [x, y - 17, 10],
            [x + 3, -29, 8],
            [x + 10, -36, 8],
            [x + 35, -36, 8],
          ],
          1.82,
          3,
          5,
          1.8,
          0.52,
        )
      }
      break
    }
    case 'thyroid':
    case 'prostate': {
      const gland = id === 'thyroid'
      if (gland) {
        key([gold, '胶质'], [rose, '滤泡细胞'], [teal, '甲状腺激素'])
        blood(-44)
      } else {
        key([violet, '分泌上皮'], [mint, '前列腺液'], [peach, '导管'])
        tube(
          peach,
          [
            [0, -4],
            [0, -22],
            [0, -53],
          ],
          6,
        )
        for (const s of sides)
          tube(
            peach,
            [
              [s * 52, -10],
              [s * 32, -28],
              [0, -32],
            ],
            4,
          )
        flow(
          mint,
          [
            [0, -25, 8],
            [0, -53, 8],
          ],
          2.03,
          3,
          6,
        )
      }
      for (const x of [-52, 0, 52]) {
        const y = x ? 3 : 18
        const follicle = cluster(x, y)
        repeat(14, (_, u) => {
          const a = u * turn
          const m = cell(gland ? rose : violet, 20 * cos(a), 20 * sin(a), 0, 5.2, 7, follicle)
          m.rotation.z = a - PI / 2
          if (gland) {
            pulse(m, 1, 2)
            flow(
              gold,
              [
                [x, y, 8],
                [x + 20 * cos(a), y + 20 * sin(a), 8],
              ],
              0.9,
              1.92,
              2,
              1.45,
            )
          } else
            flow(
              mint,
              [
                [x + 20 * cos(a), y + 20 * sin(a), 8],
                [x, y, 8],
              ],
              0.04,
              1.1,
              2,
              1.45,
            )
        })
        if (gland) {
          const pool = dot(gold, x, y, 0, 15)
          motions.push((t) => pool.scale.setScalar(14 + 1.6 * sin((PI * t) / 1.5)))
          flow(
            teal,
            [
              [x, y - 20, 9],
              [x + 3, -32, 9],
              [x + 22, -44, 9],
            ],
            1.87,
            3,
            5,
          )
        } else {
          motions.push((t) => follicle.scale.setScalar(1 - 0.17 * wave(t - 0.43)))
          flow(
            mint,
            [
              [x, y, 8],
              [x, -10, 8],
              [x * 0.55, -28, 8],
              [0, -31, 8],
            ],
            0.84,
            2.34,
            6,
          )
        }
      }
      break
    }
    case 'spleen': {
      key([red, '红细胞'], [violet, '脾窦内皮'], [teal, '巨噬细胞'])
      repeat(6, (i) => {
        const y = 18 * i - 45
        cell(violet, 7, y, 0, 7, 7.25)
        tube(
          rose,
          [
            [1, y, -7],
            [-37, y + cos(i) * 10, -8],
            [-75, y, -12],
          ],
          1.1,
        )
      })
      for (const y of [0, 18, 36, -36]) {
        const m = dot(red, 0, y, 3, 8, 6, 2.6)
        motions.push((t) => {
          const x = -72 + 147 * ramp(t, 0, 3)
          m.position.x = x
          const k = exp(-(((x - 7) / 14) ** 2))
          m.scale.set(8 + k * 4, 6 - k * 4.7, 2.6)
        })
      }
      const old = dot(berry, 0, -18, 4, 8, 7, 4)
      const cleaner = cell(teal, -35, -20, 1, 14, 12)
      motions.push((t) => {
        old.position.x = -69 + 61 * ramp(t, 0, 1.43)
        old.scale.setScalar(7 * (1 - ramp(t, 2.26, 2.85)))
        cleaner.position.x = -30 + 20 * ramp(t, 2, 2.75)
      })
      break
    }
    case 'thymus': {
      key([teal, '发育中 T 细胞'], [violet, '皮质上皮细胞'], [peach, '髓质上皮细胞'])
      for (const s of sides)
        repeat(6, (i) => {
          const c = cell(i < 3 ? violet : peach, -68 + i * 26, s * (30 + 4 * sin(i)), 0, 14, 11)
          for (const d of sides)
            tube(
              i < 3 ? violet : peach,
              [
                [0, 0],
                [d * 6, -s * 8],
                [d * 11, -s * 15],
              ],
              2,
              c,
            )
        })
      repeat(6, (i) => {
        const c = cell(teal, 0, 0, 8, 6)
        motions.push((t) => {
          const stop = i === 2 ? 1.43 : i === 4 ? 2.24 : 4
          const u = Math.min(t - 0.075 * i, stop)
          c.position.set(-72 + 58 * u, 11 * sin(5 * u + i), 7)
          c.scale.setScalar(ramp(u, -0.14, 0.1) * (1 - ramp(t - 0.075 * i, stop, stop + 0.33)))
        })
      })
      break
    }
    case 'uterus': {
      key([rose, '功能层'], [red, '基底层'], [gold, '腺体分泌物'])
      tube(
        red,
        [
          [-78, -38],
          [0, -40],
          [78, -38],
        ],
        8,
      )
      const layer = cluster(0, -32)
      repeat(16, (i) => {
        const x = -75 + i * 10
        repeat(6, (j) => cell(rose, x, j * 10, -5, 6, 6, layer))
        const fragment = cell(rose, x, 30, 4, 6)
        motions.push((t) => {
          fragment.position.y = 20 + 34 * ramp(t, 0, 0.96) + 6 * sin(i)
          fragment.scale.setScalar(1 - ramp(t, 0.36 + 0.2 * sin(i), 1))
        })
      })
      motions.push((t) => (layer.scale.y = 1.12 - 0.94 * ramp(t, 0, 0.98) + 1.04 * ramp(t, 1, 2.22)))
      for (const x of [-57, -17, 17, 57]) {
        const gland = cluster(x, 0, 6, layer)
        tube(
          peach,
          repeat(14, (i) => [4 * sin(i * 1.4), i * 4]),
          2.5,
          gland,
        )
        motions.push((t) => (gland.scale.x = 0.16 + 1.12 * ramp(t, 1.87, 2.57)))
        flow(
          gold,
          [
            [x, 24, 10],
            [x + 1, 36, 9],
            [x - 8, 52, 9],
          ],
          2.22,
          3,
          4,
        )
      }
      break
    }
    case 'ovary': {
      key([rose, '卵泡'], [mint, '卵母细胞'], [gold, '黄体'])
      const follicle = cluster(-23, 0)
      dot(blue, 0, 0, -6, 31, 31, 12, follicle)
      repeat(32, (i, u) => {
        const a = u * turn
        const c = cell(rose, 34 * cos(a), 34 * sin(a), 0, 5, 7, follicle)
        c.rotation.z = a
        const luteal = dot(gold, 23 * cos(a), 23 * sin(a), 4, 10, 9, 8, follicle)
        motions.push((t) => {
          c.visible = cos(a) < 0.87 || t < 1.15
          luteal.scale.setScalar((14 + 3 * sin(i * 2)) * ramp(t, 1.92, 2.79))
        })
      })
      const oocyte = cell(mint, 0, 0, 11, 10)
      repeat(16, (_, u) => dot(peach, 12 * cos(u * turn), 12 * sin(u * turn), 0, 2.6, 2.6, 2.6, oocyte))
      motions.push((t) => {
        follicle.scale.setScalar(0.47 + 0.64 * ramp(t, 0, 1.1) - 0.32 * ramp(t, 1.8, 2.6))
        oocyte.position.x = -21 + 93 * ramp(t, 1, 2.3)
        oocyte.scale.setScalar(0.6 + 0.4 * ramp(t, 0, 1))
      })
      flow(
        cream,
        [
          [0, -8, 15],
          [35, -29, 16],
          [69, -38, 13],
        ],
        2.05,
        3,
      )
      break
    }
    case 'skin': {
      key([peach, '表皮'], [violet, '汗腺导管'], [cyan, '汗液'])
      repeat(16, (i) => cell(peach, (i - 7.5) * 10, 24, -4, 6.1, 8))
      const coil = repeat(56, (_, u) => [
        -10 + 25 * sin(turn * u * 3),
        -28 + 13 * cos(turn * u * 5),
        8 * sin(turn * u * 4),
      ])
      tube(violet, coil, 3.6)
      const path = [coil.at(-1), [13, -4, 4], [6, 8, 4], [13, 19, 4], [9, 33, 4]]
      tube(violet, path, 4)
      flow(
        cyan,
        coil.map(([x, y]) => [x, y, 12]),
        0,
        1.38,
        8,
        2.1,
        0.73,
      )
      flow(
        cyan,
        path.map(([x, y]) => [x, y, 10]),
        1,
        2.28,
        6,
      )
      repeat(9, (i) =>
        flow(
          cyan,
          [
            [9, 32, 10],
            [8 + (i - 4) * 3, 43, 9],
            [7 + (i - 4) * 8, 56, 8],
          ],
          2,
          3,
          2,
          1.5,
        ),
      )
      break
    }
    case 'skeleton': {
      key([rose, '破骨细胞'], [teal, '成骨细胞'], [cream, '骨基质'])
      repeat(21, (i) => {
        const x = (i - 10) * 7.5
        const m = dot(cream, x, -22, 0, 6, 20, 7)
        const mineral = dot(gold, x, -4, 3, 4, 3, 4)
        const builder = cell(teal, x, 0, 3, 4.9)
        motions.push((t) => {
          const depth = 14 * exp(-((x / 38) ** 2)) * (ramp(t, 0, 0.9) - ramp(t, 1.4, 2.54))
          m.scale.y = 20 - depth / 2
          m.position.y = -22 - depth / 2
          builder.position.y = 3 - depth
          builder.scale.setScalar(ramp(t, 0.92, 1.42) - ramp(t, 2.48, 3))
          mineral.scale.setScalar(3.55 * sin(PI * ramp(t, 2, 3)))
        })
      })
      const osteoclast = cluster(0, 14)
      dot(rose, 0, 0, 0, 31, 16, 10, osteoclast)
      repeat(5, (i) => dot(berry, (i - 2) * 10, 3 * sin(i * 2), 9, 4, 4, 3, osteoclast))
      motions.push((t) => {
        osteoclast.position.y = 16 - 14 * ramp(t, 0, 0.9)
        osteoclast.scale.setScalar(1 - ramp(t, 0.68, 1.1))
      })
      break
    }
    default:
      throw new Error('Missing functional specimen: ' + id)
  }
  return {
    group,
    width: 198,
    height: 142,
    legend,
    update(cursor) {
      for (const move of motions) move(cursor * 3)
    },
  }
}
