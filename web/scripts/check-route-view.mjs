// "See the route" (2026-11-29): open a pack with the globe tour, Reveal all, wait for the cards to come up close, then
// lower them to look at the route and stamps, and bring them back.   node scripts/check-route-view.mjs [outDir]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
const OUT = process.argv[2] || '../minimap-previews/redesign/expedition'
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const errors = []
try {
  const p = await b.newPage(); await p.setViewport({ width: +(process.env.W || 1600), height: +(process.env.H || 900) })
  p.on('pageerror', (e) => errors.push(String(e)))
  await p.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
  await p.evaluate(() => { localStorage.setItem('ptp-demo-v1', JSON.stringify({ packs: 3, nextRefill: null, owned: [], mints: {}, hometown: null, here: null, localDay: null, opened: 1 })); localStorage.setItem('ptp-effects', 'full') })
  await p.reload({ waitUntil: 'domcontentloaded' })
  const click = async (text) => {
    for (let t = 0; t < 60; t++) {
      const ok = await p.evaluate((text) => { const el = [...document.querySelectorAll('button')].find((e) => e.textContent.includes(text) && getComputedStyle(e.parentElement).opacity !== '0'); el?.click(); return !!el }, text)
      if (ok) return
      await sleep(250)
    }
    throw new Error(`no button ${text}`)
  }
  await p.waitForFunction(() => [...document.querySelectorAll('button')].some((e) => e.textContent.startsWith('Skip') || e.textContent.includes('Open a pack')), { timeout: 30000 })
  await p.evaluate(() => [...document.querySelectorAll('button')].find((e) => e.textContent.startsWith('Skip'))?.click()); await sleep(800)
  await click('Open a pack')
  const pack = await p.waitForSelector('.pack'); await sleep(1400); await pack.click(); await sleep(4200)
  await click('Reveal all'); await sleep(4500)
  await p.screenshot({ path: `${OUT}/route-1-cards.png` })
  await click('See the route'); await sleep(2600)
  await p.screenshot({ path: `${OUT}/route-2-map.png` })
  // the globe can be moved in the route view
  const before = await p.evaluate(() => window.__world.getCenter().lng)
  await p.mouse.move(300, 200); await p.mouse.down(); await p.mouse.move(600, 260, { steps: 12 }); await p.mouse.up(); await sleep(600)
  console.log('drag moved the globe:', Math.abs((await p.evaluate(() => window.__world.getCenter().lng)) - before) > 1, 'zoom', await p.evaluate(() => window.__world.getZoom().toFixed(2)))
  await p.screenshot({ path: `${OUT}/route-2b-dragged.png` })
  await click('Back to cards'); await sleep(1600)
  await p.screenshot({ path: `${OUT}/route-3-back.png` })
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no errors')
} finally { await b.close() }
