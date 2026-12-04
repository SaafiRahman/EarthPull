// Notifications (developer, 2026-12-03): a bell at the foot of the side rail with an unread count, and a list of what
// happened while you were away. The first kind is "your listing sold"; trading will add its own. The server writes them
// (functions/src/notify.ts); the player can only read theirs and mark them read (firestore.rules).
import { useEffect, useRef, useState } from 'react'
import { sfx } from './sfx'
import { collection, doc, getFirestore, limit, onSnapshot, orderBy, query, updateDoc, where, type Timestamp } from 'firebase/firestore'
import { VARIANT_LABEL, type Pool, type Tier, type Variant } from './data'
import { StampIcon } from './Hud'
import { firebase } from './remote'

export interface Notice {
  id: string; kind: 'sold'; read: boolean; at?: Timestamp
  cardId?: string; tier?: Tier; foil?: boolean; variant?: Variant; serial?: number | null; price?: number; got?: number; buyer?: string | null
}

/** The player's latest notifications, newest first (index: notifications uid + at desc). Null while loading. */
export function useNotices(uid: string | null): Notice[] | null {
  const [rows, setRows] = useState<Notice[] | null>(null)
  useEffect(() => {
    if (!uid) { setRows(null); return }
    const q = query(collection(getFirestore(firebase()), 'notifications'), where('uid', '==', uid), orderBy('at', 'desc'), limit(30))
    return onSnapshot(q, (s) => setRows(s.docs.map((d) => ({ ...(d.data() as Omit<Notice, 'id'>), id: d.id }))), () => setRows([]))
  }, [uid])
  return rows
}

const ago = (t?: Timestamp) => {
  if (!t) return 'just now'
  const m = Math.round((Date.now() - t.toMillis()) / 60000)
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`
}

function Line({ n, pool }: { n: Notice; pool: Pool }) {
  const name = (n.cardId && pool.byId.get(n.cardId)?.label) || 'A card'
  const what = [n.variant ? VARIANT_LABEL[n.variant] : n.foil ? 'Foil' : '', n.serial != null ? `No. ${n.serial.toLocaleString('en-US')}` : ''].filter(Boolean).join(', ')
  return (
    <li className={`nt-item ${n.read ? '' : 'is-new'}`}>
      <span className="nt-ico" aria-hidden><StampIcon /></span>
      <div>
        <p><b>{name}</b>{what ? ` (${what})` : ''} sold{n.buyer ? <> to <b>{n.buyer}</b></> : null}</p>
        <p className="nt-sub">You got <span className="nt-cost"><StampIcon />{(n.got ?? 0).toLocaleString('en-US')}</span> · {ago(n.at)}</p>
      </div>
    </li>
  )
}

export function Bell({ uid, pool }: { uid: string; pool: Pool }) {
  const rows = useNotices(uid)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const unread = rows?.filter((n) => !n.read) ?? []
  // A sale arriving while you play: a chime. Not for the ones already there when the page loads.
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!rows) return
    if (seen.current && rows.some((n) => !n.read && !seen.current!.has(n.id))) sfx.notify()
    seen.current = new Set(rows.map((n) => n.id))
  }, [rows])
  // Opening the list marks everything in it read
  useEffect(() => {
    if (!open || !unread.length) return
    const db = getFirestore(firebase())
    unread.forEach((n) => { void updateDoc(doc(db, 'notifications', n.id), { read: true }).catch(() => {}) })
  }, [open, unread.length]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('pointerdown', away); window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('pointerdown', away); window.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div className="nt" ref={box}>
      <button className={`h-rail-item nt-bell ${open ? 'is-on' : ''}`} data-sfx="own" onClick={() => { sfx.menu(!open); setOpen(!open) }} aria-expanded={open}
        aria-label={unread.length ? `Notifications, ${unread.length} new` : 'Notifications'}>
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z" strokeLinejoin="miter" /><path d="M10 21h4" />
        </svg>
        Alerts
        {unread.length ? <span className="nt-count">{unread.length > 9 ? '9+' : unread.length}</span> : null}
      </button>
      {open ? (
        <div className="nt-panel rise" role="dialog" aria-label="Notifications">
          <h2>Notifications</h2>
          {!rows ? <p className="nt-empty">Loading…</p> : rows.length ? (
            <ul>{rows.map((n) => <Line key={n.id} n={n} pool={pool} />)}</ul>
          ) : <p className="nt-empty">Nothing yet. When a card of yours sells on the market, you'll see it here.</p>}
        </div>
      ) : null}
    </div>
  )
}
