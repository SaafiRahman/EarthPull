// Redesign (2026-12-03): the pack opening's effects in the new style. Rigs one demo pack to hold one card of each
// rarity (by queueing Math.random for the roll), then flips them in order and screenshots the Rare's survey ping, the
// face-down backs, the Epic burst and the Legendary and Mythic walkouts.
//   node scripts/check-opening.mjs [outDir] [effects: off|light|full]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'
const OUT = process.argv[2] || '../minimap-previews/redesign/opening'
const FX = process.argv[3] || 'off'
mkdirSync(OUT, { recursive: true })
const SLOW = FX === 'full' ? 2 : 1 // the globe tour flies to each place first
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * SLOW))
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const errors = []
try {
  const p = await b.newPage(); await p.setViewport({ width: 1440, height: 900 })
  p.on('pageerror', (e) => errors.push(String(e)))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await p.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded' })
  await p.evaluate(async (fx) => {
    const g = await import('/src/game.ts')
    const home = { id: 'h', label: 'Denver', lat: 39.74, lon: -104.99 }
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...g.newState(), opened: 1, hometown: home, here: home }))
    localStorage.setItem('ptp-effects', fx)
  }, FX)
  await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('.h-cta'); await sleep(3000)
  // Per card the roll asks for: tier, which card, variant. Common, Rare, Epic, Legendary, Mythic; Epic comes out Starlight.
  await p.evaluate(() => {
    const q = [0.9, 0.31, 0.99, 0.2, 0.42, 0.99, 0.05, 0.53, 0.0035, 0.005, 0.64, 0.99, 0.0005, 0.75, 0.99]
    const orig = Math.random
    Math.random = () => (q.length ? q.shift() : orig())
    window.__restoreRandom = () => { Math.random = orig }
  })
  await p.click('.h-cta'); await p.waitForSelector('.pack'); await p.evaluate(() => window.__restoreRandom()); await sleep(800)
  await p.keyboard.press('Enter'); await sleep(3500)
  await p.screenshot({ path: `${OUT}/1-backs.png` })
  // The first tap skips to the end of the walkout, the next one closes it
  const closeWalkout = async () => { for (let k = 0; k < 4 && (await p.$('[role=dialog]')); k++) { await p.mouse.click(720, 880); await sleep(900) } }
  const flip = (i) => p.evaluate((i) => document.querySelectorAll('.flip')[i]?.click(), i)
  await flip(0); await sleep(1200)
  await flip(1); await sleep(250); await p.screenshot({ path: `${OUT}/2-rare-ping.png` }); await sleep(1200)
  await p.screenshot({ path: `${OUT}/2b-rare-landed.png` })
  await flip(2); await sleep(1500); await p.screenshot({ path: `${OUT}/3-epic-charge.png` }); await sleep(2500)
  await p.screenshot({ path: `${OUT}/4-epic-done.png` })
  await flip(3); await sleep(3500); await p.screenshot({ path: `${OUT}/5-legendary-walkout.png` }); await sleep(3000)
  await p.screenshot({ path: `${OUT}/6-legendary-result.png` })
  await closeWalkout()
  await p.screenshot({ path: `${OUT}/6b-after-legendary.png` })
  await flip(4); await sleep(4000); await p.screenshot({ path: `${OUT}/7-mythic-walkout.png` }); await sleep(4000)
  await p.screenshot({ path: `${OUT}/8-mythic-result.png` })
  await closeWalkout(); await sleep(2500)
  await p.screenshot({ path: `${OUT}/9-all.png` })
} catch (e) { console.log('FAILED', String(e).slice(0, 300)) } finally { await b.close() }
console.log(errors.length ? errors.join('\n') : 'no errors')
