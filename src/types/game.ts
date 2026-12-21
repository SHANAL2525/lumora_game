export type Vec3Tuple = [number, number, number];

export type ActiveWorldMode = "willowbrook" | "skyway";

export type GameMode =
  | "loading"
  | "title"
  | "playing"
  | "paused"
  | "dialogue"
  | "inspect"
  | "map"
  | "completed"
  | "unsupported";

export type QualityPreset = "auto" | "low" | "medium" | "high" | "ultra";
export type ResolvedQuality = "low" | "medium" | "high" | "ultra";
export type ShadowQualityOption = "auto" | "off" | "low" | "medium" | "high";
export type HintTextSize = "normal" | "large";
export type BreathAccessibilityMode = "standard" | "extended" | "unlimited";

export type KiroClipName =
  | "Idle"
  | "Walk"
  | "Run"
  | "Jump"
  | "Fall"
  | "Land"
  | "FallFlat"
  | "InjuredIdle"
  | "Victory"
  | "Climb"
  | "FreehangClimb"
  | "RopeClimb"
  | "Fly"
  | "Slide"
  | "Interact"
  | "HitReaction"
  | "GetUp"
  | "HangIdle"
  | "CrouchIdle"
  | "CrouchWalk"
  | "RunToDive"
  | "TreadingWater"
  | "Swimming";

export type EnvironmentAssetKey =
  | "01_Island_Large"
  | "02_Island_Medium"
  | "03_Island_Small"
  | "04_Ramp"
  | "05_Cliff"
  | "06_Tree_Amber"
  | "07_Bush"
  | "08_Rope_Bridge"
  | "09_Coin"
  | "10_Exit_Portal";

export type WillowbrookAssetKey =
  | "Willowbrook_Cottage_01"
  | "Willowbrook_Cottage_02"
  | "Willowbrook_Carpenter_Workshop"
  | "Willowbrook_Windmill"
  | "Willowbrook_Fence"
  | "Willowbrook_Street_Lantern"
  | "Willowbrook_Crate"
  | "Willowbrook_Barrel"
  | "Willowbrook_Bridge_Broken";

export type QuestAssetKey =
  | "Ancient_Magical_Lantern"
  | "Ancient_Magical_Lantern_LOD1"
  | "Lantern_Fragment_01"
  | "Lantern_Fragment_02"
  | "Lantern_Fragment_03"
  | "Ancient_Map"
  | "Shrine_Puzzle_Mechanism";

export type SanctuaryAssetKey =
  | "Sanctuary_Crystal_Cluster"
  | "Sanctuary_Giant_Mushroom"
  | "Sanctuary_Moonbreath_Mushroom"
  | "Sanctuary_Glowing_Flower"
  | "Sanctuary_Stalactite"
  | "Sanctuary_Cave_Rock"
  | "Sanctuary_Stone_Bridge"
  | "Sanctuary_Stone_Bridge_COL"
  | "Sanctuary_Ruin_Arch"
  | "Sanctuary_Fish"
  | "Sanctuary_Activation_Stone"
  | "Willowbrook_Cave_Entrance";

export type MalibanProductId =
  | "gold_marie"
  | "real_chocolate_cream"
  | "fresh_milk"
  | "gift_selection"
  | "classique_tin";

export type MalibanPropId = "delivery_crate" | "product_display";

export type MalibanCollectibleAvailability =
  | "always"
  | "trail_open"
  | "after_lumi_awakened";

export interface MalibanProductCatalogItem {
  id: MalibanProductId;
  displayName: string;
  shortTitle: string;
  rarity: "standard" | "rare";
  modelPath: string;
  lodPath: string;
  previewPath: string;
  worldScale: number;
  tiltX: number;
  shelfScale: number;
  description: string;
  undiscoveredHint: string;
  trianglesMain: number;
  trianglesLod: number;
}

export interface MalibanCollectibleDefinition {
  id: string;
  productId: MalibanProductId;
  productName: string;
  area: string;
  position: Vec3Tuple;
  rotationY: number;
  tiltX?: number;
  scale?: number;
  rarity: "standard" | "rare";
  availability: MalibanCollectibleAvailability;
  discoveryHint: string;
  /** Optional wooden crate prop supporting this collectible flush on top */
  supportCrate?: {
    position: Vec3Tuple;
    rotationY: number;
    scale?: number;
  };
}

export interface MalibanCollectionSaveState {
  collectedIds: string[];
  discoveredProducts: MalibanProductId[];
  lastCollectedId: string | null;
  updatedAtIso: string;
}

export interface MalibanProductCollectionSummary {
  product: MalibanProductCatalogItem;
  collectedCount: number;
  totalInWorld: number;
  discovered: boolean;
  locations: {
    id: string;
    area: string;
    hint: string;
    collected: boolean;
    available: boolean;
  }[];
}

export interface MalibanCollectionSnapshot {
  totalCollected: number;
  totalCollectibles: number;
  discoveredProductCount: number;
  totalProductCategories: number;
  products: MalibanProductCollectionSummary[];
}

export type HintAssistanceMode = "minimal" | "guided" | "direct";

export type NpcAssetKey = "Elder_Rowan" | "Lumi";

export type WildlifeSpeciesKey =
  | "Bluebird"
  | "Butterfly"
  | "Deer"
  | "Rabbit"
  | "Squirrel"
  | "Owl";

export type TreeVarietyKey =
  | "Tree_Emerald"
  | "Tree_Blossom"
  | "Tree_Golden_Umbrella"
  | "Tree_Moonwillow"
  | "Tree_Cloudpine"
  | "06_Tree_Amber";

export type BushVarietyKey = "Bush_Emerald" | "Bush_Berry" | "Bush_Blossom";

export type FlowerVarietyKey =
  | "Flower_Daisy"
  | "Flower_Sunburst"
  | "Flower_Lavender"
  | "Flower_Azure";

export type MushroomVarietyKey =
  | "Mushroom_Red"
  | "Mushroom_Golden"
  | "Mushroom_Amethyst"
  | "Mushroom_Cluster";

export type GroundPlantVarietyKey = "Plant_Fern" | "Plant_Broadleaf" | "Plant_Grass_Tuft";

export type VegetationAssetKey =
  | Exclude<TreeVarietyKey, "06_Tree_Amber">
  | BushVarietyKey
  | FlowerVarietyKey
  | MushroomVarietyKey
  | GroundPlantVarietyKey
  | "Plant_Hanging_Vine";

export type ControlAction =
  | "moveForward"
  | "moveBackward"
  | "moveLeft"
  | "moveRight"
  | "jump"
  | "run"
  | "crouch"
  | "interact"
  | "dive"
  | "ascend"
  | "pause";

export interface KeyBindingSlot {
  primary: string;
  secondary?: string;
}

export type KeyBindings = Record<ControlAction, KeyBindingSlot>;

export interface MobileControlSettings {
  joystickSize: number; // 0.75 - 1.35
  joystickOpacity: number; // 0.35 - 1.0
  touchSensitivity: number; // 0.4 - 2.2
  leftHanded: boolean;
  showOnDesktop: boolean;
}

export interface GraphicsAdvancedSettings {
  renderScale: number; // 0.65 - 1.25 multiplier
  shadowQuality: ShadowQualityOption;
  vegetationDensity: number; // 0.25 - 1.35 multiplier
  viewDistance: number; // 0.65 - 1.35 multiplier
  fogEnabled: boolean;
  bloomEnabled: boolean;
  dofEnabled: boolean;
  motionBlurEnabled: boolean; // Optional, OFF by default
  reducedMotion: boolean;
}

export interface UserSettings {
  quality: QualityPreset;
  graphics: GraphicsAdvancedSettings;
  cameraSensitivity: number;
  cameraSensitivityX: number;
  cameraSensitivityY: number;
  invertY: boolean;
  muted: boolean;
  volume: number;
  hintTextSize: HintTextSize;
  hintAssistance: HintAssistanceMode;
  companionHints: boolean;
  breathAccessibility: BreathAccessibilityMode;
  keyBindings: KeyBindings;
  mobile: MobileControlSettings;
}

export type ObjectiveStatus =
  | "available"
  | "active"
  | "objective_complete"
  | "ready_to_resolve"
  | "complete";

export interface MissionObjectiveState {
  id: string;
  title: string;
  detail: string;
  status: ObjectiveStatus;
}

export interface Mission01Flags {
  // Part 01 — The Morning the Light Changed (Redesigned Emotional Opening)
  openingCinematicSeen: boolean;
  enteredVillageSquare: boolean;
  visitedOverlook: boolean;
  rowanMorningSpoken: boolean;
  villageLanternInvestigated: boolean;
  villageReflectorFound: boolean;
  villageLanternRestored: boolean;
  glimmerDiscovered: boolean;
  glimmerInspected: boolean;
  part01Complete: boolean;
  // Part 02 — The Mysterious Trail
  trailLandmark1Reached: boolean;
  trailObstaclePassed: boolean;
  clearingEntered: boolean;
  // Part 03 — The Forgotten Lantern & Rescue of the Lost Light
  lanternShellExamined: boolean;
  lanternPulseTriggered: boolean;
  lumiRescueRequested: boolean;
  // Area 1 & Hidden Sanctuary — Deep Silent Pond, Moonbreath Quest & Submerged Cavern
  pondLightstoneActivated: boolean;
  moonbreathStoneInspected: boolean;
  moonbreathMushroomsFound: string[];
  moonbreathStoneActivated: boolean;
  sanctuaryPassageDiscovered: boolean;
  sanctuaryDiscovered: boolean;
  sanctuaryLightstoneActivated: boolean;
  sanctuaryPedestalDiscovered: boolean;
  sanctuaryMechanismExamined: boolean;
  sanctuaryConduit1Active: boolean;
  sanctuaryCluesFound: string[];
  sanctuaryConduit2Active: boolean;
  sanctuaryConduit3Active: boolean;
  sanctuaryAwakened: boolean;
  sanctuaryPuzzleSolved: boolean;
  sanctuaryShortcutUnlocked: boolean;
  fragmentSanctuaryFound: boolean;
  /** Legacy alias kept synced with fragmentSanctuaryFound for backward save compatibility */
  fragmentPondFound: boolean;
  // Fragment 02 — The Whispering Grove
  groveObstructionCleared: boolean;
  fragmentGroveFound: boolean;
  // Fragment 03 — The Forgotten Shrine
  shrineSolved: boolean;
  fragmentShrineFound: boolean;
  // Emotional Check-Ins & Finale Restoration
  lumiCheckIn1Seen: boolean;
  lumiCheckIn2Seen: boolean;
  lumiReturnAllThreeDialogueSeen: boolean;
  fragmentsPlacedCount: number;
  // Part 04 — The Awakening of Lumi & Return to Willowbrook
  lumiAwakened: boolean;
  lumiCompanionActive: boolean;
  lumiReturnBarksSeen: string[];
  returnedToVillage: boolean;
  // Part 05 — The Elder's Wisdom
  rowanSpoken: boolean;
  // Part 06 — The Journey Begins
  mapExamined: boolean;
  journalUnlocked: boolean;
  officialCheckpointActivated: boolean;
  mission01Complete: boolean;
  bridgeVisited: boolean;
  // UX
  tutorialDismissed: boolean;
}

export interface Mission01SaveState {
  missionId: "mission_01_a_new_beginning";
  activePart: number;
  currentObjectiveId: string;
  objectives: Record<string, ObjectiveStatus>;
  flags: Mission01Flags;
  activeLightstoneId: string;
  lastValidSpawn: {
    position: Vec3Tuple;
    facingY: number;
  };
  playTimeSeconds: number;
  updatedAtIso: string;
}

export interface StorageWriteResult {
  ok: boolean;
  error?: string;
}

export interface DialogueLine {
  speaker: "Kiro" | "Lumi" | "Elder Rowan";
  portrait: "kiro" | "lumi" | "rowan";
  text: string;
  lumiAnim?: "Hover" | "Talk" | "Excited";
  rowanAnim?: "Idle" | "Talk" | "Wave" | "Interact";
}

export interface JournalEntry {
  id: string;
  title: string;
  body: string;
  unlocked: boolean;
}

export type MissionTaskStatus = "active" | "remaining" | "complete";

export interface MissionTaskSubItem {
  label: string;
  done: boolean;
  detail?: string;
}

export interface MissionTaskItem {
  id: string;
  title: string;
  detail: string;
  area: string;
  status: MissionTaskStatus;
  progressText?: string;
  subtasks?: MissionTaskSubItem[];
}

export interface CustomMapMarker {
  /** 2D map coordinate X (within mapBounds) */
  mapX: number;
  /** 2D map coordinate Z (within mapBounds) */
  mapZ: number;
  /** Live 3D world position for beam & directional HUD marker */
  worldPos: Vec3Tuple;
  label: string;
  landmarkId?: string;
}

export interface MissionTaskBoard {
  chapterLabel: string;
  activePart: number;
  activeAreaLabel: string;
  missionComplete: boolean;
  nextTask: MissionTaskItem;
  remainingTasks: MissionTaskItem[];
  completedTasks: MissionTaskItem[];
  optionalDiscoveries: { id: string; label: string; area: string; done: boolean }[];
  completedCount: number;
  totalCount: number;
}

export interface TerrainPlacement {
  id: string;
  asset:
    | "01_Island_Large"
    | "02_Island_Medium"
    | "03_Island_Small"
    | "04_Ramp"
    | "05_Cliff"
    | "08_Rope_Bridge";
  position: Vec3Tuple;
  rotationY?: number;
  scale?: Vec3Tuple;
  bridgeGuards?: boolean;
  climbable?: boolean;
  decorativeOnly?: boolean;
}

export interface PropInstancePlacement {
  position: Vec3Tuple;
  rotationY?: number;
  scale?: number;
  variety?: TreeVarietyKey | BushVarietyKey;
}

export interface VinePlacement {
  position: Vec3Tuple;
  rotationY?: number;
  scale?: number;
}

export interface CoinPlacement {
  id: string;
  position: Vec3Tuple;
}

export interface CheckpointPlacement {
  id: string;
  name: string;
  position: Vec3Tuple;
  spawnOffset?: Vec3Tuple;
  facingY?: number;
}

export interface ClimbVolumeDefinition {
  id: string;
  position: Vec3Tuple;
  halfExtents: Vec3Tuple;
  facingNormal: Vec3Tuple;
  topY: number;
}

export interface PortalPlacement {
  position: Vec3Tuple;
  rotationY?: number;
  scale?: number;
}

export interface WaterfallPlacement {
  id: string;
  position: Vec3Tuple;
  rotationY?: number;
  width: number;
  height: number;
  poolRadius?: number;
}

export interface ExclusionZone {
  x: number;
  z: number;
  radius?: number;
  halfX?: number;
  halfZ?: number;
}

export interface LevelDefinition {
  id: number;
  slug: string;
  name: string;
  chapter: string;
  storyIntro: string;
  storyComplete: string;
  spawn: {
    position: Vec3Tuple;
    facingY: number;
  };
  fallResetY: number;
  starThresholds: [number, number, number];
  sky: {
    zenithColor: string;
    horizonColor: string;
    bottomColor: string;
    sunDirection: Vec3Tuple;
    fogColor: string;
    fogNear: number;
    fogFar: number;
  };
  terrain: TerrainPlacement[];
  trees: PropInstancePlacement[];
  bushes: PropInstancePlacement[];
  coins: CoinPlacement[];
  checkpoints: CheckpointPlacement[];
  climbVolumes: ClimbVolumeDefinition[];
  portal: PortalPlacement;
  waterfalls?: WaterfallPlacement[];
  hangingVines?: VinePlacement[];
  grassExclusions?: ExclusionZone[];
}

export interface LevelProgress {
  completed: boolean;
  bestCoins: number;
  totalCoins: number;
  bestStars: number;
  bestTimeSeconds: number | null;
}

export interface SaveData {
  version: number;
  unlockedLevel: number;
  settings: UserSettings;
  levels: Record<number, LevelProgress>;
  mission01: Mission01SaveState | null;
  malibanCollection: MalibanCollectionSaveState;
}

export interface InputSnapshot {
  moveX: number;
  moveY: number;
  run: boolean;
  jumpHeld: boolean;
  jumpPressed: boolean;
  diveHeld: boolean;
  ascendHeld: boolean;
  interactPressed: boolean;
  crouchTogglePressed: boolean;
  slidePressed: boolean;
  pausePressed: boolean;
  freeCamTogglePressed: boolean;
  freeCamUp: boolean;
  freeCamDown: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
  lookSource: "pointerLock" | "drag" | "touch" | "none";
  zoomDelta: number;
  usingTouch: boolean;
  pointerLocked: boolean;
}

export interface InteractionPrompt {
  label: string;
  actionHint: string;
  kind:
    | "checkpoint"
    | "portal"
    | "climb"
    | "glimmer"
    | "lantern"
    | "village_lantern"
    | "lumi"
    | "rowan"
    | "map"
    | "boundary"
    | "mushroom"
    | "stone"
    | "fragment"
    | "grove"
    | "shrine"
    | "maliban";
}

export interface BreathHudSnapshot {
  visible: boolean;
  breathRatio: number; // 0..1
  breathSeconds: number;
  maxBreathSeconds: number;
  unlimitedNormalBreath: boolean;
  moonbreathActive: boolean;
  moonbreathSeconds: number;
  maxMoonbreathSeconds: number;
  headSubmerged: boolean;
  inSwimWater: boolean;
  warningLevel: "none" | "low" | "critical";
}

export interface TutorialHint {
  id: string;
  title: string;
  body: string;
}

export interface DebugMetrics {
  worldMode: ActiveWorldMode;
  fps: number;
  frameTimeMs: number;
  p50FrameMs: number;
  p95FrameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  loadedBytes: number;
  qualityPreset: QualityPreset;
  resolvedQuality: ResolvedQuality;
  pixelRatio: number;
  bloomEnabled: boolean;
  dofEnabled: boolean;
  motionBlurEnabled: boolean;
  playerState: string;
  activeClip: KiroClipName;
  locomotionPlaybackRate: number;
  achievedSpeed: number;
  requestedSpeed: number;
  footGroundOffset: number;
  grounded: boolean;
  coyoteTimer: number;
  velocity: Vec3Tuple;
  position: Vec3Tuple;
  colliderCount: number;
  billboardedTrees: number;
  instancedTrees: number;
  buildingsLod0: number;
  buildingsLod1: number;
  wildlifeNearLod: number;
  wildlifeFarLod: number;
  freeCamActive: boolean;
  freeCamSpeed: number;
  cameraPos: Vec3Tuple;
  activeGrassInstances: number;
  activeFlowerInstances: number;
  activeFloraInstances: number;
  activeVines: number;
  activeWildlife: number;
  activeParticles: number;
  activeShadowCasters: number;
  pointerLocked: boolean;
  physicsSteps: number;
  objectiveId: string;
  inWater: boolean;
  headSubmerged: boolean;
  cameraUnderwater: boolean;
  breathSeconds: number;
  moonbreathSeconds: number;
  activeFish: number;
  activeRegion: "exterior" | "tunnel" | "sanctuary";
  sanctuaryLoaded: boolean;
}

export interface CompletionSummary {
  levelId: number;
  levelName: string;
  coinsCollected: number;
  totalCoins: number;
  stars: number;
  elapsedSeconds: number;
  isNewBest: boolean;
  storyComplete: string;
}
