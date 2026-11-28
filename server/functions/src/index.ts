// Cloud Functions entry points. Players call these from the browser; the functions use the Admin SDK, which
// bypasses the security rules, so only this code can write pack state, serial counters and pulls.
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { LocalUsed, NoPacks, openLocalPack as openLocal, openPack as open } from './packs.js'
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

/** Today's local pack. `townId`: the town the player is in (the browser turns a rough location into the nearest
 *  town; only the town is ever sent or stored). `offsetMin`: the player's UTC offset in minutes, for when their day
 *  starts. */
export const openLocalPack = onCall(OPTS, async (req) => {
  const uid = req.auth?.uid
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to open packs.')
  const townId = String(req.data?.townId ?? '')
  const offsetMin = Number(req.data?.offsetMin ?? 0)
  const town = loadPool().byId.get(townId)
  if (!town || !townId.startsWith('gn:')) throw new HttpsError('invalid-argument', 'Pick a town from the list.')
  if (!Number.isInteger(offsetMin) || Math.abs(offsetMin) > 14 * 60) throw new HttpsError('invalid-argument', 'Bad time zone.')
  try {
    return { pulls: await openLocal(db, loadPool(), uid, townId, { offsetMin }) }
  } catch (e) {
    if (e instanceof LocalUsed) throw new HttpsError('resource-exhausted', 'Local pack already opened today.', { nextLocal: e.nextLocal })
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
