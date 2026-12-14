import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export type Quality = 'low' | 'med' | 'high';

/** Erkennt iPads (auch Desktop-UA mit Touch), Android-Tablets und Smartphones zuverlässig. */
export function isMobileOrTablet(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const touch = (navigator.maxTouchPoints ?? 0) > 1;
  return coarse || touch;
}

/** Erkennt Android-Tablets & Smartphones (häufig schwächere Mali/Adreno-GPUs). */
export function isAndroid(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent);
}

// Natürliche BotW-Farbkorrektur: sonnige Lichter, klare kühle Tiefen, dezente Vignette.
const GradeShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, 1.12);
      c.rgb *= mix(vec3(0.95, 0.99, 1.05), vec3(1.05, 1.02, 0.95), smoothstep(0.12, 0.88, l));
      float d = distance(vUv, vec2(0.5));
      c.rgb *= 1.0 - smoothstep(0.52, 0.98, d) * 0.18;
      gl_FragColor = c;
    }`,
};

export class PostFX {
  private composer: EffectComposer;
  private ao: GTAOPass;
  private bloom: UnrealBloomPass;
  readonly mobile: boolean;
  readonly android: boolean;
  quality: Quality;
  onQualityChange: (q: Quality, mobile: boolean) => void = () => {};
  private slow = 0;
  private ratio: number;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
  ) {
    this.mobile = isMobileOrTablet();
    this.android = isAndroid();
    const saved = localStorage.getItem('koro.quality3') as Quality | null;
    // Android-Tablets starten direkt im flüssigen 🔋-Modus (alle 3D-Modelle bleiben voll schön, ohne teure Partikel/Bloom-Last!)
    const def: Quality = this.android ? 'low' : 'med';
    this.quality = saved === 'low' || saved === 'med' || saved === 'high' ? saved : def;
    this.ratio = Math.min(devicePixelRatio, this.android ? 1.0 : this.mobile ? 1.25 : 2);

    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: this.mobile ? THREE.UnsignedByteType : THREE.HalfFloatType,
      samples: this.mobile ? 0 : 4,
    });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.ao = new GTAOPass(scene, camera, 1, 1);
    this.ao.output = GTAOPass.OUTPUT.Default;
    this.ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.4, thickness: 1.5, scale: 1.1, samples: 12 });
    this.ao.blendIntensity = 0.85;
    this.composer.addPass(this.ao);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.18, 0.55, 0.95);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new ShaderPass(GradeShader));
    this.composer.addPass(new OutputPass());
    this.apply();
  }

  setQuality(q: Quality): void {
    this.quality = q;
    localStorage.setItem('koro.quality3', q);
    this.apply();
  }

  private lowScale = 1.0;

  private computeLowPixelRatio(): number {
    if (!this.android) return Math.min(devicePixelRatio, 1.0) * this.lowScale;
    // Auf Android-Tablets (z. B. 2000x1200 IdeaPad) 3D-Canvas auf ~960px lange Kante deckeln -> 50-65% weniger GPU-Pixel!
    const longSide = Math.max(innerWidth, innerHeight, 1);
    const targetLong = 920 * this.lowScale;
    const cap = Math.min(0.75, Math.max(0.48, targetLong / longSide));
    return Math.min(devicePixelRatio, cap);
  }

  private apply(): void {
    const low = this.quality === 'low';
    this.ao.enabled = this.quality === 'high' && !this.mobile;
    this.bloom.enabled = !low;
    // Im 🔋-Modus Echtzeit-ShadowMap komplett abschalten (weiche BotW-Kontakt-Schatten + Baked AO übernehmen -> +40-80% FPS!)
    const prevShadow = this.renderer.shadowMap.enabled;
    this.renderer.shadowMap.enabled = !low;
    if (prevShadow !== this.renderer.shadowMap.enabled) {
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (!m) return;
        if (Array.isArray(m)) m.forEach((mm) => { mm.needsUpdate = true; });
        else m.needsUpdate = true;
      });
    }
    const pr = low ? this.computeLowPixelRatio() : this.ratio;
    this.renderer.setPixelRatio(pr);
    this.resize(innerWidth, innerHeight);
    this.onQualityChange(this.quality, this.mobile);
  }

  resize(w: number, h: number): void {
    if (this.quality === 'low') {
      this.renderer.setPixelRatio(this.computeLowPixelRatio());
    } else {
      const pr = this.renderer.getPixelRatio();
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
    }
  }

  // Schlechte Bildrate -> Qualität/Auflösung zügig & sanft absenken bis es flüssig läuft.
  render(dt: number): void {
    if (dt > 0.042) this.slow++;
    else if (dt < 0.028) this.slow = Math.max(0, this.slow - 1);
    if (this.slow > 40) {
      this.slow = 0;
      if (this.quality === 'high') this.setQuality('med');
      else if (this.quality === 'med') this.setQuality('low');
      else if (this.lowScale > 0.72) {
        this.lowScale = Math.max(0.70, this.lowScale - 0.12);
        this.renderer.setPixelRatio(this.computeLowPixelRatio());
      }
    }
    // Auf 'low' (🔋) direkt ohne teuren EffectComposer/Bloom rendern -> massiver FPS- & Akku-Gewinn auf Tablets!
    if (this.quality === 'low') {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render(dt);
    }
  }
}
