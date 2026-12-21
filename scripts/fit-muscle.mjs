// Reuse the source index order, UVs, neutral fascia mask and all three maps.
// Only the registered positions and normals need an additional asset.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready])
const src = readFileSync('public/models/muscle.bin')
const header = new Uint32Array(src.buffer, src.byteOffset, 11)
const levels = ['high', 'low']
let offset = 44
for (const [i, level] of levels.entries()) {
  const [count, size, v, f] = header.slice(i * 4, i * 4 + 4)
  const pts = new Uint8Array(count * 16)
  MeshoptDecoder.decodeVertexBuffer(pts, count, 16, src.subarray(offset, offset + v))
  writeFileSync('work/muscle-' + level + '.verts', pts)
  const idx = new Uint8Array(size * 4)
  MeshoptDecoder.decodeIndexBuffer(idx, size, 4, src.subarray(offset + v, offset + v + f))
  writeFileSync('work/muscle-' + level + '.idx', idx)
  offset += v + f
}
execFileSync(process.argv[2] || 'work/venv/bin/python', ['scripts/fit-muscle.py'], { stdio: 'inherit' })
const chunks = levels.map((level, i) => {
  const data = readFileSync('work/fit-' + level + '.bin')
  return MeshoptEncoder.encodeVertexBuffer(data, header[i * 4], 12)
})
const meta = new Uint32Array([header[0], header[4], chunks[0].length])
writeFileSync('public/models/muscle-fit.bin', Buffer.concat([Buffer.from(meta.buffer), ...chunks]))
