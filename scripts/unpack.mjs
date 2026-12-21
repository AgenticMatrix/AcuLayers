import fs from 'node:fs'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer'
import * as THREE from 'three'
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const dir = 'work/raw/'
fs.mkdirSync(dir, { recursive: true })
for (let gender of ['male', 'female']) {
  const data = fs.readFileSync('work/package/models/anatomy-' + gender + '.glb')
  const { scene } = await loader.parseAsync(data.buffer, '')
  scene.updateMatrixWorld(true)
  scene.traverse((m) => {
    if (!m.isMesh) return
    const g = m.geometry,
      key = m.name,
      p = g.attributes.position
    const pos = new Float32Array(p.count * 3)
    const v = new THREE.Vector3()
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).multiplyScalar(1000)
      v.toArray(pos, i * 3)
    }
    const box = new THREE.Box3().setFromArray(pos)
    console.log(key, [...box.min, ...box.max].map(Math.round).join(' '))
    fs.writeFileSync(
      dir + gender + '_' + key + '.bin',
      Buffer.concat(
        [new Uint32Array([p.count, g.index.count]), pos, new Uint32Array(g.index.array)].map((a) =>
          Buffer.from(a.buffer),
        ),
      ),
    )
  })
}
