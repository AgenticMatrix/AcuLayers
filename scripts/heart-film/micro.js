import { ctx as c, scene, ease, PI } from './stage'
import { cells } from './cells'
import { membrane } from './membrane'
import { filament } from './sarcomere'
import { energy } from './energy'

// Grow a second magnification from the highlighted cell and close back onto
// the very same field of tissue. All coordinates below are in the inset.
export function micro(t, focus) {
  const pacer = focus === 'node'
  const mitochondrion = t > 175 && t < 185.3
  const depth = mitochondrion
    ? 1
    : pacer
      ? ease((t - 34) / 1.85) * ease((72.9 - t) / 2.1)
      : ease((t - 120.3) / 2.5) * ease((139.65 - t) / 2.45)
  scene.clear()
  const anchor = depth < 1 ? cells(t, pacer, depth) : [960, 540]
  if (depth <= 0) return
  c.save()
  const x = anchor[0] + (960 - anchor[0]) * depth,
    y = anchor[1] + (540 - anchor[1]) * depth
  const circle = new Path2D()
  circle.arc(x, y, depth * 1080, 0, PI * 2)
  c.clip(circle)
  scene.clear()
  if (mitochondrion) energy(t, ease((t - 176.8) / 6))
  else if (pacer) membrane(t)
  else filament(t)
  c.strokeStyle = '#ffdd99'
  c.lineWidth = 6
  c.stroke(circle)
  c.restore()
}
