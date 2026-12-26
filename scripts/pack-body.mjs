// Build registered overview meshes from the same assets as the close-up views.
import { MeshoptEncoder as enc, MeshoptDecoder as dec, MeshoptSimplifier as simp } from 'meshoptimizer'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
await Promise.all([enc.ready, dec.ready, simp.ready])
mkdirSync('work', { recursive: true })
const chunks = [],
  index = {}
function store(key, value) {
  index[key] = value.length
  chunks.push(value)
}
for (const key of ['brain', 'lung', 'liver', 'eyes', 'pancreas']) {
  const b = readFileSync('public/models/' + key + '.bin')
  const header = new Uint32Array(b.buffer, b.byteOffset, 11)
  const start = 44 + header[2] + header[3]
  const end = start + header[6] + header[7]
  const model = b.subarray(start, end)
  let offset = end
  const maps = []
  for (let i = 0; i < 3; i++) {
    const jpg = b.subarray(offset, offset + header[8 + i])
    offset += jpg.length
    writeFileSync('work/material.jpg', jpg)
    const size = [1024, 512, 256][i]
    execFileSync('sips', ['-Z', String(size), 'work/material.jpg', '--out', 'work/map.jpg'])
    maps.push(readFileSync('work/map.jpg'))
  }
  const sizes = new Uint32Array([0, 0, 0, 0, ...header.subarray(4, 8), ...maps.map((j) => j.length)])
  store(key, Buffer.concat([Buffer.from(sizes.buffer), model, ...maps]))
}
const targets = {
  bladder: 19,
  prostate: 18,
  uterus: 37,
  thyroid: 21,
  thymus: 12,
  spinal: 32,
  pituitary: 8,
  adrenal: 16,
  tongue: 20,
  colon: 49,
  bowel: 58,
  kidneys: 29,
  stomachShell: 35,
  spleen: 18,
  gall: 12,
  food: 10,
  ureter: 20,
  diaphragm: 24,
  hindbrain: 21,
  trachea: 54,
}
for (const [key, thousands] of Object.entries(targets)) {
  const b = readFileSync('public/models/' + key + '.bin')
  const [n, k, v, f] = new Uint32Array(b.buffer, b.byteOffset, 4)
  const data = new Uint8Array(n * 12),
    tri = new Uint32Array(k)
  dec.decodeVertexBuffer(data, n, 12, b.subarray(16, 16 + v))
  dec.decodeIndexBuffer(new Uint8Array(tri.buffer), k, 4, b.subarray(16 + v, 16 + v + f))
  const pos = new Float32Array(n * 3)
  const ints = new Int16Array(data.buffer)
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) pos[3 * i + j] = ints[6 * i + j] / 256
  const target = 3000 * thousands
  let indices
  const branching = key === 'trachea' || key === 'ureter'
  if (key === 'bowel' || key === 'colon' || key === 'tongue' || branching) {
    // Retain the changes in normal along tight folds. Reducing by position
    // alone can collapse both sides of a crease onto the same edge.
    // Keep thin branches (including renal calyces) intact in the overview.
    const weight = key === 'tongue' ? 0.7 : branching ? 0.85 : 0.06
    const weights = [weight, weight, weight]
    if (key === 'ureter') weights.push(0.25, 0.25)
    const signed = new Int8Array(data.buffer)
    const stride = weights.length
    const attributes = new Float32Array(n * stride)
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < 3; j++) attributes[stride * i + j] = signed[12 * i + 6 + j] / 127
      if (key === 'ureter') {
        // Normals barely change along a straight duct. A circular embedding
        // of height penalizes long axial edges that fold during contraction.
        const y = pos[3 * i + 1]
        attributes[stride * i + 3] = Math.sin(y)
        attributes[stride * i + 4] = Math.cos(y)
      }
    }
    indices = simp.simplifyWithAttributes(
      tri,
      pos,
      3,
      attributes,
      stride,
      weights,
      null,
      target,
      0.012,
      branching ? [] : ['Prune'],
    )[0]
  } else {
    indices = simp.simplify(tri, pos, 3, target, 0.012, ['Prune'])[0]
  }
  const [order, count] = enc.reorderMesh(indices, true, true)
  const vertices = new Uint8Array(count * 12)
  for (let i = 0; i < n; i++)
    if (order[i] < count) vertices.set(data.subarray(i * 12, i * 12 + 12), order[i] * 12)
  const out = enc.encodeVertexBuffer(vertices, count, 12)
  const idx = enc.encodeIndexBuffer(
    new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength),
    indices.length,
    4,
  )
  const sizes = new Uint32Array([count, indices.length, out.length, idx.length])
  store(key, Buffer.concat([Buffer.from(sizes.buffer), out, idx]))
  console.log(key, indices.length / 3)
}
const json = Buffer.from(JSON.stringify(index))
writeFileSync(
  'public/models/assembled.bin',
  Buffer.concat([Buffer.from(new Uint32Array([json.length]).buffer), json, ...chunks]),
)
