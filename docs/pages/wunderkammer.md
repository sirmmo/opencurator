# Wunderkammer

The flagship game: a cabinet of curiosities becoming a museum, in the 1740s. Play it at [ingmmo.com/wunderkammer](https://ingmmo.com/wunderkammer/); its source is [sirmmo/wunderkammer](https://github.com/sirmmo/wunderkammer).

## The setting

In the middle of the eighteenth century the collections of princes and scholars, the *Wunderkammern* and *Kunstkammern* that mixed paintings with coins, shells, instruments and things from the far side of the world, were turning into public museums: the British Museum was founded in 1753 and opened in 1759; the Uffizi opened to the public in 1769, the Louvre in 1793. Wunderkammer is the moment before: you are arranging a cabinet, and every work in it was made by 1750.

The look is the period's: laid paper and iron-gall ink, claret and verdigris, gilt frames on the plan and on every card, the floor plan drawn as an architect would, a velvet curtain between curators, and the Fell types (IM Fell English, English SC and DW Pica, by Igino Marini, after the types Bishop John Fell gave Oxford in the 1670s).

## The game folder

```text
game/game.toml     six facets, the plan, the Rotunda, the draft, nine themes, 29 goals, 12 regions
game/params.toml   every number
game/taste.gbx     the Salon: the Grand Tour and chinoiserie, in GlassBox
data/artworks.json the works (built by OpenCurator's tools/dataset)
```

### The plan

```text
  Cabinet of Naturalia   Grand Gallery   Antique Room
        A  A               G               B  B
        A  A               G (Rotunda)     B  B
        C  C               G (Rotunda)     D  D
        C  C               G               D  D
     Library                               Print Room
```

Five rooms of four: four cabinets around a Grand Gallery that runs down the middle, whose two central places are the Rotunda (×2 on every edge touching them). The Gallery is also the one straight line of four inside a room, so it is where sequences and timelines want to go; the Rotunda's neighbours are in every room.

### Tags

| Facet | Values | Weight |
|---|---|---|
| Kind (`type`) | 12: painting, sculpture, drawing & print, textile, ceramics & glass, metalwork & jewellery, coin & medal, manuscript & book, musical instrument, natural specimen, scientific object, arms & armour | 1 |
| Culture | 23, from Dutch and Flemish to Benin, Aztec & Maya and Andean | 2 |
| Age (`era`) | 6: Antiquity, Late Antiquity, Middle Ages, Renaissance, Baroque, 18th century (to 1750) | 1 |
| Region (`place`) | 12 world regions, the GlassBox places | 1 |
| Subject | 10: portrait, landscape, myth, religion, everyday life, nature, power & war, still life, ornament, learning | 1 |
| Material | 14 | 1 |

A seventh facet, the continent, is derived from the region for goal cards such as *The Grand Tour*.

### The draft

Four rounds of five picks, hands of seven passed left then right; alone, a fresh hand of four for each pick. The twenty picks fill the twenty places. One rehang per game.

### Themes and goals

The room themes and their worth per work: a national school (one culture, 4), through the ages (one subject in three ages or more, 4), treasures of one land (3), a cabinet of one kind (3), one matter from many hands (one material, three cultures, 3), a room with a subject (2), of one age (2), a cabinet of wonders (no two of a kind, 1), the world in a room (no two from one region, 1).

Twenty-nine goal cards, three dealt face up: *An East Asian gallery*, *The Grand Tour*, *A corridor of portraits*, *A room of antiquities*, *Naturalia*, *Instruments of learning*, *The Silk Road*, *The New World*, *Out of Africa*, *East meets West*, *Statues in the Rotunda*, *A royal gallery*, *A chapel*, *A walk through time*, *The treasury*, *A porcelain room*, *The classical ideal*, *Vanitas*, *A painting in every room*, *Metamorphoses*, *The Golden Age*, *A print room*, *The Sublime Porte*, *An armoury*, *Many hands*, *A coin cabinet*, *Prospects*, *Every matter under heaven*, *A music room*. Each is a few lines of TOML; their worth was set with the simulator ([Measuring](measuring.html)).

### The Salon

Every tag has a taste map on the twelve regions. At the start, places and cultures are liked where they come from, and the salon at home (Western Europe) has a taste drawn from the seed. Between rounds, the works everyone hung raise their tags' taste at home, the maps decay and diffuse along the routes, and two rules run: the Grand Tour raises antiquity everywhere, and chinoiserie grows wherever Chinese things are already liked. The three tags most in vogue at home are shown all game; those at the end score a point for every work carrying one.

## The campaign, 1750 to 1850

The second mode, chosen on the title page: a museum's century, three years a turn, thirty-four turns. Its tables are in `game/campaign.toml`, its numbers in `params.toml`, its GlassBox rules in `game/campaign.gbx` (the upkeep of works, wings and expeditions; eight movements of taste: the Grand Tour, neoclassicism, chinoiserie, Egyptomania, Romanticism, the Gothic Revival, Orientalism, the Assyrian finds), its history in `game/history.cur` (forty dated events, 1750 to 1848), a museum's fortunes in `game/museum.cur`, and every card's text, historical and fictional, in `game/campaign.json`. Four wings can be built (the East Wing, the Sculpture Court with its top-lit court ×2, the Egyptian Hall, the Picture Gallery) at £1,200, £3,360, £9,408 and £26,342; three rival museums bid against you (the Electoral Cabinets at Dresden, the Hermitage, the Vatican Museums). The rules and the measured balance are on [The campaign](campaign.html).

The page adds the museum (every wing's plan, the storeroom, the building and its prices), an engraved map of the world for expeditions, the saleroom, the ledger, the timeline of dated cards, the news at every turn, and the century's verdict with its epilogue. Every work's card shows its provenance in the game beside its real-world references. The campaign is saved after every command.

Two to four curators can share the century on one device: each runs one of the four cabinets' museums, takes their turn behind the curtain (their ledger, storeroom, bids and answers are their own) and passes the device; when everyone has ended the turn it resolves for all. It is the same table as online, saved in its own place. And any campaign can be founded with **the dealers' fair** (on by default for two or more curators): every season opens with a draft, the quick game's in the campaign. The dealers deal each museum (the rivals too) a hand of four works, drawn from those nobody holds and coloured by the public's taste; each takes one at once at the dealer's price (value × 1.6, 15% off each time a hand is passed on), hung where the plan shows it adds most or stored, or takes nothing; the hands pass, three times. Its balance is on [The campaign](campaign.html#the-dealers-fair).

## The long campaign, 1750 to today and on

A variant of the game folder, `long.toml` (`extends = "game.toml"`): the 3,482 works of `data/artworks-long.json` (the century's 2,000 and 1,482 made after 1750, 382 of them data-only, in copyright), North America and Oceania, four more goal cards, and `long-campaign.toml`: seven eras (the age of cabinets, the great museums from 1850, the wars from 1914, the public museum from 1945, the blockbuster from 1970, repatriation and open access from 2000, after the present from 2026), six starts (1750, 1850, 1914, 1945, 1975, 2020), seven rivals (the century's three, the Smithsonian from 1846, the Met from 1870, the Tokyo National Museum from 1872, the Louvre Abu Dhabi from 2017), three more wings (from 1851, 1929 and 1985), money in guineas of 1750. Its scripts: `long.gbx` (upkeep by the age), `history.cur` (the century's), `history-modern.cur` (1851 to 2025, every card dated and sourced), `museum-long.cur` (claims and their answers, war, exhibitions, sponsors, crowds, displays) and `future.cur` (after the present, by chance). See [The long campaign](long.html).

## Online

Both modes are played online, each curator on their own device, on the Lilienstern room server ([Playing together](multiplayer.html)). *Play online…* on the title page opens a room (two to four cabinets, or museums in the campaign; the computer's curators and their style; the pace; the seed) or joins one by its code; the room's link (`?join=CODE`) joins it too. In the lobby each person signs their name and sits at a cabinet: the Ashmolean at Oxford, the Royal Kunstkammer at Copenhagen, the Palazzo Poggi at Bologna, the Kunsthaus at Kassel, each with its colour and crest; empty cabinets are the computer's.

In the quick game everyone drafts at once: choose a work and its place, and the bar shows who has chosen; when all have (or the clock runs out: no limit, 30 seconds, a minute or two minutes a pick) every pick is hung and the hands pass. The others' cabinets and the live scores are a click away; their hands stay theirs. At the end, the exhibition ranks every cabinet. The dialog opens on a choice between **the draft** and **the campaign**, each with its settings. In the campaign every curator's turn happens at once, and one step resolves it for all (with the fair, each turn begins with three simultaneous picks, as in the draft): the auction's sealed bids against each other and the rivals, expeditions to the same region sharing its works, history's events; each sees their own ledger, and the others' museums in *The others*. A reload rebuilds the game from the room's log; the host can hand the seat of a curator who has left to the computer.

## The page

Plain HTML, CSS and modules, no build. The page shows the engine's state and sends commands:

- a title page (alone, or two to four names; a seed);
- the plan, where choosing a card shows on every empty place what the work would bring, and pointing at one shows why: the neighbours it matches (outlined, with the points on the wall between), the lines and rooms it completes, the goal cards it advances;
- the hand in a tray, as framed cards with the image, title, maker, date and six tag chips; on a phone the tray scrolls and a place is tapped twice (or confirmed);
- dragging on a desktop; a curtain between curators; visits to the others' cabinets;
- the exhibition at the end: the standings, each cabinet as a gallery with its best combinations outlined in gold and listed;
- every work's full card: a bigger image, metadata, the museum and credit line, the source link, the image's credit and licence.

It is an installable app that plays offline (`sw.js`), and builds for Wavedash and itch.io without the service worker.
