// The War Plan: one goal for the whole war and the next concrete step toward it.
//
// getWarPlan reads the campaign and says what stage the war is in, how far along it is,
// and what to do now. followWarPlan carries that step out with the same rule calls the
// dock uses. Both work only from what Olundar can see, and neither keeps notes of its
// own, so the plan always fits the board however the player got there.
import { BUILDING_TYPES, DIFFICULTY_PRESETS, TERRAIN, UNIT_TYPES } from './content.js';
import { manhattan, neighbors4 } from './map.js';
import { armyMarch, exploreGoal, knownGround, marchStride, planMarch, setStandingOrder, visibleFoes, wouldHalt } from './orders.js';
import {
  armCompany,
  armsOf,
  armsOffer,
  bannerStatus,
  canAfford,
  canBuildOn,
  factionBooks,
  getIronRoute,
  isEnemy,
  isRevealed,
  isTileSupplied,
  isVisible,
  startConstruction,
  startTraining,
  tileAt,
  upgradeBuilding,
  upgradeCostFor
} from './rules.js';

export const HOME_GUARD = 2;
const FIT = 0.6; // a company under this share of its health is not counted
const HOME_REACH = 7;
const STRIKE_REACH = 4;
const RELIEF = 4; // companies that set out together to join a host already afield
const HUNGER = 8; // turns of food left at which farms come before companies
const MIN_HOST = 5; // a host on the road with fewer fit companies should turn back

const BUILD_ORDER = [
  ['lumberCamp', 1], ['farm', 2], ['archeryYard', 1], ['mine', 1], ['lumberCamp', 2], ['barracks', 1], ['mine', 2], ['workshop', 1], ['farm', 3],
  ['stable', 1], ['mine', 3], ['watchtower', 2], ['shrine', 1], ['outpost', 1], ['farm', 4], ['mine', 4]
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
  const raid = foesInValley(state, capital);
  const orders = (march) => stepsToTake(march, home, raid);

  const campaigning = afield.length >= MIN_HOST - 1;
  if (!campaigning && fit.length < need && !state.flags.bossSlain) {
    const realm = REALM.reduce((sum, [type, n]) => sum + Math.min(n, count(state, type)), 0);
    const total = REALM.reduce((sum, [, n]) => sum + n, 0);
    if (realm < total) {
      return { id: 'realm', title: 'Build the realm', why: 'Farms feed the legions, an Archery Yard arms them, and a mine pays for steel.', have: realm, need: total, of: 'works', ...orders(null) };
    }
    return { id: 'host', title: 'Raise the host', why: `${need} fit companies can carry the war east and still leave ${HOME_GUARD} at home.`, have: fit.length, need, of: 'fit companies', ...orders(null) };
  }
  if (campaigning && afield.length < MIN_HOST && fit.length < need && !state.flags.bossSlain) {
    const step = marchStep(state, capital, fighters, { x: capital.x, y: capital.y, name: 'home', reach: 3, home: true }, 'Call the host home');
    return { id: 'regroup', title: 'Regroup at home', why: 'Too few fit companies are left afield. Rest them near the walls and refill the ranks.', have: fit.length, need, of: 'fit companies', ...orders(step) };
  }
  const stage = state.flags.bossSlain
    ? { id: 'portal', title: 'Break the Bone Portal', why: 'It pours out dead until it falls. Onagers hit it hardest.' }
    : target?.boss
      ? { id: 'vorgath', title: 'Fell Vorgath', why: 'The Portal cannot fall while he stands. Bring archers and strike him from several sides.' }
      : { id: 'march', title: target ? `March on ${target.name}` : 'Find the enemy', why: target ? 'Every deadwork you raze thins the marches and opens the road to Vorgath.' : 'The marches come from beyond the fog. Find where.' };
  const step = marchStep(state, capital, fighters, target, target ? 'March the host' : 'Send the host out');
  return { ...stage, have: afield.length, need: Math.max(MIN_HOST, need - HOME_GUARD), of: 'companies afield', x: target?.x, y: target?.y, ...orders(step) };
}

// The march comes first, then the work at home, which never stops for a campaign. `alarm`
// warns of foes near the capital, and `field` tells how the host fares while the button is
// busy with something else.
function stepsToTake(march, home, raid) {
  const alarm = raid.length ? { kind: 'fight', text: `${raid.length === 1 ? 'A foe is' : `${raid.length} foes are`} in the valley. Strike before you end the turn.`, x: raid[0].x, y: raid[0].y } : null;
  if (march?.kind === 'march') return { step: march, alarm: alarm?.text };
  if (home.kind !== 'wait') return { step: home, alarm: alarm?.text, field: march?.text };
  return alarm ? { step: alarm, field: march?.text } : { step: march || home };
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
// three more behind. A company on an errand of the player's own is never taken for guard.
export function homeGuard(state, capital, fighters) {
  const posted = (unit) => unit.order?.type === 'sentry' && manhattan(unit.x, unit.y, capital.x, capital.y) <= HOME_REACH;
  return fighters
    .filter((unit) => !UNIT_TYPES[unit.type].tags.includes('siege') && (!unit.order || unit.order.type === 'sentry'))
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
  // A company with a foe close by has a fight on its hands, and dawn would halt its march.
  const foes = fighters.length ? visibleFoes(state, fighters[0]) : [];
  const held = (unit) => wouldHalt(state, unit, foes);
  // New companies leave together, and only from a quiet valley: a lone recruit on the road
  // is a gift to the dead. Whoever the player has sent elsewhere is not waited for.
  const recruits = target?.home ? [] : host.filter((unit) => isHome(unit) && !unit.order);
  const waiting = recruits.filter(idle);
  const besieged = foesInValley(state, capital).length > 0;
  const group = abroad.length >= MIN_HOST - 1 ? RELIEF : hostGoal(state) - HOME_GUARD;
  const party = Math.max(RELIEF, Math.min(group, recruits.length));
  const relief = !besieged && waiting.length >= party ? waiting : [];
  // The van waits for the main body, so the host arrives as one.
  const depth = abroad.map(gap).sort((a, b) => a - b);
  const body = depth.length ? depth[Math.floor(depth.length / 2)] : 0;
  const moving = abroad.filter((unit) => idle(unit) && gap(unit) >= body - 4);
  const ready = [...moving, ...relief].filter((unit) => gap(unit) > reach + 1 && !held(unit)).sort((a, b) => gap(a) - gap(b));
  const camp = ready.length ? campGround(state, ready[0], goal, reach) : null;
  // Whoever already stands at the camp has nowhere nearer to go.
  const free = camp ? ready.filter((unit) => manhattan(unit.x, unit.y, camp.x, camp.y) > 2) : [];
  if (!free.length) {
    if (target?.home && there.length) return { kind: 'wait', text: `${companies(there.length, 'is', 'are')} home. Rest them until the ranks are full.` };
    if (there.length >= 3 && target) return { kind: 'fight', text: `${companies(there.length, 'stands', 'stand')} before ${target.name}. Strike.`, x: goal.x, y: goal.y };
    const busy = abroad.filter(held).length;
    if (busy) return { kind: 'wait', text: `${companies(busy, 'has', 'have')} foes close by. Fight them off, then march on.` };
    const going = host.filter((unit) => unit.order?.type === 'march' && manhattan(unit.order.x, unit.order.y, goal.x, goal.y) <= reach + 8).length;
    if (going) return { kind: 'wait', text: `${companies(going, 'is', 'are')} on the road. End the turn to march on.` };
    if (recruits.length) return { kind: 'wait', text: `${waiting.length} of ${party} companies are ready. They set out together${besieged ? ' once the valley is clear' : ''}.` };
    return null;
  }
  const post = guard.filter((unit) => idle(unit) && !held(unit));
  const back = post.filter((unit) => !isHome(unit)).length;
  const stay = guard.filter(isHome).length;
  const hurt = fighters.filter((unit) => !guard.includes(unit) && !isFit(unit) && idle(unit) && !isHome(unit) && !held(unit));
  const also = [stay && `${stay} ${stay === 1 ? 'stays' : 'stay'} on guard`, back && `${back} turn${back === 1 ? 's' : ''} back to guard the walls`, hurt.length && `${hurt.length} wounded walk${hurt.length === 1 ? 's' : ''} home`].filter(Boolean);
  return {
    kind: 'march',
    label,
    text: `${companies(free.length, 'is', 'are')} free to march.${also.length ? ` ${also.join(', ')}.` : ''}`,
    x: camp.x,
    y: camp.y,
    leader: free[0].id,
    host: free.map((unit) => unit.id),
    guard: post.map((unit) => unit.id),
    wounded: hurt.map((unit) => unit.id)
  };
}

function companies(n, one, many) {
  return n === 1 ? `1 company ${one}` : `${n} companies ${many}`;
}

function aWork(type) {
  const { name } = BUILDING_TYPES[type];
  return `${/^[AEIOU]/.test(name) ? 'an' : 'a'} ${name}`;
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

function foesInValley(state, capital) {
  const gap = (unit) => manhattan(unit.x, unit.y, capital.x, capital.y);
  return state.units.filter((unit) => isEnemy(state, 'olundar', unit.faction) && isVisible(state, unit.x, unit.y) && gap(unit) <= HOME_REACH + 1).sort((a, b) => gap(a) - gap(b));
}

// Turns until the granary is empty, or Infinity while it holds.
function turnsOfFood(state) {
  const { income, upkeep } = factionBooks(state);
  const net = (income.food || 0) - (upkeep.food || 0);
  return net >= 0 ? Infinity : Math.floor(state.factions.olundar.resources.food / -net);
}

// What to do at home now: put the engineer to work, then fill the halls.
function homeStep(state, capital, fighters) {
  const lost = !state.buildings.some((b) => b.type === 'portal' && isRevealed(state, b.x, b.y));
  const rider = lost && state.units.find((unit) => ours(unit) && unit.type === 'scout' && idle(unit) && !wouldHalt(state, unit));
  const ride = rider && exploreGoal(state, rider);
  if (ride && !ride.done) return { kind: 'explore', label: 'Send the scout', text: 'Nobody has seen the Bone Portal yet. The scout can ride out and look on its own.', unit: rider.id, x: rider.x, y: rider.y };
  const resources = state.factions.olundar.resources;
  const engineers = state.units.filter((unit) => ours(unit) && unit.type === 'engineer');
  const larder = turnsOfFood(state);
  const hungry = larder < HUNGER;
  const hands = engineers.filter((unit) => idle(unit));
  let saving = null;
  let tries = 0;
  for (const work of wantedWorks(state, capital, engineers, hungry)) {
    if (!canAfford(resources, BUILDING_TYPES[work.type].cost) || !hands.length) {
      saving = work;
      break;
    }
    const step = workStep(state, hands, work);
    if (step) return step;
    // Nobody can reach that site safely this turn, so look at the next work instead.
    tries += 1;
    if (tries >= 4) break;
  }
  const cost = saving ? BUILDING_TYPES[saving.type].cost : {};
  const spare = (price) => Object.entries(price).every(([key, amount]) => (resources[key] || 0) - (cost[key] || 0) >= amount);
  const halls = state.buildings.filter((b) => ours(b) && b.turnsLeft <= 0 && (b.queue?.length || 0) < 2).sort((a, b) => (a.queue?.length || 0) - (b.queue?.length || 0));
  for (const type of trainingWants(state, fighters, engineers, lost)) {
    if (hungry && type !== 'engineer') continue;
    const hall = halls.find((b) => BUILDING_TYPES[b.type].trains?.includes(type));
    if (hall && spare(UNIT_TYPES[type].cost)) {
      return { kind: 'train', label: `Train ${UNIT_TYPES[type].name}`, text: hall.queue?.length ? `${hall.name} can take one more.` : `${hall.name} stands idle.`, building: hall.id, type, x: hall.x, y: hall.y };
    }
  }
  // A higher capital flies another banner, and a deeper mine arms more hands.
  if (!hungry) for (const type of ['city', 'mine']) {
    const hall = state.buildings.find((b) => ours(b) && b.type === type && b.turnsLeft <= 0 && (b.upgraded || 0) < 2);
    if (hall && spare(upgradeCostFor(hall))) return { kind: 'upgrade', label: `Raise ${hall.name}`, text: type === 'city' ? 'A higher tier of the capital flies one more war banner.' : 'A deeper mine yields more iron each turn.', building: hall.id, x: hall.x, y: hall.y, cost: upgradeCostFor(hall) };
  }
  // With the banners full and the halls busy, wood, iron and gold go into the companies' hands.
  const steel = fighters.filter((unit) => armsOffer(state, unit)?.ok && spare(armsOffer(state, unit).cost)).sort((a, b) => armsOf(a) - armsOf(b) || b.hp - a.hp)[0];
  if (steel) return { kind: 'arm', label: `Re-arm ${steel.name}`, text: 'Stores stand idle. Better arms last this company the whole war.', unit: steel.id, x: steel.x, y: steel.y, cost: armsOffer(state, steel).cost };
  if (hungry) return { kind: 'wait', text: `${larder < 1 ? 'The granary is empty' : `Food runs out in ${larder} turn${larder === 1 ? '' : 's'}`}. Raise farms before you train more companies.` };
  const short = Object.entries(cost).filter(([key, amount]) => (resources[key] || 0) < amount).map(([key, amount]) => `${Math.ceil(amount - (resources[key] || 0))} ${key}`);
  if (short.length) return { kind: 'wait', text: `Saving for ${aWork(saving.type)}: ${short.join(' and ')} short.` };
  return { kind: 'wait', text: `${hands.length ? 'There is no safe work for the engineers this turn' : 'The works and halls are busy'}. End the turn when your companies are placed.` };
}

function workStep(state, hands, work) {
  const gap = (unit) => manhattan(unit.x, unit.y, work.x, work.y);
  const { name } = BUILDING_TYPES[work.type];
  const where = `${work.x},${work.y}`;
  for (const hand of [...hands].sort((a, b) => gap(a) - gap(b))) {
    if (gap(hand) === 1) {
      if (canBuildOn(state, work.type, work.x, work.y).ok) return { kind: 'build', label: `Build ${name}`, text: `The engineer stands ready to raise ${aWork(work.type)} at ${where}.`, unit: hand.id, type: work.type, x: work.x, y: work.y };
      continue;
    }
    if (wouldHalt(state, hand)) continue;
    const spot = besideSite(state, hand, work);
    if (!spot || !marchStride(state, hand, spot)) continue;
    return { kind: 'walk', label: 'Send the engineer', text: `Raise ${aWork(work.type)} at ${where}. The engineer is ${gap(hand)} tiles away.`, unit: hand.id, type: work.type, x: work.x, y: work.y, toX: spot.x, toY: spot.y };
  }
  return null;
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
  if (ranks >= hostGoal(state) * plenty || !bannerStatus(state).free) return wants.filter((type) => ['engineer', 'scout'].includes(type));
  const foot = total('legionary') <= total('spearGuard') + 1 ? ['legionary', 'spearGuard'] : ['spearGuard', 'legionary'];
  if (total('archer') < ranks * 0.35) return [...wants, 'archer', ...foot];
  return [...wants, ...foot, ...(total('archer') < ranks * 0.5 ? ['archer'] : [])];
}

// The works worth raising now, most needed first.
function* wantedWorks(state, capital, engineers, hungry) {
  // A site an engineer is already walking to counts as taken care of, unless a free one
  // stands closer.
  const walking = engineers.filter((unit) => unit.order?.type === 'march');
  const gap = (unit, site) => manhattan(unit.x, unit.y, site.x, site.y);
  const nearestFree = (site) => Math.min(Infinity, ...engineers.filter(idle).map((unit) => gap(unit, site)));
  const served = (site) => walking.some((unit) => manhattan(unit.order.x, unit.order.y, site.x, site.y) === 1 && gap(unit, site) <= nearestFree(site));
  if (hungry) {
    const field = homeSite(state, capital, engineers, 'farm');
    if (field && !served(field)) yield { type: 'farm', ...field };
  }
  for (const [type, n] of BUILD_ORDER) {
    if (count(state, type) >= n) continue;
    if (type === 'mine') {
      const route = getIronRoute(state);
      if (route.x === undefined) continue;
      // One outpost at a time: wait for its supply before pushing another.
      if (route.kind === 'outpost' && state.buildings.some((b) => ours(b) && b.type === 'outpost' && b.turnsLeft > 0)) continue;
      if (served(route)) continue;
      yield { type: route.kind, x: route.x, y: route.y };
      continue;
    }
    const site = homeSite(state, capital, engineers, type);
    if (site && !served(site)) yield { type, ...site };
  }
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

// Carry out the plan's next step. The board, the bots, and the checks all come through here.
export function followWarPlan(state) {
  const step = getWarPlan(state)?.step;
  if (!step) return { ok: false, reason: 'The plan has no step to take now.' };
  if (step.kind === 'build') return startConstruction(state, step.unit, step.type, step.x, step.y);
  if (step.kind === 'walk') return setStandingOrder(state, step.unit, { type: 'march', x: step.toX, y: step.toY });
  if (step.kind === 'explore') return setStandingOrder(state, step.unit, { type: 'explore' });
  if (step.kind === 'upgrade') return upgradeBuilding(state, step.building);
  if (step.kind === 'arm') return armCompany(state, step.unit);
  if (step.kind === 'train') return startTraining(state, step.building, step.type);
  if (step.kind === 'march') {
    // The host goes first: if it cannot, nothing else may have changed.
    const result = armyMarch(state, step.leader, step.x, step.y, step.host);
    if (!result.ok) return result;
    for (const id of [...step.guard, ...step.wounded]) {
      const unit = state.units.find((item) => item.id === id);
      if (!unit || !idle(unit)) continue;
      const post = guardPost(state, unit);
      if (post) setStandingOrder(state, id, { type: 'march', x: post.x, y: post.y });
      else if (step.guard.includes(id)) setStandingOrder(state, id, { type: 'sentry' });
    }
    return result;
  }
  return { ok: false, reason: step.text };
}
