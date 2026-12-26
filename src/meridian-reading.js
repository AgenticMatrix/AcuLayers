import { order } from './meridian-courses.js'

export const period = (hour) => Math.floor(((hour + 21) % 24) / 2)
const branch = '寅卯辰巳午未申酉戌亥子丑'
const pad = (n) => String(n % 24).padStart(2, '0')
export function clockPanel(index, groups, playing, rate) {
  const start = 3 + index * 2
  return `<section class="acu-clock"><h3>十二时辰 <small>传统配属</small></h3>
 <strong>${branch[index]}时 · ${groups.get(order[index]).name.slice(3)} <small>${pad(start)}–${pad(start + 2)} 时</small></strong>
 <input id="acu-time" aria-label="时辰" type="range" min="0" max="11" step="1" value="${index}">
 <div class="acu-branches">${order.map((c, i) => `<button title="${groups.get(c).name}" data-time="${i}" aria-pressed="${index === i}">${branch[i]}</button>`).join('')}</div>
 <div class="acu-chips"><button data-act="now">现在</button><button data-act="clock">${playing ? '暂停' : '播放'}</button><button data-act="pace">${rate}×</button></div>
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
  if (!cues[group.code]) return ''
  return `<div class="acu-reader"><h3>${group.name} · 穴序记忆</h3>
 <p>${cues[group.code]}<small>自编助记 · 全经起止</small></p>
 <div class="acu-chips"><button data-act="recite" aria-pressed="${reading}">${reading ? '停止带读' : '逐穴带读'}</button><button data-act="say">读本穴</button></div>
 <small id="acu-speech">${classical ? '按本版收录的今名顺序' : '按现代穴序'} · 可点选定位</small>
 <div class="acu-verse">${group.entries.map((q) => `<button data-read-point="${q.code}" aria-pressed="${q === p}"><span>${q.pinyin}</span>${q.name}</button>`).join('')}</div>
 ${bookLink(group.code)}<small>古歌穴序和今名可能有异，以上为本图谱助记。</small></div>`
}
