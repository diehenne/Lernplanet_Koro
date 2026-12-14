import * as THREE from 'three';

/** Gemeinsame Uniforms für Windbewegung in Laubkronen und Gras. */
export const botwTime = { value: 0 };

export interface BotwMaterialOpts {
  /** Ghibli-/BotW-Laub: sanftes Windrauschen + sonnige Lichtdurchlässigkeit. */
  foliage?: boolean;
  /** Sanfte BotW-Atmosphären-Wärme & kühle Himmels-Schatten (0..1). */
  stylize?: number;
  /** Feines Sonnen-/Himmels-Randlicht (Fresnel). */
  rim?: number;
}

/**
 * Verleiht einem MeshStandardMaterial den natürlichen Zelda-BotW-PBR-Look:
 * - Erhält volle physische PBR-Beleuchtung, Normal-Maps, Roughness & echte weiche Schatten
 * - Hebt tiefe Schatten sanft ins Himmelsblau (nie matschig-grau)
 * - Warme Sonnen-Brillanz + dezentes Randlicht (ohne harte Spielzeug-Outlines)
 * - Optional sanftes Windrauschen & Lichtdurchlässigkeit für Baumkronen
 */
export function applyBotwToon(mat: THREE.MeshStandardMaterial, opts: BotwMaterialOpts = {}): THREE.MeshStandardMaterial {
  const foliage = !!opts.foliage;
  const stylize = opts.stylize ?? (foliage ? 0.34 : 0.28);
  const rimAmt = opts.rim ?? (foliage ? 0.20 : 0.16);
  const key = `botw_pbr_${foliage ? 'leaf' : 'std'}_${Math.round(stylize * 100)}_${Math.round(rimAmt * 100)}`;

  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (sh) => {
    if (foliage) {
      sh.uniforms.uBotwTime = botwTime;
      sh.vertexShader =
        'uniform float uBotwTime;\n' +
        sh.vertexShader.replace(
          '#include <begin_vertex>',
          `vec3 transformed = position;
           vec4 wPosLeaf = modelMatrix * vec4(position, 1.0);
           float wave = sin(uBotwTime * 1.45 + wPosLeaf.x * 0.55 + wPosLeaf.z * 0.45)
                      + 0.42 * sin(uBotwTime * 2.9 + position.x * 2.8 + position.y * 2.1);
           float canopyMask = smoothstep(1.2, 2.8, position.y);
           transformed.x += wave * 0.048 * canopyMask;
           transformed.z += wave * 0.032 * canopyMask;
           transformed.y += sin(uBotwTime * 2.1 + wPosLeaf.x * 0.7 + wPosLeaf.z * 0.7) * 0.015 * canopyMask;`,
        );
    }

    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      `{
         vec3 baseCol = max(diffuseColor.rgb, vec3(0.001));
         float lum = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
         float baseLum = max(0.04, dot(baseCol, vec3(0.2126, 0.7152, 0.0722)));
         float lit = clamp(lum / baseLum, 0.0, 2.2);

         // Natürliche BotW-Farbbalance: kühles Himmelslicht in Schatten, warmes Gold im Sonnenlicht
         float sunMix = smoothstep(0.25, 0.95, lit);
         vec3 coolShadow = vec3(0.84, 0.92, 1.12);
         vec3 warmSun = vec3(1.05, 1.01, 0.94);
         vec3 atmTint = mix(coolShadow, warmSun, sunMix);

         // Sanfte Anhebung dunkler Schatten + natürliche Farbbrillanz
         vec3 tinted = outgoingLight * atmTint + baseCol * vec3(0.03, 0.05, 0.08) * (1.0 - sunMix);
         outgoingLight = mix(outgoingLight, tinted, ${stylize.toFixed(2)});

         // Dezentes Himmels-/Sonnen-Randlicht (nutzt Three.js 'normal' – sicher für Flat/DoubleSide)
         vec3 nView = normalize(normal);
         vec3 vDir = normalize(vViewPosition);
         float fresnel = pow(1.0 - clamp(dot(nView, vDir), 0.0, 1.0), 3.0);
         float skyUp = clamp(nView.y * 0.5 + 0.55, 0.15, 1.0);
         outgoingLight += baseCol * fresnel * skyUp * ${rimAmt.toFixed(2)};
         ${foliage ? 'outgoingLight += baseCol * vec3(0.22, 0.28, 0.08) * sunMix * 0.26;' : ''}
       }
       #include <opaque_fragment>`,
    );
  };
  return mat;
}

/**
 * Realistischer BotW-Terrain-Shader:
 * - Bricht Textur-Kachelung durch organische Makro-Wiesenwellen komplett auf
 * - Blendet an steilen Hängen automatisch geschichteten Fels (Klippen) ein
 * - Sanfte Himmels-Schattenwärme passend zu Figuren & Bäumen
 */
export function applyTerrainBotwShader(
  mat: THREE.MeshStandardMaterial,
  rockTex: THREE.Texture,
): THREE.MeshStandardMaterial {
  mat.customProgramCacheKey = () => 'botw_terrain_v2';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRockTex = { value: rockTex };
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainWorldNormal;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uRockTex;
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainWorldNormal;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         {
           // Organische Makro-Variation über die Landschaft (beseitigt sichtbare Textur-Wiederholung)
           vec2 wp = vTerrainWorldPos.xz;
           float macro1 = sin(wp.x * 0.07 + cos(wp.y * 0.06)) * cos(wp.y * 0.08 - sin(wp.x * 0.05));
           float macro2 = sin(wp.x * 0.19 + wp.y * 0.15) * 0.5 + 0.5;
           vec3 warmPatch = vec3(1.07, 1.03, 0.90);
           vec3 lushPatch = vec3(0.90, 0.98, 0.92);
           diffuseColor.rgb *= mix(lushPatch, warmPatch, clamp(macro1 * 0.5 + 0.5, 0.0, 1.0) * 0.75 + macro2 * 0.25);

           // Automatischer Fels an steilen Hängen (BotW-Klippen!)
           float slope = 1.0 - clamp(vTerrainWorldNormal.y, 0.0, 1.0);
           float rockMask = smoothstep(0.14, 0.38, slope);
           if (rockMask > 0.001) {
             vec3 rockSample = texture2D(uRockTex, wp * 0.16 + vec2(vTerrainWorldPos.y * 0.18)).rgb;
             vec3 rockTint = rockSample * vec3(0.56, 0.55, 0.52);
             diffuseColor.rgb = mix(diffuseColor.rgb, rockTint, rockMask * 0.88);
           }
         }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
           float lum = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
           float sunMix = smoothstep(0.12, 0.55, lum);
           outgoingLight *= mix(vec3(0.86, 0.94, 1.10), vec3(1.04, 1.01, 0.95), sunMix);
         }
         #include <opaque_fragment>`,
      );
  };
  return mat;
}
