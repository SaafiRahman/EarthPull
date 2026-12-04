// Goals on the right of the map (developer, 2026-12-03: "players love having something to work towards", use the empty
// right side). "Today": the daily quests, real game only (the server counts and pays, quests.ts). "Almost there": the
// three nearest achievement steps not yet earned (2026-12-04; awards.ts), with what each pays, and a link to them all.
import { useEffect, useState } from 'react'
import { StampIcon } from './Hud'
import type { Progress } from './awards'
import { questsFor, todayOf, type Daily } from './quests'

/** The nearest steps not yet earned, nearest first (achievements: awards.ts). */
export function nearGoals(all: Progress[], n = 3) {
  return all.filter((p) => p.next != null).map((p) => {
    const i = p.at.findIndex((x) => !x)
    return { id: p.a.key, name: p.a.name, label: p.a.label(p.next!), have: Math.min(p.have, p.next!), need: p.next!, pay: p.a.steps[i][1] }
  }).sort((a, b) => b.have / b.need - a.have / a.need).slice(0, n)
}

const untilUtcMidnight = (now: number) => {
  const left = Math.max(0, Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate() + 1) - now)
  const h = Math.floor(left / 3600000), m = Math.floor((left % 3600000) / 60000)
  return h ? `${h}h ${m}m` : `${m}m`
}

function Bar({ have, need }: { have: number; need: number }) {
  return <i className="gl-bar"><i style={{ width: `${Math.min(100, (have / need) * 100)}%` }} /></i>
}

export function Goals({ achieved, onAchievements, daily, onClaim, live }: {
  achieved: Progress[] | null; onAchievements: () => void; daily?: Daily | null; onClaim?: (id: string) => Promise<number>; live: boolean
}) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t) }, [])
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const today = onClaim ? todayOf(daily ?? undefined, now) : null
  const near = achieved ? nearGoals(achieved) : []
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
                      : done ? <button className="gl-claim press" disabled={!!busy} onClick={async () => {
                        setBusy(q.id); setErr('')
                        try { await onClaim!(q.id) } catch (e) { setErr((e as Error).message) } finally { setBusy('') }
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
          <header><h2>Almost there</h2><button className="gl-all press" onClick={onAchievements}>All achievements</button></header>
          <ul>
            {near.map((g) => (
              <li key={g.id}>
                <div className="gl-row"><span><b>{g.name}</b> {g.label}</span>{live ? <span className="gl-reward"><StampIcon />{g.pay}</span> : null}</div>
                <div className="gl-row gl-prog"><Bar have={g.have} need={g.need} /><span className="tabular-nums">{g.have.toLocaleString('en-US')}/{g.need.toLocaleString('en-US')}</span></div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </aside>
  )
}
