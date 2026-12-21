import type { Vec3Tuple } from "../types/game";

/**
 * Reusable Region Atmosphere & Twilight Lighting Preset.
 * Designed so every future LUMORA mission & region (Willowbrook, Whispering Woods,
 * Caverns, Floating Skyway, Sunset Highlands, etc.) plugs directly into the shared
 * Sky, Clouds, Distant Mountain Horizon, Lighting Rig, and Fog pipeline.
 */
export interface RegionAtmospherePreset {
  id: string;
  // Multi-stop sky dome palette
  zenithColor: string;
  midSkyColor: string;
  horizonColor: string;
  bottomColor: string;
  sunriseGlowColor: string;
  sunriseGlowStrength: number;
  sunDirection: Vec3Tuple;
  // Celestial accents (twilight/night regions)
  starsEnabled: boolean;
  starIntensity: number;
  moonEnabled: boolean;
  moonDirection: Vec3Tuple;
  moonColor: string;
  // Stylized faceted clouds
  cloudLitColor: string;
  cloudShadowColor: string;
  cloudRimColor: string;
  // Distant 3-layer mountain & conifer horizon silhouettes
  distantHorizonEnabled: boolean;
  horizonNearRidgeColor: string;
  horizonMidRidgeColor: string;
  horizonFarRidgeColor: string;
  horizonMistColor: string;
  // Warm/Cool Lighting Rig
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  sunLightColor: string;
  sunLightIntensity: number;
  rimLightColor: string;
  rimLightDirection: Vec3Tuple;
  rimLightIntensity: number;
  characterFillColor: string;
  characterFillIntensity: number;
  // Atmospheric distance fog
  fogColor: string;
  fogNear: number;
  fogFar: number;
  // Volumetric sunbeam tint
  sunbeamColor: string;
  sunbeamOpacity: number;
}

/**
 * Stage 1 Signature Palette for Mission 01 — Willowbrook Valley:
 * Cinematic magical twilight-dawn matching the target visual direction:
 * deep starry indigo zenith, velvety lavender transition, warm coral-peach sunrise
 * on the left horizon, glowing ivory crescent moon in the upper-right sky,
 * faceted sunrise-lit low-poly clouds, 3-layer misty mountain silhouettes,
 * and rich warm-amber vs. cool-twilight lighting contrast.
 */
export const WILLOWBROOK_TWILIGHT_DAWN: RegionAtmospherePreset = {
  id: "willowbrook_twilight_dawn",
  zenithColor: "#061430",
  midSkyColor: "#132957",
  horizonColor: "#4b4573",
  bottomColor: "#121f32",
  sunriseGlowColor: "#f79563",
  sunriseGlowStrength: 1.0,
  // Looking north (-Z): warm coral-peach sunrise glows along the left-ahead horizon
  sunDirection: [-0.66, 0.12, -0.74],
  starsEnabled: true,
  starIntensity: 0.88,
  moonEnabled: true,
  // Glowing ivory crescent moon in the open upper-right twilight sky (clear of HUD buttons!)
  moonDirection: [0.30, 0.215, -0.93],
  moonColor: "#fff6da",
  cloudLitColor: "#f2a489",
  cloudShadowColor: "#4c5484",
  cloudRimColor: "#ffd0a4",
  distantHorizonEnabled: true,
  horizonNearRidgeColor: "#102334",
  horizonMidRidgeColor: "#21365c",
  horizonFarRidgeColor: "#394b78",
  horizonMistColor: "#4f688f",
  hemiSkyColor: "#6d93d6",
  hemiGroundColor: "#263c48",
  hemiIntensity: 1.04,
  sunLightColor: "#ffbe84",
  sunLightIntensity: 1.52,
  rimLightColor: "#7bb0f8",
  rimLightDirection: [22, 18, -26],
  rimLightIntensity: 0.78,
  characterFillColor: "#f2c6a0",
  characterFillIntensity: 0.56,
  fogColor: "#35496d",
  fogNear: 38,
  fogFar: 146,
  sunbeamColor: "#ffc994",
  sunbeamOpacity: 0.028,
};

/**
 * Preserved bright fantasy daylight preset for the separate Sunlit Skyway dev prototype (`?scene=skyway`).
 */
export const SKYWAY_SUNLIT: RegionAtmospherePreset = {
  id: "skyway_sunlit",
  zenithColor: "#2884d6",
  midSkyColor: "#5fb4ee",
  horizonColor: "#bcecff",
  bottomColor: "#8ec6e6",
  sunriseGlowColor: "#fff0be",
  sunriseGlowStrength: 0.35,
  sunDirection: [0.55, 0.72, -0.42],
  starsEnabled: false,
  starIntensity: 0,
  moonEnabled: false,
  moonDirection: [0, 1, 0],
  moonColor: "#ffffff",
  cloudLitColor: "#ffffff",
  cloudShadowColor: "#bfd9eb",
  cloudRimColor: "#fff7dc",
  distantHorizonEnabled: false,
  horizonNearRidgeColor: "#52829c",
  horizonMidRidgeColor: "#6e9eb8",
  horizonFarRidgeColor: "#93bdd4",
  horizonMistColor: "#bcecff",
  hemiSkyColor: "#c6eeff",
  hemiGroundColor: "#7b985f",
  hemiIntensity: 1.12,
  sunLightColor: "#fff1cc",
  sunLightIntensity: 2.25,
  rimLightColor: "#80d8ff",
  rimLightDirection: [-22, 16, 18],
  rimLightIntensity: 0.58,
  characterFillColor: "#ffe8c8",
  characterFillIntensity: 0.36,
  fogColor: "#bcecff",
  fogNear: 46,
  fogFar: 145,
  sunbeamColor: "#ffe799",
  sunbeamOpacity: 0.044,
};
