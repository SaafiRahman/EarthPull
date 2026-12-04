// Reading the market (Decisions 2026-12-03): live Firestore queries on listings, which every signed-in player may read
// (server/firestore.rules). Writes only go through the server (remote.ts MarketCalls). The queries match the indexes in
// server/firestore.indexes.json.
import { createContext, useContext, useEffect, useState } from 'react'
import { collection, getFirestore, limit, onSnapshot, orderBy, query, where, type QueryConstraint, type Timestamp } from 'firebase/firestore'
import type { Tier, Variant } from './data'
import { firebase, type MarketCalls } from './remote'

export const FEE_RATE = 0.05 // the server's market.ts has the same numbers and is the one that counts
export const MIN_PACKS_TO_SELL = 10
export const MIN_PRICE = 5
export const MAX_PRICE = 1_000_000
export const fee = (price: number) => Math.ceil(price * FEE_RATE)

export interface Listing {
  id: string; status: 'open' | 'sold' | 'cancelled'; pullId: string; cardId: string; tier: Tier; serial: number | null
  foil: boolean; variant?: Variant; hometown: boolean; localTown: string | null; price: number; fee?: number
  sellerUid: string; sellerName?: string | null; listedAt?: Timestamp; endedAt?: Timestamp // sellerName: usernames, developer 2026-12-03
}

/** The signed-in player's side of the market, for the panels that need it (only set on the real game). */
export interface MarketCtx { uid: string; stamps: number; opened: number; calls: MarketCalls }
export const MarketContext = createContext<MarketCtx | null>(null)
export const useMarket = () => useContext(MarketContext)

function useQuery(build: (() => QueryConstraint[]) | null, deps: unknown[]): Listing[] | null {
  const [rows, setRows] = useState<Listing[] | null>(null)
  useEffect(() => {
    if (!build) { setRows([]); return }
    setRows(null)
    const q = query(collection(getFirestore(firebase()), 'listings'), ...build())
    return onSnapshot(q, (s) => setRows(s.docs.map((d) => ({ ...(d.data() as Omit<Listing, 'id'>), id: d.id }))), () => setRows([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return rows
}

/** Cards for sale: newest first, or one rarity, or (cardIds, at most 30) cheapest first. */
export function useListings(o: { tier: Tier | null; cardIds: string[] | null }): Listing[] | null {
  const ids = o.cardIds?.slice(0, 30) ?? null
  return useQuery(
    ids ? (ids.length ? () => [where('status', '==', 'open'), where('cardId', 'in', ids), orderBy('price', 'asc'), limit(60)] : null)
      : o.tier ? () => [where('status', '==', 'open'), where('tier', '==', o.tier), orderBy('listedAt', 'desc'), limit(60)]
        : () => [where('status', '==', 'open'), orderBy('listedAt', 'desc'), limit(60)],
    [o.tier, ids?.join(',')],
  )
}

/** The player's own open listings. */
export function useMyListings(uid: string): Listing[] | null {
  return useQuery(() => [where('sellerUid', '==', uid), where('status', '==', 'open'), orderBy('listedAt', 'desc')], [uid])
}

/** For one card: the cheapest copy for sale and the last few sales (the price history). */
export function useCardPrices(cardId: string): { lowest: Listing | null; sales: Listing[] } | null {
  const open = useQuery(() => [where('status', '==', 'open'), where('cardId', '==', cardId), orderBy('price', 'asc'), limit(1)], [cardId])
  const sold = useQuery(() => [where('status', '==', 'sold'), where('cardId', '==', cardId), orderBy('endedAt', 'desc'), limit(5)], [cardId])
  return open && sold ? { lowest: open[0] ?? null, sales: sold } : null
}

export const fmtStamps = (n: number) => `${n.toLocaleString('en-US')} Stamp${n === 1 ? '' : 's'}`
