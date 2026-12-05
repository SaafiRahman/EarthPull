// Daily quests (developer, 2026-12-03), against the Firestore emulator (npm test starts it).
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { MIN_PACKS_TO_SELL, quickSell } from '../src/market.js'
import { openPack } from '../src/packs.js'
import { loadPool } from '../src/pool.js'
import { paidFor } from '../src/achievements.js'
import { QUESTS_PER_DAY, QuestError, claimQuest, dayOf, questsFor } from '../src/quests.js'

const PROJECT = 'demo-ptp'
if (!getApps().length) initializeApp({ projectId: PROJECT })
const db = getFirestore()
const pool = loadPool()
async function clearDb() {
  const host = process.env.FIRESTORE_EMULATOR_HOST
  assert.ok(host, 'run with the Firestore emulator (npm test)')
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
}
const state = async (uid: string) => (await db.doc(`pack_state/${uid}`).get()).data()!
/** The balance less what achievements paid (achievements.ts) */
const net = async (uid: string) => { const d = await state(uid); return (d.stamps as number) - paidFor(d.ach) }
const refused = (e: unknown) => e instanceof QuestError

describe('Daily quests', () => {
  beforeEach(clearDb)

  it('three quests a day, each counting something different, changing day to day', () => {
    const days = Array.from({ length: 30 }, (_, i) => questsFor(dayOf(Date.UTC(2026, 11, 1 + i))))
    for (const qs of days) {
      assert.equal(qs.length, QUESTS_PER_DAY)
      assert.equal(new Set(qs.map((q) => q.stat)).size, QUESTS_PER_DAY)
    }
    assert.ok(new Set(days.map((qs) => qs.map((q) => q.id).join())).size > 3)
  })

  it('packs and sales count; a finished quest pays once; unfinished or foreign ones are refused', async () => {
    const today = questsFor(dayOf(Date.now()))
    for (let i = 0; i < 3; i++) await openPack(db, pool, 'qa')
    const d = (await state('qa')).daily
    assert.equal(d.day, dayOf(Date.now()))
    assert.equal(d.packs, 3)
    assert.ok(d.fresh >= 1)
    await assert.rejects(claimQuest(db, 'qa', 'not-a-quest'), refused)
    // Sell two cards so a sell quest would be done too
    await db.doc('pack_state/qa').set({ opened: MIN_PACKS_TO_SELL }, { merge: true })
    const mine = (await db.collection('pulls').where('uid', '==', 'qa').where('tier', '==', 'Common').limit(2).get()).docs
    if (mine.length === 2) await quickSell(db, 'qa', mine.map((x) => x.id))
    const after = (await state('qa')).daily
    for (const q of today) {
      const before = await net('qa')
      if ((after[q.stat] ?? 0) >= q.need) {
        assert.equal(await claimQuest(db, 'qa', q.id), q.reward)
        assert.equal(await net('qa'), before + q.reward)
        await assert.rejects(claimQuest(db, 'qa', q.id), refused) // only once
      } else await assert.rejects(claimQuest(db, 'qa', q.id), refused)
    }
  })

  it("yesterday's progress doesn't count today", async () => {
    await db.doc('pack_state/qb').set({ stamps: 100, daily: { day: '2000-01-01', packs: 99, fresh: 99, rare: 99, variant: 99, local: 99, sold: 99, claimed: [] } })
    for (const q of questsFor(dayOf(Date.now()))) await assert.rejects(claimQuest(db, 'qb', q.id), refused)
    await openPack(db, pool, 'qb')
    assert.equal((await state('qb')).daily.packs, 1)
  })
  it("claiming the last of the day's quests gives a free premium pack voucher, once", async () => {
    const today = dayOf(Date.now())
    await db.doc('pack_state/qc').set({ stamps: 100, daily: { day: today, packs: 99, fresh: 99, rare: 99, variant: 99, local: 99, sold: 99, claimed: [] } })
    const qs = questsFor(today)
    for (const [i, q] of qs.entries()) {
      await claimQuest(db, 'qc', q.id)
      assert.equal((await state('qc')).premium ?? 0, i === qs.length - 1 ? 1 : 0)
    }
  })
})
