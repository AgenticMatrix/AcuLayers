import * as T from 'three'
import { capillaryMesh, includesBed, strandGeometry } from './capillary-renderer.js'
import { femalePoint } from './female.js'
import { chestExcursion, inspiration } from './organ-motion.js'

// The samples represent beds, not individual 6 µm-wide vessels. Each
// directed segment stores its registered endpoints and progression from
// supplying branches (-1..0) via gas exchange (0..1) to return (1..2).
export function pulmonaryGeometry(buffer, female) {
  const data = new Int16Array(buffer)
  const g = strandGeometry()
  g.instanceCount = data.length / 12
  const route = new T.InstancedBufferAttribute(new Float32Array(g.instanceCount * 3), 3)
  const radii = new T.InstancedBufferAttribute(new Uint8Array(g.instanceCount * 2), 2, true)
  for (let i = 0; i < g.instanceCount; i++) {
    const k = i * 12
    const rank = data[k + 9]
    radii.setXY(i, (data[k + 8] & 255) / 255, ((data[k + 8] >>> 8) & 255) / 255)
    route.setXYZ(i, rank / 32767, data[k + 10] / 64, data[k + 11] / 64)
    if (rank < 0 && data[k + 3] === 0) g.userData.inlet = i
    if (rank < 0 && data[k + 7] === 12000) g.userData.outlet = i
  }
  g.setAttribute('branch', route)
  g.setAttribute('radii', radii)
  const p = new T.Vector3(),
    delta = new T.Vector3()
  for (const [j, name] of ['start', 'finish'].entries()) {
    const at = new T.InstancedBufferAttribute(new Float32Array(g.instanceCount * 4), 4)
    const shift = new T.InstancedBufferAttribute(new Float32Array(g.instanceCount * 3), 3)
    for (let i = 0; i < g.instanceCount; i++) {
      const k = i * 12 + j * 4
      p.set(data[k] / 128, 1310 + data[k + 1] / 128, data[k + 2] / 128)
      // The female atlas reuses the inspiration displacement of each
      // source vertex. Apply registration after computing the excursion.
      inspiration('lung', p, true, delta)
      if (female) femalePoint(p)
      at.setXYZW(i, p.x, p.y, p.z, data[k + 3] / 12000)
      shift.setXYZ(i, delta.x, delta.y, delta.z)
    }
    g.setAttribute(name, at)
    g.setAttribute(name + 'Shift', shift)
  }
  return g
}

export class PulmonaryPlexus {
  constructor(body, data) {
    this.data = data
    this.atlas = []
    this.mesh = capillaryMesh(this.geometry(false), body.network, false)
    body.deep.add(this.mesh)
  }
  geometry(female) {
    return (this.atlas[Number(female)] ??= pulmonaryGeometry(this.data, female))
  }
  show(body) {
    const { mode, layers } = body.state
    const cycle = mode === 1
    const alpha = (layers.capillaries / 100) * (cycle ? 1 : layers.vascular / 100)
    this.mesh.visible = !!alpha && includesBed(body, 'lung')
    if (!this.mesh.visible) return
    this.mesh.geometry = this.geometry(body.female)
    const u = this.mesh.material.uniforms
    u.arterial.value = Number(body.arterialFocus)
    u.castMode.value = Number(body.cast)
    this.mesh.renderOrder = body.located ? 21 : 3
    this.mesh.material.depthTest = !body.located
    u.strength.value = alpha * (body.located ? 0.66 : 1)
  }
  // Track the middle of the marked alveolar field in both fitted subjects.
  anchor(body) {
    const geometry = this.geometry(body.female)
    const { start, startShift, finish, finishShift } = geometry.attributes
    const { inlet, outlet } = geometry.userData
    const f = body.state.flow ? this.mesh.material.uniforms.excursion.value : 0
    const at = (attr, shift, i) =>
      new T.Vector3()
        .fromBufferAttribute(attr, i)
        .addScaledVector(new T.Vector3().fromBufferAttribute(shift, i), f)
    return at(start, startShift, inlet)
      .lerp(at(finish, finishShift, outlet), 0.5)
      .toArray()
  }
  update(t, body) {
    if (!this.mesh.visible) return
    const u = this.mesh.material.uniforms
    u.excursion.value = body.state.flow ? chestExcursion(t) : 0
    u.pixel.value = body.span / body.height
  }
}
