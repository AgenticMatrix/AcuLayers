// Check the actual packed airway in the catalogue, body and isolated study.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
import * as T from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { loadGeometry } from '../src/atlas.js'

function check(label, geometry) {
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
  let volume = 0
  for (let i = 0; i < index.length; i += 3) {
    const x = index[i], y = index[i + 1], z = index[i + 2]
    parent[root(y)] = parent[root(z)] = root(x)
    a.fromBufferAttribute(p, x)
    b.fromBufferAttribute(p, y)
    c.fromBufferAttribute(p, z)
    const normal = b.sub(a).cross(c.sub(a))
    assert(normal.lengthSq() > 0, label + ' collapsed triangle')
    volume += normal.dot(a) / 6
    edge(x, y)
    edge(y, z)
    edge(z, x)
  }
  for (const direction of edges.values()) assert.equal(direction, 0, label + ' open airway')
  assert(volume > 0, label + ' inside out')
  assert.equal(new Set(parent.map(root)).size, 1, label + ' disconnected branches')
  assert.equal(p.count - edges.size + index.length / 3, 2, label + ' tunnel through wall')
  console.log(label, index.length / 3, 'triangles, one closed airway tree')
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
const { buildStudy } = await server.ssrLoadModule('/src/studies.js')
await server.close()

// Only the catalogue splits the surface across two keys with a shared rim.
const { trachea, bronchi } = await loadGeometry()
const tree = mergeGeometries([trachea, bronchi])
tree.deleteAttribute('normal')
tree.deleteAttribute('surface')
check('catalogue', mergeVertices(tree))
const body = await loadAssembly()
body.attach(new T.Group())
check('body overview', body.parts.get('trachea')[0].geometry)
await body.detail('trachea', () => {})
check('body detail', body.full[0].geometry)
check('isolated', (await buildStudy('trachea')).geometry)
