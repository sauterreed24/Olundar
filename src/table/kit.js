// Small modelling kit for the war table: build a model out of coloured primitives, bake
// it into one flat-shaded geometry, and light it with materials that know the fog.
import {
  BoxGeometry, BufferAttribute, Color, ConeGeometry, CylinderGeometry, DodecahedronGeometry, Euler, Float32BufferAttribute,
  BufferGeometry, IcosahedronGeometry, Matrix4, MeshDepthMaterial, MeshLambertMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3
} from '../../vendor/three.min.js';
import { MAP_HEIGHT, MAP_WIDTH } from '../content.js';

const TAU = Math.PI * 2;
const scratchColor = new Color();

export function makeRandom(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// A model under construction. Every shape takes a colour, a place, a turn, and an
// optional glow (0 to 1) for windows, embers and grave-fire.
export function model() {
  const parts = [];
  const add = (geometry, color, at = [0, 0, 0], turn = [0, 0, 0], scale = 1, glow = 0) => {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const size = Array.isArray(scale) ? scale : [scale, scale, scale];
    flat.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(...size)));
    parts.push({ flat, color, glow });
    return api;
  };
  const api = {
    box: (color, w, h, d, at, turn, glow) => add(new BoxGeometry(w, h, d), color, at, turn, 1, glow),
    // Stands on its base: `at` is the middle of the foot.
    block: (color, w, h, d, [x, y, z] = [0, 0, 0], turn, glow) => add(new BoxGeometry(w, h, d).translate(0, h / 2, 0), color, [x, y, z], turn, 1, glow),
    post: (color, top, bottom, h, [x, y, z] = [0, 0, 0], sides = 8, turn, glow) => add(new CylinderGeometry(top, bottom, h, sides).translate(0, h / 2, 0), color, [x, y, z], turn, 1, glow),
    cyl: (color, top, bottom, h, at, sides = 8, turn, glow) => add(new CylinderGeometry(top, bottom, h, sides), color, at, turn, 1, glow),
    cone: (color, r, h, [x, y, z] = [0, 0, 0], sides = 8, turn, glow) => add(new ConeGeometry(r, h, sides).translate(0, h / 2, 0), color, [x, y, z], turn, 1, glow),
    ball: (color, r, at, scale = 1, detail = 1, glow) => add(new IcosahedronGeometry(r, detail), color, at, [0, 0, 0], scale, glow),
    orb: (color, r, at, scale = 1, glow) => add(new SphereGeometry(r, 9, 7), color, at, [0, 0, 0], scale, glow),
    rock: (color, r, at, scale = 1, turn) => add(new DodecahedronGeometry(r, 0), color, at, turn, scale),
    ring: (color, r, tube, at, turn, sides = 6, steps = 16, arc = TAU, glow) => add(new TorusGeometry(r, tube, sides, steps, arc), color, at, turn, 1, glow),
    // A gabled roof whose ridge runs along x.
    roof: (color, w, h, d, [x, y, z] = [0, 0, 0], turn, glow) => {
      const a = w / 2, b = d / 2;
      const quad = (p, q, r, s) => [...p, ...q, ...r, ...p, ...r, ...s];
      const points = [
        ...quad([-a, 0, b], [a, 0, b], [a, h, 0], [-a, h, 0]), ...quad([a, 0, -b], [-a, 0, -b], [-a, h, 0], [a, h, 0]),
        a, 0, b, a, 0, -b, a, h, 0, -a, 0, -b, -a, 0, b, -a, h, 0, ...quad([-a, 0, -b], [a, 0, -b], [a, 0, b], [-a, 0, b])
      ];
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
      return add(geometry, color, [x, y, z], turn, 1, glow);
    },
    add: (geometry, color, at, turn, scale, glow) => add(geometry, color, at, turn, scale, glow),
    bake() {
      let count = 0;
      for (const part of parts) count += part.flat.attributes.position.count;
      const position = new Float32Array(count * 3);
      const color = new Float32Array(count * 3);
      const glow = new Float32Array(count);
      let at = 0;
      for (const part of parts) {
        const source = part.flat.attributes.position;
        position.set(source.array, at * 3);
        scratchColor.set(part.color);
        for (let i = 0; i < source.count; i += 1) {
          color[(at + i) * 3] = scratchColor.r;
          color[(at + i) * 3 + 1] = scratchColor.g;
          color[(at + i) * 3 + 2] = scratchColor.b;
          glow[at + i] = part.glow || 0;
        }
        at += source.count;
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(position, 3));
      geometry.setAttribute('color', new BufferAttribute(color, 3));
      geometry.setAttribute('glow', new BufferAttribute(glow, 1));
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      return geometry;
    }
  };
  return api;
}

// Uniforms every material on the table shares. `fog` holds, for each tile, how far it has
// risen off the chart (red) and how clearly it is seen right now (green).
export const shared = {
  fog: { value: null },
  tint: { value: null },
  time: { value: 0 },
  mapSize: { value: [MAP_WIDTH, MAP_HEIGHT] },
  dusk: { value: 0 }
};

export const NOISE_GLSL = `
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) { return vnoise(p) * 0.55 + vnoise(p * 2.13 + 7.1) * 0.3 + vnoise(p * 4.31 + 3.7) * 0.15; }
`;

// Ground that is known but out of sight looks like an old painting of itself.
export const MEMORY_GLSL = `
  vec3 asMemory(vec3 color, float seen) {
    float grey = dot(color, vec3(0.3, 0.59, 0.11));
    vec3 old = mix(vec3(grey) * vec3(0.98, 0.84, 0.64), color, 0.32) * 0.62;
    return mix(old, color, smoothstep(0.15, 0.95, seen));
  }
`;

// What casts a shadow must rise with the fog too, or hidden woods and peaks would show
// their shadows on the blank chart.
export function risingDepth(ground = false) {
  const material = new MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFog = shared.fog;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n uniform sampler2D uFog;')
      .replace('#include <begin_vertex>', ground
        ? `vec3 transformed = vec3(position.x, position.y * smoothstep(0.35, 0.92, texture2D(uFog, position.xz / vec2(${MAP_WIDTH}.0, ${MAP_HEIGHT}.0)).r), position.z);`
        : `#include <begin_vertex>
          mat4 place = modelMatrix;
          #ifdef USE_INSTANCING
            place = modelMatrix * instanceMatrix;
          #endif
          transformed *= smoothstep(0.55, 0.95, texture2D(uFog, (place * vec4(0.0, 0.0, 0.0, 1.0)).xz / vec2(${MAP_WIDTH}.0, ${MAP_HEIGHT}.0)).r);`);
  };
  material.customProgramCacheKey = () => `depth-${ground}`;
  return material;
}

// A Lambert material for models: vertex colours, a warm rim so miniatures stand off the
// ground, glow, and the fog. Models on undiscovered ground are pressed flat and vanish.
export function modelMaterial({ sway = 0, fogged = true, rim = 0.35, ...options } = {}) {
  const material = new MeshLambertMaterial({ vertexColors: true, ...options });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFog = shared.fog;
    shader.uniforms.uTime = shared.time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uFog; uniform float uTime; attribute float glow; varying float vGlow; varying vec2 vSeen; varying vec3 vRimN; varying vec3 vRimV;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGlow = glow;
        mat4 place = modelMatrix;
        #ifdef USE_INSTANCING
          place = modelMatrix * instanceMatrix;
        #endif
        vec3 foot = (place * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vSeen = ${fogged ? `texture2D(uFog, foot.xz / vec2(${MAP_WIDTH}.0, ${MAP_HEIGHT}.0)).rg` : 'vec2(1.0)'};
        transformed *= smoothstep(0.55, 0.95, vSeen.r);
        ${sway ? `transformed.x += sin(uTime * 1.3 + foot.x * 1.7 + foot.z * 2.3) * ${sway.toFixed(3)} * transformed.y;` : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vRimN = normalize(transformedNormal); vRimV = normalize(-mvPosition.xyz);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vGlow; varying vec2 vSeen; varying vec3 vRimN; varying vec3 vRimV; uniform float uTime; ${MEMORY_GLSL}`)
      .replace('#include <opaque_fragment>', `
        float edge = pow(1.0 - clamp(dot(normalize(vRimN), normalize(vRimV)), 0.0, 1.0), 3.0);
        outgoingLight += diffuseColor.rgb * edge * ${rim.toFixed(2)};
        outgoingLight = mix(outgoingLight, diffuseColor.rgb * (1.3 + 0.22 * sin(uTime * 3.0)), vGlow);
        outgoingLight = asMemory(outgoingLight, vSeen.g);
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `model-${sway}-${fogged}-${rim}`;
  return material;
}
