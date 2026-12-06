// Leaderboards (developer, 2026-12-04: "add leaderboards ... categories for like most stamps, rarest cards, most
// discovered"). pack_state and users are private, so the server keeps one public score sheet per player:
//   leaders/{uid} { name, stamps, places, rarity, mythic, legendary, epic, at }
//   (2026-12-05, public profiles) also { countries, opened, byTier, since }: the numbers another player's profile shows
// Signed-in players may read every sheet (the boards are queries ordered by one field); only the server writes them.
// refreshLeader runs whenever a player's pack_state changes (index.ts: a Firestore trigger), when they change their
// name and when they sign in (so players from before leaderboards get a sheet). A player with no username has none.
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { emptyStats, statsOf, type Stats } from './achievements.js'
import { stampsOf, type PackState } from './packs.js'
import type { Tier } from './pool.js'

/** Rarest cards: points for every place a player has found (kept after selling, like "most discovered"), roughly
 *  in step with how rare each rarity is, plus limited-run copies and Obsidian 1 of 1s. The website shows the same
 *  numbers (web/src/Leaderboards.tsx): keep the two in step. */
export const RARITY_POINTS: Record<Tier, number> = { Common: 1, Rare: 3, Epic: 10, Legendary: 50, Mythic: 500 }
export const LIMITED_POINTS = 100, OBSIDIAN_POINTS = 1000

export function rarityScore(st: Stats): number {
  let n = 0
  for (const [t, pts] of Object.entries(RARITY_POINTS)) n += (st.byTier[t as Tier] ?? 0) * pts
  return n + st.limited * LIMITED_POINTS + st.obsidian * OBSIDIAN_POINTS
}

export interface Leader {
  name: string; stamps: number; places: number; rarity: number; mythic: number; legendary: number; epic: number
  countries: number; opened: number; byTier: Record<Tier, number>; since: number | null
}
/** The board fields for a player's pack_state and name. Players whose totals aren't built yet count as 0 found. */
export function leaderOf(s: (Partial<PackState> & { stats?: Stats }) | undefined, name: string, since: number | null = null): Leader {
  const st = statsOf(s) ?? emptyStats()
  // Stamps set aside for card requests (requests.ts) still count toward the most-Stamps board
  return { name, stamps: stampsOf(s) + (s?.held ?? 0), places: st.places, rarity: rarityScore(st), mythic: st.byTier.Mythic ?? 0, legendary: st.byTier.Legendary ?? 0, epic: st.byTier.Epic ?? 0,
    countries: st.countries.length, opened: s?.opened ?? 0, since,
    byTier: { Common: st.byTier.Common ?? 0, Rare: st.byTier.Rare ?? 0, Epic: st.byTier.Epic ?? 0, Legendary: st.byTier.Legendary ?? 0, Mythic: st.byTier.Mythic ?? 0 } }
}

/** Bring a player's sheet up to date (or remove it if they have no name). Writes only when something changed. */
export async function refreshLeader(db: Firestore, uid: string): Promise<void> {
  const ref = db.doc(`leaders/${uid}`)
  await db.runTransaction(async (tx) => {
    const [s, u, l] = await Promise.all([tx.get(db.doc(`pack_state/${uid}`)), tx.get(db.doc(`users/${uid}`)), tx.get(ref)])
    const name = u.data()?.username as string | undefined
    if (!name) { if (l.exists) tx.delete(ref); return }
    const next = leaderOf(s.data() as Partial<PackState> | undefined, name, (u.data()?.since as number | undefined) ?? null)
    const old = l.data()
    if (old && (Object.keys(next) as (keyof Leader)[]).every((k) => JSON.stringify(old[k]) === JSON.stringify(next[k]))) return
    tx.set(ref, { ...next, at: FieldValue.serverTimestamp() })
  })
}
