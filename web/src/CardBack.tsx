// The card back and the game's mark (developer's pick, 2026-11-26): burgundy leather like a passport cover, the gold
// wordmark, and the compass pin: a map pin whose head holds a four-point compass star. Every card is a pin on the map,
// so the logo is one too. Earlier options (night Earth, nautical chart, topographic, passport crest, plain compass
// rose) are recorded in vault/Card Design Research.md.
import { JournalBack } from './Journal'
import { memo, useId, type CSSProperties } from 'react'
import type { Tier } from './data'

// Face-down preview (N3TWORK's advice): only the top three tiers are highlighted, so a glow always means something.
// Common and Rare look the same face-down.
const TIER_GLOW: Record<Tier, string> = {
  Common: 'transparent',
  Rare: 'transparent',
  Epic: 'var(--color-epic)',
  Legendary: 'var(--color-legendary)',
  Mythic: 'var(--color-mythic)',
}

export const LEATHER = '#4a0f1d'
const GOLD_LIGHT = '#f3d27e', GOLD_DARK = '#a8731f', GOLD_LINE = '#e2b85a'

/** One compass point: a long diamond split down its axis, light on the left half and dark on the right. */
function Point({ cx, cy, angle, len, wide }: { cx: number; cy: number; angle: number; len: number; wide: number }) {
  const a = (angle - 90) * Math.PI / 180, n = [Math.cos(a), Math.sin(a)], p = [-n[1], n[0]]
  const tip = [cx + n[0] * len, cy + n[1] * len], mid = len * 0.18
  const l = [cx + n[0] * mid - p[0] * wide, cy + n[1] * mid - p[1] * wide], r = [cx + n[0] * mid + p[0] * wide, cy + n[1] * mid + p[1] * wide]
  return (
    <g>
      <path d={`M${cx} ${cy}L${l[0]} ${l[1]}L${tip[0]} ${tip[1]}Z`} fill={GOLD_LIGHT} />
      <path d={`M${cx} ${cy}L${r[0]} ${r[1]}L${tip[0]} ${tip[1]}Z`} fill={GOLD_DARK} />
    </g>
  )
}

/**
 * The compass pin. The pin's head is centred at (cx, hy) with radius R and its point at (cx, ty); the head is
 * hollow (cut to `hole`, shown in the background colour) and holds the compass star.
 */
export function CompassPin({ cx, hy, R, ty, hole, id, inside = LEATHER, shadow = true }: {
  cx: number; hy: number; R: number; ty: number; hole: number; id: string; inside?: string; shadow?: boolean
}) {
  const k = (ty - hy) * 0.38
  const d = `M${cx} ${ty}C${cx - R * 0.3} ${ty - k} ${cx - R} ${hy + R * 0.8} ${cx - R} ${hy}A${R} ${R} 0 1 1 ${cx + R} ${hy}C${cx + R} ${hy + R * 0.8} ${cx + R * 0.3} ${ty - k} ${cx} ${ty}Z`
  const star = hole * 0.88, wide = hole * 0.24
  return (
    <g>
      {shadow ? <ellipse cx={cx} cy={ty + 3} rx={R * 0.75} ry={R * 0.16} fill="none" stroke={GOLD_LINE} strokeWidth="1.4" opacity=".55" /> : null}
      <clipPath id={`pinL${id}`}><rect x={cx - R - 2} y={hy - R - 2} width={R + 2} height={ty - hy + R + 4} /></clipPath>
      <path d={d} fill={GOLD_DARK} />
      <path d={d} fill={GOLD_LIGHT} clipPath={`url(#pinL${id})`} />
      <circle cx={cx} cy={hy} r={hole} fill={inside} stroke={GOLD_DARK} strokeWidth="1" />
      {[90, 270, 180, 0].map((a) => <Point key={a} cx={cx} cy={hy} angle={a} len={star} wide={wide} />)}
      <circle cx={cx} cy={hy} r={wide * 0.5} fill={inside} stroke={GOLD_LINE} strokeWidth="1.2" />
    </g>
  )
}

/** The logo on its own, for the header (scales with its box; square). */
export function LogoMark({ className = '' }: { className?: string }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg viewBox="0 0 100 100" className={className} role="img" aria-label="Pull the Planet">
      <CompassPin id={id} cx={50} hy={38} R={34} ty={96} hole={24} inside="#0b0608" shadow={false} />
    </svg>
  )
}

const HIGHLIGHT: Record<Tier, string> = { Common: '', Rare: '', Epic: 'glow', Legendary: 'glow glow-strong', Mythic: 'glow glow-mythic' }
// Sparkles drifting up around Legendary and Mythic backs (movement, not just colour)
const SPARKS = Array.from({ length: 10 }, (_, i) => ({ left: (i * 37) % 100, delay: (i * 0.29) % 2.2, size: 3 + (i % 3) }))

/** Face-down card: the leather back, glowing in the rarity colour of what's inside (Epic and up only). */
export const CardBack = memo(function CardBack({ tier }: { tier: Tier }) {
  const style = { '--glow': TIER_GLOW[tier] } as CSSProperties
  return (
    <div className={`relative h-full w-full rounded-[6%/4.3%] ${HIGHLIGHT[tier]}`} style={style}>
      {tier === 'Legendary' || tier === 'Mythic' ? (
        <div className="back-sparks pointer-events-none absolute -inset-[6%]" aria-hidden>
          {SPARKS.map((p, i) => <span key={i} style={{ left: `${p.left}%`, width: p.size, height: p.size, animationDelay: `${p.delay}s` }} />)}
        </div>
      ) : null}
    <div className="h-full w-full"><JournalBack /></div>
    </div>
  )
})
