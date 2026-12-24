// Check the exported walls, including the approximation used before a study loads.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MeshoptDecoder as decoder } from 'meshoptimizer'
import { createServer } from 'vite'
import * as T from 'three'
import { showModel } from '../src/female.js'
import { animateOrgan, moveAnchor } from '../src/organ-motion.js'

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

// Check the actual displayed openings. Source mesh closure alone cannot
// detect two capped tubes overlapping or separating during respiration.
globalThis.document = { getElementById: () => null }
globalThis.fetch = async (path) => new Response(readFileSync('public/' + path))
globalThis.createImageBitmap = async () => ({ close() {} })
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const { loadAssembly } = await server.ssrLoadModule('/src/assembled.js')
const { showDigestiveEnds } = await server.ssrLoadModule('/src/digestive-fit.js')
await server.close()
const body = await loadAssembly()
body.attach(new T.Group())

// An exposed rim has one wall face per edge. Restore a second, oppositely
// directed face only when the neighbouring organ has been hidden.
function checkRim(g, { neighbor, ring }, hidden) {
  showDigestiveEnds(g, hidden)
  const { start, count } = g.drawRange
  const f = g.index.array
  const order = new Map(ring.map((i, j) => [i, j]))
  const edges = new Int8Array(ring.length)
  const closing = new Int8Array(ring.length)
  function edge(i, j) {
    const a = order.get(i)
    if (a === undefined) return
    const b = (a + 1) % ring.length
    if (ring[b] === j) closing[a]++
    if (ring[(a + ring.length - 1) % ring.length] === j) edges[order.get(j)]++
  }
  for (let i = start; i < start + count; i += 3) {
    edge(f[i], f[i + 1])
    edge(f[i + 1], f[i + 2])
    edge(f[i + 2], f[i])
  }
  assert(edges.every((n) => n === 1))
  assert(closing.every((n) => n === Number(hidden.has(neighbor))))
}

function sample(mesh, neighbor, t) {
  const g = mesh.geometry
  const { ring } = g.userData.seams.find((s) => s.neighbor === neighbor)
  animateOrgan(mesh, t ?? 0, t !== null)
  return ring.map((i) => {
    const point = new T.Vector3().fromBufferAttribute(g.attributes.position, i)
    return moveAnchor(mesh, i, point).applyMatrix4(mesh.matrix)
  })
}

const times = [null, ...Array.from({ length: 101 }, (_, i) => i / 5)]
const meshes = ['food', 'stomachShell', 'bowel', 'colon'].map((key) => body.parts.get(key)[0])
const detail = meshes.length
for (const key of meshes.map((m) => m.name)) {
  await body.detail(key, () => {})
  assert.equal(body.full[0].name, key)
  meshes.push(body.full[0])
}
for (const female of [false, true]) {
  for (const m of meshes) {
    showModel(m, female, true)
    for (const s of m.geometry.userData.seams) {
      checkRim(m.geometry, s, new Set([s.neighbor]))
      checkRim(m.geometry, s, new Set())
    }
  }
  for (let a = 0; a < detail - 1; a++) {
    const b = a + 1
    let maxGap = 0
    for (const [left, right] of [
      [a, b],
      [a + detail, b],
      [a, b + detail],
      [a + detail, b + detail],
    ]) {
      const m = meshes[left],
        n = meshes[right]
      for (const t of times) {
        const first = sample(m, n.name, t),
          second = sample(n, m.name, t)
        assert.equal(first.length, second.length)
        assert(first.length >= 16 && first[0].distanceTo(first[first.length / 2]) > 10)
        for (const [i, p] of first.entries())
          maxGap = Math.max(maxGap, p.distanceTo(second[(first.length - i) % first.length]))
      }
    }
    console.log(
      female ? 'female' : 'male',
      meshes[a].name,
      meshes[b].name,
      'max rim mismatch (mm)',
      maxGap.toFixed(6),
    )
    assert(maxGap < 0.001)
  }
}
