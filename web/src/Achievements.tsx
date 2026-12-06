// The Achievements page (developer, 2026-12-04: "we need achievements"). Every achievement by group: a medal that turns
// bronze, silver and gold as its steps are earned, the next target with a progress bar, and the Stamps each step pays.
// The real game shows what the server recorded and paid; the demo works it out from its own cards. Styles in pages.css.
import { useEffect, useState, type CSSProperties } from 'react'
import { GROUPS, STEP_NAMES, TOTAL_STEPS, progressOf, stepOf, stepTitle, type Progress, type Stats } from './awards'
import { StampIcon } from './Hud'
import { Leaderboards, type Leader } from './Leaderboards'
import { sfx } from './sfx'

export const MEDAL = ['#6f7378', '#c8814a', '#c9d1d9', '#f3b63f'] // none, bronze, silver, gold
/** The medal colour for a progress: gold once a one-off is earned, else by steps earned. */
export const medalOf = (p: Progress) => MEDAL[p.done && p.a.steps.length === 1 ? 3 : p.done]

function Card({ p }: { p: Progress }) {
  const { a } = p
  const complete = p.next == null
  const need = p.next ?? a.steps[a.steps.length - 1][0]
  const label = a.label(need)
  const pct = Math.min(100, (p.have / need) * 100)
  const lastAt = Math.max(...p.at)
  return (
    <li className={`ac-card ${complete ? 'is-done' : ''} ${p.done ? 'is-some' : ''}`} style={{ '--m': medalOf(p) } as CSSProperties}>
      <i className={`ac-medal ${[...a.mark].length === 1 ? 'is-glyph' : ''}`} aria-hidden>{a.mark}</i>
      <div className="ac-body">
        <div className="ac-top"><b>{a.name}</b>
          <span>{complete ? (a.steps.length === 1 ? 'Earned' : 'Gold') : a.steps.length === 1 ? '' : `${STEP_NAMES[p.done]} next`}</span></div>
        <p>{label}</p>
        {complete ? (
          <p className="ac-when">{lastAt > 1 ? `Earned ${new Date(lastAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Earned'}</p>
        ) : (
          <div className="ac-prog"><i className="ac-bar"><i style={{ width: `${pct}%` }} /></i>
            <span className="tabular-nums">{Math.min(p.have, need).toLocaleString('en-US')}/{need.toLocaleString('en-US')}</span></div>
        )}
        <ol className="ac-steps" aria-label="Steps">
          {a.steps.map(([n, pay], i) => (
            <li key={i} className={p.at[i] ? 'is-got' : ''} style={{ '--s': MEDAL[a.steps.length === 1 ? 3 : i + 1] } as CSSProperties}
              title={`${a.steps.length === 1 ? a.name : STEP_NAMES[i]}: ${a.label(n)}, ${pay} Stamps`}>
              <i aria-hidden />{a.steps.length > 1 ? <span className="tabular-nums">{n.toLocaleString('en-US')}</span> : null}
              <span className="ac-pay"><StampIcon />{pay}</span>
            </li>
          ))}
        </ol>
      </div>
    </li>
  )
}

export function Achievements({ stats, opened, earned, onClose, live, uid, demoYou, start = 'ach' }: {
  stats: Stats; opened: number; /** the server's record (real game) */ earned?: Record<string, number>; onClose: () => void; live: boolean
  /** Leaderboards (2026-12-04): the player (real game), or you among made-up players (demo) */ uid?: string; demoYou?: Leader; start?: 'ach' | 'boards'
}) {
  const [tab, setTab] = useState(start)
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [onClose])
  const all = progressOf(stats, opened, earned)
  const steps = all.reduce((a, p) => a + p.done, 0)
  const paid = all.reduce((a, p) => a + p.a.steps.reduce((x, [, pay], i) => x + (p.at[i] ? pay : 0), 0), 0)
  return (
    <div className="h-page" role="dialog" aria-label="Awards">
      <div className="h-page-in ac-page">
        <header className="h-page-head">
          <div><h1>Awards</h1>
            <p>{tab === 'boards' ? 'How you stack up against every other player.' : live ? 'Each achievement step pays Stamps the moment you reach it.' : 'In the real game each achievement step pays Stamps the moment you reach it.'}</p></div>
          <button className="h-close press" onClick={onClose} aria-label="Close">×</button>
        </header>
        <nav className="mk-tabs ac-tabs" aria-label="Awards sections">
          {([['ach', 'Achievements'], ['boards', 'Leaderboards']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={tab === k ? 'on' : ''}>{label}</button>
          ))}
        </nav>
        {tab === 'boards' ? <Leaderboards uid={uid} demoYou={demoYou} /> : (<>
        <div className="h-panel ac-sum">
          <div><b className="tabular-nums">{steps} <small>of {TOTAL_STEPS}</small></b><span>steps earned</span></div>
          <i className="ac-bar ac-bar-big"><i style={{ width: `${(steps / TOTAL_STEPS) * 100}%` }} /></i>
          {live ? <div><b className="tabular-nums ac-paid"><StampIcon />{paid.toLocaleString('en-US')}</b><span>Stamps from achievements</span></div> : null}
        </div>
        {GROUPS.map((g) => (
          <section key={g} className="ac-group">
            <h2>{g}</h2>
            <ul>{all.filter((p) => p.a.group === g).map((p) => <Card key={p.a.key} p={p} />)}</ul>
          </section>
        ))}
        </>)}
      </div>
    </div>
  )
}

/**
 * The pop-up when steps are earned, one at a time (a few seconds each), or one summary when many arrive at once (an
 * older player's history paid on their first visit). Click: open the Achievements page.
 */
export function AchievementToast({ ids, onDone, onOpen, live }: { ids: string[]; onDone: () => void; onOpen: () => void; /** real game: show the Stamps paid */ live: boolean }) {
  const [out, setOut] = useState(false)
  const many = ids.length > 3
  const first = many ? null : stepOf(ids[0])
  const pay = ids.reduce((a, id) => { const s = stepOf(id); return a + (s ? s.a.steps[s.i][1] : 0) }, 0)
  useEffect(() => {
    sfx.upgrade()
    setOut(false)
    const a = setTimeout(() => setOut(true), 4200), b = setTimeout(onDone, 4550)
    return () => { clearTimeout(a); clearTimeout(b) }
  }, [ids, onDone])
  if (!many && !first) return null
  const colour = first ? MEDAL[first.a.steps.length === 1 ? 3 : first.i + 1] : MEDAL[3]
  return (
    <button className={`ac-toast ${out ? 'is-out' : ''}`} style={{ '--m': colour } as CSSProperties} onClick={onOpen} aria-live="polite">
      <i className={`ac-medal ${first && [...first.a.mark].length === 1 ? 'is-glyph' : ''}`} aria-hidden>{first ? first.a.mark : ids.length}</i>
      <div>
        <small>{many ? 'Achievements earned' : 'Achievement earned'}</small>
        <b>{first ? stepTitle(first.a, first.i) : `${ids.length} steps from your collection so far`}</b>
        <span>{first ? first.a.label(first.a.steps[first.i][0]) : 'See them all on the Achievements page'}</span>
      </div>
      {pay && live ? <span className="ac-pay"><StampIcon />+{pay.toLocaleString('en-US')}</span> : null}
    </button>
  )
}
