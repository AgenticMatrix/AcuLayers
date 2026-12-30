import { readFileSync, writeFileSync, appendFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
const read = (p) => readFileSync(join('dist', p), 'utf8')
const embed = (p, type) => 'data:' + type + ';base64,' + readFileSync(join('dist', p)).toString('base64')
const logo = embed('logo.svg', 'image/svg+xml')
let page = read('index.html')
const jsFile = page.match(/<script[^>]*src="([^"]+)"[^>]*><\/script>/)
const cssFile = page.match(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/)
const script = read(jsFile[1]).replaceAll('</script', '<\\/script')
const credits = read('models/ATTRIBUTION.md') + '\n\n' + read('models/LICENSE-MODELS.md')
const licences = ['three/LICENSE', 'three-mesh-bvh/LICENSE', 'lucide/LICENSE', 'meshoptimizer/LICENSE.md']
  .map((f) => readFileSync(join('node_modules', f), 'utf8'))
  .join('\n\n')
const thumbs = Object.fromEntries(
  readdirSync('dist/thumbs')
    .filter((k) => k.endsWith('.webp'))
    .map((k) => [k.slice(0, -5), embed('thumbs/' + k, 'image/webp')]),
)
const offline = `
window.__heartPoster=${JSON.stringify(embed('lessons/heart-automaticity.jpg', 'image/jpeg'))};
window.__thumbs=${JSON.stringify(thumbs)};
window.__credits = URL.createObjectURL(new Blob([${JSON.stringify(credits + '\n\n' + licences)}],{type:'text/plain;charset=utf-8'}));
`
page = page
  .replace(cssFile[0], () => '<style>' + read(cssFile[1]) + '</style>')
  .replace(jsFile[0], () => '<script type="module">' + offline + script + '</script>')
  .replaceAll('./logo.svg', logo)
const output = '人体图谱.html'
const [head, tail] = page.split('</body>')
writeFileSync(output, head)
for (const name of readdirSync('dist/models').filter((n) => n.endsWith('.bin'))) {
  if (name === 'skeleton.bin') continue // Both full-skeleton views use atlas.bin.
  const data = readFileSync(join('dist/models', name)).toString('base64')
  appendFileSync(
    output,
    '<script type="application/octet-stream" id="mesh-' + name.slice(0, -4) + '">' + data + '</script>\n',
  )
}
// The film is parsed as inert data and decoded only on first playback.
const movie = readFileSync('dist/lessons/heart-automaticity.mp4')
appendFileSync(output, '<script type="application/octet-stream" id="heart-film-data">' + movie.toString('base64') + '</script>\n')
appendFileSync(output, '</body>' + tail)
