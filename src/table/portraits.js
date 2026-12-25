// Portraits for the panels, taken of the same miniatures and works that stand on the table.
import {
  DirectionalLight, Group, HemisphereLight, Mesh, NeutralToneMapping, PerspectiveCamera, SRGBColorSpace, Scene, WebGLRenderer
} from '../../vendor/three.min.js';
import { buildingGeometry } from './buildings.js';
import { figureGeometry, pivotFor, ranksFor } from './figures.js';
import { modelMaterial } from './kit.js';

const CLOTH = { olundar: '#a92420', dawn: '#3b6fc4', veyr: '#7d47ad', mire: '#3f8a4a', dead: '#3b2f49' };
const taken = new Map();
let studio = null;

function openStudio() {
  const canvas = document.createElement('canvas');
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(176, 176, false);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.25;
  const scene = new Scene();
  const key = new DirectionalLight('#ffe6c2', 3.2);
  key.position.set(-3, 4, 4);
  const back = new DirectionalLight('#8fb4ff', 1.6);
  back.position.set(3, 2, -4);
  scene.add(key, back, new HemisphereLight('#d6e0ea', '#6b543c', 1.5));
  return { canvas, renderer, scene, camera: new PerspectiveCamera(22, 1, 0.1, 20), material: modelMaterial({ fogged: false, rim: 0.7 }) };
}

// The studio closes itself once no more portraits are wanted, to give the memory back.
let closing = 0;
function closeLater() {
  clearTimeout(closing);
  closing = setTimeout(() => { studio?.renderer.dispose(); studio?.renderer.forceContextLoss(); studio = null; }, 4000);
}

export function portrait(type, faction = 'olundar', work = false) {
  const key = `${work ? 'w' : 'u'}:${type}:${faction}`;
  if (taken.has(key)) return taken.get(key);
  let url = '';
  try {
    studio ||= openStudio();
    const { canvas, renderer, scene, camera, material } = studio;
    const cloth = CLOTH[faction] || CLOTH.olundar;
    const sitter = new Group();
    if (work) {
      sitter.add(new Mesh(buildingGeometry(type, cloth), material));
      sitter.scale.set(1, 1.2, 1);
      camera.position.set(-1.5, 1.75, 2.7); camera.lookAt(0, ['watchtower', 'portal', 'necropolis', 'graveForge', 'rallyBanner'].includes(type) ? 0.42 : 0.16, 0);
    } else {
      const { body, arm } = figureGeometry(type, cloth);
      const limb = new Mesh(arm, material);
      limb.position.set(...pivotFor(type));
      limb.rotation.x = -0.12;
      sitter.add(new Mesh(body, material), limb);
      sitter.rotation.y = -0.42;
      sitter.scale.setScalar(ranksFor(type).size);
      const wide = { scout: [0.32, 1.5], cavalry: [0.36, 1.65], onager: [0.24, 1.55], lichBoss: [0.46, 2.1], graveKnight: [0.29, 1.34] }[type] || [0.25, 1.12];
      camera.position.set(0.0, wide[0] + 0.18, wide[1]); camera.lookAt(0, wide[0], 0);
    }
    scene.add(sitter);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    url = canvas.toDataURL('image/png');
    scene.remove(sitter);
    sitter.traverse((item) => item.geometry?.dispose());
    closeLater();
  } catch {
    url = '';
  }
  taken.set(key, url);
  return url;
}
