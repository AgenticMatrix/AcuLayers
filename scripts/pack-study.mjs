import { MeshoptEncoder as encoder } from 'meshoptimizer'
import fs from 'node:fs'
await encoder.ready
for (const key of process.argv.slice(2)) {
  const buf = fs.readFileSync('work/' + key + '.study')
  const n = buf.readUInt32LE(),
    k = buf.readUInt32LE(4)
  if (buf.length !== 8 + n * 12 + k * 4) throw Error(key + ' malformed index data')
  const data = new Uint8Array(buf.buffer, buf.byteOffset + 8, n * 12)
  const indices = new Uint32Array(buf.buffer, buf.byteOffset + 8 + n * 12, k)
  const [order, size] = encoder.reorderMesh(indices, true, true)
  const vertices = new Uint8Array(size * 12)
  for (let i = 0; i < n; i++)
    if (order[i] < size) vertices.set(data.subarray(i * 12, i * 12 + 12), order[i] * 12)
  const v = encoder.encodeVertexBuffer(vertices, size, 12)
  const f = encoder.encodeIndexBuffer(
    new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength),
    k,
    4,
  )
  const header = Buffer.from(new Uint32Array([size, k, v.length, f.length]).buffer)
  fs.writeFileSync('public/models/' + key + '.bin', Buffer.concat([header, v, f]))
}
