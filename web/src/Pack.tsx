// The booster pack. First version 2026-11-27 (leather and gold); redrawn for the full redesign 2026-12-03 (design
// canvas, "Packs" board): a foil booster with crimped, serrated ends in the pack's colour, a silver film border, the
// survey mark and "Pull the Planet" on top, a full-bleed photo of a famous place (five wrapper arts in the set, like
// Pokemon's pack variants; which one you get means nothing for the cards), the place's name, and a band at the bottom.
// The local pack is copper film with a contour map and a pin instead of a photo. Swipe across the top to tear it open,
// or tap it (it tears itself). The pulls are already decided when the pack appears, like TCG Pocket.
import gsap from 'gsap'
import { useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { SurveyMark } from './CardBack'
import type { Tier } from './data'
import { sfx } from './sfx'

const W = 260, H = 420
const TEAR_Y = 58 // the strip above this line rips off
const ART_Y = 24, ART_H = H - 48 // the printed front, between the two sealed ends

export type PackLook = 'normal' | 'local' | 'premium'
type Kind = PackLook
// Crimp and band colour, and the film around the photo
const THEMES: Record<Kind, { crimp: [string, string]; film: [string, string, string]; band: string; bandInk: string }> = {
  normal: { crimp: ['#e0776c', '#a83a33'], film: ['#eef0f2', '#a7adb4', '#dfe3e7'], band: '#d0574e', bandInk: '#fff' },
  local: { crimp: ['#f0a066', '#b0602a'], film: ['#f3c49a', '#b8743f', '#e6a978'], band: '#ff8a3d', bandInk: '#1c1d20' },
  // The premium pack (2026-12-03): black film, gold crimp and band
  premium: { crimp: ['#f4d77e', '#9c7622'], film: ['#3a3b41', '#0f1013', '#2c2d33'], band: '#e8c25a', bandInk: '#1c1d20' },
}

/** Hero photos for the pack front (Wikimedia Commons, cropped in web/public/pack-art/; credits printed on the pack). */
export const PACK_ARTS = [
  { file: 'golden-gate', name: 'Golden Gate Bridge', short: 'Golden Gate', credit: 'Rich Niewiroski Jr · CC BY 2.5' },
  { file: 'chichen-itza', name: 'Chichén Itzá', short: 'Chichén Itzá', credit: 'Daniel Schwen · CC BY-SA 4.0' },
  { file: 'statue-of-liberty', name: 'Statue of Liberty', short: 'Liberty', credit: 'Christian David · CC BY-SA 4.0' },
  { file: 'rocky-mountains', name: 'Rocky Mountains', short: 'The Rockies', credit: 'Gorgo · Public domain' },
  { file: 'cn-tower', name: 'CN Tower', short: 'CN Tower', credit: 'Chris Woodrich · CC BY-SA 4.0' },
  // Europe (2026-12-05), credits as Commons gives them
  { file: 'eiffel-tower', name: 'Eiffel Tower', short: 'Eiffel Tower', credit: 'Benh Lieu Song · Public domain' },
  { file: 'neuschwanstein', name: 'Neuschwanstein Castle', short: 'Neuschwanstein', credit: 'Wilfredo Rodríguez · CC0' },
  { file: 'colosseum', name: 'Colosseum', short: 'Colosseum', credit: 'FeaturedPics · CC BY-SA 4.0' },
  { file: 'tower-bridge', name: 'Tower Bridge', short: 'Tower Bridge', credit: 'Barcex · CC BY-SA 3.0' },
  { file: 'geirangerfjord', name: 'Geirangerfjord', short: 'Geiranger', credit: 'Diego Delso · CC BY-SA 4.0' },
  { file: 'matterhorn', name: 'Matterhorn', short: 'Matterhorn', credit: 'Gianluca Miscione · CC BY-SA 4.0' },
]
/** Load the hero photos ahead of time, so the pack never appears blank. */
export function preloadPackArt() { PACK_ARTS.forEach((a) => { new Image().src = `/pack-art/${a.file}.webp` }) }

// Foil bits thrown out by the rip, made once when the module loads
const BITS = Array.from({ length: 22 }, () => ({
  x: Math.random() * 100, dx: (Math.random() - 0.5) * 220, dy: -60 - Math.random() * 140, rot: (Math.random() - 0.5) * 720,
  w: 3 + Math.random() * 5, h: 2 + Math.random() * 3, delay: Math.random() * 120, gold: Math.random() > 0.35,
}))

// The printed front sits between the two crimped ends
const FRONT = { x: 0, y: ART_Y, w: W, h: ART_H }
const FILM = 9 // silver film border around the photo

/** A crimped end: a strip with a serrated outer edge and fine ridges. `y0` is the outer edge, `y1` where it meets the front. */
function crimp(y0: number, y1: number): string {
  const dir = y1 > y0 ? 1 : -1, pts: string[] = [`M0 ${y1}`, `L0 ${y0 + dir * 2}`]
  for (let x = 0; x <= W; x += 4) pts.push(`L${x} ${y0 + ((x / 4) % 2 ? dir * 3 : 0)}`)
  pts.push(`L${W} ${y1}Z`)
  return pts.join('')
}

/** Contour lines for the local pack's map, around the pin. */
const TOPO = (() => {
  let d = ''
  for (let i = 1; i < 12; i++) {
    const r = 13 * i, pts: string[] = []
    for (let a = 0; a <= 360; a += 8) {
      const th = (a * Math.PI) / 180, rr = r * (1 + 0.18 * Math.sin(3 * th + i * 0.7) + 0.08 * Math.sin(5 * th + i))
      pts.push(`${(W / 2 + rr * Math.cos(th)).toFixed(1)},${(186 + rr * Math.sin(th) * 0.85).toFixed(1)}`)
    }
    d += `M${pts.join('L')}`
  }
  return d
})()

/** Light print with a soft dark shadow under it, so it reads on any photo. Drawn as a dark, slightly thickened copy
 *  1.5 units lower (`.pk-shadow` in index.css), not an SVG drop-shadow filter: the blur filters had to be redrawn
 *  whenever the pack moved or its cut changed, a ~120 ms stall when the tear began (developer, 2026-12-04). */
function Shadowed({ children }: { children: ReactNode }) {
  return <><g className="pk-shadow" transform="translate(0 1.5)" aria-hidden>{children}</g>{children}</>
}

function PackArt({ kind, id, art, place, name, today }: { kind: Kind; id: string; art: number; place?: string; /** a region pack: its name instead of the photo's */ name?: string; /** the shop's Today only strip */ today?: boolean }) {
  const t = THEMES[kind], a = PACK_ARTS[art % PACK_ARTS.length]
  const local = kind === 'local'
  const px = FILM, py = ART_Y + FILM, pw = W - FILM * 2, ph = ART_H - FILM * 2
  const title = local ? 'Near you' : name ?? a.short
  const sub = local ? `${place ? `${place}, and` : 'Places within'} 100 km around` : (name ? 'Only places from here' : 'Places from anywhere')
  return (
    <>
      <defs>
        <linearGradient id={`film${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={t.film[0]} /><stop offset=".45" stopColor={t.film[1]} /><stop offset=".7" stopColor={t.film[2]} /><stop offset="1" stopColor={t.film[1]} />
        </linearGradient>
        <linearGradient id={`crimp${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={t.crimp[0]} /><stop offset="1" stopColor={t.crimp[1]} /></linearGradient>
        <pattern id={`ridge${id}`} width="4" height="24" patternUnits="userSpaceOnUse">
          <rect width="1.6" height="24" fill="#fff" opacity=".3" /><rect x="2" width="1.6" height="24" fill="#000" opacity=".22" />
        </pattern>
        <linearGradient id={`shade${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1c1d20" stopOpacity=".55" /><stop offset=".3" stopColor="#1c1d20" stopOpacity="0" />
          <stop offset=".55" stopColor="#1c1d20" stopOpacity="0" /><stop offset="1" stopColor="#1c1d20" stopOpacity=".9" />
        </linearGradient>
        <linearGradient id={`roundX${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#000" stopOpacity=".35" /><stop offset=".08" stopColor="#000" stopOpacity="0" />
          <stop offset=".3" stopColor="#fff" stopOpacity=".12" /><stop offset=".42" stopColor="#fff" stopOpacity="0" />
          <stop offset=".92" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".4" />
        </linearGradient>
        <clipPath id={`photo${id}`}><rect x={px} y={py} width={pw} height={ph} /></clipPath>
      </defs>

      {/* Film, then the photo (or the local map) inside it */}
      <rect x={FRONT.x} y={FRONT.y} width={FRONT.w} height={FRONT.h} fill={`url(#film${id})`} />
      <g clipPath={`url(#photo${id})`}>
        {local ? (
          <>
            <rect x={px} y={py} width={pw} height={ph} fill="#3a2a22" />
            <path d={TOPO} fill="none" stroke="#e6a978" strokeWidth="1" opacity=".75" />
            <circle cx={W / 2} cy="186" r="34" fill="rgba(208,87,78,.18)" stroke="#d0574e" strokeWidth="1.6" strokeDasharray="4 4" />
            <path d={`M${W / 2} 200c-6-8-13-15-13-23a13 13 0 0 1 26 0c0 8-7 15-13 23z`} fill="#1c1d20" stroke="#ff8a3d" strokeWidth="1.4" />
            <circle cx={W / 2} cy="177" r="4.5" fill="#ff8a3d" />
          </>
        ) : <image href={`/pack-art/${a.file}.webp`} x={px} y={py} width={pw} height={ph} preserveAspectRatio="xMidYMid slice" />}
        <rect x={px} y={py} width={pw} height={ph} fill={`url(#shade${id})`} />
      </g>
      <rect x={px} y={py} width={pw} height={ph} fill="none" stroke="#1c1d20" strokeOpacity=".5" />

      {/* Crimped ends */}
      <path d={crimp(0, ART_Y)} fill={`url(#crimp${id})`} />
      <path d={crimp(0, ART_Y)} fill={`url(#ridge${id})`} />
      <path d={crimp(H, H - 24)} fill={`url(#crimp${id})`} />
      <path d={crimp(H, H - 24)} fill={`url(#ridge${id})`} />
      <rect x="0" y={ART_Y - 1} width={W} height="1.5" fill="#000" opacity=".3" />
      <rect x="0" y={H - 24.5} width={W} height="1.5" fill="#000" opacity=".3" />

      {today ? (
        <g>
          <rect x="0" y={ART_Y} width={W} height="17" fill="#ff7a3d" />
          <text x={W / 2} y={ART_Y + 12} textAnchor="middle" fontFamily="Public Sans, sans-serif" fontWeight="900" fontSize="9" letterSpacing="2" fill="#1c1d20">TODAY ONLY</text>
        </g>
      ) : null}
      {/* Tear line with a notch */}
      <line x1="14" y1={TEAR_Y} x2={W - 14} y2={TEAR_Y} stroke="#ff7a3d" strokeWidth="1.2" strokeDasharray="5 4" />
      <path d={`M0 ${TEAR_Y - 5}L7 ${TEAR_Y}L0 ${TEAR_Y + 5}Z`} fill="#1c1d20" />
      <Shadowed><text x={W - 16} y={TEAR_Y - 8} textAnchor="end" fontFamily="Public Sans, sans-serif" fontWeight="800" fontSize="7" letterSpacing="1.5" fill="#fff" opacity=".85">TEAR HERE →</text></Shadowed>

      {/* The mark and the name of the game */}
      <Shadowed>
        <SurveyMark x={W / 2 - 11} y={66} size={22} />
        <text x={W / 2} y="112" textAnchor="middle" fontFamily="Public Sans, sans-serif" fontWeight="900" fontSize="23" letterSpacing="-.3" fill="#fff">Pull the Planet</text>
      </Shadowed>

      {/* The place, the series and the band */}
      <Shadowed>
        <text x="20" y={H - 92} fontFamily="Public Sans, sans-serif" fontWeight="900" fontSize={title.length > 14 ? 20 : 25} letterSpacing="-.4" fill="#fff">{title}</text>
        <text x="20" y={H - 74} fontFamily="Source Serif 4, Georgia, serif" fontStyle="italic" fontWeight="500" fontSize="11" fill="#e6e8ea">{sub}</text>
      </Shadowed>
      <rect x="20" y={H - 62} width={local ? 62 : kind === 'premium' ? 50 : 54} height="15" fill={t.band} />
      <text x={local ? 51 : kind === 'premium' ? 45 : 47} y={H - 51.5} textAnchor="middle" fontFamily="Public Sans, sans-serif" fontWeight="800" fontSize="8.5" fill={t.bandInk}>{local ? 'Local pack' : kind === 'premium' ? 'Premium' : '5 places'}</text>
      {!local ? <text x={W / 2} y={H - 33} textAnchor="middle" fontFamily="Public Sans, sans-serif" fontWeight="600" fontSize="4.4" fill="#1c1d20" opacity=".6">Photo: {a.credit} · Wikimedia Commons</text> : null}

      {/* Pillow shading over the whole foil */}
      <rect x="0" y="0" width={W} height={H} fill={`url(#roundX${id})`} style={{ mixBlendMode: 'multiply' }} />
    </>
  )
}

/**
 * The pack, ready to tear. Build-up while tearing (the pack trembles harder, light leaks from the cut, a hum rises),
 * then a squeeze and a pop: the pack pinches in for a split second and bursts, and `onTorn` fires on the pop. The
 * strip and the body are the same art clipped at the tear line, so the rip lines up exactly.
 */
// The rarity hint (like Genshin's star colour): the pack shows the best card inside before it is opened.
// Common and Rare packs give nothing away.
const HINT_COLOR: Record<Tier, string> = { Common: '', Rare: '', Epic: '#a970f7', Legendary: '#ffcf5a', Mythic: '#ff5f8f' }

/** The sealed pack as a picture only: no tearing, no clicks, no keys. For packs shown waiting (the home-screen
 *  stack), where only the one the player actually opens should tear (developer, 2026-11-28). */
export function PackFace({ kind = 'normal', art = 0, className = '', place, name, today }: { kind?: Kind; art?: number; className?: string; place?: string; name?: string; today?: boolean }) {
  const id = useId().replace(/:/g, '')
  return <svg viewBox={`0 0 ${W} ${H}`} className={`pack-face ${className}`} aria-hidden><PackArt kind={kind} art={art} id={`f${id}`} place={place} name={name} today={today} /></svg>
}

export function Pack({ kind = 'normal', onTorn, hint = 'Common', fakeFrom = null, art = 0, place }: {
  kind?: Kind; onTorn: () => void; /** local pack: the town printed on it */ place?: string
  /** which hero photo (PACK_ARTS) is on the front */ art?: number
  /** best card in the pack */ hint?: Tier
  /** fake-out: the pack first shows this lower tier, then upgrades to `hint` partway through the tear */ fakeFrom?: Tier | null
}) {
  const [shown, setShown] = useState<Tier>(fakeFrom ?? hint)
  const [upgrading, setUpgrading] = useState(false)
  const id = useId().replace(/:/g, '')
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; moved: boolean; lastCrinkle: number } | null>(null)
  const [progress, setProgress] = useState(0)
  const [torn, setTorn] = useState(false)

  // The fake-out lands halfway through the tear: a flash, a rising run of notes, and the glow jumps a tier
  useEffect(() => {
    if (shown === hint || progress < 0.55) return
    setShown(hint)
    setUpgrading(true)
    sfx.upgrade()
    const t = window.setTimeout(() => setUpgrading(false), 700)
    return () => clearTimeout(t)
  }, [progress, shown, hint])
  const locked = useRef(false) // the tear is complete: no more dragging

  const tear = () => {
    if (locked.current) return
    locked.current = true
    setProgress(1)
    sfx.humStop()
    const el = box.current
    const burst = () => { setTorn(true); sfx.rip(); sfx.pop(); onTorn() }
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { burst(); return }
    delete el.dataset.straining
    // Squeeze, then pop
    gsap.timeline()
      .to(el, { scaleX: 0.9, scaleY: 0.95, duration: 0.14, ease: 'power2.in' })
      .add(burst)
      .to(el, { scaleX: 1.07, scaleY: 1.05, duration: 0.08, ease: 'power2.out' })
      .to(el, { scaleX: 1, scaleY: 1, duration: 0.5, ease: 'elastic.out(1, 0.45)' })
  }
  // One auto tear at a time. Two at once (a second tap, Enter with a click, or a held key repeating) let the second
  // restart the hum after the first had stopped it, and nothing stopped it again: an endless drone (2026-12-04)
  const autoTearing = useRef(false)
  const autoTear = () => {
    if (locked.current || autoTearing.current) return
    autoTearing.current = true
    sfx.unlock()
    if (box.current) box.current.dataset.straining = '1'
    const start = performance.now()
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / 520)
      const eased = p * p // slow start, then faster: a build-up even for a tap
      if (locked.current) return
      setProgress(eased)
      sfx.hum(eased)
      if (Math.random() < 0.4) sfx.crinkle()
      if (p < 1) requestAnimationFrame(step); else tear()
    }
    requestAnimationFrame(step)
  }

  const rel = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (torn) return
    sfx.unlock()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { ...rel(e), moved: false, lastCrinkle: 0 }
    if (box.current) box.current.dataset.straining = '1'
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const p = rel(e)
    // Tilt and a highlight that follow the pointer, like the cards
    const el = box.current
    if (el && e.pointerType !== 'touch' && !torn) {
      el.style.setProperty('--mx', `${(p.x * 100).toFixed(1)}%`)
      el.style.setProperty('--my', `${(p.y * 100).toFixed(1)}%`)
      el.style.setProperty('--rx', `${((0.5 - p.y) * 12).toFixed(2)}deg`)
      el.style.setProperty('--ry', `${((p.x - 0.5) * 14).toFixed(2)}deg`)
      el.dataset.tilt = '1'
    }
    const d = drag.current
    if (!d || torn) return
    if (Math.abs(p.x - d.x) > 0.04) d.moved = true
    if (!d.moved) return
    const prog = Math.max(0, Math.min(1, p.x))
    setProgress((cur) => Math.max(cur, prog))
    if (!locked.current) sfx.hum(Math.max(progress, prog))
    const now = performance.now()
    if (now - d.lastCrinkle > 45) { sfx.crinkle(); d.lastCrinkle = now }
    if (prog > 0.92) { drag.current = null; tear() }
  }
  const up = () => {
    const d = drag.current
    drag.current = null
    if (!d || locked.current) return
    if (!d.moved) { autoTear(); return }
    if (progress > 0.6) { tear(); return }
    sfx.humStop()
    if (box.current) delete box.current.dataset.straining
    setProgress(0)
  }

  const leave = () => {
    const el = box.current
    if (!el) return
    el.style.setProperty('--rx', '0deg')
    el.style.setProperty('--ry', '0deg')
    delete el.dataset.tilt
  }

  useEffect(() => () => sfx.humStop(), []) // the pack going away mid-tear
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) autoTear() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) })

  const cut = (TEAR_Y / H) * 100
  return (
    <div className="flex flex-col items-center gap-3 sm:gap-5">
      <div
        ref={box} role="button" tabIndex={0} aria-label="Pack: swipe across the top or tap to tear it open"
        className={`pack pack-hint-${shown.toLowerCase()} relative aspect-[260/420] w-[min(62vw,280px,(100dvh-230px)*0.62)] lg:w-[min(30vw,420px,(100dvh-250px)*0.62)] touch-none select-none ${torn ? 'pack-torn' : ''} ${upgrading ? 'pack-upgrading' : ''}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={leave}
        style={{ '--cut': `${cut}%`, '--prog': progress, '--hint': HINT_COLOR[shown] || '#ffe7b0' } as CSSProperties}
      >
        <div className="pack-rays" />
        <div className="pack-glow" />
        <div className="pack-floor" />
        <div className="pack-float absolute inset-0">
        <div className="pack-shake absolute inset-0">
        <div className="pack-tilt absolute inset-0">
          <svg viewBox={`0 0 ${W} ${H}`} className="pack-body absolute inset-0 h-full w-full" aria-hidden><PackArt kind={kind} art={art} id={`b${id}`} place={place} /></svg>
          <svg viewBox={`0 0 ${W} ${H}`} className="pack-strip absolute inset-0 h-full w-full" aria-hidden><PackArt kind={kind} art={art} id={`s${id}`} place={place} /></svg>
          <div className="pack-sheen pointer-events-none absolute inset-0" />
          <div className="pack-spec pointer-events-none absolute inset-0" />
          <div className="pack-holo pointer-events-none absolute inset-0" />
          <div className="pack-seams pointer-events-none absolute inset-0" />
          <div className="pack-leak pointer-events-none absolute inset-x-0" />
          <div className="pack-cut pointer-events-none absolute left-0 h-[3px]" />
          {torn ? BITS.map((b, i) => (
            <span key={i} className="pack-bit" style={{
              left: `${b.x}%`, width: b.w, height: b.h, animationDelay: `${b.delay}ms`,
              background: b.gold ? '#d0574e' : '#e6e9ec', '--dx': `${b.dx}px`, '--dy': `${b.dy}px`, '--rot': `${b.rot}deg`,
            } as CSSProperties} />
          )) : null}
        </div>
        </div>
        </div>
        {torn ? <div className="pack-flash pointer-events-none" /> : null}
      </div>
      <p className={`text-sm text-muted transition-opacity ${torn ? 'opacity-0' : ''}`}>
        <span className="hidden sm:inline">Drag across the top to tear it open, or click the pack.</span>
        <span className="sm:hidden">Swipe across the top to tear it open, or tap.</span>
      </p>
    </div>
  )
}
