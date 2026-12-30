import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { PNG } from 'pngjs'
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
  const manualLayers = async () => {
    await pressed('#xray-view', false)
    assert.equal(await page.locator('#perfusion,#supply-toggle,#cap-supply').count(), 0)
    assert.equal(await page.locator('[data-opacity]:enabled').count(), Object.keys(layerNames).length)
  }
  const preset = async (id, meridians = defaultLayers().meridians) => {
    await manualLayers()
    await pressed('[data-preset=' + id + ']')
    const values = await page
      .locator('[data-opacity]')
      .evaluateAll((nodes) => Object.fromEntries(nodes.map((el) => [el.dataset.opacity, Number(el.value)])))
    assert.deepEqual(values, { ...defaultLayers(id), meridians })
    for (const key of Object.keys(layerNames)) await pressed('[data-layer=' + key + ']', values[key] > 0)
  }
  const checkPelvis = async () => {
    assert.doesNotMatch(await page.locator('main').innerText(), /睾丸|阴茎|阴道/)
    assert.equal(await page.locator('[data-select=testis], #mesh-testis, #mesh-testisCut').count(), 0)
  }
  await page.goto(url + '#body/full')
  await page.waitForSelector('#loading', { state: 'detached' })
  await checkPelvis()
  assert.equal(await page.locator('#vascular-view').count(), 0)
  const capSwitch = page.locator('#body-views #xray-view + #cap-switch[role=switch]')
  assert(await capSwitch.isVisible())
  assert.equal(await page.locator('#stage > #cap-switch').count(), 0)
  const original = page.url()
  assert.equal(await capSwitch.getAttribute('aria-checked'), 'false')
  assert(await page.isHidden('#cap-inset'))
  await capSwitch.click()
  await pressed('#xray-view', false)
  assert.equal(await capSwitch.getAttribute('aria-checked'), 'true')
  assert.equal(page.url(), original)
  await capSwitch.click()
  const vesselPreset = async () => {
    await click('#layers')
    await click('[data-preset=vascular]')
    await click('#close-layers')
  }
  await vesselPreset()
  assert.equal(await capSwitch.getAttribute('aria-checked'), 'false')
  assert(await page.isHidden('#cap-inset'))
  await capSwitch.click()
  const fullURL = page.url()
  await click('#body-cast')
  await pressed('#body-cast')
  assert(page.url().endsWith('/vascular/cast'))
  // Raising organ opacity leaves the overview without leaving the cast active.
  await click('#layers')
  await page.fill('[data-opacity=organs]', '60')
  assert(await page.isHidden('#body-cast'))
  assert.equal(new URL(page.url()).hash, '#body/full')
  assert.notEqual(await page.textContent('#system'), '全身铸型')
  await page.fill('[data-opacity=organs]', '12')
  await click('#close-layers')
  assert.equal(page.url(), fullURL)
  await pressed('#body-cast', false)
  await click('#body-cast')
  await click('#arterial-focus')
  await pressed('#body-cast', false)
  await pressed('#arterial-focus')
  await click('#arterial-focus')
  assert.equal(page.url(), fullURL)
  assert.equal(await page.getAttribute('#cap-inset', 'data-preview'), 'lung')
  assert.equal(await page.textContent('#cap-name'), '肺泡毛细血管网')
  await click('#cap-sample')
  assert.equal(await page.getAttribute('#capillary', 'data-sample'), 'lung')
  assert(await page.isVisible('#cap-gas'))
  assert.deepEqual(await page.locator('#cap-tabs button:visible').allTextContents(), ['肺泡网', '气体交换'])
  await click('#cap-close')
  await page.waitForSelector('#cap-mini canvas')
  // Browse the registered beds in place, without entering a local lesson.
  const options = () => page.locator('#cap-organ option').evaluateAll((list) => list.map((o) => o.value))
  assert((await options()).includes('prostate'))
  assert(!(await options()).includes('uterus'))
  await click('#cap-next')
  assert.notEqual(await page.inputValue('#cap-organ'), 'lung')
  await click('#cap-prev')
  assert.equal(await page.inputValue('#cap-organ'), 'lung')
  await page.selectOption('#cap-organ', 'liver')
  assert.equal(await page.textContent('#cap-name'), '肝小叶双向运输')
  await click('#cap-sample')
  assert.equal(await page.getAttribute('#capillary', 'data-sample'), 'liver')
  assert(await page.isHidden('#cap-tabs'))
  assert.equal(await page.getAttribute('#capillary', 'data-subject'), 'liver')
  await click('#cap-close')
  // Exclude the lung, the callout and labels. The abdominal network must
  // change on the actual full-body model even with annotations disabled.
  await click('#play')
  await click('#tags')
  await page.waitForSelector('#cap-inset', { state: 'hidden' })
  const abdomen = async () => {
    const { width, height, data } = PNG.sync.read(await page.locator('#main3d').screenshot())
    const y = (fraction) => Math.round(90 + (height - 189) * fraction) * width * 4
    return data.subarray(y(0.32), y(0.46))
  }
  const withBeds = await abdomen()
  await click('#cap-switch')
  const trunks = await abdomen()
  assert(withBeds.reduce((n, v, i) => n + Number(Math.abs(v - trunks[i]) > 12), 0) > 1200)
  await click('#cap-switch')
  await click('#tags')
  await click('#play')
  await click('[data-eye=lung]')
  assert(!(await options()).includes('lung'))
  assert.equal(await page.inputValue('#cap-organ'), 'liver')
  await page.selectOption('#cap-organ', 'pancreas')
  await click('#cap-sample')
  assert.equal(await page.getAttribute('#capillary', 'data-mechanism'), 'pancreas')
  assert.equal(await page.getAttribute('#capillary', 'data-subject'), 'pancreas')
  await click('#cap-close')
  for (const id of ['arm', 'leg', 'headNeck', 'chestWall', 'back', 'abdomenWall', 'hip']) {
    await page.selectOption('#cap-organ', id)
    await page.waitForSelector('#cap-inset[data-subject=' + id + '] #cap-mini canvas')
    await click('#cap-sample')
    assert.equal(await page.getAttribute('#capillary', 'data-subject'), id)
    assert.equal(await page.getAttribute('#capillary', 'data-sample'), 'region')
    await click('#cap-cast')
    await pressed('#cap-cast')
    await click('#cap-close')
  }
  await click('[data-eye=lung]')
  assert.equal(page.url(), fullURL)
  await pressed('[data-body-view=full]')
  await click('[data-select=kidney]')
  await click('[data-body-view=full]')
  await vesselPreset()
  assert.equal(await page.inputValue('#cap-organ'), 'kidney')
  await click('[data-sex=female]')
  assert((await options()).includes('uterus'))
  assert(!(await options()).includes('prostate'))
  await click('[data-sex=male]')
  await click('#layers')
  await click('#all-visible')
  await preset('combined')
  assert.deepEqual(defaultLayers(), {
    shell: 70,
    muscle: 70,
    bones: 70,
    organs: 100,
    vascular: 100,
    meridians: 100,
    nerves: 0,
    lymph: 0,
    capillaries: 0,
  })
  // Drag from the default position without enabling X-ray.
  for (const key of Object.keys(layerNames)) {
    const slider = page.locator('[data-opacity=' + key + ']')
    const { x, y, width, height } = await slider.boundingBox()
    const start = Number(await slider.inputValue()) / 100
    await page.mouse.move(x + 6 + (width - 12) * start, y + height / 2)
    await page.mouse.down()
    await page.mouse.move(x + width / 2, y + height / 2, { steps: 4 })
    await page.mouse.up()
    const value = Number(await slider.inputValue())
    assert(Math.abs(value - 50) <= 1, key + ' should follow dragging')
    assert.equal(await page.textContent('[data-row=' + key + '] output'), value + '%')
  }
  await manualLayers()
  await click('#all-visible')
  await preset('combined')
  // The anatomical and magnified views share the same plexus setting.
  // Toggling the layer should never open the magnifier or move the camera.
  await page.fill('[data-opacity=capillaries]', '67')
  await click('#close-layers')
  // Sample broad patches on the selected organ. Bright vessel pixels
  // alone must not be enough to pass with a washed-out tissue surface.
  const tissueCoverage = ({ width, height, data }, left, right, minRed) => {
    let visible = 0,
      area = 0
    for (let y = Math.floor(height * 0.35); y < height * 0.57; y++) {
      for (let x = Math.floor(width * left); x < width * right; x++) {
        const i = 4 * (y * width + x)
        if (data[i] > minRed && data[i] - data[i + 2] > 34) visible++
        area++
      }
    }
    return visible / area
  }
  // Ordinary in-body selection follows the organ without enabling vessel
  // tracing or opening a separate study. The inset now previews the same
  // functional animation as the organ's microscopic tab.
  for (const id of ['liver', 'pancreas', 'heart']) {
    if (id === 'liver') {
      // Stop respiratory motion so the label is stable for the click.
      await click('#play')
      await page.locator('#markers').getByText('肝脏', { exact: true }).click()
      await click('#play')
    } else await click('[data-select=' + id + ']')
    await page.waitForSelector('#cap-inset[data-subject=' + id + '] #cap-mini canvas')
    await pressed('[data-body-view=local]')
    assert.equal(await page.locator('#perfusion,#supply-toggle,#cap-supply').count(), 0)
    await pressed('#xray-view', false)
    assert(await page.isHidden('#cap-picker'))
    assert(await page.isHidden('#capillary'))
    if (id === 'liver') {
      await page.waitForTimeout(850)
      const frame = PNG.sync.read(await page.locator('#main3d').screenshot())
      assert(tissueCoverage(frame, 0.33, 0.47, 128) > 0.25, 'liver surface lost under the vascular layer')
    }
    const location = page.url()
    await click('#cap-sample')
    assert.equal(await page.getAttribute('#capillary', 'data-subject'), id)
    assert.equal(await page.getAttribute('#cap-inset', 'data-preview'), 'function')
    assert.equal(await page.getAttribute('#capillary', 'data-mechanism'), id)
    if (id === 'heart') {
      assert(await page.isVisible('#heart-lab video'))
      await click('#heart-model-tab')
    }
    assert.equal(await page.textContent('#cap-title'), await page.textContent('#cap-name'))
    assert(await page.isHidden('#cap-gas'))
    assert.equal(await page.locator('#cap-bed').count(), 0)
    await click('#cap-close')
    assert.equal(page.url(), location)
  }
  await click('#cap-switch')
  await page.waitForSelector('#cap-inset', { state: 'hidden' })
  await click('[data-select=kidney]')
  await page.waitForTimeout(750)
  assert(await page.isHidden('#cap-inset'))
  await click('#cap-switch')
  await page.waitForSelector('#cap-inset[data-subject=kidney] #cap-sample')
  assert.equal(await page.locator('#perfusion,#supply-toggle,#cap-supply').count(), 0)
  await click('[data-select=lung]')
  const capEnabled = async (enabled) => {
    assert.equal(await page.getAttribute('#cap-switch', 'aria-checked'), String(enabled))
    assert(await page.isHidden('#capillary'))
    assert.equal(await page.textContent('#cap-launch'), '微观原理')
  }
  await capEnabled(true)
  await page.waitForSelector('#cap-sample')
  await click('#play')
  await page.waitForTimeout(850)
  const lungFrame = async () => {
    await page.mouse.move(0, 0)
    const frame = PNG.sync.read(await page.locator('#main3d').screenshot())
    assert(tissueCoverage(frame, 0.32, 0.43, 173) > 0.4, 'right lung surface lost in lung view')
    assert(tissueCoverage(frame, 0.59, 0.68, 173) > 0.4, 'left lung surface lost in lung view')
    const { width, height, data } = frame
    return data.subarray(width * 4 * 150, width * 4 * (height - 130))
  }
  const before = await lungFrame()
  await click('#cap-switch')
  await capEnabled(false)
  await page.waitForSelector('#cap-inset', { state: 'hidden' })
  const without = await lungFrame()
  await click('#cap-switch')
  await capEnabled(true)
  const restored = await lungFrame()
  const changes = (other) => before.reduce((n, value, i) => n + Number(Math.abs(value - other[i]) > 8), 0)
  assert(changes(without) > 3000, 'the switch must change the rendered lung network')
  assert(changes(restored) < 200, 'the same network and camera must be restored')
  await click('#play')
  await click('#layers')
  assert.equal(await page.inputValue('[data-opacity=capillaries]'), '67')
  await click('#close-layers')
  await click('#cap-launch')
  assert(await page.isHidden('#cap-detail-switch'))
  await click('#cap-size')
  await page.waitForSelector('#cap-leader', { state: 'visible' })
  await click('[data-sex=female]')
  assert.equal(await page.getAttribute('#capillary', 'data-sample'), 'lung')
  await click('#cap-close')
  await click('#layers')
  await page.fill('[data-opacity=capillaries]', '45')
  await click('#close-layers')
  await click('#cap-switch')
  await click('#cap-switch')
  await click('#layers')
  assert.equal(await page.inputValue('[data-opacity=capillaries]'), '45')
  await click('#all-visible')
  assert.equal(await page.inputValue('[data-opacity=capillaries]'), '0')
  assert.equal(await capSwitch.getAttribute('aria-checked'), 'false')
  assert(await page.isHidden('#capillary'))
  await click('#close-layers')
  await click('[data-sex=male]')
  await click('[data-body-view=full]')
  await click('#layers')
  // The meridian layer shares the anatomy camera, body and opacity controls.
  const overlay = '[data-opacity=meridians]'
  const enabled = async (value) => {
    assert.equal(await page.inputValue(overlay), String(value))
    assert.equal(await page.isVisible('#acu-overlay'), value > 0)
    if (value)
      assert.equal(
        await page.locator('#acu-overlay').evaluate((c) => Number(getComputedStyle(c).opacity)),
        value / 100,
      )
    await pressed('[data-view="0"]')
  }
  await enabled(100)
  assert.equal(await page.textContent('#cat-title'), '器官目录')
  await click('[data-layer=meridians]')
  await enabled(0)
  await click('#change-catalogue')
  assert.equal(await page.textContent('#cat-title'), '经络目录')
  await enabled(100)
  await pressed('[data-body-view=full]')
  if (await page.isHidden('#layer-menu')) await click('#layers')
  await page.fill(overlay, '48')
  await enabled(48)
  const track = await page.locator(overlay).boundingBox()
  await page.mouse.move(track.x + track.width * 0.48, track.y + track.height / 2)
  await page.mouse.down()
  await page.mouse.move(track.x, track.y + track.height / 2, { steps: 12 })
  await page.mouse.up()
  await enabled(0)
  await click('#close-layers')
  assert.equal(await page.textContent('#cat-title'), '器官目录')
  assert(await page.isVisible('[data-select=heart]'))
  await click('#change-catalogue')
  assert.equal(await page.textContent('#cat-title'), '经络目录')
  await click('#layers')
  await enabled(48)
  await click('[data-layer=meridians]')
  await enabled(0)
  await click('[data-layer=meridians]')
  await enabled(48)
  await click('[data-preset=muscle]')
  await enabled(48)
  assert.equal(await page.inputValue('[data-opacity=shell]'), '0')
  await click('#close-layers')
  await click('#change-catalogue')
  assert(await page.isVisible('[data-select=heart]'))
  await enabled(48)
  await click('#change-catalogue')
  await click('#xray-view')
  await click('#layers')
  await enabled(48)
  await page.fill(overlay, '66')
  await click('#xray-view')
  await click('#layers')
  await enabled(66)
  await click('#all-visible')
  await enabled(100)
  assert.equal(await page.textContent('#cat-title'), '器官目录')
  await preset('combined')
  const bronze = '#layer-menu [data-bronze]'
  await page.fill('[data-opacity=shell]', '43')
  await click(bronze)
  await pressed(bronze)
  await enabled(100)
  assert.equal(await page.inputValue('[data-opacity=shell]'), '100')
  await page.fill('[data-opacity=shell]', '53')
  await click(bronze)
  await pressed(bronze, false)
  assert.equal(await page.inputValue('[data-opacity=shell]'), '43')
  await click(bronze)
  await click('[data-layer=meridians]')
  await enabled(0)
  await pressed(bronze, false)
  assert.equal(await page.inputValue('[data-opacity=shell]'), '43')
  await click('#all-visible')
  await click('[data-layer=meridians]')
  // The muscle preset and the first layer under the skin should both show
  // the same face, including after disposing the separate back-view study.
  const muscleFace = async () => {
    await page.mouse.move(0, 0)
    await page.waitForTimeout(850)
    const { width, height, data } = PNG.sync.read(await page.locator('#main3d').screenshot())
    const span = height - 189
    let warm = 0,
      total = 0
    for (let y = Math.round(90 + span * 0.05); y < 90 + span * 0.1; y++) {
      for (let x = Math.round(width / 2 - span * 0.026); x < width / 2 + span * 0.026; x++) {
        const i = (y * width + x) * 4
        if (data[i] > 70 && data[i] > data[i + 2] * 1.3) warm++
        total++
      }
    }
    assert(warm > total * 0.75, 'expected textured facial muscles instead of the blue skin patch')
  }
  await click('[data-layer=shell]')
  await page.fill('[data-opacity=muscle]', '100')
  await click('#close-layers')
  await muscleFace()
  await click('[data-select=muscle]')
  await muscleFace()
  await click('#observe')
  await click('[data-study="1"]')
  await page.waitForSelector('#study-loading', { state: 'hidden' })
  await click('#back')
  await muscleFace()
  // The layer, the full-skeleton study and the return path should display
  // the same geometry, even after opening the two separate close-ups.
  await click('[data-select=skeleton]')
  await click('#tags')
  const bones = async () => {
    await page.waitForSelector('#study-loading', { state: 'hidden' })
    await page.mouse.move(0, 0)
    await page.waitForTimeout(950)
    return PNG.sync.read(await page.locator('#main3d').screenshot())
  }
  // Compare identical inspiratory positions while switching study meshes.
  await click('#play')
  const reference = await bones()
  const checkBones = async () => {
    const { width, height, data } = await bones()
    let total = 0,
      matches = 0
    // Exclude the top and bottom controls, which change between views.
    for (let i = 90 * width * 4; i < (height - 100) * width * 4; i += 4) {
      if (Math.max(data[i], reference.data[i]) < 75) continue
      if (Math.abs(data[i] - reference.data[i]) < 8) matches++
      total++
    }
    assert(total > 5000 && matches > total * 0.97, 'different full skeleton in body and study')
  }
  await click('#observe')
  await checkBones()
  for (const tab of [1, 2, 0]) {
    await click('[data-study="' + tab + '"]')
    await page.waitForSelector('#study-loading', { state: 'hidden' })
  }
  await checkBones()
  await click('#back')
  await checkBones()
  if (dev) assert.equal(new URL(page.url()).hash, '#body/skeleton')
  await click('#play')
  await click('#tags')
  await click('#layers')
  for (const id of Object.keys(presets)) {
    await click('[data-preset=' + id + ']')
    await preset(id, 0)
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
  await page.fill('[data-opacity=shell]', '42')
  await page.fill('[data-opacity=bones]', '65')
  await manualLayers()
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
  await manualLayers()
  assert.equal(await page.inputValue('[data-opacity=shell]'), '42')
  assert.equal(await page.inputValue('[data-opacity=bones]'), '65')
  assert.equal(await page.inputValue('[data-opacity=muscle]'), '73')
  await click('[data-preset=skeleton]')
  assert(await capSwitch.isDisabled())
  await click('#xray-view')
  await capSwitch.click()
  await pressed('#xray-view')
  await capSwitch.click()
  await pressed('#xray-view')
  await click('#xray-view')
  await click('#layers')
  await preset('skeleton')
  await click('[data-preset=skin]')
  await click('#xray-view')
  await pressed('#xray-view')
  await click('[data-select=liver]')
  await pressed('[data-body-view=local]')
  await click('#layers')
  await click('[data-preset=skeleton]')
  await pressed('[data-body-view=full]')
  assert.equal(await page.locator('#perfusion,#supply-toggle,#cap-supply').count(), 0)
  await click('[data-sex=female]')
  await pressed('[data-body-view=full]')
  assert.equal(await page.textContent('#title-cn'), '骨骼')
  await click('[data-select=uterus]')
  await pressed('[data-sex=female]')
  await click('#layers')
  await preset('combined')
  await click('#close-layers')
  await checkPelvis()
  await click('[data-sex=male]')
  assert.equal(await page.textContent('#title-cn'), '心脏')
  assert(await page.isHidden('[data-select=ovary]'))
  assert(await page.isVisible('[data-select=prostate]'))
  await checkPelvis()
  await click('#layers')
  await click('#all-visible')
  await pressed('[data-body-view=full]')
  await click('#close-layers')
  await click('[data-select=lung]')
  assert(await page.isHidden('#cap-inset'))
  await capSwitch.click()
  await page.waitForSelector('#cap-sample')
  await click('[data-view="2"]')
  await page.waitForSelector('#cap-inset', { state: 'hidden' })
  await click('[data-view="0"]')
  await click('[data-body-view=full]')
  await click('#layers')
  for (const [width, height] of [
    [390, 844],
    [381, 810],
    [356, 740],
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
    const copperButton = await page.locator(bronze).boundingBox()
    const resetButton = await page.locator('#all-visible').boundingBox()
    assert(copperButton.x + copperButton.width <= resetButton.x, 'bronze and reset controls overlap')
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
  console.log(
    'Verified all nine layers, eight presets, catalogue sync, pelvic views, mobile layout and reset.',
  )
} finally {
  await browser.close()
}
