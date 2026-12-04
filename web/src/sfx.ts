// Sound effects made in the browser with the Web Audio API: no sound files to license or download. Each effect is a
// few oscillators or a burst of filtered noise, or a plinkfx recipe (CC0 sound definitions, rendered here into a
// buffer on first use). The audio context starts on the first user gesture (browsers block sound before that).
// Muting is remembered in this browser.
//
// The sound system (sound pass, 2026-12-04; listen to every sound on the /#sounds dev page):
// - Palette: C major. Paper and card textures for cards, a warm bell for rewards and reveals, coins for Stamps.
// - Loudness rises with what the sound means: taps (quietest) < toggles and menus < confirmations < rewards < the
//   pack opening's big moments. Nothing plays on page load, and everything goes through one master gain and mute.
// - Bells and chimes share a light reverb so they sit in one room instead of sounding like bare beeps.
import { render, type Sound } from 'plinkfx/core'
import {
  cancel, cardDeal, cardFlip, cardPlace, cardShuffle, clickSoft, coin, coinBag, coinDouble, error as errorSnd,
  kaChing, maximize, menuClose, menuOpen, minimize, notify as notifySnd, popDown, questNew, star as starSnd,
  success as successSnd, swipe, toggleOff, toggleOn,
} from 'plinkfx/sounds'
import type { Tier } from './data'

const MUTE_KEY = 'ptp-muted'
type Out = { ctx: BaseAudioContext; out: AudioNode; wet: AudioNode }
let live: (Out & { ctx: AudioContext }) | null = null
let offline: Out | null = null // set while the /#sounds page renders a sound to measure it
let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false } })()
const listeners = new Set<(m: boolean) => void>()

/** The master gain, and a send to a short room reverb (a decaying noise impulse) for bells and chimes. */
function chain(ctx: BaseAudioContext): { out: GainNode; wet: GainNode } {
  const out = ctx.createGain(), wet = ctx.createGain(), verb = ctx.createConvolver()
  out.gain.value = 0.55
  const len = Math.floor(ctx.sampleRate * 1.4), ir = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch)
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2)
  }
  verb.buffer = ir
  wet.gain.value = 0.22
  wet.connect(verb).connect(out)
  out.connect(ctx.destination)
  return { out, wet }
}

function audio(): Out | null {
  if (offline) return offline
  if (muted) return null
  if (!live) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    const ctx = new AC()
    live = { ctx, ...chain(ctx) }
  }
  if (live.ctx.state === 'suspended') void live.ctx.resume()
  return live
}

export const isMuted = () => muted
export function setMuted(m: boolean) {
  if (m) sfx.toggle(false) // heard before the sound goes off
  muted = m
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0') } catch { /* not saved */ }
  listeners.forEach((f) => f(m))
  if (!m) sfx.toggle(true)
}
export function onMuteChange(f: (m: boolean) => void) { listeners.add(f); return () => { listeners.delete(f) } }

/** Render one sound into a buffer to measure or save it (the /#sounds page). Plays nothing. */
export async function renderSound(play: () => void, seconds = 3, sampleRate = 44100): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate)
  offline = { ctx, ...chain(ctx) }
  try { play() } finally { offline = null }
  return ctx.startRendering()
}

let noiseBuf: AudioBuffer | null = null
function noise(c: BaseAudioContext): AudioBufferSourceNode {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 1.5, c.sampleRate)
    const d = noiseBuf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  const src = c.createBufferSource()
  src.buffer = noiseBuf
  return src
}

// ── plinkfx recipes: four takes of each, a different take each time so repeats don't sound copied ──
// Rendering costs 2-15 ms a take on the main thread, so it happens ahead of time, one take per idle moment from page
// load (pack sounds first), never during an animation frame. Rendered at 44.1 kHz; the browser resamples on playback.
// A sound played before its takes are ready renders one take on the spot.
const TAKES = 4, RATE = 44100
const rendered = new Map<Sound, AudioBuffer[]>()
const lastAt = new Map<Sound, number>()
function take(s: Sound, v: number) {
  const list = rendered.get(s) ?? []
  if (!list[v]) {
    const data = render(s, { sampleRate: RATE, seed: v })
    const b = new AudioBuffer({ length: Math.max(1, data.length), sampleRate: RATE, numberOfChannels: 1 })
    b.getChannelData(0).set(data)
    list[v] = b
    rendered.set(s, list)
  }
  return list[v]
}
if (typeof window !== 'undefined' && typeof AudioBuffer !== 'undefined') {
  const order = [cardFlip, cardDeal, cardPlace, cardShuffle, maximize, minimize, coin, clickSoft, swipe, toggleOn, toggleOff,
    menuOpen, menuClose, cardDeal, coinDouble, coinBag, kaChing, errorSnd, successSnd, starSnd, popDown, cancel, questNew, notifySnd]
  const jobs = [...new Set(order)].flatMap((s) => Array.from({ length: TAKES }, (_, v) => [s, v] as const))
  type Idle = (f: (d: { timeRemaining: () => number }) => void, o?: { timeout: number }) => void
  const idle: Idle = (window as unknown as { requestIdleCallback?: Idle }).requestIdleCallback ?? ((f) => setTimeout(() => f({ timeRemaining: () => 50 }), 200))
  const step = (d: { timeRemaining: () => number }) => {
    while (jobs.length && d.timeRemaining() > 12) { const [s, v] = jobs.shift()!; take(s, v) }
    if (jobs.length) idle(step)
  }
  idle(step)
}
/** Play a plinkfx recipe at `vol` (0-1 before the master), `rate` (pitch), after `at` seconds, with some reverb `verb`. */
function rec(s: Sound, vol: number, { rate = 1, at = 0, verb = 0 }: { rate?: number; at?: number; verb?: number } = {}) {
  const a = audio(); if (!a) return
  const t = a.ctx.currentTime + at
  if (!offline && Math.abs(t - (lastAt.get(s) ?? -9)) < 0.03) return // two taps in one frame make one sound
  lastAt.set(s, t)
  const ready = (rendered.get(s) ?? []).filter(Boolean)
  const src = a.ctx.createBufferSource(), g = a.ctx.createGain()
  src.buffer = ready.length ? ready[Math.floor(Math.random() * ready.length)] : take(s, 0)
  src.playbackRate.value = rate
  g.gain.value = vol
  src.connect(g).connect(a.out)
  if (verb) { const w = a.ctx.createGain(); w.gain.value = verb; g.connect(w).connect(a.wet) }
  src.start(t)
}

/** A burst of band-passed noise whose pitch sweeps from `f0` to `f1`. */
function sweep(f0: number, f1: number, dur: number, vol: number, q = 1.2, at = 0) {
  const a = audio(); if (!a) return
  const t = a.ctx.currentTime + at
  const src = noise(a.ctx), bp = a.ctx.createBiquadFilter(), g = a.ctx.createGain()
  bp.type = 'bandpass'; bp.Q.value = q
  bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + dur)
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(bp).connect(g).connect(a.out)
  src.start(t, Math.random()); src.stop(t + dur + 0.05)
}

/**
 * A bell-like note (redone 2026-12-04: the old one was a bare sine and its octave, "beepy"). A soft mallet strike, the
 * fundamental, its octave, a quieter out-of-tune partial (2.76x, what makes a real bell or glockenspiel ring rather than
 * beep) that dies away first, and a little reverb.
 */
function bell(freq: number, at: number, dur: number, vol: number, type: OscillatorType = 'sine') {
  const a = audio(); if (!a) return
  const t = a.ctx.currentTime + at
  const g = a.ctx.createGain(), send = a.ctx.createGain()
  g.gain.value = 1; send.gain.value = 0.9
  g.connect(a.out); g.connect(send).connect(a.wet)
  for (const [mult, v, d] of [[1, vol, dur], [2, vol * 0.3, dur * 0.8], [2.76, vol * 0.14, dur * 0.35], [5.4, vol * 0.05, dur * 0.18]] as const) {
    const o = a.ctx.createOscillator(), e = a.ctx.createGain()
    o.type = mult === 1 ? type : 'sine'; o.frequency.value = freq * mult
    o.detune.value = (Math.random() - 0.5) * 6 // a hair apart, like a real instrument
    e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(v, t + 0.006); e.gain.exponentialRampToValueAtTime(0.0001, t + d)
    o.connect(e).connect(g)
    o.start(t); o.stop(t + d + 0.05)
  }
  // The strike: a few milliseconds of noise tuned to the note
  const src = noise(a.ctx), bp = a.ctx.createBiquadFilter(), e = a.ctx.createGain()
  bp.type = 'bandpass'; bp.frequency.value = Math.min(9000, freq * 4); bp.Q.value = 2
  e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(vol * 0.5, t + 0.002); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.03)
  src.connect(bp).connect(e).connect(g)
  src.start(t, Math.random()); src.stop(t + 0.05)
}

/** A short low thump (the pack landing, the burst). */
function thump(f0: number, f1: number, dur: number, vol: number, at = 0) {
  const a = audio(); if (!a) return
  const t = a.ctx.currentTime + at
  const o = a.ctx.createOscillator(), g = a.ctx.createGain()
  o.type = 'sine'
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur)
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(a.out)
  o.start(t); o.stop(t + dur + 0.05)
}

// Rising hum while the pack is being torn: two detuned saws through a low-pass filter that opens with progress
let hum: { oscs: OscillatorNode[]; filter: BiquadFilterNode; gain: GainNode } | null = null

const TIERS: Tier[] = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic']

export const sfx = {
  /** Unlock audio on the first tap so later sounds play on time. */
  unlock() { audio() },

  // ── Everywhere (quiet: heard all the time) ──
  /** Any button press: a soft, rounded click. Played for every button by `installTaps`. */
  tap() { rec(clickSoft, 0.17) },
  /** A switch, a filter chip or a menu option turned on or off. */
  toggle(on: boolean) { rec(on ? toggleOn : toggleOff, 0.26) },
  /** A menu or panel opening or closing (filters, notifications, the country list). */
  menu(open: boolean) { rec(open ? menuOpen : menuClose, 0.26) },
  /** Moving between the main sections (map, Atlas, packs, market, profile): a quick airy swipe. */
  page() { rec(swipe, 0.24) },
  /** The card view opening (a card dealt onto the table) and closing. */
  cardOpen() { rec(cardDeal, 0.36) },
  cardClose() { rec(minimize, 0.3) },
  /** Something went wrong (a failed sale, a name taken): two low, soft buzzes. Not an alarm. */
  error() { rec(errorSnd, 0.5) },
  /** Something was saved (a username, a hometown): a clean rising check-mark chime. */
  success() { rec(successSnd, 0.6, { verb: 0.5 }) },
  /** Starring a card (a sparkle), or taking the star off. */
  star(on: boolean) { if (on) rec(starSnd, 0.45, { verb: 0.4 }); else rec(popDown, 0.26) },

  // ── Stamps and the market ──
  /** Spending Stamps: a pack, the premium pack, a card from the market. */
  buy() { rec(kaChing, 0.62, { verb: 0.3 }) },
  /** Stamps coming in: one coin for a little, a double for more, a handful for a big sale. */
  coins(amount = 1) { rec(amount >= 100 ? coinBag : amount >= 25 ? coinDouble : coin, 0.42, { verb: 0.35 }) },
  /** A card put up for sale: laid down on the table. */
  listed() { rec(cardPlace, 0.38); bell(784, 0.08, 0.5, 0.07) },
  /** A listing taken down. */
  unlisted() { rec(cancel, 0.4) },
  /** A daily quest finished and ready to claim (heard once, when it happens). */
  questReady() { rec(questNew, 0.55, { verb: 0.4 }) },
  /** A quest's reward claimed. */
  claim(amount = 20) { this.coins(amount); bell(1047, 0.12, 0.7, 0.05); bell(1319, 0.2, 0.8, 0.05) },
  /** A notification arriving (one of your cards sold on the market). */
  notify() { rec(notifySnd, 0.65, { verb: 0.4 }) },

  // ── The pack opening ──
  /** Start or update the build-up hum; `p` is tear progress, 0 to 1. */
  hum(p: number) {
    const a = audio(); if (!a) return
    const t = a.ctx.currentTime
    if (!hum) {
      const filter = a.ctx.createBiquadFilter(), gain = a.ctx.createGain()
      filter.type = 'lowpass'; filter.Q.value = 4
      gain.gain.setValueAtTime(0.0001, t)
      const oscs = [0, 7].map((detune) => {
        const o = a.ctx.createOscillator()
        o.type = 'sawtooth'; o.detune.value = detune
        o.connect(filter); o.start(t)
        return o
      })
      filter.connect(gain).connect(a.out)
      hum = { oscs, filter, gain }
    }
    hum.oscs.forEach((o) => o.frequency.setTargetAtTime(70 + p * 150, t, 0.05))
    hum.filter.frequency.setTargetAtTime(300 + p * 2200, t, 0.05)
    hum.gain.gain.setTargetAtTime(0.025 + p * 0.06, t, 0.05)
  },
  /** Fade the hum out (tear finished or let go). */
  humStop() {
    if (!hum || !live) return
    const h = hum, t = live.ctx.currentTime
    hum = null
    h.gain.gain.setTargetAtTime(0.0001, t, 0.04)
    h.oscs.forEach((o) => o.stop(t + 0.3))
  },
  /** Charge-up before a special card turns over: a rising whine with a fast tremolo and a rising hiss, `dur` seconds. */
  charge(dur: number, tier: Tier) {
    const a = audio(); if (!a) return
    const t = a.ctx.currentTime
    const base = tier === 'Epic' ? 220 : tier === 'Legendary' ? 130 : 110
    const o = a.ctx.createOscillator(), trem = a.ctx.createOscillator(), tremGain = a.ctx.createGain()
    const filter = a.ctx.createBiquadFilter(), g = a.ctx.createGain()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(base, t); o.frequency.exponentialRampToValueAtTime(base * 4.5, t + dur)
    filter.type = 'lowpass'; filter.Q.value = 6
    filter.frequency.setValueAtTime(400, t); filter.frequency.exponentialRampToValueAtTime(4000, t + dur)
    // Tremolo that speeds up: the "about to burst" flutter
    trem.frequency.setValueAtTime(5, t); trem.frequency.exponentialRampToValueAtTime(28, t + dur)
    tremGain.gain.value = 0.03
    trem.connect(tremGain).connect(g.gain)
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + dur * 0.9); g.gain.linearRampToValueAtTime(0.0001, t + dur)
    o.connect(filter).connect(g).connect(a.out)
    o.start(t); trem.start(t); o.stop(t + dur + 0.05); trem.stop(t + dur + 0.05)
    sweep(500, 5000, dur, 0.08, 1.5)
    if (tier !== 'Epic') thump(60, 45, dur, 0.15) // a low swell under the bigger tiers
  },
  /** Fake-out: the pack's glow upgrades a tier mid-tear. A quick rising run of bright notes. */
  upgrade() { [784, 988, 1175, 1568, 1976].forEach((f, i) => bell(f, i * 0.045, 0.5, 0.1)) },
  /** Low rumble under the Legendary walkout. */
  rumble(dur = 2.4) { sweep(160, 60, dur, 0.22, 0.6); thump(70, 40, dur, 0.18) },
  /** One step of the walkout's build-up (country, region, kind): each a little higher. */
  sting(step: number) { const f = [392, 494, 587][step] ?? 659; bell(f, 0, 0.9, 0.13); bell(f / 2, 0, 0.9, 0.08, 'triangle') },
  /** The walkout's big reveal: a deep boom under a bright shimmer. */
  boom() { thump(120, 30, 0.8, 0.6); sweep(7000, 2000, 0.6, 0.18, 0.5); sweep(300, 120, 0.5, 0.2, 0.7) },
  /** Epic reveal: a shockwave whoosh. */
  shock() { sweep(600, 2400, 0.25, 0.22, 1); thump(220, 80, 0.25, 0.3) },
  /** The pack landing in the middle of the screen. */
  land() { thump(150, 55, 0.22, 0.4); sweep(900, 300, 0.12, 0.08, 1) },
  /** The burst after the squeeze: a deep thump under a bright crack. */
  pop() { thump(180, 40, 0.4, 0.55); sweep(5000, 1500, 0.18, 0.25, 0.7) },
  /** A card snapping into its place in the row (redone 2026-12-04: a card laid down, each a step higher). */
  tick(i = 0) { rec(cardPlace, 0.4, { rate: 1 + i * 0.06 }) },
  /** Foil crinkle while the finger drags across the pack. */
  crinkle() { sweep(3500 + Math.random() * 2500, 2500, 0.06, 0.08, 3) },
  /** The pack tearing open: a rough rip, then the strip flying off. */
  rip() {
    for (let i = 0; i < 7; i++) sweep(2800 - i * 200 + Math.random() * 600, 900, 0.07, 0.3, 1.5, i * 0.028)
    sweep(1200, 300, 0.35, 0.18, 0.8, 0.18)
  },
  /** Cards sliding out of the pack (redone 2026-12-04: a dealt card's swish, under the old air). */
  slide(i = 0) { rec(cardDeal, 0.42, { at: i * 0.09 }); sweep(1400, 700, 0.16, 0.06, 1, i * 0.09) },
  /** A place landing on the globe as an ink stamp (Expedition): a dull thud and a paper slap, deeper for rarer cards. */
  stamp(tier: Tier) {
    const r = TIERS.indexOf(tier)
    thump(170 - r * 18, 45, 0.2 + r * 0.05, 0.42); sweep(2600, 700, 0.07, 0.1, 2)
    if (r >= 1) bell([660, 784, 880, 988, 1175][r], 0.06, 0.7, 0.05)
  },
  /** Stars coming out over the map (Epic): a run of soft high chimes. */
  twinkle() { [1568, 2093, 1760, 2349, 1976].forEach((f, i) => bell(f, i * 0.09, 0.8, 0.035)) },
  /** Gold leaf scattering (Legendary) or holo glass breaking (Mythic) as the card turns. */
  shatter(mythic: boolean) {
    sweep(9000, 3000, 0.35, 0.16, 3)
    ;(mythic ? [1319, 1568, 1976, 2637] : [1047, 1319, 1568]).forEach((f, i) => bell(f, 0.03 + i * 0.05, 0.9, 0.05))
  },
  /** A card turning over (redone 2026-12-04: a papery snap, with a little air). */
  flip() { rec(cardFlip, 0.42); sweep(2400, 1100, 0.1, 0.06, 2) },
  /** The chime after a flip, rising with rarity. */
  reveal(tier: Tier) {
    const notes: Record<Tier, number[]> = {
      Common: [523], Rare: [587, 880], Epic: [523, 659, 988],
      Legendary: [392, 523, 659, 784, 1047], Mythic: [392, 494, 587, 784, 988, 1175, 1568],
    }
    const n = notes[tier]
    n.forEach((f, i) => bell(f, i * (tier === 'Mythic' ? 0.11 : 0.08), tier === 'Common' ? 0.35 : 1.1, tier === 'Common' ? 0.13 : 0.14))
  },
  /** Reveal all: the rest of the cards turn at once, a quick riffle. */
  shuffle() { rec(cardShuffle, 0.42) },
  /** The pack's cards growing back into the big row, or shrinking down for the route view. */
  whoosh(grow: boolean) { rec(grow ? maximize : minimize, 0.3) },
  /** The "New +N Stamps" tag popping onto a card new to the collection. */
  fresh() { rec(coin, 0.3, { verb: 0.3, rate: 1.12 }) },
}

/**
 * The tap for every button in the app: one listener for the whole page. A button with its own sound sets
 * `data-sfx="own"` (or sits inside one that does), and disabled buttons stay silent.
 */
export function installTaps() {
  const onClick = (e: MouseEvent) => {
    const el = (e.target as Element | null)?.closest?.('button, [role="button"], [role="menuitemcheckbox"], [role="radio"], [role="switch"], summary, a[href]')
    if (!el || el.closest('[data-sfx="own"]') || (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return
    sfx.tap()
  }
  document.addEventListener('click', onClick, true)
  return () => document.removeEventListener('click', onClick, true)
}
