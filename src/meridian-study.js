// Proportional landmarks. Each ruler is a local teaching aid, never a
// conversion from screen pixels to physical units.
// Offsets are in local proportional units from the first endpoint. Intercostal
// labels are references only. Their positions follow the ribs, not equal ticks.
const scale = (a, b, count, title, offsets = {}, refs = []) => ({
  a,
  b,
  count,
  title,
  offsets,
  codes: [a, ...Object.keys(offsets), ...refs, b],
})
export const scales = [
  scale('LU3', 'LU5', 6, '上臂前面', { LU4: 1 }),
  scale('LU5', 'LU9', 12, '前臂桡侧', { LU6: 5, LU7: 10.5, LU8: 11 }),
  scale('PC3', 'PC7', 12, '肘横纹至腕横纹', { PC4: 7, PC5: 9, PC6: 10 }),
  scale('LI5', 'LI11', 12, '前臂外侧', { LI6: 3, LI7: 5, LI8: 8, LI9: 9, LI10: 10 }),
  scale('HT3', 'HT7', 12, '前臂尺侧', { HT4: 10.5, HT5: 11, HT6: 11.5 }),
  scale('CV8', 'CV16', 8, '脐至胸剑联合', { CV9: 1, CV10: 2, CV11: 3, CV12: 4, CV13: 5, CV14: 6, CV15: 7 }),
  scale('CV2', 'CV8', 5, '耻骨联合上缘至脐', { CV3: 1, CV4: 2, CV5: 3, CV6: 3.5, CV7: 4 }),
  scale('CV16', 'CV22', 9, '胸骨正中', {}, ['CV17', 'CV18', 'CV19', 'CV20', 'CV21']),
  scale('ST35', 'ST41', 16, '小腿前面', { ST36: 3, ST37: 6, ST38: 8, ST39: 9, ST40: 8 }),
  scale('EX-LE8', 'SP9', 13, '小腿内侧', { SP6: 3, SP7: 6, SP8: 10 }, ['SP5']),
]
export function scaleFor(point) {
  const i = scales.findIndex((s) => s.codes.includes(point.code))
  if (i >= 0) return i
  if (['下肢', '足部'].includes(point.region)) return ['KI', 'LR', 'SP'].includes(point.channel) ? 9 : 8
  if (['上肢', '手部'].includes(point.region)) return point.pos[1] > 1110 ? 0 : 2
  return point.pos[1] > 1240 ? 7 : point.pos[1] > 1010 ? 5 : 6
}
export function sourceFor(p) {
  if (p.clause === '补充') return '补充条目 · 传统名称及区域参照'
  return (p.channel === 'EX' ? 'GB/T 40997—2021' : 'GB/T 12346—2021') + ' · ' + p.clause
}
export function passageFor(group, lesson, route) {
  const classic =
    route?.quote || (['GV', 'CV'].includes(group.code) && !route) ? '《难经·二十八难》' : '《灵枢·经脉》'
  const quote = route ? route.quote : lesson?.quote
  if (!quote) return route ? '<p>循行参考《灵枢·经脉》十五络脉相关段落。</p>' : ''
  return `<div class="acu-passage classic"><h3>${classic} · 节选</h3><p>${quote}</p></div>`
}
export function readSet(key, valid) {
  try {
    const values = JSON.parse(localStorage.getItem('atlas.meridians.' + key))
    if (Array.isArray(values)) return new Set(values.filter((c) => valid.has(c)))
  } catch {
    /* file URLs may have no storage in private mode */
  }
  return new Set()
}
export function saveSet(key, values) {
  try {
    localStorage.setItem('atlas.meridians.' + key, JSON.stringify([...values]))
    return true
  } catch {
    return false
  }
}
export const collectionLabels = { stars: '我的收藏', mistakes: '错题复习', compare: '对照清单' }
export const layers = {
  skin: '皮肤',
  muscle: '肌肉',
  skeleton: '骨骼',
  vascular: '血管',
  organs: '内脏',
  combined: '综合',
}
export function quizOrder(items) {
  const shuffled = items.filter((p) => !p.projection)
  for (let i = shuffled.length - 1; i > 0; i--) {
    const other = Math.floor(Math.random() * (i + 1))
    ;[shuffled[other], shuffled[i]] = [shuffled[i], shuffled[other]]
  }
  return shuffled.slice(0, 10)
}

// A compound entry can include both unpaired and bilateral locations.
export function siteChoices(point, site, side) {
  if (!point.sites) return ''
  const options = []
  for (const sign of [1, -1]) {
    for (const [index, [x]] of point.sites.entries()) {
      if (!x && sign < 0) continue
      const prefix = x ? (sign === 1 ? '左' : '右') : ''
      let label = prefix + '第 ' + (index + 1) + ' 处'
      if (point.code === 'EX-B2') label = prefix + (index < 12 ? ' T' + (index + 1) : ' L' + (index - 11))
      if (point.code === 'EX-HN1') label = ['百会前', '百会后', prefix + '侧'][index]
      if (point.code === 'EX-LE5') label = prefix + ['内膝眼', '外膝眼'][index]
      if (point.code === 'EX-UE11') label = prefix + ['拇指', '食指', '中指', '无名指', '小指'][index]
      if (point.code === 'EX-UE10') label = prefix + ['食指', '中指', '无名指', '小指'][index]
      const value = index + (sign === -1 ? point.sites.length : 0)
      options.push(
        `<option value="${value}" ${site === index && (!x || sign === side) ? 'selected' : ''}>${label}</option>`,
      )
    }
  }
  return `<label class="acu-site">共 ${options.length} 处<select id="acu-site">${options.join('')}</select></label>`
}
