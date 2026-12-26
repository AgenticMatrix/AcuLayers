import * as T from 'three'
import { $, ic } from './ui'
import { demoPose, acceptsDemo } from './meridian-demo-pose.js'
import { createProp, demoLights } from './meridian-props.js'
import { viewRotation } from './meridian-surface.js'

const options = { moxa: ['艾灸', 'Flame'], needle: ['针刺', 'PenLine'] }
const seconds = 8
const pair = (point, active) =>
  Object.entries(options)
    .map(
      ([key, [label, icon]]) =>
        `<button data-demo="${key}" aria-pressed="${active === key}" ${acceptsDemo(point, key) ? '' : 'disabled title="本穴不演示此项"'}>${ic(icon, 15)}${label}</button>`,
    )
    .join('')

export function demoButtons(point, active) {
  if (!acceptsDemo(point, 'moxa')) return '<small class="acu-note">仅供定位参照，此处不演示针灸。</small>'
  return `<div class="demo-pair"><span>动态演示</span>${pair(point, active)}</div>`
}

export class PointDemo {
  constructor(body, refresh, onSelect) {
    this.body = body
    this.refresh = refresh
    this.props = {}
    this.panel = $('#acu-demo')
    this.panel.onclick = (e) => {
      const data = e.target.closest('button')?.dataset
      if (!data) return
      if (data.demo) return onSelect(data.demo)
      switch (data.prop) {
        case 'close':
          return onSelect(null)
        case 'play':
          return this.toggle()
        case 'reset':
          this.frame()
          this.refresh()
          break
        case 'restart':
          this.time = this.adjust = 0
          this.setPlaying(true)
          break
      }
    }
    this.panel.oninput = (e) => {
      if (e.target.type !== 'range') return
      this.setPlaying(false)
      this.time = Number(e.target.value)
      this.refresh()
    }
  }
  get animating() {
    return !!this.pose && this.playing
  }
  setPlaying(value) {
    this.playing = value
    const b = this.panel.querySelector('[data-prop=play]')
    if (b) {
      b.innerHTML = ic(value ? 'Pause' : 'Play', 15)
      b.setAttribute('aria-label', value ? '暂停演示' : '播放演示')
    }
    this.refresh()
  }
  toggle() {
    if (this.pose) this.setPlaying(!this.playing)
  }
  clear() {
    this.grab = null
    this.prop?.root.removeFromParent()
    this.lights?.removeFromParent()
    this.body.nodes.skin.material.uniforms.demoSpot.value.w = 0
    this.prop = this.pose = this.pin = null
    this.playing = false
  }
  close() {
    if (!this.mode) return
    this.clear()
    this.mode = null
    this.panel.hidden = true
    this.panel.replaceChildren()
    this.refresh()
  }
  bind(view) {
    if (!this.mode || (this.bound === this.mode && this.pin === view.active)) return
    const first = !this.pin
    const keepPlaying = first
      ? !matchMedia('(prefers-reduced-motion: reduce)').matches
      : this.playing || !this.pose
    this.clear()
    this.pin = view.active
    const { point } = this.pin
    this.bound = this.mode
    const moxa = this.mode === 'moxa'
    if (first) this.time = keepPlaying ? 0 : 4
    this.adjust = 0
    const allowed = acceptsDemo(point, this.mode)
    if (allowed) this.pose = demoPose(view.model.tree, this.pin, this.mode)
    const side = this.pin.side === 1 ? '左' : '右'
    const bilateral = point.sites ? point.sites[this.pin.site][0] : point.bilateral
    const label = point.name + ' ' + point.code + (bilateral ? ' · ' + side : '')
    const tool = (key, name, icon) =>
      `<button data-prop="${key}" aria-label="${name}" title="${name}">${ic(icon, 16)}</button>`
    const controls = this.pose
      ? `<div class="demo-track">
    ${tool('play', '暂停演示', 'Pause')}
    <input type="range" min="0" max="${seconds}" step="0.01" aria-label="演示进度" value="${this.time}">
    ${tool('restart', '重播', 'RotateCcw')}${tool('reset', '重新对准穴位', 'Focus')}
   </div>
   <small>${moxa ? '上下拖动艾条调整悬距' : '左右拖动针柄旋转'} · 仅作动画示意，不提供操作指导</small>`
      : `<small>${allowed ? '此处模型空间不足，已隐藏器具。可切换演示或穴位。' : '本穴仅作定位参照，当前演示不可用。'}</small>`
    this.panel.dataset.mode = this.mode
    this.panel.innerHTML = `<div class="demo-head">
    <div class="demo-pair">${pair(point, this.mode)}</div>
    <strong>${label}</strong><span></span>${tool('close', '结束演示', 'X')}
    </div>${controls}`
    this.panel.hidden = false
    this.refresh()
    if (!this.pose) return
    this.slider = this.panel.querySelector('input')
    this.status = this.panel.querySelector('.demo-head span')
    this.lights ??= demoLights()
    this.body.scene.add(this.lights)
    this.prop = this.props[this.mode] ??= createProp(moxa)
    this.body.root.add(this.prop.root)
    this.prop.bind(this.pose)
    this.setPlaying(keepPlaying)
    this.update(0)
  }
  frame() {
    if (!this.pose) return
    const { width, height, angles, targetRotation, target } = this.body
    const { eye, axis, scale } = this.pose
    const moxa = this.mode === 'moxa'
    targetRotation.copy(viewRotation(eye, angles.x))
    const rotation = new T.Euler(targetRotation.y, targetRotation.x, 0, 'YXZ')
    const span = Math.max(
      moxa ? 238 : 197,
      (165 * height) / width,
      ((moxa ? 153 : 122) * height) / Math.max(height - 246, height * 0.42),
    )
    this.body.desired = span
    target.copy(this.pin.position).addScaledVector(axis, (moxa ? 49 : 33) * scale)
    // The lower controls take more space than the model selector at the top.
    const up = new T.Vector3(0, 1, 0).applyQuaternion(new T.Quaternion().setFromEuler(rotation).invert())
    target.addScaledVector(up, (-Math.min(48, height * 0.06) * span) / height)
    this.body.manual = true
  }
  update(dt) {
    if (!this.pose) return
    if (this.playing) this.time = (this.time + dt) % seconds
    this.prop.update(this.body, this.pin, this.pose, this.time, this.adjust)
    this.slider.value = this.time
    const stage =
      this.time < 2 ? '靠近' : this.time < 6 ? (this.mode === 'moxa' ? '悬停' : '触点旋转') : '移开'
    if (this.status.textContent !== stage) this.status.textContent = stage
  }
  // Only grab the visible tool. Dragging the surrounding anatomy still orbits.
  beginDrag(id, x, y) {
    if (!this.pose) return false
    const { camera, width, height } = this.body
    const group = this.prop.group
    const project = (h) => {
      const p = group.localToWorld(new T.Vector3(0, h, 0)).project(camera)
      return new T.Vector2(((p.x + 1) * width) / 2, ((1 - p.y) * height) / 2)
    }
    const a = project(this.mode === 'moxa' ? 0 : 13),
      b = project(this.mode === 'moxa' ? 94 : 80)
    const axis = b.clone().sub(a),
      delta = new T.Vector2(x, y).sub(a)
    const t = T.MathUtils.clamp(delta.dot(axis) / (axis.lengthSq() || 1), 0, 1)
    const radius = ((this.mode === 'moxa' ? 9 : 2) * height) / this.body.span + 13
    if (delta.addScaledVector(axis, -t).length() > radius) return false
    const caster = new T.Raycaster()
    caster.setFromCamera({ x: (x * 2) / width - 1, y: 1 - (y * 2) / height }, camera)
    const hit = caster.intersectObject(this.body.depthPasses.skin)[0]
    const tool = group.localToWorld(new T.Vector3(0, this.mode === 'moxa' ? t * 94 : 13 + t * 67, 0))
    if (hit && hit.distance + 1 < caster.ray.origin.distanceTo(tool)) return false
    this.grab = { id, x, y, initial: this.adjust }
    return true
  }
  drag(id, x, y) {
    if (this.grab?.id !== id) return false
    const { initial, x: x0, y: y0 } = this.grab
    this.adjust =
      this.mode === 'moxa' ? T.MathUtils.clamp(initial + (y0 - y) * 0.17, -5, 14) : initial + (x - x0) * 0.052
    this.refresh()
    return true
  }
}
