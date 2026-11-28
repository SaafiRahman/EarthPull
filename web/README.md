# Pull the Planet: North America demo

A browser-only proof of concept on the North America card pool (86,345 cards): open packs, build a collection, see your places on a map. Packs roll in the browser and the collection is saved in the browser (localStorage); serial numbers are simulated. The real build moves rolling and minting to the server (see `vault/Roadmap.md`, Phase 2).

## Run it

```
cd web
npm install        # first time only
npm run dev
```

Then open http://localhost:5173.

`npm run dev` first rebuilds `public/data/index.json` from the pipeline's export (`pipeline/data/export/`), so the demo always shows the latest pipeline run. Region files and card images are served straight from that folder at `/export/*` (see `vite.config.ts`). The pipeline export must exist; it isn't in git.

## What's in it

| File | What it does |
|---|---|
| `scripts/build-index.mjs` | Compact card index for rolling packs, town search and the map |
| `src/data.ts` | Loads the index; loads full card details from region files on demand |
| `src/game.ts` | Game state, refills (1 pack per 2 h, max 3), pack rolling with the Game Design odds and caps, simulated serials, hometown first pack |
| `src/PackScreen.tsx` | Pack opening: face-down cards glow in their rarity colour, flip, serial revealed last |
| `src/Collection.tsx` | Collection grid with rarity, country and type filters |
| `src/MapView.tsx` | MapLibre map (OpenFreeMap dark tiles) with clustered pins coloured by rarity |
| `src/Hometown.tsx` | First-visit hometown picker |
| `src/CardModal.tsx` | Card detail: flavour text, facts, photo and text credits |

"Demo: add a pack now" under the Open button skips the 2-hour wait. "Start over" in the footer erases the collection.

## The real game on Firebase staging (2026-11-28)

```
npm run dev:staging      # http://localhost:5174
```

Same screens, but you sign in with Google and every pack is opened by the Cloud Functions on
`pull-the-planet-staging` (`server/`); your packs, cards and hometown are read live from Firestore (`src/remote.ts`).
The local pack asks for your location (only the nearest town is kept); if you block it, the local pack is hidden.
The demo buttons (add a pack, I'm somewhere else, start over) are not there. Plain `npm run dev` is still the
browser-only demo on port 5173.

Needs `web/.env.staging.local` (git-ignored; the staging web app's public Firebase config, from
`npx firebase apps:sdkconfig web --project staging` in `server/`):

```
VITE_BACKEND=firebase
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=pull-the-planet-staging.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=pull-the-planet-staging
VITE_FIREBASE_APP_ID=...
```

Google sign-in only works on addresses listed under Authentication > Settings > Authorized domains (`localhost` is
there by default; a Cloudflare tunnel address is not).
