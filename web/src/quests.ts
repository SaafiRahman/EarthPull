// Daily quests (developer, 2026-12-03). Same table and day rule as server/functions/src/quests.ts, which counts the
// progress and pays; this copy only shows them.
export type QuestStat = 'packs' | 'fresh' | 'rare' | 'variant' | 'local' | 'sold'
export interface Quest { id: string; stat: QuestStat; need: number; reward: number; label: string }
export const QUESTS: Quest[] = [
  { id: 'open3', stat: 'packs', need: 3, reward: 30, label: 'Open 3 packs' },
  { id: 'new3', stat: 'fresh', need: 3, reward: 30, label: 'Find 3 new places' },
  { id: 'rare1', stat: 'rare', need: 1, reward: 25, label: 'Pull a Rare or better' },
  { id: 'variant1', stat: 'variant', need: 1, reward: 30, label: 'Pull a Foil or a variant' },
  { id: 'local1', stat: 'local', need: 1, reward: 30, label: 'Open a local pack' },
  { id: 'sell2', stat: 'sold', need: 2, reward: 20, label: 'Sell 2 cards' },
  { id: 'open5', stat: 'packs', need: 5, reward: 50, label: 'Open 5 packs' },
  { id: 'new8', stat: 'fresh', need: 8, reward: 60, label: 'Find 8 new places' },
]
export const QUESTS_PER_DAY = 3
export type Daily = { day: string; claimed: string[] } & Partial<Record<QuestStat, number>>
export const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10)
export function questsFor(day: string): Quest[] {
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86400000)
  const out: Quest[] = []
  for (let i = 0; out.length < QUESTS_PER_DAY; i++) {
    const q = QUESTS[(n * 5 + i * 3) % QUESTS.length]
    if (!out.some((x) => x.id === q.id || x.stat === q.stat)) out.push(q)
  }
  return out
}
/** The player's progress today (a record from an earlier day counts as nothing). */
export const todayOf = (d: Daily | undefined, now: number): Daily => (d && d.day === dayOf(now) ? { ...d, claimed: d.claimed ?? [] } : { day: dayOf(now), claimed: [] })
