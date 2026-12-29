import { surfaceGuides } from './surface-guides.js'
import { pairedGuides, dorsalForearm, thigh } from './meridian-landmarks.js'
import { Vector3, Ray, DoubleSide } from 'three'
import { moveChestPoint } from './organ-motion.js'
import { exposed } from './meridian-surface.js'

// Transverse distances are proportional units on the subject, never a
// conversion from world units. The guides use the fitted skin of each sex.
const spans = {
  ...pairedGuides,
  GV20: ['耳尖', '耳尖', '两耳尖连线 · 头顶正中', true],
  'GV24+': ['眉弓', '眉弓', '左右眉弓 · 正中参照', true],
  GB21: ['后颈根部', '肩峰', '颈根至肩峰 · 中点参照'],
  KI3: ['内踝尖', '跟腱内侧', '内踝与跟腱间'],
  BL60: ['外踝尖', '跟腱外侧', '外踝与跟腱间'],
  LI14: ['肘外侧', '肩峰', '上臂外侧参照'],
  LI15: ['肩峰', '腋前襞', '肩前区参照'],
  LI4: ['食指掌指关节', '第二掌骨基底', '第二掌骨旁 · 手背参照'],
  BL37: ['臀沟', '腘横纹', '大腿后侧参照'],
  GB26: ['脐中', '髂嵴', '腰侧参照'],
  GV26: ['鼻下缘', '上唇缘', '人中沟参照'],
}
const levels = [
  'T1',
  'T2',
  'T3',
  'T4',
  'T5',
  'T6',
  'T7',
  'T9',
  'T10',
  'T11',
  'T12',
  'L1',
  'L2',
  'L3',
  'L4',
  'L5',
  'S1',
  'S2',
  'S3',
  'S4',
]
export function axisSpec(p) {
  const pair = surfaceGuides.get(p.code)
  if (pair) return { pair, title: pair[2], regional: true }
  const n = Number(p.code.slice(2))
  if (spans[p.code]) return { pair: spans[p.code], title: spans[p.code][2] }
  if (p.channel === 'BL' && ((n >= 11 && n <= 30) || (n >= 41 && n <= 54))) {
    const level = levels[n < 41 ? n - 11 : n < 53 ? n - 40 : n === 53 ? 17 : 19],
      units = n < 41 ? 1.5 : 3
    return { posterior: true, units, title: `${level} 区 · 旁开 ${units} 寸` }
  }
  if (p.channel === 'GV' && n >= 3 && n <= 14) return { posterior: true, title: '后正中线 · 椎节参照' }
  const units =
    p.channel === 'KI' && n >= 11 && n <= 21
      ? 0.5
      : p.channel === 'ST' && n >= 19 && n <= 30
        ? 2
        : ['SP15', 'SP16'].includes(p.code)
          ? 4
          : 0
  if (units) return { units, title: `前正中线 · 旁开 ${units} 寸` }
}
export function buildAxis(model, pin) {
  const spec = axisSpec(pin.point)
  if (!spec) return null
  const p = pin.position,
    lines = [],
    labels = []
  const project = (v) => {
    const h = model.tree.closestPointToPoint(v)
    return { position: h.point, normal: normal(h) }
  }
  function normal(hit) {
    const g = model.tree.geometry,
      i = hit.faceIndex * 3
    const v = new Vector3()
    for (let j = 0; j < 3; j++)
      v.add(new Vector3().fromBufferAttribute(g.attributes.normal, g.index.getX(i + j)))
    return v.normalize()
  }
  const line = (a, b, count = 18, axis = false) => {
    const samples = Array.from({ length: count + 1 }, (_, i) => project(a.clone().lerp(b, i / count)))
    lines.push({ samples, axis })
  }
  const endpoint = (v, label) => labels.push({ ...project(v), label })
  if (spec.pair) {
    const [a, b, , both] = spec.pair
    const ref = (name, side) =>
      model.references.find((r) => r.name === name && (!r.paired || r.side === side)).position
    const start = ref(a, pin.side),
      end = ref(b, both ? -pin.side : pin.side)
    const units = dorsalForearm[pin.point.code] || thigh[pin.point.code]
    line(start, p, units ? units * 6 : 18)
    if (units) lines[0].ticks = units
    line(p, end, 40, true)
    endpoint(start, a)
    endpoint(end, b)
    if (pin.point.code === 'GV20') {
      const top = p.clone()
      for (const sign of [-1, 1]) line(top, top.clone().add(new Vector3(0, -14, sign * 58)), 18, true)
    }
  } else {
    const z = spec.posterior ? -1 : 1
    const mid =
      model.tree.raycastFirst(new Ray(new Vector3(0, p.y, 350 * z), new Vector3(0, 0, -z)), DoubleSide)
        ?.point || p.clone().setX(0)
    line(mid.clone().setY(mid.y - 92), mid.clone().setY(mid.y + 92), 44, true)
    if (spec.units) {
      line(mid, p)
      endpoint(mid, spec.posterior ? '后正中线' : '前正中线')
    } else {
      for (const sign of [-1, 1]) line(mid, mid.clone().setX(sign * 80))
    }
  }
  return { lines, labels, title: spec.title, units: spec.units }
}
export function drawAxis(view, ctx, dir) {
  const { width: w, height: h, axis, body, model } = view
  const screen = (s) => {
    if (!exposed(model.tree, s, dir)) return null
    const v = moveChestPoint(s.position.clone(), body.chest.value)
      .applyMatrix4(body.root.matrixWorld)
      .project(body.camera)
    return [((1 + v.x) * w) / 2, ((1 - v.y) * h) / 2]
  }
  ctx.save()
  ctx.lineCap = 'round'
  for (const { samples, axis: long, ticks } of axis.lines) {
    const list = samples.map(screen)
    ctx.beginPath()
    let prev
    for (const pt of list) {
      if (pt) {
        if (prev && Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) < w * 0.16) ctx.lineTo(...pt)
        else ctx.moveTo(...pt)
      }
      prev = pt
    }
    ctx.setLineDash(long ? [6, 5] : [])
    ctx.strokeStyle = '#041d32ba'
    ctx.lineWidth = 4
    ctx.stroke()
    ctx.strokeStyle = long ? '#64f4ec' : '#ffdd89'
    ctx.lineWidth = 2
    ctx.stroke()
    if (ticks) {
      ctx.setLineDash([])
      for (let i = 1; i < ticks; i++) {
        const at = i * 6,
          pt = list[at],
          next = list[at + 1]
        if (!pt || !next) continue
        const a = Math.atan2(next[1] - pt[1], next[0] - pt[0])
        ctx.beginPath()
        ctx.moveTo(pt[0] - 6 * Math.sin(a), pt[1] + 6 * Math.cos(a))
        ctx.lineTo(pt[0] + 6 * Math.sin(a), pt[1] - 6 * Math.cos(a))
        ctx.stroke()
      }
    }
    if (axis.units && !long) {
      ctx.setLineDash([])
      for (let i = 0; i <= axis.units * 2; i++) {
        const pt = list[Math.round(((list.length - 1) * i) / (axis.units * 2))]
        if (!pt) continue
        const len = i % 2 ? 4 : 7
        ctx.beginPath()
        ctx.moveTo(pt[0], pt[1] - len)
        ctx.lineTo(pt[0], pt[1] + len)
        ctx.stroke()
      }
    }
  }
  ctx.setLineDash([])
  ctx.font = '600 12px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const slots = []
  function badge(label, x, y, color) {
    const half = ctx.measureText(label).width / 2 + 10
    x = Math.max(half + 4, Math.min(w - half - 4, x))
    y = Math.max(88, Math.min(h - 90, y))
    const candidates = [y, y + 32, y - 32, y + 64, y - 64]
    y =
      candidates.find(
        (v) =>
          v >= 88 &&
          v <= h - 90 &&
          slots.every((s) => Math.abs(s.y - v) > 28 || Math.abs(s.x - x) > s.half + half + 4),
      ) ?? y
    slots.push({ x, y, half })
    ctx.fillStyle = '#091c31ec'
    ctx.beginPath()
    ctx.roundRect(x - half, y - 13, half * 2, 26, 7)
    ctx.fill()
    ctx.fillStyle = color
    ctx.fillText(label, x, y)
  }
  if (!view.review) badge(axis.title, w / 2, 91, '#ffdd89')
  axis.labels.forEach((r, i) => {
    const xy = screen(r)
    if (!xy) return
    const [x, y] = xy
    ctx.beginPath()
    ctx.arc(x, y, 5, 0, 2 * Math.PI)
    ctx.fillStyle = '#60efe1'
    ctx.fill()
    badge(r.label, x, y + (i ? -32 : 32), '#78f4eb')
  })
  ctx.restore()
}
