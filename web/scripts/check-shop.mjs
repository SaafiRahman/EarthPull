// Redesign (2026-12-03): screenshots the dev-only previews of the Packs page (/#shop) and the Market page (/#market,
// made-up listings) on desktop and a phone. Needs the dev server on 5173.
//   node scripts/check-shop.mjs
import puppeteer from 'puppeteer-core'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
const errors = []
for (const h of ['shop', 'market']) for (const [n, vp] of [['wide', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true }]]) {
  const p = await b.newPage(); await p.setViewport(vp)
  p.on('pageerror', (e) => errors.push(String(e))); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await p.goto('http://localhost:5173/#' + h, { waitUntil: 'networkidle0' }); await sleep(2500)
  await p.screenshot({ path: `../minimap-previews/redesign/pages/${n}-6-${h}.png`, fullPage: n === 'phone' })
  await p.close()
}
await b.close(); console.log(errors.length ? errors.join('\n') : 'no errors')
