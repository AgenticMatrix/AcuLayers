// A concordance, not a second set of coordinates. The numbers in the
// received text count occurrences, including paired sites and repetitions.
// See 内经气穴对照.md for the annotated editions and the alternative readings used.
const head = 'GV23 GV22 GV21 GV20 GV19 BL5 BL6 BL7 BL8 BL9 GB15 GB16 GB17 GB18 GB19'
const sections = [
  [
    'opening',
    '篇首 · 天突等',
    5,
    'CV22 GV7 CV12 CV4',
    '天突、十椎、上纪、下纪分别参看天突、中枢、中脘、关元。十椎取张介宾说，另有至阳说。篇首按校注总数倒推为五，四名之外的一处待考。',
  ],
  [
    'zang',
    '藏俞',
    50,
    'LR1 LR2 LR3 LR4 LR8 PC9 PC8 PC7 PC5 PC3 SP1 SP2 SP3 SP5 SP9 LU11 LU10 LU9 LU8 LU5 KI1 KI2 KI3 KI7 KI10',
    '依王冰注，肝、心包、脾、肺、肾各列五输穴。每侧二十五处，两侧合计五十处。',
  ],
  [
    'fu',
    '府俞',
    72,
    'GB44 GB43 GB41 GB40 GB38 GB34 ST45 ST44 ST43 ST42 ST41 ST36 LI1 LI2 LI3 LI4 LI5 LI11 SI1 SI2 SI3 SI4 SI5 SI8 TE1 TE2 TE3 TE4 TE6 TE10 BL67 BL66 BL65 BL64 BL60 BL40',
    '六腑各取井、荥、输、原、经、合六个名称，左右分别计数。按现代经穴名称对照。',
  ],
  [
    'heat',
    '热俞',
    59,
    head + ' BL11 LU1 ST12 BL12 ST30 ST36 ST37 ST39 LU2 LI15 BL40 KI11 BL42 BL44 BL47 BL49 BL52',
    '依《水热穴论》分为头部二十五、胸部八、胃部八、四肢八、五脏俞旁十处。“髓空”有异说，此处暂依张志聪说对照横骨。',
  ],
  [
    'water',
    '水俞',
    57,
    'GV6 GV5 GV4 GV2 GV1 BL25 BL27 BL28 BL29 BL30 BL50 BL51 BL52 BL53 BL54 KI15 KI14 KI13 KI12 KI11 ST26 ST27 ST28 ST29 ST30 KI4 KI7 KI6 KI8 KI9 KI10',
    '依《水热穴论》王冰注，腰骶部五行合二十五处，下腹四行合二十处，内踝至膝内侧左右各六处。',
    true,
  ],
  [
    'head',
    '头上五行',
    25,
    head,
    '头部正中一行，左右各两行，每行五处。这二十五处在热俞中已经出现，模型只画一次。',
  ],
  ['back', '中膂两旁', 10, 'BL13 BL15 BL18 BL20 BL23', '肺俞、心俞、肝俞、脾俞、肾俞各有左右两侧。', true],
  ['vertebra', '大椎上两旁', 2, 'BL11', '王冰存疑。本图取马莳、张志聪说，对照两侧大杼。', true],
  ['eye', '目瞳子、浮白', 4, 'GB1 GB10', '经文作二穴。依王冰注，瞳子髎、浮白各有左右两侧，展开计四处。'],
  ['hip', '两髀厌分中', 2, 'GB30', '对照两侧环跳。', true],
  ['knee', '犊鼻', 2, 'ST35', '对照两侧犊鼻。'],
  ['ear', '耳中多所闻', 2, 'SI19', '对照两侧听宫。'],
  ['brow', '眉本', 2, 'BL2', '对照两侧攒竹。'],
  ['mastoid', '完骨', 2, 'GB12', '对照两侧完骨。', true],
  ['nape', '项中央', 1, 'GV16', '按项中央一读，对照风府。', true],
  ['occiput', '枕骨', 2, 'GB11', '对照两侧头窍阴。', true],
  ['upper', '上关', 2, 'GB3', '对照两侧上关。'],
  ['jaw', '大迎', 2, 'ST5', '对照两侧大迎。'],
  ['lower', '下关', 2, 'ST7', '对照两侧下关。'],
  ['pillar', '天柱', 2, 'BL10', '对照两侧天柱。', true],
  ['juxu', '巨虚上下廉', 4, 'ST37 ST39', '上巨虚、下巨虚分别计左右两侧。'],
  ['cheek', '曲牙', 2, 'ST6', '对照两侧颊车。'],
  ['tiantu', '天突', 1, 'CV22', '天突在篇首也有记载。'],
  ['tianfu', '天府', 2, 'LU3', '取《医部汇考》所录天府二穴，左右各一。另有版本记一穴。'],
  ['tianyou', '天牖', 2, 'TE16', '对照两侧天牖。', true],
  ['futu', '扶突', 2, 'LI18', '取《医部汇考》所录扶突二穴，左右各一。另有版本记一穴。'],
  ['window', '天窗', 2, 'SI16', '对照两侧天窗。'],
  ['shoulder', '肩解', 2, 'GB21', '对照两侧肩井。', true],
  ['guanyuan', '关元', 1, 'CV4', '篇首下纪也指关元。'],
  ['weiyang', '委阳', 2, 'BL39', '对照两侧委阳。', true],
  ['jianzhen', '肩贞', 2, 'SI9', '对照两侧肩贞。', true],
  ['yamen', '喑门', 1, 'GV15', '对照哑门。', true],
  ['navel', '齐', 1, 'CV8', '齐通脐，对照神阙。'],
  ['chest', '胸俞', 12, 'KI27 KI26 KI25 KI24 KI23 KI22', '从俞府到步廊，胸前两侧各六处。'],
  ['dorsal', '背俞', 2, 'BL11', '本条依王冰注对照大杼。另有膈俞说。', true],
  [
    'pectoral',
    '膺俞',
    12,
    'LU2 LU1 SP20 SP19 SP18 SP17',
    '从云门、中府到周荣、胸乡、天溪、食窦，左右各六处。',
  ],
  ['fenrou', '分肉', 2, 'GB38', '据《新校正》所记的一种解释，暂对照阳辅。'],
  ['ankle', '踝上横', 2, 'ST41', '取解溪说。王冰另有交信、跗阳的解释。'],
  ['qiao', '阴阳跷', 4, 'KI6 BL62', '照海与申脉，分列左右两侧。'],
  ['cold', '寒热俞', 2, 'GB33', '两骸厌中取张介宾说，暂对照膝阳关。另有阳陵泉、环跳等解释。'],
]

// Names in the text can refer to several current entries. Keep the
// correspondence local to its passage, never overwrite a modern name.
export const historicalNames = {
  GV7: '十椎',
  CV12: '上纪',
  CV4: '下纪',
  CV8: '齐',
  GV15: '喑门',
  GB1: '目瞳子',
  GB30: '髀厌',
  SI19: '耳中多所闻',
  BL2: '眉本',
  GV16: '项中央',
  GB11: '枕骨',
  ST37: '巨虚上廉',
  ST39: '巨虚下廉',
  ST6: '曲牙',
  GB21: '肩解',
  GB38: '分肉',
  ST41: '踝上横',
  KI6: '阴跷',
  BL62: '阳跷',
  GB33: '骸厌中',
  KI11: '髓空',
  ST30: '气街',
  LI15: '髃骨',
}

export function neijingIndex(points) {
  const byCode = new Map(points.map((p) => [p.code, p]))
  const passages = sections.map(([id, name, count, codes, note, back = false]) => ({
    id,
    name,
    count,
    entries: codes.split(' ').map((code) => byCode.get(code)),
    note,
    back,
  }))
  const mentions = new Map()
  for (const part of passages)
    for (const p of part.entries) {
      if (!mentions.has(p.code)) mentions.set(p.code, [])
      mentions.get(p.code).push(part)
    }
  const entries = points.filter((p) => mentions.has(p.code))
  const sites = entries.reduce((n, p) => n + (p.bilateral ? 2 : 1), 0)
  return { passages, mentions, entries, sites }
}
