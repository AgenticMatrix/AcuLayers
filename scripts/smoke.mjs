import { chromium } from 'playwright-core'
import { PNG } from 'pngjs'
import { pathToFileURL } from 'node:url'
import { strict as assert } from 'node:assert'

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1280, height: 780 }, offline: true })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 200))
})
page.on('request', (req) => {
  if (req.url().startsWith('http')) errors.push('external request ' + req.url())
})
page.setDefaultTimeout(18000)
const click = async (selector) => page.locator(selector).click()
const active = () => page.locator('#title-cn').textContent()
const checkZoomLimit = async () => {
  const before = await active()
  const url = page.url()
  await page.evaluate(() => {
    for (let j = 0; j < 24; j++) document.querySelector('#plus').click()
  })
  await page.keyboard.press('=')
  assert.equal(await active(), before)
  assert.equal(page.url(), url)
  assert.equal(await page.getAttribute('[data-view="2"]', 'aria-pressed'), 'false')
}
const frame = () =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
const visible = (selector) => page.locator(selector).isVisible()
// The view buttons overlap the canvas. Finish their CSS transitions before
// comparing pixels while leaving the WebGL animation running.
const snap = async () => PNG.sync.read(await page.locator('#main3d').screenshot({ animations: 'disabled' })).data
function changed(a, b) {
  assert.equal(a.length, b.length)
  let changedPixels = 0
  for (let i = 0; i < a.length; i += 4) {
    if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 2)
      changedPixels++
  }
  return changedPixels
}
try {
  await page.goto(pathToFileURL('人体图谱.html').href)
  await page.waitForSelector('#loading', { state: 'detached' })
  const catalogue = () => page.locator('#list .row').evaluateAll((rows) => rows.map((r) => r.dataset.key))
  const male = await catalogue()
  assert.equal(male.length, 30)
  await click('[data-sex=female]')
  const female = await catalogue()
  assert.equal(female.length, 31)
  assert.equal(new Set([...male, ...female]).size, 32)
  await click('[data-sex=male]')
  assert.equal(await active(), '心脏')
  assert(
    await page.evaluate(
      () => document.images.length > 30 && Array.from(document.images).every((i) => i.naturalWidth > 0),
    ),
  )
  await click('#play')
  await page.mouse.move(0, 0)
  await frame()
  await page.waitForTimeout(650)
  const paused = await snap()
  const later = await snap()
  assert(changed(paused, later) < 20, 'static while paused, allowing for compositor rounding')
  await click('#layers')
  await page.fill('[data-opacity=shell]', '100')
  await click('#close-layers')
  await page.mouse.move(0, 0)
  await frame()
  const solid = await snap()
  assert(changed(paused, solid) > 10000, 'the default skin lets the inner layers show through')
  await click('#play')
  await page.mouse.move(0, 0)
  await page.waitForTimeout(410)
  assert(changed(solid, await snap()) < 20, 'solid skin occludes the heartbeat and blood flow')
  await click('#xray-view')
  await page.mouse.move(0, 0)
  await frame()
  const internal = await snap()
  assert(changed(solid, internal) > 10000, 'explicit X-ray reveals the interior')
  await page.waitForTimeout(410)
  assert(changed(internal, await snap()) > 500, 'blood circulation animates')
  await click('#xray-view')
  await page.mouse.move(0, 0)
  await frame()
  assert(changed(solid, await snap()) < 20, 'switching off X-ray restores the solid model')
  await click('[data-rate="2"]')
  await click('#flow')
  assert.equal(await page.getAttribute('#flow', 'aria-checked'), 'false')
  await click('#flow')
  await click('[data-eye="heart"]')
  assert.equal(await page.getAttribute('[data-eye="heart"]', 'aria-label'), '显示心脏')
  await click('[data-eye="heart"]')
  await click('#observe')
  await page.waitForSelector('#heart-tabs')
  assert.equal(await page.locator('#markers button').count(), 8)
  await click('[data-heart="open"]')
  await page.waitForSelector('#markers button:visible')
  assert.equal(await page.locator('#markers button').count(), 10)
  await page.getByRole('button', { name: '二尖瓣', exact: true }).click()
  assert.equal(await page.textContent('#system'), '二尖瓣')
  await click('#inspect-landmark')
  await page.waitForFunction(() => parseInt(document.getElementById('percent').textContent) > 255)
  for (let i = 0; i < 5; i++) await click('#plus')
  await page.waitForFunction(() => document.getElementById('percent').textContent === '800%')
  await checkZoomLimit()
  assert.equal(await page.textContent('#percent'), '800%')
  await click('#inspect-landmark')
  await click('#back')
  assert(!(await visible('#heart-tabs')))
  await page.fill('#search', '肾')
  assert.equal(await page.locator('#list .row').count(), 2)
  await click('[data-select="kidney"]')
  await click('#observe')
  assert(await visible('#back'))
  assert.equal(await active(), '肾脏')
  await page.waitForSelector('#study-loading', { state: 'hidden' })
  assert.equal(await page.locator('#markers button:visible').count(), 7)
  await page.getByRole('button', { name: '肾盂', exact: true }).click()
  await click('#inspect-landmark')
  await page.waitForFunction(() => document.getElementById('percent').textContent === '300%')
  await click('#inspect-landmark')
  await click('#study-tabs [data-study="1"]')
  await page.waitForSelector('#study-loading', { state: 'hidden' })
  await page.waitForSelector('#markers button:visible')
  assert.equal(await page.textContent('#system'), '双肾外观')
  await click('#back')
  await page.fill('#search', '')
  await click('#layers')
  await click('[data-layer="shell"]')
  await click('#all-visible')
  await click('#reset')
  await click('#spin')
  await click('#spin')
  await click('#fit')
  await page.waitForTimeout(700)
  assert(parseInt(await page.textContent('#percent')) < 65)
  await click('#reset')
  await click('[data-view="1"]')
  await click('[data-select="pulm"]')
  assert.equal(await active(), '肺循环')
  await checkZoomLimit()
  await click('#observe')
  assert.equal(await active(), '红细胞')
  await click('[data-select="white"]')
  await click('#observe')
  assert(await visible('#back'))
  await click('#next')
  assert.equal(await active(), '血小板')
  await click('#back')
  await click('[data-view="0"]')
  await checkZoomLimit()
  await click('[data-view="0"]')
  await click('#help')
  assert(await visible('dialog'))
  await click('#close')
  await page.setViewportSize({ width: 390, height: 844 })
  await click('#open-list')
  await click('[data-select="lung"]')
  await checkZoomLimit()
  await click('#mobile-info')
  assert(await visible('#detail'))
  assert.equal(await active(), '肺')
  await click('#observe')
  assert(await visible('#back'))
  await click('#mobile-view')
  assert(!(await visible('#back')))
  await click('[data-view="2"]')
  await click('#mobile-play')
  assert.equal(await page.getAttribute('#mobile-play', 'aria-label'), '播放')
  assert.equal(errors.length, 0, JSON.stringify(errors))
  console.log(
    'Offline Chrome checks passed for anatomy, heart views and landmarks, flow, microscopic observation and mobile controls.',
  )
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
}
