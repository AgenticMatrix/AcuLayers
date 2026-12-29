import { strict as assert } from 'node:assert'
import { mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { vascularTree, vesselPins } from '../src/circulation.js'
import { perfusion, inflow, supplyRoute } from '../src/perfusion.js'
import { groups } from '../src/data.js'
import { layerFor } from '../src/layers.js'
import { rings } from '../src/vessels.js'
const paths = vascularTree()
for (const path of paths) {
  const curve = rings(path)
  if (path.from) {
    assert.equal(curve[0].distance, path.from.distance)
    assert.equal(curve[0].wave, path.from.phase, 'phase jumps at ' + path.region)
    if (path.confluence) {
      assert.equal(path.confluence.path.type, path.type)
      assert.deepEqual(path.confluence.slice(0, 3), path.from.slice(0, 3))
      assert.notEqual(path.confluence.path, path.from.path)
    } else {
      assert(curve[0].r <= path.from[3] + 1e-6, 'oversized branch mouth in ' + path.region)
    }
    assert.deepEqual(curve[0].pos.toArray(), path.from.slice(0, 3))
    assert.ok(paths.indexOf(path.from.path) < paths.indexOf(path))
    assert.equal(path.from.path.type, path.type)
  }
  for (const [i, ring] of curve.entries()) {
    assert.ok(ring.r > 0 && ring.pos.toArray().every(Number.isFinite))
    if (i) {
      assert.ok(ring.distance > curve[i - 1].distance, path.region)
      assert.equal(ring.wave > curve[i - 1].wave, path.outward, path.region)
    }
  }
  assert.equal(path.outward, ['A', 'P'].includes(path.type) || (path.type === 'H' && path.region === 'liver'))
}
assert(!paths.some((p) => p.region.includes('testis')))
for (const branch of paths.filter((p) => p.region === 'pelvic')) {
  assert(paths.some((p) => p.region === 'bladder' && p.from === branch.points.at(-1)))
}
const roots = paths.filter((p) => !p.from).map((p) => p.type)
assert.deepEqual(roots.sort(), [...'AAAAHPPRRRRVV'])
for (const [name, pair] of Object.entries({
  lung: 'PR',
  kidney: 'AV',
  liver: 'AHV',
  spleen: 'AH',
  pancreas: 'AH',
  stomach: 'AH',
  bowel: 'AH',
  colon: 'AH',
  prostate: 'AV',
  ovary: 'AV',
  uterus: 'AV',
  brain: 'AV',
})) {
  const found = new Set(paths.filter((p) => p.region.split(' ').includes(name)).map((p) => p.type))
  assert.deepEqual(found, new Set(pair), name)
}
// These are constraints of the two teaching subjects (atlas +X is left,
// +Z is anterior). They do not describe every anatomical variant.
const find = (region, type) => paths.filter((p) => p.region === region && p.type === type)
const side = (p) => Math.sign(p.points.at(-1)[0])
const at = (path, axis, value) => {
  const curve = rings(path)
  for (let i = 1; i < curve.length; i++) {
    const { pos: a, r: r1 } = curve[i - 1],
      { pos: b, r: r2 } = curve[i]
    if (a[axis] !== b[axis] && (value - a[axis]) * (value - b[axis]) <= 0) {
      const t = (value - a[axis]) / (b[axis] - a[axis])
      return { pos: a.clone().lerp(b, t), r: r1 + (r2 - r1) * t }
    }
  }
  assert.fail(`${path.region} does not cross ${axis}=${value}`)
}
const [aorta, innominate, leftSubclavian, leftCarotid] = find('aorta', 'A').filter((p) => !p.from)
const [ivc, svc] = find('cava', 'V').filter((p) => !p.from)
// Design tolerances in mm for the teaching meshes, not clinical cutoffs.
const checkDiameter = (path, y, min, max) => {
  const d = 2 * at(path, 'y', y).r
  assert(d >= min && d <= max, path.region + ' diameter at ' + y + ' = ' + d)
}
checkDiameter(aorta, 1331, 22, 26)
checkDiameter(aorta, 1083, 16, 19)
checkDiameter(aorta, 1025, 15, 17)
for (const arm of find('arm', 'A').filter((p) => p.from.path.region === 'aorta')) {
  checkDiameter(arm, 1147, 4, 5.2)
  const forearm = find('arm', 'A').filter((p) => p.from === arm.points.at(-1))
  assert.equal(forearm.length, 2)
  for (const branch of forearm) checkDiameter(branch, 925, 2.2, 2.9)
}
assert.equal(side(innominate), -1)
assert.deepEqual(
  find('aorta', 'A')
    .filter((p) => p.from?.path === innominate)
    .map(side),
  [-1, -1],
)
assert.equal(side(leftSubclavian), 1)
assert.equal(side(leftCarotid), 1)
assert.deepEqual(
  find('cava', 'V')
    .filter((p) => p.from?.path === svc)
    .map(side),
  [-1, 1],
)
assert(aorta.points.at(-1)[1] > ivc.points.at(-1)[1])
for (let y = 1030; y <= 1190; y += 2) {
  const a = at(aorta, 'y', y),
    v = at(ivc, 'y', y)
  assert(
    a.pos.x > 0 && v.pos.x < 0 && a.pos.distanceTo(v.pos) > a.r + v.r,
    'aorta/IVC laterality and separation',
  )
}
const renalA = find('kidney', 'A').filter((p) => p.from.path === aorta)
const renalV = find('kidney', 'V').filter((p) => p.from.path === ivc)
assert.deepEqual(renalA.map(side), [-1, 1])
assert.deepEqual(renalV.map(side), [-1, 1])
const [sma] = find('bowel colon', 'A'),
  [smv] = find('bowel colon', 'H')
assert.equal(sma.from.path, aorta)
assert(renalA.every((p) => p.from[1] < sma.from[1]))
const ra = at(renalA[0], 'x', -15),
  cava = at(ivc, 'y', ra.pos.y)
assert(ra.pos.z + ra.r < cava.pos.z - cava.r, 'right renal artery behind IVC')
const lv = at(renalV[1], 'x', 10),
  ao = at(aorta, 'y', lv.pos.y),
  mes = at(sma, 'y', lv.pos.y)
assert(
  ao.pos.z + ao.r < lv.pos.z - lv.r && lv.pos.z + lv.r < mes.pos.z - mes.r,
  'left renal vein between aorta and SMA',
)
const [portal] = paths.filter((p) => p.type === 'H' && !p.from)
assert.equal(smv.from, portal.points.at(-1))
assert.equal(find('spleen pancreas colon', 'H')[0].from, smv.from)
assert.equal(find('colon', 'H')[0].from.path, find('spleen pancreas colon', 'H')[0])
assert(find('liver', 'V').some((p) => p.from.path === ivc))
for (const s of [-1, 1]) {
  for (const [type, trunk] of [
    ['A', aorta],
    ['V', ivc],
  ]) {
    const iliac = find('iliac', type).find((p) => side(p) === s)
    assert.equal(iliac.from, trunk.points.at(-1))
    assert(find('pelvic', type).some((p) => p.from.path === iliac))
    assert(find('leg', type).some((p) => p.from === iliac.points.at(-1)))
  }
  for (const region of ['adrenal', 'ovary']) {
    const vein = find(region, 'V').find((p) => side(p) === s)
    assert.equal(vein.from.path, s > 0 ? renalV[1] : ivc, region + ' venous drainage')
  }
  const pulmonary = paths.filter((p) => !p.from && p.region === 'lung' && side(p) === s)
  assert.deepEqual(pulmonary.map((p) => p.type).sort(), ['P', 'R', 'R'])
}
assert.deepEqual(
  paths.filter((p) => p.confluence).map((p) => p.region),
  ['hindbrain', 'spinal'],
)
const organs = groups[0].map((o) => o.id).filter((id) => layerFor(id) === 'organs')
assert.deepEqual(new Set(Object.keys(perfusion)), new Set(organs))
for (const id of [...organs, 'aorta', 'cava']) {
  const route = supplyRoute(paths, id)
  // Coronaries follow the textured cardiac surface rather than the tube tree.
  if (perfusion[id] && id !== 'heart') {
    assert.deepEqual(new Set([...route.keys()].map((p) => inflow(p.type, id))), new Set([true, false]), id)
    for (const [path, stop] of route) {
      assert.equal(stop.path, path)
      for (const knot of [path.from, path.confluence])
        if (knot) assert(route.get(knot.path)?.distance >= knot.distance, id + ' has an unlit fork')
    }
  }
  const pins = vesselPins(id, true).filter((pin) => pin.vessel)
  assert(pins.length > 0, id)
  for (const pin of pins) {
    assert(
      paths.some((p) =>
        p.points.some(
          (pt) =>
            pin.point.every((v, i) => Math.abs(pt[i] - v) < 0.01) &&
            (!perfusion[id] || !route.size || pt.distance <= route.get(p)?.distance),
        ),
      ),
      pin.name + ' detached from route to ' + id,
    )
  }
}
const kidney = supplyRoute(paths, 'kidney')
assert.equal(kidney.get(aorta), renalA[0].from)
assert.equal(kidney.get(ivc), renalV[0].from)
assert(![...kidney.keys()].some((p) => ['iliac', 'ureter', 'adrenal'].includes(p.region)))
assert.equal(inflow('H', 'liver'), true)
assert.equal(inflow('H', 'stomach'), false)
assert.equal(inflow('P', 'lung'), true)
assert.equal(inflow('R', 'lung'), false)
assert(supplyRoute(paths, 'liver').has(smv))
assert(!supplyRoute(paths, 'gall').has(smv))
assert(!supplyRoute(paths, 'pancreas').has(find('spleen', 'A')[0]))
console.log(paths.length, 'paths checked including arc length continuity and flow sign')
if (process.argv.includes('geometry')) process.exit(0)
const dev = process.argv.includes('dev')
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader'],
})
const url = dev ? 'http://127.0.0.1:5186/' : pathToFileURL('人体图谱.html').href
mkdirSync('work', { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 1420, height: 900 }, offline: !dev })
  page.setDefaultTimeout(16000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message.slice(0, 250)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 250))
  })
  const open = async (path) => {
    await page.goto(url + path)
    await page.waitForSelector('#loading', { state: 'detached' })
  }
  const click = (sel) => page.click(sel)
  const labels = () => page.locator('#markers button').allTextContents()
  const tracing = () => page.getAttribute('#supply-toggle', 'aria-expanded')
  const snap = async (name) => {
    if (!process.argv.includes('screens')) return
    await page.mouse.move(0, 0)
    await page.waitForTimeout(1200)
    await page.screenshot({ path: 'work/vascular-' + name + '.png' })
  }
  await open('#body/kidney/vessels')
  assert.equal(new URL(page.url()).hash, '#body/kidney/supply')
  assert.equal(await tracing(), 'true')
  assert.ok((await labels()).includes('左肾静脉'))
  const step = () => page.getAttribute('#perfusion [data-step][aria-pressed=true]', 'data-step')
  assert.equal(await step(), '0')
  await snap('kidney')
  await click('#perfusion [data-step="2"]')
  assert.equal(await step(), '2')
  await page.getByRole('button', { name: '左肾静脉', exact: true }).click()
  assert.equal(await step(), '3')
  await click('#perfusion [data-demo]')
  assert.equal(await step(), '1')
  await click('#perfusion [data-step="0"]')
  assert.equal(await step(), '0')
  await click('#supply-toggle')
  assert.equal(await tracing(), 'false')
  assert.ok(!(await labels()).includes('左肾静脉'))
  assert(await page.isHidden('#perfusion'))
  await snap('solid')
  await click('#supply-toggle')
  assert.equal(await tracing(), 'true')
  await click('#layers')
  await click('[data-layer=vascular]')
  assert.equal(await tracing(), 'false')
  await click('#layers')
  await click('#supply-toggle')
  await click('[data-select=liver]')
  assert.ok((await labels()).includes('肝门静脉'))
  assert.equal(await step(), '0')
  assert.equal(await page.locator('#markers [data-step="1"]').count(), 2)
  await snap('liver')
  await click('[data-select=lung]')
  assert.equal(await page.innerText('#markers [data-step="1"] button'), '肺动脉')
  assert.equal(await page.innerText('#markers [data-step="3"] button'), '肺静脉')
  await click('[data-select=heart]')
  assert((await labels()).includes('冠状动脉'))
  assert((await labels()).includes('心静脉'))
  await snap('heart')
  await click('#observe')
  assert(await page.isHidden('#perfusion'))
  await click('#supply-toggle')
  assert.equal(new URL(page.url()).hash, '#body/heart/supply')
  assert.equal(await step(), '0')
  assert.equal(await page.getAttribute('#cap-switch', 'aria-checked'), 'false')
  await click('[data-view="1"]')
  assert(await page.isVisible('#stage > #cap-switch'))
  assert.equal(await page.getAttribute('#cap-switch', 'aria-checked'), 'false')
  await click('#cap-switch')
  await click('[data-select=pulm]')
  assert.equal(await page.getAttribute('#cap-switch', 'aria-checked'), 'true')
  assert.ok((await labels()).includes('肺动脉'))
  await snap('lung')
  await click('[data-select=body]')
  await snap('systemic')
  await click('[data-select=total]')
  await snap('total')
  await page.setViewportSize({ width: 390, height: 844 })
  await open('#body/kidney/supply')
  await page.waitForFunction(() => document.getElementById('title-cn').textContent === '肾脏')
  assert(await page.isVisible('#body-views #xray-view + #cap-switch'))
  assert.equal(await page.getAttribute('#cap-switch', 'aria-checked'), 'false')
  await click('#mobile-info')
  await click('#perfusion [data-step="3"]')
  assert.equal(await step(), '3')
  assert(await page.isHidden('#right'))
  for (const width of [390, 360, 320, 850, 870, 1024]) {
    await page.setViewportSize({ width, height: 844 })
    const box = await page.locator('#body-views').boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= width + 1, 'viewport ' + width)
    if (width === 390 || width === 870) await snap('mobile' + width)
  }
  await click('[data-body-view=full]')
  assert.equal(await tracing(), 'false')
  assert.equal(new URL(page.url()).hash, '#body/full')
  await open('#body/full/vessels')
  await page.waitForFunction(() => location.hash === '#body/full')
  assert(await page.isHidden('#body-cast'))
  assert.deepEqual(errors, [])
  console.log('Verified organ supply, capillary switch, labels, circulation modes and viewport controls')
} finally {
  await browser.close()
}
