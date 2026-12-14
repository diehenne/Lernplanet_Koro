import * as THREE from 'three';
import { getModel, onModelsReady, type ModelKey } from './models';

interface InstanceSpec {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  tint?: number;
}

/**
 * Bündelt hunderte statische Blender-GLB-Objekte (z. B. Felsen & Pilze in allen Biomen)
 * in wenige GPU-InstancedMeshes → reduziert hunderte Draw-Calls auf ca. 2–4!
 * Unterstützt individuelle Farbtönung pro Instanz (z. B. Schneefelsen, Wüstenfelsen, Sumpf-Pilze).
 */
export class StaticInstancer {
  readonly group = new THREE.Group();
  private buckets = new Map<ModelKey, InstanceSpec[]>();
  private built = false;

  add(key: ModelKey, x: number, y: number, z: number, scale: number, rotY: number, tint?: number): void {
    let list = this.buckets.get(key);
    if (!list) {
      list = [];
      this.buckets.set(key, list);
    }
    list.push({ x, y, z, rotY, scale, tint });
  }

  /** Baut alle InstancedMeshes, sobald die Blender-GLBs geladen sind. */
  finalize(): void {
    const build = (): boolean => {
      if (this.built) return true;
      for (const key of this.buckets.keys()) {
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

      for (const [key, list] of this.buckets.entries()) {
        const tpl = getModel(key);
        if (!tpl || list.length === 0) continue;
        tpl.updateMatrixWorld(true);
        const rootInv = new THREE.Matrix4().copy(tpl.matrixWorld).invert();
        const isMushroom = key === 'mushroom_botw';

        tpl.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (!m.isMesh || !m.geometry) return;
          const origMat = Array.isArray(m.material) ? m.material[0] : m.material;
          if (!origMat) return;
          const matName = (origMat.name || '').toLowerCase();
          const allowTint = isMushroom
            ? matName.includes('mushroom_cap')
            : true;

          // Instanz-Matrix des Sub-Meshes relativ zum GLB-Ursprung
          localM.multiplyMatrices(rootInv, m.matrixWorld);

          const hasTints = allowTint && list.some((s) => s.tint !== undefined);
          let mat = origMat;
          if (hasTints && origMat instanceof THREE.MeshStandardMaterial) {
            mat = origMat.clone();
            // Bei Pilzkappen neutralisieren wir die Grundfarbe auf Weiß, damit per-Instance-Farben exakt treffen!
            if (isMushroom) (mat as THREE.MeshStandardMaterial).color.setHex(0xffffff);
          }

          const im = new THREE.InstancedMesh(m.geometry, mat, list.length);
          im.castShadow = m.castShadow;
          im.receiveShadow = m.receiveShadow;
          im.frustumCulled = false;

          for (let i = 0; i < list.length; i++) {
            const sp = list[i];
            pos.set(sp.x, sp.y, sp.z);
            quat.setFromEuler(euler.set(0, sp.rotY, 0));
            scl.setScalar(sp.scale);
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
          im.matrixAutoUpdate = false;
          im.updateMatrix();
          this.group.add(im);
        });
      }
      return true;
    };

    if (!build()) onModelsReady(() => build());
  }
}
