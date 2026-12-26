// Inspect the packed surfaces used in the viewer, including the simplified pair.
import assert from 'node:assert/strict'
import * as T from 'three'
import { showModel } from '../src/female.js'
import { animateOrgan, moveAnchor, motions } from '../src/organ-motion.js'
import { atlas, body, buildStudy, check } from './surface-check.mjs'

function checkMotion(label, mesh) {
  const { position, contraction } = mesh.geometry.attributes
  const index = mesh.geometry.index.array
  const moved = position.clone()
  const a = new T.Vector3(),
    b = a.clone(),
    c = a.clone(),
    normal = a.clone()
  let peak = 0
  function face(points, i) {
    a.fromBufferAttribute(points, index[i])
    b.fromBufferAttribute(points, index[i + 1])
    c.fromBufferAttribute(points, index[i + 2])
    return b.sub(a).cross(c.sub(a))
  }
  assert.equal(contraction.count, position.count)
  // The same index buffer is used throughout the wave. Check that the
  // displaced triangles stay non-degenerate and retain their orientation.
  const frames = 48
  for (let frame = 0; frame < frames; frame++) {
    animateOrgan(mesh, (frame * motions.ureter.period) / frames, true)
    for (let i = 0; i < position.count; i++) {
      a.fromBufferAttribute(position, i)
      moveAnchor(mesh, i, b.copy(a))
      peak = Math.max(peak, a.distanceTo(b))
      moved.setXYZ(i, b.x, b.y, b.z)
    }
    for (let i = 0; i < index.length; i += 3) {
      normal.copy(face(position, i))
      if (!(normal.dot(face(moved, i)) > 0)) assert.fail(label + ' folded face ' + i / 3 + ' at ' + frame)
    }
  }
  assert(peak > 0, label + ' missing contraction')
}

check('atlas ureters', atlas.ureter, [2, 2])
const study = await buildStudy('ureter')
check('isolated ureters', study.geometry, [2, 2])
checkMotion('isolated ureters', study)
// Four hollow tissue layers must retain the intentional central opening.
// The four small vessels on the outer surface have closed ends.
const wall = await buildStudy('ureterWall')
check('ureter cutaway', wall.geometry, [0, 0, 0, 0, 2, 2, 2, 2])
checkMotion('ureter cutaway', wall)
await body.detail('ureter', () => {})
for (const [level, mesh] of [
  ['overview', body.parts.get('ureter')[0]],
  ['detail', body.full[0]],
]) {
  for (const sex of ['male', 'female']) {
    showModel(mesh, sex === 'female', true)
    const label = sex + ' ureters ' + level
    check(label, mesh.geometry, [2, 2])
    checkMotion(label, mesh)
  }
}
