import { groups } from './data'
import { defaultLayers } from './layers'
import { allNerves } from './nerves'
import { sexFor } from './female'
import { ic, playbackRates } from './ui'
import { bpmLimits, heartRate } from './cardiac-cycle'

const prefix = '#scene/1/'
const bounded = (n, a, b) => Number.isFinite(n) && n >= a && n <= b
function layerValues(values) {
  const result = defaultLayers()
  for (const key in result) if (bounded(values?.[key], 0, 100)) result[key] = values[key]
  return result
}
const parts = new Set(groups[0].flatMap((o) => o.parts))
const subset = (items) => new Set(Array.isArray(items) ? items.filter((k) => parts.has(k)) : [])
export function encodeScene(data) {
  const json = JSON.stringify(data, (_, v) => (typeof v === 'number' ? +v.toFixed(5) : v))
  return (
    prefix +
    btoa(String.fromCharCode(...new TextEncoder().encode(json)))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '')
  )
}
export function decodeScene(url) {
  const hash = url.trim().split('#')[1]
  if (!hash || hash.length > 12000 || !('#' + hash).startsWith(prefix)) return
  try {
    const bytes = atob(
      hash
        .slice(prefix.length - 1)
        .replaceAll('-', '+')
        .replaceAll('_', '/'),
    )
    const v = JSON.parse(new TextDecoder().decode(Uint8Array.from(bytes, (c) => c.charCodeAt(0))))
    if (!v || ![0, 1, 2].includes(v.mode) || !groups[v.mode].some((o) => o.id === v.id)) return
    const pose = v.pose
    if (
      !Array.isArray(pose) ||
      pose.length !== 6 ||
      !pose.every((n) => bounded(n, -20000, 20000)) ||
      pose[5] < 1
    )
      return
    const t = bounded(v.t, 0, 1e7) ? v.t : 0
    // Old axis-based heart lessons open the fixed cutaway from the front.
    const legacyCut = v.id === 'heart' && v.detail === true && ['x', 'y', 'z'].includes(v.section?.axis)
    // Old wipes stored the exterior tab and a percentage. Restore the
    // predominant view as a complete specimen without loading both models.
    let tab = Number.isInteger(v.tab) ? v.tab : 0
    if (bounded(v.split, 0, 100) && ['lung', 'stomach', 'kidney', 'spleen', 'bladder', 'uterus', 'adrenal'].includes(v.id))
      tab = v.split >= 50 ? 1 : 0
    if (v.id === 'trachea' && tab === 0 && bounded(v.split, 50, 100)) tab = 2
    return {
      mode: v.mode,
      id: v.id,
      pose,
      sex: sexFor(v.id) || (v.sex === 'female' ? 'female' : 'male'),
      view: ['full', 'torso', 'face', 'local'].includes(v.view) ? v.view : 'torso',
      detail: v.detail === true,
      tab,
      cut: v.cut === true || legacyCut || (v.id === 'heart' && bounded(v.split, 1, 100)),
      outflow: typeof v.outflow === 'string' && v.outflow.length <= 5 ? v.outflow : null,
      legacyCut,
      bone: v.id === 'skeleton' && typeof v.bone === 'string' ? v.bone : null,
      specimen: v.id === 'skeleton' && v.specimen === true,
      acu:
        typeof v.acu === 'string' && /^[\w.,+%\/-]{1,2000}$/.test(v.acu) && !/%(?![0-9A-Fa-f]{2})/.test(v.acu)
          ? v.acu
          : null,
      layers: layerValues(v.layers),
      hidden: subset(v.hidden),
      nerve: allNerves.includes(v.nerve) ? v.nerve : '',
      xray: v.xray === 'organs' ? 'organs' : null,
      bronze: v.bronze === true,
      before: layerValues(v.before),
      beforeHidden: subset(v.beforeHidden),
      vesselStyle: ['cast', 'arteries'].includes(v.vesselStyle) ? v.vesselStyle : null,
      t,
      speed: playbackRates.includes(v.speed) ? v.speed : 1,
      bpm: Number.isInteger(v.bpm) && bounded(v.bpm, bpmLimits.min, bpmLimits.max) ? v.bpm : heartRate,
      cardiacTime: bounded(v.cardiacTime, 0, 1e7) ? v.cardiacTime : t,
      playing: v.playing === true,
      flow: v.flow === true,
      tags: v.tags !== false,
      micro:
        Array.isArray(v.micro) && v.micro.length === 3 && v.micro.every((n) => bounded(n, -20000, 20000))
          ? v.micro
          : null,
      lab: typeof v.lab?.id === 'string' && v.lab.state && typeof v.lab.state === 'object' ? v.lab : null,
    }
  } catch {
    return
  }
}

export function sceneDialog(restore) {
  const dialog = document.createElement('dialog')
  dialog.className = 'atlas-popup'
  dialog.id = 'scene-dialog'
  dialog.setAttribute('aria-label', '分享教学场景')
  const offline = location.protocol === 'file:'
  dialog.innerHTML = `<div class="popup-head"><b>分享教学场景</b><button aria-label="关闭分享">${ic('X')}</button></div>
 <p>${offline ? '复制场景码，在另一台设备的同版本图谱中打开「分享」并粘贴。' : '将链接发给能访问当前站点的同学，打开即可恢复视角、图层和教学进度。'}</p>
 <textarea aria-label="教学场景链接或场景码" spellcheck="false"></textarea>
 <div class="popup-buttons"><button id="scene-import">载入粘贴的场景</button><button id="scene-copy">复制${offline ? '场景码' : '链接'}</button></div><p role="status"></p>`
  document.getElementById('app').append(dialog)
  const area = dialog.querySelector('textarea'),
    status = dialog.querySelector('[role=status]')
  dialog.querySelector('.popup-head button').onclick = () => dialog.close()
  dialog.querySelector('#scene-copy').onclick = async () => {
    area.select()
    try {
      await navigator.clipboard.writeText(area.value)
      status.textContent = '已复制'
    } catch {
      status.textContent = '内容已选中，请使用系统复制功能。'
    }
  }
  dialog.querySelector('#scene-import').onclick = () => {
    const snapshot = decodeScene(area.value)
    if (!snapshot) {
      status.textContent = '场景码无效或版本不匹配。'
      return
    }
    dialog.close()
    restore(snapshot)
  }
  return (state) => {
    area.value = (offline ? '' : location.href.split('#')[0]) + encodeScene(state)
    status.textContent = ''
    dialog.showModal()
    area.focus()
    area.select()
  }
}
