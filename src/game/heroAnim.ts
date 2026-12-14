import * as THREE from 'three';
import type { HeroParts } from './characters';

export type ToolAnimKind = 'sword' | 'axe' | 'shovel' | 'bow';
export type SurfaceKind = 'grass' | 'snow' | 'sand' | 'water' | 'stone';

export interface HeroAnimInput {
  moving: boolean;
  run: boolean;
  air: boolean;
  vy: number;
  hasTool: boolean;
  t: number;
  speedRatio: number;
  climbing?: boolean;
  climbSpeed?: number;
  gliding?: boolean;
  turnRate?: number;
  slopePitch?: number;
  skidding?: boolean;
  surface?: SurfaceKind;
  lookAtYaw?: number;
  lookAtPitch?: number;
  /** Vorwärts-Beschleunigung (>0 Loslaufen, <0 Abbremsen) für realistisches Körpergewicht. */
  accelForward?: number;
  /** Abstand zum Boden für natürliche Vor-Landungs-Beinstreckung. */
  groundDist?: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (t: number) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};
const easeOut = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const easeInOut = (t: number) => {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - (-2 * c + 2) ** 3 / 2;
};

interface Particle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  grav: number;
  life: number;
  maxLife: number;
  baseScale: number;
  spin: number;
  grow: boolean;
  flutter: boolean;
}

interface Ripple {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  t: number;
  dur: number;
  maxScale: number;
}

interface Footprint {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface SlashArc {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  t: number;
  dur: number;
  baseYaw: number;
  dir: number;
  spin: boolean;
}

interface ActiveAction {
  kind: ToolAnimKind;
  t: number;
  dur: number;
  dir: number;
  comboStep: number;
  fxFired: boolean;
  pos: THREE.Vector3;
  yaw: number;
}

const SURFACE_DUST: Record<SurfaceKind, number> = {
  grass: 0xddd6b8,
  snow: 0xf4f9ff,
  sand: 0xe6c786,
  water: 0xdaf6ff,
  stone: 0xd6d2c8,
};

/**
 * Realistische prozedurale BotW-Charakter-Animation:
 * - Gewichtete Bewegung mit Kurvenneigung (Banking), Hang-Ausrichtung & Brems-Staub
 * - Kopf-Look-At zu nahen Koroks/Truhen/Gegnern + verzögerte Trägheit für Schweif/Umhang
 * - Klettern an Steilhängen/Türmen inkl. Griff-Zyklus & Mantle-Schwung
 * - Korok-Blatt-Gleitschirm mit Wind-Flattern & Kurven-Rollen
 * - 3-Schlag-Schwertkombo (Vorhand → Rückhand → 360°-Wirbelschlag) & dynamische Axt/Schaufel
 * - Oberflächen-VFX (Wasser-Spritzer & Ringe, Schnee, Staub, Baumkronen-Laub, Schleim-Gel)
 */
export class HeroAnimator {
  readonly fxGroup = new THREE.Group();

  private walkPhase = 0;
  private climbPhase = 0;
  private prevStep = 0;
  private prevClimbStep = 0;
  private moveBlend = 0;
  private runBlend = 0;
  private airBlend = 0;
  private climbBlend = 0;
  private glideBlend = 0;

  // Weiche sekundäre Kinematik & lebendige Idle-Posen
  private bankSmooth = 0;
  private slopeSmooth = 0;
  private accelSmooth = 0;
  private tailLag = 0;
  private lookYawSmooth = 0;
  private lookPitchSmooth = 0;
  private idleTime = 0;
  private idleGlanceT = 0;
  private idleGlanceWait = 3.4;
  private idleGlanceYaw = 0;
  private idleGlancePitch = 0;
  private skidCd = 0;
  private glideWindCd = 0;

  // Elastisches Squash & Stretch (Feder) + Jubel-Tanz
  private squash = 0;
  private squashVel = 0;
  private hurtT = 0;
  private celebrateT = 0;

  // Blinzeln
  private blinkWait = 2.6;
  private blinkT = 0;

  // Aktuelle Werkzeug-Aktion & 3-Schlag-Schwertkombo
  private action: ActiveAction | null = null;
  private swordCombo = 0;
  private comboResetT = 0;

  // Partikel-Pool, Wasser-Ringe, Fußspuren & Schwertbögen
  private particles: Particle[] = [];
  private particleIdx = 0;
  private ripples: Ripple[] = [];
  private footprints: Footprint[] = [];
  private footprintIdx = 0;
  private slashes: SlashArc[] = [];
  private sphereGeo = new THREE.SphereGeometry(0.11, 8, 6);
  private chipGeo = new THREE.BoxGeometry(0.14, 0.08, 0.08);
  private leafGeo = new THREE.PlaneGeometry(0.22, 0.14);
  private footprintGeo = new THREE.CircleGeometry(0.11, 10);
  private rippleGeo = new THREE.RingGeometry(0.18, 0.28, 24);
  private slashGeo = new THREE.RingGeometry(0.68, 1.44, 22, 1, -Math.PI / 2 - 0.9, 1.8);
  private spinSlashGeo = new THREE.RingGeometry(0.72, 1.85, 32);

  constructor() {
    this.footprintGeo.rotateX(-Math.PI / 2);
    this.footprintGeo.scale(0.85, 1, 1.38);
    this.rippleGeo.rotateX(-Math.PI / 2);
    this.slashGeo.rotateX(-Math.PI / 2);
    this.spinSlashGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < 36; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x9aa8b8,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      const mesh = new THREE.Mesh(this.footprintGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 2;
      this.fxGroup.add(mesh);
      this.footprints.push({ mesh, mat, life: 0, maxLife: 14 });
    }

    for (let i = 0; i < 96; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(i % 2 === 0 ? this.sphereGeo : this.chipGeo, mat);
      mesh.visible = false;
      this.fxGroup.add(mesh);
      this.particles.push({
        mesh, mat, vx: 0, vy: 0, vz: 0, grav: 12, life: 0, maxLife: 0.4, baseScale: 1, spin: 0, grow: false, flutter: false,
      });
    }

    for (let i = 0; i < 10; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe8fbff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.rippleGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.fxGroup.add(mesh);
      this.ripples.push({ mesh, mat, t: 0, dur: 0.65, maxScale: 3.4 });
    }

    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe6fbff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.slashGeo, mat);
      mesh.visible = false;
      this.fxGroup.add(mesh);
      this.slashes.push({ mesh, mat, t: 0, dur: 0.22, baseYaw: 0, dir: 1, spin: false });
    }
  }

  onJump(pos: THREE.Vector3, surface: SurfaceKind = 'grass'): void {
    this.squash = 0.24;
    this.squashVel = 1.7;
    if (surface === 'water') {
      this.spawnWaterSplash(pos.x, pos.y + 0.08, pos.z, 10, 1.0);
      this.spawnWaterRipple(pos.x, pos.y + 0.12, pos.z, 3.6);
    } else {
      this.spawnDustRing(pos, 7, 1.7, 0.78, SURFACE_DUST[surface]);
    }
  }

  onLand(pos: THREE.Vector3, dropHeight: number, surface: SurfaceKind = 'grass'): void {
    const strength = Math.min(0.32, 0.14 + dropHeight * 0.065);
    this.squash = -strength;
    this.squashVel = -1.4;
    if (surface === 'water') {
      this.spawnWaterSplash(pos.x, pos.y + 0.08, pos.z, dropHeight > 1.2 ? 16 : 10, 1.0 + dropHeight * 0.22);
      this.spawnWaterRipple(pos.x, pos.y + 0.12, pos.z, 4.2 + dropHeight * 0.6);
    } else {
      this.spawnDustRing(pos, dropHeight > 1.4 ? 12 : 7, 1.9 + dropHeight * 0.45, 0.8 + dropHeight * 0.16, SURFACE_DUST[surface]);
    }
  }

  onMantle(pos: THREE.Vector3): void {
    this.squash = 0.2;
    this.squashVel = 1.4;
    this.spawnDustRing(pos, 6, 1.4, 0.65, 0xc8c0ae);
  }

  onGlideOpen(pos: THREE.Vector3): void {
    this.squash = 0.16;
    this.squashVel = 1.2;
    this.spawnDustRing(pos, 8, 2.2, 0.75, 0xf2faff);
  }

  onHurt(): void {
    this.hurtT = 0.34;
    this.squash = -0.18;
    this.squashVel = -1.1;
  }

  /** Fröhlicher BotW-Jubelsprung + Sternen-Konfetti nach gelösten Aufgaben! */
  onCelebrate(pos: THREE.Vector3): void {
    this.celebrateT = 1.25;
    this.squash = 0.26;
    this.squashVel = 1.8;
    const cols = [0xffe055, 0x66f0ff, 0xff7aa8, 0x7be86b];
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 1.8 + Math.random() * 2.8;
      this.emit(
        pos.x, pos.y + 1.25, pos.z,
        Math.cos(a) * spd, 3.2 + Math.random() * 2.8, Math.sin(a) * spd,
        7.5, 0.85 + Math.random() * 0.4, 0.72 + Math.random() * 0.4,
        cols[i % cols.length], 10, false, 'leaf',
      );
    }
  }

  /** Startet eine Werkzeug-Aktion; gibt bei Schwert den Kombo-Schritt (0, 1 oder 2 = Wirbelschlag) zurück. */
  startAction(kind: ToolAnimKind, pos: THREE.Vector3, yaw: number): { comboStep: number } {
    let dir = 1;
    let comboStep = 0;
    let dur = kind === 'axe' ? 0.42 : kind === 'bow' ? 0.38 : 0.48;
    if (kind === 'sword') {
      comboStep = this.swordCombo;
      this.swordCombo = (this.swordCombo + 1) % 3;
      this.comboResetT = 1.05;
      dir = comboStep === 1 ? -1 : 1;
      dur = comboStep === 2 ? 0.46 : 0.32;
    }
    this.action = { kind, t: 0, dur, dir, comboStep, fxFired: false, pos: pos.clone(), yaw };
    return { comboStep };
  }

  spawnWoodChips(x: number, y: number, z: number, cactus = false, count = 12): void {
    const colors = cactus ? [0x4f9e5a, 0x6cc26e, 0x3b7f44, 0xff6b9a] : [0xb97a3e, 0xd8a86a, 0x8a5a2b, 0xe8c488];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 3.0;
      this.emit(
        x + (Math.random() - 0.5) * 0.45,
        y + 0.75 + Math.random() * 0.55,
        z + (Math.random() - 0.5) * 0.45,
        Math.cos(a) * spd,
        2.5 + Math.random() * 3.2,
        Math.sin(a) * spd,
        15,
        0.48 + Math.random() * 0.25,
        0.8 + Math.random() * 0.6,
        colors[i % colors.length],
        11,
        false,
        'chip',
      );
    }
  }

  /** Sanft herabsegelnde Blätter aus der Baumkrone nach jedem Axtschlag! */
  spawnCanopyLeaves(x: number, y: number, z: number, snow = false, count = 11): void {
    const colors = snow ? [0xe8f4ff, 0xcbe2f4, 0x568268, 0xffffff] : [0x5ea844, 0x7bc252, 0x488a36, 0x99cc56];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.4 + Math.random() * 1.4;
      this.emit(
        x + Math.cos(a) * r,
        y + 2.6 + Math.random() * 1.4,
        z + Math.sin(a) * r,
        Math.cos(a) * (0.4 + Math.random() * 0.8),
        0.3 + Math.random() * 0.6,
        Math.sin(a) * (0.4 + Math.random() * 0.8),
        1.7,
        1.15 + Math.random() * 0.65,
        0.95 + Math.random() * 0.55,
        colors[i % colors.length],
        4.5,
        false,
        'leaf',
      );
    }
  }

  /** Staubwolke entlang der Aufpralllinie eines gefällten Baumes. */
  spawnTreeFallDust(x: number, y: number, z: number, dirX: number, dirZ: number): void {
    for (let i = 0; i < 14; i++) {
      const dist = 0.8 + (i / 14) * 3.8;
      const spread = (Math.random() - 0.5) * 1.1;
      const px = x + dirX * dist - dirZ * spread;
      const pz = z + dirZ * dist + dirX * spread;
      this.emit(
        px,
        y + 0.18,
        pz,
        -dirZ * spread * 1.6 + (Math.random() - 0.5) * 0.8,
        0.8 + Math.random() * 1.1,
        dirX * spread * 1.6 + (Math.random() - 0.5) * 0.8,
        1.8,
        0.55 + Math.random() * 0.25,
        1.05 + Math.random() * 0.55,
        0xdfd4bc,
        0,
        true,
        'sphere',
      );
    }
  }

  /** Farbige Gel-Tröpfchen wenn ein Schleim getroffen oder besiegt wird! */
  spawnGelBurst(x: number, y: number, z: number, color: number, count = 16): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 3.4;
      this.emit(
        x + (Math.random() - 0.5) * 0.35,
        y + 0.45 + Math.random() * 0.3,
        z + (Math.random() - 0.5) * 0.35,
        Math.cos(a) * spd,
        2.4 + Math.random() * 3.6,
        Math.sin(a) * spd,
        14,
        0.42 + Math.random() * 0.28,
        0.72 + Math.random() * 0.65,
        i % 4 === 0 ? 0xffffff : color,
        6,
        false,
        'sphere',
      );
    }
  }

  spawnWaterSplash(x: number, y: number, z: number, count = 8, power = 1): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (0.9 + Math.random() * 1.6) * power;
      this.emit(
        x + (Math.random() - 0.5) * 0.25,
        y,
        z + (Math.random() - 0.5) * 0.25,
        Math.cos(a) * spd,
        (1.8 + Math.random() * 1.8) * power,
        Math.sin(a) * spd,
        12,
        0.34 + Math.random() * 0.18,
        0.52 + Math.random() * 0.38,
        i % 2 === 0 ? 0xffffff : 0x9ee8ff,
        0,
        false,
        'sphere',
      );
    }
  }

  spawnWaterRipple(x: number, y: number, z: number, maxScale = 3.2): void {
    const r = this.ripples.find((q) => q.t <= 0) ?? this.ripples[0];
    r.t = 0.001;
    r.dur = 0.65;
    r.maxScale = maxScale;
    r.mesh.position.set(x, y, z);
    r.mesh.scale.setScalar(0.5);
    r.mat.opacity = 0.72;
    r.mesh.visible = true;
  }

  spawnDirt(x: number, y: number, z: number): void {
    const colors = [0x7a5230, 0x5c3c20, 0x996b42, 0x6ba84f];
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.2;
      this.emit(
        x + (Math.random() - 0.5) * 0.35,
        y + 0.12,
        z + (Math.random() - 0.5) * 0.35,
        Math.cos(a) * spd,
        3.2 + Math.random() * 2.6,
        Math.sin(a) * spd,
        15,
        0.45 + Math.random() * 0.25,
        0.75 + Math.random() * 0.55,
        colors[i % colors.length],
        8,
        false,
        i % 3 !== 0 ? 'chip' : 'sphere',
      );
    }
  }

  spawnSparks(x: number, y: number, z: number, color = 0xffe46b, count = 10): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 3.2;
      this.emit(
        x,
        y + 0.5,
        z,
        Math.cos(a) * spd,
        2.0 + Math.random() * 3.2,
        Math.sin(a) * spd,
        10,
        0.3 + Math.random() * 0.2,
        0.65 + Math.random() * 0.5,
        i % 3 === 0 ? 0xffffff : color,
        12,
        false,
        'chip',
      );
    }
  }

  private spawnDustRing(pos: THREE.Vector3, count: number, speed: number, scale: number, color = 0xf0ead6): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const s = speed * (0.7 + Math.random() * 0.5);
      this.emit(
        pos.x + Math.cos(a) * 0.2,
        pos.y + 0.1,
        pos.z + Math.sin(a) * 0.2,
        Math.cos(a) * s,
        0.7 + Math.random() * 0.9,
        Math.sin(a) * s,
        2.2,
        0.35 + Math.random() * 0.15,
        scale * (0.8 + Math.random() * 0.4),
        color,
        0,
        true,
        'sphere',
      );
    }
  }

  private spawnFootstepVfx(pos: THREE.Vector3, yaw: number, side: number, surface: SurfaceKind): void {
    const rx = Math.cos(yaw) * side * 0.18;
    const rz = -Math.sin(yaw) * side * 0.18;
    const bx = -Math.sin(yaw);
    const bz = -Math.cos(yaw);
    if (surface === 'water') {
      this.spawnWaterSplash(pos.x + rx, pos.y + 0.1, pos.z + rz, 5, 0.72);
      this.spawnWaterRipple(pos.x + rx, pos.y + 0.12, pos.z + rz, 2.7);
      return;
    }
    if (surface === 'snow' || surface === 'sand') {
      this.spawnFootprint(pos.x + rx, pos.y + 0.025, pos.z + rz, yaw, surface);
    }
    const col = SURFACE_DUST[surface];
    const count = surface === 'snow' ? 3 : 2;
    for (let i = 0; i < count; i++) {
      this.emit(
        pos.x + rx + bx * 0.15,
        pos.y + 0.08,
        pos.z + rz + bz * 0.15,
        bx * (0.7 + Math.random() * 0.7) + (Math.random() - 0.5) * 0.6,
        0.65 + Math.random() * 0.55,
        bz * (0.7 + Math.random() * 0.7) + (Math.random() - 0.5) * 0.6,
        1.8,
        0.3 + Math.random() * 0.14,
        (surface === 'snow' ? 0.75 : 0.62) + Math.random() * 0.35,
        col,
        0,
        true,
        'sphere',
      );
    }
  }

  private spawnFootprint(x: number, y: number, z: number, yaw: number, surface: SurfaceKind): void {
    const f = this.footprints[this.footprintIdx];
    this.footprintIdx = (this.footprintIdx + 1) % this.footprints.length;
    f.mesh.position.set(x, y, z);
    f.mesh.rotation.y = yaw;
    f.mat.color.setHex(surface === 'snow' ? 0x8ea4be : 0x9c7948);
    f.mat.opacity = surface === 'snow' ? 0.42 : 0.36;
    f.mesh.visible = true;
    f.life = 14;
    f.maxLife = 14;
  }

  private spawnClimbCrumble(pos: THREE.Vector3, yaw: number, side: number): void {
    const fx = Math.sin(yaw) * 0.28;
    const fz = Math.cos(yaw) * 0.28;
    const rx = Math.cos(yaw) * side * 0.22;
    const rz = -Math.sin(yaw) * side * 0.22;
    for (let i = 0; i < 3; i++) {
      this.emit(
        pos.x + fx + rx,
        pos.y + 0.9 + Math.random() * 0.35,
        pos.z + fz + rz,
        (Math.random() - 0.5) * 0.7 - fx * 0.6,
        0.2 + Math.random() * 0.5,
        (Math.random() - 0.5) * 0.7 - fz * 0.6,
        11,
        0.42 + Math.random() * 0.2,
        0.45 + Math.random() * 0.3,
        i === 0 ? 0xc8c0b2 : 0x8e8678,
        9,
        false,
        'chip',
      );
    }
  }

  private spawnSlashArc(pos: THREE.Vector3, yaw: number, dir: number, spin: boolean, comboStep: number): void {
    const s = this.slashes.find((x) => x.t <= 0) ?? this.slashes[0];
    s.t = 0.001;
    s.dur = spin ? 0.32 : 0.20;
    s.baseYaw = yaw;
    s.dir = dir;
    s.spin = spin;
    s.mesh.geometry = spin ? this.spinSlashGeo : this.slashGeo;
    s.mat.color.setHex(spin ? 0xffe885 : comboStep === 1 ? 0xd8f8ff : 0xf2fdff);
    s.mesh.position.set(pos.x, pos.y + 0.88, pos.z);
    s.mesh.rotation.set(spin ? 0 : dir > 0 ? 0.14 : -0.14, yaw + (spin ? 0 : dir * 0.55), spin ? 0 : dir * 0.18);
    s.mesh.scale.setScalar(spin ? 0.45 : 1.0);
    s.mat.opacity = spin ? 0.92 : 0.85;
    s.mesh.visible = true;
  }

  private emit(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    grav: number, life: number, scale: number,
    color: number, spin: number, grow: boolean, shape: 'sphere' | 'chip' | 'leaf',
  ): void {
    const p = this.particles[this.particleIdx];
    this.particleIdx = (this.particleIdx + 1) % this.particles.length;
    p.mesh.geometry = shape === 'chip' ? this.chipGeo : shape === 'leaf' ? this.leafGeo : this.sphereGeo;
    p.mesh.position.set(x, y, z);
    p.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    p.mesh.scale.setScalar(scale);
    p.mat.color.setHex(color);
    p.mat.opacity = grow ? 0.72 : 1;
    p.mesh.visible = true;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.grav = grav;
    p.life = life; p.maxLife = life;
    p.baseScale = scale;
    p.spin = spin;
    p.grow = grow;
    p.flutter = shape === 'leaf';
  }

  update(dt: number, hero: THREE.Group & { userData: HeroParts }, inp: HeroAnimInput): void {
    const u = hero.userData;
    const { body, torso, head, legs, knees, arms, elbows, hand, tail, cape, glider, eyes } = u;
    const climbing = !!inp.climbing;
    const gliding = !!inp.gliding;
    const surface: SurfaceKind = inp.surface ?? 'grass';
    const turnRate = inp.turnRate ?? 0;
    const slopePitch = inp.slopePitch ?? 0;

    if (this.comboResetT > 0) {
      this.comboResetT -= dt;
      if (this.comboResetT <= 0) this.swordCombo = 0;
    }

    // 1. Weiche Übergänge für alle Bewegungszustände
    const kMove = Math.min(1, dt * 12);
    this.moveBlend = lerp(this.moveBlend, inp.moving && !inp.air && !climbing ? 1 : 0, kMove);
    this.runBlend = lerp(this.runBlend, inp.moving && inp.run && !inp.air && !climbing ? 1 : 0, Math.min(1, dt * 9));
    this.airBlend = lerp(this.airBlend, inp.air && !climbing && !gliding ? 1 : 0, Math.min(1, dt * 14));
    this.climbBlend = lerp(this.climbBlend, climbing ? 1 : 0, Math.min(1, dt * 14));
    this.glideBlend = lerp(this.glideBlend, gliding ? 1 : 0, Math.min(1, dt * 12));

    this.bankSmooth = lerp(this.bankSmooth, clamp(turnRate * 0.085, -0.32, 0.32), Math.min(1, dt * 10));
    this.slopeSmooth = lerp(this.slopeSmooth, clamp(slopePitch, -0.32, 0.38), Math.min(1, dt * 9));
    this.accelSmooth = lerp(this.accelSmooth, clamp((inp.accelForward ?? 0) * 0.018, -0.18, 0.22), Math.min(1, dt * 8));
    this.tailLag = lerp(this.tailLag, clamp(-turnRate * 0.14, -0.55, 0.55), Math.min(1, dt * 7));

    // Lebendiges neugieriges Umschauen beim Stehen (nie starr wie eine Statue!)
    if (!inp.moving && !inp.air && !climbing) {
      this.idleTime += dt;
      if (this.idleGlanceT > 0) {
        this.idleGlanceT -= dt;
      } else {
        this.idleGlanceWait -= dt;
        if (this.idleGlanceWait <= 0) {
          this.idleGlanceT = 1.6 + Math.random() * 1.1;
          this.idleGlanceWait = 3.2 + Math.random() * 3.4;
          this.idleGlanceYaw = (Math.random() - 0.5) * 0.72;
          this.idleGlancePitch = (Math.random() - 0.42) * 0.26;
        }
      }
    } else {
      this.idleTime = 0;
      this.idleGlanceT = 0;
    }
    const glanceBlend = this.idleGlanceT > 0 ? Math.sin(clamp01(this.idleGlanceT / 1.8) * Math.PI) : 0;
    const targetLookYaw = Math.abs(inp.lookAtYaw ?? 0) > 0.05 ? (inp.lookAtYaw ?? 0) : this.idleGlanceYaw * glanceBlend;
    const targetLookPitch = Math.abs(inp.lookAtYaw ?? 0) > 0.05 ? (inp.lookAtPitch ?? 0) : this.idleGlancePitch * glanceBlend;
    this.lookYawSmooth = lerp(this.lookYawSmooth, clamp(targetLookYaw, -0.68, 0.68), Math.min(1, dt * 6));
    this.lookPitchSmooth = lerp(this.lookPitchSmooth, clamp(targetLookPitch, -0.32, 0.36), Math.min(1, dt * 6));

    // 2. Kontinuierliche Schritt- & Kletterphase + Oberflächen-Partikel
    if (this.moveBlend > 0.02) {
      const rate = lerp(9.4, 14.6, this.runBlend) * Math.max(0.55, inp.speedRatio);
      this.walkPhase += dt * rate;
      const stepHalf = Math.floor(this.walkPhase / Math.PI);
      if (stepHalf !== this.prevStep) {
        this.prevStep = stepHalf;
        if (!inp.air && !climbing && this.moveBlend > 0.52 && (surface === 'water' || surface === 'snow' || this.runBlend > 0.25 || stepHalf % 2 === 0)) {
          this.spawnFootstepVfx(hero.position, hero.rotation.y, stepHalf % 2 === 0 ? -1 : 1, surface);
        }
      }
    }

    // Brems-/Wendestaub bei abruptem Richtungswechsel
    this.skidCd = Math.max(0, this.skidCd - dt);
    if (inp.skidding && !inp.air && !climbing && this.skidCd <= 0) {
      this.skidCd = 0.09;
      this.spawnFootstepVfx(hero.position, hero.rotation.y, Math.random() > 0.5 ? 1 : -1, surface);
    }

    // Kletter-Zyklus & kleine bröckelnde Steinchen
    if (climbing) {
      const cSpd = inp.climbSpeed ?? 0;
      if (Math.abs(cSpd) > 0.08) {
        this.climbPhase += dt * cSpd * 4.4;
        const cStep = Math.floor(this.climbPhase / Math.PI);
        if (cStep !== this.prevClimbStep) {
          this.prevClimbStep = cStep;
          this.spawnClimbCrumble(hero.position, hero.rotation.y, cStep % 2 === 0 ? -1 : 1);
        }
      }
    }

    // Gleitschirm-Windstreifen an den Flügelspitzen
    this.glideWindCd = Math.max(0, this.glideWindCd - dt);
    if (gliding && this.glideWindCd <= 0) {
      this.glideWindCd = 0.13;
      const side = Math.random() > 0.5 ? 1 : -1;
      const yaw = hero.rotation.y;
      const wx = hero.position.x + Math.cos(yaw) * side * 1.12 - Math.sin(yaw) * 0.4;
      const wz = hero.position.z - Math.sin(yaw) * side * 1.12 - Math.cos(yaw) * 0.4;
      this.emit(wx, hero.position.y + 2.1, wz, -Math.sin(yaw) * 1.4, 0.15, -Math.cos(yaw) * 1.4, 0.2, 0.34, 0.46, 0xf2fbff, 0, true, 'sphere');
    }

    // 3. Squash & Stretch Feder
    const springK = 155;
    const damp = 14;
    this.squashVel += (-springK * this.squash - damp * this.squashVel) * dt;
    this.squash += this.squashVel * dt;
    if (Math.abs(this.squash) < 0.001 && Math.abs(this.squashVel) < 0.001) {
      this.squash = 0;
      this.squashVel = 0;
    }
    const sxz = 1 - this.squash * 0.44;
    body.scale.set(sxz, 1 + this.squash, sxz);

    // 4. Beine & Knie (Boden mit echtem Waten & Gewichtsverlagerung → Luft mit Vor-Landungs-Streckung → Klettern → Gleiten)
    const s0 = Math.sin(this.walkPhase);
    const c0 = Math.cos(this.walkPhase);
    const wading = surface === 'water' && !inp.air && !climbing ? 1 : 0;
    const strideAmp = lerp(0.58, 0.98, this.runBlend) * this.moveBlend;
    const liftKnee = (lerp(0.58, 1.12, this.runBlend) + wading * 0.38) * this.moveBlend;
    const trailKnee = lerp(0.16, 0.36, this.runBlend) * this.moveBlend;

    // Sanftes entspanntes Standbein-Spielbein im Stand
    const idleShift = Math.sin(inp.t * 0.72) * clamp01(this.idleTime / 2.5);
    const idleIdleMask = (1 - this.moveBlend) * (1 - this.airBlend) * (1 - this.climbBlend) * (1 - this.glideBlend);

    let leg0x = -s0 * strideAmp + Math.max(0, idleShift) * 0.06 * idleIdleMask;
    let leg1x = s0 * strideAmp + Math.max(0, -idleShift) * 0.06 * idleIdleMask;
    let knee0x = Math.max(0, c0) * liftKnee + Math.max(0, s0) * trailKnee + Math.max(0, idleShift) * 0.1 * idleIdleMask;
    let knee1x = Math.max(0, -c0) * liftKnee + Math.max(0, -s0) * trailKnee + Math.max(0, -idleShift) * 0.1 * idleIdleMask;

    // Sprung-/Fall-Beinpose (Antizipation → Scheitelpunkt → natürliche Vor-Landungs-Beinstreckung!)
    const rise = clamp01((inp.vy + 2) / 10);
    const preLand = inp.vy < -1.5 && (inp.groundDist ?? 9) < 1.85 ? clamp01(1 - (inp.groundDist ?? 9) / 1.85) : 0;
    const airLeg0 = lerp(lerp(-0.22, -0.82, rise), -0.08, preLand * 0.75);
    const airLeg1 = lerp(lerp(0.22, 0.44, rise), 0.06, preLand * 0.75);
    const airKnee0 = lerp(lerp(0.45, 1.16, rise), 0.22, preLand * 0.8);
    const airKnee1 = lerp(lerp(0.32, 0.52, rise), 0.22, preLand * 0.8);

    leg0x = lerp(leg0x, airLeg0, this.airBlend);
    leg1x = lerp(leg1x, airLeg1, this.airBlend);
    knee0x = lerp(knee0x, airKnee0, this.airBlend);
    knee1x = lerp(knee1x, airKnee1, this.airBlend);

    // Kletter-Beinpose (abwechselndes Hochziehen der Knie gegen die Wand)
    const cs = Math.sin(this.climbPhase);
    const climbLeg0 = -0.58 - cs * 0.55;
    const climbLeg1 = -0.58 + cs * 0.55;
    const climbKnee0 = 0.78 + Math.max(0, cs) * 0.65;
    const climbKnee1 = 0.78 + Math.max(0, -cs) * 0.65;
    leg0x = lerp(leg0x, climbLeg0, this.climbBlend);
    leg1x = lerp(leg1x, climbLeg1, this.climbBlend);
    knee0x = lerp(knee0x, climbKnee0, this.climbBlend);
    knee1x = lerp(knee1x, climbKnee1, this.climbBlend);

    // Gleitschirm-Beinpose (locker im Wind baumelnd)
    const gSway = Math.sin(inp.t * 3.6) * 0.12;
    leg0x = lerp(leg0x, 0.34 + gSway, this.glideBlend);
    leg1x = lerp(leg1x, 0.18 - gSway, this.glideBlend);
    knee0x = lerp(knee0x, 0.42 + gSway * 0.5, this.glideBlend);
    knee1x = lerp(knee1x, 0.52 - gSway * 0.5, this.glideBlend);

    // 5. Körper-Wippen, echte Hüft-Gewichtsverlagerung, Kurvenneigung, Hang-Ausrichtung & Kopf-Look-At
    const groundBob = Math.abs(s0) * lerp(0.055, 0.118, this.runBlend) * this.moveBlend * (1 - this.airBlend) * (1 - this.climbBlend) * (1 - this.glideBlend);
    const idleFactor = (1 - this.moveBlend) * (1 - this.airBlend) * (1 - this.climbBlend) * (1 - this.glideBlend);
    const breath = Math.sin(inp.t * 2.4) * 0.016 * idleFactor;
    let bodyY = groundBob + breath + Math.sin(this.climbPhase * 2) * 0.035 * this.climbBlend + Math.sin(inp.t * 3.2) * 0.04 * this.glideBlend;
    // Sanfte seitliche Gewichtsverlagerung über das Standbein (Laufen + entspanntes Stehen)
    const bodyX = (-c0 * lerp(0.034, 0.018, this.runBlend) * this.moveBlend + idleShift * 0.028 * idleFactor) * (1 - this.airBlend) * (1 - this.climbBlend);
    let bodyRotY = 0;

    // Banking beim Laufen + Gleiten!
    const bankAmt = this.bankSmooth * (this.moveBlend * 0.75 + this.glideBlend * 1.45);
    const bodyRoll = c0 * lerp(0.034, 0.058, this.runBlend) * this.moveBlend * (1 - this.airBlend) + idleShift * 0.022 * idleFactor - bankAmt;

    // Oberkörper neigt sich bei Beschleunigung/Bergauf vor, beim Abbremsen leicht zurück!
    const skidLean = inp.skidding && !inp.air ? -0.18 : 0;
    let torsoX =
      (lerp(0.08, 0.25, this.runBlend) + this.slopeSmooth * 0.52 + skidLean) * this.moveBlend +
      this.accelSmooth * (1 - this.climbBlend) * (1 - this.glideBlend) +
      clamp(-inp.vy * 0.025, -0.14, 0.18) * this.airBlend;
    torsoX = lerp(torsoX, 0.22, this.climbBlend);
    torsoX = lerp(torsoX, 0.18 + Math.sin(inp.t * 2.8) * 0.04, this.glideBlend);

    let torsoY = -s0 * lerp(0.12, 0.22, this.runBlend) * this.moveBlend * (1 - this.airBlend);
    torsoY = lerp(torsoY, cs * 0.22, this.climbBlend);
    torsoY = lerp(torsoY, 0, this.glideBlend);

    let torsoZ = -c0 * lerp(0.035, 0.055, this.runBlend) * this.moveBlend * (1 - this.airBlend) - bankAmt * 0.45;
    torsoZ = lerp(torsoZ, -cs * 0.08, this.climbBlend);

    // Kopf hält Blick stabil, schaut neugierig zu nahen Zielen (Look-At) oder nach oben beim Klettern
    let headX =
      -torsoX * 0.55 +
      Math.sin(inp.t * 2.4 - 0.5) * 0.025 * idleFactor -
      Math.abs(s0) * 0.04 * this.runBlend +
      this.lookPitchSmooth * (1 - this.climbBlend);
    headX = lerp(headX, -0.46, this.climbBlend);
    headX = lerp(headX, -0.12, this.glideBlend);

    let headY =
      -torsoY * 0.48 +
      Math.sin(inp.t * 0.85) * 0.08 * idleFactor +
      this.lookYawSmooth * (1 - this.climbBlend * 0.7);
    let headZ = Math.sin(inp.t * 1.45) * 0.04 * idleFactor + this.lookYawSmooth * 0.14 * idleFactor - bodyRoll * 0.48;

    // 6. Arme & Ellbogen mit natürlichem Pendel-Follow-Through (Unterarm schwingt leicht verzögert nach!)
    const armAmp = lerp(0.52, 0.98, this.runBlend) * this.moveBlend;
    const wadeArmFlare = wading * 0.24 * this.moveBlend;
    const stopFlare = Math.max(0, -this.accelSmooth) * 1.2;
    const idleArmZ = 0.13 + Math.sin(inp.t * 2.4) * 0.028 * idleFactor + wadeArmFlare + stopFlare;
    const runElbow = lerp(-0.42, -1.12, this.runBlend);
    const sLag = Math.sin(this.walkPhase - 0.55);

    let arm0x = lerp(s0 * armAmp, lerp(-1.9, -1.55, rise), this.airBlend);
    let arm0z = lerp(-idleArmZ, -0.52, this.airBlend);
    let elbow0x = lerp(lerp(-0.18, runElbow - Math.max(0, -sLag) * 0.34, this.moveBlend), -0.45, this.airBlend);

    let arm1x: number;
    let arm1z: number;
    let elbow1x: number;
    if (inp.hasTool && !climbing && !gliding) {
      arm1x = lerp(-0.42 + s0 * 0.22 * this.moveBlend, -1.35, this.airBlend);
      arm1z = lerp(0.2 + Math.sin(inp.t * 2.4) * 0.022 * idleFactor + wadeArmFlare * 0.5, 0.48, this.airBlend);
      elbow1x = lerp(-0.45 - this.runBlend * 0.25, -0.5, this.airBlend);
    } else {
      arm1x = lerp(-s0 * armAmp, lerp(-1.9, -1.55, rise), this.airBlend);
      arm1z = lerp(idleArmZ, 0.52, this.airBlend);
      elbow1x = lerp(lerp(-0.18, runElbow - Math.max(0, sLag) * 0.34, this.moveBlend), -0.45, this.airBlend);
    }

    // Kletter-Arme: abwechselnd hoch nach der nächsten Felskante greifen
    if (this.climbBlend > 0.01) {
      const ca0 = -2.05 + cs * 0.72;
      const ca1 = -2.05 - cs * 0.72;
      arm0x = lerp(arm0x, ca0, this.climbBlend);
      arm1x = lerp(arm1x, ca1, this.climbBlend);
      arm0z = lerp(arm0z, -0.24, this.climbBlend);
      arm1z = lerp(arm1z, 0.24, this.climbBlend);
      elbow0x = lerp(elbow0x, -0.55 - Math.max(0, -cs) * 0.5, this.climbBlend);
      elbow1x = lerp(elbow1x, -0.55 - Math.max(0, cs) * 0.5, this.climbBlend);
    }

    // Gleitschirm-Arme: beide Hände halten die hölzerne Griffstange oben fest
    if (this.glideBlend > 0.01) {
      arm0x = lerp(arm0x, -2.78, this.glideBlend);
      arm1x = lerp(arm1x, -2.78, this.glideBlend);
      arm0z = lerp(arm0z, -0.18, this.glideBlend);
      arm1z = lerp(arm1z, 0.18, this.glideBlend);
      elbow0x = lerp(elbow0x, -0.24, this.glideBlend);
      elbow1x = lerp(elbow1x, -0.24, this.glideBlend);
    }

    // Gleitschirm-Objekt geschmeidig aufspannen & im Wind wiegen
    if (glider) {
      const showGlider = this.glideBlend > 0.04;
      glider.visible = showGlider;
      if (showGlider) {
        const pop = easeOut(this.glideBlend);
        glider.scale.set(pop, pop, pop);
        glider.rotation.z = -this.bankSmooth * 0.8 + Math.sin(inp.t * 4.5) * 0.03;
        glider.rotation.x = 0.08 + Math.cos(inp.t * 3.8) * 0.025;
      }
    }

    let handX = 0;
    let handY = 0;
    let handZ = 0;

    // 7. Werkzeug-Animationen (inkl. 3-Schlag-Schwertkombo mit 360°-Wirbelschlag!)
    if (this.action && !climbing && !gliding) {
      const a = this.action;
      a.t += dt;
      const p = a.t / a.dur;
      if (p >= 1) {
        this.action = null;
      } else if (a.kind === 'sword') {
        const isSpin = a.comboStep === 2;
        if (!a.fxFired && p >= (isSpin ? 0.18 : 0.20)) {
          a.fxFired = true;
          this.spawnSlashArc(hero.position, hero.rotation.y, a.dir, isSpin, a.comboStep);
        }
        if (isSpin) {
          // 3. Treffer: Heroischer 360°-Wirbelschlag!
          if (p < 0.18) {
            const k = easeOut(p / 0.18);
            torsoX = lerp(torsoX, 0.25, k);
            bodyY -= 0.10 * k;
            arm1x = lerp(arm1x, -1.45, k);
            arm1z = lerp(arm1z, 1.2, k);
            elbow1x = lerp(elbow1x, -0.2, k);
            knee0x += 0.35 * k;
            knee1x += 0.35 * k;
          } else if (p < 0.74) {
            const k = easeInOut((p - 0.18) / 0.56);
            bodyRotY = k * Math.PI * 2;
            torsoX = 0.32;
            bodyY -= 0.08;
            arm1x = -1.52;
            arm1z = 1.12;
            elbow1x = -0.1;
            arm0x = -0.7;
            arm0z = -0.85;
            handZ = -1.2;
            handX = 0.15;
            knee0x += 0.32;
            knee1x += 0.32;
          } else {
            const k = smooth((p - 0.74) / 0.26);
            torsoX = lerp(0.32, torsoX, k);
            arm1x = lerp(-1.52, arm1x, k);
            arm1z = lerp(1.12, arm1z, k);
            handZ = lerp(-1.2, 0, k);
            handX = lerp(0.15, 0, k);
          }
        } else {
          // 1. & 2. Treffer: Vorhand & Rückhand mit kraftvollem Oberkörper-Schwung
          const d = a.dir;
          if (p < 0.22) {
            const k = easeOut(p / 0.22);
            torsoY = lerp(torsoY, 0.62 * d, k);
            torsoX = lerp(torsoX, -0.08, k);
            arm1x = lerp(arm1x, -1.28, k);
            arm1z = lerp(arm1z, 0.96 * d + (d < 0 ? 0.35 : 0), k);
            elbow1x = lerp(elbow1x, -0.72, k);
            arm0x = lerp(arm0x, -0.58, k);
            arm0z = lerp(arm0z, -0.45, k);
            handZ = lerp(0, -0.92 * d, k);
          } else if (p < 0.52) {
            const k = easeInOut((p - 0.22) / 0.30);
            torsoY = lerp(0.62 * d, -0.74 * d, k);
            torsoX = lerp(-0.08, 0.28, k);
            bodyY -= Math.sin(k * Math.PI) * 0.06;
            arm1x = lerp(-1.28, -1.52, k);
            arm1z = lerp(0.96 * d + (d < 0 ? 0.35 : 0), -0.92 * d + (d < 0 ? 0.35 : 0), k);
            elbow1x = lerp(-0.72, -0.14, k);
            arm0x = lerp(-0.58, 0.48, k);
            arm0z = lerp(-0.45, -0.58, k);
            elbow0x = lerp(elbow0x, -0.62, k);
            handZ = lerp(-0.92 * d, -1.3 * d, k);
            handX = 0.24;
            knee0x += 0.25 * Math.sin(k * Math.PI);
            knee1x += 0.25 * Math.sin(k * Math.PI);
          } else {
            const k = smooth((p - 0.52) / 0.48);
            torsoY = lerp(-0.74 * d, torsoY, k);
            torsoX = lerp(0.28, torsoX, k);
            arm1x = lerp(-1.52, arm1x, k);
            arm1z = lerp(-0.92 * d + (d < 0 ? 0.35 : 0), arm1z, k);
            elbow1x = lerp(-0.14, elbow1x, k);
            arm0x = lerp(0.48, arm0x, k);
            arm0z = lerp(-0.58, arm0z, k);
            handZ = lerp(-1.3 * d, 0, k);
            handX = lerp(0.24, 0, k);
          }
          headY = -torsoY * 0.55;
        }
      } else if (a.kind === 'axe') {
        if (p < 0.34) {
          const k = easeOut(p / 0.34);
          torsoX = lerp(torsoX, -0.24, k);
          torsoY = lerp(torsoY, 0.42, k);
          bodyY += 0.05 * k;
          arm1x = lerp(arm1x, -2.62, k);
          arm1z = lerp(arm1z, 0.35, k);
          elbow1x = lerp(elbow1x, -0.55, k);
          arm0x = lerp(arm0x, -2.02, k);
          arm0z = lerp(arm0z, 0.54, k);
          elbow0x = lerp(elbow0x, -0.65, k);
          handX = lerp(0, -0.38, k);
        } else if (p < 0.58) {
          const k = easeInOut((p - 0.34) / 0.24);
          torsoX = lerp(-0.24, 0.48, k);
          torsoY = lerp(0.42, -0.32, k);
          bodyY -= 0.09 * k;
          arm1x = lerp(-2.62, -0.42, k);
          arm1z = lerp(0.35, -0.2, k);
          elbow1x = lerp(-0.55, -0.1, k);
          arm0x = lerp(-2.02, -0.55, k);
          arm0z = lerp(0.54, 0.25, k);
          elbow0x = lerp(-0.65, -0.25, k);
          handX = lerp(-0.38, 0.48, k);
          knee0x += 0.38 * k;
          knee1x += 0.38 * k;
          if (!a.fxFired && k > 0.65) {
            a.fxFired = true;
            this.squash = -0.14;
          }
        } else {
          const k = smooth((p - 0.58) / 0.42);
          torsoX = lerp(0.48, torsoX, k);
          torsoY = lerp(-0.32, torsoY, k);
          bodyY -= 0.09 * (1 - k);
          arm1x = lerp(-0.42, arm1x, k);
          arm1z = lerp(-0.2, arm1z, k);
          elbow1x = lerp(-0.1, elbow1x, k);
          arm0x = lerp(-0.55, arm0x, k);
          arm0z = lerp(0.25, arm0z, k);
          elbow0x = lerp(-0.25, elbow0x, k);
          handX = lerp(0.48, 0, k);
          knee0x += 0.38 * (1 - k);
          knee1x += 0.38 * (1 - k);
        }
        headX = -torsoX * 0.45;
      } else if (a.kind === 'bow') {
        // Bogen spannen (Zielen) → Sehne loslassen → Rückschwung!
        if (p < 0.42) {
          const k = easeOut(p / 0.42);
          torsoY = lerp(torsoY, -0.45, k);
          torsoX = lerp(torsoX, -0.05, k);
          arm1x = lerp(arm1x, -1.55, k);
          arm1z = lerp(arm1z, 0.12, k);
          elbow1x = lerp(elbow1x, -0.08, k);
          arm0x = lerp(arm0x, -1.45, k);
          arm0z = lerp(arm0z, 0.65, k);
          elbow0x = lerp(elbow0x, -1.35, k);
        } else if (p < 0.68) {
          const k = easeOut((p - 0.42) / 0.26);
          torsoY = lerp(-0.45, -0.25, k);
          arm1x = -1.55;
          arm1z = 0.12;
          elbow1x = -0.08;
          arm0x = lerp(-1.45, -1.05, k);
          arm0z = lerp(0.65, -0.55, k);
          elbow0x = lerp(-1.35, -0.35, k);
        } else {
          const k = smooth((p - 0.68) / 0.32);
          torsoY = lerp(-0.25, torsoY, k);
          arm1x = lerp(-1.55, arm1x, k);
          arm1z = lerp(0.12, arm1z, k);
          elbow1x = lerp(-0.08, elbow1x, k);
          arm0x = lerp(-1.05, arm0x, k);
          arm0z = lerp(-0.55, arm0z, k);
          elbow0x = lerp(-0.35, elbow0x, k);
        }
        headY = -torsoY * 0.85;
      } else {
        if (p < 0.32) {
          const k = easeOut(p / 0.32);
          torsoX = lerp(torsoX, 0.56, k);
          torsoY = lerp(torsoY, -0.15, k);
          bodyY -= 0.09 * k;
          knee0x += 0.45 * k;
          knee1x += 0.45 * k;
          arm1x = lerp(arm1x, -0.45, k);
          arm1z = lerp(arm1z, -0.05, k);
          elbow1x = lerp(elbow1x, -0.2, k);
          arm0x = lerp(arm0x, -0.7, k);
          arm0z = lerp(arm0z, 0.35, k);
          elbow0x = lerp(elbow0x, -0.4, k);
          handX = lerp(0, 0.65, k);
        } else if (p < 0.68) {
          const k = easeInOut((p - 0.32) / 0.36);
          torsoX = lerp(0.56, 0.08, k);
          torsoY = lerp(-0.15, 0.48, k);
          bodyY -= 0.09 * (1 - k);
          knee0x += 0.45 * (1 - k);
          knee1x += 0.45 * (1 - k);
          arm1x = lerp(-0.45, -1.7, k);
          arm1z = lerp(-0.05, 0.58, k);
          elbow1x = lerp(-0.2, -0.65, k);
          arm0x = lerp(-0.7, -1.15, k);
          arm0z = lerp(0.35, 0.15, k);
          elbow0x = lerp(-0.4, -0.55, k);
          handX = lerp(0.65, -0.35, k);
          handY = lerp(0, 0.35, k);
        } else {
          const k = smooth((p - 0.68) / 0.32);
          torsoX = lerp(0.08, torsoX, k);
          torsoY = lerp(0.48, torsoY, k);
          arm1x = lerp(-1.7, arm1x, k);
          arm1z = lerp(0.58, arm1z, k);
          elbow1x = lerp(-0.65, elbow1x, k);
          arm0x = lerp(-1.15, arm0x, k);
          arm0z = lerp(0.15, arm0z, k);
          elbow0x = lerp(-0.55, elbow0x, k);
          handX = lerp(-0.35, 0, k);
          handY = lerp(0.35, 0, k);
        }
        headX = -torsoX * 0.4;
      }
    }

    // 8. Treffer-Rückstoß & fröhlicher Sieges-Jubeltanz
    if (this.celebrateT > 0 && !climbing && !gliding) {
      this.celebrateT = Math.max(0, this.celebrateT - dt);
      const u = 1 - this.celebrateT / 1.25;
      const hop = Math.abs(Math.sin(u * Math.PI * 2));
      const fade = Math.min(1, this.celebrateT * 3);
      bodyY += hop * 0.42 * fade;
      bodyRotY += u * Math.PI * 2;
      arm0x = lerp(arm0x, -2.85 + Math.sin(u * Math.PI * 6) * 0.22, fade);
      arm1x = lerp(arm1x, -2.85 - Math.sin(u * Math.PI * 6) * 0.22, fade);
      arm0z = lerp(arm0z, -0.42, fade);
      arm1z = lerp(arm1z, 0.42, fade);
      elbow0x = lerp(elbow0x, -0.2, fade);
      elbow1x = lerp(elbow1x, -0.2, fade);
      headX = lerp(headX, -0.25, fade);
    }
    if (this.hurtT > 0) {
      this.hurtT = Math.max(0, this.hurtT - dt);
      const hk = Math.sin((this.hurtT / 0.34) * Math.PI);
      torsoX -= hk * 0.45;
      headX -= hk * 0.2;
      arm0x -= hk * 0.6;
      arm1x -= hk * 0.6;
    }

    // 9. Transformationen anwenden
    body.position.x = bodyX;
    body.position.y = bodyY;
    body.rotation.y = bodyRotY;
    body.rotation.z = bodyRoll;

    legs[0].rotation.x = leg0x;
    legs[1].rotation.x = leg1x;
    knees[0].rotation.x = knee0x;
    knees[1].rotation.x = knee1x;

    torso.rotation.set(torsoX, torsoY, torsoZ);
    head.rotation.set(headX, headY, headZ);

    arms[0].rotation.set(arm0x, 0, arm0z);
    arms[1].rotation.set(arm1x, 0, arm1z);
    elbows[0].rotation.x = elbow0x;
    elbows[1].rotation.x = elbow1x;
    hand.rotation.set(handX, handY, handZ);

    // Schwanz & Umhang mit realistischer Trägheit (Kurven-Schwung + Wind-Flattern)
    if (tail) {
      const wagRate = lerp(3.4, 11.8, this.moveBlend);
      const wagAmp = lerp(0.22, 0.52, this.moveBlend);
      tail.rotation.y = Math.sin(inp.t * wagRate) * wagAmp + this.tailLag;
      tail.rotation.x =
        Math.sin(this.walkPhase * 2) * 0.12 * this.moveBlend +
        this.airBlend * 0.28 +
        this.glideBlend * (0.45 + Math.sin(inp.t * 8.5) * 0.12) -
        this.climbBlend * 0.25;
    }
    cape.rotation.x =
      0.06 +
      this.moveBlend * lerp(0.24, 0.72, this.runBlend) +
      this.airBlend * 0.52 +
      this.glideBlend * 0.85 +
      Math.sin(inp.t * (gliding ? 14 : 9.5)) * (gliding ? 0.14 : 0.08) * (this.moveBlend + this.airBlend + this.glideBlend);
    cape.rotation.z = this.tailLag * 0.45;

    // Blinzeln
    if (this.blinkT > 0) {
      this.blinkT -= dt;
      const b = Math.sin(clamp01(this.blinkT / 0.14) * Math.PI);
      const factor = 1 - b * 0.88;
      for (const e of eyes) e.scale.y = (e.userData.baseSy ?? 1) * factor;
      if (this.blinkT <= 0) {
        for (const e of eyes) e.scale.y = e.userData.baseSy ?? 1;
        this.blinkWait = 2.6 + Math.random() * 2.8;
      }
    } else {
      this.blinkWait -= dt;
      if (this.blinkWait <= 0) this.blinkT = 0.14;
    }

    // 10. Partikel, Wasser-Ringe & Schwertbögen aktualisieren
    this.updateFX(dt);
  }

  private updateFX(dt: number): void {
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.vy -= p.grav * dt;
      if (p.flutter) {
        // Laub segelt sanft hin und her
        p.vy = Math.max(p.vy, -1.1);
        p.mesh.position.x += (p.vx + Math.sin(p.life * 7.5) * 0.65) * dt;
        p.mesh.position.z += (p.vz + Math.cos(p.life * 6.2) * 0.65) * dt;
      } else {
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.z += p.vz * dt;
      }
      p.mesh.position.y += p.vy * dt;
      if (p.spin) {
        p.mesh.rotation.x += p.spin * dt;
        p.mesh.rotation.y += p.spin * 0.7 * dt;
      }
      const u = p.life / p.maxLife;
      if (p.grow) {
        p.mesh.scale.setScalar(p.baseScale * (1 + (1 - u) * 0.95));
        p.mat.opacity = u * 0.65;
      } else {
        p.mesh.scale.setScalar(p.baseScale * Math.min(1, u * 1.6));
        p.mat.opacity = Math.min(1, u * 2);
      }
    }

    for (const r of this.ripples) {
      if (r.t <= 0) continue;
      r.t += dt;
      const u = r.t / r.dur;
      if (u >= 1) {
        r.t = 0;
        r.mesh.visible = false;
        continue;
      }
      r.mesh.scale.setScalar(0.5 + easeOut(u) * r.maxScale);
      r.mat.opacity = (1 - u) * 0.7;
    }

    for (const fp of this.footprints) {
      if (fp.life <= 0) continue;
      fp.life -= dt;
      if (fp.life <= 0) {
        fp.mesh.visible = false;
        continue;
      }
      if (fp.life < 3.5) {
        fp.mat.opacity = (fp.life / 3.5) * 0.38;
      }
    }

    for (const s of this.slashes) {
      if (s.t <= 0) continue;
      s.t += dt;
      const u = s.t / s.dur;
      if (u >= 1) {
        s.t = 0;
        s.mesh.visible = false;
        continue;
      }
      const sweep = easeOut(u);
      if (s.spin) {
        s.mesh.rotation.y = s.baseYaw + sweep * Math.PI * 2.2;
        s.mesh.scale.setScalar(0.45 + sweep * 1.15);
        s.mat.opacity = (1 - u) * 0.88;
      } else {
        s.mesh.rotation.y = s.baseYaw + s.dir * lerp(0.58, -0.68, sweep);
        s.mesh.scale.setScalar(0.88 + sweep * 0.36);
        s.mat.opacity = (1 - u) * 0.82;
      }
    }
  }
}
