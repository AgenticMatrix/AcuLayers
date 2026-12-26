import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { loadGeometry } from '../src/atlas.js'
import { femaleGeometry } from '../src/female.js'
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
