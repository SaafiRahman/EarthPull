# World Data Run

Brief for the agent gathering card data for the rest of the world (developer, 2026-12-03: "find entries for every other country ... overnight"). Back to [[00 Home]]. Related: [[Data Pipeline]], [[Bulk Data Plan]], [[Tasks]].

## Goal
Run the pipeline for every country outside North America, so the world has a card pool like North America's (86,371 cards). Gather the data only: plugging the world into the game is a separate, later step.

## Read first
1. [[00 Home]], [[Tasks]] and the latest note in `Dev Log/` (project rules in `CLAUDE.md`).
2. [[Data Pipeline]]: how `python pipeline/run.py <CC ...>` works, per-country notes, past fixes.
3. [[Bulk Data Plan]]: why one-place-at-a-time won't scale to the world.

## How to run it
- **Expect more than one night.** Asking the web services about one place at a time took ~10 h for the US alone. The world is 5–10x the cards: 70–130 h by the plan's estimate, plus stalls (Open-Meteo's daily quota once stopped the US run for 7 h).
- **Country by country, saving as it goes**, so a stall or a crash still leaves finished countries. `run.py` already reruns failed steps and leaves terrain heights for a later rerun when Open-Meteo's quota runs out.
- **Bulk data:** the [[Bulk Data Plan]] is the faster route (page-view dump files instead of one call per article; ~64 GB of downloads, fine with ~400 GB free). Defaults for its open questions, unless the developer says otherwise: the downloads are OK; translation of non-English flavour lines is left for a later pass; region order is Europe, then Oceania, South America, Asia, Africa. Start with one small country end to end and compare it with a North America country before running everything.
- **Be polite to the APIs:** keep the existing rate limits and the pipeline's own User-Agent; don't put the developer's name or email in requests.

## Don't touch
- **The live game.** No uploads to Cloudflare R2 (`rclone`), no Firebase deploys, no changes to `web/public/data/index.json` or `server/functions` (the server bundles a 10.6 MB copy of the North America pool).
- **The North America pool.** Back up first: make a new `backups/card-pool-<date>.zip` next to `card-pool-2026-11-28.zip`, and keep world output in its own country folders (`data/interim/<CC>/`).
- **Git:** commit as the developer's own git config only; never push without asking (`CLAUDE.md`). Keep big data out of git.

## Write down as it goes
- A Dev Log note for each day: countries done, card counts, failures, stalls and what fixed them.
- Tick and add tasks in [[Tasks]]. Already listed there: pick the world's ~50 Mythics, and check location accuracy across the whole pool before launch.
- Decisions with a date and a reason in [[Decisions]].

## Later (not this run)
How a world pool fits the game: the card index the browser downloads, the pool bundled into the server, "North America, series 1" in the header, packs by region. Plan it with the developer once the data is in.
