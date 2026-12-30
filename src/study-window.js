import * as T from 'three'
import { animateOrgan, breathing, thoraxPoses } from './organ-motion'
import { buildStudy } from './studies'
import { disposeField } from './portraits'

function organBoxes(shell, id) {
  const paired = id === 'kidney' || id === 'adrenal'
  const boxes = Array.from({ length: paired ? 2 : 1 }, () => new T.Box3())
  const { position, kind } = shell.geometry.attributes
  const p = new T.Vector3()
  for (const i of shell.geometry.index.array) {
    // Do not size a section of the uterus to include both fallopian tubes.
    if (id === 'uterus' && kind.getX(i) !== 0) continue
    if (id === 'kidney' && kind.getX(i) !== 12) continue
    p.fromBufferAttribute(position, i).applyMatrix4(shell.matrix)
    boxes[Number(paired && p.x > shell.position.x)].expandByPoint(p)
  }
  return boxes
}
function comparison(shell, id, source) {
  source.material.transparent = false
  source.userData.portrait = true
  const bounds = source.geometry.boundingBox.getSize(new T.Vector3())
  return organBoxes(shell, id).map((box, i) => {
    const m = i ? new T.Mesh(source.geometry, source.material) : source
    if (i) m.userData.shared = true
    const size = box.getSize(new T.Vector3())
    box.getCenter(m.position)
    const scale = id === 'adrenal' ? size.x / bounds.x : size.y / bounds.y
    m.scale.setScalar(scale)
    if (id === 'kidney') {
      m.position.x += (i ? -1 : 1) * size.x * 0.14
      if (i) m.scale.x *= -1
    }
    m.updateMatrix()
    return m
  })
}

// Follow the centre of the upper third of the registered trachea. Estimate
// it separately for each model so the air markers never use a male offset
// in the female airway. The distal bronchi are not straight tubes.
function airwayLining(trachea) {
  const lining = new T.Mesh(trachea.geometry, trachea.material.clone())
  lining.position.copy(trachea.position)
  lining.scale.copy(trachea.scale)
  lining.quaternion.copy(trachea.quaternion)
  lining.userData = { shared: true, motion: trachea.userData.motion }
  lining.material.transparent = false
  lining.material.side = T.BackSide
  lining.material.fragmentShader = `
    varying vec3 p, normalV;
    void main() {
      vec3 n = normalize(normalV);
      float folds = sin(p.x*3.8 + .15*sin(p.y*.6));
      float depth = abs(n.z);
      vec3 color = mix(vec3(.94,.58,.46),vec3(.56,.19,.16),depth);
      gl_FragColor=vec4(color*(.96+.04*folds)+.07*n.y,1.);
    }`
  const { position } = trachea.geometry.attributes
  const bounds = new T.Box3().setFromBufferAttribute(position)
  const height = bounds.max.y - bounds.min.y
  const slices = Array.from({ length: 12 }, () => new T.Box3())
  const p = new T.Vector3()
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i)
    const slice = Math.floor(((bounds.max.y - p.y) * 36) / height)
    if (slice >= slices.length || Math.abs(p.x) > 15) continue
    slices[slice].expandByPoint(p)
  }
  const path = new T.CatmullRomCurve3(
    slices.filter((b) => !b.isEmpty()).map((b) => b.getCenter(new T.Vector3())),
  )
  const geometry = new T.SphereGeometry(0.95, 12, 8),
    material = new T.MeshBasicMaterial({ color: 0x83f2ff })
  const air = Array.from({ length: 10 }, () => new T.Mesh(geometry, material))
  lining.add(...air)
  lining.userData.moveAir = (t) => {
    const position = breathing(t)
    air.forEach((m, i) => {
      const u = (position + i / air.length) % 1
      path.getPointAt(u, m.position)
      m.position.x += 1.25 * Math.sin(i * 3.5)
      m.scale.setScalar(Math.min(1, 9 * u, 9 * (1 - u)))
    })
  }
  return lining
}

// The original tab indices are part of saved lessons. Keep resolving them
// while showing only the exterior model with its movable section.
// A third entry names a separate teaching specimen aligned to the shell.
const views = {
  lung: [0, '支气管树'],
  trachea: [0, '气道内壁'],
  stomach: [1, '胃腔', 'stomach'],
  kidney: [1, '剖面', 'kidney'],
  bladder: [0, '剖面', 'bladderCut'],
  uterus: [0, '剖面', 'uterusCut'],
  spleen: [0, '剖面', 'spleenCut'],
  adrenal: [0, '剖面', 'adrenalCut'],
}

export function windowView(id, index = 0) {
  if (!views[id] || (id === 'trachea' && index !== 0)) return null
  const [outer, label] = views[id]
  return { outer, label, comparison: !!views[id][2] }
}

export async function buildWindow(body, id, shell) {
  const group = new T.Group()
  let pins, parts
  if (id === 'trachea') {
    parts = [airwayLining(shell)]
    pins = shell.userData.pins.map((pin) => ({ ...pin, mesh: shell }))
  } else {
    const source = await buildStudy(id === 'lung' ? 'trachea' : views[id][2])
    if (id === 'lung') {
      const [base, scale] = thoraxPoses.lung
      const [trachea, airwayScale] = thoraxPoses.trachea
      const ratio = shell.scale.clone().divide(new T.Vector3(...scale))
      source.position.fromArray(trachea).sub(new T.Vector3(...base)).multiply(ratio).add(shell.position)
      source.scale.fromArray(airwayScale).multiply(ratio)
      source.updateMatrix()
      source.material.transparent = false
      source.userData.portrait = true
      parts = [source]
    } else {
      parts = comparison(shell, id, source)
      // Preserve the exterior silhouette even when a section is from a
      // different specimen. Only the visible tissue accepts the cutaway.
      Object.assign(shell.material, {
        transparent: false, stencilWrite: true, stencilRef: 1, stencilZPass: T.ReplaceStencilOp,
      })
      for (const m of parts) {
        m.renderOrder = 1
        Object.assign(m.material, { stencilWrite: true, stencilRef: 1, stencilFunc: T.EqualStencilFunc })
      }
      shell.onAfterRender = (renderer) => {
        if (group.visible) renderer.clearDepth()
      }
    }
    pins = source.userData.pins.map((pin) => {
      // The paired study retains its own vessel stumps and ureters.
      const shared = id === 'kidney' && shell.userData.pins.find((outer) => outer.name === pin.name)
      if (shared) return { ...shared, mesh: shell }
      return { ...pin, mesh: parts[Number(parts.length > 1 && pin.side > 0)] }
    })
  }
  group.add(...parts)
  group.visible = false
  const replace = id === 'lung' || id === 'trachea'
  return {
    id, group,
    pins: pins.map((pin) => ({ ...pin, inside: true, local: pin.point })),
    dispose() {
      group.removeFromParent()
      disposeField({ group })
    },
    render(renderer, t, fraction) {
      const { width, height, scene, camera } = body
      const x = Math.round(width * fraction)
      if (!x) return renderer.render(scene, camera)
      for (const part of parts) {
        if (part.userData.motion) animateOrgan(part, t, body.state.flow)
        part.userData.moveAir?.(t)
      }
      renderer.setScissorTest(true)
      try {
        renderer.setScissor(0, 0, x, height)
        group.visible = true
        if (replace) shell.visible = false
        renderer.render(scene, camera)
        group.visible = false
        if (replace) shell.visible = true
        if (x < width) {
          renderer.setScissor(x, 0, width - x, height)
          renderer.render(scene, camera)
        }
      } finally {
        group.visible = false
        if (replace) shell.visible = true
        renderer.setScissorTest(false)
      }
    },
  }
}
