import { CatmullRomCurve3, MathUtils, Vector3 } from 'three'

// Representative fields, in µm. The lung overview embeds one enlarged
// copy of the alveolar graph between a fitted arteriole and venule.
const tissue = [
  '通用组织示意',
  '小动脉',
  '毛细血管网',
  '小静脉',
  '血液向组织释放氧，组织产生的二氧化碳进入血液。',
]
export const samples = {
  lung: [
    '肺泡隔',
    '肺小动脉',
    '肺泡毛细血管网',
    '肺小静脉',
    '沿蓝、紫、红渐变的管壁追踪血流。红细胞从暗红变为鲜红，示意血液在肺泡隔内摄氧。',
  ],
  heart: [
    '心肌',
    '冠脉小动脉',
    '心肌毛细血管',
    '小静脉',
    '毛细血管大致平行于心肌纤维，横向分支连通相邻血管。',
  ],
  muscle: [
    '骨骼肌',
    '小动脉',
    '肌纤维间毛细血管',
    '小静脉',
    '沿肌纤维走行的毛细血管向肌肉输送氧和营养物质。',
  ],
  kidney: [
    '肾小球',
    '入球小动脉',
    '肾小球毛细血管袢',
    '出球小动脉',
    '水和小分子滤入肾小囊，血细胞留在管内。出球小动脉再通向第二组毛细血管。',
  ],
  liver: [
    '肝小叶局部',
    '门静脉支＋肝动脉支',
    '肝血窦',
    '中央静脉',
    '两路血液在肝血窦混合，沿肝细胞索之间的间隙流向中央静脉。',
  ],
  skin: [
    '真皮乳头',
    '小动脉',
    '毛细血管袢',
    '小静脉',
    '毛细血管在真皮乳头内折返。表皮没有血管，靠扩散获得营养。',
  ],
  stomach: [
    '胃体黏膜',
    '小动脉',
    '胃小凹周围网',
    '小静脉',
    '这里放大了胃小凹周围的浅层血管网。胃腺深部还有另一层血管网，图中未展开。',
  ],
  colon: [
    '结肠黏膜',
    '小动脉',
    '肠腺周围网',
    '小静脉',
    '从黏膜表面观察，毛细血管环绕肠腺开口，形成蜂窝状的网。可与小肠绒毛对照。',
  ],
  bowel: [
    '小肠绒毛',
    '绒毛小动脉',
    '上皮下毛细血管网',
    '小静脉',
    '小动脉向绒毛尖端延伸，分支形成上皮下血管网，吸收的葡萄糖等经门静脉入肝。',
  ],
  brain: [
    '脑组织',
    '小动脉',
    '脑毛细血管网',
    '小静脉',
    '脑毛细血管向神经组织供氧。内皮细胞间的紧密连接是血脑屏障的重要组成部分。',
  ],
  tissue,
}
export function sampleFor(id) {
  if (id === 'pulm') return 'lung'
  if (id === 'diaphragm') return 'muscle'
  if (id === 'hindbrain') return 'brain'
  return Object.hasOwn(samples, id) ? id : 'tissue'
}

// Oxygenation is illustrative. At rest alveolar gas equilibration normally
// occurs early in the transit (https://www.ncbi.nlm.nih.gov/books/NBK493219/).
export function oxygen(kind, p) {
  if (kind === 'lung') return MathUtils.smoothstep(p, 0, 1 / 3)
  if (kind === 'kidney') return 1 - 0.09 * p
  return (kind === 'liver' ? 0.6 : 1) * (1 - MathUtils.smoothstep(p, 0, 1))
}

// Wall colours trace the route from inlet to outlet at both scales.
// Only the cells follow the earlier rise in oxygenation.
export const lungWallTransition = { start: 0.2, end: 0.8 }
export function wallMix(kind, p, source) {
  if (kind === 'lung') return MathUtils.smoothstep(p, lungWallTransition.start, lungWallTransition.end)
  if (source === 'artery') return 1
  if (source === 'portal') return 0
  return oxygen(kind, p)
}

const v = (x, y, z) => new Vector3(x, y, z)
const { sin, cos } = Math
const { lerp } = MathUtils
export function createBed(kind) {
  let seed = 5783
  const jitter = (r) => ((seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1) * r
  const edges = []
  const node = (pos, radius, p) => ({ pos, radius, p, next: [] })
  // One centreline drives both the continuous vessel wall and cell motion.
  function join(a, b, via = [], source) {
    const curve = new CatmullRomCurve3([a.pos, ...via, b.pos])
    const length = curve.getLength()
    const n = Math.ceil(length / 1.6)
    const points = curve.getSpacedPoints(n).map((pos, i) => ({
      pos,
      radius: lerp(a.radius, b.radius, i / n),
      p: lerp(a.p, b.p, i / n),
    }))
    const edge = { a, b, points, source, length }
    edges.push(edge)
    a.next.push(edge)
  }
  const lung = kind === 'lung',
    renal = kind === 'kidney',
    liver = kind === 'liver'
  const muscle = kind === 'heart' || kind === 'muscle',
    villus = kind === 'bowel'
  const mucosa = kind === 'stomach' || kind === 'colon'
  const half = mucosa ? 90 : muscle ? 99 : renal ? 88 : villus ? 102 : 72
  const gap = mucosa ? 29 : lung ? 15.3 : muscle ? 18 : renal ? 16 : liver ? 21 : 19
  // The lung sample follows a curved portion of the shared alveolar septum.
  // Human capillary diameter ~5–8 µm, mean ~6.3 (PMCID PMC3630377).
  const radius = lung ? 3.15 : liver ? 5.6 : renal ? 4.35 : 3.35
  function surface(x, y) {
    if (lung) {
      // A capillary sheet on a roughly 200 µm alveolus, viewed from outside.
      const a = x / 109,
        b = y / 105
      const X = 109 * sin(a) * cos(b),
        Y = 105 * sin(b)
      return v(
        X + 3 * sin(0.09 * Y + 0.04 * X),
        Y + 3 * cos(0.09 * X + 0.035 * Y),
        109 * cos(a) * cos(b) - 68 + 2 * sin(0.095 * Y + 0.06 * X),
      )
    }
    if (renal) {
      const a = x / 52
      return v(
        59 * sin(a) * (1 + 0.3 * sin(y / 11 + a * 2)),
        65 * cos(a) + 0.6 * y - 17 + 10 * sin(y / 12 + a * 4),
        0.87 * y + 8 * sin(a * 4 + y / 12),
      )
    }
    if (kind === 'stomach') return v(x, y, 16 * sin(y / 36) + 6 * cos(x / 19))
    if (kind === 'colon') return v(x, y, 15 * cos(y / 60) + 3 * sin(x / 30))
    if (villus) return v(46 * sin(y / 50), -x * 0.85, 46 * cos(y / 50) - 10)
    if (liver) return v(x, y * (1 - (0.32 * x) / half), 8 * sin(y / 20 + x / 44))
    if (kind === 'brain')
      return v(
        x + 6 * cos(y * 0.07),
        y + 5 * cos(x * 0.07),
        21 * sin(y * 0.069 + x * 0.04) + 11 * cos(x * 0.08),
      )
    return v(x, y, 5 * cos(x / 38 + y / 21) + (muscle ? 1 : 10) * sin((x + y) / 28))
  }
  const inlet = node(v(), 8, 0)
  const outlet = node(v(), 9.5, 1)
  const roots = [inlet]
  if (kind === 'skin') {
    inlet.pos.set(-119, -73, 14)
    outlet.pos.set(119, -86, -14)
    const lower = (i, side) =>
      node(
        v((i - 3.5) * 28 + side * 6, -51 - side * 9 + jitter(3), -side * 14),
        3.5 + (side < 0 ? 7 - i : i) * 0.57,
        side < 0 ? 0 : 1,
      )
    let start = inlet,
      end
    for (let i = 0; i < 8; i++) {
      const a = lower(i, -1),
        b = lower(i, 1)
      a.divisor = 8 - i
      const x = (i - 3.5) * 28 + jitter(3),
        y = 55 + jitter(15)
      const apex = node(v(x, y, jitter(4)), 3.6, 0.46)
      join(start, a)
      join(a, apex, [v(x - 8, -21, 5), v(x - 7 + jitter(2), y - 14, 3), v(x - 5, y - 3, 2)])
      join(apex, b, [v(x + 6, y - 4, -1), v(x + 8 + jitter(2), y - 24, -3), v(x + 7, -20, -6)])
      if (end) join(end, b)
      start = a
      end = b
    }
    join(end, outlet)
    return { edges, roots, outlet, surface }
  }

  // A correlated drift gives neighbouring channels a common course.
  // Stagger exchange junctions and vary their spacing across the sheet.
  const lanes = Array.from({ length: 9 }, () => ({
    shift: jitter(0.28),
    phase: jitter(Math.PI),
    swing: 0.12 + jitter(0.045),
  }))
  const sections = mucosa ? 4 : lung ? 8 : muscle ? 6 : 5
  const pits = []
  let first, last
  for (let col = 0; col <= sections * 2; col++) {
    const step = Math.floor((col + 1) / 2)
    const p = col / (sections * 2)
    const count = (mucosa ? 6 : 8) + (muscle ? 0 : step % 2)
    const row = Array.from({ length: count }, (_, i) => {
      const { shift, phase, swing } = lanes[i]
      const x = half * (p * 2 - 1) + (half / sections) * (0.42 * sin(phase + 4 * p) + jitter(0.19))
      const y =
        (i - (count - 1) / 2 + shift * 0.54 + swing * sin(phase + 8 * p)) * gap +
        jitter(muscle ? 1 : 1.9) +
        gap * (0.23 * sin(8 * p + i * 0.42) + 0.15 * sin(4 * p + phase))

      const pos = surface(x, y)
      pos.z += jitter(renal ? 3 : lung ? 1 : 1.65) + sin(phase + p * 7) * (muscle ? 4 : 1.8)
      return node(pos, radius + jitter(radius * 0.115), p)
    })
    if (mucosa && last?.length === row.length) {
      for (let i = 1; i < count; i++) {
        const center = row[i].pos
          .clone()
          .add(row[i - 1].pos)
          .add(last[i].pos)
          .add(last[i - 1].pos)
          .multiplyScalar(0.25)
        pits.push(center)
      }
    }
    if (!last) first = row
    else {
      const joinLane = (a, b, cross = false) => {
        const dir = b.pos.clone().sub(a.pos)
        const mid = a.pos.clone().lerp(b.pos, 0.5)
        // Bow out around a crypt, with a little tortuosity along a
        // fibre and a transverse turn on a communicating vessel.
        if (mucosa && !cross) {
          mid.x += dir.y * 0.085
          mid.y -= dir.x * 0.085
        }
        mid.add(v(jitter(0.92), jitter(0.92), jitter(0.84)))
        const turn = dir.clone().multiplyScalar(0.26)
        if (cross && muscle) turn.y *= 1.48
        else if (muscle) {
          turn.y *= 0.69
          turn.z *= 0.8
        }
        const c = a.pos.clone().add(turn).lerp(mid, 0.19)
        const d = b.pos.clone().sub(turn).lerp(mid, 0.17)
        join(a, b, [c, mid, d])
      }
      for (let i = 0; i < Math.min(last.length, row.length); i++) joinLane(last[i], row[i])
      if (last.length !== row.length) {
        const growing = row.length > last.length
        for (let i = 0; i < Math.min(last.length, row.length); i++) {
          if (i < Math.min(last.length, row.length) - 1 && jitter(1) > (lung ? 0.56 : renal ? 0.22 : 0.06))
            continue
          joinLane(last[i + Number(!growing)], row[i + Number(growing)], true)
        }
      } else if (muscle) {
        // Isolated transverse bridges between otherwise parallel fibres.
        const j = Math.floor((jitter(0.499) + 0.5) * (row.length - 1))
        if (jitter(1) > 0.0) joinLane(last[j], row[j + 1], true)
        else joinLane(last[j + 1], row[j], true)
      }
    }
    last = row
  }

  inlet.pos.copy(surface(-half - 67, -16))
  outlet.pos.copy(surface(half + 67, 20))
  if (lung) {
    inlet.pos.set(-138, -26, -48)
    outlet.pos.set(138, 27, -43)
  }
  if (renal) {
    inlet.pos.set(-16, -96, 8)
    inlet.radius = 10
    outlet.pos.set(16, -96, 8)
    outlet.radius = 7
  }
  if (villus) {
    inlet.pos.set(0, -138, -19)
    outlet.pos.set(25, -138, 25)
  }
  if (liver) {
    inlet.pos.set(-149, -28, 2)
    inlet.radius = 12
    outlet.radius = 14
    const artery = node(v(-149, 55, 8), 6, 0)
    const portal = node(v(-119, 3, 4), 12, 0)
    join(inlet, portal, [], 'portal')
    join(artery, portal, [v(-131, 34, 12)], 'artery')
    roots.push(artery)
    feed(portal, first, false)
  } else if (villus) {
    const tip = node(v(0, 106, -11), 7, 0)
    join(inlet, tip, [v(2, -34, -16), v(-2, 50, -14)])
    feed(tip, first, false)
  } else feed(inlet, first, false)
  feed(outlet, last, true)
  // Match every terminal to a real branch node at both ends.
  function feed(root, leaves, reverse) {
    const pair = (group) => {
      if (group.length === 1) return group[0]
      const mid = Math.floor(group.length / 2 + (group.length > 4 ? jitter(0.95) : 0))
      const a = pair(group.slice(0, mid)),
        b = pair(group.slice(mid))
      const pos = a.pos
        .clone()
        .lerp(b.pos, 0.5)
        .lerp(root.pos, group.length === 8 ? 0.43 : 0.25)
      pos.add(v(jitter(3), jitter(3), jitter(3)))
      const parent = node(pos, radius * group.length ** 0.32, Number(reverse))
      for (const child of [a, b]) {
        const bend = parent.pos.clone().lerp(child.pos, 0.46)
        bend.y += (child.pos.y - parent.pos.y) * 0.15
        bend.z += jitter(2.5)
        const lead = parent.pos.clone().lerp(child.pos, 0.22)
        lead.y += 0.12 * (child.pos.y - parent.pos.y)
        const exit = child.pos.clone().lerp(bend, 0.37)
        if (reverse) join(child, parent, [exit, bend, lead])
        else join(parent, child, [lead, bend, exit])
      }
      return parent
    }
    const trunk = pair(leaves)
    if (reverse) join(trunk, root)
    else join(root, trunk)
  }
  return { edges, roots, outlet, surface, pits }
}

// Stagger cells between consecutive branches. For a subpapillary plexus
// split off one share per loop and pass the remaining shares downstream.
export function bloodPaths(bed) {
  const forks = new Map()
  const paths = []
  // Sparse cross-links may receive a cell only on the next pass through
  // an upstream fork. Continue the schedule until all links were visited.
  const visited = new Set()
  for (let i = 0; i < 32 || (visited.size < bed.edges.length && i < 192); i++) {
    let at = bed.roots[bed.roots.length === 2 && i % 4 === 0 ? 1 : 0]
    const route = []
    while (at.next.length) {
      const index = forks.get(at) || 0
      forks.set(at, index + 1)
      const branch = at.divisor ? Number(index % at.divisor !== 0) : index % at.next.length
      const edge = at.next[branch]
      route.push(edge)
      visited.add(edge)
      at = edge.b
    }
    paths.push(route)
  }
  return paths
}
