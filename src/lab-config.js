import { subjects } from './lab-model'
import atlas from './meridians.json' with { type: 'json' }
import { allNerves } from './nerves'
export const chapters = {
  point: ['穴位局部剖面', '沿体表法线逐层剖开。金色圆点保留穴位原位，深度按视野比例表示，不提供进针指导。'],
  section: ['动态切面', '拖动切面穿过模型。切面填色来自三维网格，开放结构的断面可能不连续。'],
  nerve: ['神经系统', '金色为脑神经、脊神经与周围神经的代表走行。神经根与神经丛为分段示意。'],
  window: ['局部透视窗', '拖动圆环移动观察窗。在圆环外拖动可旋转模型，滚轮或双指缩放。'],
  meridian: ['经络解剖对照', '青色循行为传统体表标记，金色为当前穴位。可逐层对照附近的解剖结构。'],
  digest: ['消化过程', '高亮依次经过口腔、食管、胃、小肠与大肠。各阶段时长已压缩，收缩波为教学示意。'],
  breath: [
    '呼吸与循环',
    '观察膈肌、肺与心脏。蓝色表示肺动脉低氧血，红色表示肺静脉回流。呼吸与心搏各自计时。',
  ],
  lymph: ['淋巴回流', '亮点表示回流方向。绿色为集合淋巴管和导管，浅绿色为淋巴结群。仅绘制代表路径。'],
  joint: ['关节运动', '观察关节周围骨段的相对运动。角度仅控制演示幅度，未模拟韧带与关节接触。'],
  compare: ['男女同步对照', '拖动任一侧同步转动、缩放。以同一比例、对应部位中心对齐，比较两个教学模型。'],
}
export const layers = {
  skin: '皮肤',
  muscle: '肌肉',
  bones: '骨骼',
  organ: '内脏',
  vessel: '血管',
  nerve: '神经',
}
export const joints = {
  shoulder: ['肩关节外展', 164, 1390, -23, 72, 1120],
  elbow: ['肘关节屈曲', 215, 1114, -32, 110, 820],
  wrist: ['腕关节偏移', 256, 887, 18, 20, 390],
  hip: ['髋关节屈曲', 91, 887, -28, 75, 1660],
  knee: ['膝关节屈曲', 75, 452, -23, 105, 1030],
}
export const digestion = [
  ['tongue', '口腔 · 咀嚼与吞咽'],
  ['food', '食管 · 向下推进'],
  ['stomach', '胃 · 搅拌与排空'],
  ['bowel', '小肠 · 分节与吸收'],
  ['colon', '大肠 · 水分吸收与推进'],
]
export const durations = { digest: 25, breath: 20, lymph: 8, joint: 5 }
const names = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, v[0]]))
const locations = names(subjects)
const points = Object.fromEntries(atlas.points.map((p) => [p.code, p.code + '  ' + p.name]))
const nerves = { '': '全部主干', ...Object.fromEntries(allNerves.map((n) => [n, n])) }
const side = { 1: '人体左侧', '-1': '人体右侧' }
export function config(id, s) {
  const fields = []
  function pick(key, name, options, fallback = Object.keys(options)[0]) {
    if (typeof s[key] !== 'string' || !Object.hasOwn(options, s[key])) s[key] = fallback
    fields.push({ key, name, options })
  }
  function slider(key, name, min, max, fallback, unit = '%') {
    if (!Number.isFinite(s[key]) || s[key] < min || s[key] > max) s[key] = fallback
    fields.push({ key, name, min, max, unit })
  }
  function region(defaultArea) {
    pick('area', '部位', locations, defaultArea)
  }
  function checks(keys, defaults) {
    for (const key of keys) {
      if (typeof s[key] !== 'boolean') s[key] = defaults.includes(key)
      fields.push({ key, name: layers[key] || '脑与脊髓', toggle: true })
    }
  }
  if (id === 'point' || id === 'meridian') {
    pick('code', '穴位', points, 'LI4')
    const p = atlas.points.find((p) => p.code === s.code)
    if (p.bilateral || p.pos[0]) pick('side', '观察侧', side, '1')
    if (p.sites) pick('site', '标记', Object.fromEntries(p.sites.map((_, i) => [i, '第 ' + (i + 1) + ' 处'])))
    else s.site = '0'
    if (id === 'point') slider('depth', '剖开深度', 0, 100, 22)
    checks(Object.keys(layers), id === 'point' ? Object.keys(layers) : ['skin', 'vessel', 'nerve', 'bones'])
  } else if (id === 'section') {
    region('chest')
    pick('axis', '切面', { coronal: '冠状面', sagittal: '矢状面', axial: '横断面' })
    slider('offset', '切面位移', -100, 100, 0)
    checks(Object.keys(layers), Object.keys(layers))
  } else if (id === 'nerve') {
    pick('nerveId', '神经', nerves)
    checks(['central', 'bones', 'skin', 'vessel'], ['central', 'bones', 'skin'])
  } else if (id === 'window') {
    region('chest')
    pick('reveal', '窗内结构', {
      organ: '器官与血管',
      bones: '骨骼与内脏',
      muscle: '肌肉',
      vessel: '血管与神经',
    })
    slider('radius', '窗口半径', 8, 48, 28)
  } else if (id === 'lymph') {
    pick('basin', '回流区', {
      '': '全部路径',
      胸导管: '胸导管',
      右淋巴导管: '右淋巴导管',
      颈部: '头颈部',
      上肢: '上肢',
      胸壁: '胸壁',
      腹腔: '腹腔',
      下肢: '下肢',
    })
    checks(['skin', 'bones', 'vessel'], ['skin', 'bones'])
  } else if (id === 'joint') {
    pick('joint', '动作', names(joints), 'elbow')
    pick('side', '观察侧', side, '1')
    checks(['skin'], [])
  } else if (id === 'compare') {
    region('pelvis')
    pick('layer', '同步图层', layers, 'bones')
  }
  if (durations[id]) slider('time', id === 'joint' ? '运动进度' : '播放进度', 0, 1000, 0, '')
  return fields
}
