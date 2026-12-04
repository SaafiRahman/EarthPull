// Redesign (2026-12-03): the full pages beside the rail. Seeds a demo collection of ~300 cards (60 packs), then
// screenshots the Atlas (Scroll, a region, Pages), a card opened from it, and Profile, on desktop and on a phone.
// Checks the globe is hidden under the pages and back on the map.
//   node scripts/check-pages.mjs [outDir]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
const OUT = process.argv[2] || '../minimap-previews/redesign/pages'
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const errors = []
const globe = (p) => p.evaluate(() => getComputedStyle(document.querySelector('.world-map')).visibility)
try {
  for (const [name, vp] of [['wide', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
    const p = await b.newPage(); await p.setViewport(vp)
    p.on('pageerror', (e) => errors.push(`${name}: ${e}`))
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`${name}: ${m.text()}`) })
    await p.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
    await p.evaluate(async () => {
      const g = await import('/src/game.ts'), d = await import('/src/data.ts')
      const pool = await d.loadPool()
      const home = { id: 'h', label: 'Denver', lat: 39.74, lon: -104.99 }
      let s = { ...g.newState(), opened: 1, hometown: home, here: home }
      let seed = 7; const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
      for (let i = 0; i < 60; i++) s = g.openPack(pool, { ...s, packs: 3 }, rand).state
      localStorage.setItem('ptp-demo-v1', JSON.stringify(s))
    })
    await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('.h-cta'); await sleep(2500)
    const rail = (t) => p.evaluate((t) => [...document.querySelectorAll('.h-rail-item')].find((b) => b.textContent.includes(t)).click(), t)
    await rail('Atlas'); await sleep(2200)
    console.log(name, 'globe under the Atlas:', await globe(p))
    await p.screenshot({ path: `${OUT}/${name}-1-atlas.png` })
    if (name === 'wide') {
      await p.evaluate(() => [...document.querySelectorAll('.at-region')][0]?.click() ?? document.querySelectorAll('.at-country')[1]?.click()); await sleep(300)
      await p.evaluate(() => document.querySelectorAll('.at-country')[1]?.click()); await sleep(1500)
      await p.evaluate(() => [...document.querySelectorAll('.at-region')][0]?.click()); await sleep(1500)
      await p.screenshot({ path: `${OUT}/${name}-2-region.png` })
      await p.evaluate(() => [...document.querySelectorAll('.at-seg button')][1].click()); await sleep(1600)
      await p.screenshot({ path: `${OUT}/${name}-3-pages.png` })
      await p.evaluate(() => [...document.querySelectorAll('.at-seg button')][0].click()); await sleep(1200)
    } else {
      await p.evaluate(() => document.querySelector('.at-where-btn').click()); await sleep(800)
      await p.screenshot({ path: `${OUT}/${name}-2-contents.png` })
      await p.evaluate(() => document.querySelector('.at-where-done').click()); await sleep(800)
    }
    await p.evaluate(() => document.querySelector('.at-cell')?.click()); await sleep(1500)
    await p.screenshot({ path: `${OUT}/${name}-4-card.png` })
    await p.keyboard.press('Escape'); await sleep(600)
    await rail('Profile'); await sleep(1500)
    await p.screenshot({ path: `${OUT}/${name}-5-profile.png` })
    await rail('Map'); await sleep(1500)
    console.log(name, 'globe back on the map:', await globe(p))
    await p.close()
  }
} catch (e) { console.log('FAILED', String(e).slice(0, 300)) } finally { await b.close() }
console.log(errors.length ? errors.join('\n') : 'no errors')
