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
  const url = offline ? pathToFileURL('人体图谱.html').href : process.env.STUDY_URL || 'http://127.0.0.1:5186/'
  // A screenshot after loading misses even a full frame of the old atlas mesh.
  // Check the actual WebGL calls, excluding the sidebar illustration renderer.
  await p.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    let waiting = 0
    const unexpected = new Set()
    window.studyFrames = () => ({ waiting, unexpected: [...unexpected] })
    function count() {
      if (document.getElementById('study-loading')?.hidden === false) waiting++
      requestAnimationFrame(count)
    }
    requestAnimationFrame(count)
    for (const op of ['clear', 'drawElements', 'drawArrays']) {
      const original = gl[op]
      gl[op] = function (...args) {
        if (this.canvas.id === 'main3d' && document.getElementById('study-loading')?.hidden === false)
          unexpected.add(location.hash + ' ' + op)
        return original.apply(this, args)
      }
    }
  })
  if (!offline)
    await p.route('**/models/**/*.bin', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 180))
      await route.continue()
    })
  await p.goto(url + '#heart')
  await p.waitForSelector('#loading', { state: 'detached' })
  const frame = async () =>
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  const ready = async () => {
    await p.waitForSelector('#study-loading', { state: 'hidden' })
    await frame()
    assert(await p.isVisible('#main3d'))
  }
  await ready()
  for (const view of ['open', 'heart', 'open']) {
    await p.click('[data-heart=' + view + ']')
    await ready()
    assert.equal(await p.getAttribute('[data-heart=' + view + ']', 'aria-pressed'), 'true')
    assert(await p.isHidden('#study-split'))
    assert.equal(await p.locator('#markers button').count(), view === 'open' ? 12 : 8)
  }
  await p.click('#back')
  const catalogue = () =>
    p.locator('.row').evaluateAll((es) => es.map((e) => e.dataset.key).filter((id) => id !== 'heart'))
  const male = await catalogue()
  await p.click('[data-sex=female]')
  const ids = [...new Set([...male, ...(await catalogue())])]
  await p.click('[data-sex=male]')
  assert.equal(ids.length, 31)
  let views = 0,
    labels = 0
  for (const id of ids) {
    // Cover both a direct study link and the transition from a visible body.
    await p.evaluate((k) => (location.hash = k), offline ? id : 'body/' + id)
    if (!offline) {
      await p.waitForSelector('.row.selected[data-key="' + id + '"]', { state: 'attached' })
      await frame()
      await p.click('#observe')
    }
    await p.waitForFunction(
      (k) =>
        document.querySelector('.row.selected')?.dataset.key === k && !document.querySelector('#back').hidden,
      id,
    )
    await ready()
    const split = await p.isVisible('#study-split')
    const n = split ? 2 : await p.locator('[data-study]').count()
    assert(n > 0, id)
    for (let j = 0; j < n; j++) {
      if (split) await p.locator('#study-split').fill(j ? '100' : '0')
      else if (j > 0) await p.click('[data-study="' + j + '"]')
      await ready()
      let check = async () =>
        p.evaluate(() => {
          // The bone view replaces the generic markers and pools unused labels.
          const selector = document.querySelector('#bone-labels').hidden
            ? document.querySelector('#study-reveal').hidden
              ? '#markers button'
              : '#markers [data-section="' + (document.querySelector('#study-split').value === '100' ? 'inner' : 'outer') + '"] button'
            : '#bone-labels > .marker:not([hidden]) button'
          const els = [...document.querySelectorAll(selector)],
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
      if (await p.isVisible('#bone-specimen')) {
        await p.click('#bone-specimen')
        await ready()
        assert(await p.isHidden('#bone-labels'))
        await p.click('#bone-specimen')
        await ready()
      }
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
  const frames = await p.evaluate(() => window.studyFrames())
  console.log('LOADING', frames)
  if (!offline) assert(frames.waiting > 0)
  assert.deepEqual(frames.unexpected, [])
  console.log('TOTAL', views, labels, 'ERRORS', errors)
  assert.equal(errors.length, 0)
  assert.equal(views, 58)
} finally {
  await b.close()
}
