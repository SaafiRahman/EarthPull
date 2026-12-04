// The player's own page (developer, 2026-12-03: "make a profile page too", "I want milestones anyways"). The game is
// anonymous, so nobody else sees it. Mock-up: Screens page, "Profile". The milestones row became achievements
// (2026-12-04): the latest earned, then the nearest to come, and a link to them all. Still to come: "your best three" (picked in the Atlas), moving home, Stamps history.
import { useEffect, type CSSProperties, type ReactNode } from 'react'
import type { OwnedCard } from './Collection'
import { TIERS, type Pool, type Tier } from './data'
import { TOTAL_STEPS, type Progress } from './awards'
import { medalOf } from './Achievements'
import { discovered, type GameState } from './game'
import { SettingsRows } from './Hud'
import { TIER_HEX } from './Survey'

export const STATES = 'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ')

export function Profile({ pool, state, owned, onClose, account, name, achieved, onAchievements }: {
  pool: Pool; state: GameState; owned: OwnedCard[]; onClose: () => void; account: ReactNode; /** the username, real game */ name?: string
  achieved: Progress[] | null; onAchievements: () => void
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
  // Six medals: the latest earned first, then the nearest to come
  const all = achieved ?? []
  const done = all.reduce((a, p) => a + p.done, 0)
  const got = all.filter((p) => p.done).sort((a, b) => Math.max(...b.at) - Math.max(...a.at))
  const near = all.filter((p) => !p.done).sort((a, b) => b.have / b.a.steps[0][0] - a.have / a.a.steps[0][0])
  const ms = [...got, ...near].slice(0, 6)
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
            {stat(discovered(state).size, `places found of ${pool.cards.length.toLocaleString('en-US')}`)}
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
            <div><b>Achievements</b><span className="tabular-nums">{done} of {TOTAL_STEPS} steps · <button className="gl-all press" onClick={onAchievements}>See all</button></span></div>
            <ul>
              {ms.map((p) => (
                <li key={p.a.key} className={p.done ? 'is-got' : ''} style={{ '--c': medalOf(p) } as CSSProperties}>
                  <i>{p.a.mark}</i><b>{p.a.name}</b>
                  <span>{p.next == null ? 'Complete' : `${Math.min(p.have, p.next).toLocaleString('en-US')} of ${p.next.toLocaleString('en-US')}`}</span>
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
