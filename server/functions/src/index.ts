// Cloud Functions entry points. Players call these from the browser; the functions use the Admin SDK, which
// bypasses the security rules, so only this code can write pack state, serial counters and pulls.
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { LocalUsed, NoPacks, NoTownNearby, nearestTown, openLocalPack as openLocal, openPack as open, resetForTesting } from './packs.js'
import { loadPool } from './pool.js'

initializeApp()
const db = getFirestore()

// App Check gets enforced in production (Architecture: bot protection); off for the emulator.
const OPTS = { enforceAppCheck: false }

export const openPack = onCall(OPTS, async (req) => {
  const uid = req.auth?.uid
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to open packs.')
  try {
    return { pulls: await open(db, loadPool(), uid) }
  } catch (e) {
    if (e instanceof NoPacks) throw new HttpsError('resource-exhausted', 'No packs left.', { nextRefill: e.nextRefill })
    throw e
  }
})

/** Today's local pack, only for players who allowed location (developer, 2026-11-28). `lat`, `lon`: the rough
 *  position the browser was given (it rounds to 2 decimals, about 1 km); the server picks the nearest town, keeps only
 *  that, and never stores the position. `offsetMin`: the player's UTC offset in minutes, for when their day starts.
 *  Returns { town, pulls }. */
export const openLocalPack = onCall(OPTS, async (req) => {
  const uid = req.auth?.uid
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to open packs.')
  const lat = Number(req.data?.lat), lon = Number(req.data?.lon)
  const offsetMin = Number(req.data?.offsetMin ?? 0)
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new HttpsError('invalid-argument', 'Local packs need your location.')
  }
  if (!Number.isInteger(offsetMin) || Math.abs(offsetMin) > 14 * 60) throw new HttpsError('invalid-argument', 'Bad time zone.')
  try {
    return await openLocal(db, loadPool(), uid, { lat, lon }, { offsetMin })
  } catch (e) {
    if (e instanceof LocalUsed) throw new HttpsError('resource-exhausted', 'Local pack already opened today.', { nextLocal: e.nextLocal })
    if (e instanceof NoTownNearby) throw new HttpsError('failed-precondition', 'No places near you yet.')
    throw e
  }
})

/** The Firebase project these functions run in (set by the Functions runtime and the emulator). */
function projectId(): string {
  try { return JSON.parse(process.env.FIREBASE_CONFIG ?? '{}').projectId ?? process.env.GCLOUD_PROJECT ?? '' } catch { return process.env.GCLOUD_PROJECT ?? '' }
}
// Testing tools work on staging and the local emulator only, never on prod
const TESTING_PROJECTS = new Set(['pull-the-planet-staging', 'demo-ptp'])

/** Testing only: { which: 'normal' } refills the timed packs, { which: 'local' } makes today's local pack available. */
export const resetPacksForTesting = onCall(OPTS, async (req) => {
  if (!TESTING_PROJECTS.has(projectId())) throw new HttpsError('permission-denied', 'Testing tools are off in this project.')
  const uid = req.auth?.uid
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.')
  await resetForTesting(db, uid, req.data?.which === 'local' ? 'local' : 'normal')
  return { ok: true }
})

/** The hometown comes from the player's location, not a typed town (developer, 2026-12-03), so nobody can pick a town
 *  for the rare cards near it. `lat`, `lon`: the rough position the browser was given (rounded to about 1 km); the
 *  server picks the nearest town the same way the local pack does and stores only that town, never the position.
 *  Returns { town }. */
export const setHometown = onCall(OPTS, async (req) => {
  const uid = req.auth?.uid
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.')
  const lat = Number(req.data?.lat), lon = Number(req.data?.lon)
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new HttpsError('invalid-argument', 'Your hometown needs your location.')
  }
  const state = await db.doc(`pack_state/${uid}`).get()
  if ((state.data()?.opened ?? 0) > 0) throw new HttpsError('failed-precondition', 'The hometown pack has already been opened.')
  const town = nearestTown(loadPool(), lat, lon)
  if (!town) throw new HttpsError('failed-precondition', 'There are no towns near you in the game yet.')
  await db.doc(`users/${uid}`).set({ hometownCard: town.id }, { merge: true })
  return { town: town.id }
})
