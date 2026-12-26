import songs from './meridian-songs.json' with { type: 'json' }
// Single-character suggestions are derived from pypinyin 0.56.0 (MIT).
// Point-level readings always take precedence over isolated characters.
import sounds from './meridian-sounds.json' with { type: 'json' }
import atlas from './meridians.json' with { type: 'json' }

const changes = {
  ST: '歌从头维、下关、颊车起，今序从承泣起，头维列 ST8。',
  BL: '歌中附分至秩边列于承扶之前，今序先列承扶至委中，再列背部第二侧线。',
  TE: '歌末先列丝竹，今序耳门在丝竹空之前。',
  LR: '歌题十三穴，今序十四穴。歌中“羊矢”与今名急脉的关系可对读原书。',
  GV: '歌题二十七穴，今序增列中枢。本图谱另列印堂 GV24+，不计入歌题。',
  LI: '古歌“五里”“禾髎”在今序中称手五里、口禾髎。',
  GB: '歌中两处“窍阴”按位置分别对照头窍阴、足窍阴。',
  CV: '歌中“中上脘”连读，今序分列中脘、上脘。',
}
export function readingOf(word) {
  const key = word.trim()
  if (!key) return '输入穴名或单字，亦可点选歌诀中的字。'
  const point = atlas.points.find((q) => q.name === key)
  if (point) return point.name + ' · ' + point.pinyin + ' ' + point.code
  return (
    Array.from(key)
      .filter((c) => /[一-鿿]/.test(c))
      .map((c) => c + ' ' + (sounds[c] || '未收录'))
      .join('　') || '请输入汉字'
  )
}

function ancientSong(code) {
  const song = songs[code]
  const chars = [...song]
    .map((c) => (sounds[c] ? `<button data-word="${c}" title="${sounds[c]}">${c}</button>` : c))
    .join('')
  return `<details class="acu-song"><summary>《针灸大成》穴歌 · 古今对读</summary>
  <p>${chars}</p>
  <small>据卷六、卷七及异本整理，补缺字、调整标点。${changes[code] || '歌中部分穴名有省称，今序见下方穴名表。'}</small>
  ${bookLink(code)}</details>`
}
import { order } from './meridian-courses.js'

export const period = (hour) => Math.floor(((hour + 21) % 24) / 2)
const branch = '寅卯辰巳午未申酉戌亥子丑'
const pad = (n) => String(n % 24).padStart(2, '0')
export const clockTime = (minute) =>
  pad(Math.floor(minute / 60)) + '∶' + String(Math.floor(minute) % 60).padStart(2, '0')
export const timeOfDay = (date) => date.getHours() * 60 + date.getMinutes()
export const phaseOfDay = (minute) => ((minute + 60) % 120) / 120
export function clockLabel(index, groups) {
  const start = 3 + index * 2
  return `${branch[index]}时 · ${groups.get(order[index]).name.slice(3)} <small>${pad(start)}–${pad(start + 2)} 时</small>`
}
export function clockPanel(index, groups, playing, rate, minute) {
  return `<section class="acu-clock"><h3>十二时辰 <output for="acu-time">${clockTime(minute)}</output><small>传统配属</small></h3>
 <strong>${clockLabel(index, groups)}</strong>
 <input id="acu-time" aria-label="时辰" aria-valuetext="${clockTime(minute)}" type="range" min="0" max="1439" step="1" value="${Math.floor(minute)}">
 <div class="acu-branches">${order.map((c, i) => `<button title="${groups.get(c).name}" data-time="${i}" aria-pressed="${index === i}">${branch[i]}</button>`).join('')}</div>
 <div class="acu-chips"><button data-act="now">现在</button><button data-act="clock">${playing ? '暂停' : '播放'}</button><button data-act="pace">${rate}×</button></div>
 <small>拖动时刻，金色标记沿经线演示顺序。</small>
 ${!groups.get(order[index]).entries.length ? '<small>本版未收此经，切到 419 可查看。</small>' : ''}</section>`
}

// Original short study cues. The sequence underneath always comes from the selected edition.
const cues = {
  LU: '中府云门胸前起，沿臂至手少商止。',
  LI: '商阳起行过合谷，循臂至面达迎香。',
  ST: '承泣起行经胸腹，足三里下至厉兑。',
  SP: '隐白起足循腿内，过腹上胸至大包。',
  HT: '极泉腋下少海肘，神门过腕达少冲。',
  SI: '少泽后溪手外侧，循肩上面至听宫。',
  BL: '睛明上头循背下，委中昆仑至足外。',
  KI: '涌泉足底太溪踝，沿腹上胸至俞府。',
  PC: '天池胸前入臂内，内关劳宫达中冲。',
  TE: '关冲起手过外关，绕耳至眉丝竹空。',
  GB: '瞳子髎起绕耳行，肩井环跳足窍阴。',
  LR: '大敦起足过太冲，章门期门至胁胸。',
  GV: '长强沿背过大椎，百会越顶至龈交。',
  CV: '会阴沿腹过神阙，膻中天突至承浆。',
}
export function bookLink(channel) {
  const second = ['PC', 'TE', 'GB', 'LR', 'CV', 'GV'].includes(channel)
  return `<a class="acu-source-link" href="https://www.shidianguji.com/book/CADAL02093067/chapter/${second ? '1laxhtx0bftvt' : '1laxhtr82tr17'}" target="_blank" rel="noopener noreferrer">《针灸大成》卷${second ? '七' : '六'} · 查看原书 ↗</a>`
}
export function readingPanel(group, p, reading, classical) {
  const reader = `<div class="acu-pronounce"><input id="acu-word" aria-label="穴名或单字查音" maxlength="8" placeholder="查读音，如 郄、膻中"><output id="acu-sound">${readingOf('')}</output>
  <small>多音字列常见读音，穴名以整词标音为准。</small></div>`
  if (!cues[group.code]) return reader
  return `<div class="acu-reader"><h3>${group.name} · 穴序记忆</h3>
 ${ancientSong(group.code)}${reader}<p>${cues[group.code]}<small>自编助记 · 全经起止</small></p>
 <div class="acu-chips"><button data-act="recite" aria-pressed="${reading}">${reading ? '停止带读' : '逐穴带读'}</button><button data-act="say">读本穴</button></div>
 <small id="acu-speech">${classical ? '按本版收录的今名顺序' : '按现代穴序'} · 可点选定位</small>
 <div class="acu-verse">${group.entries.map((q) => `<button data-read-point="${q.code}" aria-pressed="${q === p}"><span>${q.pinyin}</span>${q.name}</button>`).join('')}</div>
 </div>`
}
