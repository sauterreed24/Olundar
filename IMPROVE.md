# IMPROVE.md — Olundar improvement loop

## The game
Olundar is a browser turn-based strategy game (plain JS, canvas, no build step).
The player leads a Roman-style city against the Deadwalkers, an undead empire.
They scout through fog, build an economy, raise legions, and deal with three
living factions. To win they kill Vorgath the Hollow Crown, then break the
Bone Portal. It's for strategy players on desktop and older phones (PWA).

**Core loop:** order each unit (move, then strike), build and train, then End Turn.
The Deadwalkers then march, raid, and spread blight. Barrow raids start around
turn 6, and marches start at turn 12 on Standard. A Standard win takes about 65–100 turns.

**Run it:** `npm ci && npm start`, then open http://localhost:4173.
**Gate:** `npm run quality:check`, about 40 s and 68 checks. It must pass before any commit.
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
  - `guided` is the novice, except its engineers and scout do exactly what the
    War Council says. It checks whether the in-game advice can be followed.
  - `skilled` follows a build order and expands toward ore with outposts. It
    focus-fires using forecasts (archers first, no fatal counterblows), pulls the
    wounded home, holds until it has 9 healthy troops after turn 20, then marches
    on Vorgath and then the portal (pacing cohesion against its 9-unit vanguard).
- Every run is seeded and the evaluator is deterministic (re-verified in Round 6:
  two runs with `--trials coffers` gave bit-identical game outcomes). Tuning seeds
  are `tune-0..N`. Held-out seeds `hold-0..N` are never tuned against.
- Seed-set noise: with 20 seeds, win rates move up to ±10 percentage points
  between the tune and hold sets. Treat a smaller difference as noise.

## Constraints (never break)
- Saved games and slots: `deserializeState` must keep loading old saves. Don't
  change the save version without a migration.
- Controls: click to select, move, and strike (first touch tap previews a strike,
  second tap strikes; mouse stays single-click; tapping visible out-of-reach foes
  inspects them). `N` selects the next unit. `E` ends the turn (press twice when
  units are idle). `Ctrl/Cmd+Z` undoes, and `Ctrl/Cmd+S` saves.
- Platform: no build step, and runs from GitHub Pages. Keep it light on old
  phones. Bump the `sw.js` cache name whenever shipped files change.
- Identity: Roman-period war table, bright parchment and bronze look, and the
  "kill Vorgath, then break the portal" arc. Weekly challenge seeds share map
  generation, so changing map generation changes challenge maps.
- Don't publish, deploy, or add monetization.

## Scorecard (Standard unless noted; n=20 per cell; tune / held-out seeds; Trials OFF)
| Check | Target | Baseline 647a926 | Round 5 end | Round 6 end |
|---|---|---|---|---|
| Skill gap: skilled − novice win rate | ≥ 50 pp | 90 / 90 pp | 95 / 90 pp ✅ | 95 / 90 pp ✅ |
| Fairness: skilled loss rate, Chronicle | ≤ 10% | 0 / 0% | 0 / 0% ✅ | 0 / 0% ✅ |
| Fairness: skilled loss rate, Standard | ≤ 10% | 5 / 10% | 5 / 10% ✅ | 5 / 10% ✅ |
| Challenge: skilled win rate, Hollow Crown | 30–85% | 90 / 95% | 95 / 95% ❌ | 95 / 95% ❌ (see Trial `court`) |
| Pacing: first strike (novice), median turn | ≤ 8 | 6 / 6 | 6 / 6 ✅ | 6 / 6 ✅ |
| Pacing: skilled win turn, median | 50–110 | 85 / 83 | 67 / 64 ✅ | 67 / 64 ✅ |
| Tension: skilled wins with a close call | 15–60% | 11 / 0% | 5 / 0% ❌ | 5 / 0% ❌ (see Trial `raiders`) |
| Readability: strikes from unseen attackers | ≤ 35% | 13 / 11% | 11 / 12% ✅ | 11 / 12% ✅ |
| Advice works: guided novice has a mine by turn 30 | ≥ 80% | 0 / 0% | 95 / 95% ✅ | 95 / 95% ✅ |
| Responsiveness: worst End Turn in Node | ≤ 60 ms | 1409 / 3406 ms | 95.8 / 92.7 ms ❌ | **43.0 / 38.4 ms ✅** |
| Desktop 1280px & phone layout + touch/modal/zoom/Trials UI (`eval/ui.mjs` + Chromium suite) | all pass | dialogs unclickable; 4/8 phone, 6/8 desktop | 9/9 ✅ (8/8 desktop & phone; touch preview, Undo, Trials) | **9/9 ✅** (auto Field focus, Council/Diplomacy previews & badges, live Records, touch enemy inspect, map zoom/center, 68/68 quality checks) |

Checks for a human (bots can't judge these): how the map zoom/center buttons and
touch enemy inspection feel on a phone thumb, whether the cleaned-up Council &
Diplomacy tabs with previews/badges make decisions clearer, how the audio
soundscape feels, and your verdict on the three open Trials (`court`, `raiders`, `coffers`).

## Backlog (top first)
1. **Tension & Hollow Crown challenge:** open Trials `court` and `raiders` are
   waiting for your phone playtest verdict. Once decided (and with a
   garrison-aware skilled bot), tune Hollow Crown pressure inside the winning design.
2. **Board tactical readability / enemy threat range:** consider a subtle
   toggleable enemy danger-zone overlay or clearer road/objective sightlines on
   mobile if playtesting asks for it.
3. **Harder Responsiveness bar (future):** End Turn now passes `≤ 60 ms`
   (`43.0 / 38.4 ms` across 200 games). If future features push it back up,
   profile first — `updateVisibility` is the next largest rules cost (~3%).
4. **Diplomacy promises & aftermath clarity:** `DIPLOMATIC_PROMISES` and
   `promiseDemands` exist in `rules.js` and `data/diplomacy.json` — consider
   surfacing faction promises cleanly in the Diplomacy tab if diplomacy becomes
   a playtest focus.

## Alternatives (strong losers worth revisiting)
- **Vorgath's Court v2/v3 (boss nerf + Onager blight ward):** dropped in Round 5
  after fixing `eval/bots.mjs` vanguard freeze; pure radius-6 leash (`court` v1)
  won on simplicity. Revisit only if humans find the full-strength siege too harsh.
- **Frontier Marches v2–v5 (behind-the-lines flank barrows at turns 24–48):**
  raised close calls to `14–29%` but broke Standard Fairness (`20–30%` losses)
  because `skilledTurn` leaves zero home garrison. Revisit after `raiders` verdict.
- **Stronger Hollow Crown marches (Round 3, 4 variants):** cliff behavior with 0%
  close calls. Revisit only after `court` / `raiders` verdicts.

## Strategy (kinds of change and hit rate)
- Bug fixes found by bots, real-browser play, or independent review: 7/7 kept.
  Highest value per hour (including Round 6's 8 independent-review catches).
- Performance with a reference-equivalence proof: 3/3 kept (Round 6 flat typed-array
  heap in `searchFrom` halved worst End Turn from `95.8 / 92.7 ms` to `43.0 / 38.4 ms`
  with 0 route differences across 7,260 probe combos). Now passes target `≤ 60 ms`.
- Mobile layout, controls, and tactical clarity: 5/5 kept (Round 4–6: phone bar,
  compact dock, touch strike preview, mobile Undo, tab auto-focus, Council/Diplomacy
  previews & badges, touch enemy inspect, map zoom/center). Directly noticeable in
  the first minute on a phone.
- Feel and sound: 1/1 kept (Round 5 audio cues & soundscape).
- Opt-in Trials for core mechanic / new-decision ideas: 3/3 shipped cleanly
  (`court`, `raiders`, `coffers` — 3 of 4 max open slots used); 2 heavy variants
  rejected before shipping.
- Onboarding / goals / replayability: 6/6 kept (iron advice, stone income, end
  recap + coalition portal-breaker, personal records + live New/Council readout, fresh maps).
- Difficulty tuning without addressing AI structure: 0/4 (Round 3). Avoid.

## Playbook (provisional unless marked)
- Instrument before theorizing: `eval/trace.mjs`, `--cpu-prof`, and real Chromium
  screenshots find root causes far faster than guessing (confirmed in Rounds 1 & 6).
- Any rules refactor must keep `findPath` route-identical (`eval/reference/find-path.mjs`).
- Bot-only metrics hide UI breakage. Run real-browser Chromium checks across
  Desktop 1280px, iPhone 13, Galaxy S8, and iPhone SE (`375×667`) whenever CSS,
  dialogs, or input handling change.
- Advice text must name real places, and the board must mark them.
- A rejected candidate can become right later when its blocker changes (stone
  income in Round 2; pure Vorgath leash in Round 5; `searchFrom` optimization in Round 6).
- Run timing checks alone. Parallel evaluator runs inflate End Turn ms 1.5–7×.
- Test generators must use `makeRng`, never a bare power-of-two LCG.
- Never do bookkeeping (records, saves) inside a tab's renderer.
- UI state that "announces once" needs a memo keyed to the event, reset on New/Load.
- When bot outcomes look odd, check `bossKiller`, `portalBreaker`, and trace a
  single game before blaming game balance.
- *(confirmed, Round 5→6)* Bots must pace cohesion against their vanguard, not
  fresh recruits spawning at the capital.
- *(confirmed, Round 5→6)* Touch devices have no hover state: first tap on an
  attackable target previews (`armedStrike`), tapping an out-of-reach visible
  target inspects (`touchInspect`), and every cancel path AND non-Field tab must
  clear or switch to Field so `#glance` is actually in the DOM.
- *(confirmed, Round 5→6)* `sanitizeSlotName` caps names at 48 chars — keep
  combined Trial save slot names ≤ 48 chars (all 28 3-trial combos verified ≤ 47).
- *(confirmed, Round 5→6)* Never construct `AudioContext` on boot before a user
  gesture; wrap mixer setup in `try/catch`.
- *(confirmed, Round 5→6)* Every modal `.dialog` needs `max-height: calc(100dvh - 2rem); overflow-y: auto;`,
  must block gameplay shortcuts while open, and must close on `Escape` from inputs.
- *(provisional, Round 6)* When hiding Field-only chrome (`#glance`, `endingCard`)
  on non-Field tabs, audit EVERY interaction that updates `#glance` or ends the
  game (`armOrAttack`, `run`, `requestEndTurn`, `actOnTile`) to ensure it switches
  `tab = 'field'` and calls `renderDock()`.
- *(provisional, Round 6)* In zoomable boards, clamp `view.zoom` to the actual
  tile-size cap (`96 / baseTile`), guard `wheel` against `deltaY === 0` horizontal
  trackpad scrolls, re-clamp camera on `resize()`, and base minimap scale on
  `baseTile` so the minimap doesn't jump while zooming.

## Playtest notes
*(None yet — add your phone playtest reactions here with dates, e.g. "keep court", "drop raiders", "keep coffers", or feel notes.)*

## Trials (3 of 4 max open)
All trials are **OFF by default**, toggleable on a phone via **New campaign → Trials**
checkboxes or URL flags (`?try=court`, `?try=raiders`, `?try=coffers`, or comma-combined),
and isolate all saves (`olundar.deadwalker.trialSaveSlots`) and personal records
(`olundar.deadwalker.trialRecords`) from normal progress.

| Trial | Switch | What changes | Measured (`--quick --n 10`, tune / hold) vs Default OFF (`n=10`, tune / hold) |
|---|---|---|---|
| **Vorgath's Court** | `?try=court` or New dialog | Vorgath holds within 6 tiles of the Bone Portal instead of wandering west; the climax is a true siege. | **OFF:** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/100%, Std win turn 65/66, Vorgath wander ~20.<br>**ON (`court`):** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/90%, Std win turn 92/86 (`0%` timeouts), Vorgath wander 4–5, Olundar kills Vorgath in 100% of wins. |
| **Frontier Marches** | `?try=raiders` or New dialog | From march #2 onward, waves rally on alternating north/south flank lanes and strike outlying Olundar holdings before Olundar Prime. | **OFF:** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/100%, Std win turn 65/66, close calls 11/0%.<br>**ON (`raiders`):** Skill gap 90/100%, Fairness 0/0% Chron · 10/0% Std, Hollow Crown 100/100% (`10%` close calls on hold), Std win turn 64/66, close calls 0/0%. |
| **War Coffers** | `?try=coffers` or New dialog | Unlocks two Council treasury orders (3-turn cooldown) to spend banked surplus: **Forge Sun-Steel** (`30 gold, 14 iron`: +2 attack this turn) and **Emergency Levy** (`30 food, 24 gold`: instant Spear Guard at Olundar Prime). | **OFF:** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/100%, Std win turn 65/66.<br>**ON (`coffers`):** Skill gap 100/90%, Fairness 0/0% Chron · 0/10% Std, Hollow Crown 90/90% (`22%` close calls on hold), Std win turn 65/62, worst End Turn 41.3/32.6 ms (`DETERMINISM: EXACT MATCH`). |

## Log
### Rounds 1–4 (condensed; details in git history and PRs #163–#164)
- **Rounds 1–2:** Built `eval/` (4 seeded bots + menu playthrough). Fixed boss counterblow portal bug, seeded upkeep roll, unclickable dialogs, `findPath` performance (`1.4 s → ~0.1 s` route-identical), actionable iron advice (`0% → 95%`), fresh map seeds, and city `+1` stone/turn.
- **Round 3:** Added End-of-campaign recap card and idempotent personal records (5 independent-review fixes). Fixed `makeRng` LCG. Rejected 4 Hollow Crown march tunings.
- **Round 4:** Wrapped phone resource bar into two compact icon rows (`4/8 → 8/8` on screen) and removed unused `pathTiles`.

### Round 5 (condensed; PR #165)
Compact phone header/dock (`197 → 121 px` bar, `113/157 → 264/318 px` dock), desktop `8/8` resources, uncluttered phone map, touch tap-to-preview strikes, top-bar Undo + `Ctrl/Cmd+S`, per-command audio cues & soundscape, fixed `skilledTurn` vanguard cohesion freeze + `--quick`/`--trials` evaluator flags, shipped Trials `court` and `raiders`, and fixed 7 independent-review bugs (scrollable phone modals, touch preview cancel paths, modal keyboard/Escape guards, mobile dawn/guard overlap, boot-safe `AudioContext`, reachable `raiders` flanks).

### Round 6 — Responsiveness PASS, Council/Diplomacy clarity, touch inspect + map zoom, and War Coffers trial
Played the live phone UI across every tab in Chromium and CPU-profiled `endTurn` (`--cpu-prof`) to diagnose the remaining Responsiveness FAIL and first-minute phone rough edges.

**Kept (5 commits on `improve/round-6-tactical-clarity-trials`):**
1. **Route-identical `searchFrom` optimization (`0be87a0`):**
   Replaced per-tile `{x, y}` / `neighbors4()` / object-heap allocations in `searchFrom` with flat integer indices, a pooled generation-stamped scratch buffer, parallel typed-array binary heap, inline 4-neighbor order, and precomputed unit terrain flags. Worst End Turn dropped from **`95.8 / 92.7 ms` ❌ → `43.0 / 38.4 ms` ✅** across `n=20` `tune` / `hold` with **100% bit-identical game outcomes** and **0 route differences across 7,260 reference-route probe combos**.
2. **Smart Field tab focus, Council/Diplomacy previews & badges, live Personal Records, and coalition victory recap (`8b043de`):**
   Selecting a unit/building or finishing a campaign auto-switches back to `Field`; Council/Diplomacy/Log no longer repeat the Field glance/roster/order chrome above their cards on phones; Sun Decrees, Crisis rulings, and Diplomacy actions now show their cost, effect preview, and disabled reason; added alert badges to `Council` and `Diplomacy`; added live standing Personal Record readouts in **New campaign** and **Council**; named allied portal-breakers via `victoryCause(state)`.
3. **Touch target inspection, crisp mobile dawn badges, and map zoom/center controls (`5c1c26f`):**
   Tapping visible out-of-reach enemies or holdings inspects their HP/ATK/RNG in `#glance` and highlights them without losing your selected company; `.seat-dawn` numbers gained a high-contrast parchment pill; added compact bottom-left `[−] [+] [⌖]` zoom/center buttons and mouse-wheel zoom.
4. **Opt-in Trial `coffers` — War Coffers (`f020eb1`):**
   Addresses Backlog #3 (late-game economy floats) with two Council treasury orders (**Forge Sun-Steel** and **Emergency Levy**, 3-turn cooldown, routed through `Command.execute('edict', ...)` for full Undo/Redo & forecast parity). Verified OFF by default, `67/67` quality checks, Chromium Undo flow, and `DETERMINISM: EXACT MATCH`.
5. **Independent review fixes (`e334666`):**
   Separate skeptical `research` subagent reviewed `improve/round-5-mobile-feel-trials..HEAD` without seeing our reasoning and caught 8 concrete bugs, all fixed and locked in by quality check #68 + 9/9 Chromium UI checks: switching to `Field` tab on touch strike preview and player-command victory, capping `zoomBy` at `96 / baseTile` so zoom-out never dead-clicks on 1080p desktops, guarding `wheel` against `deltaY === 0` horizontal trackpad scrolls, keeping minimap scale steady on `baseTile`, clamping camera on `resize()`, guarding `PATH_POOL.inUse` release if `searchFrom` setup throws, fixing War Coffers `.bad` hint styling + `'War Order'` Undo label, and repainting on End Turn warning tap.

**Rejected:** None rejected this round (all 4 candidates hit their predicted targets on `tune`, `hold`, and real Chromium).

**Process failures & improvement:**
- (a) First pass of `searchFrom` read `state.tiles` instead of `state.map.tiles` — caught immediately by `quality:check` in 3 seconds.
- (b) Hiding `#glance` on non-Field tabs fixed phone clutter on Council/Diplomacy, but broke touch strike preview when tapped from Council and hid `endingCard` on player-command victories — both caught by Independent Review.
- (c) `zoomBy()` clamped `view.tile` to 96px without clamping `view.zoom` to `96 / baseTile`, causing a dead zoom-out step on large monitors — caught by Independent Review.
- **Reusable fix & prediction:** Added quality check #68 enforcing tab-focus invariants, wheel `deltaY` guard, zoom cap, and steady minimap scale, and confirmed all 5 provisional Round 5 Playbook rules. Prediction: next round, Responsiveness will stay comfortably below `60 ms` (`~40 ms`), and any new tab/map UI change will avoid hidden-`#glance` and zoom-clamp regressions.

**Round 6 total gain:** Large gain — turned **Responsiveness** from a 5-round ❌ into a comfortable ✅ (`95.8 / 92.7 ms → 43.0 / 38.4 ms`), dramatically improved Council/Diplomacy/mobile readability and touch target inspection, added map zoom/center controls, and shipped our 3rd opt-in Trial (`coffers`) targeting late-game resource floats.

## Decisions for me
*(None right now — all 3 core mechanic / new-decision ideas are open as opt-in Trials above.)*
