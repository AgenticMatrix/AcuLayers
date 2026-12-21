import { $, ic } from './ui'
import atlas from './meridians.json'
import { guideContent } from './meridian-guide'
import { MeridianLayer } from './meridian-view'
import './meridians.css'

const { points, channels } = atlas
const modeledCount = points.filter((p) => p.pos).length
const byCode = new Map(points.map((p) => [p.code, p]))
const groups = new Map(
  channels.map((c) => {
    const entries = points.filter((p) => p.channel === c.code)
    return [c.code, { ...c, entries, modeled: entries.filter((p) => p.pos) }]
  }),
)
const norm = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f\s-]/g, '')
    .toLowerCase()
const pointRow = (p, active = false) => `<button data-acu-point="${p.code}" aria-pressed="${active}">
 <b>${p.code}</b><span>${p.name}</span><small>${p.pos ? p.region : '仅目录'}</small></button>`

export class Meridians {
  constructor(body, refresh, close, stopSpin) {
    this.body = body
    this.refresh = refresh
    this.close = close
    this.stopSpin = stopSpin
    this.view = new MeridianLayer(body, $('#acu-overlay'))
    this.point = byCode.get('CV17')
    this.side = 1
    this.angle = 'body'
    this.all = true
    $('#acu-summary span').innerHTML = '三维穴位 <b>' + modeledCount + '</b> / ' + points.length
    $('#search').addEventListener('focus', () => this.stop())
    new ResizeObserver(() => this.centerEntry()).observe($('#acu-index'))
    $('#acu-lines').onclick = (e) => {
      this.view.showLines = !this.view.showLines
      e.currentTarget.setAttribute('aria-pressed', this.view.showLines)
      this.view.filter(this.all ? null : this.point.channel, this.point, this.side)
      this.refresh()
    }
    $('#acu-views').onclick = (e) => {
      const value = e.target.closest('button')?.dataset.acuView
      if (value) {
        this.setAngle(value)
        this.close()
      }
    }
    $('#acu-info').onclick = (e) => {
      const b = e.target.closest('button')
      if (!b) return
      if (b.dataset.side) this.side = Number(b.dataset.side)
      if (b.dataset.step) return this.advance(Number(b.dataset.step))
      this.toggleFocus(!!b.dataset.side)
    }
    $('#acu-index').onclick = (e) => {
      const b = e.target.closest('button')
      if (!b) return
      if (b.dataset.pane) return this.showPane(b.dataset.pane)
      if (b.id === 'acu-jump') {
        $('.acu-chain').scrollIntoView({ block: 'center' })
        $('.acu-neighbors [aria-pressed=true]').focus({ preventScroll: true })
        return
      }
      if (b.id === 'acu-replay') {
        this.setAngle('local')
        this.close()
        const caption = $('#acu-caption')
        caption.textContent = this.point.locating.guideFormula
        this.caption = caption.animate(
          [{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }],
          5000,
        )
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) this.view.replay()
        return
      }
      if (b.dataset.neighbor || b.dataset.nearby) {
        const items = this.point.pos ? this.group.modeled : this.group.entries
        const code = b.dataset.nearby || items[items.indexOf(this.point) + Number(b.dataset.neighbor)]?.code
        if (code) this.choose(code)
        return
      }
      if (b.dataset.acuPoint) this.choose(b.dataset.acuPoint)
      if (b.id === 'acu-tour') this.tour()
    }
  }
  get group() {
    return groups.get(this.point.channel)
  }
  attach() {
    const layer = this.view
    const prior = layer.active
    const changed = layer.model?.skin !== this.body.geometry.skin
    if (changed || !layer.model.group.parent) layer.attach()
    layer.filter(this.all ? null : this.point.channel, this.point, this.side)
    if (changed && prior && this.angle === 'local') {
      layer.retarget(prior)
    }
  }
  detach() {
    this.stop()
    this.caption?.cancel()
    this.view.detach()
  }
  open(key, options) {
    this.all = !byCode.has(key)
    this.point = byCode.get(key) || byCode.get('CV17')
    this.side = options.includes('right') ? -1 : 1
    this.angle = options.includes('back')
      ? 'back'
      : !this.all && this.point.pos && !options.includes('full')
        ? 'local'
        : 'front'
    this.apply()
  }
  releaseCamera() {
    this.stop()
    this.caption?.cancel()
    this.view.replayStart = null
    this.angle = 'body'
  }
  setAngle(angle) {
    this.stop()
    this.stopSpin()
    if (angle === 'local') this.all = false
    this.angle = angle
    this.apply()
  }
  toggleFocus(force = false) {
    if (!this.point.pos) {
      $('#mobile-info').click()
      return
    }
    this.setAngle(!force && this.angle === 'local' ? this.channelAngle() : 'local')
    this.close()
  }
  choose(code, side = this.side, auto = false) {
    if (!auto) this.stop()
    const p = byCode.get(code)
    if (!p) return
    this.stopSpin()
    $('#search').value = ''
    this.side = side
    this.point = p
    this.all = false
    this.angle = p.pos ? 'local' : this.channelAngle()
    this.apply()
    this.close()
    if (!p.pos && matchMedia('(max-width:850px)').matches) $('#mobile-info').click()
  }
  channelAngle() {
    return ['GV', 'BL', 'SI', 'TE'].includes(this.point.channel) ? 'back' : 'front'
  }
  channel(code) {
    this.stop()
    this.stopSpin()
    this.all = code === 'all'
    if (!this.all) {
      const { modeled } = groups.get(code)
      this.point = modeled.find((p) => p.important) || modeled[0]
    } else this.point = byCode.get('CV17')
    this.angle = this.channelAngle()
    this.apply()
    this.close()
  }
  advance(step, auto = false) {
    const items = this.group.modeled
    const index = items.indexOf(this.point)
    this.choose(items[index < 0 ? 0 : (index + step + items.length) % items.length].code, this.side, auto)
  }
  stop() {
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = null
    const b = $('#acu-tour')
    if (b) b.innerHTML = ic('Play', 13) + '巡览'
  }
  tour() {
    if (this.timer) return this.stop()
    this.timer = setInterval(() => this.advance(1, true), 3600)
    this.choose(this.group.modeled[0].code, this.side, true)
  }
  search() {
    const term = norm($('#search').value)
    const list = $('#list')
    if (term) {
      list.scrollTop = 0
      const rank = (p) => ([p.code, p.name, p.pinyin || ''].some((k) => norm(k) === term) ? 0 : 1)
      const hits = points.filter((p) =>
        norm(p.name + p.code + (p.pinyin || '') + groups.get(p.channel).name).includes(term),
      )
      hits.sort((a, b) => rank(a) - rank(b) || Number(!!b.pos) - Number(!!a.pos))
      list.innerHTML =
        hits.map((p) => pointRow(p, p === this.point)).join('') ||
        '<p class="empty">没有匹配的穴位<br><button id="clear">清除搜索</button></p>'
    } else {
      const item = (code, title, n, color, pressed) =>
        `<button data-channel="${code}" aria-pressed="${pressed}" style="--c:${color}"><i></i><span>${title}</span><small>${n}</small></button>`
      list.innerHTML =
        item('all', '全部经络', modeledCount, '#4ae5d5', this.all) +
        [...groups.values()]
          .map((g) => item(g.code, g.name, g.modeled.length, g.color, !this.all && this.group === g))
          .join('')
    }
  }
  apply() {
    this.caption?.cancel()
    if (this.all) this.point = byCode.get(this.angle === 'back' ? 'BL23' : 'CV17')
    this.view.filter(this.all ? null : this.point.channel, this.point, this.side)
    const body = this.body
    const reconfigure = body.located || body.view === 'face'
    body.view = 'full'
    if (reconfigure) body.configure()
    body.frame()
    if (this.angle === 'local') this.view.locate()
    if (this.angle === 'back') {
      body.targetRotation.x = Math.PI
      body.manual = true
    }
    this.render()
    this.refresh()
  }
  showPane(name) {
    this.pane = name
    for (const b of document.querySelectorAll('#acu-index [data-pane]'))
      b.setAttribute('aria-pressed', b.dataset.pane === name)
    $('#acu-guide').hidden = name !== 'guide'
    $('#acu-directory').hidden = name !== 'directory'
    this.centerEntry()
  }
  render(pane = this.angle === 'local' || !this.point.pos ? 'guide' : 'directory') {
    const p = this.point,
      c = this.group
    const local = this.angle === 'local'
    const action = local ? '返回全身' : '定位穴位'
    const hash =
      '#body/meridians/' +
      (this.all ? 'all' : p.code) +
      (this.angle === 'back' ? '/back' : !local && !this.all ? '/full' : '') +
      (!this.all && p.bilateral && this.side < 0 ? '/right' : '') +
      (this.body.state.bronze ? '/bronze' : '') +
      (this.body.female ? '/female' : '')
    if (location.hash !== hash) {
      try {
        history.replaceState(null, '', hash)
      } catch (e) {
        if (e.name !== 'SecurityError' || location.protocol !== 'file:') throw e
      }
    }
    this.search()
    $('#list [data-channel][aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
    for (const b of document.querySelectorAll('[data-acu-view]')) {
      b.setAttribute('aria-pressed', this.angle === b.dataset.acuView)
      b.disabled = !p.pos && b.dataset.acuView === 'local'
    }
    $('[data-body-view=local]').disabled = !p.pos
    for (const b of document.querySelectorAll('[data-body-view]'))
      b.setAttribute('aria-pressed', (local ? 'local' : this.body.view) === b.dataset.bodyView)
    for (const b of document.querySelectorAll('[data-sex]'))
      b.setAttribute('aria-pressed', this.body.state.sex === b.dataset.sex)
    $('#acu-info').style.setProperty('--c', c.color)
    $('#acu-info').innerHTML = `
      <div class="heading"><h2>${p.name}<small>${p.code}</small></h2>
       <div class="switch"><button data-step="-1" class="icon" aria-label="上一穴">${ic('ChevronLeft', 17)}</button><button data-step="1" class="icon" aria-label="下一穴">${ic('ChevronRight', 17)}</button></div></div>
      <div class="acu-meta"><b>${c.name}</b>${p.pos ? p.region + ' · ' + p.pinyin : '仅目录'}</div>
      <p>${p.pos ? p.location : '源图谱仅收录此穴的名称和编号，暂无三维标点。'}</p>
      <div class="acu-actions">${p.bilateral ? '<div><button data-side="1" aria-pressed="' + (this.side === 1) + '">左侧</button><button data-side="-1" aria-pressed="' + (this.side === -1) + '">右侧</button></div>' : ''}
      ${p.pos ? '<button id="acu-locate" class="primary">' + ic(local ? 'PersonStanding' : 'Focus', 16) + action + '</button>' : ''}</div>`
    const panel = $('#acu-index')
    panel.style.setProperty('--c', c.color)
    panel.innerHTML = `<div class="heading acu-tabbar">
       <div role="group" aria-label="穴位资料">
         <button data-pane="guide" aria-controls="acu-guide">${p.pos ? '取穴方法' : '经脉说明'}</button>
         <button data-pane="directory" aria-controls="acu-directory">穴位目录</button>
       </div>
       <button id="acu-tour">${this.timer ? ic('Pause', 13) + '暂停' : ic('Play', 13) + '巡览'}</button></div>
       <div id="acu-guide" tabindex="0" aria-label="${p.name}定位资料">${guideContent(c, p)}</div>
       <div id="acu-directory"><h2>${c.name}</h2>
       <p>${c.route}</p>
       <div class="acu-count">穴位目录 · ${c.entries.length} 个<span>三维标点 ${c.modeled.length} 个</span></div>
       <div id="acu-points">${c.entries.map((q) => pointRow(q, q === p)).join('')}</div></div>
       <small class="acu-note">《观穴》体表标点、连线和取穴说明仅供教学，不用于临床定位或诊疗。</small>`
    this.showPane(pane)
    $('#mobile-info span').textContent = p.name + ' · ' + p.code
    $('#mobile-view').textContent = p.pos ? action : '查看目录'
  }
  centerEntry() {
    const scroll = $('#acu-points')
    const item = scroll?.querySelector('[aria-pressed=true]')
    if (item && scroll.clientHeight)
      scroll.scrollTop = item.offsetTop - (scroll.clientHeight - item.offsetHeight) / 2
  }
}
