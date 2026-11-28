// Screenshots of the pack opening at a desktop size: the sealed pack, the card row, a Legendary walkout and the card
// detail. For checking layout and sizes (developer, 2026-11-28: "all of these should be centered and larger").
//   node scripts/shot-desktop.mjs [width] [height] [outDir]
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const W = +(process.argv[2] || 1907), H = +(process.argv[3] || 904)
const OUT = process.argv[4] || `../minimap-previews/desktop-${W}x${H}`
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const rng = (seed) => { let a = seed; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  await page.setViewport({ width: W, height: H })
  await page.goto('http://localhost:5173/', { waitUntil: 'networkidle0' })
  await page.evaluate(() => localStorage.setItem('ptp-demo-v1', JSON.stringify({ packs: 3, nextRefill: null, owned: [], mints: {}, hometown: null, here: null, localDay: null, opened: 1 })))
  const seed = await page.evaluate(async (rngSrc) => {
    const rng = eval(rngSrc)
    const { loadPool } = await import('/src/data.ts')
    const g = await import('/src/game.ts')
    const pool = await loadPool()
    for (let s = 1; s < 50000; s++) if (g.openPack(pool, { ...g.newState(), opened: 1 }, rng(s)).pulls.at(-1).card.tier === 'Legendary') return s
    return 0
  }, rng.toString())
  await page.reload({ waitUntil: 'networkidle0' })
  await page.evaluate((seed, rngSrc) => { Math.random = eval(rngSrc)(seed) }, seed, rng.toString())
  const shot = async (name) => { await page.screenshot({ path: `${OUT}/${name}.png` }); console.log(`${OUT}/${name}.png`) }

  for (const h of await page.$$('button')) if ((await h.evaluate((e) => e.textContent)).includes('Open a pack')) { await h.click(); break }
  const pack = await page.waitForSelector('.pack')
  await sleep(2500)
  await shot('1-pack')
  await pack.click()
  await sleep(7000)
  await shot('2-cards')
  const special = (await page.$$('button.flip:not(.flipped)')).at(-1)
  if (special) {
    await special.click()
    await sleep(12000)
    await shot('3-walkout')
    await page.mouse.click(W / 2, 60)
    await sleep(1500)
  }
  const first = await page.$('button.flip.flipped')
  if (first) { await first.click(); await sleep(900); await shot('4-detail') }
  // Element sizes, for the record
  console.log(JSON.stringify(await page.evaluate(() => ({
    card: document.querySelector('button.flip')?.getBoundingClientRect().width,
    modalCard: document.querySelector('[role=dialog] .tcg, .rise .tcg')?.getBoundingClientRect().width,
  }))))
} finally {
  await browser.close()
}
