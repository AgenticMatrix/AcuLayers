// Read the same registered positions as the atlas, after thoracic and digestive fitting.
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
import * as T from 'three'
import { Vasculature } from '../src/vessels.js'
import { territory } from '../src/perfusion.js'

export async function sources() {
  globalThis.document = { getElementById: () => null }
  globalThis.fetch = async (path) => new Response(readFileSync('public/' + path))
  globalThis.createImageBitmap = async () => ({ close() {} })
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  const { loadAssembly } = await server.ssrLoadModule('/src/assembled.js')
  const { loadHeart } = await server.ssrLoadModule('/src/heart.js')
  await server.close()
  const assembly = await loadAssembly()
  const root = new T.Group()
  assembly.attach(root)
  const vessels = new Vasculature(root, assembly.fit)
  const heart = new T.Mesh((await loadHeart('heart')).low)
  const meshes = (id) =>
    id === 'heart'
      ? [heart]
      : [...assembly.parts]
          .filter(([key]) => key !== 'tongueMuscles')
          .flatMap(([, ms]) => ms.filter((m) => m.name === id))
  return { assembly, vessels, meshes }
}

// Anatomical material slots only. Ignore decorative vessels, fat and ducts.
const slots = {
  kidney: [12],
  spleen: [13],
  stomach: [19],
  bowel: [6],
  colon: [19],
  gall: [14],
  bladder: [19],
  tongue: [16],
  diaphragm: [7],
  trachea: [4],
  spinal: [18],
  food: [7],
  hindbrain: [19],
  thyroid: [11],
  pituitary: [11, 19],
  adrenal: [3],
  thymus: [19],
  ureter: [2],
  uterus: [19],
  ovary: [20],
  prostate: [11],
}
const vec = () => new T.Vector3()
export function surface(id, meshes) {
  const points = new Map()
  for (const mesh of meshes) {
    const g = mesh.geometry
    const { position, kind, inspiration, contraction } = g.attributes
    const matrix = new T.Matrix3().setFromMatrix4(mesh.matrix)
    const cache = []
    function point(i) {
      if (cache[i]) return cache[i]
      const p = vec().fromBufferAttribute(position, i).applyMatrix4(mesh.matrix)
      const key = p
        .toArray()
        .map((n) => Math.round(n * 100))
        .join()
      if (!points.has(key)) {
        const breath = inspiration ? vec().fromBufferAttribute(inspiration, i).applyMatrix3(matrix) : vec()
        const wave = contraction ? vec().fromBufferAttribute(contraction, i).applyMatrix3(matrix) : vec()
        const phase = contraction?.getW(i) || 0
        points.set(key, { p, breath, wave, phase, normal: vec(), neighbors: new Set() })
      }
      return (cache[i] = points.get(key))
    }
    const count = id === 'brain' ? g.userData.primaryCount : g.index.count
    const tri = new T.Triangle()
    for (let j = 0; j < count; j += 3) {
      const idx = g.index.getX(j)
      if (kind && !slots[id].includes(kind.getX(idx))) continue
      const nodes = [point(idx), point(g.index.getX(j + 1)), point(g.index.getX(j + 2))]
      const n = tri.set(...nodes.map((a) => a.p)).getNormal(vec())
      for (const node of nodes) {
        node.normal.add(n)
        for (const next of nodes) if (next !== node) node.neighbors.add(next)
      }
    }
  }
  const groups = []
  for (const node of points.values()) {
    node.normal.normalize()
    if (node.group) continue
    const group = [node]
    node.group = group
    for (const a of group)
      for (const b of a.neighbors)
        if (!b.group) {
          group.push(b)
          b.group = group
        }
    groups.push(group)
  }
  return groups.sort((a, b) => b.length - a.length)
}
export function terminals(id, vessels) {
  if (id === 'heart') {
    // Points on the three coronary tracks used in heart.js (local mm).
    return [
      ['A', 13.9, -12.4, 27.6],
      ['A', 20.1, -35.7, 27.9],
      ['A', 33.8, -55.7, 20.8],
      ['A', -20.4, 0.6, 22.6],
      ['A', -32.3, -22.8, 16.4],
      ['V', 11.7, 1.4, 21],
      ['V', 13.3, -20.8, 29.2],
      ['V', 20.3, -49.5, 22.2],
    ].map(([type, ...coords]) => ({
      type,
      p: vec().fromArray(coords),
      breath: vec(),
      radius: 0.54,
      arc: 0,
      period: 92,
    }))
  }
  const tips = []
  const continued = new Set(vessels.paths.flatMap((p) => [p.from, p.confluence]))
  for (const { spans, mesh, type } of vessels.batches.values()) {
    const { position, route, inspiration } = mesh.geometry.attributes
    for (const { path, first, end, sides } of spans) {
      if (territory(path) !== id || continued.has(path.points.at(-1))) continue
      const endRing = end - sides * (path.points.at(-1)[3] > 1 ? 6 : 4)
      // The medial coils are supplied from side branches along the mesentery,
      // not by drawing a chord from a remote terminal on the lateral wall.
      const rings = [endRing]
      if (id === 'bowel')
        for (let i = first + 3 * sides; i < endRing - 3 * sides; i += 3 * sides) rings.push(i)
      for (const ring of rings) {
        const mean = (attr) => {
          const p = vec()
          if (attr) for (let i = 0; i < sides; i++) p.add(vec().fromBufferAttribute(attr, ring + i))
          return p.divideScalar(sides)
        }
        tips.push({
          optional: ring !== endRing,
          type,
          p: mean(position),
          breath: mean(inspiration),
          radius: route.getY(ring),
          arc: route.getX(ring) * route.getW(ring),
          period: mesh.material.uniforms.travel.value,
        })
      }
    }
  }
  return tips
}
