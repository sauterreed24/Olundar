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
**Gate:** `npm run quality:check`, about 40 s and 69 checks. It must pass before any commit.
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
- Every run is seeded and the evaluator is deterministic (verified in Rounds 5–6).
  Tuning seeds are `tune-0..N`. Held-out seeds `hold-0..N` are never tuned against.
- Seed-set noise: with 20 seeds, win rates move up to ±10 percentage points
  between the tune and hold sets. Treat a smaller difference as noise.

## Constraints (never break)
- Saved games and slots: `deserializeState` must keep loading old saves. Don't
  change the save version without a migration.
- Controls: click to select, move, and strike (first touch tap previews a strike,
  second tap strikes; mouse stays single-click; tapping visible out-of-reach foes
  inspects them). `N` selects the next unit. `E` ends the turn (press twice when
  units are idle). `T` toggles the enemy danger zone. `Ctrl/Cmd+Z` undoes, and
  `Ctrl/Cmd+S` saves.
- Platform: no build step, and runs from GitHub Pages. Keep it light on old
  phones. Bump the `sw.js` cache name whenever shipped files change.
- Identity: Roman-period war table, bright parchment and bronze look, and the
  "kill Vorgath, then break the portal" arc. Weekly challenge seeds share map
  generation, so changing map generation changes challenge maps.
- Don't publish, deploy, or add monetization.

## Scorecard (Standard unless noted; n=20 per cell; tune / held-out seeds; Trials OFF)
| Check | Target | Baseline 647a926 | Round 6 end | Round 7 end (UI-only round; rules unchanged) |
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
| Responsiveness: worst End Turn in Node | ≤ 60 ms | 1409 / 3406 ms | 43.0 / 38.4 ms ✅ | 43.0 / 38.4 ms ✅ |
| Desktop 1280px & phone layout + touch/modal/zoom/danger/diplomacy/Trials UI (`eval/ui.mjs` + Chromium suite) | all pass | dialogs unclickable; 4/8 phone, 6/8 desktop | 9/9 ✅ (68/68 quality checks) | **9/9 ✅** (69/69 quality checks; Diplomacy promises/demands/memory, accurate Enemy Danger Zone, adaptive tap-to-dismiss toast, All/War/Realm Log) |

Round 7 changed only `index.html`, `src/play/*`, `sw.js`, and `tools/quality-check.mjs` (zero edits to `src/rules.js`), so the `n=20` bot numbers from Round 6 are exact.

Checks for a human (bots can't judge these): how the Enemy Danger Zone (`!`) overlay, map zoom/center, touch strike preview & enemy inspection, Diplomacy promises/demands, adaptive toast, audio soundscape, and the 3 open Trials (`court`, `raiders`, `coffers`) feel on a real phone.

## Backlog (top first)
1. **Tension & Hollow Crown challenge:** open Trials `court` and `raiders` are
   ready on live GitHub Pages for your phone playtest verdict. Once decided
   (and with a garrison-aware skilled bot), tune Hollow Crown pressure cleanly.
2. **War Coffers playtest & balance:** evaluate your feedback on `?try=coffers`
   (whether Sun-Steel / Emergency Levy costs and cooldowns feel right).
3. **Harder Responsiveness bar (future):** End Turn passes `≤ 60 ms` (`43.0 / 38.4 ms`).
   Next hotspot if needed is `updateVisibility` (~3%).
4. **Save slot management (delete / export / import in play UI):** `src/saveTransfer.js`
   already supports exporting/importing save files; consider surfacing clean
   delete/transfer controls in the Load modal if players ask for them.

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
- Bug fixes found by bots, real-browser play, or independent review: 8/8 kept.
  Highest value per hour (Round 7 independent review caught undefined CSS vars
  and AI-movement mismatch in `dangerZone`).
- Performance with a reference-equivalence proof: 3/3 kept (now passes `≤ 60 ms`).
- Mobile layout, controls, and tactical clarity: 8/8 kept (Rounds 4–7: phone bar,
  compact dock, touch strike preview, mobile Undo, tab auto-focus, Council/Diplomacy
  previews & badges, Diplomacy promises/demands/memory, touch enemy inspect, map
  zoom/center, accurate Enemy Danger Zone overlay, adaptive tap-to-dismiss toast,
  filterable Chronicle Log). Directly noticeable in the first minutes on a phone.
- Feel and sound: 1/1 kept (Round 5 audio cues & soundscape).
- Opt-in Trials for core mechanic / new-decision ideas: 3/3 shipped cleanly
  (`court`, `raiders`, `coffers` — 3 of 4 max open slots used); 2 heavy variants
  rejected before shipping.
- Onboarding / goals / replayability: 6/6 kept.
- Difficulty tuning without addressing AI structure: 0/4 (Round 3). Avoid.

## Playbook (provisional unless marked)
- Instrument before theorizing: `eval/trace.mjs`, `--cpu-prof`, and real Chromium
  screenshots find root causes far faster than guessing.
- Any rules refactor must keep `findPath` route-identical (`eval/reference/find-path.mjs`).
- Bot-only metrics hide UI breakage. Run real-browser Chromium checks across
  Desktop 1280px, iPhone 13, Galaxy S8, and iPhone SE (`375×667`) whenever CSS,
  dialogs, or input handling change.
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
  (`armedStrike`), tapping an out-of-reach visible target inspects (`touchInspect`),
  and every cancel path AND non-Field tab must clear or switch to Field.
- `sanitizeSlotName` caps names at 48 chars — keep combined Trial save names ≤ 48.
- Never construct `AudioContext` on boot before a user gesture; wrap mixer setup in `try/catch`.
- Every modal `.dialog` needs `max-height: calc(100dvh - 2rem); overflow-y: auto;`,
  must block gameplay shortcuts while open, must close on `Escape` from inputs, and
  must dismiss active toasts on open.
- *(confirmed, Round 6→7)* When hiding Field-only chrome (`#glance`, `endingCard`)
  on non-Field tabs, audit every interaction that updates `#glance` or ends the
  game so it switches `tab = 'field'` and calls `renderDock()`.
- *(confirmed, Round 6→7)* In zoomable boards, clamp `view.zoom` to `96 / baseTile`,
  guard `wheel` against `deltaY === 0`, re-clamp camera on `resize()`, and base
  minimap scale on `baseTile`.
- *(provisional, Round 7)* Any tactical overlay (`dangerZone`) must mirror exact
  AI rules (`forcedMarchBonus`, `passFriendly` for marching Deadwalkers, 1-step
  `aiMoveToward` for non-marchers/living units) and include `state.seed`, unit
  `march`/`type`, and symmetric `isEnemy` in its cache key.
- *(provisional, Round 7)* Always check `:root` CSS custom property names before
  referencing `var(--...)` in `play.css` — undefined vars silently turn badges transparent.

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
### Rounds 1–6 (condensed; details in git history and merged commits)
- **Rounds 1–2:** Built `eval/` (4 seeded bots + menu playthrough). Fixed boss counterblow portal bug, seeded upkeep roll, unclickable dialogs, `findPath` performance (`1.4 s → ~0.1 s`), actionable iron advice (`0% → 95%`), fresh map seeds, and city `+1` stone/turn.
- **Rounds 3–4:** Added End-of-campaign recap card, idempotent personal records, and wrapped phone resource bar (`4/8 → 8/8`).
- **Round 5:** Compact phone header/dock, desktop `8/8` resources, touch tap-to-preview strikes, top-bar Undo + `Ctrl/Cmd+S`, per-command audio cues & soundscape, fixed `skilledTurn` vanguard cohesion freeze + `--quick`/`--trials` evaluator flags, shipped Trials `court` and `raiders`, and fixed 7 independent-review bugs.
- **Round 6:** Route-identical flat typed-array `searchFrom` optimization (Responsiveness `95.8 / 92.7 ms ❌ → 43.0 / 38.4 ms ✅` across 200 games, 0 route differences in 7,260 probes); auto-focus `Field` tab + Council/Diplomacy previews & alert badges + live Personal Records + coalition victory recap; touch enemy inspection with HP/ATK/RNG + crisp `.seat-dawn` pills + map zoom/center controls; shipped Trial `coffers` (**War Coffers**); fixed 8 independent-review bugs.

### Round 7 — Diplomacy promises/demands, Enemy Danger Zone overlay, and adaptive toast + Log filters (merged to `main`)
Completed the remaining playable UI backlog items (Backlog #2 and #4) and polished phone notification & chronicle readability before merging Rounds 5–7 into `main` as requested.

**Kept (4 commits on `improve/round-7-diplomacy-danger-feel`):**
1. **Diplomacy promises, follow-through demands, and diplomatic memory (`7c8bcbb`):**
   Wired `diplomacyPromiseCommand` and `promiseDemandCommand` into `diplomacyTab()` with cost/preview hints, Oaths/Grievances memory summary, and an urgent crimson count badge on the `Diplomacy` tab when follow-through demands wait. Verified promise → 3 turns → demand → Answer → Undo in real Chromium.
2. **Toggleable Enemy Danger Zone overlay (`fe14ac6`):**
   Added bottom-left `!` map button and `T` shortcut painting visible hostile move+strike reach in a translucent crimson wash (`OFF` by default, helpful feedback on Turn 1 when no enemies are in sight).
3. **Adaptive tap-to-dismiss toast ribbon & filterable `All / War / Realm` Chronicle Log (`1c61b49`):**
   Refined `#toast` into a compact ribbon that scales display time by message length (`2.4–5.8 s`) and dismisses on tap; expanded Log to 36 entries with `All / War / Realm` filters.
4. **Independent review fixes (`87fb5a5`):**
   Separate skeptical `research` subagent reviewed `improve/round-6-tactical-clarity-trials..HEAD` without seeing our reasoning and caught 8 concrete bugs, all fixed and verified with AI probes + check #69 + 9/9 Chromium UI checks:
   - Matched `dangerZone()` to exact AI movement rules (`+1` forced-march & `passFriendly` for marching Deadwalkers; 1-step `aiMoveToward` for non-marchers & hostile living units — verified on all 3 exact repro probes).
   - Replaced undefined CSS vars `--crimson` / `--ink-soft` with defined `--danger` / `--muted` so `.tab-badge` and `.choice-hint.bad` render with full crimson contrast.
   - Dismissed active toast on `openLoad()` / `openNewGame()` so toasts never intercept modal taps.
   - Hardened `ensureDanger` cache key (`seed`, `type`, `march`, symmetric `isEnemy`) and reset on `board.focus()`.
   - Classified `War` vs `Realm` Log messages by combat content as well as tone and reset `logFilter` on New/Load.
   - Styled ignored-demand toasts as `.bad` and separated `.demand-actions` cleanly from regular actions.

**Rejected:** None this round (all 3 candidates shipped cleanly after independent-review hardening).

**Process failures & improvement:**
- (a) Initial `dangerZone()` reused Olundar's `movementField()`, which missed marching Deadwalkers' `+1` forced-march bonus & `passFriendly` while over-reporting 1-step hostile living cavalry — caught by Independent Review.
- (b) Round 6's `.tab-badge` / `.choice-hint` referenced undefined `--crimson` / `--ink-soft` instead of `:root`'s `--danger` / `--muted` — caught by Independent Review and now guarded in quality check #69.
- **Reusable fix & prediction:** Added static undefined-var assertions (`!css.includes('var(--crimson)')`) and `enemyReachOrigins` / `dismissNotice` checks in quality check #69. Prediction: next round, Diplomacy, Log, and tactical board overlays will stay accurate and high-contrast without silent CSS variable fallbacks.

**Round 7 total gain:** High player-facing gain — unlocked the previously hidden Diplomacy promises/demands/memory system, added an AI-accurate Enemy Danger Zone tactical overlay, and made night summaries & battle logs genuinely readable on phones.

## Decisions for me
*(None right now — all 3 mechanic/new-decision ideas (`court`, `raiders`, `coffers`) are live as opt-in Trials on `main` once merged.)*
