import { PointDemo, demoButtons } from './meridian-demo.js'
import { PointLens } from './meridian-lens.js'
import { axisSpec } from './meridian-axes.js'
import {
  indications,
  indicationOptions,
  indicationFocus,
  indicationPanel,
  indicationMatch,
  indicationSource,
  sourceGroup,
} from './meridian-indications'
import {
  clockPanel,
  clockLabel,
  clockTime,
  timeOfDay,
  phaseOfDay,
  period,
  readingPanel,
  readingOf,
} from './meridian-reading'
import { lookup } from './data'
import {
  lessons,
  branchReadings,
  extraordinary,
  collaterals,
  routes,
  sets,
  pairStart,
  literatureStart,
  readingStart,
  categories,
  order,
} from './meridian-courses'
import {
  scales,
  scaleFor,
  sourceFor,
  passageFor,
  readSet,
  saveSet,
  collectionLabels,
  layers,
  quizOrder,
  siteChoices,
} from './meridian-study'
import { $, ic } from './ui'
import atlas from './meridians.json' with { type: 'json' }
import { neijingIndex, historicalNames } from './neijing'
import { guideContent } from './meridian-guide'
import { MeridianLayer } from './meridian-view'
import './meridians.css'

const { points, channels } = atlas
const locationGroup = (p) => (p.clause === '补充' ? '补充奇穴' : p.channel === 'EX' ? '国标奇穴' : '国标经穴')
function referenceIndex(points, button) {
  const index = (by) =>
    [...new Set(points.map(by).filter(Boolean))]
      .map((name) => button(name, name, points.filter((p) => by(p) === name).length + ' 穴'))
      .join('')
  return `<details class="acu-library"><summary>文献索引 · 按出处查穴</summary>
 <h3 class="acu-sub">名称与定位</h3>
 ${index(locationGroup)}
 <h3 class="acu-sub">传统主治 · 条目来源</h3>
 ${index(sourceGroup)}
 <p>按当前版本计数。选择穴名后，在「参照」中核对定位条款和主治资料。外部原文需联网。</p></details>`
}
const byCode = new Map(points.map((p) => [p.code, p]))
const classic = neijingIndex(points)
const indexGroups = (items) =>
  new Map(
    channels.map((c) => {
      const entries = items.filter((p) => p.channel === c.code)
      return [c.code, { ...c, entries }]
    }),
  )
const groups = indexGroups(points)
const classicalGroups = indexGroups(classic.entries)
const relations = new Map()
export function organEntries(id, female) {
  const cacheKey = id + '/' + female
  if (!relations.has(cacheKey)) {
    const records = points.flatMap((p) => {
      const t = indications(p, female).find((t) => t.organs.includes(id))
      return t ? [{ point: p, topic: t }] : []
    })
    relations.set(cacheKey, records)
  }
  return relations.get(cacheKey)
}
const norm = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f\s-]/g, '')
    .toLowerCase()
const pointRow = (
  p,
  active = false,
  classical = false,
) => `<button data-acu-point="${p.code}" aria-pressed="${active}">
 <b>${p.code}</b><span>${p.name}</span><small>${classical ? (p.bilateral ? '左右 2 处' : '正中 1 处') : p.region}</small></button>`

export class Meridians {
  constructor(body, refresh, close, stopSpin, inspectOrgan, inspectLayer) {
    this.body = body
    this.lens = new PointLens(body, refresh)
    this.demo = new PointDemo(body, refresh, (mode) => this.showDemo(mode))
    this.refresh = refresh
    this.inspectOrgan = inspectOrgan
    this.close = close
    this.stopSpin = stopSpin
    $('#acu-return').onclick = () => {
      if (this.angle === 'relatedZoom') return this.setAngle('related')
      if (this.angle === 'related')
        return this.returnOrgan ? this.returnOrgan() : this.inspectOrgan(this.relatedId)
      if (this.originOrgan && this.angle === 'local')
        return this.related(this.originOrgan, this.relatedFilter)
      this.returnToPoint()
    }
    this.view = new MeridianLayer(body, $('#acu-overlay'), $('#acu-facing'))
    this.point = byCode.get('CV17')
    this.minute = timeOfDay(new Date())
    this.timeIndex = period(this.minute / 60)
    this.pace = 1
    $('#acu-narrow').onclick = () => this.wide(false)
    $('#acu-index').addEventListener('input', (e) => {
      if (e.target.id === 'acu-word') $('#acu-sound').textContent = readingOf(e.target.value)
    })
    $('#list').addEventListener('input', (e) => {
      if (e.target.id !== 'acu-time') return
      if (this.clockTimer) this.stop()
      const minute = Number(e.target.value)
      const index = period(minute / 60)
      $('.acu-clock strong').innerHTML = clockLabel(index, this.groups)
      for (const b of document.querySelectorAll('.acu-clock [data-time]'))
        b.setAttribute('aria-pressed', Number(b.dataset.time) === index)
      if (this.clockCursor && this.timeIndex !== index) this.clockCursor.value = -1
      this.clockDisplay(minute, index === this.timeIndex)
    })
    $('#list').addEventListener('change', (e) => {
      if (e.target.id !== 'acu-time') return
      const minute = Number(e.target.value)
      this.showTime(period(minute / 60), false, minute)
      $('#acu-time')?.focus({ preventScroll: true })
    })
    this.side = 1
    this.site = 0
    this.angle = 'body'
    for (const k of Object.keys(collectionLabels)) this[k] = readSet(k, byCode)
    this.all = true
    let saved
    try {
      saved = localStorage.getItem('atlas.meridians.edition')
    } catch {
      /* storage is optional */
    }
    this.useEdition(saved === '365')
    $('#acu-edition').onclick = (e) => {
      const edition = e.target.closest('[data-edition]')?.dataset.edition
      if (edition && this.classical !== (edition === '365')) this.switchEdition(edition)
    }
    $('#search').addEventListener('focus', () => this.interrupt())
    new ResizeObserver(() => this.centerEntry()).observe($('#acu-index'))
    $('#acu-lines').onclick = (e) => {
      if (this.segment != null) this.setAngle(this.angle)
      this.view.showLines = !this.view.showLines
      e.currentTarget.setAttribute('aria-pressed', this.view.showLines)
      this.filter()
      this.refresh()
    }
    const popup = $('#acu-candidates')
    popup.onkeydown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        popup.hidden = true
        return
      }
      if (!e.key.startsWith('Arrow')) return
      e.stopPropagation()
      e.preventDefault()
      const buttons = [...popup.querySelectorAll('button')]
      buttons[
        (buttons.indexOf(e.target) + buttons.length + (['ArrowUp', 'ArrowLeft'].includes(e.key) ? -1 : 1)) %
          buttons.length
      ].focus()
    }
    document.addEventListener('pointerdown', (e) => {
      if (!popup.hidden && !popup.contains(e.target)) popup.hidden = true
    })
    $('#acu-steps').oninput = (e) => {
      if (e.target.type !== 'range') return
      if (this.stepTimer) this.pauseCourse(false)
      $('#acu-steps output').textContent = Number(e.target.value) + 1 + ' / ' + this.view.stopCount
    }
    $('#acu-steps').onchange = (e) => {
      if (e.target.type === 'range') {
        this.stepCourse(Number(e.target.value), false)
        $('#acu-steps input').focus({ preventScroll: true })
      }
    }
    $('#acu-steps').onclick = (e) => {
      const op = e.target.closest('button')?.dataset.play
      if (!op) return
      if (op === 'end')
        return this.setAngle(
          this.angle === 'branch' && this.point.channel === 'LU' && !this.classical ? 'wrist' : this.angle,
        )
      if (op === 'rate') {
        const resume = !!this.stepTimer
        this.pauseCourse(false)
        this.cyclePace()
        return this.stepCourse(this.segment, resume, this.stepProgress)
      }
      if (op === 'pause') return this.pauseCourse()
      const idx = op === 'restart' ? 0 : this.segment + Number(op)
      this.stepCourse(idx, op === '0' || op === 'restart', op === '0' ? this.stepProgress : 0)
    }
    $('#acu-course').onclick = (e) => {
      const angle = e.target.closest('button')?.dataset.course
      if (angle) {
        this.part = null
        this.setAngle(angle)
      }
    }
    $('#acu-views').onclick = (e) => {
      const value = e.target.closest('button')?.dataset.acuView
      if (value) {
        this.setAngle(value)
        this.close()
      }
    }
    for (const id of ['#acu-nav', '#acu-info', '#acu-index', '#acu-studybar', '#list'])
      $(id).addEventListener('click', (e) => {
        const b = e.target.closest('button')
        if (!b) return
        const d = b.dataset
        if (d.demo) return this.showDemo(d.demo)
        if (d.act === 'wide') return this.wide(true)
        if (d.word) {
          $('#acu-word').value = d.word
          $('#acu-sound').textContent = readingOf(d.word)
          $('#acu-sound').scrollIntoView({ block: 'nearest' })
          return
        }
        if (d.act === 'learned') return this.toggleSet('learned')
        if (d.act === 'context') {
          this.view.background = !this.view.background
          this.view.showLines = true
          $('#acu-lines').setAttribute('aria-pressed', 'true')
          b.setAttribute('aria-pressed', this.view.background)
          this.filter()
          this.refresh()
          return
        }
        if (d.act === 'steps') {
          const branch = ['branch', 'wrist'].includes(this.angle)
          this.stop()
          this.stopSpin()
          if (!this.route) this.angle = branch ? 'branch' : 'course'
          this.view.showLines = true
          $('#acu-lines').setAttribute('aria-pressed', 'true')
          this.stepCourse(0, true)
          this.close()
          return
        }
        if (d.relCourse) return this.channel(d.relCourse)
        if (d.relation != null) return this.related(this.relatedId, d.relation)
        if (d.act === 'zoom-organ')
          return this.setAngle(this.angle === 'relatedZoom' ? 'related' : 'relatedZoom')
        if (d.act === 'back-organ') return $('#acu-return').click()
        if (d.act === 'lens') {
          if (this.demo.mode) this.showDemo(null)
          if (this.angle !== 'local') this.setAngle('local')
          this.lens.open(this.view)
          this.close()
          return
        }
        if (d.act === 'axis') {
          this.setAngle(this.angle === 'axis' ? 'local' : 'axis')
          this.close()
          return
        }
        if (d.indication || d.pane === 'indications') return this.focusIndication()
        if (d.act === 'view-regions') return this.close()
        if (d.only || d.selectRegions) return this.updateIndications(d.only || d.selectRegions, b)
        if (d.time != null) return this.showTime(Number(d.time))
        if (d.act === 'now') {
          const minute = timeOfDay(new Date())
          return this.showTime(period(minute / 60), false, minute)
        }
        if (d.act === 'clock') return this.showTime(this.timeIndex, !this.clockTimer, this.minute)
        if (d.act === 'pace') {
          this.cyclePace()
          return this.showTime(this.timeIndex, !!this.clockTimer, this.minute)
        }
        if (d.act === 'say') return this.speak()
        if (d.act === 'recite') return this.recite()
        if (d.section) return this.section(d.section)
        if (d.passage) return this.showPassage(d.passage)
        if (d.act === 'all-classic') return this.channel('all')
        if (d.act === 'next-passage')
          return this.showPassage(classic.passages[classic.passages.indexOf(this.part) + 1].id)
        if (d.reference) {
          this.reference = d.reference
          this.setAngle(
            this.angle === 'anchor' && this.view.reference?.name === this.reference ? 'local' : 'anchor',
          )
          this.close()
          return
        }
        if (d.complete != null) {
          this.switchEdition('419')
          this.tab = 'study'
          return this.comparePoints(Number(d.complete))
        }
        if (d.set != null) return this.comparePoints(Number(d.set))
        if (d.route) return this.showRoute(routes.find((r) => r.key === d.route))
        if (d.collection) {
          this.collection = d.collection
          this.search()
          $('#list').scrollTop = 0
          return
        }
        if (d.act) {
          switch (d.act) {
            case 'stars':
              return this.toggleSet('stars')
            case 'add':
              return this.toggleSet('compare')
            case 'compare':
              return this.comparePoints()
            case 'leave':
              return this.returnToPoint()
            case 'measure':
              if (this.angle === 'measure') return this.choose(this.point.code)
              this.scale = Number($('#acu-scale').value)
              this.setAngle('measure')
              return this.close()
            case 'blind':
              return this.startStudy(true, true)
            case 'quiz':
              return this.startStudy(true)
            case 'immerse':
              return this.startStudy(false)
            case 'play':
              return this.tour()
            case 'exit':
              return this.endStudy()
            case 'review': {
              if (this.angle === 'axis' || this.angle === 'measure') return this.setAngle('local')
              if (axisSpec(this.point)) return this.setAngle('axis')
              this.scale = scaleFor(this.point, (c) => this.includes(c))
              if (this.scale >= 0) this.setAngle('measure')
              return
            }
            case 'hint':
              this.quiz.hint = true
              return this.studyBar()
            case 'reveal':
              return this.answer(false)
            case 'next': {
              const q = this.quiz
              if (++q.index === q.items.length) return this.endStudy()
              q.result = q.marker = q.feedback = q.hint = null
              return this.choose(q.items[q.index].code)
            }
          }
        }
        if (id === '#list') return
        if (d.organ) return inspectOrgan(d.organ)
        if (d.anatomy) {
          if (this.angle !== 'local') this.choose(this.point.code, this.side, false, this.site)
          this.showPane('study')
          return inspectLayer(d.anatomy)
        }
        if (d.side) {
          this.side = Number(d.side)
          this.setAngle(this.inLesson ? this.angle : 'local')
          this.close()
          return
        }
        if (d.step) return this.advance(Number(d.step))
        if (b.id === 'acu-locate') return this.toggleFocus()
        if (b.dataset.pane) {
          if (this.indication && d.pane === 'guide') return this.returnToPoint()
          return this.showPane(b.dataset.pane)
        }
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
          const items = this.directory.entries
          const code = b.dataset.nearby || items[items.indexOf(this.point) + Number(b.dataset.neighbor)]?.code
          if (code) this.choose(code)
          return
        }
        if (d.readPoint) return this.choose(d.readPoint)
        if (b.dataset.acuPoint) this.choose(b.dataset.acuPoint)
        if (b.id === 'acu-tour') this.tour()
      })
    $('#acu-info').onchange = (e) => {
      if (e.target.id === 'acu-site') {
        const index = Number(e.target.value),
          n = this.point.sites.length
        this.choose(this.point.code, index < n ? 1 : -1, false, index % n)
      }
    }
    $('#acu-index').onchange = (e) => {
      if (e.target.dataset.indication) {
        const checked = document.querySelectorAll('#acu-indications input:checked')
        const keys = Array.from(checked, (el) => el.dataset.indication)
        return this.updateIndications(keys.join(',') || 'none', e.target)
      }
      if (e.target.id === 'acu-scale') {
        this.scale = Number(e.target.value)
        this.setAngle('measure')
        this.close()
      }
    }
  }
  useEdition(classical) {
    this.classical = classical
    this.part = null
    this.tab = 'main'
    this.collection = null
    this.catalogue = classical ? classic.entries : points
    this.groups = classical ? classicalGroups : groups
    for (const b of document.querySelectorAll('[data-edition]'))
      b.setAttribute('aria-pressed', (b.dataset.edition === '365') === classical)
    $('#acu-nav [data-section=classic]').hidden = !classical
    for (const section of ['extra', 'luo']) $('#acu-nav [data-section=' + section + ']').hidden = classical
    $('#acu-summary span').innerHTML = classical
      ? '内经 <b>365</b> 处'
      : '三维穴位 <b>' + points.length + '</b> 个'
    if (classical && !this.includes(this.point.code)) this.point = byCode.get('CV22')
  }
  switchEdition(edition) {
    const local = this.angle === 'local' || !!this.indication
    const preserve = !!this.indication
    const previous = this.point
    this.stop()
    this.stopSpin()
    const keepRelation = this.relatedView
    this.useEdition(edition === '365')
    try {
      localStorage.setItem('atlas.meridians.edition', edition)
    } catch {
      /* keep session choice */
    }
    $('#search').value = ''
    $('#list').scrollTop = 0
    if (
      keepRelation &&
      organEntries(this.relatedId, this.body.female).some((r) => this.includes(r.point.code))
    )
      return this.related(this.relatedId, this.relatedFilter)
    this.all = !local || !this.includes(previous.code)
    if (this.all) this.site = 0
    this.angle = this.all ? 'front' : preserve ? 'indication' : 'local'
    this.apply()
  }
  includes(code) {
    return this.classical ? classic.mentions.has(code) : byCode.has(code)
  }
  get directory() {
    if (this.classical && this.all)
      return { ...this.group, classical: true, entries: classic.entries, name: '内经对读' }
    return this.part
      ? { ...this.group, classical: true, entries: this.part.entries, name: this.part.name }
      : this.group
  }
  showPassage(id) {
    const part = classic.passages.find((g) => g.id === id)
    if (!part || !this.classical) return
    this.part = part
    this.site = 0
    this.all = false
    if (!part.entries.includes(this.point)) this.point = part.entries[0]
    this.tab = 'classic'
    this.collection = null
    $('#search').value = ''
    this.setAngle('passage')
    this.close()
  }
  passageList() {
    return (
      `<button class="acu-option acu-classic-total" data-act="all-classic" aria-pressed="${this.all}">内经对读<small>365 处</small></button>
      <details class="acu-explain"><summary>365 是怎样算的？</summary>
      <p>《素问·气穴论》用一年天数说明气穴总数。宋代《新校正》把正文 360 处与篇首合计为 365 处，含左右与重见。</p>
      <p>《新校正》去重后记为 313 处。古今释名有异，本图综合诸注，参照 ${classic.entries.length} 个今名、${classic.sites} 个模型位置。篇首有一处计数待考。同一位置只画一次。</p></details>` +
      classic.passages
        .map(
          (part) =>
            `<button class="acu-option" data-passage="${part.id}" aria-pressed="${this.part === part}">${part.name}<small>${part.count} 处</small></button>`,
        )
        .join('')
    )
  }
  section(name) {
    this.interrupt()
    this.tab = name
    this.collection = null
    $('#search').value = ''
    this.search()
    $('#list').scrollTop = 0
  }
  save(kind) {
    if (!saveSet(kind, this[kind])) this.storageWarning = true
  }
  toggleSet(kind) {
    const set = this[kind]
    const code = this.point.code
    if (set.has(code)) set.delete(code)
    else set.add(code)
    this.save(kind)
    if (this.comparison && kind === 'compare') return this.comparePoints()
    this.render(this.pane)
  }
  comparePoints(index) {
    const preset = sets[index]
    const codes = (preset ? preset[1].split(' ') : [...this.compare]).filter((k) => this.includes(k))
    if (!codes.length) return this.choose(this.point.code)
    this.bundle = preset
      ? { title: preset[0], note: preset[2], id: 'set-' + index, reference: preset[3] }
      : {
          title: '多穴对照',
          note: '对照选中穴位在身体上的分布。旋转模型可观察另一面。',
          id: 'pins-' + codes.join(','),
        }
    this.part = null
    this.bundle.codes = codes
    this.point = byCode.get(codes[0])
    this.site = 0
    this.setAngle('compare')
    this.close()
  }
  showRoute(route) {
    this.special = route
    this.tab = route.key.startsWith('luo-') ? 'luo' : 'extra'
    this.point = byCode.get(route.points[0])
    this.site = 0
    this.setAngle('route')
    this.close()
  }
  interceptPick(x, y) {
    if (this.indication) return true
    const pin = this.view.pick(x, y)
    const popup = $('#acu-candidates')
    popup.hidden = true
    const candidates = pin ? this.view.candidates(x, y, pin) : []
    if (this.quiz) {
      if (this.quiz.unmarked && !this.quiz.result) {
        const hit = this.view.testSurface(x, y)
        if (hit) {
          this.side = hit.goal.side
          this.site = hit.goal.site
          this.quiz.marker = hit.marker
          this.quiz.feedback = hit.feedback
          this.answer(hit.correct, hit.goal)
        }
      } else if (pin && !this.quiz.result) {
        const match = candidates.find((c) => c.point === this.point)
        this.answer(!!match, match || pin)
      }
      return true
    }
    if (!pin && this.demo.mode) return true
    if (!pin && !this.immersive) {
      const lines = this.view.lineHits(x, y).filter((l) => this.groups.get(l.channel)?.entries.length)
      const open = ({ channel, side, nearest, from, to }) => {
        $('#search').value = ''
        this.collection = null
        this.tab = 'main'
        this.all = false
        this.part = null
        const nearby = [nearest, from, to].find((code) => this.includes(code))
        this.point = byCode.get(nearby) || this.groups.get(channel).entries[0]
        this.site = 0
        this.side = side
        this.setAngle('surface')
        this.close()
      }
      if (lines.length === 1) {
        open(lines[0])
        return true
      }
      if (lines.length > 1) {
        popup.innerHTML =
          '<span>附近有多条经线 · 选择要看的经脉</span>' +
          lines
            .map(
              ({ channel, from, to }, i) =>
                `<button data-path="${i}" style="border-color:${groups.get(channel).color}">${groups.get(channel).name} · ${byCode.get(from).name}至${byCode.get(to).name}</button>`,
            )
            .join('') +
          '<button>取消</button>'
        popup.hidden = false
        popup.onclick = (e) => {
          const b = e.target.closest('button')
          if (!b) return
          popup.hidden = true
          if (b.dataset.path != null) open(lines[b.dataset.path])
        }
        popup.querySelector('button').focus({ preventScroll: true })
        return true
      }
    }
    if (candidates.length > 1) {
      popup.innerHTML =
        '<span>此处有多个标记</span>' +
        candidates
          .map(
            (p, i) =>
              `<button data-pick="${i}">${p.point.name} ${p.point.code}${p.point.sites ? ' · ' + (p.site + 1) : ''}</button>`,
          )
          .join('') +
        '<button data-pick="-1">取消</button>'
      popup.hidden = false
      popup.querySelector('button').focus({ preventScroll: true })
      popup.onclick = (e) => {
        const b = e.target.closest('button')
        if (!b) return
        popup.hidden = true
        const match = candidates[b.dataset.pick]
        if (match) this.choose(match.point.code, match.side, false, match.site)
      }
      return true
    }
    return this.immersive && !pin
  }
  startStudy(test, unmarked = false) {
    this.stop()
    const pool = this.collection ? this.collectionPoints() : this.all ? this.catalogue : this.items
    if (test) {
      const items = quizOrder(pool)
      if (!items.length) {
        $('#list').insertAdjacentHTML('afterbegin', '<p class="empty">投影条目不参加寻穴测验</p>')
        return
      }
      this.quiz = { items, index: 0, score: 0, streak: 0, unmarked }
      this.playlist = items
    } else this.playlist = pool
    this.close()
    this.immersive = true
    $('main').classList.add('acu-immersive')
    $('#acu-studybar').hidden = false
    this.choose(
      (test ? this.quiz.items[0] : pool.includes(this.point) ? this.point : pool[0] || this.point).code,
    )
  }
  endStudy(release = false) {
    this.stop()
    this.immersive = false
    this.quiz = null
    this.playlist = null
    $('main').classList.remove('acu-immersive')
    $('#acu-studybar').hidden = true
    $('#acu-studybar').replaceChildren()
    if (!release) this.choose(this.point.code)
  }
  answer(correct, pin) {
    const q = this.quiz
    q.streak = correct ? q.streak + 1 : 0
    if (correct) {
      q.marker = null
      q.score++
      this.learned.add(this.point.code)
      this.save('learned')
      this.mistakes.delete(this.point.code)
      q.result = '答对了'
      this.side = pin.side
      this.site = pin.site
    } else {
      q.result = q.marker ? '红叉为落点，金圈为答案' : pin ? '选到了' + pin.point.name : '已揭示答案'
      if (pin && !q.marker) {
        q.marker = pin
        if (this.point.bilateral) this.side = pin.side
      }
      this.mistakes.add(this.point.code)
    }
    this.save('mistakes')
    this.apply()
  }
  studyBar() {
    if (!this.immersive) return
    const q = this.quiz,
      p = this.point
    const exit = '<button data-act="exit">退出</button>'
    const bar = $('#acu-studybar')
    if (q) {
      const guide = axisSpec(p) ? '标线复盘' : scaleFor(p, (c) => this.includes(c)) >= 0 ? '标尺复盘' : ''
      bar.innerHTML = `<div aria-live="polite"><small>${q.unmarked ? '无标记测验' : '寻穴测验'} · ${q.index + 1} / ${q.items.length}　答对 ${q.score} · 连对 ${q.streak}</small>
        <strong>${q.result ? q.result + ' · ' + p.name : '请点选 ' + p.name + ' ' + p.code}</strong>
        <span>${q.result ? this.view.axis?.title || q.feedback || p.location : q.hint ? p.region + ' · ' + (p.locating?.posture || p.location) : q.unmarked ? '直接点选体表，左右同名穴均可' : '可旋转、缩放，左右同名穴均可'}</span></div>
        ${q.result && guide ? `<button data-act="review">${this.angle === 'local' ? guide : '返回答案'}</button>` : ''}
        ${!q.result && !q.hint ? '<button data-act="hint">提示</button>' : ''}<button data-act="${q.result ? 'next' : 'reveal'}">${q.result ? (q.index + 1 === q.items.length ? '完成' : '下一题') : '看答案'}</button>${exit}`
    } else {
      bar.innerHTML = `<div><small>${this.group.name}　${this.items.indexOf(p) + 1} / ${this.items.length}</small><strong>${p.name} · ${p.code}</strong><span>${p.location}</span></div>
      <button data-step="-1" aria-label="上一穴">‹</button><button data-act="play">${this.timer ? '暂停' : '播放'}</button><button data-step="1" aria-label="下一穴">›</button>${exit}`
    }
  }
  savedCodes(k) {
    return [...this[k]].filter((c) => this.includes(c))
  }
  collectionPoints() {
    const k = this.collection
    return collectionLabels[k]
      ? this.savedCodes(k).map((code) => byCode.get(code))
      : this.catalogue.filter(
          (p) => categories[p.code]?.includes(k) || locationGroup(p) === k || sourceGroup(p) === k,
        )
  }
  wide(value) {
    $('main').classList.toggle('acu-wide', value)
    $('#acu-narrow').hidden = !value
    if (value) this.close()
    this.refresh()
  }
  channelLinks() {
    const code = this.point.channel
    const seq = [...order, 'GV', 'CV']
    const at = seq.indexOf(code)
    if (
      this.all ||
      at < 0 ||
      this.route ||
      this.comparison ||
      this.visiblePassage ||
      this.relatedView ||
      this.indication
    )
      return ''
    const link = (k, label, short = false) => {
      const g = this.groups.get(k)
      return `<button data-rel-course="${k}" title="${g.name}" ${g.entries.length ? '' : 'disabled'}>${label}${short ? '' : g.name.replace(/^[手足]../, '')}</button>`
    }
    const available = seq.filter((k) => this.groups.get(k).entries.length)
    const n = available.indexOf(code)
    return `<div class="acu-chips acu-sequence">${link(available[(n + available.length - 1) % available.length], '‹ 上一经', true)}${at < 12 ? link(order[at ^ 1], '表里 · ') : ''}${link(available[(n + 1) % available.length], '下一经 ›', true)}</div>`
  }
  studyMenu() {
    const button = (id, label, small = '') =>
      `<button class="acu-option" data-collection="${id}">${label}<small>${small}</small></button>`
    const pool = this.all ? this.catalogue : this.directory.entries
    const done = pool.filter((p) => this.learned.has(p.code)).length
    const actions = `<div class="acu-chips"><button data-act="wide">宽屏教学</button><button id="acu-quiz" data-act="quiz">寻穴测验</button><button data-act="blind">无标记测验</button><button data-act="immerse">沉浸巡览</button></div>`
    if (this.collection) {
      const items = this.collectionPoints()
      return (
        `<button class="acu-option" data-section="study">‹ 研习 / ${collectionLabels[this.collection] || this.collection}<small>${items.length} 穴</small></button>` +
        (items.length
          ? actions +
            (this.collection === 'compare'
              ? '<button data-act="compare" class="acu-option">同屏对照</button>'
              : '') +
            items.map((p) => pointRow(p, p === this.point)).join('')
          : '<p class="empty">还没有记录</p>')
      )
    }
    return `<h3 class="acu-sub">学习工具 · ${this.all ? '全部穴位' : this.directory.name}</h3>${actions}
    <div class="acu-progress">本组已学 ${done} / ${pool.length}<progress value="${done}" max="${pool.length}"></progress>全版已学 ${this.savedCodes('learned').length} / ${this.catalogue.length} · 保存在此设备</div>
    ${clockPanel(this.timeIndex, this.groups, !!this.clockTimer, this.pace, this.minute)}
    ${referenceIndex(this.catalogue, button)}
    ${Object.entries(collectionLabels)
      .map(([key, title]) => button(key, title, this.savedCodes(key).length))
      .join('')}
    <h3 class="acu-sub">特定穴</h3>
    <div class="acu-chips">${[...new Set(this.catalogue.flatMap((p) => categories[p.code] || []))].map((c) => `<button data-collection="${c}">${c}</button>`).join('')}</div>
    <h3 class="acu-sub">组合对照</h3>
    ${sets
      .map(([title, codes], i) => {
        const names = codes.split(' ')
        const heading =
          i === readingStart
            ? '<h3 class="acu-sub">文献对读 · 消渴</h3>'
            : i === literatureStart
              ? '<h3 class="acu-sub">古籍穴组 · 对读</h3>'
              : i === pairStart
                ? '<h3 class="acu-sub">表里经 · 原络对照</h3>'
                : ''
        const complete = names.every((c) => this.includes(c))
        return (
          heading +
          `<button class="acu-option" ${complete ? 'data-set' : 'data-complete'}="${i}">${title}<small>${complete ? names.map((c) => byCode.get(c).name).join(' · ') : '切至 419 ›'}</small></button>`
        )
      })
      .join('')}
`
  }
  axisButton() {
    const guide = axisSpec(this.point)
    return guide
      ? `<button data-act="axis" class="acu-option" aria-pressed="${this.angle === 'axis'}">${this.angle === 'axis' ? '返回穴位' : '体表标线'}<small>${guide.title}</small></button>`
      : ''
  }
  studyContent() {
    const p = this.point
    const allowedScales = scales
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => this.includes(s.a) && this.includes(s.b))
    const scale = this.angle === 'measure' ? this.scale : scaleFor(p, (code) => this.includes(code))
    const { a, b, count, title } = scales[scale] || {}
    const jump = (code) => `<button data-acu-point="${code}">${byCode.get(code).name} ${code}</button>`
    const lesson = lessons[p.channel]
    return `<div class="acu-references">
      ${this.reading ? readingPanel(this.group, p, true, this.classical) : ''}
      ${this.axisButton()}
      <h3>附近体表标志</h3>
      <div class="acu-chips">${this.view.nearby.map((r) => `<button data-reference="${r.name}" aria-pressed="${this.view.reference === r}">${r.name}</button>`).join('')}</div>
      <p>点选标志对照 ${p.name}，青色菱形标出参考位置。再次点选返回。</p>
      <h3>骨度分寸 · 区域参考</h3>
      <select aria-label="选择体表标尺" id="acu-scale">${scale < 0 ? '<option disabled selected value="">手动选择其他区域</option>' : ''}${allowedScales.map(({ s, i }) => `<option value="${i}" ${scale === i ? 'selected' : ''}>${s.title} · ${s.count} 寸</option>`).join('')}</select>
      ${
        scale < 0
          ? axisSpec(p)
            ? '<p>可使用上方体表标线，或另选标尺。</p>'
            : '<p>暂无匹配标尺，可对照体表标志。</p>'
          : `<button data-act="measure" class="acu-option">${this.angle === 'measure' ? '返回 ' + p.name : '在人体上显示标尺'}<small>${count} 寸</small></button>
      <div class="acu-chips">${jump(a)}${jump(b)}</div>
      <p>${title}的两端按比例分格，可点选参照穴。标尺随模型转动，侧看会缩短。</p>`
      }
      <h3>穴位下方 · 解剖图层</h3>
      <button data-act="lens" class="acu-option">局部放大窗<small>逐层观察 ›</small></button>
      <div class="acu-chips">${Object.entries(layers)
        .map(([key, name]) => `<button data-anatomy="${key}">${name}</button>`)
        .join('')}</div>
      ${lesson ? `<h3>循行相关区域</h3><div class="acu-chips">${lesson.organs.map((key) => `<button data-organ="${key}">${lookup[key].name}</button>`).join('')}</div>` : ''}
      ${this.reading ? '' : readingPanel(this.group, p, false, this.classical)}
      ${passageFor(this.group, lesson, this.route)}
      <h3>定位依据</h3><p>${p.projection ? '体表投影 · 内部位置未显示' : axisSpec(p)?.regional ? '邻近体表参照 · 不表示比例与深度' : axisSpec(p) ? '专属体表标线 · 教学示意' : scaleFor(p) >= 0 ? '已检查区段参照 · 示意位置' : '体表拟合 · 局部解剖待校准'}。标准条款供查阅，模型存在个体差异。</p><h3>定位出处 · ${locationGroup(p)}</h3><p>${sourceFor(p)}${p.code.startsWith('EXT-') ? ' · EXT 为本图谱索引' : ''}</p>
      <h3>主治出处</h3><p>${indicationSource(p)}</p>
    </div>`
  }
  get relatedView() {
    return ['related', 'relatedZoom'].includes(this.angle)
  }
  related(id, filter = '') {
    const records = organEntries(id, this.body.female)
    if (!records.length) return
    if (this.classical && !records.some((r) => this.includes(r.point.code))) this.useEdition(false)
    this.relatedId = id
    this.originOrgan = null
    this.relatedRows = records.filter((r) => this.includes(r.point.code))
    this.relatedChannels = [...new Set(this.relatedRows.map((r) => r.point.channel))]
    this.relatedFilter = this.relatedChannels.includes(filter) ? filter : ''
    this.relatedShown = this.relatedRows.filter(
      (r) => !this.relatedFilter || r.point.channel === this.relatedFilter,
    )
    this.all = false
    this.point = this.relatedShown[0].point
    this.part = null
    this.site = 0
    $('#search').value = ''
    this.setAngle('related')
    this.close()
  }
  get indication() {
    if (this.angle !== 'indication') return null
    const female = this.body.state.sex === 'female'
    const items = indicationOptions(this.point, female)
    let choice = this.topic
    if (this.topicSex !== female && !['all', 'none'].includes(choice)) {
      const keys = choice.split(',')
      if (keys.includes('uterus') || (!this.topicSex && keys.includes('pelvis'))) {
        choice = items
          .filter((t) => keys.includes(t.key) || t.sources.includes('uterus'))
          .map((t) => t.key)
          .join(',')
      }
    }
    return indicationFocus(items, choice)
  }
  focusIndication(key = 'all', fromSearch = false) {
    const items = indicationOptions(this.point, this.body.state.sex === 'female')
    if (!items.length) return this.showPane('indications')
    const choices = key.split(',')
    const matches = items.filter((t) => choices.includes(t.key) || (fromSearch && t.sources.includes(key)))
    const fallback = items.filter((t) => t.sources.includes(key))
    this.topic =
      key === 'none' ? 'none' : (matches.length ? matches : fallback).map((t) => t.key).join(',') || 'all'
    this.topicSex = this.body.state.sex === 'female'
    this.setAngle('indication')
    this.close()
  }
  updateIndications(choice, control) {
    const scroll = $('#acu-indications').scrollTop
    const selector = control.matches('input')
      ? 'data-indication'
      : control.dataset.only
        ? 'data-only'
        : 'data-select-regions'
    const value = control.getAttribute(selector)
    this.topic = indicationFocus(indicationOptions(this.point, this.body.female), choice).key
    this.topicSex = this.body.state.sex === 'female'
    this.stopSpin()
    this.apply()
    $('#acu-indications').scrollTop = scroll
    $('#acu-indications [' + selector + '="' + value + '"]')?.focus({ preventScroll: true })
  }
  returnToPoint() {
    this.choose(this.point.code, this.side, false, this.site)
    this.close()
  }
  get group() {
    return this.groups.get(this.point.channel)
  }
  get inLesson() {
    return [
      'course',
      'branch',
      'wrist',
      'surface',
      'compare',
      'route',
      'measure',
      'anchor',
      'passage',
      'indication',
      'axis',
      'related',
      'relatedZoom',
    ].includes(this.angle)
  }
  get route() {
    return this.angle === 'route' ? this.special : null
  }
  get comparison() {
    return this.angle === 'compare' ? this.bundle.codes : null
  }
  get items() {
    const selected = this.route?.points || this.comparison
    return this.playlist || (selected ? selected.map((c) => byCode.get(c)) : this.directory.entries)
  }
  get sided() {
    return (
      !!this.route ||
      (this.angle === 'branch' && ['GV', 'CV'].includes(this.group.code)) ||
      this.angle === 'measure' ||
      (this.point.sites ? !!this.point.sites[this.site][0] : this.point.bilateral)
    )
  }
  get hasRouteIntro() {
    return ['course', 'branch', 'wrist', 'route'].includes(this.angle)
  }
  get visiblePassage() {
    return ['passage', 'front', 'back', 'body'].includes(this.angle) ? this.part : null
  }
  showDemo(mode) {
    if (mode === this.demo.mode) return
    this.stop()
    this.stopSpin()
    this.lens.close()
    if (mode) this.demo.mode = mode
    else this.demo.close()
    this.all = false
    this.angle = 'local'
    this.apply()
    this.close()
  }
  filter() {
    if (this.angle !== 'local' || this.immersive || this.reading) this.demo.close()
    this.view.unmarked = !!this.quiz?.unmarked && !this.quiz.result
    this.view.marker = this.quiz?.marker
    this.view.review = !!this.quiz?.result
    this.body.acuFocus = this.relatedView
      ? {
          organs: [this.relatedId],
          related: this.relatedShown.map((r) => r.point.code),
          zoom: this.angle === 'relatedZoom',
        }
      : this.indication
    if (this.body.acuFocus) {
      this.body.acuFocus.side = this.side
      this.body.courseOrgans = this.body.acuFocus.organs
    }
    this.view.filter(this.all ? null : this.point.channel, this.point, this.side, this.angle, {
      segment: this.segment,
      reference: this.reference,
      allowed: this.classical ? classic.mentions : null,
      passage: this.visiblePassage,
      site: this.site,
      route: this.route,
      comparison: this.comparison,
      scale: this.scale,
      blind: this.quiz && !this.quiz.result,
    })
    this.demo.bind(this.view)
    this.view.prop = this.demo.prop
    if (this.demo.pose) {
      this.view.model.mask.visible = !this.body.state.layers.shell
    }
  }
  attach() {
    const layer = this.view
    const prior = layer.active
    const changed = layer.model?.skin !== this.body.geometry.skin
    if (changed || !layer.model.group.parent) layer.attach()
    this.filter()
    if (this.segment != null && !this.stepTimer) this.view.animating = false
    if (changed && this.clockCursor) {
      this.clockCursor.value = -1
      this.clockCursor = layer.model.routes.get(order[this.timeIndex])?.[1].userData.cursor
      this.clockDisplay(this.minute)
    }
    if (changed && this.lens.pin) this.lens.open(this.view)
    if (changed && this.indication) this.body.configure()
    if (changed && this.demo.mode) this.frame()
    else if (changed && this.angle === 'wrist') layer.wrist()
    else if (changed && prior && this.angle === 'local') layer.retarget(prior)
    else if (changed && this.inLesson) this.frame()
  }
  detach() {
    this.demo.close()
    this.wide(false)
    this.lens.close()
    this.stop()
    if (this.immersive) this.endStudy(true)
    this.caption?.cancel()
    this.view.detach()
  }
  open(key, options) {
    this.releaseCamera()
    this.useEdition(options.includes('365'))
    key = byCode.has(key) ? key : points.find((p) => p.aliases?.includes(key))?.code
    if (!this.includes(key)) key = null
    this.all = !key
    this.point = byCode.get(key) || byCode.get(this.classical ? 'CV22' : 'CV17')
    this.side = options.includes('right') ? -1 : 1
    this.site = this.point.sites?.findIndex((_, i) => options.includes('site-' + (i + 1))) ?? 0
    if (this.site < 0) this.site = 0
    const relation = options.find((k) => k.startsWith('related-'))?.slice(8)
    if (relation && organEntries(relation, this.body.female).length) {
      this.related(relation, options.find((v) => v.startsWith('group-'))?.slice(6))
      if (options.includes('zoom')) this.setAngle('relatedZoom')
      return
    }
    const part = this.classical && classic.passages.find((g) => options.includes('part-' + g.id))
    if (part && options.includes('passage')) return this.showPassage(part.id)
    if (part && !this.all && part.entries.includes(this.point)) {
      this.part = part
      this.tab = 'classic'
    }
    const topic = key && options.find((value) => value.startsWith('indication-'))?.slice(11)
    if (topic) return this.focusIndication(topic)
    const special = !this.classical && routes.find((r) => options.includes(r.key))
    if (special) return this.showRoute(special)
    const set = sets.findIndex((_, i) => options.includes('set-' + i))
    if (set >= 0 && sets[set][1].split(' ').every((c) => this.includes(c))) return this.comparePoints(set)
    const codes = options
      .find((o) => o.startsWith('pins-'))
      ?.slice(5)
      .split(',')
      .filter((c) => this.includes(c))
    if (codes?.length) {
      this.part = null
      this.bundle = {
        title: '多穴对照',
        note: '旋转模型可观察另一面。',
        id: 'pins-' + codes.join(','),
        codes,
      }
      this.point = byCode.get(codes[0])
      this.site = 0
      return this.setAngle('compare')
    }
    this.angle = options.includes('back') ? 'back' : key && !options.includes('full') ? 'local' : 'front'
    if (lessons[this.point.channel] && !this.all)
      this.angle =
        options.find((v) =>
          [
            'course',
            'surface',
            'branch',
            ...(this.point.channel === 'LU' && !this.classical ? ['wrist'] : []),
          ].includes(v),
        ) || this.angle
    const ref = this.view.model.references.find((r) => options.includes('ref-' + encodeURIComponent(r.name)))
    if (ref && key) {
      this.reference = ref.name
      this.angle = 'anchor'
    }
    const demo = options.find((k) => k === 'moxa' || k === 'needle')
    if (key && demo) return this.showDemo(demo)
    if (key && options.includes('axis') && axisSpec(this.point)) this.angle = 'axis'
    this.scale = scales.findIndex((_, i) => options.includes('scale-' + i))
    if (this.scale >= 0 && key && this.includes(scales[this.scale].a) && this.includes(scales[this.scale].b))
      this.angle = 'measure'
    this.apply()
  }
  releaseCamera() {
    this.demo.close()
    this.wide(false)
    this.lens.close()
    this.originOrgan = this.returnOrgan = null
    this.stop()
    if (this.immersive) this.endStudy(true)
    $('#acu-candidates').hidden = true
    this.caption?.cancel()
    this.view.replayStart = null
    this.angle = 'body'
    if (this.body.meridianCourse || this.body.view === 'meridian-surface') {
      this.body.view = 'full'
      this.body.configure()
    }
  }
  setAngle(angle) {
    if (angle !== 'local' || this.angle !== angle) this.demo.close()
    this.stop()
    this.stopSpin()
    if (['local', 'measure', 'compare', 'route', 'anchor', 'axis', 'indication'].includes(angle))
      this.all = false
    if (['measure', 'route', 'wrist', 'course', 'branch'].includes(angle) && !this.view.showLines) {
      this.view.showLines = true
      $('#acu-lines').setAttribute('aria-pressed', 'true')
    }
    if (!['local', 'indication', 'related', 'relatedZoom'].includes(angle)) this.originOrgan = null
    this.angle = angle
    this.apply()
  }
  toggleFocus(force = false) {
    this.setAngle(!force && this.angle === 'local' ? this.channelAngle() : 'local')
    this.close()
  }
  choose(code, side = this.side, auto = false, site = 0) {
    const p = byCode.get(code)
    if (!p || !this.includes(code)) return
    if (this.relatedView)
      this.originOrgan = this.relatedShown.some((r) => r.point === p) ? this.relatedId : null
    else if (this.point !== p) this.originOrgan = null
    if (this.part && !this.part.entries.includes(p)) this.part = null
    if (!auto) this.stop()
    this.stopSpin()
    $('#search').value = ''
    this.side = side
    this.site = site
    this.point = p
    this.all = false
    this.angle = 'local'
    this.apply()
    if (!this.reading) this.close()
  }
  channelAngle() {
    return ['GV', 'BL', 'SI', 'TE'].includes(this.point.channel) ? 'back' : 'front'
  }
  channel(code) {
    this.part = null
    this.all = code === 'all'
    this.point = this.all ? byCode.get(this.classical ? 'CV22' : 'CV17') : this.groups.get(code).entries[0]
    this.site = 0
    this.setAngle(
      this.all ? 'front' : lessons[code] ? (this.classical ? 'surface' : 'course') : this.channelAngle(),
    )
    this.close()
  }
  advance(step, auto = false) {
    const items = this.items
    const index = items.indexOf(this.point)
    this.choose(items[(index + step + items.length) % items.length].code, this.side, auto)
  }
  cyclePace() {
    this.pace = this.pace === 1 ? 2 : this.pace === 2 ? 0.5 : 1
  }
  clockDisplay(minute, show = true) {
    const slider = $('#acu-time')
    if (slider) {
      slider.value = Math.floor(minute)
      slider.setAttribute('aria-valuetext', clockTime(minute))
      $('.acu-clock output').textContent = clockTime(minute)
    }
    if (this.clockCursor && show) this.clockCursor.value = phaseOfDay(minute)
  }
  showTime(index, play = false, minute = ((3 + 2 * index) * 60) % 1440) {
    this.minute = minute
    this.stop()
    this.timeIndex = index
    const code = order[index],
      group = this.groups.get(code)
    if (group.entries.length) {
      this.part = null
      this.view.showLines = true
      $('#acu-lines').setAttribute('aria-pressed', 'true')
      this.point = group.entries[0]
      this.all = false
      this.site = 0
      this.setAngle('surface')
    } else {
      this.all = true
      this.part = null
      this.setAngle('front')
    }
    if (group.entries.length) {
      this.clockCursor = this.view.model.routes.get(code)?.[1].userData.cursor
    }
    this.clockDisplay(minute)
    if (play) {
      const start = performance.now()
      const tick = () => {
        const t = (minute + ((performance.now() - start) * 120 * this.pace) / 5000) % 1440
        const next = period(t / 60)
        if (index !== next) return this.showTime(next, true, t)
        this.minute = t
        this.clockDisplay(t)
        this.clockTimer = setTimeout(tick, 40)
      }
      tick()
    }
    this.search()
    if (!play) this.close()
  }
  speak() {
    const status = $('#acu-speech')
    const fallback = () => {
      if (status) status.textContent = '本机语音不可用 · 请跟随拼音高亮'
    }
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return fallback()
    const voice = new SpeechSynthesisUtterance(this.point.name)
    voice.lang = 'zh-CN'
    voice.rate = 0.82
    voice.onerror = fallback
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(voice)
    this.speaking = true
  }
  recite() {
    if (this.demo.mode) this.showDemo(null)
    const pause = this.reading
    this.stop()
    if (!pause) {
      this.reading = true
      this.playlist = this.group.entries
      this.timer = setInterval(() => {
        if (this.point === this.playlist.at(-1)) {
          this.stop()
          return this.render('study')
        }
        this.advance(1, true)
        this.speak()
      }, 2900)
      this.choose(this.playlist[0].code, this.side, true)
      this.speak()
    } else this.render('study')
  }
  stepCourse(index, playing, progress = 0) {
    clearTimeout(this.stepTimer)
    this.stepTimer = null
    this.segment = index
    this.apply()
    this.stepDuration = 3800 / this.pace
    this.stepStart = performance.now() - this.stepDuration * progress
    this.stepProgress = progress
    this.body.acuTime.value = progress
    if (playing) {
      this.stepTimer = setTimeout(
        () => {
          if (this.segment + 1 < this.view.stopCount) this.stepCourse(this.segment + 1, true)
          else this.pauseCourse()
        },
        this.stepDuration * (1 - progress),
      )
    } else this.view.animating = false
    this.renderStep()
  }
  pauseCourse(render = true) {
    if (this.stepTimer)
      this.stepProgress = Math.min(
        0.999,
        Math.max(0, (performance.now() - this.stepStart) / this.stepDuration),
      )
    clearTimeout(this.stepTimer)
    this.stepTimer = null
    this.view.animating = false
    if (render) this.renderStep()
  }
  renderStep() {
    const bar = $('#acu-steps')
    bar.hidden = this.segment == null
    if (bar.hidden) return
    const code = this.point.channel
    const [a, b] = this.view.course.labels
    const last = this.segment + 1 === this.view.stopCount && this.stepProgress >= 0.99
    const text =
      this.route?.origin ||
      this.route?.quote ||
      this.route?.note ||
      (this.angle === 'branch' ? branchReadings[code] || lessons[code].detail : lessons[code].quote)
    const source = this.route
      ? this.route.origin
        ? '《灵枢·经脉》'
        : this.route.quote
          ? '《难经·二十八难》'
          : '循行释读'
      : this.angle === 'branch'
        ? branchReadings[code]
          ? '《针灸大成》'
          : '支脉释读'
        : ['GV', 'CV'].includes(code)
          ? '《难经·二十八难》'
          : '《灵枢·经脉》'
    bar.innerHTML = `<strong>${this.route?.name || this.group.name}　<output>${this.segment + 1} / ${this.view.stopCount}</output>　${a[1]} → ${b[1]}</strong>
      <small>${source} ${text}</small>
      <input type="range" min="0" max="${this.view.stopCount - 1}" step="1" value="${this.segment}" aria-label="循行段落">
      <div class="acu-chips"><button data-play="-1" ${this.segment ? '' : 'disabled'}>上一段</button>
      <button data-play="${this.stepTimer ? 'pause' : last ? 'restart' : '0'}">${this.stepTimer ? '暂停' : last ? '重播' : '播放'}</button>
      <button data-play="1" ${this.segment + 1 === this.view.stopCount ? 'disabled' : ''}>下一段</button><button data-play="rate">${this.pace}×</button><button data-play="end">总览</button></div>`
  }
  interrupt() {
    if (this.segment != null) this.pauseCourse()
    else this.stop()
  }
  stop() {
    clearTimeout(this.stepTimer)
    this.stepTimer = null
    this.segment = null
    $('#acu-steps').hidden = true
    if (this.clockCursor) {
      this.clockCursor.value = -1
      this.clockCursor = null
    }
    if (this.clockTimer) {
      clearTimeout(this.clockTimer)
      this.clockTimer = null
      const button = $('#list [data-act=clock]')
      if (button) button.textContent = '播放'
    }
    if (this.speaking) window.speechSynthesis?.cancel()
    this.speaking = false
    this.reading = false
    if (!this.timer) return
    clearInterval(this.timer)
    this.timer = null
    if (!this.immersive) this.playlist = null
    const b = $('#acu-tour')
    if (b) b.innerHTML = ic('Play', 13) + '巡览'
    this.studyBar()
  }
  tour() {
    if (this.demo.mode) this.showDemo(null)
    if (this.quiz) return
    if (this.timer) return this.stop()
    this.playlist = this.items
    this.timer = setInterval(() => this.advance(1, true), 3600)
    if (this.immersive) this.studyBar()
    else this.choose(this.point.code, this.side, true, this.site)
  }
  search() {
    let term = norm($('#search').value)
      .replace(/^sj(?=\d)/, 'te')
      .replace(/^du(?=\d)/, 'gv')
      .replace(/^ren(?=\d)/, 'cv')
    if (this.classical) term = term.replace('脏俞', '藏俞').replace('腑俞', '府俞')
    const list = $('#list')
    document
      .querySelectorAll('#acu-nav button')
      .forEach((b) => b.setAttribute('aria-pressed', !term && b.dataset.section === this.tab))
    if (term) {
      list.scrollTop = 0
      const terms = (p) => [p.code, p.name, p.pinyin, ...(p.aliases || [])].map(norm)
      const matches = new Map(this.catalogue.map((p) => [p, indicationMatch(p, term, this.body.female)]))
      const hits = this.catalogue.filter(
        (p) =>
          [
            ...terms(p),
            groups.get(p.channel).name,
            p.region,
            ...(this.classical
              ? [historicalNames[p.code] || '', ...classic.mentions.get(p.code).map((g) => g.name)]
              : []),
            ...(categories[p.code] || []),
          ].some((k) => k.includes(term)) || matches.get(p),
      )
      const rank = (p) =>
        terms(p).includes(term)
          ? 10
          : terms(p).some((k) => k.startsWith(term))
            ? 6
            : matches.get(p)?.rank || 0
      hits.sort((a, b) => rank(b) - rank(a))
      const readings = sets.flatMap(([name, codes], i) => {
        if (i < readingStart || !(name.includes(term) || '消渴'.includes(term))) return []
        const complete = codes.split(' ').every((c) => this.includes(c))
        return [
          `<button class="acu-option" ${complete ? 'data-set' : 'data-complete'}="${i}">${name}<small>文献对读${complete ? '' : ' · 切至 419'} ›</small></button>`,
        ]
      })
      list.innerHTML =
        readings.join('') +
          hits
            .map((p) => {
              const t = matches.get(p)
              if (!t || terms(p).includes(term)) return pointRow(p, p === this.point)
              return `<button data-acu-point="${p.code}" data-symptom="${t.key}" aria-pressed="${p === this.point}"><b>${p.code}</b><span>${p.name}</span><small>${t.term} › ${t.label}</small></button>`
            })
            .join('') || '<p class="empty">没有匹配的穴位<br><button id="clear">清除搜索</button></p>'
    } else if (this.tab === 'classic') list.innerHTML = this.passageList()
    else if (this.tab === 'study') list.innerHTML = this.studyMenu()
    else if (this.tab !== 'main') {
      const extra = this.tab === 'extra'
      list.innerHTML =
        `<h3 class="acu-sub">${extra ? '奇经八脉' : '十五络脉'} · 循行示意</h3>` +
        (extra ? extraordinary : collaterals)
          .map(
            (r) =>
              `<button class="acu-option" data-route="${r.key}" aria-pressed="${r === this.route}">${r.name}<small>${extra ? r.points.length + ' 个参照' : byCode.get(r.points[0]).name}</small></button>`,
          )
          .join('')
    } else {
      const item = (code, title, n, color, pressed) =>
        `<button data-channel="${code}" aria-pressed="${pressed}" style="--c:${color}"><i></i><span>${title}</span><small>${n}</small></button>`
      list.innerHTML =
        item('all', this.classical ? '对照穴名' : '全部经络', this.catalogue.length, '#4ae5d5', this.all) +
        [...this.groups.values()]
          .filter((g) => g.entries.length)
          .map((g) => item(g.code, g.name, g.entries.length, g.color, !this.all && this.group === g))
          .join('')
    }
  }
  frame() {
    const body = this.body
    body.frame()
    if (this.demo.pose) return this.demo.frame()
    if (this.angle === 'local' || this.angle === 'anchor' || this.angle === 'axis') {
      this.view.locate()
      if (this.quiz && !this.quiz.result) {
        body.desired *= 1.45
        body.target.y += (Math.random() - 0.5) * body.desired * 0.32
        body.target.x += (Math.random() - 0.5) * body.desired * 0.24
      }
    }
    if (this.angle === 'wrist') this.view.wrist()
    if (this.angle === 'passage') {
      if (this.part.entries.length === 1) this.view.locate()
      if (this.part.id === 'head' || this.part.id === 'eye') {
        body.manual = true
        if (this.part.id === 'head') body.targetRotation.y = 1.32
        else body.targetRotation.x = -this.side * 1.09
      }
    }
    if (this.angle === 'back') {
      body.targetRotation.x = Math.PI
      body.manual = true
    }
  }
  apply() {
    this.lens.close()
    this.caption?.cancel()
    $('#acu-candidates').hidden = true
    this.view.replayStart = null
    if (this.angle === 'wrist') this.point = byCode.get('LU7')
    if (this.angle === 'course') this.point = this.group.entries[0]
    if (this.all) this.point = byCode.get(this.angle === 'back' ? 'BL23' : this.classical ? 'CV22' : 'CV17')
    const body = this.body
    const internal = this.relatedView || ['course', 'branch', 'indication'].includes(this.angle)
    const reconfigure = body.located || body.view === 'face' || body.meridianCourse || internal
    body.courseOrgans = lessons[this.point.channel]?.organs || []
    body.view = internal
      ? 'meridian-course'
      : this.inLesson && !['wrist', 'anchor', 'axis'].includes(this.angle)
        ? 'meridian-surface'
        : 'full'
    this.filter()
    if (reconfigure) body.configure()
    this.frame()
    this.render()
    this.refresh()
  }
  showPane(name) {
    this.pane = name
    for (const b of document.querySelectorAll('#acu-index [data-pane]')) {
      b.setAttribute('aria-pressed', b.dataset.pane === name)
      $('#acu-' + b.dataset.pane).hidden = b.dataset.pane !== name
    }
    this.centerEntry()
  }
  render(
    pane = this.reading || ['measure', 'anchor', 'axis'].includes(this.angle)
      ? 'study'
      : this.angle === 'local'
        ? 'guide'
        : 'directory',
  ) {
    const p = this.point,
      c = this.group
    const target = this.indication
    const options = this.all ? [] : indicationOptions(p, this.body.state.sex === 'female')
    const back = $('#acu-return')
    back.hidden = !target && !this.relatedView && !(this.originOrgan && this.angle === 'local')
    if (this.relatedView)
      back.textContent =
        this.angle === 'relatedZoom' ? '← 全身穴位分布' : '← 返回' + lookup[this.relatedId].name + '解剖'
    else if (this.originOrgan) back.textContent = '← ' + lookup[this.originOrgan].name + '关联穴位'
    if (target) back.textContent = `← 返回${p.name}${target.items.length === 1 ? '　·　' + target.label : ''}`
    const local = this.angle === 'local'
    const action = local ? '返回全身' : '定位穴位'
    const view =
      (this.relatedView &&
        'related-' +
          this.relatedId +
          (this.relatedFilter ? '/group-' + this.relatedFilter : '') +
          (this.angle === 'relatedZoom' ? '/zoom' : '')) ||
      (target && 'indication-' + target.key) ||
      this.route?.key ||
      (this.comparison
        ? this.bundle.id
        : this.angle === 'measure'
          ? 'scale-' + this.scale
          : this.angle === 'anchor'
            ? 'ref-' + encodeURIComponent(this.reference)
            : this.inLesson
              ? this.angle
              : this.angle === 'back'
                ? 'back'
                : !local && !this.all
                  ? 'full'
                  : '')
    const hash =
      '#body/meridians/' +
      (this.all ? 'all' : p.code) +
      (this.classical ? '/365' : '') +
      (this.part ? '/part-' + this.part.id : '') +
      (view ? '/' + view : '') +
      (this.demo.mode ? '/' + this.demo.mode : '') +
      (this.site ? '/site-' + (this.site + 1) : '') +
      (!this.all && this.sided && this.side < 0 ? '/right' : '') +
      (this.body.state.bronze ? '/bronze' : '') +
      (this.body.female ? '/female' : '')
    if (location.hash !== hash && !this.quiz) {
      try {
        history.replaceState(null, '', hash)
      } catch (e) {
        if (e.name !== 'SecurityError' || location.protocol !== 'file:') throw e
      }
    }
    this.studyBar()
    this.search()
    $('#acu-course').hidden =
      this.relatedView ||
      !!this.visiblePassage ||
      this.all ||
      c.code === 'EX' ||
      !!this.route ||
      !!this.comparison ||
      ['measure', 'anchor', 'axis', 'indication'].includes(this.angle)
    const branch = $('#acu-course button:last-child')
    branch.dataset.course = c.code === 'LU' && !this.classical ? 'wrist' : 'branch'
    branch.textContent = c.code === 'LU' ? '腕后支脉' : '支脉走向'
    for (const b of document.querySelectorAll('[data-course]'))
      b.setAttribute('aria-pressed', this.angle === b.dataset.course)
    $('#list :is([data-channel],[data-passage])[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
    for (const b of document.querySelectorAll('[data-acu-view]'))
      b.setAttribute('aria-pressed', this.angle === b.dataset.acuView)
    for (const b of document.querySelectorAll('[data-body-view]'))
      b.setAttribute(
        'aria-pressed',
        !this.inLesson && (local ? 'local' : this.body.view) === b.dataset.bodyView,
      )
    for (const b of document.querySelectorAll('[data-sex]'))
      b.setAttribute('aria-pressed', this.body.state.sex === b.dataset.sex)
    $('#acu-info').style.setProperty('--c', c.color)
    const sides = this.sided
      ? `<div><button data-side="1" aria-pressed="${this.side === 1}">左侧</button><button data-side="-1" aria-pressed="${this.side === -1}">右侧</button></div>`
      : ''
    const course = this.angle === 'course',
      lesson = lessons[c.code]
    const overview = this.classical && this.all
    const reading = !!this.visiblePassage
    const title = this.route?.name || (this.comparison ? this.bundle.title : this.directory.name)
    const readingName = historicalNames[p.code]
    const provenance = this.classical
      ? `<div class="acu-sources">《气穴论》${readingName ? ' · ' + readingName : ''}<div class="acu-chips">${classic.mentions
          .get(p.code)
          .map((part) => `<button data-passage="${part.id}">${part.name}</button>`)
          .join('')}</div></div>`
      : ''
    const contextButton =
      !this.all && ['surface', 'local', 'course'].includes(this.angle) && c.code !== 'EX'
        ? `<button data-act="context" aria-pressed="${!!this.view.background}" title="淡显其他经线，可直接点选切换">其他经线</button>`
        : ''
    const compareCount = this.savedCodes('compare').length
    const kind = this.route
      ? this.route.quote
        ? '奇经八脉'
        : '十五络脉'
      : course
        ? '体内循行'
        : this.angle === 'wrist'
          ? '腕后支脉'
          : '支脉走向'
    const primary = lesson?.organs[0]
    const organButton = course
      ? `<button ${primary === 'lung' ? 'id="acu-lung"' : ''} data-organ="${primary}" class="primary">${ic('Scan', 16)}${primary === 'lung' ? '肺部' : lookup[primary].name}解剖</button>`
      : ''
    const meta = [...(p.aliases || []), ...(categories[p.code] || [])]
    const locator = `<button id="acu-locate" class="primary">${ic(local ? 'PersonStanding' : 'Focus', 16)}${this.hasRouteIntro ? '定位' + p.name : action}</button>`
    const actions = `<div class="acu-actions">${sides}${organButton || locator}</div>`
    $('#acu-info').innerHTML = target
      ? `<div class="heading"><h2>${p.name}<small>${p.code}</small></h2></div>
     <div class="acu-meta"><b>${c.name}</b>${p.region}</div>
     <div class="acu-current"><small>主治对照</small><strong>${target.items.length ? target.label : '未选择区域'}</strong>
       <span>${target.items.length === 1 ? target.items[0].term : target.items.map((t) => t.label).join('、') || '勾选下方区域查看'}</span></div>
     <button data-act="leave" class="acu-back">← 返回${p.name}定位</button>`
      : overview || reading
        ? `<div class="heading"><h2>${reading ? title : '内经对读'}<small>${reading ? this.part.count : 365} 处</small></h2></div>
       <div class="acu-meta"><b>《素问·气穴论》</b>${reading ? '篇内分组' : '第五十八篇'}</div>
       <p>${reading ? this.part.note : '“气穴三百六十五，以应一岁。” 依宋代《新校正》，正文 360 处连同篇首合计 365 处。左右分计，重复记载共用一个标记。'}</p>
       <div class="acu-chips">${reading ? '<button data-act="all-classic">返回全篇</button>' : ''}
       ${this.part === classic.passages.at(-1) ? '' : `<button data-act="next-passage">${reading ? '下一组' : '从篇首读'} ›</button>`}</div>`
        : this.comparison
          ? `<div class="heading"><h2>${title}</h2></div><p>${this.bundle.note}</p>
    ${
      this.bundle.reference
        ? `<div class="acu-reading-link"><a class="acu-source-link" href="${this.bundle.reference[1]}" target="_blank" rel="noopener noreferrer">${this.bundle.reference[0]} ↗</a><p>仅作文献对读，不作诊疗建议。</p><div class="acu-chips">${sets
            .slice(readingStart)
            .map(
              ([name], i) =>
                `<button data-set="${readingStart + i}" aria-pressed="${this.bundle.title === name}">${name.split(' · ')[0]}</button>`,
            )
            .join('')}</div></div>`
        : ''
    }
    <div class="acu-chips">${this.comparison.map((k) => `<button data-acu-point="${k}">${byCode.get(k).name}</button>`).join('')}<button data-act="leave">结束对照</button></div>`
          : this.hasRouteIntro
            ? `<div class="heading"><h2>${title}<small>${this.route ? '' : c.code}</small></h2></div>
      <div class="acu-meta"><b>${kind}</b>${this.route?.origin ? '体表投影示意' : '传统循行示意'}</div>
      <p>${this.route?.note || (course ? lesson.note : lesson.detail)}</p>
      ${this.route?.origin ? passageFor(c, lesson, this.route) : ''}
      <div class="acu-chips"><button data-act="steps">▷ 分段循行</button>${contextButton}</div>
      <div class="acu-key"><i class="${this.angle === 'wrist' ? '' : 'dashed'}"></i>${kind}${this.route ? '' : '<i></i>体表主干'}</div>${actions}`
            : `<div class="heading"><h2>${p.name}<small>${p.code}</small></h2>
       <div class="switch"><button data-step="-1" class="icon" aria-label="上一穴">${ic('ChevronLeft', 17)}</button><button data-step="1" class="icon" aria-label="下一穴">${ic('ChevronRight', 17)}</button></div></div>
      <div class="acu-meta"><b>${c.name}</b>${p.region} · ${p.pinyin}</div>
      <p>${p.location}${p.projection ? '<strong class="acu-warning">模型仅作体表投影</strong>' : ''}</p>
      ${siteChoices(p, this.site, this.side)}
      ${provenance}
      ${options.length ? `<button class="acu-summary" data-indication="all"><b>主治</b><span>${options[0].term}</span>查看 ${options.length} 处 ›</button>` : ''}
      ${actions}
      ${this.all ? '' : demoButtons(p, this.demo.mode)}
      <div class="acu-chips acu-tools">${contextButton}
      <button data-act="learned" aria-pressed="${this.learned.has(p.code)}">${this.learned.has(p.code) ? '已学' : '标为已学'}</button>
      <button data-act="stars" aria-pressed="${this.stars.has(p.code)}">${this.stars.has(p.code) ? '已收藏' : '收藏'}</button>
      <button data-act="add" aria-pressed="${this.compare.has(p.code)}">${this.compare.has(p.code) ? '移出对照' : '+ 对照'}</button>
      ${compareCount ? `<button data-act="compare">查看 ${compareCount} 穴</button>` : ''}</div>`
    $('#acu-info').insertAdjacentHTML('beforeend', this.channelLinks())
    const panel = $('#acu-index')
    panel.style.setProperty('--c', c.color)
    const entries =
      (this.comparison || this.route?.points)?.map((k) => byCode.get(k)) || this.directory.entries
    panel.innerHTML = `<div class="heading acu-tabbar">
      <div role="group" aria-label="穴位资料">
      <button data-pane="guide" aria-controls="acu-guide">取穴</button>
      <button data-pane="indications" aria-controls="acu-indications" ${this.all ? 'hidden' : ''}>主治</button>
      <button data-pane="directory" aria-controls="acu-directory">目录</button>
      <button data-pane="study" aria-controls="acu-study">参照</button></div>
      <button id="acu-tour">${this.timer ? ic('Pause', 13) + '暂停' : ic('Play', 13) + '巡览'}</button></div>
      <div id="acu-guide" tabindex="0" aria-label="${p.name}定位资料"><div class="acu-chips lens-launch"><button data-lab-point>局部剖面</button><button data-act="lens">${ic('ZoomIn', 14)} 局部放大</button>${axisSpec(p) ? '<button data-act="axis">体表标线</button>' : ''}</div>${guideContent(this.directory, p)}
      ${meta.length ? `<p>别名与分类 · ${meta.join(' · ')}</p>` : ''}<p>${sourceFor(p)}</p></div>
      ${indicationPanel(p, options, target)}
      <div id="acu-directory"><h2>${title}</h2>
       ${overview ? `<p>本图对照 ${classic.entries.length} 个今名，合 ${classic.sites} 个不同位置。篇首一处待考，未加标记。</p>` : this.route || this.comparison || this.part ? '' : `<p>${c.route}</p>`}
       <div class="acu-count">${this.classical ? '对照今名' : this.route ? '参照穴位' : this.comparison ? '组合穴位' : '穴位目录'} · ${entries.length} 个<span>点击定位</span></div>
       <div id="acu-points">${entries.map((q) => pointRow(q, q === p, this.classical)).join('')}</div></div>
      <div id="acu-study">${this.studyContent()}</div>
      <small class="acu-note">${this.storageWarning ? '浏览器限制存储，记录仅在本次有效。' : ''}传统循行及体表标记仅供教学，不用于临床定位或诊疗。</small>`
    if (this.relatedView) {
      const name = lookup[this.relatedId].name
      const quoteChannels = Object.keys(lessons).filter(
        (k) => lessons[k].organs.includes(this.relatedId) && this.groups.get(k)?.entries.length,
      )
      $('#acu-info').innerHTML =
        `<div class="heading"><h2>${name}关联穴位<small>${this.relatedShown.length} 条</small></h2></div>
      <p>按主治选录中的解剖对照列出。穴点仅标在体表，连线不表示器官通路。</p>
      <div class="acu-chips"><button data-act="zoom-organ">${this.angle === 'relatedZoom' ? '看全身分布' : '放大' + name}</button><button data-act="back-organ">返回</button></div>
      ${quoteChannels.length ? `<h3 class="rel-title">传统循行参照</h3><div class="acu-chips">${quoteChannels.map((k) => `<button data-rel-course="${k}">${groups.get(k).name.replace(/^[手足]../, '')}</button>`).join('')}</div>` : ''}`
      panel.innerHTML = `<div class="acu-chips"><button data-relation="" aria-pressed="${!this.relatedFilter}">全部</button>${this.relatedChannels.map((k) => `<button data-relation="${k}" aria-pressed="${k === this.relatedFilter}">${k === 'EX' ? '奇穴' : groups.get(k).name.replace(/^([手足]..)/, '')}</button>`).join('')}</div>
      <div class="rel-list">${this.relatedShown.map(({ point: q, topic }) => `<button data-acu-point="${q.code}"><strong>${q.name} <small>${q.code}</small></strong><span>${topic.term}</span></button>`).join('')}</div><small class="acu-note">点选穴名查看定位。仅作解剖对照，不表示疗效。</small>`
      $('#mobile-info span').textContent = name + '关联穴位 · ' + this.relatedShown.length
      $('#mobile-view').textContent = '定位穴位'
      this.pane = 'directory'
      return
    }
    this.showPane(target ? 'indications' : pane)
    if (this.reading) $('#acu-study .acu-verse [aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
    $('#mobile-info span').textContent =
      overview || reading
        ? title + ' · ' + (reading ? this.part.count : 365) + ' 处'
        : this.hasRouteIntro
          ? title + ' · ' + kind
          : this.comparison
            ? title
            : p.name + ' · ' + p.code
    if (target) $('#mobile-info span').textContent = p.name + ' · 主治 ' + target.items.length + ' 处'
    $('#mobile-view').textContent = action
  }
  centerEntry() {
    const scroll = $('#acu-points')
    const item = scroll?.querySelector('[aria-pressed=true]')
    if (item && scroll.clientHeight)
      scroll.scrollTop = item.offsetTop - (scroll.clientHeight - item.offsetHeight) / 2
  }
}
