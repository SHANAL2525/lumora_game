export type FootstepSurface = "dirt" | "stone" | "grass" | "woodland" | "water";

export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private underwaterFilter: BiquadFilterNode | null = null;
  private ambienceGain: GainNode | null = null;
  private breezeSource: AudioBufferSourceNode | null = null;
  private breezeFilter: BiquadFilterNode | null = null;
  private brookGain: GainNode | null = null;
  private brookFilter: BiquadFilterNode | null = null;
  private brookSource: AudioBufferSourceNode | null = null;
  private splashNoiseBuffer: AudioBuffer | null = null;
  private ambienceInitTimer: number | null = null;
  private underwaterMix = 0;

  private muted: boolean;
  private volume: number;
  private ambienceRequested = false;
  private ambienceDuck = 1.0;
  private dawnMode = true;
  private birdChirpTimer = 3.8;
  private owlHootTimer = 8.5;
  private musicPhraseTimer = 2.6;
  private musicPhraseIndex = 0;
  private woodlandCallTimer = 3.2;
  private glimmerCallProximity = 0;
  private glimmerStereoPan = 0;
  private breezePhase = 0;
  private brookProximity = 0;
  private woodlandDepth = 0;
  private nearAncientTree = false;
  private surface: FootstepSurface = "dirt";
  private coinCombo = 0;
  private lastCoinTime = 0;
  private lastStepTime = 0;

  constructor(muted: boolean, volume: number) {
    this.muted = muted;
    this.volume = volume;
  }

  unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      try {
        this.ctx = new AudioCtor();
        this.underwaterFilter = this.ctx.createBiquadFilter();
        this.underwaterFilter.type = "lowpass";
        this.underwaterFilter.frequency.value = 18000;
        this.underwaterFilter.Q.value = 0.7;

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : this.volume;
        this.masterGain.connect(this.underwaterFilter);
        this.underwaterFilter.connect(this.ctx.destination);
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => undefined);
    }
    if (this.ambienceRequested) {
      this.scheduleDawnAmbienceNodes();
      this.updateAmbienceGain();
    }
  }

  setDawnMode(enabled: boolean): void {
    this.dawnMode = enabled;
    this.updateAmbienceGain();
  }

  setAmbienceActive(active: boolean): void {
    this.ambienceRequested = active;
    if (active && this.ctx) {
      this.scheduleDawnAmbienceNodes();
    }
    this.updateAmbienceGain();
  }

  private scheduleDawnAmbienceNodes(): void {
    if (this.breezeSource || this.ambienceInitTimer !== null || !this.ctx) return;
    this.ambienceInitTimer = window.setTimeout(() => {
      this.ambienceInitTimer = null;
      if (this.ctx && this.ambienceRequested) {
        this.ensureDawnAmbienceNodes();
        this.updateAmbienceGain();
      }
    }, 40);
  }

  /** Smoothly muffles ambient & world audio via low-pass filter when the active camera dips beneath water. */
  setUnderwaterMode(underwater: boolean, depthBelowSurface = 0): void {
    const target = underwater ? Math.min(1, 0.7 + depthBelowSurface * 0.12) : 0;
    this.underwaterMix = target;
    if (!this.ctx || !this.underwaterFilter) return;
    const cutoff = underwater ? Math.max(240, 440 - depthBelowSurface * 40) : 18000;
    this.underwaterFilter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.12);
    this.underwaterFilter.Q.setTargetAtTime(underwater ? 1.35 : 0.7, this.ctx.currentTime, 0.12);
  }

  /** Feeds real-world positional sound context (surface material, stream proximity, woodland depth & glimmer cue). */
  setEnvironmentContext(
    surface: FootstepSurface,
    brookProximity: number,
    woodlandDepth: number,
    nearAncientTree: boolean,
    glimmerCallProximity = 0,
    glimmerStereoPan = 0,
  ): void {
    this.surface = surface;
    this.brookProximity = Math.max(0, Math.min(1, brookProximity));
    this.woodlandDepth = Math.max(0, Math.min(1, woodlandDepth));
    this.nearAncientTree = nearAncientTree;
    this.glimmerCallProximity = Math.max(0, Math.min(1, glimmerCallProximity));
    this.glimmerStereoPan = Math.max(-0.85, Math.min(0.85, glimmerStereoPan));
  }

  private ensureDawnAmbienceNodes(): void {
    if (!this.ctx || !this.masterGain || this.breezeSource) return;
    try {
      const sampleRate = this.ctx.sampleRate;
      const len = Math.floor(sampleRate * 2.5);

      // 1. Soft pink-filtered dawn valley wind / foliage rustle
      const windBuffer = this.ctx.createBuffer(1, len, sampleRate);
      const data = windBuffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.042;
        b6 = white * 0.115926;
      }
      const fadeSamples = Math.floor(sampleRate * 0.18);
      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples;
        const tailIdx = len - fadeSamples + i;
        data[i] = data[i] * t + data[tailIdx] * (1 - t);
      }

      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = windBuffer;
      windSrc.loop = true;

      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = "lowpass";
      windFilter.frequency.value = 360;
      windFilter.Q.value = 0.9;

      const windGain = this.ctx.createGain();
      windGain.gain.value = 0.0001;

      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(this.masterGain);
      windSrc.start();

      this.breezeSource = windSrc;
      this.breezeFilter = windFilter;
      this.ambienceGain = windGain;

      // 2. Positional babbling woodland brook / river murmur (bandpass-filtered water shimmer)
      const brookSrc = this.ctx.createBufferSource();
      brookSrc.buffer = windBuffer;
      brookSrc.loop = true;

      const brookFilter = this.ctx.createBiquadFilter();
      brookFilter.type = "bandpass";
      brookFilter.frequency.value = 920;
      brookFilter.Q.value = 1.4;

      const brookGain = this.ctx.createGain();
      brookGain.gain.value = 0.0001;

      brookSrc.connect(brookFilter);
      brookFilter.connect(brookGain);
      brookGain.connect(this.masterGain);
      brookSrc.start();

      this.brookSource = brookSrc;
      this.brookFilter = brookFilter;
      this.brookGain = brookGain;
    } catch {
      // Ignore if AudioContext cannot start background nodes yet
    }
  }

  /** Smoothly hushes forest ambience (e.g., 0.14 during Lumi's emergence beat) then restores to 1.0. */
  setAmbienceDuck(factor: number): void {
    this.ambienceDuck = Math.max(0.05, Math.min(1.0, factor));
    this.updateAmbienceGain();
  }

  private updateAmbienceGain(): void {
    if (!this.ctx || !this.ambienceGain) return;
    const baseWind = (this.dawnMode ? 0.18 + this.woodlandDepth * 0.06 : 0.1) * this.ambienceDuck;
    const target = this.ambienceRequested && !this.muted ? baseWind : 0.0001;
    this.ambienceGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.28);

    if (this.brookGain) {
      const brookTarget =
        this.ambienceRequested && !this.muted && this.dawnMode
          ? Math.max(0.0001, this.brookProximity * 0.22 * this.ambienceDuck)
          : 0.0001;
      this.brookGain.gain.setTargetAtTime(brookTarget, this.ctx.currentTime, 0.22);
    }
  }

  /** Modulates dawn wind, babbling brook & multi-voice morning birdsong/owl ambience while playing. */
  updateAmbience(dt: number, active: boolean): void {
    if (!active || !this.ctx || this.ctx.state !== "running" || this.muted) return;

    this.breezePhase += dt * 0.38;
    if (this.breezeFilter) {
      const baseFreq = 280 + this.woodlandDepth * 140;
      const freq = baseFreq + Math.sin(this.breezePhase) * 110 + Math.cos(this.breezePhase * 0.6) * 50;
      this.breezeFilter.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.25);
    }
    if (this.brookFilter && this.brookProximity > 0.02) {
      const waterFreq = 780 + Math.sin(this.breezePhase * 3.1) * 260;
      this.brookFilter.frequency.setTargetAtTime(waterFreq, this.ctx.currentTime, 0.15);
    }
    this.updateAmbienceGain();

    if (this.dawnMode) {
      if (this.underwaterMix < 0.25) {
        this.birdChirpTimer -= dt;
        if (this.birdChirpTimer <= 0) {
          this.birdChirpTimer = 5.2 + Math.random() * 5.2;
          this.playNaturalBirdsong();
        }
        if (this.nearAncientTree) {
          this.owlHootTimer -= dt;
          if (this.owlHootTimer <= 0) {
            this.owlHootTimer = 11.0 + Math.random() * 7.0;
            this.playDistantOwlHoot();
          }
        }
      }

      // Soft atmospheric musical phrases: warm Willowbrook dawn -> mysterious woodland curiosity
      this.musicPhraseTimer -= dt;
      if (this.musicPhraseTimer <= 0) {
        this.musicPhraseTimer = 6.2 + Math.random() * 3.4;
        this.playAmbientDawnPhrase();
      }

      // Spatial distant magical chime guiding Kiro gently toward the woodland edge once lantern is restored
      if (this.glimmerCallProximity > 0.02) {
        this.woodlandCallTimer -= dt;
        if (this.woodlandCallTimer <= 0) {
          this.woodlandCallTimer = Math.max(3.6, 6.8 - this.glimmerCallProximity * 2.4);
          this.playWoodlandCallMotif(this.glimmerCallProximity, this.glimmerStereoPan);
        }
      }
    }
  }

  private playAmbientDawnPhrase(): void {
    const mystery = Math.max(this.woodlandDepth, this.glimmerCallProximity * 0.85);
    // Warm village pentatonic phrases vs. dreamy mysterious woodland Lydian notes
    const villagePhrases: number[][] = [
      [349.23, 440.0, 523.25], // F4 - A4 - C5
      [392.0, 523.25, 587.33], // G4 - C5 - D5
      [329.63, 392.0, 523.25], // E4 - G4 - C5
    ];
    const mysteryPhrases: number[][] = [
      [392.0, 493.88, 739.99], // G4 - B4 - F#5
      [440.0, 659.25, 783.99], // A4 - E5 - G5
      [329.63, 493.88, 659.25], // E4 - B4 - E5
    ];
    const bank = mystery > 0.42 ? mysteryPhrases : villagePhrases;
    const notes = bank[this.musicPhraseIndex % bank.length];
    this.musicPhraseIndex += 1;

    notes.forEach((freq, i) => {
      this.playTone(freq, freq * 1.003, 1.45, 0.026, "sine", i * 0.48);
      if (i === 0) {
        this.playTone(freq * 0.5, freq * 0.5, 1.85, 0.018, "triangle", 0);
      }
    });
  }

  /** Crisp gleaming brass pickup chime when finding the fallen lantern reflector cap. */
  playReflectorPickup(): void {
    this.playTone(698.46, 702.0, 0.26, 0.075, "triangle", 0);
    this.playTone(1046.5, 1052.0, 0.38, 0.065, "sine", 0.07);
  }

  /** Warm, hopeful emotional chord when Kiro restores the extinguished square village lantern. */
  playVillageLanternRestored(): void {
    const notes = [293.66, 369.99, 440.0, 554.37, 659.25, 880.0]; // Warm Dmaj9 bloom
    notes.forEach((freq, i) => {
      this.playTone(freq, freq * 1.003, 1.35, 0.072, "sine", i * 0.11);
      if (i < 3) {
        this.playTone(freq * 0.5, freq * 0.5, 1.5, 0.036, "triangle", i * 0.11);
      }
    });
  }

  /** Subtle spatial magical chime echoing from the northern woodland glimmer. */
  playWoodlandCallMotif(proximity01 = 0.5, stereoPan = 0): void {
    const audio = this.ready();
    if (!audio) return;
    const amp = 0.024 + Math.max(0, Math.min(1, proximity01)) * 0.052;
    const notes = [880.0, 1174.66, 987.77];
    const now = audio.ctx.currentTime;

    let dest: AudioNode = audio.out;
    if (typeof audio.ctx.createStereoPanner === "function") {
      const panner = audio.ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, stereoPan)), now);
      panner.connect(audio.out);
      dest = panner;
    }

    notes.forEach((freq, i) => {
      const t0 = now + i * 0.2;
      const osc = audio.ctx.createOscillator();
      const gain = audio.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.006, t0 + 0.72);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(amp, t0 + 0.035);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.78);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.82);
    });
  }

  private playNaturalBirdsong(): void {
    const roll = Math.random();
    if (roll < 0.45) {
      // Soft morning bluebird trill
      const base = 1950 + Math.random() * 480;
      this.playTone(base, base * 1.26, 0.085, 0.022, "sine", 0);
      this.playTone(base * 1.18, base * 0.94, 0.1, 0.018, "sine", 0.1);
      this.playTone(base * 1.06, base * 1.34, 0.09, 0.017, "sine", 0.23);
    } else if (roll < 0.8) {
      // Gentle two-note woodland finch call
      const base = 2400 + Math.random() * 350;
      this.playTone(base, base * 0.86, 0.09, 0.016, "sine", 0);
      this.playTone(base * 1.04, base * 1.18, 0.11, 0.015, "sine", 0.16);
    } else {
      // Soft warm distant dawn dove coo
      this.playTone(540, 490, 0.28, 0.016, "sine", 0);
      this.playTone(495, 465, 0.34, 0.014, "sine", 0.34);
    }
  }

  private playDistantOwlHoot(): void {
    this.playTone(410, 365, 0.26, 0.024, "sine", 0);
    this.playTone(375, 340, 0.42, 0.022, "sine", 0.34);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
    this.updateAmbienceGain();
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  private ready(): { ctx: AudioContext; out: GainNode } | null {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== "running") return null;
    return { ctx: this.ctx, out: this.masterGain };
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    gainPeak: number,
    type: OscillatorType = "triangle",
    delay = 0,
  ): void {
    const audio = this.ready();
    if (!audio) return;
    const now = audio.ctx.currentTime + delay;
    const osc = audio.ctx.createOscillator();
    const gain = audio.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(audio.out);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private ensureSplashNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.splashNoiseBuffer) return this.splashNoiseBuffer;
    const len = Math.floor(ctx.sampleRate * 0.55);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      lp = lp * 0.65 + white * 0.35;
      data[i] = white * 0.55 + lp * 0.45;
    }
    this.splashNoiseBuffer = buf;
    return buf;
  }

  playWaterSplash(intensity = 0.7): void {
    const audio = this.ready();
    if (!audio) return;
    const now = audio.ctx.currentTime;
    const strength = Math.max(0.2, Math.min(1.25, intensity));
    const dur = 0.22 + strength * 0.16;

    // Bandpass-swept water splash burst
    const src = audio.ctx.createBufferSource();
    src.buffer = this.ensureSplashNoiseBuffer(audio.ctx);

    const filter = audio.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1450 + strength * 550, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + dur);
    filter.Q.value = 1.25;

    const gain = audio.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.14 * strength, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(audio.out);
    src.start(now);
    src.stop(now + dur + 0.02);

    // Subtle crisp water droplet plips
    const jitter = 0.9 + Math.random() * 0.22;
    this.playTone(540 * jitter, 820 * jitter, 0.065, 0.032 * strength, "sine", 0.02);
    this.playTone(760 * jitter, 1140 * jitter, 0.055, 0.024 * strength, "sine", 0.07);
  }

  playJump(): void {
    this.playTone(240, 480, 0.14, 0.12, "sine");
    this.playTone(360, 620, 0.1, 0.05, "triangle", 0.02);
    if (this.surface === "water") {
      this.playWaterSplash(0.55);
    }
  }

  playLand(intensity = 0.5): void {
    if (this.surface === "water") {
      this.playWaterSplash(0.65 + intensity * 0.5);
      return;
    }
    const peak = Math.min(0.18, 0.07 + intensity * 0.1);
    const freq = this.surface === "stone" ? 165 : this.surface === "grass" ? 110 : 128;
    this.playTone(freq, 52, 0.1, peak, "sine");
  }

  playFootstep(running: boolean): void {
    const audio = this.ready();
    if (!audio) return;
    const now = performance.now();
    const minInterval = running ? 255 : 390;
    if (now - this.lastStepTime < minInterval) return;
    this.lastStepTime = now;
    const jitter = 0.92 + Math.random() * 0.16;

    if (this.surface === "water") {
      // Rhythmic wading water slosh + gentle droplet
      const tNow = audio.ctx.currentTime;
      const dur = running ? 0.15 : 0.18;
      const src = audio.ctx.createBufferSource();
      src.buffer = this.ensureSplashNoiseBuffer(audio.ctx);
      const filter = audio.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime((running ? 1180 : 880) * jitter, tNow);
      filter.frequency.exponentialRampToValueAtTime(360, tNow + dur);
      filter.Q.value = 1.6;
      const gain = audio.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, tNow);
      gain.gain.linearRampToValueAtTime(running ? 0.095 : 0.062, tNow + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, tNow + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(audio.out);
      src.start(tNow);
      src.stop(tNow + dur + 0.02);
      this.playTone((running ? 480 : 390) * jitter, 690 * jitter, 0.05, running ? 0.026 : 0.018, "sine", 0.015);
    } else if (this.surface === "stone") {
      this.playTone((running ? 235 : 195) * jitter, 98, 0.045, running ? 0.052 : 0.036, "triangle");
    } else if (this.surface === "grass" || this.surface === "woodland") {
      this.playTone((running ? 132 : 108) * jitter, 62, 0.065, running ? 0.038 : 0.025, "sine");
    } else {
      this.playTone((running ? 162 : 134) * jitter, 68, 0.055, running ? 0.048 : 0.032, "triangle");
    }
  }

  playCoin(): void {
    const now = performance.now();
    if (now - this.lastCoinTime < 1400) {
      this.coinCombo = Math.min(8, this.coinCombo + 1);
    } else {
      this.coinCombo = 0;
    }
    this.lastCoinTime = now;
    const semitoneFactor = Math.pow(2, this.coinCombo / 12);
    const base = 660 * semitoneFactor;
    this.playTone(base, base * 1.01, 0.13, 0.16, "triangle", 0);
    this.playTone(base * 1.5, base * 1.51, 0.22, 0.14, "sine", 0.055);
  }

  playCheckpoint(): void {
    const notes = [440.0, 554.37, 659.25, 880.0];
    notes.forEach((freq, i) => {
      this.playTone(freq, freq * 1.004, 0.34, 0.12, "triangle", i * 0.075);
      this.playTone(freq * 0.5, freq * 0.5, 0.36, 0.055, "sine", i * 0.075);
    });
  }

  playGlimmerDiscovery(): void {
    const notes = [587.33, 739.99, 880.0];
    notes.forEach((freq, i) => {
      this.playTone(freq, freq * 1.008, 0.45, 0.09, "sine", i * 0.11);
    });
  }

  playGlimmerInspect(): void {
    const chord = [523.25, 659.25, 783.99, 987.77, 1174.66];
    chord.forEach((freq, i) => {
      this.playTone(freq, freq * 1.003, 0.58, 0.11, "sine", i * 0.085);
      this.playTone(freq * 0.5, freq * 0.5, 0.62, 0.045, "triangle", i * 0.085);
    });
  }

  playLanternPulse(): void {
    const chord = [392.0, 493.88, 587.33, 783.99, 1174.66];
    chord.forEach((freq, i) => {
      this.playTone(freq, freq * 1.01, 0.85, 0.12, "sine", i * 0.09);
      this.playTone(freq * 0.5, freq * 0.5, 0.9, 0.06, "triangle", i * 0.09);
    });
  }

  playLumiChime(): void {
    const notes = [880.0, 1108.73, 1318.51, 1567.98];
    notes.forEach((freq, i) => {
      this.playTone(freq, freq * 1.04, 0.24, 0.085, "sine", i * 0.07);
    });
  }

  playDialogueAdvance(speaker: "Kiro" | "Lumi" | "Elder Rowan"): void {
    if (speaker === "Lumi") {
      this.playTone(940, 1160, 0.11, 0.065, "sine");
    } else if (speaker === "Elder Rowan") {
      this.playTone(310, 350, 0.12, 0.06, "triangle");
    } else {
      this.playTone(510, 600, 0.08, 0.055, "sine");
    }
  }

  playMapOpen(): void {
    this.playTone(420, 560, 0.14, 0.08, "triangle", 0);
    this.playTone(640, 760, 0.18, 0.065, "sine", 0.08);
  }

  playMissionComplete(): void {
    const fanfare = [392.0, 493.88, 587.33, 783.99, 987.77, 1174.66];
    fanfare.forEach((freq, i) => {
      this.playTone(freq, freq * 1.003, 0.65, 0.13, "triangle", i * 0.1);
      this.playTone(freq * 0.5, freq * 0.5, 0.72, 0.07, "sine", i * 0.1);
    });
  }

  playRespawn(): void {
    this.playTone(420, 280, 0.2, 0.12, "sine", 0);
    this.playTone(320, 490, 0.22, 0.1, "triangle", 0.14);
  }

  playPortalComplete(): void {
    const melody = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    melody.forEach((freq, i) => {
      this.playTone(freq, freq, 0.42, 0.16, "triangle", i * 0.09);
      this.playTone(freq * 0.5, freq * 0.5, 0.45, 0.08, "sine", i * 0.09);
    });
  }

  playClick(): void {
    this.playTone(520, 640, 0.055, 0.08, "sine");
  }

  /** Warm, pleasant acoustic chime when discovering a Maliban collectible (richer golden chord for rare Classique Tin). */
  playMalibanDiscovery(isRare = false): void {
    const notes = isRare
      ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98]
      : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      this.playTone(f, f * 1.004, isRare ? 0.62 : 0.42, isRare ? 0.1 : 0.09, "triangle", i * 0.068);
      if (i < 2) {
        this.playTone(f * 0.5, f * 0.5, isRare ? 0.7 : 0.48, 0.045, "sine", i * 0.068);
      }
    });
  }

  playMushroomCollect(): void {
    const notes = [659.25, 880.0, 1174.66];
    notes.forEach((f, i) => {
      this.playTone(f, f * 1.015, 0.28, 0.085, "sine", i * 0.07);
    });
  }

  playMoonbreathActivate(): void {
    const chord = [329.63, 440.0, 587.33, 739.99, 987.77, 1318.51];
    chord.forEach((f, i) => {
      this.playTone(f, f * 1.008, 0.95, 0.08, "sine", i * 0.095);
      if (i < 3) this.playTone(f * 0.5, f * 0.5, 1.1, 0.04, "triangle", i * 0.095);
    });
  }

  playFragmentCollected(): void {
    const chord = [440.0, 554.37, 659.25, 880.0, 1108.73, 1318.51];
    chord.forEach((f, i) => {
      this.playTone(f, f * 1.004, 0.72, 0.1, "sine", i * 0.08);
      if (i < 3) this.playTone(f * 0.5, f * 0.5, 0.8, 0.045, "triangle", i * 0.08);
    });
  }

  playShrineRingTurn(aligned: boolean): void {
    // Grounded carved-stone rotation rumble + optional crystalline chime when ring aligns
    this.playTone(135, 92, 0.24, 0.11, "triangle", 0);
    if (aligned) {
      this.playTone(587.33, 592.0, 0.42, 0.095, "sine", 0.14);
      this.playTone(880.0, 886.0, 0.52, 0.085, "sine", 0.22);
    } else {
      this.playTone(260, 290, 0.16, 0.055, "sine", 0.12);
    }
  }

  playShrineSolved(): void {
    const notes = [293.66, 440.0, 554.37, 659.25, 880.0, 1174.66];
    notes.forEach((f, i) => {
      this.playTone(f, f * 1.005, 1.1, 0.095, "sine", i * 0.1);
      if (i < 2) this.playTone(f * 0.5, f * 0.5, 1.25, 0.05, "triangle", i * 0.1);
    });
  }

  playGroveClear(): void {
    this.playTone(165, 112, 0.28, 0.09, "triangle", 0);
    this.playTone(493.88, 659.25, 0.45, 0.075, "sine", 0.14);
    this.playTone(739.99, 987.77, 0.55, 0.07, "sine", 0.24);
  }

  playFragmentPlaced(count: number): void {
    const bases = [440, 523.25, 659.25];
    const base = bases[Math.max(0, Math.min(2, count - 1))];
    this.playTone(base, base * 1.005, 0.55, 0.1, "sine", 0);
    this.playTone(base * 1.5, base * 1.506, 0.72, 0.095, "sine", 0.1);
    this.playTone(base * 2.0, base * 2.008, 0.85, 0.08, "triangle", 0.2);
  }

  /** Ascending turquoise harmonic pulse when restoring one of the 3 Sanctuary conduits (1/3, 2/3, 3/3). */
  playConduitActivated(count: number): void {
    const roots = [329.63, 392.0, 493.88]; // E4, G4, B4
    const root = roots[Math.max(0, Math.min(2, count - 1))];
    this.playTone(root, root * 1.005, 0.85, 0.095, "sine", 0);
    this.playTone(root * 1.5, root * 1.508, 0.95, 0.08, "triangle", 0.12);
    this.playTone(root * 2.0, root * 2.01, 1.15, 0.075, "sine", 0.26);
  }

  /** Resonant golden-turquoise cathedral chord when all 3 conduits awaken the Hidden Sanctuary! */
  playSanctuaryAwakening(): void {
    const notes = [
      { f: 261.63, t: 0.0, d: 2.2 }, // C4
      { f: 392.0, t: 0.18, d: 2.1 }, // G4
      { f: 493.88, t: 0.42, d: 2.0 }, // B4
      { f: 587.33, t: 0.72, d: 1.9 }, // D5
      { f: 783.99, t: 1.05, d: 2.1 }, // G5
      { f: 1046.5, t: 1.45, d: 2.3 }, // C6
    ];
    for (const n of notes) {
      this.playTone(n.f, n.f * 1.004, n.d, 0.072, "sine", n.t);
      this.playTone(n.f * 0.5, n.f * 0.5, n.d * 1.05, 0.032, "triangle", n.t);
    }
  }

  /** Low resonant stone-slide + shimmer when the Sanctuary's natural stone doorway opens! */
  playStoneDoorOpen(): void {
    this.playTone(110, 74, 0.95, 0.09, "triangle", 0);
    this.playTone(164.8, 138.6, 0.8, 0.055, "sine", 0.12);
    this.playTone(587.33, 659.25, 0.72, 0.06, "sine", 0.38);
  }

  /** Tender emotional rising musical theme when Lumi is finally freed from the broken lantern. */
  playLumiFreedTheme(): void {
    const phrase = [
      { f: 392.0, t: 0.0, d: 1.4 }, // G4
      { f: 493.88, t: 0.35, d: 1.3 }, // B4
      { f: 587.33, t: 0.7, d: 1.3 }, // D5
      { f: 739.99, t: 1.08, d: 1.45 }, // F#5
      { f: 783.99, t: 1.52, d: 1.8 }, // G5
      { f: 987.77, t: 1.96, d: 2.0 }, // B5
      { f: 1174.66, t: 2.42, d: 2.2 }, // D6
    ];
    for (const n of phrase) {
      this.playTone(n.f, n.f * 1.003, n.d, 0.078, "sine", n.t);
      this.playTone(n.f * 0.5, n.f * 0.5, n.d * 1.08, 0.036, "triangle", n.t);
    }
  }

  dispose(): void {
    if (this.ambienceInitTimer !== null) {
      window.clearTimeout(this.ambienceInitTimer);
      this.ambienceInitTimer = null;
    }
    try {
      this.breezeSource?.stop();
      this.brookSource?.stop();
    } catch {
      // Already stopped
    }
    this.breezeSource = null;
    this.breezeFilter = null;
    this.ambienceGain = null;
    this.brookSource = null;
    this.brookFilter = null;
    this.brookGain = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
      this.masterGain = null;
      this.underwaterFilter = null;
    }
  }
}
