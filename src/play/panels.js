// Page copy and markup for the title screen, the opening coach, and laurel drafts.
// Pure builders: they read the state and return HTML, and main.js wires the clicks.
import { BUILDING_TYPES, CAPTAIN_TRAITS, LAURELS, UNIT_TYPES } from '../content.js';
import { LAUREL_REASONS, LAUREL_SCHOOLS, ownedLaurels, pendingLaurel } from '../laurels.js';
import { formatCost, getFirstTurnsGuide, getIronRoute } from '../rules.js';

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function titleHtml(resume) {
  const spots = (types) => types.map((frame) => `<span class="title-figure" style="--frame:${frame}"></span>`).join('');
  return `
    <section class="dialog title-card" role="dialog" aria-modal="true" aria-labelledby="titleName">
      <div class="title-scene" aria-hidden="true">
        <div class="title-host living">${spots([1, 2, 3])}</div>
        <div class="title-host dead">${spots([7, 10, 8])}</div>
      </div>
      <div class="title-words">
        <h1 id="titleName">Olundar</h1>
        <p class="title-tag">The dead have a king. The living have you.</p>
        <p class="title-brief">Raise legions, find the last free peoples, and break the Bone Portal before Vorgath's marches bury the valley.</p>
      </div>
      <div class="title-actions">
        ${resume ? `<button type="button" class="primary" data-title="continue">Continue · ${escapeHtml(resume.name)}, turn ${escapeHtml(resume.turn)}</button>` : ''}
        <button type="button" ${resume ? '' : 'class="primary" '}data-title="begin">${resume ? 'Start over from turn 1' : 'Take command'}</button>
        <button type="button" data-title="new">New campaign…</button>
        <button type="button" data-title="load">Load</button>
        <button type="button" data-title="guide">How to play</button>
      </div>
      ${resume ? '' : '<p class="muted title-hint">Take command starts on Standard, which is a hard first war. New campaign offers Chronicle, a gentler one.</p>'}
    </section>
  `;
}

export function laurelDraftHtml(state) {
  const offer = pendingLaurel(state);
  if (!offer) return '';
  const cause = offer.reason === 'captain' && offer.detail ? `${offer.detail} has fallen` : LAUREL_REASONS[offer.reason];
  return `
    <section class="dialog laurel-draft" role="dialog" aria-modal="true" aria-labelledby="laurelTitle">
      <p class="laurel-cause">${escapeHtml(cause)}</p>
      <h2 id="laurelTitle">Choose a laurel</h2>
      <p class="muted">It lasts the whole campaign.${offer.waiting > 1 ? ` ${offer.waiting} are waiting.` : ''}</p>
      <div class="laurel-hand">
        ${offer.choices.map((laurel) => `
          <button type="button" class="laurel-pick ${laurel.school}" data-laurel="${laurel.id}">
            <span class="laurel-seal" aria-hidden="true">${laurel.icon}</span>
            <span class="laurel-body">
              <b>${escapeHtml(laurel.name)}</b>
              <small class="laurel-school">${escapeHtml(LAUREL_SCHOOLS[laurel.school])}</small>
              <span>${escapeHtml(laurel.text)}</span>
              <em>${escapeHtml(laurel.tip)}</em>
            </span>
          </button>
        `).join('')}
      </div>
      <button type="button" data-close="1">Decide later</button>
    </section>
  `;
}

export function laurelBanner(state) {
  const offer = pendingLaurel(state);
  if (!offer || state.status !== 'playing') return '';
  return `
    <section class="card laurel-banner">
      <p><b>${offer.waiting > 1 ? `${offer.waiting} laurels wait` : 'A laurel waits'}.</b> Pick a lasting strength for the legions.</p>
      <button type="button" class="primary" data-cmd="open-laurel">Choose a laurel</button>
    </section>`;
}

export function laurelCard(state) {
  const owned = ownedLaurels(state);
  const slain = state.laurels?.captainsSlain || 0;
  const how = 'Win one at first blood, for the first deadwork you raze, and for every march captain you fell. Captains wear a red crown on the map.';
  return `
    <section class="card" id="laurels">
      <h2>Laurels <small class="muted">(${owned.length}/${Object.keys(LAURELS).length})</small></h2>
      ${owned.length ? `<ul class="laurel-list">${owned.map((laurel) => `
        <li><span class="laurel-seal ${laurel.school}" aria-hidden="true">${laurel.icon}</span><span><b>${escapeHtml(laurel.name)}</b><small>${escapeHtml(laurel.text)}</small></span></li>`).join('')}</ul>` : ''}
      <p class="note">${slain ? `${slain} captain${slain === 1 ? '' : 's'} felled. ` : ''}${how}</p>
    </section>`;
}

export function captainNote(unit) {
  const trait = CAPTAIN_TRAITS[unit.captain?.trait];
  if (!trait) return '';
  return `<p class="note danger">March captain · ${escapeHtml(trait.name)}</p><p class="note">${escapeHtml(trait.text)} Fell it to earn a laurel.</p>`;
}

// The opening coach walks a new commander through the first few orders. Progress is
// read from the campaign itself, so doing a thing any way at all ticks it off.
const COACH_STEPS = {
  scout: { title: 'Send the scout out', text: 'Pick a gold tile to move it, or let it explore on its own.' },
  engineer: { title: 'Put the engineer to work', text: 'Select the engineer, choose a building, then a green site. A farm or lumber camp pays back fastest.' },
  training: { title: 'Train a company', text: 'Open Olundar Prime or the Barracks and queue a unit. It musters in a few turns.' },
  iron: { title: 'Reach for iron', text: '' },
  contact: { title: 'Find a living people', text: 'Three factions hold out beyond the fog. A pact brings trade, shared sight, and aid.' }
};
export const COACH_LAST_TURN = 14;

export function coachStep(state) {
  if (state.status !== 'playing' || state.turn > COACH_LAST_TURN) return null;
  const steps = getFirstTurnsGuide(state).steps.filter((step) => COACH_STEPS[step.id]);
  const index = steps.findIndex((step) => !step.done);
  if (index < 0) return null;
  const step = steps[index];
  return { id: step.id, number: steps.filter((item) => item.done).length + 1, total: steps.length, done: steps.map((item) => item.done), ...COACH_STEPS[step.id], ...(step.id === 'iron' ? { text: getIronRoute(state).advice } : {}) };
}

export function coachCard(step, brief = false) {
  if (!step) return '';
  // Once something is selected its own card matters more, so the tip folds to one line.
  if (brief) {
    return `<p class="coach-line" id="coach"><span>Next: ${escapeHtml(step.title.replace(/^./, (c) => c.toLowerCase()))}</span><button type="button" data-cmd="coach-go" data-step="${step.id}">Show me</button></p>`;
  }
  return `
    <section class="card coach" id="coach">
      <div class="card-head">
        <h3>${escapeHtml(step.title)}</h3>
        <span class="coach-pips" aria-label="${step.number - 1} of ${step.total} opening orders done">${step.done.map((done) => `<i class="${done ? 'done' : ''}"></i>`).join('')}</span>
      </div>
      <p>${escapeHtml(step.text)}</p>
      <div class="demand-actions">
        <button type="button" class="primary" data-cmd="coach-go" data-step="${step.id}">Show me</button>
        <button type="button" data-cmd="coach-off">Hide tips</button>
      </div>
    </section>`;
}

const PLAN_ACTS = new Set(['march', 'build', 'walk', 'train', 'explore']);

function planButton(step, primary) {
  if (!step) return '';
  const cost = step.kind === 'build' ? BUILDING_TYPES[step.type].cost : step.kind === 'train' ? UNIT_TYPES[step.type].cost : null;
  if (PLAN_ACTS.has(step.kind)) return `<button type="button" class="${primary ? 'primary' : ''}" data-cmd="plan-go">${escapeHtml(step.label)}${cost ? ` <small>${escapeHtml(formatCost(cost))}</small>` : ''}</button>`;
  if (step.kind === 'fight') return `<button type="button" class="${primary ? 'primary' : ''}" data-cmd="plan-show">Show me</button>`;
  return '';
}

// The War Plan: the goal, how far along it is, and a button that takes the next step.
export function planCard(plan, { brief = false, hideable = false } = {}) {
  if (!plan) return '';
  if (brief) {
    return `<p class="coach-line plan-line" id="plan"><span><b>${escapeHtml(plan.title)}</b> ${plan.have > plan.need ? plan.have : `${plan.have}/${plan.need}`}</span>${planButton(plan.step, false)}</p>`;
  }
  const share = Math.round(Math.min(1, plan.have / Math.max(1, plan.need)) * 100);
  const place = plan.x === undefined ? '' : `<button type="button" data-cmd="plan-show">Show ${plan.x},${plan.y}</button>`;
  return `
    <section class="card coach plan" id="plan">
      <div class="card-head">
        <h3>${escapeHtml(plan.title)}</h3>
        <small class="muted">War plan</small>
      </div>
      <p class="plan-count"><span class="plan-bar" aria-hidden="true"><i style="width:${share}%"></i></span>${plan.have > plan.need ? plan.have : `${plan.have} of ${plan.need}`} ${escapeHtml(plan.of)}</p>
      ${plan.alarm ? `<p class="bad">${escapeHtml(plan.alarm)}</p>` : ''}
      ${plan.step ? `<p class="plan-step">${escapeHtml(plan.step.text)}</p>` : ''}
      <div class="demand-actions">
        ${planButton(plan.step, true)}
        ${plan.step?.kind === 'fight' ? '' : place}
        ${hideable ? '<button type="button" data-cmd="coach-off">Hide tips</button>' : ''}
      </div>
      ${plan.field ? `<p class="note">${escapeHtml(plan.field)}</p>` : ''}
      <p class="plan-why">${escapeHtml(plan.why)}</p>
    </section>`;
}
