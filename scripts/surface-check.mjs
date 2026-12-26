import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
import * as T from 'three'
import { loadGeometry } from '../src/atlas.js'

// Each closed, orientable surface has Euler characteristic 2 minus twice
// its number of handles. Check disconnected parts independently.
export function check(label, geometry, expected = [2]) {
  const p = geometry.attributes.position
  const index = geometry.index.array
  const edges = new Map()
  const parent = Uint32Array.from({ length: p.count }, (_, i) => i)
  function root(i) {
    while (i !== parent[i]) i = parent[i] = parent[parent[i]]
    return i
  }
  function edge(i, j) {
    const id = Math.min(i, j) * p.count + Math.max(i, j)
    const direction = i < j ? 1 : -1
    if (edges.has(id)) {
      assert.equal(edges.get(id), -direction, label + ' reversed or non-manifold edge')
      edges.set(id, 0)
    } else edges.set(id, direction)
  }

  const a = new T.Vector3(), b = a.clone(), c = a.clone()
  const volumes = new Float64Array(p.count)
  for (let i = 0; i < index.length; i += 3) {
    const x = index[i], y = index[i + 1], z = index[i + 2]
    parent[root(y)] = parent[root(z)] = root(x)
    a.fromBufferAttribute(p, x)
    b.fromBufferAttribute(p, y)
    c.fromBufferAttribute(p, z)
    const normal = b.sub(a).cross(c.sub(a))
    assert(normal.lengthSq() > 0, label + ' collapsed triangle')
    volumes[x] += normal.dot(a) / 6
    edge(x, y)
    edge(y, z)
    edge(z, x)
  }
  for (const direction of edges.values()) assert.equal(direction, 0, label + ' open edge')
  const components = new Map()
  for (let i = 0; i < p.count; i++) {
    const part = root(i)
    if (!components.has(part)) components.set(part, { volume: 0, euler: 0 })
    const component = components.get(part)
    component.volume += volumes[i]
    component.euler++
  }
  // With every edge paired, E = 3F/2 so V - E + F = V - F/2.
  for (let i = 0; i < index.length; i += 3) components.get(root(index[i])).euler -= 0.5
  const parts = [...components.values()]
  assert(parts.every((c) => c.volume > 0), label + ' inside out')
  assert.deepEqual(parts.map((c) => c.euler).sort(), expected, label + ' disconnected part or tunnel')
  console.log(label, index.length / 3, 'triangles,', parts.length, 'closed components')
}

globalThis.document = { getElementById: () => null }
globalThis.fetch = async (path) => new Response(readFileSync('public/' + path))
globalThis.createImageBitmap = async () => ({ close() {} })
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const { loadAssembly } = await server.ssrLoadModule('/src/assembled.js')
export const { buildStudy } = await server.ssrLoadModule('/src/studies.js')
await server.close()
export const atlas = await loadGeometry()
export const body = await loadAssembly()
body.attach(new T.Group())
