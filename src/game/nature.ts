import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { toon } from './characters';
import { cloneHouseModel, cloneRockModel, cloneSimpleModel, cloneTreeModel, onModelsReady, swapGroupContent } from './models';
import { rockNormal, rockTexture } from './textures';

const fract = (x: number): number => x - Math.floor(x);
const h3 = (x: number, y: number, z: number, s: number): number => fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 19.19) * 43758.5453);

/** Weiches 3D-Value-Noise. */
function noise(x: number, y: number, z: number, s: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const f = (t: number) => t * t * (3 - 2 * t);
  const fx = f(x - xi), fy = f(y - yi), fz = f(z - zi);
  const l = THREE.MathUtils.lerp;
  const c = (a: number, b: number, d: number) => h3(xi + a, yi + b, zi + d, s);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), fx), l(c(0, 1, 0), c(1, 1, 0), fx), fy),
    l(l(c(0, 0, 1), c(1, 0, 1), fx), l(c(0, 1, 1), c(1, 1, 1), fx), fy),
    fz,
  );
}

function setup<T extends THREE.Mesh>(m: T, shadow = true): T {
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

function vcolMat(color: number): THREE.MeshStandardMaterial {
  const m = toon(color);
  m.vertexColors = true;
  return m;
}

/** Unregelmäßiger, weicher Klumpen (Laub, Büsche, Felsen) mit Farbverlauf unten dunkel → oben hell. */
export function blob(radius: number, color: number, seed: number, opts: { lump?: number; squash?: number; flat?: boolean; detail?: number } = {}): THREE.Mesh {
  const { lump = 0.28, squash = 1, flat = false, detail = 3 } = opts;
  let geo: THREE.BufferGeometry = new THREE.IcosahedronGeometry(radius, detail);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  geo = mergeVertices(geo);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  const cols = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const n = noise(v.x * 1.6 + seed, v.y * 1.6, v.z * 1.6, seed) * 0.7 + noise(v.x * 3.7, v.y * 3.7 + seed, v.z * 3.7, seed) * 0.3;
    const r = radius * (1 + (n - 0.5) * 2 * lump);
    p.setXYZ(i, v.x * r, v.y * r * squash, v.z * r);
    const k = 0.72 + 0.4 * (v.y * 0.5 + 0.5) + (n - 0.5) * 0.2;
    cols.set([k, k, k], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  if (flat) geo = geo.toNonIndexed();
  geo.computeVertexNormals();
  return setup(new THREE.Mesh(geo, vcolMat(color)));
}

const put = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T => { o.position.set(x, y, z); return o; };

/** Gekrümmter, nach oben verjüngter Stamm mit Wurzelanlauf. */
function trunk(h: number, r0: number, r1: number, color: number, bend = 0.12): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(r1, r0, h, 14, 8, true);
  const p = geo.attributes.position;
  const cols = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) + h / 2) / h;
    const flare = 1 + Math.pow(1 - t, 6) * 0.9;
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const rough = 1 + (noise(a * 2, t * 6, 0, 3) - 0.5) * 0.18;
    p.setX(i, p.getX(i) * flare * rough + Math.sin(t * Math.PI) * bend);
    p.setZ(i, p.getZ(i) * flare * rough);
    const k = 0.8 + t * 0.25 + (noise(a * 3, t * 10, 1, 5) - 0.5) * 0.25;
    cols.set([k, k, k], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return setup(new THREE.Mesh(geo, vcolMat(color)));
}

export function createTree(rng: () => number, snow = false): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneTreeModel(snow);
  if (glb) {
    g.add(glb);
    return g;
  }
  const seed = Math.floor(rng() * 1000);
  const h = 1.3 + rng() * 0.8;
  g.add(put(trunk(h, 0.3, 0.16, 0x7d5230), 0, h / 2, 0));
  const greens = snow ? [0x4f8f6a, 0x5aa078, 0x3f7f5a] : [0x3f9e4a, 0x52b85c, 0x2f8a52];
  // Lockere, gestufte Tannenform aus mehreren Laubklumpen (Fallback bis GLB geladen ist).
  const tiers = 4;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const r = 1.5 - t * 0.95;
    const y = h + 0.1 + i * 0.58;
    const n = i === tiers - 1 ? 1 : 3;
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2 + i * 1.1 + rng() * 0.5;
      const off = n === 1 ? 0 : r * 0.38;
      const b = blob(r * (n === 1 ? 0.8 : 0.72), greens[(i + j) % 3], seed + i * 7 + j, { lump: 0.22, squash: 0.62 });
      g.add(put(b, Math.cos(a) * off, y + rng() * 0.1, Math.sin(a) * off));
      if (snow) {
        const cap = blob(r * 0.6, 0xffffff, seed + i * 11 + j, { lump: 0.15, squash: 0.35 });
        g.add(put(cap, Math.cos(a) * off, y + r * 0.32, Math.sin(a) * off));
      }
    }
  }
  onModelsReady(() => {
    const m = cloneTreeModel(snow);
    if (m) swapGroupContent(g, m);
  });
  return g;
}

let sharedFruitsGeo: THREE.BufferGeometry | null = null;
let sharedFruitsMat: THREE.MeshLambertMaterial | null = null;

/** Erzeugt alle 8 bunten Baumfrüchte in EINEM geteilten Mesh (1 Draw-Call statt 8 pro Obstbaum!). */
function addFruitsToGhibliTree(root: THREE.Group): void {
  if (!sharedFruitsGeo || !sharedFruitsMat) {
    const base = new THREE.IcosahedronGeometry(0.13, 0);
    const nonIdx = base.index ? base.toNonIndexed() : base;
    const bPos = nonIdx.attributes.position;
    const bNorm = nonIdx.attributes.normal;
    const count = 8;
    const pos = new Float32Array(bPos.count * 3 * count);
    const norm = new Float32Array(bNorm.count * 3 * count);
    const col = new Float32Array(bPos.count * 3 * count);
    const c = new THREE.Color();
    let ptr = 0;
    for (let i = 0; i < count; i++) {
      const a = i * 2.35;
      const rr = 0.85 + (i % 3) * 0.28;
      const ox = Math.cos(a) * rr;
      const oy = 2.35 + (i % 4) * 0.24;
      const oz = Math.sin(a) * rr;
      c.setHex(i % 2 ? 0xe84d5e : 0xffcb47);
      for (let v = 0; v < bPos.count; v++) {
        pos[ptr] = bPos.getX(v) + ox;
        pos[ptr + 1] = bPos.getY(v) + oy;
        pos[ptr + 2] = bPos.getZ(v) + oz;
        norm[ptr] = bNorm.getX(v);
        norm[ptr + 1] = bNorm.getY(v);
        norm[ptr + 2] = bNorm.getZ(v);
        col[ptr] = c.r;
        col[ptr + 1] = c.g;
        col[ptr + 2] = c.b;
        ptr += 3;
      }
    }
    base.dispose();
    if (nonIdx !== base) nonIdx.dispose();
    sharedFruitsGeo = new THREE.BufferGeometry();
    sharedFruitsGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sharedFruitsGeo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    sharedFruitsGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    sharedFruitsMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  }
  const m = new THREE.Mesh(sharedFruitsGeo, sharedFruitsMat);
  m.userData.sharedAsset = true;
  m.castShadow = false;
  m.receiveShadow = false;
  root.add(m);
}

export function createFruitTree(): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneTreeModel(false);
  if (glb) {
    g.add(glb);
    addFruitsToGhibliTree(g);
    return g;
  }
  g.add(put(trunk(1.7, 0.36, 0.2, 0x7d5230, 0.2), 0, 0.85, 0));
  const spots: [number, number, number, number][] = [[0, 2.5, 0, 1.0], [0.8, 2.15, 0.2, 0.75], [-0.75, 2.2, -0.15, 0.75], [0.1, 2.2, 0.8, 0.7], [-0.1, 2.3, -0.8, 0.7], [0.1, 3.05, 0.1, 0.6]];
  spots.forEach(([x, y, z, r], i) => g.add(put(blob(r, [0x4fb35a, 0x5ec06a, 0x44a552][i % 3], 40 + i, { lump: 0.2, squash: 0.85 }), x, y, z)));
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, rr = 0.9 + (i % 3) * 0.15;
    const f = blob(0.14, i % 2 ? 0xe8546b : 0xffc94d, i, { lump: 0.05, detail: 2 });
    g.add(put(f, Math.cos(a) * rr, 1.9 + (i % 4) * 0.3, Math.sin(a) * rr));
  }
  onModelsReady(() => {
    const m = cloneTreeModel(false);
    if (m) {
      swapGroupContent(g, m);
      addFruitsToGhibliTree(g);
    }
  });
  return g;
}

function cloneMushroomGlb(color: number): THREE.Group | null {
  const m = cloneSimpleModel('mushroom_botw', 1.0);
  if (!m) return null;
  if (color !== 0xe8546b) {
    m.traverse((o) => {
      const meshObj = o as THREE.Mesh;
      if (meshObj.isMesh && meshObj.material instanceof THREE.MeshStandardMaterial && meshObj.material.name.includes('mushroom_cap')) {
        const cloned = meshObj.material.clone();
        cloned.color.setHex(color);
        meshObj.material = cloned;
      }
    });
  }
  return m;
}

export function createMushroom(color = 0xe8546b): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneMushroomGlb(color);
  if (glb) {
    g.add(glb);
    return g;
  }
  const one = (s: number, x: number, z: number, tilt: number): THREE.Group => {
    const m = new THREE.Group();
    const stem = setup(new THREE.Mesh(new THREE.LatheGeometry([[0.17, 0], [0.12, 0.08], [0.1, 0.25], [0.12, 0.4], [0, 0.4]].map(([x, y]) => new THREE.Vector2(x, y)), 18), toon(0xfff0d0)));
    m.add(stem);
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * Math.PI * 0.5;
      pts.push(new THREE.Vector2(Math.sin(a) * 0.42 * (1 + 0.1 * Math.sin(a * 2)), Math.cos(a) * 0.26));
    }
    pts.push(new THREE.Vector2(0.4, -0.01), new THREE.Vector2(0.1, 0.0));
    const cap = setup(new THREE.Mesh(new THREE.LatheGeometry(pts, 24), toon(color)));
    cap.position.y = 0.36;
    m.add(cap);
    for (let i = 0; i < 6; i++) {
      const a = i * 2.2, pol = 0.35 + (i % 3) * 0.3;
      const sp = setup(new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), toon(0xffffff)), false);
      sp.scale.y = 0.4;
      sp.position.set(Math.cos(a) * 0.38 * Math.sin(pol * 1.2), 0.36 + Math.cos(pol * 1.2) * 0.26, Math.sin(a) * 0.38 * Math.sin(pol * 1.2));
      m.add(sp);
    }
    m.scale.setScalar(s);
    m.position.set(x, 0, z);
    m.rotation.set(tilt, 0, -tilt);
    return m;
  };
  g.add(one(1, 0, 0, 0.05), one(0.6, 0.38, 0.12, 0.2), one(0.45, -0.3, 0.25, -0.15));
  onModelsReady(() => {
    const m = cloneMushroomGlb(color);
    if (m) swapGroupContent(g, m);
  });
  return g;
}

export function createRock(rng: () => number, color = 0x868a84): THREE.Group {
  const g = new THREE.Group();
  const s = 0.65 + rng() * 0.85;
  const rotY = rng() * Math.PI * 2;
  const glb = cloneRockModel(color);
  if (glb) {
    glb.scale.setScalar(s);
    glb.rotation.y = rotY;
    g.add(glb);
    return g;
  }
  const seed = Math.floor(rng() * 1000);
  const r = blob(s, color, seed, { lump: 0.38, squash: 0.75, flat: true, detail: 1 });
  r.position.y = s * 0.45;
  r.rotation.y = rotY;
  g.add(r);
  const moss = blob(s * 0.55, 0x5c8c42, seed + 3, { lump: 0.3, squash: 0.3, detail: 2 });
  g.add(put(moss, s * 0.1, s * 0.78, 0));
  onModelsReady(() => {
    const m = cloneRockModel(color);
    if (m) {
      m.scale.setScalar(s);
      m.rotation.y = rotY;
      swapGroupContent(g, m);
    }
  });
  return g;
}

export function createMountain(rng: () => number): THREE.Group {
  const g = new THREE.Group();
  const h = 4 + rng() * 4;
  const seed = Math.floor(rng() * 1000);
  let geo: THREE.BufferGeometry = new THREE.ConeGeometry(2.6 + rng(), h, 9, 10, true);
  const p = geo.attributes.position;
  const cols = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) + h / 2) / h;
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const k = 1 + (noise(a * 1.5 + seed, t * 4, 0, seed) - 0.5) * 0.55 * (1 - t);
    p.setX(i, p.getX(i) * k);
    p.setZ(i, p.getZ(i) * k);
    p.setY(i, p.getY(i) + (noise(a * 2, t * 5, 4, seed) - 0.5) * 0.5 * (1 - t));
    const snow = t > 0.68 ? 1 : 0;
    const c = new THREE.Color(0x8d9bb0).lerp(new THREE.Color(0xffffff), snow * Math.min(1, (t - 0.68) * 8)).multiplyScalar(0.85 + t * 0.2);
    cols.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo = geo.toNonIndexed();
  geo.computeVertexNormals();
  const m = toon(0xffffff);
  m.vertexColors = true;
  m.map = rockTexture();
  m.normalMap = rockNormal();
  m.normalScale.set(1.2, 1.2);
  m.roughness = 0.92;
  g.add(put(setup(new THREE.Mesh(geo, m)), 0, h / 2, 0));
  return g;
}

export function createLily(): THREE.Group {
  const g = new THREE.Group();
  const pad = setup(new THREE.Mesh(new THREE.CircleGeometry(0.55, 28, 0.4, Math.PI * 2 - 0.4), toon(0x3f9e6a)), false);
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.04;
  g.add(pad);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const pet = setup(new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), toon(i % 2 ? 0xff9ecb : 0xffc2dd)), false);
    pet.scale.set(0.5, 1.1, 0.25);
    pet.position.set(Math.cos(a) * 0.1 + 0.1, 0.16, Math.sin(a) * 0.1 + 0.05);
    pet.rotation.set(Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7);
    g.add(pet);
  }
  g.add(put(blob(0.05, 0xffd24d, 1, { lump: 0.05, detail: 1 }), 0.1, 0.14, 0.05));
  return g;
}

export function createFlower(): THREE.Group {
  const g = new THREE.Group();
  const colors = [0xff6b9a, 0xffd24d, 0xffffff, 0xb58cff];
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.28, z = ((i * 7) % 3 - 1) * 0.12, h = 0.4 + (i % 3) * 0.1;
    const f = new THREE.Group();
    const stem = setup(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.026, h, 8), toon(0x3f9e4a)), false);
    stem.position.y = h / 2;
    f.add(stem);
    const leaf = setup(new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), toon(0x4fb35a)), false);
    leaf.scale.set(1.6, 0.3, 0.7);
    leaf.position.set(0.09, h * 0.35, 0);
    leaf.rotation.z = 0.5;
    f.add(leaf);
    const petals = 6;
    for (let k = 0; k < petals; k++) {
      const a = (k / petals) * Math.PI * 2;
      const pet = setup(new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), toon(colors[i])), false);
      pet.scale.set(1.1, 0.35, 0.6);
      pet.position.set(Math.cos(a) * 0.09, h + 0.02, Math.sin(a) * 0.09);
      pet.rotation.y = -a;
      f.add(pet);
    }
    f.add(put(setup(new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), toon(0xffb020)), false), 0, h + 0.04, 0));
    f.position.set(x, 0, z);
    f.rotation.z = (i % 2 ? 1 : -1) * 0.06;
    g.add(f);
  }
  return g;
}

export function createBush(): THREE.Group {
  const g = new THREE.Group();
  const spots: [number, number, number][] = [[0, 0, 0.5], [0.42, 0.1, 0.38], [-0.38, 0.08, 0.4], [0.05, -0.3, 0.32]];
  spots.forEach(([x, z, r], i) => g.add(put(blob(r, [0x3f9e4a, 0x4fb35a, 0x35934a][i % 3], 70 + i, { lump: 0.25, squash: 0.85 }), x, r * 0.7, z)));
  for (let i = 0; i < 5; i++) {
    const a = i * 1.7;
    g.add(put(blob(0.05, 0xe8546b, i, { lump: 0.05, detail: 1 }), Math.cos(a) * 0.45, 0.4 + (i % 3) * 0.1, Math.sin(a) * 0.45));
  }
  return g;
}

export function soft(w: number, h: number, d: number, color: number, bevel = 0.06): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, -h / 2); shape.lineTo(w / 2, -h / 2); shape.lineTo(w / 2, h / 2); shape.lineTo(-w / 2, h / 2); shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 1 });
  geo.translate(0, 0, -(d - bevel * 2) / 2);
  return setup(new THREE.Mesh(geo, toon(color)));
}

function gableRoof(w: number, d: number, rise: number, color: number): THREE.Group {
  const g = new THREE.Group();
  const half = w / 2 + 0.25;
  const slope = Math.hypot(half, rise);
  const ang = Math.atan2(rise, half);
  for (const s of [-1, 1]) {
    const slab = soft(slope + 0.05, 0.1, d + 0.5, color, 0.03);
    slab.position.set(s * half / 2, rise / 2, 0);
    slab.rotation.z = -s * ang;
    g.add(slab);
  }
  // Giebeldreiecke
  const tri = new THREE.Shape();
  tri.moveTo(-w / 2, 0); tri.lineTo(w / 2, 0); tri.lineTo(0, rise - 0.02); tri.closePath();
  for (const s of [-1, 1]) {
    const m = setup(new THREE.Mesh(new THREE.ShapeGeometry(tri), toon(0xf2e2b8)), false);
    m.position.z = s * (d / 2 + 0.01);
    if (s < 0) m.rotation.y = Math.PI;
    g.add(m);
  }
  const ridge = soft(0.14, 0.14, d + 0.55, 0x9c3a2e, 0.04);
  ridge.position.y = rise;
  g.add(ridge);
  return g;
}

export function createHouse(): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneHouseModel();
  if (glb) {
    g.add(glb);
    return g;
  }
  const wall = 0xf2e2b8, wood = 0x8a5a2b;
  g.add(put(soft(2.6, 0.3, 2.2, 0x9a9aa6, 0.05), 0, 0.15, 0));
  g.add(put(soft(2.4, 1.5, 2.0, wall, 0.07), 0, 1.05, 0));
  // Fachwerk
  for (const x of [-1.15, 1.15]) for (const z of [-0.95, 0.95]) g.add(put(soft(0.12, 1.5, 0.12, wood, 0.02), x, 1.05, z));
  g.add(put(soft(2.5, 0.1, 2.1, wood, 0.02), 0, 1.78, 0));
  const roof = gableRoof(2.4, 2.0, 1.05, 0xc24a3a);
  roof.position.y = 1.82;
  g.add(roof);
  // Schornstein
  g.add(put(soft(0.36, 0.9, 0.36, 0x9a8f86, 0.04), 0.7, 2.55, -0.45));
  g.add(put(soft(0.44, 0.1, 0.44, 0x7d746c, 0.02), 0.7, 3.05, -0.45));
  // Tür mit Rahmen, Stufe und Knauf
  g.add(put(soft(0.68, 1.1, 0.1, 0x6e4624, 0.03), 0, 0.85, 1.02));
  const door = soft(0.5, 0.95, 0.12, wood, 0.03);
  door.position.set(0, 0.78, 1.04);
  g.add(door);
  g.add(put(blob(0.04, 0xffd24d, 1, { lump: 0.03, detail: 1 }), 0.14, 0.78, 1.14));
  g.add(put(soft(0.8, 0.1, 0.3, 0x9a9aa6, 0.03), 0, 0.35, 1.2));
  // Fenster mit Rahmen, Läden, Blumenkasten und warmem Glimmen
  for (const x of [-0.82, 0.82]) {
    g.add(put(soft(0.58, 0.58, 0.08, 0xfff4dc, 0.03), x, 1.15, 1.02));
    const glass = setup(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.06), new THREE.MeshStandardMaterial({ color: 0xffe9a8, emissive: 0xffb84a, emissiveIntensity: 0.55, roughness: 0.3 })), false);
    glass.position.set(x, 1.15, 1.07);
    g.add(glass);
    g.add(put(soft(0.04, 0.42, 0.04, 0xfff4dc, 0.01), x, 1.15, 1.1));
    g.add(put(soft(0.42, 0.04, 0.04, 0xfff4dc, 0.01), x, 1.15, 1.1));
    for (const s of [-1, 1]) g.add(put(soft(0.18, 0.56, 0.05, 0x3f8f6a, 0.02), x + s * 0.38, 1.15, 1.04));
    g.add(put(soft(0.6, 0.14, 0.18, wood, 0.02), x, 0.82, 1.14));
    for (let i = 0; i < 4; i++) g.add(put(blob(0.08, [0xff6b9a, 0xffd24d, 0xffffff, 0xff8c5a][i], i + x * 10, { lump: 0.1, detail: 1 }), x - 0.21 + i * 0.14, 0.95, 1.14));
  }
  // Efeu / Busch an der Ecke
  g.add(put(blob(0.3, 0x3f9e4a, 5, { lump: 0.25, squash: 0.9 }), -1.3, 0.3, 0.7));
  onModelsReady(() => {
    const m = cloneHouseModel();
    if (m) swapGroupContent(g, m);
  });
  return g;
}

export function createCactus(rng: () => number): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneSimpleModel('cactus_botw', 0.92 + rng() * 0.32);
  if (glb) {
    g.add(glb);
    return g;
  }
  const seed = Math.floor(rng() * 1000);
  const h = 1.4 + rng() * 1.0;
  const green = 0x4f9e5a;
  const mk = (r: number, len: number, color: number): THREE.Mesh => {
    const geo = new THREE.CapsuleGeometry(r, len, 8, 16);
    const p = geo.attributes.position;
    const cols = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i));
      const rib = 1 + Math.cos(a * 7) * 0.07; // Rippen
      p.setX(i, p.getX(i) * rib);
      p.setZ(i, p.getZ(i) * rib);
      const k = 0.85 + Math.cos(a * 7) * 0.12 + (p.getY(i) / (len + 2 * r)) * 0.2;
      cols.set([k, k, k], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    return setup(new THREE.Mesh(geo, vcolMat(color)));
  };
  g.add(put(mk(0.24, h, green), 0, h / 2 + 0.24, 0));
  for (const s of [-1, 1]) {
    if (rng() < 0.25) continue;
    const y = h * (0.45 + rng() * 0.2);
    const out = put(mk(0.13, 0.35, green), s * 0.42, y, 0);
    out.rotation.z = -s * 1.45;
    g.add(out);
    g.add(put(mk(0.12, 0.35 + rng() * 0.3, green), s * 0.6, y + 0.3, 0));
  }
  const bloom = blob(0.1, 0xff6b9a, seed, { lump: 0.1, squash: 0.7, detail: 1 });
  g.add(put(bloom, 0.05, h + 0.5, 0));
  g.add(put(blob(0.18, 0xd9a35a, seed + 1, { lump: 0.3, squash: 0.5, detail: 1 }), 0.45, 0.12, 0.3));
  const scl = 0.92 + rng() * 0.32;
  onModelsReady(() => {
    const m = cloneSimpleModel('cactus_botw', scl);
    if (m) swapGroupContent(g, m);
  });
  return g;
}

export function createDeadTree(rng: () => number): THREE.Group {
  const g = new THREE.Group();
  const scl = 0.88 + rng() * 0.34;
  const glb = cloneSimpleModel('swamp_tree', scl);
  if (glb) {
    g.add(glb);
    return g;
  }
  const h = 2 + rng() * 1.2;
  const col = 0x5a4a3a;
  g.add(put(trunk(h, 0.3, 0.1, col, 0.25), 0, h / 2, 0));
  const branch = (y: number, a: number, len: number, depth: number): void => {
    const b = trunk(len, 0.09 * (depth + 1) / 2 + 0.02, 0.02, col, 0.05);
    b.position.set(Math.cos(a) * 0.12, y, Math.sin(a) * 0.12);
    b.rotation.order = 'YXZ';
    b.rotation.y = -a;
    b.rotation.z = -0.9;
    b.geometry.translate(0, len / 2, 0);
    b.position.y = y;
    g.add(b);
    if (depth > 0) {
      const sub = trunk(len * 0.6, 0.04, 0.01, col, 0.02);
      sub.geometry.translate(0, len * 0.3, 0);
      sub.rotation.order = 'YXZ';
      sub.position.set(Math.cos(a) * (0.12 + len * 0.45), y + len * 0.5, Math.sin(a) * (0.12 + len * 0.45));
      sub.rotation.y = -a;
      sub.rotation.z = 0.5;
      g.add(sub);
    }
  };
  for (let i = 0; i < 4; i++) branch(h * (0.5 + i * 0.1), i * 1.9 + rng(), 0.9 + rng() * 0.5, 1);
  onModelsReady(() => {
    const m = cloneSimpleModel('swamp_tree', scl);
    if (m) swapGroupContent(g, m);
  });
  return g;
}

/** Dorflaterne mit warm leuchtendem Glas (Bloom macht den Schein). */
export function createLantern(): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneSimpleModel('lantern_botw', 0.95);
  if (glb) {
    g.add(glb);
    return g;
  }
  const dark = 0x4a3a2c;
  g.add(put(soft(0.16, 1.9, 0.16, dark, 0.03), 0, 0.95, 0));
  g.add(put(soft(0.5, 0.08, 0.1, dark, 0.02), 0.2, 1.85, 0));
  const glass = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffe08a }));
  glass.userData.noOutline = true;
  glass.position.set(0.4, 1.68, 0);
  g.add(glass);
  g.add(put(soft(0.3, 0.06, 0.3, dark, 0.02), 0.4, 1.9, 0));
  onModelsReady(() => {
    const m = cloneSimpleModel('lantern_botw', 0.95);
    if (m) swapGroupContent(g, m);
  });
  return g;
}

/** Wimpelkette zwischen zwei Punkten. */
export function createBunting(len: number): THREE.Group {
  const g = new THREE.Group();
  const cols = [0xe8546b, 0xffd24d, 0x4f9ee8, 0x6cc24a];
  const n = Math.round(len / 0.6);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const flag = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.4, 3), toon(cols[i % 4]));
    flag.rotation.x = Math.PI;
    flag.position.set((t - 0.5) * len, 2.1 - Math.sin(t * Math.PI) * 0.45, 0);
    g.add(flag);
  }
  return g;
}

/** Verwitterter antiker BotW-Stein-Ruinenbogen mit Moos. */
export function createRuinArch(): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneSimpleModel('ruin_arch', 1.0);
  if (glb) {
    g.add(glb);
    return g;
  }
  for (const s of [-2.1, 2.1]) g.add(put(soft(0.95, 3.6, 0.95, 0x8e8a80, 0.06), s, 1.8, 0));
  g.add(put(soft(5.2, 0.7, 1.0, 0x9c978b, 0.06), 0, 3.9, 0));
  onModelsReady(() => {
    const m = cloneSimpleModel('ruin_arch', 1.0);
    if (m) swapGroupContent(g, m);
  });
  return g;
}

/** Rustikale gewölbte Holzbrücke mit Steinpfeilern (Spannweite ca. 7.6m entlang lokaler X-Achse). */
export function createWoodBridge(): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneSimpleModel('bridge_wood', 1.0);
  if (glb) {
    g.add(glb);
    return g;
  }
  g.add(put(soft(7.6, 0.25, 2.6, 0x9b6d43, 0.04), 0, 0.4, 0));
  onModelsReady(() => {
    const m = cloneSimpleModel('bridge_wood', 1.0);
    if (m) swapGroupContent(g, m);
  });
  return g;
}

/** Ikonischer BotW-Aussichtsturm (kletterbare Plattform auf y = 3.6m, ideal zum Gleitschirm-Start!). */
export function createLookoutTower(): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneSimpleModel('tower_lookout', 1.0);
  if (glb) {
    g.add(glb);
    return g;
  }
  g.add(put(soft(3.0, 3.6, 3.0, 0x7b5230, 0.06), 0, 1.8, 0));
  onModelsReady(() => {
    const m = cloneSimpleModel('tower_lookout', 1.0);
    if (m) swapGroupContent(g, m);
  });
  return g;
}

/** Gefällter Eichen-Baumstumpf mit Wurzelanläufen & heller Schnittfläche. */
export function createTreeStump(): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneSimpleModel('stump_botw', 1.0);
  if (glb) {
    g.add(glb);
    return g;
  }
  g.add(put(setup(new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.52, 0.65, 12), toon(0x6b4b32))), 0, 0.32, 0));
  onModelsReady(() => {
    const m = cloneSimpleModel('stump_botw', 1.0);
    if (m) swapGroupContent(g, m);
  });
  return g;
}

/** Frisch geschlagener Holzstamm / Scheit (springt beim Baumfällen heraus). */
export function createWoodLog(): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneSimpleModel('log_botw', 1.0);
  if (glb) {
    g.add(glb);
    return g;
  }
  const m = setup(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.85, 10), toon(0x7c5334)));
  m.rotation.z = Math.PI / 2;
  m.position.y = 0.15;
  g.add(m);
  onModelsReady(() => {
    const mdl = cloneSimpleModel('log_botw', 1.0);
    if (mdl) swapGroupContent(g, mdl);
  });
  return g;
}

/** BotW-Korok-Blatt-Gleitschirm (wird beim Gleiten über dem Helden eingeblendet). */
export function createParaglider(): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneSimpleModel('glider_leaf', 1.0);
  if (glb) {
    g.add(glb);
    return g;
  }
  const wing = setup(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.06, 0.72), toon(0xf2e8cf)));
  wing.position.y = 0.6;
  g.add(wing);
  const bar = setup(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 8), toon(0x6d4728)));
  bar.rotation.z = Math.PI / 2;
  g.add(bar);
  onModelsReady(() => {
    const mdl = cloneSimpleModel('glider_leaf', 1.0);
    if (mdl) swapGroupContent(g, mdl);
  });
  return g;
}

/** Antikes Runen-Weltportal (Blender-GLB + Fallback). */
export function createPortalGate(): THREE.Group {
  const g = new THREE.Group();
  const glb = cloneSimpleModel('portal_gate', 1.0);
  if (glb) {
    g.add(glb);
    return g;
  }
  for (const sx of [-1.65, 1.65]) g.add(put(soft(0.76, 3.4, 0.76, 0x8a8694, 0.05), sx, 1.7, 0));
  g.add(put(soft(4.2, 0.65, 0.85, 0x8a8694, 0.05), 0, 3.65, 0));
  onModelsReady(() => {
    const m = cloneSimpleModel('portal_gate', 1.0);
    if (m) swapGroupContent(g, m);
  });
  return g;
}

/** Malerischer Dorf-Steinbrunnen mit funkelndem Beckenwasser & Wasserbögen. */
export function createFountain(): THREE.Group {
  const g = new THREE.Group();
  const stoneWrap = new THREE.Group();
  const glb = cloneSimpleModel('fountain_botw', 1.0);
  if (glb) {
    stoneWrap.add(glb);
  } else {
    stoneWrap.add(put(setup(new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.45, 0.7, 8), toon(0x9b968a))), 0, 0.35, 0));
    stoneWrap.add(put(setup(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.38, 1.8, 12), toon(0x9b968a))), 0, 1.1, 0));
    onModelsReady(() => {
      const m = cloneSimpleModel('fountain_botw', 1.0);
      if (m) swapGroupContent(stoneWrap, m);
    });
  }
  g.add(stoneWrap);

  // Türkises Beckenwasser + schimmernde obere Schale
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x4cc7d4,
    roughness: 0.14,
    metalness: 0.15,
    transparent: true,
    opacity: 0.86,
  });
  const pool = new THREE.Mesh(new THREE.CylinderGeometry(1.14, 1.14, 0.08, 16), waterMat);
  pool.position.y = 0.62;
  g.add(pool);
  const topPool = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.05, 14), waterMat);
  topPool.position.y = 1.51;
  g.add(topPool);

  // 4 kleine glänzende Wasserstrahlen aus den Bronze-Speiern
  const jetMat = new THREE.MeshBasicMaterial({ color: 0xc8f6ff, transparent: true, opacity: 0.72 });
  const jets: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.055, 0.98, 6), jetMat);
    jet.position.set(Math.cos(a) * 0.66, 1.12, Math.sin(a) * 0.66);
    jet.rotation.z = -Math.cos(a) * 0.32;
    jet.rotation.x = Math.sin(a) * 0.32;
    g.add(jet);
    jets.push(jet);
  }
  g.userData.fountainJets = jets;
  return g;
}
