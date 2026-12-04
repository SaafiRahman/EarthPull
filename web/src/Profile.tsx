// The player's own page (developer, 2026-12-03: "make a profile page too", "I want milestones anyways"). The game is
// anonymous, so nobody else sees it. Mock-up: Screens page, "Profile". Milestones are worked out from the cards owned,
// so they need no server. Still to come: "your best three" (picked in the Atlas), moving home, Stamps history.
import { useEffect, type CSSProperties, type ReactNode } from 'react'
import type { OwnedCard } from './Collection'
import { TIERS, distanceKm, type Pool, type Tier } from './data'
import type { GameState } from './game'
import { SettingsRows } from './Hud'
import { TIER_HEX } from './Survey'

export const STATES = 'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ')

export interface Milestone { id: string; mark: string; title: string; sub: string; got: boolean; colour: string; progress?: string }

/** Every milestone, done or not, from the places owned. */
export function milestones(pool: Pool, state: GameState, owned: OwnedCard[]): Milestone[] {
  const places = new Set(owned.map((o) => o.card.id))
  const tiers = new Set(owned.map((o) => o.card.tier))
  const countries = new Set(owned.map((o) => pool.regions[o.card.region]?.country ?? o.card.region.slice(0, 2)))
  const states = new Set(owned.filter((o) => o.card.region.startsWith('US-')).map((o) => o.card.region.slice(3)).filter((s) => STATES.includes(s)))
  const home = state.hometown
  const near = home ? owned.filter((o) => distanceKm(home.lat, home.lon, o.card.lat, o.card.lon) <= 50).length : 0
  const firstMythic = owned.filter((o) => o.card.tier === 'Mythic').sort((a, b) => a.at - b.at)[0]
  return [
    { id: 'first100', mark: '100', title: 'First 100', sub: 'places found', got: places.size >= 100, colour: '#ff7a3d', progress: `${Math.min(places.size, 100)} of 100` },
    { id: 'mythic', mark: '★', title: 'First Mythic', sub: firstMythic ? firstMythic.card.label : 'pull a Mythic', got: !!firstMythic, colour: '#ff8fb1' },
    { id: 'rainbow', mark: '5', title: 'Every rarity', sub: 'one of each rarity', got: TIERS.every((t) => tiers.has(t)), colour: '#a970f7', progress: `${tiers.size} of 5` },
    { id: 'home', mark: '10', title: 'Close to home', sub: '10 places within 50 km of home', got: near >= 10, colour: '#4fc7b5', progress: home ? `${Math.min(near, 10)} of 10` : 'no home set' },
    { id: 'countries', mark: '9', title: 'Nine countries', sub: 'places in 9 countries', got: countries.size >= 9, colour: '#4f8ef7', progress: `${Math.min(countries.size, 9)} of 9` },
    { id: 'states', mark: 'US', title: 'Every state', sub: 'a place in all 50 states', got: states.size >= 50, colour: '#f3b63f', progress: `${states.size} of 50` },
  ]
}

export function Profile({ pool, state, owned, onClose, account, name }: {
  pool: Pool; state: GameState; owned: OwnedCard[]; onClose: () => void; account: ReactNode; /** the username, real game */ name?: string
}) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  const counts = { Common: 0, Rare: 0, Epic: 0, Legendary: 0, Mythic: 0 } as Record<Tier, number>
  for (const o of owned) counts[o.card.tier]++
  const totals = { Common: 0, Rare: 0, Epic: 0, Legendary: 0, Mythic: 0 } as Record<Tier, number>
  for (const c of pool.cards) totals[c.tier]++
  const countries = new Set(owned.map((o) => pool.regions[o.card.region]?.country ?? o.card.region.slice(0, 2))).size
  const allCountries = new Set(pool.cards.map((c) => pool.regions[c.region]?.country ?? c.region.slice(0, 2))).size
  const special = state.owned.filter((o) => o.foil).length
  const first = state.owned.reduce((m, o) => Math.min(m, o.at), Infinity)
  const ms = milestones(pool, state, owned)
  const done = ms.filter((m) => m.got).length
  const stat = (v: number, l: string) => <div><b className="tabular-nums">{v.toLocaleString('en-US')}</b><span>{l}</span></div>

  return (
    <div className="h-page" role="dialog" aria-label="Profile">
      <div className="h-page-in h-profile">
        <div className="h-main">
          <header className="h-page-head">
            <div><h1>{name ?? 'Your atlas'}</h1>
              <p>{Number.isFinite(first) ? `Collecting since ${new Date(first).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Your first pack is waiting'}
                {state.hometown ? ` · Home: ${state.hometown.label}` : ''}</p></div>
            <button className="h-close press" onClick={onClose} aria-label="Close">×</button>
          </header>
          <div className="h-panel h-stats">
            {stat(owned.length ? new Set(owned.map((o) => o.card.id)).size : 0, `places found of ${pool.cards.length.toLocaleString('en-US')}`)}
            {stat(state.opened, 'packs opened')}
            {stat(countries, `of ${allCountries} countries`)}
            {stat(special, 'foil copies')}
          </div>
          <div className="h-panel h-rarity">
            <b>By rarity</b>
            {TIERS.map((t) => (
              <div key={t} style={{ '--c': TIER_HEX[t] } as CSSProperties}>
                <span><i />{t}</span>
                <span className="h-bar"><i style={{ width: `${owned.length ? Math.max(1.5, (counts[t] / owned.length) * 100) : 0}%` }} /></span>
                <span className="tabular-nums">{counts[t].toLocaleString('en-US')} of {totals[t].toLocaleString('en-US')}</span>
              </div>
            ))}
          </div>
          <div className="h-panel h-miles">
            <div><b>Milestones</b><span className="tabular-nums">{done} of {ms.length}</span></div>
            <ul>
              {ms.map((m) => (
                <li key={m.id} className={m.got ? 'is-got' : ''} style={{ '--c': m.colour } as CSSProperties}>
                  <i>{m.mark}</i><b>{m.title}</b><span>{m.got ? m.sub : m.progress ?? m.sub}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <aside className="h-side">
          <div className="h-panel"><b>Settings</b><SettingsRows /></div>
          <div className="h-panel"><b>Account</b>{account}</div>
        </aside>
      </div>
    </div>
  )
}
