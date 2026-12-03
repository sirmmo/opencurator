# The campaign

The campaign: a museum's life over decades, a few years a turn, on the same rules of hanging as the quick game and the same works. Wunderkammer's runs from 1750 to 1850 in turns of three years: thirty-four turns. It is a separate mode of the same engine, configured by `[campaign]` tables in the game folder, with its own GlassBox rules and its own scripts; nothing in it changes the quick game, whose seeds play exactly as before. A campaign with eras and no last turn is [the long campaign](long.html): everything on this page holds in it too.

## A turn

The curator acts, in any order and as often as the money allows, then ends the turn:

| Command | Does |
|---|---|
| `hang { work, cell }` | a stored work onto an empty place: free |
| `takeDown { cell }`, `move { from, to }` | rearranging costs the porters (`move_cost`), so placement matters |
| `build` | the next wing, at its price |
| `bid { lot, amount }` | a sealed bid on a lot of this turn's auction (0 withdraws it) |
| `expedition { region, mode }` | `permit` (excavated with permission) or `spoils` |
| `commission` | a new work, delivered next turn |
| `loan { work }`, `sell { work }`, `return { work }` | lend, sell, or give back a work taken as spoils |
| `decide { id, choice }` | answers a question an event asked (a request for return, an offer) |
| `fair { work, cell }` | a pick at the dealers' fair (below): `cell` a place, or null for the storeroom; `work` null to take nothing |
| `end` | the turn resolves when every curator has ended |

The turn then resolves, in this order: unanswered questions take their `default` answer; the auction; commissions; loans (fees, and works coming home); expeditions move; the computer museums act; the season's economy and one GlassBox tick. Then the next turn begins with its events and its lots.

Like the quick game, the state is plain JSON, every random draw comes from the generator kept in it, and each museum's commands are a stream: a save is the seed, the setup and the commands, and replays exactly (`engine.campaign.load(engine.campaign.save(st))`), ready for online play.

```js
const c = engine.campaign;
const st = c.newCampaign({ seed: 'museum-1750', players: ['The Museum'], timeline: 'history' });
c.apply(st, { seat: 0, type: 'hang', work: st.museums[0].store[0], cell: 7 });
c.expeditionPlan(st, 0, 'east-asia', 'permit');   // { cost, turns, lost, delayed, finds, pool, path, ... }
c.apply(st, { seat: 0, type: 'end' });
```

## The museum, quality and visitors

The museum's plan is the quick game's floor plan, and the first **wing**; each wing built adds its own plan beneath it (`[[campaign.wing]]`, with its rooms and special places), so the first places keep their numbers. The plan scores exactly as in the quick game: neighbours, sequences, rooms, goal cards (dealt at the start, `goals`), and the tags in vogue.

- A work's **fame** comes from the data, and every point is explained on its card: a known maker (`maker`), a maker on Wikidata (`maker_wikidata`), the work on Wikidata (`wikidata`), its age (`age`, by the value of `age_facet`), a culture or kind with fewer than `rare_below` works in the dataset (`rare`). Loans add renown, a point each.
- **Quality** = the plan's score + `fame_weight` × the fame of the works hung.
- **Visitors** = (quality + `taste_weight` × the public's taste for what is hung) × `visitors_per_point` × (`rep_base` + `rep_scale` × reputation) × the public's appetite. The taste for a work is the sum of the taste maps at the museum's home for each of its tags: what is in fashion draws.
- Each visitor pays `ticket`. The upkeep is GlassBox's (below).
- A work's **value** on the market = (`value_base` + `value_fame` × fame) × (1 + `value_taste` × the taste for it at the world's home) × the market's prices.

## GlassBox

Each turn the engine puts every museum's units on the graph of regions, with the museum's account (account 0 is the world's), and runs one tick. A game's `.gbx` files give them rules: Wunderkammer's take the upkeep from `Money` (`unitRule wardens appliesTo exhibited` — `global Money in $exhibit_upkeep`), and what cannot be paid is not paid, which costs reputation (`unpaid_rep`). The k-th wing is k `wing` units, so every wing costs more to keep than the one before. The season's accounts are GlassBox's own ledger of flows, rule by rule.

<!-- campaign-units -->

The taste maps are the quick game's, with the campaign's own decay and diffusion (`[campaign.taste]`); each work hung adds `exhibit` to its tags' taste at its museum's home. `[[campaign.map]]` tables declare more maps: Wunderkammer's **movements** (`Movement.neoclassical`, `Movement.egyptomania`, `Movement.romantic`…) are raised at home by history's events, spread along the routes and fade; map rules push the taste for their tags while they are strong. The `Risk` map (decaying by a quarter a turn) is the danger of a region: wars raise it, and so does every work taken there as spoils (`spoils_heat`).

## Wings

The first wing to build costs `[campaign.wings] cost`, and each after it `growth` times the one before (or a wing's own `cost`). Wunderkammer's: the East Wing (12 places) £1,200, the Sculpture Court (15) £3,360, the Egyptian Hall (16) £9,408, the Picture Gallery (18) £26,342; and to keep, £40 a turn for the first floor, £80 for the East Wing, £120 for the next… The page shows every price before you build, and asks twice.

## Expeditions

An expedition is an agent on the graph of regions, as in GlassBox's agent model: it takes the shortest path by the routes from the museum's home, around regions closed by events, moving `speed` routes a turn; at each crossing it is lost with the route's `risk` (`[[route]] risk`) plus the `Risk` map at the place it enters, and delayed with `delay`; it digs for `dig` turns, draws `finds` works made in the region (by the turn's last year, held by nobody), and comes home the same way. While it is away it is a GlassBox unit where it stands (Wunderkammer's crew cost wages each turn). `expeditionPlan` gives the price, the route, the turns, the odds of loss and delay, and what is left to find, before it is sent.

**Spoils** are the other mode: cheaper (`spoils_cost`), no digging (`spoils_dig`), more works (`spoils_finds`); on their return the museum loses `spoils_rep` reputation for each, the region grows more dangerous, and the works keep their provenance: their owners will ask for them back.

Wunderkammer's odds at the start, from Western Europe:

| Region | Routes | With permission: cost + wages, turns, lost | For spoils: cost + wages, turns, lost, reputation |
|---|---:|---|---|
| Central & Northern Europe | 1 | £380 + £90, 3, 4% | £304 + £30, 1, 4%, -8 |
| Southern Europe | 1 | £380 + £90, 3, 4% | £304 + £30, 1, 4%, -8 |
| Near East & Anatolia | 2 | £460 + £90, 3, 11% | £368 + £60, 2, 11%, -8 |
| Persia & Central Asia | 3 | £540 + £150, 5, 22% | £432 + £90, 3, 22%, -8 |
| South Asia | 2 | £460 + £90, 3, 22% | £368 + £60, 2, 22%, -8 |
| Southeast Asia | 2 | £460 + £90, 3, 25% | £368 + £60, 2, 25%, -8 |
| East Asia | 3 | £540 + £150, 5, 31% | £432 + £90, 3, 31%, -8 |
| Egypt & North Africa | 2 | £460 + £90, 3, 11% | £368 + £60, 2, 11%, -8 |
| Sub-Saharan Africa | 1 | £380 + £90, 3, 12% | £304 + £30, 1, 12%, -8 |
| Mexico & Central America | 1 | £380 + £90, 3, 12% | £304 + £30, 1, 12%, -8 |
| South America | 2 | £460 + £90, 3, 15% | £368 + £60, 2, 15%, -8 |

**The year.** Only works made by the end of the turn come into play, by their `year_end` (or `year`): at the auction, on expeditions, as gifts and commissions. Wunderkammer's works are all made by 1750, so in its campaign the filter excludes nothing; a dataset that runs into the nineteenth century would bring them in as their years come.

## The market

Each turn `lots` works are offered at auction, drawn from those nobody holds (an event can steer them: `do lot culture=egyptian`). Each has an estimate (its value) and a reserve (`reserve` × the estimate). Every computer museum has a ceiling for it, drawn when the lot is: the estimate × (`interest` + `like` × the tags it likes) × (1 ± `jitter`). Bids are sealed; the highest wins and pays the second-highest bid plus `increment` × the estimate, or the reserve. The page shows who in the room is keen, and the odds a bid would carry it, from the ceilings' spread, not their values. A **sale** brings `share` × the value now (`spoils_share` for a work taken as spoils or contested), costs `rep` reputation, and the work goes to the computer museum that likes it most and can pay, or into private hands. A **loan** brings `fee` × the value each turn for `turns` turns, `rep` reputation, `fame` renown; lenders want `min_reputation`, and at most `slots` works are out. A **commission** costs `cost` and brings, next turn, a work made in the last `window` years; Wunderkammer's data stops at 1750, so after 1780 it stands in with one of the dataset's latest works (made from `latest` on).

## The dealers' fair

A campaign may be founded with the fair (`newCampaign({ ..., fair: true })`; the setup then says `fair = true`, and a campaign without it keeps no trace of it, so its seeds and saves play exactly as before). Each turn then opens, after the events and the lots are drawn, with a draft, the quick game's in the campaign:

- **The market.** The dealers deal every museum at the fair a hand of `hand` works: the curators', and the rivals' too when `rivals` is 1. The works are drawn from those nobody holds and made by the end of the turn (the year filter, as everywhere), each the likelier the more the public at the world's home likes it: its weight is 1 + `taste` × the taste maps' sum for its tags there.
- **Picking.** Every museum takes one work from its hand at once, or nothing (a pass). A curator says where it goes: a place on the plan (hung at once) or the storeroom. The picks are made together when every curator has chosen, in seat order; then the hands pass on (to the left in even turns, to the right in odd ones), for `picks` picks. What nobody takes goes back to the market when the fair closes.
- **Paying.** A work costs its value (fame, the taste at home, the market's prices, as everywhere) × `markup`, less `discount` for each time its hand has been passed on: the leftovers are cheaper. A pick is paid at once, and what the museum cannot pay for it cannot take. The work's provenance says it was bought at the fair, with its price.
- **The rivals** take the work of their hand they like most (by their liked tags, then fame) while they have an empty place, at least `rival_margin` times its price and `rival_reserve` to spare.
- **Meanwhile.** While the fair is on, a museum may only hang what its storeroom holds (free, and the plan its picks are judged on); a pick bound for a place hung meanwhile goes to the storeroom. Then the rest of the turn.

`fairView(st, seat)` gives a museum's hand with each work's price (and whether it can pay), its choice, where its hand goes and comes from, and the picks made so far; `fairPrice(st, work)` the price now. The simulator's strategies pick with `CAMPAIGN_FAIR`: the work of the hand that adds most quality for its price, hung where it adds most, if the museum has room for it (counting what its expeditions and commissions will bring), it adds at least a few points and a few for every £100, and it leaves money to spare; otherwise they pass.

Wunderkammer's fair: hands of 4, three picks, a markup of 1.6 and 15% off for each pass (the third pick at 1.6 × 0.85² ≈ 1.16 × the value), taste 0.5, the rivals drafting with twice the price and £400 to spare. A work there costs about £120 to £400.

<!-- file:fair-balance -->

## Provenance and reputation

Every work in a museum keeps how it came: `founding`, `bought` (at auction, from a dealer, with the price), `commissioned`, `excavated` (with permission), `spoils`, `gift`; whether its return has been asked and refused (`contested`); its renown. The work's card shows it beside its real-world references.

Reputation, from 0 to 100, multiplies visitors; it opens loans and brings gifts and bequests (Wunderkammer's events want 45 and 70). It falls with sales, spoils, unpaid bills, works kept after a request and the debates over them; it rises with loans and returns; below `rep_rest` it mends by `rep_recover` a turn.

## History: events and decisions

Events and decisions are blocks in the family of Lilienstern's `.lil` and OpenColumns' `.col` scripts, in `.cur` files listed in `[campaign] scripts` with the GlassBox ones. An event's card (title, text, and its fictional twin) is in the texts file (`[campaign] texts`).

```text
event egyptian-campaign
    year 1798                    # a dated event: once, in the turn holding its year
    do close north-africa 1      # no expedition goes there or through it
    do risk near-east add 0.1
    do map Movement.egyptomania add 2
    do raise egyptian-campaign   # its card on the timeline
end

event return-request
    scope museum                 # for each museum (world: once a turn)
    group conscience             # only the first of a group fires
    if spoils atLeast 1          # conditions, in order
    chance 0.25                  # drawn only when reached
    do request spoils            # asks for a work back: a question for the museum
    do raise return-request
end

decision return-it
    for request
    label Return it
    do return
    do reputation add 6
    weight 0                     # how the computer chooses: the highest weight
end

decision keep-it
    for request
    label Keep it
    default                      # unanswered, this stands
    do contest
    do reputation add -2
    weight 1
end
```

The statements: `year`, `after <event>` (only once that event has fired: chains keep their order), `scope world|museum`, `group`, `once`, `if <condition>`, `chance p`, `do <effect>`, `label`, `for`, `default`, `weight [quantity] k`, `log`.

Conditions: `<quantity> <cmp> n` (`<cmp>` is `atLeast`, `atMost`, `greater`, `less` or `is`), `map M <cmp> n [at region]`, `closed <region>`, `open <region>`, `fired <event>`, `notFired <event>`, `timeline history|random`, `holds <filter> <cmp> n`, `afford <share>` (the money for that share of the question's works' value), `player`, `rival`, `chance p`.

<!-- campaign-quantities -->

In a long campaign, also: `era`, `grant`, `sponsor`, `goodwill`, `condition`, `digitised`, `open`, `climate`, `shop`, `evacuated`, `crowd`, `looted`, `colonial`, `gaps`, `claimed`, `seized` (below), and filters may name `prov=` words, `flag=` (the data's provenance flags), `claimed` and `looted` (see [The long campaign](long.html)).

Effects: `money|reputation add|set|mul n` (the museum's; at world scope every museum's), `public|prices add|set|mul n`, `map M add|set|mul n [at region] [radius r]`, `risk <region> add n`, `close <region> <turns>`, `open <region>`, `lot <filter>`, `gift <n> <filter>`, `offer <kind> <n> <filter>` (a question `for <kind>` with the works), `request <filter>` (a question `for request` about a work the museum holds), and in decisions `accept [provenance]`, `buy <share> [provenance]`, `return`, `contest`; `raise <card>`; in a long campaign `grant|sponsor|goodwill|condition add|set|mul n`, `ask <kind> <filter>`, `question <kind>`, `loot`, `seize`, `recover`, `bomb`, `evacuate`, `exhibit <boost> <turns>`, `borrow <n> <turns> <filter>`, `project <id>`, and in decisions `lendback <turns>`, `custody` ([The long campaign](long.html)). A filter is words `facet=value|value`, `spoils`, `contested` or `any`. An effect that finds nothing to act on (no work to give, offer or ask for) stops the event there.

**Two timelines.** With `history`, dated events fire at their years. With `random`, the same events' years are dealt among them from the seed, chains (`after`) kept in order, and their cards are told as fiction (each text's `fiction` twin): the same kinds of events in an order nobody can foresee.

Wunderkammer's history (`game/history.cur`): the Grand Tour and chinoiserie (1750), the British Museum founded (1753) and opened (1759), the Seven Years' War (1756) and the Peace of Paris (1763), Herculaneum's antiquities (1757), Winckelmann (1764), the Hermitage (1764), the Uffizi (1769), the Pio-Clementino (1771), Hamilton's vases (1772), the American War (1775), the Belvedere (1781), the Revolution (1789), the Louvre (1793), Bonaparte in Italy (1796) and the spoils offered in the armies' wake (1797), the expedition to Egypt (1798), the Orléans pictures (1798), the Rosetta Stone (1799) and the Capitulation of Alexandria (1801), Lord Elgin's agents (1801), the Peace of Amiens (1802), the Continental System (1806), the Peninsular War (1808) and Vitoria (1813), the restitutions of 1815 and the claims that follow, the Elgin Marbles bought and debated (1816), Belzoni (1817), the Prado (1819), the Venus de Milo (1820), the Greek War of Independence (1821), Champollion (1822), the National Gallery (1824), the Romantic age (1827), the Altes Museum (1830), Delacroix in Morocco (1832), Egypt's antiquities ordinance (1835), the Gothic Revival (1836), the Opium War (1839) and the treaty ports (1842), Nimrud (1845), the revolutions of 1848. Its museum's fortunes (`game/museum.cur`): gifts and bequests, dealers' offers, requests for return, public debates, a guidebook's praise.

## Rivals

`[[campaign.rival]]` tables are computer museums: a home, money, tags they like. They bid at every auction, buy from dealers (`[campaign.rivals] buy`, more often when rich), receive a patron's allowance (`stipend`), hang greedily, build when the next wing costs less than their money over `wing_margin`, and answer events' questions by the decisions' weights.

## The end

At the last turn every museum is assessed: standing = `quality` × quality + `visitors` × the visitors of the whole campaign + `reputation` × reputation + `breadth` × (the cultures + the kinds it holds) + `money` × money (`[campaign.final]`). The museums are ranked; `ranks` names the standing; the texts' `endings` give the epilogue, a line for each part (`rank`, `conduct`, `collection`, `building` in Wunderkammer), the first whose `when` holds (`place`, `reputationAtLeast`, `spoilsAtLeast`, `returnedAtLeast`, `soldAtLeast`, `wingsAtLeast`, `culturesAtLeast`…).

## Measured

`node tools/simulate.mjs <game> --campaign --games 20` plays solo campaigns of each strategy against the computer museums:

| Strategy | Plays |
|---|---|
| `careful` | hangs well, bids up to the estimate when there is room, lends what it cannot hang, sends an expedition with permission now and then where the odds are good, builds when it can fill a wing and pay for it, returns spoils when asked |
| `collector` | keeps two expeditions out with permission; sells what it cannot hang |
| `spoiler` | expeditions for spoils while its reputation holds (30), takes war's spoils, keeps what is asked for until it has to give it back |
| `seller` | bids for the lots that would add most, commissions, sells whatever is not pulling its weight |
| `nowings` | careful, but never builds: what wings are worth |
| `idle` | hangs what it is given; nothing else |

Wunderkammer, 20 campaigns each, the historical timeline:

<!-- file:sim-campaign -->

And the randomised timeline:

<!-- file:sim-campaign-random -->

With the dealers' fair every turn (the historical timeline):

<!-- file:sim-campaign-fair -->

<!-- file:campaign-balance -->

## Defaults

<!-- campaign-defaults -->
