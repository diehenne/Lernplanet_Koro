import * as THREE from 'three';
import { heightAt } from '../core/layout';

interface StaticShadowSpec {
  x: number;
  y: number;
  z: number;
  r: number;
  alpha: number;
}

/**
 * Ultraleichte, weiche Zelda-BotW-Kontakt-Schatten (gesamt nur 2 Draw-Calls!):
 * - Statisches InstancedMesh unter Bäumen, Häusern, Felsen, Marktständen, Türmen, NPCs
 * - Dynamisches InstancedMesh unter Held (skaliert weich beim Springen/Gleiten!), Welpe, Schafen, Hühnern & Schleimen
 * Erdet alle Objekte wunderschön plastisch auf dem Boden — selbst auf günstigen Android-Tablets bei ~0,1 ms GPU-Zeit!
 */
export class ContactShadows {
  readonly group = new THREE.Group();
  private staticSpecs: StaticShadowSpec[] = [];
  private staticMesh: THREE.InstancedMesh | null = null;
  private dynMesh: THREE.InstancedMesh;
  private mat: THREE.MeshBasicMaterial;
  private geo: THREE.PlaneGeometry;
  private maxDyn = 48;

  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private dynIdx = 0;

  constructor() {
    const tex = this.makeBlobTexture();
    this.geo = new THREE.PlaneGeometry(2, 2);
    this.mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.dynMesh = new THREE.InstancedMesh(this.geo, this.mat, this.maxDyn);
    this.dynMesh.frustumCulled = false;
    this.dynMesh.count = 0;
    this.dynMesh.renderOrder = 1;
    this.group.add(this.dynMesh);
  }

  /** Weicher, leicht kühler BotW-Radial-Schatten (kein hartes, schmutziges Schwarz). */
  private makeBlobTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 3, 32, 32, 30);
    grad.addColorStop(0, 'rgba(20, 34, 52, 0.85)');
    grad.addColorStop(0.55, 'rgba(24, 40, 62, 0.42)');
    grad.addColorStop(1, 'rgba(24, 40, 62, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  /** Registriert einen statischen Kontaktschatten für ein festes Welt-Objekt. */
  addStatic(x: number, z: number, radius: number, alpha = 1): void {
    this.staticSpecs.push({ x, y: heightAt(x, z) + 0.045, z, r: radius, alpha });
  }

  /** Baut das gemeinsame statische InstancedMesh (1 einziger Draw-Call für hunderte Objekte!). */
  finalize(): void {
    if (this.staticMesh) {
      this.group.remove(this.staticMesh);
      this.staticMesh.dispose();
    }
    const n = this.staticSpecs.length;
    if (n === 0) return;
    const im = new THREE.InstancedMesh(this.geo, this.mat, n);
    im.frustumCulled = false;
    im.renderOrder = 1;
    for (let i = 0; i < n; i++) {
      const sp = this.staticSpecs[i];
      this.p.set(sp.x, sp.y, sp.z);
      this.s.set(sp.r, sp.r, 1);
      this.m.compose(this.p, this.q, this.s);
      im.setMatrixAt(i, this.m);
    }
    im.instanceMatrix.needsUpdate = true;
    im.matrixAutoUpdate = false;
    im.updateMatrix();
    this.staticMesh = im;
    this.group.add(im);
  }

  /** Startet den dynamischen Schatten-Frame für Held, Welpe, Tiere & Schleime. */
  beginDynamic(visible: boolean, night: number, stronger = false): void {
    this.group.visible = visible;
    this.dynIdx = 0;
    // Ohne Echtzeit-ShadowMap (🔋-Modus) tragen die weichen Kontaktschatten die volle Boden-Plastizität!
    const base = stronger ? 0.58 : 0.42;
    this.mat.opacity = base * (1 - night * 0.45);
  }

  /** Fügt einen dynamischen Kontaktschatten hinzu (heightAbove verkleinert den Schatten beim Springen/Gleiten!). */
  pushDynamic(x: number, z: number, radius: number, heightAbove = 0): void {
    if (this.dynIdx >= this.maxDyn) return;
    const fade = Math.max(0.28, 1 - Math.max(0, heightAbove) * 0.14);
    const r = radius * fade;
    this.p.set(x, heightAt(x, z) + 0.05, z);
    this.s.set(r, r, 1);
    this.m.compose(this.p, this.q, this.s);
    this.dynMesh.setMatrixAt(this.dynIdx++, this.m);
  }

  /** Schließt den dynamischen Schatten-Frame ab. */
  endDynamic(): void {
    this.dynMesh.count = this.dynIdx;
    if (this.dynIdx > 0) this.dynMesh.instanceMatrix.needsUpdate = true;
  }
}
