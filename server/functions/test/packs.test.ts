// Runs against the Firestore emulator (npm test starts it). The headline tests: many players pulling the same card at
// the same moment never get the same serial, Mythics are numbered like every other tier, and the local pack is once a day.
import assert from 'node:assert/strict'
import { after, beforeEach, describe, it } from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { paidFor } from '../src/achievements.js'
import { LOCAL_EVERY_MS, LOCAL_RADII_KM, LocalUsed, MAX_PACKS, NEW_CARD_STAMPS, STAMPS_PER_PACK, STARTING_STAMPS, NoPacks, NoTownNearby, REFILL_MS, claimOneOfOne, distanceKm, mint, openLocalPack, openPack, openPremiumPack, resetForTesting, rollTier, NoPremium, NotEnoughStamps, PRICES } from '../src/packs.js'
import { LIMITED, PREMIUM_ODDS, VARIANTS, loadPool, makePool, rollVariant, type PoolCard } from '../src/pool.js'

const PROJECT = 'demo-ptp'
initializeApp({ projectId: PROJECT })
const db = getFirestore()

async function clearDb() {
  const host = process.env.FIRESTORE_EMULATOR_HOST
  assert.ok(host, 'run with the Firestore emulator (npm test)')
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' })
}
const card = (id: string, tier: PoolCard['tier']): PoolCard => ({ id, tier, lat: 0, lon: 0, region: 'XX-1' })
const DAY = 24 * 60 * 60 * 1000

describe('minting', () => {
  beforeEach(clearDb)

  it('100 simultaneous claims on one Rare (no cap) give serials 1-100 exactly once', async () => {
    const results = await Promise.all(Array.from({ length: 100 }, () => mint(db, card('test:rare', 'Rare'))))
    assert.deepEqual([...results].sort((a, b) => a! - b!), Array.from({ length: 100 }, (_, i) => i + 1))
    assert.equal((await db.doc('mintCounts/test:rare').get()).data()?.minted, 100)
  })

  it('a Mythic is not limited: 200 simultaneous claims give serials 1-200 exactly once', async () => {
    const results = await Promise.all(Array.from({ length: 200 }, () => mint(db, card('test:mythic', 'Mythic'))))
    assert.deepEqual([...results].sort((a, b) => a! - b!), Array.from({ length: 200 }, (_, i) => i + 1))
  })

  it('foils are numbered as their own run', async () => {
    const c = card('test:epic', 'Epic')
    const plain = [await mint(db, c), await mint(db, c), await mint(db, c)]
    const foil = [await mint(db, c, { foil: true }), await mint(db, c, { foil: true })]
    assert.deepEqual(plain, [1, 2, 3])
    assert.deepEqual(foil, [1, 2])
    assert.equal((await db.doc('mintCounts/test:epic~foil').get()).data()?.minted, 2)
  })

  it('Commons are never numbered; Mythics can be foil, in their own run', async () => {
    await assert.rejects(mint(db, card('test:common', 'Common')))
    const m = card('test:mythic', 'Mythic')
    assert.deepEqual([await mint(db, m), await mint(db, m, { foil: true }), await mint(db, m, { foil: true })], [1, 1, 2])
  })
})

describe('opening packs', () => {
  beforeEach(clearDb)
  const pool = loadPool()

  it('500 players opening packs at once: no duplicate serials, counters match, rules hold', async () => {
    const all = (await Promise.all(Array.from({ length: 500 }, (_, i) => openPack(db, pool, `player${i}`)))).flat()
    assert.equal(all.length, 500 * 5)
    for (const p of all) {
      const limited = !!(p.variant && p.variant !== 'obsidian' && LIMITED[p.variant])
      assert.equal(p.serial == null, (p.tier === 'Common' && !limited) || p.variant === 'obsidian', `${p.tier} ${p.cardId} ${p.variant} serial ${p.serial}`)
      if (limited) assert.equal(p.cap, LIMITED[p.variant!])
      assert.ok(!p.breakout, 'Breakout is retired')
      assert.ok(!(p.variant && VARIANTS.find((x) => x.v === p.variant)?.tiers.includes(p.tier) === false), `a ${p.tier} ${p.variant}`)
    }
    const numbered = all.filter((p) => p.serial != null)
    const run = (p: typeof all[number]) => p.variant && LIMITED[p.variant] ? `${p.cardId}~${p.variant}` : `${p.cardId}${p.foil ? '~foil' : ''}`
    const keys = numbered.map((p) => `${run(p)}#${p.serial}`)
    assert.equal(new Set(keys).size, keys.length, 'a serial was handed out twice')
    const perRun = new Map<string, number[]>()
    for (const p of numbered) { const k = run(p); perRun.set(k, [...(perRun.get(k) ?? []), p.serial!]) }
    for (const [key, serials] of perRun) {
      const counter = /~(gold|glitch|starlight)$/.test(key) ? `limited/${key}` : `mintCounts/${key}`
      assert.equal((await db.doc(counter).get()).data()?.minted, serials.length, `counter for ${key}`)
      assert.deepEqual([...serials].sort((a, b) => a - b), serials.map((_, i) => i + 1), `${key} has a gap or repeat`)
    }
    // About 1 in 20 cards is foil
    const rate = all.filter((p) => p.foil).length / all.length
    assert.ok(rate > 0.035 && rate < 0.065, `foil rate ${(rate * 100).toFixed(1)}%`)
    assert.equal((await db.collection('pulls').count().get()).data().count, 2500)
  })

  it('variants: one roll, rarest first, every variant on every rarity', () => {
    assert.equal(rollVariant('Common', () => 0), 'obsidian')
    assert.equal(rollVariant('Common', () => 0.99), null)
    assert.equal(rollVariant('Legendary', () => 1 / 20000 + 1e-6), 'gold')
    assert.equal(rollVariant('Common', () => 1 / 20000 + 1e-6), 'gold') // Gold on Commons too since 2026-12-03
    assert.equal(rollVariant('Mythic', () => 0.18), 'reverse') // Reverse foil on Mythics too
    assert.equal(rollVariant('Mythic', () => 0.5), null)
    let a = 3; const r = () => { a = (a * 16807) % 2147483647; return a / 2147483647 }
    const n = 200000, got = Array.from({ length: n }, () => rollVariant('Rare', r))
    const rate = (v: string) => got.filter((x) => x === v).length / n
    assert.ok(Math.abs(rate('reverse') - 1 / 8) < 0.005, `reverse ${rate('reverse')}`)
    assert.ok(Math.abs(rate('foil') - 1 / 20) < 0.004, `foil ${rate('foil')}`)
  })

  it('Obsidian is 1 of 1: only the first claim on a place gets it', async () => {
    assert.equal(await claimOneOfOne(db, 'test:x', 'a'), true)
    assert.equal(await claimOneOfOne(db, 'test:x', 'b'), false)
    assert.equal((await db.doc('oneOfOne/test:x').get()).data()?.uid, 'a')
  })

  it('a Mythic someone owns can still drop for the next player, with the next number', async () => {
    const tiny = makePool([...['c1', 'c2', 'c3', 'c4', 'c5'].map((id) => card(id, 'Common')), card('m1', 'Mythic')])
    // Every tier roll comes out Mythic (0), card picks vary: both packs start with the one Mythic.
    const mythicRolls = () => { let i = 0; return () => (i++ % 3 === 0 ? 0 : (i * 0.37) % 1) }
    const first = await openPack(db, tiny, 'a', { rand: mythicRolls() })
    const second = await openPack(db, tiny, 'b', { rand: mythicRolls() })
    const m = [...first, ...second].filter((p) => p.cardId === 'm1')
    assert.equal(m.length, 2)
    // Numbered in pull order within each run (plain and foil count separately)
    for (const foil of [false, true]) {
      const run = m.filter((p) => p.foil === foil).map((p) => p.serial)
      assert.deepEqual(run, run.map((_, i) => i + 1))
    }
    assert.equal(second.length, 5)
  })

  it('3 packs, then none until the refill', async () => {
    const now = Date.now()
    for (let i = 0; i < MAX_PACKS; i++) await openPack(db, pool, 'p', { now })
    await assert.rejects(openPack(db, pool, 'p', { now }), NoPacks)
    const later = await openPack(db, pool, 'p', { now: now + REFILL_MS + 1 })
    assert.equal(later.length, 5)
  })

  it('the first pack holds a card within 50 km of the hometown', async () => {
    const halifax = 'gn:6324729' // Halifax, Nova Scotia
    assert.ok(pool.byId.get(halifax), 'Halifax in the pool')
    await db.doc('users/h').set({ hometownCard: halifax })
    const pulls = await openPack(db, pool, 'h')
    const home = pulls.filter((p) => p.hometown)
    assert.equal(home.length, 1)
    const h = pool.byId.get(halifax)!, c = pool.byId.get(home[0].cardId)!
    assert.ok(distanceKm(h.lat, h.lon, c.lat, c.lon) <= 50.5, 'hometown card too far')
    const second = await openPack(db, pool, 'h')
    assert.equal(second.filter((p) => p.hometown).length, 0)
  })
})

describe('local packs', () => {
  beforeEach(clearDb)
  const pool = loadPool()
  const halifax = 'gn:6324729'
  const here = { lat: 44.6488, lon: -63.5752 } // downtown Halifax

  it('the server picks the nearest town from the position; nothing past 100 km of any town', async () => {
    const { town } = await openLocalPack(db, pool, 'n', here)
    assert.equal(town, halifax)
    await assert.rejects(openLocalPack(db, pool, 'n2', { lat: 40, lon: -40 }), NoTownNearby) // mid-Atlantic
    await assert.rejects(openLocalPack(db, pool, 'n3', { lat: 35.68, lon: 139.69 }), NoTownNearby) // Tokyo: not in the game yet
    const paris = await openLocalPack(db, pool, 'n4', { lat: 48.85, lon: 2.35 }) // Europe is in since 2026-12-05
    assert.equal(pool.byId.get(paris.town)?.region, 'FR-75')
  })

  it('a big city wins over a small town that happens to be nearer (east Kelowna is Kelowna, not Ellison)', async () => {
    const kelowna = 'gn:5990579', ellison = 'gn:5947954'
    assert.equal((await openLocalPack(db, pool, 'k1', { lat: 49.88, lon: -119.39 })).town, kelowna) // Rutland, east Kelowna
    assert.equal((await openLocalPack(db, pool, 'k2', { lat: 49.9, lon: -119.41 })).town, kelowna) // north-east Kelowna
    assert.equal((await openLocalPack(db, pool, 'k3', { lat: 49.93, lon: -119.37 })).town, ellison) // in Ellison itself
  })

  it('one every 6 hours: every card is stamped and near the town (or in its province); timed packs untouched', async () => {
    const now = Date.parse('2026-12-01T15:00:00Z')
    const { pulls } = await openLocalPack(db, pool, 'l', here, { now })
    assert.equal(pulls.length, 5)
    const h = pool.byId.get(halifax)!
    for (const p of pulls) {
      assert.equal(p.localTown, halifax)
      const c = pool.byId.get(p.cardId)!
      assert.ok(distanceKm(h.lat, h.lon, c.lat, c.lon) <= LOCAL_RADII_KM.at(-1)! + 0.5 || c.region === h.region, `${p.cardId} is not local`)
    }
    await assert.rejects(openLocalPack(db, pool, 'l', here, { now: now + LOCAL_EVERY_MS - 60000 }), LocalUsed)
    assert.equal((await openLocalPack(db, pool, 'l', here, { now: now + LOCAL_EVERY_MS })).pulls.length, 5)
    // The timed packs are a separate stock
    for (let i = 0; i < MAX_PACKS; i++) await openPack(db, pool, 'l', { now })
    await assert.rejects(openPack(db, pool, 'l', { now }), NoPacks)
  })

  it('changing the time zone cannot buy a second local pack', async () => {
    const now = Date.parse('2026-12-01T23:30:00Z')
    await openLocalPack(db, pool, 'z', here, { now, offsetMin: 0 })
    await assert.rejects(openLocalPack(db, pool, 'z', here, { now: now + 60000, offsetMin: 120 }), LocalUsed)
  })

  it('a local pack first, then normal packs work as usual', async () => {
    await openLocalPack(db, pool, 'f', here)
    assert.equal((await openPack(db, pool, 'f')).length, 5)
  })

  it('testing reset: a full stock of timed packs again, and a second local pack the same day', async () => {
    const now = Date.now()
    for (let i = 0; i < MAX_PACKS; i++) await openPack(db, pool, 't', { now })
    await assert.rejects(openPack(db, pool, 't', { now }), NoPacks)
    await resetForTesting(db, 't', 'normal')
    for (let i = 0; i < MAX_PACKS; i++) assert.equal((await openPack(db, pool, 't', { now })).length, 5)
    await openLocalPack(db, pool, 't', here, { now })
    await assert.rejects(openLocalPack(db, pool, 't', here, { now }), LocalUsed)
    await resetForTesting(db, 't', 'local')
    assert.equal((await openLocalPack(db, pool, 't', here, { now })).pulls.length, 5)
    // The opened count is untouched, so the hometown pack is not handed out twice
    assert.equal((await db.doc('pack_state/t').get()).data()?.opened, 2 * MAX_PACKS)
  })

  it('every province or state with 100+ cards has a Mythic of its own (2026-12-05), so a local Mythic stays in it', async () => {
    const count = new Map<string, number>(), myth = new Set<string>()
    for (const c of pool.cards) { count.set(c.region, (count.get(c.region) ?? 0) + 1); if (c.tier === 'Mythic') myth.add(c.region) }
    const without = [...count].filter(([r, n]) => n >= 100 && !myth.has(r)).map(([r]) => r)
    assert.deepEqual(without, [])
  })

  it('a tiny island still fills a local pack', async () => {
    const saba = pool.cards.find((c) => c.region === 'NL-BQ2' && c.id.startsWith('gn:')) // Saba (Caribbean Netherlands)
    assert.ok(saba, 'a Caribbean Netherlands town in the pool')
    assert.equal((await openLocalPack(db, pool, 's', { lat: saba.lat, lon: saba.lon })).pulls.length, 5)
  })

})

after(async () => { await clearDb() })

describe('Stamps for new cards (developer, 2026-12-03)', () => {
  beforeEach(clearDb)
  const pool = loadPool()
  /** The Stamps balance, less what achievements paid (achievements.ts), so the sums below test packs and the market only */
const stamps = async (uid: string) => { const d = (await db.doc(`pack_state/${uid}`).get()).data(); return (d?.stamps == null ? d?.stamps : d.stamps - paidFor(d.ach)) as number }

  it('a place you never had pays NEW_CARD_STAMPS once, ever', async () => {
    const pulls = await openPack(db, pool, 'nina')
    const bonus = pulls.reduce((a, p) => a + (p.fresh ?? 0), 0)
    assert.equal(pulls.filter((p) => p.fresh).length, new Set(pulls.map((p) => p.cardId)).size)
    for (const p of pulls) assert.equal(p.fresh, NEW_CARD_STAMPS[p.tier])
    assert.equal(await stamps('nina'), STARTING_STAMPS + STAMPS_PER_PACK + bonus)
    // Sell every copy, pull the same places again: no bonus the second time
    const mine = await db.collection('pulls').where('uid', '==', 'nina').get()
    await Promise.all(mine.docs.map((d) => d.ref.delete()))
    const again = await openPack(db, pool, 'nina', { rand: (() => { let a = 1; return () => { a = (a * 16807) % 2147483647; return a / 2147483647 } })() })
    const seen = new Set(pulls.map((p) => p.cardId))
    for (const p of again) if (seen.has(p.cardId)) assert.equal(p.fresh, undefined)
  })

  it('a place you already own (from before found/ existed) is not new', async () => {
    const card = pool.byTier.Common[0]
    await db.collection('pulls').add({ uid: 'old', cardId: card.id, tier: 'Common' })
    const tiny = makePool(Array.from({ length: 5 }, (_, i) => ({ ...pool.byTier.Common[i] })))
    const pulls = await openPack(db, tiny, 'old')
    assert.equal(pulls.find((p) => p.cardId === card.id)?.fresh, undefined)
    assert.equal(pulls.filter((p) => p.fresh === NEW_CARD_STAMPS.Common).length, 4)
  })
})

describe('opening returns the pulls ids (sell from the opening, 2026-12-03)', () => {
  beforeEach(clearDb)
  it('every returned pull names its document, owned by the opener', async () => {
    const pulls = await openPack(db, loadPool(), 'ida')
    for (const p of pulls) assert.equal((await db.doc(`pulls/${p.pullId}`).get()).data()?.uid, 'ida')
  })
})

describe('the premium pack (developer, 2026-12-03)', () => {
  beforeEach(clearDb)
  it('about 3x the rare odds: Common 40, Rare 40, Epic 15, Legendary 4.5, Mythic 0.5 (%)', () => {
    let seed = 42; const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
    const n = 200_000, got: Record<string, number> = {}
    for (let i = 0; i < n; i++) { const t = rollTier(rand, PREMIUM_ODDS); got[t] = (got[t] ?? 0) + 1 }
    for (const [t, p] of Object.entries(PREMIUM_ODDS)) assert.ok(Math.abs(got[t] / n - p) < 0.006, `${t}: ${got[t] / n} vs ${p}`)
  })
  it('bought: costs PRICES.premium (and pays the usual Stamps back); refused without enough Stamps', async () => {
    await assert.rejects(openPremiumPack(db, loadPool(), 'pa', { bought: true }), NotEnoughStamps) // a new player has 100
    await db.doc('pack_state/pa').set({ stamps: 400 }, { merge: true })
    const pulls = await openPremiumPack(db, loadPool(), 'pa', { bought: true })
    assert.equal(pulls.length, 5)
    const s = (await db.doc('pack_state/pa').get()).data()!
    const fresh = pulls.reduce((a, p) => a + (p.fresh ?? 0), 0)
    assert.equal(s.stamps, 400 - PRICES.premium + STAMPS_PER_PACK + fresh)
  })
  it('free: needs a voucher, uses exactly one, and leaves the timed packs alone', async () => {
    await assert.rejects(openPremiumPack(db, loadPool(), 'pb'), NoPremium)
    await openPack(db, loadPool(), 'pb') // makes the state
    await db.doc('pack_state/pb').set({ premium: 1 }, { merge: true })
    const before = (await db.doc('pack_state/pb').get()).data()!
    const pulls = await openPremiumPack(db, loadPool(), 'pb')
    assert.equal(pulls.length, 5)
    const after = (await db.doc('pack_state/pb').get()).data()!
    assert.equal(after.premium, 0)
    assert.equal(after.packs, before.packs)
    assert.equal((await db.doc(`pulls/${pulls[0].pullId}`).get()).data()?.kind, 'premium')
    await assert.rejects(openPremiumPack(db, loadPool(), 'pb'), NoPremium)
  })
})
