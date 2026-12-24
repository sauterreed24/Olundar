// Laurels: permanent campaign boons drafted one of three at a time. The first blood
// of the war, every march captain that falls, and the first razed deadwork each earn
// a draft. Offers are seeded, so a replayed campaign is dealt the same hands.
import { LAURELS } from './content.js';
import { makeRng } from './map.js';

export const LAURELS_PER_OFFER = 3;

export const LAUREL_REASONS = {
  firstBlood: 'First blood of the war',
  captain: 'A march captain falls',
  stronghold: 'A deadwork lies in ruin'
};

export const LAUREL_SCHOOLS = { legion: 'The Legion', valley: 'The Valley', sun: 'The Sun' };

export function normalizeLaurels(state) {
  const raw = state.laurels && typeof state.laurels === 'object' ? state.laurels : {};
  const owned = [...new Set(Array.isArray(raw.owned) ? raw.owned : [])].filter((id) => LAURELS[id]);
  const pending = (Array.isArray(raw.pending) ? raw.pending : [])
    .filter((offer) => offer && Array.isArray(offer.options))
    .map((offer) => ({
      reason: LAUREL_REASONS[offer.reason] ? offer.reason : 'captain',
      detail: typeof offer.detail === 'string' ? offer.detail.slice(0, 80) : '',
      options: [...new Set(offer.options)].filter((id) => LAURELS[id] && !owned.includes(id)).slice(0, LAURELS_PER_OFFER)
    }))
    .filter((offer) => offer.options.length);
  state.laurels = {
    owned,
    pending,
    offered: Math.max(0, Math.floor(Number(raw.offered) || 0)),
    firstBlood: Boolean(raw.firstBlood),
    stronghold: Boolean(raw.stronghold),
    captainsSlain: Math.max(0, Math.floor(Number(raw.captainsSlain) || 0))
  };
  return state.laurels;
}

function laurelsOf(state) {
  return state.laurels || normalizeLaurels(state);
}

export function hasLaurel(state, id, faction = 'olundar') {
  return faction === 'olundar' && Boolean(state.laurels?.owned?.includes(id));
}

export function ownedLaurels(state) {
  return laurelsOf(state).owned.map((id) => LAURELS[id]);
}

export function pendingLaurel(state) {
  const offer = laurelsOf(state).pending[0];
  if (!offer) return null;
  return { ...offer, waiting: state.laurels.pending.length, choices: offer.options.map((id) => LAURELS[id]) };
}

// Deal the hand for one draft: one laurel from each school while they last, so a
// draft is always a choice between kinds of strength.
function dealOptions(state, serial) {
  const { owned } = laurelsOf(state);
  const roll = makeRng(`${state.seed}-laurel-${serial}`);
  const open = Object.values(LAURELS).filter((laurel) => !owned.includes(laurel.id));
  const hand = [];
  for (const school of Object.keys(LAUREL_SCHOOLS)) {
    const pool = open.filter((laurel) => laurel.school === school && !hand.includes(laurel.id));
    if (pool.length) hand.push(pool[Math.floor(roll() * pool.length)].id);
  }
  while (hand.length < Math.min(LAURELS_PER_OFFER, open.length)) {
    const rest = open.filter((laurel) => !hand.includes(laurel.id));
    hand.push(rest[Math.floor(roll() * rest.length)].id);
  }
  return hand.slice(0, LAURELS_PER_OFFER);
}

export function offerLaurel(state, reason, detail = '') {
  const laurels = laurelsOf(state);
  // Never owe more drafts than there are laurels left to win.
  if (laurels.owned.length + laurels.pending.length >= Object.keys(LAURELS).length) return null;
  laurels.offered += 1;
  const offer = { reason, detail, options: dealOptions(state, laurels.offered) };
  laurels.pending.push(offer);
  return offer;
}

export function chooseLaurel(state, laurelId) {
  const laurels = laurelsOf(state);
  const offer = laurels.pending[0];
  if (!offer) return { ok: false, reason: 'No laurel is waiting to be chosen.' };
  if (!offer.options.includes(laurelId)) return { ok: false, reason: 'That laurel is not on offer.' };
  laurels.pending.shift();
  laurels.owned.push(laurelId);
  // A waiting draft dealt before this choice must not offer the same laurel again.
  for (const [index, waiting] of laurels.pending.entries()) {
    if (waiting.options.includes(laurelId)) waiting.options = dealOptions(state, `${laurels.offered}-${index}-${laurels.owned.length}`);
  }
  laurels.pending = laurels.pending.filter((waiting) => waiting.options.length);
  return { ok: true, laurel: LAURELS[laurelId], reason: `${LAURELS[laurelId].name}: ${LAURELS[laurelId].text}` };
}
