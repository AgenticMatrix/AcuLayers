import { ic } from './ui'
import { cunReference } from './meridians.json' with { type: 'json' }

// GuanXue marks a few words with Markdown emphasis. Treat all other text as plain text.
function prose(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
}

const reference = `<details class="acu-cun">
  <summary>同身寸与骨度分寸速查</summary>
  <small>按本人指寸折量</small>
  <dl>${cunReference.map(({ label, value, note }) => `<dt>${prose(label)}<b>${prose(value)}</b></dt><dd>${prose(note)}</dd>`).join('')}</dl>
</details>`

function chain(group, point) {
  const items = group.entries
  const index = items.indexOf(point)
  const start = Math.max(0, Math.min(index - 1, items.length - 4))
  const step = (dir, label, icon) =>
    `<button data-neighbor="${dir}" aria-label="${label}" ${items[index + dir] ? '' : 'disabled'}>${ic(icon, 15)}</button>`
  return `<div class="acu-chain">
   <div class="heading"><h3>${group.classical ? '本组对照' : group.code === 'EX' ? '经外奇穴' : '同经循行穴位链'}</h3>
     <div>${step(-1, '前一穴', 'ChevronLeft')}<span>${index + 1} / ${items.length}</span>${step(1, '后一穴', 'ChevronRight')}</div>
   </div>
   <progress aria-label="穴位顺序" max="${items.length}" value="${index + 1}"></progress>
   <div class="acu-neighbors">${items
     .slice(start, start + 4)
     .map(
       (q) =>
         `<button data-nearby="${q.code}" aria-pressed="${q === point}">${q.name}<small>${q.code}</small></button>`,
     )
     .join('')}</div>
 </div>`
}

export function guideContent(group, point) {
  const loc = point.locating
  const block = (label, text, kind = '') =>
    `<div class="acu-passage ${kind}"><h3>${label}</h3><p>${prose(text)}</p></div>`
  const rule = group.locatingRule ? block('经脉寻穴基准', group.locatingRule) : ''
  const methods = `
   <div class="acu-posture"><span>取穴体位</span><strong>${prose(loc.posture)}</strong></div>
   ${block(point.clause === '补充' ? '传统区域参照' : '标准体表定位', loc.locate)}
   ${loc.renji ? block('《人纪》取穴巧法与要诀', loc.renji, 'renji') : ''}
   ${loc.reference ? block('骨度分寸 · ' + loc.reference, '天府至尺泽分作 6 等份。由天府向肘部数第 1 格为侠白，距尺泽还有 5 格。标尺按模型比例绘制。', 'renji') : ''}
   ${loc.caution ? block('古训提示', loc.caution, 'caution') : ''}
   ${reference}
   ${chain(group, point)}
   ${block('取穴参照', loc.guideFormula)}
   ${rule}
 `

  return `<div class="acu-guide-head">
   <span>${(point.sites ? '组合穴位' : point.bilateral ? '左右双穴' : '正中单穴') + (point.specialTag ? ' · ' + prose(point.specialTag) : '')}</span>
   <button id="acu-jump" aria-label="查看相邻穴位">相邻穴位${ic('ChevronDown', 13)}</button>
   <button id="acu-replay" aria-label="重演穴位定位">${ic('RotateCcw', 14)}重演</button>
 </div>${methods}`
}
