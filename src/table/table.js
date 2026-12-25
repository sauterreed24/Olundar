// The war table: a three-dimensional board that answers to the same calls as the flat one
// in play/board.js. paint() tells it what stands where; a frame loop of its own moves the
// camera, the miniatures, the fog and the water.
import {
  AdditiveBlending, BoxGeometry, CanvasTexture, Color, DirectionalLight, DynamicDrawUsage, Group, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, NeutralToneMapping, Object3D, PCFShadowMap, PerspectiveCamera, PlaneGeometry, RepeatWrapping, RingGeometry, SRGBColorSpace, Scene, Vector3, WebGLRenderer
} from '../../vendor/three.min.js';
import { MAP_HEIGHT, MAP_WIDTH, UNIT_TYPES } from '../content.js';
import { inBounds } from '../map.js';
import { canStillMove, effectiveMoveRange, isEnemy, isRevealed, isVisible, tileAt } from '../rules.js';
import { movementField, planMarch } from '../orders.js';
import { artStrike, dangerZone, farMarchTile, hostsReaching, hoverStrike, isAttackTarget, legalBuildTiles, pointOnPath, sitePlans } from '../play/board.js';
import { buildingGeometry, scaffoldGeometry } from './buildings.js';
import { baseGeometry, captainStandard, figureGeometry, pivotFor, ranksFor, rimGeometry } from './figures.js';
import { groundMeshes, marks, pointerTile } from './ground.js';
import { model, modelMaterial, shared } from './kit.js';
import { createOverlay, tallOf } from './overlay.js';
import { buildRoads, buildScenery } from './scenery.js';

const CLOTH = { olundar: '#a92420', dawn: '#3b6fc4', veyr: '#7d47ad', mire: '#3f8a4a', dead: '#3b2f49' };
const PLAY_TILT = 0.84; // radians between the table and the line of sight
const FOV = 27;
const WORK_SIZE = 1.04, WORK_TALL = 1.28;
const FIGURE = 1.32; // miniatures are a little larger than life beside the works
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ease = (t) => 1 - (1 - t) ** 3;
const now = () => performance.now();
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function tableAvailable() {
  try {
    const probe = document.createElement('canvas');
    return Boolean(probe.getContext('webgl2'));
  } catch {
    return false;
  }
}

export function createTable(canvas) {
  const stage = document.createElement('canvas');
  stage.className = 'board-terrain';
  stage.setAttribute('aria-hidden', 'true');
  canvas.parentNode.insertBefore(stage, canvas);
  const renderer = new WebGLRenderer({ canvas: stage, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.2;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  scene.background = new Color('#1c120c');
  const camera = new PerspectiveCamera(FOV, 1, 0.5, 120);
  const sky = new HemisphereLight('#c6d6e6', '#7a6248', 1.5);
  const sun = new DirectionalLight('#ffe3bf', 3.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.022;
  sun.shadow.radius = 2.2;
  scene.add(sky, sun, sun.target);
  scene.add(tableTop());

  const forced = new URLSearchParams(location.search).get('quality');
  const low = forced === 'low';
  const quality = { ratio: low ? 0.5 : 1, shadows: !low, slow: 0, fast: 0, settled: Boolean(forced) };
  if (low) sun.castShadow = false;
  // A table nobody has touched for a while ripples more slowly and spares the battery.
  let touched = 0;
  for (const kind of ['pointermove', 'pointerdown', 'keydown', 'wheel']) window.addEventListener(kind, () => { touched = now(); }, { passive: true });

  let state = null, options = {}, built = null, roadKey = '', worksKey = '', marksKey = '', landKinds = null;
  let land = null, roads = null;
  const works = new Group();
  scene.add(works);
  const motions = [];
  const view = { x: 8, z: 15, distance: 16, zoom: 1, tilt: PLAY_TILT, turn: 0, field: new Map(), fieldKey: '', sites: new Set(), sitesKey: '', road: null, roadKey: '', danger: null, dangerKey: '' };
  let posed = false, swing = null;
  let glide = null, repaint = null, dirty = true, shadowsDirty = true, lastFrame = 0, lastTick = 0, fogMoving = false;
  let insets = { left: 0, right: 0, top: 0, bottom: 0 };

  // ---- Camera -------------------------------------------------------------------------
  const size = () => ({ w: Math.max(320, canvas.clientWidth || 960), h: Math.max(240, canvas.clientHeight || 640) });
  function baseDistance() {
    const { w, h } = size();
    const across = clamp((w - insets.left - insets.right) / 82, 6.6, 15.5);
    return (across / 2) / (Math.tan((FOV * Math.PI) / 360) * (w / h)) * (w / Math.max(200, w - insets.left - insets.right));
  }
  function place() {
    const { w, h } = size();
    view.distance = baseDistance() / view.zoom;
    view.x = clamp(view.x, 1.5, MAP_WIDTH - 1.5);
    view.z = clamp(view.z, 1.2, MAP_HEIGHT - 1.2);
    // Panels cover part of the screen, so the point of interest sits in the open part.
    const shiftX = (insets.right - insets.left) / 2, shiftY = (insets.bottom - insets.top) / 2;
    camera.aspect = w / h;
    camera.setViewOffset(w, h, shiftX, shiftY, w, h);
    camera.position.set(view.x + Math.sin(view.turn) * Math.cos(view.tilt) * view.distance, Math.sin(view.tilt) * view.distance, view.z + Math.cos(view.turn) * Math.cos(view.tilt) * view.distance);
    camera.lookAt(view.x, 0, view.z);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const reach = clamp(view.distance * 0.62, 7, 24);
    const cx = Math.round(view.x), cz = Math.round(view.z);
    if (sun.target.position.x !== cx || sun.target.position.z !== cz || sun.shadow.camera.right !== reach) {
      sun.target.position.set(cx, 0, cz);
      sun.position.set(cx - 11, 12.5, cz - 4.5);
      Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 42 });
      sun.shadow.camera.updateProjectionMatrix();
      sun.target.updateMatrixWorld();
      shadowsDirty = true;
    }
    dirty = true;
  }
  function resize() {
    const { w, h } = size();
    const ratio = Math.min(2, window.devicePixelRatio || 1) * quality.ratio;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    for (const [key, value] of [['left', canvas.offsetLeft], ['top', canvas.offsetTop], ['width', w], ['height', h]]) stage.style[key] = `${value}px`;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    place();
  }
  function moveTo(x, z, glideThere) {
    x = clamp(x, 1.5, MAP_WIDTH - 1.5); z = clamp(z, 1.2, MAP_HEIGHT - 1.2);
    const distance = Math.hypot(x - view.x, z - view.z);
    if (!glideThere || reducedMotion()) { glide = null; view.x = x; view.z = z; place(); return; }
    if (distance > 0.02) glide = { fromX: view.x, fromZ: view.z, x, z, start: now(), duration: clamp(260 + distance * 30, 280, 760) };
  }
  const projected = new Vector3();
  function project(x, y, z) {
    projected.set(x, y, z).project(camera);
    const { w, h } = size();
    return { x: (projected.x * 0.5 + 0.5) * w, y: (0.5 - projected.y * 0.5) * h, behind: projected.z > 1 };
  }
  // The middle of a tile, `up` units above its ground.
  const tilePoint = (x, y, up = 0) => project(x + 0.5, footAt(x, y) + up, y + 0.5);
  function footAt(x, y) { return built ? Math.max(built.heightAt(x + 0.5, y + 0.5), -0.1) * riseAt(x, y) : 0; }
  function riseAt(x, y) {
    if (!inBounds(x, y)) return 0;
    const t = clamp((fogNow[(y * MAP_WIDTH + x) * 2] - 0.35) / 0.57, 0, 1);
    return t * t * (3 - 2 * t);
  }
  const near = new Vector3(), ray = new Vector3();
  function groundPoint(px, py) {
    const { w, h } = size();
    near.set((px / w) * 2 - 1, 1 - (py / h) * 2, -1).unproject(camera);
    ray.set((px / w) * 2 - 1, 1 - (py / h) * 2, 1).unproject(camera).sub(near).normalize();
    if (ray.y >= -0.01) return null;
    // Walk down the line of sight until it meets the land.
    let t = (1.7 - near.y) / ray.y;
    for (let i = 0; i < 90; i += 1) {
      const x = near.x + ray.x * t, y = near.y + ray.y * t, z = near.z + ray.z * t;
      const inside = x >= 0 && z >= 0 && x < MAP_WIDTH && z < MAP_HEIGHT;
      const floor = built && inside ? Math.max(built.heightAt(x, z), -0.075) * riseAt(Math.floor(x), Math.floor(z)) : 0;
      if (y <= floor + 0.004) return { x, z };
      t += Math.max(0.012, (y - floor) * 0.55);
    }
    return { x: near.x + ray.x * t, z: near.z + ray.z * t };
  }
  function tileAtPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left, py = clientY - rect.top;
    const point = groundPoint(px, py);
    const x = point ? Math.floor(point.x) : -1, y = point ? Math.floor(point.z) : -1;
    const ground = inBounds(x, y) ? { x, y } : null;
    return bodyAtPoint(px, py, ground) || ground;
  }
  // Miniatures stand taller than their tile, so a click on a chest means that company, not
  // the ground behind it. Lit ground still wins over your own companies.
  function bodyAtPoint(px, py, ground) {
    if (!state) return null;
    const lit = ground && view.field.has(`${ground.x},${ground.y}`);
    let best = null;
    for (const unit of state.units) {
      const at = actors.get(unit.id)?.at;
      if (!at || !isVisible(state, unit.x, unit.y) || (lit && !isEnemy(state, 'olundar', unit.faction))) continue;
      const foot = project(at.x, at.y, at.z), head = project(at.x, at.y + tallOf(unit) * 0.86, at.z);
      const half = Math.abs(project(at.x + 0.27, at.y, at.z).x - foot.x);
      if (foot.behind || Math.abs(px - foot.x) > half || py > foot.y || py < head.y) continue;
      if (!best || at.z > best.z) best = { x: unit.x, y: unit.y, z: at.z };
    }
    return best && { x: best.x, y: best.y };
  }

  // ---- Fog ----------------------------------------------------------------------------
  const fogNow = new Float32Array(MAP_WIDTH * MAP_HEIGHT * 2);
  function stepFog(delta, snap = false) {
    if (!state) return;
    const data = shared.fog.value.image.data;
    const pace = snap || reducedMotion() ? 1 : clamp(delta / 420, 0, 1);
    fogMoving = false;
    for (let i = 0; i < MAP_WIDTH * MAP_HEIGHT; i += 1) {
      for (let c = 0; c < 2; c += 1) {
        const want = (c ? state.visible[i] : state.revealed[i]) ? 1 : 0;
        const have = fogNow[i * 2 + c];
        if (have === want) continue;
        const next = Math.abs(want - have) < 0.01 ? want : have + (want - have) * pace;
        fogNow[i * 2 + c] = next;
        data[i * 4 + c] = Math.round(next * 255);
        if (next !== want) fogMoving = true;
      }
      data[i * 4 + 3] = 255;
    }
    shared.fog.value.needsUpdate = true;
    dirty = true;
  }
  function setTint() {
    const data = shared.tint.value.image.data;
    state.map.tiles.forEach((tile, i) => {
      const raw = Number(tile.blight) || 0;
      data[i * 4] = Math.round(clamp(Math.max(tile.terrain === 'blight' ? 0.8 : 0, raw / 6), 0, 1) * 255);
      data[i * 4 + 3] = 255;
    });
    shared.tint.value.needsUpdate = true;
  }

  // ---- Land, roads, works -------------------------------------------------------------
  function syncLand() {
    // Blight comes and goes and is painted by the tint, so it never reshapes the land.
    const kinds = state.map.tiles.map((tile) => tile.terrain);
    if (!landKinds || kinds.some((kind, i) => kind !== landKinds[i] && kind !== 'blight' && landKinds[i] !== 'blight')) {
      landKinds = kinds;
      if (land) { scene.remove(land); land.traverse((item) => { if (item.isMesh) { item.geometry.dispose(); item.dispose?.(); } }); }
      built = groundMeshes(state);
      land = new Group();
      land.add(built.land, built.water, buildScenery(state, built.heightAt));
      scene.add(land);
      roadKey = ''; worksKey = '';
      stepFog(0, true);
      shadowsDirty = true;
    }
    let ways = '';
    state.map.tiles.forEach((tile, i) => { if (tile.road && state.revealed[i]) ways += `${i},`; });
    if (ways !== roadKey) {
      roadKey = ways;
      if (roads) { scene.remove(roads); roads.traverse((item) => { if (item.isMesh) { item.geometry.dispose(); item.dispose(); } }); }
      roads = buildRoads(state, built.heightAt, (x, y) => isRevealed(state, x, y));
      scene.add(roads);
    }
  }

  const workMaterial = modelMaterial({ rim: 0.22 });
  const workShapes = new Map();
  function workShape(type, faction) {
    const key = `${type}:${faction}`;
    if (!workShapes.has(key)) workShapes.set(key, type === 'scaffold' ? scaffoldGeometry() : buildingGeometry(type, CLOTH[faction] || CLOTH.olundar));
    return workShapes.get(key);
  }
  function syncWorks() {
    const shown = state.buildings.filter((b) => b.type !== 'road' && isRevealed(state, b.x, b.y));
    const key = shown.map((b) => `${b.id}${b.type}${b.faction}${b.x},${b.y}${b.turnsLeft > 0 ? 's' : ''}`).join(';');
    if (key === worksKey) return;
    worksKey = key;
    works.clear();
    for (const building of shown) {
      const mesh = new Mesh(workShape(building.turnsLeft > 0 ? 'scaffold' : building.type, building.faction), workMaterial);
      mesh.scale.set(WORK_SIZE, WORK_TALL, WORK_SIZE);
      mesh.position.set(building.x + 0.5, built.heightAt(building.x + 0.5, building.y + 0.5) + 0.012, building.y + 0.5);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.userData = { x: building.x, y: building.y };
      works.add(mesh);
    }
    shadowsDirty = true;
  }

  // ---- Miniatures ---------------------------------------------------------------------
  // Each kind of figure is one instanced body and one instanced arm, however many march.
  const figureMaterial = modelMaterial({ fogged: false, rim: 0.55 });
  const figureShapes = new Map();
  const pools = new Map();
  const dummy = new Object3D(), local = new Matrix4(), world = new Matrix4(), tone = new Color();
  function pool(key, geometry, material = figureMaterial, shadow = true) {
    let item = pools.get(key);
    if (!item) { item = { geometry, material, shadow, mesh: null, used: 0, capacity: 0 }; pools.set(key, item); }
    return item;
  }
  function put(item, matrix, color) {
    if (item.used >= item.capacity) {
      const capacity = Math.max(12, item.capacity * 2);
      const mesh = new InstancedMesh(item.geometry, item.material, capacity);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.setColorAt(0, tone.set('#fff'));
      if (item.mesh) {
        mesh.instanceMatrix.array.set(item.mesh.instanceMatrix.array);
        mesh.instanceColor.array.set(item.mesh.instanceColor.array);
        scene.remove(item.mesh);
        item.mesh.dispose();
      }
      mesh.frustumCulled = false;
      mesh.castShadow = item.shadow;
      mesh.receiveShadow = item.shadow;
      scene.add(mesh);
      item.mesh = mesh;
      item.capacity = capacity;
    }
    item.mesh.setMatrixAt(item.used, matrix);
    item.mesh.setColorAt(item.used, color);
    item.used += 1;
  }
  function shapeOf(kind, faction) {
    const key = `${kind}:${faction}`;
    if (!figureShapes.has(key)) figureShapes.set(key, figureGeometry(kind, CLOTH[faction] || CLOTH.olundar));
    return figureShapes.get(key);
  }
  const base = baseGeometry(), rim = rimGeometry(), standard = captainStandard();
  const glowMaterial = new MeshBasicMaterial({ vertexColors: true });
  const actors = new Map();

  function figure(kind, faction, matrix, color, swing = 0) {
    const shape = shapeOf(kind, faction);
    put(pool(`b:${kind}:${faction}`, shape.body), matrix, color);
    const [px, py, pz] = pivotFor(kind);
    dummy.position.set(px, py, pz);
    dummy.rotation.set(swing, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    put(pool(`a:${kind}:${faction}`, shape.arm), world.multiplyMatrices(matrix, dummy.matrix), color);
  }

  function motionOf(unitId, kind) {
    return motions.find((motion) => motion.kind === kind && motion.unitId === unitId) || null;
  }
  const amountOf = (motion, time) => clamp((time - motion.started) / motion.duration, 0, 1);

  // One company on its base: where it stands, which way it looks, what it is doing.
  function drawCompany(unit, time) {
    let actor = actors.get(unit.id);
    if (!actor) {
      actor = { yaw: unit.faction === 'dead' ? -0.55 : 0.55, want: unit.faction === 'dead' ? -0.55 : 0.55, hp: unit.hp, seed: (Number(String(unit.id).replace(/\D/g, '')) || 1) * 1.37 };
      actors.set(unit.id, actor);
    }
    const walk = motionOf(unit.id, 'walk'), strike = motionOf(unit.id, 'strike'), arrive = motionOf(unit.id, 'arrive'), beckon = motionOf(unit.id, 'beckon');
    let x = unit.x, y = unit.y, stride = 0, hop = 0;
    if (walk) {
      const amount = amountOf(walk, time);
      const at = pointOnPath(walk.path, amount), ahead = pointOnPath(walk.path, Math.min(1, amount + 0.04));
      x = at.x; y = at.y;
      if (amount > 0 && amount < 1) {
        stride = 1;
        if (Math.hypot(ahead.x - at.x, ahead.y - at.y) > 0.001) actor.want = Math.atan2(ahead.x - at.x, ahead.y - at.y);
      }
    }
    // Fog closes over a foreign company step by step, not when its march ends.
    if (unit.faction !== 'olundar' && !isVisible(state, Math.round(x), Math.round(y))) { delete actor.at; return; }
    let lunge = 0, swing = 0;
    if (strike) {
      const amount = amountOf(strike, time);
      actor.want = Math.atan2(strike.tx - unit.x, strike.ty - unit.y);
      const ranged = (UNIT_TYPES[unit.type]?.range || 1) > 1;
      if (amount > 0) {
        swing = Math.sin(Math.min(1, amount * 1.5) * Math.PI) * (unit.type === 'onager' ? 1.7 : ranged ? -0.5 : -1.7);
        lunge = ranged ? -Math.sin(amount * Math.PI) * 0.05 : Math.sin(amount * Math.PI) * 0.34;
      }
    }
    let turn = actor.want - actor.yaw;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    if (Math.abs(turn) > 0.01) { actor.yaw += turn * 0.22; actorsMoving = true; }
    // Health falls when the blow lands on screen, not when the rules settled it.
    const pending = unit.hp < actor.hp && motions.some((m) => m.kind === 'damage' && m.x === unit.x && m.y === unit.y && time < m.started);
    if (!pending) actor.hp = unit.hp;
    if (arrive) hop += (1 - ease(amountOf(arrive, time))) * 0.7;
    if (beckon) hop += Math.sin(amountOf(beckon, time) * Math.PI) * 0.16;

    const wx = x + 0.5 + Math.sin(actor.yaw) * lunge, wz = y + 0.5 + Math.cos(actor.yaw) * lunge;
    const onWork = !walk && state.buildings.some((b) => b.x === unit.x && b.y === unit.y && b.type !== 'road');
    const oz = onWork ? 0.3 : 0;
    const floor = Math.max(built.heightAt(wx, wz + oz), -0.075) + 0.012 + hop;
    actor.at = { x: wx, y: floor, z: wz + oz };
    const mine = unit.faction === 'olundar', spent = mine && (unit.hasActed || state.status !== 'playing');
    const chosen = unit.id === options.selectedUnitId;
    const captain = Boolean(unit.captain), boss = unit.type === 'lichBoss';
    const scale = (onWork ? 0.78 : 1) * (captain ? 1.14 : 1);

    dummy.position.set(wx, floor, wz + oz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();
    tone.set(unit.faction === 'dead' ? '#3a3340' : '#6d5a3a');
    if (spent) tone.multiplyScalar(0.7);
    put(pool('base', base), dummy.matrix, tone);
    const hostile = !mine && isEnemy(state, 'olundar', unit.faction);
    if (chosen) tone.set('#fff1c0').multiplyScalar(1.05 + Math.sin(time / 240) * 0.18);
    else if (mine) tone.set(spent ? '#5f4c33' : unit.order ? '#a98a52' : '#f0b53a');
    else if (hostile) tone.set(captain || boss ? '#ff5a3c' : unit.faction === 'dead' ? '#6fce6a' : '#e0503a');
    else tone.set(state.factions.olundar?.pacts?.[unit.faction] ? '#7fc0ee' : '#cfc3a6');
    put(pool('rim', rim, glowMaterial, false), dummy.matrix, tone);

    const plan = ranksFor(unit.type);
    const alive = Math.max(1, Math.ceil(plan.spots.length * clamp(actor.hp / Math.max(1, unit.maxHp), 0, 1)));
    const hurt = motions.find((m) => m.kind === 'impact' && m.x === unit.x && m.y === unit.y && time >= m.started);
    tone.set(spent ? '#8f8a83' : '#ffffff');
    if (hurt) tone.lerp(new Color('#ff5a40'), 0.75 * (1 - amountOf(hurt, time)));
    const bob = (index) => (stride ? Math.abs(Math.sin(time / 74 + index * 1.9)) * 0.055 : 0);
    const sin = Math.sin(actor.yaw), cos = Math.cos(actor.yaw);
    const stand = (kind, [sx, sz], index, sizeOf) => {
      const breath = reducedMotion() || spent ? 0 : Math.sin(time / 620 + actor.seed + index * 1.3) * 0.018;
      dummy.position.set(wx + (sx * cos + sz * sin) * scale, floor + 0.034 * scale + bob(index), wz + oz + (-sx * sin + sz * cos) * scale);
      dummy.rotation.set(stride ? 0.12 : unit.fortified > 0 && !strike ? 0.05 : 0, actor.yaw + (stride ? Math.sin(time / 90 + index) * 0.08 : 0), breath);
      dummy.scale.setScalar(sizeOf * scale * FIGURE);
      dummy.updateMatrix();
      local.copy(dummy.matrix);
      figure(kind, unit.faction, local, tone, swing + (index % 2 ? 0.12 : 0) * Math.sign(swing || 0));
    };
    for (let i = 0; i < alive; i += 1) stand(unit.type, plan.spots[i], i, plan.size);
    if (plan.crew) plan.crew.forEach((spot, i) => stand('crew', spot, i + 4, 0.86));
    if (captain) {
      dummy.position.set(wx - 0.24, floor + 0.03, wz + oz - 0.2);
      dummy.rotation.set(0, 0.25, Math.sin(time / 500 + actor.seed) * 0.03);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      put(pool('standard', standard), dummy.matrix, tone.set('#fff'));
    }
  }
  let actorsMoving = false;

  // Figures of a company that just fell topple where they stood.
  function drawFallen(motion, time) {
    const amount = amountOf(motion, time);
    if (time < motion.started && !motion.ghost) return;
    const plan = ranksFor(motion.type), floor = Math.max(built.heightAt(motion.x + 0.5, motion.y + 0.5), -0.075) + 0.02;
    const yaw = motion.faction === 'dead' ? -0.55 : 0.55;
    plan.spots.forEach(([sx, sz], i) => {
      const t = clamp(amount * 1.7 - i * 0.12, 0, 1);
      dummy.position.set(motion.x + 0.5 + sx, floor - Math.max(0, amount - 0.6) * 0.5, motion.y + 0.5 + sz);
      dummy.rotation.set(-(t * t) * 1.5, yaw + i * 0.5 * t, 0);
      dummy.scale.setScalar(plan.size * FIGURE);
      dummy.updateMatrix();
      local.copy(dummy.matrix);
      figure(motion.type, motion.faction, local, tone.set('#d8cfc4'), -t);
    });
  }

  // ---- Arrows, stones, dust -----------------------------------------------------------
  const arrow = model().cyl('#8a6a44', 0.008, 0.008, 0.24, [0, 0, 0], 4, [Math.PI / 2, 0, 0]).cone('#e7eaee', 0.018, 0.05, [0, 0, 0.12], 4, [Math.PI / 2, 0, 0]).box('#efe6cf', 0.036, 0.004, 0.05, [0, 0, -0.1]).bake();
  const ghostArrow = model().cyl('#9dff95', 0.009, 0.009, 0.26, [0, 0, 0], 4, [Math.PI / 2, 0, 0], 1).cone('#e2dac3', 0.018, 0.05, [0, 0, 0.13], 4, [Math.PI / 2, 0, 0]).bake();
  const stone = model().rock('#8f877b', 0.085, [0, 0, 0], 1).ball('#ff9b3d', 0.06, [0, 0.03, -0.05], 1, 0, 1).bake();
  const mote = model().box('#ffffff', 1, 1, 1, [0, 0, 0]).bake();
  const spark = new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false });
  const motes = [];
  function burst(x, y, up, color, count, force, { glow = false, life = 620, size: grain = 0.045, fall = 2.6 } = {}) {
    if (reducedMotion() || !built) return;
    const floor = Math.max(built.heightAt(x + 0.5, y + 0.5), -0.075) + up;
    for (let i = 0; i < count && motes.length < 420; i += 1) {
      const angle = Math.random() * Math.PI * 2, push = force * (0.35 + Math.random() * 0.65);
      motes.push({ x: x + 0.5, y: floor, z: y + 0.5, vx: Math.cos(angle) * push, vy: force * (0.5 + Math.random()), vz: Math.sin(angle) * push, color, size: grain * (0.5 + Math.random()), born: now(), life: life * (0.6 + Math.random() * 0.6), glow, fall, spin: Math.random() * 6 });
    }
  }
  function drawMotes(time) {
    for (let i = motes.length - 1; i >= 0; i -= 1) {
      const m = motes[i], t = (time - m.born) / 1000, amount = (time - m.born) / m.life;
      if (amount >= 1) { motes.splice(i, 1); continue; }
      if (amount < 0) continue;
      dummy.position.set(m.x + m.vx * t, Math.max(-0.05, m.y + m.vy * t - m.fall * t * t), m.z + m.vz * t);
      dummy.rotation.set(m.spin + t * 4, m.spin * 2 + t * 5, 0);
      dummy.scale.setScalar(m.size * (1 - amount));
      dummy.updateMatrix();
      put(m.glow ? pool('spark', mote, spark, false) : pool('mote', mote, figureMaterial, false), dummy.matrix, tone.set(m.color));
    }
  }
  function drawVolley(motion, time) {
    if (time < motion.started) return;
    const amount = amountOf(motion, time);
    const heavy = motion.heavy, count = heavy ? 1 : 4;
    const fromY = Math.max(built.heightAt(motion.fromX + 0.5, motion.fromY + 0.5), 0) + 0.32, toY = Math.max(built.heightAt(motion.x + 0.5, motion.y + 0.5), 0) + 0.2;
    const span = Math.hypot(motion.x - motion.fromX, motion.y - motion.fromY), arc = span * (heavy ? 0.42 : 0.2) + 0.14;
    const at = (t, side) => [
      motion.fromX + 0.5 + (motion.x - motion.fromX) * t + side * 0.5, fromY + (toY - fromY) * t + Math.sin(t * Math.PI) * arc, motion.fromY + 0.5 + (motion.y - motion.fromY) * t + side * 0.35
    ];
    for (let i = 0; i < count; i += 1) {
      const t = clamp(amount * 1.25 - i * 0.07, 0, 1), side = heavy ? 0 : (i - 1.5) * 0.17;
      if (t >= 1 || t <= 0) continue;
      const [x, y, z] = at(t, side), next = at(Math.min(1, t + 0.02), side);
      dummy.position.set(x, y, z);
      dummy.scale.setScalar(1);
      if (heavy) dummy.rotation.set(time / 60, time / 90, 0); else dummy.lookAt(...next);
      dummy.updateMatrix();
      put(heavy ? pool('stone', stone) : pool(motion.faction === 'dead' ? 'ghostArrow' : 'arrow', motion.faction === 'dead' ? ghostArrow : arrow), dummy.matrix, tone.set('#fff'));
    }
  }

  // Rings that pulse on the ground: marks, promotions, sightings.
  const ringShape = new RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2);
  const ringMaterial = new MeshBasicMaterial({ transparent: true, depthWrite: false });
  function pulse(x, y, radius, color, light) {
    dummy.position.set(x + 0.5, Math.max(built.heightAt(x + 0.5, y + 0.5), -0.06) + 0.05, y + 0.5);
    dummy.rotation.set(0, 0, 0); dummy.scale.set(radius, 1, radius); dummy.updateMatrix();
    put(pool('ring', ringShape, ringMaterial, false), dummy.matrix, tone.set(color).multiplyScalar(light));
  }

  function play(motion) {
    if (!motion || motion.kind === 'dawn') return;
    if (reducedMotion() && motion.kind !== 'banner') return;
    const item = { ...motion, started: now() + Math.max(0, motion.delay || 0) };
    if (item.kind === 'banner') { overlay.banner(item); return; }
    if (item.kind === 'volley') item.heavy = state?.units.find((u) => u.x === item.fromX && u.y === item.fromY)?.type === 'onager';
    motions.push(item);
    const at = Math.max(0, motion.delay || 0);
    const later = (fn) => (at ? setTimeout(fn, at) : fn());
    if (item.kind === 'impact') later(() => { burst(item.x, item.y, 0.22, '#ffd9a0', 9, 1.0, { glow: true, life: 380, size: 0.05 }); burst(item.x, item.y, 0.1, '#8b7355', 7, 0.7, { life: 640, size: 0.06 }); });
    if (item.kind === 'fall') later(() => burst(item.x, item.y, 0.12, item.faction === 'dead' ? '#d8cfb4' : '#8b7355', 16, 0.85, { life: 900, size: 0.065 }));
    if (item.kind === 'fall' && item.faction === 'dead') later(() => burst(item.x, item.y, 0.25, '#59ff72', 10, 0.55, { glow: true, life: 1100, size: 0.05, fall: -0.4 }));
    if (item.kind === 'collapse') later(() => { burst(item.x, item.y, 0.2, '#a89a80', 44, 1.5, { life: 1300, size: 0.13 }); burst(item.x, item.y, 0.3, '#ff9b3d', 22, 1.3, { glow: true, life: 900, size: 0.07 }); });
    if (item.kind === 'rise') later(() => burst(item.x, item.y, 0.05, '#c9b48a', 24, 0.8, { life: 800, size: 0.09 }));
    if (item.kind === 'promote') later(() => burst(item.x, item.y, 0.1, '#ffd35a', 22, 0.8, { glow: true, life: 1000, size: 0.05, fall: -0.2 }));
    shadowsDirty = true;
  }

  // ---- Ground markings ----------------------------------------------------------------
  const paintMark = (data, x, y, r, g, b, a) => { if (inBounds(x, y)) data.set([r, g, b, a], (y * MAP_WIDTH + x) * 4); };
  function syncMarks() {
    const unit = state.units.find((item) => item.id === options.selectedUnitId) || null;
    ensureField(unit);
    ensureSites(unit);
    ensureDanger();
    const { hover, buildType, art } = options;
    const foes = state.units.filter((u) => u.faction !== 'olundar').map((u) => `${u.id}${u.x},${u.y}`).join(';');
    const key = [view.fieldKey, view.sitesKey, options.showDanger ? view.dangerKey : '', unit?.hasActed, buildType, art ? [...art.targets].join() : '', foes, options.selectedBuildingId, state.turn].join('|');
    pointerTile.value = hover ? [hover.x, hover.y] : [-9, -9];
    if (key === marksKey) return;
    marksKey = key;
    const data = marks.value.image.data;
    data.fill(0);
    if (view.danger) for (const id of view.danger) { const [x, y] = id.split(',').map(Number); paintMark(data, x, y, 138, 26, 34, 82); }
    if (!buildType) {
      for (const id of view.field.keys()) {
        const [x, y] = id.split(',').map(Number);
        const exposed = unit && hostsReaching(state, unit.faction, x, y, unit.id).length > 0;
        if (exposed) paintMark(data, x, y, 214, 92, 40, 92); else paintMark(data, x, y, 250, 214, 120, 74);
      }
      if (unit && !unit.hasActed && unit.faction === 'olundar') {
        for (const foe of state.units) {
          if (!isVisible(state, foe.x, foe.y)) continue;
          if (art ? art.targets.has(foe.id) : isAttackTarget(state, unit, foe)) paintMark(data, foe.x, foe.y, 228, 38, 28, 150);
        }
        if (!art) for (const work of state.buildings) if (work.type !== 'road' && isRevealed(state, work.x, work.y) && isAttackTarget(state, unit, work)) paintMark(data, work.x, work.y, 228, 38, 28, 150);
      }
    } else {
      for (const plan of sitePlans(state, buildType, view.sites).values()) if (plan.rich) paintMark(data, plan.x, plan.y, 255, 200, 70, 110); else paintMark(data, plan.x, plan.y, 140, 200, 96, 96);
    }
    // Stored as display colours; the ground shader works in linear light.
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]) for (let c = 0; c < 3; c += 1) data[i + c] = Math.round(((data[i + c] / 255) ** 2.2) * 255);
    marks.value.needsUpdate = true;
  }
  function ensureField(unit) {
    const id = unit && !options.buildType ? `${unit.id}:${unit.x},${unit.y}:${unit.hasActed}:${unit.moved}:${effectiveMoveRange(state, unit)}:${state.turn}` : '';
    if (id === view.fieldKey) return;
    view.fieldKey = id;
    view.field = id && unit.faction === 'olundar' && canStillMove(unit) ? movementField(state, unit) : new Map();
  }
  function ensureSites(builder) {
    const type = options.buildType;
    const id = type && builder ? `${type}:${builder.id}:${builder.x},${builder.y}:${builder.hasActed}:${state.turn}:${state.buildings.length}` : '';
    if (id === view.sitesKey) return;
    view.sitesKey = id;
    view.sites = new Set(id ? legalBuildTiles(state, type, builder) : []);
  }
  function ensureDanger() {
    if (!options.showDanger) { view.danger = null; view.dangerKey = ''; return; }
    const id = `${state.seed}|${state.turn}|${state.buildings.length}|${state.visible.filter(Boolean).length}|${state.units.map((u) => `${u.id}${u.x},${u.y}${u.pinned ? 'p' : ''}${u.march ? 'm' : ''}`).join(';')}`;
    if (id === view.dangerKey) return;
    view.dangerKey = id;
    view.danger = dangerZone(state);
  }
  function ensureRoad(unit) {
    const { hover, buildType, art } = options;
    let goal = null;
    if (unit?.faction === 'olundar' && !buildType && !art) {
      if (hover && canStillMove(unit) && farMarchTile(state, unit, view.field, hover)) goal = hover;
      else if (unit.order?.type === 'march') goal = unit.order;
    }
    const id = goal ? `${unit.id}:${unit.x},${unit.y}:${unit.moved}:${unit.hasActed}:${goal.x},${goal.y}:${state.turn}:${state.buildings.length}:${effectiveMoveRange(state, unit)}` : '';
    if (id === view.roadKey) return;
    view.roadKey = id;
    view.road = goal ? planMarch(state, unit, goal.x, goal.y) : null;
  }

  // ---- Paint and frame ----------------------------------------------------------------
  function paint(next, given = {}) {
    if (state !== next) { state = next; }
    options = given;
    syncLand();
    setTint();
    syncWorks();
    syncMarks();
    ensureRoad(state.units.find((item) => item.id === options.selectedUnitId) || null);
    fogMoving = true;
    dirty = true;
    shadowsDirty = true;
    const living = new Set(state.units.map((unit) => unit.id));
    for (const id of actors.keys()) if (!living.has(id)) actors.delete(id);
  }

  function render(time) {
    for (const item of pools.values()) item.used = 0;
    actorsMoving = false;
    for (const unit of state.units) {
      const walking = motions.some((m) => m.kind === 'walk' && m.unitId === unit.id);
      if (!isVisible(state, unit.x, unit.y) && !walking) continue;
      drawCompany(unit, time);
    }
    for (const mesh of works.children) {
      const { x, y } = mesh.userData;
      const rising = motions.find((m) => m.kind === 'rise' && m.x === x && m.y === y);
      mesh.scale.y = WORK_TALL * (rising ? 0.15 + 0.85 * ease(amountOf(rising, time)) : 1);
    }
    for (const motion of motions) {
      if (motion.kind === 'fall') drawFallen(motion, time);
      else if (motion.kind === 'volley') drawVolley(motion, time);
      else if (motion.kind === 'collapse') drawCollapse(motion, time);
      else if (time >= motion.started) {
        const t = amountOf(motion, time);
        if (motion.kind === 'mark') pulse(motion.x, motion.y, 0.28 + ease(t) * 0.5, '#ffd76a', 1 - t * 0.6);
        if (motion.kind === 'promote') pulse(motion.x, motion.y, 0.2 + ease(t) * 0.6, '#ffe08a', 1.2 - t);
        if (motion.kind === 'sight') for (const spot of motion.tiles || []) pulse(spot.x, spot.y, 0.9 - ease(t) * 0.45, '#ff4a34', 1);
      }
    }
    drawMotes(time);
    for (const item of pools.values()) {
      if (!item.mesh) continue;
      item.mesh.count = item.used;
      item.mesh.visible = item.used > 0;
      item.mesh.instanceMatrix.needsUpdate = true;
      item.mesh.instanceColor.needsUpdate = true;
    }
    shared.time.value = reducedMotion() ? 0 : time / 1000;
    if (quality.shadows && (shadowsDirty || motions.length || actorsMoving)) { renderer.shadowMap.needsUpdate = true; shadowsDirty = false; }
    renderer.render(scene, camera);
    overlay.draw(state, options, { view, motions, time, actors, footAt, tilePoint, project, amountOf, size, insets, posed: posed || Boolean(swing), minimapBox: overlay.box, corners: viewCorners() });
  }
  function drawCollapse(motion, time) {
    if (motion.delay && time < motion.started && !motion.ghost) { /* still standing until the blow lands */ }
    const amount = amountOf(motion, time);
    const x = motion.x + 0.5, z = motion.y + 0.5;
    dummy.position.set(x + Math.sin(time / 28) * 0.02 * (amount > 0 ? 1 : 0), built.heightAt(x, z) + 0.012 - amount * amount * 0.7, z);
    dummy.rotation.set(0, 0, amount * 0.16);
    dummy.scale.set(WORK_SIZE, WORK_TALL * (1 - amount * 0.5), WORK_SIZE);
    dummy.updateMatrix();
    put(pool(`w:${motion.type}:${motion.faction}`, workShape(motion.type, motion.faction)), dummy.matrix, tone.set('#e6ddd2'));
  }
  function viewCorners() {
    const { w, h } = size();
    return [[insets.left, insets.top], [w - insets.right, insets.top], [w - insets.right, h - insets.bottom], [insets.left, h - insets.bottom]].map(([px, py]) => groundPoint(px, py)).filter(Boolean);
  }

  function tick(time) {
    requestAnimationFrame(tick);
    if (!state || document.hidden) return;
    for (let i = motions.length - 1; i >= 0; i -= 1) if (time - motions[i].started >= motions[i].duration) { motions.splice(i, 1); dirty = true; shadowsDirty = true; }
    if (glide) {
      const t = clamp((time - glide.start) / glide.duration, 0, 1), k = t < 0.5 ? 4 * t ** 3 : 1 - ((-2 * t + 2) ** 3) / 2;
      view.x = glide.fromX + (glide.x - glide.fromX) * k; view.z = glide.fromZ + (glide.z - glide.fromZ) * k;
      if (t >= 1) glide = null;
      place();
    }
    if (swing) {
      const t = clamp((time - swing.start) / swing.duration, 0, 1), k = t * t * (3 - 2 * t);
      for (const key of ['tilt', 'turn', 'zoom']) view[key] = swing.from[key] + (swing.to[key] - swing.from[key]) * k;
      if (t >= 1) swing = null;
      place();
      dirty = true;
    } else if (posed && !reducedMotion()) { view.turn = 0.42 + Math.sin(time / 9000) * 0.12; place(); }
    const busy = Boolean(glide) || Boolean(swing) || motions.length > 0 || motes.length > 0 || fogMoving || actorsMoving;
    // Rippling water and drill do not need every frame; a slow machine skips them.
    const rest = reducedMotion() ? Infinity : low ? 1500 : quality.ratio < 0.8 ? 180 : time - touched > 20000 ? 90 : 33;
    if (!busy && !dirty && time - lastFrame < rest) return;
    const delta = Math.min(100, time - lastTick);
    lastTick = time;
    if (fogMoving) stepFog(delta);
    dirty = false;
    const start = now();
    render(time);
    judge(busy ? time - lastFrame : 0, now() - start);
    lastFrame = time;
  }
  // Watches real frame times while things move and steps the picture down if they lag.
  function judge(gap, cost) {
    if (quality.settled) return;
    // Longer gaps than this are a tab coming back from sleep, not a slow frame.
    if ((gap > 34 && gap < 2500) || cost > 30) quality.slow += gap > 120 || cost > 120 ? 5 : 1; else if (gap) { quality.fast += 1; if (quality.fast % 4 === 0) quality.slow = Math.max(0, quality.slow - 1); }
    if (quality.slow < 14) return;
    quality.slow = 0; quality.fast = 0;
    if (quality.ratio > 0.75) quality.ratio = quality.ratio > 0.9 ? 0.75 : 0.6;
    else if (quality.shadows) { quality.shadows = false; sun.castShadow = false; }
    else if (quality.ratio > 0.5) quality.ratio = 0.5;
    else quality.settled = true;
    resize();
  }

  function shake(strength = 1) {
    const frame = canvas.parentNode;
    if (!frame || reducedMotion()) return;
    frame.classList.remove('shake', 'shake-hard');
    void frame.offsetWidth;
    frame.classList.add(strength > 1 ? 'shake-hard' : 'shake');
  }

  const overlay = createOverlay(canvas);
  if (typeof ResizeObserver === 'function') {
    let last = '';
    new ResizeObserver(() => {
      const key = `${canvas.clientWidth}x${canvas.clientHeight}`;
      if (key === last) return;
      last = key;
      resize();
      repaint?.();
    }).observe(canvas);
  }
  requestAnimationFrame(tick);

  return {
    resize,
    focus: (x, y) => moveTo(x + 0.5, y + 0.5, false),
    glideTo: (x, y) => moveTo(x + 0.5, y + 0.5, true),
    ensureVisible(x, y) {
      const { w, h } = size(), at = tilePoint(x, y), pad = 90;
      const inside = at.x > insets.left + pad && at.x < w - insets.right - pad && at.y > insets.top + pad && at.y < h - insets.bottom - pad;
      if (!inside) moveTo(x + 0.5, y + 0.5, true);
    },
    pan: (dx, dy) => moveTo(view.x + dx, view.z + dy, false),
    panByPixels(dx, dy) {
      const { w } = size();
      const perTile = w / (2 * Math.tan((FOV * Math.PI) / 360) * view.distance * camera.aspect);
      moveTo(view.x - dx / perTile, view.z - dy / (perTile * Math.sin(view.tilt)), false);
    },
    zoomBy(delta) {
      const next = clamp(view.zoom * (1 + delta), 0.5, 2.4);
      if (Math.abs(next - view.zoom) < 0.001) return false;
      view.zoom = next;
      place();
      return true;
    },
    // The title looks across the table from low down; play looks onto it from above.
    pose(name) {
      const to = name === 'title' ? { tilt: 0.36, turn: 0.42, zoom: 1.75 } : { tilt: PLAY_TILT, turn: 0, zoom: 1 };
      posed = name === 'title';
      if (posed || reducedMotion()) { Object.assign(view, to); swing = null; place(); dirty = true; }
      else swing = { from: { tilt: view.tilt, turn: view.turn, zoom: view.zoom }, to, start: now(), duration: 1500 };
    },
    setInsets(next) { insets = { ...insets, ...next }; place(); },
    tileAtPoint,
    pointOfTile(x, y) { const rect = canvas.getBoundingClientRect(), at = tilePoint(x, y); return { x: rect.left + at.x, y: rect.top + at.y }; },
    minimapAt: (clientX, clientY) => overlay.minimapAt(clientX, clientY),
    paint,
    play,
    clearMotion() { motions.length = 0; motes.length = 0; dirty = true; },
    watch(callback) { repaint = callback; },
    quality: () => ({ ...quality, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
    shake,
    movementField: () => view.field,
    road: () => view.road,
    buildSites: () => view.sites
  };
}

// The table under the chart: dark boards, and a bronze-inlaid frame with a Greek key.
function tableTop() {
  const group = new Group();
  const board = document.createElement('canvas');
  board.width = 512; board.height = 512;
  const g = board.getContext('2d');
  g.fillStyle = '#3a2415'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4; i += 1) {
    g.fillStyle = ['#3f2817', '#352013', '#432b19', '#382315'][i]; g.fillRect(0, i * 128, 512, 126);
    g.fillStyle = '#1b0f08'; g.fillRect(0, i * 128 + 125, 512, 3);
    for (let k = 0; k < 46; k += 1) { g.strokeStyle = `rgba(${k % 2 ? '20,10,5' : '110,70,40'}, ${0.05 + Math.random() * 0.12})`; g.beginPath(); const y = i * 128 + Math.random() * 124; g.moveTo(0, y); g.bezierCurveTo(170, y + Math.random() * 9 - 4, 340, y + Math.random() * 9 - 4, 512, y); g.stroke(); }
  }
  const grain = new CanvasTexture(board);
  grain.colorSpace = SRGBColorSpace; grain.wrapS = grain.wrapT = RepeatWrapping; grain.repeat.set(14, 11);
  const top = new Mesh(new PlaneGeometry(140, 110).rotateX(-Math.PI / 2), new MeshLambertMaterial({ map: grain }));
  top.position.set(MAP_WIDTH / 2, -0.42, MAP_HEIGHT / 2);
  top.receiveShadow = true;
  group.add(top);

  const key = document.createElement('canvas');
  key.width = 128; key.height = 128;
  const k = key.getContext('2d');
  k.fillStyle = '#5b2a1c'; k.fillRect(0, 0, 128, 128);
  k.strokeStyle = '#d9a648'; k.lineWidth = 9; k.lineJoin = 'miter';
  k.beginPath(); k.moveTo(0, 104); k.lineTo(104, 104); k.lineTo(104, 26); k.lineTo(34, 26); k.lineTo(34, 78); k.lineTo(72, 78); k.lineTo(72, 54); k.stroke();
  k.beginPath(); k.moveTo(104, 104); k.lineTo(128, 104); k.stroke();
  k.fillStyle = '#d9a648'; k.fillRect(0, 0, 128, 7); k.fillRect(0, 121, 128, 7);
  const meander = (length) => { const t = new CanvasTexture(key); t.colorSpace = SRGBColorSpace; t.wrapS = RepeatWrapping; t.repeat.set(Math.round(length / 0.62), 1); t.anisotropy = 4; return new MeshLambertMaterial({ map: t }); };
  const side = new MeshLambertMaterial({ color: '#4a2a18' });
  const edge = (length, x, z, turn) => {
    const bar = new Mesh(new BoxGeometry(length, 0.52, 0.62), [side, side, meander(length), side, side, side]);
    bar.position.set(x, -0.13, z); bar.rotation.y = turn; bar.castShadow = true; bar.receiveShadow = true;
    group.add(bar);
  };
  edge(MAP_WIDTH + 1.24, MAP_WIDTH / 2, -0.31, 0); edge(MAP_WIDTH + 1.24, MAP_WIDTH / 2, MAP_HEIGHT + 0.31, 0);
  edge(MAP_HEIGHT, -0.31, MAP_HEIGHT / 2, Math.PI / 2); edge(MAP_HEIGHT, MAP_WIDTH + 0.31, MAP_HEIGHT / 2, Math.PI / 2);
  return group;
}

