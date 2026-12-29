import * as T from 'three'
import { bones, boneCount, boneGroups, byBone, hitBone, regions, labelSurfaces, matchesBone } from './bones'
import { chestVertex, moveChestPoint } from './organ-motion'
import { $, ic } from './ui'
import './bone-view.css'

const vector = () => new T.Vector3()
const clamp = T.MathUtils.clamp
const ranked = [
  '额骨',
  '左锁骨',
  '右肱骨',
  '左桡骨',
  '右尺骨',
  '胸骨',
  '左髋骨',
  '右股骨',
  '左胫骨',
  '右腓骨',
  '左髌骨',
  '下颌骨',
  '左第5肋骨',
  '右第1掌骨',
  '左第1跖骨',
  '右第10肋骨',
  '左肩胛骨',
  '骶骨',
  '第3腰椎',
  '第5颈椎',
]
function priority(item) {
  const rank = ranked.indexOf(item.bone.name)
  if (rank >= 0) return 1000 - rank
  return item.size.length() + (item.bone.standard ? 0 : -500)
}

function tint(body, occluded, ear = false, ivory = false) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: ear,
    depthFunc: occluded ? T.GreaterDepth : T.LessEqualDepth,
    defines: ear ? { EAR: 1 } : {},
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    uniforms: {
      chest: body.chest,
      dark: { value: new T.Vector3(...(ivory ? [0.56, 0.39, 0.24] : [0.025, 0.48, 0.51])) },
      lightColor: { value: new T.Vector3(...(ivory ? [1, 0.94, 0.75] : [0.45, 1, 0.9])) },
    },
    vertexShader:
      chestVertex +
      `
      varying vec3 n;
      void main(){
        n = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(chestPosition(position),1.);
        #ifdef EAR
          // Bring the schematic chain in front of the cranium while preserving
          // depth between the tiny bones and their individual surfaces.
          gl_Position.z = .1 * gl_Position.z - .88 * gl_Position.w;
        #endif
      }`,
    fragmentShader: `
      uniform vec3 dark, lightColor;
      varying vec3 n;
      void main(){
        float light = max(0., dot(normalize(n),normalize(vec3(-.44,.66,.86))));
        vec3 color = mix(dark, lightColor,light);
        gl_FragColor = vec4(color,${occluded ? '.24' : '1.'});
      }`,
  })
}

export class BoneView {
  constructor(body, redraw, navigate, toggleSpecimen) {
    this.body = body
    this.redraw = redraw
    this.navigate = navigate
    this.offset = vector()
    this.highlight = new T.Group()
    body.root.add(this.highlight)
    this.paints = [tint(body, true), tint(body, false), tint(body, false, true)]
    this.ivory = tint(body, false, true, true)
    $('#stage').insertAdjacentHTML(
      'beforeend',
      `
      <div id="bone-labels" hidden></div>
      <div id="bone-tools" hidden>
        <button id="bone-specimen" hidden></button>
        <button id="bone-open" aria-haspopup="dialog">${ic('Bone', 16)}骨名目录</button>
      </div>
      <div id="bone-tip" hidden></div>
      <div id="bone-selected" hidden>
        <span aria-live="polite"></span>
        <button aria-label="上一块" data-bone-step="-1">${ic('ChevronLeft', 16)}</button>
        <button aria-label="下一块" data-bone-step="1">${ic('ChevronRight', 16)}</button>
        <button aria-label="取消骨骼定位" id="bone-clear">${ic('X', 16)}</button>
      </div>`,
    )
    this.labels = $('#bone-labels')
    this.tools = $('#bone-tools')
    this.tip = $('#bone-tip')
    this.status = $('#bone-selected')
    this.markers = []
    this.labels.onclick = (e) => {
      const name = e.target.closest('[data-bone]')?.dataset.bone
      if (name) this.select(name)
    }
    this.status.onclick = (e) => {
      const step = Number(e.target.closest('button')?.dataset.boneStep)
      if (!this.selected) return
      if (e.target.closest('#bone-clear')) return this.clear(true)
      if (!step) return
      const group = this.items.filter((i) => i.bone.group === this.selected.bone.group)
      this.select(group[(group.indexOf(this.selected) + step + group.length) % group.length].bone.name)
    }
    $('#bone-specimen').onclick = toggleSpecimen
    this.directory()
  }
  directory() {
    const dialog = document.createElement('dialog')
    dialog.id = 'bone-directory'
    dialog.className = 'atlas-popup'
    dialog.setAttribute('aria-label', '骨名目录')
    dialog.innerHTML = `<div class="popup-head"><b>骨名目录 <small>成人常规 ${boneCount} 块</small></b>
      <button aria-label="关闭骨名目录">${ic('X', 18)}</button></div>
      <div class="bone-query"><label class="search-line">${ic('Search', 18)}
        <input type="search" aria-label="搜索骨名" placeholder="骨名、部位或编号，如左桡骨、C2"></label>
        <select aria-label="筛选骨骼部位"><option value="">全部部位</option>${boneGroups.map((s) => '<option>' + s + '</option>').join('')}</select></div>
      <div class="bone-results"></div>
      <p>左右按人体自身方向。听小骨为放大示意，足部籽骨、牙齿、椎间盘及肋软骨另列。</p>`
    $('#app').append(dialog)
    const list = dialog.querySelector('.bone-results'),
      input = dialog.querySelector('input'),
      select = dialog.querySelector('select')
    const render = () => {
      const q = input.value.trim().toLowerCase()
      list.innerHTML =
        boneGroups
          .map((group) => {
            if (select.value && select.value !== group) return ''
            const entries = bones.filter((b) => b.group === group && matchesBone(b, q))
            if (!entries.length) return ''
            return `<section><h3>${group} <small>${entries.length}</small></h3><div>${entries
              .map(
                (b) =>
                  `<button data-bone="${b.name}" aria-pressed="${b.name === this.selected?.bone.name}">${b.name}${b.level ? ' <small>' + b.level + '</small>' : ''}</button>`,
              )
              .join('')}</div></section>`
          })
          .join('') || '<p>未找到匹配的骨名，请更换关键词或部位。</p>'
      list.scrollTop = 0
    }
    dialog.querySelector('.popup-head button').onclick = () => dialog.close()
    list.onclick = (e) => {
      const name = e.target.closest('[data-bone]')?.dataset.bone
      if (!name) return
      dialog.close()
      this.navigate(byBone.get(name))
    }
    input.oninput = select.onchange = render
    input.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.isComposing) return
      // Closing the dialog returns focus to its opener during this keypress.
      e.preventDefault()
      e.stopPropagation()
      list.querySelector('button')?.click()
    }
    $('#bone-open').onclick = () => {
      input.value = select.value = ''
      render()
      dialog.showModal()
      dialog.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'center' })
    }
  }
  sync(visible, tab, specimen) {
    const { body } = this
    const study = body.state.focus ? body.study : null
    const active = visible && (!body.state.focus || !!study?.isGroup)
    this.tools.hidden = !visible
    const toggle = $('#bone-specimen')
    toggle.hidden = !tab || (tab === 1 && body.female)
    toggle.textContent = specimen ? '逐骨标注' : '高清标本'
    if (this.active === active && this.study === study && this.model === body.geometry) return
    this.clear()
    this.active = active
    this.study = study
    this.model = body.geometry
    this.labels.hidden = !active
    if (!active) return
    this.offset.set(0, 0, 0)
    if (study) this.offset.copy(study.position).add(study.children[0].position)
    this.map = regions(body)
    this.surface = labelSurfaces(
      study ? study.children.map((m) => m.geometry) : [this.model.skeleton, this.model.skull],
    )
    this.direction = vector()
    this.anchors = new Map()
    this.items = [...this.map.values()].filter((i) => !tab || i.bone.tab === tab)
    this.order = this.items.slice().sort((a, b) => priority(b) - priority(a))
    this.highlight.position.copy(this.offset)
  }
  clear(frame = false) {
    this.selected = null
    this.highlight.clear()
    this.status.hidden = this.tip.hidden = true
    this.body.boneFocus = false
    if (frame) this.body.frame()
    this.redraw()
  }
  select(name, frame = true) {
    if (!this.active) return
    const item = this.map.get(name)
    if (!this.items.includes(item)) return
    const { body } = this
    this.highlight.clear()
    this.selected = item
    body.boneFocus = true
    const ear = item.bone.part === 'ear'
    const paint = (entry, material, order) => {
      const mesh = new T.Mesh(entry.g, material)
      mesh.renderOrder = order
      this.highlight.add(mesh)
    }
    if (ear) {
      for (const other of this.chain())
        paint(other, other === item ? this.paints[2] : this.ivory, other === item ? 37 : 36)
    } else {
      paint(item, this.paints[0], 35)
      paint(item, this.paints[1], 36)
    }
    this.status.hidden = false
    this.tip.hidden = true
    const { level, group } = item.bone
    const alias = { C1: '寰椎', C2: '枢椎', C7: '隆椎' }[level]
    this.status.querySelector('span').textContent = [name, alias, ear ? '中耳示意' : level]
      .filter(Boolean)
      .join(' · ')
    for (const b of this.status.querySelectorAll('[data-bone-step]'))
      b.hidden = this.items.filter((o) => o.bone.group === group).length < 2
    if (frame) {
      const { size, center } = item
      const side = Math.sign(center.x)
      const back = /肩胛骨|尾骨|骶骨|枕骨/.test(name)
      const lateral = /肋骨|颞骨|顶骨|髋骨/.test(name)
      const pitch = ear ? 0.83 : /跗骨|跖骨|趾骨/.test(group) ? 1.12 : group === '足部籽骨' ? -1.22 : 0
      body.targetRotation.set(
        ear ? -side * 0.52 : item.bone.level ? -1.15 : back ? Math.PI : lateral ? -side * 0.82 : 0,
        pitch,
      )
      body.target.copy(center).add(this.offset)
      const span = ear ? 22 : Math.max(65, size.length() * 1.55)
      body.desired = Math.max(
        span,
        (span * body.height) / body.width,
        (span * body.height) / Math.max(140, body.height - 225),
      )
      body.manual = true
    }
    this.redraw()
  }
  chain() {
    return this.items.filter((i) => i.bone.part === 'ear' && i.bone.name[0] === this.selected.bone.name[0])
  }
  hit(x, y) {
    const { body } = this
    const ray = new T.Raycaster()
    ray.setFromCamera({ x: (2 * x) / body.width - 1, y: 1 - (2 * y) / body.height }, body.camera)
    ray.ray.applyMatrix4(body.root.matrixWorld.clone().invert())
    ray.ray.origin.sub(this.offset)
    const items =
      this.selected?.bone.part === 'ear' ? this.chain() : this.items.filter((i) => i.bone.part !== 'ear')
    return hitBone(ray.ray, items, body.chest.value)?.bone
  }
  hover(x, y) {
    const bone = this.hit(x, y)
    this.tip.hidden = !bone
    if (!bone) return
    this.tip.textContent = bone.name + (bone.level ? ' · ' + bone.level : '')
    this.tip.style.left = clamp(x + 12, 0, this.body.width - this.tip.offsetWidth - 6) + 'px'
    this.tip.style.top = Math.max(0, y - 39) + 'px'
  }
  draw(tags) {
    if (!this.active) return
    this.labels.hidden = !tags
    if (!tags) return
    const { body, selected } = this
    const { width: w, height: h } = body
    const small = w < 520
    const toolsBottom = this.tools.offsetTop + this.tools.offsetHeight + 22
    const gap = small ? 36 : 42
    const top = small ? 110 : 94
    const bottom = h - (selected ? 140 : 106)
    const pos = vector()
    const facing = vector().set(0, 0, 1).applyQuaternion(body.root.quaternion.clone().invert())
    if (this.direction.distanceTo(facing) > 0.045) {
      this.direction.copy(facing)
      this.anchors.clear()
    }
    const placed = [[], []]
    const targets = selected ? (selected.bone.part === 'ear' ? this.chain() : [selected]) : this.order
    let count = 0
    for (const item of targets) {
      const { bone, point, size } = item
      if (!selected && (!bone.standard || bone.part === 'ear' || (size.length() * h) / body.span < 14))
        continue
      if (bone.part !== 'ear' && !this.anchors.has(item))
        this.anchors.set(item, this.surface(item, this.direction))
      const surface = this.anchors.get(item)
      if (!selected && !surface) continue
      pos.copy(surface || point)
      if (bone.part === 'skeleton') moveChestPoint(pos, body.chest.value)
      pos.add(this.offset).applyMatrix4(body.root.matrixWorld)
      const x = w / 2 + (pos.x * h) / body.span,
        y = h / 2 - (pos.y * h) / body.span
      if (x < 6 || x > w - 6 || y < 42 || y > h - 42) continue
      const right = x > w / 2,
        slots = placed[Number(right)]
      const edge = Math.max(small ? 43 : 56, (small ? 14 : 23) + bone.name.length * (small ? 6 : 7.6))
      const tx = right ? w - edge : edge
      if (!selected && Math.abs(tx - x) < edge + 12) continue
      const minY = right ? Math.max(top, toolsBottom) : top
      let ty = clamp(y, minY, bottom)
      const limit = selected ? 3 : 1
      let found = false
      for (let step = 0; step <= limit * 2; step++) {
        const candidate = ty + (step % 2 ? -1 : 1) * Math.ceil(step / 2) * gap
        if (candidate < minY || candidate > bottom || slots.some((v) => Math.abs(v - candidate) < gap))
          continue
        ty = candidate
        found = true
        break
      }
      if (!found && item !== selected) continue
      if (!selected && Math.abs(ty - y) > gap * 1.35) continue
      slots.push(ty)
      if (!this.markers[count]) {
        const el = document.createElement('div')
        el.className = 'marker'
        el.innerHTML = '<svg><path/></svg><i></i><button></button>'
        this.labels.append(el)
        this.markers.push({
          el,
          button: el.querySelector('button'),
          dot: el.querySelector('i'),
          path: el.querySelector('path'),
        })
      }
      const { el, button, dot, path } = this.markers[count++]
      el.hidden = false
      el.classList.toggle('hot', item === selected)
      if (button.dataset.bone !== bone.name) button.textContent = button.dataset.bone = bone.name
      const bend = x + (right ? 1 : -1) * Math.min(Math.abs(ty - y), Math.abs(tx - x) * 0.5)
      path.setAttribute('d', `M${x} ${y} L${bend} ${ty} L${tx} ${ty}`)
      dot.style.transform = `translate(${x}px,${y}px)`
      button.style.transform = `translate(${tx}px,${ty}px) translate(-50%,-50%)`
    }
    for (; count < this.markers.length; count++) this.markers[count].el.hidden = true
  }
}
