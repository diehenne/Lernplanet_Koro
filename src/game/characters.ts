import * as THREE from 'three';
import { sharedGrain } from './textures';
import { createBush, createFlower, createFountain, createHouse, createParaglider, createTree } from './nature';
export { createHouse, createCactus, createDeadTree, createTree, createFruitTree, createMushroom, createRock, createMountain, createLily } from './nature';
import { itemById } from '../core/shop';
import type { Op } from '../core/types';
import { applyBotwToon } from './botwShader';
import { AVATAR_MODEL, cloneKorokModel, cloneSimpleModel, getModel, onModelsReady, swapGroupContent } from './models';

export function toon(color: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0, bumpMap: sharedGrain(), bumpScale: 0.45 });
  return applyBotwToon(m, { stylize: 0.28, rim: 0.14 });
}

/** Natürlicher BotW-PBR-Stil ohne harte schwarze Cartoon-Konturen. */
export function outline<T extends THREE.Object3D>(root: T): T {
  return root;
}

/** Backt eine weiche Verschattung (unten dunkler, oben heller) in die Vertexfarben. */
function bakeShade(geo: THREE.BufferGeometry): void {
  const n = geo.attributes.normal;
  if (!n || geo.attributes.color) return;
  const cols = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const k = 0.8 + 0.28 * (n.getY(i) * 0.5 + 0.5);
    cols[i * 3] = cols[i * 3 + 1] = cols[i * 3 + 2] = k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
}

export function mesh(geo: THREE.BufferGeometry, color: number): THREE.Mesh {
  bakeShade(geo);
  const mat = toon(color);
  mat.vertexColors = true;
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  return m;
}

function at<T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T {
  o.position.set(x, y, z);
  return o;
}

function ellipsoid(r: number, sx: number, sy: number, sz: number, color: number): THREE.Mesh {
  const m = mesh(new THREE.SphereGeometry(r, 32, 24), color);
  m.scale.set(sx, sy, sz);
  return m;
}

/** Perlenkette aus kleiner werdenden Kugeln entlang einer Kurve: wirkt wie ein weich auslaufender Zipfel. */
function taper(pts: [number, number, number][], r0: number, r1: number, color: number): THREE.Group {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const grp = new THREE.Group();
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const sp = mesh(new THREE.SphereGeometry(r0 + (r1 - r0) * t, 20, 16), color);
    sp.position.copy(curve.getPoint(t));
    grp.add(sp);
  }
  return grp;
}

function eyeBall(r: number, color: number): THREE.Mesh {
  const e = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 24), new THREE.MeshBasicMaterial({ color }));
  e.userData.noOutline = true;
  // Glanzpunkt, damit der Blick lebendig wirkt (nur an dunklen Pupillen).
  if (color < 0x404040) {
    const hl = new THREE.Mesh(new THREE.SphereGeometry(r * 0.32, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    hl.position.set(r * 0.3, r * 0.38, r * 0.82);
    hl.userData.noOutline = true;
    e.add(hl);
  }
  return e;
}

export interface HeroParts {
  body: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  legs: THREE.Object3D[];
  knees: THREE.Object3D[];
  arms: THREE.Object3D[];
  elbows: THREE.Object3D[];
  hand: THREE.Group;
  tail: THREE.Object3D | null;
  cape: THREE.Object3D;
  glider: THREE.Group;
  eyes: THREE.Object3D[];
  acc: Record<string, THREE.Object3D>;
}

export const DEFAULT_COLORS: Record<string, number> = { tunic: 0x2fa7b8, cap: 0xf08a3c };

interface AnimalLook { fur: number; light: number; dark: number }
const ANIMALS: Record<string, AnimalLook> = {
  '🦊': { fur: 0xe8782a, light: 0xfff1e0, dark: 0x3a2418 },
  '🐻': { fur: 0x9a6a3e, light: 0xe8c9a0, dark: 0x3a2418 },
  '🐰': { fur: 0xe9e4e0, light: 0xffffff, dark: 0xf2a0b0 },
  '🐸': { fur: 0x6cc24a, light: 0xd8f0a8, dark: 0x2f6d2a },
  '🦉': { fur: 0xa8794a, light: 0xf3e3c3, dark: 0x5a3a1e },
  '🐧': { fur: 0x2c3a52, light: 0xffffff, dark: 0xf2a02a },
};

/** Baut Gesicht und Ohren des gewählten Tiers an den Kopf; gibt ggf. einen Schwanz für den Körper zurück. */
function buildAnimalHead(avatar: string, head: THREE.Group, a: AnimalLook, eyeList: THREE.Object3D[]): THREE.Object3D | null {
  const eyes = (y = 0.03, spread = 0.15, r = 0.085) => {
    for (const s of [-1, 1]) {
      const eye = eyeBall(r, 0xffffff);
      eye.scale.set(0.9, 1.2, 0.5);
      eye.userData.baseSy = 1.2;
      eye.position.set(s * spread, y, 0.34);
      const iris = eyeBall(r * 0.62, 0x1d130c);
      iris.position.set(0, 0, 0.05);
      eye.add(iris);
      head.add(eye);
      eyeList.push(eye);
    }
  };
  const cheeks = () => {
    for (const s of [-1, 1]) head.add(at(mesh(new THREE.SphereGeometry(0.055, 14, 12), 0xf2a08c), s * 0.27, -0.1, 0.27));
  };
  const nose = (y: number, z: number, c = 0x2b1b12) => head.add(at(ellipsoid(0.045, 1.3, 0.85, 1, c), 0, y, z));
  const muzzle = (y: number, z: number, c: number) => head.add(at(ellipsoid(0.15, 1.1, 0.8, 0.95, c), 0, y, z));
  const ear = (s: number, x: number, y: number, rz: number, geo: THREE.BufferGeometry, c: number, z = -0.02) => {
    const m = at(mesh(geo, c), s * x, y, z);
    m.rotation.z = s * rz;
    head.add(m);
    return m;
  };
  switch (avatar) {
    case '🐻': {
      for (const s of [-1, 1]) {
        ear(s, 0.28, 0.3, 0, new THREE.SphereGeometry(0.13, 20, 16), a.fur);
        head.add(at(mesh(new THREE.SphereGeometry(0.075, 16, 12), a.light), s * 0.28, 0.3, 0.07));
      }
      eyes(0.06, 0.15, 0.065);
      muzzle(-0.1, 0.32, a.light);
      nose(-0.04, 0.45);
      cheeks();
      return at(mesh(new THREE.SphereGeometry(0.1, 16, 12), a.fur), 0, 0.62, -0.36);
    }
    case '🐰': {
      for (const s of [-1, 1]) {
        const e = ear(s, 0.14, 0.62, 0.15, new THREE.CapsuleGeometry(0.075, 0.38, 8, 16), a.fur);
        e.add(at(mesh(new THREE.CapsuleGeometry(0.04, 0.3, 6, 12), a.dark), 0, 0, 0.045));
      }
      eyes(0.04, 0.15, 0.08);
      muzzle(-0.1, 0.31, a.light);
      nose(-0.06, 0.44, 0xf08aa0);
      cheeks();
      return at(mesh(new THREE.SphereGeometry(0.13, 16, 12), 0xffffff), 0, 0.62, -0.38);
    }
    case '🐸': {
      for (const s of [-1, 1]) {
        head.add(at(mesh(new THREE.SphereGeometry(0.13, 20, 16), a.fur), s * 0.17, 0.36, 0.12));
        const eye = eyeBall(0.095, 0xffffff);
        eye.userData.baseSy = 1;
        eye.position.set(s * 0.17, 0.38, 0.2);
        const iris = eyeBall(0.055, 0x1d130c);
        iris.position.set(0, 0, 0.07);
        eye.add(iris);
        head.add(eye);
        eyeList.push(eye);
        head.add(at(mesh(new THREE.SphereGeometry(0.06, 14, 12), 0xf2a08c), s * 0.27, -0.1, 0.27));
        head.add(at(mesh(new THREE.SphereGeometry(0.018, 8, 8), a.dark), s * 0.05, 0.1, 0.38));
      }
      const mouth = at(mesh(new THREE.TorusGeometry(0.15, 0.015, 8, 24, Math.PI), a.dark), 0, -0.1, 0.34);
      mouth.rotation.z = Math.PI;
      mouth.scale.set(1.1, 0.6, 1);
      head.add(mouth);
      return null;
    }
    case '🦉': {
      for (const s of [-1, 1]) {
        ear(s, 0.24, 0.36, 0.45, new THREE.ConeGeometry(0.1, 0.24, 14), a.dark);
        head.add(at(ellipsoid(0.17, 1, 1, 0.5, a.light), s * 0.16, 0.04, 0.33));
        const eye = eyeBall(0.1, 0xffe27a);
        eye.userData.baseSy = 1;
        eye.position.set(s * 0.16, 0.04, 0.38);
        const iris = eyeBall(0.055, 0x1d130c);
        iris.position.set(0, 0, 0.09);
        eye.add(iris);
        head.add(eye);
        eyeList.push(eye);
      }
      const beak = at(mesh(new THREE.ConeGeometry(0.06, 0.13, 12), 0xf2a02a), 0, -0.08, 0.42);
      beak.rotation.x = Math.PI / 2;
      head.add(beak);
      return null;
    }
    case '🐧': {
      head.add(at(ellipsoid(0.3, 1.05, 1.0, 0.9, a.light), 0, -0.05, 0.14));
      eyes(0.04, 0.14, 0.075);
      const beak = at(ellipsoid(0.07, 1.4, 0.7, 1.3, a.dark), 0, -0.08, 0.42);
      head.add(beak);
      cheeks();
      return null;
    }
    default: {
      for (const s of [-1, 1]) {
        ear(s, 0.24, 0.36, 0.35, new THREE.ConeGeometry(0.13, 0.32, 16), a.fur);
        ear(s, 0.24, 0.34, 0.35, new THREE.ConeGeometry(0.08, 0.22, 12), a.dark, 0.03);
        head.add(at(ellipsoid(0.13, 1, 0.9, 0.8, a.light), s * 0.2, -0.1, 0.27));
      }
      eyes(0.05, 0.15, 0.08);
      muzzle(-0.1, 0.31, a.light);
      nose(-0.06, 0.45);
      cheeks();
      const tail = taper([[0, 0.5, -0.4], [0, 0.45, -0.62], [0, 0.55, -0.8]], 0.1, 0.05, a.fur);
      tail.add(at(mesh(new THREE.SphereGeometry(0.075, 14, 12), a.light), 0, 0.57, -0.82));
      return tail;
    }
  }
}

function attachHeroShopGear(
  head: THREE.Object3D,
  torso: THREE.Object3D,
  realistic = false,
): { cape: THREE.Object3D; acc: Record<string, THREE.Object3D> } {
  const slot = <T extends THREE.Object3D>(o: T, name: string): T => {
    o.userData.slot = name;
    return o;
  };
  const hs = realistic ? 0.62 : 1;
  // Mütze (nur über den Shop): runde Bommelmütze mit Umschlag
  const dome = slot(mesh(new THREE.SphereGeometry(0.45 * hs, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.46), DEFAULT_COLORS.cap), 'cap');
  dome.position.set(0, 0.10 * hs, -0.02 * hs);
  dome.rotation.x = -0.15;
  head.add(dome);
  const band = slot(mesh(new THREE.TorusGeometry(0.43 * hs, 0.06 * hs, 12, 32), DEFAULT_COLORS.cap), 'cap');
  band.rotation.x = Math.PI / 2 - 0.15;
  band.position.set(0, 0.13 * hs, -0.02 * hs);
  head.add(band);
  const pom = at(mesh(new THREE.SphereGeometry(0.12 * hs, 16, 12), 0xffffff), 0, 0.57 * hs, -0.06 * hs);
  pom.userData.hat = true;
  head.add(pom);
  head.children.forEach((c) => { if (c.userData.slot === 'cap' || c.userData.hat) c.visible = false; });

  const crown = new THREE.Group();
  crown.add(at(mesh(new THREE.CylinderGeometry(0.27 * hs, 0.3 * hs, 0.14 * hs, 24), 0xe2b548), 0, 0.44 * hs, 0.02 * hs));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    crown.add(at(mesh(new THREE.ConeGeometry(0.06 * hs, 0.2 * hs, 10), 0xe2b548), Math.sin(a) * 0.26 * hs, 0.58 * hs, Math.cos(a) * 0.26 * hs + 0.02 * hs));
  }
  crown.add(at(mesh(new THREE.SphereGeometry(0.05 * hs, 14, 14), 0xd4384a), 0, 0.46 * hs, 0.3 * hs));
  const glasses = new THREE.Group();
  for (const s of [-1, 1]) {
    const lens = mesh(new THREE.CylinderGeometry(0.11 * hs, 0.11 * hs, 0.035 * hs, 24), 0x1a1a22);
    lens.rotation.x = Math.PI / 2;
    glasses.add(at(lens, s * 0.16 * hs, 0.06 * hs, 0.42 * hs));
  }
  glasses.add(at(mesh(new THREE.BoxGeometry(0.11 * hs, 0.03 * hs, 0.03 * hs), 0x1a1a22), 0, 0.07 * hs, 0.43 * hs));
  const capePivot = new THREE.Group();
  capePivot.position.set(0, realistic ? 0.58 : 0.62, realistic ? -0.24 : -0.42);
  const capeMesh = mesh(new THREE.BoxGeometry(realistic ? 0.56 : 0.7, 0.92, 0.04), 0xb83c38);
  capeMesh.position.set(0, -0.36, -0.14);
  capeMesh.rotation.x = 0.12;
  capePivot.add(capeMesh);
  head.add(crown, glasses);
  torso.add(capePivot);
  const acc = { 'acc-crown': crown, 'acc-glasses': glasses, 'acc-cape': capePivot };
  Object.values(acc).forEach((a) => (a.visible = false));
  return { cape: capePivot, acc };
}

/** Baut den realistischen Blender-Tierhelden aus dem passenden GLB und verbindet alle Gelenke mit HeroParts. */
function createHeroFromGlb(tpl: THREE.Group): (THREE.Group & { userData: HeroParts }) | null {
  const clone = tpl.clone(true);
  const find = (name: string) => clone.getObjectByName(name);
  const body = find('body') as THREE.Group | undefined;
  const torso = find('torso') as THREE.Group | undefined;
  const head = find('head') as THREE.Group | undefined;
  const leg0 = find('leg_0'), leg1 = find('leg_1');
  const knee0 = find('knee_0'), knee1 = find('knee_1');
  const arm0 = find('arm_0'), arm1 = find('arm_1');
  const elbow0 = find('elbow_0'), elbow1 = find('elbow_1');
  const handR = find('hand_R') as THREE.Group | undefined;
  const tail = find('tail') ?? null;
  const eye0 = find('eye_0'), eye1 = find('eye_1');

  if (!body || !torso || !head || !leg0 || !leg1 || !knee0 || !knee1 || !arm0 || !arm1 || !elbow0 || !elbow1 || !handR) {
    return null;
  }

  // Tunika-Material pro Instanz klonen, damit applyOutfit() die Farbe pro Profil ändern kann.
  clone.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.userData.slot === 'tunic' && m.material instanceof THREE.MeshStandardMaterial) {
      const mat = m.material.clone();
      applyBotwToon(mat, { stylize: 0.26, rim: 0.18 });
      m.material = mat;
    }
  });

  const eyes: THREE.Object3D[] = [];
  for (const e of [eye0, eye1]) {
    if (e) {
      e.userData.baseSy = e.scale.y || 1;
      eyes.push(e);
    }
  }

  const { cape, acc } = attachHeroShopGear(head, torso, true);
  const glider = createParaglider();
  glider.position.set(0, 0.96, 0.08);
  glider.rotation.y = Math.PI;
  glider.visible = false;
  torso.add(glider);

  const g = new THREE.Group() as THREE.Group & { userData: HeroParts };
  g.add(clone);
  g.userData = {
    body,
    torso,
    head,
    legs: [leg0, leg1],
    knees: [knee0, knee1],
    arms: [arm0, arm1],
    elbows: [elbow0, elbow1],
    hand: handR,
    tail,
    cape,
    glider,
    eyes,
    acc,
  };
  return g;
}

/** Tierkind-Entdecker: nutzt das realistische Blender-GLB für alle 6 Tiere (mit prozeduralem Fallback). */
export function createHero(avatar = '🦊'): THREE.Group & { userData: HeroParts } {
  const key = AVATAR_MODEL[avatar];
  if (key) {
    const tpl = getModel(key);
    if (tpl) {
      const glbHero = createHeroFromGlb(tpl);
      if (glbHero) return glbHero;
    }
  }
  const g = new THREE.Group() as THREE.Group & { userData: HeroParts };
  const body = new THREE.Group();
  g.add(body);
  const look = ANIMALS[avatar] ?? ANIMALS['🦊'];
  const skin = look.fur, jacket = DEFAULT_COLORS.tunic, pants = 0x3d4f8c, shoes = 0xf2f2f2;
  const legs: THREE.Object3D[] = [];
  const knees: THREE.Object3D[] = [];
  const arms: THREE.Object3D[] = [];
  const elbows: THREE.Object3D[] = [];
  const eyeList: THREE.Object3D[] = [];
  const slot = <T extends THREE.Object3D>(o: T, name: string): T => {
    o.userData.slot = name;
    return o;
  };

  // Beine mit Hüft- und Kniegelenk
  for (const s of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(s * 0.16, 0.5, 0);
    leg.add(at(mesh(new THREE.CapsuleGeometry(0.11, 0.14, 8, 20), pants), 0, -0.12, 0));
    const knee = new THREE.Group();
    knee.position.set(0, -0.24, 0);
    knee.add(at(mesh(new THREE.CapsuleGeometry(0.1, 0.13, 8, 20), pants), 0, -0.1, 0));
    knee.add(at(ellipsoid(0.15, 0.95, 0.72, 1.4, shoes), 0, -0.21, 0.06));
    knee.add(at(ellipsoid(0.145, 1.02, 0.2, 1.5, 0xc9c2b4), 0, -0.29, 0.07));
    knee.add(at(ellipsoid(0.08, 1.25, 0.8, 0.9, 0xe8546b), 0, -0.21, 0.2));
    leg.add(knee);
    body.add(leg);
    legs.push(leg);
    knees.push(knee);
  }

  // Oberkörper (Drehpunkt an der Hüfte, y = 0.5)
  const torso = new THREE.Group();
  torso.position.y = 0.5;
  body.add(torso);

  // Arme mit Schulter- und Ellbogengelenk
  let hand!: THREE.Group;
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(s * 0.36, 0.5, 0);
    arm.add(slot(at(mesh(new THREE.CapsuleGeometry(0.085, 0.1, 8, 16), jacket), 0, -0.09, 0), 'tunic'));
    const elbow = new THREE.Group();
    elbow.position.set(0, -0.18, 0);
    elbow.add(slot(at(mesh(new THREE.CapsuleGeometry(0.078, 0.08, 8, 16), jacket), 0, -0.06, 0), 'tunic'));
    elbow.add(at(mesh(new THREE.SphereGeometry(0.09, 20, 16), skin), 0, -0.16, 0));
    if (s === 1) {
      hand = new THREE.Group();
      hand.position.set(0, -0.16, 0.02);
      elbow.add(hand);
    }
    arm.add(elbow);
    torso.add(arm);
    arms.push(arm);
    elbows.push(elbow);
  }

  // Rumpf: weich gerundete Kapuzenjacke mit Saum (relativ zu torso bei y = 0.5)
  const prof = [[0.0, 0.0], [0.33, 0.0], [0.39, 0.06], [0.36, 0.24], [0.3, 0.4], [0.32, 0.52], [0.2, 0.62], [0.1, 0.65], [0.0, 0.65]];
  torso.add(slot(mesh(new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 40), jacket), 'tunic'));
  torso.add(at(ellipsoid(0.17, 1.2, 0.75, 0.3, 0xf2f2f2), 0, 0.18, 0.34));
  // Schal
  const scarf = mesh(new THREE.TorusGeometry(0.2, 0.07, 14, 32), 0xe8546b);
  scarf.rotation.x = Math.PI / 2;
  scarf.position.y = 0.64;
  torso.add(scarf);
  torso.add(at(ellipsoid(0.07, 1, 2.2, 0.6, 0xe8546b), 0.12, 0.48, 0.2));

  const head = new THREE.Group();
  head.position.y = 0.92;
  head.add(mesh(new THREE.SphereGeometry(0.4, 40, 32), skin));
  const rawTail = buildAnimalHead(avatar, head, look, eyeList);
  let tail: THREE.Object3D | null = null;
  if (rawTail) {
    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, 0.06, -0.36);
    rawTail.position.x += 0;
    rawTail.position.y -= 0.56;
    rawTail.position.z += 0.36;
    tailPivot.add(rawTail);
    torso.add(tailPivot);
    tail = tailPivot;
  }
  torso.add(head);

  // Rucksack
  torso.add(at(ellipsoid(0.26, 1, 1.25, 0.8, 0xe8a23d), 0, 0.35, -0.36));
  torso.add(at(ellipsoid(0.14, 1, 0.8, 0.5, 0xc7821f), 0, 0.22, -0.5));
  for (const s of [-1, 1]) torso.add(at(mesh(new THREE.BoxGeometry(0.05, 0.5, 0.05), 0xc7821f), s * 0.16, 0.4, 0.26));

  const { cape: capePivot, acc } = attachHeroShopGear(head, torso);
  const glider = createParaglider();
  glider.position.set(0, 0.92, 0.08);
  glider.rotation.y = Math.PI;
  glider.visible = false;
  torso.add(glider);

  g.userData = { body, torso, head, legs, knees, arms, elbows, hand, tail, cape: capePivot, glider, eyes: eyeList, acc };
  return outline(g);
}

/** Kleiner Hund, der um die Hauptfigur herumläuft. */
export function createPuppy(): THREE.Group {
  const g = new THREE.Group();
  const fur = 0xd9a05b, light = 0xf3dcb4, dark = 0x7a4a24;
  g.add(at(ellipsoid(0.2, 0.85, 0.8, 1.45, fur), 0, 0.3, 0));
  g.add(at(ellipsoid(0.14, 0.9, 0.5, 1.2, light), 0, 0.22, 0.05));
  const head = new THREE.Group();
  head.add(ellipsoid(0.15, 1, 0.92, 0.95, fur));
  head.add(at(ellipsoid(0.08, 1, 0.75, 1.1, light), 0, -0.04, 0.12));
  head.add(at(ellipsoid(0.03, 1.2, 0.8, 1, 0x2b1b12), 0, -0.01, 0.2));
  for (const x of [-0.06, 0.06]) {
    head.add(at(eyeBall(0.022, 0x2b1b12), x, 0.04, 0.13));
    const ear = ellipsoid(0.06, 0.6, 1.6, 0.5, dark);
    ear.rotation.z = x < 0 ? 0.3 : -0.3;
    head.add(at(ear, x * 2.1, 0.0, -0.01));
  }
  g.add(at(head, 0, 0.5, 0.26));
  const legs: THREE.Object3D[] = [];
  for (const [x, z] of [[-0.09, 0.14], [0.09, 0.14], [-0.09, -0.14], [0.09, -0.14]]) {
    const leg = new THREE.Group();
    leg.position.set(x, 0.2, z);
    leg.add(at(mesh(new THREE.CapsuleGeometry(0.04, 0.1, 6, 10), light), 0, -0.1, 0));
    g.add(leg);
    legs.push(leg);
  }
  const tail = taper([[0, 0.34, -0.26], [0, 0.46, -0.36], [0, 0.56, -0.34]], 0.045, 0.025, fur);
  g.add(tail);
  const bindGlbPuppy = (target: THREE.Group): boolean => {
    const tpl = getModel('puppy');
    if (!tpl) return false;
    const c = tpl.clone(true);
    const hd = c.getObjectByName('head');
    const tl = c.getObjectByName('tail');
    const lgs = [0, 1, 2, 3].map((i) => c.getObjectByName(`leg_${i}`)).filter(Boolean) as THREE.Object3D[];
    if (!hd || !tl || lgs.length !== 4) return false;
    swapGroupContent(target, c);
    target.userData = { head: hd, tail: tl, legs: lgs };
    return true;
  };
  g.userData = { head, tail, legs };
  if (!bindGlbPuppy(g)) onModelsReady(() => bindGlbPuppy(g));
  return g;
}

/** Zieht dem Helden die gewählte Kleidung an (Standard: türkise Jacke und orange Mütze). */
export function applyOutfit(hero: THREE.Group, outfit: Record<string, string>): void {
  const acc = (hero.userData as HeroParts).acc;
  const color = (slot: string) => {
    const id = outfit[slot];
    return id ? itemById(id).color : undefined;
  };
  hero.traverse((o) => {
    const slot = o.userData.slot as string | undefined;
    if (!(o instanceof THREE.Mesh) || !slot) return;
    (o.material as THREE.MeshStandardMaterial).color.setHex(color(slot) ?? DEFAULT_COLORS[slot] ?? 0xffffff);
    if (slot === 'cap') o.visible = !!outfit.cap && outfit.acc !== 'acc-crown';
  });
  hero.traverse((o) => {
    if (o.userData.hat) o.visible = !!outfit.cap && outfit.acc !== 'acc-crown';
  });
  for (const [id, obj] of Object.entries(acc)) obj.visible = outfit.acc === id;
}

const LEAF_COLORS = [0x58b848, 0xa8cf4a, 0xe8a23d, 0x6fcf9a];

/** Korok: kleiner Waldgeist mit Holzkörper, heller Maske und großem Blatt auf dem Kopf. */
export function createKorok(variant = 0): THREE.Group {
  const g = new THREE.Group();
  const wood = 0x9b7a45;
  g.add(at(mesh(new THREE.SphereGeometry(0.22, 24, 20), wood), 0, 0.28, 0));
  for (const s of [-1, 1]) {
    const arm = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 12), wood);
    arm.position.set(s * 0.26, 0.3, 0);
    arm.rotation.z = s * 0.7;
    g.add(arm);
    g.add(at(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 12), wood), s * 0.09, 0.07, 0));
  }
  const head = new THREE.Group();
  head.position.y = 0.72;
  head.add(mesh(new THREE.SphereGeometry(0.4, 36, 28), 0xf3efdc));
  const dark = 0x222222;
  const v = variant % 3;
  for (const s of [-1, 1]) {
    const eye = eyeBall(v === 1 ? 0.045 : 0.07, dark);
    eye.scale.set(1, v === 1 ? 0.35 : 1.5, 0.4);
    eye.position.set(s * 0.15, 0.06, 0.36);
    head.add(eye);
  }
  const mouth = eyeBall(0.07, dark);
  mouth.scale.set(v === 2 ? 1.8 : 1, v === 2 ? 0.7 : 1.3, 0.4);
  mouth.position.set(0, -0.15, 0.36);
  head.add(mouth);
  // Blatt oben auf dem Kopf (dreht sich leicht wie ein Windrad)
  const leaf = new THREE.Group();
  leaf.position.y = 0.38;
  const color = LEAF_COLORS[variant % LEAF_COLORS.length];
  for (let i = 0; i < 3; i++) {
    const blade = mesh(new THREE.SphereGeometry(0.2, 20, 16), color);
    blade.scale.set(1.5, 0.15, 0.7);
    blade.position.set(Math.cos((i * 2 * Math.PI) / 3) * 0.2, 0, Math.sin((i * 2 * Math.PI) / 3) * 0.2);
    blade.rotation.y = -(i * 2 * Math.PI) / 3;
    leaf.add(blade);
  }
  head.add(leaf);
  g.add(head);
  const bindGlbKorok = (target: THREE.Group): boolean => {
    const k = cloneKorokModel(variant);
    if (!k) return false;
    k.scale.setScalar(1.22);
    const topLeaf = k.getObjectByName('korok_stem') ?? k;
    swapGroupContent(target, k);
    target.userData = { ...target.userData, leaf: topLeaf, head: k };
    return true;
  };
  g.userData = { leaf, head };
  if (!bindGlbKorok(g)) onModelsReady(() => bindGlbKorok(g));
  return g;
}

export function createTablet(): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneSimpleModel('shrine_tablet', 1.0);
  if (glb) {
    g.add(glb);
    return g;
  }
  g.add(at(mesh(new THREE.BoxGeometry(1.6, 2.2, 0.35), 0x9a9aa6), 0, 1.1, 0));
  g.add(at(mesh(new THREE.BoxGeometry(1.9, 0.3, 0.6), 0x80808c), 0, 0.15, 0));
  const rune = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.07, 16, 40), new THREE.MeshBasicMaterial({ color: 0x66e0ff }));
  rune.position.set(0, 1.3, 0.2);
  g.add(rune);
  onModelsReady(() => {
    const m = cloneSimpleModel('shrine_tablet', 1.0);
    if (m) swapGroupContent(g, m);
  });
  return g;
}

export function createBridgeSign(): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneSimpleModel('bridge_sign', 1.0);
  if (glb) {
    g.add(glb);
    return g;
  }
  for (const s of [-1, 1]) g.add(at(mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.5, 12), 0x8a5a2b), s * 1.1, 0.75, 0));
  for (let i = 0; i < 5; i++) {
    if (i === 2) continue;
    g.add(at(mesh(new THREE.BoxGeometry(0.42, 0.1, 1.2), 0xc58b4a), -0.9 + i * 0.45, 0.2, 0));
  }
  onModelsReady(() => {
    const m = cloneSimpleModel('bridge_sign', 1.0);
    if (m) swapGroupContent(g, m);
  });
  return g;
}

/** Baubare Objekte des Rubin-Ladens. */
export function createBuildItem(id: string): THREE.Group {
  const g = new THREE.Group();
  const wood = 0x8a5a2b;
  switch (id) {
    case 'flower':
      return createFlower();
    case 'fence':
      for (let i = 0; i < 4; i++) g.add(at(mesh(new THREE.BoxGeometry(0.12, 0.8, 0.12), wood), -0.9 + i * 0.6, 0.4, 0));
      for (const y of [0.3, 0.6]) g.add(at(mesh(new THREE.BoxGeometry(1.9, 0.1, 0.08), 0xc58b4a), 0, y, 0));
      break;
    case 'bush':
      return createBush();
    case 'lantern':
      g.add(at(mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.4, 12), 0x555555), 0, 0.7, 0));
      g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 20), new THREE.MeshBasicMaterial({ color: 0xffe066 })), 0, 1.55, 0));
      break;
    case 'tree':
      return createTree(() => 0.5);
    case 'flag':
      g.add(at(mesh(new THREE.CylinderGeometry(0.05, 0.05, 2, 12), wood), 0, 1, 0));
      g.add(at(mesh(new THREE.BoxGeometry(0.8, 0.5, 0.03), 0xe8546b), 0.4, 1.7, 0));
      break;
    case 'chest': {
      const ch = cloneSimpleModel('chest_botw', 0.95);
      if (ch) {
        g.add(ch);
      } else {
        g.add(at(mesh(new THREE.BoxGeometry(0.9, 0.5, 0.55), 0x9a5a2b), 0, 0.25, 0));
        const lid = at(mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.9, 24, 1, false, 0, Math.PI), 0xb06a33), 0, 0.5, 0);
        lid.rotation.z = Math.PI / 2;
        g.add(lid);
        g.add(at(mesh(new THREE.BoxGeometry(0.1, 0.14, 0.06), 0xffd24d), 0, 0.5, 0.29));
        onModelsReady(() => {
          const m = cloneSimpleModel('chest_botw', 0.95);
          if (m) swapGroupContent(g, m);
        });
      }
      break;
    }
    case 'statue': {
      g.add(at(mesh(new THREE.BoxGeometry(0.9, 0.3, 0.9), 0x9a9aa6), 0, 0.15, 0));
      const k = createKorok(0);
      k.scale.setScalar(1.3);
      k.position.y = 0.3;
      k.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) o.material.color.setHex(0xb8b8c4);
      });
      g.add(k);
      break;
    }
    case 'fountain':
      return createFountain();
    case 'house':
      return createHouse();
    case 'wood': {
      // Abgelegtes Brennholz: gekreuzte Holzscheite im kleinen Steinkreis
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const st = mesh(new THREE.DodecahedronGeometry(0.11, 0), 0x8f969e);
        st.scale.set(1.1, 0.65, 1);
        g.add(at(st, Math.cos(a) * 0.44, 0.06, Math.sin(a) * 0.44));
      }
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI + 0.25;
        const log = new THREE.Group();
        const bark = mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.85, 10), wood);
        bark.rotation.z = Math.PI / 2;
        log.add(bark);
        for (const s of [-1, 1]) {
          const cut = mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.02, 10), 0xdcb886);
          cut.rotation.z = Math.PI / 2;
          cut.position.x = s * 0.425;
          log.add(cut);
        }
        log.position.set(0, 0.1 + (i % 2) * 0.11, 0);
        log.rotation.y = a;
        log.rotation.x = i >= 2 ? 0.14 : -0.06;
        g.add(log);
      }
      break;
    }
  }
  return g;
}

/** Entzündetes Lagerfeuer mit Steinkreis, Glut, tanzenden Flammen, Funken und warmem Licht. */
export function createCampfire(): THREE.Group {
  const g = new THREE.Group();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const st = mesh(new THREE.DodecahedronGeometry(0.13, 0), 0x7e858d);
    st.scale.set(1.15, 0.65, 1);
    g.add(at(st, Math.cos(a) * 0.5, 0.07, Math.sin(a) * 0.5));
  }
  // Verkohlte Holzscheite
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI + 0.25;
    const log = mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.85, 10), 0x5c381c);
    log.rotation.z = Math.PI / 2;
    log.rotation.y = a;
    log.position.y = 0.1 + (i % 2) * 0.09;
    g.add(log);
  }
  // Glühendes Glutbett
  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 14, 10),
    new THREE.MeshBasicMaterial({ color: 0xff5a1a }),
  );
  glow.scale.set(1.2, 0.35, 1.2);
  glow.position.y = 0.12;
  g.add(glow);

  // Geschichtete Flammen (animiert in World.animate)
  const flames: THREE.Mesh[] = [];
  const specs: [number, number, number, number, number, number][] = [
    [0, 0.45, 0, 0.34, 0.88, 0xff4c12],
    [0.14, 0.38, 0.08, 0.22, 0.62, 0xff6e1a],
    [-0.14, 0.36, -0.09, 0.22, 0.58, 0xff7b1f],
    [0, 0.42, 0, 0.21, 0.66, 0xffb830],
    [0, 0.34, 0, 0.13, 0.42, 0xfff399],
  ];
  for (const [x, y, z, r, h, col] of specs) {
    const geo = new THREE.ConeGeometry(r, h, 8);
    geo.translate(0, h * 0.35, 0);
    const f = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.92 }));
    f.position.set(x, y - h * 0.2, z);
    f.userData = { baseY: f.position.y, phase: Math.random() * 6.28 };
    g.add(f);
    flames.push(f);
  }

  // Aufsteigende Funken
  const embers: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const em = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 5), new THREE.MeshBasicMaterial({ color: i % 2 ? 0xffdd55 : 0xff7722 }));
    em.userData = { phase: i * 0.25, ang: i * 1.7 };
    g.add(em);
    embers.push(em);
  }

  // Warmes Lagerfeuer-Licht
  const baseGroup = new THREE.Group();
  const bindGlbFire = (): boolean => {
    const cf = cloneSimpleModel('campfire_botw', 0.95);
    if (!cf) return false;
    swapGroupContent(baseGroup, cf);
    return true;
  };
  g.add(baseGroup);
  if (!bindGlbFire()) {
    onModelsReady(() => bindGlbFire());
  }
  const light = new THREE.PointLight(0xff8c33, 3.2, 11, 1.6);
  light.position.set(0, 0.9, 0);
  g.add(light);

  g.userData = { flames, embers, light, campfire: true };
  return g;
}

export function createTool(id: string): THREE.Group {
  const g = new THREE.Group();
  const wood = 0x8a5a2b, steel = 0xd7dde6;
  if (id === 'sword') {
    g.add(at(mesh(new THREE.BoxGeometry(0.09, 0.75, 0.025), steel), 0, 0.5, 0));
    g.add(at(mesh(new THREE.BoxGeometry(0.3, 0.06, 0.06), 0x2a4b9b), 0, 0.12, 0));
    g.add(at(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 12), wood), 0, 0, 0));
  } else if (id === 'axe') {
    g.add(at(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.85, 12), wood), 0, 0.35, 0));
    g.add(at(mesh(new THREE.BoxGeometry(0.05, 0.24, 0.34), steel), 0, 0.72, 0.14));
  } else if (id === 'bow') {
    const wrap = new THREE.Group();
    wrap.rotation.y = Math.PI;
    wrap.position.set(0, 0.12, 0.05);
    const glb = cloneSimpleModel('bow_botw', 1.05);
    if (glb) {
      wrap.add(glb);
    } else {
      const arc = mesh(new THREE.TorusGeometry(0.45, 0.028, 8, 20, Math.PI), wood);
      arc.rotation.z = -Math.PI / 2;
      arc.position.z = -0.22;
      wrap.add(arc);
      onModelsReady(() => {
        const m = cloneSimpleModel('bow_botw', 1.05);
        if (m) swapGroupContent(wrap, m);
      });
    }
    g.add(wrap);
  } else {
    g.add(at(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.85, 12), wood), 0, 0.35, 0));
    g.add(at(mesh(new THREE.BoxGeometry(0.26, 0.3, 0.04), steel), 0, 0.85, 0));
  }
  return g;
}

/** Gallert-Gegner im Stil kleiner Schleimwesen. */
export function createSlime(color: number): THREE.Group & { userData: { body: THREE.Mesh } } {
  const g = new THREE.Group() as THREE.Group & { userData: { body: THREE.Mesh } };
  const mat = toon(color);
  mat.transparent = true;
  mat.opacity = 0.88;
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.55, 32, 24), mat);
  body.castShadow = true;
  body.position.y = 0.45;
  body.scale.set(1, 0.85, 1);
  g.add(body);
  g.add(at(mesh(new THREE.ConeGeometry(0.14, 0.3, 16), color), 0, 1.05, 0));
  for (const s of [-1, 1]) {
    const eye = eyeBall(0.1, 0xffffff);
    eye.position.set(s * 0.2, 0.55, 0.45);
    const pupil = eyeBall(0.05, 0x222222);
    pupil.position.set(0, 0, 0.07);
    eye.add(pupil);
    g.add(eye);
  }
  const bindGlbSlime = (): boolean => {
    const tpl = getModel('slime');
    if (!tpl) return false;
    const c = tpl.clone(true);
    let gelMesh: THREE.Mesh | null = null;
    c.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.name === 'slime_body') {
        const smat = (m.material as THREE.MeshStandardMaterial).clone();
        smat.color.setHex(color);
        applyBotwToon(smat, { stylize: 0.22, rim: 0.38 });
        m.material = smat;
        m.userData.sharedAsset = false;
        gelMesh = m;
      } else if (m.name === 'slime_core') {
        const cmat = (m.material as THREE.MeshStandardMaterial).clone();
        cmat.color.setHex(color);
        cmat.emissive.setHex(color);
        m.material = cmat;
        m.userData.sharedAsset = false;
      }
    });
    if (!gelMesh) return false;
    c.scale.setScalar(1.25);
    swapGroupContent(g, c);
    g.userData.body = gelMesh;
    return true;
  };
  g.userData = { body };
  if (!bindGlbSlime()) onModelsReady(() => bindGlbSlime());
  return g;
}

/** Gemütlicher, sitzender Hund auf einem Kissen. */
export function createDog(): THREE.Group {
  const g = new THREE.Group();
  const fur = 0xd9a05b, light = 0xf3dcb4, dark = 0x7a4a24;
  const cushion = ellipsoid(0.7, 1, 0.22, 1, 0xc4524a);
  g.add(at(cushion, 0, 0.12, 0));
  g.add(at(ellipsoid(0.42, 1, 1.15, 0.95, fur), 0, 0.62, 0));
  g.add(at(ellipsoid(0.28, 1, 1.1, 0.7, light), 0, 0.58, 0.28));
  for (const x of [-0.2, 0.2]) {
    g.add(at(ellipsoid(0.13, 0.9, 1.5, 1.2, fur), x, 0.32, 0.38));
    g.add(at(ellipsoid(0.12, 1, 0.6, 1.5, light), x, 0.2, 0.46));
  }
  const head = new THREE.Group();
  head.add(ellipsoid(0.33, 1, 0.92, 0.95, fur));
  head.add(at(ellipsoid(0.17, 1, 0.75, 1.1, light), 0, -0.09, 0.27));
  head.add(at(ellipsoid(0.065, 1.2, 0.8, 1, 0x2b1b12), 0, -0.02, 0.43));
  for (const x of [-0.12, 0.12]) {
    head.add(at(eyeBall(0.045, 0x2b1b12), x, 0.07, 0.29));
    const ear = ellipsoid(0.12, 0.7, 1.7, 0.5, dark);
    ear.rotation.z = x < 0 ? 0.25 : -0.25;
    head.add(at(ear, x * 2.4, 0.05, -0.02));
  }
  g.add(at(head, 0, 1.12, 0.12));
  const tail = taper([[0, 0.25, -0.4], [0.3, 0.2, -0.65], [0.55, 0.4, -0.55]], 0.09, 0.05, fur);
  g.add(tail);
  const bindGlbDog = (): boolean => {
    const tpl = getModel('bello_dog');
    if (!tpl) return false;
    const c = tpl.clone(true);
    const hObj = c.getObjectByName('head') ?? c;
    const tObj = c.getObjectByName('tail') ?? c;
    swapGroupContent(g, c);
    g.userData = { head: hObj, tail: tObj };
    return true;
  };
  g.userData = { head, tail };
  if (!bindGlbDog()) onModelsReady(() => bindGlbDog());
  return outline(g);
}

/** Bauarbeiter mit Helm und kleiner Zahlenmauer. */
export function createBuilder(): THREE.Group {
  const g = new THREE.Group();
  const skin = 0xf0c39a;
  g.add(at(ellipsoid(0.42, 1, 1.2, 0.85, 0xf2a22e), 0, 0.85, 0));
  g.add(at(ellipsoid(0.44, 1.02, 0.35, 0.88, 0x3b5bc4), 0, 0.35, 0));
  for (const x of [-0.2, 0.2]) g.add(at(ellipsoid(0.14, 1, 1.5, 1, 0x3b5bc4), x, 0.2, 0.02));
  for (const x of [-0.5, 0.5]) g.add(at(ellipsoid(0.12, 0.9, 1.6, 0.9, 0xf2a22e), x, 0.9, 0.05));
  const head = new THREE.Group();
  head.add(ellipsoid(0.32, 1, 0.95, 0.95, skin));
  head.add(at(ellipsoid(0.36, 1, 0.6, 1, 0xffd23a), 0, 0.17, 0));
  head.add(at(ellipsoid(0.42, 1, 0.12, 1.1, 0xffd23a), 0, 0.1, 0.05));
  head.add(at(ellipsoid(0.07, 1, 0.8, 0.8, 0xd98a6a), 0, -0.04, 0.3));
  for (const x of [-0.12, 0.12]) head.add(at(eyeBall(0.045, 0x2b1b12), x, 0.0, 0.27));
  head.add(at(ellipsoid(0.2, 1.1, 0.45, 0.6, 0x6b4a2b), 0, -0.2, 0.2));
  g.add(at(head, 0, 1.65, 0));
  const bricks: [number, number, number, number][] = [[-0.42, 0.1, 0xd1644a, 0], [0.0, 0.1, 0xe0795c, 0], [-0.21, 0.32, 0xc4523a, 0]];
  const wall = new THREE.Group();
  for (const [x, y, col] of bricks) wall.add(at(mesh(new THREE.BoxGeometry(0.4, 0.2, 0.25), col), x, y, 0));
  g.add(at(wall, 1.0, 0, 0.3));
  const bindGlbBuilder = (): boolean => {
    const tpl = getModel('builder_npc');
    if (!tpl) return false;
    const c = tpl.clone(true);
    const hObj = c.getObjectByName('head') ?? c;
    swapGroupContent(g, c);
    g.userData = { head: hObj };
    return true;
  };
  g.userData = { head };
  if (!bindGlbBuilder()) onModelsReady(() => bindGlbBuilder());
  return outline(g);
}

/** Baustelle: Platte, fertige Wände, eine halb gemauerte Wand, Gerüst und Material. Vorderseite = +z. */
export function createConstructionSite(): THREE.Group {
  const g = new THREE.Group();
  const box = (w: number, h: number, d: number, col: number, x: number, y: number, z: number): void => {
    g.add(at(mesh(new THREE.BoxGeometry(w, h, d), col), x, y, z));
  };
  box(6.4, 0.2, 5.2, 0xb8b4aa, 0, 0.1, 0);
  box(6, 2.4, 0.35, 0xe8d8b8, 0, 1.4, -2.3);
  box(0.35, 1.9, 4.4, 0xe8d8b8, -2.9, 1.15, 0);
  box(1.4, 0.5, 0.36, 0x6a8fb8, -1.2, 1.5, -2.3);
  // Unfertige Wand rechts: unten fest, darüber Ziegelreihen, die nach vorn treppenartig enden
  box(0.35, 0.8, 4.4, 0xc4523a, 2.9, 0.6, 0);
  const rows = [8, 6, 4, 2];
  rows.forEach((n, r) => {
    for (let i = 0; i < n; i++) {
      const off = r % 2 ? 0.22 : 0;
      g.add(at(mesh(new THREE.BoxGeometry(0.35, 0.22, 0.5), i % 3 ? 0xd1644a : 0xc4523a), 2.9, 1.11 + r * 0.23, -2.1 + i * 0.52 + off));
    }
  });
  // Gerüst an der Vorderseite
  for (const x of [-2.6, 0.2, 2.6]) g.add(at(mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.6, 8), 0x9a9a9a), x, 1.8, 2.9));
  for (const y of [1.2, 2.4]) {
    box(5.6, 0.1, 0.1, 0x9a9a9a, 0, y, 2.9);
    box(5.8, 0.12, 0.9, 0xb98a4a, 0, y + 0.06, 2.45);
  }
  // Dachbalken und Material
  for (const x of [-1.6, 0, 1.6]) box(0.18, 0.18, 4.6, 0x9a6a3a, x, 2.7, 0);
  box(1.0, 0.25, 0.7, 0xb98a4a, 1.0, 0.32, 1.5);
  for (let k = 0; k < 3; k++) box(0.8, 0.22, 0.45, 0xd1644a, 1.0, 0.56 + k * 0.22, 1.5);
  g.add(at(mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.4, 12), 0x4a7ab8), -1.5, 0.4, 1.8));
  return outline(g);
}

export function createStall(): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneSimpleModel('stall_botw', 1.02);
  if (glb) {
    g.add(glb);
    return g;
  }
  g.add(at(mesh(new THREE.BoxGeometry(2.2, 0.8, 0.8), 0xb97a3e), 0, 0.4, 0.6));
  for (let i = 0; i < 4; i++) g.add(at(mesh(new THREE.BoxGeometry(0.56, 0.08, 1.6), i % 2 ? 0xffffff : 0x3f9e4a), -0.82 + i * 0.55, 2.0, 0.2));
  for (const x of [-1.05, 1.05]) g.add(at(mesh(new THREE.CylinderGeometry(0.05, 0.05, 2, 12), 0x8a5a2b), x, 1.0, -0.4));
  g.add(at(mesh(new THREE.OctahedronGeometry(0.22), 0x38d46b), -0.5, 0.95, 0.6));
  g.add(at(mesh(new THREE.OctahedronGeometry(0.22), 0x4aa8ff), 0, 0.95, 0.6));
  g.add(at(mesh(new THREE.OctahedronGeometry(0.22), 0xe8546b), 0.5, 0.95, 0.6));
  onModelsReady(() => {
    const m = cloneSimpleModel('stall_botw', 1.02);
    if (m) swapGroupContent(g, m);
  });
  return g;
}

/** Wegweiser auf dem Marktplatz: rustikaler Holzwegweiser. */
export function createSignpost(): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneSimpleModel('signpost_botw', 1.15);
  if (glb) {
    g.add(glb);
    return g;
  }
  g.add(at(mesh(new THREE.CylinderGeometry(0.1, 0.12, 2.6, 16), 0x8a5a2b), 0, 1.3, 0));
  const boards: [number, number][] = [[0xe8f0ff, 1], [0x58b848, -1], [0xf0b84a, 1], [0x8a6ab0, -1]];
  boards.forEach(([c, dir], i) => {
    const b = at(mesh(new THREE.BoxGeometry(1.2, 0.3, 0.06), c), dir * 0.5, 2.3 - i * 0.42, 0.1);
    g.add(b);
  });
  onModelsReady(() => {
    const m = cloneSimpleModel('signpost_botw', 1.15);
    if (m) swapGroupContent(g, m);
  });
  return g;
}

export function createSparkle(): THREE.Mesh {
  return new THREE.Mesh(new THREE.OctahedronGeometry(0.22), new THREE.MeshBasicMaterial({ color: 0xffe066 }));
}

export function createHole(): THREE.Group {
  const g = new THREE.Group();
  g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.04, 28), new THREE.MeshBasicMaterial({ color: 0x2c1e12 })), 0, 0.03, 0));
  const rim = mesh(new THREE.TorusGeometry(0.55, 0.12, 12, 28), 0x7a5230);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.06;
  g.add(rim);
  return g;
}

export type Biome = Op;
