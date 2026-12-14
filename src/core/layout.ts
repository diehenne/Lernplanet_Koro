import type { Op } from './types';

/** Die vier Welten liegen als Quadranten nebeneinander; in der Mitte ist der Marktplatz. */
export const HALF = 62;
export const BIOME_CENTER: Record<Op, { x: number; z: number }> = {
  add: { x: -30, z: -30 },
  sub: { x: 30, z: -30 },
  mul: { x: -30, z: 30 },
  div: { x: 30, z: 30 },
};

const MARGIN = 3;

/** Welt an einer Position; nahe der Grenze bleibt die bisherige Welt aktiv (kein Flackern). */
export function biomeAt(x: number, z: number, prev?: Op): Op {
  const east = prev ? (prev === 'sub' || prev === 'div' ? x > -MARGIN : x > MARGIN) : x > 0;
  const south = prev ? (prev === 'mul' || prev === 'div' ? z > -MARGIN : z > MARGIN) : z > 0;
  return south ? (east ? 'div' : 'mul') : east ? 'sub' : 'add';
}

export type StationId = 'calc' | 'gap' | 'shop' | 'eng' | 'ger' | 'gen' | 'sud' | 'puz' | 'portal' | 'dog' | 'wall';
/** Stellen der Lernbereiche (nicht Mathe) mit Fachgebiet. */
export const AREA_STATION: Record<string, StationId> = { english: 'eng', german: 'ger', general: 'gen', sudoku: 'sud', puzzle: 'puz' };
export interface Station {
  id: StationId;
  op: Op;
  x: number;
  z: number;
  /** Für Portale: Bereich, in dessen Mitte das Portal steht (leer = Marktplatz). */
  area?: string;
}

/** Fester Ort im Dorf jeder Welt. */
export function villageOf(op: Op) {
  const c = BIOME_CENTER[op];
  return {
    spawn: { x: c.x, z: c.z + 3 },
    stations: [
      { id: 'calc', op, x: c.x - 8, z: c.z - 2 },
      { id: 'gap', op, x: c.x + 8, z: c.z - 2 },
      { id: 'shop', op, x: c.x, z: c.z - 6.5 },
    ] as Station[],
    house: { key: `v-${op}`, x: c.x, z: c.z + 8, ry: 0 },
    chest: { id: `w-${op}-village`, x: c.x - 5.5, z: c.z + 7 },
  };
}

export const HUB_SPAWN = { x: 0, z: 4 };
/** Nach Sternverlust: im Plus-Wald direkt vor der ersten Mathe-Aufgabe (Rechenstein). */
export const FAINT_SPAWN = { x: BIOME_CENTER.add.x - 8, z: BIOME_CENTER.add.z };

type Pt = { x: number; z: number };
const sgn = (v: number) => (v < 0 ? -1 : 1);

/** Markante Geländepunkte jeder Welt: Gipfel, Hochplateau (mit Rampe) und Tal. */
export function landmarksOf(op: Op): { summit: Pt; plateau: Pt; valley: Pt; rampDir: number } {
  const c = BIOME_CENTER[op];
  const sx = sgn(c.x), sz = sgn(c.z);
  return {
    summit: { x: c.x + sx * 19, z: c.z - sz * 14 },
    plateau: { x: c.x + sx * 6, z: c.z + sz * 20 },
    valley: { x: c.x - sx * 18, z: c.z - sz * 8 },
    rampDir: -sz,
  };
}

export const PLATEAU = { hx: 6.2, hz: 4.6, h: 3.8 };
export const SUMMIT_H = 9.0;

/** Natürliche Teich-Mulden (Einzelquelle für Terrain-Vertiefung & WaterSystem). */
export interface PondBasin {
  x: number;
  z: number;
  rx: number;
  rz: number;
  shallow: number;
  deep: number;
  lilies?: boolean;
}
export const POND_BASINS: PondBasin[] = [
  { x: 16.0, z: -45.0, rx: 5.8, rz: 4.6, shallow: 0x7ad4e6, deep: 0x246a98, lilies: false }, // Gletschersee (Quelle des Ostbachs)
  { x: -16.0, z: 45.0, rx: 5.6, rz: 4.4, shallow: 0x4ec8a8, deep: 0x1b6d68, lilies: true },  // Wüstenoase (Mündung des Westbachs)
];

/** Geschwungene, fließende Bäche durch die Hauptwelt (Quellsee -> unter allen Holzbrücken durch -> Mündung). */
export interface CreekDef {
  id: string;
  halfW: number;
  shallow: number;
  deep: number;
  /** Weich abgetastete Mittellinien-Punkte (von Quelle Richtung Mündung). */
  points: Array<{ x: number; z: number }>;
}

/** Catmull-Rom-Unterteilung für natürlich geschwungene Bachläufe. */
function sampleCreek(ctrl: Array<[number, number]>, stepsPerSeg = 6): Array<{ x: number; z: number }> {
  const out: Array<{ x: number; z: number }> = [];
  const n = ctrl.length;
  const pt = (i: number) => ctrl[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n - 1; i++) {
    const [x0, z0] = pt(i - 1);
    const [x1, z1] = pt(i);
    const [x2, z2] = pt(i + 1);
    const [x3, z3] = pt(i + 2);
    for (let s = 0; s < stepsPerSeg; s++) {
      const t = s / stepsPerSeg;
      const t2 = t * t, t3 = t2 * t;
      const x = 0.5 * ((2 * x1) + (-x0 + x2) * t + (2 * x0 - 5 * x1 + 4 * x2 - x3) * t2 + (-x0 + 3 * x1 - 3 * x2 + x3) * t3);
      const z = 0.5 * ((2 * z1) + (-z0 + z2) * t + (2 * z0 - 5 * z1 + 4 * z2 - z3) * t2 + (-z0 + 3 * z1 - 3 * z2 + z3) * t3);
      out.push({ x, z });
    }
  }
  const [lx, lz] = ctrl[n - 1];
  out.push({ x: lx, z: lz });
  return out;
}

export const CREEKS: CreekDef[] = [
  {
    id: 'west',
    halfW: 1.95,
    shallow: 0x5cc9c4,
    deep: 0x1e6c88,
    // Waldbach: entspringt im Plus-Wald, fließt unter 3 Holzbrücken durch und mündet in die Wüstenoase
    points: sampleCreek([
      [-24, -58],
      [-19, -40],
      [-17, -17],
      [-14.5, 3.5],
      [-17, 17],
      [-20, 31],
      [-16, 45],
    ]),
  },
  {
    id: 'east',
    halfW: 1.95,
    shallow: 0x62cfc8,
    deep: 0x206f8c,
    // Bergbach: entspringt im Gletschersee, fließt unter 3 Holzbrücken durch in die Teil-Sümpfe
    points: sampleCreek([
      [16, -45],
      [20, -30],
      [17, -17],
      [15.0, 2.5],
      [17, 17],
      [20, 32],
      [17, 46],
      [23, 58],
    ]),
  },
];

/** Kürzester Abstand zum nächsten Bach (inkl. zugehöriger Halbbreite); sehr schnell dank Bounding-Check. */
export function creekDistAt(x: number, z: number): { dist: number; halfW: number; creek: CreekDef } | null {
  if (x < -34 || x > 34 || z < -66 || z > 66) return null;
  let bestD = Infinity;
  let bestC: CreekDef | null = null;
  for (const c of CREEKS) {
    const pts = c.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const d = segDist(x, z, a.x, a.z, b.x, b.z);
      if (d < bestD) { bestD = d; bestC = c; }
    }
  }
  return bestC ? { dist: bestD, halfW: bestC.halfW, creek: bestC } : null;
}

/** Zusätzliche Mathe-Stellen auf Gipfel, Plateau und im Tal. */
export function extraStations(op: Op): Station[] {
  const c = BIOME_CENTER[op];
  const l = landmarksOf(op);
  return [
    { id: 'gap', op, x: l.summit.x - sgn(c.x) * 3.2, z: l.summit.z },
    { id: 'calc', op, x: l.plateau.x, z: l.plateau.z },
    { id: 'gap', op, x: l.valley.x, z: l.valley.z },
  ];
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const gauss = (dx: number, dz: number, sigma: number) => Math.exp(-(dx * dx + dz * dz) / (2 * sigma * sigma));

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax, vz = bz - az;
  const t = Math.min(1, Math.max(0, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz)));
  return Math.hypot(px - ax - vx * t, pz - az - vz * t);
}

const LANDMARKS = (['add', 'sub', 'mul', 'div'] as Op[]).map((op) => ({ op, c: BIOME_CENTER[op], ...landmarksOf(op) }));

/** Englisch-Land: schließt im Norden an die Mathe-Welten an. */
export const ENGLISH = { x: 0, z: -130, r: 36 };
export const ENGLISH_SPAWN = { x: 0, z: -122 };

/** Begehbare Welt als Rechteck: der Marktplatz mit den Mathe-Welten in der Mitte, die Bereiche ringsum. */
export const SPACING = 130;
export const X0 = -184;
export const X1 = 184;
export const Z0 = -184;
export const Z1 = HALF;

/**
 * Bereiche hängen als Erweiterung an der Hauptwelt. Man entdeckt sie, indem man hineinläuft.
 * In der Mitte jedes Bereichs steht ein Weltportal zu allen entdeckten Bereichen.
 * Neue Bereiche: hier eintragen, Z0 anpassen und in world.ts bauen.
 */
export interface Area {
  id: string;
  name: string;
  emoji: string;
  center: { x: number; z: number };
  radius: number;
  spawn: { x: number; z: number };
  portal: { x: number; z: number };
  /** Bodenfarbe der Wiese (3D) und Farbe auf der Karte. */
  ground: number;
  map: [number, number, number];
}
const mkArea = (id: string, name: string, emoji: string, x: number, z: number, ground: number, map: [number, number, number]): Area => ({
  id, name, emoji, center: { x, z }, radius: 40, spawn: { x, z: z + 8 }, portal: { x, z }, ground, map,
});
/**
 * Lage rund um den Marktplatz:
 *   Deutsch-Dorf   Englisch-Land   Wissens-Wiese
 *   Sudoku-Hügel   Marktplatz      Rätsel-Berg
 */
export const AREAS: Area[] = [
  { id: 'english', name: 'Englisch-Land', emoji: '🇬🇧', center: { x: ENGLISH.x, z: ENGLISH.z }, radius: ENGLISH.r + 12, spawn: ENGLISH_SPAWN, portal: { x: ENGLISH.x, z: ENGLISH.z }, ground: 0xb6e08a, map: [127, 197, 102] },
  mkArea('german', 'Deutsch-Dorf', '📚', -SPACING, -SPACING, 0xf0d9a0, [220, 190, 120]),
  mkArea('general', 'Wissens-Wiese', '🌍', SPACING, -SPACING, 0x9fd8c0, [100, 200, 170]),
  mkArea('sudoku', 'Sudoku-Hügel', '🔢', -SPACING, 0, 0xc9b8f0, [170, 150, 225]),
  mkArea('puzzle', 'Rätsel-Berg', '🧩', SPACING, 0, 0xf0b0a0, [230, 140, 130]),
];
/** Bello, der Hund zwischen Plus-Wald und Minus-Berge (Rechen-Rennen). */
export const DOG_STATION: Station = { id: 'dog', op: 'add', x: 0, z: -30 };
/** Bauarbeiter auf dem Sudoku-Hügel (Zahlenmauer). */
export const WALL_STATION: Station = { id: 'wall', op: 'add', x: -SPACING - 22, z: -18 };
export const HUB_PORTAL = { x: 0, z: -9.5 };
export const areaById = (id: string): Area | undefined => AREAS.find((a) => a.id === id);
export const areaAt = (x: number, z: number): Area | undefined => AREAS.find((a) => Math.hypot(x - a.center.x, z - a.center.z) < a.radius);
/** Weltportale: Marktplatz und Mitte jedes Bereichs. */
export const portalStations = (): Station[] => [
  { id: 'portal', op: 'add', ...HUB_PORTAL },
  ...AREAS.map((a): Station => ({ id: 'portal', op: 'add', x: a.portal.x, z: a.portal.z, area: a.id })),
];
/** Fünf Lernstellen je Bereich, rund um die Mitte. */
export function areaStations(a: Area): Station[] {
  const z = a.center.z;
  const id = AREA_STATION[a.id];
  return [[-10, -4], [10, -4], [-14, 10], [14, 10], [0, -14]].map(([dx, dz]): Station => ({ id, op: 'add', x: a.center.x + dx, z: z + dz }));
}
export const englishStations = (): Station[] => areaStations(AREAS[0]);

/** Geländehöhe: abwechslungsreiches BotW-Relief mit Hügeln, Graten, Gipfeln, Felsplateaus, Tälern & Teichmulden; Dörfer, Marktplatz und Hauptwege bleiben sauber begehbar. */
export function heightAt(x: number, z: number): number {
  if (x > 500) return 0;

  // 1. Flach-Maske für Marktplatz, Dörfer, Verbindungswege & besondere Stationen
  let flat = smooth(9.5, 17.5, Math.hypot(x, z));
  for (const m of LANDMARKS) {
    flat = Math.min(flat, smooth(11, 19, Math.hypot(x - m.c.x, z - m.c.z)));
    flat = Math.min(flat, smooth(2.6, 6.2, segDist(x, z, 0, 0, m.c.x, m.c.z)));
  }
  // Bello-Station & äußere Straßenachsen sanft halten
  flat = Math.min(flat, smooth(4.5, 9.5, Math.hypot(x - DOG_STATION.x, z - DOG_STATION.z)));
  flat = Math.min(flat, smooth(3.5, 8.0, Math.hypot(x - WALL_STATION.x, z - WALL_STATION.z)));
  // Ufer rund um alle Quell-/Mündungs-Seen & Bäche sanft ebnen, damit der Wasserspiegel natürlich im Gelände liegt
  for (const p of POND_BASINS) {
    const pr = Math.hypot((x - p.x) / p.rx, (z - p.z) / p.rz);
    flat = Math.min(flat, smooth(1.15, 2.1, pr));
  }
  const ck = creekDistAt(x, z);
  if (ck && ck.dist < ck.halfW * 3.2) {
    flat = Math.min(flat, smooth(ck.halfW * 1.25, ck.halfW * 3.2, ck.dist));
  }
  // Hauptachsen zu den äußeren Lernbereichen bleiben gut laufbar
  flat = Math.min(flat, smooth(3.2, 7.5, segDist(x, z, 0, 0, 0, -SPACING)));
  flat = Math.min(flat, smooth(3.2, 7.5, segDist(x, z, 0, 0, -SPACING, 0)));
  flat = Math.min(flat, smooth(3.2, 7.5, segDist(x, z, 0, 0, SPACING, 0)));
  flat = Math.min(flat, smooth(3.2, 7.5, segDist(x, z, -SPACING, 0, -SPACING, -SPACING)));
  flat = Math.min(flat, smooth(3.2, 7.5, segDist(x, z, SPACING, 0, SPACING, -SPACING)));
  flat = Math.min(flat, smooth(3.2, 7.5, segDist(x, z, -SPACING, -SPACING, SPACING, -SPACING)));

  // Lernbereiche außerhalb: sanfte Wiesen in der Mitte, leichte Hügel am Rand
  let areaFlat = 1;
  for (const ar of AREAS) {
    areaFlat = Math.min(areaFlat, smooth(21, 35, Math.hypot(x - ar.center.x, z - ar.center.z)));
  }

  const innerMask = 1 - smooth(52, 66, Math.max(Math.abs(x), Math.abs(z)));
  const outerMask = smooth(54, 72, Math.max(Math.abs(x), Math.abs(z))) * areaFlat * flat;

  // 2. Lebendige mehrschichtige BotW-Hügel & Bodenwellen in den 4 Haupt-Biomen
  const macroHills =
    1.95 * Math.sin(x * 0.068 + 1.4) * Math.cos(z * 0.062 + 0.5) +
    1.15 * Math.sin(x * 0.135 - z * 0.105 + 2.1) +
    0.55 * Math.cos(x * 0.23 + z * 0.19 - 0.8);
  // Sanfte Fels-Terrassen-Stufung auf höheren Hügeln für BotW-Charakter
  const ridged = Math.max(0, Math.sin(x * 0.048 + z * 0.052 + 0.7)) ** 2 * 2.1;
  let h = (macroHills * 0.85 + ridged * 0.65) * flat * innerMask;

  // Äußere Wildnis rund um die Lernbereiche bekommt ebenfalls echte Hügel & Täler (2–4.5m)!
  if (outerMask > 0.001) {
    const wild =
      2.4 * Math.sin(x * 0.045 + 0.9) * Math.cos(z * 0.048 - 0.4) +
      1.35 * Math.sin(x * 0.095 + z * 0.082 + 1.7) +
      0.55 * Math.cos(x * 0.17 - z * 0.14);
    h += wild * outerMask;
  }

  // 3. Markante BotW-Gipfel, kletterbare Hochplateaus (mit Rampe) & tiefe Täler
  for (const m of LANDMARKS) {
    // Hoher Aussichtsgipfel mit markanter Silhouette (perfekt für Klettern & Gleitschirm!)
    h += SUMMIT_H * 0.68 * gauss(x - m.summit.x, z - m.summit.z, 7.2);
    h += SUMMIT_H * 0.36 * gauss(x - m.summit.x, z - m.summit.z, 4.0);
    // Tiefes Tal mit steilen Hängen
    h -= 3.1 * gauss(x - m.valley.x, z - m.valley.z, 6.0);
    // Markantes Fels-Plateau mit steilen kletterbaren Klippen & sanfter Zugangsrampe
    const qx = Math.abs(x - m.plateau.x) - PLATEAU.hx, qz = Math.abs(z - m.plateau.z) - PLATEAU.hz;
    const d = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
    const onRampSide = (z - m.plateau.z) * m.rampDir > 0;
    const w = 1.05 + (onRampSide ? 9.5 * Math.exp(-(((x - m.plateau.x) / 2.6) ** 2)) : 0);
    h += PLATEAU.h * (1 - smooth(0, w, d));
  }

  // 4. Natürliche flache Mulden für Seen & eingegrabene Bachbetten (nahtloser Wasserspiegel auf y = -0.14m!)
  let waterCut = 0;
  for (const p of POND_BASINS) {
    const r = Math.hypot((x - p.x) / (p.rx * 1.12), (z - p.z) / (p.rz * 1.12));
    if (r < 1.28) {
      waterCut = Math.max(waterCut, 1 - smooth(0.35, 1.28, r));
    }
  }
  if (ck && ck.dist < ck.halfW * 1.48) {
    waterCut = Math.max(waterCut, 1 - smooth(ck.halfW * 0.48, ck.halfW * 1.48, ck.dist));
  }
  if (waterCut > 0) h -= 0.58 * waterCut;

  return h;
}

/** Entdeckungs-Raster der Karte. */
export const CELL = 4;
export const GRID = Math.ceil((X1 - X0) / CELL);
export const GRID_Z = Math.ceil((Z1 - Z0) / CELL);
export const cellOf = (x: number, z: number): number => {
  const cx = Math.min(GRID - 1, Math.max(0, Math.floor((x - X0) / CELL)));
  const cz = Math.min(GRID_Z - 1, Math.max(0, Math.floor((z - Z0) / CELL)));
  return cz * GRID + cx;
};

