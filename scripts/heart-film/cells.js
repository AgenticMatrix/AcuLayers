import * as T from 'three'
import {
  ctx as c,
  render,
  scene,
  view,
  project,
  seedRandom,
  mesh,
  line,
  batch,
  skin,
  phase,
  rand,
  sin,
  cos,
  PI,
  ease,
  mix,
  clamp,
} from './stage'
import { glow, tag, type, stroke, gold, aqua } from './graphics'

function tissue(pacer) {
  seedRandom(pacer ? 522 : 288)
  const root = new T.Group()
  const palette = pacer
    ? ['#dc7469', '#dc8678', '#e59379', '#cd645c']
    : ['#dc5849', '#c65449', '#df6a54', '#b64242']
  const mats = palette.map((hex) => {
    const m = skin(hex, pacer ? 1 : 2, 0.63)
    // Cylindrical material coordinates keep fibrils, junctions and nuclei
    // attached to the cell as the sarcomeres shorten.
    m.vertexShader = 'varying vec2 cell;\n' + m.vertexShader.replace('p=q.xyz;', 'p=q.xyz;cell=uv;')
    m.fragmentShader =
      'varying vec2 cell;\n' +
      m.fragmentShader
        .replace(
          'float u=p.y+.074*sin(p.x*2.3)+.017*f;',
          `
 float u=cell.y+.072*sin(3.*cell.x+cell.y)+.016*f;
 float axial=p.x+.015*sin(cell.y*17.)+.01*f;
 float nu=length(vec2((cell.x-.49)*6.8,cell.y*1.62)+f*.066);
 float disk=1.-smoothstep(.0,.011,abs(cell.x-.989));
 `,
        )
        .replace('if(kind==1.||kind==2.){', '')
        .replace('}\n      vec2 h=', 'vec2 h=')
        .replace('p.x+.026*sin(p.y*6.)+.015*f', 'axial')
        .replace('s+=-.16', 's+=-.32')
        .replace(
          'vec3 base=tint*(s+.18*f);',
          `
 float fibers=grain(vec2(u*42.,p.x*1.1))+.35*grain(vec2(u*132.,p.x*3.));
 float junction=(1.-smoothstep(0.,.023,min(cell.x,1.-cell.x)));
 vec3 base=tint*(s+.25*f+.31*fibers);
 base*=1.-(kind==2.?.64:.32)*junction;
 if(kind==2.)base+=vec3(.3,.14,.07)*disk;
 float region=smoothstep(.68,1.,nu);
 base=mix(vec3(.49,.18,.28)*(.88+.34*f+.6*grain(st*21.)),base,region);
 base+=vec3(.31,.17,.14)*exp(-abs(nu-.86)*18.);
 `,
        )
        .replace('emit=.8', 'emit=.55')
    return m
  })
  const count = 95,
    radial = 34
  function cell(x0, x1, yy, z, rad, seed, bend = 0) {
    const geo = new T.BufferGeometry(),
      pts = [],
      idx = [],
      tex = []
    const cy = (x) => yy + 0.123 * sin(x * 1.15 + yy * 1.8) + 0.21 * sin(0.67 * x + yy * 0.7)
    for (let i = 0; i <= count; i++) {
      const u = i / count,
        x = mix(x0, x1, u)
      const y = cy(x) + bend * ease(u)
      const r =
        rad *
        (pacer ? 0.04 + 0.96 * sin(PI * u) ** 0.72 : 0.91 + 0.09 * sin(PI * u)) *
        (1 + 0.085 * sin(x * 3.1 + seed) + 0.046 * cos(6 * x + seed))
      for (let j = 0; j <= radial; j++) {
        const a = PI * ((2 * j) / radial - 1)
        const b = a + 0.035 * cos(x * 1.2 + seed) + 0.11 * sin(x * 0.8)
        const nu = ((u - 0.49) * 6.8) ** 2 + (a * 1.62) ** 2
        const w =
          r *
          (1 +
            0.32 * Math.exp(-nu * 1.8) +
            0.026 * sin(23 * b + cos(x * 2)) +
            0.033 * cos(b * 7 + x) +
            0.018 * cos(x * 11.5))
        const irregular = 0.041 * sin(29 * a + 0.21 * sin(8 * a)) + 0.06 * sin(8 * a)
        pts.push(
          x + irregular * (1 - ease(Math.min(1 - u, u) * 11)),
          y + w * sin(b),
          z + w * cos(b) + 0.08 * cos(1.27 * x + yy),
        )
        tex.push(u, a)
        const k = i * (radial + 1) + j
        if (i < count && j < radial) idx.push(k, k + radial + 1, k + 1, k + 1, k + radial + 1, k + radial + 2)
      }
    }
    geo.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(tex, 2))
    geo.setIndex(idx)
    geo.computeVertexNormals()
    mesh(geo, mats[seed % 4], root)
  }
  for (let l = 0; l < 3; l++) {
    for (let row = -5; row <= 5; row++) {
      const y = row * (pacer ? 1.05 : 1.39) + 0.51 * l,
        z = -1.5 * l - 0.28 * Math.abs(row) + 0.35 * rand()
      const h = (pacer ? 0.6 : 0.73) * (0.88 + 0.25 * rand())
      const center = row === 0 && l === 0 ? (pacer ? 0 : 2.56) : rand() * 5 - 2.5
      const len = pacer ? 6.95 : 8.2
      for (let k = -1; k <= 1; k++) {
        const mid = center + k * len
        cell(
          mid - len / 2 - (pacer ? 0.48 : 0.018),
          mid + len / 2 + (pacer ? 0.48 : 0.018),
          y,
          z,
          h,
          Math.floor(rand() * 100),
        )
        if (pacer || (k === 0 && row % 2))
          cell(mid + len * 0.25, mid + len * 0.98, y - 0.3, z - 0.17, h * 0.49, 11, 1.08)
      }
    }
  }
  const threads = [skin('#c08b77', 0, 0.35), skin('#edbaa8', 0, 0.3), skin('#852e33', 0, 0.45)]
  for (let k = 0; k < 125; k++) {
    const y = (rand() - 0.5) * 12,
      z = 0.45 - rand() * 3 - 0.14 * Math.abs(y),
      dy = (rand() - 0.5) * 5
    const points = Array.from({ length: 34 }, (_, j) => [
      j * 0.58 - 10,
      y + 0.17 * sin(j * 0.7 + k) + 0.048 * cos(j * 3) + (dy * (j - 17)) / 22,
      z + 0.18 * sin(j * 0.32 + k),
    ])
    line(points, 0.005 + rand() * 0.013, threads[k % 3], root, 6, 64)
  }
  root.rotation.z = pacer ? 0.175 : 0.065
  return root
}
const muscle = tissue(false),
  node = tissue(true)
const calciumColor = '#6ff7ef'
const sparks = batch(skin(calciumColor, 3), 160, muscle, true)
const store = new T.Group()
muscle.add(store)
const tubule = skin('#ed9787'),
  sr = skin('#f9bd75')
for (let j = -1; j <= 1; j++) {
  const x = j * 0.546
  line(
    [
      [x - 0.42, 1.2, 0.64],
      [x - 0.08, 0.83, 0.97],
      [x, 0.55, 1.05],
      [x, 0.15, 1.12],
      [x, -0.34, 1.13],
      [x + 0.18, -0.8, 0.93],
    ],
    0.087,
    tubule,
    store,
    16,
  )
  for (const side of [-1, 1]) {
    for (let n = 0; n < 5; n++) {
      const y = 0.45 - n * 0.2
      const a = x + side * 0.174
      line(
        [
          [a, y, 1.17],
          [a + side * 0.08, y + 0.045 * cos(j + n), 1.17],
          [a + side * 0.31, y - 0.05, 1.15],
          [a + side * 0.351, y + 0.02, 1.03],
        ],
        0.032,
        sr,
        store,
        10,
      )
    }
    line(
      [
        [x + side * 0.18, 0.5, 1.14],
        [x + side * 0.207, 0.26, 1.19],
        [x + side * 0.171, -0.05, 1.16],
        [x + side * 0.201, -0.39, 1.14],
      ],
      0.065,
      sr,
      store,
      14,
    )
  }
}

export function cells(t, pacer, depth) {
  const model = pacer ? node : muscle
  const step = (a, b) => ease((t - a) / (b - a))
  const zoom = pacer ? step(18, 33) : step(107.5, 112)
  const trigger = step(108.7, 111.6)
  phase.value = pacer ? -11 + 22 * step(71.7, 77.8) : -10 + 19 * trigger
  scene.add(model)
  const shortening = step(139.7, 142.6)
  if (!pacer) {
    model.scale.set(1 - 0.185 * shortening, 1 + 0.071 * shortening, 1)
    const reveal = step(109.6, 111.3)
    store.visible = t > 109.6 && t < 124
    store.scale.setScalar(0.0001 + reveal)
    const count = 124 * step(116.5, 119.3)
    if (t > 111.6 && t < 124) {
      for (let v = 0; v < 6; v++) {
        const a = (t * 0.61 + v / 6) % 1
        sparks.put(
          [((v % 3) - 1) * 0.546 + (v % 2 ? 1 : -1) * (0.065 + 0.135 * a), 0.43 - a * 0.4, 1.245],
          [0.032, 0.043, 0.033],
        )
      }
      for (let v = 0; v < count; v++) {
        const a = clamp((t - 116.5 - v * 0.018) * 0.57)
        const dir = v % 2 ? 1 : -1
        sparks.put(
          [
            0.546 * ((v % 3) - 1) + dir * (0.192 + a * (0.13 + 0.15 * sin(v * 11))),
            0.35 * sin(5.15 * v) + a * 0.36 * cos(4 * v),
            1.24 + 0.27 * a * sin(v * 24 + t),
          ],
          [0.027, 0.027, 0.027],
        )
      }
    }
    sparks.done()
  }
  const height = pacer
    ? 7.6 - 2.4 * zoom - 2.05 * depth
    : 8.8 - 5.52 * zoom - depth * 0.67 + step(142.6, 145.6) * 4
  const center = pacer ? [0.26 * sin(0.3 * t), 0.17 + depth * 0.41, 0.53] : [0, 0.12, 0.77]
  view(center, height, 0.127 * sin(t * 0.21), 0.021 * sin(0.2 * t), 0.12 * cos(t * 0.24), 12)
  render(t, true)
  const p = project([0, pacer ? 0.64 : 0.06, 1])
  if (pacer) {
    if (t < 34) tag([0.09, 0.07, 0.84], '细胞核', 1552, 297, aqua)
    if (t >= 20 && t < 34.9) tag([-0.76, 0.251, 0.68], '细胞膜', 391, 268, gold)
    if (t >= 72 && t < 78) {
      const xy = project([3.16, 0.49, 0.17])
      glow(...xy, 60, gold)
      tag([3.16, 0.49, 0.17], '细胞间连接', 1484, 226, gold)
    }
  } else if (t > 110 && t < 122) {
    tag([-0.546, 0.3, 1.21], '横小管', 498, 252, gold)
    if (t > 114.8) tag([0.208, -0.25, 1.19], '肌浆网', 1458, 778, gold)
    if (t > 111.88) type('●  钙离子', 260, 904, 49, aqua)
  } else if (t > 138 && t < 145.7) {
    const s = 1 - 0.185 * shortening
    const tips = [-1, 1].map((j) => project([(j + 1) * 0.273 * s, 0.09 + j * 0.035, 0.99]))
    tips.forEach(([x, y]) =>
      stroke(
        [
          [x, y - 167],
          [x, y + 152],
        ],
        gold,
        6,
      ),
    )
    const top = Math.min(...tips.map((p) => p[1])) - 175
    stroke(
      tips.map(([x]) => [x, top]),
      gold,
      4,
    )
    type('一个肌节', 0.5 * (tips[0][0] + tips[1][0]), top - 62, 50, gold, 600, 'center')
    if (t > 139.4) {
      c.save()
      c.globalAlpha = step(139.4, 140)
      c.setLineDash([11, 10])
      const reference = project([0.546, 0.125, 0.99])[0]
      stroke(
        [
          [reference, top],
          [reference, tips[1][1] + 152],
        ],
        '#fff9',
        4,
      )
      c.restore()
    }
  }
  return p
}
