import * as T from 'three'
import { scene, render, view, project, seedRandom, rand, skin, batch, sin, cos, ease, mix } from './stage'
import { tag, type, glow, dot, white, aqua, gold } from './graphics'
import { surface } from './protein'

const field = new T.Group()
const hcn = await surface('hcn', ['#e6ac5b', '#ffcb82', '#b37346', '#fcbd68'], true)
const cav = await surface('cav', ['#5bc6ce', '#5eaaa9', '#3781a0'], true)
cav.position.x = 183
field.add(hcn, cav)
seedRandom(5532)
// Staggered lipids in a bilayer shown edge-on. The near leaflet is cut
// back around the pore so the moving tracers can be followed in section.
const lipids = [0, 1, 2].map((j) => batch(skin(['#a06681', '#c88283', '#dd928e'][j], 0, 0.6), 1900, field))
const tails = batch(skin('#a25b53', 0, 0.28), 9700, field)
for (let j = 0; j < 16; j++) {
  for (let i = -45; i <= 74; i++) {
    const x = 5.6 * i + rand() * 1.45,
      z = (2 - j) * 5.2 + rand() * 1.25
    if (Math.hypot(x, z) < 37 || Math.hypot(x - 183, z) < 40) continue
    const h = 1.4 * sin(0.081 * x + 0.03 * z) + 3.1 * cos(0.022 * x - 0.084 * z)
    for (const side of [-1, 1]) {
      const y = h + side * (19.1 + rand() * 1.7)
      lipids[Math.floor(rand() * 3)].put([x, y, z], [2.82, 3.34, 2.81])
      for (let k = 0; k < 2; k++)
        tails.put(
          [x + (k ? 1.18 : -1.18), y - side * 10.25, z + 1.9 * rand() - 1],
          [1.18, 10.84, 1.36],
          [0, 0, 0.24 * rand() - 0.12],
        )
    }
  }
}
for (const b of [...lipids, tails]) b.done()
const colors = ['#ffe69a', '#baa4ff', '#68fff0']
const ions = colors.map((col) => batch(skin(col, 3, 0.8), 130, field, true))
const free = Array.from({ length: 274 }, (_, j) => [
  (rand() - 0.37) * 662,
  (j % 2 ? 1 : -1) * (37 + rand() * 114),
  -125 + rand() * 171,
  j % 2 ? (j % 5 ? 0 : 2) : 1,
])
export function membrane(t) {
  scene.add(field)
  const step = (a, b) => ease((t - a) / (b - a))
  const pan = step(58.6, 62.2)
  const open = step(42.1, 45.3)
  for (const obj of hcn.children) obj.material.uniforms.open.value = open
  for (const obj of cav.children) obj.material.uniforms.open.value = step(62.4, 64.7)
  const r = mix(206 - 49 * step(36, 43), 221, pan) + 28 * sin(pan * Math.PI)
  view(
    [183 * pan, mix(-14, 16, pan), 10],
    r,
    0.13 * cos(0.28 * t) * (1 - open),
    -0.035 * cos(t * 0.22),
    0.038 * sin(t * 0.38),
    10,
  )
  for (const [x, y, z, j] of free) {
    if (Math.abs(x) < 49 || Math.abs(x - 183) < 61) continue
    ions[j].put([x + 4 * sin(t + x), y + 3 * cos(t + x), z], [1.68, 1.68, 1.68])
  }
  const particles = []
  function flux(j, u, sign) {
    const y = sign * (0.5 - u) * (j === 2 ? 206 : 176) + (j === 2 ? 18 : -15)
    const x =
      (j === 2 ? 183 : 0) +
      (j === 0 ? -2 : j === 1 ? 2 : 0) +
      sin(u * 7) * 13 * ease(Math.abs(u - 0.5) * 2) ** 2
    const p = [x, y, 5]
    const radius = 2.36
    ions[j].put(p, [radius, radius, radius])
    particles.push([p, colors[j]])
  }
  if (t > 44.3 && t < 60.2) {
    for (let i = 0; i < 6; i++) {
      const u = (t - 44.3) * 0.335 - i / 6
      if (u > 0) flux(0, u % 1, 1)
    }
    for (let i = 0; i < 2; i++) {
      const u = (t - 44.3) * 0.305 - i / 2
      if (u > 0) flux(1, u % 1, -1)
    }
  }
  if (t > 63.2)
    for (let i = 0; i < 8; i++) {
      const u = (t - 63.2) * 0.43 - i / 8
      if (u > 0) flux(2, u % 1, 1)
    }
  ions.forEach((i) => i.done())
  render(t, true)
  for (const [p, col] of particles) {
    const [x, y] = project(p)
    glow(x, y, 39, col)
    dot(x, y, 10, col)
    dot(x - 2, y - 2, 4, white)
  }
  type('细胞外', 221, 117, 48, white)
  type('细胞内', 221, 958, 48, white)
  if (t < 41.4) tag([-77, 21, 11], '细胞膜', 445, 293, gold)
  if (t >= 41.4 && pan < 0.09) {
    tag([31, 6, 28], 'HCN4 通道', 1421, 243, gold)
    if (t > 44) {
      type('●  钠离子  ↓', 1386, 794, 48, colors[0])
      type('●  钾离子  ↑', 1386, 876, 48, colors[1])
    }
  }
  if (pan > 0.95) {
    tag([209, 4, 22], 'L 型钙通道', 1437, 345, aqua)
    if (t > 63.2) type('●  钙离子  ↓', 1378, 872, 49, aqua)
  }
}
