// Leaderboards (developer, 2026-12-04), against the Firestore emulator (npm test starts it). The trigger that calls
// refreshLeader isn't run by the emulator here, so the tests call it the way the trigger does.
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { emptyStats, syncAchievements } from '../src/achievements.js'
import { LIMITED_POINTS, OBSIDIAN_POINTS, RARITY_POINTS, rarityScore, refreshLeader } from '../src/leaders.js'
import { openPack } from '../src/packs.js'
import { loadPool } from '../src/pool.js'
import { setUsername } from '../src/users.js'

const PROJECT = 'demo-ptp'
if (!getApps().length) initializeApp({ projectId: PROJECT })
const db = getFirestore()
const pool = loadPool()

async function clearDb() {
  const host = process.env.FIRESTORE_EMULATOR_HOST
  assert.ok(host, 'run with the Firestore emulator (npm test)')
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
}
const sheet = async (uid: string) => (await db.doc(`leaders/${uid}`).get()).data()

describe('Leaderboards', () => {
  beforeEach(clearDb)

  it('scores rarity from the places found, limited runs and Obsidians', () => {
    const st = emptyStats()
    st.byTier = { Common: 4, Rare: 2, Epic: 1, Legendary: 1, Mythic: 1 }
    st.limited = 2; st.obsidian = 1
    assert.equal(rarityScore(st), 4 * RARITY_POINTS.Common + 2 * RARITY_POINTS.Rare + RARITY_POINTS.Epic + RARITY_POINTS.Legendary
      + RARITY_POINTS.Mythic + 2 * LIMITED_POINTS + OBSIDIAN_POINTS)
  })

  it("a player's sheet follows their Stamps, places and name", async () => {
    await setUsername(db, 'ann', 'Ann')
    await syncAchievements(db, pool, 'ann') // totals kept from here on
    await openPack(db, pool, 'ann')
    await refreshLeader(db, 'ann')
    const st = (await db.doc('pack_state/ann').get()).data()!
    let s = await sheet('ann')
    assert.ok(s)
    assert.equal(s.name, 'Ann')
    assert.equal(s.stamps, st.stamps)
    assert.equal(s.places, st.stats.places)
    assert.ok(s.places >= 1 && s.places <= 5)
    assert.equal(s.rarity, rarityScore(st.stats))
    await db.doc('pack_state/ann').set({ stamps: 777 }, { merge: true })
    await refreshLeader(db, 'ann')
    assert.equal((await sheet('ann'))!.stamps, 777)
    await setUsername(db, 'ann', 'Annie')
    await refreshLeader(db, 'ann')
    s = await sheet('ann')
    assert.equal(s!.name, 'Annie')
  })

  it('writes only when something changed, and no sheet without a username', async () => {
    await openPack(db, pool, 'nobody')
    await refreshLeader(db, 'nobody')
    assert.equal(await sheet('nobody'), undefined)
    await setUsername(db, 'bea', 'Bea')
    await refreshLeader(db, 'bea')
    const first = (await db.doc('leaders/bea').get()).updateTime
    await refreshLeader(db, 'bea')
    assert.deepEqual((await db.doc('leaders/bea').get()).updateTime, first)
  })

  it('the boards are plain queries: most Stamps first', async () => {
    for (const [uid, money] of [['amy', 50], ['ari', 900], ['ash', 300]] as const) {
      await setUsername(db, uid, uid)
      await db.doc(`pack_state/${uid}`).set({ stamps: money }, { merge: true })
      await refreshLeader(db, uid)
    }
    const top = await db.collection('leaders').orderBy('stamps', 'desc').limit(2).get()
    assert.deepEqual(top.docs.map((d) => d.id), ['ari', 'ash'])
    const above = await db.collection('leaders').where('stamps', '>', 300).count().get()
    assert.equal(above.data().count + 1, 2, "ash's rank")
  })
})
