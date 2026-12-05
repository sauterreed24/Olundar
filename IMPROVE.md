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
**Gate:** `npm run quality:check`, about 45 s and 66 checks. It must pass before any commit.
**Evaluator:** `node eval/run.mjs` plays tuning seeds and prints the scorecard.
Add `--quick` for the 5 scorecard pairs (~1 min at n=10), `--set hold` for held-out seeds,
`--n 20` for more seeds, and `--trials court,raiders` to measure open Trials.
`node eval/ui.mjs` plays the menus, phone layouts, undo, and Trials in a real browser.
`node eval/trace.mjs <bot> <difficulty> <seed> [every]` prints one game turn by turn.

### Evaluator design
- The bots act only through the same rule calls the UI uses: moveUnit, attackUnit,
  attackBuilding, startTraining, startConstruction, and endTurn.
  - `idle` never acts. It measures how long neglect survives.
  - `novice` trains at random, charges the nearest visible foe, takes the first
    strike it finds, never retreats, and forgets a third of its units each turn.
  - `guided` is the novice, except its engineers and scout do exactly what the
    War Council says. It checks whether the in-game advice can be followed.
  - `skilled` follows a build order and expands toward ore with outposts. It
    focus-fires using forecasts (archers first, no fatal counterblows), pulls the
    wounded home, holds until it has 9 healthy troops after turn 20, then marches
    on Vorgath and then the portal. (Round 5 fix: paces cohesion against the
    9-unit vanguard rather than newly trained recruits back at the capital.)
- Every run is seeded and the evaluator is deterministic (verified in Round 5:
  two runs with `--trials court` gave bit-identical game outcomes). Tuning seeds
  are `tune-0..N`. Held-out seeds `hold-0..N` are never tuned against.
- Seed-set noise: with 20 seeds, win rates move up to ±10 percentage points
  between the tune and hold sets. Treat a smaller difference as noise.

## Constraints (never break)
- Saved games and slots: `deserializeState` must keep loading old saves. Don't
  change the save version without a migration.
- Controls: click to select, move, and strike (first touch tap previews a strike,
  second tap strikes; mouse stays single-click). `N` selects the next unit. `E`
  ends the turn (press twice when units are idle). `Ctrl/Cmd+Z` undoes, and
  `Ctrl/Cmd+S` saves.
- Platform: no build step, and runs from GitHub Pages. Keep it light on old
  phones. Bump the `sw.js` cache name whenever shipped files change.
- Identity: Roman-period war table, bright parchment and bronze look, and the
  "kill Vorgath, then break the portal" arc. Weekly challenge seeds share map
  generation, so changing map generation changes challenge maps.
- Don't publish, deploy, or add monetization.

## Scorecard (Standard unless noted; n=20 per cell; tune / held-out seeds; Trials OFF)
| Check | Target | Baseline 647a926 | Round 4 end (2ef2430+) | Round 5 end (vanguard bot fix) |
|---|---|---|---|---|
| Skill gap: skilled − novice win rate | ≥ 50 pp | 90 / 90 pp | 95 / 90 pp ✅ | 95 / 90 pp ✅ |
| Fairness: skilled loss rate, Chronicle | ≤ 10% | 0 / 0% | 0 / 0% ✅ | 0 / 0% ✅ |
| Fairness: skilled loss rate, Standard | ≤ 10% | 5 / 10% | 5 / 10% ✅ | 5 / 10% ✅ |
| Challenge: skilled win rate, Hollow Crown | 30–85% | 90 / 95% | 95 / 95% ❌ | 95 / 95% ❌ (see Trial `court`) |
| Pacing: first strike (novice), median turn | ≤ 8 | 6 / 6 | 6 / 6 ✅ | 6 / 6 ✅ |
| Pacing: skilled win turn, median | 50–110 | 85 / 83 | 83 / 81 ✅ | 67 / 64 ✅ |
| Tension: skilled wins with a close call | 15–60% | 11 / 0% | 11 / 0% ❌ | 5 / 0% ❌ (see Trial `raiders`) |
| Readability: strikes from unseen attackers | ≤ 35% | 13 / 11% | 11 / 11% ✅ | 11 / 12% ✅ |
| Advice works: guided novice has a mine by turn 30 | ≥ 80% | 0 / 0% | 95 / 95% ✅ | 95 / 95% ✅ |
| Responsiveness: worst End Turn in Node | ≤ 60 ms | 1409 / 3406 ms | 136 / 117 ms ❌ | 95.8 / 92.7 ms ❌ |
| Desktop 1280px & phone layout + touch/modal/Trials UI (`eval/ui.mjs` + Chromium suite) | all pass | dialogs unclickable; 4/8 phone, 6/8 desktop | 9/9 (6/8 desktop; 197px phone bar; 113–157px dock) | 9/9 ✅ (8/8 desktop & phone; 121px phone bar; 264–318px dock; touch preview, Undo, Trials) |

Note on Round 5 bot numbers: Default gameplay rules (`Trials OFF`) did not change.
The skilled win turn dropped (`83/81 → 67/64`) only because the `skilled` bot's
vanguard cohesion bug was fixed in `eval/bots.mjs`.

Checks for a human (bots can't judge these): how the battle animations and new
soundscape (per-command cues, music layers, terrain ambience) feel, whether the
compact phone header/dock and touch tap-to-preview strike feel comfortable on a
real thumb, whether the `court` siege and `raiders` flanking marches feel better
than default, and whether resource icons read clearly on a phone.

## Backlog (top first)
1. **Tension & Hollow Crown challenge:** open Trials `court` and `raiders` now
   let you playtest both core mechanic changes. Once we get your verdict (and
   optionally add a garrison-aware skilled bot), tune Hollow Crown siege/flank
   pressure safely inside the winning design.
2. **Responsiveness** (~93–96 ms worst End Turn in Node, mostly walled-in
   marcher route searches). Still paused unless a phone playtest shows a hitch.
3. **Economy floats:** banked food, iron, and gold reach hundreds/thousands late
   on. Good candidate for a future Trial (e.g., late-game war levies or siege
   forging sink) if it comes up in playtesting.
4. **Ally wins in the recap:** allied factions can still break the portal on
   default rules (rare under `court`). Can be built as a future Trial or recap
   label ("Dawnward broke the portal") once you've weighed in on `court`.

## Alternatives (strong losers worth revisiting)
- **Vorgath's Court v2/v3 (boss nerf + Onager blight ward):** dropped in Round 5
  after discovering `eval/bots.mjs` had a vanguard-freeze bug causing Session 1's
  false 33% win rate. Pure radius-6 leash (`court` v1) achieved 90–100% wins with
  0% timeouts and zero stat nerfs. Keep in mind only if human playtesting finds
  the full-strength portal siege too punishing.
- **Frontier Marches v2–v5 (behind-the-lines flank barrows at turns 24–48):**
  tested in Round 5. Raised capital pressure and close calls (`14–29%` on
  Standard) and dropped Hollow Crown skilled wins to `70–80%`, but pushed
  Standard skilled losses to `20–30%` because `skilledTurn` leaves zero home
  garrison while marching east. Worth revisiting once `skilledTurn` keeps a home
  reserve or after seeing how `raiders` v1 feels on a phone.
- **Stronger Hollow Crown marches (Round 3, 4 variants):** tuning march size/cap
  alone only punished novices until a cliff (`50%` skilled win with `45%` losses;
  0% close calls). Revisit only after `court` / `raiders` verdicts.

## Strategy (kinds of change and hit rate)
- Bug fixes found by bots, real-browser play, or independent review: 6/6 kept
  (boss-kill flag, dialog stacking, unseeded upkeep, Procedural Frontier map,
  skilled-bot vanguard freeze, Round 5 review fixes). Highest value per hour.
- Mobile layout, readability, and touch controls: 3/3 kept (Round 4 phone bar;
  Round 5 compact phone header/dock + 8/8 desktop fit + uncluttered phone map;
  touch tap-to-preview strikes + mobile Undo + `Ctrl/Cmd+S`). Directly visible
  in the first 30 seconds on a phone.
- Feel and sound: 1/1 kept (Round 5 per-command audio cues, dynamic music, and
  terrain ambience wiring). High player-experience upside; verify with static
  cue checks + boot-safety tests.
- Opt-in Trials for core mechanic changes: 2/2 shipped cleanly (`court`,
  `raiders`) while keeping default saves/records untouched; 2 heavier variants
  rejected cleanly before shipping. Much better than stalling on Decisions.
- Onboarding / goals / replayability: 5/5 kept (iron advice, stone income,
  end recap, personal records, fresh maps).
- Performance with a reference-equivalence test: 2/2 kept, paused for shrinking returns.
- Difficulty tuning without addressing AI structure: 0/4 (Round 3). Avoid.

## Playbook (provisional unless marked)
- Instrument before theorizing: `eval/trace.mjs` and an ASCII map dump found
  every round-1 bug faster than reading code.
- Any rules refactor must keep `findPath` route-identical (`eval/reference/find-path.mjs`).
- Bot-only metrics hide UI breakage. Run real-browser Chromium checks across
  Desktop 1280px, iPhone 13, Galaxy S8, and iPhone SE (`375×667`) whenever CSS,
  dialogs, or input handling change.
- Advice text must name real places, and the board must mark them.
- A rejected candidate can become right later when its blocker changes (stone
  income in Round 2; pure Vorgath leash in Round 5 after fixing the bot bug).
- Run timing checks alone. Parallel evaluator runs inflate End Turn ms 1.5–7×.
- Test generators must use `makeRng`, never a bare power-of-two LCG.
- Never do bookkeeping (records, saves) inside a tab's renderer.
- UI state that "announces once" needs a memo keyed to the event, reset on New/Load.
- When bot outcomes look odd, check `bossKiller`, `portalBreaker`, and trace a
  single game before blaming game balance.
- *(provisional, Round 5)* Bots must pace cohesion against their vanguard, not
  fresh recruits spawning at the capital, or any defensive boss triggers false timeouts.
- *(provisional, Round 5)* Touch devices have no hover state: first tap on an
  attackable target must preview (`armedStrike`), and every cancel path (build
  toggle, out-of-reach tap, fog tap, Load, New, Escape) must clear both state
  and visual preview (`paint()` + `renderGlance()`).
- *(provisional, Round 5)* `sanitizeSlotName` caps names at 48 chars — keep
  save slot titles (especially combined Trial names) within 48 chars.
- *(provisional, Round 5)* Never construct `AudioContext` on page boot before a
  user gesture, even when `olundar.audio.enabled === 'true'`; wrap mixer creation
  in `try/catch` and start ambient layers on the first gesture/cue.
- *(provisional, Round 5)* Every modal `.dialog` needs `max-height: calc(100dvh - 2rem); overflow-y: auto;`,
  must block gameplay shortcuts while open, and must close on `Escape` even from
  focused inputs/checkboxes.

## Playtest notes
*(None yet — add your phone playtest reactions here with dates, e.g. "keep court", "drop raiders", or feel notes.)*

## Trials
Both trials are **OFF by default**, can be flipped on a phone via the **New campaign**
dialog checkboxes or URL flags (`?try=court`, `?try=raiders`, `?try=court,raiders`),
and isolate all saves (`olundar.deadwalker.trialSaveSlots`) and personal records
(`olundar.deadwalker.trialRecords`) from normal progress.

| Trial | Switch | What changes | Measured (`--quick --n 10`, tune / hold) vs Default OFF (`n=10`, tune / hold) |
|---|---|---|---|
| **Vorgath's Court** | `?try=court` or New dialog | Vorgath holds his court within 6 tiles of the Bone Portal instead of wandering west; the climax is a true siege. | **OFF:** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/100%, Std win turn 65/66, close calls 11/0%, Vorgath max wander ~20.<br>**ON (`court`):** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/90%, Std win turn 92/86 (0% timeouts), close calls 0/0%, Vorgath max wander 4–5, Olundar kills Vorgath in 100% of wins. |
| **Frontier Marches** | `?try=raiders` or New dialog | From march #2 onward, waves rally on alternating north/south flank lanes and strike outlying Olundar holdings before Olundar Prime. | **OFF:** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/100%, Std win turn 65/66, close calls 11/0%.<br>**ON (`raiders`):** Skill gap 90/100%, Fairness 0/0% Chron · 10/0% Std, Hollow Crown 100/100% (10% close calls on hold), Std win turn 64/66, close calls 0/0%, worst End Turn 62.5/59.1 ms. |

## Log
### Rounds 1–4 (condensed; details in git history and PRs #163–#164)
- **Rounds 1–2:** Built `eval/` (4 seeded bots + menu playthrough). Fixed boss counterblow portal bug, seeded upkeep roll, unclickable dialogs, `findPath` performance (`1.4 s → ~0.1 s` route-identical), actionable iron advice (`0% → 95%`), fresh map seeds, and city `+1` stone/turn. Rejected early Vorgath leash and premature stone income.
- **Round 3:** Added End-of-campaign recap card and idempotent personal records (with property test + 5 independent-review fixes including Load clearing undo). Fixed `makeRng` LCG in path check. Rejected 4 Hollow Crown march tuning variants (cliff behavior).
- **Round 4:** Wrapped phone resource bar into two compact icon rows (`4/8 → 8/8` readouts on screen) and removed unused `pathTiles` field.

### Round 5 — mobile feel, touch safety, soundscape, bot fix, and first two Trials
Shifted approach after two small rounds: inspected the real UI in headless Chromium
on Desktop 1280×800, iPhone 13, and Galaxy S8, audited audio and touch controls,
and converted the stalled core-mechanic decisions into opt-in Trials.

**Kept (6 commits on `improve/round-5-mobile-feel-trials`):**
1. **Compact phone header & dock, uncluttered phone map, desktop 8/8 fit (`771e76d`):**
   Phone header `197px → 121px`; Galaxy S8 dock `113px → 264px`; iPhone 13 dock
   `157px → 318px` (selected unit portrait + stats now visible above the fold);
   horizontal compact company strip; hid redundant on-canvas war clock below 540px
   (stopping minimap overlap); desktop 1280px resource bar `6/8 → 8/8`.
2. **Touch tap-to-preview strikes, mobile Undo button, and `Ctrl/Cmd+S` (`bc40978`):**
   First touch tap on an attackable foe previews damage + `"Tap again to strike"`
   without committing; second tap strikes; mouse stays single-click. Added `#undoTop`
   button in the top bar (disabled when empty) and wired `Ctrl/Cmd+S` to save.
3. **Per-command audio cues, dynamic music, and terrain ambience (`ec36e45`):**
   Mapped every command type (`move`, `build`, `train`, `diplomacy`, `decree`,
   `fortify`, etc.) to valid distinct `AUDIO_CUES`, replaced invalid `'endTurn'`
   cue, and wired `syncSoundscape()` to drive `updateDynamicMusic` and
   `updateAmbientTileSound`. Added quality check #64.
4. **Skilled bot vanguard freeze fix + `--quick` & `--trials` flags (`614d63d`):**
   Fixed `skilledTurn` waiting on newly trained recruits at the capital (which had
   caused Session 1's false 30–40% timeouts against a leashed Vorgath); added
   `--quick` (~1 min) and `--trials` to `eval/run.mjs`.
5. **Opt-in Trials `court` and `raiders` (`6fafbac`):**
   Built both behind `?try=` URL flags and New-dialog checkboxes with full save
   and record isolation (`trialSaveSlots`, `trialRecords`). Verified exact
   determinism across repeated runs (`DETERMINISM: EXACT MATCH`). Added check #65.
6. **Independent review fixes (`76416d9`):**
   Separate skeptical `research` subagent reviewed `main..HEAD` without seeing our
   reasoning and caught 7 real bugs + polish items, all fixed and covered by
   quality check #66 + real-browser Chromium tests (9/9 pass): scrollable `.dialog`
   on short phones (`375×667`), touch strike preview clearing on `arm-build` /
   out-of-reach / fog taps, modal blocking gameplay keys + `Escape` from inputs,
   `endArmed` reset on Load, non-overlapping mobile `.seat-dawn` badge, boot-safe
   `AudioContext` deferral + `try/catch`, reachable `raiders` flank rally tiles,
   raided holding names in surge/banner text, ≤48-char dual-trial slot names,
   and New-dialog trial defaults.

**Rejected:**
- `court` v2/v3 (boss HP/regen nerfs + Onager blight ward): unnecessary once the
  bot cohesion bug was fixed; pure radius-6 leash won on simplicity.
- `raiders` v2–v5 (extra behind-the-lines flank barrows): lifted close calls to
  `14–29%` but broke Standard Fairness (`20–30%` skilled losses because the
  skilled bot leaves zero home garrison). Recorded in Alternatives.

**Process failures & improvement:**
- (a) Session 1's 33% Vorgath-leash win rate was misdiagnosed as a game balance
  cliff when it was a bot cohesion bug (`eval/bots.mjs`), wasting two rounds of
  nerf prototyping (`court` v2/v3) before tracing a game.
- (b) Adding the Trials fieldset to `#newGame` overflowed short phone screens
  (`375×667`) because our UI check only tested `390×844` and `360×740` on the
  main screen, not open modals on short heights.
- (c) Touch strike preview was tested on happy-path tap→tap, missing cancel paths
  (`arm-build`, out-of-reach, fog) until independent review caught them.
- **Reusable fix & prediction:** Added `--quick` + `--trials` + fixed vanguard
  cohesion in `eval/`, plus iPhone SE modal-scroll, Escape-from-input, and
  boot-safe audio checks in `tools/quality-check.mjs` & `eval/ui.mjs`. Prediction:
  next round, evaluating balance Trials will be ~3× faster and will not suffer
  false siege timeouts or unscrollable mobile dialogs.

**Round 5 total gain:** Large player-facing gain on mobile usability, touch
combat safety, audio feedback, and unblocking the two biggest design experiments
as zero-risk Trials. Default scorecard held steady with zero regressions across
`n=20` `tune` and `hold` seeds.

## Decisions for me
*(None right now — the previous Decisions 1 and 3 are now open Trials above, and
ally-win recap labeling can be built as a future Trial if you want it.)*
