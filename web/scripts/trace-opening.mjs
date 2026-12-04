// Where the pack opening's time goes (developer, 2026-12-04: "the card reveal, and at the end where all the cards come
// up and get bigger, is laggy"). A visible window (real GPU; headless draws on the CPU and hides paint costs), effects
// Full (the default: the globe tour behind the cards). Rigs a pack of Commons and Rares (no walkouts), tears it, flips
// each card, then waits through the grow back to the big row. Reports frame times per step and, from a Chrome trace,
// what each step spent its time on, on every thread.
//   node scripts/trace-opening.mjs [label] [port]          NOTRACE=1 for frame times only, MUTE=1 with sound off
import puppeteer from 'puppeteer-core'
const LABEL = process.argv[2] || 'opening'
const PORT = process.argv[3] || '5173'
const TRACE = !process.env.NOTRACE
// RIG=high: Common, Common, Epic, Legendary, Mythic (glowing backs wait while the Commons flip, then Reveal all)
const HIGH = process.env.RIG === 'high'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: false, args: [`--window-size=${process.env.SIZE || '2560,1400'}`, '--window-position=0,0'], defaultViewport: null })
const errors = []
try {
  const p = await b.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'domcontentloaded' })
  await p.evaluate(async (mute) => {
    const g = await import('/src/game.ts')
    const home = { id: 'h', label: 'Denver', lat: 39.74, lon: -104.99 }
    localStorage.setItem('ptp-demo-v1', JSON.stringify({ ...g.newState(), opened: 1, hometown: home, here: home }))
    localStorage.setItem('ptp-effects', 'full')
    localStorage.setItem('ptp-muted', mute ? '1' : '0')
  }, !!process.env.MUTE)
  await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForSelector('.h-cta'); await sleep(6000)
  if (process.env.CSS) await p.addStyleTag({ content: process.env.CSS }) // experiments: CSS='...'
  // Warm-up: a first pack builds the GPU shaders and loads the globe's tiles, as a returning player's browser has
  const rig = () => p.evaluate((high) => {
    // Per card the roll asks for tier, which card, variant: Common, Rare, Common, Rare, Rare, all plain
    const q = high ? [0.9, 0.31, 0.99, 0.9, 0.42, 0.99, 0.05, 0.53, 0.99, 0.005, 0.64, 0.99, 0.0005, 0.75, 0.99]
      : [0.9, 0.31, 0.99, 0.2, 0.42, 0.99, 0.9, 0.55, 0.99, 0.2, 0.66, 0.99, 0.2, 0.77, 0.99]
    const orig = Math.random
    Math.random = () => (q.length ? q.shift() : orig())
    window.__restoreRandom = () => { Math.random = orig }
  }, HIGH)
  const done = () => p.evaluate(() => [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === 'Done')?.click())
  await rig(); await p.click('.h-cta'); await p.waitForSelector('.pack'); await p.evaluate(() => window.__restoreRandom())
  await sleep(1500); await p.keyboard.press('Enter'); await sleep(3500)
  await p.evaluate(() => [...document.querySelectorAll('button')].find((e) => e.textContent.trim().startsWith('Reveal all'))?.click()); await sleep(3000)
  await done(); await sleep(3000)

  await p.evaluate(() => {
    window.__frames = []; window.__step = 'start'; window.__marks = [['start', performance.now()]]
    let last = performance.now()
    const tick = (t) => { window.__frames.push([window.__step, t - last, t]); last = t; if (!window.__stop) requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
  })
  const step = (s) => p.evaluate((s) => { window.__step = s; window.__marks.push([s, performance.now()]) }, s)
  if (TRACE) await p.tracing.start({ categories: ['devtools.timeline', 'toplevel', 'disabled-by-default-devtools.timeline', 'cc', 'gpu', 'viz', 'benchmark'] })
  await p.evaluate(() => { window.__sync = performance.now(); console.timeStamp('ptp-sync') })
  await step('summon'); await rig(); await p.click('.h-cta'); await p.waitForSelector('.pack'); await p.evaluate(() => window.__restoreRandom())
  await sleep(1500)
  await step('tear+fan'); await p.keyboard.press('Enter'); await sleep(3200)
  for (let i = 0; i < (HIGH ? 2 : 5); i++) {
    await step(`flip${i}`); await p.evaluate((i) => document.querySelectorAll('.flip')[i]?.click(), i); await sleep(2400)
  }
  if (HIGH) { await step('revealAll'); await p.evaluate(() => [...document.querySelectorAll('button')].find((e) => e.textContent.trim().startsWith('Reveal all'))?.click()); await sleep(250) }
  // The last flip's 1.1 s pause, then the grow (0.75 s + stagger)
  await step('grow'); await sleep(2600)
  await step('end')
  const raw = TRACE ? JSON.parse(Buffer.from(await p.tracing.stop()).toString('utf8')) : null
  const [frames, marks, syncAt] = await p.evaluate(() => { window.__stop = true; return [window.__frames, window.__marks, window.__sync] })

  const steps = [...new Set(frames.map((f) => f[0]))].filter((s) => s !== 'start' && s !== 'end')
  const vp = await p.evaluate(() => `${innerWidth}x${innerHeight} @${devicePixelRatio}`)
  console.log(`== ${LABEL} (${vp})`)
  for (const s of steps) {
    const f = frames.filter((x) => x[0] === s).map((x) => x[1]), tot = f.reduce((a, x) => a + x, 0), so = [...f].sort((a, x) => a - x)
    console.log(`  ${s.padEnd(9)} fps ${(f.length / tot * 1000).toFixed(0).padStart(3)}  >33ms ${String(f.filter((x) => x > 33).length).padStart(3)}  >50ms ${String(f.filter((x) => x > 50).length).padStart(3)}  p95 ${so[Math.floor(f.length * 0.95)].toFixed(0).padStart(3)}ms  worst ${so.at(-1).toFixed(0)}ms`)
  }
  for (const [st, t0] of marks) {
    const long = frames.filter((x) => x[0] === st && x[1] > 50).map((x) => `${Math.round(x[2] - x[1] - t0)}+${Math.round(x[1])}ms`)
    if (long.length) console.log(`  ${st} long frames at (ms after the step began): ${long.join(', ')}`)
  }
  if (!TRACE) process.exit(0)
  // Time per step on each thread, by event name (top-level slices only on the main thread)
  const ev = raw.traceEvents ?? raw
  const sync = ev.find((e) => e.name === 'TimeStamp' && e.args?.data?.message === 'ptp-sync')
  const threads = new Map(ev.filter((e) => e.name === 'thread_name').map((e) => [`${e.pid}:${e.tid}`, e.args.name]))
  const at = (ms) => sync.ts + (ms - syncAt) * 1000
  const win = marks.map(([s, t], i) => [s, at(t), marks[i + 1] ? at(marks[i + 1][1]) : Infinity]).filter(([s]) => steps.includes(s))
  const MAIN = new Set(['Layout', 'UpdateLayoutTree', 'Paint', 'PrePaint', 'Layerize', 'Commit', 'FunctionCall', 'FireAnimationFrame', 'TimerFire', 'EventDispatch', 'RunMicrotasks', 'v8.callFunction', 'Decode Image', 'ImageDecodeTask', 'ParseHTML', 'HitTest', 'UpdateLayer', 'PaintImage', 'RasterTask', 'GPUTask', 'Animation'])
  for (const [s, from, to] of win) {
    const per = new Map()
    for (const e of ev) {
      if (e.ph !== 'X' || !e.dur || e.ts >= to || e.ts + e.dur <= from) continue
      const tn = threads.get(`${e.pid}:${e.tid}`) ?? '?'
      if (tn === 'CrRendererMain' && !MAIN.has(e.name)) continue
      if (/RunTask|ThreadController|Graphics\.Pipeline|ScheduledTasks|MessageLoop|PipelineReporter/.test(e.name)) continue
      const k = `${tn.replace(/Thread|Worker/g, '')}/${e.name}`
      per.set(k, (per.get(k) ?? 0) + Math.min(e.ts + e.dur, to) - Math.max(e.ts, from))
    }
    const secs = (Math.min(to, ev.at(-1).ts) - from) / 1e6
    console.log(`  ${s} (${secs.toFixed(1)}s): ${[...per].sort((a, x) => x[1] - a[1]).slice(0, 9).map(([n, d]) => `${n} ${(d / 1000).toFixed(0)}`).join(', ')}`)
  }
  // The three longest frames per step: everything on every thread inside each (main-thread script by function)
  for (const st of steps) {
    const fs = frames.filter((x) => x[0] === st).sort((x, y) => y[1] - x[1]).slice(0, 3)
    for (const [, d, t] of fs) {
      if (d < 20) continue
      const from = at(t - d), to = at(t), inFrame = new Map()
      for (const e of ev) {
        if (e.ph !== 'X' || !e.dur || e.ts + e.dur < from || e.ts > to) continue
        if (/RunTask|ThreadController|Graphics\.Pipeline|ScheduledTasks|MessageLoop|PipelineReporter|GpuChannel|CommandBuffer|GPUTask/.test(e.name)) continue
        const tn = (threads.get(`${e.pid}:${e.tid}`) ?? '?').replace(/Thread|Worker/g, '')
        const fn = e.name === 'FunctionCall' ? `(${e.args?.data?.functionName || '?'}@${(e.args?.data?.url || '').split('/').pop()?.split('?')[0]}:${e.args?.data?.lineNumber})` : ''
        const k = `${tn}/${e.name}${fn}`
        inFrame.set(k, (inFrame.get(k) ?? 0) + Math.min(e.ts + e.dur, to) - Math.max(e.ts, from))
      }
      console.log(`  ${st} frame ${d.toFixed(0)}ms: ${[...inFrame].sort((x, y) => y[1] - x[1]).slice(0, 10).map(([n, v]) => `${n} ${(v / 1000).toFixed(1)}`).join(', ')}`)
    }
  }
  // Layouts per step: total, and where the forced ones came from
  const mainEv = ev.filter((e) => e.ph === 'X' && e.name === 'Layout' && threads.get(`${e.pid}:${e.tid}`) === 'CrRendererMain')
  for (const [st, from, to] of win) {
    const ls = mainEv.filter((e) => e.ts >= from && e.ts < to), by = new Map()
    for (const e of ls) {
      const k = (e.args?.beginData?.stackTrace ?? []).slice(0, 3).map((f) => `${f.functionName || '(anon)'}@${(f.url || '').split('/').pop()?.split('?')[0]}:${f.lineNumber}`).join(' < ') || '(frame)'
      const v = by.get(k) ?? [0, 0]; by.set(k, [v[0] + 1, v[1] + e.dur])
    }
    console.log(`  ${st} layouts ${ls.length}, ${(ls.reduce((a, e) => a + e.dur, 0) / 1000).toFixed(0)}ms: ${[...by].sort((a, x) => x[1][1] - a[1][1]).slice(0, 4).map(([k, [n, d]]) => `x${n} ${(d / 1000).toFixed(0)}ms ${k}`).join(' | ')}`)
  }
  // Paints: which layers repaint most, by size (the number of Paint events and their total area per step)
  for (const [s, from, to] of win) {
    const paints = ev.filter((e) => e.name === 'Paint' && e.ts >= from && e.ts < to && threads.get(`${e.pid}:${e.tid}`) === 'CrRendererMain')
    const area = paints.reduce((a, e) => { const c = e.args?.data?.clip; return a + (c ? Math.abs((c[2] - c[0]) * (c[5] - c[1])) : 0) }, 0)
    console.log(`  ${s} paints ${paints.length}, ${(area / 1e6).toFixed(1)} Mpx`)
  }
} catch (e) { console.log('FAILED', String(e).slice(0, 300)) } finally { await b.close() }
if (errors.length) console.log(errors.join('\n'))
