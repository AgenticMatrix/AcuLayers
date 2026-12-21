import { chromium } from 'playwright-core'
import { mkdirSync, writeFileSync } from 'node:fs'
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await b.newPage({ viewport: { width: 480, height: 480 } })
  page.on('pageerror', (e) => console.error(e.message.slice(0, 120)))
  await page.goto(process.env.ATLAS_URL || 'http://127.0.0.1:5186/')
  await page.waitForSelector('#loading', { state: 'detached' })
  mkdirSync('public/thumbs', { recursive: true })
  const all = await page.evaluate(async () => {
    const { catalogue, buildStudy, destroyStudy } = await import('/src/studies.js')
    const { default: unused, ...T } = await import('/node_modules/three/build/three.module.js')
    const r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    const scene = new T.Scene(),
      c = new T.OrthographicCamera(-1, 1, 1, -1, 1, 8000)
    c.position.z = 3000
    r.setSize(432, 432, false)
    window.makeThumb = async (key) => {
      const mesh = await buildStudy(key)
      const size = new T.Box3().setFromObject(mesh, true).getSize(new T.Vector3())
      const w = Math.max(size.x, size.y) * 0.56
      Object.assign(c, { left: -w, right: w, top: w, bottom: -w })
      c.updateProjectionMatrix()
      scene.add(mesh)
      r.render(scene, c)
      const url = r.domElement.toDataURL('image/webp', 0.93)
      destroyStudy(mesh)
      return url.split(',')[1]
    }
    return [
      ...new Set(
        Object.values(catalogue)
          .flat()
          .map((x) => x[0]),
      ),
    ]
  })
  for (const key of process.argv.length > 2 ? process.argv.slice(2) : all) {
    const data = await page.evaluate((k) => window.makeThumb(k), key)
    writeFileSync('public/thumbs/' + key + '.webp', Buffer.from(data, 'base64'))
    console.log(key)
  }
} finally {
  await b.close()
}
