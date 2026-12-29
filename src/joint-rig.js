import * as T from 'three'

// The two registered skeletons use the same indices. Label connected
// bones once in the neutral pose so a joint never stretches a long bone.
const cache = new WeakMap()
export function boneSegments(geometry) {
  if (cache.has(geometry)) return cache.get(geometry)
  const p = geometry.attributes.position
  const root = Uint32Array.from({ length: p.count }, (_, i) => i)
  function find(i) {
    while (root[i] !== i) {
      root[i] = root[root[i]]
      i = root[i]
    }
    return i
  }
  const faces = geometry.index.array
  for (let i = 0; i < faces.length; i += 3) {
    const a = find(faces[i])
    root[find(faces[i + 1])] = a
    root[find(faces[i + 2])] = a
  }
  const centers = new Map()
  for (let i = 0; i < p.count; i++) {
    const k = find(i)
    if (!centers.has(k)) centers.set(k, new T.Vector3())
    const point = centers.get(k)
    point.x += p.getX(i)
    point.y += p.getY(i)
    point.z++
  }
  const codes = new Map()
  for (const [k, c] of centers) {
    const x = Math.abs(c.x) / c.z,
      y = c.y / c.z
    const arm = x > 160 && y > 650 && y < 1350
    const leg = x > 22 && x < 190 && y < 790
    const code = arm ? (y < 895 ? 3 : y < 1100 ? 2 : 1) : leg ? (y < 448 ? 5 : 4) : 0
    codes.set(k, code * Math.sign(c.x))
  }
  const values = Int8Array.from(root, (_, i) => codes.get(find(i)))
  cache.set(geometry, values)
  return values
}
export function bindBones(lab, mesh, joint, side) {
  const labels = boneSegments(lab.body.models.male.geometry.skeleton)
  const first = { shoulder: 1, elbow: 2, wrist: 3, hip: 4, knee: 5 }[joint]
  const last = first > 3 ? 5 : 3
  const w = Float32Array.from(labels, (x) => Number(x * side >= first && x * side <= last))
  const g = new T.BufferGeometry()
  for (const key of ['position', 'normal']) g.setAttribute(key, mesh.geometry.attributes[key])
  g.setIndex(mesh.geometry.index)
  g.setAttribute('boneWeight', new T.BufferAttribute(w, 1))
  lab.owned.add(g)
  mesh.geometry = g
}
