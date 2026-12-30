import { searchDialog } from './search'
import { decodeScene, sceneDialog } from './scenes'
import { TeachingLab } from './lab'
import { organEntries } from './meridians'
import './style.css'
import { streamDetails, standalone } from './progressive'
import { meshBytes } from './asset'
import { PulmonaryPlexus } from './pulmonary'
import { OrganBeds } from './organ-beds'
import { Capillaries } from './capillaries'
import { perfusion } from './perfusion'
import { SupplyPanel } from './supply-panel'
import * as T from 'three'
import { loadHeart } from './heart'
import { cardiacCycle, heartRate, phaseAt } from './cardiac-cycle'
import { layerNames, presets, outerLayers, defaultLayers, layerFor, matchPreset, xrayLayers } from './layers'
import { loadGeometry } from './atlas'
import { loadMuscle } from './muscle'
import { buildStudy, destroyStudy, catalogue, thumb } from './studies'
import { loadAssembly } from './assembled'
import { motions, breathing, gastricStrength, contractionAt } from './organ-motion'
import { bones, byBone, matchesBone } from './bones'
import { BoneView } from './bone-view'
import { Body } from './body'
import { buildWindow, windowView } from './study-window'
import { sexFor } from './female'
import { Meridians } from './meridians'
import { Micro } from './micro'
import { previews } from './previews'
import { groups, lookup } from './data'
import { buildUI, ic, $ } from './ui'

buildUI()
const stage = $('#stage'),
  canvas = $('#main3d'),
  studyLoading = $('#study-loading'),
  main = $('main')
const all = (s) => Array.from(document.querySelectorAll(s))
const on = (id, fn) => $(id).addEventListener('click', fn)
const mobile = () => matchMedia('(max-width: 850px)').matches
let mode = 0,
  chosen = ['heart', 'total', 'red'],
  focus = false,
  playing = true,
  speed = 1,
  rotating = false,
  tags = true
let engine, body, micro, pics, renderer, meridians, supply, capillaries
let studyReady, lab, streaming
let displayedId,
  displayedSex,
  resizePending = false
let pointDirectory = false
let t = 0,
  last = performance.now(),
  notice,
  ready = false
const current = () => lookup[chosen[mode]]
const entries = () => groups[mode].filter((o) => !sexFor(o.id) || sexFor(o.id) === body.state.sex)
const wholeSystem = (id) => Object.hasOwn(outerLayers, id)
const hiddenInBody = (o) =>
  !body.state.layers[layerFor(o.id)] || o.parts.every((k) => body.state.hidden.has(k))
const bodyMode = () => mode === 0 && !focus
const hasMeridians = () => bodyMode() && body.state.layers.meridians > 0
const inspectingPoints = () => hasMeridians() && pointDirectory

function updateDirectory() {
  for (const b of all('[data-bronze]')) b.setAttribute('aria-pressed', String(body.state.bronze))
  const active = hasMeridians()
  const inspect = inspectingPoints()
  const changed = main.classList.contains('inspecting-points') !== inspect
  main.classList.toggle('has-meridians', active)
  main.classList.toggle('inspecting-points', inspect)
  if (active) {
    meridians ??= new Meridians(
      body,
      invalidate,
      hideDrawers,
      stopSpin,
      (id) => {
        hideDrawers()
        setBronze(false)
        setXray('organs')
        pointDirectory = false
        choose(id)
      },
      (preset) => {
        applyPreset(preset)
        showLayerMenu(false)
        hideDrawers()
      },
    )
    if (!inspect) {
      meridians.lens.close()
      meridians.demo.close()
      meridians.wide(false)
    }
    meridians.attach()
  } else meridians?.detach()
  // The catalogue switch also opens the layer when its opacity is zero.
  const swap = $('#change-catalogue')
  swap.hidden = !bodyMode()
  swap.innerHTML = ic(inspect ? 'Heart' : 'Waypoints', 14) + (inspect ? '器官' : '经络')
  swap.setAttribute('aria-label', inspect ? '切换到器官目录' : '切换到经络目录')
  $('#cat-title').textContent = inspect ? '经络目录' : ['器官目录', '循环路线', '血液成分'][mode]
  $('#cat-icon').innerHTML = ic(inspect ? 'Waypoints' : ['Layers3', 'HeartPulse', 'Microscope'][mode], 20)
  $('#find').hidden = mode !== 0
  const hint = inspect ? '穴名、拼音、编号或主治' : '搜索器官、骨骼或系统'
  $('#search').placeholder = inspect ? '穴名或主治' : hint
  $('#search').setAttribute('aria-label', hint)
  if (changed) {
    $('#search').value = ''
    $('#list').scrollTop = 0
    canvas.style.cursor = ''
    if (!inspect) list()
  }
}
function inBodyAddress() {
  const [, key] = location.hash.slice(1).split('/')
  return location.hash.startsWith('#body/') && groups[0].some((o) => o.id === key) ? key : null
}
function toast(msg) {
  clearTimeout(notice)
  $('#toast').textContent = msg
  $('#toast').classList.add('shown')
  notice = setTimeout(() => $('#toast').classList.remove('shown'), 2000)
}
function setPlay() {
  capillaries?.syncPlay()
  const enabled = body.state.flow
  $('#flow').setAttribute('aria-checked', String(enabled))
  $('#sim').classList.toggle('off', !enabled)
  for (const id of ['#play', '#mobile-play']) {
    $(id).innerHTML = ic(playing && enabled ? 'Pause' : 'Play', 17)
    $(id).setAttribute('aria-label', playing && enabled ? '暂停' : '播放')
  }
  all('[data-rate]').forEach((b) => b.classList.toggle('sel', +b.dataset.rate === speed))
  $('#mobile-play').disabled = false
  invalidate()
}
function togglePlay() {
  if (!body.state.flow) {
    body.state.flow = true
    playing = true
  } else playing = !playing
  setPlay()
}
function illustration(o, large, detail, section = false) {
  const face = bodyMode() && body.view === 'face' && o.id === 'skin'
  if (
    face ||
    (body.female &&
      wholeSystem(o.id) &&
      (!detail || ['skeleton', 'muscle', 'muscleBack'].includes(detail[0])))
  )
    return pics.bodyLayer(body, o.id, large, face, detail?.[0] === 'muscleBack')
  const pair = windowView(o.id, detail ? tabIndex : 0)
  const tab = pair
    ? detail && split === 100 && o.id !== 'trachea' ? 1 - pair.outer : pair.outer
    : detail ? tabIndex : 0
  return thumb(o.id, tab) || pics.render(o, large, section)
}
function list() {
  if (inspectingPoints()) return meridians?.search()
  const root = $('#list')
  const term = $('#search').value.trim().toLowerCase()
  const rows = entries().filter((o) =>
    (o.name + o.en + o.system + (o.alias || '')).toLowerCase().includes(term),
  )
  root.innerHTML =
    rows
      .map((o) => {
        const hide = !mode && hiddenInBody(o)
        const label = o.alias ? `${o.name}（${o.alias}）` : o.name
        return `<div class="row ${hide ? 'hidden-item' : ''}" data-key="${o.id}">
      <button class="select" data-select="${o.id}"><img id="thumb-${o.id}" alt=""><span>${label}<small>${mode === 1 ? o.en : o.system}</small></span></button>
      ${!mode ? '<button class="icon eye" data-eye="' + o.id + '" aria-label="' + (hide ? '显示' : '隐藏') + o.name + '">' + ic(hide ? 'EyeOff' : 'Eye', 17) + '</button>' : ''}
    </div>`
      })
      .join('') || '<p class="empty">没有匹配的器官<br><button id="clear">清除搜索</button></p>'
  if (mode === 0 && term) {
    const hits = bones.filter((bone) => matchesBone(bone, term))
    if (hits.length && !rows.length) root.replaceChildren()
    for (const bone of hits) {
      const result = document.createElement('button')
      result.className = 'bone-result'
      result.dataset.bone = bone.name
      result.innerHTML = ic('Bone', 16) + bone.name + '<small>' + (bone.level || bone.group) + '</small>'
      root.append(result)
    }
  }
  for (const o of rows) {
    const img = $('#thumb-' + o.id)
    img.src = illustration(o, false)
  }
  highlight(false)
}
function highlight(scroll = true) {
  const item = current()
  for (const row of all('.row')) {
    const hit = row.dataset.key === item.id
    row.classList.toggle('selected', hit)
    row.querySelector('.select').setAttribute('aria-pressed', String(hit))
    const o = lookup[row.dataset.key]
    const hidden = !mode && hiddenInBody(o)
    const eye = row.querySelector('.eye')
    if (eye && row.classList.contains('hidden-item') !== hidden) {
      row.classList.toggle('hidden-item', hidden)
      eye.innerHTML = ic(hidden ? 'EyeOff' : 'Eye', 17)
      eye.setAttribute('aria-label', (hidden ? '显示' : '隐藏') + o.name)
    }
    if (hit && scroll) row.scrollIntoView({ block: 'nearest' })
  }
}
function lesson() {
  if (!mode) {
    $('#lesson').innerHTML = ''
    return
  }
  const routes = [
    ['左心室', '主动脉', '全身毛细血管', '腔静脉', '右心房'],
    ['右心室', '肺动脉', '肺毛细血管', '肺静脉', '左心房'],
  ]
  if (mode === 1) {
    const cycle = chosen[1]
    $('#lesson').innerHTML =
      `<h3>循环路径</h3>` +
      routes
        .map((steps, i) => {
          if ((i === 0 && cycle === 'pulm') || (i === 1 && cycle === 'body')) return ''
          return (
            '<div class="route route' +
            i +
            '"><b>' +
            (i ? '肺循环' : '体循环') +
            '</b><ol>' +
            steps
              .map(
                (label, n) =>
                  '<li class="' +
                  (n === 2 ? 'exchange' : (i === 0) === n < 2 ? 'oxy' : 'low') +
                  '">' +
                  label +
                  '</li>',
              )
              .join('') +
            '</ol></div>'
          )
        })
        .join('')
  } else {
    $('#lesson').innerHTML =
      '<h3>观察提示</h3><p>血浆携带着血细胞和血小板流动。点击流动中的成分，或从上方选择，再单独观察它的形态。</p><p>为方便辨认，放大了细胞间距，成分数量不代表实际比例。</p><button id="to-body">' +
      ic('ArrowLeft', 16) +
      ' 返回人体解剖</button>'
  }
}
const cardiacStudy = () => mode === 0 && focus && chosen[0] === 'heart'
let tabIndex = 0,
  activeId,
  sequence = 0
const isStudy = () => mode === 0 && focus
const revealView = () => isStudy() && windowView(chosen[0], tabIndex)
const studyView = () => (isStudy() ? catalogue[chosen[0]]?.[tabIndex] : null)
let reveal = null, split = 0
function setSplit(value) {
  split = T.MathUtils.clamp(Math.round(value), 0, 100)
  const range = $('#study-split')
  range.value = split
  range.style.setProperty('--split', split + '%')
  range.setAttribute('aria-valuetext', split ? '内部 ' + split + '%' : '完整外观')
  const divider = $('#study-divider')
  divider.hidden = !reveal || split === 0 || split === 100
  divider.style.left = split + '%'
  invalidate()
}
function moveSplit(value) {
  if (!reveal) return
  const end = split === 100
  setSplit(value)
  // Only update the illustration and address on a change of endpoint.
  if (end !== (split === 100) || !$('#inspect-landmark').hidden) info()
}
function bindSplit() {
  const input = $('#study-split')
  input.oninput = () => moveSplit(+input.value)
  const divider = $('#study-divider')
  divider.onpointerdown = (e) => divider.setPointerCapture(e.pointerId)
  divider.onpointermove = (e) => {
    if (!divider.hasPointerCapture(e.pointerId)) return
    const rect = canvas.getBoundingClientRect()
    moveSplit(100 * (e.clientX - rect.left) / rect.width)
  }
}
let motion, boneView
let specimen = false
function route() {
  const [id, view] = location.hash.slice(1).split('/')
  if (id === 'cutaway' || id === 'heart') return ['heart', id === 'cutaway' ? 'open' : 'heart']
  if (Object.hasOwn(catalogue, id))
    return [
      id,
      Math.max(
        0,
        catalogue[id].findIndex((v) => v[0] === view),
      ),
    ]
}
async function loadStudy() {
  const view = studyView()?.[0]
  if (view !== 'ribs' && (view !== 'skull' || body.female)) specimen = false
  const request = ++sequence
  if (
    view &&
    body.study?.name === view &&
    body.study.userData.subject === chosen[0] &&
    body.study.userData.sex === body.state.sex &&
    body.study.userData.specimen === specimen
  )
    return
  reveal?.dispose()
  reveal = null
  destroyStudy(body.study)
  body.study = null
  const heart = body.hearts[body.heartView]
  const waitForHeart = cardiacStudy() && (!heart || !!heart.refine)
  const id = chosen[0]
  studyLoading.hidden = !view && !waitForHeart
  if (studyLoading.hidden) return
  // Keep the last composited frame only when it belongs to this selection.
  if (waitForHeart || displayedId !== chosen[0] || displayedSex !== body.state.sex) canvas.hidden = true
  studyLoading.textContent = '正在载入精细模型'
  try {
    if (waitForHeart) {
      const loaded = await (body.heartView === 'open' ? streaming.cutaway() : streaming.refineHeart())
      if (request !== sequence) return
      if (!loaded) throw new Error('Heart study unavailable')
    } else {
      if (view.startsWith('muscle')) {
        if ((await streaming.refineMuscle()) === false) throw new Error('Muscle study unavailable')
        if (request !== sequence) return
      }
      const mesh = await buildStudy(view, body.muscle.study, body.geometry, body.female, body.chest, specimen)
      if (request !== sequence) {
        destroyStudy(mesh)
        return
      }
      mesh.userData.subject = id
      mesh.userData.specimen = specimen
      mesh.userData.sex = body.state.sex
      body.bounds(chosen[0]).getCenter(mesh.position)
      mesh.updateMatrix()
      if (revealView()) {
        let section
        try {
          section = await buildWindow(body, id, mesh)
        } catch (error) {
          destroyStudy(mesh)
          throw error
        }
        if (request !== sequence) {
          section.dispose()
          destroyStudy(mesh)
          return
        }
        reveal = section
        body.root.add(reveal.group)
      }
      body.study = mesh
      body.root.add(mesh)
    }
    body.configure()
    body.frame(false)
    if (reveal || waitForHeart) info()
    else createPins()
    invalidate()
  } catch (error) {
    if (request === sequence) {
      console.warn('Study unavailable:', error)
      observe()
      toast('精细模型加载失败，已返回人体。请重试。')
    }
  } finally {
    if (request === sequence) studyLoading.hidden = true
  }
}
function lessonAddress(o, detail) {
  const model = body.female ? '/female' : ''
  if (mode === 1) return '#flow/' + o.id + model
  if (cardiacStudy()) return (body.heartView === 'open' ? '#cutaway' : '#heart') + model
  if (revealView()) {
    const inside = o.id === 'trachea' ? 'lining' : catalogue[o.id][1 - tabIndex][0]
    return '#' + o.id + (split === 100 ? '/' + inside : '') + (sexFor(o.id) ? '' : model)
  }
  if (detail) return '#' + o.id + (tabIndex ? '/' + detail[0] : '') + (sexFor(o.id) ? '' : model)
  if (!bodyMode()) return ''
  let key = body.view
  if (body.located || (key === 'full' && wholeSystem(o.id) && matchPreset(body.state.layers) === o.id))
    key = o.id
  if (key === 'torso' && !model && !body.canStyleVessels) return ''
  return (
    '#body/' +
    key +
    (sexFor(key) ? '' : model) +
    (body.tracingSupply ? '/supply' : body.canStyleVessels ? '/vascular' : '') +
    (body.arterialFocus ? '/arteries' : body.cast ? '/cast' : '')
  )
}
function info(keepLayers = false) {
  updateDirectory()
  const o = current()
  $('#inspect-landmark').hidden = true
  $('#title-cn').textContent = o.name
  $('#title-en').textContent = o.en
  const heartMode = cardiacStudy()
  const section = heartMode && body.heartView === 'open'
  const tabs = catalogue[o.id],
    detail = studyView()
  if (
    !inspectingPoints() &&
    (mode === 1 ||
      location.hash.startsWith('#flow/') ||
      isStudy() ||
      route() ||
      location.hash.startsWith('#body/') ||
      bodyMode())
  ) {
    const hash = lessonAddress(o, detail)
    if (location.hash !== hash) {
      // A fragment-only change keeps the offline file URL and its origin.
      // Some embedded file viewers forbid History writes altogether.
      try {
        history.replaceState(null, '', hash || location.href.split('#')[0])
      } catch (error) {
        if (error.name !== 'SecurityError' || location.protocol !== 'file:') throw error
      }
    }
  }
  $('#body-views').hidden = !bodyMode()
  $('[data-body-view=local]').disabled = false
  $('#xray-view').setAttribute('aria-pressed', String(body.state.xray === 'organs'))
  for (const b of all('[data-body-view]')) {
    b.setAttribute('aria-pressed', String(body.view === b.dataset.bodyView))
  }
  for (const b of all('[data-sex]')) b.setAttribute('aria-pressed', String(body.state.sex === b.dataset.sex))
  main.classList.toggle('cardiac-study', isStudy())
  const pair = revealView()
  $('#study-reveal').hidden = !reveal
  $('#study-inside').textContent = pair?.label || '剖面'
  setSplit(split)
  $('#study-tabs').hidden = !detail || tabs.length < 2 || !!pair
  $('#study-tabs').innerHTML = detail && !pair
    ? tabs
        .map(
          ([key, title], i) =>
            '<button data-study="' + i + '" aria-pressed="' + (i === tabIndex) + '">' + title + '</button>',
        )
        .join('')
    : ''
  $('#heart-tabs').hidden = !heartMode
  $('#heart-cycle').hidden = !section
  for (const btn of all('[data-heart]'))
    btn.setAttribute('aria-pressed', String(btn.dataset.heart === body.heartView))
  const unavailable = section && !body.hearts.open
  $('#organ-image').hidden = $('#mobile-info img').hidden = unavailable
  if (!unavailable) $('#organ-image').src = illustration(o, true, detail, section)
  $('#desc').textContent = o.desc
  $('#system').textContent = mode === 2 && o.note ? o.system + ' · ' + o.note : o.system
  if (detail) {
    $('#system').textContent = detail[1]
    $('#desc').textContent = o.desc + ' 点击标注查看细节。'
  }
  if (pair && detail) {
    const inner = split === 100
    $('#system').textContent = inner ? pair.label + (pair.comparison ? '示意' : '') : detail[1]
    $('#desc').textContent = o.desc + (pair.comparison
      ? ' 拖动滑块对照外观与剖面。剖面为独立标本示意。'
      : ' 拖动滑块查看' + pair.label + '。')
  }
  if (detail?.[0] === 'tongueMuscles')
    $('#desc').textContent =
      '近侧下颌骨已部分切开。沿颏舌骨肌从下颌内侧找到舌骨体，转动模型可看见向后延伸的左右大角。'
  if (!mode && o.id === 'skeleton' && !specimen) {
    const comparison = tabIndex
      ? ''
      : body.female
        ? '这具骨架的骨盆较宽、较浅。'
        : '这具骨架的肩部较宽、骨盆较窄。'
    $('#desc').textContent =
      comparison +
      '点选骨头或名称可放大定位。打开骨名目录可按部位、骨名或椎骨编号查找。左右按人体自身方向标注。'
  }
  if (body.female && o.id === 'muscle' && !tabIndex) {
    $('#desc').textContent =
      '观察胸大肌、腹直肌和四肢肌群。胸大肌前方的金黄色区域表示乳腺及周围脂肪组织，随肌肉图层显示。'
  }
  if (bodyMode() && body.view === 'face') {
    $('#system').textContent = '面部轮廓'
    $('#desc').textContent =
      '拖动查看正面、侧面和耳廓。切换男性和女性模型，可从同一角度比较眉弓、颧部和下颌轮廓。'
  }
  const tracing = bodyMode() && body.network.organ
  supply.show(tracing || null)
  updateCapillaries()
  $('#supply-toggle').hidden = mode !== 0 || !perfusion[o.id]
  $('#supply-toggle').setAttribute('aria-expanded', String(!!tracing))
  $('#supply-toggle span').textContent = tracing ? '退出供血' : '查看供血'
  if (tracing || body.cast || body.arterialFocus) {
    $('#system').textContent = tracing ? '器官供血' : body.cast ? '全身铸型' : '动脉优先'
    $('#desc').textContent = body.cast
      ? '全身铸型用红色呈现动脉、毛细血管和静脉的形态。滚轮或双指放大查看末梢，再次点击恢复红蓝对照。'
      : body.arterialFocus
        ? '动脉优先视图淡化了静脉回流和周围器官。体循环动脉为红色，肺动脉为蓝色。再次点击可恢复完整血管网。'
        : '亮带表示血流方向。点选血管标注可追踪器官的供血和回流路径。'
  }
  if (heartMode) {
    $('#system').textContent = section ? '内部剖面 · 流出道示意' : '外部形态'
    $('#desc').textContent = section
      ? '红线从左心室经主动脉瓣进入主动脉，蓝线从右心室经肺动脉瓣进入肺动脉干。虚线表示被遮挡的流出道，交叉处互不相通。点彩色标注可单独追踪，再点恢复。'
      : '观察心脏表面的冠状血管和心肌。点击标注查看结构功能，切换到内部剖面可观察四个心腔和瓣膜。'
  }
  const text = focus ? (mode === 2 ? '返回血管' : '返回人体') : mode === 1 ? '进入微观细胞' : '单独观察'
  $('#related-points').hidden = mode !== 0 || !organEntries(o.id, body.female).length
  $('#observe').innerHTML = ic(focus ? 'ArrowLeft' : mode === 1 ? 'Microscope' : 'Scan', 18) + text
  $('#preview').setAttribute('aria-label', text)
  if (!unavailable) $('#mobile-info img').src = illustration(o, false, detail, section)
  $('#mobile-info span').textContent = o.name
  $('#mobile-view').textContent = mode === 1 ? '进入微观' : text
  $('#back').hidden = !focus
  $('#back span').textContent = mode === 2 ? '返回血管' : '返回人体'
  $('#fit').hidden = !!mode
  $('#tags').hidden = focus && !isStudy()
  $('#layers').hidden = mode !== 0 || focus
  $('#spin').hidden = mode === 2 && !focus
  motion = mode === 0 && motions[detail?.[0] || o.id]
  $('#sim-title').textContent = motion
    ? motion.title
    : mode === 2
      ? focus
        ? '形态观察'
        : '细胞流动'
      : '血流模拟'
  $('#sim .metric').hidden = $('#sim .legend').hidden = !!motion
  $('#organ-phase').hidden = $('#motion-note').hidden = !motion
  $('#ecg').setAttribute('aria-label', motion ? motion.title + '周期示意' : '模拟心电波形')
  if (motion)
    $('#motion-note').innerHTML = (motion.width && !motion.cycles ? '<b>加速示意</b>' : '') + motion.note
  $('#flow').hidden = mode === 2
  main.classList.toggle('focus', focus)
  if (!keepLayers) showLayerMenu(false)
  lesson()
  highlight()
  createPins()
  if (inspectingPoints()) meridians.render(meridians.pane)
}
function sync(frame = true) {
  invalidate()
  if (body.state.xray === 'supply' && (!bodyMode() || body.view !== 'local' || !perfusion[chosen[0]]))
    setXray(null)
  const item = current()
  engine = mode === 2 ? micro : body
  if (!isStudy() || activeId !== item.id) {
    tabIndex = 0
    split = 0
  }
  if (!cardiacStudy()) body.heartView = 'heart'
  if (revealView()) tabIndex = revealView().outer
  else split = 0
  activeId = item.id
  const updated = body.activeModel !== body.state.sex
  body.selectModel(body.state.sex)
  if (updated) list()
  studyReady = loadStudy()
  if (mode === 2) {
    body.assembly.detail(null)
    if (micro.focus === focus && !focus) micro.id = item.id
    else micro.configure(item.id, focus)
  } else {
    if (mode === 0) {
      if (focus || body.view === 'local') item.parts.forEach((k) => body.state.hidden.delete(k))
    }
    Object.assign(body.state, { id: item.id, mode, focus })
    body.configure()
    // Match the pose used after a load, also when both heart models are cached.
    if (frame) body.frame(!cardiacStudy())
  }
  info()
}
function hideDrawers() {
  main.classList.remove('show-info', 'show-list')
  $('#scrim').hidden = true
  showLayerMenu(false)
}
function stopSpin() {
  rotating = false
  $('#spin').classList.remove('active')
}
function switchMode(next, heartView) {
  if (!ready) return
  hideDrawers()
  meridians?.releaseCamera()
  if (next !== 0) setXray(null)
  mode = next
  focus = mode === 0 && !!heartView
  if (mode === 0) {
    body.view = 'torso'
    if (!entries().some((item) => item.id === chosen[0])) chosen[0] = 'heart'
  }
  if (focus) {
    activeId = chosen[0]
    tabIndex = heartView.index ?? 0
    split = typeof heartView === 'string' ? 0 : (heartView.split ?? 0)
    if (cardiacStudy()) body.heartView = heartView === 'open' ? 'open' : 'heart'
  }
  stopSpin()
  $('#search').value = ''
  canvas.style.cursor = ''
  main.dataset.mode = mode
  main.classList.toggle('micro', mode === 2)
  all('[data-view]').forEach((b) => {
    b.classList.toggle('current', +b.dataset.view === mode)
    b.setAttribute('aria-pressed', String(+b.dataset.view === mode))
  })
  if (mode === 2) micro.frame()
  if (mode) {
    body.state.flow = true
  }
  $('#list').scrollTop = 0
  list()
  sync()
  setPlay()
}
function choose(id) {
  if (!entries().some((o) => o.id === id)) return
  if (bodyMode()) meridians?.releaseCamera()
  if (mode === 0) {
    if (wholeSystem(id)) setPreset(id)
    else {
      if (wholeSystem(chosen[0]) && matchPreset(body.state.layers) === chosen[0]) setPreset('combined')
      const key = layerFor(id)
      if (body.state.layers[key] < 20) body.state.layers[key] = 100
    }
    lookup[id].parts.forEach((k) => body.state.hidden.delete(k))
  }

  chosen[mode] = id
  if (bodyMode()) body.view = wholeSystem(id) ? 'full' : 'local'
  if (!$('.row[data-key="' + id + '"]')) {
    $('#search').value = ''
    list()
  }
  sync()
  if (mobile() && main.classList.contains('show-list')) hideDrawers()
}
function observe() {
  hideDrawers()
  if (mode === 1) {
    switchMode(2)
    return
  }
  if (focus && mode === 0 && !(body.view === 'face' && chosen[0] === 'skin'))
    body.view = wholeSystem(chosen[0]) ? 'full' : 'local'
  focus = !focus
  sync()
}
function reset() {
  if (boneView?.selected) boneView.clear()
  invalidate()
  stopSpin()
  if (inspectingPoints()) return meridians.setAngle('front')
  engine.frame()
}
let pinNodes = []
function createPins() {
  const viewingBones =
    mode === 0 &&
    chosen[0] === 'skeleton' &&
    !inspectingPoints() &&
    (focus || (body.nodes.skeleton.visible && !body.coveringLayer))
  boneView.sync(viewingBones, focus ? tabIndex : 0, specimen)
  $('#markers').innerHTML = ''
  const pins = mode === 2 ? groups[2] : body.pins()
  if (reveal) pins.push(...reveal.pins)
  pinNodes = pins.map((o) => {
    const selected = o.id === current().id
    const el = document.createElement('div')
    el.className = 'marker' + (selected ? ' hot' : '') + (o.vessel ? ' vessel-label ' + o.vessel : '')
    el.innerHTML = '<svg><path/></svg><i></i><button>' + o.name + '</button>'
    if (o.outflow) {
      el.classList.add('vessel-label', o.outflow === 1 ? 'red' : 'blue')
      el.querySelector('button').setAttribute('aria-pressed', 'false')
    }
    if (isStudy()) {
      if (reveal) el.dataset.section = o.inside ? 'inner' : 'outer'
      el.querySelector('button').onclick = () => {
        if (o.outflow && el.classList.contains('hot')) {
          info()
          invalidate()
          return
        }
        for (const node of pinNodes) {
          node.selected = node.el === el
          if (node.o.outflow) node.el.querySelector('button').setAttribute('aria-pressed', String(node.selected))
          node.el.classList.toggle('tracing', !!o.outflow && node.o.outflow === o.outflow)
          node.el.classList.toggle('subdued', !!o.outflow && node.o.outflow !== o.outflow)
          node.el.classList.toggle('hot', node.selected)
        }
        $('#inspect-landmark').hidden = false
        $('#inspect-landmark span').textContent = '放大此处'
        $('#system').textContent = o.name
        $('#desc').textContent = o.desc
        invalidate()
        if (mobile() && !o.outflow) $('#mobile-info').click()
      }
    } else if (o.study) {
      el.querySelector('button').onclick = () => {
        tabIndex = catalogue[current().id].findIndex(([view]) => view === o.study)
        observe()
      }
    } else if (supply.id && o.step) {
      const step = o.step
      el.dataset.step = step
      el.classList.toggle('dim', !!supply.step && supply.step !== step)
      el.querySelector('button').onclick = () => supply.select(supply.step === step ? 0 : step)
    } else if (o.id) el.querySelector('button').onclick = () => choose(o.id)
    else el.querySelector('button').disabled = true
    $('#markers').append(el)
    return { o, el, selected }
  })
}
function facingStudy() {
  return Math.cos(body.angles.x) * Math.cos(body.angles.y) >= 0.69 && body.span <= body.start * 1.6
}
function drawPins() {
  if (boneView.active) {
    $('#markers').hidden = true
    boneView.draw(tags)
    return
  }
  const inStudy = isStudy()
  const hideOnTurn = inStudy && !facingStudy()
  $('#markers').hidden = inspectingPoints() || !tags || (focus && !inStudy) || hideOnTurn
  if ($('#markers').hidden) return
  const { width: w, height: h } = engine,
    small = mobile()
  const live = mode === 2 ? micro.pins() : []
  const used = [[], []]
  // Leave the lower left free for the selected organ's microcirculation card.
  const insetTop = mode === 0 && body.located && !capillaries.inset.hidden ? $('#cap-card').offsetTop : h
  for (const { o, el, selected } of [...pinNodes].sort((a, b) => b.selected - a.selected)) {
    const pt =
      mode === 2
        ? live.find((c) => c.id === o.id)?.pixel
        : cardiacStudy()
          ? body.projectHeart(o.point)
          : body.project(body.markerPoint(o))
    if (!pt) {
      el.hidden = true
      continue
    }
    let [x, y] = pt
    if (reveal && !!o.inside !== (x < (w * split) / 100)) {
      el.hidden = true
      continue
    }
    let side =
      o.side ||
      (mode === 2
        ? x < w / 2
          ? -1
          : 1
        : ['brain', 'lung', 'liver', 'kidney', 'colon'].includes(o.id)
          ? -1
          : 1)
    if (reveal && split > 0 && split < 100) {
      // Keep leaders on their own side when the wipe crosses the centre.
      if (o.inside && x < w / 2) side = -1
      if (!o.inside && x >= w / 2) side = 1
    }
    if (mode === 0 && Math.cos(body.angles.x) < -0.3) side = -side
    const dx = small ? Math.min(w * 0.365, h * 0.34) : Math.min(w * 0.385, h * 0.349, 362)
    const reach =
      mode === 2
        ? Math.min(w * 0.36, Math.abs(x - w / 2) + w * 0.13)
        : mode === 1 && chosen[1] !== 'pulm'
          ? Math.min(dx, h * 0.23)
          : dx
    let tx =
      w / 2 +
      side *
        (inStudy
          ? Math.min(
              w * (body.study ? 0.416 : 0.39),
              h * (body.study ? 0.495 : 0.445),
              w / 2 - (small ? 37 : 48),
            )
          : reach)
    const offsets = {
      brain: -0.025,
      food: -0.035,
      lung: -0.045,
      heart: -0.045,
      liver: -0.022,
      stomach: 0.01,
      kidney: 0.008,
      bowel: 0.033,
    }
    let ty =
      y + (inStudy ? o.dy : (o.dy ?? offsets[o.id] ?? side * 0.04)) * (inStudy ? Math.min(h, w * 1.35) : h)
    if (small && !inStudy && ty < 75 && tx < 100) tx = 92
    const cache = used[side === 1 ? 1 : 0]
    const nearLabel = Math.abs(x - tx) < (inStudy ? (small ? 22 : 32) : 42)
    if (mode === 0 && !focus) {
      const edge = small ? 50 : 62
      tx = T.MathUtils.clamp(tx, edge, w - edge)
      if (body.located && o.id === 'bladder' && body.state.sex === 'female') {
        ty -= h * 0.123
        tx = side < 0 ? edge : w - edge
      }
      if (body.located && o.id === 'uterus') ty += h * 0.05
    }
    if (inStudy || (!focus && mode === 0)) {
      const gap = small ? 33 : 41
      const minY = inStudy ? 74 : 80,
        maxY = Math.min(h - (small ? 135 : 93), side < 0 ? insetTop - gap / 2 - 4 : h)
      let ideal = T.MathUtils.clamp(ty, minY, maxY)
      const slots = [ideal, ...cache.flatMap((v) => [v - gap, v + gap])]
      ty =
        slots
          .filter((v) => v >= minY && v <= maxY && cache.every((yy) => Math.abs(yy - v) > gap - 1))
          .sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal))[0] ?? -1
    } else {
      for (const yy of cache) if (Math.abs(ty - yy) < 39) ty = yy + (ty < yy ? -40 : 40)
    }
    el.hidden =
      (inStudy && body.span < body.start * 0.66 && !selected) ||
      x < 8 ||
      x > w - 8 ||
      y < 12 ||
      y > h - (small ? 110 : 70) ||
      ty < (inStudy ? 70 : 18) ||
      ty > h - (small ? 110 : 72) ||
      (small && !selected && ['kidney', 'bowel'].includes(o.id)) ||
      (!selected && nearLabel)
    if (el.hidden) continue
    cache.push(ty)
    const dir = Math.sign(tx - x)
    const ex = tx - dir * 23
    const mid = ex - dir * Math.min(Math.abs(ty - y) * 1.25, Math.abs(x - ex) * 0.6)
    const bend = x + dir * Math.min(Math.abs(x - ex) * 0.75, Math.abs(ty - y) * 0.95)
    const line =
      inStudy || (mode === 0 && body.located)
        ? `M${x} ${y} L${bend} ${ty} L${tx} ${ty}`
        : `M${x} ${y} L${mid} ${y} L${ex} ${ty} L${tx} ${ty}`
    el.querySelector('path').setAttribute('d', line)
    el.querySelector('i').style.transform = `translate(${x}px,${y}px)`
    el.querySelector('button').style.transform = `translate(${tx}px,${ty}px) translate(-50%,-50%)`
  }
}
// Single source of truth for the catalogue, presets and individual sliders.
const previous = { ...defaultLayers(), meridians: 100, capillaries: 100, nerves: 100, lymph: 100 }
function updateCapillaries() {
  const { layers } = body.state
  const available = mode !== 2 && !inspectingPoints()
  const emphasis = $('#arterial-focus')
  emphasis.hidden = !available || !body.canStyleVessels
  $('#body-cast').hidden = emphasis.hidden
  $('#body-cast').setAttribute('aria-pressed', String(body.cast))
  stage.classList.toggle('cast', body.cast)
  emphasis.setAttribute('aria-pressed', String(body.arterialFocus))
  const button = $('#cap-switch')
  // Circulation has no body toolbar. Share the same switch across both views.
  const parent = mode === 1 ? stage : $('#xray-view').parentElement
  if (button.parentElement !== parent) parent.append(button)
  button.hidden = !available || focus
  button.disabled = mode === 0 && !layers.vascular
  button.title = button.disabled ? '请先在图层中开启血管' : '显示或隐藏毛细血管网'
  for (const toggle of all('.cap-toggle')) toggle.setAttribute('aria-checked', String(layers.capillaries > 0))
  streaming?.select()
  capillaries.show(current().id, available)
}
let beforeXray
// A projection has its own opacity settings. Going back restores even a
// custom layer mix and the values remembered by the eye buttons.
function setXray(next) {
  const state = body.state
  if (state.xray === next) return
  state.vesselStyle = null
  if (!next) {
    state.layers = beforeXray.layers
    state.hidden = beforeXray.hidden
    Object.assign(previous, beforeXray.previous)
    if (beforeXray.outer && !body.located && chosen[0] === 'heart') chosen[0] = beforeXray.outer
    else if (beforeXray.outer && matchPreset(state.layers) === beforeXray.outer)
      state.layers = {
        ...defaultLayers(),
        nerves: state.layers.nerves,
        lymph: state.layers.lymph,
        meridians: state.layers.meridians,
        capillaries: state.layers.capillaries,
      }
    beforeXray = null
  } else if (!state.xray) {
    const outer = wholeSystem(chosen[0]) ? chosen[0] : null
    beforeXray = { layers: state.layers, hidden: state.hidden, previous: { ...previous }, outer }
    if (outer) chosen[0] = 'heart'
    state.layers = { ...state.layers }
    for (const layer of Object.values(outerLayers)) {
      state.layers[layer] = Math.min(state.layers[layer], xrayLayers[layer])
    }
    if (outer) state.layers.organs = state.layers.vascular = 100
    state.hidden = new Set(state.hidden)
    Object.assign(previous, xrayLayers)
  }
  state.xray = next
  if (next === 'supply') {
    state.layers.vascular = 100
    state.layers.organs = 100
    state.hidden.delete('aorta')
    state.hidden.delete('cava')
  }
}
let beforeBronze
function setBronze(on) {
  const state = body.state
  if (state.bronze === on) return
  state.bronze = on
  if (on) {
    const xray = state.xray
    setXray(null)
    beforeBronze = { shell: state.layers.shell, previous: previous.shell, xray }
    state.layers.shell = 100
    state.layers.meridians ||= previous.meridians
    pointDirectory = true
  } else {
    // Restore the original opacity even when the layer is hidden during X-ray.
    const { shell, previous: strength, xray } = beforeBronze
    if (beforeXray) {
      beforeXray.layers.shell = shell
      beforeXray.previous.shell = strength
    }
    state.layers.shell = state.xray ? Math.min(shell, xrayLayers.shell) : shell
    previous.shell = strength
    if (!state.xray && xray) setXray(xray)
    beforeBronze = null
  }
}
function setPreset(id, reset = false) {
  beforeXray = null
  body.state.bronze = false
  beforeBronze = null
  body.nerves.selected = ''
  const saved = body.state.layers
  body.state.layers = reset ? defaultLayers(id) : { ...defaultLayers(id), meridians: saved.meridians }
  if (!reset && saved.vascular && body.state.layers.vascular)
    body.state.layers.capillaries = saved.capillaries
  if (reset) {
    pointDirectory = false
    meridians?.releaseCamera()
  }
  body.state.xray = null
  body.state.vesselStyle = null
  body.state.hidden.clear()
  Object.assign(
    previous,
    {
      ...defaultLayers(),
      lymph: reset ? 100 : previous.lymph,
      nerves: reset ? 100 : previous.nerves,
      meridians: reset ? 100 : previous.meridians,
      capillaries: reset ? 100 : previous.capillaries,
    },
    Object.fromEntries(Object.entries(body.state.layers).filter(([, v]) => v > 0)),
  )
}
function initLayers() {
  // Reserve the measured menu height on narrow screens, including the
  // conditional nerve selector. The stage and its controls stay reachable.
  new ResizeObserver(([entry]) => {
    const height = entry.target.offsetHeight
    if (height) main.style.setProperty('--layers-height', height + 'px')
  }).observe($('#layer-menu'))
  const icon = {
    combined: 'Layers3',
    skin: 'UserRound',
    muscle: 'BicepsFlexed',
    skeleton: 'Bone',
    organs: 'Heart',
    vascular: 'Activity',
    nerves: 'Waypoints',
    lymph: 'Waypoints',
  }
  $('#layer-presets').innerHTML = Object.entries(presets)
    .map(([id, p]) => '<button data-preset="' + id + '">' + ic(icon[id], 17) + p.name + '</button>')
    .join('')
  $('#layer-controls').innerHTML = Object.entries(layerNames)
    .map(
      ([id, name]) =>
        '<div class="layer-row" data-row="' +
        id +
        '"><button data-layer="' +
        id +
        '"><span></span>' +
        name +
        '</button>' +
        '<input type="range" min="0" max="100" step="1" aria-label="' +
        name +
        '不透明度" data-opacity="' +
        id +
        '"><output></output></div>',
    )
    .join('')
}
function layers() {
  const values = body.state.layers
  $('#nerve-selector').hidden = !values.nerves
  $('#nerve-choice').value = body.nerves.selected
  const preset = matchPreset(values)
  for (const el of all('[data-preset]')) el.setAttribute('aria-pressed', String(el.dataset.preset === preset))
  for (const row of all('.layer-row')) {
    const id = row.dataset.row,
      value = values[id]
    const label = row.querySelector('button')
    const visible = value > 0
    if (label.getAttribute('aria-pressed') !== String(visible)) {
      label.setAttribute('aria-pressed', String(visible))
      label.setAttribute('aria-label', (visible ? '隐藏' : '显示') + layerNames[id])
      label.querySelector('span').innerHTML = ic(visible ? 'Eye' : 'EyeOff', 16)
    }
    const slider = row.querySelector('input')
    slider.value = value
    slider.setAttribute('aria-valuetext', value + '%')
    row.style.setProperty('--strength', value + '%')
    row.querySelector('output').textContent = value + '%'
  }
}
function showLayerMenu(open) {
  $('#layer-menu').hidden = !open
  $('#layers').setAttribute('aria-expanded', String(open))
  if (open) layers()
}
function applyPreset(id, reset = false) {
  if (meridians?.inLesson) meridians.releaseCamera()
  setPreset(id, reset)
  const wasWhole = wholeSystem(chosen[0])
  const isOuter = wholeSystem(id)
  if (isOuter) chosen[0] = id
  else if (id === 'vascular') chosen[0] = 'aorta'
  else if (wasWhole || layerFor(chosen[0]) === 'vascular') chosen[0] = 'heart'
  const reframe = body.view === 'local' || body.view === 'face' || ['nerves', 'lymph'].includes(id)
  if (reframe) body.view = isOuter || id === 'vascular' || ['nerves', 'lymph'].includes(id) ? 'full' : 'torso'
  sync(reframe)
  showLayerMenu(true)
}
function setStrength(key, value, restore) {
  const state = body.state
  const wasOverview = body.canStyleVessels
  const stopSupply = !value && body.tracingSupply && ['organs', 'vascular'].includes(key)
  if (stopSupply) setXray(null)
  const old = state.layers[key]
  if (old === value && !stopSupply) return
  if (!value && old) previous[key] = restore ?? old
  state.layers[key] = value
  if (key === 'meridians' || key === 'capillaries') {
    if (beforeXray) {
      beforeXray.layers[key] = value
      beforeXray.previous[key] = previous[key]
    }
    if (key === 'capillaries') {
      body.configure()
      updateCapillaries()
      layers()
      invalidate()
      return
    }
    if (!old || !value) {
      pointDirectory = value > 0
      if (!value) {
        meridians?.releaseCamera()
        if (state.bronze) {
          setBronze(false)
          body.state.id = chosen[0]
          body.configure()
        }
      }
      info(true)
    } else meridians.view.opacity(value)
    layers()
    invalidate()
    return
  }
  if (stopSupply) {
    sync(false)
    showLayerMenu(true)
    return
  }
  invalidate()
  if (wasOverview && !body.canStyleVessels) state.vesselStyle = null
  body.configure()
  if (!old || !value || wasOverview !== body.canStyleVessels) info(true)
  else createPins()
  layers()
}
let lastJump = 0
function zoom(f, x, y) {
  if (!ready) return
  invalidate()
  const stamp = performance.now()
  if (stamp - lastJump < 650) return
  if (mode === 2 && f > 1 && micro.zoom >= 3.39 && !focus) {
    observe()
    lastJump = stamp
    return
  }
  if (mode === 2 && f < 1 && micro.zoom <= 0.701) {
    lastJump = stamp
    if (focus) observe()
    else switchMode(0)
    return
  }
  if (mode === 0 && focus && f < 1 && body.desired >= body.start * 2.18) {
    observe()
    lastJump = stamp
    return
  }
  if (inspectingPoints()) meridians.interrupt()
  engine.zoomBy(f, x, y)
}
function scaleBar() {
  const bar = $('#scale')
  bar.hidden = !focus
  if (!focus) return
  // Width of the field of view in model units. A cell mesh has a nominal
  // diameter of two units. Use representative sizes for teaching.
  const unit = mode === 2 ? 'μm' : 'mm'
  const diameters = { red: 7.5, white: 12, platelet: 2.5 }
  const field = mode === 2 ? (micro.stillCamera.top * diameters[current().id]) / micro.zoom : body.span
  const desired = (field * (mobile() ? 60 : 86)) / engine.height
  const exp = 10 ** Math.floor(Math.log10(desired))
  const size = (desired / exp < 1.55 ? 1 : desired / exp < 3.5 ? 2 : desired / exp < 7.5 ? 5 : 10) * exp
  bar.style.width = ((size * engine.height) / field).toFixed(1) + 'px'
  const text = unit === 'mm' && size >= 10 ? size / 10 + ' cm' : +size.toPrecision(2) + ' ' + unit
  if (bar.firstChild.textContent !== text) bar.firstChild.textContent = text
}
let redrawUntil = 0
function invalidate() {
  redrawUntil = performance.now() + 1100
}
function animate(now) {
  const dt = Math.min(0.08, (now - last) * 0.001)
  last = now
  // Only draw after the complete study and its camera are ready.
  if (lab?.active || !studyLoading.hidden) {
    requestAnimationFrame(animate)
    return
  }
  if (resizePending) resize()
  const moving = playing && body.state.flow
  const settling = mode !== 2 && body.settling
  if (
    !moving &&
    !rotating &&
    !settling &&
    !meridians?.view.animating &&
    !meridians?.demo.animating &&
    meridians?.view.replayStart == null &&
    now > redrawUntil
  ) {
    requestAnimationFrame(animate)
    return
  }
  if (moving) t += dt * speed
  if (rotating) engine.drag(dt * 40, 0, false)
  if (meridians?.view.animating)
    body.acuTime.value =
      meridians.segment != null
        ? Math.min(0.999, Math.max(0, (now - meridians.stepStart) / meridians.stepDuration))
        : ((now * meridians.pace) / 1850) % 1
  engine.update(dt, t)
  const guides = body.detailHeart.guides
  if (guides) {
    guides.visible = cardiacStudy() && body.heartView === 'open' && tags && facingStudy()
    const selection = (guides.visible && pinNodes.find((node) => node.selected)?.o.outflow) || 0
    if (guides.visible) guides.update(selection, body.span / body.height)
    body.detailHeart.chamberFlow.material.uniforms.focusSide.value = selection
  }
  if (inspectingPoints()) meridians.demo.update(dt)
  supply.update(t, body.state.flow)
  if (reveal) reveal.render(renderer, t, split / 100)
  else renderer.render(engine.scene, mode === 2 ? micro.view : body.camera)
  displayedId = mode === 0 ? chosen[0] : null
  displayedSex = body.state.sex
  if (canvas.hidden) canvas.hidden = false
  capillaries.draw(t, body, tags && !inspectingPoints() && $('#layer-menu').hidden)
  const zoomRatio = mode === 2 ? micro.zoom : body.start / body.span
  $('#percent').textContent = Math.round(zoomRatio * 100) + '%'
  $('#deeper').hidden =
    boneView.active ||
    inspectingPoints() ||
    mode === 2 ||
    (bodyMode() && body.view === 'face') ||
    (bodyMode() && body.located ? body.span > body.minSpan * 1.35 : zoomRatio < (isStudy() ? 6.5 : 3.28))
  if (isStudy() && !$('#inspect-landmark').hidden) {
    const action = body.desired < body.start * 0.66 ? '查看整体' : '放大此处'
    if ($('#inspect-landmark span').textContent !== action) $('#inspect-landmark span').textContent = action
  }
  if (hasMeridians()) meridians.view.draw(tags && inspectingPoints())
  if (inspectingPoints()) meridians.lens.draw(renderer)
  drawPins()
  scaleBar()
  if (mode !== 2) pulse()
  if (mode === 1) {
    const steps = all('.route li')
    const active = body.state.flow ? Math.floor(t / 1.4) % steps.length : -1
    steps.forEach((step, n) => step.classList.toggle('flow-step', n === active))
  }
  requestAnimationFrame(animate)
}
function showHeartbeat() {
  const phase = phaseAt(t)
  const { stage, inlet, outlet } = cardiacCycle(phase, body.state.flow)
  const gates = !body.state.flow ? '模拟已关'
    : inlet > 0 ? '房室瓣开' : outlet > 0 ? '半月瓣开' : '四瓣关闭'
  const input = $('#heart-phase')
  input.value = Math.min(999, Math.round(phase * 1000))
  input.style.setProperty('--split', phase * 100 + '%')
  if ($('#heart-stage').textContent !== stage || $('#heart-gates').textContent !== gates) {
    $('#heart-stage').textContent = stage
    $('#heart-gates').textContent = gates
    input.setAttribute('aria-valuetext', stage + '，' + gates)
  }
}
function pulse() {
  if (!$('#heart-cycle').hidden) showHeartbeat()
  const phase = motion && (t / motion.period) % 1
  if (motion) {
    const status = body.state.flow ? motion.stage(phase) : '已关闭'
    if ($('#organ-phase').textContent !== status) $('#organ-phase').textContent = status
  }
  const el = $('#ecg')
  const ratio = 2,
    w = el.clientWidth,
    h = el.clientHeight
  if (!w) return
  if (el.width !== ratio * w || el.height !== ratio * h) {
    el.width = w * ratio
    el.height = h * ratio
  }
  const ctx = el.getContext('2d')
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, w, h)
  ctx.lineWidth = 1.6
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#37e4d0'
  if (motion) {
    const wave = (u) => {
      if (!motion.width) return breathing(u * motion.period)
      if (motion.cycles)
        return (gastricStrength(u) / 0.33) * contractionAt(phase, u * motion.cycles, motion.width)
      return contractionAt(phase, u, motion.width)
    }
    const height = (u) => h * (0.81 - 0.63 * wave(u))
    ctx.beginPath()
    for (let x = 0; x <= w; x++) ctx.lineTo(x, height(x / w))
    ctx.stroke()
    ctx.lineTo(w, h)
    ctx.lineTo(0, h)
    ctx.fillStyle = '#37e4d018'
    ctx.fill()
    if (motion.cycles) return
    ctx.beginPath()
    ctx.arc(phase * (w - 8) + 4, height(phase), 3.5, 0, Math.PI * 2)
    ctx.fillStyle = '#82ffeb'
    ctx.fill()
    return
  }
  const beat = phaseAt(t)
  const bump = (x, c, d) => Math.exp(-(((x - c) / d) ** 2))
  ctx.beginPath()
  for (let i = 0; i <= w; i += 0.45) {
    const x = ((i / w) * 2.25 + beat) % 1
    const u =
      0.09 * bump(x, 0.15, 0.044) -
      0.14 * bump(x, 0.28, 0.023) +
      0.96 * bump(x, 0.337, 0.021) -
      0.48 * bump(x, 0.389, 0.024) +
      0.15 * bump(x, 0.61, 0.066)
    ctx.lineTo(i, h * (0.6 - u * 0.54))
  }
  ctx.stroke()
}
function resize() {
  // Resizing the WebGL buffer clears the held frame.
  resizePending = !studyLoading.hidden
  if (resizePending) return
  invalidate()
  const w = stage.clientWidth,
    h = stage.clientHeight
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2))
  renderer.setSize(w, h, false)
  body.resize(w, h)
  micro.resize(w, h)
  if (hasMeridians()) meridians?.view.resize(w, h)
}
function bind() {
  document.addEventListener('click', invalidate, true)
  all('[data-view]').forEach((b) => (b.onclick = () => switchMode(+b.dataset.view)))
  on('#observe', observe)
  on('#related-points', () => {
    const id = current().id
    hideDrawers()
    const wasOn = !!body.state.layers.meridians
    if (focus) {
      focus = false
      body.view = 'local'
      sync()
    }
    if (body.state.xray === 'supply') setXray(null)
    pointDirectory = true
    if (!wasOn) setStrength('meridians', previous.meridians)
    updateDirectory()
    meridians.returnOrgan = () => {
      pointDirectory = false
      meridians.releaseCamera()
      if (!wasOn) setStrength('meridians', 0)
      choose(id)
      hideDrawers()
    }
    meridians.related(id)
  })
  on('#preview', observe)
  on('#back', observe)
  on('#mobile-view', () => (inspectingPoints() ? meridians.toggleFocus() : observe()))
  on('#play', togglePlay)
  on('#mobile-play', togglePlay)
  $('#heart-phase').oninput = ({target}) => {
    t = (Math.floor(t * heartRate / 60) + Number(target.value) / 1000) * 60 / heartRate
    playing = false
    body.state.flow = true
    setPlay()
  }
  on('#flow', () => {
    body.state.flow = !body.state.flow
    if (body.state.flow) playing = true
    setPlay()
  })
  on('#deeper', () => switchMode(2))
  bindSplit()
  for (const btn of all('[data-heart]'))
    btn.onclick = () => {
      if (!cardiacStudy() || btn.dataset.heart === body.heartView) return
      body.heartView = btn.dataset.heart
      stopSpin()
      sync()
    }
  on('#study-tabs', (e) => {
    const btn = e.target.closest('[data-study]')
    if (!btn || !studyView()) return
    specimen = false
    tabIndex = Number(btn.dataset.study)
    rotating = false
    $('#spin').classList.remove('active')
    sync()
  })
  on('#lesson', (e) => {
    if (e.target.closest('#to-body')) switchMode(0)
  })
  for (const [id, d] of [
    ['#prev', -1],
    ['#next', 1],
  ])
    on(id, () => {
      const arr = entries()
      choose(arr[(arr.indexOf(current()) + d + arr.length) % arr.length].id)
    })
  on('#inspect-landmark', () => {
    const mark = pinNodes.find((node) => node.selected)
    if (!isStudy() || !mark) return
    hideDrawers()
    const zoomed = body.desired < body.start * 0.66
    reset()
    if (!zoomed) {
      body.manual = true
      body.target.fromArray(body.markerPoint(mark.o))
      if (cardiacStudy()) body.target.add(body.detailHeart.position)
      body.desired = body.start / 3
    }
  })
  on('#minus', () => zoom(1 / 1.27))
  on('#plus', () => zoom(1.27))
  on('#percent', reset)
  on('#reset', reset)
  on('#spin', () => {
    if (inspectingPoints()) meridians.interrupt()
    rotating = !rotating
    $('#spin').classList.toggle('active', rotating)
  })
  on('#tags', () => {
    tags = !tags
    $('#tags').classList.toggle('active', tags)
  })
  on('#xray-view', () => {
    setXray(body.state.xray === 'organs' ? null : 'organs')
    sync(false)
  })
  for (const [selector, style] of [
    ['#arterial-focus', 'arteries'],
    ['#body-cast', 'cast'],
  ]) {
    on(selector, () => {
      body.state.vesselStyle = body.state.vesselStyle === style ? null : style
      body.configure()
      info(true)
      invalidate()
    })
  }
  on('#supply-toggle', () => {
    hideDrawers()
    if (supply.id) {
      setXray(null)
      return sync(false)
    }
    focus = false
    setXray('supply')
    tags = true
    $('#tags').classList.add('active')
    choose(chosen[0])
  })
  function changeView(view) {
    focus = false
    if (inspectingPoints() && view === 'local') return meridians.toggleFocus(true)
    meridians?.releaseCamera()
    body.view = view
    if (view === 'face' && !hasMeridians()) {
      chosen[0] = 'skin'
      setPreset('skin')
    }
    if (wholeSystem(chosen[0]) && view === 'local') {
      chosen[0] = 'heart'
      setPreset('combined')
    }
    rotating = false
    $('#spin').classList.remove('active')
    sync()
  }
  on('#fit', () =>
    changeView(
      !focus && body.view === 'full' && !(inspectingPoints() && meridians.angle === 'local')
        ? 'torso'
        : 'full',
    ),
  )
  for (const b of all('[data-body-view]')) b.onclick = () => changeView(b.dataset.bodyView)
  for (const b of all('[data-sex]'))
    b.onclick = () => {
      const sex = b.dataset.sex
      if (body.state.sex === sex) return
      const specific = sexFor(chosen[0])
      if (inspectingPoints() && meridians.relatedView && meridians.relatedId === 'uterus' && sex === 'male')
        meridians.returnToPoint()
      if (
        inspectingPoints() &&
        ['local', 'wrist', 'indication', 'axis', 'anchor', 'measure'].includes(meridians.angle)
      ) {
        if (specific) chosen[0] = 'heart'
        body.state.sex = sex
        sync(false)
        body.center.copy(body.target)
        body.span = body.desired
        body.angles.copy(body.targetRotation)
        return
      }
      const leaveLocal = specific && body.located
      if (leaveLocal) body.view = 'full'
      if (specific) chosen[0] = 'heart'
      const selectedBone = boneView.selected?.bone.name
      // Compare both subjects from the same direction and at the same zoom.
      const rotation = body.targetRotation.clone()
      const manual = body.manual && !leaveLocal
      const zoom = body.desired / body.start
      const offset = body.target.clone()
      const height = body.modelHeight
      if (manual) {
        body.frame()
        offset.sub(body.target)
      }
      body.state.sex = sex
      sync()
      body.targetRotation.copy(rotation)
      if (manual) {
        body.manual = true
        body.target.add(offset.multiplyScalar(body.modelHeight / height))
        body.desired = body.start * zoom
      }
      if (selectedBone) {
        boneView.select(selectedBone)
        body.targetRotation.copy(rotation)
      }
      // Change framing in the same frame as the mesh, even when paused.
      body.center.copy(body.target)
      body.span = body.desired
    }
  initLayers()
  on('#layers', () => showLayerMenu($('#layer-menu').hidden))
  for (const b of all('[data-bronze]'))
    b.onclick = () => {
      const inMenu = b.closest('#layer-menu')
      setBronze(!body.state.bronze)
      body.state.id = chosen[0]
      body.configure()
      info(true)
      layers()
      if (!inMenu && mobile()) hideDrawers()
      invalidate()
    }
  on('#close-layers', () => showLayerMenu(false))
  on('#all-visible', () => applyPreset('combined', true))
  on('#change-catalogue', () => {
    if (!hasMeridians()) return setStrength('meridians', previous.meridians)
    pointDirectory = !pointDirectory
    meridians.stop()
    if (!pointDirectory && meridians.inLesson) meridians.releaseCamera()
    info()
    invalidate()
  })
  $('#nerve-choice').onchange = (e) => {
    body.nerves.selected = e.target.value
    body.nerves.show(body)
    invalidate()
  }
  on('#layer-presets', (e) => {
    const b = e.target.closest('[data-preset]')
    if (b) applyPreset(b.dataset.preset)
  })
  on('#layer-controls', (e) => {
    const key = e.target.closest('[data-layer]')?.dataset.layer
    if (key) setStrength(key, body.state.layers[key] ? 0 : previous[key])
  })
  // A drag to zero emits many intermediate values. Reopen at the starting
  // opacity, not the last nearly invisible step of the drag.
  let meridianStart
  $('[data-opacity=meridians]').onchange = () => {
    meridianStart = undefined
  }
  $('#layer-controls').addEventListener('input', (e) => {
    const key = e.target.dataset.opacity
    if (!key) return
    if (key === 'meridians') meridianStart ??= body.state.layers.meridians || previous.meridians
    setStrength(key, Number(e.target.value), key === 'meridians' ? meridianStart : undefined)
  })
  on('#collapse', () => {
    if (mobile()) hideDrawers()
    else main.classList.add('collapsed')
  })
  on('#open-list', () => {
    if (inspectingPoints()) meridians.interrupt()
    main.classList.remove('collapsed')
    if (mobile()) {
      main.classList.add('show-list')
      $('#scrim').hidden = false
    }
  })
  on('#scrim', hideDrawers)
  on('#mobile-info', () => {
    if (inspectingPoints()) meridians.interrupt()
    main.classList.add('show-info')
    $('#scrim').hidden = false
  })
  on('#list', (e) => {
    const b = e.target.closest('button')
    if (!b) return
    if (inspectingPoints() && b.dataset.channel) return meridians.channel(b.dataset.channel)
    if (inspectingPoints() && b.dataset.acuPoint) {
      meridians.choose(b.dataset.acuPoint)
      if (b.dataset.symptom) meridians.focusIndication(b.dataset.symptom, true)
      return
    }
    if (b.dataset.bone) return locateBone(byBone.get(b.dataset.bone))
    if (b.dataset.select) choose(b.dataset.select)
    if (b.id === 'clear') {
      $('#search').value = ''
      list()
    }
    if (b.dataset.eye) {
      const o = lookup[b.dataset.eye]
      const visible = !hiddenInBody(o)
      const key = layerFor(o.id)
      if (wholeSystem(o.id)) {
        if (visible) previous[key] = body.state.layers[key]
        body.state.layers[key] = visible ? 0 : previous[key]
      } else {
        if (!body.state.layers[key]) body.state.layers[key] = previous[key]
        for (const k of o.parts) body.state.hidden[visible ? 'add' : 'delete'](k)
      }
      if (focus && visible && o === current()) {
        focus = false
        body.state.focus = false
        loadStudy()
        body.frame()
        info()
      }
      body.configure()
      if (hasMeridians()) meridians.attach()
      updateCapillaries()
      highlight(false)
      createPins()
    }
  })
  $('#search').oninput = list
  all('[data-rate]').forEach(
    (b) =>
      (b.onclick = () => {
        speed = +b.dataset.rate
        setPlay()
      }),
  )
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#layers,#layer-menu,#main3d')) showLayerMenu(false)
  })
  window.addEventListener('keydown', (e) => {
    if ($('dialog[open]:not(#atlas-lab)') || e.isComposing) return
    const shortcut = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'
    if (
      shortcut ||
      (e.key === '/' && !e.target.matches('input[type=text],input[type=search],input:not([type]),textarea'))
    ) {
      e.preventDefault()
      return $('#global-search').click()
    }
    if (lab.active) return
    if (e.key === 'Escape' && meridians?.lens.pin) return meridians.lens.close()
    if (
      e.key === 'Escape' &&
      meridians?.demo.mode &&
      !main.matches('.show-info,.show-list') &&
      $('#layer-menu').hidden
    )
      return meridians.showDemo(null)
    if (e.key === 'Escape' && main.classList.contains('acu-wide')) return meridians.wide(false)
    if (e.key === 'Escape' && meridians?.segment != null) return meridians.setAngle(meridians.angle)
    if (e.target.tagName === 'SELECT') return
    if (
      e.key === 'Escape' &&
      inspectingPoints() &&
      meridians.indication &&
      !main.matches('.show-info,.show-list') &&
      $('#layer-menu').hidden
    )
      return meridians.returnToPoint()
    if (e.key === 'Escape' && inspectingPoints() && meridians.immersive) return meridians.endStudy()
    if (e.key === 'Escape' && !$('#layer-menu').hidden) {
      showLayerMenu(false)
      $('#layers').focus()
      return
    }
    if (e.key === 'Escape' && !main.matches('.show-info,.show-list') && capillaries.visible) {
      capillaries.close()
      return
    }
    if (e.target.tagName === 'INPUT') {
      if (e.key === 'Escape') {
        $('#search').value = ''
        list()
        e.target.blur()
      } else if (
        e.target.id === 'search' &&
        !inspectingPoints() &&
        e.key === 'Enter' &&
        !e.isComposing &&
        !$('#list [data-select]')
      ) {
        $('#list [data-bone]')?.click()
      } else if (inspectingPoints() && e.key === 'Enter' && !e.isComposing) {
        $('#list [data-acu-point]')?.click()
        e.target.blur()
      }
      return
    }
    if (e.code === 'Space' && (e.target.tagName !== 'BUTTON' || !e.target.matches(':focus-visible'))) {
      e.preventDefault()
      if (inspectingPoints() && meridians.demo.mode) meridians.demo.toggle()
      else if (inspectingPoints()) meridians.tour()
      else togglePlay()
    }
    if (e.key === 'Escape') {
      if (main.matches('.show-info,.show-list') || !$('#layer-menu').hidden) hideDrawers()
      else if (boneView.selected) boneView.clear(true)
      else if (focus) observe()
      else if (mode) switchMode(0)
      else reset()
    }
    if (e.key === '+' || e.key === '=') zoom(1.22)
    if (e.key === '-') zoom(1 / 1.22)
  })
  const pointers = new Map()
  let moved = false
  const distance = () => {
    let [a, b] = pointers.values()
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  const local = (e) => {
    const b = canvas.getBoundingClientRect()
    return { x: e.clientX - b.left, y: e.clientY - b.top }
  }
  canvas.oncontextmenu = (e) => e.preventDefault()
  canvas.onwheel = (e) => {
    e.preventDefault()
    const { x, y } = local(e)
    zoom(Math.exp(-T.MathUtils.clamp(e.deltaY * (e.ctrlKey ? 0.012 : 0.002), -0.26, 0.26)), x, y)
  }
  canvas.onpointerleave = () => (boneView.tip.hidden = true)
  canvas.onpointerdown = (e) => {
    boneView.tip.hidden = true
    if (inspectingPoints()) meridians.interrupt()
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, local(e))
    moved = pointers.size > 1
    if (inspectingPoints() && meridians.demo.pose) {
      if (moved) meridians.demo.grab = null
      else if (e.button === 0 && !e.shiftKey) {
        const { x, y } = local(e)
        moved = meridians.demo.beginDrag(e.pointerId, x, y)
      }
    }
  }
  canvas.onpointermove = (e) => {
    if (!pointers.has(e.pointerId)) {
      if (boneView.active && e.pointerType !== 'touch' && tags) {
        const { x, y } = local(e)
        boneView.hover(x, y)
        canvas.style.cursor = boneView.tip.hidden ? '' : 'pointer'
        return
      }
      if (hasMeridians()) {
        const { x, y } = local(e)
        canvas.style.cursor = meridians.view.pick(x, y) ? 'pointer' : ''
      }
      return
    }
    invalidate()
    const point = local(e),
      prev = pointers.get(e.pointerId)
    if (meridians?.demo.drag(e.pointerId, point.x, point.y)) {
      pointers.set(e.pointerId, point)
      return
    }
    const dx = point.x - prev.x,
      dy = point.y - prev.y
    if (pointers.size === 2) {
      const d = distance()
      pointers.set(e.pointerId, point)
      const [a, b] = pointers.values()
      if (d > 10) zoom(distance() / d, (a.x + b.x) / 2, (a.y + b.y) / 2)
      if (mode !== 2) engine.drag(dx * 0.5, dy * 0.5, true)
    } else if (moved || Math.hypot(dx, dy) > 3) {
      moved = true
      pointers.set(e.pointerId, point)
      engine.drag(dx, dy, e.shiftKey || e.buttons === 2)
    }
  }
  function releasePointer(e) {
    pointers.delete(e.pointerId)
    if (meridians?.demo.grab?.id === e.pointerId) meridians.demo.grab = null
  }
  canvas.onpointerup = (e) => {
    releasePointer(e)
    if (!moved && boneView.active) {
      const { x, y } = local(e)
      const hit = boneView.hit(x, y)
      if (hit) return boneView.select(hit.name)
      if (boneView.selected) return boneView.clear(true)
    }
    if (!moved && !focus && mode !== 1) {
      const { x, y } = local(e)
      if (inspectingPoints() && meridians.interceptPick(x, y)) return
      const pin = hasMeridians() && meridians.view.pick(x, y)
      if (pin) {
        if (!pointDirectory) {
          pointDirectory = true
          updateDirectory()
        }
        return meridians.choose(pin.point.code, pin.side, false, pin.site)
      }
      const id = engine.pick(x, y)
      if (id) {
        if (inspectingPoints()) {
          pointDirectory = false
          meridians.releaseCamera()
        }
        choose(id)
        if (mode === 2) observe()
      }
    }
  }
  canvas.onpointercancel = releasePointer
}
on('#help', () => $('#guide').showModal())
on('#close', () => $('#guide').close())
on('#fullscreen', async () => {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen()
    else await document.exitFullscreen()
  } catch {
    toast('请使用浏览器全屏功能')
  }
})
document.onfullscreenchange = () => {
  $('#fullscreen').innerHTML = ic(document.fullscreenElement ? 'Minimize' : 'Maximize')
  $('#fullscreen').dataset.tip = document.fullscreenElement ? '退出全屏' : '全屏显示'
  $('#fullscreen').setAttribute('aria-label', $('#fullscreen').dataset.tip)
}
document.addEventListener('pointerover', (e) => {
  const b = e.target.closest('[data-tip]')
  const el = $('#tooltip')
  if (!b || mobile()) {
    el.hidden = true
    return
  }
  const box = b.getBoundingClientRect()
  el.textContent = b.dataset.tip
  el.hidden = false
  el.style.left = Math.min(innerWidth - 65, Math.max(65, box.x + box.width / 2)) + 'px'
  el.style.top = (box.y < 50 ? box.bottom + 8 : box.top - 38) + 'px'
})
document.addEventListener('pointerdown', () => ($('#tooltip').hidden = true))
function selectMark(name) {
  pinNodes
    .find((p) => p.o.name === name)
    ?.el.querySelector('button')
    ?.click()
}
function locateBone(bone) {
  hideDrawers()
  stopSpin()
  if (boneView.active && boneView.items.some((item) => item.bone === bone)) {
    $('#search').value = ''
    list()
    return boneView.select(bone.name)
  }
  specimen = false
  pointDirectory = false
  chosen[0] = 'skeleton'
  setPreset('skeleton')
  switchMode(0, { index: bone.tab })
  const ticket = sequence
  studyReady.then(() => {
    if (ticket === sequence) boneView.select(bone.name)
  })
}
function openResult({
  bone,
  lab: chapter,
  state: params,
  channel,
  code,
  options = [],
  id,
  mode: next = 0,
  mark,
  tab,
  view,
  supply: trace,
}) {
  hideDrawers()
  if (chapter) return lab.open(chapter, params)
  if (lab.active) lab.dialog.close()
  if (bone) return locateBone(bone)
  setPreset('combined', true)
  if (channel || code) {
    body.state.layers.meridians = 100
    pointDirectory = true
    switchMode(0)
    meridians.open(code || 'all', options)
    if (channel) meridians.channel(channel)
    return
  }
  if (!lookup[id]) return
  body.state.sex = sexFor(id) || body.state.sex
  chosen[next] = id
  if (mark) {
    tags = true
    $('#tags').classList.add('active')
    switchMode(0, view || { index: tab })
    const ticket = sequence
    studyReady.then(() => {
      if (ticket === sequence) selectMark(mark)
    })
    return
  }
  switchMode(next)
  if (trace && perfusion[id]) setXray('supply')
  choose(id)
}
function sceneState() {
  const { layers, sex, hidden, flow, bronze, xray, vesselStyle } = body.state
  const before = { ...(beforeXray?.layers || layers) }
  if (beforeBronze) before.shell = beforeBronze.shell
  return {
    mode,
    id: chosen[mode],
    sex,
    view: body.view,
    detail: focus,
    tab: tabIndex,
    bone: boneView.selected?.bone.name,
    specimen,
    cut: body.heartView === 'open',
    outflow: pinNodes.find((node) => node.selected && node.o.outflow)?.o.name,
    split,
    acu: inspectingPoints() ? location.hash.split('#body/meridians/')[1] : null,
    layers,
    hidden: [...hidden],
    nerve: body.nerves.selected,
    xray,
    bronze,
    vesselStyle,
    before,
    beforeHidden: [...(beforeXray?.hidden || hidden)],
    playing,
    speed,
    t,
    flow,
    tags,
    pose: [...body.target.toArray(), ...body.targetRotation.toArray(), body.desired],
    micro: mode === 2 ? [micro.zoom, micro.yaw, micro.pitch] : null,
    lab: lab.snapshot(),
  }
}
function restoreScene(v) {
  if (lab.active) lab.dialog.close()
  setPreset('combined', true)
  const state = body.state
  state.sex = v.sex
  chosen[v.mode] = v.id
  state.layers = v.before
  state.hidden = v.beforeHidden
  const detail = v.mode === 0 && v.detail
  specimen = v.specimen
  const which =
    detail && v.id === 'heart'
      ? v.cut || v.split > 0
        ? 'open'
        : 'heart'
      : detail
        ? { index: catalogue[v.id]?.[v.tab] ? v.tab : 0 }
        : null
  switchMode(v.mode, which)
  if (v.mode === 2) {
    if (v.detail) {
      focus = true
      sync()
    }
    if (v.micro) {
      micro.zoom = T.MathUtils.clamp(v.micro[0], 0.7, 3.4)
      micro.yaw = v.micro[1]
      micro.pitch = v.micro[2]
    }
  } else if (v.mode === 0) {
    body.view = v.view
    if (v.bronze) setBronze(true)
    if (v.xray) setXray(v.xray)
  }
  state.layers = v.layers
  state.hidden = v.hidden
  body.nerves.selected = v.nerve
  state.vesselStyle = v.vesselStyle
  pointDirectory = !!v.acu && bodyMode() && !!state.layers.meridians
  if (pointDirectory) {
    updateDirectory()
    const [code, ...options] = v.acu.split('/')
    meridians.open(code, options)
  }
  if (detail && revealView()) {
    split = v.split ?? (v.tab !== revealView().outer ? 100 : 0)
  }
  if (v.mode !== 2) sync()
  playing = v.playing
  state.flow = v.flow
  speed = v.speed
  tags = v.tags
  t = v.t
  $('#tags').classList.toggle('active', tags)
  setPlay()
  if (v.mode !== 2 && !v.legacyCut) {
    const restoreCamera = () => {
      body.center.fromArray(v.pose)
      body.target.copy(body.center)
      body.angles.fromArray(v.pose, 3)
      body.targetRotation.copy(body.angles)
      body.desired = body.span = v.pose[5]
      invalidate()
    }
    restoreCamera()
    const ticket = sequence
    studyReady.then(() => {
      if (sequence === ticket) {
        if (v.bone) boneView.select(v.bone, false)
        if (which === 'open' && pinNodes.some(({ o }) => o.outflow && o.name === v.outflow)) selectMark(v.outflow)
        restoreCamera()
      }
    })
  }
  if (v.lab) lab.open(v.lab.id, v.lab.state, v.lab.pose)
}

async function init() {
  renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    stencil: true,
    alpha: true,
    powerPreference: 'high-performance',
  })
  let count = 0
  const jobs = [
    loadGeometry(),
    loadHeart('heart', null, !standalone),
    loadAssembly(),
    loadMuscle(!standalone),
    standalone ? meshBytes('pulmonary') : null,
    standalone ? meshBytes('organ-beds') : null,
  ]
  const total = jobs.filter(Boolean).length
  const [geo, heart, assembly, muscle, pulmonary, beds] = await Promise.all(
    jobs.map(async (job) => {
      if (!job) return null
      const result = await job
      if (!$('#loading button'))
        $('#loading').lastChild.textContent = '正在载入人体模型 ' + ++count + ' / ' + total
      return result
    }),
  )
  geo.muscle = muscle.high
  body = new Body(geo, { heart }, assembly, muscle, invalidate)
  boneView = new BoneView(body, invalidate, locateBone, () => {
    specimen = !specimen
    sync()
  })
  supply = new SupplyPanel(
    body.network,
    () => {
      if (mobile()) hideDrawers()
    },
    () => {
      if (!playing || !body.state.flow) togglePlay()
    },
  )
  if (pulmonary) body.network.plexus = new PulmonaryPlexus(body, pulmonary)
  body.network.beds = new OrganBeds(beds)
  let queued = false
  streaming = streamDetails(body, () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      if (mode !== 2) body.configure()
      updateCapillaries()
      invalidate()
    })
  })
  capillaries = new Capillaries(body, hideDrawers, invalidate, streaming, {
    toggle: togglePlay,
    playing: () => playing && body.state.flow,
  })
  for (const toggle of all('.cap-toggle')) {
    toggle.onclick = () =>
      setStrength('capillaries', body.state.layers.capillaries ? 0 : previous.capillaries)
  }
  micro = new Micro()
  pics = previews(geo, micro, body.hearts, body.network)
  resize()
  ready = true
  bind()
  lab = new TeachingLab(
    body,
    () => meridians?.view,
    () => $('#scene-share').click(),
    invalidate,
  )
  on('#lab-open', () => lab.open(inspectingPoints() ? 'point' : 'section'))
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-lab-point]')) lab.open('point')
  })
  on('#global-search', searchDialog(body, openResult))
  const share = sceneDialog(restoreScene)
  on('#scene-share', () => share(sceneState()))
  function openLesson() {
    if (location.hash.startsWith('#scene/')) {
      const scene = decodeScene(location.hash)
      if (scene) return restoreScene(scene)
      toast('无法识别教学场景，已返回人体视图')
      return switchMode(0)
    }
    if (lab.active) lab.dialog.close()
    if (location.hash.startsWith('#body/') && !location.hash.startsWith('#body/meridians/'))
      setPreset('combined', true)
    const [section, key, ...options] = location.hash.slice(1).split('/')
    const female = key === 'female' || options.includes('female')
    body.state.sex = sexFor(section === 'body' ? key : section) || (female ? 'female' : 'male')
    if (section === 'meridians' || (section === 'body' && key === 'meridians')) {
      const code = section === 'meridians' ? key : options.shift()
      setXray(null)
      body.state.layers.meridians = body.state.layers.meridians || previous.meridians
      pointDirectory = true
      setBronze(options.includes('bronze'))
      switchMode(0)
      meridians.open(code || 'all', options)
      body.center.copy(body.target)
      body.angles.copy(body.targetRotation)
      body.span = body.desired
      return
    }
    pointDirectory = false
    setBronze(false)
    if (section === 'flow' && groups[1].some((o) => o.id === key)) {
      chosen[1] = key
      switchMode(1)
      body.frame(false)
      return
    }
    setXray(null)
    if (section === 'body' && ['full', 'torso', 'face'].includes(key)) {
      const vascular =
        key !== 'face' && options.some((item) => ['vascular', 'cast', 'arteries'].includes(item))
      const preset = matchPreset(body.state.layers)
      chosen[0] = key === 'face' ? 'skin' : vascular ? 'aorta' : 'heart'
      if (key === 'face') setPreset('skin')
      else if (vascular) {
        setPreset('vascular')
        body.state.vesselStyle = options.find((item) => item === 'arteries' || item === 'cast')
      } else if (wholeSystem(preset) || preset === 'vascular') setPreset('combined')
      switchMode(0)
      body.view = key
      sync()
      body.frame(false)
      return
    }
    const region = inBodyAddress()
    if (region) {
      chosen[0] = region
      switchMode(0)
      // Existing organ lesson bookmarks still lead to their supply demonstration.
      if (perfusion[region] && (options.includes('supply') || options.includes('vessels'))) setXray('supply')
      choose(region)
      body.frame(false)
      return
    }
    const page = route()
    if (!page) return switchMode(0)
    chosen[0] = page[0]
    if (wholeSystem(page[0])) setPreset(page[0])
    const pair = windowView(page[0], page[1])
    const inside = pair && key && key !== 'female' && (key === 'lining' || page[1] !== pair.outer)
    if (page[0] === 'heart') switchMode(0, page[1])
    else switchMode(0, { index: page[1], split: inside ? 100 : 0 })
    body.frame(false)
  }
  openLesson()
  window.addEventListener('hashchange', openLesson)
  new ResizeObserver(resize).observe(stage)
  $('#loading').remove()
  last = performance.now()
  requestAnimationFrame(animate)
}
init().catch((err) => {
  console.error(err)
  const el = $('#loading')
  el.textContent = /WebGL/i.test(err.message)
    ? '浏览器未能启动 WebGL 2，请检查图形加速设置。'
    : '基础模型载入失败，请检查网络或资源文件。'
  const retry = document.createElement('button')
  retry.textContent = '重新载入'
  retry.onclick = () => location.reload()
  el.append(retry)
})
