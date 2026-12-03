// The card pool on the server: the same compact index the web demo uses (web/scripts/build-index.mjs), loaded once
// per function instance. It ships inside the functions folder (pool/index.json, copied at build time); POOL_FILE
// overrides it.
import { readFileSync } from 'node:fs'

export const TIERS = ['Common', 'Rare', 'Epic', 'Legendary', 'Mythic'] as const
export type Tier = (typeof TIERS)[number]

// Game rules (Decisions 2026-11-26 and 2026-12-02, same as web/src/data.ts):
// - No tier is limited: every card can keep dropping (Mythics were 1 of 1 until 2026-12-02). CAPS stays so a
//   limited card could come back later.
// - Rare, Epic, Legendary and Mythic copies are numbered in pull order; foils are numbered as their own run.
//   Commons (plain or foil) are not numbered.
// - Any card can come out foil, 1 in 20 (Mythics too since 2026-12-02).
// - Epic, Legendary and Mythic cards can come out in the Breakout version (the photo lifts off the page), 1 in 50
//   (developer, 2026-11-29). A separate roll from foil, so a card can be both; it shares its run's numbering.
export const CAPS: Record<Tier, number | null> = { Common: null, Rare: null, Epic: null, Legendary: null, Mythic: null }
export const NUMBERED: Record<Tier, boolean> = { Common: false, Rare: true, Epic: true, Legendary: true, Mythic: true }
export const ODDS: Record<Tier, number> = { Common: 0.7, Rare: 0.22, Epic: 0.065, Legendary: 0.014, Mythic: 0.001 }
export const FOIL_ODDS = 0.05
export const canBeFoil = (_t: Tier) => true
export const BREAKOUT_ODDS = 0.02
export const canBreakout = (t: Tier) => t === 'Epic' || t === 'Legendary' || t === 'Mythic'

export interface PoolCard {
  id: string; tier: Tier; lat: number; lon: number; region: string
  reach?: number // towns: rough radius in km, from the town's area (or population), for "which town am I in"
}
export interface Pool { byId: Map<string, PoolCard>; byTier: Record<Tier, PoolCard[]>; cards: PoolCard[] }

// [id, label, tier, type, region, lat, lon, kind, image, facts, num]
type Row = [string, string, number, string, string, number, number, ...unknown[]]

export function makePool(cards: PoolCard[]): Pool {
  const byTier = Object.fromEntries(TIERS.map((t) => [t, [] as PoolCard[]])) as Record<Tier, PoolCard[]>
  for (const c of cards) byTier[c.tier].push(c)
  return { cards, byId: new Map(cards.map((c) => [c.id, c])), byTier }
}

/** A town's rough radius in km: from its area when known (a circle of that area), else from its population (a city
 *  of 150,000 is about 9 km across the middle), never under 1.5 km. Facts come as "p144576;e350;a212". */
export function townReach(facts: string): number {
  const f = Object.fromEntries(facts.split(';').filter(Boolean).map((x) => [x[0], Number(x.slice(1))]))
  // Capped at 20 km: some municipalities are huge on paper (Halifax's covers 5,490 km^2, a 42 km radius)
  if (f.a > 0) return Math.min(20, Math.max(1.5, Math.sqrt(f.a / Math.PI)))
  if (f.p > 0) return Math.max(1.5, 0.025 * Math.sqrt(f.p))
  return 1.5
}

export function poolFromIndex(json: { cards: Row[] }): Pool {
  return makePool(json.cards.map(([id, , t, type, region, lat, lon, , , facts]) => ({
    id, tier: TIERS[t], lat, lon, region, ...(type === 't' ? { reach: townReach(String(facts ?? '')) } : {}),
  })))
}

let cached: Pool | null = null
export function loadPool(): Pool {
  if (!cached) {
    // The copy made by scripts/copy-pool.mjs at build time (deployed with the functions); POOL_FILE overrides it
    const file = process.env.POOL_FILE ?? new URL('../../pool/index.json', import.meta.url)
    cached = poolFromIndex(JSON.parse(readFileSync(file, 'utf8')))
  }
  return cached
}
