import * as T from 'three'

// Cut both faces of the assembled diaphragm and join the two rims.
// The ellipse follows the oblique sweep of the distal oesophagus in the
// atlas (mm). Keep the adjacent caval opening separate. Clip before binding
// breathing so that every new vertex moves with the surrounding muscle.
export function fitHiatus(mesh) {
  const g = mesh.geometry,
    { position, kind, ambient, relief } = g.attributes
  const d = new Array(position.count)
  const p = new T.Vector3()
  function field(p) {
    const z = p.z - 10
    return Math.max(Math.hypot((p.x - 22.7 - 0.3 * z) / 14.5, z / 13.8) - 1, 1210 - p.y)
  }
  for (let i = 0; i < position.count; i++)
    d[i] = field(p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrix))
  const extra = [],
    indices = [],
    edges = new Map(),
    next = new Map()
  const data = (i) => extra[i - position.count]
  const source = (i) => (i < position.count ? i : data(i).source)
  const local = (i) => (i < position.count ? new T.Vector3().fromBufferAttribute(position, i) : data(i).point)
  const midpoints = new Map()
  const edgeId = (a, b) => Math.min(a, b) + ':' + Math.max(a, b)
  function cut(a, b, mid = false) {
    const cache = mid ? midpoints : edges
    const key = edgeId(a, b)
    if (cache.has(key)) return cache.get(key)
    const t = mid ? 0.5 : d[a] / (d[a] - d[b])
    const point = local(a).clone().lerp(local(b), t)
    const i = position.count + extra.length
    extra.push({ point, source: source(a) })
    if (mid) d[i] = field(p.copy(point).applyMatrix4(mesh.matrix))
    cache.set(key, i)
    return i
  }
  const tri = g.index.array
  for (let i = 0; i < tri.length; i += 3) {
    const a = tri[i],
      b = tri[i + 1],
      c = tri[i + 2]
    if (Math.min(d[a], d[b], d[c]) > 1.4) {
      indices.push(a, b, c)
      continue
    }
    clip(a, b, c)
  }
  // On the simplified specimen, a single edge can span most of the
  // opening. Bisect shared edges locally before clipping either face.
  function clip(a, b, c) {
    if (d[a] < 0 && d[b] < 0 && d[c] < 0) return
    const vertices = [a, b, c]
    if (position.count < 100000 && Math.min(d[a], d[b], d[c]) < 0.3) {
      let j = -1,
        longest = 8
      for (let k = 0; k < 3; k++) {
        const v = vertices[k],
          w = vertices[(k + 1) % 3]

        const dist = local(v).distanceToSquared(local(w))
        if (dist > longest) {
          j = k
          longest = dist
        }
      }
      if (j >= 0) {
        const v = vertices[j],
          w = vertices[(j + 1) % 3],
          other = vertices[(j + 2) % 3]
        const m = cut(v, w, true)
        clip(v, m, other)
        clip(m, w, other)
        return
      }
    }
    if (d[a] >= 0 && d[b] >= 0 && d[c] >= 0) {
      indices.push(a, b, c)
      return
    }
    const face = []
    let enter, leave
    for (let j = 0; j < 3; j++) {
      const v = vertices[j],
        w = vertices[(j + 1) % 3]
      if (d[v] >= 0) face.push(v)
      if (d[v] < 0 === d[w] < 0) continue
      const u = cut(v, w)
      face.push(u)
      if (d[v] < 0) leave = u
      else enter = u
    }
    next.set(leave, enter)
    for (let j = 2; j < face.length; j++) indices.push(face[0], face[j - 1], face[j])
  }
  const rims = []
  while (next.size) {
    const start = next.keys().next().value,
      loop = []
    let i = start
    do {
      if (!next.has(i)) throw Error('Open diaphragm cut')
      loop.push(i)
      const j = next.get(i)
      next.delete(i)
      i = j
    } while (i !== start)
    if (kind.getX(data(start).source) === 7) rims.push(loop)
    else {
      // Close the fine surface strands at the margin.
      const center = new T.Vector3()
      for (const j of loop) center.add(data(j).point)
      const cap = position.count + extra.length
      extra.push({ point: center.divideScalar(loop.length), source: data(start).source })
      loop.forEach((v, j) => indices.push(v, loop[(j + 1) % loop.length], cap))
    }
  }
  if (rims.length !== 2) throw Error('Unexpected diaphragm layers')
  // Walk in the same angular direction. Upper and lower surfaces have
  // different tessellations, so join the shorter diagonal at each step.
  const [upper, lower] = rims
  lower.reverse()
  const distance = (a, b) => data(a).point.distanceToSquared(data(b).point)
  const start = lower.reduce(
    (best, v, k) => (distance(v, upper[0]) < distance(lower[best], upper[0]) ? k : best),
    0,
  )
  const u = (i) => upper[i % upper.length],
    l = (j) => lower[(j + start) % lower.length]
  for (let i = 0, j = 0; i < upper.length || j < lower.length; ) {
    if (j === lower.length || (i < upper.length && distance(u(i + 1), l(j)) < distance(u(i), l(j + 1)))) {
      indices.push(u(i), u(i + 1), l(j))
      i++
    } else {
      indices.push(u(i), l(j + 1), l(j))
      j++
    }
  }
  for (const attr of [position, kind, ambient, relief]) {
    const values = new attr.array.constructor((position.count + extra.length) * attr.itemSize)
    values.set(attr.array)
    extra.forEach(({ point, source }, j) => {
      const index = position.count + j
      if (attr === position) point.toArray(values, index * 3)
      else values[index] = attr.array[source]
    })
    const name =
      attr === position ? 'position' : attr === kind ? 'kind' : attr === ambient ? 'ambient' : 'relief'
    g.setAttribute(name, new T.BufferAttribute(values, attr.itemSize, attr.normalized))
  }
  // Carry bisections into the neighbouring uncut triangles. Otherwise
  // animation could open cracks along T-junctions in the coarse mesh.
  if (!midpoints.size) {
    g.setIndex(indices)
    return
  }
  const result = []
  function stitch(a, b, c) {
    const m = midpoints.get(edgeId(a, b))
    if (m !== undefined) {
      stitch(a, m, c)
      stitch(m, b, c)
    } else if (midpoints.has(edgeId(b, c))) stitch(b, c, a)
    else if (midpoints.has(edgeId(c, a))) stitch(c, a, b)
    else result.push(a, b, c)
  }
  for (let i = 0; i < indices.length; i += 3) stitch(indices[i], indices[i + 1], indices[i + 2])
  g.setIndex(result)
}
