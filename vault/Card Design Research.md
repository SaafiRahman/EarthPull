# Card Design Research

Back to [[00 Home]]. Research for the card redesign (2026-11-26): how popular TCGs make their rare cards look and feel different from commons, and what Pull the Planet takes from that. See [[Game Design]] and [[Tasks]].

## What the big games do
- **Pokémon TCG (Scarlet & Violet, Mega Evolution):** commons are framed: a small art window, a big text box. Illustration Rares and Special Illustration Rares are full art: the illustration covers the whole card and shows the Pokémon in a scene (a place, a story), not just a portrait. Hyper Rares are gold, with a textured foil. Rarity is shown by symbols (dots, diamond, gold stars), and collectors often value the art-led SIRs above the technically rarer Hyper Rares.
- **Pokémon TCG Pocket (digital):** rarity as diamonds, stars and a crown. Three-star "Immersive" cards play a short animated scene when pulled and can be replayed; Crown rares are gold versions. The pack itself hints: special openings (light from the pack, a cracking sound) are guaranteed signals of a good pull.
- **Magic: The Gathering collector boosters:** the same card comes in treatments: borderless and extended art (the art runs past the frame), showcase frames themed to the set, foil, surge and textured foils, and serialized cards numbered like sports cards (under 1% of boosters). Prerelease and promo cards carry a gold stamp (a date or a symbol) that marks where and when they were obtained.
- **Disney Lorcana (Enchanted) and One Piece (alt art, "manga rare"):** the chase card is the normal card redrawn without a border: full-bleed art, heavy holo, a distinct rarity symbol. One Piece's top chase is a stylistic break (black-and-white manga panels).
- **Topps Chrome (sports cards):** a "rainbow" of parallels of one card, each a colour and each numbered smaller: refractor, then /199, /99, /50, /25, /10, /5, and a one-of-one Superfractor (a gold swirl pattern). The serial number is stamped on the card face.
- **Marvel Snap (digital):** upgrades are purely cosmetic and step up: the art breaks out of the frame (3D), then the frame becomes foil, prism, ink or gold, then animated particle "flares" are added.

## The shared philosophy
1. **Commons are framed, rares break the frame.** Higher tiers give more of the card to the art: art window, then extended art, then full bleed.
2. **The finish climbs a ladder.** Matte, then holo or foil, then textured or patterned foil, then gold or rainbow. On screen, foil means a shine that moves when the card tilts.
3. **The art tells a story at the top.** The most loved cards show the subject in its world, not just more shine.
4. **Scarcity is printed on the card.** A serial number stamped on the face, a one-of-one with its own look.
5. **The reveal is part of the card.** Anticipation before the flip, a different animation for the top tiers, replayable.
6. **Rarity reads at a glance** through symbols, not words.
7. **Stamps mark the story of a copy:** prerelease and promo stamps show where and when a card was pulled.

## Update 2026-11-26: no full art (developer)
The photos are Wikimedia Commons pictures of every shape and quality, not art made for cards, so full-bleed or extended art would look odd. The photo stays in a fixed window on every tier, and rarity goes into what we design ourselves: frame foil (like Pokémon's reverse holo: the frame shines, the picture stays clean), a richer frame per tier (like MTG showcase frames), map-themed foil patterns (contour lines, a latitude/longitude grid, a compass rose, rainbow for the Mythic), one photo treatment for all cards (bevel, vignette, light grade), printed details (coordinates, collector line, rarity symbols, serial stamp) and stamps (serial, Local, Hometown). The Epic and Legendary rows below are replaced by this.

## How this maps to Pull the Planet (first proposal, 2026-11-26)
- **Common:** classic framed card. Photo or mini-map in a window, a facts box (population, elevation and so on, like a TCG stats box), the flavour line in italics, a collector line (region code and number). Matte.
- **Rare:** same layout with a holo shine on the art window and frame; serial stamped.
- **Epic:** extended art: the photo runs to the card edges, and the text sits on a shaded strip. Foil frame.
- **Legendary:** full art with a gold, textured foil and a tilt shine; the serial on a gold stamp.
- **Mythic:** a one-of-one look (like a Superfractor): rainbow foil, an animated edge, a "1 of 1" seal, and its own reveal.
- **Rarity symbols** in the corner instead of the word (for example dot, diamond, two diamonds, star, crown).
- **Local stamp (developer's idea, 2026-11-26):** a card pulled from a local pack gets a sticker or stamp like a prerelease or passport stamp: "Local", the place it was pulled and the date. The same card from a random pack has no stamp, so the stamped copy is the special one.
- Problem to solve: Rare-and-up cards with no photo (18% of Rares, 7% of Epics, 4% of Legendaries) need a full-art look built from the mini-map.

## Card back (2026-11-26)
Research: physical TCGs keep one back for decades (Pokémon's Poké Ball back unchanged since 1999, Yu-Gi-Oh's swirl, Magic's locked brown back, partly so cards can't be told apart face-down); Lorcana hides details in it (a Hidden Mickey in the corners); digital games make backs collectibles (Hearthstone gives a new back each ranked season). Plan: one iconic default back now, collectible backs as rewards later.

Rounds of mock-ups on `/#cards`: A Night Earth (globe lit by the card pool's places), B Nautical chart (navy, gold compass rose), C Topographic (teal contours), D Passport (burgundy leather, gold crest); then E (B's compass on D's leather) and F (D's crest on B's chart); then logo versions of the compass (pin on the north point, globe star, orbit); then three built round a map pin (compass pin, globe pin, pin on the planet).

**Chosen (developer, 2026-11-26): the compass pin on burgundy leather**, four points only (diagonals removed). Gold wordmark, "World Collector", and a hidden 0°00′N · 0°00′E (Null Island) under the pin. The compass pin is also the game's logo (header, browser tab icon), since every card is a pin on the map. Code: `web/src/CardBack.tsx`; favicon `web/public/favicon.svg`.

## Pack opening (2026-11-26)
Research: TCG Pocket (swipe to tear, the ripping sound, light from the pack signals a rare, animated top cards you can replay), Hearthstone (each pack has its own art and opening animation), Genshin (the falling star's colour tells the rarity: blue, purple, gold), Honkai: Star Rail (one star shines brighter for a 5-star), EA FC (light panel and tunnel signal a walkout; reveal builds up nation, club, player). Shared ideas: the pack is a real object; a hint before the reveal is where excitement peaks; reveals escalate by rarity, commons stay quick; short and skippable; sound and colour carry rarity; top moments replayable. Plan in [[Decisions]] (Pack opening).

N3TWORK, "Choreographed Emotion: How to Create a Legendary Card Pack Opening" (Adam Donkin; the developer pasted the text, Medium blocked fetching). Six steps: **Start** (a gesture: pull a lever, tear the pack, so the player is paying attention), **Summon** (a very short animation that makes the process feel alive; if players tap to skip, it's too long or boring), **Preview** (first emotional peak: highlight rare cards before they flip, with colour, contrast and movement; gold for the top tier; highlight at most 3 levels and lump the low ones together), **Reveal** (the highest peak: celebrate rares, "not the time for subtlety"; commons quick, even auto-flipped), **Summary** (let players inspect what they got at their own pace), **Repeat** (make it easy to open another). Our pack opening follows it from 2026-11-26.

## Round 2 (2026-11-28): design philosophy, for a full redesign of the face and back
The developer asked to redo the card face and back from scratch ("similar colour scheme"), using the new design skills, after research into how the big TCGs design cards to be hooking, engaging and satisfying. Round 1 (above) was about rarity ladders; this round is about the card as a designed object.

**What the games say about their own design**
- **Magic (Wizards R&D, Eighth Edition frame, 2003):** "a good frame focuses the viewer on the art, not the frame"; old frames used more space than needed to signal colour; the name moved to a boxed, plainer font because the medieval face was hard to read at a distance; dark text on a light panel reads best. Critics since: Magic's readability keeps slipping when special frames go grey or busy.
- **Hearthstone (Ben Thompson, GDC 2014, "The Art of Hearthstone"):** four art principles: **Real and Physical** (a digital card should feel like an object you hold; "keeps it familiar"), **Charming and Whimsical**, **Simple and Clean** ("simple is hard"), **A Valuable Collectible**. Golden cards are the normal art with effects layered through a mask, and the motion must add to the art, never become the focus or hurt readability.
- **Marvel Snap (Ben Brode):** "design elegance": low complexity, lots of depth; one card type only. Variants (alternate art) and cosmetic upgrades change nothing in play, yet collectors treat them as the precious form of a card, and they count toward collection level.
- **Disney Lorcana (Ravensburger art direction):** each ink has its own **shape language** (Ruby angular, Emerald ribbon-like) used in art and frames, so a card's family reads from its shapes; the house style mixes Art Deco structure with Art Nouveau flow.
- **Yu-Gi-Oh:** the frame colour *is* the card type (15 colours), unchanged for ~30 years: type reads before any text.
- **Pokémon TCG Pocket:** built around collecting, not battling; the swipe-to-open is deliberate; sets keep goals achievable; duplicates become cosmetic "flair".
- **Sports cards (Topps Chrome, Panini Prizm):** photo cards. A clean layout, a bold nameplate, the team identity, and a **chrome finish** that carries the refractor and colour-parallel ladder; collectors value the finish itself.
- **Balatro (feel):** feedback is layered (motion, sound, numbers, shake), no single channel carries it; but juice on every tap is exhausting in a calm loop.
- **Collecting psychology:** sets motivate most when the structure is clear and completion is near (Reimann, University of Arizona, Journal of Consumer Research 2024, with Genshin character sets); grouping items as a "set" alone motivates completion (pseudo-set framing, Barasz et al. 2017); the gap must be visible; themed pieces beat numbered ones.
- **WikiGacha (2026, the viral Wikipedia gacha, 6.7M cards):** TCG Pocket-style cards, rarity as grey/red/gold. Our cards should look distinctly more premium and more "place".

**Principles for the new card**
1. **The photo is the hero; the frame serves it.** Bigger window, less chrome. The map stacks already show that the photo is what reads.
2. **Read in a glance, in this order:** rarity (finish and edge colour), name, where (region and an emblem), kind, then facts.
3. **One visual language per card kind**, like Lorcana's inks or Yu-Gi-Oh's frames: towns, nature and built landmarks each get a pattern and shape family; rarity stays in the finish.
4. **A place emblem, like a team logo:** the silhouette of the state or country with a dot where the place is.
5. **Real and physical:** thickness, edge light, weight, tilt and sound; the back as crafted as the front.
6. **Simple is hard:** fewer elements, bigger type, at most three facts, the flavour line only where there is room.
7. **Collection structure on the face:** the collector line ("SD 001/434") reads as "card 1 of South Dakota's 434", so every card shows its set and the gap.
8. **Juice in layers, but calm while browsing:** the pull gets the fireworks; the collection gets a tilt shine and a lift.
9. **Room for cosmetic variants later** (Snap, Pocket flair): duplicates could unlock finishes.

**Sources (round 2):** [Magic frames reference (Wizards, 2003)](https://magic.wizards.com/en/news/making-magic/frames-reference-2003-01-27), [Magic card frame (MTG Wiki)](https://mtg.wiki/page/Frame), [Framing a Magic accessibility issue (Card Kingdom)](https://blog.cardkingdom.com/framing-a-magic-accessibility-issue/), [The Art of Hearthstone (GDC Vault)](https://gdcvault.com/play/1020615/The-Art-of-Hearthstone-Playing), [Blizzard's art principles for Hearthstone (Game Developer)](https://gamedeveloper.com/design/video-blizzard-s-art-design-principles-for-i-hearthstone-i-), [Golden cards with Jon Briggs (Blizzard Watch)](https://blizzardwatch.com/2015/03/06/hearthside-chat-talks-golden-cards-with-jon-briggs), [Ben Brode on Marvel Snap (TheGamer)](https://www.thegamer.com/marvel-snap-interview-ben-brode-d23-expo/), [Marvel Snap variants (Dot Esports)](https://dotesports.com/marvel/news/best-looking-card-variants-in-marvel-snap-ranked), [Lorcana art design (Nerdist)](https://nerdist.com/article/disney-lorcana-art-design-interview-shane-hartley-new-cards-reveal-ravensburger/), [Lorcana at LightBox Expo (Laughing Place)](https://www.laughingplace.com/w/disney-entertainment/disney-lorcana-ravensburger-lightbox-expo-recap-2024/), [Yu-Gi-Oh card colours (Yugipedia)](https://yugipedia.com/wiki/Card_colors), [TCG Pocket and collecting (GamesRadar)](https://gamesradar.com/games/pokemon/pokemon-tcg-pocket-understands-the-fun-of-collecting-cards-more-than-any-other-digital-card-game), [What is Topps Chrome](https://ripped.topps.com/uk/what-is-topps-chrome), [Balatro feedback design (Blake Crosley)](https://blakecrosley.com/guides/design/balatro), [Why do we collect? (University of Arizona)](https://news.arizona.edu/story/why-do-we-collect-u-study-shows-its-about-seeking-structure), [Set completion pattern](https://ui-patterns.com/patterns/set-completion), [Wikigacha (Wikipedia)](https://en.wikipedia.org/wiki/Wikigacha)

## Sources
- Pokémon: [Scarlet & Violet card aesthetic](https://www.pokemon.com/us/pokemon-news/pokemon-tcg-scarlet-and-violet-revamps-pokemon-tcg-card-aesthetic), [rarity guide](https://cardcodex.com/blog/pokemon-card-rarities-explained-symbols-and-pull-rates/), [Mega Evolution rarities](https://rarecandy.com/blog/rarities-pokemon-mega-evolution-era)
- Pokémon TCG Pocket: [rarity (Bulbapedia)](https://bulbapedia.bulbagarden.net/wiki/Rarity_(TCG_Pocket)), [Immersive cards](https://pocketcards.net/blog/immersive-cards-3d-art-pokemon-tcg-pocket), [rarity guide](https://www.sportskeeda.com/pokemon/pokemon-tcg-pocket-card-rarity-guide)
- Magic: [Collecting Final Fantasy (Wizards)](https://magic.wizards.com/en/news/feature/collecting-final-fantasy)
- Topps: [Refractor card (Wikipedia)](https://en.wikipedia.com/wiki/Refractor_card), [what is a Superfractor](https://www.si.com/collectibles/hobby-slang-series-what-exactly-superfractor), [Topps refractors guide](https://cardlines.com/topps-refractors-guide/)
- Marvel Snap: [Infinity Splits](https://marvelsnapzone.com/infinity-splits/)
- One Piece: [manga rares (SNKRDUNK)](https://snkrdunk.com/en/magazine/?p=491176)
- Card backs: [Pokémon backs (CardGamer)](https://cardgamer.com/games/tcgs/pokemon/pokemon-card-back-design/), [Yu-Gi-Oh backing (Yugipedia)](https://yugipedia.com/wiki/Card_backing), [Lorcana easter eggs (Tabletop Gaming)](https://www.tabletopgaming.co.uk/Features/easter-eggs-and-hidden-details-in-disney-lorcana), [Hearthstone ranked rewards](https://hearthstone.wiki.gg/wiki/Ranked_rewards)
