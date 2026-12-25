import {
  BUILDING_TYPES,
  CAPTAIN_NAMES,
  CAPTAIN_TRAITS,
  CRISIS_AFTERMATH_EVENTS,
  CRISIS_EVENTS,
  CURRENT_SAVE_VERSION,
  DIFFICULTY_PRESETS,
  DIPLOMACY_ACTIONS,
  DIPLOMATIC_PROMISES,
  FACTIONS,
  FIELD_ORDERS,
  MAP_HEIGHT,
  MAP_LENSES,
  MAP_WIDTH,
  OBJECTIVES,
  SCENARIOS,
  STARTING_RESOURCES,
  SUN_EDICTS,
  TERRAIN,
  UNIT_TYPES,
  WAR_AIMS,
  WAR_ARTS
} from './content.js';
import { hasLaurel, normalizeLaurels, offerLaurel } from './laurels.js';
import { generateWorld, idx, inBounds, makeRng, manhattan, neighbors4, xy } from './map.js';
import { hasTrial, parseTrialIds } from './trials.js';

const LIVING_DIPLOMACY_FACTIONS = ['dawn', 'veyr', 'mire'];
const DIPLOMACY_MEMORY_MAX = 12;
const DEFAULT_MARCH = { firstTurn: 12, interval: 9, size: 3, growth: 1, cap: 8, menacePerTurn: 1 };
const CHALLENGE_SEASON_ID = 'frontier-rotation';
const CHALLENGE_SEASON_NAME = 'Frontier Rotation';

const CRISIS_OUTCOME_PREVIEWS = {
  refugeeCaravan: {
    shelter: 'Population, morale, and influence rise, but food and gold stores fall.',
    escort: 'Discovered living factions gain trust, and Olundar gains influence.',
    levy: 'A refugee spear guard joins near the capital, but morale is strained.'
  },
  famineStores: {
    ration: 'Food stores recover quickly, but morale falls.',
    buyGrain: 'Food and morale recover without population loss.',
    frontierForage: 'Food improves and a scout musters to watch the frontier.'
  },
  cityRaid: {
    nightWatch: 'Olundar holdings gain extra durability before the next assault.',
    evacuate: 'Food and morale improve, but population falls.',
    counterRaid: 'A spear guard musters near the capital and influence rises.'
  },
  emergencyCouncil: {
    coalitionEnvoys: 'Discovered living factions gain trust, and morale rises.',
    warLevy: 'A legionary musters near the capital, but home pressure costs morale.',
    fortifyGates: 'Cities, outposts, towers, and walls gain extra durability.'
  }
};

export function createGame(seed = `Olundar-${new Date().getFullYear()}`, options = {}) {
  const campaign = normalizeCampaignConfig(seed, options);
  const state = {
    version: CURRENT_SAVE_VERSION,
    seed: campaign.seed,
    campaign: {
      seed: campaign.seed,
      scenarioId: campaign.scenario.id,
      scenarioName: campaign.scenario.name,
      victoryConditions: scenarioVictoryConditions(campaign.scenario),
      difficultyId: campaign.difficulty.id,
      difficultyName: campaign.difficulty.name,
      difficultyText: campaign.difficulty.text,
      deadwalkerMarch: campaign.scenario.deadwalkerMarch || null,
      challenge: campaign.challenge ? clone(campaign.challenge) : null
    },
    turn: 1,
    status: 'playing',
    winner: null,
    map: generateWorld(campaign.seed),
    nextNumericId: 1,
    factions: createFactions(),
    units: [],
    buildings: [],
    visible: Array(MAP_WIDTH * MAP_HEIGHT).fill(false),
    revealed: Array(MAP_WIDTH * MAP_HEIGHT).fill(false),
    selectedUnitId: null,
    selectedBuildingId: null,
    mode: { type: 'select' },
    flags: {
      bossSlain: false,
      portalDestroyed: false,
      firstDeadwalkerSeen: false,
      firstAllySeen: false,
      deadStrongholdsDestroyed: 0,
      warAimNotices: {},
      factionPromises: {},
      promiseDemands: {}
    },
    edicts: { lastIssuedTurn: 0, active: null },
    deadwalker: createDeadwalkerCampaignState(campaign.difficulty, campaign.scenario.deadwalkerMarch),
    diplomacyLog: [],
    diplomacyMemory: createDiplomacyMemoryState(),
    crises: {
      resolved: {},
      history: [],
      aftermath: { queue: [], resolved: {} },
      missions: []
    },
    objectives: campaignObjectives(campaign.scenario),
    messages: []
  };
  if (campaign.trials.length) state.trials = campaign.trials;
  normalizeLaurels(state);

  placeInitialWorld(state);
  applyCampaignSetup(state, campaign);
  updateVisibility(state);
  addMessage(state, `${campaign.scenario.name} begins on ${campaign.difficulty.name}. Explore, arm the legions, and find the Deadwalker portal.`);
  return state;
}

function normalizeCampaignConfig(seedOrConfig, options = {}) {
  const raw = typeof seedOrConfig === 'object' && seedOrConfig !== null ? { ...seedOrConfig } : { seed: seedOrConfig, ...options };
  const baseScenario = SCENARIOS[raw.scenarioId] || SCENARIOS.founding;
  const challenge = baseScenario.challenge ? getWeeklyChallenge(raw.challengeDate || raw.challenge?.generatedForDate) : null;
  const difficultyId = challenge ? baseScenario.difficultyId : (raw.difficultyId || baseScenario.difficultyId);
  const difficulty = DIFFICULTY_PRESETS[difficultyId] || DIFFICULTY_PRESETS.standard;
  const seed = challenge?.seed || raw.seed || baseScenario.seed || `Olundar-${new Date().getFullYear()}`;
  const scenario = baseScenario.procedural ? createProceduralScenario(seed, baseScenario, difficulty) : baseScenario;
  const trials = parseTrialIds(raw.trials);
  return {
    seed,
    scenario,
    difficulty,
    challenge,
    trials
  };
}

export function getWeeklyChallenge(dateInput = new Date()) {
  const week = isoWeekInfo(dateInput);
  const seed = `Olundar-Weekly-${week.weekId}`;
  return {
    id: `weekly-${week.weekId}`,
    seasonId: CHALLENGE_SEASON_ID,
    seasonName: CHALLENGE_SEASON_NAME,
    weekId: week.weekId,
    weekYear: week.weekYear,
    weekNumber: week.weekNumber,
    startsAt: week.startsAt,
    endsAt: week.endsAt,
    generatedForDate: week.generatedForDate,
    scenarioId: 'weeklyChallenge',
    difficultyId: SCENARIOS.weeklyChallenge?.difficultyId || 'legion',
    seed
  };
}

function isoWeekInfo(dateInput) {
  const input = new Date(dateInput || Date.now());
  const validInput = Number.isNaN(input.getTime()) ? new Date() : input;
  const dayDate = new Date(Date.UTC(validInput.getUTCFullYear(), validInput.getUTCMonth(), validInput.getUTCDate()));
  const isoDay = dayDate.getUTCDay() || 7;
  const thursday = new Date(dayDate);
  thursday.setUTCDate(dayDate.getUTCDate() + 4 - isoDay);
  const weekYear = thursday.getUTCFullYear();
  const yearStart = new Date(Date.UTC(weekYear, 0, 1));
  const weekNumber = Math.ceil((((thursday - yearStart) / 86400000) + 1) / 7);
  const starts = new Date(thursday);
  starts.setUTCDate(thursday.getUTCDate() - ((thursday.getUTCDay() || 7) - 1));
  const ends = new Date(starts);
  ends.setUTCDate(starts.getUTCDate() + 7);
  const paddedWeek = String(weekNumber).padStart(2, '0');
  return {
    weekYear,
    weekNumber,
    weekId: `${weekYear}-W${paddedWeek}`,
    startsAt: starts.toISOString().slice(0, 10),
    endsAt: ends.toISOString().slice(0, 10),
    generatedForDate: validInput.toISOString()
  };
}

function createProceduralScenario(seed, baseScenario, difficulty) {
  const rng = makeRng(`${seed}-procedural-frontier`);
  const scarcity = pickSeeded(PROCEDURAL_SCARCITY_PROFILES, rng);
  const layout = pickSeeded(PROCEDURAL_LAYOUTS, rng);
  const deadFront = pickSeeded(PROCEDURAL_DEAD_FRONTS, rng);
  const boon = pickSeeded(PROCEDURAL_STARTING_BOONS, rng);
  const marchBase = marchConfigFromDifficulty(difficulty);
  const deadwalkerMarch = {
    firstTurn: clampInt(marchBase.firstTurn + deadFront.march.firstTurn, 6, 16),
    interval: clampInt(marchBase.interval + deadFront.march.interval, 5, 12),
    size: clampInt(marchBase.size + deadFront.march.size, 2, 7),
    growth: clampInt(marchBase.growth + deadFront.march.growth, 1, 3),
    cap: clampInt(marchBase.cap + deadFront.march.cap, 5, 11)
  };
  const relocations = [...layout.relocations, deadFront.relocation].map((item) => ({ ...item }));
  const terrainPatches = [
    ...layout.relocations.flatMap((item) => proceduralRoutePatches(7, 16, item.x, item.y)),
    ...layout.relocations.flatMap((item) => proceduralSettlementPatches(item)),
    ...proceduralDeadFrontPatches(deadFront.relocation),
    ...proceduralScarcityPatches(scarcity, rng)
  ];
  const victoryConditions = [
    {
      id: 'proceduralPacts',
      type: 'holdPacts',
      target: layout.pactTarget,
      label: `Bind ${layout.pactTarget} frontier pact${layout.pactTarget === 1 ? '' : 's'}`,
      text: `The ${layout.label.toLowerCase()} layout rewards coalition work before the portal siege.`
    },
    {
      id: 'proceduralDeadworks',
      type: 'destroyDeadworks',
      target: deadFront.deadworkTarget,
      label: `Crack ${deadFront.deadworkTarget} ${deadFront.label.toLowerCase()} deadwork${deadFront.deadworkTarget === 1 ? '' : 's'}`,
      text: 'Break enough Deadwalker infrastructure to make the final push distinct from the last campaign.'
    },
    {
      id: 'proceduralPortal',
      type: 'portal',
      label: 'End the seeded frontier war',
      text: 'Kill Vorgath and destroy the Bone Portal in this generated campaign.'
    }
  ];

  return {
    ...baseScenario,
    id: baseScenario.id,
    name: `${baseScenario.name}: ${scarcity.label}`,
    seed,
    difficultyId: baseScenario.difficultyId,
    text: `${scarcity.text} ${layout.text} ${deadFront.text}`,
    procedural: true,
    generated: {
      scarcity: scarcity.id,
      layout: layout.id,
      deadFront: deadFront.id,
      boon: boon.id
    },
    resourceDelta: { ...scarcity.resourceDelta },
    terrainPatches,
    relocations,
    buildings: (boon.buildings || []).map((item) => ({ ...item })),
    units: (boon.units || []).map((item) => ({ ...item })),
    deadwalkerMarch,
    victoryConditions
  };
}

function pickSeeded(items, rng) {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
}

function proceduralSettlementPatches(relocation) {
  const patches = [];
  for (let y = relocation.y - 2; y <= relocation.y + 2; y += 1) {
    for (let x = relocation.x - 2; x <= relocation.x + 2; x += 1) {
      if (!inBounds(x, y) || manhattan(x, y, relocation.x, relocation.y) > 2) continue;
      patches.push({ x, y, terrain: relocation.terrain, baseTerrain: relocation.terrain, road: manhattan(x, y, relocation.x, relocation.y) <= 1 });
    }
  }
  return patches;
}

function proceduralRoutePatches(x0, y0, x1, y1) {
  const patches = [];
  let x = x0;
  let y = y0;
  while (x !== x1 || y !== y1) {
    patches.push({ x, y, terrain: 'plains', baseTerrain: 'plains', road: true });
    if (x !== x1) x += Math.sign(x1 - x);
    if (y !== y1 && (Math.abs(y1 - y) > Math.abs(x1 - x) || x === x1)) y += Math.sign(y1 - y);
  }
  patches.push({ x: x1, y: y1, terrain: 'plains', baseTerrain: 'plains', road: true });
  return patches;
}

function proceduralDeadFrontPatches(relocation) {
  const patches = [];
  for (let y = relocation.y - 4; y <= relocation.y + 4; y += 1) {
    for (let x = relocation.x - 4; x <= relocation.x + 4; x += 1) {
      if (!inBounds(x, y)) continue;
      const distance = manhattan(x, y, relocation.x, relocation.y);
      if (distance > 4) continue;
      patches.push({
        x,
        y,
        terrain: distance <= 2 ? 'blight' : 'ruins',
        baseTerrain: 'plains',
        blight: Math.max(2, 6 - distance)
      });
    }
  }
  return patches;
}

function proceduralScarcityPatches(scarcity, rng) {
  if (!scarcity.patchTerrain) return [];
  const patches = [];
  const count = scarcity.patchCount || 4;
  for (let i = 0; i < count; i += 1) {
    const x = clampInt(9 + Math.floor(rng() * 10), 3, MAP_WIDTH - 4);
    const y = clampInt(12 + Math.floor(rng() * 10), 3, MAP_HEIGHT - 4);
    patches.push({ x, y, terrain: scarcity.patchTerrain, baseTerrain: scarcity.patchTerrain });
  }
  return patches;
}

function clampInt(value, min, max) {
  return Math.max(min, Math.min(max, Math.round(value)));
}

const PROCEDURAL_SCARCITY_PROFILES = [
  {
    id: 'iron-starved',
    label: 'Iron-Starved Road War',
    text: 'Iron is scarce, so roads, pacts, and careful infantry preservation matter before siege weapons arrive.',
    resourceDelta: { iron: -12, wood: 12, influence: 1 },
    patchTerrain: 'hills',
    patchCount: 3
  },
  {
    id: 'hungry-frontier',
    label: 'Hungry Frontier',
    text: 'Food starts tight but nearby marshland can stabilize the first ten turns if scouts secure it.',
    resourceDelta: { food: -18, wood: 8, gold: 8 },
    patchTerrain: 'marsh',
    patchCount: 5
  },
  {
    id: 'gold-poor-legion',
    label: 'Gold-Poor Legion',
    text: 'Gold is scarce, but extra iron and stone push the campaign toward a disciplined military opening.',
    resourceDelta: { gold: -18, iron: 12, stone: 10 },
    patchTerrain: 'ruins',
    patchCount: 4
  },
  {
    id: 'woodline-pact',
    label: 'Woodline Pact Race',
    text: 'Wood and influence are strong, inviting fast towers, roads, and early diplomacy before the dead cadence accelerates.',
    resourceDelta: { wood: 18, influence: 2, food: -8, iron: -6 },
    patchTerrain: 'forest',
    patchCount: 5
  }
];

const PROCEDURAL_LAYOUTS = [
  {
    id: 'northwest-bulwark',
    label: 'Northwest Bulwark',
    text: 'Dawnward stands closer to Olundar while Mireclan drifts deeper into the southern marsh.',
    pactTarget: 2,
    relocations: [
      { faction: 'dawn', x: 12, y: 7, terrain: 'hills' },
      { faction: 'veyr', x: 27, y: 18, terrain: 'plains' },
      { faction: 'mire', x: 34, y: 25, terrain: 'marsh' }
    ]
  },
  {
    id: 'split-market-road',
    label: 'Split Market Road',
    text: 'Veyr controls the central route, making trade tempting but politically exposed.',
    pactTarget: 1,
    relocations: [
      { faction: 'dawn', x: 17, y: 6, terrain: 'hills' },
      { faction: 'veyr', x: 23, y: 17, terrain: 'plains' },
      { faction: 'mire', x: 35, y: 22, terrain: 'marsh' }
    ]
  },
  {
    id: 'marsh-ring',
    label: 'Marsh Ring',
    text: 'The living factions spread into a damp southern arc, making scouts and roads unusually valuable.',
    pactTarget: 2,
    relocations: [
      { faction: 'dawn', x: 15, y: 8, terrain: 'hills' },
      { faction: 'veyr', x: 29, y: 23, terrain: 'plains' },
      { faction: 'mire', x: 31, y: 20, terrain: 'marsh' }
    ]
  }
];

const PROCEDURAL_DEAD_FRONTS = [
  {
    id: 'far-hollow',
    label: 'Far Hollow',
    text: 'The Bone Portal is distant but sends heavier columns once the first march forms.',
    relocation: { faction: 'dead', x: 38, y: 8, terrain: 'blight' },
    march: { firstTurn: 2, interval: 1, size: 1, growth: 1, cap: 1 },
    deadworkTarget: 2
  },
  {
    id: 'close-bone-road',
    label: 'Close Bone Road',
    text: 'The Deadwalker front starts closer, with a faster but smaller opening cadence.',
    relocation: { faction: 'dead', x: 32, y: 12, terrain: 'blight' },
    march: { firstTurn: -2, interval: -1, size: 0, growth: 0, cap: 0 },
    deadworkTarget: 3
  },
  {
    id: 'southern-gravefront',
    label: 'Southern Gravefront',
    text: 'The portal pressure bends south, changing which roads and allies matter most.',
    relocation: { faction: 'dead', x: 34, y: 18, terrain: 'blight' },
    march: { firstTurn: 0, interval: -1, size: 1, growth: 0, cap: 1 },
    deadworkTarget: 2
  }
];

const PROCEDURAL_STARTING_BOONS = [
  { id: 'extra-scout', units: [{ type: 'scout', faction: 'olundar', x: 6, y: 16, name: 'Seeded Frontier Scout' }] },
  { id: 'rally-cache', buildings: [{ type: 'rallyBanner', faction: 'olundar', x: 10, y: 16, name: 'Seeded Rally Banner', complete: true }] },
  { id: 'road-engineers', buildings: [{ type: 'road', faction: 'olundar', x: 9, y: 16, name: 'Seeded Road Spur', complete: true }] },
  { id: 'siege-note', units: [{ type: 'engineer', faction: 'olundar', x: 9, y: 18, name: 'Seeded Survey Engineer' }] }
];

function normalizeCampaignState(state) {
  if (!state.laurels) normalizeLaurels(state);
  const normalizedTrials = parseTrialIds(state.trials);
  if (normalizedTrials.length) state.trials = normalizedTrials;
  else if ('trials' in state) delete state.trials;
  if (!Array.isArray(state.diplomacyLog)) state.diplomacyLog = [];
  normalizeDiplomacyMemory(state);
  if (!state.flags) state.flags = {};
  if (!state.flags.warAimNotices) state.flags.warAimNotices = {};
  if (!state.flags.factionPromises) state.flags.factionPromises = {};
  if (!state.flags.promiseDemands) state.flags.promiseDemands = {};
  if (!state.flags.tributeExchanges || typeof state.flags.tributeExchanges !== 'object') state.flags.tributeExchanges = {};
  if (!state.edicts) state.edicts = { lastIssuedTurn: 0, active: null };
  if (!Number.isInteger(state.edicts.lastIssuedTurn)) state.edicts.lastIssuedTurn = 0;
  if (!state.crises) state.crises = { resolved: {}, history: [] };
  if (!state.crises.resolved) state.crises.resolved = {};
  if (!Array.isArray(state.crises.history)) state.crises.history = [];
  if (!state.crises.aftermath) state.crises.aftermath = { queue: [], resolved: {} };
  if (!Array.isArray(state.crises.aftermath.queue)) state.crises.aftermath.queue = [];
  if (!state.crises.aftermath.resolved) state.crises.aftermath.resolved = {};
  if (!Array.isArray(state.crises.missions)) state.crises.missions = [];
  if (!state.factions?.olundar?.fieldOrders) {
    if (state.factions?.olundar) state.factions.olundar.fieldOrders = {};
  }
  if (state.campaign?.scenarioId && state.campaign?.difficultyId) {
    const baseScenario = SCENARIOS[state.campaign.scenarioId] || SCENARIOS.founding;
    const difficulty = DIFFICULTY_PRESETS[state.campaign.difficultyId] || DIFFICULTY_PRESETS.standard;
    const scenario = baseScenario.procedural ? createProceduralScenario(state.campaign.seed || state.seed || baseScenario.seed, baseScenario, difficulty) : baseScenario;
    state.campaign.scenarioName = scenario.name;
    state.campaign.victoryConditions = scenarioVictoryConditions(scenario);
    state.campaign.deadwalkerMarch = scenario.deadwalkerMarch || null;
    state.campaign.challenge = baseScenario.challenge
      ? normalizeChallengeMetadata(state.campaign.challenge, state.campaign.seed || state.seed)
      : null;
    state.objectives = campaignObjectives(scenario);
    normalizeDeadwalkerCampaign(state);
    return;
  }
  const fallback = normalizeCampaignConfig(state.seed || 'Olundar-Legacy');
  state.campaign = {
    seed: state.seed || fallback.seed,
    scenarioId: fallback.scenario.id,
    scenarioName: fallback.scenario.name,
    victoryConditions: scenarioVictoryConditions(fallback.scenario),
    difficultyId: fallback.difficulty.id,
    difficultyName: fallback.difficulty.name,
    difficultyText: fallback.difficulty.text,
    deadwalkerMarch: fallback.scenario.deadwalkerMarch || null,
    challenge: fallback.challenge ? clone(fallback.challenge) : null
  };
  state.objectives = campaignObjectives(fallback.scenario);
  normalizeDeadwalkerCampaign(state);
}

function normalizeChallengeMetadata(raw, fallbackSeed) {
  if (!raw || typeof raw !== 'object') {
    const weekId = String(fallbackSeed || '').match(/(\d{4}-W\d{2})/)?.[1];
    if (!weekId) return null;
    return {
      id: `weekly-${weekId}`,
      seasonId: CHALLENGE_SEASON_ID,
      seasonName: CHALLENGE_SEASON_NAME,
      weekId,
      seed: fallbackSeed,
      scenarioId: 'weeklyChallenge',
      difficultyId: SCENARIOS.weeklyChallenge?.difficultyId || 'legion'
    };
  }
  const weekId = raw.weekId || String(fallbackSeed || raw.seed || '').match(/(\d{4}-W\d{2})/)?.[1] || getWeeklyChallenge(raw.generatedForDate || new Date()).weekId;
  return {
    id: raw.id || `weekly-${weekId}`,
    seasonId: raw.seasonId || CHALLENGE_SEASON_ID,
    seasonName: raw.seasonName || CHALLENGE_SEASON_NAME,
    weekId,
    weekYear: Number(raw.weekYear) || Number(weekId.slice(0, 4)),
    weekNumber: Number(raw.weekNumber) || Number(weekId.slice(6)),
    startsAt: raw.startsAt || '',
    endsAt: raw.endsAt || '',
    generatedForDate: raw.generatedForDate || '',
    scenarioId: 'weeklyChallenge',
    difficultyId: raw.difficultyId || SCENARIOS.weeklyChallenge?.difficultyId || 'legion',
    seed: raw.seed || fallbackSeed
  };
}

function scenarioVictoryConditions(scenario) {
  return Array.isArray(scenario?.victoryConditions) ? clone(scenario.victoryConditions) : [];
}

function campaignObjectives(scenario) {
  const scenarioObjectives = scenarioVictoryConditions(scenario).map((condition) => condition.label);
  return [...OBJECTIVES, ...scenarioObjectives];
}

function createDiplomacyMemoryState() {
  return Object.fromEntries(LIVING_DIPLOMACY_FACTIONS.map((id) => [id, { promises: 0, grievances: 0, records: [], fulfilledOrders: {} }]));
}

function marchConfigFromDifficulty(difficulty) {
  return { ...DEFAULT_MARCH, ...(difficulty?.march || {}) };
}

function createDeadwalkerCampaignState(difficulty, scenarioMarch = null) {
  const march = { ...marchConfigFromDifficulty(difficulty), ...(scenarioMarch || {}) };
  return {
    menace: 0,
    marchesSent: 0,
    nextMarchTurn: march.firstTurn,
    lastMarchTurn: 0,
    lastMarchSize: 0,
    raidsRisen: 0,
    raid: null,
    waveSeq: 0,
    waves: []
  };
}

function marchConfigFor(state) {
  return { ...marchConfigFromDifficulty(DIFFICULTY_PRESETS[state.campaign?.difficultyId]), ...(state.campaign?.deadwalkerMarch || {}) };
}

function normalizeDeadwalkerCampaign(state) {
  const config = marchConfigFor(state);
  const raw = state.deadwalker && typeof state.deadwalker === 'object' ? state.deadwalker : {};
  state.deadwalker = {
    menace: Math.max(0, Number(raw.menace) || 0),
    marchesSent: Math.max(0, Number(raw.marchesSent) || 0),
    nextMarchTurn: Number.isFinite(raw.nextMarchTurn) ? raw.nextMarchTurn : config.firstTurn,
    lastMarchTurn: Math.max(0, Number(raw.lastMarchTurn) || 0),
    lastMarchSize: Math.max(0, Number(raw.lastMarchSize) || 0),
    raidsRisen: Math.max(0, Number(raw.raidsRisen) || 0),
    raid: normalizeBarrowRaid(raw.raid),
    broken: Boolean(raw.broken),
    ...(raw.broken && Number.isInteger(raw.lastMarch?.next) ? { lastMarch: { turn: Math.max(0, Number(raw.lastMarch.turn) || 0), next: raw.lastMarch.next, sent: Math.max(0, Math.floor(Number(raw.lastMarch.sent) || 0)) } } : {}),
    waveSeq: Math.max(0, Number(raw.waveSeq) || 0),
    waves: Array.isArray(raw.waves)
      ? raw.waves
        .filter((wave) => wave && [wave.id, wave.x, wave.y, wave.turn].every(Number.isInteger) && inBounds(wave.x, wave.y))
        .map((wave) => ({ id: wave.id, x: wave.x, y: wave.y, turn: wave.turn, surged: Boolean(wave.surged), targetName: typeof wave.targetName === 'string' ? wave.targetName : null }))
        .slice(-4)
      : []
  };
}

function normalizeBarrowRaid(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const turn = Number(raw.turn);
  const x = Number(raw.x);
  const y = Number(raw.y);
  if (![turn, x, y].every(Number.isInteger) || !inBounds(x, y)) return null;
  return { turn, x, y, size: Math.max(1, Math.min(16, Math.floor(Number(raw.size) || 2))), ...(raw.late ? { late: true } : {}) };
}

function normalizeDiplomacyMemory(state) {
  if (!state.diplomacyMemory || typeof state.diplomacyMemory !== 'object') state.diplomacyMemory = {};
  for (const id of LIVING_DIPLOMACY_FACTIONS) {
    const memory = state.diplomacyMemory[id] || {};
    state.diplomacyMemory[id] = {
      promises: Math.max(0, Math.min(DIPLOMACY_MEMORY_MAX, Number(memory.promises) || 0)),
      grievances: Math.max(0, Math.min(DIPLOMACY_MEMORY_MAX, Number(memory.grievances) || 0)),
      records: Array.isArray(memory.records) ? memory.records.slice(0, 8) : [],
      fulfilledOrders: memory.fulfilledOrders && typeof memory.fulfilledOrders === 'object' ? memory.fulfilledOrders : {}
    };
  }
}

function applyCampaignSetup(state, campaign) {
  gainResources(state.factions.olundar.resources, campaign.difficulty.resourceDelta || {});
  gainResources(state.factions.olundar.resources, campaign.scenario.resourceDelta || {});
  for (const key of Object.keys(state.factions.olundar.resources)) {
    state.factions.olundar.resources[key] = Math.max(0, state.factions.olundar.resources[key] || 0);
  }
  state.factions.olundar.resources.morale = Math.max(1, Math.min(12, state.factions.olundar.resources.morale || 1));
  applyScenarioRelocations(state, campaign.scenario.relocations || []);
  for (const patch of campaign.scenario.terrainPatches || []) applyScenarioTerrainPatch(state, patch);
  for (const building of campaign.scenario.buildings || []) {
    addBuilding(state, building.type, building.faction || 'olundar', building.x, building.y, {
      name: building.name,
      complete: building.complete !== false,
      turnsLeft: building.turnsLeft,
      upgraded: building.upgraded,
      hp: building.hp
    });
  }
  for (const unit of campaign.scenario.units || []) addUnit(state, unit.type, unit.faction || 'olundar', unit.x, unit.y, { name: unit.name });
}

function applyScenarioRelocations(state, relocations) {
  for (const relocation of relocations) {
    if (!relocation?.faction || !inBounds(relocation.x, relocation.y)) continue;
    const anchor = state.buildings.find((building) => building.faction === relocation.faction && building.type === 'city')
      || state.buildings.find((building) => building.faction === relocation.faction)
      || state.units.find((unit) => unit.faction === relocation.faction);
    if (!anchor) continue;
    const dx = relocation.x - anchor.x;
    const dy = relocation.y - anchor.y;
    for (const entity of [...state.buildings, ...state.units].filter((item) => item.faction === relocation.faction)) {
      const nextX = clampInt(entity.x + dx, 1, MAP_WIDTH - 2);
      const nextY = clampInt(entity.y + dy, 1, MAP_HEIGHT - 2);
      if (entity.type === 'road') state.map.tiles[idx(entity.x, entity.y)].road = false;
      entity.x = nextX;
      entity.y = nextY;
      if (entity.type === 'road') state.map.tiles[idx(entity.x, entity.y)].road = true;
    }
  }
}

function applyScenarioTerrainPatch(state, patch) {
  if (!patch || !inBounds(patch.x, patch.y) || !TERRAIN[patch.terrain]) return;
  const tile = tileAt(state, patch.x, patch.y);
  tile.terrain = patch.terrain;
  tile.baseTerrain = patch.baseTerrain && TERRAIN[patch.baseTerrain] ? patch.baseTerrain : patch.terrain;
  if (Number.isFinite(patch.blight)) tile.blight = Math.max(0, patch.blight);
  if (typeof patch.road === 'boolean') tile.road = patch.road;
  if (typeof patch.rumor === 'string') tile.rumor = patch.rumor;
}

function createFactions() {
  return {
    olundar: {
      ...clone(FACTIONS.olundar),
      resources: { ...STARTING_RESOURCES },
      population: 48,
      housing: 60,
      relations: { dawn: 25, veyr: -5, mire: 5, dead: -100 },
      discovered: true,
      pacts: {},
      trades: {},
      atWar: { dead: true },
      fieldOrders: {}
    },
    dawn: {
      ...clone(FACTIONS.dawn),
      resources: { food: 60, wood: 45, stone: 60, iron: 35, gold: 35, influence: 2, morale: 8, dread: 0 },
      population: 34,
      relations: { olundar: 25, veyr: 0, mire: 8, dead: -100 },
      discovered: false,
      pacts: {}, trades: {}, atWar: { dead: true }
    },
    veyr: {
      ...clone(FACTIONS.veyr),
      resources: { food: 50, wood: 35, stone: 30, iron: 35, gold: 100, influence: 3, morale: 6, dread: 0 },
      population: 42,
      relations: { olundar: -5, dawn: 0, mire: -8, dead: -80 },
      discovered: false,
      pacts: {}, trades: {}, atWar: { dead: true }
    },
    mire: {
      ...clone(FACTIONS.mire),
      resources: { food: 55, wood: 65, stone: 15, iron: 15, gold: 28, influence: 1, morale: 7, dread: 0 },
      population: 30,
      relations: { olundar: 5, dawn: 8, veyr: -8, dead: -100 },
      discovered: false,
      pacts: {}, trades: {}, atWar: { dead: true }
    },
    dead: {
      ...clone(FACTIONS.dead),
      resources: { food: 0, wood: 0, stone: 0, iron: 0, gold: 0, influence: 0, morale: 0, dread: 15 },
      population: 0,
      relations: { olundar: -100, dawn: -100, veyr: -80, mire: -100 },
      discovered: false,
      pacts: {}, trades: {}, atWar: { olundar: true, dawn: true, veyr: true, mire: true }
    }
  };
}

function placeInitialWorld(state) {
  const b = (type, faction, x, y, extra = {}) => addBuilding(state, type, faction, x, y, { complete: true, ...extra });
  const u = (type, faction, x, y, extra = {}) => addUnit(state, type, faction, x, y, extra);

  b('city', 'olundar', 7, 16, { name: 'Olundar Prime' });
  b('farm', 'olundar', 6, 17);
  b('lumberCamp', 'olundar', 10, 17);
  b('barracks', 'olundar', 8, 15);
  b('watchtower', 'olundar', 5, 15);
  u('scout', 'olundar', 7, 14);
  u('legionary', 'olundar', 8, 16);
  u('archer', 'olundar', 6, 15);
  u('engineer', 'olundar', 8, 18);
  u('engineer', 'olundar', 6, 18);
  u('spearGuard', 'olundar', 9, 15);

  b('city', 'dawn', 14, 5, { name: 'Aureate Hill' });
  b('watchtower', 'dawn', 13, 6);
  b('barracks', 'dawn', 15, 5);
  u('spearGuard', 'dawn', 14, 6);
  u('archer', 'dawn', 15, 6);

  b('city', 'veyr', 28, 20, { name: 'Veyr Market-Crown' });
  b('stable', 'veyr', 29, 20);
  b('mine', 'veyr', 27, 19);
  u('cavalry', 'veyr', 28, 19);
  u('legionary', 'veyr', 29, 21);

  b('city', 'mire', 35, 24, { name: 'Greenmire Hold' });
  b('outpost', 'mire', 34, 23);
  u('scout', 'mire', 35, 23);
  u('archer', 'mire', 36, 24);

  b('portal', 'dead', 38, 7, { name: 'The Hollow Crown Gate' });
  b('bonePit', 'dead', 36, 7);
  b('graveForge', 'dead', 39, 9);
  u('lichBoss', 'dead', 38, 6, { name: 'Vorgath the Hollow Crown' });
  u('boneThrall', 'dead', 36, 8);
  u('boneThrall', 'dead', 37, 7);
  u('corpseArcher', 'dead', 39, 8);
  u('graveKnight', 'dead', 37, 9);
}

export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function addUnit(state, type, faction, x, y, extra = {}) {
  const def = UNIT_TYPES[type];
  if (!def) throw new Error(`Unknown unit type: ${type}`);
  const unit = {
    id: nextId(state, 'u'),
    type,
    faction,
    name: extra.name || def.name,
    x,
    y,
    hp: extra.hp ?? def.hp,
    maxHp: def.hp,
    xp: extra.xp ?? 0,
    hasActed: false,
    fortified: 0,
    stance: extra.stance || 'ready'
  };
  state.units.push(unit);
  return unit;
}

export function addBuilding(state, type, faction, x, y, extra = {}) {
  const def = BUILDING_TYPES[type];
  if (!def) throw new Error(`Unknown building type: ${type}`);
  const building = {
    id: nextId(state, 'b'),
    type,
    faction,
    name: extra.name || def.name,
    x,
    y,
    hp: extra.hp ?? def.hp,
    maxHp: def.hp,
    turnsLeft: extra.complete === true ? 0 : (extra.turnsLeft ?? def.buildTurns),
    queue: extra.queue || [],
    upgraded: extra.upgraded || 0
  };
  state.buildings.push(building);
  if (type === 'road') state.map.tiles[idx(x, y)].road = true;
  return building;
}

function nextId(state, prefix) {
  const id = `${prefix}${state.nextNumericId}`;
  state.nextNumericId += 1;
  return id;
}

export function addMessage(state, text, tone = 'info') {
  state.messages.unshift({ turn: state.turn, text, tone });
  state.messages = state.messages.slice(0, 80);
}

export function olundarCompany(state) {
  return state.units
    .filter((unit) => unit.faction === 'olundar')
    .sort((a, b) => unitCommandPriority(a) - unitCommandPriority(b) || a.y - b.y || a.x - b.x);
}

export function companySeat(state, unit) {
  if (!unit || unit.faction !== 'olundar') return 0;
  const index = olundarCompany(state).findIndex((item) => item.id === unit.id);
  return index >= 0 && index < 9 ? index + 1 : 0;
}

export function comingCompanySeats(state) {
  const phantoms = [];
  for (const building of state.buildings) {
    if (building.faction !== 'olundar' || building.turnsLeft > 0 || !building.queue?.length) continue;
    const entry = building.queue[0];
    if (!UNIT_TYPES[entry.unitType]) continue;
    const ground = findSpawnNear(state, building.x, building.y, building.faction);
    phantoms.push({
      id: `coming:${building.id}`,
      buildingId: building.id,
      type: entry.unitType,
      faction: 'olundar',
      x: ground?.x ?? building.x,
      y: ground?.y ?? building.y
    });
  }
  const company = [...olundarCompany(state), ...phantoms].sort((a, b) => (
    unitCommandPriority(a) - unitCommandPriority(b) || a.y - b.y || a.x - b.x || String(a.id).localeCompare(String(b.id))
  ));
  const seats = new Map();
  company.forEach((unit, index) => {
    if (unit.buildingId) seats.set(unit.buildingId, index + 1);
  });
  return seats;
}

export function getReadyOlundarUnits(state) {
  return olundarCompany(state).filter((unit) => !unit.hasActed && !unit.order);
}

export function nextReadyOlundarUnit(state, currentId) {
  const ready = getReadyOlundarUnits(state);
  if (!ready.length) return null;
  const company = state.units
    .filter((unit) => unit.faction === 'olundar')
    .sort((a, b) => unitCommandPriority(a) - unitCommandPriority(b) || a.y - b.y || a.x - b.x);
  const start = company.findIndex((unit) => unit.id === currentId);
  const origin = start < 0 ? 0 : start;
  for (let step = 1; step <= company.length; step += 1) {
    const candidate = company[(origin + step) % company.length];
    if (ready.some((unit) => unit.id === candidate.id)) return candidate;
  }
  return ready[0];
}

function unitCommandPriority(unit) {
  const def = getUnitDef(unit);
  if (def.tags.includes('recon')) return 1;
  if (def.tags.includes('builder')) return 2;
  if (def.tags.includes('siege')) return 3;
  if (def.tags.includes('ranged')) return 4;
  return 5;
}

export function getObjectiveProgress(state) {
  normalizeCampaignState(state);
  const discoveredLiving = Object.values(state.factions).filter((faction) => !faction.player && faction.id !== 'dead' && faction.discovered).length;
  const revealedPortal = state.buildings.some((building) => building.type === 'portal' && state.revealed[building.y * MAP_WIDTH + building.x]);
  const economyPieces = [
    hasOperationalBuilding(state, 'farm'),
    hasOperationalBuilding(state, 'lumberCamp'),
    hasOperationalBuilding(state, 'mine'),
    hasOperationalBuilding(state, 'barracks'),
    hasOperationalBuilding(state, 'archeryYard') || state.units.filter((unit) => unit.faction === 'olundar' && unit.type === 'archer').length >= 2
  ];
  const baseProgress = [
    {
      done: revealedPortal,
      detail: revealedPortal ? 'Portal revealed' : `${Math.round(revealedPercent(state))}% of the world mapped`
    },
    {
      done: economyPieces.every(Boolean),
      detail: `${economyPieces.filter(Boolean).length}/${economyPieces.length} war-economy pillars ready`
    },
    {
      done: discoveredLiving >= 2,
      detail: `${discoveredLiving}/3 living civilizations contacted`
    },
    {
      done: state.flags.bossSlain,
      detail: state.flags.bossSlain ? 'Vorgath is dead' : 'Boss still commands the portal'
    },
    {
      done: state.flags.portalDestroyed,
      detail: state.flags.portalDestroyed ? 'Portal destroyed' : 'Portal still active'
    }
  ];
  return [...baseProgress, ...scenarioVictoryProgress(state, discoveredLiving)];
}

function scenarioVictoryProgress(state, discoveredLiving) {
  return (state.campaign?.victoryConditions || []).map((condition) => scenarioConditionProgress(state, condition, discoveredLiving));
}

function scenarioConditionProgress(state, condition, discoveredLiving) {
  const target = Number(condition.target) || 1;
  if (condition.type === 'portal') {
    return {
      done: state.flags.portalDestroyed,
      detail: state.flags.portalDestroyed ? 'Portal destroyed' : condition.text || 'Portal still active'
    };
  }
  if (condition.type === 'holdPacts') {
    const count = Object.values(state.factions.olundar.pacts || {}).filter(Boolean).length;
    return { done: count >= target, detail: `${count}/${target} Survival Pact${target === 1 ? '' : 's'} active` };
  }
  if (condition.type === 'tradeRoutes') {
    const count = Object.values(state.factions.olundar.trades || {}).filter(Boolean).length;
    return { done: count >= target, detail: `${count}/${target} trade route${target === 1 ? '' : 's'} active` };
  }
  if (condition.type === 'destroyDeadworks') {
    const count = state.flags.deadStrongholdsDestroyed || 0;
    return { done: count >= target, detail: `${count}/${target} Deadwalker stronghold${target === 1 ? '' : 's'} destroyed` };
  }
  if (condition.type === 'contactFactions') {
    return { done: discoveredLiving >= target, detail: `${discoveredLiving}/${target} living civilization${target === 1 ? '' : 's'} contacted` };
  }
  if (condition.type === 'surviveTurn') {
    return { done: state.turn >= target && state.status !== 'lost', detail: state.status === 'lost' ? 'Olundar fell before the target turn' : `Turn ${state.turn}/${target}` };
  }
  if (condition.type === 'maintainMorale') {
    const morale = state.factions.olundar.resources.morale || 0;
    return { done: morale >= target, detail: `Morale ${morale}/${target}` };
  }
  return { done: false, detail: condition.text || 'Scenario condition is pending' };
}

export function getAftermathMissions(state) {
  normalizeCampaignState(state);
  const active = state.crises.missions
    .filter((mission) => !mission.completedTurn)
    .map((mission) => missionView(state, mission));
  const completed = state.crises.missions
    .filter((mission) => mission.completedTurn)
    .slice()
    .sort((a, b) => b.completedTurn - a.completedTurn || String(b.id).localeCompare(String(a.id)));
  const recentCompleted = completed.filter((mission) => state.turn - mission.completedTurn <= 4);
  const archivedCompleted = completed.filter((mission) => state.turn - mission.completedTurn > 4);
  const recent = recentCompleted.slice(0, 3).map((mission) => missionView(state, mission));
  const archive = archivedCompleted.map((mission) => missionView(state, mission));
  return {
    title: 'Aftermath Missions',
    summary: aftermathMissionSummary(active, recent, archivedCompleted.length),
    visible: state.status === 'playing' && (active.length > 0 || recent.length > 0 || archivedCompleted.length > 0),
    active,
    recent,
    archive,
    recentCount: recentCompleted.length,
    archiveCount: archivedCompleted.length,
    archiveOverflow: Math.max(0, archivedCompleted.length - archive.length),
    completedCount: completed.length
  };
}

const CHRONICLE_TYPE_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'repair', label: 'Repairs' },
  { id: 'escort', label: 'Escorts' },
  { id: 'raid', label: 'Raids' },
  { id: 'accord', label: 'Accords' }
];

export function formatCampaignChronicle(missions = [], filters = {}) {
  const records = Array.isArray(missions) ? missions : [];
  const type = CHRONICLE_TYPE_FILTERS.some((item) => item.id === filters.type) ? filters.type : 'all';
  const search = String(filters.search || '').trim().toLowerCase().slice(0, 40);
  const sort = filters.sort === 'oldest' ? 'oldest' : 'newest';
  const group = filters.group === 'routes' || filters.group === 'rulings' ? filters.group : 'flat';
  const detail = filters.detail === 'summary' ? 'summary' : 'details';
  const typeLabel = CHRONICLE_TYPE_FILTERS.find((item) => item.id === type)?.label || 'All';
  const filterLabel = [type !== 'all' ? typeLabel : '', search ? `"${search}"` : ''].filter(Boolean).join(' + ');
  const matched = sortChronicleRecords(filterChronicleRecords(records, type, search), sort);
  const lines = [
    'Olundar Campaign Chronicle',
    [
      `Filtered: ${filterLabel || 'none'}`,
      `Sorted: ${sort === 'oldest' ? 'oldest first' : 'newest first'}`,
      `Grouped: ${group === 'routes' ? 'route groups' : group === 'rulings' ? 'ruling groups' : 'flat list'}`,
      group === 'flat' ? '' : `Detail: ${detail === 'summary' ? 'summary only' : 'full details'}`
    ].filter(Boolean).join('; ')
  ];
  if (!matched.length) {
    lines.push('No completed field tasks match this filter.');
    return lines.join('\n');
  }
  lines.push(chronicleRewardLine(matched));
  if (group === 'flat') {
    for (const mission of matched) lines.push(chronicleMissionLine(mission));
    return lines.join('\n');
  }
  for (const entry of chronicleGroups(matched, group)) {
    lines.push('');
    lines.push(entry.title);
    if (entry.detail) lines.push(entry.detail);
    lines.push(`${entry.range}. ${chronicleRewardLine(entry.records)}`);
    if (detail !== 'summary') {
      for (const mission of entry.records) lines.push(chronicleMissionLine(mission));
    }
  }
  return lines.join('\n');
}

function filterChronicleRecords(records, type, search) {
  const typed = type === 'all' ? records : records.filter((mission) => mission.type === type);
  if (!search) return typed;
  return typed.filter((mission) => chronicleSearchText(mission).includes(search));
}

function sortChronicleRecords(records, sort) {
  const sorted = records.slice().sort((a, b) => (b.completedTurn || 0) - (a.completedTurn || 0) || String(b.id).localeCompare(String(a.id)));
  return sort === 'oldest' ? sorted.reverse() : sorted;
}

function chronicleSearchText(mission) {
  return [
    mission.name,
    mission.context,
    mission.reward,
    mission.completedBy,
    mission.site,
    mission.terrain,
    mission.routeName,
    mission.chainTag,
    mission.originLabel,
    mission.originSourceLabel,
    mission.type,
    `t${mission.completedTurn}`
  ].filter(Boolean).join(' ').toLowerCase();
}

function chronicleGroups(records, group) {
  const groups = new Map();
  for (const mission of records) {
    const key = chronicleGroupKey(mission, group);
    if (!groups.has(key.id)) groups.set(key.id, { ...key, records: [] });
    groups.get(key.id).records.push(mission);
  }
  return Array.from(groups.values()).map((entry) => {
    const turns = entry.records.map((mission) => mission.completedTurn || 0).filter(Boolean);
    const low = Math.min(...turns);
    const high = Math.max(...turns);
    const range = `${entry.records.length} task${entry.records.length === 1 ? '' : 's'}${turns.length ? ` / T${low}${low === high ? '' : `-T${high}`}` : ''}`;
    return { ...entry, range };
  });
}

function chronicleGroupKey(mission, group) {
  if (group === 'rulings') {
    if (mission.originLabel) {
      return {
        id: `ruling:${mission.originEventId || ''}:${mission.originChoiceId || mission.originLabel}`,
        title: mission.originLabel,
        detail: mission.originSourceLabel || ''
      };
    }
    return { id: `ruling:legacy:${mission.type || 'field'}`, title: 'Unlabeled Field Rulings', detail: 'Legacy archive' };
  }
  if (mission.routeName || mission.chainTag) {
    const title = mission.routeName || String(mission.chainTag).replace(/([a-z])([A-Z])/g, '$1 $2');
    return { id: `route:${mission.chainTag || title}`, title, detail: '' };
  }
  const typeLabel = CHRONICLE_TYPE_FILTERS.find((item) => item.id === mission.type)?.label || 'Field';
  return { id: `standalone:${mission.type || 'field'}`, title: `${typeLabel} Field Work`, detail: '' };
}

function chronicleRewardLine(records) {
  const summary = chronicleRewardSummary(records);
  return `${summary.rewards}. ${summary.followUps}.`;
}

function chronicleRewardSummary(records) {
  const terrainCaches = records.filter((mission) => /site yields/i.test(mission.reward || '')).length;
  const followUps = records.reduce((sum, mission) => sum + chronicleFollowUpCount(mission.reward), 0);
  const tagPatterns = [
    ['influence', /influence|trust|relation/i],
    ['morale', /morale/i],
    ['gold', /gold|coin/i],
    ['field XP', /experience|xp/i],
    ['fortification', /holdings|repaired|reinforce/i],
    ['supplies', /supplies|stores|caches|resources/i]
  ];
  const tags = tagPatterns
    .map(([label, pattern]) => [label, records.filter((mission) => pattern.test(mission.reward || '')).length])
    .filter((entry) => entry[1] > 0)
    .slice(0, 4)
    .map(([label, count]) => `${count} ${label}`);
  const rewardParts = [`Rewards: ${records.length} field reward${records.length === 1 ? '' : 's'}`];
  if (terrainCaches) rewardParts.push(`${terrainCaches} terrain cache${terrainCaches === 1 ? '' : 's'}`);
  rewardParts.push(...tags);
  return {
    rewards: rewardParts.join(', '),
    followUps: `Follow-ups: ${followUps || 'no'} marker${followUps === 1 ? '' : 's'}`
  };
}

function chronicleFollowUpCount(text = '') {
  return (String(text).match(/follow-up marker opens/gi) || []).length;
}

function chronicleMissionLine(mission) {
  const site = mission.site || mission.name || 'Field site';
  const place = mission.target ? ` at ${mission.target}` : '';
  const actor = mission.completedBy || 'unknown unit';
  const reward = mission.reward || 'Reward unrecorded.';
  const follow = chronicleFollowUpCount(reward) ? 'Follow-up: marker opens.' : 'Follow-up: none.';
  return `T${mission.completedTurn || '?'} ${site}${place} — ${actor} — ${reward} ${follow}`;
}

function missionView(state, mission) {
  const tile = tileAt(state, mission.x, mission.y);
  const terrain = TERRAIN[mission.terrain || tile?.terrain];
  const site = mission.site || missionSiteName(mission.type);
  const routeStep = mission.chainLimit ? `Route ${mission.chainStep || 1}/${mission.chainLimit}` : '';
  return {
    id: mission.id,
    type: mission.type,
    name: mission.name,
    text: mission.text,
    tone: mission.tone || 'info',
    x: mission.x,
    y: mission.y,
    target: `${mission.x},${mission.y}`,
    required: missionRequirementText(mission.required),
    site,
    terrain: terrain?.name || 'Unknown terrain',
    context: [site, terrain?.name, routeStep].filter(Boolean).join(' / '),
    routeName: mission.routeName || '',
    chainTag: mission.chainTag || '',
    chainStep: mission.chainStep || 0,
    chainLimit: mission.chainLimit || 0,
    originEventId: mission.originEventId || '',
    originChoiceId: mission.originChoiceId || '',
    originLabel: mission.originLabel || '',
    originSourceLabel: mission.originSourceLabel || '',
    route: missionRoutePreview(state, mission),
    completed: Boolean(mission.completedTurn),
    completedTurn: mission.completedTurn || null,
    completedBy: mission.completedBy || '',
    reward: mission.completedTurn && mission.resultText ? mission.resultText : mission.rewardText || 'A small campaign reward follows completion.'
  };
}

function missionRoutePreview(state, mission) {
  const candidates = state.units
    .filter((unit) => unit.faction === 'olundar' && unitCanCompleteMission(unit, mission))
    .map((unit) => missionRouteCandidate(state, mission, unit));
  const routed = candidates
    .filter((candidate) => candidate.path)
    .sort((a, b) => a.cost - b.cost || a.distance - b.distance || a.unit.y - b.unit.y || a.unit.x - b.unit.x);
  const ready = routed
    .filter((candidate) => candidate.reachableThisTurn)
    .sort((a, b) => a.cost - b.cost || a.distance - b.distance || a.unit.y - b.unit.y || a.unit.x - b.unit.x)[0];
  const pick = ready || routed[0] || candidates[0];

  if (!pick) {
    const required = missionRequirementPhrase(mission.required);
    return {
      tone: 'danger',
      label: 'No eligible unit',
      text: `Train or keep ${required} available for this field task.`,
      unitId: null,
      unitName: '',
      reachableThisTurn: false,
      cost: null
    };
  }

  const location = `${pick.unit.x},${pick.unit.y}`;
  const costText = Number.isFinite(pick.cost) ? `${pick.cost} move${pick.cost === 1 ? '' : 's'}` : 'unknown route';
  const base = {
    unitId: pick.unit.id,
    unitName: pick.unit.name,
    unitType: pick.unit.type,
    unitLocation: location,
    reachableThisTurn: pick.reachableThisTurn,
    cost: Number.isFinite(pick.cost) ? pick.cost : null,
    path: pick.path ? missionVisibleRoutePath(state, pick.unit, pick.path) : []
  };

  if (!pick.path) {
    return {
      ...base,
      tone: 'danger',
      label: 'No open route',
      text: `${pick.unit.name} is eligible at ${location}, but no passable route to ${mission.x},${mission.y} is open.`
    };
  }

  if (pick.reachableThisTurn) {
    return {
      ...base,
      tone: 'good',
      label: 'Reachable now',
      text: `${pick.unit.name} can complete this turn from ${location} (${costText}).`
    };
  }

  if (pick.unit.hasActed) {
    return {
      ...base,
      tone: 'info',
      label: 'Already acted',
      text: `${pick.unit.name} is closest at ${location}; the route costs ${costText}, but the unit has acted.`
    };
  }

  const turns = Math.max(2, Math.ceil(pick.cost / Math.max(1, pick.move)));
  return {
    ...base,
    tone: 'info',
    label: 'Stage route',
    text: `${pick.unit.name} is closest at ${location}; ${costText} means about ${turns} turns of movement.`
  };
}

function missionRouteCandidate(state, mission, unit) {
  const def = getUnitDef(unit);
  const path = findPath(state, unit, mission.x, mission.y, Infinity);
  const turnPath = !unit.hasActed ? findPath(state, unit, mission.x, mission.y, def.move) : null;
  return {
    unit,
    move: def.move,
    path,
    cost: path?.cost ?? Infinity,
    distance: manhattan(unit.x, unit.y, mission.x, mission.y),
    reachableThisTurn: Boolean(turnPath)
  };
}

function missionVisibleRoutePath(state, unit, route) {
  return [{ x: unit.x, y: unit.y }, ...route.path.map((key) => xy(key))]
    .filter((point) => isRevealed(state, point.x, point.y));
}

function missionRequirementPhrase(required = 'any') {
  const text = missionRequirementText(required).toLowerCase();
  return text.startsWith('any') ? text : `a ${text}`;
}

function missionSiteName(type = '') {
  if (type === 'repair') return 'Raid scar';
  if (type === 'raid') return 'Raider camp';
  if (type === 'escort') return 'Road camp';
  if (type === 'accord') return 'Envoy waystation';
  return 'Field site';
}

function missionRequirementText(required = 'any') {
  if (required === 'engineer') return 'Engineer';
  if (required === 'recon') return 'Scout or cavalry';
  if (required === 'combat') return 'Combat unit';
  return 'Any Olundaran unit';
}

function aftermathMissionSummary(active, recent, archiveCount = 0) {
  if (active.length > 1) return `${active.length} aftermath field tasks are shaping the map. Use the Missions lens to find their targets.`;
  if (active.length === 1) return `${active[0].name} is marked on the map. Send the right unit to finish the consequence.`;
  if (recent.length) return 'Recent aftermath missions are complete; their rewards are now part of the campaign.';
  if (archiveCount) return `${archiveCount} older mission outcome${archiveCount === 1 ? '' : 's'} remain in the archive.`;
  return 'No aftermath missions are active.';
}

export function getEndTurnWarnings(state) {
  if (state.status !== 'playing') return [];
  const warnings = [];
  // A company that broke a foe has done its duty. Its second strike is a gift, not a debt.
  const ready = getReadyOlundarUnits(state).filter((unit) => !unit.routed);
  if (ready.length) {
    warnings.push(`${ready.length} Olundaran unit${ready.length === 1 ? ' is' : 's are'} still ready: ${ready.slice(0, 4).map((unit) => unit.name).join(', ')}${ready.length > 4 ? '...' : ''}.`);
  }
  if (state.mode.type === 'build') warnings.push('A build order is selected but not placed.');
  return warnings;
}

export function getWarCouncil(state) {
  normalizeCampaignState(state);
  const faction = state.factions.olundar;
  const ready = getReadyOlundarUnits(state);
  const discoveredLiving = Object.values(state.factions).filter((other) => !other.player && other.id !== 'dead' && other.discovered).length;
  const knownDead = knownDeadwalkerThreat(state);
  const priorities = [];

  if (state.status === 'won') {
    priorities.push({ tone: 'good', text: 'The Bone Portal is destroyed. Start a new campaign for a fresh strategic problem.' });
  } else if (state.status === 'lost') {
    priorities.push({ tone: 'danger', text: 'Olundar has fallen. Restart and scout earlier for allies, iron, and tower positions.' });
  } else {
    if (ready.length) priorities.push({ tone: 'good', text: `Issue orders to ${ready.length} ready unit${ready.length === 1 ? '' : 's'} before ending the turn.` });
    if (!state.flags.firstAllySeen) priorities.push({ tone: 'info', text: 'Send the scout along the roads to locate living civilizations before diplomacy becomes urgent.' });
    if (!hasOperationalBuilding(state, 'mine') && !state.buildings.some((b) => b.faction === 'olundar' && b.type === 'mine')) priorities.push({ tone: 'info', text: getIronRoute(state).advice });
    const camp = getDeadwalkerCampaign(state);
    // Each unshift lands above the last, so these run from least to most urgent.
    if (homeIsBare(state)) priorities.unshift({ tone: 'danger', urgent: true, text: 'Olundar Prime stands nearly unguarded. Barrows open near home, so keep three companies within reach of the walls.' });
    if (camp.breaking) priorities.unshift({ tone: 'danger', urgent: true, text: 'Vorgath has fallen. Tonight the horde turns on Olundar Prime. Send companies home, and march the rest on the Bone Portal.' });
    if (camp.lastMarch) priorities.unshift({ tone: 'danger', urgent: true, text: `The Last March is on Olundar Prime. The Bone Portal lasts ${portalNightsLeft(state)} more night${portalNightsLeft(state) === 1 ? '' : 's'}. Break it sooner, or hold the walls until it goes.` });
    const seat = olundarCapital(state);
    if (seat && state.flags.gatesHeld === state.turn) priorities.unshift({ tone: 'danger', urgent: true, text: `The gates held, and ${seat.name} stands at ${seat.hp} HP. They will not hold again: clear the dead from the walls now.` });
    const tower = watchSite(state);
    if (tower) priorities.push({ tone: 'info', text: `Raise a Signal Watchtower at ${tower.x},${tower.y}. It shoots the dead that come within ${HOME_WATCH.watchtower.range} tiles, every night.` });
    if (!hasOperationalBuilding(state, 'archeryYard')) priorities.push({ tone: 'info', text: 'Build an Archery Yard before the first major Deadwalker push reaches your roads.' });
    if (discoveredLiving > 0 && !Object.values(faction.pacts).some(Boolean)) priorities.push({ tone: 'info', text: 'Turn first contact into a Survival Pact for shared vision and emergency aid.' });
    if (knownDead && !hasOperationalBuilding(state, 'workshop')) priorities.push({ tone: 'danger', text: 'Deadwalker infrastructure is known. Prepare a Siege Workshop and onagers before entering blight.' });
    if ((faction.resources.morale || 0) <= 3) priorities.push({ tone: 'danger', urgent: true, text: 'Morale is close to collapse. Build a Sun Shrine or stabilize food and upkeep.' });
    if (!priorities.length) priorities.push({ tone: 'good', text: 'Olundar is stable. Expand roads and towers toward the portal while training a balanced army.' });
  }

  return {
    headline: councilHeadline(state, knownDead),
    campaign: {
      scenarioName: state.campaign.scenarioName,
      victoryConditions: state.campaign.victoryConditions || [],
      difficultyName: state.campaign.difficultyName,
      difficultyText: state.campaign.difficultyText,
      challenge: state.campaign.challenge || null
    },
    priorities: priorities.slice(0, 4),
    stats: [
      { label: 'Mapped', value: `${Math.round(revealedPercent(state))}%` },
      { label: 'Ready units', value: ready.length },
      { label: 'Army', value: state.units.filter((unit) => unit.faction === 'olundar').length },
      { label: 'Allies found', value: `${discoveredLiving}/3` },
      { label: 'Dead pressure', value: knownDead ? knownDead.label : 'Unknown' }
    ]
  };
}

// Where Olundar's iron can come from. No hills or ruins lie within supply of the
// capital, so the first mine usually needs a Frontier Outpost pushed toward ore.
// The advice names real tiles so a new player can act on it.
export function getIronRoute(state) {
  const capital = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
  const from = capital || { x: 0, y: 0 };
  // A foe hidden in the fog must not steer the advice, or the advice gives it away.
  const seenUnitAt = (x, y) => isVisible(state, x, y) && unitAt(state, x, y);
  const ore = state.map.tiles
    .filter((tile) => (tile.terrain === 'hills' || tile.terrain === 'ruins') && isRevealed(state, tile.x, tile.y) && !buildingAt(state, tile.x, tile.y) && !seenUnitAt(tile.x, tile.y))
    .sort((a, b) => manhattan(a.x, a.y, from.x, from.y) - manhattan(b.x, b.y, from.x, from.y));
  const ground = (tile) => (tile.terrain === 'ruins' ? 'ruins' : 'hills');
  const supplied = ore.find((tile) => nearSupply(state, tile.x, tile.y));
  if (supplied) {
    return { kind: 'mine', x: supplied.x, y: supplied.y, advice: `Secure iron with a Hill Mine on the ${ground(supplied)} at ${supplied.x},${supplied.y}. Legionaries, spears, and siege all depend on it.` };
  }
  // Push supply toward the nearest known ore: the best outpost site is the supplied,
  // buildable ground closest to it. Within six tiles the next step is the mine.
  let best = null;
  for (const tile of ore.slice(0, 12)) {
    for (let y = tile.y - 12; y <= tile.y + 12; y += 1) {
      for (let x = tile.x - 12; x <= tile.x + 12; x += 1) {
        if (!inBounds(x, y)) continue;
        const reach = manhattan(x, y, tile.x, tile.y);
        if (reach > 12 || reach < 1) continue;
        const spot = tileAt(state, x, y);
        // A unit on the tile blocks construction, so advise open ground only.
        if (!isRevealed(state, x, y) || !TERRAIN[spot.terrain].passable || spot.terrain === 'blight' || buildingAt(state, x, y) || seenUnitAt(x, y)) continue;
        if (!nearSupply(state, x, y)) continue;
        const score = reach * 10 + manhattan(x, y, from.x, from.y);
        if (!best || score < best.score) best = { x, y, score, reach, ore: tile };
      }
    }
  }
  if (best) {
    const tile = best.ore;
    const then = best.reach <= 6 ? `then mine the ${ground(tile)} at ${tile.x},${tile.y}` : `to carry supply toward the ${ground(tile)} at ${tile.x},${tile.y}`;
    return {
      kind: 'outpost',
      x: best.x,
      y: best.y,
      oreX: tile.x,
      oreY: tile.y,
      advice: `No hills or ruins lie within supply. Raise a Frontier Outpost at ${best.x},${best.y}, ${then}. Iron feeds legionaries, spears, and siege.`
    };
  }
  return { kind: 'scout', advice: 'No hills or ruins lie within supply. Scout for hills or ruins, then push a Frontier Outpost toward them for iron.' };
}

export function getDiplomacyLedger(state) {
  normalizeCampaignState(state);
  const actor = state.factions.olundar;
  const entries = LIVING_DIPLOMACY_FACTIONS.map((id) => diplomacyLedgerEntry(state, actor, id));
  const contacted = entries.filter((entry) => entry.discovered).length;
  const pacts = entries.filter((entry) => entry.pact).length;
  const trades = entries.filter((entry) => entry.trade).length;
  const rivals = entries.filter((entry) => entry.atWar).length;
  const promises = entries.reduce((total, entry) => total + entry.memory.promises, 0);
  const grievances = entries.reduce((total, entry) => total + entry.memory.grievances, 0);
  return {
    title: 'Diplomacy Ledger',
    summary: diplomacyLedgerSummary(state, entries),
    stats: [
      { label: 'Contacts', value: `${contacted}/3` },
      { label: 'Pacts', value: `${pacts}/3` },
      { label: 'Trade', value: trades },
      { label: 'Rivals', value: rivals },
      { label: 'Promises', value: promises },
      { label: 'Grievances', value: grievances }
    ],
    entries,
    recent: (state.diplomacyLog || []).slice(0, 5)
  };
}

function diplomacyLedgerEntry(state, actor, id) {
  const faction = state.factions[id];
  const relation = actor.relations[id] ?? 0;
  const discovered = Boolean(faction.discovered);
  const atWar = Boolean(actor.atWar?.[id] || faction.atWar?.olundar);
  const pact = Boolean(actor.pacts?.[id]);
  const trade = Boolean(actor.trades?.[id]);
  const fieldOrderId = pact ? actor.fieldOrders?.[id] || 'defendRoads' : null;
  const fieldOrder = fieldOrderId ? FIELD_ORDERS[fieldOrderId] : null;
  const warAim = discovered ? factionWarAim(state, id) : null;
  const memory = diplomacyMemoryView(state, id);
  const posture = discovered ? diplomacyPosture(relation, atWar, pact) : { label: 'Uncontacted', tone: 'info' };
  const recent = (state.diplomacyLog || []).filter((record) => record.factionId === id).slice(0, 2);
  const demandViews = Object.values(DIPLOMATIC_PROMISES)
    .filter((promise) => promise.factionId === id)
    .map((promise) => diplomaticDemandView(state, promise, discovered, atWar))
    .filter(Boolean);
  return {
    id,
    name: faction.name,
    banner: faction.banner,
    temperament: faction.temperament,
    text: faction.text,
    discovered,
    relation,
    posture,
    pact,
    trade,
    atWar,
    fieldOrder,
    warAim,
    memory,
    tags: diplomacyTags(discovered, relation, pact, trade, atWar, fieldOrder, warAim, memory).concat(tributeLedgerTag(state, id)),
    advice: diplomacyAdvice(state, id, relation, discovered, pact, trade, atWar, warAim, memory),
    recent,
    actions: Object.keys(DIPLOMACY_ACTIONS).map((actionId) => diplomacyActionView(state, id, actionId, relation, discovered, pact, trade, atWar)),
    commitments: Object.values(DIPLOMATIC_PROMISES)
      .filter((promise) => promise.factionId === id)
      .map((promise) => diplomaticPromiseView(state, id, promise, discovered, atWar)),
    demands: demandViews.filter((demand) => demand.active),
    demandHistory: demandViews.filter((demand) => demand.completed),
    fieldOrders: Object.values(FIELD_ORDERS).map((order) => ({
      ...order,
      active: fieldOrder?.id === order.id,
      disabled: !discovered || !pact || atWar,
      disabledReason: !discovered ? 'Uncontacted.' : !pact ? 'Requires a Survival Pact.' : atWar ? 'At war.' : ''
    }))
  };
}

function diplomacyLedgerSummary(state, entries) {
  const contacted = entries.filter((entry) => entry.discovered).length;
  const pacts = entries.filter((entry) => entry.pact).length;
  const rivals = entries.filter((entry) => entry.atWar).length;
  if (!contacted) return 'No living civilizations have been contacted. Scout roads, hills, and ruins before the Deadwalker front closes in.';
  if (rivals) return `${rivals} living civilization${rivals === 1 ? ' is' : 's are'} hostile. Keep the survival war focused before political damage spreads.`;
  if (!pacts) return `${contacted}/3 civilizations contacted. Convert trust into at least one Survival Pact for shared sight and emergency aid.`;
  const knownDead = knownDeadwalkerThreat(state);
  if (knownDead) return `${pacts} pact${pacts === 1 ? '' : 's'} active while Deadwalker pressure is ${knownDead.label.toLowerCase()}. Use aid and trade before the siege push.`;
  return `${contacted}/3 civilizations contacted and ${pacts} pact${pacts === 1 ? '' : 's'} active. Build a coalition before the portal war peaks.`;
}

function diplomacyPosture(relation, atWar, pact) {
  if (atWar) return { label: 'Rival', tone: 'danger' };
  if (pact) return { label: 'Bound ally', tone: 'good' };
  if (relation >= 50) return { label: 'Trusted', tone: 'good' };
  if (relation >= 35) return { label: 'Pact-ready', tone: 'good' };
  if (relation >= 20) return { label: 'Friendly', tone: 'info' };
  if (relation >= 0) return { label: 'Wary', tone: 'info' };
  if (relation <= -35) return { label: 'Hostile', tone: 'danger' };
  return { label: 'Strained', tone: 'danger' };
}

function factionWarAim(state, factionId) {
  const faction = state.factions[factionId];
  if (!faction || factionId === 'olundar' || factionId === 'dead') return null;
  if (state.factions.olundar.atWar?.[factionId] || faction.atWar?.olundar) return WAR_AIMS.rivalClaim;
  if (factionId === 'dawn') return WAR_AIMS.dawnBulwark;
  if (factionId === 'veyr') return WAR_AIMS.veyrRaid;
  if (factionId === 'mire') return WAR_AIMS.mireScout;
  return null;
}

function diplomacyTags(discovered, relation, pact, trade, atWar, fieldOrder = null, warAim = null, memory = null) {
  if (!discovered) return ['Uncontacted'];
  const tags = [`Relation ${relation}`];
  if (pact) tags.push('Survival Pact');
  if (trade) tags.push('Trade');
  if (fieldOrder) tags.push(fieldOrder.name);
  if (Object.values(DIPLOMATIC_PROMISES).some((promise) => promise.factionId && memory?.records.some((record) => record.label === promise.name))) tags.push('Faction promise');
  if (memory?.promises) tags.push(`Promises ${memory.promises}`);
  if (memory?.grievances) tags.push(`Grievances ${memory.grievances}`);
  if (warAim && !pact) tags.push(`Aim: ${warAim.name}`);
  if (atWar) tags.push('At war');
  if (!pact && !trade && !atWar) tags.push('No accord');
  return tags;
}

function diplomacyMemoryView(state, factionId) {
  const memory = ensureDiplomacyMemory(state, factionId);
  const balance = memory.promises - memory.grievances;
  return {
    promises: memory.promises,
    grievances: memory.grievances,
    balance,
    tone: memory.grievances > memory.promises ? 'danger' : memory.promises ? 'good' : 'info',
    summary: diplomacyMemorySummary(memory),
    records: memory.records.slice(0, 3)
  };
}

function diplomacyMemorySummary(memory) {
  if (memory.promises > memory.grievances + 2) return 'Oaths and fulfilled commitments are outweighing old grievances.';
  if (memory.grievances > memory.promises + 1) return 'Unsettled grievances are now shaping every negotiation.';
  if (memory.promises && !memory.grievances) return 'Early promises are on the record, but this front still needs proof under pressure.';
  if (memory.grievances && !memory.promises) return 'Grievances are on the record, and no kept promise is balancing them yet.';
  if (memory.promises || memory.grievances) return 'Trust and resentment are both present; future rulings can tip this front.';
  return 'No major promises or grievances have been recorded yet.';
}

function diplomacyAdvice(state, id, relation, discovered, pact, trade, atWar, warAim = null, memory = null) {
  if (!discovered) return `${state.factions[id].name} is still beyond current sight. Scout roads, towers, and frontier ruins to open talks.`;
  if (atWar) return 'This front is politically hostile. Defend first; aid, trade, and pacts are unavailable while rivalry is open.';
  if ((memory?.grievances || 0) >= 5) return 'Grievances are stacking. Avoid pressure and spend influence on repair before another crisis turns them hostile.';
  if ((memory?.promises || 0) >= (memory?.grievances || 0) + 3 && pact) return 'Kept commitments are giving this pact depth. Field orders and aid are more politically credible here.';
  if (!pact && relation >= 17) return 'Offer a Survival Pact now; the relation threshold is within reach and shared vision matters.';
  if (!trade && canAfford(state.factions.olundar.resources, DIPLOMACY_ACTIONS.trade.cost)) return 'Open trade to fund the war economy and keep relations warming.';
  if (!pact && warAim?.id === 'veyrRaid') return 'Veyr is already raiding for leverage. Trade can turn that ambition into useful supply lines.';
  if (!pact && warAim?.id === 'mireScout') return 'Mireclan scouts are watching the blight. A pact would turn their field knowledge into shared vision.';
  if (!pact && warAim?.id === 'dawnBulwark') return 'Dawnward forces are defensive by instinct. Respect their walls and turn trust into a pact.';
  if (relation < 20) return 'Build trust before requesting war aid; aid is likely refused below 20 relation.';
  if (pact && knownDeadwalkerThreat(state)) return 'Use this pact for shared sight, then request aid when the siege front becomes urgent.';
  return 'Keep pressure low and preserve influence for aid, pacts, or emergency diplomacy.';
}

function diplomacyActionView(state, factionId, actionId, relation, discovered, pact, trade, atWar) {
  const action = DIPLOMACY_ACTIONS[actionId];
  let disabledReason = '';
  if (!discovered) disabledReason = 'Uncontacted.';
  else if (atWar) disabledReason = 'At war.';
  else if (actionId === 'pact' && pact) disabledReason = 'Pact active.';
  else if (actionId === 'trade' && trade) disabledReason = 'Trade active.';
  else if (actionId === 'tribute' && activeTributeExchange(state, factionId)) disabledReason = 'Tribute already on the road.';
  else if (actionId === 'tribute' && (state.factions.olundar.population || 0) < 8) disabledReason = 'Need 8 population to spare an envoy.';
  else if (!canAfford(state.factions.olundar.resources, action.cost)) disabledReason = `Need ${formatCost(missingCost(state.factions.olundar.resources, action.cost))}.`;
  const note = actionId === 'aid' && relation < 20 && !disabledReason ? 'Likely refused below 20 relation.' : action.text;
  return {
    id: actionId,
    name: action.name,
    cost: formatCost(action.cost),
    text: action.text,
    note,
    disabled: Boolean(disabledReason),
    disabledReason
  };
}

function diplomaticPromiseView(state, factionId, promise, discovered, atWar) {
  const fulfilled = Boolean(state.flags.factionPromises?.[promise.id]);
  let disabledReason = '';
  if (!discovered) disabledReason = 'Uncontacted.';
  else if (atWar) disabledReason = 'At war.';
  else if (fulfilled) disabledReason = 'Promise already kept.';
  else if (!canAfford(state.factions.olundar.resources, promise.cost)) disabledReason = `Need ${formatCost(missingCost(state.factions.olundar.resources, promise.cost))}.`;
  return {
    id: promise.id,
    name: promise.name,
    text: promise.text,
    preview: promise.preview,
    cost: formatCost(promise.cost),
    fulfilled,
    disabled: Boolean(disabledReason),
    disabledReason
  };
}

function diplomaticDemandView(state, promise, discovered, atWar) {
  const demand = promise.demand;
  const keptTurn = Number(state.flags.factionPromises?.[promise.id]) || 0;
  if (!demand || !keptTurn) return null;
  const response = state.flags.promiseDemands?.[demand.id];
  if (response) {
    if (state.turn - response.turn > 4) return null;
    return {
      id: demand.id,
      promiseId: promise.id,
      name: demand.name,
      text: response.detail || demand.text,
      cost: formatCost(demand.cost),
      active: false,
      completed: true,
      status: response.status,
      turn: response.turn,
      tone: response.status === 'answered' ? 'good' : 'danger'
    };
  }
  const dueTurn = keptTurn + demand.delay;
  if (!discovered || atWar || state.turn < dueTurn) return null;
  const resources = state.factions.olundar.resources;
  const affordable = canAfford(resources, demand.cost);
  return {
    id: demand.id,
    promiseId: promise.id,
    name: demand.name,
    text: demand.text,
    preview: demand.preview,
    cost: formatCost(demand.cost),
    dueTurn,
    active: true,
    completed: false,
    disabled: !affordable,
    disabledReason: affordable ? '' : `Need ${formatCost(missingCost(resources, demand.cost))}.`,
    tone: 'danger'
  };
}

export function getCampaignRecap(state, context = 'current') {
  normalizeCampaignState(state);
  const objectiveProgress = getObjectiveProgress(state);
  const knownDead = knownDeadwalkerThreat(state);
  const discoveredLiving = Object.values(state.factions).filter((faction) => !faction.player && faction.id !== 'dead' && faction.discovered).length;
  const pacts = Object.values(state.factions.olundar.pacts || {}).filter(Boolean).length;
  const trades = Object.values(state.factions.olundar.trades || {}).filter(Boolean).length;
  const olundarUnits = state.units.filter((unit) => unit.faction === 'olundar');
  const olundarBuildings = state.buildings.filter((building) => building.faction === 'olundar');
  const deadBuildings = state.buildings.filter((building) => building.faction === 'dead');
  const mapped = Math.round(revealedPercent(state));
  const challenge = state.campaign.challenge || null;
  const tone = state.status === 'won' ? 'good' : state.status === 'lost' ? 'danger' : 'info';
  const statusLabel = state.status === 'won' ? 'Victory' : state.status === 'lost' ? 'Defeat' : 'In Progress';
  const milestones = state.objectives.map((objective, index) => ({
    label: objective,
    done: Boolean(objectiveProgress[index]?.done),
    detail: objectiveProgress[index]?.detail || 'No progress recorded'
  }));

  return {
    title: recapTitle(state, context),
    subtitle: `${state.campaign.scenarioName} - ${state.campaign.difficultyName} - Turn ${state.turn}`,
    tone,
    statusLabel,
    summary: recapSummary(state, mapped, discoveredLiving, knownDead),
    stats: [
      { label: 'Status', value: statusLabel },
      { label: 'Mapped', value: `${mapped}%` },
      { label: 'Army', value: olundarUnits.length },
      { label: 'Holdings', value: olundarBuildings.length },
      { label: 'Pacts', value: `${pacts}/3` },
      { label: 'Deadworks', value: deadBuildings.length },
      ...(challenge ? [{ label: 'Challenge', value: challenge.weekId }] : [])
    ],
    details: [
      ...(challenge ? [`Weekly Challenge ${challenge.weekId} uses locked seed ${challenge.seed}.`] : []),
      `Morale ${Math.floor(state.factions.olundar.resources.morale || 0)} with ${state.factions.olundar.population}/${state.factions.olundar.housing} population housed.`,
      `${discoveredLiving}/3 living civilizations contacted, ${pacts} survival pact${pacts === 1 ? '' : 's'}, ${trades} trade route${trades === 1 ? '' : 's'}.`,
      `${state.flags.deadStrongholdsDestroyed || 0} Deadwalker stronghold${state.flags.deadStrongholdsDestroyed === 1 ? '' : 's'} destroyed; threat pressure is ${knownDead ? knownDead.label.toLowerCase() : 'unknown'}.`
    ],
    milestones,
    nextSteps: recapNextSteps(state, objectiveProgress, knownDead)
  };
}

export function getChallengeLeaderboardExport(state, exportedAt = new Date().toISOString()) {
  normalizeCampaignState(state);
  const challenge = state.campaign.challenge || null;
  const objectiveProgress = getObjectiveProgress(state);
  const objectivesCompleted = objectiveProgress.filter((entry) => entry.done).length;
  const objectivesTotal = objectiveProgress.length;
  const mappedPercent = Math.round(revealedPercent(state));
  const pacts = Object.values(state.factions.olundar.pacts || {}).filter(Boolean).length;
  const trades = Object.values(state.factions.olundar.trades || {}).filter(Boolean).length;
  const livingFactionsContacted = Object.values(state.factions).filter((faction) => !faction.player && faction.id !== 'dead' && faction.discovered).length;
  const army = state.units.filter((unit) => unit.faction === 'olundar').length;
  const holdings = state.buildings.filter((building) => building.faction === 'olundar').length;
  const morale = Math.floor(state.factions.olundar.resources.morale || 0);
  const deadworksDestroyed = state.flags.deadStrongholdsDestroyed || 0;
  const score = challengeScore({
    status: state.status,
    objectivesCompleted,
    objectivesTotal,
    mappedPercent,
    pacts,
    trades,
    livingFactionsContacted,
    army,
    holdings,
    morale,
    deadworksDestroyed,
    turn: state.turn
  });
  const entry = {
    commander: 'Local Commander',
    score,
    status: state.status,
    winner: state.winner || null,
    turn: state.turn,
    objectivesCompleted,
    objectivesTotal,
    mappedPercent,
    pacts,
    trades,
    livingFactionsContacted,
    deadworksDestroyed,
    army,
    holdings,
    morale
  };
  return {
    type: 'olundar.weeklyChallenge.leaderboard.v1',
    game: 'Olundar',
    eligible: Boolean(challenge),
    exportedAt,
    challenge: challenge ? clone(challenge) : null,
    campaign: {
      seed: state.campaign.seed,
      scenarioId: state.campaign.scenarioId,
      scenarioName: state.campaign.scenarioName,
      difficultyId: state.campaign.difficultyId,
      difficultyName: state.campaign.difficultyName
    },
    leaderboard: {
      format: 'single-entry-export',
      scoreFormula: 'victory + objectives + map knowledge + alliances + deadworks + surviving army/holdings + morale - turn pressure',
      entries: [entry]
    }
  };
}

function challengeScore(metrics) {
  const victory = metrics.status === 'won' ? 5000 : metrics.status === 'lost' ? -750 : 0;
  const objectiveValue = metrics.objectivesCompleted * 850;
  const progressValue = metrics.objectivesTotal ? Math.round((metrics.objectivesCompleted / metrics.objectivesTotal) * 900) : 0;
  const mapValue = metrics.mappedPercent * 8;
  const allianceValue = (metrics.pacts * 350) + (metrics.trades * 125) + (metrics.livingFactionsContacted * 150);
  const warValue = metrics.deadworksDestroyed * 425;
  const survivalValue = (metrics.army * 35) + (metrics.holdings * 20) + (metrics.morale * 30);
  const turnPressure = Math.max(0, metrics.turn - 1) * (metrics.status === 'won' ? 18 : 8);
  return Math.max(0, victory + objectiveValue + progressValue + mapValue + allianceValue + warValue + survivalValue - turnPressure);
}

function recapTitle(state, context) {
  if (context === 'import') return 'Imported Campaign Recap';
  if (state.status === 'won') return 'Victory Recap';
  if (state.status === 'lost') return 'Defeat Recap';
  return 'Campaign Recap';
}

function recapSummary(state, mapped, discoveredLiving, knownDead) {
  if (state.status === 'won') {
    return `Olundar survived in ${state.turn} turns. The living front mapped ${mapped}% of the world, contacted ${discoveredLiving}/3 civilizations, and shattered the Bone Portal.`;
  }
  if (state.status === 'lost') {
    return `Olundar fell on turn ${state.turn}. The campaign reached ${mapped}% map knowledge before the Deadwalker war overwhelmed the capital or morale.`;
  }
  if (knownDead) {
    return `This campaign is active on turn ${state.turn}. Deadwalker pressure is ${knownDead.label.toLowerCase()}, with ${mapped}% of the world mapped.`;
  }
  return `This campaign is active on turn ${state.turn}. The frontier is still forming, with ${mapped}% of the world mapped and ${discoveredLiving}/3 living civilizations contacted.`;
}

function recapNextSteps(state, objectiveProgress, knownDead) {
  if (state.status === 'won') {
    return [
      'Start a new campaign with a harder difficulty, different scenario, or custom seed.',
      'Review which allies, siege operations, and stronghold kills made the win reliable.'
    ];
  }
  if (state.status === 'lost') {
    const advice = ['Scout earlier for allies, iron, and tower lines before the Deadwalker front arrives.'];
    if (!hasOperationalBuilding(state, 'mine')) advice.push('Secure a Hill Mine sooner so legionaries, spear guards, and siege do not stall.');
    if (!Object.values(state.factions.olundar.pacts || {}).some(Boolean)) advice.push('Convert first contact into a Survival Pact for shared sight and emergency aid.');
    if (!hasOperationalBuilding(state, 'workshop')) advice.push('Build a Siege Workshop before trying to enter heavy blight.');
    return advice.slice(0, 4);
  }

  const council = getWarCouncil(state);
  const nextSteps = council.priorities.map((priority) => priority.text);
  const siege = getSiegeOperations(state);
  const nextOperation = siege.visible ? siege.operations.find((operation) => !operation.done && operation.tone !== 'locked') || siege.operations.find((operation) => !operation.done) : null;
  if (nextOperation) nextSteps.push(`Siege operation: ${nextOperation.label}. ${nextOperation.detail}`);
  if (!objectiveProgress[4]?.done && state.flags.bossSlain) nextSteps.push('Vorgath is dead; commit siege units and veterans to destroy the Bone Portal.');
  if (!knownDead && !state.flags.firstDeadwalkerSeen) nextSteps.push('Push scouts and towers east until the Deadwalker front is visible.');
  return nextSteps.slice(0, 4);
}

export function getFirstTurnsGuide(state) {
  normalizeCampaignState(state);
  const mapped = Math.round(revealedPercent(state));
  const discoveredLiving = Object.values(state.factions).filter((faction) => !faction.player && faction.id !== 'dead' && faction.discovered).length;
  const trainingStarted = state.buildings.some((building) => building.faction === 'olundar' && building.queue?.length)
    || state.messages.some((message) => message.text.includes('training begun') || message.text.includes('musters at'));
  const constructionStarted = state.messages.some((message) => message.text.includes('construction started') || message.text.includes('completed'));
  const mineStarted = state.buildings.some((building) => building.faction === 'olundar' && building.type === 'mine');
  const ironRouteCommitted = mineStarted || openingIronRouteCommitted(state);
  const ironEngineerSpent = !ironRouteCommitted && openingEngineerSpent(state);
  const knownDead = knownDeadwalkerThreat(state);
  const steps = [
    {
      id: 'scout',
      label: 'Move a scout beyond the capital',
      done: mapped >= 10 || state.flags.firstAllySeen,
      detail: `${mapped}% mapped. Roads, forests, and hills reveal the safest expansion lanes.`
    },
    {
      id: 'engineer',
      label: 'Spend the engineer action',
      done: constructionStarted,
      detail: 'Start a road, mine, tower, or economy site so the first turn creates momentum.'
    },
    {
      id: 'training',
      label: 'Queue one fresh unit',
      done: trainingStarted,
      detail: 'Use the City Center or Barracks before Deadwalker pressure starts to compound.'
    },
    {
      id: 'iron',
      label: 'Commit to an iron route',
      done: ironRouteCommitted,
      detail: mineStarted
        ? 'Hill Mine committed. Keep feeding legions, spear guards, and siege.'
        : ironRouteCommitted
          ? 'Iron road committed. Keep extending it while scouts secure allies and warning lines.'
          : ironEngineerSpent
            ? 'Engineer refreshes next turn. Scout or hold safely now, then continue the iron road.'
            : 'Start a Hill Mine or road route so legions, spear guards, and siege have iron.'
    },
    {
      id: 'contact',
      label: 'Find a living civilization',
      done: discoveredLiving > 0,
      detail: `${discoveredLiving}/3 contacted. First contact opens trade, aid, and survival pacts.`
    },
    {
      id: 'front',
      label: 'Mark the Deadwalker front',
      done: Boolean(knownDead),
      detail: knownDead ? `${knownDead.label} pressure is now visible.` : 'Push east with towers or scouts before the portal war reaches Olundar.'
    }
  ];
  const completed = steps.filter((step) => step.done).length;
  const current = steps.find((step) => !step.done) || steps[steps.length - 1];
  const early = state.turn <= 6;
  return {
    title: early ? 'Opening Orders' : 'War Rhythm',
    phase: guidePhase(state, completed, steps.length),
    summary: guideSummary(state, current),
    currentId: current.id,
    completed,
    total: steps.length,
    visible: state.status === 'playing' && (early || completed < steps.length),
    steps
  };
}

function guidePhase(state, completed, total) {
  if (completed === total) return 'Opening plan complete';
  if (state.turn <= 2) return 'Scout, build, queue';
  if (state.turn <= 4) return 'Economy into defense';
  if (state.turn <= 6) return 'Contact and warning line';
  return 'Unfinished opening priorities';
}

function guideSummary(state, current) {
  const ironEngineerSpent = current.id === 'iron' && openingEngineerSpent(state);
  if (ironEngineerSpent) return 'Engineer refreshes next turn. Scout or hold safely now, then continue the iron road.';
  if (state.campaign?.difficultyId === 'hollowCrown') {
    return `Hollow Crown pressure starts immediately. Next best order: ${current.label}.`;
  }
  if (state.campaign?.difficultyId === 'chronicle') {
    return `Chronicle gives room to learn the map. Next best order: ${current.label}.`;
  }
  return `Keep every early action tied to survival. Next best order: ${current.label}.`;
}

function openingEngineerSpent(state) {
  return state.units.some((unit) => {
    const def = UNIT_TYPES[unit.type];
    return unit.faction === 'olundar' && unit.hasActed && def?.tags?.includes('builder');
  });
}

function openingIronRouteCommitted(state) {
  return state.buildings.filter((building) => building.faction === 'olundar' && building.type === 'road').length >= 2;
}

export function getSiegeOperations(state) {
  normalizeCampaignState(state);
  const faction = state.factions.olundar;
  const knownDead = knownDeadwalkerThreat(state);
  const discoveredLiving = ['dawn', 'veyr', 'mire'].filter((id) => state.factions[id].discovered).length;
  const pacts = Object.values(faction.pacts || {}).filter(Boolean).length;
  const livingCapitals = ['dawn', 'veyr', 'mire'].filter((id) => state.buildings.some((building) => building.faction === id && building.type === 'city'));
  const alliedCapitalText = `${livingCapitals.length}/3 living capitals still stand`;
  const onagerQueued = state.buildings.some((building) => building.faction === 'olundar' && building.queue?.some((entry) => entry.unitType === 'onager'));
  const onagerReady = state.units.some((unit) => unit.faction === 'olundar' && unit.type === 'onager');
  const workshopReady = hasOperationalBuilding(state, 'workshop');
  const knownStrongholds = state.buildings.filter((building) => building.faction === 'dead' && ['bonePit', 'graveForge', 'necropolis'].includes(building.type) && isRevealed(state, building.x, building.y));
  const deadStrongholdsDestroyed = state.flags.deadStrongholdsDestroyed || 0;
  const boss = state.units.find((unit) => unit.type === 'lichBoss');
  const portal = state.buildings.find((building) => building.type === 'portal');
  const operations = [
    {
      id: 'siege',
      label: 'Muster onager crews',
      done: onagerReady,
      tone: onagerReady ? 'good' : workshopReady || onagerQueued ? 'info' : 'locked',
      detail: onagerReady ? 'Siege weapons are ready to crack grave-forges, necropolises, and the portal.' : onagerQueued ? 'An onager crew is in training.' : workshopReady ? 'Workshop ready. Queue an onager before entering heavy blight.' : 'Build a Siege Workshop once iron and wood income can support it.'
    },
    {
      id: 'ally',
      label: 'Bind one ally to the living front',
      done: pacts > 0,
      tone: pacts > 0 ? 'good' : livingCapitals.length < 3 ? 'danger' : 'info',
      detail: pacts > 0 ? `${pacts} survival pact${pacts === 1 ? '' : 's'} active. Allied sight can keep the front from going dark.` : `${discoveredLiving}/3 civilizations contacted. ${alliedCapitalText}.`
    },
    {
      id: 'cleanse',
      label: 'Destroy a Deadwalker stronghold',
      done: deadStrongholdsDestroyed > 0,
      tone: deadStrongholdsDestroyed > 0 ? 'good' : knownStrongholds.length ? 'danger' : 'locked',
      detail: deadStrongholdsDestroyed > 0 ? `${deadStrongholdsDestroyed} stronghold${deadStrongholdsDestroyed === 1 ? '' : 's'} broken; nearby blight weakens when they fall.` : knownStrongholds.length ? `${knownStrongholds.length} revealed stronghold${knownStrongholds.length === 1 ? '' : 's'}: target bone pits before they multiply.` : 'Reveal bone pits, grave-forges, or necropolises to open a safe siege target.'
    },
    {
      id: 'vorgath',
      label: 'Kill Vorgath the Hollow Crown',
      done: state.flags.bossSlain,
      tone: state.flags.bossSlain ? 'good' : boss && isRevealed(state, boss.x, boss.y) ? 'danger' : 'locked',
      detail: state.flags.bossSlain ? 'The Hollow Crown is dead. The portal can no longer reform under his command.' : boss && isRevealed(state, boss.x, boss.y) ? 'Vorgath is located. Leave a guard at home: when he falls, the horde turns on Olundar Prime. Bring ranged support, line infantry, and siege cover.' : 'Scout the eastern blight until Vorgath is visible.'
    },
    {
      id: 'portal',
      label: 'Shatter the Bone Portal',
      done: state.flags.portalDestroyed,
      tone: state.flags.portalDestroyed ? 'good' : state.flags.bossSlain ? 'danger' : 'locked',
      detail: state.flags.portalDestroyed ? 'The invasion is broken.' : state.flags.bossSlain ? 'Vorgath is dead. Commit onagers and veterans to finish the portal.' : portal && isRevealed(state, portal.x, portal.y) ? 'Portal found, but it will reform until Vorgath is killed.' : 'Find the portal and kill Vorgath before the final assault.'
    }
  ];
  const completed = operations.filter((operation) => operation.done).length;
  return {
    title: 'Siege Operations',
    summary: siegeOperationSummary(state, operations),
    visible: state.status === 'playing' && (state.turn > 6 || state.flags.firstDeadwalkerSeen || state.flags.firstAllySeen || workshopReady || onagerQueued || onagerReady),
    completed,
    total: operations.length,
    operations
  };
}

function siegeOperationSummary(state, operations) {
  const next = operations.find((operation) => !operation.done && operation.tone !== 'locked') || operations.find((operation) => !operation.done);
  if (!next) return 'All siege operations are complete. Finish the campaign state and prepare a fresh war.';
  if (state.flags.firstDeadwalkerSeen) return `Deadwalker pressure is confirmed. Next operation: ${next.label}.`;
  if (state.flags.firstAllySeen) return `The living world is in reach. Next operation: ${next.label}.`;
  return `Once the opening is stable, shift from survival to victory. Next operation: ${next.label}.`;
}

export function getCrisisCouncil(state) {
  normalizeCampaignState(state);
  const events = [
    ...Object.values(CRISIS_EVENTS)
      .filter((event) => crisisIsAvailable(state, event.id))
      .map((event) => crisisEventView(state, event)),
    ...activeCrisisAftermath(state).map((item) => crisisAftermathEventView(state, item))
  ];
  const history = state.crises.history
    .filter((record) => state.turn - record.turn <= 4)
    .slice(0, 3);
  return {
    title: 'Crisis Council',
    summary: crisisCouncilSummary(events, history),
    visible: state.status === 'playing' && (events.length > 0 || history.length > 0),
    events,
    history
  };
}

export function resolveCrisis(state, crisisId, choiceId) {
  normalizeCampaignState(state);
  const event = CRISIS_EVENTS[crisisId];
  if (!event) {
    const aftermathItem = activeCrisisAftermath(state).find((item) => item.eventId === crisisId);
    return aftermathItem ? resolveCrisisAftermath(state, aftermathItem, choiceId) : { ok: false, reason: 'Unknown crisis.' };
  }
  if (state.crises.resolved[crisisId]) return { ok: false, reason: 'That crisis has already been settled.' };
  if (!crisisIsAvailable(state, crisisId)) return { ok: false, reason: 'That crisis is not active.' };
  const choice = event.choices.find((entry) => entry.id === choiceId);
  if (!choice) return { ok: false, reason: 'Unknown crisis ruling.' };
  const resources = state.factions.olundar.resources;
  if (!canAfford(resources, choice.cost)) return { ok: false, reason: `Need ${formatCost(missingCost(resources, choice.cost))}.` };

  payCost(resources, choice.cost);
  const outcome = applyCrisisOutcome(state, crisisId, choiceId);
  state.crises.resolved[crisisId] = choiceId;
  scheduleCrisisAftermath(state, crisisId, choiceId);
  state.crises.history.unshift({
    turn: state.turn,
    crisisId,
    crisisName: event.name,
    choiceId,
    choiceName: choice.name,
    outcome: outcome.text,
    tone: outcome.tone
  });
  state.crises.history = state.crises.history.slice(0, 8);
  addMessage(state, `${event.name}: ${outcome.text}`, outcome.tone);
  updateVisibility(state);
  return { ok: true, reason: outcome.text, outcome };
}

function crisisCouncilSummary(events, history) {
  if (events.length > 1) return `${events.length} rulings wait for Olundar's council. Spend scarce stores where the long war needs it most.`;
  if (events.length === 1) return `${events[0].name} needs a ruling before the campaign front moves again.`;
  if (history.length) return 'Recent rulings are still shaping the living front.';
  return 'No emergency rulings require attention.';
}

function crisisEventView(state, event, options = {}) {
  const resources = state.factions.olundar.resources;
  return {
    id: event.id,
    name: event.name,
    tone: event.tone,
    label: options.label || event.label || crisisLabel(event.tone),
    text: event.text,
    choices: event.choices.map((choice) => {
      const affordable = canAfford(resources, choice.cost);
      return {
        id: choice.id,
        name: choice.name,
        text: choice.text,
        cost: choice.cost,
        costText: formatCost(choice.cost),
        preview: choice.preview || CRISIS_OUTCOME_PREVIEWS[event.id]?.[choice.id] || 'This ruling has immediate campaign consequences.',
        disabled: !affordable,
        disabledReason: affordable ? '' : `Need ${formatCost(missingCost(resources, choice.cost))}.`
      };
    })
  };
}

function crisisLabel(tone) {
  if (tone === 'danger') return 'Urgent';
  if (tone === 'good') return 'Council';
  return 'Open';
}

function activeCrisisAftermath(state) {
  return state.crises.aftermath.queue.filter((item) => {
    const event = CRISIS_AFTERMATH_EVENTS[item.eventId];
    return event && item.dueTurn <= state.turn && !state.crises.aftermath.resolved[item.eventId];
  });
}

function crisisAftermathEventView(state, item) {
  const event = CRISIS_AFTERMATH_EVENTS[item.eventId];
  const source = CRISIS_EVENTS[item.crisisId];
  const sourceChoice = source?.choices.find((choice) => choice.id === item.choiceId);
  return crisisEventView(state, {
    ...event,
    text: `${event.text} Earlier ruling: ${sourceChoice?.name || item.choiceId}.`
  }, { label: event.label || 'Aftermath' });
}

function scheduleCrisisAftermath(state, crisisId, choiceId) {
  const event = Object.values(CRISIS_AFTERMATH_EVENTS).find((entry) => entry.crisisId === crisisId);
  if (!event || state.crises.aftermath.resolved[event.id]) return;
  const existing = state.crises.aftermath.queue.find((item) => item.eventId === event.id);
  const item = {
    eventId: event.id,
    crisisId,
    choiceId,
    dueTurn: state.turn + event.delay
  };
  if (existing) Object.assign(existing, item);
  else state.crises.aftermath.queue.push(item);
}

function resolveCrisisAftermath(state, item, choiceId) {
  const event = CRISIS_AFTERMATH_EVENTS[item.eventId];
  if (!event || state.crises.aftermath.resolved[item.eventId]) return { ok: false, reason: 'That aftermath has already been settled.' };
  if (!activeCrisisAftermath(state).some((active) => active.eventId === item.eventId)) return { ok: false, reason: 'That aftermath is not active.' };
  const choice = event.choices.find((entry) => entry.id === choiceId);
  if (!choice) return { ok: false, reason: 'Unknown aftermath ruling.' };
  const resources = state.factions.olundar.resources;
  if (!canAfford(resources, choice.cost)) return { ok: false, reason: `Need ${formatCost(missingCost(resources, choice.cost))}.` };

  payCost(resources, choice.cost);
  const outcome = applyCrisisAftermathOutcome(state, item, choiceId);
  state.crises.aftermath.resolved[item.eventId] = choiceId;
  state.crises.aftermath.queue = state.crises.aftermath.queue.filter((queued) => queued.eventId !== item.eventId);
  state.crises.history.unshift({
    turn: state.turn,
    crisisId: item.eventId,
    crisisName: event.name,
    choiceId,
    choiceName: choice.name,
    outcome: outcome.text,
    tone: outcome.tone
  });
  state.crises.history = state.crises.history.slice(0, 8);
  addMessage(state, `${event.name}: ${outcome.text}`, outcome.tone);
  updateVisibility(state);
  return { ok: true, reason: outcome.text, outcome };
}

function crisisIsAvailable(state, crisisId) {
  if (state.status !== 'playing' || state.crises.resolved[crisisId]) return false;
  const resources = state.factions.olundar.resources;
  const discoveredLiving = discoveredLivingFactions(state).length;
  if (crisisId === 'refugeeCaravan') return state.turn >= 5 && (state.flags.firstAllySeen || discoveredLiving > 0);
  if (crisisId === 'famineStores') return state.turn >= 4 && (resources.food || 0) <= 35;
  if (crisisId === 'cityRaid') return state.turn >= 6 && Boolean(state.flags.firstDeadwalkerSeen || knownDeadwalkerThreat(state));
  if (crisisId === 'emergencyCouncil') return state.turn >= 8 && discoveredLiving >= 2;
  return false;
}

function applyCrisisOutcome(state, crisisId, choiceId) {
  if (crisisId === 'refugeeCaravan' && choiceId === 'shelter') {
    adjustOlundarPopulation(state, 6);
    adjustOlundarMorale(state, 1);
    gainResources(state.factions.olundar.resources, { influence: 1 });
    return { tone: 'good', text: 'Olundar shelters the caravan; new hands join the city and morale rises.' };
  }
  if (crisisId === 'refugeeCaravan' && choiceId === 'escort') {
    const contacts = adjustKnownLivingRelations(state, 6);
    gainResources(state.factions.olundar.resources, { influence: 1 });
    return { tone: 'good', text: contacts ? 'Escorted refugees improve trust across the living front.' : 'The escort impresses border envoys and raises Olundar influence.' };
  }
  if (crisisId === 'refugeeCaravan' && choiceId === 'levy') {
    adjustOlundarPopulation(state, 2);
    const unit = spawnOlundarUnitAtCapital(state, 'spearGuard', 'Refugee Oath-Spear');
    return { tone: unit ? 'good' : 'info', text: unit ? 'A refugee spear guard joins the line near Olundar Prime.' : 'The levy forms local reserves, but no open muster ground was found.' };
  }
  if (crisisId === 'famineStores' && choiceId === 'ration') {
    gainResources(state.factions.olundar.resources, { food: 24 });
    adjustOlundarMorale(state, -1);
    return { tone: 'danger', text: 'Strict rationing preserves grain, but the city feels the strain.' };
  }
  if (crisisId === 'famineStores' && choiceId === 'buyGrain') {
    gainResources(state.factions.olundar.resources, { food: 36 });
    adjustOlundarMorale(state, 1);
    return { tone: 'good', text: 'Purchased grain refills the stores and calms the streets.' };
  }
  if (crisisId === 'famineStores' && choiceId === 'frontierForage') {
    gainResources(state.factions.olundar.resources, { food: 18 });
    const unit = spawnOlundarUnitAtCapital(state, 'scout', 'Forage Runner');
    return { tone: 'info', text: unit ? 'Foragers return with food and a runner who can scout the frontier.' : 'Foragers return with food, though no open muster ground was found.' };
  }
  if (crisisId === 'cityRaid' && choiceId === 'nightWatch') {
    const fortified = reinforceOlundarHoldings(state, 10, 4);
    return { tone: 'good', text: fortified ? 'Night watches harden Olundar holdings before the raid lands.' : 'Night watches organize reserves, but no holdings were available to reinforce.' };
  }
  if (crisisId === 'cityRaid' && choiceId === 'evacuate') {
    adjustOlundarPopulation(state, -4);
    gainResources(state.factions.olundar.resources, { food: 12 });
    adjustOlundarMorale(state, 1);
    return { tone: 'info', text: 'The outskirts empty into the walls; stores and morale recover at a population cost.' };
  }
  if (crisisId === 'cityRaid' && choiceId === 'counterRaid') {
    const unit = spawnOlundarUnitAtCapital(state, 'spearGuard', 'Gate Counter-Raid');
    gainResources(state.factions.olundar.resources, { influence: 1 });
    return { tone: unit ? 'good' : 'info', text: unit ? 'A spear guard seizes the initiative and the city rallies behind them.' : 'The counter-raid becomes a reserve patrol, but no open muster ground was found.' };
  }
  if (crisisId === 'emergencyCouncil' && choiceId === 'coalitionEnvoys') {
    const contacts = adjustKnownLivingRelations(state, 8);
    adjustOlundarMorale(state, 1);
    return { tone: 'good', text: contacts ? 'Envoys steady the living front and restore confidence at home.' : 'The envoys steady Olundar, though no contacted faction could answer yet.' };
  }
  if (crisisId === 'emergencyCouncil' && choiceId === 'warLevy') {
    adjustOlundarPopulation(state, -2);
    gainResources(state.factions.olundar.resources, { influence: 1 });
    const unit = spawnOlundarUnitAtCapital(state, 'legionary', 'Emergency Legionary');
    return { tone: unit ? 'good' : 'info', text: unit ? 'An emergency legionary musters near the capital for the coming war.' : 'The levy raises influence and reserves, but no open muster ground was found.' };
  }
  if (crisisId === 'emergencyCouncil' && choiceId === 'fortifyGates') {
    const fortified = reinforceOlundarHoldings(state, 12, 6);
    return { tone: 'good', text: fortified ? 'The council hardens gates, towers, and frontier walls for the siege season.' : 'The council prepares fortification plans, but no holdings were available to reinforce.' };
  }
  return { tone: 'info', text: 'The ruling is recorded.' };
}

function applyCrisisAftermathOutcome(state, item, choiceId) {
  const origin = missionOriginFromRuling(item, choiceId);
  if (item.eventId === 'refugeeAftermath' && choiceId === 'settleOaths') {
    adjustOlundarPopulation(state, 3);
    adjustOlundarMorale(state, 1);
    const contacts = recordKnownFactionMemory(state, 'promise', 'Refugees Settled', 'Olundar settled displaced families into homes and road crews instead of using them as leverage.', 1);
    return { tone: 'good', text: contacts ? 'Settled refugee oaths raise morale and reassure known living courts.' : 'Settled refugee oaths raise morale inside Olundar.' };
  }
  if (item.eventId === 'refugeeAftermath' && choiceId === 'frontierFamilies') {
    const unit = spawnOlundarUnitAtCapital(state, 'scout', 'Frontier Family Guide');
    const contacts = adjustKnownLivingRelations(state, 3);
    recordKnownFactionMemory(state, 'promise', 'Frontier Families Sponsored', 'Olundar sponsored displaced families as guides instead of abandoning them.', 1);
    addAftermathMission(state, {
      ...origin,
      type: 'escort',
      name: 'Escort Frontier Families',
      text: 'Move a scout or cavalry unit to the marked road camp so the sponsored families can travel safely.',
      required: 'recon',
      tone: 'info',
      site: 'Road camp',
      chainTag: 'frontierFamilies',
      chainStep: 1,
      chainLimit: 2,
      routeName: 'Frontier Family Route',
      rewardText: 'Completing it grants influence, steadies morale, and may reveal the next safe-mile camp.'
    });
    return { tone: unit ? 'good' : 'info', text: unit ? 'Frontier families send a guide to Olundar and improve trust on the living front.' : contacts ? 'Frontier families improve trust, though no open muster ground was found.' : 'Frontier families become border contacts, though no open muster ground was found.' };
  }
  if (item.eventId === 'refugeeAftermath' && choiceId === 'ignorePetitions') {
    adjustOlundarMorale(state, -1);
    const contacts = recordKnownFactionMemory(state, 'grievance', 'Refugee Petitions Ignored', 'Olundar left refugee petitions unanswered after the first emergency ruling.', 1);
    return { tone: 'danger', text: contacts ? 'Ignored refugee petitions hurt morale and spread grievances among known factions.' : 'Ignored refugee petitions hurt morale inside Olundar.' };
  }
  if (item.eventId === 'granaryAftermath' && choiceId === 'openStores') {
    adjustOlundarMorale(state, 2);
    return { tone: 'good', text: 'Open festival stores calm the hunger panic and restore public confidence.' };
  }
  if (item.eventId === 'granaryAftermath' && choiceId === 'grainContract') {
    const contacts = adjustKnownLivingRelations(state, 3);
    recordKnownFactionMemory(state, 'promise', 'Grain Contract Signed', 'Olundar bound merchants and allies to a public grain contract after famine pressure.', 1);
    return { tone: 'good', text: contacts ? 'The grain contract steadies markets and improves known-faction trust.' : 'The grain contract steadies Olundar markets.' };
  }
  if (item.eventId === 'granaryAftermath' && choiceId === 'hardLabor') {
    gainResources(state.factions.olundar.resources, { wood: 18 });
    adjustOlundarMorale(state, -1);
    const contacts = recordKnownFactionMemory(state, 'grievance', 'Famine Labor Ordered', 'Olundar used hunger as leverage for emergency labor after famine pressure.', 1);
    return { tone: 'danger', text: contacts ? 'Hard labor fills timber yards, but morale falls and grievances spread.' : 'Hard labor fills timber yards, but morale falls.' };
  }
  if (item.eventId === 'raidAftermath' && choiceId === 'repairStreets') {
    const fortified = reinforceOlundarHoldings(state, 8, 3);
    adjustOlundarMorale(state, 1);
    addAftermathMission(state, {
      ...origin,
      type: 'repair',
      name: 'Repair the Raid Roads',
      text: 'Move an engineer to the marked street scar to finish repairs before raiders exploit it again.',
      required: 'engineer',
      tone: 'info',
      site: 'Raid scar',
      rewardText: 'Completing it reinforces Olundar holdings and raises morale.'
    });
    return { tone: 'good', text: fortified ? 'Street repairs harden Olundar holdings and steady frightened households.' : 'Street repairs steady frightened households, though no holdings were available to reinforce.' };
  }
  if (item.eventId === 'raidAftermath' && choiceId === 'huntRaiders') {
    const unit = spawnOlundarUnitAtCapital(state, 'cavalry', 'Road Vengeance Patrol');
    gainResources(state.factions.olundar.resources, { influence: 1 });
    addAftermathMission(state, {
      ...origin,
      type: 'raid',
      name: 'Break the Raider Trail',
      text: 'Move a combat unit to the marked trailhead to scatter raiders before they return.',
      required: 'combat',
      tone: 'danger',
      site: 'Raider trailhead',
      chainTag: 'raiderTrail',
      chainStep: 1,
      chainLimit: 2,
      routeName: 'Raider Trail',
      rewardText: 'Completing it grants gold, influence, field experience, and may reveal the raider camp.'
    });
    return { tone: unit ? 'good' : 'info', text: unit ? 'A cavalry patrol hunts the road raiders and gives Olundar new influence.' : 'The hunt raises influence, but no open muster ground was found.' };
  }
  if (item.eventId === 'raidAftermath' && choiceId === 'blameOutskirts') {
    adjustOlundarPopulation(state, -2);
    adjustOlundarMorale(state, -1);
    const contacts = recordKnownFactionMemory(state, 'grievance', 'Outskirts Blamed', 'Olundar blamed outer households for raid losses instead of repairing the damage.', 1);
    return { tone: 'danger', text: contacts ? 'Blaming the outskirts preserves stores, but population, morale, and living-faction trust fall.' : 'Blaming the outskirts preserves stores, but population and morale fall.' };
  }
  if (item.eventId === 'councilAftermath' && choiceId === 'publishAccords') {
    const contacts = adjustKnownLivingRelations(state, 5);
    recordKnownFactionMemory(state, 'promise', 'Emergency Accords Published', 'Olundar publicly honored emergency-council commitments to the living front.', 2);
    adjustOlundarMorale(state, 1);
    addAftermathMission(state, {
      ...origin,
      type: 'accord',
      name: 'Carry the Accord Tablets',
      text: 'Move a scout or cavalry unit to the marked envoy road to prove the accords are more than speeches.',
      required: 'recon',
      tone: 'good',
      site: 'Envoy road camp',
      chainTag: 'accordRoad',
      chainStep: 1,
      chainLimit: 2,
      routeName: 'Accord Road',
      rewardText: 'Completing it improves known-faction trust, grants influence, and may reveal a waystation.'
    });
    return { tone: 'good', text: contacts ? 'Published accords raise morale and bind known factions closer to Olundar.' : 'Published accords raise morale, though no known faction can answer yet.' };
  }
  if (item.eventId === 'councilAftermath' && choiceId === 'drillVeterans') {
    const unit = spawnOlundarUnitAtCapital(state, 'legionary', 'Council Veteran');
    adjustOlundarMorale(state, 1);
    return { tone: unit ? 'good' : 'info', text: unit ? 'Council urgency becomes a veteran legionary and steadier morale.' : 'Council urgency steadies morale, but no open muster ground was found.' };
  }
  if (item.eventId === 'councilAftermath' && choiceId === 'delayCommitments') {
    const contacts = recordKnownFactionMemory(state, 'grievance', 'Emergency Commitments Delayed', 'Olundar delayed public commitments after the emergency council demanded proof.', 2);
    adjustKnownLivingRelations(state, -3);
    return { tone: 'danger', text: contacts ? 'Delayed commitments preserve options but sour known factions.' : 'Delayed commitments preserve options, but the council records the hesitation.' };
  }
  return { tone: 'info', text: 'The aftermath ruling is recorded.' };
}

function missionOriginFromRuling(item, choiceId) {
  const event = CRISIS_AFTERMATH_EVENTS[item.eventId];
  const choice = event?.choices.find((entry) => entry.id === choiceId);
  const source = CRISIS_EVENTS[item.crisisId];
  const sourceChoice = source?.choices.find((entry) => entry.id === item.choiceId);
  return {
    originEventId: item.eventId || '',
    originChoiceId: choiceId || '',
    originLabel: choice?.name || event?.name || 'Aftermath Ruling',
    originSourceLabel: sourceChoice ? `After ${sourceChoice.name}` : ''
  };
}

function recordKnownFactionMemory(state, type, label, detail, amount = 1) {
  let count = 0;
  for (const factionId of discoveredLivingFactions(state)) {
    recordDiplomaticMemory(state, factionId, type, label, detail, amount);
    count += 1;
  }
  return count;
}

function addAftermathMission(state, config) {
  normalizeCampaignState(state);
  const target = chooseAftermathMissionTarget(state, config.required);
  if (!target) return null;
  return appendAftermathMission(state, config, target);
}

function appendAftermathMission(state, config, target) {
  const tile = tileAt(state, target.x, target.y);
  const mission = {
    id: nextId(state, 'm'),
    type: config.type,
    name: config.name,
    text: config.text,
    required: config.required || 'any',
    tone: config.tone || 'info',
    site: config.site || missionSiteName(config.type),
    terrain: tile?.terrain || config.terrain || null,
    x: target.x,
    y: target.y,
    originX: target.originX ?? null,
    originY: target.originY ?? null,
    radius: 0,
    chainTag: config.chainTag || null,
    chainStep: config.chainStep || (config.chainTag ? 1 : 0),
    chainLimit: config.chainLimit || 0,
    routeName: config.routeName || '',
    originEventId: config.originEventId || null,
    originChoiceId: config.originChoiceId || null,
    originLabel: config.originLabel || '',
    originSourceLabel: config.originSourceLabel || '',
    createdTurn: state.turn,
    completedTurn: null,
    rewardText: config.rewardText || ''
  };
  state.crises.missions.push(mission);
  state.crises.missions = state.crises.missions.slice(-12);
  return mission;
}

function chooseAftermathMissionTarget(state, required = 'any') {
  const unit = missionPreferredUnit(state, required);
  if (!unit) return null;
  const preferred = required === 'combat' ? { x: unit.x + 2, y: unit.y } : { x: unit.x, y: unit.y - 1 };
  const options = neighbors4(unit.x, unit.y)
    .filter((tile) => missionTileIsUsable(state, unit, tile.x, tile.y))
    .filter((tile) => !activeMissionAt(state, tile.x, tile.y))
    .sort((a, b) => manhattan(a.x, a.y, preferred.x, preferred.y) - manhattan(b.x, b.y, preferred.x, preferred.y));
  const target = options[0] || null;
  return target ? { x: target.x, y: target.y, originX: unit.x, originY: unit.y } : null;
}

function missionPreferredUnit(state, required) {
  const units = state.units.filter((unit) => unit.faction === 'olundar');
  const eligible = units.filter((unit) => unitCanCompleteMission(unit, { required }));
  return eligible.find((unit) => !unit.hasActed) || eligible[0] || units.find((unit) => !unit.hasActed) || units[0] || null;
}

function missionTileIsUsable(state, unit, x, y) {
  const tile = tileAt(state, x, y);
  if (!tile || !TERRAIN[tile.terrain].passable || tile.terrain === 'blight') return false;
  if (!isRevealed(state, x, y)) return false;
  const occupant = unitAt(state, x, y);
  if (occupant && occupant.id !== unit.id) return false;
  const building = buildingAt(state, x, y);
  return !building || !isEnemy(state, unit.faction, building.faction);
}

function activeMissionAt(state, x, y, excludeId = null) {
  return state.crises.missions.some((mission) => !mission.completedTurn && mission.id !== excludeId && mission.x === x && mission.y === y);
}

function chooseMissionChainTarget(state, mission, unit) {
  const def = getUnitDef(unit);
  if (!def) return null;
  const originX = Number.isFinite(mission.originX) ? mission.originX : unit.x;
  const originY = Number.isFinite(mission.originY) ? mission.originY : unit.y;
  let dx = Math.sign(mission.x - originX);
  let dy = Math.sign(mission.y - originY);
  if (dx && dy) {
    if (Math.abs(mission.x - originX) >= Math.abs(mission.y - originY)) dy = 0;
    else dx = 0;
  }
  if (!dx && !dy) dx = mission.type === 'raid' ? 1 : 0;
  if (!dx && !dy) dy = -1;

  const candidates = [];
  const pushCandidate = (x, y) => {
    const tile = tileAt(state, x, y);
    if (!tile || candidates.includes(tile)) return;
    candidates.push(tile);
  };
  const perpendicular = dx ? [{ x: 0, y: 1 }, { x: 0, y: -1 }] : [{ x: 1, y: 0 }, { x: -1, y: 0 }];
  for (const distance of [2, 3, 1, 4]) {
    pushCandidate(mission.x + dx * distance, mission.y + dy * distance);
    for (const offset of perpendicular) {
      pushCandidate(mission.x + dx * distance + offset.x, mission.y + dy * distance + offset.y);
    }
  }
  for (const tile of state.map.tiles) {
    const distance = manhattan(mission.x, mission.y, tile.x, tile.y);
    if (distance >= 1 && distance <= def.move) pushCandidate(tile.x, tile.y);
  }

  return candidates
    .filter((tile) => manhattan(unit.x, unit.y, tile.x, tile.y) > 0)
    .filter((tile) => missionTileIsUsable(state, unit, tile.x, tile.y))
    .filter((tile) => !activeMissionAt(state, tile.x, tile.y, mission.id))
    .filter((tile) => findPath(state, unit, tile.x, tile.y, def.move))
    .sort((a, b) => missionRouteTargetScore(a, mission, unit) - missionRouteTargetScore(b, mission, unit))[0] || null;
}

function missionRouteTargetScore(tile, mission, unit) {
  let score = manhattan(unit.x, unit.y, tile.x, tile.y);
  if (tile.road && mission.type !== 'raid') score -= 3;
  if (tile.terrain !== mission.terrain) score -= 1;
  if (mission.type === 'raid' && ['forest', 'hills', 'ruins'].includes(tile.terrain)) score -= 2;
  if (mission.type !== 'raid' && ['river', 'plains', 'ruins'].includes(tile.terrain)) score -= 1;
  return score;
}

function addMissionFollowUp(state, mission, unit) {
  if (!mission.chainTag || !mission.chainLimit || (mission.chainStep || 1) >= mission.chainLimit) return null;
  const target = chooseMissionChainTarget(state, mission, unit);
  if (!target) return null;
  const nextStep = (mission.chainStep || 1) + 1;
  const followUp = missionFollowUpConfig(mission, nextStep);
  return appendAftermathMission(state, followUp, { x: target.x, y: target.y, originX: mission.x, originY: mission.y });
}

function missionFollowUpConfig(mission, nextStep) {
  const base = {
    chainTag: mission.chainTag,
    chainStep: nextStep,
    chainLimit: mission.chainLimit,
    routeName: mission.routeName,
    originEventId: mission.originEventId,
    originChoiceId: mission.originChoiceId,
    originLabel: mission.originLabel,
    originSourceLabel: mission.originSourceLabel
  };
  if (mission.type === 'raid') {
    return {
      ...base,
      type: 'raid',
      name: 'Burn the Raider Camp',
      text: 'Move a combat unit to the spawned raider camp before the trail reforms.',
      required: 'combat',
      tone: 'danger',
      site: 'Raider camp',
      rewardText: 'Completing it grants extra gold, influence, field experience, and terrain supplies.'
    };
  }
  if (mission.type === 'accord') {
    return {
      ...base,
      type: 'accord',
      name: 'Mark the Accord Waystation',
      text: 'Move a scout or cavalry unit to the next waystation so envoys can keep the route open.',
      required: 'recon',
      tone: 'good',
      site: 'Accord waystation',
      rewardText: 'Completing it improves known-faction trust, grants influence, and claims terrain supplies.'
    };
  }
  return {
    ...base,
    type: 'escort',
    name: 'Secure the Safe Mile',
    text: 'Move a scout or cavalry unit to the next family camp to turn the route into a reliable corridor.',
    required: 'recon',
    tone: 'info',
    site: 'Safe-mile camp',
    rewardText: 'Completing it grants influence, steadies morale, and claims terrain supplies.'
  };
}

function updateAftermathMissions(state) {
  normalizeCampaignState(state);
  let completed = 0;
  for (const mission of state.crises.missions) {
    if (mission.completedTurn) continue;
    const unit = state.units.find((candidate) => (
      candidate.faction === 'olundar'
      && unitCanCompleteMission(candidate, mission)
      && manhattan(candidate.x, candidate.y, mission.x, mission.y) <= (mission.radius || 0)
    ));
    if (!unit) continue;
    completeAftermathMission(state, mission, unit);
    completed += 1;
  }
  return completed;
}

function unitCanCompleteMission(unit, mission) {
  const def = getUnitDef(unit);
  if (!def) return false;
  if (mission.required === 'engineer') return def.tags.includes('builder');
  if (mission.required === 'recon') return def.tags.includes('recon') || def.tags.includes('mounted');
  if (mission.required === 'combat') return !def.tags.includes('builder') && !def.tags.includes('siege');
  return true;
}

function completeAftermathMission(state, mission, unit) {
  mission.completedTurn = state.turn;
  mission.completedBy = unit.name;
  const outcome = applyAftermathMissionReward(state, mission, unit);
  const terrainOutcome = applyAftermathMissionTerrainReward(state, mission);
  const followUp = addMissionFollowUp(state, mission, unit);
  const followUpText = followUp ? `A follow-up marker opens at ${followUp.x},${followUp.y}: ${followUp.name}.` : '';
  mission.resultText = [outcome, terrainOutcome, followUpText].filter(Boolean).join(' ');
  addMessage(state, `${mission.name} completed by ${unit.name}: ${mission.resultText}`, 'good');
}

function applyAftermathMissionReward(state, mission, unit) {
  if (mission.type === 'repair') {
    reinforceOlundarHoldings(state, 6, 2);
    adjustOlundarMorale(state, 1);
    return 'Roads and holdings are repaired, and morale rises.';
  }
  if (mission.type === 'raid') {
    gainResources(state.factions.olundar.resources, { gold: 10, influence: 1 });
    grantXp(state, unit, 1);
    return 'The raider trail is broken for gold, influence, and field experience.';
  }
  if (mission.type === 'escort') {
    gainResources(state.factions.olundar.resources, { influence: 1 });
    adjustOlundarMorale(state, 1);
    return 'Families reach the safe road, raising morale and influence.';
  }
  if (mission.type === 'accord') {
    gainResources(state.factions.olundar.resources, { influence: 1 });
    adjustKnownLivingRelations(state, 2);
    recordKnownFactionMemory(state, 'fulfilled', 'Accord Route Carried', 'Olundar carried published accords onto the roads instead of leaving them in council chambers.', 1);
    return 'Envoys carry the accords forward, improving trust and influence.';
  }
  return 'The field task is resolved.';
}

function applyAftermathMissionTerrainReward(state, mission) {
  const tile = tileAt(state, mission.x, mission.y);
  if (!tile || !TERRAIN[tile.terrain]) return '';
  const resources = missionTerrainReward(tile);
  if (!Object.keys(resources).length) return '';
  gainResources(state.factions.olundar.resources, resources);
  const terrain = TERRAIN[tile.terrain];
  mission.terrain = tile.terrain;
  mission.terrainRewardText = `${terrain.name} site yields ${formatCost(resources)}${tile.road ? ' from roadside caches' : ''}.`;
  return mission.terrainRewardText;
}

function missionTerrainReward(tile) {
  const reward = {};
  if (tile.terrain === 'plains') reward.food = 8;
  else if (tile.terrain === 'forest') reward.wood = 10;
  else if (tile.terrain === 'hills') {
    reward.stone = 6;
    reward.iron = 3;
  } else if (tile.terrain === 'river') {
    reward.food = 10;
    reward.gold = 2;
  } else if (tile.terrain === 'marsh') {
    reward.food = 6;
    reward.wood = 4;
  } else if (tile.terrain === 'ruins') {
    reward.gold = 10;
    reward.influence = 1;
  }
  if (tile.road) reward.gold = (reward.gold || 0) + 4;
  return reward;
}

function discoveredLivingFactions(state) {
  return LIVING_DIPLOMACY_FACTIONS.filter((id) => state.factions[id]?.discovered);
}

function adjustKnownLivingRelations(state, amount) {
  let count = 0;
  for (const factionId of discoveredLivingFactions(state)) {
    const actor = state.factions.olundar;
    const target = state.factions[factionId];
    actor.relations[factionId] = clampRelation((actor.relations[factionId] ?? 0) + amount);
    target.relations.olundar = actor.relations[factionId];
    count += 1;
  }
  return count;
}

function adjustOlundarMorale(state, amount) {
  const resources = state.factions.olundar.resources;
  resources.morale = Math.max(0, Math.min(12, (resources.morale || 0) + amount));
  return resources.morale;
}

function adjustOlundarPopulation(state, amount) {
  const faction = state.factions.olundar;
  const housing = faction.housing || 1;
  faction.population = Math.max(1, Math.min(housing, (faction.population || 1) + amount));
  return faction.population;
}

function reinforceOlundarHoldings(state, hpGain, maxHpGain) {
  return reinforceFactionHoldings(state, 'olundar', hpGain, maxHpGain);
}

function reinforceFactionHoldings(state, factionId, hpGain, maxHpGain) {
  let count = 0;
  for (const building of state.buildings) {
    if (building.faction !== factionId || building.turnsLeft > 0) continue;
    if (!['city', 'outpost', 'watchtower', 'wall', 'barracks'].includes(building.type)) continue;
    building.maxHp += maxHpGain;
    building.hp = Math.min(building.maxHp, (building.hp || 0) + hpGain);
    count += 1;
  }
  return count;
}

// Veteran Cadre drills every new Olundaran company, however it comes to the banner.
function welcomeCompany(state, unit) {
  if (unit && hasLaurel(state, 'veteranCadre') && unitFights(unit)) grantXp(state, unit, UNIT_RANKS[1].minXp);
  return unit;
}

function spawnOlundarUnitAtCapital(state, unitType, name) {
  const capital = state.buildings.find((building) => building.faction === 'olundar' && building.type === 'city')
    || state.buildings.find((building) => building.faction === 'olundar');
  const origin = capital || { x: 7, y: 16 };
  const spawn = findSpawnNear(state, origin.x, origin.y, 'olundar');
  return spawn ? welcomeCompany(state, addUnit(state, unitType, 'olundar', spawn.x, spawn.y, { name })) : null;
}

// Where a first watchtower would guard the capital: open ground two tiles out, nearest the
// middle of the map, which is where the marches come from.
function watchSite(state) {
  const capital = olundarCapital(state);
  if (!capital || state.turn < WATCH_ADVICE_TURN) return null;
  if (state.buildings.some((b) => b.faction === 'olundar' && b.type === 'watchtower' && manhattan(b.x, b.y, capital.x, capital.y) <= 4)) return null;
  let best = null;
  for (let y = capital.y - 2; y <= capital.y + 2; y += 1) {
    for (let x = capital.x - 2; x <= capital.x + 2; x += 1) {
      if (manhattan(x, y, capital.x, capital.y) !== 2 || !canBuildOn(state, 'watchtower', x, y).ok) continue;
      const score = manhattan(x, y, MAP_WIDTH / 2, MAP_HEIGHT / 2);
      if (!best || score < best.score) best = { x, y, score };
    }
  }
  return best;
}
const WATCH_ADVICE_TURN = 5;

function homeIsBare(state) {
  const capital = olundarCapital(state);
  const later = raidConfigFor(state).later;
  const camp = state.deadwalker;
  if (!capital || !later || state.turn < later.first - 2 || (camp?.broken && !camp.lastMarch)) return false;
  const companies = state.units.filter((u) => u.faction === 'olundar' && u.type !== 'engineer' && u.type !== 'scout');
  return companies.length >= 6 && companies.filter((u) => manhattan(u.x, u.y, capital.x, capital.y) <= 5).length < 3;
}

function councilHeadline(state, knownDead) {
  if (state.status === 'won') return 'Victory Council';
  if (state.status === 'lost') return 'After-Action Council';
  if ((state.factions.olundar.resources.morale || 0) <= 3) return 'Morale Crisis';
  if (knownDead?.score >= 18) return 'Deadwalker Surge';
  if (!state.flags.firstAllySeen) return 'First Orders';
  if (!state.flags.firstDeadwalkerSeen) return 'Expansion Council';
  return 'War Council';
}

function knownDeadwalkerThreat(state) {
  const knownUnits = state.units.filter((unit) => unit.faction === 'dead' && isRevealed(state, unit.x, unit.y)).length;
  const knownBuildings = state.buildings.filter((building) => building.faction === 'dead' && isRevealed(state, building.x, building.y)).length;
  if (!knownUnits && !knownBuildings && !state.flags.firstDeadwalkerSeen) return null;
  const score = knownUnits + knownBuildings * 3 + state.map.tiles.filter((tile) => tile.terrain === 'blight' && isRevealed(state, tile.x, tile.y)).length * 0.2;
  const label = score >= 18 ? 'Severe' : score >= 8 ? 'Rising' : 'Sighted';
  return { knownUnits, knownBuildings, score, label };
}

export function getDeadwalkerCampaign(state) {
  normalizeCampaignState(state);
  const camp = state.deadwalker;
  const config = marchConfigFor(state);
  const capital = olundarCapital(state);
  const marchers = state.units.filter((unit) => unit.faction === 'dead' && unit.march);
  const visibleMarchers = marchers.filter((unit) => isRevealed(state, unit.x, unit.y));
  const closest = capital
    ? visibleMarchers
      .map((unit) => ({ unit, distance: manhattan(unit.x, unit.y, capital.x, capital.y) }))
      .sort((a, b) => a.distance - b.distance)[0]
    : null;
  const turnsToMarch = Math.max(0, camp.nextMarchTurn - state.turn);
  const nextSize = marchSizeFor(state, config, camp);
  const stage = camp.menace >= 28 ? 'Onslaught' : camp.menace >= 12 ? 'Marching' : 'Gathering';
  const imminent = state.status === 'playing' && turnsToMarch <= 1 && state.turn + 1 >= config.firstTurn;
  const summary = camp.marchesSent
    ? `${camp.marchesSent} march${camp.marchesSent === 1 ? '' : 'es'} sent. ${marchers.length} dead now hunt Olundar Prime.`
    : `The Hollow Crown is gathering its first march on Olundar (about turn ${camp.nextMarchTurn}).`;
  return {
    menace: camp.menace,
    stage,
    marchesSent: camp.marchesSent,
    nextMarchTurn: camp.nextMarchTurn,
    turnsToMarch,
    nextSize,
    imminent,
    marchingCount: marchers.length,
    revealedMarchingCount: visibleMarchers.length,
    closest: closest ? { name: closest.unit.name, distance: closest.distance, x: closest.unit.x, y: closest.unit.y } : null,
    raid: getBarrowRaid(state),
    waves: getMarchWaves(state),
    broken: Boolean(state.flags.bossSlain),
    // Vorgath fell this turn and the horde has not turned yet.
    breaking: Boolean(state.flags.bossSlain) && !camp.broken && state.status === 'playing',
    lastMarch: camp.lastMarch ? { nights: portalNightsLeft(state), turnsLeft: Math.max(1, camp.lastMarch.next - state.turn), marching: marchers.length } : null,
    remaining: state.units.filter((unit) => unit.faction === 'dead').length,
    dusk: config.dusk || 0,
    longNight: longNightLevel(state, config),
    summary
  };
}

function revealedPercent(state) {
  return (state.revealed.filter(Boolean).length / state.revealed.length) * 100;
}

function hasOperationalBuilding(state, type) {
  return state.buildings.some((building) => building.faction === 'olundar' && building.type === type && building.turnsLeft <= 0);
}

export function tileAt(state, x, y) {
  if (!inBounds(x, y)) return null;
  return state.map.tiles[idx(x, y)];
}

export function unitAt(state, x, y, options = {}) {
  return state.units.find((unit) => unit.x === x && unit.y === y && (!options.faction || unit.faction === options.faction));
}

export function unitsAt(state, x, y) {
  return state.units.filter((unit) => unit.x === x && unit.y === y);
}

export function buildingAt(state, x, y, options = {}) {
  return state.buildings.find((building) => building.x === x && building.y === y && (!options.faction || building.faction === options.faction));
}

export function getUnitDef(unitOrType) {
  const type = typeof unitOrType === 'string' ? unitOrType : unitOrType.type;
  return UNIT_TYPES[type];
}

export function getBuildingDef(buildingOrType) {
  const type = typeof buildingOrType === 'string' ? buildingOrType : buildingOrType.type;
  return BUILDING_TYPES[type];
}

export function isEnemy(state, factionA, factionB) {
  if (factionA === factionB) return false;
  if (factionA === 'dead' || factionB === 'dead') return true;
  return Boolean(state.factions[factionA]?.atWar?.[factionB] || state.factions[factionB]?.atWar?.[factionA]);
}

export function isAllyForVision(state, faction) {
  if (faction === 'olundar') return true;
  return Boolean(state.factions.olundar.pacts?.[faction]);
}

export function isVisible(state, x, y) {
  return inBounds(x, y) && state.visible[idx(x, y)];
}

export function isRevealed(state, x, y) {
  return inBounds(x, y) && state.revealed[idx(x, y)];
}

export function getStrategicMapLens(state, lensId = 'normal') {
  normalizeCampaignState(state);
  const id = MAP_LENSES[lensId] ? lensId : 'normal';
  const lens = MAP_LENSES[id];
  const tiles = [];
  const markers = [];
  if (id === 'normal') return { ...lens, tiles, markers };

  const seenTiles = new Set();
  const pushTile = (tile, kind, tone, strength = 1) => {
    if (!isRevealed(state, tile.x, tile.y)) return;
    const key = `${tile.x},${tile.y},${kind},${tone}`;
    if (seenTiles.has(key)) return;
    seenTiles.add(key);
    tiles.push({
      x: tile.x,
      y: tile.y,
      kind,
      tone,
      strength,
      visible: isVisible(state, tile.x, tile.y)
    });
  };
  const pushMarker = (item, kind, tone) => {
    if (!isRevealed(state, item.x, item.y)) return;
    markers.push({
      x: item.x,
      y: item.y,
      kind,
      tone,
      visible: isVisible(state, item.x, item.y),
      name: item.name || BUILDING_TYPES[item.type]?.name || UNIT_TYPES[item.type]?.name || kind,
      site: item.site || '',
      type: item.type || '',
      completed: Boolean(item.completed),
      chainStep: item.chainStep || 0,
      chainLimit: item.chainLimit || 0
    });
  };

  if (id === 'blight') {
    for (const tile of state.map.tiles) {
      if (tile.terrain === 'blight' || tile.blight > 0) pushTile(tile, 'blight', 'dead', Math.max(0.35, Math.min(1, (tile.blight || 4) / 9)));
    }
    for (const building of state.buildings.filter((item) => item.faction === 'dead')) pushMarker(building, 'deadwork', 'dead');
    for (const unit of state.units.filter((item) => item.faction === 'dead')) pushMarker(unit, 'deadwalker', 'dead');
  } else if (id === 'roads') {
    for (const tile of state.map.tiles) {
      if (tile.road) pushTile(tile, 'road', 'roads', 1);
    }
    for (const building of state.buildings.filter((item) => item.faction === 'olundar' && ['city', 'outpost', 'road'].includes(item.type))) pushMarker(building, 'logistics', 'roads');
  } else if (id === 'supply') {
    for (const tile of state.map.tiles) {
      if (TERRAIN[tile.terrain].passable && tile.terrain !== 'blight' && isTileSupplied(state, tile.x, tile.y)) pushTile(tile, 'supply', 'supply', 1);
    }
    for (const building of state.buildings.filter((item) => item.faction === 'olundar' && ['city', 'outpost', 'road'].includes(item.type))) pushMarker(building, 'supplyNode', 'supply');
  } else if (id === 'alliance') {
    const sources = visionSourcesFor(state).filter((source) => source.faction !== 'olundar');
    for (const tile of state.map.tiles) {
      const source = sources.find((item) => manhattan(item.x, item.y, tile.x, tile.y) <= item.sight);
      if (source) pushTile(tile, 'allianceVision', source.faction, 1);
    }
    for (const unit of state.units.filter((item) => item.faction !== 'olundar' && isAllyForVision(state, item.faction))) pushMarker(unit, 'allyUnit', itemTone(unit));
    for (const building of state.buildings.filter((item) => item.faction !== 'olundar' && isAllyForVision(state, item.faction))) pushMarker(building, 'allyHolding', itemTone(building));
  } else if (id === 'missions') {
    const recentWindow = Math.max(0, state.turn - 4);
    for (const mission of state.crises.missions.filter((item) => !item.completedTurn || item.completedTurn >= recentWindow)) {
      const tile = tileAt(state, mission.x, mission.y);
      if (!tile) continue;
      const tone = mission.completedTurn ? 'supply' : mission.tone === 'danger' ? 'dead' : 'mission';
      pushTile(tile, mission.completedTurn ? 'missionComplete' : 'missionTarget', tone, mission.completedTurn ? 0.6 : 1);
      pushMarker({
        x: mission.x,
        y: mission.y,
        name: mission.completedTurn ? `${mission.name} complete` : `${mission.site || missionSiteName(mission.type)}: ${mission.name}`,
        site: mission.site || missionSiteName(mission.type),
        type: mission.type,
        completed: Boolean(mission.completedTurn),
        chainStep: mission.chainStep || 0,
        chainLimit: mission.chainLimit || 0
      }, mission.completedTurn ? 'missionComplete' : 'missionTarget', tone);
    }
  }

  return { ...lens, tiles, markers };
}

function itemTone(item) {
  return item.faction || 'alliance';
}

function visionSourcesFor(state) {
  const visionSources = [];
  for (const unit of state.units) {
    if (isAllyForVision(state, unit.faction)) {
      const def = getUnitDef(unit);
      const tile = tileAt(state, unit.x, unit.y);
      const bonus = tile ? Math.max(-1, TERRAIN[tile.terrain].sight || 0) : 0;
      visionSources.push({ x: unit.x, y: unit.y, sight: Math.max(1, def.sight + bonus), faction: unit.faction, kind: 'unit', name: unit.name });
    }
  }
  for (const building of state.buildings) {
    if (isAllyForVision(state, building.faction) && building.turnsLeft <= 0) {
      const def = getBuildingDef(building);
      const tile = tileAt(state, building.x, building.y);
      const bonus = tile?.terrain === 'hills' ? 1 : 0;
      visionSources.push({ x: building.x, y: building.y, sight: def.vision + bonus + (building.upgraded || 0), faction: building.faction, kind: 'building', name: building.name });
    }
  }
  return visionSources;
}

export function updateVisibility(state) {
  state.visible = Array(MAP_WIDTH * MAP_HEIGHT).fill(false);
  const visionSources = visionSourcesFor(state);
  for (const source of visionSources) {
    revealRadius(state, source.x, source.y, source.sight);
  }
  if (state.edicts?.active?.id === 'sunBeacon' && state.edicts.active.turn === state.turn) {
    const capital = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
    if (capital) revealRadius(state, capital.x, capital.y, 6);
  }
  discoverVisibleFactions(state);
}

export function revealRadius(state, cx, cy, radius) {
  for (let y = cy - radius; y <= cy + radius; y += 1) {
    for (let x = cx - radius; x <= cx + radius; x += 1) {
      if (!inBounds(x, y)) continue;
      if (manhattan(cx, cy, x, y) <= radius) {
        const index = idx(x, y);
        state.visible[index] = true;
        state.revealed[index] = true;
      }
    }
  }
}

function discoverVisibleFactions(state) {
  const visibleFactions = new Set();
  for (const unit of state.units) {
    if (unit.faction !== 'olundar' && isVisible(state, unit.x, unit.y)) visibleFactions.add(unit.faction);
  }
  for (const building of state.buildings) {
    if (building.faction !== 'olundar' && isVisible(state, building.x, building.y)) visibleFactions.add(building.faction);
  }
  for (const faction of visibleFactions) {
    if (!state.factions[faction].discovered) {
      state.factions[faction].discovered = true;
      if (faction === 'dead') {
        state.flags.firstDeadwalkerSeen = true;
        addMessage(state, 'Deadwalker banners sighted. Their blight spreads from the east.', 'danger');
      } else {
        state.flags.firstAllySeen = true;
        addMessage(state, `${state.factions[faction].name} discovered. Diplomacy is now possible.`, 'good');
      }
    }
  }
}

export function moveCostFor(state, unit, x, y, from = null) {
  const tile = tileAt(state, x, y);
  if (!tile) return Infinity;
  const terrain = TERRAIN[tile.terrain];
  if (!terrain.passable) return Infinity;
  const def = getUnitDef(unit);
  let cost = terrain.move;
  if (tile.road && from) {
    const fromTile = tileAt(state, from.x, from.y);
    if (fromTile?.road) cost = 1;
  }
  if (def.tags.includes('recon') && (tile.terrain === 'forest' || tile.terrain === 'marsh')) cost = Math.max(1, cost - 1);
  if (def.tags.includes('mounted') && tile.terrain === 'marsh') cost += 1;
  if (tile.terrain === 'blight' && def.faction !== 'dead') cost += 1;
  return cost;
}

export function canEnter(state, unit, x, y) {
  const tile = tileAt(state, x, y);
  if (!tile || !TERRAIN[tile.terrain].passable) return false;
  const occupant = unitAt(state, x, y);
  if (occupant && occupant.id !== unit.id) return false;
  const building = buildingAt(state, x, y);
  if (building && isEnemy(state, unit.faction, building.faction)) return false;
  return true;
}

// AI hosts may plan through their own ranks: they can pass a comrade, never stop on one.
function canPassThrough(state, unit, x, y) {
  if (canEnter(state, unit, x, y)) return true;
  const tile = tileAt(state, x, y);
  if (!tile || !TERRAIN[tile.terrain].passable) return false;
  const occupant = unitAt(state, x, y);
  if (!occupant || occupant.faction !== unit.faction) return false;
  const building = buildingAt(state, x, y);
  return !(building && isEnemy(state, unit.faction, building.faction));
}

// Ground-only passability for long AI plans: terrain and hostile works block,
// units do not (they move; the walker stops short of whoever stands in the way).
function canCrossGround(state, unit, x, y) {
  const tile = tileAt(state, x, y);
  if (!tile || !TERRAIN[tile.terrain].passable) return false;
  const building = buildingAt(state, x, y);
  return !(building && isEnemy(state, unit.faction, building.faction));
}

const PATH_CELLS = MAP_WIDTH * MAP_HEIGHT;
const PATH_POOL = {
  inUse: false,
  stamp: 0,
  occStamp: new Int32Array(PATH_CELLS),
  workStamp: new Int32Array(PATH_CELLS),
  blocked: new Uint8Array(PATH_CELLS),
  costs: new Float64Array(PATH_CELLS),
  cameFrom: new Int32Array(PATH_CELLS),
  reachedStamp: new Int32Array(PATH_CELLS),
  settledStamp: new Int32Array(PATH_CELLS),
  heapKey: new Int32Array(PATH_CELLS * 4),
  heapCost: new Float64Array(PATH_CELLS * 4),
  heapSeq: new Int32Array(PATH_CELLS * 4)
};

function acquirePathScratch(oneShot) {
  if (oneShot && !PATH_POOL.inUse) {
    PATH_POOL.inUse = true;
    PATH_POOL.stamp += 1;
    if (PATH_POOL.stamp >= 0x7ffffff0) {
      PATH_POOL.occStamp.fill(0);
      PATH_POOL.workStamp.fill(0);
      PATH_POOL.reachedStamp.fill(0);
      PATH_POOL.settledStamp.fill(0);
      PATH_POOL.stamp = 1;
    }
    return { buf: PATH_POOL, stamp: PATH_POOL.stamp, pooled: true };
  }
  return {
    buf: {
      occStamp: new Int32Array(PATH_CELLS),
      workStamp: new Int32Array(PATH_CELLS),
      blocked: new Uint8Array(PATH_CELLS),
      costs: new Float64Array(PATH_CELLS),
      cameFrom: new Int32Array(PATH_CELLS),
      reachedStamp: new Int32Array(PATH_CELLS),
      settledStamp: new Int32Array(PATH_CELLS),
      heapKey: new Int32Array(PATH_CELLS * 4),
      heapCost: new Float64Array(PATH_CELLS * 4),
      heapSeq: new Int32Array(PATH_CELLS * 4)
    },
    stamp: 1,
    pooled: false
  };
}

export function findPath(state, unit, tx, ty, maxCost = Infinity, options = {}) {
  if (!inBounds(tx, ty)) return null;
  if (!options.ignoreUnits && !canEnter(state, unit, tx, ty) && !(unit.x === tx && unit.y === ty)) return null;
  const search = searchFrom(state, unit, maxCost, options, idx(tx, ty), true);
  try {
    return search.route(tx, ty);
  } finally {
    search.release();
  }
}

// Cheapest routes from a unit to every tile it can reach (or until `targetKey` is
// settled). Used by findPath and by AI hosts that weigh several destinations at once.
function searchFrom(state, unit, maxCost = Infinity, options = {}, targetKey = null, oneShot = false) {
  const { buf, stamp, pooled } = acquirePathScratch(oneShot);
  const { occStamp, workStamp, blocked, costs, cameFrom, reachedStamp, settledStamp } = buf;
  let { heapKey, heapCost, heapSeq } = buf;
  let def;
  try {
    const unitFaction = unit.faction;
    const ignoreUnits = Boolean(options.ignoreUnits);
    const passFriendly = Boolean(options.passFriendly);

    // Stamp first building and first unit per cell, matching buildingAt/unitAt semantics.
    for (let i = 0; i < state.buildings.length; i += 1) {
      const building = state.buildings[i];
      if (!inBounds(building.x, building.y)) continue;
      const at = idx(building.x, building.y);
      if (workStamp[at] !== stamp) {
        workStamp[at] = stamp;
        blocked[at] = isEnemy(state, unitFaction, building.faction) ? 1 : 0;
      }
    }
    if (!ignoreUnits) {
      for (let i = 0; i < state.units.length; i += 1) {
        const other = state.units[i];
        if (!inBounds(other.x, other.y)) continue;
        const at = idx(other.x, other.y);
        if (occStamp[at] !== stamp) {
          occStamp[at] = stamp;
          if (workStamp[at] !== stamp) blocked[at] = 0;
          if (other.id !== unit.id && !(passFriendly && other.faction === unitFaction)) {
            blocked[at] = 1;
          }
        }
      }
    }

    def = getUnitDef(unit);
    if (!def) throw new Error(`Unknown unit type: ${unit.type}`);
  } catch (error) {
    if (pooled) PATH_POOL.inUse = false;
    throw error;
  }
  const tiles = state.map.tiles;
  const isRecon = def.tags.includes('recon');
  const isMounted = def.tags.includes('mounted');
  const isLiving = def.faction !== 'dead';

  const startKey = idx(unit.x, unit.y);
  costs[startKey] = 0;
  reachedStamp[startKey] = stamp;

  // Binary heap ordered by cost, then by push order, so ties resolve exactly as the
  // reference Dijkstra frontier does.
  let heapSize = 0;
  let seq = 0;
  const push = (key, cost) => {
    if (heapSize >= heapKey.length) {
      const nextLen = heapKey.length * 2;
      const nk = new Int32Array(nextLen); nk.set(heapKey); heapKey = buf.heapKey = nk;
      const nc = new Float64Array(nextLen); nc.set(heapCost); heapCost = buf.heapCost = nc;
      const ns = new Int32Array(nextLen); ns.set(heapSeq); heapSeq = buf.heapSeq = ns;
    }
    let i = heapSize;
    heapSize += 1;
    const mySeq = seq;
    seq += 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      const pc = heapCost[parent];
      if (pc < cost || (pc === cost && heapSeq[parent] < mySeq)) break;
      heapKey[i] = heapKey[parent];
      heapCost[i] = pc;
      heapSeq[i] = heapSeq[parent];
      i = parent;
    }
    heapKey[i] = key;
    heapCost[i] = cost;
    heapSeq[i] = mySeq;
  };

  push(startKey, 0);

  const tryNeighbor = (currentKey, currentRoad, currentCost, nKey) => {
    const tile = tiles[nKey];
    const terrain = tile ? TERRAIN[tile.terrain] : null;
    const cellBlocked = !terrain || !terrain.passable || ((workStamp[nKey] === stamp || occStamp[nKey] === stamp) && blocked[nKey] === 1);
    if (cellBlocked && nKey !== targetKey) return;
    let rawCost = Infinity;
    if (terrain && terrain.passable) {
      rawCost = tile.road && currentRoad ? 1 : terrain.move;
      if (isRecon && (tile.terrain === 'forest' || tile.terrain === 'marsh')) rawCost = rawCost > 1 ? rawCost - 1 : 1;
      if (isMounted && tile.terrain === 'marsh') rawCost += 1;
      if (tile.terrain === 'blight' && isLiving) rawCost += 1;
    }
    const step = rawCost < maxCost ? rawCost : maxCost;
    const nextCost = currentCost + step;
    if (nextCost > maxCost) return;
    if (reachedStamp[nKey] !== stamp || nextCost < costs[nKey]) {
      reachedStamp[nKey] = stamp;
      costs[nKey] = nextCost;
      cameFrom[nKey] = currentKey;
      push(nKey, nextCost);
    }
  };

  // Lazy expansion: settles tiles in exact cost+seq order until goalKey is settled.
  const expandNext = () => {
    const currentKey = heapKey[0];
    const currentCost = heapCost[0];
    heapSize -= 1;
    if (heapSize > 0) {
      const lastKey = heapKey[heapSize];
      const lastCost = heapCost[heapSize];
      const lastSeq = heapSeq[heapSize];
      let i = 0;
      for (;;) {
        const l = (i << 1) + 1;
        if (l >= heapSize) break;
        const r = l + 1;
        let m = l;
        if (r < heapSize) {
          const rc = heapCost[r];
          const lc = heapCost[l];
          if (rc < lc || (rc === lc && heapSeq[r] < heapSeq[l])) m = r;
        }
        const mc = heapCost[m];
        if (lastCost < mc || (lastCost === mc && lastSeq < heapSeq[m])) break;
        heapKey[i] = heapKey[m];
        heapCost[i] = mc;
        heapSeq[i] = heapSeq[m];
        i = m;
      }
      heapKey[i] = lastKey;
      heapCost[i] = lastCost;
      heapSeq[i] = lastSeq;
    }
    if (currentCost > costs[currentKey]) return;
    settledStamp[currentKey] = stamp;
    const currentRoad = Boolean(tiles[currentKey]?.road);
    const cx = currentKey % MAP_WIDTH;
    const cy = (currentKey - cx) / MAP_WIDTH;
    // Exact neighbors4 order: (x+1,y), (x-1,y), (x,y+1), (x,y-1).
    if (cx + 1 < MAP_WIDTH) tryNeighbor(currentKey, currentRoad, currentCost, currentKey + 1);
    if (cx > 0) tryNeighbor(currentKey, currentRoad, currentCost, currentKey - 1);
    if (cy + 1 < MAP_HEIGHT) tryNeighbor(currentKey, currentRoad, currentCost, currentKey + MAP_WIDTH);
    if (cy > 0) tryNeighbor(currentKey, currentRoad, currentCost, currentKey - MAP_WIDTH);
  };

  let released = false;
  return {
    route(tx, ty) {
      if (!inBounds(tx, ty)) return null;
      const goalKey = idx(tx, ty);
      while (settledStamp[goalKey] !== stamp && heapSize > 0) expandNext();
      if (reachedStamp[goalKey] !== stamp) return null;
      const path = [];
      let key = goalKey;
      for (let guard = 0; key !== startKey && guard < PATH_CELLS; guard += 1) {
        path.push(key);
        key = cameFrom[key];
      }
      path.reverse();
      return { cost: costs[goalKey], path };
    },
    release() {
      if (pooled && !released) {
        released = true;
        PATH_POOL.inUse = false;
      }
    }
  };
}

export function moveUnit(state, unitId, x, y) {
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit) return { ok: false, reason: 'Unit not found.' };
  if (unit.faction !== 'olundar') return { ok: false, reason: 'You only command Olundar directly.' };
  if (unit.hasActed) return { ok: false, reason: `${unit.name} has already acted this turn.` };
  const def = getUnitDef(unit);
  const path = findPath(state, unit, x, y, effectiveMoveRange(state, unit));
  if (!path) return { ok: false, reason: 'No valid path within this unit’s movement.' };
  if (unit.moved) return { ok: false, reason: `${unit.name} has already marched this turn.` };
  const fromX = unit.x;
  const fromY = unit.y;
  unit.x = x;
  unit.y = y;
  unit.moved = true;
  unit.startX = fromX;
  unit.startY = fromY;
  delete unit.order;
  unit.charge = manhattan(fromX, fromY, x, y);
  unit.fortified = 0;
  const ruinWhisper = maybeSurveyRuin(state, unit);
  updateVisibility(state);
  updateAftermathMissions(state);
  // A fighting company that marches into reach of a foe keeps its strike for this turn.
  const strikeReady = unit.type !== 'engineer' && attackOptionsFor(state, unit).length > 0;
  if (!strikeReady) unit.hasActed = true;
  return { ok: true, reason: `${unit.name} moved.`, unitId: unit.id, fromX, fromY, x, y, ruinWhisper, strikeReady };
}

export function canStillMove(unit) {
  return Boolean(unit) && !unit.hasActed && !unit.moved;
}

export function attackOptionsFor(state, unit) {
  const def = getUnitDef(unit);
  if (!def) return [];
  const options = [];
  for (const target of state.units) {
    if (target.id === unit.id || !isEnemy(state, unit.faction, target.faction)) continue;
    if (unit.faction === 'olundar' && !isVisible(state, target.x, target.y)) continue;
    if (manhattan(unit.x, unit.y, target.x, target.y) <= def.range) options.push({ kind: 'unit', ref: target });
  }
  for (const target of state.buildings) {
    if (target.type === 'road' || !isEnemy(state, unit.faction, target.faction)) continue;
    if (unit.faction === 'olundar' && !isVisible(state, target.x, target.y)) continue;
    if (manhattan(unit.x, unit.y, target.x, target.y) <= def.range) options.push({ kind: 'building', ref: target });
  }
  return options;
}

function chargeBonus(state, attacker) {
  const def = getUnitDef(attacker);
  if (!def?.tags.includes('mounted') || !attacker.moved || (attacker.charge || 0) < 2) return 0;
  return hasLaurel(state, 'thunderingHooves', attacker.faction) ? 4 : 2;
}

function unitFights(unit) {
  return !['engineer', 'scout'].includes(unit?.type);
}

// A pincer: a melee blow struck while a friendly company stands on the foe's far side.
export const PINCER_BONUS = 2;
export function pincerBonus(state, attacker, defender) {
  if (manhattan(attacker.x, attacker.y, defender.x, defender.y) !== 1) return 0;
  const far = unitAt(state, 2 * defender.x - attacker.x, 2 * defender.y - attacker.y);
  return far && !isEnemy(state, attacker.faction, far.faction) && isEnemy(state, defender.faction, far.faction) ? PINCER_BONUS : 0;
}

// March captains. Each lends its trait to the dead within two tiles while it stands.
export const CAPTAIN_REACH = 2;
function captainNear(state, unit, trait, seenOnly = false) {
  return unit.faction === 'dead' && state.units.some((other) => (
    other.captain?.trait === trait && manhattan(other.x, other.y, unit.x, unit.y) <= CAPTAIN_REACH
    && (!seenOnly || isVisible(state, other.x, other.y))
  ));
}

function shieldWallHolds(state, unit) {
  if (!hasLaurel(state, 'shieldWall', unit.faction) || !getUnitDef(unit).tags.includes('line')) return false;
  return state.units.some((other) => (
    other.id !== unit.id && other.faction === unit.faction && getUnitDef(other).tags.includes('line') && manhattan(other.x, other.y, unit.x, unit.y) === 1
  ));
}

// What bends a blow beyond the two companies' own numbers, named so previews can say why.
export function strikeModifiers(state, attacker, defender) {
  const out = [];
  const add = (label, amount) => { if (amount) out.push({ label, amount }); };
  const aDef = getUnitDef(attacker);
  const dDef = getUnitDef(defender);
  add('charge', chargeBonus(state, attacker));
  add('pincer', pincerBonus(state, attacker, defender));
  if (attacker.faction === 'olundar') {
    if (hasLaurel(state, 'volleyDrill') && aDef.tags.includes('ranged') && !attacker.moved && !attacker.marched) add('volley drill', 2);
    if (hasLaurel(state, 'crownbreakers') && (defender.captain || dDef.tags.includes('boss'))) add('crownbreakers', 2);
    if (hasLaurel(state, 'sunOiledBlades') && dDef.tags.includes('undead') && tileAt(state, defender.x, defender.y)?.terrain === 'blight') add('sun-oil', 2);
    if (defender.marked === state.turn) add('marked', 2);
  }
  add('captain', attacker.captain?.attack || 0);
  add('crown-bound', attacker.bound || 0);
  if (captainNear(state, attacker, 'frenzy')) add('frenzy', 1);
  // Only a Bulwark Olundar can see counts against its blows. Otherwise the preview would
  // give away a captain standing in the fog.
  if (captainNear(state, defender, 'bulwark', attacker.faction === 'olundar')) add('bulwark', -1);
  if (shieldWallHolds(state, defender)) add('shield wall', -1);
  return out;
}

function maybeSurveyRuin(state, unit) {
  const tile = tileAt(state, unit.x, unit.y);
  if (!tile || tile.terrain !== 'ruins' || tile.surveyedByOlundar) return null;
  tile.surveyedByOlundar = true;
  const rewards = [
    { gold: 12, influence: 1 },
    { iron: 8, stone: 8 },
    { wood: 16, food: 10 },
    { influence: 2 }
  ];
  const reward = rewards[(unit.x + unit.y + state.turn) % rewards.length];
  gainResources(state.factions.olundar.resources, reward);
  const whisper = RUIN_WHISPER_LORE[(unit.x + unit.y + state.turn * 3) % RUIN_WHISPER_LORE.length];
  const echo = (unit.x + unit.y + state.turn) % 5 === 0;
  if (echo) {
    gainResources(state.factions.olundar.resources, { influence: 1, morale: 1 });
    addMessage(state, `Ruin whisper: "${whisper}" Bonus: +1 influence, +1 morale.`, 'good');
    return { x: unit.x, y: unit.y, whisper, echo: true };
  }
  addMessage(state, `Ruins surveyed: ${tile.rumor || whisper} Reward: ${formatCost(reward)}.`, 'good');
  return { x: unit.x, y: unit.y, whisper, echo: false };
}

const RUIN_WHISPER_LORE = [
  'The dead fear sun-oil on bronze shields.',
  'A hidden road once carried grain from Olundar Prime eastward.',
  'Vorgath\'s crown binds the portal — break the king, break the gate.',
  'Marsh clans buried their kings here before the blight came.',
  'Holy ground slows grave-blight; shrines were built on older fires.',
  'The Hollow Crown conscripts the eastern horde before each march.',
  'Iron under these hills outlasted three empires.',
  'Scouts who survive the first blight contact rarely panic again.'
];

export function predictBlightFuseTiles(state) {
  const fuse = [];
  const seen = new Set();
  for (const building of state.buildings.filter((b) => b.faction === 'dead' && b.turnsLeft <= 0)) {
    const radius = building.type === 'portal' ? 4 : building.type === 'necropolis' ? 3 : 2;
    for (let y = building.y - radius; y <= building.y + radius; y += 1) {
      for (let x = building.x - radius; x <= building.x + radius; x += 1) {
        if (!inBounds(x, y) || manhattan(building.x, building.y, x, y) > radius) continue;
        const tile = tileAt(state, x, y);
        if (!tile || tile.terrain === 'mountains' || tile.terrain === 'river') continue;
        const resistance = nearBuilding(state, x, y, 'shrine', null, 2) ? 1 : 0;
        const nextBlight = Math.min(9, (tile.blight || 0) + 1 - resistance);
        const willFlip = nextBlight >= 4 && tile.terrain !== 'blight';
        const key = `${x},${y}`;
        if (willFlip && !seen.has(key) && isRevealed(state, x, y)) {
          seen.add(key);
          fuse.push({ x, y, urgency: nextBlight });
        }
      }
    }
  }
  return fuse;
}

export function getMarchAssaultVectors(state) {
  const capital = olundarCapital(state);
  if (!capital) return [];
  return state.units
    .filter((unit) => unit.faction === 'dead' && unit.march && isRevealed(state, unit.x, unit.y))
    .map((unit) => ({
      fromX: unit.x,
      fromY: unit.y,
      toX: capital.x,
      toY: capital.y,
      name: unit.name,
      visible: isVisible(state, unit.x, unit.y)
    }));
}

function maybeScarVeteran(unit) {
  if (unit.faction !== 'olundar' || unit.scarred === 'honored' || unit.hp <= 0) return null;
  if (unit.scarred || unit.hp > Math.ceil(unit.maxHp * 0.25)) return null;
  unit.scarred = true;
  unit.fortified = Math.min(2, (unit.fortified || 0) + 1);
  if (!String(unit.name).includes('Scarred')) unit.name = `${unit.name} (Scarred)`;
  return unit.name;
}

function honorScarredVeterans(state) {
  for (const unit of state.units) {
    if (unit.faction !== 'olundar' || unit.scarred !== true || unit.hp < unit.maxHp) continue;
    unit.scarred = 'honored';
    grantXp(state, unit, 2);
    unit.name = String(unit.name).replace(' (Scarred)', ' (Veteran)');
    addMessage(state, `${unit.name} rallies fully — scar becomes legend. +2 veteran experience.`, 'good');
  }
}

// `later` asks how far the unit will go from another tile on a coming turn, when this
// turn's edict has lapsed and only the road it then stands on can help.
export function effectiveMoveRange(state, unit, later = null) {
  const def = getUnitDef(unit);
  const from = later || unit;
  let move = def.move;
  if (!later && unit.faction === 'olundar' && state.edicts?.active?.id === 'forcedMarch' && state.edicts.active.turn === state.turn) {
    move += 1;
  }
  if (unit.faction === 'olundar') {
    if (hasLaurel(state, 'thunderingHooves') && def.tags.includes('mounted')) move += 1;
    if (hasLaurel(state, 'siegeTrain') && def.tags.includes('siege')) move += 1;
    if (hasLaurel(state, 'roadWardens') && tileAt(state, from.x, from.y)?.road) move += 1;
  }
  return move;
}

export function edictCooldownRemaining(state) {
  const edicts = state.edicts || { lastIssuedTurn: 0 };
  const last = edicts.lastIssuedTurn || 0;
  if (!last) return 0;
  const cooldown = SUN_EDICTS.rallyCry?.cooldown || 3;
  return Math.max(0, cooldown - (state.turn - last));
}

export function getSunEdictStatus(state) {
  const cooldown = edictCooldownRemaining(state);
  const active = state.edicts?.active?.turn === state.turn ? state.edicts.active : null;
  return {
    cooldown,
    ready: cooldown <= 0 && state.status === 'playing',
    active,
    activeLabel: active ? SUN_EDICTS[active.id]?.name || active.id : null
  };
}

export const COFFER_ORDERS = {
  sunSteel: {
    id: 'sunSteel',
    name: 'Forge Sun-Steel',
    text: 'Spend surplus gold and iron to temper every legion blade before the clash.',
    preview: 'All Olundaran units deal +2 attack until you end the turn.',
    cost: { gold: 30, iron: 14 },
    cooldown: 3
  },
  warLevy: {
    id: 'warLevy',
    name: 'Emergency Levy',
    text: 'Open the granaries and war chest to arm an immediate garrison beside Olundar Prime.',
    preview: 'Muster a ready Spear Guard beside Olundar Prime (needs housing & open ground).',
    cost: { food: 30, gold: 24 },
    cooldown: 3
  }
};

function cofferCooldownRemaining(state) {
  const last = state.edicts?.lastCofferTurn || 0;
  if (!last) return 0;
  return Math.max(0, 3 - (state.turn - last));
}

export function getCofferOrderStatus(state) {
  const visible = hasTrial(state, 'coffers');
  const cooldown = cofferCooldownRemaining(state);
  const sunSteelActive = visible && state.edicts?.sunSteelTurn === state.turn;
  return {
    visible,
    cooldown,
    ready: visible && cooldown <= 0 && state.status === 'playing',
    activeLabel: sunSteelActive ? COFFER_ORDERS.sunSteel.name : null
  };
}

export function canIssueSunEdict(state, edictId) {
  const coffer = COFFER_ORDERS[edictId];
  if (coffer) {
    if (!hasTrial(state, 'coffers')) return { ok: false, reason: 'War Coffers orders require the War Coffers trial.' };
    if (state.status !== 'playing') return { ok: false, reason: 'War orders can only be issued during an active campaign.' };
    if (cofferCooldownRemaining(state) > 0) {
      return { ok: false, reason: `War Coffers cooling down for ${cofferCooldownRemaining(state)} more turn(s).` };
    }
    if (!canAfford(state.factions.olundar.resources, coffer.cost)) {
      return { ok: false, reason: `Need ${formatCost(coffer.cost)} for ${coffer.name}.` };
    }
    if (edictId === 'warLevy') {
      const capital = olundarCapital(state);
      if (!capital) return { ok: false, reason: 'Olundar Prime must stand to raise a levy.' };
      const pop = state.factions.olundar.population || 0;
      const housing = state.factions.olundar.housing || 0;
      if (pop + 1 > housing) return { ok: false, reason: 'No spare housing for an emergency levy.' };
      if (!findSpawnNear(state, capital.x, capital.y, 'olundar')) return { ok: false, reason: 'No open ground beside Olundar Prime.' };
    }
    return { ok: true, def: coffer, isCoffer: true };
  }
  const def = SUN_EDICTS[edictId];
  if (!def) return { ok: false, reason: 'Unknown imperial edict.' };
  if (state.status !== 'playing') return { ok: false, reason: 'Edicts can only be issued during an active campaign.' };
  if (edictCooldownRemaining(state) > 0) {
    return { ok: false, reason: `Sun Decree cooling down for ${edictCooldownRemaining(state)} more turn(s).` };
  }
  if (!canAfford(state.factions.olundar.resources, def.cost)) {
    return { ok: false, reason: `Need ${formatCost(def.cost)} to issue ${def.name}.` };
  }
  return { ok: true, def, isCoffer: false };
}

export function issueSunEdict(state, edictId) {
  const check = canIssueSunEdict(state, edictId);
  if (!check.ok) return check;
  const def = check.def;
  payCost(state.factions.olundar.resources, def.cost);
  if (!state.edicts) state.edicts = { lastIssuedTurn: 0, active: null };
  let detail = def.preview;

  if (check.isCoffer) {
    state.edicts.lastCofferTurn = state.turn;
    if (edictId === 'sunSteel') {
      state.edicts.sunSteelTurn = state.turn;
      detail = 'Sun-Steel tempers every Olundaran blade (+2 attack this turn).';
      addMessage(state, detail, 'good');
    } else if (edictId === 'warLevy') {
      const capital = olundarCapital(state);
      const spawn = capital ? findSpawnNear(state, capital.x, capital.y, 'olundar') : null;
      if (spawn) {
        const levy = welcomeCompany(state, addUnit(state, 'spearGuard', 'olundar', spawn.x, spawn.y, { name: 'Levy Spear Guard' }));
        state.factions.olundar.population = (state.factions.olundar.population || 0) + 1;
        state.selectedUnitId = levy.id;
        state.selectedBuildingId = null;
        detail = `Emergency Levy musters ${levy.name} at ${spawn.x},${spawn.y}.`;
        addMessage(state, detail, 'good');
      }
    }
    updateVisibility(state);
    return {
      ok: true,
      reason: `${def.name} issued. ${detail}`,
      edictId,
      edictName: def.name,
      detail,
      strategicImpact: null
    };
  }

  state.edicts.lastIssuedTurn = state.turn;
  state.edicts.active = { id: edictId, turn: state.turn };

  if (edictId === 'rallyCry') {
    state.factions.olundar.resources.morale = Math.min(12, (state.factions.olundar.resources.morale || 0) + 2);
    let healed = 0;
    for (const unit of state.units) {
      if (unit.faction !== 'olundar' || unit.hp >= unit.maxHp) continue;
      if (!nearBuilding(state, unit.x, unit.y, 'city', 'olundar', 1)
        && !nearBuilding(state, unit.x, unit.y, 'outpost', 'olundar', 1)
        && !nearBuilding(state, unit.x, unit.y, 'shrine', 'olundar', 1)) continue;
      unit.hp = Math.min(unit.maxHp, unit.hp + 1);
      healed += 1;
    }
    detail = healed ? `Rally Cry mends ${healed} cohort${healed === 1 ? '' : 's'} and lifts morale.` : 'Rally Cry lifts morale across the empire.';
    addMessage(state, detail, 'good');
  } else if (edictId === 'sunBeacon') {
    const capital = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
    if (capital) revealRadius(state, capital.x, capital.y, 6);
    detail = 'Sun Beacon sweeps the fog around Olundar Prime.';
    addMessage(state, detail, 'good');
  } else if (edictId === 'blightWard') {
    detail = 'Blight Ward shields living legions from grave-blight attrition this turn.';
    addMessage(state, detail, 'good');
  } else if (edictId === 'forcedMarch') {
    detail = 'Forced March grants every Olundaran cohort +1 movement this turn.';
    addMessage(state, detail, 'good');
  }

  updateVisibility(state);
  return {
    ok: true,
    reason: `${def.name} issued. ${detail}`,
    edictId,
    edictName: def.name,
    detail,
    strategicImpact: edictId === 'sunBeacon'
      ? (() => {
        const capital = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
        return capital ? { type: 'beacon', x: capital.x, y: capital.y, label: 'BEACON', title: 'Sun Beacon', tone: 'good' } : null;
      })()
      : null
  };
}

export function fortifyUnit(state, unitId, { quiet = false } = {}) {
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit || unit.faction !== 'olundar') return { ok: false, reason: 'No controllable unit selected.' };
  if (unit.hasActed) return { ok: false, reason: 'This unit has already acted.' };
  delete unit.order;
  unit.fortified = Math.min(2, unit.fortified + 1);
  unit.hasActed = true;
  if (!quiet) addMessage(state, `${unit.name} fortifies and gains defensive armor until it moves.`, 'info');
  return { ok: true, reason: `${unit.name} holds. Guard ${unit.fortified}.` };
}

export function forecastUnitAttack(state, attackerId, defenderId) {
  const attacker = state.units.find((u) => u.id === attackerId);
  const defender = state.units.find((u) => u.id === defenderId);
  if (!attacker || !defender) return { ok: false, reason: 'Target not found.' };
  if (attacker.faction === 'olundar' && attacker.hasActed) return { ok: false, reason: `${attacker.name} has already acted.` };
  if (!isEnemy(state, attacker.faction, defender.faction)) return { ok: false, reason: 'That target is not hostile.' };
  const def = getUnitDef(attacker);
  const distance = manhattan(attacker.x, attacker.y, defender.x, defender.y);
  if (distance > def.range) return { ok: false, reason: 'Target is out of range.', distance, range: def.range };
  const defenderDef = getUnitDef(defender);
  const defenderTile = tileAt(state, defender.x, defender.y);
  const terrainDefense = defenderTile ? TERRAIN[defenderTile.terrain].defense || 0 : 0;
  const damage = calculateUnitDamage(state, attacker, defender);
  const targetHpBefore = defender.hp;
  const targetHpAfter = Math.max(0, targetHpBefore - damage);
  return {
    ok: true,
    type: 'unit',
    attackerName: attacker.name,
    targetName: defender.name,
    targetFaction: defender.faction,
    targetType: defender.type,
    targetX: defender.x,
    targetY: defender.y,
    damage,
    targetHpBefore,
    targetHpAfter,
    lethal: targetHpAfter <= 0,
    distance,
    range: def.range,
    armor: defenderDef.armor,
    terrain: defenderTile?.terrain || 'unknown',
    terrainDefense,
    fortified: defender.fortified || 0,
    counter: counterblowFor(state, attacker, defender, damage),
    charge: chargeBonus(state, attacker),
    modifiers: strikeModifiers(state, attacker, defender),
    attackerHp: attacker.hp,
    note: targetHpAfter <= 0 ? `${defender.name} is likely to fall.` : `${defender.name} survives on ${targetHpAfter} HP.`
  };
}

export function attackUnit(state, attackerId, defenderId) {
  const forecast = forecastUnitAttack(state, attackerId, defenderId);
  if (!forecast.ok) return forecast;
  return resolveUnitStrike(state, forecast, attackerId, defenderId);
}

// Carry out a forecast blow. War arts pass a bent forecast through the same door, so
// kills, spoils, ranks, scars, and counterblows are settled in one place.
function resolveUnitStrike(state, forecast, attackerId, defenderId) {
  const attacker = state.units.find((u) => u.id === attackerId);
  const defender = state.units.find((u) => u.id === defenderId);
  const damage = forecast.damage;
  const from = { x: attacker.x, y: attacker.y };
  defender.hp -= damage;
  attacker.hasActed = true;
  attacker.fortified = 0;
  delete attacker.order;
  const attackerName = attacker.name;
  const defenderName = defender.name;
  const lethal = defender.hp <= 0;
  let scarredName = null;
  if (!lethal && defender.faction === 'olundar') scarredName = maybeScarVeteran(defender);
  if (scarredName) addMessage(state, `${scarredName} is scarred but unbroken — +1 defense until fully rallied.`, 'info');
  let triumph = null;
  let spoils = null;
  let promotion = null;
  let counter = null;
  if (lethal) {
    removeUnit(state, defender.id, attacker.faction);
    promotion = grantXp(state, attacker, 2);
    if (attacker.faction === 'olundar') spoils = claimSpoils(state, defender.type);
    // removeUnit breaks the Crown and announces it when Vorgath falls.
    if (defender.type !== 'lichBoss' && attacker.faction === 'olundar' && defender.march) {
      const capital = olundarCapital(state);
      if (capital && manhattan(attacker.x, attacker.y, capital.x, capital.y) <= 8) {
        triumph = 'holdTheLine';
        state.factions.olundar.resources.morale = Math.min(12, (state.factions.olundar.resources.morale || 0) + 1);
        addMessage(state, `${attackerName} breaks the march before Olundar Prime. The legions roar.`, 'good');
      }
    }
    const spoilText = spoils ? ` Spoils: ${formatCost(spoils)}.` : '';
    if (!triumph && (attacker.faction === 'olundar' || defender.faction === 'olundar')) {
      addMessage(state, `${attackerName} destroyed ${defenderName}.${spoilText}`, attacker.faction === 'olundar' ? 'good' : 'danger');
    } else if (triumph) {
      addMessage(state, `${attackerName} destroyed ${defenderName}.${spoilText}`, 'good');
    }
  } else {
    promotion = grantXp(state, attacker, 1);
    if (attacker.faction === 'olundar' || defender.faction === 'olundar') {
      addMessage(state, `${attackerName} hits ${defenderName} for ${damage}.`, attacker.faction === 'olundar' ? 'info' : 'danger');
    }
    if (forecast.counter > 0) counter = resolveCounterblow(state, defender, attacker, forecast.counter);
  }
  recordStrike(state, {
    attackerId,
    attackerFaction: attacker.faction,
    from,
    to: { x: forecast.targetX, y: forecast.targetY },
    targetId: defenderId,
    targetFaction: forecast.targetFaction,
    targetType: forecast.targetType,
    targetKind: 'unit',
    damage,
    lethal,
    counter: counter ? counter.damage : 0,
    counterLethal: Boolean(counter?.lethal)
  });
  const rout = lethal && grantRout(attacker);
  updateVisibility(state);
  return { ...forecast, ok: true, damage, targetDestroyed: lethal, rout, triumph, scarredName, spoils, promotion, counterDamage: counter?.damage || 0, attackerDestroyed: Boolean(counter?.lethal) };
}

// Rout: a company that fells a foe may march and strike once more the same turn.
function grantRout(unit) {
  if (unit.faction !== 'olundar' || unit.routed || unit.hp <= 0) return false;
  unit.routed = true;
  if (unit.moved) unit.marched = true;
  unit.hasActed = false;
  unit.moved = false;
  unit.charge = 0;
  return true;
}

// A defender that survives a melee blow strikes back at half strength. Ranged
// volleys from beyond arm's reach are safe, so archers soften and the line finishes.
export function counterblowFor(state, attacker, defender, damageDealt) {
  if (!attacker || !defender) return 0;
  if (defender.hp - damageDealt <= 0) return 0;
  if (manhattan(attacker.x, attacker.y, defender.x, defender.y) !== 1) return 0;
  const raw = calculateUnitDamage(state, defender, attacker);
  const full = hasLaurel(state, 'answeringSteel', defender.faction) || defender.braced;
  return Math.max(1, full ? raw : Math.ceil(raw / 2));
}

function resolveCounterblow(state, defender, attacker, damage) {
  attacker.hp -= damage;
  const lethal = attacker.hp <= 0;
  if (lethal) {
    removeUnit(state, attacker.id, defender.faction);
    grantXp(state, defender, 2);
    if (defender.faction === 'olundar') {
      const spoils = claimSpoils(state, attacker.type);
      addMessage(state, `${defender.name} turns the blow and destroys ${attacker.name}.${spoils ? ` Spoils: ${formatCost(spoils)}.` : ''}`, 'good');
    } else if (attacker.faction === 'olundar') {
      addMessage(state, `${attacker.name} falls to ${defender.name}'s counterblow.`, 'danger');
    }
  } else {
    if (attacker.faction === 'olundar') {
      const scarred = maybeScarVeteran(attacker);
      if (scarred) addMessage(state, `${scarred} is scarred but unbroken — +1 defense until fully rallied.`, 'info');
    }
    if (attacker.faction === 'olundar' || defender.faction === 'olundar') {
      addMessage(state, `${defender.name} strikes back at ${attacker.name} for ${damage}.`, defender.faction === 'olundar' ? 'info' : 'danger');
    }
  }
  return { damage, lethal };
}

// Field ranks: blows and kills earn experience; each rank hardens the company.
export const UNIT_RANKS = [
  { id: 'recruit', name: '', minXp: 0, attack: 0, hp: 0 },
  { id: 'veteran', name: 'Veteran', minXp: 3, attack: 1, hp: 2 },
  { id: 'elite', name: 'Elite', minXp: 8, attack: 2, hp: 4 },
  { id: 'legend', name: 'Legend', minXp: 15, attack: 3, hp: 6 }
];

export function unitRank(unit) {
  const xp = unit?.xp || 0;
  let rank = UNIT_RANKS[0];
  for (const entry of UNIT_RANKS) if (xp >= entry.minXp) rank = entry;
  return rank;
}

export function nextUnitRank(unit) {
  const xp = unit?.xp || 0;
  return UNIT_RANKS.find((entry) => entry.minXp > xp) || null;
}

function grantXp(state, unit, amount) {
  if (!unit || !amount || unit.faction === 'dead') return null;
  const before = unitRank(unit);
  unit.xp = (unit.xp || 0) + amount;
  const after = unitRank(unit);
  if (after.minXp <= before.minXp) return null;
  const gained = after.hp - before.hp;
  unit.maxHp = (unit.maxHp || getUnitDef(unit)?.hp || 1) + gained;
  unit.hp = Math.min(unit.maxHp, unit.hp + gained + 2);
  const promotion = { unitId: unit.id, name: unit.name, rank: after.name, x: unit.x, y: unit.y, faction: unit.faction };
  if (unit.faction === 'olundar') {
    addMessage(state, `${unit.name} earns ${after.name} rank: +${after.attack} attack, +${after.hp} max HP.`, 'good');
  }
  recordTurnEvent(state, { kind: 'promotion', ...promotion });
  return promotion;
}

const UNIT_SPOILS = {
  boneThrall: { gold: 3 },
  corpseArcher: { gold: 3, wood: 3 },
  graveKnight: { iron: 5, gold: 5 },
  lichBoss: { gold: 40, iron: 10, influence: 4 }
};

const STRUCTURE_SPOILS = {
  bonePit: { stone: 8, gold: 10 },
  graveForge: { iron: 12, gold: 12 },
  necropolis: { gold: 24, stone: 12, influence: 2 }
};

function claimSpoils(state, type, table = UNIT_SPOILS) {
  const spoils = table[type];
  if (!spoils) return null;
  const share = hasLaurel(state, 'spoilsOfWar') ? 2 : 1;
  const haul = Object.fromEntries(Object.entries(spoils).map(([id, amount]) => [id, amount * share]));
  gainResources(state.factions.olundar.resources, haul);
  if (table === UNIT_SPOILS) noteFirstBlood(state);
  return haul;
}

function noteFirstBlood(state) {
  if (!state.laurels || state.laurels.firstBlood) return;
  state.laurels.firstBlood = true;
  if (offerLaurel(state, 'firstBlood')) addMessage(state, 'First blood. The legions name a laurel in its honor: choose one.', 'good');
}

function recordTurnEvent(state, event) {
  if (!Array.isArray(state.turnEvents)) state.turnEvents = [];
  state.turnEvents.push(event);
  if (state.turnEvents.length > 80) state.turnEvents.shift();
}

function recordStrike(state, strike) {
  recordTurnEvent(state, { kind: 'strike', ...strike });
}

// Once in a campaign, the night that would take Olundar Prime stops at its gates. The city
// stands at LAST_STAND_HP until dawn and its people arm themselves, so the player always
// gets one turn to answer before the war can be lost.
export const LAST_STAND_HP = 15;
const LAST_STAND_LEVY = 2;

function gatesWouldHold(state, building, hpAfter) {
  if (building.type !== 'city' || building.faction !== 'olundar') return false;
  const held = state.flags.gatesHeld || 0;
  if (held === state.turn) return hpAfter < LAST_STAND_HP;
  return !held && hpAfter <= 0;
}

function holdTheGates(state, city) {
  const first = !state.flags.gatesHeld;
  city.hp = Math.min(city.maxHp, LAST_STAND_HP);
  if (!first) return;
  state.flags.gatesHeld = state.turn;
  let armed = 0;
  for (; armed < LAST_STAND_LEVY; armed += 1) {
    const spot = findSpawnNear(state, city.x, city.y, 'olundar');
    if (!spot) break;
    welcomeCompany(state, addUnit(state, 'spearGuard', 'olundar', spot.x, spot.y, { name: 'Gate Levy' }));
  }
  addMessage(state, `The gates of ${city.name} hold at ${city.hp} HP${armed ? `, and ${armed} levies take up arms` : ''}. They will not hold a second time.`, 'danger');
  recordTurnEvent(state, { kind: 'gates', x: city.x, y: city.y, hp: city.hp, count: armed });
}

export function forecastBuildingAttack(state, attackerId, buildingId) {
  const attacker = state.units.find((u) => u.id === attackerId);
  const building = state.buildings.find((b) => b.id === buildingId);
  if (!attacker || !building) return { ok: false, reason: 'Target not found.' };
  if (attacker.faction === 'olundar' && attacker.hasActed) return { ok: false, reason: `${attacker.name} has already acted.` };
  if (!isEnemy(state, attacker.faction, building.faction)) return { ok: false, reason: 'That structure is not hostile.' };
  const def = getUnitDef(attacker);
  const distance = manhattan(attacker.x, attacker.y, building.x, building.y);
  if (distance > def.range) return { ok: false, reason: 'Structure is out of range.', distance, range: def.range };
  const damage = calculateBuildingDamage(state, attacker, building);
  const targetHpBefore = building.hp;
  const rawTargetHpAfter = targetHpBefore - damage;
  const portalReforms = building.type === 'portal' && !state.flags.bossSlain && rawTargetHpAfter <= 0;
  const gatesHold = gatesWouldHold(state, building, rawTargetHpAfter);
  const targetHpAfter = portalReforms ? 10 : gatesHold ? LAST_STAND_HP : Math.max(0, rawTargetHpAfter);
  return {
    ok: true,
    type: 'building',
    attackerName: attacker.name,
    targetName: building.name,
    targetFaction: building.faction,
    targetType: building.type,
    targetX: building.x,
    targetY: building.y,
    damage,
    targetHpBefore,
    targetHpAfter,
    rawTargetHpAfter,
    lethal: rawTargetHpAfter <= 0 && !portalReforms && !gatesHold,
    portalReforms,
    gatesHold,
    distance,
    range: def.range,
    siege: def.tags.includes('siege'),
    note: portalReforms ? 'The portal reforms until Vorgath is slain.' : gatesHold ? 'The gates will hold this once.' : rawTargetHpAfter <= 0 ? `${building.name} will fall.` : `${building.name} remains at ${targetHpAfter} HP.`
  };
}

export function attackBuilding(state, attackerId, buildingId) {
  const forecast = forecastBuildingAttack(state, attackerId, buildingId);
  if (!forecast.ok) return forecast;
  const attacker = state.units.find((u) => u.id === attackerId);
  const building = state.buildings.find((b) => b.id === buildingId);
  const damage = forecast.damage;
  const targetX = building.x;
  const targetY = building.y;
  const targetDestroyed = forecast.lethal && !forecast.portalReforms;
  const from = { x: attacker.x, y: attacker.y };
  if (forecast.gatesHold) holdTheGates(state, building);
  else building.hp -= damage;
  attacker.hasActed = true;
  delete attacker.order;
  const promotion = grantXp(state, attacker, targetDestroyed ? 2 : 1);
  let spoils = null;
  if (building.faction === 'dead' || attacker.faction === 'olundar' || building.faction === 'olundar') {
    addMessage(state, `${attacker.name} damages ${building.name} for ${damage}.`, attacker.faction === 'olundar' ? 'info' : 'danger');
  }
  if (building.hp <= 0) {
    if (building.type === 'portal' && !state.flags.bossSlain) {
      building.hp = 10;
      addMessage(state, 'The portal reforms around Vorgath’s command. Kill the Hollow Crown first.', 'danger');
    } else {
      const type = building.type;
      destroyBuilding(state, building.id, attacker.faction);
      if (attacker.faction === 'olundar' && building.faction === 'dead') {
        spoils = claimSpoils(state, type, STRUCTURE_SPOILS);
        if (spoils) addMessage(state, `Grave-goods recovered from the ${building.name}: ${formatCost(spoils)}.`, 'good');
      }
    }
  }
  recordStrike(state, {
    attackerId,
    attackerFaction: attacker.faction,
    from,
    to: { x: targetX, y: targetY },
    targetId: buildingId,
    targetFaction: building.faction,
    targetType: building.type,
    targetKind: 'building',
    damage,
    lethal: targetDestroyed,
    counter: 0
  });
  updateVisibility(state);
  return { ...forecast, ok: true, damage, targetX, targetY, targetDestroyed, spoils, promotion };
}

// War arts: one deliberate verb per company type, on a cooldown, spent in place of an
// ordinary strike. Every art is previewed before it is used.
export function warArtStatus(state, unit) {
  const art = unit ? WAR_ARTS[unit.type] : null;
  if (!art || unit.faction !== 'olundar') return null;
  const cooldown = Math.max(0, (unit.artReady || 0) - state.turn);
  return { ...art, cooldown, ready: cooldown === 0 && !unit.hasActed && state.status === 'playing' };
}

export function warArtTargets(state, unit) {
  const art = unit ? WAR_ARTS[unit.type] : null;
  if (!art || art.target !== 'unit' || unit.faction !== 'olundar') return [];
  return state.units.filter((foe) => (
    isEnemy(state, unit.faction, foe.faction) && isVisible(state, foe.x, foe.y)
    && manhattan(unit.x, unit.y, foe.x, foe.y) <= art.range
  ));
}

function mendTarget(state, unit) {
  return state.buildings
    .filter((b) => b.faction === 'olundar' && b.type !== 'road' && b.hp < b.maxHp && manhattan(b.x, b.y, unit.x, unit.y) <= 1)
    .sort((a, b) => (b.maxHp - b.hp) - (a.maxHp - a.hp))[0] || null;
}

const MEND_HP = 14;
const FIREPOT_SCORCH = 3;

export function forecastWarArt(state, unitId, targetId = null) {
  const unit = state.units.find((u) => u.id === unitId);
  const art = warArtStatus(state, unit);
  if (!art) return { ok: false, reason: 'That company knows no war art.' };
  if (unit.hasActed) return { ok: false, reason: `${unit.name} has already acted.` };
  if (art.cooldown) return { ok: false, reason: `${art.name} is ready again in ${art.cooldown} turn${art.cooldown === 1 ? '' : 's'}.` };
  if (art.id === 'mend') {
    const work = mendTarget(state, unit);
    if (!work) return { ok: false, reason: 'No damaged Olundaran building stands beside this engineer.' };
    const heal = Math.min(MEND_HP, work.maxHp - work.hp);
    return { ok: true, art: art.id, heal, targetId: work.id, targetName: work.name, targetX: work.x, targetY: work.y, note: `${work.name} mends ${heal} HP.` };
  }
  if (art.id === 'setSpears') return { ok: true, art: art.id, targetId: unit.id, targetX: unit.x, targetY: unit.y, note: 'Guard 2, and full-strength counterblows until your next turn.' };
  const foe = state.units.find((u) => u.id === targetId);
  if (!foe || !warArtTargets(state, unit).some((item) => item.id === foe.id)) return { ok: false, reason: `No foe in reach of ${art.name}.` };
  const base = { art: art.id, targetId: foe.id, targetX: foe.x, targetY: foe.y };
  if (art.id === 'markQuarry') return { ...base, ok: true, damage: 0, targetName: foe.name, note: `Every strike on ${foe.name} this turn lands for +2.` };
  const strike = forecastUnitAttack(state, unit.id, foe.id);
  if (!strike.ok) return strike;
  let damage = strike.damage;
  let counter = 0;
  const extra = {};
  if (art.id === 'shieldBash') {
    const push = { x: 2 * foe.x - unit.x, y: 2 * foe.y - unit.y };
    const immovable = getUnitDef(foe).tags.includes('boss');
    const open = !immovable && canEnter(state, foe, push.x, push.y);
    damage = open ? Math.max(1, damage - 2) : damage + 3;
    if (open) extra.push = push;
    extra.note = open ? `${foe.name} is shoved back to ${push.x},${push.y}.` : `${foe.name} has no room to fall back.`;
  } else if (art.id === 'pinningVolley') {
    damage = Math.max(1, Math.floor(damage / 2));
    extra.pins = !getUnitDef(foe).tags.includes('boss');
    extra.note = extra.pins ? `${foe.name} cannot move on its next turn.` : `${foe.name} cannot be pinned.`;
  } else if (art.id === 'wheelAway') {
    const back = Number.isInteger(unit.startX) ? { x: unit.startX, y: unit.startY } : null;
    if (back && (back.x !== unit.x || back.y !== unit.y) && canEnter(state, unit, back.x, back.y)) extra.wheel = back;
    extra.note = extra.wheel ? `Rides back to ${extra.wheel.x},${extra.wheel.y}.` : 'Strikes and holds its ground.';
  } else if (art.id === 'firepot') {
    counter = strike.counter;
    extra.splash = state.units
      .filter((other) => other.id !== foe.id && isEnemy(state, unit.faction, other.faction) && isVisible(state, other.x, other.y) && manhattan(other.x, other.y, foe.x, foe.y) === 1)
      .map((other) => ({ id: other.id, x: other.x, y: other.y, damage: FIREPOT_SCORCH, lethal: other.hp <= FIREPOT_SCORCH }));
    extra.note = extra.splash.length ? `Scorches ${extra.splash.length} beside it for ${FIREPOT_SCORCH}.` : 'No other foe stands beside it.';
  }
  const targetHpAfter = Math.max(0, foe.hp - damage);
  const lethal = targetHpAfter <= 0;
  if (lethal) {
    counter = 0;
    delete extra.push;
    if (art.id === 'shieldBash' || art.id === 'pinningVolley') extra.note = `${foe.name} falls.`;
  }
  return { ...strike, ...base, ...extra, ok: true, damage, counter, targetHpAfter, lethal };
}

export function useWarArt(state, unitId, targetId = null) {
  const forecast = forecastWarArt(state, unitId, targetId);
  if (!forecast.ok) return forecast;
  const unit = state.units.find((u) => u.id === unitId);
  const art = WAR_ARTS[unit.type];
  const rest = () => {
    unit.hasActed = true;
    unit.artReady = state.turn + art.cooldown;
    delete unit.order;
  };
  if (art.id === 'mend') {
    const work = state.buildings.find((b) => b.id === forecast.targetId);
    work.hp += forecast.heal;
    rest();
    addMessage(state, `${unit.name} mends ${work.name} for ${forecast.heal} HP.`, 'good');
    return { ...forecast, reason: `${work.name} mended for ${forecast.heal} HP.` };
  }
  if (art.id === 'setSpears') {
    unit.fortified = 2;
    unit.braced = true;
    rest();
    addMessage(state, `${unit.name} sets spears.`, 'info');
    return { ...forecast, reason: `${unit.name} sets spears. Guard 2, and it answers every blow in full.` };
  }
  const foe = state.units.find((u) => u.id === targetId);
  if (art.id === 'markQuarry') {
    foe.marked = state.turn;
    rest();
    addMessage(state, `${unit.name} marks ${foe.name} for the legions.`, 'good');
    return { ...forecast, reason: `${foe.name} is marked: +2 to every strike on it this turn.` };
  }
  rest();
  const result = resolveUnitStrike(state, forecast, unitId, targetId);
  if (!result.targetDestroyed) {
    if (forecast.push) {
      foe.x = forecast.push.x;
      foe.y = forecast.push.y;
      foe.fortified = 0;
    }
    if (forecast.pins) foe.pinned = true;
  }
  if (forecast.wheel && state.units.includes(unit)) {
    unit.x = forecast.wheel.x;
    unit.y = forecast.wheel.y;
  }
  const scorched = [];
  let rout = Boolean(result.rout);
  for (const hit of forecast.splash || []) {
    const other = state.units.find((u) => u.id === hit.id);
    if (!other) continue;
    other.hp -= hit.damage;
    scorched.push({ ...hit, type: other.type, faction: other.faction });
    if (other.hp > 0) continue;
    removeUnit(state, other.id, unit.faction);
    if (state.units.includes(unit)) grantXp(state, unit, 2);
    if (other.faction === 'dead') claimSpoils(state, other.type);
    addMessage(state, `${other.name} burns in the firepot.`, 'good');
    if (state.units.includes(unit) && grantRout(unit)) rout = true;
  }
  updateVisibility(state);
  return { ...result, rout, art: art.id, splash: scorched, reason: `${art.name}. ${forecast.note || ''}`.trim() };
}

function calculateBuildingDamage(state, attacker, building) {
  const def = getUnitDef(attacker);
  let damage = def.attack + unitRank(attacker).attack + armsOf(attacker);
  if (attacker.faction === 'olundar' && hasTrial(state, 'coffers') && state.edicts?.sunSteelTurn === state.turn) damage += 2;
  if (def.tags.includes('siege')) damage += hasLaurel(state, 'siegeTrain', attacker.faction) ? 10 : 6;
  if (building.type === 'portal' && !state.flags.bossSlain) {
    damage = Math.max(1, Math.floor(damage / 3));
  }
  return damage;
}

function calculateUnitDamage(state, attacker, defender) {
  const aDef = getUnitDef(attacker);
  const dDef = getUnitDef(defender);
  const defenderTile = tileAt(state, defender.x, defender.y);
  const attackerTile = tileAt(state, attacker.x, attacker.y);
  let damage = aDef.attack + unitRank(attacker).attack + armsOf(attacker);
  for (const modifier of strikeModifiers(state, attacker, defender)) damage += modifier.amount;
  if (attacker.faction === 'olundar' && hasTrial(state, 'coffers') && state.edicts?.sunSteelTurn === state.turn) damage += 2;
  damage -= dDef.armor;
  damage -= TERRAIN[defenderTile.terrain].defense || 0;
  damage -= defender.fortified || 0;
  if (defender.scarred === true && defender.faction === 'olundar') damage -= 1;
  if (defender.scarred === 'honored' && defender.faction === 'olundar') damage -= 1;
  if (aDef.range > 1 && attackerTile.terrain === 'hills') damage += 1;
  if (aDef.tags.includes('spear') && dDef.tags.includes('mounted')) damage += 3;
  if (aDef.tags.includes('undead') && defenderTile.terrain === 'blight') damage += 1;
  if (!aDef.tags.includes('undead') && dDef.tags.includes('undead') && nearBuilding(state, attacker.x, attacker.y, 'shrine', attacker.faction, 3)) damage += 1;
  return Math.max(1, damage);
}

// Vorgath is held together by what serves him. Every captain felled and every deadwork razed
// takes some of his strength, so holding the valley well also shortens the war.
export const CROWN_TOLL = 4;
const CROWN_FLOOR = 18;
function weakenCrown(state) {
  const boss = state.units.find((u) => u.type === 'lichBoss' && u.faction === 'dead');
  if (!boss || boss.maxHp <= CROWN_FLOOR) return;
  boss.maxHp = Math.max(CROWN_FLOOR, boss.maxHp - CROWN_TOLL);
  boss.hp = Math.min(boss.hp, boss.maxHp);
  addMessage(state, `The Hollow Crown dims. Vorgath can stand no more than ${boss.maxHp} wounds now.`, 'good');
}

function removeUnit(state, unitId, felledBy = null) {
  const fallen = state.units.find((u) => u.id === unitId);
  state.units = state.units.filter((u) => u.id !== unitId);
  if (state.selectedUnitId === unitId) state.selectedUnitId = null;
  if (fallen?.captain && felledBy !== 'olundar') {
    // Another banner's kill, or the grave taking its own, earns Olundar nothing, and it is
    // only news if someone was there to see it.
    if (isVisible(state, fallen.x, fallen.y)) addMessage(state, `${fallen.name} is cast down and the march loses its voice.`, 'good');
  } else if (fallen?.captain && state.laurels) {
    state.laurels.captainsSlain += 1;
    weakenCrown(state);
    recordTurnEvent(state, { kind: 'captain', name: fallen.name, x: fallen.x, y: fallen.y });
    addMessage(state, offerLaurel(state, 'captain', fallen.name)
      ? `${fallen.name} is cast down and the march loses its voice. Choose a laurel.`
      : `${fallen.name} is cast down and the march loses its voice.`, 'good');
  }
  // However Vorgath falls (a strike, a counterblow, an ally's blade), the Crown is broken.
  if (fallen?.type === 'lichBoss' && !state.flags.bossSlain) {
    state.flags.bossSlain = true;
    // The Portal flares as its master falls, so the last march always has a place to go.
    const portal = state.buildings.find((b) => b.type === 'portal' && b.faction === 'dead');
    if (portal) revealRadius(state, portal.x, portal.y, 1);
    addMessage(state, `Vorgath the Hollow Crown collapses into ash. The Bone Portal${portal ? ` flares at ${portal.x},${portal.y} and` : ''} can now be destroyed.`, 'good');
  }
}

function destroyBuilding(state, buildingId, attackerFaction = null) {
  const building = state.buildings.find((b) => b.id === buildingId);
  if (!building) return;
  if (building.type === 'city' && building.faction === 'olundar') {
    state.status = 'lost';
    state.winner = 'dead';
    addMessage(state, 'Olundar Prime has fallen. The living age ends.', 'danger');
  } else if (building.type === 'city' && attackerFaction === 'dead') {
    const oldFaction = building.faction;
    state.buildings = state.buildings.filter((b) => b.id !== buildingId);
    addBuilding(state, 'necropolis', 'dead', building.x, building.y, { complete: true, name: `Necropolis of ${building.name}` });
    addMessage(state, `${state.factions[oldFaction].name} loses ${building.name}; a necropolis rises.`, 'danger');
  } else {
    state.buildings = state.buildings.filter((b) => b.id !== buildingId);
    if (building.type === 'portal') {
      state.flags.portalDestroyed = true;
      state.flags.portalBreaker = attackerFaction;
      state.status = 'won';
      state.winner = 'olundar';
      addMessage(state, 'The Bone Portal shatters. The Deadwalker invasion is broken. Olundar survives.', 'good');
    } else if (building.faction === 'dead' && attackerFaction === 'olundar') {
      if (building.type !== 'portal') {
        state.flags.deadStrongholdsDestroyed = (state.flags.deadStrongholdsDestroyed || 0) + 1;
        weakenCrown(state);
        if (state.laurels && !state.laurels.stronghold) {
          state.laurels.stronghold = true;
          if (offerLaurel(state, 'stronghold', building.name)) addMessage(state, `${building.name} is razed. A laurel is owed to the companies that broke it.`, 'good');
        }
        gainResources(state.factions.olundar.resources, { influence: 1, morale: 1 });
        state.factions.olundar.resources.morale = Math.min(12, state.factions.olundar.resources.morale || 0);
      }
      addMessage(state, `${building.name} destroyed. Blight nearby begins to weaken.`, 'good');
      cleanseAround(state, building.x, building.y, 2);
    }
  }
  if (state.selectedBuildingId === buildingId) state.selectedBuildingId = null;
}

// Olundar fields few companies, and each one matters. The realm flies a set number of war
// banners: every kind of hall it raises, and every tier of the capital, adds one. Scouts
// and engineers march under none.
export const BASE_BANNERS = 7;
const BANNER_HALLS = ['barracks', 'archeryYard', 'stable', 'workshop', 'outpost'];
const needsBanner = (unitType) => !['engineer', 'scout'].includes(unitType);

export function bannerStatus(state) {
  const own = state.buildings.filter((b) => b.faction === 'olundar');
  const halls = BANNER_HALLS.map((type) => ({ type, name: BUILDING_TYPES[type].name, raised: own.some((b) => b.type === type && b.turnsLeft <= 0) }));
  const capital = own.find((b) => b.type === 'city');
  const used = state.units.filter((u) => u.faction === 'olundar' && needsBanner(u.type)).length
    + own.reduce((sum, b) => sum + (b.queue || []).filter((entry) => needsBanner(entry.unitType)).length, 0);
  const limit = BASE_BANNERS + halls.filter((hall) => hall.raised).length + (capital?.upgraded || 0);
  return { used, limit, free: Math.max(0, limit - used), halls };
}

// Arms: wood, iron and gold put better steel in a company's hands, for good. It is where a rich
// realm turns its stores into strength once the banners are full.
export const ARMS_TIERS = [
  { name: 'Tempered arms', cost: { wood: 16, iron: 5, gold: 14 } },
  { name: 'Sun-forged arms', cost: { wood: 34, iron: 18, gold: 28 } },
  { name: 'Arms of the First Legion', cost: { wood: 60, iron: 40, gold: 48 } }
];
export const ARMS_HP = 4;

// What a company strikes with before ground, friends, and laurels: the number its card shows.
export function attackOf(unit) {
  return getUnitDef(unit).attack + unitRank(unit).attack + armsOf(unit) + (unit.bound || 0) + (unit.captain?.attack || 0);
}

export function armsOf(unit) {
  return unit?.arms || 0;
}

export function armsOffer(state, unit) {
  if (!unit || unit.faction !== 'olundar' || !needsBanner(unit.type)) return null;
  const next = ARMS_TIERS[armsOf(unit)];
  if (!next) return null;
  if (!isTileSupplied(state, unit.x, unit.y)) return { ...next, ok: false, reason: 'Bring the company within supply of a city, outpost, or road to re-arm it.' };
  if (!canAfford(state.factions.olundar.resources, next.cost)) return { ...next, ok: false, reason: `Need ${formatCost(missingCost(state.factions.olundar.resources, next.cost))}.` };
  return { ...next, ok: true, reason: '' };
}

export function armCompany(state, unitId) {
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit) return { ok: false, reason: 'Unit not found.' };
  const offer = armsOffer(state, unit);
  if (!offer) return { ok: false, reason: `${unit.name} can carry no better arms.` };
  if (!offer.ok) return { ok: false, reason: offer.reason };
  payCost(state.factions.olundar.resources, offer.cost);
  unit.arms = armsOf(unit) + 1;
  unit.maxHp += ARMS_HP;
  unit.hp = Math.min(unit.maxHp, unit.hp + ARMS_HP);
  addMessage(state, `${unit.name} takes up ${offer.name.toLowerCase()}: +1 attack, +${ARMS_HP} health.`, 'good');
  return { ok: true, reason: `${unit.name} takes up ${offer.name.toLowerCase()}.`, unitId: unit.id };
}

export function startTraining(state, buildingId, unitType) {
  const building = state.buildings.find((b) => b.id === buildingId);
  const unitDef = UNIT_TYPES[unitType];
  if (!building || !unitDef) return { ok: false, reason: 'Training option not found.' };
  if (building.faction !== 'olundar') return { ok: false, reason: 'You only train from Olundar buildings.' };
  if (building.turnsLeft > 0) return { ok: false, reason: 'This building is still under construction.' };
  const bDef = getBuildingDef(building);
  if (!bDef.trains.includes(unitType)) return { ok: false, reason: `${bDef.name} cannot train ${unitDef.name}.` };
  if (building.queue.length >= trainingQueueLimit(building)) return { ok: false, reason: 'Training queue is full.' };
  if (needsBanner(unitType) && !bannerStatus(state).free) return { ok: false, reason: 'Every war banner is taken. A new kind of hall or a higher tier of Olundar Prime adds one.' };
  const resources = state.factions.olundar.resources;
  if (!canAfford(resources, unitDef.cost)) return { ok: false, reason: `Need ${formatCost(missingCost(resources, unitDef.cost))}.` };
  payCost(resources, unitDef.cost);
  building.queue.push({ unitType, turnsLeft: trainingTurnsFor(building, unitType) });
  addMessage(state, `${unitDef.name} training begun at ${building.name}.`, 'info');
  return { ok: true, reason: `${unitDef.name} training begun.` };
}

export function upgradeBuilding(state, buildingId) {
  const building = state.buildings.find((b) => b.id === buildingId);
  if (!building) return { ok: false, reason: 'Building not found.' };
  if (building.faction !== 'olundar') return { ok: false, reason: 'Only Olundaran buildings can be upgraded.' };
  if (building.turnsLeft > 0) return { ok: false, reason: 'Finish construction before upgrading.' };
  if ((building.upgraded || 0) >= 2) return { ok: false, reason: `${building.name} is already fully upgraded.` };
  const cost = upgradeCostFor(building);
  const resources = state.factions.olundar.resources;
  if (!canAfford(resources, cost)) return { ok: false, reason: `Need ${formatCost(missingCost(resources, cost))}.` };
  payCost(resources, cost);
  building.upgraded = (building.upgraded || 0) + 1;
  const hpBoost = Math.ceil(getBuildingDef(building).hp * 0.25);
  building.maxHp += hpBoost;
  building.hp = Math.min(building.maxHp, building.hp + hpBoost);
  if (building.type === 'city') {
    state.factions.olundar.housing += 10;
    state.factions.olundar.resources.morale = Math.min(12, (state.factions.olundar.resources.morale || 0) + 1);
  }
  addMessage(state, `${building.name} upgraded to tier ${building.upgraded + 1}.`, 'good');
  updateVisibility(state);
  return { ok: true, reason: `${building.name} upgraded to tier ${building.upgraded + 1}.` };
}

export function upgradeCostFor(buildingOrType) {
  const type = typeof buildingOrType === 'string' ? buildingOrType : buildingOrType.type;
  const level = typeof buildingOrType === 'string' ? 0 : (buildingOrType.upgraded || 0);
  const def = BUILDING_TYPES[type];
  const base = Object.keys(def.cost || {}).length ? def.cost : fallbackUpgradeCost(type);
  const multiplier = level + 1;
  const cost = {};
  for (const [resource, amount] of Object.entries(base)) {
    cost[resource] = Math.max(2, Math.ceil(amount * (0.65 + multiplier * 0.35)));
  }
  if (!cost.gold) cost.gold = 6 + multiplier * 4;
  return cost;
}

export function trainingQueueLimit(building) {
  return 3 + (building.upgraded || 0);
}

export function trainingTurnsFor(building, unitType) {
  const unitDef = UNIT_TYPES[unitType];
  return Math.max(1, unitDef.trainTurns - Math.floor((building.upgraded || 0) / 2));
}

function fallbackUpgradeCost(type) {
  if (type === 'city') return { wood: 24, stone: 16, gold: 18 };
  if (type === 'road') return { stone: 4, gold: 4 };
  if (type === 'wall' || type === 'watchtower') return { wood: 10, stone: 12, gold: 6 };
  return { wood: 12, stone: 8, gold: 8 };
}

export function startConstruction(state, builderId, buildingType, x, y) {
  const builder = state.units.find((u) => u.id === builderId);
  const def = BUILDING_TYPES[buildingType];
  if (!builder || builder.faction !== 'olundar') return { ok: false, reason: 'Select an Olundaran engineer.' };
  if (!def || !def.buildableBy.includes(builder.type)) return { ok: false, reason: 'That unit cannot build this.' };
  if (builder.hasActed) return { ok: false, reason: `${builder.name} has already acted.` };
  if (manhattan(builder.x, builder.y, x, y) > 1) return { ok: false, reason: 'Engineers build on their tile or an adjacent tile.' };
  const validation = canBuildOn(state, buildingType, x, y);
  if (!validation.ok) return validation;
  const resources = state.factions.olundar.resources;
  if (!canAfford(resources, def.cost)) return { ok: false, reason: `Need ${formatCost(missingCost(resources, def.cost))}.` };
  payCost(resources, def.cost);
  const turns = buildTurnsFor(state, buildingType);
  const building = addBuilding(state, buildingType, 'olundar', x, y, { turnsLeft: turns });
  building.workTurns = turns;
  if (hasLaurel(state, 'masterMasons') && ['wall', 'watchtower'].includes(buildingType)) {
    building.maxHp += 12;
    building.hp += 12;
  }
  builder.hasActed = true;
  builder.fortified = 0;
  delete builder.order;
  addMessage(state, `${def.name} construction started at ${x},${y}.`, 'info');
  updateVisibility(state);
  return { ok: true, building, reason: `${def.name} construction started.` };
}

export function buildTurnsFor(state, buildingType) {
  const turns = BUILDING_TYPES[buildingType]?.buildTurns || 0;
  return hasLaurel(state, 'masterMasons') ? Math.max(1, turns - 1) : turns;
}

export function canBuildOn(state, buildingType, x, y) {
  const def = BUILDING_TYPES[buildingType];
  const tile = tileAt(state, x, y);
  if (!def || !tile) return { ok: false, reason: 'Invalid build target.' };
  if (!isVisible(state, x, y)) return { ok: false, reason: 'You need eyes on the tile before building.' };
  if (!TERRAIN[tile.terrain].passable || tile.terrain === 'blight') return { ok: false, reason: 'Cannot build on that terrain.' };
  if (buildingAt(state, x, y)) return { ok: false, reason: 'A structure already occupies that tile.' };
  if (unitAt(state, x, y) && buildingType !== 'road') return { ok: false, reason: 'A unit blocks construction.' };
  if (buildingType === 'road' && tile.road) return { ok: false, reason: 'Road already exists here.' };
  if (buildingType === 'farm' && !(tile.terrain === 'plains' || tile.terrain === 'marsh' || adjacentTerrain(state, x, y, 'river'))) {
    return { ok: false, reason: 'Farms need plains, marsh reclamation, or a river-adjacent tile.' };
  }
  if (buildingType === 'lumberCamp' && tile.terrain !== 'forest') return { ok: false, reason: 'Lumber camps need forests.' };
  if (buildingType === 'mine' && !(tile.terrain === 'hills' || tile.terrain === 'ruins')) return { ok: false, reason: 'Mines need hills or ruins.' };
  if (!['road', 'wall', 'watchtower'].includes(buildingType) && !nearSupply(state, x, y)) {
    return { ok: false, reason: 'Major buildings must be within supply range of a city, outpost, or road network.' };
  }
  return { ok: true };
}

function adjacentTerrain(state, x, y, terrain) {
  return neighbors4(x, y).some((n) => tileAt(state, n.x, n.y).terrain === terrain);
}

export function isTileSupplied(state, x, y) {
  return inBounds(x, y) && nearSupply(state, x, y);
}

function nearSupply(state, x, y) {
  return state.buildings.some((b) => b.faction === 'olundar' && b.turnsLeft <= 0 && ['city', 'outpost', 'road'].includes(b.type) && manhattan(b.x, b.y, x, y) <= 6);
}

function tributeLedgerTag(state, factionId) {
  const exchange = activeTributeExchange(state, factionId);
  return exchange ? [`Tribute due T${exchange.dueTurn}`] : [];
}

function activeTributeExchange(state, factionId) {
  const exchange = state.flags?.tributeExchanges?.[factionId];
  if (!exchange || exchange.resolved) return null;
  return exchange;
}

function resolveTributeExchanges(state) {
  const pending = state.flags?.tributeExchanges;
  if (!pending) return;
  for (const [factionId, exchange] of Object.entries(pending)) {
    if (!exchange || exchange.resolved || state.turn < exchange.dueTurn) continue;
    const target = state.factions[factionId];
    const actor = state.factions.olundar;
    exchange.resolved = true;
    if (!target || actor.atWar?.[factionId] || target.atWar?.olundar) {
      addMessage(state, `${target?.name || 'The faction'} keeps the tribute. Rivalry voids the hostage return.`, 'danger');
      recordDiplomaticMemory(state, factionId, 'grievance', 'Tribute Voided', 'Open rivalry ended the hostage exchange before the company could muster.', 1);
      continue;
    }
    const muster = tributeMusterFor(factionId);
    const anchor = actor.pacts?.[factionId]
      ? state.buildings.find((building) => building.faction === 'olundar' && building.type === 'city')
      : state.buildings.find((building) => building.faction === factionId && building.type === 'city');
    const spawn = anchor ? findSpawnNear(state, anchor.x, anchor.y, factionId) : null;
    if (!spawn) {
      addMessage(state, `${target.name} honors the tribute, but no open ground remains for the company.`, 'info');
      recordDiplomaticMemory(state, factionId, 'fulfilled', 'Hostage Honored', `${target.name} accepted the tribute, but the company had no open muster ground.`, 1);
      continue;
    }
    addUnit(state, muster.type, factionId, spawn.x, spawn.y, { name: muster.name });
    addMessage(state, `${target.name} honors the hostage tribute. ${muster.name} takes the field.`, 'good');
    recordDiplomacy(state, factionId, 'tribute', 'Hostage company mustered', `${muster.name} arrived from the tribute exchange.`, 'good');
    recordDiplomaticMemory(state, factionId, 'fulfilled', 'Hostage Returned', `${target.name} returned the hostage tribute with ${muster.name}.`, 2);
  }
}

function tributeMusterFor(factionId) {
  if (factionId === 'veyr') return { type: 'cavalry', name: 'Veyr Hostage-Rider' };
  if (factionId === 'mire') return { type: 'archer', name: 'Mire Hostage-Archer' };
  return { type: 'spearGuard', name: 'Dawnward Hostage-Spear' };
}

export function performDiplomacy(state, targetFaction, actionId) {
  normalizeCampaignState(state);
  const actor = state.factions.olundar;
  const target = state.factions[targetFaction];
  const action = DIPLOMACY_ACTIONS[actionId];
  if (!target || !target.discovered || targetFaction === 'dead') return { ok: false, reason: 'That civilization is not available for diplomacy.' };
  if (!action) return { ok: false, reason: 'Unknown diplomatic action.' };
  if (actor.atWar?.[targetFaction] || target.atWar?.olundar) return { ok: false, reason: `${target.name} is openly hostile. Diplomacy is closed.` };
  if (actionId === 'pact' && actor.pacts[targetFaction]) return { ok: false, reason: 'A Survival Pact is already active.' };
  if (actionId === 'trade' && actor.trades[targetFaction]) return { ok: false, reason: 'Trade is already open.' };
  if (actionId === 'tribute' && activeTributeExchange(state, targetFaction)) return { ok: false, reason: 'A hostage tribute is already on the road.' };
  if (actionId === 'tribute' && (actor.population || 0) < 8) return { ok: false, reason: 'Need 8 population to spare an envoy.' };
  if (!canAfford(actor.resources, action.cost)) return { ok: false, reason: `Need ${formatCost(missingCost(actor.resources, action.cost))}.` };
  payCost(actor.resources, action.cost);
  actor.relations[targetFaction] = clampRelation((actor.relations[targetFaction] ?? 0) + action.relation);
  target.relations.olundar = actor.relations[targetFaction];
  if (actionId === 'pact') {
    if (actor.relations[targetFaction] >= 35) {
      actor.pacts[targetFaction] = true;
      target.pacts.olundar = true;
      addMessage(state, `${target.name} accepts a Survival Pact. Their scouts now share vision and may send aid.`, 'good');
      recordDiplomacy(state, targetFaction, actionId, 'Survival Pact signed', 'Shared vision and emergency aid are now available.', 'good');
      recordDiplomaticMemory(state, targetFaction, 'promise', 'Survival Pact Oath', 'Olundar and this civilization publicly promised shared sight and emergency aid.', 2);
    } else {
      addMessage(state, `${target.name} respects the offer but wants more trust before a pact.`, 'info');
      recordDiplomacy(state, targetFaction, actionId, 'Pact deferred', 'Trust improved, but the pact threshold was not reached.', 'info');
      recordDiplomaticMemory(state, targetFaction, 'promise', 'Pact Overture', 'Olundar offered a survival oath, even though trust was not high enough yet.', 1);
    }
  } else if (actionId === 'trade') {
    actor.trades[targetFaction] = true;
    target.trades.olundar = true;
    addMessage(state, `Trade opened with ${target.name}. Gold income improves.`, 'good');
    recordDiplomacy(state, targetFaction, actionId, 'Trade opened', 'Gold and food income improve while trust rises.', 'good');
    recordDiplomaticMemory(state, targetFaction, 'promise', 'Trade Compact', 'Merchants now have a standing compact that makes future cooperation easier to defend.', 1);
  } else if (actionId === 'aid') {
    let aidOutcome = 'Aid refused';
    let aidDetail = 'The request cost influence and trust because relations were too uncertain.';
    let aidTone = 'danger';
    if ((actor.relations[targetFaction] ?? 0) >= 20) {
      if (targetFaction === 'dawn') {
        const spawn = findSpawnNear(state, 7, 16, 'olundar');
        if (spawn) welcomeCompany(state, addUnit(state, 'spearGuard', 'olundar', spawn.x, spawn.y, { name: 'Dawnward Oath-Spear' }));
      } else if (targetFaction === 'veyr') {
        gainResources(actor.resources, { gold: 30, iron: 8 });
      } else if (targetFaction === 'mire') {
        const spawn = findSpawnNear(state, 7, 16, 'olundar');
        if (spawn) welcomeCompany(state, addUnit(state, 'scout', 'olundar', spawn.x, spawn.y, { name: 'Mireclan Guide' }));
      }
      addMessage(state, `${target.name} answers with emergency aid.`, 'good');
      aidOutcome = 'Aid answered';
      aidDetail = 'The request succeeded, but relations cooled after the favor.';
      aidTone = 'good';
      recordDiplomaticMemory(state, targetFaction, 'fulfilled', 'Aid Answered', `${target.name} spent real stores or troops when Olundar asked for help.`, 2);
    } else {
      addMessage(state, `${target.name} refuses aid; relations are too uncertain.`, 'danger');
      recordDiplomaticMemory(state, targetFaction, 'grievance', 'Aid Request Strained Talks', 'Olundar asked for war aid before there was enough trust to make the demand bearable.', 1);
    }
    actor.relations[targetFaction] = clampRelation((actor.relations[targetFaction] ?? 0) - 4);
    target.relations.olundar = actor.relations[targetFaction];
    recordDiplomacy(state, targetFaction, actionId, aidOutcome, aidDetail, aidTone);
  } else if (actionId === 'pressure') {
    gainResources(actor.resources, { gold: 18, food: 12 });
    addMessage(state, `Olundar pressures ${target.name} for supplies. It works, but trust suffers.`, 'danger');
    if (actor.relations[targetFaction] <= -45) {
      actor.atWar[targetFaction] = true;
      target.atWar.olundar = true;
      addMessage(state, `${target.name} declares Olundar a rival even as the dead advance.`, 'danger');
      recordDiplomacy(state, targetFaction, actionId, 'Pressure caused rivalry', 'Supplies were taken, but open rivalry now blocks diplomacy.', 'danger');
      recordDiplomaticMemory(state, targetFaction, 'grievance', 'Pressure Broke Trust', 'Olundar extracted supplies so harshly that this front became a rivalry.', 5);
    } else {
      recordDiplomacy(state, targetFaction, actionId, 'Pressure extracted supplies', 'Olundar gained food and gold at a serious trust cost.', 'danger');
      recordDiplomaticMemory(state, targetFaction, 'grievance', 'Supplies Pressured', 'Olundar took food and gold under duress; future requests will carry this resentment.', 3);
    }
  } else if (actionId === 'tribute') {
    actor.population = Math.max(1, (actor.population || 0) - 1);
    const dueTurn = state.turn + 3;
    state.flags.tributeExchanges[targetFaction] = { dueTurn, resolved: false };
    addMessage(state, `${target.name} accepts the hostage tribute. Their company is due on turn ${dueTurn}.`, 'good');
    recordDiplomacy(state, targetFaction, actionId, 'Hostage tribute sent', `Gold, food, and an envoy are on the road. A company musters on turn ${dueTurn}.`, 'good');
    recordDiplomaticMemory(state, targetFaction, 'promise', 'Hostage Tribute', `Olundar sent stores and a living envoy. ${target.name} promised a company on turn ${dueTurn}.`, 2);
  }
  updateVisibility(state);
  return { ok: true };
}

export function makeDiplomaticPromise(state, targetFaction, promiseId) {
  normalizeCampaignState(state);
  const actor = state.factions.olundar;
  const target = state.factions[targetFaction];
  const promise = DIPLOMATIC_PROMISES[promiseId];
  if (!target || !target.discovered || targetFaction === 'dead') return { ok: false, reason: 'That civilization is not available for promises.' };
  if (!promise || promise.factionId !== targetFaction) return { ok: false, reason: 'Unknown faction promise.' };
  if (actor.atWar?.[targetFaction] || target.atWar?.olundar) return { ok: false, reason: `${target.name} is openly hostile. Promises are unavailable.` };
  if (state.flags.factionPromises[promiseId]) return { ok: false, reason: 'That promise has already been kept.' };
  if (!canAfford(actor.resources, promise.cost)) return { ok: false, reason: `Need ${formatCost(missingCost(actor.resources, promise.cost))}.` };

  payCost(actor.resources, promise.cost);
  actor.relations[targetFaction] = clampRelation((actor.relations[targetFaction] ?? 0) + promise.relation);
  target.relations.olundar = actor.relations[targetFaction];
  const outcome = applyDiplomaticPromiseOutcome(state, promise);
  state.flags.factionPromises[promiseId] = state.turn;
  addMessage(state, `${target.name}: ${outcome.text}`, outcome.tone);
  recordDiplomacy(state, targetFaction, promiseId, promise.name, outcome.detail, outcome.tone);
  recordDiplomaticMemory(state, targetFaction, 'fulfilled', promise.name, outcome.memoryDetail, promise.memory);
  updateVisibility(state);
  return { ok: true, reason: outcome.text, outcome };
}

export function resolvePromiseDemand(state, targetFaction, demandId, choiceId) {
  normalizeCampaignState(state);
  const actor = state.factions.olundar;
  const target = state.factions[targetFaction];
  const promise = Object.values(DIPLOMATIC_PROMISES).find((entry) => entry.factionId === targetFaction && entry.demand?.id === demandId);
  const demand = promise?.demand;
  if (!target || !target.discovered || targetFaction === 'dead') return { ok: false, reason: 'That civilization is not available for promise demands.' };
  if (!promise || !demand) return { ok: false, reason: 'Unknown promise demand.' };
  if (actor.atWar?.[targetFaction] || target.atWar?.olundar) return { ok: false, reason: `${target.name} is openly hostile. Promise demands are unavailable.` };
  const keptTurn = Number(state.flags.factionPromises?.[promise.id]) || 0;
  if (!keptTurn) return { ok: false, reason: 'That promise has not been kept yet.' };
  if (state.turn < keptTurn + demand.delay) return { ok: false, reason: 'That promise demand is not active yet.' };
  if (state.flags.promiseDemands[demand.id]) return { ok: false, reason: 'That promise demand has already been resolved.' };

  if (choiceId === 'answer') {
    if (!canAfford(actor.resources, demand.cost)) return { ok: false, reason: `Need ${formatCost(missingCost(actor.resources, demand.cost))}.` };
    payCost(actor.resources, demand.cost);
    actor.relations[targetFaction] = clampRelation((actor.relations[targetFaction] ?? 0) + demand.relation);
    target.relations.olundar = actor.relations[targetFaction];
    const outcome = applyPromiseDemandAnswer(state, demand);
    const detail = outcome.detail;
    state.flags.promiseDemands[demand.id] = { status: 'answered', turn: state.turn, detail };
    addMessage(state, `${target.name}: ${outcome.text}`, 'good');
    recordDiplomacy(state, targetFaction, demand.id, `Answered: ${demand.name}`, detail, 'good');
    recordDiplomaticMemory(state, targetFaction, 'fulfilled', demand.name, outcome.memoryDetail, demand.memory);
    updateVisibility(state);
    return { ok: true, reason: outcome.text, outcome };
  }

  if (choiceId === 'ignore') {
    actor.relations[targetFaction] = clampRelation((actor.relations[targetFaction] ?? 0) - 8);
    target.relations.olundar = actor.relations[targetFaction];
    const detail = `${target.name} records that Olundar ignored the follow-through demand behind ${promise.name}.`;
    state.flags.promiseDemands[demand.id] = { status: 'ignored', turn: state.turn, detail };
    addMessage(state, `${target.name} resents the ignored demand: ${demand.name}.`, 'danger');
    recordDiplomacy(state, targetFaction, demand.id, `Ignored: ${demand.name}`, detail, 'danger');
    recordDiplomaticMemory(state, targetFaction, 'grievance', `Ignored: ${demand.name}`, detail, demand.memory + 1);
    const enforcement = enforceBrokenPromise(state, targetFaction, demand);
    updateVisibility(state);
    return { ok: true, reason: enforcement?.detail || detail, outcome: { tone: 'danger', text: enforcement?.detail || detail, enforcement } };
  }

  return { ok: false, reason: 'Unknown demand response.' };
}

function enforceBrokenPromise(state, targetFaction, demand) {
  const actor = state.factions.olundar;
  const target = state.factions[targetFaction];
  const memory = ensureDiplomacyMemory(state, targetFaction);
  const penalties = [];
  if (actor.trades?.[targetFaction] || target.trades?.olundar) {
    delete actor.trades[targetFaction];
    delete target.trades.olundar;
    penalties.push(`${target.name} closes trade routes in a promise embargo.`);
    recordDiplomacy(state, targetFaction, `${demand.id}:embargo`, 'Trade embargoed', `${target.name} cut trade after Olundar ignored ${demand.name}.`, 'danger');
    recordDiplomaticMemory(state, targetFaction, 'grievance', 'Trade Embargo', `${target.name} enforced the broken promise by closing trade routes.`, 1);
  }
  if (actor.pacts?.[targetFaction] && memory.grievances >= 3) {
    delete actor.pacts[targetFaction];
    delete target.pacts.olundar;
    delete actor.fieldOrders[targetFaction];
    penalties.push(`${target.name} dissolves the Survival Pact until trust is repaired.`);
    recordDiplomacy(state, targetFaction, `${demand.id}:pactDissolved`, 'Survival Pact dissolved', `${target.name} dissolved the pact after stacked broken-promise grievances.`, 'danger');
    recordDiplomaticMemory(state, targetFaction, 'grievance', 'Pact Dissolved', `${target.name} withdrew shared sight and field orders after Olundar broke the follow-through demand.`, 2);
  }
  if (!actor.trades?.[targetFaction] && !actor.pacts?.[targetFaction]) {
    const raid = brokenPromiseRaidPenalty(targetFaction);
    applyResourceLoss(actor.resources, raid.loss);
    penalties.push(`${target.name} sanctions border stores: ${formatCost(raid.loss)} lost.`);
    recordDiplomacy(state, targetFaction, `${demand.id}:raid`, raid.label, `${target.name} answered the ignored promise with ${raid.detail}.`, 'danger');
    recordDiplomaticMemory(state, targetFaction, 'grievance', raid.label, `${target.name} enforced the broken promise with ${raid.detail}.`, 1);
  }
  if (!penalties.length) return null;
  const detail = penalties.join(' ');
  addMessage(state, detail, 'danger');
  return { detail, penalties };
}

function brokenPromiseRaidPenalty(targetFaction) {
  if (targetFaction === 'dawn') return { label: 'Border Stores Withheld', detail: 'a defensive embargo on frontier stone and wood', loss: { wood: 8, stone: 6 } };
  if (targetFaction === 'veyr') return { label: 'Caravan Raid', detail: 'a fast caravan raid on gold and food stores', loss: { gold: 12, food: 10 } };
  if (targetFaction === 'mire') return { label: 'Guide Stores Vanish', detail: 'marsh guides pulling food and influence support', loss: { food: 8, influence: 1 } };
  return { label: 'Promise Sanction', detail: 'a border sanction on stores', loss: { gold: 8 } };
}

function applyResourceLoss(resources, loss = {}) {
  for (const [resource, amount] of Object.entries(loss)) {
    resources[resource] = Math.max(0, (resources[resource] || 0) - amount);
  }
}

function applyPromiseDemandAnswer(state, demand) {
  if (demand.id === 'dawnWallWatch') {
    const fortified = reinforceFactionHoldings(state, 'dawn', 8, 3);
    return {
      text: fortified ? 'Dawnward wall watches stay supplied and the hillforts harden again.' : 'Dawnward accepts the renewed wall watch, though no holdings remain to reinforce.',
      detail: fortified ? `${fortified} Dawnward holding${fortified === 1 ? '' : 's'} gained fresh wall-watch support.` : 'The wall-watch demand was answered, but no Dawnward holding could be reinforced.',
      memoryDetail: 'Olundar kept supplying the Dawnward wall guard after the first oath, proving the promise could survive pressure.'
    };
  }
  if (demand.id === 'veyrRouteTolls') {
    gainResources(state.factions.olundar.resources, { food: 18, iron: 5 });
    return {
      text: 'Veyr route tolls are paid and another war caravan reaches the living front.',
      detail: 'The toll payment returned 18 food and 5 iron from Veyr caravan stores.',
      memoryDetail: 'Olundar paid Veyr route tolls after funding the caravans, keeping the war road profitable enough to trust.'
    };
  }
  if (demand.id === 'mireGuideStores') {
    const unit = spawnOlundarUnitAtCapital(state, 'scout', 'Mire Oath-Path Scout');
    gainResources(state.factions.olundar.resources, { influence: 1 });
    return {
      text: unit ? 'Mire guides are fed, and an oath-path scout joins Olundar with fresh route knowledge.' : 'Mire guides are fed and share fresh route knowledge, though no open muster ground was found.',
      detail: unit ? 'A Mire Oath-Path Scout joined near Olundar Prime, and influence rose.' : 'The marsh guide demand was answered, and influence rose.',
      memoryDetail: 'Olundar fed Mireclan guides after promising to respect marsh routes, proving the route oath was practical.'
    };
  }
  return {
    text: 'The promise demand is answered.',
    detail: 'A promise demand was answered.',
    memoryDetail: 'Olundar answered a promise demand.'
  };
}

function applyDiplomaticPromiseOutcome(state, promise) {
  if (promise.id === 'dawnWallGuard') {
    const fortified = reinforceFactionHoldings(state, 'dawn', 10, 4);
    return {
      tone: 'good',
      text: fortified ? 'Dawnward walls and hillfort posts are reinforced under Olundar oath.' : 'Dawnward engineers accept the oath, though no holdings remain to reinforce.',
      detail: fortified ? `${fortified} Dawnward holding${fortified === 1 ? '' : 's'} gained durability from Olundar timber and engineers.` : 'Olundar promised wall guards, but no Dawnward holding could be reinforced.',
      memoryDetail: 'Olundar spent timber, influence, and engineers to protect Dawnward walls before asking for deeper trust.'
    };
  }
  if (promise.id === 'veyrCaravanFund') {
    gainResources(state.factions.olundar.resources, { food: 16, iron: 6 });
    return {
      tone: 'good',
      text: 'Veyr war caravans roll under Olundar funding and return with food and iron.',
      detail: 'The funded caravan route delivered 16 food and 6 iron while improving Veyr trust.',
      memoryDetail: 'Olundar funded Veyr caravans instead of treating the Dominion only as a purse.'
    };
  }
  if (promise.id === 'mireMarshRoutes') {
    const unit = spawnOlundarUnitAtCapital(state, 'scout', 'Mire Marsh-Route Guide');
    return {
      tone: unit ? 'good' : 'info',
      text: unit ? 'A Mire route guide joins Olundar to scout marsh paths and blight-shadow roads.' : 'Mireclan marks the marsh routes, though no open muster ground was found.',
      detail: unit ? 'A named scout mustered near Olundar Prime with Mireclan route knowledge.' : 'Mireclan accepted the route oath, but no scout could be placed.',
      memoryDetail: 'Olundar fed Mireclan guides and promised to respect marsh routes in future operations.'
    };
  }
  return {
    tone: 'info',
    text: 'The faction promise is recorded.',
    detail: 'A faction-specific promise was recorded.',
    memoryDetail: 'Olundar recorded a faction-specific promise.'
  };
}

export function setFieldOrder(state, targetFaction, orderId) {
  normalizeCampaignState(state);
  const actor = state.factions.olundar;
  const target = state.factions[targetFaction];
  const order = FIELD_ORDERS[orderId];
  if (!target || !target.discovered || targetFaction === 'dead') return { ok: false, reason: 'That civilization is not available for field orders.' };
  if (!order) return { ok: false, reason: 'Unknown field order.' };
  if (!actor.pacts?.[targetFaction]) return { ok: false, reason: 'Field orders require a Survival Pact.' };
  if (actor.atWar?.[targetFaction] || target.atWar?.olundar) return { ok: false, reason: `${target.name} is openly hostile. Field orders are unavailable.` };
  actor.fieldOrders[targetFaction] = orderId;
  addMessage(state, `${target.name} will ${order.name.toLowerCase()} under the Survival Pact.`, 'good');
  recordDiplomacy(state, targetFaction, orderId, `Field order: ${order.name}`, order.text, 'good');
  recordDiplomaticMemory(state, targetFaction, 'promise', `Pledged: ${order.name}`, `The pact now has a battlefield commitment: ${order.text}`, 1);
  return { ok: true, reason: `${target.name}: ${order.name}.` };
}

function recordDiplomacy(state, factionId, actionId, outcome, detail, tone = 'info') {
  normalizeCampaignState(state);
  state.diplomacyLog.unshift({
    turn: state.turn,
    factionId,
    factionName: state.factions[factionId]?.name || factionId,
    actionId,
    actionName: DIPLOMACY_ACTIONS[actionId]?.name || DIPLOMATIC_PROMISES[actionId]?.name || FIELD_ORDERS[actionId]?.name || actionId,
    outcome,
    detail,
    relation: state.factions.olundar.relations[factionId] ?? 0,
    tone
  });
  state.diplomacyLog = state.diplomacyLog.slice(0, 40);
}

function ensureDiplomacyMemory(state, factionId) {
  normalizeDiplomacyMemory(state);
  return state.diplomacyMemory[factionId];
}

function recordDiplomaticMemory(state, factionId, type, label, detail, amount = 1) {
  if (!LIVING_DIPLOMACY_FACTIONS.includes(factionId)) return null;
  const memory = ensureDiplomacyMemory(state, factionId);
  const delta = Math.max(0, amount);
  if (type === 'grievance') {
    memory.grievances = Math.min(DIPLOMACY_MEMORY_MAX, memory.grievances + delta);
  } else if (type === 'promise' || type === 'fulfilled') {
    memory.promises = Math.min(DIPLOMACY_MEMORY_MAX, memory.promises + delta);
  }
  memory.records.unshift({
    turn: state.turn,
    type,
    label,
    detail,
    amount: delta
  });
  memory.records = memory.records.slice(0, 8);
  return memory;
}

function recordFieldOrderFulfillment(state, factionId, orderId, label, detail, amount = 1) {
  const memory = ensureDiplomacyMemory(state, factionId);
  if (memory.fulfilledOrders[orderId]) return;
  memory.fulfilledOrders[orderId] = state.turn;
  recordDiplomaticMemory(state, factionId, 'fulfilled', label, detail, amount);
}

export function endTurn(state) {
  if (state.status !== 'playing') return state;
  state.turnEvents = [];
  state.turn += 1;
  resolveTributeExchanges(state);
  processConstructionAndTraining(state);
  processEconomy(state);
  processBlight(state);
  processOlundarRecovery(state);
  runNonPlayerTurns(state);
  runHomeWatch(state);
  resetActions(state);
  updateVisibility(state);
  updateAftermathMissions(state);
  checkLossConditions(state);
  return state;
}

function processConstructionAndTraining(state) {
  for (const building of state.buildings) {
    if (building.turnsLeft > 0) {
      building.turnsLeft -= 1;
      if (building.turnsLeft === 0 && building.faction === 'olundar') {
        addMessage(state, `${building.name} completed.`, 'good');
      }
    }
    if (building.turnsLeft <= 0 && building.queue?.length) {
      const current = building.queue[0];
      current.turnsLeft -= 1;
      if (current.turnsLeft <= 0) {
        const spawn = findSpawnNear(state, building.x, building.y, building.faction);
        if (spawn) {
          const unit = addUnit(state, current.unitType, building.faction, spawn.x, spawn.y);
          if (building.faction === 'olundar') {
            addMessage(state, `${unit.name} musters at ${building.name}.`, 'good');
            welcomeCompany(state, unit);
          }
        } else if (building.faction === 'olundar') {
          addMessage(state, `${building.name} cannot muster: all nearby tiles are blocked.`, 'danger');
          current.turnsLeft = 1;
          continue;
        }
        building.queue.shift();
      }
    }
  }
}

function processEconomy(state) {
  for (const factionId of Object.keys(state.factions)) {
    if (factionId === 'dead') continue;
    const faction = state.factions[factionId];
    const income = { food: 0, wood: 0, stone: 0, iron: 0, gold: 0, influence: 0, morale: 0 };
    for (const building of state.buildings) {
      if (building.faction !== factionId || building.turnsLeft > 0) continue;
      gainResources(income, incomeForBuilding(state, building));
    }
    if (factionId === 'olundar') {
      for (const partner of Object.keys(faction.trades)) {
        if (faction.trades[partner]) gainResources(income, { gold: 6, food: 2 });
      }
      const upkeep = totalUpkeep(state, factionId);
      gainResources(faction.resources, income);
      payUpkeepWithMoralePenalty(state, factionId, upkeep);
      if (faction.resources.food > 120 && faction.population < faction.housing) {
        faction.population += 1;
        faction.resources.food -= 12;
      }
      if ((income.morale || 0) > 0) faction.resources.morale = Math.min(12, faction.resources.morale + income.morale);
    } else {
      gainResources(faction.resources, income);
    }
  }
}

export function incomeForBuilding(state, building) {
  const def = getBuildingDef(building);
  const income = { ...def.income };
  const tile = tileAt(state, building.x, building.y);
  if (building.type === 'farm') {
    if (tile.terrain === 'plains') income.food = (income.food || 0) + 2;
    if (tile.terrain === 'marsh') income.food = Math.max(2, (income.food || 0) - 2);
    if (adjacentTerrain(state, building.x, building.y, 'river')) income.food = (income.food || 0) + 2;
  }
  if (building.type === 'lumberCamp' && tile.terrain === 'forest') income.wood = (income.wood || 0) + 4;
  if (building.type === 'mine') {
    if (tile.terrain === 'hills') income.iron = (income.iron || 0) + 3;
    if (tile.terrain === 'ruins') income.gold = (income.gold || 0) + 3;
  }
  if (building.faction === 'olundar') {
    if (building.type === 'farm' && hasLaurel(state, 'granaryLaw')) income.food = (income.food || 0) + 3;
    if (building.type === 'mine' && hasLaurel(state, 'deepVeins')) {
      income.iron = (income.iron || 0) + 3;
      income.gold = (income.gold || 0) + 1;
    }
  }
  if (building.type === 'watchtower' && tile.terrain === 'hills') income.influence = (income.influence || 0) + 1;
  for (const [resource, amount] of Object.entries(income)) {
    income[resource] = amount + Math.ceil(amount * 0.35 * (building.upgraded || 0));
  }
  return income;
}

export function factionBooks(state, factionId = 'olundar') {
  const income = { food: 0, wood: 0, stone: 0, iron: 0, gold: 0, influence: 0, morale: 0 };
  for (const building of state.buildings) {
    if (building.faction !== factionId || building.turnsLeft > 0) continue;
    gainResources(income, incomeForBuilding(state, building));
  }
  if (factionId === 'olundar') {
    const trades = state.factions.olundar?.trades || {};
    for (const partner of Object.keys(trades)) {
      if (trades[partner]) gainResources(income, { gold: 6, food: 2 });
    }
  }
  return { income, upkeep: totalUpkeep(state, factionId) };
}

function totalUpkeep(state, factionId) {
  const total = {};
  for (const unit of state.units) {
    if (unit.faction !== factionId) continue;
    gainResources(total, getUnitDef(unit).upkeep || {});
  }
  return total;
}

function payUpkeepWithMoralePenalty(state, factionId, upkeep) {
  const faction = state.factions[factionId];
  for (const [resource, amount] of Object.entries(upkeep)) {
    if (!amount) continue;
    if ((faction.resources[resource] || 0) >= amount) {
      faction.resources[resource] -= amount;
    } else {
      faction.resources[resource] = 0;
      faction.resources.morale = Math.max(0, (faction.resources.morale || 0) - 1);
      // Seeded by campaign, turn, and resource so a replayed campaign starves the same way.
      const roll = makeRng(`${state.seed}-upkeep-${state.turn}-${factionId}-${resource}`);
      for (const unit of state.units.filter((u) => u.faction === factionId)) {
        if (roll() < 0.12) unit.hp = Math.max(1, unit.hp - 1);
      }
      addMessage(state, `${faction.name} lacks ${resource} for upkeep. Morale suffers.`, 'danger');
    }
  }
}

function processBlight(state) {
  const held = new Set();
  for (const building of state.buildings.filter((b) => b.faction === 'dead')) {
    const radius = building.type === 'portal' ? 4 : building.type === 'necropolis' ? 3 : 2;
    for (let y = building.y - radius; y <= building.y + radius; y += 1) {
      for (let x = building.x - radius; x <= building.x + radius; x += 1) {
        if (!inBounds(x, y) || manhattan(building.x, building.y, x, y) > radius) continue;
        held.add(idx(x, y));
        const tile = tileAt(state, x, y);
        if (tile.terrain === 'mountains' || tile.terrain === 'river') continue;
        const resistance = nearBuilding(state, x, y, 'shrine', null, 2) ? 1 : 0;
        tile.blight = Math.min(9, (tile.blight || 0) + 1 - resistance);
        if (tile.blight >= 4) {
          if (tile.terrain !== 'blight' && !tile.baseTerrain) tile.baseTerrain = tile.terrain;
          tile.terrain = 'blight';
        }
      }
    }
  }
  // Without the Hollow Crown the grave-blight withers wherever no deadwork still feeds it.
  if (state.flags.bossSlain) {
    for (let y = 0; y < MAP_HEIGHT; y += 1) {
      for (let x = 0; x < MAP_WIDTH; x += 1) {
        if (held.has(idx(x, y))) continue;
        const tile = tileAt(state, x, y);
        if (!tile.blight && tile.terrain !== 'blight') continue;
        tile.blight = Math.max(0, (tile.blight || 0) - 1);
        if (tile.terrain === 'blight' && tile.blight < 4) tile.terrain = healedTerrain(tile);
      }
    }
  }
  for (const unit of state.units.slice()) {
    const def = getUnitDef(unit);
    const tile = tileAt(state, unit.x, unit.y);
    if (tile?.terrain === 'blight') {
      if (def.faction === 'dead') unit.hp = Math.min(unit.maxHp, unit.hp + 1);
      else if (!nearBuilding(state, unit.x, unit.y, 'shrine', unit.faction, 3)) {
        if (hasLaurel(state, 'ashWalkers', unit.faction)) continue;
        if (unit.faction !== 'dead' && state.edicts?.active?.id === 'blightWard' && state.edicts.active.turn === state.turn) continue;
        unit.hp -= 1;
        if (unit.faction === 'olundar') addMessage(state, `${unit.name} suffers grave-blight attrition.`, 'danger');
        if (unit.hp <= 0) removeUnit(state, unit.id);
      }
    }
  }
}

function cleanseAround(state, cx, cy, radius) {
  for (let y = cy - radius; y <= cy + radius; y += 1) {
    for (let x = cx - radius; x <= cx + radius; x += 1) {
      if (!inBounds(x, y) || manhattan(cx, cy, x, y) > radius) continue;
      const tile = tileAt(state, x, y);
      tile.blight = Math.max(0, (tile.blight || 0) - 4);
      if (tile.terrain === 'blight' && tile.blight < 4) tile.terrain = healedTerrain(tile);
    }
  }
}

function healedTerrain(tile) {
  return tile.baseTerrain && tile.baseTerrain !== 'blight' ? tile.baseTerrain : 'plains';
}

// Wounded living units recover when resting in friendly territory so attrition is a
// rhythm of rotate-and-heal rather than a one-way death spiral. Units that are in
// blight or pinned next to an enemy cannot rally.
function processOlundarRecovery(state) {
  for (const unit of state.units) {
    if (unit.faction !== 'olundar' || unit.hp >= unit.maxHp) continue;
    const tile = tileAt(state, unit.x, unit.y);
    if (tile?.terrain === 'blight') continue;
    if (enemyAdjacent(state, unit)) continue;
    const rally = rallyHealAmount(state, unit);
    if (rally > 0) {
      unit.hp = Math.min(unit.maxHp, unit.hp + rally);
    }
  }
  honorScarredVeterans(state);
}

export function getRallyForecast(state, unit) {
  if (!unit || unit.faction !== 'olundar') return null;
  if (unit.hp >= unit.maxHp) return { heal: 0, reason: 'full' };
  const tile = tileAt(state, unit.x, unit.y);
  if (tile?.terrain === 'blight') return { heal: 0, reason: 'blight' };
  if (enemyAdjacent(state, unit)) return { heal: 0, reason: 'contact' };
  const heal = rallyHealAmount(state, unit);
  if (heal > 0) return { heal, reason: 'rally' };
  return { heal: 0, reason: 'exposed' };
}

function rallyHealAmount(state, unit) {
  let rally = 0;
  if (nearFriendlyHaven(state, unit.x, unit.y)) rally += 4;
  rally += nearbyBuildingRallyHeal(state, unit.x, unit.y);
  if (nearBuilding(state, unit.x, unit.y, 'shrine', 'olundar', 2)) rally += 1;
  if (rally > 0 && unit.fortified > 0) rally += 1;
  if (hasLaurel(state, 'fieldSurgeons')) rally += rally > 0 ? 2 : 1;
  return rally;
}

function nearbyBuildingRallyHeal(state, x, y) {
  let heal = 0;
  for (const building of state.buildings) {
    if (building.faction !== 'olundar' || building.turnsLeft > 0) continue;
    const rally = getBuildingDef(building).rally;
    if (!rally) continue;
    const radius = (Number(rally.radius) || 0) + (building.upgraded || 0);
    if (radius <= 0 || manhattan(building.x, building.y, x, y) > radius) continue;
    heal = Math.max(heal, Number(rally.heal) || 0);
  }
  return heal;
}

function nearFriendlyHaven(state, x, y) {
  return state.buildings.some((b) => (
    b.faction === 'olundar'
    && b.turnsLeft <= 0
    && ['city', 'outpost'].includes(b.type)
    && manhattan(b.x, b.y, x, y) <= 1 + (b.upgraded || 0)
  ));
}

function enemyAdjacent(state, unit) {
  return state.units.some((other) => isEnemy(state, unit.faction, other.faction) && manhattan(unit.x, unit.y, other.x, other.y) <= 1);
}

// Olundar's city and its watchtowers loose on the nearest dead in reach each night, as the
// deadworks do to the living. Raising a tier adds 1 damage.
const HOME_WATCH = { city: { range: 2, damage: 3 }, watchtower: { range: 3, damage: 3 } };

export function homeWatchFor(building) {
  const watch = building?.faction === 'olundar' && building.turnsLeft <= 0 ? HOME_WATCH[building.type] : null;
  return watch ? { range: watch.range, damage: watch.damage + (building.upgraded || 0) } : null;
}

function runHomeWatch(state) {
  if (state.status !== 'playing') return;
  for (const building of [...state.buildings]) {
    const watch = homeWatchFor(building);
    if (!watch) continue;
    const foe = state.units
      .filter((unit) => unit.faction === 'dead' && manhattan(unit.x, unit.y, building.x, building.y) <= watch.range)
      .sort((a, b) => manhattan(a.x, a.y, building.x, building.y) - manhattan(b.x, b.y, building.x, building.y) || a.hp - b.hp || numericId(a.id) - numericId(b.id))[0];
    if (!foe) continue;
    foe.hp -= watch.damage;
    const lethal = foe.hp <= 0;
    recordStrike(state, {
      attackerId: building.id,
      attackerFaction: 'olundar',
      watch: true,
      from: { x: building.x, y: building.y },
      to: { x: foe.x, y: foe.y },
      targetId: foe.id,
      targetFaction: foe.faction,
      targetType: foe.type,
      targetKind: 'unit',
      damage: watch.damage,
      lethal,
      counter: 0
    });
    if (!lethal) continue;
    removeUnit(state, foe.id, 'olundar');
    claimSpoils(state, foe.type);
    addMessage(state, `${building.name} brings down ${foe.name}.`, 'good');
  }
}

function runNonPlayerTurns(state) {
  runDeadwalkerTurn(state);
  for (const factionId of ['dawn', 'veyr', 'mire']) if (state.status === 'playing') runLivingAiTurn(state, factionId);
}

function runDeadwalkerTurn(state) {
  const deadBuildings = state.buildings.filter((b) => b.faction === 'dead' && b.turnsLeft <= 0);
  const pressure = deadwalkerPressureFor(state);
  // With the Hollow Crown slain no new deadwork rises and no captain leads. The last act
  // is a race: break the Portal before the masterless horde breaks Olundar Prime.
  const broken = Boolean(state.flags.bossSlain);
  if (broken) {
    beginLastMarch(state);
    advanceLastMarch(state);
    // The Portal went in the night: the war is over, and nobody strikes another blow.
    if (state.status !== 'playing') return;
    if (state.deadwalker.lastMarch) advanceBarrowRaids(state);
  }
  if (!broken && state.turn >= pressure.startTurn && state.turn % pressure.thrallEvery === 0) spawnUndeadFrom(state, 'portal', 'boneThrall');
  if (!broken && state.turn >= pressure.startTurn && state.turn % pressure.archerEvery === 0) spawnUndeadFrom(state, 'portal', 'corpseArcher');
  if (!broken && state.turn >= pressure.startTurn && state.turn % pressure.knightEvery === 0) spawnUndeadFrom(state, 'graveForge', 'graveKnight');
  if (!broken && state.turn >= pressure.startTurn && state.turn % pressure.outpostEvery === 0) growDeadwalkerOutpost(state);
  if (!broken) {
    advanceDeadwalkerMarch(state, pressure);
    advanceBarrowRaids(state);
    updateMarchWaves(state);
  }

  const capital = olundarCapital(state);
  const deadUnits = state.units.filter((u) => u.faction === 'dead');
  runCaptains(state, deadUnits);
  for (const unit of deadUnits) {
    if (!state.units.includes(unit)) continue;
    if (unit.march && capital) {
      // Marchers have one quarry: Olundar and the pacts that stand with it. They
      // only brawl with other living hosts when boxed in, so marches arrive.
      const quarry = { priorityUnitType: 'onager', onlyFactions: marchQuarry(state) };
      const plan = deadwalkerMarchPlan(state, unit, capital);
      if (plan.mode === 'retreat' && executeDeadwalkerRetreat(state, unit, plan.target)) continue;
      const acted = aiTryAttack(state, unit, quarry);
      if (acted) continue;
      if (plan.mode === 'hold') {
        unit.hasActed = true;
        unit.fortified = Math.max(unit.fortified || 0, 1);
        continue;
      }
      const from = { x: unit.x, y: unit.y };
      aiAdvanceToward(state, unit, plan.target.x, plan.target.y);
      const stuck = unit.x === from.x && unit.y === from.y;
      if (!aiTryAttack(state, unit, quarry) && stuck) aiTryAttack(state, unit, { priorityUnitType: 'onager' });
      continue;
    }
    if (unit.type === 'lichBoss') {
      runVorgathCourtTurn(state, unit);
      continue;
    }
    const acted = aiTryAttack(state, unit);
    if (acted) continue;
    const target = nearestLivingTarget(state, unit.x, unit.y);
    if (!target) continue;
    aiMoveToward(state, unit, target.x, target.y);
    aiTryAttack(state, unit);
  }

  for (const building of deadBuildings) {
    const target = nearestLivingTarget(state, building.x, building.y, 2);
    if (target && target.kind === 'building' && building.type !== 'bonePit') {
      if (gatesWouldHold(state, target.ref, target.ref.hp - 2)) holdTheGates(state, target.ref);
      else target.ref.hp -= 2;
      recordStrike(state, {
        attackerId: building.id,
        attackerFaction: 'dead',
        from: { x: building.x, y: building.y },
        to: { x: target.ref.x, y: target.ref.y },
        targetId: target.ref.id,
        targetFaction: target.ref.faction,
        targetType: target.ref.type,
        targetKind: 'building',
        damage: 2,
        lethal: target.ref.hp <= 0,
        counter: 0
      });
      if (target.ref.hp <= 0) destroyBuilding(state, target.ref.id, 'dead');
    }
  }
}

// The captains' own work each night: menders knit bone, callers raise the fallen.
const CALLER_RHYTHM = 3;
function runCaptains(state, deadUnits) {
  if (state.flags.bossSlain) return;
  for (const captain of deadUnits) {
    if (!captain.captain) continue;
    if (captain.captain.trait === 'mender') {
      for (const unit of deadUnits) {
        if (manhattan(unit.x, unit.y, captain.x, captain.y) <= CAPTAIN_REACH) unit.hp = Math.min(unit.maxHp, unit.hp + 2);
      }
    } else if (captain.captain.trait === 'caller' && state.turn > captain.captain.since && (state.turn - captain.captain.since) % CALLER_RHYTHM === 0) {
      const spot = findSpawnNear(state, captain.x, captain.y, 'dead');
      if (!spot) continue;
      const raised = addUnit(state, 'boneThrall', 'dead', spot.x, spot.y);
      raised.march = captain.march;
      raised.wave = captain.wave;
      if (isVisible(state, spot.x, spot.y)) addMessage(state, `${captain.name} calls a Bone Thrall out of the ground at ${spot.x},${spot.y}.`, 'danger');
    }
  }
}

// Every march is led by a named captain: the strongest of its ranks, hardened by the
// Crown. Felling it earns a laurel, so a march is a threat worth riding out to meet.
function nameCaptain(state, waveId, config, camp) {
  const ranks = state.units.filter((unit) => unit.faction === 'dead' && unit.wave === waveId);
  if (!ranks.length || ranks.some((unit) => unit.captain)) return null;
  const captain = ranks.sort((a, b) => getUnitDef(b).attack - getUnitDef(a).attack || getUnitDef(b).hp - getUnitDef(a).hp || numericId(a.id) - numericId(b.id))[0];
  const roll = makeRng(`${state.seed}-captain-${camp.marchesSent}`);
  const traits = Object.keys(CAPTAIN_TRAITS);
  const offset = Math.floor(makeRng(`${state.seed}-captain-names`)() * CAPTAIN_NAMES.length);
  const rung = Math.floor(camp.marchesSent / CAPTAIN_NAMES.length);
  captain.name = `${CAPTAIN_NAMES[(offset + camp.marchesSent) % CAPTAIN_NAMES.length]}${rung ? ' Returned' : ''}`;
  captain.captain = { trait: traits[Math.floor(roll() * traits.length)], attack: config.captainAttack ?? 1, since: state.turn };
  captain.maxHp += (config.captainHp ?? 4) + camp.marchesSent;
  captain.hp = captain.maxHp;
  return captain;
}

// When Vorgath falls nothing holds the dead back. The nearest of them turn on Olundar Prime
// at once, and the open Portal pours out more until it is broken. The war ends as a race.
function lastMarchHorde(state) {
  const capital = olundarCapital(state);
  if (!capital) return new Set();
  return new Set(state.units
    .filter((unit) => unit.faction === 'dead')
    .sort((a, b) => manhattan(a.x, a.y, capital.x, capital.y) - manhattan(b.x, b.y, capital.x, capital.y) || numericId(a.id) - numericId(b.id))
    .slice(0, lastMarchConfigFor(state).horde)
    .map((unit) => unit.id));
}

// The dead that will move as marchers on the next End turn. On the day Vorgath falls that is
// the horde about to turn, so the danger zone can show it before it does.
export function marchersTonight(state) {
  if (state.flags.bossSlain && state.deadwalker && !state.deadwalker.broken) return lastMarchHorde(state);
  return new Set(state.units.filter((unit) => unit.faction === 'dead' && unit.march).map((unit) => unit.id));
}

function beginLastMarch(state) {
  const camp = state.deadwalker;
  if (!camp || camp.broken) return;
  const config = lastMarchConfigFor(state);
  camp.broken = true;
  camp.waves = [];
  const horde = lastMarchHorde(state);
  for (const unit of state.units) {
    if (unit.faction !== 'dead') continue;
    unit.march = horde.has(unit.id);
    unit.wave = 0;
    unit.flanked = false;
    delete unit.marchTargetId;
  }
  const turned = horde.size;
  camp.lastMarch = { turn: state.turn, next: state.turn + config.every, sent: 0 };
  addMessage(state, `The Last March: with Vorgath slain, ${turned} masterless dead turn on Olundar Prime. The Bone Portal pours out more, but it is tearing itself apart: ${portalNightsLeft(state)} nights and it is gone. Break it sooner, or hold.`, 'danger');
  recordTurnEvent(state, { kind: 'broken', count: turned });
}

function lastMarchConfigFor(state) {
  const preset = DIFFICULTY_PRESETS[state.campaign.difficultyId]?.lastMarch || DIFFICULTY_PRESETS.standard.lastMarch;
  return { ...preset };
}

// With no will to hold it open the Portal tears itself apart, a little each night. The last
// act is a race with a known end: break it sooner, or hold Olundar Prime until it goes.
export const PORTAL_CRUMBLE = 4;
export function portalNightsLeft(state) {
  const portal = state.buildings.find((b) => b.type === 'portal' && b.faction === 'dead');
  return portal && state.flags.bossSlain ? Math.ceil(portal.hp / PORTAL_CRUMBLE) : 0;
}
function crumblePortal(state, portal) {
  portal.hp -= PORTAL_CRUMBLE;
  if (portal.hp > 0) return;
  addMessage(state, 'The Bone Portal tears itself apart. Olundar Prime has outlasted the dead.', 'good');
  destroyBuilding(state, portal.id, null);
}

function advanceLastMarch(state) {
  const last = state.deadwalker?.lastMarch;
  const portal = state.buildings.find((b) => b.type === 'portal' && b.faction === 'dead');
  if (!last || !portal) return;
  if (state.turn > last.turn) crumblePortal(state, portal);
  if (state.status !== 'playing' || state.turn < last.next) return;
  const config = lastMarchConfigFor(state);
  const size = Math.min(config.cap, config.size + Math.floor(last.sent * config.growth));
  const ranks = marchComposition(state.deadwalker.menace);
  let poured = 0;
  for (; poured < size; poured += 1) {
    const spawn = findSpawnNear(state, portal.x, portal.y, 'dead');
    if (!spawn) break;
    const unit = addUnit(state, ranks[poured % ranks.length], 'dead', spawn.x, spawn.y);
    unit.march = true;
    unit.wave = 0;
  }
  last.sent += 1;
  last.next = state.turn + config.every;
  if (!poured) return;
  addMessage(state, `The Bone Portal pours out ${poured} more dead. They make for Olundar Prime.`, 'danger');
  recordTurnEvent(state, { kind: 'march', count: poured, captain: null, targetName: null });
}

function olundarCapital(state) {
  return state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city')
    || state.buildings.find((b) => b.faction === 'olundar' && ['outpost', 'barracks'].includes(b.type))
    || null;
}

// The Hollow Crown gathers menace each turn and periodically dispatches a directed
// march on Olundar Prime. Marches conscript the idle eastern horde first, then
// reinforce from the forwardmost deadwork so escalation stays inevitable but readable.
function advanceDeadwalkerMarch(state, pressure) {
  normalizeDeadwalkerCampaign(state);
  if (state.turn < pressure.startTurn) return null;
  const config = marchConfigFor(state);
  const camp = state.deadwalker;
  camp.menace += config.menacePerTurn;
  if (state.turn === config.dusk) addMessage(state, 'The Long Night begins. From now on every march comes sooner and stronger than the last. Carry the war to Vorgath.', 'danger');
  if (state.turn < camp.nextMarchTurn) return null;
  const dispatched = dispatchDeadwalkerMarch(state, config, camp);
  camp.marchesSent += 1;
  camp.lastMarchTurn = state.turn;
  camp.lastMarchSize = dispatched;
  camp.nextMarchTurn = state.turn + Math.max(3, config.interval - longNightLevel(state, config));
  return dispatched;
}

// Vorgath waits for you at the Bone Portal: he hunts whoever enters his court and never
// strays from it. The trial draws the court tighter, so the siege is fought at the gate.
const courtRadius = (state) => (hasTrial(state, 'court') ? 3 : 6);

function runVorgathCourtTurn(state, boss) {
  const court = courtRadius(state);
  if (aiTryAttack(state, boss)) return;
  const portal = state.buildings.find((b) => b.type === 'portal');
  if (!portal) {
    const target = nearestLivingTarget(state, boss.x, boss.y);
    if (target) aiMoveToward(state, boss, target.x, target.y);
    aiTryAttack(state, boss);
    return;
  }
  // In the tight court he also answers whoever comes close enough to shoot him.
  const intruder = nearestLivingTarget(state, portal.x, portal.y, court)
    || (hasTrial(state, 'court') ? nearestLivingTarget(state, boss.x, boss.y, court + 1) : null);
  const goal = intruder ? { x: intruder.x, y: intruder.y } : (manhattan(boss.x, boss.y, portal.x, portal.y) > 2 ? portal : null);
  if (goal) {
    const def = getUnitDef(boss);
    const options = neighbors4(boss.x, boss.y)
      .filter((p) => canEnter(state, boss, p.x, p.y))
      .filter((p) => manhattan(p.x, p.y, portal.x, portal.y) <= court || manhattan(p.x, p.y, portal.x, portal.y) < manhattan(boss.x, boss.y, portal.x, portal.y))
      .map((p) => ({ ...p, cost: Math.min(moveCostFor(state, boss, p.x, p.y, boss), def.move), dist: manhattan(p.x, p.y, goal.x, goal.y) }))
      .filter((p) => p.cost <= def.move)
      .sort((a, b) => (a.dist + a.cost * 0.2) - (b.dist + b.cost * 0.2));
    const stepped = options[0] && options[0].dist < manhattan(boss.x, boss.y, goal.x, goal.y);
    // Out of reach at the edge of his court, he falls back to the gate instead of standing to be shot.
    const home = options.find((p) => manhattan(p.x, p.y, portal.x, portal.y) < manhattan(boss.x, boss.y, portal.x, portal.y));
    const step = stepped ? options[0] : hasTrial(state, 'court') && intruder && manhattan(boss.x, boss.y, portal.x, portal.y) > 1 ? home : null;
    if (step) {
      boss.x = step.x;
      boss.y = step.y;
      boss.hasActed = true;
    }
  }
  aiTryAttack(state, boss);
}

function raidersMarchTarget(state, capital, origin, camp) {
  if (!hasTrial(state, 'raiders') || camp.marchesSent < 1) return null;
  const holdings = state.buildings.filter((b) => (
    b.faction === 'olundar'
    && b.type !== 'road'
    && b.type !== 'city'
    && manhattan(b.x, b.y, capital.x, capital.y) >= 3
  ));
  if (!holdings.length) return null;
  const defendersNear = (b) => state.units.filter((u) => u.faction === 'olundar' && u.type !== 'engineer' && manhattan(u.x, u.y, b.x, b.y) <= 3).length;
  holdings.sort((a, b) => (
    defendersNear(a) - defendersNear(b)
    || a.hp - b.hp
    || (origin ? manhattan(a.x, a.y, origin.x, origin.y) - manhattan(b.x, b.y, origin.x, origin.y) : 0)
  ));
  return holdings[0] || null;
}

const MAX_MARCHERS = 30;

function dispatchDeadwalkerMarch(state, config, camp) {
  const capital = olundarCapital(state);
  if (!capital) return 0;
  // Beyond this many on the road at once a march adds weight, not numbers.
  const afoot = state.units.filter((unit) => unit.faction === 'dead' && unit.march).length;
  const size = Math.max(3, Math.min(marchSizeFor(state, config, camp), MAX_MARCHERS - afoot));
  const night = longNightLevel(state, config);
  const boundHp = (config.boundHp || 0) + night * 2;
  const boundAttack = (config.boundAttack || 0) + night;
  let mustered = 0;
  const origin = forwardDeadwork(state, capital);
  const raidTarget = raidersMarchTarget(state, capital, origin, camp);
  const marchGoal = raidTarget || capital;
  const flankLane = hasTrial(state, 'raiders') && camp.marchesSent >= 1 ? (camp.marchesSent % 2 === 1 ? -1 : 1) : 0;
  const rally = marchRallyPoint(state, origin || marchGoal, marchGoal, flankLane);
  // Every march is its own wave, even when two gather on the same ground. Fresh ranks from
  // across the map would otherwise hold up the wave already waiting there.
  camp.waveSeq = (camp.waveSeq || 0) + 1;
  const waveId = camp.waveSeq;
  const enlist = (unit) => {
    unit.march = true;
    unit.wave = waveId;
    if (raidTarget) unit.marchTargetId = raidTarget.id;
    // On the hardest rung, and everywhere in the Long Night, the Crown binds its marchers
    // tighter than common dead.
    if (boundHp || boundAttack) {
      unit.bound = boundAttack;
      unit.maxHp += boundHp;
      unit.hp = unit.maxHp;
    }
  };
  // Conscript the standing dead nearest to Olundar so the eastern horde turns west.
  const standing = state.units
    .filter((unit) => unit.faction === 'dead' && !unit.march && getUnitDef(unit)?.tags.includes('boss') !== true)
    .sort((a, b) => manhattan(a.x, a.y, marchGoal.x, marchGoal.y) - manhattan(b.x, b.y, marchGoal.x, marchGoal.y));
  for (const unit of standing) {
    if (mustered >= size) break;
    enlist(unit);
    // The Hollow Crown re-knits the bones of every conscript before it marches.
    unit.hp = unit.maxHp || getUnitDef(unit)?.hp || unit.hp;
    mustered += 1;
  }
  // Reinforce the shortfall from the deadwork closest to the capital.
  const composition = marchComposition(camp.menace, olundarFieldArmy(state));
  let index = 0;
  while (mustered < size && origin) {
    const spawn = findSpawnNear(state, origin.x, origin.y, 'dead');
    if (!spawn) break;
    const unit = addUnit(state, composition[index % composition.length], 'dead', spawn.x, spawn.y);
    enlist(unit);
    mustered += 1;
    index += 1;
  }
  if (mustered > 0) {
    const goalName = raidTarget ? raidTarget.name : 'Olundar Prime';
    const captain = nameCaptain(state, waveId, config, camp);
    const lead = captain ? ` under ${captain.name} (${CAPTAIN_TRAITS[captain.captain.trait].name})` : '';
    if (rally) {
      camp.waves = [...(camp.waves || []).filter((wave) => !wave.surged), { id: waveId, x: rally.x, y: rally.y, turn: state.turn, surged: false, targetName: raidTarget ? raidTarget.name : null }].slice(-4);
    }
    addMessage(state, `The Hollow Crown marshals a march of ${mustered} dead${lead} toward ${goalName}.${rally && isRevealed(state, rally.x, rally.y) ? ` It will gather at ${rally.x},${rally.y} before it strikes.` : ' It will gather before it strikes.'}`, 'danger');
    recordTurnEvent(state, { kind: 'march', count: mustered, captain: captain?.name || null, targetName: raidTarget ? raidTarget.name : null });
    if (!state.flags.housesToldAside) {
      state.flags.housesToldAside = true;
      addMessage(state, 'The living houses bar their gates and let the marches pass. Only a house sworn to you by Survival Pact will stand in their road.', 'info');
    }
  }
  return mustered;
}

// Marches gather at a rally point on the road to the capital, then surge together
// once most of the wave has arrived (or the Crown tires of waiting). A wave that
// lands at once is a real assault; a trickle is only a kill zone.
const WAVE_RALLY_DISTANCE = 9;
const WAVE_PATIENCE = 18;

function marchRallyPoint(state, origin, capital, flankLane = 0) {
  const walker = { id: 'rally', type: 'boneThrall', faction: 'dead', x: origin.x, y: origin.y };
  const route = findPath(state, walker, capital.x, capital.y, Infinity, { ignoreUnits: true });
  if (!route) return null;
  let best = null;
  for (const key of route.path) {
    const point = xy(key);
    const gap = Math.abs(manhattan(point.x, point.y, capital.x, capital.y) - WAVE_RALLY_DISTANCE);
    if (!best || gap < best.gap) best = { ...point, gap };
  }
  if (!best) return null;
  if (flankLane) {
    const shiftedY = Math.max(2, Math.min(MAP_HEIGHT - 3, best.y + flankLane * 5));
    const flank = { x: best.x, y: shiftedY };
    if (
      inBounds(flank.x, flank.y)
      && canCrossGround(state, walker, flank.x, flank.y)
      && findPath(state, walker, flank.x, flank.y, Infinity, { ignoreUnits: true })
    ) return flank;
  }
  return { x: best.x, y: best.y };
}

function updateMarchWaves(state) {
  const camp = state.deadwalker;
  if (!camp?.waves?.length) return;
  for (const wave of camp.waves) {
    if (wave.surged) continue;
    const members = state.units.filter((unit) => unit.faction === 'dead' && unit.wave === wave.id);
    if (!members.length) {
      wave.surged = true;
      continue;
    }
    const gathered = members.filter((unit) => manhattan(unit.x, unit.y, wave.x, wave.y) <= 3).length;
    if (gathered >= Math.ceil(members.length * 0.6) || state.turn - wave.turn >= WAVE_PATIENCE) {
      wave.surged = true;
      const goalName = wave.targetName || 'Olundar Prime';
      addMessage(state, `The march surges from ${isRevealed(state, wave.x, wave.y) ? `${wave.x},${wave.y}` : 'the fog'}: ${members.length} dead fall on ${goalName} together.`, 'danger');
      recordTurnEvent(state, { kind: 'surge', x: wave.x, y: wave.y, count: members.length, targetName: wave.targetName || null });
    }
  }
  camp.waves = camp.waves.filter((wave) => !wave.surged || state.turn - wave.turn < 2);
}

function gatheringWave(state, unit) {
  if (!unit.wave) return null;
  return state.deadwalker?.waves?.find((wave) => wave.id === unit.wave && !wave.surged) || null;
}

export function getMarchWaves(state) {
  return (state.deadwalker?.waves || [])
    .filter((wave) => !wave.surged)
    .map((wave) => {
      const members = state.units.filter((unit) => unit.faction === 'dead' && unit.wave === wave.id);
      return {
        id: wave.id,
        x: wave.x,
        y: wave.y,
        size: members.length,
        captain: members.find((unit) => unit.captain)?.name || null,
        gathered: members.filter((unit) => manhattan(unit.x, unit.y, wave.x, wave.y) <= 3).length,
        revealed: isRevealed(state, wave.x, wave.y),
        turnsLeft: Math.max(0, wave.turn + WAVE_PATIENCE - state.turn)
      };
    })
    .filter((wave) => wave.size > 0);
}

// Barrow raids: small bands of grave-dead claw out of old barrows close to the
// capital in the early turns, so the first fights come long before the main march.
// Each raid is announced a turn ahead with the barrow it will rise from.
function raidConfigFor(state) {
  normalizeCampaignState(state);
  return DIFFICULTY_PRESETS[state.campaign.difficultyId]?.raids || DIFFICULTY_PRESETS.standard.raids || { turns: [], size: 2 };
}

function advanceBarrowRaids(state) {
  const config = raidConfigFor(state);
  const camp = state.deadwalker;
  if (!camp || !Array.isArray(config.turns) || !config.turns.length) return null;
  const capital = olundarCapital(state);
  if (!capital) return null;
  if (camp.raid && camp.raid.turn <= state.turn) {
    const raid = camp.raid;
    camp.raid = null;
    camp.raidsRisen = (camp.raidsRisen || 0) + 1;
    const risen = [];
    const wave = camp.raidsRisen;
    for (let index = 0; index < raid.size; index += 1) {
      const spot = findSpawnNear(state, raid.x, raid.y, 'dead') || (!unitAt(state, raid.x, raid.y) ? { x: raid.x, y: raid.y } : null);
      if (!spot) break;
      const type = raid.late
        ? LATE_RAID_RANKS[index % LATE_RAID_RANKS.length]
        : index === raid.size - 1 && wave >= 2 ? (wave >= 3 ? 'graveKnight' : 'corpseArcher') : 'boneThrall';
      const unit = addUnit(state, type, 'dead', spot.x, spot.y);
      unit.march = true;
      unit.raid = true;
      risen.push(unit);
    }
    if (risen.length) {
      addMessage(state, `Barrow-dead claw free at ${raid.x},${raid.y}: ${risen.length} march on Olundar Prime. Their grave-goods are yours if you cut them down.`, 'danger');
      recordTurnEvent(state, { kind: 'raid', x: raid.x, y: raid.y, count: risen.length });
    }
  }
  const next = config.turns.find((turn) => turn === state.turn + 1);
  const late = next ? null : lateRaidDue(state, config);
  if ((next || late) && !camp.raid) {
    const site = chooseBarrowSite(state, capital, Boolean(late));
    if (site) {
      camp.raid = late
        ? { turn: state.turn + 1, x: site.x, y: site.y, size: late, late: true }
        : { turn: next, x: site.x, y: site.y, size: config.size || 2 };
      revealRadius(state, site.x, site.y, 1);
      addMessage(state, `The old barrows stir at ${site.x},${site.y}. ${camp.raid.size} grave-dead will rise there next turn.`, 'danger');
    }
  }
  return camp.raid;
}

// Once the early raids are spent, barrows keep opening near home at a slow beat, so an army
// that marches east must still leave someone behind. They open faster in the Last March.
const LATE_RAID_RANKS = ['boneThrall', 'graveKnight', 'corpseArcher'];
const RAID_PER_COMPANY = 0.6;
function lateRaidDue(state, config) {
  const later = config.later;
  if (!later) return 0;
  const last = state.deadwalker.lastMarch;
  const [first, every] = last ? [last.turn + 1, Math.ceil(later.every / 2)] : [later.first, later.every];
  const beat = state.turn + 1 - first;
  if (beat < 0 || beat % every !== 0) return 0;
  const swell = Math.max(0, state.turn + 1 - later.first) / later.every;
  // The barrows wake to the tramp of armies: a small realm draws a small band.
  const companies = state.units.filter((unit) => unit.faction === 'olundar').length;
  const drawn = Math.max(2, Math.ceil(companies * RAID_PER_COMPANY));
  return Math.floor(Math.min(later.cap, drawn, later.size + later.growth * swell));
}

function chooseBarrowSite(state, capital, anySide = false) {
  const portal = state.buildings.find((b) => b.faction === 'dead' && b.type === 'portal');
  const towardX = anySide ? 0 : portal ? Math.sign(portal.x - capital.x) : 1;
  const towardY = anySide || !portal ? 0 : Math.sign(portal.y - capital.y);
  const phantom = { id: 'barrow', type: 'boneThrall', faction: 'dead', x: capital.x, y: capital.y };
  const options = [];
  for (let y = capital.y - 9; y <= capital.y + 9; y += 1) {
    for (let x = capital.x - 9; x <= capital.x + 9; x += 1) {
      if (!inBounds(x, y)) continue;
      const dist = manhattan(x, y, capital.x, capital.y);
      if (dist < 6 || dist > 9) continue;
      if (!canEnter(state, phantom, x, y) || unitAt(state, x, y) || buildingAt(state, x, y)) continue;
      const tile = tileAt(state, x, y);
      let score = (x - capital.x) * towardX + (y - capital.y) * towardY * 0.5;
      if (['ruins', 'forest', 'hills', 'marsh'].includes(tile.terrain)) score += 3;
      if (isVisible(state, x, y)) score -= 6;
      score += ((x * 7 + y * 13 + state.turn * 5) % 7) * 0.9;
      options.push({ x, y, score });
    }
  }
  options.sort((a, b) => b.score - a.score);
  return options[0] || null;
}

export function getBarrowRaid(state) {
  const raid = state.deadwalker?.raid;
  if (!raid) return null;
  return { ...raid, turnsLeft: Math.max(0, raid.turn - state.turn), revealed: isRevealed(state, raid.x, raid.y) };
}

function forwardDeadwork(state, capital) {
  const spawners = state.buildings.filter((b) => b.faction === 'dead' && ['portal', 'necropolis', 'graveForge', 'bonePit'].includes(b.type) && b.turnsLeft <= 0);
  return spawners.sort((a, b) => manhattan(a.x, a.y, capital.x, capital.y) - manhattan(b.x, b.y, capital.x, capital.y))[0]
    || state.buildings.find((b) => b.faction === 'dead' && b.type === 'portal')
    || null;
}

function olundarFieldArmy(state) {
  const army = state.units.filter((unit) => unit.faction === 'olundar' && !['engineer', 'scout'].includes(unit.type));
  return { total: army.length, ranged: army.filter((unit) => getUnitDef(unit)?.range > 1).length };
}

// The Crown answers strength: a large standing army draws a larger march (one more
// marcher per five companies, at most three beyond the difficulty cap), and a wall
// of archers draws armored grave knights. Turtling buys time, never safety.
// The Long Night: a war left unfinished gets worse. From `dusk` on, the marches come faster
// and one stronger every few turns, with no upper bound.
export function longNightLevel(state, config = marchConfigFor(state)) {
  return config.dusk && state.turn >= config.dusk ? 1 + Math.floor((state.turn - config.dusk) / 7) : 0;
}

function marchSizeFor(state, config, camp) {
  const base = Math.floor(Math.min(config.cap || Infinity, config.size + config.growth * camp.marchesSent)) + Math.min(4, longNightLevel(state, config));
  const answer = Math.min(3, Math.floor(olundarFieldArmy(state).total / 5));
  return base + answer;
}

function marchComposition(menace, army = { total: 0, ranged: 0 }) {
  if (army.ranged >= 6 && menace >= 8) return ['graveKnight', 'boneThrall', 'graveKnight', 'corpseArcher'];
  if (menace >= 28) return ['boneThrall', 'corpseArcher', 'graveKnight', 'graveKnight'];
  if (menace >= 16) return ['boneThrall', 'boneThrall', 'corpseArcher', 'graveKnight'];
  if (menace >= 8) return ['boneThrall', 'boneThrall', 'corpseArcher'];
  return ['boneThrall'];
}

function deadwalkerMarchPlan(state, unit, capital) {
  const wave = gatheringWave(state, unit);
  const retreat = wave ? null : woundedDeadwalkerRetreatTarget(state, unit);
  if (retreat) return { mode: 'retreat', target: retreat };
  const onager = priorityOnagerTarget(state, unit, capital);
  if (onager) return { mode: 'onager', target: onager };
  if (wave) {
    if (manhattan(unit.x, unit.y, wave.x, wave.y) <= 1) return { mode: 'hold', target: { x: unit.x, y: unit.y } };
    return { mode: 'gather', target: { x: wave.x, y: wave.y } };
  }
  if (hasTrial(state, 'raiders') && unit.marchTargetId) {
    const holding = state.buildings.find((b) => b.id === unit.marchTargetId && b.faction === 'olundar');
    if (holding) return { mode: 'raid', target: holding };
    unit.marchTargetId = null;
  }
  return { mode: 'flank', target: deadwalkerFlankTarget(state, unit, capital) || capital };
}

const RETREAT_REACH = 6;
function woundedDeadwalkerRetreatTarget(state, unit) {
  const maxHp = unit.maxHp || getUnitDef(unit)?.hp || 1;
  if (unit.hp > Math.ceil(maxHp * 0.35)) return null;
  // Only bones that can reach a deadwork soon turn back. The rest press on, or a march would
  // bleed away into stragglers limping across the whole map.
  return state.buildings
    .filter((building) => building.faction === 'dead' && building.turnsLeft <= 0 && manhattan(unit.x, unit.y, building.x, building.y) <= RETREAT_REACH)
    .map((building) => ({ kind: 'building', ref: building, x: building.x, y: building.y, dist: manhattan(unit.x, unit.y, building.x, building.y) }))
    .sort((a, b) => a.dist - b.dist)[0] || null;
}

function executeDeadwalkerRetreat(state, unit, target) {
  if (!target) return false;
  if (manhattan(unit.x, unit.y, target.x, target.y) <= 1) {
    unit.hasActed = true;
    unit.fortified = Math.max(unit.fortified || 0, 1);
    const maxHp = unit.maxHp || getUnitDef(unit)?.hp || unit.hp;
    unit.hp = Math.min(maxHp, unit.hp + 3);
    return true;
  }
  return aiAdvanceToward(state, unit, target.x, target.y);
}

function priorityOnagerTarget(state, unit, capital) {
  return state.units
    .filter((target) => target.type === 'onager' && isEnemy(state, unit.faction, target.faction))
    .map((target) => ({
      kind: 'unit',
      ref: target,
      x: target.x,
      y: target.y,
      dist: manhattan(unit.x, unit.y, target.x, target.y),
      capitalDist: manhattan(capital.x, capital.y, target.x, target.y)
    }))
    .filter((target) => target.dist <= 14 || target.capitalDist <= 8)
    .sort((a, b) => a.dist - b.dist || a.capitalDist - b.capitalDist)[0] || null;
}

function deadwalkerFlankTarget(state, unit, capital) {
  // Spread out on the approach, then close in: a marcher that has taken its flank assaults the walls.
  if (unit.flanked || manhattan(unit.x, unit.y, capital.x, capital.y) > 10) return capital;
  const lane = numericId(unit.id) % 2 === 0 ? 1 : -1;
  const candidates = [
    { x: capital.x + 2, y: capital.y + lane * 2 },
    { x: capital.x + 1, y: capital.y + lane * 3 },
    { x: capital.x - 1, y: capital.y + lane * 2 },
    { x: capital.x + 3, y: capital.y + lane },
    { x: capital.x + 2, y: capital.y - lane * 2 },
    { x: capital.x + 1, y: capital.y - lane * 3 }
  ];
  const lanes = candidates
    .filter((point) => inBounds(point.x, point.y) && (canEnter(state, unit, point.x, point.y) || (point.x === unit.x && point.y === unit.y)))
    .map((point) => ({ ...point, dist: manhattan(unit.x, unit.y, point.x, point.y) }))
    .sort((a, b) => a.dist - b.dist);
  if (!lanes.length || lanes[0].dist === 0) {
    unit.flanked = true;
    return capital;
  }
  return lanes[0];
}

function numericId(id) {
  const match = String(id || '').match(/\d+/);
  return match ? Number(match[0]) : 0;
}

// Step a unit along a real route toward an open tile beside the target so marchers
// reliably navigate mountains, rivers, and rival armies instead of stalling.
function aiAdvanceToward(state, unit, tx, ty) {
  if (unit.pinned) return false;
  const def = getUnitDef(unit);
  const goal = openApproachTile(state, unit, tx, ty) || { x: tx, y: ty };
  if (goal) {
    if (goal.x === unit.x && goal.y === unit.y) {
      unit.hasActed = true;
      unit.fortified = Math.max(unit.fortified || 0, 1);
      return true;
    }
    const route = approachRoute(state, unit, tx, ty, goal);
    if (route && route.path.length) {
      let budget = def.move + forcedMarchBonus(state, unit);
      let from = { x: unit.x, y: unit.y };
      let landed = null;
      for (const key of route.path) {
        const point = xy(key);
        const step = Math.min(moveCostFor(state, unit, point.x, point.y, from), def.move);
        if (step > budget || !canPassThrough(state, unit, point.x, point.y)) break;
        if (point.x === tx && point.y === ty && !canEnter(state, unit, point.x, point.y)) break;
        budget -= step;
        from = point;
        if (canEnter(state, unit, point.x, point.y)) landed = point;
      }
      if (landed) {
        unit.x = landed.x;
        unit.y = landed.y;
        unit.hasActed = true;
        return true;
      }
    }
  }
  aiMoveToward(state, unit, tx, ty);
  return Boolean(unit.hasActed);
}

// The nearest open tile beside a target can be walled in by its defenders. Try the
// other open ground around the target, nearest first, until one has a real route.
// The marching dead do not tire: far from the capital they cover an extra tile a
// turn, then slow to their true pace once Olundar's walls are in sight.
function forcedMarchBonus(state, unit) {
  if (!unit.march || unit.faction !== 'dead') return 0;
  const capital = olundarCapital(state);
  return capital && manhattan(unit.x, unit.y, capital.x, capital.y) > 12 ? 1 : 0;
}

function approachRoute(state, unit, tx, ty, goal) {
  // One search through friendly ranks answers the goal and every fallback approach.
  let friendly = null;
  const routeTo = (x, y) => {
    friendly = friendly || searchFrom(state, unit, Infinity, { passFriendly: true }, null, true);
    return friendly.route(x, y);
  };
  try {
    const first = canEnter(state, unit, goal.x, goal.y) ? routeTo(goal.x, goal.y) : null;
    if (first) return first;
    const candidates = [];
    for (let y = ty - 3; y <= ty + 3; y += 1) {
      for (let x = tx - 3; x <= tx + 3; x += 1) {
        const ring = manhattan(x, y, tx, ty);
        if (!inBounds(x, y) || ring < 1 || ring > 3 || (x === goal.x && y === goal.y)) continue;
        if (!canEnter(state, unit, x, y)) continue;
        candidates.push({ x, y, ring, dist: manhattan(unit.x, unit.y, x, y) });
      }
    }
    candidates.sort((a, b) => a.ring - b.ring || a.dist - b.dist);
    for (const candidate of candidates.slice(0, 8)) {
      const route = routeTo(candidate.x, candidate.y);
      if (route) return route;
    }
  } finally {
    friendly?.release();
  }
  // Every approach is held: plan over the ground alone and press as far as it opens.
  return findPath(state, unit, tx, ty, Infinity, { ignoreUnits: true });
}

function openApproachTile(state, unit, tx, ty) {
  if (canEnter(state, unit, tx, ty)) return { x: tx, y: ty };
  return neighbors4(tx, ty)
    .filter((point) => canEnter(state, unit, point.x, point.y))
    .map((point) => ({ ...point, dist: manhattan(unit.x, unit.y, point.x, point.y) }))
    .sort((a, b) => a.dist - b.dist)[0] || null;
}

function deadwalkerPressureFor(state) {
  normalizeCampaignState(state);
  return DIFFICULTY_PRESETS[state.campaign.difficultyId]?.deadwalker || DIFFICULTY_PRESETS.standard.deadwalker;
}

function spawnUndeadFrom(state, buildingType, unitType) {
  const origins = state.buildings.filter((b) => b.faction === 'dead' && b.type === buildingType && b.turnsLeft <= 0);
  for (const origin of origins) {
    const spawn = findSpawnNear(state, origin.x, origin.y, 'dead');
    if (spawn) addUnit(state, unitType, 'dead', spawn.x, spawn.y);
  }
}

// The dead hold only so much ground at once, so every work razed is ground won.
const MAX_DEADWORKS = 5;
function growDeadwalkerOutpost(state) {
  if (state.buildings.filter((b) => b.faction === 'dead' && b.type !== 'portal').length >= MAX_DEADWORKS) return;
  const candidates = [];
  for (const building of state.buildings.filter((b) => b.faction === 'dead')) {
    for (let y = building.y - 4; y <= building.y + 4; y += 1) {
      for (let x = building.x - 4; x <= building.x + 4; x += 1) {
        if (!inBounds(x, y) || manhattan(building.x, building.y, x, y) > 4) continue;
        const tile = tileAt(state, x, y);
        if (tile.terrain !== 'blight' || buildingAt(state, x, y) || unitAt(state, x, y)) continue;
        candidates.push({ x, y, score: -x + manhattan(x, y, 7, 16) * -0.1 });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const pick = candidates[0];
  if (pick) {
    const type = state.turn % 10 === 0 ? 'graveForge' : 'bonePit';
    addBuilding(state, type, 'dead', pick.x, pick.y, { complete: true });
    if (isRevealed(state, pick.x, pick.y)) addMessage(state, `Deadwalkers raise a ${BUILDING_TYPES[type].name} in the blight.`, 'danger');
  }
}

function runLivingAiTurn(state, factionId) {
  const faction = state.factions[factionId];
  const relation = state.factions.olundar.relations[factionId] ?? 0;
  const fieldOrder = activeFieldOrder(state, factionId);
  const warAim = factionWarAim(state, factionId);
  announceWarAim(state, factionId, warAim);
  // Muster slowly, faster when allied or threatened.
  const musterCadence = (fieldOrder || relation > 30) ? 4 : 6;
  if (state.turn % musterCadence === 0) {
    const allyCity = state.buildings.find((b) => b.faction === factionId && b.type === 'city');
    const reinforceCity = fieldOrder === 'reinforceCapital' ? state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city') : null;
    const city = reinforceCity || allyCity;
    if (city) {
      const roster = factionId === 'dawn' ? ['spearGuard', 'archer'] : factionId === 'veyr' ? ['cavalry', 'legionary'] : ['scout', 'archer'];
      const spawn = findSpawnNear(state, city.x, city.y, factionId);
      if (spawn) {
        addUnit(state, roster[state.turn % roster.length], factionId, spawn.x, spawn.y);
        if (reinforceCity) {
          addMessage(state, `${faction.name} reinforces Olundar Prime under pact orders.`, 'good');
          recordFieldOrderFulfillment(state, factionId, 'reinforceCapital', 'Capital Reinforced', `${faction.name} sent troops to Olundar Prime under pact orders.`, 2);
        }
      }
    }
  }

  for (const unit of state.units.filter((u) => u.faction === factionId)) {
    if (!state.units.includes(unit)) continue;
    const acted = aiTryAttack(state, unit);
    if (acted) continue;
    const orderTarget = fieldOrderTarget(state, unit, fieldOrder);
    if (orderTarget) {
      aiMoveToward(state, unit, orderTarget.x, orderTarget.y);
      if (orderTarget.intercept) {
        recordFieldOrderFulfillment(state, factionId, fieldOrder, 'March Intercepted', `${faction.name} moved to block a Deadwalker march lane before it reached Olundar Prime.`, 2);
      } else if (fieldOrder === 'harassDeadworks') {
        recordFieldOrderFulfillment(state, factionId, 'harassDeadworks', 'Deadworks Harassed', `${faction.name} pushed toward Deadwalker works under pact orders.`, 2);
      } else if (fieldOrder === 'defendRoads') {
        recordFieldOrderFulfillment(state, factionId, 'defendRoads', 'Roads Patrolled', `${faction.name} honored the pact by patrolling Olundar roads and approaches.`, 1);
      }
      aiTryAttack(state, unit);
      continue;
    }
    const aimTarget = !fieldOrder ? factionWarAimTarget(state, unit, factionId, warAim?.id) : null;
    if (aimTarget) {
      if (manhattan(unit.x, unit.y, aimTarget.x, aimTarget.y) > (aimTarget.holdRadius || 0)) {
        aiMoveToward(state, unit, aimTarget.x, aimTarget.y);
        aiTryAttack(state, unit);
      } else {
        unit.hasActed = true;
        unit.fortified = 1;
      }
      continue;
    }
    const deadTarget = nearestTargetFaction(state, unit.x, unit.y, 'dead', relation > 15 ? 14 : 8, factionId);
    if (deadTarget) {
      aiMoveToward(state, unit, deadTarget.x, deadTarget.y);
      aiTryAttack(state, unit);
      continue;
    }
    if (state.factions.olundar.atWar[factionId]) {
      const olundarTarget = nearestTargetFaction(state, unit.x, unit.y, 'olundar', 12);
      if (olundarTarget) aiMoveToward(state, unit, olundarTarget.x, olundarTarget.y);
    }
  }
}

function activeFieldOrder(state, factionId) {
  if (!state.factions.olundar.pacts?.[factionId]) return null;
  if (state.factions.olundar.atWar?.[factionId] || state.factions[factionId].atWar?.olundar) return null;
  return state.factions.olundar.fieldOrders?.[factionId] || 'defendRoads';
}

function announceWarAim(state, factionId, warAim) {
  if (!warAim || !state.factions[factionId]?.discovered || state.flags.warAimNotices[factionId]) return;
  const notice = warAimNoticeText(state, factionId, warAim.id);
  if (!notice) return;
  state.flags.warAimNotices[factionId] = true;
  addMessage(state, notice, warAim.tone === 'danger' ? 'danger' : 'info');
}

function warAimNoticeText(state, factionId, aimId) {
  const faction = state.factions[factionId];
  if (aimId === 'dawnBulwark') return `${faction.name} declares a shield-wall war aim around its hillforts.`;
  if (aimId === 'veyrRaid') return `${faction.name} rides for Deadwalker spoils before choosing a side.`;
  if (aimId === 'mireScout') return `${faction.name} scouts the blight-shadow for its own survival.`;
  if (aimId === 'rivalClaim') return `${faction.name} presses a rival claim against Olundar.`;
  return '';
}

function factionWarAimTarget(state, unit, factionId, aimId) {
  if (!aimId) return null;
  if (aimId === 'dawnBulwark') {
    const holding = nearestFactionBuilding(state, unit.x, unit.y, factionId, ['city', 'watchtower', 'barracks', 'outpost']);
    return nearestThreatToFactionAssets(state, unit.x, unit.y, factionId, 10)
      || (holding ? { ...holding, holdRadius: 1 } : null);
  }
  if (aimId === 'veyrRaid') {
    return nearestDeadwalkerStructure(state, unit.x, unit.y, 34) || nearestTargetFaction(state, unit.x, unit.y, 'dead', 34, factionId);
  }
  if (aimId === 'mireScout') {
    return nearestDeadwalkerStructure(state, unit.x, unit.y, 44) || easternScoutTarget(state, unit.x, unit.y);
  }
  if (aimId === 'rivalClaim') {
    return nearestTargetFaction(state, unit.x, unit.y, 'olundar', 14);
  }
  return null;
}

function fieldOrderTarget(state, unit, orderId) {
  if (!orderId) return null;
  const intercept = fieldOrderInterceptTarget(state, unit, orderId);
  if (intercept) return intercept;
  if (orderId === 'harassDeadworks') {
    return nearestDeadwalkerStructure(state, unit.x, unit.y, 28) || nearestTargetFaction(state, unit.x, unit.y, 'dead', 18);
  }
  if (orderId === 'reinforceCapital') {
    return nearestThreatToFactionAssets(state, unit.x, unit.y, 'olundar', 9) || nearestFactionBuilding(state, unit.x, unit.y, 'olundar', ['city', 'outpost']);
  }
  if (orderId === 'defendRoads') {
    return nearestThreatToFactionAssets(state, unit.x, unit.y, 'olundar', 8) || nearestFactionBuilding(state, unit.x, unit.y, 'olundar', ['road', 'watchtower', 'outpost', 'city']);
  }
  return null;
}

const coalitionInterceptCache = new WeakMap();

export function getCoalitionInterceptLanes(state) {
  normalizeCampaignState(state);
  const key = coalitionInterceptCacheKey(state);
  const cached = coalitionInterceptCache.get(state);
  if (cached?.key === key) return cached.lanes;
  const lanes = [];
  for (const factionId of LIVING_DIPLOMACY_FACTIONS) {
    const orderId = activeFieldOrder(state, factionId);
    if (!['reinforceCapital', 'defendRoads'].includes(orderId)) continue;
    const faction = state.factions[factionId];
    for (const unit of state.units.filter((candidate) => candidate.faction === factionId)) {
      const target = fieldOrderInterceptTarget(state, unit, orderId);
      if (!target) continue;
      const marcher = state.units.find((candidate) => candidate.id === target.threatId);
      if (!marcher) continue;
      lanes.push({
        factionId,
        factionName: faction?.name || factionId,
        color: faction?.color || '#b87333',
        orderId,
        unitId: unit.id,
        unitName: unit.name,
        fromX: unit.x,
        fromY: unit.y,
        x: target.x,
        y: target.y,
        marcherId: marcher.id,
        marcherName: marcher.name,
        marcherX: marcher.x,
        marcherY: marcher.y,
        revealed: isRevealed(state, target.x, target.y),
        allyRevealed: isRevealed(state, unit.x, unit.y),
        marchKnown: isRevealed(state, marcher.x, marcher.y)
      });
    }
  }
  coalitionInterceptCache.set(state, { key, lanes });
  return lanes;
}

function coalitionInterceptCacheKey(state) {
  const orders = LIVING_DIPLOMACY_FACTIONS
    .map((id) => `${id}:${activeFieldOrder(state, id) || ''}:${state.factions.olundar.pacts?.[id] ? 1 : 0}`)
    .join('|');
  const pieces = state.units
    .filter((unit) => unit.march || LIVING_DIPLOMACY_FACTIONS.includes(unit.faction))
    .map((unit) => `${unit.id}:${unit.x},${unit.y}:${unit.march ? 1 : 0}`)
    .join('|');
  const seen = state.revealed.reduce((sum, flag) => sum + (flag ? 1 : 0), 0);
  return `${state.turn}|${seen}|${orders}|${pieces}`;
}

const INTERCEPT_WATCH = 6;
function fieldOrderInterceptTarget(state, unit, orderId) {
  if (!['reinforceCapital', 'defendRoads'].includes(orderId)) return null;
  const capital = olundarCapital(state);
  if (!capital) return null;
  const candidates = [];
  // Only the marchers closest to the capital matter to its defenders, and each costs a route.
  const nearest = state.units
    .filter((target) => target.faction === 'dead' && target.march)
    .sort((a, b) => manhattan(a.x, a.y, capital.x, capital.y) - manhattan(b.x, b.y, capital.x, capital.y) || numericId(a.id) - numericId(b.id))
    .slice(0, INTERCEPT_WATCH);
  for (const marcher of nearest) {
    const goal = openApproachTile(state, marcher, capital.x, capital.y);
    if (!goal) continue;
    const route = findPath(state, marcher, goal.x, goal.y, Infinity);
    if (!route?.path?.length) continue;
    route.path
      .map((key, index) => ({ ...xy(key), index }))
      .filter((point) => canEnter(state, unit, point.x, point.y))
      .forEach((point) => {
        const capitalDistance = manhattan(point.x, point.y, capital.x, capital.y);
        const unitDistance = manhattan(unit.x, unit.y, point.x, point.y);
        const laneValue = orderId === 'reinforceCapital'
          ? Math.abs(capitalDistance - 4) * 0.7
          : Math.abs(capitalDistance - 6) * 0.45;
        candidates.push({
          x: point.x,
          y: point.y,
          intercept: true,
          threatId: marcher.id,
          score: unitDistance * 1.25 + laneValue + point.index * 0.15
        });
      });
  }
  return candidates.sort((a, b) => a.score - b.score)[0] || null;
}

function easternScoutTarget(state, x, y) {
  const candidates = state.map.tiles
    .filter((tile) => tile.x > x && TERRAIN[tile.terrain].passable)
    .map((tile) => ({ x: tile.x, y: tile.y, dist: manhattan(x, y, tile.x, tile.y) + Math.max(0, 24 - tile.x) * 0.35 }))
    .sort((a, b) => a.dist - b.dist);
  return candidates[0] || null;
}

function nearestDeadwalkerStructure(state, x, y, maxDistance = Infinity) {
  return state.buildings
    .filter((building) => building.faction === 'dead' && ['bonePit', 'graveForge', 'necropolis', 'portal'].includes(building.type))
    .map((building) => ({ kind: 'building', ref: building, x: building.x, y: building.y, dist: manhattan(x, y, building.x, building.y) }))
    .filter((target) => target.dist <= maxDistance)
    .sort((a, b) => a.dist - b.dist)[0] || null;
}

function nearestThreatToFactionAssets(state, x, y, factionId, protectRadius) {
  const assets = [
    ...state.units.filter((unit) => unit.faction === factionId).map((unit) => ({ x: unit.x, y: unit.y })),
    ...state.buildings.filter((building) => building.faction === factionId).map((building) => ({ x: building.x, y: building.y }))
  ];
  if (!assets.length) return null;
  return [
    ...state.units.filter((unit) => unit.faction === 'dead' && !standsAside(state, factionId, unit)),
    ...state.buildings.filter((building) => building.faction === 'dead')
  ]
    .filter((threat) => assets.some((asset) => manhattan(threat.x, threat.y, asset.x, asset.y) <= protectRadius))
    .map((threat) => ({ ref: threat, x: threat.x, y: threat.y, dist: manhattan(x, y, threat.x, threat.y) }))
    .sort((a, b) => a.dist - b.dist)[0] || null;
}

function nearestFactionBuilding(state, x, y, factionId, types) {
  return state.buildings
    .filter((building) => building.faction === factionId && types.includes(building.type))
    .map((building) => ({ kind: 'building', ref: building, x: building.x, y: building.y, dist: manhattan(x, y, building.x, building.y) }))
    .sort((a, b) => a.dist - b.dist)[0] || null;
}

function marchQuarry(state) {
  return ['olundar', ...['dawn', 'veyr', 'mire'].filter((id) => state.factions.olundar?.pacts?.[id])];
}

// A march has one quarry, and the living houses know it. A house with no Survival Pact bars
// its gates and lets the marchers by, unless they have turned on it. Pact allies fight.
function standsAside(state, factionId, foe) {
  if (!LIVING_DIPLOMACY_FACTIONS.includes(factionId) || foe.faction !== 'dead' || !foe.march) return false;
  if (state.factions.olundar.pacts?.[factionId]) return false;
  return !(foe.brawlTurn >= state.turn - 2);
}

function aiTryAttack(state, unit, options = {}) {
  const def = getUnitDef(unit);
  const allowed = (faction) => !options.onlyFactions || options.onlyFactions.includes(faction);
  const enemyUnit = state.units
    .filter((target) => allowed(target.faction) && !standsAside(state, unit.faction, target) && isEnemy(state, unit.faction, target.faction) && manhattan(unit.x, unit.y, target.x, target.y) <= def.range)
    .sort((a, b) => aiAttackPriorityScore(b, options) - aiAttackPriorityScore(a, options) || a.hp - b.hp)[0];
  if (enemyUnit) {
    if (unit.march && !marchQuarry(state).includes(enemyUnit.faction)) unit.brawlTurn = state.turn;
    attackUnit(state, unit.id, enemyUnit.id);
    return true;
  }
  const enemyBuilding = state.buildings
    .filter((target) => allowed(target.faction) && isEnemy(state, unit.faction, target.faction) && manhattan(unit.x, unit.y, target.x, target.y) <= def.range)
    .sort((a, b) => a.hp - b.hp)[0];
  if (enemyBuilding) {
    if (unit.march && !marchQuarry(state).includes(enemyBuilding.faction)) unit.brawlTurn = state.turn;
    attackBuilding(state, unit.id, enemyBuilding.id);
    return true;
  }
  return false;
}

function aiAttackPriorityScore(target, options = {}) {
  let score = 0;
  if (options.priorityUnitType && target.type === options.priorityUnitType) score += 100;
  return score;
}

// A house sworn by Survival Pact marches two tiles a turn, and stops short to strike what it
// meets. The others keep their old, wary pace.
function aiMoveToward(state, unit, tx, ty) {
  if (unit.pinned) return;
  const def = getUnitDef(unit);
  let budget = def.move;
  const paces = state.factions.olundar?.pacts?.[unit.faction] ? 2 : 1;
  for (let pace = 0; pace < paces; pace += 1) {
    if (pace && (manhattan(unit.x, unit.y, tx, ty) <= 1 || hasFoeInReach(state, unit, def.range))) return;
    const here = manhattan(unit.x, unit.y, tx, ty);
    const pick = neighbors4(unit.x, unit.y)
      .filter((p) => canEnter(state, unit, p.x, p.y))
      .map((p) => ({ ...p, cost: Math.min(moveCostFor(state, unit, p.x, p.y, unit), def.move), dist: manhattan(p.x, p.y, tx, ty) }))
      .filter((p) => p.cost <= budget && (!pace || p.dist < here))
      .sort((a, b) => (a.dist + a.cost * 0.2) - (b.dist + b.cost * 0.2))[0];
    if (!pick) return;
    budget -= pick.cost;
    unit.x = pick.x;
    unit.y = pick.y;
    unit.hasActed = true;
  }
}

function hasFoeInReach(state, unit, range) {
  return state.units.some((foe) => manhattan(unit.x, unit.y, foe.x, foe.y) <= range && isEnemy(state, unit.faction, foe.faction) && !standsAside(state, unit.faction, foe));
}

function nearestLivingTarget(state, x, y, maxDistance = Infinity) {
  const options = [];
  for (const unit of state.units) {
    if (unit.faction !== 'dead') options.push({ kind: 'unit', ref: unit, x: unit.x, y: unit.y, dist: manhattan(x, y, unit.x, unit.y) });
  }
  for (const building of state.buildings) {
    if (building.faction !== 'dead') options.push({ kind: 'building', ref: building, x: building.x, y: building.y, dist: manhattan(x, y, building.x, building.y) });
  }
  return options.filter((o) => o.dist <= maxDistance).sort((a, b) => a.dist - b.dist)[0] || null;
}

function nearestTargetFaction(state, x, y, factionId, maxDistance = Infinity, hunter = null) {
  const options = [];
  for (const unit of state.units) {
    if (unit.faction === factionId && !(hunter && standsAside(state, hunter, unit))) options.push({ kind: 'unit', ref: unit, x: unit.x, y: unit.y, dist: manhattan(x, y, unit.x, unit.y) });
  }
  for (const building of state.buildings) {
    if (building.faction === factionId) options.push({ kind: 'building', ref: building, x: building.x, y: building.y, dist: manhattan(x, y, building.x, building.y) });
  }
  return options.filter((o) => o.dist <= maxDistance).sort((a, b) => a.dist - b.dist)[0] || null;
}

export function findSpawnNear(state, x, y, faction) {
  const frontier = [{ x, y }];
  const seen = new Set([idx(x, y)]);
  while (frontier.length) {
    const current = frontier.shift();
    for (const n of neighbors4(current.x, current.y)) {
      const key = idx(n.x, n.y);
      if (seen.has(key)) continue;
      seen.add(key);
      const phantom = { id: 'spawn', type: faction === 'dead' ? 'boneThrall' : 'scout', faction, x, y };
      if (canEnter(state, phantom, n.x, n.y) && !unitAt(state, n.x, n.y)) return n;
      if (manhattan(x, y, n.x, n.y) < 5) frontier.push(n);
    }
  }
  return null;
}

function resetActions(state) {
  for (const unit of state.units) {
    unit.hasActed = false;
    unit.moved = false;
    unit.charge = 0;
    delete unit.routed;
    delete unit.marched;
    delete unit.pinned;
    delete unit.braced;
    delete unit.startX;
    delete unit.startY;
  }
}

function checkLossConditions(state) {
  const city = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
  if (!city && state.status === 'playing') {
    state.status = 'lost';
    state.winner = 'dead';
    addMessage(state, 'Olundar has no surviving city. The campaign is lost.', 'danger');
  }
  if (state.factions.olundar.resources.morale <= 0 && state.status === 'playing') {
    addMessage(state, 'Olundar morale is collapsing. Build shrines, secure food, or win soon.', 'danger');
  }
}

export function canAfford(resources, cost = {}) {
  return Object.entries(cost).every(([key, value]) => (resources[key] || 0) >= value);
}

export function payCost(resources, cost = {}) {
  for (const [key, value] of Object.entries(cost)) resources[key] = (resources[key] || 0) - value;
}

export function gainResources(resources, income = {}) {
  for (const [key, value] of Object.entries(income)) resources[key] = (resources[key] || 0) + value;
}

export function missingCost(resources, cost = {}) {
  const missing = {};
  for (const [key, value] of Object.entries(cost)) {
    const deficit = value - (resources[key] || 0);
    if (deficit > 0) missing[key] = deficit;
  }
  return missing;
}

export function formatCost(cost = {}) {
  const entries = Object.entries(cost).filter(([, value]) => value);
  if (!entries.length) return 'no cost';
  return entries.map(([key, value]) => `${value} ${key}`).join(', ');
}

export function clampRelation(value) {
  return Math.max(-100, Math.min(100, value));
}

function nearBuilding(state, x, y, type, faction = null, radius = 1) {
  return state.buildings.some((b) => b.type === type && (!faction || b.faction === faction) && b.turnsLeft <= 0 && manhattan(b.x, b.y, x, y) <= radius);
}

export function getTileSummary(state, x, y) {
  const tile = tileAt(state, x, y);
  if (!tile) return null;
  if (!isRevealed(state, x, y)) return { title: 'Unexplored', text: 'Fog of war. Send scouts or build watchtowers.', hidden: true };
  const terrain = TERRAIN[tile.terrain];
  const unit = isVisible(state, x, y) ? unitAt(state, x, y) : null;
  const building = isVisible(state, x, y) ? buildingAt(state, x, y) : null;
  return {
    title: `${terrain.name} ${x},${y}`,
    text: terrain.tactical,
    terrain: tile.terrain,
    elevation: tile.elevation,
    moisture: tile.moisture,
    blight: tile.blight,
    road: tile.road,
    unit,
    building,
    hidden: false,
    dimmed: !isVisible(state, x, y)
  };
}

export function serializeState(state) {
  return JSON.stringify(state);
}

// A save can be edited by hand or come from someone else. Ids and numbers are shown in the
// page, so they must be exactly that.
function normalizePieces(state) {
  const number = (value, least = -Infinity) => (Number.isFinite(value) ? value : Math.max(least, Number(value) || 0));
  // Ids end up in page attributes, so nothing but the plain ids the game makes may pass.
  const plainId = (value) => String(value).replace(/[^\w:-]/g, '');
  for (const piece of [...(Array.isArray(state.units) ? state.units : []), ...(Array.isArray(state.buildings) ? state.buildings : [])]) {
    if (typeof piece.id !== 'string' || /[^\w:-]/.test(piece.id)) piece.id = plainId(piece.id);
    for (const field of ['hp', 'maxHp', 'x', 'y', 'xp', 'fortified', 'turnsLeft', 'workTurns', 'upgraded']) {
      if (field in piece && typeof piece[field] !== 'number') piece[field] = number(piece[field], 0);
    }
    for (const entry of Array.isArray(piece.queue) ? piece.queue : []) entry.turnsLeft = number(entry.turnsLeft, 0);
  }
  state.turn = number(state.turn, 1);
  for (const message of Array.isArray(state.messages) ? state.messages : []) message.turn = number(message.turn, 0);
  for (const faction of Object.values(state.factions || {})) {
    for (const [name, amount] of Object.entries(faction?.resources || {})) faction.resources[name] = number(amount, 0);
    if (faction && 'population' in faction) faction.population = number(faction.population, 0);
  }
}

// Captains, standing orders, and war-art marks ride on units, so a save that was edited
// or damaged by hand must not bring in shapes the rules do not expect.
function normalizeUnitMarks(state) {
  if (!Array.isArray(state.units)) return;
  const whole = (value) => Math.max(0, Math.floor(Number(value) || 0));
  for (const unit of state.units) {
    if (unit.captain) {
      if (CAPTAIN_TRAITS[unit.captain.trait]) unit.captain = { trait: unit.captain.trait, attack: whole(unit.captain.attack), since: whole(unit.captain.since) };
      else delete unit.captain;
    }
    for (const field of ['bound', 'marked', 'artReady']) if (field in unit) unit[field] = whole(unit[field]);
    if (unit.arms !== undefined && !(Number.isInteger(unit.arms) && unit.arms >= 0 && unit.arms <= ARMS_TIERS.length)) delete unit.arms;
    if (!unit.order) continue;
    const { type, x, y, pace } = unit.order;
    const sound = ['explore', 'sentry'].includes(type) || (type === 'march' && Number.isInteger(x) && Number.isInteger(y) && inBounds(x, y));
    if (!sound || unit.faction !== 'olundar') delete unit.order;
    else if (pace !== undefined && !(pace >= 1)) delete unit.order.pace;
  }
}

export function deserializeState(json) {
  const state = JSON.parse(json);
  if (state.version !== CURRENT_SAVE_VERSION) throw new Error('Save file version is not compatible with this prototype.');
  normalizeCampaignState(state);
  normalizeLaurels(state);
  normalizePieces(state);
  normalizeUnitMarks(state);
  // Older builds lost the flag when Vorgath died to a counterblow, leaving a portal
  // that reformed forever. A loaded campaign with no Hollow Crown left has a broken Crown.
  if (Array.isArray(state.units) && state.status === 'playing' && !state.flags.bossSlain
    && !state.units.some((u) => u.type === 'lichBoss') && state.buildings?.some((b) => b.type === 'portal')) {
    state.flags.bossSlain = true;
  }
  updateVisibility(state);
  return state;
}
