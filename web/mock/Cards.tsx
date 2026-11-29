// Card face and back redesign: three directions (2026-11-28), from Card Design Research round 2.
//   /mock/cards.html?d=a  Atlas Plate   (engraved atlas plate: leather border, parchment panel, Cinzel)
//   /mock/cards.html?d=b  Chrome        (sports-card chrome: photo-first, nameplate, facts on the back)
//   /mock/cards.html?d=c  Field Journal (explorer's notebook: mounted print, passport stamp, typewriter facts)
// Shared principles: the photo is the hero; rarity in the finish and edge; one pattern family per kind (town, nature,
// built); a place emblem (the region's outline with a dot, like a team logo); the set on every card ("001 / 434").
// Real pool data and photos. Throwaway.
import { StrictMode, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '../src/index.css'
import './cards.css'
import { RaritySymbol, factValue, kindLabel } from '../src/Card'
import { LogoMark } from '../src/CardBack'
import { countryName, imageUrl, loadDetail, loadPool, regionName, type Fact, type IndexCard, type Pool, type Tier } from '../src/data'

const q = new URLSearchParams(location.search)
const DIR = (q.get('d') || 'a') as 'a' | 'b' | 'c'
const HEX: Record<Tier, string> = { Common: '#a3adbd', Rare: '#4f8ef7', Epic: '#a970f7', Legendary: '#f3b63f', Mythic: '#ff5f8f' }
const LABEL: Record<Fact['key'], string> = {
  population: 'Population', height_m: 'Height', elevation_m: 'Elevation', prominence_m: 'Prominence',
  length_km: 'Length', area_km2: 'Area', temp_c: 'Avg temp',
}
const SERIAL: Record<Tier, string | null> = { Common: null, Rare: '#4,812', Epic: '#312', Legendary: '#27', Mythic: '1 of 1' }
const hasPhoto = (c: IndexCard) => !!c.image && !c.image.includes('minimap')

/** The sample hand: one card per tier, mixing towns, nature and landmarks, and one card with no photo. */
function pickSamples(pool: Pool): IndexCard[] {
  const best = (f: (c: IndexCard) => boolean) => pool.cards.filter((c) => f(c) && c.facts.length >= 2 && c.label.length <= 22).sort((a, b) => (a.num || 9e9) - (b.num || 9e9))[0]
  return [
    best((c) => c.tier === 'Common' && c.type === 'nature' && !hasPhoto(c) && c.region.startsWith('CA-')),
    best((c) => c.tier === 'Rare' && c.type === 'town' && hasPhoto(c) && c.region === 'US-VT'),
    best((c) => c.tier === 'Epic' && c.type === 'nature' && hasPhoto(c) && c.region.startsWith('US-')),
    best((c) => c.tier === 'Legendary' && c.type === 'built' && hasPhoto(c) && c.region === 'US-CA'),
    pool.cards.find((c) => c.label === 'Mount Rushmore')!,
  ].filter(Boolean)
}

// ---------------------------------------------------------------- shared pieces

/** Region outlines for the emblem (mock/regions.json, Natural Earth admin-1, simplified). */
let REGIONS: Promise<Map<string, number[][][]>> | null = null
function regions() {
  REGIONS ??= fetch('/data/region-shapes.json').then((r) => r.json()).then((fc) => {
    const m = new Map<string, number[][][]>()
    for (const f of fc.features) {
      const g = f.geometry
      const polys: number[][][][] = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
      m.set(f.properties.code, polys.map((p) => p[0])) // outer rings only: an emblem, not a survey
    }
    return m
  })
  return REGIONS
}

/** The place emblem: its region's outline with a dot where the place is (like a team logo on a sports card). */
function Emblem({ card, className = '' }: { card: IndexCard; className?: string }) {
  const [rings, setRings] = useState<number[][][] | null>(null)
  useEffect(() => { regions().then((m) => setRings(m.get(card.region) ?? null)) }, [card.region])
  const svg = useMemo(() => {
    if (!rings) return null
    let pts = rings.flat()
    const wrap = Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0])) > 180 // Alaska's Aleutians
    const fix = (lon: number) => (wrap && lon > 0 ? lon - 360 : lon)
    pts = pts.map(([x, y]) => [fix(x), y])
    // keep only the biggest pieces so tiny islands don't shrink the outline
    const area = (r: number[][]) => Math.abs(r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x * y2 - x2 * y }, 0))
    const big = [...rings].sort((a, b) => area(b) - area(a))
    const keep = big.filter((r) => area(r) > area(big[0]) * 0.06).map((r) => r.map(([x, y]) => [fix(x), y]))
    const all = keep.flat()
    const lat0 = (Math.min(...all.map((p) => p[1])) + Math.max(...all.map((p) => p[1]))) / 2
    const k = Math.cos((lat0 * Math.PI) / 180)
    const xs = all.map((p) => p[0] * k), ys = all.map((p) => -p[1])
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
    const s = 84 / Math.max(maxX - minX, maxY - minY)
    const ox = (100 - (maxX - minX) * s) / 2, oy = (100 - (maxY - minY) * s) / 2
    const P = (x: number, y: number) => [ox + (x * k - minX) * s, oy + (-y - minY) * s]
    const d = keep.map((r) => 'M' + r.map(([x, y]) => P(x, y).map((v) => v.toFixed(1)).join(' ')).join('L') + 'Z').join('')
    const [dx, dy] = P(fix(card.lon), card.lat)
    return { d, dx, dy }
  }, [rings, card])
  return (
    <svg viewBox="0 0 100 100" className={`emblem ${className}`} aria-hidden>
      {svg ? <><path d={svg.d} className="emblem-land" /><circle cx={svg.dx} cy={svg.dy} r="6" className="emblem-dot-ring" /><circle cx={svg.dx} cy={svg.dy} r="3.4" className="emblem-dot" /></> : null}
    </svg>
  )
}

/** Pointer tilt and light: sets --rx, --ry, --mx, --my on the card (the shine follows the pointer). */
function Tilt({ className, style, children }: { className: string; style?: CSSProperties; children: ReactNode }) {
  const rest = /cc-breakout/.test(className) && q.get('still') !== '0' ? { '--rx': '7deg', '--ry': '-16deg' } : {}
  style = { ...rest, ...style } as CSSProperties
  const ref = useRef<HTMLDivElement>(null)
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const el = ref.current!, r = el.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height
    el.style.setProperty('--rx', `${((0.5 - y) * 16).toFixed(2)}deg`); el.style.setProperty('--ry', `${((x - 0.5) * 16).toFixed(2)}deg`)
    el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`); el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`)
    el.dataset.on = '1'
  }
  const leave = () => { const el = ref.current!; el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); delete el.dataset.on }
  return <div ref={ref} className={`tilt ${className}`} style={style} onPointerMove={move} onPointerLeave={leave}>{children}</div>
}

function useFlavour(pool: Pool, id: string) {
  const [t, setT] = useState('')
  useEffect(() => { loadDetail(pool, id).then((d) => setT(d?.flavour?.text || '')) }, [pool, id])
  return t
}
function setLine(pool: Pool, card: IndexCard) {
  const sub = card.region.split('-')[1] ?? card.region
  const total = pool.regions[card.region]?.count ?? 0
  return { code: /^\d+$/.test(sub) ? card.region : sub, num: String(card.num || 0).padStart(String(total).length, '0'), total }
}
interface FaceProps { pool: Pool; card: IndexCard }
const where = (pool: Pool, c: IndexCard) => regionName(pool, c.region)

// ---------------------------------------------------------------- A: Atlas Plate

function FaceA({ pool, card }: FaceProps) {
  const flavour = useFlavour(pool, card.id)
  const set = setLine(pool, card)
  const serial = SERIAL[card.tier]
  return (
    <Tilt className={`ca ca-${card.tier.toLowerCase()} kind-${card.type}`} style={{ '--tier': HEX[card.tier] } as CSSProperties}>
      <div className="ca-border">
        <div className="ca-panel">
          <header className="ca-head">
            <h3 className={card.label.length > 16 ? 'long' : ''}>{card.label}</h3>
            <RaritySymbol tier={card.tier} className="ca-sym" />
          </header>
          <p className="ca-sub">{kindLabel(card)} <i>·</i> {where(pool, card)}</p>
          <div className={`ca-photo ${hasPhoto(card) ? '' : 'is-map'}`}>
            <img src={imageUrl(card.image)} alt="" />
            <i className="cn tl" /><i className="cn tr" /><i className="cn bl" /><i className="cn br" />
            {card.tier === 'Mythic' ? <div className="ca-ribbon">One of One</div> : null}
            <div className="ca-emblem"><Emblem card={card} /></div>
          </div>
          <dl className="ca-facts">
            {card.facts.slice(0, 3).map((f) => <div key={f.key}><dt>{LABEL[f.key]}</dt><dd>{factValue(f)}</dd></div>)}
          </dl>
          <p className="ca-flav">{flavour}</p>
          <footer className="ca-foot">
            <span>{set.code} · <b>{set.num}</b> / {set.total.toLocaleString('en-US')}</span>
            {serial ? <span className="ca-serial">{serial}</span> : null}
          </footer>
        </div>
      </div>
      <div className="foil" /><div className="shine" />
    </Tilt>
  )
}
function BackA() {
  return (
    <Tilt className="ca-back">
      <div className="ca-back-grid" />
      <div className="ca-back-rule" />
      <div className="ca-back-mid">
        <div className="ca-back-medal"><LogoMark className="ca-back-logo" /></div>
        <h4>Pull the Planet</h4>
        <p>World Collector</p>
      </div>
      <span className="ca-back-null">0°00′N · 0°00′E</span>
      <div className="shine" />
    </Tilt>
  )
}

// ---------------------------------------------------------------- B: Chrome

function FaceB({ pool, card }: FaceProps) {
  const serial = SERIAL[card.tier]
  return (
    <Tilt className={`cb cb-${card.tier.toLowerCase()} kind-${card.type}`} style={{ '--tier': HEX[card.tier] } as CSSProperties}>
      <div className="cb-chrome">
        <div className={`cb-photo ${hasPhoto(card) ? '' : 'is-map'}`}><img src={imageUrl(card.image)} alt="" /></div>
        <div className="cb-top">
          <span className="cb-gem"><RaritySymbol tier={card.tier} className="cb-sym" /></span>
          {serial ? <span className="cb-serial">{serial}</span> : null}
        </div>
        <div className="cb-plate">
          <div className="cb-plate-text">
            <h3 className={card.label.length > 14 ? 'long' : ''}>{card.label}</h3>
            <p>{kindLabel(card)} · {where(pool, card)}</p>
          </div>
          <div className="cb-badge"><Emblem card={card} /></div>
        </div>
      </div>
      <div className="foil" /><div className="shine" />
    </Tilt>
  )
}
/** B keeps the facts on the back of each card, like sports-card stats; you flip it in the card view. */
function InfoBackB({ pool, card }: FaceProps) {
  const flavour = useFlavour(pool, card.id)
  const set = setLine(pool, card)
  return (
    <Tilt className={`cb cb-info cb-${card.tier.toLowerCase()} kind-${card.type}`} style={{ '--tier': HEX[card.tier] } as CSSProperties}>
      <div className="cb-chrome">
        <div className="cb-info-panel">
          <div className="cb-info-head">
            <div><h3>{card.label}</h3><p>{kindLabel(card)} · {where(pool, card)} · {countryName(pool, card.region)}</p></div>
            <div className="cb-info-emblem"><Emblem card={card} /></div>
          </div>
          <dl className="cb-stats">
            {card.facts.slice(0, 3).map((f) => <div key={f.key}><dt>{LABEL[f.key]}</dt><dd>{factValue(f)}</dd></div>)}
          </dl>
          <p className="cb-flav">{flavour}</p>
          <footer>
            <span>{Math.abs(card.lat).toFixed(2)}°{card.lat >= 0 ? 'N' : 'S'} {Math.abs(card.lon).toFixed(2)}°{card.lon >= 0 ? 'E' : 'W'}</span>
            <span><b>{set.code} {set.num}</b>/{set.total.toLocaleString('en-US')}</span>
          </footer>
        </div>
      </div>
      <div className="shine" />
    </Tilt>
  )
}
function BackB() {
  return (
    <Tilt className="cb-back">
      <div className="cb-back-stripes" />
      <LogoMark className="cb-back-logo" />
      <h4>Pull the<br />Planet</h4>
      <p>North America · Series 1</p>
      <div className="shine" />
    </Tilt>
  )
}

// ---------------------------------------------------------------- C: Field Journal

function FaceC({ pool, card, breakout = false, foil = false, full = false }: FaceProps & { breakout?: boolean; foil?: boolean; full?: boolean }) {
  const flavour = useFlavour(pool, card.id)
  const set = setLine(pool, card)
  const serial = SERIAL[card.tier]
  return (
    <Tilt className={`cc cc-${card.tier.toLowerCase()} kind-${card.type} ${breakout || full ? 'cc-breakout' : ''} ${full ? 'cc-bofull' : ''} ${foil ? 'cc-foil' : ''}`} style={{ '--tier': HEX[card.tier] } as CSSProperties}>
      {RANK_C[card.tier] >= 3 ? <div className="cc-aura" /> : null}
      {RANK_C[card.tier] >= 1 ? <div className="cc-ribbon" /> : null}
      <div className="cc-page">
        {card.tier === 'Rare' ? <SeaChart /> : null}
        {card.tier === 'Epic' ? <StarChart /> : null}
        {card.tier === 'Legendary' ? <div className="cc-fx"><div className="cc-rays" /><CompassRose /><Filigree /></div> : null}
        {card.tier === 'Mythic' ? <div className="cc-fx"><div className="cc-nebula" /><div className="cc-holo" /><div className="cc-parallax"><StarChart dust /></div></div> : null}
        {foil ? <div className="cc-foilfx" /> : null}
        <div className="cc-spine" />
        <div className="cc-body">
          {breakout && !full ? (
            // Breakout, in layers: the photo with its sky inside the frame; the cut-out subject, lined up exactly but
            // not clipped, rising over the frame and the card's top edge, a step nearer the viewer
            <div className="bo-art">
              <div className="bo-window"><img className="bo-bg" src={imageUrl(card.image)} alt="" /></div>
              <img className="bo-pop" src={`/mock-cutouts/${card.id.replace(':', '_')}.png`} alt="" />
              <i className="pc tl" /><i className="pc bl" /><i className="pc br" />
            </div>
          ) : (
            <div className={`cc-print ${hasPhoto(card) ? '' : 'is-map'}`}>
              <img src={imageUrl(card.image)} alt="" />
              {card.tier === 'Rare' ? <><i className="tape t1" /><i className="tape t2" /></>
                : <><i className="pc tl" /><i className="pc tr" /><i className="pc bl" /><i className="pc br" /></>}
            </div>
          )}
          <div className="cc-stamp">
            <Emblem card={card} />
            <svg viewBox="0 0 100 100" className="cc-stamp-ring" aria-hidden>
              <defs><path id={`arc-${card.id}`} d="M50 50 m-38 0 a38 38 0 1 1 76 0 a38 38 0 1 1 -76 0" /></defs>
              <circle cx="50" cy="50" r="47" /><circle cx="50" cy="50" r="30" />
              <text><textPath href={`#arc-${card.id}`}>{`${where(pool, card)} · ${countryName(pool, card.region)} · `.toUpperCase()}</textPath></text>
            </svg>
          </div>
          {card.tier === 'Epic' || card.tier === 'Legendary' || card.tier === 'Mythic' ? (
            <div className="cc-seal"><RaritySymbol tier={card.tier} className="cc-seal-sym" /></div>
          ) : <RaritySymbol tier={card.tier} className="cc-sym" />}
          <h3 className={card.label.length > 16 ? 'long' : ''}>{card.label}</h3>
          <p className="cc-kind">{kindLabel(card)}, {where(pool, card)}</p>
          <table className="cc-facts"><tbody>
            {card.facts.slice(0, 3).map((f) => <tr key={f.key}><th>{LABEL[f.key]}</th><td>{factValue(f)}</td></tr>)}
          </tbody></table>
          <p className="cc-note">{flavour}</p>
          {card.tier === 'Mythic' ? <HoloSticker /> : null}
          <footer className="cc-foot">
            <span>No. {set.num} / {set.total.toLocaleString('en-US')} · {set.code}{foil ? <b className="cc-foiltag">Foil</b> : null}</span>
            {serial ? <span className="cc-serial">{serial}</span> : null}
          </footer>
        </div>
      </div>
      {card.tier === 'Mythic' ? <div className="cc-edge" /> : null}
      {RANK_C[card.tier] >= 3 ? <Sparkles n={12} /> : null}
      <div className="foil" /><div className="shine" />
    </Tilt>
  )
}
const RANK_C: Record<Tier, number> = { Common: 0, Rare: 1, Epic: 2, Legendary: 3, Mythic: 4 }
/** Epic: the page is a night star chart with a constellation (the Big Dipper) in silver; Mythic: star dust. */
const STARS = [[12,14],[22,30],[35,9],[48,22],[61,12],[77,26],[88,10],[15,52],[30,66],[52,58],[70,70],[86,55],[10,86],[27,96],[44,82],[63,92],[80,88],[93,76],[40,40],[57,36],[73,44],[20,120],[38,128],[58,116],[78,124],[90,104],[8,108],[48,104]]
const DIPPER = [[52,112],[60,115],[67,119],[74,118],[80,126],[71,132],[65,126]]
function StarChart({ dust = false }: { dust?: boolean }) {
  return (
    <svg className={`cc-stars ${dust ? 'dust' : ''}`} viewBox="0 0 100 140" preserveAspectRatio="xMidYMid slice" aria-hidden>
      {STARS.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i % 5 === 0 ? 0.9 : 0.5} style={{ animationDelay: `${(i * 0.37) % 3}s` }} />)}
      {dust ? null : <>
        <circle cx="72" cy="122" r="22" className="cc-orbit" /><circle cx="72" cy="122" r="14" className="cc-orbit" />
        <polyline points={DIPPER.map((p) => p.join(',')).join(' ')} className="cc-constellation" />
        {DIPPER.map(([x, y], i) => <circle key={`d${i}`} cx={x} cy={y} r="1.3" className="cc-dipper" />)}
      </>}
    </svg>
  )
}
/** Rare: a pale sea chart. Rhumb lines fan out from a small compass rose, with depth soundings dotted about. */
const SOUNDINGS = [[93, 64, '42'], [52, 126, '28'], [93, 100, '55'], [58, 136, '49']] as const
function SeaChart() {
  return (
    <svg className="cc-sea" viewBox="0 0 100 140" preserveAspectRatio="xMidYMid slice" aria-hidden>
      {Array.from({ length: 32 }, (_, i) => { const a = (i * Math.PI) / 16; return <line key={i} x1="80" y1="122" x2={80 + Math.cos(a) * 160} y2={122 + Math.sin(a) * 160} className={i % 4 === 0 ? 'main' : ''} /> })}
      <g className="rose" transform="translate(80 122)">
        <circle r="13" /><circle r="10" />
        <polygon points="0,-12 2.2,-2.2 12,0 2.2,2.2 0,12 -2.2,2.2 -12,0 -2.2,-2.2" />
      </g>
      {SOUNDINGS.map(([x, y, t]) => <text key={t} x={x} y={y}>{t}</text>)}
    </svg>
  )
}
/** Legendary: gold filigree in the four corners of the page, like an illuminated manuscript. */
function Filigree() {
  const corner = 'M3 46 C3 22 22 3 46 3 M9 46 C9 26 26 9 46 9 M3 3 h16 M3 3 v16 M15 15 c9 0 14 5 14 14 c0 -9 5 -14 14 -14 M15 15 c0 9 5 14 14 14 M29 29 c3 -6 9 -9 15 -8 M29 29 c-6 3 -9 9 -8 15'
  const corners: [string, number, number][] = [['', 0, 0], ['scale(-1,1)', -100, 0], ['scale(1,-1)', 0, -140], ['scale(-1,-1)', -100, -140]]
  return (
    <svg className="cc-filigree" viewBox="0 0 100 140" preserveAspectRatio="none" aria-hidden>
      <defs><linearGradient id="gold-f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff3c4" /><stop offset=".45" stopColor="#d9a441" /><stop offset="1" stopColor="#8a5a12" /></linearGradient></defs>
      {corners.map(([t, x, y], i) => <g key={i} transform={`${t} translate(${x},${y}) scale(.3)`}><path d={corner} /></g>)}
    </svg>
  )
}
/** Legendary: an engraved compass rose watermark that turns slowly behind the text. */
function CompassRose() {
  const pts = Array.from({ length: 16 }, (_, i) => {
    const a = (i * Math.PI) / 8 - Math.PI / 2, r = i % 4 === 0 ? 46 : i % 2 === 0 ? 30 : 14
    return `${50 + Math.cos(a) * r},${50 + Math.sin(a) * r}`
  }).join(' ')
  return (
    <svg className="cc-rose" viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r="48" /><circle cx="50" cy="50" r="40" /><circle cx="50" cy="50" r="8" />
      {Array.from({ length: 72 }, (_, i) => { const a = (i * Math.PI) / 36; const r1 = i % 6 === 0 ? 40 : 44; return <line key={i} x1={50 + Math.cos(a) * r1} y1={50 + Math.sin(a) * r1} x2={50 + Math.cos(a) * 48} y2={50 + Math.sin(a) * 48} /> })}
      <polygon points={pts} />
    </svg>
  )
}
/** Mythic: a round holographic security sticker, "1 of 1". */
function HoloSticker() {
  return (
    <div className="cc-holo-sticker">
      <svg viewBox="0 0 100 100" aria-hidden>
        <defs><path id="holo-arc" d="M50 50 m-36 0 a36 36 0 1 1 72 0 a36 36 0 1 1 -72 0" /></defs>
        <text><textPath href="#holo-arc">AUTHENTIC · ONE OF ONE · AUTHENTIC · ONE OF ONE ·</textPath></text>
      </svg>
      <b>1<small>of</small>1</b>
    </div>
  )
}
/** Legendary and Mythic: twinkling four-point sparkles around the card. */
const SPARK = [[8,6],[92,12],[4,48],[96,40],[10,92],[90,88],[50,2],[48,98],[70,30],[30,62],[86,64],[18,24]]
function Sparkles({ n }: { n: number }) {
  return <>{SPARK.slice(0, n).map(([x, y], i) => <span key={i} className="spk" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${(i * 0.53) % 2.4}s`, '--s': `${i % 3 === 0 ? 7 : 4.5}cqw` } as CSSProperties} />)}</>
}
function BackC() {
  return (
    <Tilt className="cc-back">
      <div className="cc-back-cloth" />
      <div className="cc-back-label">
        <LogoMark className="cc-back-logo" />
        <h4>Field Notes</h4>
        <p>Pull the Planet</p>
      </div>
      <div className="cc-back-band" />
      <div className="shine" />
    </Tilt>
  )
}

// ---------------------------------------------------------------- page

const NAMES = { a: ['Atlas Plate', 'An engraved plate cut from an antique atlas. Matches the Atlas interface.'], b: ['Chrome', 'A modern sports card: the photo fills the card, facts move to the back.'], c: ['Field Journal', "An explorer's notebook page: a mounted print, a passport stamp, typewriter facts."] }

function App() {
  const [pool, setPool] = useState<Pool | null>(null)
  useEffect(() => { loadPool().then(setPool) }, [])
  const hand = useMemo(() => (pool ? pickSamples(pool) : []), [pool])
  useEffect(() => { if (hand.length) setTimeout(() => { document.body.dataset.ready = '1' }, 1500) }, [hand])
  if (!pool) return null
  const Face = DIR === 'a' ? FaceA : DIR === 'b' ? FaceB : FaceC
  const Back = DIR === 'a' ? BackA : DIR === 'b' ? BackB : BackC
  const [name, blurb] = NAMES[DIR]
  return (
    <main className={`page page-${DIR}`}>
      <header className="page-head"><h1>{DIR.toUpperCase()} · {name}</h1><p>{blurb}</p></header>
      <section className="row">
        {hand.map((c) => <div key={c.id} className="slot"><Face pool={pool} card={c} /><span className="cap">{c.tier} · {c.type === 'built' ? 'landmark' : c.type}{hasPhoto(c) ? '' : ' · no photo'}</span></div>)}
        <div className="slot"><Back /><span className="cap">Card back</span></div>
      </section>
      <section className="row row-big">
        <div className="slot big"><Face pool={pool} card={hand[3]} /><span className="cap">Legendary, larger</span></div>
        <div className="slot big"><Face pool={pool} card={hand[4]} /><span className="cap">Mythic, larger</span></div>
        {DIR === 'c' ? <div className="slot big"><FaceC pool={pool} card={hand[4]} breakout /><span className="cap">Mythic · Breakout version (a special roll)</span></div>
          : DIR === 'b' ? <div className="slot big"><InfoBackB pool={pool} card={hand[3]} /><span className="cap">Back of that card (facts), flipped in the card view</span></div>
          : <div className="slot big"><Back /><span className="cap">Card back, larger</span></div>}
      </section>
      {DIR === 'c' ? <Variants pool={pool} hand={hand} /> : null}
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

/** C's versions: Foil for every rarity but Mythic (a Mythic is one copy), and Breakout for Epic and up. */
function Variants({ pool, hand }: { pool: Pool; hand: IndexCard[] }) {
  const epicBo = pool.byId.get('wd:Q1146256')!, legBo = pool.byId.get('wd:Q966263')!
  return (
    <>
      <header className="page-head var-head"><h2>Foil versions</h2><p>The existing foil roll (about 1 in 20 cards, every rarity but Mythic): the page itself turns holographic, the photo stays clean.</p></header>
      <section className="row row-var">
        {hand.slice(0, 4).map((c) => <div key={c.id} className="slot"><FaceC pool={pool} card={c} foil /><span className="cap">{c.tier} · Foil</span></div>)}
      </section>
      <header className="page-head var-head"><h2>Breakout versions</h2><p>A small extra chance on any Epic, Legendary or Mythic: the subject rises out of the card.</p></header>
      <section className="row row-var row-bo">
        <div className="slot"><FaceC pool={pool} card={epicBo} breakout /><span className="cap">Epic · Breakout</span></div>
        <div className="slot"><FaceC pool={pool} card={legBo} breakout /><span className="cap">Legendary · Breakout</span></div>
        <div className="slot"><FaceC pool={pool} card={hand[4]} breakout /><span className="cap">Mythic · Breakout</span></div>
      </section>
      <header className="page-head var-head"><h2>Breakout, full photo</h2><p>The same version without the cut-out: the whole photo lifts out of the card as a print, overhanging the top edge.</p></header>
      <section className="row row-var row-bo">
        <div className="slot"><FaceC pool={pool} card={epicBo} full /><span className="cap">Epic · Breakout (full photo)</span></div>
        <div className="slot"><FaceC pool={pool} card={legBo} full /><span className="cap">Legendary · Breakout (full photo)</span></div>
        <div className="slot"><FaceC pool={pool} card={hand[4]} full /><span className="cap">Mythic · Breakout (full photo)</span></div>
      </section>
    </>
  )
}
