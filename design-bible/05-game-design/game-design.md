# Game design — recovered v0.2

Original design text, preserved with original IDs and statuses. Read [current overrides](current-overrides.md) first. Implementation notes are historical and separated. Section 8 is a proposed gameplay experiment, not a prerequisite for Geometry Lab.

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
