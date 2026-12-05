// Usernames (developer, 2026-12-03: "add usernames back in"; every new player must pick one first, at least 3
// characters, unique). Shown on market listings and the Profile.
//   users/{uid}            { username, usernameLower, ... }
//   usernames/{lower}      { uid, at }    the claim: one document per name, so two players can't take the same one
// A name is 3 to 20 characters: letters, digits and underscores. Unique ignoring case ("Sam" and "sam" are one name)
// but shown as typed. Changing your name frees the old one.
import { FieldValue, type Firestore } from 'firebase-admin/firestore'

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
