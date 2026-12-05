// The player's cards as album entries (the album itself is Album.tsx since the map-first redesign, 2026-11-29)
import type { IndexCard, Pool, Variant } from './data'
import type { GameState } from './game'

export interface OwnedCard {
  key: string; card: IndexCard; serial: number | null; copies: number; at: number
  hometown: boolean; foil: boolean; variant?: Variant; local?: string
  /** The real game: every copy in this entry, lowest serial first, for selling one (market, 2026-12-03) */
  each: Copy[]
  /** Discovered but no copy left (sold): shown faded in the Atlas (2026-12-03) */
  gone?: boolean
  /** Never found: the Atlas's Every card glossary shows it greyed out (2026-12-05) */
  missing?: boolean
}
export interface Copy { pullId: string; serial: number | null; listing?: string; fav?: boolean }

/** One entry per card and variant (plain, foil, the other variants, Local-stamped): the lowest serial owned, copies, latest pull time. */
export function ownedCards(pool: Pool, state: GameState): OwnedCard[] {
  const m = new Map<string, OwnedCard>()
  for (const o of state.owned) {
    const card = pool.byId.get(o.id)
    if (!card) continue
    const key = `${o.id}|${o.foil ? 'foil' : ''}|${o.variant ?? ''}|${o.local ?? ''}|${o.hometown ? 'home' : ''}`
    const cur = m.get(key)
    const copy = o.pullId ? [{ pullId: o.pullId, serial: o.serial, listing: o.listing, fav: o.fav }] : []
    if (!cur) m.set(key, { key, card, serial: o.serial, copies: 1, at: o.at, hometown: !!o.hometown, foil: !!o.foil, variant: o.variant, local: o.local, each: copy })
    else {
      cur.each.push(...copy)
      cur.copies += 1
      cur.at = Math.max(cur.at, o.at)
      if (o.serial != null && (cur.serial == null || o.serial < cur.serial)) cur.serial = o.serial
    }
  }
  for (const o of m.values()) o.each.sort((a, b) => (a.serial ?? Infinity) - (b.serial ?? Infinity))
  return [...m.values()]
}
