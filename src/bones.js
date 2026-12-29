import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import index from './bone-index.json' with { type: 'json' }
import { ossicle } from './ossicles.js'
import { moveChestPoint } from './organ-motion.js'

// The model also contains teeth, cartilage, intervertebral discs and
// variable sesamoids. Keep them searchable outside the adult count.
const groups = [
  '脑颅',
  '面颅',
  '听小骨',
  '舌骨',
  '脊柱',
  '胸廓',
  '上肢',
  '腕骨',
  '掌骨',
  '指骨',
  '下肢',
  '跗骨',
  '跖骨',
  '趾骨',
]
const levels = { 颈: 'C', 胸: 'T', 腰: 'L' }
const extra = {
  第1颈椎: '寰椎',
  第2颈椎: '枢椎',
  第7颈椎: '隆椎',
  髋骨: '髂骨 耻骨 坐骨',
  髌骨: '膝盖骨',
  胸骨: '胸骨柄 胸骨体 剑突',
  肩胛骨: '肩胛',
  锁骨: '锁子骨',
  下鼻甲: '下鼻甲骨',
}
const numerals = '一 二 三 四 五 六 七 八 九 十 十一 十二'.split(' ')
const rows = [...index]
for (const side of ['左', '右'])
  for (const bone of ['锤骨', '砧骨', '镫骨']) rows.push(['听小骨', side + bone, 'ear', []])

export const bones = rows.map(([group, name, part, runs]) => {
  const base = name.replace(/^[左右]/, '')
  const segment = name.match(/^第(\d+)([颈胸腰])椎$/)
  const level = segment ? levels[segment[2]] + segment[1] : ''
  const aliases = [
    level,
    extra[base],
    group,
    base.replace('第', ''),
    name.replace('第', '').replace('肋骨', '肋'),
    name.replace('拇趾', '大脚趾').replace('小趾', '第5趾'),
    name.replace('手舟骨', '腕舟骨').replace('豌豆骨', '豆骨'),
    name.replace(/\d+/, (n) => numerals[Number(n) - 1]),
    name.replace('第', ''),
    name.replace('拇趾', '𧿹趾').replace('环指', '无名指'),
  ].filter(Boolean)
  const tab =
    part !== 'skeleton'
      ? 1
      : group === '胸廓' || group === '肋软骨' || level.startsWith('T') || /^T\d+–T/.test(name)
        ? 2
        : 0
  return { group, name, part, runs, level, aliases, tab, standard: groups.includes(group) }
})
export const matchesBone = (bone, term) =>
  [bone.name, ...bone.aliases].some((s) => s.toLowerCase().includes(term))
export const byBone = new Map(bones.map((b) => [b.name, b]))
export const boneGroups = [...groups, '足部籽骨', '牙齿', '椎间盘', '肋软骨']
export const boneCount = bones.filter((b) => b.standard).length

// Both sexes use the same indices. Only the positions change on registration.
function indices(geometry, entries) {
  const source = geometry.index.array
  let size = 0
  for (const { runs } of entries) for (let i = 1; i < runs.length; i += 2) size += runs[i] * 3
  const array = new Uint32Array(size)
  let offset = 0
  for (const { runs } of entries) {
    for (let i = 0; i < runs.length; i += 2) {
      const start = 3 * runs[i],
        count = 3 * runs[i + 1]
      array.set(source.subarray(start, start + count), offset)
      offset += count
    }
  }
  return new T.BufferAttribute(array, 1)
}

// A dedicated index draws the selected faces without cutting the continuous
// thorax or cranium. Share all attributes, including the cartilage mask.
export function subset(source, entries) {
  const g = new T.BufferGeometry()
  for (const [key, attr] of Object.entries(source.attributes)) g.setAttribute(key, attr)
  g.setIndex(indices(source, entries))
  const box = new T.Box3(),
    p = new T.Vector3()
  for (const vertex of g.index.array) box.expandByPoint(p.fromBufferAttribute(g.attributes.position, vertex))
  g.boundingBox = box
  return g
}

const cache = new WeakMap()
export function regions(body) {
  const atlas = body.geometry
  if (cache.has(atlas.skeleton)) return cache.get(atlas.skeleton)
  const items = new Map()
  const p = new T.Vector3()
  for (const bone of bones) {
    const g = bone.part === 'ear' ? ossicle(bone.name, body) : subset(atlas[bone.part], [bone])
    const center = g.boundingBox.getCenter(new T.Vector3())
    const size = g.boundingBox.getSize(new T.Vector3())
    const aim = center.clone()
    if (bone.name.endsWith('肋骨')) {
      aim.x += Math.sign(aim.x) * size.x * 0.34
      aim.z += size.z * 0.25
    }
    if (bone.name.endsWith('髋骨')) aim.y += size.y * 0.26
    if (bone.name === '下颌骨') aim.y -= size.y * 0.35
    const point = new T.Vector3()
    let nearest = Infinity
    for (const vertex of g.index.array) {
      p.fromBufferAttribute(g.attributes.position, vertex)
      const distance = p.distanceToSquared(aim) - p.z * size.z * 0.32
      if (distance < nearest) {
        nearest = distance
        point.copy(p)
      }
    }
    const samples = [point]
    const faces = g.index.array,
      pos = g.attributes.position
    // Additional face centres let the same bone be labelled from behind.
    for (let j = 0; j < 18; j++) {
      const i = 3 * Math.floor(((j + 0.5) * faces.length) / 54)
      const sample = new T.Vector3()
      for (let k = 0; k < 3; k++) sample.add(p.fromBufferAttribute(pos, faces[i + k]))
      samples.push(sample.divideScalar(3))
    }
    items.set(bone.name, {
      bone,
      g,
      center,
      size,
      point,
      samples,
      box: g.boundingBox.clone().expandByScalar(7),
    })
  }
  cache.set(atlas.skeleton, items)
  return items
}

// Narrow phase in model space, with the same chest excursion as the shader.
// Bounding boxes only reject misses. A hit requires an actual surface triangle.
export function hitBone(ray, items, chest) {
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3(),
    hit = new T.Vector3()
  let best = Infinity,
    result
  for (const item of items) {
    if (!ray.intersectsBox(item.box)) continue
    const pos = item.g.attributes.position,
      f = item.g.index.array
    const moves = item.box.max.y > 840 && item.box.min.y < 1430 && item.bone.part === 'skeleton'
    for (let i = 0; i < f.length; i += 3) {
      a.fromBufferAttribute(pos, f[i])
      b.fromBufferAttribute(pos, f[i + 1])
      c.fromBufferAttribute(pos, f[i + 2])
      if (moves) {
        moveChestPoint(a, chest)
        moveChestPoint(b, chest)
        moveChestPoint(c, chest)
      }
      if (!ray.intersectTriangle(a, b, c, true, hit)) continue
      const d = ray.origin.distanceToSquared(hit)
      if (d < best) {
        best = d
        result = item
      }
    }
  }
  return result
}

// Test all the other bones as well as the far side of the bone itself.
// Indirect traversal preserves triangle order for both atlas registrations.
const trees = new WeakMap()
export function labelSurfaces(geometries) {
  const surfaces = geometries.map((g) => {
    if (!trees.has(g)) trees.set(g, new MeshBVH(g, { indirect: true }))
    return trees.get(g)
  })
  const ray = new T.Ray()
  return (item, direction) => {
    ray.direction.copy(direction)
    let best,
      min = Infinity
    for (const sample of item.samples) {
      const d = sample.distanceToSquared(item.point)
      if (d >= min) continue
      ray.origin.copy(sample).addScaledVector(direction, 0.08)
      if (surfaces.some((tree) => tree.raycastFirst(ray, T.DoubleSide, 0, 2200))) continue
      best = sample
      min = d
      if (!d) break
    }
    return best
  }
}
