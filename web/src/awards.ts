// Achievements (developer, 2026-12-04): the list, names and progress for the Achievements page, "Almost there" and the
// unlock pop-up. The server (server/functions/src/achievements.ts) keeps the real totals, decides what is earned and
// pays the Stamps; this file has the same keys, targets and Stamps: keep the two in step. The offline demo works the
// totals out here from its own cards (no market or quests, no Stamps).
import { TIERS, distanceKm, type Pool, type Tier } from './data'
import { discovered, type GameState } from './game'
import { STATES } from './Profile'

export interface Stats {
  places: number; byTier: Record<Tier, number>; countries: string[]; states: string[]; near: number
  variants: number; local: number; limited: number; obsidian: number; serialOne: number
  sold: number; bought: number; quests: number; sweeps: number
}
const atLeast = (st: Stats, t: Tier) => TIERS.slice(TIERS.indexOf(t)).reduce((a, x) => a + (st.byTier[x] ?? 0), 0)
const n = (x: number) => x.toLocaleString('en-US')

export type Group = 'Exploring' | 'Rarity' | 'Special cards' | 'Packs, market and quests'
export interface Achievement {
  key: string; name: string; group: Group; mark: string
  steps: [number, number][] // target, Stamps
  label: (need: number) => string
  metric: (st: Stats, opened: number) => number
}
export const ACHIEVEMENTS: Achievement[] = [
  { key: 'places', name: 'Explorer', group: 'Exploring', mark: '◎', steps: [[100, 25], [1000, 100], [10000, 500]], label: (x) => `Find ${n(x)} places`, metric: (s) => s.places },
  { key: 'countries', name: 'Globetrotter', group: 'Exploring', mark: '⚑', steps: [[5, 25], [15, 100], [30, 400]], label: (x) => `Places in ${x} countries`, metric: (s) => s.countries.length },
  { key: 'states', name: 'Stateside', group: 'Exploring', mark: 'US', steps: [[10, 25], [30, 100], [50, 400]], label: (x) => (x === 50 ? 'A place in all 50 US states' : `A place in ${x} US states`), metric: (s) => s.states.length },
  { key: 'home', name: 'Close to Home', group: 'Exploring', mark: '⌂', steps: [[10, 50]], label: () => 'Find 10 places within 50 km of home', metric: (s) => s.near },
  { key: 'local', name: 'Local Hero', group: 'Exploring', mark: '⌖', steps: [[5, 25], [25, 100], [100, 400]], label: (x) => `${x} cards from local packs`, metric: (s) => s.local },
  { key: 'rare', name: 'Rare Finds', group: 'Rarity', mark: 'R', steps: [[25, 25], [250, 100], [2500, 500]], label: (x) => `${n(x)} Rare or better places`, metric: (s) => atLeast(s, 'Rare') },
  { key: 'epic', name: 'Epic Finds', group: 'Rarity', mark: 'E', steps: [[5, 25], [50, 100], [500, 500]], label: (x) => `${x} Epic or better places`, metric: (s) => atLeast(s, 'Epic') },
  { key: 'legendary', name: 'Legends', group: 'Rarity', mark: 'L', steps: [[1, 50], [10, 150], [100, 600]], label: (x) => (x === 1 ? 'Find a Legendary place' : `${x} Legendary or better places`), metric: (s) => atLeast(s, 'Legendary') },
  { key: 'mythic', name: 'Myth Hunter', group: 'Rarity', mark: '★', steps: [[1, 200]], label: () => 'Find a Mythic place', metric: (s) => s.byTier.Mythic ?? 0 },
  { key: 'rainbow', name: 'Full Spectrum', group: 'Rarity', mark: '5', steps: [[5, 100]], label: () => 'A place of every rarity', metric: (s) => TIERS.filter((t) => (s.byTier[t] ?? 0) > 0).length },
  { key: 'variants', name: 'Shiny', group: 'Special cards', mark: '✦', steps: [[5, 25], [25, 100], [100, 400]], label: (x) => `Pull ${x} Foils or variants`, metric: (s) => s.variants },
  { key: 'limited', name: 'Limited Edition', group: 'Special cards', mark: '50', steps: [[1, 150]], label: () => 'Pull a Gold, Glitched or Starlight card', metric: (s) => s.limited },
  { key: 'obsidian', name: 'One of One', group: 'Special cards', mark: '◆', steps: [[1, 500]], label: () => 'Pull an Obsidian 1 of 1', metric: (s) => s.obsidian },
  { key: 'numberOne', name: 'Number One', group: 'Special cards', mark: '#1', steps: [[1, 100]], label: () => 'Pull a card numbered No. 1', metric: (s) => s.serialOne },
  { key: 'packs', name: 'Pack Opener', group: 'Packs, market and quests', mark: '▤', steps: [[10, 25], [100, 100], [1000, 500]], label: (x) => `Open ${n(x)} packs`, metric: (_, o) => o },
  { key: 'sold', name: 'Trader', group: 'Packs, market and quests', mark: '⇄', steps: [[1, 25], [10, 100], [50, 400]], label: (x) => (x === 1 ? 'Sell a card to another player' : `Sell ${x} cards to other players`), metric: (s) => s.sold },
  { key: 'bought', name: 'Collector', group: 'Packs, market and quests', mark: '⊕', steps: [[1, 25], [10, 100], [50, 400]], label: (x) => (x === 1 ? 'Buy a card on the market' : `Buy ${x} cards on the market`), metric: (s) => s.bought },
  { key: 'quests', name: 'Daily Grind', group: 'Packs, market and quests', mark: '✓', steps: [[10, 25], [50, 100], [250, 500]], label: (x) => `Claim ${x} daily quests`, metric: (s) => s.quests },
  { key: 'sweep', name: 'Clean Sweep', group: 'Packs, market and quests', mark: '✓✓', steps: [[1, 50]], label: () => "Claim all three of a day's quests", metric: (s) => s.sweeps },
]
export const GROUPS: Group[] = ['Exploring', 'Rarity', 'Special cards', 'Packs, market and quests']
export const STEP_NAMES = ['Bronze', 'Silver', 'Gold']
export const stepId = (key: string, i: number, total: number) => (total === 1 ? key : `${key}-${i + 1}`)
export const TOTAL_STEPS = ACHIEVEMENTS.reduce((a, x) => a + x.steps.length, 0)

/** A step id's achievement and step, for the pop-up ("Explorer, Silver"). */
export function stepOf(id: string): { a: Achievement; i: number } | null {
  for (const a of ACHIEVEMENTS) for (let i = 0; i < a.steps.length; i++) if (stepId(a.key, i, a.steps.length) === id) return { a, i }
  return null
}
export const stepTitle = (a: Achievement, i: number) => (a.steps.length === 1 ? a.name : `${a.name}, ${STEP_NAMES[i]}`)

/** The demo's totals, from its own cards (the real game's come from the server). */
export function localStats(pool: Pool, s: GameState): Stats {
  const st: Stats = { places: 0, byTier: { Common: 0, Rare: 0, Epic: 0, Legendary: 0, Mythic: 0 }, countries: [], states: [], near: 0, variants: 0, local: 0, limited: 0, obsidian: 0, serialOne: 0, sold: 0, bought: 0, quests: 0, sweeps: 0 }
  const countries = new Set<string>(), states = new Set<string>()
  for (const id of discovered(s)) {
    const c = pool.byId.get(id)
    if (!c) continue
    st.places++
    st.byTier[c.tier]++
    countries.add(pool.regions[c.region]?.country ?? c.region.slice(0, 2))
    if (c.region.startsWith('US-') && STATES.includes(c.region.slice(3))) states.add(c.region.slice(3))
    if (s.hometown && distanceKm(s.hometown.lat, s.hometown.lon, c.lat, c.lon) <= 50) st.near++
  }
  st.countries = [...countries]; st.states = [...states]
  for (const o of s.owned) {
    if (o.foil || o.variant) st.variants++
    if (o.local) st.local++
    if (o.variant === 'gold' || o.variant === 'glitch' || o.variant === 'starlight') st.limited++
    if (o.variant === 'obsidian') st.obsidian++
    if (o.serial === 1) st.serialOne++
  }
  return st
}

export interface Progress {
  a: Achievement
  have: number
  /** steps earned (0 to steps.length) */ done: number
  /** the next step's target, or null when all are earned */ next: number | null
  /** when each step was earned (real game; ms), or 0 */ at: number[]
}
/** Every achievement's progress. `earned`: the server's record (real game); without it, a step counts once reached. */
export function progressOf(st: Stats, opened: number, earned?: Record<string, number>): Progress[] {
  return ACHIEVEMENTS.map((a) => {
    const have = a.metric(st, opened)
    const at = a.steps.map(([need], i) => (earned ? earned[stepId(a.key, i, a.steps.length)] ?? 0 : have >= need ? 1 : 0))
    const done = at.filter(Boolean).length
    const nextStep = a.steps.findIndex((_, i) => !at[i])
    return { a, have, done, next: nextStep < 0 ? null : a.steps[nextStep][0], at }
  })
}
