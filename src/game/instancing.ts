import * as THREE from 'three';
import { getModel, onModelsReady, type ModelKey } from './models';

export interface InstanceHandle {
  key: ModelKey;
  cellKey: string;
  idx: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  withFruits?: boolean;
}

interface InstanceSpec {
  handle: InstanceHandle;
  tint?: number;
}

interface CellMeshEntry {
  mesh: THREE.InstancedMesh;
  localM: THREE.Matrix4;
}

interface CellBucket {
  cx: number;
  cz: number;
  halfR: number;
  group: THREE.Group;
  entries: Map<string, CellMeshEntry[]>;
}

const CELL_SIZE = 72;

let sharedFruitGeo: THREE.BufferGeometry | null = null;
let sharedFruitMat: THREE.MeshLambertMaterial | null = null;

/** Eine einzige geteilte Geometrie für alle 8 bunten Früchte eines Obstbaums (1 Draw-Call pro Chunk!). */
function getFruitMeshParts(): { geo: THREE.BufferGeometry; mat: THREE.MeshLambertMaterial } {
  if (!sharedFruitGeo || !sharedFruitMat) {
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
    sharedFruitGeo = new THREE.BufferGeometry();
    sharedFruitGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sharedFruitGeo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    sharedFruitGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    sharedFruitMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  }
  return { geo: sharedFruitGeo, mat: sharedFruitMat };
}

/**
 * Räumlich gechunkter GPU-Instancer (72×72m Zellen mit echtem Frustum- & Distanz-Culling!):
 * - Bündelt ALLE ~550 Bäume (inkl. Obstbäume), Kakteen, Felsen & Pilze in minimale GPU-InstancedMeshes
 * - Ermöglicht große Weitsicht (70–105m) bei winziger Draw-Call-Zahl (~10–18 statt ~300!)
 * - Einzelne Instanzen (z. B. angehackte oder gefällte Bäume) lassen sich live wackeln, ausblenden & nachwachsen!
 */
export class StaticInstancer {
  readonly group = new THREE.Group();
  private raw = new Map<string, Map<ModelKey, InstanceSpec[]>>();
  private fruitRaw = new Map<string, InstanceHandle[]>();
  private cells = new Map<string, CellBucket>();
  private allKeys = new Set<ModelKey>();
  private built = false;

  private tmpM = new THREE.Matrix4();
  private tmpInst = new THREE.Matrix4();
  private tmpPos = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpEuler = new THREE.Euler();
  private tmpScl = new THREE.Vector3();

  private cellOf(x: number, z: number): string {
    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    return `${cx},${cz}`;
  }

  add(
    key: ModelKey,
    x: number,
    y: number,
    z: number,
    scale: number,
    rotY: number,
    tint?: number,
    withFruits = false,
  ): InstanceHandle {
    const cellKey = this.cellOf(x, z);
    let cellMap = this.raw.get(cellKey);
    if (!cellMap) {
      cellMap = new Map();
      this.raw.set(cellKey, cellMap);
    }
    let list = cellMap.get(key);
    if (!list) {
      list = [];
      cellMap.set(key, list);
    }
    const handle: InstanceHandle = {
      key,
      cellKey,
      idx: list.length,
      x,
      y,
      z,
      rotY,
      scale,
      withFruits,
    };
    list.push({ handle, tint });
    this.allKeys.add(key);

    if (withFruits) {
      let fList = this.fruitRaw.get(cellKey);
      if (!fList) {
        fList = [];
        this.fruitRaw.set(cellKey, fList);
      }
      fList.push(handle);
    }
    return handle;
  }

  /** Baut alle gechunkten InstancedMeshes mit echten Bounding-Spheres für automatisches Frustum-Culling. */
  finalize(): void {
    const build = (): boolean => {
      if (this.built) return true;
      for (const key of this.allKeys) {
        if (!getModel(key)) return false;
      }
      this.built = true;

      const mat4 = new THREE.Matrix4();
      const localM = new THREE.Matrix4();
      const instM = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const euler = new THREE.Euler();
      const scl = new THREE.Vector3();
      const col = new THREE.Color();
      const white = new THREE.Color(0xffffff);
      const idM = new THREE.Matrix4();

      for (const [cellKey, cellMap] of this.raw.entries()) {
        const [gx, gz] = cellKey.split(',').map(Number);
        const cx = (gx + 0.5) * CELL_SIZE;
        const cz = (gz + 0.5) * CELL_SIZE;
        const halfR = Math.hypot(CELL_SIZE * 0.5, CELL_SIZE * 0.5) + 6;
        const cGroup = new THREE.Group();
        cGroup.matrixAutoUpdate = false;
        cGroup.updateMatrix();
        this.group.add(cGroup);
        const bucket: CellBucket = { cx, cz, halfR, group: cGroup, entries: new Map() };
        this.cells.set(cellKey, bucket);

        for (const [key, list] of cellMap.entries()) {
          const tpl = getModel(key);
          if (!tpl || list.length === 0) continue;
          tpl.updateMatrixWorld(true);
          const rootInv = new THREE.Matrix4().copy(tpl.matrixWorld).invert();
          const isMushroom = key === 'mushroom_botw';
          const meshEntries: CellMeshEntry[] = [];

          tpl.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (!m.isMesh || !m.geometry) return;
            const origMat = Array.isArray(m.material) ? m.material[0] : m.material;
            if (!origMat) return;
            const matName = (origMat.name || '').toLowerCase();
            const allowTint = isMushroom ? matName.includes('mushroom_cap') : true;

            localM.multiplyMatrices(rootInv, m.matrixWorld);
            const hasTints = allowTint && list.some((s) => s.tint !== undefined);
            let mat = origMat;
            if (hasTints && origMat instanceof THREE.MeshStandardMaterial) {
              mat = origMat.clone();
              if (isMushroom) (mat as THREE.MeshStandardMaterial).color.setHex(0xffffff);
            }

            const im = new THREE.InstancedMesh(m.geometry, mat, list.length);
            im.castShadow = m.castShadow;
            im.receiveShadow = m.receiveShadow;

            for (let i = 0; i < list.length; i++) {
              const sp = list[i];
              const h = sp.handle;
              pos.set(h.x, h.y, h.z);
              quat.setFromEuler(euler.set(0, h.rotY, 0));
              scl.setScalar(h.scale);
              instM.compose(pos, quat, scl);
              mat4.multiplyMatrices(instM, localM);
              im.setMatrixAt(i, mat4);
              if (hasTints) {
                if (sp.tint !== undefined) {
                  col.setHex(sp.tint);
                  if (!isMushroom) col.lerp(white, 0.35);
                  im.setColorAt(i, col);
                } else {
                  im.setColorAt(i, isMushroom ? col.setHex(0xe8546b) : white);
                }
              }
            }
            im.instanceMatrix.needsUpdate = true;
            if (im.instanceColor) im.instanceColor.needsUpdate = true;
            im.computeBoundingSphere();
            im.frustumCulled = true;
            im.matrixAutoUpdate = false;
            im.updateMatrix();
            cGroup.add(im);
            meshEntries.push({ mesh: im, localM: localM.clone() });
          });

          bucket.entries.set(key, meshEntries);
        }

        // Obstbaum-Früchte derselben Zelle in 1 einziger Draw-Call!
        const fList = this.fruitRaw.get(cellKey);
        if (fList && fList.length > 0) {
          const { geo, mat } = getFruitMeshParts();
          const fim = new THREE.InstancedMesh(geo, mat, fList.length);
          fim.castShadow = false;
          fim.receiveShadow = false;
          for (let i = 0; i < fList.length; i++) {
            const h = fList[i];
            pos.set(h.x, h.y, h.z);
            quat.setFromEuler(euler.set(0, h.rotY, 0));
            scl.setScalar(h.scale);
            instM.compose(pos, quat, scl);
            fim.setMatrixAt(i, instM);
          }
          fim.instanceMatrix.needsUpdate = true;
          fim.computeBoundingSphere();
          fim.frustumCulled = true;
          fim.matrixAutoUpdate = false;
          fim.updateMatrix();
          cGroup.add(fim);
          bucket.entries.set('__fruits__', [{ mesh: fim, localM: idM.clone() }]);
        }
      }
      return true;
    };

    if (!build()) onModelsReady(() => build());
  }

  /** Distanz-Culling für ganze 72×72m Zellen (ergänzt das GPU-Frustum-Culling!). */
  updateCull(px: number, pz: number, maxDist: number): void {
    for (const c of this.cells.values()) {
      c.group.visible = Math.hypot(c.cx - px, c.cz - pz) < maxDist + c.halfR;
    }
  }

  /** Aktualisiert Skalierung & Neigung einer einzelnen Baum-/Kaktus-Instanz (Wackeln, Fällen, Nachwachsen!). */
  setInstanceTransform(h: InstanceHandle, scale: number, rotX = 0, rotZ = 0): void {
    const bucket = this.cells.get(h.cellKey);
    if (!bucket) return;
    const entries = bucket.entries.get(h.key);
    if (!entries) return;
    this.tmpPos.set(h.x, h.y, h.z);
    this.tmpQuat.setFromEuler(this.tmpEuler.set(rotX, h.rotY, rotZ, 'YXZ'));
    this.tmpScl.setScalar(Math.max(0, scale));
    this.tmpInst.compose(this.tmpPos, this.tmpQuat, this.tmpScl);
    for (const e of entries) {
      this.tmpM.multiplyMatrices(this.tmpInst, e.localM);
      e.mesh.setMatrixAt(h.idx, this.tmpM);
      e.mesh.instanceMatrix.needsUpdate = true;
    }
    if (h.withFruits) {
      const fList = this.fruitRaw.get(h.cellKey);
      const fEntries = bucket.entries.get('__fruits__');
      if (fList && fEntries) {
        const fi = fList.indexOf(h);
        if (fi >= 0) {
          for (const fe of fEntries) {
            fe.mesh.setMatrixAt(fi, this.tmpInst);
            fe.mesh.instanceMatrix.needsUpdate = true;
          }
        }
      }
    }
  }
}
