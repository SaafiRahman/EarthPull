# Pull the Planet: Home

Index of the project brain. Read this, [[Tasks]] and the latest [[Dev Log/2026-12-03|Dev Log]] note at the start of every session.

**Pull the Planet (named 2026-11-23; working name was Earthpull) is a free browser gacha game where every real place on Earth is a card, and everyone's pulls fill in one shared world map.** Launch target: early May 2027.

## Current phase
**Phase 2: MVP build** (Phase 1, the data pipeline, finished 2026-11-28). Phase 1 started 2026-11-23. Phase 0's gate was met on 2026-11-23: the name is Pull the Planet and pulltheplanet.com is registered. Earlier, the paper prototype and interest test were dropped, and the share test moves to the Phase 3 beta. Phase 1, the [[Data Pipeline]], has started on Canada; the launch pool is all of North America (decided 2026-11-24).

**Gate to Phase 2: met 2026-11-28.** The pipeline runs for any country with one command, has been run for all of North America (86,371 cards), and the 100-card sample looks right. The "clean machine" part was dropped for a card pool backup (developer: solo dev, only live matters; see [[Decisions]]). Phase 1 is done; next is **Phase 2, the MVP build**, which the web demo and the `server/` logic have already started.

## What to do next
**On staging 2026-12-05 (`light-mode` pushed and deployed): profiles, showcases, an All cards glossary, card requests, and the card view's version picker** (`7b23803`). The Profile page is rebuilt as a display case of your six best cards; tapping any player's name opens their profile; the Atlas can show every card, greyed where you haven't found it, with a panel to request or buy it. See [[Dev Log/2026-12-05#Glossary, showcase and a new Profile page: mocks]].

**Built 2026-12-05 on `light-mode` (not deployed): card requests in the Market** (post a wanted card with Stamps set aside; anyone with it sells at once or counters through Trades; `4327ef4`). Next: deploy functions, rules and indexes to staging and try it with two accounts. See [[Dev Log/2026-12-05#Card requests (same day)]].

**Built 2026-12-05 on branch `light-mode` (not deployed): globe on/off and a globe-free home page** that cross-fades with the globe. First visit asks Full globe or Light (Light suggested when the browser draws 3D in software); Hide globe button on the map; Profile switch. The home page went through mocks and the developer picked "Shop and your finds": with the globe off, the Shop widens with one big pack, and Latest finds sits beside it (`bce6da5`). Next: the developer checks it signed in on staging. See [[Dev Log/2026-12-05]].

**On staging 2026-12-04, branch `leaderboards`: leaderboards** (Most discovered, Rarest cards, Most Stamps) as a tab of the Awards page. Stacked on `staging-combo` (trading + achievements). Next: the developer checks it on staging. See [[Dev Log/2026-12-04]].

**Built 2026-12-04 on branch `trading` (not deployed): trading and trade requests, with friends.** Trade by username, with friends or from a market listing; cards and Stamps; accept, decline or counter; 3-day expiry; same limits as selling. Next: deploy functions, rules and indexes to staging and try a trade between two accounts. See [[Dev Log/2026-12-04#Trading and trade requests (same day)]].

**Live on prod 2026-12-04 (later): faster server calls, Buy another, red sell confirmations, the quick sell sound, the drone fixed.** The game wakes its server functions when it loads and every 5 minutes (cold starts were 2-3 s on every action); after a pack, Buy another buys the same kind once the free packs are gone; every "Tap again to sell" turns red; the quick sell has a sound; the tear hum can no longer drone on forever. The new sounds tried today were reverted (developer: "not good"); the developer will pick sounds to redo, all listed on `/#sounds`. Local real game: `npx vite --mode staging` (plain `vite` is the offline demo). See [[Dev Log/2026-12-04]].

**Live on prod 2026-12-04: the new Obsidian 1 of 1 and a smoother pack opening.** The Obsidian is volcanic glass (racing frame light, rainbow fracture ripples, molten cracks and embers unique to each place); the opening's reveal, grow and tear no longer stutter at full screen. While the world run goes on, build prod with `npx tsc -b && npx vite build --mode prod` (not `npm run build:prod`, which rebuilds the card index from the world export). See [[Dev Log/2026-12-04]]. See [[Dev Log/2026-12-04]].

**World data run: Europe done 2026-12-05, paused before Oceania.** Brief in [[World Data Run]]. Europe: 53 countries, 255,112 cards after the stub trim (88% with a photo), regions fixed; on staging from branch `europe` (pushed), prod after the R2 upload (other agent). The run holds while `pipeline/data/HOLD` exists; resume Oceania with `rm pipeline/data/HOLD; bash pipeline/world_run.sh oceania`. Open: Crimea (see [[Decisions]]), card list size on phones. See [[Dev Log/2026-12-05#World Data Run: Europe finished]] and [[Dev Log/2026-12-04]] (the run's full log).

**Live on prod 2026-12-03 (end of day): everything.** The economy (usernames, quick sell, market, quests, stars, premium pack, mini shop) and the Atlas pass (select and quick sell, Rarity / Variant / Show menus, sold hidden by default, Show on map zooms to fit) are on https://pulltheplanet.com. Next: sign in on prod and try it; see [[Tasks]] and [[Dev Log/2026-12-03]].

**On staging 2026-12-03 (end of day, all pushed): the game economy and the mini shop.** Usernames (picked on first sign-in), quick sell (all but limited runs) and limited runs (Gold 1/50, Glitched and Starlight 1/100, Obsidian 1/1), Stamps for new cards, daily quests and goals, notifications, stars and a Starred filter, discovered places that stay in the Atlas after selling, selling straight from the pack opening, the map's mini shop (vouchers, a Pack / Premium carousel, the local pack explained, today's region packs) and the premium pack (300 Stamps, ~3x rare odds, free for clearing the day's quests). Not on prod. Next: try it all on staging, then ask before prod; see [[Tasks]].

**Full redesign, mock-ups approved 2026-12-03** (charcoal, side rail, new cards, variants and packs; [[Redesign]], canvas https://claude.ai/artifact/SCpa5tRY2FXiaboF4hTkoV). Stages 1-3 built 2026-12-03 (side rail, pack panels, Profile with milestones; the new card face; variants with the Obsidian 1 of 1, Breakout retired) the pack opening in the new look, and the Atlas, card view, Packs and Market as full pages. Variant roll deployed to staging 2026-12-03. Next: try staging (variants, market with two accounts), ask before prod, then first run and a phone pass; see [[Tasks]].

**Live 2026-12-03: https://pulltheplanet.com, quiet launch for friends** (card files on Cloudflare R2 at `img.pulltheplanet.com`, site on Firebase Hosting, see [[Dev Log/2026-12-03]]). Next: try the location hometown with a fresh account, then share with friends; before the public launch, Firestore backups and age and username rules.

**Map-first redesign, see [[Redesign Plan]]: live build stages 1-5 done 2026-11-29** (Field Journal cards, globe behind everything with the Atlas HUD, mini rarity cards on the map, the Atlas album, the 1-in-50 Breakout version), then the Expedition pull animation and globe tour; staging has the Breakout roll; phone pass done 2026-11-29. **Developer, 2026-11-29: the frontend is in a good enough state for now** (all pushed, `1302e41`); next work is outside the redesign. **Firebase staging is live** (`pull-the-planet-staging`, 2026-11-28): rules and pack functions deployed; next is switching the web demo to Google sign-in and these functions. **Staging checked end to end 2026-11-29: the developer signed in and opened real packs, all works; going-live steps in [[Dev Log/2026-11-29]].** **Previous: [[Dev Log/2026-11-28]]** (Mythic globe dive, then a globe tour for every card with an Effects toggle; pack opening steps a-d are all done). The longer handoff with the remaining plan is in [[Dev Log/2026-11-26]].
1. Developer: verify the domain's registrant email, and claim `pulltheplanet` on X, TikTok and Reddit.
2. Phase 1: the pipeline runs for any country with one command (`run.py`) and has been run for all of North America on 2026-11-26: 86,389 cards in 41 countries and territories. The 100-card sample review was done on 2026-11-26 with fixes, (86,345 cards). The gate is met (2026-11-28); keep a copy of `backups/card-pool-*.zip` off this PC. Every country now has at least one Mythic (46 in North America). All flavour lines are in English (translated 2026-11-26). Also open: switching to bulk data before going past North America. See [[Tasks]].

## Preview
- North America demo (2026-11-26): `cd web && npm run dev`, then http://localhost:5173. See `web/README.md`.
- On the developer's phone (updated 2026-11-26): a Cloudflare quick tunnel to the release build, which is much smoother on phones than the development build. Run `npx vite build --watch` and `npx vite preview --port 4173` in `web/`, then `%LOCALAPPDATA%\cloudflared\cloudflared.exe tunnel --url http://localhost:4173`. It prints a random *.trycloudflare.com address that changes on every start; nothing is uploaded and it only works while the PC runs. Decided instead of publishing to pulltheplanet.com (developer: publishing "might be a bad idea"; the images are 3.2 GB in 87,000 files, over Cloudflare Pages' 20,000-file limit).
- [Canada Card Pool](https://claude.ai/artifact/117bnRr4gnePifssV7qQMX): private map of every candidate card so far (built 2026-11-23). Only the developer can open it unless shared.

## Notes
- [[Redesign Plan]]: map-first redesign with four Claude skills (planned 2026-11-28)
- [[Bulk Data Plan]]: how the pipeline scales past North America (proposed 2026-11-26)
- [[Roadmap]]: the full roadmap and source of truth (phases 0–6, gates, risks)
- [[Decisions]]: decided choices and open questions, with dates and reasons
- [[Game Design]]: rarity tiers and caps, card facts, card art, core loop, sharing hooks, maps and friends, out of scope for v1
- [[Architecture]]: Firebase stack, Firestore collections, the minting transaction, static card pool
- [[Data Pipeline]]: sources, steps, card images, gate
- [[Tasks]]: current and upcoming tasks (mirrored on the [GitHub Projects board](https://github.com/users/SaafiRahman/projects/4))
- [[Launch & Marketing]]: Phases 5 and 6
- [[Resume & Metrics]]: metrics, resume templates, interview talking points
- [[Economy and Trading]]: v2/v3 ideas: earn-only currency, market-only selling, region packs, new card variants (2026-12-02)

## Phases at a glance
| Phase | Name | Length |
|---|---|---|
| 0 | Ideation and validation | 1 week |
| 1 | Data pipeline | 3 weeks |
| 2 | MVP build | 11 weeks |
| 3 | Private beta and tuning | 3 weeks |
| 4 | Deployment and infrastructure | 2 weeks, then an exam pause |
| 5 | Launch and marketing | 2 weeks |
| 6 | Growth and post-launch | Ongoing |

## Dev Log
One note per work session in `Dev Log/`, named YYYY-MM-DD.
- [[Dev Log/2026-12-05]]: globe on/off for slower computers (first-visit choice, Hide globe button)
- [[Dev Log/2026-12-04]]: World Data Run: Iceland pilot, new landmark kinds, page-view dumps checked, Europe started
- [[Dev Log/2026-12-03]]: **live on pulltheplanet.com** (card files on R2, Firebase Hosting, Google sign-in); hometown from location; map worker fix
- [[Dev Log/2026-12-02]]: v2/v3 economy ideas written up; Mythics unlimited; map and Atlas lag fixed
- [[Dev Log/2026-11-29]]: staging checked end to end; quiet launch started (prod Firestore, rules and functions)
- [[Dev Log/2026-11-28]]: Mythic globe dive (pack opening step d); 2026-11-29: map-first redesign live (stages 1-4); globe tour for every card, Effects toggle, map data cut from 21 MB to under 2 MB a pack
- [[Dev Log/2026-11-26]]: Port-au-Prince fix, 100-card review, translation, web demo, server logic, card and pack design
- [[Dev Log/2026-11-24]]: card facts, flavour and export for Canada; bad-data checks; launch pool is North America
- [[Dev Log/2026-11-23]]: vault set up, filled in from the roadmap, first push, GitHub Projects board

## Rules for this vault
- It is committed to GitHub. Never put secrets (API keys, passwords, tokens) or personal information here.
- Use absolute dates (YYYY-MM-DD), not "today" or "last week".
