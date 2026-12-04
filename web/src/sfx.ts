// Sound effects made in the browser with the Web Audio API: no sound files to license or download. Each effect is a
// few oscillators or a burst of filtered noise. The audio context starts on the first user gesture (browsers block
// sound before that). Muting is remembered in this browser.
import type { Tier } from './data'

const MUTE_KEY = 'ptp-muted'
let ctx: AudioContext | null = null
let master: GainNode | null = null
let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false } })()
const listeners = new Set<(m: boolean) => void>()

function audio(): { ctx: AudioContext; out: GainNode } | null {
  if (muted) return null
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    ctx = new AC()
    master = ctx.createGain()
    master.gain.value = 0.55
    master.connect(ctx.destination)
  }
  if (ctx.state === 'suspended') void ctx.resume()
  return { ctx, out: master! }
}

export const isMuted = () => muted
export function setMuted(m: boolean) {
  muted = m
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0') } catch { /* not saved */ }
  listeners.forEach((f) => f(m))
}
export function onMuteChange(f: (m: boolean) => void) { listeners.add(f); return () => { listeners.delete(f) } }

let noiseBuf: AudioBuffer | null = null
function noise(c: AudioContext): AudioBufferSourceNode {
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 1.5, c.sampleRate)
    const d = noiseBuf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  const src = c.createBufferSource()
  src.buffer = noiseBuf
  return src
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

/** A bell-like note: a sine with a quieter octave above, quick attack, long fade. */
function bell(freq: number, at: number, dur: number, vol: number, type: OscillatorType = 'sine') {
  const a = audio(); if (!a) return
  const t = a.ctx.currentTime + at
  for (const [mult, v] of [[1, vol], [2, vol * 0.35], [3.01, vol * 0.12]] as const) {
    const o = a.ctx.createOscillator(), g = a.ctx.createGain()
    o.type = type; o.frequency.value = freq * mult
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(a.out)
    o.start(t); o.stop(t + dur + 0.05)
  }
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
// Safety net: the hum fades out on its own once nothing has updated it for a moment, so a missed humStop can't leave
// it droning (2026-12-04)
let humIdle = 0

export const sfx = {
  /** Unlock audio on the first tap so later sounds play on time. */
  unlock() { audio() },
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
    clearTimeout(humIdle)
    humIdle = window.setTimeout(() => sfx.humStop(), 700)
  },
  /** Fade the hum out (tear finished or let go). */
  humStop() {
    clearTimeout(humIdle)
    if (!hum || !ctx) return
    const h = hum, t = ctx.currentTime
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
  /** A card snapping into its place in the row. */
  tick(i = 0) { thump(900 + i * 60, 500, 0.06, 0.18); sweep(6000, 3000, 0.03, 0.08, 2) },
  /** Foil crinkle while the finger drags across the pack. */
  crinkle() { sweep(3500 + Math.random() * 2500, 2500, 0.06, 0.08, 3) },
  /** The pack tearing open: a rough rip, then the strip flying off. */
  rip() {
    for (let i = 0; i < 7; i++) sweep(2800 - i * 200 + Math.random() * 600, 900, 0.07, 0.3, 1.5, i * 0.028)
    sweep(1200, 300, 0.35, 0.18, 0.8, 0.18)
  },
  /** Cards sliding out of the pack. */
  slide(i = 0) { sweep(1400, 700, 0.16, 0.12, 1, i * 0.09) },
  /** A place landing on the globe as an ink stamp (Expedition): a dull thud and a paper slap, deeper for rarer cards. */
  stamp(tier: Tier) {
    const r = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic'].indexOf(tier)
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
  /** A card turning over. */
  flip() { sweep(2400, 1100, 0.1, 0.16, 2) },
  /**
   * Quick sell (2026-12-04), timed to the animation in PackScreen's toCounter: the `n` sold cards riffle together into a
   * stack (a quick run of card flicks, then the stack squared up), then each card flies off into the Stamps counter (a
   * rising swish) and lands with a coin clink, a little higher each time.
   */
  quickSell(n: number) {
    // gather: card i moves at i x 0.03 s for 0.26 s; drop: starts 0.06 s after the last card gathers, card i lands at
    // drop + i x 0.035 + 0.34 s
    for (let i = 0; i < n; i++) sweep(3200 + Math.random() * 900, 1500, 0.05, 0.13, 2.5, i * 0.03 + 0.04 + Math.random() * 0.02)
    const stacked = 0.26 + (n - 1) * 0.03
    thump(320, 140, 0.07, 0.16, stacked - 0.02); sweep(2600, 1200, 0.05, 0.12, 2, stacked - 0.02)
    const drop = stacked + 0.06
    for (let i = 0; i < n; i++) {
      const at = drop + i * 0.035
      sweep(700, 3200, 0.3, 0.07, 1.4, at)
      bell([1568, 1760, 1976, 2093, 2349][Math.min(i, 4)], at + 0.34, 0.35, 0.045)
    }
  },
  /** Stamps counted into the counter (the end of a quick sell): two bright coin notes. */
  stampsIn() { bell(1319, 0, 0.5, 0.08); bell(1976, 0.07, 0.8, 0.09) },
  /** The chime after a flip, rising with rarity. */
  reveal(tier: Tier) {
    const notes: Record<Tier, number[]> = {
      Common: [523], Rare: [587, 880], Epic: [523, 659, 988],
      Legendary: [392, 523, 659, 784, 1047], Mythic: [392, 494, 587, 784, 988, 1175, 1568],
    }
    const n = notes[tier]
    n.forEach((f, i) => bell(f, i * (tier === 'Mythic' ? 0.11 : 0.08), tier === 'Common' ? 0.35 : 1.1, tier === 'Common' ? 0.09 : 0.14))
  },
}
