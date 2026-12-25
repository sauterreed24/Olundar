# Olundar: Deadwalker Strategy Prototype

A lightweight, turn-based exploration, survival, diplomacy, and war strategy game prototype set in **Olundar**. The player commands Olundar, a Roman-period-inspired civilization facing a spreading undead empire called the **Deadwalkers**.

The prototype is intentionally dependency-light: plain HTML, CSS, and modern JavaScript modules. It is designed to run in a browser, scale down to older phones, and remain easy to port later to a PWA or app-store shell.

## Play on GitHub

The `main` branch is configured to deploy the static game through GitHub Pages at:

<https://sauterreed24.github.io/Olundar/>

The deployment workflow runs `npm run quality:check` before publishing, then uploads the dependency-free browser app directly from the repository root. GitHub Pages must be enabled for the repository; on plans that do not support Pages for private repositories, the repo must be public before this URL can serve the game.

## What is playable now

- Turn-based movement, attacking, training, construction, economy, diplomacy, and enemy AI.
- **War banners:** every fighting company needs one. You start with seven, and each new kind of hall and each tier of the capital adds one, so an army is a dozen companies you know by name rather than a crowd.
- **Rout:** a company that fells a foe may march and strike once more that turn. Soften the line, finish it, and roll it up.
- **Arms:** spend wood, iron, and gold to re-arm a company for good, up to three times.
- **The Crown wanes:** Vorgath waits near the Bone Portal and grows weaker with every deadwork you raze and captain you fell.
- **The Long Night:** from a set turn (85 on Standard) each march is stronger than the last, so an unfinished war gets worse.
- **Laurels:** first blood, the first razed deadwork, and every march captain you fell let you choose one of three lasting strengths. Fifteen laurels across three schools make each campaign grow differently.
- **March captains:** each march follows a named captain with a trait that strengthens the dead around it. Break the captain and the wave weakens.
- **Pincers and war arts:** a melee blow lands for +2 when a friend stands on the foe's far side, and every company knows one war art (Shield Bash, Set Spears, Pinning Volley, Strike and Wheel, Firepot, Mend Works, Mark Quarry). Previews show exactly what will happen.
- **Standing orders:** send a company, or the whole army, across several turns; let scouts explore; post sentries. They stop and ask for you when a foe draws near.
- **Opening coach:** short tips in the dock lead a first campaign through its opening turns, and can be hidden.
- **The March of the Hollow Crown:** the Deadwalkers gather menace and periodically dispatch escalating, telegraphed marches directed at Olundar Prime, conscripting their eastern horde and reinforcing from the nearest deadwork so ignoring the war is fatal and harder difficulties bite sooner.
- **Barrow raids:** small bands of grave-dead claw out of old barrows a few tiles from Olundar Prime in the opening turns (turn 5 on Standard). Each raid is announced a turn ahead, and its barrow is marked on the map, so the first fights come long before the main march.
- **Every company can take one step:** a unit can always move one tile onto passable ground by spending its whole move. Before, blight (3 movement for the living) and marsh (3) were closed to every 2-move unit, so infantry, archers, and onagers could never reach the portal.
- **War plan:** once the opening is done, a card in the dock and the Council names one goal, from building the realm to breaking the Bone Portal. It shows how far along you are, rings the target on the board, and has a button that takes the next step. You still do the fighting.
- **The Last March:** killing Vorgath opens the Bone Portal to attack, but it also sets the horde loose. The surviving dead turn on Olundar Prime, and the Portal pours out more while it tears itself apart. Break it, or hold Olundar Prime until it is gone. The war clock counts the nights left. No new deadwork rises, and grave-blight withers wherever none still feeds it.
- **Home fights back:** Olundar Prime and every finished watchtower shoot the nearest dead each night. Select one, or place a tower, to see the ground it covers.
- **A reason to leave a guard:** after the early raids, barrows keep opening near home, and larger armies wake larger bands.
- **The gates hold once:** the first blow that would take Olundar Prime leaves it standing at 15 HP and arms two levies, so you get one turn to answer.
- **Pacts keep the road:** the living houses let marches pass, and only a house sworn to you by Survival Pact fights them.
- **March waves:** each march gathers at a rally point on the road about nine tiles from Olundar Prime. When most of it has arrived, or after eighteen turns, it surges on the capital together. A red standard marks the rally point with a "gathers 3/5" count, and the war clock tracks it, so you can break a wave before it masses. A large standing army draws a larger march, and a wall of archers draws armored grave knights. Far from the capital, the marching dead cover an extra tile a turn.
- **Battlefield motion:** the camera glides to the next unit or event instead of cutting. Each turn opens on a banner that names the night's main event. Struck units topple into dust. Razed buildings sink and crumble. Heavy blows shake the board. All of it is off under reduced motion.
- **A 3D war table:** the valley is a modelled table seen from above: sculpted ground, water, forests, a parchment fog that rolls back as you scout, and a miniature for every company and building. Labels, health bars, routes, and forecasts are drawn over it. The picture steps itself down on devices that cannot keep up, slows when nobody touches it, and falls back to the older flat board where WebGL is missing (or with `?board=flat`).
- **March, then strike:** a fighting company that moves into reach of a foe keeps its attack for that turn, so you can close and hit instead of handing the enemy a free blow. Each unit moves once per turn. Engineers still spend their order when they move.
- **Cavalry charge:** Equite Cavalry that ride 2 or more tiles before striking hit for +2. Spears still punish them.
- **Counterblows:** a defender that survives a melee blow strikes back at half strength. Archers and onagers firing from beyond arm's reach are safe. The attack preview shows the blow you will take back, and whether it would kill your unit.
- **Field ranks:** blows and kills earn experience. Units rise to Veteran, Elite, and Legend, gaining attack and max HP with each rank. A rank badge appears on the figure, and the unit card shows progress to the next rank.
- **Spoils of war:** killing the dead pays grave-goods (gold, wood, iron), and razing Bone Pits, Grave Forges, and Necropolises pays a larger cache.
- **The enemy turn plays out:** after End Turn, every enemy strike replays in order, with a lunge or arrow, the impact, the wound, and any counterblow. The turn notice sums up the wounds your line took.
- **Rally healing:** wounded living units recover when resting beside friendly cities and outposts (and faster near a Sun Shrine), so attrition becomes a rotate-and-heal rhythm instead of a one-way death spiral.
- Campaign setup with named scenarios, editable seeds, and difficulty presets that change resources, Deadwalker spawn cadence, and the timing, size, and growth of marches on Olundar.
- A War Council panel that turns current campaign state into readable priorities, pressure indicators, and next-step guidance.
- A Deadwalker Intent panel that telegraphs the next spawn surge, the countdown and size of the next march on Olundar, and how many dead are already marching on the capital.
- A compact First Six Turns guide that teaches the opening scout, engineer, training, iron, diplomacy, and Deadwalker-front priorities from live campaign state.
- Siege Operations that track midgame victory work: onagers, survival pacts, Deadwalker strongholds, Vorgath, and the Bone Portal.
- Crisis Council events for refugee caravans, thin granaries, night raids, and emergency councils, with rulings that change resources, morale, population, troops, fortifications, or relations.
- Chained crisis aftermaths that turn earlier hard rulings into delayed petitions, public strain, diplomatic memory, repairs, or battlefield opportunities.
- Aftermath Missions that place crisis follow-through tasks on the map, such as escort roads, repair scars, raider trails, and accord routes, with visible site art, focus controls, route previews, focused route overlays, dispatch actions, result banners, searchable, sortable, collapsible route/ruling-grouped, and type-filtered completed archives, ruling reward summaries, map refocus, site receipts, route chains, origin-ruling labels, and terrain-specific rewards.
- Campaign recap overlay for victory, defeat, and imported saves with stats, objective milestones, and practical next steps.
- Diplomacy Ledger that keeps contacts, pacts, trade, aid, pressure, and rivalries visible over long campaigns.
- Diplomatic Memory that tracks promises, grievances, and fulfilled pact commitments so long wars have political continuity.
- Faction-specific promises for Dawnward wall guards, Veyr war caravans, and Mireclan marsh routes, each with distinct costs, effects, and delayed follow-through demands.
- Living-faction war aims that make Dawnward, Veyr, and Mireclan behavior visible before any Survival Pact.
- Pact-based allied field orders for defending Olundar roads, reinforcing the capital, or harassing Deadwalker structures.
- Compact strategic map lenses for blight, roads, supply reach, Survival Pact vision, and aftermath mission targets.
- Fog of war with visible and previously revealed states.
- Procedural topography: plains, forests, hills, mountains, rivers, marshes, ruins, roads, and grave-blight.
- Terrain effects: movement cost, sight bonuses/penalties, defense, resource logic, blight attrition, and road logistics.
- Attack forecasts that show damage, range, target HP, terrain/fortify defense, siege bonuses, and portal reformation before the player commits.
- Last Strike combat feedback that summarizes the attacker, target, damage, HP change, portal reformation, and a visible impact marker on the struck map tile.
- Player units: Pathfinder Scout, Shield Legionary, Spear Guard, Archer, Equite Cavalry, Field Engineer, and Onager Crew.
- Buildings: City Center, Farms, Lumber Camps, Mines, Barracks, Archery Yard, Stable, Workshop, Watchtower, Walls, Roads, Shrine, and Outpost.
- Building upgrades that increase durability, vision, income, training capacity, and city housing without adding tedious micromanagement.
- Deadwalker civilization: Bone Portal, Bone Pits, Grave Forges, Necropolises, Bone Thralls, Corpse Archers, Grave Knights, and Vorgath the Hollow Crown.
- Diplomacy with the Dawnward League, Veyr Dominion, and Mireclan Holds.
- Named local campaign save slots, legacy quick-save loading, plus exportable and importable JSON save files.
- Optional procedural audio cues and a low-volume ambient bed, enabled only after the player turns audio on.
- Player settings for audio volume, reduced motion, and compact/standard/expanded map scale.
- Installable PWA shell with web app manifest, maskable icon, and service-worker app-shell caching for offline reloads.
- Upgraded light imperial war-table presentation with bright parchment fog, Civilizations-style terrain color, marble/vellum panels, bronze/crimson/lapis UI materials, tactical sprites with shields, weapons, cavalry silhouettes, siege gear, Deadwalker glow, richer buildings, terrain relief, and a vector reference sprite sheet at `assets/sprites/olundar-sprite-sheet.svg`.
- GitHub Pages deployment through `.github/workflows/pages.yml` so the latest `main` build can be played in a browser from GitHub.
- `npm run quality:check` gate covering syntax, data integrity, map generation, campaign setup, named save slots, save-file import, audio cue budgets, player settings, PWA shell integrity, GitHub Pages deployability, enhanced canvas sprite rendering, onboarding guidance, campaign recaps, diplomacy ledger behavior, diplomatic memory, faction-specific promises and follow-through demands, living-faction war aims, allied field orders, crisis rulings, aftermaths, aftermath mission chains, canvas site markers, focus controls, route previews, focused route overlays, mission dispatch actions, result banners, mission outcome archives, archive type filters, archive text search, archive sort controls, archive route and ruling grouping, archive reward summaries, archive detail toggles, archived-site map focus, completed-site receipts, terrain rewards, strategic map lenses, advisor logic, pathing, training, construction, upgrades, combat forecasts, Last Strike combat impact feedback, portal rules, and a 24-turn simulation.

## Run it locally

```bash
npm run quality:check
npm start
```

Then open the local URL printed by the server, usually `http://localhost:4173`.

No package install is required because this prototype has no third-party runtime dependencies.
Browsers that support installation will expose an **Install** button after the app is eligible; the service worker keeps the app shell available for offline reloads after the first visit.

## Controls

The campaign opens on a 3D table of square tiles. Your companies stand along the near edge, orders are in the panel on the right (at the bottom on a phone), and **End turn** sits below it.

- Click one of your units. Pale gold squares are the legal moves. Click one to move. Orange ground is in enemy reach.
- Move a soldier next to a foe, then click its red square to strike in the same turn. Fortify instead to end its order.
- Click an enemy outlined in red to attack. The preview shows the damage you deal and any counterblow you will take back. Soften the line with archers, then finish with infantry.
- Watch for a green barrow marked "rises next turn". Grave-dead come out of it and march on the capital. Kill them for spoils and experience.
- Click a city or camp to train. An engineer can place a building, then click a green square.
- Click known ground beyond the gold squares to march there over several turns. Hold `Shift` to send the whole army. On touch, the first tap shows the route and the second sets out.
- Press `G` to stand sentry and `X` to explore. The unit card has the same buttons, and **Cancel standing order**.
- Use a war art from its strip on the unit card, or press **Aim on the map** and pick a foe.
- When a laurel waits, choose it from the draft, or decide later from the dock or the Council.
- Press `N` for the next ready unit. Press `E` to end the turn. If anyone is still ready, press `E` again to confirm, or press `Shift + E` to end it at once.
- Drag the map to look around. Arrow keys pan. `Ctrl/Cmd+Z` undoes the last order.
- The **War plan** button carries out the step it names: a building, a recruit, or the whole army's march. `Undo` takes it back, and **Hide tips** puts the card away.
- Use the dock tabs for the war council, diplomacy, and the message log.

- Click an Olundaran unit, then click a tile to move.
- Select an Olundaran unit and hover or click a visible hostile target to preview damage, range, and target HP.
- Click a visible hostile unit or building in range to attack.
- After an attack, read **Last Strike** in Orders and use the highlighted map tile to confirm exactly what was hit.
- Select an engineer and choose a building order, then click the engineer’s tile or an adjacent valid tile.
- Select a city or military building to train units.
- Select an Olundaran building to upgrade it when resources allow.
- Pull wounded units back beside a city or outpost (a Sun Shrine heals faster) and hold them clear of the enemy to rally and recover HP between turns.
- Watch the **Deadwalker Intent** panel for the countdown and size of the next march on Olundar Prime, then position walls, towers, and reserves before it lands.
- Press `N` or click **Next Unit** to cycle to the next ready unit.
- Press `E` to end the turn; if units are idle, press `E` again or use `Shift + E` to confirm.
- Click **New** to choose a scenario, difficulty, and seed.
- Press `Esc` to cancel building or aiming, then to deselect.
- Click **Save** or **Load** to manage named campaign slots.
- Click **Import save file** or **Import JSON** in the save manager to load an exported campaign on the current device.
- Imported campaigns open a recap with the current status, milestones, and best next moves.
- Use the **Map lens** controls above the canvas to inspect normal terrain, blight, roads, supply reach, alliance vision, and active aftermath missions.
- When the **Crisis Council** appears, choose one ruling per event; some rulings create delayed aftermath cards a few turns later, unaffordable choices are disabled, and recent rulings stay visible for a few turns.
- When **Aftermath Missions** appear, use **Focus** on a mission card or the Missions lens to inspect the marked site; route previews name the recommended unit, whether it can complete the task this turn, **Unit** jumps to that unit, and **Dispatch** moves it immediately when the route is reachable; focused missions draw a revealed map route from the unit to the target; completed dispatches show a compact result banner with the reward and follow-up marker when one opens; the completed list can switch between recent outcomes and older archived outcomes, archive outcomes can be filtered by repair, escort, raid, or accord site type, searched by text/turn/reward, sorted newest-first or oldest-first, and grouped by route chain or origin ruling; grouped archives can switch between full details and summary-only review, ruling groups keep compact reward and follow-up marker totals visible, **Copy chronicle** copies that exact filtered review as plain text, **Site** refocuses a completed outcome on the Missions lens, and the tile panel shows the completed-site receipt; camps, raider sites, accord waystations, and repair scars have distinct map art, some routes reveal a second waypoint, and each site pays a terrain-specific reward.
- The Diplomacy Ledger shows relation posture, war aims, active accords, recent diplomatic outcomes, and action availability for every living civilization.
- Diplomatic Memory inside the ledger shows promises, grievances, and fulfilled pact commitments that affect advice.
- Faction Promises inside the ledger let Olundar make one-time civilization-specific commitments: guard Dawnward walls, fund Veyr caravans, or scout Mireclan marsh routes.
- Promise Demands can appear a few turns after a faction promise; answer them to deepen trust and gain practical help, or ignore them to save resources and accept a recorded grievance.
- Survival Pacts unlock field orders that steer allied AI without direct unit micromanagement. Each active pact keeps its own field-command card. Defend Roads and Reinforce Capital draw a bronze intercept lane when a pact ally is moving to block a known Deadwalker march.
- **Send Hostage Tribute** spends gold, food, and one city envoy. Three turns later that civilization musters a company under its own banner, unless rivalry voids the exchange.
- Select a Rally Banner, or a unit inside its radius, to see the laurel healing ring. Wounded unit dossiers say how much they will rally, or why they will not.
- Press `Ctrl/Cmd + S` to quick-save into the active named slot.
- Press `Ctrl/Cmd + L` to open the load slots panel.
- Click **Audio Off/On** to opt into lightweight audio feedback.
- Click **Settings** to adjust volume, motion, and map scale for the current device.
- Click **Install** when your browser offers it to add Olundar to the device.

## Main objective

Explore through fog, survive the Deadwalker expansion, build a war economy, use diplomacy wisely, kill **Vorgath the Hollow Crown**, and then destroy the **Bone Portal**. The portal reforms if attacked before Vorgath is slain.

## Project structure

```text
olundar_game/
  .github/
    workflows/pages.yml
  index.html
  manifest.webmanifest
  package.json
  README.md
  DESIGN.md
  sw.js
  assets/
    icons/olundar-icon.svg
    sprites/olundar-sprite-sheet.svg
  src/
    content.js       # units, buildings, terrain, factions, costs, objectives
    audio.js         # opt-in procedural cues and ambient audio
    map.js           # deterministic world generation and topology helpers
    laurels.js       # campaign boons: offers, drafts, and ownership
    orders.js        # standing orders: marches, army marches, exploring, sentries
    plan.js          # the War Plan: what stage the war is in, and its next step
    rules.js         # game state, fog, movement, combat, economy, AI, diplomacy
    render.js        # canvas terrain, sprites, fog, minimap, UI descriptions
    main.js          # browser UI/event loop
    pwa.js           # install prompt and service-worker registration
    saveTransfer.js  # exported JSON save import helpers
    settings.js      # player comfort settings and map-scale presets
    style.css
    play/            # the shipped page: main.js, panels.js, play.css, and the flat fallback board.js
    table/           # the 3D table: ground, scenery, buildings, figures, overlay, portraits
  vendor/            # three.js and the two typefaces, with licences
  data/              # units, buildings, difficulty, warcraft (laurels, arts, captains)
  eval/              # bot evaluator and real-browser playthrough
  tools/
    serve.mjs
    quality-check.mjs
```

## Quality gate

`npm run quality:check` is deliberately more than a syntax check. It validates that the game is structurally playable before changes are accepted:

- JavaScript syntax parse check.
- Content table consistency.
- Campaign essentials exist.
- Scenario and difficulty presets apply resources, metadata, starting units, and Deadwalker cadence.
- Named save slots sanitize names, preserve campaign metadata, sort by save time, update existing slots, and ignore corrupt storage.
- Exported JSON save files import into named save slots and reject incompatible versions.
- Procedural audio cues stay browser-safe, distinct, and lightweight.
- Player settings normalize audio volume, motion, and map-scale choices.
- PWA manifest, icon, install prompt wiring, service worker, and app-shell cache reference real files.
- GitHub Pages workflow must publish the static app from `main` only after the quality gate passes.
- Canvas renderer must keep parchment fog, an imperial campaign-map frame, polished terrain relief, unit kit silhouettes, Deadwalker glow, and building detail visible without external assets.
- The First Six Turns guide appears at campaign start and updates from real construction, training, iron, contact, and Deadwalker evidence.
- Campaign recaps summarize active imports, victories, defeats, objective milestones, and after-action advice from live state.
- Diplomacy ledger entries track uncontacted civilizations, active pacts/trade, aid or pressure history, duplicate accord prevention, and rivalries.
- Diplomatic memory must survive old saves, summarize promises and grievances, and record fulfilled field-order commitments.
- Faction-specific promises must be one-time, affordable-only commitments with distinct Dawnward, Veyr, and Mireclan campaign effects, delayed demand choices, and grievance follow-through.
- Living-faction war aims must appear in diplomacy and steer pre-pact AI defense, raiding, or scouting.
- Allied field orders must be pact-gated and steer allied AI toward reinforcement or Deadwalker harassment.
- Crisis Council events stay out of the first-turn opening, then trigger from live famine, contact, Deadwalker, and coalition pressure; rulings must spend costs once, create real campaign consequences, and schedule delayed aftermaths that resolve only once.
- Aftermath missions must be generated by selected aftermath rulings, appear on the Missions lens with distinct canvas site markers and card-level focus controls, preview the recommended eligible unit and same-turn reachability, draw a focused route overlay from revealed path data, dispatch reachable missions through the normal movement rule path, show a compact result banner after dispatch, keep aged-out completed outcomes reviewable through archive, site-type filters, text search, newest/oldest sorting, route-chain grouping, origin-ruling grouping with reward/follow-up summary rows, and grouped archive detail toggles, refocus completed archive sites on the map with a tile-panel receipt, complete through unit movement, expose spawned sites and route-chain steps, preserve the ruling that created each field task, and pay terrain-specific rewards.
- Strategic map lenses must expose revealed blight, roads, Olundar supply reach, and pact ally vision without breaking fog of war.
- Siege Operations stay out of the first-turn opening, then track onagers, pacts, revealed strongholds, and stronghold destruction rewards.
- War Council and objective progress reflect early strategic pressure.
- Strategic path from Olundar toward the portal front exists.
- Training deducts resources and musters a unit.
- Construction validates placement and completes.
- Building upgrades spend resources and improve long-term planning.
- Combat forecasts match real attack damage without mutating state.
- Successful attacks must expose readable Last Strike feedback and canvas impact markers.
- Combat damages units and enforces the boss-before-portal rule.
- Deadwalker marches dispatch on schedule, tag the horde to hunt Olundar Prime, respect their difficulty size cap, and deliver real pressure to the capital.
- Deadwalker pressure scales coherently with difficulty: marches arrive sooner on harder presets, and a neglected capital falls sooner on Hollow Crown than on Chronicle.
- Pact allies on Defend Roads or Reinforce Capital preview an intercept lane toward a marching thrall, and allies without a pact do not.
- Wounded living units rally and heal near friendly havens and completed Rally Banners, clamp exactly to max HP, and gain nothing from resting in the open. Dossiers forecast that heal, or name blight, enemy contact, or missing cover as the reason it will not happen.
- The mission archive chronicle follows the active filter, sort, and grouping, includes reward totals, and stays readable when no tasks match.
- Hostage tribute spends gold, food, and population, blocks a second gift while one is on the road, musters the promised allied company on the due turn, and voids that company if the faction becomes a rival.
- Every discovered Survival Pact gets its own field-command card.
- A 24-turn simulation keeps state invariants stable.
- Source files contain no TODO/FIXME leftovers.

## Suggested next production steps

1. Mark the map tile where a hostage company will arrive on the turn before it musters, so the delay is a place as well as a ledger line.
2. Give Dawnward, Veyr, and Mireclan troops their own formation silhouettes instead of a recolored Olundaran kit.
3. Let a revealed Grave Forge read as hotter than a Bone Pit even through parchment fog, using the forge ember rather than only the shared necrotic glow.
