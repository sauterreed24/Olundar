// Standing orders: a company can be sent on a march of many turns, told to explore,
// or posted as a sentry. The player gives the order once; each End Turn carries it one
// leg further, and the company halts and asks for orders again when a foe draws near.
import { MAP_HEIGHT, MAP_WIDTH, TERRAIN, UNIT_TYPES } from './content.js';
import { inBounds, manhattan, neighbors4 } from './map.js';
import {
  addMessage,
  canEnter,
  canStillMove,
  effectiveMoveRange,
  endTurn,
  fortifyUnit,
  isEnemy,
  isRevealed,
  isVisible,
  moveCostFor,
  moveUnit,
  tileAt
} from './rules.js';

const key = (x, y) => `${x},${y}`;
const MARCH_WAKE_RANGE = 5;
const SENTRY_WAKE_RANGE = 6;
const STUCK_LIMIT = 3;
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const EXPLORE_MARGIN = 2;

// Tiles a unit can reach this turn, with the cost of each. A unit can always take one
// step onto passable ground by spending its whole move.
export function movementField(state, unit, pace = Infinity) {
  if (!canStillMove(unit)) return new Map();
  const range = Math.min(pace, effectiveMoveRange(state, unit));
  const costs = new Map([[key(unit.x, unit.y), 0]]);
  const queue = [{ x: unit.x, y: unit.y, cost: 0 }];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const current = queue.shift();
    for (const next of neighbors4(current.x, current.y)) {
      if (!canEnter(state, unit, next.x, next.y)) continue;
      const step = Math.min(moveCostFor(state, unit, next.x, next.y, current), range);
      const cost = current.cost + step;
      if (cost > range) continue;
      const id = key(next.x, next.y);
      if (costs.has(id) && costs.get(id) <= cost) continue;
      costs.set(id, cost);
      queue.push({ x: next.x, y: next.y, cost });
    }
  }
  costs.delete(key(unit.x, unit.y));
  return costs;
}

// Ground the player knows a company could cross. Unexplored tiles never count, so a
// planned route cannot give away what lies under the fog. Other companies are ignored:
// they will have moved on by the time the march arrives.
export function knownGround(state, unit, x, y) {
  if (!inBounds(x, y) || !isRevealed(state, x, y)) return false;
  const tile = tileAt(state, x, y);
  if (!tile || !TERRAIN[tile.terrain]?.passable) return false;
  return !state.buildings.some((b) => b.x === x && b.y === y && isEnemy(state, unit.faction, b.faction));
}

// How far a unit goes in one coming turn that starts on `spot`.
function strideFrom(state, unit, spot) {
  return effectiveMoveRange(state, unit, { x: spot.x, y: spot.y });
}

// Cheapest known-ground cost from every tile to a goal, by walking outward from it. With
// `until`, the walk stops once that tile is settled: every tile nearer the goal is exact,
// and a march never looks at the others. Marching armies ask for this once per company.
function distancesTo(state, unit, goals, until = null) {
  const dist = new Int32Array(MAP_WIDTH * MAP_HEIGHT).fill(-1);
  const at = (x, y) => (inBounds(x, y) && dist[y * MAP_WIDTH + x] >= 0 ? dist[y * MAP_WIDTH + x] : undefined);
  const range = strideFrom(state, unit, unit);
  const blocked = new Uint8Array(dist.length);
  for (const b of state.buildings) if (isEnemy(state, unit.faction, b.faction)) blocked[b.y * MAP_WIDTH + b.x] = 1;
  const buckets = [];
  const put = (cost, index) => {
    (buckets[cost] = buckets[cost] || []).push(index);
  };
  for (const goal of goals) {
    dist[goal.y * MAP_WIDTH + goal.x] = 0;
    put(0, goal.y * MAP_WIDTH + goal.x);
  }
  const stop = until ? until.y * MAP_WIDTH + until.x : -1;
  for (let cost = 0; cost < buckets.length; cost += 1) {
    if (stop >= 0 && dist[stop] >= 0 && dist[stop] <= cost) break;
    for (const index of buckets[cost] || []) {
      if (dist[index] !== cost) continue;
      const x = index % MAP_WIDTH;
      const y = (index - x) / MAP_WIDTH;
      const onRoad = tileAt(state, x, y).road;
      const plain = cost + Math.min(range, moveCostFor(state, unit, x, y));
      for (const [dx, dy] of STEPS) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(nx, ny)) continue;
        const next = ny * MAP_WIDTH + nx;
        if (!isRevealed(state, nx, ny) || blocked[next]) continue;
        const tile = tileAt(state, nx, ny);
        if (!TERRAIN[tile.terrain]?.passable) continue;
        const total = onRoad && tile.road ? cost + Math.min(range, moveCostFor(state, unit, x, y, { x: nx, y: ny })) : plain;
        if (dist[next] >= 0 && dist[next] <= total) continue;
        dist[next] = total;
        put(total, next);
      }
    }
  }
  return at;
}

// The road a long march will take, and how many turns it needs.
export function planMarch(state, unit, x, y) {
  if (!unit || !knownGround(state, unit, x, y)) return null;
  if (unit.x === x && unit.y === y) return null;
  const dist = distancesTo(state, unit, [{ x, y }], unit);
  if (dist(unit.x, unit.y) === undefined) return null;
  const pace = unit.order?.pace || Infinity;
  // This turn's edict and road help the first leg only.
  let range = Math.max(1, Math.min(pace, effectiveMoveRange(state, unit)));
  const path = [{ x: unit.x, y: unit.y }];
  let here = path[0];
  let left = canStillMove(unit) ? range : 0;
  let turns = canStillMove(unit) ? 1 : 0;
  const usual = strideFrom(state, unit, unit);
  const nextStride = (spot) => Math.max(1, Math.min(pace, strideFrom(state, unit, spot)));
  if (!turns) range = nextStride(here);
  while ((here.x !== x || here.y !== y) && path.length < 400) {
    let best = null;
    for (const next of neighbors4(here.x, here.y)) {
      const to = dist(next.x, next.y);
      if (to === undefined) continue;
      const cost = Math.min(usual, moveCostFor(state, unit, next.x, next.y, here));
      if (!best || to + cost < best.total) best = { x: next.x, y: next.y, cost, total: to + cost };
    }
    if (!best) return null;
    if (Math.min(range, best.cost) > left) {
      turns += 1;
      range = nextStride(here);
      left = range;
    }
    left -= Math.min(range, best.cost);
    here = { x: best.x, y: best.y, turn: turns };
    path.push(here);
  }
  return { path, turns, x, y };
}

export function visibleFoes(state, unit) {
  return state.units.filter((foe) => isEnemy(state, unit.faction, foe.faction) && isVisible(state, foe.x, foe.y));
}

function nearestFoe(foes, x, y) {
  let best = null;
  for (const foe of foes) {
    const distance = manhattan(foe.x, foe.y, x, y);
    if (!best || distance < best.distance) best = { foe, distance };
  }
  return best;
}

function threatReach(foe) {
  const def = UNIT_TYPES[foe.type];
  return (def?.move || 1) + (def?.range || 1);
}

function restoreOrder(unit, order, leg) {
  // moveUnit clears standing orders, since a hand-given move replaces them.
  if (leg?.ok !== false) unit.order = order;
}

// The tile a march would reach this turn without entering a foe's reach, or null.
export function marchStride(state, unit, goal, pace = Infinity) {
  const dist = distancesTo(state, unit, [goal], unit);
  const foes = visibleFoes(state, unit);
  const here = dist(unit.x, unit.y) ?? Infinity;
  let best = null;
  for (const [id, cost] of movementField(state, unit, pace)) {
    const [x, y] = id.split(',').map(Number);
    const to = dist(x, y);
    if (to === undefined || to >= here) continue;
    if (foes.some((foe) => manhattan(foe.x, foe.y, x, y) <= threatReach(foe))) continue;
    if (!best || to < best.to || (to === best.to && cost < best.cost)) best = { x, y, to, cost };
  }
  return best;
}

// Whether a foe stands close enough that dawn would halt this company's march.
export function wouldHalt(state, unit, foes = visibleFoes(state, unit)) {
  return foes.some((foe) => manhattan(foe.x, foe.y, unit.x, unit.y) <= Math.max(MARCH_WAKE_RANGE, threatReach(foe)));
}

function marchLeg(state, unit) {
  const order = unit.order;
  const best = marchStride(state, unit, { x: order.x, y: order.y }, order.pace || Infinity);
  if (!best) return null;
  const moved = moveUnit(state, unit.id, best.x, best.y);
  if (moved.ok) restoreOrder(unit, { ...order, stuck: 0 }, moved);
  return moved.ok ? moved : null;
}

function unseenAround(state, x, y, radius) {
  let count = 0;
  for (let dy = -radius; dy <= radius; dy += 1) {
    const span = radius - Math.abs(dy);
    for (let dx = -span; dx <= span; dx += 1) {
      if (inBounds(x + dx, y + dy) && !isRevealed(state, x + dx, y + dy)) count += 1;
    }
  }
  return count;
}

function exploreSafe(state, unit, foes, x, y) {
  if (tileAt(state, x, y)?.terrain === 'blight') return false;
  if (foes.some((foe) => manhattan(foe.x, foe.y, x, y) <= threatReach(foe) + EXPLORE_MARGIN)) return false;
  return !state.buildings.some((b) => isEnemy(state, unit.faction, b.faction) && isRevealed(state, b.x, b.y) && manhattan(b.x, b.y, x, y) <= 4);
}

// Where an explorer would ride this turn, or `done` when nothing safe is left to see.
export function exploreGoal(state, unit) {
  const foes = visibleFoes(state, unit);
  const sight = UNIT_TYPES[unit.type]?.sight || 3;
  let best = null;
  for (const id of movementField(state, unit).keys()) {
    const [x, y] = id.split(',').map(Number);
    if (!exploreSafe(state, unit, foes, x, y)) continue;
    const ruins = tileAt(state, x, y).terrain === 'ruins' && !tileAt(state, x, y).surveyedByOlundar ? 8 : 0;
    const gain = unseenAround(state, x, y, sight - 1) + ruins;
    if (gain >= 4 && (!best || gain > best.gain)) best = { x, y, gain };
  }
  if (!best) {
    // Nothing new in one stride: head for the nearest edge of the known world.
    const edges = [];
    for (const tile of state.map.tiles) {
      if (!isRevealed(state, tile.x, tile.y) || !TERRAIN[tile.terrain]?.passable) continue;
      if (unseenAround(state, tile.x, tile.y, 2) < 3 || !exploreSafe(state, unit, foes, tile.x, tile.y)) continue;
      if (knownGround(state, unit, tile.x, tile.y)) edges.push({ x: tile.x, y: tile.y });
    }
    if (!edges.length) return { done: true };
    const dist = distancesTo(state, unit, edges, unit);
    const here = dist(unit.x, unit.y);
    if (here === undefined) return { done: true };
    for (const id of movementField(state, unit).keys()) {
      const [x, y] = id.split(',').map(Number);
      const to = dist(x, y);
      if (to === undefined || to >= here || !exploreSafe(state, unit, foes, x, y)) continue;
      if (!best || to < best.to) best = { x, y, to };
    }
  }
  return best;
}

function exploreLeg(state, unit) {
  const order = unit.order;
  const best = exploreGoal(state, unit);
  if (best?.done) return best;
  if (!best) return null;
  const moved = moveUnit(state, unit.id, best.x, best.y);
  if (moved.ok) restoreOrder(unit, { ...order, stuck: 0 }, moved);
  return moved.ok ? moved : null;
}

const etaNotes = new WeakMap();

export function describeOrder(state, unit) {
  const order = unit?.order;
  if (!order) return '';
  if (order.type === 'explore') return 'Exploring on its own.';
  if (order.type === 'sentry') return 'Standing sentry until a foe draws near.';
  // The dock asks for every company on each repaint, so keep the answer until something
  // that could change it does.
  const stamp = [state.turn, unit.x, unit.y, unit.moved, unit.hasActed, order.x, order.y, order.pace, effectiveMoveRange(state, unit)].join();
  const known = etaNotes.get(unit);
  if (known?.stamp === stamp) return known.text;
  const plan = planMarch(state, unit, order.x, order.y);
  const eta = plan ? ` · ${plan.turns} turn${plan.turns === 1 ? '' : 's'}` : '';
  const text = `Marching to ${order.x},${order.y}${eta}.`;
  etaNotes.set(unit, { stamp, text });
  return text;
}

export function setStandingOrder(state, unitId, order) {
  const unit = state.units.find((item) => item.id === unitId);
  if (!unit || unit.faction !== 'olundar') return { ok: false, reason: 'No controllable unit selected.' };
  if (state.status !== 'playing') return { ok: false, reason: 'The campaign is over.' };
  if (!order || order.type === 'none') {
    if (!unit.order) return { ok: false, reason: `${unit.name} has no standing order.` };
    delete unit.order;
    return { ok: true, reason: `${unit.name} awaits your word.` };
  }
  if (order.type === 'sentry') {
    unit.order = { type: 'sentry', hp: unit.hp };
    if (!unit.hasActed) {
      const held = fortifyUnit(state, unit.id, { quiet: true });
      restoreOrder(unit, { type: 'sentry', hp: unit.hp }, held);
    }
    return { ok: true, reason: `${unit.name} stands sentry and will call when a foe draws near.` };
  }
  if (order.type === 'explore') {
    if (UNIT_TYPES[unit.type]?.tags.includes('builder')) return { ok: false, reason: 'Engineers are needed at the works, not in the fog.' };
    const before = unit.order;
    unit.order = { type: 'explore', hp: unit.hp, stuck: 0 };
    const leg = canStillMove(unit) ? exploreLeg(state, unit) : { ok: true };
    if (leg?.done) {
      if (before) unit.order = before;
      else delete unit.order;
      return { ok: false, reason: `${unit.name} finds no safe unexplored ground in reach.` };
    }
    return { ok: true, reason: `${unit.name} rides out to explore.`, ...pickLeg(leg) };
  }
  if (order.type === 'march') {
    const plan = planMarch(state, unit, order.x, order.y);
    if (!plan) return { ok: false, reason: 'No known road leads there.' };
    unit.order = { type: 'march', x: order.x, y: order.y, hp: unit.hp, stuck: 0, ...(order.pace ? { pace: order.pace } : {}) };
    const leg = canStillMove(unit) ? marchLeg(state, unit) : { ok: true };
    settleArrival(state, unit);
    return { ok: true, turns: plan.turns, reason: `${unit.name} marches for ${order.x},${order.y}: ${plan.turns} turn${plan.turns === 1 ? '' : 's'}.`, ...pickLeg(leg) };
  }
  return { ok: false, reason: 'Unknown standing order.' };
}

function pickLeg(leg) {
  return leg?.ruinWhisper ? { ruinWhisper: leg.ruinWhisper } : {};
}

function settleArrival(state, unit) {
  const order = unit.order;
  if (order?.type !== 'march') return false;
  const gap = manhattan(unit.x, unit.y, order.x, order.y);
  const taken = state.units.some((other) => other.id !== unit.id && other.x === order.x && other.y === order.y);
  if (gap > 0 && !(taken && gap <= 2)) return false;
  delete unit.order;
  return true;
}

// Send every free fighting company to the same ground, each to its own tile, all at the
// pace of the slowest foot soldier so the line arrives together. Siege crews follow as
// best they can. A leader already on the road there keeps its goal and slows to match.
// `only` limits the march to the named companies, for callers that keep some back.
export function armyMarch(state, leaderId, x, y, only = null) {
  const leader = state.units.find((unit) => unit.id === leaderId && unit.faction === 'olundar');
  if (!leader) return { ok: false, reason: 'No controllable unit selected.' };
  if (!knownGround(state, leader, x, y)) return { ok: false, reason: 'No known road leads there.' };
  const foes = visibleFoes(state, leader);
  const ahead = leader.order?.type === 'march' && leader.order.x === x && leader.order.y === y ? leader : null;
  const army = state.units
    .filter((unit) => unit.faction === 'olundar' && !['engineer', 'scout'].includes(unit.type) && !unit.hasActed && !unit.moved && unit !== ahead)
    .filter((unit) => unit.order?.type !== 'sentry' && (!only || only.includes(unit.id)))
    .filter((unit) => !foes.some((foe) => manhattan(foe.x, foe.y, unit.x, unit.y) <= threatReach(foe)))
    .sort((a, b) => manhattan(a.x, a.y, x, y) - manhattan(b.x, b.y, x, y));
  if (!army.length) return { ok: false, reason: 'No free company can march.' };
  const foot = [...army, ...(ahead ? [ahead] : [])].filter((unit) => !UNIT_TYPES[unit.type].tags.includes('siege')).map((unit) => UNIT_TYPES[unit.type].move);
  const pace = foot.length ? Math.min(...foot) : undefined;
  const goals = [];
  for (let ring = 0; ring <= 6 && goals.length < army.length + 1; ring += 1) {
    for (let dy = -ring; dy <= ring; dy += 1) {
      for (const dx of ring === Math.abs(dy) ? [0] : [Math.abs(dy) - ring, ring - Math.abs(dy)]) {
        const spot = { x: x + dx, y: y + dy };
        if (!knownGround(state, leader, spot.x, spot.y)) continue;
        if (state.buildings.some((b) => b.x === spot.x && b.y === spot.y && b.type !== 'road')) continue;
        goals.push(spot);
      }
    }
  }
  if (ahead) {
    const mine = goals.findIndex((spot) => spot.x === x && spot.y === y);
    if (mine >= 0) goals.splice(mine, 1);
  }
  let sent = 0;
  let turns = 0;
  for (const unit of army) {
    const goal = goals.shift();
    if (!goal) break;
    if (goal.x === unit.x && goal.y === unit.y) continue;
    const result = setStandingOrder(state, unit.id, { type: 'march', x: goal.x, y: goal.y, pace });
    if (!result.ok) {
      goals.unshift(goal);
      continue;
    }
    sent += 1;
    turns = Math.max(turns, result.turns);
  }
  if (!sent) return { ok: false, reason: 'No free company can march there.' };
  if (ahead && pace) {
    ahead.order = { ...ahead.order, pace };
    turns = Math.max(turns, planMarch(state, ahead, x, y)?.turns || 0);
  }
  addMessage(state, `${sent} ${sent === 1 ? 'company sets' : 'companies set'} out for ${x},${y}.`, 'info');
  return { ok: true, sent, turns, reason: `${sent} ${sent === 1 ? 'company marches' : 'companies march'} for ${x},${y}: about ${turns} turn${turns === 1 ? '' : 's'}.` };
}

// Carry every standing order one leg forward. Runs as the player ends the turn.
export function advanceStandingOrders(state) {
  const units = state.units.filter((unit) => unit.faction === 'olundar' && unit.order && !unit.hasActed);
  const rank = (unit) => (unit.order.type === 'march' ? manhattan(unit.x, unit.y, unit.order.x, unit.order.y) : 0);
  for (const unit of units.sort((a, b) => rank(a) - rank(b))) {
    const order = unit.order;
    if (order.type === 'sentry') {
      restoreOrder(unit, order, fortifyUnit(state, unit.id, { quiet: true }));
      continue;
    }
    if (!canStillMove(unit)) continue;
    const leg = order.type === 'explore' ? exploreLeg(state, unit) : marchLeg(state, unit);
    if (leg?.done) unit.order = { ...order, done: true };
    else if (!leg) unit.order = { ...order, stuck: (order.stuck || 0) + 1 };
  }
}

// At dawn, companies that arrived, ran out of road, or have a foe close by drop their
// standing order and wait for the player. Returns why each one halted.
export function wakeStandingOrders(state) {
  const halts = [];
  const halt = (unit, text, tone = 'info') => {
    delete unit.order;
    halts.push({ unitId: unit.id, text: `${unit.name} ${text}`, tone });
    addMessage(state, `${unit.name} ${text}`, tone);
  };
  for (const unit of state.units) {
    if (unit.faction !== 'olundar' || !unit.order) continue;
    const order = unit.order;
    const near = nearestFoe(visibleFoes(state, unit), unit.x, unit.y);
    const reach = near ? Math.max(order.type === 'sentry' ? SENTRY_WAKE_RANGE : MARCH_WAKE_RANGE, threatReach(near.foe)) : 0;
    if (near && near.distance <= reach) {
      halt(unit, `halts: ${near.foe.name} is ${near.distance} away.`, 'danger');
    } else if (unit.hp < (order.hp || 0)) {
      halt(unit, 'halts: it was struck in the night.', 'danger');
    } else if (order.done) {
      halt(unit, 'has explored all the safe ground it can reach.');
    } else if (settleArrival(state, unit)) {
      halt(unit, 'has arrived and awaits orders.', 'good');
    } else if ((order.stuck || 0) >= STUCK_LIMIT) {
      halt(unit, 'cannot find a way forward and awaits orders.');
    } else {
      unit.order = { ...order, hp: unit.hp };
    }
  }
  return halts;
}

export function endTurnWithOrders(state) {
  advanceStandingOrders(state);
  endTurn(state);
  return wakeStandingOrders(state);
}
