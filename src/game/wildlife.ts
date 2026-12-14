import * as THREE from 'three';
import { BIOME_CENTER, creekDistAt, heightAt } from '../core/layout';
import { OPS } from '../core/types';
import { PONDS } from './water';

function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/** Prüft, ob eine Position auf freier Wiese liegt (nicht auf Plätzen, Straßen, Bächen oder in Teichen). */
function isMeadowFree(x: number, z: number): boolean {
  if (Math.hypot(x, z) < 9.5) return false;
  for (const op of OPS) {
    const c = BIOME_CENTER[op];
    if (Math.hypot(x - c.x, z - c.z) < 11.5) return false;
  }
  for (const p of PONDS) {
    const dx = (x - p.x) / (p.rx + 1.2);
    const dz = (z - p.z) / (p.rz + 1.2);
    if (dx * dx + dz * dz < 1.0) return false;
  }
  const ck = creekDistAt(x, z);
  if (ck && ck.dist < ck.halfW + 1.2) return false;
  return true;
}

/**
 * 360°-Alpenpanorama am fernen Horizont (Hyrule-Weite!) + instanzierte Wildblumen,
 * Waldfarne, flatternde Schmetterlinge und hoch kreisende Vögel – gesamt nur 5 Draw-Calls!
 */
export class WildlifeAndHorizon {
  readonly group = new THREE.Group();
  private horizonMesh: THREE.Mesh;
  private horizonU = {
    uHorizon: { value: new THREE.Color(0x9cd0f2) },
    uSunColor: { value: new THREE.Color(0xfff0d0) },
    uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.38).normalize() },
  };

  private uTime = { value: 0 };
  private wildflowers: THREE.InstancedMesh;
  private wfTotal = 0;
  private ferns: THREE.InstancedMesh;
  private fernTotal = 0;
  private birds: THREE.InstancedMesh;
  private birdData: Array<{ cx: number; cz: number; r: number; y: number; spd: number; ph: number; sc: number }> = [];
  private activeBirds = 0;
  private butterflies: THREE.InstancedMesh;
  private bfData: Array<{ ox: number; oz: number; r: number; y: number; spd: number; ph: number }> = [];
  private activeButterflies = 0;
  private tick = 0;

  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpE = new THREE.Euler();
  private tmpP = new THREE.Vector3();
  private tmpS = new THREE.Vector3();

  constructor(mobile: boolean) {
    this.horizonMesh = this.buildHorizonMountains();
    this.group.add(this.horizonMesh);

    this.wildflowers = this.buildWildflowers(mobile ? 320 : 850);
    this.wfTotal = this.wildflowers.count;
    this.group.add(this.wildflowers);

    this.ferns = this.buildFerns(mobile ? 180 : 450);
    this.fernTotal = this.ferns.count;
    this.group.add(this.ferns);

    this.birds = this.buildBirds(mobile ? 8 : 16);
    this.activeBirds = this.birdData.length;
    this.group.add(this.birds);

    this.butterflies = this.buildButterflies(mobile ? 10 : 20);
    this.activeButterflies = this.bfData.length;
    this.group.add(this.butterflies);
  }

  /** Reduziert herumfliegende Schmetterlinge/Vögel sowie Wiesenblumen/Farne im 🔋-Modus spürbar. */
  setProfile(quality: 'low' | 'med' | 'high', mobile: boolean): void {
    const low = quality === 'low';
    this.wildflowers.count = Math.min(this.wfTotal, low ? (mobile ? 110 : 180) : mobile ? 220 : this.wfTotal);
    this.ferns.count = Math.min(this.fernTotal, low ? (mobile ? 55 : 100) : mobile ? 120 : this.fernTotal);
    this.ferns.receiveShadow = !mobile && !low;
    this.activeBirds = Math.min(this.birdData.length, low ? 3 : mobile ? 6 : this.birdData.length);
    this.birds.count = this.activeBirds;
    this.birds.visible = this.activeBirds > 0;
    this.activeButterflies = low ? 0 : Math.min(this.bfData.length, mobile ? 5 : this.bfData.length);
    this.butterflies.count = this.activeButterflies;
    if (this.activeButterflies === 0) this.butterflies.visible = false;
  }

  /** Majestätisches 360°-Bergpanorama am fernen Horizont mit atmosphärischer Luftperspektive & Alpenglühen. */
  private buildHorizonMountains(): THREE.Mesh {
    const segs = 96;
    const rad = 128;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];

    const peakHeight = (a: number): number => {
      // Mehrere überlagerte alpine Bergketten-Oktaven
      const n1 = Math.sin(a * 5.0 + 0.4) * 0.5 + 0.5;
      const n2 = Math.sin(a * 11.0 - 1.2) * 0.5 + 0.5;
      const n3 = Math.abs(Math.sin(a * 23.0 + 2.1));
      const ridge = Math.pow(n1 * 0.55 + n2 * 0.30 + n3 * 0.15, 1.35);
      return 12 + ridge * 46;
    };

    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const h = peakHeight(a);

      // Unten (Fuß der Berge), Mitte (Felswand), Gipfel (Schnee!)
      const levels: Array<[number, number, [number, number, number]]> = [
        [rad + 10, -14, [0.36, 0.46, 0.56]],
        [rad + 4, h * 0.48, [0.44, 0.50, 0.58]],
        [rad, h, h > 34 ? [0.94, 0.96, 0.99] : [0.56, 0.62, 0.68]],
      ];
      for (const [r, y, c] of levels) {
        pos.push(ca * r, y, sa * r);
        col.push(c[0], c[1], c[2]);
      }
      if (i > 0) {
        const b = (i - 1) * 3;
        const n = i * 3;
        idx.push(b, b + 1, n, b + 1, n + 1, n);
        idx.push(b + 1, b + 2, n + 1, b + 2, n + 2, n + 1);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();

    const mat = new THREE.ShaderMaterial({
      uniforms: this.horizonU,
      side: THREE.DoubleSide,
      fog: false,
      depthWrite: false,
      vertexShader: `
        attribute vec3 color;
        varying vec3 vCol;
        varying vec3 vNormalW;
        varying float vH;
        varying vec3 vDir;
        void main() {
          vCol = color;
          vNormalW = normalize(normal);
          vH = position.y;
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uHorizon;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        varying vec3 vCol;
        varying vec3 vNormalW;
        varying float vH;
        varying vec3 vDir;
        void main() {
          // Zartes Sonnenlicht & Alpenglühen auf fernen Gipfeln
          float ndl = max(0.0, dot(vNormalW, normalize(uSunDir))) * 0.5 + 0.5;
          vec3 lit = vCol * mix(vec3(0.70, 0.80, 0.96), uSunColor * 1.15, ndl);
          // Luftperspektive: Fuß verschmilzt weich in den Horizont-Dunst, Gipfel ragen klar heraus!
          float haze = smoothstep(52.0, -2.0, vH) * 0.72 + 0.20;
          float sunGlow = pow(max(0.0, dot(normalize(vDir), normalize(uSunDir))), 6.0) * 0.25;
          vec3 finalCol = mix(lit, uHorizon + uSunColor * sunGlow, clamp(haze, 0.15, 0.94));
          gl_FragColor = vec4(finalCol, 1.0);
        }
      `,
    });

    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = -0.5;
    m.frustumCulled = false;
    return m;
  }

  /** Hunderte instanzierte Wiesen-Wildblumen (1 Draw-Call, wiegen sanft im Wind!). */
  private buildWildflowers(count: number): THREE.InstancedMesh {
    const rng = seeded(1234);
    const geo = new THREE.BufferGeometry();
    // Stängel + 4 kleine Blütenblätter (gekreuzte Dreiecke, super leicht!)
    const v: number[] = [
      // Stängel
      -0.015, 0, 0, 0.015, 0, 0, 0, 0.28, 0,
      // Blütenkrone (4 kleine geneigte Blütenblätter)
      0, 0.28, 0, -0.09, 0.34, -0.05, 0.09, 0.34, -0.05,
      0, 0.28, 0, 0.09, 0.34, 0.05, -0.09, 0.34, 0.05,
      0, 0.28, 0, -0.05, 0.34, 0.09, -0.05, 0.34, -0.09,
      0, 0.28, 0, 0.05, 0.34, -0.09, 0.05, 0.34, 0.09,
    ];
    const col: number[] = [
      0.22, 0.48, 0.18, 0.22, 0.48, 0.18, 0.30, 0.62, 0.22,
      1, 1, 1, 1, 1, 1, 1, 1, 1,
      1, 1, 1, 1, 1, 1, 1, 1, 1,
      1, 1, 1, 1, 1, 1, 1, 1, 1,
      1, 1, 1, 1, 1, 1, 1, 1, 1,
    ];
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.customProgramCacheKey = () => 'wildflower_sway';
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `vec3 transformed = position;
         float sw = sin(uTime * 2.1 + instanceMatrix[3].x * 0.8 + instanceMatrix[3].z * 0.7) * 0.09 * position.y;
         transformed.x += sw; transformed.z += sw * 0.6;`,
      );
    };

    const im = new THREE.InstancedMesh(geo, mat, count);
    const palette = [0xfff8dc, 0xffd84d, 0x8cc8ff, 0xf28ca8, 0xc8a4f2, 0xff9a62];
    const c = new THREE.Color();
    let n = 0;
    for (let tries = 0; tries < count * 4 && n < count; tries++) {
      const x = (rng() - 0.5) * 116;
      const z = (rng() - 0.5) * 116;
      // Schnee- & Wüstenquadrant nur spärlich
      if (x > 4 && z < -4 && rng() < 0.85) continue;
      if (x < -4 && z > 4 && rng() < 0.80) continue;
      if (!isMeadowFree(x, z)) continue;
      const s = 0.75 + rng() * 0.75;
      this.tmpP.set(x, heightAt(x, z), z);
      this.tmpS.set(s, s, s);
      this.tmpQ.setFromEuler(this.tmpE.set(0, rng() * Math.PI * 2, 0));
      this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
      im.setMatrixAt(n, this.tmpM);
      im.setColorAt(n, c.setHex(palette[Math.floor(rng() * palette.length)]));
      n++;
    }
    im.count = n;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    return im;
  }

  /** Üppige Waldfarne (6 geschwungene Wedel pro Farn, 1 Draw-Call!). */
  private buildFerns(count: number): THREE.InstancedMesh {
    const rng = seeded(5678);
    const geo = new THREE.BufferGeometry();
    const v: number[] = [];
    const col: number[] = [];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + (k % 2) * 0.25;
      const dx = Math.cos(a), dz = Math.sin(a);
      const px = -dz, pz = dx;
      const len = 0.55 + (k % 2) * 0.14;
      const w = 0.12;
      // 2-Segment geschwungener Farnwedel
      v.push(
        0, 0.04, 0,
        dx * len * 0.5 - px * w, 0.28, dz * len * 0.5 - pz * w,
        dx * len * 0.5 + px * w, 0.28, dz * len * 0.5 + pz * w,
        dx * len * 0.5 - px * w, 0.28, dz * len * 0.5 - pz * w,
        dx * len, 0.16, dz * len,
        dx * len * 0.5 + px * w, 0.28, dz * len * 0.5 + pz * w,
      );
      col.push(
        0.18, 0.38, 0.14, 0.34, 0.62, 0.22, 0.34, 0.62, 0.22,
        0.34, 0.62, 0.22, 0.48, 0.78, 0.28, 0.34, 0.62, 0.22,
      );
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.customProgramCacheKey = () => 'fern_sway';
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `vec3 transformed = position;
         float sw = sin(uTime * 1.6 + instanceMatrix[3].x * 0.6 + instanceMatrix[3].z * 0.5) * 0.08 * length(position.xz);
         transformed.y += sw; transformed.x += sw * 0.5;`,
      );
    };

    const im = new THREE.InstancedMesh(geo, mat, count);
    im.receiveShadow = true;
    const c = new THREE.Color();
    let n = 0;
    for (let tries = 0; tries < count * 4 && n < count; tries++) {
      const x = (rng() - 0.5) * 116;
      const z = (rng() - 0.5) * 116;
      // Vor allem im Wald (add), Sumpf (div) und rund um den Marktplatz
      if (x > 6 && z < -6) continue;
      if (x < -6 && z > 6) continue;
      if (!isMeadowFree(x, z)) continue;
      const s = 0.75 + rng() * 0.75;
      this.tmpP.set(x, heightAt(x, z) - 0.02, z);
      this.tmpS.set(s, s, s);
      this.tmpQ.setFromEuler(this.tmpE.set(0, rng() * Math.PI * 2, 0));
      this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
      im.setMatrixAt(n, this.tmpM);
      const tone = 0.82 + rng() * 0.34;
      im.setColorAt(n, c.setRGB(tone, tone, tone));
      n++;
    }
    im.count = n;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    return im;
  }

  /** Kreisende Vögel am Himmel mit schlagenden Flügeln (1 Draw-Call!). */
  private buildBirds(count: number): THREE.InstancedMesh {
    const rng = seeded(7777);
    const geo = new THREE.BufferGeometry();
    // 2 schlanke Flügel-Dreiecke (X = Spannweite, Z = Flugrichtung)
    const v = new Float32Array([
      0, 0, 0.25, 0, 0, -0.20, -0.65, 0.05, -0.08,
      0, 0, 0.25, 0.65, 0.05, -0.08, 0, 0, -0.20,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(v, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshBasicMaterial({ color: 0x263242, side: THREE.DoubleSide });
    mat.customProgramCacheKey = () => 'bird_flap';
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `vec3 transformed = position;
         float flap = sin(uTime * 7.5 + instanceMatrix[3].x * 0.4 + instanceMatrix[3].z * 0.4);
         transformed.y += abs(position.x) * flap * 0.45;`,
      );
    };

    const im = new THREE.InstancedMesh(geo, mat, count);
    im.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      this.birdData.push({
        cx: (rng() - 0.5) * 70,
        cz: (rng() - 0.5) * 70,
        r: 14 + rng() * 24,
        y: 16 + rng() * 14,
        spd: (0.16 + rng() * 0.14) * (i % 2 ? 1 : -1),
        ph: rng() * Math.PI * 2,
        sc: 0.75 + rng() * 0.55,
      });
    }
    return im;
  }

  /** Bunte flatternde Schmetterlinge über den Blumenwiesen rund um den Helden (1 Draw-Call!). */
  private buildButterflies(count: number): THREE.InstancedMesh {
    const rng = seeded(4321);
    const geo = new THREE.BufferGeometry();
    const v = new Float32Array([
      0, 0, 0.08, 0, 0, -0.08, -0.14, 0.04, 0.02,
      0, 0, 0.08, 0.14, 0.04, 0.02, 0, 0, -0.08,
    ]);
    geo.setAttribute('position', new THREE.BufferAttribute(v, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    mat.customProgramCacheKey = () => 'bf_flap';
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `vec3 transformed = position;
         float fl = sin(uTime * 19.0 + instanceMatrix[3].x * 3.1 + instanceMatrix[3].z * 2.7);
         transformed.y += abs(position.x) * fl * 1.1;`,
      );
    };

    const im = new THREE.InstancedMesh(geo, mat, count);
    im.frustumCulled = false;
    const cols = [0xffb830, 0x62c4ff, 0xfff08a, 0xff85a8, 0xd8a8ff];
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      this.bfData.push({
        ox: (rng() - 0.5) * 28,
        oz: (rng() - 0.5) * 28,
        r: 1.5 + rng() * 3.0,
        y: 0.65 + rng() * 1.5,
        spd: 0.7 + rng() * 0.8,
        ph: rng() * Math.PI * 2,
      });
      im.setColorAt(i, c.setHex(cols[i % cols.length]));
    }
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    return im;
  }

  update(
    t: number,
    camPos: THREE.Vector3,
    heroPos: THREE.Vector3,
    skyHorizon: THREE.Color,
    sunColor: THREE.Color,
    sunDir: THREE.Vector3,
    daylight: number,
    visible: boolean,
  ): void {
    this.group.visible = visible;
    if (!visible) return;
    this.uTime.value = t;

    // Bergpanorama folgt weich der Kamera -> endloser Horizont aus jeder Position!
    this.horizonMesh.position.set(camPos.x, 0, camPos.z);
    this.horizonU.uHorizon.value.copy(skyHorizon);
    this.horizonU.uSunColor.value.copy(sunColor);
    this.horizonU.uSunDir.value.copy(sunDir);

    // Kreisende Vögel aktualisieren (im sparsamen Takt)
    this.tick++;
    if (this.activeBirds > 0 && this.tick % 2 === 0) {
      for (let i = 0; i < this.activeBirds; i++) {
        const b = this.birdData[i];
        const ang = b.ph + t * b.spd;
        const x = b.cx + Math.cos(ang) * b.r;
        const z = b.cz + Math.sin(ang) * b.r;
        const y = b.y + Math.sin(t * 0.7 + b.ph) * 1.4;
        const yaw = b.spd > 0 ? -ang : -ang + Math.PI;
        this.tmpP.set(x, y, z);
        this.tmpS.setScalar(b.sc);
        this.tmpQ.setFromEuler(this.tmpE.set(0, yaw, b.spd > 0 ? 0.18 : -0.18));
        this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
        this.birds.setMatrixAt(i, this.tmpM);
      }
      this.birds.instanceMatrix.needsUpdate = true;
    }

    // Schmetterlinge (am hellen Tag / in der Goldenen Stunde aktiv; im 🔋-Modus deaktiviert)
    this.butterflies.visible = this.activeButterflies > 0 && daylight > 0.35;
    if (this.butterflies.visible) {
      for (let i = 0; i < this.activeButterflies; i++) {
        const bf = this.bfData[i];
        const a = bf.ph + t * bf.spd;
        const bx = heroPos.x + ((bf.ox - heroPos.x + 16) % 32 + 32) % 32 - 16 + Math.cos(a) * bf.r;
        const bz = heroPos.z + ((bf.oz - heroPos.z + 16) % 32 + 32) % 32 - 16 + Math.sin(a * 1.3) * bf.r;
        const by = heightAt(bx, bz) + bf.y + Math.sin(t * 2.4 + bf.ph) * 0.35;
        this.tmpP.set(bx, by, bz);
        this.tmpS.setScalar(1);
        this.tmpQ.setFromEuler(this.tmpE.set(0, -a, 0));
        this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
        this.butterflies.setMatrixAt(i, this.tmpM);
      }
      this.butterflies.instanceMatrix.needsUpdate = true;
    }
  }
}
