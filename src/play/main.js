import { BUILDING_TYPES, DIFFICULTY_PRESETS, FACTIONS, MAP_HEIGHT, MAP_WIDTH, RESOURCE_NAMES, SCENARIOS, SUN_EDICTS, UNIT_TYPES } from '../content.js';
import {
  armCommand,
  armyMarchCommand,
  attackCommand,
  buildCommand,
  crisisCommand,
  diplomacyCommand,
  diplomacyPromiseCommand,
  edictCommand,
  executePlayerCommand,
  fieldOrderCommand,
  followPlanCommand,
  fortifyCommand,
  getCommandHistory,
  laurelCommand,
  moveCommand,
  promiseDemandCommand,
  standingOrderCommand,
  trainCommand,
  upgradeCommand,
  warArtCommand
} from '../engine/commands.js';
import { registerPwa } from '../pwa.js';
import {
  attackOptionsFor,
  createGame,
  deserializeState,
  forecastBuildingAttack,
  forecastUnitAttack,
  forecastWarArt,
  factionBooks,
  findSpawnNear,
  formatCost,
  incomeForBuilding,
  canAfford,
  missingCost,
  isEnemy,
  getAftermathMissions,
  getChallengeLeaderboardExport,
  getCrisisCouncil,
  getDeadwalkerCampaign,
  getDiplomacyLedger,
  getEndTurnWarnings,
  getRallyForecast,
  getReadyOlundarUnits,
  getSiegeOperations,
  olundarCompany,
  companySeat,
  comingCompanySeats,
  ARMS_HP,
  ARMS_TIERS,
  armsOf,
  attackOf,
  armsOffer,
  BASE_BANNERS,
  bannerStatus,
  nextReadyOlundarUnit,
  COFFER_ORDERS,
  canIssueSunEdict,
  getCofferOrderStatus,
  getObjectiveProgress,
  getSunEdictStatus,
  getWarCouncil,
  homeWatchFor,
  getCampaignRecap,
  isRevealed,
  isVisible,
  canBuildOn,
  serializeState,
  tileAt,
  trainingQueueLimit,
  trainingTurnsFor,
  unitAt,
  upgradeCostFor,
  unitRank,
  nextUnitRank,
  canStillMove,
  effectiveMoveRange,
  getIronRoute,
  warArtStatus,
  warArtTargets,
  buildTurnsFor
} from '../rules.js';
import { ownedLaurels, pendingLaurel } from '../laurels.js';
import { describeOrder, endTurnWithOrders, movementField, planMarch } from '../orders.js';
import { captainNote, coachCard, coachStep, escapeHtml, laurelBanner, laurelCard, laurelDraftHtml, planCard, titleHtml } from './panels.js';
import { getWarPlan } from '../plan.js';
import { createTable, tableAvailable } from '../table/table.js';
import { portrait } from '../table/portraits.js';
import { fallCause, formatRecordSummary, noteCampaignEnd, parseRecords, recordsFor, recordsStorageKey, victoryCause } from '../records.js';
import { TRIALS, TRIAL_AUTOSAVE_KEY, TRIAL_SAVE_SLOTS_KEY, activeTrials, isTrialGame, parseTrialIds, trialLabel, trialsFromSearch } from '../trials.js';
import { createSaveSlot, defaultSaveSlotName, parseSaveSlots, removeSaveSlot, serializeSaveSlots, upsertSaveSlot } from '../saveSlots.js';
import { importSaveSnapshot } from '../saveTransfer.js';
import { initAudioPreference, audioCueForCommand, playAudioCue, toggleAudio, audioIsEnabled, getBusVolumes, setAudioEnabled, setAudioVolume, setBusVolume, updateAmbientTileSound, updateDynamicMusic } from '../audio.js';
import { BUILDING_SPRITE_ORDER, approachFor, coverClause, createBoard, dawnStepFor, farMarchTile, groundAStepWouldOpen, holdingLine, hostsReaching, hoverSummary, loadUnitSprites, musterGround, musterOnTile, plannedYieldLabel, reachersFor, stoodBeside, traceMovePath, UNIT_SPRITE_ORDER, visibleMarchAnchor, visibleThreats, warClock } from './board.js';

const SAVE_KEY = 'olundar.deadwalker.prototype.save';
const SAVE_SLOTS_KEY = 'olundar.deadwalker.prototype.saveSlots';
const AUTOSAVE_KEY = 'olundar.deadwalker.autosave';
const AUDIO_MIXER_KEY = 'olundar.audio.mixer';
const COACH_KEY = 'olundar.coach.hidden';
const BUILD_ORDER = ['farm', 'lumberCamp', 'mine', 'road', 'watchtower', 'wall', 'rallyBanner', 'barracks', 'archeryYard', 'stable', 'workshop', 'shrine', 'outpost'];
const RESOURCE_ICONS = {
  food: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 14V6M8 8c2.2-1.6 3.2-3.6 2.4-6-2.2.8-3.4 2.8-2.4 6M8 9C6 7.2 4.2 6.2 3 3c.2 3 2.2 4.8 5 6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  wood: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 13.5h10M4.5 13.5V8.5L8 4l3.5 4.5v5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  stone: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 12.5 5.2 5h5.6L13 12.5z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  iron: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 10.5h12l-2 3H4zM4.2 10.5 6.2 5h3.6l2 5.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  gold: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 5.6v4.8M6.2 8h3.6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
  influence: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2 9.5 6h4l-3.2 2.4 1.2 3.8L8 9.8 4.5 12.2 5.7 8.4 2.5 6h4z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
  morale: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13.2S3.2 10.2 3.2 7A2.6 2.6 0 0 1 8 5.4 2.6 2.6 0 0 1 12.8 7C12.8 10.2 8 13.2 8 13.2z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  people: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="6" cy="5" r="1.7" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="11" cy="6" r="1.3" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M2.6 13c.4-2.1 1.8-3.2 3.4-3.2s3 .1 3.4 3.2M9.2 13c.2-1.4 1.1-2.2 2-2.2 1 0 1.7.7 2 2.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>'
};

const canvas = document.querySelector('#board');
const dock = document.querySelector('#dock');
const musterEl = document.querySelector('#muster');
const clockEl = document.querySelector('#clock');
const resourcesEl = document.querySelector('#resources');
const turnEl = document.querySelector('#turnLabel');
const modal = document.querySelector('#modal');
const flat = new URLSearchParams(window.location.search).get('board') === 'flat';
const board = (() => {
  if (!flat && tableAvailable()) {
    try {
      return createTable(canvas);
    } catch (error) {
      console.warn('The 3D table could not start, so the flat board is used.', error);
      document.querySelector('.board-terrain')?.remove();
    }
  }
  return createBoard(canvas);
})();
if (board.pointOfTile) window.olundarTable = { pointOfTile: board.pointOfTile, quality: board.quality };

const initialTrials = typeof window !== 'undefined' ? trialsFromSearch(window.location.search) : [];
let state = createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'Olundar-Founding', trials: initialTrials });
let resumePrompt = initialTrials.length ? null : (() => {
  const auto = readAutosave(false);
  return auto && auto.status === 'playing' && auto.turn > 1 ? auto : null;
})();
let hover = null;
let armedStrike = null;
// A war art waiting for its target, and a long march previewed by a first tap.
let armedArt = null;
let armedRoad = null;
let coachHidden = readStorage(COACH_KEY) === '1';
let touchInspect = false;
let showDanger = false;
let buildType = null;
let endArmed = false;
let tab = 'field';
let logFilter = 'all';
let pointer = null;
const activePointers = new Map();
let pinch = null;
let ledgerPulse = new Set();
let freshCompany = new Set();

initAudioPreference();
initAudioMixer();
registerPwa();
boot();
// The painted sprites are only fetched where the flat board needs them.
if (!board.pointOfTile) loadUnitSprites().then((ready) => {
  if (ready) paint();
});

function toggleDangerZone() {
  showDanger = !showDanger;
  const btn = document.querySelector('#dangerToggle');
  if (btn) btn.setAttribute('aria-pressed', showDanger ? 'true' : 'false');
  playAudioCue('select');
  paint();
  if (!showDanger) {
    notice('Enemy danger zone hidden.', 'info');
    return;
  }
  const hasVisibleEnemy = state.units.some((unit) => isEnemy(state, 'olundar', unit.faction) && isVisible(state, unit.x, unit.y));
  notice(hasVisibleEnemy ? 'Enemy danger zone shown (move + strike reach).' : 'Danger zone on — no hostile units in sight yet.', 'info');
}

function boot() {
  const fit = () => {
    board.resize();
    const city = state.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
    board.focus(city?.x ?? 7, city?.y ?? 16);
    paint();
  };
  requestAnimationFrame(fit);
  window.addEventListener('resize', fit);
  const resetTouchState = () => {
    activePointers.clear();
    pinch = null;
    pointer = null;
  };
  window.addEventListener('blur', resetTouchState);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) resetTouchState();
  });
  window.addEventListener('pointerup', (event) => {
    if (event.target !== canvas) onPointerCancel(event);
  });
  window.addEventListener('pointercancel', (event) => {
    if (event.target !== canvas) onPointerCancel(event);
  });
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('lostpointercapture', onPointerCancel);
  canvas.addEventListener('pointerleave', () => {
    if (!armedStrike && !armedRoad && !armedArt?.targetId && !touchInspect) hover = null;
    paint();
    renderGlance();
  });
  document.querySelector('#endTurn').addEventListener('click', requestEndTurn);
  document.querySelector('#nextUnit').addEventListener('click', selectNext);
  document.querySelector('#newTop').addEventListener('click', openNewGame);
  document.querySelector('#undoTop')?.addEventListener('click', () => undoLastOrder(false));
  document.querySelector('#saveTop').addEventListener('click', saveGame);
  document.querySelector('#loadTop').addEventListener('click', openLoad);
  document.querySelector('#audioTop').addEventListener('click', () => {
    toggleAudio();
    syncSoundscape();
    renderChrome();
  });
  document.querySelector('#zoomOut')?.addEventListener('click', () => {
    if (board.zoomBy(-0.2)) paint();
  });
  document.querySelector('#zoomIn')?.addEventListener('click', () => {
    if (board.zoomBy(0.2)) paint();
  });
  document.querySelector('#centerCam')?.addEventListener('click', () => {
    const focusTarget = state.units.find((unit) => unit.id === state.selectedUnitId)
      || state.buildings.find((building) => building.id === state.selectedBuildingId)
      || state.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
    if (focusTarget) {
      board.focus(focusTarget.x, focusTarget.y);
      paint();
    }
  });
  document.querySelector('#dangerToggle')?.addEventListener('click', toggleDangerZone);
  document.querySelector('#guideTop')?.addEventListener('click', openGuide);
  canvas.addEventListener('wheel', (event) => {
    if (!modal.hidden || !event.deltaY) return;
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.15 : -0.15;
    if (board.zoomBy(delta)) paint();
  }, { passive: false });
  window.addEventListener('keydown', onKey);
  dock.addEventListener('click', onDockClick);
  musterEl.addEventListener('click', onDockClick);
  window.addEventListener('resize', fitTable);
  resourcesEl.addEventListener('click', (event) => {
    const chip = event.target.closest('.res');
    const id = chip?.dataset.store;
    if (id) openHolding(id);
  });
  modal.addEventListener('click', onModalClick);
  board.watch(() => paint());
  document.body.classList.toggle('flat', !board.pointOfTile);
  renderChrome();
  paint();
  fitTable();
  watchModal();
  if (!initialTrials.length) openTitle();
}

function syncSoundscape(inCombatHint = false) {
  const camp = getDeadwalkerCampaign(state);
  const marchCountdown = camp.lastMarch || camp.breaking
    ? 1
    : camp.broken
    ? 99
    : Math.min(camp.turnsToMarch ?? 99, camp.waves?.length ? 1 : 99, camp.raid ? 1 : 99);
  const underThreat = state.status === 'playing'
    && state.units.some((unit) => unit.faction === 'olundar' && visibleThreats(state, unit).length > 0);
  updateDynamicMusic({ marchCountdown, inCombat: Boolean(inCombatHint || underThreat) });

  const focus = state.units.find((unit) => unit.id === state.selectedUnitId)
    || state.buildings.find((building) => building.id === state.selectedBuildingId)
    || state.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
  const tile = focus ? tileAt(state, focus.x, focus.y) : null;
  if (!tile) return;
  const nearWater = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
    const adj = tileAt(state, focus.x + dx, focus.y + dy);
    return adj && (adj.terrain === 'river' || adj.terrain === 'marsh');
  });
  const nearConstruction = state.buildings.some((building) => (
    building.faction === 'olundar'
    && building.turnsLeft > 0
    && Math.abs(building.x - focus.x) + Math.abs(building.y - focus.y) <= 2
  ));
  updateAmbientTileSound({
    terrain: tile.terrain,
    blight: tile.blight || 0,
    nearWater,
    nearConstruction
  });
}

function paint() {
  board.paint(state, {
    hover,
    selectedUnitId: state.selectedUnitId,
    selectedBuildingId: state.selectedBuildingId,
    buildType,
    showDanger,
    art: artOverlay(),
    showPlan: !coachHidden
  });
}

function artOverlay() {
  const unit = state.units.find((item) => item.id === state.selectedUnitId);
  if (!armedArt || !unit || unit.id !== armedArt.unitId || unit.hasActed) return null;
  const targets = warArtTargets(state, unit).filter((foe) => forecastWarArt(state, unit.id, foe.id).ok);
  return { range: warArtStatus(state, unit)?.range || 1, targets: new Set(targets.map((foe) => foe.id)) };
}

function renderChrome() {
  const player = state.factions.olundar;
  turnEl.textContent = state.status === 'playing' ? `Turn ${state.turn}` : state.status === 'won' ? 'Victory' : 'Defeat';
  const harvest = nextHarvest();
  resourcesEl.innerHTML = ['food', 'wood', 'stone', 'iron', 'gold', 'influence', 'morale']
    .map((id) => resourceChip(id, player.resources[id] ?? 0, RESOURCE_NAMES[id], harvest[id] || 0))
    .join('') + resourceChip('people', `${player.population}/${player.housing}`, 'People');
  document.querySelector('#audioTop').textContent = audioIsEnabled() ? 'Audio on' : 'Audio';
  const undoTop = document.querySelector('#undoTop');
  if (undoTop) undoTop.disabled = !getCommandHistory().canUndo();
  const idle = state.status === 'playing' ? olundarCompany(state).filter((unit) => !unit.hasActed && !unit.order).length : 0;
  const clock = warClock(state);
  clockEl.textContent = state.status === 'playing' ? `${clock.title}. ${clock.detail}` : '';
  clockEl.title = clockEl.textContent;
  const endButton = document.querySelector('#endTurn');
  endButton.textContent = endArmed ? 'End turn now' : 'End turn';
  endButton.classList.toggle('waiting', idle > 0 && !endArmed);
  const nextButton = document.querySelector('#nextUnit');
  nextButton.disabled = !idle;
  nextButton.textContent = idle ? `Next unit (${idle})` : 'All ordered';
  document.querySelector('#endTurn').title = endArmed ? owingPhrase() : '';
  noteEnding();
  syncSoundscape();
  renderDock();
}

function councilBadge() {
  if (state.status !== 'playing') return '';
  const drafts = state.laurels?.pending?.length || 0;
  if (drafts) return `<span class="tab-badge" title="${drafts} laurel${drafts === 1 ? '' : 's'} to choose">${drafts}</span>`;
  const crisis = getCrisisCouncil(state);
  if (crisis.events.length) return `<span class="tab-badge" title="${crisis.events.length} crisis ruling waiting">${crisis.events.length}</span>`;
  const edicts = getSunEdictStatus(state);
  const canIssue = edicts.ready && Object.values(SUN_EDICTS).some((edict) => canAfford(state.factions.olundar.resources, edict.cost));
  const coffers = getCofferOrderStatus(state);
  const canSpend = coffers.ready && Object.values(COFFER_ORDERS).some((order) => canIssueSunEdict(state, order.id).ok);
  return (canIssue || canSpend) ? '<span class="tab-dot" title="Decree ready"></span>' : '';
}

function diplomacyBadge() {
  if (state.status !== 'playing') return '';
  const ledger = getDiplomacyLedger(state);
  const pendingDemands = ledger.entries.reduce((sum, entry) => sum + (entry.demands?.length || 0), 0);
  if (pendingDemands) return `<span class="tab-badge" title="${pendingDemands} diplomatic demand waiting">${pendingDemands}</span>`;
  const ready = ledger.entries.some((entry) => entry.discovered && !entry.atWar && (
    entry.actions.some((action) => !action.disabled && (action.id === 'pact' || action.id === 'trade'))
    || (entry.commitments || []).some((commitment) => !commitment.disabled)
  ));
  return ready ? '<span class="tab-dot" title="Accord or promise available"></span>' : '';
}

function resumeBanner() {
  if (!resumePrompt || state.turn > 1) return '';
  const turn = escapeHtml(String(resumePrompt.turn));
  return `
    <section class="card resume-card">
      <p><b>Campaign in progress:</b> ${escapeHtml(resumePrompt.name)} · turn ${turn}</p>
      <div class="demand-actions">
        <button type="button" class="primary" data-cmd="resume-autosave">Resume turn ${turn}</button>
        <button type="button" data-cmd="dismiss-resume">Dismiss</button>
      </div>
    </section>
  `;
}

function renderMuster() {
  const kept = musterEl.querySelector('.company')?.scrollLeft || 0;
  musterEl.innerHTML = state.status === 'playing' ? companyRoster() : '';
  const row = musterEl.querySelector('.company');
  if (!row) return;
  row.scrollLeft = kept;
  const current = row.querySelector('.current');
  if (current && (current.offsetLeft < row.scrollLeft || current.offsetLeft + current.offsetWidth > row.scrollLeft + row.clientWidth)) row.scrollLeft = current.offsetLeft - row.clientWidth / 2;
}

function renderDock() {
  renderMuster();
  renderGlance();
  const trialText = trialLabel(state);
  const onField = tab === 'field';
  const coach = onField && !coachHidden && !resumePrompt ? coachStep(state) : null;
  const plan = onField && !coach && !coachHidden && !resumePrompt ? getWarPlan(state) : null;
  const strategic = coach ? '' : nextOrder(Boolean(plan));
  dock.innerHTML = `
    <div class="tabs">
      ${tabButton('field', 'Field')}
      ${tabButton('council', 'Council', councilBadge())}
      ${tabButton('diplomacy', 'Diplomacy', diplomacyBadge())}
      ${tabButton('log', 'Log')}
    </div>
    ${trialText ? `<p class="note trial-pill"><b>Trial:</b> ${escapeHtml(trialText)} · separate saves &amp; records</p>` : ''}
    ${onField ? resumeBanner() : ''}
    ${laurelBanner(state)}
    ${onField && strategic ? `<p class="note order">${escapeHtml(strategic)}</p>` : ''}
    ${coach ? coachCard(coach, Boolean(state.selectedUnitId || state.selectedBuildingId)) : ''}
    ${plan ? planCard(plan, { brief: Boolean(state.selectedUnitId || state.selectedBuildingId), hideable: true }) : ''}
    ${onField ? fieldTab() : ''}
    ${tab === 'council' ? councilTab() : ''}
    ${tab === 'diplomacy' ? diplomacyTab() : ''}
    ${tab === 'log' ? logTab() : ''}
  `;
}

const ORDER_MARKS = { march: '➜', explore: '◈', sentry: '⛨' };

function companyRoster() {
  const company = olundarCompany(state);
  const coming = comingCompany();
  if (!company.length && !coming.length) return '';
  const open = state.buildings.find((building) => building.id === state.selectedBuildingId);
  const near = new Set(reachersFor(state, open).map((unit) => unit.id));
  const posted = new Set(stoodBeside(state, open).map((unit) => unit.id));
  const living = company.map((unit, index) => {
    const classes = [
      unit.hasActed ? 'spent' : 'ready',
      unit.id === state.selectedUnitId ? 'current' : '',
      unit.fortified > 0 ? 'guard' : '',
      endArmed && !unit.hasActed && !unit.order && !unit.routed ? 'owing' : '',
      unit.order ? 'ordered' : '',
      freshCompany.has(unit.id) ? 'fresh' : '',
      near.has(unit.id) && !posted.has(unit.id) ? 'near' : '',
      posted.has(unit.id) && unit.fortified > 0 ? 'holds' : '',
      posted.has(unit.id) && !(unit.fortified > 0) ? 'posted' : ''
    ].filter(Boolean).join(' ');
    const name = shortName(unit);
    const key = index < 9 ? `<span class="seat-key">${index + 1}</span>` : '';
    const guard = unit.fortified > 0 ? `<span class="seat-guard">${unit.fortified}</span>` : '';
    const fresh = freshCompany.has(unit.id) ? '<span class="seat-new">new</span>' : '';
    const dawn = dawnStepFor(state, unit);
    const dawnMark = dawn ? `<span class="seat-dawn">${dawn.tiles.length}</span>` : '';
    const dawnTitle = unit.order ? ` · ${describeOrder(state, unit)}` : dawn ? ` · could reveal ${countTiles(dawn.tiles.length)}` : '';
    return `<button type="button" class="${classes}" data-cmd="seat" data-unit="${escapeHtml(unit.id)}" title="${escapeHtml(unit.name)}${unit.fortified ? ` · guard ${unit.fortified}` : ''}${dawnTitle}">${key}${guard}${fresh}${unit.order ? `<span class="seat-order">${ORDER_MARKS[unit.order.type] || ''}</span>` : dawnMark}<span class="seat-face">${unitPortrait(unit)}</span>${unit.hp < unit.maxHp ? `<span class="seat-hp${unit.hp * 3 <= unit.maxHp ? ' low' : ''}"><i style="width:${Math.round((100 * unit.hp) / unit.maxHp)}%"></i></span>` : ''}<em>${escapeHtml(name)}</em></button>`;
  }).join('');
  const flags = bannerStatus(state);
  const more = flags.halls.filter((hall) => !hall.raised).map((hall) => hall.name);
  const how = `War banners: ${flags.used} of ${flags.limit} fly. ${more.length ? `A first ${more.join(', ')}, or a higher tier of Olundar Prime, adds one each.` : 'A higher tier of Olundar Prime adds one.'} Engineers and scouts need none.`;
  return `<div class="company"><span class="banners${flags.free ? '' : ' full'}" title="${escapeHtml(how)}"><i aria-hidden="true"></i><b>${flags.used}/${flags.limit}</b><small>banners</small></span>${living}${coming.map(comingSeat).join('')}</div>`;
}

function comingCompany() {
  const seats = [];
  const ahead = comingCompanySeats(state);
  for (const building of state.buildings) {
    if (building.faction !== 'olundar' || building.turnsLeft > 0 || !building.queue?.length) continue;
    const entry = building.queue[0];
    const def = UNIT_TYPES[entry.unitType];
    if (!def) continue;
    seats.push({
      buildingId: building.id,
      unitType: entry.unitType,
      turnsLeft: entry.turnsLeft,
      name: def.name,
      waiting: building.queue.length - 1,
      ground: musterGround(state, building),
      ahead: ahead.get(building.id) || 0,
      y: building.y,
      x: building.x
    });
  }
  seats.sort((a, b) => a.turnsLeft - b.turnsLeft || a.y - b.y || a.x - b.x);
  return seats;
}

function comingSeat(seat) {
  const short = shortName(seat);
  const classes = [
    'coming',
    seat.buildingId === state.selectedBuildingId ? 'current' : '',
    seat.turnsLeft <= 1 ? 'soon' : ''
  ].filter(Boolean).join(' ');
  const wait = `musters in ${seat.turnsLeft} turn${seat.turnsLeft === 1 ? '' : 's'}`;
  const place = seat.ground ? ` · steps to ${seat.ground.x},${seat.ground.y}` : ' · no open ground';
  const taken = seat.ahead ? ` · takes seat ${seat.ahead}` : '';
  const extra = seat.waiting ? ` · ${seat.waiting} more waiting` : '';
  return `<button type="button" class="${classes}" data-cmd="coming" data-building="${seat.buildingId}" title="${escapeHtml(`${seat.name} ${wait}${place}${taken}${extra}`)}"><span class="seat-soon">in ${seat.turnsLeft}</span><span class="seat-face">${unitPortrait({ type: seat.unitType, faction: 'olundar' })}</span><em>${escapeHtml(short)}</em></button>`;
}

// With the War Plan on the dock, only what cannot wait stands beside it.
function nextOrder(planned) {
  const strategic = getWarCouncil(state).priorities.find((item) => (planned ? item.urgent : !item.text.startsWith('Issue orders')));
  return strategic?.text || '';
}

function countTiles(count) {
  return `${count} tile${count === 1 ? '' : 's'}`;
}

function selectedGlance() {
  const unit = state.units.find((item) => item.id === state.selectedUnitId);
  const building = state.buildings.find((item) => item.id === state.selectedBuildingId);
  if (unit) {
    const seat = companySeat(state, unit);
    const base = seat ? `Seat ${seat} · ${unit.name}` : unit.name;
    const building = state.buildings.find((item) => item.id === state.selectedBuildingId);
    const approach = approachFor(state, unit, building);
    if (approach && building) {
      return approach.cost > 0
        ? `${base} · ${approach.cost} to ${building.name}`
        : `${base} · ${besidePhrase(building)}`;
    }
    const dawn = dawnStepFor(state, unit);
    if (unit.order) return `${base} · ${describeOrder(state, unit)}`;
    if (dawn) return `${base} · a step can reveal ${countTiles(dawn.tiles.length)}`;
    return `${base} · ${unit.x},${unit.y}`;
  }
  if (building) {
    const extra = holdingLine(state, building);
    const postedUnits = stoodBeside(state, building);
    const postedIds = new Set(postedUnits.map((unit) => unit.id));
    const short = (unit) => shortName(unit);
    const posture = (units, one, many) => units.length ? `${spokenList(units.map(short))} ${units.length === 1 ? one : many} here` : '';
    const holders = postedUnits.filter((unit) => unit.fortified > 0);
    const standers = postedUnits.filter((unit) => !(unit.fortified > 0));
    const near = reachersFor(state, building).filter((unit) => !postedIds.has(unit.id)).map(short);
    const posted = [posture(holders, 'holds', 'hold'), posture(standers, 'stands', 'stand')].filter(Boolean).join(' · ');
    const reach = near.length ? `${spokenList(near)} can reach` : '';
    const parts = [extra ? `${building.name} · ${building.x},${building.y} · ${extra}` : `${building.name} · ${building.x},${building.y}`];
    if (posted) parts.push(posted);
    if (reach) parts.push(reach);
    return parts.join(' · ');
  }
  return owingPhrase() || 'Select a unit, then choose a highlighted tile.';
}

function besidePhrase(building) {
  const income = incomeForBuilding(state, building);
  const yieldText = Object.entries(income)
    .filter(([, amount]) => amount > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([id, amount]) => `${id} +${amount}`)
    .join(', ');
  return yieldText ? `beside ${building.name} · ${yieldText}` : `beside ${building.name}`;
}

function owingPhrase() {
  const company = olundarCompany(state);
  const owing = company.filter((unit) => !unit.hasActed && !unit.order && !unit.routed);
  if (!owing.length) return '';
  const shown = owing.slice(0, 4).map((unit) => {
    const index = company.indexOf(unit);
    const short = shortName(unit);
    return index < 9 ? `${index + 1} ${short}` : short;
  });
  const rest = owing.length - shown.length;
  const list = rest > 0 ? `${shown.join(', ')}, and ${rest} more` : spokenList(shown);
  return `${list} still ${owing.length === 1 ? 'owes' : 'owe'} an order.`;
}

function spokenList(items) {
  if (items.length <= 1) return items[0] || '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function nextHarvest() {
  const books = factionBooks(state);
  const income = { ...books.income };
  const upkeep = { ...books.upkeep };
  for (const building of state.buildings) {
    if (building.faction !== 'olundar') continue;
    if (building.turnsLeft === 1) {
      const extra = incomeForBuilding(state, { ...building, turnsLeft: 0 });
      for (const [key, amount] of Object.entries(extra)) income[key] = (income[key] || 0) + (amount || 0);
    }
    const musters = (building.turnsLeft === 0 || building.turnsLeft === 1) && building.queue?.[0]?.turnsLeft === 1;
    if (!musters || !findSpawnNear(state, building.x, building.y, building.faction)) continue;
    const bite = UNIT_TYPES[building.queue[0].unitType]?.upkeep || {};
    for (const [key, amount] of Object.entries(bite)) upkeep[key] = (upkeep[key] || 0) + (amount || 0);
  }
  const nets = {};
  for (const key of ['food', 'wood', 'stone', 'iron', 'gold', 'influence', 'morale']) {
    nets[key] = (income[key] || 0) - (upkeep[key] || 0);
  }
  const foodAfter = (state.factions.olundar.resources.food || 0) + (income.food || 0) - (upkeep.food || 0);
  const faction = state.factions.olundar;
  if (foodAfter > 120 && faction.population < faction.housing) nets.food -= 12;
  return nets;
}

function resourceChip(id, value, label, net = 0) {
  const due = spendDue(id);
  const bite = comingBite(id);
  const hot = ledgerPulse.has(id) ? ' pulse' : '';
  const mark = `${due ? ' due' : ''}${bite ? ' bite' : ''}`;
  const holdings = holdingsFor(id);
  const selected = holdings.find((item) => item.building.id === state.selectedBuildingId);
  const lead = holdings[0];
  const led = selected ? ' led' : '';
  const place = selected && holdings.length > 1
    ? ` · ${holdings.indexOf(selected) + 1} of ${holdings.length}`
    : '';
  const many = holdings.length > 1 ? `<small class="many" title="${holdings.length} holdings">${holdings.length}</small>` : '';
  const forecast = net ? `<small class="next${net < 0 ? ' drain' : ''}" title="next harvest">${net > 0 ? '+' : '−'}${Math.abs(net)}</small>` : '';
  const debit = `${due ? `<small>−${due}</small>` : ''}${bite ? `<small class="soon" title="each turn once mustered">−${bite}</small>` : ''}${forecast}${many}`;
  const hint = selected
    ? ` title="${escapeHtml(`${selected.building.name} · ${label.toLowerCase()} +${selected.amount}${place}`)}"`
    : lead
      ? ` title="${escapeHtml(`${lead.building.name} leads ${label.toLowerCase()}${holdings.length > 1 ? ` · ${holdings.length}` : ''}`)}"`
      : '';
  return `<span class="res res-${id}${hot}${mark}${led}" data-store="${id}"${hint}>${RESOURCE_ICONS[id]}<span><b>${value}${debit}</b><em>${escapeHtml(label)}</em></span></span>`;
}

function holdingsFor(id) {
  if (!id || id === 'people') return [];
  return state.buildings
    .filter((building) => building.faction === 'olundar' && building.turnsLeft <= 0 && building.type !== 'road')
    .map((building) => ({ building, amount: incomeForBuilding(state, building)[id] || 0 }))
    .filter((item) => item.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.building.y - b.building.y || a.building.x - b.building.x);
}

function openHolding(id) {
  if (!id) return;
  if (id === 'people') {
    const city = state.buildings.find((building) => building.faction === 'olundar' && building.type === 'city' && building.turnsLeft <= 0);
    if (!city) return;
    state.selectedBuildingId = city.id;
    state.selectedUnitId = null;
    tab = 'field';
    clearArmedStrike();
    buildType = null;
    endArmed = false;
    board.ensureVisible(city.x, city.y);
    board.play({ kind: 'mark', x: city.x, y: city.y, duration: 750 });
    playAudioCue('select');
    const player = state.factions.olundar;
    const tight = player.population >= player.housing - 6;
    const canUpgrade = (city.upgraded || 0) < 2;
    const msg = tight
      ? (canUpgrade
        ? `${city.name} — housing tight (${player.population}/${player.housing}); upgrade Olundar Prime for +10.`
        : `${city.name} at max tier (${player.population}/${player.housing} people).`)
      : `${city.name} (${player.population}/${player.housing} people).`;
    notice(msg, 'info');
    renderChrome();
    paint();
    return;
  }
  const holdings = holdingsFor(id);
  if (!holdings.length) {
    notice(`No holding yields ${RESOURCE_NAMES[id] || id}.`, 'info');
    return;
  }
  const index = holdings.findIndex((item) => item.building.id === state.selectedBuildingId);
  const next = holdings[(index + 1) % holdings.length].building;
  state.selectedBuildingId = next.id;
  state.selectedUnitId = null;
  tab = 'field';
  clearArmedStrike();
  buildType = null;
  endArmed = false;
  board.ensureVisible(next.x, next.y);
  board.play({ kind: 'mark', x: next.x, y: next.y, duration: 560 });
  paint();
  renderChrome();
}

function purse(cost) {
  const resources = state.factions.olundar.resources;
  const missing = missingCost(resources, cost || {});
  const short = !canAfford(resources, cost || {});
  return { short, text: short ? `Need ${formatCost(missing)}` : formatCost(cost) };
}

function spendDue(id) {
  if (!buildType) return 0;
  const cost = BUILDING_TYPES[buildType]?.cost || {};
  if (!canAfford(state.factions.olundar.resources, cost)) return 0;
  return cost[id] || 0;
}

function comingBite(id) {
  let total = 0;
  for (const building of state.buildings) {
    if (building.faction !== 'olundar') continue;
    for (const entry of building.queue || []) total += UNIT_TYPES[entry.unitType]?.upkeep?.[id] || 0;
  }
  return total;
}

function orderButton({ cmd, attrs = '', name, cost, armed = false, enabled = true }) {
  const bill = purse(cost);
  const open = enabled && !bill.short;
  const classes = [armed && open ? 'armed' : '', bill.short ? 'short' : ''].filter(Boolean).join(' ');
  return `<button type="button" data-cmd="${cmd}" ${attrs} ${classes ? `class="${classes}"` : ''} ${open ? '' : 'disabled'}>${escapeHtml(name)} · ${escapeHtml(bill.text)}</button>`;
}

// A picture of the miniature itself; the painted sprite stands in where 3D is not to be had.
function picture(type, faction, work) {
  const tone = faction === 'dead' ? 'dead' : 'living';
  const shot = board.pointOfTile ? portrait(type, faction, work) : '';
  if (shot) return `<span class="portrait-plate ${tone}"><img src="${shot}" alt="" draggable="false" /></span>`;
  const index = (work ? BUILDING_SPRITE_ORDER : UNIT_SPRITE_ORDER).indexOf(type);
  if (index < 0) return '';
  return `<span class="portrait-plate ${tone}"><span class="portrait${work ? ' building' : ''}" style="--frame:${index}"></span></span>`;
}

function unitPortrait(unit) { return picture(unit.type, unit.faction, false); }
function buildingPortrait(building) { return picture(building.type, building.faction, true); }

// A thing to raise or train, shown by its picture with its price beneath.
function pictureButton({ cmd, attrs, name, short, cost, face, title = '', armed = false, enabled = true }) {
  const bill = purse(cost);
  const open = enabled && !bill.short;
  const price = Object.entries(cost || {}).filter(([, amount]) => amount)
    .map(([id, amount]) => `<i class="res-${id}${(state.factions.olundar.resources[id] || 0) < amount ? ' lacking' : ''}">${RESOURCE_ICONS[id] || ''}${amount}</i>`).join('');
  return `<button type="button" class="pick${armed && open ? ' armed' : ''}${bill.short ? ' short' : ''}" data-cmd="${cmd}" ${attrs} aria-label="${escapeHtml(`${name}, ${bill.text}`)}" title="${escapeHtml(title || name)}" ${open ? '' : 'disabled'}>${face}<b>${escapeHtml(short || name)}</b><span class="price">${price}</span></button>`;
}

function orderGlance() {
  if (!hover) return selectedGlance();
  const field = buildType ? new Map() : board.movementField();
  const parts = [hoverSummary(state, hover, field)];
  const due = musterOnTile(state, hover.x, hover.y);
  if (due) parts.push(`${due.name} steps here in ${due.turnsLeft}`);
  if (buildType) {
    const name = BUILDING_TYPES[buildType].name;
    const turns = buildTurnsFor(state, buildType);
    if (board.buildSites().has(`${hover.x},${hover.y}`)) {
      const yieldText = plannedYieldLabel(state, buildType, hover.x, hover.y);
      parts.push(yieldText ? `place ${name} · ${yieldText}` : `place ${name}`);
      if (turns) parts.push(`rises in ${turns}`);
      parts.push(`spends ${formatCost(BUILDING_TYPES[buildType].cost)}`);
    } else {
      parts.push(canBuildOn(state, buildType, hover.x, hover.y).reason || `${name} will not stand here`);
    }
    return parts.join(' · ');
  }
  const unit = state.units.find((item) => item.id === state.selectedUnitId);
  if (!unit || unit.hasActed || unit.faction !== 'olundar') return parts.join(' · ');
  if (armedArt?.unitId === unit.id) {
    const foe = isVisible(state, hover.x, hover.y) ? unitAt(state, hover.x, hover.y) : null;
    const forecast = foe ? forecastWarArt(state, unit.id, foe.id) : null;
    if (forecast?.ok) parts.push(artSummary(forecast, unit));
    if (armedArt.targetId && armedArt.targetId === foe?.id) parts.push('Tap again to confirm');
    return parts.join(' · ');
  }
  if (canStillMove(unit) && farMarchTile(state, unit, field, hover)) {
    const plan = board.road() || planMarch(state, unit, hover.x, hover.y);
    if (plan) parts.push(`a march of ${plan.turns} turn${plan.turns === 1 ? '' : 's'}${armedRoad ? '. Tap again to set out' : ''}`);
    else parts.push('no known road there');
    return parts.join(' · ');
  }
  if (field.has(`${hover.x},${hover.y}`)) {
    const hosts = hostsReaching(state, unit.faction, hover.x, hover.y, unit.id);
    parts.push(hosts.length ? `exposed to ${hosts.map((enemy) => enemy.name).join(', ')}` : 'covered');
    const opened = groundAStepWouldOpen(state, unit, hover.x, hover.y);
    if (opened.length) parts.push(`reveals ${countTiles(opened.length)}`);
  }
  if (isVisible(state, hover.x, hover.y)) {
    const enemy = unitAt(state, hover.x, hover.y);
    if (enemy && enemy.id !== unit.id) {
      const forecast = forecastUnitAttack(state, unit.id, enemy.id);
      if (forecast.ok) {
        const charge = forecast.charge ? ` (charge +${forecast.charge})` : '';
        const blow = forecast.lethal ? `${forecast.damage} damage${charge}, falls` : `${forecast.damage} damage${charge}, ${forecast.targetHpAfter} left`;
        const why = coverClause(forecast);
        parts.push(why ? `${blow} · ${why}` : blow);
        if (forecast.counter > 0) {
          parts.push(forecast.counter >= unit.hp ? `strikes back for ${forecast.counter}: ${unit.name} would fall` : `strikes back for ${forecast.counter}`);
        } else if (!forecast.lethal && forecast.distance > 1) {
          parts.push('out of reach of a counterblow');
        }
      }
    }
    const structure = state.buildings.find((item) => item.x === hover.x && item.y === hover.y && item.type !== 'road');
    if (structure) {
      const forecast = forecastBuildingAttack(state, unit.id, structure.id);
      if (forecast.ok) parts.push(`${forecast.damage} to ${structure.name}`);
    }
  }
  if (armedStrike && armedStrike.unitId === unit.id && armedStrike.x === hover.x && armedStrike.y === hover.y) {
    parts.push('Tap again to strike');
  }
  return parts.join(' · ');
}

function renderGlance() {
  const glance = document.querySelector('#glance');
  if (!glance) return;
  // A selected company already fills the panel, so the caption speaks only for the map.
  glance.textContent = hover && state.status === 'playing' ? orderGlance() : '';
}

// The end of a campaign: what happened, why, and the record to beat next time.
let endingMemo = { id: '', result: null };

// Note a finished campaign in the records once, whatever tab is open, and keep the
// verdict while this ending stands so a repaint does not turn "a new record" into
// the plain standing record.
function noteEnding() {
  if (state.status !== 'won' && state.status !== 'lost') return null;
  const trialTag = activeTrials(state).join(',');
  const endingId = `${state.seed}|${state.campaign?.scenarioId}|${state.campaign?.difficultyId}|${trialTag}|${state.status}|${state.turn}`;
  if (endingMemo.id !== endingId) {
    let result = null;
    try {
      const key = recordsStorageKey(state);
      result = noteCampaignEnd(parseRecords(localStorage.getItem(key)), state);
      if (result.fresh) localStorage.setItem(key, JSON.stringify(result.records));
    } catch {
      result = null;
    }
    endingMemo = { id: endingId, result };
  }
  return endingMemo.result;
}

function endingCard() {
  const won = state.status === 'won';
  const recap = getCampaignRecap(state);
  const ending = noteEnding();
  // Records pool every map of a scenario, so name the scenario, not this map's title.
  const trialSuffix = trialLabel(state) ? ` (Trial: ${trialLabel(state)})` : '';
  const where = `${SCENARIOS[state.campaign.scenarioId]?.name || state.campaign.scenarioName} on ${state.campaign.difficultyName}${trialSuffix}`;
  let record = '';
  if (ending && (won ? ending.after.fastestWin : ending.after.longestStand)) {
    const { before, after, isBest } = ending;
    if (won) {
      record = isBest
        ? `A new record: your fastest victory in ${where}${before.fastestWin ? ` (was turn ${before.fastestWin})` : ''}.`
        : `Your fastest victory in ${where} is turn ${after.fastestWin}.`;
    } else {
      record = isBest
        ? `Your longest stand yet in ${where}${before.longestStand ? ` (was turn ${before.longestStand})` : ''}.`
        : `Your longest stand in ${where} is turn ${after.longestStand}${after.fastestWin ? `, and your fastest victory turn ${after.fastestWin}` : ''}.`;
    }
  }
  const done = recap.milestones.filter((item) => item.done).length;
  const cause = won ? victoryCause(state) : fallCause(state);
  const next = won ? [] : recap.nextSteps.slice(0, 2);
  const challengeScoreVal = state.campaign?.challenge
    ? getChallengeLeaderboardExport(state)?.leaderboard?.entries?.[0]?.score
    : null;
  const challengeScoreLine = challengeScoreVal != null
    ? `<p class="note"><b>Weekly Challenge score:</b> ${escapeHtml(String(challengeScoreVal))}${isTrialGame(state) ? ' <small class="muted">(Trial · unranked)</small>' : ''}</p>`
    : '';
  return `
    <section class="card ending ${won ? 'good' : 'danger'}">
      <h2>${won ? 'Olundar stands' : 'Olundar has fallen'} · turn ${escapeHtml(state.turn)}</h2>
      <p>${escapeHtml(recap.summary)}</p>
      ${cause ? `<p>${escapeHtml(cause)}</p>` : ''}
      ${record ? `<p class="record"><strong>${escapeHtml(record)}</strong></p>` : ''}
      ${challengeScoreLine}
      ${warHonors()}
      <p class="muted">${done}/${recap.milestones.length} campaign goals met · ${recap.stats.map((item) => `${escapeHtml(item.label)} ${escapeHtml(item.value)}`).slice(1).join(' · ')}</p>
      ${next.length ? `<p class="note">Next time: ${next.map(escapeHtml).join(' ')}</p>` : ''}
      <div class="demand-actions">
        <button type="button" class="primary" data-cmd="play-again">Play again</button>
        <button type="button" data-cmd="open-new">New campaign</button>
        <button type="button" data-cmd="open-load">Load</button>
        ${state.campaign?.challenge ? '<button type="button" data-cmd="export-score">Export score (.json)</button>' : ''}
      </div>
    </section>`;
}

function warHonors() {
  const slain = state.laurels?.captainsSlain || 0;
  const owned = ownedLaurels(state);
  if (!slain && !owned.length) return '';
  const bits = [];
  if (slain) bits.push(`${slain} march captain${slain === 1 ? '' : 's'} felled`);
  if (owned.length) bits.push(`laurels won: ${owned.map((laurel) => laurel.name).join(', ')}`);
  return `<p>${escapeHtml(`${bits.join('; ')}.`.replace(/^./, (c) => c.toUpperCase()))}</p>`;
}

function fieldTab() {
  const unit = state.units.find((item) => item.id === state.selectedUnitId);
  const building = state.buildings.find((item) => item.id === state.selectedBuildingId);
  if (state.status !== 'playing') return endingCard();
  if (!unit && !building) {
    const owed = owingPhrase();
    const line = owed ? `${owed} Pick one below, or press N.` : 'The company has spent its orders.';
    return `<section class="card"><p>${escapeHtml(line)}</p><p class="note">Next harvest: ${escapeHtml(booksLine())}.</p><p class="note">A gold ring marks a company that still needs an order. Select one: gold ground is a safe step, red ground is in enemy reach.</p>${buildHint()}</section>`;
  }
  if (unit) return unitCard(unit);
  return buildingCard(building);
}

function booksLine() {
  const { income, upkeep } = factionBooks(state);
  const parts = [];
  for (const key of ['food', 'wood', 'stone', 'iron', 'gold', 'influence']) {
    const earned = income[key] || 0;
    const eaten = upkeep[key] || 0;
    if (!earned && !eaten) continue;
    if (earned && eaten) parts.push(`${key} +${earned} −${eaten}`);
    else if (earned) parts.push(`${key} +${earned}`);
    else parts.push(`${key} −${eaten}`);
  }
  return parts.join(', ');
}

function upkeepPhrase(def) {
  const parts = Object.entries(def?.upkeep || {}).filter(([, amount]) => amount).map(([id, amount]) => `${amount} ${id}`);
  return parts.length ? `upkeep ${parts.join(', ')}` : '';
}

function threatLine(unit) {
  if (unit.faction !== 'olundar') return '';
  const threats = visibleThreats(state, unit);
  if (!threats.length) return '';
  const names = threats.map((enemy) => enemy.name).join(', ');
  return `<p class="note danger">In reach of ${escapeHtml(names)}.</p>`;
}

function unitCard(unit) {
  const def = UNIT_TYPES[unit.type];
  const forecast = unit.faction === 'olundar' ? getRallyForecast(state, unit) : null;
  const rally = forecast?.reason === 'rally'
    ? `Rallies for ${forecast.heal} if it rests.`
    : forecast?.reason === 'blight'
      ? 'Grave-blight blocks rally.'
      : forecast?.reason === 'contact'
        ? 'Enemy contact blocks rally.'
        : forecast?.reason === 'exposed'
          ? 'No haven or banner in reach.'
          : '';
  const mine = unit.faction === 'olundar';
  const seat = companySeat(state, unit);
  const role = seat ? `Seat ${seat} · ${def.role}` : def.role;
  const held = heldBuilding(unit);
  return `
    <section class="card unit-card">
      <div class="unit-head">
        ${unitPortrait(unit)}
        <div>
          <h2>${escapeHtml(unit.name)}</h2>
          <p class="role">${escapeHtml(role)}</p>
        </div>
      </div>
      <ul class="stats">
        <li><b>${unit.hp}/${unit.maxHp}</b><span>Health</span></li>
        <li><b>${mine ? effectiveMoveRange(state, unit) : def.move}</b><span>Move</span></li>
        <li><b>${attackOf(unit) + (mine && getCofferOrderStatus(state).activeLabel ? 2 : 0)}</b><span>Attack</span></li>
        <li><b>${def.range}</b><span>Range</span></li>
      </ul>
      <div class="bar"><span style="width:${Math.round(100 * unit.hp / unit.maxHp)}%"></span></div>
      ${unit.captain ? captainNote(unit) : ''}
      ${threatLine(unit)}
      ${mine && unit.order ? `<p class="note order-line"><b>${escapeHtml(describeOrder(state, unit))}</b></p>` : ''}
      ${unit.fortified > 0 ? `<p class="note">${held ? `Holds ${escapeHtml(held.name)} until this unit moves or strikes.` : 'Fortified. The guard holds until this unit moves or strikes.'}</p>` : ''}
      ${stoodNote(unit)}
      ${buildType ? `<p class="note">Green squares are open sites and gold ones are richer ground. The number is what the site will yield each turn.</p>` : ''}
      ${mine && !unit.hasActed && state.status === 'playing' ? strikeTargetsBlock(unit) : ''}
      <div class="actions">
        ${buildType ? `<button type="button" data-cmd="cancel-build">Cancel build</button>` : ''}
        ${mine && unit.type === 'engineer' && !unit.hasActed ? buildButtons() : ''}
        ${mine && canStillMove(unit) ? stepUpButton(unit) : ''}
        ${mine && canStillMove(unit) ? dawnButton(unit) : ''}
        <div class="action-pair">
          ${mine && !unit.hasActed ? `<button type="button" data-cmd="fortify" title="Dig in: harder to hurt until it moves or strikes (F)">${held ? `Hold ${escapeHtml(held.name)}` : 'Fortify'}</button>` : ''}
          ${mine ? orderButtons(unit) : ''}
        </div>
      </div>
      ${mine && state.status === 'playing' ? warArtBlock(unit) + armsBlock(unit) : ''}
      ${mine && !unit.hasActed && unit.moved ? '<p class="note">Already moved. It can still strike a foe on a red square, or fortify.</p>' : ''}
      ${mine && !unit.hasActed && unit.routed ? '<p class="note rout"><b>Rout.</b> It broke a foe, so it may march and strike once more this turn.</p>' : ''}
      ${mine && !unit.hasActed && !unit.moved && !unit.order && !unit.routed ? `<p class="note">Click a pale gold square to move, or any known ground farther off to march there over several turns.${def.tags.includes('mounted') ? ' Riding 2 or more tiles before striking charges for +2.' : ''}</p>` : ''}
      ${rankLine(unit)}
      ${rally ? `<p class="note">${escapeHtml(rally)}</p>` : ''}
      ${unit.captain ? '' : `<p class="unit-text">${escapeHtml(def.text)}${upkeepPhrase(def) ? ` ${escapeHtml(upkeepPhrase(def).replace(/^./, (c) => c.toUpperCase()))}.` : ''}</p>`}
    </section>
  `;
}

function strikeTargetsBlock(unit) {
  const options = attackOptionsFor(state, unit);
  if (!options.length) return '';
  const nameCounts = new Map();
  for (const opt of options) {
    nameCounts.set(opt.ref.name, (nameCounts.get(opt.ref.name) || 0) + 1);
  }
  const rows = options.map((opt) => {
    const forecast = opt.kind === 'unit'
      ? forecastUnitAttack(state, unit.id, opt.ref.id)
      : forecastBuildingAttack(state, unit.id, opt.ref.id);
    if (!forecast?.ok) return null;
    const tag = forecast.portalReforms
      ? 'reforms'
      : forecast.lethal
        ? (opt.kind === 'unit' ? 'kills' : 'falls')
        : `−${forecast.damage}`;
    const hpAfter = Math.max(0, (opt.ref.hp || 0) - (forecast.damage || 0));
    const counterDmg = opt.kind === 'unit' ? (forecast.counter || 0) : 0;
    const attackerLethal = counterDmg > 0 && counterDmg >= (forecast.attackerHp ?? unit.hp);
    const counter = forecast.portalReforms
      ? 'Vorgath lives — portal reforms on hit'
      : counterDmg > 0
        ? (attackerLethal ? `FATAL counter −${counterDmg}` : `takes ${counterDmg} back`)
        : 'no counterblow';
    const hint = forecast.portalReforms
      ? counter
      : `HP ${opt.ref.hp}→${hpAfter} · ${counter}`;
    const label = (nameCounts.get(opt.ref.name) || 0) > 1
      ? `${opt.ref.name} (${opt.ref.x},${opt.ref.y})`
      : opt.ref.name;
    const danger = Boolean(attackerLethal || forecast.portalReforms);
    const armed = Boolean(armedStrike && armedStrike.unitId === unit.id && armedStrike.targetType === opt.kind && armedStrike.targetId === opt.ref.id);
    return {
      kind: opt.kind,
      id: opt.ref.id,
      label,
      tag,
      hint,
      lethal: Boolean(forecast.lethal && !forecast.portalReforms),
      danger,
      armed,
      damage: forecast.damage || 0
    };
  }).filter(Boolean).sort((a, b) => Number(b.lethal && !b.danger) - Number(a.lethal && !a.danger) || Number(a.danger) - Number(b.danger) || (a.kind === 'unit' ? -1 : 1) - (b.kind === 'unit' ? -1 : 1) || b.damage - a.damage);
  if (!rows.length) return '';
  return `
    <div class="strike-strip">
      <p class="strike-title">In strike range</p>
      <div class="choice-list">
        ${rows.map((row) => {
          const btnCls = row.danger ? (row.armed ? 'armed' : '') : (row.lethal ? 'primary' : 'armed');
          const prefix = row.danger && row.armed ? 'Confirm strike' : 'Strike';
          return `
          <div class="choice-row">
            <button type="button"${btnCls ? ` class="${btnCls}"` : ''} data-cmd="quick-strike" data-target-kind="${row.kind}" data-target-id="${escapeHtml(row.id)}" data-danger="${row.danger ? '1' : ''}">${prefix} ${escapeHtml(row.label)} · ${escapeHtml(row.tag)}</button>
            <small class="choice-hint${row.danger ? ' bad' : ''}">${escapeHtml(row.hint)}</small>
          </div>`;
        }).join('')}
      </div>
    </div>
  `;
}

function artSummary(forecast, unit) {
  const parts = [];
  if (forecast.damage) parts.push(forecast.lethal ? `${forecast.damage} damage, falls` : `${forecast.damage} damage, ${forecast.targetHpAfter} left`);
  if (forecast.note && !(forecast.lethal && /falls\.$/.test(forecast.note))) parts.push(forecast.note.replace(/\.$/, ''));
  if (forecast.counter > 0) parts.push(forecast.counter >= unit.hp ? `strikes back for ${forecast.counter}: ${unit.name} would fall` : `strikes back for ${forecast.counter}`);
  return parts.join(' · ');
}

// Each company's one war art: what it does, who it would hit, and when it is ready again.
// Arms: where a rich realm turns its stores into strength, one company at a time.
function armsBlock(unit) {
  const offer = armsOffer(state, unit);
  const worn = armsOf(unit) ? `<b>${escapeHtml(ARMS_TIERS[armsOf(unit) - 1].name)}</b> +${armsOf(unit)} attack, +${armsOf(unit) * ARMS_HP} health.` : '';
  if (!offer) return worn ? `<p class="note arms-worn">${worn}</p>` : '';
  const why = offer.ok ? `+1 attack and +${ARMS_HP} health, for good.` : offer.reason;
  return `<div class="arms-row">${worn ? `<p class="note arms-worn">${worn}</p>` : ''}${orderButton({ cmd: 'arm', name: offer.name, cost: offer.cost, enabled: offer.ok })}<small class="choice-hint">${escapeHtml(why)}</small></div>`;
}

function warArtBlock(unit) {
  const art = warArtStatus(state, unit);
  if (!art) return '';
  const wait = art.cooldown ? `Ready again in ${art.cooldown} turn${art.cooldown === 1 ? '' : 's'}.` : '';
  const head = `<p class="art-title"><b>${escapeHtml(art.name)}</b> <small class="muted">${wait || 'War art'}</small></p><p class="art-text">${escapeHtml(art.text)}</p>`;
  if (!art.ready) return `<div class="art-strip spent">${head}</div>`;
  if (art.target === 'self') {
    const forecast = forecastWarArt(state, unit.id);
    return `<div class="art-strip">${head}
      <button type="button" class="art-btn" data-cmd="art-self" ${forecast.ok ? '' : 'disabled'}>${escapeHtml(art.name)}</button>
      <small class="choice-hint">${escapeHtml(forecast.ok ? forecast.note : forecast.reason)}</small></div>`;
  }
  const rows = warArtTargets(state, unit)
    .map((foe) => ({ foe, forecast: forecastWarArt(state, unit.id, foe.id) }))
    .filter((row) => row.forecast.ok)
    .sort((a, b) => Number(b.forecast.lethal) - Number(a.forecast.lethal) || b.forecast.damage - a.forecast.damage);
  if (!rows.length) return `<div class="art-strip">${head}<small class="choice-hint">No foe in reach.</small></div>`;
  const aiming = armedArt?.unitId === unit.id;
  const fatal = (forecast) => forecast.counter >= unit.hp;
  return `<div class="art-strip${aiming ? ' aiming' : ''}">${head}
    <button type="button" class="art-btn" data-cmd="art-aim" aria-pressed="${aiming}">${aiming ? 'Cancel' : 'Aim on the map'}</button>
    <div class="choice-list">${rows.slice(0, 4).map(({ foe, forecast }) => `
      <div class="choice-row">
        <button type="button" class="art-btn" data-cmd="art-use" data-target-id="${escapeHtml(foe.id)}"${fatal(forecast) ? ' data-danger="1"' : ''}>${fatal(forecast) && armedArt?.targetId === foe.id ? 'Confirm ' : ''}${escapeHtml(art.name)} · ${escapeHtml(foe.name)}</button>
        <small class="choice-hint${fatal(forecast) ? ' bad' : ''}">${escapeHtml(artSummary(forecast, unit))}</small>
      </div>`).join('')}</div></div>`;
}

function orderButtons(unit) {
  if (unit.order) {
    return `${unit.order.type === 'march' ? `<button type="button" data-cmd="army-march" title="Every free fighting company marches there at the pace of the slowest foot. Siege crews follow.">Send the army too</button>` : ''}
      <button type="button" data-cmd="stand-down">Cancel standing order</button>`;
  }
  if (unit.hasActed) return '';
  return `<button type="button" data-cmd="sentry" title="Fortify every turn, and skip this company until a foe comes within 6 tiles (G)">Stand sentry</button>
    ${canStillMove(unit) && unit.type !== 'engineer' ? '<button type="button" data-cmd="explore" title="Scout safe ground each turn until a foe is sighted (X)">Explore</button>' : ''}`;
}

function giveOrder(type) {
  const unit = state.units.find((item) => item.id === state.selectedUnitId && item.faction === 'olundar');
  if (!unit) return;
  if (type === 'none' ? !unit.order : unit.hasActed) return;
  run(standingOrderCommand(unit.id, { type }));
}

function rankLine(unit) {
  if (unit.faction === 'dead') return '';
  const rank = unitRank(unit);
  const next = nextUnitRank(unit);
  const xp = unit.xp || 0;
  const title = rank.name || 'Recruit';
  if (!next) return `<p class="rank-line"><b>${title}</b> · ${xp} XP · the highest rank.</p>`;
  const floor = rank.minXp;
  const pct = Math.round(100 * (xp - floor) / Math.max(1, next.minXp - floor));
  return `
      <p class="rank-line"><b>${title}</b> · ${xp}/${next.minXp} XP to ${next.name} (+1 attack, +2 max HP)</p>
      <div class="bar xp"><span style="width:${pct}%"></span></div>`;
}

function heldBuilding(unit) {
  if (!unit || unit.faction !== 'olundar') return null;
  const building = state.buildings.find((item) => item.id === state.selectedBuildingId);
  const approach = approachFor(state, unit, building);
  if (!approach || approach.cost > 0 || !building) return null;
  return building;
}

function stoodNote(unit) {
  const building = heldBuilding(unit);
  if (!building || unit.fortified > 0) return '';
  return `<p class="note">Stands beside ${escapeHtml(building.name)}.</p>`;
}

function fortifySelected() {
  const unit = state.units.find((item) => item.id === state.selectedUnitId && item.faction === 'olundar');
  if (!unit || unit.hasActed) return;
  run(fortifyCommand(unit.id), heldBuilding(unit) ? { stay: true } : {});
}

function stepUpButton(unit) {
  const building = state.buildings.find((item) => item.id === state.selectedBuildingId);
  const approach = approachFor(state, unit, building);
  if (!approach || approach.cost < 1 || !building) return '';
  return `<button type="button" data-cmd="step-up">Move beside ${escapeHtml(building.name)} · ${approach.cost}</button>`;
}

function dawnButton(unit) {
  const dawn = dawnStepFor(state, unit);
  if (!dawn) return '';
  return `<button type="button" data-cmd="dawn">Scout ahead · reveals ${countTiles(dawn.tiles.length)}</button>`;
}

function openDawn() {
  const unit = state.units.find((item) => item.id === state.selectedUnitId);
  const dawn = dawnStepFor(state, unit);
  if (!unit || !dawn) return;
  run(moveCommand(unit.id, dawn.x, dawn.y));
}

function stepUp() {
  const unit = state.units.find((item) => item.id === state.selectedUnitId);
  const building = state.buildings.find((item) => item.id === state.selectedBuildingId);
  const approach = approachFor(state, unit, building);
  if (!unit || !approach || approach.cost < 1) return;
  run(moveCommand(unit.id, approach.x, approach.y), { stay: true });
}

function formatYieldLine(income) {
  const parts = [];
  for (const key of ['food', 'wood', 'stone', 'iron', 'gold', 'influence', 'morale']) {
    const amount = income?.[key] || 0;
    if (amount > 0) parts.push(`+${amount} ${key}`);
  }
  return parts.join(', ');
}

function upgradePreviewText(building) {
  const def = BUILDING_TYPES[building.type];
  const currentLevel = building.upgraded || 0;
  const nextLevel = currentLevel + 1;
  const gains = [`+${Math.ceil(def.hp * 0.25)} HP`];
  const nowIncome = incomeForBuilding(state, building);
  const nextIncome = incomeForBuilding(state, { ...building, upgraded: nextLevel });
  const yieldDiff = {};
  for (const key of ['food', 'wood', 'stone', 'iron', 'gold', 'influence', 'morale']) {
    const diff = (nextIncome[key] || 0) - (nowIncome[key] || 0);
    if (diff > 0) yieldDiff[key] = diff;
  }
  const yieldText = formatYieldLine(yieldDiff);
  if (yieldText) gains.push(`${yieldText}/turn`);
  if (building.type === 'city') gains.push('+10 housing, +1 morale, +1 war banner');
  if (def.trains?.length) {
    gains.push('+1 queue');
    if (nextLevel === 2) gains.push('−1 train turn');
  }
  if (def.rally || building.type === 'city' || building.type === 'outpost') gains.push('+1 rally reach');
  if (homeWatchFor({ ...building, turnsLeft: 0 })) gains.push('+1 night volley');
  gains.push('+1 sight');
  return gains.join(' · ');
}

function buildingCard(building) {
  const def = BUILDING_TYPES[building.type];
  const mine = building.faction === 'olundar';
  const factionName = FACTIONS[building.faction]?.name || building.faction;
  const tier = (building.upgraded || 0) + 1;
  const ready = mine && building.turnsLeft <= 0;
  const yieldText = ready ? formatYieldLine(incomeForBuilding(state, building)) : '';
  const queueCap = def.trains?.length ? trainingQueueLimit(building) : 0;
  const queueFull = Boolean(queueCap && (building.queue?.length || 0) >= queueCap);
  const trains = ready && def.trains?.length ? def.trains.map((type) => {
    const unit = UNIT_TYPES[type];
    const turns = trainingTurnsFor(building, type);
    const bite = upkeepPhrase(unit);
    const name = bite ? `Train ${unit.name} (${turns}t, ${bite})` : `Train ${unit.name} (${turns}t)`;
    return pictureButton({ cmd: 'train', attrs: `data-unit="${type}"`, name, short: `${unit.name}, ${turns}t`, title: `${name}. ${unit.text}`, cost: unit.cost, enabled: !queueFull, face: picture(type, 'olundar', false) });
  }).join('') : '';
  const maxTier = (building.upgraded || 0) >= 2;
  const upgradeBlock = ready
    ? (maxTier
      ? '<p class="note"><b>Max tier (Tier 3)</b> — fully upgraded.</p>'
      : `<div class="choice-row">${orderButton({ cmd: 'upgrade', name: `Upgrade to Tier ${tier + 1}`, cost: upgradeCostFor(building) })}<small class="choice-hint">${escapeHtml(upgradePreviewText(building))}</small></div>`)
    : '';
  const watch = homeWatchFor(building);
  let intel = '';
  if (!mine) {
    if (building.type === 'portal') {
      intel = state.flags.bossSlain
        ? `<p class="note"><b>Vorgath is dead.</b> Destroy the Bone Portal to win.${getDeadwalkerCampaign(state).lastMarch || getDeadwalkerCampaign(state).breaking ? ' Until then it keeps pouring out dead.' : ''}</p>`
        : '<p class="note danger"><b>Protected while Vorgath lives.</b> Kill Vorgath the Hollow Crown first, or the portal reforms.</p>';
    } else if (['bonePit', 'graveForge', 'necropolis'].includes(building.type)) {
      intel = '<p class="note">Deadwalker stronghold — destroying it clears nearby blight and slows undead spawning.</p>';
    }
  }
  return `
    <section class="card">
      <div class="unit-head">
        ${buildingPortrait(building)}
        <div>
          <h2>${escapeHtml(building.name)}</h2>
          <p class="role">${mine ? `${escapeHtml(def.name)} · tier ${tier}` : `${escapeHtml(factionName)} · ${escapeHtml(def.name)}`}</p>
        </div>
      </div>
      <p class="muted">${building.hp}/${building.maxHp} HP${queueCap && ready ? ` · Queue ${building.queue?.length || 0}/${queueCap}` : ''}</p>
      <p>${escapeHtml(def.text)}</p>
      ${watch ? `<p class="note"><b>Night volley:</b> ${watch.damage} damage to the nearest dead within ${watch.range} tiles.</p>` : ''}
      ${mine && building.type === 'city' && state.flags.gatesHeld ? '<p class="note danger"><b>The gates have held once.</b> If the city falls now, the war is lost.</p>' : ''}
      ${yieldText ? `<p class="note"><b>Yields:</b> ${escapeHtml(yieldText)} / turn.</p>` : ''}
      ${intel}
      ${mine ? workMeter(building, def) : ''}
      ${mine && building.turnsLeft > 0 ? `<p class="note">Finishes in ${building.turnsLeft} turn${building.turnsLeft === 1 ? '' : 's'}.</p>` : ''}
      ${queueFull && ready ? `<p class="note">Training queue full (${building.queue.length}/${queueCap}).</p>` : ''}
      ${mine ? (building.queue || []).map((entry) => {
        const trainee = UNIT_TYPES[entry.unitType];
        const name = trainee?.name || 'A company';
        const bite = upkeepPhrase(trainee);
        const wait = `${name} musters in ${entry.turnsLeft} turn${entry.turnsLeft === 1 ? '' : 's'}.`;
        const line = bite ? `${wait} ${bite[0].toUpperCase()}${bite.slice(1)}.` : wait;
        return `<p class="note">${escapeHtml(line)}</p>`;
      }).join('') : ''}
      <div class="actions">
        ${trains ? `<div class="picks">${trains}</div>` : ''}
        ${upgradeBlock}
      </div>
    </section>
  `;
}

function workMeter(building, def) {
  const total = building.workTurns || def.buildTurns;
  if (!building.turnsLeft || !total) return '';
  const done = Math.max(0, Math.round(100 * (1 - building.turnsLeft / total)));
  return `<div class="bar work" aria-label="Work done"><span style="width:${done}%"></span></div>`;
}

function buildButtons() {
  return `<div class="picks">${BUILD_ORDER.map((type) => {
    const def = BUILDING_TYPES[type];
    return pictureButton({ cmd: 'arm-build', attrs: `data-building="${type}"`, name: def.name, title: `${def.name}: ${def.text}`, cost: def.cost, armed: buildType === type, face: picture(type, 'olundar', true) });
  }).join('')}</div>`;
}

function buildHint() {
  return buildType ? '<p class="note">Green squares are open sites and gold ones are richer ground. The number is what the site will yield each turn.</p>' : '';
}

function standingRecordText(scenarioId, difficultyId, trials = []) {
  try {
    const probe = { campaign: { scenarioId, difficultyId }, trials: parseTrialIds(trials) };
    const store = parseRecords(localStorage.getItem(recordsStorageKey(probe)));
    return formatRecordSummary(recordsFor(store, probe));
  } catch {
    return '';
  }
}

function councilTab() {
  const council = getWarCouncil(state);
  const crisis = getCrisisCouncil(state);
  const missions = getAftermathMissions(state);
  const edicts = getSunEdictStatus(state);
  const coffers = getCofferOrderStatus(state);
  const recordText = standingRecordText(state.campaign?.scenarioId || 'founding', state.campaign?.difficultyId || 'standard', activeTrials(state));
  return `
    ${crisis.visible ? crisisCard(crisis) : ''}
    ${planCard(getWarPlan(state))}
    <section class="card">
      <h2>${escapeHtml(council.headline || 'War council')}</h2>
      ${council.priorities.map((item) => `<p>${escapeHtml(item.text)}</p>`).join('')}
      ${recordText ? `<p class="note">${escapeHtml(recordText)}</p>` : ''}
    </section>
    ${laurelCard(state)}
    <section class="card">
      <h2>Sun decrees</h2>
      <p class="muted">${edicts.ready ? 'Ready.' : `Cooling down for ${edicts.cooldown} turn${edicts.cooldown === 1 ? '' : 's'}.`}${edicts.activeLabel ? ` Active: ${escapeHtml(edicts.activeLabel)}.` : ''}</p>
      <div class="choice-list">
        ${Object.values(SUN_EDICTS).map((edict) => `
          <div class="choice-row">
            ${orderButton({ cmd: 'edict', attrs: `data-edict="${edict.id}"`, name: edict.name, cost: edict.cost, enabled: edicts.ready })}
            <small class="choice-hint">${escapeHtml(edict.preview || edict.text)}</small>
          </div>
        `).join('')}
      </div>
    </section>
    ${coffers.visible ? `
    <section class="card">
      <h2>War coffers <small class="muted">(Trial)</small></h2>
      <p class="muted">${coffers.ready ? 'Ready.' : `Cooling down for ${coffers.cooldown} turn${coffers.cooldown === 1 ? '' : 's'}.`}${coffers.activeLabel ? ` Active: ${escapeHtml(coffers.activeLabel)}.` : ''}</p>
      <div class="choice-list">
        ${Object.values(COFFER_ORDERS).map((order) => {
          const check = canIssueSunEdict(state, order.id);
          const showReason = !check.ok && coffers.ready && canAfford(state.factions.olundar.resources, order.cost);
          const hint = showReason ? check.reason : (order.preview || order.text);
          return `
            <div class="choice-row">
              ${orderButton({ cmd: 'edict', attrs: `data-edict="${order.id}"`, name: order.name, cost: order.cost, enabled: check.ok })}
              <small class="choice-hint${showReason ? ' bad' : ''}">${escapeHtml(hint)}</small>
            </div>
          `;
        }).join('')}
      </div>
    </section>` : ''}
    ${missions.visible ? missionCard(missions) : ''}
    ${siegeOperationsCard()}
    ${campaignGoalsCard()}
  `;
}

function locateButton(target) {
  if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.y)) return '';
  return `<button type="button" class="locate-btn" data-cmd="locate" data-x="${Math.floor(target.x)}" data-y="${Math.floor(target.y)}" data-label="${escapeHtml(target.label || 'target')}">Locate</button>`;
}

function siegeTargetFor(opId) {
  const city = state.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
  const cx = city?.x ?? 7;
  const cy = city?.y ?? 16;
  if (opId === 'siege') {
    const piece = state.units.find((unit) => unit.faction === 'olundar' && unit.type === 'onager')
      || state.buildings.find((building) => building.faction === 'olundar' && building.type === 'workshop');
    return piece ? { x: piece.x, y: piece.y, label: piece.name } : null;
  }
  if (opId === 'cleanse') {
    const strongholds = state.buildings
      .filter((building) => building.faction === 'dead' && ['bonePit', 'graveForge', 'necropolis'].includes(building.type) && isRevealed(state, building.x, building.y))
      .sort((a, b) => (Math.abs(a.x - cx) + Math.abs(a.y - cy)) - (Math.abs(b.x - cx) + Math.abs(b.y - cy)));
    return strongholds[0] ? { x: strongholds[0].x, y: strongholds[0].y, label: strongholds[0].name } : null;
  }
  if (opId === 'vorgath') {
    const boss = state.units.find((unit) => unit.type === 'lichBoss' && isVisible(state, unit.x, unit.y));
    return boss ? { x: boss.x, y: boss.y, label: boss.name } : null;
  }
  if (opId === 'portal') {
    const portal = state.buildings.find((building) => building.type === 'portal' && isRevealed(state, building.x, building.y));
    return portal ? { x: portal.x, y: portal.y, label: portal.name } : null;
  }
  return null;
}

function siegeOperationsCard() {
  const siege = getSiegeOperations(state);
  if (!siege.visible) return '';
  const rows = siege.operations.map((op) => {
    const target = !op.done ? siegeTargetFor(op.id) : null;
    return `
      <li class="${op.done ? 'done' : ''}">
        <span class="goal-mark" aria-hidden="true">${op.done ? '✓' : '○'}</span>
        <div>
          <div class="card-head">
            <span class="goal-title">${escapeHtml(op.label)}</span>
            ${locateButton(target)}
          </div>
          <small class="goal-detail">${escapeHtml(op.detail)}</small>
        </div>
      </li>
    `;
  }).join('');
  return `
    <section class="card" id="siegeOps">
      <h2>${escapeHtml(siege.title)} <small class="muted">(${siege.completed}/${siege.total})</small></h2>
      <p class="muted">${escapeHtml(siege.summary)}</p>
      <ul class="goal-list">${rows}</ul>
    </section>
  `;
}

function campaignGoalsCard() {
  const progress = getObjectiveProgress(state);
  const labels = state.objectives || [];
  const victoryConditions = state.campaign?.victoryConditions || [];
  const hasScenarioPortal = victoryConditions.some((condition) => condition.type === 'portal');
  const items = progress
    .map((item, index) => ({
      item,
      index,
      label: labels[index] || victoryConditions[index - 5]?.label || item.detail
    }))
    .filter(({ index }) => !(hasScenarioPortal && index === 4));
  const doneCount = items.filter(({ item }) => item.done).length;
  const rows = items.map(({ item, label }) => {
    const detail = item.detail && item.detail !== label ? item.detail : '';
    return `
      <li class="${item.done ? 'done' : ''}">
        <span class="goal-mark" aria-hidden="true">${item.done ? '✓' : '○'}</span>
        <span>
          <span class="goal-title">${escapeHtml(label)}</span>
          ${detail ? `<small class="goal-detail">${escapeHtml(detail)}</small>` : ''}
        </span>
      </li>
    `;
  }).join('');
  return `
    <section class="card" id="campaignGoals">
      <h2>Campaign goals <small class="muted">(${doneCount}/${items.length})</small></h2>
      <ul class="goal-list">${rows}</ul>
    </section>
  `;
}

function crisisCard(crisis) {
  return `
    <section class="card">
      <h2>${escapeHtml(crisis.title)}</h2>
      <p>${escapeHtml(crisis.summary)}</p>
      ${crisis.events.map((event) => `
        <article>
          <h3>${escapeHtml(event.name)}</h3>
          <p>${escapeHtml(event.text)}</p>
          <div class="choice-list">
            ${event.choices.map((choice) => {
              const costLabel = choice.costText && choice.costText !== 'free' ? ` · ${choice.costText}` : '';
              const hint = choice.disabled && choice.disabledReason ? choice.disabledReason : (choice.text || choice.preview || '');
              return `
                <div class="choice-row">
                  <button type="button" data-cmd="crisis" data-event="${escapeHtml(event.id)}" data-choice="${escapeHtml(choice.id)}" ${choice.disabled ? 'disabled' : ''}>${escapeHtml(choice.name)}${escapeHtml(costLabel)}</button>
                  ${hint ? `<small class="choice-hint${choice.disabled ? ' bad' : ''}">${escapeHtml(hint)}</small>` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </article>
      `).join('')}
    </section>
  `;
}

function missionCard(missions) {
  return `
    <section class="card">
      <h2>${escapeHtml(missions.title)}</h2>
      <p>${escapeHtml(missions.summary)}</p>
      ${missions.active.slice(0, 4).map((mission) => `
        <div class="mission-row">
          <p><b>${escapeHtml(mission.name)}</b> ${escapeHtml(mission.target)}. ${escapeHtml(mission.route?.text || '')}</p>
          ${locateButton(Number.isFinite(mission.x) && Number.isFinite(mission.y) ? { x: mission.x, y: mission.y, label: mission.name } : null)}
        </div>
      `).join('')}
    </section>
  `;
}

function diplomacyTab() {
  const ledger = getDiplomacyLedger(state);
  return `
    <section class="card">
      <h2>${escapeHtml(ledger.title)}</h2>
      <p>${escapeHtml(ledger.summary)}</p>
    </section>
    ${ledger.entries.map((entry) => {
      const cap = entry.discovered
        ? state.buildings.find((building) => building.faction === entry.id && building.type === 'city' && isRevealed(state, building.x, building.y))
        : null;
      const mem = entry.memory;
      const memLine = entry.discovered && mem && (mem.promises || mem.grievances)
        ? `<p class="note${mem.tone === 'danger' ? ' danger' : ''}">Oaths ${mem.promises} · Grievances ${mem.grievances} — ${escapeHtml(mem.summary)}</p>`
        : '';
      const demandsHtml = entry.discovered && (entry.demands || []).length ? `
        <div class="choice-list demand-list">
          ${entry.demands.map((demand) => {
            const costLabel = demand.cost && demand.cost !== 'free' ? ` · ${demand.cost}` : '';
            const hint = demand.disabled && demand.disabledReason ? demand.disabledReason : (demand.preview || demand.text || '');
            return `
              <div class="choice-row">
                <p class="note danger"><b>Demand: ${escapeHtml(demand.name)}</b> — ${escapeHtml(demand.text)}</p>
                <div class="demand-actions">
                  <button type="button" class="primary" data-cmd="demand" data-faction="${escapeHtml(entry.id)}" data-demand="${escapeHtml(demand.id)}" data-choice="answer" ${demand.disabled ? 'disabled' : ''}>Answer${escapeHtml(costLabel)}</button>
                  <button type="button" data-cmd="demand" data-faction="${escapeHtml(entry.id)}" data-demand="${escapeHtml(demand.id)}" data-choice="ignore">Ignore</button>
                </div>
                ${hint ? `<small class="choice-hint${demand.disabled ? ' bad' : ''}">${escapeHtml(hint)}</small>` : ''}
              </div>
            `;
          }).join('')}
        </div>` : '';
      const commitmentsHtml = entry.discovered && (entry.commitments || []).length ? `
        ${entry.commitments.map((promise) => {
          const costLabel = promise.cost && promise.cost !== 'free' ? ` · ${promise.cost}` : '';
          const showReason = promise.disabled && !promise.fulfilled && Boolean(promise.disabledReason);
          const hint = promise.fulfilled ? 'Oath kept.' : (showReason ? promise.disabledReason : (promise.preview || promise.text || ''));
          return `
            <div class="choice-row">
              <button type="button" data-cmd="promise" data-faction="${escapeHtml(entry.id)}" data-promise="${escapeHtml(promise.id)}" ${promise.disabled ? 'disabled' : ''}>${escapeHtml(promise.name)}${promise.fulfilled ? ' (kept)' : escapeHtml(costLabel)}</button>
              ${hint ? `<small class="choice-hint${showReason ? ' bad' : ''}">${escapeHtml(hint)}</small>` : ''}
            </div>
          `;
        }).join('')}` : '';
      return `
      <section class="card">
        <div class="card-head">
          <h2>${escapeHtml(entry.name)}</h2>
          ${locateButton(cap ? { x: cap.x, y: cap.y, label: cap.name } : null)}
        </div>
        <p class="muted">${escapeHtml(entry.posture.label)} · relation ${entry.relation}</p>
        <p>${escapeHtml(entry.discovered ? entry.advice : 'Not contacted yet.')}</p>
        ${memLine}
        ${demandsHtml}
        ${entry.discovered ? `<div class="choice-list">
          ${entry.actions.map((action) => {
            const costLabel = action.cost && action.cost !== 'free' ? ` · ${action.cost}` : '';
            const hint = action.disabled && action.disabledReason ? action.disabledReason : (action.note || action.text || '');
            return `
              <div class="choice-row">
                <button type="button" data-cmd="diplomacy" data-faction="${escapeHtml(entry.id)}" data-action="${escapeHtml(action.id)}" ${action.disabled ? 'disabled' : ''}>${escapeHtml(action.name)}${escapeHtml(costLabel)}</button>
                ${hint ? `<small class="choice-hint${action.disabled ? ' bad' : ''}">${escapeHtml(hint)}</small>` : ''}
              </div>
            `;
          }).join('')}
          ${commitmentsHtml}
          ${(entry.fieldOrders || []).map((order) => `
            <div class="choice-row">
              <button type="button" data-cmd="order" data-faction="${escapeHtml(entry.id)}" data-order="${escapeHtml(order.id)}" ${order.active || order.disabled ? 'disabled' : ''}>${escapeHtml(order.name)}${order.active ? ' (active)' : ''}</button>
              ${order.text ? `<small class="choice-hint">${escapeHtml(order.text)}</small>` : ''}
            </div>
          `).join('')}
        </div>` : ''}
      </section>
    `;
    }).join('')}
  `;
}

const WAR_LOG_RE = /\b(hits|hit|struck|strikes|destroyed|falls|fell|counterblow|march|marches|surge|surges|raid|raids|barrow|vorgath|portal|blight|fortifies|scarred|veteran|siege|deadwalker|necropolis|ash)\b/i;

function isWarMessage(message) {
  return message.tone === 'danger' || message.tone === 'bad' || WAR_LOG_RE.test(message.text || '');
}

function logTab() {
  const matches = (message) => {
    if (logFilter === 'war') return isWarMessage(message);
    if (logFilter === 'realm') return !isWarMessage(message);
    return true;
  };
  const lines = state.messages.filter(matches).slice(0, 36);
  const empty = logFilter === 'war' ? 'No war dispatches yet.' : logFilter === 'realm' ? 'No realm dispatches yet.' : 'No messages yet.';
  const filterBtn = (id, label) => `<button type="button" data-cmd="log-filter" data-filter="${id}" ${logFilter === id ? 'class="armed"' : ''}>${label}</button>`;
  return `
    <section class="card log">
      <div class="log-filters" role="group" aria-label="Filter log">
        ${filterBtn('all', 'All')}
        ${filterBtn('war', 'War')}
        ${filterBtn('realm', 'Realm')}
      </div>
      ${lines.map((message) => `<p class="${escapeHtml(message.tone || 'info')}"><b>T${message.turn}</b> ${escapeHtml(message.text)}</p>`).join('') || `<p class="muted">${empty}</p>`}
    </section>
  `;
}

function tabButton(id, label, badge = '') {
  return `<button type="button" data-cmd="tab" data-tab="${id}" ${tab === id ? 'class="armed"' : ''}>${label}${badge}</button>`;
}

function onDockClick(event) {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  const cmd = button.dataset.cmd;
  if (cmd === 'tab') {
    tab = button.dataset.tab;
    renderDock();
    return;
  }
  if (cmd === 'log-filter') {
    logFilter = button.dataset.filter || 'all';
    renderDock();
    return;
  }
  if (cmd === 'resume-autosave') {
    const auto = resumePrompt || readAutosave(false);
    resumePrompt = null;
    if (!auto?.data || !loadSavedSnapshot(auto.data, `Autosave · ${auto.name}`)) {
      clearAutosave(false);
      renderDock();
    }
    return;
  }
  if (cmd === 'dismiss-resume') {
    resumePrompt = null;
    renderDock();
    return;
  }
  if (cmd === 'play-again') {
    const scenario = SCENARIOS[state.campaign?.scenarioId] || SCENARIOS.founding;
    const difficultyId = state.campaign?.difficultyId || scenario.difficultyId || 'standard';
    startNewCampaign({
      scenarioId: scenario.id,
      difficultyId,
      seed: campaignSeedFor(scenario, scenario.challenge ? 'scenario' : 'fresh', ''),
      trials: activeTrials(state)
    });
    return;
  }
  if (cmd === 'open-new') {
    openNewGame();
    return;
  }
  if (cmd === 'open-load') {
    openLoad();
    return;
  }
  if (cmd === 'locate') {
    const rawX = button.dataset.x;
    const rawY = button.dataset.y;
    const x = rawX !== '' && rawX != null ? Number(rawX) : NaN;
    const y = rawY !== '' && rawY != null ? Number(rawY) : NaN;
    const label = button.dataset.label || 'target';
    if (Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x < MAP_WIDTH && y >= 0 && y < MAP_HEIGHT) {
      tab = 'field';
      clearArmedStrike();
      buildType = null;
      endArmed = false;
      board.focus(x, y);
      board.play({ kind: 'mark', x, y, duration: 850 });
      playAudioCue('select');
      notice(`Located ${label} (${x},${y}).`, 'info');
      renderChrome();
      paint();
    }
    return;
  }
  if (cmd === 'export-score') {
    if (!state.campaign?.challenge) return;
    const basePayload = getChallengeLeaderboardExport(state);
    const trialRun = isTrialGame(state);
    const payload = trialRun
      ? { ...basePayload, eligible: false, trials: activeTrials(state) }
      : basePayload;
    const score = payload?.leaderboard?.entries?.[0]?.score ?? 0;
    const filename = `olundar-weekly-score-t${state.turn || 1}.json`;
    const ok = downloadJsonFile(filename, JSON.stringify(payload, null, 2));
    playAudioCue(ok ? 'save' : 'error');
    notice(ok ? `Exported ${filename} (score ${score}${trialRun ? ', trial unranked' : ''}).` : 'Could not export score.', ok ? 'good' : 'bad');
    return;
  }
  if (cmd === 'quick-strike') {
    const unit = state.units.find((item) => item.id === state.selectedUnitId && item.faction === 'olundar' && !item.hasActed);
    const kind = button.dataset.targetKind === 'building' ? 'building' : 'unit';
    const targetId = button.dataset.targetId;
    buildType = null;
    if (!unit || !targetId) return;
    if (button.dataset.danger === '1') {
      const same = armedStrike && armedStrike.unitId === unit.id && armedStrike.targetType === kind && armedStrike.targetId === targetId;
      if (!same) {
        const target = kind === 'unit'
          ? state.units.find((item) => item.id === targetId)
          : state.buildings.find((item) => item.id === targetId);
        if (target) {
          armedStrike = { unitId: unit.id, targetType: kind, targetId, x: target.x, y: target.y };
          hover = { x: target.x, y: target.y };
          board.ensureVisible(target.x, target.y);
          playAudioCue('warning');
          notice('Dangerous strike — tap Confirm strike to proceed.', 'bad');
          renderDock();
          paint();
        }
        return;
      }
    }
    run(attackCommand(unit.id, targetId, kind));
    return;
  }
  if (cmd === 'open-laurel') {
    openLaurelDraft();
    return;
  }
  if (cmd === 'coach-off') {
    coachHidden = true;
    writeStorage(COACH_KEY, '1');
    notice('Tips hidden. The guide (?) brings them back.', 'info');
    renderDock();
    paint();
    return;
  }
  if (cmd === 'arm') {
    const unit = state.units.find((item) => item.id === state.selectedUnitId);
    if (!unit) return;
    if (run(armCommand(unit.id), { stay: true })?.ok !== false) board.play({ kind: 'promote', x: unit.x, y: unit.y, duration: 900 });
    return;
  }
  if (cmd === 'plan-go') {
    planGo();
    return;
  }
  if (cmd === 'plan-show') {
    const plan = getWarPlan(state);
    showPlace(plan?.step?.kind === 'fight' ? plan.step : plan);
    return;
  }
  if (cmd === 'coach-go') {
    coachGo(button.dataset.step);
    return;
  }
  if (cmd === 'art-aim') {
    armedArt = armedArt ? null : { unitId: state.selectedUnitId };
    buildType = null;
    playAudioCue('select');
    renderDock();
    paint();
    return;
  }
  if (cmd === 'art-use' && button.dataset.danger === '1' && armedArt?.targetId !== button.dataset.targetId) {
    const target = state.units.find((item) => item.id === button.dataset.targetId);
    if (target) {
      armedArt = { unitId: state.selectedUnitId, targetId: target.id };
      hover = { x: target.x, y: target.y };
      board.ensureVisible(target.x, target.y);
      playAudioCue('warning');
      notice('The counterblow would fell this company. Press again to go ahead.', 'bad');
      renderDock();
      paint();
    }
    return;
  }
  if (cmd === 'art-use' || cmd === 'art-self') {
    run(warArtCommand(state.selectedUnitId, button.dataset.targetId || null));
    return;
  }
  if (cmd === 'army-march') {
    const lead = state.units.find((unit) => unit.id === state.selectedUnitId);
    if (lead?.order?.type === 'march') run(armyMarchCommand(lead.id, lead.order.x, lead.order.y));
    return;
  }
  if (cmd === 'sentry' || cmd === 'explore') giveOrder(cmd);
  else if (cmd === 'stand-down') giveOrder('none');
  else if (cmd === 'fortify') fortifySelected();
  else if (cmd === 'step-up') stepUp();
  else if (cmd === 'dawn') openDawn();
  else if (cmd === 'seat') takeSeat(button.dataset.unit);
  else if (cmd === 'coming') takeComing(button.dataset.building);
  else if (cmd === 'arm-build') {
    clearArmedStrike();
    buildType = button.dataset.building;
    state.selectedBuildingId = null;
    paint();
    renderChrome();
  } else if (cmd === 'cancel-build') {
    clearArmedStrike();
    buildType = null;
    paint();
    renderChrome();
  } else if (cmd === 'train') run(trainCommand(state.selectedBuildingId, button.dataset.unit));
  else if (cmd === 'upgrade') run(upgradeCommand(state.selectedBuildingId));
  else if (cmd === 'diplomacy') run(diplomacyCommand(button.dataset.faction, button.dataset.action));
  else if (cmd === 'promise') run(diplomacyPromiseCommand(button.dataset.faction, button.dataset.promise));
  else if (cmd === 'demand') run(promiseDemandCommand(button.dataset.faction, button.dataset.demand, button.dataset.choice));
  else if (cmd === 'order') run(fieldOrderCommand(button.dataset.faction, button.dataset.order));
  else if (cmd === 'edict') run(edictCommand(button.dataset.edict));
  else if (cmd === 'crisis') run(crisisCommand(button.dataset.event, button.dataset.choice));
}

function capturePointer(id) {
  try {
    canvas.setPointerCapture?.(id);
  } catch {
    // Synthetic or already-ended pointers cannot be captured.
  }
}

function pinchDistance(pointers) {
  const list = [...pointers.values()];
  if (list.length < 2) return 0;
  return Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
}

function onPointerDown(event) {
  if (event.pointerType === 'touch') {
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    capturePointer(event.pointerId);
    if (activePointers.size >= 2) {
      pinch = { distance: Math.max(1, pinchDistance(activePointers)), active: true };
      pointer = null;
      return;
    }
    if (pinch?.active) {
      pointer = null;
      return;
    }
  }
  const mapTile = board.minimapAt(event.clientX, event.clientY);
  if (mapTile) {
    pointer = { minimap: true, id: event.pointerId, moved: true };
    capturePointer(event.pointerId);
    board.focus(mapTile.x, mapTile.y);
    paint();
    return;
  }
  const tile = board.tileAtPoint(event.clientX, event.clientY);
  pointer = { x: event.clientX, y: event.clientY, tile, moved: false, id: event.pointerId };
  capturePointer(event.pointerId);
}

function clearArmedStrike() {
  armedArt = null;
  armedRoad = null;
  if (touchInspect) {
    hover = null;
    touchInspect = false;
  }
  if (!armedStrike) return;
  if (hover && hover.x === armedStrike.x && hover.y === armedStrike.y) hover = null;
  armedStrike = null;
}

function onPointerMove(event) {
  if (event.pointerType === 'touch' && activePointers.has(event.pointerId)) {
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch?.active) {
      if (activePointers.size >= 2) {
        const nextDist = pinchDistance(activePointers);
        const ratio = nextDist / Math.max(1, pinch.distance);
        if (Math.abs(ratio - 1) >= 0.04) {
          const delta = Math.max(-0.25, Math.min(0.25, (ratio - 1) * 0.85));
          if (board.zoomBy(delta)) {
            pinch.distance = Math.max(1, nextDist);
            paint();
          } else if ((delta > 0 && ratio > 1.15) || (delta < 0 && ratio < 0.85)) {
            pinch.distance = Math.max(1, nextDist);
          }
        }
      }
      return;
    }
  }
  if (pointer?.minimap && pointer.id === event.pointerId) {
    const mapTile = board.minimapAt(event.clientX, event.clientY);
    if (mapTile) {
      board.focus(mapTile.x, mapTile.y);
      paint();
    }
    return;
  }
  const tile = board.tileAtPoint(event.clientX, event.clientY);
  if (pointer && pointer.id === event.pointerId) {
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (Math.hypot(dx, dy) > 8) {
      pointer.moved = true;
      board.panByPixels(dx, dy);
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      paint();
    }
  }
  if (event.pointerType === 'touch') return;
  touchInspect = false;
  const same = hover?.x === tile?.x && hover?.y === tile?.y;
  hover = tile;
  if (!same) {
    paint();
    renderGlance();
  }
}

function onPointerUp(event) {
  if (event.pointerType === 'touch') {
    activePointers.delete(event.pointerId);
    if (pinch?.active) {
      if (activePointers.size === 0) pinch = null;
      else if (activePointers.size >= 2) pinch.distance = Math.max(1, pinchDistance(activePointers));
      pointer = null;
      return;
    }
  }
  if (pointer && pointer.id !== event.pointerId) return;
  if (pointer?.minimap) {
    pointer = null;
    return;
  }
  if (!pointer || pointer.moved) {
    pointer = null;
    return;
  }
  const tile = board.tileAtPoint(event.clientX, event.clientY);
  pointer = null;
  if (tile) actOnTile(tile, event.pointerType || 'mouse', event.shiftKey);
}

function onPointerCancel(event) {
  activePointers.delete(event.pointerId);
  if (activePointers.size === 0) pinch = null;
  else if (pinch?.active && activePointers.size >= 2) pinch.distance = Math.max(1, pinchDistance(activePointers));
  if (pointer?.id === event.pointerId || activePointers.size > 0) pointer = null;
}

function armOrAttack(selected, target, targetType, tile, pointerType) {
  if (pointerType === 'touch') {
    const same = armedStrike
      && armedStrike.unitId === selected.id
      && armedStrike.targetType === targetType
      && armedStrike.targetId === target.id;
    if (!same) {
      touchInspect = false;
      armedStrike = { unitId: selected.id, targetType, targetId: target.id, x: tile.x, y: tile.y };
      hover = { x: tile.x, y: tile.y };
      tab = 'field';
      playAudioCue('select');
      renderDock();
      paint();
      return;
    }
  }
  clearArmedStrike();
  run(attackCommand(selected.id, target.id, targetType));
}

function actOnTile(tile, pointerType = 'mouse', wholeArmy = false) {
  if (state.status !== 'playing') return;
  const selected = state.units.find((unit) => unit.id === state.selectedUnitId);
  if (buildType && selected?.type === 'engineer') {
    clearArmedStrike();
    const result = run(buildCommand(selected.id, buildType, tile.x, tile.y));
    if (result?.ok !== false) buildType = null;
    return;
  }
  const visibleUnit = isVisible(state, tile.x, tile.y) ? unitAt(state, tile.x, tile.y) : null;
  const visibleBuilding = isVisible(state, tile.x, tile.y)
    ? state.buildings.find((building) => building.x === tile.x && building.y === tile.y && building.type !== 'road')
    : null;
  if (armedArt && selected?.id === armedArt.unitId) {
    const aimed = visibleUnit && forecastWarArt(state, selected.id, visibleUnit.id).ok;
    if (aimed && pointerType === 'touch' && armedArt.targetId !== visibleUnit.id) {
      armedArt = { ...armedArt, targetId: visibleUnit.id };
      hover = { x: tile.x, y: tile.y };
      playAudioCue('select');
      renderDock();
      paint();
      notice(`${visibleUnit.name}: ${artSummary(forecastWarArt(state, selected.id, visibleUnit.id), selected)}. Tap again to confirm.`, 'info');
      return;
    }
    clearArmedStrike();
    if (aimed) run(warArtCommand(selected.id, visibleUnit.id));
    else {
      renderDock();
      paint();
    }
    return;
  }
  if (selected && !selected.hasActed && visibleUnit && visibleUnit.faction !== 'olundar' && isEnemyTile(selected, visibleUnit)) {
    armOrAttack(selected, visibleUnit, 'unit', tile, pointerType);
    return;
  }
  if (selected && !selected.hasActed && visibleBuilding && visibleBuilding.faction !== 'olundar' && isEnemyTile(selected, visibleBuilding)) {
    armOrAttack(selected, visibleBuilding, 'building', tile, pointerType);
    return;
  }
  const hadVisual = Boolean(armedStrike || touchInspect);
  const roadTapped = armedRoad?.x === tile.x && armedRoad?.y === tile.y;
  clearArmedStrike();
  if (visibleUnit?.faction === 'olundar') {
    state.selectedUnitId = visibleUnit.id;
    state.selectedBuildingId = null;
    tab = 'field';
    buildType = null;
    playAudioCue('select');
    board.ensureVisible(visibleUnit.x, visibleUnit.y);
    renderChrome();
    paint();
    return;
  }
  if (visibleBuilding?.faction === 'olundar') {
    state.selectedBuildingId = visibleBuilding.id;
    state.selectedUnitId = null;
    tab = 'field';
    buildType = null;
    playAudioCue('select');
    board.ensureVisible(visibleBuilding.x, visibleBuilding.y);
    renderChrome();
    paint();
    return;
  }
  if (selected && canStillMove(selected) && board.movementField().has(`${tile.x},${tile.y}`)) {
    run(moveCommand(selected.id, tile.x, tile.y));
    return;
  }
  if (selected?.faction === 'olundar' && canStillMove(selected) && farMarchTile(state, selected, board.movementField(), tile) && planMarch(state, selected, tile.x, tile.y)) {
    if (pointerType === 'touch' && !roadTapped) {
      armedRoad = { x: tile.x, y: tile.y };
      hover = { x: tile.x, y: tile.y };
      touchInspect = true;
      tab = 'field';
      playAudioCue('select');
      renderDock();
      paint();
      return;
    }
    run(wholeArmy ? armyMarchCommand(selected.id, tile.x, tile.y) : standingOrderCommand(selected.id, { type: 'march', x: tile.x, y: tile.y }));
    return;
  }
  const revealedBuilding = isRevealed(state, tile.x, tile.y)
    ? state.buildings.find((building) => building.x === tile.x && building.y === tile.y && building.type !== 'road')
    : null;
  if (!visibleUnit && revealedBuilding) {
    state.selectedBuildingId = revealedBuilding.id;
    state.selectedUnitId = null;
    hover = { x: tile.x, y: tile.y };
    touchInspect = pointerType === 'touch';
    tab = 'field';
    buildType = null;
    playAudioCue('select');
    board.ensureVisible(revealedBuilding.x, revealedBuilding.y);
    renderChrome();
    paint();
    if (selected && !selected.hasActed && isEnemy(state, 'olundar', revealedBuilding.faction)) {
      notice('Out of reach — inspecting target.', 'info');
    }
    return;
  }
  if (visibleUnit || visibleBuilding) {
    hover = { x: tile.x, y: tile.y };
    touchInspect = pointerType === 'touch';
    tab = 'field';
    renderDock();
    paint();
    if (selected && !selected.hasActed && ((visibleUnit && isEnemy(state, 'olundar', visibleUnit.faction)) || (visibleBuilding && isEnemy(state, 'olundar', visibleBuilding.faction)))) {
      notice('Out of reach — inspecting target.', 'info');
    }
    return;
  }
  if (isRevealed(state, tile.x, tile.y)) {
    state.selectedUnitId = null;
    state.selectedBuildingId = null;
    renderChrome();
    paint();
    return;
  }
  if (hadVisual) {
    paint();
    renderGlance();
  }
}

function isEnemyTile(attacker, target) {
  if (!isEnemy(state, attacker.faction, target.faction)) return false;
  const def = UNIT_TYPES[attacker.type];
  const distance = Math.abs(attacker.x - target.x) + Math.abs(attacker.y - target.y);
  return distance > 0 && distance <= def.range;
}

function run(command, options = {}) {
  clearArmedStrike();
  const stayId = options.stay ? state.selectedUnitId : null;
  const stayBuilding = options.stay ? state.selectedBuildingId : null;
  const marching = command.type === 'standingOrder' || command.type === 'armyMarch' || command.type === 'followPlan';
  const scouted = command.type === 'move' || marching ? scoutMemory(state) : null;
  const cue = motionCue(command);
  const stood = marching ? standingPlaces() : null;
  const drafts = state.laurels?.pending?.length || 0;
  const result = executePlayerCommand(state, command);
  endArmed = false;
  const opened = scouted && result?.ok !== false ? openedGround(state, scouted.ground) : [];
  const sighted = scouted && result?.ok !== false ? sightedHosts(state, scouted.hosts) : [];
  let text = result?.reason || (result?.ok === false ? 'That order failed.' : 'Done.');
  if (opened.length || sighted.length || result?.ruinWhisper) {
    const extra = [];
    if (opened.length) extra.push(`${countTiles(opened.length)} revealed`);
    if (sighted.length) extra.push(`${sighted.map((unit) => unit.name).join(', ')} sighted`);
    if (result?.ruinWhisper) extra.push(result.ruinWhisper.echo ? 'a ruin whispers' : 'ruins surveyed');
    text = `${text} ${extra.join('. ')}.`;
  }
  if (result?.ok !== false && (command.type === 'attack' || (command.type === 'warArt' && result?.damage)) && result?.targetName) {
    const extra = [result.art && !result.targetDestroyed
      ? `${result.attackerName}: ${result.reason.replace(/\.$/, '')}. ${result.damage} damage, ${result.targetHpAfter} left`
      : result.portalReforms
      ? `${result.attackerName} strikes ${result.targetName}, but it reforms`
      : result.targetDestroyed
        ? `${result.attackerName} destroys ${result.targetName}`
        : `${result.attackerName} hits ${result.targetName} for ${result.damage}, ${result.targetHpAfter} left`];
    if (result.counterDamage > 0) extra.push(result.attackerDestroyed ? `The counterblow kills ${result.attackerName}` : `Takes ${result.counterDamage} back`);
    if (result.spoils) extra.push(`Spoils: ${formatCost(result.spoils)}`);
    if (result.promotion) extra.push(`${result.promotion.name} earns ${result.promotion.rank} rank`);
    text = `${extra.join('. ')}.`;
  }
  let nextUnit = null;
  if (result?.ok === false) {
    playAudioCue('error');
  } else {
    if (opened.length) board.play({ kind: 'dawn', tiles: opened, duration: 760 });
    if (sighted.length) board.play({ kind: 'sight', tiles: sighted.map((unit) => ({ x: unit.x, y: unit.y })), duration: 880 });
    if (stood) playFriendlyMarch(stood);
    if (command.type !== 'attack') playAudioCue(audioCueForCommand(command.type, result));
    playCue(cue, result);
    if (result?.ruinWhisper) playAudioCue('whisper');
    else if (opened.length >= 6) playAudioCue('discovery');
    if (state.status === 'won' || (result?.targetDestroyed && cue?.defender?.type === 'lichBoss')) playAudioCue('triumph');
    if (command.type === 'build' && result.building) {
      state.selectedUnitId = null;
      state.selectedBuildingId = result.building.id;
      buildType = null;
    } else if (!options.stay && !sighted.length && (marching || !opened.length)) nextUnit = handOffSpentUnit();
  }
  if (options.stay && result?.ok !== false && (stayId || options.quietStay)) {
    state.selectedUnitId = stayId;
    state.selectedBuildingId = stayBuilding;
    const held = state.buildings.find((building) => building.id === stayBuilding);
    if (held && !options.quietStay) text = `${text} Stands beside ${held.name}.`;
  }
  if (result?.rout) text = `${text} A rout! ${result.attackerName || 'The company'} may march and strike again.`;
  if (nextUnit) text = `${text} ${nextUnit.name} is next.`;
  if (command.type === 'move' && result?.strikeReady) text = `${text} A foe is in reach: strike now, or fortify.`;
  if (result?.ok !== false) resumePrompt = null;
  notice(text, result?.ok === false || result?.outcome?.tone === 'danger' ? 'bad' : 'good');
  const focus = state.units.find((unit) => unit.id === state.selectedUnitId) || state.buildings.find((building) => building.id === state.selectedBuildingId);
  if (focus) board.ensureVisible(focus.x, focus.y);
  if (state.status !== 'playing') tab = 'field';
  if (state.status !== 'playing') clearAutosave(isTrialGame(state));
  paint();
  renderChrome();
  if ((state.laurels?.pending?.length || 0) > drafts) offerLaurelSoon();
  return result;
}

function scoutMemory(state) {
  const ground = new Set();
  for (let y = 0; y < MAP_HEIGHT; y += 1) {
    for (let x = 0; x < MAP_WIDTH; x += 1) {
      if (isRevealed(state, x, y)) ground.add(`${x},${y}`);
    }
  }
  const hosts = new Set();
  for (const unit of state.units) {
    if (isEnemy(state, 'olundar', unit.faction) && isVisible(state, unit.x, unit.y)) hosts.add(unit.id);
  }
  return { ground, hosts };
}

function openedGround(state, before) {
  const tiles = [];
  for (let y = 0; y < MAP_HEIGHT; y += 1) {
    for (let x = 0; x < MAP_WIDTH; x += 1) {
      if (!isRevealed(state, x, y) || before.has(`${x},${y}`)) continue;
      tiles.push({ x, y });
    }
  }
  return tiles;
}

function sightedHosts(state, before) {
  return state.units.filter((unit) => isEnemy(state, 'olundar', unit.faction) && isVisible(state, unit.x, unit.y) && !before.has(unit.id));
}

function motionCue(command) {
  const unit = state.units.find((item) => item.id === command.payload?.unitId);
  if (command.type === 'move' && unit) {
    const path = traceMovePath(board.movementField(), unit, command.payload.x, command.payload.y);
    const route = path.length > 1 ? path : [{ x: unit.x, y: unit.y }, { x: command.payload.x, y: command.payload.y }];
    return { kind: 'walk', unitId: unit.id, path: route, duration: Math.min(980, 220 + route.length * 110) };
  }
  if (command.type === 'attack' && unit) {
    const target = command.payload.targetType === 'building'
      ? state.buildings.find((item) => item.id === command.payload.targetId)
      : state.units.find((item) => item.id === command.payload.targetId);
    if (!target) return null;
    return {
      kind: 'strike',
      unitId: unit.id,
      fx: unit.x,
      fy: unit.y,
      tx: target.x,
      ty: target.y,
      attacker: { type: unit.type },
      defender: { type: target.type, faction: target.faction, captain: Boolean(target.captain), name: target.name },
      duration: 460
    };
  }
  if (command.type === 'warArt' && unit) {
    const foe = state.units.find((item) => item.id === command.payload.targetId);
    if (!foe) return { kind: 'brace', unitId: unit.id, duration: 480 };
    return {
      kind: 'art',
      unitId: unit.id,
      foeId: foe.id,
      fx: unit.x,
      fy: unit.y,
      tx: foe.x,
      ty: foe.y,
      attacker: { type: unit.type },
      defender: { type: foe.type, faction: foe.faction, captain: Boolean(foe.captain), name: foe.name }
    };
  }
  if (command.type === 'fortify' && unit) return { kind: 'brace', unitId: unit.id, duration: 480 };
  if (command.type === 'build') return { kind: 'stake', x: command.payload.x, y: command.payload.y, duration: 640 };
  return null;
}

// War arts reuse the strike's show, then add what makes each one its own.
function playArt(cue, result) {
  if (!result?.damage) {
    board.play({ kind: 'mark', x: cue.tx, y: cue.ty, duration: 900 });
    board.play({ kind: 'damage', x: cue.tx, y: cue.ty, text: 'marked', tone: 'rank', size: 0.24, duration: 1100 });
    return;
  }
  const { wheel, push, splash = [] } = result;
  if (wheel) {
    // One ride: out toward the foe, then home to where the turn began.
    const lunge = { x: cue.fx + (cue.tx - cue.fx) * 0.4, y: cue.fy + (cue.ty - cue.fy) * 0.4 };
    const home = marchPath({ x: cue.fx, y: cue.fy }, wheel);
    board.play({ kind: 'walk', unitId: cue.unitId, path: [{ x: cue.fx, y: cue.fy }, lunge, ...home], duration: 420 + home.length * 90 });
  }
  if (push && !result.targetDestroyed) {
    board.play({ kind: 'walk', unitId: cue.foeId, path: [{ x: cue.tx, y: cue.ty }, push], duration: 340 });
  }
  const ranged = Math.abs(cue.fx - cue.tx) + Math.abs(cue.fy - cue.ty) > 1;
  for (const hit of splash) {
    const delay = ranged ? 380 : 120;
    board.play({ kind: 'impact', x: hit.x, y: hit.y, duration: 480, delay });
    board.play({ kind: 'damage', x: hit.x, y: hit.y, text: `−${hit.damage}`, duration: 900, delay });
    if (hit.lethal) board.play({ kind: 'fall', type: hit.type, faction: hit.faction, x: hit.x, y: hit.y, duration: 640, delay, ghost: true });
  }
  playCue({ ...cue, kind: 'strike', duration: 460, still: Boolean(wheel) }, result);
  if (result.pins && !result.targetDestroyed) {
    board.play({ kind: 'damage', x: cue.tx, y: cue.ty, text: 'pinned', tone: 'rank', size: 0.22, lift: 0.05, duration: 1300, delay: 520 });
  }
}

function standingPlaces() {
  return state.units.filter((unit) => unit.faction === 'olundar').map((unit) => ({ id: unit.id, x: unit.x, y: unit.y }));
}

// The road a company really walked, traced through its own reach from where it stood.
function legPath(from, unit) {
  const ghost = { ...unit, x: from.x, y: from.y, moved: false, hasActed: false };
  const path = traceMovePath(movementField(state, ghost), ghost, unit.x, unit.y);
  return path.length > 1 ? path : marchPath(from, unit);
}

function playFriendlyMarch(before) {
  for (const from of before) {
    const unit = state.units.find((item) => item.id === from.id);
    if (!unit || (unit.x === from.x && unit.y === from.y)) continue;
    const path = legPath(from, unit);
    board.play({ kind: 'walk', unitId: unit.id, path, duration: Math.min(980, 220 + path.length * 110) });
  }
}

function playCue(cue, result) {
  if (!cue) return;
  if (cue.kind === 'art') {
    playArt(cue, result);
    return;
  }
  if (cue.kind === 'strike') {
    const ranged = Math.abs(cue.fx - cue.tx) + Math.abs(cue.fy - cue.ty) > 1;
    const land = ranged ? 300 : 0;
    if (!cue.still) board.play(cue);
    if (ranged) board.play({ kind: 'volley', fromX: cue.fx, fromY: cue.fy, x: cue.tx, y: cue.ty, faction: 'olundar', duration: 320 });
    board.play({ kind: 'impact', x: cue.tx, y: cue.ty, duration: 540, delay: land });
    playAudioCue('attack');
    if (Number.isFinite(result?.damage)) {
      board.play({ kind: 'damage', x: cue.tx, y: cue.ty, text: `−${result.damage}`, duration: 900, delay: land });
    }
    if (result?.targetDestroyed && cue.defender?.type && result.type === 'building') {
      board.play({ kind: 'collapse', type: cue.defender.type, faction: cue.defender.faction, x: cue.tx, y: cue.ty, duration: 900, delay: land });
      setTimeout(() => board.shake(2), land);
    } else if (result?.targetDestroyed && cue.defender?.type) {
      board.play({ kind: 'fall', type: cue.defender.type, faction: cue.defender.faction, x: cue.tx, y: cue.ty, duration: 720, delay: land, ghost: Boolean(land) });
      setTimeout(() => board.shake(cue.defender.type === 'lichBoss' ? 2 : 1), land);
    }
    if (result?.targetDestroyed && cue.defender?.type === 'lichBoss') {
      board.play({ kind: 'banner', title: 'Vorgath falls', subtitle: 'The Bone Portal can now be broken', tone: 'good', duration: 2600, delay: land + 300 });
    }
    if (result?.targetDestroyed && cue.defender?.captain) {
      board.play({ kind: 'banner', title: `${cue.defender.name} falls`, subtitle: 'The march loses its captain', tone: 'good', duration: 1900, delay: land + 200 });
    }
    if (result?.counterDamage > 0) {
      board.play({ kind: 'impact', x: cue.fx, y: cue.fy, duration: 480, delay: 360 });
      board.play({ kind: 'damage', x: cue.fx, y: cue.fy, text: `−${result.counterDamage}`, tone: 'hurt', duration: 900, delay: 360 });
      if (result.attackerDestroyed && cue.attacker) {
        board.play({ kind: 'fall', type: cue.attacker.type, faction: 'olundar', x: cue.fx, y: cue.fy, duration: 620, delay: 360, ghost: true });
      }
    }
    playRewards(result, cue.tx, cue.ty, cue.fx, cue.fy, land);
    return;
  }
  board.play(cue);
}

function playRewards(result, tx, ty, fx, fy, delay = 0) {
  if (result?.rout && !result.attackerDestroyed) {
    board.play({ kind: 'promote', x: fx, y: fy, duration: 900, delay: delay + 260 });
    board.play({ kind: 'damage', x: fx, y: fy, text: 'Rout! Strike again', tone: 'rank', size: 0.26, lift: 0.3, duration: 1500, delay: delay + 260 });
  }
  if (result?.spoils) {
    board.play({ kind: 'damage', x: tx, y: ty, text: `+${formatCost(result.spoils)}`, tone: 'spoils', size: 0.22, lift: 0.1, duration: 1500, delay: delay + 280 });
    setTimeout(() => playAudioCue('discovery'), delay + 280);
  }
  if (result?.promotion) {
    const { x, y } = result.attackerDestroyed ? { x: tx, y: ty } : { x: fx, y: fy };
    board.play({ kind: 'promote', x, y, duration: 900, delay: delay + 420 });
    board.play({ kind: 'damage', x, y, text: `${result.promotion.rank}!`, tone: 'rank', size: 0.26, lift: 0.05, duration: 1600, delay: delay + 420 });
    setTimeout(() => playAudioCue('glory'), delay + 420);
  }
}

function handOffSpentUnit() {
  const current = state.units.find((unit) => unit.id === state.selectedUnitId);
  if (!current?.hasActed && !current?.order) return null;
  const next = nextReadyOlundarUnit(state, current.id);
  if (!next) return null;
  state.selectedUnitId = next.id;
  state.selectedBuildingId = null;
  board.ensureVisible(next.x, next.y);
  board.play({ kind: 'beckon', unitId: next.id, duration: 560 });
  return next;
}

function marchPath(from, to) {
  const path = [{ x: from.x, y: from.y }];
  let x = from.x;
  let y = from.y;
  while (x !== to.x) {
    x += Math.sign(to.x - x);
    path.push({ x, y });
  }
  while (y !== to.y) {
    y += Math.sign(to.y - y);
    path.push({ x, y });
  }
  return path;
}

function playEnemyMarch(before, events = []) {
  const moves = [];
  let walkEnd = 0;
  for (const unit of state.units) {
    const prev = before.find((item) => item.id === unit.id);
    if (!prev || (prev.x === unit.x && prev.y === unit.y)) continue;
    const ours = unit.faction === 'olundar';
    const path = ours ? legPath(prev, unit) : marchPath(prev, unit);
    // What the fog hides stays hidden: no walk, no route, and no count of it.
    if (!ours && !path.some((spot) => isVisible(state, spot.x, spot.y))) continue;
    const duration = Math.min(1100, 200 + path.length * 80);
    board.play({ kind: 'walk', unitId: unit.id, path, duration });
    if (isVisible(state, unit.x, unit.y) || isVisible(state, prev.x, prev.y)) walkEnd = Math.max(walkEnd, duration);
    if (!ours) moves.push({ x: prev.x, y: prev.y, nx: unit.x, ny: unit.y });
  }
  const deaths = playEnemyStrikes(events, walkEnd);
  for (const prev of before) {
    if (state.units.some((unit) => unit.id === prev.id)) continue;
    // Fall where the blow landed: the unit may have moved before it was struck.
    const death = deaths.get(prev.id);
    const delay = death?.at || 0;
    if (prev.faction !== 'olundar' && !isVisible(state, death?.x ?? prev.x, death?.y ?? prev.y)) continue;
    board.play({ kind: 'fall', type: prev.type, faction: prev.faction, x: death?.x ?? prev.x, y: death?.y ?? prev.y, duration: 680, delay, ghost: delay > 0 });
  }
  return visibleMarchAnchor(state, moves);
}

// Replay the strikes of the night one after another, so every wound on the line
// has a visible cause: lunge or arrow, impact, number, and the counterblow.
function playEnemyStrikes(events, start) {
  const deaths = new Map();
  const shown = events.filter((event) => event.kind === 'strike' && (event.watch || event.attackerFaction !== 'olundar')
    && (event.targetFaction === 'olundar' || isVisible(state, event.to.x, event.to.y) || isVisible(state, event.from.x, event.from.y)));
  const step = shown.length > 10 ? 150 : 260;
  let at = start + 120;
  let cues = 0;
  for (const event of events) {
    if (event.kind === 'promotion' && event.faction === 'olundar') {
      board.play({ kind: 'promote', x: event.x, y: event.y, duration: 900, delay: at });
      board.play({ kind: 'damage', x: event.x, y: event.y, text: `${event.rank}!`, tone: 'rank', size: 0.26, lift: 0.05, duration: 1600, delay: at });
      continue;
    }
    if (event.kind === 'raid') {
      board.play({ kind: 'mark', x: event.x, y: event.y, duration: 900 });
      continue;
    }
    if (!shown.includes(event)) continue;
    const ranged = event.watch || Math.abs(event.from.x - event.to.x) + Math.abs(event.from.y - event.to.y) > 1;
    const land = at + (ranged ? 260 : 120);
    const mover = state.units.find((unit) => unit.id === event.attackerId);
    if (mover || event.counterLethal) board.play({ kind: 'strike', unitId: event.attackerId, tx: event.to.x, ty: event.to.y, duration: 360, delay: at });
    if (ranged) board.play({ kind: 'volley', fromX: event.from.x, fromY: event.from.y, x: event.to.x, y: event.to.y, faction: event.attackerFaction, duration: 300, delay: at });
    board.play({ kind: 'impact', x: event.to.x, y: event.to.y, duration: 480, delay: land });
    board.play({ kind: 'damage', x: event.to.x, y: event.to.y, text: `−${event.damage}`, tone: event.targetFaction === 'olundar' ? 'hurt' : 'hit', duration: 900, delay: land });
    if (event.lethal && event.targetKind === 'unit') deaths.set(event.targetId, { at: land, ...event.to });
    if (event.lethal && event.targetFaction === 'olundar') setTimeout(() => board.shake(1), land);
    if (event.counter > 0) {
      board.play({ kind: 'impact', x: event.from.x, y: event.from.y, duration: 420, delay: land + 160 });
      board.play({ kind: 'damage', x: event.from.x, y: event.from.y, text: `−${event.counter}`, tone: event.attackerFaction === 'olundar' ? 'hurt' : 'hit', duration: 900, delay: land + 160 });
      if (event.counterLethal) deaths.set(event.attackerId, { at: land + 160, ...event.from });
    }
    if (cues < 6) {
      cues += 1;
      setTimeout(() => playAudioCue('attack'), land);
    }
    at += step;
  }
  return deaths;
}

function playCollapses(standing, events) {
  for (const prev of standing) {
    if (state.buildings.some((building) => building.id === prev.id)) continue;
    if (prev.type === 'road' || !isRevealed(state, prev.x, prev.y)) continue;
    const blow = events.find((event) => event.kind === 'strike' && event.targetId === prev.id && event.lethal);
    const delay = blow ? 900 : 300;
    board.play({ kind: 'collapse', type: prev.type, faction: prev.faction, x: prev.x, y: prev.y, duration: 900, delay });
    if (prev.faction === 'olundar') setTimeout(() => board.shake(2), delay);
  }
}

// A short banner names the turn and the one thing that mattered most in the night.
function turnBanner(events) {
  if (state.status !== 'playing') {
    const won = state.status === 'won';
    board.play({ kind: 'banner', title: won ? 'Victory' : 'Olundar Prime falls', subtitle: won ? 'The Bone Portal is broken' : 'The living age ends', tone: won ? 'good' : 'danger', duration: 3200 });
    return;
  }
  const march = events.find((event) => event.kind === 'march');
  const surge = events.find((event) => event.kind === 'surge');
  const raid = events.find((event) => event.kind === 'raid');
  const captain = events.find((event) => event.kind === 'captain');
  const lost = events.filter((event) => event.kind === 'strike' && event.targetFaction === 'olundar' && event.targetKind === 'unit' && event.lethal).length;
  let subtitle = '';
  let tone = 'info';
  const broken = events.find((event) => event.kind === 'broken');
  const gates = events.find((event) => event.kind === 'gates');
  if (gates) {
    subtitle = `The gates hold at ${gates.hp} HP. They will not hold twice`;
    tone = 'danger';
  } else if (broken) {
    subtitle = broken.count ? `The Last March: ${broken.count} dead turn on Olundar Prime` : 'The Last March begins. Break the Portal';
    tone = 'danger';
  } else if (captain) {
    subtitle = `${captain.name} falls. A laurel is won`;
    tone = 'good';
  } else if (state.turn === getDeadwalkerCampaign(state).dusk && !state.flags.bossSlain) {
    subtitle = 'The Long Night begins. Every march will be stronger than the last';
    tone = 'danger';
  } else if (surge) {
    subtitle = `The march surges: ${surge.count} dead strike together`;
    tone = 'danger';
  } else if (march) {
    subtitle = state.deadwalker?.lastMarch
      ? `The Portal pours out ${march.count} more dead`
      : march.captain
      ? `${march.captain} leads ${march.count} dead against ${march.targetName || 'the capital'}`
      : `The Hollow Crown sends ${march.count} dead against ${march.targetName || 'the capital'}`;
    tone = 'danger';
  } else if (raid) {
    subtitle = 'Barrow-dead claw free';
    tone = 'danger';
  } else if (lost) {
    subtitle = `${lost} ${lost === 1 ? 'company falls' : 'companies fall'} in the night`;
    tone = 'danger';
  } else if (events.some((event) => event.kind === 'promotion' && event.faction === 'olundar')) {
    subtitle = 'Veterans rise from the line';
    tone = 'good';
  }
  board.play({ kind: 'banner', title: `Turn ${state.turn}`, subtitle, tone, duration: subtitle ? 1900 : 1250 });
}

function nightReport(events) {
  let wounds = 0;
  let lost = 0;
  let felled = 0;
  for (const event of events) {
    if (event.kind !== 'strike') continue;
    if (event.targetFaction === 'olundar' && event.targetKind === 'unit') {
      wounds += event.damage;
      if (event.lethal) lost += 1;
    }
    if (event.attackerFaction === 'olundar' && event.counterLethal) lost += 1;
    if (event.targetFaction === 'olundar' && event.counterLethal) felled += 1;
  }
  const parts = [];
  if (wounds) parts.push(`the line takes ${wounds} ${wounds === 1 ? 'wound' : 'wounds'}${lost ? `, ${lost} fall` : ''}`);
  if (felled) parts.push(`counterblows fell ${felled}`);
  return parts.join(', ');
}

function playArrivals(before, halls = []) {
  const arrived = state.units.filter((unit) => !before.some((item) => item.id === unit.id));
  const walks = musterWalks(arrived, halls);
  for (const unit of arrived) {
    const hall = walks.get(unit.id);
    if (!hall) {
      board.play({ kind: 'arrive', unitId: unit.id, duration: 700 });
      continue;
    }
    const path = marchPath(hall, unit);
    const duration = Math.min(860, 240 + path.length * 160);
    board.play({ kind: 'walk', unitId: unit.id, path, duration });
    board.play({ kind: 'arrive', unitId: unit.id, duration });
  }
  return arrived;
}

function musterWalks(units, halls) {
  const pairs = [];
  for (const unit of units) {
    halls.forEach((hall, index) => {
      if (hall.type !== unit.type || hall.faction !== unit.faction) return;
      const dist = Math.abs(hall.x - unit.x) + Math.abs(hall.y - unit.y);
      if (dist > 0 && dist <= 5) pairs.push({ id: unit.id, index, dist });
    });
  }
  pairs.sort((a, b) => a.dist - b.dist || a.index - b.index);
  const usedUnits = new Set();
  const usedHalls = new Set();
  const walks = new Map();
  for (const pair of pairs) {
    if (usedUnits.has(pair.id) || usedHalls.has(pair.index)) continue;
    usedUnits.add(pair.id);
    usedHalls.add(pair.index);
    walks.set(pair.id, halls[pair.index]);
  }
  return walks;
}

// "Field Engineer (Scarred)" is still the Engineer on a seat label.
function shortName(unit) {
  return String(unit.name || '').replace(/\s*\([^)]*\)\s*$/, '').split(' ').slice(-1)[0];
}

function arrivalLine(units) {
  const ours = units.filter((unit) => unit.faction === 'olundar');
  const theirs = units.filter((unit) => unit.faction !== 'olundar' && isVisible(state, unit.x, unit.y));
  const parts = [];
  if (ours.length) parts.push(`${ours.map((unit) => unit.name).join(', ')} ${ours.length === 1 ? 'musters' : 'muster'}`);
  if (theirs.length) parts.push(`${theirs.map((unit) => unit.name).join(', ')} ${theirs.length === 1 ? 'takes' : 'take'} the field`);
  return parts.join('. ');
}

function requestEndTurn() {
  if (state.status !== 'playing' || !modal.hidden) return;
  clearArmedStrike();
  const warnings = getEndTurnWarnings(state);
  if (warnings.length && !endArmed) {
    endArmed = true;
    playAudioCue('warning');
    notice(owingPhrase() || warnings[0], 'info');
    renderChrome();
    paint();
    return;
  }
  const before = state.units.map((unit) => ({ id: unit.id, x: unit.x, y: unit.y, type: unit.type, faction: unit.faction }));
  const standing = state.buildings.map((building) => ({ id: building.id, x: building.x, y: building.y, type: building.type, faction: building.faction }));
  const beforeStores = resourceSnapshot();
  const rising = state.buildings.filter((building) => building.faction === 'olundar' && building.turnsLeft > 0).map((building) => building.id);
  const halls = state.buildings
    .filter((building) => building.turnsLeft <= 0 && building.queue?.[0]?.turnsLeft === 1)
    .map((building) => ({ x: building.x, y: building.y, type: building.queue[0].unitType, faction: building.faction }));
  const drafts = state.laurels?.pending?.length || 0;
  const halts = endTurnWithOrders(state);
  const events = Array.isArray(state.turnEvents) ? state.turnEvents.slice() : [];
  const watch = playEnemyMarch(before, events);
  playCollapses(standing, events);
  turnBanner(events);
  const arrived = playArrivals(before, halls);
  const mustered = arrived.filter((unit) => unit.faction === 'olundar');
  freshCompany = new Set(mustered.map((unit) => unit.id));
  if (mustered.length && !watch) {
    state.selectedUnitId = mustered[0].id;
    state.selectedBuildingId = null;
  }
  for (const id of rising) {
    const building = state.buildings.find((item) => item.id === id);
    if (building && building.turnsLeft === 0) board.play({ kind: 'rise', x: building.x, y: building.y, duration: 520 });
  }
  endArmed = false;
  buildType = null;
  getCommandHistory().clear();
  const marched = state.units.filter((unit) => {
    const prev = before.find((item) => item.id === unit.id);
    return unit.faction !== 'olundar' && prev && (prev.x !== unit.x || prev.y !== unit.y) && (isVisible(state, unit.x, unit.y) || isVisible(state, prev.x, prev.y));
  }).length;
  const harvest = harvestLine(beforeStores);
  const arrival = arrivalLine(arrived);
  const works = worksLine(rising);
  const advance = marched ? `Turn ${state.turn}. ${marched} ${marched === 1 ? 'host advances' : 'hosts advance'}.` : `Turn ${state.turn}.`;
  const bits = [advance, ...halts.slice(0, 2).map((item) => item.text)];
  const night = nightReport(events);
  if (night) bits.push(`${night.replace(/^./, (c) => c.toUpperCase())}.`);
  if (events.some((event) => event.kind === 'raid')) bits.push('Barrow-dead rise.');
  if (harvest.text) bits.push(`Harvest ${harvest.text}.`);
  if (works) bits.push(`${works}.`);
  if (arrival) bits.push(`${arrival}.`);
  notice(bits.join(' '), 'good');
  ledgerPulse = new Set(harvest.pulsed);
  if (state.status === 'won') playAudioCue('triumph');
  else if (state.status === 'lost' || events.some((event) => ['raid', 'march', 'surge', 'gates', 'broken'].includes(event.kind))) playAudioCue('warning');
  else playAudioCue('turn');
  // A company that dropped its standing order needs the player more than anything else.
  const halted = halts.map((item) => state.units.find((unit) => unit.id === item.unitId)).find(Boolean);
  if (halted) {
    state.selectedUnitId = halted.id;
    state.selectedBuildingId = null;
  }
  if (watch) board.ensureVisible(watch.x, watch.y);
  else if (halted) board.ensureVisible(halted.x, halted.y);
  else if (arrived.some((unit) => unit.faction === 'olundar')) {
    const muster = arrived.find((unit) => unit.faction === 'olundar');
    board.ensureVisible(muster.x, muster.y);
  } else {
    const held = state.buildings.find((building) => building.id === state.selectedBuildingId);
    if (held) board.ensureVisible(held.x, held.y);
    else if (!state.selectedUnitId) {
      const city = state.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
      if (city) board.glideTo(city.x, city.y);
    }
  }
  resumePrompt = null;
  if (state.status !== 'playing') {
    tab = 'field';
    clearAutosave(isTrialGame(state));
  } else {
    writeAutosave(state);
  }
  renderChrome();
  ledgerPulse = new Set();
  freshCompany = new Set();
  paint();
  if ((state.laurels?.pending?.length || 0) > drafts) offerLaurelSoon(1900);
}

function worksLine(ids) {
  const parts = [];
  for (const id of ids) {
    const building = state.buildings.find((item) => item.id === id);
    if (!building) continue;
    if (building.turnsLeft > 0) parts.push(`${building.name} rises in ${building.turnsLeft}`);
    else {
      const paid = holdingLine(state, building);
      parts.push(paid ? `${building.name} stands, ${paid}` : `${building.name} stands`);
    }
  }
  return parts.join('. ');
}

function resourceSnapshot() {
  const resources = state.factions.olundar.resources;
  const snap = { people: state.factions.olundar.population };
  for (const key of ['food', 'wood', 'stone', 'iron', 'gold', 'influence', 'morale']) snap[key] = resources[key] || 0;
  return snap;
}

function harvestLine(before) {
  const resources = state.factions.olundar.resources;
  const parts = [];
  const pulsed = [];
  for (const key of ['food', 'wood', 'stone', 'iron', 'gold', 'influence', 'morale']) {
    const delta = (resources[key] || 0) - (before[key] || 0);
    if (!delta) continue;
    parts.push(`${key} ${delta > 0 ? '+' : '−'}${Math.abs(delta)}`);
    pulsed.push(key);
  }
  const people = state.factions.olundar.population - before.people;
  if (people) {
    parts.push(`people ${people > 0 ? '+' : '−'}${Math.abs(people)}`);
    pulsed.push('people');
  }
  return { text: parts.join(', '), pulsed };
}

function selectNext() {
  clearArmedStrike();
  const ready = getReadyOlundarUnits(state);
  if (!ready.length) {
    notice('No ready units.', 'info');
    return;
  }
  const index = ready.findIndex((unit) => unit.id === state.selectedUnitId);
  const next = ready[(index + 1) % ready.length];
  state.selectedUnitId = next.id;
  state.selectedBuildingId = null;
  tab = 'field';
  board.ensureVisible(next.x, next.y);
  board.play({ kind: 'beckon', unitId: next.id, duration: 460 });
  renderChrome();
  paint();
}

function takeSeat(unitId) {
  clearArmedStrike();
  const unit = state.units.find((item) => item.id === unitId && item.faction === 'olundar');
  if (!unit) return;
  const held = state.buildings.find((building) => building.id === state.selectedBuildingId);
  const keeps = Boolean(approachFor(state, unit, held));
  state.selectedUnitId = unit.id;
  state.selectedBuildingId = keeps ? held.id : null;
  tab = 'field';
  buildType = null;
  endArmed = false;
  board.ensureVisible(unit.x, unit.y);
  board.play({ kind: 'beckon', unitId: unit.id, duration: 460 });
  paint();
  renderChrome();
}

function takeComing(buildingId) {
  clearArmedStrike();
  const building = state.buildings.find((item) => item.id === buildingId && item.faction === 'olundar');
  if (!building?.queue?.length || building.turnsLeft > 0) return;
  state.selectedBuildingId = building.id;
  state.selectedUnitId = null;
  tab = 'field';
  buildType = null;
  endArmed = false;
  board.ensureVisible(building.x, building.y);
  paint();
  renderChrome();
}

function undoLastOrder(redo = false) {
  clearArmedStrike();
  buildType = null;
  endArmed = false;
  board.clearMotion();
  const prevStatus = state.status;
  const result = redo ? getCommandHistory().redo(state) : getCommandHistory().undo(state);
  if (result.ok) {
    if (state.status !== 'playing') {
      tab = 'field';
      clearAutosave(isTrialGame(state));
    } else if (prevStatus !== 'playing' && state.turn > 1) {
      writeAutosave(state);
    }
  }
  notice(result.reason, result.ok ? 'good' : 'info');
  renderChrome();
  paint();
}

function onKey(event) {
  if (event.key === 'Escape' && !modal.hidden) {
    closeModal();
    event.preventDefault();
    return;
  }
  if (!modal.hidden) return;
  if (event.target?.closest?.('input, textarea, select')) return;
  const mod = event.metaKey || event.ctrlKey;
  if ((event.key === 's' || event.key === 'S') && mod) {
    event.preventDefault();
    saveGame();
    return;
  }
  if ((event.key === 'z' || event.key === 'Z') && mod) {
    event.preventDefault();
    undoLastOrder(event.shiftKey);
    return;
  }
  if (mod || event.altKey) return;
  if (/^[1-9]$/.test(event.key)) {
    const unit = olundarCompany(state)[Number(event.key) - 1];
    if (unit) {
      takeSeat(unit.id);
      event.preventDefault();
    }
    return;
  }
  if (event.key === 'f' || event.key === 'F') {
    const selected = state.units.find((unit) => unit.id === state.selectedUnitId && unit.faction === 'olundar');
    if (selected) fortifySelected();
    event.preventDefault();
    return;
  }
  if (event.key === 't' || event.key === 'T') {
    toggleDangerZone();
    event.preventDefault();
    return;
  }
  if (event.key === '?') {
    openGuide();
    event.preventDefault();
    return;
  }
  if (event.key === 'x' || event.key === 'X') {
    giveOrder('explore');
    return;
  }
  if (event.key === 'g' || event.key === 'G') {
    giveOrder('sentry');
    return;
  }
  if (event.key === 'e' || event.key === 'E') {
    if (event.repeat) return;
    // Shift+E ends the turn at once, idle companies or not.
    if (event.shiftKey) endArmed = true;
    requestEndTurn();
  }
  else if (event.key === 'n' || event.key === 'N') selectNext();
  else if (event.key === 'Escape') {
    // First press drops whatever is being aimed or placed, the next one the selection.
    const busy = armedArt || armedStrike || armedRoad || buildType || endArmed;
    clearArmedStrike();
    buildType = null;
    endArmed = false;
    if (!busy) {
      state.selectedUnitId = null;
      state.selectedBuildingId = null;
    }
    renderChrome();
    paint();
  } else if (event.key === 'ArrowLeft') board.pan(-1, 0);
  else if (event.key === 'ArrowRight') board.pan(1, 0);
  else if (event.key === 'ArrowUp') board.pan(0, -1);
  else if (event.key === 'ArrowDown') board.pan(0, 1);
  else return;
  if (event.key.startsWith('Arrow')) {
    paint();
    event.preventDefault();
  }
}

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function removeStorage(key) {
  try {
    localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function initAudioMixer() {
  try {
    const raw = readStorage(AUDIO_MIXER_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    for (const id of ['master', 'music', 'ambient', 'sfx', 'ui']) {
      if (typeof parsed[id] === 'number' && Number.isFinite(parsed[id])) setBusVolume(id, parsed[id]);
    }
  } catch {
    // Ignore malformed saved mixer levels.
  }
}

function saveAudioMixer() {
  writeStorage(AUDIO_MIXER_KEY, JSON.stringify(getBusVolumes()));
}

// While a dialog is open the page behind it can neither take focus nor be pressed.
function watchModal() {
  const behind = [...document.querySelectorAll('header.bar, main.stage')];
  const settle = () => {
    for (const part of behind) part.inert = !modal.hidden;
    if (modal.hidden || modal.contains(document.activeElement)) return;
    const dialog = modal.querySelector('.dialog') || modal.firstElementChild;
    if (!dialog) return;
    dialog.tabIndex = -1;
    dialog.focus({ preventScroll: true });
  };
  new MutationObserver(settle).observe(modal, { attributes: true, attributeFilter: ['hidden'] });
  settle();
}

function openTitle() {
  modal.innerHTML = titleHtml(resumePrompt);
  modal.hidden = false;
  modal.classList.add('at-title');
  document.body.classList.add('titled');
  board.pose?.('title');
  modal.querySelector('.primary')?.focus({ preventScroll: true });
}

// Tells the table which part of the window the panels leave open.
function fitTable() {
  if (!board.setInsets) return;
  const area = canvas.getBoundingClientRect();
  if (document.body.classList.contains('titled')) { board.setInsets({ left: area.width > 700 ? area.width * 0.42 : 0, right: 0, top: 0, bottom: area.width > 700 ? 0 : area.height * 0.45 }); return; }
  const box = (selector) => document.querySelector(selector).getBoundingClientRect();
  // Tall phones carry the orders below the table; everything else carries them on the right.
  const narrow = box('#dock').left <= area.left + 1, bar = box('.bar');
  if (narrow) board.setInsets({ left: 0, right: 0, top: bar.bottom - area.top, bottom: Math.max(0, area.bottom - box('.ranks').top) });
  else board.setInsets({ left: 0, right: area.right - box('#dock').left, top: bar.bottom - area.top, bottom: area.height <= 500 ? 62 : 96 });
}

function closeModal() {
  modal.hidden = true;
  if (!modal.classList.contains('at-title')) return;
  modal.classList.remove('at-title');
  document.body.classList.remove('titled');
  board.pose?.('play');
  fitTable();
}

function onTitleChoice(choice) {
  closeModal();
  if (choice === 'continue') {
    const auto = resumePrompt;
    resumePrompt = null;
    if (!auto?.data || !loadSavedSnapshot(auto.data, `Autosave · ${auto.name}`)) {
      clearAutosave(false);
      renderDock();
    }
  } else if (choice === 'begin') {
    renderChrome();
    paint();
  } else if (choice === 'new') openNewGame();
  else if (choice === 'load') openLoad();
  else if (choice === 'guide') openGuide();
}

let laurelTimer = 0;
let laurelShownAt = 0;
// Let the killing blow land on screen before the draft covers the map.
function offerLaurelSoon(delay = 1300) {
  window.clearTimeout(laurelTimer);
  const campaign = state;
  laurelTimer = window.setTimeout(() => {
    if (state !== campaign || !modal.hidden || state.status !== 'playing') return;
    openLaurelDraft();
  }, reducedMotion() ? 200 : delay);
}

function reducedMotion() {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

function openLaurelDraft() {
  if (!pendingLaurel(state)) return;
  dismissNotice();
  clearArmedStrike();
  activePointers.clear();
  pinch = null;
  pointer = null;
  modal.innerHTML = laurelDraftHtml(state);
  modal.hidden = false;
  laurelShownAt = performance.now();
  playAudioCue('glory');
}

function showPlace(place) {
  if (!Number.isInteger(place?.x)) return;
  board.glideTo(place.x, place.y);
  board.play({ kind: 'mark', x: place.x, y: place.y, duration: 1200 });
}

// The War Plan's button takes the step it names, then shows where.
function planGo() {
  const step = getWarPlan(state)?.step;
  if (!step) return;
  const lead = state.units.find((unit) => unit.id === (step.leader || step.unit));
  const result = run(followPlanCommand(), { stay: true });
  if (result?.ok === false) return;
  if (step.kind === 'march') showPlace(lead);
  else if (Number.isInteger(step.x)) showPlace(step);
  // The dock was redrawn, so give the keyboard its place back.
  if (modal.hidden) dock.querySelector('#plan [data-cmd="plan-go"]')?.focus({ preventScroll: true });
}

function coachGo(stepId) {
  const own = (test) => state.units.filter((unit) => unit.faction === 'olundar' && test(unit));
  const pick = (type) => own((unit) => unit.type === type && !unit.hasActed)[0] || own((unit) => unit.type === type)[0];
  if (stepId === 'iron') {
    const route = getIronRoute(state);
    const engineer = pick('engineer');
    if (engineer) takeSeat(engineer.id);
    if (Number.isFinite(route.x)) {
      board.glideTo(route.x, route.y);
      board.play({ kind: 'mark', x: route.x, y: route.y, duration: 1200 });
      return;
    }
    if (engineer) return;
  }
  if (stepId === 'training') {
    const halls = state.buildings.filter((b) => b.faction === 'olundar' && b.turnsLeft <= 0 && BUILDING_TYPES[b.type]?.trains?.length);
    const hall = halls.find((b) => b.type === 'barracks') || halls[0];
    if (!hall) return;
    clearArmedStrike();
    state.selectedBuildingId = hall.id;
    state.selectedUnitId = null;
    buildType = null;
    board.ensureVisible(hall.x, hall.y);
    board.play({ kind: 'mark', x: hall.x, y: hall.y, duration: 900 });
    playAudioCue('select');
    renderChrome();
    paint();
    return;
  }
  const unit = pick(stepId === 'engineer' ? 'engineer' : 'scout') || own(() => true)[0];
  if (unit) takeSeat(unit.id);
}

function openGuide() {
  dismissNotice();
  activePointers.clear();
  pinch = null;
  pointer = null;
  const vols = getBusVolumes();
  const enabled = audioIsEnabled();
  const rows = [
    { id: 'master', label: 'Master', value: vols.master },
    { id: 'music', label: 'Music', value: vols.music },
    { id: 'ambient', label: 'Ambience', value: vols.ambient },
    { id: 'sfx', label: 'Effects & UI', value: vols.sfx }
  ];
  modal.hidden = false;
  modal.innerHTML = `
    <form class="dialog" id="guideDialog">
      <h2>War table guide</h2>
      <section class="guide-sec">
        <h3>Controls &amp; shortcuts</h3>
        <p class="guide-keys"><b>Mouse:</b> click a company, then a pale gold square to move or a foe on red to strike. Click known ground farther off to march there over several turns; hold <kbd>Shift</kbd> to send the whole army.</p>
        <p class="guide-keys"><b>Touch:</b> the first tap on a foe or a far tile previews it, the second confirms. Pinch to zoom. Tap <kbd>!</kbd> for enemy reach.</p>
        <p class="guide-keys"><b>Keys:</b> <kbd>N</kbd> next unit · <kbd>1–9</kbd> seats · <kbd>F</kbd> fortify · <kbd>G</kbd> stand sentry · <kbd>X</kbd> explore · <kbd>T</kbd> danger zone · <kbd>E</kbd>×2 or <kbd>Shift+E</kbd> end turn · <kbd>Esc</kbd> cancel or deselect · <kbd>Ctrl/Cmd+Z</kbd> undo · <kbd>Ctrl/Cmd+S</kbd> save · <kbd>?</kbd> guide.</p>
      </section>
      <section class="guide-sec">
        <h3>Fighting well</h3>
        <p class="guide-keys"><b>Rout:</b> a company that fells a foe may march and strike once more that turn. Soften with archers, finish with the line, and roll them up.</p>
        <p class="guide-keys"><b>Banners:</b> each fighting company needs one. You start with ${BASE_BANNERS}; the first Barracks, Archery Yard, Stable, Workshop and Outpost add one each, and so does each tier of Olundar Prime.</p>
        <p class="guide-keys"><b>Arms:</b> with stores to spare, re-arm a company in supply: +1 attack and +${ARMS_HP} health for good, up to three times.</p>
        <p class="guide-keys"><b>Vorgath:</b> he waits by the Bone Portal and weakens with every deadwork you raze and captain you fell.</p>
        <p class="guide-keys"><b>The Long Night:</b> it falls on turn ${getDeadwalkerCampaign(state).dusk}. After that each march is stronger than the last, so finish the war before it wears you down.</p>
        <p class="guide-keys"><b>Pincer:</b> a melee blow lands for +2 when a friend stands on the foe's far side. The dead can do it to you.</p>
        <p class="guide-keys"><b>War arts:</b> every company knows one. It takes the place of a strike and then needs a few turns to recover.</p>
        <p class="guide-keys"><b>Captains:</b> each march follows a named captain under a dark red standard who strengthens the dead around it. Fell it and you choose a laurel, a strength that lasts the campaign.</p>
        <p class="guide-keys"><b>Marches:</b> the living houses let them pass. A house with a Survival Pact fights them on the road.</p>
        <p class="guide-keys"><b>Home:</b> Olundar Prime and each finished Watchtower shoot the nearest dead every night. Barrows keep opening near home, and larger armies wake larger bands, so leave a guard behind.</p>
        <p class="guide-keys"><b>The gates:</b> once in a campaign, a blow that would take Olundar Prime leaves it standing and arms two levies.</p>
        <p class="guide-keys"><b>The Last March:</b> when Vorgath falls, the horde turns on Olundar Prime and the Portal pours out more while it tears itself apart. Break it, or hold the city until it is gone.</p>
        <p class="guide-keys"><b>Standing orders:</b> marching, exploring, and sentry companies act when you end the turn. They stop and ask for you when a foe draws near.</p>
      </section>
      <section class="guide-sec">
        <h3>Minimap legend</h3>
        <div class="legend-grid">
          <span class="legend-item"><span class="legend-swatch" style="background:#ffd257"></span>Your company, ready</span>
          <span class="legend-item"><span class="legend-swatch" style="background:#a07c3c"></span>Your company, spent</span>
          <span class="legend-item"><span class="legend-swatch" style="background:#ff4a30"></span>Foe in sight</span>
          <span class="legend-item"><span class="legend-swatch" style="background:#9ccbf0"></span>Living house</span>
          <span class="legend-item"><span class="legend-swatch" style="background:#fff3d2"></span>Your works</span>
          <span class="legend-item"><span class="legend-swatch" style="background:#c7ff9a"></span>Works of the dead</span>
          <span class="legend-item"><span class="legend-swatch ring" style="border-color:#ff4a30"></span>March gathering</span>
          <span class="legend-item"><span class="legend-swatch ring" style="border-color:#8dff86"></span>Barrow raid (on the table)</span>
        </div>
      </section>
      <section class="guide-sec">
        <h3>Audio &amp; soundscape</h3>
        <label class="trial-opt">
          <input type="checkbox" id="guideAudioOn" ${enabled ? 'checked' : ''} />
          <span><b>Sound enabled</b> <small class="muted">Command cues, terrain ambience &amp; war music</small></span>
        </label>
        <div class="mixer-grid">
          ${rows.map((row) => `
            <label class="mixer-row">
              <span>${row.label}</span>
              <input type="range" min="0" max="100" step="1" value="${row.value}" data-bus="${row.id}" aria-label="${row.label} volume" />
              <output data-bus-out="${row.id}">${row.value}%</output>
            </label>
          `).join('')}
        </div>
      </section>
      <div class="actions">
        <button type="button" class="primary" data-close="1">Close</button>
        ${coachHidden ? '<button type="button" data-coach-on="1">Show opening tips again</button>' : ''}
      </div>
    </form>
  `;
  const toggleEl = modal.querySelector('#guideAudioOn');
  toggleEl?.addEventListener('change', () => {
    setAudioEnabled(toggleEl.checked);
    syncSoundscape();
    renderChrome();
    if (audioIsEnabled()) playAudioCue('select');
  });
  modal.querySelectorAll('input[data-bus]').forEach((slider) => {
    const bus = slider.dataset.bus;
    const out = modal.querySelector(`output[data-bus-out="${bus}"]`);
    const apply = () => {
      const val = Number(slider.value);
      if (bus === 'master') setAudioVolume(val);
      else if (bus === 'sfx') {
        setBusVolume('sfx', val);
        setBusVolume('ui', val);
      } else {
        setBusVolume(bus, val);
      }
      if (out) out.textContent = `${val}%`;
      saveAudioMixer();
    };
    slider.addEventListener('input', apply);
    slider.addEventListener('change', () => {
      apply();
      if (audioIsEnabled()) playAudioCue('select');
    });
  });
}

function trialSaveSlotName(current) {
  const diff = current.campaign?.difficultyName || 'Standard';
  const label = trialLabel(current);
  const full = `${label} - ${diff}`;
  if (full.length <= 48) return full;
  const shorter = `${label.replace("Vorgath's ", '')} - ${diff}`;
  return shorter.length <= 48 ? shorter : `${activeTrials(current).join('+')} - ${diff}`;
}

function saveGame() {
  const serialized = serializeState(state);
  if (isTrialGame(state)) {
    const slots = parseSaveSlots(readStorage(TRIAL_SAVE_SLOTS_KEY));
    const slot = createSaveSlot(state, serialized, { name: trialSaveSlotName(state) });
    if (!writeStorage(TRIAL_SAVE_SLOTS_KEY, serializeSaveSlots(upsertSaveSlot(slots, slot)))) {
      playAudioCue('error');
      notice('Could not save (browser storage full or blocked). Delete an old save in Load.', 'bad');
      return;
    }
    playAudioCue('save');
    notice(`Saved trial: ${slot.name}.`, 'good');
    return;
  }
  const slots = parseSaveSlots(readStorage(SAVE_SLOTS_KEY));
  const slot = createSaveSlot(state, serialized, { name: defaultSaveSlotName(state) });
  if (!writeStorage(SAVE_SLOTS_KEY, serializeSaveSlots(upsertSaveSlot(slots, slot)))) {
    playAudioCue('error');
    notice('Could not save (browser storage full or blocked). Delete an old save in Load.', 'bad');
    return;
  }
  writeStorage(SAVE_KEY, serialized);
  playAudioCue('save');
  notice(`Saved ${slot.name}.`, 'good');
}

function readAutosave(isTrial = false) {
  try {
    const raw = readStorage(isTrial ? TRIAL_AUTOSAVE_KEY : AUTOSAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.data !== 'string' || !parsed.data) return null;
    return {
      ...parsed,
      name: String(parsed.name || (isTrial ? 'Trial campaign' : 'Saved campaign')),
      turn: Math.max(1, Math.floor(Number(parsed.turn) || 1)),
      status: String(parsed.status || 'playing'),
      data: parsed.data
    };
  } catch {
    return null;
  }
}

function writeAutosave(current) {
  const trial = isTrialGame(current);
  const serialized = serializeState(current);
  const slot = createSaveSlot(current, serialized, {
    id: trial ? 'trial-autosave' : 'autosave',
    name: trial ? trialSaveSlotName(current) : defaultSaveSlotName(current)
  });
  writeStorage(trial ? TRIAL_AUTOSAVE_KEY : AUTOSAVE_KEY, JSON.stringify(slot));
}

function clearAutosave(isTrial = false) {
  removeStorage(isTrial ? TRIAL_AUTOSAVE_KEY : AUTOSAVE_KEY);
}

function downloadJsonFile(filename, text) {
  try {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

function exportSlotFile(slot) {
  const rawSlug = String(slot.name || 'save').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'save';
  const slug = rawSlug.slice(0, 26).replace(/-+$/, '') || 'save';
  const turn = Math.max(1, Math.floor(Number(slot.turn) || 1));
  const filename = `olundar-${slug}-t${turn}.json`;
  return downloadJsonFile(filename, slot.data) ? filename : '';
}

function loadSavedSnapshot(rawData, label) {
  try {
    state = deserializeState(rawData);
  } catch {
    notice('Could not load that save.', 'bad');
    return false;
  }
  endingMemo = { id: '', result: null };
  // Undo must not reach back into the campaign that was open before the load.
  getCommandHistory().clear();
  activePointers.clear();
  pinch = null;
  pointer = null;
  closeModal();
  tab = 'field';
  logFilter = 'all';
  resumePrompt = null;
  clearArmedStrike();
  buildType = null;
  endArmed = false;
  board.clearMotion();
  const city = state.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
  board.focus(city?.x ?? 7, city?.y ?? 16);
  playAudioCue('load');
  notice(`Loaded ${label}.`, 'good');
  renderChrome();
  paint();
  return true;
}

function renderSlotRow(slot, isTrial) {
  const loadAttr = isTrial ? 'data-trial-slot' : 'data-slot';
  const exportAttr = isTrial ? 'data-export-trial' : 'data-export-slot';
  const delAttr = isTrial ? 'data-delete-trial' : 'data-delete-slot';
  const id = escapeHtml(slot.id);
  const turn = escapeHtml(String(slot.turn));
  return `
    <div class="slot-row">
      <button type="button" ${loadAttr}="${id}">${escapeHtml(slot.name)} · turn ${turn}</button>
      <button type="button" class="slot-tool" ${exportAttr}="${id}" title="Export save file" aria-label="Export ${escapeHtml(slot.name)}">↓</button>
      <button type="button" class="slot-tool slot-del" ${delAttr}="${id}" title="Delete save" aria-label="Delete ${escapeHtml(slot.name)}">×</button>
    </div>
  `;
}

function renderAutosaveRow(auto, isTrial) {
  const kind = isTrial ? 'trial' : 'normal';
  const prefix = isTrial ? 'Trial autosave' : 'Autosave';
  const cls = isTrial ? '' : ' class="primary"';
  const turn = escapeHtml(String(auto.turn));
  return `
    <div class="slot-row auto-row">
      <button type="button"${cls} data-autosave="${kind}">${prefix} · ${escapeHtml(auto.name)} · turn ${turn}</button>
      <button type="button" class="slot-tool slot-del" data-delete-autosave="${kind}" title="Clear ${prefix.toLowerCase()}" aria-label="Clear ${prefix.toLowerCase()}">×</button>
    </div>
  `;
}

function openLoad(statusMessage = '', statusTone = '') {
  dismissNotice();
  activePointers.clear();
  pinch = null;
  pointer = null;
  const message = typeof statusMessage === 'string' ? statusMessage : '';
  const auto = readAutosave(false);
  const trialAuto = readAutosave(true);
  const slots = parseSaveSlots(readStorage(SAVE_SLOTS_KEY));
  const trialSlots = parseSaveSlots(readStorage(TRIAL_SAVE_SLOTS_KEY));
  modal.hidden = false;
  modal.innerHTML = `
    <form class="dialog" id="loadDialog">
      <h2>Load</h2>
      ${message ? `<p class="note${statusTone === 'bad' ? ' danger' : ''}">${escapeHtml(message)}</p>` : ''}
      <div class="actions">
        ${auto ? renderAutosaveRow(auto, false) : ''}
        ${slots.map((slot) => renderSlotRow(slot, false)).join('') || (auto ? '' : '<p>No saved campaigns.</p>')}
        ${(trialAuto || trialSlots.length) ? `<p class="muted">Trial saves (kept apart from normal progress)</p>` : ''}
        ${trialAuto ? renderAutosaveRow(trialAuto, true) : ''}
        ${trialSlots.map((slot) => renderSlotRow(slot, true)).join('')}
        <div class="demand-actions">
          <button type="button" id="importSaveBtn">Import save (.json)</button>
          <button type="button" data-close="1">Close</button>
        </div>
        <input type="file" id="importSaveInput" accept=".json,application/json" hidden />
      </div>
    </form>
  `;
  const importBtn = modal.querySelector('#importSaveBtn');
  const importInput = modal.querySelector('#importSaveInput');
  importBtn?.addEventListener('click', () => importInput?.click());
  importInput?.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = importSaveSnapshot(text, { fileName: file.name });
      const trial = isTrialGame(imported.state);
      const storeKey = trial ? TRIAL_SAVE_SLOTS_KEY : SAVE_SLOTS_KEY;
      const existing = parseSaveSlots(readStorage(storeKey));
      if (!writeStorage(storeKey, serializeSaveSlots(upsertSaveSlot(existing, imported.slot)))) {
        playAudioCue('error');
        openLoad('Could not store imported save (browser storage full or blocked). Delete an old save first.', 'bad');
        return;
      }
      playAudioCue('save');
      openLoad(`Imported ${imported.slot.name} (turn ${imported.slot.turn}). Tap it below to load.`);
    } catch (error) {
      playAudioCue('error');
      openLoad(error?.message || 'Could not import that save file.', 'bad');
    }
  });
}

function startNewCampaign({ scenarioId, difficultyId, seed, trials }) {
  endingMemo = { id: '', result: null };
  state = createGame({
    scenarioId,
    difficultyId,
    seed,
    trials: parseTrialIds(trials)
  });
  activePointers.clear();
  pinch = null;
  pointer = null;
  tab = 'field';
  logFilter = 'all';
  resumePrompt = null;
  buildType = null;
  clearArmedStrike();
  endArmed = false;
  closeModal();
  getCommandHistory().clear();
  board.clearMotion();
  const city = state.buildings.find((building) => building.faction === 'olundar' && building.type === 'city');
  board.focus(city?.x ?? 7, city?.y ?? 16);
  const trialNote = trialLabel(state) ? ` [Trial: ${trialLabel(state)}]` : '';
  notice(`${state.campaign.scenarioName} begun on map ${state.seed}.${trialNote}`, 'good');
  renderChrome();
  paint();
}

function openNewGame() {
  dismissNotice();
  activePointers.clear();
  pinch = null;
  pointer = null;
  const defaultTrials = new Set(initialTrials);
  modal.hidden = false;
  modal.innerHTML = `
    <form class="dialog" id="newGame">
      <h2>New campaign</h2>
      <div class="field-group">
        <label>Scenario
          <select name="scenario" aria-describedby="scenarioBrief">${Object.values(SCENARIOS).map((item) => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join('')}</select>
        </label>
        <p id="scenarioBrief" class="dialog-brief"></p>
      </div>
      <div class="field-group">
        <label>Difficulty
          <select name="difficulty" aria-describedby="difficultyBrief">${Object.values(DIFFICULTY_PRESETS).map((item) => `<option value="${item.id}" ${item.id === 'standard' ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}</select>
        </label>
        <p id="difficultyBrief" class="dialog-brief"></p>
      </div>
      <label>Map
        <select name="map">
          <option value="scenario">The scenario's own map</option>
          <option value="fresh">A fresh map</option>
        </select>
      </label>
      <label>Seed <small class="muted">(optional: replay or share a map)</small>
        <input name="seed" autocomplete="off" spellcheck="false" maxlength="48" placeholder="Leave blank" />
      </label>
      <fieldset class="trials-box">
        <legend>Trials <small class="muted">(off by default · separate saves &amp; records)</small></legend>
        ${Object.values(TRIALS).map((trial) => `
          <label class="trial-opt">
            <input type="checkbox" name="trial" value="${escapeHtml(trial.id)}" ${defaultTrials.has(trial.id) ? 'checked' : ''} />
            <span><b>${escapeHtml(trial.name)}</b> <small class="muted">${escapeHtml(trial.short)}</small></span>
          </label>
        `).join('')}
      </fieldset>
      <p id="newRecord" class="note"></p>
      <div class="actions">
        <button type="submit" class="primary">Start</button>
        <button type="button" data-close="1">Close</button>
      </div>
    </form>
  `;
  // A procedural scenario is meant to be new each time, so it starts on a fresh map.
  const form = modal.querySelector('#newGame');
  const recordEl = form.querySelector('#newRecord');
  const scenarioBrief = form.querySelector('#scenarioBrief');
  const difficultyBrief = form.querySelector('#difficultyBrief');
  const applyScenarioLocks = (picked) => {
    const locked = Boolean(picked?.challenge);
    form.elements.difficulty.disabled = locked;
    form.elements.map.disabled = locked;
    form.elements.seed.disabled = locked;
    form.querySelectorAll('input[name="trial"]').forEach((box) => {
      box.disabled = locked;
      if (locked) box.checked = false;
    });
    if (locked) {
      form.elements.difficulty.value = picked.difficultyId || 'legion';
      form.elements.map.value = 'scenario';
      form.elements.seed.value = '';
    }
  };
  const syncMeta = () => {
    const data = new FormData(form);
    const scenarioId = form.elements.scenario.value || 'founding';
    const picked = SCENARIOS[scenarioId] || SCENARIOS.founding;
    const difficultyId = picked.challenge ? (picked.difficultyId || 'legion') : (form.elements.difficulty.value || 'standard');
    if (scenarioBrief) scenarioBrief.textContent = picked.text || '';
    if (difficultyBrief) {
      const diffText = DIFFICULTY_PRESETS[difficultyId]?.text || '';
      difficultyBrief.textContent = picked.challenge ? `${diffText} (Locked for the weekly challenge — standard rules.)` : diffText;
    }
    if (recordEl) recordEl.textContent = standingRecordText(scenarioId, difficultyId, picked.challenge ? [] : data.getAll('trial'));
  };
  form.elements.scenario.addEventListener('change', () => {
    const picked = SCENARIOS[form.elements.scenario.value];
    form.elements.map.value = picked?.procedural && !picked.challenge ? 'fresh' : 'scenario';
    if (picked?.difficultyId && DIFFICULTY_PRESETS[picked.difficultyId]) {
      form.elements.difficulty.value = picked.difficultyId;
    }
    applyScenarioLocks(picked);
    syncMeta();
  });
  form.addEventListener('change', syncMeta);
  applyScenarioLocks(SCENARIOS[form.elements.scenario.value]);
  syncMeta();
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    const scenario = SCENARIOS[form.elements.scenario.value] || SCENARIOS.founding;
    const difficultyId = scenario.challenge
      ? (scenario.difficultyId || 'legion')
      : (form.elements.difficulty.value || scenario.difficultyId || 'standard');
    const mapChoice = scenario.challenge ? 'scenario' : form.elements.map.value;
    const typedSeed = scenario.challenge ? '' : form.elements.seed.value;
    startNewCampaign({
      scenarioId: scenario.id,
      difficultyId,
      seed: campaignSeedFor(scenario, mapChoice, typedSeed),
      trials: data.getAll('trial')
    });
  });
}

// A typed seed replays that exact map. A fresh map draws a new seed. Otherwise the
// scenario keeps its own hand-checked map. (The weekly challenge always uses the
// week's seed.)
function campaignSeedFor(scenario, mapChoice, typed) {
  const seed = String(typed || '').trim().replace(/\s+/g, '-').slice(0, 48);
  if (seed) return seed;
  if (mapChoice === 'fresh') return `${scenario.id}-${Math.random().toString(36).slice(2, 8)}`;
  return scenario.seed;
}

function onModalClick(event) {
  if (event.target === modal) {
    closeModal();
    return;
  }
  const button = event.target.closest?.('button');
  if (!button) return;
  if (button.dataset.close) {
    closeModal();
    return;
  }
  if (button.dataset.title) {
    onTitleChoice(button.dataset.title);
    return;
  }
  if (button.dataset.laurel) {
    // The draft opens by itself, so a tap already on its way to the map must not choose.
    if (performance.now() - laurelShownAt < 400) return;
    closeModal();
    run(laurelCommand(button.dataset.laurel), { stay: true, quietStay: true });
    if (pendingLaurel(state)) offerLaurelSoon(700);
    return;
  }
  if (button.dataset.coachOn) {
    coachHidden = false;
    removeStorage(COACH_KEY);
    closeModal();
    renderDock();
    paint();
    return;
  }
  const deleteAutoKind = button.dataset.deleteAutosave;
  if (deleteAutoKind === 'normal' || deleteAutoKind === 'trial') {
    const isTrial = deleteAutoKind === 'trial';
    clearAutosave(isTrial);
    if (!isTrial) resumePrompt = null;
    playAudioCue('select');
    openLoad(`Cleared ${isTrial ? 'trial autosave' : 'autosave'}.`);
    renderDock();
    return;
  }
  const autosaveKind = button.dataset.autosave;
  if (autosaveKind === 'normal' || autosaveKind === 'trial') {
    const isTrial = autosaveKind === 'trial';
    const auto = readAutosave(isTrial);
    if (!auto?.data || !loadSavedSnapshot(auto.data, `${isTrial ? 'Trial autosave' : 'Autosave'} · ${auto.name}`)) {
      clearAutosave(isTrial);
      if (!isTrial) resumePrompt = null;
      playAudioCue('error');
      openLoad('Could not load that autosave; it was cleared.', 'bad');
      renderDock();
    }
    return;
  }
  const exportTrialId = button.dataset.exportTrial;
  const exportSlotId = button.dataset.exportSlot;
  if (exportTrialId || exportSlotId) {
    const storeKey = exportTrialId ? TRIAL_SAVE_SLOTS_KEY : SAVE_SLOTS_KEY;
    const slot = parseSaveSlots(readStorage(storeKey)).find((item) => item.id === (exportTrialId || exportSlotId));
    if (slot) {
      const filename = exportSlotFile(slot);
      openLoad(filename ? `Exported ${filename}.` : 'Export failed.', filename ? '' : 'bad');
    }
    return;
  }
  const deleteTrialId = button.dataset.deleteTrial;
  const deleteSlotId = button.dataset.deleteSlot;
  if (deleteTrialId || deleteSlotId) {
    const storeKey = deleteTrialId ? TRIAL_SAVE_SLOTS_KEY : SAVE_SLOTS_KEY;
    const targetId = deleteTrialId || deleteSlotId;
    const slots = parseSaveSlots(readStorage(storeKey));
    const victim = slots.find((item) => item.id === targetId);
    if (!victim) return;
    if (!writeStorage(storeKey, serializeSaveSlots(removeSaveSlot(slots, targetId)))) {
      playAudioCue('error');
      openLoad('Could not update saved slots (browser storage blocked).', 'bad');
      return;
    }
    playAudioCue('select');
    openLoad(`Deleted ${victim.name}.`);
    return;
  }
  const trialSlotId = button.dataset.trialSlot;
  const slotId = button.dataset.slot;
  if (!slotId && !trialSlotId) return;
  const storeKey = trialSlotId ? TRIAL_SAVE_SLOTS_KEY : SAVE_SLOTS_KEY;
  const targetId = trialSlotId || slotId;
  const slot = parseSaveSlots(readStorage(storeKey)).find((item) => item.id === targetId);
  if (!slot) return;
  loadSavedSnapshot(slot.data, slot.name);
}

function dismissNotice() {
  window.clearTimeout(notice.timer);
  const toast = document.querySelector('#toast');
  if (toast) toast.classList.remove('show');
}

function notice(text, tone = 'info') {
  let toast = document.querySelector('#toast');
  if (!toast) {
    toast = document.createElement('p');
    toast.id = 'toast';
    toast.title = 'Tap to dismiss';
    toast.addEventListener('click', dismissNotice);
    document.body.appendChild(toast);
  }
  toast.className = `toast show ${tone}`;
  toast.textContent = text;
  window.clearTimeout(notice.timer);
  const duration = Math.max(2400, Math.min(5800, 1400 + String(text || '').length * 32));
  notice.timer = window.setTimeout(() => toast.classList.remove('show'), duration);
}
