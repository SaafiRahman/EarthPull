// The globe-free home page (developer, 2026-12-05: "design a new main page without a globe in it"; redesigned the same
// day after "all the boxes are different size. They're not lined up properly"). It fills the middle of the map page,
// between the Shop (left) and the quests (right), and swaps with the globe (useGlobeSwap in globeSetting.ts).
//
// One grid, one panel, one row. Six columns:
//   row 1  Latest finds (4 columns): five portrait photos of equal size  |  On the globe (2): the drawn globe
//   row 2  Collection (2)  |  Where you've been (2)  |  Your rarest (2)
// Every panel has the same header (title, a quiet value or link on the right). The three lower panels each hold
// exactly five rows of the same height and the same shape (a 32 px mark, a label over a smaller line, a value on the
// right), padded with empty rows when there's less, so their rows line up across the page. The grid follows the width
// of its own area (container queries), not the window. Nothing is WebGL or animated on its own; the globe is a static
// SVG. Styles in hud.css (.hm-*).
import { useMemo, type CSSProperties, type ReactNode } from 'react'
import { TIERS, countryName, imageUrl, regionName, variantRank, type Pool, type Tier } from './data'
import type { OwnedCard } from './Collection'
import { TIER_HEX } from './Survey'

const ORDER: Record<Tier, number> = { Common: 0, Rare: 1, Epic: 2, Legendary: 3, Mythic: 4 }
const n = (x: number) => x.toLocaleString('en-US')
const POOL_SIZE = 86371
const ROWS = 5, LATEST = 5

/** Your places on a small drawn globe, from the spot the real globe settles on (99°W, 41°N). */
function MiniGlobe({ owned }: { owned: OwnedCard[] }) {
  const R = 96, C = 100, lon0 = -99 * Math.PI / 180, lat0 = 41 * Math.PI / 180
  const proj = (lon: number, lat: number): [number, number] | null => {
    const l = lon * Math.PI / 180 - lon0, p = lat * Math.PI / 180
    if (Math.sin(lat0) * Math.sin(p) + Math.cos(lat0) * Math.cos(p) * Math.cos(l) < 0) return null // far side
    return [C + R * Math.cos(p) * Math.sin(l), C - R * (Math.cos(lat0) * Math.sin(p) - Math.sin(lat0) * Math.cos(p) * Math.cos(l))]
  }
  const lines = useMemo(() => {
    const out: string[] = []
    const path = (pts: ([number, number] | null)[]) => {
      let d = '', pen = false
      for (const q of pts) { if (!q) { pen = false; continue } d += `${pen ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`; pen = true }
      if (d) out.push(d)
    }
    for (let lon = -180; lon < 180; lon += 30) path(Array.from({ length: 37 }, (_, i) => proj(lon, -90 + i * 5)))
    for (let lat = -60; lat <= 60; lat += 30) path(Array.from({ length: 73 }, (_, i) => proj(-180 + i * 5, lat)))
    return out
  }, [])
  const dots = useMemo(() => [...owned].sort((a, b) => ORDER[a.card.tier] - ORDER[b.card.tier])
    .map((o) => ({ o, at: proj(o.card.lon, o.card.lat) })).filter((d) => d.at), [owned])
  return (
    <svg className="hm-globe-art" viewBox="0 0 200 200" aria-hidden>
      <defs>
        <radialGradient id="hm-sea" cx="36%" cy="32%" r="78%"><stop offset="0" stopColor="#3b4c57" /><stop offset=".65" stopColor="#25313a" /><stop offset="1" stopColor="#1b2228" /></radialGradient>
      </defs>
      <circle cx={C} cy={C} r={R} fill="url(#hm-sea)" />
      {lines.map((d, i) => <path key={i} d={d} fill="none" stroke="rgba(236,236,234,.08)" strokeWidth=".6" />)}
      {dots.map(({ o, at }) => <circle key={o.key} cx={at![0]} cy={at![1]} r={ORDER[o.card.tier] >= 3 ? 2.4 : 1.5} fill={TIER_HEX[o.card.tier]} opacity={ORDER[o.card.tier] >= 2 ? 1 : 0.7} />)}
      <circle cx={C} cy={C} r={R} fill="none" stroke="rgba(236,236,234,.16)" />
    </svg>
  )
}

/** A panel: the one header every panel shares, then its body. */
function Panel({ title, aside, className = '', children }: { title: string; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`hm-panel ${className}`} aria-label={title}>
      <header className="hm-ph"><h2>{title}</h2>{aside}</header>
      {children}
    </section>
  )
}

/** The one row: a mark, a label over a smaller line, a value. `bar` (0-1) draws a thin share line under the label. */
function Row({ mark, label, sub, value, bar, color, onClick }: {
  mark: ReactNode; label: ReactNode; sub?: ReactNode; value?: ReactNode; bar?: number; color?: string; onClick?: () => void
}) {
  const body = (<>
    <span className="hm-mark">{mark}</span>
    <span className="hm-txt"><b>{label}</b>{sub ? <small>{sub}</small> : null}{bar != null ? <i className="hm-bar" aria-hidden><i style={{ width: `${Math.max(2, bar * 100)}%` }} /></i> : null}</span>
    <span className="hm-val tabular-nums">{value}</span>
  </>)
  const style = color ? ({ '--c': color } as CSSProperties) : undefined
  return <li className="hm-row" style={style}>{onClick ? <button className="hm-row-in" onClick={onClick}>{body}</button> : <div className="hm-row-in">{body}</div>}</li>
}
const pad = (k: number) => Array.from({ length: Math.max(0, ROWS - k) }, (_, i) => <li key={`pad${i}`} className="hm-row is-empty" aria-hidden><div className="hm-row-in"><span className="hm-mark" /><span className="hm-txt" /></div></li>)

export function Home({ pool, owned, found, onOpen, onAtlas, onGlobe, waiting }: {
  pool: Pool; /** one per place, best copy first */ owned: OwnedCard[]; /** places discovered, sold ones too */ found: number
  onOpen: (o: OwnedCard) => void; onAtlas: () => void; /** show the globe */ onGlobe: () => void; /** the globe is loading behind */ waiting?: boolean
}) {
  const s = useMemo(() => {
    const byTier = { Common: 0, Rare: 0, Epic: 0, Legendary: 0, Mythic: 0 } as Record<Tier, number>
    const regions = new Map<string, number>(), countries = new Set<string>()
    for (const o of owned) {
      byTier[o.card.tier]++
      regions.set(o.card.region, (regions.get(o.card.region) ?? 0) + 1)
      countries.add(countryName(pool, o.card.region))
    }
    const where = [...regions].sort((a, b) => b[1] - a[1]).slice(0, ROWS)
    const latest = [...owned].sort((a, b) => b.at - a.at).slice(0, LATEST)
    const rarest = [...owned].sort((a, b) => ORDER[b.card.tier] - ORDER[a.card.tier] || variantRank(b.variant) - variantRank(a.variant) || Number(b.foil) - Number(a.foil)).slice(0, ROWS)
    return { byTier, where, countries: countries.size, regions: regions.size, latest, rarest }
  }, [owned, pool])
  const most = Math.max(1, ...TIERS.map((t) => s.byTier[t]))
  return (
    <div className="hm">
      <header className="hm-head">
        <h1>Your expedition</h1>
        <p className="tabular-nums">{found
          ? <><b>{n(found)}</b> of {n(POOL_SIZE)} places · {n(s.countries)} {s.countries === 1 ? 'country' : 'countries'} · {n(s.regions)} states and provinces</>
          : 'Open a pack to find your first places.'}</p>
      </header>

      <div className="hm-grid">
        <Panel title="Latest finds" className="hm-latest" aside={<button className="hm-link" onClick={onAtlas}>Open the Atlas</button>}>
          <ul className="hm-cards">
            {Array.from({ length: LATEST }, (_, i) => s.latest[i]).map((o, i) => o ? (
              <li key={o.key} style={{ '--c': TIER_HEX[o.card.tier] } as CSSProperties}>
                <button className="hm-card" onClick={() => onOpen(o)}>
                  <span className="hm-photo">{o.card.image ? <img src={imageUrl(o.card.image)} alt="" loading="lazy" decoding="async" /> : null}</span>
                  <b>{o.card.label}</b>
                  <small>{o.card.tier} · {regionName(pool, o.card.region)}</small>
                </button>
              </li>
            ) : <li key={`e${i}`} className="is-empty" aria-hidden><span className="hm-card"><span className="hm-photo" /></span></li>)}
          </ul>
        </Panel>

        <Panel title="On the globe" className="hm-globe" aside={<span className="hm-aside tabular-nums">{n(owned.length)} pinned</span>}>
          <div className="hm-globe-body"><MiniGlobe owned={owned} /></div>
          <button className={`hm-go ${waiting ? 'is-wait' : ''}`} onClick={onGlobe} disabled={waiting}>{waiting ? 'Loading globe…' : 'Show globe'}</button>
        </Panel>

        <Panel title="Collection" aside={<span className="hm-aside tabular-nums">{n(owned.length)} held</span>}>
          <ol className="hm-rows">
            {[...TIERS].reverse().map((t) => (
              <Row key={t} color={TIER_HEX[t]} mark={<i className="hm-swatch" />} label={t} bar={s.byTier[t] / most} value={n(s.byTier[t])} />
            ))}
          </ol>
        </Panel>

        <Panel title="Where you've been" aside={<span className="hm-aside tabular-nums">{n(s.regions)} total</span>}>
          <ol className="hm-rows">
            {s.where.map(([code, k], i) => (
              <Row key={code} mark={<span className="hm-rank tabular-nums">{i + 1}</span>} label={regionName(pool, code)} sub={countryName(pool, code)} value={n(k)} />
            ))}
            {pad(s.where.length)}
          </ol>
        </Panel>

        <Panel title="Your rarest">
          <ol className="hm-rows">
            {s.rarest.map((o) => (
              <Row key={o.key} color={TIER_HEX[o.card.tier]} onClick={() => onOpen(o)}
                mark={<span className="hm-thumb">{o.card.image ? <img src={imageUrl(o.card.image)} alt="" loading="lazy" decoding="async" /> : null}</span>}
                label={o.card.label} sub={regionName(pool, o.card.region)} value={<span className="hm-tier">{o.card.tier}</span>} />
            ))}
            {pad(s.rarest.length)}
          </ol>
        </Panel>
      </div>
    </div>
  )
}
