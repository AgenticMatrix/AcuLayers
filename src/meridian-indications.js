import entries from './meridian-indications.json' with { type: 'json' }

// A topic is a reading aid, not a claim about a cause or a treatment.
// Organ IDs refer to the assembled anatomy. Regional entries frame the
// relevant surface or skeleton instead of inventing a single target organ.
const organ = (label, ...organs) => ({ label, organs })
const region = (label, layer, x, y, z, span, yaw = 0) => ({
  label,
  layer,
  center: [x, y, z],
  span,
  yaw,
  organs: [],
})
const targets = {
  lung: organ('肺', 'lung'),
  stomach: organ('胃', 'stomach'),
  heart: organ('心脏', 'heart'),
  kidney: organ('肾', 'kidney'),
  eyes: organ('眼球', 'eyes'),
  colon: organ('大肠', 'colon'),
  bowel: organ('肠道', 'bowel', 'colon'),
  bladder: organ('膀胱', 'bladder'),
  tongue: organ('舌', 'tongue'),
  food: organ('食管', 'food'),
  diaphragm: organ('膈肌', 'diaphragm'),
  uterus: organ('子宫', 'uterus'),
  biliary: organ('肝胆', 'gall', 'liver'),
  head: region('头部', 'bones', 0, 1605, 0, 365, -0.4),
  jaw: region('牙齿', 'bones', 0, 1534, 57, 140, -0.4),
  nose: region('鼻部', 'shell', 0, 1565, 95, 145, -0.45),
  ear: region('耳廓', 'shell', 76, 1569, -21, 138, -1.33),
  face: region('面部', 'muscle', 0, 1558, 35, 256),
  throat: region('喉结区', 'cartilage', 0, 1487, 6, 106, -0.47),
  chest: region('胸廓', 'bones', 0, 1290, 0, 466),
  abdomen: region('腹部', 'muscle', 0, 1080, 0, 382),
  neck: region('颈椎区', 'bones', 0, 1493, -38, 222, 2.55),
  waist: region('腰背部', 'muscle', 0, 1100, 0, 534, Math.PI),
  shoulder: region('肩部', 'muscle', 164, 1350, 0, 343, -0.46),
  arm: region('上肢', 'muscle', 240, 1110, 0, 666),
  hand: region('手部', 'bones', 267, 814, 43, 227),
  fingers: region('手指', 'bones', 269, 785, 61, 174),
  forearm: region('前臂', 'muscle', 242, 997, -10, 337),
  wrist: region('腕关节', 'bones', 252, 899, 9, 155),
  elbow: region('肘关节', 'bones', 221, 1102, -37, 192, -0.4),
  leg: region('下肢', 'muscle', 90, 423, 0, 897),
  knee: region('膝关节', 'bones', 82, 480, -19, 265, -0.35),
  ankle: region('踝关节', 'bones', 75, 77, -23, 155, -0.86),
  toes: region('足趾', 'bones', 128, 16, 99, 152, -0.41),
  heel: region('足跟', 'bones', 76, 41, -57, 162, -1.17),
  foot: region('足部', 'bones', 105, 44, 25, 285, -0.89),
  pelvis: region('盆腔区', 'bones', 0, 902, 0, 368),
  skin: region('皮肤', 'shell', 0, 850, 0, 2000),
  general: region('全身参照', 'shell', 0, 850, 0, 2000),
}

// Keep the original topics for search and citations. The display groups
// repeated destinations and gives each organ in a combined topic a checkbox.
export function indicationOptions(p, female) {
  const rows = new Map()
  function add(key, term, target, source) {
    const prior = rows.get(key)
    if (prior) {
      prior.term = [...new Set([...prior.term.split('、'), ...term.split('、')])].join('、')
      prior.pelvic ||= source.pelvic
      if (!prior.sources.includes(source.key)) prior.sources.push(source.key)
    } else {
      rows.set(key, { ...target, key, term, pelvic: source.pelvic, sources: [source.key] })
    }
  }
  for (const item of indications(p, female)) {
    if (item.organs.length > 1) {
      for (const id of item.organs) {
        const label = { gall: '胆囊', liver: '肝', bowel: '小肠', colon: '大肠' }[id]
        add(id, item.term, organ(label, id), item)
      }
      continue
    }
    for (const term of item.term.split('、')) {
      let key = item.pelvic ? 'pelvis' : item.key
      if (key === 'leg' && term.includes('膝')) key = 'knee'
      if (key === 'arm' && term.includes('腕')) key = 'wrist'
      if (key === 'arm' && term.includes('肘')) key = 'elbow'
      if (key === 'arm' && term.includes('前臂')) key = 'forearm'
      if (key === 'hand' && term.includes('指')) key = 'fingers'
      if (key === 'foot' && term.includes('足跟')) key = 'heel'
      if (key === 'foot' && term.includes('踝')) key = 'ankle'
      if (key === 'foot' && term.includes('趾')) key = 'toes'
      add(key, term, targets[key], item)
    }
  }
  return [...rows.values()]
}

export function indicationFocus(items, choice = 'all') {
  if (!items.length) return null
  const keys = choice.split(',')
  const selected = items.filter((t) => choice === 'all' || keys.includes(t.key))
  const all = selected.length === items.length
  return {
    key: all ? 'all' : selected.map((t) => t.key).join(',') || 'none',
    items: selected,
    organs: [...new Set(selected.flatMap((t) => t.organs))],
    label: selected.length === 1 ? selected[0].label : selected.length + ' 处',
  }
}

export function indications(p, female) {
  const tags = entries[p.code]?.[1] || {}
  return Object.entries(tags).map(([key, term]) => {
    const pelvic = key === 'uterus' && !female
    return { key, term, ...targets[pelvic ? 'pelvis' : key], pelvic }
  })
}

const synonyms = new Map(
  Object.entries({
    腹泻: '泄泻',
    拉肚子: '泄泻',
    头疼: '头痛',
    牙疼: '牙痛',
    齿痛: '牙痛',
    腰疼: '腰痛',
    肩疼: '肩痛',
    膝疼: '膝痛',
    头晕: '眩晕',
    鼻出血: '鼻衄',
    喉咙痛: '咽痛',
    反胃: '恶心',
    胸疼: '胸痛',
    膝盖痛: '膝痛',
    眼睛痛: '眼痛',
    心慌: '心悸',
    胃疼: '胃痛',
    肺部: '肺',
    胃部: '胃',
    不寐: '失眠',
    大便难: '便秘',
    睡不着: '失眠',
    流鼻血: '鼻衄',
    肚子痛: '腹痛',
    肚子疼: '腹痛',
    肚子胀: '腹胀',
    肩膀疼: '肩痛',
    嗓子疼: '咽痛',
    眼睛疼: '眼痛',
    耳朵响: '耳鸣',
    耳朵: '耳廓',
    耳部: '耳廓',
    牙列: '牙齿',
    喉结: '喉结区',
    偏头疼: '偏头痛',
    经期腹痛: '痛经',
  }),
)
// Keep terms distinct from regional headings. A result for knee pain
// must be supported by a knee symptom, not merely a lower-limb reference.
const headings = {
  leg: '下肢不适',
  waist: '腰背不适',
  nose: '鼻部不适',
  shoulder: '肩部不适',
  face: '口面不适',
  chest: '胸胁不适',
  throat: '咽喉不适',
  bladder: '排尿异常',
  neck: '颈项不适',
  arm: '上肢不适',
  foot: '足踝不适',
  hand: '手部不适',
  eyes: '眼部红痛',
}
const specific = {
  肩痛: /肩.{0,3}痛/,
  膝痛: /膝.{0,3}痛/,
  腰痛: /腰.{0,2}痛/,
  咽痛: /咽.{0,3}痛/,
  眼痛: /[目眼].{0,2}痛/,
  胸痛: /胸.{0,2}痛/,
  鼻衄: /鼻衄|鼻出血/,
}
export function indicationMatch(p, term, female) {
  const query = synonyms.get(term) || term
  const list = indications(p, female)
  const exact = list.find((t) => t.term.split('、').includes(query))
  if (exact) return { ...exact, rank: 3 }
  const match = list.find(
    (t) =>
      t.term.includes(query) ||
      t.term.split('、').some((w) => Object.hasOwn(specific, query) && specific[query].test(w)),
  )
  if (match) return { ...match, rank: 2 }
  const region = list.find(
    (t) =>
      t.label.includes(query) || (t.key === 'uterus' && query === '子宫') || headings[t.key]?.includes(query),
  )
  if (region) return { ...region, rank: 1 }
}

export function indicationSource(point) {
  const path = entries[point.code]?.[0]
  return sourceLink(path)
}

export function sourceGroup(point) {
  const key = entries[point.code]?.[0]?.split('/')[0]
  if (['a3', 'a4', 'a6'].includes(key)) return '北京中医药大学《针灸学》'
  if (['dict', 'book'].includes(key)) return '《中医词典》'
  return { classic: '《针灸大成》经外奇穴', dayi: '中国医药信息查询平台', atlas: '中医宝典 · 人体穴位' }[key]
}
function sourceLink(path) {
  if (!path) return ''
  const [name, url] =
    path === 'classic'
      ? ['《针灸大成》经外奇穴', 'https://www.shidianguji.com/book/NCM011X411999030508/chapter/1ly7mwa32rnyz']
      : path.startsWith('dict/')
        ? ['《中医词典》', 'https://qihuangzhishu.com/' + path.slice(5) + '.htm']
        : path.startsWith('book/')
          ? ['《中医词典》', 'https://www.zuoo.com.cn/shu/' + path.slice(5) + '.html']
          : path.startsWith('atlas/')
            ? ['中医宝典 · 人体穴位', 'https://zhongyibaodian.net/a/' + path.slice(6) + '.html']
            : path.startsWith('dayi/')
              ? ['中国医药信息查询平台', 'https://www.dayi.org.cn/acupuncture/' + path.slice(5)]
              : [
                  '北京中医药大学《针灸学》',
                  'https://jxjyxb.bucm.edu.cn/BZYAttachs/courseware/zhenjiuxue/' + path + '.htm',
                ]
  return `<a class="acu-source-link" href="${url}" target="_blank" rel="noopener noreferrer">${name} ↗</a>`
}

export function indicationPanel(p, items, current) {
  const note = p.code === 'ST17' ? '乳中为定位标志，本条不列主治。' : '本穴主治尚待逐条核对，暂不关联器官。'
  return `<div id="acu-indications">
 <h3>${p.name} · 传统主治选录</h3>
 ${
   items.length
     ? `<div class="acu-filters"><span>已选 ${current?.items.length ?? items.length} / ${items.length}</span>
      <button data-select-regions="all">全选</button><button data-select-regions="none">清空</button>
      <button data-act="view-regions">查看模型</button></div>
 <div class="acu-targets">${items
   .map(
     (t) => `<div>
   <label><input type="checkbox" data-indication="${t.key}" ${!current || current.items.some((s) => s.key === t.key) ? 'checked' : ''}>
   <span><b>${t.label}</b><small>${t.term}</small></span></label>
   <button data-only="${t.key}" aria-label="单看${t.label}">单看</button></div>`,
   )
   .join('')}</div>
 ${items.some((t) => t.pelvic) ? '<p>当前为男性骨盆参照，切换女性模型可观察子宫。</p>' : ''}
 ${items.some((t) => t.key === 'throat') ? '<p>咽喉条目以喉结所在的甲状软骨作局部参照。</p>' : ''}
 <p>亮显仅供解剖对照，不表示病因或疗效。</p>`
     : `<p>${note}</p>`
 }
 ${indicationSource(p)}
 ${p.code === 'PC6' ? '<br><a class="acu-source-link" href="https://www.mskcc.org/zh-hans/cancer-care/patient-education/acupressure-nausea-and-vomiting" target="_blank" rel="noopener noreferrer">恶心条目 · MSK 资料 ↗</a>' : ''}
 </div>`
}
