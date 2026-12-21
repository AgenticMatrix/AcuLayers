// Check the actual packed model, after sub-millimetre position quantization.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MeshoptDecoder as decoder } from 'meshoptimizer'
import { Vector3 } from 'three'

function check(name, n, count, vertices, indices) {
  const bytes = new Uint8Array(n * 12)
  const faces = new Uint32Array(count)
  decoder.decodeVertexBuffer(bytes, n, 12, vertices)
  decoder.decodeIndexBuffer(new Uint8Array(faces.buffer), count, 4, indices)
  const xyz = new Int16Array(bytes.buffer)
  const masks = new Uint16Array(bytes.buffer)
  const parent = Uint32Array.from({ length: n }, (_, i) => i)
  function root(i) {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  for (let i = 0; i < count; i += 3) {
    parent[root(faces[i + 1])] = parent[root(faces[i + 2])] = root(faces[i])
  }

  // All suture or cartilage markings must belong to one continuous shell.
  // Check the other individual bones for open edges and collapsed faces too.
  const marked = new Set()
  for (let i = 0; i < n; i++) if (masks[6 * i + 5] > 32767) marked.add(root(i))
  assert.equal(marked.size, 1, name + ' markings missing or disconnected')
  const edges = new Map()
  function edge(i, j) {
    const id = Math.min(i, j) * n + Math.max(i, j)
    const dir = i < j ? 1 : -1
    if (!edges.has(id)) edges.set(id, dir)
    else {
      assert.equal(edges.get(id), -dir, name + ' inconsistent edge')
      edges.set(id, 0)
    }
  }
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  const min = new Vector3(Infinity, Infinity, Infinity)
  const max = min.clone().negate()
  const ribs = [[], []]
  for (let i = 0; i < count; i += 3) {
    const x = faces[i],
      y = faces[i + 1],
      z = faces[i + 2]
    a.fromArray(xyz, 6 * x)
    b.fromArray(xyz, 6 * y)
    c.fromArray(xyz, 6 * z)
    if (marked.has(root(x))) {
      min.min(a).min(b).min(c)
      max.max(a).max(b).max(c)
      // Slice the back of the connected cage 30 mm either side of the spine.
      if (name === 'skeleton' && Math.max(a.z, b.z, c.z) < -10 * 16) {
        const side = a.x > 0 ? 1 : 0
        const plane = (side ? 30 : -30) * 16
        if (Math.min(a.x, b.x, c.x) < plane && Math.max(a.x, b.x, c.x) > plane)
          ribs[side].push(x, y, z)
      }
    }
    assert(b.sub(a).cross(c.sub(a)).lengthSq() > 0, name + ' collapsed triangle')
    edge(x, y)
    edge(y, z)
    edge(z, x)
  }
  for (const dir of edges.values()) assert.equal(dir, 0, name + ' open edge')
  min.divideScalar(16)
  max.divideScalar(16)
  if (name === 'skull') {
    assert(min.x < -65 && max.x > 65 && min.z < -105 && max.z > 75 && max.y > 1700)
  } else {
    assert(min.x < -125 && max.x > 125 && min.y < 1110 && max.y > 1420 && max.z > 100)
    for (const slice of ribs) {
      for (const i of slice) parent[i] = i
      for (let i = 0; i < slice.length; i += 3)
        parent[root(slice[i + 1])] = parent[root(slice[i + 2])] = root(slice[i])
      assert.equal(new Set(slice.map(root)).size, 10, 'expected ten ribs connected to each side')
    }
  }
  console.log(name, edges.size, 'paired edges, closed surface')
}

await decoder.ready
const buf = readFileSync('public/models/atlas.bin')
let offset = 4 + buf.readUInt32LE()
const index = JSON.parse(buf.subarray(4, offset))
assert(index.skull && index.skeleton)
for (const [name, [n, k, v, f]] of Object.entries(index)) {
  if (name === 'skull' || name === 'skeleton')
    check(name, n, k, buf.subarray(offset, offset + v), buf.subarray(offset + v, offset + v + f))
  offset += v + f
}
