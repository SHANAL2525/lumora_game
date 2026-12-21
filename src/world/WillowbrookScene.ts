import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { WILLOWBROOK_ASSETS } from "../config/assetRegistry";
import {
  buildMission01Definition,
  type Mission01Definition,
} from "../config/missions/mission01";
import type { AssetManager } from "../engine/AssetManager";
import type { FootstepSurface } from "../engine/AudioManager";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { QualityProfile } from "../engine/QualityManager";
import type { InteractionPrompt, MalibanCollectionSaveState } from "../types/game";
import { AncientLanternSite } from "./AncientLanternSite";
import { ElderRowanNpc } from "./ElderRowanNpc";
import { FishSchoolSystem } from "./FishSchoolSystem";
import { ForgottenShrineSite } from "./ForgottenShrineSite";
import { GlimmerBeacon } from "./GlimmerBeacon";
import { GrassSystem } from "./GrassSystem";
import { HiddenSanctuarySystem, type SanctuarySyncState } from "./HiddenSanctuarySystem";
import { LightstoneCheckpoint } from "./LightstoneCheckpoint";
import { LumiCompanion } from "./LumiCompanion";
import { MalibanCollectibleSystem } from "./MalibanCollectibleSystem";
import { SilentPondQuest } from "./SilentPondQuest";
import { SubmergedTunnelSystem } from "./SubmergedTunnelSystem";
import { VillageLanternPuzzle } from "./VillageLanternPuzzle";
import { WaterVolumeSystem } from "./WaterVolumeSystem";
import { WhisperingGroveSite } from "./WhisperingGroveSite";
import { createSoftOrbTexture } from "./ParticleTexture";
import { WILLOWBROOK_TWILIGHT_DAWN } from "../rendering/AtmospherePresets";
import { DynamicLightPool, type DynamicLightSource } from "../rendering/DynamicLightPool";
import { FantasyWaterSystem } from "../rendering/FantasyWaterSystem";
import { GroundDetailScatter } from "../rendering/GroundDetailScatter";
import {
  GroundLightDecalSystem,
  type ContactShadowSpec,
  type GroundLightPoolSpec,
} from "../rendering/GroundLightDecalSystem";
import { SilentPondSystem } from "../rendering/SilentPondSystem";
import { ValleyMistAndParticles } from "../rendering/ValleyMistAndParticles";
import { SkyAndAtmosphere } from "./SkyAndAtmosphere";
import type { TerrainShaderUniforms } from "./TerrainShader";
import { VegetationSystem } from "./VegetationSystem";
import { WildlifeSystem } from "./WildlifeSystem";
import {
  RIVER_CENTERLINE,
  buildWillowbrookTerrain,
  getWillowbrookHeight,
  getWillowbrookSurfaceInfo,
  sampleRiverFactor,
  sampleWillowbrookPathFactor,
  type WillowbrookTerrainBuild,
} from "./WillowbrookTerrain";

interface BuildingLodInstance {
  root: THREE.Group;
  lod0: THREE.Object3D;
  lod1: THREE.Object3D | null;
  lodDistance: number;
  usingLod1: boolean;
  worldPos: THREE.Vector3;
  castShadow: boolean;
  shadowsActive: boolean;
}

const DAWN_MOTE_COUNT = 72;

/**
 * Complete Mission 01: A New Beginning (Parts 01–06) Grounded Valley World Runtime.
 * - Willowbrook dawn village, rotating Old Windmill, cottages with hearth smoke, well, flagstones
 * - Two A Plus TV Branded Lightstone Checkpoints (Outskirts starter + Village Square official)
 * - Woodland Edge First Glimmer + seamless dynamic opening of Part 02 Woodland Trail
 * - Part 02 Trail Glimmers, Woodland Creek Stepping Stones, Fallen Log & Accessible East Bypass
 * - Part 03–04 Ancient Tree Clearing, Canonical Damaged Lantern, Decorative Debris & Companion Lumi
 * - Part 05–06 Elder Rowan, Porch Map Table (`Ancient_Map.glb` + recovered lantern), Broken River Bridge
 * - High & Ultra real-look atmosphere: shimmering river, ground mist, chimney smoke, fireflies, falling leaves & 6 wildlife species
 */
export class WillowbrookScene {
  readonly definition: Mission01Definition;
  readonly rootGroup = new THREE.Group();
  readonly sky: SkyAndAtmosphere;
  readonly starterLightstone: LightstoneCheckpoint;
  readonly officialLightstone: LightstoneCheckpoint;
  readonly pondLightstone: LightstoneCheckpoint;
  readonly firstGlimmer: GlimmerBeacon;
  readonly trailGlimmers: GlimmerBeacon[] = [];
  readonly ancientSite: AncientLanternSite;
  readonly silentPond: SilentPondSystem;
  readonly fishSchools: FishSchoolSystem;
  readonly pondQuest: SilentPondQuest;
  readonly tunnel: SubmergedTunnelSystem;
  sanctuary: HiddenSanctuarySystem | null = null;
  readonly whisperingGrove: WhisperingGroveSite;
  readonly forgottenShrine: ForgottenShrineSite;
  readonly waterVolumes: WaterVolumeSystem;
  readonly lumi: LumiCompanion;
  readonly elderRowan: ElderRowanNpc;
  readonly malibanCollectibles: MalibanCollectibleSystem;
  villageLantern: VillageLanternPuzzle | null = null;
  readonly groundDecals: GroundLightDecalSystem;
  readonly groundDetails: GroundDetailScatter;
  readonly waterSystem: FantasyWaterSystem;
  readonly atmosphereExtras: ValleyMistAndParticles;
  readonly vegetation: VegetationSystem;
  readonly grass: GrassSystem;
  readonly wildlife: WildlifeSystem;
  readonly colliderTriangles: number;

  private readonly scene: THREE.Scene;
  private readonly assets: AssetManager;
  private readonly physics: PhysicsWorld;
  private readonly brandTex: THREE.Texture;
  private readonly isTouchDevice: boolean;
  private readonly subterraneanGroup = new THREE.Group();
  private lastQualityProfile: QualityProfile;
  private activeRegion: "exterior" | "tunnel" | "sanctuary" = "exterior";
  private exteriorCulled = false;
  private sanctuaryPrefetchStarted = false;
  readonly exteriorShortcutPos: THREE.Vector3;
  readonly exteriorShortcutSpawnPos: THREE.Vector3;
  private extShortcutDoorL!: THREE.Mesh;
  private extShortcutDoorR!: THREE.Mesh;
  private extShortcutRuneMat!: THREE.MeshStandardMaterial;
  private extShortcutGlowMat!: THREE.MeshBasicMaterial;
  private extShortcutUnlocked = false;
  private lastSanctuarySync: SanctuarySyncState = {
    lightstoneActivated: false,
    pedestalDiscovered: false,
    mechanismExamined: false,
    conduit1Active: false,
    cluesFound: [],
    conduit2Active: false,
    conduit3Active: false,
    awakened: false,
    fragmentFound: false,
    shortcutUnlocked: false,
  };
  private readonly cavernFogColor = new THREE.Color("#0b1c32");
  private readonly terrain: WillowbrookTerrainBuild;
  private readonly terrainUniforms: TerrainShaderUniforms = {
    uDetailStrength: { value: 1.0 },
    uAoStrength: { value: 1.0 },
  };

  private readonly buildingLods: BuildingLodInstance[] = [];
  private readonly windmillRotors: THREE.Object3D[] = [];
  private readonly lightPool = new DynamicLightPool(4);
  private readonly lampLightSources: DynamicLightSource[] = [];
  private villageLanternLightSource: DynamicLightSource | null = null;
  private villageLampMaxPower = 2.25;
  private starterLightSource!: DynamicLightSource;
  private officialLightSource!: DynamicLightSource;
  private pondLightstoneSource!: DynamicLightSource;
  private pondFragmentLightSource!: DynamicLightSource;
  private groveFragmentLightSource!: DynamicLightSource;
  private shrineFragmentLightSource!: DynamicLightSource;
  private firstGlimmerLightSource!: DynamicLightSource;
  private readonly trailGlimmerLightSources: DynamicLightSource[] = [];
  private ancientLanternLightSource!: DynamicLightSource;
  private lumiLightSource!: DynamicLightSource;
  private readonly underwaterFogColor = new THREE.Color("#05202e");
  private readonly aboveWaterFogColor = new THREE.Color();
  private aboveWaterFogNear = 42;
  private aboveWaterFogFar = 172;
  private wasCameraUnderwater = false;
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  // Dynamic Part 01 -> Part 02 trail entrance bramble/log gate (opens seamlessly after first glimmer inspection!)
  private trailGateGroup: THREE.Group | null = null;
  private trailGateBody: RAPIER.RigidBody | null = null;
  private trailOpen = false;

  // Dawn pollen/dew motes
  private readonly dawnMotes: THREE.Points;
  private readonly dawnMotesMat: THREE.PointsMaterial;
  private readonly dawnMoteBase: Float32Array;

  private windmillAngle = 0;
  private viewDistanceScale = 1.0;
  private shadowCullRangeSq = 38 * 38;
  private shadowsEnabled = true;
  private reducedMotion = false;
  private lodAccum = 1.0;
  private elapsed = 0;

  constructor(
    scene: THREE.Scene,
    assets: AssetManager,
    physics: PhysicsWorld,
    quality: QualityProfile,
    renderer: THREE.WebGLRenderer,
    initialMalibanCollection: MalibanCollectionSaveState,
    isTouchDevice: boolean,
  ) {
    this.scene = scene;
    this.assets = assets;
    this.physics = physics;
    this.isTouchDevice = isTouchDevice;
    this.lastQualityProfile = quality;
    this.definition = buildMission01Definition();
    this.rootGroup.name = "Mission01_WillowbrookComplete";
    this.subterraneanGroup.name = "Mission01_SubterraneanRegions";
    this.scene.add(this.subterraneanGroup);

    this.terrainUniforms.uDetailStrength.value = quality.terrainDetailStrength;
    this.terrainUniforms.uAoStrength.value = quality.ambientOcclusionStrength;

    // 1. Cinematic Twilight-Dawn Sky, Faceted Clouds, 3-Layer Mountain Horizon, IBL & Fog
    this.sky = new SkyAndAtmosphere(
      this.scene,
      this.definition.sky,
      "dawn",
      WILLOWBROOK_TWILIGHT_DAWN,
    );
    this.rootGroup.add(this.lightPool.group);

    // 2. Grounded Continuous Valley Terrain + Rapier Physics Collider
    this.terrain = buildWillowbrookTerrain(physics, this.terrainUniforms);
    this.rootGroup.add(this.terrain.group);
    let colTris = this.terrain.colliderTriangles;

    // 3. Willowbrook Cottages, Windmill, Lanterns, Fences, Crates & Barrels
    for (const item of this.definition.buildingsAndProps) {
      colTris += this.mountWillowbrookAsset(
        assets,
        physics,
        quality,
        item.id,
        item.asset,
        item.x,
        getWillowbrookHeight(item.x, item.z) + (item.yOffset ?? 0),
        item.z,
        item.rotationY,
        item.scale ?? 1.0,
        Boolean(item.castShadow),
        Boolean(item.lampGlow),
      );
    }

    // 4. Part 06 Destination: Broken River Bridge spanning the southwestern river gorge
    colTris += this.mountWillowbrookAsset(
      assets,
      physics,
      quality,
      "wb_broken_river_bridge",
      "Willowbrook_Bridge_Broken",
      this.definition.brokenBridge.position[0],
      this.definition.brokenBridge.position[1],
      this.definition.brokenBridge.position[2],
      this.definition.brokenBridge.rotationY,
      1.32,
      true,
      false,
    );
    this.buildBrokenBridgeSafetyBounds(physics);

    // 5. Village Square Well, Flagstones, Signpost, Storm Storytelling Clues, Trail Gate & Part 02 Stepping Stones + Log
    this.buildVillageSquareWell(physics);
    this.buildVillageSquareFlagstonesAndSignpost(physics);
    this.buildStormStorytellingClues(assets, physics, quality);
    this.buildTrailEntranceGate(physics);
    this.buildWoodlandCreekCrossing(physics);
    this.buildValleyEdgeSoftBounds(physics);

    // 6. Both A Plus TV Branded Lightstone Checkpoints (Outskirts Starter + Village Square Official)
    const brandTex = assets.getBrandLogoTexture();
    if (!brandTex) {
      throw new Error("A Plus checkpoint logo texture was not loaded.");
    }
    this.brandTex = brandTex;
    this.starterLightstone = new LightstoneCheckpoint(
      this.definition.starterLightstone,
      brandTex,
      physics,
    );
    this.rootGroup.add(this.starterLightstone.group);
    this.starterLightSource = this.lightPool.registerSource(
      "cp_starter",
      this.starterLightstone.worldPosition.x,
      this.starterLightstone.worldPosition.y + 1.45,
      this.starterLightstone.worldPosition.z,
      "#7be0dd",
      0,
      6.5,
      1.8,
      0.5,
    );

    this.officialLightstone = new LightstoneCheckpoint(
      this.definition.officialLightstone,
      brandTex,
      physics,
    );
    this.rootGroup.add(this.officialLightstone.group);
    this.officialLightSource = this.lightPool.registerSource(
      "cp_official",
      this.officialLightstone.worldPosition.x,
      this.officialLightstone.worldPosition.y + 1.45,
      this.officialLightstone.worldPosition.z,
      "#7be0dd",
      0,
      7.0,
      1.8,
      1.0,
    );

    // 6b. Silent Pond Safe-Shore A Plus TV Branded Lightstone Checkpoint
    this.pondLightstone = new LightstoneCheckpoint(
      this.definition.pondLightstone,
      brandTex,
      physics,
    );
    this.rootGroup.add(this.pondLightstone.group);
    this.pondLightstoneSource = this.lightPool.registerSource(
      "cp_silent_pond",
      this.pondLightstone.worldPosition.x,
      this.pondLightstone.worldPosition.y + 1.45,
      this.pondLightstone.worldPosition.z,
      "#7be0dd",
      0,
      7.5,
      1.8,
      1.5,
    );

    // 7. Part 01 First Mysterious Blue Glimmer + Part 02 Guiding Woodland Trail Glimmers
    this.firstGlimmer = new GlimmerBeacon(
      this.definition.firstGlimmer.position,
      this.definition.firstGlimmer.discoveryRadius,
      this.definition.firstGlimmer.interactRadius,
    );
    this.rootGroup.add(this.firstGlimmer.group);
    this.firstGlimmerLightSource = this.lightPool.registerSource(
      "glimmer_first",
      this.firstGlimmer.worldPosition.x,
      this.firstGlimmer.worldPosition.y + 1.3,
      this.firstGlimmer.worldPosition.z,
      "#68dcff",
      0,
      9.0,
      1.8,
      2.5,
    );

    for (let i = 0; i < this.definition.trailGlimmers.length; i++) {
      const pos = this.definition.trailGlimmers[i];
      const beacon = new GlimmerBeacon(pos, 7.5, 2.2);
      beacon.group.visible = false; // Reveals seamlessly once Part 01 glimmer is inspected!
      this.trailGlimmers.push(beacon);
      this.rootGroup.add(beacon.group);
      this.trailGlimmerLightSources.push(
        this.lightPool.registerSource(
          `glimmer_trail_${i}`,
          pos[0],
          pos[1] + 1.3,
          pos[2],
          "#68dcff",
          0,
          8.5,
          1.8,
          2.0,
        ),
      );
    }

    // 8. Part 03–04 Ancient Tree Clearing & Forgotten Damaged Lantern + Companion Lumi
    this.ancientSite = new AncientLanternSite(
      this.definition.ancientTree.trunkPosition,
      this.definition.ancientTree.lanternPosition,
      this.definition.ancientTree.interactRadius,
      assets,
      physics,
    );
    this.rootGroup.add(this.ancientSite.group);
    this.ancientLanternLightSource = this.lightPool.registerSource(
      "ancient_lantern",
      this.ancientSite.lanternWorldPos.x,
      this.ancientSite.lanternWorldPos.y + 0.85,
      this.ancientSite.lanternWorldPos.z + 0.25,
      "#5deeff",
      0,
      9.5,
      1.7,
      3.5,
    );

    this.lumi = new LumiCompanion(assets);
    this.rootGroup.add(this.lumi.group);
    this.lumiLightSource = this.lightPool.registerSource(
      "companion_lumi",
      0,
      -50,
      0,
      "#70eeff",
      0,
      6.0,
      1.9,
      6.0, // Always prioritized when awakened near Kiro!
    );

    // 9. Part 05–06 Elder Rowan & Porch Map Table (`Ancient_Map.glb`)
    this.elderRowan = new ElderRowanNpc(
      this.definition.elderRowan.position,
      this.definition.elderRowan.facingY,
      this.definition.elderRowan.interactRadius,
      this.definition.elderRowan.tablePosition,
      this.definition.elderRowan.tableFacingY,
      this.definition.elderRowan.mapInteractRadius,
      assets,
      physics,
    );
    this.rootGroup.add(this.elderRowan.group);

    // 9.2. Open-World Rescue Expansion: Deep Silent Pond (Dark Water, Underwater FX, Blender Fish Schools, Moonbreath Quest & Submerged Tunnel)
    this.silentPond = new SilentPondSystem(
      {
        atmosphere: WILLOWBROOK_TWILIGHT_DAWN,
        fragmentPos: this.definition.silentPond.caveEntrancePos,
        activationStonePos: this.definition.silentPond.activationStonePos,
        lightstonePos: this.definition.pondLightstone.position,
        waterfallPos: this.definition.silentPond.waterfallPos,
      },
      physics,
    );
    this.rootGroup.add(this.silentPond.group);

    this.fishSchools = new FishSchoolSystem(this.definition.silentPond.caveEntrancePos, assets);
    this.rootGroup.add(this.fishSchools.group);

    this.pondQuest = new SilentPondQuest(
      this.definition.silentPond.activationStonePos,
      this.definition.silentPond.caveEntrancePos,
      this.definition.silentPond.mushrooms,
      assets,
      physics,
    );
    this.rootGroup.add(this.pondQuest.group);
    this.pondFragmentLightSource = this.lightPool.registerSource(
      "frag_pond",
      this.definition.silentPond.caveEntrancePos[0],
      this.definition.silentPond.caveEntrancePos[1] + 0.65,
      this.definition.silentPond.caveEntrancePos[2],
      "#3fd6ea",
      1.8,
      12.0,
      1.6,
      2.4,
    );

    this.tunnel = new SubmergedTunnelSystem(assets, physics);
    this.subterraneanGroup.add(this.tunnel.group);

    // 9.3. Area 2 — The Whispering Grove (Fragment 02 & Arching Ancient Roots Sanctuary)
    this.whisperingGrove = new WhisperingGroveSite(
      this.definition.whisperingGrove.sanctuaryPos,
      this.definition.whisperingGrove.fragmentPos,
      this.definition.whisperingGrove.tracePoints,
      assets,
      physics,
    );
    this.rootGroup.add(this.whisperingGrove.group);
    this.groveFragmentLightSource = this.lightPool.registerSource(
      "frag_grove",
      this.definition.whisperingGrove.fragmentPos[0],
      this.definition.whisperingGrove.fragmentPos[1] + 0.55,
      this.definition.whisperingGrove.fragmentPos[2],
      "#5ceeff",
      2.1,
      10.5,
      1.6,
      2.6,
    );

    // 9.4. Area 3 — The Forgotten Shrine (Elevated Hillside Ruin, 3 Rotating Stone Rings & Fragment 03)
    this.forgottenShrine = new ForgottenShrineSite(
      this.definition.forgottenShrine.centerPos,
      assets,
      physics,
    );
    this.rootGroup.add(this.forgottenShrine.group);

    // 9.4b. Maliban Branded World Props & Reusable Product Collectible System
    this.malibanCollectibles = new MalibanCollectibleSystem(
      this.definition.malibanWorld,
      assets,
      physics,
      initialMalibanCollection,
      isTouchDevice,
    );
    this.rootGroup.add(this.malibanCollectibles.group);
    this.shrineFragmentLightSource = this.lightPool.registerSource(
      "frag_shrine",
      this.definition.forgottenShrine.fragmentPos[0],
      this.definition.forgottenShrine.fragmentPos[1] + 0.55,
      this.definition.forgottenShrine.fragmentPos[2],
      "#62f0ff",
      2.2,
      11.5,
      1.6,
      2.8,
    );

    // 9.5. Stage 2: Reusable Ground Light-Pool Decals (lanterns, cottage windows, cyan glimmers) + Contact AO + Ground Micro-Detail
    this.groundDecals = this.buildGroundLightAndAoDecals();
    this.rootGroup.add(this.groundDecals.group);

    this.groundDetails = new GroundDetailScatter({
      sampleHeight: getWillowbrookHeight,
      samplePathFactor: sampleWillowbrookPathFactor,
      sampleRiverFactor: (x, z) => sampleRiverFactor(x, z).factor,
      bounds: { minX: -50, maxX: 50, minZ: -128, maxZ: 30 },
      exclusions: this.definition.exclusions,
    });
    this.rootGroup.add(this.groundDetails.group);

    // 9.8. Stage 3: Reusable Twilight Reflective Fantasy Water & Natural Riverbanks (rocks + swaying reeds)
    this.waterSystem = new FantasyWaterSystem({
      centerline: RIVER_CENTERLINE,
      sampleHeight: getWillowbrookHeight,
      getHalfWidth: (x, z) => (x < -14 && z > 8 ? 3.55 : 2.05),
      getWaterY: (x, z, bankMinH, bedH) =>
        x < -14 && z > 8
          ? Math.max(bedH + 0.95, -0.58)
          : Math.min(bankMinH - 0.14, bedH + 0.34),
      atmosphere: WILLOWBROOK_TWILIGHT_DAWN,
      deepColor: "#061f30",
      midColor: "#0f4256",
      shallowColor: "#1a5c6b",
      foamColor: "#74b0c2",
      reflectLights: [
        // Broken Bridge bank street lantern casting golden shimmer across the gorge
        { position: [-16.8, getWillowbrookHeight(-16.8, 22.0) + 2.2, 22.0], color: "#ffae4c", strength: 2.8 },
        // Cottage SW warm windows reflecting toward western bank
        { position: [-13.5, getWillowbrookHeight(-13.5, 14.2) + 2.4, 14.2], color: "#ffa844", strength: 2.4 },
        // Old Windmill glowing tower window reflecting down the river curve
        { position: [-14.2, getWillowbrookHeight(-14.2, -2.6) + 3.4, -2.6], color: "#ffb252", strength: 2.6 },
        // Elder Rowan cottage warm hearth glow toward western brook bend
        { position: [-13.4, getWillowbrookHeight(-13.4, -14.2) + 2.3, -14.2], color: "#ffa644", strength: 2.3 },
        // Village Square West lantern warm reflection
        { position: [-8.0, getWillowbrookHeight(-8.0, 2.2) + 2.6, 2.2], color: "#ffa240", strength: 1.8 },
        // Woodland Edge Blue Glimmer reflecting magical cyan shimmer onto northern creek
        { position: [0.2, getWillowbrookHeight(0.2, -30.5) + 1.8, -30.5], color: "#58e8ff", strength: 1.9 },
        // Part 02 Creek Crossing Trail Glimmer cyan reflection
        { position: [2.0, getWillowbrookHeight(2.0, -58.5) + 1.8, -58.5], color: "#58e8ff", strength: 2.2 },
      ],
      crossingKeepoutPoints: [
        { x: 0.6, z: -51.6, radius: 3.4 }, // Keep stepping-stone creek path unobstructed!
        { x: -21.5, z: 24.8, radius: 4.8 }, // Keep Broken River Bridge abutments clean!
      ],
      seed: 20261216,
    });
    this.rootGroup.add(this.waterSystem.group);

    // Reusable WaterVolumeSystem uniting Willowbrook brook, Silent Pond, Submerged Tunnel & Hidden Sanctuary!
    this.waterVolumes = new WaterVolumeSystem();
    this.waterVolumes.registerVolume(this.silentPond);
    this.waterVolumes.registerVolume(this.tunnel);
    this.waterVolumes.registerVolume({
      id: "willowbrook_river",
      swimmable: true,
      sampleAt: (x, z) => {
        const bedY = getWillowbrookHeight(x, z);
        const s = this.waterSystem.sampleWaterAt(x, bedY - 0.1, z);
        if (!s.inWater) return null;
        return {
          surfaceY: s.waterY,
          bedY,
          shoreDirX: 1,
          shoreDirZ: 0,
        };
      },
    });

    // 10. Stage 5: Reusable Layered Valley Mist, Foothill Horizon Mist, Silky Hearth Smoke, Fireflies & Falling Leaves
    this.atmosphereExtras = new ValleyMistAndParticles({
      atmosphere: WILLOWBROOK_TWILIGHT_DAWN,
      sampleHeight: getWillowbrookHeight,
      chimneyOrigins: this.definition.chimneySmokePositions,
      foothillMistRadius: 108,
      foothillMistEnabled: true,
      mistSpots: [
        { x: -16, z: 12, scaleX: 16, scaleZ: 12 },
        { x: -20, z: -2, scaleX: 18, scaleZ: 14 },
        { x: -19, z: -18, scaleX: 18, scaleZ: 14 },
        { x: -21, z: 22, scaleX: 18, scaleZ: 13 },
        { x: 16, z: 16, scaleX: 15, scaleZ: 12 },
        { x: 18, z: 2, scaleX: 16, scaleZ: 13 },
        { x: 20, z: -12, scaleX: 16, scaleZ: 13 },
        { x: 14, z: -26, scaleX: 16, scaleZ: 12 },
        { x: -12, z: -28, scaleX: 15, scaleZ: 12 },
        { x: 0, z: -34, scaleX: 16, scaleZ: 12 },
        { x: -10, z: -44, scaleX: 16, scaleZ: 12 },
        { x: 8, z: -48, scaleX: 15, scaleZ: 12 },
        { x: -2, z: -53, scaleX: 16, scaleZ: 12 },
        { x: -13, z: -56, scaleX: 15, scaleZ: 12 },
        { x: 5, z: -64, scaleX: 15, scaleZ: 12 },
        { x: -7, z: -72, scaleX: 16, scaleZ: 13 },
        { x: 0, z: -81, scaleX: 18, scaleZ: 15 },
        { x: -8, z: -86, scaleX: 16, scaleZ: 13 },
        { x: 8, z: -86, scaleX: 16, scaleZ: 13 },
        // Silent Pond, Whispering Grove & Forgotten Shrine localized mist
        { x: -22, z: -80, scaleX: 16, scaleZ: 14, yOffset: 0.35 },
        { x: -34, z: -96, scaleX: 16, scaleZ: 13, yOffset: 0.45 },
        { x: -42, z: -82, scaleX: 16, scaleZ: 13, yOffset: 0.4 },
        { x: 24, z: -76, scaleX: 18, scaleZ: 14, yOffset: 0.35 },
        { x: 38, z: -73, scaleX: 18, scaleZ: 15, yOffset: 0.4 },
        { x: 14, z: -104, scaleX: 16, scaleZ: 14, yOffset: 0.55 },
        { x: 16, z: -122, scaleX: 18, scaleZ: 14, yOffset: 0.5 },
        { x: -28, z: -10, scaleX: 20, scaleZ: 15, yOffset: 0.9 },
        { x: -28, z: 10, scaleX: 20, scaleZ: 15, yOffset: 0.9 },
        { x: 26, z: -20, scaleX: 20, scaleZ: 15, yOffset: 0.9 },
        { x: -26, z: -34, scaleX: 20, scaleZ: 15, yOffset: 0.9 },
        { x: 0, z: -16, scaleX: 13, scaleZ: 10, yOffset: 0.35 },
      ],
      fireflyBounds: { minX: -48, maxX: 48, minZ: -128, maxZ: 28 },
      leafBounds: { minX: -46, maxX: 46, minZ: -126, maxZ: 26 },
      magicCyanZThreshold: -26,
    });
    this.rootGroup.add(this.atmosphereExtras.group);

    // Ecological road-edge & village-yard flora bias (lush borders near roads & yards, natural taper afar)
    const willowbrookRoadEdgeBias = (x: number, z: number): number => {
      const pf = sampleWillowbrookPathFactor(x, z);
      const rf = sampleRiverFactor(x, z).factor;
      if (pf > 0.02 && pf <= 0.34) return 1.0; // Lush dense road shoulders!
      if (rf > 0.08 && rf <= 0.44) return 0.92; // Rich mossy riverbanks!
      if (Math.abs(x) < 18 && z > -34 && z < 28) return 0.84; // Village yards & lanes
      if (Math.abs(x) < 14 && z <= -34 && z > -88) return 0.76; // Woodland trail & clearing
      return 0.42;
    };

    // 11. Stage 4: GPU-Instanced Vegetation Pack with Twilight Rim Lighting & Dense Road-Edge Flora
    this.vegetation = new VegetationSystem(
      assets.getAllVegetationAssets(),
      null,
      this.definition.trees,
      this.definition.bushes,
      [],
      [this.terrain.grassHostMesh],
      this.definition.exclusions,
      this.definition.ancientTree.lanternPosition,
      physics,
      46,
      {
        twilight: {
          sunDirection: WILLOWBROOK_TWILIGHT_DAWN.sunDirection,
          sunriseRimColor: "#f6a575",
          moonRimColor: "#74aaf6",
          rimStrength: 0.78,
          baseDarken: 0.78,
          instanceColorVariation: 0.11,
        },
        billboardTint: "#8da2bf",
        speciesTints: {
          // Harmonize bright daylight vertex colors into lush moody twilight forest harmony
          Tree_Moonwillow: "#8faec7",
          Tree_Blossom: "#c89bb0",
          Tree_Emerald: "#9ebfa8",
          Tree_Golden_Umbrella: "#d4b37f",
          Tree_Cloudpine: "#8ab0ad",
          Bush_Emerald: "#8db398",
          Bush_Berry: "#99b3a0",
          Bush_Blossom: "#b3a4b0",
          Plant_Grass_Tuft: "#7fa886",
          Plant_Fern: "#82aa88",
          Plant_Broadleaf: "#84aa8a",
        },
        playableBounds: { maxAbsX: 54, minZ: -134 },
        roadEdgeBias: willowbrookRoadEdgeBias,
      },
    );
    this.rootGroup.add(this.vegetation.group);

    // 12. Stage 4: GPU-Instanced Dense Twilight Meadow, Pond Shore, Grove & Shrine Grass + Wildflowers
    this.grass = new GrassSystem(
      [this.terrain.grassHostMesh],
      this.definition.exclusions,
      this.definition.sky.sunDirection,
      {
        maxGrass: 18500,
        maxFlowers: 1280,
        rootColor: "#0c221d",
        tipColor: "#2d5a36",
        warmTipColor: "#5c7d42",
        flowerPalette: ["#ebe0be", "#e6ba5e", "#b08cd4", "#d68292", "#7ec0dc"],
        flowerAmbient: 0.76,
        densityBias: willowbrookRoadEdgeBias,
      },
    );
    this.rootGroup.add(this.grass.group);

    // 13. Full 6-Species Verified Wildlife Ecosystem (Bluebird, Butterfly, Deer, Rabbit, Squirrel, Owl)
    this.wildlife = new WildlifeSystem(assets, this.definition.wildlife);
    this.rootGroup.add(this.wildlife.group);

    // 14. Soft dawn dew/pollen air motes
    const motePositions = new Float32Array(DAWN_MOTE_COUNT * 3);
    this.dawnMoteBase = new Float32Array(DAWN_MOTE_COUNT * 3);
    for (let i = 0; i < DAWN_MOTE_COUNT; i++) {
      const fx = Math.sin(i * 12.9898) * 43758.5453;
      const rx = fx - Math.floor(fx);
      const fz = Math.sin(i * 78.233 + 1.7) * 43758.5453;
      const rz = fz - Math.floor(fz);
      const x = (rx - 0.5) * 48;
      const z = -86 + rz * 116;
      const y = Math.max(0.4, getWillowbrookHeight(x, z)) + 0.8 + (i % 7) * 0.42;
      this.dawnMoteBase[i * 3] = x;
      this.dawnMoteBase[i * 3 + 1] = y;
      this.dawnMoteBase[i * 3 + 2] = z;
      motePositions[i * 3] = x;
      motePositions[i * 3 + 1] = y;
      motePositions[i * 3 + 2] = z;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute("position", new THREE.BufferAttribute(motePositions, 3));
    this.dawnMotesMat = new THREE.PointsMaterial({
      map: createSoftOrbTexture("rgba(255,250,232,0.95)", "rgba(218,242,226,0.45)", "rgba(180,220,210,0)"),
      color: "#e6f5e0",
      size: 0.22,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dawnMotes = new THREE.Points(moteGeo, this.dawnMotesMat);
    this.dawnMotes.frustumCulled = false;
    this.rootGroup.add(this.dawnMotes);
    this.ownedGeometries.push(moteGeo);
    this.ownedMaterials.push(this.dawnMotesMat);

    // 15. Matching Exterior Ancient Stone Cave Doorway Shortcut beside Silent Pond woodland!
    const exX = -16.2;
    const exZ = -73.8;
    const exY = getWillowbrookHeight(exX, exZ);
    this.exteriorShortcutPos = new THREE.Vector3(exX, exY, exZ);
    this.exteriorShortcutSpawnPos = new THREE.Vector3(exX + 2.4, getWillowbrookHeight(exX + 2.4, exZ + 1.8), exZ + 1.8);
    this.buildExteriorShortcutArchway(physics);

    this.colliderTriangles = colTris;
    this.applyQuality(quality, renderer);
    this.scene.add(this.rootGroup);
  }

  private mountWillowbrookAsset(
    assets: AssetManager,
    physics: PhysicsWorld,
    quality: QualityProfile,
    id: string,
    assetKey: keyof typeof WILLOWBROOK_ASSETS,
    x: number,
    y: number,
    z: number,
    rotationY: number,
    scale: number,
    castShadow: boolean,
    lampGlow: boolean,
  ): number {
    const asset = assets.getWillowbrookAsset(assetKey);
    const spec = WILLOWBROOK_ASSETS[assetKey];

    const wrapper = new THREE.Group();
    wrapper.name = id;
    wrapper.position.set(x, y, z);
    wrapper.rotation.y = rotationY;
    wrapper.scale.setScalar(scale);

    const lod0 = asset.lod0Scene.clone(true);
    lod0.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = castShadow && quality.shadowsEnabled;
        m.receiveShadow = true;
      }
    });
    wrapper.add(lod0);

    let lod1: THREE.Object3D | null = null;
    if (asset.lod1Scene) {
      lod1 = asset.lod1Scene.clone(true);
      lod1.visible = false;
      lod1.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = false;
          m.receiveShadow = true;
        }
      });
      wrapper.add(lod1);
    }

    if (assetKey === "Willowbrook_Windmill") {
      const r0 = spec.rotorNodeLod0 ? lod0.getObjectByName(spec.rotorNodeLod0) : null;
      if (r0) this.windmillRotors.push(r0);
      const r1 = lod1 && spec.rotorNodeLod1 ? lod1.getObjectByName(spec.rotorNodeLod1) : null;
      if (r1) this.windmillRotors.push(r1);
    }

    if (lampGlow) {
      // Compute world position of the lantern head offset (0, 1.92, 0.54) rotated by rotationY
      const offX = Math.sin(rotationY) * 0.54 * scale;
      const offZ = Math.cos(rotationY) * 0.54 * scale;
      const isOpeningSquareLantern = id === "wb_lantern_square_west";
      const src = this.lightPool.registerSource(
        id,
        x + offX,
        y + 1.92 * scale,
        z + offZ,
        "#ffa448",
        isOpeningSquareLantern ? 0 : 2.25,
        13.5,
        1.55,
        isOpeningSquareLantern ? 1.8 : 1.2,
      );
      if (isOpeningSquareLantern) {
        this.villageLanternLightSource = src;
        this.villageLanternLightSource.enabled = false;
        wrapper.updateMatrixWorld(true);
        const refX = -1.6;
        const refZ = 4.4;
        this.villageLantern = new VillageLanternPuzzle(
          lod0,
          [x, y, z],
          rotationY,
          [refX, getWillowbrookHeight(refX, refZ), refZ],
        );
        const hp = this.villageLantern.getHeadPosition();
        this.villageLanternLightSource.position.set(hp.x, hp.y, hp.z);
        this.rootGroup.add(this.villageLantern.group);
      } else {
        this.lampLightSources.push(src);
      }
    }

    this.rootGroup.add(wrapper);
    if (lod1 || castShadow) {
      this.buildingLods.push({
        root: wrapper,
        lod0,
        lod1,
        lodDistance: spec.lodDistance,
        usingLod1: false,
        worldPos: new THREE.Vector3(x, y, z),
        castShadow,
        shadowsActive: castShadow && quality.shadowsEnabled,
      });
    }

    return physics.addStaticTrimeshFromGroup(
      asset.colliderScene,
      [x, y, z],
      rotationY,
      [scale, scale, scale],
    );
  }

  /**
   * Opens the Woodland Trail entrance seamlessly once Kiro inspects the first mysterious blue glimmer.
   * Removes the temporary fallen log barrier collider & reveals the guiding Part 02 Trail Glimmers!
   */
  setTrailOpen(open: boolean): void {
    if (open === this.trailOpen) return;
    this.trailOpen = open;
    if (this.trailGateGroup) {
      this.trailGateGroup.visible = !open;
    }
    if (open && this.trailGateBody) {
      this.physics.removeStaticBody(this.trailGateBody);
      this.trailGateBody = null;
    }
    for (const beacon of this.trailGlimmers) {
      beacon.group.visible = open;
    }
    this.groundDecals.setStoryVisibility(open, this.officialLightstone.getDesiredLightIntensity() > 0.01, 1.0);
  }

  /** Syncs dormant/unlocked/activated visual states for Village Lantern, Glimmer, Lightstones, Ancient Lantern & Rowan's Table. */
  syncStoryVisuals(
    villageReflectorFound: boolean,
    villageLanternRestored: boolean,
    glimmerInspected: boolean,
    lanternPulseTriggered: boolean,
    lumiAwakened: boolean,
    mapExamined: boolean,
    officialActivated: boolean,
    instant = false,
    rescue?: {
      lumiRescueRequested: boolean;
      pondLightstoneActivated: boolean;
      moonbreathMushroomsFound: readonly string[];
      moonbreathStoneActivated: boolean;
      sanctuaryLightstoneActivated: boolean;
      sanctuaryPedestalDiscovered: boolean;
      sanctuaryMechanismExamined: boolean;
      sanctuaryConduit1Active: boolean;
      sanctuaryCluesFound: readonly string[];
      sanctuaryConduit2Active: boolean;
      sanctuaryConduit3Active: boolean;
      sanctuaryAwakened: boolean;
      sanctuaryPuzzleSolved: boolean;
      sanctuaryShortcutUnlocked: boolean;
      fragmentSanctuaryFound: boolean;
      fragmentPondFound: boolean;
      groveObstructionCleared: boolean;
      fragmentGroveFound: boolean;
      shrineSolved: boolean;
      fragmentShrineFound: boolean;
      fragmentsPlacedCount: number;
    },
  ): void {
    this.villageLantern?.syncState(villageReflectorFound, villageLanternRestored, instant);
    this.firstGlimmer.group.visible = villageLanternRestored;
    this.setTrailOpen(glimmerInspected);
    this.ancientSite.syncStoryState(
      lanternPulseTriggered,
      lumiAwakened,
      rescue?.lumiRescueRequested ?? false,
      rescue?.fragmentsPlacedCount ?? 0,
    );
    if (rescue) {
      this.pondLightstone.setDormant(false);
      if (rescue.pondLightstoneActivated) {
        this.pondLightstone.triggerActivationFeedback();
      }
      this.pondQuest.syncState(
        rescue.moonbreathMushroomsFound,
        rescue.moonbreathStoneActivated,
      );
      this.lastSanctuarySync = {
        lightstoneActivated: rescue.sanctuaryLightstoneActivated,
        pedestalDiscovered: rescue.sanctuaryPedestalDiscovered,
        mechanismExamined: rescue.sanctuaryMechanismExamined,
        conduit1Active: rescue.sanctuaryConduit1Active,
        cluesFound: rescue.sanctuaryCluesFound,
        conduit2Active: rescue.sanctuaryConduit2Active,
        conduit3Active: rescue.sanctuaryConduit3Active,
        awakened: rescue.sanctuaryAwakened,
        fragmentFound: rescue.fragmentSanctuaryFound,
        shortcutUnlocked: rescue.sanctuaryShortcutUnlocked,
      };
      this.sanctuary?.syncState(this.lastSanctuarySync);
      this.syncExteriorShortcutVisual(rescue.sanctuaryShortcutUnlocked);
      if (rescue.moonbreathStoneActivated) {
        this.prefetchSanctuaryAsync();
      }
      this.whisperingGrove.syncState(
        rescue.groveObstructionCleared,
        rescue.fragmentGroveFound,
      );
      this.forgottenShrine.syncState(rescue.shrineSolved, rescue.fragmentShrineFound);
    }
    this.elderRowan.syncLanternOnTable(lumiAwakened);
    this.officialLightstone.setDormant(!mapExamined);
    if (officialActivated) {
      this.officialLightstone.triggerActivationFeedback();
    }
    const lanternPoolScale = lumiAwakened
      ? 0.35
      : (rescue?.fragmentsPlacedCount ?? 0) > 0
        ? 1.2 + (rescue?.fragmentsPlacedCount ?? 0) * 0.25
        : lanternPulseTriggered
          ? 1.45
          : 1.0;
    this.groundDecals.setStoryVisibility(
      glimmerInspected,
      mapExamined || officialActivated,
      lanternPoolScale,
    );
    this.groundDecals.setOpeningLightVisibility(
      this.villageLantern ? this.villageLantern.getLightFactor() : villageLanternRestored ? 1 : 0,
      villageLanternRestored ? 1 : 0,
    );
  }

  private buildGroundLightAndAoDecals(): GroundLightDecalSystem {
    const pools: GroundLightPoolSpec[] = [];
    const shadows: ContactShadowSpec[] = [];

    // 1. Warm amber lantern puddles beneath ALL street lanterns + soft post contact AO
    for (const item of this.definition.buildingsAndProps) {
      const sc = item.scale ?? 1.0;
      if (item.lampGlow) {
        const lx = item.x + Math.sin(item.rotationY) * 0.62 * sc;
        const lz = item.z + Math.cos(item.rotationY) * 0.62 * sc;
        pools.push({
          x: lx,
          z: lz,
          radius: item.id === "wb_lantern_square_west" ? 5.2 : 4.6,
          color: "#ff9b38",
          intensity: item.id === "wb_lantern_square_west" ? 0.54 : 0.48,
          pulseSpeed: 2.2,
          pulseAmp: 0.055,
          group: item.id === "wb_lantern_square_west" ? "village_lantern" : "static",
        });
        shadows.push({
          x: item.x,
          z: item.z,
          radiusX: 0.68,
          radiusZ: 0.68,
          opacity: 0.38,
        });
      }

      // 2. Warm cottage window ground spill pools & building foundation Contact AO shadows
      if (
        item.asset === "Willowbrook_Cottage_01" ||
        item.asset === "Willowbrook_Cottage_02" ||
        item.asset === "Willowbrook_Carpenter_Workshop"
      ) {
        const fwdX = Math.sin(item.rotationY);
        const fwdZ = Math.cos(item.rotationY);
        const rightX = Math.cos(item.rotationY);
        const rightZ = -Math.sin(item.rotationY);
        const isWorkshop = item.asset === "Willowbrook_Carpenter_Workshop";

        // Soft grounding AO footprint beneath every cottage
        shadows.push({
          x: item.x,
          z: item.z,
          radiusX: (isWorkshop ? 4.4 : 3.9) * sc,
          radiusZ: (isWorkshop ? 3.8 : 3.4) * sc,
          rotationY: item.rotationY,
          opacity: 0.56,
        });

        // Warm golden window spill right outside the road-facing facade & front porch
        pools.push({
          x: item.x + fwdX * 3.55 * sc,
          z: item.z + fwdZ * 3.55 * sc,
          radius: 4.1,
          color: "#ffaa44",
          intensity: 0.34,
          pulseSpeed: 1.4,
          pulseAmp: 0.035,
          group: "static",
        });

        // Secondary warm spill outside side windows facing spawn / lane
        pools.push({
          x: item.x - rightX * 3.25 * sc + fwdX * 0.6 * sc,
          z: item.z - rightZ * 3.25 * sc + fwdZ * 0.6 * sc,
          radius: 3.4,
          color: "#ffa03c",
          intensity: 0.28,
          pulseSpeed: 1.6,
          pulseAmp: 0.03,
          group: "static",
        });
      } else if (item.asset === "Willowbrook_Windmill") {
        const fwdX = Math.sin(item.rotationY);
        const fwdZ = Math.cos(item.rotationY);
        shadows.push({
          x: item.x,
          z: item.z,
          radiusX: 3.4 * sc,
          radiusZ: 3.4 * sc,
          opacity: 0.58,
        });
        pools.push({
          x: item.x + fwdX * 3.1 * sc,
          z: item.z + fwdZ * 3.1 * sc,
          radius: 3.7,
          color: "#ffaa46",
          intensity: 0.32,
          pulseSpeed: 1.3,
          pulseAmp: 0.03,
          group: "static",
        });
      } else if (item.asset === "Willowbrook_Crate" || item.asset === "Willowbrook_Barrel") {
        shadows.push({
          x: item.x,
          z: item.z,
          radiusX: 0.82 * sc,
          radiusZ: 0.82 * sc,
          opacity: 0.36,
        });
      }
    }

    // 3. Village Square Well, Maliban Corner Stall & Lightstone pedestals Contact AO + ground light pools
    shadows.push({ x: -3.4, z: 2.0, radiusX: 1.75, radiusZ: 1.75, opacity: 0.48 });
    pools.push({
      x: 6.2,
      z: 4.9,
      radius: 4.4,
      color: "#ffa846",
      intensity: 0.42,
      pulseSpeed: 1.7,
      pulseAmp: 0.04,
      group: "static",
    });
    shadows.push({
      x: this.starterLightstone.worldPosition.x,
      z: this.starterLightstone.worldPosition.z,
      radiusX: 1.55,
      radiusZ: 1.55,
      opacity: 0.42,
    });
    shadows.push({
      x: this.officialLightstone.worldPosition.x,
      z: this.officialLightstone.worldPosition.z,
      radiusX: 1.6,
      radiusZ: 1.6,
      opacity: 0.42,
    });

    // Subtle cyan magical ground glow around checkpoints, glimmers & Ancient Lantern
    pools.push({
      x: this.starterLightstone.worldPosition.x,
      z: this.starterLightstone.worldPosition.z,
      radius: 3.3,
      color: "#4be4ec",
      intensity: 0.32,
      pulseSpeed: 1.8,
      pulseAmp: 0.07,
      group: "static",
    });
    pools.push({
      x: this.officialLightstone.worldPosition.x,
      z: this.officialLightstone.worldPosition.z,
      radius: 3.8,
      color: "#4be4ec",
      intensity: 0.38,
      pulseSpeed: 1.9,
      pulseAmp: 0.08,
      group: "official_cp",
    });
    pools.push({
      x: this.firstGlimmer.worldPosition.x,
      z: this.firstGlimmer.worldPosition.z,
      radius: 3.6,
      color: "#4ad8ff",
      intensity: 0.44,
      pulseSpeed: 2.2,
      pulseAmp: 0.1,
      group: "first_glimmer",
    });
    for (const pos of this.definition.trailGlimmers) {
      pools.push({
        x: pos[0],
        z: pos[2],
        radius: 3.2,
        color: "#4ad8ff",
        intensity: 0.4,
        pulseSpeed: 2.3,
        pulseAmp: 0.1,
        group: "trail_glimmer",
      });
    }
    pools.push({
      x: this.ancientSite.lanternWorldPos.x,
      z: this.ancientSite.lanternWorldPos.z,
      radius: 4.8,
      color: "#4eeeff",
      intensity: 0.48,
      pulseSpeed: 2.0,
      pulseAmp: 0.1,
      group: "ancient_lantern",
    });

    return new GroundLightDecalSystem(getWillowbrookHeight, pools, shadows);
  }

  /** Returns live terrain surface kind, river/pond/waterfall proximity, woodland depth & Ancient Tree proximity! */
  getSurfaceAndAudioContext(playerPos: THREE.Vector3): {
    surface: FootstepSurface;
    brookProximity: number;
    woodlandDepth: number;
    nearAncientTree: boolean;
    waterDepth: number;
  } {
    if (this.activeRegion === "sanctuary" && this.sanctuary) {
      const sWater = this.sanctuary.sampleAt(playerPos.x, playerPos.z);
      const sDepth = sWater ? Math.max(0, sWater.surfaceY - playerPos.y) : 0;
      const inSanctuaryWater = sDepth > 0.04;
      const nearCenterRuin = Math.hypot(playerPos.x + 122.0, playerPos.z + 118.0) < 11.5;
      const onBridge = playerPos.x <= -100.5 && playerPos.x >= -112.8 && Math.abs(playerPos.z + 118.0) < 2.2;
      const surface: FootstepSurface = inSanctuaryWater
        ? "water"
        : nearCenterRuin || onBridge
          ? "stone"
          : "grass";
      return {
        surface,
        brookProximity: inSanctuaryWater ? 1.0 : 0.72,
        woodlandDepth: 0.45,
        nearAncientTree: false,
        waterDepth: sDepth,
      };
    }

    const waterSample = this.waterSystem.sampleWaterAt(playerPos.x, playerPos.y, playerPos.z);
    const pondHit = this.silentPond.sampleAt(playerPos.x, playerPos.z);
    const pondDepth = pondHit ? Math.max(0, pondHit.surfaceY - playerPos.y) : 0;
    const inAnyWater = waterSample.inWater || pondDepth > 0.03;

    const info = getWillowbrookSurfaceInfo(playerPos.x, playerPos.z);
    let surface: FootstepSurface = "dirt";
    if (inAnyWater) surface = "water";
    else if (info.kind === "stone_plaza") surface = "stone";
    else if (info.kind === "meadow") surface = "grass";
    else if (info.kind === "woodland") surface = "woodland";

    const river = sampleRiverFactor(playerPos.x, playerPos.z);
    const wfPos = this.silentPond.getWaterfallPosition();
    const wfDist = Math.hypot(playerPos.x - wfPos.x, playerPos.z - wfPos.z);
    const brookProximity = inAnyWater
      ? 1.0
      : Math.max(0, 1 - river.dist / 13.5, 1 - wfDist / 16.0);
    const nearAncientTree = Math.hypot(playerPos.x, playerPos.z + 82.0) < 18.0;

    return {
      surface,
      brookProximity,
      woodlandDepth: info.woodlandFactor,
      nearAncientTree,
      waterDepth: Math.max(waterSample.depth, pondDepth),
    };
  }

  /** Smoothly switches Three.js scene fog between twilight-dawn air, underwater depths, and Hidden Sanctuary cavern! */
  setCameraUnderwaterFog(underwater: boolean, depthBelowSurface: number): void {
    const fog = this.scene.fog as THREE.Fog | null;
    if (!fog) return;
    if (underwater) {
      if (!this.wasCameraUnderwater) {
        this.aboveWaterFogColor.copy(fog.color);
        this.aboveWaterFogNear = fog.near;
        this.aboveWaterFogFar = fog.far;
        this.wasCameraUnderwater = true;
      }
      fog.color.copy(this.underwaterFogColor);
      fog.near = 1.2;
      fog.far = Math.max(15.5, 25.0 - Math.min(8.5, depthBelowSurface * 0.72));
    } else if (this.wasCameraUnderwater) {
      if (this.activeRegion === "sanctuary") {
        fog.color.copy(this.cavernFogColor);
        fog.near = 16;
        fog.far = 96;
      } else {
        fog.color.copy(this.aboveWaterFogColor);
        fog.near = this.aboveWaterFogNear;
        fog.far = this.aboveWaterFogFar;
      }
      this.wasCameraUnderwater = false;
    }
  }

  /** Lazily streams & constructs the Hidden Sanctuary cavern asynchronously (concealed inside the submerged tunnel!). */
  prefetchSanctuaryAsync(): void {
    if (this.sanctuaryPrefetchStarted) return;
    this.sanctuaryPrefetchStarted = true;
    void this.assets.ensureSanctuaryPack().then(() => {
      this.ensureSanctuaryBuilt();
    });
  }

  ensureSanctuaryBuilt(): HiddenSanctuarySystem {
    if (this.sanctuary) return this.sanctuary;
    this.sanctuaryPrefetchStarted = true;
    const s = new HiddenSanctuarySystem(
      this.definition.sanctuaryLightstone,
      this.brandTex,
      this.assets,
      this.physics,
    );
    s.applyQuality(this.lastQualityProfile);
    s.syncState(this.lastSanctuarySync);
    s.group.visible = this.activeRegion === "sanctuary";
    this.sanctuary = s;
    this.subterraneanGroup.add(s.group);
    this.waterVolumes.registerVolume(s);
    return s;
  }

  getActiveRegion(): "exterior" | "tunnel" | "sanctuary" {
    return this.activeRegion;
  }

  isExteriorCulled(): boolean {
    return this.exteriorCulled;
  }

  isSanctuaryLoaded(): boolean {
    return this.sanctuary !== null;
  }

  /**
   * Seamless mid-tunnel streaming & occlusion culling:
   * - Prefetches Sanctuary GLBs early while approaching the Silent Pond shore (avoids mid-dive build stutter!)
   * - Hides 100% of exterior Willowbrook once past the curved cave entrance (progress >= 0.20, beyond the 15.5m
   *   underwater fog horizon), restoring smoothly on reverse swim (progress <= 0.14) before the pond mouth opens!
   * - Reveals the Hidden Sanctuary ahead only from progress >= 0.62 (~24m ahead of surfacing, well past the 15.5m
   *   underwater fog wall) so Exterior and Sanctuary NEVER render at the same time!
   * - Suppresses exterior sun shadow-map rendering while inside the enclosed underwater tunnel.
   */
  updateRegionStreaming(focusPos: THREE.Vector3): "exterior" | "tunnel" | "sanctuary" {
    if (!this.sanctuaryPrefetchStarted && focusPos.x < -14 && focusPos.z < -62) {
      this.prefetchSanctuaryAsync();
    }

    const progress = this.tunnel.getTunnelProgress(focusPos);
    let nextRegion: "exterior" | "tunnel" | "sanctuary" = "exterior";
    if (focusPos.x < -89.5 || (focusPos.x < -82.5 && focusPos.y > -2.75)) {
      nextRegion = "sanctuary";
    } else if (progress >= 0.04) {
      nextRegion = "tunnel";
    }

    if (nextRegion === "sanctuary" || progress >= 0.45) {
      if (!this.sanctuary) this.ensureSanctuaryBuilt();
    }

    // Non-overlapping exterior culling: hide 100% of Willowbrook exterior once past the curved entrance vestibule,
    // and restore cleanly on reverse swim well before the pond mouth comes into sight!
    let nextExteriorCulled = this.exteriorCulled;
    if (nextRegion === "sanctuary" || progress >= 0.20) {
      nextExteriorCulled = true;
    } else if (nextRegion === "exterior" || progress <= 0.14) {
      nextExteriorCulled = false;
    }

    // Never overlap Exterior (<=0.20) with Hidden Sanctuary (>=0.62)!
    const sanctuaryVisible = nextRegion === "sanctuary" || progress >= 0.62;
    if (this.sanctuary && this.sanctuary.group.visible !== sanctuaryVisible) {
      this.sanctuary.group.visible = sanctuaryVisible;
    }

    // Cull the underwater tunnel itself when far away in Willowbrook Village or deep inside Hidden Sanctuary
    const tunnelVisible =
      nextRegion === "tunnel" ||
      (nextRegion === "exterior" && focusPos.x <= -22 && focusPos.z <= -64) ||
      (nextRegion === "sanctuary" && focusPos.x >= -96);
    if (this.tunnel.group.visible !== tunnelVisible) {
      this.tunnel.group.visible = tunnelVisible;
    }

    if (nextExteriorCulled !== this.exteriorCulled || nextRegion !== this.activeRegion) {
      this.activeRegion = nextRegion;
      this.exteriorCulled = nextExteriorCulled;
      this.rootGroup.visible = !nextExteriorCulled;
      this.sky.setExteriorVisualsVisible(!nextExteriorCulled);
      // Skip 2048x2048 directional shadow pass completely while sealed inside the underwater tunnel!
      this.sky.setShadowsSuppressed(nextRegion === "tunnel" && nextExteriorCulled);

      this.scene.background = nextExteriorCulled
        ? this.cavernFogColor
        : new THREE.Color(this.definition.sky.fogColor);

      if (!this.wasCameraUnderwater) {
        const fog = this.scene.fog as THREE.Fog | null;
        if (fog) {
          if (nextRegion === "sanctuary") {
            fog.color.copy(this.cavernFogColor);
            fog.near = 16;
            fog.far = 96;
          } else if (!nextExteriorCulled) {
            fog.color.set(this.definition.sky.fogColor);
            fog.near = this.definition.sky.fogNear;
            fog.far = this.definition.sky.fogFar;
          }
        }
      }
    }
    return this.activeRegion;
  }

  /** Crafted stone village well anchoring Willowbrook Square. */
  private buildVillageSquareWell(physics: PhysicsWorld): void {
    const wx = -3.4;
    const wz = 2.0;
    const wy = getWillowbrookHeight(wx, wz);

    const well = new THREE.Group();
    well.name = "WillowbrookSquareWell";
    well.position.set(wx, wy, wz);

    const stoneMat = new THREE.MeshStandardMaterial({
      color: "#697173",
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    });
    const timberMat = new THREE.MeshStandardMaterial({
      color: "#5b412d",
      roughness: 0.88,
      metalness: 0.02,
      flatShading: true,
    });
    const slateMat = new THREE.MeshStandardMaterial({
      color: "#3b4c57",
      roughness: 0.86,
      metalness: 0.06,
      flatShading: true,
    });
    const waterMat = new THREE.MeshStandardMaterial({
      color: "#2a5d6e",
      roughness: 0.22,
      metalness: 0.14,
    });
    this.ownedMaterials.push(stoneMat, timberMat, slateMat, waterMat);

    const rimGeo = new THREE.CylinderGeometry(0.95, 1.05, 0.78, 10);
    const rim = new THREE.Mesh(rimGeo, stoneMat);
    rim.position.y = 0.39;
    rim.castShadow = true;
    rim.receiveShadow = true;
    well.add(rim);

    const waterGeo = new THREE.CircleGeometry(0.76, 10);
    waterGeo.rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.y = 0.79;
    well.add(water);

    const postGeo = new THREE.BoxGeometry(0.14, 1.68, 0.14);
    for (const sx of [-0.82, 0.82]) {
      const post = new THREE.Mesh(postGeo, timberMat);
      post.position.set(sx, 1.48, 0);
      post.castShadow = true;
      well.add(post);
    }

    const roofGeo = new THREE.ConeGeometry(1.38, 0.82, 4);
    roofGeo.rotateY(Math.PI / 4);
    const roof = new THREE.Mesh(roofGeo, slateMat);
    roof.position.y = 2.58;
    roof.castShadow = true;
    roof.receiveShadow = true;
    well.add(roof);

    this.ownedGeometries.push(rimGeo, waterGeo, postGeo, roofGeo);
    this.rootGroup.add(well);
    physics.addStaticCapsule([wx, wy + 0.65, wz], 1.06, 0.55);
  }

  private buildVillageSquareFlagstonesAndSignpost(physics: PhysicsWorld): void {
    const paverSpecs: [number, number, number, number, number][] = [];
    for (let ring = 0; ring < 3; ring++) {
      const r = 1.8 + ring * 2.1;
      const count = 8 + ring * 6;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + ring * 0.42;
        const x = Math.cos(a) * r + Math.sin(i * 3.1) * 0.22;
        const z = -1.0 + Math.sin(a) * r + Math.cos(i * 2.7) * 0.22;
        if (Math.hypot(x + 3.4, z - 2.0) < 1.35) continue;
        if (Math.hypot(x - 3.8, z + 3.2) < 1.4) continue;
        paverSpecs.push([x, z, 0.42 + (i % 3) * 0.12, 0.34 + ((i + ring) % 3) * 0.1, a + i * 0.7]);
      }
    }
    const laneStones: [number, number][] = [
      [0.2, 23.0], [1.1, 20.6], [0.4, 18.2], [1.4, 15.8], [1.2, 13.1], [0.9, 10.4],
      [-0.5, -10.0], [-1.0, -13.0], [-0.8, -16.4], [-0.2, -19.8], [0.2, -23.5], [0.3, -26.5],
      [8.2, 2.8], [11.6, 2.4], [15.4, -0.5], [17.8, -3.8],
      [-4.2, 20.8], [-8.8, 22.1], [-13.2, 23.6], [-16.6, 24.5], // Road toward Broken Bridge
      [-2.4, -36.5], [-3.2, -42.5], [1.8, -59.5], [-1.2, -67.8], [-0.4, -74.5], // Woodland trail markers
    ];
    laneStones.forEach(([lx, lz], idx) => {
      paverSpecs.push([lx, lz, 0.46 + (idx % 2) * 0.12, 0.36 + (idx % 3) * 0.08, idx * 0.9]);
    });

    const stoneGeo = new THREE.CylinderGeometry(0.85, 0.95, 0.07, 7);
    const stoneMat = new THREE.MeshStandardMaterial({
      color: "#7b827d",
      roughness: 0.94,
      metalness: 0.02,
      flatShading: true,
    });
    const pavers = new THREE.InstancedMesh(stoneGeo, stoneMat, paverSpecs.length);
    pavers.receiveShadow = true;
    pavers.castShadow = false;
    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const tint = new THREE.Color();

    paverSpecs.forEach(([x, z, sx, sz, rot], idx) => {
      const y = getWillowbrookHeight(x, z) + 0.015;
      pos.set(x, y, z);
      quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rot);
      scl.set(sx, 1, sz);
      mat4.compose(pos, quat, scl);
      pavers.setMatrixAt(idx, mat4);
      const shade = 0.86 + ((idx * 17) % 10) * 0.028;
      tint.setRGB(shade * 0.96, shade * 1.0, shade * 0.95);
      pavers.setColorAt(idx, tint);
    });
    pavers.instanceMatrix.needsUpdate = true;
    if (pavers.instanceColor) pavers.instanceColor.needsUpdate = true;
    this.rootGroup.add(pavers);
    this.ownedGeometries.push(stoneGeo);
    this.ownedMaterials.push(stoneMat);

    // Village signpost pointing North (Woods) & East (Overlook)
    const sx = 4.6;
    const sz = -6.8;
    const sy = getWillowbrookHeight(sx, sz);
    const signGroup = new THREE.Group();
    signGroup.name = "WillowbrookSignpost";
    signGroup.position.set(sx, sy, sz);

    const woodMat = new THREE.MeshStandardMaterial({ color: "#61442e", roughness: 0.9, flatShading: true });
    const signBoardMat = new THREE.MeshStandardMaterial({ color: "#7b5a3c", roughness: 0.88, flatShading: true });
    this.ownedMaterials.push(woodMat, signBoardMat);

    const postGeo = new THREE.CylinderGeometry(0.08, 0.11, 2.25, 6);
    const post = new THREE.Mesh(postGeo, woodMat);
    post.position.y = 1.12;
    post.castShadow = true;
    signGroup.add(post);

    const boardGeo = new THREE.BoxGeometry(0.92, 0.24, 0.07);
    const northBoard = new THREE.Mesh(boardGeo, signBoardMat);
    northBoard.position.set(-0.22, 1.92, -0.14);
    northBoard.rotation.y = 1.28;
    northBoard.castShadow = true;
    signGroup.add(northBoard);

    const eastBoard = new THREE.Mesh(boardGeo, signBoardMat);
    eastBoard.position.set(0.28, 1.56, 0.08);
    eastBoard.rotation.y = -0.18;
    eastBoard.castShadow = true;
    signGroup.add(eastBoard);

    this.ownedGeometries.push(postGeo, boardGeo);
    this.rootGroup.add(signGroup);
    physics.addStaticCapsule([sx, sy + 0.9, sz], 0.24, 0.8);

    // Eastern Meadow Overlook bench
    const bx = 19.8;
    const bz = -5.5;
    const by = getWillowbrookHeight(bx, bz);
    const bench = new THREE.Group();
    bench.name = "EasternOverlookBench";
    bench.position.set(bx, by, bz);
    bench.rotation.y = -Math.PI / 2;

    const seatGeo = new THREE.BoxGeometry(1.75, 0.12, 0.52);
    const seat = new THREE.Mesh(seatGeo, signBoardMat);
    seat.position.y = 0.48;
    seat.castShadow = true;
    seat.receiveShadow = true;
    bench.add(seat);

    const legGeo = new THREE.BoxGeometry(0.14, 0.46, 0.44);
    for (const lx of [-0.66, 0.66]) {
      const leg = new THREE.Mesh(legGeo, woodMat);
      leg.position.set(lx, 0.23, 0);
      leg.castShadow = true;
      bench.add(leg);
    }
    this.ownedGeometries.push(seatGeo, legGeo);
    this.rootGroup.add(bench);
    physics.addStaticBox([bx, by + 0.35, bz], [0.35, 0.38, 0.92], 0);
  }

  /**
   * Subtle, lived-in environmental storytelling cues from last night's storm:
   * - A storm-tipped wooden crate beside the village square well near the fallen lantern reflector
   * - A couple of wind-blown branches & scattered storm leaves beside the extinguished lantern
   */
  private buildStormStorytellingClues(
    assets: AssetManager,
    physics: PhysicsWorld,
    quality: QualityProfile,
  ): void {
    const stormGroup = new THREE.Group();
    stormGroup.name = "WillowbrookStormClues";

    // Storm-tipped village crate resting near the well beside the fallen brass reflector cap
    const crateAsset = assets.getWillowbrookAsset("Willowbrook_Crate");
    if (crateAsset) {
      const cx = -0.85;
      const cz = 5.05;
      const cy = getWillowbrookHeight(cx, cz);
      const crate = crateAsset.lod0Scene.clone(true);
      crate.position.set(cx, cy + 0.22, cz);
      crate.rotation.set(0.32, 0.72, -0.44);
      crate.scale.setScalar(0.86);
      crate.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = quality.shadowsEnabled;
          m.receiveShadow = true;
        }
      });
      stormGroup.add(crate);
      physics.addStaticCapsule([cx, cy + 0.45, cz], 0.5, 0.25);
    }

    // Two wind-blown branches near the extinguished square lantern & well
    const barkMat = new THREE.MeshStandardMaterial({
      color: "#4a3626",
      roughness: 0.94,
      flatShading: true,
    });
    const branchGeo = new THREE.CylinderGeometry(0.035, 0.065, 1.35, 5);
    branchGeo.rotateZ(Math.PI / 2);
    this.ownedGeometries.push(branchGeo);
    this.ownedMaterials.push(barkMat);

    const branchSpots: [number, number, number, number][] = [
      [-4.95, 2.75, 0.42, 0.92],
      [-2.15, 3.85, -0.78, 0.78],
      [-6.35, 1.15, 1.24, 0.85],
    ];
    for (const [bx, bz, rotY, sc] of branchSpots) {
      const b = new THREE.Mesh(branchGeo, barkMat);
      b.position.set(bx, getWillowbrookHeight(bx, bz) + 0.045, bz);
      b.rotation.y = rotY;
      b.scale.setScalar(sc);
      b.receiveShadow = true;
      stormGroup.add(b);
    }

    this.rootGroup.add(stormGroup);
  }

  /**
   * Temporary misty-bramble fallen branch across the woodland trail entrance during Part 01.
   * Parts & removes its physics collider immediately when Kiro inspects the first blue glimmer!
   */
  private buildTrailEntranceGate(physics: PhysicsWorld): void {
    const gx = this.definition.trailGate.x;
    const gz = this.definition.trailGate.z;
    const gy = getWillowbrookHeight(gx, gz);

    const gateGroup = new THREE.Group();
    gateGroup.name = "Part01WoodlandTrailGate";
    gateGroup.position.set(gx, gy, gz);

    const barkMat = new THREE.MeshStandardMaterial({ color: "#4d392a", roughness: 0.94, flatShading: true });
    const mossMat = new THREE.MeshStandardMaterial({ color: "#3f6340", roughness: 0.95, flatShading: true });
    this.ownedMaterials.push(barkMat, mossMat);

    const logGeo = new THREE.CylinderGeometry(0.38, 0.48, 6.0, 8);
    logGeo.rotateZ(Math.PI / 2);
    const log = new THREE.Mesh(logGeo, barkMat);
    log.position.set(0, 0.42, 0);
    log.rotation.y = 0.08;
    log.castShadow = true;
    log.receiveShadow = true;
    gateGroup.add(log);

    const mossGeo = new THREE.DodecahedronGeometry(0.36, 0);
    for (const [mx, my, mz, ms] of [
      [-1.4, 0.68, 0.08, 1.05],
      [0.3, 0.72, -0.05, 1.15],
      [1.7, 0.64, 0.06, 0.95],
    ]) {
      const m = new THREE.Mesh(mossGeo, mossMat);
      m.position.set(mx, my, mz);
      m.scale.set(ms * 1.4, ms * 0.45, ms * 0.9);
      gateGroup.add(m);
    }

    this.ownedGeometries.push(logGeo, mossGeo);
    this.rootGroup.add(gateGroup);
    this.trailGateGroup = gateGroup;
    // Match exact visible 6.0m fallen mossy log dimensions (zero invisible side/top overhang!)
    this.trailGateBody = physics.addStaticBox([gx, gy + 0.44, gz], [3.0, 0.46, 0.44], 0.08);
  }

  /**
   * Part 02 Woodland Trail Movement Challenge:
   * - 4 flat mossy stepping stones across the shallow woodland creek at (0.6, -51.6)
   * - 1 waist-low mossy fallen log across the main trail north of the creek (jumpable!)
   * - Accessible East Bypass at x = 6.8..8.2 remains 100% unobstructed and jump-free!
   */
  private buildWoodlandCreekCrossing(physics: PhysicsWorld): void {
    const barkMat = new THREE.MeshStandardMaterial({ color: "#4e3929", roughness: 0.93, flatShading: true });
    const mossMat = new THREE.MeshStandardMaterial({ color: "#365f3d", roughness: 0.94, flatShading: true });
    this.ownedMaterials.push(barkMat, mossMat);

    // 4 sculpted wet-rimmed flat river stepping stones across the shallow creek (exact walkable colliders preserved!)
    const rawStone = new THREE.CylinderGeometry(0.74, 0.94, 0.56, 7, 2);
    const stoneGeo = rawStone.index ? rawStone.toNonIndexed() : rawStone;
    if (stoneGeo !== rawStone) rawStone.dispose();
    const sPos = stoneGeo.getAttribute("position") as THREE.BufferAttribute;
    const sCol = new Float32Array(sPos.count * 3);
    const wetCol = new THREE.Color("#253944");
    const dryTop = new THREE.Color("#5c6d75");
    const mossEdge = new THREE.Color("#365d3f");
    const cTmp = new THREE.Color();
    for (let i = 0; i < sPos.count; i++) {
      let x = sPos.getX(i);
      const y = sPos.getY(i);
      let z = sPos.getZ(i);
      const ang = Math.atan2(z, x);
      const wobble = 1.0 + 0.08 * Math.sin(ang * 3.0) + 0.05 * Math.cos(ang * 5.0);
      x *= wobble;
      z *= wobble;
      sPos.setXYZ(i, x, y, z);
      const hT = Math.max(0, Math.min(1, (y + 0.28) / 0.56));
      cTmp.copy(wetCol).lerp(dryTop, Math.pow(hT, 0.7));
      if (hT > 0.72 && Math.hypot(x, z) > 0.46) {
        cTmp.lerp(mossEdge, 0.42);
      }
      sCol[i * 3] = cTmp.r;
      sCol[i * 3 + 1] = cTmp.g;
      sCol[i * 3 + 2] = cTmp.b;
    }
    stoneGeo.setAttribute("color", new THREE.BufferAttribute(sCol, 3));
    stoneGeo.computeVertexNormals();
    const stoneMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.04,
      flatShading: true,
    });
    this.ownedMaterials.push(stoneMat);

    const stonePositions: [number, number][] = [
      [-0.2, -49.9],
      [0.35, -51.1],
      [0.95, -52.3],
      [1.45, -53.4],
    ];
    for (const [sx, sz] of stonePositions) {
      const bedY = getWillowbrookHeight(sx, sz);
      const topY = Math.max(bedY + 0.38, 0.94);
      const mesh = new THREE.Mesh(stoneGeo, stoneMat);
      mesh.position.set(sx, topY - 0.28, sz);
      mesh.rotation.y = sx * 2.1;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.rootGroup.add(mesh);
      physics.addStaticBox([sx, topY - 0.28, sz], [0.76, 0.28, 0.76], sx * 2.1);
    }

    // Jumpable low mossy fallen log spanning main trail at (1.5, -55.4) — easy hop, OR walk cleanly via East Bypass!
    const lx = 1.5;
    const lz = -55.4;
    const ly = getWillowbrookHeight(lx, lz);
    const logGeo = new THREE.CylinderGeometry(0.28, 0.34, 4.4, 8);
    logGeo.rotateZ(Math.PI / 2);
    const logMesh = new THREE.Mesh(logGeo, barkMat);
    logMesh.position.set(lx, ly + 0.26, lz);
    logMesh.rotation.y = 0.12;
    logMesh.castShadow = true;
    logMesh.receiveShadow = true;
    this.rootGroup.add(logMesh);

    const mossGeo = new THREE.DodecahedronGeometry(0.26, 0);
    const moss = new THREE.Mesh(mossGeo, mossMat);
    moss.position.set(lx - 0.6, ly + 0.48, lz);
    moss.scale.set(1.6, 0.38, 0.85);
    this.rootGroup.add(moss);

    physics.addStaticBox([lx, ly + 0.24, lz], [2.1, 0.28, 0.32], 0.12);
    this.ownedGeometries.push(stoneGeo, logGeo, mossGeo);
  }

  /**
   * Keeps ONLY the snapped Broken River Bridge gap physically uncrossable in Mission 01
   * (strictly bounded to the visible broken bridge deck width — zero invisible walls in adjacent grass!).
   */
  private buildBrokenBridgeSafetyBounds(physics: PhysicsWorld): void {
    // Tight gap blocker strictly across the snapped wooden bridge break (z = 22.2 .. 27.4)
    physics.addStaticBox([-21.0, 1.8, 24.8], [0.65, 2.4, 2.6], 0);
  }

  /**
   * Far outer valley-rim safety perimeter matching the 144m x 192m terrain physics mesh
   * (x = -68 .. +68, z = -140 .. +44) — zero interior invisible walls anywhere inside the open world!
   */
  private buildValleyEdgeSoftBounds(physics: PhysicsWorld): void {
    // South far valley rim behind welcome road
    physics.addStaticBox([0, 6.0, 44.0], [70.0, 12.0, 1.5], 0);
    // North far hillside rim beyond The Forgotten Shrine
    physics.addStaticBox([0, 12.0, -140.0], [70.0, 18.0, 1.5], 0);
    // West far woodland perimeter (above y = -2.0 so Kiro swims cleanly through the sealed underwater tunnel at y = -11..-6!)
    physics.addStaticBox([-68.0, 10.0, -48.0], [1.5, 12.0, 94.0], 0);
    // East far woodland perimeter beyond Meadow Overlook & The Whispering Grove
    physics.addStaticBox([68.0, 8.0, -48.0], [1.5, 16.0, 94.0], 0);
  }

  private buildExteriorShortcutArchway(physics: PhysicsWorld): void {
    const g = new THREE.Group();
    g.name = "ExteriorSanctuaryShortcutArchway";
    g.position.copy(this.exteriorShortcutPos);
    g.rotation.y = 0.85; // Faces southeast toward Silent Pond Lightstone & Ancient Tree clearing

    const stoneMat = new THREE.MeshStandardMaterial({
      color: "#36474f",
      roughness: 0.88,
      flatShading: true,
    });
    const doorMat = new THREE.MeshStandardMaterial({
      color: "#3f5560",
      roughness: 0.84,
      flatShading: true,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: "#2b5b43",
      roughness: 0.92,
      flatShading: true,
    });
    this.extShortcutRuneMat = new THREE.MeshStandardMaterial({
      color: "#43707d",
      emissive: new THREE.Color("#4ee8f8"),
      emissiveIntensity: 0.14,
      roughness: 0.35,
    });
    this.extShortcutGlowMat = new THREE.MeshBasicMaterial({
      color: "#78eeff",
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const moundGeo = new THREE.DodecahedronGeometry(2.6, 1);
    const pillarGeo = new THREE.BoxGeometry(0.82, 3.3, 1.05);
    const lintelGeo = new THREE.BoxGeometry(3.8, 0.78, 1.24);
    const runeGeo = new THREE.BoxGeometry(2.4, 0.2, 0.12);
    const doorGeo = new THREE.BoxGeometry(1.06, 2.85, 0.38);
    const glowGeo = new THREE.PlaneGeometry(2.0, 2.75);

    const mound = new THREE.Mesh(moundGeo, mossMat);
    mound.position.set(0, 1.4, -1.75);
    mound.scale.set(1.35, 1.05, 0.95);
    mound.receiveShadow = true;

    const pL = new THREE.Mesh(pillarGeo, stoneMat);
    pL.position.set(-1.38, 1.65, 0);
    pL.castShadow = true;
    const pR = new THREE.Mesh(pillarGeo, stoneMat);
    pR.position.set(1.38, 1.65, 0);
    pR.castShadow = true;
    const lintel = new THREE.Mesh(lintelGeo, stoneMat);
    lintel.position.set(0, 3.45, 0);
    lintel.castShadow = true;
    const rune = new THREE.Mesh(runeGeo, this.extShortcutRuneMat);
    rune.position.set(0, 3.45, 0.64);

    const glow = new THREE.Mesh(glowGeo, this.extShortcutGlowMat);
    glow.position.set(0, 1.45, -0.45);

    this.extShortcutDoorL = new THREE.Mesh(doorGeo, doorMat);
    this.extShortcutDoorL.position.set(-0.54, 1.45, 0.1);
    this.extShortcutDoorR = new THREE.Mesh(doorGeo, doorMat);
    this.extShortcutDoorR.position.set(0.54, 1.45, 0.1);

    g.add(mound, pL, pR, lintel, rune, glow, this.extShortcutDoorL, this.extShortcutDoorR);
    this.rootGroup.add(g);

    physics.addStaticCapsule(
      [this.exteriorShortcutPos.x - 1.15, this.exteriorShortcutPos.y + 1.5, this.exteriorShortcutPos.z - 1.05],
      1.1,
      1.4,
    );
    this.ownedGeometries.push(moundGeo, pillarGeo, lintelGeo, runeGeo, doorGeo, glowGeo);
    this.ownedMaterials.push(stoneMat, doorMat, mossMat, this.extShortcutRuneMat, this.extShortcutGlowMat);
  }

  private syncExteriorShortcutVisual(unlocked: boolean): void {
    this.extShortcutUnlocked = unlocked;
    const shift = unlocked ? 0.88 : 0.0;
    this.extShortcutDoorL.position.x = -0.54 - shift;
    this.extShortcutDoorR.position.x = 0.54 + shift;
    this.extShortcutRuneMat.emissiveIntensity = unlocked ? 1.55 : 0.14;
    this.extShortcutGlowMat.opacity = unlocked ? 0.34 : 0.0;
  }

  updateExteriorShortcut(
    playerPos: THREE.Vector3,
    interactPressed: boolean,
    interactHint: string,
    onEnterSanctuaryShortcut: () => void,
    onExamineSealedDoor: () => void,
  ): InteractionPrompt | null {
    const d = Math.hypot(
      playerPos.x - this.exteriorShortcutPos.x,
      playerPos.z - this.exteriorShortcutPos.z,
    );
    if (d > 3.2) return null;
    if (this.extShortcutUnlocked) {
      if (interactPressed) onEnterSanctuaryShortcut();
      return {
        label: "Enter Ancient Stone Passage → Hidden Sanctuary",
        actionHint: interactHint,
        kind: "stone",
      };
    }
    if (interactPressed) onExamineSealedDoor();
    return {
      label: "Examine Sealed Woodland Stone Doorway",
      actionHint: interactHint,
      kind: "boundary",
    };
  }

  /** Prompts when Kiro stands at the temporary Part 01 gate or inspects the Broken River Bridge. */
  getWorldLandmarkPrompt(
    playerPos: THREE.Vector3,
    glimmerInspected: boolean,
    villageLanternRestored = true,
  ): { prompt: InteractionPrompt | null; nearBrokenBridge: boolean } {
    if (!glimmerInspected) {
      const g = this.definition.trailGate;
      const dx = playerPos.x - g.x;
      const dz = playerPos.z - g.z;
      if (dx * dx + dz * dz <= g.radius * g.radius) {
        return {
          prompt: {
            label: villageLanternRestored
              ? "Tangled Woodland Edge · Inspect the blue glimmer first"
              : "Tangled Woodland Edge · Check in with Elder Rowan & Willowbrook first",
            actionHint: "•",
            kind: "boundary",
          },
          nearBrokenBridge: false,
        };
      }
    }

    const b = this.definition.brokenBridge;
    const bx = playerPos.x - b.inspectPoint[0];
    const bz = playerPos.z - b.inspectPoint[2];
    if (bx * bx + bz * bz <= b.inspectRadius * b.inspectRadius) {
      return {
        prompt: {
          label: "Damaged River Bridge · Washed out (Repair awaits in Next Mission)",
          actionHint: "•",
          kind: "boundary",
        },
        nearBrokenBridge: true,
      };
    }

    return { prompt: null, nearBrokenBridge: false };
  }

  applyQuality(profile: QualityProfile, renderer: THREE.WebGLRenderer): void {
    this.lastQualityProfile = profile;
    this.viewDistanceScale = profile.viewDistanceScale;
    this.shadowsEnabled = profile.shadowsEnabled;
    const shadowReach = profile.shadowFrustumHalf + 14;
    this.shadowCullRangeSq = shadowReach * shadowReach;
    this.reducedMotion = profile.reducedMotion;
    this.terrainUniforms.uDetailStrength.value = profile.terrainDetailStrength;
    this.terrainUniforms.uAoStrength.value = profile.ambientOcclusionStrength;

    this.sky.applyQuality(profile, this.scene, this.definition.sky);
    this.sky.syncEnvironmentReflections(
      renderer,
      this.scene,
      profile.envReflections,
      profile.envIntensity,
    );
    this.starterLightstone.applyQuality(profile);
    this.officialLightstone.applyQuality(profile);
    this.pondLightstone.applyQuality(profile);
    this.firstGlimmer.applyQuality(profile);
    for (const g of this.trailGlimmers) g.applyQuality(profile);
    this.ancientSite.applyQuality(profile);
    this.silentPond.applyQuality(profile);
    this.fishSchools.applyQuality(profile);
    this.pondQuest.applyQuality(profile);
    this.tunnel.applyQuality(profile);
    this.sanctuary?.applyQuality(profile);
    this.whisperingGrove.applyQuality(profile);
    this.forgottenShrine.applyQuality(profile);
    this.lumi.applyQuality(profile);
    this.elderRowan.applyQuality(profile);
    this.malibanCollectibles.applyQuality(profile, this.isTouchDevice);
    this.groundDecals.applyQuality(
      profile,
      this.definition.sky.fogColor,
      this.definition.sky.fogNear,
      this.definition.sky.fogFar,
    );
    this.groundDetails.applyQuality(profile);
    this.waterSystem.applyQuality(
      profile,
      this.definition.sky.fogColor,
      this.definition.sky.fogNear,
      this.definition.sky.fogFar,
    );
    this.atmosphereExtras.applyQuality(profile, renderer.getPixelRatio());
    this.vegetation.applyQuality(profile);
    this.grass.applyQuality(
      profile,
      this.definition.sky.fogColor,
      this.definition.sky.fogNear,
      this.definition.sky.fogFar,
    );
    this.wildlife.applyQuality(profile);

    for (const b of this.buildingLods) {
      const wantShadow = b.castShadow && profile.shadowsEnabled && !b.usingLod1;
      if (b.shadowsActive !== wantShadow) {
        b.shadowsActive = wantShadow;
        b.lod0.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            (obj as THREE.Mesh).castShadow = wantShadow;
          }
        });
      }
    }
    const lampPower =
      profile.tier === "ultra" ? 2.55 : profile.tier === "high" ? 2.25 : 1.6;
    this.villageLampMaxPower = lampPower;
    for (let i = 0; i < this.lampLightSources.length; i++) {
      this.lampLightSources[i].intensity = lampPower;
      this.lampLightSources[i].enabled = profile.dynamicLampLights > 0;
    }
    this.villageLantern?.applyQuality(profile);
    this.lightPool.setMaxActive(profile.dynamicLampLights);

    this.dawnMotes.visible = profile.tier !== "low";
    this.dawnMotesMat.opacity = profile.tier === "ultra" ? 0.52 : profile.tier === "high" ? 0.44 : 0.3;
    this.lodAccum = 1.0;
  }

  /**
   * Pre-compiles ALL Three.js WebGL shaders for the entire Willowbrook scene during the A+ Loading Screen,
   * including story-hidden objects (Trail Glimmers & Lumi) so pressing E mid-gameplay has ZERO shader stutter!
   */
  prewarmShaders(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    const prevLumiVis = this.lumi.group.visible;
    const prevFirstGlimmerVis = this.firstGlimmer.group.visible;
    const prevTrailVis = this.trailGlimmers.map((g) => g.group.visible);
    const prevBldgLod1Vis = this.buildingLods.map((b) => (b.lod1 ? b.lod1.visible : false));

    this.lumi.group.visible = true;
    this.firstGlimmer.group.visible = true;
    for (const g of this.trailGlimmers) g.group.visible = true;
    for (const b of this.buildingLods) {
      if (b.lod1) b.lod1.visible = true;
    }

    renderer.compile(this.scene, camera);

    this.lumi.group.visible = prevLumiVis;
    this.firstGlimmer.group.visible = prevFirstGlimmerVis;
    for (let i = 0; i < this.trailGlimmers.length; i++) {
      this.trailGlimmers[i].group.visible = prevTrailVis[i];
    }
    for (let i = 0; i < this.buildingLods.length; i++) {
      const b = this.buildingLods[i];
      if (b.lod1) b.lod1.visible = prevBldgLod1Vis[i];
    }
  }

  getActiveShadowCasters(): number {
    if (!this.sky.sunLight.castShadow) return 0;
    let count = 0;
    const walk = (obj: THREE.Object3D): void => {
      if (!obj.visible) return;
      if ((obj as THREE.Mesh).isMesh && obj.castShadow) {
        count += 1;
      }
      for (let i = 0; i < obj.children.length; i++) {
        walk(obj.children[i]);
      }
    };
    walk(this.scene);
    return count;
  }

  getActiveParticleCount(): number {
    if (this.activeRegion === "sanctuary") {
      return (this.sanctuary?.getActiveParticleCount() ?? 0) + this.lumi.getActiveParticleCount();
    }
    if (this.exteriorCulled) {
      return this.tunnel.getActiveParticleCount() + (this.sanctuary?.getActiveParticleCount() ?? 0);
    }
    let trailParticles = 0;
    for (const g of this.trailGlimmers) {
      if (g.group.visible) trailParticles += g.getActiveParticleCount();
    }
    return (
      this.starterLightstone.getActiveParticleCount() +
      this.officialLightstone.getActiveParticleCount() +
      this.pondLightstone.getActiveParticleCount() +
      (this.firstGlimmer.group.visible ? this.firstGlimmer.getActiveParticleCount() : 0) +
      trailParticles +
      this.ancientSite.getActiveParticleCount() +
      this.silentPond.getActiveParticleCount() +
      this.whisperingGrove.getActiveParticleCount() +
      this.forgottenShrine.getActiveParticleCount() +
      this.lumi.getActiveParticleCount() +
      this.malibanCollectibles.getActiveParticleCount() +
      (this.villageLantern?.getActiveParticleCount() ?? 0) +
      this.atmosphereExtras.getActiveParticleCount() +
      (this.dawnMotes.visible ? DAWN_MOTE_COUNT : 0)
    );
  }

  getActiveFishCount(): number {
    if (this.activeRegion === "sanctuary") return 0;
    if (this.exteriorCulled) return this.tunnel.getActiveFishCount();
    return this.fishSchools.getActiveFishCount() + this.tunnel.getActiveFishCount();
  }

  getActiveWildlifeCount(): number {
    return this.wildlife.getActiveCount();
  }

  getBuildingLodCounts(): { lod0: number; lod1: number } {
    let lod0 = 0;
    let lod1 = 0;
    for (const b of this.buildingLods) {
      if (!b.lod1) continue;
      if (b.usingLod1) lod1 += 1;
      else lod0 += 1;
    }
    return { lod0, lod1 };
  }

  getWildlifeLodCounts(): { near: number; far: number } {
    return this.wildlife.getLodCounts();
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    playerFacingY: number,
    cameraPos: THREE.Vector3,
    freeCamActive = false,
    playerSpeed = 0,
    playerGrounded = true,
    onWaterSplash?: (intensity: number) => void,
    playerInPond = false,
    cameraUnderwater = false,
    cameraUnderwaterDepth = 0,
    fragmentFoundStates?: { pond: boolean; grove: boolean; shrine: boolean },
  ): void {
    this.elapsed += dt;

    const focusPos = freeCamActive ? cameraPos : playerPos;
    this.updateRegionStreaming(focusPos);
    if (this.tunnel.group.visible) {
      this.tunnel.update(dt, cameraPos);
    }

    // Skip exterior Willowbrook CPU updates entirely while exterior is occluded (deep inside cave or inside Sanctuary)!
    if (this.exteriorCulled) {
      this.sky.update(dt, focusPos, cameraPos);
      this.lumi.update(dt, playerPos, playerFacingY);
      return;
    }

    // 1. Rotate Old Windmill sails smoothly across LOD0 & LOD1
    if (!this.reducedMotion && this.windmillRotors.length > 0) {
      this.windmillAngle -= dt * 0.42;
      for (let i = 0; i < this.windmillRotors.length; i++) {
        this.windmillRotors[i].rotation.z = this.windmillAngle;
      }
    }

    // 2. Building & Bridge LOD0 <-> LOD1 + Shadow-Frustum Distance Culling (saves GPU shadow pass work!)
    const shadowFocusPos = freeCamActive ? cameraPos : playerPos;
    this.lodAccum += dt;
    if (this.lodAccum >= 0.14) {
      this.lodAccum = 0;
      for (let i = 0; i < this.buildingLods.length; i++) {
        const b = this.buildingLods[i];
        if (b.lod1) {
          const threshold = b.lodDistance * this.viewDistanceScale;
          const enterSq = (threshold + 2.5) ** 2;
          const exitSq = Math.max(8, threshold - 2.5) ** 2;
          const distSq = b.worldPos.distanceToSquared(cameraPos);
          if (!b.usingLod1 && distSq > enterSq) {
            b.usingLod1 = true;
            b.lod0.visible = false;
            b.lod1.visible = true;
          } else if (b.usingLod1 && distSq < exitSq) {
            b.usingLod1 = false;
            b.lod0.visible = true;
            b.lod1.visible = false;
          }
        }
        if (b.castShadow) {
          const wantShadow =
            this.shadowsEnabled &&
            !b.usingLod1 &&
            b.worldPos.distanceToSquared(shadowFocusPos) <= this.shadowCullRangeSq;
          if (wantShadow !== b.shadowsActive) {
            b.shadowsActive = wantShadow;
            b.lod0.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                (obj as THREE.Mesh).castShadow = wantShadow;
              }
            });
          }
        }
      }
    }

    // 3. Update trail glimmers gently
    for (const g of this.trailGlimmers) {
      if (g.group.visible) {
        g.update(dt, playerPos, false, "");
      }
    }

    // 4. Update sky, atmosphere extras, vegetation, grass, 6-species wildlife, Lumi, pooled lights & dawn motes
    this.sky.update(dt, focusPos, cameraPos);
    this.groundDecals.update(dt);
    this.waterSystem.update(dt, playerPos, playerSpeed, playerGrounded, onWaterSplash);
    this.silentPond.update(
      dt,
      playerPos,
      playerInPond,
      playerSpeed,
      cameraUnderwater,
      cameraUnderwaterDepth,
    );
    this.fishSchools.update(dt, playerPos, cameraPos);
    this.atmosphereExtras.update(dt, cameraPos);
    this.vegetation.update(dt, cameraPos, playerPos);
    this.grass.update(dt, playerPos, this.reducedMotion, cameraPos);
    this.wildlife.update(dt, cameraPos, playerPos);
    this.lumi.update(dt, playerPos, playerFacingY);

    // Sync lightweight emitter records into fixed 4-slot DynamicLightPool (ZERO shader recompiles!)
    this.starterLightSource.intensity = this.starterLightstone.getDesiredLightIntensity();
    this.starterLightSource.enabled = this.starterLightSource.intensity > 0.01;

    this.officialLightSource.intensity = this.officialLightstone.getDesiredLightIntensity();
    this.officialLightSource.enabled = this.officialLightSource.intensity > 0.01;

    this.pondLightstoneSource.intensity = this.pondLightstone.getDesiredLightIntensity();
    this.pondLightstoneSource.enabled = this.pondLightstoneSource.intensity > 0.01;

    if (fragmentFoundStates) {
      this.pondFragmentLightSource.enabled = !fragmentFoundStates.pond;
      this.silentPond.setFragmentGlowEnabled(!fragmentFoundStates.pond);
      this.groveFragmentLightSource.enabled = !fragmentFoundStates.grove;
      this.shrineFragmentLightSource.enabled = !fragmentFoundStates.shrine;
    }

    this.firstGlimmerLightSource.intensity = this.firstGlimmer.getDesiredLightIntensity();
    this.firstGlimmerLightSource.enabled = this.firstGlimmerLightSource.intensity > 0.01;

    if (this.villageLanternLightSource && this.villageLantern) {
      const lf = this.villageLantern.getLightFactor();
      this.villageLanternLightSource.intensity = this.villageLampMaxPower * lf;
      this.villageLanternLightSource.enabled = lf > 0.02;
      this.groundDecals.setOpeningLightVisibility(lf, this.firstGlimmer.group.visible ? 1 : 0);
    }

    for (let i = 0; i < this.trailGlimmers.length; i++) {
      const src = this.trailGlimmerLightSources[i];
      src.intensity = this.trailGlimmers[i].getDesiredLightIntensity();
      src.enabled = src.intensity > 0.01;
    }

    this.ancientLanternLightSource.intensity = this.ancientSite.getDesiredLightIntensity();
    this.ancientLanternLightSource.enabled = this.ancientLanternLightSource.intensity > 0.01;

    const lumiInt = this.lumi.getDesiredLightIntensity();
    this.lumiLightSource.intensity = lumiInt;
    this.lumiLightSource.enabled = lumiInt > 0.01;
    if (this.lumiLightSource.enabled) {
      const lp = this.lumi.getPosition();
      this.lumiLightSource.position.set(lp.x, lp.y + 0.3, lp.z);
    }

    this.lightPool.update(dt, focusPos);

    if (this.dawnMotes.visible) {
      const posAttr = this.dawnMotes.geometry.getAttribute("position") as THREE.BufferAttribute;
      const spd = this.reducedMotion ? 0.08 : 0.35;
      for (let i = 0; i < DAWN_MOTE_COUNT; i++) {
        const bx = this.dawnMoteBase[i * 3];
        const by = this.dawnMoteBase[i * 3 + 1];
        const bz = this.dawnMoteBase[i * 3 + 2];
        posAttr.setXYZ(
          i,
          bx + Math.sin(this.elapsed * spd + i * 0.7) * 0.65,
          by + Math.sin(this.elapsed * spd * 1.3 + i * 1.1) * 0.25,
          bz + Math.cos(this.elapsed * spd * 0.8 + i * 0.5) * 0.55,
        );
      }
      posAttr.needsUpdate = true;
    }
  }

  dispose(): void {
    this.scene.remove(this.rootGroup);
    this.scene.remove(this.subterraneanGroup);
    this.lightPool.dispose();
    this.sky.dispose(this.scene);
    this.terrain.dispose();
    this.starterLightstone.dispose();
    this.officialLightstone.dispose();
    this.pondLightstone.dispose();
    this.firstGlimmer.dispose();
    for (const g of this.trailGlimmers) g.dispose();
    this.ancientSite.dispose();
    this.silentPond.dispose();
    this.fishSchools.dispose();
    this.pondQuest.dispose();
    this.tunnel.dispose();
    this.sanctuary?.dispose();
    this.whisperingGrove.dispose();
    this.forgottenShrine.dispose();
    this.waterVolumes.clear();
    this.lumi.dispose();
    this.elderRowan.dispose();
    this.malibanCollectibles.dispose();
    this.villageLantern?.dispose();
    this.groundDecals.dispose();
    this.groundDetails.dispose();
    this.waterSystem.dispose();
    this.atmosphereExtras.dispose();
    this.vegetation.dispose();
    this.grass.dispose();
    this.wildlife.dispose();
    this.dawnMotesMat.map?.dispose();
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
  }
}
