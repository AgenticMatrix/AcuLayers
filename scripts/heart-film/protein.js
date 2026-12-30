import * as T from 'three'
import { mesh, skin } from './stage'

// Positions, outward normals and local ambient visibility from surfaces.py.
export async function surface(name, colors, channel = false) {
  const parent = new T.Group()
  const response = await fetch('/work/beat/structures/' + name + '.bin')
  if (!response.ok) throw Error('Prepare ' + name + ' with scripts/heart-film/surfaces.py')
  const bytes = await response.arrayBuffer()
  for (let off = 0; off < bytes.byteLength; ) {
    const [id, n, count] = new Uint32Array(bytes, off, 3)
    const data = new T.InterleavedBuffer(new Float32Array(bytes, off + 12, n * 7), 7)
    const geo = new T.BufferGeometry()
    for (const [attr, size, i] of [
      ['position', 3, 0],
      ['normal', 3, 3],
      ['ao', 1, 6],
    ])
      geo.setAttribute(attr, new T.InterleavedBufferAttribute(data, size, i))
    off += 12 + n * 28
    geo.setIndex(new T.BufferAttribute(new Uint32Array(bytes, off, count), 1))
    off += count * 4
    const m = skin(colors[id] || colors.at(-1), 0, 0.62)
    m.uniforms.open = { value: 0 }
    m.vertexShader =
      'attribute float ao; varying float shade;\n' + m.vertexShader.replace('p=q.xyz;', 'p=q.xyz;shade=ao;')
    m.fragmentShader =
      'varying float shade;uniform float open;\n' +
      m.fragmentShader
        .replace(
          'vec2 st=p.xy',
          ` ${channel ? 'if(p.z>0. && abs(p.x)<open*(5.+p.z*.77)) discard;' : ''}
 vec2 st=.041*p.xy`,
        )
        .replace('vec2(.32,.51)*p.z', 'vec2(.32,.51)*p.z*.041')
        .replace('vec4(col,1.)', 'vec4(col*shade,1.)')
        .replace('normalize(norm)*(gl_FrontFacing?1.:-1.)', 'normalize(norm)')
    const obj = mesh(geo, m, parent)
    obj.userData.id = id
  }
  return parent
}
