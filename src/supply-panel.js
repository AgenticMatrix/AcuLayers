import { perfusion } from './perfusion'
import { $, ic } from './ui'

// The inset is a flow diagram, not a second 3D model. Use two beds for the
// renal circulation, and independently coloured inlets for the liver.
function diagram(id) {
  const lung = id === 'lung',
    liver = id === 'liver',
    kidney = id === 'kidney'
  const input = lung ? '#72b5ff' : '#ff826d'
  const output = lung ? '#ff826d' : '#72b5ff'
  const tube = (d, stroke, w, phase) =>
    `<g data-segment="${phase}"><path d="${d}" stroke="${stroke}" stroke-width="${w}"/>
    <path d="${d}" stroke="white" stroke-opacity=".86" stroke-width="${w * 0.53}" class="stream"/></g>`
  function bed(x, width, color) {
    const paths = [-1, -0.5, 0, 0.5, 1].map((k, i) => {
      const y = 35 + k * 26
      const wobble = i % 2 === 0 ? 5 : -5
      return `M${x},35 C${x + width * 0.16},35 ${x + width * 0.16},${y} ${x + width * 0.31},${y} S${x + width * 0.48},${y + wobble} ${x + width * 0.59},${y} S${x + width * 0.8},35 ${x + width},35`
    })
    return tube(paths.join(' '), color, 2.2, 2)
  }
  const entry = liver
    ? tube('M8 18 Q35 18 55 35', input, 5.5, 1) + tube('M8 52 Q35 52 55 35', output, 7.5, 1)
    : tube('M8 35 H55', input, 7, 1)
  const exchange = kidney
    ? bed(55, 54, input) + tube('M109 35 H130', input, 4, 2) + bed(130, 79, 'url(#exchange)')
    : bed(55, 154, 'url(#exchange)')
  return `<svg viewBox="0 0 264 70" fill="none" stroke-linecap="round" role="img" aria-label="局部血流方向示意，左侧流入，右侧回流">
    <defs><linearGradient id="exchange"><stop stop-color="${input}"/><stop offset=".46" stop-color="#ffcf82"/><stop offset="1" stop-color="${output}"/></linearGradient></defs>
    ${entry}${exchange}${tube('M209 35 H254', output, 7, 3)}
    <path d="M247 26 L257 35 L247 44" stroke="${output}" stroke-width="3"/>
    </svg>`
}

export class SupplyPanel {
  constructor(network, dismiss, play) {
    this.network = network
    this.panel = $('#perfusion')
    this.panel.onclick = (event) => {
      if (event.target.closest('[data-demo]')) {
        if (this.started != null) this.select(0)
        else {
          play()
          this.started = this.network.time.value
          this.select(1, true)
        }
        dismiss()
        return
      }
      const action = event.target.closest('[data-step]')
      if (!action) return
      this.select(Number(action.dataset.step))
      dismiss()
    }
  }

  show(id) {
    this.panel.hidden = !id
    $('#preview').hidden = $('#desc').hidden = !!id
    if (id === this.id) return
    this.id = id
    this.panel.replaceChildren()
    if (!id) return
    const steps = ['流入', id === 'kidney' ? '滤过' : id === 'lung' ? '换气' : '交换', '回流']
    this.panel.classList.toggle('pulmonary', id === 'lung')
    this.panel.innerHTML = `
      <div class="supply-title"><b>${ic('Activity', 16)}供血路径</b>
        <button data-demo>演示</button><button data-step="0">全程</button>
      </div>
      <div class="bed-diagram">${diagram(id)}</div>
      <div class="supply-steps">${perfusion[id]
        .map(
          (text, i) => `
        <button data-step="${i + 1}"><b>${steps[i]}</b><span>${text}</span></button>`,
        )
        .join('')}
      </div><small>点选各段查看 · 分支与微循环为示意</small>`
    this.stream = this.panel.querySelector('.bed-diagram svg')
    this.select(0)
  }

  select(step, demo = false) {
    if (!demo) this.started = null
    const button = this.panel.querySelector('[data-demo]')
    button.setAttribute('aria-pressed', String(demo))
    button.textContent = demo ? '停止' : '演示'
    this.network.setStage(step)
    for (const button of this.panel.querySelectorAll('[data-step]'))
      button.setAttribute('aria-pressed', String(+button.dataset.step === step))
    for (const line of this.stream.querySelectorAll('[data-segment]'))
      line.style.opacity = !step || step === +line.dataset.segment ? 1 : 0.23
    for (const marker of document.querySelectorAll('.marker[data-step]'))
      marker.classList.toggle('dim', !!step && step !== +marker.dataset.step)
    this.step = step
  }

  update(t, enabled) {
    if (!this.id) return
    if (this.started != null) {
      const step = (Math.floor((t - this.started) / 3) % 3) + 1
      if (step !== this.step) this.select(step, true)
    }
    this.stream.style.strokeDashoffset = String((-t * 36) % 24)
    this.stream.classList.toggle('still', !enabled)
  }
}
