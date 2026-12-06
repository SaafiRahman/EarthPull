// Reading trades and friends (2026-12-04): live Firestore queries on the player's own trade requests and friendships,
// which only the two players in them may read (server/firestore.rules). Writes go through the server (remote.ts).
import { useEffect, useState } from 'react'
import { collection, getFirestore, limit, onSnapshot, orderBy, query, where, type Timestamp } from 'firebase/firestore'
import { firebase, type TradeCard } from './remote'

export type TradeStatus = 'open' | 'accepted' | 'declined' | 'cancelled' | 'countered' | 'expired' | 'failed'
export interface Trade {
  id: string; status: TradeStatus; from: string; to: string; fromName: string | null; toName: string | null
  give: TradeCard[]; get: TradeCard[]; giveStamps: number; getStamps: number
  at?: Timestamp; expiresAt: number; endedAt?: Timestamp; counterOf?: string; reason?: string
  requestId?: string // a counter offer to a card request (2026-12-05)
}
export interface Friendship { id: string; uids: string[]; from: string; names: Record<string, string | null>; status: 'pending' | 'friends' }

// The server's trades.ts has the same numbers and is the one that counts
export const MAX_CARDS_A_SIDE = 10
export const MAX_OPEN_SENT = 10
export const MAX_TRADES_A_DAY = 20
export const TRADE_DAYS = 3

/** An open request past its 3 days is shown as expired (the server refuses to accept it) */
export const live = (t: Trade, now = Date.now()) => t.status === 'open' && t.expiresAt > now

/** The player's latest 60 trade requests, sent and received, newest first (index: trades uids + at desc). */
export function useTrades(uid: string | null): Trade[] | null {
  const [rows, setRows] = useState<Trade[] | null>(null)
  useEffect(() => {
    if (!uid) { setRows(null); return }
    const q = query(collection(getFirestore(firebase()), 'trades'), where('uids', 'array-contains', uid), orderBy('at', 'desc'), limit(60))
    return onSnapshot(q, (s) => setRows(s.docs.map((d) => ({ ...(d.data() as Omit<Trade, 'id'>), id: d.id }))), () => setRows([]))
  }, [uid])
  return rows
}

/** The player's friends and friend requests (both ways). */
export function useFriends(uid: string | null): Friendship[] | null {
  const [rows, setRows] = useState<Friendship[] | null>(null)
  useEffect(() => {
    if (!uid) { setRows(null); return }
    const q = query(collection(getFirestore(firebase()), 'friendships'), where('uids', 'array-contains', uid))
    return onSnapshot(q, (s) => setRows(s.docs.map((d) => ({ ...(d.data() as Omit<Friendship, 'id'>), id: d.id }))), () => setRows([]))
  }, [uid])
  return rows
}

/** The other player in a friendship, and their name */
export const otherOf = (f: Friendship, me: string) => { const uid = f.uids.find((u) => u !== me) ?? ''; return { uid, name: f.names?.[uid] ?? null } }
