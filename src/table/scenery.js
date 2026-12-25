// Everything that grows or stands on the land by itself: trees, rocks, reeds, broken
// columns, dead trees, and the paved road. Each kind is one instanced mesh.
import { Color, InstancedMesh, Object3D } from '../../vendor/three.min.js';
import { MAP_HEIGHT, MAP_WIDTH } from '../content.js';
import { makeRandom, model, modelMaterial, risingDepth } from './kit.js';

const swaying = modelMaterial({ sway: 0.045, rim: 0.25 });
const depth = risingDepth();
const still = modelMaterial({ rim: 0.2 });

const KINDS = {
  oak: () => model()
    .post('#5b4028', 0.022, 0.036, 0.2, [0, 0, 0], 6)
    .ball('#5b7336', 0.15, [0, 0.27, 0], [1, 0.86, 1], 1)
    .ball('#728544', 0.115, [0.07, 0.36, 0.02], [1, 0.9, 1], 1)
    .ball('#4a6230', 0.105, [-0.09, 0.3, 0.05], [1, 0.9, 1], 1)
    .ball('#86924f', 0.07, [0.01, 0.43, -0.02], 1, 1),
  olive: () => model()
    .post('#6b5338', 0.018, 0.04, 0.15, [0, 0, 0], 5, [0, 0, 0.15])
    .ball('#8a9c63', 0.12, [0.0, 0.22, 0], [1.15, 0.72, 1.05], 1)
    .ball('#9dac77', 0.08, [0.08, 0.27, 0.03], [1, 0.8, 1], 1),
  cypress: () => model()
    .post('#5a4229', 0.015, 0.022, 0.08, [0, 0, 0], 5)
    .add(cypressCrown(), '#3d5434', [0, 0.06, 0])
    ,
  pine: () => model()
    .post('#53391f', 0.018, 0.028, 0.14, [0, 0, 0], 5)
    .cone('#3f5c3a', 0.15, 0.2, [0, 0.1, 0], 7)
    .cone('#4c6a43', 0.118, 0.19, [0, 0.21, 0], 7, [0, 0.4, 0])
    .cone('#5c784b', 0.08, 0.18, [0, 0.33, 0], 7, [0, 0.8, 0]),
  boulder: () => model().rock('#8f877b', 0.09, [0, 0.04, 0], [1.2, 0.8, 1], [0.3, 0.6, 0.1]).rock('#a49b8d', 0.05, [0.1, 0.02, 0.05], 1, [1, 0.2, 0.5]),
  reeds: () => {
    const m = model();
    for (let i = 0; i < 7; i += 1) m.cone(i % 2 ? '#8c9a4e' : '#71853f', 0.012, 0.13 + (i % 3) * 0.035, [Math.cos(i * 2.4) * 0.05, 0, Math.sin(i * 2.4) * 0.05], 3, [Math.sin(i) * 0.16, 0, Math.cos(i * 1.7) * 0.16]);
    return m.cyl('#6a4a2a', 0.011, 0.011, 0.04, [0.02, 0.16, 0.01], 5).cyl('#6a4a2a', 0.011, 0.011, 0.04, [-0.04, 0.14, 0.02], 5);
  },
  flower: () => model().cone('#7ba13f', 0.02, 0.05, [0, 0, 0], 4).ball('#e6c65c', 0.014, [0, 0.055, 0], 1, 0).ball('#d9674a', 0.013, [0.05, 0.04, 0.02], 1, 0).ball('#efe9d6', 0.013, [-0.03, 0.04, 0.045], 1, 0),
  column: () => model().block('#c9bfa6', 0.13, 0.03, 0.13).post('#ddd3bb', 0.038, 0.044, 0.28, [0, 0.03, 0], 9).block('#c9bfa6', 0.11, 0.028, 0.11, [0, 0.3, 0]),
  stump: () => model().block('#c2b79c', 0.13, 0.03, 0.13).post('#d6ccb2', 0.04, 0.044, 0.12, [0, 0.03, 0], 9).cyl('#cfc4aa', 0.038, 0.04, 0.22, [0.16, 0.04, 0.05], 9, [0, 0.5, Math.PI / 2]).block('#bdb297', 0.09, 0.05, 0.07, [-0.12, 0, 0.1], [0, 0.7, 0.2]),
  deadwood: () => model()
    .post('#2f2830', 0.012, 0.034, 0.3, [0, 0, 0], 5, [0, 0, 0.08])
    .post('#2f2830', 0.005, 0.014, 0.17, [-0.01, 0.2, 0], 4, [0, 0, 0.85])
    .post('#2f2830', 0.005, 0.014, 0.16, [-0.015, 0.17, 0], 4, [0.2, 0, -0.95])
    .post('#2f2830', 0.004, 0.01, 0.11, [-0.02, 0.28, 0], 4, [0.8, 0, -0.3]),
  bones: () => model()
    .ring('#d8d0b8', 0.075, 0.009, [0, 0.0, 0], [0, 0, 0], 4, 8, Math.PI).ring('#cfc6ab', 0.066, 0.008, [0, 0.0, 0.055], [0, 0, 0], 4, 8, Math.PI).ring('#d8d0b8', 0.054, 0.008, [0, 0.0, 0.105], [0, 0, 0], 4, 8, Math.PI)
    .orb('#e6dfc9', 0.032, [0.01, 0.028, -0.09]),
  paver: () => model().block('#b9ab8d', 0.15, 0.045, 0.12, [0, -0.02, 0]),
  kerb: () => model().block('#8f836b', 0.13, 0.05, 0.045, [0, -0.02, 0])
};

function cypressCrown() {
  const shape = model().cone('#fff', 0.062, 0.42, [0, 0, 0], 7).bake();
  const at = shape.attributes.position;
  for (let i = 0; i < at.count; i += 1) {
    const y = at.getY(i);
    const swell = y < 0.01 ? 0.55 : 1;
    at.setXYZ(i, at.getX(i) * swell, y, at.getZ(i) * swell);
  }
  return shape;
}

export function buildScenery(state, heightAt) {
  const places = Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, []]));
  const put = (kind, x, z, size, turn, shade = 1, lift = 0) => places[kind].push([x, heightAt(x, z) + lift, z, size, turn, shade]);
  state.map.tiles.forEach((tile, index) => {
    const x = index % MAP_WIDTH, z = Math.floor(index / MAP_WIDTH);
    const random = makeRandom(index * 7919 + 17);
    const ring = (count, near, far, kinds, small, big, open = 0) => {
      const start = random() * 6.3;
      for (let i = 0; i < count; i += 1) {
        const angle = start + (i / count) * Math.PI * 2 + (random() - 0.5) * 0.6;
        const reach = near + (far - near) * random();
        const px = x + 0.5 + Math.cos(angle) * reach, pz = z + 0.5 + Math.sin(angle) * reach;
        if (open && Math.sin(angle) > open) continue;
        put(kinds[Math.floor(random() * kinds.length)], px, pz, small + (big - small) * random(), random() * 6.3, 0.86 + random() * 0.28);
      }
    };
    if (tile.terrain === 'forest') {
      // The middle of the tile is a clearing, so a company in the woods can still be seen.
      const conifer = ((x * 3 + z * 5) % 7) < 3;
      ring(8, 0.34, 0.5, conifer ? ['pine', 'pine', 'oak'] : ['oak', 'oak', 'pine'], 0.72, 1.12, 0.92);
      if (random() < 0.6) put('boulder', x + 0.2 + random() * 0.6, z + 0.2 + random() * 0.6, 0.5, random() * 6);
    } else if (tile.terrain === 'plains') {
      const roll = random();
      if (roll < 0.10) ring(2, 0.36, 0.46, ['olive', 'cypress'], 0.8, 1.1);
      else if (roll < 0.17) put('boulder', x + 0.15 + random() * 0.7, z + 0.1, 0.4 + random() * 0.4, random() * 6);
      if (random() < 0.4) for (let i = 0; i < 3; i += 1) put('flower', x + random(), z + random(), 0.8 + random() * 0.6, random() * 6);
    } else if (tile.terrain === 'hills') {
      ring(2, 0.34, 0.47, ['boulder', 'cypress', 'olive', 'boulder'], 0.7, 1.15);
    } else if (tile.terrain === 'marsh') {
      ring(9, 0.2, 0.49, ['reeds'], 0.7, 1.25);
    } else if (tile.terrain === 'ruins') {
      ring(4, 0.33, 0.42, ['column', 'column', 'stump'], 0.85, 1.15);
      put('stump', x + 0.3, z + 0.7, 0.8, random() * 6);
    } else if (tile.terrain === 'blight') {
      ring(3, 0.3, 0.46, ['deadwood', 'deadwood', 'bones'], 0.8, 1.2);
    } else if (tile.terrain === 'mountains') {
      ring(3, 0.3, 0.48, ['boulder', 'boulder', 'pine'], 0.7, 1.4);
    }
  });
  const holder = new Object3D();
  for (const [kind, list] of Object.entries(places)) if (list.length) holder.add(instances(kind, list));
  return holder;
}

function instances(kind, list) {
  const mesh = new InstancedMesh(KINDS[kind]().bake(), ['paver', 'kerb', 'column', 'stump', 'boulder', 'bones'].includes(kind) ? still : swaying, list.length);
  const dummy = new Object3D(), shade = new Color();
  list.forEach(([x, y, z, size, turn, light, pitch = 0, roll = 0], index) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(pitch, turn, roll);
    dummy.scale.setScalar(size);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
    mesh.setColorAt(index, shade.setScalar(light));
  });
  mesh.castShadow = kind !== 'flower' && kind !== 'paver';
  mesh.customDepthMaterial = depth;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

// Roman roads: courses of paving between the middles of linked road tiles.
export function buildRoads(state, heightAt, known) {
  const holder = new Object3D();
  const pavers = [], kerbs = [];
  const roadAt = (x, z) => x >= 0 && z >= 0 && x < MAP_WIDTH && z < MAP_HEIGHT && state.map.tiles[z * MAP_WIDTH + x]?.road && known(x, z);
  for (let z = 0; z < MAP_HEIGHT; z += 1) {
    for (let x = 0; x < MAP_WIDTH; x += 1) {
      if (!roadAt(x, z)) continue;
      const random = makeRandom(z * 991 + x * 37 + 5);
      const links = [[1, 0], [0, 1], [-1, 0], [0, -1]].filter(([dx, dz]) => roadAt(x + dx, z + dz));
      const lay = (px, pz, dx, dz) => {
        const y = Math.max(heightAt(px, pz), -0.05) + 0.018;
        const pitch = Math.atan2(heightAt(px + dx * 0.1, pz + dz * 0.1) - heightAt(px - dx * 0.1, pz - dz * 0.1), 0.2);
        return [px, y, pz, 0.88 + random() * 0.24, Math.atan2(dz, dx) * -1 + (random() - 0.5) * 0.24, 0.82 + random() * 0.32, 0, pitch];
      };
      if (!links.length) for (let i = 0; i < 6; i += 1) pavers.push(lay(x + 0.5 + Math.cos(i) * 0.13, z + 0.5 + Math.sin(i) * 0.13, 1, 0));
      for (const [dx, dz] of links) {
        for (let step = 0; step < 4; step += 1) {
          const along = (step + 0.25) * 0.128;
          for (const across of [-0.125, 0, 0.125]) {
            const shift = across === 0 ? 0.06 : 0;
            pavers.push(lay(x + 0.5 + dx * (along + shift) - dz * across, z + 0.5 + dz * (along + shift) + dx * across, dx, dz));
          }
          if (step > 0) for (const across of [-0.205, 0.205]) kerbs.push(lay(x + 0.5 + dx * along - dz * across, z + 0.5 + dz * along + dx * across, dx, dz));
        }
      }
    }
  }
  if (pavers.length) holder.add(instances('paver', pavers));
  if (kerbs.length) holder.add(instances('kerb', kerbs));
  return holder;
}
