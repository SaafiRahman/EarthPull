// Daily quests (developer, 2026-12-03: "players love having something to work towards"). Every day (UTC) everyone gets
// the same QUESTS_PER_DAY quests from QUESTS; finishing one lets the player claim its Stamps. Progress is counted on the
// server as packs open and cards sell, in pack_state/{uid}.daily, so nobody can claim what they didn't do.
//   pack_state/{uid}.daily  { day: 'YYYY-MM-DD', packs, fresh, rare, variant, local, sold, claimed: [questId] }
// Same table as web/src/quests.ts.
import { type Firestore } from 'firebase-admin/firestore'
import { stampsOf, type PackState, type Pull } from './packs.js'
import { award, statsOf } from './achievements.js'

export type QuestStat = 'packs' | 'fresh' | 'rare' | 'variant' | 'local' | 'sold'
export interface Quest { id: string; stat: QuestStat; need: number; reward: number }
export const QUESTS: Quest[] = [
  { id: 'open3', stat: 'packs', need: 3, reward: 30 },
  { id: 'new3', stat: 'fresh', need: 3, reward: 30 },
  { id: 'rare1', stat: 'rare', need: 1, reward: 25 },
  { id: 'variant1', stat: 'variant', need: 1, reward: 30 },
  { id: 'local1', stat: 'local', need: 1, reward: 30 },
  { id: 'sell2', stat: 'sold', need: 2, reward: 20 },
  { id: 'open5', stat: 'packs', need: 5, reward: 50 },
  { id: 'new8', stat: 'fresh', need: 8, reward: 60 },
]
export const QUESTS_PER_DAY = 3
export type Daily = { day: string; claimed: string[] } & Partial<Record<QuestStat, number>>

export const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10)
/** Today's quests: the same for everyone, a different set each day. */
export function questsFor(day: string): Quest[] {
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86400000)
  const out: Quest[] = []
  for (let i = 0; out.length < QUESTS_PER_DAY; i++) {
    const q = QUESTS[(n * 5 + i * 3) % QUESTS.length]
    if (!out.some((x) => x.id === q.id || x.stat === q.stat)) out.push(q)
  }
  return out
}

/** The player's daily record for `now`, started fresh on a new day. */
export function dailyOf(s: Partial<PackState> | undefined, now: number): Daily {
  const d = (s as { daily?: Daily } | undefined)?.daily
  const day = dayOf(now)
  return d && d.day === day ? { ...d, claimed: d.claimed ?? [] } : { day, claimed: [] }
}
export function bump(d: Daily, inc: Partial<Record<QuestStat, number>>): Daily {
  const out = { ...d }
  for (const [k, v] of Object.entries(inc) as [QuestStat, number][]) if (v) out[k] = (out[k] ?? 0) + v
  return out
}
/** What a pack counts towards. */
export function packProgress(kind: 'normal' | 'local' | 'bought' | 'premium', pulls: Pull[]): Partial<Record<QuestStat, number>> {
  return {
    packs: 1, local: kind === 'local' || pulls.some((p) => p.localTown) ? 1 : 0,
    fresh: pulls.filter((p) => p.fresh).length,
    rare: pulls.filter((p) => p.tier !== 'Common').length,
    variant: pulls.filter((p) => p.foil || p.variant).length,
  }
}

export class QuestError extends Error {
  constructor(public code: 'invalid-argument' | 'failed-precondition', message: string) { super(message) }
}

/** Claim a finished quest of today's. Returns the Stamps it paid. */
export async function claimQuest(db: Firestore, uid: string, id: unknown, now = Date.now()): Promise<number> {
  const q = questsFor(dayOf(now)).find((x) => x.id === id)
  if (!q) throw new QuestError('invalid-argument', "That isn't one of today's quests.")
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`pack_state/${uid}`)
    const s = (await tx.get(ref)).data() as PackState | undefined
    const d = dailyOf(s, now)
    if (d.claimed.includes(q.id)) throw new QuestError('failed-precondition', 'Already claimed.')
    if ((d[q.stat] ?? 0) < q.need) throw new QuestError('failed-precondition', 'Not finished yet.')
    const claimed = [...d.claimed, q.id]
    // Clearing all of today's quests also gives a free premium pack (developer, 2026-12-03)
    const cleared = questsFor(d.day).every((x) => claimed.includes(x.id))
    const next: Record<string, unknown> = { stamps: stampsOf(s) + q.reward, daily: { ...d, claimed }, ...(cleared ? { premium: (s?.premium ?? 0) + 1 } : {}) }
    // Achievements (achievements.ts): quests claimed, and a sweep for clearing the day
    const st = statsOf(s)
    if (st) { st.quests++; if (cleared) st.sweeps++; Object.assign(next, award(st, s, next.stamps as number).fields) }
    tx.set(ref, next, { mergeFields: Object.keys(next) })
    return q.reward
  })
}
