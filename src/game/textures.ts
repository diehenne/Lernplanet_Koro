import * as THREE from 'three';
import { isMobileOrTablet } from './post';

const ANISO = isMobileOrTablet() ? 1 : 4;

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function hash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function tileNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period, y = v * period;
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, period, seed);
  const b = hash2(ix + 1, iy, period, seed);
  const c = hash2(ix, iy + 1, period, seed);
  const d = hash2(ix + 1, iy + 1, period, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0, amp = 0.5, norm = 0, p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u, v, p, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function normalFromHeight(heights: Float32Array, size: number, strength = 2.5): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => heights[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1);
      const l = at(x - 1, y), r = at(x + 1, y);
      const bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1);
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const inv = 1.0 / Math.hypot(dx, dy, 1.0);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(((-dx * inv) * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round(((-dy * inv) * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = ANISO;
  tex.needsUpdate = true;
  return tex;
}

function makeCanvas(size: number, paint: (g: CanvasRenderingContext2D, r: () => number) => void, seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  paint(g, rng(seed));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = ANISO;
  return t;
}

// ------------------------------------------------------------------ Echte 512x512 Photogrammetrie-PBR-Texturen (public/textures/)

const texLoader = typeof window !== 'undefined' ? new THREE.TextureLoader() : null;
const fileCache: Record<string, THREE.Texture> = {};

function canLoadExternal(): boolean {
  return !!texLoader && !(typeof __SINGLE__ !== 'undefined' && __SINGLE__);
}

function baseTexUrl(): string {
  const base = import.meta.env.BASE_URL ?? './';
  return (base.endsWith('/') ? base : base + '/') + 'textures/';
}

/** Lädt eine echte 512x512 PBR-Textur aus public/textures/ (gecached, GitHub-Pages-sicher). */
function loadPbr(file: string, isColor: boolean): THREE.Texture {
  if (fileCache[file]) return fileCache[file];
  const tex = texLoader!.load(baseTexUrl() + file);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = ANISO;
  fileCache[file] = tex;
  return tex;
}

// Fallback-Normal-Cache (für Single-File-Build & Fell-Struktur)
const _normCache: Record<string, THREE.DataTexture> = {};
function procNormal(key: string, size: number, strength: number, fn: (u: number, v: number) => number): THREE.DataTexture {
  if (_normCache[key]) return _normCache[key];
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) h[y * size + x] = fn(x / size, v);
  }
  return (_normCache[key] = normalFromHeight(h, size, strength));
}

// ------------------------------------------------------------------ Öffentliche PBR-Texturen (Albedo + Normal)

export function groundTexture(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('meadow_diff.jpg', true);
  return makeCanvas(256, (g) => { g.fillStyle = '#c8d0b8'; g.fillRect(0, 0, 256, 256); }, 19);
}

export function groundNormal(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('meadow_norm.jpg', false);
  return procNormal('meadow', 128, 2.0, (u, v) => fbm(u, v, 8, 3, 19));
}

export function groundBump(): THREE.Texture {
  return groundNormal();
}

export function rockTexture(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('rock_diff.jpg', true);
  return makeCanvas(256, (g) => { g.fillStyle = '#9a9a94'; g.fillRect(0, 0, 256, 256); }, 91);
}

export function rockNormal(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('rock_norm.jpg', false);
  return procNormal('rock', 128, 3.0, (u, v) => fbm(u, v, 8, 3, 91));
}

export function pathTexture(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('cobble_diff.jpg', true);
  return makeCanvas(256, (g) => { g.fillStyle = '#d4cbb8'; g.fillRect(0, 0, 256, 256); }, 33);
}

export function pathNormal(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('cobble_norm.jpg', false);
  return procNormal('cobble', 128, 2.5, (u, v) => fbm(u, v, 10, 3, 33));
}

export function plankTexture(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('wood_diff.jpg', true);
  return makeCanvas(256, (g) => { g.fillStyle = '#b88c5a'; g.fillRect(0, 0, 256, 256); }, 55);
}

export function plankNormal(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('wood_norm.jpg', false);
  return procNormal('wood', 128, 2.4, (u, v) => fbm(u * 0.5, v * 3.0, 8, 3, 55));
}

export function barkTexture(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('bark_diff.jpg', true);
  return makeCanvas(256, (g) => { g.fillStyle = '#78583c'; g.fillRect(0, 0, 256, 256); }, 201);
}

export function barkNormal(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('bark_norm.jpg', false);
  return procNormal('bark', 128, 3.5, (u, v) => fbm(u * 2.5, v * 0.5, 8, 3, 201));
}

export function plasterTexture(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('plaster_diff.jpg', true);
  return makeCanvas(256, (g) => { g.fillStyle = '#eadec4'; g.fillRect(0, 0, 256, 256); }, 307);
}

export function plasterNormal(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('plaster_norm.jpg', false);
  return procNormal('plaster', 128, 1.5, (u, v) => fbm(u, v, 8, 3, 307));
}

export function roofTexture(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('roof_diff.jpg', true);
  return makeCanvas(256, (g) => { g.fillStyle = '#a84836'; g.fillRect(0, 0, 256, 256); }, 407);
}

export function roofNormal(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('roof_norm.jpg', false);
  return procNormal('roof', 128, 2.5, (u, v) => fbm(u, v, 10, 3, 407));
}

export function leatherTexture(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('leather_diff.jpg', true);
  return makeCanvas(128, (g) => { g.fillStyle = '#7c4c2a'; g.fillRect(0, 0, 128, 128); }, 607);
}

export function leatherNormal(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('leather_norm.jpg', false);
  return procNormal('leather', 128, 2.0, (u, v) => fbm(u, v, 20, 3, 607));
}

export function fabricTexture(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('fabric_diff.jpg', true);
  return makeCanvas(128, (g) => { g.fillStyle = '#eae6dc'; g.fillRect(0, 0, 128, 128); }, 503);
}

export function fabricNormal(): THREE.Texture {
  if (canLoadExternal()) return loadPbr('fabric_norm.jpg', false);
  return procNormal('fabric', 128, 1.5, (u, v) => fbm(u, v, 16, 3, 503));
}

/** Feine, seidige Fell-Strichrichtung für alle Tierfiguren (Fuchs, Bär, Hase, Hund). */
export function furNormal(): THREE.DataTexture {
  return procNormal('fur', 256, 2.2, (u, v) => {
    const strands = fbm(u * 3.2, v * 0.55, 16, 4, 401);
    const soft = fbm(u, v, 8, 3, 419);
    return strands * 0.78 + soft * 0.22;
  });
}

let _grain: THREE.CanvasTexture | null = null;
export function grainTexture(): THREE.CanvasTexture {
  return makeCanvas(128, (g, r) => {
    g.fillStyle = '#ececec';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 600; i++) {
      const v = 205 + Math.floor(r() * 48);
      g.fillStyle = `rgba(${v},${v},${v},0.45)`;
      g.fillRect(r() * 128, r() * 128, 2, 2);
    }
  }, 11);
}
export const sharedGrain = (): THREE.CanvasTexture => (_grain ??= grainTexture());
