import { bones, byBone } from './bones'
import { groups, lookup } from './data'
import atlas from './meridians.json' with { type: 'json' }
import { neijingIndex, historicalNames } from './neijing'
import { routes } from './meridian-courses'
import { indicationMatch, indicationOptions } from './meridian-indications'
import { allNerves } from './nerves'
import { annotations } from './landmarks'
import { catalogue } from './studies'
import { vesselPins } from './circulation'
import { cardiacPins } from './heart'
import { chapters, joints } from './lab-config'
import { ic } from './ui'

const fold = (value) =>
  String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\s-]/g, '')
    .toLowerCase()
const extra = {
  food: '食道',
  bowel: '小肠',
  lung: '肺部 双肺',
  heart: '心',
  brain: '脑',
  skeleton: '头骨 骨头',
  muscle: '肌肉',
  cava: '静脉',
  aorta: '动脉',
}
const labels = ['人体', '循环', '细胞']
function makeIndex(female) {
  const rows = []
  function add(type, name, note, action, ...aliases) {
    rows.push({ type, name, note, action, terms: [name, ...aliases].filter(Boolean).map(fold) })
  }
  groups.forEach((items, mode) =>
    items.forEach(({ id, name, alias, en, system }) => {
      add(labels[mode], name, system, { id, mode }, alias, extra[id], id, en, system)
      if (mode) return
      for (const pin of vesselPins(id, true))
        add('血管', pin.name, name + ' · 供血路径', { id, supply: true })
    }),
  )
  for (const [id, views] of Object.entries(catalogue)) {
    const seen = new Set()
    views.forEach(([key, side], tab) => {
      for (const [name] of annotations[female && key === 'muscle' ? 'femaleMuscle' : key] ||
        annotations[key] ||
        []) {
        if (seen.has(name) || (id === 'skeleton' && byBone.has(name))) continue
        seen.add(name)
        const kind =
          id === 'skeleton' ? '骨骼' : id === 'muscle' ? '肌肉' : /动脉|静脉/.test(name) ? '血管' : '结构'
        add(kind, name, lookup[id].name + ' · ' + side, { id, tab, mark: name })
      }
    })
  }
  for (const bone of bones) {
    const label = bone.part === 'ear' ? '中耳示意' : bone.group
    add(
      bone.standard || bone.group === '足部籽骨' ? '骨骼' : '结构',
      bone.name,
      '骨骼 · ' + label + (bone.level ? ' · ' + bone.level : ''),
      { bone },
      ...bone.aliases,
    )
  }
  for (const [view, marks] of Object.entries(cardiacPins))
    for (const [name] of marks)
      add(/动脉|静脉/.test(name) ? '血管' : '结构', name, '心脏 · ' + (view === 'open' ? '剖面' : '外观'), {
        id: 'heart',
        mark: name,
        view,
      })
  for (const name of allNerves)
    add('神经', name, '神经走行示意', { lab: 'nerve', state: { nerveId: name } }, name.split(' ').at(-1))
  for (const [code, [name]] of Object.entries(chapters)) add('教学', name, '三维教学', { lab: code })
  for (const [joint, [name]] of Object.entries(joints))
    add('教学', name, '关节运动', { lab: 'joint', state: { joint } })
  for (const basin of ['胸导管', '右淋巴导管', '颈部', '上肢', '胸壁', '腹腔', '下肢'])
    add('淋巴', basin, '淋巴回流', { lab: 'lymph', state: { basin } }, basin + '淋巴')
  for (const c of atlas.channels) add('经络', c.name, c.code + ' · ' + c.route, { channel: c.code }, c.code)
  for (const r of routes) add('经络', r.name || r.title, '循行示意', { code: r.points[0], options: [r.key] })
  add(
    '内经',
    '气穴论',
    '《黄帝内经》 · 365 处对读',
    { code: 'all', options: ['365'] },
    '黄帝内经',
    '内经',
    '365',
  )
  for (const part of neijingIndex(atlas.points).passages) {
    const options = ['365', 'part-' + part.id]
    add('内经', part.name, '气穴论 · ' + part.count + ' 处', {
      code: part.entries[0].code,
      options: [...options, 'passage'],
    })
    for (const { code, name } of part.entries) {
      const original = historicalNames[code]
      if (original) add('内经', original, part.name + ' · 对照' + name + ' ' + code, { code, options })
    }
  }
  for (const p of atlas.points) {
    const code = p.code,
      name = p.name + ' ' + code
    const channel = atlas.channels.find((c) => c.code === p.channel)
    add(
      '穴位',
      name,
      channel.name + ' · ' + p.region,
      { code },
      p.name,
      code,
      p.pinyin,
      p.specialTag,
      ...(p.aliases || []),
    )
    for (const item of indicationOptions(p, female)) {
      add(
        '主治',
        item.term,
        name + ' · ' + item.label,
        { code, options: ['indication-' + item.key] },
        ...item.term.split('、'),
      )
    }
  }
  return rows
}

export function searchDialog(body, go) {
  const d = document.createElement('dialog')
  d.id = 'atlas-search'
  d.className = 'atlas-popup'
  d.setAttribute('aria-label', '全局搜索')
  d.innerHTML = `<div class="popup-head"><b>全局搜索</b><button aria-label="关闭全局搜索">${ic('X')}</button></div>
 <label class="search-line">${ic('Search')}<input type="search" id="global-query" aria-label="搜索全部内容" autocomplete="off" placeholder="器官、经络、穴位、主治、教学…"><kbd>Esc</kbd></label>
 <div class="search-scopes"></div><div class="search-status" role="status"></div><div class="search-results"></div>`
  document.getElementById('app').append(d)
  const input = d.querySelector('input'),
    list = d.querySelector('.search-results'),
    scopes = d.querySelector('.search-scopes')
  let rows,
    sex,
    scope = '',
    index = 0,
    results = [],
    count = 40
  const active = () => {
    for (const [i, b] of [...list.children].entries()) b.classList.toggle('sel', i === index)
    list.children[index]?.scrollIntoView({ block: 'nearest' })
  }
  function run() {
    const q = fold(input.value)
    const ranked = []
    const samples = [
      '心脏',
      '手太阴肺经',
      '合谷 LI4',
      '正中神经',
      '动态切面',
      '肺动脉',
      '呼吸与循环',
      '男女同步对照',
    ]
    for (const row of rows) {
      if (scope && row.type !== scope) continue
      let score = 0
      if (!q) score = scope ? 1 : samples.includes(row.name) ? 20 - samples.indexOf(row.name) : 0
      else
        for (const term of row.terms) {
          if (term.includes(q)) score = Math.max(score, term === q ? 9 : term.startsWith(q) ? 5 : 3)
        }
      if (score) ranked.push({ row, score: score + (row.type === '主治' ? -1 : 0) })
    }
    if (q && (!scope || scope === '主治') && /[\u4e00-\u9fff]/.test(q)) {
      const found = new Set(ranked.filter((o) => o.row.type === '主治').map((o) => o.row.action.code))
      for (const p of atlas.points) {
        if (found.has(p.code)) continue
        const match = indicationMatch(p, q, sex)
        if (!match || match.rank < 2) continue
        const item = indicationOptions(p, sex).find((v) => v.sources.includes(match.key))
        if (item)
          ranked.push({
            score: 1,
            row: {
              type: '主治',
              name: item.term,
              note: p.name + ' ' + p.code + ' · ' + item.label,
              action: { code: p.code, options: ['indication-' + item.key] },
            },
          })
      }
    }
    results = ranked.sort((a, b) => b.score - a.score).map((o) => o.row)
    d.querySelector('.search-status').textContent =
      !q && !scope
        ? '常用入口'
        : results.length
          ? results.length + ' 项结果 · ↑ ↓ 选择，回车打开'
          : '没有匹配结果，请换个关键词或分类。'
    list.replaceChildren()
    for (const [i, row] of results.slice(0, count).entries()) {
      const button = document.createElement('button')
      const tag = document.createElement('small'),
        label = document.createElement('b'),
        note = document.createElement('span')
      tag.textContent = row.type
      label.textContent = row.name
      note.textContent = row.note
      button.append(tag, label, note)
      button.onclick = () => {
        d.close()
        go(row.action)
      }
      list.append(button)
    }
    if (results.length > count) {
      const more = document.createElement('button')
      more.textContent = '显示更多结果'
      more.onclick = () => {
        index = count
        count += 40
        run()
        input.focus()
      }
      list.append(more)
    }
    active()
  }
  input.oninput = () => {
    index = 0
    count = 40
    run()
  }
  input.onkeydown = (e) => {
    if (e.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      list.children[index]?.click()
    }
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      index = Math.max(0, Math.min(list.children.length - 1, index + (e.key === 'ArrowUp' ? -1 : 1)))
      active()
    }
  }
  d.querySelector('.popup-head button').onclick = () => d.close()
  return () => {
    if (!rows || sex !== body.female) {
      sex = body.female
      rows = makeIndex(sex)
      scopes.replaceChildren()
      for (const cat of ['', ...new Set(rows.map((row) => row.type))]) {
        const btn = document.createElement('button')
        btn.textContent = cat || '全部'
        btn.onclick = () => {
          scope = cat
          for (const b of scopes.children) b.setAttribute('aria-pressed', String(btn === b))
          input.oninput()
          input.focus()
        }
        scopes.append(btn)
      }
    }
    d.showModal()
    input.value = ''
    scopes.firstChild.click()
    scopes.scrollLeft = 0
  }
}
