import { MeshoptEncoder as encoder } from 'meshoptimizer'
import fs from 'node:fs'
await encoder.ready
const manifest = {}
const chunks = []
for (const file of fs.readdirSync('work/processed').sort()) {
  if (file === 'testis.bin') continue // Skip stale output from older builds.
  const buf = fs.readFileSync('work/processed/' + file)
  const n = buf.readUInt32LE(),
    k = buf.readUInt32LE(4)
  const data = new Uint8Array(buf.buffer, buf.byteOffset + 8, n * 12)
  const indices = new Uint32Array(buf.buffer, buf.byteOffset + 8 + n * 12, k)
  const [remap, size] = encoder.reorderMesh(indices, true, true)
  const verts = new Uint8Array(size * 12)
  for (let i = 0; i < n; i++)
    if (remap[i] < size) verts.set(data.subarray(i * 12, i * 12 + 12), remap[i] * 12)
  const v = encoder.encodeVertexBuffer(verts, size, 12),
    f = encoder.encodeIndexBuffer(
      new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength),
      k,
      4,
    )
  manifest[file.split('.')[0]] = [size, k, v.length, f.length]
  chunks.push(v, f)
}
const header = Buffer.from(JSON.stringify(manifest))
const start = Buffer.alloc(4)
start.writeUInt32LE(header.length)
fs.writeFileSync('public/models/atlas.bin', Buffer.concat([start, header, ...chunks]))
