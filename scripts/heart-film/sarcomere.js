import * as T from 'three'
import { scene, render, view, project, cos, ease, vec } from './stage'
import { tag, type, glow, dot, white, aqua, gold } from './graphics'
import { surface } from './protein'

const root = new T.Group(),
  thin = await surface('filament', [
    '#e79068',
    '#d36950',
    '#90b4ed',
    '#a4b4f9',
    '#53c1b3',
    '#47bdb8',
    '#e6aa57',
  ])
root.add(thin)
const motor = thin.children.find((m) => m.userData.id === 12)
const pivot = vec(65, -39, 19)
const labelPoint = vec(65, -70, 25)
const binding = vec(-31, 44, -38)
// Anchor the label to the exposed strand even as it rolls across actin.
const strand = thin.children.filter((m) => m.userData.id === 2 || m.userData.id === 3)
function strandLabel() {
  let best = -Infinity,
    point
  const p = vec()
  for (const m of strand) {
    const positions = m.geometry.attributes.position
    for (let n = 0; n < positions.count; n += 3) {
      p.fromBufferAttribute(positions, n)
      if (Math.abs(p.x - 31) > 4) continue
      p.applyMatrix4(m.matrixWorld)
      if (p.z > best) {
        best = p.z
        point = p.toArray()
      }
    }
  }
  return point
}
export function filament(t) {
  scene.add(root)
  const step = (a, b) => ease((t - a) / (b - a))
  const bind = step(123.1, 125.55),
    shift = step(125.7, 129)
  const pull = step(133.6, 135.44),
    release = step(136.04, 136.96),
    catching = step(130.15, 132.56)
  const angle = 1.49 - 0.74 * step(128.1, 131.38)
  root.rotation.x = angle
  for (const m of thin.children)
    if (m.userData.id === 2 || m.userData.id === 3) m.rotation.x = 0.34 * (1 - shift)
  const drag = 42 * pull
  thin.position.x = drag
  // Swing around the actin interface. The head follows its contact until detachment.
  motor.rotation.z = 0.29 * catching - 0.29 - 0.56 * pull
  motor.position.copy(pivot).sub(pivot.clone().applyQuaternion(motor.quaternion))
  motor.position.addScaledVector(vec(-7, -71, 16), 1 - catching + release)
  const s = step(127.8, 131.8)
  view(
    [-19 + 66 * s + drag * 0.16, 7 - 31 * s, 8],
    193 - 35 * step(122, 126) + 52 * s,
    0.12 * cos(0.48 * t),
    -0.068,
    0.05,
    9,
  )
  render(t, true)
  const target = thin.localToWorld(binding.clone())
  if (t < 129.4) {
    tag(thin.localToWorld(vec(-43, 25, -37)).toArray(), '肌钙蛋白', 443, 213, aqua)
    const xy = project(target.add(vec(0, 95 * (1 - bind), 0)).toArray())
    glow(...xy, 48 + bind * 22, aqua)
    dot(...xy, 17, aqua)
    dot(xy[0] - 4, xy[1] - 5, 6, white)
    if (t < 126.2) type('●  钙离子', 1287, 809, 49, aqua)
    if (t > 126) tag(strandLabel(), '原肌球蛋白', 1390, 246, '#b9c9ff')
  } else {
    tag(thin.localToWorld(vec(-30, 7, 12)).toArray(), '细肌丝', 368, 184, '#ffad8d')
    if (t > 131.02) tag(motor.localToWorld(labelPoint.clone()).toArray(), '肌球蛋白头部', 1426, 872, gold)
    if (t > 132.15 && t < 136.24)
      glow(
        ...project(thin.localToWorld(pivot.clone()).toArray()),
        59 * step(132.15, 132.63) * (1 - step(135.5, 136.24)),
        gold,
      )
  }
}
