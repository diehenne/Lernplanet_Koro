import * as THREE from 'three';
import { CREEKS, POND_BASINS, creekDistAt, heightAt, type CreekDef, type PondBasin } from '../core/layout';
import { createLily, createRock } from './nature';
import { pathTexture } from './textures';

export type PondDef = PondBasin;
/** Natürliche Quell- & Mündungs-Seen an den Bachläufen (aus layout.ts). */
export const PONDS: PondDef[] = POND_BASINS;

/** Liefert die Wasseroberflächen-Höhe, wenn (x,z) in einem Bach oder See liegt, sonst null. */
export function waterSurfaceAt(x: number, z: number): number | null {
  for (const p of PONDS) {
    const r = Math.hypot((x - p.x) / p.rx, (z - p.z) / p.rz);
    if (r < 0.96) return heightAt(p.x, p.z) + 0.44;
  }
  const ck = creekDistAt(x, z);
  if (ck && ck.dist < ck.halfW * 1.04) return -0.14;
  return null;
}

function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/**
 * Stilisierte-realistische BotW-Wasserflächen:
 * - Animierte Wellen-Normalen mit tanzenden Sonnen-Glitzern
 * - Echte Fresnel-Himmelsreflexion (reagiert live auf Goldene Stunde & Dämmerung!)
 * - Tiefenverlauf (klares Türkis am Ufer -> tiefes Saphirblau in der Mitte)
 * - Animierter weißer Uferschaum + Kiesel-/Felsufer + Seerosen
 */
interface KoiFish {
  group: THREE.Group;
  tail: THREE.Mesh;
  pond: PondDef;
  baseY: number;
  ang: number;
  orbitR: number;
  speed: number;
  flee: number;
}

export class WaterSystem {
  readonly group = new THREE.Group();
  private fish: KoiFish[] = [];
  private uniforms: Array<{
    uTime: { value: number };
    uSky: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uFast: { value: number };
  }> = [];

  constructor() {
    const rng = seeded(909);
    const fishBodyGeo = new THREE.SphereGeometry(0.11, 8, 6);
    const fishTailGeo = new THREE.ConeGeometry(0.08, 0.19, 4);
    fishTailGeo.rotateX(Math.PI / 2);
    const fishCols = [0xf26835, 0xffbe3d, 0xf8f3eb, 0xe84d3c];
    const fishMats = fishCols.map((col) => new THREE.MeshLambertMaterial({ color: col }));

    for (const p of PONDS) {
      // Die Teichmulde ist ~0.58m tief eingegraben → Wasserspiegel liegt natürlich eingebettet auf +0.44m über Beckengrund!
      const y = heightAt(p.x, p.z) + 0.44;
      const u = {
        uTime: { value: 0 },
        uSky: { value: new THREE.Color(0x9cd0f2) },
        uSunColor: { value: new THREE.Color(0xfff0d0) },
        uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.38).normalize() },
        uShallow: { value: new THREE.Color(p.shallow) },
        uDeep: { value: new THREE.Color(p.deep) },
        uFast: { value: 0 },
      };
      this.uniforms.push(u);

      // Sanft abfallender sandig-steiniger Uferrand unter dem Wasser
      const bedGeo = new THREE.CircleGeometry(1.14, 28);
      bedGeo.rotateX(-Math.PI / 2);
      const bedMat = new THREE.MeshLambertMaterial({
        color: 0x9c8e72,
        map: pathTexture(),
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      });
      const bed = new THREE.Mesh(bedGeo, bedMat);
      bed.position.set(p.x, y - 0.36, p.z);
      bed.scale.set(p.rx, 1, p.rz);
      bed.receiveShadow = true;
      bed.matrixAutoUpdate = false;
      bed.updateMatrix();
      this.group.add(bed);

      // Animierte BotW-Wasseroberfläche
      const wGeo = new THREE.CircleGeometry(1.0, 32);
      wGeo.rotateX(-Math.PI / 2);
      const wMat = new THREE.ShaderMaterial({
        uniforms: u,
        transparent: true,
        depthWrite: false,
        vertexShader: `
          uniform float uTime;
          varying vec2 vLocal;
          varying vec3 vWorldPos;
          void main() {
            vLocal = position.xz;
            vec3 pos = position;
            vec4 wp = modelMatrix * vec4(pos, 1.0);
            float r = length(vLocal);
            float ripple = sin(wp.x * 1.9 + uTime * 2.0) * cos(wp.z * 1.7 - uTime * 1.6) * 0.025 * (1.0 - r * 0.65);
            wp.y += ripple;
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uSky;
          uniform vec3 uSunColor;
          uniform vec3 uSunDir;
          uniform vec3 uShallow;
          uniform vec3 uDeep;
          uniform float uFast;
          varying vec2 vLocal;
          varying vec3 vWorldPos;

          float wave(vec2 p, float t) {
            float w = 0.0;
            w += sin(p.x * 2.6 + t * 1.8 + sin(p.y * 1.9 - t * 1.1)) * 0.5;
            w += cos(p.y * 3.1 - t * 1.5 + cos(p.x * 2.2 + t * 1.3)) * 0.35;
            w += sin((p.x + p.y) * 4.4 + t * 2.4) * 0.15;
            return w;
          }

          void main() {
            // Organische Teich-Kontur statt perfekter Kreis
            float ang = atan(vLocal.y, vLocal.x);
            float warp = 1.0 + 0.08 * sin(ang * 3.0 + 0.7) + 0.05 * cos(ang * 5.0 - 0.4);
            float r = length(vLocal) / warp;
            if (r > 1.0) discard;

            vec2 wp = vWorldPos.xz;
            float depth = smoothstep(0.98, 0.18, r);
            vec3 waterCol = mix(uShallow, uDeep, pow(depth, 0.85));

            // Schneller Tablet-Pfad im 🔋-Modus (spart 12 sin/cos pro Pixel bei schönem Glitzer-Look!)
            if (uFast > 0.5) {
              float w = sin(wp.x * 2.4 + uTime * 1.7) * cos(wp.y * 2.2 - uTime * 1.4);
              vec3 col = mix(waterCol, mix(uSky * 1.05, uSunColor, 0.22), 0.34 + w * 0.06);
              col += uSunColor * smoothstep(0.65, 0.98, w * 0.5 + 0.5) * 0.28;
              float shoreBand = smoothstep(0.78, 0.94, r) * (1.0 - smoothstep(0.95, 1.0, r));
              col = mix(col, vec3(0.97, 0.99, 1.0), shoreBand * 0.65);
              float alpha = smoothstep(1.0, 0.86, r) * mix(0.72, 0.90, depth);
              gl_FragColor = vec4(col, alpha);
              return;
            }

            // Normale aus 2D-Wellen-Ableitung
            float e = 0.12;
            float h0 = wave(wp, uTime);
            float hx = wave(wp + vec2(e, 0.0), uTime);
            float hz = wave(wp + vec2(0.0, e), uTime);
            vec3 N = normalize(vec3((h0 - hx) * 0.55, 1.0, (h0 - hz) * 0.55));

            vec3 V = normalize(cameraPosition - vWorldPos);
            vec3 L = normalize(uSunDir);

            // Sanfte Kaustik-Lichtlinien im flachen Bereich
            float caustic = smoothstep(0.35, 0.85, sin(wp.x * 3.5 + uTime * 1.4) * cos(wp.y * 3.2 - uTime * 1.2) * 0.5 + 0.5);
            waterCol += uSunColor * caustic * (1.0 - depth * 0.7) * 0.16;

            // Fresnel-Himmelsreflexion (glänzt golden bei Sonnenuntergang!)
            float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.2);
            vec3 reflSky = mix(uSky * 1.1, uSunColor, 0.25);
            vec3 col = mix(waterCol, reflSky, clamp(fresnel * 0.82 + 0.10, 0.0, 0.92));

            // Tanzende Sonnen-Glanzpunkte auf den Wellen
            vec3 H = normalize(L + V);
            float spec = pow(max(0.0, dot(N, H)), 96.0);
            float specSoft = pow(max(0.0, dot(N, H)), 18.0);
            col += uSunColor * (spec * 1.5 + specSoft * 0.18);

            // Animierter weißer BotW-Uferschaum!
            float foamWave = sin(r * 24.0 - uTime * 2.6 + h0 * 2.0) * 0.5 + 0.5;
            float shoreBand = smoothstep(0.76, 0.94, r) * (1.0 - smoothstep(0.95, 1.0, r));
            float foam = shoreBand * smoothstep(0.35, 0.78, foamWave + smoothstep(0.86, 0.95, r) * 0.5);
            col = mix(col, vec3(0.97, 0.99, 1.0), foam * 0.75);

            // Weicher Übergang am alleräußersten Rand
            float alpha = smoothstep(1.0, 0.86, r) * mix(0.72, 0.92, depth);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });
      const water = new THREE.Mesh(wGeo, wMat);
      water.position.set(p.x, y, p.z);
      water.scale.set(p.rx, 1, p.rz);
      water.renderOrder = 2;
      water.matrixAutoUpdate = false;
      water.updateMatrix();
      this.group.add(water);

      // Natürliche Ufersteine rund um den Teich
      const stones = 7;
      for (let i = 0; i < stones; i++) {
        const a = (i / stones) * Math.PI * 2 + rng() * 0.5;
        const dist = 0.96 + rng() * 0.12;
        const sx = p.x + Math.cos(a) * p.rx * dist;
        const sz = p.z + Math.sin(a) * p.rz * dist;
        const rock = createRock(rng, 0x868a84);
        rock.scale.setScalar(0.35 + rng() * 0.45);
        rock.position.set(sx, heightAt(sx, sz) - 0.05, sz);
        rock.rotation.y = rng() * Math.PI * 2;
        rock.matrixAutoUpdate = false;
        rock.updateMatrix();
        this.group.add(rock);
      }

      // Seerosen auf der Wasseroberfläche
      if (p.lilies) {
        for (let i = 0; i < 4; i++) {
          const a = rng() * Math.PI * 2;
          const d = 0.25 + rng() * 0.45;
          const lily = createLily();
          lily.position.set(p.x + Math.cos(a) * p.rx * d, y + 0.01, p.z + Math.sin(a) * p.rz * d);
          lily.scale.setScalar(0.65 + rng() * 0.45);
          lily.rotation.y = rng() * Math.PI * 2;
          lily.matrixAutoUpdate = false;
          lily.updateMatrix();
          this.group.add(lily);
        }
      }

      // Lebendige Kois / Teichfische unter der Wasseroberfläche (geteilte Geometrie & Material!)
      for (let i = 0; i < 4; i++) {
        const fg = new THREE.Group();
        const fmat = fishMats[i % fishMats.length];
        const body = new THREE.Mesh(fishBodyGeo, fmat);
        body.scale.set(0.58, 0.65, 1.9);
        const tail = new THREE.Mesh(fishTailGeo, fmat);
        tail.position.z = -0.22;
        fg.add(body, tail);
        this.group.add(fg);
        this.fish.push({
          group: fg,
          tail,
          pond: p,
          baseY: y - 0.14 - rng() * 0.08,
          ang: rng() * Math.PI * 2,
          orbitR: 0.28 + rng() * 0.42,
          speed: (0.42 + rng() * 0.32) * (i % 2 === 0 ? 1 : -1),
          flee: 0,
        });
      }
    }

    // 2. Geschwungene, sichtbar fließende Bäche (je nur 1 Draw-Call + sanft gesetzte Uferkiesel!)
    for (const c of CREEKS) {
      this.buildCreek(c, rng);
    }
  }

  /** Baut ein zusammenhängendes, fließendes Bach-Band mit Strömungs-Shader & natürlichen Ufersteinen. */
  private buildCreek(c: CreekDef, rng: () => number): void {
    const pts = c.points;
    const n = pts.length;
    if (n < 2) return;

    const waterY = -0.14;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let accLen = 0;

    for (let i = 0; i < n; i++) {
      const prev = pts[Math.max(0, i - 1)];
      const cur = pts[i];
      const next = pts[Math.min(n - 1, i + 1)];
      if (i > 0) accLen += Math.hypot(cur.x - prev.x, cur.z - prev.z);
      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const tl = Math.hypot(tx, tz) || 1;
      // Normale quer zum Bach
      const nx = -tz / tl;
      const nz = tx / tl;
      // Leicht variierende natürliche Bachbreite
      const w = c.halfW * (1.08 + Math.sin(accLen * 0.18 + (c.id === 'east' ? 2 : 0)) * 0.12);
      pos.push(cur.x - nx * w, waterY, cur.z - nz * w);
      pos.push(cur.x + nx * w, waterY, cur.z + nz * w);
      uv.push(-1, accLen);
      uv.push(1, accLen);
      if (i > 0) {
        const b = (i - 1) * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }

      // Natürliche Kieselsteine locker entlang der Bachufer (nicht mitten auf Brücken-Übergängen)
      if (i % 4 === 2 && i < n - 2) {
        for (const side of [-1, 1]) {
          if (rng() > 0.55) continue;
          const sx = cur.x + nx * side * (w + 0.35 + rng() * 0.35);
          const sz = cur.z + nz * side * (w + 0.35 + rng() * 0.35);
          const rock = createRock(rng, 0x868a84);
          rock.scale.setScalar(0.28 + rng() * 0.36);
          rock.position.set(sx, heightAt(sx, sz) - 0.04, sz);
          rock.rotation.y = rng() * Math.PI * 2;
          rock.matrixAutoUpdate = false;
          rock.updateMatrix();
          this.group.add(rock);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeBoundingSphere();

    const u = {
      uTime: { value: 0 },
      uSky: { value: new THREE.Color(0x9cd0f2) },
      uSunColor: { value: new THREE.Color(0xfff0d0) },
      uSunDir: { value: new THREE.Vector3(0.45, 0.72, 0.38).normalize() },
      uShallow: { value: new THREE.Color(c.shallow) },
      uDeep: { value: new THREE.Color(c.deep) },
      uFast: { value: 0 },
    };
    this.uniforms.push(u);

    const mat = new THREE.ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        uniform float uTime;
        varying vec2 vFlow;
        varying vec3 vWorldPos;
        void main() {
          vFlow = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float bankFade = 1.0 - abs(uv.x);
          wp.y += sin(uv.y * 1.4 - uTime * 3.1 + uv.x * 2.0) * 0.018 * bankFade;
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSky;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform vec3 uShallow;
        uniform vec3 uDeep;
        uniform float uFast;
        varying vec2 vFlow;
        varying vec3 vWorldPos;

        void main() {
          float edge = abs(vFlow.x);
          // Sanfte organische Uferlinie
          float edgeWarp = edge + sin(vFlow.y * 0.85) * 0.05;
          if (edgeWarp > 1.0) discard;

          float depth = smoothstep(0.98, 0.22, edgeWarp);
          vec3 waterCol = mix(uShallow, uDeep, pow(depth, 0.85));

          // Sichtbar bachabwärts fließende Strömungs-Streifen & Sonnen-Glitzer!
          float flowV = vFlow.y - uTime * 1.65;
          float flowV2 = vFlow.y * 1.6 - uTime * 2.4;
          float streak = sin(flowV * 2.2 + sin(vFlow.x * 5.0 + uTime * 0.8)) * 0.5 + 0.5;
          float ripple = sin(flowV2 * 2.8 + vFlow.x * 6.5) * cos(flowV * 1.7 - vFlow.x * 4.2);

          vec3 reflSky = mix(uSky * 1.06, uSunColor, 0.24);
          vec3 col = mix(waterCol, reflSky, 0.28 + (1.0 - depth) * 0.14 + ripple * 0.05);

          // Helle fließende Stromfäden in der Bachmitte + weißer Uferschaum an beiden Rändern
          float currentLine = smoothstep(0.76, 0.98, streak) * depth * 0.26;
          float glint = smoothstep(0.68, 0.98, ripple * 0.5 + 0.5) * (uFast > 0.5 ? 0.28 : 0.45);
          col += uSunColor * (currentLine + glint);

          float foamBand = smoothstep(0.74, 0.93, edgeWarp) * (1.0 - smoothstep(0.94, 1.0, edgeWarp));
          float foamWave = sin(flowV * 3.8 + edge * 8.0) * 0.5 + 0.5;
          col = mix(col, vec3(0.97, 0.99, 1.0), foamBand * (0.45 + 0.40 * foamWave));

          // Enden des Bachs sanft ausblenden (nahtloser Übergang in Quell-/Mündungs-Seen!)
          float alpha = smoothstep(1.0, 0.82, edgeWarp) * mix(0.70, 0.92, depth);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 2;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.group.add(mesh);
  }

  /** Schaltet den leichten Wasser-Shader für den 🔋-Modus ein/aus. */
  setFast(fast: boolean): void {
    const v = fast ? 1 : 0;
    for (const u of this.uniforms) u.uFast.value = v;
  }

  update(
    t: number,
    skyColor: THREE.Color,
    sunColor: THREE.Color,
    sunDir: THREE.Vector3,
    visible: boolean,
    heroPos?: THREE.Vector3,
    dt = 0.016,
  ): void {
    this.group.visible = visible;
    if (!visible) return;
    for (const u of this.uniforms) {
      u.uTime.value = t;
      u.uSky.value.copy(skyColor);
      u.uSunColor.value.copy(sunColor);
      u.uSunDir.value.copy(sunDir);
    }
    for (const f of this.fish) {
      const p = f.pond;
      if (heroPos) {
        const dPond = Math.hypot(heroPos.x - p.x, heroPos.z - p.z);
        f.group.visible = dPond < 34;
        if (!f.group.visible) continue;
        const dHero = Math.hypot(heroPos.x - f.group.position.x, heroPos.z - f.group.position.z);
        if (dHero < 2.2) f.flee = Math.min(1, f.flee + dt * 5);
        else f.flee = Math.max(0, f.flee - dt * 1.4);
      }
      const spdMul = 1 + f.flee * 2.8;
      f.ang += f.speed * spdMul * dt;
      const rx = p.rx * f.orbitR * (1 - f.flee * 0.25);
      const rz = p.rz * f.orbitR * (1 - f.flee * 0.25);
      const nx = p.x + Math.cos(f.ang) * rx;
      const nz = p.z + Math.sin(f.ang) * rz;
      const vx = -Math.sin(f.ang) * rx * f.speed;
      const vz = Math.cos(f.ang) * rz * f.speed;
      f.group.position.set(nx, f.baseY + Math.sin(t * 2.5 + f.ang) * 0.02, nz);
      f.group.rotation.y = Math.atan2(vx, vz);
      f.tail.rotation.y = Math.sin(t * (9 + f.flee * 14) + f.orbitR * 10) * 0.42;
    }
  }
}
