import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { bones } from '../src/bones.js'

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const dev = process.argv.includes('dev')
  const page = await browser.newPage({ viewport: { width: 1280, height: 780 }, offline: !dev })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200))
  })
  page.setDefaultTimeout(25000)
  const loc = (s) => page.locator(s)
  const click = (s) => loc(s).click()
  const ready = async () => {
    await loc('#study-loading').waitFor({ state: 'hidden' })
  }
  const active = async (name) => {
    await ready()
    await loc('#bone-selected').filter({ hasText: name }).waitFor()
  }
  const search = async (term) => {
    await click('#global-search')
    await loc('#global-query').fill(term)
    await loc('#global-query').press('Enter')
  }
  await page.goto(dev ? 'http://127.0.0.1:5186/' : pathToFileURL('人体图谱.html').href)
  await loc('#loading').waitFor({ state: 'detached' })
  assert(await loc('#bone-open').isHidden())
  await click('[data-select=skeleton]')
  await click('#bone-open')
  const names = await loc('.bone-results [data-bone]').evaluateAll((els) => els.map((b) => b.dataset.bone))
  assert.deepEqual(names.sort(), bones.map((b) => b.name).sort())
  await loc('#bone-directory input').fill('C2')
  await loc('#bone-directory input').press('Enter')
  await active('枢椎')
  await click('[data-sex=female]')
  await active('第2颈椎')
  await click('[data-bone-step="1"]')
  await active('第3颈椎')
  await click('#bone-clear')
  await loc('#search').fill('左第十二肋骨')
  await click('#list [data-bone=左第12肋骨]')
  await active('左第12肋骨')
  await click('#scene-share')
  const code = await loc('#scene-dialog textarea').inputValue()
  await page.keyboard.press('Escape')
  await click('#bone-clear')
  await click('#scene-share')
  await loc('#scene-dialog textarea').fill(code)
  await click('#scene-import')
  await active('左第12肋骨')
  await click('#observe')
  await ready()
  await click('[data-study="2"]')
  await ready()
  await click('#bone-specimen')
  await ready()
  assert.equal(await loc('#bone-specimen').textContent(), '逐骨标注')
  await click('#bone-specimen')
  await ready()
  assert.equal(await loc('#bone-specimen').textContent(), '高清标本')
  await search('右食指远节指骨')
  await active('右食指远节指骨')
  await click('#bone-clear')
  await page.waitForTimeout(1150)
  // Hit the canvas itself, away from labels and from the directory.
  const anchor = await loc('#bone-labels [data-bone=右肱骨]:visible').locator('..').locator('i').boundingBox()
  const x = anchor.x + anchor.width / 2,
    y = anchor.y + anchor.height / 2
  await page.mouse.move(x, y)
  assert.equal(await loc('#bone-tip').innerText(), '右肱骨')
  await page.mouse.click(x, y)
  await active('右肱骨')
  await page.setViewportSize({ width: 390, height: 844 })
  await click('#bone-open')
  await loc('#bone-directory select').selectOption('听小骨')
  assert.equal(await loc('.bone-results button').count(), 6)
  await click('.bone-results [data-bone=左锤骨]')
  await active('中耳示意')
  await page.waitForTimeout(1050)
  assert.equal(await loc('#bone-labels button:visible').count(), 3)
  await click('#bone-open')
  await click('.bone-results [data-bone=左足第1跖骨外侧籽骨]')
  await active('左足第1跖骨外侧籽骨')
  await page.waitForTimeout(1050)
  const label = await loc('#bone-labels button:visible').boundingBox()
  assert(label.x >= 0 && label.x + label.width <= 390)
  await click('[data-view="1"]')
  assert(await loc('#bone-tools').isHidden())
  assert(await loc('#bone-selected').isHidden())
  assert.deepEqual(errors, [])
  console.log(
    'Bone directory, side and segment selection, canvas picking, scene restoration, specimens and mobile verified',
  )
} finally {
  await browser.close()
}
