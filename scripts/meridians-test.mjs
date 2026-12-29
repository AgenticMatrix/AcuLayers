import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Euler, Quaternion, Vector3 } from 'three'
import { neijingIndex, historicalNames } from '../src/neijing.js'
import { atlas, body as assembly } from './surface-check.mjs'
import { regionGeometry, regionSource } from '../src/indication-regions.js'
import { femaleGeometry, femaleLandmark } from '../src/female.js'
import { lungCourse, makeCourse, segmentCourse } from '../src/course-view.js'
import { lessons, routes, categories, sets } from '../src/meridian-courses.js'
import { lookup as anatomy } from '../src/data.js'
import {
  indications,
  indicationOptions,
  indicationFocus,
  indicationMatch,
  indicationPanel,
  sourceGroup,
  indicationSource,
} from '../src/meridian-indications.js'
import { acceptsDemo, demoPose } from '../src/meridian-demo-pose.js'
import { axisSpec, buildAxis } from '../src/meridian-axes.js'
import songs from '../src/meridian-songs.json' with { type: 'json' }
import { period, readingOf, phaseOfDay, clockTime } from '../src/meridian-reading.js'
import { pages } from '../src/meridian-sources.js'
import { pairStart, literatureStart, readingStart, collaterals } from '../src/meridian-courses.js'
import { scales, scaleFor, siteChoices, quizOrder } from '../src/meridian-study.js'
import { registerSurface, fitSurface, pointRotation, exposed } from '../src/meridian-surface.js'
import { collateralRotation, visibleSamples } from '../src/meridian-collateral.js'

const { points, channels, cunReference } = JSON.parse(readFileSync('src/meridians.json'))
const modeled = points.filter((p) => p.pos)
assert.equal(channels.length, 15)
assert.equal(channels.filter((c) => c.locatingRule).length, 14)
assert.equal(cunReference.length, 8)
assert.equal(points.filter((p) => p.locating?.caution).length, 16)
for (const point of points) {
  assert.equal(Boolean(point.locating), Boolean(point.pos), point.code)
  if (point.pos) {
    for (const field of ['posture', 'locate', 'guideFormula'])
      assert(point.locating[field]?.trim(), point.code + ' ' + field)
    if (point.code === 'LU4') assert.match(point.locating.reference, /12346.*5\.1\.4/)
    assert(point.pinyin && point.clause && point.location)
    if (point.sites) assert.deepEqual(point.pos, point.sites[0])
  }
}
assert.equal(new Set(points.map((p) => p.code)).size, 419)
assert.equal(modeled.length, 419)
assert.equal(new Set(points.map((p) => p.name)).size, 419)
// The textual total includes repeats. Only a known modern correspondence can supply a pin.
const classic = neijingIndex(points)
assert.equal(pages.size, 413)
assert.equal(pages.get('LU1'), 13)
assert.equal(scaleFor({ code: 'PC2' }), -1)
assert.equal(
  scaleFor({ code: 'PC6' }, (k) => k !== 'PC7'),
  -1,
)
assert.equal(scaleFor({ code: 'PC6' }), 2)
assert.deepEqual([23, 0, 1, 2, 3, 4, 5].map(period), [10, 10, 11, 11, 0, 0, 1])
assert.equal(literatureStart - pairStart, 12)
for (const [, codes] of sets.slice(pairStart, literatureStart)) {
  const [primary, paired] = codes.split(' ')
  assert(categories[primary].includes('原穴') && categories[paired].includes('络穴'))
}
const regions = new Map()
for (const p of points) {
  const items = indications(p, true)
  assert.equal(items.length > 0, p.code !== 'ST17', p.code)
  for (const female of [true, false]) {
    const options = indicationOptions(p, female)
    const focus = indicationFocus(options)
    const panel = indicationPanel(p, options, focus)
    assert.match(panel, /<a .*href="https:/)
    assert.equal(new Set(options.map((t) => t.key)).size, options.length)
    assert.equal(panel.match(/ checked/g)?.length || 0, options.length, p.code)
    if (p.code === 'ST17') {
      assert.equal(focus, null)
      continue
    }
    assert.deepEqual(focus.items, options)
    assert.deepEqual(new Set(focus.organs), new Set(indications(p, female).flatMap((t) => t.organs)))
    assert.deepEqual(indicationFocus(options, 'none').items, [])
    for (const item of options) {
      assert.deepEqual(indicationFocus(options, item.key).items, [item])
      if (item.layer) regions.set(item.key, regionSource(item))
    }
  }
  for (const t of items) {
    assert(t.label && t.term && (t.organs.length || t.layer), p.code)
    for (const organ of t.organs) assert(anatomy[organ], p.code + ' ' + organ)
    if (t.key === 'uterus') assert.equal(indications(p, false).find((v) => v.key === t.key).layer, 'bones')
  }
}
const ququan = indicationOptions({ code: 'LR8' }, false)
assert.match(ququan.find((t) => t.key === 'pelvis').term, /月经不调、痛经、带下/)
assert.deepEqual(indicationFocus(ququan, 'bladder,knee').organs, ['bladder'])
assert.equal(indicationFocus(ququan, 'knee').label, '膝关节')
assert.equal(indicationMatch({ code: 'ST36' }, '胃痛').organs[0], 'stomach')
assert.equal(indications({ code: 'PC6' })[0].organs[0], 'heart')
assert.equal(indications({ code: 'LU1' })[0].organs[0], 'lung')
assert.equal(indicationMatch({ code: 'LI4' }, '头痛').layer, 'bones')
const [opening, ...body] = classic.passages
assert.equal(new Set(classic.passages.map((g) => g.id)).size, 40)
assert.equal(opening.count, 5)
assert.equal(
  body.reduce((n, g) => n + g.count, 0),
  360,
)
assert.equal(classic.entries.length, 161)
assert.equal(classic.sites, 305)
assert.deepEqual(
  classic.mentions.get('GV20').map((g) => g.id),
  ['heat', 'head'],
)
assert(!classic.mentions.has('GV24+'))
for (const code of Object.keys(historicalNames)) assert(classic.mentions.has(code), code)
for (const g of classic.passages) {
  assert.equal(new Set(g.entries).size, g.entries.length, g.name)
  for (const p of g.entries) {
    assert(p.pos && !p.sites && classic.entries.includes(p), p.code)
    assert(classic.mentions.get(p.code).includes(g), p.code)
  }
  const mapped = g.entries.reduce((n, p) => n + (p.bilateral ? 2 : 1), 0)
  assert.equal(g.count - mapped, g === opening ? 1 : 0, g.name)
}
const projected = points.filter((p) => p.projection)
assert.equal(projected.length, 7)
assert.deepEqual(quizOrder(projected), [])
assert.equal(new Set(quizOrder(points)).size, 10)
const glabella = points.find((p) => p.code === 'GV24+')
assert(glabella.aliases.includes('EX-HN3') && glabella.channel === 'GV')
assert(!points.some((p) => p.code === 'EX-HN3'))
for (const p of points.filter((p) => p.sites)) {
  const count = p.sites.reduce((n, [x]) => n + (x ? 2 : 1), 0)
  for (const side of [1, -1]) {
    const html = siteChoices(p, p.sites.length - 1, side)
    assert.equal(html.match(/<option/g)?.length, count, p.code)
    assert.equal(html.match(/selected/g)?.length, 1, p.code)
  }
}
assert.equal(points.filter((p) => p.locating.renji).length, 152)
assert.equal(points.filter((p) => p.channel !== 'EX').length, 362)
assert.equal(points.filter((p) => p.channel === 'EX' && p.clause !== '补充').length, 51)
assert.equal(points.filter((p) => p.clause === '补充').length, 6)
assert.equal(Object.keys(lessons).length, 14)
assert.deepEqual(Object.keys(songs).sort(), Object.keys(lessons).sort())
for (const word of ['腰痛', '肩疼', '膝痛', '鼻塞', '咽痛', '胸痛', '恶心']) {
  assert(
    points.some((p) => indicationMatch(p, word, true)?.rank >= 2),
    word,
  )
}
assert.equal(indicationMatch({ code: 'PC6' }, '恶心', false).rank, 3)
assert.match(readingOf('内关'), /PC6/)
for (const song of Object.values(songs))
  for (const c of song) if (/[一-鿿]/.test(c)) assert(!readingOf(c).includes('未收录'), c)
const calibrated = points.filter((p) => axisSpec(p) || scaleFor(p) >= 0)
const initial = points.filter((p) => p.locating?.renji)
assert.equal(calibrated.length, 419)
assert.equal(points.filter((p) => axisSpec(p)?.regional).length, 182)
assert.equal(initial.length, 152)
for (const point of initial) assert(calibrated.includes(point), point.code)
assert(points.every((p) => sourceGroup(p) && indicationSource(p).includes('https://')))
assert.equal(points.filter((p) => p.channel === 'EX' && pages.has(p.code)).length, 51)
assert.equal(points.filter((p) => p.clause === '补充').length, 6)
assert.equal(collaterals.filter((r) => r.origin).length, 15)
assert.equal(sets.slice(readingStart).filter((s) => s[3]?.[1].startsWith('https://')).length, 4)
assert.equal(phaseOfDay(0), 0.5)
assert.equal(phaseOfDay(1380), 0)
assert.equal(clockTime(1439.1), '23∶59')
for (let m = 0; m < 1440; m++) {
  assert.equal(period(m / 60), period(Math.floor(m / 60)))
  assert(phaseOfDay(m) >= 0 && phaseOfDay(m) < 1)
}
console.log(calibrated.length, 'named points with an axis or a ruler')
function checkSegments(course) {
  let prev = course.path[0]
  for (let i = 0; i < course.labels.length - 1; i++) {
    const segment = segmentCourse(course, i)
    assert.equal(segment.path[0], prev)
    if (course.surface) {
      const { stops, samples } = course.surface
      assert.deepEqual(segment.surface.stops, [0, stops[i + 1] - stops[i]])
      assert.equal(segment.surface.samples[0], samples[stops[i]])
      assert.equal(segment.surface.samples.at(-1), samples[stops[i + 1]])
      assert.equal(segment.surface.samples.length, segment.path.length)
    } else assert.equal(segment.path.length, segment.labels[1][0] * 14 + 1)
    for (const id of segment.organs) assert(anatomy[id], id)
    prev = segment.path.at(-1)
  }
  assert.equal(prev, course.path.at(-1))
}
assert.equal(new Set(routes.map((r) => r.key)).size, 23)
const codes = new Set(points.map((p) => p.code))
for (const l of Object.values(lessons)) for (const k of l.organs) assert(anatomy[k], k)
for (const code of [
  ...Object.keys(categories),
  ...sets.flatMap((s) => s[1].split(' ')),
  ...routes.flatMap((r) => r.points),
  ...scales.flatMap((s) => s.codes),
])
  assert(codes.has(code), code)
for (const [name, count] of [
  ['络穴', 15],
  ['八脉交会穴', 8],
  ['原穴', 12],
  ['郄穴', 16],
  ['八会穴', 8],
  ['背俞穴', 12],
  ['募穴', 12],
  ['下合穴', 6],
])
  assert.equal(Object.values(categories).filter((tags) => tags.includes(name)).length, count)
assert.deepEqual(
  modeled.filter((p) => p.channel === 'LU').map((p) => p.code),
  Array.from({ length: 11 }, (_, i) => 'LU' + (i + 1)),
)
for (const c of channels)
  assert(
    modeled.some((p) => p.channel === c.code),
    c.code,
  )

const { skin } = atlas
const { geometry: throat } = await assembly.thyroidStudy()
for (const [key, source] of regions) {
  if (source === 'muscle') continue // Registered texture mesh is checked in the viewer.
  const base = source === 'throat' ? throat : atlas[source]
  const patch = regionGeometry(key, base)
  const ids = new Set(patch.index.array)
  assert(ids.size > 0, key)
  if (!['general', 'skin'].includes(key)) assert(patch.index.count < base.index.count, key)
  // Each tooth and phalanx in these packed meshes is a separate closed
  // shell. V - F/2 = 2 per shell, with no jaw, palm or metatarsals included.
  if (['jaw', 'fingers', 'toes'].includes(key)) assert.equal(ids.size - patch.index.count / 6, 2 * 28, key)
  const p = patch.attributes.position
  for (const i of ids) {
    if (key === 'jaw') assert(p.getZ(i) > 24 && p.getY(i) < 1570)
    if (key === 'ear' && patch.attributes.strength.getX(i)) assert(Math.abs(p.getX(i)) > 63)
    if (key === 'throat') assert.equal(patch.attributes.kind.getX(i), 4)
    if (key === 'knee' && patch.attributes.strength.getX(i)) assert(p.getY(i) > 376 && p.getY(i) < 576)
  }
}
const original = skin.index.array.slice()
const registration = registerSurface(skin, points)
assert.deepEqual(skin.index.array, original)
for (const mesh of [skin, femaleGeometry(skin, { skin: true })]) {
  const { tree, pins, lines, branches, references } = fitSurface(registration, mesh)
  const lookup = new Map(pins.filter((p) => !p.site).map((pin) => [pin.point.code + '/' + pin.side, pin]))
  assert.equal(lookup.size, 778)
  assert.equal(lines.length, 649)
  assert.equal(branches.length, 2)
  assert.equal(pins.length, 855)
  // Check the actual subject on both sides and at each supported site.
  for (const mode of ['moxa', 'needle']) {
    const skipped = []
    for (const pin of pins) {
      const code = pin.point.code
      if (!acceptsDemo(pin.point, mode)) {
        assert(pin.point.projection || code === 'ST17' || (mode === 'needle' && code === 'CV8'), code)
        continue
      }
      const pose = demoPose(tree, pin, mode)
      if (!pose) {
        skipped.push(code)
        continue
      }
      assert(exposed(tree, pin, pose.eye), code + ' demo camera')
      assert(exposed(tree, pin, pose.axis), code + ' outward axis')
      assert(Math.abs(pose.axis.length() - 1) < 1e-5)
      const tip = pin.position.clone().addScaledVector(pose.axis, mode === 'needle' ? 0.18 : 16)
      const gap = tree.closestPointToPoint(tip).distance
      assert(gap > (mode === 'needle' ? 0 : 7), code + ' tool clearance')
    }
    assert.deepEqual(skipped, mesh === skin && mode === 'moxa' ? ['HT1', 'HT1'] : [])
  }
  assert(!acceptsDemo(lookup.get('CV8/1').point, 'needle'))
  assert(!acceptsDemo(lookup.get('ST17/1').point, 'moxa'))
  for (const ref of references) {
    assert(tree.closestPointToPoint(ref.position).distance < 0.001, ref.name)
    const { x, y } = pointRotation(tree, ref, 0)
    const q = new Quaternion().setFromEuler(new Euler(y, x, 0, 'YXZ'))
    assert(exposed(tree, ref, new Vector3(0, 0, 1).applyQuaternion(q.invert())), ref.name)
  }
  assert.equal(new Set(pins.map((p) => [p.point.code, p.site, p.side].join('/'))).size, 855)
  assert(!lines.some((l) => l.from === 'BL40' && l.to === 'BL41'))
  assert(lines.some((l) => l.from === 'BL54' && l.to === 'BL40'))
  for (const side of [1, -1]) {
    for (const { a, b, count, offsets } of scales) {
      const y = (code) => lookup.get(code + '/' + side)?.position.y
      if (side === -1 && !lookup.get(a + '/1').point.bilateral) continue
      for (const [code, unit] of Object.entries(offsets))
        assert(Math.abs(((y(code) - y(a)) * count) / (y(b) - y(a)) - unit) < 0.03, code + ' ruler')
    }
    const height = (code) => lookup.get(code + '/' + side).position.y
    const mark = (name) => references.find((r) => r.name === name && r.side === side).position.y
    const wrist = mark('腕背侧横纹')
    for (const [code, n] of Object.entries({ TE5: 2, TE6: 3, TE7: 3, TE8: 4, TE9: 7 }))
      assert(Math.abs((12 * (height(code) - wrist)) / (mark('肘尖') - wrist) - n) < 0.03, code)
    for (const [code, n] of Object.entries({ ST32: 6, ST34: 2, SP10: 2 })) {
      const knee = mark(code === 'SP10' ? '髌底内端' : '髌底外端')
      assert(
        Math.abs((18 * (height(code) - knee)) / (lookup.get('CV2/1').position.y - knee) - n) < 0.03,
        code,
      )
    }
    const pin = (n) => lookup.get('LU' + n + '/' + side)
    const arm = pin(3).position.distanceTo(pin(5).position)
    const offset = pin(3).position.distanceTo(pin(4).position)
    assert(Math.abs(offset / arm - 1 / 6) < 0.01)
    assert(pin(4).normal.x * side > 0 && pin(4).normal.z > 0.6)
    const branch = branches.find((b) => b.side === side)
    assert.equal(branch.from, 'LU7')
    assert.equal(branch.to, 'LI1')
    const body = { landmark: mesh === skin ? (xyz) => xyz : femaleLandmark }
    for (const spec of [
      ...Object.values(lessons).flatMap((l) => [l.path, l.branch]),
      ...routes.filter((r) => !collaterals.includes(r)).map((r) => r.path),
    ]) {
      const course = makeCourse(body, { pins }, spec, side)
      assert(
        course.path.every((p) => p.toArray().every(Number.isFinite)),
        spec,
      )
      assert(course.labels.length >= 2, spec)
      checkSegments(course)
    }
    for (const route of collaterals) {
      const course = makeCourse(body, { tree, pins, references }, route.path, side, true)
      checkSegments(course)
      const { surface, path } = course
      for (const [i, p] of path.entries()) {
        assert(tree.closestPointToPoint(p).distance < 0.001, route.key + ' skin binding')
        if (i) assert(p.distanceTo(path[i - 1]) < 2.25, route.key + ' continuous skin path')
      }
      const { x, y } = collateralRotation(surface, route.back)
      const rotation = new Quaternion().setFromEuler(new Euler(y, x, 0, 'YXZ'))
      const eye = new Vector3(0, 0, 1).applyQuaternion(rotation.invert())
      const visible = visibleSamples(surface, eye)
      assert(visible[0], route.key + ' origin hidden')
      const reverse = visibleSamples(surface, eye.clone().negate())
      assert(!reverse.some((v, i) => v && visible[i]), route.key + ' shows through skin')
      if (route.key !== 'luo-LU') continue
      assert(path[0].distanceTo(pin(7).position) < 0.001)
      assert(path.at(-1).distanceTo(pin(10).position) < 0.001)
      assert.equal(surface.palm.side, side)
      assert(path[surface.stops[1]].distanceTo(surface.palm.position) < 0.001)
      for (const { surface: hand } of [course, segmentCourse(course, 0), segmentCourse(course, 1)]) {
        assert(visibleSamples(hand, new Vector3(0, 0, 1)).every(Boolean), 'visible on palm')
        assert(!visibleSamples(hand, new Vector3(0, 0, -1)).some(Boolean), 'hidden behind hand')
        // Looking across the thumb, even some camera-facing samples are
        // hidden by a nearer part of the hand. Back-face culling alone fails.
        const oblique = new Vector3(side * Math.sin(1.2), 0, Math.cos(1.2))
        const edge = visibleSamples(hand, oblique)
        assert(edge.some(Boolean), 'visible portion along the thumb')
        assert(
          hand.samples.some((p, i) => !edge[i] && p.normal.dot(oblique) > 0.025),
          'hand occlusion',
        )
      }
    }
    const lung = lungCourse(body, pin(1))
    checkSegments(lung)
    const { path } = lung
    assert(path.at(-1).distanceTo(pin(1).position) < 0.001)
    assert(path.every((p) => p.toArray().every(Number.isFinite)))
    assert(path.some((p) => p.x * side > 60 && p.y > pin(3).position.y))
  }
  assert.equal(new Set(lines.map((l) => l.channel)).size, 14)
  for (const pin of pins) {
    const { point: p, side, site } = pin
    if (axisSpec(p)) {
      const axis = buildAxis({ tree, references }, pin)
      assert(axis.lines.length && !axis.title.includes('undefined'), p.code)
      for (const { samples } of axis.lines)
        for (const t of samples) assert(tree.closestPointToPoint(t.position).distance < 0.001, p.code)
    }
    if (p.channel === 'BL' && p.region === '背部') {
      const paired = pins.find(
        (v) => v.point.channel === 'GV' && v.point.pos[1] === p.pos[1] && v.position.y > 870,
      )
      if (paired)
        assert(Math.abs(pin.position.y - paired.position.y) < 0.12, p.code + ' vertical registration')
    }
    const key = p.code + '/' + side + '/' + site
    const anchor = p.sites?.[site] || p.pos
    if (anchor[0]) assert(pin.position.x * side > 0, key)
    assert(tree.closestPointToPoint(pin.position).distance < 0.001, key + ' detached')
    const { x, y } = pointRotation(tree, pin, 4.5)
    const rotation = new Quaternion().setFromEuler(new Euler(y, x, 0, 'YXZ'))
    const direction = new Vector3(0, 0, 1).applyQuaternion(rotation.invert())
    assert(Math.abs(x - 4.5) <= Math.PI, key + ' long turn')
    assert(exposed(tree, pin, direction), key + ' blocked')
  }
  for (const { channel, from, to, side, path } of [...lines, ...branches]) {
    assert.notEqual(channel, 'EX')
    for (const [code, end] of [
      [from, path[0]],
      [to, path.at(-1)],
    ]) {
      const pin = lookup.get(code + '/' + side)
      if (channel) assert.equal(pin.point.channel, channel)
      assert(pin.position.distanceTo(end) < 1.3, code + ' disconnected')
    }
    assert(
      path.every((sample, i) => !i || sample.distanceTo(path[i - 1]) < 10),
      from + '–' + to + ' gap',
    )
    assert(
      path.every((sample) => tree.closestPointToPoint(sample).distance < 1.3),
      from + '–' + to,
    )
  }
  console.log(
    mesh === skin ? 'Male' : 'Female',
    pins.length,
    'surface markers and',
    lines.length,
    'meridian connections and',
    branches.length,
    'wrist branches verified.',
  )
}
