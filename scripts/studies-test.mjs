import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const offline = !process.argv.includes('dev')
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage({ viewport: { width: 1360, height: 860 }, offline })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message.slice(0, 150)))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200))
  })
  p.setDefaultTimeout(16000)
  const url = offline ? pathToFileURL('人体图谱.html').href : 'http://127.0.0.1:5186/'
  await p.goto(url)
  await p.waitForSelector('#loading', { state: 'detached' })
  const catalogue = () => p
    .locator('.row')
    .evaluateAll((es) => es.map((e) => e.dataset.key).filter((id) => id !== 'heart'))
  const male = await catalogue()
  await p.click('[data-sex=female]')
  const ids = [...new Set([...male, ...(await catalogue())])]
  await p.click('[data-sex=male]')
  assert.equal(ids.length, 31)
  let views = 0,
    labels = 0
  const frame = async () =>
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  for (const id of ids) {
    await p.evaluate((k) => (location.hash = k), id)
    await p.waitForFunction(
      (k) =>
        document.querySelector('.row.selected')?.dataset.key === k && !document.querySelector('#back').hidden,
      id,
    )
    await p.waitForSelector('#study-loading', { state: 'hidden' })
    const n = await p.locator('[data-study]').count()
    assert(n > 0, id)
    for (let j = 0; j < n; j++) {
      if (j > 0) {
        await p.click('[data-study="' + j + '"]')
        await p.waitForSelector('#study-loading', { state: 'hidden' })
      }
      await frame()
      let check = async () =>
        p.evaluate(() => {
          const els = [...document.querySelectorAll('#markers button')],
            hidden = els.filter((b) => b.offsetWidth === 0).map((b) => b.textContent)
          const rects = els.filter((b) => b.offsetWidth > 0).map((b) => b.getBoundingClientRect())
          let collide = false
          for (let i = 0; i < rects.length; i++)
            for (let k = i + 1; k < rects.length; k++) {
              const a = rects[i],
                b = rects[k]
              if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) collide = true
            }
          return [els.length, hidden.join(','), collide]
        })
      const [count, hits, bad] = await check()
      console.log(id, j, count, hits, bad ? 'bad' : '')
      assert(count >= 2 && !hits && !bad, id + ' ' + hits)
      labels += count
      views++
      if (!process.argv.includes('quick')) {
        await p.setViewportSize({ width: 390, height: 844 })
        await frame()
        const [, hidden, overlap] = await check()
        assert(!hidden && !overlap, id + ' mobile ' + hidden)
        await p.setViewportSize({ width: 1360, height: 860 })
        await frame()
      }
    }
  }
  console.log('TOTAL', views, labels, 'ERRORS', errors)
  assert.equal(errors.length, 0)
  assert.equal(views, 55)
} finally {
  await b.close()
}
