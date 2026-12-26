import * as T from 'three'
import { skinColor } from './atlas.js'
import { showModel } from './female.js'
import { pointRotation } from './meridian-surface.js'

// Render an independent orthographic camera with the existing GPU geometry.
// Only a user gesture invalidates the inset. No second WebGL context is needed.
const size = 460
const names = { skin: '皮肤', fat: '皮下', muscle: '肌肉', bone: '骨骼', blood: '血管', nerve: '神经' }
export class PointLens {
  constructor(body, refresh) {
    this.body = body
    this.refresh = refresh
    this.view = document.querySelector('#point-lens')
    this.view.innerHTML = `<div class="heading"><strong></strong><button aria-label="关闭局部放大" data-lens="close">×</button></div>
    <div class="lens-field"><canvas width="${size}" height="${size}" aria-label="局部三维视图，可拖动旋转"></canvas><i></i></div>
    <div class="lens-layers">${Object.entries(names)
      .map(([k, name]) => `<button data-lens="${k}">${name}</button>`)
      .join('')}</div>
    <div class="lens-tools"><button data-lens="home">复位</button><input aria-label="局部倍率" type="range" min="0.7" max="2.8" step="0.1" value="1"></div>
    <small></small>`
    this.canvas = this.view.querySelector('canvas')
    this.zoom = this.view.querySelector('input')
    this.zoom.oninput = () => this.invalidate()
    this.view.onclick = (e) => {
      const key = e.target.closest('button')?.dataset.lens
      if (!key) return
      if (key === 'close') return this.close()
      if (key === 'home') this.reset()
      else this.mode = key
      this.invalidate()
    }
    this.canvas.onpointerdown = (e) => {
      this.canvas.setPointerCapture(e.pointerId)
      this.last = [e.clientX, e.clientY]
    }
    this.canvas.onpointermove = (e) => {
      if (!this.canvas.hasPointerCapture(e.pointerId)) return
      this.yaw += 0.012 * (e.clientX - this.last[0])
      this.pitch += 0.012 * (e.clientY - this.last[1])
      this.last = [e.clientX, e.clientY]
      this.invalidate()
    }
    this.canvas.onwheel = (e) => {
      e.preventDefault()
      this.zoom.value = Number(this.zoom.value) - 0.2 * Math.sign(e.deltaY)
      this.invalidate()
    }
  }
  init() {
    this.scene = new T.Scene()
    this.scene.background = new T.Color(0x0b192b)
    this.camera = new T.OrthographicCamera()
    this.rt = new T.WebGLRenderTarget(size, size, { colorSpace: T.SRGBColorSpace, samples: 2 })
    this.ctx = this.canvas.getContext('2d')
    this.image = this.ctx.createImageData(size, size)
    this.bytes = new Uint8Array(this.image.data.buffer)
    this.group = new T.Group()
    const light = new T.DirectionalLight(0xfff6eb, 2.3)
    light.position.set(-1, 2, 2)
    this.scene.add(this.group, light, new T.HemisphereLight(0xfffeff, 0x7790bf, 1.65))
    this.mat = {}
    for (const [k, color] of Object.entries({
      skin: skinColor,
      fat: 0xf2c778,
      bone: 0xe4d3b7,
      red: 0xef4942,
      blue: 0x4362d9,
      nerve: 0xffc844,
    })) {
      this.mat[k] = new T.MeshStandardMaterial({ color, roughness: 0.68, side: T.DoubleSide })
    }
    // An illustrative inner shell. Offset varies with the local curvature
    // through interpolated surface normals. It has no measured thickness.
    this.mat.fat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace(
        '#include <begin_vertex>',
        'vec3 transformed=position-normal*1.2;',
      )
      s.fragmentShader = s.fragmentShader.replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb*=.93+.07*cos(vViewPosition.x*2.)*cos(vViewPosition.y*2.);',
      )
    }
    this.mat.muscle = this.body.nodes.muscle.material.clone()
    this.mat.muscle.uniforms.alpha.value = 1
    this.mat.muscle.depthWrite = true
  }
  close() {
    this.view.hidden = true
    this.pin = null
    this.group?.clear()
  }
  reset() {
    const angle = pointRotation(this.layer.model.tree, this.pin, 0)
    this.yaw = angle.x
    this.pitch = angle.y
    this.zoom.value = 1
  }
  open(layer) {
    if (!this.rt) this.init()
    this.layer = layer
    this.pin = layer.active
    this.mode ??= 'muscle'
    this.reset()
    this.view.hidden = false
    this.view.querySelector('strong').textContent = this.pin.point.name + ' · 局部解剖'
    this.invalidate()
  }
  invalidate() {
    this.dirty = true
    this.refresh()
  }
  draw(renderer) {
    if (!this.pin || this.view.hidden || !this.dirty) return
    this.dirty = false
    const { body, pin, group, mode } = this
    const r = ({ 手部: 43, 足部: 59, 头颈: 59 }[pin.point.region] || 88) / Number(this.zoom.value)
    this.camera.position.z = 350
    Object.assign(this.camera, {
      left: -r,
      right: r,
      top: r,
      bottom: -r,
      near: 350 - r * 0.8,
      far: 350 + r * 1.28,
    })
    this.camera.updateProjectionMatrix()
    group.clear()
    group.rotation.set(this.pitch, this.yaw, 0, 'YXZ')
    group.position.copy(pin.position).applyQuaternion(group.quaternion).negate()
    const add = (g, k, alpha = 1) => {
      const mat = this.mat[k]
      if (k === 'muscle') mat.uniforms.alpha.value = alpha
      mat.opacity = alpha
      mat.transparent = alpha < 1
      mat.depthWrite = alpha === 1
      const mesh = new T.Mesh(g, mat)
      mesh.renderOrder = alpha === 1 ? 0 : 3
      group.add(mesh)
    }
    let note = '拖动旋转 · 金圈标出体表穴位'
    if (mode === 'skin') add(body.geometry.skin, 'skin')
    if (mode === 'fat') {
      add(body.geometry.skin, 'fat')
      note = '皮下层为内缩示意，无实测厚度'
    }
    if (mode === 'muscle') add(body.muscle.high, 'muscle')
    if (['bone', 'blood', 'nerve'].includes(mode)) {
      for (const k of ['skeleton', 'skull']) add(body.geometry[k], 'bone', mode === 'bone' ? 1 : 0.16)
    }
    if (mode === 'blood') {
      for (const { mesh, type } of body.network.batches.values()) {
        showModel(mesh, body.female)
        add(mesh.geometry, type === 'A' || type === 'R' ? 'red' : 'blue')
      }
      note = '显示已建模血管 · 不推测微小分支'
    }
    if (mode === 'nerve') {
      for (const g of body.nerves.geometries(body.female)) add(g, 'nerve')
      note = '主干示意 · 本区可能尚无神经分支'
    }
    if (mode !== 'skin') add(body.geometry.skin, 'skin', 0.065)
    this.view.querySelector('small').textContent = note
    for (const b of this.view.querySelectorAll('.lens-layers button'))
      b.setAttribute('aria-pressed', b.dataset.lens === mode)
    const old = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(this.rt)
      renderer.render(this.scene, this.camera)
      renderer.readRenderTargetPixels(this.rt, 0, 0, size, size, this.bytes)
      this.ctx.putImageData(this.image, 0, 0)
    } finally {
      renderer.setRenderTarget(old)
    }
  }
}
