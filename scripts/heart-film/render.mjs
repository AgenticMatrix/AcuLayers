// Run from the repository root. Stream frames directly to ffmpeg.
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
mkdirSync('work/beat', { recursive: true })
const timeline = JSON.parse(readFileSync('scripts/heart-film/timeline.json'))
const server = await createServer({
  configFile: false,
  server: { host: '127.0.0.1', port: 5371, hmr: false, watch: null },
})
await server.listen()
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []),
    '--disable-background-timer-throttling',
  ],
})
try {
  const page = await browser.newPage()
  page.on('console', (m) => console.log(m.text().slice(0, 1300)))
  page.on('pageerror', (e) => console.error(e.message, e.stack))
  await page.goto(server.resolvedUrls.local[0] + 'scripts/heart-film/?width=' + (process.env.WIDTH || 1920))
  await page.waitForFunction(() => window.frame)
  const frames = async (f) => Buffer.from(await page.evaluate((f) => window.frame(f), f), 'base64')
  const [task = 'proof', ...args] = process.argv.slice(2)
  const tick = Date.now()
  if (task === 'proof') {
    for (const t of args.map(Number))
      writeFileSync('work/beat/' + t + '.jpg', await frames(Math.round(t * 24)))
  } else {
    const first = +args[0] || 0,
      end = +args[1] || timeline.at(-1).end
    const ff = spawn(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-f',
        'mjpeg',
        '-framerate',
        '24',
        '-i',
        'pipe:0',
        '-an',
        '-vf',
        'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
        '-colorspace',
        'bt709',
        '-color_primaries',
        'bt709',
        '-color_trc',
        'bt709',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '16',
        '-g',
        '48',
        'work/beat/' + task + '.mp4',
      ],
      { stdio: ['pipe', 'inherit', 'inherit'] },
    )
    const done = once(ff, 'exit')
    for (let f = first; f < end; f++) {
      if (!ff.stdin.write(await frames(f))) await once(ff.stdin, 'drain')
      if ((f - first) % 96 === 48)
        console.log(f, 'of', end, Math.round(((f - first + 1) * 1000) / (Date.now() - tick)), 'fps')
    }
    ff.stdin.end()
    if ((await done)[0]) throw Error('ffmpeg failed')
  }
  console.log((Date.now() - tick) / 1000 + 's')
} finally {
  await browser.close()
  await server.close()
}
