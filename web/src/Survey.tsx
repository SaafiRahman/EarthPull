// Survey-sheet cards (full redesign, 2026-12-03; mock-ups on the design canvas, "Cards and packs" page: "The new card",
// "Every rarity"). A big photo on survey paper. Rarity climbs in steps: Common plain paper with a hairline edge; Rare
// a thin blue frame and a survey grid; Epic a purple metal frame, contour lines and corner marks; Legendary a gold
// foil frame with a sheen and cream paper; Mythic a turning rainbow frame, pearl paper and sparkles. The top band and
// the frame are one piece of metal; the name, facts and footer sit on the paper.
// Variants ("Variants" board; odds in data.ts): Foil, a rainbow sheen over the photo; Reverse foil, the paper shines and
// the photo stays plain; Etched, silver foil paper with fine rings; Starlight, night paper and stars over the photo; Full
// art, the photo fills the card; Glitched, a printing error on purpose; Gold, a gold full art; Obsidian, the 1 of 1,
// volcanic glass (2026-12-04, developer: "should look way cooler"): a light racing round the frame in the rarity's
// colour, rainbow fracture ripples that follow the tilt, molten cracks and embers drawn for that place alone, a chrome
// name and a gem "1 of 1" seal.
import { useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { StampSticker, factValue, fmtInt, kindLabel, type Stamp } from './Card'
import { VARIANT_LABEL, countryName, regionName, imageUrl, type Fact, type IndexCard, type Pool, type Tier, type Variant, LIMITED } from './data'
import './survey.css'

/** Paint-safe rarity colours (for canvases, gradients and inline styles). */
export const TIER_HEX: Record<Tier, string> = { Common: '#d9d0c0', Rare: '#4f8ef7', Epic: '#a970f7', Legendary: '#f3b63f', Mythic: '#ff5f8f' }
const LABEL: Record<Fact['key'], string> = {
  population: 'Population', height_m: 'Height', elevation_m: 'Elevation', prominence_m: 'Prominence',
  length_km: 'Length', area_km2: 'Area', temp_c: 'Avg temp',
}
const TYPE_ICON: Record<IndexCard['type'], string> = {
  built: 'M3 15h10M5 15V8l3-5 3 5v7',
  nature: 'M1 14 6 5l3 5 2-3 4 7z',
  town: 'M2 15V8l4-3 4 3v7M10 15V5h4v10',
}

/** Contour lines for the Epic, Legendary and Mythic papers: wobbly rings around a summit near the top right. */
const CONTOURS = (() => {
  let d = ''
  for (let i = 1; i < 16; i++) {
    const r = 14 * i, pts: string[] = []
    for (let a = 0; a <= 360; a += 10) {
      const th = (a * Math.PI) / 180, rr = r * (1 + 0.16 * Math.sin(3 * th + i * 0.6) + 0.07 * Math.sin(5 * th + i))
      pts.push(`${(150 + rr * Math.cos(th)).toFixed(0)},${(40 + rr * Math.sin(th) * 0.8).toFixed(0)}`)
    }
    d += `M${pts.join('L')}`
  }
  return d
})()

function coords(lat: number, lon: number) {
  const f = (v: number, p: string, n: string) => {
    const a = Math.abs(v), deg = Math.floor(a), min = Math.round((a - deg) * 60)
    return `${deg}°${String(min).padStart(2, '0')}′${v >= 0 ? p : n}`
  }
  return `${f(lat, 'N', 'S')} ${f(lon, 'E', 'W')}`
}

/** Stars for a Starlight card, scattered the same way every time for the same place. */
function Stars({ seed, n, cls = '' }: { seed: string; n: number; cls?: string }) {
  const r = seeded(seed)
  const cols = ['#fff', '#fff', '#fff', '#ffe9a8', '#bff3ea', '#d8c6ff']
  const out: ReactNode[] = []
  for (let i = 0; i < n; i++) {
    const x = 2 + r() * 96, y = 2 + r() * 96, big = r() < 0.15, c = cols[Math.floor(r() * cols.length)]
    if (big) {
      const z = 3 + r() * 1.5
      out.push(<path key={i} className="sv-tw sv-tw-big" style={{ animationDelay: `-${(r() * 4).toFixed(2)}s`, animationDuration: `${(2.6 + r() * 2).toFixed(2)}s` }}
        d={`M${x} ${y - z}L${x + 0.5} ${y - 0.5}L${x + z} ${y}L${x + 0.5} ${y + 0.5}L${x} ${y + z}L${x - 0.5} ${y + 0.5}L${x - z} ${y}L${x - 0.5} ${y - 0.5}Z`} fill={c} />)
    } else out.push(<circle key={i} className="sv-tw" style={{ animationDelay: `-${(r() * 5).toFixed(2)}s`, animationDuration: `${(1.8 + r() * 3).toFixed(2)}s` }}
      cx={x.toFixed(1)} cy={y.toFixed(1)} r={(0.25 + r() * 0.45).toFixed(2)} fill={c} opacity={(0.5 + r() * 0.5).toFixed(2)} />)
  }
  return <svg className={`sv-stars ${cls}`} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>{out}</svg>
}

/** A seeded random number generator, so a place's card is drawn the same way every time. */
function seeded(seed: string) {
  let a = 7
  for (let i = 0; i < seed.length; i++) a = (a * 31 + seed.charCodeAt(i)) % 2147483647
  return () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
}

/** The Obsidian's own art, different for every place (it is the only copy, 2026-12-04): shell-shaped fracture ripples
 *  (a mask the rainbow sheen shows through, like real rainbow obsidian), molten cracks from the edges of the glass,
 *  and the embers that rise from them. Drawn on the paper's 100 x 130 box. */
const obsidianCache = new Map<string, { rip: string; cracks: string; embers: CSSProperties[] }>()
function obsidianArt(id: string) {
  const hit = obsidianCache.get(id)
  if (hit) return hit
  const r = seeded(id + 'obsidian')
  // Two fracture centres low on the paper, each with rings that widen outwards and wobble like a conchoidal break
  let rings = ''
  for (const [cx, cy, n] of [[8 + r() * 30, 112 + r() * 22, 15], [62 + r() * 34, 88 + r() * 16, 9]]) {
    for (let i = 1; i <= n; i++) {
      const rad = 5 * Math.pow(i, 1.18), ph = r() * 6, pts: string[] = []
      for (let a = 0; a <= 360; a += 8) {
        const th = (a * Math.PI) / 180, rr = rad * (1 + 0.09 * Math.sin(4 * th + ph) + 0.05 * Math.sin(7 * th + i))
        pts.push(`${(cx + rr * Math.cos(th)).toFixed(1)},${(cy + rr * Math.sin(th) * 0.78).toFixed(1)}`)
      }
      rings += `<path d='M${pts.join('L')}Z' stroke-width='${(0.12 + r() * 0.3).toFixed(2)}' opacity='${((1 - i / (n + 2)) * (0.5 + r() * 0.5)).toFixed(2)}'/>`
    }
  }
  const rip = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 130' preserveAspectRatio='none'><g fill='none' stroke='#fff'>${rings}</g></svg>`)}")`
  // Cracks: jagged walks in from the left, right and bottom edges of the glass, each with one branch
  let cracks = ''
  const walk = (x: number, y: number, dir: number, len: number, branch: boolean) => {
    let d = `M${x.toFixed(1)} ${y.toFixed(1)}`, run = 0
    while (run < len) {
      const step = 2.5 + r() * 4
      dir += (r() - 0.5) * 1.1; x += Math.cos(dir) * step; y += Math.sin(dir) * step; run += step
      d += `L${x.toFixed(1)} ${y.toFixed(1)}`
      if (branch && run > len * 0.35 && r() < 0.3) { branch = false; walk(x, y, dir + (r() < 0.5 ? 0.9 : -0.9), len * 0.45, false) }
    }
    cracks += d
  }
  // Kept short and near the edges so they never run through the name and facts
  walk(0, 96 + r() * 26, -0.1 + r() * 0.2, 11 + r() * 9, true)
  walk(100, 92 + r() * 28, Math.PI - 0.1 + r() * 0.2, 10 + r() * 9, true)
  walk(18 + r() * 64, 130, -Math.PI / 2 + (r() - 0.5) * 0.5, 7 + r() * 6, true)
  const embers = Array.from({ length: 7 }, () => ({
    left: `${(8 + r() * 84).toFixed(1)}%`, '--dx': `${((r() - 0.5) * 12).toFixed(1)}cqw`,
    animationDuration: `${(4 + r() * 3.5).toFixed(2)}s`, animationDelay: `-${(r() * 7).toFixed(2)}s`,
  }) as CSSProperties)
  const art = { rip, cracks, embers }
  obsidianCache.set(id, art)
  return art
}

function setCode(pool: Pool, card: IndexCard) {
  const sub = card.region.split('-')[1] ?? card.region
  const total = pool.regions[card.region]?.count ?? 0
  return `${/^\d+$/.test(sub) ? card.region : sub} ${String(card.num || 0).padStart(Math.max(3, String(total).length), '0')}`
}

/** The rarity mark in the footer: dot, diamond, triangle, gold coin, rainbow disc. */
export function TierMark({ tier }: { tier: Tier }) {
  if (tier === 'Epic') return <svg className="sv-mark" viewBox="0 0 16 16" aria-hidden><path d="M1.5 14 8 2l6.5 12z" fill="none" stroke="currentColor" strokeWidth="1.8" /><circle cx="8" cy="10" r="1.8" fill="currentColor" /></svg>
  if (tier === 'Legendary') return <svg className="sv-mark" viewBox="0 0 16 16" aria-hidden><circle cx="8" cy="8" r="7" fill="#e2b85a" stroke="#8a5a12" /><circle cx="8" cy="8" r="3.6" fill="none" stroke="#8a5a12" /></svg>
  return <i className={`sv-mark sv-mark-${tier.toLowerCase()}`} aria-hidden />
}

/** Pointer tilt and light (--rx, --ry, --mx, --my) as CSS variables, so moving doesn't re-render. Phones use the motion
 *  sensor instead (startMotionTilt in Card.tsx). */
function Tilt({ className, style, children, label }: { className: string; style?: CSSProperties; children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return
    const el = ref.current!, r = el.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height
    el.style.setProperty('--rx', `${((0.5 - y) * 14).toFixed(2)}deg`); el.style.setProperty('--ry', `${((x - 0.5) * 14).toFixed(2)}deg`)
    el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`); el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`)
    el.dataset.on = '1'
  }
  const leave = () => { const el = ref.current!; el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); delete el.dataset.on }
  return <div className="jc"><div ref={ref} className={`tilt ${className}`} style={style} onPointerMove={move} onPointerLeave={leave} role="img" aria-label={label}>{children}</div></div>
}

export function SurveyFace({ pool, card, serial, stamp, foil: foilFlag = false, variant, size = 'md', showSerial = true }: {
  pool: Pool; card: IndexCard; serial: number | null; stamp?: Stamp; foil?: boolean; variant?: Variant
  size?: 'sm' | 'md' | 'lg'; showSerial?: boolean
}) {
  const v: Variant | null = variant ?? (foilFlag ? 'foil' : null)
  const foil = v === 'foil'
  const full = v === 'fullart' || v === 'gold'
  const glitch = v === 'glitch'
  const t = card.tier, tl = t.toLowerCase()
  const src = card.image ? imageUrl(card.image) : ''
  const photo = !!card.image && !card.image.includes('minimap')
  const facts = card.facts.slice(0, 2)
  const long = card.label.length > 26 ? 'is-xlong' : card.label.length > 17 ? 'is-long' : ''
  // Region, then country (developer, 2026-12-05), unless the region is the whole country (Monaco, Andorra)
  const where = regionName(pool, card.region), country = countryName(pool, card.region)
  const inCountry = country && country !== where ? country : ''
  const ob = v === 'obsidian' ? obsidianArt(card.id) : null
  return (
    <Tilt className={`sv sv-${tl} sv-${size} ${v ? `sv-v-${v}` : ''} ${full ? 'sv-full' : ''}`}
      label={`${card.label}, ${t}${v ? `, ${VARIANT_LABEL[v]}` : ''}${v === 'obsidian' ? ', 1 of 1' : showSerial && serial != null ? `, number ${serial}` : ''}`}>
      {(t === 'Legendary' || t === 'Mythic') && v !== 'obsidian' && !full ? <i className="sv-fsheen" /> : null}
      {ob ? <><i className="sv-ob-halo" /><i className="sv-ob-ring" /></> : null}
      <div className="sv-in">
        {!full ? <div className="sv-paper">
          {t === 'Rare' ? <i className="sv-grid" /> : null}
          {t === 'Epic' || t === 'Legendary' || t === 'Mythic' ? <svg className="sv-pat" viewBox="0 0 200 280" preserveAspectRatio="xMidYMid slice" aria-hidden><path d={CONTOURS} /></svg> : null}
          {t === 'Epic' || t === 'Legendary' || t === 'Mythic' ? <><i className="sv-cor tl" /><i className="sv-cor tr" /><i className="sv-cor bl" /><i className="sv-cor br" /></> : null}
          {t === 'Mythic' && v !== 'obsidian' ? [[8, 4], [88, 30], [12, 62], [90, 70], [50, 95]].map(([x, y], i) => <i key={i} className="sv-spark" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * 0.45}s` }} />) : null}
          {v === 'reverse' ? <i className="sv-rev" /> : v === 'etched' ? <i className="sv-etch" /> : ob ? <>
            <i className="sv-ob-rip" style={{ maskImage: ob.rip, WebkitMaskImage: ob.rip }} />
            <svg className="sv-ob-crack" viewBox="0 0 100 130" preserveAspectRatio="none" aria-hidden><path className="glow" d={ob.cracks} /><path className="core" d={ob.cracks} /></svg>
            {size !== 'sm' ? ob.embers.map((s, i) => <i key={i} className="sv-ob-emb" style={s} />) : null}
            <i className="sv-gloss" />
          </> : v === 'starlight' ? <><Stars seed={card.id + 'p'} n={40} cls="sv-stars-far" /><i className="sv-shoot" /></> : null}
        </div> : null}
        <div className="sv-top">
          <svg viewBox="0 0 16 16" aria-hidden><path d={TYPE_ICON[card.type]} fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
          <span>{kindLabel(card)}</span><span className="sv-tier">{glitch ? t.replace(/e/g, '3').replace(/a/g, '4').replace(/o/g, '0') : t}</span>
        </div>
        <div className="sv-phw">
          <div className={`sv-ph ${photo ? '' : 'is-map'}`}>
            {src ? <img src={src} alt="" loading="lazy" decoding="async" draggable={false} /> : null}
            {glitch && src ? <>
              <img className="g1" src={src} alt="" draggable={false} /><img className="g2" src={src} alt="" draggable={false} />
              {[[22, 7, 6], [58, 4, -8], [71, 9, 4]].map(([top, h, dx]) => (
                <span key={top} className="sv-slice" style={{ top: `${top}%`, height: `${h}%` }}>
                  <img src={src} alt="" draggable={false} style={{ top: `-${(top / h) * 100}%`, height: `${(100 / h) * 100}%`, transform: `translateX(${dx}cqw)` }} />
                </span>
              ))}
            </> : null}
            {foil || v === 'etched' ? <i className="sv-sheen" /> : null}
            {v === 'starlight' ? <Stars seed={card.id} n={28} cls="sv-stars-near" /> : null}
            {ob ? <i className="sv-ob-glass" /> : null}
            {size !== 'sm' && !full ? <span className="sv-co tabular-nums">{glitch ? coords(card.lat, card.lon).replace(/[0-9](?=′)/, '█').replace(/0/g, 'Ø') : coords(card.lat, card.lon)}</span> : null}
            {t === 'Common' && !v ? <svg className="sv-x" viewBox="0 0 20 20" aria-hidden><path d="M10 0v7M10 13v7M0 10h7M13 10h7" /></svg> : null}
            {stamp ? <span className="sv-stamp"><StampSticker stamp={stamp} /></span> : null}
          </div>
        </div>
        <div className="sv-low">
          <h3 className={`sv-nm ${long}`}>{card.label}</h3>
          <p className="sv-sub"><span>{where}</span>{inCountry ? <span>, {inCountry}</span> : null}</p>
          {facts.length ? (
            <dl className="sv-facts tabular-nums">
              {facts.map((f) => <div key={f.key}><dt>{LABEL[f.key]}</dt><dd>{factValue(f)}</dd></div>)}
            </dl>
          ) : null}
          <footer className="sv-ft tabular-nums">
            <svg className="sv-set" viewBox="0 0 84 84" aria-hidden><circle cx="42" cy="42" r="34" fill="none" stroke="currentColor" strokeWidth="7" /><path d="M36 30 42 18l6 12z" fill="currentColor" /><path d="M18 54c8-12 16-18 24-18s16 6 24 18" fill="none" stroke="currentColor" strokeWidth="7" /></svg>
            <span>{setCode(pool, card)}</span>
            {v ? <span className="sv-var">· {glitch ? 'ERR_0x2F' : VARIANT_LABEL[v]}</span> : null}
            {v === 'obsidian' ? <span className="sv-ser sv-ob-one">
                <svg viewBox="0 0 16 16" aria-hidden><path d="M8 1 14.5 5.5 12 15H4L1.5 5.5Z" fill="#0b0b0e" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" /><path d="M1.5 5.5h13M8 1 5.5 5.5 8 15l2.5-9.5Z" fill="none" stroke="currentColor" strokeWidth=".7" opacity=".7" /></svg>
                <b>1 of 1</b>
              </span>
              : showSerial && serial != null ? <span className="sv-ser">No. {fmtInt(serial)}{v && LIMITED[v] ? `/${LIMITED[v]}` : ''}</span> : <span className="sv-ser is-none" />}
            <TierMark tier={t} />
          </footer>
        </div>
        {full ? <i className="sv-sheen sv-full-sheen" /> : null}
        {glitch ? <i className="sv-scan" /> : null}
      </div>
    </Tilt>
  )
}
