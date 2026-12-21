import * as THREE from "three";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import { enhanceTerrainMaterial, type TerrainShaderUniforms } from "./TerrainShader";

export type WillowbrookSurfaceKind =
  | "dirt_path"
  | "stone_plaza"
  | "meadow"
  | "woodland"
  | "riverbed"
  | "pondbed"
  | "hillside";

export interface WillowbrookSurfaceInfo {
  height: number;
  kind: WillowbrookSurfaceKind;
  pathFactor: number;
  plazaFactor: number;
  woodlandFactor: number;
  riverFactor: number;
  pondFactor: number;
}

export const SILENT_POND_CENTER: [number, number] = [-30.0, -87.0];
export const SILENT_POND_SURFACE_Y = 0.85;
/** Deep west-northwest hidden underwater cave entrance leading to the Submerged Tunnel (~10.5–12.5m deep). */
export const SILENT_POND_CAVE_MOUTH: [number, number, number] = [-41.6, -9.8, -91.6];
/** Center of the air-filled underground Hidden Sanctuary cavern reached through the submerged tunnel. */
export const SANCTUARY_CENTER: [number, number, number] = [-114.0, 0.0, -118.0];
export const SANCTUARY_WATER_Y = -1.5;

export interface SilentPondSample {
  /** 0 outside pond, 1 at deep center */
  basinFactor: number;
  /** Normalized radial distance from pond center (1.0 = organic irregular shoreline rim) */
  rNorm: number;
  /** Water surface elevation */
  surfaceY: number;
  /** Outward direction toward nearest shore */
  shoreDirX: number;
  shoreDirZ: number;
}

/**
 * Analytical organic irregular basin shape for The Silent Pond (expanded multi-depth exploration basin).
 * Shared verbatim by terrain carving, water surface shader, fish Boids bounds,
 * underwater flora placement, and WaterVolumeSystem so shorelines match to the millimeter!
 */
export function sampleSilentPondInfo(x: number, z: number): SilentPondSample {
  const dx = x - SILENT_POND_CENTER[0];
  const dz = z - SILENT_POND_CENTER[1];
  const dist = Math.hypot(dx, dz);
  const angle = Math.atan2(dz, dx);

  // Expanded natural cove-and-headland radius (~31m x 29m irregular pond with deep west cave cove)
  const caveCovePull = Math.exp(-Math.pow(angle - (-2.75), 2) * 3.2) * 1.45;
  const organicRadius =
    15.4 +
    caveCovePull +
    1.95 * Math.sin(angle * 2.0 + 0.45) +
    1.35 * Math.cos(angle * 3.0 - 0.85) +
    0.72 * Math.sin(angle * 4.0 + 1.3);

  const rNorm = dist / Math.max(4.0, organicRadius);
  const basinFactor = 1 - smoothstep(0.16, 1.06, rNorm);
  const invLen = dist > 1e-4 ? 1 / dist : 0;

  return {
    basinFactor,
    rNorm,
    surfaceY: SILENT_POND_SURFACE_Y,
    shoreDirX: dx * invLen,
    shoreDirZ: dz * invLen,
  };
}

/** True inside the deep underwater cave mouth opening where the Submerged Tunnel pierces the pond wall. */
export function isInsidePondCavePortal(x: number, z: number): boolean {
  const dx = x - (-43.2);
  const dz = z - (-92.0);
  return dx * dx / (4.9 * 4.9) + dz * dz / (4.4 * 4.4) < 1.0;
}

interface PolySegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfWidth: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function distToSegment(px: number, pz: number, s: PolySegment): number {
  const vx = s.bx - s.ax;
  const vz = s.bz - s.az;
  const wx = px - s.ax;
  const wz = pz - s.az;
  const lenSq = vx * vx + vz * vz;
  const t = lenSq > 1e-6 ? clamp01((wx * vx + wz * vz) / lenSq) : 0;
  const cx = s.ax + vx * t;
  const cz = s.az + vz * t;
  return Math.hypot(px - cx, pz - cz);
}

function buildPolyline(points: [number, number][], halfWidth: number): PolySegment[] {
  const segs: PolySegment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    segs.push({
      ax: points[i][0],
      az: points[i][1],
      bx: points[i + 1][0],
      bz: points[i + 1][1],
      halfWidth,
    });
  }
  return segs;
}

// 1. Main Willowbrook Village Lane + Part 02 Woodland Trail -> Part 03 Ancient Tree Clearing
const MAIN_ROAD_SEGMENTS: PolySegment[] = buildPolyline(
  [
    [0.0, 29.0],
    [0.4, 24.0], // Spawn lane beside Outskirts Lightstone
    [1.6, 15.0],
    [0.6, 7.0],
    [0.0, -1.0], // Village Square
    [-1.2, -11.5], // Passing Elder Rowan's cottage
    [0.0, -21.5],
    [0.2, -30.5], // Part 01 Woodland Edge Blue Glimmer
    [-3.6, -40.5], // Part 02 Trail Glimmer 1
    [-0.4, -49.2], // Approaching woodland creek stepping stones
    [1.6, -54.0], // Across shallow woodland creek
    [2.0, -58.5], // Part 02 Trail Glimmer 2
    [-1.6, -66.0], // Part 02 Trail Glimmer 3
    [0.0, -76.0], // Ancient Tree Clearing entrance
    [0.0, -81.5], // Ancient Lantern Tree hollow approach
  ],
  2.3,
);

// 2. Eastern Meadow Overlook Exploration Loop (Part 01 preserved)
const OVERLOOK_LOOP_SEGMENTS: PolySegment[] = buildPolyline(
  [
    [5.8, 3.0],
    [13.8, 2.2],
    [18.8, -5.5],
    [15.4, -15.2],
    [6.5, -20.5],
    [1.0, -22.0],
  ],
  1.55,
);

// 3. Accessible East Bypass around the Fallen Log / Creek Crossing (Part 02 alternative route)
const TRAIL_BYPASS_SEGMENTS: PolySegment[] = buildPolyline(
  [
    [-0.4, -47.5],
    [6.8, -49.5],
    [8.2, -53.8],
    [5.8, -57.2],
    [2.0, -58.5],
  ],
  1.55,
);

// 4. Optional Reconnecting Woodland Glade Side Loop (Part 02 wildlife glade)
const WOODLAND_SIDE_LOOP: PolySegment[] = buildPolyline(
  [
    [-3.6, -40.5],
    [-11.8, -46.5],
    [-12.6, -56.5],
    [-8.5, -63.0],
    [-1.6, -66.0],
  ],
  1.45,
);

// 5. Southwest Road to the Damaged River Bridge (Part 06 destination)
const SW_BRIDGE_ROAD: PolySegment[] = buildPolyline(
  [
    [-0.5, 19.5],
    [-8.5, 22.0],
    [-15.8, 24.4],
    [-19.5, 24.8], // Stops at east bank of broken river bridge
  ],
  2.05,
);

// Far side road continuation (visual only beyond broken bridge — never walkable)
const SW_FAR_SIDE_ROAD: PolySegment[] = buildPolyline(
  [
    [-24.8, 25.0],
    [-34.0, 26.5],
    [-46.0, 28.0],
  ],
  1.9,
);

// 6. Connecting Trail West from Clearing -> The Silent Pond & Full Scenic Pond Exploration Loop
const SILENT_POND_TRAIL: PolySegment[] = buildPolyline(
  [
    [0.0, -81.5], // Ancient Tree Clearing
    [-8.5, -80.4],
    [-13.8, -79.2], // Safe shore A Plus TV Pond Lightstone
    [-16.8, -83.8], // Shallow east wade-in beach
  ],
  1.85,
);

const POND_NORTH_LOOP: PolySegment[] = buildPolyline(
  [
    [-13.8, -79.2],
    [-15.2, -88.5],
    [-18.2, -92.0], // Ancient Moonbreath Activation Stone
    [-25.5, -99.2],
    [-36.5, -98.2], // Small waterfall & wet rocks (Moonbreath Mushroom #2)
    [-43.5, -92.2],
    [-45.5, -84.2], // Shaded woodland alcove (Moonbreath Mushroom #3)
  ],
  1.45,
);

const POND_SOUTH_LOOP: PolySegment[] = buildPolyline(
  [
    [-13.8, -79.2],
    [-18.8, -73.0],
    [-24.8, -69.2], // Beneath large ancient tree (Moonbreath Mushroom #1)
    [-35.5, -71.5],
    [-43.2, -77.5],
    [-45.5, -84.2], // Rejoins shaded woodland alcove
  ],
  1.45,
);

// 7. Connecting Branching Trails East from Clearing -> The Whispering Grove (Fragment 02)
const WHISPERING_GROVE_MAIN: PolySegment[] = buildPolyline(
  [
    [0.0, -81.5],
    [10.2, -78.2],
    [19.5, -74.8], // Grove fork
  ],
  1.85,
);

const WHISPERING_GROVE_NORTH: PolySegment[] = buildPolyline(
  [
    [19.5, -74.8],
    [26.8, -83.5],
    [36.5, -81.5],
    [40.5, -73.0], // Ancient root sanctuary (Fragment 02)
  ],
  1.5,
);

const WHISPERING_GROVE_SOUTH: PolySegment[] = buildPolyline(
  [
    [19.5, -74.8],
    [25.5, -66.2],
    [34.8, -65.2],
    [40.5, -73.0],
  ],
  1.5,
);

const WHISPERING_GROVE_LINK: PolySegment[] = buildPolyline(
  [
    [19.5, -74.8],
    [14.8, -62.5],
    [8.2, -53.8], // Connects naturally back to Woodland Trail east bypass
  ],
  1.4,
);

// 8. Winding Elevated Hillside Trail North-Northeast -> The Forgotten Shrine (Fragment 03)
const FORGOTTEN_SHRINE_APPROACH: PolySegment[] = buildPolyline(
  [
    [0.0, -81.5],
    [6.4, -92.5],
    [14.2, -98.5],
    [23.8, -104.5],
    [23.5, -112.5],
    [16.5, -119.5], // Elevated Forgotten Shrine courtyard
  ],
  1.95,
);

const SHRINE_GROVE_SWITCHBACK: PolySegment[] = buildPolyline(
  [
    [26.8, -83.5],
    [28.2, -94.2],
    [23.8, -104.5],
  ],
  1.45,
);

const ALL_PATH_SEGMENTS: PolySegment[] = [
  ...MAIN_ROAD_SEGMENTS,
  ...OVERLOOK_LOOP_SEGMENTS,
  ...TRAIL_BYPASS_SEGMENTS,
  ...WOODLAND_SIDE_LOOP,
  ...SW_BRIDGE_ROAD,
  ...SW_FAR_SIDE_ROAD,
  ...SILENT_POND_TRAIL,
  ...POND_NORTH_LOOP,
  ...POND_SOUTH_LOOP,
  ...WHISPERING_GROVE_MAIN,
  ...WHISPERING_GROVE_NORTH,
  ...WHISPERING_GROVE_SOUTH,
  ...WHISPERING_GROVE_LINK,
  ...FORGOTTEN_SHRINE_APPROACH,
  ...SHRINE_GROVE_SWITCHBACK,
];

// Continuous Willowbrook River / Woodland Brook curving through the trail stepping stones & under the Broken Bridge
export const RIVER_CENTERLINE: [number, number][] = [
  [18.0, -58.0],
  [8.5, -54.5],
  [0.6, -51.6], // Shallow woodland stepping-stone crossing
  [-9.5, -49.5],
  [-21.0, -40.0],
  [-24.5, -22.0],
  [-23.5, -2.0],
  [-22.4, 15.0],
  [-22.0, 24.8], // Deep gorge beneath the Broken River Bridge
  [-21.5, 38.0],
  [-20.0, 56.0],
];

const RIVER_SEGMENTS: PolySegment[] = buildPolyline(RIVER_CENTERLINE, 2.2);

// Authored flat pads keeping every building, Lightstone, clearing & bridge bank 100% flush
const LEVEL_PADS: { x: number; z: number; radius: number; blend: number; targetY: number }[] = [
  { x: 0.0, z: 24.0, radius: 5.5, blend: 4.0, targetY: 0.25 }, // Spawn & Outskirts Lightstone
  { x: -10.0, z: 14.2, radius: 4.5, blend: 3.5, targetY: 0.52 }, // Cottage SW
  { x: 10.6, z: 11.2, radius: 4.8, blend: 3.5, targetY: 0.56 }, // Cottage SE
  { x: 0.0, z: -1.0, radius: 9.0, blend: 5.0, targetY: 0.55 }, // Village Square & Official Lightstone
  { x: -12.6, z: -2.6, radius: 4.2, blend: 3.5, targetY: 0.95 }, // Old Windmill knoll
  { x: 12.2, z: -3.2, radius: 5.2, blend: 3.5, targetY: 0.65 }, // Carpenter Workshop
  { x: -9.8, z: -14.2, radius: 5.2, blend: 3.6, targetY: 0.68 }, // Elder Rowan's Cottage & Porch Table
  { x: 9.8, z: -18.8, radius: 4.5, blend: 3.5, targetY: 0.62 }, // North Cottage
  { x: 18.8, z: -5.5, radius: 4.6, blend: 4.8, targetY: 2.15 }, // Eastern Overlook knoll
  { x: 0.2, z: -30.5, radius: 5.2, blend: 4.0, targetY: 0.5 }, // Woodland Edge Glimmer clearing
  { x: -3.6, z: -40.5, radius: 4.2, blend: 3.8, targetY: 0.72 }, // Trail Glimmer 1 glade
  { x: 8.0, z: -53.4, radius: 3.6, blend: 3.4, targetY: 1.05 }, // Accessible East Bypass bank
  { x: -12.0, z: -53.0, radius: 4.8, blend: 4.2, targetY: 1.08 }, // Woodland Wildlife Side Glade
  { x: 0.0, z: -81.5, radius: 10.2, blend: 5.5, targetY: 1.45 }, // Ancient Lantern Tree Clearing
  { x: -18.0, z: 24.8, radius: 3.6, blend: 2.8, targetY: 0.52 }, // Broken Bridge East Bank
  { x: -26.2, z: 24.8, radius: 3.6, blend: 2.8, targetY: 0.52 }, // Broken Bridge West Bank (far side)
  // Area 1 — The Silent Pond shoreline pads & Moonbreath exploration areas (around expanded 15.4m deep pond)
  { x: -12.2, z: -79.0, radius: 4.4, blend: 3.4, targetY: 1.44 }, // Silent Pond A Plus TV Lightstone safe shore
  { x: -14.6, z: -95.2, radius: 3.8, blend: 3.0, targetY: 1.48 }, // Ancient Moonbreath Activation Stone bank
  { x: -23.5, z: -66.8, radius: 4.0, blend: 3.4, targetY: 1.68 }, // Large ancient tree mushroom glade
  { x: -38.8, z: -104.5, radius: 3.8, blend: 3.2, targetY: 1.72 }, // Small waterfall wet rocky bank
  { x: -50.5, z: -83.0, radius: 4.2, blend: 3.4, targetY: 1.82 }, // Shaded woodland alcove
  // Area 2 — The Whispering Grove cathedral woodland & root sanctuary
  { x: 19.5, z: -74.8, radius: 4.6, blend: 4.0, targetY: 1.65 }, // Grove trail fork
  { x: 26.8, z: -83.5, radius: 3.8, blend: 3.5, targetY: 1.95 }, // North grove glade
  { x: 34.8, z: -65.2, radius: 3.8, blend: 3.5, targetY: 1.92 }, // South grove glade
  { x: 40.5, z: -73.0, radius: 7.4, blend: 5.2, targetY: 2.18 }, // Ancient root sanctuary (Fragment 02)
  // Area 3 — The Forgotten Shrine elevated northern hillside & scenic approach steps
  { x: 14.2, z: -98.5, radius: 3.2, blend: 4.6, targetY: 2.85 }, // Lower hillside bend
  { x: 23.8, z: -104.5, radius: 3.6, blend: 5.0, targetY: 4.15 }, // Mid hillside switchback overlook
  { x: 23.5, z: -112.5, radius: 3.4, blend: 4.8, targetY: 5.35 }, // Upper hillside stone approach
  { x: 16.5, z: -119.5, radius: 10.2, blend: 6.8, targetY: 6.2 }, // Forgotten Shrine elevated hillside plateau
];

export function sampleWillowbrookPathFactor(x: number, z: number): number {
  let best = 0;
  for (let i = 0; i < ALL_PATH_SEGMENTS.length; i++) {
    const seg = ALL_PATH_SEGMENTS[i];
    const d = distToSegment(x, z, seg);
    const f = 1 - smoothstep(seg.halfWidth * 0.55, seg.halfWidth * 1.38, d);
    if (f > best) best = f;
  }
  return best;
}

export function sampleWillowbrookPlazaFactor(x: number, z: number): number {
  const distSq = Math.hypot(x - 0.0, z + 1.0);
  return 1 - smoothstep(5.6, 8.2, distSq);
}

/** Returns 0..1 proximity to the continuous Willowbrook Brook / Riverbed. */
export function sampleRiverFactor(x: number, z: number): { factor: number; dist: number; isBridgeGorge: boolean } {
  let minD = 999;
  for (let i = 0; i < RIVER_SEGMENTS.length; i++) {
    const d = distToSegment(x, z, RIVER_SEGMENTS[i]);
    if (d < minD) minD = d;
  }
  const isBridgeGorge = x < -14 && z > 8;
  const halfW = isBridgeGorge ? 3.2 : 1.75;
  const factor = 1 - smoothstep(halfW * 0.45, halfW * 1.35, minD);
  return { factor, dist: minD, isBridgeGorge };
}

/**
 * Analytical continuous terrain elevation for the entire Mission 01 Willowbrook Valley:
 * Village -> Eastern Overlook -> Woodland Trail -> Ancient Tree Clearing -> Broken River Bridge.
 */
export function getWillowbrookHeight(x: number, z: number): number {
  // 1. Gentle rolling sheltered valley floor gradually ascending toward northern woods
  const northRise = smoothstep(-28.0, -82.0, z) * 0.98;
  const broadRolling =
    Math.sin(x * 0.055 + 0.4) * Math.cos(z * 0.048 - 0.2) * 0.46 +
    Math.sin((x + z) * 0.032) * 0.26 +
    Math.cos(x * 0.11 - z * 0.08) * 0.11;

  let h = 0.48 + broadRolling + northRise;

  // Gentle eastern overlook knoll
  const overlookDist = Math.hypot((x - 18.8) * 0.85, (z + 5.5) * 0.72);
  h += (1 - smoothstep(2.8, 12.5, overlookDist)) * 1.68;

  // Subtle windmill rise
  const millDist = Math.hypot(x + 12.6, z + 2.6);
  h += (1 - smoothstep(2.5, 9.5, millDist)) * 0.48;

  // Gentle northern shrine hillside elevation rise so the Forgotten Shrine commands panoramic twilight vistas
  const shrineHillDist = Math.hypot((x - 16.5) * 0.72, (z + 119.5) * 0.85);
  h += (1 - smoothstep(8.5, 29.0, shrineHillDist)) * 4.55;

  // Natural mossy rocky bluff rising behind the Silent Pond's northwest waterfall cascade
  const waterfallBluffDist = Math.hypot((x + 41.0) * 0.85, (z + 104.0) * 0.95);
  h += (1 - smoothstep(2.5, 11.5, waterfallBluffDist)) * 3.85;

  // 2. Smoothly flatten authored terraces, village square, clearing, grove, shrine & bridge banks
  for (let i = 0; i < LEVEL_PADS.length; i++) {
    const pad = LEVEL_PADS[i];
    const d = Math.hypot(x - pad.x, z - pad.z);
    if (d < pad.radius + pad.blend) {
      const w = 1 - smoothstep(pad.radius, pad.radius + pad.blend, d);
      h = h * (1 - w) + pad.targetY * w;
    }
  }

  // 3. Carve natural Willowbrook Brook / River Gorge (shallow at trail stepping stones, deeper under Broken Bridge)
  const river = sampleRiverFactor(x, z);
  if (river.factor > 0.005) {
    // Keep the accessible east bypass bank (x > 5.5, z ~ -52) high and dry
    const bypassDry = 1 - smoothstep(4.0, 6.2, x) * smoothstep(-58.0, -50.0, z) * smoothstep(-46.0, -51.0, z);
    const carveDepth = river.isBridgeGorge ? 2.35 : 0.72;
    h -= river.factor * carveDepth * bypassDry;
  }

  // 3.5. Carve Expanded Multi-Depth Silent Pond Basin (5 Graded Depth Zones: 0–2m, 2–4m, 4–8m, 8–12m, 12–13.5m Cave Trench!)
  const pond = sampleSilentPondInfo(x, z);
  const caveTrenchDist = Math.hypot((x - (-40.6)) * 0.78, (z - (-91.4)) * 0.92);
  const caveTrenchFactor = 1 - smoothstep(3.8, 10.4, caveTrenchDist);
  if (pond.rNorm < 1.18 || caveTrenchFactor > 0.01) {
    const bankBlend = 1 - smoothstep(0.9, 1.16, pond.rNorm);
    // Multi-tiered underwater shelf profile:
    // Zone 1 Shoreline (0.86..1.0): 0..2m
    // Zone 2 Shallow shelf (0.68..0.86): 2..4m
    // Zone 3 Intermediate drop (0.42..0.68): 4..8m
    // Zone 4 Deep abyssal basin (0.14..0.42): 8..11.8m
    // Zone 5 Hidden Cave Trench carving cleanly to y=-12.2m right into the Submerged Tunnel cave mouth!
    const zShore = (1 - smoothstep(0.84, 1.02, pond.rNorm)) * 2.1;
    const zShallow = (1 - smoothstep(0.64, 0.86, pond.rNorm)) * 2.2;
    const zInter = (1 - smoothstep(0.38, 0.66, pond.rNorm)) * 3.9;
    const zDeep = (1 - smoothstep(0.12, 0.42, pond.rNorm)) * 3.4;
    const bedRipple =
      Math.sin(x * 0.28 + z * 0.23) * 0.24 + Math.cos(x * 0.16 - z * 0.34) * 0.18;
    const baseDepth = zShore + zShallow + zInter + zDeep;
    // Guarantee the deep cave trench reaches a full 12.6m depth right up to the cave mouth so terrain NEVER seals it shut!
    const totalDepth = Math.max(baseDepth, caveTrenchFactor * 12.8);
    const clampedDepth = Math.min(13.4, Math.max(0.08, totalDepth));
    const targetPondBedY = SILENT_POND_SURFACE_Y - clampedDepth + bedRipple * smoothstep(0.15, 0.8, pond.rNorm);
    const effectiveBlend = Math.max(bankBlend, caveTrenchFactor);
    h = h * (1 - effectiveBlend) + targetPondBedY * effectiveBlend;
  }

  // 4. Natural valley rim hills encircling Village + Woodland Trail + Clearing + Silent Pond + Whispering Grove + Forgotten Shrine
  const villageBowl = Math.hypot(x / 35.5, (z + 2.0) / 38.0);
  const trailCorridor = Math.hypot((x + 1.0) / 22.0, (z + 54.0) / 29.0);
  const clearingBowl = Math.hypot(x / 20.5, (z + 82.0) / 18.0);
  const bridgeViewCorridor = Math.hypot((x + 22.0) / 16.0, (z - 24.8) / 11.5);
  const silentPondBowl = Math.hypot((x + 29.5) / 26.5, (z + 85.0) / 24.5);
  const whisperingGroveBowl = Math.hypot((x - 32.0) / 24.5, (z + 74.5) / 22.0);
  const forgottenShrineBowl = Math.hypot((x - 16.5) / 21.5, (z + 114.0) / 19.5);
  const radial = Math.min(
    villageBowl,
    trailCorridor,
    clearingBowl,
    bridgeViewCorridor,
    silentPondBowl,
    whisperingGroveBowl,
    forgottenShrineBowl,
  );

  if (radial > 0.9) {
    const rimT = smoothstep(0.9, 2.05, radial);
    const ridgeNoise =
      1.0 +
      0.28 * Math.sin(x * 0.078 + z * 0.042) +
      0.18 * Math.cos(x * 0.045 - z * 0.088);
    // Keep river channel cut gently open to the southwest; gentle valley rim melts smoothly into distant foothills
    const riverCut = 1 - river.factor * 0.82;
    h += rimT * rimT * 4.5 * ridgeNoise * riverCut;
  }

  return h;
}

export function getWillowbrookSurfaceInfo(x: number, z: number): WillowbrookSurfaceInfo {
  const height = getWillowbrookHeight(x, z);
  const pathFactor = sampleWillowbrookPathFactor(x, z);
  const plazaFactor = sampleWillowbrookPlazaFactor(x, z);
  const woodlandFactor = smoothstep(-24.0, -35.0, z);
  const river = sampleRiverFactor(x, z);
  const pond = sampleSilentPondInfo(x, z);

  let kind: WillowbrookSurfaceKind = "meadow";
  if (pond.rNorm < 1.02 && height < SILENT_POND_SURFACE_Y + 0.08) {
    kind = "pondbed";
  } else if (river.factor > 0.45 && height < (river.isBridgeGorge ? 0.1 : 0.58)) {
    kind = "riverbed";
  } else if (plazaFactor > 0.45) {
    kind = "stone_plaza";
  } else if (pathFactor > 0.42) {
    kind = "dirt_path";
  } else if (height > 5.0 && Math.hypot(x - 16.5, z + 119.5) > 12.5) {
    kind = "hillside";
  } else if (woodlandFactor > 0.55) {
    kind = "woodland";
  }

  return {
    height,
    kind,
    pathFactor,
    plazaFactor,
    woodlandFactor,
    riverFactor: river.factor,
    pondFactor: pond.basinFactor,
  };
}

export interface WillowbrookTerrainBuild {
  group: THREE.Group;
  visualMesh: THREE.Mesh;
  grassHostMesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  colliderTriangles: number;
  dispose: () => void;
}

/**
 * Generates the grounded continuous Willowbrook Valley mesh + matching Rapier physics collider
 * covering all six sections of Mission 01 (Village, Overlook, Trail, Clearing, Broken Bridge).
 */
export function buildWillowbrookTerrain(
  physics: PhysicsWorld,
  terrainUniforms: TerrainShaderUniforms,
): WillowbrookTerrainBuild {
  const group = new THREE.Group();
  group.name = "WillowbrookGroundedTerrain";

  // 1. Wide continuous visual valley mesh (320m x 320m, 184x184 grid centered on z=-44)
  const visualSize = 320;
  const visualSegs = 184;
  const centerZ = -44;
  const visualGeo = new THREE.PlaneGeometry(visualSize, visualSize, visualSegs, visualSegs);
  visualGeo.rotateX(-Math.PI / 2);

  const pos = visualGeo.getAttribute("position") as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const surfaceWeights = new Float32Array(pos.count * 4);

  const meadowDeep = new THREE.Color("#203e2f");
  const meadowSoft = new THREE.Color("#33593a");
  const meadowWarm = new THREE.Color("#4a683d");
  const woodlandFloor = new THREE.Color("#1c342b");
  const clearingMoss = new THREE.Color("#254736");
  const pondBankMoss = new THREE.Color("#223a35");
  const pondSiltDeep = new THREE.Color("#0d222b");
  const shrineStone = new THREE.Color("#4a5860");
  const dirtCenter = new THREE.Color("#7c6248");
  const dirtEdge = new THREE.Color("#574d3b");
  const plazaStone = new THREE.Color("#687074");
  const plazaMoss = new THREE.Color("#42564a");
  const riverSilt = new THREE.Color("#283d46");
  const riverBank = new THREE.Color("#3c463d");
  const hillPine = new THREE.Color("#142731");
  const hillMist = new THREE.Color("#122335");
  const tmpCol = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i) + centerZ;
    pos.setZ(i, z);

    const info = getWillowbrookSurfaceInfo(x, z);
    pos.setY(i, info.height);
    surfaceWeights[i * 4] = info.pathFactor;
    surfaceWeights[i * 4 + 1] = info.plazaFactor;
    surfaceWeights[i * 4 + 2] = Math.max(info.riverFactor, info.pondFactor);
    surfaceWeights[i * 4 + 3] = info.woodlandFactor;

    const n1 = Math.sin(x * 0.25 + z * 0.19) * Math.cos(x * 0.14 - z * 0.29) * 0.5 + 0.5;
    const n2 = Math.sin(x * 0.62 - z * 0.55) * 0.5 + 0.5;

    tmpCol.copy(meadowDeep).lerp(meadowSoft, n1);
    if (info.height > 1.3 && info.height < 3.2 && z > -25) {
      tmpCol.lerp(meadowWarm, smoothstep(1.3, 2.3, info.height) * 0.38);
    }

    if (info.woodlandFactor > 0.01) {
      tmpCol.lerp(woodlandFloor, info.woodlandFactor * 0.65);
      // Soft lush mossy glow inside the Ancient Tree Clearing & Whispering Grove sanctuary
      const clearD = Math.hypot(x, z + 81.5);
      const clearT = 1 - smoothstep(4.5, 11.5, clearD);
      const groveD = Math.hypot(x - 40.5, z + 73.0);
      const groveT = 1 - smoothstep(5.5, 14.0, groveD);
      tmpCol.lerp(clearingMoss, Math.max(clearT, groveT) * 0.58);
    }

    // Weathered mossy stonework around the elevated Forgotten Shrine courtyard
    const shrineD = Math.hypot(x - 16.5, z + 119.5);
    if (shrineD < 12.5) {
      const shrineT = 1 - smoothstep(6.0, 12.2, shrineD);
      const flagstonePat = Math.sin(x * 1.45) * Math.cos(z * 1.45) * 0.5 + 0.5;
      tmpCol.lerp(shrineStone, shrineT * (0.42 + flagstonePat * 0.26));
    }

    if (info.height > 3.6 && shrineD > 11.5) {
      const hillT = smoothstep(3.6, 11.5, info.height);
      tmpCol.lerp(hillPine, hillT * 0.72);
      tmpCol.lerp(hillMist, smoothstep(8.2, 17.0, info.height) * 0.52);
    }

    // Damp pebble/silt riverbanks, creek bed & dark atmospheric Silent Pond underwater floor
    if (info.riverFactor > 0.02) {
      tmpCol.lerp(riverBank, smoothstep(0.05, 0.55, info.riverFactor) * 0.7);
      tmpCol.lerp(riverSilt, smoothstep(0.45, 0.92, info.riverFactor) * 0.85);
    }
    if (info.pondFactor > 0.02) {
      tmpCol.lerp(pondBankMoss, smoothstep(0.02, 0.42, info.pondFactor) * 0.78);
      const deepT = smoothstep(SILENT_POND_SURFACE_Y - 0.25, SILENT_POND_SURFACE_Y - 10.5, info.height);
      tmpCol.lerp(pondSiltDeep, deepT * 0.94);
    }

    // Blend packed-dirt lanes cleanly (stays slightly damp/earthy in the woods)
    if (info.pathFactor > 0.01 && info.pondFactor < 0.2) {
      const roadMix = dirtEdge.clone().lerp(dirtCenter, smoothstep(0.25, 0.88, info.pathFactor));
      roadMix.multiplyScalar((0.92 + n2 * 0.14) * (1 - info.woodlandFactor * 0.16));
      tmpCol.lerp(roadMix, smoothstep(0.05, 0.92, info.pathFactor));
    }

    // Weathered cobblestone square plaza
    if (info.plazaFactor > 0.01) {
      const cobblePattern = Math.sin(x * 2.1) * Math.sin(z * 2.1) * 0.5 + 0.5;
      const stoneMix = plazaMoss.clone().lerp(plazaStone, 0.55 + cobblePattern * 0.45);
      tmpCol.lerp(stoneMix, smoothstep(0.08, 0.85, info.plazaFactor));
    }

    colors[i * 3] = tmpCol.r;
    colors[i * 3 + 1] = tmpCol.g;
    colors[i * 3 + 2] = tmpCol.b;
  }

  visualGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  visualGeo.setAttribute("aSurfaceWeights", new THREE.BufferAttribute(surfaceWeights, 4));
  // Punch clean submerged cave-mouth opening in the deep northwest pond wall (hidden beneath rock arch!)
  stripPondCavePortalTriangles(visualGeo);
  visualGeo.computeVertexNormals();

  const baseMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
    flatShading: false,
  });
  const material = enhanceTerrainMaterial(baseMat, terrainUniforms, true);
  baseMat.dispose();

  const visualMesh = new THREE.Mesh(visualGeo, material);
  visualMesh.name = "WillowbrookTerrainVisual";
  visualMesh.receiveShadow = true;
  visualMesh.castShadow = false;
  group.add(visualMesh);

  // 2. Filtered grass-host mesh (ONLY playable valley & woodland grassy/mossy areas — zero grass on roads, square, or water!)
  const grassHostGeo = buildFilteredGrassHostGeometry();
  const grassHostMat = new THREE.MeshBasicMaterial({ visible: false });
  const grassHostMesh = new THREE.Mesh(grassHostGeo, grassHostMat);
  grassHostMesh.name = "WillowbrookGrassHost";
  grassHostMesh.visible = false;

  // 3. Dedicated Rapier physics trimesh covering Village + Overlook + Trail + Clearing + Silent Pond + Whispering Grove + Forgotten Shrine
  const colW = 144;
  const colD = 192;
  const colSegX = 112;
  const colSegZ = 148;
  const colGeo = new THREE.PlaneGeometry(colW, colD, colSegX, colSegZ);
  colGeo.rotateX(-Math.PI / 2);
  const cPos = colGeo.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < cPos.count; i++) {
    const x = cPos.getX(i);
    const z = cPos.getZ(i) - 48; // covers z = -144 .. +48
    cPos.setZ(i, z);
    cPos.setY(i, getWillowbrookHeight(x, z));
  }
  stripPondCavePortalTriangles(colGeo);
  const colGroup = new THREE.Group();
  const colMesh = new THREE.Mesh(colGeo);
  colGroup.add(colMesh);
  const colliderTriangles = physics.addStaticTrimeshFromGroup(colGroup, [0, 0, 0], 0, [1, 1, 1]);
  colGeo.dispose();

  return {
    group,
    visualMesh,
    grassHostMesh,
    material,
    colliderTriangles,
    dispose: () => {
      visualGeo.dispose();
      material.dispose();
      grassHostGeo.dispose();
      grassHostMat.dispose();
    },
  };
}

function buildFilteredGrassHostGeometry(): THREE.BufferGeometry {
  const minX = -54;
  const maxX = 54;
  const minZ = -132;
  const maxZ = 32;
  const step = 1.45;
  const cols = Math.floor((maxX - minX) / step);
  const rows = Math.floor((maxZ - minZ) / step);

  const positions: number[] = [];
  const pushTri = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    x2: number,
    z2: number,
  ) => {
    const cx = (x0 + x1 + x2) / 3;
    const cz = (z0 + z1 + z2) / 3;
    const info = getWillowbrookSurfaceInfo(cx, cz);
    const nearShrine = Math.hypot(cx - 16.5, cz + 119.5) < 16.5;
    // Allow lush grass right up along road shoulders, pond shoreline & shrine rim — NEVER underwater or inside cobble plazas!
    if (
      info.pathFactor > 0.34 ||
      info.plazaFactor > 0.14 ||
      info.riverFactor > 0.42 ||
      info.pondFactor > 0.12 ||
      info.kind === "pondbed" ||
      (info.height > 4.4 && !nearShrine) ||
      info.height < 0.08 ||
      (info.pondFactor > 0.01 && info.height < SILENT_POND_SURFACE_Y + 0.16)
    ) {
      return;
    }
    positions.push(
      x0,
      getWillowbrookHeight(x0, z0),
      z0,
      x1,
      getWillowbrookHeight(x1, z1),
      z1,
      x2,
      getWillowbrookHeight(x2, z2),
      z2,
    );
  };

  for (let r = 0; r < rows; r++) {
    const z0 = minZ + r * step;
    const z1 = z0 + step;
    for (let c = 0; c < cols; c++) {
      const x0 = minX + c * step;
      const x1 = x0 + step;
      pushTri(x0, z0, x0, z1, x1, z1);
      pushTri(x0, z0, x1, z1, x1, z0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Strips ONLY deep submerged triangles (`avgY < -4.2`) inside the northwest cave portal footprint
 * so Kiro can swim cleanly through the underwater rock arch into the Submerged Tunnel while keeping
 * dry ground above 100% solid.
 */
function stripPondCavePortalTriangles(geo: THREE.BufferGeometry): void {
  const index = geo.getIndex();
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  if (!index || !pos) return;
  const arr = index.array;
  const kept: number[] = [];
  for (let i = 0; i < arr.length; i += 3) {
    const a = arr[i];
    const b = arr[i + 1];
    const c = arr[i + 2];
    const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
    const cy = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
    const cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    if (cy < -1.8 && isInsidePondCavePortal(cx, cz)) {
      continue;
    }
    kept.push(a, b, c);
  }
  geo.setIndex(kept);
}
