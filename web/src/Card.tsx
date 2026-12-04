import { SurveyFace } from './Survey'
import { CAPS, FOIL_CAPS, type Fact, type IndexCard, type Pool, type Tier, type Variant } from './data'

export const TIER_COLOR: Record<Tier, string> = {
  Common: 'var(--color-common)',
  Rare: 'var(--color-rare)',
  Epic: 'var(--color-epic)',
  Legendary: 'var(--color-legendary)',
  Mythic: 'var(--color-mythic)',
}

const KIND_FALLBACK = { town: 'Town', nature: 'Place', built: 'Landmark' }

export function kindLabel(card: IndexCard): string {
  const k = card.kind.split(',')[0].trim()
  if (!k || k === 'town') return KIND_FALLBACK[card.type]
  return k.charAt(0).toUpperCase() + k.slice(1)
}

// One shared formatter: toLocaleString builds a new one on every call, which showed up in the Atlas profile (2026-12-02)
const NF = new Intl.NumberFormat('en-US')
export const fmtInt = (v: number) => NF.format(v)

export function serialText(serial: number | null, tier: Tier): string {
  return serial == null ? tier : `#${fmtInt(serial)}`
}

export function capText(tier: Tier, foil = false): string {
  const cap = (foil ? FOIL_CAPS : CAPS)[tier]
  return cap ? `/${fmtInt(cap)}` : ''
}

function fmtNum(v: number): string {
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M`
  return fmtInt(Math.round(v))
}

export function factValue(f: Fact): string {
  switch (f.key) {
    case 'population': return fmtNum(f.value)
    case 'temp_c': return `${f.value.toFixed(1)}°C`
    case 'length_km': case 'area_km2': {
      const n = f.value >= 100 ? fmtNum(f.value) : String(Math.round(f.value * 10) / 10)
      return `${n} ${f.key === 'area_km2' ? 'km²' : 'km'}`
    }
    default: return `${fmtNum(f.value)} m`
  }
}

/** Rarity at a glance: dot, diamond, two diamonds, star, crown. */
export function RaritySymbol({ tier, className = '' }: { tier: Tier; className?: string }) {
  const p = { fill: TIER_COLOR[tier], stroke: 'rgba(0,0,0,.55)', strokeWidth: 1.4, strokeLinejoin: 'round' as const }
  return (
    <svg viewBox="0 0 24 24" className={className} role="img" aria-label={tier}>
      {tier === 'Common' ? <circle cx="12" cy="12" r="5.5" {...p} /> : null}
      {tier === 'Rare' ? <path d="M12 3.5 20.5 12 12 20.5 3.5 12Z" {...p} /> : null}
      {tier === 'Epic' ? <><path d="M7.5 5 13 12 7.5 19 2 12Z" {...p} /><path d="M16.5 5 22 12 16.5 19 11 12Z" {...p} /></> : null}
      {tier === 'Legendary' ? <path d="m12 2.8 2.7 5.9 6.4.7-4.8 4.3 1.3 6.4L12 16.9l-5.6 3.2 1.3-6.4-4.8-4.3 6.4-.7Z" {...p} /> : null}
      {tier === 'Mythic' ? <path d="M3 18.5 2 7.5l5.5 4.2L12 4l4.5 7.7L22 7.5l-1 11Z" {...p} /> : null}
    </svg>
  )
}

export type Stamp = { kind: 'local' | 'hometown'; place: string; date: number }

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const stampDate = (t: number) => { const d = new Date(t); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` }

/** Foil sticker on the photo (redesign, 2026-12-03): a die-cut survey label with notched corners saying where and when
 *  this copy was pulled. The foil is a CSS layer under the ink (`.st-foil`), so it shifts with the card's tilt like the
 *  card foils do. Local pulls are silver holo, Hometown cards gold. */
export function StampSticker({ stamp }: { stamp: Stamp; inline?: boolean }) {
  const local = stamp.kind === 'local'
  const place = stamp.place.length > 16 ? `${stamp.place.slice(0, 15)}…` : stamp.place
  const placeSize = place.length > 12 ? 11 : place.length > 9 ? 13.5 : 16
  const edge = 'M9 2H111L118 9V71L111 78H9L2 71V9Z'
  return (
    <span className={`lp lp-${stamp.kind}`} role="img" aria-label={`${local ? 'Local pull' : 'Hometown'}: ${stamp.place}, ${stampDate(stamp.date)}`}>
      <span className="lp-foil" />
      <svg viewBox="0 0 120 80" aria-hidden>
        <g fill="none" stroke="#1c1d20" strokeWidth=".7" opacity=".22">
          <ellipse cx="97" cy="58" rx="7" ry="5" /><ellipse cx="97" cy="58" rx="13" ry="9" /><ellipse cx="97" cy="58" rx="19" ry="13" />
        </g>
        <path d={edge} fill="none" stroke="#fff" strokeWidth="4" />
        <path d="M9 6.5H111L113.5 9V71L111 73.5H9L6.5 71V9Z" fill="none" stroke="#1c1d20" strokeWidth=".8" opacity=".55" />
        {local
          ? <g stroke="#1c1d20" strokeWidth="1.6" fill="none"><circle cx="17" cy="18" r="4.2" /><path d="M17 11v3M17 22v3M10 18h3M21 18h3" /></g>
          : <path d="M12.5 22.5v-5.5l4.5-4 4.5 4v5.5z" stroke="#1c1d20" strokeWidth="1.6" fill="none" strokeLinejoin="miter" />}
        <text x="28" y="21.5" fontSize="9" fontWeight="900" letterSpacing="1.6" fill="#1c1d20">{local ? 'LOCAL PULL' : 'HOMETOWN'}</text>
        <path d="M11 29H109" stroke="#1c1d20" strokeWidth="1.2" />
        <text x="11" y={placeSize > 13 ? 51 : 49} fontSize={placeSize} fontWeight="900" fill="#1c1d20">{place}</text>
        <text x="11" y="65" fontSize="7.5" fontWeight="700" letterSpacing=".8" fill="#1c1d20" opacity=".75">{stampDate(stamp.date)}</text>
      </svg>
    </span>
  )
}

// ───── Tilt by motion sensor on phones (no hover there) ─────
// One listener for the whole page writes the tilt to CSS variables on <html>; every large card reads them (small
// collection cards don't, to keep long grids cheap). The rest position slowly re-centres on however the phone is held.
let motionStarted = false
let base: number | null = null, tx = 0, ty = 0, frame = 0
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v))
function onOrient(e: DeviceOrientationEvent) {
  if (e.beta == null || e.gamma == null) return
  if (base == null) base = e.beta
  base += (e.beta - base) * 0.015
  tx = clamp1(e.gamma / 22)
  ty = clamp1((e.beta - base) / 18)
  if (!frame) frame = requestAnimationFrame(applyTilt)
}
function applyTilt() {
  frame = 0
  const st = document.documentElement.style
  document.documentElement.classList.add('motion-tilt')
  st.setProperty('--gmx', `${(50 + tx * 45).toFixed(1)}%`)
  st.setProperty('--gmy', `${(40 + ty * 45).toFixed(1)}%`)
  st.setProperty('--grx', `${(-ty * 10).toFixed(2)}deg`)
  st.setProperty('--gry', `${(tx * 12).toFixed(2)}deg`)
}
/** Start listening to the motion sensor. Call from a tap: iPhones only allow it after asking, inside a user gesture. */
export function startMotionTilt() {
  if (motionStarted || !('DeviceOrientationEvent' in window) || !window.matchMedia('(pointer: coarse)').matches) return
  motionStarted = true
  const D = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }
  const listen = () => window.addEventListener('deviceorientation', onOrient)
  if (typeof D.requestPermission === 'function') D.requestPermission().then((r) => { if (r === 'granted') listen() }).catch(() => {})
  else listen()
}

export function CardFace(props: {
  pool: Pool; card: IndexCard; serial: number | null; stamp?: Stamp; foil?: boolean
  size?: 'sm' | 'md' | 'lg'; showSerial?: boolean; variant?: Variant
}) {
  // The survey-sheet face (full redesign 2026-12-03); the Field Journal face (Journal.tsx) before it
  return <SurveyFace {...props} />
}

export { CardBack } from './CardBack'
