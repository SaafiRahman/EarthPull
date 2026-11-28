// Cloud Functions entry points. Players call these from the browser; the functions use the Admin SDK, which
// bypasses the security rules, so only this code can write pack state, serial counters and pulls.
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { LocalUsed, NoPacks, NoTownNearby, openLocalPack as openLocal, openPack as open } from './packs.js'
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

export const setHometown = onCall(OPTS, async (req) => {
  const uid = req.auth?.uid
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.')
  const cardId = String(req.data?.cardId ?? '')
  const card = loadPool().byId.get(cardId)
  if (!card || !cardId.startsWith('gn:')) throw new HttpsError('invalid-argument', 'Pick a town from the list.')
  const state = await db.doc(`pack_state/${uid}`).get()
  if ((state.data()?.opened ?? 0) > 0) throw new HttpsError('failed-precondition', 'The hometown pack has already been opened.')
  // Only the town is stored (Game Design privacy rules), never an exact location.
  await db.doc(`users/${uid}`).set({ hometownCard: cardId }, { merge: true })
  return { ok: true }
})
