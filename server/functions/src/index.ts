// Cloud Functions entry points. Players call these from the browser; the functions use the Admin SDK, which
// bypasses the security rules, so only this code can write pack state, serial counters and pulls.
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { HttpsError, onCall } from 'firebase-functions/v2/https'
import { onDocumentWritten } from 'firebase-functions/v2/firestore'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import { setGlobalOptions } from 'firebase-functions/v2'
import { MarketError, buyListing as buy, cancelListing as cancel, listCard as list, quickSell as qsell, reportListing as report } from './market.js'
import { BadPack, LocalUsed, NoPacks, NoPremium, NoTownNearby, NotEnoughStamps, nearestTown, openLocalPack as openLocal, openPack as open, openPremiumPack, resetForTesting } from './packs.js'
import { loadPool } from './pool.js'

// The card pool with Europe (2026-12-05: 360,000+ cards) peaks at about 300 MB while it is read, over the default 256 MB.
setGlobalOptions({ memory: '512MiB' })
import { NameError, clearName, offensiveNames, setUsername as claimName } from './users.js'
import { QuestError, claimQuest as claim } from './quests.js'
import { acceptTrade as acceptT, addFriend as addF, answerFriend as answerF, closeTrade, counterTrade as counterT, proposeTrade as proposeT, tradableCards } from './trades.js'
import { syncAchievements as syncAch } from './achievements.js'
import { refreshLeader } from './leaders.js'
import { cancelRequest, expireRequests, fillRequest, postRequest } from './requests.js'
import { dropShowcased, setShowcase as saveShowcase } from './showcase.js'
import { sendReport as saveReport } from './reports.js'

initializeApp()
const db = getFirestore()

// App Check gets enforced in production (Architecture: bot protection); off for the emulator.
const OPTS = { enforceAppCheck: false }

/** Open a free premium pack with a voucher from clearing the day's quests. Returns { pulls }. */
export const openPremium = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  try {
    return { pulls: await openPremiumPack(db, loadPool(), uid) }
  } catch (e) {
    if (e instanceof NoPremium) throw new HttpsError('failed-precondition', "No free premium pack. Finish all of today's quests to get one.")
    throw e
  }
})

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
    if (e instanceof LocalUsed) throw new HttpsError('resource-exhausted', 'Your local pack is not ready yet.', { nextLocal: e.nextLocal })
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

/** Pick or change your username (developer, 2026-12-03). `name`: 3 to 20 letters, digits or _, unique ignoring case.
 *  Returns { name }. */
export const setUsername = onCall(OPTS, async (req) => {
  const uid = req.auth?.uid
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.')
  try {
    const name = await claimName(db, uid, req.data?.name)
    await refreshLeader(db, uid) // the boards show the new name
    return { name }
  } catch (e) {
    if (e instanceof NameError) throw new HttpsError(e.code, e.message)
    throw e
  }
})

// ---- Stamps and the market (Decisions 2026-12-03) ----

const signedIn = (uid: string | undefined): string => {
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.')
  return uid
}
/** The market's refusals reach the player as they are; anything else is a real error. */
async function market<T>(run: () => Promise<T>): Promise<T> {
  try { return await run() } catch (e) {
    if (e instanceof MarketError) throw new HttpsError(e.code, e.message)
    throw e
  }
}

/** Buy a pack from the shop with Stamps; it opens straight away. `type`: normal | area | country | local; `id`: the
 *  area or country; a local pack also sends `lat`, `lon` like openLocalPack. Returns { pulls } (and { town } for local). */
export const buyPack = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  const type = String(req.data?.type ?? 'normal'), id = String(req.data?.id ?? '')
  try {
    if (type === 'local') {
      const lat = Number(req.data?.lat), lon = Number(req.data?.lon)
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        throw new HttpsError('invalid-argument', 'Local packs need your location.')
      }
      return await openLocal(db, loadPool(), uid, { lat, lon }, { bought: true })
    }
    if (type === 'premium') return { pulls: await openPremiumPack(db, loadPool(), uid, { bought: true }) }
    if (type !== 'normal' && type !== 'area' && type !== 'country') throw new BadPack()
    return { pulls: await open(db, loadPool(), uid, { bought: true, ...(type === 'normal' ? {} : { spec: { type, id } }) }) }
  } catch (e) {
    if (e instanceof NotEnoughStamps) throw new HttpsError('failed-precondition', `That pack costs ${e.price} Stamps; you have ${e.stamps}.`)
    if (e instanceof BadPack) throw new HttpsError('invalid-argument', 'That pack is not for sale.')
    if (e instanceof NoTownNearby) throw new HttpsError('failed-precondition', 'No places near you yet.')
    throw e
  }
})

export const listCard = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  return { listing: await market(() => list(db, uid, String(req.data?.pullId ?? ''), Number(req.data?.price))) }
})

export const cancelListing = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  await market(() => cancel(db, uid, String(req.data?.listingId ?? '')))
  return { ok: true }
})

export const buyListing = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  return market(() => buy(db, uid, String(req.data?.listingId ?? ''), loadPool()))
})

export const reportListing = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  await market(() => report(db, uid, String(req.data?.listingId ?? ''), String(req.data?.reason ?? '')))
  return { ok: true }
})

/** Quick sell copies back to the game for a small fixed price (developer, 2026-12-03). `pullIds`: the copies.
 *  Returns { stamps, sold }. */
export const quickSell = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  return market(() => qsell(db, uid, req.data?.pullIds))
})

/** Claim a finished daily quest (developer, 2026-12-03). `id`: one of today's quests. Returns { stamps }. */
export const claimQuest = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  try {
    return { stamps: await claim(db, uid, req.data?.id) }
  } catch (e) {
    if (e instanceof QuestError) throw new HttpsError(e.code, e.message)
    throw e
  }
})

// ---- Trading and friends (developer, 2026-12-04; trades.ts) ----

/** Send a trade request. `to`: their username; `give`/`get`: pull ids (yours / theirs); `giveStamps`/`getStamps`.
 *  Returns { id }. */
export const proposeTrade = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  return { id: await market(() => proposeT(db, uid, req.data?.to, req.data ?? {})) }
})

/** Answer a trade request: `how` accept | decline | cancel (your own) | counter (with an offer like proposeTrade's). */
export const answerTrade = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  const id = String(req.data?.id ?? ''), how = String(req.data?.how ?? '')
  if (how === 'accept') { await market(() => acceptT(db, uid, id)); return { ok: true } }
  if (how === 'decline' || how === 'cancel') { await market(() => closeTrade(db, uid, id, how)); return { ok: true } }
  if (how === 'counter') return { id: await market(() => counterT(db, uid, id, req.data ?? {})) }
  throw new HttpsError('invalid-argument', 'Unknown answer.')
})

/** Another player's cards that could be traded. `name`: their username. Returns { uid, name, cards }. */
export const playerCards = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  return market(() => tradableCards(db, uid, req.data?.name))
})

/** Friends: `name` to send a request (or accept theirs); `uid` with `accept` true/false to answer, cancel or unfriend. */
export const friend = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  if (req.data?.name != null) return { result: await market(() => addF(db, uid, req.data.name)) }
  await market(() => answerF(db, uid, String(req.data?.uid ?? ''), !!req.data?.accept))
  return { result: 'ok' }
})

// ---- Requests (developer, 2026-12-05; requests.ts) ----

/** A request for a card: `how` post ({ cardId, finish, price }; returns { id }) | cancel ({ id }) | fill ({ id, pullId }:
 *  sell your copy at its price; returns { got }) | sweep (close your own requests past their time). Counter offers are
 *  trade requests: proposeTrade with `requestId`. */
export const request = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  const how = String(req.data?.how ?? '')
  if (how === 'post') return { id: await market(() => postRequest(db, uid, req.data ?? {}, loadPool())) }
  if (how === 'cancel') { await market(() => cancelRequest(db, uid, req.data?.id)); return { ok: true } }
  if (how === 'fill') return market(() => fillRequest(db, uid, req.data?.id, req.data?.pullId, loadPool()))
  if (how === 'sweep') return { closed: await expireRequests(db, Date.now(), uid) }
  throw new HttpsError('invalid-argument', 'Unknown request action.')
})

/** A bug report or a message to the developer (reports.ts). */
export const sendReport = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  return { id: await market(() => saveReport(db, uid, (req.data ?? {}) as Record<string, unknown>)) }
})

/** Every hour, close requests past their time and give their Stamps back. */
export const expireOldRequests = onSchedule('every 60 minutes', async () => { await expireRequests(db) })

/** Offensive usernames saved before the filter (names.ts, 2026-12-05), or past a word the filter learns later: taken
 *  away, so the player must pick a new one. Runs every 6 hours; "Run now" in the Cloud Scheduler console runs it at once. */
export const clearOffensiveNames = onSchedule('every 6 hours', async () => {
  for (const { uid } of await offensiveNames(db)) await clearName(db, uid)
})

// ---- Showcases (developer, 2026-12-05; showcase.ts) ----

/** Set your showcase: `pullIds`, up to 6 of your cards in order. Returns { cards }. */
export const setShowcase = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  return { cards: await market(() => saveShowcase(db, uid, req.data?.pullIds)) }
})

/** A showcased copy that changes owner or is deleted leaves its old owner's showcase. Only showcased copies do work. */
export const keepShowcases = onDocumentWritten('pulls/{id}', async (e) => {
  const before = e.data?.before.data(), after = e.data?.after.data()
  if (!before?.showcased) return
  if (after && after.uid === before.uid) return
  await dropShowcased(db, before.uid as string, e.params.id, !!after)
})

/** Achievements (achievements.ts): build the player's totals from their history if they aren't kept yet (players from
 *  before achievements), paying every step already reached. The game calls it after sign-in; a no-op after the first
 *  time. Returns { earned }: the step ids paid now. */
export const syncAchievements = onCall(OPTS, async (req) => {
  const uid = signedIn(req.auth?.uid)
  const earned = await syncAch(db, loadPool(), uid)
  await refreshLeader(db, uid) // players from before leaderboards get their sheet on sign-in
  return { earned }
})

/** Leaderboards (leaders.ts): whenever a player's Stamps or totals change, by any function, update their public sheet. */
export const updateLeader = onDocumentWritten('pack_state/{uid}', async (e) => { await refreshLeader(db, e.params.uid) })

