import { regionalBeds, regionalParent } from './regional-beds.js'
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
    // Wider indices for extensive beds. A packed block can start on
    // a 16-bit boundary, so realign only those blocks that need it.
    const edges = entry.wide
      ? offset % 4
        ? new Uint32Array(buffer.slice(offset, offset + segments * 12))
        : new Uint32Array(buffer, offset, segments * 3)
      : new Uint16Array(buffer, offset, segments * 3)
    offset += edges.byteLength
    Object.assign(entry, { nodes, edges, organ, stride })
  }
  return index
}

// Unpack the indexed nodes once per subject. Both rendering contexts share
// this fitted geometry. Only the visible prefix is submitted when zoomed out.
export function bedGeometry({ nodes, edges, count, segments, organ, stride, breath, wave, origin }, female) {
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
    p.set(nodes[k] / 64, nodes[k + 1] / 64 + (origin ?? (organ === 'heart' ? 0 : 1240)), nodes[k + 2] / 64)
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
    this.data = buffer ? readBeds(buffer) : {}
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
      mesh.material.uniforms.arterial.value = Number(body.arterialFocus)
      mesh.material.uniforms.castMode.value = Number(body.cast)
      mesh.material.uniforms.tracing.value = Number(body.network.organ === organ)
    }
  }
  update(t, body) {
    for (const mesh of this.meshes.values())
      if (mesh.visible) {
        // Several translucent shells stack in the abdomen. Draw the fine
        // beds after those washes, keeping the depth of the great vessels.
        const { overview, alpha } = mesh.userData
        const { organ } = mesh.geometry.userData
        const selected = body.located || this.highlight === organ
        // Project only the current organ's own network over its solid surface.
        mesh.renderOrder = body.located ? 21 : overview ? (selected ? 9 : 8) : 3
        mesh.material.depthTest = !body.located || organ === 'heart'
        mesh.userData.rankFloor = regionalBeds[organ]
          ? selected
            ? 0.78
            : 0.43
          : selected
            ? selectedRank
            : overview
              ? 0.055
              : minimumBedRank
        if (body.cast)
          mesh.userData.rankFloor = Math.max(
            mesh.userData.rankFloor,
            regionalBeds[organ]?.levels ? 0.59 : regionalBeds[organ] ? 0.77 : 0.17,
          )
        const background = body.cast
          ? 1
          : regionalBeds[organ] || organ === 'heart'
            ? 0.96
            : this.data[this.highlight]
              ? 0.47
              : 0.67
        const overlay = body.located && organ !== 'heart' && !body.tracingSupply
        mesh.material.uniforms.strength.value = alpha * (overlay ? 0.66 : overview && !selected ? background : 1)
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
      if (regionalBeds[id]) target.fromArray(body.landmark(regionalBeds[id].anchor))
      else if (id === 'tongue') target.fromArray(body.landmark([8, 1542, 33]))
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
  const region = box.clone().expandByScalar(regionalBeds[id]?.reach ?? 4)
  const p = new T.Vector3()
  for (const { mesh, spans } of body.network.batches.values()) {
    const ranges = spans.filter(({ path }) => {
      if (regionalBeds[id]?.levels) return regionalParent(id, path)
      if (territory(path) !== id) return false
      if (regionalBeds[id]) return id !== 'arm' || Math.abs(path.points.at(-1)[0]) > 140
      return true
    })
    if (!ranges.length) continue
    showModel(mesh, body.female)
    const g = mesh.geometry
    const { position } = g.attributes
    const visible = new Uint8Array(position.count)
    const triangles = []
    for (const { first, end, sides } of ranges) {
      // A regional window can cut both ends of a shared parent, e.g.
      // a femoral side branch well before the knee. Close both cuts.
      let start = null
      for (let i = first; i <= end; i += sides) {
        if (i < end && region.containsPoint(p.fromBufferAttribute(position, i))) {
          start ??= i
          continue
        }
        if (start == null) continue
        visible.fill(1, start, i)
        const last = i - sides
        for (let j = 1; j < sides - 1; j++) {
          if (start > first) triangles.push(start, start + j + 1, start + j)
          if (i < end) triangles.push(last, last + j, last + j + 1)
        }
        start = null
      }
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
    tube.material.depthTest = true
    tube.material.depthWrite = true
    tube.renderOrder = 1
    tube.visible = true
    tube.userData.motion = mesh.userData.motion
    const u = tube.material.uniforms
    u.clock = body.network.time
    u.enabled = body.network.enabled
    u.studying.value = 0
    u.arterial.value = 0
    u.castMode.value = 0
    u.alpha.value = 1
    u.accent.value = 0.5
    result.push({ tube })
  }
  return result
}

// An opaque, depth-tested relief gives vessels a stable organ silhouette.
// Finish the relief before starting the independent vascular depth pass.
function vascularRelief(shell) {
  const { vertexShader, uniforms, defines } = shell.material
  const normal = uniforms.palette ? 'normalV' : 'norm'
  const material = new T.ShaderMaterial({
    vertexShader,
    uniforms,
    defines,
    side: T.DoubleSide,
    fragmentShader: `
      varying vec3 ${normal};
      void main() {
        vec3 n=normalize(${normal});
        float light=.6+.27*n.y-.17*n.x;
        vec3 color=vec3(.16,.32,.46)*light+vec3(.12,.27,.32)*pow(1.-abs(n.z),2.);
        gl_FragColor=vec4(color,1.);
      }`,
  })
  const relief = new T.Mesh(shell.geometry, material)
  relief.userData.shared = true
  relief.position.copy(shell.position)
  relief.scale.copy(shell.scale)
  relief.quaternion.copy(shell.quaternion)
  relief.renderOrder = -1
  relief.onAfterRender = (renderer) => renderer.clearDepth()
  return relief
}

// The inset only needs the vascular geometry. In the enlarged view the
// exterior and the internal study are independent opaque render passes.
export function organPortrait(body, id, shells = []) {
  const group = new T.Group()
  const source = body.network.beds.get(body, id)
  const fine = makeMesh(body, source.geometry, true)
  fine.userData.shared = true
  group.add(fine)
  const box = new T.Box3(),
    p = new T.Vector3()
  for (const part of shells) {
    if (id === 'heart') {
      part.position.copy(fine.position)
      part.scale.copy(fine.scale)
      part.updateMatrix()
    }
    group.add(part)
  }
  for (const shell of shells) {
    const g = shell.geometry
    for (let i = 0; i < g.index.count; i++)
      box.expandByPoint(
        p.fromBufferAttribute(g.attributes.position, g.index.getX(i)).applyMatrix4(shell.matrix),
      )
  }
  if (!shells.length) {
    const a = fine.geometry.attributes.start
    for (let i = 0; i < a.count; i++) box.expandByPoint(p.fromBufferAttribute(a, i).applyMatrix4(fine.matrix))
  }
  const reliefs = shells.map(vascularRelief)
  for (const relief of reliefs) group.add(relief)
  const trees = feeders(body, id, box)
  for (const { tube } of trees) group.add(tube)
  group.position.copy(box.getCenter(p)).negate()
  const size = box.getSize(p)
  const parts = shells
  return {
    group,
    width: size.x * 1.15,
    height: size.y * 1.24,
    update(t) {
      move(fine, t, body.state.flow)
      for (const { tube } of trees) if (tube.userData.motion) animateOrgan(tube, t, body.state.flow)
      for (const m of parts) {
        if (m.userData.motion) animateOrgan(m, t, body.state.flow)
        m.userData.moveAir?.(t)
      }
    },
    display(scale, cast) {
      const alpha = body.state.layers.capillaries / 100
      fine.visible = alpha > 0 || cast || !trees.length
      const u = fine.material.uniforms
      u.strength.value = alpha || 1
      u.pixel.value = 1 / scale
      u.castMode.value = Number(cast)
      for (const { tube } of trees) {
        tube.visible = true
        tube.material.uniforms.castMode.value = Number(cast)
      }
      for (const shell of shells) shell.visible = false
      for (const relief of reliefs) relief.visible = !cast
    },
  }
}
