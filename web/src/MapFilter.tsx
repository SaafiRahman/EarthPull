// Filter the cards on the globe (developer, 2026-12-04: "filter what cards are shown on the globe view"). A Filter
// button in the map's top bar opens a small panel: rarities, place types, only Foils and variants, only starred. Only
// the globe changes; the Atlas, the progress bar and Latest finds keep every card. Kept in this browser.
import { useEffect, useRef, useState } from 'react'
import { TIERS, type CardType, type Tier } from './data'
import type { OwnedCard } from './Collection'

export interface MapFilter { tiers: Tier[]; types: CardType[]; special: boolean; starred: boolean }
export const NO_FILTER: MapFilter = { tiers: [], types: [], special: false, starred: false }
const TYPES: [CardType, string][] = [['town', 'Towns'], ['built', 'Landmarks'], ['nature', 'Nature']]
const KEY = 'ptp-map-filter'

export const isFiltered = (f: MapFilter) => !!(f.tiers.length || f.types.length || f.special || f.starred)

/** The cards that pass the filter (an empty list of tiers or types means all of them) */
export function applyFilter(owned: OwnedCard[], f: MapFilter): OwnedCard[] {
  if (!isFiltered(f)) return owned
  return owned.filter((o) => (!f.tiers.length || f.tiers.includes(o.card.tier)) && (!f.types.length || f.types.includes(o.card.type))
    && (!f.special || o.foil || !!o.variant) && (!f.starred || o.each.some((c) => c.fav)))
}

export function useMapFilter(): [MapFilter, (f: MapFilter) => void] {
  const [f, setF] = useState<MapFilter>(() => {
    try { return { ...NO_FILTER, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return NO_FILTER }
  })
  const set = (next: MapFilter) => {
    setF(next)
    try { if (isFiltered(next)) localStorage.setItem(KEY, JSON.stringify(next)); else localStorage.removeItem(KEY) } catch { /* this visit only */ }
  }
  return [f, set]
}

const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])

export function MapFilterButton({ filter, onChange, shown, total, live }: { filter: MapFilter; onChange: (f: MapFilter) => void; shown: number; total: number; /** the real game: stars exist */ live: boolean }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('pointerdown', away); window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('pointerdown', away); window.removeEventListener('keydown', esc) }
  }, [open])
  const on = isFiltered(filter)
  const n = filter.tiers.length + filter.types.length + Number(filter.special) + Number(filter.starred)
  return (
    <div className="mf" ref={box}>
      <button className={`mf-btn h-panel press ${on ? 'is-on' : ''}`} onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={on ? `Filter the map, ${n} on` : 'Filter the map'}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><path d="M3 5h18l-7 8v6l-4-2v-4z" /></svg>
        <span>Filter</span>{on ? <b className="mf-n">{n}</b> : null}
      </button>
      {open ? (
        <div className="mf-panel h-panel rise" role="dialog" aria-label="Filter the map">
          <header><h2>Show on the map</h2>{on ? <button className="mf-clear" onClick={() => onChange(NO_FILTER)}>Show all</button> : null}</header>
          <h3>Rarity</h3>
          <div className="at-chips">
            {TIERS.map((t) => (
              <button key={t} className={`press ${filter.tiers.includes(t) ? 'on' : ''}`} aria-pressed={filter.tiers.includes(t)} onClick={() => onChange({ ...filter, tiers: flip(filter.tiers, t) })}>
                <i className={`at-dot at-dot-${t.toLowerCase()}`} />{t}
              </button>
            ))}
          </div>
          <h3>Type</h3>
          <div className="at-chips">
            {TYPES.map(([t, label]) => (
              <button key={t} className={`press ${filter.types.includes(t) ? 'on' : ''}`} aria-pressed={filter.types.includes(t)} onClick={() => onChange({ ...filter, types: flip(filter.types, t) })}>{label}</button>
            ))}
          </div>
          <h3>Only</h3>
          <div className="at-chips">
            <button className={`press ${filter.special ? 'on' : ''}`} aria-pressed={filter.special} onClick={() => onChange({ ...filter, special: !filter.special })}>Foils & variants</button>
            {live ? <button className={`press ${filter.starred ? 'on' : ''}`} aria-pressed={filter.starred} onClick={() => onChange({ ...filter, starred: !filter.starred })}>Starred</button> : null}
          </div>
          <p className="mf-count tabular-nums">{on ? `Showing ${shown.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} places` : `Showing all ${total.toLocaleString('en-US')} places`}</p>
        </div>
      ) : null}
    </div>
  )
}
