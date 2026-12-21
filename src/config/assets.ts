import type {
  EnvironmentAssetKey,
  KiroClipName,
  VegetationAssetKey,
} from "../types/game";

export const KIRO_ASSET_PATH = "assets/characters/Kiro.glb";

export const KIRO_EXTRA_FBX_ANIMATIONS: {
  clipName: KiroClipName;
  path: string;
  stripHorizontalRootMotion: boolean;
  hipsVerticalBiasM: number;
  clampVerticalDeltaM?: [number, number];
}[] = [
  {
    clipName: "RunToDive",
    path: "assets/animations/Run_To_Dive.fbx",
    stripHorizontalRootMotion: true,
    hipsVerticalBiasM: 0.0,
    clampVerticalDeltaM: [-0.36, 0.22],
  },
  {
    clipName: "TreadingWater",
    path: "assets/animations/Treading_Water.fbx",
    stripHorizontalRootMotion: true,
    hipsVerticalBiasM: 0.0,
    clampVerticalDeltaM: [-0.14, 0.14],
  },
  {
    clipName: "Swimming",
    path: "assets/animations/Swimming.fbx",
    stripHorizontalRootMotion: true,
    hipsVerticalBiasM: 0.12,
    clampVerticalDeltaM: [-0.18, 0.18],
  },
];

export const KIRO_EXPECTED_ANIMATIONS: readonly KiroClipName[] = [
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
] as const;

/** Clips whose Mixamo hips bone carries baked displacement that must be controlled in code. */
export const KIRO_ROOT_MOTION_CLIPS: ReadonlySet<KiroClipName> = new Set([
  "Slide",
  "Climb",
  "RopeClimb",
  "FreehangClimb",
  "FallFlat",
  "GetUp",
  "HitReaction",
  "Jump",
  "Land",
  "RunToDive",
  "TreadingWater",
  "Swimming",
]);

export interface EnvAssetConfig {
  key: EnvironmentAssetKey;
  visualPath: string;
  colliderPath: string | null;
  weight: number;
  castShadow: boolean;
  receiveShadow: boolean;
}

export interface TreeBillboardSpec {
  texturePath: string;
  width: number;
  height: number;
  centerY: number;
}

export interface VegetationAssetConfig {
  key: VegetationAssetKey;
  category: "tree" | "bush" | "flower" | "mushroom" | "plant" | "vine";
  visualPath: string;
  weight: number;
  castShadow: boolean;
  receiveShadow: boolean;
  billboard?: TreeBillboardSpec;
}

export const ENVIRONMENT_ASSETS: Record<EnvironmentAssetKey, EnvAssetConfig> = {
  "01_Island_Large": {
    key: "01_Island_Large",
    visualPath: "assets/environment/assets/01_Island_Large.glb",
    colliderPath: "assets/environment/colliders/01_Island_Large_COL.glb",
    weight: 4,
    castShadow: true,
    receiveShadow: true,
  },
  "02_Island_Medium": {
    key: "02_Island_Medium",
    visualPath: "assets/environment/assets/02_Island_Medium.glb",
    colliderPath: "assets/environment/colliders/02_Island_Medium_COL.glb",
    weight: 3,
    castShadow: true,
    receiveShadow: true,
  },
  "03_Island_Small": {
    key: "03_Island_Small",
    visualPath: "assets/environment/assets/03_Island_Small.glb",
    colliderPath: "assets/environment/colliders/03_Island_Small_COL.glb",
    weight: 3,
    castShadow: true,
    receiveShadow: true,
  },
  "04_Ramp": {
    key: "04_Ramp",
    visualPath: "assets/environment/assets/04_Ramp.glb",
    colliderPath: "assets/environment/colliders/04_Ramp_COL.glb",
    weight: 2,
    castShadow: true,
    receiveShadow: true,
  },
  "05_Cliff": {
    key: "05_Cliff",
    visualPath: "assets/environment/assets/05_Cliff.glb",
    colliderPath: "assets/environment/colliders/05_Cliff_COL.glb",
    weight: 3,
    castShadow: true,
    receiveShadow: true,
  },
  "06_Tree_Amber": {
    key: "06_Tree_Amber",
    visualPath: "assets/environment/assets/06_Tree_Amber.glb",
    colliderPath: null,
    weight: 4,
    castShadow: true,
    receiveShadow: true,
  },
  "07_Bush": {
    key: "07_Bush",
    visualPath: "assets/environment/assets/07_Bush.glb",
    colliderPath: null,
    weight: 3,
    castShadow: false,
    receiveShadow: true,
  },
  "08_Rope_Bridge": {
    key: "08_Rope_Bridge",
    visualPath: "assets/environment/assets/08_Rope_Bridge.glb",
    colliderPath: "assets/environment/colliders/08_Rope_Bridge_COL.glb",
    weight: 5,
    castShadow: true,
    receiveShadow: true,
  },
  "09_Coin": {
    key: "09_Coin",
    visualPath: "assets/environment/assets/09_Coin.glb",
    colliderPath: null,
    weight: 4,
    castShadow: false,
    receiveShadow: false,
  },
  "10_Exit_Portal": {
    key: "10_Exit_Portal",
    visualPath: "assets/environment/assets/10_Exit_Portal.glb",
    colliderPath: null,
    weight: 5,
    castShadow: true,
    receiveShadow: true,
  },
};

/** All 20 stylized models + 5 transparent tree billboards from Lumora_Vegetation_Pack. */
export const VEGETATION_ASSETS: Record<VegetationAssetKey, VegetationAssetConfig> = {
  Tree_Emerald: {
    key: "Tree_Emerald",
    category: "tree",
    visualPath: "assets/environment/vegetation/assets/Tree_Emerald.glb",
    weight: 2,
    castShadow: true,
    receiveShadow: true,
    billboard: {
      texturePath: "assets/environment/vegetation/billboards/Tree_Emerald.png",
      width: 2.641,
      height: 3.5213,
      centerY: 1.6198,
    },
  },
  Tree_Blossom: {
    key: "Tree_Blossom",
    category: "tree",
    visualPath: "assets/environment/vegetation/assets/Tree_Blossom.glb",
    weight: 2,
    castShadow: true,
    receiveShadow: true,
    billboard: {
      texturePath: "assets/environment/vegetation/billboards/Tree_Blossom.png",
      width: 2.641,
      height: 3.5213,
      centerY: 1.6198,
    },
  },
  Tree_Golden_Umbrella: {
    key: "Tree_Golden_Umbrella",
    category: "tree",
    visualPath: "assets/environment/vegetation/assets/Tree_Golden_Umbrella.glb",
    weight: 2,
    castShadow: true,
    receiveShadow: true,
    billboard: {
      texturePath: "assets/environment/vegetation/billboards/Tree_Golden_Umbrella.png",
      width: 2.5179,
      height: 3.3572,
      centerY: 1.4548,
    },
  },
  Tree_Moonwillow: {
    key: "Tree_Moonwillow",
    category: "tree",
    visualPath: "assets/environment/vegetation/assets/Tree_Moonwillow.glb",
    weight: 2,
    castShadow: true,
    receiveShadow: true,
    billboard: {
      texturePath: "assets/environment/vegetation/billboards/Tree_Moonwillow.png",
      width: 2.5471,
      height: 3.3961,
      centerY: 1.4598,
    },
  },
  Tree_Cloudpine: {
    key: "Tree_Cloudpine",
    category: "tree",
    visualPath: "assets/environment/vegetation/assets/Tree_Cloudpine.glb",
    weight: 2,
    castShadow: true,
    receiveShadow: true,
    billboard: {
      texturePath: "assets/environment/vegetation/billboards/Tree_Cloudpine.png",
      width: 2.6329,
      height: 3.5105,
      centerY: 1.6148,
    },
  },
  Bush_Emerald: {
    key: "Bush_Emerald",
    category: "bush",
    visualPath: "assets/environment/vegetation/assets/Bush_Emerald.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
  Bush_Berry: {
    key: "Bush_Berry",
    category: "bush",
    visualPath: "assets/environment/vegetation/assets/Bush_Berry.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
  Bush_Blossom: {
    key: "Bush_Blossom",
    category: "bush",
    visualPath: "assets/environment/vegetation/assets/Bush_Blossom.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
  Flower_Daisy: {
    key: "Flower_Daisy",
    category: "flower",
    visualPath: "assets/environment/vegetation/assets/Flower_Daisy.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
  Flower_Sunburst: {
    key: "Flower_Sunburst",
    category: "flower",
    visualPath: "assets/environment/vegetation/assets/Flower_Sunburst.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
  Flower_Lavender: {
    key: "Flower_Lavender",
    category: "flower",
    visualPath: "assets/environment/vegetation/assets/Flower_Lavender.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
  Flower_Azure: {
    key: "Flower_Azure",
    category: "flower",
    visualPath: "assets/environment/vegetation/assets/Flower_Azure.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
  Mushroom_Red: {
    key: "Mushroom_Red",
    category: "mushroom",
    visualPath: "assets/environment/vegetation/assets/Mushroom_Red.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
  Mushroom_Golden: {
    key: "Mushroom_Golden",
    category: "mushroom",
    visualPath: "assets/environment/vegetation/assets/Mushroom_Golden.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
  Mushroom_Amethyst: {
    key: "Mushroom_Amethyst",
    category: "mushroom",
    visualPath: "assets/environment/vegetation/assets/Mushroom_Amethyst.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
  Mushroom_Cluster: {
    key: "Mushroom_Cluster",
    category: "mushroom",
    visualPath: "assets/environment/vegetation/assets/Mushroom_Cluster.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
  Plant_Fern: {
    key: "Plant_Fern",
    category: "plant",
    visualPath: "assets/environment/vegetation/assets/Plant_Fern.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
  Plant_Broadleaf: {
    key: "Plant_Broadleaf",
    category: "plant",
    visualPath: "assets/environment/vegetation/assets/Plant_Broadleaf.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
  Plant_Grass_Tuft: {
    key: "Plant_Grass_Tuft",
    category: "plant",
    visualPath: "assets/environment/vegetation/assets/Plant_Grass_Tuft.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
  Plant_Hanging_Vine: {
    key: "Plant_Hanging_Vine",
    category: "vine",
    visualPath: "assets/environment/vegetation/assets/Plant_Hanging_Vine.glb",
    weight: 1,
    castShadow: false,
    receiveShadow: true,
  },
};

export const KIRO_LOAD_WEIGHT = 42;
