import { buildAxis, drawAxis } from './meridian-axes.js'
import * as T from 'three'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { registerSurface, fitSurface, exposed, pointRotation } from './meridian-surface'
import { chestVertex, moveChestPoint } from './organ-motion'
import { lungCourse, drawCourse, makeCourse, segmentCourse } from './course-view'
import { collateralRotation, visibleSamples } from './meridian-collateral.js'
import { lessons } from './meridian-courses'
import { scales } from './meridian-study'
import atlas from './meridians.json' with { type: 'json' }
const { points, channels } = atlas
const colors = Object.fromEntries(channels.map((c) => [c.code, c.color]))
const clamp = T.MathUtils.clamp
const vector = (...args) => new T.Vector3(...args)
// Label the visible surface away from internal organs near the frame centre.
const regionAnchors = {
  pelvis: [99, 967, 15],
  abdomen: [51, 1071, 77],
  head: [29, 1654, 37],
  face: [47, 1555, 56],
  chest: [107, 1268, 55],
  skin: [165, 1350, 33],
  general: [120, 951, 24],
}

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
  for (const c of [...channels, { code: 'wrist', color: '#ffcc70' }]) {
    const positions = [],
      phase = [],
      arc = [],
      sides = []
    const distance = { 1: 0, '-1': 0 }
    for (const line of c.code === 'wrist' ? model.branches : model.lines) {
      if (line.channel && line.channel !== c.code) continue
      for (let i = 1; i < line.path.length; i++) {
        const a = line.path[i - 1],
          b = line.path[i]
        // Never bridge the air gap between a limb and the torso.
        if (a.distanceTo(b) > 12) continue
        phase.push(distance[line.side] / 175)
        arc.push(distance[line.side])
        sides.push(line.side)
        distance[line.side] += a.distanceTo(b)
        positions.push(a.x, a.y, a.z, b.x, b.y, b.z)
      }
    }
    if (!positions.length) continue
    const geometry = new LineSegmentsGeometry().setPositions(positions)
    geometry.setAttribute('acuPhase', new T.InstancedBufferAttribute(new Float32Array(phase), 1))
    geometry.setAttribute(
      'acuProgress',
      new T.InstancedBufferAttribute(
        Float32Array.from(arc, (d, i) => d / (distance[sides[i]] || 1)),
        1,
      ),
    )
    const cursor = { value: -1 }
    const pair = [0x081c32, c.color].map((color, i) => {
      const line = new LineSegments2(
        geometry,
        new LineMaterial({ color, transparent: true, depthWrite: false }),
      )
      line.material.customProgramCacheKey = () => 'meridian-line-' + i
      line.material.onBeforeCompile = (shader) => {
        shader.uniforms.chest = body.chest
        if (i) {
          shader.uniforms.acuTime = body.acuTime
          shader.uniforms.cursor = cursor
          shader.vertexShader =
            'attribute float acuPhase, acuProgress; varying float pulseAt, at;\n' +
            shader.vertexShader.replace('void main() {', 'void main() { pulseAt=acuPhase; at=acuProgress;')
          shader.fragmentShader =
            'uniform float acuTime, cursor; varying float pulseAt, at;\n' +
            shader.fragmentShader.replace(
              'vec4 diffuseColor = vec4( diffuse, alpha );',
              `vec4 diffuseColor = vec4( diffuse, alpha );
          if(cursor >= 0.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.87,.45),1.-smoothstep(.006,.045,abs(at-cursor)));
          else if (acuTime>=0.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.83,.36),smoothstep(.78,1.,fract(pulseAt-acuTime)));`,
            )
        }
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
    pair[1].userData.cursor = cursor
    model.routes.set(c.code, pair)
  }
  return {
    group,
    mask,
    lines: model.lines,
    pins: model.pins,
    references: model.references,
    tree: model.tree,
    routes: model.routes,
    skin,
  }
}

export class MeridianLayer {
  constructor(body, overlay, facing) {
    this.body = body
    this.facing = facing
    body.acuTime = { value: -1 }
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
    this.facing.textContent = ''
    this.model?.group.removeFromParent()
    this.hits = []
    this.labels = []
    this.animating = false
    this.replayStart = null
  }
  focusFrame(target, side) {
    const body = this.body
    if (target.items) {
      this.focusLabels = target.items.map((t) => {
        const [x, y, z] = regionAnchors[t.key] || t.center || []
        const position = t.layer ? body.landmark([x * side, y, z]) : body.anchor(t.organs[0])
        return { title: t.label, position: vector(...position), region: !!t.layer }
      })
      if (!target.items.length)
        return (
          body.courseFrame || {
            center: vector(0, body.modelHeight / 2, 0),
            span: body.modelHeight * 1.24,
            width: 882,
            height: body.modelHeight,
          }
        )
      if (target.items.length === 1) return this.focusFrame(target.items[0], side)
      const box = new T.Box3()
      for (const item of target.items) {
        if (!item.layer) {
          for (const id of item.organs) box.union(body.bounds(id))
          continue
        }
        const [x, y, z] = item.center
        const halfHeight = item.span * 0.41
        const halfWidth = Math.min(375, x + item.span * 0.35)
        box.expandByPoint(vector(-halfWidth, y - halfHeight, z))
        box.expandByPoint(vector(halfWidth, y + halfHeight, z))
      }
      const bounds = new T.Box3().setFromPoints(
        [box.min, box.max].map((p) => vector(...body.landmark(p.toArray()))),
      )
      const size = bounds.getSize(vector())
      const pelvicPair = target.organs.includes('uterus') && target.organs.includes('bladder')
      return {
        center: bounds.getCenter(vector()),
        span: Math.max(150, size.y * 1.3),
        width: Math.max(175, size.x * 1.4),
        height: Math.max(112, size.y * 1.09),
        yaw: pelvicPair ? -0.74 * side : target.items.some((t) => t.key === 'ear') ? -0.4 * side : 0,
      }
    }
    if (target.layer) {
      const [x, y, z] = target.center
      return {
        center: vector(...body.landmark([x * side, y, z])),
        span: target.span,
        width: target.span * 0.78,
        height: target.span * 0.76,
        yaw: target.yaw * side,
        pitch: ['toes', 'foot'].includes(target.key) ? 0.79 : 0,
      }
    }
    const box = new T.Box3()
    for (const id of target.organs) box.union(body.bounds(id))
    const bounds = new T.Box3().setFromPoints(
      [box.min, box.max].map((v) => vector(...body.landmark(v.toArray()))),
    )
    const size = bounds.getSize(vector())
    return {
      center: bounds.getCenter(vector()),
      span: Math.max(155, size.y * 1.55),
      width: Math.max(155, size.x * 1.43),
      height: Math.max(105, size.y * 1.19),
    }
  }
  filter(
    channel,
    point,
    side,
    angle,
    { site, route, comparison, scale, blind, reference, allowed, passage, segment },
  ) {
    this.channel = channel
    this.blind = blind
    this.facing.textContent = ''
    const bilateral = point.sites ? !!point.sites[site][0] : point.bilateral
    this.active = this.model.pins.find(
      (p) => p.point === point && p.site === site && (!bilateral || p.side === side),
    )
    const distance = (r) =>
      r.position.distanceTo(this.active.position) + 60 * Math.max(0, -r.normal.dot(this.active.normal))
    this.nearby = this.model.references
      .filter((r) => !r.paired || r.side === side)
      .sort((a, b) => distance(a) - distance(b))
      .slice(0, 3)
    this.reference =
      angle === 'anchor'
        ? this.model.references.find((r) => r.name === reference && (!r.paired || r.side === side))
        : null
    this.axis = angle === 'axis' ? buildAxis(this.model, this.active) : null
    if (this.axis?.labels.length) {
      const endpoints = this.axis.labels.map((m) => m.label)
      this.nearby = [
        ...new Set([
          ...this.model.references.filter(
            (r) => endpoints.includes(r.name) && (!r.paired || r.side === side),
          ),
          ...this.nearby,
        ]),
      ].slice(0, 4)
    }
    const focus = this.body.pointFocus
    this.model.group.visible = !focus && !this.unmarked
    if (focus) {
      this.body.courseFrame =
        focus.related && !focus.zoom
          ? {
              center: vector(0, this.body.modelHeight / 2, 0),
              span: this.body.modelHeight * 1.24,
              width: 882,
              height: this.body.modelHeight,
            }
          : this.focusFrame(focus, side)
      this.pins = focus.related ? this.model.pins.filter((p) => focus.related.includes(p.point.code)) : []
      this.labels = []
      this.hits = []
      this.course = this.ruler = null
      this.animating = this.measuring = this.surface = false
      this.body.acuTime.value = -1
      return
    }
    const lesson = lessons[channel]
    const collateral = route?.key.startsWith('luo-')
    const spec =
      route?.path || (angle === 'course' ? lesson?.path : angle === 'branch' ? lesson?.branch : null)
    const full =
      spec &&
      (angle === 'course' && channel === 'LU'
        ? lungCourse(this.body, this.active)
        : makeCourse(this.body, this.model, spec, side, collateral))
    const course = segment != null && full ? segmentCourse(full, segment) : full
    this.stopCount = (full?.labels.length || 1) - 1
    if (course?.organs) this.body.courseOrgans = course.organs
    const ruler =
      angle === 'measure'
        ? scales[scale]
        : angle === 'local' && point.code === 'LU4' && !blind
          ? scales[0]
          : null
    const selection =
      passage?.entries.map((p) => p.code) ||
      route?.points ||
      comparison ||
      (angle === 'measure' && ruler.codes)
    this.pins = this.model.pins.filter((p) => {
      if (allowed && !allowed.has(p.point.code)) return false
      if (selection)
        return (
          selection.includes(p.point.code) &&
          ((!collateral && angle !== 'measure') || !p.point.bilateral || p.side === side)
        )
      return !channel || p.point.channel === channel || (angle === 'wrist' && p.point.code === 'LI1')
    })
    if (this.reference || this.axis) this.pins = [this.active]
    if (segment != null) this.pins = []
    this.course = this.showLines && course
    this.surface = angle === 'surface'
    this.animating =
      this.showLines &&
      (this.surface || !!this.course || angle === 'wrist') &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    this.body.acuTime.value = this.animating ? 0 : -1
    this.measuring = angle === 'measure'
    this.ruler = ruler
    if (course || this.surface || selection) {
      const bounds = new T.Box3().setFromPoints(course?.path || this.pins.map((p) => p.position))
      if (segment == null && angle === 'course' && channel !== 'LU') {
        const primary = this.body.bounds(lesson.organs[0])
        for (const v of [primary.min, primary.max])
          bounds.expandByPoint(vector(...this.body.landmark(v.toArray())))
      }
      const size = bounds.getSize(vector())
      const back = passage
        ? passage.back
        : route
          ? route.back
          : comparison
            ? this.active.normal.z < -0.5
            : !selection && lesson?.back
      this.body.courseFrame =
        segment != null
          ? {
              center: bounds.getCenter(vector()),
              span: Math.max(330, size.y * 1.65),
              width: Math.max(312, size.x + 220),
              height: Math.max(245, size.y * 1.5 + 120),
              back,
            }
          : channel === 'LU' && !selection && !allowed
            ? {
                center: vector(...this.body.landmark([0, this.surface ? 1090 : 1210, 20])),
                span: this.surface ? 860 : 640,
                width: this.surface ? 820 : 525,
                height: this.surface ? 655 : 460,
              }
            : {
                center: bounds.getCenter(vector()),
                span: Math.max(225, size.y * 1.22),
                width: Math.max(210, size.x * 1.14 + (course ? 185 : 105)),
                height: Math.max(138, size.y + 56),
                back,
              }
      if (course?.surface)
        this.body.courseFrame.collateral = collateralRotation(course.surface, back, this.body.angles.x)
    }
    if (this.measuring) this.body.courseFrame.yaw = this.scaleRotation(side)
    this.model.mask.visible = this.showLines && !this.body.state.layers.shell
    const visibleChannels = allowed && new Set(this.pins.map((pin) => pin.point.channel))
    const context =
      this.background &&
      channel &&
      !selection &&
      !blind &&
      (this.surface || angle === 'local' || angle === 'course')
    const permitted =
      context &&
      allowed &&
      new Set(this.model.pins.filter((p) => allowed.has(p.point.code)).map((p) => p.point.channel))
    for (const [code, [outline, line]] of this.model.routes) {
      line.userData.dim = !!context && code !== channel && code !== 'wrist'
      const enabled =
        code === 'wrist'
          ? angle === 'wrist'
          : visibleChannels
            ? visibleChannels.has(code)
            : !channel || code === channel
      outline.visible = line.visible =
        segment == null &&
        this.showLines &&
        (!selection || !!passage) &&
        !this.reference &&
        !this.axis &&
        (enabled || (line.userData.dim && (!permitted || permitted.has(code))))
      line.material.linewidth = line.userData.dim ? 1.55 : channel && !passage ? 2.7 : 1.8
      outline.material.linewidth = line.material.linewidth + 1.8
    }
    this.opacity(this.body.state.layers.meridians)
  }
  opacity(value) {
    this.canvas.style.opacity = value / 100
    for (const [outline, line] of this.model.routes.values()) {
      line.material.opacity = ((line.userData.dim ? 0.28 : 1) * value) / 100
      outline.material.opacity = 0.7 * line.material.opacity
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
    if (this.reference) {
      const body = this.body
      body.targetRotation.copy(pointRotation(this.model.tree, this.reference, body.angles.x, pin))
      body.target.copy(pin.position).lerp(this.reference.position, 0.5)
      body.desired =
        Math.max(162, pin.position.distanceTo(this.reference.position) * 1.87) *
        Math.max(1, body.height / body.width)
      body.manual = true
      return
    }
    const body = this.body
    body.targetRotation.copy(pointRotation(this.model.tree, pin, body.angles.x))
    body.target.copy(pin.position)
    if (this.axis) {
      const box = new T.Box3().setFromPoints(this.axis.lines.flatMap((l) => l.samples.map((s) => s.position)))
      const span = box.getSize(vector()).length()
      body.target.copy(box.getCenter(vector()))
      body.desired = Math.max(145, span * 1.55, (span * 1.32 * body.height) / body.width)
      body.manual = true
      return
    }
    // Keep both reference points of the six-division scale above the toolbar.
    if (pin.point.code === 'LU4') body.target.y -= 41
    body.desired =
      ({ 头颈: 225, 手部: 225, 足部: 255, 上肢: 320, 下肢: 365 }[pin.point.region] || 425) *
      Math.max(1, (0.75 * body.height) / body.width)
    body.manual = true
  }
  wrist() {
    const { body, active } = this
    const end = this.pins.find((p) => p.point.code === 'LI1' && p.side === active.side)
    body.target.copy(active.position).lerp(end.position, 0.57)
    body.targetRotation.set(-active.side * 0.61, -0.1)
    body.desired = Math.max(
      355,
      (225 * body.height) / body.width,
      (240 * body.height) / Math.max(150, body.height - 202),
    )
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
  // A surface pick, not a flat screen-distance check. Opposite sides of
  // the same limb may project to the same pixel. Only score visible sites.
  testSurface(x, y) {
    const { camera, root } = this.body
    const raycaster = new T.Raycaster()
    raycaster.setFromCamera({ x: (2 * x) / this.width - 1, y: 1 - (2 * y) / this.height }, camera)
    const ray = raycaster.ray.applyMatrix4(root.matrixWorld.clone().invert())
    const hit = this.model.tree.raycastFirst(ray, T.DoubleSide)
    if (!hit) return
    const marker = { position: hit.point, normal: hit.face.normal }
    const dir = ray.direction.clone().negate()
    const distance = (pin) => pin.position.distanceTo(hit.point)
    const goals = this.pins.filter((pin) => pin.point === this.active.point)
    const goal = goals.sort((a, b) => distance(a) - distance(b))[0]
    const offset = distance(goal)
    // Tolerance is for this exercise only. A nearer pin on the same
    // channel wins even when the finger or toe landmarks are very close.
    const correct =
      offset <= 12 &&
      exposed(this.model.tree, goal, dir) &&
      !this.pins.some(
        (pin) => pin.point !== goal.point && distance(pin) < offset && exposed(this.model.tree, pin, dir),
      )
    return { correct, goal, marker, feedback: surfaceOffset(this.model.tree, goal, marker) }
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
  // Use the rendered, breathing paths and reject the far side of the skin.
  lineHits(x, y) {
    if (!this.showLines || !this.model.group.visible || this.blind || !this.body.state.layers.meridians)
      return []
    const { camera, root, chest } = this.body
    const cast = new T.Raycaster()
    cast.setFromCamera({ x: (2 * x) / this.width - 1, y: 1 - (2 * y) / this.height }, camera)
    const ray = cast.ray.applyMatrix4(root.matrixWorld.clone().invert())
    const radius =
      ((matchMedia('(pointer:coarse)').matches ? 10 : 5) * (camera.right - camera.left)) /
      (camera.zoom * this.width * root.scale.x)
    const hits = new Map()
    const a = vector(),
      b = vector(),
      closest = vector(),
      dir = ray.direction.clone().negate()
    for (const { channel, path, side, from, to } of this.model.lines) {
      if (!this.model.routes.get(channel)?.[1].visible) continue
      moveChestPoint(a.copy(path[0]), chest.value)
      for (let i = 1; i < path.length; i++) {
        moveChestPoint(b.copy(path[i]), chest.value)
        if (path[i].distanceToSquared(path[i - 1]) <= 144) {
          const d = ray.distanceSqToSegment(a, b, undefined, closest)
          if (d < (hits.get(channel)?.d ?? radius * radius)) {
            const base = path[i - 1].clone().lerp(path[i], a.distanceTo(closest) / (a.distanceTo(b) || 1))
            if (!this.model.tree.raycastFirst(new T.Ray(base, dir), T.DoubleSide, 0, 2300))
              hits.set(channel, {
                channel,
                side,
                d,
                from,
                to,
                nearest: base.distanceToSquared(path[0]) <= base.distanceToSquared(path.at(-1)) ? from : to,
              })
          }
        }
        a.copy(b)
      }
    }
    return [...hits.values()].sort((a, b) => a.d - b.d)
  }
  candidates(x, y, pin) {
    if (this.labels.some((l) => Math.abs(l.x - x) < l.w / 2 && Math.abs(l.y - y) < 15)) return [pin]
    const hit = this.hits.find((h) => h.pin === pin)
    if (!hit) return []
    return this.hits.filter((h) => Math.hypot(h.x - hit.x, h.y - hit.y) < 5).map((h) => h.pin)
  }
  draw(tags) {
    if (this.blind) tags = false
    // Surface pins move with the torso even at a fixed camera angle.
    const { root, camera, chest } = this.body
    if (
      !this.animating &&
      !this.prop &&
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
    if (this.body.pointFocus?.items) {
      if (tags) this.drawFocusLabels()
      return
    }
    if (this.unmarked) return
    const dir = vector(0, 0, 1).applyQuaternion(root.quaternion.clone().invert())
    const pixel = vector()
    for (const pin of this.pins) {
      moveChestPoint(pixel.copy(pin.position), chest.value)
      if (pin !== this.active && this.prop?.covers(pixel, dir, (3 * this.body.span) / h)) continue
      pixel.applyMatrix4(root.matrixWorld).project(camera)
      if (Math.abs(pixel.x) > 1 || Math.abs(pixel.y) > 1 || !exposed(this.model.tree, pin, dir)) continue
      const x = ((1 + pixel.x) * w) / 2,
        y = ((1 - pixel.y) * h) / 2
      const selected = !this.blind && pin === this.active
      const color = this.blind ? '#7ce4de' : selected ? '#ffdc8c' : colors[pin.point.channel]
      const rank = selected
        ? 10
        : this.channel === 'LU' && pin.point.code === 'LI1'
          ? 5
          : pin.point.important
            ? 3
            : 1
      this.hits.push({ x, y, pin, selected, color, rank })
    }
    this.hits.sort((a, b) => b.rank - a.rank)
    const surface = this.course?.surface
    const visible = surface && visibleSamples(surface, dir)
    if (this.course) drawCourse(ctx, this.body, this.course, tags, this.hits, visible)
    if (surface) {
      const blocked = !visible.some(Boolean)
      let caption = blocked ? '络脉已遮挡 · 旋转查看' : ''
      if (surface.palm) {
        const facing = surface.palm.normal.dot(dir)
        const face = facing > 0.35 ? '掌侧' : facing < -0.35 ? '手背侧' : '侧面'
        caption = (surface.palm.side > 0 ? '左手' : '右手') + ' · ' + face + (blocked ? '　络脉已遮挡' : '')
      }
      if (!tags) caption = ''
      if (this.facing.textContent !== caption) this.facing.textContent = caption
    }
    if (this.axis) drawAxis(this, ctx, dir)
    if (this.ruler && tags && this.showLines) this.drawRuler(ctx)
    if (tags && !this.course && !this.prop) {
      ctx.font = '500 ' + (small ? 12 : 13) + 'px "PingFang SC",sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const taken = [[], []]
      const seen = new Set()
      for (const p of this.hits) {
        const { x, y, pin, selected, color } = p
        const code = pin.point.code
        if (seen.has(code) || y < 48 || y > h - 52) continue
        // Split paired labels over the two sides. If a pin turns away from
        // the camera, use its visible counterpart instead.
        if (this.surface && !selected && pin.point.bilateral) {
          const preferred = Number(code.slice(2)) % 2 ? this.active.side : -this.active.side
          if (
            pin.side !== preferred &&
            this.hits.some((p) => p.pin.point === pin.point && p.pin.side === preferred)
          )
            continue
        }
        const text = small && this.surface ? pin.point.name : pin.point.name + '  ' + code
        const width = Math.ceil(ctx.measureText(text).width) + 18
        let sign = x < w / 2 ? -1 : 1
        if (Math.abs(w / 2 - x) < 14) sign = taken[0].length < taken[1].length ? -1 : 1
        const nearEdge = (sign < 0 ? x : w - x) < width + 25
        if (nearEdge && !this.surface) sign = -sign
        const offset =
          nearEdge && this.surface
            ? Math.max(width / 2 + 4, Math.abs(x - w / 2) - width / 2 - 26)
            : Math.max(Math.abs(x - w / 2) + width / 2 + 23, w * (small ? 0.345 : 0.333))
        const tx = clamp(w / 2 + sign * offset, width / 2 + 6, w - width / 2 - 6)
        const used = taken[sign === 1 ? 1 : 0]
        const gap = this.surface ? 36 : small ? 42 : 48
        const ty = (this.channel === 'LU' ? [0, -1, 1, -2, 2, -3, 3, -4, 4] : [0, -1, 1, -2, 2])
          .map((i) => y + i * gap * 0.52)
          .find(
            (t) =>
              t > 65 &&
              t < h - 74 &&
              used.every((u) => Math.abs(t - u) >= gap) &&
              this.hits.every((p) => Math.abs(p.x - tx) > width / 2 + 8 || Math.abs(p.y - t) > 22),
          )
        if (
          ty === undefined ||
          used.length >= (small && !this.surface ? 4 : 6) ||
          Math.abs(tx - x) < width / 2 + 8
        )
          continue
        seen.add(code)
        used.push(ty)
        this.labels.push({ x: tx, y: ty, w: width, pin })
        ctx.strokeStyle = color
        ctx.lineWidth = selected ? 1.5 : 1
        ctx.globalAlpha = selected ? 0.95 : 0.62
        ctx.beginPath()
        ctx.moveTo(x, y)
        const edge = tx - (Math.sign(tx - x) * width) / 2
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
    if (this.reference && tags && exposed(this.model.tree, this.reference, dir)) {
      moveChestPoint(pixel.copy(this.reference.position), chest.value)
        .applyMatrix4(root.matrixWorld)
        .project(camera)
      this.drawReference(ctx, ((1 + pixel.x) * w) / 2, ((1 - pixel.y) * h) / 2)
    }
    if (this.marker && exposed(this.model.tree, this.marker, dir)) {
      moveChestPoint(pixel.copy(this.marker.position), chest.value)
        .applyMatrix4(root.matrixWorld)
        .project(camera)
      const x = ((pixel.x + 1) * w) / 2,
        y = ((1 - pixel.y) * h) / 2
      const goal = this.hits.find((h) => h.selected)
      ctx.save()
      ctx.strokeStyle = '#ff716c'
      if (goal) {
        ctx.setLineDash([5, 4])
        ctx.lineWidth = 1.7
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(goal.x, goal.y)
        ctx.stroke()
        ctx.setLineDash([])
      }
      ctx.beginPath()
      ctx.moveTo(x - 6, y - 6)
      ctx.lineTo(x + 6, y + 6)
      ctx.moveTo(x - 6, y + 6)
      ctx.lineTo(x + 6, y - 6)
      ctx.lineWidth = 5
      ctx.strokeStyle = '#321621'
      ctx.stroke()
      ctx.lineWidth = 2.5
      ctx.strokeStyle = '#ff716c'
      ctx.stroke()
      ctx.restore()
    }
    if (this.replayStart != null) this.drawGuide(ctx)
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const { x, y, selected, color, rank } = this.hits[i]
      if (this.prop && selected) {
        ctx.beginPath()
        ctx.arc(x, y, 7, 0, 2 * Math.PI)
        ctx.strokeStyle = '#09192baa'
        ctx.lineWidth = 4
        ctx.stroke()
        ctx.strokeStyle = this.prop.moxa ? '#ffca79' : '#77ffeb'
        ctx.lineWidth = 1.8
        ctx.stroke()
        continue
      }
      const radius = this.prop
        ? 2.8
        : selected
          ? 5.2
          : this.channel || this.body.span < 800
            ? 4
            : rank > 1
              ? 3.35
              : 2.45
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
  drawReference(ctx, x, y, text = this.reference.name) {
    if (x < 0 || x > this.width || y < 0 || y > this.height) return
    ctx.save()
    ctx.font = '600 13px "PingFang SC", sans-serif'
    const half = ctx.measureText(text).width / 2 + 10
    const first = this.labels[0]
    const tx = first?.x < this.width / 2 ? this.width - half - 14 : half + 14
    const ty = clamp(y + (y > this.height / 2 ? 43 : -43), 89, this.height - 106)
    ctx.strokeStyle = '#75ffee'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(tx, ty)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x - 9, y)
    ctx.lineTo(x, y - 9)
    ctx.lineTo(x + 9, y)
    ctx.lineTo(x, y + 9)
    ctx.closePath()
    ctx.stroke()
    ctx.fillStyle = '#0e353e'
    ctx.beginPath()
    ctx.roundRect(tx - half, ty - 15, 2 * half, 30, 8)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#75ffee'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, tx, ty)
    this.labels.push({ x: tx, y: ty, w: half * 2, pin: this.active })
    ctx.restore()
  }
  drawFocusLabels() {
    const { ctx, width: w, height: h, body } = this
    const taken = [[], []]
    ctx.save()
    ctx.font = '500 ' + (w < 480 ? 12 : 13) + 'px "PingFang SC", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const projected = this.focusLabels.map(({ title, position, region }) => {
      const v = moveChestPoint(position.clone(), body.chest.value)
        .applyMatrix4(body.root.matrixWorld)
        .project(body.camera)
      return { x: ((1 + v.x) * w) / 2, y: ((1 - v.y) * h) / 2, title, region }
    })
    for (const { x, y, title, region } of projected.sort((a, b) => a.y - b.y)) {
      if (x < 0 || x > w || y < 0 || y > h) continue
      const half = ctx.measureText(title).width / 2 + 10
      const color = region ? '#ffdb8b' : '#61f1df'
      const first =
        Math.abs(x - w / 2) < w * 0.055 ? (taken[0].length <= taken[1].length ? -1 : 1) : Math.sign(x - w / 2)
      let label
      for (const sign of [first, -first]) {
        const column = taken[sign > 0 ? 1 : 0]
        const tx =
          w / 2 + sign * Math.min(w / 2 - half - 9, Math.max(w * 0.36, Math.abs(x - w / 2) + half + 18))
        if ((tx - x) * sign < half + 8) continue
        const ty = [0, 18, -18, 36, -36, 54, -54, 72, -72, 90, -90]
          .map((dy) => y + dy)
          .find(
            (t) =>
              t > 83 &&
              t < h - 91 &&
              column.every((v) => Math.abs(t - v) > 31) &&
              projected.every((p) => Math.abs(tx - p.x) > half + 5 || Math.abs(t - p.y) > 18),
          )
        if (ty === undefined) continue
        column.push(ty)
        label = { tx, ty, sign }
        break
      }
      if (!label) continue
      const { tx, ty, sign } = label
      const end = tx - sign * half
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + (end - x) * 0.42, ty)
      ctx.lineTo(end, ty)
      ctx.strokeStyle = color + 'c0'
      ctx.lineWidth = 1.2
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(x, y, 3.3, 0, Math.PI * 2)
      ctx.fillStyle = color
      ctx.fill()
      ctx.beginPath()
      ctx.roundRect(tx - half, ty - 13, half * 2, 26, 7)
      ctx.fillStyle = '#0b1e31f3'
      ctx.fill()
      ctx.strokeStyle = color + '88'
      ctx.stroke()
      ctx.fillStyle = color
      ctx.fillText(title, tx, ty)
    }
    ctx.restore()
  }
  scaleRotation(side) {
    // The opposite limb can occlude the medial ankle. Prefer an angle
    // where both endpoints and as many intermediate marks as possible show.
    let best = 0,
      max = -1
    for (let i = -31; i <= 31; i++) {
      const yaw = (i / 10) * side
      const dir = vector(-Math.sin(yaw), 0, Math.cos(yaw))
      let score = -Math.abs(yaw) * 0.1
      for (const pin of this.pins)
        if (exposed(this.model.tree, pin, dir))
          score += [this.ruler.a, this.ruler.b].includes(pin.point.code) ? 20 : 1
      if (score > max) {
        max = score
        best = yaw
      }
    }
    return best
  }
  drawRuler(ctx) {
    const { a: start, b: end, count: units } = this.ruler
    const find = (code) =>
      this.hits.find(
        ({ pin }) => pin.point.code === code && (this.measuring || pin.side === this.active.side),
      )
    const a = find(start),
      b = find(end)
    if (!a || !b) return
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length < 90) return
    ctx.save()
    ctx.translate(a.x, a.y)
    ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2)
    const x = 20 * this.active.side
    ctx.strokeStyle = '#ffdb8b'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, length)
    for (let i = 0; i <= units; i++) {
      const y = (i * length) / units
      ctx.moveTo(x - (i % 5 === 0 || (units === 6 && i === 1) ? 7 : 4), y)
      ctx.lineTo(x + (i % 5 === 0 || (units === 6 && i === 1) ? 7 : 4), y)
    }
    ctx.stroke()
    ctx.font = '600 13px "PingFang SC",sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = 3
    ctx.strokeStyle = '#102033'
    ctx.fillStyle = '#ffdb8b'
    const labels =
      units === 6
        ? [
            [0.5, '1 寸'],
            [3.5, '5 寸'],
          ]
        : [[units / 2, units + ' 寸']]
    for (const [t, label] of labels) {
      ctx.save()
      ctx.translate(2.25 * x, (t * length) / units)
      if (b.y < a.y) ctx.rotate(Math.PI)
      ctx.strokeText(label, 0, 0)
      ctx.fillText(label, 0, 0)
      ctx.restore()
    }
    ctx.restore()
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
    let origin =
      name &&
      this.hits.find((p) => p.pin.point.name === name && (!p.pin.point.bilateral || p.pin.side === pin.side))
    if (!origin) {
      const { root, chest, camera } = this.body
      const dir = vector(0, 0, 1).applyQuaternion(root.quaternion.clone().invert())
      for (const r of this.nearby) {
        if (!exposed(this.model.tree, r, dir)) continue
        const v = moveChestPoint(r.position.clone(), chest.value)
          .applyMatrix4(root.matrixWorld)
          .project(camera)
        const a = ((1 + v.x) * this.width) / 2,
          b = ((1 - v.y) * this.height) / 2
        if (Math.abs(v.x) > 0.86 || Math.abs(v.y) > 0.72 || Math.hypot(a - x, b - y) < 21) continue
        origin = { x: a, y: b }
        this.drawReference(ctx, a, b, r.name)
        break
      }
    }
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

// Approximate the short trace on the local skin. Do not report a surface
// distance across occluded folds, opposite limbs or gaps in the mesh.
export function surfaceOffset(tree, goal, marker) {
  const start = goal.position,
    end = marker.position
  const delta = end.clone().sub(start)
  const span = delta.length()
  if (span < 1) return '落点接近标记中心'
  const directions = ['左右', '上下', '前后']
  const suffix = delta
    .toArray()
    .map((v, i) => (Math.abs(v) > span * 0.4 ? '偏' + directions[i][v > 0 ? 0 : 1] : ''))
    .filter(Boolean)
    .join('、')
  const prefix = '相对目标' + suffix + '（按人体方向）'
  const fallback = prefix + ' · 直线约 ' + Math.round(span) + ' mm'
  if (span > 95 || goal.normal.dot(marker.normal) < 0.55) return fallback
  let last = start,
    d = 0
  const n = Math.ceil(span / 2)
  for (let i = 1; i <= n; i++) {
    const hit = tree.closestPointToPoint(start.clone().lerp(end, i / n))
    const step = last.distanceTo(hit.point)
    if (step > 4 || hit.distance > 7) return fallback
    d += step
    last = hit.point
  }
  return prefix + ' · 模型体表约 ' + Math.round(d) + ' mm'
}
