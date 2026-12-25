# IMPROVE.md — Olundar improvement loop

## The game
Olundar is a browser turn-based strategy game (plain JS, a three.js war table, no build step).
The player leads a Roman-style city against the Deadwalkers, an undead empire.
They scout through fog, build an economy, raise legions, and deal with three
living factions. To win they kill Vorgath the Hollow Crown, then break the
Bone Portal. It's for strategy players on desktop and older phones (PWA).

**Core loop:** order each unit (move, then strike), build and train, then End Turn.
The Deadwalkers then march, raid, and spread blight. Barrow raids start around
turn 5 on Standard. A Standard win takes about 45–65 turns.

**Run it:** `npm ci && npm start`, then open http://localhost:4173.
**Gate:** `npm run quality:check`, under a minute and 87 checks. It must pass before any commit.
**Evaluator:** `node eval/run.mjs` plays tuning seeds and prints the scorecard.
Add `--quick` for the 5 scorecard pairs (~50 s at n=10), `--set hold` for held-out seeds,
`--n 20` for more seeds, and `--trials court,raiders,coffers` to measure open Trials.
`node eval/ui.mjs` plays the menus, phone layouts, undo, and Trials in a real browser.
`node eval/trace.mjs <bot> <difficulty> <seed> [every]` prints one game turn by turn.

### Evaluator design
- The bots act only through the same rule calls the UI uses: moveUnit, attackUnit,
  attackBuilding, startTraining, startConstruction, issueSunEdict (under `coffers` trial), and endTurn.
  - `idle` never acts. It measures how long neglect survives.
  - `novice` trains at random, charges the nearest visible foe, takes the first
    strike it finds, never retreats, and forgets a third of its units each turn.
  - `guided` presses the War Plan's button until it has nothing more to say, and
    strikes what the plan names. It fights like the novice in every other way, so
    it measures whether the advice alone can win a war. (Until Round 11 it only
    followed the council's building advice.)
  - `skilled` follows a build order and expands toward ore with outposts. It
    focus-fires using forecasts (archers first, no fatal counterblows), pulls the
    wounded home, holds until it has 9 healthy troops after turn 20, then marches
    on Vorgath and then the portal (pacing cohesion against its 9-unit vanguard).
- Every run is seeded and the evaluator is deterministic (verified in Rounds 5–6).
  Tuning seeds are `tune-0..N`. Held-out seeds `hold-0..N` are never tuned against.
- Seed-set noise: with 20 seeds, win rates move up to ±10 percentage points
  between the tune and hold sets. Treat a smaller difference as noise.

## Constraints (never break)
- Saved games and slots: `deserializeState` must keep loading old saves. Don't
  change the save version without a migration.
- Controls: click to select, move, and strike (first touch tap previews a strike,
  second tap strikes; mouse stays single-click; tapping visible out-of-reach foes
  or revealed enemy buildings inspects them; two-finger touch pinch zooms). `N`
  selects the next unit. `E` ends the turn (press twice when units are idle). `T`
  toggles the enemy danger zone. `?` opens the War Table Guide & Audio Mixer.
  `Ctrl/Cmd+Z` undoes, and `Ctrl/Cmd+S` saves. `Shift+E` ends the turn at once,
  `G` stands sentry, `X` explores, a click on known far ground starts a march,
  and `Shift`+click sends the army.
- Platform: no build step, and runs from GitHub Pages. Keep it light on old
  phones. Bump the `sw.js` cache name whenever shipped files change.
- Identity: Roman-period war table, a bright 3D table in a walnut and bronze frame, and the
  "kill Vorgath, then break the portal" arc. Weekly challenge seeds share map
  generation, so changing map generation changes challenge maps.
- Don't publish, deploy, or add monetization.

## Scorecard (Standard unless noted; n=20 per cell; tune / held-out seeds; Trials OFF)
| Check | Target | Baseline 647a926 | Round 8 end | Round 9 end (UI/audio/board round; rules unchanged) | Round 10 end | Round 11 end | Round 12 end | Round 13 end |
|---|---|---|---|---|---|---|---|---|
| Skill gap: skilled − novice win rate | ≥ 50 pp | 90 / 90 pp | 95 / 90 pp ✅ | 95 / 90 pp ✅ (`n=20`; `90%` verified `--quick --n 10`) | 100 / 100 pp ✅ | 95 / 95 pp ✅ | 95 / 95 pp ✅ | 100 / 95 pp ✅ |
| Fairness: skilled loss rate, Chronicle | ≤ 10% | 0 / 0% | 0 / 0% ✅ | 0 / 0% ✅ | 0 / 0% ✅ | 0 / 0% ✅ | 0 / 0% ✅ | – / 0% ✅ |
| Fairness: skilled loss rate, Standard | ≤ 10% | 5 / 10% | 5 / 10% ✅ | 5 / 10% ✅ | 0 / 0% ✅ | 5 / 5% ✅ | 5 / 5% ✅ | 0 / 0% ✅ |
| Challenge: skilled win rate, Hollow Crown | 30–85% | 90 / 95% | 95 / 95% ❌ | 95 / 95% ❌ (see Trial `court`) | **70 / 65% ✅** | 75 / 75% ✅ | 75 / 75% ✅ | 80 / 75% ✅ |
| Pacing: first strike (novice), median turn | ≤ 8 | 6 / 6 | 6 / 6 ✅ | 6 / 6 ✅ | 6 / 6 ✅ | 6 / 6 ✅ | 6 / 6 ✅ | – / 5 ✅ |
| Pacing: skilled win turn, median | 50–110; 40–80 from Round 13 | 85 / 83 | 67 / 64 ✅ | 67 / 64 ✅ | 64 / 62 ✅ | 70 / 71 ✅ | 70 / 71 ✅ | **51 / 51 ✅** (new target 40–80) |
| Tension: skilled wins with a close call | 15–60% | 11 / 0% | 5 / 0% ❌ | 5 / 0% ❌ (see Trial `raiders`) | 0 / 0% ❌ | **32 / 32% ✅** | 32 / 32% ✅ | 0 / 0% ❌ |
| Readability: strikes from unseen attackers | ≤ 35% | 13 / 11% | 11 / 12% ✅ | 11 / 12% ✅ | 12 / 13% ✅ | 15 / 13% ✅ | 15 / 13% ✅ | 20 / 21% ✅ |
| Advice works: guided novice has a mine by turn 30 | ≥ 80% | 0 / 0% | 95 / 95% ✅ | 95 / 95% ✅ | 95 / 90% ✅ | 100 / 80% ✅ | 85% ✅ / 70% ❌ | not re-measured |
| Advice wins wars: guided novice win rate | ≥ 25% | – | – | – | – | – | 90 / 75% ✅ | 75 / 70% ✅ |
| Advice is safe: guided novice loss rate | ≤ 20% | – | – | – | – | – | 5 / 10% ✅ | 10 / 10% ✅ |
| Responsiveness: worst End Turn in Node | ≤ 60 ms | 1409 / 3406 ms | 43.0 / 38.4 ms ✅ | 43.0 / 38.4 ms ✅ (`56.7 ms` solo `--quick --n 10`) | 22.7 / 21.6 ms ✅ | 34.8 / 40.7 ms ✅ | 48.2 / 44.5 ms ✅ (now counts standing orders; two runs at once) | 46 / 85 ms ❌ for clumsy long wars with four runs at once; skilled 32 / 23 ms ✅ |
| Desktop 1280px & phone layout + touch/autosave/goals/guide/mixer/Locate/Trials UI (Chromium suites + `quality:check`) | all pass | dialogs unclickable; 4/8 phone, 6/8 desktop | 13/13 ✅ (70/70 quality checks) | **13/13 ✅** (71/71 quality checks; rich building cards + enemy/Portal inspect, unitCard quick-strike with counterblow + fatal confirm, Siege Ops & Diplomacy Locate with ping, Weekly Challenge score export + Trial lock, `?` Guide & Audio Mixer + fixed music bus routing) | 14/14 ✅ (78/78 quality checks) | 14/14 ✅ (82/82 quality checks) | 15/15 ✅ (85/85 quality checks) | 15/15 ✅ (87/87 quality checks) |

Round 13 changed the core rules (banners, rout, arms, the Long Night), so its column is a new baseline, not a like-for-like step. Its target win turn moved to 40–80 on purpose: shorter wars were the goal. Beginners who ignore every hint still mostly run out the 150-turn limit instead of losing.

In Round 12 only the `guided` bot changed. It now follows the War Plan, so its rows are not like-for-like with earlier rounds, when it won 0% on Standard. The `novice` bot fights the same way without the plan and still wins 0%.

Round 11 bots keep a small home guard and raise two towers, so compare its column with care.

Round 10 numbers use bots that draft laurels and use war arts, so they are not a like-for-like comparison with Round 9.

Round 9 changed only `index.html`, `src/engine/audio.js`, `src/play/*`, `sw.js`, and `tools/quality-check.mjs` (zero edits to `src/rules.js`), so the `n=20` bot numbers from Round 6 are exact and confirmed unchanged on a solo `--quick --n 10` run (`53.2 s`).

Checks for a human (bots can't judge these): how the rich building cards & Bone Portal inspection, `In strike range` quick-strike buttons, one-tap `Locate` map jumps, `?` War Table Guide & Audio Mixer sliders, Weekly Challenge score export, and the 3 open Trials (`court`, `raiders`, `coffers`) feel on a real phone.

## Backlog (top first)
0. **Tension after Round 13:** a skilled player's capital is never in real danger on Standard (0% close
   calls), because a dozen strong companies with rout clear raids quickly. Late clumsy wars also
   push End Turn past 60 ms on a busy machine.
1. **Iron on far-ore maps:** the held-out scorecard misses its iron target (70% against 80%), and
   73% of 60 fresh Standard seeds had a mine by turn 30. The ore lies two outposts away
   and the dead hold the road, which engineers will not enter. An escort step may help.
2. **Danger zone, last sliver:** in full bot games about 2 strikes in 900 still land
   outside it, probably where ground opens up during the night.
3. **War Coffers playtest & balance:** evaluate your feedback on `?try=coffers`
   (whether Sun-Steel / Emergency Levy costs and cooldowns feel right).
4. **Harder Responsiveness bar (future):** End Turn passes `≤ 60 ms` (`43.0 / 38.4 ms`).
   Next hotspot if needed is `updateVisibility` (~3%).
5. **Compact turn-recap chronicle (future):** optional compact turn-by-turn
   economic/casualty summary in the Log tab if players want deeper post-turn
   telemetry.

## Alternatives (strong losers worth revisiting)
- **Vorgath's Court v2/v3 (boss nerf + Onager blight ward):** dropped in Round 5
  after fixing `eval/bots.mjs` vanguard freeze; pure radius-6 leash (`court` v1)
  won on simplicity. Revisit only if humans find the full-strength siege too harsh.
- **Frontier Marches v2–v5 (behind-the-lines flank barrows at turns 24–48):**
  raised close calls to `14–29%` but broke Standard Fairness (`20–30%` losses)
  because `skilledTurn` leaves zero home garrison. Revisit after `raiders` verdict.
- **Stronger Hollow Crown marches by size or cadence alone (Rounds 3 and 10):** barely
  dent a skilled player. Round 10 solved it with per-unit strength (`boundHp`, `boundAttack`).

## Strategy (kinds of change and hit rate)
- Bug fixes found by bots, real-browser play, or independent review: 10/10 kept.
  Highest value per hour (Round 9 independent review caught `forecast.counter`
  mismatch in quick-strike previews, `createMusicBed` routing to `buses.ambient`
  instead of `buses.music`, unreachable enemy `buildingCard`, and Sun Shrine
  omitted morale yield).
- Performance with a reference-equivalence proof: 3/3 kept (now passes `≤ 60 ms`).
- Mobile layout, controls, and tactical clarity: 12/12 kept (Rounds 4–9: phone bar,
  compact dock, touch strike preview, mobile Undo, tab auto-focus, Council/Diplomacy
  previews & badges, Diplomacy promises/demands/memory, touch enemy & building
  inspect, map zoom/center + two-finger pinch-to-zoom, accurate Enemy Danger Zone
  on board & minimap, adaptive tap-to-dismiss toast, filterable Chronicle Log,
  faction/boss minimap, rich building yields/upgrades, quick-strike strip, Siege
  Operations + one-tap `Locate` map jumps). Directly noticeable in the first
  minutes on a phone.
- Feel and sound: 2/2 kept (Round 5 audio cues & soundscape; Round 9 persisted
  Audio Mixer sliders + fixed music bus routing).
- Opt-in Trials for core mechanic / new-decision ideas: 3/3 shipped cleanly
  (`court`, `raiders`, `coffers` — 3 of 4 max open slots used); 2 heavy variants
  rejected before shipping.
- Onboarding / goals / persistence / replayability: 9/9 kept (Round 8 autosave +
  Resume + save transfer + Campaign Goals + New briefs + Play again; Round 9 `?`
  War Table Guide + Minimap Legend + Weekly Challenge score export).
- Difficulty tuning by march size and cadence alone: 0/4 (Round 3), and again in Round 10.
  Per-unit strength on the hardest preset worked.

## Playbook (provisional unless marked)
- Instrument before theorizing: `eval/trace.mjs`, `--cpu-prof`, and real Chromium
  screenshots find root causes far faster than guessing.
- Any rules refactor must keep `findPath` route-identical (`eval/reference/find-path.mjs`).
- Bot-only metrics hide UI breakage. Run real-browser Chromium checks across
  Desktop 1280px, iPhone 13, Galaxy S8, and iPhone SE (`375×667`) whenever CSS,
  dialogs, or input handling change, and inspect screenshots directly.
- Advice text must name real places, and the board must mark them.
- A rejected candidate can become right later when its blocker changes.
- Run timing checks alone. Parallel evaluator runs inflate End Turn ms 1.5–7×.
- Test generators must use `makeRng`, never a bare power-of-two LCG.
- Never do bookkeeping (records, saves) inside a tab's renderer.
- UI state that "announces once" needs a memo keyed to the event, reset on New/Load.
- When bot outcomes look odd, check `bossKiller`, `portalBreaker`, and trace a
  single game before blaming game balance.
- Bots must pace cohesion against their vanguard, not fresh recruits at the capital.
- Touch devices have no hover state: first tap on an attackable target previews
  (`armedStrike`), tapping an out-of-reach visible target or revealed building
  inspects it, and every cancel path AND non-Field tab must clear or switch to Field.
- `sanitizeSlotName` caps names at 48 chars — keep combined Trial save names ≤ 48
  and export filename slugs compact (`≤ 26` chars) so re-imports never clip mid-turn.
- Never construct `AudioContext` on boot before a user gesture; wrap mixer setup in `try/catch`.
- Every modal `.dialog` needs `max-height: calc(100dvh - 2rem); overflow-y: auto;`,
  must block gameplay shortcuts while open, must close on `Escape` from inputs, and
  must dismiss active toasts on open.
- *(confirmed, Round 6→9)* When hiding Field-only chrome (`#glance`, `endingCard`)
  on non-Field tabs, audit every interaction that updates `#glance` or ends the
  game (including redo) so it switches `tab = 'field'` and calls `renderDock()`.
- *(confirmed, Round 6→9)* In zoomable boards, clamp `view.zoom` to `96 / baseTile`,
  guard `wheel` against `deltaY === 0`, re-clamp camera on `resize()`, and base
  minimap scale on `baseTile`.
- *(confirmed, Round 7→9)* Any tactical overlay (`dangerZone`) must mirror exact
  AI rules and check `:root` CSS custom property names before referencing `var(--...)`.
- *(confirmed, Round 8→9)* Guard direct click callbacks against `PointerEvent` args,
  clean up multi-touch `activePointers` on `lostpointercapture`/off-canvas lifts/`visibilitychange`,
  place `.card.<modifier>` and `.dialog label.<modifier>` with sufficient specificity
  after base rules, wrap `localStorage` in safe helpers, and precache every `data/*.json`
  in `sw.js`.
- *(provisional, Round 9)* Always verify exact return property names of `src/rules.js`
  helpers (`forecastUnitAttack` uses `counter`/`attackerHp`, `getChallengeLeaderboardExport`
  uses `leaderboard.entries[0].score`, `incomeForBuilding` includes `morale`) before
  wiring UI readouts, and back them with behavioral assertions in `quality-check.mjs`.
- *(provisional, Round 9)* Range sliders for persisted integer defaults must use
  `step="1"` (so defaults like `58`/`72` don't snap out of sync with `<output>`),
  and JSON volume restores must validate `typeof val === 'number'` so `null`/`""`
  never coerce to `0%`.

## Playtest notes
*(None yet — add your phone playtest reactions here with dates, e.g. "keep court", "drop raiders", "keep coffers", or feel notes.)*

## Trials (3 of 4 max open)
All trials are **OFF by default**, toggleable on a phone via **New campaign → Trials**
checkboxes or URL flags (`?try=court`, `?try=raiders`, `?try=coffers`, or comma-combined;
disabled for ranked Weekly Challenge runs), and isolate all saves
(`olundar.deadwalker.trialSaveSlots`), autosaves (`olundar.deadwalker.trialAutosave`),
and personal records (`olundar.deadwalker.trialRecords`) from normal progress.

| Trial | Switch | What changes | Measured (`--quick --n 10`, tune / hold) vs Default OFF (`n=10`, tune / hold) |
|---|---|---|---|
| **Vorgath's Court** | `?try=court` or New dialog | Until Round 12: Vorgath holds within 6 tiles of the Bone Portal. Round 13 made that the rule for every campaign, so the trial now holds him within 3. | Not re-measured at 3 tiles. Numbers below are the old 6-tile version.  **OFF:** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/100%, Std win turn 65/66, Vorgath wander ~20.<br>**ON (`court`):** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/90%, Std win turn 92/86 (`0%` timeouts), Vorgath wander 4–5, Olundar kills Vorgath in 100% of wins. |
| **Frontier Marches** | `?try=raiders` or New dialog | From march #2 onward, waves rally on alternating north/south flank lanes and strike outlying Olundar holdings before Olundar Prime. | **OFF:** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/100%, Std win turn 65/66, close calls 11/0%.<br>**ON (`raiders`):** Skill gap 90/100%, Fairness 0/0% Chron · 0/10% Std, Hollow Crown 100/100% (`10%` close calls on hold), Std win turn 64/66, close calls 0/0%. |
| **War Coffers** | `?try=coffers` or New dialog | Unlocks two Council treasury orders (3-turn cooldown) to spend banked surplus: **Forge Sun-Steel** (`30 gold, 14 iron`: +2 attack this turn) and **Emergency Levy** (`30 food, 24 gold`: instant Spear Guard at Olundar Prime). | **OFF:** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/100%, Std win turn 65/66.<br>**ON (`coffers`):** Skill gap 100/90%, Fairness 0/0% Chron · 0/10% Std, Hollow Crown 90/90% (`22%` close calls on hold), Std win turn 65/62, worst End Turn 41.3/32.6 ms (`DETERMINISM: EXACT MATCH`). |

## Log
### Rounds 1–8 (condensed; details in git history and merged commits on `main`)
- **Rounds 1–4:** Built `eval/` (4 seeded bots + menu playthrough). Fixed boss counterblow portal bug, seeded upkeep roll, unclickable dialogs, `findPath` performance (`1.4 s → ~0.1 s`), actionable iron advice (`0% → 95%`), fresh map seeds, city `+1` stone/turn, end-of-campaign recap + personal records, and wrapped phone resource bar (`4/8 → 8/8`).
- **Round 5:** Compact phone header/dock, desktop `8/8` resources, touch tap-to-preview strikes, top-bar Undo + `Ctrl/Cmd+S`, per-command audio cues & soundscape, fixed `skilledTurn` vanguard cohesion freeze + `--quick`/`--trials` evaluator flags, shipped Trials `court` and `raiders`, and fixed 7 independent-review bugs.
- **Round 6:** Route-identical flat typed-array `searchFrom` optimization (Responsiveness `95.8 / 92.7 ms ❌ → 43.0 / 38.4 ms ✅` across 200 games, 0 route differences in 7,260 probes); auto-focus `Field` tab + Council/Diplomacy previews & alert badges + live Personal Records + coalition victory recap; touch enemy inspection with HP/ATK/RNG + `.seat-dawn` pills + map zoom/center controls; shipped Trial `coffers` (**War Coffers**); fixed 8 independent-review bugs.
- **Round 7 (merged to `main`, PR #167):** Wired Diplomacy promises/demands/memory, added AI-accurate Enemy Danger Zone (`!` / `T`) overlay, refined adaptive tap-to-dismiss toast & `All / War / Realm` Chronicle Log, and fixed 8 independent-review bugs.
- **Round 8 (merged to `main`, PR #168):** Added turn autosave + one-tap Resume banner + Load delete/export/import, live Campaign Goals checklist + New Campaign briefs + Weekly Challenge locks + ending replay buttons, two-finger touch pinch-to-zoom + faction/boss/danger minimap, offline PWA JSON precaching, and fixed 9 independent-review bugs.

### Round 9 — Rich Building & Combat Intel, One-Tap Locate Navigation, and War Table Guide & Audio Mixer
Turned building upgrades, mobile melee/ranged strikes, cross-map navigation, Weekly Challenge scoring, and sound/legend discovery into effortless one-tap experiences while fixing a real pre-existing Web Audio bus routing bug.

**Kept (4 commits on `improve/round-9-command-intel-guide`):**
1. **Rich building cards, People chip focus, and `unitCard` quick-strike strip (`f83a6a0`):**
   Upgraded `buildingCard()` with live per-turn yields (`incomeForBuilding`), exact Tier+1 upgrade previews (`upgradePreviewText`), **Max tier (Tier 3)** state (removing broken Upgrade clicks), training queue cap (`Queue X/Y`) & turn speeds, and enemy/Bone Portal intel; enabled tapping the **People** chip to jump to Olundar Prime; added an **In strike range** quick-strike strip inside `unitCard()` so mobile players can pick exact targets cleanly without fat-finger tile misses.
2. **Midgame Siege Operations, one-tap `Locate` map jumps, and Weekly Challenge score export (`e465497`):**
   Surfaced `getSiegeOperations(state)` on `Council` with fog-safe **Locate** buttons for revealed strongholds, visible Vorgath, and the Bone Portal; added **Locate** buttons to discovered Diplomacy capitals and active Aftermath Missions; surfaced Weekly Challenge score and one-tap **Export score (.json)** on `endingCard()`.
3. **`?` War Table Guide modal, Minimap Legend, and persisted Audio Mixer (`3bb573b`):**
   Added a compact `?` map control button (and `?` shortcut) opening a scrollable Roman-parchment guide with a 4-slider persisted Audio Mixer (Master, Music, Ambience, Effects & UI — boot-safe with 0 `AudioContext` creations on load), a pixel-matched Minimap Legend, and Touch/Keyboard controls reference. Added quality check #71.
4. **Independent review fixes (`b0fe86c`):**
   Separate skeptical `research` subagent reviewed `main..HEAD` without seeing our reasoning and caught 14 concrete findings (2 HIGH, 6 MEDIUM, 6 LOW), all fixed and verified with behavioral check #71 + 13/13 Chromium tests:
   - **HIGH:** Fixed `strikeTargetsBlock()` reading `forecast.counter` & `forecast.attackerHp` (instead of nonexistent `counterDamage`/`attackerLethal`), added duplicate-target coordinates, and required 2-tap confirmation (`Confirm strike`) for fatal-counterblow or reforming-portal quick-strikes.
   - **HIGH:** Fixed `createMusicBed()` in `src/engine/audio.js` connecting exploration/tension music beds to `buses.music` instead of `buses.ambient` so the Music volume slider actually controls music.
   - **MEDIUM:** Made revealed non-Olundaran buildings (Bone Portal, strongholds, neighbor capitals) inspectable via `actOnTile()` → `buildingCard()` (guarding enemy queues & Olundar `sharesYield`/`reachersFor`/`approachFor`); added Sun Shrine `'morale'` to building yields & upgrade previews; fixed valid HTML `<div>` in `siegeOperationsCard()`; switched Audio Mixer sliders to `step="1"` and `.dialog label.mixer-row` specificity; disabled Trials on ranked Weekly Challenge runs and flagged trial challenge exports unranked.
   - **LOW:** Tightened `initAudioMixer()` to `typeof parsed[id] === 'number'`, added the green Barrow raid ring to the Minimap Legend (balanced 5×2 grid), focused Olundar Prime with a visual ping on People chip (avoiding Tier 3 upgrade advice), and added a visual `mark` ping + empty-coord guard to `Locate`.

**Rejected:** None this round (all 3 candidates shipped cleanly after independent-review hardening).

**Process failures & improvement:**
- (a) Assumed `forecastUnitAttack` returned `counterDamage`/`attackerLethal` (like post-combat `attackUnit`) instead of `counter`/`attackerHp`, and assumed `getChallengeLeaderboardExport` returned `.entry.score` instead of `.leaderboard.entries[0].score` — the second was caught by Chromium testing and the first by Independent Review.
- (b) Writing `!mine` intel in `buildingCard()` without verifying `actOnTile()` could select non-Olundar buildings left it unreachable until Independent Review caught it.
- **Reusable fix & prediction:** Upgraded check #71 with behavioral `forecastUnitAttack` + `createMusicBed` bus-routing + `incomeForBuilding` morale + `revealedBuilding` assertions. Prediction: next round, UI wrappers over `rules.js` forecasts and engine helpers will verify exact field names behaviorally before first test run.

**Round 9 total gain:** High player-facing gain — eliminates guesswork on building upgrades, mobile combat targeting, cross-map navigation, and minimap symbols while exposing real per-bus audio controls and fixing music bus routing.

### Round 10 — Laurels, Captains, War Arts, and Standing Orders
The rules had been stable for several rounds, but campaigns all grew the same way, most fights had one obvious answer, and late turns were mostly walking.

**Kept:**
1. **Laurels** (`src/laurels.js`, `data/warcraft.json`): choose one of three lasting strengths for first blood, the first razed deadwork, and each march captain felled. Hands are seeded.
2. **March captains:** every march has a named leader with one of four traits.
3. **Pincers and war arts:** +2 for a melee blow with a friend on the far side, and one cooldown art for each Olundaran unit type.
4. **Standing orders** (`src/orders.js`): marches over several turns, army marches, exploring, and sentries, all halting when a foe draws near. Routes use only revealed ground.
5. **First impression** (`src/play/panels.js`): title screen, opening coach, one-row tabs, and a reordered unit card. `Shift+E` now ends the turn at once, as the README had said.
6. **Hollow Crown** marchers gain +4 HP and +2 attack, and its marches are larger.

**Fixed along the way:** one readout did not fit at 1280px, and the Trials browser step crashed on an undefined variable. Both failed on `main` before this round.

**Independent review:** 11 confirmed findings, 10 fixed, most of them guarded by check #78 or the browser playthrough:
- End Turn could fire behind an open dialog, because the button kept the focus.
- A unit id in an imported save could put script in the page. Older than this round.
- A refused explore deleted the current order. An army march left its leader out of step.
- March estimates applied a one-turn bonus to every leg. Build previews ignored laurels.
- Sentries flooded the log. A captain in the fog showed in forecasts. Allied kills paid laurels. Some new companies missed Veteran Cadre.

**Left alone:** a "would fall" warning can be too cautious when the strike itself earns a promotion that heals the attacker. Older than this round and errs on the safe side.

**Lesson (provisional):** anything planned over several turns must separate what holds now from what holds later, and needs a planned-versus-actual test on real maps.

### Round 11 — Make Home Worth Defending
Skilled Standard wins were never close: the capital kept full health in nine games out of ten, and the last twenty turns had no threat at all. Tracing single games showed why. The Dawnward League killed most marches on the way, wounded marchers limped home across the whole map, and the dead gave up when Vorgath fell.

**Kept:**
1. **Marches arrive.** Houses without a Survival Pact let them pass, wounded marchers press on unless a deadwork is near, and each march is its own wave.
2. **Late barrows** near home, sized by time and by the player's own army.
3. **Night volleys** from the capital and watchtowers, with their reach drawn on the board.
4. **The gates hold once,** at 15 HP with two levies.
5. **The Last March:** Vorgath's death starts a race for the Portal.
6. **Retuned** Standard, Legion, and Hollow Crown marches. Per-marcher strength on Hollow Crown is halved because its marches now reach the walls.

**Rejected:** bigger marches alone (no close calls in 14 games), and late barrows that ignored army size (the guided bot fell near turn 56).

**Independent review:** ten confirmed findings, all fixed, and no crashes:
- The danger zone under-warned on the turn Vorgath fell. It now shares the horde rule with the AI. An older gap, marches stepping through marsh, closed with it (0 misses in 4,122 staged cases).
- Under the `raiders` Trial the Last March still went for farms. An announced barrow was cancelled by Vorgath's death. The garrison warning hid more urgent ones.
- Wrong words: the Hollow Crown blurb, foreign towers, and saves past the old ending.
- Struck units fell where they started the night. The finale had no march music. A damaged save could show the Last March early.
- Defenders under pact orders now weigh only the six nearest marchers, which keeps End Turn quick.

**Lesson (confirmed):** before raising an enemy's numbers, trace whether it reaches the player at all.

### Round 12 — The War Plan
Newcomers who did what the council said never attacked, because it never said when, with what, or where. They lost every Standard game around turn 65.

**Kept:**
1. **The War Plan** (`src/plan.js`): one goal at a time from building the realm to breaking the Portal, progress toward it, the target ringed on the board, and a button that takes the next step. It is in the field dock after the opening coach, and always in the Council.
2. **Vorgath's fall reveals the Portal,** so the last march has somewhere to go.
3. **Faster standing orders:** route distances use flat arrays and stop early. In a solo run the worst End Turn with a marching army fell from 59.7 to 20.4 ms. Routes are identical to the old code in over 90,000 probes.
4. **The iron advice no longer leaks fog.** It used to avoid ore with a hidden foe on it.

**What the traces showed** (each was one line of code and worth more than any tuning):
- While the host marched, the plan said only "wait", so nothing was built for a hundred turns.
- With the Portal known but the land between in fog, the plan found no road and stood still for fifty turns.
- Without a limit it raised sixty companies, which starved and jammed the road.
- Two engineers were sent to one site. Splitting them took guided wins from 50% to 83%.

**Rejected:** going straight for Vorgath once his seat is known (no difference), and a mine before the Archery Yard (no difference).

**Independent review:** twelve confirmed findings, all fixed, guarded by checks #83 to #85:
- An engineer with a foe nearby was "sent" for up to 21 turns without moving.
- The march spent guards that had a foe to strike, and replaced the player's own marches.
- "Regroup" told the player to strike their own capital. After Vorgath, companies went to the Portal one at a time.
- A failed march could leave the board changed with no Undo. One absent company held up the whole host.
- Rival raiders, an empty granary, and unreachable sites were ignored, and the text hid who went home.

**Lesson (confirmed):** advice needs its own player. A bot that does literally what the game says finds the gaps that reading the text does not.

### Round 13 — A Real War Table, and Wars Worth Finishing
Feedback was blunt: the look and the play were both poor. This round replaced the board and the frame around it, and changed what a turn is about.

**The table:** `src/table/` draws the valley with three.js: sculpted ground, water, forests, parchment fog, a modelled miniature for every company and work, and animation for marches, blows, and falls. Labels, forecasts, and routes sit on a 2D overlay. The HUD is a strip of company portraits, one panel, and one End turn button. The old board stays as the fallback.

**The rules:**
1. **War banners** cap the army at about a dozen, so an order matters. It was 20 to 30 companies before.
2. **Rout:** fell a foe, then march and strike once more that turn.
3. **Arms:** stores buy lasting strength for companies you already have.
4. **The Crown wanes** with every razed deadwork and fallen captain, and Vorgath keeps to his gate.
5. **The Long Night** and a crumbling Portal make sure every war ends.
6. Units march further, works rise faster, and the second engineer is there from turn one.

**Rejected after measuring:** harder-hitting dead (nothing but stalemates), much larger marches (the same, and slow), and living houses that all march two tiles a turn (they wandered into marches and took Hollow Crown from 75% to 15%; now only a sworn house does).

**Independent review:** thirteen findings. All are fixed but one, which a late rule change had already settled (hostile houses outrunning the danger zone). Check #87 guards the rule fixes:
- A war won by the Portal's collapse could turn into a loss later the same night.
- A phone on its side had no visible map. It now has its own layout.
- Hidden enemies were seen walking on unexplored ground during the enemy turn, and were counted in the message.
- Clicking a figure's chest picked the tile behind it.
- A graphics failure at start left an empty page instead of the flat board.
- In the Vorgath's Court trial, archers could kill him without an answer.
- Volley Drill counted a rout after a march as standing still, and a firepot's second kill gave no rout.

**Lesson (confirmed):** rerun the full bot matrix after the last tuning edit. Three small late edits each looked harmless at n=8 and together broke Hollow Crown.

## Decisions for me
*(None right now — all 3 open Trials (`court`, `raiders`, `coffers`) remain off by default awaiting your phone playtest verdict.)*
