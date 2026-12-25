import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AMBIENT_TILE_FADE_SECONDS, AUDIO_CUES, MUSIC_CROSSFADE_SECONDS, ambientTileTargetsForContext, audioCueForCommand, musicLayerTargetsForMode, validateAudioCueRegistry } from '../src/audio.js';
import { BUILDING_TYPES, CAPTAIN_TRAITS, COSMETICS, CRISIS_AFTERMATH_EVENTS, CRISIS_EVENTS, DIFFICULTY_PRESETS, DIPLOMATIC_PROMISES, FIELD_ORDERS, LAURELS, MAP_HEIGHT, MAP_LENSES, MAP_WIDTH, SCENARIOS, SUN_EDICTS, TERRAIN, UNIT_TYPES, WAR_AIMS, WAR_ARTS, getContentBundle } from '../src/content.js';
import { dataFilesExist, loadContentSync } from '../src/engine/content-loader.js';
import { validateContentSchema } from '../src/engine/entity-factory.js';
import {
  Command,
  CommandHistory,
  attackCommand,
  armyMarchCommand,
  buildCommand,
  laurelCommand,
  standingOrderCommand,
  warArtCommand,
  getCommandHistory,
  moveCommand,
  trainCommand
} from '../src/engine/commands.js';
import { makeRng } from '../src/map.js';
import { RECORDS_KEY, fallCause, noteCampaignEnd, parseRecords, recordKey, recordsFor, recordsStorageKey } from '../src/records.js';
import { TRIAL_AUTOSAVE_KEY, TRIAL_RECORDS_KEY, TRIAL_SAVE_SLOTS_KEY, isTrialGame, parseTrialIds, trialsFromSearch } from '../src/trials.js';
import { referenceFindPath } from '../eval/reference/find-path.mjs';
import { DEFAULT_SETTINGS, MAP_SCALE_PRESETS, MOTION_MODES, normalizeSettings, validateSettingsConfig } from '../src/settings.js';
import { DEFAULT_COSMETIC_PROFILE, cosmeticStyleForUnit, normalizeCosmeticProfile, readCosmeticProfile, saveCosmeticProfile, setSelectedCosmetics, updateCosmeticProfileFromState, validateCosmeticsConfig } from '../src/cosmetics.js';
import {
  addBuilding,
  addUnit,
  attackBuilding,
  attackOptionsFor,
  attackUnit,
  canAfford,
  canBuildOn,
  createGame,
  deserializeState,
  endTurn,
  findPath,
  forecastBuildingAttack,
  attackOf,
  canEnter,
  forecastUnitAttack,
  getCampaignRecap,
  getChallengeLeaderboardExport,
  getAftermathMissions,
  getCrisisCouncil,
  getDeadwalkerCampaign,
  getDiplomacyLedger,
  getEndTurnWarnings,
  getFirstTurnsGuide,
  getObjectiveProgress,
  getReadyOlundarUnits,
  getSiegeOperations,
  getStrategicMapLens,
  getWarCouncil,
  getIronRoute,
  getWeeklyChallenge,
  isTileSupplied,
  isRevealed,
  isVisible,
  makeDiplomaticPromise,
  moveUnit,
  performDiplomacy,
  resolvePromiseDemand,
  resolveCrisis,
  serializeState,
  setFieldOrder,
  startConstruction,
  armCompany,
  bannerStatus,
  BASE_BANNERS,
  portalNightsLeft,
  startTraining,
  trainingQueueLimit,
  tileAt,
  upgradeBuilding,
  updateVisibility,
  unitAt,
  issueSunEdict,
  effectiveMoveRange,
  predictBlightFuseTiles,
  getMarchAssaultVectors,
  getCoalitionInterceptLanes,
  getRallyForecast,
  formatCampaignChronicle,
  unitRank,
  getMarchWaves,
  forecastWarArt,
  useWarArt,
  warArtStatus,
  strikeModifiers,
  homeWatchFor
} from '../src/rules.js';
import { dangerZone, movementField, plannedYieldLabel } from '../src/play/board.js';
import { chooseLaurel, offerLaurel, pendingLaurel } from '../src/laurels.js';
import { armyMarch, endTurnWithOrders, planMarch, setStandingOrder } from '../src/orders.js';
import { followWarPlan, getWarPlan, HOME_GUARD, hostGoal } from '../src/plan.js';
import { createSaveSlot, defaultSaveSlotName, parseSaveSlots, removeSaveSlot, serializeSaveSlots, upsertSaveSlot } from '../src/saveSlots.js';
import { importSaveSnapshot, importedSlotName } from '../src/saveTransfer.js';
import { MOD_PACK_TYPE, createModPackArchive, parseModPackArchive } from '../src/mod-packs.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const failures = [];
const checks = [];

function check(name, fn) {
  checks.push({ name, fn });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function listFiles(dir, suffixes = ['.js', '.mjs']) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const file = path.join(dir, entry);
    const stat = statSync(file);
    if (stat.isDirectory()) out.push(...listFiles(file, suffixes));
    else if (suffixes.includes(path.extname(file))) out.push(file);
  }
  return out;
}

function readProjectFile(relativePath) {
  return readFileSync(path.join(root, relativePath), 'utf8');
}

function webPathExists(webPath) {
  if (webPath === './' || webPath === '/') return true;
  const cleanPath = webPath.replace(/^\.\//, '').replace(/^\//, '');
  return existsSync(path.join(root, cleanPath));
}

function parseServiceWorkerAssets(text) {
  const match = text.match(/const APP_SHELL_ASSETS = (\[[\s\S]*?\]);/);
  if (!match) throw new Error('Service worker asset list missing.');
  return JSON.parse(match[1]);
}

function memoryStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    }
  };
}

check('source files parse under Node', () => {
  for (const file of listFiles(root)) execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
});

check('content tables are internally consistent', () => {
  for (const [id, unit] of Object.entries(UNIT_TYPES)) {
    assert(unit.id === id, `Unit ${id} has mismatched id.`);
    assert(unit.hp > 0 && unit.move > 0 && unit.sight > 0, `Unit ${id} has invalid stats.`);
    assert(unit.range >= 1 && unit.attack >= 0, `Unit ${id} has invalid combat.`);
    assert(Number.isInteger(unit.trainTurns) && unit.trainTurns > 0, `Unit ${id} train turns invalid.`);
  }
  for (const [id, building] of Object.entries(BUILDING_TYPES)) {
    assert(building.id === id, `Building ${id} has mismatched id.`);
    assert(building.hp > 0, `Building ${id} needs hp.`);
    for (const unitType of building.trains) assert(UNIT_TYPES[unitType], `Building ${id} trains missing unit ${unitType}.`);
    if (building.rally) {
      assert(Number.isInteger(building.rally.heal) && building.rally.heal > 0, `Building ${id} rally heal must be positive.`);
      assert(Number.isInteger(building.rally.radius) && building.rally.radius > 0, `Building ${id} rally radius must be positive.`);
    }
  }
  for (const [id, terrain] of Object.entries(TERRAIN)) {
    assert(terrain.id === id, `Terrain ${id} has mismatched id.`);
    assert(typeof terrain.move === 'number', `Terrain ${id} missing movement.`);
    assert(typeof terrain.passable === 'boolean', `Terrain ${id} passable must be boolean.`);
  }
  for (const [id, difficulty] of Object.entries(DIFFICULTY_PRESETS)) {
    assert(difficulty.id === id, `Difficulty ${id} has mismatched id.`);
    assert(difficulty.name && difficulty.text, `Difficulty ${id} needs player-facing text.`);
    for (const key of ['startTurn', 'thrallEvery', 'archerEvery', 'knightEvery', 'outpostEvery']) {
      assert(Number.isInteger(difficulty.deadwalker[key]) && difficulty.deadwalker[key] > 0, `Difficulty ${id} has invalid ${key}.`);
    }
  }
  for (const [id, scenario] of Object.entries(SCENARIOS)) {
    assert(scenario.id === id, `Scenario ${id} has mismatched id.`);
    assert(scenario.name && scenario.seed && scenario.text, `Scenario ${id} needs name, seed, and text.`);
    assert(DIFFICULTY_PRESETS[scenario.difficultyId], `Scenario ${id} references missing difficulty.`);
    for (const unit of scenario.units || []) assert(UNIT_TYPES[unit.type], `Scenario ${id} starts with missing unit ${unit.type}.`);
    for (const building of scenario.buildings || []) assert(BUILDING_TYPES[building.type], `Scenario ${id} starts with missing building ${building.type}.`);
    for (const patch of scenario.terrainPatches || []) {
      assert(Number.isInteger(patch.x) && Number.isInteger(patch.y) && patch.x >= 0 && patch.y >= 0 && patch.x < MAP_WIDTH && patch.y < MAP_HEIGHT, `Scenario ${id} has invalid terrain patch coordinates.`);
      assert(TERRAIN[patch.terrain], `Scenario ${id} references missing terrain ${patch.terrain}.`);
    }
    for (const relocation of scenario.relocations || []) {
      assert(['dawn', 'veyr', 'mire', 'dead'].includes(relocation.faction), `Scenario ${id} has invalid relocation faction.`);
      assert(Number.isInteger(relocation.x) && Number.isInteger(relocation.y) && relocation.x >= 0 && relocation.y >= 0 && relocation.x < MAP_WIDTH && relocation.y < MAP_HEIGHT, `Scenario ${id} has invalid relocation coordinates.`);
      assert(TERRAIN[relocation.terrain], `Scenario ${id} relocation references missing terrain ${relocation.terrain}.`);
    }
    if (scenario.deadwalkerMarch) {
      for (const key of ['firstTurn', 'interval', 'size', 'growth', 'cap']) {
        assert(Number.isInteger(scenario.deadwalkerMarch[key]) && scenario.deadwalkerMarch[key] > 0, `Scenario ${id} has invalid march ${key}.`);
      }
    }
    assert(Array.isArray(scenario.victoryConditions) && scenario.victoryConditions.length > 0, `Scenario ${id} needs victory conditions.`);
    for (const condition of scenario.victoryConditions) {
      assert(condition.id && condition.type && condition.label && condition.text, `Scenario ${id} has incomplete victory condition metadata.`);
      if (condition.target !== undefined) assert(Number.isInteger(condition.target) && condition.target > 0, `Scenario ${id} victory condition ${condition.id} has invalid target.`);
    }
  }
  for (const [id, order] of Object.entries(FIELD_ORDERS)) {
    assert(order.id === id, `Field order ${id} has mismatched id.`);
    assert(order.name && order.text, `Field order ${id} needs player-facing text.`);
  }
  for (const [id, promise] of Object.entries(DIPLOMATIC_PROMISES)) {
    assert(promise.id === id, `Diplomatic promise ${id} has mismatched id.`);
    assert(['dawn', 'veyr', 'mire'].includes(promise.factionId), `Diplomatic promise ${id} has invalid faction.`);
    assert(promise.name && promise.text && promise.preview, `Diplomatic promise ${id} needs name, text, and preview.`);
    assert(Number.isInteger(promise.relation) && promise.relation > 0, `Diplomatic promise ${id} needs positive relation.`);
    assert(Number.isInteger(promise.memory) && promise.memory > 0, `Diplomatic promise ${id} needs positive memory.`);
    assert(promise.cost && typeof promise.cost === 'object', `Diplomatic promise ${id} needs a cost object.`);
    for (const [resource, amount] of Object.entries(promise.cost)) {
      assert(['food', 'wood', 'stone', 'iron', 'gold', 'influence', 'morale'].includes(resource), `Diplomatic promise ${id} has unknown cost ${resource}.`);
      assert(Number.isInteger(amount) && amount >= 0, `Diplomatic promise ${id} has invalid ${resource} cost.`);
    }
    const demand = promise.demand;
    assert(demand && demand.id && demand.name && demand.text && demand.preview, `Diplomatic promise ${id} needs a follow-through demand.`);
    assert(Number.isInteger(demand.delay) && demand.delay > 0, `Diplomatic promise ${id} demand needs a positive delay.`);
    assert(Number.isInteger(demand.relation) && demand.relation > 0, `Diplomatic promise ${id} demand needs positive relation.`);
    assert(Number.isInteger(demand.memory) && demand.memory > 0, `Diplomatic promise ${id} demand needs positive memory.`);
    assert(demand.cost && typeof demand.cost === 'object', `Diplomatic promise ${id} demand needs a cost object.`);
    for (const [resource, amount] of Object.entries(demand.cost)) {
      assert(['food', 'wood', 'stone', 'iron', 'gold', 'influence', 'morale'].includes(resource), `Diplomatic promise ${id} demand has unknown cost ${resource}.`);
      assert(Number.isInteger(amount) && amount >= 0, `Diplomatic promise ${id} demand has invalid ${resource} cost.`);
    }
  }
  for (const id of ['dawnWallGuard', 'veyrCaravanFund', 'mireMarshRoutes']) assert(DIPLOMATIC_PROMISES[id], `Missing required diplomatic promise ${id}.`);
  for (const [id, aim] of Object.entries(WAR_AIMS)) {
    assert(aim.id === id, `War aim ${id} has mismatched id.`);
    assert(aim.name && aim.text && aim.tone, `War aim ${id} needs name, text, and tone.`);
  }
  for (const id of ['dawnBulwark', 'veyrRaid', 'mireScout', 'rivalClaim']) assert(WAR_AIMS[id], `Missing required war aim ${id}.`);
  for (const [id, event] of Object.entries(CRISIS_EVENTS)) {
    assert(event.id === id, `Crisis event ${id} has mismatched id.`);
    assert(event.name && event.text && event.tone, `Crisis event ${id} needs name, text, and tone.`);
    assert(Array.isArray(event.choices) && event.choices.length >= 3, `Crisis event ${id} needs at least three choices.`);
    const seenChoices = new Set();
    for (const choice of event.choices) {
      assert(choice.id && !seenChoices.has(choice.id), `Crisis event ${id} has duplicate or missing choice ids.`);
      seenChoices.add(choice.id);
      assert(choice.name && choice.text, `Crisis choice ${id}/${choice.id} needs name and text.`);
      assert(choice.cost && typeof choice.cost === 'object', `Crisis choice ${id}/${choice.id} needs a cost object.`);
      for (const [resource, amount] of Object.entries(choice.cost)) {
        assert(['food', 'wood', 'stone', 'iron', 'gold', 'influence', 'morale'].includes(resource), `Crisis choice ${id}/${choice.id} has unknown cost ${resource}.`);
        assert(Number.isInteger(amount) && amount >= 0, `Crisis choice ${id}/${choice.id} has invalid ${resource} cost.`);
      }
    }
  }
  for (const id of ['refugeeCaravan', 'famineStores', 'cityRaid', 'emergencyCouncil']) assert(CRISIS_EVENTS[id], `Missing required crisis event ${id}.`);
  for (const [id, event] of Object.entries(CRISIS_AFTERMATH_EVENTS)) {
    assert(event.id === id, `Crisis aftermath ${id} has mismatched id.`);
    assert(CRISIS_EVENTS[event.crisisId], `Crisis aftermath ${id} references missing crisis ${event.crisisId}.`);
    assert(Number.isInteger(event.delay) && event.delay > 0, `Crisis aftermath ${id} needs a positive delay.`);
    assert(event.name && event.text && event.tone && event.label, `Crisis aftermath ${id} needs name, text, tone, and label.`);
    assert(Array.isArray(event.choices) && event.choices.length >= 3, `Crisis aftermath ${id} needs at least three choices.`);
    const seenChoices = new Set();
    for (const choice of event.choices) {
      assert(choice.id && !seenChoices.has(choice.id), `Crisis aftermath ${id} has duplicate or missing choice ids.`);
      seenChoices.add(choice.id);
      assert(choice.name && choice.text && choice.preview, `Crisis aftermath choice ${id}/${choice.id} needs name, text, and preview.`);
      assert(choice.cost && typeof choice.cost === 'object', `Crisis aftermath choice ${id}/${choice.id} needs a cost object.`);
      for (const [resource, amount] of Object.entries(choice.cost)) {
        assert(['food', 'wood', 'stone', 'iron', 'gold', 'influence', 'morale'].includes(resource), `Crisis aftermath choice ${id}/${choice.id} has unknown cost ${resource}.`);
        assert(Number.isInteger(amount) && amount >= 0, `Crisis aftermath choice ${id}/${choice.id} has invalid ${resource} cost.`);
      }
    }
  }
  for (const id of ['refugeeAftermath', 'granaryAftermath', 'raidAftermath', 'councilAftermath']) assert(CRISIS_AFTERMATH_EVENTS[id], `Missing required crisis aftermath ${id}.`);
  for (const [id, lens] of Object.entries(MAP_LENSES)) {
    assert(lens.id === id, `Map lens ${id} has mismatched id.`);
    assert(lens.name && lens.text, `Map lens ${id} needs player-facing text.`);
  }
  for (const id of ['normal', 'blight', 'roads', 'supply', 'alliance', 'missions']) assert(MAP_LENSES[id], `Missing required map lens ${id}.`);
});

check('campaign generation creates playable essentials', () => {
  const state = createGame('quality-campaign');
  assert(state.map.tiles.length === MAP_WIDTH * MAP_HEIGHT, 'Map dimensions are wrong.');
  assert(state.units.some((u) => u.faction === 'olundar' && u.type === 'scout'), 'Olundar needs a starting scout.');
  assert(state.units.some((u) => u.faction === 'olundar' && u.type === 'engineer'), 'Olundar needs a starting engineer.');
  assert(state.buildings.some((b) => b.faction === 'dead' && b.type === 'portal'), 'Deadwalker portal missing.');
  assert(state.revealed.filter(Boolean).length < MAP_WIDTH * MAP_HEIGHT * 0.35, 'Fog reveals too much at start.');
  assert(state.visible.filter(Boolean).length > 20, 'Player has too little initial visibility.');
});

check('war council and objectives reflect early strategic pressure', () => {
  const state = createGame('quality-council');
  const council = getWarCouncil(state);
  const progress = getObjectiveProgress(state);
  const ready = getReadyOlundarUnits(state);
  const warnings = getEndTurnWarnings(state);
  assert(council.headline === 'First Orders', 'Initial council should guide first-turn play.');
  assert(council.priorities.length > 0, 'Council needs actionable priorities.');
  assert(progress.length === state.objectives.length, 'Objective progress must align with objectives.');
  assert(progress[1].done === false, 'War economy objective should not be complete at campaign start.');
  assert(ready.length >= 4, 'Starting army should expose ready units.');
  assert(warnings.some((warning) => warning.includes('still ready')), 'End-turn warnings should catch idle units.');
});

check('first-turn guide gives actionable live onboarding', () => {
  const state = createGame('quality-guide');
  const firstGuide = getFirstTurnsGuide(state);
  assert(firstGuide.visible, 'First-turn guide should be visible at campaign start.');
  assert(firstGuide.title === 'Opening Orders', 'Opening guidance should read as interactive orders, not a passive First Six Turns text guide.');
  assert(firstGuide.total === 6, 'Guide should teach the six opening priorities.');
  assert(firstGuide.steps.some((step) => step.id === firstGuide.currentId && !step.done), 'Guide should identify a current unfinished priority.');
  assert(firstGuide.steps.some((step) => step.id === 'engineer' && !step.done), 'Engineer step should not start complete.');
  const mainSource = readProjectFile('src/main.js');
  const styleSource = readProjectFile('src/style.css');
  const rulesSource = readProjectFile('src/rules.js');
  assert(!rulesSource.includes('First Six Turns'), 'The old passive First Six Turns label should not ship in player-facing guide data.');
  assert(mainSource.includes('OPENING_TUTORIAL_STORAGE_KEY') && mainSource.includes('OPENING_TUTORIAL_STEPS') && mainSource.includes("id: 'move'") && mainSource.includes("id: 'build'") && mainSource.includes("id: 'attack'"), 'Opening tutorial should define success-gated move, build, and attack steps.');
  assert(mainSource.includes('recordOpeningTutorialSuccess(successCue, result)') && mainSource.includes("successCue === 'attack'") && mainSource.includes("successCue === 'build' && result?.building") && mainSource.includes("successCue === 'move'"), 'Opening tutorial progress should advance from actual successful command results.');
  assert(mainSource.includes('function openingTutorialCard') && mainSource.includes('Skip tutorial') && mainSource.includes('function openingTutorialMapHelpChip') && mainSource.includes('data-map-help-action="tutorial"') && styleSource.includes('.opening-tutorial-card') && styleSource.includes('.tutorial-directive'), 'Opening tutorial should be skippable, visible in the command rail, and echoed as an actionable battlefield chip.');

  const engineer = state.units.find((u) => u.faction === 'olundar' && u.type === 'engineer');
  const road = startConstruction(state, engineer.id, 'road', engineer.x, engineer.y);
  assert(road.ok, road.reason || 'Guide setup road construction failed.');
  const city = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
  const training = startTraining(state, city.id, 'scout');
  assert(training.ok, training.reason || 'Guide setup training failed.');
  const ironHandoffGuide = getFirstTurnsGuide(state);
  assert(ironHandoffGuide.steps.find((step) => step.id === 'iron').label === 'Commit to an iron route', 'Guide should frame early iron as a route commitment, not a completed mine requirement.');
  assert(!ironHandoffGuide.steps.find((step) => step.id === 'iron').done, 'One opening road should not finish the iron-route milestone by itself.');
  assert(ironHandoffGuide.steps.find((step) => step.id === 'iron').detail.includes('Engineer refreshes next turn'), 'Blocked iron guide should explain the hold-and-refresh handoff.');
  assert(ironHandoffGuide.steps.find((step) => step.id === 'iron').detail.includes('Scout or hold safely'), 'Blocked iron guide should match the actual scout-or-hold recovery orders.');
  engineer.hasActed = false;
  engineer.moved = false;
  const ironRoad = startConstruction(state, engineer.id, 'road', engineer.x, engineer.y - 1);
  assert(ironRoad.ok, ironRoad.reason || 'Guide setup iron-road commitment failed.');
  const ironRouteGuide = getFirstTurnsGuide(state);
  assert(ironRouteGuide.steps.find((step) => step.id === 'iron').done, 'Guide should recognize a committed iron road as first-turn iron progress.');
  assert(ironRouteGuide.currentId !== 'iron', 'Guide should advance away from the iron step once the route is committed.');
  assert(ironRouteGuide.steps.find((step) => step.id === 'iron').detail.includes('Iron road committed'), 'Committed iron route should tell players to keep extending it while scouting.');
  addBuilding(state, 'mine', 'olundar', 9, 18, { complete: true });
  state.flags.firstAllySeen = true;
  state.flags.firstDeadwalkerSeen = true;
  state.factions.dawn.discovered = true;

  const laterGuide = getFirstTurnsGuide(state);
  assert(laterGuide.steps.find((step) => step.id === 'engineer').done, 'Guide should recognize construction progress.');
  assert(laterGuide.steps.find((step) => step.id === 'training').done, 'Guide should recognize queued training.');
  assert(laterGuide.steps.find((step) => step.id === 'iron').done, 'Guide should recognize iron progress.');
  assert(laterGuide.steps.find((step) => step.id === 'contact').done, 'Guide should recognize first contact.');
  assert(laterGuide.steps.find((step) => step.id === 'front').done, 'Guide should recognize Deadwalker sighting.');
});

check('siege operations track midgame victory work', () => {
  const state = createGame('quality-siege-operations');
  const opening = getSiegeOperations(state);
  assert(!opening.visible, 'Siege operations should not crowd the first-turn opening.');

  state.turn = 7;
  state.flags.firstDeadwalkerSeen = true;
  state.factions.dawn.discovered = true;
  state.factions.olundar.pacts.dawn = true;
  addBuilding(state, 'workshop', 'olundar', 9, 17, { complete: true });
  addUnit(state, 'onager', 'olundar', 9, 16);
  const bonePit = state.buildings.find((building) => building.faction === 'dead' && building.type === 'bonePit');
  state.revealed[bonePit.y * MAP_WIDTH + bonePit.x] = true;

  const before = getSiegeOperations(state);
  assert(before.visible, 'Siege operations should appear once war pressure is active.');
  assert(before.operations.find((operation) => operation.id === 'siege').done, 'Onager operation should recognize ready siege.');
  assert(before.operations.find((operation) => operation.id === 'ally').done, 'Ally operation should recognize survival pacts.');
  assert(before.operations.find((operation) => operation.id === 'cleanse').tone === 'danger', 'Revealed Deadwalker stronghold should become urgent.');

  const legion = state.units.find((unit) => unit.faction === 'olundar' && unit.type === 'legionary');
  legion.x = bonePit.x - 1;
  legion.y = bonePit.y;
  legion.hasActed = false;
  legion.moved = false;
  bonePit.hp = 1;
  const beforeInfluence = state.factions.olundar.resources.influence;
  const attack = attackBuilding(state, legion.id, bonePit.id);
  assert(attack.ok, attack.reason || 'Stronghold attack failed.');

  const after = getSiegeOperations(state);
  assert(state.flags.deadStrongholdsDestroyed === 1, 'Destroyed strongholds should be counted.');
  assert(after.operations.find((operation) => operation.id === 'cleanse').done, 'Cleanse operation should complete after a stronghold falls.');
  assert(state.factions.olundar.resources.influence > beforeInfluence, 'Stronghold destruction should reward influence.');
});

check('crisis council triggers and resolves consequential rulings', () => {
  const readyState = (seed) => {
    const state = createGame(seed);
    state.turn = 8;
    state.flags.firstAllySeen = true;
    state.flags.firstDeadwalkerSeen = true;
    for (const id of ['dawn', 'veyr', 'mire']) state.factions[id].discovered = true;
    state.factions.olundar.resources = {
      ...state.factions.olundar.resources,
      food: 28,
      wood: 80,
      stone: 40,
      iron: 40,
      gold: 80,
      influence: 8,
      morale: 6
    };
    return state;
  };

  const opening = createGame('quality-crisis-opening');
  assert(!getCrisisCouncil(opening).visible, 'Crisis Council should not crowd the first-turn opening.');

  const state = readyState('quality-crisis-visible');
  const council = getCrisisCouncil(state);
  assert(council.visible, 'Crisis Council should appear once midgame pressures are active.');
  for (const id of ['refugeeCaravan', 'famineStores', 'cityRaid', 'emergencyCouncil']) {
    const event = council.events.find((entry) => entry.id === id);
    assert(event, `Crisis Council missing active ${id}.`);
    assert(event.choices.length === 3 && event.choices.every((choice) => choice.preview && choice.costText), `Crisis ${id} choices need previews and cost text.`);
  }

  const beforeFood = state.factions.olundar.resources.food;
  const beforeMorale = state.factions.olundar.resources.morale;
  const grain = resolveCrisis(state, 'famineStores', 'buyGrain');
  assert(grain.ok, grain.reason || 'Buy Grain ruling failed.');
  assert(state.factions.olundar.resources.food > beforeFood, 'Buy Grain should materially improve food stores.');
  assert(state.factions.olundar.resources.morale > beforeMorale, 'Buy Grain should improve morale.');
  assert(!getCrisisCouncil(state).events.some((event) => event.id === 'famineStores'), 'Resolved crises should leave the active council list.');
  assert(getCrisisCouncil(state).history[0].choiceName === 'Buy Grain', 'Resolved crises should enter recent ruling history.');
  assert(!resolveCrisis(state, 'famineStores', 'ration').ok, 'Resolved crises should not be repeatable.');

  const levyState = readyState('quality-crisis-levy');
  const beforeUnits = levyState.units.length;
  const beforeLevyMorale = levyState.factions.olundar.resources.morale;
  const levy = resolveCrisis(levyState, 'refugeeCaravan', 'levy');
  assert(levy.ok, levy.reason || 'Emergency Levy ruling failed.');
  assert(levyState.units.length > beforeUnits && levyState.units.some((unit) => unit.name === 'Refugee Oath-Spear'), 'Emergency Levy should muster a named spear guard.');
  assert(levyState.factions.olundar.resources.morale === beforeLevyMorale - 1, 'Emergency Levy should spend morale.');

  const fortState = readyState('quality-crisis-fortify');
  const city = fortState.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
  const beforeMaxHp = city.maxHp;
  const watch = resolveCrisis(fortState, 'cityRaid', 'nightWatch');
  assert(watch.ok, watch.reason || 'Night Watch ruling failed.');
  assert(city.maxHp > beforeMaxHp && city.hp === city.maxHp, 'Night Watch should improve holding durability.');

  const envoysState = readyState('quality-crisis-envoys');
  const beforeRelation = envoysState.factions.olundar.relations.dawn;
  const envoys = resolveCrisis(envoysState, 'emergencyCouncil', 'coalitionEnvoys');
  assert(envoys.ok, envoys.reason || 'Coalition Envoys ruling failed.');
  assert(envoysState.factions.olundar.relations.dawn > beforeRelation && envoysState.factions.dawn.relations.olundar === envoysState.factions.olundar.relations.dawn, 'Coalition Envoys should improve reciprocal living-faction relations.');

  const poorState = readyState('quality-crisis-poor');
  poorState.factions.olundar.resources.wood = 0;
  const raid = getCrisisCouncil(poorState).events.find((event) => event.id === 'cityRaid');
  assert(raid.choices.find((choice) => choice.id === 'nightWatch').disabled, 'Unaffordable crisis choices should be disabled.');
  assert(!resolveCrisis(poorState, 'cityRaid', 'nightWatch').ok, 'Unaffordable crisis choices should fail closed.');
});

check('crisis aftermath creates delayed follow-up rulings', () => {
  const readyState = (seed) => {
    const state = createGame(seed);
    state.turn = 8;
    state.flags.firstAllySeen = true;
    state.flags.firstDeadwalkerSeen = true;
    for (const id of ['dawn', 'veyr', 'mire']) state.factions[id].discovered = true;
    state.factions.olundar.resources = {
      ...state.factions.olundar.resources,
      food: 60,
      wood: 80,
      stone: 40,
      iron: 40,
      gold: 80,
      influence: 8,
      morale: 6
    };
    return state;
  };

  const legacy = readyState('quality-crisis-legacy');
  delete legacy.crises.aftermath;
  assert(getCrisisCouncil(legacy).visible, 'Old saves without aftermath state should normalize into a visible council.');

  const refugeeState = readyState('quality-crisis-refugee-aftermath');
  const levy = resolveCrisis(refugeeState, 'refugeeCaravan', 'levy');
  assert(levy.ok, levy.reason || 'Emergency Levy setup failed.');
  assert(refugeeState.crises.aftermath.queue.some((item) => item.eventId === 'refugeeAftermath' && item.dueTurn === refugeeState.turn + 2), 'Refugee ruling should schedule a delayed aftermath.');
  assert(!getCrisisCouncil(refugeeState).events.some((event) => event.id === 'refugeeAftermath'), 'Aftermath should not appear on the same turn as the source crisis.');
  refugeeState.turn += 2;
  const refugeeCouncil = getCrisisCouncil(refugeeState);
  const refugeeAftermath = refugeeCouncil.events.find((event) => event.id === 'refugeeAftermath');
  assert(refugeeAftermath && refugeeAftermath.label === 'Aftermath', 'Refugee aftermath should appear as an aftermath card.');
  assert(refugeeAftermath.text.includes('Emergency Levy'), 'Aftermath cards should explain the source ruling.');
  const beforeMorale = refugeeState.factions.olundar.resources.morale;
  const ignore = resolveCrisis(refugeeState, 'refugeeAftermath', 'ignorePetitions');
  assert(ignore.ok, ignore.reason || 'Refugee aftermath ruling failed.');
  assert(refugeeState.factions.olundar.resources.morale === beforeMorale - 1, 'Ignoring petitions should hurt morale.');
  assert(!getCrisisCouncil(refugeeState).events.some((event) => event.id === 'refugeeAftermath'), 'Resolved aftermath should leave the active council list.');
  assert(getDiplomacyLedger(refugeeState).entries.some((entry) => entry.memory?.grievances > 0), 'Aftermath grievances should reach the Diplomacy Ledger.');
  assert(!resolveCrisis(refugeeState, 'refugeeAftermath', 'settleOaths').ok, 'Resolved aftermath should not be repeatable.');

  const raidState = readyState('quality-crisis-raid-aftermath');
  const counter = resolveCrisis(raidState, 'cityRaid', 'counterRaid');
  assert(counter.ok, counter.reason || 'Counter-Raid setup failed.');
  raidState.turn += 2;
  const beforeUnits = raidState.units.length;
  const hunt = resolveCrisis(raidState, 'raidAftermath', 'huntRaiders');
  assert(hunt.ok, hunt.reason || 'Raid aftermath ruling failed.');
  assert(raidState.units.length > beforeUnits && raidState.units.some((unit) => unit.name === 'Road Vengeance Patrol'), 'Hunting raiders should create a named battlefield opportunity.');

  const councilState = readyState('quality-crisis-council-aftermath');
  const beforeRelation = councilState.factions.olundar.relations.dawn;
  const envoys = resolveCrisis(councilState, 'emergencyCouncil', 'coalitionEnvoys');
  assert(envoys.ok, envoys.reason || 'Emergency Council setup failed.');
  councilState.turn += 2;
  const accords = resolveCrisis(councilState, 'councilAftermath', 'publishAccords');
  assert(accords.ok, accords.reason || 'Council aftermath ruling failed.');
  assert(councilState.factions.olundar.relations.dawn > beforeRelation, 'Published accords should improve known-faction relations.');
  assert(getDiplomacyLedger(councilState).entries.some((entry) => entry.memory?.promises >= 2), 'Published accords should create visible promise memory.');
});

check('aftermath missions turn rulings into map objectives', () => {
  const mainSource = readProjectFile('src/main.js');
  const rulesSource = readProjectFile('src/rules.js');
  const renderSource = readProjectFile('src/render.js');
  const styleSource = readProjectFile('src/style.css');
  const resourceTotal = (state) => ['food', 'wood', 'stone', 'iron', 'gold', 'influence', 'morale'].reduce((sum, key) => sum + (state.factions.olundar.resources[key] || 0), 0);
  assert(mainSource.includes('data-action="focus-mission"') && mainSource.includes('function focusMissionTarget'), 'Mission cards should expose a target focus control.');
  assert(mainSource.includes('data-action="focus-mission-unit"') && mainSource.includes('function focusMissionUnit'), 'Mission cards should let players jump to the recommended unit.');
  assert(mainSource.includes('data-action="dispatch-mission"') && mainSource.includes('function dispatchMission'), 'Reachable mission routes should expose a direct dispatch action.');
  assert(mainSource.includes('mission.route.reachableThisTurn') && mainSource.includes('moveUnit(state, unit.id, mission.x, mission.y)'), 'Mission dispatch should only use reachable route previews and normal movement rules.');
  assert(mainSource.includes('missionResultBannerMarkup') && mainSource.includes('captureMissionResult'), 'Mission dispatch should show a compact post-completion result banner.');
  assert(mainSource.includes('data-action="close-mission-result"') && mainSource.includes('missionFollowUpText'), 'Mission result banners should be dismissible and summarize follow-up markers.');
  assert(mainSource.includes('missionHistoryFilter') && mainSource.includes('data-action="set-mission-history"'), 'Completed mission outcomes should have a recent/archive filter.');
  assert(mainSource.includes('missionArchiveTypeFilter') && mainSource.includes('data-action="set-mission-archive-type"'), 'Archived mission outcomes should be filterable by site type.');
  assert(mainSource.includes('missionArchiveSearch') && mainSource.includes('data-action="search-mission-archive"'), 'Archived mission outcomes should support compact text search.');
  assert(mainSource.includes('missionArchiveSortOrder') && mainSource.includes('data-action="set-mission-archive-sort"'), 'Archived mission outcomes should support newest/oldest sort controls.');
  assert(mainSource.includes('missionArchiveGroupMode') && mainSource.includes('data-action="set-mission-archive-group"') && mainSource.includes("{ id: 'rulings', label: 'Rulings' }"), 'Archived mission outcomes should support route-chain and ruling-origin grouping controls.');
  assert(mainSource.includes('missionArchiveGroupRewardSummary') && mainSource.includes('missionArchiveFollowUpCount'), 'Ruling-grouped mission archives should summarize rewards and spawned follow-up markers.');
  assert(mainSource.includes('missionArchiveDetailMode') && mainSource.includes('data-action="set-mission-archive-detail"'), 'Grouped mission archives should collapse or expand detailed receipts.');
  assert(mainSource.includes('data-action="focus-completed-mission"') && mainSource.includes('focusCompletedMissionSite'), 'Completed mission outcomes should be able to focus their map site.');
  assert(mainSource.includes('missionSiteFocusOverlay') && mainSource.includes('focusedArchivedMissionId'), 'Archived mission site focus should preserve a canvas overlay target.');
  assert(mainSource.includes('missionSiteReceiptMarkup') && mainSource.includes('Field Receipt'), 'Focused archived mission sites should show a tile-panel receipt.');
  assert(mainSource.includes('focusedMissionRouteOverlay') && mainSource.includes('focusedMissionId = mission.id'), 'Mission focus should preserve a route overlay target.');
  assert(rulesSource.includes('routeName: mission.routeName') && rulesSource.includes('chainTag: mission.chainTag'), 'Mission views should expose route-chain metadata for archive grouping.');
  assert(rulesSource.includes('missionOriginFromRuling') && rulesSource.includes('originLabel: config.originLabel'), 'Aftermath missions should preserve their originating ruling labels.');
  assert(renderSource.includes('function drawMissionRoute') && renderSource.includes('routeOverlay.path'), 'Focused mission routes should draw on the canvas.');
  assert(renderSource.includes('function drawMissionFocus') && renderSource.includes('missionFocusOverlay'), 'Focused completed mission sites should draw a dedicated map overlay.');
  assert(mainSource.includes("activeMapLens = 'missions'") && mainSource.includes('scrollIntoView'), 'Mission focus should switch to the Missions lens and bring the map into view.');
  assert(styleSource.includes('.mission-actions'), 'Mission focus controls need compact card styling.');
  assert(styleSource.includes('.mission-route'), 'Mission cards need readable route-preview styling.');
  assert(styleSource.includes('.mission-result'), 'Mission completion result banners need compact styling.');
  assert(styleSource.includes('.mission-history-tools'), 'Mission outcome archive filters need compact styling.');
  assert(styleSource.includes('.mission-type-filter'), 'Mission archive type filters need compact styling.');
  assert(styleSource.includes('.mission-archive-search'), 'Mission archive text search needs compact styling.');
  assert(styleSource.includes('.mission-archive-sort'), 'Mission archive sort controls need compact styling.');
  assert(styleSource.includes('.mission-archive-group-mode') && styleSource.includes('.mission-archive-group-head'), 'Mission archive route grouping needs compact styling.');
  assert(styleSource.includes('.mission-archive-group-summary'), 'Mission archive ruling groups need compact summary-row styling.');
  assert(styleSource.includes('.mission-archive-detail-mode'), 'Mission archive detail toggles need compact styling.');
  assert(styleSource.includes('.mission-site-receipt'), 'Focused archived mission receipts need compact tile-panel styling.');
  assert(styleSource.includes('.mission.focused'), 'Focused mission cards need visible selected-state styling.');

  const state = createGame('quality-aftermath-missions');
  state.turn = 8;
  state.flags.firstAllySeen = true;
  state.flags.firstDeadwalkerSeen = true;
  for (const id of ['dawn', 'veyr', 'mire']) state.factions[id].discovered = true;
  state.factions.olundar.resources = {
    ...state.factions.olundar.resources,
    food: 70,
    wood: 90,
    stone: 50,
    iron: 50,
    gold: 90,
    influence: 8,
    morale: 6
  };

  const setup = resolveCrisis(state, 'cityRaid', 'nightWatch');
  assert(setup.ok, setup.reason || 'Night Watch setup failed.');
  state.turn += 2;
  const beforeMorale = state.factions.olundar.resources.morale;
  const repair = resolveCrisis(state, 'raidAftermath', 'repairStreets');
  assert(repair.ok, repair.reason || 'Raid repair aftermath failed.');
  let missions = getAftermathMissions(state);
  const active = missions.active.find((mission) => mission.name === 'Repair the Raid Roads');
  assert(missions.visible && active, 'Repair aftermath should create an active map mission.');
  assert(active.required === 'Engineer' && active.target.includes(','), 'Repair mission should expose requirement and target.');
  assert(active.originLabel === 'Repair Streets' && active.originSourceLabel === 'After Raise Night Watch', 'Repair missions should expose the aftermath ruling and earlier trigger that created them.');
  assert(active.route?.unitName && active.route.reachableThisTurn && active.route.text.includes('complete this turn'), 'Repair mission should preview the eligible unit and same-turn route.');
  const engineer = state.units.find((unit) => unit.faction === 'olundar' && unit.type === 'engineer');
  assert(active.route.path.length >= 2 && active.route.path[0].x === engineer.x && active.route.path.at(-1).x === active.x, 'Repair mission route should expose a revealed path from unit to target.');
  const lens = getStrategicMapLens(state, 'missions');
  assert(lens.markers.some((marker) => marker.kind === 'missionTarget' && marker.x === active.x && marker.y === active.y), 'Missions lens should mark the active target.');

  engineer.hasActed = false;
  engineer.moved = false;
  const moved = moveUnit(state, engineer.id, active.x, active.y);
  assert(moved.ok, moved.reason || 'Engineer should be able to move to the repair mission.');
  missions = getAftermathMissions(state);
  assert(!missions.active.some((mission) => mission.id === active.id), 'Completed aftermath missions should leave the active list.');
  assert(missions.recent.some((mission) => mission.id === active.id && mission.completed), 'Completed aftermath missions should appear in recent history.');
  const completedRepair = missions.recent.find((mission) => mission.id === active.id);
  assert(completedRepair?.completedBy === engineer.name, 'Completed aftermath missions should expose the completing unit for result banners.');
  assert(state.factions.olundar.resources.morale > beforeMorale, 'Completing a repair mission should improve morale beyond the aftermath ruling.');
  const completedLens = getStrategicMapLens(state, 'missions');
  assert(completedLens.markers.some((marker) => marker.kind === 'missionComplete' && marker.x === active.x && marker.y === active.y), 'Missions lens should retain recent completion markers.');
  state.turn = completedRepair.completedTurn + 5;
  missions = getAftermathMissions(state);
  assert(!missions.recent.some((mission) => mission.id === active.id), 'Completed aftermath missions should age out of the short recent window.');
  const archivedRepair = missions.archive.find((mission) => mission.id === active.id);
  assert(archivedRepair?.completedBy === engineer.name, 'Archived mission outcomes should stay reviewable after the recent window.');
  assert(archivedRepair.type === 'repair' && archivedRepair.target === `${active.x},${active.y}`, 'Archived mission outcomes should retain site coordinates and type for map focus.');
  assert(missions.visible && missions.archiveCount >= 1 && missions.completedCount >= missions.archiveCount, 'Mission panel should remain available when only archived outcomes exist.');

  const routeState = createGame('quality-route-chain-missions');
  routeState.turn = 8;
  routeState.flags.firstAllySeen = true;
  routeState.flags.firstDeadwalkerSeen = true;
  for (const id of ['dawn', 'veyr', 'mire']) routeState.factions[id].discovered = true;
  routeState.factions.olundar.resources = {
    ...routeState.factions.olundar.resources,
    food: 70,
    wood: 90,
    stone: 50,
    iron: 50,
    gold: 90,
    influence: 8,
    morale: 6
  };
  const escort = resolveCrisis(routeState, 'refugeeCaravan', 'escort');
  assert(escort.ok, escort.reason || 'Refugee escort setup failed.');
  routeState.turn += 2;
  const frontier = resolveCrisis(routeState, 'refugeeAftermath', 'frontierFamilies');
  assert(frontier.ok, frontier.reason || 'Frontier family aftermath failed.');
  let routeMissions = getAftermathMissions(routeState);
  const firstRoute = routeMissions.active.find((mission) => mission.name === 'Escort Frontier Families');
  assert(firstRoute && firstRoute.context.includes('Road camp') && firstRoute.context.includes('Route 1/2'), 'Route missions should expose camp site, terrain, and chain step.');
  assert(firstRoute.routeName === 'Frontier Family Route' && firstRoute.chainTag === 'frontierFamilies' && firstRoute.chainStep === 1, 'Route missions should expose route-chain metadata for grouped history review.');
  assert(firstRoute.originLabel === 'Frontier Families' && firstRoute.originSourceLabel === 'After Escort to Allies', 'Route missions should expose the aftermath ruling that created the field route.');
  assert(firstRoute.route?.unitName && firstRoute.route.cost !== null, 'Route missions should expose nearest eligible unit and route cost.');
  assert(firstRoute.route.path.length >= 2, 'Route mission previews should include route overlay path points.');
  const routeLens = getStrategicMapLens(routeState, 'missions');
  assert(routeLens.markers.some((marker) => marker.kind === 'missionTarget' && marker.name.includes('Road camp:')), 'Missions lens should name spawned mission sites.');
  const routeMarker = routeLens.markers.find((marker) => marker.kind === 'missionTarget' && marker.name.includes('Road camp:'));
  assert(routeMarker.site === 'Road camp' && routeMarker.type === 'escort' && routeMarker.chainStep === 1 && routeMarker.chainLimit === 2, 'Missions lens should expose site metadata for canvas mission art.');
  const scout = routeState.units.find((unit) => unit.faction === 'olundar' && ['scout', 'cavalry'].includes(unit.type));
  scout.hasActed = false;
  scout.moved = false;
  const beforeRouteResources = resourceTotal(routeState);
  const firstMove = moveUnit(routeState, scout.id, firstRoute.x, firstRoute.y);
  assert(firstMove.ok, firstMove.reason || 'Scout should be able to complete the first route mission.');
  routeMissions = getAftermathMissions(routeState);
  const followUp = routeMissions.active.find((mission) => mission.name === 'Secure the Safe Mile');
  assert(followUp && followUp.context.includes('Safe-mile camp') && followUp.context.includes('Route 2/2'), 'Completing a route mission should spawn a second safe-mile waypoint.');
  assert(followUp.originLabel === firstRoute.originLabel && followUp.originSourceLabel === firstRoute.originSourceLabel, 'Route follow-up missions should inherit the original ruling metadata.');
  const completedFirstRoute = routeState.crises.missions.find((mission) => mission.id === firstRoute.id);
  assert(completedFirstRoute.terrainRewardText && completedFirstRoute.resultText.includes('follow-up marker'), 'Completed route missions should record terrain rewards and follow-up text.');
  assert(resourceTotal(routeState) > beforeRouteResources, 'Terrain rewards should add resources beyond the base mission result.');
  scout.hasActed = false;
  scout.moved = false;
  const secondMove = moveUnit(routeState, scout.id, followUp.x, followUp.y);
  assert(secondMove.ok, secondMove.reason || 'Scout should be able to complete the safe-mile waypoint.');
  routeMissions = getAftermathMissions(routeState);
  assert(!routeMissions.active.some((mission) => mission.context.includes('Route 3/')), 'Two-step route chains should stop after the final waypoint.');
  assert(routeMissions.recent.some((mission) => mission.name === 'Secure the Safe Mile' && mission.context.includes('Safe-mile camp')), 'Completed route history should retain the spawned site context.');
  const finalRouteLens = getStrategicMapLens(routeState, 'missions');
  assert(finalRouteLens.markers.some((marker) => marker.kind === 'missionComplete' && marker.completed && marker.site === 'Safe-mile camp'), 'Completed route markers should retain site metadata for completed-site art.');
  const completedFollowUp = routeState.crises.missions.find((mission) => mission.id === followUp.id);
  assert(completedFollowUp.terrainRewardText && !completedFollowUp.resultText.includes('follow-up marker'), 'Final route waypoint should keep terrain rewards without spawning another step.');

  const legacy = createGame('quality-mission-legacy');
  delete legacy.crises.missions;
  assert(getAftermathMissions(legacy).active.length === 0, 'Legacy saves should normalize empty aftermath missions.');
});

check('named save slots preserve campaign metadata', () => {
  const state = createGame({ scenarioId: 'ashgate', difficultyId: 'hollowCrown', seed: 'quality-slot' });
  state.turn = 9;
  const defaultName = defaultSaveSlotName(state);
  const first = createSaveSlot(state, '{"version":1}', { id: 'slot-a', name: '  Ash   Gate  ', now: '2026-06-18T20:00:00.000Z' });
  const second = createSaveSlot(state, '{"version":1,"turn":10}', { id: 'slot-b', name: '', now: '2026-06-18T20:01:00.000Z' });
  assert(defaultName.includes('Ash Gate Frontier') && defaultName.includes('Hollow Crown'), 'Default save slot name should use campaign metadata.');
  assert(first.name === 'Ash Gate', 'Slot names should be trimmed and collapsed.');
  assert(second.name === defaultName, 'Blank slot names should fall back to campaign metadata.');
  assert(first.scenarioName === 'Ash Gate Frontier' && first.difficultyName === 'Hollow Crown', 'Slot metadata should preserve scenario and difficulty.');
  assert(first.turn === 9 && first.seed === 'quality-slot', 'Slot metadata should preserve turn and seed.');

  const updatedFirst = createSaveSlot(state, '{"version":1,"turn":11}', { id: 'slot-a', name: 'Ash Gate Keep', now: '2026-06-18T20:02:00.000Z' });
  const slots = upsertSaveSlot(upsertSaveSlot([], first), second);
  const updated = upsertSaveSlot(slots, updatedFirst);
  assert(updated.length === 2, 'Updating an existing slot should not duplicate it.');
  assert(updated[0].id === 'slot-a' && updated[0].name === 'Ash Gate Keep', 'Updated slot should sort newest first.');
  const parsed = parseSaveSlots(serializeSaveSlots(updated));
  assert(parsed.length === 2 && parsed[0].id === 'slot-a', 'Serialized save slots should roundtrip in sorted order.');
  assert(removeSaveSlot(parsed, 'slot-a').length === 1, 'Slot removal should drop the requested slot.');
  assert(parseSaveSlots('{broken').length === 0, 'Corrupt save slot storage should fail closed.');
});

check('save file import creates transferable named slots', () => {
  const state = createGame({ scenarioId: 'dawnroad', difficultyId: 'chronicle', seed: 'quality-transfer' });
  state.turn = 12;
  const raw = serializeState(state);
  const imported = importSaveSnapshot(raw, { fileName: 'road-oath-turn-12.json', now: '2026-06-18T21:00:00.000Z' });
  const slots = upsertSaveSlot([], imported.slot);
  const parsed = parseSaveSlots(serializeSaveSlots(slots));

  assert(imported.state.turn === 12, 'Imported state should preserve turn.');
  assert(imported.state.campaign.scenarioName === 'Dawnward Road Compact', 'Imported state should preserve scenario metadata.');
  assert(imported.slot.name === 'Imported Road Oath Turn 12', 'Imported slot should use the source file name.');
  assert(imported.slot.data === imported.serialized, 'Imported slot data should use normalized serialized state.');
  assert(parsed.length === 1 && parsed[0].id === imported.slot.id, 'Imported slot should roundtrip through named slot storage.');
  assert(importedSlotName(state, '') === 'Imported Dawnward Road Compact - Chronicle', 'Imported slots should fall back to campaign metadata when file names are absent.');

  let failed = false;
  try {
    importSaveSnapshot('{"version":0}', { fileName: 'old.json' });
  } catch (error) {
    failed = error.message.includes('not compatible');
  }
  assert(failed, 'Incompatible save imports should fail closed.');
});

check('campaign recaps summarize imports and outcomes', () => {
  const active = createGame({ scenarioId: 'dawnroad', difficultyId: 'standard', seed: 'quality-recap-active' });
  active.factions.dawn.discovered = true;
  active.flags.firstAllySeen = true;
  const imported = getCampaignRecap(active, 'import');
  assert(imported.title === 'Imported Campaign Recap', 'Imported saves should get a dedicated recap title.');
  assert(imported.statusLabel === 'In Progress', 'Active imported campaign should remain in progress.');
  assert(imported.stats.some((stat) => stat.label === 'Mapped'), 'Recap should expose map progress.');
  assert(imported.milestones.length === active.objectives.length, 'Recap milestones should match campaign objectives.');
  assert(imported.nextSteps.length > 0, 'Active recap should give resume guidance.');

  const won = createGame({ scenarioId: 'founding', difficultyId: 'chronicle', seed: 'quality-recap-win' });
  won.status = 'won';
  won.winner = 'olundar';
  won.flags.bossSlain = true;
  won.flags.portalDestroyed = true;
  const victory = getCampaignRecap(won);
  assert(victory.title === 'Victory Recap' && victory.tone === 'good', 'Victory recap should be clearly positive.');
  assert(victory.summary.includes('Olundar survived'), 'Victory recap should summarize survival.');
  assert(victory.milestones.find((milestone) => milestone.detail === 'Portal destroyed')?.done, 'Victory recap should show portal completion.');

  const lost = createGame({ scenarioId: 'ashgate', difficultyId: 'hollowCrown', seed: 'quality-recap-loss' });
  lost.status = 'lost';
  lost.winner = 'dead';
  lost.factions.olundar.resources.morale = 0;
  const defeat = getCampaignRecap(lost);
  assert(defeat.title === 'Defeat Recap' && defeat.tone === 'danger', 'Defeat recap should be clearly marked.');
  assert(defeat.nextSteps.some((step) => step.includes('Scout earlier')), 'Defeat recap should provide practical after-action advice.');
});

check('diplomacy ledger tracks contacts, accords, and grievances', () => {
  const state = createGame('quality-diplomacy-ledger');
  const hidden = getDiplomacyLedger(state);
  assert(hidden.entries.length === 3, 'Ledger should track all living civilizations.');
  assert(hidden.stats.find((stat) => stat.label === 'Contacts').value === '0/3', 'Ledger should count undiscovered contacts.');
  assert(hidden.entries.every((entry) => !entry.discovered && entry.tags.includes('Uncontacted') && entry.posture.label === 'Uncontacted'), 'Undiscovered factions should be visible as uncontacted.');

  state.factions.dawn.discovered = true;
  state.flags.firstAllySeen = true;
  const open = getDiplomacyLedger(state);
  const dawn = open.entries.find((entry) => entry.id === 'dawn');
  assert(dawn.discovered && dawn.actions.some((action) => action.id === 'trade' && !action.disabled), 'Discovered factions should expose available actions.');

  const trade = performDiplomacy(state, 'dawn', 'trade');
  assert(trade.ok, trade.reason || 'Trade action failed.');
  const traded = getDiplomacyLedger(state).entries.find((entry) => entry.id === 'dawn');
  assert(traded.trade, 'Ledger should show opened trade.');
  assert(traded.recent[0].outcome === 'Trade opened', 'Ledger should retain recent diplomatic records.');
  assert(!performDiplomacy(state, 'dawn', 'trade').ok, 'Duplicate trade should be blocked.');

  state.factions.veyr.discovered = true;
  state.factions.olundar.relations.veyr = -40;
  state.factions.veyr.relations.olundar = -40;
  const pressure = performDiplomacy(state, 'veyr', 'pressure');
  assert(pressure.ok, pressure.reason || 'Pressure action failed.');
  const veyr = getDiplomacyLedger(state).entries.find((entry) => entry.id === 'veyr');
  assert(veyr.atWar && veyr.posture.label === 'Rival', 'Ledger should expose pressure-created rivalries.');
  assert(veyr.recent[0].outcome.includes('Pressure'), 'Ledger should record pressure outcomes.');
});

check('diplomatic memory tracks promises, grievances, and fulfilled commitments', () => {
  const state = createGame('quality-diplomatic-memory');
  state.factions.dawn.discovered = true;
  state.flags.firstAllySeen = true;
  state.factions.olundar.resources.influence = 10;
  state.factions.olundar.resources.gold = 100;
  state.factions.olundar.resources.morale = 8;

  const trade = performDiplomacy(state, 'dawn', 'trade');
  assert(trade.ok, trade.reason || 'Trade setup failed.');
  let dawn = getDiplomacyLedger(state).entries.find((entry) => entry.id === 'dawn');
  assert(dawn.memory.promises === 1, 'Trade should create a positive diplomatic memory.');
  assert(dawn.memory.records[0].label === 'Trade Compact', 'Memory should retain the trade record.');
  assert(dawn.tags.includes('Promises 1'), 'Ledger tags should expose promise memory.');
  assert(getDiplomacyLedger(state).stats.find((stat) => stat.label === 'Promises').value >= 1, 'Ledger stats should total promises.');

  const pressure = performDiplomacy(state, 'dawn', 'pressure');
  assert(pressure.ok, pressure.reason || 'Pressure setup failed.');
  dawn = getDiplomacyLedger(state).entries.find((entry) => entry.id === 'dawn');
  assert(dawn.memory.grievances >= 3, 'Pressure should create a grievance memory.');
  assert(dawn.memory.records[0].type === 'grievance', 'Newest memory should describe the grievance.');
  assert(dawn.tags.some((tag) => tag.startsWith('Grievances')), 'Ledger tags should expose grievance memory.');
  assert(getDiplomacyLedger(state).stats.find((stat) => stat.label === 'Grievances').value >= 3, 'Ledger stats should total grievances.');

  const legacy = createGame('quality-diplomatic-memory-legacy');
  delete legacy.diplomacyMemory;
  const normalized = getDiplomacyLedger(legacy);
  assert(normalized.entries.every((entry) => entry.memory.promises === 0 && entry.memory.grievances === 0), 'Legacy saves should normalize empty diplomatic memory.');

  const pact = createGame('quality-diplomatic-memory-fulfill');
  pact.factions.dawn.discovered = true;
  pact.flags.firstAllySeen = true;
  pact.factions.olundar.resources.influence = 10;
  pact.factions.olundar.relations.dawn = 40;
  pact.factions.dawn.relations.olundar = 40;
  const signed = performDiplomacy(pact, 'dawn', 'pact');
  assert(signed.ok, signed.reason || 'Pact setup failed.');
  const order = setFieldOrder(pact, 'dawn', 'reinforceCapital');
  assert(order.ok, order.reason || 'Field order setup failed.');
  pact.turn = 3;
  endTurn(pact);
  const pactDawn = getDiplomacyLedger(pact).entries.find((entry) => entry.id === 'dawn');
  assert(pactDawn.memory.promises >= 5, 'Pact plus fulfilled reinforcement should build meaningful promise memory.');
  assert(pactDawn.memory.records.some((record) => record.label === 'Capital Reinforced' && record.type === 'fulfilled'), 'Fulfilled field orders should be recorded.');
  assert(pactDawn.advice.includes('Kept commitments'), 'Ledger advice should respond to strong positive memory.');
});

check('faction-specific promises create distinct diplomatic commitments', () => {
  const readyState = (seed) => {
    const state = createGame(seed);
    for (const id of ['dawn', 'veyr', 'mire']) state.factions[id].discovered = true;
    state.flags.firstAllySeen = true;
    state.factions.olundar.resources = {
      ...state.factions.olundar.resources,
      food: 80,
      wood: 90,
      stone: 30,
      iron: 30,
      gold: 90,
      influence: 6,
      morale: 7
    };
    return state;
  };

  const dawnState = readyState('quality-dawn-promise');
  const dawnCity = dawnState.buildings.find((building) => building.faction === 'dawn' && building.type === 'city');
  const beforeDawnRelation = dawnState.factions.olundar.relations.dawn;
  const beforeDawnMaxHp = dawnCity.maxHp;
  const dawn = makeDiplomaticPromise(dawnState, 'dawn', 'dawnWallGuard');
  assert(dawn.ok, dawn.reason || 'Dawn wall promise failed.');
  assert(dawnState.flags.factionPromises.dawnWallGuard === dawnState.turn, 'Dawn promise should be marked kept on the current turn.');
  assert(dawnCity.maxHp > beforeDawnMaxHp && dawnCity.hp > beforeDawnMaxHp, 'Dawn wall promise should reinforce Dawn holdings.');
  assert(dawnState.factions.olundar.relations.dawn > beforeDawnRelation, 'Dawn promise should improve relations.');
  assert(getDiplomacyLedger(dawnState).entries.find((entry) => entry.id === 'dawn').memory.records[0].label === 'Promise Wall Guard', 'Dawn promise should enter diplomatic memory.');
  assert(!makeDiplomaticPromise(dawnState, 'dawn', 'dawnWallGuard').ok, 'Faction promises should not be repeatable.');

  const veyrState = readyState('quality-veyr-promise');
  const beforeFood = veyrState.factions.olundar.resources.food;
  const beforeIron = veyrState.factions.olundar.resources.iron;
  const beforeGold = veyrState.factions.olundar.resources.gold;
  const veyr = makeDiplomaticPromise(veyrState, 'veyr', 'veyrCaravanFund');
  assert(veyr.ok, veyr.reason || 'Veyr caravan promise failed.');
  assert(veyrState.factions.olundar.resources.food === beforeFood + 16, 'Veyr caravan promise should deliver food.');
  assert(veyrState.factions.olundar.resources.iron === beforeIron + 6, 'Veyr caravan promise should deliver iron.');
  assert(veyrState.factions.olundar.resources.gold === beforeGold - 22, 'Veyr caravan promise should spend gold.');

  const mireState = readyState('quality-mire-promise');
  const beforeUnits = mireState.units.length;
  const mire = makeDiplomaticPromise(mireState, 'mire', 'mireMarshRoutes');
  assert(mire.ok, mire.reason || 'Mire marsh promise failed.');
  assert(mireState.units.length > beforeUnits && mireState.units.some((unit) => unit.name === 'Mire Marsh-Route Guide'), 'Mire marsh promise should create a named scout guide.');
  const mireEntry = getDiplomacyLedger(mireState).entries.find((entry) => entry.id === 'mire');
  assert(mireEntry.commitments.find((promise) => promise.id === 'mireMarshRoutes').fulfilled, 'Ledger should mark kept faction promises.');

  const poorState = readyState('quality-promise-poor');
  poorState.factions.olundar.resources.gold = 0;
  const veyrEntry = getDiplomacyLedger(poorState).entries.find((entry) => entry.id === 'veyr');
  assert(veyrEntry.commitments.find((promise) => promise.id === 'veyrCaravanFund').disabled, 'Unaffordable faction promises should be disabled.');
  assert(!makeDiplomaticPromise(poorState, 'veyr', 'veyrCaravanFund').ok, 'Unaffordable faction promises should fail closed.');

  const legacy = readyState('quality-promise-legacy');
  delete legacy.flags.factionPromises;
  const ledger = getDiplomacyLedger(legacy);
  assert(ledger.entries.every((entry) => entry.commitments.every((promise) => !promise.fulfilled)), 'Legacy saves should normalize empty faction promises.');
});

check('faction promise demands create answer or grievance follow-through', () => {
  const readyState = (seed) => {
    const state = createGame(seed);
    for (const id of ['dawn', 'veyr', 'mire']) state.factions[id].discovered = true;
    state.flags.firstAllySeen = true;
    state.factions.olundar.resources = {
      ...state.factions.olundar.resources,
      food: 120,
      wood: 120,
      stone: 80,
      iron: 60,
      gold: 140,
      influence: 8,
      morale: 8
    };
    return state;
  };

  const dawnState = readyState('quality-dawn-demand');
  const dawnCity = dawnState.buildings.find((building) => building.faction === 'dawn' && building.type === 'city');
  assert(makeDiplomaticPromise(dawnState, 'dawn', 'dawnWallGuard').ok, 'Dawn wall promise should set up a later demand.');
  assert(getDiplomacyLedger(dawnState).entries.find((entry) => entry.id === 'dawn').demands.length === 0, 'Promise demand should not appear immediately.');
  dawnState.turn += 3;
  const dawnDemand = getDiplomacyLedger(dawnState).entries.find((entry) => entry.id === 'dawn').demands.find((demand) => demand.id === 'dawnWallWatch');
  assert(dawnDemand && !dawnDemand.disabled && dawnDemand.cost.includes('stone'), 'Dawn demand should become payable with a visible stone cost.');
  const beforeDawnMaxHp = dawnCity.maxHp;
  const beforeDawnRelation = dawnState.factions.olundar.relations.dawn;
  const answeredDawn = resolvePromiseDemand(dawnState, 'dawn', 'dawnWallWatch', 'answer');
  assert(answeredDawn.ok, answeredDawn.reason || 'Dawn demand answer failed.');
  assert(dawnCity.maxHp > beforeDawnMaxHp, 'Answered Dawn demand should reinforce Dawn holdings again.');
  assert(dawnState.factions.olundar.relations.dawn > beforeDawnRelation, 'Answered Dawn demand should improve relations.');
  const dawnAfter = getDiplomacyLedger(dawnState).entries.find((entry) => entry.id === 'dawn');
  assert(dawnAfter.demands.length === 0, 'Answered demand should leave the active demand list.');
  assert(dawnAfter.demandHistory.some((demand) => demand.id === 'dawnWallWatch' && demand.status === 'answered'), 'Answered demand should remain in short ledger history.');
  assert(!resolvePromiseDemand(dawnState, 'dawn', 'dawnWallWatch', 'ignore').ok, 'Resolved demands should not be repeatable.');

  const veyrState = readyState('quality-veyr-demand');
  assert(makeDiplomaticPromise(veyrState, 'veyr', 'veyrCaravanFund').ok, 'Veyr caravan promise should set up a later demand.');
  veyrState.turn += 3;
  const beforeFood = veyrState.factions.olundar.resources.food;
  const beforeIron = veyrState.factions.olundar.resources.iron;
  const beforeGold = veyrState.factions.olundar.resources.gold;
  const answeredVeyr = resolvePromiseDemand(veyrState, 'veyr', 'veyrRouteTolls', 'answer');
  assert(answeredVeyr.ok, answeredVeyr.reason || 'Veyr demand answer failed.');
  assert(veyrState.factions.olundar.resources.food === beforeFood + 18, 'Answered Veyr demand should deliver food.');
  assert(veyrState.factions.olundar.resources.iron === beforeIron + 5, 'Answered Veyr demand should deliver iron.');
  assert(veyrState.factions.olundar.resources.gold === beforeGold - 18, 'Answered Veyr demand should spend toll gold.');

  const mireState = readyState('quality-mire-demand-ignore');
  assert(makeDiplomaticPromise(mireState, 'mire', 'mireMarshRoutes').ok, 'Mire marsh promise should set up a later demand.');
  mireState.turn += 3;
  const beforeGrievances = getDiplomacyLedger(mireState).entries.find((entry) => entry.id === 'mire').memory.grievances;
  const beforeMireRelation = mireState.factions.olundar.relations.mire;
  const ignoredMire = resolvePromiseDemand(mireState, 'mire', 'mireGuideStores', 'ignore');
  assert(ignoredMire.ok, ignoredMire.reason || 'Mire demand ignore failed.');
  const mireAfter = getDiplomacyLedger(mireState).entries.find((entry) => entry.id === 'mire');
  assert(mireAfter.memory.grievances > beforeGrievances, 'Ignored demand should create grievance memory.');
  assert(mireState.factions.olundar.relations.mire < beforeMireRelation, 'Ignored demand should cool relations.');
  assert(mireAfter.demandHistory.some((demand) => demand.id === 'mireGuideStores' && demand.status === 'ignored'), 'Ignored demand should remain in short ledger history.');
  assert(mireAfter.memory.records.some((record) => record.label === 'Guide Stores Vanish'), 'Ignored Mire demand should trigger a raid-style enforcement memory.');

  const enforcementState = readyState('quality-demand-enforcement');
  assert(makeDiplomaticPromise(enforcementState, 'veyr', 'veyrCaravanFund').ok, 'Veyr enforcement setup promise failed.');
  enforcementState.factions.olundar.trades.veyr = true;
  enforcementState.factions.veyr.trades.olundar = true;
  enforcementState.factions.olundar.pacts.veyr = true;
  enforcementState.factions.veyr.pacts.olundar = true;
  enforcementState.factions.olundar.fieldOrders.veyr = 'reinforceCapital';
  enforcementState.turn += 3;
  const beforeEnforcementGold = enforcementState.factions.olundar.resources.gold;
  const beforeEnforcementFood = enforcementState.factions.olundar.resources.food;
  const ignoredVeyr = resolvePromiseDemand(enforcementState, 'veyr', 'veyrRouteTolls', 'ignore');
  assert(ignoredVeyr.ok, ignoredVeyr.reason || 'Veyr enforcement ignore failed.');
  assert(!enforcementState.factions.olundar.trades.veyr && !enforcementState.factions.veyr.trades.olundar, 'Ignored demand should trigger a trade embargo.');
  assert(!enforcementState.factions.olundar.pacts.veyr && !enforcementState.factions.veyr.pacts.olundar, 'Ignored demand should dissolve an active Survival Pact under grievance pressure.');
  assert(!enforcementState.factions.olundar.fieldOrders.veyr, 'Dissolved pacts should clear active field orders.');
  assert(enforcementState.factions.olundar.resources.gold < beforeEnforcementGold && enforcementState.factions.olundar.resources.food < beforeEnforcementFood, 'Broken-promise enforcement should raid relevant stores.');
  const veyrLedger = getDiplomacyLedger(enforcementState).entries.find((entry) => entry.id === 'veyr');
  assert(veyrLedger.memory.records.some((record) => record.label === 'Trade Embargo'), 'Broken-promise enforcement should record the trade embargo.');
  assert(veyrLedger.memory.records.some((record) => record.label === 'Pact Dissolved'), 'Broken-promise enforcement should record pact dissolution.');
  assert(veyrLedger.memory.records.some((record) => record.label === 'Caravan Raid'), 'Broken-promise enforcement should record the raid penalty.');

  const poorState = readyState('quality-demand-poor');
  assert(makeDiplomaticPromise(poorState, 'dawn', 'dawnWallGuard').ok, 'Poor demand setup promise failed.');
  poorState.turn += 3;
  poorState.factions.olundar.resources.stone = 0;
  const poorDemand = getDiplomacyLedger(poorState).entries.find((entry) => entry.id === 'dawn').demands.find((demand) => demand.id === 'dawnWallWatch');
  assert(poorDemand && poorDemand.disabled, 'Unaffordable demand answer should be disabled in the ledger.');
  assert(!resolvePromiseDemand(poorState, 'dawn', 'dawnWallWatch', 'answer').ok, 'Unaffordable demand answer should fail closed.');
  assert(resolvePromiseDemand(poorState, 'dawn', 'dawnWallWatch', 'ignore').ok, 'Unaffordable demand should still allow the political ignore choice.');

  const legacy = readyState('quality-demand-legacy');
  assert(makeDiplomaticPromise(legacy, 'dawn', 'dawnWallGuard').ok, 'Legacy demand setup promise failed.');
  delete legacy.flags.promiseDemands;
  legacy.turn += 3;
  assert(getDiplomacyLedger(legacy).entries.find((entry) => entry.id === 'dawn').demands.some((demand) => demand.id === 'dawnWallWatch'), 'Legacy saves without demand records should normalize and show due demands.');
});

check('hostage tribute spends stores and musters a delayed company', () => {
  const poor = createGame({ scenarioId: 'founding', difficultyId: 'chronicle', seed: 'quality-tribute-poor' });
  poor.factions.dawn.discovered = true;
  poor.factions.olundar.population = 7;
  const refused = performDiplomacy(poor, 'dawn', 'tribute');
  assert(!refused.ok, 'Tribute should refuse when the city cannot spare an envoy.');
  assert(poor.factions.olundar.population === 7, 'A refused tribute should not spend population.');

  const state = createGame({ scenarioId: 'founding', difficultyId: 'chronicle', seed: 'quality-tribute' });
  state.factions.dawn.discovered = true;
  const beforeGold = state.factions.olundar.resources.gold;
  const beforeFood = state.factions.olundar.resources.food;
  const beforeDawn = state.units.filter((unit) => unit.faction === 'dawn').length;
  const sent = performDiplomacy(state, 'dawn', 'tribute');
  assert(sent.ok, sent.reason || 'Hostage tribute should be accepted.');
  assert(state.factions.olundar.population === 47, 'Tribute should spend one population envoy.');
  assert(state.factions.olundar.resources.gold === beforeGold - 14, 'Tribute should spend gold.');
  assert(state.factions.olundar.resources.food === beforeFood - 10, 'Tribute should spend food.');
  assert(!performDiplomacy(state, 'dawn', 'tribute').ok, 'A second tribute should wait until the first company arrives.');
  assert(getDiplomacyLedger(state).entries.find((entry) => entry.id === 'dawn').tags.some((tag) => tag.startsWith('Tribute due T')), 'The ledger should show when the tribute company is due.');
  endTurn(state);
  endTurn(state);
  assert(state.units.filter((unit) => unit.faction === 'dawn').length === beforeDawn, 'The tribute company should stay off the map before its due turn.');
  endTurn(state);
  assert(state.units.some((unit) => unit.name === 'Dawnward Hostage-Spear' && unit.faction === 'dawn'), 'Dawnward should muster its own company when the tribute comes due.');
  assert(getDiplomacyLedger(state).entries.find((entry) => entry.id === 'dawn').memory.records.some((record) => record.label === 'Hostage Returned'), 'The returned company should be recorded as fulfilled diplomatic memory.');

  const broken = createGame({ scenarioId: 'founding', difficultyId: 'chronicle', seed: 'quality-tribute-war' });
  broken.factions.veyr.discovered = true;
  assert(performDiplomacy(broken, 'veyr', 'tribute').ok, 'Veyr tribute setup should succeed.');
  broken.factions.olundar.atWar.veyr = true;
  broken.factions.veyr.atWar.olundar = true;
  endTurn(broken);
  endTurn(broken);
  endTurn(broken);
  assert(!broken.units.some((unit) => unit.name === 'Veyr Hostage-Rider'), 'Rivalry should void the hostage company.');
});

check('pact field orders steer allied AI', () => {
  const reinforce = createGame('quality-field-order-reinforce');
  reinforce.factions.dawn.discovered = true;
  reinforce.factions.olundar.pacts.dawn = true;
  reinforce.factions.dawn.pacts.olundar = true;
  reinforce.factions.olundar.relations.dawn = 45;
  reinforce.factions.dawn.relations.olundar = 45;
  const order = setFieldOrder(reinforce, 'dawn', 'reinforceCapital');
  assert(order.ok, order.reason || 'Field order setup failed.');
  assert(getDiplomacyLedger(reinforce).entries.find((entry) => entry.id === 'dawn').fieldOrder.id === 'reinforceCapital', 'Ledger should show the active field order.');
  reinforce.turn = 3;
  const beforeNearCapital = reinforce.units.filter((unit) => unit.faction === 'dawn' && Math.abs(unit.x - 7) + Math.abs(unit.y - 16) <= 5).length;
  endTurn(reinforce);
  const afterNearCapital = reinforce.units.filter((unit) => unit.faction === 'dawn' && Math.abs(unit.x - 7) + Math.abs(unit.y - 16) <= 5).length;
  assert(afterNearCapital > beforeNearCapital, 'Reinforce Capital should muster pact units near Olundar Prime.');

  const harass = createGame('quality-field-order-harass');
  harass.factions.dawn.discovered = true;
  harass.factions.olundar.pacts.dawn = true;
  harass.factions.dawn.pacts.olundar = true;
  harass.factions.olundar.relations.dawn = 45;
  harass.factions.dawn.relations.olundar = 45;
  const harassOrder = setFieldOrder(harass, 'dawn', 'harassDeadworks');
  assert(harassOrder.ok, harassOrder.reason || 'Harass order setup failed.');
  const spear = harass.units.find((unit) => unit.faction === 'dawn' && unit.type === 'spearGuard');
  const bonePit = harass.buildings.find((building) => building.faction === 'dead' && building.type === 'bonePit');
  const beforeDistance = Math.abs(spear.x - bonePit.x) + Math.abs(spear.y - bonePit.y);
  endTurn(harass);
  const afterSpear = harass.units.find((unit) => unit.id === spear.id);
  const afterDistance = Math.abs(afterSpear.x - bonePit.x) + Math.abs(afterSpear.y - bonePit.y);
  assert(afterDistance < beforeDistance, 'Harass Deadworks should move allied units toward Deadwalker structures.');

  const intercept = createGame({ scenarioId: 'founding', difficultyId: 'chronicle', seed: 'quality-field-order-intercept' });
  intercept.units = [];
  intercept.factions.dawn.discovered = true;
  intercept.factions.olundar.pacts.dawn = true;
  intercept.factions.dawn.pacts.olundar = true;
  intercept.factions.olundar.relations.dawn = 45;
  intercept.factions.dawn.relations.olundar = 45;
  const interceptOrder = setFieldOrder(intercept, 'dawn', 'defendRoads');
  assert(interceptOrder.ok, interceptOrder.reason || 'Intercept order setup failed.');
  const capital = intercept.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
  const ally = addUnit(intercept, 'spearGuard', 'dawn', capital.x + 7, capital.y - 1, { name: 'Dawnward Interceptor' });
  const marcher = addUnit(intercept, 'boneThrall', 'dead', capital.x + 12, capital.y, { name: 'March Column' });
  marcher.march = true;
  endTurn(intercept);
  const allyAfter = intercept.units.find((unit) => unit.id === ally.id);
  const marcherAfter = intercept.units.find((unit) => unit.id === marcher.id);
  assert(
    allyAfter && marcherAfter && allyAfter.y === capital.y && allyAfter.x > capital.x && allyAfter.x < marcherAfter.x,
    'Defend Roads should move pact allies onto the active Deadwalker march lane before it reaches Olundar Prime.'
  );
  assert(
    getDiplomacyLedger(intercept).entries.find((entry) => entry.id === 'dawn').memory.records.some((record) => record.label === 'March Intercepted'),
    'Pact interception should be recorded as fulfilled field-order memory.'
  );
});

check('living faction war aims guide pre-pact behavior', () => {
  const ledgerState = createGame('quality-war-aim-ledger');
  for (const id of ['dawn', 'veyr', 'mire']) ledgerState.factions[id].discovered = true;
  ledgerState.factions.olundar.resources.gold = 0;
  const entries = getDiplomacyLedger(ledgerState).entries;
  assert(entries.find((entry) => entry.id === 'dawn').warAim.id === 'dawnBulwark', 'Dawn should expose its defensive war aim.');
  assert(entries.find((entry) => entry.id === 'veyr').warAim.id === 'veyrRaid', 'Veyr should expose its raiding war aim.');
  assert(entries.find((entry) => entry.id === 'mire').warAim.id === 'mireScout', 'Mire should expose its scouting war aim.');
  assert(entries.find((entry) => entry.id === 'veyr').tags.some((tag) => tag.includes('Raid for Leverage')), 'Ledger tags should summarize pre-pact war aims.');

  const state = createGame('quality-war-aim-ai');
  state.factions.veyr.discovered = true;
  state.factions.mire.discovered = true;
  const veyrCavalry = state.units.find((unit) => unit.faction === 'veyr' && unit.type === 'cavalry');
  const mireScout = state.units.find((unit) => unit.faction === 'mire' && unit.type === 'scout');
  const bonePit = state.buildings.find((building) => building.faction === 'dead' && building.type === 'bonePit');
  const veyrBefore = Math.abs(veyrCavalry.x - bonePit.x) + Math.abs(veyrCavalry.y - bonePit.y);
  const mireBefore = Math.abs(mireScout.x - bonePit.x) + Math.abs(mireScout.y - bonePit.y);
  endTurn(state);
  const veyrAfter = state.units.find((unit) => unit.id === veyrCavalry.id);
  const mireAfter = state.units.find((unit) => unit.id === mireScout.id);
  const veyrDistance = Math.abs(veyrAfter.x - bonePit.x) + Math.abs(veyrAfter.y - bonePit.y);
  const mireDistance = Math.abs(mireAfter.x - bonePit.x) + Math.abs(mireAfter.y - bonePit.y);
  assert(veyrDistance < veyrBefore, 'Veyr should raid toward Deadwalker works before a pact.');
  assert(mireDistance < mireBefore, 'Mire should scout toward the blight before a pact.');
  assert(state.messages.some((message) => message.text.includes('rides for Deadwalker spoils')), 'Discovered war aims should create a chronicle notice.');
});

check('strategic map lenses expose planning layers', () => {
  const state = createGame('quality-strategic-lens');
  const city = state.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
  assert(city && isTileSupplied(state, city.x, city.y), 'Capital should seed supply reach.');

  const roads = getStrategicMapLens(state, 'roads');
  assert(roads.tiles.some((tile) => tile.kind === 'road'), 'Road lens should highlight revealed road tiles.');
  assert(roads.markers.some((marker) => marker.kind === 'logistics'), 'Road lens should mark logistics nodes.');

  const supply = getStrategicMapLens(state, 'supply');
  assert(supply.tiles.some((tile) => tile.kind === 'supply' && tile.x === city.x && tile.y === city.y), 'Supply lens should include the capital tile.');
  assert(supply.markers.some((marker) => marker.kind === 'supplyNode'), 'Supply lens should mark supply nodes.');

  const bonePit = state.buildings.find((building) => building.faction === 'dead' && building.type === 'bonePit');
  const boneIndex = bonePit.y * MAP_WIDTH + bonePit.x;
  state.revealed[boneIndex] = true;
  state.visible[boneIndex] = true;
  const boneTile = tileAt(state, bonePit.x, bonePit.y);
  boneTile.blight = 7;
  boneTile.terrain = 'blight';
  const blight = getStrategicMapLens(state, 'blight');
  assert(blight.tiles.some((tile) => tile.kind === 'blight' && tile.x === bonePit.x && tile.y === bonePit.y), 'Blight lens should highlight revealed blight.');
  assert(blight.markers.some((marker) => marker.kind === 'deadwork'), 'Blight lens should mark known Deadwalker structures.');

  state.factions.dawn.discovered = true;
  state.factions.olundar.pacts.dawn = true;
  state.factions.dawn.pacts.olundar = true;
  updateVisibility(state);
  const alliance = getStrategicMapLens(state, 'alliance');
  assert(alliance.tiles.some((tile) => tile.kind === 'allianceVision' && tile.tone === 'dawn'), 'Alliance lens should show Survival Pact vision.');
  assert(alliance.markers.some((marker) => marker.kind === 'allyHolding' || marker.kind === 'allyUnit'), 'Alliance lens should mark pact ally positions.');
  state.crises.missions.push({ id: 'm-test', type: 'repair', name: 'Test Mission', text: 'Marked task.', required: 'engineer', tone: 'info', x: city.x, y: city.y, createdTurn: state.turn, completedTurn: null, rewardText: 'Test reward.' });
  const missions = getStrategicMapLens(state, 'missions');
  assert(missions.markers.some((marker) => marker.kind === 'missionTarget' && marker.x === city.x && marker.y === city.y), 'Mission lens should mark active aftermath missions.');
  assert(getStrategicMapLens(state, 'unknown').id === 'normal', 'Unknown map lens ids should fall back to normal.');
});

check('audio cue registry stays lightweight and browser-safe', () => {
  const summary = validateAudioCueRegistry(AUDIO_CUES);
  assert(summary.count >= 10, 'Audio registry should cover core game feedback states.');
  assert(summary.ids.includes('attack') && summary.ids.includes('turn') && summary.ids.includes('fanfare'), 'Audio registry is missing important gameplay cues.');
  assert(summary.totalDuration < 3, 'Total procedural cue budget should stay lightweight.');
});

check('player settings are valid and persistable', () => {
  const summary = validateSettingsConfig();
  const corrupt = normalizeSettings({ audioVolume: 900, motion: 'spin', mapScale: 'cinema' });
  const reduced = normalizeSettings({ audioVolume: '33', motion: 'reduced', mapScale: 'expanded' });

  assert(summary.motionIds.length >= 2 && summary.motionIds.includes('reduced'), 'Settings should include reduced motion.');
  assert(summary.mapScaleIds.length >= 3 && summary.mapScaleIds.includes('compact') && summary.mapScaleIds.includes('expanded'), 'Settings should include compact and expanded map scale options.');
  assert(DEFAULT_SETTINGS.audioVolume === 58, 'Default audio volume should match the original mix level.');
  assert(corrupt.audioVolume === 100 && corrupt.motion === DEFAULT_SETTINGS.motion && corrupt.mapScale === DEFAULT_SETTINGS.mapScale, 'Settings normalization should clamp or recover bad values.');
  assert(reduced.audioVolume === 33 && reduced.motion === 'reduced' && reduced.mapScale === 'expanded', 'Settings normalization should preserve valid choices.');
  for (const preset of Object.values(MAP_SCALE_PRESETS)) {
    assert(preset.maxHeightFloor >= preset.minHeight, `Map scale ${preset.id} has invalid heights.`);
  }
  for (const mode of Object.values(MOTION_MODES)) {
    assert(mode.label.length <= 24, `Motion mode ${mode.id} label is too long for mobile cards.`);
  }
});

check('unit cosmetics unlock and persist across campaigns', () => {
  const summary = validateCosmeticsConfig();
  const storage = memoryStorage();
  const baseProfile = readCosmeticProfile(storage);
  const corrupt = normalizeCosmeticProfile({ selectedBannerColorId: 'void', unlockedBannerColorIds: ['void'], selectedUnitVariantId: 'missing' });

  assert(summary.bannerColorIds.includes('sun-gold') && summary.unitVariantIds.includes('classic'), 'Cosmetics need default Olundaran banner and variant ids.');
  assert(Object.keys(COSMETICS.bannerColors).length >= 5, 'Cosmetics should include multiple unlockable banner colors.');
  assert(Object.keys(COSMETICS.unitVariants).length >= 4, 'Cosmetics should include multiple unlockable unit variants.');
  assert(baseProfile.selectedBannerColorId === DEFAULT_COSMETIC_PROFILE.selectedBannerColorId, 'Empty cosmetic storage should load the default banner.');
  assert(corrupt.selectedBannerColorId === DEFAULT_COSMETIC_PROFILE.selectedBannerColorId && !corrupt.unlockedBannerColorIds.includes('void'), 'Cosmetic normalization should recover corrupt profile ids.');

  const state = createGame({ scenarioId: 'weeklyChallenge' });
  const result = updateCosmeticProfileFromState(baseProfile, state);
  assert(result.unlocked.some((item) => item.id === 'challenge-white'), 'Weekly Challenge should unlock the challenge banner color.');
  assert(result.profile.unlockedUnitVariantIds.includes('challenge-laurel'), 'Weekly Challenge should unlock the challenge unit variant.');

  const selected = setSelectedCosmetics(result.profile, { bannerColorId: 'challenge-white', unitVariantId: 'challenge-laurel' });
  const saved = saveCosmeticProfile(selected, storage);
  const reloaded = readCosmeticProfile(storage);
  assert(saved.selectedBannerColorId === 'challenge-white' && reloaded.selectedUnitVariantId === 'challenge-laurel', 'Cosmetic selections should persist through storage.');

  const style = cosmeticStyleForUnit(reloaded, { faction: 'olundar', type: 'scout' }, '#f0c866');
  const enemyStyle = cosmeticStyleForUnit(reloaded, { faction: 'dead', type: 'boneThrall' }, '#91e88b');
  assert(style.bannerColor === COSMETICS.bannerColors['challenge-white'].color && style.emblem === 'laurel', 'Olundaran unit style should use selected cosmetics.');
  assert(enemyStyle.bannerColor === '#91e88b' && !enemyStyle.custom, 'Non-player units should not inherit player cosmetics.');
});

check('pwa install shell references real app assets', () => {
  const index = readProjectFile('index.html');
  const manifest = JSON.parse(readProjectFile('manifest.webmanifest'));
  const serviceWorker = readProjectFile('sw.js');
  const main = readProjectFile('src/main.js');
  const pwaRuntime = readProjectFile('src/pwa.js');
  const server = readProjectFile('tools/serve.mjs');
  const shellAssets = parseServiceWorkerAssets(serviceWorker);

  assert(index.includes('rel="manifest" href="./manifest.webmanifest"'), 'Index must link the web app manifest.');
  assert(index.includes('name="theme-color"'), 'Index should expose a theme color for installed surfaces.');
  assert(index.includes('id="installTop"'), 'Install affordance is missing from the top bar.');
  assert(manifest.name.includes('Olundar') && manifest.short_name === 'Olundar', 'Manifest should identify the game clearly.');
  assert(manifest.start_url === './' && manifest.scope === './', 'Manifest start URL and scope should stay repo-relative.');
  assert(manifest.display === 'standalone', 'Manifest should launch as a standalone app.');
  assert(manifest.icons.some((icon) => icon.src === './assets/icons/olundar-icon.svg' && icon.purpose.includes('maskable')), 'Manifest needs the maskable Olundar icon.');
  for (const icon of manifest.icons) assert(webPathExists(icon.src), `Manifest icon missing: ${icon.src}`);

  assert(main.includes("import { registerPwa } from './pwa.js';") && main.includes('registerPwa();'), 'Main runtime should initialize PWA registration.');
  assert(pwaRuntime.includes('serviceWorker.register'), 'Runtime should register the service worker.');
  assert(pwaRuntime.includes('beforeinstallprompt'), 'Runtime should expose install prompts when the browser supports them.');
  assert(server.includes("'.webmanifest': 'application/manifest+json; charset=utf-8'"), 'Local server should serve manifests with the correct MIME type.');
  assert(serviceWorker.includes("const CACHE_NAME = 'olundar-pwa-v"), 'Service worker cache name should be versioned.');
  assert(serviceWorker.includes("request.mode === 'navigate'"), 'Service worker should provide an offline navigation fallback.');

  const requiredAssets = [
    './',
    './index.html',
    './manifest.webmanifest',
    './assets/icons/olundar-icon.svg',
    './data/cosmetics.json',
    './src/main.js',
    './src/cosmetics.js',
    './src/pwa.js',
    './src/rules.js',
    './src/saveTransfer.js',
    './src/settings.js',
    './src/style.css'
  ];
  for (const asset of requiredAssets) assert(shellAssets.includes(asset), `Service worker shell cache missing ${asset}.`);
  for (const asset of shellAssets) {
    assert(!asset.startsWith('http'), `Service worker asset should be relative: ${asset}`);
    assert(webPathExists(asset), `Service worker caches missing asset: ${asset}`);
  }
});

check('github pages workflow publishes the playable app', () => {
  const workflow = readProjectFile('.github/workflows/pages.yml');

  assert(workflow.includes('Deploy Olundar to GitHub Pages'), 'Pages workflow should be named for Olundar deployment.');
  assert(workflow.includes('branches: [main]'), 'Pages workflow should publish from main.');
  assert(workflow.includes('npm run quality:check'), 'Pages workflow should run the quality gate before deploy.');
  assert(workflow.includes('node-version: 24'), 'Pages workflow should use the current GitHub Actions Node runtime.');
  assert(workflow.includes('actions/configure-pages@v5') && workflow.includes('enablement: true'), 'Pages workflow should configure and request GitHub Pages enablement.');
  assert(workflow.includes('actions/upload-pages-artifact@v3') && workflow.includes('path: .'), 'Pages workflow should upload the static app root.');
  assert(workflow.includes('actions/deploy-pages@v4'), 'Pages workflow should deploy through GitHub Pages.');
});

check('play board stays fast and readable', () => {
  const index = readProjectFile('index.html');
  const play = readProjectFile('src/play/main.js');
  const board = readProjectFile('src/play/board.js');
  const css = readProjectFile('src/play/play.css');
  assert(index.includes('src="./src/play/main.js"') && index.includes('id="board"') && index.includes('id="dock"') && index.includes('id="endTurn"'), 'The played page should boot the square board and a single command dock.');
  assert(!index.includes('class="map-help"') && !index.includes('id="mapIntel"') && !index.includes('id="mapTurnReport"'), 'The map should not carry a second stack of help, intel, and turn-report overlays.');
  assert(board.includes('const terrain = document.createElement(\'canvas\')') && board.includes('if (terrainKey !== view.cacheKey)') && board.includes('function paintTerrain') && board.includes('export { movementField }'), 'Terrain should be cached, and movement reach should be a flood fill rather than a path search per hover.');
  const atlas = readProjectFile('assets/sprites/unit-atlas.svg');
  for (const id of ['scout', 'legionary', 'spearGuard', 'archer', 'cavalry', 'engineer', 'onager', 'boneThrall', 'corpseArcher', 'graveKnight', 'lichBoss']) {
    assert(atlas.includes(`id="${id}"`) && board.includes(`'${id}'`), `Unit ${id} needs its own sprite frame.`);
  }
  assert(board.includes('ctx.drawImage') && board.includes('unit-atlas.png') && play.includes('loadUnitSprites'), 'The board should draw each unit from the painted unit atlas.');
  assert(play.includes('function renderGlance') && play.includes('if (!same)') && play.includes('executePlayerCommand'), 'Hover should update one status line and the piece layer, and orders should go through the command history.');
  assert(css.includes('touch-action: none') && /\.stage\s*\{/.test(css) && index.includes('class="stage"'), 'The table should fill the page, with the command panels laid over it.');
  const table = readProjectFile('src/table/table.js');
  assert(play.includes('createTable(') && play.includes('createBoard('), 'The 3D table should fall back to the flat board where WebGL is missing.');
  assert(table.includes('setInsets') && table.includes('landKinds'), 'The camera must respect the panels, and land must only be rebuilt when its kinds change.');
  const state = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-board' });
  const scout = state.units.find((unit) => unit.faction === 'olundar' && unit.type === 'scout');
  const field = movementField(state, scout);
  assert(field.size > 0, 'A fresh scout should have legal moves on the new board.');
  assert([...field.values()].every((cost) => cost <= effectiveMoveRange(state, scout)), 'Movement highlights must stay inside the unit move budget.');
});

check('scenario and difficulty presets change campaign shape', () => {
  const founding = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-scenario' });
  const dawnroad = createGame({ scenarioId: 'dawnroad', difficultyId: 'standard', seed: 'quality-scenario' });
  const ironVanguard = createGame({ scenarioId: 'ironVanguard', difficultyId: 'legion', seed: 'quality-scenario' });
  const mireVeil = createGame({ scenarioId: 'mireVeil', difficultyId: 'standard', seed: 'quality-scenario' });
  const hollowEclipse = createGame({ scenarioId: 'hollowEclipse', difficultyId: 'hollowCrown', seed: 'quality-scenario' });
  const procedural = createGame({ scenarioId: 'proceduralFrontier', difficultyId: 'standard', seed: 'quality-procedural-a' });
  const proceduralVariants = ['quality-procedural-a', 'quality-procedural-b', 'quality-procedural-c', 'quality-procedural-d']
    .map((seed) => createGame({ scenarioId: 'proceduralFrontier', difficultyId: 'standard', seed }));
  const weekly = getWeeklyChallenge('2026-06-20T12:00:00.000Z');
  const challenge = createGame({ scenarioId: 'weeklyChallenge', difficultyId: 'chronicle', seed: 'ignored-seed', challengeDate: '2026-06-20T12:00:00.000Z' });
  const nextChallenge = createGame({ scenarioId: 'weeklyChallenge', challengeDate: '2026-06-27T12:00:00.000Z' });
  const chronicle = createGame({ scenarioId: 'founding', difficultyId: 'chronicle', seed: 'quality-scenario' });
  const hollow = createGame({ scenarioId: 'founding', difficultyId: 'hollowCrown', seed: 'quality-scenario' });

  assert(Object.keys(SCENARIOS).length >= 9, 'Campaign setup should include the three replayability scenarios, procedural frontier, and weekly challenge.');
  assert(dawnroad.campaign.scenarioName === SCENARIOS.dawnroad.name, 'Scenario name is not preserved in campaign metadata.');
  assert(dawnroad.units.some((u) => u.name === 'Road Oath-Spear'), 'Dawnward Road scenario should add its sworn spear.');
  assert(dawnroad.factions.olundar.resources.influence > founding.factions.olundar.resources.influence, 'Scenario resource changes did not apply.');
  assert(ironVanguard.units.some((u) => u.name === 'First Vanguard Onager') && ironVanguard.buildings.some((b) => b.name === 'Vanguard Siege Yard'), 'Iron Vanguard should start with a siege unit and workshop.');
  assert(tileAt(ironVanguard, 9, 18).terrain === 'hills' && tileAt(ironVanguard, 11, 18).terrain === 'ruins', 'Iron Vanguard should reshape nearby iron terrain.');
  assert(mireVeil.units.some((u) => u.name === 'Veil Route Scout') && tileAt(mireVeil, 6, 18).terrain === 'marsh' && tileAt(mireVeil, 7, 18).terrain === 'river', 'Mire Veil should add route scout and marsh terrain.');
  assert(hollowEclipse.buildings.some((b) => b.name === 'Eclipse Rally Banner') && hollowEclipse.buildings.some((b) => b.name === 'Eclipse Bone Pit'), 'Hollow Eclipse should start with a forward banner and closer deadwork.');
  assert(tileAt(hollowEclipse, 20, 15).terrain === 'blight' && tileAt(hollowEclipse, 20, 15).blight >= 5, 'Hollow Eclipse should push blight closer to the front.');
  assert(getWarCouncil(ironVanguard).campaign.victoryConditions.some((condition) => condition.id === 'ironDeadworks'), 'War council should expose scenario victory conditions.');
  assert(ironVanguard.objectives.includes('Crack three deadworks') && getObjectiveProgress(ironVanguard).length === ironVanguard.objectives.length, 'Scenario victory conditions should become live objective progress.');
  assert(procedural.campaign.scenarioId === 'proceduralFrontier' && procedural.campaign.scenarioName.startsWith('Procedural Frontier:'), 'Procedural campaigns should preserve generated scenario metadata.');
  assert(procedural.campaign.deadwalkerMarch && procedural.deadwalker.nextMarchTurn === procedural.campaign.deadwalkerMarch.firstTurn, 'Procedural campaigns should randomize Deadwalker march cadence.');
  assert(procedural.objectives.includes('End the seeded frontier war') && getWarCouncil(procedural).campaign.victoryConditions.some((condition) => condition.id === 'proceduralDeadworks'), 'Procedural victory conditions should become live campaign goals.');
  const proceduralDawn = procedural.buildings.find((building) => building.faction === 'dawn' && building.type === 'city');
  const proceduralDeadPortal = procedural.buildings.find((building) => building.faction === 'dead' && building.type === 'portal');
  assert(proceduralDawn && (proceduralDawn.x !== 14 || proceduralDawn.y !== 5) && tileAt(procedural, proceduralDawn.x, proceduralDawn.y).road, 'Procedural campaign should relocate living faction placement onto reachable seeded roads.');
  assert(proceduralDeadPortal && (proceduralDeadPortal.x !== 38 || proceduralDeadPortal.y !== 7) && tileAt(procedural, proceduralDeadPortal.x, proceduralDeadPortal.y).terrain === 'blight', 'Procedural campaign should relocate the Deadwalker front into seeded blight.');
  const proceduralSignatures = new Set(proceduralVariants.map((game) => {
    const dawn = game.buildings.find((building) => building.faction === 'dawn' && building.type === 'city');
    const portal = game.buildings.find((building) => building.faction === 'dead' && building.type === 'portal');
    return `${game.campaign.scenarioName}|${dawn?.x},${dawn?.y}|${portal?.x},${portal?.y}|${game.campaign.deadwalkerMarch?.firstTurn}|${game.factions.olundar.resources.food},${game.factions.olundar.resources.iron},${game.factions.olundar.resources.gold}`;
  }));
  assert(proceduralSignatures.size >= 2, 'Procedural campaign seeds should produce distinct faction placement, scarcity, or cadence signatures.');
  const proceduralLoaded = deserializeState(serializeState(procedural));
  assert(proceduralLoaded.campaign.scenarioName === procedural.campaign.scenarioName && proceduralLoaded.campaign.deadwalkerMarch.firstTurn === procedural.campaign.deadwalkerMarch.firstTurn && proceduralLoaded.objectives.includes('End the seeded frontier war'), 'Procedural campaign metadata should survive save/load normalization.');
  assert(weekly.weekId === '2026-W25' && weekly.seed === 'Olundar-Weekly-2026-W25', 'Weekly challenge seed should be deterministic from the ISO week.');
  assert(challenge.campaign.scenarioId === 'weeklyChallenge' && challenge.campaign.challenge.weekId === weekly.weekId && challenge.seed === weekly.seed, 'Weekly Challenge should create a locked weekly campaign seed.');
  assert(challenge.campaign.difficultyId === SCENARIOS.weeklyChallenge.difficultyId && challenge.campaign.difficultyId !== 'chronicle', 'Weekly Challenge should ignore non-leaderboard difficulty overrides.');
  assert(nextChallenge.campaign.challenge.weekId !== challenge.campaign.challenge.weekId && nextChallenge.seed !== challenge.seed, 'Weekly Challenge should rotate to a new seed when the ISO week changes.');
  const challengeExport = getChallengeLeaderboardExport(challenge, '2026-06-20T13:00:00.000Z');
  assert(challengeExport.eligible && challengeExport.type === 'olundar.weeklyChallenge.leaderboard.v1' && challengeExport.challenge.weekId === weekly.weekId, 'Weekly Challenge should export eligible leaderboard JSON metadata.');
  assert(challengeExport.leaderboard.entries.length === 1 && challengeExport.leaderboard.entries[0].score > 0 && challengeExport.leaderboard.entries[0].objectivesTotal === challenge.objectives.length, 'Weekly Challenge leaderboard export should include a scored local entry.');
  const challengeLoaded = deserializeState(serializeState(challenge));
  assert(challengeLoaded.campaign.challenge.weekId === challenge.campaign.challenge.weekId && challengeLoaded.seed === challenge.seed && getChallengeLeaderboardExport(challengeLoaded).eligible, 'Weekly Challenge metadata should survive save/load and remain exportable.');
  assert(chronicle.factions.olundar.resources.food > founding.factions.olundar.resources.food, 'Chronicle should give more opening resources.');
  assert(hollow.factions.olundar.resources.morale < founding.factions.olundar.resources.morale, 'Hollow Crown should start with lower morale.');

  const chronicleDeadBefore = chronicle.units.filter((u) => u.faction === 'dead').length;
  const hollowDeadBefore = hollow.units.filter((u) => u.faction === 'dead').length;
  endTurn(chronicle);
  endTurn(hollow);
  const chronicleNewDead = chronicle.units.filter((u) => u.faction === 'dead').length - chronicleDeadBefore;
  const hollowNewDead = hollow.units.filter((u) => u.faction === 'dead').length - hollowDeadBefore;
  assert(chronicleNewDead === 0, 'Chronicle should delay the first Deadwalker spawn.');
  assert(hollowNewDead > 0, 'Hollow Crown should spawn Deadwalkers immediately.');
});

check('mod menu exposes a validated visual scenario editor', () => {
  const mainSource = readProjectFile('src/main.js');
  const styleSource = readProjectFile('src/style.css');
  const swSource = readProjectFile('sw.js');
  assert(mainSource.includes('function scenarioEditorMarkup') && mainSource.includes('function scenarioEditorGridMarkup') && mainSource.includes('function scenarioEditorToScenario'), 'Mod Menu should include a visual scenario editor that emits scenario JSON.');
  assert(mainSource.includes('data-action="paint-scenario-terrain"') && mainSource.includes('data-action="add-scenario-unit"') && mainSource.includes('data-action="remove-scenario-unit"') && mainSource.includes('customScenarioVictoryPreset'), 'Visual scenario editor should support terrain painting, unit placement, and victory setup.');
  assert(mainSource.includes('id="modScenarioJson"') && mainSource.includes('function parseCustomScenarioFromForm') && mainSource.includes('function validateCustomScenario') && mainSource.includes('function mergeContentTable'), 'Custom scenario JSON and content patches should be parsed, merged, and validated before loading.');
  assert(mainSource.includes('#modTerrainPatch') && mainSource.includes('TERRAIN: mergeContentTable') && mainSource.includes('applyContentBundle(pack.nextBundle)') && mainSource.includes('renderCampaignSetup(pack.scenario.id'), 'Custom units, buildings, terrain, and scenarios should flow into the content bundle without code changes.');
  assert(mainSource.includes('createModPackBlob') && mainSource.includes('readModPackArchive') && mainSource.includes('data-action="export-mod-pack"') && mainSource.includes('data-action="import-mod-pack"') && mainSource.includes('id="modPackImportInput"'), 'Mod Menu should export and import validated mod packs as ZIP files.');
  assert(styleSource.includes('.scenario-editor-grid') && styleSource.includes('.scenario-editor-cell') && styleSource.includes('.scenario-editor-roster') && styleSource.includes('.terrain-blight'), 'Scenario editor needs responsive terrain, roster, and terrain-state styling.');
  assert(styleSource.includes('.mod-pack-actions') && swSource.includes('./src/mod-packs.js'), 'Mod pack controls should be styled and cached for the PWA shell.');
  const samplePack = {
    'manifest.json': JSON.stringify({ type: MOD_PACK_TYPE, files: { scenario: 'scenario.json', units: 'units.json', buildings: 'buildings.json', terrain: 'terrain.json' } }),
    'scenario.json': JSON.stringify({ id: 'modScenario', name: 'Zip Frontier', seed: 'Zip-Frontier', difficultyId: 'standard', text: 'ZIP roundtrip scenario.', victoryConditions: [{ id: 'zipPortal', type: 'portal', label: 'Break Zip Gate', text: 'Destroy the portal.' }] }),
    'units.json': JSON.stringify({ scout: { move: 5 } }),
    'buildings.json': JSON.stringify({ farm: { buildTurns: 1 } }),
    'terrain.json': JSON.stringify({})
  };
  const archive = createModPackArchive(samplePack);
  const unpacked = parseModPackArchive(archive);
  assert(JSON.parse(unpacked['manifest.json']).type === MOD_PACK_TYPE && JSON.parse(unpacked['units.json']).scout.move === 5 && JSON.parse(unpacked['scenario.json']).name === 'Zip Frontier', 'Mod pack ZIP archives should roundtrip manifest, scenario, and patch files.');
});

check('strategic path exists from Olundar toward the portal front', () => {
  const state = createGame('quality-path');
  const scout = state.units.find((u) => u.faction === 'olundar' && u.type === 'scout');
  const path = findPath(state, scout, 34, 7, Infinity);
  assert(path && path.path.length > 0, 'No land path from Olundar toward the eastern portal front.');
});

check('training pays resources and musters a unit', () => {
  const state = createGame('quality-training');
  const city = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
  const beforeFood = state.factions.olundar.resources.food;
  const beforeScouts = state.units.filter((u) => u.faction === 'olundar' && u.type === 'scout').length;
  const result = startTraining(state, city.id, 'scout');
  assert(result.ok, result.reason || 'Training failed unexpectedly.');
  assert(state.factions.olundar.resources.food < beforeFood, 'Training did not deduct resources.');
  endTurn(state);
  endTurn(state);
  const afterScouts = state.units.filter((u) => u.faction === 'olundar' && u.type === 'scout').length;
  assert(afterScouts === beforeScouts + 1, 'Trained scout did not muster after its queue completed.');
});

check('construction validates placement and completes', () => {
  const state = createGame('quality-construction');
  const engineer = state.units.find((u) => u.faction === 'olundar' && u.type === 'engineer');
  const result = startConstruction(state, engineer.id, 'road', engineer.x, engineer.y);
  assert(result.ok, result.reason || 'Road construction failed.');
  assert(tileAt(state, engineer.x, engineer.y).road, 'Road flag not set on construction tile.');
  endTurn(state);
  const road = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'road' && b.x === engineer.x && b.y === engineer.y);
  assert(road && road.turnsLeft === 0, 'Road did not complete after one turn.');
});

check('building upgrades improve long-term planning', () => {
  const state = createGame('quality-upgrade');
  const city = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
  const beforeGold = state.factions.olundar.resources.gold;
  const beforeHousing = state.factions.olundar.housing;
  const beforeHp = city.maxHp;
  const beforeQueueLimit = trainingQueueLimit(city);
  const result = upgradeBuilding(state, city.id);
  assert(result.ok, result.reason || 'City upgrade failed.');
  assert(city.upgraded === 1, 'Upgrade tier did not advance.');
  assert(city.maxHp > beforeHp, 'Upgrade did not improve building durability.');
  assert(trainingQueueLimit(city) > beforeQueueLimit, 'Upgrade did not increase training queue capacity.');
  assert(state.factions.olundar.housing > beforeHousing, 'City upgrade did not increase housing.');
  assert(state.factions.olundar.resources.gold < beforeGold, 'Upgrade did not spend resources.');
});

check('combat can damage enemies and protects portal before boss death', () => {
  const mainSource = readProjectFile('src/main.js');
  const renderSource = readProjectFile('src/render.js');
  const styleSource = readProjectFile('src/style.css');
  assert(mainSource.includes('function captureBattleImpact') && mainSource.includes('Last Strike') && mainSource.includes('data-action="clear-battle-impact"'), 'Successful attacks should show a dismissible Last Strike combat impact card.');
  assert(renderSource.includes('function drawBattleImpact') && renderSource.includes('battleImpact') && renderSource.includes('REFORM'), 'Successful attacks should draw a target-tile impact marker.');
  assert(renderSource.includes('function drawStrategicImpact') && renderSource.includes('function drawStrategicImpactRings') && renderSource.includes('fitStrategicImpactTitle'), 'Successful pacts and pact orders should draw a treaty impact marker on the target tile.');
  assert(styleSource.includes('.battle-impact') && styleSource.includes('.battle-impact.good') && styleSource.includes('.battle-impact.bad') && styleSource.includes('.battle-impact.strategy'), 'Combat and strategic impact cards need readable tone styling.');

  const state = createGame('quality-combat');
  const legion = state.units.find((u) => u.faction === 'olundar' && u.type === 'legionary');
  const thrall = state.units.find((u) => u.faction === 'dead' && u.type === 'boneThrall');
  legion.x = thrall.x - 1;
  legion.y = thrall.y;
  const beforeHp = thrall.hp;
  const hit = attackUnit(state, legion.id, thrall.id);
  assert(hit.ok, hit.reason || 'Attack failed.');
  assert(hit.type === 'unit' && hit.targetName === thrall.name && hit.targetX === thrall.x && hit.targetY === thrall.y, 'Unit attack results should expose the struck target and tile.');
  assert(hit.targetHpBefore === beforeHp && hit.targetHpAfter < hit.targetHpBefore && hit.damage > 0, 'Unit attack results should expose a readable HP delta.');
  const maybeThrall = state.units.find((u) => u.id === thrall.id);
  assert(!maybeThrall || maybeThrall.hp < beforeHp, 'Attack did not damage target.');

  const onager = state.units.find((u) => u.faction === 'olundar' && u.type === 'archer');
  const portal = state.buildings.find((b) => b.faction === 'dead' && b.type === 'portal');
  onager.x = portal.x;
  onager.y = portal.y - 3;
  onager.hasActed = false;
  onager.moved = false;
  portal.hp = 1;
  const result = attackBuilding(state, onager.id, portal.id);
  assert(result.ok, result.reason || 'Portal attack failed.');
  assert(result.type === 'building' && result.portalReforms && result.targetX === portal.x && result.targetY === portal.y, 'Building attack results should expose portal reformation impact data.');
  assert(!result.targetDestroyed && result.targetHpBefore === 1 && result.targetHpAfter === 10, 'Portal reformation should not be reported as a destroyed target.');
  assert(state.status === 'playing' && portal.hp === 10, 'Portal should reform while boss lives.');
});

check('battle forecasts match combat without mutating state', () => {
  const state = createGame('quality-forecast');
  const legion = state.units.find((u) => u.faction === 'olundar' && u.type === 'legionary');
  const thrall = state.units.find((u) => u.faction === 'dead' && u.type === 'boneThrall');
  legion.x = thrall.x - 1;
  legion.y = thrall.y;
  legion.hasActed = false;
  legion.moved = false;
  const beforeHp = thrall.hp;
  const forecast = forecastUnitAttack(state, legion.id, thrall.id);
  assert(forecast.ok, forecast.reason || 'Unit forecast failed.');
  assert(thrall.hp === beforeHp && !legion.hasActed, 'Unit forecast should not mutate combat state.');
  const hit = attackUnit(state, legion.id, thrall.id);
  assert(hit.ok && hit.damage === forecast.damage, 'Unit forecast damage should match real attack.');
  const targetAfter = state.units.find((unit) => unit.id === thrall.id);
  assert((targetAfter?.hp || 0) === forecast.targetHpAfter, 'Unit forecast HP result should match real attack.');

  const buildingState = createGame('quality-building-forecast');
  const archer = buildingState.units.find((u) => u.faction === 'olundar' && u.type === 'archer');
  const portal = buildingState.buildings.find((b) => b.faction === 'dead' && b.type === 'portal');
  archer.x = portal.x;
  archer.y = portal.y - 3;
  archer.hasActed = false;
  archer.moved = false;
  portal.hp = 1;
  const buildingForecast = forecastBuildingAttack(buildingState, archer.id, portal.id);
  assert(buildingForecast.ok, buildingForecast.reason || 'Building forecast failed.');
  assert(buildingForecast.portalReforms, 'Portal forecast should warn about boss-locked reformation.');
  assert(portal.hp === 1 && !archer.hasActed, 'Building forecast should not mutate combat state.');
  const strike = attackBuilding(buildingState, archer.id, portal.id);
  assert(strike.ok && strike.damage === buildingForecast.damage, 'Building forecast damage should match real attack.');
  assert(portal.hp === buildingForecast.targetHpAfter, 'Building forecast HP result should match real attack.');
});

check('deadwalker marches escalate and target Olundar', () => {
  for (const id of ['chronicle', 'standard', 'legion', 'hollowCrown']) {
    const march = DIFFICULTY_PRESETS[id].march;
    assert(march && march.firstTurn > 0 && march.interval >= 2 && march.size > 0 && march.cap >= march.size, `${id} needs a valid march escalation config.`);
  }
  const state = createGame({ scenarioId: 'founding', difficultyId: 'hollowCrown', seed: 'quality-march' });
  assert(state.deadwalker && state.deadwalker.nextMarchTurn === DIFFICULTY_PRESETS.hollowCrown.march.firstTurn, 'Deadwalker campaign state should schedule the first march.');
  const capital = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
  let firstMarchTurn = null;
  for (let i = 0; i < 24 && state.status === 'playing'; i += 1) {
    const before = state.deadwalker.marchesSent;
    endTurn(state);
    if (state.deadwalker.marchesSent > before && firstMarchTurn === null) firstMarchTurn = state.turn;
  }
  assert(firstMarchTurn !== null, 'Hollow Crown never dispatched a march on Olundar.');
  assert(firstMarchTurn >= DIFFICULTY_PRESETS.hollowCrown.march.firstTurn, 'A march fired before its first scheduled turn.');
  assert(state.units.some((u) => u.faction === 'dead' && u.march), 'A dispatched march should tag dead units to hunt Olundar Prime.');
  const campaign = getDeadwalkerCampaign(state);
  assert(campaign.marchesSent > 0 && campaign.marchingCount > 0, 'Campaign telegraph should report active marches.');
  assert(campaign.nextSize <= DIFFICULTY_PRESETS.hollowCrown.march.cap, 'March size should respect the difficulty cap.');
  let nearCapital = false;
  for (let i = 0; i < 30 && state.status === 'playing' && !nearCapital; i += 1) {
    endTurn(state);
    nearCapital = state.units.some((u) => u.faction === 'dead' && Math.abs(u.x - capital.x) + Math.abs(u.y - capital.y) <= 6);
  }
  assert(nearCapital || state.status !== 'playing', 'Deadwalker marches should bring real pressure to Olundar Prime.');
});

check('deadwalker march tactics prioritize siege, retreat wounded, and flank', () => {
  const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

  const priority = createGame({ scenarioId: 'founding', difficultyId: 'chronicle', seed: 'quality-march-tactics-priority' });
  priority.units = [];
  const hunter = addUnit(priority, 'boneThrall', 'dead', 12, 16, { name: 'Siege Hunter' });
  hunter.march = true;
  const onager = addUnit(priority, 'onager', 'olundar', 11, 16, { name: 'Priority Onager' });
  const decoy = addUnit(priority, 'scout', 'olundar', 12, 17, { name: 'Wounded Decoy' });
  decoy.hp = 1;
  endTurn(priority);
  assert(onager.hp < onager.maxHp, 'Deadwalker marchers should strike adjacent onagers before weaker bodyguards.');
  assert(decoy.hp === 1, 'Onager priority should not be bypassed by lowest-HP target sorting.');

  const retreat = createGame({ scenarioId: 'founding', difficultyId: 'chronicle', seed: 'quality-march-tactics-retreat' });
  retreat.units = [];
  const capital = retreat.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
  const haven = addBuilding(retreat, 'bonePit', 'dead', 16, 16, { complete: true, name: 'Rear Bone Pit' });
  const wounded = addUnit(retreat, 'boneThrall', 'dead', 12, 16, { name: 'Cracked Thrall' });
  wounded.march = true;
  wounded.hp = 2;
  const beforeHaven = distance(wounded, haven);
  const beforeCapital = distance(wounded, capital);
  endTurn(retreat);
  const woundedAfter = retreat.units.find((unit) => unit.id === wounded.id);
  assert(woundedAfter && distance(woundedAfter, haven) < beforeHaven, 'Wounded Deadwalker marchers should retreat toward the nearest deadwork.');
  assert(distance(woundedAfter, capital) > beforeCapital, 'Wounded retreat should pull pressure off the capital line.');

  const flank = createGame({ scenarioId: 'founding', difficultyId: 'chronicle', seed: 'quality-march-tactics-flank' });
  flank.units = [];
  flank.buildings = flank.buildings.filter((building) => building.faction === 'dead' || (building.faction === 'olundar' && building.type === 'city'));
  const flankCapital = flank.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
  const flanker = addUnit(flank, 'boneThrall', 'dead', flankCapital.x + 3, flankCapital.y, { name: 'Flank Thrall' });
  flanker.march = true;
  endTurn(flank);
  const flankerAfter = flank.units.find((unit) => unit.id === flanker.id);
  assert(flankerAfter && flankerAfter.y !== flankCapital.y, 'A near-capital marcher should leave the center line for a flank lane.');
});

check('deadwalker pressure scales coherently with difficulty', () => {
  const firstMarch = (id) => {
    const s = createGame({ scenarioId: 'founding', difficultyId: id, seed: 'quality-scale' });
    for (let i = 0; i < 40 && s.status === 'playing'; i += 1) {
      const before = s.deadwalker.marchesSent;
      endTurn(s);
      if (s.deadwalker.marchesSent > before) return s.turn;
    }
    return Infinity;
  };
  const chronicle = firstMarch('chronicle');
  const standard = firstMarch('standard');
  const legion = firstMarch('legion');
  const hollow = firstMarch('hollowCrown');
  assert(chronicle > standard && standard > legion && legion > hollow, `Marches should arrive sooner on harder difficulty (chronicle ${chronicle} > standard ${standard} > legion ${legion} > hollowCrown ${hollow}).`);

  const turtleLoss = (id) => {
    const s = createGame({ scenarioId: 'founding', difficultyId: id, seed: 'quality-turtle' });
    for (let i = 0; i < 160; i += 1) {
      endTurn(s);
      if (s.status === 'lost') return s.turn;
    }
    return Infinity;
  };
  const chronicleLoss = turtleLoss('chronicle');
  const hollowLoss = turtleLoss('hollowCrown');
  assert(hollowLoss < chronicleLoss, `A neglected capital must fall sooner on Hollow Crown (${hollowLoss}) than Chronicle (${chronicleLoss}).`);
});

check('wounded living units rally near friendly havens', () => {
  const state = createGame({ scenarioId: 'founding', difficultyId: 'chronicle', seed: 'quality-rally' });
  const city = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
  const haven = addUnit(state, 'legionary', 'olundar', city.x, city.y + 1, { name: 'Haven Legion' });
  haven.hp = 4;
  const clamp = addUnit(state, 'spearGuard', 'olundar', city.x - 1, city.y, { name: 'Clamp Guard' });
  clamp.hp = clamp.maxHp - 1;
  const exposed = addUnit(state, 'legionary', 'olundar', 22, 22, { name: 'Exposed Legion' });
  exposed.hp = 4;
  const exposedBefore = exposed.hp;
  const banner = addBuilding(state, 'rallyBanner', 'olundar', 15, 16, { complete: true, name: 'Forward Rally Banner' });
  const bannerGuard = addUnit(state, 'spearGuard', 'olundar', banner.x + BUILDING_TYPES.rallyBanner.rally.radius, banner.y, { name: 'Banner Guard' });
  bannerGuard.hp = 4;
  const outsideBanner = addUnit(state, 'spearGuard', 'olundar', banner.x + BUILDING_TYPES.rallyBanner.rally.radius + 1, banner.y, { name: 'Outer Guard' });
  outsideBanner.hp = 4;
  const unfinishedBanner = addBuilding(state, 'rallyBanner', 'olundar', 12, 20, { name: 'Unfinished Rally Banner' });
  unfinishedBanner.turnsLeft = 3;
  const unfinishedGuard = addUnit(state, 'spearGuard', 'olundar', unfinishedBanner.x + BUILDING_TYPES.rallyBanner.rally.radius, unfinishedBanner.y, { name: 'Unfinished Guard' });
  unfinishedGuard.hp = 4;
  endTurn(state);
  const havenAfter = state.units.find((u) => u.id === haven.id);
  const clampAfter = state.units.find((u) => u.id === clamp.id);
  const exposedAfter = state.units.find((u) => u.id === exposed.id);
  const bannerGuardAfter = state.units.find((u) => u.id === bannerGuard.id);
  const outsideBannerAfter = state.units.find((u) => u.id === outsideBanner.id);
  const unfinishedGuardAfter = state.units.find((u) => u.id === unfinishedGuard.id);
  assert(havenAfter && havenAfter.hp > 4, 'A wounded unit beside the capital should rally and heal.');
  assert(havenAfter.hp <= havenAfter.maxHp, 'Rally healing must never exceed max HP.');
  assert(clampAfter && clampAfter.hp === clampAfter.maxHp, 'Rally healing should clamp exactly to max HP.');
  assert(exposedAfter && exposedAfter.hp <= exposedBefore, 'A unit resting far from any haven should not passively heal.');
  assert(bannerGuardAfter && bannerGuardAfter.hp > 4, 'A completed Rally Banner should heal wounded Olundaran units in its frontier radius.');
  assert(outsideBannerAfter && outsideBannerAfter.hp === 4, 'Rally Banner healing should not leak outside its radius.');
  assert(unfinishedGuardAfter && unfinishedGuardAfter.hp === 4, 'Rally Banner healing should wait until construction is complete.');
});

check('24-turn simulation remains stable', () => {
  const state = createGame('quality-sim');
  for (let i = 0; i < 24; i += 1) {
    const ready = state.units.find((u) => u.faction === 'olundar' && !u.hasActed);
    if (ready) {
      const candidates = [
        { x: ready.x + 1, y: ready.y },
        { x: ready.x - 1, y: ready.y },
        { x: ready.x, y: ready.y + 1 },
        { x: ready.x, y: ready.y - 1 }
      ].filter((p) => p.x >= 0 && p.y >= 0 && p.x < MAP_WIDTH && p.y < MAP_HEIGHT);
      for (const p of candidates) {
        const moved = moveUnit(state, ready.id, p.x, p.y);
        if (moved.ok) break;
      }
    }
    endTurn(state);
    assert(['playing', 'won', 'lost'].includes(state.status), 'Invalid game status.');
    for (const unit of state.units) {
      assert(unit.x >= 0 && unit.y >= 0 && unit.x < MAP_WIDTH && unit.y < MAP_HEIGHT, `Unit ${unit.id} out of bounds.`);
      assert(unit.hp > 0 && unit.hp <= unit.maxHp, `Unit ${unit.id} hp invariant broken.`);
    }
    for (const faction of Object.values(state.factions)) {
      for (const [resource, value] of Object.entries(faction.resources)) {
        assert(Number.isFinite(value), `${faction.id} ${resource} is not finite.`);
        assert(value > -1, `${faction.id} ${resource} went negative.`);
      }
    }
  }
  assert(state.units.some((u) => u.faction === 'dead') || state.buildings.some((b) => b.faction === 'dead'), 'Deadwalker pressure disappeared unexpectedly.');
});

check('source has no TODO/FIXME leftovers', () => {
  for (const file of listFiles(path.join(root, 'src'))) {
    const text = readFileSync(file, 'utf8');
    assert(!/TODO|FIXME/.test(text), `${path.relative(root, file)} contains TODO/FIXME.`);
  }
});

check('No Canvas 2D calls outside PixiJS abstraction', () => {
  const allowed = new Set([
    path.join(root, 'src/render.js'),
    path.join(root, 'src/engine/pixi-renderer.js'),
    path.join(root, 'src/play/board.js'),
    path.join(root, 'src/table/overlay.js'),
    path.join(root, 'src/table/table.js')
  ]);
  for (const file of listFiles(path.join(root, 'src'))) {
    if (allowed.has(file)) continue;
    const text = readFileSync(file, 'utf8');
    assert(!/getContext\(\s*['"]2d['"]\s*\)/.test(text), `${path.relative(root, file)} must not call Canvas 2D directly.`);
  }
  assert(existsSync(path.join(root, 'src/engine/pixi-renderer.js')), 'Pixi renderer backbone missing.');
});

check('All state mutations route through Command.execute()', () => {
  const commandsSource = readProjectFile('src/engine/commands.js');
  const mainSource = readProjectFile('src/main.js');
  assert(commandsSource.includes('static execute(type, state, payload)'), 'Command.execute must centralize mutations.');
  assert(commandsSource.includes("case 'move'") && commandsSource.includes("case 'attack'") && commandsSource.includes("case 'build'"), 'Command.execute must cover move, attack, and build.');
  assert(commandsSource.includes("case 'train'") && commandsSource.includes("case 'upgrade'") && commandsSource.includes("case 'diplomacy'"), 'Command.execute must cover train, upgrade, and diplomacy.');
  assert(commandsSource.includes("case 'crisis'") && commandsSource.includes("case 'fieldOrder'") && commandsSource.includes("case 'fortify'") && commandsSource.includes("case 'promiseDemand'") && commandsSource.includes("case 'edict'"), 'Command.execute must cover crisis, field orders, fortify, promise demands, and edicts.');
  assert(mainSource.includes('executePlayerCommand') && mainSource.includes('runCommand('), 'Main loop must route player commands through the command history.');
  assert(mainSource.includes('getCommandHistory().undo') && mainSource.includes('getCommandHistory().redo'), 'Undo/redo must bind to command history.');
  assert(!mainSource.includes('runPlayerCommand') && !mainSource.includes('createMoveCommand'), 'Browser UI must not call removed command helper factories.');
});

check('JSON content validates against schema', () => {
  assert(dataFilesExist(), 'data/ JSON content files are missing.');
  const bundle = loadContentSync();
  validateContentSchema(bundle);
  assert(bundle.UNIT_TYPES.scout && bundle.BUILDING_TYPES.farm, 'JSON bundle must include core units and buildings.');
  assert(bundle.COSMETICS.bannerColors['sun-gold'] && bundle.COSMETICS.unitVariants.classic, 'JSON bundle must include player cosmetics.');
  assert(getContentBundle().MAP_WIDTH === MAP_WIDTH, 'Content bundle must stay aligned with exported constants.');
  assert(!readProjectFile('src/main.js').includes('./engine/content-loader.js'), 'Browser entrypoint must not import the Node-only content loader.');
  assert(readProjectFile('src/content.js').includes('if (target === value) continue'), 'Content bundle application must not wipe same-reference tables during mod merges.');
});

check('Undo stack reverses any player action without desync', () => {
  const state = createGame('quality-undo');
  const history = new CommandHistory();
  const scout = state.units.find((u) => u.faction === 'olundar' && u.type === 'scout');
  const startX = scout.x;
  const startY = scout.y;
  const path = findPath(state, scout, startX + 1, startY, UNIT_TYPES.scout.move);
  assert(path, 'Undo test needs a legal scout move.');
  const moveResult = history.execute(moveCommand(scout.id, startX + 1, startY), state);
  assert(moveResult.ok, moveResult.reason || 'Move command failed.');
  assert(scout.x === startX + 1, 'Move did not apply.');
  const undoResult = history.undo(state);
  assert(undoResult.ok, undoResult.reason || 'Undo failed.');
  const scoutAfterUndo = state.units.find((u) => u.id === scout.id);
  assert(scoutAfterUndo.x === startX && scoutAfterUndo.y === startY, 'Undo did not restore scout position.');
  const city = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
  const beforeFood = state.factions.olundar.resources.food;
  const trainResult = history.execute(trainCommand(city.id, 'scout'), state);
  assert(trainResult.ok, trainResult.reason || 'Train command failed.');
  assert(state.factions.olundar.resources.food < beforeFood, 'Train did not spend food.');
  history.undo(state);
  assert(state.factions.olundar.resources.food === beforeFood, 'Undo did not restore resources after train.');
  const engineer = state.units.find((u) => u.type === 'engineer');
  const buildResult = history.execute(buildCommand(engineer.id, 'road', engineer.x, engineer.y), state);
  assert(buildResult.ok, buildResult.reason || 'Build command failed.');
  history.undo(state);
  assert(!state.buildings.some((b) => b.type === 'road' && b.x === engineer.x && b.y === engineer.y && b.turnsLeft >= 0), 'Undo did not remove road build.');

  const longState = createGame('quality-undo-memory');
  const longHistory = new CommandHistory();
  for (let i = 0; i < 80; i += 1) {
    const activeScout = longState.units.find((u) => u.faction === 'olundar' && u.type === 'scout');
    activeScout.hasActed = false;
    activeScout.moved = false;
    const destination = [
      { x: activeScout.x + 1, y: activeScout.y },
      { x: activeScout.x - 1, y: activeScout.y },
      { x: activeScout.x, y: activeScout.y + 1 },
      { x: activeScout.x, y: activeScout.y - 1 }
    ].find((tile) => tile.x >= 0 && tile.y >= 0 && tile.x < MAP_WIDTH && tile.y < MAP_HEIGHT && findPath(longState, activeScout, tile.x, tile.y, UNIT_TYPES.scout.move));
    assert(destination, 'Undo memory test needs a legal scout step.');
    const result = longHistory.execute(moveCommand(activeScout.id, destination.x, destination.y), longState);
    assert(result.ok, result.reason || 'Long-history move command failed.');
  }
  const stats = longHistory.stats();
  assert(stats.undoDepth <= stats.maxHistory, 'Undo history exceeded its count cap.');
  assert(stats.undoBytes <= stats.maxStackBytes || stats.undoDepth === 1, 'Undo history exceeded its byte cap.');
  while (longHistory.canUndo()) longHistory.undo(longState);
  const redoStats = longHistory.stats();
  assert(redoStats.redoDepth <= redoStats.maxHistory, 'Redo history exceeded its count cap.');
  assert(redoStats.redoBytes <= redoStats.maxStackBytes || redoStats.redoDepth === 1, 'Redo history exceeded its byte cap.');
});

check('PixiJS engine foundation is present', () => {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert(pkg.dependencies?.['pixi.js'], 'pixi.js dependency missing from package.json.');
  const renderer = readProjectFile('src/engine/pixi-renderer.js');
  const camera = readProjectFile('src/engine/camera.js');
  const particles = readProjectFile('src/engine/particles.js');
  assert(renderer.includes('IMPERIAL_PALETTE') && renderer.includes('drawVignette'), 'Pixi renderer must include imperial lighting.');
  assert(renderer.includes('function pixiTileWindow') && renderer.includes('function forEachPixiWindowTile') && renderer.includes('function isScreenPointInViewport'), 'Pixi renderer must cull overlay work to the tactical camera and pixel viewport.');
  assert(renderer.includes('state.visible') && renderer.includes('map.tiles') && renderer.includes('particles.draw(g, viewport?.pixel)'), 'Pixi overlay must read the live map/visibility state and skip off-screen particles.');
  assert(renderer.includes('let initPromise = null') && renderer.includes('if (getLayout) getLayoutFn = getLayout') && renderer.includes('g.clear()'), 'Pixi initialization and graphics reuse must stay idempotent and avoid per-frame overlay allocation.');
  assert(camera.includes('handleWheel') && camera.includes('edgePanMargin'), 'Camera must support wheel zoom and edge panning.');
  assert(particles.includes('dustTrail') && particles.includes('combatBurst'), 'Particle system must support movement and combat juice.');
  assert(existsSync(path.join(root, 'src/engine/ambient-life.js')), 'Ambient life particle layer missing.');
  const ambientLife = readProjectFile('src/engine/ambient-life.js');
  assert(ambientLife.includes('getAmbientLifeSystem') && ambientLife.includes('firefly'), 'Ambient life must spawn environmental motion.');
  assert(renderer.includes('getAmbientLifeSystem'), 'Pixi renderer must draw ambient life particles.');
  assert(particles.includes('borrowParticle') && particles.includes('recycleParticle') && particles.includes('isParticleInViewport') && !particles.includes('particles.splice'), 'Particle system must pool bursts and cull off-screen particle draws without per-frame splice churn.');
  assert(readProjectFile('src/render.js').includes('drawGameCore') && readProjectFile('src/render.js').includes('isPixiReady'), 'Render bridge must delegate to Pixi when ready.');
});

check('audio mixer exposes per-bus volume controls', () => {
  const audio = readProjectFile('src/engine/audio.js');
  const settings = readProjectFile('src/settings.js');
  const main = readProjectFile('src/main.js');
  const tensionTargets = musicLayerTargetsForMode('tension');
  const combatTargets = musicLayerTargetsForMode('combat');
  const plainsAmbience = ambientTileTargetsForContext({ terrain: 'plains' });
  const marshAmbience = ambientTileTargetsForContext({ terrain: 'marsh' });
  const blightAmbience = ambientTileTargetsForContext({ terrain: 'blight', blight: 5 });
  const constructionAmbience = ambientTileTargetsForContext({ terrain: 'plains', nearConstruction: true });
  assert(audio.includes("buses.sfx") && audio.includes("buses.ambient") && audio.includes("buses.music") && audio.includes("buses.ui"), 'Audio mixer must define SFX, Ambient, Music, and UI buses.');
  assert(audio.includes('updateDynamicMusic') && audio.includes('crossfadeMusicLayers'), 'Audio must support dynamic music layers.');
  assert(audio.includes('cancelAndHoldAtTime') && audio.includes('linearRampToValueAtTime'), 'Dynamic music should schedule cancellable crossfades instead of abrupt gain cuts.');
  assert(MUSIC_CROSSFADE_SECONDS >= 1 && MUSIC_CROSSFADE_SECONDS <= 2, 'Music layer crossfades should be smooth without feeling delayed.');
  assert(tensionTargets.exploration > 0.003 && tensionTargets.tension > tensionTargets.exploration, 'Tension music should layer threat over the exploration bed.');
  assert(combatTargets.combat > combatTargets.tension && combatTargets.tension > combatTargets.exploration, 'Combat music should crossfade through escalating layer targets.');
  assert(audio.includes('updateAmbientTileSound') && main.includes('ambientAudioContextForFocus') && main.includes('nearbyAmbientConstruction'), 'Gameplay focus should drive contextual ambient tile sound.');
  assert(AMBIENT_TILE_FADE_SECONDS >= 0.5 && AMBIENT_TILE_FADE_SECONDS <= 1.5, 'Ambient tile fades should respond quickly without clicking.');
  assert(plainsAmbience.wind > plainsAmbience.water && plainsAmbience.wind > plainsAmbience.crows, 'Plains ambience should prioritize wind.');
  assert(marshAmbience.water > marshAmbience.wind && marshAmbience.water > marshAmbience.crows, 'Marsh and water ambience should prioritize water.');
  assert(blightAmbience.crows > blightAmbience.wind && blightAmbience.crows > blightAmbience.water, 'Blight ambience should prioritize crows.');
  assert(constructionAmbience.hammering > constructionAmbience.wind, 'Nearby construction should add hammering ambience.');
  assert(settings.includes('sfxVolume') && settings.includes('uiVolume'), 'Settings must persist per-bus volumes.');
  assert(main.includes('setBusVolume') && main.includes('name="sfxVolume"'), 'Settings panel must expose bus sliders.');
});

check('sun decrees issue tactical edicts with cooldown and influence cost', () => {
  const state = createGame('quality-edicts');
  const beforeInfluence = state.factions.olundar.resources.influence;
  const blocked = issueSunEdict(state, 'unknown');
  assert(!blocked.ok, 'Unknown edicts must fail.');
  const rally = issueSunEdict(state, 'rallyCry');
  assert(rally.ok, rally.reason || 'Rally Cry should issue.');
  assert(state.factions.olundar.resources.influence < beforeInfluence, 'Edicts must spend influence.');
  assert(state.edicts.active?.id === 'rallyCry', 'Active edict should be recorded.');
  const repeat = issueSunEdict(state, 'sunBeacon');
  assert(!repeat.ok, 'Edicts must respect cooldown.');
  state.edicts.lastIssuedTurn = 0;
  state.factions.olundar.resources.influence = 20;
  const scout = state.units.find((u) => u.faction === 'olundar' && u.type === 'scout');
  const moveBefore = effectiveMoveRange(state, scout);
  const march = issueSunEdict(state, 'forcedMarch');
  assert(march.ok, march.reason || 'Forced March should issue after cooldown.');
  assert(effectiveMoveRange(state, scout) === moveBefore + 1, 'Forced March should increase move range.');
  for (const [id, edict] of Object.entries(SUN_EDICTS)) {
    assert(edict.id === id && edict.name && edict.text && edict.preview, `Sun edict ${id} needs player-facing metadata.`);
  }
});

check('coalition intercept lanes preview pact march blocks', () => {
  const quiet = createGame({ scenarioId: 'founding', difficultyId: 'chronicle', seed: 'quality-intercept-preview' });
  const capital = quiet.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
  addUnit(quiet, 'spearGuard', 'dawn', capital.x + 7, capital.y - 1, { name: 'Unbound Spear' });
  const quietMarcher = addUnit(quiet, 'boneThrall', 'dead', capital.x + 12, capital.y, { name: 'Unseen Column' });
  quietMarcher.march = true;
  assert(getCoalitionInterceptLanes(quiet).length === 0, 'A non-pact ally should not produce an intercept lane.');

  quiet.factions.dawn.discovered = true;
  quiet.factions.olundar.pacts.dawn = true;
  quiet.factions.dawn.pacts.olundar = true;
  quiet.factions.olundar.relations.dawn = 45;
  quiet.factions.dawn.relations.olundar = 45;
  const order = setFieldOrder(quiet, 'dawn', 'defendRoads');
  assert(order.ok, order.reason || 'Intercept preview order failed.');
  const lanes = getCoalitionInterceptLanes(quiet);
  assert(lanes.some((lane) => lane.factionId === 'dawn' && lane.marcherId === quietMarcher.id), 'A pact ally on road defense should preview a lane toward the marching thrall.');
  assert(lanes.every((lane) => Number.isInteger(lane.x) && Number.isInteger(lane.y) && typeof lane.revealed === 'boolean' && typeof lane.marchKnown === 'boolean'), 'Intercept lanes should name the hold tile and whether it is revealed.');
  const harass = setFieldOrder(quiet, 'dawn', 'harassDeadworks');
  assert(harass.ok, harass.reason || 'Harass order failed.');
  assert(getCoalitionInterceptLanes(quiet).length === 0, 'Harassment orders should not invent march intercept lanes.');

  const renderSource = readProjectFile('src/render.js');
  const mainSource = readProjectFile('src/main.js');
  assert(renderSource.includes('function drawCoalitionInterceptLanes') && renderSource.includes('drawCoalitionInterceptLanes(ctx, state, layout);') && renderSource.includes('function drawInterceptShield'), 'The map should draw bronze pact intercept lanes and hold-point shields.');
  assert(renderSource.includes('lane.revealed') && mainSource.includes('beyond current sight'), 'Hidden intercept tiles stay off the map and are mentioned only when the march is already known.');
});

check('rally banners forecast healing and draw a dedicated standard', () => {
  const state = createGame({ scenarioId: 'founding', difficultyId: 'chronicle', seed: 'quality-rally-forecast' });
  const capital = state.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
  const wounded = state.units.find((unit) => unit.faction === 'olundar');
  const haven = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([dx, dy]) => ({ x: capital.x + dx, y: capital.y + dy }))
    .find((spot) => tileAt(state, spot.x, spot.y)?.terrain !== 'blight');
  wounded.x = haven.x;
  wounded.y = haven.y;
  wounded.hp = Math.max(1, wounded.maxHp - 3);
  const besideCapital = getRallyForecast(state, wounded);
  assert(besideCapital?.reason === 'rally' && besideCapital.heal >= 2, 'A wounded unit beside the capital should forecast rally healing.');
  const tile = tileAt(state, wounded.x, wounded.y);
  const previousTerrain = tile.terrain;
  tile.terrain = 'blight';
  assert(getRallyForecast(state, wounded).reason === 'blight', 'Grave-blight should block the rally forecast.');
  tile.terrain = previousTerrain;
  addUnit(state, 'boneThrall', 'dead', wounded.x + 1, wounded.y, { name: 'Pressing Thrall' });
  assert(getRallyForecast(state, wounded).reason === 'contact', 'Adjacent enemies should block the rally forecast.');
  const far = state.map.tiles.find((candidate) => candidate.terrain === 'plains' && Math.abs(candidate.x - capital.x) + Math.abs(candidate.y - capital.y) > 12);
  const exposed = addUnit(state, 'spearGuard', 'olundar', far.x, far.y, { name: 'Exposed Spear' });
  exposed.hp = 4;
  assert(getRallyForecast(state, exposed).reason === 'exposed', 'A wounded unit away from havens and banners should forecast no rally.');
  const banner = addBuilding(state, 'rallyBanner', 'olundar', far.x, far.y + 1, { complete: true, name: 'Forecast Banner' });
  const bannerGuard = addUnit(state, 'spearGuard', 'olundar', banner.x + 1, banner.y, { name: 'Banner Forecast' });
  bannerGuard.hp = 4;
  const bannerForecast = getRallyForecast(state, bannerGuard);
  assert(bannerForecast.reason === 'rally' && bannerForecast.heal >= 2, 'A completed Rally Banner should forecast healing inside its radius.');

  const renderSource = readProjectFile('src/render.js');
  assert(renderSource.includes("building.type === 'rallyBanner'") && renderSource.includes('function drawRallyBanner') && renderSource.includes('function drawRallyRadius'), 'Rally Banners need a dedicated sprite and a selection radius.');
  assert(renderSource.includes('Rallies for') && renderSource.includes('Grave-blight blocks rally healing this turn.') && renderSource.includes('Enemy contact prevents rally healing this turn.') && renderSource.includes('No haven or Rally Banner is close enough to rally next turn.') && renderSource.includes('Wounded Olundar units within'), 'The dossier should explain the next rally or why it will not happen.');
});

check('campaign chronicle copies the filtered archive view', () => {
  const archive = [
    {
      id: 'scar',
      type: 'repair',
      name: 'Mend the east road',
      site: 'Raid scar',
      target: '12,8',
      terrain: 'Forest',
      completedTurn: 9,
      completedBy: 'Vera',
      reward: 'The site yields iron. A follow-up marker opens on the road.',
      originLabel: 'Night watch',
      originSourceLabel: 'City raid',
      originEventId: 'cityRaid',
      originChoiceId: 'nightWatch',
      routeName: 'East road',
      chainTag: 'eastRoad'
    },
    {
      id: 'camp',
      type: 'escort',
      name: 'Guide the caravan',
      site: 'Road camp',
      target: '5,6',
      terrain: 'Plains',
      completedTurn: 6,
      completedBy: 'Marcus',
      reward: 'Influence rises.',
      originLabel: 'Shelter the refugees',
      routeName: 'West road',
      chainTag: 'westRoad'
    }
  ];
  const empty = formatCampaignChronicle([], {});
  assert(empty.includes('Filtered: none') && empty.includes('No completed field tasks match this filter.'), 'An empty archive chronicle should say that no field tasks match.');
  const repair = formatCampaignChronicle(archive, { type: 'repair', search: 'vera', sort: 'oldest', group: 'rulings', detail: 'summary' });
  assert(repair.includes('Filtered: Repairs + "vera"') && repair.includes('Night watch') && repair.includes('Rewards:') && repair.includes('Follow-ups:'), 'Chronicle text should follow the active filter, ruling group, and reward totals.');
  assert(!repair.includes('Road camp') && !repair.includes('Marcus') && !repair.includes('— Vera —'), 'Summary chronicle text should omit unrelated sites and individual receipts.');
  const details = formatCampaignChronicle(archive, { type: 'all', sort: 'oldest', group: 'routes', detail: 'details' });
  assert(details.includes('East road') && details.includes('West road') && details.includes('T6 Road camp at 5,6 — Marcus —') && details.includes('Follow-up: marker opens.') && details.includes('Follow-up: none.'), 'Detailed route groups should name each site, actor, turn, reward, and follow-up.');
  assert(details.indexOf('T6') < details.indexOf('T9'), 'Oldest-first chronicle order should put the earlier task first.');
  const mainSource = readProjectFile('src/main.js');
  const styleSource = readProjectFile('src/style.css');
  assert(mainSource.includes('formatCampaignChronicle') && mainSource.includes('data-action="copy-campaign-chronicle"') && mainSource.includes('mission-chronicle-fallback'), 'The archive view should copy the chronicle and keep a selected fallback field.');
  assert(styleSource.includes('.mission-chronicle-copy') && styleSource.includes('min-height: 2.6rem'), 'The chronicle control should keep a large tap target.');
});

check('blight fuse and march vectors telegraph pressure before commitment', () => {
  const state = createGame('quality-fuse');
  const fuse = predictBlightFuseTiles(state);
  assert(Array.isArray(fuse), 'Blight fuse must return tile predictions.');
  const vectors = getMarchAssaultVectors(state);
  assert(Array.isArray(vectors), 'March assault vectors must be readable.');
  const renderSource = readProjectFile('src/render.js');
  assert(renderSource.includes('drawBlightFuseOverlay') && renderSource.includes('drawMarchAssaultVectors'), 'Renderer must draw blight fuse and march assault overlays.');
});

check('scarred veterans survive near-death and hold-the-line triumphs reward march breaks', () => {
  const rulesSource = readProjectFile('src/rules.js');
  assert(rulesSource.includes('maybeScarVeteran') && rulesSource.includes('honorScarredVeterans'), 'Scarred veteran comeback logic must exist.');
  assert(rulesSource.includes("triumph = 'holdTheLine'"), 'Hold-the-line triumph must reward breaking marches near the capital.');
  assert(rulesSource.includes('RUIN_WHISPER_LORE'), 'Ruin whisper discovery lore must exist.');
  const state = createGame('quality-scar');
  assert(Array.isArray(predictBlightFuseTiles(state)), 'Blight fuse predictions must be available during play.');
  assert(Array.isArray(getMarchAssaultVectors(state)), 'March assault vectors must be available during play.');
});

check('counterblows, field ranks, spoils, and barrow raids make early fights count', () => {
  const state = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-ranks' });
  const clear = (x, y) => { state.units = state.units.filter((unit) => unit.x !== x || unit.y !== y); };
  for (const [x, y] of [[20, 26], [21, 26], [20, 24], [22, 24]]) clear(x, y);
  const legion = addUnit(state, 'legionary', 'olundar', 20, 26);
  const knight = addUnit(state, 'graveKnight', 'dead', 21, 26);
  const melee = forecastUnitAttack(state, legion.id, knight.id);
  assert(melee.ok && melee.counter > 0, 'A surviving melee defender should forecast a counterblow.');
  const hpBefore = legion.hp;
  const struck = attackUnit(state, legion.id, knight.id);
  assert(struck.ok && struck.counterDamage === melee.counter && legion.hp === hpBefore - melee.counter, 'The counterblow should land exactly as forecast.');
  assert(state.turnEvents.some((event) => event.kind === 'strike' && event.attackerId === legion.id && event.counter === melee.counter), 'Strikes should be recorded for the turn replay.');

  const archer = addUnit(state, 'archer', 'olundar', 20, 24);
  const thrall = addUnit(state, 'boneThrall', 'dead', 22, 24);
  const volley = forecastUnitAttack(state, archer.id, thrall.id);
  assert(volley.ok && volley.counter === 0, 'Ranged volleys from beyond arm\'s reach should be safe from counterblows.');
  archer.xp = 2;
  thrall.hp = 1;
  const goldBefore = state.factions.olundar.resources.gold;
  const maxBefore = archer.maxHp;
  const kill = attackUnit(state, archer.id, thrall.id);
  assert(kill.ok && kill.targetDestroyed, 'The archer should finish the thrall.');
  assert(kill.spoils?.gold === 3 && state.factions.olundar.resources.gold === goldBefore + 3, 'Killing the dead should pay grave-goods spoils.');
  assert(kill.promotion?.rank === 'Veteran' && unitRank(archer).id === 'veteran' && archer.maxHp === maxBefore + 2, 'A kill past the threshold should promote the unit and harden it.');

  const raidState = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-barrow' });
  let guard = 0;
  while (!raidState.deadwalker.raid && guard < 20) {
    endTurn(raidState);
    guard += 1;
  }
  const pending = getDeadwalkerCampaign(raidState).raid;
  assert(pending && pending.revealed && pending.turnsLeft === 1, 'A barrow raid should be announced a turn ahead on revealed ground.');
  const reloaded = deserializeState(serializeState(raidState));
  assert(reloaded.deadwalker.raid?.x === pending.x && reloaded.deadwalker.raid?.y === pending.y, 'A pending barrow raid should survive save and load.');
  endTurn(reloaded);
  assert(reloaded.turnEvents.some((event) => event.kind === 'raid'), 'The barrow raid should rise on its turn.');
  assert(reloaded.units.some((unit) => unit.raid && unit.march && unit.faction === 'dead'), 'Barrow-dead should march on the capital.');
  assert(pending.turn <= 8, 'The first barrow raid should land in the opening turns on Standard.');
});

check('companies can march then strike, cavalry charges, and marches reach the capital', () => {
  const state = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-march-strike' });
  const legion = state.units.find((unit) => unit.faction === 'olundar' && unit.type === 'legionary');
  state.units = state.units.filter((unit) => unit.faction !== 'dead' || Math.abs(unit.x - legion.x) + Math.abs(unit.y - legion.y) > 6);
  const destination = [[legion.x + 1, legion.y], [legion.x, legion.y + 1], [legion.x - 1, legion.y], [legion.x, legion.y - 1]]
    .find(([x, y]) => findPath(state, legion, x, y, UNIT_TYPES.legionary.move));
  assert(destination, 'March-strike test needs an open step.');
  const [dx, dy] = destination;
  const foeTile = [[dx + 1, dy], [dx, dy + 1], [dx - 1, dy], [dx, dy - 1]].find(([x, y]) => (x !== legion.x || y !== legion.y) && !unitAt(state, x, y));
  const thrall = addUnit(state, 'boneThrall', 'dead', foeTile[0], foeTile[1]);
  updateVisibility(state);
  const moved = moveUnit(state, legion.id, dx, dy);
  assert(moved.ok && moved.strikeReady && !legion.hasActed && legion.moved, 'A company that marches into reach should keep its strike.');
  assert(!moveUnit(state, legion.id, legion.x, legion.y + 1).ok, 'A company should only march once per turn.');
  const struck = attackUnit(state, legion.id, thrall.id);
  assert(struck.ok && legion.hasActed, 'The marched company should strike, and the strike should end its order.');

  const lone = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-march-alone' });
  const scout = lone.units.find((unit) => unit.faction === 'olundar' && unit.type === 'scout');
  const step = [[scout.x + 1, scout.y], [scout.x - 1, scout.y], [scout.x, scout.y + 1], [scout.x, scout.y - 1]].find(([x, y]) => findPath(lone, scout, x, y, UNIT_TYPES.scout.move));
  const quiet = moveUnit(lone, scout.id, step[0], step[1]);
  assert(quiet.ok && !quiet.strikeReady && scout.hasActed, 'A march with no foe in reach should spend the order.');

  const rider = addUnit(state, 'cavalry', 'olundar', 2, 2);
  const target = addUnit(state, 'boneThrall', 'dead', 3, 2);
  const still = forecastUnitAttack(state, rider.id, target.id);
  rider.moved = true;
  rider.charge = 3;
  const charging = forecastUnitAttack(state, rider.id, target.id);
  assert(still.ok && charging.ok && charging.charge === 2 && charging.damage === still.damage + 2, 'Cavalry that rides 2 or more tiles before striking should charge for +2.');

  const siege = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'seed-0' });
  const capital = siege.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
  capital.hp = 100000;
  let arrived = null;
  for (let turn = 0; turn < 45 && !arrived; turn += 1) {
    endTurn(siege);
    if (siege.units.some((unit) => unit.faction === 'dead' && unit.march && !unit.raid && Math.abs(unit.x - capital.x) + Math.abs(unit.y - capital.y) <= 6)) arrived = siege.turn;
  }
  assert(arrived && arrived <= 45, 'A Standard march should reach the capital instead of stalling at a choke or a walled-in approach.');
});

check('marches gather into waves and the board stays light on old devices', () => {
  const state = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-waves' });
  const capital = state.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
  capital.hp = 100000;
  let wave = null;
  for (let turn = 0; turn < 30 && !wave; turn += 1) {
    endTurn(state);
    wave = getMarchWaves(state)[0] || null;
  }
  assert(wave && wave.size > 0, 'A dispatched march should gather as a wave at a rally point.');
  const gap = Math.abs(Math.abs(wave.x - capital.x) + Math.abs(wave.y - capital.y) - 9);
  assert(gap <= 2, 'The rally point should sit on the road about nine tiles from the capital.');
  const reloaded = deserializeState(serializeState(state));
  assert(getMarchWaves(reloaded).some((item) => item.id === wave.id), 'A gathering wave should survive save and load.');
  let surged = false;
  for (let turn = 0; turn < 19 && !surged; turn += 1) {
    endTurn(reloaded);
    surged = reloaded.turnEvents.some((event) => event.kind === 'surge');
  }
  assert(surged, 'A gathering wave should surge on the capital once massed or out of patience.');

  const board = readProjectFile('src/play/board.js');
  const play = readProjectFile('src/play/main.js');
  const css = readProjectFile('src/play/play.css');
  assert(!board.includes("const pieces = document.createElement('canvas')") && board.includes("terrain.className = 'board-terrain'") && css.includes('.board-terrain'), 'Pieces should draw straight onto the board above a stacked terrain canvas, with no full-screen copy per frame.');
  assert(board.includes('function governFrame') && board.includes('FRAME_BUDGET_MS') && board.includes('quality.lowPower ? 66 : 33'), 'A frame governor should lower resolution and slow the idle flourish on slow devices.');
  assert(board.includes('function glideCamera') && board.includes("motion.kind === 'collapse'") && board.includes('function paintBanners') && css.includes('@keyframes board-shake'), 'Camera glides, collapses, turn banners, and screen shake should exist.');
  assert(css.includes('prefers-reduced-motion') && board.includes('reducedMotion()'), 'Every new motion should respect reduced motion.');
  assert(play.includes('function turnBanner') && play.includes('function playCollapses'), 'The turn should open on a banner and razed works should collapse.');
});

check('every company can step into hard ground, and Vorgath\'s death starts the Last March', () => {
  const state = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-hard-ground' });
  const legion = addUnit(state, 'legionary', 'olundar', 30, 20);
  for (const [x, y] of [[30, 20], [31, 20]]) state.units = state.units.filter((unit) => unit.id === legion.id || unit.x !== x || unit.y !== y);
  state.buildings = state.buildings.filter((building) => building.x !== 31 || building.y !== 20);
  const blighted = tileAt(state, 31, 20);
  blighted.terrain = 'blight';
  blighted.road = false;
  updateVisibility(state);
  assert(movementField(state, legion).has('31,20'), 'A two-move company should still be able to step onto a single blight or marsh tile.');
  const step = moveUnit(state, legion.id, 31, 20);
  assert(step.ok, step.reason || 'The legionary should march one tile into the blight.');

  const siege = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-broken-crown' });
  for (let turn = 0; turn < 14; turn += 1) endTurn(siege);
  const boss = siege.units.find((unit) => unit.type === 'lichBoss');
  const hunter = addUnit(siege, 'legionary', 'olundar', boss.x - 1, boss.y);
  boss.hp = 1;
  updateVisibility(siege);
  const slay = attackUnit(siege, hunter.id, boss.id);
  assert(slay.ok && slay.targetDestroyed && siege.flags.bossSlain, 'The hunter should slay Vorgath.');
  const worksBefore = siege.buildings.filter((building) => building.faction === 'dead').length;
  const stray = tileAt(siege, 12, 26);
  stray.terrain = 'blight';
  stray.blight = 5;
  assert(getDeadwalkerCampaign(siege).breaking && /Tonight the horde turns/.test(getWarCouncil(siege).priorities.map((item) => item.text).join(' ')), 'The council should warn of the Last March before it begins.');
  const siegeCity = siege.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
  siegeCity.hp = siegeCity.maxHp = 100000;
  endTurn(siege);
  const first = getDeadwalkerCampaign(siege).lastMarch;
  assert(first && first.turnsLeft > 0 && siege.units.some((unit) => unit.faction === 'dead' && unit.march), 'The horde should turn on Olundar Prime the night Vorgath falls.');
  assert(siege.turnEvents.some((event) => event.kind === 'broken' && event.count > 0), 'The finale should be announced.');
  const mid = deserializeState(serializeState(siege));
  assert(JSON.stringify(mid.deadwalker) === JSON.stringify(siege.deadwalker), 'The Last March should survive save and load.');
  let poured = 0;
  for (let turn = 0; turn < 12; turn += 1) {
    endTurn(siege);
    poured += siege.turnEvents.filter((event) => event.kind === 'march').length;
  }
  assert(poured >= 2, 'The open Portal should keep pouring out dead until it is broken.');
  assert(!getMarchWaves(siege).length, 'Nothing should gather once the Last March is under way.');
  const legacy = JSON.parse(serializeState(siege));
  const legacyState = legacy.state || legacy;
  delete legacyState.deadwalker.lastMarch;
  const older = deserializeState(JSON.stringify(legacy));
  endTurn(older);
  assert(getDeadwalkerCampaign(older).broken && !getDeadwalkerCampaign(older).lastMarch, 'An older save already past Vorgath should keep the ending it had.');
  assert(siege.buildings.filter((building) => building.faction === 'dead').length <= worksBefore, 'No new deadwork should rise after Vorgath falls.');
  assert(tileAt(siege, 12, 26).terrain !== 'blight' && !tileAt(siege, 12, 26).blight, 'Grave-blight should wither where no deadwork feeds it.');
  assert(getDeadwalkerCampaign(siege).broken, 'The war clock should know the Crown is broken.');
});

check('Vorgath falling to a counterblow still breaks the Crown, and stuck saves recover', () => {
  const state = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-counter-crown' });
  const boss = state.units.find((unit) => unit.type === 'lichBoss');
  state.units = state.units.filter((unit) => unit.id === boss.id || Math.abs(unit.x - boss.x) + Math.abs(unit.y - boss.y) > 2);
  const guard = addUnit(state, 'legionary', 'dawn', boss.x - 1, boss.y);
  guard.hp = 40;
  guard.maxHp = 40;
  boss.hp = 1;
  const strike = attackUnit(state, boss.id, guard.id);
  assert(strike.ok && strike.attackerDestroyed, 'Vorgath should fall to the counterblow in this setup.');
  assert(state.flags.bossSlain, 'A counterblow that kills Vorgath must still set the boss-slain flag, or the portal reforms forever.');

  const stuck = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-stuck-crown' });
  stuck.units = stuck.units.filter((unit) => unit.type !== 'lichBoss');
  stuck.flags.bossSlain = false;
  const restored = deserializeState(serializeState(stuck));
  getObjectiveProgress(restored);
  assert(restored.flags.bossSlain, 'A save with no Hollow Crown left should unlock the portal.');
});

check('houses without a pact let marches pass, and sworn houses fight them', () => {
  const duel = (pact, brawl = false) => {
    const { state, place } = proving('quality-aside');
    state.units = state.units.filter((unit) => unit.faction === 'olundar');
    const guard = place('archer', 'dawn', 6);
    const marcher = place('boneThrall', 'dead', 7);
    marcher.march = true;
    marcher.hp = marcher.maxHp = 60;
    if (brawl) marcher.brawlTurn = state.turn;
    if (pact) state.factions.olundar.pacts.dawn = true;
    endTurn(state);
    return state.turnEvents.some((event) => event.kind === 'strike' && event.attackerId === guard.id && event.targetId === marcher.id);
  };
  assert(!duel(false), 'A house with no Survival Pact should let a march pass.');
  assert(duel(true), 'A house sworn by Survival Pact should fight the march.');
  assert(duel(false, true), 'A house should answer marchers that turned on it.');
});

check('the capital and watchtowers shoot the nearest dead each night', () => {
  const { state, city, place } = proving('quality-watch');
  state.units = state.units.filter((unit) => unit.faction === 'olundar');
  const tower = { ...city, id: 'b-quality-tower', type: 'watchtower', name: 'Signal Watchtower', x: city.x + 8, y: city.y, hp: 24, maxHp: 24, upgraded: 0, turnsLeft: 0, queue: [] };
  state.buildings = state.buildings.filter((b) => b.x !== tower.x || b.y !== tower.y);
  state.buildings.push(tower);
  const foe = place('boneThrall', 'dead', 2, 1);
  foe.hp = foe.maxHp = 60;
  endTurn(state);
  const shots = state.turnEvents.filter((event) => event.watch && event.targetId === foe.id);
  assert(shots.length === 1 && shots[0].damage === homeWatchFor(tower).damage, 'A finished watchtower should loose once a night for the damage its card names.');
  assert(homeWatchFor({ ...tower, upgraded: 1 }).damage === homeWatchFor(tower).damage + 1, 'Raising a tower should sharpen its volley.');
  assert(!homeWatchFor({ ...tower, turnsLeft: 1 }) && !homeWatchFor({ ...tower, faction: 'dawn' }), 'Unfinished and foreign towers should not shoot.');
});

check('the gates of Olundar Prime hold once, and the forecast says so', () => {
  const { state, city, place } = proving('quality-gates');
  state.units = [];
  const brute = place('graveKnight', 'dead', -5);
  const brother = place('graveKnight', 'dead', -6, 1);
  city.hp = 2;
  const forecast = forecastBuildingAttack(state, brute.id, city.id);
  assert(forecast.gatesHold && !forecast.lethal, 'The forecast should know the gates will hold.');
  attackBuilding(state, brute.id, city.id);
  assert(state.status === 'playing' && city.hp === forecast.targetHpAfter, 'The gates should hold at the forecast strength.');
  const levies = state.units.filter((unit) => unit.faction === 'olundar').length;
  assert(levies === 2, 'Two levies should take up arms.');
  attackBuilding(state, brother.id, city.id);
  assert(state.status === 'playing' && city.hp === forecast.targetHpAfter && state.units.filter((unit) => unit.faction === 'olundar').length === levies, 'The gates should last out the same night without arming more levies.');
  assert(/gates held/.test(getWarCouncil(state).priorities[0].text), 'The council should put the walls first after a last stand.');
  state.turn += 1;
  city.hp = 2;
  brute.hasActed = false;
  const again = forecastBuildingAttack(state, brute.id, city.id);
  assert(again.lethal && !again.gatesHold, 'The gates should not hold a second time.');
  attackBuilding(state, brute.id, city.id);
  assert(state.status === 'lost', 'The next fall should end the war.');
});

check('the night Vorgath falls is foretold truly', () => {
  // The danger zone must show the horde's marching reach before it turns.
  const { state, city, place } = proving('quality-tonight');
  const farm = { ...city, id: 'b-quality-farm', type: 'farm', name: 'River Farm', x: city.x + 5, y: city.y + 3, hp: 18, maxHp: 18, turnsLeft: 0, queue: [] };
  state.buildings.push(farm, { ...city, id: 'b-quality-portal', type: 'portal', faction: 'dead', name: 'Bone Portal', x: city.x + 25, y: city.y, hp: 90, maxHp: 90, queue: [] });
  const scout = place('scout', 'olundar', 8);
  scout.hp = scout.maxHp = 60;
  const thrall = place('boneThrall', 'dead', 11);
  thrall.marchTargetId = farm.id;
  state.turn = 30;
  state.flags.bossSlain = true;
  state.deadwalker.raid = { turn: 31, x: city.x, y: city.y + 7, size: 2 };
  updateVisibility(state);
  const zone = dangerZone(state);
  assert(zone.has(`${scout.x},${scout.y}`), 'The danger zone should count the forced march of a horde about to turn.');
  for (let i = 0; i < 6; i += 1) place('legionary', 'olundar', 14, i - 3);
  state.flags.gatesHeld = state.turn;
  const urgent = getWarCouncil(state).priorities.map((item) => item.text);
  assert(/gates held/.test(urgent[0]) && /Vorgath has fallen/.test(urgent[1]) && /nearly unguarded/.test(urgent[2]), `The council should rank its alarms by urgency: ${urgent.join(' | ')}`);
  endTurn(state);
  assert(!state.units.some((unit) => unit.marchTargetId), 'The Last March should forget older quarries and make for the capital.');
  assert(state.turnEvents.some((event) => event.kind === 'raid'), 'A barrow already announced should still open.');
  const quiet = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-odd-save' });
  quiet.deadwalker.lastMarch = { next: 5 };
  assert(!getDeadwalkerCampaign(deserializeState(serializeState(quiet))).lastMarch, 'A save cannot hold a Last March while Vorgath lives.');
});

check('fast pathfinding matches the reference routes on generated boards', () => {
  let compared = 0;
  for (let game = 0; game < 3; game += 1) {
    const state = createGame({ scenarioId: 'founding', difficultyId: 'hollowCrown', seed: `quality-paths-${game}` });
    const rng = makeRng(`quality-paths-rng-${game}`);
    const next = (n) => Math.floor(rng() * n);
    for (let turn = 0; turn < 30 && state.status === 'playing'; turn += 1) {
      endTurn(state);
      for (let k = 0; k < 12; k += 1) {
        const unit = state.units[next(state.units.length)];
        const tx = next(MAP_WIDTH);
        const ty = next(MAP_HEIGHT);
        const options = [{}, { passFriendly: true }, { ignoreUnits: true }][k % 3];
        const maxCost = [Infinity, 2, 4][next(3)];
        const fast = JSON.stringify(findPath(state, unit, tx, ty, maxCost, options));
        const slow = JSON.stringify(referenceFindPath(state, unit, tx, ty, maxCost, options));
        assert(fast === slow, `findPath differs from the reference for ${unit.type} to ${tx},${ty} (${JSON.stringify(options)}, max ${maxCost}).`);
        compared += 1;
      }
    }
  }
  assert(compared > 500, 'The path comparison should cover hundreds of searches.');
});

check('dialogs and notices draw above the layered board', () => {
  const css = readProjectFile('src/play/play.css');
  const layer = (selector) => {
    const block = css.match(new RegExp(`(^|\\n)${selector.replace(/[.#]/g, '\\$&')} \\{([^}]*)\\}`));
    const z = block && block[2].match(/z-index:\s*(\d+)/);
    return z ? Number(z[1]) : 0;
  };
  const board = layer('#board');
  assert(layer('.modal') > board, 'The New/Save/Load dialogs must stack above the board canvas, or the board swallows every click on them.');
  assert(layer('.toast') > board, 'Notices must stack above the board canvas.');
  assert(layer('.toast') > layer('.modal'), 'Notices must stay readable above an open dialog.');
});

check('iron advice names real ground and leads to a mine', () => {
  const opening = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-iron-opening' });
  const council = getWarCouncil(opening).priorities.map((item) => item.text).join(' ');
  const engineer = opening.units.find((u) => u.faction === 'olundar' && u.type === 'engineer');
  opening.revealed = opening.revealed.map(() => true);
  const advised = getIronRoute(opening);
  engineer.x = advised.x;
  engineer.y = advised.y;
  const moved = getIronRoute(opening);
  assert(moved.x !== advised.x || moved.y !== advised.y, 'When a company stands on the advised tile, the advice should name open ground instead.');
  assert(!/Secure iron with a Hill Mine\. /.test(council), 'With no ore in supply, the council must not ask for a Hill Mine it cannot place.');
  for (let i = 0; i < 12; i += 1) {
    const state = createGame({ scenarioId: ['founding', 'proceduralFrontier', 'dawnroad', 'ashgate'][i % 4], difficultyId: 'standard', seed: `quality-iron-${i}` });
    state.revealed = state.revealed.map(() => true);
    let route = getIronRoute(state);
    let hops = 0;
    while (route.kind === 'outpost' && hops < 4) {
      assert(isTileSupplied(state, route.x, route.y), `Advised outpost ${route.x},${route.y} must be in supply.`);
      assert(!state.buildings.some((b) => b.x === route.x && b.y === route.y) && tileAt(state, route.x, route.y).terrain !== 'blight', `Advised outpost ${route.x},${route.y} must be open ground.`);
      assert(route.advice.includes(`${route.x},${route.y}`), 'The advice must name the tile it marks.');
      assert(!state.units.some((u) => u.x === route.x && u.y === route.y), 'The advice must not name a tile a unit stands on.');
      addBuilding(state, 'outpost', 'olundar', route.x, route.y, { complete: true });
      route = getIronRoute(state);
      hops += 1;
    }
    assert(route.kind === 'mine', `Following the advice should reach a mine site (seed ${i}, ${route.kind} after ${hops} outposts).`);
    assert(['hills', 'ruins'].includes(tileAt(state, route.x, route.y).terrain) && isTileSupplied(state, route.x, route.y), 'The advised mine must sit on supplied hills or ruins.');
    assert(canBuildOn(state, 'mine', route.x, route.y).ok || !isVisible(state, route.x, route.y), 'The advised mine site should pass the real build check when seen.');
  }
});

check('every scenario plays on a fresh map seed', () => {
  for (const scenario of Object.values(SCENARIOS)) {
    if (scenario.challenge) continue;
    for (let i = 0; i < 4; i += 1) {
      const state = createGame({ scenarioId: scenario.id, difficultyId: scenario.difficultyId || 'standard', seed: `${scenario.id}-fresh-${i}` });
      const capital = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
      const portal = state.buildings.find((b) => b.type === 'portal');
      assert(capital && portal, `${scenario.id} on a fresh seed needs a capital and a portal.`);
      const walker = state.units.find((u) => u.faction === 'olundar' && u.type !== 'engineer') || state.units.find((u) => u.faction === 'olundar');
      const probe = { ...walker, x: capital.x, y: capital.y };
      assert(findPath(state, probe, portal.x, portal.y, Infinity, { ignoreUnits: true }), `${scenario.id} on a fresh seed must keep a land route from the capital to the portal.`);
      for (let turn = 0; turn < 30 && state.status === 'playing'; turn += 1) endTurn(state);
      assert(state.turn > 10, `${scenario.id} on a fresh seed should run past turn 10.`);
    }
  }
});

check('the fall of Olundar names who struck the last blows', () => {
  const state = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-fall-cause' });
  state.status = 'lost';
  state.turnEvents = [
    { kind: 'strike', attackerFaction: 'dawn', attackerId: 'u1', targetFaction: 'olundar', targetKind: 'building', damage: 5 },
    { kind: 'strike', attackerFaction: 'dead', attackerId: 'u2', targetFaction: 'olundar', targetKind: 'building', damage: 3 }
  ];
  const cause = fallCause(state);
  assert(cause.includes(`of ${state.factions.dawn.name} struck for 5`) && cause.includes('of the dead struck for 3'), `A rival's blows must not be blamed on the dead: ${cause}`);
  state.turnEvents = [];
  assert(!/morale/i.test(fallCause(state)), 'With no strikes on record, the cause must not invent a morale collapse.');
});

check('personal records keep the fastest victory and longest stand, once per ending', () => {
  assert(RECORDS_KEY !== 'olundar.deadwalker.prototype.save' && RECORDS_KEY !== 'olundar.deadwalker.prototype.saveSlots', 'Records must live apart from saves.');
  for (const raw of [null, '', 'not json', '[]', '{"entries":[]}', '{"entries":{"x":{"wins":-3,"fastestWin":"9"}}}']) {
    const parsed = parseRecords(raw);
    assert(parsed && typeof parsed.entries === 'object' && Array.isArray(parsed.noted), `Corrupt records (${raw}) should parse to an empty book.`);
  }
  const rng = makeRng('quality-records');
  const next = (n) => Math.floor(rng() * n);
  for (let trial = 0; trial < 40; trial += 1) {
    let records = parseRecords(null);
    const reference = {};
    const endings = [];
    for (let i = 0; i < 12; i += 1) {
      const scenarioId = ['founding', 'dawnroad'][next(2)];
      const difficultyId = ['standard', 'hollowCrown'][next(2)];
      const ending = { seed: `s${next(4)}`, status: next(2) ? 'won' : 'lost', turn: 20 + next(80), campaign: { scenarioId, difficultyId } };
      // Replays of an earlier ending must change nothing.
      const state = endings.length && next(4) === 0 ? endings[next(endings.length)] : ending;
      endings.push(state);
      const id = `${state.seed}|${state.campaign.scenarioId}:${state.campaign.difficultyId}|${state.status}|${state.turn}`;
      const key = `${state.campaign.scenarioId}:${state.campaign.difficultyId}`;
      const ref = reference[key] || (reference[key] = { wins: 0, losses: 0, fastestWin: null, longestStand: null, seen: new Set() });
      const result = noteCampaignEnd(records, state);
      if (!ref.seen.has(id)) {
        ref.seen.add(id);
        if (state.status === 'won') {
          ref.wins += 1;
          ref.fastestWin = ref.fastestWin === null ? state.turn : Math.min(ref.fastestWin, state.turn);
        } else {
          ref.losses += 1;
          ref.longestStand = Math.max(ref.longestStand || 0, state.turn);
        }
        assert(result.fresh, 'A new ending should be noted.');
      } else {
        assert(!result.fresh && !result.isBest, 'A replayed ending must not count again or claim a record.');
      }
      records = parseRecords(JSON.stringify(result.records));
      const got = recordsFor(records, state);
      assert(got.wins === ref.wins && got.losses === ref.losses && got.fastestWin === ref.fastestWin && got.longestStand === ref.longestStand,
        `Records diverged from the reference for ${key}: ${JSON.stringify(got)} vs ${JSON.stringify({ ...ref, seen: undefined })}.`);
    }
  }
});

check('play UI uses valid per-command audio cues and drives the soundscape', () => {
  const play = readProjectFile('src/play/main.js');
  const literalCues = [...play.matchAll(/playAudioCue\(\s*'([^']+)'\s*\)/g)].map((m) => m[1]);
  assert(literalCues.length >= 6, 'Play UI should invoke distinct named audio cues.');
  for (const cueId of literalCues) {
    assert(Boolean(AUDIO_CUES[cueId]), `Play UI calls unknown audio cue "${cueId}".`);
  }
  assert(play.includes('updateDynamicMusic(') && play.includes('updateAmbientTileSound('), 'Play UI should drive dynamic music and ambient tile sound.');
  for (const type of ['move', 'attack', 'build', 'upgrade', 'train', 'fortify', 'diplomacy', 'diplomacyPromise', 'promiseDemand', 'fieldOrder', 'crisis', 'edict']) {
    const cue = audioCueForCommand(type, { ok: true });
    assert(cue !== 'ui' && Boolean(AUDIO_CUES[cue]), `Command "${type}" should map to a dedicated valid cue, got "${cue}".`);
  }
  assert(audioCueForCommand('move', { ok: false }) === 'error', 'Failed commands should map to the error cue.');
});

check('trials are off by default, keep saves and records isolated, and enforce court and raiders rules', () => {
  assert(TRIAL_RECORDS_KEY !== RECORDS_KEY, 'Trial records must use a separate storage key.');
  assert(TRIAL_SAVE_SLOTS_KEY !== 'olundar.deadwalker.prototype.saveSlots' && TRIAL_SAVE_SLOTS_KEY !== 'olundar.deadwalker.prototype.save', 'Trial saves must use a separate storage key.');
  assert(JSON.stringify(trialsFromSearch('?try=court,bogus&try=raiders')) === JSON.stringify(['court', 'raiders']), 'URL parser should keep only valid trial IDs in canonical order.');
  const base = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-trial-check' });
  assert(!isTrialGame(base) && !('trials' in base), 'Default games must not enable trials.');
  assert(recordsStorageKey(base) === RECORDS_KEY, 'Default games must use the main records key.');

  const court = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-trial-check', trials: ['court'] });
  assert(isTrialGame(court) && recordsStorageKey(court) === TRIAL_RECORDS_KEY, 'Trial games must route records to TRIAL_RECORDS_KEY.');
  assert(recordKey(court) !== recordKey(base), 'Trial record keys must not collide with standard record keys.');
  const portal = court.buildings.find((b) => b.type === 'portal');
  let courtMaxWander = 0;
  let baseMaxWander = 0;
  for (let i = 0; i < 36 && court.status === 'playing' && base.status === 'playing'; i += 1) {
    endTurn(court);
    endTurn(base);
    const cb = court.units.find((u) => u.type === 'lichBoss');
    const bb = base.units.find((u) => u.type === 'lichBoss');
    if (cb) courtMaxWander = Math.max(courtMaxWander, Math.abs(cb.x - portal.x) + Math.abs(cb.y - portal.y));
    if (bb) baseMaxWander = Math.max(baseMaxWander, Math.abs(bb.x - portal.x) + Math.abs(bb.y - portal.y));
  }
  assert(courtMaxWander <= 3, `Court trial must keep Vorgath within 3 tiles of the portal, saw ${courtMaxWander}.`);
  assert(baseMaxWander <= 6, `Without the court trial Vorgath keeps within 6 tiles of the portal (saw wander ${baseMaxWander}).`);

  const roundTrip = deserializeState(serializeState(court));
  assert(JSON.stringify(roundTrip.trials) === JSON.stringify(['court']), 'Saving and loading a trial game must preserve its active trials.');

  const raiders = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-raiders-check', trials: ['raiders'] });
  const capital = raiders.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
  addBuilding(raiders, 'outpost', 'olundar', capital.x + 5, capital.y + 4, { complete: true, name: 'South Watch' });
  let targetedHolding = false;
  for (let i = 0; i < 30 && raiders.status === 'playing'; i += 1) {
    endTurn(raiders);
    if (raiders.units.some((u) => u.faction === 'dead' && u.march && u.marchTargetId)) targetedHolding = true;
  }
  assert(targetedHolding, 'Raiders trial should assign later marches to outlying Olundar holdings.');
  assert(!raiders.units.some((u) => 'flankLane' in u), 'Raiders trial must not serialize unused flankLane fields on units.');
});

check('audio boot safety and UI modal scroll guards hold', () => {
  const audioSrc = readProjectFile('src/engine/audio.js');
  assert(audioSrc.includes('if (!enabled || !audioContext) return targets;'), 'Ambient updates must wait until a user gesture has initialized AudioContext.');
  assert(audioSrc.includes('new AudioContextClass()') && audioSrc.includes('catch {'), 'Audio mixer creation must guard against restricted Web Audio contexts.');
  const css = readProjectFile('src/play/play.css');
  assert(/\.dialog\s*\{[\s\S]*?overflow-y:\s*auto/.test(css), 'Modal .dialog must scroll vertically on short phone viewports.');
  assert(/\.dialog\s*\{[\s\S]*?max-height:/.test(css), 'Modal .dialog must constrain max-height within the viewport.');
  const playJs = readProjectFile('src/play/main.js');
  assert(playJs.includes("if (event.key === 'Escape' && !modal.hidden)"), 'Escape must close open modals even when a form control is focused.');
  assert(playJs.includes('if (!modal.hidden) return;'), 'Gameplay keyboard shortcuts must not fire behind open modals.');
});

check('War Coffers trial orders are off by default, match combat forecasts, and respect cooldowns', () => {
  const base = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-coffers' });
  base.factions.olundar.resources.gold = 200;
  base.factions.olundar.resources.iron = 100;
  base.factions.olundar.resources.food = 200;
  assert(issueSunEdict(base, 'sunSteel').ok === false, 'Default games must reject War Coffers sunSteel order.');
  assert(issueSunEdict(base, 'warLevy').ok === false, 'Default games must reject War Coffers warLevy order.');

  const game = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-coffers', trials: ['coffers'] });
  game.factions.olundar.resources.gold = 200;
  game.factions.olundar.resources.iron = 100;
  game.factions.olundar.resources.food = 200;
  const legion = game.units.find((u) => u.faction === 'olundar' && u.type === 'legionary');
  const foe = addUnit(game, 'boneThrall', 'dead', legion.x + 1, legion.y);
  const before = forecastUnitAttack(game, legion.id, foe.id);
  const steel = issueSunEdict(game, 'sunSteel');
  assert(steel.ok, `Expected sunSteel to succeed in coffers trial: ${steel.reason}`);
  assert(game.factions.olundar.resources.gold === 170 && game.factions.olundar.resources.iron === 86, 'sunSteel should spend 30 gold and 14 iron.');
  const during = forecastUnitAttack(game, legion.id, foe.id);
  assert(during.damage === before.damage + 2, `sunSteel should add +2 forecast damage (${before.damage} -> ${during.damage}).`);
  const hpBefore = foe.hp;
  const hit = attackUnit(game, legion.id, foe.id);
  assert(hit.ok && hit.damage === during.damage && (hpBefore - foe.hp === during.damage || !game.units.includes(foe)), 'Actual sunSteel combat damage must match forecast.');
  assert(issueSunEdict(game, 'warLevy').ok === false, 'War Coffers orders should share a 3-turn cooldown.');

  for (let i = 0; i < 3 && game.status === 'playing'; i += 1) endTurn(game);
  const unitsBefore = game.units.length;
  const popBefore = game.factions.olundar.population;
  const levy = issueSunEdict(game, 'warLevy');
  assert(levy.ok, `Expected warLevy to succeed after cooldown: ${levy.reason}`);
  assert(game.units.length === unitsBefore + 1 && game.factions.olundar.population === popBefore + 1, 'warLevy should muster a Spear Guard and increment population.');
  const roundTrip = deserializeState(serializeState(game));
  assert(JSON.stringify(roundTrip.trials) === JSON.stringify(['coffers']), 'War Coffers trial must survive save/load round-trip.');
});

check('Round 6 UI focus, zoom cap, wheel guard, and steady minimap invariants hold', () => {
  const playJs = readProjectFile('src/play/main.js');
  assert(playJs.includes('if (!modal.hidden || !event.deltaY) return;'), 'Horizontal wheel events must not trigger map zoom.');
  assert(/function armOrAttack[\s\S]*?tab = 'field';[\s\S]*?renderDock\(\);/.test(playJs), 'Touch strike preview must switch to Field tab so damage forecast is visible.');
  assert(/function run\([\s\S]*?if \(state\.status !== 'playing'\) tab = 'field';/.test(playJs), 'Winning via a player command must switch to Field tab to show the recap card.');
  const boardJs = readProjectFile('src/play/board.js');
  assert(boardJs.includes('const maxZoom = Math.min(1.45, 96 / view.baseTile);'), 'zoomBy must not push view.zoom past the 96px tile cap.');
  assert(boardJs.includes('(frame.baseTile || frame.tile) * 0.09'), 'Minimap scale must stay steady across zoom steps.');
});

check('Round 7 Diplomacy promises/demands, Danger Zone overlay, and Log filters are wired', () => {
  const playJs = readProjectFile('src/play/main.js');
  assert(playJs.includes('diplomacyPromiseCommand') && playJs.includes('promiseDemandCommand'), 'Play UI must wire diplomacy promises and demands through Command.execute.');
  assert(playJs.includes('toggleDangerZone') && playJs.includes('#dangerToggle'), 'Play UI must expose the Enemy Danger Zone toggle.');
  assert(playJs.includes('log-filter') && playJs.includes("toast.classList.remove('show')") && playJs.includes('dismissNotice()'), 'Play UI must expose Log filters, tap-to-dismiss toast, and modal toast dismissal.');
  const boardJs = readProjectFile('src/play/board.js');
  assert(boardJs.includes('export function dangerZone(state)') && boardJs.includes('ensureDanger(') && boardJs.includes('enemyReachOrigins('), 'Board must compute and cache exact AI danger zone reach.');
  const css = readProjectFile('src/play/play.css');
  const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const loose = [...css.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]).filter((name) => !defined.has(name) && !playJs.includes(name));
  assert(!loose.length, `play.css must not reference undefined CSS variables: ${loose.join(', ')}.`);
  const html = readProjectFile('index.html');
  assert(html.includes('id="dangerToggle"'), 'index.html must include the #dangerToggle map control.');
});

check('Round 8 autosave isolation, save transfer, Campaign Goals, briefs, pinch-zoom, and smarter minimap hold', () => {
  assert(TRIAL_AUTOSAVE_KEY === 'olundar.deadwalker.trialAutosave', 'Trial autosave key must be exported and isolated from normal autosave.');
  // Behavioral checks: importSaveSnapshot preserves Trial vs normal identity & removeSaveSlot deletes cleanly.
  const normalGame = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'R8-Transfer-Normal' });
  const trialGame = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'R8-Transfer-Trial', trials: ['court'] });
  const normalImport = importSaveSnapshot(serializeState(normalGame), { fileName: 'olundar-founding-t1.json' });
  const trialImport = importSaveSnapshot(serializeState(trialGame), { fileName: 'olundar-court-t1.json' });
  assert(!isTrialGame(normalImport.state), 'Imported normal save must stay normal.');
  assert(isTrialGame(trialImport.state), 'Imported trial save must stay isolated as a trial.');
  const slotsAfterDelete = removeSaveSlot(upsertSaveSlot([], normalImport.slot), normalImport.slot.id);
  assert(slotsAfterDelete.length === 0, 'removeSaveSlot must remove the targeted slot cleanly.');
  const weeklyProgress = getObjectiveProgress(createGame({ scenarioId: 'weeklyChallenge', difficultyId: 'legion', seed: 'Weekly-Challenge' }));
  assert(weeklyProgress.length >= 6, 'getObjectiveProgress must include base and scenario victory conditions.');

  const playJs = readProjectFile('src/play/main.js');
  assert(playJs.includes('TRIAL_AUTOSAVE_KEY') && playJs.includes("const AUTOSAVE_KEY = 'olundar.deadwalker.autosave';"), 'Play UI must keep normal and trial autosaves separate.');
  assert(playJs.includes('removeSaveSlot') && playJs.includes('importSaveSnapshot') && playJs.includes('resumeBanner()'), 'Play UI must wire save delete, export/import transfer, and Resume banner.');
  assert(playJs.includes("typeof statusMessage === 'string'"), 'openLoad must guard against PointerEvent passed by click listener.');
  assert(playJs.includes('readStorage(') && playJs.includes('writeStorage(') && playJs.includes('data-delete-autosave'), 'Save/load paths must use safe storage helpers and allow clearing autosaves.');
  assert(playJs.includes('getObjectiveProgress') && playJs.includes('campaignGoalsCard()') && playJs.includes('hasScenarioPortal'), 'Council tab must show deduplicated live Campaign Goals progress.');
  assert(playJs.includes('scenarioBrief') && playJs.includes('difficultyBrief') && playJs.includes('applyScenarioLocks') && playJs.includes("cmd === 'play-again'"), 'New dialog briefs, Weekly Challenge locks, and ending Play again button must be wired.');
  assert(playJs.includes('activePointers') && playJs.includes('pinchDistance') && playJs.includes('lostpointercapture') && playJs.includes('visibilitychange'), 'Touch pinch-to-zoom must clean up on pointercancel, lostpointercapture, visibilitychange, and off-canvas lifts.');
  assert(/function startNewCampaign[\s\S]*?board\.clearMotion\(\);/.test(playJs) && /function loadSavedSnapshot[\s\S]*?board\.clearMotion\(\);/.test(playJs), 'Starting or loading a campaign must clear stale board motions.');

  const boardJs = readProjectFile('src/play/board.js');
  assert(boardJs.includes("view.fieldKey = '';") && boardJs.includes("view.buildKey = '';"), 'board.focus() must clear cached movement/build fields on load/reset.');
  assert(boardJs.includes('paintMinimap(ctx, state, frame, selectedUnit, field, route, buildType ? sites : null, buildType, dawn, selectedBuilding, danger)'), 'paint() must pass danger zone to paintMinimap.');
  assert(/function paintMinimap[\s\S]*?unit\.type === 'lichBoss'[\s\S]*?isEnemy\(state, 'olundar', unit\.faction\)[\s\S]*?pacts\?\.\[unit\.faction\]/.test(boardJs), 'Minimap must distinguish Vorgath, Olundar, pact allies, neutral living, and hostile living units.');
  assert(/function paintMinimap[\s\S]*?getMarchWaves\(state\)/.test(boardJs), 'Minimap must display revealed march rally markers.');

  const css = readProjectFile('src/play/play.css');
  assert(css.indexOf('.card.resume-card') > css.lastIndexOf('.card {'), '.card.resume-card rules must appear after .card rules so gold accent styling is not overridden.');

  const contentJs = readProjectFile('src/content.js');
  const swAssets = parseServiceWorkerAssets(readProjectFile('sw.js'));
  for (const match of contentJs.matchAll(/from '\.\.\/(data\/[^']+\.json)'/g)) {
    assert(swAssets.includes(`./${match[1]}`), `sw.js must precache ./${match[1]} for offline PWA boot.`);
  }
});

check('Round 9 rich building cards, quick-strike strip, Siege Ops Locate, Weekly Challenge export, and Guide/Mixer hold', () => {
  // Behavioral checks on underlying rules helpers wired in Round 9
  const game = createGame({ scenarioId: 'weeklyChallenge', difficultyId: 'legion', seed: 'Weekly-Challenge' });
  const city = game.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
  assert(trainingQueueLimit(city) === 3, 'Tier 1 training queue cap must be 3.');
  city.upgraded = 2;
  assert(trainingQueueLimit(city) === 5, 'Tier 3 training queue cap must be 5.');
  const legion = game.units.find((u) => u.faction === 'olundar' && u.type === 'legionary');
  const knight = addUnit(game, 'graveKnight', 'dead', legion.x + 1, legion.y);
  updateVisibility(game);
  assert(attackOptionsFor(game, legion).length >= 1, 'attackOptionsFor must surface adjacent visible enemies.');
  const meleeForecast = forecastUnitAttack(game, legion.id, knight.id);
  assert(meleeForecast.ok && meleeForecast.counter > 0 && Number.isFinite(meleeForecast.attackerHp), 'forecastUnitAttack must report counter and attackerHp for melee counterblow previews.');
  game.turn = 12;
  assert(getSiegeOperations(game).visible, 'getSiegeOperations must become visible in midgame.');
  const challengeExport = getChallengeLeaderboardExport(game);
  assert(Number.isFinite(challengeExport?.leaderboard?.entries?.[0]?.score), 'getChallengeLeaderboardExport must expose leaderboard.entries[0].score.');

  const audioEngineJs = readProjectFile('src/engine/audio.js');
  assert(/function createMusicBed[\s\S]*?gain\.connect\(buses\.music\);/.test(audioEngineJs), 'createMusicBed must route exploration and tension music beds to buses.music.');

  const playJs = readProjectFile('src/play/main.js');
  assert(playJs.includes('upgradePreviewText(') && playJs.includes('Max tier (Tier 3)') && playJs.includes('trainingQueueLimit('), 'buildingCard must show yield, upgrade preview, queue cap, and Max tier status.');
  assert(/function formatYieldLine[\s\S]*?'morale'/.test(playJs) && /function upgradePreviewText[\s\S]*?'morale'/.test(playJs), 'Building yields and upgrade previews must include Sun Shrine morale.');
  assert(playJs.includes('strikeTargetsBlock(') && playJs.includes('forecast.counter') && !playJs.includes('forecast.counterDamage') && playJs.includes("cmd === 'quick-strike'"), 'unitCard quick-strike strip must read forecast.counter/attackerHp and guard fatal/reforms attacks.');
  assert(playJs.includes("id === 'people'") && playJs.includes('siegeOperationsCard()') && playJs.includes("cmd === 'locate'") && playJs.includes("kind: 'mark'"), 'People chip focus, Siege Operations card, and Locate map ping must be wired.');
  assert(!/<span>\s*<div class="card-head">/.test(playJs), 'siegeOperationsCard must not nest block <div> inside inline <span>.');
  assert(playJs.includes("cmd === 'export-score'") && playJs.includes('leaderboard?.entries?.[0]?.score'), 'Weekly Challenge ending score readout and export must read leaderboard.entries[0].score.');
  assert(playJs.includes('openGuide') && playJs.includes('AUDIO_MIXER_KEY') && playJs.includes('step="1"') && playJs.includes("typeof parsed[id] === 'number'") && playJs.includes('Barrow raid'), 'Guide modal and persisted Audio Mixer must use step=1, strict numeric parsing, and include Barrow raid legend.');
  assert(playJs.includes('revealedBuilding'), 'actOnTile must allow inspecting revealed non-Olundaran buildings (e.g. Bone Portal and strongholds).');

  const css = readProjectFile('src/play/play.css');
  assert(css.includes('.dialog label.mixer-row'), 'Mixer rows must qualify .dialog label.mixer-row so .dialog label does not override spacing.');

  const html = readProjectFile('index.html');
  assert(html.includes('id="guideTop"'), 'index.html must include the #guideTop map control button.');
});

// An open field to fight on: flat, fully seen, and empty of everything but what a check adds.
function proving(seed = 'quality-proving') {
  const state = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed });
  const city = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
  state.units = [];
  state.buildings = [city];
  for (const tile of state.map.tiles) Object.assign(tile, { terrain: 'plains', road: false, blight: 0 });
  state.revealed = state.revealed.map(() => true);
  state.visible = state.visible.map(() => true);
  const at = { x: city.x + 6, y: city.y };
  const place = (type, faction, dx, dy = 0) => addUnit(state, type, faction, at.x + dx, at.y + dy);
  return { state, city, at, place };
}

check('Laurels are seeded, last the campaign, and change what they say they change', () => {
  assert(Object.keys(LAURELS).length === 15 && ['legion', 'valley', 'sun'].every((school) => Object.values(LAURELS).some((l) => l.school === school)), 'Fifteen laurels across three schools.');
  const deal = () => {
    const { state } = proving();
    offerLaurel(state, 'firstBlood');
    return pendingLaurel(state).options;
  };
  assert(deal().join() === deal().join(), 'The same campaign must be dealt the same hand.');
  assert(new Set(deal().map((id) => LAURELS[id].school)).size === 3, 'A full deck should offer one laurel from each school.');

  const { state, place } = proving();
  const legion = place('legionary', 'olundar', 0);
  const thrall = place('boneThrall', 'dead', 1);
  thrall.hp = 1;
  assert(attackUnit(state, legion.id, thrall.id).targetDestroyed, 'The setup strike should kill.');
  assert(pendingLaurel(state)?.reason === 'firstBlood', 'First blood must offer a laurel.');
  const second = place('boneThrall', 'dead', 1);
  second.hp = 1;
  legion.hasActed = false;
  attackUnit(state, legion.id, second.id);
  assert(state.laurels.pending.length === 1, 'First blood is paid only once.');
  assert(!chooseLaurel(state, 'not-a-laurel').ok, 'Only an offered laurel can be taken.');
  const pick = pendingLaurel(state).options[0];
  assert(chooseLaurel(state, pick).ok && state.laurels.owned.includes(pick) && !pendingLaurel(state), 'Choosing must settle the offer.');
  for (let round = 0; round < 30; round += 1) offerLaurel(state, 'captain');
  while (pendingLaurel(state)) assert(chooseLaurel(state, pendingLaurel(state).options[0]).ok, 'A waiting offer must always be choosable.');
  assert(new Set(state.laurels.owned).size === state.laurels.owned.length && state.laurels.owned.length === 15, 'Every laurel can be won once and no draft can be left over.');

  const cadre = proving();
  const horse = cadre.place('cavalry', 'olundar', 0);
  const before = effectiveMoveRange(cadre.state, horse);
  cadre.state.laurels.owned = ['thunderingHooves'];
  assert(effectiveMoveRange(cadre.state, horse) === before + 1, 'Thundering Hooves must lengthen the ride.');
  const archer = cadre.place('archer', 'olundar', 0, 1);
  const mark = cadre.place('boneThrall', 'dead', 2, 1);
  const plain = forecastUnitAttack(cadre.state, archer.id, mark.id).damage;
  cadre.state.laurels.owned = ['volleyDrill'];
  assert(forecastUnitAttack(cadre.state, archer.id, mark.id).damage === plain + 2, 'Volley Drill must show in the forecast.');
  archer.moved = true;
  assert(forecastUnitAttack(cadre.state, archer.id, mark.id).damage === plain, 'Volley Drill is only for archers who stood still.');
});

check('March captains are named, bend the fight around them, and pay a laurel when felled', () => {
  const state = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-captain' });
  let march = null;
  for (let turn = 0; turn < 30 && !march; turn += 1) {
    endTurn(state);
    march = state.turnEvents.find((event) => event.kind === 'march');
  }
  const captain = state.units.find((unit) => unit.captain);
  assert(march?.captain && captain?.name === march.captain && CAPTAIN_TRAITS[captain.captain.trait], 'A march must set out under a named captain with a known trait.');
  assert(captain.maxHp > UNIT_TYPES[captain.type].hp, 'A captain must be hardier than its rank.');
  assert(getMarchWaves(state).some((wave) => wave.captain === captain.name), 'The gathering must name its captain.');
  const loaded = deserializeState(serializeState(state));
  assert(loaded.units.some((unit) => unit.id === captain.id && unit.captain?.trait === captain.captain.trait), 'A captain must survive a save.');

  const field = proving();
  const legion = field.place('legionary', 'olundar', 0);
  const thrall = field.place('boneThrall', 'dead', 1);
  const base = forecastUnitAttack(field.state, legion.id, thrall.id).damage;
  const knight = field.place('graveKnight', 'dead', 2);
  knight.captain = { trait: 'bulwark', attack: 1, since: 1 };
  assert(forecastUnitAttack(field.state, legion.id, thrall.id).damage === base - 1, 'A Bulwark must shield the dead beside it.');
  field.state.units = field.state.units.filter((unit) => unit !== thrall);
  legion.x = knight.x - 1;
  knight.hp = 1;
  attackUnit(field.state, legion.id, knight.id);
  assert(field.state.laurels.captainsSlain === 1 && field.state.laurels.pending.some((offer) => offer.reason === 'captain'), 'Felling a captain must be counted and paid.');
});

check('A pincer rewards both sides of the line equally and is named in the forecast', () => {
  const { state, place } = proving();
  const legion = place('legionary', 'olundar', 0);
  const thrall = place('boneThrall', 'dead', 1);
  const alone = forecastUnitAttack(state, legion.id, thrall.id).damage;
  const friend = place('spearGuard', 'olundar', 2);
  const pinched = forecastUnitAttack(state, legion.id, thrall.id);
  assert(pinched.damage === alone + 2 && pinched.modifiers.some((item) => item.label === 'pincer'), 'A friend on the far side must add 2 and say so.');
  friend.y += 1;
  assert(forecastUnitAttack(state, legion.id, thrall.id).damage === alone, 'A friend at the shoulder is no pincer.');
  const { state: other, place: put } = proving();
  const target = put('legionary', 'olundar', 0);
  const biter = put('boneThrall', 'dead', 1);
  assert(!strikeModifiers(other, biter, target).length, 'No modifiers on a plain blow.');
  put('boneThrall', 'dead', -1);
  assert(strikeModifiers(other, biter, target).some((item) => item.label === 'pincer'), 'The dead can close a pincer too.');
});

check('War arts do exactly what their preview says and then need rest', () => {
  for (const [type, art] of Object.entries(WAR_ARTS)) assert(UNIT_TYPES[type]?.faction !== 'dead' && art.cooldown >= 1 && art.text, `${type} needs a sound war art.`);
  const bash = proving();
  const legion = bash.place('legionary', 'olundar', 0);
  const thrall = bash.place('boneThrall', 'dead', 1);
  thrall.hp = thrall.maxHp = 40;
  const preview = forecastWarArt(bash.state, legion.id, thrall.id);
  const hit = useWarArt(bash.state, legion.id, thrall.id);
  assert(hit.ok && thrall.x === preview.push.x && thrall.hp === 40 - preview.damage && legion.hp === legion.maxHp, 'Shield Bash must shove, wound as shown, and take nothing back.');
  assert(legion.hasActed && !warArtStatus(bash.state, legion).ready && warArtStatus(bash.state, legion).cooldown === 3, 'An art spends the action and goes on cooldown.');
  const wall = proving();
  const basher = wall.place('legionary', 'olundar', 0);
  const cornered = wall.place('boneThrall', 'dead', 1);
  wall.place('boneThrall', 'dead', 2);
  const crush = forecastWarArt(wall.state, basher.id, cornered.id);
  assert(!crush.push && crush.damage === forecastUnitAttack(wall.state, basher.id, cornered.id).damage + 3, 'A foe with no room must be crushed for 3 more.');

  const pin = proving();
  const archer = pin.place('archer', 'olundar', 0);
  const knight = pin.place('graveKnight', 'dead', 3);
  knight.hp = knight.maxHp = 60;
  knight.march = true;
  assert(useWarArt(pin.state, archer.id, knight.id).ok && knight.pinned, 'Pinning Volley must pin.');
  const zone = dangerZone(pin.state);
  assert(zone.has(`${knight.x - 1},${knight.y}`) && !zone.has(`${knight.x - 2},${knight.y}`), 'The danger overlay must know a pinned foe cannot step.');
  const stood = `${knight.x},${knight.y}`;
  endTurn(pin.state);
  assert(`${knight.x},${knight.y}` === stood && !knight.pinned, 'A pinned foe holds still for one turn, then is free.');

  const ride = proving();
  const horse = ride.place('cavalry', 'olundar', 0);
  const prey = ride.place('boneThrall', 'dead', 4);
  prey.hp = prey.maxHp = 60;
  const home = { x: horse.x, y: horse.y };
  assert(moveUnit(ride.state, horse.id, prey.x - 1, prey.y).ok && useWarArt(ride.state, horse.id, prey.id).ok, 'The ride and strike should land.');
  assert(horse.x === home.x && horse.y === home.y && horse.hp === horse.maxHp, 'Strike and Wheel must bring the riders home unhurt.');

  const fire = proving();
  const onager = fire.place('onager', 'olundar', 0);
  const foe = fire.place('boneThrall', 'dead', 2);
  const beside = fire.place('boneThrall', 'dead', 3);
  const friend = fire.place('legionary', 'olundar', 2, 1);
  const hp = [beside.hp, friend.hp];
  useWarArt(fire.state, onager.id, foe.id);
  assert(beside.hp === hp[0] - 3 && friend.hp === hp[1], 'The Firepot scorches foes beside the target and never a friend.');

  const mend = proving();
  const engineer = addUnit(mend.state, 'engineer', 'olundar', mend.city.x + 1, mend.city.y);
  assert(!useWarArt(mend.state, engineer.id).ok, 'Nothing to mend, nothing spent.');
  mend.city.hp -= 5;
  assert(useWarArt(mend.state, engineer.id).heal === 5 && mend.city.hp === mend.city.maxHp, 'Mend Works must not overheal.');
});

check('Standing orders walk only known ground, halt for foes, and can be undone', () => {
  const { state, place, city } = proving();
  const legion = place('legionary', 'olundar', 0);
  const goal = { x: legion.x + 7, y: legion.y };
  const plan = planMarch(state, legion, goal.x, goal.y);
  assert(plan.turns === 3, `A seven-tile march at pace 3 takes 3 turns, planned ${plan.turns}.`);
  assert(setStandingOrder(state, legion.id, { type: 'march', ...goal }).ok && legion.x === goal.x - 4, 'The first leg is walked at once.');
  assert(!getReadyOlundarUnits(state).includes(legion), 'A marching company owes no order.');
  for (let turn = 1; turn < plan.turns; turn += 1) endTurnWithOrders(state);
  endTurnWithOrders(state);
  assert(legion.x === goal.x && !legion.order, 'It must arrive on the planned turn and ask for orders.');

  const wary = proving();
  const scout = wary.place('scout', 'olundar', 0);
  setStandingOrder(wary.state, scout.id, { type: 'sentry' });
  assert(scout.fortified > 0 && scout.order?.type === 'sentry', 'A sentry digs in.');
  assert(!endTurnWithOrders(wary.state).length && scout.order, 'A quiet night keeps the sentry posted.');
  wary.place('boneThrall', 'dead', 4);
  assert(endTurnWithOrders(wary.state).some((halt) => halt.unitId === scout.id) && !scout.order, 'A foe in sight must wake the sentry.');

  const fog = proving();
  const walker = fog.place('legionary', 'olundar', 0);
  fog.state.revealed[(walker.y) * MAP_WIDTH + walker.x + 8] = false;
  assert(!planMarch(fog.state, walker, walker.x + 8, walker.y) && !setStandingOrder(fog.state, walker.id, { type: 'march', x: walker.x + 8, y: walker.y }).ok, 'An unexplored tile must refuse a march without saying what is there.');

  const host = proving();
  const lead = host.place('legionary', 'olundar', 0);
  host.place('archer', 'olundar', 0, 1);
  const engineer = host.place('engineer', 'olundar', 0, -1);
  const history = new CommandHistory();
  const sent = history.execute(armyMarchCommand(lead.id, lead.x + 6, lead.y), host.state);
  assert(sent.ok && sent.sent === 2 && !engineer.order, 'The army march takes the fighting companies and leaves the engineers.');
  assert(history.undo(host.state).ok && host.state.units.every((unit) => !unit.order && !unit.moved), 'One undo must take back the whole army march.');
  assert(city.hp === city.maxHp, 'The proving ground stays quiet.');
});

check('Saves from before laurels load cleanly, and damaged marks are dropped', () => {
  const { state, place } = proving();
  const legion = place('legionary', 'olundar', 0);
  const old = JSON.parse(serializeState(state));
  delete old.laurels;
  const loaded = deserializeState(JSON.stringify(old));
  assert(loaded.laurels.owned.length === 0 && loaded.laurels.pending.length === 0, 'An old save starts with no laurels and no debts.');
  const bent = JSON.parse(serializeState(state));
  bent.laurels = { owned: ['nope', 'shieldWall', 'shieldWall'], pending: [{ reason: '<b>', options: ['nope'] }, 7], captainsSlain: 'x' };
  Object.assign(bent.units.find((unit) => unit.id === legion.id), { order: { type: 'march', x: 'a', y: 2 }, captain: { trait: 'x', attack: '<img>' }, artReady: 'soon' });
  const mended = deserializeState(JSON.stringify(bent));
  const unit = mended.units.find((item) => item.id === legion.id);
  assert(mended.laurels.owned.join() === 'shieldWall' && !mended.laurels.pending.length && mended.laurels.captainsSlain === 0, 'Unknown laurels must be dropped.');
  assert(!unit.order && !unit.captain && unit.artReady === 0, 'Broken orders, captains, and cooldowns must be dropped.');
});

check('Independent-review fixes for laurels and standing orders hold', () => {
  // A refused exploration must not cost a company the order it already had.
  const lone = proving();
  const walker = lone.place('legionary', 'olundar', 0);
  setStandingOrder(lone.state, walker.id, { type: 'march', x: walker.x + 9, y: walker.y });
  walker.moved = false;
  walker.hasActed = false;
  assert(!setStandingOrder(lone.state, walker.id, { type: 'explore' }).ok && walker.order?.type === 'march', 'A refused explore must keep the march.');

  // The leader keeps its goal, slows to the foot, and nobody else is sent to its tile.
  const host = proving();
  const horse = host.place('cavalry', 'olundar', 0);
  const foot = [host.place('legionary', 'olundar', 0, 1), host.place('spearGuard', 'olundar', 0, -1)];
  const goal = { x: horse.x + 14, y: horse.y };
  setStandingOrder(host.state, horse.id, { type: 'march', ...goal });
  assert(armyMarch(host.state, horse.id, goal.x, goal.y).sent === 2, 'The foot must join the leader.');
  assert(horse.order.pace === 3 && horse.order.x === goal.x, 'The leader must slow to the foot and keep its goal.');
  assert(foot.every((unit) => unit.order && !(unit.order.x === goal.x && unit.order.y === goal.y)), "Nobody else may be sent to the leader's tile.");

  // Forced March and Road Wardens help only the legs they really cover.
  for (const bonus of ['none', 'edict', 'road']) {
    const { state, place } = proving();
    const unit = place('legionary', 'olundar', 0);
    if (bonus === 'edict') state.edicts = { lastIssuedTurn: state.turn, active: { id: 'forcedMarch', turn: state.turn } };
    if (bonus === 'road') {
      state.laurels.owned = ['roadWardens'];
      tileAt(state, unit.x, unit.y).road = true;
    }
    const target = { x: unit.x + 12, y: unit.y };
    const plan = planMarch(state, unit, target.x, target.y);
    setStandingOrder(state, unit.id, { type: 'march', ...target });
    let turns = 1;
    while (unit.x !== target.x && turns < 30) {
      endTurnWithOrders(state);
      turns += 1;
    }
    // The last leg is walked as a turn ends, so arrival shows one dawn after it.
    assert(plan.turns === turns || plan.turns === turns - 1, `${bonus}: planned ${plan.turns} turns, took ${turns}.`);
  }

  const watch = proving();
  const guard = watch.place('spearGuard', 'olundar', 0);
  setStandingOrder(watch.state, guard.id, { type: 'sentry' });
  const said = () => watch.state.messages.filter((message) => /fortifies/.test(message.text)).length;
  endTurnWithOrders(watch.state);
  endTurnWithOrders(watch.state);
  assert(said() === 0, 'Sentries must not fill the chronicle.');

  // A captain in the fog must not show in a forecast; one in sight must.
  const fog = proving();
  const archer = fog.place('archer', 'olundar', 0);
  const thrall = fog.place('boneThrall', 'dead', 3);
  const knight = fog.place('graveKnight', 'dead', 5);
  const open = forecastUnitAttack(fog.state, archer.id, thrall.id).damage;
  knight.captain = { trait: 'bulwark', attack: 1, since: 1 };
  assert(forecastUnitAttack(fog.state, archer.id, thrall.id).damage === open - 1, 'A Bulwark in sight must count.');
  fog.state.visible[knight.y * MAP_WIDTH + knight.x] = false;
  assert(forecastUnitAttack(fog.state, archer.id, thrall.id).damage === open, 'A Bulwark in the fog must not show.');

  // Build previews and progress follow the laurels.
  const works = proving();
  const plain = plannedYieldLabel(works.state, 'farm', works.at.x, works.at.y);
  works.state.laurels.owned = ['granaryLaw'];
  assert(plannedYieldLabel(works.state, 'farm', works.at.x, works.at.y) !== plain, 'Granary Law must show before the farm is placed.');

  // A save from someone else cannot put markup in the page.
  const engineer = addUnit(works.state, 'engineer', 'olundar', works.at.x, works.at.y);
  const poisoned = JSON.parse(serializeState(works.state));
  Object.assign(poisoned.units.find((unit) => unit.id === engineer.id), { id: 'q"><img src=x onerror=alert(1)>', hp: '<b>9</b>' });
  poisoned.turn = '<i>3</i>';
  const clean = deserializeState(JSON.stringify(poisoned));
  assert(clean.units.every((unit) => /^[\w:-]+$/.test(unit.id) && Number.isFinite(unit.hp)) && Number.isFinite(clean.turn), 'Ids and numbers from a save must be plain.');

  const playJs = readProjectFile('src/play/main.js');
  assert(/function requestEndTurn\(\) \{\s*if \(state\.status !== 'playing' \|\| !modal\.hidden\) return;/.test(playJs) && playJs.includes('part.inert = !modal.hidden'), 'A dialog must block End Turn and the page behind it.');
});

check('The War Plan names a goal for every stage of the war', () => {
  const opening = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'plan-open' });
  assert(getWarPlan(opening).id === 'realm', 'A new campaign should start by building the realm.');

  const { state, city, at, place } = proving();
  const works = (type, x, y) => {
    const work = { ...city, id: `w-${type}-${x}-${y}`, type, name: type, x, y, turnsLeft: 0, queue: [] };
    state.buildings.push(work);
    return work;
  };
  works('farm', city.x, city.y + 2);
  works('farm', city.x, city.y + 3);
  works('archeryYard', city.x + 2, city.y + 2);
  works('mine', city.x + 3, city.y + 3);
  assert(getWarPlan(state).id === 'host' && getWarPlan(state).need === hostGoal(state), 'With the realm built, the plan should raise the host.');
  for (let i = 0; i < hostGoal(state); i += 1) place('legionary', 'olundar', -5 + (i % 6), i < 6 ? -1 : 1);
  assert(getWarPlan(state).id === 'march', 'A full host should march.');
  const pit = { ...city, id: 'pit', type: 'bonePit', faction: 'dead', name: 'Bone Pit', x: at.x + 10, y: at.y };
  state.buildings.push(pit);
  const plan = getWarPlan(state);
  assert(plan.x === pit.x && plan.y === pit.y && plan.step.kind === 'march', 'The plan should name the known deadwork and offer the march.');
  assert(followWarPlan(state).ok, 'The march should go out.');
  const sent = state.units.filter((unit) => unit.order?.type === 'march').length;
  const kept = state.units.filter((unit) => unit.order?.type === 'sentry').length;
  assert(kept === HOME_GUARD && sent === hostGoal(state) - HOME_GUARD, `The guard stays and the rest march: kept ${kept}, sent ${sent}.`);

  // The work at home goes on while the host is on the road.
  const engineer = addUnit(state, 'engineer', 'olundar', city.x - 1, city.y);
  Object.assign(state.factions.olundar.resources, { food: 200, wood: 200, stone: 200, iron: 200, gold: 200 });
  const next = getWarPlan(state);
  assert(['build', 'walk', 'train', 'explore'].includes(next.step.kind) && /on the road/.test(next.field), `Home must not stall while the host marches: ${JSON.stringify(next.step)}`);
  assert(state.units.includes(engineer), 'Reading the plan must not change the board.');

  state.buildings.push({ ...pit, id: 'gate', type: 'portal', name: 'Bone Portal', x: at.x + 14, y: at.y });
  state.flags.bossSlain = true;
  assert(getWarPlan(state).id === 'portal' && getWarPlan(state).x === at.x + 14, 'With Vorgath dead, only the Portal is left.');
});

check('The War Plan button always works, changes nothing when read, and keeps the fog', () => {
  for (const seed of ['plan-a', 'plan-b']) {
    const state = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed });
    let yard = false;
    while (state.status === 'playing' && state.turn < 45) {
      yard ||= state.buildings.some((b) => b.faction === 'olundar' && b.type === 'archeryYard');
      for (let press = 0; ; press += 1) {
        assert(press < 14, `Turn ${state.turn}: the button never runs out of things to say.`);
        const before = serializeState(state);
        const plan = getWarPlan(state);
        assert(serializeState(state) === before, 'Reading the plan must not change the campaign.');
        if (press === 0) {
          const seen = structuredClone(state);
          seen.units = seen.units.filter((unit) => unit.faction !== 'dead' || isVisible(state, unit.x, unit.y));
          seen.buildings = seen.buildings.filter((b) => b.faction !== 'dead' || isRevealed(state, b.x, b.y));
          assert(JSON.stringify(getWarPlan(seen)) === JSON.stringify(plan), `Turn ${state.turn}: the plan knows something the fog hides.`);
        }
        if (!plan?.step || ['wait', 'fight'].includes(plan.step.kind)) break;
        const mover = state.units.find((unit) => unit.id === plan.step.unit);
        const from = mover && `${mover.x},${mover.y}`;
        const result = followWarPlan(state);
        assert(result.ok, `Turn ${state.turn}: "${plan.step.label}" failed: ${result.reason}`);
        if (['walk', 'explore'].includes(plan.step.kind)) assert(from !== `${mover.x},${mover.y}`, `Turn ${state.turn}: "${plan.step.label}" sent nobody anywhere.`);
      }
      endTurnWithOrders(state);
    }
    assert(yard, `${seed}: following the plan should raise an Archery Yard.`);
  }
});

check('The War Plan respects the player: guards, errands, wounded, and an honest word', () => {
  const scene = (homeCount, awayCount) => {
    const made = proving();
    const { state, city, at } = made;
    ['farm', 'farm', 'archeryYard', 'mine'].forEach((type, i) => state.buildings.push({ ...city, id: `w${i}`, type, name: type, x: city.x - 3, y: city.y - 2 + i, turnsLeft: 0, queue: [] }));
    state.buildings.push({ ...city, id: 'pit', type: 'bonePit', faction: 'dead', name: 'Bone Pit', x: at.x + 18, y: at.y, queue: [] });
    Object.assign(state.factions.olundar.resources, { food: 500, wood: 0, gold: 0, iron: 0, stone: 0 });
    made.home = Array.from({ length: homeCount }, (_, i) => addUnit(state, 'legionary', 'olundar', city.x + 1 + (i % 4), city.y - 2 + Math.floor(i / 4)));
    made.away = Array.from({ length: awayCount }, (_, i) => addUnit(state, 'legionary', 'olundar', at.x + 5 + (i % 3), at.y - 2 + Math.floor(i / 3)));
    return made;
  };

  // A guard with a foe in reach keeps its strike, and the card raises the alarm.
  const raid = scene(3, 9);
  const thrall = addUnit(raid.state, 'boneThrall', 'dead', raid.home[0].x, raid.home[0].y - 1);
  const alarmed = getWarPlan(raid.state);
  assert(alarmed.step.kind === 'march' && /in the valley/.test(alarmed.alarm), 'A foe at home should raise the alarm beside the march.');
  assert(followWarPlan(raid.state).ok, 'The host abroad should still march.');
  assert(attackUnit(raid.state, raid.home[0].id, thrall.id).ok, 'The plan must not spend a guard that has a foe to strike.');
  assert(/set out|valley/.test(getWarPlan(raid.state).step.text), 'Then the plan should point at the valley.');

  // A living neighbour at war is a raid too.
  const war = scene(12, 0);
  war.state.factions.dawn.atWar.olundar = true;
  const dawn = addUnit(war.state, 'legionary', 'dawn', war.city.x - 1, war.city.y - 1);
  assert(dawn.faction === 'dawn' && getWarPlan(war.state).step.kind === 'fight', 'The host must not leave while a rival is in the valley.');

  // The player's own errand stands, and one absent company does not hold up the rest.
  const errand = scene(13, 0);
  setStandingOrder(errand.state, errand.home[0].id, { type: 'march', x: errand.city.x, y: errand.city.y + 9 });
  assert(getWarPlan(errand.state).step.kind === 'march', 'The rest of the host should be free to go.');
  followWarPlan(errand.state);
  assert(errand.home[0].order?.type === 'march' && errand.home[0].order.y === errand.city.y + 9, "The player's own march must stand.");

  // Part of the host has acted: say who is waited for.
  const late = scene(12, 0);
  late.home.slice(4).forEach((unit) => { unit.hasActed = true; });
  assert(/of \d+ companies are ready/.test(JSON.stringify(getWarPlan(late.state))), 'The plan should say the host waits to set out together.');

  // After Vorgath, nobody walks to the Portal alone.
  const last = scene(4, 0);
  last.state.flags.bossSlain = true;
  last.state.buildings.push({ ...last.city, id: 'gate', type: 'portal', faction: 'dead', name: 'Bone Portal', x: last.at.x + 20, y: last.at.y, queue: [] });
  assert(getWarPlan(last.state).step.kind !== 'march', 'A lone company must not be sent at the Portal.');

  // Everyone afield: the text says who turns back, and the wounded are named.
  const out = scene(0, 13);
  out.away[12].hp = 2;
  const text = getWarPlan(out.state).step.text;
  assert(/2 turn back to guard the walls/.test(text) && /1 wounded walks home/.test(text), `The step should say who goes home: ${text}`);

  // Regrouping never tells the player to strike home.
  const spent = scene(2, 4);
  assert(getWarPlan(spent.state).id === 'regroup', 'Too small a host should regroup.');
  followWarPlan(spent.state);
  assert(!/before home/.test(JSON.stringify(getWarPlan(spent.state))), 'Home is not a target.');

  // An empty granary stops recruiting.
  const lean = scene(12, 8);
  Object.assign(lean.state.factions.olundar.resources, { food: 20, wood: 200, gold: 200, iron: 200 });
  lean.home.concat(lean.away).forEach((unit) => { unit.hasActed = true; });
  const step = getWarPlan(lean.state).step;
  assert(step.kind !== 'train' || step.type === 'engineer', `A starving realm must not train companies: ${JSON.stringify(step)}`);
});

check('Banners, rout, arms, a waning Crown, and the Long Night keep wars short and decisive', () => {
  // Banners: a hall of a new kind flies one more, a second of the same kind does not.
  const { state, city, place } = proving();
  Object.assign(state.factions.olundar.resources, { food: 900, wood: 900, stone: 900, iron: 900, gold: 900 });
  const hall = addBuilding(state, 'barracks', 'olundar', city.x - 2, city.y, { complete: true });
  assert(bannerStatus(state).limit === BASE_BANNERS + 1, 'The first Barracks adds a banner.');
  addBuilding(state, 'barracks', 'olundar', city.x - 3, city.y, { complete: true });
  assert(bannerStatus(state).limit === BASE_BANNERS + 1, 'A second Barracks adds none.');
  addUnit(state, 'scout', 'olundar', city.x, city.y - 2);
  assert(bannerStatus(state).used === 0, 'Scouts need no banner.');
  for (let i = 0; i < BASE_BANNERS + 1; i += 1) addUnit(state, 'legionary', 'olundar', city.x + 1 + (i % 4), city.y + 2 + Math.floor(i / 4));
  assert(!bannerStatus(state).free && !startTraining(state, hall.id, 'legionary').ok, 'No company may muster without a banner.');

  // Rout: one more march and strike for a kill, once a turn, and it is not nagged about.
  const rider = place('legionary', 'olundar', 0);
  const prey = [place('boneThrall', 'dead', 1), place('boneThrall', 'dead', 0, 1)];
  prey.forEach((foe) => { foe.hp = 1; });
  assert(attackUnit(state, rider.id, prey[0].id).rout && !rider.hasActed && !rider.moved, 'Felling a foe should give the company its turn back.');
  assert(!getEndTurnWarnings(state).join().includes('10 Olundaran'), 'A rout is a gift, not a debt.');
  assert(!attackUnit(state, rider.id, prey[1].id).rout && rider.hasActed, 'A second kill in one turn gives nothing more.');
  assert(deserializeState(serializeState(state)).units.find((u) => u.id === rider.id).routed, 'A save must not hand out a second rout.');
  endTurn(state);
  assert(!rider.routed, 'Each turn begins fresh.');

  // Arms: dearer each time, three at most, and only within supply.
  const smith = proving();
  Object.assign(smith.state.factions.olundar.resources, { food: 900, wood: 900, stone: 900, iron: 900, gold: 900 });
  const legion = addUnit(smith.state, 'legionary', 'olundar', smith.city.x + 1, smith.city.y);
  const far = addUnit(smith.state, 'legionary', 'olundar', smith.city.x + 14, smith.city.y);
  const foe = addUnit(smith.state, 'graveKnight', 'dead', smith.city.x + 2, smith.city.y);
  const [blow, hp] = [forecastUnitAttack(smith.state, legion.id, foe.id).damage, legion.maxHp];
  for (let i = 0; i < 3; i += 1) assert(armCompany(smith.state, legion.id).ok, 'A rich realm re-arms its companies.');
  assert(!armCompany(smith.state, legion.id).ok, 'Three tiers of arms and no more.');
  assert(forecastUnitAttack(smith.state, legion.id, foe.id).damage === blow + 3 && legion.maxHp === hp + 12, 'Arms add 1 attack and 4 health each.');
  assert(!armCompany(smith.state, far.id).ok, 'Arms need supply.');
  const kept = deserializeState(serializeState(smith.state)).units.find((u) => u.id === legion.id);
  assert(kept.arms === 3 && kept.maxHp === legion.maxHp, 'Arms must survive a save.');

  // The Crown wanes with each captain and deadwork, never below its floor.
  const wane = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-wane' });
  const boss = wane.units.find((u) => u.type === 'lichBoss');
  const full = boss.maxHp;
  const pit = wane.buildings.find((b) => b.type === 'bonePit');
  pit.hp = 1;
  wane.units = wane.units.filter((u) => u === boss || Math.abs(u.x - pit.x) + Math.abs(u.y - pit.y) > 2);
  const raider = addUnit(wane, 'legionary', 'olundar', pit.x, pit.y + 1);
  assert(attackBuilding(wane, raider.id, pit.id).ok && boss.maxHp < full && boss.hp <= boss.maxHp, 'Razing a deadwork should weaken Vorgath.');

  // The Long Night: marches keep growing, however rich the turtle.
  const dusk = DIFFICULTY_PRESETS.standard.march.dusk;
  const night = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-night' });
  night.turn = dusk - 1;
  assert(getDeadwalkerCampaign(night).longNight === 0, 'Night has not fallen yet.');
  night.turn = dusk + 20;
  assert(getDeadwalkerCampaign(night).longNight >= 3, 'The Long Night should deepen.');

  // With Vorgath dead the Portal crumbles, so the last act ends even if nobody marches.
  const last = createGame({ scenarioId: 'founding', difficultyId: 'chronicle', seed: 'quality-crumble' });
  const lord = last.units.find((u) => u.type === 'lichBoss');
  lord.hp = 1;
  const killer = addUnit(last, 'legionary', 'olundar', lord.x, lord.y - 1);
  attackUnit(last, killer.id, lord.id);
  const nights = portalNightsLeft(last);
  assert(last.flags.bossSlain && nights > 0, 'The Portal should be counting down.');
  for (let i = 0; i <= nights + 1 && last.status === 'playing'; i += 1) endTurn(last);
  assert(last.status === 'won', `Outlasting the Portal should win the war, saw ${last.status} with ${portalNightsLeft(last)} nights left.`);
});

check('A won war stays won, and Round 13 rules hold at their edges', () => {
  // The Portal goes in the night while a grave knight stands over a dying capital.
  const last = proving();
  const portal = last.state.buildings.find((b) => b.type === 'portal') || addBuilding(last.state, 'portal', 'dead', last.city.x + 20, last.city.y, { complete: true });
  last.state.units = last.state.units.filter((u) => u.type !== 'lichBoss');
  last.state.flags.bossSlain = true;
  last.state.flags.gatesHeld = true;
  addUnit(last.state, 'graveKnight', 'dead', last.city.x + 1, last.city.y).march = true;
  last.city.hp = 400;
  endTurn(last.state);
  const promised = portalNightsLeft(last.state);
  assert(last.state.messages.some((m) => String(m.text || m).includes(`${promised} nights and it is gone`)), 'The Last March should promise the same nights the clock shows.');
  last.city.hp = 1;
  portal.hp = 1;
  endTurn(last.state);
  assert(last.state.status === 'won' && last.city.hp === 1, `The war ends with the Portal, saw ${last.state.status}.`);

  // Volley Drill rewards archers who held their ground, not a rout after a march.
  const drill = proving();
  drill.state.laurels = { ...(drill.state.laurels || {}), owned: ['volleyDrill'] };
  const bow = drill.place('archer', 'olundar', 0);
  const knight = drill.place('graveKnight', 'dead', 2);
  const still = forecastUnitAttack(drill.state, bow.id, knight.id).damage;
  bow.moved = true;
  const marched = forecastUnitAttack(drill.state, bow.id, knight.id).damage;
  const thrall = drill.place('boneThrall', 'dead', 0, 2);
  thrall.hp = 1;
  assert(attackUnit(drill.state, bow.id, thrall.id).rout, 'The archer should rout the thrall.');
  assert(still === marched + 2 && forecastUnitAttack(drill.state, bow.id, knight.id).damage === marched, 'A rout must not count as standing still.');

  // The card, the hover text, and the blow agree on a bound marcher's attack.
  const plain = attackOf(knight);
  knight.bound = 3;
  assert(attackOf(knight) === plain + 3, 'What binds a marcher shows in its attack.');

  // In the tight court Vorgath answers archers who stand just outside it.
  const court = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'quality-court', trials: ['court'] });
  const lord = court.units.find((u) => u.type === 'lichBoss');
  const gate = court.buildings.find((b) => b.type === 'portal');
  const spot = [];
  for (let y = 0; y < MAP_HEIGHT; y += 1) for (let x = 0; x < MAP_WIDTH; x += 1) {
    const toGate = Math.abs(x - gate.x) + Math.abs(y - gate.y);
    if (toGate === 4 && Math.abs(x - lord.x) + Math.abs(y - lord.y) === 3 && canEnter(court, { id: 'probe', type: 'archer', faction: 'olundar', x, y }, x, y)) spot.push({ x, y });
  }
  assert(spot.length, 'The court needs an open shooting spot.');
  court.units = [lord];
  const shooter = addUnit(court, 'archer', 'olundar', spot[0].x, spot[0].y);
  shooter.hp = shooter.maxHp = 200;
  for (let i = 0; i < 5; i += 1) { endTurn(court); court.units = court.units.filter((u) => u === lord || u === shooter); }
  assert(shooter.hp < 200, 'Vorgath must strike back at an archer outside his court.');
});

for (const { name, fn } of checks) {
  try {
    fn();
    console.log(`✓ ${name}`);
  } catch (error) {
    failures.push({ name, error });
    console.error(`✗ ${name}`);
    console.error(`  ${error.message}`);
  }
}

if (failures.length) {
  console.error(`\n${failures.length} quality check(s) failed.`);
  process.exit(1);
}

console.log(`\nAll ${checks.length} quality checks passed.`);
