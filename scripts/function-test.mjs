import assert from 'node:assert/strict'
import { organs } from '../src/data.js'
import { functionFor, organFunctions } from '../src/organ-functions.js'
import { buildFunction } from '../src/function-scene.js'

const ids = organs.map((o) => o.id).filter((id) => id !== 'lung')
assert.deepEqual(Object.keys(organFunctions).sort(), [...ids].sort())
assert.equal(functionFor('lung'), null)
assert.equal(functionFor('pulm'), null)
const titles = new Set()
for (const id of ids) {
  assert.equal(functionFor(id), id)
  const chapter = organFunctions[id]
  assert.equal(chapter.length, 7)
  assert(chapter.every((s) => s.trim().length > 0))
  assert.equal(new Set(chapter.slice(1, 4)).size, 3)
  titles.add(chapter[0])
  const specimen = buildFunction(id)
  assert(specimen.legend.length >= 2)
  const geometries = new Set()
  const pose = (t) => {
    specimen.update(t)
    specimen.group.updateMatrixWorld()
    const frame = []
    specimen.group.traverseVisible((m) => {
      if (!m.isMesh) return
      geometries.add(m.geometry)
      frame.push(...m.matrixWorld.elements)
    })
    assert(frame.length && frame.every(Number.isFinite), id + ' invalid pose at ' + t)
    return frame
  }
  const start = pose(0.16)
  const middle = pose(0.51)
  const end = pose(0.85)
  assert.notDeepEqual(start, middle, id + ' does not advance')
  assert.notDeepEqual(middle, end, id + ' does not reach last stage')
  assert.deepEqual(pose(0.16), start, id + ' cannot seek backwards')
  for (const geometry of geometries) {
    const { array } = geometry.attributes.position
    assert(array.length && array.every(Number.isFinite), id + ' invalid geometry')
  }
}
assert.equal(titles.size, ids.length)
console.log(ids.length, 'organ function scenes checked for geometry, phases and seeking')
