import { MeshoptEncoder as encoder, MeshoptSimplifier as simplifier } from 'meshoptimizer'
import fs from 'node:fs'
await Promise.all([encoder.ready, simplifier.ready])
for (const name of process.argv.length > 2 ? process.argv.slice(2) : ['heart', 'open']) {
  const source = name === 'heart' ? 'tips' : name === 'open' ? 'outflow' : name
  const vertices = fs.readFileSync('work/' + source + '.verts')
  const faces = fs.readFileSync('work/' + source + '.index')
  const count = vertices.length / 16
  const position = new Float32Array(count * 3)
  const attrs = new Float32Array(count * 2)
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) position[3 * i + c] = vertices.readInt16LE(i * 16 + c * 2) / 256
    for (let c = 0; c < 2; c++) attrs[2 * i + c] = vertices.readUInt16LE(i * 16 + 10 + c * 2) / 65535
  }
  const original = new Uint32Array(faces.buffer, faces.byteOffset, faces.length / 4)
  const arrays = []
  function add(indices) {
    const [remap, n] = encoder.reorderMesh(indices, true, true)
    const verts = new Uint8Array(n * 16)
    for (let i = 0; i < count; i++)
      if (remap[i] < n) verts.set(vertices.subarray(i * 16, i * 16 + 16), remap[i] * 16)
    const v = encoder.encodeVertexBuffer(verts, n, 16)
    const f = encoder.encodeIndexBuffer(
      new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength),
      indices.length,
      4,
    )
    arrays.push(v, f)
    return [n, indices.length, v.length, f.length]
  }
  const hd = add(original.slice())
  const [lod] = simplifier.simplifyWithAttributes(
    original,
    position,
    3,
    attrs,
    2,
    [0.06, 0.06],
    null,
    270000,
    0.006,
  )
  const lite = add(lod)
  const jpg = [0, 1, 2].map((i) => fs.readFileSync('work/' + name + i + '.jpg'))
  const sizes = jpg.map((j) => j.length)
  const header = Buffer.from(new Uint32Array([...hd, ...lite, ...sizes]).buffer)
  fs.writeFileSync('public/models/' + name + '.bin', Buffer.concat([header, ...arrays, ...jpg]))
  console.log(name, hd, lite, sizes)
}
