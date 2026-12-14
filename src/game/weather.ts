import * as THREE from 'three';
import type { Op } from '../core/types';

interface ChimneyPuff {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
}

/**
 * Biom-spezifisches Wetter-, Glühwürmchen- & Kaminrauch-System (sehr leichtgewichtig für iPad):
 * - Minus-Berge: sanft rieselnde Schneeflocken
 * - Mal-Wüste: warme treibende Sand- & Sonnenstäubchen
 * - Teil-Sümpfe: leuchtende grüne/violette Sporen
 * - Plus-Wald / Marktplatz: schwebende Blütenblätter & gelegentlicher leichter Sommerregen
 * - Nacht: warme tanzende Glühwürmchen über den Wiesen
 * - Häuser: sanft aufsteigender Kaminrauch
 */
export class WeatherAndLife {
  readonly group = new THREE.Group();

  private weatherPts: THREE.Points;
  private weatherMat: THREE.PointsMaterial;
  private weatherPos: Float32Array;
  private weatherPhase: Float32Array;
  private count: number;
  private activeWeatherCount: number;

  private fireflyPts: THREE.Points;
  private fireflyMat: THREE.PointsMaterial;
  private fireflyBase: Float32Array;
  private fireflyCount: number;
  private activeFireflyCount: number;

  private smokePuffs: ChimneyPuff[] = [];
  private smokeGeo = new THREE.IcosahedronGeometry(0.18, 1);
  private smokeEnabled = true;
  private lowQuality = false;

  private rainCycle = 0;
  private rainStrength = 0;

  constructor(mobile: boolean) {
    this.count = mobile ? 96 : 240;
    this.activeWeatherCount = this.count;
    this.weatherPos = new Float32Array(this.count * 3);
    this.weatherPhase = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) {
      this.weatherPos[i * 3] = (Math.random() - 0.5) * 34;
      this.weatherPos[i * 3 + 1] = Math.random() * 11;
      this.weatherPos[i * 3 + 2] = (Math.random() - 0.5) * 34;
      this.weatherPhase[i] = Math.random() * Math.PI * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.weatherPos, 3));
    this.weatherMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.14,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      fog: false,
    });
    this.weatherPts = new THREE.Points(geo, this.weatherMat);
    this.weatherPts.frustumCulled = false;
    this.group.add(this.weatherPts);

    // Magische Nacht-Glühwürmchen
    this.fireflyCount = mobile ? 36 : 85;
    this.activeFireflyCount = this.fireflyCount;
    this.fireflyBase = new Float32Array(this.fireflyCount * 3);
    for (let i = 0; i < this.fireflyCount; i++) {
      this.fireflyBase[i * 3] = (Math.random() - 0.5) * 34;
      this.fireflyBase[i * 3 + 1] = 0.6 + Math.random() * 3.8;
      this.fireflyBase[i * 3 + 2] = (Math.random() - 0.5) * 34;
    }
    const ffGeo = new THREE.BufferGeometry();
    ffGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.fireflyCount * 3), 3));
    this.fireflyMat = new THREE.PointsMaterial({
      color: 0xd8ff78,
      size: 0.18,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.fireflyPts = new THREE.Points(ffGeo, this.fireflyMat);
    this.fireflyPts.frustumCulled = false;
    this.group.add(this.fireflyPts);
  }

  /** Registriert einen Haus-Schornstein für gemütlich aufsteigende Rauchwölkchen. */
  addChimney(x: number, y: number, z: number): void {
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf0eee8,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.smokeGeo, mat);
      this.group.add(mesh);
      this.smokePuffs.push({ mesh, mat, baseX: x, baseY: y, baseZ: z, phase: i / 4 });
    }
  }

  get isRaining(): boolean {
    return this.rainStrength > 0.25;
  }

  /** Passt herumfliegende Partikel & Kaminrauch an Qualitätsstufe (🔋/🌤️/✨) an. */
  setProfile(quality: 'low' | 'med' | 'high', mobile: boolean): void {
    this.lowQuality = quality === 'low';
    this.smokeEnabled = quality !== 'low';
    this.activeWeatherCount = quality === 'low'
      ? Math.min(this.count, 32)
      : mobile ? Math.min(this.count, 64) : this.count;
    this.activeFireflyCount = quality === 'low'
      ? Math.min(this.fireflyCount, 14)
      : mobile ? Math.min(this.fireflyCount, 28) : this.fireflyCount;
    this.weatherPts.geometry.setDrawRange(0, this.activeWeatherCount);
    this.fireflyPts.geometry.setDrawRange(0, this.activeFireflyCount);
    if (!this.smokeEnabled) {
      for (const s of this.smokePuffs) s.mesh.visible = false;
    }
  }

  update(
    dt: number,
    t: number,
    heroPos: THREE.Vector3,
    biome: Op,
    night: number,
    visible: boolean,
  ): void {
    this.group.visible = visible;
    if (!visible) return;

    // Sanfter gelegentlicher Sommer-Nieselregen im Plus-Wald (ca. 35s alle 4 Minuten)
    this.rainCycle = (t % 240) / 240;
    const wantRain = biome === 'add' && this.rainCycle > 0.62 && this.rainCycle < 0.76 ? 1 : 0;
    this.rainStrength += (wantRain - this.rainStrength) * Math.min(1, dt * 0.6);

    const posAttr = this.weatherPts.geometry.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const isRain = this.rainStrength > 0.25;

    // Im 🔋-Modus bei sonnigem Wetter im Plus-Wald keine überflüssigen Blütenpartikel fliegen lassen!
    const hideCalmPetals = this.lowQuality && !isRain && biome === 'add';
    this.weatherPts.visible = !hideCalmPetals;

    if (this.weatherPts.visible) {
      // Wetter-Aussehen & Fallgeschwindigkeit nach Biom
      let fallY = 1.1;
      let driftX = 0.6;
      let driftZ = 0.3;
      if (isRain) {
        this.weatherMat.color.setHex(0xcbe8ff);
        this.weatherMat.size = 0.11;
        this.weatherMat.opacity = 0.55 * this.rainStrength;
        fallY = 9.5;
        driftX = 1.2;
      } else if (biome === 'sub') {
        this.weatherMat.color.setHex(0xf4faff);
        this.weatherMat.size = 0.16;
        this.weatherMat.opacity = 0.82;
        fallY = 1.65;
        driftX = 0.9;
      } else if (biome === 'mul') {
        this.weatherMat.color.setHex(0xf2d394);
        this.weatherMat.size = 0.11;
        this.weatherMat.opacity = 0.52;
        fallY = 0.35;
        driftX = 2.8;
        driftZ = 0.8;
      } else if (biome === 'div') {
        this.weatherMat.color.setHex(night > 0.35 ? 0x98ffaa : 0xcce888);
        this.weatherMat.size = 0.15;
        this.weatherMat.opacity = 0.68;
        fallY = -0.35; // Sumpf-Sporen steigen langsam auf!
        driftX = 0.4;
      } else {
        // Plus-Wald: zarte weiße/rosa Blütenblätter in der Sommerbrise
        this.weatherMat.color.setHex(0xfff0f2);
        this.weatherMat.size = 0.13;
        this.weatherMat.opacity = 0.58 * (1 - night * 0.6);
        fallY = 0.72;
        driftX = 1.35;
      }

      const span = 34;
      const half = span * 0.5;
      for (let i = 0; i < this.activeWeatherCount; i++) {
        const ph = this.weatherPhase[i];
        let rx = this.weatherPos[i * 3] + (driftX + Math.sin(t * 1.4 + ph) * 0.45) * dt;
        let ry = this.weatherPos[i * 3 + 1] - fallY * dt;
        let rz = this.weatherPos[i * 3 + 2] + (driftZ + Math.cos(t * 1.2 + ph) * 0.4) * dt;
        if (ry < 0) ry += 11;
        if (ry > 11) ry -= 11;
        if (rx > half) rx -= span;
        if (rx < -half) rx += span;
        if (rz > half) rz -= span;
        if (rz < -half) rz += span;
        this.weatherPos[i * 3] = rx;
        this.weatherPos[i * 3 + 1] = ry;
        this.weatherPos[i * 3 + 2] = rz;
        arr[i * 3] = heroPos.x + rx;
        arr[i * 3 + 1] = heroPos.y + ry - 0.5;
        arr[i * 3 + 2] = heroPos.z + rz;
      }
      posAttr.needsUpdate = true;
    }

    // Glühwürmchen nur bei Dämmerung & Nacht einblenden
    const ffVis = night > 0.12 && this.activeFireflyCount > 0;
    this.fireflyPts.visible = ffVis;
    if (ffVis) {
      this.fireflyMat.opacity = Math.min(0.95, (night - 0.12) * 1.35) * (0.78 + Math.sin(t * 3.8) * 0.22);
      const ffAttr = this.fireflyPts.geometry.attributes.position as THREE.BufferAttribute;
      const farr = ffAttr.array as Float32Array;
      for (let i = 0; i < this.activeFireflyCount; i++) {
        const bx = this.fireflyBase[i * 3];
        const by = this.fireflyBase[i * 3 + 1];
        const bz = this.fireflyBase[i * 3 + 2];
        farr[i * 3] = heroPos.x + bx + Math.sin(t * 1.1 + i * 1.7) * 1.2;
        farr[i * 3 + 1] = heroPos.y + by + Math.sin(t * 2.1 + i * 2.3) * 0.45;
        farr[i * 3 + 2] = heroPos.z + bz + Math.cos(t * 0.95 + i * 1.3) * 1.2;
      }
      ffAttr.needsUpdate = true;
    }

    // Gemütlicher Kaminrauch über nahen Häusern (im 🔋-Modus deaktiviert → spart ~40 Draw-Calls!)
    if (!this.smokeEnabled) return;
    for (const s of this.smokePuffs) {
      const near = Math.abs(s.baseX - heroPos.x) < 32 && Math.abs(s.baseZ - heroPos.z) < 32;
      s.mesh.visible = near;
      if (!near) continue;
      const cyc = (t * 0.22 + s.phase) % 1;
      s.mesh.position.set(
        s.baseX + Math.sin(t * 0.9 + s.phase * 6) * 0.35 * cyc + cyc * 0.55,
        s.baseY + cyc * 2.4,
        s.baseZ + Math.cos(t * 0.8 + s.phase * 5) * 0.28 * cyc,
      );
      const sc = 0.55 + cyc * 1.65;
      s.mesh.scale.set(sc, sc * 0.85, sc);
      s.mat.opacity = Math.sin(cyc * Math.PI) * 0.34;
    }
  }
}
