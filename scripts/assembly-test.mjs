import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
const dev = process.argv.includes('dev')
const base = dev ? 'http://127.0.0.1:5186/' : pathToFileURL('人体图谱.html').href
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1380, height: 880 }, offline: !dev })
  const errors = []
  page.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('保留人体概览网格')) errors.push(m.text().slice(0, 250))
  })
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 250)))
  page.setDefaultTimeout(18000)
  const click = (s) => page.click(s)
  const mode = async () => page.locator('[data-body-view][aria-pressed=true]').getAttribute('data-body-view')
  const pressed = async (selector) =>
    assert.equal(await page.getAttribute(selector, 'aria-pressed'), 'true', selector)
  const labels = async () => page.locator('#markers button').allTextContents()
  const settle = () =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  await page.goto(base + '#prostate')
  await page.waitForSelector('#study-loading', { state: 'hidden' })
  await click('#back')
  await pressed('[data-body-view=local]')
  await pressed('[data-sex=male]')
  assert((await labels()).includes('前列腺'))
  assert(!(await labels()).includes('睾丸'))
  if (dev) assert.equal(new URL(page.url()).hash, '#body/prostate')
  await click('[data-body-view=full]')
  assert((await labels()).includes('前列腺'))
  assert(!(await labels()).includes('睾丸'))
  await click('[data-sex=female]')
  await pressed('[data-sex=female]')
  assert((await labels()).includes('卵巢'))
  assert(!(await labels()).includes('睾丸'))
  await click('[data-body-view=torso]')
  await click('[data-select=uterus]')
  await pressed('[data-body-view=local]')
  await click('[data-eye=ovary]')
  assert(!(await labels()).includes('卵巢'))
  assert((await labels()).includes('子宫与输卵管'))
  await click('[data-eye=ovary]')
  await click('[data-select=ovary]')
  await click('#observe')
  await page.waitForSelector('#study-loading', { state: 'hidden' })
  await click('#back')
  await pressed('[data-sex=female]')
  assert.equal(await page.textContent('#title-cn'), '卵巢')
  const list = await page.locator('[data-select]').evaluateAll((es) => es.map((e) => e.dataset.select))
  assert.equal(list.length, 32)
  assert(!list.includes('testis'))
  for (const id of list) {
    await click('[data-select="' + id + '"]')
    await settle()
    assert.equal(await page.isVisible('#study-tabs'), false)
    assert.equal(await mode(), ['skin', 'skeleton', 'muscle'].includes(id) ? 'full' : 'local', id)
    const name = await page.textContent('#title-cn')
    assert((await labels()).includes(name), id + ' label missing')
    if (id === 'prostate') await pressed('[data-sex=male]')
    if (id === 'uterus' || id === 'ovary') await pressed('[data-sex=female]')
    console.log(id)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(base + '#body/uterus')
  await page.waitForSelector('#loading', { state: 'detached' })
  await pressed('[data-body-view=local]')
  await pressed('[data-sex=female]')
  await click('[data-sex=male]')
  await pressed('[data-sex=male]')
  assert.equal(await page.textContent('#title-cn'), '前列腺')
  await click('#mobile-view')
  await page.waitForSelector('#study-loading', { state: 'hidden' })
  await click('#mobile-view')
  await pressed('[data-body-view=local]')
  await click('[data-body-view=full]')
  await settle()
  await pressed('[data-body-view=full]')
  assert.deepEqual(errors, [])
  console.log('Verified body views, 32 catalogue items, pelvic layers, visibility and mobile return.')
} finally {
  await browser.close()
}
