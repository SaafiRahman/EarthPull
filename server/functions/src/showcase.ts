// Showcases and public profiles (developer, 2026-12-05: "display some of their like best cards in like a showcase that
// other people can like click on their profile and see"). Up to SHOWCASE_MAX of the player's own cards, picked by them;
// any player's name in the game opens their profile (web/src/PlayerProfile.tsx), laid out as the "display case" mock.
//
// Firestore layout
//   showcases/{uid}  { cards: ShowcaseCard[] (in the order picked), at }   readable by every signed-in player
//   pulls/{id}.showcased  true while the copy is in its owner's showcase
// A showcased copy that leaves its owner (sold, traded, sold to a request, quick sold) drops out of the showcase: the
// pulls/{id} trigger in index.ts calls dropShowcased. The profile's numbers come from the public leaders/{uid} sheet.
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { tierNow } from './pool.js'
import { MarketError } from './market.js'

export const SHOWCASE_MAX = 6
export interface ShowcaseCard { pullId: string; cardId: string; tier: string; foil: boolean; variant?: string; serial: number | null }

/** Replace the player's showcase with these copies of theirs, in this order (an empty list clears it). */
export async function setShowcase(db: Firestore, uid: string, raw: unknown): Promise<ShowcaseCard[]> {
  if (!Array.isArray(raw) || raw.some((x) => typeof x !== 'string' || !x)) throw new MarketError('invalid-argument', 'Pick cards to show.')
  const ids = [...new Set(raw as string[])]
  if (ids.length > SHOWCASE_MAX) throw new MarketError('invalid-argument', `Show up to ${SHOWCASE_MAX} cards.`)
  const ref = db.doc(`showcases/${uid}`)
  return db.runTransaction(async (tx) => {
    const [old, ...pulls] = await Promise.all([tx.get(ref), ...ids.map((id) => tx.get(db.doc(`pulls/${id}`)))])
    const cards: ShowcaseCard[] = pulls.map((p) => {
      const d = p.data()
      if (!d || d.uid !== uid) throw new MarketError('not-found', "One of those cards isn't in your collection any more.")
      return { pullId: p.id, cardId: d.cardId, tier: tierNow(d.cardId, d.tier), foil: !!d.foil, ...(d.variant ? { variant: d.variant } : {}), serial: d.serial ?? null }
    })
    const before = new Set(((old.data()?.cards ?? []) as ShowcaseCard[]).map((c) => c.pullId))
    // Every read is done: mark the new copies, unmark the ones taken out (if still the player's)
    for (const id of before) if (!ids.includes(id)) tx.update(db.doc(`pulls/${id}`), { showcased: FieldValue.delete() })
    for (const p of pulls) if (!before.has(p.id) || !p.data()?.showcased) tx.update(p.ref, { showcased: true })
    tx.set(ref, { cards, at: FieldValue.serverTimestamp() })
    return cards
  }).catch((e) => {
    // A copy that was taken out of the showcase may be gone already (sold): update() fails; retry without touching it
    if ((e as { code?: number }).code === 5) return dropMissing(db, uid, ids)
    throw e
  })
}

async function dropMissing(db: Firestore, uid: string, ids: string[]): Promise<ShowcaseCard[]> {
  const ref = db.doc(`showcases/${uid}`)
  const old = ((await ref.get()).data()?.cards ?? []) as ShowcaseCard[]
  for (const c of old) if (!ids.includes(c.pullId)) {
    const p = await db.doc(`pulls/${c.pullId}`).get()
    if (p.exists && p.data()?.uid === uid) await p.ref.update({ showcased: FieldValue.delete() })
  }
  await ref.set({ cards: old.filter((c) => ids.includes(c.pullId)) }, { merge: true })
  return setShowcase(db, uid, ids)
}

/** A copy that was in `owner`'s showcase changed hands or is gone: take it out (trigger on pulls/{id}). */
export async function dropShowcased(db: Firestore, owner: string, pullId: string, stillThere: boolean): Promise<void> {
  const ref = db.doc(`showcases/${owner}`)
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref)
    const cards = (s.data()?.cards ?? []) as ShowcaseCard[]
    if (cards.some((c) => c.pullId === pullId)) tx.set(ref, { cards: cards.filter((c) => c.pullId !== pullId), at: FieldValue.serverTimestamp() })
    if (stillThere) tx.update(db.doc(`pulls/${pullId}`), { showcased: FieldValue.delete() })
  })
}
