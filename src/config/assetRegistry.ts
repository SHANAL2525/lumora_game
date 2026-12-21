import type {
  KiroClipName,
  NpcAssetKey,
  QuestAssetKey,
  SanctuaryAssetKey,
  WildlifeSpeciesKey,
  WillowbrookAssetKey,
} from "../types/game";

/**
 * Unified, data-driven Asset Registry for LUMORA — Mission 01: A New Beginning (Parts 01–06).
 * Every runtime path is relative to Vite's `base: "./"` so the game deploys cleanly under `/`
 * or nested paths such as `/games/lumora/`.
 */

export {
  MALIBAN_ASSET_BASE,
  MALIBAN_CATALOG_JSON_PATH,
  MALIBAN_MANIFEST_JSON_PATH,
  MALIBAN_PRODUCTS,
  MALIBAN_PRODUCT_ORDER,
  MALIBAN_PROPS,
} from "./malibanCatalog";

export const APLUS_CHECKPOINT_LOGO = {
  id: "aplus_checkpoint_logo",
  path: "assets/branding/AplusIcon.png",
  widthPx: 940,
  heightPx: 1024,
  aspect: 940 / 1024,
  hasAlpha: true,
  description: "Supplied A Plus TV official transparent emblem for Lightstone checkpoints",
} as const;

export interface WillowbrookAssetSpec {
  key: WillowbrookAssetKey;
  label: string;
  category: "building" | "windmill" | "prop" | "bridge";
  lod0Path: string;
  lod1Path: string | null;
  colliderPath: string;
  weight: number;
  castShadow: boolean;
  receiveShadow: boolean;
  lodDistance: number;
  rotorNodeLod0?: string;
  rotorNodeLod1?: string;
}

export const WILLOWBROOK_ASSETS: Record<WillowbrookAssetKey, WillowbrookAssetSpec> = {
  Willowbrook_Cottage_01: {
    key: "Willowbrook_Cottage_01",
    label: "Small Cottage",
    category: "building",
    lod0Path: "assets/willowbrook/assets/Willowbrook_Cottage_01_LOD0.glb",
    lod1Path: "assets/willowbrook/assets/Willowbrook_Cottage_01_LOD1.glb",
    colliderPath: "assets/willowbrook/colliders/Willowbrook_Cottage_01_COL.glb",
    weight: 4,
    castShadow: true,
    receiveShadow: true,
    lodDistance: 28,
  },
  Willowbrook_Cottage_02: {
    key: "Willowbrook_Cottage_02",
    label: "Medium Cottage",
    category: "building",
    lod0Path: "assets/willowbrook/assets/Willowbrook_Cottage_02_LOD0.glb",
    lod1Path: "assets/willowbrook/assets/Willowbrook_Cottage_02_LOD1.glb",
    colliderPath: "assets/willowbrook/colliders/Willowbrook_Cottage_02_COL.glb",
    weight: 4,
    castShadow: true,
    receiveShadow: true,
    lodDistance: 28,
  },
  Willowbrook_Carpenter_Workshop: {
    key: "Willowbrook_Carpenter_Workshop",
    label: "Carpenter Workshop",
    category: "building",
    lod0Path: "assets/willowbrook/assets/Willowbrook_Carpenter_Workshop_LOD0.glb",
    lod1Path: "assets/willowbrook/assets/Willowbrook_Carpenter_Workshop_LOD1.glb",
    colliderPath: "assets/willowbrook/colliders/Willowbrook_Carpenter_Workshop_COL.glb",
    weight: 4,
    castShadow: true,
    receiveShadow: true,
    lodDistance: 28,
  },
  Willowbrook_Windmill: {
    key: "Willowbrook_Windmill",
    label: "Old Windmill",
    category: "windmill",
    lod0Path: "assets/willowbrook/assets/Willowbrook_Windmill_LOD0.glb",
    lod1Path: "assets/willowbrook/assets/Willowbrook_Windmill_LOD1.glb",
    colliderPath: "assets/willowbrook/colliders/Willowbrook_Windmill_COL.glb",
    weight: 4,
    castShadow: true,
    receiveShadow: true,
    lodDistance: 36,
    rotorNodeLod0: "Windmill_Rotor",
    rotorNodeLod1: "Windmill_Rotor.001",
  },
  Willowbrook_Fence: {
    key: "Willowbrook_Fence",
    label: "Wooden Fence",
    category: "prop",
    lod0Path: "assets/willowbrook/assets/Willowbrook_Fence_LOD0.glb",
    lod1Path: null,
    colliderPath: "assets/willowbrook/colliders/Willowbrook_Fence_COL.glb",
    weight: 1,
    castShadow: true,
    receiveShadow: true,
    lodDistance: 45,
  },
  Willowbrook_Street_Lantern: {
    key: "Willowbrook_Street_Lantern",
    label: "Street Lantern",
    category: "prop",
    lod0Path: "assets/willowbrook/assets/Willowbrook_Street_Lantern_LOD0.glb",
    lod1Path: null,
    colliderPath: "assets/willowbrook/colliders/Willowbrook_Street_Lantern_COL.glb",
    weight: 1,
    castShadow: true,
    receiveShadow: true,
    lodDistance: 45,
  },
  Willowbrook_Crate: {
    key: "Willowbrook_Crate",
    label: "Wooden Crate",
    category: "prop",
    lod0Path: "assets/willowbrook/assets/Willowbrook_Crate_LOD0.glb",
    lod1Path: null,
    colliderPath: "assets/willowbrook/colliders/Willowbrook_Crate_COL.glb",
    weight: 1,
    castShadow: true,
    receiveShadow: true,
    lodDistance: 45,
  },
  Willowbrook_Barrel: {
    key: "Willowbrook_Barrel",
    label: "Wooden Barrel",
    category: "prop",
    lod0Path: "assets/willowbrook/assets/Willowbrook_Barrel_LOD0.glb",
    lod1Path: null,
    colliderPath: "assets/willowbrook/colliders/Willowbrook_Barrel_COL.glb",
    weight: 1,
    castShadow: true,
    receiveShadow: true,
    lodDistance: 45,
  },
  Willowbrook_Bridge_Broken: {
    key: "Willowbrook_Bridge_Broken",
    label: "Broken River Bridge",
    category: "bridge",
    lod0Path: "assets/willowbrook/assets/Willowbrook_Bridge_Broken_LOD0.glb",
    lod1Path: "assets/willowbrook/assets/Willowbrook_Bridge_Broken_LOD1.glb",
    colliderPath: "assets/willowbrook/colliders/Willowbrook_Bridge_Broken_COL.glb",
    weight: 2,
    castShadow: true,
    receiveShadow: true,
    lodDistance: 34,
  },
};

export interface QuestAssetSpec {
  key: QuestAssetKey;
  path: string;
  label: string;
}

export const QUEST_ASSETS: Record<QuestAssetKey, QuestAssetSpec> = {
  Ancient_Magical_Lantern: {
    key: "Ancient_Magical_Lantern",
    path: "assets/quests/Ancient_Magical_Lantern.glb",
    label: "Ancient Magical Lantern",
  },
  Ancient_Magical_Lantern_LOD1: {
    key: "Ancient_Magical_Lantern_LOD1",
    path: "assets/quests/Ancient_Magical_Lantern_LOD1.glb",
    label: "Ancient Magical Lantern LOD1",
  },
  Lantern_Fragment_01: {
    key: "Lantern_Fragment_01",
    path: "assets/quests/Lantern_Fragment_01.glb",
    label: "Lantern Crystal Debris 1",
  },
  Lantern_Fragment_02: {
    key: "Lantern_Fragment_02",
    path: "assets/quests/Lantern_Fragment_02.glb",
    label: "Lantern Crystal Debris 2",
  },
  Lantern_Fragment_03: {
    key: "Lantern_Fragment_03",
    path: "assets/quests/Lantern_Fragment_03.glb",
    label: "Lantern Crystal Debris 3",
  },
  Ancient_Map: {
    key: "Ancient_Map",
    path: "assets/quests/Ancient_Map.glb",
    label: "Old Regional Map",
  },
  Shrine_Puzzle_Mechanism: {
    key: "Shrine_Puzzle_Mechanism",
    path: "assets/quests/Shrine_Puzzle_Mechanism.glb",
    label: "Forgotten Shrine Mechanism",
  },
};

export interface SanctuaryAssetSpec {
  key: SanctuaryAssetKey;
  label: string;
  path: string;
  weight: number;
}

/** Blender 5.0 stylized assets for Deep Silent Pond, Submerged Tunnel & Hidden Sanctuary (streamed on demand). */
export const SANCTUARY_ASSETS: Record<SanctuaryAssetKey, SanctuaryAssetSpec> = {
  Sanctuary_Crystal_Cluster: {
    key: "Sanctuary_Crystal_Cluster",
    label: "Glowing Crystal Cluster",
    path: "assets/sanctuary/Sanctuary_Crystal_Cluster.glb",
    weight: 2,
  },
  Sanctuary_Giant_Mushroom: {
    key: "Sanctuary_Giant_Mushroom",
    label: "Giant Cavern Mushroom",
    path: "assets/sanctuary/Sanctuary_Giant_Mushroom.glb",
    weight: 2,
  },
  Sanctuary_Moonbreath_Mushroom: {
    key: "Sanctuary_Moonbreath_Mushroom",
    label: "Moonbreath Mushroom",
    path: "assets/sanctuary/Sanctuary_Moonbreath_Mushroom.glb",
    weight: 1,
  },
  Sanctuary_Glowing_Flower: {
    key: "Sanctuary_Glowing_Flower",
    label: "Luminous Cavern Flower",
    path: "assets/sanctuary/Sanctuary_Glowing_Flower.glb",
    weight: 1,
  },
  Sanctuary_Stalactite: {
    key: "Sanctuary_Stalactite",
    label: "Cavern Stalactite Spire",
    path: "assets/sanctuary/Sanctuary_Stalactite.glb",
    weight: 1,
  },
  Sanctuary_Cave_Rock: {
    key: "Sanctuary_Cave_Rock",
    label: "Mossy Cavern Rock",
    path: "assets/sanctuary/Sanctuary_Cave_Rock.glb",
    weight: 1,
  },
  Sanctuary_Stone_Bridge: {
    key: "Sanctuary_Stone_Bridge",
    label: "Ancient Sanctuary Bridge",
    path: "assets/sanctuary/Sanctuary_Stone_Bridge.glb",
    weight: 2,
  },
  Sanctuary_Stone_Bridge_COL: {
    key: "Sanctuary_Stone_Bridge_COL",
    label: "Ancient Sanctuary Bridge Collider",
    path: "assets/sanctuary/Sanctuary_Stone_Bridge_COL.glb",
    weight: 1,
  },
  Sanctuary_Ruin_Arch: {
    key: "Sanctuary_Ruin_Arch",
    label: "Ancient Sanctuary Ruin Arch",
    path: "assets/sanctuary/Sanctuary_Ruin_Arch.glb",
    weight: 1,
  },
  Sanctuary_Fish: {
    key: "Sanctuary_Fish",
    label: "Stylized Freshwater Fish",
    path: "assets/sanctuary/Sanctuary_Fish.glb",
    weight: 1,
  },
  Sanctuary_Activation_Stone: {
    key: "Sanctuary_Activation_Stone",
    label: "Ancient Moonbreath Stone",
    path: "assets/sanctuary/Sanctuary_Activation_Stone.glb",
    weight: 1,
  },
  Willowbrook_Cave_Entrance: {
    key: "Willowbrook_Cave_Entrance",
    label: "Underwater Cave Archway",
    path: "assets/sanctuary/Willowbrook_Cave_Entrance_LOD0.glb",
    weight: 2,
  },
};

export interface NpcAssetSpec {
  key: NpcAssetKey;
  path: string;
  label: string;
  verifiedClips: readonly string[];
}

export const NPC_ASSETS: Record<NpcAssetKey, NpcAssetSpec> = {
  Elder_Rowan: {
    key: "Elder_Rowan",
    path: "assets/characters/Elder_Rowan.glb",
    label: "Elder Rowan",
    verifiedClips: ["Idle", "Walk", "Talk", "Wave", "Interact"],
  },
  Lumi: {
    key: "Lumi",
    path: "assets/characters/Lumi.glb",
    label: "Lumi",
    verifiedClips: ["Hover", "Fly", "Talk", "Excited"],
  },
};

export interface WildlifeAssetSpec {
  key: WildlifeSpeciesKey;
  nearPath: string;
  farPath: string;
  lodFarStartM: number;
  lodNearReturnM: number;
  verifiedClips: readonly string[];
  idleClip: string;
  moveClip: string | null;
}

export const WILDLIFE_ASSETS: Record<WildlifeSpeciesKey, WildlifeAssetSpec> = {
  Bluebird: {
    key: "Bluebird",
    nearPath: "assets/wildlife/Bluebird.glb",
    farPath: "assets/wildlife/Bluebird_LOD1.glb",
    lodFarStartM: 12,
    lodNearReturnM: 9.5,
    verifiedClips: ["PerchIdle", "Fly", "Glide", "Takeoff", "Land", "Peck", "LookAround"],
    idleClip: "PerchIdle",
    moveClip: "Fly",
  },
  Butterfly: {
    key: "Butterfly",
    nearPath: "assets/wildlife/Butterfly.glb",
    farPath: "assets/wildlife/Butterfly_LOD1.glb",
    lodFarStartM: 6,
    lodNearReturnM: 4.5,
    verifiedClips: ["Fly", "Flutter", "Rest", "Takeoff", "Land"],
    idleClip: "Rest",
    moveClip: "Fly",
  },
  Deer: {
    key: "Deer",
    nearPath: "assets/wildlife/Deer.glb",
    farPath: "assets/wildlife/Deer_LOD1.glb",
    lodFarStartM: 18,
    lodNearReturnM: 14,
    verifiedClips: ["Idle", "Walk", "Run", "Graze", "Alert", "EarTwitch"],
    idleClip: "Graze",
    moveClip: "Walk",
  },
  Rabbit: {
    key: "Rabbit",
    nearPath: "assets/wildlife/Rabbit.glb",
    farPath: "assets/wildlife/Rabbit_LOD1.glb",
    lodFarStartM: 11,
    lodNearReturnM: 8.5,
    verifiedClips: ["Idle", "Hop", "Run", "Forage", "Alert", "EarTwitch"],
    idleClip: "Forage",
    moveClip: "Hop",
  },
  Squirrel: {
    key: "Squirrel",
    nearPath: "assets/wildlife/Squirrel.glb",
    farPath: "assets/wildlife/Squirrel_LOD1.glb",
    lodFarStartM: 11,
    lodNearReturnM: 8.5,
    verifiedClips: ["Idle", "Walk", "Bound", "Nibble", "Sniff", "Alert"],
    idleClip: "Nibble",
    moveClip: "Bound",
  },
  Owl: {
    key: "Owl",
    nearPath: "assets/wildlife/Owl.glb",
    farPath: "assets/wildlife/Owl_LOD1.glb",
    lodFarStartM: 14,
    lodNearReturnM: 11,
    verifiedClips: ["PerchIdle", "LookAround", "HeadTilt", "Hoot", "WingStretch", "Hop"],
    idleClip: "PerchIdle",
    moveClip: null, // Folded-wing mesh: perch/hop animations only, NEVER forced flight
  },
};

/** Deferred Mission 02+ asset catalog (never loaded in Mission 01). */
export const DEFERRED_FUTURE_MISSION_ASSETS = [
  { id: "willowbrook_bridge_repaired", planned: "Mission 03", source: "Willowbrook_Bridge_Repaired_LOD0.glb" },
  { id: "repair_materials", planned: "Mission 02–03", source: "Repair_{Wood_Bundle,Plank,Rope_Coil,Iron_Fittings,Lever}.glb" },
  { id: "willowbrook_cave_entrance", planned: "Future Region", source: "Willowbrook_Cave_Entrance_LOD0.glb" },
] as const;

export const KIRO_REGISTRY_SUMMARY: {
  path: string;
  scale: number;
  verifiedClips: readonly KiroClipName[];
} = {
  path: "assets/characters/Kiro.glb",
  scale: 1.26,
  verifiedClips: [
    "Idle",
    "Walk",
    "Run",
    "Jump",
    "Fall",
    "Land",
    "FallFlat",
    "InjuredIdle",
    "Victory",
    "Climb",
    "FreehangClimb",
    "RopeClimb",
    "Fly",
    "Slide",
    "Interact",
    "HitReaction",
    "GetUp",
    "HangIdle",
    "CrouchIdle",
    "CrouchWalk",
    "RunToDive",
    "TreadingWater",
    "Swimming",
  ],
};
