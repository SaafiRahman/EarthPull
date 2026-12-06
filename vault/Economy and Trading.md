# Economy and Trading (v2/v3 ideas)

Back to [[00 Home]]. Ideas from the developer, 2026-12-02; **not scheduled**, for v2 or later. Decisions behind this note are in [[Decisions]]. The v2 order is in [[Launch & Marketing#Version 2 features (in order)]].

## The developer's ideas (2026-12-02)
1. **A currency** alongside trading: you get it by selling cards and spend it on packs.
2. **Region packs** bought with the currency: a continent, country or region pack, once the pool goes past North America.
3. **A player-driven economy:** no quick-sell. To turn a card into currency you list it on the market and another player has to buy it.
4. **More card variants** than Foil and Breakout, so there is more to trade and price.

## How the economy works (proposal)
**Currency.** Coins you earn in the game only. You can never buy them with real money and never cash them out. This keeps the existing rule (never sell packs or numbered cards for money; see [[Launch & Marketing#Optional monetisation (only if costs grow)]]). Paid loot boxes whose items trade for money are what gambling laws target. Name to decide; "Miles" fits the travel theme.

**Coins need a source.** With no quick-sell, coins only move between players, so the total never grows and new players can't buy anything. Faucets (coins entering the game):
- **opening any pack gives coins** (developer, 2026-12-02), so players never run out and the coin supply keeps growing
- a starting balance for new players
- completing a set, a region or a country
- discovering a card first ("Discovered by", see [[Game Design#Sharing hooks]])

**Coins need a sink**, or prices inflate forever. Because every pack adds coins, the total keeps rising (the developer's intent), so sinks matter more: they set how fast prices climb. Sinks (coins leaving the game):
- buying packs, including region packs
- a market fee, about 5-10% of each sale, taken from the seller

**Free packs stay.** The timer packs, hometown pack and daily local pack remain free. Bought packs add to them and never replace them.

**Region packs.** Same odds as a normal pack, but every card comes from the chosen continent, country or region. A smaller area could cost more. This needs the pool past North America first ([[Bulk Data Plan]]).

**Market.**
- Fixed-price listings first; auctions maybe later. **Built 2026-12-03:** Stamps, 20 per pack, 100 a bought pack, 5% fee, selling after 10 packs, anonymous listings (see [[Decisions]]).
- A listed card is locked (in escrow) until it sells or the listing is cancelled.
- A purchase is one server transaction: the buyer pays, the seller gets the price minus the fee, and the card changes owner. It's the same "only one person can win" problem as minting (see [[Architecture#Minting a numbered copy]]), so one listing can sell only once.
- Price history per card and variant (last sales, lowest listing) makes prices readable.
- Provenance: a card keeps its story ("pulled in Toronto by X, #12, owned by 3 players"). "Discovered by" never changes hands.

**Abuse to plan for** (the roadmap already lists bots and scams as the reason trading waited):
- **Alt accounts feeding a main account.** Players make many accounts to collect daily coins, then "buy" junk from their main account at huge prices. Defences: a minimum account age or number of packs opened before you can sell, daily trade limits, and price bands based on recent sales.
- **Bots sniping cheap listings.** Defences: App Check, rate limits, and a short delay before a new listing can be bought.

## More variants (proposal)
Each variant is an independent axis, so they stack: a *Foil Golden Hour Local* Toronto is its own thing. More axes give more distinct copies for the market to price. Each variant gets its own numbered run, like Foil does now.

### Tied to where and when you pulled
These are unique to a game about real places, and most are free to compute.
| Variant | When you get it | Rough odds | Notes |
|---|---|---|---|
| Local | Pulled from your daily local pack | Exists | The market finally decides what "worth more" means ([[Decisions#Open]]) |
| **Golden Hour** | It was sunrise or sunset at the place when you pulled it | ~1 in 12 | Computed from the place's position and the time; no API. Warm-light card treatment |
| **Night** / **Polar Night**, **Midnight Sun** | It was dark there; Arctic cards in their dark or bright season | Night ~1 in 2, so tie it to a rare case (e.g. under a full moon) or use only the polar ones | Night card treatment with stars |
| **Weather** (Snow, Storm, Fog) | The real weather at the place at pull time | Depends on the weather; rare in most places | Needs a weather lookup on the server (Open-Meteo), cached per area per hour |
| **Anniversary** | Pulled on the place's anniversary (Wikidata founding or opening date) or its country's national day | Date-locked | Gives every card a "pull it today" date to share |

### Print variants (rolled at pull, like a real card game)
| Variant | What it is | Rough odds |
|---|---|---|
| Foil | Exists | 1 in 20 |
| Breakout | Exists, Epic and up | 1 in 50 |
| **First Edition** | Every copy pulled in a region's first month after release gets a stamp; supply is fixed once the month ends | Time-locked |
| **Misprint** | A deliberate "error": photo off-centre, colour shift, missing ink layer, name typo | ~1 in 1,000 |
| **Alt art** | A different art style for the same card: Blueprint for built landmarks, Topographic for natural ones, Vintage Postcard for towns, Satellite for anything (free Sentinel-2 imagery) | ~1 in 100, per style |

### Serial numbers that mean something
No roll needed; value comes from the number.
- **#1** of any card or variant.
- **Fitting number:** the serial matches a fact on the card, like CN Tower #553 (553 m tall), Toronto #1793 (the year it was founded), or Denver #1609 (its elevation in metres). The card gets a badge. These are like jersey numbers in sports cards and would trade high.

### Suggested first set
Golden Hour, Anniversary, First Edition, Misprint and Fitting numbers. They're cheap to build because they're computed from the time, the date or data we already have. Weather and the alt-art styles come later because they need new data or new art.

## Rough split
- **v2:** currency, market, listing fees and price history; region packs once the pool goes worldwide; the first set of variants.
- **v3:** Weather, the alt-art styles, auctions.
- **Direct player-to-player trades: built 2026-12-04** (branch `trading`), ahead of plan, with friends. Rules in [[Decisions]] 2026-12-04.

## Open questions
See [[Decisions#Open]] (2026-12-02).
