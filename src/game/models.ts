import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { applyBotwToon, botwTime } from './botwShader';
import { isAndroid, isMobileOrTablet } from './post';
import {
  barkNormal, barkTexture,
  fabricNormal, fabricTexture,
  furNormal,
  leatherNormal, leatherTexture,
  plankNormal, plankTexture,
  plasterNormal, plasterTexture,
  rockNormal, rockTexture,
  roofNormal, roofTexture,
} from './textures';

export type ModelKey =
  | 'hero_fox'
  | 'hero_bear'
  | 'hero_rabbit'
  | 'hero_frog'
  | 'hero_owl'
  | 'hero_penguin'
  | 'puppy'
  | 'korok'
  | 'slime'
  | 'house_botw'
  | 'tree_ghibli'
  | 'tree_pine'
  | 'stall_botw'
  | 'chest_botw'
  | 'rock_botw'
  | 'campfire_botw'
  | 'lantern_botw'
  | 'signpost_botw'
  | 'ruin_arch'
  | 'bridge_wood'
  | 'tower_lookout'
  | 'stump_botw'
  | 'log_botw'
  | 'glider_leaf'
  | 'shrine_tablet'
  | 'portal_gate'
  | 'fountain_botw'
  | 'cactus_botw'
  | 'swamp_tree'
  | 'bow_botw'
  | 'area_english'
  | 'area_german'
  | 'area_general'
  | 'area_sudoku'
  | 'area_puzzle'
  | 'bello_dog'
  | 'builder_npc'
  | 'mushroom_botw'
  | 'bridge_sign'
  | 'sheep_botw'
  | 'chicken_botw'
  | 'meadow_bird';

export const AVATAR_MODEL: Record<string, ModelKey> = {
  '🦊': 'hero_fox',
  '🐻': 'hero_bear',
  '🐰': 'hero_rabbit',
  '🐸': 'hero_frog',
  '🦉': 'hero_owl',
  '🐧': 'hero_penguin',
};

/** Phase 1: Sofort am Marktplatz & rund um den Start sichtbare Kern-Modelle. */
const FAST_MODELS: ModelKey[] = [
  'hero_fox',
  'puppy',
  'korok',
  'tree_ghibli',
  'tree_pine',
  'rock_botw',
  'mushroom_botw',
  'house_botw',
  'fountain_botw',
  'signpost_botw',
  'lantern_botw',
  'ruin_arch',
  'tower_lookout',
  'bridge_wood',
];

/** Phase 2: Entfernte Biome, Dorf-Tiere, Werkzeuge & Lernbereiche (werden sanft im Hintergrund nachgeladen). */
const EXTRA_MODELS: ModelKey[] = [
  'swamp_tree',
  'cactus_botw',
  'slime',
  'sheep_botw',
  'chicken_botw',
  'meadow_bird',
  'stall_botw',
  'chest_botw',
  'campfire_botw',
  'stump_botw',
  'log_botw',
  'glider_leaf',
  'shrine_tablet',
  'portal_gate',
  'bow_botw',
  'bello_dog',
  'builder_npc',
  'bridge_sign',
  'area_english',
  'area_german',
  'area_general',
  'area_sudoku',
  'area_puzzle',
];

const cache: Partial<Record<ModelKey, THREE.Group>> = {};
const inflight: Partial<Record<ModelKey, Promise<THREE.Group | null>>> = {};
const listeners: Array<() => void> = [];
let corePromise: Promise<void> | null = null;
let coreLoaded = false;

const WHITE = new THREE.Color(0xffffff);

/** Bindet echte 512px-Photogrammetrie-Albedo- & Normal-Maps anhand des semantischen Blender-Materialnamens. */
function attachSemanticPbr(mat: THREE.MeshStandardMaterial, name: string, skipNormal = false): void {
  const n = name.toLowerCase();
  if (n.startsWith('fur_')) {
    if (!skipNormal) {
      mat.normalMap = furNormal();
      mat.normalScale.set(0.55, 0.55);
    }
  } else if (n.startsWith('fabric_') || n === 'slot_tunic') {
    mat.map = fabricTexture();
    if (!skipNormal) {
      mat.normalMap = fabricNormal();
      mat.normalScale.set(0.65, 0.65);
    }
  } else if (n.startsWith('leather_')) {
    mat.map = leatherTexture();
    if (!skipNormal) {
      mat.normalMap = leatherNormal();
      mat.normalScale.set(0.75, 0.75);
    }
    mat.color.lerp(WHITE, 0.55);
  } else if (n.startsWith('bark_')) {
    mat.map = barkTexture();
    if (!skipNormal) {
      mat.normalMap = barkNormal();
      mat.normalScale.set(1.25, 1.25);
    }
    mat.color.lerp(WHITE, 0.78);
  } else if (n.startsWith('wood_')) {
    mat.map = plankTexture();
    if (!skipNormal) {
      mat.normalMap = plankNormal();
      mat.normalScale.set(0.72, 0.72);
    }
    mat.color.lerp(WHITE, 0.65);
  } else if (n.startsWith('plaster_')) {
    mat.map = plasterTexture();
    if (!skipNormal) {
      mat.normalMap = plasterNormal();
      mat.normalScale.set(0.62, 0.62);
    }
    mat.color.lerp(WHITE, 0.82);
  } else if (n.startsWith('roof_')) {
    mat.map = roofTexture();
    if (!skipNormal) {
      mat.normalMap = roofNormal();
      mat.normalScale.set(0.95, 0.95);
    }
    mat.color.lerp(WHITE, 0.76);
  } else if (n.startsWith('rock_')) {
    mat.map = rockTexture();
    if (!skipNormal) {
      mat.normalMap = rockNormal();
      mat.normalScale.set(0.95, 0.95);
    }
    mat.color.lerp(WHITE, 0.72);
  } else if (n.startsWith('moss_')) {
    if (!skipNormal) {
      mat.normalMap = rockNormal();
      mat.normalScale.set(0.75, 0.75);
    }
    mat.roughness = 0.92;
  }
}

const SMALL_NO_SHADOW_MOBILE = new Set<ModelKey>([
  'mushroom_botw',
  'bridge_sign',
  'signpost_botw',
  'lantern_botw',
  'campfire_botw',
  'stump_botw',
  'log_botw',
  'meadow_bird',
  'chicken_botw',
  'glider_leaf',
  'bow_botw',
]);

/** Veredelt ein geladenes GLB mit BotW-PBR-Shading, semantischen Normal-Maps & Schatten. */
function stylizeTemplate(key: ModelKey, root: THREE.Group): void {
  const isHero = key.startsWith('hero_');
  const mobile = isMobileOrTablet();
  const android = isAndroid();
  const skipMobileShadow = mobile && SMALL_NO_SHADOW_MOBILE.has(key);
  root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    m.userData.sharedAsset = true;

    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const upgraded = mats.map((orig) => {
      if (!(orig instanceof THREE.MeshStandardMaterial)) return orig;
      const name = orig.name || '';
      const isFoliage = name.includes('ghibli_leaves') || m.name.includes('ghibli_foliage');
      const isEmissive = name.includes('glass') || name.includes('eye_shine') || name.includes('slime_core') || name.includes('potion_');
      const isEye = name.includes('eye_');
      const isSlimeGel = name.includes('slime_gel');

      if (m.geometry.attributes.color) {
        orig.vertexColors = true;
      }

      if (isFoliage) {
        if (mobile) {
          // Ultraleichtes, gestochen scharfes Lambert-Laub auf Tablets (~3x schneller pro Laub-Pixel bei gleicher oak_leaves-Textur!)
          const fastLeaf = new THREE.MeshLambertMaterial({
            name: orig.name,
            map: orig.map,
            color: orig.color.clone().multiplyScalar(1.06),
            vertexColors: !!m.geometry.attributes.color,
            alphaTest: 0.45,
            side: THREE.DoubleSide,
          });
          fastLeaf.customProgramCacheKey = () => 'botw_fast_leaf_v1';
          fastLeaf.onBeforeCompile = (sh) => {
            sh.uniforms.uBotwTime = botwTime;
            sh.vertexShader =
              'uniform float uBotwTime;\n' +
              sh.vertexShader.replace(
                '#include <begin_vertex>',
                `vec3 transformed = position;
                 float canopyMask = smoothstep(1.2, 2.8, position.y);
                 float sw = sin(uBotwTime * 1.45 + position.x * 1.1 + position.z * 0.9) * 0.045 * canopyMask;
                 transformed.x += sw; transformed.z += sw * 0.65;`,
              );
          };
          m.castShadow = false;
          m.receiveShadow = false;
          orig.dispose();
          return fastLeaf;
        }
        orig.alphaTest = 0.42;
        orig.transparent = false;
        orig.side = THREE.DoubleSide;
        orig.depthWrite = true;
        orig.roughness = 0.88;
        orig.metalness = 0;
        applyBotwToon(orig, { foliage: true, stylize: 0.34, rim: 0.22 });
        m.castShadow = true;
        m.receiveShadow = true;
      } else if (isSlimeGel) {
        orig.roughness = 0.10;
        orig.metalness = 0.05;
        orig.transparent = true;
        orig.opacity = 0.84;
        applyBotwToon(orig, { stylize: 0.22, rim: 0.38 });
        m.castShadow = true;
        m.receiveShadow = true;
      } else if (isEmissive) {
        m.castShadow = false;
        m.receiveShadow = false;
      } else if (isEye) {
        orig.roughness = 0.14;
        m.castShadow = false;
        m.receiveShadow = false;
      } else {
        // Auf Android schwere Normal-Maps weglassen (scharfe 512px Farbtexturen + Baked AO bleiben voll erhalten!)
        attachSemanticPbr(orig, name, android && !isHero);
        orig.roughness = Math.max(0.28, orig.roughness);
        applyBotwToon(orig, { stylize: isHero ? 0.26 : 0.28, rim: isHero ? 0.18 : 0.14 });
        m.castShadow = !skipMobileShadow;
        m.receiveShadow = true;
      }

      if (name === 'slot_tunic' || m.name.startsWith('slot_tunic')) {
        m.userData.slot = 'tunic';
      }

      orig.needsUpdate = true;
      return orig;
    });

    m.material = Array.isArray(m.material) ? upgraded : upgraded[0];
  });
}

function baseUrl(): string {
  const base = import.meta.env.BASE_URL ?? './';
  return base.endsWith('/') ? base : base + '/';
}

const loader = new GLTFLoader();

/** Lädt ein einzelnes GLB-Modell bei Bedarf und legt es im Cache ab. */
export function loadModel(key: ModelKey): Promise<THREE.Group | null> {
  if (cache[key]) return Promise.resolve(cache[key]!);
  if (inflight[key]) return inflight[key]!;
  if ((typeof __SINGLE__ !== 'undefined' && __SINGLE__) || typeof window === 'undefined') {
    return Promise.resolve(null);
  }
  const url = `${baseUrl()}models/${key}.glb`;
  inflight[key] = loader
    .loadAsync(url)
    .then((gltf) => {
      stylizeTemplate(key, gltf.scene);
      cache[key] = gltf.scene;
      return gltf.scene;
    })
    .catch((err) => {
      console.warn(`[models] Konnte ${url} nicht laden, nutze Fallback:`, err);
      return null;
    });
  return inflight[key]!;
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function pauseMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Arbeitet Ready-Callbacks sanft in kleinen 8er-Portionen pro Frame ab (verhindert 300ms-Lag-Spikes!). */
async function flushListenersGentle(): Promise<void> {
  const batch = listeners.splice(0);
  for (let i = 0; i < batch.length; i += 8) {
    const slice = batch.slice(i, i + 8);
    for (const cb of slice) cb();
    if (i + 8 < batch.length) await nextFrame();
  }
}

/**
 * Gestaffeltes 2-Phasen-Laden ohne Start-Ruckler:
 * 1) Kern-Modelle (Marktplatz/Wald) in sanften 4er-Paketen
 * 2) Entfernte Biome, Dorf-Tiere & Lernbereiche in ruhigen 2er-Paketen im Hintergrund
 */
export function preloadModels(): Promise<void> {
  if (corePromise) return corePromise;
  if ((typeof __SINGLE__ !== 'undefined' && __SINGLE__) || typeof window === 'undefined') {
    coreLoaded = true;
    corePromise = Promise.resolve();
    return corePromise;
  }

  corePromise = (async () => {
    // Phase 1: Kern-Modelle zügig in 4er-Gruppen (ohne den Haupt-Thread zu blockieren)
    for (let i = 0; i < FAST_MODELS.length; i += 4) {
      await Promise.all(FAST_MODELS.slice(i, i + 4).map((k) => loadModel(k)));
      await nextFrame();
    }
    // Phase 2: Restliche Modelle ruhig in 2er-Gruppen nachladen
    for (let i = 0; i < EXTRA_MODELS.length; i += 2) {
      await Promise.all(EXTRA_MODELS.slice(i, i + 2).map((k) => loadModel(k)));
      await pauseMs(28);
    }
    coreLoaded = true;
    await flushListenersGentle();
  })();
  return corePromise;
}

export function areModelsReady(): boolean {
  return coreLoaded;
}

/** Lädt das passende Tier-Held-Modell für ein gewähltes Avatar-Emoji (falls nicht schon im Cache). */
export function ensureAvatarModel(avatar: string): Promise<THREE.Group | null> {
  const key = AVATAR_MODEL[avatar];
  return key ? loadModel(key) : Promise.resolve(null);
}

export function onModelsReady(cb: () => void): void {
  if (coreLoaded) cb();
  else listeners.push(cb);
}

export function getModel(key: ModelKey): THREE.Group | null {
  return cache[key] ?? null;
}

export function cloneSimpleModel(key: ModelKey, scale = 1): THREE.Group | null {
  const tpl = cache[key];
  if (!tpl) return null;
  const g = tpl.clone(true);
  if (scale !== 1) g.scale.setScalar(scale);
  return g;
}

export function cloneHouseModel(): THREE.Group | null {
  return cloneSimpleModel('house_botw', 1.04);
}

export function cloneTreeModel(snow = false): THREE.Group | null {
  return snow ? cloneSimpleModel('tree_pine', 1.05) : cloneSimpleModel('tree_ghibli', 1.04);
}

export function cloneRockModel(color?: number): THREE.Group | null {
  const tpl = cache.rock_botw;
  if (!tpl) return null;
  const g = tpl.clone(true);
  if (color !== undefined) {
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.name === 'rock_main') {
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        mat.color.setHex(color);
        applyBotwToon(mat, { stylize: 0.28, rim: 0.14 });
        m.material = mat;
        m.userData.sharedAsset = false;
      } else if (m.name === 'rock_moss_cap' && color === 0xd9a35a) {
        // In der Wüste kein grünes Moos auf Sandsteinfelsen
        m.visible = false;
      }
    });
  }
  return g;
}

export function cloneKorokModel(variant = 0): THREE.Group | null {
  const tpl = cache.korok;
  if (!tpl) return null;
  const g = tpl.clone(true);
  const leafPalette = [0x4c9e3e, 0x7cb038, 0xc8842e, 0x4ca478];
  const maskHex = leafPalette[variant % leafPalette.length];
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.name === 'korok_mask' || m.name.startsWith('korok_top_leaf')) {
      const mat = (m.material as THREE.MeshStandardMaterial).clone();
      mat.color.setHex(maskHex);
      applyBotwToon(mat, { stylize: 0.28, rim: 0.16 });
      m.material = mat;
      m.userData.sharedAsset = false;
    }
  });
  return g;
}

/**
 * Ersetzt die Kinder einer bestehenden Platzhalter-Gruppe nahtlos durch ein frisch geladenes GLB-Modell.
 */
export function swapGroupContent(target: THREE.Group, replacement: THREE.Object3D): void {
  for (const child of [...target.children]) {
    target.remove(child);
    child.traverse((c) => {
      if (c instanceof THREE.Mesh && !c.userData.sharedAsset) {
        c.geometry.dispose();
        (Array.isArray(c.material) ? c.material : [c.material]).forEach((mat) => mat.dispose());
      }
    });
  }
  target.add(replacement);
}
