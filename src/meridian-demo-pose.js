import { Vector3, Euler, Ray, DoubleSide } from 'three'
import { exposed, pointView, viewRotation } from './meridian-surface.js'

// This is a layout for the external props, never a needle trajectory.
// Use the fitted surface on each model. Some reference-only entries are
// projected onto skin and have no usable contact location.
export function acceptsDemo(point, mode) {
  if (point.projection || point.code === 'ST17') return false
  if (mode === 'needle' && point.code === 'CV8') return false
  return mode === 'moxa' || mode === 'needle'
}
const v = (...args) => new Vector3(...args)
function candidates(axis) {
  const u = v(1, 0, 0)
  if (Math.abs(axis.x) > 0.85) u.set(0, 1, 0)
  u.projectOnPlane(axis).normalize()
  const w = axis.clone().cross(u)
  const result = [axis]
  for (const angle of [0.4, 0.78, 1.04]) {
    for (let j = 0; j < 12; j++) {
      const a = (j * Math.PI) / 6
      result.push(
        axis
          .clone()
          .multiplyScalar(Math.cos(angle))
          .addScaledVector(u, Math.sin(angle) * Math.cos(a))
          .addScaledVector(w, Math.sin(angle) * Math.sin(a)),
      )
    }
  }
  return result
}

export function demoPose(tree, pin, mode) {
  const moxa = mode === 'moxa'
  const start = pin.position
  const probe = v()
  // Reserve the swept volume, including the sideways drift of the ember.
  function clear(axis, scale, sway) {
    if (pin.normal.dot(axis) < 0.12 || !exposed(tree, pin, axis)) return false
    for (let h = moxa ? 16 : 2; h <= (moxa ? 142 : 101); h += moxa ? 5 : 3) {
      const radius = moxa ? Math.min(11, h * 0.5) + sway : h < 42 ? 0.68 : 3.7
      probe.copy(start).addScaledVector(axis, h * scale)
      const hit = tree.closestPointToPoint(probe, {}, 0, radius * scale)
      if (hit && hit.distance < radius * scale) return false
    }
    return true
  }
  const outward = pointView(tree, pin)
  const options = [outward, ...candidates(pin.normal)]
  let axis, scale, sway
  for (const size of [1, 0.78, 0.55]) {
    scale = size
    sway = moxa ? 5 : 0
    axis = options.find((d) => clear(d, scale, sway))
    if (!axis && moxa) {
      sway = 0
      axis = options.find((d) => clear(d, scale, 0))
    }
    if (axis) break
  }
  if (!axis) return null

  // Show the full prop in profile without letting the hand, opposite
  // limb, etc. obscure the marker. The user can orbit from here.
  let best = -Infinity,
    eye = outward
  for (const dir of [outward, ...candidates(axis)]) {
    if (!exposed(tree, pin, dir)) continue
    const rot = viewRotation(dir, 0)
    const screen = axis.clone().applyEuler(new Euler(rot.y, rot.x, 0, 'YXZ'))
    const facing = pin.normal.dot(dir)
    let score = 1.55 * screen.y + 1.2 * Math.abs(screen.x) + 1.25 * facing - 0.48 * Math.abs(rot.y)
    if (facing < 0.48) score -= 3
    if (pin.point.region === '手部') {
      // Looking from the thumb side leaves more of the hand in frame.
      score += 0.45 * dir.x * pin.side
    }
    for (const h of [24, 58, 85]) {
      probe.copy(start).addScaledVector(axis, h * scale)
      if (tree.raycastFirst(new Ray(probe, dir), DoubleSide, 0, 2300)) score -= 2
      // A clear silhouette also helps the silver shaft and smoke stand
      // out against the rest of the body at low skin opacities.
      if (h > 24 && !tree.raycastFirst(new Ray(probe, dir.clone().negate()), DoubleSide, 0, 2300))
        score += 0.52
    }
    if (score > best) {
      eye = dir
      best = score
    }
  }
  return { axis, eye, scale, sway }
}
