import type { LevelDefinition } from "../../types/game";

/**
 * Level 1 — Sunlit Skyway
 * Introduces movement, camera, rope bridges, grassy ramps, stepping-stone jumping,
 * coin trails, Lumora light beacons (checkpoints) and the first magical exit portal.
 *
 * All surface elevations are aligned against the verified collider heights in manifest.json:
 * - 01_Island_Large top: originY + 1.90
 * - 02_Island_Medium top: originY + 1.35
 * - 03_Island_Small top: originY + 0.70
 * - 04_Ramp: rises from +Z (0.12 * scaleY) to -Z (1.40 * scaleY) over 3.0 * scaleZ
 * - 08_Rope_Bridge: spans X = [-1.98, 1.98], end deck top = originY + 0.326 * scaleY
 * - 05_Cliff top: originY + 2.55, climbable face on +Z
 */
export const LEVEL_01: LevelDefinition = {
  id: 1,
  slug: "sunlit-skyway",
  name: "Sunlit Skyway",
  chapter: "Chapter 1 · Awakening",
  storyIntro:
    "The floating islands of Lumora are losing their golden glow! Guide Kiro across the sky bridges, gather Lumora Coins, and awaken the first Portal of Light.",
  storyComplete:
    "The first Spark of Lumora shines bright again! Kiro's journey across the floating sky islands has only just begun.",
  spawn: {
    position: [0, 0.04, 1.8],
    facingY: Math.PI, // Faces -Z down the sunlit skyway toward Bridge 1 & the Portal
  },
  fallResetY: -10.5,
  starThresholds: [0, 14, 21], // 1 star finish, 2 stars >= 14/24 coins, 3 stars >= 21/24 coins
  sky: {
    zenithColor: "#0e64db",
    horizonColor: "#54c4f7",
    bottomColor: "#f5c782",
    sunDirection: [0.58, 0.66, -0.48],
    fogColor: "#8cd8fa",
    fogNear: 52,
    fogFar: 158,
  },
  terrain: [
    // === ZONE 1: Sunlit Starting Meadow (top Y = 0.00) ===
    {
      id: "island-start",
      asset: "01_Island_Large",
      position: [0, -1.9, 0],
      scale: [1.55, 1.0, 1.55],
    },
    {
      id: "cliff-start-backdrop",
      asset: "05_Cliff",
      position: [-4.7, -0.25, 2.2],
      rotationY: 0.75,
      scale: [1.15, 1.15, 1.15],
    },

    // === ZONE 2: First Rope Bridge (spans Z = -3.63 to -9.77, deck ends at Y = 0.00) ===
    {
      id: "bridge-1",
      asset: "08_Rope_Bridge",
      position: [0, -0.326, -6.7],
      rotationY: Math.PI / 2,
      scale: [1.55, 1.0, 1.15],
      bridgeGuards: true,
    },

    // === ZONE 3: Amber Grove & Grassy Ramp (top Y = 0.00 -> 1.73) ===
    {
      id: "island-grove",
      asset: "01_Island_Large",
      position: [0, -1.9, -12.6],
      scale: [1.35, 1.0, 1.35],
    },
    {
      id: "ramp-1",
      asset: "04_Ramp",
      position: [0, -0.16, -17.3],
      rotationY: 0,
      scale: [1.28, 1.35, 1.35],
    },
    {
      id: "island-plateau",
      asset: "02_Island_Medium",
      position: [0, 0.38, -21.8],
      scale: [1.55, 1.0, 1.55],
    },
    {
      id: "cliff-plateau-climb",
      asset: "05_Cliff",
      position: [-4.2, 1.45, -22.2],
      rotationY: Math.PI / 2,
      scale: [1.05, 1.05, 1.05],
      climbable: true,
    },

    // === ZONE 4: Stepping-Stone Jumping Islands (forgiving ~1.8m gaps, rising Y = 2.15 -> 3.00) ===
    {
      id: "step-1",
      asset: "03_Island_Small",
      position: [1.15, 1.45, -27.2],
      rotationY: 0.35,
      scale: [1.55, 1.0, 1.55],
    },
    {
      id: "step-2",
      asset: "03_Island_Small",
      position: [-1.05, 1.9, -31.6],
      rotationY: -0.45,
      scale: [1.55, 1.0, 1.55],
    },
    {
      id: "step-3",
      asset: "03_Island_Small",
      position: [0.85, 2.3, -36.0],
      rotationY: 0.2,
      scale: [1.65, 1.0, 1.65],
    },

    // === ZONE 5: Mid-Air Overlook + Optional Bonus Coin Island (top Y = 3.00 / 3.30) ===
    {
      id: "island-overlook",
      asset: "02_Island_Medium",
      position: [0, 1.65, -41.7],
      scale: [1.65, 1.0, 1.55],
    },
    {
      id: "island-bonus-treasure",
      asset: "03_Island_Small",
      position: [5.9, 2.6, -41.7],
      rotationY: 0.8,
      scale: [1.45, 1.0, 1.45],
    },

    // === ZONE 6: Grand Sky Rope Bridge (spans Z = -44.0 to -50.5, ends at Y = 3.00) ===
    {
      id: "bridge-2",
      asset: "08_Rope_Bridge",
      position: [0, 2.674, -47.25],
      rotationY: Math.PI / 2,
      scale: [1.65, 1.0, 1.2],
      bridgeGuards: true,
    },

    // === ZONE 7: Portal Sanctuary (top Y = 3.00) ===
    {
      id: "island-portal",
      asset: "01_Island_Large",
      position: [0, 1.1, -54.5],
      scale: [1.7, 1.0, 1.7],
    },
    {
      id: "cliff-portal-left",
      asset: "05_Cliff",
      position: [-4.6, 2.65, -56.4],
      rotationY: 0.52,
      scale: [1.25, 1.25, 1.25],
    },
    {
      id: "cliff-portal-right",
      asset: "05_Cliff",
      position: [4.6, 2.65, -56.4],
      rotationY: -0.52,
      scale: [1.25, 1.25, 1.25],
    },

    // === DISTANT SCENIC FLOATING ISLANDS (decorative only, zero physics overhead) ===
    {
      id: "bg-island-1",
      asset: "01_Island_Large",
      position: [-21, -2.5, -14],
      rotationY: 0.8,
      scale: [2.0, 1.5, 2.0],
      decorativeOnly: true,
    },
    {
      id: "bg-island-2",
      asset: "02_Island_Medium",
      position: [22, 1.5, -24],
      rotationY: -0.6,
      scale: [2.2, 1.6, 2.2],
      decorativeOnly: true,
    },
    {
      id: "bg-island-3",
      asset: "01_Island_Large",
      position: [-24, 5.0, -48],
      rotationY: 1.4,
      scale: [2.3, 1.7, 2.3],
      decorativeOnly: true,
    },
    {
      id: "bg-island-4",
      asset: "02_Island_Medium",
      position: [24, 6.2, -58],
      rotationY: 0.4,
      scale: [2.1, 1.5, 2.1],
      decorativeOnly: true,
    },
    {
      id: "bg-island-5",
      asset: "03_Island_Small",
      position: [-14, -4.5, -34],
      rotationY: 1.1,
      scale: [1.8, 1.4, 1.8],
      decorativeOnly: true,
    },
    {
      id: "bg-island-6",
      asset: "03_Island_Small",
      position: [15, -3.2, -8],
      rotationY: 2.1,
      scale: [1.7, 1.3, 1.7],
      decorativeOnly: true,
    },
    {
      id: "bg-island-7",
      asset: "01_Island_Large",
      position: [14, 10.5, -86],
      rotationY: 0.25,
      scale: [2.8, 1.9, 2.8],
      decorativeOnly: true,
    },
  ],

  // Multi-variety GPU-instanced trees from Lumora_Vegetation_Pack (+ transparent billboard impostors)
  trees: [
    // Starting Meadow (inviting blend of Blossom, Emerald & Golden Umbrella)
    { position: [-3.35, -0.04, -0.95], rotationY: 0.4, scale: 1.05, variety: "Tree_Blossom" },
    { position: [3.45, -0.04, 0.85], rotationY: 2.1, scale: 1.12, variety: "Tree_Emerald" },
    { position: [3.15, -0.04, -2.15], rotationY: 4.0, scale: 0.96, variety: "Tree_Golden_Umbrella" },
    // Amber Grove
    { position: [-3.15, -0.04, -12.8], rotationY: 1.2, scale: 1.12, variety: "Tree_Golden_Umbrella" },
    { position: [3.15, -0.04, -13.4], rotationY: 3.1, scale: 1.04, variety: "Tree_Blossom" },
    // Elevated Plateau
    { position: [2.35, 1.69, -22.5], rotationY: 0.9, scale: 1.06, variety: "Tree_Cloudpine" },
    // Mid-Air Overlook
    { position: [-2.45, 2.96, -42.4], rotationY: 2.5, scale: 1.08, variety: "Tree_Emerald" },
    // Portal Sanctuary (mystical Moonwillow + Blossom framing the Portal of Light)
    { position: [-3.75, 2.96, -52.6], rotationY: 0.7, scale: 1.16, variety: "Tree_Moonwillow" },
    { position: [3.75, 2.96, -52.6], rotationY: 3.9, scale: 1.16, variety: "Tree_Moonwillow" },
    { position: [-3.15, 2.96, -57.3], rotationY: 1.8, scale: 1.0, variety: "Tree_Blossom" },
    { position: [3.15, 2.96, -57.3], rotationY: 5.0, scale: 1.0, variety: "Tree_Golden_Umbrella" },
    // Distant background island trees (automatically swapped to transparent PNG billboards!)
    { position: [-21, 0.3, -14], rotationY: 0.5, scale: 1.6, variety: "Tree_Cloudpine" },
    { position: [-18.5, 0.3, -12.5], rotationY: 2.2, scale: 1.25, variety: "Tree_Blossom" },
    { position: [22, 3.6, -24], rotationY: 1.3, scale: 1.5, variety: "Tree_Emerald" },
    { position: [-24, 8.2, -48], rotationY: 0.9, scale: 1.75, variety: "Tree_Moonwillow" },
    { position: [24, 8.2, -58], rotationY: 2.9, scale: 1.55, variety: "Tree_Golden_Umbrella" },
    { position: [11.5, 14.0, -86], rotationY: 0.4, scale: 2.0, variety: "Tree_Cloudpine" },
    { position: [17.0, 14.0, -84], rotationY: 3.1, scale: 1.8, variety: "Tree_Blossom" },
  ],

  // Multi-variety GPU-instanced bushes (Emerald, Ruby Berry & Blossom shrubs; zero colliders)
  bushes: [
    { position: [-2.55, -0.02, 1.85], rotationY: 0.3, scale: 0.95, variety: "Bush_Blossom" },
    { position: [2.75, -0.02, 2.05], rotationY: 1.7, scale: 0.88, variety: "Bush_Berry" },
    { position: [-3.45, -0.02, -2.2], rotationY: 2.8, scale: 0.9, variety: "Bush_Emerald" },
    { position: [2.55, -0.02, -10.8], rotationY: 0.9, scale: 0.95, variety: "Bush_Berry" },
    { position: [-2.85, -0.02, -14.2], rotationY: 4.1, scale: 1.02, variety: "Bush_Blossom" },
    { position: [2.25, 1.71, -20.5], rotationY: 2.1, scale: 0.85, variety: "Bush_Emerald" },
    { position: [-2.25, 1.71, -20.4], rotationY: 0.5, scale: 0.82, variety: "Bush_Berry" },
    { position: [-2.35, 2.98, -40.4], rotationY: 1.5, scale: 0.9, variety: "Bush_Emerald" },
    { position: [6.55, 3.28, -42.3], rotationY: 3.3, scale: 0.72, variety: "Bush_Blossom" },
    { position: [-3.95, 2.98, -54.2], rotationY: 0.8, scale: 1.04, variety: "Bush_Blossom" },
    { position: [3.95, 2.98, -54.2], rotationY: 2.4, scale: 1.04, variety: "Bush_Blossom" },
    { position: [-2.25, 2.98, -57.6], rotationY: 1.1, scale: 0.9, variety: "Bush_Berry" },
    { position: [2.25, 2.98, -57.6], rotationY: 4.4, scale: 0.9, variety: "Bush_Emerald" },
    // Distant island bushes
    { position: [-19, 0.3, -15], rotationY: 1.0, scale: 1.4, variety: "Bush_Emerald" },
    { position: [20.5, 3.6, -23], rotationY: 2.0, scale: 1.3, variety: "Bush_Berry" },
    { position: [-22, 8.2, -46], rotationY: 0.6, scale: 1.5, variety: "Bush_Blossom" },
  ],

  // 24 Instanced Golden Coins guiding the player smoothly through Level 1
  coins: [
    // Zone 1: Meadow intro line (3)
    { id: "c01", position: [0, 0.72, -0.2] },
    { id: "c02", position: [0, 0.72, -1.7] },
    { id: "c03", position: [0, 0.72, -3.2] },
    // Zone 2: First rope bridge (3)
    { id: "c04", position: [0, 0.74, -5.2] },
    { id: "c05", position: [0, 0.66, -6.7] },
    { id: "c06", position: [0, 0.74, -8.2] },
    // Zone 3: Grassy ramp climb (3)
    { id: "c07", position: [0, 0.92, -15.8] },
    { id: "c08", position: [0, 1.52, -17.3] },
    { id: "c09", position: [0, 2.15, -18.8] },
    // Zone 4: Stepping-stone jump arcs & tops (6)
    { id: "c10", position: [0.6, 2.98, -25.4] },
    { id: "c11", position: [1.15, 2.88, -27.2] },
    { id: "c12", position: [0.05, 3.45, -29.4] },
    { id: "c13", position: [-1.05, 3.32, -31.6] },
    { id: "c14", position: [-0.1, 3.85, -33.8] },
    { id: "c15", position: [0.85, 3.72, -36.0] },
    // Zone 5: Optional side treasure island bonus (3)
    { id: "c16", position: [5.4, 4.02, -41.2] },
    { id: "c17", position: [6.4, 4.02, -41.2] },
    { id: "c18", position: [5.9, 4.18, -42.2] },
    // Zone 6: Grand sky bridge (3)
    { id: "c19", position: [0, 3.76, -45.7] },
    { id: "c20", position: [0, 3.68, -47.25] },
    { id: "c21", position: [0, 3.76, -48.8] },
    // Zone 7: Portal sanctuary crescent (3)
    { id: "c22", position: [-1.55, 3.75, -53.6] },
    { id: "c23", position: [0, 3.98, -54.0] },
    { id: "c24", position: [1.55, 3.75, -53.6] },
  ],

  // 2 Lumora Light Beacons (Checkpoints)
  checkpoints: [
    {
      id: "cp-grove",
      name: "Amber Grove Beacon",
      position: [-1.6, 0.0, -11.4],
      spawnOffset: [1.6, 0.05, 0.4],
      facingY: Math.PI,
    },
    {
      id: "cp-overlook",
      name: "Sky Bridge Beacon",
      position: [-1.45, 3.0, -41.4],
      spawnOffset: [1.45, 0.05, 0.4],
      facingY: Math.PI,
    },
  ],

  // Climbing volume foundation attached to the Plateau cliff (non-blocking for Level 1)
  climbVolumes: [
    {
      id: "climb-plateau-cliff",
      position: [-3.2, 2.75, -22.2],
      halfExtents: [0.55, 1.3, 1.2],
      facingNormal: [1, 0, 0],
      topY: 4.15,
    },
  ],

  // Magical Exit Portal at the summit of Level 1
  portal: {
    position: [0, 3.0, -56.4],
    rotationY: 0,
    scale: 1.32,
  },

  // Stylized floating-island waterfalls spilling into the clouds below
  waterfalls: [
    {
      id: "wf-start-east",
      position: [4.25, -0.02, -0.6],
      rotationY: 1.55,
      width: 1.25,
      height: 11.5,
      poolRadius: 0.92,
    },
    {
      id: "wf-grove-east",
      position: [3.85, -0.02, -12.2],
      rotationY: 1.52,
      width: 1.15,
      height: 11.0,
      poolRadius: 0.85,
    },
    {
      id: "wf-portal-west",
      position: [-4.85, 2.98, -54.3],
      rotationY: -1.62,
      width: 1.25,
      height: 14.0,
      poolRadius: 0.9,
    },
    {
      id: "wf-portal-east",
      position: [4.85, 2.98, -54.3],
      rotationY: 1.62,
      width: 1.25,
      height: 14.0,
      poolRadius: 0.9,
    },
  ],

  // Top-anchored hanging vines draped along floating island rims & cliff overhangs
  hangingVines: [
    // Starting Meadow rims & backdrop cliff
    { position: [-4.35, -0.08, -1.7], rotationY: -1.45, scale: 1.18 },
    { position: [-3.65, -0.08, -3.15], rotationY: -0.75, scale: 1.05 },
    { position: [3.85, -0.08, -2.85], rotationY: 0.78, scale: 1.12 },
    { position: [4.45, -0.08, 1.45], rotationY: 1.82, scale: 1.0 },
    { position: [-3.55, 2.55, 1.55], rotationY: 0.82, scale: 1.25 },
    // Amber Grove rims
    { position: [-3.95, -0.08, -11.4], rotationY: -1.55, scale: 1.15 },
    { position: [-3.45, -0.08, -14.2], rotationY: -1.1, scale: 1.05 },
    { position: [3.75, -0.08, -10.9], rotationY: 1.5, scale: 1.1 },
    // Elevated Plateau & climbing cliff
    { position: [-2.75, 1.66, -23.1], rotationY: -0.95, scale: 1.1 },
    { position: [2.85, 1.66, -21.8], rotationY: 1.55, scale: 1.15 },
    { position: [-3.15, 4.05, -22.2], rotationY: 1.57, scale: 1.18 },
    // Stepping-stone island overhangs
    { position: [2.35, 2.08, -27.2], rotationY: 1.55, scale: 0.92 },
    { position: [-2.25, 2.52, -31.6], rotationY: -1.55, scale: 0.96 },
    { position: [2.15, 2.92, -36.0], rotationY: 1.45, scale: 0.95 },
    // Mid-Air Overlook & bonus island
    { position: [-2.95, 2.92, -41.7], rotationY: -1.55, scale: 1.12 },
    { position: [7.05, 3.22, -41.7], rotationY: 1.55, scale: 1.0 },
    // Portal Sanctuary rims flanking the cliffs & waterfalls
    { position: [-4.05, 2.92, -52.35], rotationY: -1.35, scale: 1.25 },
    { position: [4.05, 2.92, -52.35], rotationY: 1.35, scale: 1.25 },
    { position: [-3.95, 2.92, -56.6], rotationY: -2.1, scale: 1.16 },
    { position: [3.95, 2.92, -56.6], rotationY: 2.1, scale: 1.16 },
  ],

  // Clear natural footpath corridors & interactive clearings for GPU-instanced grass
  grassExclusions: [
    { x: 0, z: -0.6, halfX: 0.85, halfZ: 3.1 }, // Starting meadow central trail
    { x: 0, z: -12.6, halfX: 0.9, halfZ: 3.2 }, // Amber Grove central trail
    { x: 0, z: -21.8, halfX: 0.95, halfZ: 2.3 }, // Plateau footpath
    { x: 0, z: -41.7, halfX: 0.95, halfZ: 2.3 }, // Overlook path
    { x: 0, z: -53.8, halfX: 1.15, halfZ: 2.9 }, // Portal Sanctuary ceremonial path
  ],
};
