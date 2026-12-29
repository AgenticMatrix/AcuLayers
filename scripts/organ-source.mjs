// Read the same registered positions as the atlas, after thoracic and digestive fitting.
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
import * as T from 'three'
import { Vasculature, rings as sweepRings } from '../src/vessels.js'
import { regionalParent, regionalOrigin, regionalBeds } from '../src/regional-beds.js'
import { territory } from '../src/perfusion.js'

export async function sources(placement) {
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
  const assembly = await loadAssembly(placement)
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
  return { assembly, vessels, meshes, loadHeart }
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
  const faces = []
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
      faces.push(nodes)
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
    group.faces = []
    node.group = group
    for (const a of group)
      for (const b of a.neighbors)
        if (!b.group) {
          group.push(b)
          b.group = group
        }
    groups.push(group)
  }
  for (const face of faces) face[0].group.faces.push(face)
  return groups.sort((a, b) => b.length - a.length)
}
// Heart-local landmarks follow the anterior coronary grooves in heart.js.
// Each track goes from the aortic root or right atrial end of the coronary
// sinus to distal myocardium. Numeric entries are shared branch indices.
export const coronaryTracks = [
  [
    [-4, 23, 16],
    [2, 19, 15],
    [10, 12, 17],
    [13, -0.8, 22.6],
    0,
    [16.1, -23.1, 29.4],
    1,
    [25.1, -46.4, 25.2],
    2,
  ],
  [[-12, 23, 17], [-15, 17, 18], [-15.1, 6.5, 19.6], 3, [-25.8, -7.3, 22.6], [-29.7, -16, 20.2], 4],
  [
    [-19, 1, 1],
    [-13, -1, -12],
    [3, -4, -19],
    [20, -5, -17],
    [31, -4, -6],
    [28, 1, 10],
    [17, 4, 17],
    [8.5, 5.9, 18.5],
    5,
    [10.5, -11.5, 28.4],
    6,
    [12.5, -30.4, 29.1],
    [15.8, -38.5, 26.5],
    7,
  ],
]
// Diagonal, ventricular and marginal branches follow the anterior
// epicardial surface of the moving specimen. The first entry of a side
// track is an existing tap, the last continues into the myocardium.
export const coronaryBranches = [
  [0, [18, -14, 27.8], [22, -17, 27.4], 8, [32, -25, 25.4], 9],
  [8, [28, -28, 27.2], 10],
  [1, [26, -37, 28.2], [33, -40, 26.2], 11],
  [0, [10, -17, 30.8], [4, -19, 33.4], 12, [0.4, -30, 33.5], 13],
  [3, [-20, -5, 27.2], [-17, -8, 30.4], 14, [-13, -20, 33.2], 15],
  [14, [-10, -13, 33.7], 16],
  [4, [-28, -26, 20.1], 17, [-17, -34, 24.6], 18],
  [17, [-22, -36, 22.5], 19],
  [5, [4, -1, 26], [-4, -2, 30.2], 20, [-21, -4, 26], 21],
  [6, [18, -23, 29.2], [21, -27, 29.5], 22, [33, -33, 26.3], 23],
  [7, [13, -47, 25.4], [4, -43, 28.2], 24, [-10, -36, 31], 25],
]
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
      ['A', 27, -21, 26.9],
      ['A', 39, -33, 22.6],
      ['A', 30, -35, 27.4],
      ['A', 42, -47, 21.6],
      ['A', 2, -23, 33.3],
      ['A', -2, -38, 31.1],
      ['A', -15, -13, 32.6],
      ['A', -9, -28, 33.3],
      ['A', -4, -16, 34.4],
      ['A', -24, -30, 24.2],
      ['A', -9, -42, 27.1],
      ['A', -17, -43, 20.4],
      ['V', -13, -2, 26.3],
      ['V', -29, -10, 20.5],
      ['V', 26, -30, 28.3],
      ['V', 41, -39, 22],
      ['V', -4, -39, 30.8],
      ['V', -18, -31, 28.6],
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
  const regional = regionalBeds[id]
  const continued = new Set(vessels.paths.flatMap((p) => [p.from, p.confluence]))
  for (const { spans, mesh, type } of vessels.batches.values()) {
    const { position, route, inspiration } = mesh.geometry.attributes
    for (const { path, first, end, sides } of spans) {
      if (regional ? !regionalParent(id, path) : territory(path) !== id || continued.has(path.points.at(-1)))
        continue
      const endRing = end - sides * (path.points.at(-1)[3] > 1 ? 6 : 4)
      // The medial coils are supplied from side branches along the mesentery,
      // not by drawing a chord from a remote terminal on the lateral wall.
      const rings = regional?.levels ? [] : [endRing]
      if (id === 'bowel')
        for (let i = first + 3 * sides; i < endRing - 3 * sides; i += 3 * sides) rings.push(i)
      // Side branches originate on actual cross sections of the parent
      // tube. Select indices by arclength, shared between the two poses.
      if (regional) {
        const centers = regional.levels ? sweepRings(path) : null
        let last = -Infinity
        for (let i = first + sides; i < endRing - 2 * sides; i += sides) {
          if (regional.levels) {
            // Select identical control rings in both subjects.
            const p = centers[(i - first) / sides].pos
            if (!regionalOrigin(id, p)) continue
          }
          if (id === 'chestWall' && Math.abs(route.getX(endRing) - route.getX(i)) > 155) continue
          const arc = route.getX(i) * route.getW(i)
          if (Math.abs(arc - last) < (regional.levels ? 16 : 22)) continue
          rings.push(i)
          last = arc
        }
      }
      for (const ring of rings) {
        const mean = (attr) => {
          const p = vec()
          if (attr) for (let i = 0; i < sides; i++) p.add(vec().fromBufferAttribute(attr, ring + i))
          return p.divideScalar(sides)
        }
        tips.push({
          optional: regional || ring !== endRing,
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
