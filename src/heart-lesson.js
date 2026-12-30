import './heart-lesson.css'
import { $, ic } from './ui'
import chapters from './heart-chapters.json'

const clock = (seconds) => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')

// For the offline atlas keep the movie inert until the learner opens it.
// Decode in bounded blocks, including in browsers without fromBase64.
function movieSource() {
  const inline = $('#heart-film-data')
  if (!inline) return './lessons/heart-automaticity.mp4'
  const data = inline.textContent
  const parts = []
  for (let i = 0; i < data.length; i += 262144) {
    const block = data.slice(i, i + 262144)
    if (Uint8Array.fromBase64) parts.push(Uint8Array.fromBase64(block))
    else {
      const bytes = atob(block)
      const slice = new Uint8Array(bytes.length)
      for (let j = 0; j < bytes.length; j++) slice[j] = bytes.charCodeAt(j)
      parts.push(slice)
    }
  }
  return URL.createObjectURL(new Blob(parts, { type: 'video/mp4' }))
}

function iconButton(button, icon, label) {
  button.innerHTML = ic(icon, 18)
  button.title = label
  button.setAttribute('aria-label', label)
}

export class HeartLesson {
  constructor(panel, close, redraw) {
    this.redraw = redraw
    this.panel = panel
    this.slot = document.createComment('器官特写')
    panel.before(this.slot)
    const dialog = (this.dialog = document.createElement('dialog'))
    dialog.id = 'heart-lab'
    dialog.setAttribute('aria-label', '心脏微观原理')
    document.body.append(dialog)
    panel
      .querySelector('.cap-head')
      .insertAdjacentHTML(
        'beforeend',
        `<button id="heart-sources" hidden>${ic('BookOpen', 16)}参考资料</button>`,
      )
    panel.insertAdjacentHTML(
      'beforeend',
      `
      <aside id="heart-topics" aria-label="微观专题" hidden>
        <h3>微观专题</h3>
        <button id="heart-film-tab">${ic('CirclePlay', 19)}心脏为什么能持续跳动？</button>
        <div id="heart-chapters" role="group" aria-label="视频章节">
          ${chapters
            .map(
              ({ name, time }, i) =>
                `<button data-beat="${i}"><span>${name}</span><time>${clock(time)}</time></button>`,
            )
            .join('')}
        </div>
        <button id="heart-model-tab">${ic('Box', 19)}心肌收缩<span>3D 交互</span></button>
        <p>三维教学示意<br>时长、尺寸及颜色经过调整</p>
      </aside>
      <div id="heart-cinema" hidden>
        <div class="film-stage">
          <video playsinline preload="none" aria-label="心脏为什么能持续跳动？普通话讲解，含中文字幕"></video>
          <button id="film-replay" aria-label="播放视频" hidden>${ic('Play', 28)}</button>
          <button id="film-retry" hidden>影片加载失败，点击重试</button>
        </div>
        <div class="film-controls">
          <input type="range" id="film-seek" aria-label="视频进度" min="0" max="1" value="0" step="0.1">
          <button id="film-play"></button>
          <span id="film-clock"></span>
          <select id="film-rate" aria-label="视频倍速">
            ${[0.5, 0.75, 1, 1.25, 1.5, 2].map((n) => `<option value="${n}"${n === 1 ? ' selected' : ''}>${n}×</option>`).join('')}
          </select>
          <button id="film-sound"></button>
          <button id="film-expand" aria-label="全屏观看">${ic('Maximize', 17)}</button>
        </div>
      </div>
      <dialog id="heart-notes" aria-label="讲解依据">
        <div><b>讲解依据</b><button aria-label="关闭资料">${ic('X', 18)}</button></div>
        <p>本片讲解正常窦性心律。起搏细胞膜电位曲线代表单细胞电活动，不同于体表心电图。图中的阈值为近似值，离子数量、通道构象与传播时长均作了简化。</p>
        <p>舒张期的自动去极化由多种膜电流和细胞内钙循环共同促成。片中放大了 HCN4 通道和 L 型钙通道。心室肌细胞兴奋后，钙信号触发肌丝滑动。</p>
        <p>分子表面依据 RCSB PDB 数据重建。金色定位点连接心脏与组织放大窗，肌节旁的虚线标记收缩前的位置。</p>
        <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC8382116/" target="_blank" rel="noopener">窦房结起搏与细胞内钙循环 ↗</a>
        <a href="https://www.nhlbi.nih.gov/health/conduction-disorders" target="_blank" rel="noopener">美国国家心肺血液研究所 · 正常传导顺序 ↗</a>
        <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC10435365/" target="_blank" rel="noopener">心肌生理学与兴奋收缩耦联 ↗</a>
        <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC9527910/" target="_blank" rel="noopener">心肌细胞的能量供应 ↗</a>
        <a href="https://www.rcsb.org/structure/6GYN" target="_blank" rel="noopener">人 HCN4 通道 · 6GYN ↗</a>
        <a href="https://www.rcsb.org/structure/8HLP" target="_blank" rel="noopener">人 L 型钙通道 · 8HLP ↗</a>
        <a href="https://www.rcsb.org/structure/6KN8" target="_blank" rel="noopener">心肌细肌丝 · 6KN8 ↗</a>
        <a href="https://www.rcsb.org/structure/8EFH" target="_blank" rel="noopener">心肌肌球蛋白复合物 · 8EFH ↗</a>
      </dialog>`,
    )
    this.cinema = $('#heart-cinema')
    const video = (this.video = this.cinema.querySelector('video'))
    const progress = $('#film-seek')
    this.buttons = [...panel.querySelectorAll('[data-beat]')]
    this.buttons.forEach((btn, i) => {
      btn.onclick = () => this.watch(chapters[i].time)
    })
    const toggle = () => (video.paused ? this.play() : video.pause())
    $('#heart-film-tab').onclick = () => this.watch()
    $('#heart-model-tab').onclick = () => this.select(false)
    $('#film-play').onclick = $('#film-replay').onclick = video.onclick = toggle
    progress.oninput = () => {
      if (!Number.isFinite(video.duration)) return
      video.currentTime = +progress.value
      this.sync()
    }
    $('#film-sound').onclick = () => {
      video.muted = !video.muted
    }
    video.onvolumechange = () =>
      iconButton($('#film-sound'), video.muted ? 'VolumeX' : 'Volume2', video.muted ? '取消静音' : '静音')
    video.onvolumechange()
    $('#film-rate').onchange = (event) => {
      video.playbackRate = +event.target.value
    }
    $('#film-expand').onclick = async () => {
      if (document.fullscreenElement === this.cinema) return document.exitFullscreen()
      if (this.cinema.requestFullscreen) {
        try {
          return await this.cinema.requestFullscreen()
        } catch {
          /* iOS uses video fullscreen */
        }
      }
      video.webkitEnterFullscreen?.()
    }
    this.cinema.onfullscreenchange = () => {
      const full = document.fullscreenElement === this.cinema
      iconButton($('#film-expand'), full ? 'Minimize' : 'Maximize', full ? '退出全屏' : '全屏观看')
    }
    video.onloadedmetadata = video.ontimeupdate = () => this.sync()
    video.onplay = video.onpause = video.onended = () => this.syncPlay()
    video.onerror = () => {
      $('#film-retry').hidden = false
      this.syncPlay()
    }
    $('#film-retry').onclick = () => {
      $('#film-retry').hidden = true
      video.load()
      this.play()
    }
    const notes = $('#heart-notes')
    $('#heart-sources').onclick = () => {
      video.pause()
      notes.showModal()
    }
    notes.querySelector('button').onclick = () => notes.close()
    dialog.oncancel = (event) => {
      event.preventDefault()
      close()
    }
    dialog.onkeydown = (event) => {
      if (
        notes.open ||
        !this.watching ||
        event.target.matches('select,input') ||
        event.ctrlKey ||
        event.metaKey
      )
        return
      if (event.code === 'Space' && !event.target.matches('button:focus-visible')) {
        event.preventDefault()
        toggle()
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        video.currentTime = Math.max(0, video.currentTime + (event.key === 'ArrowLeft' ? -5 : 5))
      }
    }
  }
  open() {
    this.dialog.append(this.panel)
    $('#heart-topics').hidden = $('#heart-sources').hidden = false
    this.dialog.showModal()
    this.dialog.scrollTop = 0
    this.watch(0)
  }
  select(film) {
    if (!film) {
      this.video.pause()
      this.dialog.scrollTop = 0
    }
    this.watching = film
    this.cinema.hidden = !film
    $('#cap-field').hidden = this.panel.querySelector('.cap-info').hidden = film
    $('#heart-film-tab').setAttribute('aria-pressed', String(film))
    $('#heart-model-tab').setAttribute('aria-pressed', String(!film))
    $('#cap-title').textContent = film ? '心脏微观原理' : '心肌收缩'
    this.sync()
    this.redraw()
  }
  watch(time) {
    this.select(true)
    this.dialog.scrollTop = 0
    if (!this.video.src) {
      this.video.poster = window.__heartPoster || './lessons/heart-automaticity.jpg'
      this.video.src = movieSource()
    }
    if (time != null) this.video.currentTime = time
    this.sync()
    this.play()
  }
  play() {
    this.video.play().catch(() => this.syncPlay())
    this.syncPlay()
  }
  syncPlay() {
    const paused = this.video.paused
    iconButton($('#film-play'), paused ? 'Play' : 'Pause', paused ? '播放视频' : '暂停视频')
    $('#film-replay').hidden = !paused || !!this.video.error
  }
  sync() {
    const { currentTime, duration } = this.video
    const seek = $('#film-seek')
    if (Number.isFinite(duration)) {
      seek.max = duration
      seek.value = currentTime
      seek.style.setProperty('--film-fill', (currentTime / duration) * 100 + '%')
    }
    const stamp = clock(currentTime) + ' / ' + (Number.isFinite(duration) ? clock(duration) : '–:––')
    $('#film-clock').textContent = stamp
    seek.setAttribute('aria-valuetext', stamp)
    const active = this.watching ? chapters.findLastIndex(({ time }) => currentTime + 0.02 >= time) : -1
    if (this.active === active) return
    this.active = active
    this.buttons.forEach((btn, i) => btn.setAttribute('aria-current', i === active ? 'step' : 'false'))
  }
  close() {
    if (!this.dialog.open) return
    this.select(false)
    $('#heart-notes').close()
    this.dialog.close()
    this.slot.after(this.panel)
    $('#heart-topics').hidden = $('#heart-sources').hidden = true
  }
}
