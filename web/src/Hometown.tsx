import { useMemo, useState } from 'react'
import { sfx } from './sfx'
import { regionName, type Pool } from './data'
import type { Hometown } from './game'

const fold = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** First visit: pick a hometown so the first pack can hold a place near it. Only the town is stored, in this browser. */
export function HometownPicker({ pool, onPick, onSkip, title = "Where's home?", blurb, skipLabel = 'Skip, give me a random first pack' }: {
  pool: Pool; onPick: (h: Hometown) => void; onSkip: () => void; title?: string; blurb?: string; skipLabel?: string
}) {
  const [q, setQ] = useState('')
  const towns = useMemo(() => pool.cards.filter((c) => c.type === 'town').map((c) => ({ c, key: fold(c.label) })), [pool])
  const hits = useMemo(() => {
    const f = fold(q.trim())
    if (f.length < 2) return []
    const starts = towns.filter((t) => t.key.startsWith(f))
    const within = starts.length >= 8 ? [] : towns.filter((t) => !t.key.startsWith(f) && t.key.includes(f))
    return [...starts, ...within].slice(0, 8).map((t) => t.c)
  }, [q, towns])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ground/85 p-4 backdrop-blur-sm">
      <div className="rise w-full max-w-md rounded-2xl border border-line bg-panel p-6" role="dialog" aria-modal="true" aria-labelledby="ht-title">
        <h2 id="ht-title" className="font-display text-2xl font-extrabold text-balance">{title}</h2>
        <p className="mt-1 text-sm text-muted">
          {blurb ?? 'Your first pack always holds a place within 50 km of your hometown. Pick any town in North America. It stays in this browser.'}
        </p>
        <input
          id="hometown-search" autoFocus value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Start typing a town, e.g. Halifax"
          className="mt-4 w-full rounded-xl border border-line bg-ground px-3 py-2.5"
          aria-label="Search for your hometown"
        />
        <ul className="mt-2 flex flex-col">
          {hits.map((c) => (
            <li key={c.id}>
              <button
                className="flex w-full items-baseline justify-between gap-3 rounded-lg px-3 py-2 text-left hover:bg-panel-2"
                onClick={() => onPick({ id: c.id, label: c.label, lat: c.lat, lon: c.lon })}
              >
                <span className="font-semibold">{c.label}</span>
                <span className="truncate text-xs text-muted">{regionName(pool, c.region)}</span>
              </button>
            </li>
          ))}
          {q.trim().length >= 2 && !hits.length ? <li className="px-3 py-2 text-sm text-muted">No town by that name in the pool.</li> : null}
        </ul>
        <button onClick={onSkip} className="mt-4 text-sm text-muted underline">{skipLabel}</button>
      </div>
    </div>
  )
}

/** Live game (developer, 2026-12-03): home comes from the browser's location, so nobody can pick a town for the rare
 *  cards near it. The server finds the nearest town and stores only that town, never the position. */
export function HometownLocate({ onLocate, onSkip }: { onLocate: () => Promise<string>; onSkip: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [found, setFound] = useState('')
  const go = () => {
    setBusy(true); setError('')
    onLocate().then((t) => { sfx.success(); setFound(t) }, (e: unknown) => { sfx.error(); setError(e instanceof Error ? e.message : 'Could not find your town. Try again.') }).finally(() => setBusy(false))
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ground/85 p-4 backdrop-blur-sm">
      <div className="rise w-full max-w-md rounded-2xl border border-line bg-panel p-6" role="dialog" aria-modal="true" aria-labelledby="ht-title">
        <h2 id="ht-title" className="font-display text-2xl font-extrabold text-balance">Where's home?</h2>
        <p className="mt-1 text-sm text-muted">
          Your first pack always holds a place within 50 km of home. Do this at home and allow location: we find your
          nearest town and save only the town, never where you are.
        </p>
        {found ? <p className="mt-4 text-sm" role="status">Home is <b>{found}</b>. Open your first pack!</p> : (
          <button onClick={go} disabled={busy}
            className="btn-gold mt-4 w-full rounded-xl px-4 py-2.5 font-display font-extrabold disabled:opacity-60">
            {busy ? 'Finding your town…' : 'Use my location'}
          </button>
        )}
        {error ? <p className="mt-2 text-sm text-mythic" role="alert">{error}</p> : null}
        {found ? null : <button onClick={onSkip} className="mt-4 text-sm text-muted underline">Skip, give me a random first pack</button>}
      </div>
    </div>
  )
}
