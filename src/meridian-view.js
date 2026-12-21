import * as T from 'three'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { material } from './atlas'
import { registerSurface, fitSurface, exposed, pointView } from './meridian-surface'
import atlas from './meridians.json'
const { points, channels } = atlas
const colors = Object.fromEntries(channels.map((c) => [c.code, c.color]))
const clamp = T.MathUtils.clamp
const vector = (...args) => new T.Vector3(...args)
const direction = (yaw, pitch) => vector(0, 0, 1).applyEuler(new T.Euler(pitch, yaw, 0, 'YXZ'))

function createModel(registration, skin, female) {
  const model = fitSurface(registration, skin)
  const body = material('skin', 'shell')
  body.uniforms.female.value = Number(female)
  // A slate surface keeps all fourteen channel colors legible.
  body.uniforms.shellColor.value.setRGB(0.26, 0.43, 0.57)
  body.transparent = false
  const mesh = new T.Mesh(skin, body)
  model.routes = new Map()
  for (const c of channels) {
    const positions = []
    for (const line of model.lines) {
      if (line.channel !== c.code) continue
      for (let i = 1; i < line.path.length; i++) {
        const a = line.path[i - 1],
          b = line.path[i]
        // Never bridge the air gap between a limb and the torso.
        if (a.distanceTo(b) > 12) continue
        positions.push(a.x, a.y, a.z, b.x, b.y, b.z)
      }
    }
    if (!positions.length) continue
    const geometry = new LineSegmentsGeometry().setPositions(positions)
    const line = new LineSegments2(
      geometry,
      new LineMaterial({ color: c.color, linewidth: 2, transparent: true, depthWrite: false }),
    )
    mesh.add(line)
    model.routes.set(c.code, line)
  }
  return { ...model, mesh }
}

export class MeridianView {
  constructor(skin, overlay) {
    this.registration = registerSurface(skin, points)
    this.models = new Map()
    this.showLines = true
    this.scene = new T.Scene()
    this.camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 6500)
    this.canvas = overlay
    this.ctx = overlay.getContext('2d')
    this.target = vector()
    this.center = vector()
    this.pitch = this.yaw = this.tx = this.ty = 0
    this.span = this.start = this.desired = 2000
    this.hits = []
    this.labels = []
  }
  setBody(body) {
    const skin = body.geometry.skin
    if (this.model) this.scene.remove(this.model.mesh)
    if (!this.models.has(skin)) this.models.set(skin, createModel(this.registration, skin, body.female))
    this.model = this.models.get(skin)
    this.scene.add(this.model.mesh)
    this.stature = body.modelHeight
    this.resize(this.canvas.clientWidth, this.canvas.clientHeight)
  }
  // Keep the user's rotation and zoom when comparing the two bodies.
  swapBody(body, point, side) {
    const previous = this.active,
      tree = this.model.tree
    const height = this.stature
    this.setBody(body)
    this.filter(this.channel, point, side)
    if (this.local) {
      this.target.sub(previous.position).add(this.active.position)
      const dir = direction(this.tx, this.ty)
      if (exposed(tree, previous, dir) && !exposed(this.model.tree, this.active, dir)) {
        const zoom = this.desired
        this.locate()
        this.desired = zoom
      }
    } else this.target.multiplyScalar(this.stature / height)
    this.update(0, true)
  }
  filter(channel, point, side) {
    this.replayStart = null
    this.channel = channel
    this.active = this.model.pins.find((p) => p.point === point && (!point.bilateral || p.side === side))
    this.pins = this.model.pins.filter((p) => !channel || p.point.channel === channel)
    for (const [code, line] of this.model.routes) {
      line.visible = this.showLines && (!channel || code === channel)
      line.material.linewidth = channel ? 2.6 : 1.65
      line.material.opacity = channel ? 0.98 : 0.83
    }
  }
  resize(w, h) {
    if (!w || !h || !this.stature) return
    const oldFit = this.fitScale
    this.fitScale = Math.max(1, (0.75 * h) / w)
    this.width = w
    this.height = h
    const ratio = Math.min(devicePixelRatio || 1, 2)
    this.canvas.width = Math.round(w * ratio)
    this.canvas.height = Math.round(h * ratio)
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    const next = Math.max((this.stature * h) / Math.max(h * 0.56, h - 164), (810 * h) / w)
    this.desired *= this.local ? this.fitScale / oldFit : next / this.start
    this.start = next
  }
  frame(back = false) {
    this.local = false
    this.target.set(0, this.stature * 0.5, 0)
    this.desired = this.start
    this.face(back ? Math.PI : 0, 0)
  }
  face(yaw, pitch) {
    this.tx = this.yaw + Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw))
    this.ty = pitch
  }
  locate() {
    const pin = this.active
    if (!pin) return
    this.local = true
    const dir = pointView(this.model.tree, pin)
    this.face(Math.atan2(dir.x, dir.z), -Math.asin(dir.y))
    this.target.copy(pin.position)
    this.desired =
      ({ 头颈: 225, 手部: 225, 足部: 255, 上肢: 320, 下肢: 365 }[pin.point.region] || 425) * this.fitScale
  }
  replay() {
    this.replayStart = performance.now()
    this.span = Math.max(this.span, this.desired * 1.7)
  }
  update(dt, immediate = false) {
    const f = immediate ? 1 : 1 - Math.exp(-(this.replayStart == null ? 11 : 4.5) * dt)
    this.yaw += (this.tx - this.yaw) * f
    this.pitch += (this.ty - this.pitch) * f
    this.span += (this.desired - this.span) * f
    this.center.lerp(this.target, f)
    const camera = this.camera
    const height = this.span / 2,
      width = (height * this.width) / this.height
    Object.assign(camera, { left: -width, right: width, top: height, bottom: -height })
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ')
    this.dir = direction(this.yaw, this.pitch)
    camera.position.copy(this.center).addScaledVector(this.dir, 3100)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }
  drag(dx, dy, pan) {
    if (pan)
      this.target.add(
        vector(-dx, dy, 0)
          .multiplyScalar(this.span / this.height)
          .applyQuaternion(this.camera.quaternion),
      )
    else {
      this.tx -= dx * 0.009
      this.ty = clamp(this.ty - dy * 0.007, -Math.PI / 2, Math.PI / 2)
    }
  }
  zoomBy(f, x = this.width / 2, y = this.height / 2) {
    const next = clamp(this.desired / f, 70, this.start * 1.4)
    this.target.add(
      vector(x - this.width / 2, this.height / 2 - y, 0)
        .multiplyScalar((this.desired - next) / this.height)
        .applyQuaternion(this.camera.quaternion),
    )
    this.desired = next
  }
  pick(x, y) {
    const label = this.labels.find((r) => Math.abs(r.x - x) < r.w / 2 && Math.abs(r.y - y) < 15)
    if (label) return label.pin
    let nearest = null,
      distance = matchMedia('(pointer:coarse)').matches ? 16 : 10
    for (const p of this.hits) {
      const d = Math.hypot(p.x - x, p.y - y)
      if (d < distance) {
        nearest = p.pin
        distance = d
      }
    }
    return nearest
  }
  draw(tags) {
    const ctx = this.ctx,
      w = this.width,
      h = this.height,
      small = w < 480
    ctx.clearRect(0, 0, w, h)
    this.labels = []
    this.hits = []
    const pixel = vector()
    for (const pin of this.pins) {
      pixel.copy(pin.position).project(this.camera)
      if (Math.abs(pixel.x) > 1 || Math.abs(pixel.y) > 1 || !exposed(this.model.tree, pin, this.dir)) continue
      const x = ((1 + pixel.x) * w) / 2,
        y = ((1 - pixel.y) * h) / 2
      const selected = pin === this.active
      const color = selected ? '#ffdc8c' : colors[pin.point.channel]
      const rank = selected ? 10 : pin.point.important ? 3 : 1
      this.hits.push({ x, y, pin, selected, color, rank })
    }
    this.hits.sort((a, b) => b.rank - a.rank)
    if (tags) {
      ctx.font = '500 ' + (small ? 12 : 13) + 'px "PingFang SC",sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const taken = [[], []]
      const seen = new Set()
      for (const p of this.hits) {
        const { x, y, pin, selected, color } = p
        const code = pin.point.code
        if (seen.has(code) || y < 48 || y > h - 52) continue
        const text = pin.point.name + '  ' + code
        const width = Math.ceil(ctx.measureText(text).width) + 18
        let sign = x < w / 2 ? -1 : 1
        if (Math.abs(w / 2 - x) < 14) sign = taken[0].length < taken[1].length ? -1 : 1
        if ((sign < 0 ? x : w - x) < width + 25) sign = -sign
        const tx = clamp(
          w / 2 + sign * Math.max(Math.abs(x - w / 2) + width / 2 + 23, w * (small ? 0.345 : 0.333)),
          width / 2 + 6,
          w - width / 2 - 6,
        )
        const used = taken[sign === 1 ? 1 : 0]
        const gap = small ? 42 : 48
        const ty = [0, -1, 1, -2, 2]
          .map((i) => y + i * gap * 0.52)
          .find((t) => t > 65 && t < h - 74 && used.every((u) => Math.abs(t - u) >= gap))
        if (ty === undefined || used.length >= (small ? 4 : 6) || Math.abs(tx - x) < width / 2 + 8) continue
        seen.add(code)
        used.push(ty)
        this.labels.push({ x: tx, y: ty, w: width, pin })
        ctx.strokeStyle = color
        ctx.lineWidth = selected ? 1.5 : 1
        ctx.globalAlpha = selected ? 0.95 : 0.62
        ctx.beginPath()
        ctx.moveTo(x, y)
        const edge = tx - (sign * width) / 2
        ctx.lineTo(x + (edge - x) * 0.65, ty)
        ctx.lineTo(edge, ty)
        ctx.stroke()
        ctx.beginPath()
        ctx.roundRect(tx - width / 2, ty - 14, width, 28, 8)
        ctx.globalAlpha = 0.95
        ctx.fillStyle = selected ? '#392e20' : '#0c2037'
        ctx.fill()
        ctx.globalAlpha = selected ? 1 : 0.45
        ctx.stroke()
        ctx.globalAlpha = 1
        ctx.fillStyle = selected ? color : '#e0edf9'
        ctx.fillText(text, tx, ty + 0.5)
      }
    }
    if (this.replayStart != null) this.drawGuide(ctx)
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const { x, y, selected, color, rank } = this.hits[i]
      const radius = selected ? 5.2 : this.channel || this.span < 800 ? 4 : rank > 1 ? 3.35 : 2.45
      ctx.fillStyle = color
      ctx.strokeStyle = '#09182b'
      ctx.lineWidth = 1.2
      ctx.beginPath()
      ctx.arc(x, y, radius, 0, 2 * Math.PI)
      ctx.fill()
      ctx.stroke()
      if (selected) {
        ctx.strokeStyle = color
        ctx.lineWidth = 1.6
        ctx.beginPath()
        ctx.arc(x, y, 9, 0, 2 * Math.PI)
        ctx.stroke()
      }
    }
  }
  drawGuide(ctx) {
    const t = (performance.now() - this.replayStart) / 1000
    if (t > 2.8) {
      this.replayStart = null
      return
    }
    const target = this.hits.find((p) => p.selected)
    if (!target) return
    const { x, y, pin } = target
    // Trace a neighboring point only if it is named in this guide and visible
    // on the same side. Other references remain in the source caption.
    const name = pin.point.locating.guideFormula.match(/^邻穴 · (.+?) ─/)?.[1]
    const origin =
      name &&
      this.hits.find((p) => p.pin.point.name === name && (!p.pin.point.bilateral || p.pin.side === pin.side))
    const f = Math.max(0, Math.min(1, (t - 0.45) / 1.15))
    ctx.save()
    ctx.lineWidth = 2
    ctx.fillStyle = ctx.strokeStyle = '#ffdc8c'
    ctx.globalAlpha = Math.min(1, (2.8 - t) * 2)
    if (origin && f > 0) {
      const a = origin.x + (x - origin.x) * f,
        b = origin.y + (y - origin.y) * f
      ctx.setLineDash([5, 4])
      ctx.beginPath()
      ctx.moveTo(origin.x, origin.y)
      ctx.lineTo(a, b)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.beginPath()
      ctx.arc(a, b, 4, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.beginPath()
    ctx.arc(x, y, 14 + (1 - f) * 30 + 3 * Math.sin(t * 9), 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }
}
