import * as T from 'three'
import { ctx as c, camera, view, project, render, scene, sin, ease, mix, clamp, freeze } from './stage'
import { dot, glow, stroke, tag, gold, aqua, white } from './graphics'
import { loadHeart, heartMesh, animateHeart, setHeartView } from '../../src/heart'

const cut = heartMesh(await loadHeart('open'))
setHeartView(cut, true)
// The 3D atlas uses subtle, life-size shading at close range. Increase
// tracer contrast on the small plate, preserving vessel paths and depth.
const tracing = cut.chamberFlow.material
tracing.fragmentShader = tracing.fragmentShader
  .replace('film*.35', 'film*.76')
  .replace('vec3(.63,.013,.007)', 'vec3(.97,.076,.04)+vec3(.25,.20,.08)*pow(t,3.)')
  .replace('vec3(.205,.008,.012)', 'vec3(.37,.04,.06)')
tracing.vertexShader = tracing.vertexShader.replace('* style.x', '* 1.22 * style.x')
const node = [-30, 16, 10],
  av = [-10, -1, 12],
  wall = [29, -24, 13]
const left = [14, -25, 11],
  aorta = [-7, 36, 22],
  mitral = [17.6, -3.9, 15.5],
  outlet = [-10.8, 15.9, 16]

// The absolute beat count never reverses, even while holding at a different scale.
const keys = [
  [0, 0.68],
  [2, 0.99],
  [2.8, 1.17],
  [4.8, 1.45],
  [6, 1.7],
  [11, 1.83],
  [79.4, 1.83],
  [83, 1.94],
  [87, 2.01],
  [94, 2.05],
  [99, 2.06],
  [144, 2.06],
  [149.4, 2.115],
  [152.9, 2.17],
  [154, 2.219],
  [159.2, 2.4],
  [166.3, 2.45],
  [171.8, 2.535],
  [174.9, 2.76],
  [185, 2.83],
  [195, 2.83],
  [197.3, 2.89],
  [198.3, 3.02],
  [199, 3.17],
  [200, 3.45],
  [201.1, 3.83],
]
function beat(t) {
  const i = keys.findIndex(([s]) => s > t)
  if (i < 0) return 3.83 + (t - 201.1) * 0.74
  const [a, p] = keys[i - 1],
    [b, q] = keys[i]
  return mix(p, q, (t - a) / (b - a))
}

function trace(points, u, alpha = 1, width = 4) {
  if (u <= 0) return
  const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
  const pts = path.getPoints(64).map((p) => project(p.toArray()))
  c.save()
  c.globalAlpha *= alpha
  const k = Math.floor(clamp(u) * 64)
  stroke(pts.slice(0, k + 1), '#42151697', width + 4)
  stroke(pts.slice(0, k + 1), gold, width)
  if (u < 1) {
    glow(...pts[k], 34, gold)
    dot(...pts[k], 5, white)
  }
  c.restore()
}
function excitation(t, short) {
  const a = (t - 79.65) / 3.75,
    b = (t - 93.7) / 1.41,
    d = (t - 95.1) / 1.5
  const fork = [0, -13, 17]
  glow(...project(node), 32 + 11 * sin(t * 5), gold)
  trace([node, [-24, 10, 10], [-19, 3, 9], av], a)
  trace([node, [-22, 15, 9], [-4, 13, 8], [17, 14, 10], [27, 6, 10]], a * 1.18, 0.83, 3)
  if (!short && t < 86.6) {
    tag(node, '窦房结', 467, 298, gold)
    tag([-24, 4, 10], '右心房', 455, 504)
    tag([23, 9, 9], '左心房', 1470, 408)
  }
  if (t > 86.6) {
    glow(...project(av), 35 + 10 * sin(t * 4), gold)
    if (!short) tag(av, '房室结', 453, 442, gold)
  }
  if (b <= 0) return
  trace([av, [-5, -5, 14], fork], b)
  if (!short) tag([-4, -6, 15], '希氏束', 1470, 435)
  for (const j of [-1, 1]) {
    const end = [j * 10, -38, 15]
    trace([fork, [j * 4, -21, 15], [j * 5, -30, 17], end], d)
    if (!short && d > 0) tag([j * 5, -24, 17], j < 0 ? '右束支' : '左束支', j < 0 ? 462 : 1443, 626)
    for (let k = 0; k < 5; k++) {
      const x = j * (15 + 3.6 * k),
        z = -30 + 3.3 * k
      const pt = [x, -35 + 2 * k, 13]
      const reach = (t - 96.54 - 0.05 * k) / 1.6
      trace([end, [x * 0.8, -39 + k * 2, 15], pt, [x, z, 13]], reach, 0.92, 2.5)
      trace([pt, [x - j * 3, z + 1, 14], [x - j * 3, z + 5, 13]], reach - 0.39, 0.85, 2)
    }
  }
  if (!short && t > 97.3) tag([21, -31, 13], '浦肯野纤维', 1476, 789)
}

let still
export function macro(t, zoom, graph, focus) {
  const cycle = beat(t)
  const span = mix(172 - 4 * ease((t - 1) / 9), 212, zoom) + 161 * graph
  view([0, -2, 9], span, 0.095 * sin(t * 0.27) * (1 - zoom), 0, 0.04 * (1 - zoom))
  camera.setViewOffset(1920, 1080, 580 * zoom, 46 - 60 * zoom + 198 * graph, 1920, 1080)
  const anchor = focus === 'node' ? node : wall
  const q = project(anchor)
  if (zoom === 1 && graph === 1 && cycle === 1.83 && still) still()
  else {
    scene.clear()
    scene.add(cut)
    animateHeart(cut, cycle / 1.2, true)
    if (zoom > 0.36) cut.chamberFlow.visible = false
    render(t)
    if (zoom === 1 && graph === 1 && cycle === 1.83) still = freeze()
  }
  if (t >= 79.15 && t < 101.5) {
    c.save()
    c.globalAlpha = 1 - ease((t - 99.7) / 1.58)
    excitation(t)
    c.restore()
  }
  if (t >= 195 && t < 199.35) {
    c.save()
    c.globalAlpha = 1 - ease((t - 198.7) / 0.65)
    excitation(79.7 + 19.4 * clamp((t - 196) / 2.9), true)
    c.restore()
  }
  if (t < 11.45) {
    tag(left, '左心室', 1470, 704)
    tag(aorta, '主动脉', 470, 254)
  } else if (t < 15.9) {
    tag(node, '窦房结', 460, 307, gold)
    tag([-24, 4, 10], '右心房', 460, 513)
  }
  if (t >= 146.7 && t < 175.52) {
    tag(left, '左心室', 1470, 715)
    if (t < 151 || t > 169) tag(mitral, '二尖瓣', 1470, 481, gold)
    if (t > 150 && t < 169.5) {
      tag(aorta, '主动脉', 459, 255)
      tag(outlet, '主动脉瓣', 459, 368, gold)
    }
    if (t >= 169.5) tag([21, 9, 9], '左心房', 1470, 321)
  }
  if (zoom > 0 || (t >= 11.45 && t < 16) || (t >= 99 && t < 102) || (t >= 185.3 && t < 187)) {
    const radius = 21 + 3 * sin(t * 4)
    glow(...q, 44 + 57 * ease((t - 64) / 4) * ease((81 - t) / 3), gold)
    c.beginPath()
    c.arc(...q, radius, 0, Math.PI * 2)
    c.strokeStyle = gold
    c.lineWidth = 3
    c.stroke()
    dot(...q, 6, white)
  }
  return q
}
