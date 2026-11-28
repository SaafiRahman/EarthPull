# Pull the Planet: server

Cloud Functions and Firestore rules for the real game (Roadmap Phase 2). See `vault/Architecture.md`.

Functions (called from the browser, signed in):
- `openPack()`: one of the player's timed packs (one per 2 hours, up to 3); the first holds a hometown card.
- `openLocalPack({ townId, offsetMin })`: today's local pack near a town from the pool; `offsetMin` is the
  player's UTC offset in minutes (`-new Date().getTimezoneOffset()`).
- `setHometown({ cardId })`: the town for the first pack, before it is opened.

Each pull comes back as `{ cardId, tier, serial, cap, foil, hometown?, localTown? }`, worst card first. The rules
(only Mythics limited, numbering in pull order, foils as their own run, 1 in 20 foil) are in `functions/src/pool.ts`
and match the web demo (`web/src/game.ts`).

```
cd server/functions
npm install
npm test        # builds, starts the Firestore + Auth emulators, runs test/*.test.ts
```

Needs Java 17+ for the emulators (firebase-tools is pinned to 13; version 15 needs Java 21). The card pool is read from `web/public/data/index.json` (or `POOL_FILE`), so run `npm run dev` in `web/` once first.
