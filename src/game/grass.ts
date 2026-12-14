import * as THREE from 'three';
import { isMobileOrTablet } from './post';

const RADIUS = 28;
const CELL = 0.44;

const hash = (x: number, z: number, k: number): number => {
  const s = Math.sin(x * 127.1 + z * 311.7 + k * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

/**
 * Realistisches BotW-Wiesengras:
 * - Geschwungene 2-Segment-Grashalme pro Büschel mit weichem Boden-zu-Spitze-Farbverlauf
 * - Empfängt echte Schatten von Bäumen & Häusern
 * - Wandernde Windböen-Wellen mit hellem Sonnenschimmer über die ganze Wiese
 * - Interaktives Wegbiegen um Held & Hündchen herum
 */
export class Grass {
  readonly mesh: THREE.InstancedMesh;
  private radius = RADIUS;
  private cell = CELL;
  private uTime = { value: 0 };
  private uHeroPos = { value: new THREE.Vector3(0, -100, 0) };
  private uCompanionPos = { value: new THREE.Vector3(0, -100, 0) };
  private cx = Infinity;
  private cz = Infinity;
  private color = new THREE.Color();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(
    private heightAt: (x: number, z: number) => number,
    private colorAt: (x: number, z: number, out: THREE.Color) => void,
    private skip: (x: number, z: number) => number,
    max = 13500,
  ) {
    const geo = new THREE.BufferGeometry();
    // 4 leicht nach außen geschwungene 2-Segment-Halme pro Büschel (beidseitig gerendert)
    const v: number[] = [];
    const col: number[] = [];
    const n: number[] = [];

    const pushTri = (
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      ca: number,
      cb: number,
      cc: number,
    ) => {
      v.push(...a, ...b, ...c);
      col.push(ca, ca * 1.02, ca * 0.96, cb, cb * 1.02, cb * 0.96, cc, cc * 1.05, cc * 0.9);
      n.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    };

    // Auf Mobile 2 etwas breitere Halme pro Büschel (= 50 % weniger Gras-Dreiecke & Overdraw bei sattem Wiesen-Look!)
    const bladeCount = isMobileOrTablet() ? 2 : 4;
    const wMul = bladeCount === 2 ? 1.35 : 1.0;
    for (let k = 0; k < bladeCount; k++) {
      const a = (k / bladeCount) * Math.PI * 2 + 0.35;
      const dx = Math.cos(a), dz = Math.sin(a);
      const px = -dz, pz = dx;
      const off = 0.045;
      const w0 = 0.042 * wMul;
      const w1 = 0.024 * wMul;
      const bend1 = 0.055;
      const bend2 = 0.16;
      const h1 = 0.52;
      const h2 = 1.0;

      const ox = dx * off, oz = dz * off;
      const bL: [number, number, number] = [ox - px * w0, 0, oz - pz * w0];
      const bR: [number, number, number] = [ox + px * w0, 0, oz + pz * w0];
      const mL: [number, number, number] = [ox + dx * bend1 - px * w1, h1, oz + dz * bend1 - pz * w1];
      const mR: [number, number, number] = [ox + dx * bend1 + px * w1, h1, oz + dz * bend1 + pz * w1];
      const tip: [number, number, number] = [ox + dx * bend2, h2, oz + dz * bend2];

      // Unteres Segment (Quad aus 2 Dreiecken) + oberes Segment (Spitze)
      pushTri(bL, bR, mR, 0.42, 0.42, 0.84);
      pushTri(bL, mR, mL, 0.42, 0.84, 0.84);
      pushTri(mL, mR, tip, 0.84, 0.84, 1.18);
    }

    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));

    // MeshLambertMaterial statt schwerem PBR-Standard: sieht auf Grashalmen identisch aus, spart aber massiv GPU auf Android-Tablets!
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    mat.customProgramCacheKey = () => 'botw_grass_v3';
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.uniforms.uHeroPos = this.uHeroPos;
      sh.uniforms.uCompanionPos = this.uCompanionPos;

      sh.vertexShader =
        `uniform float uTime;
         uniform vec3 uHeroPos;
         uniform vec3 uCompanionPos;
         varying float vGust;
         varying float vBladeY;\n` +
        sh.vertexShader.replace(
          '#include <begin_vertex>',
          `vec3 transformed = position;
           vBladeY = clamp(position.y, 0.0, 1.0);
           vec3 baseWorld = vec3(instanceMatrix[3].x, instanceMatrix[3].y, instanceMatrix[3].z);

           // Wandernde Windböen-Wellen diagonal über die Wiese (BotW-Signatur!)
           float diag = baseWorld.x * 0.22 + baseWorld.z * 0.16;
           float gustWave = sin(uTime * 1.55 - diag) * 0.5 + 0.5;
           float gustSharp = pow(gustWave, 2.2);
           float flutter = sin(uTime * 3.1 + baseWorld.x * 1.3 + baseWorld.z * 1.1) * 0.35;
           float bendAmt = (0.14 + gustSharp * 0.36 + flutter * 0.08) * vBladeY * vBladeY;
           vGust = gustSharp * vBladeY;

           // Welt-Windrichtung in lokalen Halmraum zurückdrehen (vereinfacht direkt auf X/Z)
           transformed.x += bendAmt * 0.85;
           transformed.z += bendAmt * 0.52;
           transformed.y -= bendAmt * 0.22;

           // Interaktives Wegbiegen um Held & Hündchen
           vec2 dHero = baseWorld.xz - uHeroPos.xz;
           float distH = length(dHero);
           if (distH < 1.15 && distH > 0.001) {
             float push = (1.0 - distH / 1.15);
             push = push * push * 0.52 * vBladeY;
             vec2 dirH = dHero / distH;
             // Welt-Richtung in gedrehte Instanz approximieren (genug für weiches Auseinanderweichen)
             vec2 localPush = vec2(
               instanceMatrix[0].x * dirH.x + instanceMatrix[0].z * dirH.y,
               instanceMatrix[2].x * dirH.x + instanceMatrix[2].z * dirH.y
             );
             transformed.xz += localPush * push;
             transformed.y -= push * 0.42;
           }
           vec2 dPup = baseWorld.xz - uCompanionPos.xz;
           float distP = length(dPup);
           if (distP < 0.75 && distP > 0.001) {
             float pushP = (1.0 - distP / 0.75);
             pushP = pushP * pushP * 0.36 * vBladeY;
             vec2 dirP = dPup / distP;
             vec2 localPushP = vec2(
               instanceMatrix[0].x * dirP.x + instanceMatrix[0].z * dirP.y,
               instanceMatrix[2].x * dirP.x + instanceMatrix[2].z * dirP.y
             );
             transformed.xz += localPushP * pushP;
             transformed.y -= pushP * 0.32;
           }`,
        );

      sh.fragmentShader =
        `varying float vGust;
         varying float vBladeY;\n` +
        sh.fragmentShader.replace(
          '#include <opaque_fragment>',
          `// Sonniger Gold-Grün-Schimmer auf den Spitzen der Windböen + zarte Schattenwärme
           outgoingLight += diffuseColor.rgb * vec3(0.32, 0.38, 0.10) * vGust * 0.55;
           outgoingLight *= mix(vec3(0.86, 0.94, 1.06), vec3(1.05, 1.02, 0.93), vBladeY);
           #include <opaque_fragment>`,
        );
    };

    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
  }

  /** Passt Gras-Radius, Dichte & Schattenempfang dynamisch an Tablet/Desktop und Qualitätsstufe an. */
  setProfile(quality: 'low' | 'med' | 'high', mobile: boolean): void {
    const nextR = mobile ? (quality === 'low' ? 8.2 : 15) : (quality === 'low' ? 15 : 28);
    const nextC = mobile ? (quality === 'low' ? 0.94 : 0.64) : (quality === 'low' ? 0.62 : 0.44);
    this.mesh.receiveShadow = !mobile && quality !== 'low';
    if (nextR !== this.radius || nextC !== this.cell) {
      this.radius = nextR;
      this.cell = nextC;
      this.cx = Infinity;
      this.cz = Infinity;
    }
  }

  update(x: number, z: number, t: number, visible: boolean, compX = 0, compZ = -999): void {
    this.mesh.visible = visible;
    if (!visible) return;
    this.uTime.value = t;
    this.uHeroPos.value.set(x, 0, z);
    this.uCompanionPos.value.set(compX, 0, compZ);

    const gx = Math.round(x / 2) * 2, gz = Math.round(z / 2) * 2;
    if (gx === this.cx && gz === this.cz) return;
    this.cx = gx;
    this.cz = gz;

    const max = (this.mesh.instanceMatrix as THREE.BufferAttribute).count;
    const rad = this.radius;
    const cell = this.cell;
    let n = 0;
    const r = Math.ceil(rad / cell);
    for (let i = -r; i <= r && n < max; i++) {
      for (let j = -r; j <= r && n < max; j++) {
        const ix = Math.round(gx / cell) + i, iz = Math.round(gz / cell) + j;
        const wx = ix * cell + (hash(ix, iz, 1) - 0.5) * cell * 0.92;
        const wz = iz * cell + (hash(ix, iz, 2) - 0.5) * cell * 0.92;
        const d = Math.hypot(wx - gx, wz - gz);
        if (d > rad || hash(ix, iz, 3) < 0.28) continue;
        const clear = this.skip(wx, wz);
        if (clear < 0) continue;
        const fade = Math.min(1, (rad - d) / Math.min(7, rad * 0.35)) * Math.min(1, clear / 1.8);
        const h = (0.34 + hash(ix, iz, 4) * 0.42) * fade;
        const wScale = 0.85 + hash(ix, iz, 7) * 0.45;
        this.p.set(wx, this.heightAt(wx, wz) - 0.02, wz);
        this.s.set(wScale, h, wScale);
        this.q.setFromEuler(this.e.set(0, hash(ix, iz, 5) * Math.PI * 2, 0));
        this.m.compose(this.p, this.q, this.s);
        this.mesh.setMatrixAt(n, this.m);
        this.colorAt(wx, wz, this.color);
        // Natürliche Variation zwischen saftigem Grün & sonnigen trockenen Halmen
        const shade = 0.78 + hash(ix, iz, 6) * 0.42;
        const warm = (hash(ix, iz, 8) - 0.5) * 0.08;
        this.color.setRGB(
          Math.min(1, this.color.r * shade + warm),
          Math.min(1, this.color.g * shade + warm * 0.4),
          Math.min(1, this.color.b * shade * 0.92),
        );
        this.mesh.setColorAt(n, this.color);
        n++;
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}
