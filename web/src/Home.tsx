// The globe-free home page (developer, 2026-12-05: "design a new main page without a globe in it"). Third version,
// built from the mock the developer picked ("Shop and your finds", after "the shop should have a bigger presence in the
// globeless view"): with the globe off, the Shop widens to about two thirds of the space between the side menu and the
// quests (CSS only: `.atlas-root.is-home .h-packs` in hud.css) and this page is the rest, one panel of your latest
// finds beside it. It swaps with the globe (useGlobeSwap in globeSetting.ts).
//
// The list shows as many whole rows as fit the panel's height (a grid whose rows past the last that fits are zero
// high), so a row is never cut in half. Styles in hud.css (.hm-*).
import { useMemo, type CSSProperties } from 'react'
import { countryName, imageUrl, regionName, type Pool } from './data'
import type { OwnedCard } from './Collection'
import { TIER_HEX } from './Survey'
import { LegalLinks } from './Legal'

const n = (x: number) => x.toLocaleString('en-US')
const POOL_SIZE = 86371
const LATEST = 12

export function Home({ pool, owned, found, onOpen, onAtlas, onGlobe, waiting }: {
  pool: Pool; /** one per place, best copy first */ owned: OwnedCard[]; /** places discovered, sold ones too */ found: number
  onOpen: (o: OwnedCard) => void; onAtlas: () => void; /** show the globe */ onGlobe: () => void; /** the globe is loading behind */ waiting?: boolean
}) {
  const latest = useMemo(() => [...owned].sort((a, b) => b.at - a.at).slice(0, LATEST), [owned])
  const countries = useMemo(() => new Set(owned.map((o) => countryName(pool, o.card.region))).size, [owned, pool])
  return (
    <div className="hm">
      <section className="hm-panel" aria-label="Latest finds">
        <header className="hm-ph"><h2>Latest finds</h2>{owned.length ? <button className="hm-link" onClick={onAtlas}>Open the Atlas</button> : null}</header>
        {latest.length ? (
          <ol className="hm-list">
            {latest.map((o) => (
              <li key={o.key} style={{ '--c': TIER_HEX[o.card.tier] } as CSSProperties}>
                <button className="hm-find" onClick={() => onOpen(o)}>
                  <span className="hm-thumb">{o.card.image ? <img src={imageUrl(o.card.image)} alt="" loading="lazy" decoding="async" /> : null}</span>
                  <span className="hm-txt"><b>{o.card.label}</b><small><em>{o.card.tier} · </em>{regionName(pool, o.card.region)}</small></span>
                  <span className="hm-tier">{o.card.tier}</span>
                </button>
              </li>
            ))}
          </ol>
        ) : <p className="hm-empty">Nothing yet. Open a pack and the places you find show up here.</p>}
        <footer className="hm-foot">
          <p className="tabular-nums">{found ? <><b>{n(found)}</b> of {n(POOL_SIZE)} places · {n(countries)} {countries === 1 ? 'country' : 'countries'}</> : `${n(POOL_SIZE)} places to find`}</p>
          <button className={`hm-go ${waiting ? 'is-wait' : ''}`} onClick={onGlobe} disabled={waiting}>{waiting ? 'Loading globe…' : 'Show globe'}</button>
        </footer>
      </section>
      <LegalLinks className="hm-legal" />
    </div>
  )
}
