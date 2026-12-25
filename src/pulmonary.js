import * as T from 'three'
import { capillaryMesh, includesBed, strandGeometry } from './capillary-renderer.js'
import { femalePoint, showModel } from './female.js'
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
    u.strength.value = alpha * (body.located && !body.tracingSupply ? 0.66 : 1)
    u.tracing.value = Number(body.network.organ === 'lung')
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

// In the magnifier, reuse the entire registered pulmonary tree, including
// its root vessels, plus the same fitted lung surface and distal branches.
export function lungPortrait(body) {
  const network = body.network
  const group = new T.Group()
  const lung = body.assembly.parts.get('lung')[0]
  showModel(lung, body.female, true)
  const shell = lung.clone()
  shell.geometry = lung.geometry.clone()
  shell.geometry.setDrawRange(0, shell.geometry.userData.primaryCount)
  shell.material = lung.material.clone()
  shell.material.uniforms.alpha.value = 0.16
  shell.material.uniforms.feederCount.value = 0
  shell.material.transparent = true
  shell.material.depthWrite = false
  shell.material.side = T.FrontSide
  shell.visible = true
  shell.renderOrder = 4
  group.add(shell)
  const motion = [shell]
  for (const type of ['P', 'R']) {
    const { mesh } = network.batches.get(type + ':lung')
    showModel(mesh, body.female)
    const obj = mesh.clone()
    obj.geometry = mesh.geometry.clone()
    obj.material = mesh.material.clone()
    obj.material.depthTest = true
    const u = obj.material.uniforms
    u.clock = network.time
    u.enabled = network.enabled
    u.studying.value = 0
    u.arterial.value = 0
    u.castMode.value = 0
    u.alpha.value = 1
    obj.visible = true
    obj.material.depthWrite = true
    obj.renderOrder = 1
    motion.push(obj)
    group.add(obj)
  }
  const fine = capillaryMesh(network.plexus.geometry(body.female), network, true)
  fine.userData.shared = true
  group.add(fine)
  const box = new T.Box3()
  const { position } = shell.geometry.attributes,
    idx = shell.geometry.index,
    p = new T.Vector3()
  for (let i = 0; i < shell.geometry.userData.primaryCount; i++) {
    box.expandByPoint(p.fromBufferAttribute(position, idx.getX(i)).applyMatrix4(shell.matrix))
  }
  const size = box.getSize(p)
  group.position.copy(box.getCenter(new T.Vector3())).negate()
  return {
    group,
    width: size.x * 1.08,
    height: size.y * 1.14,
    update(t) {
      const excursion = body.state.flow ? chestExcursion(t) : 0
      for (const m of motion) m.material.uniforms.motion.value.x = excursion
      fine.material.uniforms.excursion.value = excursion
    },
    display(scale, castMode) {
      fine.visible = body.state.layers.capillaries > 0
      fine.material.uniforms.strength.value = body.state.layers.capillaries / 100
      fine.material.uniforms.pixel.value = 1 / scale
      fine.material.uniforms.castMode.value = Number(castMode)
      shell.visible = !castMode
      for (const tube of motion.slice(1)) tube.material.uniforms.castMode.value = Number(castMode)
    },
  }
}
