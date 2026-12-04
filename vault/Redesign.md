# Redesign

Started 2026-12-03. The developer: the app "still looks really AI generated and generic"; redo everything, cards and logo included. See [[Tasks]].

## Reference: playtrackd.com (2026-12-03)
The same kind of game for music: a free daily pack of 5 real songs, a vault, a market with a 5% fee, quests.
- Its look comes from the subject's own objects: the pack is a record sleeve with a vinyl disc, the progress ring is a record, and the cards are album art.
- Flat colour, square corners, hard edges, a print-grain texture. Archivo in heavy weights for headlines, Silkscreen (pixel) and IBM Plex Mono for small labels.
- Take the lesson, not the look: build from geography's own objects. Its all-caps tracked labels and numbered "01 / 02" lists are generic tells we should avoid.

## Directions (proposed 2026-12-03)
1. **Post office:** cards are postage stamps, packs are airmail envelopes, pulls get a postmark with the town and date. Ties in with the currency (Stamps) and the Album.
2. **Road atlas:** North American highway signs and mid-century gas-station road maps. Rarity shown as route shields.
3. **Survey sheet:** topographic quad maps: contour lines, the map collar's coordinates and scale bar, survey benchmarks for rarity.

## Mock-ups (2026-12-03)
Quick mock-ups of all three on a private design canvas: https://claude.ai/artifact/SCpa5tRY2FXiaboF4hTkoV. Each shows the logo, a card at every rarity (using the five pack photos), a pack, the top bar and a market row. Waiting on the developer's pick.

## Chosen: survey map, dark (2026-12-03)
The developer liked the survey map most, but wanted it improved and darker. Second pass, "3b. Survey map, dark" on the canvas:
- A dark green-grey "map table" background (#18201c) with faint copper contour lines and red grid ticks. Cards stay light map paper, so they pop.
- Rarity is now visible on the card itself: the collar is plain, then woodland green, water blue, brass (with a brass edge), and finally the purple revision overprint.
- Surveyor's-tape orange (#ff7a3d) for the main button only.
- The logo is now contour lines and a survey triangle on a paper disc with red crosshair ticks.
- Adds a slice of the map screen (contour land, water, card stacks as little sheet piles, a scale bar) and the market list.

## Keep the globe; survey-sheet mini cards (2026-12-03)
The developer didn't want the mock-up's flat map: "I like the existing globe thing we have... we keep the current globe, and the way cards appear on there. just change the design of the mini cards on the globe".
- Done in the app (`mini()` in `WorldMap.tsx`, `.mc-*` in `atlas.css`). Each mini card is a tiny survey sheet: paper with an ink edge, a coloured strip along the top, the photo and a name line. Stacking, zoom growth and clicks are unchanged.
- Rarity colours: Common plain ink, Rare woodland green #6fa35c, Epic water blue #4a86b8 with a triangle mark, Legendary brass #c99a3b with a disk and glow, Mythic purple #6d3f99 overprint with a purple glow. The dots under groups and the count badge (ink, square) match.
- **Reversed the same day:** the developer rejected the new rarity colours ("almost every game uses these colours for rarities. dont change that part"). The mini cards keep the survey-sheet shape in the established colours: Common grey #d9d0c0, Rare blue #4f8ef7, Epic purple #a970f7 (triangle mark), Legendary gold #f3b63f (gold disk, glow), Mythic pink #ff5f8f with a rainbow strip, mark and sheen. **Rarity colours are fixed in every redesign** (see [[Decisions]]). The mock-up canvas still shows the dropped colours.

## Plan: mock every page, then build (2026-12-03)
The developer: mock-ups of all the pages first, starting with the main menu with the globe in the centre; then the other pages; then build.
- The mock-up canvas now has two pages: Directions (the first rounds) and Screens.
- **Main menu** (Screens, 2026-12-03): the real globe in the centre (a screenshot from the demo with 120 packs, mini cards in the new style), on the dark map table, inside a thin map frame with longitude and latitude ticks, and a dashed red circle around the globe.
  - Top left: logo and "North America, series 1".
  - Top right: places found with a rarity bar and counts in the established colours, plus Stamps and a Market link. Next to it, square full-screen and sound buttons.
  - Bottom: a dock with Atlas, an orange "Open a pack" button with 3 of 3 ready, and Local pack. The packs are sealed map packets fanned above it.
  - Bottom right: square zoom and north buttons.
- Pages still to mock: pack opening, card view, Atlas, Market (with the pack shop), hometown/first run, phone layout.

- 2026-12-03: the developer still doesn't like the green background. The Screens page now shows the main menu in five dark backgrounds to pick from: green #18201c, navy #111a26, charcoal #1c1d20, burgundy #22121a, umber #1f1914 (the Home artboard has a `theme` tweak; the variants import it).

## Charcoal, and main menu layouts (2026-12-03)
- The developer picked **charcoal** (#1c1d20 background, panels rgba(40,42,46,.94)) out of the five backgrounds.
- They said the main menu lacked Market and Packs buttons and the layout needed rethinking. What makes a card game's home screen work (Pokémon TCG Pocket puts its pack timer centre stage; mobile UI guidance):
  1. One main button clearly wins (open a pack), or the countdown when none is ready.
  2. Navigation in one fixed place with every section: Map, Atlas, Packs, Market.
  3. The currency is always visible and leads to the shop.
  4. Today's reasons to come back are shown together: free packs, local pack, featured packs, latest finds.
  5. No crowd of competing buttons.
- Three layouts on the Screens page:
  - **A. Top tabs:** tabs across the top; a Today column on the right with featured packs, latest finds and the local pack; packs and Open a pack under the globe.
  - **B. Side rail:** icon rail on the left (adds Profile); a "Your free packs" panel is the hero on the left; the globe on the right; latest finds bottom right.
  - **C. Bottom bar:** a game-style bottom bar with Map, Atlas, Packs and Market around a raised Open a pack with the packs above it; Today on the left (free pack ring, local pack, featured packs); latest finds on the right.
- 2026-12-03: the developer picked **layout B, side rail**, but wanted better free pack and local pack panels. New boards "B2" and "Pack panels in every state":
  - **Free packs:** one big pack with the others stacked behind it, not a clipped fan. Three pack slots fill like charges, the next one filling with the timer. States: full ("the clock restarts when you open one"), filling, and empty (a countdown in an empty pack outline, plus "Buy a pack for 100 Stamps").
  - **Local pack:** a little map of your area with the 50 km circle and your home triangle, "Five places within 50 km of [your town]", and a progress bar to the next one, or an "Open local pack" button when ready.
- 2026-12-03: the developer approved B2 ("that does look better") and asked for every other page. Mocked on the Screens page under "Every other page, side rail and charcoal":
  - **Pack opening, ready to tear:** one big pack over a dimmed globe, a dashed orange tear line, "Drag across the top to tear it open".
  - **Pack opening, reveal:** the card large on the left with its rarity tag and facts, the globe on the right with a pulse where the place is, a strip of the five cards along the bottom.
  - **Card view:** the card large, then facts and your copies (No. 7, No. 112 foil), then a Market panel (cheapest, last sold, last 10 sales, sell form with the 5% fee).
  - **Atlas:** contents column (countries with found/total bars, open country shows its regions), rarity filter chips, Scroll / Pages, cards by region with dashed empty slots for missing numbers.
  - **Packs (shop):** five pack tiles: Pack, Local pack (orange ring), and today's three featured; a strip with the change countdown and what's up next.
  - **Market:** For sale / Your listings tabs, search and rarity chips, card listings with price and Buy.
  - **First run:** "Where's home?" over a dimmed globe with steps Sign in, Home, First pack; shows how a failed location message looks.
  - **Phone:** globe on top, a free packs card with slots and Open a pack, the local pack line, and a bottom tab bar (Map, Atlas, Packs, Market, Profile).
- Open question: Profile in the rail has no page yet (the current app has no profile).
- 2026-12-03: Packs screen reworked (developer: "the country specific packs are not always here"). Today's three region packs now sit in their own orange-edged "Today only" band with a big countdown, and each says how long it stays ("Leaves tonight", "Here 1 more day", "Here 2 more days"). Below that, "Always in the shop" (Pack 100, Local pack 150) and "Coming up" (Central America tomorrow, Mexico in 2 days, the Arctic in 3), following the real rotation order.

## Cards, variants and packs (2026-12-03)
The developer asked for a proper rework of the cards and packs, plus more variants ("foil, reverse foil, breakout, glitched, alt art, and full arts"), based on what other games do. Mocks are on the canvas's new "Cards and packs" page.

What other games do:
- **Pokémon:** reverse holo (the frame shines, not the art), holo, full art, illustration rares (alt art), special illustration rares, gold hyper rares; several wrapper arts per set; the odds are known.
- **Pokémon TCG Pocket:** immersive cards, gold "crown" full arts as the rarest.
- **Magic:** borderless, showcase frames, extended art, foil-etched, galaxy foil; Collector Boosters with guaranteed special versions.
- **Lorcana:** Enchanted, a full-art alt art in the foil slot.
- **Topps Chrome:** refractor parallels and image variations; deliberate oddities like the unmarked "First Card" 1/1.

New card: a survey sheet with a faint grid. The rarity band holds the type of place and the rarity. The photo window is recessed, with a red survey cross and coordinates. Below it: name, place, two facts, and a footer (set mark, collector number such as "NY 001", variant name, copy number, rarity mark). The established rarity colours are unchanged.

Variants proposed (each its own roll on top of rarity; odds are per card and only a first proposal):

| Variant | Rarities | Odds | Notes |
|---|---|---|---|
| Foil | any | 1 in 20 | as now |
| Reverse foil | Common to Epic | 1 in 8 | |
| Alt art | Rare and up | 1 in 120 | three styles: Postcard (four-colour vintage postcard), Blueprint (cyanotype, for built places), Survey (contour map with a photo inset, for nature) |
| Full art | Epic and up | 1 in 150 | |
| Breakout | Epic and up | 1 in 50 | as now; the photo lifts out and leaves a dark hole |
| Glitched | any | 1 in 2,000 | |
| Gold | Legendary and Mythic | 1 in 10,000 | gold full art |

Packs: a real foil booster (crimped serrated ends, silver film, logo, full-bleed photo), with five wrapper arts in the set.
- **Local pack:** copper film with a contour map of the player's area, a home pin and the town name.
- **Region packs:** their own film colour, with a "Today only" corner.
- **Pack back:** prints the real odds, rarities and variants.
- **Collector pack (idea):** black and gold, one variant guaranteed, 300 Stamps.

Open questions: the variant odds; whether to add the Collector pack; whether alt art needs new pictures (Postcard and Blueprint can be made from the existing photo, Survey from map data).
- 2026-12-03, developer: "the pictures should take up a bit more of the card" and "there should be more to differentiate the higher rarities". The photo is now about 30% taller. Each rarity adds to the one before:
  - Common: plain paper, thin ink edge.
  - Rare: blue frame, blue photo edge, survey grid.
  - Epic: thicker purple frame, purple contour lines in the paper, corner marks.
  - Legendary: gold-foil frame with a moving sheen, cream paper with gold contours, a gold footer bar.
  - Mythic: a slowly turning rainbow frame, pearl paper, a rainbow footer, sparkles.
  - Rarity colours are unchanged.
- 2026-12-03, developer: the bordered cards "dont look that great", and the "Monument" band and the frame didn't match. Fixed: on Rare and up, the top band and the footer are now part of the frame itself, one piece of metal around the card. The paper is an inset sheet with a thin edge, and the corner marks sit inside the paper. Common is unchanged.
- 2026-12-03, developer: "the borders are way too thick still. like compare it to the common". Frames are now thin, close to the Common card's edge. The gold and rainbow footer bars are gone; every footer sits on the paper. Higher rarities stand out through the frame colour, the paper, the corner marks, the glow and movement, not through frame thickness.
- 2026-12-03, developer: "all the alt arts look kinda bad, remove them and find new things to add instead". I removed Postcard, Blueprint and Survey and added four variants in their place. Odds are proposals:

  | Variant | Look | Rarities | Odds | Source |
  |---|---|---|---|---|
  | Extended art | Photo runs edge to edge | Rare and up | 1 in 60 | Magic's extended and borderless cards |
  | Etched | Paper turns to etched silver foil with fine rings | Epic and up | 1 in 200 | Magic's foil-etched cards |
  | Starlight | Dark night paper, stars scattered over photo and paper | any | 1 in 400 | Magic's galaxy foil, Yu-Gi-Oh's Starlight Rares |
  | First edition | Red postmark "FIRST EDITION · NORTH AMERICA · 2026" | any | every card pulled in a set's first week | Pokémon's 1st Edition stamp, done as a postmark to match Stamps |

  The Gold card's shine is now gold only (the rainbow shine had turned it green). The pack-back odds list is updated.
- 2026-12-03, developer: "we dont need first edition or extended art, and the breakout doesnt look good, but the rest are fine, maybe add like a black type card too". Changes:
  - Removed First edition and Extended art.
  - Added **Black**: black paper and frame, only the rarity edge and glow in colour, and a gloss streak. Proposed odds: any rarity, 1 in 250. From the black parallels in sports cards.
  - Breakout redone as a real frame-break. The photo stays in its window and only the middle (the subject) rises out of the top of the card, over the frame. Both are drawn from one image, so they line up.
  - Building Breakout for real needs the subject centred in the photo: a soft oval mask, no cut-out.
  - Variant list now: Base, Foil, Reverse foil, Etched, Starlight, Black, Full art, Breakout, Glitched, Gold.
- 2026-12-03, developer: "maybe dont call it black. this could be like some ultra rare 1 of 1 variant of card". Black is now **Obsidian, 1 of 1**: only one Obsidian copy of each place can ever exist. The card shows "1 of 1" instead of a copy number. Proposed odds: 1 in 20,000 per card, any rarity, until that place's Obsidian is pulled. Gold is no longer called "the rarest thing you can pull".
  - Server note for the build: claiming an Obsidian must be a one-time mint per card id, like the existing numbered-copy minting.
  - 2026-12-04, developer: "should look way cooler since it's the rarest type of card". Redone as **volcanic glass**: racing light round the frame in the rarity colour, violet halo, rainbow fracture ripples that follow the tilt, molten cracks and embers unique to each place, chrome name, gem "1 of 1" seal. Developer approved ("yea thats way nicer"), merged into main (`d20d7f2`); see [[Dev Log/2026-12-04]].
- 2026-12-03, developer: "these look better. just remove breakout tho". **Breakout is retired**, so building the redesign means taking it out of the game too: `BREAKOUT_ODDS` and `canBreakout` in `web/src/data.ts`, the `cc-breakout` styles in `journal.css`, and the server roll. Final variant list: Foil, Reverse foil, Etched, Starlight, Full art, Glitched, Gold, Obsidian (1 of 1). Recorded in [[Decisions]].
- 2026-12-03, developer: "the today only tag should be near the top of the pack. and we dont need a back, no one will ever see that". The region pack now has an orange "TODAY ONLY" strip right under the top crimp; its bottom badge says "5 places" like the others. The pack back is removed, so the odds will live in the shop and the help page, not on a pack.
- 2026-12-03, developer: "yes make a profile page too". Mocked "Profile" on the Screens page. The game is anonymous, so it is the player's own page and nobody else sees it.
  - **Header:** "Your atlas", collecting since a date, and home.
  - **Stats:** places found, packs opened, countries, special versions.
  - **By rarity:** found counts with bars in the rarity colours.
  - **Your best three:** cards chosen in the Atlas.
  - **Milestones (new idea):** First 100, First Mythic, Close to home, Nine countries, Obsidian, Every state.
  - **Side column:** Home with a Move button, Stamps history, settings (Sound, Effects, Reduce motion) and account (Signed in with Google, Sign out, Delete my account).
  - Milestones and moving home are new features that would need building; the mock town is made up.
