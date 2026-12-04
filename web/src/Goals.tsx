// Goals on the right of the map (developer, 2026-12-03: "players love having something to work towards", use the empty
// right side). "Today": the daily quests, real game only (the server counts and pays, quests.ts). "Almost there": the
// three nearest steps on a few ladders (places, countries, Rares, variants, states, local pulls), worked out here.
import { useEffect, useRef, useState } from 'react'
import { sfx } from './sfx'
import { STATES } from './Profile'
import { StampIcon } from './Hud'
import type { Pool } from './data'
import { discovered, type GameState } from './game'
import { questsFor, todayOf, type Daily } from './quests'

const LADDERS: { id: string; steps: number[]; label: (n: number) => string; count: (pool: Pool, s: GameState) => number }[] = [
  { id: 'places', steps: [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000], label: (n) => `Find ${n.toLocaleString('en-US')} places`,
    count: (_, s) => discovered(s).size },
  { id: 'countries', steps: [3, 5, 9, 15, 25, 35], label: (n) => `Places in ${n} countries`,
    count: (pool, s) => new Set(s.owned.map((o) => { const r = pool.byId.get(o.id)?.region ?? ''; return pool.regions[r]?.country ?? r.slice(0, 2) })).size },
  { id: 'rare', steps: [5, 10, 25, 50, 100, 250, 500, 1000], label: (n) => `${n} Rare or better places`,
    count: (pool, s) => new Set(s.owned.filter((o) => pool.byId.get(o.id)?.tier !== 'Common').map((o) => o.id)).size },
  { id: 'variant', steps: [1, 3, 10, 25, 50, 100], label: (n) => (n === 1 ? 'Pull a Foil or a variant' : `${n} Foils or variants`),
    count: (_, s) => s.owned.filter((o) => o.foil || o.variant).length },
  { id: 'states', steps: [5, 10, 20, 35, 50], label: (n) => `A place in ${n} US states`,
    count: (pool, s) => new Set(s.owned.map((o) => pool.byId.get(o.id)?.region ?? '').filter((r) => r.startsWith('US-')).map((r) => r.slice(3)).filter((x) => STATES.includes(x))).size },
  { id: 'local', steps: [1, 5, 10, 25, 50], label: (n) => (n === 1 ? 'Your first local pull' : `${n} local pulls`),
    count: (_, s) => s.owned.filter((o) => o.local).length },
]

/** The next step on every ladder, nearest first. */
export function nearGoals(pool: Pool, s: GameState, n = 3) {
  return LADDERS.map((l) => {
    const have = l.count(pool, s)
    const next = l.steps.find((x) => x > have)
    return next ? { id: l.id, label: l.label(next), have, need: next } : null
  }).filter((g): g is NonNullable<typeof g> => !!g)
    .sort((a, b) => b.have / b.need - a.have / a.need).slice(0, n)
}

const untilUtcMidnight = (now: number) => {
  const left = Math.max(0, Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1) - now)
  const h = Math.floor(left / 3600000), m = Math.floor((left % 3600000) / 60000)
  return h ? `${h}h ${m}m` : `${m}m`
}

function Bar({ have, need }: { have: number; need: number }) {
  return <i className="gl-bar"><i style={{ width: `${Math.min(100, (have / need) * 100)}%` }} /></i>
}

export function Goals({ pool, state, daily, onClaim }: { pool: Pool; state: GameState; daily?: Daily | null; onClaim?: (id: string) => Promise<number> }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t) }, [])
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const today = onClaim ? todayOf(daily ?? undefined, now) : null
  const near = nearGoals(pool, state)
  // A quest finishing while you watch (usually as a pack ends): a short fanfare, once. Not for ones already done on load.
  const ready = today ? questsFor(today.day).filter((q) => (today[q.stat] ?? 0) >= q.need && !today.claimed.includes(q.id)).map((q) => q.id).join() : ''
  const seenReady = useRef<string | null>(null)
  useEffect(() => {
    if (seenReady.current != null && ready.split(',').some((id) => id && !seenReady.current!.split(',').includes(id))) sfx.questReady()
    seenReady.current = ready
  }, [ready])
  return (
    <aside className="gl h-panel" aria-label="Goals">
      {today ? (
        <section>
          <header><h2>Today</h2><span>New in {untilUtcMidnight(now)}</span></header>
          <ul>
            {questsFor(today.day).map((q) => {
              const have = Math.min(today[q.stat] ?? 0, q.need), done = have >= q.need, claimed = today.claimed.includes(q.id)
              return (
                <li key={q.id} className={claimed ? 'is-claimed' : done ? 'is-done' : ''}>
                  <div className="gl-row"><span>{q.label}</span>
                    {claimed ? <span className="gl-got">Claimed</span>
                      : done ? <button className="gl-claim press" data-sfx="own" disabled={!!busy} onClick={async () => {
                        setBusy(q.id); setErr('')
                        try { await onClaim!(q.id); sfx.claim(q.reward) } catch (e) { sfx.error(); setErr((e as Error).message) } finally { setBusy('') }
                      }}>{busy === q.id ? '…' : <>Claim <StampIcon />{q.reward}</>}</button>
                      : <span className="gl-reward"><StampIcon />{q.reward}</span>}
                  </div>
                  {claimed ? null : <div className="gl-row gl-prog"><Bar have={have} need={q.need} /><span className="tabular-nums">{have}/{q.need}</span></div>}
                </li>
              )
            })}
          </ul>
          <p className="gl-bonus">{questsFor(today.day).every((q) => today.claimed.includes(q.id)) ? 'Cleared: your free Premium pack is in the shop' : 'Claim all three for a free Premium pack'}</p>
          {err ? <p className="gl-err" role="alert">{err}</p> : null}
        </section>
      ) : null}
      {near.length ? (
        <section>
          <header><h2>Almost there</h2></header>
          <ul>
            {near.map((g) => (
              <li key={g.id}>
                <div className="gl-row"><span>{g.label}</span></div>
                <div className="gl-row gl-prog"><Bar have={g.have} need={g.need} /><span className="tabular-nums">{g.have.toLocaleString('en-US')}/{g.need.toLocaleString('en-US')}</span></div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </aside>
  )
}
