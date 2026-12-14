import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { groundTexture, groundNormal, pathTexture, pathNormal, rockTexture } from './textures';
import { sfx } from '../ui/sfx';
import type { Op, Profile } from '../core/types';
import { OPS } from '../core/types';
import { AREAS, BIOME_CENTER, DOG_STATION, WALL_STATION, ENGLISH, FAINT_SPAWN, GRID, GRID_Z, X0, X1, Z0, Z1, areaAt, areaById, areaStations, portalStations, HUB_SPAWN, biomeAt, cellOf, creekDistAt, extraStations, heightAt, villageOf, type Station } from '../core/layout';
import { chestLoot, treasureLoot, type Loot } from '../core/loot';
import { earn } from '../core/money';
import { addItem, bagSize, itemById, pickUp, place } from '../core/shop';
import { de } from '../i18n/de';
import type { Cmd, InputState } from './input';
import {
  createBridgeSign, createBuilder, createCampfire, createConstructionSite, createBuildItem, createDog, createPuppy, createFruitTree, createHero, createHole, createKorok,
  createLily, createMountain, createSignpost, createSlime, createSparkle, createStall,
  createTablet, createTool, createHouse, applyOutfit, toon,
} from './characters';
import {
  createFlower, createBush, createLantern, createBunting,
  createRuinArch, createWoodBridge, createLookoutTower, createTreeStump, createWoodLog,
  createFountain, createPortalGate,
} from './nature';
import { PostFX, isAndroid, isMobileOrTablet } from './post';
import { Grass } from './grass';
import { buildInterior, type Interior, type Obstacle } from './interior';
import { HeroAnimator, type SurfaceKind } from './heroAnim';
import { botwTime, botwNight, botwGrade, applyTerrainBotwShader } from './botwShader';
import { cloneSimpleModel, ensureAvatarModel, onModelsReady, preloadModels, swapGroupContent, type ModelKey } from './models';
import { PONDS, WaterSystem, waterSurfaceAt } from './water';
import { WildlifeAndHorizon } from './wildlife';
import { WeatherAndLife } from './weather';
import { VillageAnimals } from './animals';
import { StaticInstancer, type InstanceHandle } from './instancing';
import { ContactShadows } from './shadows';
import { ambient } from '../ui/ambient';

const SKY_TINT = new THREE.Color(0.48, 0.72, 1.18);
export type { Station } from '../core/layout';
export type ActionKind = 'place' | 'open' | 'talk' | 'fire' | 'ignite' | 'sword' | 'axe' | 'shovel' | 'bow' | null;
export interface Ctx {
  action: ActionKind;
  pickup: boolean;
  canGlide?: boolean;
  aiming?: boolean;
  aimLocked?: boolean;
}

interface Theme {
  ground: number;
  sky: number;
  sun: number;
}
const THEMES: Record<Op, Theme> = {
  add: { ground: 0x629648, sky: 0x9cd0f2, sun: 0xfff0d0 },
  sub: { ground: 0xdce6f0, sky: 0xbed6ec, sun: 0xf0f6ff },
  mul: { ground: 0xd8b674, sky: 0xf4d8a6, sun: 0xffe0a4 },
  div: { ground: 0x4e7c58, sky: 0xb2cec0, sun: 0xe6f2d8 },
};
const INTERIOR_SKY = 0xf4e4c4;
const INTERIOR_X = 1000;

const WALK = 5;
const RUN = 9;
const JUMP_V = 7.8;
const GRAVITY = 22;
const HERO_R = 0.46;
const CULL = 86;
const BUILD_R: Record<string, number> = { flower: 0.2, fence: 0.7, bush: 0.5, lantern: 0.35, tree: 0.65, flag: 0.3, chest: 0.6, statue: 0.55, fountain: 1.55, house: 1.78, wood: 0.55 };
const BUILD_H: Record<string, number> = { flower: 0.3, fence: 0.8, bush: 0.7, lantern: 99, tree: 99, flag: 99, chest: 0.6, statue: 99, fountain: 99, house: 99, wood: 0.4 };
const FIRE_SAFE_R = 8.5;
const FIRE_FLEE_R = 9.5;
const SLIME_COLORS: Record<Op, number> = { add: 0x66cc55, sub: 0x7ac8ff, mul: 0xffb347, div: 0xb070e0 };

function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function disposeTree(o: THREE.Object3D): void {
  o.traverse((c) => {
    if (c instanceof THREE.Mesh && !c.userData.sharedAsset) {
      c.geometry.dispose();
      (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => m.dispose());
    }
  });
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Mischt die vier Weltfarben nach Position (Quadranten mit weichem Übergang). */
const NORTH_GREEN = new THREE.Color(0x609446);
const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function blend(x: number, z: number, pick: (op: Op) => THREE.Color, out: THREE.Color, width = 8): THREE.Color {
  const wx = smooth(-width, width, x), wz = smooth(-width, width, z);
  const top = pick('add').clone().lerp(pick('sub'), wx);
  const bottom = pick('mul').clone().lerp(pick('div'), wx);
  return out.copy(top).lerp(bottom, wz);
}

type Hero = ReturnType<typeof createHero>;
type DecorEntry = { obj: THREE.Object3D; x: number; z: number };
interface Enemy {
  obj: ReturnType<typeof createSlime>;
  op: Op;
  x: number;
  z: number;
  hx: number;
  hz: number;
  tx: number;
  tz: number;
  wait: number;
  hp: number;
  dead: number;
  kx: number;
  kz: number;
  /** Kurzes weißes Treffer-Aufblitzen. */
  flashT: number;
  /** Angriffs-Ankündigung (Ducken & Leuchten) vor dem Sprungangriff. */
  telegraph: number;
  lungeT: number;
  lungeDx: number;
  lungeDz: number;
  lungeCd: number;
}
interface BridgeDef {
  x: number;
  z: number;
  rot: number;
  halfSpan: number;
  halfWidth: number;
  baseY: number;
}
interface FallingTree {
  obj: THREE.Object3D;
  t: number;
  dur: number;
  fallAxis: THREE.Vector3;
  dirX: number;
  dirZ: number;
  prevAng: number;
  impacted: boolean;
  regrow: Regrow;
}
interface BouncingLog {
  obj: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spinX: number;
  spinZ: number;
  t: number;
  bounces: number;
}
interface FlyingArrow {
  obj: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  t: number;
}
interface TargetBalloon {
  obj: THREE.Group;
  x: number;
  baseY: number;
  z: number;
  color: number;
  respawn: number;
}
interface CuttableBush {
  obj: THREE.Object3D;
  x: number;
  z: number;
  scale: number;
  respawn: number;
}
interface HouseDef {
  key: string;
  x: number;
  z: number;
  ry: number;
}
interface ChestDef {
  id: string;
  x: number;
  z: number;
}
interface Spot {
  id: string;
  x: number;
  z: number;
  y: number;
  obj: THREE.Mesh;
}
interface Regrow {
  obj?: THREE.Object3D;
  inst?: InstanceHandle;
  o: Obstacle;
  x: number;
  z: number;
  scale: number;
  baseRotY: number;
  stump?: THREE.Object3D;
  t: number;
  grow: number;
}

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 260);
  readonly hero: Hero = createHero();
  private heroAvatar = '🦊';
  readonly companion = createPuppy();
  paused = true;
  biome: Op = 'add';
  inside: string | null = null;
  profile!: Profile;

  onStation: (s: Station) => void = () => {};
  onBiome: (op: Op) => void = () => {};
  onChest: (id: string) => void = () => {};
  onContext: (c: Ctx) => void = () => {};
  onNotice: (text: string) => void = () => {};
  onHouse: (inside: boolean) => void = () => {};
  onChange: () => void = () => {};
  onCommand: (c: Cmd) => void = () => {};
  onIsland: (areaId: string | null) => void = () => {};
  /** Lernbereich, in dem der Held gerade steht (null = Mathe-Welten). */
  areaId: string | null = null;
  onArea: (id: string) => void = () => {};
  private spinners: THREE.Object3D[] = [];
  onTalk: (kid: string) => void = () => {};
  onFire: () => void = () => {};
  onHurt: () => void = () => {};
  onQuality: (q: 'low' | 'med' | 'high') => void = () => {};

  private worldGroup = new THREE.Group();
  private builtGroup = new THREE.Group();
  private holeGroup = new THREE.Group();
  private interiorGroup = new THREE.Group();
  private decor: DecorEntry[] = [];
  private obstacles: Obstacle[] = [];
  private builtObs = new Map<number, { obs: Obstacle; obj: THREE.Object3D }>();
  private stations: Station[] = [];
  private rings: THREE.Mesh[] = [];
  private dog: THREE.Group | null = null;
  private builder: THREE.Group | null = null;
  private koroks: THREE.Group[] = [];
  private bushes: CuttableBush[] = [];
  private houses: HouseDef[] = [];
  private chests: ChestDef[] = [];
  private spots: Spot[] = [];
  private enemies: Enemy[] = [];
  private bridges: BridgeDef[] = [];
  private holes: THREE.Object3D[] = [];
  private falling: FallingTree[] = [];
  private logs: BouncingLog[] = [];
  private arrows: FlyingArrow[] = [];
  private targets: TargetBalloon[] = [];
  private fountainJets: THREE.Mesh[] = [];
  private nightLightSpots: Array<{ x: number; y: number; z: number; color: number; dist: number; decay: number }> = [];
  private nightLightPool: THREE.PointLight[] = [];
  private nightAmount = 0;
  private dayOffset = 0;
  private prevSpeed = 0;
  private accelForward = 0;
  private pupPhase = 0;
  private regrow: Regrow[] = [];
  private gy = 0;
  private camYaw = 0;
  private camElev = 0.56;
  private aimPitch = 0.08;
  private camDistNow = 9.4;
  private camLookNow = new THREE.Vector3();
  private aimRayDir = new THREE.Vector3();
  private aimTargetPos = new THREE.Vector3();
  private baseFov = 50;
  private shake = 0;
  private hitStopT = 0;
  private vx = 0;
  private vz = 0;
  private prevHeroYaw = 0;
  private turnRate = 0;
  private slopePitch = 0;
  private skidding = false;
  private air = false;
  private coyoteT = 0;
  private jumpBufT = 0;
  private climbing = false;
  private climbSpeed = 0;
  private climbTarget: Obstacle | null = null;
  private climbCooldown = 0;
  private climbSfxCd = 0;
  private gliding = false;
  private surface: SurfaceKind = 'grass';
  private peak = 0;
  private expl = new Uint8Array(GRID * GRID_Z);
  private explDirty = 0;
  private interiors = new Map<string, { int: Interior; ox: number }>();
  private armed = new Set<string>();
  private returnPos = { x: 0, z: 0 };
  private clock = new THREE.Clock();
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private t = 0;
  private frameNo = 0;
  private vy = 0;
  private anim = new HeroAnimator();
  private invuln = 0;
  private knock = { x: 0, z: 0 };
  private toolObj: THREE.Object3D | null = null;
  private placing: { id: string; ry: number; ghost: THREE.Object3D; ok: boolean } | null = null;
  private lastCtx = '';
  private snapCamera = true;
  private skyColor = new THREE.Color(0xbfe8ff);
  private tmp = new THREE.Color();
  private tmp2 = new THREE.Vector3();
  private heroPrev = new THREE.Vector3();
  private companionAng = 0;
  private post!: PostFX;
  private grass!: Grass;
  private water!: WaterSystem;
  private wildlife!: WildlifeAndHorizon;
  private weather!: WeatherAndLife;
  private animals!: VillageAnimals;
  private instancer = new StaticInstancer();
  private contactShadows = new ContactShadows();
  private terrainChunks: Array<{ mesh: THREE.Mesh; cx: number; cz: number; halfR: number }> = [];
  private envMap: THREE.Texture | null = null;
  private groundMatHigh!: THREE.MeshStandardMaterial;
  private groundMatFast!: THREE.MeshLambertMaterial;
  private sunDir = new THREE.Vector3(0.45, 0.72, 0.38).normalize();
  private moonDir = new THREE.Vector3(-0.45, 0.62, -0.38).normalize();
  private sunColNow = new THREE.Color(0xfff0d0);
  private goldenColor = new THREE.Color(0xffb466);
  private goldenSky = new THREE.Color(0xf6b984);
  private nightSky = new THREE.Color(0x1b2b4e);
  private moonColor = new THREE.Color(0xa6c4f5);
  private cullDist = CULL;
  private fogNear = 44;
  private fogFar = 112;
  private motes!: THREE.Points;
  private motesEnabled = true;
  private skyDome!: THREE.Mesh;
  private clouds!: THREE.InstancedMesh;
  private cloudMat!: THREE.MeshBasicMaterial;
  private cloudPuffs: Array<{ ox: number; oz: number; y: number; speed: number; dx: number; dy: number; dz: number; sx: number; sy: number; sz: number; cloudIdx: number }> = [];
  private cloudCountLow = 0;
  private cloudActivePuffs = 0;
  private cloudM = new THREE.Matrix4();
  private cloudQ = new THREE.Quaternion();
  private cloudP = new THREE.Vector3();
  private cloudS = new THREE.Vector3();
  private shafts!: THREE.Group;
  private shadowThrottle = false;
  private skyU = {
    time: { value: 0 },
    horizon: { value: new THREE.Color() },
    zenith: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3(0.45, 0.72, 0.38).normalize() },
    moonDir: { value: new THREE.Vector3(-0.45, 0.62, -0.38).normalize() },
    night: { value: 0 },
    fastSky: { value: 0 },
  };
  private moteBase = new Float32Array(150 * 3);

  constructor(canvas: HTMLCanvasElement, private input: InputState) {
    const mobile = isMobileOrTablet();
    const android = isAndroid();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !android;
    this.renderer.shadowMap.type = android ? THREE.BasicShadowMap : mobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    // Echter physikalischer Sonnen-Himmel als Umgebungslicht (PMREM) — auf Android übersprungen (spart IBL auf jedem Pixel!)
    if (!android) {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      const envSky = new Sky();
      envSky.scale.setScalar(100);
      const skyUniforms = envSky.material.uniforms;
      skyUniforms.turbidity.value = 4.5;
      skyUniforms.rayleigh.value = 1.6;
      skyUniforms.mieCoefficient.value = 0.005;
      skyUniforms.mieDirectionalG.value = 0.82;
      skyUniforms.sunPosition.value.set(10, 18, 8).normalize().multiplyScalar(50);
      envScene.add(envSky);
      // Warm-grüne Boden-Halbkugel für realistisches indirektes Bodenlicht
      const envGround = new THREE.Mesh(
        new THREE.SphereGeometry(80, 16, 8, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
        new THREE.MeshBasicMaterial({ color: 0x5d7a46, side: THREE.BackSide }),
      );
      envScene.add(envGround);
      this.envMap = pmrem.fromScene(envScene, 0.04).texture;
      this.scene.environment = this.envMap;
      this.scene.environmentIntensity = 0.52;
      pmrem.dispose();
    }

    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.scene.fog = new THREE.Fog(0x9cd0f2, 44, 112);
    this.scene.background = this.skyColor;

    this.sun = new THREE.DirectionalLight(0xfff0d0, 2.55);
    this.sun.castShadow = true;
    const shadowSize = android ? 512 : mobile ? 768 : 2048;
    const shadowSpan = mobile ? 18 : 30;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.04;
    Object.assign(this.sun.shadow.camera, { left: -shadowSpan, right: shadowSpan, top: shadowSpan, bottom: -shadowSpan, far: 76 });
    this.hemi = new THREE.HemisphereLight(0xbce0ff, 0x62784c, 0.72);
    this.scene.add(this.sun, this.sun.target, this.hemi);
    this.scene.add(this.worldGroup, this.builtGroup, this.holeGroup, this.interiorGroup);
    this.interiorGroup.visible = false;

    this.buildWorld(mobile);
    this.worldGroup.add(this.instancer.group);
    this.worldGroup.add(this.contactShadows.group);
    this.instancer.finalize();
    this.contactShadows.finalize();
    // Kompakter Nachtlicht-Pool (max. 2 Punktlichter auf Mobile, 3 auf Desktop → vermeidet teure 10er-Lichtschleifen im Shader!)
    const poolSize = mobile ? 2 : 3;
    for (let i = 0; i < poolSize; i++) {
      const pl = new THREE.PointLight(0xffbb66, 0, 16, 1.5);
      pl.visible = false;
      this.worldGroup.add(pl);
      this.nightLightPool.push(pl);
    }

    this.hero.position.set(HUB_SPAWN.x, 0, HUB_SPAWN.z);
    this.companion.position.set(HUB_SPAWN.x + 1.5, 0, HUB_SPAWN.z - 1);
    this.scene.add(this.hero, this.companion, this.anim.fxGroup);

    this.buildMotes();
    this.buildSky(mobile);
    this.buildClouds(mobile);
    this.buildShafts();
    this.water = new WaterSystem();
    this.scene.add(this.water.group);
    this.wildlife = new WildlifeAndHorizon(mobile);
    this.scene.add(this.wildlife.group);
    this.weather = new WeatherAndLife(mobile);
    for (const h of this.houses) {
      this.weather.addChimney(h.x + 0.75, heightAt(h.x, h.z) + 3.25, h.z - 0.55);
    }
    this.scene.add(this.weather.group);
    this.animals = new VillageAnimals((x, z, r) => this.isSpotFree(x, z, r));
    this.scene.add(this.animals.group);
    ambient.unlock();
    this.grass = new Grass(heightAt, (x, z, out) => {
      blend(x, z, (op) => new THREE.Color(THEMES[op].ground), out, 14);
      out.multiplyScalar(1.22);
    }, (x, z) => {
      let m = Math.hypot(x, z) - 11;
      for (const op of OPS) { const c = BIOME_CENTER[op]; m = Math.min(m, Math.hypot(x - c.x, z - c.z) - 11); }
      for (const p of PONDS) {
        const pd = Math.hypot((x - p.x) / p.rx, (z - p.z) / p.rz);
        m = Math.min(m, (pd - 1.12) * Math.min(p.rx, p.rz));
      }
      const ck = creekDistAt(x, z);
      if (ck) m = Math.min(m, ck.dist - (ck.halfW + 0.55));
      return m;
    });
    this.scene.add(this.grass.mesh);
    this.post = new PostFX(this.renderer, this.scene, this.camera);
    const applyPerfProfile = (q: 'low' | 'med' | 'high', isMob: boolean) => {
      const low = q === 'low';
      this.grass.setProfile(q, isMob);
      this.weather.setProfile(q, isMob);
      this.wildlife.setProfile(q, isMob);
      this.animals.setProfile(q, isMob);
      this.water.setFast(low);
      this.motesEnabled = !low && !isMob;
      if (!this.motesEnabled) this.motes.visible = false;
      this.cloudActivePuffs = low ? this.cloudCountLow : this.cloudPuffs.length;
      this.clouds.count = this.cloudActivePuffs;
      // Im 🔋-Modus schweres PMREM-IBL & komplexes PBR-Terrain auf schnelles Lambert schalten (+40-60% FPS auf Android!)
      this.scene.environment = low ? null : this.envMap;
      const gMat = low ? this.groundMatFast : this.groundMatHigh;
      for (const ch of this.terrainChunks) ch.mesh.material = gMat;
      // Schneller Himmels-Shader im 🔋-Modus (ohne teures fbm-Noise pro Himmelspixel -> 4x schneller!)
      this.skyU.fastSky.value = low ? 1 : 0;
      // Direkte BotW-Farbkorrektur im Shader für den schnellen 🔋-Modus (0 Extra-Renderpässe!)
      botwGrade.value = low ? 1 : 0;
      // ShadowMap ist im 🔋-Modus komplett aus (weiche Kontaktschatten übernehmen!)
      this.sun.castShadow = !low;
      this.shadowThrottle = false;
      this.renderer.shadowMap.autoUpdate = !low;
      // Große BotW-Weitsicht dank gechunktem GPU-Instancing (~12 Draw-Calls statt ~300!)
      const fastAndroid = low && this.post.android;
      this.cullDist = fastAndroid ? 68 : (isMob ? 84 : 104);
      this.fogNear = fastAndroid ? 46 : (isMob ? 54 : 62);
      this.fogFar = fastAndroid ? 104 : (isMob ? 124 : 148);
      this.onQuality(q);
    };
    this.post.onQualityChange = applyPerfProfile;
    applyPerfProfile(this.post.quality, this.post.mobile);
    this.post.setLoading(true);
    preloadModels().then(() => {
      // Einmaliges Shader-Warmup, sobald alle 3D-Modelle im Scene-Graph sind -> eliminiert Ruckler beim ersten Umschauen!
      requestAnimationFrame(() => {
        this.renderer.compile(this.scene, this.camera);
        this.post.setLoading(false);
      });
    });
    onModelsReady(() => {
      this.setAvatar(this.heroAvatar, true);
      if (this.profile) {
        this.setTool(this.profile.tool);
        applyOutfit(this.hero, this.profile.outfit);
      }
    });
    addEventListener('resize', () => this.resize());
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // Schwebende Pollen/Glühwürmchen rund um den Helden.
  private buildMotes(): void {
    const n = 150;
    for (let i = 0; i < n; i++) {
      this.moteBase[i * 3] = (Math.random() - 0.5) * 30;
      this.moteBase[i * 3 + 1] = Math.random() * 5;
      this.moteBase[i * 3 + 2] = (Math.random() - 0.5) * 30;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const mat = new THREE.PointsMaterial({ color: 0xfff3b0, size: 0.09, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.motes = new THREE.Points(geo, mat);
    this.motes.frustumCulled = false;
    this.scene.add(this.motes);
  }

  private buildSky(mobile: boolean): void {
    const fbmOctaves = mobile ? 2 : 5;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyU,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 horizon; uniform vec3 zenith; uniform vec3 sunDir; uniform vec3 moonDir; uniform float time; uniform float night; uniform float fastSky; varying vec3 vP;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p){ float a = 0.5, v = 0.0; for(int i=0;i<${fbmOctaves};i++){ v += a*noise(p); p *= 2.04; a *= 0.5; } return v; }
        void main(){
          vec3 d = normalize(vP);
          float h = clamp(d.y, 0.0, 1.0);
          // Atmosphärischer BotW-Himmelsverlauf (Tag + Goldene Stunde + Sternennacht!)
          vec3 col = mix(horizon, zenith, pow(h, 0.52));
          float haze = pow(1.0 - h, 4.0);
          vec3 hazeTint = mix(vec3(1.0, 0.96, 0.88), vec3(0.28, 0.38, 0.62), night);
          col = mix(col, mix(horizon, hazeTint, 0.35), haze * 0.55);

          // Warme Sonne (tags) + leuchtender Silber-Mond (nachts)
          float sunAmt = max(0.0, dot(d, normalize(sunDir)));
          float dayVis = 1.0 - smoothstep(0.35, 0.85, night);
          col += vec3(1.0, 0.92, 0.72) * pow(sunAmt, 14.0) * 0.42 * dayVis;
          col += vec3(1.0, 0.98, 0.90) * smoothstep(0.9965, 0.9992, sunAmt) * 1.4 * dayVis;

          float moonVis = smoothstep(0.22, 0.72, night);
          if (moonVis > 0.01) {
            float moonAmt = max(0.0, dot(d, normalize(moonDir)));
            col += vec3(0.55, 0.72, 1.0) * pow(moonAmt, 18.0) * 0.32 * moonVis;
            col += vec3(0.95, 0.97, 1.0) * smoothstep(0.9972, 0.9991, moonAmt) * 1.25 * moonVis;
            // Funkelnder Sternenhimmel in der oberen Hemisphäre
            vec2 starCell = floor(d.xz / (d.y + 0.38) * 65.0);
            float starRand = hash(starCell);
            float twinkle = 0.65 + 0.35 * sin(time * 2.4 + starRand * 40.0);
            float star = step(0.9925, starRand) * smoothstep(0.14, 0.42, d.y) * twinkle * moonVis;
            col += vec3(0.92, 0.96, 1.0) * star * 1.1;
          }

          // Zarte hohe Schleierwolken (im schnellen 🔋-Modus übersprungen, da echte 3D-Wolken am Himmel ziehen!)
          if (fastSky < 0.5) {
            vec2 uv = d.xz / (d.y + 0.32) * 1.4 + vec2(time * 0.008, time * 0.003);
            float c = smoothstep(0.54, 0.82, fbm(uv));
            float fade = smoothstep(0.04, 0.28, d.y);
            vec3 cloudDay = mix(vec3(0.98, 0.99, 1.0), vec3(1.0, 0.95, 0.85), pow(sunAmt, 3.0) * 0.5);
            vec3 cloudCol = mix(cloudDay, vec3(0.32, 0.42, 0.62), night * 0.85);
            col = mix(col, cloudCol, c * fade * (0.65 - night * 0.25));
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(140, 28, 16), mat);
    this.skyDome.renderOrder = -1;
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);
  }

  /** Voluminöse, weich schattierte 3D-Kumuluswolken in nur 1 Draw-Call (InstancedMesh!). */
  private buildClouds(mobile: boolean): void {
    const rng = seeded(888);
    const puffGeo = new THREE.IcosahedronGeometry(1, mobile ? 1 : 2);
    const pos = puffGeo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      // Oben strahlend sonnenweiß, unten weich himmelblau schattiert!
      const t = pos.getY(i) * 0.5 + 0.5;
      cols[i * 3] = 0.78 + 0.22 * t;
      cols[i * 3 + 1] = 0.86 + 0.14 * t;
      cols[i * 3 + 2] = 0.96 + 0.04 * t;
    }
    puffGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    this.cloudMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.90,
      fog: false,
      depthWrite: false,
    });

    const totalClouds = mobile ? 10 : 16;
    const lowClouds = 5;
    for (let i = 0; i < totalClouds; i++) {
      const ang = (i / totalClouds) * Math.PI * 2 + rng() * 0.4;
      const dist = 52 + rng() * 56;
      const y = 26 + rng() * 14;
      const ox = Math.cos(ang) * dist;
      const oz = Math.sin(ang) * dist;
      const speed = 0.45 + rng() * 0.55;
      const puffs = mobile ? (3 + Math.floor(rng() * 2)) : (4 + Math.floor(rng() * 4));
      for (let p = 0; p < puffs; p++) {
        const r = (2.8 + rng() * 3.4) * (1 - Math.abs(p - puffs * 0.5) / puffs * 0.35);
        this.cloudPuffs.push({
          ox,
          oz,
          y,
          speed,
          dx: (p - puffs * 0.5) * 3.2 + (rng() - 0.5) * 2.0,
          dy: (rng() - 0.4) * 1.4,
          dz: (rng() - 0.5) * 2.6,
          sx: r * 1.45,
          sy: r * 0.72,
          sz: r * 1.15,
          cloudIdx: i,
        });
      }
      if (i + 1 === lowClouds) this.cloudCountLow = this.cloudPuffs.length;
    }
    if (this.cloudCountLow === 0) this.cloudCountLow = this.cloudPuffs.length;
    this.cloudActivePuffs = this.cloudPuffs.length;
    this.clouds = new THREE.InstancedMesh(puffGeo, this.cloudMat, this.cloudPuffs.length);
    this.clouds.frustumCulled = false;
    this.scene.add(this.clouds);
  }

  private buildShafts(): void {
    const c = document.createElement('canvas');
    c.width = 16; c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, 'rgba(255,244,200,0.6)');
    grad.addColorStop(1, 'rgba(255,244,200,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 16, 128);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.shafts = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2 + (i % 3) * 0.6, 14), mat);
      m.userData.a = i * 1.05;
      this.shafts.add(m);
    }
    this.scene.add(this.shafts);
  }

  private updateShafts(): void {
    const on = !this.inside && this.biome === 'add' && !this.post.mobile && this.post.quality !== 'low' && this.nightAmount < 0.7;
    this.shafts.visible = on;
    if (!on) return;
    const hp = this.hero.position;
    const dayFade = Math.max(0, 1 - this.nightAmount * 1.4);
    for (const m of this.shafts.children) {
      const a = m.userData.a as number;
      m.position.set(hp.x + Math.cos(a * 2.3) * 7, this.gy + 6, hp.z + Math.sin(a * 2.3) * 7 - 2);
      m.rotation.set(0, a, 0.35);
      ((m as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (0.16 + Math.sin(this.t * 0.5 + a) * 0.05) * dayFade;
    }
  }

  private updateSky(): void {
    this.skyDome.position.copy(this.camera.position);
    this.skyU.time.value = this.t;
    this.skyU.horizon.value.copy(this.skyColor);
    this.skyU.zenith.value.copy(this.skyColor).multiply(SKY_TINT);
    if (this.nightAmount > 0.01) {
      this.skyU.zenith.value.lerp(this.tmp.setHex(0x0b1530), this.nightAmount * 0.85);
    }
    if (this.clouds) {
      this.clouds.visible = !this.inside && this.cloudActivePuffs > 0;
      if (this.clouds.visible && (this.frameNo % 2 === 0 || this.snapCamera)) {
        const cx = this.camera.position.x, cz = this.camera.position.z;
        this.cloudMat.color.setHex(0xffffff).lerp(this.tmp.setHex(0x5a7099), this.nightAmount * 0.78);
        for (let i = 0; i < this.cloudActivePuffs; i++) {
          const u = this.cloudPuffs[i];
          const drift = ((u.ox + this.t * u.speed + 110) % 220) - 110;
          this.cloudP.set(cx + drift + u.dx, u.y + u.dy, cz + u.oz + u.dz);
          this.cloudS.set(u.sx, u.sy, u.sz);
          this.cloudM.compose(this.cloudP, this.cloudQ, this.cloudS);
          this.clouds.setMatrixAt(i, this.cloudM);
        }
        this.clouds.instanceMatrix.needsUpdate = true;
      }
    }
  }

  private updateMotes(): void {
    if (!this.motesEnabled || this.inside) {
      this.motes.visible = false;
      return;
    }
    const pos = this.motes.geometry.attributes.position as THREE.BufferAttribute;
    const hp = this.hero.position;
    const t = this.t;
    this.motes.visible = true;
    for (let i = 0; i < pos.count; i++) {
      const b = this.moteBase;
      const x = ((b[i * 3] + t * 0.15 - hp.x + 15) % 30 + 30) % 30 - 15;
      const z = ((b[i * 3 + 2] + t * 0.1 - hp.z + 15) % 30 + 30) % 30 - 15;
      pos.setXYZ(i, hp.x + x + Math.sin(t * 0.7 + i) * 0.4, this.gy + 0.4 + b[i * 3 + 1] + Math.sin(t * 0.9 + i * 1.7) * 0.3, hp.z + z + Math.cos(t * 0.6 + i) * 0.4);
    }
    pos.needsUpdate = true;
  }

  setQuality(q: 'low' | 'med' | 'high'): void { this.post.setQuality(q); }
  get quality(): string { return this.post.quality; }

  private resize(): void {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.post?.resize(w, h);
    this.camera.aspect = w / h;
    this.baseFov = w < h ? 50 + (1 - w / h) * 45 : 50;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- Aufbau

  private buildWorld(mobile = false): void {
    const g = this.worldGroup;
    const size = X1 - X0 + 24;
    const depth = Z1 - Z0 + 24;
    const minX = (X0 + X1) / 2 - size / 2;
    const minZ = (Z0 + Z1) / 2 - depth / 2;

    const tex = groundTexture();
    tex.repeat.set(1, 1);
    const norm = groundNormal();
    norm.repeat.set(1, 1);
    this.groundMatHigh = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: tex,
      normalMap: norm,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughness: 0.96,
      metalness: 0,
    });
    applyTerrainBotwShader(this.groundMatHigh, rockTexture(), pathTexture());
    // Ultraleichtes Lambert-Terrain für den 🔋-Modus (1 Textur-Lookup, kein PBR/GGX, kein Normal-Map -> ~3x schneller!)
    this.groundMatFast = new THREE.MeshLambertMaterial({
      vertexColors: true,
      map: tex,
    });
    const groundMat = this.groundMatHigh;

    // Terrain-Chunking: 6 × 5 = 30 nahtlose Kacheln mit analytischen Normalen → ~85 % weniger Dreiecke pro Frame!
    const chunksX = 6;
    const chunksZ = 5;
    const chunkW = size / chunksX;
    const chunkD = depth / chunksZ;
    const step = mobile ? 1.5 : 1.0;
    const segsX = Math.max(12, Math.round(chunkW / step));
    const segsZ = Math.max(12, Math.round(chunkD / step));
    const halfR = Math.hypot(chunkW * 0.5, chunkD * 0.5);
    const c = new THREE.Color();
    const nVec = new THREE.Vector3();
    const eps = 0.45;

    for (let iz = 0; iz < chunksZ; iz++) {
      for (let ix = 0; ix < chunksX; ix++) {
        const cx = minX + (ix + 0.5) * chunkW;
        const cz = minZ + (iz + 0.5) * chunkD;
        const geo = new THREE.PlaneGeometry(chunkW, chunkD, segsX, segsZ);
        geo.rotateX(-Math.PI / 2);
        const pos = geo.attributes.position;
        const uv = geo.attributes.uv;
        const normals = new Float32Array(pos.count * 3);
        const colors = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
          const hx = cx + pos.getX(i);
          const hz = cz + pos.getZ(i);
          const h = heightAt(hx, hz);
          pos.setY(i, h);
          // Welt-UVs → 100 % nahtlose Textur über alle Kachelgrenzen!
          uv.setXY(i, hx / 5.5, -hz / 5.5);
          // Analytische Normale direkt aus dem Höhenfeld → 100 % unsichtbare Kachelgrenzen!
          const dhx = (heightAt(hx + eps, hz) - heightAt(hx - eps, hz)) / (2 * eps);
          const dhz = (heightAt(hx, hz + eps) - heightAt(hx, hz - eps)) / (2 * eps);
          nVec.set(-dhx, 1, -dhz).normalize();
          normals[i * 3] = nVec.x;
          normals[i * 3 + 1] = nVec.y;
          normals[i * 3 + 2] = nVec.z;

          blend(hx, hz, (op) => new THREE.Color(THEMES[op].ground), c);
          c.lerp(NORTH_GREEN, smoothstep(62, 92, Math.max(Math.abs(hx), Math.abs(hz))));
          for (const ar of AREAS) {
            if (ar.id === 'english') continue;
            const d = Math.hypot(hx - ar.center.x, hz - ar.center.z);
            if (d < 40) c.lerp(this.tmp.setHex(ar.ground).multiplyScalar(0.8), 0.55 * (1 - smoothstep(24, 40, d)));
          }
          // Höhen heller, Täler dunkler
          const k = 1 + Math.max(-0.2, Math.min(0.25, h * 0.05));
          c.multiplyScalar(k);
          colors.set([c.r, c.g, c.b], i * 3);
        }
        geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geo.computeBoundingSphere();
        const chunk = new THREE.Mesh(geo, groundMat);
        chunk.position.set(cx, 0, cz);
        chunk.receiveShadow = true;
        chunk.matrixAutoUpdate = false;
        chunk.updateMatrix();
        g.add(chunk);
        this.terrainChunks.push({ mesh: chunk, cx, cz, halfR });
      }
    }

    const flat = (r: number, x: number, z: number, color: number) => {
      const geo = new THREE.RingGeometry(0.01, r, 40, 6);
      geo.rotateX(-Math.PI / 2);
      this.conform(geo, x, z, 0.03);
      const p = geo.attributes.position;
      const edge = new Float32Array(p.count);
      for (let i = 0; i < p.count; i++) edge[i] = Math.min(1, Math.max(0, (r - Math.hypot(p.getX(i) - x, p.getZ(i) - z)) / 1.4));
      g.add(this.groundPatch(geo, color, edge));
      this.pebbleRing(x, z, r, color);
    };
    flat(7.5, 0, 0, 0xcfc8b8);
    for (const op of OPS) {
      const v = BIOME_CENTER[op];
      flat(10, v.x, v.z, 0xd9c48a);
      this.road(0, 0, v.x, v.z, 6, Math.hypot(v.x, v.z) - 8, 2.8, 0xd9c48a);
    }

    // Malerischer Marktplatz-Brunnen im Herzen des Dorfes + Wegweiser daneben
    const fountain = createFountain();
    this.addDecor(fountain, 0, -0.5, 1, 1.65, 99, 'solid', 0);
    const jets = fountain.userData.fountainJets as THREE.Mesh[] | undefined;
    if (jets) this.fountainJets.push(...jets);

    const sign = createSignpost();
    this.addDecor(sign, 2.8, -2.5, 1, 0.48, 99, 'solid', -0.4);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.5;
      const k = createKorok(i);
      k.userData.kid = `hub-${i}`;
      this.addDecor(k, Math.cos(a) * 5.6, Math.sin(a) * 5.6, 1, 0.48, 99);
      this.koroks.push(k);
    }

    this.buildPlaza();
    this.buildLandmarks();
    for (const op of OPS) this.buildBiome(op);
    this.buildTargets();
    this.buildBorder();
    for (const st of portalStations()) this.buildPortal(st);
    this.addStationRing(DOG_STATION);
    const dog = createDog();
    this.dog = dog;
    this.addDecor(dog, DOG_STATION.x - 1.7, DOG_STATION.z - 1.0, 1.3, 0.7, 99, 'solid', 0.5);
    this.buildNorthStrip();
    this.buildAreas();
    this.addStationRing(WALL_STATION);
    const bld = createBuilder();
    this.builder = bld;
    this.addDecor(bld, WALL_STATION.x - 1.7, WALL_STATION.z - 1.0, 1.3, 0.7, 99, 'solid', 0.5);
    this.addDecor(createConstructionSite(), WALL_STATION.x - 10, WALL_STATION.z - 2, 1.5, 4.2, 99, 'solid', Math.PI / 2);
  }

  private buildPlaza(): void {
    const rng = seeded(4242);
    const N = 8, R = 6.9;
    const pt = (i: number) => [Math.cos((i / N) * Math.PI * 2 + 0.2) * R, Math.sin((i / N) * Math.PI * 2 + 0.2) * R] as const;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 + 0.2;
      const [x, z] = pt(i);
      this.addDecor(createLantern(), x, z, 1, 0.32, 99, 'solid', Math.PI - a);
      // Warmes Nacht-Laternenlicht an jedem 2. Marktplatz-Pfosten (über leichten Licht-Pool)
      if (i % 2 === 0) {
        this.nightLightSpots.push({ x, y: heightAt(x, z) + 2.2, z, color: 0xffbb66, dist: 14, decay: 1.5 });
      }
      const [x2, z2] = pt(i + 1);
      if (i % 2 === 0) {
        const b = createBunting(Math.hypot(x2 - x, z2 - z));
        b.position.set((x + x2) / 2, heightAt((x + x2) / 2, (z + z2) / 2) - 0.2, (z + z2) / 2);
        b.rotation.y = -Math.atan2(z2 - z, x2 - x);
        this.worldGroup.add(b);
      }
      const am = a + Math.PI / N;
      for (let k = 0; k < 4; k++) {
        const isBush = k % 3 === 2;
        const f = isBush ? createBush() : createFlower();
        const rr = R - 0.3 + (rng() - 0.5) * 0.9, aa = am + (rng() - 0.5) * 0.3;
        const bx = Math.cos(aa) * rr, bz = Math.sin(aa) * rr;
        const sc = 0.7 + rng() * 0.5;
        this.addDecor(f, bx, bz, sc, 0, 99, undefined, rng() * 6);
        if (isBush) this.bushes.push({ obj: f, x: bx, z: bz, scale: sc, respawn: 0 });
      }
    }
  }

  /** Registriert einen instanziierten, fällbaren Baum oder Kaktus (gechunktes GPU-Instancing + Kontaktschatten!). */
  private addInstancedTree(
    key: 'tree_ghibli' | 'tree_pine' | 'swamp_tree' | 'cactus_botw',
    x: number,
    z: number,
    scale: number,
    r: number,
    kind: 'tree' | 'cactus',
    rot: number,
    withFruits = false,
  ): void {
    const y = heightAt(x, z);
    const inst = this.instancer.add(key, x, y, z, scale, rot, undefined, withFruits);
    this.contactShadows.addStatic(x, z, (kind === 'cactus' ? 0.95 : 2.05) * scale);
    this.obstacles.push({
      x,
      z,
      r: r * scale,
      h: 99,
      kind,
      inst,
      hp: kind === 'tree' ? 3 : 2,
      maxHp: kind === 'tree' ? 3 : 2,
    });
  }

  /** Registriert ein instanziiertes statisches Natur-Objekt (Fels/Pilz) mit Kollision & weichem Kontakt-Schatten. */
  private addInstancedProp(
    key: 'rock_botw' | 'mushroom_botw',
    x: number,
    z: number,
    scale: number,
    r: number,
    h: number,
    rot: number,
    tint?: number,
  ): void {
    const y = heightAt(x, z);
    this.instancer.add(key, x, y, z, scale, rot, tint);
    this.contactShadows.addStatic(x, z, Math.max(0.55, r * scale * 1.15));
    if (r > 0) {
      this.obstacles.push({ x, z, r: r * scale, h, kind: 'solid' });
    }
  }

  private addDecor(obj: THREE.Object3D, x: number, z: number, scale = 1, r = 0, h = 99, kind?: 'tree' | 'cactus' | 'solid' | 'tower', rot = 0): Obstacle | null {
    obj.position.set(x, heightAt(x, z), z);
    obj.scale.setScalar(scale);
    obj.rotation.y = rot;
    this.worldGroup.add(obj);
    this.decor.push({ obj, x, z });
    // Weicher BotW-Kontaktschatten unter großen Objekten (Bäume, Häuser, Türme, Felsen, Stände, NPCs)
    if (kind === 'tree') {
      this.contactShadows.addStatic(x, z, 2.05 * scale);
    } else if (kind === 'cactus') {
      this.contactShadows.addStatic(x, z, 0.95 * scale);
    } else if (kind === 'tower') {
      this.contactShadows.addStatic(x, z, 2.35 * scale);
    } else if (r >= 0.45) {
      this.contactShadows.addStatic(x, z, Math.min(3.0, r * scale * 1.45));
    }
    // Statische, unbewegliche Deko-Objekte einfrieren (spart CPU-Matrix-Updates pro Frame!)
    const dynamicObj = kind === 'tree' || kind === 'cactus' || obj.userData.kid || obj.userData.tail || obj.userData.head;
    if (!dynamicObj) {
      obj.updateMatrix();
      obj.matrixAutoUpdate = false;
    }
    if (r <= 0) return null;
    if (h < 2) {
      // Standfläche = tatsächliche Oberkante des Modells (leicht abgesenkt wegen der unebenen Form)
      obj.updateMatrixWorld(true);
      const top = new THREE.Box3().setFromObject(obj).max.y - obj.position.y;
      if (top > 0.05) h = top * 0.92;
    }
    const o: Obstacle = {
      x,
      z,
      r: r * scale,
      h,
      kind: kind ?? 'solid',
      obj,
      climbable: kind === 'tower',
      // Leiter an tower_lookout.glb liegt auf lokalem +Z → Welt-Richtung (sin(rot), cos(rot))!
      ladderX: kind === 'tower' ? Math.sin(rot) : undefined,
      ladderZ: kind === 'tower' ? Math.cos(rot) : undefined,
      hp: kind === 'tree' ? 3 : kind === 'cactus' ? 2 : undefined,
      maxHp: kind === 'tree' ? 3 : kind === 'cactus' ? 2 : undefined,
    };
    this.obstacles.push(o);
    return o;
  }

  /** BotW-Sightline-Landmarks: Aussichtstürme zum Klettern & Gleiten, bemooste Ruinenbögen & begehbare Holzbrücken. */
  private buildLandmarks(): void {
    // 1. Begehbare gewölbte Holzbrücken quer über die beiden fließenden Bäche (an den Hauptwegen & am Marktplatz!)
    const bridgeDefs: Array<{ x: number; z: number; rot: number }> = [
      { x: -14.5, z: 3.5, rot: 0.08 },             // Marktplatz-Westbrücke über den Waldbach
      { x: 15.0, z: 2.5, rot: -0.08 },             // Marktplatz-Ostbrücke über den Bergbach
      { x: -17.0, z: -17.0, rot: -Math.PI * 0.25 }, // Plus-Wald-Wegbrücke über den Waldbach
      { x: 17.0, z: -17.0, rot: Math.PI * 0.25 },   // Minus-Berge-Wegbrücke über den Bergbach
      { x: -17.0, z: 17.0, rot: Math.PI * 0.25 },   // Mal-Wüste-Wegbrücke über den Waldbach
      { x: 17.0, z: 17.0, rot: -Math.PI * 0.25 },   // Teil-Sumpf-Wegbrücke über den Bergbach
    ];
    for (const bd of bridgeDefs) {
      const br = createWoodBridge();
      // Bachwasserspiegel liegt exakt auf -0.14m → Brücken-Fundament sauber an beiden Ufern auf -0.14m
      const baseY = -0.14;
      br.position.set(bd.x, baseY, bd.z);
      br.rotation.y = bd.rot;
      this.worldGroup.add(br);
      this.decor.push({ obj: br, x: bd.x, z: bd.z });
      this.bridges.push({ x: bd.x, z: bd.z, rot: bd.rot, halfSpan: 3.8, halfWidth: 1.35, baseY });
    }

    // 2. Kletterbare BotW-Aussichtstürme (Plattform auf +3.65m — ideal zum Klettern & Gleitschirm-Absprung!)
    const towerDefs: Array<{ x: number; z: number; rot: number }> = [
      { x: -11.5, z: -15.5, rot: 0.45 }, // Marktplatz-Aussichtsturm (sofort sichtbar!)
      { x: -44.0, z: -18.0, rot: -0.7 }, // Plus-Wald Wachturm
      { x: 42.0, z: -38.0, rot: 2.4 },   // Minus-Berge Gipfelturm
      { x: -38.0, z: 44.0, rot: -2.2 },  // Mal-Wüste Wachturm
      { x: 42.0, z: 38.0, rot: 0.8 },    // Teil-Sümpfe Aussichtsturm
    ];
    for (const td of towerDefs) {
      const tw = createLookoutTower();
      this.addDecor(tw, td.x, td.z, 1.0, 1.55, 3.65, 'tower', td.rot);
    }

    // 3. Verwitterte bemooste Ruinenbögen über den Ausfallstraßen (freie Durchfahrt durch die Mitte!)
    const archDefs: Array<{ x: number; z: number; rot: number }> = [
      { x: -10.6, z: -10.6, rot: Math.PI * 0.25 },
      { x: 10.6, z: -10.6, rot: -Math.PI * 0.25 },
      { x: -10.6, z: 10.6, rot: -Math.PI * 0.25 },
      { x: 10.6, z: 10.6, rot: Math.PI * 0.25 },
      { x: 0, z: -21.5, rot: 0 },
    ];
    for (const ad of archDefs) {
      const arch = createRuinArch();
      this.addDecor(arch, ad.x, ad.z, 1.0, 0, 99, undefined, ad.rot);
      const ca = Math.cos(ad.rot), sa = Math.sin(ad.rot);
      for (const side of [-2.15, 2.15]) {
        this.obstacles.push({
          x: ad.x + ca * side,
          z: ad.z - sa * side,
          r: 0.62,
          h: 4.5,
          kind: 'solid',
        });
      }
    }
  }

  /** Prüft, ob ein Platz frei von allen Hindernissen, Bächen & Seen ist (verhindert Clipping beim Spawnen!). */
  private isSpotFree(x: number, z: number, radius: number): boolean {
    for (const p of PONDS) {
      if (Math.hypot((x - p.x) / (p.rx + radius + 0.8), (z - p.z) / (p.rz + radius + 0.8)) < 1.0) return false;
    }
    const ck = creekDistAt(x, z);
    if (ck && ck.dist < ck.halfW + radius + 0.85) return false;
    for (const o of this.obstacles) {
      const min = o.r + radius + 0.45;
      if (Math.abs(o.x - x) < min && Math.abs(o.z - z) < min && Math.hypot(o.x - x, o.z - z) < min) return false;
    }
    return true;
  }

  /** Schwebende Ziel-Ballons für das Bogenschießen an Aussichtstürmen, Brücken & Gipfeln! */
  private buildTargets(): void {
    const spots: Array<[number, number, number]> = [
      [-14.5, 3.5, 3.6],   // Über dem West-Marktplatz-Teich
      [15.0, 2.5, 3.6],    // Über dem Ost-Marktplatz-Teich
      [-7.5, -18.0, 5.2],  // Nahe Marktplatz-Aussichtsturm
      [-40.0, -21.0, 5.0], // Plus-Wald Turm
      [-16.0, -45.0, 3.8], // Waldsee
      [38.0, -35.0, 5.6],  // Minus-Berge Turm
      [16.0, -45.0, 3.8],  // Gletschersee
      [-34.0, 40.0, 5.2],  // Mal-Wüste Turm
      [38.0, 34.0, 5.2],   // Sumpf-Turm
      [16.0, 45.0, 3.8],   // Zauberlagune
    ];
    const cols = [0xff5566, 0xffbe33, 0x44ccff, 0x66e066, 0xcc66ff];
    spots.forEach(([x, z, lift], i) => {
      const col = cols[i % cols.length];
      const grp = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.SphereGeometry(0.58, 16, 12),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.25, metalness: 0.05, emissive: col, emissiveIntensity: 0.18 }),
      );
      body.scale.set(1, 1.12, 1);
      body.castShadow = true;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.59, 0.045, 8, 20),
        new THREE.MeshBasicMaterial({ color: 0xffffff }),
      );
      ring.rotation.x = Math.PI / 2;
      const knot = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.18, 6), toon(col));
      knot.position.y = -0.68;
      const string = new THREE.Mesh(
        new THREE.CylinderGeometry(0.015, 0.015, 0.9, 4),
        new THREE.MeshBasicMaterial({ color: 0xf0ead6 }),
      );
      string.position.y = -1.1;
      grp.add(body, ring, knot, string);
      const baseY = heightAt(x, z) + lift;
      grp.position.set(x, baseY, z);
      this.worldGroup.add(grp);
      // Nicht in this.decor eintragen (Sichtbarkeit & 2-Min-Respawn werden exklusiv in updateArrowsAndTargets gesteuert!)
      this.targets.push({ obj: grp, x, baseY, z, color: col, respawn: 0 });
    });
  }

  private buildBorder(): void {
    const rng = seeded(777);
    const step = 6.5;
    const put = (x: number, z: number) => this.addDecor(createMountain(rng), x, z, 1.4 + rng() * 0.6, 2.6, 99);
    for (let t = X0; t <= X1; t += step) {
      put(t, Z0 - 1.5);
      put(t, Z1 + 1.5);
    }
    for (let t = Z0; t <= Z1; t += step) {
      put(X0 - 1.5, t);
      put(X1 + 1.5, t);
    }
  }

  /** Legt die Vertices auf das Gelände (plus kleiner Abstand gegen Z-Fighting). */
  private conform(geo: THREE.BufferGeometry, cx: number, cz: number, lift: number): void {
    geo.translate(cx, 0, cz);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)) + lift);
    geo.computeVertexNormals();
  }

  private groundPatch(geo: THREE.BufferGeometry, color: number, edge?: Float32Array): THREE.Mesh {
    // Saubere Weltkoordinaten-UVs direkt auf die Geometrie schreiben (für Albedo + Normal-Map auf Straßen & Plätzen!)
    const pos = geo.attributes.position;
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2] = pos.getX(i) * 0.24;
      uvs[i * 2 + 1] = pos.getZ(i) * 0.24;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));

    const mat = toon(color);
    mat.side = THREE.DoubleSide;
    mat.map = pathTexture();
    mat.normalMap = pathNormal();
    mat.normalScale.set(0.95, 0.95);
    mat.roughness = 0.88;
    if (edge) {
      geo.setAttribute('aEdge', new THREE.BufferAttribute(edge, 1));
      mat.transparent = true;
      mat.depthWrite = false;
      mat.customProgramCacheKey = () => 'ground_patch_edge';
      mat.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aEdge;\nvarying float vEdge;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEdge = aEdge;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vEdge;')
          .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= smoothstep(0.0, 1.0, vEdge);');
      };
    }
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    m.renderOrder = 1;
    return m;
  }

  private pebbles(list: { x: number; z: number; s: number; r: number }[], color: number): void {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5, 0), toon(color), list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    list.forEach((o, i) => {
      m.compose(new THREE.Vector3(o.x, heightAt(o.x, o.z) + o.s * 0.15, o.z), q.setFromEuler(e.set(o.r, o.r * 3, 0)), new THREE.Vector3(o.s, o.s * 0.6, o.s));
      im.setMatrixAt(i, m);
      im.setColorAt(i, c.setHex(color).multiplyScalar(0.8 + ((o.r * 7) % 1) * 0.3));
    });
    im.castShadow = true;
    im.receiveShadow = true;
    this.worldGroup.add(im);
  }

  private pebbleRing(cx: number, cz: number, r: number, color: number): void {
    const rng = seeded(Math.floor(cx * 31 + cz * 17 + r));
    const list: { x: number; z: number; s: number; r: number }[] = [];
    const n = Math.round(r * 9);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng() * 0.2, d = r - 0.3 - rng() * 0.5;
      list.push({ x: cx + Math.cos(a) * d, z: cz + Math.sin(a) * d, s: 0.12 + rng() * 0.16, r: rng() * 6 });
    }
    this.pebbles(list, new THREE.Color(color).multiplyScalar(0.8).getHex());
  }

  /** Weg zwischen zwei Punkten, folgt der Geländehöhe. */
  private road(ax: number, az: number, bx: number, bz: number, from: number, to: number, width: number, color: number): void {
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    const ux = dx / len, uz = dz / len;
    const a = from, b = to;
    const n = Math.max(2, Math.round((b - a) / 1.5));
    const pos: number[] = [], idx: number[] = [], edge: number[] = [];
    const rng = seeded(Math.floor(bx * 13 + bz * 7));
    const list: { x: number; z: number; s: number; r: number }[] = [];
    for (let i = 0; i <= n; i++) {
      const d = a + ((b - a) * i) / n;
      const cx = ax + ux * d, cz = az + uz * d;
      for (const side of [-1, 0, 1]) {
        const x = cx - uz * side * (width / 2), z = cz + ux * side * (width / 2);
        pos.push(x, heightAt(x, z) + 0.04, z);
        edge.push(side === 0 ? 1 : 0.15);
      }
      if (i > 0) {
        const k = i * 3;
        idx.push(k - 3, k - 2, k, k - 2, k + 1, k, k - 2, k - 1, k + 1, k - 1, k + 2, k + 1);
      }
      for (const side of [-1, 1]) {
        if (rng() < 0.6) continue;
        const off = (width / 2 + (rng() - 0.3) * 0.5) * side;
        list.push({ x: cx - uz * off, z: cz + ux * off, s: 0.1 + rng() * 0.18, r: rng() * 6 });
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    this.worldGroup.add(this.groundPatch(geo, color, new Float32Array(edge)));
    this.pebbles(list, new THREE.Color(color).multiplyScalar(0.7).getHex());
  }

  private buildBiome(op: Op): void {
    const c = BIOME_CENTER[op];
    const v = villageOf(op);
    const rng = seeded(40 + OPS.indexOf(op) * 13);
    const g = this.worldGroup;

    // Dorf
    const extras = extraStations(op);
    for (const st of [...v.stations, ...extras]) this.addStationRing(st);
    const [calc, gap, shop] = v.stations;
    this.addDecor(op === 'add' ? createFruitTree() : createTablet(), calc.x, calc.z - 1.9, 1, 1.12);
    this.addDecor(createBridgeSign(), gap.x, gap.z - 1.8, 1, 0.85);
    this.addDecor(createStall(), shop.x, shop.z - 2.0, 1, 1.45);
    extras.forEach((e, i) => this.addDecor(i === 1 ? createTablet() : createBridgeSign(), e.x, e.z - 1.9, 1, i === 1 ? 1.12 : 0.85));
    const merchant = createKorok(3);
    this.addDecor(merchant, shop.x + 2.1, shop.z - 1.9, 1.1, 0.48);
    this.koroks.push(merchant);
    this.addHouse({ ...v.house });
    this.chests.push(v.chest);
    this.addChestModel(v.chest);
    // Warmes Nacht-Dorflicht am Dorfhändler (über leichten Licht-Pool)
    this.nightLightSpots.push({ x: shop.x, y: heightAt(shop.x, shop.z) + 3.2, z: shop.z, color: 0xffc272, dist: 18, decay: 1.4 });

    const keepOut: { x: number; z: number; d: number }[] = [
      { x: c.x, z: c.z, d: 14 },
      { x: 0, z: 0, d: 10 },
    ];

    // Weltkisten
    const sx = c.x < 0 ? 1 : -1, sz = c.z < 0 ? 1 : -1;
    const extra: ChestDef[] = [
      { id: `w-${op}-1`, x: c.x + sx * 19, z: c.z + sz * -14 },
      { id: `w-${op}-2`, x: c.x - sx * 17, z: c.z - sz * 20 },
    ];
    for (const ch of extra) {
      this.chests.push(ch);
      this.addChestModel(ch);
      keepOut.push({ x: ch.x, z: ch.z, d: 3 });
    }

    // Schatzstellen
    for (let i = 0; i < 6; i++) {
      let p = { x: 0, z: 0 };
      for (let tries = 0; tries < 30; tries++) {
        p = { x: c.x + (rng() - 0.5) * 50, z: c.z + (rng() - 0.5) * 50 };
        if (keepOut.every((k) => Math.hypot(k.x - p.x, k.z - p.z) > k.d)) break;
      }
      keepOut.push({ ...p, d: 3 });
      const sp = createSparkle();
      const py = heightAt(p.x, p.z);
      sp.position.set(p.x, py + 0.5, p.z);
      g.add(sp);
      this.decor.push({ obj: sp, x: p.x, z: p.z });
      this.spots.push({ id: `t-${op}-${i}`, x: p.x, z: p.z, y: py, obj: sp });
    }

    // Landschaft (jedes Objekt prüft isSpotFree → keine Überlappungen mehr mit Felsen, Türmen, Teichen oder Koroks!)
    const free = (p: { x: number; z: number }, extraD = 0, radius = 0.8) =>
      keepOut.every((k) => Math.hypot(k.x - p.x, k.z - p.z) > k.d + extraD) && this.isSpotFree(p.x, p.z, radius);
    const rnd = (): { x: number; z: number } => ({ x: c.x + (rng() - 0.5) * 58, z: c.z + (rng() - 0.5) * 58 });
    for (let i = 0; i < 60; i++) {
      const p = rnd();
      const rot = rng() * Math.PI * 2;
      if (op === 'add') {
        const sc = 0.8 + rng() * 0.7;
        if (!free(p, 0, 0.65 * sc)) continue;
        this.addInstancedTree('tree_ghibli', p.x, p.z, sc, 0.65, 'tree', rot);
      } else if (op === 'sub') {
        if (i % 3 === 0) {
          const sc = 1 + rng();
          if (!free(p, 1.5, 2.5 * sc)) continue;
          this.addDecor(createMountain(rng), p.x, p.z, sc, 2.5, 99, 'solid', rot);
        } else {
          const sc = 0.8 + rng() * 0.5;
          if (!free(p, 0, 0.65 * sc)) continue;
          this.addInstancedTree('tree_pine', p.x, p.z, sc, 0.65, 'tree', rot);
        }
      } else if (op === 'mul') {
        const sc = 0.8 + rng() * 0.7;
        if (!free(p, 0, 0.58 * sc)) continue;
        this.addInstancedTree('cactus_botw', p.x, p.z, sc, 0.58, 'cactus', rot);
      } else {
        const sc = 0.8 + rng() * 0.6;
        if (!free(p, 0, 0.65 * sc)) continue;
        this.addInstancedTree('swamp_tree', p.x, p.z, sc, 0.65, 'tree', rot);
      }
    }
    for (let i = 0; i < 40; i++) {
      const p = rnd();
      const rot = rng() * Math.PI * 2;
      if (op === 'add') {
        const s = 0.8 + rng();
        if (!free(p, 0, 0.45 * s)) continue;
        this.addInstancedProp('mushroom_botw', p.x, p.z, s, 0.45, 0.65, rot);
      } else if (op === 'sub') {
        const s = 0.7 + rng() * 0.6;
        if (!free(p, 0, 1.05 * s)) continue;
        this.addInstancedProp('rock_botw', p.x, p.z, s, 1.05, 0.95 * s, rot, 0xa9b4c4);
      } else if (op === 'mul') {
        const s = 0.6 + rng() * 0.8;
        if (!free(p, 0, 1.05 * s)) continue;
        this.addInstancedProp('rock_botw', p.x, p.z, s, 1.05, 0.95 * s, rot, 0xd9a35a);
      } else if (i % 2) {
        if (!free(p, 0, 0.5)) continue;
        this.addDecor(createLily(), p.x, p.z, 0.9 + rng() * 0.8, 0, 0, undefined, rot);
      } else {
        const s = 0.9 + rng() * 0.8;
        if (!free(p, 0, 0.45 * s)) continue;
        this.addInstancedProp('mushroom_botw', p.x, p.z, s, 0.45, 0.65, rot, 0xb070e0);
      }
    }
    for (let i = 0; i < 6; i++) {
      let p = rnd();
      let ok = false;
      for (let tries = 0; tries < 25; tries++) {
        if (free(p, 0.6, 0.8)) { ok = true; break; }
        p = rnd();
      }
      if (!ok) continue;
      const k = createKorok(i + 1);
      k.userData.kid = `${op}-${i}`;
      this.addDecor(k, p.x, p.z, 0.9 + rng() * 0.4, 0.48, 99, 'solid', rng() * 6);
      this.koroks.push(k);
    }

    // Gegner (spawnen niemals in Felsen, Bäumen oder Teichen!)
    for (let i = 0; i < 4; i++) {
      let p = rnd();
      for (let tries = 0; tries < 30 && !free(p, 2.5, 1.1); tries++) p = rnd();
      const obj = createSlime(SLIME_COLORS[op]);
      obj.position.set(p.x, heightAt(p.x, p.z), p.z);
      g.add(obj);
      this.enemies.push({
        obj, op, x: p.x, z: p.z, hx: p.x, hz: p.z, tx: p.x, tz: p.z,
        wait: rng() * 2, hp: 2, dead: 0, kx: 0, kz: 0,
        flashT: 0, telegraph: 0, lungeT: 0, lungeDx: 0, lungeDz: 0, lungeCd: 0,
      });
    }

    // Schneidbare Wiesen-Büsche (lassen beim Mähen Laub & gelegentlich eine Bonus-Münze fallen!)
    const bushCount = op === 'mul' ? 4 : 9;
    for (let i = 0; i < bushCount; i++) {
      const p = rnd();
      if (!free(p, 0, 0.6)) continue;
      const b = createBush();
      const sc = 0.85 + rng() * 0.55;
      this.addDecor(b, p.x, p.z, sc, 0, 99, undefined, rng() * 6);
      this.bushes.push({ obj: b, x: p.x, z: p.z, scale: sc, respawn: 0 });
    }
  }

  /** Weltportal: Monumentales antikes Runen-Portal (Blender-GLB) mit rotierendem Portal-Ring. */
  private buildPortal(st: Station): void {
    this.addStationRing(st);
    const gate = createPortalGate();
    const orb = new THREE.Mesh(
      new THREE.TorusGeometry(1.12, 0.11, 10, 30),
      new THREE.MeshBasicMaterial({ color: 0xcc77ff }),
    );
    orb.position.y = 1.95;
    gate.add(orb);
    this.spinners.push(orb);
    this.addDecor(gate, st.x, st.z - 1.6, 1, 0, 99);
    this.obstacles.push(
      { x: st.x - 1.68, z: st.z - 1.6, r: 0.62, h: 99, kind: 'solid' },
      { x: st.x + 1.68, z: st.z - 1.6, r: 0.62, h: 99, kind: 'solid' },
    );
  }

  /** Wege vom Marktplatz zu den Bereichen und zwischen den Bereichen, dazu Wildnis dazwischen. */
  private buildNorthStrip(): void {
    const rng = seeded(555);
    const segs: [number, number, number, number][] = [];
    const link = (ax: number, az: number, bx: number, bz: number, from: number) => {
      const len = Math.hypot(bx - ax, bz - az);
      this.road(ax, az, bx, bz, from, len - 14, 4, 0xd8c79a);
      segs.push([ax, az, bx, bz]);
    };
    const by = (id: string) => AREAS.find((a) => a.id === id)!.center;
    const [en, ge, gn, su, pu] = ['english', 'german', 'general', 'sudoku', 'puzzle'].map(by);
    link(0, 0, en.x, en.z, 9);
    link(0, 0, su.x, su.z, 9);
    link(0, 0, pu.x, pu.z, 9);
    link(en.x, en.z, ge.x, ge.z, 14);
    link(en.x, en.z, gn.x, gn.z, 14);
    link(su.x, su.z, ge.x, ge.z, 14);
    link(pu.x, pu.z, gn.x, gn.z, 14);
    const near = (x: number, z: number): boolean => segs.some(([ax, az, bx, bz]) => {
      const vx = bx - ax, vz = bz - az;
      const t = Math.min(1, Math.max(0, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
      return Math.hypot(x - ax - vx * t, z - az - vz * t) < 5;
    });
    for (let i = 0; i < 320; i++) {
      const x = X0 + 6 + rng() * (X1 - X0 - 12), z = Z0 + 6 + rng() * (Z1 - Z0 - 12);
      if (Math.abs(x) < 68 && z > -68) continue;
      if (AREAS.some((a) => Math.hypot(x - a.center.x, z - a.center.z) < a.radius + 2) || near(x, z)) continue;
      const k = i % 4;
      if (k === 0) {
        const s = 0.8 + rng() * 0.7;
        if (!this.isSpotFree(x, z, 1.05 * s)) continue;
        this.addInstancedProp('rock_botw', x, z, s, 1.05, 0.95 * s, rng() * 6, 0xa9b0a0);
      } else if (k === 1) {
        const s = 0.8 + rng();
        if (!this.isSpotFree(x, z, 0.45 * s)) continue;
        this.addInstancedProp('mushroom_botw', x, z, s, 0.45, 0.65, rng() * 6);
      } else {
        const s = 0.9 + rng() * 0.5;
        if (!this.isSpotFree(x, z, 0.7 * s)) continue;
        this.addInstancedTree('tree_ghibli', x, z, s, 0.7, 'tree', rng() * 6, true);
      }
    }
  }

  private labelMat(text: string, bg: string): THREE.MeshStandardMaterial {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const g = cv.getContext('2d')!;
    g.fillStyle = bg;
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 8;
    g.strokeRect(6, 6, 116, 116);
    g.fillStyle = '#ffffff';
    g.font = 'bold 84px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 64, 70);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
  }

  /** Wahrzeichen jeder Lernstelle: hochwertige Blender-GLBs (mit prozeduralem Fallback). */
  private areaLandmark(kind: string, i: number): THREE.Group {
    const keyMap: Record<string, ModelKey> = {
      english: 'area_english',
      german: 'area_german',
      general: 'area_general',
      sudoku: 'area_sudoku',
      puzzle: 'area_puzzle',
    };
    const m = new THREE.Group();
    const key = keyMap[kind];
    if (key) {
      const glb = cloneSimpleModel(key, 1.0);
      if (glb) {
        m.add(glb);
        return m;
      }
      onModelsReady(() => {
        const mdl = cloneSimpleModel(key, 1.0);
        if (mdl) swapGroupContent(m, mdl);
      });
    }
    if (kind === 'english') {
      const red = toon(0xd62828), dark = toon(0x333333), glass = toon(0xbfe6ff);
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.4, 1.1), red);
      body.position.y = 1.2;
      body.castShadow = true;
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.2, 1.14), glass);
      win.position.y = 1.4;
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.16, 1.3), dark);
      top.position.y = 2.45;
      m.add(body, win, top);
    } else if (kind === 'german') {
      const cols = [0xd64545, 0x3b82c4, 0x4aa564, 0xe0a82e];
      for (let k = 0; k < 4; k++) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(1.5 - k * 0.12, 0.34, 1.1), toon(cols[(k + i) % 4]));
        b.position.set((k % 2 ? 0.08 : -0.06), 0.17 + k * 0.34, 0);
        b.rotation.y = k * 0.35 - 0.4;
        b.castShadow = true;
        m.add(b);
      }
      const pencil = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 6), toon(0xf2c94c));
      pencil.position.set(0.2, 1.9, 0);
      pencil.rotation.z = 0.5;
      m.add(pencil);
    } else if (kind === 'general') {
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.4, 1.2, 8), toon(0x8a5a2b));
      stand.position.y = 0.6;
      const globe = new THREE.Mesh(new THREE.SphereGeometry(0.85, 24, 16), new THREE.MeshStandardMaterial({ color: 0x3b82c4, roughness: 0.5 }));
      globe.position.y = 1.9;
      globe.castShadow = true;
      m.add(stand, globe);
      for (let k = 0; k < 4; k++) {
        const land = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), toon(0x4aa564));
        const a = k * 1.7 + i, y = (k - 1.5) * 0.4;
        const rr = Math.sqrt(0.85 * 0.85 - y * y) * 0.98;
        land.position.set(Math.cos(a) * rr, 1.9 + y, Math.sin(a) * rr);
        m.add(land);
      }
      this.spinners.push(globe);
    } else if (kind === 'sudoku') {
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 1.5), toon(0x9a86c8));
      plinth.position.y = 0.25;
      const cube = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.3, 1.3), this.labelMat(String([3, 1, 4, 2, 3][i % 5]), ['#7c5cc4', '#c45c8a', '#3b82c4', '#4aa564', '#e0a82e'][i % 5]));
      cube.position.y = 1.15;
      cube.rotation.y = 0.3;
      cube.castShadow = plinth.castShadow = true;
      m.add(plinth, cube);
    } else {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 2.2, 10), toon(0xc8776a));
      pillar.position.y = 1.1;
      const q = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.0, 1.0), this.labelMat('?', '#e0a82e'));
      q.position.y = 2.9;
      q.castShadow = pillar.castShadow = true;
      m.add(pillar, q);
      this.spinners.push(q);
    }
    return m;
  }

  /** Bauplan eines Lernbereichs: Wiese, Stellen mit Wahrzeichen, Gelände-Deko und Koroks. */
  private buildArea(a: (typeof AREAS)[number], seed: number): void {
    const g = this.worldGroup;
    const rng = seeded(seed);
    const { x: cx, z: cz } = a.center;
    const r = a.id === 'english' ? ENGLISH.r : 30;
    const lawn = new THREE.Mesh(new THREE.CircleGeometry(15, 36), toon(a.ground));
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.set(cx, heightAt(cx, cz + 2) + 0.03, cz + 2);
    lawn.receiveShadow = true;
    g.add(lawn);
    const stations = areaStations(a);
    for (const st of stations) this.addStationRing(st);
    stations.forEach((st, i) => this.addDecor(this.areaLandmark(a.id, i), st.x + (i % 2 ? 1.8 : -1.8), st.z - 1.6, 1, 0.7));
    for (let i = 0; i < 70; i++) {
      const ang = rng() * Math.PI * 2, d = 6 + rng() * (r - 8);
      const x = cx + Math.cos(ang) * d, z = cz + Math.sin(ang) * d;
      if (Math.abs(x - cx) < 3.2 || stations.some((s) => Math.hypot(s.x - x, s.z - z) < 4) || (a.id === 'sudoku' && Math.hypot(WALL_STATION.x - 5 - x, WALL_STATION.z - z) < 14) || Math.hypot(x - a.spawn.x, z - a.spawn.z) < 3.5) continue;
      if (i % 5 === 0) {
        const s = 0.8 + rng() * 0.6;
        if (!this.isSpotFree(x, z, 1.05 * s)) continue;
        this.addInstancedProp('rock_botw', x, z, s, 1.05, 0.95 * s, rng() * 6, 0xb8c0c8);
      } else if (i % 5 === 1) {
        const s = 0.8 + rng();
        if (!this.isSpotFree(x, z, 0.45 * s)) continue;
        this.addInstancedProp('mushroom_botw', x, z, s, 0.45, 0.65, rng() * 6);
      } else {
        const s = 0.9 + rng() * 0.5;
        if (!this.isSpotFree(x, z, 0.7 * s)) continue;
        this.addInstancedTree('tree_ghibli', x, z, s, 0.7, 'tree', rng() * 6, true);
      }
    }
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.3;
      const kx = cx + Math.cos(ang) * 7, kz = cz + 2 + Math.sin(ang) * 6;
      if (!this.isSpotFree(kx, kz, 0.6)) continue;
      const k = createKorok(i + 2);
      k.userData.kid = `${a.id === 'english' ? 'en' : a.id}-${i}`;
      this.addDecor(k, kx, kz, 1, 0.48, 99, 'solid', ang + 3);
      this.koroks.push(k);
    }
  }

  private buildAreas(): void {
    AREAS.forEach((a, i) => this.buildArea(a, 2024 + i * 97));
  }

  private addStationRing(s: Station): void {
    this.stations.push(s);
    const geo = new THREE.RingGeometry(1.1, 1.5, 40, 3);
    // lokales z = Weltvertikale: der Ring schmiegt sich an das Gelände an und wird nicht angeschnitten
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, heightAt(s.x + pos.getX(i), s.z - pos.getY(i)) + 0.07);
    const ring = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: s.id === 'shop' ? 0x66ddff : s.id === 'portal' ? 0xcc66ff : s.id === 'eng' ? 0xff6677 : s.id === 'ger' ? 0xffaa44 : s.id === 'gen' ? 0x44ddaa : s.id === 'sud' ? 0xaa88ff : s.id === 'puz' ? 0xff7799 : s.id === 'dog' ? 0xffb066 : s.id === 'wall' ? 0xff8844 : 0xffe066, side: THREE.DoubleSide, transparent: true, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(s.x, 0, s.z);
    this.worldGroup.add(ring);
    this.rings.push(ring);
  }

  private addChestModel(ch: ChestDef): void {
    const m = createBuildItem('chest');
    this.addDecor(m, ch.x, ch.z, 1, 0.55, 0.6);
  }

  private addHouse(h: HouseDef): void {
    this.houses.push(h);
    const m = createHouse();
    m.userData.houseKey = h.key;
    this.addDecor(m, h.x, h.z, 1, 1.78, 99, 'solid', h.ry);
  }

  // ---------------------------------------------------------------- Profil

  private setAvatar(avatar: string, force = false): void {
    if (!force && this.heroAvatar === avatar) return;
    this.heroAvatar = avatar;
    this.toolObj = null;
    for (const c of [...this.hero.children]) { this.hero.remove(c); disposeTree(c); }
    const fresh = createHero(avatar);
    for (const c of [...fresh.children]) this.hero.add(c);
    this.hero.userData = fresh.userData;
    // Falls das realistische Blender-GLB für dieses Tier noch nicht geladen war, nachladen & nahtlos tauschen:
    ensureAvatarModel(avatar).then((tpl) => {
      if (!tpl || this.heroAvatar !== avatar) return;
      if (this.hero.getObjectByName('slot_tunic_body')) return;
      this.setAvatar(avatar, true);
      if (this.profile) {
        this.setTool(this.profile.tool);
        applyOutfit(this.hero, this.profile.outfit);
      }
    });
  }

  setProfile(p: Profile): void {
    this.profile = p;
    this.setAvatar(p.avatar);
    for (const { obj } of this.builtObs.values()) { disposeTree(obj); this.builtGroup.remove(obj); }
    this.builtObs.clear();
    // gebaute Häuser sind betretbar
    this.houses = this.houses.filter((h) => !h.key.startsWith('b'));
    for (const b of p.built) this.addBuilt(b);
    for (const s of this.spots) s.obj.visible = !p.found.includes(s.id);
    this.setTool(p.tool);
    applyOutfit(this.hero, p.outfit);
    this.expl.fill(0);
    for (let i = 0; i < Math.min(p.explored.length, this.expl.length); i++) this.expl[i] = p.explored[i] === '1' ? 1 : 0;
    this.cancelPlacing();
  }

  refreshOutfit(): void {
    applyOutfit(this.hero, this.profile.outfit);
  }

  addBuilt(b: { uid: number; item: string; x: number; z: number; ry: number; lit?: boolean }): void {
    const obj = b.item === 'wood' && b.lit ? createCampfire() : createBuildItem(b.item);
    obj.position.set(b.x, heightAt(b.x, b.z), b.z);
    obj.rotation.y = b.ry;
    this.builtGroup.add(obj);
    const obs: Obstacle = { x: b.x, z: b.z, r: BUILD_R[b.item] ?? 0.6, h: BUILD_H[b.item] ?? 99, kind: 'solid' };
    this.builtObs.set(b.uid, { obs, obj });
    if (b.item === 'house') this.houses.push({ key: `b${b.uid}`, x: b.x, z: b.z, ry: b.ry });
  }

  private removeBuilt(uid: number, item: string): void {
    const e = this.builtObs.get(uid);
    if (e) { disposeTree(e.obj); this.builtGroup.remove(e.obj); this.builtObs.delete(uid); }
    if (item === 'house') this.houses = this.houses.filter((h) => h.key !== `b${uid}`);
  }

  setTool(id: string | null): void {
    this.profile.tool = id;
    const hand = this.hero.userData.hand;
    if (this.toolObj) { hand.remove(this.toolObj); disposeTree(this.toolObj); this.toolObj = null; }
    if (id) {
      const t = createTool(id);
      t.position.set(0, 0, 0);
      t.rotation.x = 1.0;
      hand.add(t);
      this.toolObj = t;
    }
  }

  // ---------------------------------------------------------------- Zonen

  private houseInfo(key: string) {
    let e = this.interiors.get(key);
    if (!e) {
      const idx = key.startsWith('v-') ? OPS.indexOf(key.slice(2) as Op) : 4 + Number(key.slice(1));
      const ox = INTERIOR_X + idx * 40;
      const int = buildInterior(ox, key);
      int.group.visible = false;
      this.interiorGroup.add(int.group);
      e = { int, ox };
      this.interiors.set(key, e);
    }
    return e;
  }

  private doorPoint(h: HouseDef) {
    return { x: h.x + Math.sin(h.ry) * 1.9, z: h.z + Math.cos(h.ry) * 1.9 };
  }

  private current() {
    return this.inside ? this.houseInfo(this.inside) : null;
  }

  private enter(h: HouseDef): void {
    const info = this.houseInfo(h.key);
    this.returnPos = { x: h.x + Math.sin(h.ry) * 3.4, z: h.z + Math.cos(h.ry) * 3.4 };
    this.inside = h.key;
    sfx('door');
    for (const e of this.interiors.values()) e.int.group.visible = e === info;
    this.interiorGroup.visible = true;
    this.hero.position.set(info.int.spawn.x, 0, info.int.spawn.z);
    this.air = false;
    this.hero.rotation.y = Math.PI;
    this.armed.add('exit');
    this.skyColor.setHex(INTERIOR_SKY);
    (this.scene.fog as THREE.Fog).color.setHex(INTERIOR_SKY);
    this.snapCamera = true;
    this.cancelPlacing();
    this.onHouse(true);
  }

  private leave(): void {
    this.inside = null;
    this.interiorGroup.visible = false;
    this.hero.position.set(this.returnPos.x, heightAt(this.returnPos.x, this.returnPos.z), this.returnPos.z);
    this.air = false;
    this.snapCamera = true;
    this.cancelPlacing();
    for (const h of this.houses) {
      const d = this.doorPoint(h);
      if (Math.hypot(d.x - this.hero.position.x, d.z - this.hero.position.z) < 2.6) this.armed.add(`door:${h.key}`);
    }
    this.onHouse(false);
  }

  teleportTo(where: string): void {
    if (this.inside) { this.inside = null; this.interiorGroup.visible = false; this.onHouse(false); }
    const area = areaById(where);
    const p = where === 'hub' ? HUB_SPAWN : where === 'faint' ? FAINT_SPAWN : area ? area.spawn : villageOf(where as Op).spawn;
    this.hero.position.set(p.x, heightAt(p.x, p.z), p.z);
    if (where === 'faint') {
      this.hero.rotation.y = Math.PI;
      this.camYaw = 0;
    }
    this.vy = 0;
    this.vx = 0;
    this.vz = 0;
    this.air = false;
    this.climbing = false;
    this.climbTarget = null;
    this.gliding = false;
    this.coyoteT = 0;
    this.jumpBufT = 0;
    this.snapCamera = true;
    this.cancelPlacing();
    this.armed.clear();
    const toArea = area?.id ?? null;
    if (toArea !== this.areaId) { this.areaId = toArea; this.onIsland(toArea); }
    if (toArea) return;
    const op = biomeAt(p.x, p.z);
    this.biome = op;
    this.onBiome(op);
  }

  // ---------------------------------------------------------------- Befehle

  command(c: Cmd): void {
    if (this.paused) return;
    if (c === 'jump') {
      this.handleJump();
    }
    else if (c === 'action') this.action();
    else if (c === 'pickup') this.pickupCmd();
    else if (c === 'rotate') { if (this.placing) { this.placing.ry += Math.PI / 2; } else this.onCommand(c); }
    else if (c.startsWith('tool:')) this.onCommand(c);
    else this.onCommand(c);
  }

  private addShake(amount: number): void {
    this.shake = Math.min(0.45, Math.max(this.shake, amount));
  }

  /** Sprung, Kletter-Absprung, Gleitschirm-Steuerung & Jump-Buffering (Tastatur, Touch & Controller). */
  private handleJump(): void {
    const p = this.hero.position;
    // 1. Vom Klettern kraftvoll nach oben/hinten abspringen
    if (this.climbing) {
      this.climbing = false;
      this.climbTarget = null;
      this.climbCooldown = 0.28;
      this.air = true;
      this.vy = JUMP_V * 0.94;
      this.vx -= Math.sin(this.hero.rotation.y) * 2.2;
      this.vz -= Math.cos(this.hero.rotation.y) * 2.2;
      this.peak = p.y;
      sfx('jump');
      this.anim.onJump(p, this.surface);
      return;
    }
    // 2. Gleitschirm im Flug einklappen (Sturzflug / schnelles Landen)
    if (this.gliding) {
      this.gliding = false;
      return;
    }
    // 3. Normaler Sprung (inkl. Coyote-Time nach Kanten!)
    if (!this.air || this.coyoteT > 0) {
      this.executeJump();
      return;
    }
    // 4. In der Luft: Korok-Blatt-Gleitschirm aufspannen!
    const g = this.standHeight(p, this.gy);
    if (!this.inside && p.y > g + 0.78 && this.vy < 3.6) {
      this.gliding = true;
      this.vy = Math.max(this.vy, -1.0);
      this.peak = p.y;
      sfx('glide');
      this.anim.onGlideOpen(p);
      return;
    }
    // 5. Kurz vor Bodenkontakt: Sprung puffern für ultra-direktes Spielgefühl
    this.jumpBufT = 0.14;
  }

  private executeJump(): void {
    const p = this.hero.position;
    this.vy = JUMP_V;
    this.air = true;
    this.coyoteT = 0;
    this.jumpBufT = 0;
    this.peak = p.y;
    sfx(this.surface === 'water' ? 'splash' : 'jump');
    this.anim.onJump(p, this.surface);
  }

  private forward(d: number) {
    const ry = this.hero.rotation.y;
    return { x: this.hero.position.x + Math.sin(ry) * d, z: this.hero.position.z + Math.cos(ry) * d };
  }

  private active(): Obstacle[] {
    const int = this.current();
    const out: Obstacle[] = [];
    if (int) out.push(...int.int.obstacles);
    else out.push(...this.obstacles);
    for (const { obs } of this.builtObs.values()) if ((obs.x > INTERIOR_X / 2) === !!int) out.push(obs);
    return out;
  }

  startPlacing(id: string): boolean {
    if (!this.profile.inventory[id]) return false;
    this.cancelPlacing();
    const ghost = createBuildItem(id);
    ghost.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => { m.transparent = true; m.opacity = 0.65; });
      }
    });
    this.scene.add(ghost);
    this.placing = { id, ry: this.hero.rotation.y + Math.PI, ghost, ok: false };
    return true;
  }

  cancelPlacing(): void {
    if (!this.placing) return;
    this.scene.remove(this.placing.ghost);
    disposeTree(this.placing.ghost);
    this.placing = null;
  }

  get isPlacing(): boolean {
    return !!this.placing;
  }

  private canPlace(id: string, x: number, z: number): boolean {
    const r = BUILD_R[id] ?? 0.6;
    const int = this.current();
    if (int) {
      const b = int.int.bounds;
      if (x - r < b.x0 || x + r > b.x1 || z - r < b.z0 || z + r > b.z1) return false;
      if (Math.hypot(x - int.int.exit.x, z - int.int.exit.z) < 1.6) return false;
    } else {
      if (x > X1 - 2 || x < X0 + 2 || z > Z1 - 2 || z < Z0 + 2) return false;
      if (this.stations.some((s) => Math.hypot(s.x - x, s.z - z) < 2.4 + r)) return false;
      if (this.houses.some((h) => { const d = this.doorPoint(h); return Math.hypot(d.x - x, d.z - z) < 1.8 + r; })) return false;
    }
    return !this.active().some((o) => o.h > 0.25 && Math.hypot(o.x - x, o.z - z) < o.r + r - 0.05);
  }

  private chestNear(range = 1.9): ChestDef | null {
    const p = this.hero.position;
    let best: ChestDef | null = null;
    let bd = range;
    const consider = (c: ChestDef) => {
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < bd) { bd = d; best = c; }
    };
    const int = this.current();
    if (int) consider(int.int.chest);
    else {
      this.chests.forEach(consider);
      for (const b of this.profile.built) if (b.item === 'chest' && b.x < INTERIOR_X / 2) consider({ id: `b${b.uid}`, x: b.x, z: b.z });
    }
    if (int) for (const b of this.profile.built) if (b.item === 'chest' && b.x > INTERIOR_X / 2) consider({ id: `b${b.uid}`, x: b.x, z: b.z });
    return best;
  }

  private korokNear(range = 2.4): string | null {
    if (this.inside) return null;
    const p = this.hero.position;
    let best: string | null = null;
    let bd = range;
    for (const k of this.koroks) {
      const kid = k.userData.kid as string | undefined;
      if (!kid || !k.visible) continue;
      const d = Math.hypot(k.position.x - p.x, k.position.z - p.z);
      if (d < bd) { bd = d; best = kid; }
    }
    return best;
  }

  private builtNear(range = 2.4) {
    const p = this.hero.position;
    let best = null as (typeof this.profile.built)[number] | null;
    let bd = range;
    for (const b of this.profile.built) {
      if ((b.x > INTERIOR_X / 2) !== !!this.inside) continue;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  private woodNear(range = 2.6) {
    const p = this.hero.position;
    let best = null as (typeof this.profile.built)[number] | null;
    let bd = range;
    for (const b of this.profile.built) {
      if (b.item !== 'wood' || b.lit || (b.x > INTERIOR_X / 2) !== !!this.inside) continue;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  private fireNear(range = 2.6) {
    if (this.inside) return null;
    const p = this.hero.position;
    let best = null as (typeof this.profile.built)[number] | null;
    let bd = range;
    for (const b of this.profile.built) {
      if (b.item !== 'wood' || !b.lit || b.x > INTERIOR_X / 2) continue;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  private notice(text: string): void {
    this.onNotice(text);
  }

  private lootText(l: Loot): string {
    const parts = [de.notice.rupees(l.rupees), ...Object.entries(l.items).map(([id, n]) => `${n}× ${itemById(id).emoji}`)];
    return parts.join('  ');
  }

  private applyLoot(l: Loot, into?: Record<string, number>): void {
    earn(this.profile, l.rupees);
    for (const [id, n] of Object.entries(l.items)) addItem(into ?? this.profile.inventory, id, n);
  }

  /** Lässt den Helden einen fröhlichen BotW-Jubeltanz mit Konfetti aufführen! */
  celebrate(): void {
    this.anim.onCelebrate(this.hero.position);
    sfx('celebrate');
  }

  /** Setzt die Tageszeit sanft auf Tag, Goldene Stunde oder Sternennacht (z. B. am Lagerfeuer). */
  setTimeOfDay(mode: 'day' | 'golden' | 'night'): void {
    const base = (this.t * (Math.PI * 2 / 420)) + 0.72;
    const targetPhase = mode === 'day' ? 1.25 : mode === 'golden' ? Math.PI - 0.12 : -Math.PI * 0.5;
    this.dayOffset = targetPhase - base;
  }

  /** Schneidet nahe Büsche mit Schwert oder Axt — Laub fliegt & manchmal ploppt 1 Bonus-Rubin heraus! */
  private cutBushes(range: number): boolean {
    if (this.inside) return false;
    const p = this.hero.position;
    let cutAny = false;
    for (const b of this.bushes) {
      if (b.respawn > 0 || !b.obj.visible) continue;
      if (Math.hypot(b.x - p.x, b.z - p.z) > range) continue;
      cutAny = true;
      b.respawn = 45;
      b.obj.userData.cutHidden = true;
      b.obj.visible = false;
      const by = heightAt(b.x, b.z);
      this.anim.spawnCanopyLeaves(b.x, by - 2.1, b.z, false, 10);
      if (Math.random() < 0.35) {
        earn(this.profile, 1);
        sfx('coin');
        this.anim.spawnSparks(b.x, by + 0.35, b.z, 0xffe46b, 10);
        this.notice(`🌿 +1 Rubin gefunden!`);
        this.onChange();
      }
    }
    return cutAny;
  }

  private action(): void {
    if (this.placing) {
      const p = this.placing;
      if (!p.ok) return this.notice(de.notice.noSpace);
      const spot = p.ghost.position;
      const b = place(this.profile, p.id, spot.x, spot.z, p.ry);
      if (b) {
        sfx('place');
        this.addBuilt(b);
        this.onChange();
      }
      this.cancelPlacing();
      return;
    }
    const chest = this.chestNear();
    if (chest) {
      if (chest.id.startsWith('w-') && !this.profile.found.includes(chest.id)) {
        const l = chestLoot(chest.id);
        this.profile.found.push(chest.id);
        earn(this.profile, l.rupees);
        sfx('chest');
        this.profile.chests[chest.id] = { ...l.items };
        this.notice(de.notice.chestFound(l.rupees));
        this.onChange();
      }
      sfx('chest');
      this.onChest(chest.id);
      return;
    }
    const talk = this.korokNear();
    if (talk) { this.onTalk(talk); return; }
    if (this.fireNear()) { this.onFire(); return; }
    const tool = this.profile.tool;
    if (!tool) return this.notice(de.notice.noTool);
    if (this.climbing || this.gliding) return;
    const animKind = tool === 'sword' || tool === 'axe' || tool === 'bow' ? tool : 'shovel';
    const { comboStep } = this.anim.startAction(animKind, this.hero.position, this.hero.rotation.y);
    if (tool === 'sword') {
      sfx(comboStep === 2 ? 'spin' : 'swing');
      // Kleiner kraftvoller Ausfallschritt nach vorn beim Schwertschlag
      const lunge = comboStep === 2 ? 3.2 : 2.2;
      this.vx += Math.sin(this.hero.rotation.y) * lunge;
      this.vz += Math.cos(this.hero.rotation.y) * lunge;
      this.hitEnemies(comboStep);
      this.cutBushes(comboStep === 2 ? 3.4 : 2.6);
    } else if (tool === 'axe') {
      sfx('swing');
      this.chop();
    } else if (tool === 'bow') {
      this.shootBow();
    } else {
      this.dig();
    }
  }

  /** True, wenn der Held draußen den Bogen bereit hält (Über-die-Schulter-Fadenkreuz-Modus). */
  private isBowAiming(): boolean {
    return !this.inside && this.profile?.tool === 'bow' && !this.climbing && !this.gliding;
  }

  /**
   * Berechnet den exakten 3D-Zielpunkt in der Mitte des Fadenkreuzes (Kamera-Mittelstrahl).
   * Prüft nur Ziele VOR dem Helden (keine Parallaxe-Fehler im Nahbereich!):
   * 1. Ziel-Ballons & Schleime im Fadenkreuz (entfernungsabhängige Winkel-Toleranz)
   * 2. Nächster Treffer auf Hindernissen (Bäume, Felsen, Häuser, Türme) oder Gelände
   */
  private computeBowAim(): { point: THREE.Vector3; locked: boolean } {
    this.camera.updateMatrixWorld();
    const ro = this.camera.position;
    const rd = this.camera.getWorldDirection(this.aimRayDir);
    const hp = this.hero.position;
    // Abstand des Helden entlang des Kamerastrahls -> niemals Ziele HINTER dem Helden erfassen!
    const heroProj = (hp.x - ro.x) * rd.x + (hp.y + 1.15 - ro.y) * rd.y + (hp.z - ro.z) * rd.z;
    const minProj = Math.max(1.2, heroProj + 0.45);

    let bestDist = Infinity;
    let locked = false;
    const out = this.aimTargetPos;

    // 1. Ziel-Ballons & Schleime prüfen, die im/nahe am Fadenkreuz liegen
    const checkTarget = (tx: number, ty: number, tz: number, extraTol: number) => {
      const dx = tx - ro.x, dy = ty - ro.y, dz = tz - ro.z;
      const proj = dx * rd.x + dy * rd.y + dz * rd.z;
      if (proj < minProj || proj > 52) return;
      const px = dx - rd.x * proj;
      const py = dy - rd.y * proj;
      const pz = dz - rd.z * proj;
      const perp = Math.hypot(px, py, pz);
      // Winkelgetreue Toleranz: im Nahbereich eng & präzise, in der Ferne fair passend zum Fadenkreuz-Ring
      const distFromHero = Math.max(0.5, proj - heroProj);
      const tol = Math.min(1.5, Math.max(0.68, extraTol + distFromHero * 0.032));
      if (perp > tol) return;
      const score = perp / tol;
      if (score < bestDist) {
        bestDist = score;
        out.set(tx, ty, tz);
        locked = true;
      }
    };
    for (const tg of this.targets) {
      if (tg.respawn <= 0 && tg.obj.visible) checkTarget(tg.x, tg.obj.position.y, tg.z, 0.62);
    }
    for (const e of this.enemies) {
      if (e.dead <= 0 && e.hp > 0) checkTarget(e.x, heightAt(e.x, e.z) + 0.60, e.z, 0.58);
    }
    if (locked) return { point: out, locked: true };

    // 2. Kein Ballon/Schleim erfasst -> nächster Schnittpunkt mit nahen Hindernissen (Bäume/Felsen/Häuser) oder Gelände!
    let bestD = 44;
    for (const o of this.obstacles) {
      if (o.obj && !o.obj.visible) continue;
      const base = heightAt(o.x, o.z);
      const midY = base + Math.min(o.h, 4.5) * 0.5;
      const dx = o.x - ro.x, dy = midY - ro.y, dz = o.z - ro.z;
      const proj = dx * rd.x + dy * rd.y + dz * rd.z;
      if (proj < minProj || proj >= bestD) continue;
      const rx = ro.x + rd.x * proj;
      const ry = ro.y + rd.y * proj;
      const rz = ro.z + rd.z * proj;
      const hRad = o.kind === 'tree' ? o.r * 1.6 : o.r;
      if (ry >= base - 0.1 && ry <= base + Math.min(o.h, 5.5) && Math.hypot(rx - o.x, rz - o.z) <= hRad) {
        bestD = Math.max(minProj, proj - hRad * 0.5);
      }
    }
    for (let d = minProj; d <= bestD; d += d < heroProj + 10 ? 0.45 : 0.85) {
      const x = ro.x + rd.x * d;
      const y = ro.y + rd.y * d;
      const z = ro.z + rd.z * d;
      if (y <= heightAt(x, z) + 0.08) {
        bestD = d;
        break;
      }
    }
    out.set(ro.x + rd.x * bestD, ro.y + rd.y * bestD, ro.z + rd.z * bestD);
    return { point: out, locked: false };
  }

  /** Verschießt einen leuchtenden Pfeil ballistisch exakt dorthin, wo das Fadenkreuz hinzeigt (nah & fern!). */
  private shootBow(): void {
    if (this.inside) return;
    sfx('bow');
    const p = this.hero.position;
    const { point } = this.computeBowAim();

    // Helden sofort in Schussrichtung drehen
    const toTargetX = point.x - p.x;
    const toTargetZ = point.z - p.z;
    if (Math.hypot(toTargetX, toTargetZ) > 0.05) {
      this.hero.rotation.y = Math.atan2(toTargetX, toTargetZ);
    }

    const fx = Math.sin(this.hero.rotation.y);
    const fz = Math.cos(this.hero.rotation.y);
    const sx = p.x + fx * 0.42;
    const sy = p.y + 1.16;
    const sz = p.z + fz * 0.42;

    const dx = point.x - sx;
    const dy = point.y - sy;
    const dz = point.z - sz;
    const dist = Math.max(0.45, Math.hypot(dx, dy, dz));
    const spd = 30;
    const g = 6.5;
    // Mathematisch exakte Parabel: nach genau flightT landet der Pfeil millimetergenau auf (point.x, point.y, point.z)!
    const flightT = dist / spd;
    const vx = dx / flightT;
    const vz = dz / flightT;
    const vy = (dy + 0.5 * g * flightT * flightT) / flightT;

    const arrow = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 0.85, 6),
      new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.7 }),
    );
    shaft.rotation.x = Math.PI / 2;
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.055, 0.16, 6),
      new THREE.MeshBasicMaterial({ color: 0x8cf4ff }),
    );
    tip.rotation.x = Math.PI / 2;
    tip.position.z = 0.48;
    const fletch = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.02, 0.18),
      new THREE.MeshBasicMaterial({ color: 0xffe46b }),
    );
    fletch.position.z = -0.36;
    arrow.add(shaft, tip, fletch);
    arrow.position.set(sx, sy, sz);
    arrow.lookAt(sx + vx, sy + vy, sz + vz);
    this.worldGroup.add(arrow);
    this.arrows.push({ obj: arrow, x: sx, y: sy, z: sz, vx, vy, vz, t: 0 });
  }

  private hitEnemies(comboStep = 0): void {
    const p = this.hero.position;
    const f = this.forward(1);
    const fx = f.x - p.x, fz = f.z - p.z;
    const isSpin = comboStep === 2;
    const range = isSpin ? 3.3 : 2.55;
    const dmg = isSpin ? 2 : 1;
    let hitAny = false;

    for (const e of this.enemies) {
      if (e.dead > 0 || e.hp <= 0) continue;
      const dx = e.x - p.x, dz = e.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > range) continue;
      if (!isSpin && (dx * fx + dz * fz) / (d || 1) < -0.22) continue;

      hitAny = true;
      e.hp -= dmg;
      e.flashT = 0.16;
      e.telegraph = 0;
      e.lungeT = 0;
      sfx('hit');
      const ey = heightAt(e.x, e.z);
      this.anim.spawnSparks(e.x, ey, e.z, isSpin ? 0xffe46b : 0xffffff, isSpin ? 14 : 9);
      this.anim.spawnGelBurst(e.x, ey, e.z, SLIME_COLORS[e.op], e.hp <= 0 ? 18 : 7);

      const kb = isSpin ? 10.5 : 6.8;
      e.kx = (dx / (d || 1)) * kb;
      e.kz = (dz / (d || 1)) * kb;

      if (e.hp <= 0) {
        e.dead = 25;
        e.obj.visible = false;
        earn(this.profile, 2);
        sfx('slime');
        setTimeout(() => sfx('coin'), 200);
        this.notice(de.notice.slimeDown(2));
        this.onChange();
      }
    }

    if (hitAny) {
      this.hitStopT = isSpin ? 0.058 : 0.044;
      this.addShake(isSpin ? 0.22 : 0.12);
    } else if (isSpin) {
      this.addShake(0.08);
    }
  }

  private chop(): void {
    // Abgelegtes Holz mit der Axt schlagen → Funken entzünden ein Lagerfeuer!
    const wood = this.woodNear();
    if (wood) {
      if (this.inside) return this.notice(de.notice.noFireInside);
      wood.lit = true;
      this.removeBuilt(wood.uid, wood.item);
      this.addBuilt(wood);
      this.anim.spawnSparks(wood.x, heightAt(wood.x, wood.z), wood.z, 0xff7722, 18);
      sfx('ignite');
      this.addShake(0.10);
      this.notice(de.notice.fireLit);
      this.onChange();
      return;
    }
    const p = this.hero.position;
    let best: Obstacle | null = null;
    let bd = 2.65;
    for (const o of this.obstacles) {
      if ((o.kind !== 'tree' && o.kind !== 'cactus') || (!o.obj && !o.inst)) continue;
      const d = Math.hypot(o.x - p.x, o.z - p.z) - o.r;
      if (d < bd) { bd = d; best = o; }
    }
    if (!best || (!best.obj && !best.inst)) {
      if (this.cutBushes(2.6)) { sfx('chop'); return; }
      return this.notice(de.notice.noTree);
    }

    // Richtung vom Helden weg (für realistisches Wackeln & Umfallen!)
    const dx = best.x - p.x, dz = best.z - p.z;
    const len = Math.hypot(dx, dz) || 1;
    const dirX = dx / len, dirZ = dz / len;
    const by = heightAt(best.x, best.z);
    const isCactus = best.kind === 'cactus';

    best.hp = (best.hp ?? (isCactus ? 2 : 3)) - 1;
    best.shakeT = 0.44;
    best.shakeDx = dirX;
    best.shakeDz = dirZ;

    sfx('chop');
    this.hitStopT = 0.042;
    this.addShake(best.hp <= 0 ? 0.18 : 0.10);
    this.anim.spawnWoodChips(best.x, by, best.z, isCactus, best.hp <= 0 ? 16 : 10);
    if (!isCactus) {
      this.anim.spawnCanopyLeaves(best.x, by, best.z, biomeAt(best.x, best.z) === 'sub', best.hp <= 0 ? 15 : 9);
    }

    // Noch nicht gefällt → Baum bebt & verliert Blätter (echtes 3-Schlag-BotW-Gefühl!)
    if (best.hp > 0) return;

    // Finaler Schlag → Baum fällt direkt vom Helden weg & hinterlässt einen echten Baumstumpf!
    best.hp = best.maxHp ?? (isCactus ? 2 : 3);
    best.shakeT = 0;
    this.obstacles.splice(this.obstacles.indexOf(best), 1);

    const treeScale = best.inst ? best.inst.scale : best.obj!.scale.x;
    const treeRotY = best.inst ? best.inst.rotY : best.obj!.rotation.y;
    let fallObj: THREE.Object3D;
    if (best.inst) {
      // GPU-Instanz sofort ausblenden & genau 1 temporären Klon zum Umfallen spawnen!
      this.instancer.setInstanceTransform(best.inst, 0);
      fallObj = cloneSimpleModel(best.inst.key, 1.0) ?? new THREE.Group();
      fallObj.position.set(best.x, by, best.z);
      fallObj.scale.setScalar(treeScale);
      fallObj.rotation.y = treeRotY;
      this.worldGroup.add(fallObj);
    } else {
      this.decor = this.decor.filter((d) => d.obj !== best!.obj);
      fallObj = best.obj!;
    }

    let stump: THREE.Object3D | undefined;
    if (!isCactus) {
      stump = createTreeStump();
      stump.position.set(best.x, by - 0.02, best.z);
      stump.scale.setScalar(Math.max(0.75, treeScale * 0.92));
      stump.rotation.y = treeRotY;
      this.worldGroup.add(stump);
    }

    const regrow: Regrow = {
      obj: best.inst ? undefined : best.obj,
      inst: best.inst,
      o: best,
      x: best.x,
      z: best.z,
      scale: treeScale,
      baseRotY: treeRotY,
      stump,
      t: 90,
      grow: 0,
    };
    // Kippachse = Up × Fallrichtung (damit der Stamm genau in (dirX, dirZ) kippt!)
    const fallAxis = new THREE.Vector3(dirZ, 0, -dirX).normalize();
    this.falling.push({
      obj: fallObj,
      t: 0,
      dur: 0.78,
      fallAxis,
      dirX,
      dirZ,
      prevAng: 0,
      impacted: false,
      regrow,
    });

    // Zwei physikalisch hüpfende Holzscheite spawnen (bei Bäumen)
    if (!isCactus) {
      for (let i = 0; i < 2; i++) {
        const log = createWoodLog();
        const side = i === 0 ? 1 : -1;
        const sx = best.x + dirX * 0.55 - dirZ * side * 0.35;
        const sz = best.z + dirZ * 0.55 + dirX * side * 0.35;
        const sy = by + 0.8 + i * 0.25;
        log.position.set(sx, sy, sz);
        log.rotation.y = Math.atan2(dirX, dirZ) + side * 0.6;
        this.worldGroup.add(log);
        this.logs.push({
          obj: log,
          x: sx, y: sy, z: sz,
          vx: dirX * (1.8 + i * 0.6) - dirZ * side * 1.4,
          vy: 4.2 + i * 0.9,
          vz: dirZ * (1.8 + i * 0.6) + dirX * side * 1.4,
          spinX: (i === 0 ? 1 : -1) * 5.2,
          spinZ: side * 4.4,
          t: 0,
          bounces: 0,
        });
      }
    }

    setTimeout(() => sfx('treefall'), 120);
    addItem(this.profile.inventory, 'wood', 2);
    this.notice(de.notice.wood(2));
    this.onChange();
  }

  private dig(): void {
    if (this.inside) return this.notice(de.notice.noDigInside);
    const p = this.hero.position;
    sfx('dig');
    const spot = this.spots.find((s) => !this.profile.found.includes(s.id) && Math.hypot(s.x - p.x, s.z - p.z) < 2.2);
    if (spot) {
      const l = treasureLoot(spot.id);
      this.applyLoot(l);
      setTimeout(() => sfx('treasure'), 250);
      this.profile.found.push(spot.id);
      spot.obj.visible = false;
      this.dropHole(spot.x, spot.z);
      this.anim.spawnDirt(spot.x, heightAt(spot.x, spot.z), spot.z);
      this.anim.spawnSparks(spot.x, heightAt(spot.x, spot.z) + 0.3, spot.z, 0xffe066, 14);
      this.notice(de.notice.found(this.lootText(l)));
      this.onChange();
      return;
    }
    const f = this.forward(1.3);
    const near = this.holes.find((h) => Math.hypot(h.position.x - f.x, h.position.z - f.z) < 1.0);
    if (near) {
      this.anim.spawnDirt(near.position.x, near.position.y, near.position.z);
      this.holeGroup.remove(near);
      disposeTree(near);
      this.holes.splice(this.holes.indexOf(near), 1);
      return;
    }
    if (this.active().some((o) => o.h > 0.25 && Math.hypot(o.x - f.x, o.z - f.z) < o.r + 0.4)) return this.notice(de.notice.noSpace);
    this.dropHole(f.x, f.z);
    this.anim.spawnDirt(f.x, heightAt(f.x, f.z), f.z);
  }

  private dropHole(x: number, z: number): void {
    const h = createHole();
    h.position.set(x, heightAt(x, z) + 0.02, z);
    this.holeGroup.add(h);
    this.holes.push(h);
    if (this.holes.length > 30) {
      const old = this.holes.shift()!;
      this.holeGroup.remove(old);
      disposeTree(old);
    }
  }

  private pickupCmd(): void {
    if (this.placing) return this.cancelPlacing();
    const b = this.builtNear();
    if (!b) return;
    if (b.item === 'chest' && bagSize(this.profile.chests[`b${b.uid}`] ?? {}) > 0) return this.notice(de.notice.notEmpty);
    if (b.item === 'house') {
      const info = this.houseInfo(`b${b.uid}`);
      const busy = this.profile.built.some((o) => Math.abs(o.x - info.ox) < 6) || bagSize(this.profile.chests[`hk-b${b.uid}`] ?? {}) > 0;
      if (busy) return this.notice(de.notice.houseNotEmpty);
    }
    delete this.profile.chests[`b${b.uid}`];
    const wasLit = !!b.lit;
    const done = pickUp(this.profile, b.uid);
    if (done) {
      sfx('pickup');
      this.removeBuilt(done.uid, done.item);
      this.notice(wasLit ? de.notice.fireOut : de.notice.pickedUp(itemById(done.item).emoji));
      this.onChange();
    }
  }

  // ---------------------------------------------------------------- Frame

  frame(): void {
    const rawDt = Math.min(this.clock.getDelta(), 0.05);
    let dt = rawDt;
    if (this.hitStopT > 0) {
      this.hitStopT = Math.max(0, this.hitStopT - rawDt);
      dt = rawDt * 0.08;
    }
    this.t += dt;
    this.frameNo++;
    const hero = this.hero;
    const p = hero.position;
    let moving = false;
    let speedRatio = 1;
    const int = this.current();

    this.climbCooldown = Math.max(0, this.climbCooldown - rawDt);
    this.climbSfxCd = Math.max(0, this.climbSfxCd - rawDt);
    this.jumpBufT = Math.max(0, this.jumpBufT - rawDt);
    this.coyoteT = Math.max(0, this.coyoteT - rawDt);

    if (!this.paused && this.profile) {
      const { x, y, run } = this.input;
      if (!this.inside) {
        if (this.isBowAiming()) {
          // Im Bogen-Modus bewegt der rechte Stick (oder Touch-Wischen rechts) das Fadenkreuz direkt in alle Richtungen!
          this.camYaw -= this.input.lookX * rawDt * 2.05;
          this.aimPitch = Math.min(0.68, Math.max(-0.48, this.aimPitch - this.input.lookY * rawDt * 1.45));
        } else {
          this.camYaw -= this.input.lookX * rawDt * 2.4;
          this.camElev = Math.min(1.25, Math.max(0.06, this.camElev + this.input.lookY * rawDt * 1.6));
          this.aimPitch += (0.08 - this.aimPitch) * Math.min(1, rawDt * 4);
        }
      }
      const mx = x;
      const len = Math.hypot(mx, y);
      const yaw = this.inside ? 0 : this.camYaw;
      const sy = Math.sin(yaw), cy = Math.cos(yaw), nx = mx / Math.max(len, 1), ny = y / Math.max(len, 1);
      const ux = len > 0.05 ? nx * cy - ny * sy : 0;
      const uz = len > 0.05 ? -nx * sy - ny * cy : 0;

      // Aktuellen Untergrund bestimmen (Wasser / Schnee / Sand / Stein / Gras)
      this.surface = this.surfaceAt(p.x, p.z, p.y);
      this.climbSpeed = 0;
      this.skidding = false;

      if (this.climbing && !this.inside) {
        // ---- BotW KLETTER-MODUS (Steilhang oder Aussichtsturm) ----
        this.vx = 0;
        this.vz = 0;
        this.vy = 0;
        this.air = false;
        this.gliding = false;
        if (this.climbTarget) {
          const o = this.climbTarget;
          const base = heightAt(o.x, o.z);
          const hasLadder = o.ladderX !== undefined && o.ladderZ !== undefined;
          // Bei Aussichtstürmen sauber genau an der Leiter ausrichten (nur hoch & runter, nicht rundherum klettern!)
          const dirX = hasLadder ? -o.ladderX! : (o.x - p.x) / (Math.hypot(o.x - p.x, o.z - p.z) || 1);
          const dirZ = hasLadder ? -o.ladderZ! : (o.z - p.z) / (Math.hypot(o.x - p.x, o.z - p.z) || 1);
          const wantYaw = Math.atan2(dirX, dirZ);
          let dyaw = wantYaw - hero.rotation.y;
          dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
          hero.rotation.y += dyaw * Math.min(1, dt * 14);
          if (hasLadder) {
            const lx = o.x + o.ladderX! * (o.r + HERO_R * 0.72);
            const lz = o.z + o.ladderZ! * (o.r + HERO_R * 0.72);
            p.x += (lx - p.x) * Math.min(1, dt * 14);
            p.z += (lz - p.z) * Math.min(1, dt * 14);
          }
          // Vorwärts = hochklettern, rückwärts = abklettern / loslassen
          const fwd = ux * dirX + uz * dirZ;
          const side = hasLadder ? 0 : ux * (-dirZ) + uz * dirX;
          if (Math.abs(fwd) > 0.1 || Math.abs(side) > 0.1) {
            this.climbSpeed = Math.hypot(fwd, side);
            p.y += fwd * 3.4 * dt;
            if (!hasLadder && Math.abs(side) > 0.1) {
              const ang = Math.atan2(p.z - o.z, p.x - o.x) - (side * 2.2 * dt) / (o.r + HERO_R);
              p.x = o.x + Math.cos(ang) * (o.r + HERO_R + 0.02);
              p.z = o.z + Math.sin(ang) * (o.r + HERO_R + 0.02);
            }
            if (this.climbSfxCd <= 0) { sfx('climb'); this.climbSfxCd = 0.28; }
          }
          // Oben angekommen → automatisch elegant hochziehen (Mantle auf die Plattform!)
          if (p.y >= base + o.h - 0.18) {
            this.climbing = false;
            this.climbTarget = null;
            this.climbCooldown = 0.35;
            p.y = base + o.h + 0.05;
            p.x += dirX * 0.72;
            p.z += dirZ * 0.72;
            this.peak = p.y;
            sfx('jump');
            this.anim.onMantle(p);
          } else if (p.y <= base + 0.05 && fwd < -0.2) {
            this.climbing = false;
            this.climbTarget = null;
            this.climbCooldown = 0.3;
          }
        } else {
          // Steile Geländeklippe erklimmen
          const fx = Math.sin(hero.rotation.y), fz = Math.cos(hero.rotation.y);
          const fwd = ux * fx + uz * fz;
          const side = ux * (-fz) + uz * fx;
          if (fwd < -0.35) {
            // Nach unten/hinten drücken → loslassen
            this.climbing = false;
            this.climbCooldown = 0.25;
            this.air = true;
            this.vy = 0;
          } else if (len > 0.1) {
            this.climbSpeed = Math.min(1, len);
            p.y += Math.max(0.2, fwd) * 3.1 * dt;
            p.x += (fx * Math.max(0, fwd) * 0.95 - fz * side * 1.4) * dt;
            p.z += (fz * Math.max(0, fwd) * 0.95 + fx * side * 1.4) * dt;
            const gNow = heightAt(p.x, p.z);
            if (p.y < gNow) p.y = gNow;
            if (this.climbSfxCd <= 0) { sfx('climb'); this.climbSfxCd = 0.28; }
            // Klippenkante erreicht → Mantle-Schwung nach oben!
            const aheadH = heightAt(p.x + fx * 0.55, p.z + fz * 0.55);
            if (aheadH - p.y <= 0.28) {
              this.climbing = false;
              this.climbCooldown = 0.35;
              this.air = true;
              this.vy = 3.2;
              this.vx = fx * 3.4;
              this.vz = fz * 3.4;
              this.peak = p.y;
              sfx('jump');
              this.anim.onMantle(p);
            }
          }
        }
      } else {
        // ---- REALISTISCHE BEWEGUNG MIT TRÄGHEIT, WATEN & GLEITSCHIRM ----
        const up = this.inside ? 0 : Math.max(0, (heightAt(p.x + ux * 0.35, p.z + uz * 0.35) - this.gy) / 0.35);
        const slope = this.gliding ? 1 : Math.max(0.48, 1 - 0.45 * up);
        const wadeMul = !this.air && this.surface === 'water' ? 0.72 : 1.0;
        const maxSpd = this.gliding ? 8.0 : (run ? RUN : WALK) * Math.min(len, 1) * slope * wadeMul;
        const wantVx = len > 0.05 ? ux * maxSpd : 0;
        const wantVz = len > 0.05 ? uz * maxSpd : 0;

        // Brems-/Schlidder-Erkennung bei plötzlicher Kehrtwende im Lauf
        const curSpd = Math.hypot(this.vx, this.vz);
        if (!this.air && len > 0.4 && curSpd > 4.2 && (this.vx * ux + this.vz * uz) / curSpd < -0.35) {
          this.skidding = true;
        }

        const accel = this.gliding ? 4.5 : this.air ? 6.2 : len > 0.05 ? 14.5 : 13.5;
        const blendV = Math.min(1, dt * accel);
        this.vx += (wantVx - this.vx) * blendV;
        this.vz += (wantVz - this.vz) * blendV;
        if (len <= 0.05 && Math.hypot(this.vx, this.vz) < 0.08) {
          this.vx = 0;
          this.vz = 0;
        }

        const kx = this.knock.x, kz = this.knock.z;
        const mvx = (this.vx + kx) * dt;
        const mvz = (this.vz + kz) * dt;
        if (Math.hypot(mvx, mvz) > 1e-5) {
          const blockedCliff = !this.tryMove(p, mvx, mvz);
          // Automatisch an steile Felswände anklammern, wenn der Spieler aktiv dagegen läuft!
          if (blockedCliff && !this.inside && !this.gliding && this.climbCooldown <= 0 && len > 0.32) {
            this.climbing = true;
            this.climbTarget = null;
            this.air = false;
            this.vy = 0;
            const want = Math.atan2(ux, uz);
            hero.rotation.y = want;
            sfx('climb');
          }
          this.knock.x *= 0.88;
          this.knock.z *= 0.88;
          if (Math.abs(this.knock.x) < 0.1) this.knock.x = 0;
          if (Math.abs(this.knock.z) < 0.1) this.knock.z = 0;
          const hitClimb = this.collide(p, ux, uz, len > 0.32, HERO_R);
          if (hitClimb && !this.inside && !this.gliding && this.climbCooldown <= 0) {
            this.climbing = true;
            this.climbTarget = hitClimb;
            this.air = false;
            this.vy = 0;
            sfx('climb');
          }
        } else {
          // Auch im Stand / nach Landung sanft aus Felsen oder Hauswänden herausschieben
          this.collide(p, 0, 0, false, HERO_R);
        }

        const actualSpd = Math.hypot(this.vx, this.vz);
        this.accelForward = rawDt > 1e-4 ? (actualSpd - this.prevSpeed) / rawDt : 0;
        this.prevSpeed = actualSpd;
        if (actualSpd > 0.28) {
          moving = true;
          speedRatio = Math.min(1.25, actualSpd / (run ? RUN : WALK));
        }
        if (len > 0.05) {
          const want = Math.atan2(ux, uz);
          let d = want - hero.rotation.y;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          const turnK = this.gliding ? 4.8 : 15.5;
          hero.rotation.y += d * Math.min(1, dt * turnK);
        }
      }

      // Drehgeschwindigkeit (für Banking & Schweif-Trägheit) + Hangneigung berechnen
      let yawDelta = hero.rotation.y - this.prevHeroYaw;
      yawDelta = Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta));
      this.turnRate = rawDt > 1e-4 ? yawDelta / rawDt : 0;
      this.prevHeroYaw = hero.rotation.y;

      if (!this.inside && !this.air && !this.climbing) {
        const fx = Math.sin(hero.rotation.y) * 0.45, fz = Math.cos(hero.rotation.y) * 0.45;
        const hF = this.surfaceHeightAt(p.x + fx, p.z + fz);
        const hB = this.surfaceHeightAt(p.x - fx, p.z - fz);
        this.slopePitch = Math.atan2(hF - hB, 0.9);
      } else {
        this.slopePitch = 0;
      }

      if (int) {
        const b = int.int.bounds;
        p.x = Math.min(b.x1, Math.max(b.x0, p.x));
        p.z = Math.min(b.z1, Math.max(b.z0, p.z));
      } else {
        p.x = Math.min(X1 - 0.6, Math.max(X0 + 0.6, p.x));
        p.z = Math.min(Z1 - 0.6, Math.max(Z0 + 0.6, p.z));
      }

      // Sprung, Gleitschirm, Fallen und Bodenfolgen (übersprungen während Klettern)
      this.gy = this.surfaceHeightAt(p.x, p.z);
      if (!this.climbing) {
        const g = this.standHeight(p, this.gy);
        if (this.vy > 0 || p.y > g + 0.3 || (this.air && p.y > g)) {
          if (!this.air) this.coyoteT = 0.14;
          this.air = true;
          if (this.gliding) {
            // Sanftes BotW-Gleiten mit langsamem Sinken!
            this.vy = Math.max(this.vy - GRAVITY * 0.22 * dt, -2.35);
            this.peak = p.y; // Mit Gleitschirm nie Fall-Stolpern!
          } else {
            this.peak = Math.max(this.peak, p.y);
            this.vy -= GRAVITY * dt;
          }
          p.y += this.vy * dt;
          if (p.y <= g && this.vy <= 0) {
            const drop = this.gliding ? 0.4 : this.peak - g;
            const landSurf = this.surfaceAt(p.x, p.z, g);
            p.y = g;
            this.vy = 0;
            this.air = false;
            this.gliding = false;
            this.coyoteT = 0.14;
            this.anim.onLand(p, drop, landSurf);
            if (drop > 3.2) {
              this.addShake(0.24);
              this.onNotice(de.notice.fell);
            } else if (drop > 1.3) {
              this.addShake(0.10);
            }
            if (landSurf === 'water') sfx('splash');
            else if (drop > 0.5) sfx(drop > 2.6 ? 'thud' : 'land');
            this.peak = g;
            if (this.jumpBufT > 0) this.executeJump();
          }
        } else {
          p.y = g;
          this.peak = g;
          this.air = false;
          this.gliding = false;
          this.coyoteT = 0.14;
          if (this.jumpBufT > 0) this.executeJump();
        }
      }
      this.revealMap(dt);

      this.updateZones();
      this.updateEnemies(dt);
      this.updatePlacing();
    }

    this.animate(dt, moving, speedRatio);
    this.updateEnvironment(rawDt);
    this.updateContext();
    this.post.render(rawDt);
  }

  /** Geländehöhe inkl. begehbarer Holzbrücken. */
  private surfaceHeightAt(x: number, z: number): number {
    let h = heightAt(x, z);
    if (this.inside) return h;
    for (const b of this.bridges) {
      const dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx) > 4.6 || Math.abs(dz) > 4.6) continue;
      const ca = Math.cos(b.rot), sa = Math.sin(b.rot);
      const lx = dx * ca - dz * sa;
      const lz = dx * sa + dz * ca;
      if (Math.abs(lx) <= b.halfSpan + 0.3 && Math.abs(lz) <= b.halfWidth) {
        const u = Math.min(1, Math.abs(lx) / b.halfSpan);
        const bh = b.baseY + (1 - u * u) * 0.62 + 0.19;
        if (bh > h) h = bh;
      }
    }
    return h;
  }

  /** Erkennt den aktuellen Boden-Typ unter dem Helden für passende Schritt-Effekte. */
  private surfaceAt(x: number, z: number, y: number): SurfaceKind {
    if (this.inside) return 'stone';
    const wy = waterSurfaceAt(x, z);
    if (wy !== null && y <= wy + 0.12) return 'water';
    if (Math.hypot(x, z) < 7.8) return 'stone';
    const b = biomeAt(x, z);
    if (b === 'sub') return 'snow';
    if (b === 'mul') return 'sand';
    return 'grass';
  }

  /** Bewegt den Helden; gibt false zurück, wenn eine steile kletterbare Klippe blockiert. */
  private tryMove(p: THREE.Vector3, vx: number, vz: number): boolean {
    const L = Math.hypot(vx, vz);
    if (L < 1e-6) return true;
    if (this.inside) { p.x += vx; p.z += vz; return true; }
    const dx = (vx / L) * 0.34, dz = (vz / L) * 0.34;
    const ok = (nx: number, nz: number) => this.surfaceHeightAt(nx + dx, nz + dz) - p.y <= 0.36;
    if (ok(p.x + vx, p.z + vz)) { p.x += vx; p.z += vz; return true; }
    if (Math.abs(vx) > 1e-6 && ok(p.x + vx, p.z)) { p.x += vx; return false; }
    if (Math.abs(vz) > 1e-6 && ok(p.x, p.z + vz)) { p.z += vz; return false; }
    return false;
  }

  /** Deckt Kartenfelder um den Helden auf. */
  /** Sofort sichtbar, ohne auf das Speichern zu warten. */
  seen(x: number, z: number): boolean {
    return this.expl[cellOf(x, z)] === 1;
  }

  private revealMap(dt: number): void {
    if (this.inside || !this.profile) return;
    const p = this.hero.position;
    if (this.frameNo % 3 === 0) {
      const R = 14;
      for (let dz = -R; dz <= R; dz += 4) {
        for (let dx = -R; dx <= R; dx += 4) {
          if (dx * dx + dz * dz > R * R) continue;
          const i = cellOf(p.x + dx, p.z + dz);
          if (!this.expl[i]) { this.expl[i] = 1; this.explDirty = 1.5; }
        }
      }
    }
    if (this.explDirty > 0) {
      this.explDirty -= dt;
      if (this.explDirty <= 0) {
        this.profile.explored = Array.from(this.expl, (v) => (v ? '1' : '0')).join('');
        this.onChange();
      }
    }
  }

  /** Saubere Mehrpass-Kollision ohne künstliches Reichweiten-Limit (verhindert Clipping in Felsen, Häuser & Berge!). */
  private collide(p: THREE.Vector3, pushX = 0, pushZ = 0, pushing = false, entityR = HERO_R): Obstacle | null {
    const list = this.active();
    let climbHit: Obstacle | null = null;
    for (let pass = 0; pass < 4; pass++) {
      for (const o of list) {
        const base = this.inside ? 0 : heightAt(o.x, o.z);
        if (p.y - base > o.h - 0.14) continue;
        const dx = p.x - o.x, dz = p.z - o.z;
        const min = o.r + entityR;
        if (Math.abs(dx) > min || Math.abs(dz) > min) continue;
        const d = Math.hypot(dx, dz);
        if (d < min) {
          if (o.climbable && pushing && d > 1e-4) {
            const toward = (-dx / d) * pushX + (-dz / d) * pushZ;
            // Bei Aussichtstürmen mit Leiter darf NUR auf der Leiter-Seite (ca. ±38° Kegel) hochgeklettert werden!
            const onLadder = o.ladderX === undefined || ((dx / d) * o.ladderX + (dz / d) * o.ladderZ! > 0.78);
            if (onLadder && toward > 0.35 && p.y < base + o.h - 0.25) climbHit = o;
          }
          if (d > 1e-4) { p.x = o.x + (dx / d) * min; p.z = o.z + (dz / d) * min; }
          else p.x = o.x + min;
        }
      }
    }
    return climbHit;
  }

  /** Niedrige Hindernisse & kletterbare Aussichtstürme: Boden = Oberkante / Plattform. */
  private standHeight(p: THREE.Vector3, ground: number): number {
    let top = ground;
    for (const o of this.active()) {
      const canStand = o.climbable || (o.h <= 1.6 && o.kind !== 'tree' && o.kind !== 'cactus');
      if (!canStand) continue;
      if (Math.abs(p.x - o.x) > o.r + HERO_R || Math.abs(p.z - o.z) > o.r + HERO_R) continue;
      if (Math.hypot(p.x - o.x, p.z - o.z) > o.r + HERO_R + 0.08) continue;
      const base = this.inside ? 0 : heightAt(o.x, o.z);
      const t = base + o.h;
      if (p.y >= t - 0.45 && t > top) top = t;
    }
    return top;
  }

  /** Berechnet sanften Kopf-Look-At-Winkel zu nahen Koroks, Truhen oder Schleimen. */
  private computeLookAt(): { yaw: number; pitch: number } {
    if (this.inside || this.climbing || this.gliding) return { yaw: 0, pitch: 0 };
    const p = this.hero.position;
    let bestD = 8.5;
    let tx = 0, ty = 0, tz = 0;
    let found = false;

    const consider = (x: number, y: number, z: number, weight = 1) => {
      const d = Math.hypot(x - p.x, z - p.z) * weight;
      if (d < bestD && d > 0.4) {
        const ang = Math.atan2(x - p.x, z - p.z);
        let rel = ang - this.hero.rotation.y;
        rel = Math.atan2(Math.sin(rel), Math.cos(rel));
        if (Math.abs(rel) < 1.15) {
          bestD = d;
          tx = x; ty = y; tz = z;
          found = true;
        }
      }
    };
    for (const e of this.enemies) if (e.dead <= 0 && e.hp > 0) consider(e.x, heightAt(e.x, e.z) + 0.6, e.z, 0.78);
    for (const k of this.koroks) if (k.visible) consider(k.position.x, k.position.y + 0.85, k.position.z, 0.9);
    for (const c of this.chests) consider(c.x, heightAt(c.x, c.z) + 0.55, c.z, 1.0);
    if (!found) return { yaw: 0, pitch: 0 };

    const ang = Math.atan2(tx - p.x, tz - p.z);
    let relYaw = ang - this.hero.rotation.y;
    relYaw = Math.atan2(Math.sin(relYaw), Math.cos(relYaw));
    const hd = Math.hypot(tx - p.x, tz - p.z) || 1;
    const relPitch = -Math.atan2(ty - (p.y + 1.2), hd);
    return { yaw: relYaw, pitch: relPitch };
  }

  private discoverAreas(p: THREE.Vector3): void {
    const a = areaAt(p.x, p.z);
    if (!a || this.profile.areas.includes(a.id)) return;
    this.profile.areas.push(a.id);
    this.onChange();
    this.onArea(a.id);
  }

  private updateZones(): void {
    const p = this.hero.position;
    if (this.inside) {
      const ex = this.current()!.int.exit;
      const d = Math.hypot(p.x - ex.x, p.z - ex.z);
      if (d < 0.95) {
        if (!this.armed.has('exit')) this.leave();
      } else if (d > 1.6) this.armed.delete('exit');
      return;
    }
    const here = areaAt(p.x, p.z)?.id ?? null;
    if (here !== this.areaId) { this.areaId = here; this.onIsland(here); }
    this.discoverAreas(p);
    const next = here ? this.biome : biomeAt(p.x, p.z, this.biome);
    if (next !== this.biome) {
      this.biome = next;
      this.onBiome(next);
    }
    for (const s of this.stations) {
      const key = `${s.op}:${s.id}:${Math.round(s.x)}:${Math.round(s.z)}`;
      if (Math.hypot(p.x - s.x, p.z - s.z) < 1.3) {
        if (!this.armed.has(key)) { this.armed.add(key); this.onStation(s); }
      } else this.armed.delete(key);
    }
    for (const h of this.houses) {
      const key = `door:${h.key}`;
      const d = this.doorPoint(h);
      const dist = Math.hypot(p.x - d.x, p.z - d.z);
      if (dist < 0.9 && p.y - this.gy < 0.5) {
        if (!this.armed.has(key)) { this.armed.add(key); this.enter(h); return; }
      } else if (dist > 1.8) this.armed.delete(key);
    }
  }

  private updateEnemies(dt: number): void {
    if (this.inside) return;
    const p = this.hero.position;
    this.invuln = Math.max(0, this.invuln - dt);
    this.hero.visible = this.invuln <= 0 || Math.floor(this.t * 20) % 2 === 0;
    const fires = this.profile.built.filter((b) => b.item === 'wood' && b.lit && b.x < INTERIOR_X / 2);
    const heroSafe = fires.some((f) => Math.hypot(p.x - f.x, p.z - f.z) < FIRE_SAFE_R);
    for (const e of this.enemies) {
      if (e.dead > 0) {
        e.dead -= dt;
        if (e.dead <= 0) {
          e.hp = 2; e.x = e.hx; e.z = e.hz; e.obj.visible = true;
          e.flashT = 0; e.telegraph = 0; e.lungeT = 0; e.lungeCd = 0;
        }
        continue;
      }
      if (Math.abs(e.x - p.x) > 45 || Math.abs(e.z - p.z) > 45) continue;
      e.flashT = Math.max(0, e.flashT - dt);
      e.lungeCd = Math.max(0, e.lungeCd - dt);

      // Monster haben Angst vor Feuer: sie fliehen vor brennenden Lagerfeuern und greifen dort nicht an
      let scareFire: (typeof fires)[number] | null = null;
      let scareDist = FIRE_FLEE_R;
      for (const f of fires) {
        const df = Math.hypot(e.x - f.x, e.z - f.z);
        if (df < scareDist) { scareDist = df; scareFire = f; }
      }
      const dh = Math.hypot(p.x - e.x, p.z - e.z);
      let speed = 0;
      let lungeArcY = 0;

      if (scareFire) {
        e.telegraph = 0;
        e.lungeT = 0;
        const fx = e.x - scareFire.x, fz = e.z - scareFire.z;
        const fl = Math.hypot(fx, fz) || 1;
        e.tx = scareFire.x + (fx / fl) * (FIRE_FLEE_R + 3);
        e.tz = scareFire.z + (fz / fl) * (FIRE_FLEE_R + 3);
        speed = 3.2;
      } else if (e.lungeT > 0) {
        // Sprungangriff nach Ankündigung!
        e.lungeT = Math.max(0, e.lungeT - dt);
        const u = 1 - e.lungeT / 0.34;
        lungeArcY = Math.sin(u * Math.PI) * 0.72;
        const nx = e.x + e.lungeDx * 6.8 * dt;
        const nz = e.z + e.lungeDz * 6.8 * dt;
        if (!fires.some((f) => Math.hypot(nx - f.x, nz - f.z) < FIRE_SAFE_R)) {
          e.x = nx; e.z = nz;
        }
      } else if (e.telegraph > 0) {
        // Sichtbares Ducken & Aufleuchten als faires Vorwarn-Signal vor dem Sprung!
        e.telegraph -= dt;
        e.obj.rotation.y = Math.atan2(p.x - e.x, p.z - e.z);
        if (e.telegraph <= 0) {
          const ld = Math.hypot(p.x - e.x, p.z - e.z) || 1;
          e.lungeDx = (p.x - e.x) / ld;
          e.lungeDz = (p.z - e.z) / ld;
          e.lungeT = 0.34;
          e.lungeCd = 1.6;
        }
      } else if (dh < 3.1 && !this.paused && !heroSafe && e.lungeCd <= 0 && !this.gliding) {
        e.telegraph = 0.52;
      } else if (dh < 7.5 && !this.paused && !heroSafe) {
        e.tx = p.x; e.tz = p.z;
        speed = 2.2;
      } else {
        e.wait -= dt;
        if (e.wait <= 0) {
          e.tx = e.hx + (Math.random() - 0.5) * 10;
          e.tz = e.hz + (Math.random() - 0.5) * 10;
          e.wait = 2 + Math.random() * 3;
        }
        speed = 0.9;
      }
      if (speed > 0) {
        const dx = e.tx - e.x, dz = e.tz - e.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.3) {
          const nx = e.x + (dx / d) * speed * dt;
          const nz = e.z + (dz / d) * speed * dt;
          if (scareFire || !fires.some((f) => Math.hypot(nx - f.x, nz - f.z) < FIRE_SAFE_R)) {
            e.x = nx;
            e.z = nz;
          }
          e.obj.rotation.y = Math.atan2(dx, dz);
        }
      }
      e.x += e.kx * dt; e.z += e.kz * dt;
      e.x = Math.min(X1 - 2, Math.max(X0 + 2, e.x));
      e.z = Math.min(Z1 - 2, Math.max(Z0 + 2, e.z));
      // Schleime kollidieren jetzt sauber mit Felsen, Bäumen, Häusern & Türmen!
      const ep = this.tmp2.set(e.x, heightAt(e.x, e.z), e.z);
      this.collide(ep, 0, 0, false, 0.56);
      e.x = ep.x;
      e.z = ep.z;
      e.kx *= 0.85; e.kz *= 0.85;
      e.obj.position.set(e.x, heightAt(e.x, e.z) + lungeArcY, e.z);
      const b = e.obj.userData.body;
      // Elastisches Squash & Stretch bei Telegraph, Sprung & Treffer!
      let sy = scareFire
        ? 0.82 + Math.sin(this.t * 14 + e.hx) * 0.16
        : 0.88 + Math.sin(this.t * 5 + e.hx) * 0.1;
      let sxz = 1;
      if (e.flashT > 0) {
        sy = 0.62; sxz = 1.32;
      } else if (e.telegraph > 0) {
        const tw = 1 - e.telegraph / 0.52;
        sy = 0.88 - tw * 0.36;
        sxz = 1 + tw * 0.28;
      } else if (e.lungeT > 0) {
        sy = 1.24; sxz = 0.86;
      }
      b.scale.set(sxz, sy, sxz);

      // Weißes Treffer-Aufblitzen bzw. warmes Warn-Glühen bei Angriffs-Telegraph (nur auf eigenem Slime-Material)
      const bMat = b.material as THREE.MeshStandardMaterial | undefined;
      if (bMat?.emissive) {
        if (e.flashT > 0) {
          bMat.emissive.setHex(0xffffff);
          bMat.emissiveIntensity = 1.15;
          b.userData._glowing = true;
        } else if (e.telegraph > 0) {
          bMat.emissive.setHex(0xff7744);
          bMat.emissiveIntensity = 0.35 + Math.sin(this.t * 26) * 0.25;
          b.userData._glowing = true;
        } else if (b.userData._glowing) {
          bMat.emissive.setHex(0x000000);
          bMat.emissiveIntensity = 0;
          b.userData._glowing = false;
        }
      }

      if (dh < 0.95 && this.invuln <= 0 && p.y - this.gy < 0.45 && !heroSafe && !scareFire) {
        this.invuln = 1.2;
        this.addShake(0.22);
        this.anim.onHurt();
        this.onHurt();
        const k = dh || 1;
        this.knock.x = ((p.x - e.x) / k) * 9;
        this.knock.z = ((p.z - e.z) / k) * 9;
        e.kx = -this.knock.x * 0.4;
        e.kz = -this.knock.z * 0.4;
      }
    }
  }

  private updatePlacing(): void {
    const pl = this.placing;
    if (!pl) return;
    const f = this.forward(2.2);
    pl.ghost.position.set(f.x, heightAt(f.x, f.z), f.z);
    pl.ghost.rotation.y = pl.ry;
    pl.ok = this.canPlace(pl.id, f.x, f.z);
    pl.ghost.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          const mm = m as THREE.MeshStandardMaterial;
          if (mm.emissive) mm.emissive.setHex(pl.ok ? 0x114411 : 0x992222);
        });
      }
    });
  }

  private animate(dt: number, moving: boolean, speedRatio: number): void {
    for (const o of this.spinners) o.rotation.z += dt * 1.5;
    const hero = this.hero;
    const look = this.computeLookAt();
    this.anim.update(dt, hero, {
      moving,
      run: this.input.run,
      air: this.air,
      vy: this.vy,
      hasTool: !!this.toolObj,
      t: this.t,
      speedRatio,
      climbing: this.climbing,
      climbSpeed: this.climbSpeed,
      gliding: this.gliding,
      turnRate: this.turnRate,
      slopePitch: this.slopePitch,
      skidding: this.skidding,
      surface: this.surface,
      lookAtYaw: look.yaw,
      lookAtPitch: look.pitch,
      accelForward: this.accelForward,
      groundDist: Math.max(0, hero.position.y - this.gy),
    });
    // Hündchen umkreist die Hauptfigur nur, solange diese läuft, und läuft immer vorwärts
    const hv = Math.hypot(hero.position.x - this.heroPrev.x, hero.position.z - this.heroPrev.z) / Math.max(dt, 1e-3);
    this.heroPrev.copy(hero.position);
    if (hv > 0.3) this.companionAng += dt * 1.3;
    const cx = this.companion.position.x, cz = this.companion.position.z;
    const tx = hero.position.x + Math.cos(this.companionAng) * 1.7;
    const tz = hero.position.z + Math.sin(this.companionAng) * 1.7;
    let dx = tx - cx, dz = tz - cz;
    const dist = Math.hypot(dx, dz);
    let speed = 0;
    if (this.snapCamera || dist > 8) {
      this.companion.position.x = tx;
      this.companion.position.z = tz;
    } else if (dist > 0.12) {
      speed = Math.min(dist * 5, Math.max(hv * 1.4, 2.5), 7);
      const step = Math.min(dist, speed * dt);
      dx = (dx / dist) * step;
      dz = (dz / dist) * step;
      const cp = this.tmp2.set(cx + dx, heightAt(cx + dx, cz + dz), cz + dz);
      this.collide(cp, 0, 0, false, 0.38);
      this.companion.position.x = cp.x;
      this.companion.position.z = cp.z;
      const want = Math.atan2(dx, dz);
      let d = want - this.companion.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.companion.rotation.y += d * Math.min(1, dt * 12);
    }
    const pupMoving = speed > 0.25;
    if (pupMoving) this.pupPhase += dt * (9.5 + Math.min(8, speed * 1.4));
    const pupGallop = Math.sin(this.pupPhase);
    const pupBounce = pupMoving ? Math.abs(pupGallop) * (0.08 + Math.min(0.08, speed * 0.012)) : Math.sin(this.t * 2.8) * 0.012;
    this.companion.position.y = heightAt(this.companion.position.x, this.companion.position.z) + pupBounce;
    // Natürlicher 4-Bein-Hundegalopp (Vorder- & Hinterbeine phasenverschoben) + fröhliches Kopf-Schieflegen im Stand!
    this.companion.rotation.x = pupMoving ? Math.cos(this.pupPhase) * 0.14 : -0.04;
    const fLeg = pupMoving ? Math.sin(this.pupPhase) * 0.85 : 0;
    const bLeg = pupMoving ? Math.sin(this.pupPhase + 2.2) * 0.85 : 0;
    this.companion.userData.legs.forEach((l: THREE.Object3D, i: number) => {
      if (i === 0) l.rotation.x = fLeg;
      else if (i === 1) l.rotation.x = -fLeg * 0.72;
      else if (i === 2) l.rotation.x = bLeg;
      else l.rotation.x = -bLeg * 0.72;
    });
    this.companion.userData.tail.rotation.y = Math.sin(this.t * (pupMoving ? 15 : 6.5)) * (pupMoving ? 0.62 : 0.42);
    this.companion.userData.head.rotation.z = pupMoving
      ? Math.sin(this.pupPhase * 0.5) * 0.06
      : Math.sin(this.t * 1.3) * 0.16;
    this.companion.userData.head.rotation.x = pupMoving ? -0.08 : Math.sin(this.t * 2.2) * 0.05;

    // Lebendiger Bello & Bauarbeiter (Atmen, freudiges Wedeln & Nicken in Heldennähe!)
    if (this.dog) {
      const dd = Math.hypot(this.dog.position.x - hero.position.x, this.dog.position.z - hero.position.z);
      const excited = dd < 6 ? 1 : 0;
      this.dog.userData.tail.rotation.y = Math.sin(this.t * (excited ? 13 : 5.5)) * (excited ? 0.58 : 0.32);
      this.dog.userData.head.rotation.z = Math.sin(this.t * (excited ? 3.2 : 1.3)) * (excited ? 0.14 : 0.08);
      this.dog.position.y = heightAt(this.dog.position.x, this.dog.position.z) + (excited ? Math.abs(Math.sin(this.t * 6)) * 0.06 : 0);
    }
    if (this.builder) {
      const db = Math.hypot(this.builder.position.x - hero.position.x, this.builder.position.z - hero.position.z);
      this.builder.rotation.z = Math.sin(this.t * (db < 6 ? 4.2 : 1.6)) * (db < 6 ? 0.06 : 0.025);
      const head = this.builder.userData.head as THREE.Object3D | undefined;
      if (head) {
        head.rotation.y = Math.sin(this.t * (db < 6 ? 2.4 : 1.3)) * (db < 6 ? 0.22 : 0.14);
        head.rotation.x = db < 6 ? Math.sin(this.t * 4.2) * 0.09 : 0;
      }
    }

    // Lebendige Koroks: drehen sich sanft zum Helden um & hüpfen freudig bei Annäherung!
    this.koroks.forEach((k, i) => {
      if (!k.visible) return;
      k.userData.leaf.rotation.y += dt * (2.6 + (i % 3));
      const dk = Math.hypot(k.position.x - hero.position.x, k.position.z - hero.position.z);
      const baseH = heightAt(k.position.x, k.position.z);
      if (dk < 5.2 && !this.inside) {
        const hop = Math.abs(Math.sin(this.t * 6.5 + i)) * 0.14 * (1 - dk / 5.2);
        k.position.y = baseH + hop;
        k.userData.head.rotation.z = Math.sin(this.t * 6 + i) * 0.15;
        const want = Math.atan2(hero.position.x - k.position.x, hero.position.z - k.position.z);
        let d = want - k.rotation.y;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        k.rotation.y += d * Math.min(1, dt * 4.5);
      } else if (this.frameNo % 3 === 0) {
        k.position.y = baseH;
        k.userData.head.rotation.z = Math.sin(this.t * 2 + i) * 0.08;
      }
    });
    // Geschnittene Büsche wachsen nach 45s sanft wieder nach!
    for (const b of this.bushes) {
      if (b.respawn <= 0) continue;
      b.respawn -= dt;
      if (b.respawn <= 0) {
        b.obj.userData.cutHidden = false;
        b.obj.visible = true;
        b.obj.scale.setScalar(b.scale);
      }
    }
    // Marktplatz-Brunnen-Wasserstrahlen sanft schimmern lassen
    for (let i = 0; i < this.fountainJets.length; i++) {
      const jet = this.fountainJets[i];
      const pulse = 0.88 + Math.sin(this.t * 11 + i * 1.5) * 0.14;
      jet.scale.set(pulse, 1, pulse);
    }
    this.updateArrowsAndTargets(dt);
    this.rings.forEach((r, i) => {
      const k = 1 + Math.sin(this.t * 3 + i) * 0.08;
      r.scale.set(k, k, 1);
    });
    for (const s of this.spots) {
      s.obj.rotation.y += dt * 2;
      s.obj.position.y = s.y + 0.5 + Math.sin(this.t * 3 + s.x) * 0.12;
    }
    // Brennende Lagerfeuer animieren (Flammen, Funken, warmes Flackerlicht)
    const hp = this.hero.position;
    for (const { obj, obs } of this.builtObs.values()) {
      if (!obj.userData.campfire) continue;
      const near = !this.inside && Math.hypot(obs.x - hp.x, obs.z - hp.z) < 28;
      const light = obj.userData.light as THREE.PointLight | undefined;
      if (light) {
        light.visible = near;
        if (near) light.intensity = 3.1 + Math.sin(this.t * 11 + obs.x) * 0.5 + Math.cos(this.t * 17 + obs.z) * 0.3;
      }
      if (!near) continue;
      const flames = obj.userData.flames as THREE.Mesh[];
      for (let i = 0; i < flames.length; i++) {
        const f = flames[i];
        const ph = (f.userData.phase as number) + this.t * (9 + i * 1.7);
        f.scale.set(0.9 + Math.sin(ph * 1.1) * 0.14, 0.85 + Math.sin(ph) * 0.25, 0.9 + Math.cos(ph * 0.9) * 0.14);
        f.rotation.y = this.t * (1.5 + i * 0.4);
        f.rotation.z = Math.sin(ph * 0.7) * 0.12;
      }
      const embers = obj.userData.embers as THREE.Mesh[];
      for (const em of embers) {
        const cyc = ((this.t * 0.65 + (em.userData.phase as number)) % 1);
        const ang = (em.userData.ang as number) + cyc * 4;
        em.position.set(Math.cos(ang) * (0.1 + cyc * 0.25), 0.35 + cyc * 1.45, Math.sin(ang) * (0.1 + cyc * 0.25));
        em.scale.setScalar(Math.max(0.05, 1 - cyc));
      }
    }
    // Realistisches richtungsgetreues Umfallen gefällter Bäume (weg vom Helden + Aufprall-Staub & Thud!)
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      f.t += dt;
      const u = Math.min(1, f.t / f.dur);
      // Beschleunigendes Kippen (wie Schwerkraft) bis 90°
      const ang = u * u * (Math.PI * 0.49);
      const deltaAng = ang - f.prevAng;
      f.prevAng = ang;
      f.obj.rotateOnWorldAxis(f.fallAxis, deltaAng);
      if (u >= 1 && !f.impacted) {
        f.impacted = true;
        sfx('thud');
        this.addShake(0.20);
        this.anim.spawnTreeFallDust(f.regrow.x, heightAt(f.regrow.x, f.regrow.z), f.regrow.z, f.dirX, f.dirZ);
      }
      if (f.t > f.dur + 0.35) {
        if (f.regrow.inst) {
          this.worldGroup.remove(f.obj);
          disposeTree(f.obj);
        } else {
          f.obj.visible = false;
        }
        this.regrow.push(f.regrow);
        this.falling.splice(i, 1);
      }
    }
    // Hüpfende frisch geschlagene Holzscheite (bouncen auf dem Boden und funkeln dann ins Inventar!)
    for (let i = this.logs.length - 1; i >= 0; i--) {
      const l = this.logs[i];
      l.t += dt;
      l.vy -= 18 * dt;
      l.x += l.vx * dt;
      l.y += l.vy * dt;
      l.z += l.vz * dt;
      const gy = heightAt(l.x, l.z);
      if (l.y < gy) {
        l.y = gy;
        l.vy = Math.abs(l.vy) * 0.45;
        l.vx *= 0.62;
        l.vz *= 0.62;
        l.spinX *= 0.5;
        l.spinZ *= 0.5;
        l.bounces++;
      }
      l.obj.position.set(l.x, l.y, l.z);
      l.obj.rotation.x += l.spinX * dt;
      l.obj.rotation.z += l.spinZ * dt;
      if (l.t > 1.45) {
        const fade = Math.max(0.01, 1 - (l.t - 1.45) / 0.35);
        l.obj.scale.setScalar(fade);
      }
      if (l.t >= 1.8) {
        this.anim.spawnSparks(l.x, l.y + 0.1, l.z, 0xffe46b, 6);
        this.worldGroup.remove(l.obj);
        disposeTree(l.obj);
        this.logs.splice(i, 1);
      }
    }
    // gefällte Bäume wachsen nach (entfernt dann den Baumstumpf sauber!)
    for (let i = this.regrow.length - 1; i >= 0; i--) {
      const r = this.regrow[i];
      if (this.inside) continue;
      r.t -= dt;
      if (r.t > 0) continue;
      if (r.grow === 0) {
        const p = this.hero.position;
        if (Math.hypot(p.x - r.x, p.z - r.z) < r.o.r + HERO_R + 0.3) { r.t = 1; continue; }
        if (r.stump) {
          this.worldGroup.remove(r.stump);
          disposeTree(r.stump);
          r.stump = undefined;
        }
        if (r.obj) {
          r.obj.visible = true;
          r.obj.quaternion.identity();
          r.obj.rotation.set(0, r.baseRotY, 0);
          r.obj.position.set(r.x, heightAt(r.x, r.z), r.z);
        }
      }
      r.grow += dt;
      const grow = Math.min(1, r.grow / 4);
      const curScale = Math.max(0.05, r.scale * grow);
      if (r.inst) {
        this.instancer.setInstanceTransform(r.inst, curScale);
      } else if (r.obj) {
        r.obj.scale.setScalar(curScale);
      }
      if (grow >= 1) {
        this.obstacles.push(r.o);
        if (r.obj) this.decor.push({ obj: r.obj, x: r.x, z: r.z });
        this.regrow.splice(i, 1);
      }
    }
    // Fliegende Pfeile & schwebende Ziel-Ballons!
    // (wird direkt aus animate() gerufen)
  }

  private updateArrowsAndTargets(dt: number): void {
    const p = this.hero.position;
    // Ziel-Ballons schweben sanft auf und ab (bleiben nach Treffer volle 2 Minuten unsichtbar!)
    for (let i = 0; i < this.targets.length; i++) {
      const tg = this.targets[i];
      if (tg.respawn > 0) {
        tg.respawn -= dt;
        tg.obj.visible = false;
        if (tg.respawn <= 0) tg.respawn = 0;
        continue;
      }
      const inRange = !this.inside && Math.hypot(tg.x - p.x, tg.z - p.z) < this.cullDist + 10;
      tg.obj.visible = inRange;
      if (!inRange) continue;
      tg.obj.position.y = tg.baseY + Math.sin(this.t * 2.1 + i * 1.3) * 0.32;
      tg.obj.rotation.y += dt * 0.8;
    }

    // Kürzester Abstand eines Zielpunkts zum Pfeil-Flugsegment P0->P1 (verhindert Durchfliegen/Tunneling auf jeder Distanz!)
    const segDist = (tx: number, ty: number, tz: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number => {
      const sdx = x1 - x0, sdy = y1 - y0, sdz = z1 - z0;
      const len2 = sdx * sdx + sdy * sdy + sdz * sdz;
      const u = len2 > 1e-6 ? Math.max(0, Math.min(1, ((tx - x0) * sdx + (ty - y0) * sdy + (tz - z0) * sdz) / len2)) : 0;
      return Math.hypot(tx - (x0 + sdx * u), ty - (y0 + sdy * u), tz - (z0 + sdz * u));
    };

    // Fliegende Pfeile prüfen Treffer auf Ziel-Ballons, Schleime & erst danach Boden!
    const g = 6.5;
    for (let i = this.arrows.length - 1; i >= 0; i--) {
      const a = this.arrows[i];
      const px = a.x, py = a.y, pz = a.z;
      a.t += dt;
      // Exakte Parabel-Integration (unabhängig von der Framerate!)
      a.x += a.vx * dt;
      a.y += (a.vy - 0.5 * g * dt) * dt;
      a.z += a.vz * dt;
      a.vy -= g * dt;
      a.obj.position.set(a.x, a.y, a.z);
      a.obj.lookAt(a.x + a.vx, a.y + a.vy, a.z + a.vz);

      let remove = false;

      // 1. ZUERST Treffer auf Ziel-Ballon entlang des gesamten Flugsegments prüfen (+5 Rubine!)
      for (const tg of this.targets) {
        if (tg.respawn > 0 || !tg.obj.visible) continue;
        if (segDist(tg.x, tg.obj.position.y, tg.z, px, py, pz, a.x, a.y, a.z) < 1.05) {
          tg.respawn = 120;
          tg.obj.visible = false;
          remove = true;
          sfx('target');
          setTimeout(() => sfx('coin'), 150);
          this.addShake(0.10);
          this.anim.spawnGelBurst(tg.x, tg.obj.position.y, tg.z, tg.color, 18);
          this.anim.spawnSparks(tg.x, tg.obj.position.y, tg.z, 0xffe46b, 14);
          earn(this.profile, 5);
          this.notice(`🎯 Volltreffer! +5 Rubine`);
          this.onChange();
          break;
        }
      }

      // 2. Treffer auf Schleime entlang des gesamten Flugsegments prüfen (auch bei sehr nahen Zielen!)
      if (!remove) {
        for (const e of this.enemies) {
          if (e.dead > 0 || e.hp <= 0) continue;
          const ey = heightAt(e.x, e.z) + 0.60;
          if (segDist(e.x, ey, e.z, px, py, pz, a.x, a.y, a.z) < 1.05) {
            remove = true;
            e.hp -= 1;
            e.flashT = 0.16;
            e.telegraph = 0;
            e.lungeT = 0;
            sfx('hit');
            this.addShake(0.10);
            this.anim.spawnSparks(e.x, ey, e.z, 0x8cf4ff, 10);
            this.anim.spawnGelBurst(e.x, ey, e.z, SLIME_COLORS[e.op], e.hp <= 0 ? 18 : 8);
            const hl = Math.hypot(a.vx, a.vz) || 1;
            e.kx = (a.vx / hl) * 7.5;
            e.kz = (a.vz / hl) * 7.5;
            if (e.hp <= 0) {
              e.dead = 25;
              e.obj.visible = false;
              earn(this.profile, 2);
              sfx('slime');
              setTimeout(() => sfx('coin'), 180);
              this.notice(de.notice.slimeDown(2));
              this.onChange();
            }
            break;
          }
        }
      }

      // 3. Erst DANACH Boden-Aufprall oder Flugzeit-Ende prüfen!
      if (!remove && (a.t > 2.4 || a.y <= heightAt(a.x, a.z) + 0.05)) {
        remove = true;
        if (a.t <= 2.4) this.anim.spawnSparks(a.x, a.y, a.z, 0xd8c8a0, 5);
      }

      // Pfeil-Funken während des Fluges
      if (!remove && this.frameNo % 3 === 0 && Math.hypot(a.x - p.x, a.z - p.z) < 35) {
        this.anim.spawnSparks(a.x, a.y, a.z, 0x9ef6ff, 1);
      }

      if (remove) {
        this.worldGroup.remove(a.obj);
        disposeTree(a.obj);
        this.arrows.splice(i, 1);
      }
    }
  }

  private updateEnvironment(dt: number): void {
    botwTime.value = this.t;
    const p = this.hero.position;
    if (this.frameNo % 6 === 0 && !this.inside) {
      const cull = this.cullDist;
      for (const d of this.decor) {
        d.obj.visible = !d.obj.userData.cutHidden && Math.abs(d.x - p.x) < cull && Math.abs(d.z - p.z) < cull && Math.hypot(d.x - p.x, d.z - p.z) < cull;
      }
      const chunkCull = this.fogFar + 18;
      for (const ch of this.terrainChunks) {
        ch.mesh.visible = Math.hypot(ch.cx - p.x, ch.cz - p.z) < chunkCull + ch.halfR;
      }
      this.instancer.updateCull(p.x, p.z, cull + 16);
      this.contactShadows.updateCull(p.x, p.z, cull + 12);
      for (const s of this.spots) if (this.profile?.found.includes(s.id)) s.obj.visible = false;
    }
    this.grass.update(p.x, p.z, this.t, !this.inside, this.companion.position.x, this.companion.position.z);
    if (!this.inside) {
      this.updateMotes();
      // Laub-Wind läuft bereits 100 % auf der GPU → auf der CPU nur noch aktiv geschüttelte Bäume/Kakteen kippen!
      for (const o of this.obstacles) {
        if (!o.shakeT || o.shakeT <= 0 || (!o.obj && !o.inst)) continue;
        o.shakeT = Math.max(0, o.shakeT - dt);
        const env = o.shakeT / 0.44;
        const vib = Math.sin(o.shakeT * 52) * 0.14 * env;
        const rx = o.shakeT > 0 ? (o.shakeDz ?? 0) * vib : 0;
        const rz = o.shakeT > 0 ? -(o.shakeDx ?? 1) * vib : 0;
        if (o.inst) {
          this.instancer.setInstanceTransform(o.inst, o.inst.scale, rx, rz);
        } else if (o.obj) {
          o.obj.rotation.x = rx;
          o.obj.rotation.z = rz;
        }
      }
    }
    // Voller, märchenhafter Tag-/Goldene-Stunde-/Sternennacht-Zyklus (7 Minuten; am Lagerfeuer direkt wählbar!)
    const dayPhase = (this.t * (Math.PI * 2 / 420)) + 0.72 + this.dayOffset;
    const rawSun = Math.sin(dayPhase); // +1 = Mittag, 0 = Horizont, -1 = Mitternacht
    const sunHeight = Math.max(0, rawSun);
    const night = smooth(-0.08, -0.48, rawSun); // 0 = Tag, 1 = Sternennacht
    this.nightAmount = night;
    botwNight.value = night;
    this.skyU.night.value = night;

    const elev = 0.22 + Math.abs(rawSun) * 0.62;
    const azim = 0.65 + Math.cos(dayPhase) * 0.95;
    this.sunDir.set(Math.cos(elev) * Math.sin(azim), Math.sin(elev), Math.cos(elev) * Math.cos(azim)).normalize();
    this.moonDir.set(-this.sunDir.x, Math.max(0.32, this.sunDir.y), -this.sunDir.z).normalize();
    this.skyU.sunDir.value.copy(this.sunDir);
    this.skyU.moonDir.value.copy(this.moonDir);
    const golden = Math.exp(-(((rawSun - 0.08) / 0.28) ** 2));

    this.updateSky();
    this.updateShafts();
    // Bei Nacht übernimmt sanftes Mondlicht als Haupt-Schattenlicht (damit die Welt immer magisch lesbar bleibt!)
    const lightDir = night > 0.5 ? this.moonDir : this.sunDir;
    this.sun.position.set(p.x + lightDir.x * 26, Math.max(9, lightDir.y * 28), p.z + lightDir.z * 26);
    this.sun.target.position.set(p.x, this.gy, p.z);

    // Im 🔋-Modus Shadow-Map sparsam jeden 2. Frame neu berechnen (halbiert Schatten-GPU-Zeit!)
    if (this.shadowThrottle && this.frameNo % 2 === 0) {
      this.renderer.shadowMap.needsUpdate = true;
    }

    // Warme Dorflaternen & Marktplatz-Lichter gehen abends über den leichten 2-3-Licht-Pool automatisch an!
    if (this.inside || night <= 0.15) {
      for (const pl of this.nightLightPool) pl.visible = false;
    } else if (this.frameNo % 6 === 0) {
      const nearSpots = this.nightLightSpots
        .map((s) => ({ s, d: Math.hypot(s.x - p.x, s.z - p.z) }))
        .filter((e) => e.d < 34)
        .sort((a, b) => a.d - b.d);
      for (let i = 0; i < this.nightLightPool.length; i++) {
        const pl = this.nightLightPool[i];
        const hit = nearSpots[i];
        if (!hit) { pl.visible = false; continue; }
        pl.visible = true;
        pl.color.setHex(hit.s.color);
        pl.distance = hit.s.dist;
        pl.decay = hit.s.decay;
        pl.position.set(hit.s.x, hit.s.y, hit.s.z);
        pl.intensity = night * (2.6 + Math.sin(this.t * 4.2 + hit.s.x) * 0.25);
      }
    }

    if (this.inside) {
      const fog = this.scene.fog as THREE.Fog;
      fog.near = 60; fog.far = 200;
    } else {
      const fog = this.scene.fog as THREE.Fog;
      fog.near = this.fogNear; fog.far = this.fogFar;
      blend(p.x, p.z, (op) => new THREE.Color(THEMES[op].sky), this.tmp, 14);
      this.tmp.lerp(this.goldenSky, golden * 0.55);
      this.tmp.lerp(this.nightSky, night * 0.86);
      this.skyColor.lerp(this.tmp, Math.min(1, dt * 3));
      fog.color.copy(this.skyColor);
      blend(p.x, p.z, (op) => new THREE.Color(THEMES[op].sun), this.sunColNow, 14);
      this.sunColNow.lerp(this.goldenColor, golden * 0.68);
      this.sunColNow.lerp(this.moonColor, night * 0.85);
      this.sun.color.copy(this.sunColNow);
      this.sun.intensity = (2.15 + sunHeight * 0.52) * (1 - night * 0.52);
      // Ohne PMREM-Umgebung (🔋-Modus) hebt schnelles HemisphereLight die indirekte Helligkeit sauber aus!
      const noEnvBoost = this.scene.environment ? 1.0 : 1.52;
      this.hemi.intensity = (0.66 + sunHeight * 0.16) * (1 - night * 0.34) * noEnvBoost;
      // Glühwürmchen/Pollen leuchten in der Goldenen Stunde & Nacht besonders warm!
      const moteMat = this.motes.material as THREE.PointsMaterial;
      moteMat.opacity = 0.52 + Math.max(golden, night) * 0.44;
      moteMat.size = 0.085 + Math.max(golden, night) * 0.06;
    }
    this.water.update(this.t, this.skyColor, this.sunColNow, lightDir, !this.inside, p, dt);
    this.wildlife.update(this.t, this.camera.position, p, this.skyColor, this.sunColNow, lightDir, Math.max(0.15, sunHeight * (1 - night * 0.7)), !this.inside);
    this.weather.update(dt, this.t, p, this.biome, night, !this.inside);
    this.animals.update(dt, this.t, p, !this.inside);

    // Dynamische weiche BotW-Kontakt-Schatten für Held, Welpe, Dorf-Tiere & Schleime (1 Draw-Call!)
    this.contactShadows.beginDynamic(!this.inside, night, !this.renderer.shadowMap.enabled);
    if (!this.inside) {
      this.contactShadows.pushDynamic(p.x, p.z, 0.72, Math.max(0, p.y - this.gy));
      const cpPos = this.companion.position;
      this.contactShadows.pushDynamic(cpPos.x, cpPos.z, 0.52, Math.max(0, cpPos.y - heightAt(cpPos.x, cpPos.z)));
      this.animals.forEachShadow((ax, az, ar, lift) => this.contactShadows.pushDynamic(ax, az, ar, lift));
      for (const e of this.enemies) {
        if (e.dead <= 0 && e.hp > 0 && Math.hypot(e.x - p.x, e.z - p.z) < 42) {
          this.contactShadows.pushDynamic(e.x, e.z, 0.72, 0);
        }
      }
    }
    this.contactShadows.endDynamic();

    // BotW-Naturklänge & seltene Klavier-Akzente aktualisieren (inkl. Bachplätschern!)
    const ckNear = !this.inside ? creekDistAt(p.x, p.z) : null;
    const nearPond = !this.inside && (
      Math.hypot(p.x, p.z + 0.5) < 8
      || (ckNear !== null && ckNear.dist < ckNear.halfW + 6.5)
      || PONDS.some((pd) => Math.hypot(p.x - pd.x, p.z - pd.z) < Math.max(pd.rx, pd.rz) + 5)
    );
    const nearFire = !this.inside && this.profile ? this.profile.built.some((b) => b.item === 'wood' && b.lit && Math.hypot(p.x - b.x, p.z - b.z) < 9) : false;
    ambient.update(dt, {
      biome: this.biome,
      inside: !!this.inside,
      night,
      height: p.y,
      gliding: this.gliding,
      nearWater: nearPond,
      nearFire,
      raining: this.weather.isRaining,
    });

    const cp = this.hero.position;
    const bowAim = this.isBowAiming();
    // Dynamische BotW-Kamera: im Bogen-Modus Über-die-Schulter genau auf das Fadenkreuz gerichtet!
    const spd = Math.hypot(this.vx, this.vz);
    const sprinting = !this.inside && !this.climbing && !this.gliding && !bowAim && this.input.run && spd > 5.5;
    const wantDist = bowAim ? 4.3 : this.gliding ? 11.4 : this.climbing ? 8.0 : sprinting ? 9.9 : 9.2;
    this.camDistNow += (wantDist - this.camDistNow) * Math.min(1, dt * (bowAim ? 7.5 : 4.5));

    const wantFov = this.inside ? this.baseFov : this.baseFov + (bowAim ? -5.0 : this.gliding ? 6.5 : sprinting ? 4.2 : 0);
    if (Math.abs(this.camera.fov - wantFov) > 0.05) {
      this.camera.fov += (wantFov - this.camera.fov) * Math.min(1, dt * 6.0);
      this.camera.updateProjectionMatrix();
    }

    let goal: THREE.Vector3;
    let lookGoal: THREE.Vector3;

    if (this.inside) {
      goal = new THREE.Vector3(this.current()!.ox + (cp.x - this.current()!.ox) * 0.3, 6.6, 7.6);
      lookGoal = new THREE.Vector3(goal.x, 0.6, 0.3);
    } else if (bowAim) {
      // Über-die-Schulter-Zielkamera: Held steht sauber links-unten, Mitte des Bildschirms (= Fadenkreuz) zeigt exakt nach (camYaw, aimPitch)!
      const cosP = Math.cos(this.aimPitch);
      const fwdX = -Math.sin(this.camYaw) * cosP;
      const fwdY = Math.sin(this.aimPitch);
      const fwdZ = -Math.cos(this.camYaw) * cosP;
      const rightX = Math.cos(this.camYaw);
      const rightZ = -Math.sin(this.camYaw);
      const shoulderX = cp.x + rightX * 0.72;
      const shoulderY = cp.y + 1.56;
      const shoulderZ = cp.z + rightZ * 0.72;
      const gx = shoulderX - fwdX * this.camDistNow;
      const gz = shoulderZ - fwdZ * this.camDistNow;
      const gy = Math.max(heightAt(gx, gz) + 0.55, shoulderY - fwdY * this.camDistNow);
      goal = new THREE.Vector3(gx, gy, gz);
      lookGoal = new THREE.Vector3(shoulderX + fwdX * 32, shoulderY + fwdY * 32, shoulderZ + fwdZ * 32);

      // Wenn der Held steht oder langsam zielt, richtet er sich in Blickrichtung des Fadenkreuzes aus!
      if (spd < 1.2) {
        const wantHeroYaw = Math.atan2(-Math.sin(this.camYaw), -Math.cos(this.camYaw));
        let dy = wantHeroYaw - this.hero.rotation.y;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.hero.rotation.y += dy * Math.min(1, dt * 10);
      }
    } else {
      const focusY = cp.y + (this.climbing ? 1.85 : this.gliding ? 1.55 : 1.25);
      const camElevEff = this.climbing ? Math.max(0.28, this.camElev - 0.14) : this.camElev;
      goal = new THREE.Vector3(
        cp.x + Math.sin(this.camYaw) * Math.cos(camElevEff) * this.camDistNow,
        Math.max(heightAt(cp.x + Math.sin(this.camYaw) * 3, cp.z + Math.cos(this.camYaw) * 3) + 0.9, focusY + Math.sin(camElevEff) * this.camDistNow),
        cp.z + Math.cos(this.camYaw) * Math.cos(camElevEff) * this.camDistNow,
      );
      lookGoal = new THREE.Vector3(cp.x, focusY, cp.z);
    }

    const camLerp = bowAim ? Math.min(1, dt * 14) : Math.min(1, dt * 6.5);
    if (this.snapCamera) {
      this.camera.position.copy(goal);
      this.camLookNow.copy(lookGoal);
      this.snapCamera = false;
      if (!this.inside) this.skyColor.copy(this.tmp);
    } else {
      this.camera.position.lerp(goal, camLerp);
      this.camLookNow.lerp(lookGoal, bowAim ? Math.min(1, dt * 18) : Math.min(1, dt * 10));
    }

    // Gedämpfter Mikro-Camera-Shake bei Treffern, Baumfall & harten Landungen
    let shx = 0, shy = 0;
    if (this.shake > 0.002) {
      shx = (Math.random() - 0.5) * this.shake;
      shy = (Math.random() - 0.5) * this.shake;
      this.shake *= Math.max(0, 1 - dt * 11);
      if (this.shake < 0.002) this.shake = 0;
    }

    this.camera.lookAt(this.camLookNow.x + shx, this.camLookNow.y + shy, this.camLookNow.z);
  }

  private updateContext(): void {
    if (!this.profile) return;
    let action: ActionKind = null;
    if (this.placing) action = 'place';
    else if (this.chestNear()) action = 'open';
    else if (this.korokNear()) action = 'talk';
    else if (this.fireNear()) action = 'fire';
    else if (this.profile.tool === 'axe' && this.woodNear()) action = 'ignite';
    else if (this.profile.tool) action = this.profile.tool as ActionKind;
    const pickup = !!this.placing || !!this.builtNear();
    const canGlide = !this.inside && this.air && !this.climbing && !this.gliding && this.hero.position.y > this.gy + 0.9;
    const aiming = this.isBowAiming();
    const aimLocked = aiming && this.computeBowAim().locked;
    const key = `${action}|${pickup}|${canGlide}|${aiming}|${aimLocked}`;
    if (key !== this.lastCtx) {
      this.lastCtx = key;
      this.onContext({ action, pickup, canGlide, aiming, aimLocked });
    }
  }
}
