import * as THREE from 'three';
import { BIOME_CENTER, AREAS, heightAt } from '../core/layout';
import { getModel, onModelsReady, swapGroupContent } from './models';
import { sfx } from '../ui/sfx';

interface SheepAgent {
  group: THREE.Group;
  head: THREE.Object3D | null;
  legs: THREE.Object3D[];
  hx: number;
  hz: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  state: 'graze' | 'walk';
  timer: number;
  phase: number;
  soundCd: number;
}

interface ChickenAgent {
  group: THREE.Group;
  head: THREE.Object3D | null;
  wings: THREE.Object3D[];
  legs: THREE.Object3D[];
  hx: number;
  hz: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  state: 'peck' | 'walk' | 'scurry';
  timer: number;
  phase: number;
  hop: number;
  soundCd: number;
}

interface MeadowBird {
  group: THREE.Group;
  wings: THREE.Object3D[];
  hx: number;
  hz: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  state: 'sit' | 'fly' | 'return';
  timer: number;
  phase: number;
}

function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/**
 * Friedliche Dorf- & Wiesen-Tierwelt für Lernplanet Koro:
 * - Flauschige Dorf-Schafe, die friedlich grasen, schlendern und neugierig aufschauen
 * - Putzige Dorf-Hühner, die picken, trippeln und kurz aufflattern, wenn man nahe vorbeiläuft
 * - Kleine Wiesen-Singvögel, die im Gras sitzen und bei Annäherung in den Himmel aufflattern!
 */
export class VillageAnimals {
  readonly group = new THREE.Group();
  private sheep: SheepAgent[] = [];
  private chickens: ChickenAgent[] = [];
  private birds: MeadowBird[] = [];
  private maxBirds = 12;
  private sheepCull = 52;
  private chickenCull = 44;
  private birdCull = 58;

  constructor(private canStand: (x: number, z: number, r: number) => boolean) {
    const rng = seeded(614);
    const findFree = (x0: number, z0: number, r: number): [number, number] => {
      if (this.canStand(x0, z0, r)) return [x0, z0];
      for (let ring = 1; ring <= 6; ring++) {
        const dist = ring * 1.1;
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          const nx = x0 + Math.cos(a) * dist;
          const nz = z0 + Math.sin(a) * dist;
          if (this.canStand(nx, nz, r)) return [nx, nz];
        }
      }
      return [x0, z0];
    };

    // 1. Dorf-Schafe (Marktplatz-Wiese, Plus-Wald, Englisch-Land, Deutsch-Dorf)
    const sheepHomes: Array<[number, number]> = [
      [-10.5, 9.5],
      [-7.5, 11.5],
      [9.5, 10.5],
      [BIOME_CENTER.add.x + 11, BIOME_CENTER.add.z + 6],
      [BIOME_CENTER.add.x + 13, BIOME_CENTER.add.z + 9],
      [AREAS[0].center.x + 12, AREAS[0].center.z + 11],
      [AREAS[1].center.x - 11, AREAS[1].center.z + 10],
    ];
    for (const [rx, rz] of sheepHomes) {
      const [hx, hz] = findFree(rx, rz, 0.72);
      const grp = new THREE.Group();
      grp.position.set(hx, heightAt(hx, hz), hz);
      grp.rotation.y = rng() * Math.PI * 2;
      this.group.add(grp);
      const agent: SheepAgent = {
        group: grp,
        head: null,
        legs: [],
        hx,
        hz,
        x: hx,
        z: hz,
        tx: hx,
        tz: hz,
        state: 'graze',
        timer: 1 + rng() * 3.5,
        phase: rng() * 6,
        soundCd: 0,
      };
      this.bindSheep(agent);
      this.sheep.push(agent);
    }

    // 2. Dorf-Hühner (Marktplatz, Plus-Wald, Mal-Wüste, Deutsch-Dorf)
    const chickenHomes: Array<[number, number]> = [
      [5.8, 5.2],
      [7.4, 3.8],
      [-6.5, -5.2],
      [BIOME_CENTER.add.x - 6, BIOME_CENTER.add.z + 10],
      [BIOME_CENTER.add.x - 3, BIOME_CENTER.add.z + 12],
      [BIOME_CENTER.mul.x + 7, BIOME_CENTER.mul.z + 8],
      [BIOME_CENTER.sub.x - 7, BIOME_CENTER.sub.z + 9],
      [AREAS[1].center.x + 8, AREAS[1].center.z + 7],
      [AREAS[0].center.x - 9, AREAS[0].center.z + 8],
    ];
    for (const [rx, rz] of chickenHomes) {
      const [hx, hz] = findFree(rx, rz, 0.45);
      const grp = new THREE.Group();
      grp.position.set(hx, heightAt(hx, hz), hz);
      grp.rotation.y = rng() * Math.PI * 2;
      this.group.add(grp);
      const agent: ChickenAgent = {
        group: grp,
        head: null,
        wings: [],
        legs: [],
        hx,
        hz,
        x: hx,
        z: hz,
        tx: hx,
        tz: hz,
        state: 'peck',
        timer: 0.8 + rng() * 2.5,
        phase: rng() * 6,
        hop: 0,
        soundCd: 0,
      };
      this.bindChicken(agent);
      this.chickens.push(agent);
    }

    // 3. Wiesen-Singvögel (sitzen im Gras & flattern bei Annäherung auf!)
    const birdHomes: Array<[number, number]> = [
      [-8.5, -3.5],
      [8.5, -6.0],
      [-18.0, -14.0],
      [18.0, -15.0],
      [-22.0, -34.0],
      [-36.0, -24.0],
      [22.0, -34.0],
      [-22.0, 24.0],
      [22.0, 24.0],
      [0.0, -48.0],
      [-8.0, 18.0],
      [10.0, 17.0],
    ];
    for (const [rx, rz] of birdHomes) {
      const [hx, hz] = findFree(rx, rz, 0.35);
      const grp = new THREE.Group();
      const y = heightAt(hx, hz);
      grp.position.set(hx, y, hz);
      grp.rotation.y = rng() * Math.PI * 2;
      this.group.add(grp);
      const bird: MeadowBird = {
        group: grp,
        wings: [],
        hx,
        hz,
        x: hx,
        y,
        z: hz,
        vx: 0,
        vy: 0,
        vz: 0,
        state: 'sit',
        timer: 1 + rng() * 3,
        phase: rng() * 6,
      };
      this.bindBird(bird);
      this.birds.push(bird);
    }
  }

  private bindSheep(a: SheepAgent): void {
    const attach = (): boolean => {
      const tpl = getModel('sheep_botw');
      if (!tpl) return false;
      const c = tpl.clone(true);
      c.scale.setScalar(1.05);
      swapGroupContent(a.group, c);
      a.head = c.getObjectByName('head') ?? null;
      a.legs = [0, 1, 2, 3].map((i) => c.getObjectByName(`leg_${i}`)).filter((x): x is THREE.Object3D => !!x);
      return true;
    };
    if (!attach()) onModelsReady(() => attach());
  }

  private bindChicken(a: ChickenAgent): void {
    const attach = (): boolean => {
      const tpl = getModel('chicken_botw');
      if (!tpl) return false;
      const c = tpl.clone(true);
      c.scale.setScalar(1.1);
      swapGroupContent(a.group, c);
      a.head = c.getObjectByName('head') ?? null;
      a.wings = [0, 1].map((i) => c.getObjectByName(`wing_${i}`)).filter((x): x is THREE.Object3D => !!x);
      a.legs = [0, 1].map((i) => c.getObjectByName(`leg_${i}`)).filter((x): x is THREE.Object3D => !!x);
      return true;
    };
    if (!attach()) onModelsReady(() => attach());
  }

  private bindBird(b: MeadowBird): void {
    const attach = (): boolean => {
      const tpl = getModel('meadow_bird');
      if (!tpl) return false;
      const c = tpl.clone(true);
      c.scale.setScalar(1.15);
      swapGroupContent(b.group, c);
      b.wings = [0, 1].map((i) => c.getObjectByName(`wing_${i}`)).filter((x): x is THREE.Object3D => !!x);
      return true;
    };
    if (!attach()) onModelsReady(() => attach());
  }

  /** Meldet Positionen aller sichtbaren Schafe & Hühner für weiche Kontakt-Schatten. */
  forEachShadow(cb: (x: number, z: number, radius: number, lift: number) => void): void {
    for (const s of this.sheep) {
      if (s.group.visible) cb(s.x, s.z, 0.75, 0);
    }
    for (const c of this.chickens) {
      if (c.group.visible) cb(c.x, c.z, 0.34, c.hop * 0.4);
    }
  }

  /** Passt Sichtweite & Anzahl aufflatternder Singvögel an Qualitätsstufe an (Schafe & Hühner bleiben alle da!). */
  setProfile(quality: 'low' | 'med' | 'high', mobile: boolean): void {
    const low = quality === 'low';
    this.sheepCull = low ? 34 : mobile ? 42 : 52;
    this.chickenCull = low ? 28 : mobile ? 36 : 44;
    this.birdCull = low ? 34 : mobile ? 44 : 58;
    this.maxBirds = low ? 4 : mobile ? 7 : this.birds.length;
    for (let i = this.maxBirds; i < this.birds.length; i++) {
      this.birds[i].group.visible = false;
    }
  }

  update(dt: number, t: number, heroPos: THREE.Vector3, visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;

    // 1. Dorf-Schafe
    for (const s of this.sheep) {
      const distHero = Math.hypot(s.x - heroPos.x, s.z - heroPos.z);
      s.group.visible = distHero < this.sheepCull;
      if (!s.group.visible) continue;
      s.soundCd = Math.max(0, s.soundCd - dt);
      s.timer -= dt;

      // Neugierig oder sanft ausweichen, wenn der Held ganz nah kommt
      if (distHero < 2.2) {
        const dx = s.x - heroPos.x, dz = s.z - heroPos.z;
        const l = Math.hypot(dx, dz) || 1;
        s.tx = s.x + (dx / l) * 3.2;
        s.tz = s.z + (dz / l) * 3.2;
        s.state = 'walk';
        s.timer = 1.6;
        if (s.soundCd <= 0) {
          sfx('baa');
          s.soundCd = 6.5;
        }
      } else if (s.timer <= 0) {
        if (s.state === 'graze') {
          s.state = 'walk';
          s.timer = 2.4 + Math.random() * 2.4;
          s.tx = s.hx + (Math.random() - 0.5) * 9;
          s.tz = s.hz + (Math.random() - 0.5) * 9;
        } else {
          s.state = 'graze';
          s.timer = 3.2 + Math.random() * 4.0;
        }
      }

      let walking = false;
      if (s.state === 'walk') {
        const dx = s.tx - s.x, dz = s.tz - s.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.25) {
          const spd = distHero < 2.8 ? 2.1 : 1.05;
          const nx = s.x + (dx / d) * spd * dt;
          const nz = s.z + (dz / d) * spd * dt;
          if (this.canStand(nx, nz, 0.58)) {
            s.x = nx;
            s.z = nz;
            walking = true;
          } else {
            s.state = 'graze';
            s.timer = 2.0;
          }
          const want = Math.atan2(dx, dz);
          let dy = want - s.group.rotation.y;
          dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          s.group.rotation.y += dy * Math.min(1, dt * 5.5);
        } else {
          s.state = 'graze';
          s.timer = 3.0 + Math.random() * 3.0;
        }
      }

      if (walking) s.phase += dt * 7.2;
      s.group.position.set(s.x, heightAt(s.x, s.z) + (walking ? Math.abs(Math.sin(s.phase)) * 0.04 : 0), s.z);
      s.legs.forEach((l, i) => {
        l.rotation.x = walking ? Math.sin(s.phase + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.52 : 0;
      });
      if (s.head) {
        if (walking) {
          s.head.rotation.x = 0.05 + Math.sin(s.phase) * 0.06;
          s.head.rotation.y = 0;
        } else if (distHero < 4.5) {
          // Schaut neugierig zum Helden auf!
          s.head.rotation.x = -0.14;
          s.head.rotation.y = Math.sin(t * 1.4 + s.hx) * 0.25;
        } else {
          // Gemütliches Grasen (Kopf tief ins Gras senken + sanftes Knabbern)
          s.head.rotation.x = 0.52 + Math.sin(t * 5.2 + s.hx) * 0.08;
          s.head.rotation.y = Math.sin(t * 1.1 + s.hz) * 0.14;
        }
      }
    }

    // 2. Dorf-Hühner
    for (const c of this.chickens) {
      const distHero = Math.hypot(c.x - heroPos.x, c.z - heroPos.z);
      c.group.visible = distHero < this.chickenCull;
      if (!c.group.visible) continue;
      c.soundCd = Math.max(0, c.soundCd - dt);
      c.timer -= dt;

      if (distHero < 2.3 && c.state !== 'scurry') {
        const dx = c.x - heroPos.x, dz = c.z - heroPos.z;
        const l = Math.hypot(dx, dz) || 1;
        c.tx = c.x + (dx / l) * 3.6;
        c.tz = c.z + (dz / l) * 3.6;
        c.state = 'scurry';
        c.timer = 1.05;
        c.hop = 0.34;
        if (c.soundCd <= 0) {
          sfx('cluck');
          c.soundCd = 4.5;
        }
      } else if (c.timer <= 0) {
        if (c.state === 'peck') {
          c.state = 'walk';
          c.timer = 1.6 + Math.random() * 2.0;
          c.tx = c.hx + (Math.random() - 0.5) * 7.5;
          c.tz = c.hz + (Math.random() - 0.5) * 7.5;
        } else {
          c.state = 'peck';
          c.timer = 1.8 + Math.random() * 2.6;
        }
      }

      let moving = false;
      if (c.state === 'walk' || c.state === 'scurry') {
        const dx = c.tx - c.x, dz = c.tz - c.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.2) {
          const spd = c.state === 'scurry' ? 3.4 : 1.15;
          const nx = c.x + (dx / d) * spd * dt;
          const nz = c.z + (dz / d) * spd * dt;
          if (this.canStand(nx, nz, 0.32)) {
            c.x = nx;
            c.z = nz;
            moving = true;
          } else {
            c.state = 'peck';
            c.timer = 1.4;
          }
          const want = Math.atan2(dx, dz);
          let dy = want - c.group.rotation.y;
          dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          c.group.rotation.y += dy * Math.min(1, dt * 9);
        } else {
          c.state = 'peck';
          c.timer = 1.8 + Math.random() * 2.0;
        }
      }

      if (moving) c.phase += dt * (c.state === 'scurry' ? 18 : 11);
      c.hop = Math.max(0, c.hop - dt * 0.9);
      const lift = c.state === 'scurry' ? Math.abs(Math.sin(c.phase * 0.6)) * 0.22 + c.hop * 0.5 : 0;
      c.group.position.set(c.x, heightAt(c.x, c.z) + lift, c.z);
      c.legs.forEach((l, i) => {
        l.rotation.x = moving ? Math.sin(c.phase + i * Math.PI) * 0.72 : 0;
      });
      c.wings.forEach((w, i) => {
        const side = i === 0 ? -1 : 1;
        w.rotation.z = c.state === 'scurry' ? side * (0.45 + Math.sin(t * 28) * 0.55) : 0;
      });
      if (c.head) {
        if (c.state === 'peck') {
          const peck = Math.max(0, Math.sin(t * 7.5 + c.hx)) ** 3;
          c.head.rotation.x = peck * 0.72;
        } else {
          c.head.rotation.x = Math.sin(c.phase) * 0.14;
        }
      }
    }

    // 3. Wiesen-Singvögel (sitzen im Gras → flattern bei Annäherung bogenförmig auf!)
    for (let i = 0; i < this.maxBirds && i < this.birds.length; i++) {
      const b = this.birds[i];
      const distHero = Math.hypot(b.x - heroPos.x, b.z - heroPos.z);
      b.group.visible = distHero < this.birdCull;
      if (!b.group.visible) continue;

      if (b.state === 'sit') {
        b.timer -= dt;
        const hop = b.timer < 0.25 ? Math.sin((b.timer / 0.25) * Math.PI) * 0.14 : 0;
        if (b.timer <= 0) b.timer = 1.8 + Math.random() * 2.5;
        b.y = heightAt(b.x, b.z) + hop;
        b.group.position.set(b.x, b.y, b.z);
        b.group.rotation.x = 0;
        b.wings.forEach((w, i) => { w.rotation.z = (i === 0 ? 1 : -1) * 0.62; });

        if (distHero < 5.2) {
          b.state = 'fly';
          b.timer = 4.2;
          const away = Math.atan2(b.x - heroPos.x, b.z - heroPos.z) + (Math.random() - 0.5) * 0.9;
          b.vx = Math.sin(away) * 5.8;
          b.vz = Math.cos(away) * 5.8;
          b.vy = 3.8;
          sfx('flutter');
        }
      } else if (b.state === 'fly') {
        b.timer -= dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        b.vy = Math.max(0.6, b.vy - 1.2 * dt);
        b.group.position.set(b.x, b.y, b.z);
        b.group.rotation.y = Math.atan2(b.vx, b.vz);
        b.group.rotation.x = -0.25;
        const flap = Math.sin(t * 28 + b.phase) * 0.78;
        b.wings.forEach((w, i) => { w.rotation.z = (i === 0 ? 1 : -1) * flap; });
        if (b.timer <= 0) {
          b.state = 'return';
          b.timer = 14;
        }
      } else {
        b.timer -= dt;
        b.group.visible = false;
        if (b.timer <= 0 && Math.hypot(b.hx - heroPos.x, b.hz - heroPos.z) > 10) {
          b.x = b.hx;
          b.z = b.hz;
          b.y = heightAt(b.x, b.z);
          b.state = 'sit';
          b.timer = 2;
        }
      }
    }
  }
}
