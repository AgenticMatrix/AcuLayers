import * as T from 'three'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { registerSurface, fitSurface, exposed, pointRotation } from './meridian-surface'
import { chestVertex, moveChestPoint } from './organ-motion'
import atlas from './meridians.json'
const { points, channels } = atlas
const colors = Object.fromEntries(channels.map((c) => [c.code, c.color]))
const clamp = T.MathUtils.clamp
const vector = (...args) => new T.Vector3(...args)

function createModel(registration, body) {
  const skin = body.geometry.skin
  const model = fitSurface(registration, skin)
  // Render after the anatomical layers. A depth-only copy of the skin
  // prevents back-facing paths showing through even with the skin hidden.
  const group = new T.Group()
  group.renderOrder = 50
  const mask = new T.Mesh(skin, body.depthPasses.skin.material)
  group.add(mask)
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
    const pair = [0x081c32, c.color].map((color, i) => {
      const line = new LineSegments2(
        geometry,
        new LineMaterial({ color, transparent: true, depthWrite: false }),
      )
      line.material.onBeforeCompile = (shader) => {
        shader.uniforms.chest = body.chest
        shader.vertexShader =
          chestVertex +
          shader.vertexShader
            .replace('vec4( instanceStart,', 'vec4( chestPosition(instanceStart),')
            .replace('vec4( instanceEnd,', 'vec4( chestPosition(instanceEnd),')
      }
      line.renderOrder = i + 1
      group.add(line)
      return line
    })
    model.routes.set(c.code, pair)
  }
  return { group, mask, pins: model.pins, tree: model.tree, routes: model.routes, skin }
}

export class MeridianLayer {
  constructor(body, overlay) {
    this.body = body
    this.registration = registerSurface(body.models.male.geometry.skin, points)
    this.models = new Map()
    this.showLines = true
    this.canvas = overlay
    this.ctx = overlay.getContext('2d')
    this.lastWorld = new T.Matrix4()
    this.hits = []
    this.labels = []
  }
  attach() {
    const body = this.body
    const skin = body.geometry.skin
    if (this.model?.skin !== skin) {
      this.model?.group.removeFromParent()
      if (!this.models.has(skin)) this.models.set(skin, createModel(this.registration, body))
      this.model = this.models.get(skin)
    }
    body.root.add(this.model.group)
    this.resize(body.width, body.height)
  }
  detach() {
    this.model?.group.removeFromParent()
    this.hits = []
    this.labels = []
    this.replayStart = null
  }
  filter(channel, point, side) {
    this.channel = channel
    this.active = this.model.pins.find((p) => p.point === point && (!point.bilateral || p.side === side))
    this.pins = this.model.pins.filter((p) => !channel || p.point.channel === channel)
    this.model.mask.visible = this.showLines && !this.body.state.layers.shell
    for (const [code, [outline, line]] of this.model.routes) {
      outline.visible = line.visible = this.showLines && (!channel || code === channel)
      line.material.linewidth = channel ? 2.7 : 1.8
      outline.material.linewidth = line.material.linewidth + 1.8
    }
    this.opacity(this.body.state.layers.meridians)
  }
  opacity(value) {
    this.canvas.style.opacity = value / 100
    for (const [outline, line] of this.model.routes.values()) {
      line.material.opacity = value / 100
      outline.material.opacity = (0.7 * value) / 100
    }
  }
  resize(w, h) {
    if (!w || !h || (w === this.width && h === this.height && this.ratio === devicePixelRatio)) return
    this.lastPins = null
    this.width = w
    this.height = h
    this.ratio = devicePixelRatio
    const ratio = Math.min(this.ratio || 1, 2)
    this.canvas.width = Math.round(w * ratio)
    this.canvas.height = Math.round(h * ratio)
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  }
  locate() {
    const pin = this.active
    if (!pin) return
    const body = this.body
    body.targetRotation.copy(pointRotation(this.model.tree, pin, body.angles.x))
    body.target.copy(pin.position)
    body.desired =
      ({ 头颈: 225, 手部: 225, 足部: 255, 上肢: 320, 下肢: 365 }[pin.point.region] || 425) *
      Math.max(1, (0.75 * body.height) / body.width)
    body.manual = true
  }
  retarget(prior) {
    const body = this.body
    body.target.sub(prior.position).add(this.active.position)
    const dir = vector(0, 0, 1).applyQuaternion(body.root.quaternion.clone().invert())
    if (!exposed(this.model.tree, this.active, dir)) {
      const span = body.desired
      this.locate()
      body.desired = span
    }
  }
  replay() {
    this.replayStart = performance.now()
    this.body.span = Math.max(this.body.span, this.body.desired * 1.7)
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
    // Surface pins move with the torso even at a fixed camera angle.
    const { root, camera, chest } = this.body
    if (
      this.replayStart == null &&
      this.lastBreath === chest.value.x &&
      this.lastPins === this.pins &&
      this.lastTags === tags &&
      this.lastSpan === this.body.span &&
      this.lastWorld.equals(root.matrixWorld)
    )
      return
    this.lastBreath = chest.value.x
    this.lastPins = this.pins
    this.lastTags = tags
    this.lastSpan = this.body.span
    this.lastWorld.copy(root.matrixWorld)
    const ctx = this.ctx,
      w = this.width,
      h = this.height,
      small = w < 480
    ctx.clearRect(0, 0, w, h)
    this.labels = []
    this.hits = []
    const dir = vector(0, 0, 1).applyQuaternion(root.quaternion.clone().invert())
    const pixel = vector()
    for (const pin of this.pins) {
      moveChestPoint(pixel.copy(pin.position), chest.value).applyMatrix4(root.matrixWorld).project(camera)
      if (Math.abs(pixel.x) > 1 || Math.abs(pixel.y) > 1 || !exposed(this.model.tree, pin, dir)) continue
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
      const radius = selected ? 5.2 : this.channel || this.body.span < 800 ? 4 : rank > 1 ? 3.35 : 2.45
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
