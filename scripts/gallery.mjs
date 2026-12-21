import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
const catalogue = [
  ['brainSide', '大脑', '侧面'],
  ['lung', '肺', '肺叶与气道'],
  ['kidney', '肾脏', '内部剖面'],
  ['stomach', '胃', '黏膜皱襞'],
  ['liver', '肝脏', '肝叶与胆囊'],
  ['thyroid', '甲状腺', '双叶与峡部'],
  ['eyes', '眼球', '虹膜与眼外肌'],
  ['skin', '皮肤', '分层结构'],
]
const image = (name) =>
  'data:image/webp;base64,' + readFileSync('public/thumbs/' + name + '.webp').toString('base64')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 840 } })
  await p.setContent(`<style>
*{box-sizing:border-box}body{padding:0 44px;margin:0;background:#091627;color:#f0f6ff;font-family:"PingFang SC",sans-serif}
header{display:flex;align-items:center;height:108px;gap:14px}header img{width:42px;height:42px}
h1{font-size:31px;letter-spacing:1.4px}h1 span{color:#49e6dc;font:600 20px Arial;letter-spacing:0}
header b{border-left:1px solid #374d62;font-size:22px;letter-spacing:1.8px;color:#a8bed6;font-weight:500;padding-left:22px;margin-left:9px}
main{display:grid;grid-template-columns:repeat(4,1fr);gap:18px}
article{height:337px;border-radius:20px;background:radial-gradient(ellipse at 50% 40%,#193553,#0f2036 76%);border:1px solid #223d58;position:relative;display:flex;align-items:center;flex-direction:column;justify-content:center}
article img{width:254px;height:254px;object-fit:contain;filter:drop-shadow(0px 10px 15px #030d1a66)}
div{display:flex;gap:15px;align-items:center;justify-content:center;margin-top:9px}
strong{font-size:24px;letter-spacing:1px}small{color:#90b5d1;font-size:18px;border-left:1px solid #35516b;line-height:1;padding-left:14px}
</style><header><img src="data:image/svg+xml;base64,${readFileSync('public/logo.svg').toString('base64')}"><h1>人体图谱 <span>3D</span></h1><b>器官精细观察</b></header><main>${catalogue.map(([name, cn, note]) => `<article><img src="${image(name)}"><div><strong>${cn}</strong><small>${note}</small></div></article>`).join('')}</main>`)
  await p.evaluate(() => Promise.all([...document.images].map((i) => i.decode())))
  await p.screenshot({ path: '器官精细观察.png' })
} finally {
  await browser.close()
}
