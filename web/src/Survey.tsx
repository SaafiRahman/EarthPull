// Survey-sheet cards (full redesign, 2026-12-03; mock-ups on the design canvas, "Cards and packs" page: "The new card",
// "Every rarity"). A big photo on survey paper. Rarity climbs in steps: Common plain paper with a hairline edge; Rare
// a thin blue frame and a survey grid; Epic a purple metal frame, contour lines and corner marks; Legendary a gold
// foil frame with a sheen and cream paper; Mythic a turning rainbow frame, pearl paper and sparkles. The top band and
// the frame are one piece of metal; the name, facts and footer sit on the paper. Foil adds a rainbow sheen over the
// photo. Other variants (reverse foil, etched, starlight, full art, glitched, gold, Obsidian) come in the next stage.
import { useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { StampSticker, factValue, fmtInt, kindLabel, type Stamp } from './Card'
import { regionName, imageUrl, type Fact, type IndexCard, type Pool, type Tier } from './data'
import './survey.css'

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

export function SurveyFace({ pool, card, serial, stamp, foil = false, size = 'md', showSerial = true }: {
  pool: Pool; card: IndexCard; serial: number | null; stamp?: Stamp; foil?: boolean
  size?: 'sm' | 'md' | 'lg'; showSerial?: boolean; breakout?: boolean
}) {
  const t = card.tier, tl = t.toLowerCase()
  const photo = !!card.image && !card.image.includes('minimap')
  const facts = card.facts.slice(0, 2)
  const long = card.label.length > 26 ? 'is-xlong' : card.label.length > 17 ? 'is-long' : ''
  const where = regionName(pool, card.region)
  return (
    <Tilt className={`sv sv-${tl} sv-${size} ${foil ? 'sv-foil' : ''}`}
      label={`${card.label}, ${t}${foil ? ' foil' : ''}${showSerial && serial != null ? `, number ${serial}` : ''}`}>
      {t === 'Legendary' || t === 'Mythic' ? <i className="sv-fsheen" /> : null}
      <div className="sv-in">
        <div className="sv-paper">
          {t === 'Rare' ? <i className="sv-grid" /> : null}
          {t === 'Epic' || t === 'Legendary' || t === 'Mythic' ? <svg className="sv-pat" viewBox="0 0 200 280" preserveAspectRatio="xMidYMid slice" aria-hidden><path d={CONTOURS} /></svg> : null}
          {t === 'Epic' || t === 'Legendary' || t === 'Mythic' ? <><i className="sv-cor tl" /><i className="sv-cor tr" /><i className="sv-cor bl" /><i className="sv-cor br" /></> : null}
          {t === 'Mythic' ? [[8, 4], [88, 30], [12, 62], [90, 70], [50, 95]].map(([x, y], i) => <i key={i} className="sv-spark" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * 0.45}s` }} />) : null}
        </div>
        <div className="sv-top">
          <svg viewBox="0 0 16 16" aria-hidden><path d={TYPE_ICON[card.type]} fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
          <span>{kindLabel(card)}</span><span className="sv-tier">{t}</span>
        </div>
        <div className="sv-phw">
          <div className={`sv-ph ${photo ? '' : 'is-map'}`}>
            {card.image ? <img src={imageUrl(card.image)} alt="" loading="lazy" decoding="async" draggable={false} /> : null}
            {foil ? <i className="sv-sheen" /> : null}
            {size !== 'sm' ? <span className="sv-co tabular-nums">{coords(card.lat, card.lon)}</span> : null}
            {t === 'Common' && !foil ? <svg className="sv-x" viewBox="0 0 20 20" aria-hidden><path d="M10 0v7M10 13v7M0 10h7M13 10h7" /></svg> : null}
            {stamp ? <span className="sv-stamp"><StampSticker stamp={stamp} inline /></span> : null}
          </div>
        </div>
        <h3 className={`sv-nm ${long}`}>{card.label}</h3>
        <p className="sv-sub">{where}</p>
        {facts.length ? (
          <dl className="sv-facts tabular-nums">
            {facts.map((f) => <div key={f.key}><dt>{LABEL[f.key]}</dt><dd>{factValue(f)}</dd></div>)}
          </dl>
        ) : null}
        <footer className="sv-ft tabular-nums">
          <svg className="sv-set" viewBox="0 0 84 84" aria-hidden><circle cx="42" cy="42" r="34" fill="none" stroke="currentColor" strokeWidth="7" /><path d="M36 30 42 18l6 12z" fill="currentColor" /><path d="M18 54c8-12 16-18 24-18s16 6 24 18" fill="none" stroke="currentColor" strokeWidth="7" /></svg>
          <span>{setCode(pool, card)}</span>
          {foil ? <span className="sv-var">· Foil</span> : null}
          {showSerial && serial != null ? <span className="sv-ser">No. {fmtInt(serial)}</span> : <span className="sv-ser is-none" />}
          <TierMark tier={t} />
        </footer>
      </div>
    </Tilt>
  )
}
