import { readFileSync, writeFileSync } from 'node:fs'
import { MeshoptDecoder } from 'meshoptimizer'
await MeshoptDecoder.ready
const buf = readFileSync('public/models/atlas.bin')
const size = buf.readUInt32LE()
const header = JSON.parse(buf.subarray(4, 4 + size))
let i = 4 + size
for (const [name, [n, k, v, f]] of Object.entries(header)) {
  const data = new Uint8Array(12 * n),
    idx = new Uint8Array(4 * k)
  MeshoptDecoder.decodeVertexBuffer(data, n, 12, buf.subarray(i, i + v))
  MeshoptDecoder.decodeIndexBuffer(idx, k, 4, buf.subarray(i + v, i + v + f))
  i += v + f
  writeFileSync(
    'work/' + name + '.base',
    Buffer.concat([Buffer.from(new Uint32Array([n, k]).buffer), data, idx]),
  )
}
