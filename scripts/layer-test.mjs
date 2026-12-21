import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { defaultLayers, layerNames, presets } from '../src/layers.js'

const dev = process.argv.includes('dev')
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const url = dev ? 'http://127.0.0.1:5186/' : pathToFileURL('人体图谱.html').href
  const page = await browser.newPage({ viewport: { width: 1380, height: 880 }, offline: !dev })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 190)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 190))
  })
  page.setDefaultTimeout(18000)
  const click = (selector) => page.click(selector)
  const pressed = async (selector, expected = true) =>
    assert.equal(await page.getAttribute(selector, 'aria-pressed'), String(expected), selector)
  const solid = async () => {
    await pressed('#xray-view', false)
    await pressed('#vascular-view', false)
    for (const id of ['shell', 'bones']) {
      const slider = page.locator('[data-opacity=' + id + ']')
      assert(await slider.isDisabled())
      assert(['0', '100'].includes(await slider.inputValue()))
    }
  }
  const preset = async (id) => {
    await pressed('[data-preset=' + id + ']')
    const values = await page
      .locator('[data-opacity]')
      .evaluateAll((nodes) => Object.fromEntries(nodes.map((el) => [el.dataset.opacity, Number(el.value)])))
    assert.deepEqual(values, defaultLayers(id))
    for (const key of Object.keys(layerNames)) await pressed('[data-layer=' + key + ']', values[key] > 0)
  }
  const checkPelvis = async () => {
    assert.doesNotMatch(await page.locator('main').innerText(), /睾丸|阴茎|阴道/)
    assert.equal(await page.locator('[data-select=testis], #mesh-testis, #mesh-testisCut').count(), 0)
  }
  await page.goto(url + '#body/full')
  await page.waitForSelector('#loading', { state: 'detached' })
  await checkPelvis()
  await click('#layers')
  await preset('combined')
  await solid()
  assert(Object.values(defaultLayers()).every((v) => v > 0))
  for (const id of Object.keys(presets)) {
    await click('[data-preset=' + id + ']')
    await preset(id)
    await solid()
    await pressed('[data-body-view=full]')
    await checkPelvis()
  }
  await click('#all-visible')
  await preset('combined')
  await click('[data-layer=muscle]')
  assert.equal(await page.getAttribute('[data-eye=muscle]', 'aria-label'), '显示骨骼肌')
  await page.fill('[data-opacity=muscle]', '73')
  assert.equal(await page.textContent('[data-row=muscle] output'), '73%')
  assert.equal(await page.getAttribute('[data-eye=muscle]', 'aria-label'), '隐藏骨骼肌')
  await click('[data-eye=muscle]')
  await click('#layers')
  await pressed('[data-layer=muscle]', false)
  await click('[data-layer=muscle]')
  assert.equal(await page.inputValue('[data-opacity=muscle]'), '73')
  await click('#xray-view')
  await pressed('#xray-view')
  await click('#layers')
  for (const key of ['shell', 'bones']) {
    const slider = page.locator('[data-opacity=' + key + ']')
    assert(await slider.isEnabled())
    assert(Number(await slider.inputValue()) < 100)
    await slider.fill('31')
  }
  await click('#xray-view')
  await click('#layers')
  await solid()
  assert.equal(await page.inputValue('[data-opacity=muscle]'), '73')
  await click('[data-preset=skeleton]')
  await click('#xray-view')
  await click('#vascular-view')
  await pressed('#xray-view', false)
  await click('#vascular-view')
  await click('#layers')
  await preset('skeleton')
  await solid()
  await click('[data-preset=skin]')
  await click('#vascular-view')
  await pressed('#vascular-view')
  await click('[data-select=liver]')
  await pressed('[data-body-view=local]')
  await click('#layers')
  await click('[data-preset=skeleton]')
  await pressed('[data-body-view=full]')
  await pressed('#vascular-view', false)
  await click('[data-select=uterus]')
  await pressed('[data-sex=female]')
  await click('#layers')
  await solid()
  await preset('combined')
  await click('#close-layers')
  await checkPelvis()
  await click('[data-sex=male]')
  assert.equal(await page.textContent('#title-cn'), '前列腺')
  await checkPelvis()
  await click('#layers')
  await click('#all-visible')
  await pressed('[data-body-view=torso]')
  for (const [width, height] of [
    [390, 844],
    [320, 638],
  ]) {
    await page.setViewportSize({ width, height })
    const views = await page.locator('#body-views').boundingBox()
    const catalogue = await page.locator('#open-list').boundingBox()
    assert(views.x > catalogue.x + catalogue.width && views.x + views.width <= width)
    const menu = await page.locator('#layer-menu').boundingBox()
    const tools = await page.locator('#tools').boundingBox()
    assert(
      menu.y >= tools.y + tools.height && menu.x >= 0 && menu.x + menu.width <= width,
      'phone panel bounds',
    )
    await click('[data-preset=muscle]')
    await preset('muscle')
    await click('#all-visible')
    await preset('combined')
  }
  await page.keyboard.press('Escape')
  assert(await page.isHidden('#layer-menu'))
  await page.goto(url + '#body/testis')
  await page.waitForSelector('#loading', { state: 'detached' })
  await checkPelvis()
  assert.deepEqual(errors, [])
  console.log('Verified all five layers, six presets, catalogue sync, pelvic views, mobile layout and reset.')
} finally {
  await browser.close()
}
