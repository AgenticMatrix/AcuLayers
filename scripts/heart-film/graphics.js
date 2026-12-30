import { ctx as c, project, PI, sin, cos, clamp, ease } from './stage'
export const white = '#f0faff',
  aqua = '#65f4df',
  gold = '#ffca72',
  blue = '#81bcff',
  rose = '#ff96a9'
export function type(label, x, y, size, color = white, weight = 550, align = 'left') {
  c.save()
  c.font = weight + ' ' + size + 'px "PingFang SC",sans-serif'
  c.textAlign = align
  c.textBaseline = 'middle'
  c.fillStyle = color
  c.shadowColor = '#020613'
  c.shadowBlur = 10
  c.shadowOffsetY = 2
  c.fillText(label, x, y)
  c.restore()
}
export function plate(x, y, w, h, bg = '#061324dc', r = 18) {
  c.fillStyle = bg
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fill()
}
export function dot(x, y, r, fill) {
  c.fillStyle = fill
  c.beginPath()
  c.arc(x, y, r, 0, 2 * PI)
  c.fill()
}
export function glow(x, y, r, fill) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, fill)
  g.addColorStop(0.28, fill + '82')
  g.addColorStop(1, fill + '00')
  c.save()
  c.globalCompositeOperation = 'lighter'
  dot(x, y, r, g)
  c.restore()
}
export function stroke(pts, color, width = 2) {
  c.beginPath()
  c.strokeStyle = color
  c.lineWidth = width
  c.lineCap = 'round'
  c.lineJoin = 'round'
  for (const [x, y] of pts) c.lineTo(x, y)
  c.stroke()
}
export function tag(p, label, x, y, color = aqua, offset = 0) {
  const [u, v] = project(p),
    side = x < u ? -1 : 1
  const a = x - 18 * side
  const pts = [
    [u, v],
    [a - side * 45, v + offset],
    [a, y],
  ]
  stroke(pts, '#07122099', 6)
  stroke(pts, color, 2.5)
  dot(u, v, 10, '#071220c0')
  dot(u, v, 7, color)
  c.font = '600 38px "PingFang SC"'
  const w = c.measureText(label).width + 32
  plate(x + (side === 1 ? -16 : 16 - w), y - 31, w, 62, '#051222dc', 12)
  type(label, x, y, 38, color, 600, side === 1 ? 'left' : 'right')
}
export function title(i, label, sub, caption) {
  const fade = c.createLinearGradient(0, 0, 0, 1080)
  fade.addColorStop(0, '#020a16c9')
  fade.addColorStop(0.22, '#020b1800')
  fade.addColorStop(0.76, '#020a1800')
  fade.addColorStop(1, '#020914ed')
  c.fillStyle = fade
  c.fillRect(0, 0, 1920, 1080)
  if (i > 0) {
    stroke(
      [
        [83, 68],
        [83, 143],
      ],
      aqua,
      6,
    )
    type('0' + i + '   /   ' + sub, 109, 76, 27, aqua, 550)
    type(label, 106, 135, 45, white, 650)
  }
  type('脉镜   /   分段慢放   ·   非等比例', 1838, 74, 28, '#ccdeeb', 550, 'right')
  if (caption) {
    c.font = '550 47px "PingFang SC"'
    const w = c.measureText(caption).width + 64
    plate(960 - w / 2, 933, w, 86, '#020d1cdb', 17)
    type(caption, 960, 978, 47, white, 550, 'center')
  }
}
export function chart(u, x, y, caption) {
  plate(x, y, 590, 339, '#041425ed', 23)
  type('窦房结细胞膜电位', x + 30, y + 43, 30, white, 600)
  type('示意  /  mV', x + 558, y + 43, 24, '#adbed0', 450, 'right')
  const wave = (t) =>
    t < 0.58
      ? -60 + 20 * ((0.62 * t) / 0.58 + 0.38 * (t / 0.58) ** 5)
      : t < 0.679
        ? -40 + 50 * ease((t - 0.58) / 0.099)
        : 10 - 70 * ease((t - 0.679) / 0.321)
  const Y = (v) => y + 102 - v * 2.27,
    X = (t) => x + 108 + t * 436
  for (const m of [-60, -40, 0]) {
    const color = m === -40 ? gold : '#91acc5'
    type(m === -40 ? '≈−40' : m === 0 ? '0' : '−60', X(0) - 14, Y(m), 23, color, 500, 'right')
    c.setLineDash([6, 7])
    stroke(
      [
        [X(0), Y(m)],
        [X(1), Y(m)],
      ],
      color + '76',
      1.5,
    )
    c.setLineDash([])
  }
  const pts = Array.from({ length: 301 }, (_, j) => [X(j / 300), Y(wave(j / 300))])
  stroke(pts, '#526a82', 3)
  type('阈值', X(0.96), Y(-40) - 21, 23, gold, 500, 'right')
  stroke(pts.slice(0, Math.floor(u * 300) + 1), aqua, 6)
  glow(X(u), Y(wave(u)), 30, aqua)
  dot(X(u), Y(wave(u)), 8, white)
  type(caption, x + 30, y + 294, 28, aqua, 550)
  type('时间 →', x + 554, y + 294, 23, '#9fb6cc', 500, 'right')
}
export function ions(list, x, y) {
  for (const [name, color] of list) {
    dot(x, y, 11, color)
    glow(x, y, 20, color)
    type(name, x + 23, y, 31, white)
    x += 147
  }
}
