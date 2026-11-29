<h1 align="center">Pull the Planet</h1>

<p align="center"><b>A free browser card game where every real place on Earth is a card.</b><br>
Open packs, pull towns, mountains, lakes and landmarks, and watch your collection fill in a map of the world.</p>

<p align="center"><img src="docs/screenshots/home.jpg" alt="The home screen: a globe covered in the player's cards, with packs waiting at the bottom" width="900"></p>

## What it is

Pull the Planet turns the real world into a collectible card game. The launch set covers **North America: 86,371 cards**, built from open data. Each card is a real place with real facts: a town's population, a mountain's height, a lake's area, the average temperature.

- **Open packs.** You get a pack every two hours (up to three waiting) and a free **local pack** each day, drawn from places near you.
- **Five rarities.** Common, Rare, Epic, Legendary and Mythic. Rarity comes from how well known a place is, so Mount Rushmore is rarer than a creek in Ohio.
- **Mythics are one of one.** Each Mythic card exists exactly once. When someone pulls it, it's theirs and nobody else can.
- **Numbered copies.** Rare and up are numbered in the order they were pulled: "Legendary #38".
- **Special versions.** Any card can come out **Foil** (1 in 20). Epic and up can come out as a **Breakout** (1 in 50), where the photo lifts off the card.
- **Your hometown.** Your first pack always holds a place near the town you call home.

## The cards

Each card is a page from a field journal, and the page changes with rarity. Commons are cream notebook pages, Rares are sea charts, Epics are night-sky star charts, Legendaries are gold leaf, and Mythics are black holographic pages.

<p align="center"><img src="docs/screenshots/cards.jpg" alt="Five cards side by side: Mythic, Legendary, Epic, Rare and Common" width="900"></p>

## Opening a pack

Packs open over the globe. As each card turns over, the camera flies to its place, inks a dotted route from the last stop, and stamps it like a passport. Rarer cards get bigger moments:

- **Rare:** the map becomes a blue sea chart, with a splash of ink as the card turns.
- **Epic:** night falls, the stars come out and a constellation draws itself to the spot.
- **Legendary:** a dive from space into golden hour, a gold compass rose and a burst of gold leaf.
- **Mythic:** a dive from space under an aurora, a rainbow beam on the spot, and the card back shatters like glass.

<p align="center">
  <img src="docs/screenshots/epic-night.jpg" alt="An Epic card: the map at night with a constellation drawn to the stamped place" width="440">
  <img src="docs/screenshots/legendary.jpg" alt="A Legendary walkout: the gold card over a golden map with gold leaf flying" width="440">
</p>

After a pack, **See the route** lowers the cards so you can look at everywhere that pack took you.

<p align="center"><img src="docs/screenshots/route.jpg" alt="The route view: five stamped places joined by a dotted route, with the cards in a row below" width="900"></p>

## Your atlas

Your collection is an album over the map. Browse it by country and region, see how much of each one you've found, filter by rarity or version, and jump to any group on the globe.

<p align="center"><img src="docs/screenshots/album.jpg" alt="The Atlas album: a list of countries and regions beside a scrolling page of cards" width="900"></p>

## On phones

Everything works on a phone too: the globe, opening packs, the album and a full-screen card view.

<p align="center"><img src="docs/screenshots/phone.jpg" alt="Four phone screens: home, a pack being revealed, a card up close and the album" width="900"></p>

## Status

In development: Phase 2, the playable build. Launch target: May 2027. The game runs as a local demo (everything saved in your browser) and on a private staging server with Google sign-in.

## How it's built

| Part | What it does | Built with |
|---|---|---|
| [`pipeline/`](pipeline/) | Turns open datasets into the card pool: picks places, scores how well known they are, assigns rarity, adds facts, photos and a short description | Python |
| [`web/`](web/) | The game in the browser: globe, packs, cards, album, animations | React, TypeScript, Vite, Tailwind CSS, MapLibre GL, GSAP |
| [`server/`](server/) | Rolls packs and hands out serial numbers on the server, so pulls can't be faked; security rules | Firebase (Cloud Functions, Firestore, Auth) |
| [`vault/`](vault/) | The project notebook: plan, design decisions, dev logs | Obsidian (Markdown) |

### Run the demo locally

The demo needs the card data, which the pipeline builds; it isn't stored in the repo. See [`pipeline/README.md`](pipeline/README.md) to build it (`python pipeline/run.py all`). Then:

```
cd web
npm install
npm run dev        # http://localhost:5173
```

## Data and credits

Card data comes from open sources: [Wikidata](https://www.wikidata.org/), [Wikipedia](https://www.wikipedia.org/) (descriptions and page views, CC BY-SA), [Wikimedia Commons](https://commons.wikimedia.org/) (photos, credited on each card), [GeoNames](https://www.geonames.org/) (CC BY), [Natural Earth](https://www.naturalearthdata.com/) (public domain) and [WorldClim](https://www.worldclim.org/) (temperatures). Maps use [OpenFreeMap](https://openfreemap.org/) tiles with data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.

The code is not open source; all rights reserved.
