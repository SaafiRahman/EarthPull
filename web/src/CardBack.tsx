// The game's mark and the card back (full redesign, 2026-12-03; design canvas). The mark is a survey benchmark: a paper
// disc with three contour arcs and a summit triangle, inside red crosshair ticks. The back is charcoal survey paper:
// contour lines, the mark, the name and the set. Face-down, Epic and up glow in their rarity colour so a glow always
// means something. (Before: the burgundy leather back and the gold compass pin, 2026-11-26 to 2026-12-03.)
import { memo, type CSSProperties } from 'react'
import type { Tier } from './data'

/** The mark as SVG elements, for use inside another SVG (the pack). */
export function SurveyMark({ x, y, size }: { x: number; y: number; size: number }) {
  return (
    <svg x={x} y={y} width={size} height={size} viewBox="0 0 84 84" aria-hidden>
      <path d="M42 2V12M42 72V82M2 42H12M72 42H82" stroke="#d0574e" strokeWidth="2.6" />
      <circle cx="42" cy="42" r="30" fill="#eef1ea" />
      <path d="M14 50C22 36 32 27 42 26C52 27 62 36 70 50M21 56C27 45 34 38 42 37.5C50 38 57 45 63 56M29 61C33 54 37 50 42 49.5C47 50 51 54 55 61" fill="none" stroke="#c98a52" strokeWidth="2.8" />
      <path d="M36 23L42 13L48 23Z" fill="#1c1d20" />
    </svg>
  )
}

/** The logo on its own (scales with its box; square). */
export function LogoMark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 84 84" className={className} role="img" aria-label="Pull the Planet">
      <SurveyMark x={0} y={0} size={84} />
    </svg>
  )
}

/** Contour lines for the back, around a summit above the middle. */
const BACK_CONTOURS = (() => {
  let d = ''
  for (let i = 1; i < 14; i++) {
    const r = 11 * i, pts: string[] = []
    for (let a = 0; a <= 360; a += 9) {
      const th = (a * Math.PI) / 180, rr = r * (1 + 0.17 * Math.sin(3 * th + i * 0.6) + 0.07 * Math.sin(5 * th + i))
      pts.push(`${(100 + rr * Math.cos(th)).toFixed(1)},${(118 + rr * Math.sin(th) * 0.85).toFixed(1)}`)
    }
    d += `M${pts.join('L')}`
  }
  return d
})()

const HIGHLIGHT: Record<Tier, string> = { Common: '', Rare: '', Epic: 'glow', Legendary: 'glow glow-strong', Mythic: 'glow glow-mythic' }
const TIER_GLOW: Record<Tier, string> = { Common: 'transparent', Rare: 'transparent', Epic: 'var(--color-epic)', Legendary: 'var(--color-legendary)', Mythic: 'var(--color-mythic)' }
// Sparkles drifting up around Legendary and Mythic backs (movement, not just colour)
const SPARKS = Array.from({ length: 10 }, (_, i) => ({ left: (i * 37) % 100, delay: (i * 0.29) % 2.2, size: 3 + (i % 3) }))

/** The back of the card as a picture, filling its box (5:7). */
export function BackArt() {
  return (
    <svg viewBox="0 0 200 280" className="block h-full w-full" aria-hidden>
      <rect width="200" height="280" fill="#232428" />
      <path d={BACK_CONTOURS} fill="none" stroke="#c98a52" strokeOpacity=".22" strokeWidth=".9" />
      <rect x="7" y="7" width="186" height="266" fill="none" stroke="#eef1ea" strokeOpacity=".28" />
      <rect x="11" y="11" width="178" height="258" fill="none" stroke="#eef1ea" strokeOpacity=".12" />
      <SurveyMark x={64} y={76} size={72} />
      <text x="100" y="186" textAnchor="middle" fontFamily="Public Sans, sans-serif" fontWeight="900" fontSize="17" letterSpacing="-.2" fill="#ececea">Pull the Planet</text>
      <text x="100" y="203" textAnchor="middle" fontFamily="Source Serif 4, Georgia, serif" fontStyle="italic" fontSize="9.5" fill="#a3a6ab">North America, series 1</text>
      <path d="M14 254h10M19 249v10M176 254h10M181 249v10M14 26h10M19 21v10M176 26h10M181 21v10" stroke="#d0574e" strokeOpacity=".7" strokeWidth="1.2" />
    </svg>
  )
}

/** Face-down card: the survey back, glowing in the rarity colour of what's inside (Epic and up only). */
export const CardBack = memo(function CardBack({ tier }: { tier: Tier }) {
  const style = { '--glow': TIER_GLOW[tier] } as CSSProperties
  return (
    <div className={`card-back relative h-full w-full ${HIGHLIGHT[tier]}`} style={style}>
      {tier === 'Legendary' || tier === 'Mythic' ? (
        <div className="back-sparks pointer-events-none absolute -inset-[6%]" aria-hidden>
          {SPARKS.map((p, i) => <span key={i} style={{ left: `${p.left}%`, width: p.size, height: p.size, animationDelay: `${p.delay}s` }} />)}
        </div>
      ) : null}
      {tier === 'Mythic' ? <span className="mythic-aura" aria-hidden><i /></span> : null}
      <div className="h-full w-full shadow-[0_0_0_1px_rgba(236,236,234,.18),0_12px_24px_-10px_rgba(0,0,0,.8)]"><BackArt /></div>
    </div>
  )
})
