import * as T from 'three'
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js'
import { oxygen } from './capillary-bed.js'

// Sweep a radius field along the flow paths. Extract the union once, so
// overlapping cylinders and cut ends never show through translucent forks.
// Adjacent tiles share a lattice plane and a one-voxel halo for normals.
export function vesselWall(kind, edges) {
  const pitch = 1.2,
    stride = 44,
    size = stride + 3
  const tiles = new Map()
  const cold = new T.Color(0x597de7),
    warm = new T.Color(0xfa584c)
  for (const { points, source } of edges) {
    for (const { pos, radius, p } of points) {
      const center = pos.clone().divideScalar(pitch)
      const r = radius / pitch
      const lo = center
        .clone()
        .subScalar(r + 3)
        .divideScalar(stride)
        .floor()
      const hi = center
        .clone()
        .addScalar(r + 3)
        .divideScalar(stride)
        .floor()
      const color = cold
        .clone()
        .lerp(warm, source === 'artery' ? 1 : source === 'portal' ? 0 : oxygen(kind, p))
      for (let x = lo.x; x <= hi.x; x++)
        for (let y = lo.y; y <= hi.y; y++)
          for (let z = lo.z; z <= hi.z; z++) {
            const key = [x, y, z].join()
            if (!tiles.has(key))
              tiles.set(key, {
                origin: new T.Vector3(x, y, z).multiplyScalar(stride).subScalar(1),
                samples: [],
              })
            tiles.get(key).samples.push({ center, r, color })
          }
    }
  }

  const mc = new MarchingCubes(size, new T.MeshBasicMaterial(), false, true, 40000)
  mc.isolation = 0
  const { field, palette } = mc
  const patches = []
  let count = 0
  for (const { origin, samples } of tiles.values()) {
    mc.reset()
    field.fill(-10)
    for (const { center, r, color } of samples) {
      const cx = center.x - origin.x,
        cy = center.y - origin.y,
        cz = center.z - origin.z
      const reach = r + 2.5
      const x0 = Math.max(0, Math.ceil(cx - reach)),
        x1 = Math.min(size - 1, Math.floor(cx + reach))
      const y0 = Math.max(0, Math.ceil(cy - reach)),
        y1 = Math.min(size - 1, Math.floor(cy + reach))
      const z0 = Math.max(0, Math.ceil(cz - reach)),
        z1 = Math.min(size - 1, Math.floor(cz + reach))
      for (let z = z0; z <= z1; z++)
        for (let y = y0; y <= y1; y++) {
          const yz = (y - cy) ** 2 + (z - cz) ** 2
          let i = (z * size + y) * size + x0
          for (let x = x0; x <= x1; x++, i++) {
            const f = r - Math.sqrt((x - cx) ** 2 + yz)
            if (f > field[i]) {
              field[i] = f
              palette[3 * i] = color.r
              palette[3 * i + 1] = color.g
              palette[3 * i + 2] = color.b
            }
          }
        }
    }
    mc.update()
    const n = mc.count * 3
    if (!n) continue
    if (n > mc.positionArray.length) throw new Error('毛细血管曲面超过分块容量')
    const position = mc.positionArray.slice(0, n)
    for (let i = 0; i < n; i += 3) {
      position[i] = (origin.x + ((position[i] + 1) * size) / 2) * pitch
      position[i + 1] = (origin.y + ((position[i + 1] + 1) * size) / 2) * pitch
      position[i + 2] = (origin.z + ((position[i + 2] + 1) * size) / 2) * pitch
    }
    patches.push({ position, normal: mc.normalArray.slice(0, n), color: mc.colorArray.slice(0, n) })
    count += n
  }
  mc.geometry.dispose()
  mc.material.dispose()
  const geometry = new T.BufferGeometry()
  for (const key of ['position', 'normal', 'color']) {
    const array = new Float32Array(count)
    let offset = 0
    for (const patch of patches) {
      array.set(patch[key], offset)
      offset += patch[key].length
    }
    geometry.setAttribute(key, new T.BufferAttribute(array, 3))
  }
  return geometry
}
