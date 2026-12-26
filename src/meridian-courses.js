// Original regional sketches for this atlas, in its Y-up millimetre frame.
// An organ keeps its actual side. Paired regional references mirror with the arm.
// Codes in a sketch are orientation landmarks, not a list of independent points.
export const regions = {
  中焦: [0, 1126, 46],
  上焦: [0, 1330, 40],
  下焦: [0, 930, 22],
  小腹: [0, 900, 40],
  胸中: [0, 1280, 42],
  心: [23, 1296, 32],
  心包: [40, 1280, 54],
  肺系: [0, 1380, 0],
  胃: [57, 1166, 56],
  胃口: [25, 1210, 38],
  大肠: [-73, 1091, 55],
  小肠: [20, 1015, 44],
  肝: [-54, 1174, 44],
  胆: [-49, 1145, 60],
  脾: [89, 1160, -9],
  膈: [20, 1220, 25],
  膀胱: [0, 881, 29],
  脑: [0, 1643, -14],
  脊柱: [0, 1270, -74],
  腰: [0, 1019, -83],
  咽: [0, 1490, 20],
  喉: [0, 1466, 33],
  舌根: [0, 1522, 36],
  口: [0, 1529, 95],
  下齿: [0, 1522, 78],
  鼻: [0, 1569, 111],
}
export const paired = {
  肺: [76, 1301, 20],
  肾: [64, 1086, -39],
  腋下: [150, 1282, -6],
  胸侧: [125, 1267, 30],
  胁肋: [120, 1160, 31],
  髋: [114, 875, -29],
  下肢: [92, 704, -49],
  膝: [77, 490, -63],
  小腿: [90, 301, -73],
  腹侧: [65, 1025, 84],
  耳后: [66, 1567, -50],
  耳中: [75, 1565, -6],
  眼系: [30, 1594, 53],
  耳前: [67, 1574, 20],
  颊: [46, 1543, 70],
  颈侧: [42, 1465, 16],
  肩: [150, 1382, -38],
  肘: [212, 1100, -35],
  臂: [195, 1220, 4],
  掌: [264, 837, 53],
  无名指: [245, 741, 87],
  足背: [106, 40, 74],
  大趾: [100, 25, 158],
  足外侧: [144, 28, 68],
  肩背: [94, 1377, -103],
  髂嵴: [133, 965, -44],
  腰侧: [120, 1011, -61],
  髌骨: [90, 488, 53],
  腹股沟: [78, 864, 64],
}
// Order of the principal routes follows Ling Shu, Jing Mai. Course and
// branch are separate paths. No artificial straight connector across gaps.
function lesson(organs, path, note, branch, detail, quote, back = false) {
  return { organs: organs.split(' '), path, note, branch, detail, quote, back }
}
export const lessons = {
  LU: lesson(
    'lung trachea diaphragm stomach colon',
    '中焦 大肠 胃 膈 肺 肺系 LU1',
    '从中焦下行联系大肠，折返胃口，穿过膈肌上行至肺，再沿肺系向外通至胸前中府。',
    'LU7 掌 LI1',
    '主干沿鱼际到拇指少商。支脉从腕后分出，沿食指桡侧至指端，与手阳明大肠经相接。',
    '起于中焦，下络大肠，还循胃口，上膈，属肺。',
  ),
  LI: lesson(
    'colon lung diaphragm',
    'LI16 肩 ST12 肺 膈 大肠',
    '上肢行至肩部，从锁骨上窝入内，联系肺，穿膈下至大肠。',
    'ST12 颈侧 颊 下齿 GV26 -LI20',
    '从缺盆区域上行至颊，联系下齿，在人中附近交叉，走向对侧鼻翼。',
    '下入缺盆，络肺，下膈，属大肠。',
  ),
  ST: lesson(
    'stomach spleen diaphragm',
    'ST12 胸中 膈 胃 脾',
    '从锁骨上窝向内下行，经膈至胃，与脾相联。',
    '胃口 胃 腹侧 ST30',
    '另一支从胃口向下，经腹内至气冲一带，与体表主干相合。',
    '入缺盆，下膈，属胃，络脾。',
  ),
  SP: lesson(
    'spleen stomach diaphragm',
    'SP12 腹侧 脾 胃 膈 咽 舌根',
    '上行进入腹部，联系脾与胃，再穿过膈肌，沿咽至舌根。',
    '胃 膈 心',
    '从胃区域分出，经过膈肌至心中，与心经相接。',
    '属脾，络胃，上膈，挟咽，连舌本。',
  ),
  HT: lesson(
    'heart bowel diaphragm lung',
    '心 膈 小肠',
    '由心系下行越过膈肌，联系小肠。体表一线从腋下沿上肢至小指。',
    '心 肺系 咽 眼系',
    '心系分支上行，沿咽部联系眼部。',
    '起于心中，出属心系，下膈，络小肠。',
  ),
  SI: lesson(
    'bowel heart stomach diaphragm',
    'SI15 ST12 心 膈 胃 小肠',
    '从肩胛与缺盆一带入胸，联系心，过膈至胃和小肠。',
    'ST12 颈侧 SI18 GB1 SI19',
    '从缺盆沿颈至面颊，经过外眼角附近，走向耳部。',
    '入缺盆，络心，循咽，下膈，抵胃，属小肠。',
  ),
  BL: lesson(
    'bladder kidney spinal',
    'BL10 脊柱 腰 肾 膀胱',
    '后项下行，沿背部至腰内，联系肾与膀胱。',
    'BL10 BL41 BL44 BL47 BL50 BL52 BL54 BL40',
    '背部外侧一线从项部分出，经肩胛内侧向下，穿过臀后，至膝后与主干相合。',
    '挟脊抵腰中，入循膂，络肾，属膀胱。',
    true,
  ),
  KI: lesson(
    'kidney bladder liver diaphragm lung',
    'KI10 下肢 髋 腰 肾 膀胱',
    '自腿后内侧上行，穿脊系肾，联系膀胱。另一段由肾上行，经肝、膈至肺与咽喉。',
    '肾 肝 膈 肺 心 胸中',
    '从肾上行至肺，分支再由肺联系心，汇于胸部。',
    '贯脊，属肾，络膀胱。',
  ),
  PC: lesson(
    'heart diaphragm',
    '胸中 心包 膈 中焦 下焦',
    '起于胸中，联系心包，向下通过膈肌，依次示意上、中、下焦。三焦按传统区域表达。',
    'PC8 无名指 TE1',
    '从掌心分向无名指端，与手少阳三焦经相接。',
    '起于胸中，出属心包络，下膈，历络三焦。',
  ),
  TE: lesson(
    'heart diaphragm',
    'TE15 肩 ST12 CV17 心包 膈 中焦 下焦',
    '经肩部与缺盆入胸，布于膻中，联系心包，下膈分布于三焦。',
    'CV17 ST12 颈侧 TE17 TE20 颊',
    '胸部支线向上，经缺盆、颈和耳后，绕到耳上再下行面颊。',
    '布膻中，散络心包，下膈，循属三焦。',
  ),
  GB: lesson(
    'gall liver diaphragm',
    'ST12 胸侧 膈 肝 胆 胁肋 腹股沟 GB30',
    '从缺盆进入胸胁，越膈联系肝胆，向下经腹股沟一带至髋部。',
    'GB41 足背 大趾 LR1',
    '从足背分出，朝第一、二趾之间行进，联系大趾与足厥阴肝经。',
    '下胸中，贯膈，络肝，属胆。',
  ),
  LR: lesson(
    'liver gall diaphragm stomach',
    'LR12 腹侧 胃 肝 胆 膈 胁肋 咽 眼系 GV20',
    '从下腹挟胃上行，联系肝胆，越膈到胁肋，沿咽喉、眼系上至头顶。',
    '肝 膈 肺',
    '肝区的支脉向上穿膈，联系肺，与手太阴肺经衔接。',
    '抵小腹，挟胃，属肝，络胆，上贯膈，布胁肋。',
  ),
  GV: lesson(
    'spinal brain kidney',
    'GV1 腰 脊柱 GV16 脑 GV20',
    '从骨盆底经脊柱上行入脑，沿头部中线过前额至鼻和上唇。',
    'GV1 髋 腰 肾',
    '腰骶部分支与肾区的传统联系。',
    '并于脊里，上至风府，入属于脑。',
    true,
  ),
  CV: lesson(
    'bladder trachea',
    '小腹 CV1 CV4 CV8 CV17 CV22 喉 CV24',
    '起于小腹，沿腹、胸正中线上行，经咽喉到颏唇部。',
    'CV24 口 ST4 颊 ST1',
    '面部支线从唇周上行，经两颊到目下。',
    '循腹里，上关元，至喉咽。',
  ),
}
const vessel = (key, name, points, path, note, quote, back = false) => ({
  key,
  name,
  points: points.split(' '),
  path,
  note,
  quote,
  back,
})
export const extraordinary = [
  vessel(
    'du',
    '督脉',
    'GV1 GV4 GV14 GV16 GV20 GV26 GV28 SI3',
    'GV1 GV4 GV14 GV16 GV20 GV24 GV26 GV28',
    '沿背部后正中线上行，越头顶到面部。后溪为八脉交会穴。',
    lessons.GV.quote,
    true,
  ),
  vessel(
    'ren',
    '任脉',
    'CV1 CV4 CV8 CV12 CV17 CV22 CV24 LU7',
    'CV1 CV4 CV8 CV12 CV17 CV22 CV24',
    '沿胸腹前正中线上行，经过颈部至颏唇。列缺为八脉交会穴。',
    lessons.CV.quote,
  ),
  vessel(
    'chong',
    '冲脉',
    'CV1 CV7 ST30 KI11 KI16 KI21 SP4',
    '小腹 CV1 ST30 KI11 KI16 KI21 胸中 咽',
    '示腹侧上行一支，循脐旁，散布胸中。公孙通冲脉。',
    '起于气冲，并足阳明之经，夹脐上行，至胸中而散。',
  ),
  vessel(
    'dai',
    '带脉',
    'LR13 GB26 GB27 GB28 GB41',
    'LR13 GB26 GB27 GB28 髂嵴 腰 -髂嵴 -GB28 -GB27 -GB26 -LR13',
    '从季胁向下，经腰腹两侧环行如带。足临泣通带脉。',
    '起于季胁，回身一周。',
  ),
  vessel(
    'yinqiao',
    '阴跷脉',
    'KI2 KI6 KI8 BL1',
    'KI2 KI6 KI8 KI10 LR9 腹股沟 腹侧 胸中 颈侧 BL1',
    '沿内踝、小腿及大腿内侧上行，过胸颈到内眼角。照海为交会穴。',
    '起于跟中，循内踝上行，至咽喉。',
  ),
  vessel(
    'yangqiao',
    '阳跷脉',
    'BL62 BL61 BL59 GB29 SI10 LI15 LI16 ST4 ST1 BL1',
    'BL62 BL59 GB34 GB31 GB29 胸侧 SI10 LI15 ST4 ST1 BL1 GB20',
    '由外踝向上经腿外侧、髋、肩和面部。申脉为交会穴。',
    '起于跟中，循外踝上行，入风池。',
  ),
  vessel(
    'yinwei',
    '阴维脉',
    'KI9 SP13 SP15 SP16 LR14 CV22 CV23 PC6',
    'KI9 KI10 LR9 SP13 SP15 SP16 LR14 CV22 CV23',
    '小腿内侧向上，经腹部和胁肋，至前颈与任脉相会。内关通阴维。',
    '阴维起于诸阴交也。',
  ),
  vessel(
    'yangwei',
    '阳维脉',
    'BL63 GB35 GB29 SI10 GB21 GB14 GB20 GV16 TE5',
    'BL63 GB35 GB31 GB29 胸侧 SI10 GB21 颈侧 耳前 GB14 GB18 GB20 GV16',
    '从足外侧沿腿、躯干外侧至肩，过头侧至后项。外关通阳维。',
    '阳维阴维者，维络于身。',
  ),
]
// The points following the source in each row are spatial references.
// The 15 collaterals are not an additional set of numbered points.
// Short reading anchors from 灵枢 · 经脉, in simplified characters.
// Keep the received terminology separate from modern point names and paths.
const collateralPhrases = {
  LU: '散入于鱼际',
  LI: '别入太阴',
  ST: '下络喉嗌',
  SP: '入络肠胃',
  HT: '系舌本',
  SI: '上走肘',
  BL: '别走少阴',
  KI: '当踝后绕跟',
  PC: '系于心包络',
  TE: '注胸中',
  GB: '下络足跗',
  LR: '别走少阳',
  CV: '名曰尾翳',
  GV: '散头上',
  SP21: '布胸胁',
}
const collateral = (code, name, path, note, back = false) => ({
  key: 'luo-' + code,
  origin: collateralPhrases[code],
  name,
  path,
  note,
  back,
  points: [...new Set(path.split(' ').filter((p) => /^[A-Z]/.test(p)))],
})
export const collaterals = [
  collateral('LU', '手太阴之络', 'LU7 掌 LU10', '列缺分出，入掌散布于鱼际，别走手阳明。'),
  collateral(
    'LI',
    '手阳明之络',
    'LI6 LI11 LI15 颈侧 下齿 耳中',
    '偏历分出，别走太阴，沿臂肩上行，联系齿与耳。',
  ),
  collateral(
    'ST',
    '足阳明之络',
    'ST40 ST35 ST31 腹侧 ST12 颈侧 GV20',
    '丰隆分出，别走太阴，沿小腿外侧上行至项与头。',
  ),
  collateral('SP', '足太阴之络', 'SP4 SP6 SP9 SP12 小肠 胃', '公孙分出，别走阳明，向上入腹，联系肠胃。'),
  collateral(
    'HT',
    '手少阴之络',
    'HT5 HT3 HT1 心 舌根 眼系',
    '通里分出，别走太阳，上行入心，连及舌根和眼系。',
  ),
  collateral('SI', '手太阳之络', 'SI7 SI8 SI9', '支正分出，别走少阴，沿前臂上行过肘，联系肩部。', true),
  collateral(
    'BL',
    '足太阳之络',
    'BL58 BL57 KI9',
    '飞扬分出，向小腿内侧联系足少阴经。图中阴侧标点仅供对照。',
    true,
  ),
  collateral(
    'KI',
    '足少阴之络',
    'KI4 KI3 KI10 下肢 腰 心包',
    '大钟分出，别走太阳，上行至心包，另有联系腰脊的走向。',
  ),
  collateral('PC', '手厥阴之络', 'PC6 PC3 PC2 PC1 心包 心', '内关分出，别走少阳，循上肢内面联系心包与心系。'),
  collateral('TE', '手少阳之络', 'TE5 TE10 TE13 肩 胸中 PC1', '外关分出，上行绕上臂外侧入胸，联系手厥阴。'),
  collateral('GB', '足少阳之络', 'GB37 足背 LR3', '光明分出，别走厥阴，另一方向下布于足背。'),
  collateral(
    'LR',
    '足厥阴之络',
    'LR5 LR8 LR9 腹股沟',
    '蠡沟分出，别走少阳，沿小腿内侧向上。示意至腹股沟区域。',
  ),
  collateral('CV', '任脉之络', 'CV15 CV12 腹侧 SP15', '鸠尾分出，向下散布于腹部。两侧可切换观察。'),
  collateral(
    'GV',
    '督脉之络',
    'GV1 BL25 BL18 BL11 BL10 GV20',
    '长强分出，沿脊柱两侧上行，向头部散布，联系足太阳。',
    true,
  ),
  collateral(
    'SP21',
    '脾之大络',
    'SP21 GB23 SP18 胸中',
    '大包分出，散布胸胁，和从公孙分出的脾经络脉分别展示。',
  ),
]
export const routes = [...extraordinary, ...collaterals]
export const sets = [
  ['四关穴', 'LI4 LR3', '手足原穴的双侧对照'],
  ['四总穴', 'ST36 BL40 LU7 LI4', '《四总穴歌》 · 肚腹三里留，腰背委中求，头项寻列缺，面口合谷收。'],
  ['冲脉与阴维', 'SP4 PC6', '八脉交会 · 公孙与内关'],
  ['督脉与阳跷', 'SI3 BL62', '八脉交会 · 后溪与申脉'],
  ['带脉与阳维', 'GB41 TE5', '八脉交会 · 足临泣与外关'],
  ['任脉与阴跷', 'LU7 KI6', '八脉交会 · 列缺与照海'],
  ['胸腹对照', 'CV12 PC6 ST36 SP4', '比较前臂、小腿及腹部标志'],
  ['背俞与募穴', 'BL13 LU1 BL15 CV14', '对照胸腹与背部的传统对应关系'],
  ['头与四肢', 'HT7 PC6 SP6 GV24+', '观察腕部相邻两穴，并与小腿、眉间对照。'],
  ['颈肩与手腕', 'GB20 GB21 SI3 LU7', '从枕后到肩部，再比较手腕两侧的分布。'],
  ['腰背与下肢', 'GV4 BL23 BL40 BL60', '先对照腰部同一水平的穴位，再向下观察膝后与外踝。'],
]
export const pairStart = sets.length
export const categories = {}
const tag = (code, name) => (categories[code] ??= []).push(name)
for (const row of [
  'LU 11 10 9 8 5 9 7',
  'LI 1 2 3 5 11 4 6',
  'ST 45 44 43 41 36 42 40',
  'SP 1 2 3 5 9 3 4',
  'HT 9 8 7 4 3 7 5',
  'SI 1 2 3 5 8 4 7',
  'BL 67 66 65 60 40 64 58',
  'KI 1 2 3 7 10 3 4',
  'PC 9 8 7 5 3 7 6',
  'TE 1 2 3 6 10 4 5',
  'GB 44 43 41 38 34 40 37',
  'LR 1 2 3 4 8 3 5',
]) {
  const [channel, ...numbers] = row.split(' ')
  numbers.forEach((v, i) => tag(channel + v, '井荥输经合原络'[i] + '穴'))
}
for (const code of ['CV15', 'GV1', 'SP21']) tag(code, '络穴')
for (const code of ['SI3', 'LU7', 'SP4', 'GB41', 'KI6', 'BL62', 'PC6', 'TE5']) tag(code, '八脉交会穴')
for (const [name, codes] of Object.entries({
  郄穴: 'LU6 LI7 ST34 SP8 HT6 SI6 BL63 KI5 PC4 TE7 GB36 LR6 BL59 KI8 GB35 KI9',
  背俞穴: 'BL13 BL25 BL21 BL20 BL15 BL27 BL28 BL23 BL14 BL22 BL19 BL18',
  募穴: 'LU1 ST25 CV12 LR13 CV14 CV4 CV3 GB25 CV17 CV5 GB24 LR14',
  八会穴: 'LR13 CV12 CV17 BL17 GB34 LU9 BL11 GB39',
  下合穴: 'ST36 ST37 ST39 BL39 BL40 GB34',
}))
  for (const code of codes.split(' ')) tag(code, name)
export const order = ['LU', 'LI', 'ST', 'SP', 'HT', 'SI', 'BL', 'KI', 'PC', 'TE', 'GB', 'LR']

// Generate both directions of each paired channel from the same point
// classification used in the study filters. Preserve the original set URLs.
const channelNames = ['肺', '大肠', '胃', '脾', '心', '小肠', '膀胱', '肾', '心包', '三焦', '胆', '肝']
const byTag = (i, tag) =>
  Object.keys(categories).find((code) => code.startsWith(order[i]) && categories[code].includes(tag))
for (const [i, name] of channelNames.entries()) {
  const paired = i ^ 1
  sets.push([
    name + '原 · ' + channelNames[paired] + '络',
    byTag(i, '原穴') + ' ' + byTag(paired, '络穴'),
    `比较${name}经原穴与${channelNames[paired]}经络穴的体表位置。`,
  ])
}

// Excerpts are for comparing the sequence in historical texts.
export const literatureStart = sets.length
sets.push(
  [
    '背部俞穴歌 · 上背',
    'BL12 BL13 BL14 BL15 BL16',
    '《针灸大成》卷四“风门、肺俞，厥阴、心、督”。依次对照上背内侧一线。',
  ],
  [
    '腹部中穴歌 · 胸前',
    'CV22 CV21 CV20 CV19 CV18 CV17',
    '《针灸大成》卷四“天突、璇玑，华盖、紫宫，玉堂、膻中”。歌从上向下，今序从下向上。',
  ],
  [
    '腹部中穴歌 · 上腹',
    'CV14 CV13 CV12 CV11 CV10 CV9',
    '《针灸大成》卷四“巨阙、上脘，中脘、建里，下脘、水分”。观察与脐的相对高度。',
  ],
  [
    '八法交会八穴歌 · 上下肢',
    'SP4 PC6 GB41 TE5 SI3 BL62 LU7 KI6',
    '《针灸大成》卷五。按歌诀先后，交替观察上、下肢四组交会穴。仅作古籍配穴研习。',
  ],
)

// Branches selected for the illustrated routes. Excerpts follow the wording
// of the corresponding channel sections of Zhen Jiu Da Cheng.
export const branchReadings = {
  LU: '从腕后列缺穴，直出次指内廉出其端。',
  LI: '从缺盆上颈贯颊，入下齿中，还出挟口，交人中。',
  ST: '起胃下口，循腹里，下至气冲而合。',
  SP: '复从胃别上膈，注心中。',
  HT: '从心系，上侠咽，系目。',
  SI: '从缺盆贯颈上颊，至目锐眦，却入耳中。',
  BL: '从膊内左右别，下贯胛，侠脊内。',
  KI: '从肺出络心，注胸中。',
  PC: '从掌中循小指次指出其端。',
  TE: '从膻中上出缺盆，上项，侠耳后直上。',
  GB: '别跗上，入大指，循歧骨内出其端。',
  LR: '复从肝，别贯膈，上注肺。',
}

// Group by source, not by a suggested treatment. The classical text lists
// 金津 and 玉液 separately. The paired model has one identifier for both.
export const readingStart = sets.length
const dacheng = [
  '《针灸大成》· 鼻口门',
  'https://www.shidianguji.com/book/NCM011X411999030508/chapter/1ly7my208nnrv',
]
const training = ['南阳医专中医系 · 综合实训项目及评分标准', 'https://zyx.nymc.edu.cn/info/1083/4661.htm']
sets.push(
  [
    '消渴 · 古籍条目',
    'GV26 CV24 EX-HN12 LI11 PC8 LR3 LR2 SP5 KI2 SP1',
    '《针灸大成》鼻口门按病名列穴。原文分列金津、玉液，图谱用一条双侧记录表示。可与现代教学资料的分组比较。',
    dacheng,
  ],
  ['上消 · 教学对照', 'LU9 HT8', '现代教学资料节选。观察手太阴和手少阴的两个参照穴。', training],
  ['中消 · 教学对照', 'ST44 SP8', '现代教学资料节选。对比足阳明和足太阴在足部与小腿的分布。', training],
  ['下消 · 教学对照', 'KI7 LR3', '现代教学资料节选。太冲也见于古籍条目，试比较两份资料的编排。', training],
)
