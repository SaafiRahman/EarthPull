// Samples both layers' opacity inside the page while the globe swaps (developer, 2026-12-05). Demo, globe on at start.
//   node scripts/sample-swap.mjs      (dev server on http://localhost:5175, or PORT=...)
import puppeteer from 'puppeteer-core'
const URL = `http://localhost:${process.env.PORT ?? 5175}/`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage(); await p.setViewport({ width: 1920, height: 945 })
  await p.goto(URL, { waitUntil: 'domcontentloaded' })
  await p.evaluate(() => localStorage.setItem('ptp-globe', 'full'))
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(6000)
  const sample = (btn) => p.evaluate((btn) => new Promise((done) => {
    const out = [], t0 = performance.now()
    const op = (s) => { const el = document.querySelector(s); return el ? (+getComputedStyle(el).opacity).toFixed(2) : '-' }
    document.querySelector(btn).click()
    const tick = () => {
      const t = performance.now() - t0
      out.push(`${Math.round(t)}ms globe ${op('.globe-layer')} home ${op('.hm-layer')}`)
      if (t < 900) requestAnimationFrame(tick); else done(out.filter((_, i) => i % 3 === 0).join('\n'))
    }
    requestAnimationFrame(tick)
  }), btn)
  console.log('HIDE\n' + await sample('.gb-btn'))
  await sleep(2500)
  console.log('2.5 s after hiding:', await p.evaluate(() => `home ${document.querySelector('.hm-layer')?.className} opacity ${getComputedStyle(document.querySelector('.hm-layer')).opacity} · first part ${getComputedStyle(document.querySelector('.hm > *')).opacity} · globe ${!!document.querySelector('.globe-layer')}`))
  console.log('SHOW (waits for the globe, then crossfades)\n' + await sample('.hm-globe'))
  await sleep(4000)
  console.log('after: globe', await p.evaluate(() => getComputedStyle(document.querySelector('.globe-layer')).opacity), 'home', await p.evaluate(() => !!document.querySelector('.hm-layer')))
} finally { await b.close() }
