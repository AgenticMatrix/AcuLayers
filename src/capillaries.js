import './capillaries.css'
import * as T from 'three'
import { $, ic } from './ui'
import { organPortrait } from './organ-beds'
import { lookup } from './data'
import { regionalBeds } from './regional-beds'
import { perfusion } from './perfusion'
import { loadPortrait, disposeField } from './portraits'
import { functionFor, organFunctions } from './organ-functions'
import { buildFunction } from './function-scene'
import { samples } from './capillary-bed'
import { bedOverview, includesBed } from './capillary-renderer'
import { buildAlveolarNetwork, buildExchange } from './capillary-scene'

// A separate optical field keeps the body's zoom, rotation, section,
// supply tracing and the user's selection untouched.
const subjects = { ...lookup, ...regionalBeds }
const cycleSeconds = 9

export class Capillaries {
  constructor(body, dismiss, redraw, streaming, playback) {
    this.streaming = streaming
    this.playback = playback
    this.request = 0
    this.body = body
    this.redraw = redraw
    this.panel = $('#capillary')
    this.canvas = $('#cap-model')
    this.field = $('#cap-field')
    this.visible = false
    this.compact = false
    this.cast = false
    this.inset = $('#cap-inset')
    this.connector = $('#cap-inset > svg')
    this.picker = $('#cap-organ')
    this.choice = 'lung'
    const select = () => {
      this.choice = this.picker.value
      this.show(this.context, true)
      this.redraw()
    }
    const step = (n) => {
      const count = this.picker.length
      this.picker.selectedIndex = (this.picker.selectedIndex + n + count) % count
      select()
    }
    this.picker.onchange = select
    $('#cap-prev').onclick = () => step(-1)
    $('#cap-next').onclick = () => step(1)
    const open = (sample) => {
      this.inset.hidden = true
      this.field.prepend(this.canvas)
      this.canvas.tabIndex = 0
      dismiss()
      this.visible = true
      this.resizeWindow(false)
      this.show(this.context, true)
      const study = body.state.focus && body.state.mode === 0
      this.view(sample ? this.previewKind : study ? (this.macro === 'pulmonary' ? 'lung' : 'function') : this.macro || 'function')
    }
    $('#cap-launch').onclick = () => open(false)
    $('#cap-sample').onclick = () => open(true)
    $('#cap-close').onclick = () => this.close()
    $('#cap-supply').onclick = () => {
      if (!this.large) return this.view(this.macro)
      this.cast = false
      this.caption()
      this.redraw()
    }
    $('#cap-net').onclick = () => this.view(this.macro === 'pulmonary' ? 'lung' : 'function')
    $('#cap-play').onclick = playback.toggle
    $('#cap-time').oninput = (e) => this.seek(+e.target.value / 1000)
    $('#cap-gas').onclick = () => this.view('exchange')
    $('#cap-cast').onclick = () => {
      this.cast = !this.cast
      this.caption()
      this.redraw()
    }
    $('#cap-size').onclick = () => this.resizeWindow(!this.compact)
    $('#cap-plus').onclick = () => this.zoom(1.25)
    $('#cap-minus').onclick = () => this.zoom(0.8)
    $('#cap-reset').onclick = () => this.reset()
    this.gestures()
    this.observer = new ResizeObserver(redraw)
    this.observer.observe(this.canvas)
  }
  resizeWindow(compact) {
    this.compact = compact
    this.panel.classList.toggle('compact', compact)
    const button = $('#cap-size')
    button.innerHTML = ic(compact ? 'Maximize' : 'Minimize', 16)
    button.setAttribute('aria-label', compact ? '放大观察窗' : '缩小观察窗')
    this.redraw()
  }
  close() {
    this.visible = false
    this.show(this.context, true)
    this.redraw()
  }
  // The overview has its own selection, independent of the catalogue and
  // camera. Returning from a located organ carries that organ into the inset.
  selectSubject(context, available) {
    const { body, picker } = this
    if (body.located && perfusion[context]) this.choice = context
    const choices =
      available && bedOverview(body)
        ? [...(body.network.plexus ? ['lung'] : []), ...Object.keys(body.network.beds.data)].filter((key) =>
            includesBed(body, key),
          )
        : []
    this.overview = choices.length > 0
    $('#cap-picker').hidden = choices.length < 2
    if (!this.overview) return context
    if (choices.join() !== this.options) {
      this.options = choices.join()
      picker.replaceChildren(...choices.map((key) => new Option(subjects[key].name, key)))
    }
    picker.value = choices.includes(this.choice) ? this.choice : choices[0]
    return picker.value
  }
  show(context, available) {
    this.context = context
    const id = this.selectSubject(context, available)
    this.mechanism = functionFor(id)
    const pulmonary = id === 'lung' || id === 'pulm'
    const beds = this.body.network.beds
    const organ = !!perfusion[id] || !!regionalBeds[id]
    beds.highlight = this.overview ? id : null
    const macro = pulmonary ? 'pulmonary' : organ ? 'organ' : null
    const study = this.body.state.focus && this.body.state.mode === 0
    if (!available || this.id !== id || macro !== this.macro || study !== this.study) this.visible = false
    this.study = study
    if (!this.visible && (this.pending || this.large || this.functional)) {
      this.request++
      this.pending = this.large = this.functional = false
      this.canvas.style.visibility = ''
      if (this.model && this.current !== 'lung') disposeField(this.model)
      this.root?.clear()
      this.model = this.current = null
    }
    this.macro = macro
    if (this.id !== id) {
      this.cursor = 0
      this.lastTime = null
    }
    this.id = id
    // Only lungs have a microscopic vascular specimen. Regional callouts
    // retain their registered body branches, organs preview their function.
    const local = this.body.locatedBed && id === this.body.state.id
    const ready = pulmonary ? this.body.network.plexus : beds.data[id]
    const preview = pulmonary ? 'lung' : regionalBeds[id] ? 'organ' : 'function'
    this.previewKind = available && ready && (this.overview || local) ? preview : null
    if (!this.previewKind || !this.body.state.layers.capillaries) this.inset.hidden = true
    if (this.previewKind) {
      this.previewCaption()
      if (!this.visible && this.model?.display) this.model.time = null
    }
    const launch = $('#cap-launch')
    launch.hidden = !available || this.visible || (!macro && !this.mechanism)
    launch.innerHTML = ic('Microscope', 16) + (study || !macro ? '微观原理' : pulmonary ? '肺部供血' : subjects[id].name + '供血')
    this.panel.hidden = !this.visible
    if (!this.visible) $('#cap-leader').hidden = true
    else {
      if (!this.renderer) this.init()
      if (!this.pending && this.large && this.female !== this.body.female)
        this.view(macro)
    }
  }
  previewCaption() {
    const { id, previewKind } = this
    this.section = { arm: 96, leg: 125 }[id]
    this.inset.dataset.subject = id
    this.inset.dataset.preview = previewKind
    const lesson = previewKind === 'function'
    const lung = previewKind === 'lung'
    const title = lesson ? organFunctions[this.mechanism][0] : lung ? samples.lung[2] : '局部血管网'
    $('#cap-name').textContent = title
    $('#cap-sample').setAttribute('aria-label', '放大' + subjects[id].name + '的' + title)
    $('.cap-key').hidden = lesson
    $('#cap-mini-step').hidden = !lesson
    if (!lesson) {
      $('.cap-key b:first-child').textContent = lung ? '肺小动脉' : '小动脉'
      $('.cap-key b:last-child').textContent = lung ? '肺小静脉' : '小静脉'
    }
  }
  init() {
    this.renderer = new T.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true })
    this.renderer.setPixelRatio(Math.min(2, Math.max(window.devicePixelRatio, 1.5)))
    this.camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 1000)
    this.camera.position.z = 500
    this.scene = new T.Scene()
    const key = new T.DirectionalLight(0xffe5d7, 2.25)
    key.position.set(-4, 6, 5)
    const rim = new T.DirectionalLight(0x96d9ff, 2.6)
    rim.position.set(1, 2, -3)
    this.root = new T.Group()
    this.scene.add(this.root, key, rim, new T.HemisphereLight(0xffeeed, 0x9ba2cf, 1.35))
  }
  load(id, portrait) {
    if (!portrait && id === this.current && this.female === this.body.female && this.subject === this.id)
      return
    if (this.current !== 'lung') disposeField(this.model)
    this.root.clear()
    this.subject = this.id
    this.female = this.body.female
    if (portrait) this.model = portrait
    else if (id === 'organ') this.model = organPortrait(this.body, this.id)
    else if (id === 'function') this.model = buildFunction(this.mechanism)
    else if (id === 'exchange') this.model = buildExchange()
    else if (id === 'lung') this.model = this.septum ??= buildAlveolarNetwork()
    else throw new Error('未知特写类型 ' + id)
    this.root.add(this.model.group)
    this.current = id
  }
  async view(id) {
    const token = ++this.request
    const female = this.body.female
    this.large = id === this.macro
    this.cast = false
    this.gas = id === 'exchange'
    this.functional = id === 'function'
    if (!this.functional || this.current !== 'function') this.cursor = 0
    this.lastTime = null
    this.phase = -1
    const loading = $('#cap-loading')
    this.pending = this.large
    loading.hidden = !this.pending
    this.canvas.style.visibility = 'hidden'
    if (this.pending) $('#cap-leader').hidden = true
    if (this.pending) this.caption(id)
    let portrait
    if (this.large) {
      loading.textContent = '正在载入精细模型'
      try {
        portrait = await loadPortrait(this.body, this.id, this.streaming)
      } catch (err) {
        if (token !== this.request) return
        console.warn('器官特写', err)
        loading.textContent = '未能载入精细模型，请重试或切换到微观原理'
        return
      }
      if (token !== this.request || !this.visible) {
        disposeField(portrait)
        return
      }
      if (female !== this.body.female) {
        disposeField(portrait)
        return this.view(id)
      }
      this.pending = false
      loading.hidden = true
    }
    this.load(id, portrait)
    this.caption()
    this.reset()
    if (this.functional) this.prepareSteps()
  }
  prepareSteps() {
    const chapter = organFunctions[this.mechanism]
    $('#cap-phases').replaceChildren(
      ...chapter.slice(1, 4).map((label, i) => {
        const button = document.createElement('button')
        button.textContent = label
        button.onclick = () => this.seek((i + 0.4) / 3)
        return button
      }),
    )
    $('#cap-legend').replaceChildren(
      ...this.model.legend.map(({ color, name }) => {
        const label = document.createElement('span')
        label.style.setProperty('--key', color)
        label.textContent = name
        return label
      }),
    )
    this.syncPlay()
    this.updateSteps()
  }
  syncPlay() {
    if (!this.visible || !this.functional) return
    const playing = this.playback.playing()
    const button = $('#cap-play')
    button.innerHTML = ic(playing ? 'Pause' : 'Play', 15)
    button.setAttribute('aria-label', playing ? '暂停演示' : '播放演示')
  }
  seek(value) {
    if (this.playback.playing()) this.playback.toggle()
    this.cursor = value
    this.lastTime = null
    this.updateSteps()
    this.redraw()
  }
  // Use one clock for the inset and the enlarged lesson so expanding or
  // closing a paused demonstration keeps the same step and pose.
  advanceLesson(t) {
    if (this.lastTime != null) this.cursor = (this.cursor + (t - this.lastTime) / cycleSeconds) % 1
    this.lastTime = t
    this.model.update(this.cursor)
  }
  updateSteps() {
    const phase = Math.floor(this.cursor * 3)
    $('#cap-time').value = Math.round(this.cursor * 1000)
    if (phase === this.phase) return
    this.phase = phase
    const chapter = organFunctions[this.mechanism]
    $('#cap-note').textContent = chapter[4 + phase]
    Array.from($('#cap-phases').children).forEach((b, i) =>
      b.setAttribute('aria-pressed', String(i === phase)),
    )
  }
  organCaption() {
    const id = this.id
    const route = regionalBeds[id]?.route ||
      {
        heart: ['冠脉分支', '心肌毛细血管', '心静脉'],
        liver: ['肝动脉＋门静脉', '肝血窦', '肝静脉'],
        kidney: ['入球小动脉', '肾小球及管周网', '小静脉'],
        bowel: ['小动脉', '肠壁毛细血管', '门静脉属支'],
        colon: ['小动脉', '肠壁毛细血管', '门静脉属支'],
        stomach: ['小动脉', '胃壁毛细血管', '胃静脉'],
      }[id] || ['小动脉', '毛细血管网', '小静脉']
    const note = this.cast
      ? '铸型使用红色系显示分支层次。关闭铸型可对照器官轮廓和血流方向。'
      : regionalBeds[id]?.levels
        ? '浅层分支沿体表下方延伸，与供血和回流血管相接。图中管径和间距已放大。'
        : id === 'chestWall'
          ? '胸廓内动脉沿胸骨两侧下行，分支向外侧延伸。此处示意前胸壁的供血与回流。'
          : regionalBeds[id]
            ? '沿肌纤维观察纵向细网，靠近体表处可见回折的皮肤血管袢。管径及间距已放大。'
            : perfusion[id][1]
    return [subjects[id].name, ...route, note]
  }
  caption(id = this.current) {
    const { large, gas, cast, functional } = this
    const pulmonary = this.macro === 'pulmonary',
      region = regionalBeds[this.id]
    const chapter = organFunctions[this.mechanism]
    const [title, start, mid, end, note] = functional
      ? chapter
      : id === 'pulmonary'
        ? [
            '肺循环',
            '肺小动脉',
            '肺泡毛细血管网',
            '肺小静脉',
            cast
              ? '铸型突出肺血管分支。拖动看肺背面，滚轮或双指放大查看末梢。'
              : '对照支气管树与肺血管分支。开启毛细血管可叠加肺循环血管网。',
          ]
        : id === 'organ'
          ? this.organCaption()
          : samples.lung
    $('#cap-detail-switch').hidden = !large || !!this.pending
    $('#cap-cast').hidden = !large || !!this.pending
    $('#cap-cast').setAttribute('aria-pressed', String(cast))
    this.panel.classList.toggle('cast', large && cast)
    this.panel.classList.toggle('mechanism', functional)
    $('#cap-context').textContent = functional
      ? '原理示意 · 非等比例'
      : large
        ? '血管分支示意'
        : '局部放大 · 血流慢放'
    $('#cap-title').textContent = gas ? '血气屏障' : title
    $('#cap-tabs').hidden = !this.macro
    $('#cap-supply').hidden = !this.macro
    $('#cap-supply').textContent = pulmonary ? '肺部供血' : region ? '局部血管' : '器官供血'
    $('#cap-net').textContent = pulmonary ? '肺泡网' : '微观原理'
    $('#cap-gas').hidden = !pulmonary
    $('#cap-supply').setAttribute('aria-pressed', String(large))
    $('#cap-net').setAttribute('aria-pressed', String(functional || id === 'lung'))
    $('#cap-gas').setAttribute('aria-pressed', String(gas))
    $('#cap-gases').hidden = !gas
    $('#cap-steps').hidden = $('#cap-legend').hidden = !functional
    $('#cap-scale').hidden = functional
    $('#cap-route').hidden = functional
    this.canvas.setAttribute('aria-label', gas ? '肺泡与毛细血管纵切面' : '拖动旋转' + title + '，滚轮缩放')
    this.panel.dataset.sample = functional ? this.id : id
    this.panel.dataset.subject = this.id
    if (functional) {
      this.panel.dataset.mechanism = this.mechanism
      return
    }
    delete this.panel.dataset.mechanism
    const arrow = ic('ArrowRight', 15)
    $('#cap-route').innerHTML = gas
      ? '<span>O₂ 进入血液</span><span>CO₂ 进入肺泡</span>'
      : '<span>' + start + '</span>' + arrow + mid + arrow + '<span>' + end + '</span>'
    $('#cap-note').textContent = gas
      ? '肺毛细血管内径约 5–8 μm。红细胞变形通过狭窄管腔，气体沿分压差扩散。'
      : note
  }
  reset() {
    this.zoomLevel = 1
    this.root.position.set(0, 0, 0)
    this.root.rotation.set(
      this.gas || this.large || this.functional ? 0 : -0.12,
      this.large && ['hip', 'back'].includes(this.id) ? Math.PI : 0,
      0,
    )
    this.redraw()
  }
  zoom(f, anchor) {
    const old = this.zoomLevel
    this.zoomLevel = T.MathUtils.clamp(
      this.zoomLevel * f,
      0.8,
      this.gas ? 1.22 : regionalBeds[this.id] ? 14 : 5,
    )
    // Keep the selected region under the pointer on the organ view.
    if ((this.large || this.functional) && this.scale) {
      const offset = this.root.position
      if (this.zoomLevel <= 1) offset.set(0, 0, 0)
      else if (anchor) {
        const rect = this.canvas.getBoundingClientRect()
        const factor = (1 - old / this.zoomLevel) / this.scale
        offset.x -= (anchor.x - rect.left - rect.width / 2) * factor
        offset.y += (anchor.y - rect.top - rect.height / 2) * factor
        const limit = (1 - 1 / this.zoomLevel) / 2
        offset.x = T.MathUtils.clamp(offset.x, -this.model.width * limit, this.model.width * limit)
        offset.y = T.MathUtils.clamp(offset.y, -this.model.height * limit, this.model.height * limit)
      }
    }
    this.redraw()
  }
  gestures() {
    const c = this.canvas,
      touches = new Map()
    const separation = () => {
      const [a, b] = touches.values()
      return Math.hypot(a.x - b.x, a.y - b.y)
    }
    c.onwheel = (e) => {
      e.preventDefault()
      this.zoom(Math.exp(-T.MathUtils.clamp(e.deltaY * 0.003, -0.25, 0.25)), e)
    }
    c.onpointerdown = (e) => {
      c.setPointerCapture(e.pointerId)
      touches.set(e.pointerId, e)
    }
    c.onpointermove = (e) => {
      const old = touches.get(e.pointerId)
      if (!old) return
      const distance = touches.size === 2 && separation()
      touches.set(e.pointerId, e)
      if (distance) {
        const [a, b] = touches.values()
        this.zoom(separation() / distance, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
      } else if (!this.gas && touches.size === 1) {
        this.root.rotation.x += (e.y - old.y) * 0.01
        this.root.rotation.y += (e.x - old.x) * 0.01
        this.redraw()
      }
    }
    c.onlostpointercapture = (e) => touches.delete(e.pointerId)
    c.onkeydown = (e) => {
      const key = e.key
      if (!['+', '=', '-', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(key)) return
      e.preventDefault()
      e.stopPropagation()
      if (key === 'Home') this.reset()
      else if (key.length === 1) this.zoom(key === '-' ? 0.8 : 1.25)
      else if (!this.gas) {
        const x = key === 'ArrowUp' || key === 'ArrowDown'
        this.root.rotation[x ? 'x' : 'y'] += key === 'ArrowUp' || key === 'ArrowLeft' ? -0.15 : 0.15
        this.redraw()
      }
    }
  }
  // Use the same WebGL canvas for a registered callout and the expanded
  // study. The user's anatomy camera, selected organ and layers never move.
  anchor(body) {
    const { plexus, beds } = body.network
    return this.macro === 'pulmonary' ? plexus.anchor(body) : beds.anchor(body, this.id)
  }
  preview(t, body, tags) {
    const { mode, id, layers } = body.state
    const box = this.inset
    if (!tags || !this.previewKind || !layers.capillaries || body.height < 410 || body.width < 310) {
      box.hidden = true
      return
    }
    const anchor = this.anchor(body)
    const [x, y] = body.project(anchor)
    const offscreen = x < 22 || x > body.width - 22 || y < 75 || y > body.height - 100
    // Keep the selector accessible when the current organ leaves the frame.
    this.connector.style.display = offscreen ? 'none' : ''
    if (offscreen && $('#cap-picker').hidden) {
      box.hidden = true
      return
    }
    box.hidden = false
    box.classList.toggle('overview', (mode === 1 ? id !== 'pulm' : body.view === 'full') && body.height > 615)
    const sample = $('#cap-card')
    const sx = sample.offsetLeft + sample.offsetWidth
    const sy = sample.offsetTop
    const bend = Math.min(x - 5, Math.max(sx + 8, x - body.width * 0.12))
    this.connector.querySelector('path').setAttribute('d', `M${x} ${y} H${bend} L${sx - 12} ${sy + 12}`)
    for (const dot of this.connector.querySelectorAll('circle')) {
      dot.setAttribute('cx', x)
      dot.setAttribute('cy', y)
    }
    const mini = $('#cap-mini')
    if (
      this.canvas.parentNode !== mini ||
      this.current !== this.previewKind ||
      this.subject !== this.id ||
      this.female !== body.female
    ) {
      this.canvas.style.visibility = ''
      this.canvas.tabIndex = -1
      mini.append(this.canvas)
      if (!this.renderer) this.init()
      this.load(this.previewKind)
      this.root.rotation.set(
        this.previewKind === 'lung' ? -0.12 : 0,
        ['hip', 'back'].includes(this.id) ? Math.PI : 0,
        0,
      )
      this.root.position.set(0, 0, 0)
      this.model.time = null
      this.scale = null
    }
    const w = mini.clientWidth,
      h = mini.clientHeight
    if (!w || !h) return
    // The preview needs fewer frames than the interactive magnifier.
    if (
      w === this.width &&
      h === this.height &&
      this.model.time != null &&
      Math.abs(t - this.model.time) < 0.08
    )
      return
    if (w !== this.width || h !== this.height) this.renderer.setSize(w, h, false)
    this.width = w
    this.height = h
    const span = this.section
      ? (this.section * w) / h / 2
      : Math.max(this.model.width * 0.96, (this.model.height * 0.92 * w) / h) / 2
    if (this.section) {
      const offset = this.model.group.position
      this.root.position.set(-anchor[0] - offset.x, -anchor[1] - offset.y, 0)
    }
    Object.assign(this.camera, { left: -span, right: span, top: (span * h) / w, bottom: (-span * h) / w })
    this.camera.updateProjectionMatrix()
    this.model.time = t
    if (this.previewKind === 'function') {
      this.advanceLesson(t)
      const phase = Math.floor(this.cursor * 3)
      if (phase !== this.model.previewPhase) {
        this.model.previewPhase = phase
        $('#cap-mini-step').textContent = (phase + 1) + ' / 3　' + organFunctions[this.mechanism][phase + 1]
      }
    } else {
      this.model.display?.(w / (2 * span), false)
      this.model.update(t)
    }
    this.renderer.render(this.scene, this.camera)
  }
  draw(t, body, tags) {
    if (!this.visible) return this.preview(t, body, tags)
    if (this.pending) return
    const width = this.canvas.clientWidth,
      height = this.canvas.clientHeight
    if (!width || !height) return
    const leader = $('#cap-leader')
    const linked =
      this.compact && this.macro && body.state.layers.capillaries && (this.overview || this.body.locatedBed)
    leader.hidden = !linked
    if (linked) {
      const [x, y] = body.project(this.anchor(body))
      const end = this.panel.offsetLeft + this.panel.offsetWidth / 2
      const top = this.panel.offsetTop + this.panel.offsetHeight / 2
      leader.style.cssText =
        'left:' +
        x +
        'px;top:' +
        y +
        'px;width:' +
        Math.hypot(top - y, end - x) +
        'px;transform:rotate(' +
        Math.atan2(top - y, end - x) +
        'rad)'
    }
    const scale = Math.min(width / this.model.width, height / this.model.height) * this.zoomLevel
    if (width !== this.width || height !== this.height || scale !== this.scale) {
      this.width = width
      this.height = height
      this.scale = scale
      this.renderer.setSize(width, height, false)
      const x = width / scale / 2,
        y = height / scale / 2
      Object.assign(this.camera, { left: -x, right: x, top: y, bottom: -y })
      this.camera.updateProjectionMatrix()
      const bar = $('#cap-scale')
      const um = [1, 2, 5, 10, 20, 50, 100].find((n) => n * scale >= 36) || 100
      bar.style.width = um * scale + 'px'
      bar.textContent = um + (this.large ? ' mm' : ' μm')
      this.field.style.setProperty('--um', scale + 'px')
    }
    if (this.functional) {
      this.advanceLesson(t)
      this.updateSteps()
    } else if (this.model.time !== t || this.model.display) {
      this.model.update(t)
      this.model.time = t
    }
    const { renderer, model, scene, camera } = this
    model.display?.(scale, this.cast)
    renderer.render(scene, camera)
    if (this.canvas.style.visibility) this.canvas.style.visibility = ''
  }
}
