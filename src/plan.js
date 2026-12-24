// The War Plan: one goal for the whole war and the next concrete step toward it.
//
// getWarPlan reads the campaign and says what stage the war is in, how far along it is,
// and what to do now. followWarPlan carries that step out with the same rule calls the
// dock uses. Both work only from what Olundar can see, and neither keeps notes of its
// own, so the plan always fits the board however the player got there.
import { BUILDING_TYPES, DIFFICULTY_PRESETS, TERRAIN, UNIT_TYPES } from './content.js';
import { manhattan, neighbors4 } from './map.js';
import { armyMarch, exploreGoal, knownGround, planMarch, setStandingOrder, threatReach, visibleFoes } from './orders.js';
import {
  canAfford,
  canBuildOn,
  getIronRoute,
  isRevealed,
  isTileSupplied,
  isVisible,
  startConstruction,
  startTraining,
  tileAt
} from './rules.js';

export const HOME_GUARD = 3;
const FIT = 0.6; // a company under this share of its health is not counted
const HOME_REACH = 7;
const STRIKE_REACH = 4;
const RELIEF = 4; // companies that set out together to join a host already afield
const MIN_HOST = 5; // a host on the road with fewer fit companies should turn back

const BUILD_ORDER = [
  ['lumberCamp', 1], ['farm', 2], ['lumberCamp', 2], ['archeryYard', 1], ['mine', 1], ['farm', 3], ['barracks', 1], ['watchtower', 2], ['workshop', 1],
  ['shrine', 1], ['farm', 4], ['barracks', 2], ['archeryYard', 2], ['mine', 2], ['lumberCamp', 3], ['farm', 5], ['barracks', 3], ['archeryYard', 3]
];
const REALM = [['farm', 2], ['archeryYard', 1], ['mine', 1]];
const WORK_NAMES = { bonePit: 'the Bone Pit', graveForge: 'the Grave Forge', necropolis: 'the Necropolis', portal: 'the Bone Portal' };

const ours = (item) => item.faction === 'olundar';
const isFighter = (unit) => ours(unit) && !['engineer', 'scout'].includes(unit.type);
const isFit = (unit) => unit.hp >= FIT * (unit.maxHp || UNIT_TYPES[unit.type].hp);
const count = (state, type) => state.buildings.filter((b) => ours(b) && b.type === type).length;
const idle = (unit) => !unit.hasActed && !unit.moved && !unit.order;

export function hostGoal(state) {
  return (DIFFICULTY_PRESETS[state.campaign?.difficultyId] || DIFFICULTY_PRESETS.standard).host || 11;
}

export function getWarPlan(state) {
  const capital = state.buildings.find((b) => ours(b) && b.type === 'city');
  if (state.status !== 'playing' || !capital) return null;
  const fighters = state.units.filter(isFighter);
  const fit = fighters.filter(isFit);
  const far = (unit) => manhattan(unit.x, unit.y, capital.x, capital.y) > HOME_REACH;
  const afield = fit.filter(far);
  const need = hostGoal(state);
  const target = warTarget(state, capital);
  const home = homeStep(state, capital, fighters);

  const campaigning = afield.length >= MIN_HOST - 1;
  if (!campaigning && fit.length < need && !state.flags.bossSlain) {
    const realm = REALM.reduce((sum, [type, n]) => sum + Math.min(n, count(state, type)), 0);
    const total = REALM.reduce((sum, [, n]) => sum + n, 0);
    if (realm < total) {
      return { id: 'realm', title: 'Build the realm', why: 'Farms feed the legions, an Archery Yard arms them, and a mine pays for steel.', have: realm, need: total, of: 'works', step: home };
    }
    return { id: 'host', title: 'Raise the host', why: `${need} fit companies can carry the war east and still leave ${HOME_GUARD} at home.`, have: fit.length, need, of: 'fit companies', step: home };
  }
  if (campaigning && afield.length < MIN_HOST && fit.length < need && !state.flags.bossSlain) {
    const step = marchStep(state, capital, fighters, { x: capital.x, y: capital.y, name: 'home', reach: 3 }, 'Call the host home');
    return { id: 'regroup', title: 'Regroup at home', why: 'Too few fit companies are left afield. Rest them near the walls and refill the ranks.', have: fit.length, need, of: 'fit companies', ...orders(step, home) };
  }
  const stage = state.flags.bossSlain
    ? { id: 'portal', title: 'Break the Bone Portal', why: 'It pours out dead until it falls. Onagers hit it hardest.' }
    : target?.boss
      ? { id: 'vorgath', title: 'Fell Vorgath', why: 'The Portal cannot fall while he stands. Bring archers and strike him from several sides.' }
      : { id: 'march', title: target ? `March on ${target.name}` : 'Find the enemy', why: target ? 'Every deadwork you raze thins the marches and opens the road to Vorgath.' : 'The marches come from beyond the fog. Find where.' };
  const step = marchStep(state, capital, fighters, target, target ? 'March the host' : 'Send the host out');
  return { ...stage, have: afield.length, need: Math.max(MIN_HOST, need - HOME_GUARD), of: 'companies afield', x: target?.x, y: target?.y, ...orders(step, home) };
}

// The march comes first, then the work at home, which never stops for a campaign. `field`
// tells how the host fares while the button is busy with something else.
function orders(march, home) {
  if (march?.kind === 'march') return { step: march };
  if (home.kind !== 'wait') return { step: home, field: march?.text };
  return { step: march || home };
}

// The nearest deadwork Olundar knows of. The Portal stands for Vorgath, who keeps to it.
function warTarget(state, capital) {
  const known = state.buildings.filter((b) => b.faction === 'dead' && WORK_NAMES[b.type] && isRevealed(state, b.x, b.y));
  const portal = known.find((b) => b.type === 'portal');
  const boss = state.units.find((unit) => unit.type === 'lichBoss' && isVisible(state, unit.x, unit.y));
  if (state.flags.bossSlain) return portal ? { x: portal.x, y: portal.y, name: WORK_NAMES.portal, reach: STRIKE_REACH } : null;
  const work = known.filter((b) => b !== portal).sort((a, b) => manhattan(a.x, a.y, capital.x, capital.y) - manhattan(b.x, b.y, capital.x, capital.y))[0];
  const seat = boss || portal;
  if (seat && (!work || manhattan(work.x, work.y, capital.x, capital.y) + 6 >= manhattan(seat.x, seat.y, capital.x, capital.y))) {
    return { x: seat.x, y: seat.y, name: 'Vorgath', boss: true, reach: STRIKE_REACH };
  }
  return work ? { x: work.x, y: work.y, name: WORK_NAMES[work.type], reach: STRIKE_REACH } : null;
}

// Companies already standing sentry near home keep the post, or each new march would leave
// three more behind.
export function homeGuard(state, capital, fighters) {
  const posted = (unit) => unit.order?.type === 'sentry' && manhattan(unit.x, unit.y, capital.x, capital.y) <= HOME_REACH;
  return fighters
    .filter((unit) => !UNIT_TYPES[unit.type].tags.includes('siege'))
    .sort((a, b) => Number(posted(b)) - Number(posted(a)) || manhattan(a.x, a.y, capital.x, capital.y) - manhattan(b.x, b.y, capital.x, capital.y) || (a.id < b.id ? -1 : 1))
    .slice(0, HOME_GUARD);
}

function marchStep(state, capital, fighters, target, label) {
  const goal = target || farthestKnown(state, capital);
  if (!goal) return null;
  const reach = target?.reach ?? 1;
  const guard = homeGuard(state, capital, fighters);
  const gap = (unit) => manhattan(unit.x, unit.y, goal.x, goal.y);
  const isHome = (unit) => manhattan(unit.x, unit.y, capital.x, capital.y) <= HOME_REACH;
  const host = fighters.filter((unit) => !guard.includes(unit) && isFit(unit));
  const there = host.filter((unit) => gap(unit) <= reach + 1);
  const abroad = host.filter((unit) => !isHome(unit));
  // New companies leave together, and only from a quiet valley: a lone recruit on the
  // road is a gift to the dead.
  const waiting = host.filter((unit) => isHome(unit) && idle(unit));
  const besieged = deadInValley(state, capital).length > 0;
  const group = abroad.length >= MIN_HOST - 1 ? RELIEF : hostGoal(state) - HOME_GUARD;
  const relief = !besieged && waiting.length >= Math.min(group, host.length) ? waiting : [];
  // A company within a foe's reach has a fight on its hands, and the army march skips it.
  const foes = fighters.length ? visibleFoes(state, fighters[0]) : [];
  const held = (unit) => foes.some((foe) => manhattan(foe.x, foe.y, unit.x, unit.y) <= threatReach(foe));
  // The van waits for the main body, so the host arrives as one.
  const depth = abroad.map(gap).sort((a, b) => a - b);
  const body = depth.length ? depth[Math.floor(depth.length / 2)] : 0;
  const moving = abroad.filter((unit) => idle(unit) && gap(unit) > reach + 1 && gap(unit) >= body - 4);
  const ready = [...moving, ...relief.filter((unit) => gap(unit) > reach + 1)].filter((unit) => !held(unit));
  const camp = ready.length ? campGround(state, [...ready].sort((a, b) => gap(a) - gap(b))[0], goal, reach) : null;
  // Whoever already stands at the camp has nowhere nearer to go.
  const free = camp ? ready.filter((unit) => manhattan(unit.x, unit.y, camp.x, camp.y) > 2) : [];
  if (!free.length) {
    if (there.length >= 3 && target) return { kind: 'fight', text: `${there.length} companies stand before ${target.name}. Strike.`, x: goal.x, y: goal.y };
    const busy = host.filter(held).length;
    if (busy) return { kind: 'wait', text: `${busy} ${busy === 1 ? 'company has' : 'companies have'} the dead close by. Fight them off, then march on.` };
    const going = host.filter((unit) => unit.order?.type === 'march').length;
    return going ? { kind: 'wait', text: `${going} ${going === 1 ? 'company is' : 'companies are'} on the road. End the turn to march on.` } : null;
  }
  return {
    kind: 'march',
    label,
    text: `${free.length} ${free.length === 1 ? 'company is' : 'companies are'} free to march. ${guard.length} stay behind on sentry.`,
    x: camp.x,
    y: camp.y,
    leader: [...free].sort((a, b) => gap(a) - gap(b))[0].id,
    host: free.map((unit) => unit.id),
    guard: guard.map((unit) => unit.id)
  };
}

// Open, known ground just short of the target, on the host's side of it.
function campGround(state, lead, goal, reach) {
  const spots = [];
  for (let dy = -reach - 2; dy <= reach + 2; dy += 1) {
    for (let dx = -reach - 2; dx <= reach + 2; dx += 1) {
      const x = goal.x + dx;
      const y = goal.y + dy;
      const gap = Math.abs(dx) + Math.abs(dy);
      if (gap > reach + 2 || !knownGround(state, lead, x, y)) continue;
      if (state.buildings.some((b) => b.x === x && b.y === y && b.type !== 'road')) continue;
      spots.push({ x, y, score: Math.abs(gap - reach) * 3 + manhattan(x, y, lead.x, lead.y) * 0.5 + (tileAt(state, x, y).terrain === 'blight' ? 4 : 0) });
    }
  }
  spots.sort((a, b) => a.score - b.score);
  return spots.slice(0, 6).find((spot) => planMarch(state, lead, spot.x, spot.y)) || edgeOfFog(state, lead, goal);
}

// No known road reaches the target, so march to the known ground closest to it and let the
// host open the rest of the way as it goes.
function edgeOfFog(state, lead, goal) {
  const start = { x: lead.x, y: lead.y, gap: manhattan(lead.x, lead.y, goal.x, goal.y) };
  let best = start;
  const seen = new Set([`${lead.x},${lead.y}`]);
  const queue = [start];
  for (let head = 0; head < queue.length; head += 1) {
    for (const next of neighbors4(queue[head].x, queue[head].y)) {
      const id = `${next.x},${next.y}`;
      if (seen.has(id) || !knownGround(state, lead, next.x, next.y)) continue;
      seen.add(id);
      const spot = { x: next.x, y: next.y, gap: manhattan(next.x, next.y, goal.x, goal.y) };
      queue.push(spot);
      if (spot.gap < best.gap && !state.buildings.some((b) => b.x === spot.x && b.y === spot.y && b.type !== 'road')) best = spot;
    }
  }
  return best !== start && planMarch(state, lead, best.x, best.y) ? { x: best.x, y: best.y } : null;
}

// The far edge of the known land, so a host with no target opens new ground.
function farthestKnown(state, capital) {
  let best = null;
  for (const tile of state.map.tiles) {
    if (!isRevealed(state, tile.x, tile.y) || !TERRAIN[tile.terrain].passable) continue;
    if (!neighbors4(tile.x, tile.y).some((n) => tileAt(state, n.x, n.y) && !isRevealed(state, n.x, n.y))) continue;
    const gap = manhattan(tile.x, tile.y, capital.x, capital.y) + (tile.blight ? 6 : 0);
    if (!best || gap > best.gap) best = { x: tile.x, y: tile.y, gap };
  }
  return best;
}

function deadInValley(state, capital) {
  const gap = (unit) => manhattan(unit.x, unit.y, capital.x, capital.y);
  return state.units.filter((unit) => unit.faction === 'dead' && isVisible(state, unit.x, unit.y) && gap(unit) <= HOME_REACH + 1).sort((a, b) => gap(a) - gap(b));
}

// What to do at home now: put the engineer to work, then fill the halls.
function homeStep(state, capital, fighters) {
  const lost = !state.buildings.some((b) => b.type === 'portal' && isRevealed(state, b.x, b.y));
  const rider = lost && state.units.find((unit) => ours(unit) && unit.type === 'scout' && idle(unit));
  if (rider && !exploreGoal(state, rider)?.done) return { kind: 'explore', label: 'Send the scout', text: 'Nobody has seen the Bone Portal yet. The scout can ride out and look on its own.', unit: rider.id, x: rider.x, y: rider.y };
  const resources = state.factions.olundar.resources;
  const engineers = state.units.filter((unit) => ours(unit) && unit.type === 'engineer');
  const next = nextWork(state, capital, engineers);
  if (next?.x !== undefined && canAfford(resources, BUILDING_TYPES[next.type].cost)) {
    const hand = engineers.filter(idle).sort((a, b) => manhattan(a.x, a.y, next.x, next.y) - manhattan(b.x, b.y, next.x, next.y))[0];
    if (hand) {
      const name = BUILDING_TYPES[next.type].name;
      const near = manhattan(hand.x, hand.y, next.x, next.y) === 1;
      const spot = near ? null : besideSite(state, hand, next);
      if (near && canBuildOn(state, next.type, next.x, next.y).ok) return { kind: 'build', label: `Build ${name}`, text: `The engineer stands ready to raise a ${name} at ${next.x},${next.y}.`, unit: hand.id, type: next.type, x: next.x, y: next.y };
      if (spot) return { kind: 'walk', label: 'Send the engineer', text: `Raise a ${name} at ${next.x},${next.y}. The engineer is ${manhattan(hand.x, hand.y, next.x, next.y)} tiles away.`, unit: hand.id, type: next.type, x: next.x, y: next.y, toX: spot.x, toY: spot.y };
    }
  }
  const reserve = next ? BUILDING_TYPES[next.type].cost : {};
  const spare = (cost) => Object.entries(cost).every(([key, amount]) => (resources[key] || 0) - (next?.x !== undefined ? reserve[key] || 0 : 0) >= amount);
  const halls = state.buildings.filter((b) => ours(b) && b.turnsLeft <= 0 && (b.queue?.length || 0) < 2).sort((a, b) => (a.queue?.length || 0) - (b.queue?.length || 0));
  const wants = trainingWants(state, fighters, engineers, lost);
  for (const type of wants) {
    const hall = halls.find((b) => BUILDING_TYPES[b.type].trains?.includes(type));
    if (hall && spare(UNIT_TYPES[type].cost)) {
      return { kind: 'train', label: `Train ${UNIT_TYPES[type].name}`, text: hall.queue?.length ? `${hall.name} can take one more.` : `${hall.name} stands idle.`, building: hall.id, type, x: hall.x, y: hall.y };
    }
  }
  const near = deadInValley(state, capital);
  if (near.length) return { kind: 'fight', text: `${near.length} of the dead ${near.length === 1 ? 'is' : 'are'} in the valley. Strike before you end the turn.`, x: near[0].x, y: near[0].y };
  if (next && !canAfford(resources, BUILDING_TYPES[next.type].cost)) {
    const short = Object.entries(reserve).filter(([key, amount]) => (resources[key] || 0) < amount).map(([key, amount]) => `${Math.ceil(amount - (resources[key] || 0))} ${key}`);
    return { kind: 'wait', text: `Saving for a ${BUILDING_TYPES[next.type].name}: ${short.join(' and ')} short.` };
  }
  return { kind: 'wait', text: 'The works and halls are busy. End the turn when your companies are placed.' };
}

function trainingWants(state, fighters, engineers, lost) {
  const queued = (type) => state.buildings.reduce((sum, b) => sum + (ours(b) ? (b.queue || []).filter((entry) => entry.unitType === type).length : 0), 0);
  const total = (type) => fighters.filter((unit) => unit.type === type).length + queued(type);
  const wants = [];
  if (engineers.length + queued('engineer') < 2) wants.push('engineer');
  if (!state.units.some((unit) => ours(unit) && unit.type === 'scout') && !queued('scout') && lost) wants.push('scout');
  const ranks = fighters.length + ['legionary', 'spearGuard', 'archer', 'cavalry', 'onager'].reduce((sum, type) => sum + queued(type), 0);
  if (fighters.length >= 6 && total('onager') < 2 + Math.floor(ranks / 10)) wants.push('onager');
  // Twice the host is plenty until the granaries are full. More only starve and jam the road.
  const plenty = state.factions.olundar.resources.food >= 300 ? 3 : 2;
  if (ranks >= hostGoal(state) * plenty) return wants;
  const foot = total('legionary') <= total('spearGuard') + 1 ? ['legionary', 'spearGuard'] : ['spearGuard', 'legionary'];
  if (total('archer') < ranks * 0.35) return [...wants, 'archer', ...foot];
  return [...wants, ...foot, ...(total('archer') < ranks * 0.5 ? ['archer'] : [])];
}

function nextWork(state, capital, engineers) {
  // A site an engineer is already walking to counts as taken care of, unless a free one
  // stands closer.
  const walking = engineers.filter((unit) => unit.order?.type === 'march');
  const gap = (unit, site) => manhattan(unit.x, unit.y, site.x, site.y);
  const nearestFree = (site) => Math.min(Infinity, ...engineers.filter(idle).map((unit) => gap(unit, site)));
  const served = (site) => walking.some((unit) => manhattan(unit.order.x, unit.order.y, site.x, site.y) === 1 && gap(unit, site) <= nearestFree(site));
  // Stores that pile up win nothing. Turn them into halls that raise companies side by side.
  const stores = state.factions.olundar.resources;
  if (stores.food >= 160 && stores.wood >= 90 && count(state, 'mine')) {
    const hall = ['barracks', 'archeryYard'].sort((a, b) => count(state, a) - count(state, b))[0];
    const site = count(state, hall) < 4 ? homeSite(state, capital, engineers, hall) : null;
    if (site && !served(site)) return { type: hall, ...site };
  }
  for (const [type, n] of BUILD_ORDER) {
    if (count(state, type) >= n) continue;
    if (type === 'mine') {
      const route = getIronRoute(state);
      if (route.x === undefined) continue;
      // One outpost at a time: wait for its supply before pushing another.
      if (route.kind === 'outpost' && state.buildings.some((b) => ours(b) && b.type === 'outpost' && b.turnsLeft > 0)) continue;
      if (served(route)) continue;
      return { type: route.kind, x: route.x, y: route.y };
    }
    const site = homeSite(state, capital, engineers, type);
    if (site && !served(site)) return { type, ...site };
  }
  return null;
}

function homeSite(state, capital, engineers, type) {
  const hand = engineers.find(idle) || engineers[0] || capital;
  let best = null;
  for (let y = capital.y - 9; y <= capital.y + 9; y += 1) {
    for (let x = capital.x - 9; x <= capital.x + 9; x += 1) {
      const gap = manhattan(x, y, capital.x, capital.y);
      // The ring beside the city stays open so new companies can muster.
      if (gap < 2 || gap > 9 || (type === 'watchtower' && gap > 3)) continue;
      const tile = tileAt(state, x, y);
      if (!tile || tile.road || !canBuildOn(state, type, x, y).ok || !isTileSupplied(state, x, y)) continue;
      const score = gap * 0.6 + manhattan(x, y, hand.x, hand.y) * 0.5;
      if (!best || score < best.score) best = { x, y, score };
    }
  }
  return best && { x: best.x, y: best.y };
}

function besideSite(state, hand, site) {
  return neighbors4(site.x, site.y)
    .filter((spot) => knownGround(state, hand, spot.x, spot.y) && !state.units.some((unit) => unit !== hand && unit.x === spot.x && unit.y === spot.y && isVisible(state, spot.x, spot.y)) && !state.buildings.some((b) => b.x === spot.x && b.y === spot.y && b.type !== 'road'))
    .map((spot) => ({ ...spot, plan: planMarch(state, hand, spot.x, spot.y) }))
    .filter((spot) => spot.plan)
    .sort((a, b) => a.plan.turns - b.plan.turns)[0] || null;
}

// A guard caught afield walks home before it stands sentry.
function guardPost(state, unit) {
  const capital = state.buildings.find((b) => ours(b) && b.type === 'city');
  if (!capital || manhattan(unit.x, unit.y, capital.x, capital.y) <= HOME_REACH) return null;
  return campGround(state, unit, capital, 2);
}

// The badly hurt walk back to the walls while the rest press on.
function sendWoundedHome(state) {
  for (const unit of state.units.filter((item) => isFighter(item) && !isFit(item) && idle(item))) {
    const post = guardPost(state, unit);
    if (post) setStandingOrder(state, unit.id, { type: 'march', x: post.x, y: post.y });
  }
}

// Carry out the plan's next step. The board, the bots, and the checks all come through here.
export function followWarPlan(state) {
  const step = getWarPlan(state)?.step;
  if (!step) return { ok: false, reason: 'The plan has no step to take now.' };
  if (step.kind === 'build') return startConstruction(state, step.unit, step.type, step.x, step.y);
  if (step.kind === 'walk') return setStandingOrder(state, step.unit, { type: 'march', x: step.toX, y: step.toY });
  if (step.kind === 'explore') return setStandingOrder(state, step.unit, { type: 'explore' });
  if (step.kind === 'train') return startTraining(state, step.building, step.type);
  if (step.kind === 'march') {
    sendWoundedHome(state);
    for (const id of step.guard) {
      const unit = state.units.find((item) => item.id === id);
      if (!unit || unit.order?.type === 'sentry') continue;
      const post = guardPost(state, unit);
      setStandingOrder(state, id, post ? { type: 'march', x: post.x, y: post.y } : { type: 'sentry' });
    }
    return armyMarch(state, step.leader, step.x, step.y, step.host);
  }
  return { ok: false, reason: step.text };
}
