import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { anatomy, specimen, portal, cutSurface, vector, subjects, axes, palette } from './lab-model'
import { chapters, config, durations, digestion, joints, layers } from './lab-config'
import { articulation, physiology, lymphPulse } from './lab-motion'
import { fitSurface, registerSurface, pointView } from './meridian-surface'
import { femalePoint } from './female'
import atlas from './meridians.json' with { type: 'json' }
import { ic } from './ui'
import './lab.css'

const clamp = T.MathUtils.clamp
const valid = (a, n) =>
  Array.isArray(a) && a.length === n && a.every((v) => Number.isFinite(v) && Math.abs(v) < 10000)
const controls = (fields) =>
  fields
    .map(({ key, name, options, toggle, min, max, unit }) => {
      const field = ' data-field="' + key + '"'
      if (toggle)
        return (
          '<label class="lab-check"><input type="checkbox"' +
          field +
          '><i style="background:#' +
          palette[key].toString(16) +
          '"></i>' +
          name +
          '</label>'
        )
      const html = options
        ? '<select' +
          field +
          '>' +
          Object.entries(options)
            .map(([k, v]) => '<option value="' + k + '">' + v + '</option>')
            .join('') +
          '</select>'
        : '<output data-unit="' +
          unit +
          '"></output><input type="range" min="' +
          min +
          '" max="' +
          max +
          '"' +
          field +
          '>'
      return '<label class="lab-input">' + name + html + '</label>'
    })
    .join('')

export class TeachingLab {
  constructor(body, view, share, wake) {
    Object.assign(this, { body, view, share, wake })
    this.owned = new Set()
    const dialog = (this.dialog = document.createElement('dialog'))
    dialog.id = 'atlas-lab'
    dialog.setAttribute('aria-label', '三维教学')
    dialog.innerHTML = `<div class="lab-head"><b>${ic('BookOpen')} 三维教学</b><span></span><button data-do="search" aria-label="全局搜索">${ic('Search', 17)}</button><button data-do="reset">${ic('RotateCcw', 16)} 复位</button><button data-do="share">分享</button><button data-do="exit" aria-label="退出教学">${ic('X')}</button></div>
     <div class="lab-modes">${Object.entries(chapters)
       .map(
         ([k, [name]], i) =>
           '<button data-chapter="' +
           k +
           '"><small>' +
           String(i + 1).padStart(2, '0') +
           '</small>' +
           name +
           '</button>',
       )
       .join('')}</div>
     <div class="lab-stage"><canvas aria-label="三维教学模型"></canvas><div class="lab-pair"><b>男性</b><b>女性</b></div><div class="lab-lens"></div><div class="lab-caption"></div></div>
     <div class="lab-settings"></div>`
    document.getElementById('app').append(dialog)
    this.$ = (s) => dialog.querySelector(s)
    this.stage = this.$('.lab-stage')
    this.canvas = this.$('canvas')
    this.settings = this.$('.lab-settings')
    this.caption = this.$('.lab-caption')
    this.lens = this.$('.lab-lens')
    this.circle = { value: vector() }
    this.camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 9000)
    new ResizeObserver(() => this.resize()).observe(this.stage)
    dialog.onclose = () => {
      if (this.active) return
      cancelAnimationFrame(this.frame)
      this.clear()
      this.orbit.dispose()
      this.orbit = null
      this.wake()
    }
    dialog.onclick = (e) => {
      const target = e.target.closest('button')?.dataset
      if (!target) return
      if (target.chapter)
        this.open(
          target.chapter,
          this.pin
            ? { code: this.pin.point.code, side: String(this.pin.side), site: String(this.pin.site) }
            : {},
        )
      if (target.do === 'exit') dialog.close()
      if (target.do === 'reset') this.rebuild()
      if (target.do === 'search') document.getElementById('global-search').click()
      if (target.do === 'share') this.share()
      if (target.do === 'play') {
        this.s.running = !this.s.running
        this.playLabel()
      }
      if (target.step != null) {
        this.s.time = Number(target.step) * 200
        this.s.running = false
        this.playLabel()
        this.dirty = true
      }
    }
    this.settings.oninput = (e) => {
      const el = e.target,
        k = el.dataset.field
      if (!k) return
      this.s[k] = el.type === 'checkbox' ? el.checked : el.type === 'range' ? el.valueAsNumber : el.value
      if (el.type === 'range') {
        if (k === 'time') {
          this.s.running = false
          this.playLabel()
        }
        this.dirty = true
        return
      }
      if (k === 'code') this.s.site = '0'
      if (k === 'axis' || k === 'area') this.s.offset = 0
      this.rebuild(el.type === 'checkbox' || ['layer', 'reveal'].includes(k) ? this.pose() : null)
      this.$('[data-field="' + k + '"]')?.focus({ preventScroll: true })
    }
    const move = (e) => {
      if (!this.lens.hasPointerCapture(e.pointerId)) return
      const r = this.stage.getBoundingClientRect()
      this.s.xy = [clamp((e.clientX - r.x) / r.width, 0, 1), clamp((e.clientY - r.y) / r.height, 0, 1)]
      this.dirty = true
    }
    this.lens.onpointerdown = (e) => {
      this.lens.setPointerCapture(e.pointerId)
      move(e)
    }
    this.lens.onpointermove = move
  }
  get active() {
    return this.dialog.open
  }
  pose() {
    return { eye: this.camera.position.toArray(), at: this.orbit.target.toArray(), zoom: this.camera.zoom }
  }
  snapshot() {
    if (!this.active) return
    const state = { running: this.s.running, xy: this.s.xy }
    for (const { key } of this.fields) state[key] = this.s[key]
    return { id: this.id, state, pose: this.pose() }
  }
  open(id = 'point', options = {}, pose = null) {
    if (!Object.hasOwn(chapters, id)) return
    if (!this.renderer) {
      this.renderer = new T.WebGLRenderer({
        canvas: this.canvas,
        alpha: true,
        antialias: true,
        stencil: true,
      })
      this.renderer.localClippingEnabled = true
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.7))
      this.renderer.setScissorTest(true)
    }
    const p = this.view()?.active
    this.id = id
    this.s = { code: p?.point.code, side: String(p?.side || 1), site: String(p?.site || 0), ...options }
    this.s.running = this.s.running !== false
    if (!valid(this.s.xy, 2) || this.s.xy.some((n) => n < 0 || n > 1)) this.s.xy = [0.5, 0.5]
    if (!this.active) this.dialog.showModal()
    this.rebuild(pose)
    this.$('[data-chapter="' + id + '"]').scrollIntoView({ block: 'nearest', inline: 'nearest' })
    this.last = performance.now()
    cancelAnimationFrame(this.frame)
    this.tick(this.last)
  }
  clear() {
    for (const scene of this.scenes || []) scene.traverse((m) => m.material?.dispose())
    for (const g of this.owned) g.dispose()
    this.owned.clear()
    this.scenes = []
    this.effects = []
    this.pin = null
    this.renderer?.renderLists.dispose()
  }
  rebuild(pose = null) {
    this.clear()
    const { id, s } = this
    this.fields = config(id, s)
    // Only use controls defined by this chapter when loading shared scenes.
    const allowed = new Set(['xy', 'running', ...this.fields.map(({ key }) => key)])
    for (const key of Object.keys(s)) if (!allowed.has(key)) delete s[key]
    for (const b of this.dialog.querySelectorAll('[data-chapter]'))
      b.setAttribute('aria-pressed', String(b.dataset.chapter === id))
    this.$('.lab-head span').textContent =
      id === 'compare' ? '同步视角' : this.body.female ? '女性模型' : '男性模型'
    this.lens.hidden = id !== 'window'
    this.$('.lab-pair').hidden = id !== 'compare'
    this.caption.textContent = ''
    const [title, note] = chapters[id]
    const steps =
      id === 'digest'
        ? '<div class="lab-steps">' +
          digestion
            .map(([, name], i) => '<button data-step="' + i + '">' + name.split(' ')[0] + '</button>')
            .join('') +
          '</div>'
        : ''
    this.settings.innerHTML =
      '<h2>' +
      title +
      '</h2><div class="lab-fields">' +
      controls(this.fields) +
      '</div>' +
      steps +
      (durations[id] ? '<button data-do="play"></button>' : '') +
      '<p>' +
      note +
      '</p>'
    this.playLabel()
    for (const el of this.settings.querySelectorAll('[data-field]')) {
      if (el.type === 'checkbox') el.checked = s[el.dataset.field]
      else el.value = s[el.dataset.field]
    }
    this.ranges = [...this.settings.querySelectorAll('input[type=range]')]
    this.setup(id === 'compare' ? false : this.body.female)
    if (id === 'compare') this.setup(true)
    const { camera, orbit } = this
    camera.zoom = 1
    camera.up.set(0, 1, 0)
    if (Math.abs(this.look.y) > 0.985) camera.up.set(0, 0, -1)
    // Recreate controls because their pole transform depends on camera.up.
    orbit?.dispose()
    this.orbit = new OrbitControls(camera, this.canvas)
    this.orbit.minZoom = 0.34
    this.orbit.maxZoom = 25
    this.orbit.addEventListener('change', () => (this.dirty = true))
    camera.position.copy(this.origin).addScaledVector(this.look, 3000)
    this.orbit.target.copy(this.origin)
    if (valid(pose?.eye, 3) && valid(pose?.at, 3) && Number.isFinite(pose.zoom)) {
      camera.position.fromArray(pose.eye)
      this.orbit.target.fromArray(pose.at)
      camera.zoom = clamp(pose.zoom, 0.34, 25)
    }
    this.orbit.update()
    this.resize()
    this.dirty = true
  }
  playLabel() {
    const b = this.$('[data-do="play"]')
    if (b)
      b.innerHTML = ic(this.s.running ? 'Pause' : 'Play', 16) + (this.s.running ? '暂停演示' : '播放演示')
  }
  resize() {
    if (!this.active || !this.scenes?.length) return
    const { clientWidth: w, clientHeight: h } = this.stage
    if (!w || !h) return
    this.renderer.setSize(w, h, false)
    const aspect = w / h / this.scenes.length
    const height = this.span * Math.max(1, this.ratio / aspect)
    Object.assign(this.camera, {
      left: (-height * aspect) / 2,
      right: (height * aspect) / 2,
      top: height / 2,
      bottom: -height / 2,
    })
    this.camera.updateProjectionMatrix()
    this.dirty = true
  }
  tick(now) {
    if (!this.active) return
    const { id, s, renderer } = this
    const cycle = durations[id]
    if (cycle && s.running) {
      s.time = (s.time + clamp(now - this.last, 0, 100) / cycle) % 1000
      this.dirty = true
    }
    this.last = now
    if (this.dirty) {
      const { clientWidth: w, clientHeight: h } = this.stage
      if (id === 'window') {
        const r = (Math.min(w, h) * s.radius) / 100
        const [x, y] = s.xy
        Object.assign(this.lens.style, {
          left: x * 100 + '%',
          top: y * 100 + '%',
          width: r * 2 + 'px',
          height: r * 2 + 'px',
        })
        this.circle.value.set(x * w, (1 - y) * h, r).multiplyScalar(renderer.getPixelRatio())
      }
      for (const el of this.ranges) {
        const k = el.dataset.field
        el.value = Math.round(s[k])
        const output = el.previousElementSibling
        output.textContent =
          k === 'time' ? ((s.time * cycle) / 1000).toFixed(1) + ' s' : s[k] + output.dataset.unit
      }
      for (const fn of this.effects) {
        const message = fn(cycle ? (s.time * cycle) / 1000 : 0)
        if (typeof message === 'string') this.caption.textContent = message
      }
      const width = w / this.scenes.length
      this.scenes.forEach((scene, i) => {
        renderer.setScissor(width * i, 0, width, h)
        renderer.setViewport(width * i, 0, width, h)
        renderer.render(scene, this.camera)
      })
      this.dirty = false
    }
    this.frame = requestAnimationFrame((t) => this.tick(t))
  }
  dot(scene, pos, radius, color) {
    const geo = new T.SphereGeometry(radius, 16, 12)
    this.owned.add(geo)
    const mesh = new T.Mesh(geo, new T.MeshBasicMaterial({ color }))
    mesh.position.copy(pos)
    scene.add(mesh)
    return mesh
  }
  surface() {
    const skin = this.body.geometry.skin
    if (this.view()?.model?.skin === skin) return this.view().model
    this.register ??=
      this.view()?.registration || registerSurface(this.body.models.male.geometry.skin, atlas.points)
    if (this.local?.skin !== skin) this.local = fitSurface(this.register, skin)
    return this.local
  }
  setup(female) {
    const { id, s } = this
    const scene = new T.Scene()
    this.scenes.push(scene)
    const sun = new T.DirectionalLight(0xffe8d6, 2.2)
    sun.position.set(-2, 3, 4)
    scene.add(new T.HemisphereLight(0xf6fbff, 0xb3c2dc, 1.95), sun)
    const fit = (p) => (female ? femalePoint(p) : p)
    const area = ['compare', 'window', 'section'].includes(id) ? s.area : 'all'
    const [label, x, y, z, span] = subjects[area]
    let center = fit(vector(x, y, z)),
      height = span,
      look = vector(0, 0, 1)
    let ratio = area === 'all' ? 0.4 : 1
    let groups = Object.keys(layers).filter((k) => s[k])
    const local = id === 'point' || id === 'meridian'
    if (local) {
      const model = this.surface()
      const sites = model.pins.filter((p) => p.point.code === s.code)
      const pin = (this.pin =
        sites.find((p) => p.side === Number(s.side) && p.site === Number(s.site || 0)) ||
        sites.find((p) => p.site === Number(s.site || 0)) ||
        sites[0])
      center = pin.position.clone()
      look = pointView(model.tree, pin)
      height =
        (pin.point.region === '上肢' || Math.abs(center.x) > 200 ? 148 : 220) * (id === 'point' ? 1 : 1.75)
      this.caption.textContent =
        pin.point.name +
        '　' +
        pin.point.code +
        ' · ' +
        (pin.point.bilateral || pin.point.pos[0] ? (pin.side === 1 ? '左侧' : '右侧') : '正中')
      this.dot(scene, center.clone().addScaledVector(pin.normal, 1.5), height * 0.017, 0xffcb57)
      if (id === 'meridian') this.drawRoute(scene, model, pin)
    }
    if (id === 'section') {
      look = vector(...axes[s.axis])
      if (s.axis === 'axial') {
        height = area === 'all' ? 760 : height
        ratio = 1
      }
    }
    if (id === 'nerve') {
      groups.push('nerve')
      if (s.central) groups.push('central')
    }
    if (id === 'window') {
      const reveal = {
        organ: ['organ', 'vessel'],
        muscle: ['muscle'],
        bones: ['bones', 'organ'],
        vessel: ['vessel', 'nerve'],
      }
      groups = ['skin', ...reveal[s.reveal]]
      this.caption.textContent = label + ' · 拖动观察窗'
    }
    if (id === 'digest' || id === 'breath') {
      groups = id === 'digest' ? ['skin', 'organ'] : ['skin', 'organ', 'vessel']
      center = fit(id === 'digest' ? vector(0, 1195, 0) : vector(0, 1326, 0))
      height = id === 'digest' ? 795 : 423
      ratio = id === 'digest' ? 0.55 : 1
    }
    if (id === 'lymph') groups.push('lymph')
    if (id === 'joint') {
      const [, x, y, z, , extent] = joints[s.joint]
      center = fit(vector(x * Number(s.side), y, z))
      look = ['shoulder', 'wrist'].includes(s.joint)
        ? vector(0, 0, 1)
        : vector(Number(s.side), 0.06, 0.2).normalize()
      height = extent
      groups.push('bones')
    }
    if (id === 'compare') {
      groups = [s.layer]
      if (female) scene.position.copy(this.origin).sub(center)
    }
    const pieces = anatomy(this.body, female, groups)
    const meshes = [],
      focus = new T.Box3()
    for (const item of pieces) {
      const { kind, id: key } = item
      if (id === 'digest' && kind === 'organ' && !digestion.some(([name]) => key === name)) continue
      if (
        id === 'breath' &&
        ((kind === 'organ' && !['lung', 'diaphragm', 'heart'].includes(key)) ||
          (kind === 'vessel' && !/^[PR]:/.test(key)))
      )
        continue
      if (id === 'nerve' && kind === 'nerve' && s.nerveId && s.nerveId !== key) continue
      if (id === 'lymph' && kind === 'lymph' && s.basin && s.basin !== key) continue
      if (id === 'joint' && key === 'skull') continue
      let alpha = 1
      if (['meridian', 'nerve', 'lymph', 'digest', 'breath', 'joint'].includes(id)) {
        if (kind === 'skin') alpha = 0.105
        if (kind === 'muscle') alpha = 0.22
        if (kind === 'central') alpha = s.nerveId ? 0.19 : 0.53
        if (id === 'digest' && kind === 'organ') alpha = 0.25
        if (id === 'breath' && key === 'lung') alpha = 0.43
        if (['nerve', 'lymph'].includes(id) && ['bones', 'vessel'].includes(kind)) alpha = 0.155
      }
      const mesh = specimen(item, alpha)
      if (id === 'window' && kind === 'skin') portal(mesh, this.circle)
      if (id === 'joint') this.effects.push(articulation(this, mesh, s, center))
      if (id === 'lymph' && item.nodes) mesh.material.color.setHex(0xb4ef84)
      if (id === 'lymph' && item.curve) lymphPulse(this, scene, item)
      if (
        (id === 'nerve' && s.nerveId && kind === 'nerve') ||
        (id === 'lymph' && s.basin && kind === 'lymph')
      )
        focus.expandByObject(mesh)
      meshes.push(mesh)
      scene.add(mesh)
    }
    if (!focus.isEmpty()) {
      center = focus.getCenter(vector())
      height = Math.max(170, 1.25 * Math.max(...focus.getSize(vector()).toArray()))
      ratio = 1
    }
    if (id === 'point' || id === 'section')
      this.cut(scene, meshes, center, id === 'point' ? this.pin.normal : look, height)
    if (id === 'breath' || id === 'digest') physiology(this, scene, meshes)
    if (id === 'lymph') this.caption.textContent = (s.basin || '淋巴回流') + ' · 向静脉角汇集'
    if (!female || id !== 'compare') Object.assign(this, { origin: center, look, span: height, ratio })
  }
  cut(scene, meshes, origin, normal, height) {
    const plane = new T.Plane(normal.clone().negate())
    const caps = [],
      limits = [],
      rings = new Map()
    for (const m of meshes) {
      const bounds = new T.Box3().setFromObject(m)
      const clip = ['nerve', 'vessel'].includes(m.userData.layer)
      const key = m.material.color.getHex()
      if (clip && rings.has(key)) {
        const order = rings.get(key)
        cutSurface(scene, m, plane, order, this.owned, false)
        limits[order - 1].union(bounds)
        continue
      }
      if (clip) rings.set(key, caps.length + 1)
      const cap = cutSurface(scene, m, plane, caps.length + 1, this.owned)
      cap.quaternion.setFromUnitVectors(vector(0, 0, 1), normal)
      caps.push(cap)
      limits.push(bounds)
    }
    const { s, id } = this
    const at = vector()
    const extent =
      s.axis === 'axial' && s.area === 'all'
        ? 875
        : s.axis === 'sagittal'
          ? 355
          : s.axis === 'coronal'
            ? 180
            : height * 0.5
    this.effects.push(() => {
      const shift = id === 'point' ? -height * 0.006 * s.depth : (extent * s.offset) / 100
      at.copy(origin).addScaledVector(normal, shift)
      plane.setFromNormalAndCoplanarPoint(plane.normal, at)
      caps.forEach((cap, i) => {
        cap.position.copy(at)
        cap.visible = limits[i].intersectsPlane(plane)
      })
      if (id === 'section')
        return (
          subjects[s.area][0] +
          '　' +
          { axial: '横断面', coronal: '冠状面', sagittal: '矢状面' }[s.axis] +
          '　' +
          Math.round(shift) +
          ' mm'
        )
    })
  }
  drawRoute(scene, model, pin) {
    const group = new T.Group()
    group.renderOrder = 2
    scene.add(group)
    const mask = new T.Mesh(model.skin, new T.MeshBasicMaterial({ colorWrite: false }))
    mask.renderOrder = -1
    group.add(mask)
    for (const l of model.lines) {
      if (l.channel !== pin.point.channel || l.side !== pin.side) continue
      const geom = new T.TubeGeometry(new T.CatmullRomCurve3(l.path), Math.max(8, l.path.length), 1.15, 7)
      this.owned.add(geom)
      group.add(new T.Mesh(geom, new T.MeshBasicMaterial({ color: 0x36f9d4 })))
    }
    for (const p of model.pins) {
      if (p === pin || p.side !== pin.side || p.point.channel !== pin.point.channel) continue
      this.dot(group, p.position.clone().addScaledVector(p.normal, 1.4), 2.5, 0x53f6de)
    }
  }
}
