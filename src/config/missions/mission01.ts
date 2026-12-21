import type {
  ExclusionZone,
  PropInstancePlacement,
  TreeVarietyKey,
  Vec3Tuple,
  WillowbrookAssetKey,
} from "../../types/game";
import type { LightstoneConfig } from "../../world/LightstoneCheckpoint";
import type { MalibanWorldConfig } from "../../world/MalibanCollectibleSystem";
import {
  SANCTUARY_CENTER,
  SANCTUARY_WATER_Y,
  SILENT_POND_CAVE_MOUTH,
  getWillowbrookHeight,
  sampleSilentPondInfo,
} from "../../world/WillowbrookTerrain";

export interface WillowbrookPropPlacement {
  id: string;
  asset: WillowbrookAssetKey;
  x: number;
  z: number;
  yOffset?: number;
  rotationY: number;
  scale?: number;
  castShadow?: boolean;
  lampGlow?: boolean;
}

export interface MapLandmarkSpec {
  id: string;
  label: string;
  x: number;
  z: number;
  kind:
    | "village"
    | "lightstone"
    | "npc"
    | "woodland"
    | "lantern"
    | "bridge"
    | "overlook"
    | "pond"
    | "grove"
    | "shrine";
  note: string;
  labelSide: "left" | "right";
  labelDy?: number;
}

export interface Mission01Definition {
  missionId: "mission_01_a_new_beginning";
  title: string;
  chapterLabel: string;
  storyIntro: string;
  spawn: {
    position: Vec3Tuple;
    facingY: number;
  };
  fallResetY: number;
  sky: {
    zenithColor: string;
    horizonColor: string;
    bottomColor: string;
    sunDirection: Vec3Tuple;
    fogColor: string;
    fogNear: number;
    fogFar: number;
  };
  starterLightstone: LightstoneConfig;
  officialLightstone: LightstoneConfig;
  pondLightstone: LightstoneConfig;
  sanctuaryLightstone: LightstoneConfig;
  silentPond: {
    center: [number, number];
    surfaceY: number;
    activationStonePos: Vec3Tuple;
    caveEntrancePos: Vec3Tuple;
    /** @deprecated Legacy alias pointing to caveEntrancePos for backward diagnostics */
    fragmentPos: Vec3Tuple;
    waterfallPos: Vec3Tuple;
    mushrooms: { id: string; label: string; hint: string; position: Vec3Tuple }[];
  };
  hiddenSanctuary: {
    center: Vec3Tuple;
    waterY: number;
    arrivalShorePos: Vec3Tuple;
    overlookPos: Vec3Tuple;
    rechargeBasinPos: Vec3Tuple;
    mechanismPos: Vec3Tuple;
    fragmentPos: Vec3Tuple;
    returnSpringPos: Vec3Tuple;
  };
  whisperingGrove: {
    sanctuaryPos: Vec3Tuple;
    fragmentPos: Vec3Tuple;
    tracePoints: Vec3Tuple[];
  };
  forgottenShrine: {
    centerPos: Vec3Tuple;
    mechanismPos: Vec3Tuple;
    fragmentPos: Vec3Tuple;
  };
  villageSquareZone: { x: number; z: number; radius: number };
  villageReturnZone: { x: number; z: number; radius: number };
  overlookZone: { x: number; z: number; radius: number };
  firstGlimmer: {
    position: Vec3Tuple;
    discoveryRadius: number;
    interactRadius: number;
  };
  trailGate: {
    x: number;
    z: number;
    radius: number;
  };
  trailGlimmers: Vec3Tuple[];
  trailObstacleZone: { x: number; z: number; radius: number };
  clearingZone: { x: number; z: number; radius: number };
  ancientTree: {
    trunkPosition: Vec3Tuple;
    lanternPosition: Vec3Tuple;
    interactRadius: number;
  };
  elderRowan: {
    position: Vec3Tuple;
    facingY: number;
    interactRadius: number;
    tablePosition: Vec3Tuple;
    tableFacingY: number;
    mapInteractRadius: number;
  };
  brokenBridge: {
    position: Vec3Tuple;
    rotationY: number;
    inspectPoint: Vec3Tuple;
    inspectRadius: number;
  };
  chimneySmokePositions: Vec3Tuple[];
  buildingsAndProps: WillowbrookPropPlacement[];
  trees: PropInstancePlacement[];
  bushes: PropInstancePlacement[];
  exclusions: ExclusionZone[];
  // All 6 verified Lumora_Wildlife_Pack habitats
  wildlife: {
    bluebirdPerches: Vec3Tuple[];
    butterflyZones: Vec3Tuple[];
    deerZones: Vec3Tuple[];
    rabbitZones: Vec3Tuple[];
    squirrelZones: Vec3Tuple[];
    owlPerches: Vec3Tuple[];
  };
  mapBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  mapLandmarks: MapLandmarkSpec[];
  malibanWorld: MalibanWorldConfig;
}

function groundPos(x: number, z: number, yOffset = 0): Vec3Tuple {
  return [x, getWillowbrookHeight(x, z) + yOffset, z];
}

function fenceLine(
  prefix: string,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  segments: number,
): WillowbrookPropPlacement[] {
  const out: WillowbrookPropPlacement[] = [];
  const dx = bx - ax;
  const dz = bz - az;
  const rotY = Math.atan2(-dz, dx);
  for (let i = 0; i < segments; i++) {
    const t = (i + 0.5) / segments;
    out.push({
      id: `${prefix}_${i}`,
      asset: "Willowbrook_Fence",
      x: ax + dx * t,
      z: az + dz * t,
      rotationY: rotY,
      castShadow: false,
    });
  }
  return out;
}

export function buildMission01Definition(): Mission01Definition {
  const buildingsAndProps: WillowbrookPropPlacement[] = [
    // --- Willowbrook Village Landmarks & Cottages ---
    {
      id: "wb_windmill",
      asset: "Willowbrook_Windmill",
      x: -12.6,
      z: -2.6,
      rotationY: 1.28,
      scale: 1.08,
      castShadow: true,
    },
    {
      id: "wb_cottage_south_west",
      asset: "Willowbrook_Cottage_01",
      x: -10.0,
      z: 14.2,
      rotationY: 1.32,
      scale: 1.04,
      castShadow: true,
    },
    {
      id: "wb_cottage_south_east",
      asset: "Willowbrook_Cottage_02",
      x: 10.6,
      z: 11.2,
      rotationY: -1.42,
      scale: 1.02,
      castShadow: true,
    },
    {
      id: "wb_carpenter_workshop",
      asset: "Willowbrook_Carpenter_Workshop",
      x: 12.2,
      z: -3.2,
      rotationY: -1.55,
      scale: 1.02,
      castShadow: true,
    },
    {
      // Elder Rowan's cottage (Parts 05–06)
      id: "wb_rowan_cottage",
      asset: "Willowbrook_Cottage_02",
      x: -9.8,
      z: -14.2,
      rotationY: 1.22,
      scale: 1.0,
      castShadow: true,
    },
    {
      id: "wb_north_cottage",
      asset: "Willowbrook_Cottage_01",
      x: 9.8,
      z: -18.8,
      rotationY: -1.35,
      scale: 1.0,
      castShadow: true,
    },

    // --- Warm Dawn Street Lanterns along the Village Road, Square & Bridge Approach ---
    {
      id: "wb_lantern_spawn",
      asset: "Willowbrook_Street_Lantern",
      x: -3.4,
      z: 21.0,
      rotationY: 1.45,
      lampGlow: true,
    },
    {
      id: "wb_lantern_south_bend",
      asset: "Willowbrook_Street_Lantern",
      x: 4.9,
      z: 13.0,
      rotationY: -1.5,
      lampGlow: true,
    },
    {
      id: "wb_lantern_square_west",
      asset: "Willowbrook_Street_Lantern",
      x: -5.8,
      z: 2.2,
      rotationY: 1.25,
      lampGlow: true,
    },
    {
      id: "wb_lantern_square_east",
      asset: "Willowbrook_Street_Lantern",
      x: 6.2,
      z: -4.2,
      rotationY: -1.65,
      lampGlow: true,
    },
    {
      id: "wb_lantern_rowan_porch",
      asset: "Willowbrook_Street_Lantern",
      x: -4.4,
      z: -15.4,
      rotationY: 1.35,
      lampGlow: true,
    },
    {
      id: "wb_lantern_woodland_gate",
      asset: "Willowbrook_Street_Lantern",
      x: 4.5,
      z: -22.2,
      rotationY: -1.4,
      lampGlow: true,
    },
    {
      id: "wb_lantern_bridge_bank",
      asset: "Willowbrook_Street_Lantern",
      x: -16.8,
      z: 22.0,
      rotationY: 0.4,
      lampGlow: true,
    },

    // --- Lived-in Crates & Barrels tucked beside walls ---
    { id: "wb_crate_1", asset: "Willowbrook_Crate", x: -6.8, z: 16.0, rotationY: 0.3 },
    { id: "wb_barrel_1", asset: "Willowbrook_Barrel", x: -7.1, z: 12.1, rotationY: 0.8 },
    { id: "wb_barrel_2", asset: "Willowbrook_Barrel", x: 7.4, z: 9.0, rotationY: 1.9 },
    { id: "wb_crate_2", asset: "Willowbrook_Crate", x: 8.6, z: -0.6, rotationY: -0.45 },
    { id: "wb_crate_3", asset: "Willowbrook_Crate", x: 9.4, z: -0.2, rotationY: 0.15 },
    { id: "wb_barrel_3", asset: "Willowbrook_Barrel", x: 8.8, z: -5.8, rotationY: 0.2 },
    { id: "wb_barrel_4", asset: "Willowbrook_Barrel", x: -9.8, z: -0.2, rotationY: 1.2 },
    { id: "wb_crate_4", asset: "Willowbrook_Crate", x: -9.4, z: -5.2, rotationY: -0.7 },
    { id: "wb_barrel_5", asset: "Willowbrook_Barrel", x: -7.4, z: -11.2, rotationY: 0.5 },
    { id: "wb_crate_5", asset: "Willowbrook_Crate", x: 6.9, z: -17.2, rotationY: 0.9 },
    { id: "wb_crate_bridge", asset: "Willowbrook_Crate", x: -16.2, z: 27.1, rotationY: 0.25 },
    { id: "wb_barrel_bridge", asset: "Willowbrook_Barrel", x: -17.1, z: 27.3, rotationY: 1.1 },

    // --- Rustic Wooden Fences guiding sightlines (SW road stays OPEN to the Broken River Bridge!) ---
    ...fenceLine("fence_south_entry_w", -6.2, 26.8, -3.0, 26.5, 2),
    ...fenceLine("fence_south_entry_e", 3.6, 26.8, 9.6, 25.4, 3),
    ...fenceLine("fence_cottage_sw", -12.4, 18.0, -7.2, 18.6, 3),
    ...fenceLine("fence_cottage_se", 7.4, 15.2, 13.6, 15.6, 3),
    ...fenceLine("fence_overlook_rail", 21.8, -9.2, 22.0, -2.0, 3),
    ...fenceLine("fence_north_yard", 6.8, -22.2, 12.6, -22.5, 3),
    // Riverbank guard fences flanking the Broken River Bridge east approach (bridge remains visible!)
    ...fenceLine("fence_bridge_north_bank", -18.8, 18.6, -19.2, 22.8, 2),
    ...fenceLine("fence_bridge_south_bank", -19.2, 26.8, -18.5, 30.8, 2),
  ];

  // Rich diverse trees spanning Village, Eastern Overlook, Woodland Trail, Ancient Tree Clearing & Riverbanks
  const treeSpecs: [number, number, number, TreeVarietyKey][] = [
    // South welcome grove & village
    [-7.8, 26.2, 1.05, "Tree_Emerald"],
    [8.2, 24.5, 1.12, "Tree_Golden_Umbrella"],
    [-14.5, 19.6, 1.18, "Tree_Cloudpine"],
    [15.2, 19.6, 1.15, "Tree_Emerald"],
    [-15.8, 11.4, 1.18, "Tree_Moonwillow"],
    [16.8, 13.5, 1.1, "Tree_Blossom"],

    // Village square & windmill framing
    [-17.2, 4.0, 1.22, "Tree_Emerald"],
    [-17.8, -7.8, 1.32, "Tree_Cloudpine"],
    [-14.8, -11.5, 1.04, "Tree_Blossom"],
    [18.2, 7.0, 1.12, "Tree_Golden_Umbrella"],
    [16.2, -9.6, 0.96, "Tree_Blossom"],
    [22.4, -12.8, 1.24, "Tree_Emerald"],
    [23.5, 1.2, 1.28, "Tree_Cloudpine"],

    // Upper cottages & woodland edge
    [-16.2, -19.2, 1.22, "Tree_Emerald"],
    [-11.8, -23.5, 1.18, "Tree_Moonwillow"],
    [15.6, -21.8, 1.16, "Tree_Golden_Umbrella"],
    [12.2, -26.8, 1.25, "Tree_Cloudpine"],
    [-6.6, -27.2, 1.28, "Tree_Moonwillow"],
    [6.4, -27.8, 1.24, "Tree_Emerald"],
    [-8.6, -32.6, 1.36, "Tree_Cloudpine"],
    [8.2, -32.8, 1.32, "Tree_Moonwillow"],

    // Part 02 — Woodland Trail Canopy (clear path + east bypass + west wildlife glade!)
    [-9.5, -39.5, 1.4, "Tree_Cloudpine"],
    [4.8, -39.0, 1.34, "Tree_Emerald"],
    [10.5, -42.0, 1.42, "Tree_Cloudpine"],
    [-16.2, -45.0, 1.44, "Tree_Moonwillow"],
    [-6.5, -47.5, 1.28, "Tree_Blossom"],
    [12.8, -48.5, 1.38, "Tree_Golden_Umbrella"],
    [13.4, -55.0, 1.42, "Tree_Cloudpine"],
    [-17.2, -55.5, 1.46, "Tree_Cloudpine"],
    [-7.8, -58.5, 1.26, "Tree_Emerald"],
    [8.8, -61.0, 1.36, "Tree_Moonwillow"],
    [-14.5, -65.0, 1.44, "Tree_Cloudpine"],
    [6.4, -67.5, 1.38, "Tree_Emerald"],
    [-8.4, -71.5, 1.42, "Tree_Moonwillow"],
    [8.2, -73.0, 1.38, "Tree_Golden_Umbrella"],

    // Part 03–04 — Ancient Tree Clearing Amphitheater Ring (open arches West -> Silent Pond, East -> Grove, North -> Shrine!)
    [-11.8, -73.8, 1.48, "Tree_Cloudpine"],
    [12.5, -72.8, 1.44, "Tree_Cloudpine"],
    [-12.2, -88.4, 1.52, "Tree_Moonwillow"],
    [14.0, -85.2, 1.5, "Tree_Moonwillow"],
    [-9.8, -92.5, 1.55, "Tree_Cloudpine"],
    [12.6, -90.0, 1.52, "Tree_Cloudpine"],
    [-4.8, -94.5, 1.5, "Tree_Emerald"],
    [0.2, -95.4, 1.52, "Tree_Emerald"],

    // Area 1 — The Silent Pond Surrounding Atmospheric Woodland Ring (keeps water basin & trails clear!)
    [-21.5, -67.5, 1.58, "Tree_Moonwillow"],
    [-29.2, -65.2, 1.62, "Tree_Emerald"],
    [-37.5, -67.5, 1.54, "Tree_Cloudpine"],
    [-45.2, -72.5, 1.56, "Tree_Moonwillow"],
    [-50.5, -79.0, 1.58, "Tree_Cloudpine"],
    [-51.8, -87.5, 1.6, "Tree_Emerald"],
    [-49.5, -95.2, 1.55, "Tree_Cloudpine"],
    [-43.5, -103.5, 1.52, "Tree_Cloudpine"],
    [-32.5, -105.5, 1.56, "Tree_Moonwillow"],
    [-22.0, -103.8, 1.5, "Tree_Emerald"],
    [-14.5, -96.8, 1.44, "Tree_Blossom"],
    [-19.2, -76.5, 1.34, "Tree_Golden_Umbrella"],

    // Area 2 — The Whispering Grove Dense Cathedral Woodland (branching trails & ancient root sanctuary!)
    [22.0, -69.5, 1.52, "Tree_Emerald"],
    [23.5, -79.2, 1.56, "Tree_Moonwillow"],
    [29.5, -75.0, 1.64, "Tree_Cloudpine"],
    [31.0, -61.0, 1.54, "Tree_Emerald"],
    [39.0, -60.5, 1.58, "Tree_Moonwillow"],
    [47.5, -65.5, 1.62, "Tree_Cloudpine"],
    [49.8, -73.8, 1.68, "Tree_Emerald"],
    [48.2, -82.5, 1.62, "Tree_Moonwillow"],
    [41.5, -88.2, 1.56, "Tree_Cloudpine"],
    [32.5, -88.5, 1.52, "Tree_Golden_Umbrella"],
    [22.5, -60.0, 1.48, "Tree_Blossom"],
    [34.5, -71.5, 1.42, "Tree_Blossom"],
    [16.5, -67.5, 1.44, "Tree_Emerald"],

    // Area 3 — The Forgotten Shrine Elevated Hillside & Scenic Rim (keeps southern panoramic valley vista OPEN!)
    [6.5, -105.5, 1.48, "Tree_Cloudpine"],
    [3.8, -116.5, 1.54, "Tree_Moonwillow"],
    [6.2, -128.5, 1.58, "Tree_Cloudpine"],
    [16.5, -132.5, 1.6, "Tree_Emerald"],
    [26.8, -128.8, 1.56, "Tree_Cloudpine"],
    [31.8, -118.2, 1.54, "Tree_Moonwillow"],
    [32.2, -106.5, 1.5, "Tree_Golden_Umbrella"],
    [17.5, -93.8, 1.4, "Tree_Blossom"],

    // Part 06 — Riverbank & Far Side of Broken Bridge (scenic vistas!)
    [-14.8, 29.8, 1.3, "Tree_Moonwillow"],
    [-27.8, 19.5, 1.38, "Tree_Cloudpine"],
    [-28.5, 29.5, 1.36, "Tree_Moonwillow"],
    [-33.5, 22.5, 1.45, "Tree_Golden_Umbrella"],
    [-34.0, 31.0, 1.48, "Tree_Emerald"],
    [-28.0, 9.0, 1.42, "Tree_Cloudpine"],
    [-28.5, -4.0, 1.46, "Tree_Emerald"],
    [-28.0, -18.0, 1.44, "Tree_Moonwillow"],
    [-26.0, -33.0, 1.5, "Tree_Cloudpine"],

    // Outer valley hillside silhouettes (seamless distant tree billboards)
    [26.0, 16.0, 1.45, "Tree_Emerald"],
    [28.5, 3.0, 1.52, "Tree_Cloudpine"],
    [28.0, -10.5, 1.48, "Tree_Golden_Umbrella"],
    [24.5, -24.0, 1.5, "Tree_Cloudpine"],
    [20.5, -36.5, 1.52, "Tree_Moonwillow"],
    [21.0, -54.0, 1.54, "Tree_Cloudpine"],
    [-23.5, -52.0, 1.55, "Tree_Cloudpine"],
    [-11.0, 32.5, 1.4, "Tree_Cloudpine"],
    [1.0, 34.5, 1.38, "Tree_Emerald"],
    [14.5, 31.5, 1.44, "Tree_Cloudpine"],
  ];

  const trees: PropInstancePlacement[] = treeSpecs
    .filter(([x, z]) => sampleSilentPondInfo(x, z).rNorm > 1.12)
    .map(([x, z, scale, variety], i) => ({
      position: groundPos(x, z, -0.06),
      rotationY: ((i * 1.618) % 1) * Math.PI * 2,
      scale,
      variety,
    }));

  // Lush grounded bushes framing village yards, woodland trail edges, clearing rim & riverbanks
  const bushSpecs: [number, number, number, "Bush_Emerald" | "Bush_Berry" | "Bush_Blossom"][] = [
    [-5.8, 22.8, 1.05, "Bush_Emerald"],
    [6.6, 22.2, 0.98, "Bush_Blossom"],
    [-6.2, 16.8, 0.92, "Bush_Berry"],
    [-12.8, 11.4, 1.12, "Bush_Emerald"],
    [7.2, 14.4, 0.94, "Bush_Blossom"],
    [14.0, 8.8, 1.08, "Bush_Berry"],
    [-8.5, 4.4, 1.0, "Bush_Emerald"],
    [-15.2, -0.4, 1.15, "Bush_Berry"],
    [10.6, 5.2, 0.96, "Bush_Blossom"],
    [16.2, 0.2, 1.04, "Bush_Emerald"],
    [20.8, -2.6, 0.95, "Bush_Blossom"],
    [20.6, -8.6, 1.02, "Bush_Berry"],
    [13.4, -13.2, 0.98, "Bush_Emerald"],
    [-12.6, -11.4, 1.06, "Bush_Blossom"],
    [-6.6, -18.2, 0.94, "Bush_Emerald"],
    [12.8, -16.8, 1.05, "Bush_Berry"],
    [-5.2, -25.4, 1.12, "Bush_Emerald"],
    [5.5, -25.8, 1.08, "Bush_Emerald"],
    // Woodland trail bushes
    [-7.2, -37.2, 1.12, "Bush_Berry"],
    [3.8, -42.5, 1.06, "Bush_Emerald"],
    [-8.8, -45.5, 1.14, "Bush_Blossom"],
    [10.8, -51.5, 1.08, "Bush_Emerald"],
    [-5.6, -55.2, 1.1, "Bush_Berry"],
    [5.4, -62.5, 1.08, "Bush_Blossom"],
    [-6.8, -68.0, 1.12, "Bush_Emerald"],
    [4.6, -73.0, 1.06, "Bush_Berry"],
    // Ancient Tree Clearing rim
    [-9.2, -79.2, 1.18, "Bush_Emerald"],
    [9.4, -79.6, 1.16, "Bush_Blossom"],
    [-8.8, -86.2, 1.2, "Bush_Berry"],
    [8.8, -86.0, 1.18, "Bush_Emerald"],
    // Riverbank shrubs near Broken Bridge
    [-15.2, 20.4, 1.06, "Bush_Emerald"],
    [-15.6, 28.4, 1.04, "Bush_Blossom"],
    [-27.5, 22.4, 1.12, "Bush_Berry"],
    [-27.8, 27.6, 1.1, "Bush_Emerald"],
    // Silent Pond lush shoreline shrubs
    [-15.8, -75.5, 1.08, "Bush_Emerald"],
    [-21.2, -71.8, 1.12, "Bush_Blossom"],
    [-31.2, -68.8, 1.14, "Bush_Berry"],
    [-40.5, -73.8, 1.15, "Bush_Emerald"],
    [-47.2, -88.2, 1.16, "Bush_Berry"],
    [-39.8, -96.5, 1.12, "Bush_Emerald"],
    [-22.4, -96.8, 1.08, "Bush_Blossom"],
    [-14.8, -91.2, 1.04, "Bush_Emerald"],
    // Whispering Grove rich underbrush clusters
    [16.2, -79.0, 1.15, "Bush_Emerald"],
    [24.2, -70.8, 1.18, "Bush_Berry"],
    [29.5, -80.2, 1.16, "Bush_Blossom"],
    [35.2, -68.8, 1.2, "Bush_Emerald"],
    [44.8, -69.5, 1.22, "Bush_Berry"],
    [45.2, -77.8, 1.2, "Bush_Emerald"],
    [35.8, -79.2, 1.14, "Bush_Blossom"],
    // Forgotten Shrine mossy hillside shrubs
    [9.2, -96.2, 1.1, "Bush_Emerald"],
    [27.2, -106.8, 1.12, "Bush_Blossom"],
    [26.2, -116.5, 1.14, "Bush_Berry"],
    [8.6, -118.2, 1.15, "Bush_Emerald"],
    [12.5, -126.8, 1.12, "Bush_Blossom"],
    [21.8, -126.5, 1.14, "Bush_Emerald"],
  ];

  const bushes: PropInstancePlacement[] = bushSpecs
    .filter(([x, z]) => sampleSilentPondInfo(x, z).rNorm > 1.08)
    .map(([x, z, scale, variety], i) => ({
      position: groundPos(x, z, -0.04),
      rotationY: ((i * 2.13) % 1) * Math.PI * 2,
      scale,
      variety,
    }));

  const exclusions: ExclusionZone[] = [
    { x: 0.0, z: 24.0, radius: 3.4 }, // Spawn
    { x: 3.5, z: 21.8, radius: 2.3 }, // Outskirts Lightstone
    { x: 3.8, z: -3.2, radius: 2.4 }, // Official Village Square Lightstone
    { x: -10.0, z: 14.2, radius: 4.1 }, // Cottage SW
    { x: 10.6, z: 11.2, radius: 4.5 }, // Cottage SE
    { x: -12.6, z: -2.6, radius: 3.8 }, // Windmill
    { x: 12.2, z: -3.2, radius: 4.8 }, // Carpenter Workshop
    { x: -9.8, z: -14.2, radius: 4.8 }, // Rowan's Cottage
    { x: -5.8, z: -13.3, radius: 2.8 }, // Rowan & Porch Table area
    { x: 9.8, z: -18.8, radius: 4.1 }, // North Cottage
    { x: 0.0, z: -1.0, radius: 7.4 }, // Village Square plaza
    { x: 6.8, z: 5.4, radius: 3.4 }, // Willowbrook Maliban Corner Shop stall
    { x: -5.6, z: 14.4, radius: 1.4 }, // SW Cottage Maliban crate
    { x: 18.4, z: -7.2, radius: 1.4 }, // Overlook Maliban crate
    { x: 0.2, z: -30.5, radius: 2.4 }, // First Glimmer
    { x: 0.0, z: -83.5, radius: 5.5 }, // Ancient Tree & Lantern hollow
    { x: -21.5, z: 24.8, radius: 5.2 }, // Broken River Bridge span
    // Rescue of the Lost Light exclusion zones (keeps expanded 15.4m deep pond, checkpoints, stones & shrine unobstructed!)
    { x: -30.0, z: -87.0, radius: 17.8 }, // Expanded Silent Pond water basin
    { x: -12.2, z: -79.0, radius: 2.6 }, // Silent Pond A Plus TV Lightstone
    { x: -14.6, z: -95.2, radius: 2.8 }, // Ancient Moonbreath Activation Stone
    { x: -23.5, z: -66.8, radius: 2.6 }, // Moonbreath Mushroom #1 hollow
    { x: -38.8, z: -104.5, radius: 2.8 }, // Moonbreath Mushroom #2 waterfall rocks
    { x: -50.5, z: -83.0, radius: 3.0 }, // Moonbreath Mushroom #3 shaded alcove
    { x: 40.5, z: -73.0, radius: 4.8 }, // Whispering Grove ancient root sanctuary
    { x: 16.5, z: -119.5, radius: 7.2 }, // Forgotten Shrine courtyard & puzzle pedestals
  ];

  const starterLightstone: LightstoneConfig = {
    id: "ls_willowbrook_outskirts",
    name: "Willowbrook Outskirts Lightstone",
    position: groundPos(3.5, 21.8, 0),
    spawnOffset: [-2.6, 0.05, 1.4],
    facingY: Math.PI,
    isStarterAnchor: true,
    startsDormant: false,
  };

  const officialLightstone: LightstoneConfig = {
    id: "ls_willowbrook_square",
    name: "Willowbrook Village Lightstone",
    position: groundPos(3.8, -3.2, 0),
    spawnOffset: [-2.4, 0.05, 1.2],
    facingY: Math.PI,
    isStarterAnchor: false,
    startsDormant: true,
  };

  const pondLightstone: LightstoneConfig = {
    id: "ls_silent_pond",
    name: "Silent Pond Lightstone",
    position: groundPos(-12.2, -79.0, 0),
    spawnOffset: [2.2, 0.05, -0.4],
    facingY: -Math.PI * 0.55,
    isStarterAnchor: false,
    startsDormant: true,
  };

  const sanctuaryLightstone: LightstoneConfig = {
    id: "ls_hidden_sanctuary",
    name: "Hidden Sanctuary Lightstone",
    position: [-97.2, 1.85, -113.4],
    spawnOffset: [0.8, 0.05, -2.4],
    facingY: -Math.PI * 0.5,
    isStarterAnchor: false,
    startsDormant: true,
  };

  const mapLandmarks: MapLandmarkSpec[] = [
    {
      id: "lm_outskirts",
      label: "Outskirts Lightstone",
      x: 3.5,
      z: 21.8,
      kind: "lightstone",
      note: "Established village outskirts checkpoint.",
      labelSide: "right",
      labelDy: 2,
    },
    {
      id: "lm_square",
      label: "Village Lightstone",
      x: 3.8,
      z: -3.2,
      kind: "lightstone",
      note: "Official Willowbrook checkpoint beside the old well.",
      labelSide: "right",
      labelDy: -10,
    },
    {
      id: "lm_maliban_shop",
      label: "Maliban Corner Stall",
      x: 6.8,
      z: 5.4,
      kind: "village",
      note: "Warm timber village stall displaying Maliban biscuits & milk deliveries.",
      labelSide: "right",
      labelDy: 10,
    },
    {
      id: "lm_windmill",
      label: "Old Windmill",
      x: -12.6,
      z: -2.6,
      kind: "village",
      note: "Willowbrook's timber windmill overlooking the square.",
      labelSide: "left",
      labelDy: 4,
    },
    {
      id: "lm_rowan",
      label: "Elder Rowan",
      x: -9.8,
      z: -14.2,
      kind: "npc",
      note: "Elder Rowan's cottage and porch map table.",
      labelSide: "left",
      labelDy: -4,
    },
    {
      id: "lm_overlook",
      label: "Meadow Overlook",
      x: 18.8,
      z: -5.5,
      kind: "overlook",
      note: "Quiet hilltop bench above the eastern valley.",
      labelSide: "right",
      labelDy: 8,
    },
    {
      id: "lm_woodland_edge",
      label: "Woodland Edge",
      x: 0.2,
      z: -30.5,
      kind: "woodland",
      note: "Where Kiro first spotted the mysterious blue glimmer.",
      labelSide: "right",
      labelDy: 0,
    },
    {
      id: "lm_ancient_tree",
      label: "Ancient Lantern Tree",
      x: 0.0,
      z: -82.6,
      kind: "lantern",
      note: "Mossy clearing where Lumi's broken ancient lantern rests.",
      labelSide: "right",
      labelDy: 0,
    },
    {
      id: "lm_silent_pond",
      label: "The Silent Pond",
      x: -30.0,
      z: -87.0,
      kind: "pond",
      note: "Deep misty woodland pond hiding a submerged Light Fragment and Moonbreath lore.",
      labelSide: "left",
      labelDy: 0,
    },
    {
      id: "lm_pond_lightstone",
      label: "Pond Lightstone",
      x: -12.2,
      z: -79.0,
      kind: "lightstone",
      note: "Safe-ground A Plus TV Lightstone beside the Silent Pond.",
      labelSide: "left",
      labelDy: 14,
    },
    {
      id: "lm_hidden_sanctuary",
      label: "Hidden Sanctuary",
      x: -46.0,
      z: -102.0,
      kind: "shrine",
      note: "Secret luminous crystal cavern hidden beneath the deepest shelf of the Silent Pond.",
      labelSide: "left",
      labelDy: -6,
    },
    {
      id: "lm_whispering_grove",
      label: "The Whispering Grove",
      x: 40.5,
      z: -73.0,
      kind: "grove",
      note: "Dense cathedral woods where ancient roots tangle around a fallen Light Fragment.",
      labelSide: "right",
      labelDy: 0,
    },
    {
      id: "lm_forgotten_shrine",
      label: "The Forgotten Shrine",
      x: 16.5,
      z: -119.5,
      kind: "shrine",
      note: "Elevated hillside ruin housing an old carved stone ring mechanism.",
      labelSide: "left",
      labelDy: -2,
    },
    {
      id: "lm_broken_bridge",
      label: "Damaged Bridge",
      x: -21.2,
      z: 24.8,
      kind: "bridge",
      note: "Washed-out crossing leading toward the wider Lumora lands (Next Mission).",
      labelSide: "left",
      labelDy: 0,
    },
  ];

  return {
    missionId: "mission_01_a_new_beginning",
    title: "A New Beginning",
    chapterLabel: "Mission 01 · A New Beginning",
    storyIntro:
      "The Morning the Light Changed — Twilight-dawn settles over Willowbrook after the great storm. Help the quiet village and uncover the mysterious light beyond the northern woods.",
    spawn: {
      position: groundPos(0.0, 24.0, 0.05),
      facingY: Math.PI,
    },
    fallResetY: -26.0,
    sky: {
      zenithColor: "#061430",
      horizonColor: "#4b4573",
      bottomColor: "#121f32",
      sunDirection: [-0.66, 0.12, -0.74],
      fogColor: "#35496d",
      fogNear: 42,
      fogFar: 172,
    },
    starterLightstone,
    officialLightstone,
    pondLightstone,
    sanctuaryLightstone,
    silentPond: {
      center: [-30.0, -87.0],
      surfaceY: 0.85,
      activationStonePos: groundPos(-14.6, -95.2, 0),
      caveEntrancePos: [...SILENT_POND_CAVE_MOUTH] as Vec3Tuple,
      fragmentPos: [...SILENT_POND_CAVE_MOUTH] as Vec3Tuple,
      waterfallPos: groundPos(-38.5, -101.6, 0),
      mushrooms: [
        {
          id: "mb_tree",
          label: "Ancient Tree Moonbreath Mushroom",
          hint: "Beneath the gnarled roots of the large ancient tree south of the Silent Pond.",
          position: groundPos(-23.5, -66.8, 0),
        },
        {
          id: "mb_waterfall",
          label: "Waterfall Moonbreath Mushroom",
          hint: "Along the mist-damp mossy rocks beside the small northern waterfall.",
          position: groundPos(-38.8, -104.5, 0),
        },
        {
          id: "mb_alcove",
          label: "Shaded Alcove Moonbreath Mushroom",
          hint: "Inside the mossy shaded woodland rock alcove west of the Silent Pond.",
          position: groundPos(-50.5, -83.0, 0),
        },
      ],
    },
    hiddenSanctuary: {
      center: [...SANCTUARY_CENTER] as Vec3Tuple,
      waterY: SANCTUARY_WATER_Y,
      arrivalShorePos: [-92.5, -0.85, -118.0],
      overlookPos: [-98.0, 1.85, -118.0],
      rechargeBasinPos: [-95.5, 0.2, -123.8],
      mechanismPos: [-122.0, 2.55, -118.0],
      fragmentPos: [-122.0, 4.0, -118.0],
      returnSpringPos: [-98.5, 1.85, -106.5],
    },
    whisperingGrove: {
      sanctuaryPos: groundPos(40.5, -73.0, 0),
      fragmentPos: groundPos(40.5, -73.0, 0.65),
      tracePoints: [
        groundPos(10.5, -78.0, 0.35),
        groundPos(19.5, -74.8, 0.38),
        groundPos(26.8, -83.5, 0.35),
        groundPos(34.8, -65.2, 0.35),
        groundPos(36.5, -79.0, 0.38),
      ],
    },
    forgottenShrine: {
      centerPos: groundPos(16.5, -119.5, 0),
      mechanismPos: groundPos(16.5, -119.5, 0),
      fragmentPos: groundPos(16.5, -119.5, 1.38),
    },
    villageSquareZone: { x: 0.0, z: -1.0, radius: 8.5 },
    villageReturnZone: { x: 0.0, z: -22.0, radius: 10.5 },
    overlookZone: { x: 18.8, z: -5.5, radius: 5.5 },
    firstGlimmer: {
      position: groundPos(0.2, -30.5, 0),
      discoveryRadius: 10.5,
      interactRadius: 3.3,
    },
    trailGate: {
      x: 0.3,
      z: -34.2,
      radius: 3.2,
    },
    trailGlimmers: [
      groundPos(-3.6, -40.5, 0),
      groundPos(2.0, -58.5, 0),
      groundPos(-1.6, -66.0, 0),
    ],
    trailObstacleZone: { x: 1.5, z: -55.0, radius: 11.5 },
    clearingZone: { x: 0.0, z: -80.5, radius: 10.5 },
    ancientTree: {
      trunkPosition: groundPos(0.0, -86.2, 0),
      lanternPosition: groundPos(0.0, -82.4, 0),
      interactRadius: 3.4,
    },
    elderRowan: {
      position: groundPos(-6.4, -13.6, 0),
      facingY: 1.38,
      interactRadius: 3.2,
      tablePosition: groundPos(-5.2, -12.9, 0),
      tableFacingY: 1.32,
      mapInteractRadius: 2.75,
    },
    brokenBridge: {
      position: [-21.2, 0.56, 24.8],
      rotationY: 0,
      inspectPoint: groundPos(-17.4, 24.8, 0),
      inspectRadius: 3.8,
    },
    chimneySmokePositions: [
      groundPos(-10.2, 14.0, 4.7),
      groundPos(10.4, 11.1, 5.4),
      groundPos(-9.9, -14.1, 5.4),
      groundPos(9.6, -18.7, 4.7),
    ],
    buildingsAndProps,
    trees,
    bushes,
    exclusions,
    wildlife: {
      bluebirdPerches: [
        groundPos(-4.6, 26.6, 1.12),
        groundPos(5.4, 15.4, 1.12),
        groundPos(21.8, -5.6, 1.12),
        groundPos(8.8, -22.3, 1.12),
      ],
      butterflyZones: [
        groundPos(-6.4, 17.5, 0.95),
        groundPos(7.8, 13.8, 1.05),
        groundPos(18.5, -5.5, 1.2),
        groundPos(-5.4, -18.5, 1.0),
        groundPos(-4.2, -42.0, 1.05),
        groundPos(3.5, -78.5, 1.15),
        groundPos(-14.8, 22.8, 1.0),
        groundPos(-17.0, -78.0, 1.15), // Silent Pond shoreline butterflies
        groundPos(28.5, -72.0, 1.2), // Whispering Grove sunny shafts
        groundPos(37.5, -76.5, 1.25), // Whispering Grove sanctuary
      ],
      deerZones: [
        groundPos(-12.2, -53.5, 0), // Quiet Woodland Side Glade
        groundPos(11.4, -44.2, 0), // East Woodland Margin
        groundPos(27.5, -66.0, 0), // Whispering Grove quiet south glade
      ],
      rabbitZones: [
        groundPos(8.2, -52.5, 0), // East Bypass Meadow
        groundPos(15.6, -14.5, 0), // Eastern Overlook Slope
        groundPos(-19.5, -72.5, 0), // Silent Pond southern mossy rim
      ],
      squirrelZones: [
        groundPos(-6.8, -37.8, 0), // Woodland Trail Entrance
        groundPos(6.4, -75.8, 0), // Ancient Clearing Margin
        groundPos(31.5, -83.0, 0), // Whispering Grove northern trees
      ],
      owlPerches: [
        // Perched calmly on a mossy ancient root boulder beside the Ancient Tree (folded-wing, NEVER flies!)
        groundPos(4.5, -83.4, 1.15),
      ],
    },
    mapBounds: { minX: -54, maxX: 54, minZ: -134, maxZ: 34 },
    mapLandmarks,
    malibanWorld: {
      // Willowbrook rustic timber Maliban Corner Shop (natural village aesthetic, zero neon signage)
      shopStall: {
        id: "willowbrook_maliban_shop",
        center: groundPos(6.8, 5.4, 0),
        rotationY: -2.42,
        displays: [
          {
            id: "wb_maliban_display_left",
            position: groundPos(7.35, 4.95, 0),
            rotationY: -2.42,
            scale: 1.92,
            stockedShelves: true,
          },
          {
            id: "wb_maliban_display_right",
            position: groundPos(6.55, 5.85, 0),
            rotationY: -2.42,
            scale: 1.92,
            stockedShelves: true,
          },
        ],
        crates: [
          {
            id: "wb_shop_crate_east",
            position: groundPos(8.2, 6.2, 0),
            rotationY: -2.1,
            scale: 2.05,
            withCollider: true,
          },
          {
            id: "wb_shop_crate_south",
            position: groundPos(5.9, 7.1, 0),
            rotationY: -2.7,
            scale: 1.95,
            withCollider: true,
          },
        ],
      },
      ambientCrates: [
        // Marketplace delivery crate near square lane
        {
          id: "wb_market_crate_01",
          position: groundPos(5.4, 8.2, 0),
          rotationY: -1.9,
          scale: 2.0,
          withCollider: true,
        },
        // Riverbank staging crate near Broken Bridge supply lane
        {
          id: "wb_bridge_crate_02",
          position: groundPos(-15.0, 20.5, 0),
          rotationY: 0.45,
          scale: 1.95,
          withCollider: true,
        },
        // Trailhead supply crate near Woodland Edge clearing
        {
          id: "wb_woodland_crate_03",
          position: groundPos(3.6, -26.8, 0),
          rotationY: -0.6,
          scale: 2.0,
          withCollider: true,
        },
      ],
      collectibles: [
        // --- WILLOWBROOK VILLAGE (5 collectibles, immediately discoverable) ---
        {
          id: "maliban_wb_gift_01",
          productId: "gift_selection",
          productName: "Gift Selection",
          area: "Willowbrook Village",
          position: groundPos(-5.6, 14.4, 0.2 * 2.05),
          rotationY: 1.28,
          rarity: "standard",
          availability: "always",
          discoveryHint: "Beside the warm south-west cottage porch near Willowbrook's entry lane.",
          supportCrate: {
            position: groundPos(-5.6, 14.4, 0),
            rotationY: 1.28,
            scale: 2.05,
          },
        },
        {
          id: "maliban_wb_milk_01",
          productId: "fresh_milk",
          productName: "Fresh Milk",
          area: "Willowbrook Village",
          position: groundPos(5.45, 4.75, 0.2 * 2.05),
          rotationY: -2.35,
          rarity: "standard",
          availability: "always",
          discoveryHint: "On the wooden counter crate at the Maliban Corner Stall in Willowbrook Square.",
          supportCrate: {
            position: groundPos(5.45, 4.75, 0),
            rotationY: -2.35,
            scale: 2.05,
          },
        },
        {
          id: "maliban_wb_gold_marie_01",
          productId: "gold_marie",
          productName: "Gold Marie",
          area: "Meadow Overlook",
          position: groundPos(18.4, -7.2, 0.2 * 2.05),
          rotationY: -1.65,
          rarity: "standard",
          availability: "always",
          discoveryHint: "Up on the Eastern Meadow Overlook beside the hilltop bench.",
          supportCrate: {
            position: groundPos(18.4, -7.2, 0),
            rotationY: -1.65,
            scale: 2.05,
          },
        },
        {
          id: "maliban_wb_choco_01",
          productId: "real_chocolate_cream",
          productName: "Real Chocolate Cream",
          area: "Willowbrook Village",
          position: groundPos(-8.4, -1.8, 0.2 * 2.05),
          rotationY: 1.38,
          rarity: "standard",
          availability: "always",
          discoveryHint: "Resting on a delivery crate near Willowbrook's Old Windmill.",
          supportCrate: {
            position: groundPos(-8.4, -1.8, 0),
            rotationY: 1.38,
            scale: 2.05,
          },
        },
        {
          id: "maliban_wb_milk_02",
          productId: "fresh_milk",
          productName: "Fresh Milk",
          area: "Broken River Bridge",
          position: groundPos(-16.1, 20.8, 0.2 * 2.05),
          rotationY: 0.72,
          rarity: "standard",
          availability: "always",
          discoveryHint: "By the lantern along the southwest riverbank road to the Broken Bridge.",
          supportCrate: {
            position: groundPos(-16.1, 20.8, 0),
            rotationY: 0.72,
            scale: 2.05,
          },
        },

        // --- WOODLAND TRAIL & BEYOND (6 collectibles once Woodland Trail opens) ---
        {
          id: "maliban_trail_gold_marie_02",
          productId: "gold_marie",
          productName: "Gold Marie",
          area: "Woodland Trail",
          position: groundPos(7.8, -51.4, 0.2 * 2.05),
          rotationY: -1.25,
          rarity: "standard",
          availability: "trail_open",
          discoveryHint: "Tucked on a mossy supply crate along the accessible east bypass of the Woodland Trail.",
          supportCrate: {
            position: groundPos(7.8, -51.4, 0),
            rotationY: -1.25,
            scale: 2.05,
          },
        },
        {
          id: "maliban_trail_choco_02",
          productId: "real_chocolate_cream",
          productName: "Real Chocolate Cream",
          area: "Woodland Trail",
          position: groundPos(-12.2, -54.0, 0.2 * 2.05),
          rotationY: 1.15,
          rarity: "standard",
          availability: "trail_open",
          discoveryHint: "Hidden in the quiet western wildlife glade loop off the Woodland Trail.",
          supportCrate: {
            position: groundPos(-12.2, -54.0, 0),
            rotationY: 1.15,
            scale: 2.05,
          },
        },
        {
          id: "maliban_trail_classique_01",
          productId: "classique_tin",
          productName: "Classique Tin",
          area: "The Whispering Grove",
          position: groundPos(26.8, -83.5, 0.2 * 2.05),
          rotationY: -0.95,
          rarity: "rare",
          availability: "trail_open",
          discoveryHint: "A rare golden-rimmed tin tucked in the northern glade of The Whispering Grove.",
          supportCrate: {
            position: groundPos(26.8, -83.5, 0),
            rotationY: -0.95,
            scale: 2.05,
          },
        },
        {
          id: "maliban_pond_gold_marie_03",
          productId: "gold_marie",
          productName: "Gold Marie",
          area: "The Silent Pond",
          position: groundPos(-24.8, -69.2, 0.2 * 2.05),
          rotationY: 0.48,
          rarity: "standard",
          availability: "trail_open",
          discoveryHint: "Along the misty southern woodland footpath overlooking The Silent Pond.",
          supportCrate: {
            position: groundPos(-24.8, -69.2, 0),
            rotationY: 0.48,
            scale: 2.05,
          },
        },
        {
          id: "maliban_shrine_gift_02",
          productId: "gift_selection",
          productName: "Gift Selection",
          area: "The Forgotten Shrine",
          position: groundPos(24.0, -104.6, 0.2 * 2.05),
          rotationY: -2.2,
          rarity: "standard",
          availability: "trail_open",
          discoveryHint: "At the scenic mid-hillside lookout climbing north toward The Forgotten Shrine.",
          supportCrate: {
            position: groundPos(24.0, -104.6, 0),
            rotationY: -2.2,
            scale: 2.05,
          },
        },
        {
          id: "maliban_clearing_choco_03",
          productId: "real_chocolate_cream",
          productName: "Real Chocolate Cream",
          area: "Ancient Tree Clearing",
          position: groundPos(-7.2, -80.2, 0.2 * 2.05),
          rotationY: 0.92,
          rarity: "standard",
          availability: "trail_open",
          discoveryHint: "At the western mossy trailhead leaving the Ancient Tree Clearing toward the Silent Pond.",
          supportCrate: {
            position: groundPos(-7.2, -80.2, 0),
            rotationY: 0.92,
            scale: 2.05,
          },
        },

        // --- ANCIENT TREE CLEARING SPECIAL OBJECTIVE REWARD (appears after Lumi awakens!) ---
        {
          id: "maliban_clearing_classique_02",
          productId: "classique_tin",
          productName: "Classique Tin",
          area: "Ancient Tree Clearing",
          position: groundPos(4.2, -81.6, 0.2 * 2.05),
          rotationY: -0.58,
          rarity: "rare",
          availability: "after_lumi_awakened",
          discoveryHint: "A special celebratory Maliban Classique Tin revealed beside the Ancient Tree roots after awakening Lumi.",
          supportCrate: {
            position: groundPos(4.2, -81.6, 0),
            rotationY: -0.58,
            scale: 2.05,
          },
        },
      ],
    },
  };
}
