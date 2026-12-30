import { LymphLayer } from './lymph.js'
import { NerveLayer } from './nerves.js'
import { showRegions } from './indication-regions.js'
import * as T from 'three'
import { material, oralBones, vessels } from './atlas'
import { animateOrgan, moveAnchor, moveBodyAnchor, moveChestPoint, chestExcursion } from './organ-motion'
import { Vasculature } from './vessels'
import { bedOverview, includesBed } from './capillary-renderer'
import { archFit, heartOrigin, heartScale, vesselPins } from './circulation'
import { outflows } from './cardiac-outflow'
import { heartMesh, setHeartView, animateHeart, cardiacPins, markerPosition } from './heart'
import { lookup, organs } from './data'
import { defaultLayers, layerFor, outerLayers } from './layers'
import { femaleGeometry, femaleMuscle, femaleHeight, femaleLandmark, femalePoint, chestScale } from './female'

const vec = (...p) => new T.Vector3(...p)
const clamp = T.MathUtils.clamp
const pivot = vec(19, 1303, 25)
const beats = (t) => Math.pow(0.5 + 0.5 * Math.sin(Math.PI * 2 * (1.2 * t - 0.14)), 3)
const cardiac = ['heart', 'crown', 'cardiac']
const defaultPins = ['brain', 'food', 'lung', 'heart', 'liver', 'stomach', 'kidney', 'bowel']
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
  constructor(geometry, hearts, assembly, muscle, redraw) {
    this.geometry = geometry
    this.scene = new T.Scene()
    this.camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 8500)
    this.camera.position.z = 4000
    this.root = new T.Group()
    this.scene.add(this.root)
    // Skip the whole interior behind solid skin, including the animated vessels.
    // A few neck meshes extend past the surface and would otherwise show through.
    this.interior = new T.Group()
    this.root.add(this.interior)
    this.muscle = muscle
    this.models = { male: { geometry, muscle } }
    this.activeModel = 'male'
    this.deep = new T.Group()
    this.interior.add(this.deep)
    this.nodes = {}
    for (const [k, g] of Object.entries(geometry)) {
      const m = k === 'muscle' ? heartMesh(muscle.study) : new T.Mesh(g, material(k))
      if (k === 'muscle') {
        m.geometry = muscle.high
        m.material.defines.MUSCLE_BODY = 1
        m.material.uniforms.context = { value: 1 }
      }
      m.name = k
      this.nodes[k] = m
      const parent = k === 'skin' ? this.root : k === 'muscle' ? this.interior : this.deep
      parent.add(m)
    }
    this.lymph = new LymphLayer(this.deep)
    this.nerves = new NerveLayer(this.deep)
    this.network = new Vasculature(this.deep, assembly.fit)
    this.assembly = assembly
    assembly.attach(this.deep)
    this.redraw = redraw
    this.view = 'torso'
    this.hearts = hearts
    this.detailHeart = heartMesh(hearts.heart)
    this.heartView = 'heart'
    this.detailHeart.material.defines.CORONARY = 1
    this.detailHeart.material.uniforms.coronary = { value: false }
    this.detailHeart.material.uniforms.supplyClock = this.network.time
    this.detailHeart.material.uniforms.supplyStage = this.network.stage
    this.detailHeart.name = 'heart'
    this.deep.add(this.detailHeart)
    // Each transparent layer needs only its closest surface. A depth pass
    // prevents stacked muscle groups and overlapping ribs from turning opaque.
    this.chest = { value: new T.Vector2() }
    this.depthPasses = {}
    const depthMaterial = new T.ShaderMaterial({
      vertexShader: this.nodes.skin.material.vertexShader,
      fragmentShader: 'void main(){gl_FragColor=vec4(0.);}',
      defines: { CHEST_WALL: 1 },
      uniforms: { expand: { value: 0 }, chest: this.chest },
      colorWrite: false,
      transparent: true,
      depthWrite: true,
      side: T.DoubleSide,
      forceSinglePass: true,
    })
    for (const [key, layer] of Object.entries({ ...outerLayers, skull: 'bones' })) {
      const m = this.nodes[key]
      if (key !== 'muscle') {
        m.material.dispose()
        m.material = material(key, layer === 'shell' ? 'shell' : 'anatomy')
      }
      m.material.defines.CHEST_WALL = 1
      m.material.uniforms.chest = this.chest
      const mask = new T.Mesh(m.geometry, depthMaterial)
      this.depthPasses[key] = mask
      m.renderOrder = { bones: 23, muscle: 25, shell: 27 }[layer]
      mask.renderOrder = m.renderOrder - 1
      m.material.depthWrite = false
      m.material.depthTest = true
      m.parent.add(mask)
    }
    this.hyoid = new T.Mesh(new T.BufferGeometry(), material('skull', 'anatomy'))
    this.hyoid.material.side = T.FrontSide
    this.hyoid.renderOrder = 21
    this.deep.add(this.hyoid)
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
      layers: defaultLayers(),
      bronze: false,
      xray: null,
    }
    this.configure()
  }
  get female() {
    return this.activeModel === 'female'
  }
  get modelHeight() {
    return this.female ? femaleHeight : 1720
  }
  ensureModel(sex) {
    if (!this.models[sex]) {
      const { geometry, muscle } = this.models.male
      const skin = femaleGeometry(geometry.skin, { skin: true })
      const high = femaleMuscle(muscle.high, skin, 144)
      this.models.female = {
        geometry: {
          ...geometry,
          skin,
          skull: femaleGeometry(geometry.skull),
          skeleton: femaleGeometry(geometry.skeleton, { skeleton: true }),
          muscle: high,
        },
        muscle: { ...muscle, high, low: femaleMuscle(muscle.low, skin, 68) },
      }
    }
    return this.models[sex]
  }
  selectModel(sex) {
    if (sex === this.activeModel) return
    this.ensureModel(sex)
    this.activeModel = sex
    this.geometry = this.models[sex].geometry
    this.muscle = this.models[sex].muscle
    for (const key of Object.keys(this.depthPasses)) {
      const mesh = this.nodes[key]
      mesh.geometry = this.depthPasses[key].geometry = this.geometry[key]
      mesh.material.uniforms.female.value = this.female ? 1 : 0
    }
  }
  refineMuscle() {
    const { male, female } = this.models
    male.geometry.muscle = male.muscle.high
    if (female)
      female.geometry.muscle = female.muscle.high = femaleMuscle(male.muscle.high, female.geometry.skin, 144)
  }
  landmark(point) {
    return this.female ? femaleLandmark(point) : point
  }
  resize(w, h) {
    this.width = w
    this.height = h
    const margin = h < 372 ? 134 : 182
    this.home = Math.max((1000 * h) / Math.max(h - margin, 105), ((w < 550 ? 650 : 630) * h) / w)
    if (!this.manual) this.frame(false)
  }
  frame(animate = true) {
    const { mode, id, focus } = this.state
    this.manual = false
    this.targetRotation.set(0, 0)
    this.desired = this.home
    this.target.set(0, this.landmark([0, 1210, 0])[1] - (10 * this.home) / this.height, 0)
    if (mode === 1) {
      if (id === 'pulm') {
        this.target.fromArray(this.landmark([0, 1313, 0]))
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
    } else if (focus && (this.study?.name === 'skeleton' || (this.female && id === 'muscle'))) {
      this.fit()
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
    } else if (this.view === 'face') {
      this.target.fromArray(this.landmark([0, 1600, -12]))
      this.desired = Math.max(
        316,
        (224 * this.height) / this.width,
        (266 * this.height) / Math.max(120, this.height - 186),
      )
    } else if (this.meridianCourse || this.view === 'meridian-surface') {
      // Fit the selected route or group without committing a new layer preset.
      const { center, span, width, height, back } = this.courseFrame
      this.desired = Math.max(
        span,
        (width * this.height) / this.width,
        (height * this.height) / Math.max(145, this.height - 207),
      )
      this.target.copy(center)
      this.target.y -= (24 * this.desired) / this.height
      if (this.courseFrame.collateral) this.targetRotation.copy(this.courseFrame.collateral)
      else this.targetRotation.set(back ? Math.PI : this.courseFrame.yaw || 0, this.courseFrame.pitch || 0)
    } else if (this.view === 'full') {
      this.fit()
      this.start = this.home
    } else if (this.located && id === 'food' && !this.tracingSupply) {
      // Frame the cervical end and the stomach together, clear of the controls.
      this.target.fromArray(this.landmark([17, 1295, 15]))
      this.targetRotation.x = -0.28
      this.desired = Math.max(
        470,
        (365 * this.height) / Math.max(155, this.height - (this.width < 550 ? 210 : 178)),
        (230 * this.height) / this.width,
      )
    } else if (this.located) {
      const point = this.anchor(id)
      const [x, y, z] = point
      const extent =
        {
          brain: 360,
          eyes: 220,
          tongue: 177,
          hindbrain: 260,
          pituitary: 155,
          thyroid: 186,
          trachea: 520,
          spinal: 730,
          thymus: 254,
          heart: 415,
          lung: 500,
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
        }[id] || 440
      const paired = ['kidney', 'adrenal', 'ovary', 'ureter', 'lung', 'eyes'].includes(id)
      const centre = this.bounds(id).getCenter(vec())
      if (this.female) femalePoint(centre)
      this.target.set(paired ? 0 : centre.x, id === 'ovary' ? y : centre.y, z)
      // Close to lateral so the blade doesn't obscure its muscle attachments.
      if (id === 'tongue' && !this.tracingSupply) {
        this.target.fromArray(this.landmark([0, 1523, 34]))
        this.targetRotation.set(1.32, 0.035)
      }
      this.desired = extent * Math.max(1, (this.height / this.width) * 0.84)
    }
    if (!animate) {
      this.span = this.desired
      this.angles.copy(this.targetRotation)
      this.center.copy(this.target)
    }
    this.start = !mode && !focus && !this.located && this.view !== 'face' ? this.home : this.desired
  }
  fit() {
    const compact = this.height < 440
    const top = this.state.mode === 0 ? (compact ? 62 : 90) : 32
    const bottom = compact ? 64 : this.width < 550 ? 127 : 99
    const height = this.modelHeight
    this.desired = Math.max(
      ((height + 4) * this.height) / Math.max(this.height - top - bottom, 90),
      (790 * this.height) / this.width,
    )
    this.target.set(0, height / 2 + (this.desired * (top - bottom) * 0.5) / this.height, 0)
    this.targetRotation.set(0, 0)
  }
  get located() {
    return this.view === 'local' && !this.state.focus && this.state.mode === 0
  }
  get pointFocus() {
    return this.meridianCourse ? this.acuFocus : null
  }
  get meridianCourse() {
    return this.view === 'meridian-course' && !this.state.focus && this.state.mode === 0
  }
  // Only expose a bed belonging to the selected in-body organ. The isolated
  // study, whole-body view and unrelated organs keep their own materials.
  get locatedBed() {
    const { id, layers } = this.state
    if (!this.located || !(id === 'lung' ? this.network.plexus : this.network.beds?.data[id])) return 0
    return includesBed(this, id) ? (layers.capillaries * layers.vascular) / 10000 : 0
  }
  get canStyleVessels() {
    return this.state.mode === 0 && bedOverview(this)
  }
  get arterialFocus() {
    return this.canStyleVessels && this.state.vesselStyle === 'arteries'
  }
  get cast() {
    return this.canStyleVessels && this.state.vesselStyle === 'cast'
  }
  get tracingSupply() {
    return this.located && this.state.xray === 'supply'
  }
  anchor(id) {
    // Leave the anterior interventricular groove clear of the organ marker.
    if (id === 'heart' && this.tracingSupply) return this.landmark([50, 1307, 51])
    if (id === 'food' && this.located && !this.tracingSupply)
      return this.landmark(this.state.id === 'stomach' ? [20, 1250, 6] : [2, 1350, -23])
    const anchors = {
      aorta: [23, 1369, 9],
      cava: [-32, 1386, 28],
      brain: [0, 1662, 55],
      hindbrain: [18, 1585, -70],
      prostate: [5, 859, 8],
      uterus: [-4, 881, -17],
      ovary: [33, 882, -19],
      bladder: [0, 890, 34],
      thyroid: [14, 1458, 14],
      eyes: [31, 1593, 58],
      gall: [-46, 1149, 65],
      pancreas: [17, 1122, 35],
      stomach: [67, 1171, 76],
      spleen: [86, 1167, 20],
      trachea: [0, 1420, 6],
      ureter: [48, 1012, -8],
      kidney: [-63, 1105, 4],
      lung: [-81, 1318, 48],
    }
    return this.landmark(anchors[id] || lookup[id].point)
  }
  get studyingHeart() {
    return this.state.focus && this.state.id === 'heart' && this.state.mode === 0
  }
  bounds(id) {
    if (this.studyingHeart)
      return this.detailHeart.geometry.boundingBox.clone().translate(this.detailHeart.position)
    if (this.study && this.state.focus && id === this.state.id)
      return this.study.userData.bounds.clone().applyMatrix4(this.study.matrix)
    const box = new T.Box3()
    for (const key of lookup[id].parts) box.union(this.geometry[key].boundingBox)
    return box
  }
  configure() {
    this.selectModel(this.state.sex)
    const { id, mode, focus, hidden, layers, xray } = this.state
    const cycle = mode === 1
    this.nodes.skin.material.uniforms.bronze.value = this.state.bronze && !cycle && !focus
    const fadeOuter = xray && this.located
    const locatingOrgan = this.located && layers.organs > 0 && layerFor(id) === 'organs'
    const bed = this.locatedBed
    const oral = this.located && id === 'tongue' && xray === 'organs' && layers.bones > 0
    this.hyoid.visible = oral
    let skull = this.geometry.skull
    if (oral) {
      const model = this.models[this.activeModel]
      model.oral ||= oralBones(skull, this.models.male.geometry.skull)
      skull = model.oral.skull
      this.hyoid.geometry = model.oral.hyoid
      this.hyoid.material.uniforms.alpha.value = Math.sqrt(layers.bones / 100)
    }
    this.nodes.skull.geometry = this.depthPasses.skull.geometry = skull
    for (const [key, m] of Object.entries(this.nodes)) {
      const mask = this.depthPasses[key]
      if (mask) {
        const layer = key === 'skull' ? 'bones' : outerLayers[key]
        let strength = layers[layer] / 100
        if (cycle || this.cast || focus) strength = 0
        else if (this.pointFocus) {
          strength *=
            layer === 'shell'
              ? this.pointFocus.related && !this.pointFocus.zoom
                ? 0.38
                : 0.1
              : layer === 'bones'
                ? 0.052
                : 0.025
        } else if (this.meridianCourse) {
          // Reveal the relevant structures only while reviewing the internal
          // course. Preserve the actual opacity, bronze and X-ray controls.
          strength *= layer === 'shell' ? 0.21 : layer === 'bones' ? 0.14 : 0.055
        } else if (fadeOuter) {
          const jaw = key === 'skull' && oral
          const fade = jaw ? 0.8 : layer === 'shell' ? 0.38 : layer === 'bones' ? 0.19 : 0.095
          strength *= this.tracingSupply ? fade * 0.6 : fade
        } else if (locatingOrgan) {
          // Keep the user's layer values intact, including fully solid layers.
          const reveal = 1 - T.MathUtils.smoothstep(strength, 0.75, 1)
          strength *= 1 - reveal * (layer === 'shell' ? 0.82 : 0.92)
        }
        m.visible = strength > 0
        mask.visible = m.visible && strength < 1
        m.material.depthWrite = strength === 1
        m.material.uniforms.alpha.value = strength
        m.material.uniforms.context.value = fadeOuter ? 0 : 1
        continue
      }
      // An isolated view only displays its final study, never an atlas proxy.
      const core =
        key === 'heart' &&
        !focus &&
        (cycle || this.pointFocus?.organs.includes('heart') || (layers.organs > 0 && !hidden.has(key)))
      m.visible = Boolean(core)
      if (!m.visible) continue
      m.material.uniforms.alpha.value = !cycle ? layers.organs / 100 : 1
      m.material.uniforms.glow.value = 0
      m.material.uniforms.expand.value = 0
      m.renderOrder = 1
    }
    this.interior.visible = this.nodes.skin.material.uniforms.alpha.value < 1
    this.deep.visible = this.nodes.muscle.material.uniforms.alpha.value < 1
    showRegions(this)
    this.nerves.show(this)
    this.lymph.show(this)
    this.network.show(this)
    const detailed = this.studyingHeart
    const inBody = !focus && this.nodes.heart.visible
    const mesh = this.detailHeart
    // Only the explicit circulation overlays may show the root through a lobe.
    const pulmonary = this.located && id === 'lung' && layers.vascular > 0 && (this.tracingSupply || !!bed)
    mesh.material.uniforms.castRoot.value = Number(this.cast)
    mesh.material.uniforms.pulmonaryRoot.value = Number(pulmonary)
    mesh.material.uniforms.coronary.value = this.network.organ === 'heart' && !bed
    const model = this.hearts[detailed ? this.heartView : 'heart']
    mesh.material.transparent = !detailed
    mesh.visible = detailed ? !!model && !model.refine : inBody
    if (mesh.visible) {
      if (mesh.userData.source !== model.name) {
        mesh.userData.source = model.name
        for (const key of ['albedo', 'normalMap', 'roughness']) mesh.material.uniforms[key].value = model[key]
      }
      mesh.geometry = detailed ? model.high : model.low
      setHeartView(mesh, model.name === 'open')
      mesh.position.fromArray(this.landmark(heartOrigin))
      mesh.scale.setScalar(detailed ? 1 : heartScale)
      mesh.material.uniforms.archFit.value.set(
        archFit.start,
        archFit.end,
        detailed ? 0 : archFit.depth / heartScale,
      )
      if (this.female && !detailed) mesh.scale.fromArray(chestScale).multiplyScalar(heartScale)
      let alpha = 1
      if (cycle && id !== 'pulm') alpha -= 0.48 * (layers.capillaries / 100)
      if (!cycle && !detailed) {
        if (this.meridianCourse) alpha = this.courseOrgans.includes('heart') ? 0.96 : 0.13
        else if (this.located && id !== 'heart') alpha = pulmonary ? 0.74 : 0.12
        if (!this.meridianCourse && ['aorta', 'cava'].includes(id)) alpha = 0.56
        if (id === 'heart' && bed) alpha = 0.76
        if (this.arterialFocus) alpha = 0.96
        else if (this.cast) alpha = 0.83
        else alpha *= layers.organs / 100
        if (this.pointFocus) alpha = this.courseOrgans.includes('heart') ? 1 : (0.038 * layers.organs) / 100
      }
      mesh.material.uniforms.alpha.value = alpha
      mesh.material.depthTest = !pulmonary
      mesh.material.side = model.name === 'open' || alpha < 1 ? T.FrontSide : T.DoubleSide
      mesh.material.uniforms.glow.value = !detailed && id === 'heart' ? 0.28 : 0
      mesh.material.depthWrite = mesh.material.uniforms.alpha.value >= 0.85
      const overview = this.canStyleVessels && layers.capillaries
      // Place the pulmonary root between the lung surface and its vessel overlay.
      mesh.renderOrder = detailed ? 0 : pulmonary ? 18 : overview ? 6 : !cycle && id === 'heart' ? 19 : 3
      for (const key of [...lookup.heart.parts, 'topA', 'topV', 'pBase']) this.nodes[key].visible = false
    }
    this.assembly.detail(this.meridianCourse ? this.courseOrgans[0] : this.located ? id : null, () => {
      this.assembly.show(this)
      this.redraw()
    })
    this.assembly.show(this)
    this.halo.visible =
      !cycle &&
      !focus &&
      !this.meridianCourse &&
      this.view !== 'face' &&
      id !== 'skeleton' &&
      !!lookup[id].point &&
      (!this.coveringLayer || id === this.coveringLayer) &&
      (this.assembly.visible.has(id) ||
        (this.network.visible.has(id) && ['aorta', 'cava'].includes(id)) ||
        lookup[id].parts.some((k) => this.nodes[k].visible) ||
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
  get settling() {
    return (
      Math.abs(this.desired - this.span) > 0.01 ||
      this.target.distanceToSquared(this.center) > 0.001 ||
      this.targetRotation.distanceToSquared(this.angles) > 0.000001
    )
  }
  update(dt, t) {
    const a = 1 - Math.exp(-dt * 11)
    this.span = T.MathUtils.lerp(this.span, this.desired, a)
    this.center.lerp(this.target, a)
    this.angles.lerp(this.targetRotation, a)
    // End the easing before a paused study goes idle. Moving the divider
    // must never resume a fraction of the previous camera movement.
    if (this.state.focus && !this.settling) {
      this.span = this.desired
      this.center.copy(this.target)
      this.angles.copy(this.targetRotation)
    }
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
    this.nodes.skin.material.uniforms.surfaceCourse.value =
      this.view === 'meridian-surface' && !!this.courseFrame?.collateral && !this.state.xray
    // The mask must track the exact same triangles as the colour pass.
    const muscle = this.nodes.muscle
    if (this.interior.visible && muscle.visible) {
      const detailed = !this.deep.visible || this.span < 750
      muscle.geometry = this.depthPasses.muscle.geometry = detailed ? this.muscle.high : this.muscle.low
    }
    this.chest.value.set(this.state.flow && !this.state.mode ? chestExcursion(t) : 0, Number(this.female))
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
          this.span < 480 || (this.located && ['heart', 'lung'].includes(this.state.id))
            ? this.hearts.heart.high
            : this.hearts.heart.low
      contraction = animateHeart(this.detailHeart, t, this.state.flow)
    }
    this.network.update(t, this.state.flow, contraction)
    this.network.plexus?.update(t, this)
    this.network.beds?.update(t, this)
    if (this.study?.userData.motion) animateOrgan(this.study, t, this.state.flow)
    if (!this.state.focus && this.interior.visible && this.deep.visible) {
      for (const m of this.assembly.animated.values()) animateOrgan(m, t, this.state.flow)
    }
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
  markerPoint(pin) {
    if (pin.mesh) {
      const p = vec().fromArray(pin.local)
      if (pin.mesh.userData.motion) moveAnchor(pin.mesh, pin.vertex, p)
      return p.applyMatrix4(pin.mesh.matrix).toArray()
    }
    if (pin.coronary) return markerPosition(pin.point, this.detailHeart)
    if (pin.excursion)
      return vec().fromArray(pin.point).addScaledVector(pin.excursion, this.chest.value.x).toArray()
    if (!this.state.focus && !this.state.mode) {
      const mesh = this.assembly.animated.get(pin.id)
      return mesh ? moveBodyAnchor(mesh, pin.point) : pin.point
    }
    if (this.study?.name === 'skeleton' && pin.local) {
      const offset = this.study.children[0].position
      const p = vec().fromArray(pin.local).sub(offset)
      return moveChestPoint(p, this.chest.value).add(offset).applyMatrix4(this.study.matrix).toArray()
    }
    if (!this.study?.userData.motion || pin.vertex == null) return pin.point
    const p = vec().fromArray(pin.local)
    return moveAnchor(this.study, pin.vertex, p).applyMatrix4(this.study.matrix).toArray()
  }
  pins() {
    if (this.view === 'face' && !this.state.focus && !this.state.mode) return []
    const { mode, id, focus } = this.state
    if (this.studyingHeart)
      return cardiacPins[this.heartView].map(([name, point, side, dy, desc]) => ({
        outflow: this.heartView === 'open' ? outflows.find((route) => route.labels.includes(name))?.side : null,
        name,
        point,
        side,
        dy,
        desc,
      }))
    if (focus && this.study)
      return this.study.userData.pins.map((pin) => ({
        ...pin,
        local: pin.point,
        point: vec().fromArray(pin.point).applyMatrix4(this.study.matrix).toArray(),
      }))
    if (focus) return []
    if (mode === 1) {
      const pins = [
        ['心脏', [21, 1300, 62], 1],
        ['肺动脉', [-50, 1345, -9], -1],
        ['肺静脉', [69, 1332, 19], 1],
        ['主动脉', [10.5, 1176, 6.15], 1],
        ['腔静脉', [-15, 1101, 29], -1],
      ]
      return (id === 'pulm' ? pins.slice(0, 3) : [pins[0], ...pins.slice(3)]).map(([name, point, side]) => ({
        name,
        point: this.landmark(point),
        side,
      }))
    }
    const pelvic = this.state.sex === 'female' ? ['bladder', 'uterus', 'ovary'] : ['bladder', 'prostate']
    let ids
    if (this.located) {
      ids = pelvic.includes(id) ? [id, ...pelvic.filter((key) => key !== id)] : [id]
      if (!this.tracingSupply && (id === 'food' || id === 'stomach'))
        ids.push(id === 'food' ? 'stomach' : 'food')
    } else if (this.coveringLayer) {
      ids = [this.coveringLayer]
    } else if (this.state.layers.organs < 20 && this.state.layers.vascular > 0) {
      ids = ['aorta', 'cava']
    } else if (outerLayers[id] && this.nodes[id].visible) {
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
        side: { bladder: -1, prostate: 1, uterus: -1, ovary: 1 }[key],
      }))
    if (this.located && id === 'tongue' && labels.length && !this.tracingSupply && !this.coveringLayer) {
      labels.push(
        { name: '颏舌肌', point: this.landmark([-6, 1521, 48]), side: 1, study: 'tongueMuscles' },
        { name: '舌骨舌肌', point: this.landmark([-12, 1518, 32]), side: -1, study: 'tongueMuscles' },
      )
      if (this.nodes.skull.visible)
        labels.push({
          name: '舌骨',
          point: this.landmark([-6, 1498.5, 19]),
          side: -1,
          study: 'tongueMuscles',
        })
    }
    if ((this.tracingSupply || this.canStyleVessels) && this.state.layers.vascular && labels.length) {
      const pins = vesselPins(id, this.located).filter(
        (p) =>
          !(
            (p.name.includes('腔静脉') && this.state.hidden.has('cava')) ||
            (p.name.includes('主动脉') && this.state.hidden.has('aorta'))
          ),
      )
      return [
        ...(this.located
          ? labels.filter((o) => !this.network.organ || o.id === id)
          : labels.filter((o) => ['heart', 'brain', 'lung'].includes(o.id))),
        ...pins.map(
          (pin) =>
            (this.network.organ !== 'heart' && this.network.pinAt(pin)) || {
              ...pin,
              point: this.landmark(pin.point),
            },
        ),
        ...(this.network.organ === 'heart'
          ? cardiacPins.heart
              .filter(([name]) => ['冠状动脉', '心静脉'].includes(name))
              .map(([name, point, side, dy]) => ({
                name,
                point,
                side,
                dy,
                coronary: true,
                vessel: side > 0 ? 'red' : 'blue',
                step: name === '冠状动脉' ? 1 : 3,
              }))
          : []),
      ]
    }
    return labels
  }
  get coveringLayer() {
    if (!this.interior.visible) return 'skin'
    if (this.nodes.muscle.material.uniforms.alpha.value === 1) return 'muscle'
    return null
  }
  pick(x, y) {
    if (this.coveringLayer) return
    const ray = new T.Raycaster()
    ray.setFromCamera({ x: (x / this.width) * 2 - 1, y: 1 - (y / this.height) * 2 }, this.camera)
    const hits = ray.intersectObjects(
      [
        ...Object.values(this.nodes),
        this.detailHeart,
        ...this.assembly.meshes,
        ...this.network.pickable,
      ].filter((m) => m.visible && (!this.depthPasses[m.name] || m.material.uniforms.alpha.value === 1)),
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
    if (this.state.id === 'skeleton') return this.boneFocus ? 12 : 45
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
      if (this.boneFocus) {
        this.desired = next
        return
      }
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
