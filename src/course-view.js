import { CatmullRomCurve3, Vector3 } from 'three'
import { paired, regions } from './meridian-courses.js'
import { moveChestPoint } from './organ-motion.js'
import { fitCollateral, surfaceRegion } from './meridian-collateral.js'

// Regional illustrations of the sequence in Ling Shu, Jing Mai. Only the
// exit joins a surface pin. The abdominal references stay put when the
// viewer switches arms. These are not vessels or instrument trajectories.
export function lungCourse(body, pin) {
  const s = pin.side
  const anchors = [
    [0, 1126, 46],
    [-73, 1091, 55],
    [0, 1081, 61],
    [53, 1166, 55],
    [22, 1220, 30],
    [s * 78, 1301, 20],
    [s * 22, 1344, 5],
    [0, 1382, 0],
    [s * 72, 1367, 40],
  ].map((xyz) => new Vector3(...body.landmark(xyz)))
  anchors.push(pin.position)
  const path = new CatmullRomCurve3(anchors).getPoints((anchors.length - 1) * 14)
  return {
    path,
    screen: path.map(() => new Vector3()),
    labels: [
      [0, '起于中焦', 1],
      [1, '下络大肠', -1],
      [3, '还循胃口', 1],
      [4, '上膈', -1],
      [5, '属肺', s],
      [7, '肺系', -s],
      [9, '中府', s],
    ],
  }
}

export function makeCourse(body, model, spec, side, collateral = false) {
  const labels = []
  const tokens = spec.split(' ')
  const palm =
    collateral && tokens.includes('掌') && model.references.find((r) => r.name === '掌心' && r.side === side)
  const anchors = tokens.map((token, i) => {
    const other = token.startsWith('-')
    const id = other ? token.slice(1) : token
    const sign = other ? -side : side
    const pin = model.pins.find((p) => p.point.code === id && (!p.point.bilateral || p.side === sign))
    const xyz = paired[id]
    const ref = id === '掌' ? palm : null
    const v =
      pin?.position ||
      ref?.position ||
      new Vector3(...body.landmark(xyz ? [sign * xyz[0], xyz[1], xyz[2]] : regions[id]))
    labels.push([
      i,
      pin?.point.name || ref?.name || id,
      Math.abs(v.x) < 20 ? (i % 2 ? 1 : -1) : Math.sign(v.x),
    ])
    return collateral && !pin ? surfaceRegion(model.tree, id, v) : v
  })
  const surface = collateral ? fitCollateral(model.tree, anchors, spec + '/' + side, palm) : null
  const path = surface
    ? surface.samples.map((s) => s.position)
    : new CatmullRomCurve3(anchors).getPoints((anchors.length - 1) * 14)
  return { path, screen: path.map(() => new Vector3()), labels, surface }
}

const sampleAt = (course, index) => course.surface?.stops[index] ?? index * 14

// On the skin the stroke, arrows, cursor and labels all use the same
// visibility mask. Internal courses keep their schematic overlay.
export function drawCourse(ctx, body, course, tags, pins, visible) {
  const { width: w, height: h, camera, root, chest } = body
  const { path, screen, labels } = course
  if (visible && !visible.some(Boolean)) return
  const gold = '#ffdb8b'
  ctx.save()
  ctx.beginPath()
  for (let i = 0; i < path.length; i++) {
    if (visible && !visible[i]) continue
    const v = moveChestPoint(screen[i].copy(path[i]), chest.value)
    v.applyMatrix4(root.matrixWorld).project(camera)
    v.x = ((1 + v.x) * w) / 2
    v.y = ((1 - v.y) * h) / 2
    if (!i || (visible && !visible[i - 1])) ctx.moveTo(v.x, v.y)
    else ctx.lineTo(v.x, v.y)
  }
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#281805ac'
  ctx.lineWidth = 5
  ctx.stroke()
  ctx.setLineDash([6, 6])
  ctx.strokeStyle = gold
  ctx.lineWidth = 2.6
  ctx.stroke()
  ctx.setLineDash([])
  const stride = visible ? Math.max(1, Math.round((screen.length - 1) / (labels.length - 1))) : 14
  for (let i = Math.floor(stride / 2); i < screen.length - 1; i += 2 * stride) {
    if (visible && (!visible[i] || !visible[i + 1])) continue
    const a = screen[i],
      b = screen[i + 1]
    ctx.save()
    ctx.translate(a.x, a.y)
    ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x))
    ctx.beginPath()
    ctx.moveTo(-4, -4)
    ctx.lineTo(2, 0)
    ctx.lineTo(-4, 4)
    ctx.stroke()
    ctx.restore()
  }
  const progress = Math.min(1, body.acuTime?.value) * (screen.length - 1)
  const cursor = Math.floor(progress),
    next = Math.ceil(progress)
  if (cursor >= 0 && (!visible || (visible[cursor] && visible[next]))) {
    const v = screen[cursor].clone().lerp(screen[next], progress - cursor)
    ctx.beginPath()
    ctx.fillStyle = '#fff5b6'
    ctx.arc(v.x, v.y, 5, 0, 2 * Math.PI)
    ctx.fill()
  }
  const small = w < 480
  ctx.font = '500 ' + (small ? 12 : 13) + 'px "PingFang SC", sans-serif'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  const used = { 1: [], '-1': [] }
  for (const [index, title, columnSide] of labels) {
    const side = columnSide * (root.matrixWorld.elements[0] < 0 ? -1 : 1)
    const sample = sampleAt(course, index)
    if (visible && !visible[sample]) continue
    const { x, y } = screen[sample]
    if (x < 0 || x > w || y < 0 || y > h) continue
    ctx.beginPath()
    ctx.arc(x, y, 4.4, 0, Math.PI * 2)
    ctx.fillStyle = gold
    ctx.fill()
    ctx.lineWidth = 1.5
    ctx.strokeStyle = '#3a2719'
    ctx.stroke()
    if (!tags) continue
    const half = ctx.measureText(title).width / 2 + 10
    const column = w / 2 + side * Math.min(w / 2 - half - 8, w * 0.34)
    let tx, ty
    for (const dy of [0, -18, 18, -36, 36, -54, 54]) {
      const t = y + dy
      if (t <= 74 || t >= h - 128 || used[side].some((u) => Math.abs(t - u) < 34)) continue
      tx = [column, column - side * 28, column - side * 50].find(
        (z) =>
          (z - x) * side >= half + 5 &&
          pins.every((p) => Math.abs(p.x - z) > half + 9 || Math.abs(p.y - t) > 23),
      )
      if (tx !== undefined) {
        ty = t
        break
      }
    }
    if (ty == null) continue
    used[side].push(ty)
    ctx.beginPath()
    ctx.moveTo(x, y)
    const end = tx - side * half
    ctx.lineTo(x + (end - x) * 0.4, ty)
    ctx.lineTo(end, ty)
    ctx.lineWidth = 1
    ctx.strokeStyle = '#ffdb8bc9'
    ctx.stroke()
    ctx.beginPath()
    ctx.roundRect(tx - half, ty - 14, half * 2, 28, 8)
    ctx.fillStyle = '#211f21f0'
    ctx.fill()
    ctx.strokeStyle = '#e8b9608a'
    ctx.stroke()
    ctx.fillStyle = gold
    ctx.fillText(title, tx, ty)
  }
  ctx.restore()
}

// Use the same samples as the overview so curved transitions and the
// non-uniform lung waypoints keep their original shape.
const regionsToOrgans = {
  肺: 'lung',
  属肺: 'lung',
  肺系: 'trachea',
  大肠: 'colon',
  下络大肠: 'colon',
  胃: 'stomach',
  胃口: 'stomach',
  还循胃口: 'stomach',
  膈: 'diaphragm',
  上膈: 'diaphragm',
  脾: 'spleen',
  小肠: 'bowel',
  心: 'heart',
  心包: 'heart',
  肾: 'kidney',
  膀胱: 'bladder',
  肝: 'liver',
  胆: 'gall',
  脊柱: 'spinal',
  脑: 'brain',
  舌根: 'tongue',
}
export function segmentCourse(full, index) {
  const a = full.labels[index],
    b = full.labels[index + 1]
  const start = sampleAt(full, a[0]),
    end = sampleAt(full, b[0])
  const path = full.path.slice(start, end + 1)
  const organ = regionsToOrgans[b[1]] || regionsToOrgans[a[1]]
  return {
    path,
    surface: full.surface && {
      tree: full.surface.tree,
      palm: full.surface.palm,
      samples: full.surface.samples.slice(start, end + 1),
      stops: [0, end - start],
    },
    screen: path.map(() => new Vector3()),
    labels: [
      [0, a[1], a[2]],
      [b[0] - a[0], b[1], b[2]],
    ],
    organs: organ ? [organ] : [],
  }
}
