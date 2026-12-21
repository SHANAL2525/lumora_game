import type {
  GraphicsAdvancedSettings,
  QualityPreset,
  ResolvedQuality,
} from "../types/game";

export interface QualityProfile {
  tier: ResolvedQuality;
  maxPixelRatio: number;
  renderScale: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  shadowFrustumHalf: number;
  bloomEnabled: boolean;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  dofEnabled: boolean;
  dofStrength: number;
  colorGradeStrength: number;
  vignetteStrength: number;
  motionBlurEnabled: boolean;
  reducedMotion: boolean;
  fogEnabled: boolean;
  mistSheetsEnabled: boolean;
  chimneySmokeEnabled: boolean;
  envReflections: boolean;
  envIntensity: number;
  terrainDetailStrength: number;
  ambientOcclusionStrength: number;
  grassDensity: number;
  vegetationScale: number;
  flowerDensity: number;
  grassFadeStart: number;
  grassFadeEnd: number;
  grassPlayerBend: boolean;
  butterflies: number;
  fireflies: number;
  pollenCount: number;
  fallingLeaves: number;
  birds: number;
  wildlifeBluebirds: number;
  wildlifeButterflies: number;
  wildlifeDeer: number;
  wildlifeRabbits: number;
  wildlifeSquirrels: number;
  wildlifeOwl: number;
  wildlifeUseNearLod: boolean;
  sunbeams: number;
  waterQuality: "simple" | "stylized" | "rich";
  cloudClusters: number;
  treeLodDistance: number;
  bushLodDistance: number;
  viewDistanceScale: number;
  fogScale: number;
  portalSparkles: number;
  dynamicLampLights: number;
}

const BASE_PROFILES: Record<ResolvedQuality, QualityProfile> = {
  low: {
    tier: "low",
    maxPixelRatio: 1.0,
    renderScale: 0.9,
    shadowsEnabled: false,
    shadowMapSize: 512,
    shadowFrustumHalf: 15,
    bloomEnabled: false,
    bloomStrength: 0,
    bloomRadius: 0,
    bloomThreshold: 1.2,
    dofEnabled: false,
    dofStrength: 0,
    colorGradeStrength: 0.0,
    vignetteStrength: 0.0,
    motionBlurEnabled: false,
    reducedMotion: false,
    fogEnabled: true,
    mistSheetsEnabled: false,
    chimneySmokeEnabled: false,
    envReflections: false,
    envIntensity: 0,
    terrainDetailStrength: 0.3,
    ambientOcclusionStrength: 0.2,
    grassDensity: 0.16,
    vegetationScale: 0.42,
    flowerDensity: 0,
    grassFadeStart: 15,
    grassFadeEnd: 26,
    grassPlayerBend: false,
    butterflies: 0,
    fireflies: 12,
    pollenCount: 12,
    fallingLeaves: 0,
    birds: 0,
    wildlifeBluebirds: 0,
    wildlifeButterflies: 0,
    wildlifeDeer: 0,
    wildlifeRabbits: 0,
    wildlifeSquirrels: 0,
    wildlifeOwl: 0,
    wildlifeUseNearLod: false,
    sunbeams: 0,
    waterQuality: "simple",
    cloudClusters: 8,
    treeLodDistance: 18,
    bushLodDistance: 18,
    viewDistanceScale: 0.78,
    fogScale: 0.85,
    portalSparkles: 16,
    dynamicLampLights: 0,
  },
  medium: {
    tier: "medium",
    maxPixelRatio: 1.45,
    renderScale: 1.0,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    shadowFrustumHalf: 20,
    bloomEnabled: true,
    bloomStrength: 0.22,
    bloomRadius: 0.45,
    bloomThreshold: 1.1,
    dofEnabled: false,
    dofStrength: 0,
    colorGradeStrength: 0.35,
    vignetteStrength: 0.14,
    motionBlurEnabled: false,
    reducedMotion: false,
    fogEnabled: true,
    mistSheetsEnabled: true,
    chimneySmokeEnabled: false,
    envReflections: false,
    envIntensity: 0.15,
    terrainDetailStrength: 0.76,
    ambientOcclusionStrength: 0.58,
    grassDensity: 0.56,
    vegetationScale: 0.78,
    flowerDensity: 0.45,
    grassFadeStart: 24,
    grassFadeEnd: 44,
    grassPlayerBend: false,
    butterflies: 8,
    fireflies: 34,
    pollenCount: 38,
    fallingLeaves: 20,
    birds: 4,
    wildlifeBluebirds: 2,
    wildlifeButterflies: 3,
    wildlifeDeer: 1,
    wildlifeRabbits: 1,
    wildlifeSquirrels: 1,
    wildlifeOwl: 1,
    wildlifeUseNearLod: false,
    sunbeams: 3,
    waterQuality: "stylized",
    cloudClusters: 14,
    treeLodDistance: 34,
    bushLodDistance: 28,
    viewDistanceScale: 1.0,
    fogScale: 1.0,
    portalSparkles: 32,
    dynamicLampLights: 2,
  },
  // HIGH: Full living-world experience — crisp twilight lighting, bloom, DOF, mist, grass & wildlife at silky FPS!
  high: {
    tier: "high",
    maxPixelRatio: 1.4,
    renderScale: 1.0,
    shadowsEnabled: true,
    shadowMapSize: 1536,
    shadowFrustumHalf: 24,
    bloomEnabled: true,
    bloomStrength: 0.34,
    bloomRadius: 0.56,
    bloomThreshold: 0.96,
    dofEnabled: true,
    dofStrength: 0.28,
    colorGradeStrength: 0.65,
    vignetteStrength: 0.2,
    motionBlurEnabled: false,
    reducedMotion: false,
    fogEnabled: true,
    mistSheetsEnabled: true,
    chimneySmokeEnabled: true,
    envReflections: true,
    envIntensity: 0.34,
    terrainDetailStrength: 1.0,
    ambientOcclusionStrength: 0.92,
    grassDensity: 0.96,
    vegetationScale: 1.05,
    flowerDensity: 0.92,
    grassFadeStart: 32,
    grassFadeEnd: 60,
    grassPlayerBend: true,
    butterflies: 18,
    fireflies: 62,
    pollenCount: 74,
    fallingLeaves: 48,
    birds: 7,
    wildlifeBluebirds: 3,
    wildlifeButterflies: 5,
    wildlifeDeer: 2,
    wildlifeRabbits: 2,
    wildlifeSquirrels: 2,
    wildlifeOwl: 1,
    wildlifeUseNearLod: true,
    sunbeams: 6,
    waterQuality: "rich",
    cloudClusters: 18,
    treeLodDistance: 48,
    bushLodDistance: 40,
    viewDistanceScale: 1.15,
    fogScale: 1.1,
    portalSparkles: 48,
    dynamicLampLights: 4,
  },
  // ULTRA: Real-look flagship graphics — rich 2K shadows, twilight IBL, full mist, smoke, lush meadows & bokeh DOF!
  ultra: {
    tier: "ultra",
    maxPixelRatio: 1.65,
    renderScale: 1.0,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    shadowFrustumHalf: 28,
    bloomEnabled: true,
    bloomStrength: 0.4,
    bloomRadius: 0.62,
    bloomThreshold: 0.9,
    dofEnabled: true,
    dofStrength: 0.38,
    colorGradeStrength: 1.0,
    vignetteStrength: 0.28,
    motionBlurEnabled: false,
    reducedMotion: false,
    fogEnabled: true,
    mistSheetsEnabled: true,
    chimneySmokeEnabled: true,
    envReflections: true,
    envIntensity: 0.48,
    terrainDetailStrength: 1.15,
    ambientOcclusionStrength: 1.0,
    grassDensity: 1.2,
    vegetationScale: 1.25,
    flowerDensity: 1.0,
    grassFadeStart: 40,
    grassFadeEnd: 74,
    grassPlayerBend: true,
    butterflies: 24,
    fireflies: 84,
    pollenCount: 96,
    fallingLeaves: 68,
    birds: 10,
    wildlifeBluebirds: 4,
    wildlifeButterflies: 7,
    wildlifeDeer: 2,
    wildlifeRabbits: 2,
    wildlifeSquirrels: 2,
    wildlifeOwl: 1,
    wildlifeUseNearLod: true,
    sunbeams: 8,
    waterQuality: "rich",
    cloudClusters: 20,
    treeLodDistance: 66,
    bushLodDistance: 50,
    viewDistanceScale: 1.32,
    fogScale: 1.22,
    portalSparkles: 56,
    dynamicLampLights: 4,
  },
};

export const DEFAULT_GRAPHICS_SETTINGS: GraphicsAdvancedSettings = {
  renderScale: 1.0,
  shadowQuality: "auto",
  vegetationDensity: 1.0,
  viewDistance: 1.0,
  fogEnabled: true,
  bloomEnabled: true,
  dofEnabled: true,
  motionBlurEnabled: false,
  reducedMotion: false,
};

export function presetDefaultsForGraphics(
  preset: QualityPreset,
  existingReducedMotion: boolean,
): GraphicsAdvancedSettings {
  const tier: ResolvedQuality = preset === "auto" ? "high" : preset;
  const p = BASE_PROFILES[tier];
  return {
    renderScale: tier === "low" ? 0.9 : 1.0,
    shadowQuality: "auto",
    vegetationDensity:
      tier === "low" ? 0.55 : tier === "medium" ? 0.85 : tier === "ultra" ? 1.2 : 1.0,
    viewDistance: tier === "low" ? 0.8 : tier === "ultra" ? 1.24 : 1.05,
    fogEnabled: p.fogEnabled,
    bloomEnabled: p.bloomEnabled,
    dofEnabled: p.dofEnabled,
    motionBlurEnabled: false, // Always optional, OFF by default
    reducedMotion: existingReducedMotion,
  };
}

export class QualityManager {
  private preset: QualityPreset;
  private resolved: ResolvedQuality;
  private overrides: GraphicsAdvancedSettings;
  private adaptiveScale = 1.0;
  private fpsSamples = 0;
  private sampleElapsed = 0;
  private lowFpsStreak = 0;
  private highFpsStreak = 0;
  private upgradeCooldown = 0;
  private onChangeCallback: ((profile: QualityProfile, pixelRatio: number) => void) | null = null;

  constructor(initialPreset: QualityPreset, initialOverrides?: GraphicsAdvancedSettings) {
    this.preset = initialPreset;
    this.resolved = initialPreset === "auto" ? this.detectHardwareTier() : initialPreset;
    this.overrides = initialOverrides
      ? { ...initialOverrides }
      : presetDefaultsForGraphics(this.resolved, false);
  }

  private detectHardwareTier(): ResolvedQuality {
    const isCoarsePointer =
      typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
    const cores = navigator.hardwareConcurrency ?? 4;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
    const minDim = Math.min(window.innerWidth || 1280, window.innerHeight || 720);

    if (isCoarsePointer) {
      if (memory <= 3 || cores <= 4 || minDim < 400) return "low";
      return "medium";
    }
    if (cores >= 6 && memory >= 6) return "high";
    if (cores <= 2 || memory <= 2) return "low";
    return "medium";
  }

  /**
   * Refines the Auto hardware tier using the actual WebGL2 GPU renderer string
   * so software renderers & integrated GPUs start smooth instead of choking on High.
   * Manual presets (Low / Medium / High / Ultra) are never overridden.
   */
  refineHardwareTierFromGpu(gpuRenderer: string, maxTextureSize = 4096): void {
    if (this.preset !== "auto") return;
    const r = gpuRenderer.trim();

    if (
      maxTextureSize < 4096 ||
      /swiftshader|llvmpipe|softpipe|software|microsoft basic render driver|mesa offscreen|\bwarp\b/i.test(
        r,
      )
    ) {
      this.resolved = "low";
      this.adaptiveScale = 0.9;
      return;
    }

    const isIntegratedOrEntryGpu =
      /intel(\(r\))?\s+(uhd|hd|iris|graphics)|radeon(\(tm\))?\s*graphics\b|radeon\s*vega|vega\s*[3678]\b|geforce\s*(mx|gt\s*\d{3}\b)|adreno\s*[345]|mali-g[34567]|powervr/i.test(
        r,
      );
    if (isIntegratedOrEntryGpu && (this.resolved === "high" || this.resolved === "ultra")) {
      this.resolved = "medium";
    }
  }

  onChange(cb: (profile: QualityProfile, pixelRatio: number) => void): void {
    this.onChangeCallback = cb;
  }

  setPreset(preset: QualityPreset, nextOverrides?: GraphicsAdvancedSettings): void {
    this.preset = preset;
    this.adaptiveScale = 1.0;
    this.lowFpsStreak = 0;
    this.highFpsStreak = 0;
    this.upgradeCooldown = 0;
    this.resolved = preset === "auto" ? this.detectHardwareTier() : preset;
    if (nextOverrides) {
      this.overrides = { ...nextOverrides };
    }
    this.emitChange();
  }

  setOverrides(nextOverrides: GraphicsAdvancedSettings): void {
    this.overrides = { ...nextOverrides };
    this.emitChange();
  }

  getPreset(): QualityPreset {
    return this.preset;
  }

  getProfile(): QualityProfile {
    const base = BASE_PROFILES[this.resolved];
    const ov = this.overrides;

    let shadowsEnabled = base.shadowsEnabled;
    let shadowMapSize = base.shadowMapSize;
    if (ov.shadowQuality === "off") {
      shadowsEnabled = false;
    } else if (ov.shadowQuality === "low") {
      shadowsEnabled = true;
      shadowMapSize = 512;
    } else if (ov.shadowQuality === "medium") {
      shadowsEnabled = true;
      shadowMapSize = 1024;
    } else if (ov.shadowQuality === "high") {
      shadowsEnabled = true;
      shadowMapSize = 2048;
    }

    const vegMul = Math.max(0.25, Math.min(1.35, ov.vegetationDensity));
    const distMul = Math.max(0.65, Math.min(1.35, ov.viewDistance));
    const reduced = ov.reducedMotion;

    const autoLow = this.preset === "auto" && base.tier === "low";
    const autoMed = this.preset === "auto" && base.tier === "medium";
    const bloomOn = autoLow ? false : ov.bloomEnabled;
    const dofOn = !reduced && !autoLow && !autoMed && ov.dofEnabled;

    return {
      ...base,
      renderScale: Math.max(0.65, Math.min(1.25, ov.renderScale)),
      shadowsEnabled,
      shadowMapSize,
      fogEnabled: ov.fogEnabled,
      mistSheetsEnabled: ov.fogEnabled && base.mistSheetsEnabled,
      chimneySmokeEnabled: !reduced && base.chimneySmokeEnabled,
      bloomEnabled: bloomOn,
      bloomStrength: bloomOn ? (base.bloomStrength > 0 ? base.bloomStrength : 0.2) : 0,
      dofEnabled: dofOn,
      dofStrength: dofOn ? Math.max(0.24, base.dofStrength || 0.28) : 0,
      motionBlurEnabled: !reduced && ov.motionBlurEnabled,
      reducedMotion: reduced,
      grassDensity: Math.min(1.35, base.grassDensity * vegMul),
      vegetationScale: Math.min(1.35, base.vegetationScale * vegMul),
      flowerDensity: Math.min(1.0, base.flowerDensity * vegMul),
      grassFadeStart: base.grassFadeStart * distMul,
      grassFadeEnd: base.grassFadeEnd * distMul,
      treeLodDistance: base.treeLodDistance * distMul,
      bushLodDistance: base.bushLodDistance * distMul,
      viewDistanceScale: base.viewDistanceScale * distMul,
      fogScale: base.fogScale * distMul,
      sunbeams: reduced ? 0 : base.sunbeams,
      fallingLeaves: reduced ? 0 : Math.round(base.fallingLeaves * vegMul),
    };
  }

  getPixelRatio(): number {
    const nativeDpr = Math.max(1, window.devicePixelRatio || 1);
    const maxDpr = BASE_PROFILES[this.resolved].maxPixelRatio;
    const userScale = Math.max(0.65, Math.min(1.25, this.overrides.renderScale));
    return Math.max(0.65, Math.min(2.2, Math.min(nativeDpr, maxDpr) * userScale * this.adaptiveScale));
  }

  /**
   * Adapts resolution & quality smoothly with hysteresis ONLY when preset === "auto".
   * Manual Low / Medium / High / Ultra presets remain strictly locked.
   */
  recordFrame(dtSeconds: number): void {
    if (this.preset !== "auto" || dtSeconds <= 0 || dtSeconds > 1.5) return;

    if (this.upgradeCooldown > 0) {
      this.upgradeCooldown = Math.max(0, this.upgradeCooldown - dtSeconds);
    }

    this.fpsSamples += 1;
    this.sampleElapsed += dtSeconds;

    if (this.sampleElapsed < 1.6) return;
    const avgFps = this.fpsSamples / Math.max(0.001, this.sampleElapsed);
    this.fpsSamples = 0;
    this.sampleElapsed = 0;

    if (avgFps < 22) {
      // Severe frame drop: react immediately instead of waiting multiple windows
      this.lowFpsStreak = 0;
      this.highFpsStreak = 0;
      this.upgradeCooldown = 10.0;
      if (avgFps < 16 || this.adaptiveScale <= 0.85) {
        if (this.resolved === "ultra") {
          this.resolved = "high";
          this.adaptiveScale = 1.0;
          this.emitChange();
        } else if (this.resolved === "high") {
          this.resolved = "medium";
          this.adaptiveScale = 1.0;
          this.emitChange();
        } else if (this.resolved === "medium") {
          this.resolved = "low";
          this.adaptiveScale = 1.0;
          this.emitChange();
        } else if (this.adaptiveScale > 0.7) {
          this.adaptiveScale = Math.max(0.7, this.adaptiveScale - 0.15);
          this.emitChange();
        }
      } else {
        this.adaptiveScale = Math.max(0.75, this.adaptiveScale - 0.15);
        this.emitChange();
      }
    } else if (avgFps < 36) {
      this.lowFpsStreak += 1;
      this.highFpsStreak = 0;
      if (this.lowFpsStreak >= 2) {
        this.lowFpsStreak = 0;
        this.upgradeCooldown = 10.0;
        if (this.adaptiveScale > 0.8) {
          this.adaptiveScale = Math.max(0.75, this.adaptiveScale - 0.15);
          this.emitChange();
        } else if (this.resolved === "ultra") {
          this.resolved = "high";
          this.adaptiveScale = 1.0;
          this.emitChange();
        } else if (this.resolved === "high") {
          this.resolved = "medium";
          this.adaptiveScale = 1.0;
          this.emitChange();
        } else if (this.resolved === "medium") {
          this.resolved = "low";
          this.adaptiveScale = 1.0;
          this.emitChange();
        }
      }
    } else if (avgFps > 54 && this.upgradeCooldown <= 0) {
      this.highFpsStreak += 1;
      this.lowFpsStreak = 0;
      if (this.highFpsStreak >= 4) {
        this.highFpsStreak = 0;
        if (this.adaptiveScale < 0.98) {
          this.adaptiveScale = Math.min(1.0, this.adaptiveScale + 0.12);
          this.emitChange();
        } else if (this.resolved === "low") {
          this.resolved = "medium";
          this.emitChange();
        } else if (this.resolved === "medium" && !window.matchMedia?.("(pointer: coarse)").matches) {
          this.resolved = "high";
          this.emitChange();
        }
      }
    } else {
      this.lowFpsStreak = 0;
      this.highFpsStreak = 0;
    }
  }

  private emitChange(): void {
    this.onChangeCallback?.(this.getProfile(), this.getPixelRatio());
  }
}
