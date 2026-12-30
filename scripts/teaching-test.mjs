import assert from 'node:assert/strict'
import { preview } from 'vite'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'

const server = await preview({ preview: { port: 4936, host: '127.0.0.1' } })
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader'],
})
const errors = []
try {
  const url = server.resolvedUrls.local[0]
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.setDefaultTimeout(45000)
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.stack)
  })
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('503')) errors.push(m.text().slice(0, 250))
  })
  const loc = (s) => page.locator(s)
  const click = (s) => loc(s).first().click()
  const frame = () =>
    page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
  const start = async (link) => {
    await page.goto(link)
    await loc('#loading').waitFor({ state: 'detached' })
    await frame()
  }
  const share = async (lab = false) => {
    await click(lab ? '[data-do=share]' : '#scene-share')
    const link = await loc('#scene-dialog textarea').inputValue()
    await page.keyboard.press('Escape')
    assert.match(link, /#scene\/1\//)
    return link
  }
  const find = async (term) => {
    if (!(await loc('#atlas-search').isVisible())) await click('#global-search')
    await loc('#global-query').fill(term)
    await loc('.search-results button').first().waitFor()
    const result = await loc('.search-results button').first().textContent()
    await loc('#global-query').press('Enter')
    console.log(term, result)
    await frame()
    return result
  }
  let requests = 0
  await page.route('**/pulmonary.bin', (r) => (++requests === 1 ? r.fulfill({ status: 503 }) : r.continue()))
  await start(url + '#body/lung')
  assert.equal(await loc('#cap-switch').getAttribute('aria-checked'), 'false')
  assert.equal(requests, 0)
  await click('#cap-switch')
  await loc('#part-retry').waitFor()
  const retried = page.waitForResponse('**/pulmonary.bin')
  await click('#part-retry')
  assert.equal((await retried).status(), 200)
  await loc('#part-retry').waitFor({ state: 'hidden' })
  assert.equal(requests, 2)
  console.log('Optional failure retried')
  await page.goto(url + '#cutaway')
  await loc('[data-heart=open][aria-pressed=true]').waitFor()
  await page.getByRole('button', { name: '主动脉瓣', exact: true }).click()
  await click('#speed-toggle')
  await click('[data-rate="0.5"]')
  await loc('#heart-rate').fill('95')
  await loc('#heart-phase').fill('315')
  const openHeart = await share()
  await page.goto('about:blank')
  await start(openHeart)
  await loc('[data-heart=open][aria-pressed=true]').waitFor()
  await loc('#markers .tracing button[aria-pressed=true]').waitFor()
  assert.equal(await loc('#system').textContent(), '主动脉瓣')
  assert.equal(await loc('#speed-toggle span').textContent(), '0.5× 慢放')
  assert.equal(await loc('#heart-rate').inputValue(), '95')
  assert.equal(await loc('#heart-phase').inputValue(), '315')
  console.log('Heart cutaway, heart rate, phase and aortic outflow restored')
  await start(url + '#body/meridians/LR8/indication-uterus,bladder/female')
  const selections = () =>
    loc('#acu-indications input:checked').evaluateAll((a) => a.map((i) => i.dataset.indication).sort())
  assert.deepEqual(await selections(), ['bladder', 'uterus'])
  const link = await share()
  await page.goto(url + '#body/torso')
  await frame()
  await start(link)
  assert.deepEqual(await selections(), ['bladder', 'uterus'])
  await click('#lab-open')
  await loc('[data-field=code]').waitFor()
  assert.equal(await loc('[data-field=code]').inputValue(), 'LR8')
  await click('[data-chapter=section]')
  await loc('[data-field=axis]').selectOption('axial')
  await loc('[data-field=offset]').fill('25')
  await loc('[data-field=muscle]').uncheck()
  const slice = await share(true)
  await page.goto('about:blank')
  await start(slice)
  assert.equal(await loc('[data-field=axis]').inputValue(), 'axial')
  assert.equal(await loc('[data-field=offset]').inputValue(), '25')
  assert.equal(await loc('[data-field=muscle]').isChecked(), false)
  assert.match(await loc('.lab-head span').textContent(), /女性/)
  console.log('Female multi-select and axial section restored')
  for (const key of [
    'point',
    'meridian',
    'nerve',
    'window',
    'digest',
    'breath',
    'lymph',
    'joint',
    'compare',
  ]) {
    await click('[data-chapter=' + key + ']')
    await frame()
    if (['digest', 'breath', 'lymph', 'joint'].includes(key)) {
      await click('[data-do=play]')
      await loc('[data-field=time]').fill('550')
      await frame()
      assert.match(await loc('.lab-caption').textContent(), /\S/)
    }
  }
  await click('[data-do=exit]')
  assert.match(await find('胸骨'), /骨骼胸骨/)
  await loc('#study-loading').waitFor({ state: 'hidden' })
  await frame()
  assert.match(page.url(), /skeleton\/ribs/)
  assert.match(await find('正中神经'), /神经正中神经/)
  assert.equal(await loc('[data-field=nerveId]').inputValue(), '正中神经')
  await page.keyboard.press('Control+k')
  await loc('#atlas-search').waitFor()
  assert.match(await find('hegu'), /合谷/)
  assert.match(page.url(), /LI4/)
  await click('[data-lab-point]')
  assert.equal(await loc('[data-field=code]').inputValue(), 'LI4')
  await click('[data-do=search]')
  await loc('#atlas-search').waitFor()
  assert.match(await find('上纪'), /内经/)
  assert.match(page.url(), /CV12\/365\/part-opening/)
  assert.match(await find('GV24+'), /印堂/)
  const special = await share()
  await page.goto('about:blank')
  await start(special)
  assert.match(page.url(), /GV24\+/)
  assert.match(await find('牙痛'), /主治/)
  assert.match(page.url(), /indication-/)
  assert.match(await find('肺动脉'), /血管/)
  assert.match(await find('手太阴肺经'), /经络/)
  assert.match(page.url(), /LU1/)
  assert.match(await find('白细胞'), /细胞/)
  await click('#observe')
  const cell = await share()
  await page.goto('about:blank')
  await start(cell)
  assert.equal(await loc('#title-cn').textContent(), '白细胞')
  assert.equal(await loc('main.focus').count(), 1)
  console.log('Search across layers, detail and micro restore OK')

  await start(url + '#stomach')
  const studyTab = (index) => loc('[data-study="' + index + '"][aria-pressed=true]').waitFor()
  await studyTab(0)
  await click('[data-study="1"]')
  await studyTab(1)
  await loc('#study-loading').waitFor({ state: 'hidden' })
  const stomach = await share()
  const state = JSON.parse(Buffer.from(stomach.split('/').at(-1), 'base64url').toString())
  assert.equal(state.tab, 1)
  assert.ok(!('split' in state))
  await page.goto('about:blank')
  await start(stomach)
  await studyTab(1)
  for (const split of [0, 49, 50, 100]) {
    const legacy = Buffer.from(JSON.stringify({ ...state, split })).toString('base64url')
    await start(url + '#scene/1/' + legacy)
    await studyTab(split < 50 ? 0 : 1)
    assert.equal(await loc('#study-split,#study-divider,#study-reveal').count(), 0)
  }
  console.log('Complete study views restored from new and legacy scenes')
  await page.setViewportSize({ width: 375, height: 780 })
  await page.goto('about:blank')
  await page.context().setOffline(true)
  await start(pathToFileURL('人体图谱.html').href)
  await click('#lab-open')
  await page.setViewportSize({ width: 320, height: 780 })
  assert.equal(await loc('#atlas-lab').evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  await page.setViewportSize({ width: 375, height: 780 })
  await click('[data-chapter=compare]')
  const code = await share(true)
  assert.ok(code.startsWith('#scene/1/'))
  await click('[data-do=exit]')
  await click('#scene-share')
  await loc('#scene-dialog textarea').fill(code)
  await click('#scene-import')
  await loc('.lab-pair').waitFor()
  await click('[data-do=exit]')
  assert.match(await find('LI4'), /合谷/)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375)
  console.log('Offline mobile scene code and search OK')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
