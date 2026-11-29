// Scripted playthrough of the demo in the installed Chrome (headless), with screenshots and console errors.
//   node scripts/playthrough.mjs [outDir]      (dev server must be running on http://localhost:5173)
import { mkdirSync } from 'node:fs'
import puppeteer from 'puppeteer-core'

const URL = 'http://localhost:5173/'
const OUT = process.argv[2] || '../minimap-previews/playthrough'
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
mkdirSync(OUT, { recursive: true })

const errors = []
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let n = 0
const shot = async (page, name) => {
  const file = `${OUT}/${String(++n).padStart(2, '0')}-${name}.png`
  await page.screenshot({ path: file })
  console.log('screenshot', file)
}
const clickText = async (page, text, selector = 'button') => {
  // Wait (up to 5 s) for a matching button a player could really click: shown, not faded out, and on top at its centre.
  // Buttons can be hidden for a moment on purpose (Done waits until the cards have grown back, 2026-11-28).
  for (let t = 0; t < 50; t++) {
    for (const h of await page.$$(selector)) {
      const ok = await h.evaluate((el, text) => {
        if (!(el.textContent ?? '').includes(text) || !el.getClientRects().length) return false
        const r = el.getBoundingClientRect()
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return !!top && (top === el || el.contains(top))
      }, text)
      if (ok) { await h.click(); return true }
    }
    await sleep(100)
  }
  await page.screenshot({ path: `${OUT}/FAILED-${text.replace(/\W+/g, '-')}.png` }).catch(() => {}) // what the page looked like
  throw new Error(`No ${selector} with text "${text}"`)
}

// Tear the pack open: a real drag across the top strip, or a tap
const tearPack = async (page, { swipe = false, shotName } = {}) => {
  const pack = await page.waitForSelector('.pack')
  await sleep(1300) // the pack flies in and lands first
  if (shotName) await shot(page, shotName)
  const b = await pack.boundingBox()
  if (swipe) {
    const y = b.y + b.height * 0.11
    await page.mouse.move(b.x + 4, y)
    await page.mouse.down()
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(b.x + (b.width * 0.5 * i) / 12, y)
      await sleep(25)
    }
    await shot(page, 'pack-tearing')
    for (let i = 13; i <= 24; i++) {
      await page.mouse.move(b.x + (b.width * i) / 24, y)
      await sleep(25)
    }
    await page.mouse.up()
    await sleep(250)
    await shot(page, 'pack-torn')
  } else {
    await pack.click()
  }
  await sleep(3500)
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--hide-scrollbars'] })
try {
  const page = await browser.newPage()
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`))
  page.on('response', (r) => { if (r.status() === 404) errors.push(`404: ${r.url()}`) })
  page.on('requestfailed', (r) => {
    // A map tile cancelled because the camera moved on is normal (MapLibre aborts tiles it no longer needs)
    if (r.failure()?.errorText === 'net::ERR_ABORTED' && /tiles\.openfreemap\.org|\/relief\//.test(r.url())) return
    errors.push(`request failed: ${r.url()} ${r.failure()?.errorText}`)
  })
  await page.setViewport({ width: 1280, height: 860 })

  await page.goto(URL, { waitUntil: 'networkidle0' })
  await page.evaluate(() => localStorage.clear())
  await page.reload({ waitUntil: 'networkidle0' })
  await page.waitForSelector('#hometown-search')
  await shot(page, 'hometown-picker')

  await page.type('#hometown-search', 'Halifax')
  await sleep(300)
  await shot(page, 'hometown-search')
  await page.click('[role="dialog"] ul button')
  await sleep(400)
  await shot(page, 'packs-ready')

  await clickText(page, 'Open a pack')
  await tearPack(page, { swipe: true, shotName: 'pack' })
  await shot(page, 'pack-face-down')

  // Nothing turns over by itself (developer, 2026-11-28): wait, check every card is still face down, then click each
  await sleep(2500)
  // Cards ignore clicks while they fly out of the pack; wait until they can be clicked
  await page.waitForFunction(() => [...document.querySelectorAll('button.flip')].every((el) => getComputedStyle(el).pointerEvents !== 'none'), { timeout: 15000 })
  await shot(page, 'cards-waiting')
  const turnedAlone = (await page.$$('button.flip.flipped')).length
  if (turnedAlone) errors.push(`${turnedAlone} card(s) turned over without a click`)
  const cards = await page.$$('button.flip')
  for (const c of await page.$$('button.flip:not(.flipped)')) {
    await c.click()
    await sleep(2800) // the charge-up before a special card
    // A Legendary or Mythic opens the walkout: let it play, then tap to go back
    const walkout = await page.$('[role="dialog"][aria-label$="reveal"]')
    if (walkout) {
      await sleep(3500)
      await shot(page, 'walkout')
      await walkout.click()
      await sleep(900)
    }
  }
  await shot(page, 'pack-revealed')

  await cards[cards.length - 1].click()
  await sleep(1200)
  await shot(page, 'card-detail')
  await page.keyboard.press('Escape')
  // With the globe tour the cards grow back into the big row about a second after the last one turns, which moves
  // the Done button: let that finish first (2026-11-28)
  await sleep(2200)
  await clickText(page, 'Done')

  // Open a few more packs quickly to fill the collection
  for (let k = 0; k < 6; k++) {
    await clickText(page, 'demo: add one')
    await clickText(page, 'Open a pack')
    await tearPack(page)
    await sleep(500)
    await clickText(page, 'Reveal all').catch(() => {}) // not there when every card flipped itself
    await sleep(900)
    await clickText(page, 'Done')
    await sleep(200)
  }
  await shot(page, 'packs-after')

  // Today's local pack (near the hometown), then pretend to travel and open another. Map-first layout (2026-11-29): the
  // local pack opens from its panel at the dock's right end
  await page.waitForSelector('.a-dock', { timeout: 10000 })
  await sleep(600)
  await clickText(page, 'Local pack')
  await clickText(page, 'Open local pack')
  await tearPack(page)
  await sleep(500)
  await clickText(page, 'Reveal all').catch(() => {}) // not there when every card flipped itself
  await sleep(1800)
  await shot(page, 'local-pack')
  await clickText(page, 'Done')
  await sleep(300)
  await clickText(page, 'Local pack')
  await shot(page, 'local-used')
  await clickText(page, "Demo: I'm somewhere else")
  await page.type('#hometown-search', 'Toronto')
  await sleep(300)
  await page.click('[role="dialog"] ul button')
  if (!(await page.$('.a-local-panel'))) await clickText(page, 'Local pack') // the panel stays open behind the town picker
  await clickText(page, 'Demo: new local pack now')
  await clickText(page, 'Open local pack')
  await tearPack(page)
  await sleep(500)
  await clickText(page, 'Reveal all').catch(() => {}) // not there when every card flipped itself
  await sleep(1500)
  await clickText(page, 'Done')

  // The collection opens over the map from the dock's Atlas button
  await clickText(page, 'Atlas')
  await sleep(1500)
  await shot(page, 'collection')
  await clickText(page, 'Local', '.a-chips button')
  await sleep(1200)
  await shot(page, 'collection-local')
  await clickText(page, 'Local', '.a-chips button')

  // The map is always there: close the collection and look at it
  await page.keyboard.press('Escape')
  await clickText(page, '', 'button[aria-label="Close"]').catch(() => {})
  await sleep(4000)
  await shot(page, 'map')

  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  // Switching to a phone viewport reloads the page: wait until the card pool has loaded again
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.includes('Open a pack')), { timeout: 30000 })
  await clickText(page, 'demo: add one')
  await clickText(page, 'Open a pack')
    await tearPack(page)
  await sleep(600)
  await clickText(page, 'Reveal all').catch(() => {}) // not there when every card flipped itself
  await sleep(1800)
  await shot(page, 'phone-pack')
  await clickText(page, 'Done')
  await clickText(page, 'Atlas')
  await sleep(1200)
  await shot(page, 'phone-collection')
} finally {
  await browser.close()
}
console.log(errors.length ? `\n${errors.length} errors:\n${[...new Set(errors)].join('\n')}` : '\nNo console or page errors.')
