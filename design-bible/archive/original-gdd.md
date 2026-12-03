# The Long Table: Design Context

> A living design document for humans and agents. It records what we decided, what we rejected and why, and what is still open. It is not a traditional GDD. When in doubt, the **Decision Log** is the source of truth and the **Open Questions** list is where work is still needed.

**Working title:** The Long Table
**Status:** Pre-production. The world generator exists. Ready to greybox v1 (section 8).
**Version:** 0.2
**Last updated:** 2026-11-28

---

## How to read this document

- **Status tags** appear on every design point:
  - `DECIDED`: agreed. Build on it.
  - `LEANING`: preferred direction, not locked. Safe to prototype, expect change.
  - `PROPOSED`: suggested in discussion, not yet confirmed by Bharat. Do not treat as final.
  - `OPEN`: unanswered. Do not invent an answer; flag it.
  - `REJECTED`: considered and dropped. The reason is recorded so it is not reintroduced by accident.
- **IDs** (D-01, R-01, Q-01) are stable. Refer to them in commits, tasks and discussions.
- **Agents:** if a task depends on an `OPEN` item, stop and ask instead of choosing. If you change a `DECIDED` item, log the change here. Only build what the current version (section 8) is testing; the rest of this document is direction, not a build list.

---

## 1. The game in one sentence

**An empire took your home by posing as hungry guests at your table. Sail across procedurally generated islands, gather people you can trust, and take the table back.**

**The core decision, repeated every turn:** *Who do I send, and what do I ask of them?* (D-31)

---

## 2. The story (directional, expected to change)

**The custom.** Your people live on an island where everyone eats at one long table. Their oldest law: no one who arrives hungry is turned away. Many cultures share some version of this (the Greek *xenia*, the Sanskrit *atithi devo bhava*, "the guest is god").

**The guests.** Over a storm season, boats of starving strangers arrive. They are welcomed and seated. More come. They take more seats, then the best seats, then the head of the table. They were never refugees. They were the advance party of an empire.

**The fall.** When enough of them sit at the table, the empire's ships arrive. The home island becomes an imperial outpost, and an imperial governor eats at your table.

**The escape.** The founder escapes with a handful of people on a small boat and settles in a hidden cove: the **exile camp**.

**The voyage.** Each run, a founder sails out from the camp. Early islands are small villages. Later islands belong to the empire or answer to it. Along the way the founder takes people in, earns their trust, collects rumors about home, and decides when they are strong enough to strike.

**The return.** The founder may attack home at any point. Home has changed while they were away, and it keeps changing the longer they wait.

**The lineage.** If the founder dies, an heir takes up the cause in the next run. If there is no heir ready to lead, the line ends and the empire keeps the table.

**The ending.** When home is finally retaken, the long table is set again. Survivors take their seats. Every fallen founder has a carved name on a chair.

**Tone:** vengeance first. The empire is the villain. This is not a morally ambiguous story about sympathetic usurpers (see R-07).

**Mythic references (loose, culture-neutral):**
- *The Odyssey*: returning home to find strangers feasting at your table.
- *Ramayana*: crossing the sea to a fortified island with allies gathered in exile.
- *Mahabharata*: exile, return, and the cost of succession.
- *Epic of Sundiata* (Mali): an exiled heir returns to overthrow a usurper king.

---

## 3. Structure: three loops

`DECIDED` (D-12). Depth comes from loops at different time scales, not from heavy management.

| Loop | Time | What the player does | What it is about |
|---|---|---|---|
| **Island** | About 5 to 6 minutes | Lands, reads the island's web of places, sends people to act | Getting what you came for and getting out |
| **Voyage** (one run) | About 1 hour | Chooses islands, recruits, builds trust, gathers rumors, decides when to strike home | Building an army you can trust |
| **Dynasty** (campaign) | Many runs | Succession, marriages, siblings, the exile camp, legends | A family's long vengeance |

Each loop feeds the one above it.

---

## 4. The island, in detail

This is meant to be the most engaging part of the game.

### 4.1 Shape of an island visit

`DECIDED` (D-28, D-29), with proposed details.

1. **The landing.** A short contest for a foothold, won by **war** or by **feast and diplomacy** (or trickery). Fighting stays in the game here.
2. **The island opens.** Winning the landing unlocks the rest of the island: its places, its people and its secrets.
3. **Working the island.** You read the web of places and send people to act on it.
4. **Leaving.** You sail with what you got, or you stay too long and pay for it.

### 4.2 The island is a web of relationships

`DECIDED` (D-30). The island is not a battlefield. It is a set of places (temple, trade post, village, garrison, loot sites) that are connected to each other. Inspecting a place tells you what it is, what it wants and what it is tied to. A single card can affect one place or ripple through several, so implications are multifold and the order of plays matters.

**Worked example:**
- The temple: the priest is revered by the villagers and secretly takes imperial coin.
- The trade post: sells grain to the imperial garrison.
- The village: hungry, loyal to the temple.
- The garrison: five soldiers, fed by the trade post.

Play **"Burn the Granary"**: the garrison goes hungry and leaves early (good); the village goes hungry and blames you (bad); the priest turns them against you (worse).
Play **"Expose the Priest"** first, and the same burned granary makes the village blame the empire instead.

### 4.3 Looking versus learning

`PROPOSED` (D-32). **Looking is free; learning costs.** The surface of every place is always visible. Secrets (like the priest's imperial coin) require a card to uncover (Scout, Ask Around, Bribe). Otherwise inspection has no tension and the best play is always "click everything first." The deepest secrets on an island are often rumors about home (D-17). Pressure comes from time: every card spent learning is a card not spent acting.

### 4.4 Commander, not puppeteer

`DECIDED` (D-27). Cards are orders. People carry them out with their own judgment. The player is a leader, not a puppeteer, which matches the tiny silhouettes seen from far above.
Trust changes how orders are carried out (D-18). Example, "Hold the Ridge":
- Kin hold it to the last.
- Crew hold it until it goes badly.
- A Stranger might run. A spy might quietly leave it open.

Disobedience must be **readable and earned, never random**.

### 4.5 Cards come from people, and phases call different people

`DECIDED` (D-33). Every card belongs to a person. Different phases of an island call for different people: warriors for the landing, then diplomats, traders, priests and so on.
`PROPOSED` details:
- People come ashore in **waves** from the boat: landing, then foothold, then working the island.
- **Who you send ashore, and in what order, is the strategy.** A priest sent in with the warriors might die on the beach. Landing with envoys instead of warriors chooses the feast path before the first card is played.
- People who die take their cards with them.
- A **small landing party with limited spots** makes every pick count (D-34).
- **How you land shapes the island you inherit** (D-35):

| How you land | What opens up | What closes |
|---|---|---|
| By war | Garrison broken, loot yours, trade post cheap | Villagers fear you, temple bars its doors, recruits scarce |
| By feast | Villagers trust you, temple talks, recruits come easily | Soldiers still on the island, lying low |
| By trickery | Secrets already uncovered | Everyone wary once they realize |

- Not every landing needs a fight: fishing villages may simply greet you, and imperial islands may force war. The run naturally grows more violent as you near home.

**Starting roles** (`PROPOSED`, small enough to greybox):

| Role | Phase | What their cards do |
|---|---|---|
| Warrior | Landing | Fight, hold, push |
| Envoy | Landing or foothold | Parley, feast, calm |
| Scout | Foothold | Reveal, uncover secrets |
| Trader | Working | Buy, sell, bribe |
| Priest | Working | Sway villages, bless, expose |

### 4.6 How a turn looks and feels

**Interaction** `DECIDED` (D-36): when you pick up a card, the valid tiles or places highlight. When you play it, something visibly changes on the island.

**Presentation** `LEANING` (D-37): **plan like a board game, resolve like a diorama.**
- Choosing is symbolic and crisp (highlights, clear targets).
- Resolving is literal: tiny silhouettes act it out in two or three seconds (walking to the ridge, felling trees, rowing out).
- After resolving, the island's state is readable at a glance again.
- The commander model needs the literal part: a Stranger fleeing should be *seen*, or it feels like a dice roll. At this scale "people acting" is mostly dots moving along paths, so it greyboxes cheaply.

**Turn timing** `OPEN` (Q-16), leaning toward plan-then-watch:

| Approach | How it works | Feels like | Risk | Reference |
|---|---|---|---|---|
| Immediate | Each card resolves when played | A puzzle | Less drama | Into the Breach, Slay the Spire |
| Plan, then watch (WeGo) | All orders queued, then everything plays out together | Being a commander | Harder to read what went wrong | Frozen Synapse |
| Initiative | Secret picks, speed numbers decide order | A race | One more number to learn | Gloomhaven |

v1 uses **immediate** because it is cheapest to build and debug (section 8). Switching later is a contained change.

---

## 5. Decision log

### Platform and presentation

**D-01 Fill the browser window** `DECIDED`
UI lives inside the game world rather than a boxed canvas.

**D-02 Tiny scale, read from above** `DECIDED`
Tiny silhouettes with an indicator above them. Towns read as "a town" from a high view. Muted, atmospheric pixel art.
*Why:* the interest is in systems and interaction, not character detail.

**D-03 Procedural islands from Island Lab** `DECIDED`
Realistic shapes with beaches, mountains, cliffs and waves. Every island in every run is different.

### Core interaction

**D-04 Turn-based cards, not point-and-click** `DECIDED`
*Why:* on a small screen a realistic island reads as one large chunk, and point-and-click walking gave the player little to do. Cards turn the island into a board. *Replaces:* R-01.

**D-05 Cards are generated from the situation** `DECIDED`. How exactly: `OPEN` (Q-08).

**D-06 Fair, readable outcomes** `DECIDED`
Every card's result depends on the current board state, multiple outcomes are possible, and both sides have a real chance to win. Whether enemy intent is shown: `OPEN` (Q-05).

**D-07 Cards cover every kind of advantage** `DECIDED`
In war you use every advantage you have (the Dutch flooding their own land at Leiden in 1574, Hannibal's fog ambush at Lake Trasimene, the Russian winter of 1812). Card families: **People** (units, specialists), **Ground** (shaping or using terrain), **Ruse** (deception, information), **Supply** (food, morale, time). No card wins alone; combinations and terrain create the advantage.
*Updated in v0.2:* every card now comes from a person (D-33), but the families still describe what cards *do*. A warrior can hold a ridge (Ground), a scout can plant a false camp (Ruse).

**D-08 Fighting is one option among several** `DECIDED`
Fighting stays in the game, mainly in the landing (D-28). Islands can also be won by feast and diplomacy, trade, trickery, or slipping away. Undertale is a reference point.

### The island

**D-09 You land because the boat needs something** `PROPOSED`
Fresh water, wood, food, people, knowledge. Geography sets the difficulty: a spring on a cliff plateau is a long climb but easy to defend.

**D-10 Terrain shapes the cards** `PROPOSED`
Where a card is played changes what it does; what you hold changes what you draw; the island may take its own turn (tide, fog, storms).

**D-11 Islands have ties to home** `OPEN` (Q-03)
Proposed: cutting a tie weakens home, giving a second way to win the race.

**D-27 Commander, not puppeteer** `DECIDED`. See 4.4.

**D-28 Two-phase island: landing, then the island opens** `DECIDED`. See 4.1.
*Why:* Bharat wants fighting in the game and wants the island's full set of options as the reward for winning a foothold.

**D-29 Landing by war or by feast** `DECIDED`. Trickery `PROPOSED` as a third path.

**D-30 The island is a web of relationships** `DECIDED`. See 4.2.
*Why:* a fight alone does not need an island. The places and their connections make the island matter.

**D-32 Looking is free, learning costs** `PROPOSED`. See 4.3.

**D-33 Cards come from people; phases call different people** `DECIDED`. See 4.5.

**D-34 Small landing party with limited spots** `PROPOSED`.

**D-35 How you land shapes the island you inherit** `PROPOSED`. See 4.5.

**D-36 Picking up a card highlights valid targets; playing it visibly changes the island** `DECIDED`.

**D-37 Plan symbolic, resolve literal** `LEANING`. See 4.6.

### The run

**D-12 Three loops** `DECIDED`. See section 3.

**D-13 One run is about an hour** `DECIDED`. Implies roughly 5 to 6 minutes per island, so the landing should be short (3 to 4 turns).

**D-14 Escalating islands** `DECIDED`. Village islands first, empire islands later. Count: `OPEN` (Q-07).

**D-15 Home can be attacked at any time** `DECIDED`
*Why:* avoids static goals; "am I ready yet?" becomes the tension of every run.
*Risk:* rushing early must feel possible but desperate, never optimal.

**D-16 Home grows while you are away** `DECIDED`
Proposed: fortification changes the home island's terrain, the garrison grows, your old villagers gradually start serving the empire, and undiscovered spies report your deck.

**D-17 Home is hidden; knowledge comes from rumors** `DECIDED`
Rumors are found by engaging with islands, lost if you skip, and imperfect.
*Why:* surprise. Visible home state was rejected (R-08).
Proposed: deeper means better; rumors are wrong for explainable reasons (stale, unreliable source, planted); Kin rumors are more reliable; arrival reveals the truth.
Representation: `OPEN` (Q-01).

### People and trust

**D-18 Trust levels: Stranger, Crew, Kin** `DECIDED`
Some recruits are secretly tied to the empire. Trust is built over the voyage and tested at the end, and changes how orders are carried out (D-27).
Proposed: higher trust unlocks stronger cards; trust grows through shared hardship; spies can be cast out or turned; misjudged people betray at the worst moment. Visibility: `OPEN` (Q-04).

**D-19 Won islands become allies, not provinces** `LEANING`
One thing sent per stage, can be retaken. *Why:* full empire management rejected (R-09).

### Dynasty and death

**D-20 Generational succession** `DECIDED`
Proposed: the exile camp, legends that grant small starting advantages, an empire that adapts, heirs from your Kin.

**D-21 Marriages and siblings, lightly** `DECIDED`
Between runs only. Proposed: marriage as an island alliance choice; children need a run or two to be ready; heirs need to be of age and trusted; passed-over siblings may leave or be tempted.

**D-22 End conditions** `DECIDED`

| Outcome | Condition | Result |
|---|---|---|
| Victory | Home is retaken | The long table is set, with every fallen founder honored |
| Setback | The founder dies and an heir is ready | The next run begins with the heir |
| Defeat | The founder dies with no heir ready | The line ends and the empire keeps the table |

### Design principles and production

**D-31 Depth over complexity** `LEANING`
Complex means many rules; deep means few rules that interact in many ways. Every system must feed the core decision, *who do I send and what do I ask of them*, or wait for a later version. Keep numbers small so each step matters (Into the Breach's guiding idea).
*Why:* the island alone had grown a landing, a web, waves, five roles, trust, secrets and a tide before any of it was tested.

**D-23 Data-driven design** `DECIDED`
Rules live in code; values live in CSV or spreadsheets. Tables start tiny and grow only when playtesting asks for a new column.

**D-24 Greybox before art** `DECIDED`
If a stranger cannot enjoy 20 minutes with grey boxes, art will not save it.

**D-25 Start small and add layers** `DECIDED`. See the build plan, section 8.

**D-26 Built with agents** `DECIDED`. Currently Scout.

---

## 6. Rejected options and why

| ID | Rejected | Why |
|---|---|---|
| R-01 | Point-and-click control like Age of Empires | The island reads as one chunk on screen; walking gave little to do |
| R-02 | Cards are only people, with a static environment | Too narrow. Cards now come from people (D-33) but act on the environment and cover every advantage (D-07) |
| R-03 | Environment-only systems as the core (flow cards, ecology chains, double-edged terrain, island moods, playing the generator) | Not interesting enough alone |
| R-04 | Conquest, searching or gathering as the lead motive | Fleeing gives a humble-to-strong arc; vengeance became its core |
| R-05 | A flood as the reason for leaving | You cannot take home back from the weather |
| R-06 | Other usurpers: a brother, a rigged wager, a sorcerer-king, sea raiders, your own people | "The guests who stayed" ties the villain to the table and makes recruiting risky |
| R-07 | A sympathetic usurper and a mercy-focused ending | Bharat wants vengeance as the main story |
| R-08 | Visible home state, lookout towers, fortification meters | Weak and traditional. Surprise and imperfect rumors are more interesting |
| R-09 | Full empire management, 4X style | Scope creep. Depth comes from the three loops |
| R-10 | Voyage to a new home as the ending | Superseded by exile and return |
| R-11 | Puppeteer control (moving each person tile by tile) | The player is a leader. Commander control lets trust shape every order |
| R-12 | World-shaper only (cards act on land, people fully autonomous, like Loop Hero) | Loses the link between people, orders and trust |
| R-13 | Purely symbolic island changes (icons flip, nothing moves) | Disobedience would feel like a dice roll. People need to be seen acting |
| R-14 | Water-and-tide as the first greybox | Superseded by the v1 spec, which tests the core decision directly |

---

## 7. Open questions

| ID | Question | Notes |
|---|---|---|
| Q-01 | How are rumors represented? | Cards, a journal, or a skill tree. Deferred |
| Q-02 | What does a single island turn look like? | **Partly answered** in section 4. Remaining: what the island and enemies do on their turn, and how an island ends |
| Q-03 | How do island ties to home work? | Does cutting them weaken home? |
| Q-04 | Can the player see trust and loyalty? | Hidden until it matters, or partly visible? |
| Q-05 | Is enemy intent shown in advance? | Into the Breach shows every enemy move |
| Q-06 | Who are the enemies on an island? | Soldiers, rival boats, hostile villagers, the island itself? |
| Q-07 | How many islands per run, and what does the route map look like? | Ten was an early number. Branching like Slay the Spire? |
| Q-08 | How are cards generated? | Now partly answered: cards come from people. Remaining: how many cards per person, how terrain modifies them, deck and hand size |
| Q-09 | How do food and boat capacity work? | Limited seats; the table is always hungry |
| Q-10 | What exactly carries between runs? | Camp, legends, heirs, empire adaptation |
| Q-11 | Who is the founder? | Identity, names and culture |
| Q-12 | Who is the antagonist? | The governor at the table, or an emperor further away? |
| Q-13 | Do characters act as AI agents? | Revived by the commander model (D-27): people interpret orders. A simple rule-based decision model is likely enough |
| Q-14 | Commercial product or personal body of work? | Affects scope |
| Q-15 | What is the engine or stack? | Confirm the runtime for the card layer |
| Q-16 | Turn timing: immediate, plan-then-watch, or initiative? | Leaning plan-then-watch. v1 uses immediate |
| Q-17 | Does everyone on the boat land, or only a landing party? | Proposed: a small party with limited spots (D-34) |
| Q-18 | Does the landing use the same deck as the island phase? | Partly answered by D-33: the same people, but different people suit each phase |

---

## 8. Build plan

`LEANING` (D-25, D-31). Build in layers. Add the next layer only when the current one is fun. The design doc can hold every idea; code should only hold what the current version is testing.

| Version | Adds | The question it answers |
|---|---|---|
| **v1** | One island, three places, three people, six turns | Is choosing who to send, and what to ask of them, interesting? |
| v2 | The landing fight | Does a foothold phase make the island better? |
| v3 | Trust and spies | Does doubt make choices sharper? |
| v4 | Several islands, the voyage map, rumors | Does a run hold together? |
| v5 | Home growing, the dynasty | Does it hold across runs? |

### v1 spec `PROPOSED`

**Goal of the prototype:** test the core decision on a single island.

- **Board.** One island from Island Lab, simplified to a grid, with three places: a village, a temple and a trade post.
- **People.** Three people on the boat: a warrior, an envoy and a trader. Two cards each.
- **Each turn.**
  1. Look freely at any place (what it is, what it wants, what it is tied to).
  2. Pick a card; valid places highlight.
  3. Send one person to one place with that card. Their dot walks there and the result happens immediately.
  4. The island responds: connected places react.
- **The web.** Each place has a want and a link to one other place. Example: the priest is tied to the village; the trade post supplies the patrol.
- **Goal.** Leave with food for the voyage and one new recruit before an imperial patrol arrives on turn 6.
- **Lose.** The patrol arrives and you have not left, or you leave without food.
- **Timing.** Immediate resolution.
- **Art.** None. Colored tiles, labeled dots, text cards.
- **Data.** All cards, places and links live in CSV files.

**Out of scope for v1:** the landing fight, trust and spies, rumors, multiple islands, the voyage, home, the dynasty.

**Success test:** replay the same island and try a different order. If you catch yourself thinking "what if I send the envoy to the temple first," the core works.

### Gameplay board

The fixed board at `#/gameplay` gives the prototype a repeatable starting island: a 14 × 16 grid of point-up hexes, three separate beaches, two small rises, and a south cove. All tiles share the sea-level base at 0. Beach tops sit at 0.25, below grass at 0.5; mountain tops sit at 1. Dark stepped terrain edges, shoreline marks, and sparse flat-color details are visual only and do not change navigation. This route hides the held-preview controls; reloading resets the camera and trial.

The landing trial starts at the configured boat spawn tile (`6,17`), four hexes offshore. Three blue Warriors aboard use Character Lab’s formation and staggered idle and share one **Warriors** card. Picking it up highlights beach-adjacent water. Routes follow shared edge midpoints and keep a water hex between the boat and shore where possible. Small grid-aligned hexagons mark the route endpoints.

The Warriors card stays selected while sailing. Clicking outside lowers the card without interrupting the trip, and arrival always selects it again. Click an eligible beach to land or another water approach to sail again. Hover brightens the target; center and route markers use the tile's base terrain color. Capacity still applies but is not printed on the tiles.

Landing places all three Warriors on the beach as one unit, using the same staggered idle loops as aboard. The remaining cards pivot outward in place as the spent card moves to hover height and fades. At the end of the fade, they ease together over 320 ms, straightening the center card and tilting the sides evenly as they slide. Reduced motion skips the hand animations. There are no Done or Reset buttons. Reloading restores the configured spawn, crew, and four-card hand. Spawn tiles and landing rules are configured in [deploy-rules.json](../../browser/src/gameplay/deploy-rules.json).

**Later, not yet decided:** Walking distance should matter in v1. A faraway order might take an extra turn to arrive, so going around the mountains should make a difference. Hexes expose terrain, height, and neighbors; the board can measure routes without setting movement rules or turn costs yet.

The landing preview draws a terrain-colored line from the midpoint of the beach edge shared with the boat's water tile to the beach center. The line stays on the tile's top face.

Gameplay and Character Lab share the terrain renderer, terrain props, rock art, and joined shoreline foam. Gameplay supplies eligible and hovered states to the shared tile renderer and keeps route lines and target eligibility separate.

Gameplay and Character Lab share the terrain renderer and named art variants. Gameplay concentrates grass details into mushroom-free brush at forest edges and stands of tall grass, with sparse tufts and open clearings between them. Grass placements rotate deterministically per hex instead of repeating in rows. Gameplay alternates mountain clusters and mixes bare sand, pebbles, and dune tufts along the beaches. Beach decorations sit on the grass-facing side so the landing edge stays clear. Water hexes touching land form a band of shallows; all other water is deep. These are visual depth bands, not navigation rules. The renderer owns the normal, eligible, and hovered styles and the center marker; Gameplay owns target eligibility and route overlays.

The world camera frames the island, boat, eligible tiles, and the water hexes traversed by all available routes. Hovering reveals a route without reframing. Trips of more than six hex steps ease out at departure and reframe toward the next choices at docking. Trips of six steps or fewer hold their framing unless needed to prevent clipping. The screen-space hand stays independent, wheel and pinch zoom remain disabled, and reduced motion skips camera easing.

Camera bounds constrain the destination frame, not the live view. Each adjustment eases from the current pan and zoom, so a change in eligible routes at docking cannot snap the camera to the new bounds.

 Committing to a sail computes the destination's landing and sailing choices immediately, but the camera holds its framing during the trip. Once the boat docks, it eases pan and zoom together toward the arrival frame. Hover only changes the route preview. The screen-space hand uses its own layout and animation; the camera reserves a stable viewport margin for it. Wheel and pinch zoom stay disabled, and reduced motion skips camera easing.

Hovering a card reveals more of its face while keeping its bottom at the viewport edge, and the other cards ease inward slightly. Selecting the Warriors card lifts it clear of the edge, scales it up by 5%, and tightens the remaining fan further. The cards ease back as hover or selection ends, but the last hovered or clicked card stays in front without changing its slot.

While sailing, the Warriors card lowers to the hover height at normal scale, independent of the pointer. The shared character-card component renders traveling cards in grayscale and keeps their idle portrait animation running even while input is disabled, unless reduced motion is enabled. At docking, the card returns to full color and lifts back into the selected pose.

The stationary rowboat uses Character Lab's shared bob and rock, including after the Pawns disembark. Reduced motion keeps the hull still.

Three guard posts sit on grass hexes just inland from the beaches: `5,12` at the south cove, `2,7` at the west beach, and `11,7` at the east beach. Each post has three red Warriors from the shared CC0 Character Lab art. Their idle loops are staggered within and across posts; reduced motion uses the first idle frame. The posts are visual only and do not change movement, landing eligibility, or combat.

Placed units and props with an authored front default to facing the island's invisible north-to-south centerline, halfway between its western and eastern land edges. Each placement aims at the nearest point on that line; the camera determines whether a left/right sprite is mirrored. Guard posts and landed Warriors use the same rule, with one facing per occupied hex. On the line or when viewed edge-on, sprites keep their authored pose. The rowboat keeps its course-based facing, and terrain decorations without a front keep their existing art direction.

Grass hexes use reusable placement recipes built from existing CC0 art. The pasture (`4,7`) has a villager and three sheep shown at 1.5 times their original display scale. The homestead (`8,7`) has one villager and a hut. Woodlots (`7,3` and `2,12`) each have two villagers chopping beside two pines. Stone watchtowers (`3,6` and `11,9`) each have one idle red Archer anchored to the rooftop deck. Directional art uses the island centerline rule. These are visual scenes only: no resource production, population, movement, or combat rules change.

The tile catalog separates ground, places, and occupants. A place defines named slots; an occupant is a group or resource with `kind`, `faction`, `count`, `mood`, `tags`, and `links`. Places carry the same fields, with `kind: place`. Factions are yours, empire, villagers, and neutral; moods are hostile, wary, friendly, and neutral. These values are descriptive, not gameplay behavior, and links are empty. Click an island tile, placed occupant, or the rowboat to inspect it when not targeting a sail or landing. Character Lab can swap occupants without changing the saved island. There is no random placement.

## Character Lab

**Gameplay tiles → Trees** is a separate tile-art family with Lone pine, Pine pair, and a denser five-tree Pine grove. The taller pines reuse Tiny Swords art on the normal grassy hex base. **Show Pawn for scale** compares them against the Pawn at its Gameplay board scale, using the same view across all three variants. Gameplay uses these recipes in two inland forests with denser centers, lighter edges, and a few scattered lone pines. The authored placements change art only, not the underlying grass hexes or movement rules.

Pine sway uses the same 1.2-second loop as the joined shoreline. Phase offsets are fixed by tile position and tree slot, so the forest does not sway in unison or reshuffle as the camera turns.

Trees and ground foliage keep their original Tiny Swords colors. Grass and tree hexes share the same green palette sampled from the pack's flat grass tile sheet. Land variants make small brightness shifts within their terrain palette; forest variants are darker than all grass variants, with dense groves the darkest. Beaches keep their sand palette and sand-tinted pebbles. Water has two surface colors only: Deep water and Shallows. Rocky shallows adds an animated rock without adding another water color.

**Gameplay tiles → Mountain** shows three selectable arrangements below the main preview: **Large boulder**, **Uneven pair**, and **Mixed cluster**. The static Tiny Swords CC0 rock sprites take their color from the mountain top, retaining lighter and darker shades for depth. **Small island** uses the same arrangements on adjoining mountain hexes while preserving the coast layout. **Mountain rocks** toggles the layer. This study does not change the Gameplay board.

**Grassy land**, **Sand beach**, and **Water** also have selectable variants. Grass ranges from low tufts to brush to tall grass, with no trees in any tile variant. Beaches range from clear sand to sand-tinted pebbles or dune tufts along the inland side. Water ranges from open water to foam on a shared beach edge or an animated water rock. Small island mixes the same props but leaves the landing approaches open. The old colored marks were removed from the shared hex renderer, including Gameplay. Tile art and shoreline joins can be reused through `components/terrain-tile` without mounting the Lab.

The separate `#/character-lab` demo is for comparing and assembling art, not for issuing gameplay orders. Its character source is Pixel Frog's [Tiny Swords](https://pixelfrog-assets.itch.io/tiny-swords), the separately listed `TS_old version_CC0 Licensed` (Update 010, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)). The runtime uses cropped frames and timing from the [mirrored Update 010 Aseprite sources](https://github.com/elliott005/TinySwords/tree/main/assets/Tiny%20Swords%20%28Update%20010%29). The newer Free Pack and paid expansions are not included. Choose an asset in the top lineup and a clip below the preview. The **Appearance** panel sets one palette for all previews and offers part colors where supported. Playback controls stay with the preview. Settings reset on reload. Once an asset is approved, the lab and Gameplay should load it from a shared component, not from the lab UI.

The sidebar **Category** switches between Characters, Gameplay tiles, and the rest of the official CC0 pack. Other categories reuse the Character Lab layout: one lineup slot per asset family, a large selected preview, and a strip of clips or states where available. Colors and icon states switch in place from **Appearance**, not in the lineup. Animated clips play together with the bottom playback controls; static sheets offer fit and native scales. **Character parts** holds loose archer components and the alternate Barrel sheet, separate from the assembled characters. **Gameplay tiles** shows the board's water, sand beach, grassy land, and mountain hexes separately from the Tiny Swords terrain art. The Lab is a consumer of the shared rendering components, not a dependency for other demos. See [component import examples](../../browser/README.md#reuse-character-lab-assets). Only the CC0 archive is bundled. To verify the generated assets against the official archive, run `python3 browser/scripts/pack-tiny-swords-library.py --check` from the repo root (requires Pillow).

The **Rowboat** movement preview uses the eight supplied `Boat 2` views, one drawing per heading. The white backgrounds are removed. The atlas keeps eight 160 × 128 cells in two rows of four, clockwise from North, with every view registered to the same hull anchor at (80, 70) pixels. No views are mirrored or skewed from another angle. The lab and Gameplay use the same hull artwork and per-view sizing. No rowing frames are included.

The Lab's **Small island** preview layers foam below terrain on edges with water neighbors. The **Join foam corners** experiment reshapes a crop from the square Tiny Swords foam at outward points and meets the two strips along a shared seam at inward notches. Joined waves play by default with a shared 1.2-second loop and a wider, brighter crest, taking the shoreline readability in [Pixel Frog's water clip](https://x.com/PixelFrogStudio/status/2041542961867940298) as a reference. **Pause waves** can hold a frame for inspection; it starts on when the system requests reduced motion. Turn off joined corners to compare the original separate strips, where **Stagger waves** offsets their starting frames as described by [Pixel Frog's Tilemap Guide](https://pixelfrog-assets.itch.io/tiny-swords/devlog/1138989/tilemap-guide).

The lab's passenger comparison aligns each drawing on the midpoint of its usable deck and applies one uniform scale per view from the measured bow-to-stern length, allowing for foreshortening. Passengers are intentionally oversized for readability in this representative preview, not to establish a Gameplay scale. The base passenger sprite scale is 1.08, a 50% increase from 0.72 with the same per-character proportions. The default crew is three Pawns. In **Appearance**, choose a character or **Empty** at the bow and at each stern seat. **Show passengers** hides or restores the crew without clearing the choices. Each passenger plays an individually phased idle. The **Idle** clip keeps the boat in place with a slight bob; the eight directional clips retain their glide. Neither the downloadable hull atlas nor the Gameplay crew changes.

The Rowboat preview has no water effects in idle or moving clips. The hull-foam and wake experiment was removed; idle bob, rock, and directional glide remain.

**Card templates** previews a shared white pixel frame and a flat navy face (`#171C2D`), sampled from the Pawn outline. Both variants use the same aligned, unfilled title area with linework. The lab's illustrative Sail card and Gameplay's character card use the same frame. Person portraits use more of the card face without changing the frame or title layout. The Lab previews the chosen clip on hover. In Gameplay, the card loops idle while hovered or selected, including when the pointer leaves a selected card. Otherwise, or with reduced motion, the portrait shows the first frame of its clip.

---

## 9. References

### Games

| Game | What we take from it |
|---|---|
| Bad North | Procedural islands, terrain as strategy, positioning over control, permadeath |
| Below | Atmosphere, a tiny figure in a large hostile world |
| Into the Breach | Readable outcomes, small numbers, enemy intent, choosing when to face the final battle |
| Frozen Synapse | Plan-then-watch (WeGo) turns |
| Gloomhaven | Card-driven initiative order |
| Slay the Spire | Deck as identity, branching route map, three-act structure |
| Loop Hero | Placing cards onto the world |
| Massive Chalice | Generations, bloodlines, heroes who age |
| Darkest Dungeon | People who break, a hub between runs |
| Crusader Kings | The game ends when your dynasty has no one left |
| Reigns | Diplomacy as a balancing act |
| Kingdom Two Crowns | Tiny silhouettes that carry emotion |
| The Banner Saga | Caravan, food, morale, hard choices about who joins |
| Undertale | Winning without fighting |
| Cult of the Lamb | Gathering followers as a core loop |
| Watabou | Procedural generation style |

### Videos

- Immediate resolution: [https://www.youtube.com/watch?v=s_I07Iq_2XM](https://www.youtube.com/watch?v=s_I07Iq_2XM), [https://www.youtube.com/watch?v=uHEAaQd0C98](https://www.youtube.com/watch?v=uHEAaQd0C98)
- Plan, then watch: [https://www.youtube.com/watch?v=G2QcETzu2rk](https://www.youtube.com/watch?v=G2QcETzu2rk), [https://www.youtube.com/watch?v=lIQifwjPhzQ](https://www.youtube.com/watch?v=lIQifwjPhzQ)
- Initiative: [https://www.youtube.com/watch?v=sCpQqrCiTDs](https://www.youtube.com/watch?v=sCpQqrCiTDs) (initiative from about minute 9)
- Timing in general: [https://www.youtube.com/watch?v=1ythOI5yEqw](https://www.youtube.com/watch?v=1ythOI5yEqw)

---

## 10. Glossary

- **Founder:** the leader of the current run.
- **Heir:** the next founder, from the founder's family.
- **Exile camp:** the hidden cove where runs begin and survivors return.
- **Home:** the stolen home island and the final battle.
- **The table:** the long table on the home island. The goal, the symbol, and the ending.
- **Stranger / Crew / Kin:** trust levels for recruits.
- **Rumor:** imperfect information about home, found on islands.
- **Tie:** a connection between an island and home.
- **Place:** a point of interest on an island (temple, trade post, village, garrison).
- **Web:** the connections between places on an island.
- **Landing:** the first phase of an island, won by war, feast or trickery.
- **Landing party:** the people sent ashore for the landing.
- **Island Lab:** the island generator.

---

## Changelog

- **v0.2 (2026-11-28):** Added the island design (section 4): commander model, two-phase island, the web of places, looking versus learning, cards from people, waves and roles, presentation and turn timing. Added D-27 to D-37, R-11 to R-14, Q-16 to Q-18. Added the build plan and v1 spec (section 8), replacing the water-and-tide greybox. Added videos.
- **v0.1 (2026-11-28):** Story, three loops, people and trust, rumors, home, dynasty, end conditions.
