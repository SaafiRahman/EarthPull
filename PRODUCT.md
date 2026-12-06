# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Casual geography fans and casual gacha players: friends, classmates and geography enthusiasts who drop in for short sessions to open their free packs, see what they pulled and where it is, and check their progress (confirmed by the developer, 2026-12-05). Serious collectors (rare cards, low serial numbers, the market and trades) are a secondary audience, not the one design decisions are made for.

Design favours laptop and desktop browsers first; phones must work well but follow the desktop design (confirmed 2026-12-05).

## Product Purpose
Pull the Planet is a free browser gacha game where every real place on Earth is a card, and everyone's pulls fill in one shared world map. Players open free packs of real places (towns, landmarks, nature), collect numbered copies, and see their collection on a globe. Success for the project is real players (a resume line with real numbers, e.g. players in the first month) and an engineering story worth telling; money is not the goal.

## Positioning
Every card is a real place with real facts and real photos, drawn from Wikidata, Wikipedia and open map data, and every pull lands on a shared map of the world. A neighbouring collecting game can't copy "your collection is a map of real places you've found".

## Operating Context
- Free packs refill over time (3 at most); a local pack every 6 hours holds places near the player; region packs and a premium pack cost Stamps.
- The launch pool is North America (86,371 cards), with the rest of the world being prepared.
- Social: usernames, friends, trades, a player market, leaderboards, achievements and daily quests.
- Quiet launch for friends at pulltheplanet.com since 2026-12-03; public launch target early May 2027.

## Capabilities and Constraints
- Stack in place: React, Vite, TypeScript, Firebase (Firestore, Cloud Functions, Auth with Google sign-in), MapLibre globe. Every write goes through server functions.
- Rarity tiers: Common, Rare, Epic, Legendary, Mythic; foils and variants (Gold, Glitched, Starlight, Obsidian 1 of 1 and others); numbered copies in pull order.
- The globe is graphically heavy. Players choose Full globe or Light (no globe) on their first visit and can switch any time; Light shows a globe-free home page instead (2026-12-05).

## Brand Commitments
- Name: Pull the Planet (pulltheplanet.com). Working name was Earthpull.

## Evidence on Hand
- Real card data and images for North America (`pipeline/data/export`, served from `img.pulltheplanet.com`).
- No player numbers, testimonials or press yet; don't invent any.

## Product Principles
1. Free, no real money. Stamps are earned in play only; nothing is bought with real money.
2. Real places, real facts. Cards show real facts and real photos; nothing is invented about a place.
3. The map is the heart of the game, unless the player chose the Light option for a weaker computer; then the globe-free home page carries the game.
4. Short sessions first: what a returning casual player wants (open packs, see new finds, see progress) comes before collector depth.
