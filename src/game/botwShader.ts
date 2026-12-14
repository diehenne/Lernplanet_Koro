import * as THREE from 'three';

/** Gemeinsame Uniforms für Windbewegung in Laubkronen, Tag-/Nacht-Stimmung & direkte Shader-Farbkorrektur. */
export const botwTime = { value: 0 };
/** 0 = voller Tag, 1 = leuchtende Sternennacht (für sanftes Mondlicht-Shading). */
export const botwNight = { value: 0 };
/** 1 = direkte BotW-Farbkorrektur im Shader aktiv (für schnellen 🔋-Modus ohne EffectComposer!), 0 = PostFX GradeShader aktiv. */
export const botwGrade = { value: 0 };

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
 * - Volle physische PBR-Beleuchtung, Normal-Maps, Roughness & echte weiche Schatten
 * - Kühles Himmelsblau in Schatten, warmes Gold im Sonnenlicht, silberblaues Mondlicht bei Nacht
 * - Optional sanftes Windrauschen & Lichtdurchlässigkeit für Baumkronen
 */
export function applyBotwToon(mat: THREE.MeshStandardMaterial, opts: BotwMaterialOpts = {}): THREE.MeshStandardMaterial {
  const foliage = !!opts.foliage;
  const stylize = opts.stylize ?? (foliage ? 0.34 : 0.28);
  const rimAmt = opts.rim ?? (foliage ? 0.20 : 0.16);
  const key = `botw_pbr_v2_${foliage ? 'leaf' : 'std'}_${Math.round(stylize * 100)}_${Math.round(rimAmt * 100)}`;

  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBotwNight = botwNight;
    sh.uniforms.uBotwGrade = botwGrade;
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

    sh.fragmentShader =
      'uniform float uBotwNight;\nuniform float uBotwGrade;\n' +
      sh.fragmentShader.replace(
        '#include <opaque_fragment>',
        `{
           vec3 baseCol = max(diffuseColor.rgb, vec3(0.001));
           float lum = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
           float baseLum = max(0.04, dot(baseCol, vec3(0.2126, 0.7152, 0.0722)));
           float lit = clamp(lum / baseLum, 0.0, 2.2);

           // Tag: kühle Himmelsschatten + warmes Gold; Nacht: klares Silberblau-Mondlicht (immer gut lesbar!)
           float sunMix = smoothstep(0.25, 0.95, lit);
           vec3 coolShadow = mix(vec3(0.84, 0.92, 1.12), vec3(0.76, 0.88, 1.18), uBotwNight);
           vec3 warmSun = mix(vec3(1.05, 1.01, 0.94), vec3(0.88, 0.95, 1.12), uBotwNight);
           vec3 atmTint = mix(coolShadow, warmSun, sunMix);

           vec3 tinted = outgoingLight * atmTint + baseCol * mix(vec3(0.03, 0.05, 0.08), vec3(0.06, 0.09, 0.16), uBotwNight) * (1.0 - sunMix);
           outgoingLight = mix(outgoingLight, tinted, ${stylize.toFixed(2)});

           // Dezentes Himmels-/Mond-Randlicht (nutzt Three.js 'normal')
           vec3 nView = normalize(normal);
           vec3 vDir = normalize(vViewPosition);
           float fresnel = pow(1.0 - clamp(dot(nView, vDir), 0.0, 1.0), 3.0);
           float skyUp = clamp(nView.y * 0.5 + 0.55, 0.15, 1.0);
           vec3 rimCol = mix(baseCol, baseCol * 0.65 + vec3(0.22, 0.34, 0.55), uBotwNight);
           outgoingLight += rimCol * fresnel * skyUp * (${rimAmt.toFixed(2)} + uBotwNight * 0.08);
           ${foliage ? 'outgoingLight += baseCol * vec3(0.22, 0.28, 0.08) * sunMix * 0.26 * (1.0 - uBotwNight * 0.75);' : ''}

           // Direkte BotW-Farbkorrektur (knackige Sättigung & warme Lichter/kühle Schatten) auch im schnellen 🔋-Modus!
           if (uBotwGrade > 0.01) {
             float gLum = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
             vec3 graded = mix(vec3(gLum), outgoingLight, 1.14);
             graded *= mix(vec3(0.95, 0.99, 1.05), vec3(1.06, 1.02, 0.94), smoothstep(0.10, 0.85, gLum));
             outgoingLight = mix(outgoingLight, graded, uBotwGrade);
           }
         }
         #include <opaque_fragment>`,
      );
  };
  return mat;
}

/**
 * Multi-Layer-BotW-Terrain-Splatting-Shader (Switch-Niveau):
 * - Wiesen-Makrovariationen ohne Kachelung
 * - Geschichtete Felswände an steilen Hängen (Klippen-Splatting)
 * - Feine Sanddünen-Rippeln in der Mal-Wüste & kristallines Schneefunkeln in den Minus-Bergen
 * - Feuchter dunkler Ufersand/Kies rund um alle Teichmulden (mit leichtem Wasserglanz!)
 * - Silberblaues Mondlicht bei Nacht
 */
export function applyTerrainBotwShader(
  mat: THREE.MeshStandardMaterial,
  rockTex: THREE.Texture,
  sandTex?: THREE.Texture,
): THREE.MeshStandardMaterial {
  mat.customProgramCacheKey = () => 'botw_terrain_v3_splat';
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uRockTex = { value: rockTex };
    sh.uniforms.uSandTex = { value: sandTex ?? rockTex };
    sh.uniforms.uBotwNight = botwNight;
    sh.uniforms.uBotwGrade = botwGrade;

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
         uniform sampler2D uSandTex;
         uniform float uBotwNight;
         uniform float uBotwGrade;
         varying vec3 vTerrainWorldPos;
         varying vec3 vTerrainWorldNormal;
         float terrainHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         {
           vec2 wp = vTerrainWorldPos.xz;
           float slope = 1.0 - clamp(vTerrainWorldNormal.y, 0.0, 1.0);

           // Biom-Gewichte sanft aus Weltposition (Plus-Wald, Minus-Berge/Schnee, Mal-Wüste/Sand, Teil-Sumpf)
           float inCore = 1.0 - smoothstep(54.0, 68.0, max(abs(wp.x), abs(wp.y)));
           float wEast = smoothstep(-8.0, 8.0, wp.x);
           float wSouth = smoothstep(-8.0, 8.0, wp.y);
           float snowMask = wEast * (1.0 - wSouth) * inCore;
           float desertMask = (1.0 - wEast) * wSouth * inCore;
           float swampMask = wEast * wSouth * inCore;

           // 1. Organische Makro-Variation über die Wiesen (beseitigt Textur-Kachelung)
           float macro1 = sin(wp.x * 0.07 + cos(wp.y * 0.06)) * cos(wp.y * 0.08 - sin(wp.x * 0.05));
           float macro2 = sin(wp.x * 0.19 + wp.y * 0.15) * 0.5 + 0.5;
           vec3 warmPatch = vec3(1.07, 1.03, 0.90);
           vec3 lushPatch = vec3(0.90, 0.98, 0.92);
           diffuseColor.rgb *= mix(lushPatch, warmPatch, clamp(macro1 * 0.5 + 0.5, 0.0, 1.0) * 0.72 + macro2 * 0.28);

           // 2. Wüstensand-Dünenrippeln in der Mal-Wüste
           if (desertMask > 0.01) {
             float ripple = sin(wp.x * 3.4 + wp.y * 1.9 + sin(wp.y * 0.6) * 2.2) * 0.5 + 0.5;
             vec3 sandSample = texture2D(uSandTex, wp * 0.14).rgb;
             vec3 desertCol = mix(vec3(0.84, 0.69, 0.43), vec3(0.94, 0.80, 0.52), ripple * 0.65 + 0.35) * mix(vec3(0.88), sandSample * 1.15, 0.45);
             diffuseColor.rgb = mix(diffuseColor.rgb, desertCol, desertMask * (1.0 - smoothstep(0.16, 0.36, slope)) * 0.78);
           }

           // 3. Reiner Pulverschnee in den Minus-Bergen (bricht grüne Wiesen-Textur sauber auf)
           if (snowMask > 0.01) {
             float drift = sin(wp.x * 0.65 - wp.y * 0.52) * 0.5 + 0.5;
             vec3 snowCol = mix(vec3(0.84, 0.90, 0.96), vec3(0.96, 0.98, 1.0), drift * 0.6 + 0.4);
             diffuseColor.rgb = mix(diffuseColor.rgb, snowCol, snowMask * (1.0 - smoothstep(0.18, 0.40, slope)) * 0.85);
           }

           // 4. Feuchte Moos- & Moor-Töne in den Teil-Sümpfen
           if (swampMask > 0.01) {
             float mossN = sin(wp.x * 0.42 + cos(wp.y * 0.38)) * 0.5 + 0.5;
             vec3 marshTint = mix(vec3(0.76, 0.86, 0.72), vec3(0.94, 0.98, 0.86), mossN);
             diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * marshTint, swampMask * 0.55);
           }

           // 5. Feuchter Kies-/Sand-Uferstreifen in Teichmulden (flach & unter y = -0.03)
           float shoreMask = smoothstep(-0.02, -0.34, vTerrainWorldPos.y) * (1.0 - smoothstep(0.12, 0.35, slope)) * inCore;
           if (shoreMask > 0.01) {
             vec3 pebble = texture2D(uSandTex, wp * 0.32).rgb * vec3(0.68, 0.62, 0.50);
             diffuseColor.rgb = mix(diffuseColor.rgb, pebble, shoreMask * 0.72);
           }

           // 6. Automatischer geschichteter Fels an steilen Hängen (BotW-Klippen!)
           float rockMask = smoothstep(0.13, 0.36, slope);
           if (rockMask > 0.001) {
             float strata = sin(vTerrainWorldPos.y * 3.8 + sin(wp.x * 0.3) * 1.2) * 0.08 + 0.96;
             vec3 rockSample = texture2D(uRockTex, wp * 0.16 + vec2(vTerrainWorldPos.y * 0.22)).rgb;
             vec3 rockTint = rockSample * mix(vec3(0.56, 0.54, 0.50), vec3(0.66, 0.53, 0.40), desertMask) * strata;
             diffuseColor.rgb = mix(diffuseColor.rgb, rockTint, rockMask * 0.90);
           }
         }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         {
           // Ufernahes Nass-Glänzen rund um die Teiche!
           float wetShore = smoothstep(-0.08, -0.35, vTerrainWorldPos.y) * smoothstep(68.0, 52.0, max(abs(vTerrainWorldPos.x), abs(vTerrainWorldPos.z)));
           roughnessFactor = mix(roughnessFactor, 0.34, wetShore * 0.75);
         }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
           float lum = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
           float sunMix = smoothstep(0.12, 0.55, lum);
           vec3 shadowCol = mix(vec3(0.86, 0.94, 1.10), vec3(0.76, 0.88, 1.18), uBotwNight);
           vec3 lightCol = mix(vec3(1.04, 1.01, 0.95), vec3(0.88, 0.95, 1.14), uBotwNight);
           outgoingLight *= mix(shadowCol, lightCol, sunMix);

           // Feines kristallines Schneefunkeln im Sonnenlicht in den Minus-Bergen
           vec2 wp2 = vTerrainWorldPos.xz;
           float isSnow = smoothstep(-4.0, 10.0, wp2.x) * smoothstep(4.0, -10.0, wp2.y) * smoothstep(64.0, 52.0, max(abs(wp2.x), abs(wp2.y)));
           if (isSnow > 0.05 && uBotwNight < 0.7) {
             float glint = step(0.982, terrainHash(floor(wp2 * 6.5) + floor(vViewPosition.xz * 0.35)));
             outgoingLight += vec3(0.95, 0.98, 1.0) * glint * isSnow * sunMix * 0.45 * (1.0 - uBotwNight);
           }

           // Direkte BotW-Farbkorrektur auf dem Gelände im schnellen 🔋-Modus (0 Extra-Pässe!)
           if (uBotwGrade > 0.01) {
             float gLum = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
             vec3 graded = mix(vec3(gLum), outgoingLight, 1.13);
             graded *= mix(vec3(0.95, 0.99, 1.05), vec3(1.05, 1.02, 0.94), smoothstep(0.10, 0.85, gLum));
             outgoingLight = mix(outgoingLight, graded, uBotwGrade);
           }
         }
         #include <opaque_fragment>`,
      );
  };
  return mat;
}
