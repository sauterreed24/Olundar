// Labels over the war table: strength bars, forecasts, counts, the chart in the corner.
// Drawn flat on the canvas above the scene, so words stay crisp at any zoom.
import { BUILDING_TYPES, MAP_HEIGHT, MAP_WIDTH, UNIT_TYPES } from '../content.js';
import { inBounds } from '../map.js';
import {
  canStillMove, comingCompanySeats, getBarrowRaid, getMarchAssaultVectors, getMarchWaves, homeWatchFor, isEnemy, isRevealed, isVisible, tileAt, unitRank
} from '../rules.js';
import {
  approachFor, artStrike, dawnFromField, hostsReaching, hoverStrike, ironRouteFor, musterGround, musterLabel, planFor, sitePlans, traceMovePath, visibleThreats, yieldLabel
} from '../play/board.js';

const SANS = '"Alegreya Sans", "Segoe UI", system-ui, sans-serif';
const INK = '#2b1a10', IVORY = '#fbf3df', GOLD = '#f2c14e';
const CHART = { plains: '#a3b45c', forest: '#5d7d3f', hills: '#b7a566', mountains: '#8a8177', river: '#3f8290', marsh: '#6f7f49', ruins: '#c0b48c', blight: '#4b3f4d' };
// How tall a company stands on its base, in tiles.
export const tallOf = (unit) => ({ lichBoss: 1.12, cavalry: 0.72, graveKnight: 0.62, scout: 0.7 }[unit.type] || 0.54);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function createOverlay(canvas) {
  const ctx = canvas.getContext('2d');
  const chart = document.createElement('canvas');
  let chartKey = '';
  const box = { x: 0, y: 0, w: 0, h: 0, scale: 4, shown: true };

  function round(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

  function chip(text, x, y, { ink = INK, paper = 'rgba(251, 243, 223, 0.95)', edge = 'rgba(70, 42, 20, 0.55)', size = 13, weight = 700, lift = 0 } = {}) {
    if (!text) return;
    ctx.font = `${weight} ${size}px ${SANS}`;
    const w = ctx.measureText(text).width + size * 0.95, h = size + 6;
    const left = clamp(x - w / 2, 4, canvas.clientWidth - w - 4), top = y - h - lift;
    ctx.fillStyle = paper; round(left, top, w, h, 4); ctx.fill();
    if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = 1; ctx.stroke(); }
    ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, left + w / 2, top + h / 2 + 0.5);
  }

  function dashed(points, color, width, dash = [], offset = 0) {
    if (points.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.setLineDash(dash); ctx.lineDashOffset = offset;
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.strokeStyle = 'rgba(30, 14, 6, 0.55)'; ctx.lineWidth = width + 2.5; ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
    ctx.restore();
  }
  function arrowHead(from, to, color, size) {
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    ctx.save();
    ctx.translate(to.x, to.y); ctx.rotate(angle);
    ctx.beginPath(); ctx.moveTo(size, 0); ctx.lineTo(-size * 0.6, size * 0.72); ctx.lineTo(-size * 0.25, 0); ctx.lineTo(-size * 0.6, -size * 0.72); ctx.closePath();
    ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(30, 14, 6, 0.6)'; ctx.stroke(); ctx.fillStyle = color; ctx.fill();
    ctx.restore();
  }
  // A line lofted over the ground, for shots and threats.
  function loft(a, b, rise) {
    const out = [];
    for (let i = 0; i <= 14; i += 1) { const t = i / 14; out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t - Math.sin(t * Math.PI) * rise }); }
    return out;
  }

  // ---- Company marks: strength, orders, rank -------------------------------------------
  function companyMark(state, unit, frame, { selected, hovered, target, loss }) {
    const actor = frame.actors.get(unit.id);
    if (!actor?.at) return;
    const tall = tallOf(unit);
    const at = frame.project(actor.at.x, actor.at.y + tall + (unit.captain ? 0.12 : 0), actor.at.z);
    const mine = unit.faction === 'olundar';
    const hp = clamp(actor.hp, 0, unit.maxHp), damaged = hp < unit.maxHp;
    const w = unit.type === 'lichBoss' ? 74 : 38, h = 6;
    const showBar = damaged || selected || hovered || target || unit.captain || unit.type === 'lichBoss';
    const x = at.x - w / 2, y = at.y - h;
    if (showBar) {
      ctx.fillStyle = 'rgba(24, 12, 6, 0.86)'; round(x - 2, y - 2, w + 4, h + 4, 3); ctx.fill();
      const part = hp / unit.maxHp, after = clamp((hp - (loss || 0)) / unit.maxHp, 0, 1);
      ctx.fillStyle = mine ? (part > 0.6 ? '#86c34f' : part > 0.3 ? '#e6ab35' : '#dd5230') : isEnemy(state, 'olundar', unit.faction) ? '#d5432f' : '#6fa8d8';
      ctx.fillRect(x, y, w * part, h);
      if (loss) { ctx.fillStyle = `rgba(255, 244, 214, ${0.65 + 0.35 * Math.sin(frame.time / 130)})`; ctx.fillRect(x + w * after, y, w * (part - after), h); }
      ctx.fillStyle = 'rgba(24, 12, 6, 0.6)';
      const ticks = Math.max(1, Math.round(unit.maxHp / 4));
      for (let i = 1; i < ticks; i += 1) ctx.fillRect(x + (w * i) / ticks, y, 1, h);
    }
    let icon = '';
    if (mine && unit.order) icon = { march: 'march', explore: 'eye', sentry: 'shield' }[unit.order.type] || '';
    else if (mine && unit.fortified > 0) icon = 'shield';
    else if (unit.pinned) icon = 'pin';
    if (icon) token(at.x + (showBar ? w / 2 + 11 : 0), y + 3, icon, unit.pinned && !mine ? '#b98cf0' : IVORY);
    const rank = mine ? unitRank(unit) : null;
    if (rank?.attack && (selected || hovered || showBar)) for (let i = 0; i < Math.min(3, rank.attack); i += 1) star(x - 9, y + 3 - i * 8);
    if (unit.arms && (selected || hovered || showBar)) for (let i = 0; i < Math.min(3, unit.arms); i += 1) stud(x + 5 + i * 8, y + 11);
    if ((hovered || unit.type === 'lichBoss') && !selected) chip(unit.captain ? unit.name : `${unit.name}  ${Math.ceil(hp)}/${unit.maxHp}`, at.x, y - 5, mine ? {} : { ink: '#fff', paper: isEnemy(state, 'olundar', unit.faction) ? 'rgba(96, 18, 14, 0.94)' : 'rgba(40, 70, 104, 0.94)', edge: null });
  }
  function stud(x, y) {
    ctx.fillStyle = 'rgba(24,12,6,0.85)'; ctx.beginPath(); ctx.arc(x, y, 4, 0, 6.3); ctx.fill();
    ctx.fillStyle = '#e8f1f7'; ctx.beginPath(); ctx.arc(x, y, 2.4, 0, 6.3); ctx.fill();
  }
  function star(x, y) {
    ctx.save(); ctx.translate(x, y); ctx.beginPath();
    ctx.moveTo(-4.5, 2.5); ctx.lineTo(0, -2.5); ctx.lineTo(4.5, 2.5); ctx.lineWidth = 4.5; ctx.strokeStyle = 'rgba(24,12,6,0.85)'; ctx.stroke(); ctx.lineWidth = 2.4; ctx.strokeStyle = GOLD; ctx.stroke(); ctx.restore();
  }
  function token(x, y, kind, color) {
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(24, 12, 6, 0.86)'; ctx.beginPath(); ctx.arc(0, 0, 8.5, 0, 6.3); ctx.fill();
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
    if (kind === 'march') { ctx.moveTo(-4, 0); ctx.lineTo(3.4, 0); ctx.moveTo(0.4, -3.2); ctx.lineTo(3.8, 0); ctx.lineTo(0.4, 3.2); ctx.stroke(); }
    if (kind === 'eye') { ctx.ellipse(0, 0, 4.8, 3, 0, 0, 6.3); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, 1.5, 0, 6.3); ctx.fill(); }
    if (kind === 'shield') { ctx.moveTo(-3.7, -3.6); ctx.lineTo(3.7, -3.6); ctx.lineTo(3.7, 0.4); ctx.quadraticCurveTo(3, 3.4, 0, 4.6); ctx.quadraticCurveTo(-3, 3.4, -3.7, 0.4); ctx.closePath(); ctx.fill(); }
    if (kind === 'pin') { ctx.moveTo(-3, -3); ctx.lineTo(3, 3); ctx.moveTo(3, -3); ctx.lineTo(-3, 3); ctx.stroke(); }
    ctx.restore();
  }

  // ---- The chart ------------------------------------------------------------------------
  function drawChart(state, options, frame) {
    const { w, h } = frame.size();
    box.shown = h > 500 ? w > 620 || h > 700 : false;
    if (!box.shown) return;
    const across = w < 620 ? 118 : clamp(w * 0.15, 150, 216);
    box.scale = across / MAP_WIDTH; box.w = across; box.h = MAP_HEIGHT * box.scale;
    box.x = w < 620 ? w - box.w - 12 : 16; box.y = w < 620 ? frame.insets.top + 12 : h - box.h - 16 - (frame.insets.chartLift || 0);
    const key = `${state.seed}|${state.turn}|${state.revealed.filter(Boolean).length}|${state.visible.filter(Boolean).length}|${state.buildings.length}|${box.scale}`;
    if (key !== chartKey) {
      chartKey = key;
      chart.width = MAP_WIDTH * 6; chart.height = MAP_HEIGHT * 6;
      const c = chart.getContext('2d');
      c.fillStyle = '#b8966a'; c.fillRect(0, 0, chart.width, chart.height);
      for (let y = 0; y < MAP_HEIGHT; y += 1) for (let x = 0; x < MAP_WIDTH; x += 1) {
        if (!isRevealed(state, x, y)) continue;
        const tile = tileAt(state, x, y);
        c.globalAlpha = 1; c.fillStyle = CHART[tile.terrain] || '#a3b45c'; c.fillRect(x * 6, y * 6, 6, 6);
        if (!isVisible(state, x, y)) { c.globalAlpha = 0.42; c.fillStyle = '#6b5138'; c.fillRect(x * 6, y * 6, 6, 6); }
        if (tile.road) { c.globalAlpha = 0.9; c.fillStyle = '#ece0c0'; c.fillRect(x * 6 + 2, y * 6 + 2, 2.5, 2.5); }
      }
      c.globalAlpha = 1;
    }
    ctx.save();
    ctx.fillStyle = '#2a170d'; round(box.x - 6, box.y - 6, box.w + 12, box.h + 12, 5); ctx.fill();
    ctx.strokeStyle = '#b98a3c'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(chart, box.x, box.y, box.w, box.h);
    ctx.beginPath(); ctx.rect(box.x, box.y, box.w, box.h); ctx.clip();
    const s = box.scale, dot = (x, y, r, color) => { ctx.fillStyle = 'rgba(24,12,6,0.8)'; ctx.beginPath(); ctx.arc(box.x + (x + 0.5) * s, box.y + (y + 0.5) * s, r + 1, 0, 6.3); ctx.fill(); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(box.x + (x + 0.5) * s, box.y + (y + 0.5) * s, r, 0, 6.3); ctx.fill(); };
    for (const b of state.buildings) {
      if (b.type === 'road' || !isRevealed(state, b.x, b.y)) continue;
      const main = b.type === 'city' || b.type === 'portal';
      ctx.fillStyle = b.faction === 'olundar' ? '#fff3d2' : b.faction === 'dead' ? '#c7ff9a' : isEnemy(state, 'olundar', b.faction) ? '#ff7d66' : '#9ccbf0';
      const k = main ? s * 1.7 : s * 0.8;
      ctx.fillRect(box.x + (b.x + 0.5) * s - k / 2, box.y + (b.y + 0.5) * s - k / 2, k, k);
    }
    for (const u of state.units) {
      if (!isVisible(state, u.x, u.y)) continue;
      const color = u.faction === 'olundar' ? (u.hasActed ? '#a07c3c' : '#ffd257') : isEnemy(state, 'olundar', u.faction) ? '#ff4a30' : '#9ccbf0';
      dot(u.x, u.y, u.type === 'lichBoss' ? 3.6 : u.id === options.selectedUnitId ? 3 : 1.9, color);
    }
    for (const wave of getMarchWaves(state)) if (wave.revealed) { ctx.strokeStyle = '#ff4a30'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(box.x + (wave.x + 0.5) * s, box.y + (wave.y + 0.5) * s, 5 + Math.sin(frame.time / 260), 0, 6.3); ctx.stroke(); }
    if (frame.corners.length === 4) {
      ctx.strokeStyle = '#fff6df'; ctx.lineWidth = 1.3; ctx.beginPath();
      frame.corners.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](box.x + p.x * s, box.y + p.z * s)); ctx.closePath(); ctx.stroke();
    }
    ctx.restore();
  }
  function minimapAt(clientX, clientY) {
    if (!box.shown) return null;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((clientX - rect.left - box.x) / box.scale), y = Math.floor((clientY - rect.top - box.y) / box.scale);
    return clientX - rect.left >= box.x && clientY - rect.top >= box.y && inBounds(x, y) ? { x, y } : null;
  }

  // ---- Everything, once a frame ------------------------------------------------------------
  function draw(state, options, frame) {
    const dpr = canvas.width / Math.max(1, canvas.clientWidth);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    if (frame.posed) return;
    const { hover, buildType, art, selectedUnitId, selectedBuildingId } = options;
    const { view, tilePoint, time } = frame;
    const unit = state.units.find((item) => item.id === selectedUnitId) || null;
    const chosenWork = state.buildings.find((item) => item.id === selectedBuildingId) || null;
    const field = view.field;
    const march = -time / 45;

    // Where the dead are heading.
    for (const vector of getMarchAssaultVectors(state).slice(0, 4)) {
      const a = tilePoint(vector.fromX, vector.fromY, 0.1), b = tilePoint(vector.toX, vector.toY, 0.1);
      dashed([a, b], 'rgba(214, 60, 40, 0.75)', 2, [9, 8], march);
    }
    for (const wave of getMarchWaves(state)) {
      if (!wave.revealed) continue;
      ring(frame, wave.x, wave.y, 1.45 + Math.sin(time / 260) * 0.06, 'rgba(226, 62, 40, 0.95)', 2.5, [9, 7]);
      const at = tilePoint(wave.x, wave.y, 1.0);
      chip(`${wave.captain ? `${wave.captain} ` : 'March '}gathers ${wave.gathered}/${wave.size}`, at.x, at.y, { ink: '#ffe3d2', paper: 'rgba(92, 18, 14, 0.95)', edge: null });
    }
    const raid = getBarrowRaid(state);
    if (raid?.revealed) {
      ring(frame, raid.x, raid.y, 0.52 + Math.sin(time / 220) * 0.05, '#8dff86', 2.5, [6, 5]);
      const at = tilePoint(raid.x, raid.y, 0.5);
      chip(raid.turnsLeft <= 1 ? 'Dead rise next turn' : `Dead rise in ${raid.turnsLeft}`, at.x, at.y, { ink: '#d8ffcf', paper: 'rgba(26, 44, 24, 0.95)', edge: null });
    }
    if (options.showPlan !== false) {
      const plan = planFor(state);
      if (Number.isInteger(plan?.x)) { ring(frame, plan.x, plan.y, 0.62, '#ff5a3c', 2.5, [9, 6], march); const at = tilePoint(plan.x, plan.y, -0.02), crowded = state.units.some((u) => u.faction === 'olundar' && Math.abs(u.x - plan.x) + Math.abs(u.y - plan.y) <= 1); if (!crowded) chip('War plan', at.x, at.y + 44, { ink: '#ffe9cf', paper: 'rgba(120, 26, 18, 0.95)', edge: null, size: 12 }); }
      const route = ironRouteFor(state);
      if (route && route.kind !== 'scout' && !buildType) {
        ring(frame, route.x, route.y, 0.5, GOLD, 2, [6, 5]);
        const at = tilePoint(route.x, route.y, 0); chip(route.kind === 'mine' ? 'Mine here for iron' : 'Outpost here, then iron', at.x, at.y + 36, { size: 12 });
      }
    }

    // Threats, routes, and what a click would do.
    if (unit?.faction === 'olundar') for (const foe of visibleThreats(state, unit).slice(0, 5)) dashed(loft(tilePoint(foe.x, foe.y, 0.25), tilePoint(unit.x, unit.y, 0.25), 16), 'rgba(235, 78, 50, 0.85)', 1.8, [4, 6], march);
    const overField = hover && unit && field.has(`${hover.x},${hover.y}`) && !buildType && !art;
    let path = null, costAt = null;
    if (overField) { path = traceMovePath(field, unit, hover.x, hover.y); costAt = hover; }
    else if (!buildType && unit && chosenWork && canStillMove(unit)) { const approach = approachFor(state, unit, chosenWork); if (approach?.path?.length > 1) path = approach.path; }
    else if (view.road?.path?.length > 1) path = view.road.path;
    else if (!hover && !buildType && !art && unit && canStillMove(unit)) { const dawn = dawnFromField(state, unit, field); if (dawn?.path?.length > 1 && unit.type === 'scout') path = dawn.path; }
    if (path?.length > 1) {
      const points = path.map((step) => tilePoint(step.x, step.y, 0.07)), far = path === view.road?.path;
      dashed(points, far ? '#ffe2a0' : '#fff3cf', 3.4, far ? [3, 9] : [], far ? march : 0);
      arrowHead(points[points.length - 2], points[points.length - 1], '#fff3cf', 9);
      if (far && view.road.turns) { const end = points[points.length - 1]; chip(`${view.road.turns} turn${view.road.turns === 1 ? '' : 's'}`, end.x, end.y - 12); }
      if (costAt && hostsReaching(state, unit.faction, costAt.x, costAt.y, unit.id).length) { const end = points[points.length - 1]; chip('In enemy reach', end.x, end.y - 14, { ink: '#fff', paper: 'rgba(158, 34, 22, 0.95)', edge: null }); }
    }

    // Works: what they are doing, and what they give when you look at them.
    const seats = comingCompanySeats(state);
    for (const work of state.buildings) {
      if (work.type === 'road' || !isRevealed(state, work.x, work.y)) continue;
      const hovered = hover?.x === work.x && hover?.y === work.y, chosen = work.id === selectedBuildingId;
      const hit = unit && hovered && !buildType ? hoverStrike(state, unit, work.x, work.y) : null;
      const max = work.maxHp || BUILDING_TYPES[work.type]?.hp || work.hp;
      const top = tilePoint(work.x, work.y, work.type === 'watchtower' || work.type === 'necropolis' || work.type === 'portal' ? 1.05 : 0.62);
      if (work.hp < max || hit) {
        const w = 44, x = top.x - w / 2, y = top.y - 4, part = clamp(work.hp / max, 0, 1);
        ctx.fillStyle = 'rgba(24, 12, 6, 0.86)'; round(x - 2, y - 2, w + 4, 9, 3); ctx.fill();
        ctx.fillStyle = work.faction === 'olundar' ? '#d9b36a' : '#d5432f'; ctx.fillRect(x, y, w * part, 5);
        if (hit) { const lost = clamp(hit.damage / max, 0, part); ctx.fillStyle = 'rgba(255,244,214,0.85)'; ctx.fillRect(x + w * (part - lost), y, w * lost, 5); }
      }
      if (chosen) ring(frame, work.x, work.y, 0.6, '#fff0bd', 2.5);
      if (work.faction === 'olundar') {
        const foot = tilePoint(work.x, work.y, 0), under = foot.y + 40;
        if (work.turnsLeft > 0) chip(`${BUILDING_TYPES[work.type].name}: ${work.turnsLeft} turn${work.turnsLeft === 1 ? '' : 's'}`, foot.x, under, { size: 12 });
        else if (musterLabel(work)) chip(musterLabel(work), foot.x, under, { size: 12, ink: '#4a2c08', paper: 'rgba(250, 218, 140, 0.96)' });
        else if (hovered || chosen) { const gives = yieldLabel(state, work, 3); chip(gives ? `${work.name}  ${gives}` : work.name, foot.x, under); }
      } else if (hovered && !hit) chip(work.name, top.x, top.y - 8, { ink: '#fff', paper: work.faction === 'dead' ? 'rgba(60, 30, 74, 0.95)' : 'rgba(40, 70, 104, 0.94)', edge: null });
      const ground = musterGround(state, work);
      if (ground && isRevealed(state, ground.x, ground.y) && seats.has(work.id) && work.queue[0].turnsLeft <= 1) ring(frame, ground.x, ground.y, 0.4, 'rgba(250, 210, 120, 0.9)', 2, [4, 5]);
    }
    const watch = chosenWork && homeWatchFor(chosenWork);
    if (watch) diamond(frame, chosenWork.x, chosenWork.y, watch.range, 'rgba(250, 210, 120, 0.75)');
    if (unit && art) diamond(frame, unit.x, unit.y, art.range, 'rgba(250, 210, 120, 0.9)');

    if (buildType) for (const plan of sitePlans(state, buildType, view.sites).values()) { const at = tilePoint(plan.x, plan.y, 0); chip(plan.label || 'Open', at.x, at.y + 9, plan.rich ? { paper: 'rgba(255, 220, 130, 0.97)' } : {}); }

    // Companies, then the forecast of a blow.
    const strike = !buildType && unit && hover ? (art ? artStrike(state, unit, hover.x, hover.y) : hoverStrike(state, unit, hover.x, hover.y)) : null;
    const shown = state.units.filter((item) => isVisible(state, item.x, item.y)).sort((a, b) => a.y - b.y);
    for (const item of shown) {
      const hovered = hover?.x === item.x && hover?.y === item.y;
      companyMark(state, item, frame, { selected: item.id === selectedUnitId, hovered, target: false, loss: strike && hovered ? strike.damage : unit && strike?.counter && item.id === unit.id ? strike.counter : 0 });
    }
    if (strike) {
      const a = tilePoint(unit.x, unit.y, 0.3), b = tilePoint(strike.x, strike.y, 0.3), curve = loft(a, b, (UNIT_TYPES[unit.type]?.range || 1) > 1 ? 34 : 6);
      dashed(curve, '#ff5a3c', 3); arrowHead(curve[curve.length - 2], curve[curve.length - 1], '#ff5a3c', 9);
      const top = tilePoint(strike.x, strike.y, 0.95);
      chip(strike.lethal ? 'Destroys it' : strike.label, top.x, top.y - 22, { size: 16, ink: '#fff', paper: strike.lethal ? 'rgba(44, 104, 40, 0.97)' : 'rgba(158, 34, 22, 0.97)', edge: null });
      if (strike.push) { const from = tilePoint(strike.x, strike.y, 0.15), to = tilePoint(strike.push.x, strike.push.y, 0.15); dashed([from, to], '#ffe2a0', 3, [4, 5]); arrowHead(from, to, '#ffe2a0', 8); }
    }

    for (const motion of frame.motions) {
      if (motion.kind !== 'damage' || time < motion.started) continue;
      const t = frame.amountOf(motion, time), at = tilePoint(motion.x, motion.y, 0.62 + (1 - (1 - t) ** 2) * 0.5 + (motion.tone === 'rank' || motion.tone === 'spoils' ? 0.3 : 0));
      const pop = t < 0.1 ? 0.6 + t * 7 : t < 0.2 ? 1.3 - (t - 0.1) * 3 : 1, size = (motion.tone === 'rank' || motion.tone === 'spoils' ? 15 : 25) * pop;
      ctx.save();
      ctx.globalAlpha = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
      ctx.font = `700 ${size}px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(28, 10, 4, 0.9)'; ctx.strokeText(motion.text, at.x, at.y);
      ctx.fillStyle = motion.tone === 'hurt' ? '#ff7a5c' : motion.tone === 'rank' ? GOLD : motion.tone === 'spoils' ? '#ffe39a' : '#ffffff'; ctx.fillText(motion.text, at.x, at.y);
      ctx.restore();
    }
    drawChart(state, options, frame);
  }

  function ring(frame, x, y, radius, color, width, dash = [], offset = 0) {
    const up = frame.footAt(x, y) + 0.04;
    ctx.save(); ctx.beginPath();
    for (let i = 0; i <= 36; i += 1) { const a = (i / 36) * Math.PI * 2, p = frame.project(x + 0.5 + Math.cos(a) * radius, up, y + 0.5 + Math.sin(a) * radius); ctx[i ? 'lineTo' : 'moveTo'](p.x, p.y); }
    ctx.setLineDash(dash); ctx.lineDashOffset = offset; ctx.lineWidth = width + 2; ctx.strokeStyle = 'rgba(28, 12, 5, 0.5)'; ctx.stroke(); ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke(); ctx.restore();
  }
  function diamond(frame, x, y, range, color) {
    const corners = [[0, -range - 0.5], [range + 0.5, 0], [0, range + 0.5], [-range - 0.5, 0]].map(([dx, dy]) => frame.project(x + 0.5 + dx, 0.08, y + 0.5 + dy));
    dashed([...corners, corners[0]], color, 2, [7, 7]);
  }

  // Turn and event banners are real page text, so they can be read by a screen reader.
  let banner = null;
  function showBanner(item) {
    const host = canvas.parentNode;
    setTimeout(() => {
      banner?.remove();
      banner = document.createElement('div');
      banner.className = `table-banner ${item.tone || ''}`;
      const title = document.createElement('strong'); title.textContent = item.title; banner.append(title);
      if (item.subtitle) { const sub = document.createElement('span'); sub.textContent = item.subtitle; banner.append(sub); }
      banner.style.animationDuration = `${item.duration}ms`;
      host.append(banner);
      const mine = banner;
      setTimeout(() => mine.remove(), item.duration);
    }, Math.max(0, item.delay || 0));
  }

  return { draw, minimapAt, banner: showBanner, box };
}
