// The globe-free home page (developer, 2026-12-05: "design a new main page without a globe in it", and the globe
// toggle swaps between the two). The map page's Shop, quests and top bar stay where they are; this fills the middle
// where the globe would be: your expedition so far, the latest finds as cards, where you've been, your rarest, and a
// small drawn globe of your places that opens the real one. Nothing here is WebGL or animated on its own (the point of
// the light version), and the little globe is a static SVG. Styles in hud.css (.hm-*).
import { useMemo, type CSSProperties } from 'react'
import { TIERS, countryName, imageUrl, regionName, variantRank, type Pool, type Tier } from './data'
import type { OwnedCard } from './Collection'
import { TIER_HEX } from './Survey'

const ORDER: Record<Tier, number> = { Common: 0, Rare: 1, Epic: 2, Legendary: 3, Mythic: 4 }
const n = (x: number) => x.toLocaleString('en-US')
const POOL_SIZE = 86371

/** Your places on a small drawn globe, from the same spot the real globe settles on (99°W, 41°N). */
function MiniGlobe({ owned }: { owned: OwnedCard[] }) {
  const R = 90, C = 100, lon0 = -99 * Math.PI / 180, lat0 = 41 * Math.PI / 180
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
        <radialGradient id="hm-sea" cx="38%" cy="34%" r="75%"><stop offset="0" stopColor="#3a4f5c" /><stop offset=".7" stopColor="#22303a" /><stop offset="1" stopColor="#1a2229" /></radialGradient>
      </defs>
      <circle cx={C} cy={C} r={R} fill="url(#hm-sea)" />
      {lines.map((d, i) => <path key={i} d={d} fill="none" stroke="rgba(236,236,234,.09)" strokeWidth=".7" />)}
      {dots.map(({ o, at }) => <circle key={o.key} cx={at![0]} cy={at![1]} r={ORDER[o.card.tier] >= 3 ? 2.6 : 1.6} fill={TIER_HEX[o.card.tier]} opacity={ORDER[o.card.tier] >= 2 ? 1 : 0.75} />)}
      <circle cx={C} cy={C} r={R} fill="none" stroke="rgba(236,236,234,.18)" />
    </svg>
  )
}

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
    const where = [...regions].sort((a, b) => b[1] - a[1]).slice(0, 6)
    const latest = [...owned].sort((a, b) => b.at - a.at).slice(0, 6)
    const rarest = [...owned].sort((a, b) => ORDER[b.card.tier] - ORDER[a.card.tier] || variantRank(b.variant) - variantRank(a.variant) || Number(b.foil) - Number(a.foil)).slice(0, 4)
    return { byTier, where, countries: countries.size, regions: regions.size, latest, rarest }
  }, [owned, pool])
  const sum = Math.max(1, owned.length)
  return (
    <div className="hm">
      <header className="hm-head">
        <h1>Your expedition</h1>
        <p>{found ? `${n(s.countries)} ${s.countries === 1 ? 'country' : 'countries'} · ${n(s.regions)} states and provinces` : 'Open a pack to find your first places.'}</p>
      </header>

      <div className="hm-hero">
        <section className="h-panel hm-count" aria-label="Places found">
          <div className="hm-big"><b className="tabular-nums">{n(found)}</b><span>of {n(POOL_SIZE)} places found</span></div>
          <i className="hm-bar" aria-hidden>{TIERS.map((t) => s.byTier[t] ? <i key={t} style={{ flexGrow: s.byTier[t] / sum, background: TIER_HEX[t] }} /> : null)}</i>
          <ul className="hm-tiers">
            {TIERS.map((t) => (
              <li key={t} style={{ '--c': TIER_HEX[t] } as CSSProperties} className={s.byTier[t] ? '' : 'is-none'}>
                <i aria-hidden /><b className="tabular-nums">{n(s.byTier[t])}</b><span>{t}</span>
              </li>
            ))}
          </ul>
        </section>
        <button className={`h-panel hm-globe press ${waiting ? 'is-wait' : ''}`} onClick={onGlobe} disabled={waiting} aria-label="Show your places on the globe">
          <MiniGlobe owned={owned} />
          <span className="hm-globe-txt"><b>See them on the globe</b><span>Every place you've found, pinned where it is</span><em>{waiting ? 'Loading globe…' : 'Show globe'}</em></span>
        </button>
      </div>

      {s.latest.length ? (
        <section className="hm-sec" aria-label="Latest finds">
          <div className="hm-sec-head"><h2>Latest finds</h2><button onClick={onAtlas}>Open the Atlas</button></div>
          <ul className="hm-cards">
            {s.latest.map((o, i) => (
              <li key={o.key} style={{ '--c': TIER_HEX[o.card.tier], '--i': i } as CSSProperties}>
                <button className="hm-card press" onClick={() => onOpen(o)}>
                  <span className="hm-card-img">{o.card.image ? <img src={imageUrl(o.card.image)} alt="" loading="lazy" decoding="async" /> : null}</span>
                  <b>{o.card.label}</b>
                  <span>{o.card.tier}{o.foil || o.variant ? ' · special' : ''} · {regionName(pool, o.card.region)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {owned.length ? (
        <div className="hm-two">
          <section className="h-panel hm-sec hm-where" aria-label="Where you've been">
            <h2>Where you've been</h2>
            <ol>
              {s.where.map(([code, k]) => (
                <li key={code}><span>{regionName(pool, code)}<small>{countryName(pool, code)}</small></span>
                  <i aria-hidden><i style={{ width: `${(k / s.where[0][1]) * 100}%` }} /></i><b className="tabular-nums">{n(k)}</b></li>
              ))}
            </ol>
          </section>
          <section className="h-panel hm-sec hm-rarest" aria-label="Your rarest">
            <h2>Your rarest</h2>
            <ol>
              {s.rarest.map((o) => (
                <li key={o.key} style={{ '--c': TIER_HEX[o.card.tier] } as CSSProperties}>
                  <button className="press" onClick={() => onOpen(o)}>
                    <span className="hm-r-img">{o.card.image ? <img src={imageUrl(o.card.image)} alt="" loading="lazy" decoding="async" /> : null}</span>
                    <span className="hm-r-txt"><b>{o.card.label}</b><small>{regionName(pool, o.card.region)}</small></span>
                    <em>{o.card.tier}</em>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        </div>
      ) : null}
    </div>
  )
}
