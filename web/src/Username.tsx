// Pick a username (developer, 2026-12-03): every new player must choose one before playing, at least 3 characters and
// unique. The server (functions/src/users.ts) has the final say on whether a name is taken; the same length and
// character rules run here first so the player sees them while typing.
import { useState } from 'react'
import { sfx } from './sfx'
import './pages.css'

const MIN = 3, MAX = 20
const problem = (n: string) =>
  n.length < MIN ? `At least ${MIN} characters.` : !/^[A-Za-z0-9_]+$/.test(n) ? 'Only letters, numbers and _.' : null

/** `onCancel` only when changing an existing name; a new player can't close it. */
export function UsernamePicker({ onSave, current, onCancel }: { onSave: (name: string) => Promise<void>; current?: string; onCancel?: () => void }) {
  const [name, setName] = useState(current ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const n = name.trim()
  const bad = problem(n)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (bad || busy) return
    if (n === current) return onCancel?.()
    setBusy(true); setError('')
    try { await onSave(n); sfx.success(); onCancel?.() } catch (err) { sfx.error(); setError((err as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="un-scrim">
      <form className="un rise" role="dialog" aria-modal="true" aria-labelledby="un-title" onSubmit={save}>
        <h2 id="un-title">{current ? 'Change your username' : 'Pick a username'}</h2>
        <p>{current ? 'Your old name is freed for someone else.' : 'Other players see it on your market listings. You can change it later in Profile.'}</p>
        <input autoFocus value={name} maxLength={MAX} spellCheck={false} autoComplete="off" aria-label="Username"
          onChange={(e) => { setName(e.target.value.replace(/\s/g, '')); setError('') }} placeholder="e.g. map_hunter" className="un-in" />
        <p className={`un-hint ${error ? 'is-err' : ''}`} role={error ? 'alert' : undefined}>
          {error || (n && bad) || `${MIN} to ${MAX} letters, numbers or _.`}
        </p>
        <div className="un-row">
          {onCancel ? <button type="button" className="at-btn press" onClick={onCancel}>Cancel</button> : null}
          <button className="un-go press" disabled={!!bad || busy}>{busy ? 'Saving…' : current ? 'Save' : 'Start playing'}</button>
        </div>
      </form>
    </div>
  )
}
