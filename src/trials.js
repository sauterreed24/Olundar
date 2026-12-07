// Experimental gameplay trials: off by default so the standard game plays
// identically until the player switches a trial on via ?try=name or the New
// campaign dialog. Trial saves and records are stored under separate keys so
// they never touch normal progress or personal bests.

export const TRIAL_SAVE_SLOTS_KEY = 'olundar.deadwalker.trialSaveSlots';
export const TRIAL_AUTOSAVE_KEY = 'olundar.deadwalker.trialAutosave';
export const TRIAL_RECORDS_KEY = 'olundar.deadwalker.trialRecords';

export const TRIALS = {
  court: {
    id: 'court',
    name: "Vorgath's Court",
    short: 'Vorgath guards the portal',
    summary: 'Vorgath stays within 6 tiles of the Bone Portal instead of wandering west, keeping the Hollow Crown as the final siege climax.'
  },
  raiders: {
    id: 'raiders',
    name: 'Frontier Marches',
    short: 'Marches flank and raid holdings',
    summary: 'From the second march onward, Deadwalker waves rally on northern or southern flank lanes and strike outlying holdings on the way to Olundar Prime.'
  },
  coffers: {
    id: 'coffers',
    name: 'War Coffers',
    short: 'Spend surplus gold, iron & food on war orders',
    summary: 'Unlocks two treasury orders in Council (3-turn cooldown): Forge Sun-Steel (+2 attack this turn for 30 gold, 14 iron) and Emergency Levy (instant Spear Guard at the capital for 30 food, 24 gold).'
  }
};

export const TRIAL_IDS = Object.keys(TRIALS);

export function parseTrialIds(input) {
  if (!input) return [];
  const raw = Array.isArray(input)
    ? input
    : String(input).split(/[,\s+]+/);
  const seen = new Set();
  for (const item of raw) {
    const id = String(item || '').trim();
    if (TRIALS[id]) seen.add(id);
  }
  return TRIAL_IDS.filter((id) => seen.has(id));
}

export function trialsFromSearch(search = '') {
  try {
    const params = new URLSearchParams(search || '');
    const values = params.getAll('try');
    return parseTrialIds(values.join(','));
  } catch {
    return [];
  }
}

export function activeTrials(state) {
  return parseTrialIds(state?.trials);
}

export function hasTrial(state, id) {
  return Array.isArray(state?.trials) && state.trials.includes(id);
}

export function isTrialGame(state) {
  return activeTrials(state).length > 0;
}

export function trialLabel(state) {
  const ids = activeTrials(state);
  if (!ids.length) return '';
  return ids.map((id) => TRIALS[id].name).join(' + ');
}
