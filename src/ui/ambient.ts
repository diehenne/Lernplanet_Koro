import type { Op } from '../core/types';
import { musicOn } from './music';

export interface AmbientContext {
  biome: Op;
  inside: boolean;
  night: number;
  height: number;
  gliding: boolean;
  nearWater: boolean;
  nearFire: boolean;
  raining: boolean;
}

/**
 * Rein synthetische Zelda-BotW-Naturklänge (0 KB Downloads):
 * - Sanftes Vogelgezwitscher am Tag (Plus-Wald) & leise Grillen nachts
 * - Weiches Windrauschen auf Berggipfeln und beim Gleitschirm-Fliegen
 * - Sanftes Wasserplätschern an Teichen & Marktplatz-Brunnen
 * - Warmes Knistern neben brennenden Lagerfeuern
 * - Seltene, zarte pentatonische BotW-Klavier-Einzeltöne als atmosphärischer Akzent
 */
class AmbientSoundscape {
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private waterGain: GainNode | null = null;
  private running = false;
  private birdCd = 3.5;
  private pianoCd = 11;
  private crackleCd = 0.4;

  private ensureAudio(): boolean {
    if (!musicOn()) return false;
    try {
      if (!this.ctx) {
        // Größerer Playback-Puffer verhindert Audio-Knackser auf Tablets
        this.ctx = new AudioContext({ latencyHint: 'playback' });
        const sr = this.ctx.sampleRate;
        const len = sr * 3;
        this.noiseBuf = this.ctx.createBuffer(1, len, sr);
        const d = this.noiseBuf.getChannelData(0);
        // Sanft gefiltertes rosa-artiges Rauschen mit nahtlosem Loop-Crossfade (kein 2-Sekunden-Loop-Knackser!)
        let b0 = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          b0 = 0.85 * b0 + 0.15 * w;
          d[i] = b0 * 1.4;
        }
        const xfade = Math.floor(sr * 0.08);
        for (let i = 0; i < xfade; i++) {
          const u = i / xfade;
          d[len - xfade + i] = d[len - xfade + i] * (1 - u) + d[i] * u;
        }

        // Kontinuierliches sanftes Wind- & Regen-Rauschen (sehr leise, dynamisch moduliert)
        const windSrc = this.ctx.createBufferSource();
        windSrc.buffer = this.noiseBuf;
        windSrc.loop = true;
        this.windFilter = this.ctx.createBiquadFilter();
        this.windFilter.type = 'bandpass';
        this.windFilter.frequency.value = 420;
        this.windFilter.Q.value = 1.4;
        this.windGain = this.ctx.createGain();
        this.windGain.gain.value = 0.0001;
        windSrc.connect(this.windFilter).connect(this.windGain).connect(this.ctx.destination);
        windSrc.start();

        // Sanftes Teich-/Brunnen-Plätschern
        const waterSrc = this.ctx.createBufferSource();
        waterSrc.buffer = this.noiseBuf;
        waterSrc.loop = true;
        const wf = this.ctx.createBiquadFilter();
        wf.type = 'bandpass';
        wf.frequency.value = 1150;
        wf.Q.value = 2.2;
        this.waterGain = this.ctx.createGain();
        this.waterGain.gain.value = 0.0001;
        waterSrc.connect(wf).connect(this.waterGain).connect(this.ctx.destination);
        waterSrc.start();
      }
      if (this.ctx.state === 'suspended') return false;
      return true;
    } catch {
      return false;
    }
  }

  /** Aktiviert Ambient-Audio nach der ersten Nutzer-Interaktion (iOS/iPad Safari Autoplay-Regel). */
  unlock(): void {
    if (this.running) return;
    this.running = true;
    const resume = () => {
      if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
    };
    window.addEventListener('pointerdown', resume, { passive: true });
    window.addEventListener('keydown', resume, { passive: true });
  }

  update(dt: number, ac: AmbientContext): void {
    if (!this.running) return;

    if (!musicOn() || ac.inside) {
      if (this.ctx && this.windGain && this.waterGain) {
        const now = this.ctx.currentTime;
        this.windGain.gain.setTargetAtTime(0.0001, now, 0.35);
        this.waterGain.gain.setTargetAtTime(0.0001, now, 0.35);
      }
      return;
    }
    if (!this.ensureAudio() || !this.ctx || !this.windGain || !this.windFilter || !this.waterGain) return;

    const now = this.ctx.currentTime;
    // Wind lauter auf Gipfeln, beim Gleiten, in der Wüste oder bei leichtem Regen
    const heightWind = Math.max(0, Math.min(1, (ac.height - 2.5) / 6.5));
    const windLevel = ac.gliding
      ? 0.055
      : ac.raining
        ? 0.036
        : 0.006 + heightWind * 0.028 + (ac.biome === 'mul' ? 0.012 : 0);
    const windFreq = ac.gliding ? 720 : ac.raining ? 1400 : 340 + heightWind * 280;
    this.windGain.gain.setTargetAtTime(windLevel, now, 0.4);
    this.windFilter.frequency.setTargetAtTime(windFreq, now, 0.5);

    const waterLevel = ac.nearWater ? 0.024 : 0.0001;
    this.waterGain.gain.setTargetAtTime(waterLevel, now, 0.35);

    // Vogelgezwitscher tagsüber im Wald / Grillen nachts
    this.birdCd -= dt;
    if (this.birdCd <= 0) {
      this.birdCd = 4.2 + Math.random() * 5.5;
      if (ac.night > 0.55) {
        this.playCricket(now);
      } else if (ac.biome === 'add' && !ac.raining) {
        this.playBirdChirp(now);
      }
    }

    // Lagerfeuer-Knistern in Feuernähe
    if (ac.nearFire) {
      this.crackleCd -= dt;
      if (this.crackleCd <= 0) {
        this.crackleCd = 0.16 + Math.random() * 0.38;
        this.playCrackle(now);
      }
    }

    // Zarte, seltene BotW-Klavier-Einzeltöne als atmosphärisches Glitzern
    this.pianoCd -= dt;
    if (this.pianoCd <= 0) {
      this.pianoCd = 15 + Math.random() * 14;
      if (ac.gliding || heightWind > 0.35 || ac.night > 0.4) {
        this.playBotwPianoNote(now);
      }
    }
  }

  private playBirdChirp(t: number): void {
    const c = this.ctx!;
    const base = 2400 + Math.random() * 900;
    const notes = Math.random() > 0.4 ? 2 : 3;
    for (let i = 0; i < notes; i++) {
      const st = t + i * 0.11;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base, st);
      osc.frequency.exponentialRampToValueAtTime(base * (i % 2 === 0 ? 1.32 : 0.88), st + 0.08);
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.024, st + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.095);
      osc.connect(g).connect(c.destination);
      osc.start(st);
      osc.stop(st + 0.11);
    }
  }

  private playCricket(t: number): void {
    const c = this.ctx!;
    for (let i = 0; i < 3; i++) {
      const st = t + i * 0.075;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      osc.frequency.value = 4150 + Math.random() * 180;
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.011, st + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.05);
      osc.connect(g).connect(c.destination);
      osc.start(st);
      osc.stop(st + 0.06);
    }
  }

  private playCrackle(t: number): void {
    const c = this.ctx!;
    if (!this.noiseBuf) return;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600 + Math.random() * 1800;
    bp.Q.value = 3;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.032, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.028);
    src.connect(bp).connect(g).connect(c.destination);
    src.start(t, Math.random());
    src.stop(t + 0.035);
  }

  private playBotwPianoNote(t: number): void {
    const c = this.ctx!;
    // Pentatonische zarte Töne (G-Dur / e-Moll – typische offene Natur-Stimmung)
    const freqs = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const count = Math.random() > 0.5 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const st = t + i * 0.42;
      const f = freqs[Math.floor(Math.random() * freqs.length)];
      const osc = c.createOscillator();
      const harm = c.createOscillator();
      const g = c.createGain();
      osc.type = 'sine';
      harm.type = 'triangle';
      osc.frequency.value = f;
      harm.frequency.value = f * 2;
      const hg = c.createGain();
      hg.gain.value = 0.14;
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(0.036, st + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 2.4);
      osc.connect(g);
      harm.connect(hg).connect(g);
      g.connect(c.destination);
      osc.start(st);
      harm.start(st);
      osc.stop(st + 2.5);
      harm.stop(st + 2.5);
    }
  }
}

export const ambient = new AmbientSoundscape();
