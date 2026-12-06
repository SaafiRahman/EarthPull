// Usernames (developer, 2026-12-03: "add usernames back in"; every new player must pick one first, at least 3
// characters, unique). Shown on market listings and the Profile.
//   users/{uid}            { username, usernameLower, ... }
//   usernames/{lower}      { uid, at }    the claim: one document per name, so two players can't take the same one
// A name is 3 to 20 characters: letters, digits and underscores. Unique ignoring case ("Sam" and "sam" are one name)
// but shown as typed. Changing your name frees the old one.
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { offensive } from './names.js'

export const MIN_NAME = 3, MAX_NAME = 20
const PATTERN = /^[A-Za-z0-9_]+$/
// Names that would pass for the game or its staff
const RESERVED = ['admin', 'administrator', 'moderator', 'mod', 'support', 'staff', 'system', 'official', 'pulltheplanet', 'pull_the_planet', 'anonymous', 'deleted']

export class NameError extends Error {
  constructor(public code: 'invalid-argument' | 'already-exists', message: string) { super(message) }
}

/** Why a name can't be used, or null if it can (the same check runs in the browser for quick feedback). */
export function nameProblem(name: string): string | null {
  if (name.length < MIN_NAME) return `At least ${MIN_NAME} characters.`
  if (name.length > MAX_NAME) return `At most ${MAX_NAME} characters.`
  if (!PATTERN.test(name)) return 'Only letters, numbers and _.'
  if (RESERVED.includes(name.toLowerCase())) return 'That name is reserved.'
  // Slurs and profanity, however they're spelled (names.ts, 2026-12-05)
  if (offensive(name)) return "That name isn't allowed. Pick another."
  return null
}

/** Claim `raw` for the player, freeing their old name. Returns the name as saved. */
export async function setUsername(db: Firestore, uid: string, raw: unknown): Promise<string> {
  const name = String(raw ?? '').trim()
  const problem = nameProblem(name)
  if (problem) throw new NameError('invalid-argument', problem)
  const lower = name.toLowerCase()
  await db.runTransaction(async (tx) => {
    const claim = db.doc(`usernames/${lower}`), user = db.doc(`users/${uid}`)
    const [c, u] = await Promise.all([tx.get(claim), tx.get(user)])
    if (c.exists && c.data()?.uid !== uid) throw new NameError('already-exists', 'That username is taken.')
    const old = u.data()?.usernameLower as string | undefined
    if (old && old !== lower) tx.delete(db.doc(`usernames/${old}`))
    tx.set(claim, { uid, at: FieldValue.serverTimestamp() })
    // `since` (2026-12-05, public profiles): when the player first picked a name, shown as "Exploring since"
    tx.set(user, { username: name, usernameLower: lower, ...(u.data()?.since ? {} : { since: Date.now() }) }, { merge: true })
  })
  return name
}

/** Take an offensive name away (2026-12-05): the player picks a new one next time they open the game, and every copy of
 *  the name shown to others is blanked: the leaderboard sheet, open market listings and card requests, trades,
 *  friendships and the notifications other players got. Returns how many documents changed. */
export async function clearName(db: Firestore, uid: string): Promise<number> {
  const user = await db.doc(`users/${uid}`).get()
  const lower = user.data()?.usernameLower as string | undefined
  const writes: [FirebaseFirestore.DocumentReference, Record<string, unknown>][] = []
  writes.push([user.ref, { username: FieldValue.delete(), usernameLower: FieldValue.delete() }])
  if (lower) {
    const claim = await db.doc(`usernames/${lower}`).get()
    if (claim.exists && claim.data()?.uid === uid) writes.push([claim.ref, { __delete: true }])
  }
  const leader = await db.doc(`leaders/${uid}`).get()
  if (leader.exists) writes.push([leader.ref, { __delete: true }])
  const each = async (q: FirebaseFirestore.Query, fields: (d: FirebaseFirestore.DocumentData) => Record<string, unknown> | null) => {
    for (const d of (await q.get()).docs) { const f = fields(d.data()); if (f) writes.push([d.ref, f]) }
  }
  await each(db.collection('listings').where('sellerUid', '==', uid), () => ({ sellerName: null }))
  await each(db.collection('requests').where('uid', '==', uid), () => ({ name: null }))
  await each(db.collection('trades').where('uids', 'array-contains', uid), (t) => (t.from === uid ? { fromName: null } : { toName: null }))
  await each(db.collection('friendships').where('uids', 'array-contains', uid), () => ({ [`names.${uid}`]: null }))
  // What other players were told: "<name> bought your card", "<name> sent a trade", "<name> filled your request"
  const name = user.data()?.username as string | undefined
  if (name) {
    await each(db.collection('notifications').where('name', '==', name), () => ({ name: null }))
    await each(db.collection('notifications').where('buyer', '==', name), () => ({ buyer: null }))
  }
  const batchSize = 400
  for (let i = 0; i < writes.length; i += batchSize) {
    const b = db.batch()
    for (const [ref, f] of writes.slice(i, i + batchSize)) { if ('__delete' in f) b.delete(ref); else b.update(ref, f) }
    await b.commit()
  }
  return writes.length
}

/** Every player whose current name the filter now refuses. */
export async function offensiveNames(db: Firestore): Promise<{ uid: string; name: string }[]> {
  const out: { uid: string; name: string }[] = []
  for (const d of (await db.collection('users').where('usernameLower', '!=', null).get()).docs) {
    const name = d.data().username as string | undefined
    if (name && offensive(name)) out.push({ uid: d.id, name })
  }
  return out
}
