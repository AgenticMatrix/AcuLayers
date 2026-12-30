import * as T from 'three'
import {
  scene,
  view,
  render,
  project,
  vec,
  mesh,
  blob,
  line,
  batch,
  skin,
  seedRandom,
  rand,
  PI,
  sin,
  cos,
  ease,
} from './stage'
import { glow, tag, type, plate, white, aqua, gold, rose } from './graphics'

let model
function build() {
  const body = new T.Group()
  seedRandom(921)
  const outer = skin('#c04f51'),
    lip = skin('#f59169'),
    inner = skin('#973840'),
    crest = skin('#e96c4c'),
    light = skin('#fba367')
  const enzyme = batch(skin('#ffc570'), 3500, body)
  const rind = (a, t, r) => [
    r * 4.48 * cos(a),
    1.88 * r * sin(a) * cos(t) + 0.19 * sin(3 * cos(a)),
    2 * r * sin(a) * sin(t),
  ]
  function surface(m, fn, a, b) {
    const geo = new T.BufferGeometry(),
      vertices = [],
      tri = []
    for (let i = 0; i <= a; i++)
      for (let j = 0; j <= b; j++) {
        vertices.push(...fn(i / a, j / b))
        const k = i * (b + 1) + j
        if (i < a && j < b) tri.push(k, k + 1, k + b + 1, k + 1, k + b + 2, k + b + 1)
      }
    geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
    geo.setIndex(tri)
    geo.computeVertexNormals()
    mesh(geo, m, body)
  }
  for (const [r, m] of [
    [1, outer],
    [0.865, inner],
  ])
    surface(m, (u, v) => rind(PI * u, -PI * v, r), 136, 68)
  for (const t of [0, PI]) {
    surface(lip, (u, v) => rind(PI * u, t, 0.865 + 0.135 * v), 128, 10)
    for (const r of [1, 0.942, 0.865])
      line(
        Array.from({ length: 81 }, (_, j) => rind((j * PI) / 80, t, r)),
        0.042,
        r === 0.865 ? light : outer,
        body,
      )
  }
  for (let n = -8; n <= 8; n++) {
    const x = n * 0.418,
      h = Math.sqrt(1 - (x / 3.88) ** 2)
    const side = n % 2 === 0 ? 1 : -1,
      base = 0.19 * sin((3 * x) / 4.48),
      curv = rand() * 0.8
    const edge = (v, d) => {
      const y = 1.67 - v * (2.54 + 0.29 * cos(n * 3.7))
      return [
        x + 0.121 * sin(6.3 * v + curv) + 0.059 * sin(d * 4 + v * 7),
        base + h * side * y * (1 - 0.4 * d * d),
        -0.04 - d * h * 1.19 + 0.131 * sin(v * 4 + n),
      ]
    }
    surface(crest, (u, v) => edge(u, v), 45, 26)
    const pts = Array.from({ length: 38 }, (_, i) => edge(i / 37, 0))
    line(pts, 0.098, light, body, 12, 65)
    line(
      Array.from({ length: 21 }, (_, i) => edge(1, i / 20)),
      0.079,
      lip,
      body,
    )
    for (let i = 0; i < 84; i++) {
      const p = edge(rand(), 0.07 + 0.9 * rand())
      p[0] += 0.12 * (rand() > 0.5 ? 1 : -1)
      enzyme.put(p, [0.043, 0.04, 0.039])
    }
  }
  enzyme.done()
  const matrix = batch(skin('#c76d6e'), 2200, body)
  for (let k = 0; k < 2200; k++) {
    const x = (rand() - 0.5) * 22,
      y = rand() * 8 - 4
    matrix.put([x, y, -3 - rand() * 2.2], [0.06, 0.11, 0.09])
  }
  matrix.done()
  for (let k = 0; k < 96; k++) {
    const y = rand() * 14 - 7,
      z = -2.8 - rand() * 3.4
    const m = [lip, crest, outer, inner][k % 4]
    line(
      Array.from({ length: 14 }, (_, j) => [j * 1.6 - 10, y + 0.066 * sin(j * 0.83 + k), z]),
      0.047 + 0.115 * rand(),
      m,
      body,
      8,
      28,
    )
  }
  return body
}
export function energy(t, u) {
  scene.add((model ??= build()))
  view([-0.3, 0.02, 0], 7.82 - 1.58 * ease(u), -0.31 + 0.53 * u, -0.183, 0.23 - 0.42 * u, 26)
  render(t, true)
  tag([-3.47, 1.06, 0], '外膜', 416, 289, rose)
  tag([1.51, 1.04, 0.08], '内膜褶皱  ·  嵴', 1436, 225, gold)
  if (u > 0.3) {
    for (let k = 0; k < 8; k++) {
      const v = 1.1 * sin(k + t * 1.6)
      const p = project([(k - 4) * 0.72, v, 0.15])
      glow(...p, 37 + 12 * cos(t * 5 + k), gold)
    }
    plate(794, 753, 960, 156, '#061625ed', 22)
    type('线粒体合成 ATP', 842, 799, 40, gold, 600)
    type('为肌丝滑动、钙泵回收钙离子供能', 842, 864, 40, white, 500)
  }
}
