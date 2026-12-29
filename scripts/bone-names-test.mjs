import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Ray, Vector2, Vector3 } from 'three'
import { loadGeometry } from '../src/atlas.js'
import { femaleGeometry, femaleLandmark } from '../src/female.js'
import { bones, boneCount, byBone, hitBone, labelSurfaces, matchesBone, regions } from '../src/bones.js'

const buffer = readFileSync('public/models/atlas.bin')
const atlas = await loadGeometry(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length))
assert.equal(boneCount, 206)
assert.equal(byBone.size, bones.length)
assert.equal(bones.filter((b) => b.part === 'ear').length, 6)
assert.equal(bones.filter((b) => b.group === '胸廓').length, 25)
assert.equal(bones.filter((b) => b.group === '脊柱').length, 26)
for (const side of ['左', '右']) {
  const sideCount = (groups) =>
    bones.filter((b) => b.name.startsWith(side) && groups.includes(b.group)).length
  assert.equal(sideCount(['腕骨', '掌骨', '指骨']), 27)
  assert.equal(sideCount(['跗骨', '跖骨', '趾骨']), 26)
  for (let i = 1; i <= 12; i++) assert(byBone.has(side + '第' + i + '肋骨'))
}
for (const [text, name] of [
  ['右第十二肋骨', '右第12肋骨'],
  ['c2', '第2颈椎'],
  ['寰椎', '第1颈椎'],
  ['右无名指中节指骨', '右环指中节指骨'],
])
  assert(matchesBone(byBone.get(name), text))

// Every single packed face has exactly one owner, including non-bone tissues.
for (const part of ['skeleton', 'skull']) {
  const coverage = new Uint8Array(atlas[part].index.count / 3)
  for (const { runs } of bones.filter((b) => b.part === part)) {
    assert(runs.length && runs.length % 2 === 0)
    for (let j = 0; j < runs.length; j += 2) {
      const end = runs[j] + runs[j + 1]
      assert(end <= coverage.length)
      for (let i = runs[j]; i < end; i++) coverage[i]++
    }
  }
  assert(coverage.every((x) => x === 1))
}
for (const female of [false, true]) {
  const geometry = female
    ? { skeleton: femaleGeometry(atlas.skeleton, { skeleton: true }), skull: femaleGeometry(atlas.skull) }
    : atlas
  const regionsByName = regions({ geometry, landmark: (p) => (female ? femaleLandmark(p) : p) })
  const parts = [...regionsByName.values()]
  assert.equal(parts.length, bones.length)
  for (const { bone, center, size, g } of parts) {
    assert(size.length() > 0 && g.index.count > 0, bone.name)
    if (bone.name.startsWith('左')) assert(center.x > 0, bone.name)
    if (bone.name.startsWith('右')) assert(center.x < 0, bone.name)
  }
  for (const group of ['颈椎', '胸椎', '腰椎', '左肋骨', '右肋骨']) {
    const list = parts.filter((i) => i.bone.name.replace(/第\d+/, '') === group)
    for (let i = 1; i < list.length; i++) assert(list[i].center.y < list[i - 1].center.y, list[i].bone.name)
  }
  const direction = new Vector3(0, 0, 1)
  const visible = labelSurfaces([geometry.skull, geometry.skeleton])
  assert(!visible(regionsByName.get('枕骨'), direction))
  for (const name of ['额骨', '右肱骨', '左股骨', '左食指远节指骨', '胸骨', '左第5肋骨']) {
    const item = regionsByName.get(name)
    const point = visible(item, direction)
    assert(point, name)
    const ray = new Ray(point.clone().addScaledVector(direction, 2000), direction.clone().negate())
    const hit = hitBone(ray, parts, new Vector2(0, Number(female)))
    assert.equal(hit?.bone.name, name)
  }
  console.log(
    female ? 'Female' : 'Male',
    boneCount,
    'names, complete triangle coverage and front-view picking verified',
  )
}
