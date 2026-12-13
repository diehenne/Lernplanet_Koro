import * as THREE from 'three';
import type { HeroParts } from './characters';

export type ToolAnimKind = 'sword' | 'axe' | 'shovel';

export interface HeroAnimInput {
  moving: boolean;
  run: boolean;
  air: boolean;
  vy: number;
  hasTool: boolean;
  t: number;
  speedRatio: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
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
}

interface SlashArc {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  t: number;
  dur: number;
  baseYaw: number;
  dir: number;
}

interface ActiveAction {
  kind: ToolAnimKind;
  t: number;
  dur: number;
  dir: number;
  fxFired: boolean;
  pos: THREE.Vector3;
  yaw: number;
}

/** Prozedurale Charakter-Animation (Laufen, Rennen, Idle, Sprung, Werkzeuge) + leichtgewichtige Partikel-Effekte. */
export class HeroAnimator {
  readonly fxGroup = new THREE.Group();

  private walkPhase = 0;
  private prevStep = 0;
  private moveBlend = 0;
  private runBlend = 0;
  private airBlend = 0;

  // Elastisches Squash & Stretch (Feder)
  private squash = 0;
  private squashVel = 0;
  private hurtT = 0;

  // Blinzeln
  private blinkWait = 2.6;
  private blinkT = 0;

  // Aktuelle Werkzeug-Aktion
  private action: ActiveAction | null = null;
  private swordCombo = 0;

  // Partikel-Pool & Schwertbogen
  private particles: Particle[] = [];
  private particleIdx = 0;
  private slashes: SlashArc[] = [];
  private sphereGeo = new THREE.SphereGeometry(0.11, 8, 6);
  private chipGeo = new THREE.BoxGeometry(0.14, 0.08, 0.08);
  private slashGeo = new THREE.RingGeometry(0.68, 1.38, 20, 1, -Math.PI / 2 - 0.85, 1.7);

  constructor() {
    this.slashGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 64; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(i % 2 === 0 ? this.sphereGeo : this.chipGeo, mat);
      mesh.visible = false;
      this.fxGroup.add(mesh);
      this.particles.push({ mesh, mat, vx: 0, vy: 0, vz: 0, grav: 12, life: 0, maxLife: 0.4, baseScale: 1, spin: 0, grow: false });
    }
    for (let i = 0; i < 3; i++) {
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
      this.slashes.push({ mesh, mat, t: 0, dur: 0.2, baseYaw: 0, dir: 1 });
    }
  }

  onJump(pos: THREE.Vector3): void {
    this.squash = 0.22;
    this.squashVel = 1.6;
    this.spawnDustRing(pos, 6, 1.6, 0.75);
  }

  onLand(pos: THREE.Vector3, dropHeight: number): void {
    const strength = Math.min(0.28, 0.13 + dropHeight * 0.06);
    this.squash = -strength;
    this.squashVel = -1.2;
    this.spawnDustRing(pos, dropHeight > 1.2 ? 10 : 6, 1.8 + dropHeight * 0.4, 0.8 + dropHeight * 0.15);
  }

  onHurt(): void {
    this.hurtT = 0.34;
    this.squash = -0.16;
    this.squashVel = -1.0;
  }

  startAction(kind: ToolAnimKind, pos: THREE.Vector3, yaw: number): void {
    const dur = kind === 'sword' ? 0.34 : kind === 'axe' ? 0.44 : 0.5;
    let dir = 1;
    if (kind === 'sword') {
      dir = this.swordCombo === 0 ? 1 : -1;
      this.swordCombo = 1 - this.swordCombo;
    }
    this.action = { kind, t: 0, dur, dir, fxFired: false, pos: pos.clone(), yaw };
  }

  spawnWoodChips(x: number, y: number, z: number, cactus = false): void {
    const colors = cactus ? [0x4f9e5a, 0x6cc26e, 0x3b7f44, 0xff6b9a] : [0xb97a3e, 0xd8a86a, 0x8a5a2b, 0x58b848];
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.8 + Math.random() * 2.8;
      this.emit(
        x + (Math.random() - 0.5) * 0.4,
        y + 0.6 + Math.random() * 0.6,
        z + (Math.random() - 0.5) * 0.4,
        Math.cos(a) * spd,
        2.5 + Math.random() * 3.0,
        Math.sin(a) * spd,
        14,
        0.45 + Math.random() * 0.25,
        0.8 + Math.random() * 0.6,
        colors[i % colors.length],
        10,
        false,
        true,
      );
    }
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
        i % 3 !== 0,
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
        true,
      );
    }
  }

  private spawnDustRing(pos: THREE.Vector3, count: number, speed: number, scale: number): void {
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
        0xf0ead6,
        0,
        true,
        false,
      );
    }
  }

  private spawnFootDust(pos: THREE.Vector3, yaw: number, side: number): void {
    const rx = Math.cos(yaw) * side * 0.18;
    const rz = -Math.sin(yaw) * side * 0.18;
    const bx = -Math.sin(yaw);
    const bz = -Math.cos(yaw);
    for (let i = 0; i < 2; i++) {
      this.emit(
        pos.x + rx + bx * 0.15,
        pos.y + 0.08,
        pos.z + rz + bz * 0.15,
        bx * (0.7 + Math.random() * 0.7) + (Math.random() - 0.5) * 0.6,
        0.65 + Math.random() * 0.55,
        bz * (0.7 + Math.random() * 0.7) + (Math.random() - 0.5) * 0.6,
        1.6,
        0.3 + Math.random() * 0.12,
        0.65 + Math.random() * 0.35,
        0xeee8d5,
        0,
        true,
        false,
      );
    }
  }

  private spawnSlashArc(pos: THREE.Vector3, yaw: number, dir: number): void {
    const s = this.slashes.find((x) => x.t <= 0) ?? this.slashes[0];
    s.t = 0.001;
    s.dur = 0.2;
    s.baseYaw = yaw;
    s.dir = dir;
    s.mesh.position.set(pos.x, pos.y + 0.88, pos.z);
    s.mesh.rotation.set(dir > 0 ? 0.14 : -0.14, yaw + dir * 0.55, dir * 0.18);
    s.mesh.scale.setScalar(1.0);
    s.mat.opacity = 0.85;
    s.mesh.visible = true;
  }

  private emit(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    grav: number, life: number, scale: number,
    color: number, spin: number, grow: boolean, chip: boolean,
  ): void {
    const p = this.particles[this.particleIdx];
    this.particleIdx = (this.particleIdx + 1) % this.particles.length;
    p.mesh.geometry = chip ? this.chipGeo : this.sphereGeo;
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
  }

  update(dt: number, hero: THREE.Group & { userData: HeroParts }, inp: HeroAnimInput): void {
    const u = hero.userData;
    const { body, torso, head, legs, knees, arms, elbows, hand, tail, cape, eyes } = u;

    // 1. Weiche Übergänge für Zustand
    const kMove = Math.min(1, dt * 12);
    this.moveBlend = lerp(this.moveBlend, inp.moving && !inp.air ? 1 : 0, kMove);
    this.runBlend = lerp(this.runBlend, inp.moving && inp.run && !inp.air ? 1 : 0, Math.min(1, dt * 9));
    this.airBlend = lerp(this.airBlend, inp.air ? 1 : 0, Math.min(1, dt * 14));

    // 2. Kontinuierliche Schrittphase (kein Sprung beim Wechsel Laufen ↔ Rennen)
    if (this.moveBlend > 0.02) {
      const rate = lerp(9.5, 14.5, this.runBlend) * Math.max(0.55, inp.speedRatio);
      this.walkPhase += dt * rate;
      const stepHalf = Math.floor(this.walkPhase / Math.PI);
      if (stepHalf !== this.prevStep) {
        this.prevStep = stepHalf;
        if (!inp.air && this.moveBlend > 0.55 && (this.runBlend > 0.3 || stepHalf % 2 === 0)) {
          this.spawnFootDust(hero.position, hero.rotation.y, stepHalf % 2 === 0 ? -1 : 1);
        }
      }
    }

    // 3. Squash & Stretch Feder
    const springK = 150;
    const damp = 14;
    this.squashVel += (-springK * this.squash - damp * this.squashVel) * dt;
    this.squash += this.squashVel * dt;
    if (Math.abs(this.squash) < 0.001 && Math.abs(this.squashVel) < 0.001) {
      this.squash = 0;
      this.squashVel = 0;
    }
    const sxz = 1 - this.squash * 0.45;
    body.scale.set(sxz, 1 + this.squash, sxz);

    // 4. Beine & Knie
    const s0 = Math.sin(this.walkPhase);
    const c0 = Math.cos(this.walkPhase);
    const strideAmp = lerp(0.58, 0.96, this.runBlend) * this.moveBlend;
    const liftKnee = lerp(0.58, 1.08, this.runBlend) * this.moveBlend;
    const trailKnee = lerp(0.16, 0.35, this.runBlend) * this.moveBlend;

    // Boden-Beinpose
    let leg0x = -s0 * strideAmp;
    let leg1x = s0 * strideAmp;
    let knee0x = Math.max(0, c0) * liftKnee + Math.max(0, s0) * trailKnee;
    let knee1x = Math.max(0, -c0) * liftKnee + Math.max(0, -s0) * trailKnee;

    // Sprung-/Fall-Beinpose
    const rise = clamp01((inp.vy + 2) / 10);
    const airLeg0 = lerp(-0.25, -0.78, rise);
    const airLeg1 = lerp(0.2, 0.42, rise);
    const airKnee0 = lerp(0.45, 1.12, rise);
    const airKnee1 = lerp(0.32, 0.5, rise);

    leg0x = lerp(leg0x, airLeg0, this.airBlend);
    leg1x = lerp(leg1x, airLeg1, this.airBlend);
    knee0x = lerp(knee0x, airKnee0, this.airBlend);
    knee1x = lerp(knee1x, airKnee1, this.airBlend);

    // 5. Körper-Wippen, Atmen, Oberkörper & Kopf
    const groundBob = Math.abs(s0) * lerp(0.055, 0.115, this.runBlend) * this.moveBlend * (1 - this.airBlend);
    const breath = Math.sin(inp.t * 2.4) * 0.014 * (1 - this.moveBlend) * (1 - this.airBlend);
    let bodyY = groundBob + breath;
    const bodyRoll = c0 * lerp(0.032, 0.058, this.runBlend) * this.moveBlend * (1 - this.airBlend);

    let torsoX = lerp(0.08, 0.24, this.runBlend) * this.moveBlend + Math.max(-0.14, Math.min(0.18, -inp.vy * 0.025)) * this.airBlend;
    let torsoY = -s0 * lerp(0.1, 0.2, this.runBlend) * this.moveBlend * (1 - this.airBlend);
    let torsoZ = -c0 * lerp(0.03, 0.05, this.runBlend) * this.moveBlend * (1 - this.airBlend);

    // Kopf hält Blick gerade und bewegt sich im Stand neugierig
    const idleFactor = (1 - this.moveBlend) * (1 - this.airBlend);
    let headX = -torsoX * 0.55 + Math.sin(inp.t * 2.4 - 0.5) * 0.025 * idleFactor - Math.abs(s0) * 0.04 * this.runBlend;
    let headY = -torsoY * 0.45 + Math.sin(inp.t * 0.85) * 0.11 * idleFactor;
    let headZ = Math.sin(inp.t * 1.45) * 0.045 * idleFactor - bodyRoll * 0.5;

    // 6. Arme & Ellbogen
    const armAmp = lerp(0.5, 0.95, this.runBlend) * this.moveBlend;
    const idleArmZ = 0.13 + Math.sin(inp.t * 2.4) * 0.025 * idleFactor;
    const runElbow = lerp(-0.42, -1.08, this.runBlend);

    let arm0x = lerp(s0 * armAmp, lerp(-1.9, -1.55, rise), this.airBlend);
    let arm0z = lerp(-idleArmZ, -0.52, this.airBlend);
    let elbow0x = lerp(lerp(-0.18, runElbow - Math.max(0, -s0) * 0.25, this.moveBlend), -0.45, this.airBlend);

    let arm1x: number;
    let arm1z: number;
    let elbow1x: number;
    if (inp.hasTool) {
      // Bereite Abenteuer-Haltung mit Werkzeug
      arm1x = lerp(-0.42 + s0 * 0.22 * this.moveBlend, -1.35, this.airBlend);
      arm1z = lerp(0.2 + Math.sin(inp.t * 2.4) * 0.02 * idleFactor, 0.48, this.airBlend);
      elbow1x = lerp(-0.45 - this.runBlend * 0.25, -0.5, this.airBlend);
    } else {
      arm1x = lerp(-s0 * armAmp, lerp(-1.9, -1.55, rise), this.airBlend);
      arm1z = lerp(idleArmZ, 0.52, this.airBlend);
      elbow1x = lerp(lerp(-0.18, runElbow - Math.max(0, s0) * 0.25, this.moveBlend), -0.45, this.airBlend);
    }

    let handX = 0;
    let handY = 0;
    let handZ = 0;

    // 7. Werkzeug-Animationen (Überlagerung mit Ausholen → Schlag → Nachschwung)
    if (this.action) {
      const a = this.action;
      a.t += dt;
      const p = a.t / a.dur;
      if (p >= 1) {
        this.action = null;
      } else if (a.kind === 'sword') {
        if (!a.fxFired && p >= 0.22) {
          a.fxFired = true;
          this.spawnSlashArc(hero.position, hero.rotation.y, a.dir);
        }
        const d = a.dir;
        if (p < 0.24) {
          // Ausholen
          const k = easeOut(p / 0.24);
          torsoY = lerp(torsoY, 0.55 * d, k);
          torsoX = lerp(torsoX, -0.06, k);
          arm1x = lerp(arm1x, -1.25, k);
          arm1z = lerp(arm1z, 0.92 * d + (d < 0 ? 0.35 : 0), k);
          elbow1x = lerp(elbow1x, -0.7, k);
          arm0x = lerp(arm0x, -0.55, k);
          arm0z = lerp(arm0z, -0.45, k);
          handZ = lerp(0, -0.9 * d, k);
        } else if (p < 0.54) {
          // Schneller horizontaler Schwertschwung
          const k = easeInOut((p - 0.24) / 0.3);
          torsoY = lerp(0.55 * d, -0.68 * d, k);
          torsoX = lerp(-0.06, 0.26, k);
          bodyY -= Math.sin(k * Math.PI) * 0.05;
          arm1x = lerp(-1.25, -1.48, k);
          arm1z = lerp(0.92 * d + (d < 0 ? 0.35 : 0), -0.85 * d + (d < 0 ? 0.35 : 0), k);
          elbow1x = lerp(-0.7, -0.15, k);
          arm0x = lerp(-0.55, 0.45, k);
          arm0z = lerp(-0.45, -0.55, k);
          elbow0x = lerp(elbow0x, -0.6, k);
          handZ = lerp(-0.9 * d, -1.25 * d, k);
          handX = 0.22;
          knee0x += 0.22 * Math.sin(k * Math.PI);
          knee1x += 0.22 * Math.sin(k * Math.PI);
        } else {
          // Nachschwung & Rückkehr
          const k = smooth((p - 0.54) / 0.46);
          torsoY = lerp(-0.68 * d, torsoY, k);
          torsoX = lerp(0.26, torsoX, k);
          arm1x = lerp(-1.48, arm1x, k);
          arm1z = lerp(-0.85 * d + (d < 0 ? 0.35 : 0), arm1z, k);
          elbow1x = lerp(-0.15, elbow1x, k);
          arm0x = lerp(0.45, arm0x, k);
          arm0z = lerp(-0.55, arm0z, k);
          handZ = lerp(-1.25 * d, 0, k);
          handX = lerp(0.22, 0, k);
        }
        headY = -torsoY * 0.55;
      } else if (a.kind === 'axe') {
        if (p < 0.34) {
          // Hoch über den Kopf ausholen (beidhändiger Eindruck)
          const k = easeOut(p / 0.34);
          torsoX = lerp(torsoX, -0.2, k);
          torsoY = lerp(torsoY, 0.36, k);
          bodyY += 0.04 * k;
          arm1x = lerp(arm1x, -2.55, k);
          arm1z = lerp(arm1z, 0.32, k);
          elbow1x = lerp(elbow1x, -0.55, k);
          arm0x = lerp(arm0x, -1.95, k);
          arm0z = lerp(arm0z, 0.52, k);
          elbow0x = lerp(elbow0x, -0.65, k);
          handX = lerp(0, -0.35, k);
        } else if (p < 0.58) {
          // Kraftvoller Schlag nach unten
          const k = easeInOut((p - 0.34) / 0.24);
          torsoX = lerp(-0.2, 0.44, k);
          torsoY = lerp(0.36, -0.28, k);
          bodyY -= 0.08 * k;
          arm1x = lerp(-2.55, -0.45, k);
          arm1z = lerp(0.32, -0.18, k);
          elbow1x = lerp(-0.55, -0.12, k);
          arm0x = lerp(-1.95, -0.55, k);
          arm0z = lerp(0.52, 0.25, k);
          elbow0x = lerp(-0.65, -0.25, k);
          handX = lerp(-0.35, 0.45, k);
          knee0x += 0.36 * k;
          knee1x += 0.36 * k;
          if (!a.fxFired && k > 0.7) {
            a.fxFired = true;
            this.squash = -0.1;
          }
        } else {
          // Rückkehr
          const k = smooth((p - 0.58) / 0.42);
          torsoX = lerp(0.44, torsoX, k);
          torsoY = lerp(-0.28, torsoY, k);
          bodyY -= 0.08 * (1 - k);
          arm1x = lerp(-0.45, arm1x, k);
          arm1z = lerp(-0.18, arm1z, k);
          elbow1x = lerp(-0.12, elbow1x, k);
          arm0x = lerp(-0.55, arm0x, k);
          arm0z = lerp(0.25, arm0z, k);
          elbow0x = lerp(-0.25, elbow0x, k);
          handX = lerp(0.45, 0, k);
          knee0x += 0.36 * (1 - k);
          knee1x += 0.36 * (1 - k);
        }
        headX = -torsoX * 0.45;
      } else {
        // Schaufel: Einstechen → Hochwerfen → Zurück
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

    // 8. Treffer-Rückstoß
    if (this.hurtT > 0) {
      this.hurtT = Math.max(0, this.hurtT - dt);
      const hk = Math.sin((this.hurtT / 0.34) * Math.PI);
      torsoX -= hk * 0.45;
      headX -= hk * 0.2;
      arm0x -= hk * 0.6;
      arm1x -= hk * 0.6;
    }

    // 9. Transformationen anwenden
    body.position.y = bodyY;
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

    // Schwanz & Umhang
    if (tail) {
      const wagRate = lerp(3.4, 11.5, this.moveBlend);
      const wagAmp = lerp(0.22, 0.5, this.moveBlend);
      tail.rotation.y = Math.sin(inp.t * wagRate) * wagAmp;
      tail.rotation.x = Math.sin(this.walkPhase * 2) * 0.12 * this.moveBlend + this.airBlend * 0.25;
    }
    cape.rotation.x =
      0.06 +
      this.moveBlend * lerp(0.24, 0.68, this.runBlend) +
      this.airBlend * 0.52 +
      Math.sin(inp.t * 9.5) * 0.08 * (this.moveBlend + this.airBlend);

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

    // 10. Partikel & Schwertbogen aktualisieren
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
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      if (p.spin) {
        p.mesh.rotation.x += p.spin * dt;
        p.mesh.rotation.y += p.spin * 0.7 * dt;
      }
      const u = p.life / p.maxLife;
      if (p.grow) {
        p.mesh.scale.setScalar(p.baseScale * (1 + (1 - u) * 0.9));
        p.mat.opacity = u * 0.65;
      } else {
        p.mesh.scale.setScalar(p.baseScale * Math.min(1, u * 1.6));
        p.mat.opacity = Math.min(1, u * 2);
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
      s.mesh.rotation.y = s.baseYaw + s.dir * lerp(0.55, -0.65, sweep);
      s.mesh.scale.setScalar(0.88 + sweep * 0.32);
      s.mat.opacity = (1 - u) * 0.82;
    }
  }
}
