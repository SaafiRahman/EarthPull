// Redesign stage 1 (2026-12-03): a free pack and the local pack still open from the new panels.
import puppeteer from 'puppeteer-core'
const OUT = process.argv[2] || '../minimap-previews/redesign/hud'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const errors = []
try {
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 })
  p.on('pageerror', (e) => errors.push(String(e)))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await p.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
  await p.evaluate(async () => {
    const g = await import('/src/game.ts')
    const home = { id: 'h', label: 'Denver', lat: 39.74, lon: -104.99 }
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...g.newState(), opened: 1, hometown: home, here: home }))
    localStorage.setItem('ptp-effects', 'off')
  })
  await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('.h-cta'); await sleep(3000)
  for (const [sel, name] of [['.h-cta', 'free'], ['.h-local-go', 'local']]) {
    await p.click(sel); await sleep(1200)
    await p.screenshot({ path: `${OUT}/6-open-${name}.png` })
    const ok = await p.evaluate(() => !!document.querySelector('.atlas-stage.is-open'))
    console.log(name, 'pack screen open:', ok)
    if (await p.$('.pack')) { await sleep(600); await p.screenshot({ path: `${OUT}/6-pack-${name}.png` }); await p.keyboard.press('Enter'); await sleep(3000) }
    await p.evaluate(() => { const d = [...document.querySelectorAll('button')].find((x) => /^(Reveal all)$/.test(x.textContent.trim())); d?.click() }); await sleep(4000)
    await p.screenshot({ path: `${OUT}/6-revealed-${name}.png` })
    await p.evaluate(() => { const d = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Done'); d?.click() }); await sleep(1500)
    console.log(name, 'back on the map:', await p.evaluate(() => !!document.querySelector('.h-rail')))
  }
  await p.screenshot({ path: `${OUT}/7-after.png` })
} catch (e) { console.log('FAILED', String(e).slice(0, 200)) } finally { await b.close() }
console.log(errors.length ? errors.join('\n') : 'no errors')
