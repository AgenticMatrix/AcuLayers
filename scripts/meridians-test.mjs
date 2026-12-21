import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Euler, Quaternion, Vector3 } from 'three'
import { loadGeometry } from '../src/atlas.js'
import { femaleGeometry } from '../src/female.js'
import { registerSurface, fitSurface, pointRotation, exposed } from '../src/meridian-surface.js'

const { points, channels, cunReference } = JSON.parse(readFileSync('src/meridians.json'))
const modeled = points.filter((p) => p.pos)
assert.equal(channels.length, 15)
assert.equal(channels.filter((c) => c.locatingRule).length, 14)
assert.equal(cunReference.length, 8)
assert.equal(points.filter((p) => p.locating?.caution).length, 16)
for (const point of points) {
  assert.equal(Boolean(point.locating), Boolean(point.pos), point.code)
  if (point.pos)
    for (const field of ['posture', 'locate', 'renji', 'guideFormula'])
      assert(point.locating[field]?.trim(), point.code + ' ' + field)
}
assert.equal(new Set(points.map((p) => p.code)).size, 363)
assert.equal(modeled.length, 152)
assert.equal(points.length - modeled.length, 211)
for (const c of channels)
  assert(
    modeled.some((p) => p.channel === c.code),
    c.code,
  )

const { skin } = await loadGeometry(Uint8Array.from(readFileSync('public/models/atlas.bin')).buffer)
const original = skin.index.array.slice()
const registration = registerSurface(skin, points)
assert.deepEqual(skin.index.array, original)
for (const mesh of [skin, femaleGeometry(skin, { skin: true })]) {
  const { tree, pins, lines } = fitSurface(registration, mesh)
  const lookup = new Map(pins.map((pin) => [pin.point.code + '/' + pin.side, pin]))
  assert.equal(lookup.size, 281)
  assert.equal(lines.length, 252)
  assert.equal(new Set(lines.map((l) => l.channel)).size, 14)
  for (const p of modeled) {
    for (const side of p.bilateral ? [1, -1] : [1]) {
      const key = p.code + '/' + side
      const pin = lookup.get(key)
      assert(pin, key)
      if (p.bilateral) assert(pin.position.x * side > 0, key)
      assert(tree.closestPointToPoint(pin.position).distance < 0.001, key + ' detached')
      const { x, y } = pointRotation(tree, pin, 4.5)
      const rotation = new Quaternion().setFromEuler(new Euler(y, x, 0, 'YXZ'))
      const direction = new Vector3(0, 0, 1).applyQuaternion(rotation.invert())
      assert(Math.abs(x - 4.5) <= Math.PI, key + ' long turn')
      assert(exposed(tree, pin, direction), key + ' blocked')
    }
  }
  for (const { channel, from, to, side, path } of lines) {
    assert.notEqual(channel, 'EX')
    for (const [code, end] of [
      [from, path[0]],
      [to, path.at(-1)],
    ]) {
      const pin = lookup.get(code + '/' + side)
      assert.equal(pin.point.channel, channel)
      assert(pin.position.distanceTo(end) < 1.3, code + ' disconnected')
    }
    assert(
      path.every((sample, i) => !i || sample.distanceTo(path[i - 1]) < 10),
      from + '–' + to + ' gap',
    )
    assert(
      path.every((sample) => tree.closestPointToPoint(sample).distance < 1.3),
      from + '–' + to,
    )
  }
  console.log(
    mesh === skin ? 'Male' : 'Female',
    pins.length,
    'surface markers and',
    lines.length,
    'meridian connections verified.',
  )
}
