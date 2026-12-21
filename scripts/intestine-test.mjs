// Check the exported walls, including the approximation used before a study loads.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MeshoptDecoder as decoder } from 'meshoptimizer'

await decoder.ready
function bundle(name) {
  const bytes = readFileSync('public/models/' + name + '.bin')
  let offset = 4 + bytes.readUInt32LE(0)
  const files = {}
  for (const [key, header] of Object.entries(JSON.parse(bytes.subarray(4, offset)))) {
    const atlas = Array.isArray(header)
    const length = atlas ? header[2] + header[3] : header
    const data = bytes.subarray(offset, offset + length)
    if (key === 'bowel' || key === 'colon')
      files[key] = atlas ? Buffer.concat([Buffer.from(new Uint32Array(header).buffer), data]) : data
    offset += length
  }
  return files
}
function check(key, level, data) {
  const [n, k, v, f] = [0, 4, 8, 12].map((i) => data.readUInt32LE(i))
  const vertices = new Uint8Array(n * 12)
  const indices = new Uint32Array(k)
  decoder.decodeVertexBuffer(vertices, n, 12, data.subarray(16, 16 + v))
  decoder.decodeIndexBuffer(new Uint8Array(indices.buffer), k, 4, data.subarray(16 + v, 16 + v + f))
  const xyz = new Int16Array(vertices.buffer)
  const wall = key === 'bowel' ? 6 : 19
  const edges = new Map()
  const used = new Set()
  let triangles = 0,
    degenerate = 0
  function add(i, j) {
    const id = Math.min(i, j) * n + Math.max(i, j)
    // Each undirected edge needs a single incident face on each side.
    const direction = i < j ? 1 : -1
    if (!edges.has(id)) edges.set(id, direction)
    else if (edges.get(id) === -direction) edges.set(id, 0)
    else edges.set(id, NaN)
    used.add(i)
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2]
    // Capillaries and fat appendages are separate attachments.
    if (level !== 'atlas' && vertices[a * 12 + 10] !== wall) continue
    const dx = xyz[b * 6] - xyz[a * 6],
      dy = xyz[b * 6 + 1] - xyz[a * 6 + 1],
      dz = xyz[b * 6 + 2] - xyz[a * 6 + 2]
    const ex = xyz[c * 6] - xyz[a * 6],
      ey = xyz[c * 6 + 1] - xyz[a * 6 + 1],
      ez = xyz[c * 6 + 2] - xyz[a * 6 + 2]
    if (dy * ez === dz * ey && dz * ex === dx * ez && dx * ey === dy * ex) degenerate++
    add(a, b)
    add(b, c)
    add(c, a)
    triangles++
  }
  let invalid = 0
  for (const value of edges.values()) if (value !== 0) invalid++
  console.log(
    key,
    level,
    triangles,
    'triangles,',
    invalid,
    'unpaired or inconsistent edges,',
    degenerate,
    'degenerate faces',
  )
  assert(triangles > 10000)
  assert.equal(invalid, 0)
  assert.equal(degenerate, 0)
  // 55 individual small-bowel sections after the splice, 5 large-bowel
  // sections. Each is a sealed shell with Euler characteristic two.
  assert.equal(used.size - edges.size + triangles, key === 'bowel' ? 110 : 10)
}
const atlas = bundle('atlas'),
  assembled = bundle('assembled')
for (const name of ['bowel', 'colon']) {
  check(name, 'atlas', atlas[name])
  check(name, 'detail', readFileSync('public/models/' + name + '.bin'))
  check(name, 'assembled', assembled[name])
}
