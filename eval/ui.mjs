#!/usr/bin/env node
// Scripted menu playthrough in a real browser: New, Save, Load, End Turn, restart.
// Needs Chromium + Playwright (preinstalled in the cloud container). Starts its own
// static server on a free port.
//
//   node eval/ui.mjs            # exits non-zero if any step fails
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.log('SKIP ui: playwright is not installed here. Run on a machine with Playwright + Chromium.');
  process.exit(0);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const server = createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.join(root, url === '/' ? 'index.html' : url);
  if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' });
  createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, resolve));
const base = `http://localhost:${server.address().port}/`;

const results = [];
const step = async (name, fn) => {
  try {
    await fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, why: error.message.split('\n')[0] });
  }
};
const assert = (cond, why) => {
  if (!cond) throw new Error(why);
};

// The element a real pointer would hit at the centre of `selector`.
async function hittable(page, selector) {
  return page.$eval(selector, (el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return Boolean(hit && (hit === el || el.contains(hit)));
  });
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForTimeout(1200);

await step('board renders with the turn label', async () => {
  assert((await page.textContent('#turnLabel')).includes('Turn 1'), 'Turn label should read Turn 1.');
});

await step('The title screen opens first and hands over command by pointer', async () => {
  assert(await page.$('#modal:not([hidden]) .title-card'), 'A new visitor should meet the title screen.');
  await page.keyboard.press('Shift+E');
  assert((await page.textContent('#turnLabel')).includes('Turn 1'), 'Shortcuts must not reach the board behind the title screen.');
  assert(await hittable(page, '[data-title="begin"]'), 'Take command should be clickable.');
  await page.click('[data-title="begin"]');
  await page.waitForTimeout(200);
  assert(await page.$eval('#modal', (el) => el.hidden), 'Taking command should close the title screen.');
  assert(await page.$('#coach'), 'The opening coach should offer a first order.');
  await page.click('[data-cmd="coach-go"]');
  await page.waitForTimeout(400);
  assert(/Scout/.test(await page.$eval('.unit-card h2', (el) => el.textContent)), 'The coach should select the scout.');
});

await step('New campaign dialog sits above the board and its buttons can be clicked', async () => {
  await page.click('#newTop');
  await page.waitForSelector('#modal:not([hidden])');
  const buttons = await page.$$('#modal button');
  assert(buttons.length > 0, 'The dialog should offer buttons.');
  assert(await hittable(page, '#modal button'), 'A pointer at the dialog button hits something else (the board is drawn over the dialog).');
});

await step('Starting a new campaign from the dialog works by pointer', async () => {
  const start = await page.$('#modal button.primary, #modal button[data-cmd="start"], #modal button:has-text("Begin"), #modal button:has-text("Start")');
  assert(start, 'The New dialog should have a start button.');
  await start.click({ timeout: 3000 });
  await page.waitForTimeout(600);
  assert(await page.$eval('#modal', (el) => el.hidden), 'The dialog should close after starting.');
});

await step('A fresh map or a typed seed starts a different campaign map', async () => {
  const seedOf = async () => page.evaluate(() => document.querySelector('.toast')?.textContent || '');
  await page.click('#newTop');
  await page.waitForSelector('#modal:not([hidden])');
  await page.selectOption('#modal select[name="map"]', 'fresh');
  await page.click('#modal button.primary');
  await page.waitForTimeout(300);
  const fresh = await seedOf();
  assert(/begun on map founding-/.test(fresh), `A fresh map should draw a new seed, notice was: ${fresh}`);
  await page.click('#newTop');
  await page.waitForSelector('#modal:not([hidden])');
  await page.fill('#modal input[name="seed"]', 'ui check seed');
  await page.click('#modal button.primary');
  await page.waitForTimeout(300);
  assert((await seedOf()).includes('map ui-check-seed'), 'A typed seed should be used as the map seed.');
  await page.click('#newTop');
  await page.waitForSelector('#modal:not([hidden])');
  await page.selectOption('#modal select[name="scenario"]', 'proceduralFrontier');
  assert((await page.$eval('#modal select[name="map"]', (el) => el.value)) === 'fresh', 'Procedural Frontier should default to a fresh map.');
  await page.selectOption('#modal select[name="scenario"]', 'founding');
  await page.click('#modal button.primary');
  await page.waitForTimeout(300);
  assert((await seedOf()).includes('map Olundar-Founding'), 'The default should keep the scenario map.');
});

await step('Undo button reverts an order and Ctrl+S saves', async () => {
  assert(await page.isDisabled('#undoTop'), 'Undo should start disabled.');
  await page.keyboard.press('n');
  await page.waitForTimeout(150);
  await page.keyboard.press('f');
  await page.waitForTimeout(200);
  assert(!(await page.isDisabled('#undoTop')), 'Undo should enable after a command.');
  await page.click('#undoTop');
  await page.waitForTimeout(200);
  assert(await page.isDisabled('#undoTop'), 'Undo should disable once the command is undone.');
  await page.evaluate(() => localStorage.removeItem('olundar.deadwalker.prototype.saveSlots'));
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(200);
  const saved = await page.evaluate(() => localStorage.getItem('olundar.deadwalker.prototype.saveSlots') || '');
  assert(saved.includes('"turn":1'), 'Ctrl+S should save the campaign into save slots.');
});

await step('End turn advances the turn (twice, confirming idle units)', async () => {
  await page.keyboard.press('e');
  await page.keyboard.press('e');
  await page.waitForTimeout(1500);
  assert((await page.textContent('#turnLabel')).includes('Turn 2'), `Expected Turn 2, saw ${await page.textContent('#turnLabel')}.`);
});

await step('Save then Load restores the campaign by pointer', async () => {
  await page.click('#saveTop');
  await page.waitForTimeout(400);
  const modalOpen = await page.$eval('#modal', (el) => !el.hidden);
  if (modalOpen) {
    const confirm = await page.$('#modal button.primary, #modal button:has-text("Save")');
    if (confirm) await confirm.click({ timeout: 3000 });
    await page.waitForTimeout(300);
  }
  await page.keyboard.press('e');
  await page.keyboard.press('e');
  await page.waitForTimeout(1500);
  await page.click('#loadTop');
  await page.waitForSelector('#modal:not([hidden])');
  const slot = await page.$('#modal button[data-slot]');
  assert(slot, 'The Load dialog should list the saved slot.');
  await slot.click({ timeout: 3000 });
  await page.waitForTimeout(800);
  assert((await page.textContent('#turnLabel')).includes('Turn 2'), `Loading should restore Turn 2, saw ${await page.textContent('#turnLabel')}.`);
});

await step('A lost campaign ends on a recap with its cause and a personal record', async () => {
  // A capital one blow from falling, with a grave knight at the gate.
  const doomed = await page.evaluate(async () => {
    const rules = await import('./src/rules.js');
    const state = rules.createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'ui-doomed' });
    const city = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
    city.hp = 1;
    state.flags.gatesHeld = -1; // the gates have already held once
    state.units = state.units.filter((u) => Math.abs(u.x - city.x) + Math.abs(u.y - city.y) > 1);
    rules.addUnit(state, 'graveKnight', 'dead', city.x + 1, city.y);
    return rules.serializeState(state);
  });
  const loadDoomed = async () => {
    await page.evaluate((data) => {
      const slot = { id: 'slot-doomed', name: 'Doomed', savedAt: new Date().toISOString(), turn: 1, status: 'playing', scenarioName: 'Founding', difficultyName: 'Standard', seed: 'ui-doomed', data };
      localStorage.setItem('olundar.deadwalker.prototype.saveSlots', JSON.stringify([slot]));
    }, doomed);
    await page.click('#loadTop');
    await page.waitForSelector('#modal button[data-slot]');
    await page.click('#modal button[data-slot]');
    await page.waitForTimeout(500);
    await page.keyboard.press('e');
    await page.keyboard.press('e');
    await page.waitForTimeout(2500);
    return page.$eval('#dock', (el) => el.innerText);
  };
  await page.evaluate(() => localStorage.removeItem('olundar.deadwalker.records'));
  const first = await loadDoomed();
  assert(/Olundar has fallen/.test(first), 'The dock should say Olundar has fallen.');
  assert(/against Olundar's holdings/.test(first), `The recap should name what brought the capital down: ${first.slice(0, 300)}`);
  assert(/longest stand yet/i.test(first), 'The first defeat should set a personal record.');
  await page.click('text=COUNCIL');
  await page.click('text=FIELD');
  await page.waitForTimeout(200);
  assert(/longest stand yet/i.test(await page.$eval('#dock', (el) => el.innerText)), 'A repaint must keep the new-record line on screen.');
  // An ending seen from another tab must still be recorded.
  await page.evaluate(() => localStorage.removeItem('olundar.deadwalker.records'));
  await page.click('#loadTop');
  await page.waitForSelector('#modal button[data-slot]');
  await page.click('#modal button[data-slot]');
  await page.waitForTimeout(500);
  await page.click('text=LOG');
  await page.keyboard.press('e');
  await page.keyboard.press('e');
  await page.waitForTimeout(2500);
  const stored = await page.evaluate(() => localStorage.getItem('olundar.deadwalker.records'));
  assert(stored && stored.includes('founding:standard'), 'A defeat seen on the Log tab must still be recorded.');
  await page.click('text=FIELD');
  const again = await loadDoomed();
  assert(/Your longest stand in .* is turn 2/.test(again), `A repeat defeat should show the standing record: ${again.slice(0, 300)}`);
});

await step('On desktop and phones every resource readout fits, and the phone dock has room to play', async () => {
  const desktop = await page.evaluate(() => {
    const bar = document.querySelector('#resources').getBoundingClientRect();
    const chips = [...document.querySelectorAll('#resources .res')];
    return { total: chips.length, inView: chips.filter((c) => { const r = c.getBoundingClientRect(); return r.width > 0 && r.left >= bar.left - 0.5 && r.right <= bar.right + 0.5; }).length };
  });
  assert(desktop.total >= 8 && desktop.inView === desktop.total, `Desktop 1280px: only ${desktop.inView} of ${desktop.total} resource readouts fit without scrolling.`);
  const { devices } = require('playwright');
  for (const name of ['iPhone 13', 'Galaxy S8']) {
    const phone = await browser.newContext({ ...devices[name] });
    const tab = await phone.newPage();
    await tab.goto(base, { waitUntil: 'networkidle' });
    await tab.waitForTimeout(600);
    const shown = await tab.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const barH = document.querySelector('.bar')?.getBoundingClientRect().height || 0;
      const dockH = document.querySelector('#dock')?.getBoundingClientRect().height || 0;
      const chips = [...document.querySelectorAll('#resources .res')];
      return {
        barH,
        dockH,
        total: chips.length,
        inView: chips.filter((c) => { const r = c.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= vw + 0.5; }).length
      };
    });
    await phone.close();
    assert(shown.total >= 8 && shown.inView === shown.total, `${name}: only ${shown.inView} of ${shown.total} resource readouts are on screen.`);
    assert(shown.barH <= 145, `${name}: header bar is ${Math.round(shown.barH)}px tall (should stay compact, <= 145px).`);
    assert(shown.dockH >= 220, `${name}: command dock is only ${Math.round(shown.dockH)}px tall (should be >= 220px).`);
  }
});

await step('Trials switch on via New dialog or ?try= and keep saves separate from normal progress', async () => {
  const beforeSlots = await page.evaluate(() => localStorage.getItem('olundar.deadwalker.prototype.saveSlots') || '');
  await page.click('#newTop');
  await page.waitForSelector('#modal input[name="trial"][value="court"]');
  await page.focus('#modal input[name="seed"]');
  await page.keyboard.press('Escape');
  const closedByEsc = await page.$eval('#modal', (el) => el.hidden);
  assert(closedByEsc, 'Escape inside a modal input should close the modal.');

  await page.click('#newTop');
  await page.waitForSelector('#modal input[name="trial"][value="court"]');
  await page.check('#modal input[name="trial"][value="court"]');
  await page.click('#modal button.primary');
  await page.waitForTimeout(300);
  const dockText = await page.$eval('#dock', (el) => el.innerText);
  assert(dockText.includes("Vorgath's Court"), `Expected Trial badge in dock, saw: ${dockText.slice(0, 200)}`);
  await page.click('#saveTop');
  await page.waitForTimeout(200);
  const afterSlots = await page.evaluate(() => localStorage.getItem('olundar.deadwalker.prototype.saveSlots') || '');
  const trialSlots = await page.evaluate(() => localStorage.getItem('olundar.deadwalker.trialSaveSlots') || '');
  assert(afterSlots === beforeSlots, 'Saving a trial game must not modify normal saveSlots.');
  assert(trialSlots.includes("Vorgath's Court"), 'Saving a trial game should write to trialSaveSlots.');

  // Load the trial save back via Load dialog
  await page.click('#loadTop');
  await page.waitForSelector('#modal [data-trial-slot]');
  await page.click('#modal [data-trial-slot]');
  await page.waitForTimeout(250);
  const loadedText = await page.$eval('#dock', (el) => el.innerText);
  assert(loadedText.includes("Vorgath's Court"), 'Loading a trial save should restore the active trial.');

  // New dialog on a non-?try URL defaults back to Trials OFF
  await page.click('#newTop');
  await page.waitForSelector('#modal input[name="trial"][value="court"]');
  const defaultChecked = await page.$eval('#modal input[name="trial"][value="court"]', (el) => el.checked);
  assert(!defaultChecked, 'New dialog should default trial checkboxes to off when no ?try= URL flag is set.');
  await page.click('#modal button.primary');
  await page.waitForTimeout(250);

  // URL flag ?try=court activates the trial directly
  const urlTab = await browser.newPage();
  await urlTab.goto(new URL('?try=court', base).href, { waitUntil: 'networkidle' });
  await urlTab.waitForTimeout(400);
  const urlDock = await urlTab.$eval('#dock', (el) => el.innerText);
  await urlTab.close();
  assert(urlDock.includes("Vorgath's Court"), `Opening ?try=court should enable Vorgath's Court, saw: ${urlDock.slice(0, 200)}`);
});

// Load a crafted campaign through the ordinary Load dialog. The camera then centres on
// the capital, so a tile's place on the page follows from the board's own size rule.
async function openScene(build) {
  const scene = await page.evaluate(build);
  await page.evaluate((data) => {
    localStorage.setItem('olundar.deadwalker.prototype.saveSlots', JSON.stringify([{ id: 'slot-scene', name: 'Scene', savedAt: new Date().toISOString(), turn: 1, status: 'playing', scenarioName: 'Founding', difficultyName: 'Standard', seed: 'scene', data }]));
  }, scene.data);
  await page.click('#loadTop');
  await page.waitForSelector('#modal button[data-slot]');
  await page.click('#modal button[data-slot]');
  await page.waitForTimeout(400);
  return scene;
}
async function clickTile(scene, x, y, options = {}) {
  const box = await page.$eval('#board', (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, w: el.clientWidth, h: el.clientHeight }; });
  const tile = Math.max(42, Math.min(78, Math.floor(Math.min(box.w / 16, box.h / 11))));
  const cam = (at, span, limit) => Math.max(0, Math.min(at - span / 2 + 0.5, limit - span));
  const camX = cam(scene.city.x, box.w / tile, scene.map.w);
  const camY = cam(scene.city.y, box.h / tile, scene.map.h);
  await page.mouse.move(box.left + (x - camX + 0.5) * tile, box.top + (y - camY + 0.5) * tile);
  await page.waitForTimeout(120);
  const glance = await page.$eval('#glance', (el) => el.textContent);
  if (options.shift) await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.up();
  if (options.shift) await page.keyboard.up('Shift');
  await page.waitForTimeout(300);
  return glance;
}
const dockText = () => page.$eval('#dock', (el) => el.innerText);

await step('Clicking far ground sends a company on a march that End turn carries on', async () => {
  const scene = await openScene(async () => {
    const rules = await import('./src/rules.js');
    const { planMarch, movementField } = await import('./src/orders.js');
    const { MAP_WIDTH, MAP_HEIGHT } = await import('./src/content.js');
    const state = rules.createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'Olundar-Founding' });
    const city = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
    const legion = state.units.find((u) => u.faction === 'olundar' && u.type === 'legionary');
    const field = movementField(state, legion);
    const goal = state.map.tiles
      .filter((t) => Math.abs(t.x - city.x) <= 5 && Math.abs(t.y - city.y) <= 3 && !field.has(`${t.x},${t.y}`))
      .filter((t) => !state.units.some((u) => u.x === t.x && u.y === t.y) && !state.buildings.some((b) => b.x === t.x && b.y === t.y))
      .map((t) => ({ x: t.x, y: t.y, turns: planMarch(state, legion, t.x, t.y)?.turns || 0 }))
      .sort((a, b) => b.turns - a.turns)[0];
    return { data: rules.serializeState(state), city: { x: city.x, y: city.y }, map: { w: MAP_WIDTH, h: MAP_HEIGHT }, unit: legion.id, goal };
  });
  assert(scene.goal.turns >= 2, 'The scene needs a goal two turns away.');
  await page.click(`[data-unit="${scene.unit}"]`);
  await page.waitForTimeout(200);
  const glance = await clickTile(scene, scene.goal.x, scene.goal.y);
  assert(glance.includes(`a march of ${scene.goal.turns} turns`), `Hovering far ground should price the march, saw: ${glance}`);
  await page.click(`[data-unit="${scene.unit}"]`);
  await page.waitForTimeout(150);
  assert(/Marching to/.test(await dockText()), 'The unit card should state the standing order.');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  await page.click(`[data-unit="${scene.unit}"]`);
  assert(!/Marching to/.test(await dockText()), 'Undo should take back the march and its first leg.');
  await clickTile(scene, scene.goal.x, scene.goal.y, { shift: true });
  for (let turn = 0; turn < scene.goal.turns + 2; turn += 1) {
    await page.keyboard.press('Shift+E');
    await page.waitForTimeout(150);
  }
  assert((await page.textContent('#turnLabel')).includes(`Turn ${scene.goal.turns + 3}`), 'Shift+E should end the turn at once, idle companies or not.');
  const place = await page.evaluate((id) => {
    const data = JSON.parse(JSON.parse(localStorage.getItem('olundar.deadwalker.autosave')).data);
    const unit = (data.state || data).units.find((u) => u.id === id);
    return unit && { x: unit.x, y: unit.y, order: unit.order || null };
  }, scene.unit);
  assert(place && Math.abs(place.x - scene.goal.x) + Math.abs(place.y - scene.goal.y) <= 2, `The company should arrive, stood at ${JSON.stringify(place)} for ${JSON.stringify(scene.goal)}.`);
});

await step('Felling a march captain opens the laurel draft, and a war art can be aimed on the map', async () => {
  const scene = await openScene(async () => {
    const rules = await import('./src/rules.js');
    const { MAP_WIDTH, MAP_HEIGHT } = await import('./src/content.js');
    const state = rules.createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'Olundar-Founding' });
    const city = state.buildings.find((b) => b.faction === 'olundar' && b.type === 'city');
    const legion = state.units.find((u) => u.faction === 'olundar' && u.type === 'legionary');
    const archer = state.units.find((u) => u.faction === 'olundar' && u.type === 'archer');
    const open = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: legion.x + dx, y: legion.y + dy }))
      .filter((t) => rules.canEnter(state, legion, t.x, t.y) && !state.buildings.some((b) => b.x === t.x && b.y === t.y));
    const captain = rules.addUnit(state, 'graveKnight', 'dead', open[0].x, open[0].y);
    captain.name = 'Hesk Ironjaw';
    captain.captain = { trait: 'frenzy', attack: 1, since: 1 };
    captain.hp = 1;
    const thrall = rules.addUnit(state, 'boneThrall', 'dead', archer.x, archer.y + 2);
    return { data: rules.serializeState(state), city: { x: city.x, y: city.y }, map: { w: MAP_WIDTH, h: MAP_HEIGHT }, unit: legion.id, archer: archer.id, thrall: { x: thrall.x, y: thrall.y } };
  });
  await page.click(`[data-unit="${scene.archer}"]`);
  await page.click('[data-cmd="art-aim"]');
  await clickTile(scene, scene.thrall.x, scene.thrall.y);
  await page.waitForTimeout(100);
  assert(/Pinning Volley/.test(await page.$eval('#toast', (el) => el.textContent)), 'A click on an aimed foe should loose the war art.');
  await page.click(`[data-unit="${scene.unit}"]`);
  await page.click('[data-cmd="quick-strike"].primary');
  await page.waitForSelector('#modal:not([hidden]) .laurel-draft', { timeout: 5000 });
  assert(/Hesk Ironjaw has fallen|First blood/.test(await page.$eval('.laurel-draft', (el) => el.innerText)), 'The draft should say what earned it.');
  await page.waitForTimeout(500);
  const turnBefore = await page.textContent('#turnLabel');
  await page.evaluate(() => { document.querySelector('#endTurn').focus(); document.querySelector('#endTurn').click(); });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  assert(await page.textContent('#turnLabel') === turnBefore, 'No turn may end behind an open draft.');
  assert(await page.evaluate(() => document.querySelector('#modal').contains(document.activeElement)), 'An open dialog should hold the focus.');
  await page.click('[data-laurel]');
  await page.waitForTimeout(1300);
  assert(await page.$('#modal:not([hidden]) .laurel-draft'), 'A second waiting laurel should be offered next.');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  assert(await page.$('[data-cmd="open-laurel"]'), 'A postponed laurel should wait in the dock.');
  await page.click('[data-tab="council"]');
  assert(/Laurels \(1\//.test(await dockText()), 'The Council should list the laurel that was chosen.');
  await page.click('[data-tab="field"]');
});

await step('The War Plan names a target and its button sends the host', async () => {
  await openScene(async () => {
    const rules = await import('./src/rules.js');
    const { MAP_WIDTH, MAP_HEIGHT } = await import('./src/content.js');
    const state = rules.createGame({ scenarioId: 'founding', difficultyId: 'standard', seed: 'ui-plan' });
    const city = state.buildings.find((b) => b.type === 'city' && b.faction === 'olundar');
    state.units = [];
    state.buildings = [city];
    state.turn = 20;
    for (const tile of state.map.tiles) Object.assign(tile, { terrain: 'plains', road: false, blight: 0 });
    state.revealed = state.revealed.map(() => true);
    for (let i = 0; i < 14; i += 1) rules.addUnit(state, 'legionary', 'olundar', city.x + 1 + (i % 5), city.y - 1 + Math.floor(i / 5));
    state.buildings.push({ ...city, id: 'pit', type: 'bonePit', faction: 'dead', name: 'Bone Pit', x: city.x + 16, y: city.y, queue: [] });
    rules.updateVisibility(state);
    return { data: rules.serializeState(state), city: { x: city.x, y: city.y }, map: { w: MAP_WIDTH, h: MAP_HEIGHT } };
  });
  await page.keyboard.press('Escape');
  await page.click('[data-tab="council"]');
  assert(/March on the Bone Pit/.test(await page.$eval('#plan', (el) => el.innerText)), 'The Council should open with the war plan.');
  await page.click('#plan [data-cmd="plan-go"]');
  await page.waitForTimeout(500);
  assert(/companies march for/.test(await page.$eval('#toast', (el) => el.textContent)), 'The button should send the host.');
  assert(/on the road/.test(await page.$eval('#plan', (el) => el.innerText)), 'The plan should say the host is on the road.');
  await page.click('[data-tab="field"]');
  assert(await page.$('#plan'), 'The field dock should carry the plan too.');
});

await step('No page errors', async () => {
  assert(!errors.length, errors.join(' | '));
});

await browser.close();
server.close();
let failed = 0;
for (const r of results) {
  if (!r.ok) failed += 1;
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `\n      ${r.why}`}`);
}
console.log(failed ? `${failed} UI step(s) failed.` : 'All UI steps passed.');
process.exit(failed ? 1 : 0);
