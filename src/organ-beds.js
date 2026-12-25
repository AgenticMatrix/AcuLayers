import { territory } from './perfusion.js'
import * as T from 'three'
import {
  bedOverview,
  capillaryMesh,
  includesBed,
  minimumBedRank,
  strandGeometry,
} from './capillary-renderer.js'
import { femalePoint, showModel, chestScale } from './female.js'
import { chestExcursion, motions, animateOrgan, contractionAt } from './organ-motion.js'
import { heartOrigin, heartScale } from './circulation.js'

// Retain the same fields when going between the inset and organ location.
const selectedRank = 0.15

export function readBeds(buffer) {
  const size = new DataView(buffer).getUint32(0, true)
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)))
  let offset = 4 + size + (size % 2)
  for (const [organ, entry] of Object.entries(index)) {
    const { count, segments, breath, wave } = entry
    const stride = 7 + 3 * Number(breath) + 4 * Number(wave)
    const nodes = new Int16Array(buffer, offset, count * stride)
    offset += nodes.byteLength
    const edges = new Uint16Array(buffer, offset, segments * 3)
    offset += edges.byteLength
    Object.assign(entry, { nodes, edges, organ, stride })
  }
  return index
}

// Unpack the indexed nodes once per subject. Both rendering contexts share
// this fitted geometry. Only the visible prefix is submitted when zoomed out.
export function bedGeometry({ nodes, edges, count, segments, organ, stride, breath, wave }, female) {
  const g = strandGeometry()
  g.userData = { organ, breath, wave }
  g.instanceCount = segments
  const attr = (name, size) => {
    const a = new T.InstancedBufferAttribute(new Float32Array(segments * size), size)
    g.setAttribute(name, a)
    return a
  }
  const pos = new Float32Array(count * 3)
  const p = new T.Vector3()
  for (let i = 0; i < count; i++) {
    const k = i * stride
    p.set(nodes[k] / 64, nodes[k + 1] / 64 + (organ === 'heart' ? 0 : 1240), nodes[k + 2] / 64)
    if (female && organ !== 'heart') femalePoint(p)
    p.toArray(pos, i * 3)
  }
  const radii = attr('radii', 2),
    branch = attr('branch', 3),
    trace = attr('trace', 3)
  for (const [j, name] of ['start', 'finish'].entries()) {
    const point = attr(name, 4)
    const shift = breath && attr(name + 'Shift', 3)
    const contract = wave && attr(name + 'Wave', 4)
    for (let i = 0; i < segments; i++) {
      const n = edges[i * 3 + j],
        k = n * stride
      point.setXYZW(i, pos[n * 3], pos[n * 3 + 1], pos[n * 3 + 2], nodes[k + 3] / 12000)
      radii.setComponent(i, j, nodes[k + 4] / 10000)
      branch.setComponent(i, j + 1, nodes[k + 5] / 512)
      trace.setComponent(i, j, nodes[k + 6] / 512)
      if (shift) shift.setXYZ(i, nodes[k + 7] / 256, nodes[k + 8] / 256, nodes[k + 9] / 256)
      if (contract) {
        const q = k + stride - 4
        contract.setXYZW(i, nodes[q] / 256, nodes[q + 1] / 256, nodes[q + 2] / 256, nodes[q + 3] / 8192)
      }
    }
  }
  // Across a portal confluence or collecting vessel, unwrap the signed
  // phase in the forward direction while retaining both endpoint phases.
  function unwrap(a, j, i) {
    const d = a.getComponent(i, j + 1) - a.getComponent(i, j)
    if (d < 0 || d > 1) a.setComponent(i, j + 1, a.getComponent(i, j + 1) - Math.floor(d))
  }
  for (let i = 0; i < segments; i++) {
    const flag = edges[i * 3 + 2]
    branch.setX(i, (flag & 32767) / 32767)
    trace.setZ(i, flag >> 15)
    unwrap(branch, 1, i)
    unwrap(trace, 0, i)
  }
  return g
}

function makeMesh(body, geometry, detail = false) {
  const mesh = capillaryMesh(geometry, body.network, detail)
  const { organ } = geometry.userData
  if (organ === 'heart') {
    mesh.position.fromArray(body.landmark(heartOrigin))
    if (body.female) mesh.scale.fromArray(chestScale)
    mesh.scale.multiplyScalar(heartScale)
    mesh.material.uniforms.atrial = body.detailHeart.material.uniforms.atrial
  }
  return mesh
}

function move(mesh, t, enabled) {
  const u = mesh.material.uniforms
  const profile = motions[mesh.geometry.userData.organ]
  u.excursion.value = enabled ? chestExcursion(t) : 0
  if (profile?.width) u.wave.value.set((t / profile.period) % 1, enabled ? profile.width : 0)
}

export class OrganBeds {
  constructor(buffer) {
    this.data = readBeds(buffer)
    this.meshes = new Map()
  }
  get(body, organ) {
    const key = organ + body.state.sex
    if (!this.meshes.has(key)) {
      const mesh = makeMesh(body, bedGeometry(this.data[organ], body.female))
      mesh.visible = false
      body.deep.add(mesh)
      this.meshes.set(key, mesh)
    }
    return this.meshes.get(key)
  }
  show(body) {
    const { mode, layers } = body.state
    for (const m of this.meshes.values()) m.visible = false
    const cycle = mode === 1
    const alpha = (layers.capillaries / 100) * (cycle ? 1 : layers.vascular / 100)
    if (!alpha) return
    const overview = bedOverview(body)
    for (const organ of Object.keys(this.data)) {
      if (!includesBed(body, organ)) continue
      const mesh = this.get(body, organ)
      mesh.visible = true
      mesh.userData.overview = overview
      mesh.userData.alpha = alpha
      mesh.material.uniforms.tracing.value = Number(body.network.organ === organ)
    }
  }
  update(t, body) {
    for (const mesh of this.meshes.values())
      if (mesh.visible) {
        // Several translucent shells stack in the abdomen. Draw the fine
        // beds after those washes, keeping the depth of the great vessels.
        const { overview, alpha } = mesh.userData
        const selected = body.located || this.highlight === mesh.geometry.userData.organ
        // In plain location mode the trunks write depth at order 4. The
        // capillaries on the near wall should pass in front of deeper trunks.
        mesh.renderOrder = overview ? (selected ? 9 : 8) : body.located && !body.vascularView ? 5 : 3
        mesh.userData.rankFloor = selected ? selectedRank : overview ? 0.055 : minimumBedRank
        const background = this.data[this.highlight] ? 0.34 : 0.52
        mesh.material.uniforms.strength.value = alpha * (overview && !selected ? background : 1)
        mesh.material.uniforms.pixel.value = body.span / body.height
        move(mesh, t, body.state.flow)
      }
  }
  // Prefer a field below the organ's own label, on a path retained at
  // every zoom. Follow the same motion vectors as the strand shader.
  anchor(body, id) {
    const mesh = this.get(body, id)
    const { start, branch, startShift, startWave } = mesh.geometry.attributes
    const p = new T.Vector3()
    if (mesh.userData.anchor == null) {
      // In profile the tongue label sits at the tip. Mark the dorsum
      // farther back, since moving down still lands on the thin tip.
      const target = new T.Vector3()
      if (id === 'tongue') target.fromArray(body.landmark([8, 1542, 33]))
      else {
        target.fromArray(body.anchor(id))
        target.y -= T.MathUtils.clamp(body.bounds(id).getSize(p).y * 0.24, 3, 28)
      }
      target.sub(mesh.position).divide(mesh.scale)
      let nearest = Infinity
      for (let i = 0; i < start.count && branch.getX(i) <= selectedRank; i++) {
        if (start.getW(i) < 0.35 || start.getW(i) > 0.65) continue
        const d = p.fromBufferAttribute(start, i).distanceToSquared(target)
        if (d < nearest) {
          mesh.userData.anchor = i
          nearest = d
        }
      }
    }
    const i = mesh.userData.anchor
    p.fromBufferAttribute(start, i)
    if (id === 'heart') return body.markerPoint({ coronary: true, point: p.toArray() })
    const { excursion, wave } = mesh.material.uniforms
    const delta = new T.Vector3()
    if (startShift) p.addScaledVector(delta.fromBufferAttribute(startShift, i), excursion.value)
    if (startWave)
      p.addScaledVector(
        delta.fromBufferAttribute(startWave, i),
        contractionAt(wave.value.x, startWave.getW(i), wave.value.y),
      )
    return p.toArray()
  }
}

// Keep complete rings when cropping the large vessels to the organ window.
// The selected ranges come from the same swept meshes as the main view.
function feeders(body, id, box) {
  const result = []
  const region = box.clone().expandByScalar(4)
  const p = new T.Vector3()
  for (const { mesh, spans, type } of body.network.batches.values()) {
    const ranges = spans.filter(({ path }) => {
      if (territory(path) !== id) return false
      // The isolated thoracic segmental end is outside the sampled cord.
      return !(id === 'spinal' && type === 'A' && path.points.at(-1)[1] < 1300)
    })
    if (!ranges.length) continue
    showModel(mesh, body.female)
    const g = mesh.geometry
    const { position } = g.attributes
    const visible = new Uint8Array(position.count)
    const triangles = []
    for (const { first, end, sides } of ranges) {
      let start = end
      while (start > first && region.containsPoint(p.fromBufferAttribute(position, start - sides)))
        start -= sides
      if (start === end) continue
      visible.fill(1, start, end)
      if (start > first) for (let i = 1; i < sides - 1; i++) triangles.push(start, start + i + 1, start + i)
    }
    const idx = g.index.array
    for (let i = 0; i < idx.length; i += 3)
      if (visible[idx[i]] && visible[idx[i + 1]] && visible[idx[i + 2]])
        triangles.push(idx[i], idx[i + 1], idx[i + 2])
    if (!triangles.length) continue
    const tube = mesh.clone()
    tube.geometry = g.clone()
    tube.geometry.setIndex(triangles)
    tube.material = mesh.material.clone()
    tube.material.depthWrite = true
    tube.renderOrder = 1
    tube.visible = true
    tube.userData.motion = mesh.userData.motion
    const u = tube.material.uniforms
    u.clock = body.network.time
    u.enabled = body.network.enabled
    u.studying.value = 0
    u.alpha.value = 1
    u.accent.value = 0.5
    const tint = u.tint.value.clone()
    result.push({ tube, tint, type })
  }
  return result
}

// Share the in-body strands; only the camera, surface opacity and cast tint
// belong to this second view. Use the persistent overview, not a disposable
// high-resolution study that can be unloaded while this window is open.
export function organPortrait(body, id) {
  const group = new T.Group()
  const source = body.network.beds.get(body, id)
  const fine = makeMesh(body, source.geometry, true)
  fine.userData.shared = true
  group.add(fine)
  const heart = id === 'heart'
  const shells = []
  const parts = heart
    ? [body.detailHeart]
    : [...body.assembly.parts]
        .filter(([key]) => key !== 'tongueMuscles')
        .flatMap(([, list]) => list.filter((m) => m.name === id))
  const box = new T.Box3()
  const p = new T.Vector3()
  for (const part of parts) {
    if (!heart) showModel(part, body.female, true)
    const shell = part.clone()
    shell.material = part.material.clone()
    shell.geometry = heart ? body.hearts.heart.low : part.geometry.clone()
    shell.userData.motion = part.userData.motion
    if (heart) {
      shell.position.copy(fine.position)
      shell.scale.copy(fine.scale)
      shell.userData.shared = true
      const u = shell.material.uniforms
      for (const key of ['albedo', 'normalMap', 'roughness']) u[key].value = body.hearts.heart[key]
      u.squeeze = body.detailHeart.material.uniforms.squeeze
      u.atrial = body.detailHeart.material.uniforms.atrial
      u.coronary.value = true
      u.supplyStage.value.set(1, 0, 1)
      u.supplyClock = body.network.time
    }
    shell.updateMatrix()
    const g = shell.geometry
    const count = id === 'brain' ? g.userData.primaryCount : g.index.count
    if (!heart) g.setDrawRange(0, count)
    for (let i = 0; i < count; i++)
      box.expandByPoint(
        p.fromBufferAttribute(g.attributes.position, g.index.getX(i)).applyMatrix4(shell.matrix),
      )
    shell.renderOrder = 4
    shell.material.transparent = true
    shell.material.depthWrite = false
    shell.material.side = T.FrontSide
    shell.material.uniforms.feederCount.value = 0
    shell.material.uniforms.glow.value = 0
    shells.push(shell)
    group.add(shell)
  }
  const trees = feeders(body, id, box)
  for (const { tube } of trees) group.add(tube)
  group.position.copy(box.getCenter(p)).negate()
  const size = box.getSize(p)
  return {
    group,
    width: size.x * 1.15,
    height: size.y * 1.24,
    update(t) {
      move(fine, t, body.state.flow)
      for (const { tube } of trees) if (tube.userData.motion) animateOrgan(tube, t, body.state.flow)
      for (const m of shells) if (m.userData.motion) animateOrgan(m, t, body.state.flow)
    },
    display(scale, cast) {
      const alpha = body.state.layers.capillaries / 100
      fine.visible = alpha > 0
      const u = fine.material.uniforms
      u.strength.value = alpha
      u.pixel.value = 1 / scale
      u.castMode.value = Number(cast)
      for (const { tube, tint, type } of trees) {
        const color = tube.material.uniforms.tint.value
        if (cast && type !== 'A') color.set(0.46, 0.1, 0.16)
        else color.copy(tint)
      }
      for (const shell of shells) {
        shell.visible = !cast || !alpha
        shell.material.uniforms.alpha.value = alpha ? (heart ? 0.38 : 0.22) : 0.77
      }
    },
  }
}
