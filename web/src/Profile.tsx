// Your own profile, rebuilt (developer, 2026-12-05: "redo the entire profile page ... I think that is our weakest
// page right now"; three rounds of mocks, the "display case" picked). The page other players see when they tap your
// name (Showcase.tsx, PlayerProfile), plus what only you see: Edit showcase, your achievements, and Settings and your
// account behind one button. The first profile (2026-12-03) was a stats strip, rarity bars and settings side by side.
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { OwnedCard } from './Collection'
import type { Pool, Tier } from './data'
import type { Progress } from './awards'
import { medalOf } from './Achievements'
import { discovered, stampOf, type GameState } from './game'
import { ownedCards } from './Collection'
import { GearIcon } from './Hud'
import { useMarket, usePlayer, useRarityRank, useShowcase } from './marketData'
import { ProfileLayout, ShowcaseEditor, demoShowcaseLoad, demoShowcaseSave, resolveShowcase, type Shown } from './Showcase'

export const STATES = 'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ')
const fmt = (n: number) => n.toLocaleString('en-US')

export function Profile({ pool, state, onClose, onSettings, settingsOpen, name, achieved, onAchievements }: {
  pool: Pool; state: GameState; owned: OwnedCard[]; onClose: () => void; /** open the app's Settings drawer (Hud.tsx) */ onSettings: () => void; settingsOpen: boolean; /** the username, real game */ name?: string
  achieved: Progress[] | null; onAchievements: () => void
}) {
  const m = useMarket()
  const [editing, setEditing] = useState(false)
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !editing && !settingsOpen) onClose() }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose, settingsOpen, editing])

  // Your numbers come from your own collection (the same ones the public sheet holds)
  const found = discovered(state)
  const byTier = useMemo(() => {
    const t = { Common: 0, Rare: 0, Epic: 0, Legendary: 0, Mythic: 0 } as Record<Tier, number>
    for (const id of found) { const c = pool.byId.get(id); if (c) t[c.tier]++ }
    return t
  }, [found, pool])
  const countries = useMemo(() => new Set([...found].map((id) => { const c = pool.byId.get(id); return c ? pool.regions[c.region]?.country ?? c.region.slice(0, 2) : '' })).size, [found, pool])
  const me = usePlayer(m ? name ?? null : null)
  const rank = useRarityRank(me ? me.rarity : null)
  const first = state.owned.reduce((x, o) => Math.min(x, o.at), Infinity)
  const since = me?.since ?? (Number.isFinite(first) ? first : null)

  // The showcase: the server's (real game) or this browser's (demo)
  const real = useShowcase(m ? m.uid : null)
  const [demoN, setDemoN] = useState(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const demo = useMemo(() => (m ? null : demoShowcaseLoad(pool, state)), [m, pool, state, demoN])
  // Your own view puts the Local sticker back on local pulls (the server's showcase leaves it out for everyone else)
  const mine = useMemo(() => ownedCards(pool, state), [pool, state])
  const shown: Shown[] | null = m ? resolveShowcase(pool, real)?.map((s) => {
    const o = mine.find((x) => x.each.some((c) => c.pullId === s.pullId))
    return o ? { ...s, stamp: stampOf(o, state) } : s
  }) ?? null : demo
  const save = async (picked: OwnedCard[]) => {
    if (m) await m.calls.setShowcase(picked.flatMap((o) => o.each[0]?.pullId ?? []))
    else { demoShowcaseSave(picked); setDemoN((n) => n + 1) }
  }

  // Four medals: the latest earned first, then the nearest to come
  const all = achieved ?? []
  const got = all.filter((p) => p.done).sort((a, b) => Math.max(...b.at) - Math.max(...a.at))
  const near = all.filter((p) => !p.done).sort((a, b) => b.have / b.a.steps[0][0] - a.have / a.a.steps[0][0])
  const medals = [...got, ...near].slice(0, 4)

  const shown0 = name ?? 'Your atlas'
  return (
    <div className="h-page pf-page" role="dialog" aria-label="Profile">
      <ProfileLayout pool={pool} name={shown0} label="Your profile"
        sub={<>{since ? `Exploring since ${new Date(since).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}` : 'Your first pack is waiting'}
          {state.hometown ? <> · Hometown {state.hometown.label}<span className="pf-private" title="Only you see your hometown"> (only you see this)</span></> : null}</>}
        actions={<>
          <button className="mk-ghost press" onClick={() => setEditing(true)}>Edit showcase</button>
          <button className="mk-ghost press pf-gear" onClick={onSettings} aria-haspopup="dialog"><GearIcon size={16} />Settings</button>
          <button className="h-close press" onClick={onClose} aria-label="Close">×</button>
        </>}
        shown={shown}
        empty={<><b>Your showcase is empty.</b><span>Put your six best cards behind the glass. Anyone who taps your name sees them.</span><button className="mk-cta press" onClick={() => setEditing(true)}>Pick your cards</button></>}
        onCard={() => setEditing(true)} cardHint="Change your showcase"
        numbers={[[fmt(found.size), 'places'], [fmt(countries), countries === 1 ? 'country' : 'countries'], ...(rank ? [[`#${fmt(rank)}`, 'rarest'] as [string, string]] : []), [fmt(state.opened), 'packs']]}
        byTier={byTier}
        below={
          <section>
            <p className="pf-lbl"><span>Achievements</span><button className="pf-all press" onClick={onAchievements}>See all</button></p>
            <ul className="pf-medals">
              {medals.map((p) => {
                const pct = p.next == null ? 100 : Math.min(100, (p.have / p.next) * 100)
                return (
                  <li key={p.a.key} className={p.done ? 'is-got' : ''} style={{ '--m': medalOf(p) } as CSSProperties}>
                    <i aria-hidden>{p.a.mark}</i>
                    <span><b>{p.a.name}</b><small className="tabular-nums">{p.next == null ? 'Complete' : `${fmt(Math.min(p.have, p.next))} of ${fmt(p.next)}`}</small><em aria-hidden><i style={{ width: `${pct}%` }} /></em></span>
                  </li>
                )
              })}
            </ul>
          </section>
        } />
      {editing ? <ShowcaseEditor pool={pool} state={state} start={shown ?? []} onSave={save} onClose={() => setEditing(false)} /> : null}
    </div>
  )
}
