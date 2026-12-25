// The land on the war table: one sculpted sheet for the whole map, water that runs in the
// low ground, and a shader that keeps undiscovered country as a flat parchment chart.
import {
  BufferAttribute, BufferGeometry, Color, DataTexture, LinearFilter, Mesh, MeshLambertMaterial, NearestFilter, RGBAFormat, ShaderMaterial, UnsignedByteType, UniformsLib, UniformsUtils
} from '../../vendor/three.min.js';
import { MAP_HEIGHT, MAP_WIDTH } from '../content.js';
import { MEMORY_GLSL, NOISE_GLSL, risingDepth, shared } from './kit.js';

export const WATER_LEVEL = -0.075;
const STEP = 7; // grid cells per tile
const BASE = { plains: 0.05, forest: 0.07, hills: 0.4, mountains: 0.62, river: -0.27, marsh: -0.045, ruins: 0.06, blight: 0.02 };
const INK = {
  plains: ['#86944c', '#a2a458', '#6f8743'],
  forest: ['#5f7040', '#6d7a44', '#4f6338'],
  hills: ['#a99b66', '#96935a', '#b9a878'],
  mountains: ['#8b8378', '#9c9388', '#736b62'],
  river: ['#8d8259', '#7f7a55', '#978b61'],
  marsh: ['#6a6f46', '#5d6744', '#77774c'],
  ruins: ['#a89c74', '#9c9668', '#b3a884'],
  blight: ['#7a7350', '#6b6648', '#857b58']
};
const palettes = Object.fromEntries(Object.entries(INK).map(([key, list]) => [key, list.map((hex) => new Color(hex))]));
const cliff = new Color('#7d7063');
const snow = new Color('#f1efe9');
const sand = new Color('#c9b684');

function hash(x, y) {
  let n = Math.imul(x + 1013, 374761393) + Math.imul(y + 9176, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
function noise(x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  let tx = x - x0, ty = y - y0;
  tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
  const a = hash(x0, y0), b = hash(x0 + 1, y0), c = hash(x0, y0 + 1), d = hash(x0 + 1, y0 + 1);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// How strongly each neighbouring tile's terrain shows at a point. Coastlines wander a
// little, so no edge on the map is a straight line.
function blend(terrainAt, x, z, visit) {
  const wx = x + (noise(x * 1.9, z * 1.9) - 0.5) * 0.5 + (noise(x * 5.1 + 40, z * 5.1) - 0.5) * 0.16;
  const wz = z + (noise(x * 1.9 + 90, z * 1.9 + 30) - 0.5) * 0.5 + (noise(x * 5.1, z * 5.1 + 70) - 0.5) * 0.16;
  const tx = Math.floor(wx), tz = Math.floor(wz);
  let total = 0;
  const found = [];
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const cx = clamp(tx + dx, 0, MAP_WIDTH - 1), cz = clamp(tz + dz, 0, MAP_HEIGHT - 1);
      const distance = Math.max(Math.abs(wx - (tx + dx + 0.5)), Math.abs(wz - (tz + dz + 0.5)));
      const weight = 1 - smooth(0.34, 0.72, distance);
      if (weight <= 0) continue;
      total += weight;
      found.push([terrainAt(cx, cz), weight]);
    }
  }
  for (const [kind, weight] of found) visit(kind, weight / total);
}

export function buildGround(state) {
  const kinds = state.map.tiles.map((tile) => (BASE[tile.terrain] === undefined ? 'plains' : tile.terrain));
  const terrainAt = (x, z) => kinds[z * MAP_WIDTH + x];

  const heightAt = (x, z) => {
    let height = 0, rough = 0, peak = 0;
    blend(terrainAt, x, z, (kind, weight) => {
      height += BASE[kind] * weight;
      if (kind === 'mountains') peak += weight;
      if (kind === 'hills') rough += weight;
    });
    height += (noise(x * 0.8, z * 0.8) - 0.5) * 0.09 * (height > -0.02 ? 1 : 0.2);
    if (rough) height += (noise(x * 2.3 + 5, z * 2.3) - 0.42) * 0.3 * rough;
    if (peak) {
      const ridge = 1 - Math.abs(noise(x * 1.7 + 11, z * 1.7 + 3) * 2 - 1);
      const crag = 1 - Math.abs(noise(x * 4.3, z * 4.3 + 17) * 2 - 1);
      height += peak * peak * (ridge * 0.95 + crag * 0.34 - 0.12);
    }
    return height;
  };

  const cols = MAP_WIDTH * STEP + 1, rows = MAP_HEIGHT * STEP + 1;
  const heights = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j += 1) for (let i = 0; i < cols; i += 1) heights[j * cols + i] = heightAt(i / STEP, j / STEP);
  const sample = (x, z) => {
    const fx = clamp(x * STEP, 0, cols - 1.001), fz = clamp(z * STEP, 0, rows - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const at = j * cols + i;
    return (heights[at] * (1 - tx) + heights[at + 1] * tx) * (1 - tz) + (heights[at + cols] * (1 - tx) + heights[at + cols + 1] * tx) * tz;
  };

  const position = new Float32Array(cols * rows * 3), normal = new Float32Array(cols * rows * 3), color = new Float32Array(cols * rows * 3), stony = new Float32Array(cols * rows);
  const mixed = new Color();
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      const at = j * cols + i, x = i / STEP, z = j / STEP, y = heights[at];
      position.set([x, y, z], at * 3);
      const left = heights[j * cols + Math.max(0, i - 1)], right = heights[j * cols + Math.min(cols - 1, i + 1)];
      const up = heights[Math.max(0, j - 1) * cols + i], down = heights[Math.min(rows - 1, j + 1) * cols + i];
      const nx = (left - right) * STEP * 0.5, nz = (up - down) * STEP * 0.5, length = Math.hypot(nx, 1, nz);
      normal.set([nx / length, 1 / length, nz / length], at * 3);
      mixed.setRGB(0, 0, 0);
      let rock = 0;
      const shade = noise(x * 0.7 + 3, z * 0.7), fleck = noise(x * 2.6, z * 2.6 + 9);
      blend(terrainAt, x, z, (kind, weight) => {
        const [a, b, c] = palettes[kind];
        const pick = shade < 0.5 ? c : b, share = Math.abs(shade - 0.5) * 1.6;
        mixed.r += (a.r + (pick.r - a.r) * share) * weight;
        mixed.g += (a.g + (pick.g - a.g) * share) * weight;
        mixed.b += (a.b + (pick.b - a.b) * share) * weight;
        if (kind === 'mountains') rock += weight;
      });
      const slope = 1 - 1 / length;
      if (rock < 0.5) mixed.lerp(sand, smooth(WATER_LEVEL + 0.085, WATER_LEVEL + 0.01, y) * 0.75);
      mixed.lerp(cliff, clamp(smooth(0.16, 0.42, slope) * 0.8, 0, 1));
      mixed.lerp(snow, rock * smooth(1.02, 1.3, y + fleck * 0.16));
      stony[at] = clamp(rock + smooth(0.18, 0.4, slope), 0, 1);
      color.set([mixed.r, mixed.g, mixed.b], at * 3);
    }
  }
  const index = [], waterIndex = [];
  for (let j = 0; j < rows - 1; j += 1) {
    for (let i = 0; i < cols - 1; i += 1) {
      const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
      index.push(a, c, b, b, c, d);
      if (Math.min(heights[a], heights[b], heights[c], heights[d]) < WATER_LEVEL + 0.03) waterIndex.push(a, c, b, b, c, d);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('color', new BufferAttribute(color, 3));
  geometry.setAttribute('stony', new BufferAttribute(stony, 1));
  geometry.setIndex(index);

  const wet = new Float32Array(position);
  const depth = new Float32Array(cols * rows);
  for (let at = 0; at < cols * rows; at += 1) { wet[at * 3 + 1] = WATER_LEVEL; depth[at] = WATER_LEVEL - heights[at]; }
  const waterGeometry = new BufferGeometry();
  waterGeometry.setAttribute('position', new BufferAttribute(wet, 3));
  waterGeometry.setAttribute('depth', new BufferAttribute(depth, 1));
  waterGeometry.setIndex(waterIndex);
  return { geometry, waterGeometry, heightAt: sample, terrainAt };
}

function sheet(filter) {
  const texture = new DataTexture(new Uint8Array(MAP_WIDTH * MAP_HEIGHT * 4), MAP_WIDTH, MAP_HEIGHT, RGBAFormat, UnsignedByteType);
  texture.minFilter = filter; texture.magFilter = filter; texture.needsUpdate = true;
  return texture;
}

export const marks = { value: sheet(NearestFilter) };
export const pointerTile = { value: [-9, -9] };
shared.fog.value = sheet(LinearFilter);
shared.tint.value = sheet(LinearFilter);

// Tile markings are painted by the ground itself, so they drape over hills and river banks.
// A region is washed lightly and outlined only where it ends.
const MARKS_GLSL = `
  uniform sampler2D uMarks; uniform vec2 uPointer;
  vec4 markAt(vec2 tile) {
    if (tile.x < 0.0 || tile.y < 0.0 || tile.x >= ${MAP_WIDTH}.0 || tile.y >= ${MAP_HEIGHT}.0) return vec4(0.0);
    return texture2D(uMarks, (tile + 0.5) / vec2(${MAP_WIDTH}.0, ${MAP_HEIGHT}.0));
  }
  float differs(vec4 a, vec4 b) { return step(0.04, distance(a, b)); }
  vec3 withMarks(vec3 color, vec2 p) {
    vec2 tile = floor(p); vec2 f = p - tile;
    vec4 mark = markAt(tile);
    if (mark.a > 0.01) {
      float edge = 0.0; float w = 0.045;
      edge = max(edge, differs(mark, markAt(tile + vec2(-1.0, 0.0))) * smoothstep(w + 0.02, w, f.x));
      edge = max(edge, differs(mark, markAt(tile + vec2(1.0, 0.0))) * smoothstep(w + 0.02, w, 1.0 - f.x));
      edge = max(edge, differs(mark, markAt(tile + vec2(0.0, -1.0))) * smoothstep(w + 0.02, w, f.y));
      edge = max(edge, differs(mark, markAt(tile + vec2(0.0, 1.0))) * smoothstep(w + 0.02, w, 1.0 - f.y));
      vec2 q = abs(f - 0.5);
      float cell = smoothstep(0.47, 0.44, max(q.x, q.y));
      color = mix(color, mark.rgb, mark.a * (0.45 + 0.55 * cell));
      color = mix(color, mix(mark.rgb, vec3(1.0), 0.25), edge * 0.95);
    }
    if (all(equal(tile, uPointer))) {
      vec2 q = abs(f - 0.5);
      float corner = smoothstep(0.39, 0.41, max(q.x, q.y)) * smoothstep(0.48, 0.46, max(q.x, q.y)) * step(0.22, min(q.x, q.y));
      color = mix(color, vec3(1.0, 0.97, 0.86), corner * 0.95 + 0.07);
    }
    return color;
  }
`;

const PAPER_GLSL = `
  vec3 paper(vec2 p) {
    float fibre = fbm(p * 7.0) * 0.5 + fbm(p * vec2(1.2, 22.0)) * 0.22 + fbm(p * 0.35) * 0.55;
    vec3 sheet = mix(vec3(0.40, 0.275, 0.155), vec3(0.64, 0.475, 0.285), fibre);
    vec2 g = abs(fract(p) - 0.5);
    float line = smoothstep(0.485, 0.5, max(g.x, g.y));
    return mix(sheet, vec3(0.36, 0.23, 0.13), line * 0.22);
  }
`;

export function groundMaterial() {
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uFog: shared.fog, uTint: shared.tint, uTime: shared.time, uMarks: marks, uPointer: pointerTile });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uFog; attribute float stony; varying vec2 vPlace; varying float vStony; varying float vHigh;`)
      .replace('#include <beginnormal_vertex>', `
        vec2 seenHere = texture2D(uFog, position.xz / vec2(${MAP_WIDTH}.0, ${MAP_HEIGHT}.0)).rg;
        float rise = smoothstep(0.35, 0.92, seenHere.r);
        vec3 objectNormal = normalize(mix(vec3(0.0, 1.0, 0.0), normal, rise));`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = vec3(position.x, position.y * rise, position.z);
        vPlace = position.xz; vStony = stony; vHigh = position.y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uFog; uniform sampler2D uTint; uniform float uTime; varying vec2 vPlace; varying float vStony; varying float vHigh;
        ${NOISE_GLSL} ${MEMORY_GLSL} ${MARKS_GLSL} ${PAPER_GLSL}`)
      .replace('#include <color_fragment>', `
        vec2 mapSize = vec2(${MAP_WIDTH}.0, ${MAP_HEIGHT}.0);
        vec2 wander = vec2(fbm(vPlace * 2.4), fbm(vPlace * 2.4 + 31.0)) - 0.5;
        vec2 seen = texture2D(uFog, (vPlace + wander * 0.7) / mapSize).rg;
        float found = smoothstep(0.42, 0.62, seen.r);
        vec3 land = vColor.rgb;
        float grain = fbm(vPlace * 9.0);
        float blade = vnoise(vPlace * vec2(46.0, 30.0));
        land *= mix(0.80 + grain * 0.36 + (blade - 0.5) * 0.16, 0.66 + fbm(vPlace * vec2(5.0, 11.0)) * 0.66, vStony);
        float tuft = smoothstep(0.80, 0.86, vnoise(vPlace * 11.0)) * (1.0 - vStony) * step(0.0, vHigh);
        land = mix(land, land * vec3(1.18, 1.16, 0.8), tuft * 0.6);
        vec4 tint = texture2D(uTint, (vPlace + wander * 0.8) / mapSize);
        float rot = smoothstep(0.12, 0.7, tint.r + (grain - 0.5) * 0.35);
        float crack = smoothstep(0.055, 0.0, abs(vnoise(vPlace * 3.4) - 0.5)) ;
        vec3 dead = mix(vec3(0.150, 0.118, 0.150), vec3(0.265, 0.215, 0.235), grain);
        land = mix(land, dead, rot * 0.92);
        float veins = crack * smoothstep(0.55, 1.0, rot);
        diffuseColor.rgb = mix(paper(vPlace), land, found);
        float shore = smoothstep(0.0, 0.5, found) * smoothstep(1.0, 0.5, found);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.11, 0.06), shore * 0.62);`)
      .replace('#include <opaque_fragment>', `
        outgoingLight += vec3(0.18, 0.62, 0.22) * veins * found * (0.55 + 0.25 * sin(uTime * 1.4 + vPlace.x));
        outgoingLight = mix(outgoingLight, asMemory(outgoingLight, seen.g), found);
        outgoingLight = withMarks(outgoingLight, vPlace);
        #include <opaque_fragment>`);
  };
  return material;
}

export function waterMaterial() {
  const material = new ShaderMaterial({
    lights: true,
    transparent: true,
    depthWrite: false,
    uniforms: UniformsUtils.merge([UniformsLib.lights, {}]),
    vertexShader: `
      attribute float depth; varying float vDepth; varying vec2 vPlace; varying vec3 vView;
      void main() { vDepth = depth; vPlace = position.xz; vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `
      uniform sampler2D uFog; uniform float uTime; varying float vDepth; varying vec2 vPlace; varying vec3 vView;
      ${NOISE_GLSL} ${MEMORY_GLSL} ${MARKS_GLSL}
      void main() {
        vec2 wander = vec2(fbm(vPlace * 2.4), fbm(vPlace * 2.4 + 31.0)) - 0.5;
        vec2 seen = texture2D(uFog, (vPlace + wander * 0.7) / vec2(${MAP_WIDTH}.0, ${MAP_HEIGHT}.0)).rg;
        float found = smoothstep(0.5, 0.66, seen.r);
        if (found < 0.02 || vDepth < -0.02) discard;
        vec2 flow = vPlace * vec2(3.2, 2.6);
        float a = vnoise(flow + vec2(uTime * 0.22, uTime * 0.5));
        float b = vnoise(flow * 1.9 - vec2(uTime * 0.34, uTime * 0.18) + 9.0);
        float ripple = a * 0.6 + b * 0.4;
        vec3 normal = normalize(vec3((a - 0.5) * 0.4, 1.0, (b - 0.5) * 0.4));
        vec3 shallow = vec3(0.16, 0.40, 0.40), deep = vec3(0.03, 0.135, 0.205);
        vec3 color = mix(shallow, deep, smoothstep(0.0, 0.17, vDepth + (ripple - 0.5) * 0.03));
        vec3 view = normalize(-vView);
        color = mix(color, vec3(0.50, 0.60, 0.60), pow(1.0 - max(dot(normal, view), 0.0), 3.0) * 0.6);
        vec3 half_ = normalize(view + normalize(vec3(-0.55, 0.8, -0.32)));
        color += vec3(1.0, 0.92, 0.72) * pow(max(dot(normal, half_), 0.0), 160.0) * 0.55;
        float band = sin((vDepth * 62.0) - uTime * 1.5 + ripple * 5.0);
        float foam = smoothstep(0.05, 0.0, vDepth) * smoothstep(0.1, 0.8, band * 0.5 + 0.5) + smoothstep(0.014, 0.0, vDepth);
        color = mix(color, vec3(0.93, 0.95, 0.88), clamp(foam, 0.0, 1.0) * 0.62);
        color = asMemory(color, seen.g);
        color = withMarks(color, vPlace);
        gl_FragColor = vec4(color, found * smoothstep(-0.02, 0.012, vDepth) * mix(0.72, 0.96, smoothstep(0.0, 0.12, vDepth)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  Object.assign(material.uniforms, { uFog: shared.fog, uTime: shared.time, uMarks: marks, uPointer: pointerTile });
  return material;
}

export function groundMeshes(state) {
  const built = buildGround(state);
  const land = new Mesh(built.geometry, groundMaterial());
  land.customDepthMaterial = risingDepth(true);
  land.receiveShadow = true;
  land.castShadow = true;
  const water = new Mesh(built.waterGeometry, waterMaterial());
  water.renderOrder = 1;
  return { ...built, land, water };
}
