// The player's cards as album entries (the album itself is Album.tsx since the map-first redesign, 2026-11-29)
import type { IndexCard, Pool } from './data'
import type { GameState } from './game'

export interface OwnedCard {
  key: string; card: IndexCard; serial: number | null; copies: number; at: number
  hometown: boolean; foil: boolean; breakout: boolean; local?: string
}

/** One entry per card and variant (plain, foil, Breakout, Local-stamped): the lowest serial owned, copies, latest pull time. */
export function ownedCards(pool: Pool, state: GameState): OwnedCard[] {
  const m = new Map<string, OwnedCard>()
  for (const o of state.owned) {
    const card = pool.byId.get(o.id)
    if (!card) continue
    const key = `${o.id}|${o.foil ? 'foil' : ''}|${o.breakout ? 'bo' : ''}|${o.local ?? ''}|${o.hometown ? 'home' : ''}`
    const cur = m.get(key)
    if (!cur) m.set(key, { key, card, serial: o.serial, copies: 1, at: o.at, hometown: !!o.hometown, foil: !!o.foil, breakout: !!o.breakout, local: o.local })
    else {
      cur.copies += 1
      cur.at = Math.max(cur.at, o.at)
      if (o.serial != null && (cur.serial == null || o.serial < cur.serial)) cur.serial = o.serial
    }
  }
  return [...m.values()]
}
