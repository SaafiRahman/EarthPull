// Reading the market (Decisions 2026-12-03): live Firestore queries on listings, which every signed-in player may read
// (server/firestore.rules). Writes only go through the server (remote.ts MarketCalls). The queries match the indexes in
// server/firestore.indexes.json.
import { createContext, useContext, useEffect, useState } from 'react'
import { collection, doc, getCountFromServer, getFirestore, limit, onSnapshot, orderBy, query, where, type QueryConstraint, type Timestamp } from 'firebase/firestore'
import { VARIANT_LABEL, type Tier, type Variant } from './data'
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
export interface MarketCtx { uid: string; stamps: number; opened: number; calls: MarketCalls; /** Stamps set aside for your open card requests */ held?: number }
export const MarketContext = createContext<MarketCtx | null>(null)
export const useMarket = () => useContext(MarketContext)

function useQuery<T = Listing>(build: (() => QueryConstraint[]) | null, deps: unknown[], from = 'listings'): T[] | null {
  const [rows, setRows] = useState<T[] | null>(null)
  useEffect(() => {
    if (!build) { setRows([]); return }
    setRows(null)
    const q = query(collection(getFirestore(firebase()), from), ...build())
    return onSnapshot(q, (s) => setRows(s.docs.map((d) => ({ ...(d.data() as Omit<T, 'id'>), id: d.id }) as T)), () => setRows([]))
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

// ---- Card requests (developer, 2026-12-05; server/functions/src/requests.ts) ----

/** Which copy a request asks for: any, plain, or a finish (never an Obsidian 1 of 1). Same list as the server's. */
export const FINISHES = ['any', 'plain', 'foil', 'reverse', 'etched', 'fullart', 'starlight', 'glitch', 'gold'] as const
export type Finish = (typeof FINISHES)[number]
export const finishLabel = (f: Finish) => (f === 'any' ? 'Any copy' : f === 'plain' ? 'Plain' : VARIANT_LABEL[f])
/** Whether a copy is what a request asks for (the server's requests.ts matches() decides) */
export function matches(finish: Finish, c: { variant?: Variant | null; foil?: boolean }): boolean {
  const v = c.variant ?? (c.foil ? 'foil' : null)
  if (v === 'obsidian') return false
  return finish === 'any' || (finish === 'plain' ? !v : v === finish)
}
export const REQUEST_DAYS = 7

export interface CardRequest {
  id: string; status: 'open' | 'filled' | 'cancelled' | 'expired'; uid: string; name: string | null
  cardId: string; tier: Tier; finish: Finish; price: number; at?: Timestamp; expiresAt: number
}
/** Everyone's open requests, newest first */
export function useRequests(): CardRequest[] | null {
  return useQuery<CardRequest>(() => [where('status', '==', 'open'), orderBy('at', 'desc'), limit(150)], [], 'requests')
}
/** The player's own requests, open or not, newest first (the board shows the open ones) */
export function useMyRequests(uid: string | null): CardRequest[] | null {
  return useQuery<CardRequest>(uid ? () => [where('uid', '==', uid), orderBy('at', 'desc'), limit(40)] : null, [uid], 'requests')
}

/** For the Atlas glossary (2026-12-05): how many copies of a place are for sale, and how many players ask for it */
export function useCardDemand(cardId: string): { forSale: number; requests: number } | null {
  const sale = useQuery(() => [where('status', '==', 'open'), where('cardId', '==', cardId), orderBy('price', 'asc'), limit(50)], [cardId])
  const asks = useQuery<CardRequest>(() => [where('status', '==', 'open'), where('cardId', '==', cardId), limit(50)], [cardId], 'requests')
  return sale && asks ? { forSale: sale.length, requests: asks.filter((r) => r.expiresAt > Date.now()).length } : null
}

// ---- Profiles and showcases (2026-12-05; server/functions/src/showcase.ts) ----

export const SHOWCASE_MAX = 6
export interface ShowcaseCard { pullId: string; cardId: string; tier: Tier; foil: boolean; variant?: Variant; serial: number | null }
/** A player's public numbers (the leaderboard sheet, leaders/{uid}) */
export interface PublicPlayer {
  uid: string; name: string; places: number; countries: number; opened: number; rarity: number; stamps: number
  byTier?: Record<Tier, number>; since?: number | null
}

/** A player's showcase, live. null while loading. */
export function useShowcase(uid: string | null): ShowcaseCard[] | null {
  const [cards, setCards] = useState<ShowcaseCard[] | null>(null)
  useEffect(() => {
    if (!uid) { setCards([]); return }
    setCards(null)
    return onSnapshot(doc(getFirestore(firebase()), 'showcases', uid), (s) => setCards((s.data()?.cards as ShowcaseCard[] | undefined) ?? []), () => setCards([]))
  }, [uid])
  return cards
}

/** A player by their username: their public sheet. undefined while loading, null if there is nobody by that name. */
export function usePlayer(name: string | null): PublicPlayer | null | undefined {
  const rows = useQuery<PublicPlayer>(name ? () => [where('name', '==', name), limit(1)] : null, [name], 'leaders')
  if (!name) return null
  if (!rows) return undefined
  return rows[0] ? { ...rows[0], uid: (rows[0] as unknown as { id: string }).id } : null
}

/** Where a rarity score ranks among every player (1 = the rarest collection). */
export function useRarityRank(score: number | null): number | null {
  const [rank, setRank] = useState<number | null>(null)
  useEffect(() => {
    if (score == null) { setRank(null); return }
    let on = true
    getCountFromServer(query(collection(getFirestore(firebase()), 'leaders'), where('rarity', '>', score)))
      .then((c) => { if (on) setRank(c.data().count + 1) }, () => { if (on) setRank(null) })
    return () => { on = false }
  }, [score])
  return rank
}
