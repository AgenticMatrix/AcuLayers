import { strict as assert } from 'node:assert'
import { mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { vascularTree } from '../src/circulation.js'
import { rings } from '../src/vessels.js'
const paths = vascularTree()
for (const path of paths) {
  const curve = rings(path)
  if (path.from) {
    assert.equal(curve[0].distance, path.from.distance)
    assert.deepEqual(curve[0].pos.toArray(), path.from.slice(0, 3))
    assert.ok(paths.indexOf(path.from.path) < paths.indexOf(path))
    assert.equal(path.from.path.type, path.type)
  }
  for (const [i, ring] of curve.entries()) {
    assert.ok(ring.r > 0 && ring.pos.toArray().every(Number.isFinite))
    if (i) assert.ok(ring.distance > curve[i - 1].distance, path.region)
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
  const pressed = () => page.getAttribute('#vascular-view', 'aria-pressed')
  const snap = async (name) => {
    if (!process.argv.includes('screens')) return
    await page.mouse.move(0, 0)
    await page.waitForTimeout(1200)
    await page.screenshot({ path: 'work/vascular-' + name + '.png' })
  }
  await open('#body/kidney/vessels')
  assert.equal(await pressed(), 'true')
  assert.ok((await labels()).includes('左肾静脉'))
  await snap('kidney')
  await click('#vascular-view')
  assert.equal(await pressed(), 'false')
  assert.ok(!(await labels()).includes('左肾静脉'))
  await snap('solid')
  await click('#vascular-view')
  await click('#layers')
  await click('[data-layer=vascular]')
  assert.equal(await pressed(), 'false')
  await click('#layers')
  await click('#vascular-view')
  await click('[data-select=liver]')
  assert.ok((await labels()).includes('肝门静脉'))
  await snap('liver')
  await click('[data-select=heart]')
  await snap('heart')
  await click('[data-view="1"]')
  await click('[data-select=pulm]')
  assert.ok((await labels()).includes('肺动脉'))
  await snap('lung')
  await click('[data-select=body]')
  await snap('systemic')
  await click('[data-select=total]')
  await snap('total')
  await page.setViewportSize({ width: 390, height: 844 })
  await open('#body/kidney/vessels')
  await page.waitForFunction(() => document.getElementById('title-cn').textContent === '肾脏')
  for (const width of [390, 360, 320, 850, 870, 1024]) {
    await page.setViewportSize({ width, height: 844 })
    const box = await page.locator('#body-views').boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= width + 1, 'viewport ' + width)
    if (width === 390 || width === 870) await snap('mobile' + width)
  }
  await click('#vascular-view')
  assert.equal(await pressed(), 'false')
  assert.deepEqual(errors, [])
  console.log('Verified x-ray layers, labels, circulation modes and viewport controls')
} finally {
  await browser.close()
}
