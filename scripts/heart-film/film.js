import timeline from './timeline.json'
import { capture, ctx as c, ease, mix, clamp } from './stage'
import { title, type, chart, stroke, gold, white } from './graphics'
import { macro } from './macro'
import { micro } from './micro'

const chapters = [
  [0, '心脏为什么能持续跳动？', '追踪一次心跳'],
  [3, '起搏细胞如何自己放电？', '窦房结'],
  [11, '信号怎样传到心室？', '心脏传导系统'],
  [14, '电信号怎样释放钙？', '左心室壁'],
  [17, '细胞缩短怎样推动血液？', '肌丝与心室'],
  [22, '心脏怎样准备下一跳？', '舒张与充盈'],
]
function lens(q, scale, t, focus) {
  const x = mix(q[0], 1297, scale),
    y = mix(q[1], 528, scale),
    h = 704 * scale,
    w = 1116 * scale
  c.save()
  c.globalAlpha = ease(scale * 3)
  const a = x - w / 2
  const edge = Math.max(y - h * 0.38, Math.min(y + h * 0.38, q[1]))
  stroke([q, [a, edge]], '#ffd182cc', 2.8)
  const rim = new Path2D()
  rim.roundRect(a, y - h / 2, w, h, Math.min(35, w * 0.42))
  c.save()
  c.clip(rim)
  c.translate(x, y)
  c.scale(h / 1080, h / 1080)
  c.translate(-960, -540)
  micro(t, focus)
  c.restore()
  c.strokeStyle = '#fcd494ae'
  c.lineWidth = 2
  c.stroke(rim)
  c.globalAlpha = ease((scale - 0.76) / 0.24)
  const label = focus === 'node' ? '窦房结' : '左心室壁'
  const detail =
    t > 175 && t < 185.3
      ? '线粒体'
      : t > 121.6 && t < 138.5
        ? '肌丝'
        : t > 35 && t < 72
          ? '细胞膜'
          : focus === 'node'
            ? '起搏细胞'
            : '心室肌细胞'
  type(label + '   /   ' + detail, 756, 133, 32, gold, 600)
  c.restore()
}
function voltage(t) {
  let u
  if (t < 183)
    u =
      t < 44
        ? 0.037 * ease((t - 30) / 14)
        : t < 63
          ? 0.037 + 0.543 * clamp((t - 44) / 19)
          : 0.58 + 0.099 * ease((t - 63) / 5.9)
  else u = t < 191.6 ? 0.679 + 0.321 * ease((t - 188.3) / 3.3) : 0.58 * ease((t - 191.6) / 3.8)
  const text =
    u < 0.06
      ? '膜内相对膜外带负电'
      : u < 0.55
        ? '正电荷净流入，电压升高'
        : u < 0.586
          ? '达到放电阈值'
          : u <= 0.6791
            ? '钙内流，电压快速上升'
            : '钾外流，电压回落'
  chart(u, 77, 550, text)
}

window.frame = (frame) => {
  const i = timeline.findIndex((s) => s.end > frame),
    shot = timeline[i],
    t = frame / 24
  const sub = shot.cues.filter((x) => x[0] <= t + 0.09).at(-1)?.[1]
  const between = (a, b, d = 1.9) => ease((t - a) / d) * ease((b - t) / d)
  const zoom =
    between(15.6, 79.6, 2.15) +
    between(100.1, 146.7, 2.2) +
    between(175.5, 185.2, 1.6) +
    between(185.3, 196.4, 1.5)
  const graph = between(24.8, 72.6, 1.45) + between(186.2, 196.1, 1.1)
  const focus = t < 81 || t >= 185.3 ? 'node' : 'wall'
  const q = macro(t, zoom, graph, focus)
  if (zoom > 0) lens(q, zoom, t, focus)
  if (graph > 0) {
    c.save()
    c.globalAlpha = graph
    c.translate(0, 28 * (1 - graph))
    voltage(t)
    c.restore()
  }
  const k = chapters.filter(([n]) => i >= n).length
  const [, label, topic] = chapters[k - 1]
  title(k, label, topic, frame > 4904 ? null : sub)
  if (t > 146.7 && t < 175.5) {
    const v = t < 152.93 ? '心室升压' : t < 159.68 ? '射血' : t < 171.8 ? '心室舒张' : '心室充盈'
    const msg =
      t < 152.93
        ? '左心室压力上升'
        : t < 159.68
          ? '左心室压力超过主动脉压力'
          : t < 171.8
            ? '左心室压力下降'
            : '左心房压力高于左心室压力'
    type(v, 108, 730, 47, gold, 600)
    type(msg, 108, 794, 33, white)
  }
  if (t > 196.5) {
    const steps = ['起搏', '传导', '射血', '充盈']
    for (let n = 0; n < 4; n++) {
      const active = t > [196.5, 197.85, 199, 200][n]
      type(steps[n], 1570, 350 + 102 * n, 46, active ? gold : '#849aaf', active ? 650 : 450)
      if (n < 3)
        stroke(
          [
            [1616, 386 + n * 102],
            [1616, 412 + n * 102],
          ],
          active ? gold : '#485968',
          3,
        )
    }
  }
  if (frame > 4910) {
    c.fillStyle = 'rgba(2,11,24,' + ease((frame - 4910) / 22) + ')'
    c.fillRect(0, 0, 1920, 1080)
  }
  return capture()
}
