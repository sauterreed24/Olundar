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
**Gate:** `npm run quality:check`, about 40–60 s and 70 checks. It must pass before any commit.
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
  inspects them; two-finger touch pinch zooms). `N` selects the next unit. `E`
  ends the turn (press twice when units are idle). `T` toggles the enemy danger
  zone. `Ctrl/Cmd+Z` undoes, and `Ctrl/Cmd+S` saves.
- Platform: no build step, and runs from GitHub Pages. Keep it light on old
  phones. Bump the `sw.js` cache name whenever shipped files change.
- Identity: Roman-period war table, bright parchment and bronze look, and the
  "kill Vorgath, then break the portal" arc. Weekly challenge seeds share map
  generation, so changing map generation changes challenge maps.
- Don't publish, deploy, or add monetization.

## Scorecard (Standard unless noted; n=20 per cell; tune / held-out seeds; Trials OFF)
| Check | Target | Baseline 647a926 | Round 7 end | Round 8 end (UI/save/board round; rules unchanged) |
|---|---|---|---|---|
| Skill gap: skilled − novice win rate | ≥ 50 pp | 90 / 90 pp | 95 / 90 pp ✅ | 95 / 90 pp ✅ (`n=20`; `90%` verified `--quick --n 10`) |
| Fairness: skilled loss rate, Chronicle | ≤ 10% | 0 / 0% | 0 / 0% ✅ | 0 / 0% ✅ |
| Fairness: skilled loss rate, Standard | ≤ 10% | 5 / 10% | 5 / 10% ✅ | 5 / 10% ✅ |
| Challenge: skilled win rate, Hollow Crown | 30–85% | 90 / 95% | 95 / 95% ❌ | 95 / 95% ❌ (see Trial `court`) |
| Pacing: first strike (novice), median turn | ≤ 8 | 6 / 6 | 6 / 6 ✅ | 6 / 6 ✅ |
| Pacing: skilled win turn, median | 50–110 | 85 / 83 | 67 / 64 ✅ | 67 / 64 ✅ |
| Tension: skilled wins with a close call | 15–60% | 11 / 0% | 5 / 0% ❌ | 5 / 0% ❌ (see Trial `raiders`) |
| Readability: strikes from unseen attackers | ≤ 35% | 13 / 11% | 11 / 12% ✅ | 11 / 12% ✅ |
| Advice works: guided novice has a mine by turn 30 | ≥ 80% | 0 / 0% | 95 / 95% ✅ | 95 / 95% ✅ |
| Responsiveness: worst End Turn in Node | ≤ 60 ms | 1409 / 3406 ms | 43.0 / 38.4 ms ✅ | 43.0 / 38.4 ms ✅ (`52.2 ms` solo `--quick --n 10`) |
| Desktop 1280px & phone layout + touch/autosave/goals/pinch/minimap/Trials UI (Chromium suites + `quality:check`) | all pass | dialogs unclickable; 4/8 phone, 6/8 desktop | 9/9 ✅ (69/69 quality checks) | **13/13 ✅** (70/70 quality checks; turn autosave + Resume banner, delete/export/import, Campaign Goals, New briefs + Weekly locks, ending replay, pinch-to-zoom, faction-aware minimap, offline PWA precache) |

Round 8 changed only `src/play/*`, `src/trials.js`, `sw.js`, and `tools/quality-check.mjs` (zero edits to `src/rules.js`), so the `n=20` bot numbers from Round 6 are exact and confirmed unchanged on a solo `--quick --n 10` run (`53.7 s`).

Checks for a human (bots can't judge these): how the one-tap Resume banner, Save delete/export/import, Campaign Goals checklist, New Campaign briefs, ending Play again flow, two-finger pinch-to-zoom, upgraded faction/Vorgath/danger minimap, and the 3 open Trials (`court`, `raiders`, `coffers`) feel on a real phone.

## Backlog (top first)
1. **Tension & Hollow Crown challenge:** open Trials `court` and `raiders` are
   ready on live GitHub Pages for your phone playtest verdict. Once decided
   (and with a garrison-aware skilled bot), tune Hollow Crown pressure cleanly.
2. **War Coffers playtest & balance:** evaluate your feedback on `?try=coffers`
   (whether Sun-Steel / Emergency Levy costs and cooldowns feel right).
3. **Harder Responsiveness bar (future):** End Turn passes `≤ 60 ms` (`43.0 / 38.4 ms`).
   Next hotspot if needed is `updateVisibility` (~3%).
4. **Compact war-table visual polish (future):** consider an optional subtle
   minimap legend tooltip or compact turn-recap breakdown in the Chronicle if
   players ask for deeper post-turn telemetry.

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
- Bug fixes found by bots, real-browser play, or independent review: 9/9 kept.
  Highest value per hour (Round 8 independent review caught off-canvas touch
  pointer leak, `.resume-card` CSS cascade override, unlocked Weekly Challenge
  controls, stale movement-field cache, and missing `sw.js` offline data JSONs).
- Performance with a reference-equivalence proof: 3/3 kept (now passes `≤ 60 ms`).
- Mobile layout, controls, and tactical clarity: 10/10 kept (Rounds 4–8: phone bar,
  compact dock, touch strike preview, mobile Undo, tab auto-focus, Council/Diplomacy
  previews & badges, Diplomacy promises/demands/memory, touch enemy inspect, map
  zoom/center + two-finger pinch-to-zoom, accurate Enemy Danger Zone on board &
  minimap, adaptive tap-to-dismiss toast, filterable Chronicle Log, faction/boss
  minimap). Directly noticeable in the first minutes on a phone.
- Feel and sound: 1/1 kept (Round 5 audio cues & soundscape).
- Opt-in Trials for core mechanic / new-decision ideas: 3/3 shipped cleanly
  (`court`, `raiders`, `coffers` — 3 of 4 max open slots used); 2 heavy variants
  rejected before shipping.
- Onboarding / goals / persistence / replayability: 8/8 kept (Round 8 added turn
  autosave + Resume banner + delete/export/import, Campaign Goals checklist, live
  New Campaign briefs, and ending-card Play again).
- Difficulty tuning without addressing AI structure: 0/4 (Round 3). Avoid.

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
  (`armedStrike`), tapping an out-of-reach visible target inspects (`touchInspect`),
  and every cancel path AND non-Field tab must clear or switch to Field.
- `sanitizeSlotName` caps names at 48 chars — keep combined Trial save names ≤ 48
  and export filename slugs compact (`≤ 26` chars) so re-imports never clip mid-turn.
- Never construct `AudioContext` on boot before a user gesture; wrap mixer setup in `try/catch`.
- Every modal `.dialog` needs `max-height: calc(100dvh - 2rem); overflow-y: auto;`,
  must block gameplay shortcuts while open, must close on `Escape` from inputs, and
  must dismiss active toasts on open.
- *(confirmed, Round 6→8)* When hiding Field-only chrome (`#glance`, `endingCard`)
  on non-Field tabs, audit every interaction that updates `#glance` or ends the
  game (including redo) so it switches `tab = 'field'` and calls `renderDock()`.
- *(confirmed, Round 6→8)* In zoomable boards, clamp `view.zoom` to `96 / baseTile`,
  guard `wheel` against `deltaY === 0`, re-clamp camera on `resize()`, and base
  minimap scale on `baseTile`.
- *(confirmed, Round 7→8)* Any tactical overlay (`dangerZone`) must mirror exact
  AI rules (`forcedMarchBonus`, `passFriendly` for marching Deadwalkers, 1-step
  `aiMoveToward` for non-marchers/living units) and include `state.seed`, unit
  `march`/`type`, and symmetric `isEnemy` in its cache key.
- *(confirmed, Round 7→8)* Always check `:root` CSS custom property names before
  referencing `var(--...)` in `play.css` — undefined vars silently turn badges transparent.
- *(provisional, Round 8)* Functions wired directly to `addEventListener('click', fn)`
  receive a `PointerEvent` as their first argument — guard optional string params
  with `typeof arg === 'string'` (caught visually on `openLoad`).
- *(provisional, Round 8)* Multi-touch `activePointers` trackers must clean up on
  `lostpointercapture`, off-canvas `window` `pointerup`/`pointercancel`, `blur`,
  and `visibilitychange`, and rebase `pinch.distance` on 3-to-2 finger lifts.
- *(provisional, Round 8)* Place `.card.<modifier>` styles after `.card` and responsive
  `@media .card` rules with `.card.<modifier>` specificity, and clear `board.clearMotion()`
  + `view.fieldKey`/`view.buildKey` on every campaign Load/Start.
- *(provisional, Round 8)* Wrap every `localStorage` read/write/remove in safe helpers,
  and ensure `sw.js` `APP_SHELL_ASSETS` precaches every `data/*.json` imported by `src/content.js`.

## Playtest notes
*(None yet — add your phone playtest reactions here with dates, e.g. "keep court", "drop raiders", "keep coffers", or feel notes.)*

## Trials (3 of 4 max open)
All trials are **OFF by default**, toggleable on a phone via **New campaign → Trials**
checkboxes or URL flags (`?try=court`, `?try=raiders`, `?try=coffers`, or comma-combined),
and isolate all saves (`olundar.deadwalker.trialSaveSlots`), autosaves
(`olundar.deadwalker.trialAutosave`), and personal records
(`olundar.deadwalker.trialRecords`) from normal progress.

| Trial | Switch | What changes | Measured (`--quick --n 10`, tune / hold) vs Default OFF (`n=10`, tune / hold) |
|---|---|---|---|
| **Vorgath's Court** | `?try=court` or New dialog | Vorgath holds within 6 tiles of the Bone Portal instead of wandering west; the climax is a true siege. | **OFF:** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/100%, Std win turn 65/66, Vorgath wander ~20.<br>**ON (`court`):** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/90%, Std win turn 92/86 (`0%` timeouts), Vorgath wander 4–5, Olundar kills Vorgath in 100% of wins. |
| **Frontier Marches** | `?try=raiders` or New dialog | From march #2 onward, waves rally on alternating north/south flank lanes and strike outlying Olundar holdings before Olundar Prime. | **OFF:** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/100%, Std win turn 65/66, close calls 11/0%.<br>**ON (`raiders`):** Skill gap 90/100%, Fairness 0/0% Chron · 0/10% Std, Hollow Crown 100/100% (`10%` close calls on hold), Std win turn 64/66, close calls 0/0%. |
| **War Coffers** | `?try=coffers` or New dialog | Unlocks two Council treasury orders (3-turn cooldown) to spend banked surplus: **Forge Sun-Steel** (`30 gold, 14 iron`: +2 attack this turn) and **Emergency Levy** (`30 food, 24 gold`: instant Spear Guard at Olundar Prime). | **OFF:** Skill gap 90/90%, Fairness 0/0% Chron · 10/10% Std, Hollow Crown 100/100%, Std win turn 65/66.<br>**ON (`coffers`):** Skill gap 100/90%, Fairness 0/0% Chron · 0/10% Std, Hollow Crown 90/90% (`22%` close calls on hold), Std win turn 65/62, worst End Turn 41.3/32.6 ms (`DETERMINISM: EXACT MATCH`). |

## Log
### Rounds 1–7 (condensed; details in git history and merged commits on `main`)
- **Rounds 1–4:** Built `eval/` (4 seeded bots + menu playthrough). Fixed boss counterblow portal bug, seeded upkeep roll, unclickable dialogs, `findPath` performance (`1.4 s → ~0.1 s`), actionable iron advice (`0% → 95%`), fresh map seeds, city `+1` stone/turn, end-of-campaign recap + personal records, and wrapped phone resource bar (`4/8 → 8/8`).
- **Round 5:** Compact phone header/dock, desktop `8/8` resources, touch tap-to-preview strikes, top-bar Undo + `Ctrl/Cmd+S`, per-command audio cues & soundscape, fixed `skilledTurn` vanguard cohesion freeze + `--quick`/`--trials` evaluator flags, shipped Trials `court` and `raiders`, and fixed 7 independent-review bugs.
- **Round 6:** Route-identical flat typed-array `searchFrom` optimization (Responsiveness `95.8 / 92.7 ms ❌ → 43.0 / 38.4 ms ✅` across 200 games, 0 route differences in 7,260 probes); auto-focus `Field` tab + Council/Diplomacy previews & alert badges + live Personal Records + coalition victory recap; touch enemy inspection with HP/ATK/RNG + `.seat-dawn` pills + map zoom/center controls; shipped Trial `coffers` (**War Coffers**); fixed 8 independent-review bugs.
- **Round 7 (merged to `main` in PR #167):** Wired Diplomacy promises/demands/memory, added AI-accurate Enemy Danger Zone (`!` / `T`) overlay, refined adaptive tap-to-dismiss toast & `All / War / Realm` Chronicle Log, and fixed 8 independent-review bugs.

### Round 8 — Turn Autosave & Save Transfer, Campaign Goals & Replay Flow, Pinch-to-Zoom & Tactical Minimap
Eliminated phone tab-eviction progress loss, cleared Backlog #4 (save delete/export/import), surfaced hidden Campaign Goals & scenario/difficulty descriptions with one-tap ending replay, and added native two-finger pinch-to-zoom plus a faction- and threat-aware tactical minimap.

**Kept (4 commits on `improve/round-8-autosave-feel-replay`):**
1. **Turn autosave, one-tap Resume banner, and save delete/export/import (`6a27c1e`):**
   Autosaves on every `endTurn` into isolated `olundar.deadwalker.autosave` (normal) or `TRIAL_AUTOSAVE_KEY` (`olundar.deadwalker.trialAutosave`, Trials), clears on campaign end, shows a non-intrusive one-tap **Resume turn N** banner on reload, and upgrades the Load modal with Autosave / Trial autosave, per-slot Export (`↓`) & Delete (`×`), and `.json` Import routing trial vs normal saves separately. Visually inspecting Chromium screenshots also caught `[object PointerEvent]` leaking into `openLoad(statusMessage)` before commit.
2. **Campaign Goals checklist, live New Campaign briefs, and ending replay buttons (`9d2f1cb`):**
   Surfaced `getObjectiveProgress(state)` as a live `✓`/`○` **Campaign goals** checklist on the Council tab; added live scenario & difficulty description briefs and recommended difficulty auto-selection in **New campaign**; replaced dead-end text on `endingCard()` with one-tap **Play again** (same scenario, difficulty, and active trials on a fresh seed — or locked seed for Weekly Challenge), **New campaign**, and **Load** buttons.
3. **Two-finger touch pinch-to-zoom, `pointercancel` safety, and smarter tactical minimap (`3eee1e6`):**
   Added smooth two-finger pinch-to-zoom on `#board` with tap-suppression until all fingers lift, plus `pointercancel` cleanup; fixed `paintMinimap()` (which previously painted hostile living units in Olundar gold and Vorgath identically to a Bone Thrall) to distinguish Olundar ready/spent, Pact allies, neutral living, hostile living, Deadwalkers, Vorgath (larger crimson-rimmed marker), revealed March Wave & Barrow Raid rings, and subtle crimson Danger Zone tint when `!` is active. Added quality check #70.
4. **Independent review fixes (`a464c8e`):**
   Separate skeptical `research` subagent reviewed `main..HEAD` without seeing our reasoning and caught 9 concrete issues, all fixed and locked in with behavioral + Chromium regression checks (70/70 quality checks, 13/13 Chromium tests):
   - Prevented ghost touch pointer leaks on off-canvas `pointerup`/`pointercancel`, `lostpointercapture`, and `visibilitychange`, and rebased `pinch.distance` on 3-to-2 finger lifts.
   - Moved `.card.resume-card` rules after `.card` and responsive `@media .card` so the bronze-gold accent stripe and compact spacing actually render.
   - Locked Difficulty/Map/Seed in **New campaign** when **Weekly Challenge** is selected so briefs and personal records match enforced Legion rules.
   - Added `board.clearMotion()` on New/Load/Play again and reset `view.fieldKey`/`view.buildKey` in `board.focus()` to eliminate bleed animations and stale movement overlays on current-turn reloads.
   - Normalized `readAutosave()`, added autosave clear (`×`) buttons, auto-cleared corrupt autosaves in Load dialog, wrapped all `localStorage` calls in safe error-handled helpers, synced victory Undo/Redo with autosave & Field tab, deduplicated the scenario Bone Portal goal on Council, fixed valid `<label>` HTML & import/export copy, distinguished Pact ally (`#79b8e6`) vs neutral living (`#d8c29a`) on the minimap, and precached all 8 missing `data/*.json` files in `sw.js` (`v180`) for offline PWA boot.

**Rejected:** None this round (all 3 candidates shipped cleanly after independent-review hardening).

**Process failures & improvement:**
- (a) Wiring `openLoad(statusMessage = '')` directly to `#loadTop`'s `click` event leaked `[object PointerEvent]` until visual screenshot inspection caught it.
- (b) Initial two-finger touch tracker relied only on `canvas` `pointerup`/`pointercancel` and `window.blur`, missing uncaptured off-canvas pointer lifts and `lostpointercapture`, and early `.resume-card` CSS was silently overridden by `.card` later in `play.css` — both caught by Independent Review.
- **Reusable fix & prediction:** Upgraded quality check #70 with behavioral transfer/objectives tests plus static guards for `typeof statusMessage === 'string'`, `lostpointercapture`/`visibilitychange`, `.card.resume-card` ordering, `board.clearMotion()` + `view.fieldKey` resets, safe storage helpers, and complete `sw.js` JSON precaching. Prediction: next round, touch gestures, save/load dialogs, and offline PWA installs will remain leak-free and visually faithful across phones.

**Round 8 total gain:** High player-facing gain — protects mobile sessions against tab eviction with one-tap Resume & full save transfer, turns campaign objectives and replays into crisp one-tap flows, brings native pinch-to-zoom and a real faction/threat tactical minimap to phones, and fixes offline PWA JSON precaching.

## Decisions for me
*(None right now — all 3 open Trials (`court`, `raiders`, `coffers`) remain off by default awaiting your phone playtest verdict.)*
