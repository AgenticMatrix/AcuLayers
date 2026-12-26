// node scripts/import-acupoints.mjs /path/to/3d-acupoint-atlas
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const source = JSON.parse(readFileSync(join(process.argv[2], 'data/acupoint-atlas.json'), 'utf8'))
// The reference mannequin has different proportions, open hands and a
// different pose. Register the modeled entries in standing atlas mm before
// projecting onto its skin. +X is the subject's left, +Z is anterior.
// The index is the source point number. Never interpolate missing entries.
const targets = {
  LU: {
    1: [114, 1355, 71],
    2: [105, 1384, 60],
    // Standing model, palm forward. The anterior axillary fold is near
    // y=1304, the elbow crease near y=1097 (nine proportional units).
    3: [213, 1235, 13],
    5: [231, 1097, 8],
    6: [247, 1018, 22],
    7: [269, 931, 22],
    8: [267, 923, 28],
    9: [271, 907, 32],
    10: [287, 852, 56],
    11: [331, 799, 79],
  },
  LI: {
    1: [317, 740, 82],
    2: [303, 783, 42],
    3: [296, 810, 25],
    4: [293, 840, 13],
    5: [281, 898, 4],
    6: [278, 954, -13],
    10: [268, 1056, -32],
    11: [275, 1105, -41],
    14: [239, 1240, -31],
    15: [213, 1386, 2],
    16: [158, 1424, -48],
    20: [18, 1557, 92],
  },
  ST: {
    2: [32, 1575, 80],
    4: [29, 1527, 75],
    6: [59, 1521, 27],
    7: [69, 1564, 17],
    8: [59, 1652, 46],
    21: [50, 1145, 110],
    25: [51, 1010, 100],
    32: [100, 681, 74],
    34: [119, 551, 41],
    35: [109, 482, 42],
    36: [109, 417, 24],
    37: [107, 350, 14],
    39: [105, 250, 0],
    40: [130, 299, -11],
    41: [84, 84, 26],
    44: [127, 32, 118],
  },
  SP: {
    3: [79, 28, 83],
    4: [60, 32, 52],
    5: [43, 91, -8],
    6: [41, 177, -33],
    8: [26, 358, -45],
    9: [18, 444, -32],
    10: [42, 557, 30],
    15: [108, 1010, 72],
    21: [148, 1187, 6],
  },
  HT: {
    1: [154, 1218, -14],
    3: [174, 1106, -31],
    5: [219, 944, 22],
    7: [226, 905, 23],
    8: [239, 823, 56],
    9: [225, 751, 93],
  },
  SI: {
    1: [216, 754, 76],
    3: [217, 799, 30],
    4: [219, 847, 12],
    6: [226, 922, -28],
    8: [187, 1103, -81],
    9: [168, 1286, -125],
    11: [104, 1307, -140],
    19: [71, 1564, 2],
  },
  BL: {
    2: [13, 1612, 88],
    10: [32, 1478, -86],
    11: [42, 1402, -124],
    12: [43, 1369, -131],
    13: [44, 1339, -137],
    15: [45, 1281, -134],
    17: [45, 1225, -128],
    18: [45, 1178, -115],
    20: [45, 1116, -107],
    21: [45, 1084, -102],
    23: [44, 1012, -100],
    25: [43, 948, -124],
    28: [44, 890, -142],
    32: [26, 890, -138],
    36: [77, 792, -112],
    37: [82, 656, -97],
    40: [78, 486, -87],
    57: [83, 307, -111],
    60: [108, 82, -60],
    62: [112, 61, -40],
    67: [167, 21, 74],
  },
  KI: {
    1: [116, -5, 66],
    2: [46, 32, 14],
    3: [34, 84, -55],
    6: [33, 61, -27],
    7: [43, 143, -58],
    10: [37, 490, -78],
    16: [13, 1010, 104],
    27: [53, 1383, 80],
  },
  PC: {
    1: [123, 1266, 80],
    3: [217, 1101, 11],
    4: [231, 995, 28],
    5: [239, 967, 33],
    6: [242, 947, 34],
    7: [250, 903, 39],
    8: [264, 829, 59],
    9: [279, 728, 103],
  },
  TE: {
    3: [260, 805, 13],
    4: [250, 900, -22],
    5: [245, 948, -42],
    6: [240, 975, -48],
    10: [223, 1131, -87],
    14: [204, 1380, -85],
    17: [73, 1532, -23],
    21: [72, 1576, 2],
    23: [53, 1612, 59],
  },
  GB: {
    1: [53, 1593, 63],
    2: [70, 1551, 4],
    8: [76, 1630, -25],
    14: [32, 1635, 77],
    20: [48, 1491, -74],
    21: [98, 1446, -61],
    24: [103, 1172, 81],
    26: [149, 1010, 0],
    30: [139, 877, -99],
    31: [159, 674, -21],
    34: [135, 436, -30],
    37: [116, 225, -21],
    39: [108, 167, -28],
    40: [111, 74, -3],
    41: [133, 45, 55],
  },
  LR: {
    2: [119, 30, 132],
    3: [110, 45, 97],
    5: [41, 217, -17],
    8: [19, 487, -50],
    13: [136, 1097, 10],
    14: [95, 1205, 89],
  },
  GV: {
    3: [0, 948, -121],
    4: [0, 1012, -102],
    9: [0, 1225, -114],
    12: [0, 1339, -120],
    14: [0, 1431, -110],
    16: [0, 1495, -99],
    20: [0, 1720, -21],
    23: [0, 1680, 57],
    24: [0, 1663, 75],
    26: [0, 1541, 93],
  },
  CV: {
    3: [0, 890, 75],
    4: [0, 922, 85],
    6: [0, 966, 100],
    8: [0, 1010, 100],
    9: [0, 1040, 104],
    10: [0, 1075, 108],
    12: [0, 1145, 119],
    13: [0, 1171, 122],
    14: [0, 1199, 123],
    17: [0, 1275, 121],
    22: [0, 1405, 66],
    24: [0, 1513, 84],
  },
  EX: { 3: [0, 1609, 91], 5: [65, 1602, 46] },
}
const channels = source.channels.map(({ code, name, route, color, locatingRule }) => {
  assert(locatingRule, code)
  return { code, name, route, color, locatingRule }
})
const { cunReference } = source
assert(cunReference.length)
channels.push({ code: 'EX', name: '经外奇穴', color: '#e6a8b2', route: '国标奇穴 51 条 · 补充 6 条' })
const points = []
for (const c of channels) {
  for (const p of source.acupoints.filter((p) => p.channel === c.code).sort((a, b) => a.order - b.order)) {
    const { code, name, pinyin, channel, region, bilateral, important, location, specialTag, locating } = p
    const pos = targets[channel][Number(code.match(/\d+$/)[0])]
    assert.equal(!!pos, p.modeled, code)
    if (!pos) {
      points.push({ code, name, channel })
      continue
    }
    const { posture, locate, renji, caution, guideFormula } = locating
    assert(posture && locate && renji && guideFormula, code)
    points.push({
      code,
      name,
      channel,
      pinyin,
      region,
      bilateral,
      important,
      location,
      pos,
      specialTag,
      locating: { posture, locate, renji, caution, guideFormula },
    })
  }
}
assert.equal(points.length, source.counts.catalogTotal)
assert.equal(points.filter((p) => p.pos).length, source.counts.modeled3D)
// Local atlas additions survive re-import. GB/T 12346-2021 §5.1.3–5.1.5.
const tianfu = points.find((p) => p.code === 'LU3')
tianfu.location = '上臂前外侧，沿肱二头肌靠拇指的一缘。'
tianfu.locating.locate = '沿肱二头肌桡侧缘，从腋前纹头水平向下量 3 骨度分寸。'
Object.assign(
  points.find((p) => p.code === 'LU4'),
  {
    pinyin: 'Xiábái',
    region: '上肢',
    bilateral: true,
    important: false,
    location: '上臂前外侧，天府下方 1 寸，靠近肱二头肌桡侧缘。',
    pos: [216, 1212, 11],
    locating: {
      posture: '上臂放松，掌心向前',
      locate: '沿肱二头肌靠拇指的一侧，从腋前纹头水平向肘部量 4 骨度分寸。',
      reference: 'GB/T 12346—2021 第 5.1.4 条',
      guideFormula: '邻穴 · 天府 ── 向尺泽方向 1 寸 ── 侠白',
    },
  },
)
// The register contains public names, readings and clause identifiers, followed
// by our own model-space targets and short landmark notes. A dash keeps the
// existing GuanXue-based registration. No external model is needed at runtime.
const register = readFileSync(new URL('./point-register.tsv', import.meta.url), 'utf8')
  .trim()
  .split('\n')
const legacy = new Map(points.map((p) => [p.code, p]))
const aliases = {
  'GV24+': ['EX-HN3'],
  TE11: ['清冷渊'],
  'EX-HN12': ['EX-HN13', '金津', '玉液'],
  'EX-B3': ['胰俞'],
  'EX-B2': ['华佗夹脊'],
  'EX-UE7': ['腰痛穴'],
  'EXT-4-1': ['肩内陵'],
  'EX-LE7': ['阑尾穴'],
  'EX-LE6': ['胆囊穴'],
  GV26: ['人中'],
  GV14: ['百劳'],
  ST36: ['下陵'],
}
const posture = {
  头颈: '头颈保持自然，转动模型对照标志',
  背部: '背向观察，双肩放松',
  躯干: '自然站立，对照躯干中线',
  上肢: '放松上臂，观察肘腕横纹',
  手部: '手指自然分开，对照掌背与指根',
  下肢: '双膝放松，对照膝踝骨缘',
  足部: '踝关节放松，对照足缘和足趾',
}
function area([x, y, z], channel) {
  if (y > 1437) return '头颈'
  if (y < 120) return '足部'
  if (x > 192 && y < 914) return '手部'
  if ((x >= 165 && y < 1400) || (['LU', 'LI', 'HT', 'SI', 'PC', 'TE'].includes(channel) && y < 1210))
    return '上肢'
  if (y < 825 && x > 17) return '下肢'
  return z < -65 ? '背部' : '躯干'
}
const projections = new Set(['GV28', 'EX-HN9', 'EX-HN10', 'EX-HN11', 'EX-HN12', 'CV1', 'GV1'])
const catalog = register.map((line) => {
  const [code, name, pinyin, clause, xyz, caption] = line.split('\t')
  const old = legacy.get(code === 'GV24+' ? 'EX-HN3' : code)
  const channel = clause.startsWith('5.') ? code.slice(0, 2) : 'EX'
  const sites = xyz === '-' ? [old.pos] : xyz.split(';').map((s) => s.split(',').map(Number))
  const pos = sites[0]
  assert(
    sites.every((v) => v.length === 3 && v.every(Number.isFinite)),
    code,
  )
  const region = old?.region || area(pos, channel)
  if (code === 'GV24+') {
    old.specialTag = undefined
    old.locating.guideFormula = '眉间 · 左右眉头连线的中点 ── 印堂'
  }
  const location = old?.location || caption + '。'
  const locating = old?.locating || {
    posture: posture[region],
    locate: location,
    guideFormula: name + ' · ' + caption,
  }
  return {
    code,
    name,
    channel,
    pinyin,
    clause,
    aliases: aliases[code],
    region,
    bilateral: pos[0] !== 0,
    important: old?.important || false,
    location,
    pos,
    sites: sites.length > 1 ? sites : undefined,
    projection: projections.has(code) || undefined,
    specialTag: old?.specialTag,
    locating,
  }
})
assert.equal(catalog.length, 419)
assert.equal(new Set(catalog.map((p) => p.code)).size, 419)
assert.equal(catalog.filter((p) => p.locating.renji).length, 152)
assert.equal(catalog.filter((p) => p.channel === 'EX').length, 57)

const rows = (xs) => xs.map((x) => '    ' + JSON.stringify(x)).join(',\n')
writeFileSync(
  'src/meridians.json',
  '{\n  "cunReference": [\n' +
    rows(cunReference) +
    '\n  ],\n  "channels": [\n' +
    rows(channels) +
    '\n  ],\n  "points": [\n' +
    rows(catalog) +
    '\n  ]\n}\n',
)
