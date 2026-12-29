import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { loadGeometry } from '../src/atlas.js'
import { femaleGeometry } from '../src/female.js'
import { axialTracks, axialNames } from '../src/axial-nerves.js'
import { LymphLayer } from '../src/lymph.js'
import { nerveTracks, nerveGeometry, nerveNames } from '../src/nerves.js'

const geo = await loadGeometry(Uint8Array.from(readFileSync('public/models/atlas.bin')).buffer)
const identity = new T.Matrix4()
const direction = new T.Vector3(0.13, 0.31, 1).normalize()
for (const female of [false, true]) {
  const skin = new MeshBVH(female ? femaleGeometry(geo.skin, { skin: true }) : geo.skin, { indirect: true })
  const bones = new MeshBVH(female ? femaleGeometry(geo.skeleton, { skeleton: true }) : geo.skeleton, {
    indirect: true,
  })
  const tracks = nerveTracks(female)
  const axial = axialTracks(female)
  assert.equal(axialNames.filter((n) => n.endsWith('脊神经')).length, 31)
  assert.equal(axialNames.filter((n) => /^[Ⅰ-Ⅻ] /.test(n)).length, 12)
  const lymph = new LymphLayer(new T.Group()).parts(female)
  for (const { id, geo } of [
    ...lymph,
    ...axial.map(({ name, path }) => ({ id: name, geo: nerveGeometry(path) })),
  ]) {
    assert(geo.attributes.position.array.every(Number.isFinite), id)
    geo.boundsTree = new MeshBVH(geo)
    assert(!skin.intersectsGeometry(geo, identity), id + ' crosses skin')
    const ray = new T.Ray(new T.Vector3().fromBufferAttribute(geo.attributes.position, 0), direction)
    assert(skin.raycastFirst(ray, T.DoubleSide)?.face.normal.dot(direction) > 0, id + ' outside body')
  }
  console.log(
    female ? 'Female' : 'Male',
    axial.length,
    'axial nerve paths and',
    lymph.length,
    'lymph groups checked against skin.',
  )
  for (const name of nerveNames)
    assert.equal(new Set(tracks.filter((t) => t.name === name).map((t) => t.side)).size, 2)
  for (const { name, path, side } of tracks) {
    const id = [female ? 'female' : 'male', side, name].join(' ')
    const g = nerveGeometry(path)
    assert([...g.attributes.position.array].every(Number.isFinite), id)
    g.boundsTree = new MeshBVH(g)
    assert(!skin.intersectsGeometry(g, identity), id + ' penetrates skin')
    assert(!bones.intersectsGeometry(g, identity), id + ' intersects skeleton')
    const ray = new T.Ray(path[Math.floor(path.length / 2)].p, direction)
    assert(skin.raycastFirst(ray, T.DoubleSide)?.face.normal.dot(direction) > 0, id + ' outside skin')
  }
  console.log(female ? 'Female' : 'Male', tracks.length, 'trunk meshes tested against skin and skeleton.')
}
