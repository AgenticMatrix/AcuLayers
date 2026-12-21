import * as T from 'three'
import { material, vessels } from './atlas'
import { Vasculature } from './vessels'
import { heartOrigin, heartScale, vesselPins } from './circulation'
import { heartMesh, animateHeart, cardiacPins, markerPosition } from './heart'
import { lookup, organs } from './data'

const vec = (...p) => new T.Vector3(...p)
const clamp = T.MathUtils.clamp
const pivot = vec(19, 1303, 25)
const beats = (t) => Math.pow(0.5 + 0.5 * Math.sin(Math.PI * 2 * (1.2 * t - 0.14)), 3)
const cardiac = ['heart', 'crown', 'cardiac']
const defaultPins = ['brain', 'lung', 'heart', 'liver', 'stomach', 'kidney', 'bowel']
const deep = [
  'pancreas',
  'kidney',
  'spleen',
  'gall',
  'adrenal',
  'pituitary',
  'food',
  'hindbrain',
  'ureter',
  'thymus',
  'spinal',
  'bladder',
  'prostate',
  'ovary',
  'uterus',
  'cava',
  'aorta',
  'diaphragm',
]
function sprite() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const ctx = c.getContext('2d'),
    g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (let i = 0; i <= 10; i++) g.addColorStop(i / 10, 'rgba(255,255,255,' + Math.pow(1 - i / 10, 2) + ')')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const sp = new T.Sprite(
    new T.SpriteMaterial({
      map: new T.CanvasTexture(c),
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: T.AdditiveBlending,
    }),
  )
  sp.renderOrder = 41
  return sp
}
export class Body {
  constructor(geometry, hearts, assembly, redraw) {
    this.geometry = geometry
    this.scene = new T.Scene()
    this.camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 8500)
    this.camera.position.z = 4000
    this.root = new T.Group()
    this.scene.add(this.root)
    this.nodes = {}
    for (const [k, g] of Object.entries(geometry)) {
      const m = new T.Mesh(g, material(k))
      m.name = k
      this.nodes[k] = m
      this.root.add(m)
    }
    this.network = new Vasculature(this.root)
    this.assembly = assembly
    assembly.attach(this.root)
    this.redraw = redraw
    this.view = 'torso'
    this.hearts = hearts
    this.heartView = 'heart'
    this.detailHeart = heartMesh(hearts.heart)
    this.detailHeart.name = 'heart'
    this.root.add(this.detailHeart)
    this.socket = material('skin', 'bone')
    this.socket.uniforms.base.value.setRGB(0.22, 0.44, 0.67)
    this.shell = material('skin', 'shell')
    this.bone = material('skeleton', 'bone')
    this.realEyes = this.nodes.eyes.material
    this.solid = material('skin')
    this.skeletal = material('skeleton')
    this.halo = sprite()
    this.root.add(this.halo)
    this.angles = new T.Vector2()
    this.targetRotation = new T.Vector2()
    this.center = vec(0, 1300, 0)
    this.target = this.center.clone()
    this.span = 930
    this.desired = this.span
    this.zoom = 1
    this.width = 1
    this.height = 1
    this.state = {
      mode: 0,
      id: 'heart',
      sex: 'male',
      focus: false,
      hidden: new Set(),
      flow: true,
      bones: true,
      shell: true,
      organs: true,
      vascular: true,
      xray: false,
    }
    this.configure()
  }
  resize(w, h) {
    this.width = w
    this.height = h
    this.home = Math.max((1000 * h) / Math.max(h - 182, 190), ((w < 550 ? 650 : 630) * h) / w)
    if (!this.manual) this.frame(false)
  }
  frame(animate = true) {
    const { mode, id, focus } = this.state
    this.manual = false
    this.targetRotation.set(0, 0)
    this.desired = this.home
    this.target.set(0, 1210 - (10 * this.home) / this.height, 0)
    if (mode === 1) {
      if (id === 'pulm') {
        this.target.set(0, 1313, 0)
        this.desired = Math.max(422, (440 * this.height) / this.width)
      } else {
        this.fit()
      }
    } else if (this.studyingHeart) {
      this.target.copy(this.detailHeart.position)
      this.desired = Math.max(
        180,
        (160 * this.height) / this.width,
        (130 * this.height) / Math.max(this.height - 172, 190),
      )
    } else if (focus && this.study) {
      const size = this.bounds(id).getSize(vec())
      this.target.copy(this.study.position)
      this.desired = Math.max(
        size.y * 1.42,
        (size.y * this.height) / Math.max(this.height - 184, 160),
        ((size.x * this.height) / this.width) * 1.48,
        size.z * 1.13,
        size.x * 1.16,
      )
    } else if (focus) {
      const box = this.bounds(id)
      const size = box.getSize(vec())
      box.getCenter(this.target)
      this.desired = Math.max(size.y * 1.68, (size.x * 1.58 * this.height) / this.width, size.z * 1.55, 34)
    } else if (this.view === 'full' || ['skeleton', 'muscle', 'skin'].includes(id)) {
      this.fit()
      this.start = this.home
    } else if (this.located) {
      const point = this.anchor(id)
      const [x, y, z] = point
      const extent =
        {
          brain: 360,
          eyes: 220,
          tongue: 213,
          hindbrain: 260,
          pituitary: 155,
          thyroid: 186,
          trachea: 520,
          spinal: 730,
          thymus: 254,
          heart: 415,
          lung: 535,
          liver: 430,
          stomach: 348,
          spleen: 282,
          pancreas: 315,
          gall: 222,
          kidney: 398,
          adrenal: 308,
          food: 490,
          bowel: 460,
          colon: 508,
          bladder: 238,
          ureter: 494,
          aorta: 615,
          cava: 610,
          diaphragm: 455,
          uterus: 232,
          ovary: 204,
          prostate: 172,
          testis: 247,
        }[id] || 440
      const paired = ['kidney', 'adrenal', 'ovary', 'testis', 'ureter', 'lung', 'eyes'].includes(id)
      const centre = this.bounds(id).getCenter(vec())
      this.target.set(paired ? 0 : centre.x, id === 'testis' ? 817 : id === 'ovary' ? 879 : centre.y, z)
      this.desired = extent * Math.max(1, (this.height / this.width) * 0.84)
    }
    if (!animate) {
      this.span = this.desired
      this.angles.copy(this.targetRotation)
      this.center.copy(this.target)
    }
    this.start = !mode && !focus && !this.located ? this.home : this.desired
  }
  fit() {
    const top = this.state.mode === 0 ? 90 : 32
    const bottom = this.width < 550 ? 127 : 99
    this.desired = Math.max(
      (1724 * this.height) / Math.max(this.height - top - bottom, 160),
      (790 * this.height) / this.width,
    )
    this.target.set(0, 860 + (this.desired * (top - bottom) * 0.5) / this.height, 0)
    this.targetRotation.set(0, 0)
  }
  get located() {
    return this.view === 'local' && !this.state.focus && this.state.mode === 0
  }
  anchor(id) {
    const anchors = {
      aorta: [23, 1369, 9],
      cava: [-32, 1386, 28],
      brain: [0, 1662, 55],
      hindbrain: [18, 1585, -70],
      testis: [-17, 782, 61],
      prostate: [5, 859, 8],
      uterus: [-4, 881, -17],
      ovary: [33, 882, -19],
      bladder: [0, 890, 34],
      thyroid: [14, 1458, 14],
      eyes: [31, 1590, 74],
      gall: [-46, 1149, 65],
      tongue: [0, 1525, 58],
      pancreas: [17, 1122, 35],
      stomach: [67, 1171, 76],
      spleen: [86, 1167, 20],
      trachea: [0, 1420, 6],
      ureter: [48, 1012, -8],
      kidney: [-63, 1105, 4],
      lung: [-81, 1318, 48],
    }
    return anchors[id] || lookup[id].point
  }
  get studyingHeart() {
    return this.state.focus && this.state.id === 'heart' && this.state.mode === 0
  }
  bounds(id) {
    if (this.studyingHeart)
      return this.detailHeart.geometry.boundingBox.clone().translate(this.detailHeart.position)
    if (this.study && this.state.focus && id === this.state.id)
      return this.study.geometry.boundingBox.clone().applyMatrix4(this.study.matrix)
    const box = new T.Box3()
    for (const key of lookup[id].parts) box.union(this.geometry[key].boundingBox)
    return box
  }
  configure() {
    const { id, mode, focus, hidden, bones, shell, organs: show, vascular } = this.state
    const cycle = mode === 1
    const selected = lookup[id].parts
    const female = this.state.sex === 'female'
    const dim = this.located || deep.includes(id)
    for (const [k, m] of Object.entries(this.nodes)) {
      let opacity = 1,
        depthWrite = true,
        depthTest = true,
        order = 1
      const stub = ['topA', 'topV', 'pBase'].includes(k)
      const active = !cycle && (selected.includes(k) || (stub && focus && id === 'heart'))
      const vessel = vessels.includes(k)
      if ((vessel || stub) && !focus) {
        m.visible = false
        continue
      }
      const bone = k === 'skeleton' || k === 'skull'
      const isSurface = k === 'skin'
      const isLung = k.startsWith('lung')
      const isCore = k === 'heart'
      if (isSurface) m.material = active ? this.solid : this.shell
      if (k === 'eyes') m.material = active ? this.realEyes : this.socket
      if (bone) m.material = active ? this.skeletal : this.bone
      if (!active) {
        if (['uterus', 'fallopian_tubes', 'ovary_l', 'ovary_r'].includes(k) && !female) opacity = 0
        if (['testis', 'prostate'].includes(k) && female) opacity = 0
        if (['muscle', 'eyes', 'tongue', 'diaphragm', 'thymus', 'spinal'].includes(k)) opacity = 0
        if (k === 'eyes' && shell) {
          opacity = 0.95
          order = 3
        }
        if (isLung) {
          opacity = 0.92
          order = 8
          depthWrite = false
        }
        if (isSurface) {
          opacity = shell ? 0.95 : 0
          order = 40
          depthWrite = false
          depthTest = false
        }
        if (bone) {
          opacity = bones ? (k === 'skull' ? 0.032 : 0.082) : 0
          order = 23
          depthWrite = false
          depthTest = false
        }
        if (vessel) {
          order = 4
          if (!vascular) opacity = 0
          if (k === 'artery' || k === 'vein') opacity *= 0.87
        }
        if (!show && !bone && !vessel && !isSurface && k !== 'eyes') opacity = 0
      }
      if (cycle) {
        if (isSurface || bone || k === 'eyes') opacity *= 0.72
        else if (isCore) {
          opacity = 0.91
          order = 1
        } else if (opacity > 0) {
          opacity = isLung ? 0.13 : 0.055
          depthWrite = false
          order = 0
        }
      } else if (focus) {
        if (!active) opacity = 0
        if (id === 'lung' && isLung) {
          opacity = 0.92
          order = 6
          depthWrite = false
        }
        if (vessel) order = 5
      } else if (active) {
        if (dim || ['skeleton', 'muscle', 'skin', 'eyes', 'tongue'].includes(id)) {
          order = 21
        }
        if (isLung) {
          opacity = 0.93
          order = 7
          depthWrite = false
        }
        if (vessel && !dim) order = 5
      } else if (
        (dim || ['skeleton', 'muscle', 'skin', 'eyes', 'tongue'].includes(id)) &&
        !isSurface &&
        !bone
      ) {
        opacity *= 0.4
        depthWrite = false
      }
      if (stub && !active) opacity = 0
      if (!focus && id === 'skin' && !active && shell && !hidden.has('skin')) opacity = 0
      if (!focus && id === 'skeleton' && !active && !isSurface) opacity *= 0.25
      if (!focus && id === 'muscle' && !active && !isSurface) opacity *= 0.28
      if (!cycle && !focus) {
        if (
          (!show && !vessel && !bone && !isSurface && k !== 'eyes') ||
          (!bones && bone) ||
          (!shell && isSurface) ||
          (!vascular && vessel)
        )
          opacity = 0
      }
      if (this.located && !active) {
        if (vessel) {
          opacity *= 0.26
          depthWrite = false
        }
        if (isSurface) opacity *= 0.26
        if (bone) opacity *= 0.74
      }
      if (!cycle && hidden.has(k)) opacity = 0
      const mat = m.material
      m.visible = !!opacity
      mat.uniforms.alpha.value = opacity
      mat.uniforms.glow.value = active && !focus ? 0.34 : 0
      mat.uniforms.expand.value = vessel ? 0.12 : 0
      mat.depthWrite = depthWrite
      mat.depthTest = depthTest
      m.renderOrder = order
    }
    this.network.show(this)
    const detailed = this.studyingHeart
    const inBody = !focus && this.nodes.heart.visible
    const mesh = this.detailHeart
    mesh.visible = detailed || inBody
    if (mesh.visible) {
      const model = this.hearts[detailed ? this.heartView : 'heart']
      if (mesh.userData.source !== model.name) {
        mesh.userData.source = model.name
        for (const key of ['albedo', 'normalMap', 'roughness']) mesh.material.uniforms[key].value = model[key]
      }
      mesh.geometry = detailed ? model.high : model.low
      mesh.position.fromArray(heartOrigin)
      mesh.scale.setScalar(detailed ? 1 : heartScale)
      mesh.material.uniforms.alpha.value =
        detailed || cycle || id === 'heart'
          ? 1
          : this.located
            ? id === 'lung'
              ? 0.86
              : 0.19
            : this.nodes.heart.material.uniforms.alpha.value
      if (!cycle && !detailed && ['aorta', 'cava'].includes(id)) mesh.material.uniforms.alpha.value = 0.56
      if (this.state.xray && inBody && !cycle && id !== 'heart')
        mesh.material.uniforms.alpha.value = id === 'lung' ? 0.65 : 0.24
      mesh.material.side = mesh.material.uniforms.alpha.value < 1 ? T.FrontSide : T.DoubleSide
      mesh.material.uniforms.glow.value = !detailed && id === 'heart' ? 0.28 : 0
      mesh.material.depthWrite = mesh.material.uniforms.alpha.value >= 0.85
      mesh.renderOrder = !cycle && id === 'heart' ? 19 : 3
      for (const key of [...lookup.heart.parts, 'topA', 'topV', 'pBase']) this.nodes[key].visible = false
    }
    if (this.study && focus && !cycle) {
      for (const m of Object.values(this.nodes)) m.visible = false
    }
    this.assembly.detail(this.located ? id : null, () => {
      this.assembly.show(this)
      this.redraw()
    })
    this.assembly.show(this)
    this.halo.visible =
      !cycle &&
      !focus &&
      !!lookup[id].point &&
      (this.assembly.visible.has(id) ||
        (this.network.visible.has(id) && ['aorta', 'cava'].includes(id)) ||
        selected.some((k) => this.nodes[k].visible) ||
        (id === 'heart' && mesh.visible))
    if (this.halo.visible) {
      this.halo.position.fromArray(this.anchor(id))
      this.halo.scale.setScalar(
        this.located
          ? Math.min(170, ((this.width * this.desired) / this.height) * 0.36)
          : id === 'heart'
            ? 210
            : 165,
      )
      this.halo.material.color.set(id === 'heart' ? 0xff3528 : 0x42eaff)
    }
  }
  update(dt, t) {
    const a = 1 - Math.exp(-dt * 11)
    this.span = T.MathUtils.lerp(this.span, this.desired, a)
    this.center.lerp(this.target, a)
    this.angles.lerp(this.targetRotation, a)
    const camera = this.camera,
      h = this.span * 0.5,
      w = (h * this.width) / this.height
    camera.left = -w
    camera.right = w
    camera.top = h
    camera.bottom = -h
    camera.updateProjectionMatrix()
    this.root.rotation.set(this.angles.y, this.angles.x, 0, 'YXZ')
    this.root.position.copy(this.center).applyQuaternion(this.root.quaternion).negate()
    const beat = this.state.flow ? beats(t) : 0
    for (const k of cardiac) {
      const m = this.nodes[k]
      m.scale.set(1 - 0.058 * beat, 1 - 0.048 * beat, 1 - 0.05 * beat)
      m.position.copy(pivot).sub(pivot.clone().multiply(m.scale))
    }
    let contraction = 0
    if (this.detailHeart.visible) {
      if (!this.studyingHeart)
        this.detailHeart.geometry =
          this.span < 480 || (this.located && this.state.id === 'heart')
            ? this.hearts.heart.high
            : this.hearts.heart.low
      contraction = animateHeart(this.detailHeart, t, this.state.flow)
    }
    this.network.update(t, this.state.flow, this.span / this.height, contraction)
    this.halo.material.opacity = this.located
      ? 0.06
      : this.detailHeart.visible && this.state.id === 'heart'
        ? 0.1 + beat * 0.13
        : 0.23 + beat * 0.24
    for (const k of vessels) {
      const u = this.nodes[k].material.uniforms
      u.clock.value = t
      u.flow.value = this.state.flow ? 1 : 0
    }
    this.root.updateMatrixWorld()
    camera.updateMatrixWorld()
  }
  project(point) {
    const p = vec().fromArray(point).applyMatrix4(this.root.matrixWorld).project(this.camera)
    return [(p.x + 1) * this.width * 0.5, (1 - p.y) * this.height * 0.5]
  }
  projectHeart(point) {
    return this.project(markerPosition(point, this.detailHeart))
  }
  pins() {
    const { mode, id, focus } = this.state
    if (this.studyingHeart)
      return cardiacPins[this.heartView].map(([name, point, side, dy, desc]) => ({
        name,
        point,
        side,
        dy,
        desc,
      }))
    if (focus && this.study)
      return this.study.userData.pins.map((pin) => ({
        ...pin,
        point: vec().fromArray(pin.point).applyMatrix4(this.study.matrix).toArray(),
      }))
    if (focus) return []
    if (mode === 1) {
      const pins = [
        ['心脏', [21, 1300, 62], 1],
        ['肺动脉', [-50, 1345, -9], -1],
        ['肺静脉', [69, 1332, 19], 1],
        ['主动脉', [13, 1176, -38], 1],
        ['腔静脉', [-15, 1101, -11], -1],
      ]
      return (id === 'pulm' ? pins.slice(0, 3) : [pins[0], ...pins.slice(3)]).map(([name, point, side]) => ({
        name,
        point,
        side,
      }))
    }
    const pelvic =
      this.state.sex === 'female' ? ['bladder', 'uterus', 'ovary'] : ['bladder', 'prostate', 'testis']
    let ids
    if (this.located) {
      ids = pelvic.includes(id) ? [id, ...pelvic.filter((key) => key !== id)] : [id]
    } else if (['skeleton', 'muscle', 'skin'].includes(id)) {
      ids = [id]
    } else {
      ids = [...new Set([id, ...defaultPins, ...pelvic])]
    }
    const labels = ids
      .filter(
        (key) =>
          this.assembly.visible.has(key) ||
          (this.network.visible.has(key) && ['aorta', 'cava'].includes(key)) ||
          lookup[key].parts.some((k) => this.nodes[k].visible) ||
          (key === 'heart' && this.detailHeart.visible),
      )
      .map((key) => ({
        ...lookup[key],
        point: this.anchor(key),
        side: { bladder: -1, prostate: 1, testis: -1, uterus: -1, ovary: 1 }[key],
      }))
    if (this.state.xray && this.state.vascular && labels.length) {
      const pins = vesselPins(id, this.located).filter(
        (p) =>
          !(
            (p.name.includes('腔静脉') && this.state.hidden.has('cava')) ||
            (p.name.includes('主动脉') && this.state.hidden.has('aorta'))
          ),
      )
      return [
        ...(this.located ? labels : labels.filter((o) => ['heart', 'brain', 'lung'].includes(o.id))),
        ...pins,
      ]
    }
    return labels
  }
  pick(x, y) {
    const ray = new T.Raycaster()
    ray.setFromCamera({ x: (x / this.width) * 2 - 1, y: 1 - (y / this.height) * 2 }, this.camera)
    const hits = ray.intersectObjects(
      [
        ...Object.values(this.nodes),
        this.detailHeart,
        ...this.assembly.meshes,
        ...this.network.pickable,
      ].filter((m) => m.visible && !['skin', 'skull', 'skeleton', 'muscle'].includes(m.name)),
      false,
    )
    for (const hit of hits) {
      if (this.assembly.visible.has(hit.object.name)) return hit.object.name
      const organ = organs.find((o) => o.parts.includes(hit.object.name))
      if (organ) return organ.id
    }
  }
  drag(dx, dy, pan) {
    this.manual = true
    if (pan)
      this.target.add(
        vec(-dx, dy, 0)
          .multiplyScalar(this.span / this.height)
          .applyQuaternion(this.root.quaternion.clone().invert()),
      )
    else {
      this.targetRotation.x += dx * 0.009
      this.targetRotation.y = clamp(this.targetRotation.y + dy * 0.007, -1.45, 1.45)
    }
  }
  get minSpan() {
    return this.studyingHeart || this.study
      ? this.start / 8
      : this.located
        ? 48
        : Math.min(this.start * 0.25, 110)
  }
  zoomBy(factor, x = this.width / 2, y = this.height / 2) {
    this.manual = true
    const next = clamp(
      this.desired / factor,
      this.minSpan,
      this.state.focus ? this.start * 2.2 : Math.max(2200, this.home * 1.25),
    )
    const p = vec(x - this.width / 2, this.height / 2 - y, 0).multiplyScalar(
      (this.desired - next) / this.height,
    )
    this.target.add(p.applyQuaternion(this.root.quaternion.clone().invert()))
    if (this.state.focus) {
      const focusCenter = this.bounds(this.state.id).getCenter(vec())
      this.target
        .sub(focusCenter)
        .clampLength(0, this.start * (this.studyingHeart || this.study ? 0.49 : 0.32))
        .add(focusCenter)
    } else {
      if (next > this.home && next > this.desired) {
        this.target.lerp(vec(0, 820, 0), clamp((next - this.home) / Math.max(1, 1910 - this.home), 0, 1))
      }
      this.target.y = clamp(this.target.y, -20, 1740)
      this.target.x = clamp(this.target.x, -340, 340)
    }
    this.desired = next
  }
}
