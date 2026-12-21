import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import type { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ENVIRONMENT_ASSETS, VEGETATION_ASSETS } from "./config/assets";
import { getLevelById } from "./config/levels";
import { AssetManager } from "./engine/AssetManager";
import { AudioManager } from "./engine/AudioManager";
import { createCinematicPass } from "./engine/CinematicPass";
import { PhysicsWorld } from "./engine/PhysicsWorld";
import {
  QualityManager,
  presetDefaultsForGraphics,
  type QualityProfile,
} from "./engine/QualityManager";
import { SaveManager, formatKeyCodeLabel } from "./engine/SaveManager";
import { CameraController } from "./gameplay/CameraController";
import { InputManager } from "./gameplay/InputManager";
import { PlayerController } from "./gameplay/PlayerController";
import {
  ELDER_ROWAN_DIALOGUE,
  KIRO_GLIMMER_DISCOVERY_DIALOGUE,
  LUMI_AWAKENING_DIALOGUE,
  LUMI_CHECKIN_1_DIALOGUE,
  LUMI_CHECKIN_2_DIALOGUE,
  LUMI_RETURN_ALL_THREE_DIALOGUE,
  LUMI_RETURN_CURIOSITY_BARKS,
  LUMI_TRAPPED_DIALOGUE,
  LUMI_TRAPPED_WAITING_BARK,
  MissionStateMachine,
  ROWAN_AFTER_DIALOGUE_MAP_REMINDER,
  ROWAN_AFTER_MAP_CHECKPOINT_REMINDER,
  ROWAN_EARLY_BARK,
  ROWAN_LANTERN_REMINDER_BARK,
  ROWAN_LANTERN_RESTORED_DIALOGUE,
  ROWAN_MORNING_DIALOGUE,
  ROWAN_POST_MISSION_BARK,
  ROWAN_REFLECTOR_HINT_BARK,
  SANCTUARY_AWAKENED_DIALOGUE,
  SANCTUARY_DISCOVERY_DIALOGUE,
} from "./mission/MissionStateMachine";
import type {
  ActiveWorldMode,
  CustomMapMarker,
  DebugMetrics,
  EnvironmentAssetKey,
  GameMode,
  InteractionPrompt,
  MalibanCollectibleDefinition,
  MalibanProductId,
  UserSettings,
  VegetationAssetKey,
} from "./types/game";
import { GameUI, type MapJournalTab } from "./ui/GameUI";
import type { WorldMarkerSpec } from "./ui/WorldMarkerSystem";
import { LevelManager } from "./world/LevelManager";
import type { CameraUnderwaterResult, WaterVolumeQueryResult } from "./world/WaterVolumeSystem";
import { WillowbrookScene } from "./world/WillowbrookScene";
import {
  SILENT_POND_CAVE_MOUTH,
  SILENT_POND_SURFACE_Y,
  getWillowbrookHeight,
  sampleSilentPondInfo,
} from "./world/WillowbrookTerrain";

function detectInitialWorldMode(): ActiveWorldMode {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("scene") === "skyway") return "skyway";
  } catch {
    // Default cleanly to Mission 01 Willowbrook
  }
  return "willowbrook";
}

const WILLOWBROOK_VEG_KEYS: VegetationAssetKey[] = [
  "Tree_Emerald",
  "Tree_Blossom",
  "Tree_Golden_Umbrella",
  "Tree_Moonwillow",
  "Tree_Cloudpine",
  "Bush_Emerald",
  "Bush_Berry",
  "Bush_Blossom",
  "Flower_Daisy",
  "Flower_Sunburst",
  "Flower_Lavender",
  "Flower_Azure",
  "Mushroom_Red",
  "Mushroom_Golden",
  "Mushroom_Amethyst",
  "Mushroom_Cluster",
  "Plant_Fern",
  "Plant_Broadleaf",
  "Plant_Grass_Tuft",
];

export class Game {
  private readonly canvas: HTMLCanvasElement;
  private readonly uiRoot: HTMLElement;
  private readonly worldMode: ActiveWorldMode;

  private renderer: THREE.WebGLRenderer | null = null;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private cinematicPass: ShaderPass | null = null;
  private composerTarget: THREE.WebGLRenderTarget | null = null;
  private composerTargetSamples = -1;
  private useComposer = false;
  private readonly scene = new THREE.Scene();

  private readonly save = new SaveManager();
  private currentSettings: UserSettings;
  private readonly quality: QualityManager;
  private readonly audio: AudioManager;
  private readonly assets = new AssetManager();
  private readonly physics = new PhysicsWorld();
  private readonly input: InputManager;
  private readonly cameraController: CameraController;
  private readonly levelManager: LevelManager;
  private readonly ui: GameUI;

  private willowbrook: WillowbrookScene | null = null;
  private willowbrookWorldPristine = false;
  private mission: MissionStateMachine | null = null;
  private player: PlayerController | null = null;

  private mode: GameMode = "loading";
  private currentLevelId = 1;
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private levelElapsed = 0;
  private tabHidden = false;
  private hasMoved = false;
  private hasLooked = false;
  private prevCameraYaw = 0;
  private prevCameraPitch = 0;
  private safePosPersistAccum = 0;
  private pendingAutoLumiDialogue = false;
  private breathRespawnInProgress = false;
  private cameraUnderwaterMix = 0;
  private tunnelStallTimer = 0;
  private tunnelLastProgress = -1;
  private tunnelLostHintShown = false;
  private lastHudRegion: "exterior" | "tunnel" | "sanctuary" = "exterior";
  private customMapMarker: CustomMapMarker | null = null;
  private customMarkerBeamGroup: THREE.Group | null = null;
  private customMarkerRingMesh: THREE.Mesh | null = null;
  private customMarkerBeamMat: THREE.MeshBasicMaterial | null = null;
  private customMarkerRingMat: THREE.MeshBasicMaterial | null = null;

  // Reusable water-volume & camera submersion buffers (zero per-frame allocations!)
  private readonly waterSampleBuf: WaterVolumeQueryResult = {
    inWater: false,
    volumeId: null,
    surfaceY: -999,
    bedY: -999,
    columnDepth: 0,
    waterDepthAtFeet: 0,
    headSubmerged: false,
    swimmable: false,
    shoreDirX: 0,
    shoreDirZ: 1,
  };
  private readonly camUnderwaterBuf: CameraUnderwaterResult = {
    underwater: false,
    volumeId: null,
    surfaceY: -999,
    depthBelowSurface: 0,
  };

  // Performance telemetry (including rolling p50/p95 frame time ring buffer)
  private smoothFps = 60;
  private smoothFrameMs = 16.6;
  private readonly frameHistory = new Float32Array(120);
  private frameHistoryIndex = 0;
  private frameHistoryCount = 0;
  private debugUpdateAccum = 0;
  private lastFrameDrawCalls = 0;
  private lastFrameTriangles = 0;

  private readonly tmpCamRight = new THREE.Vector3();
  private readonly tmpToGlimmer = new THREE.Vector3();

  private readonly debugMetrics: DebugMetrics = {
    worldMode: "willowbrook",
    fps: 60,
    frameTimeMs: 16.6,
    p50FrameMs: 16.6,
    p95FrameMs: 16.6,
    drawCalls: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
    loadedBytes: 0,
    qualityPreset: "auto",
    resolvedQuality: "medium",
    pixelRatio: 1,
    bloomEnabled: false,
    dofEnabled: false,
    motionBlurEnabled: false,
    playerState: "idle",
    activeClip: "Idle",
    locomotionPlaybackRate: 1,
    achievedSpeed: 0,
    requestedSpeed: 0,
    footGroundOffset: 0,
    grounded: true,
    coyoteTimer: 0,
    velocity: [0, 0, 0],
    position: [0, 0, 0],
    colliderCount: 0,
    billboardedTrees: 0,
    instancedTrees: 0,
    buildingsLod0: 0,
    buildingsLod1: 0,
    wildlifeNearLod: 0,
    wildlifeFarLod: 0,
    freeCamActive: false,
    freeCamSpeed: 12,
    cameraPos: [0, 0, 0],
    activeGrassInstances: 0,
    activeFlowerInstances: 0,
    activeFloraInstances: 0,
    activeVines: 0,
    activeWildlife: 0,
    activeParticles: 0,
    activeShadowCasters: 0,
    pointerLocked: false,
    physicsSteps: 0,
    objectiveId: "m01_p01_explore_village",
    inWater: false,
    headSubmerged: false,
    cameraUnderwater: false,
    breathSeconds: 30,
    moonbreathSeconds: 0,
    activeFish: 0,
    activeRegion: "exterior",
    sanctuaryLoaded: false,
  };
  private progressiveHintLevel = 0;
  private lastHintObjectiveId = "";

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.canvas = canvas;
    this.uiRoot = uiRoot;
    this.worldMode = detectInitialWorldMode();
    this.debugMetrics.worldMode = this.worldMode;

    this.currentSettings = this.save.getSettings();
    this.quality = new QualityManager(this.currentSettings.quality, this.currentSettings.graphics);
    this.audio = new AudioManager(this.currentSettings.muted, this.currentSettings.volume);
    this.audio.setDawnMode(this.worldMode === "willowbrook");

    this.input = new InputManager(canvas);
    this.input.setKeyBindings(this.currentSettings.keyBindings);
    this.input.setShowTouchOnDesktop(this.currentSettings.mobile.showOnDesktop);
    this.input.onPointerLockStateChange((locked, unexpectedExit) => {
      this.ui.setPointerLockActive(locked, this.mode === "playing" && !this.input.isTouchDevice());
      if (unexpectedExit && this.mode === "playing") {
        this.setMode("paused");
      }
    });

    this.cameraController = new CameraController(
      Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
    );
    this.cameraController.setSettings({
      sensitivityX: this.currentSettings.cameraSensitivityX,
      sensitivityY: this.currentSettings.cameraSensitivityY,
      touchSensitivity: this.currentSettings.mobile.touchSensitivity,
      invertY: this.currentSettings.invertY,
    });
    this.levelManager = new LevelManager(this.scene, this.assets, this.physics);

    this.ui = new GameUI(this.uiRoot, this.input, this.assets, this.worldMode, {
      onStartNewGame: () => this.handleStartNewGame(),
      onContinueGame: () => this.handleContinueGame(),
      onResume: () => this.resumePlaying(),
      onPause: () => this.setMode("paused"),
      onReturnToTitle: () => this.returnToTitle(),
      onRestartSkyway: () => this.restartSkywayLevel(),
      onRetryLoad: () => {
        if (this.mode === "unsupported") {
          window.location.reload();
        } else {
          void this.loadActiveWorld();
        }
      },
      onDismissTutorial: () => {
        if (this.mission) {
          this.mission.setTutorialDismissed(true);
          this.save.saveMission01State(this.mission.toSaveState());
        }
      },
      onReplayTutorial: () => {
        this.hasMoved = false;
        this.hasLooked = false;
        if (this.mission) {
          this.mission.setTutorialDismissed(false);
          this.save.saveMission01State(this.mission.toSaveState());
        }
      },
      onOpenMapJournal: (tab) => this.handleOpenMapJournal(tab ?? "map", false),
      onCloseMapJournal: () => this.resumePlaying(),
      onSetCustomMapMarker: (req) => this.handleSetCustomMapMarker(req),
      onExamineLanternShell: () => this.handleExamineLanternShell(),
      onTouchLanternCrystal: () => this.handleTouchLanternCrystal(),
      onCloseLanternInspect: () => this.resumePlaying(),
      onContinueExploringMissionComplete: () => this.resumePlaying(),
      onUpdateSettings: (patch) => this.applySettingsPatch(patch),
      onResetControls: () => this.resetControls(),
      onRebindingChange: (active) => this.input.setRebindingActive(active),
      onToggleFullscreen: () => this.toggleFullscreen(),
      onToggleColliderDebug: () => this.physics.setDebugVisible(!this.physics.isDebugVisible()),
      onRequestHint: () => this.handleRequestProgressiveHint(),
      onSwitchDevScene: () => {
        const nextUrl = new URL(window.location.href);
        if (this.worldMode === "willowbrook") {
          nextUrl.searchParams.set("scene", "skyway");
        } else {
          nextUrl.searchParams.delete("scene");
        }
        window.location.assign(nextUrl.toString());
      },
      onPlayClickSound: () => {
        this.audio.unlock();
        this.audio.playClick();
      },
    });
    this.ui.syncSettings(this.currentSettings);
  }

  async init(): Promise<void> {
    const webgl = this.detectWebGL2Support();
    if (!webgl.supported) {
      this.mode = "unsupported";
      this.ui.showUnsupported(
        "WebGL 2 is not available on this browser or device. Please enable hardware acceleration or use a WebGL 2-capable browser.",
      );
      return;
    }

    this.quality.refineHardwareTierFromGpu(webgl.renderer, webgl.maxTextureSize);
    const initialProfile = this.quality.getProfile();
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: initialProfile.tier !== "low",
      powerPreference: "high-performance",
      alpha: false,
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.worldMode === "willowbrook" ? 1.06 : 1.04;
    this.renderer.shadowMap.enabled = initialProfile.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = false;

    this.canvas.addEventListener("webglcontextlost", this.handleContextLost, false);
    this.canvas.addEventListener("webglcontextrestored", this.handleContextRestored, false);

    this.configurePostProcessing(initialProfile);
    this.handleResize();

    this.quality.onChange((profile, pixelRatio) => this.applyQuality(profile, pixelRatio));
    window.addEventListener("resize", this.handleResize);
    window.addEventListener("orientationchange", this.handleResize);
    document.addEventListener("visibilitychange", this.handleVisibilityChange);

    await this.loadActiveWorld();
  }

  private async yieldPaintFrames(count = 2): Promise<void> {
    for (let i = 0; i < count; i++) {
      await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    }
  }

  private async runWithLoadingTransition(
    subtitle: string,
    initialStatus: string,
    task: (setProgress: (ratio: number, status: string) => void) => Promise<void>,
  ): Promise<void> {
    this.ui.setLoadingContext(subtitle);
    this.ui.setLoadingProgress(0.08, initialStatus);
    this.setMode("loading");
    await this.yieldPaintFrames(2);
    await task((ratio, status) => this.ui.setLoadingProgress(ratio, status));
    this.ui.setLoadingProgress(1, "Ready!");
    await this.yieldPaintFrames(1);
  }

  private async loadActiveWorld(): Promise<void> {
    if (!this.renderer) return;
    try {
      this.ui.setLoadingContext(
        this.worldMode === "willowbrook"
          ? "Mission 01 · The Forgotten Light"
          : "Skyway Prototype",
      );
      this.setMode("loading");
      this.ui.setLoadingProgress(0.05, "Initializing physics engine...");
      await this.physics.init();
      if (import.meta.env.DEV) {
        this.physics.attachDebugScene(this.scene);
      }

      if (this.worldMode === "willowbrook") {
        const { character } = await this.assets.loadMission01Core(
          WILLOWBROOK_VEG_KEYS,
          (ratio, label) => {
            this.ui.setLoadingProgress(0.08 + ratio * 0.52, label);
          },
        );
        const profile = this.quality.getProfile();
        // Mobile-aware preload strategy: always preload core NPCs & Lantern (~2.5MB, zero E-key lag),
        // skip wildlife on Low, preload lightweight Far-LOD only on Medium, full Near+Far on High/Ultra!
        const includeWildlife = profile.tier !== "low";
        const includeNearWildlife = profile.wildlifeUseNearLod && !this.input.isTouchDevice();
        await this.assets.preloadMission01RuntimeExtras(
          includeWildlife,
          includeNearWildlife,
          (ratio, label) => {
            this.ui.setLoadingProgress(0.6 + ratio * 0.2, label);
          },
        );

        const includeHighMaliban =
          !this.input.isTouchDevice() && (profile.tier === "high" || profile.tier === "ultra");
        this.ui.setLoadingProgress(0.81, "Preparing Maliban discoveries...");
        await this.assets.preloadMalibanAssets(includeHighMaliban, (label) => {
          this.ui.setLoadingProgress(0.83, label);
        });

        this.ui.setLoadingProgress(0.86, "Building Willowbrook valley...");
        await this.yieldPaintFrames(1);
        this.ensurePlayerCreated(character.scene, character.animations);
        this.buildWillowbrookWorld();

        this.ui.setLoadingProgress(0.94, "Optimizing twilight shaders...");
        await this.yieldPaintFrames(1);
        this.willowbrook?.prewarmShaders(this.renderer, this.cameraController.camera);
      } else {
        const envKeys = Object.keys(ENVIRONMENT_ASSETS) as EnvironmentAssetKey[];
        const vegKeys = Object.keys(VEGETATION_ASSETS) as VegetationAssetKey[];
        const { character } = await this.assets.loadAll(envKeys, vegKeys, (ratio, label) => {
          this.ui.setLoadingProgress(0.1 + ratio * 0.85, label);
        });
        this.ensurePlayerCreated(character.scene, character.animations);
        this.loadSkywayLevel(this.currentLevelId);
      }

      this.ui.setLoadingProgress(1, "Ready!");
      await this.yieldPaintFrames(1);
      this.setMode("title");

      if (this.save.wasCorruptSaveRecovered()) {
        this.ui.showToast("Previous save data was unreadable and has been safely reset.", true);
      }

      if (import.meta.env.DEV) {
        this.exposeDevHandle();
      }

      if (this.rafId === null) {
        this.lastTimestamp = performance.now();
        this.rafId = window.requestAnimationFrame(this.loop);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load LUMORA assets.";
      this.ui.showLoadError(`Could not load game assets: ${msg}`);
    }
  }

  private ensurePlayerCreated(scene: THREE.Group, animations: THREE.AnimationClip[]): void {
    if (this.player) return;
    this.player = new PlayerController(scene, animations, this.physics, this.audio);
    this.player.onRespawn(() => {
      this.ui.showToast(
        this.worldMode === "willowbrook"
          ? "Returned safely to the Willowbrook Lightstone."
          : "Back at the Light Beacon!",
      );
    });
    this.scene.add(this.player.root);
  }

  private buildWillowbrookWorld(): void {
    if (!this.player || !this.renderer) return;
    this.willowbrook?.dispose();
    this.disposeCustomMarkerBeam();
    this.willowbrook = null;
    this.customMapMarker = null;
    this.physics.resetWorld();

    const initialMaliban = this.save.getMalibanCollection();
    const wb = new WillowbrookScene(
      this.scene,
      this.assets,
      this.physics,
      this.quality.getProfile(),
      this.renderer,
      initialMaliban,
      this.input.isTouchDevice(),
    );
    this.willowbrook = wb;

    const saved = this.save.getMission01Save();
    this.willowbrookWorldPristine = saved === null && initialMaliban.collectedIds.length === 0;
    this.mission = new MissionStateMachine(wb.definition.spawn, saved);
    this.syncWillowbrookWorldToMission(true, true);

    const spawn = saved ? this.mission.getLastValidSpawn() : wb.definition.spawn;
    this.player.configureSpawn(spawn.position, spawn.facingY, wb.definition.fallResetY, true);
    this.player.setBreathAccessibility(this.currentSettings.breathAccessibility);
    this.player.onWaterSplash((intensity) => {
      if (this.mode === "playing") {
        this.audio.playWaterSplash(intensity);
        if (this.waterSampleBuf.volumeId === "silent_pond") {
          this.willowbrook?.silentPond.spawnRipple(
            this.player!.position.x,
            this.player!.position.z,
            intensity,
          );
        }
      }
    });
    this.player.onBreathDepleted(() => this.handleBreathDepleted());
    this.cameraController.snapBehind(this.player.getCameraFocusTarget(), spawn.facingY);

    if (this.mission.getFlags().lumiCompanionActive) {
      wb.lumi.activateFollowNear(this.player.position, spawn.facingY);
    }

    this.refreshMissionTitleAndHud();
  }

  private handleBreathDepleted(): void {
    if (this.breathRespawnInProgress || !this.player || !this.mission || !this.willowbrook) return;
    this.breathRespawnInProgress = true;
    this.input.clearTransient();
    this.ui.showToast("Out of breath — returning safely to your last Lightstone checkpoint...", true);
    this.ui.triggerBreathFadeRespawn(() => {
      if (!this.player || !this.mission || !this.willowbrook) {
        this.breathRespawnInProgress = false;
        return;
      }
      // Return Kiro safely to the last activated checkpoint while preserving ALL collected fragments & progress!
      const cpId = this.mission.getActiveLightstoneId();
      if (cpId === "ls_hidden_sanctuary") {
        this.willowbrook.ensureSanctuaryBuilt();
      }
      const cp =
        cpId === "ls_hidden_sanctuary" && this.willowbrook.sanctuary
          ? this.willowbrook.sanctuary.lightstone
          : cpId === "ls_silent_pond"
            ? this.willowbrook.pondLightstone
            : cpId === "ls_willowbrook_square"
              ? this.willowbrook.officialLightstone
              : this.willowbrook.starterLightstone;
      this.player.setCheckpoint(cp.spawnPosition, cp.facingY);
      this.player.respawn();
      this.willowbrook.updateRegionStreaming(this.player.position);
      this.cameraController.snapBehind(this.player.getCameraFocusTarget(), cp.facingY);
      this.willowbrook.setCameraUnderwaterFog(false, 0);
      this.audio.setUnderwaterMode(false, 0);
      this.breathRespawnInProgress = false;
      this.ui.showToast(`Returned safely to ${cp.name}. Your discoveries are preserved.`);
    });
  }

  private syncWillowbrookWorldToMission(includeResetLumi = false, instantLantern = false): void {
    if (!this.willowbrook || !this.mission || !this.player) return;
    const f = this.mission.getFlags();
    this.willowbrook.firstGlimmer.setInspected(f.glimmerInspected);
    this.willowbrook.syncStoryVisuals(
      f.villageReflectorFound,
      f.villageLanternRestored,
      f.glimmerInspected,
      f.lanternPulseTriggered,
      f.lumiAwakened,
      f.mapExamined,
      f.officialCheckpointActivated,
      instantLantern,
      {
        lumiRescueRequested: f.lumiRescueRequested,
        pondLightstoneActivated: f.pondLightstoneActivated,
        moonbreathMushroomsFound: f.moonbreathMushroomsFound,
        moonbreathStoneActivated: f.moonbreathStoneActivated,
        sanctuaryLightstoneActivated: f.sanctuaryLightstoneActivated,
        sanctuaryPedestalDiscovered: f.sanctuaryPedestalDiscovered,
        sanctuaryMechanismExamined: f.sanctuaryMechanismExamined,
        sanctuaryConduit1Active: f.sanctuaryConduit1Active,
        sanctuaryCluesFound: f.sanctuaryCluesFound,
        sanctuaryConduit2Active: f.sanctuaryConduit2Active,
        sanctuaryConduit3Active: f.sanctuaryConduit3Active,
        sanctuaryAwakened: f.sanctuaryAwakened,
        sanctuaryPuzzleSolved: f.sanctuaryPuzzleSolved,
        sanctuaryShortcutUnlocked: f.sanctuaryShortcutUnlocked,
        fragmentSanctuaryFound: f.fragmentSanctuaryFound,
        fragmentPondFound: f.fragmentPondFound,
        groveObstructionCleared: f.groveObstructionCleared,
        fragmentGroveFound: f.fragmentGroveFound,
        shrineSolved: f.shrineSolved,
        fragmentShrineFound: f.fragmentShrineFound,
        fragmentsPlacedCount: f.fragmentsPlacedCount,
      },
    );
    this.willowbrook.malibanCollectibles.syncState(
      this.save.getMalibanCollection(),
      f.glimmerInspected,
      f.lumiAwakened,
    );
    if (f.lumiCompanionActive && !this.willowbrook.lumi.isActive()) {
      this.willowbrook.lumi.activateFollowNear(this.player.position, this.player.getFacingYaw());
    } else if (!f.lumiCompanionActive && !f.lumiAwakened && includeResetLumi) {
      this.willowbrook.lumi.hide();
    }
    this.ui.setMapUnlocked(this.worldMode === "willowbrook");
  }

  private refreshMissionTitleAndHud(): void {
    if (!this.willowbrook || !this.mission) return;
    const hasSave = this.save.hasValidMission01Save();
    const activeObj = this.mission.getActiveObjective();
    const f = this.mission.getFlags();
    const summary = hasSave
      ? f.mission01Complete
        ? "Saved · Mission 01 Complete (Explore with Lumi)"
        : `Saved · Part 0${this.mission.getActivePart()} — ${activeObj.title}`
      : null;

    this.ui.configureMission01Title(
      this.willowbrook.definition.chapterLabel,
      this.willowbrook.definition.storyIntro,
      hasSave,
      summary,
    );
    const fragCount = this.mission.getFragmentsFoundCount();
    const activeReg = this.willowbrook.getActiveRegion();
    let progressSummary: string | null = null;
    let eyebrowOverride: string | null = null;

    if (activeReg === "sanctuary" && f.sanctuaryDiscovered && !f.fragmentSanctuaryFound) {
      eyebrowOverride = "THE HIDDEN SANCTUARY";
      const conduits = this.mission.getSanctuaryConduitsCount();
      if (f.sanctuaryAwakened) {
        progressSummary = "Ancient Connections: 3/3 · Barrier Dissolved";
      } else if (f.sanctuaryMechanismExamined || conduits > 0) {
        const clueSuffix =
          !f.sanctuaryConduit2Active && f.sanctuaryCluesFound.length > 0
            ? ` · Clues: ${f.sanctuaryCluesFound.length}/3`
            : "";
        progressSummary = `Ancient Connections: ${conduits}/3${clueSuffix}`;
      }
    } else if (f.lumiRescueRequested && !f.lumiAwakened) {
      const mushSuffix =
        !f.moonbreathStoneActivated && (f.moonbreathStoneInspected || f.moonbreathMushroomsFound.length > 0)
          ? ` · Moonbreath Mushrooms: ${f.moonbreathMushroomsFound.length}/3`
          : "";
      progressSummary = `Light Fragments: ${fragCount}/3${mushSuffix}`;
    }
    this.ui.setObjective(
      activeObj,
      f.mission01Complete,
      this.mission.getActivePart(),
      progressSummary,
      eyebrowOverride,
    );
    const malibanSnap = this.willowbrook.malibanCollectibles.getCollectionSnapshot(
      this.save.getMalibanCollection(),
      f.glimmerInspected,
      f.lumiAwakened,
    );
    this.ui.setMalibanProgress(malibanSnap.totalCollected, malibanSnap.totalCollectibles);
    this.ui.setMapUnlocked(this.worldMode === "willowbrook");
  }

  private handleStartNewGame(): void {
    if (this.mode === "loading") return;
    this.audio.unlock();
    if (this.worldMode === "willowbrook") {
      if (!this.player || !this.renderer) return;

      const enterFreshWillowbrookGameplay = () => {
        if (!this.mission || !this.player) return;
        this.willowbrookWorldPristine = false;
        this.mission.markOpeningCinematicSeen();
        if (this.player.isGrounded() && !this.player.isInWater()) {
          this.mission.updateLastValidSpawn(
            [this.player.position.x, this.player.position.y + 0.04, this.player.position.z],
            this.player.getFacingYaw(),
          );
        }
        const writeRes = this.save.saveMission01State(this.mission.toSaveState());
        this.refreshMissionTitleAndHud();
        this.cameraController.snapBehind(
          this.player.getCameraFocusTarget(),
          this.player.getFacingYaw(),
        );
        this.lastTimestamp = performance.now();
        this.setMode("playing");
        this.ui.setTutorialHint(
          this.mission.getActiveTutorialHint(
            this.currentSettings.keyBindings,
            this.input.isTouchDevice(),
            false,
            false,
            false,
            this.currentSettings.companionHints,
          ),
        );
        this.input.requestPointerLock();
        if (!writeRes.ok) {
          this.ui.showToast(`Storage unavailable: progress may not persist (${writeRes.error})`, true);
        } else {
          this.ui.showToast("Welcome to Willowbrook — explore the village at dawn.");
        }
      };

      // Fast path: startup already built and shader-prewarmed a fresh world — enter gameplay instantly!
      if (this.willowbrook && this.mission && this.willowbrookWorldPristine) {
        this.cameraController.setFreeCam(false);
        this.cameraController.clearCinematicFocus();
        this.audio.setAmbienceDuck(1.0);
        this.ui.setFreeCamBanner(false);
        this.pendingAutoLumiDialogue = false;
        this.hasMoved = false;
        this.hasLooked = false;
        this.levelElapsed = 0;
        enterFreshWillowbrookGameplay();
        return;
      }

      const renderer = this.renderer;
      void this.runWithLoadingTransition(
        "Mission 01 · Welcome to Willowbrook",
        "Preparing a fresh dawn in Willowbrook...",
        async (setProgress) => {
          this.cameraController.setFreeCam(false);
          this.cameraController.clearCinematicFocus();
          this.audio.setAmbienceDuck(1.0);
          this.ui.setFreeCamBanner(false);
          this.save.clearMission01Save();
          this.pendingAutoLumiDialogue = false;
          this.hasMoved = false;
          this.hasLooked = false;
          this.levelElapsed = 0;

          setProgress(0.35, "Resetting village landmarks & trails...");
          await this.yieldPaintFrames(1);
          this.buildWillowbrookWorld();
          if (!this.willowbrook || !this.mission) return;

          setProgress(0.76, "Warming graphics shaders...");
          await this.yieldPaintFrames(1);
          this.willowbrook.prewarmShaders(renderer, this.cameraController.camera);
        },
      ).then(() => {
        enterFreshWillowbrookGameplay();
      });
    } else {
      this.startSkywayPlaying();
    }
  }

  private handleContinueGame(): void {
    if (this.mode === "loading") return;
    this.audio.unlock();
    if (this.worldMode !== "willowbrook" || !this.willowbrook || !this.player) {
      this.startSkywayPlaying();
      return;
    }
    this.willowbrookWorldPristine = false;
    const saved = this.save.getMission01Save();
    this.mission = new MissionStateMachine(this.willowbrook.definition.spawn, saved);
    this.pendingAutoLumiDialogue = false;

    const spawn = this.mission.getLastValidSpawn();
    if (spawn.position[0] < -68) {
      this.willowbrook.ensureSanctuaryBuilt();
    }
    this.player.configureSpawn(
      spawn.position,
      spawn.facingY,
      this.willowbrook.definition.fallResetY,
      false,
    );
    this.willowbrook.updateRegionStreaming(this.player.position);
    this.cameraController.snapBehind(this.player.getCameraFocusTarget(), spawn.facingY);
    this.syncWillowbrookWorldToMission(true, true);
    this.refreshMissionTitleAndHud();
    this.lastTimestamp = performance.now();
    this.setMode("playing");
    this.input.requestPointerLock();
    this.ui.showToast("Resumed Willowbrook progress.");
  }

  private returnToTitle(): void {
    this.cameraController.setFreeCam(false);
    this.ui.setFreeCamBanner(false);
    if (this.worldMode === "willowbrook" && this.mission && this.player) {
      this.persistSafeMissionProgress();
      this.refreshMissionTitleAndHud();
    }
    this.setMode("title");
  }

  private persistSafeMissionProgress(): void {
    if (!this.mission || !this.player) return;
    if (this.player.isGrounded() && !this.player.isInWater()) {
      this.mission.updateLastValidSpawn(
        [this.player.position.x, this.player.position.y + 0.04, this.player.position.z],
        this.player.getFacingYaw(),
      );
    }
    this.save.saveMission01State(this.mission.toSaveState());
  }

  // --- Mission 01 Rescue of the Lost Light Interactive Story Handlers ---

  private handleOpenLanternInspect(): void {
    if (!this.mission || !this.mission.canInspectLantern()) return;
    const f = this.mission.getFlags();
    this.setMode("inspect");
    this.ui.openLanternInspect(f.lanternShellExamined);
  }

  private handleExamineLanternShell(): void {
    if (!this.mission) return;
    const res = this.mission.tryExamineLanternShell();
    if (res.changed) {
      this.audio.playGlimmerDiscovery();
      this.ui.updateLanternInspectState(true);
      if (res.toast) this.ui.showToast(res.toast);
      this.persistSafeMissionProgress();
    }
  }

  /** Step 2 of lantern inspect -> triggers Trapped Lumi's canonical plea for the 3 missing crystal pieces! */
  private handleTouchLanternCrystal(): void {
    if (!this.mission || !this.willowbrook || !this.player) return;
    this.mission.tryTouchLanternCrystal();
    this.player.triggerInteractAnimation();
    this.willowbrook.ancientSite.triggerPulse();
    this.audio.playLanternPulse();

    this.setMode("dialogue");
    this.ui.openDialogue(
      LUMI_TRAPPED_DIALOGUE,
      (line) => this.audio.playDialogueAdvance(line.speaker),
      () => {
        if (!this.mission) return;
        const res = this.mission.completeLumiRescueRequest();
        this.syncWillowbrookWorldToMission(false);
        this.persistSafeMissionProgress();
        this.refreshMissionTitleAndHud();
        if (res.toast) this.ui.showToast(res.toast);
        this.resumePlaying();
      },
    );
  }

  /** Handles returning to trapped Lumi: Section 8 reunion dialogue, progressive 1-by-1 fragment placement & Section 9 Finale! */
  private handleLanternCheckInOrPlaceFragments(): void {
    if (!this.mission || !this.willowbrook || !this.player) return;
    const f = this.mission.getFlags();
    const foundCount = this.mission.getFragmentsFoundCount();

    // Section 8: First return with all 3 Light Fragments triggers emotional reunion before installing!
    if (foundCount >= 3 && f.fragmentsPlacedCount === 0 && !f.lumiReturnAllThreeDialogueSeen) {
      this.mission.markLumiReturnAllThreeDialogueSeen();
      this.persistSafeMissionProgress();
      this.setMode("dialogue");
      this.ui.openDialogue(
        LUMI_RETURN_ALL_THREE_DIALOGUE,
        (line) => this.audio.playDialogueAdvance(line.speaker),
        () => {
          this.ui.showToast("Install the 3 Light Fragments one by one into the damaged lantern.");
          this.resumePlaying();
        },
      );
      return;
    }

    // If player has unplaced collected fragments, install ONE piece cleanly with magical feedback!
    if (foundCount > f.fragmentsPlacedCount) {
      const place = this.mission.placeNextFragmentInLantern();
      if (!place.changed) return;
      this.player.triggerInteractAnimation();
      this.audio.playFragmentPlaced(place.placed);
      this.willowbrook.ancientSite.triggerPulse();
      this.syncWillowbrookWorldToMission(false);
      this.persistSafeMissionProgress();
      this.refreshMissionTitleAndHud();

      // Section 9: Emotional Rescue Finale upon installing the 3rd and final Light Fragment!
      if (place.isFinal) {
        this.audio.setAmbienceDuck(0.14); // Forest ambience hushes cleanly!
        this.willowbrook.ancientSite.triggerFinaleReleaseBurst();
        this.player.triggerReliefEmote();
        this.audio.playLumiFreedTheme();
        const lp = this.willowbrook.definition.ancientTree.lanternPosition;
        this.willowbrook.lumi.startAwakening(lp, this.player.position);
        // Gentle warm camera framing showing Kiro & emerging Lumi (respects reduced motion)
        const reduced = this.quality.getProfile().reducedMotion;
        const lookMid = new THREE.Vector3(
          (this.player.position.x + lp[0]) * 0.5,
          lp[1] + 1.25,
          (this.player.position.z + lp[2]) * 0.5,
        );
        const camSpot = new THREE.Vector3(
          lookMid.x + 2.6,
          lookMid.y + 0.95,
          lookMid.z + 3.8,
        );
        this.cameraController.setCinematicFocus(camSpot, lookMid, reduced);
        this.pendingAutoLumiDialogue = true;
        this.ui.showToast("The restored crystal shines — Lumi slowly emerges from the ancient lantern!");
        return;
      }

      // Optional non-repeating emotional check-in dialogue after placing 1st or 2nd fragment!
      if (place.placed === 1 && !f.lumiCheckIn1Seen) {
        this.mission.markLumiCheckInSeen(1);
        this.persistSafeMissionProgress();
        this.setMode("dialogue");
        this.ui.openDialogue(
          LUMI_CHECKIN_1_DIALOGUE,
          (line) => this.audio.playDialogueAdvance(line.speaker),
          () => this.resumePlaying(),
        );
        return;
      }
      if (place.placed === 2 && !f.lumiCheckIn2Seen) {
        this.mission.markLumiCheckInSeen(2);
        this.persistSafeMissionProgress();
        this.setMode("dialogue");
        this.ui.openDialogue(
          LUMI_CHECKIN_2_DIALOGUE,
          (line) => this.audio.playDialogueAdvance(line.speaker),
          () => this.resumePlaying(),
        );
        return;
      }

      this.ui.showToast(
        `Installed Light Fragment (${place.placed}/3) into the damaged lantern!`,
      );
      return;
    }

    // No new unplaced fragments yet -> gentle non-repetitive encouragement from trapped Lumi
    this.setMode("dialogue");
    this.ui.openDialogue(
      LUMI_TRAPPED_WAITING_BARK,
      (line) => this.audio.playDialogueAdvance(line.speaker),
      () => this.resumePlaying(),
    );
  }

  private startLumiAwakeningDialogue(): void {
    if (!this.mission || !this.willowbrook || !this.mission.canAwakenLumi()) return;
    this.pendingAutoLumiDialogue = false;
    this.willowbrook.lumi.setDialogueMode("Excited");
    this.audio.playLumiChime();
    this.setMode("dialogue");
    this.ui.openDialogue(
      LUMI_AWAKENING_DIALOGUE,
      (line) => {
        this.audio.playDialogueAdvance(line.speaker);
        if (line.lumiAnim) {
          this.willowbrook?.lumi.setDialogueMode(line.lumiAnim);
        }
      },
      () => {
        if (!this.mission || !this.willowbrook || !this.player) return;
        this.cameraController.clearCinematicFocus();
        this.audio.setAmbienceDuck(1.0);
        const res = this.mission.completeLumiAwakening();
        this.willowbrook.lumi.resumeFollow();
        this.syncWillowbrookWorldToMission(false);
        this.audio.playLumiChime();
        this.persistSafeMissionProgress();
        this.refreshMissionTitleAndHud();
        const savedMaliban = this.save.getMalibanCollection();
        const hasClearingReward = savedMaliban.collectedIds.includes("maliban_clearing_classique_02");
        if (!hasClearingReward) {
          this.ui.showToast(
            "Lumi is free! A special golden Maliban Classique Tin now shimmers beside the Ancient Tree roots.",
          );
        } else if (res.toast) {
          this.ui.showToast(res.toast);
        }
        this.resumePlaying();
      },
    );
  }

  // --- Area 1 (Silent Pond), Area 2 (Whispering Grove) & Area 3 (Forgotten Shrine) Handlers ---

  private handleInspectMoonbreathStone(): void {
    if (!this.mission || !this.player) return;
    this.player.triggerInteractAnimation();
    const res = this.mission.markMoonbreathStoneInspected();
    const count = this.mission.getFlags().moonbreathMushroomsFound.length;
    this.persistSafeMissionProgress();
    this.setMode("dialogue");
    this.ui.openDialogue(
      [
        {
          speaker: "Kiro",
          portrait: "kiro",
          text: "Ancient mushroom and water symbols are carved into this stone, with three shallow recesses along its ledge.",
        },
        {
          speaker: "Kiro",
          portrait: "kiro",
          text:
            count > 0
              ? `I've gathered ${count} of 3 glowing Moonbreath Mushrooms so far. Placing all three here should summon a magical underwater air bubble!`
              : "Three glowing Moonbreath Mushrooms must grow nearby — maybe beneath a big ancient tree, near the northern waterfall rocks, and inside a shaded woodland alcove.",
        },
      ],
      (line) => this.audio.playDialogueAdvance(line.speaker),
      () => {
        if (res.toast) this.ui.showToast(res.toast);
        this.resumePlaying();
      },
    );
  }

  private handleCollectMoonbreathMushroom(id: string, label: string): void {
    if (!this.mission || !this.player) return;
    this.player.triggerInteractAnimation();
    this.audio.playMushroomCollect();
    const res = this.mission.collectMoonbreathMushroom(id, label);
    if (res.changed) {
      this.syncWillowbrookWorldToMission(false);
      this.persistSafeMissionProgress();
      this.refreshMissionTitleAndHud();
      if (res.toast) this.ui.showToast(res.toast);
    }
  }

  private handleActivateMoonbreathStone(): void {
    if (!this.mission || !this.player) return;
    this.player.triggerInteractAnimation();
    this.audio.playMoonbreathActivate();
    const res = this.mission.activateMoonbreathStone();
    this.player.activateMoonbreath(120);
    this.syncWillowbrookWorldToMission(false);
    this.persistSafeMissionProgress();
    this.refreshMissionTitleAndHud();
    if (res.toast) this.ui.showToast(res.toast);
  }

  private handleRechargeMoonbreath(): void {
    if (!this.player) return;
    this.player.triggerInteractAnimation();
    this.audio.playMoonbreathActivate();
    this.player.activateMoonbreath(120);
    this.ui.showToast("Moonbreath Aura recharged — 120 seconds of underwater protection!");
  }

  private handleExaminePondDeepSeal(): void {
    if (!this.mission || !this.player) return;
    const f = this.mission.getFlags();
    this.player.triggerInteractAnimation();
    if (!f.lumiRescueRequested) {
      this.ui.showToast("A glowing blue crystal sleeps beneath the deep water — investigate the Ancient Tree Clearing first.");
      return;
    }
    this.ui.showToast(
      "This deep submerged passage runs far beneath the cliffs! Awaken the carved Moonbreath Stone on the Silent Pond shore (3 glowing Moonbreath Mushrooms) for 120s of underwater protection.",
    );
  }

  private handleDiscoverSanctuaryPassage(): void {
    if (!this.mission) return;
    const res = this.mission.markSanctuaryPassageDiscovered();
    if (res.changed) {
      this.audio.playGlimmerDiscovery();
      this.willowbrook?.prefetchSanctuaryAsync();
      this.refreshMissionTitleAndHud();
      this.save.saveMission01State(this.mission.toSaveState());
      if (res.toast) this.ui.showToast(res.toast);
    }
  }

  private handleDiscoverHiddenSanctuary(): void {
    if (!this.mission) return;
    const res = this.mission.markSanctuaryDiscovered();
    if (!res.changed) return;
    this.audio.playVillageLanternRestored();
    this.refreshMissionTitleAndHud();
    this.persistSafeMissionProgress();
    this.setMode("dialogue");
    this.ui.openDialogue(
      SANCTUARY_DISCOVERY_DIALOGUE,
      (line) => this.audio.playDialogueAdvance(line.speaker),
      () => {
        if (res.toast) this.ui.showToast(res.toast);
        this.resumePlaying();
      },
    );
  }

  private handleActivateSanctuaryLightstone(): void {
    if (!this.mission || !this.willowbrook?.sanctuary || !this.player) return;
    const cp = this.willowbrook.sanctuary.lightstone;
    this.player.triggerInteractAnimation();
    this.player.setCheckpoint(cp.spawnPosition, cp.facingY);
    this.audio.playCheckpoint();
    const res = this.mission.markSanctuaryLightstoneActivated();
    this.mission.updateLastValidSpawn(
      [cp.spawnPosition.x, cp.spawnPosition.y, cp.spawnPosition.z],
      cp.facingY,
      cp.id,
    );
    this.save.saveMission01State(this.mission.toSaveState());
    this.refreshMissionTitleAndHud();
    this.ui.showToast(res.toast ?? "Progress saved at Hidden Sanctuary A Plus TV Lightstone!");
  }

  private handleDiscoverSanctuaryPedestal(): void {
    if (!this.mission) return;
    const res = this.mission.markSanctuaryPedestalDiscovered();
    if (!res.changed) return;
    this.audio.playGlimmerDiscovery();
    this.persistSafeMissionProgress();
    this.refreshMissionTitleAndHud();
    if (res.toast) this.ui.showToast(res.toast);
  }

  private handleExaminePedestalLocked(conduitsDone: number): void {
    if (!this.mission || !this.player) return;
    this.player.triggerInteractAnimation();
    const res = this.mission.markSanctuaryMechanismExamined();
    this.persistSafeMissionProgress();
    this.refreshMissionTitleAndHud();
    if (conduitsDone === 0) {
      this.ui.showToast("Three ancient connections must be restored.");
    } else if (conduitsDone < 3) {
      this.ui.showToast(
        `${conduitsDone}/3 ancient connections restored — restore the remaining conduits around the cavern.`,
      );
    } else if (res.toast) {
      this.ui.showToast(res.toast);
    }
  }

  private checkAndStartSanctuaryAwakening(): void {
    if (!this.mission || !this.willowbrook?.sanctuary) return;
    const f = this.mission.getFlags();
    if (this.mission.getSanctuaryConduitsCount() >= 3 && !f.sanctuaryAwakened) {
      const s = this.willowbrook.sanctuary;
      if (s.isAwakeningActive()) return;
      s.triggerAwakeningSequence();
      this.audio.playSanctuaryAwakening();
      const reduced = this.quality.getProfile().reducedMotion;
      const m = s.mechanismPos;
      // Clear unobstructed central courtyard hero shot looking across all 3 glowing conduits & waterfalls!
      const camPos = new THREE.Vector3(m.x + 5.4, m.y + 3.1, m.z + 4.1);
      const lookTarget = new THREE.Vector3(m.x, m.y + 1.85, m.z);
      this.cameraController.setCinematicFocus(camPos, lookTarget, reduced);
      this.ui.showToast("All three ancient conduits surge — the Hidden Sanctuary awakens! (Space to skip)");
    }
  }

  private handleActivateSanctuaryConduit1(): void {
    if (!this.mission || !this.player) return;
    this.player.triggerInteractAnimation();
    const res = this.mission.activateSanctuaryConduit1();
    if (!res.changed) return;
    this.audio.playConduitActivated(this.mission.getSanctuaryConduitsCount());
    this.syncWillowbrookWorldToMission(false);
    this.persistSafeMissionProgress();
    this.refreshMissionTitleAndHud();
    if (res.toast) this.ui.showToast(res.toast);
    this.checkAndStartSanctuaryAwakening();
  }

  private handleReadSanctuaryClue(clueId: string, text: string): void {
    if (!this.mission || !this.player) return;
    this.player.triggerInteractAnimation();
    const newlyFound = this.mission.markSanctuaryClueFound(clueId);
    this.audio.playGlimmerInspect();
    if (newlyFound) {
      this.persistSafeMissionProgress();
      this.refreshMissionTitleAndHud();
    }
    this.ui.showToast(text);
  }

  private handleRotateSanctuaryPillar(ringName: string, symbolName: string, aligned: boolean): void {
    this.player?.triggerInteractAnimation();
    this.audio.playShrineRingTurn(aligned);
    this.ui.showToast(
      aligned
        ? `${ringName} turned to ${symbolName} — glowing golden alignment!`
        : `${ringName} turned to ${symbolName}. Compare with the carved clues around the sanctuary.`,
    );
  }

  private handleActivateSanctuaryConduit2(): void {
    if (!this.mission) return;
    this.audio.playShrineSolved();
    const res = this.mission.activateSanctuaryConduit2();
    if (!res.changed) return;
    this.audio.playConduitActivated(this.mission.getSanctuaryConduitsCount());
    this.syncWillowbrookWorldToMission(false);
    this.persistSafeMissionProgress();
    this.refreshMissionTitleAndHud();
    if (res.toast) this.ui.showToast(res.toast);
    this.checkAndStartSanctuaryAwakening();
  }

  private handleExamineConduit3Missing(missingGrove: boolean, missingShrine: boolean): void {
    this.player?.triggerInteractAnimation();
    const msg =
      missingGrove && missingShrine
        ? "Two carved recesses await the Light Fragments from The Whispering Grove (east) and The Forgotten Shrine (north). You can return through the underwater tunnel anytime."
        : missingGrove
          ? "The left recess awaits the Light Fragment from The Whispering Grove (east of the Ancient Tree). You can return safely via the Recharge Basin & tunnel."
          : "The right recess awaits the Light Fragment from The Forgotten Shrine (north hillside). You can return safely via the Recharge Basin & tunnel.";
    this.ui.showToast(msg);
  }

  private handleActivateSanctuaryConduit3(): void {
    if (!this.mission || !this.player) return;
    this.player.triggerInteractAnimation();
    const res = this.mission.activateSanctuaryConduit3();
    if (!res.changed) return;
    this.audio.playConduitActivated(this.mission.getSanctuaryConduitsCount());
    this.syncWillowbrookWorldToMission(false);
    this.persistSafeMissionProgress();
    this.refreshMissionTitleAndHud();
    if (res.toast) this.ui.showToast(res.toast);
    this.checkAndStartSanctuaryAwakening();
  }

  private handleSanctuaryAwakeningComplete(): void {
    if (!this.mission) return;
    this.cameraController.clearCinematicFocus();
    const res = this.mission.markSanctuaryAwakened();
    this.syncWillowbrookWorldToMission(false);
    this.persistSafeMissionProgress();
    this.refreshMissionTitleAndHud();
    this.audio.playLumiChime();
    this.setMode("dialogue");
    this.ui.openDialogue(
      SANCTUARY_AWAKENED_DIALOGUE,
      (line) => this.audio.playDialogueAdvance(line.speaker),
      () => {
        if (res.toast) this.ui.showToast(res.toast);
        this.resumePlaying();
      },
    );
  }

  private handleCollectSanctuaryFragment(): void {
    if (!this.mission || !this.player) return;
    this.player.triggerInteractAnimation();
    this.audio.playFragmentCollected();
    this.audio.playStoneDoorOpen();
    const res = this.mission.collectSanctuaryFragment();
    if (res.changed) {
      this.syncWillowbrookWorldToMission(false);
      this.persistSafeMissionProgress();
      this.refreshMissionTitleAndHud();
      if (res.toast) this.ui.showToast(res.toast);
    }
  }

  private handleUseSanctuaryShortcutOut(): void {
    if (!this.player || !this.willowbrook) return;
    this.audio.playStoneDoorOpen();
    this.ui.showToast("Walking through the illuminated ancient stone passage...");
    this.ui.triggerBreathFadeRespawn(() => {
      if (!this.player || !this.willowbrook) return;
      const outPos = this.willowbrook.exteriorShortcutSpawnPos;
      const cap = this.player.getCapsuleParams();
      this.player.position.copy(outPos);
      this.player.velocity.set(0, 0, 0);
      this.physics.teleportPlayer(this.player.position, cap.radius, cap.halfHeight);
      this.willowbrook.updateRegionStreaming(this.player.position);
      this.cameraController.snapBehind(this.player.getCameraFocusTarget(), 0.85);
      this.willowbrook.setCameraUnderwaterFog(false, 0);
      this.audio.setUnderwaterMode(false, 0);
      this.refreshMissionTitleAndHud();
      this.ui.showToast("Emerged beside the Silent Pond woodland! Return to the Ancient Tree to free Lumi.");
    });
  }

  private handleEnterSanctuaryShortcutIn(): void {
    if (!this.player || !this.willowbrook) return;
    this.audio.playStoneDoorOpen();
    this.ui.showToast("Descending through the ancient stone passage into The Hidden Sanctuary...");
    this.ui.triggerBreathFadeRespawn(() => {
      if (!this.player || !this.willowbrook) return;
      const sanc = this.willowbrook.ensureSanctuaryBuilt();
      const cap = this.player.getCapsuleParams();
      this.player.position.set(sanc.returnSpringPos.x - 1.2, sanc.returnSpringPos.y + 0.25, sanc.returnSpringPos.z - 2.6);
      this.player.velocity.set(0, 0, 0);
      this.physics.teleportPlayer(this.player.position, cap.radius, cap.halfHeight);
      this.willowbrook.updateRegionStreaming(this.player.position);
      this.cameraController.snapBehind(this.player.getCameraFocusTarget(), Math.PI * 1.15);
      this.willowbrook.setCameraUnderwaterFog(false, 0);
      this.audio.setUnderwaterMode(false, 0);
      this.refreshMissionTitleAndHud();
      this.ui.showToast("Entered The Hidden Sanctuary via the ancient stone passage.");
    });
  }

  private handleRequestProgressiveHint(): void {
    if (!this.mission) return;
    const objId = this.mission.getActiveObjective().id;
    if (objId !== this.lastHintObjectiveId) {
      this.lastHintObjectiveId = objId;
      this.progressiveHintLevel = 0;
    }
    const activeReg = this.willowbrook?.getActiveRegion() ?? "exterior";
    const inTunnel = activeReg === "tunnel";
    const inSanctuary = activeReg === "sanctuary";
    const hint = this.mission.getProgressiveHint(this.progressiveHintLevel, inTunnel, inSanctuary);
    this.progressiveHintLevel = Math.min(2, this.progressiveHintLevel + 1);
    this.ui.showToast(hint.text);
    if (hint.highlightSanctuaryClues) {
      this.willowbrook?.sanctuary?.highlightUndiscoveredClues(16);
    }
    if (hint.pulseMarker) {
      this.ui.triggerWorldMarkerPulse(7.5);
    }
  }

  private buildActiveWorldMarkers(): WorldMarkerSpec[] {
    if (!this.mission || !this.willowbrook) return [];
    const f = this.mission.getFlags();
    const def = this.willowbrook.definition;
    const region = this.willowbrook.getActiveRegion();
    const out: WorldMarkerSpec[] = [];

    if (this.customMapMarker) {
      const showPinInRegion =
        region === "exterior" ||
        (region === "sanctuary" && this.customMapMarker.landmarkId === "lm_hidden_sanctuary");
      if (showPinInRegion) {
        out.push({
          id: "mk_custom_map_pin",
          label: this.customMapMarker.label,
          position: [
            this.customMapMarker.worldPos[0],
            this.customMapMarker.worldPos[1] + 2.1,
            this.customMapMarker.worldPos[2],
          ],
          kind: "custom",
          maxDistance: 320,
          minDistance: 2.2,
          priority: 12,
          alwaysTrackEdge: true,
        });
      }
    }

    if (region === "tunnel" && this.player) {
      // At most ONE subtle directional waypoint marker toward the next meaningful tunnel bend / opening!
      const returning = f.fragmentSanctuaryFound;
      const wp = this.willowbrook.tunnel.getNextWaypoint(this.player.position, returning);
      if (wp) {
        out.push({
          id: "mk_tunnel_next_bend",
          label: wp.label,
          position: wp.position,
          kind: "magic",
          maxDistance: 46,
          priority: 10,
        });
      }
      return out;
    }

    if (region === "sanctuary") {
      const sanc = this.willowbrook.sanctuary;
      if (!f.sanctuaryLightstoneActivated) {
        out.push({
          id: "mk_sanc_cp",
          label: "Sanctuary Lightstone",
          position: [
            def.sanctuaryLightstone.position[0],
            def.sanctuaryLightstone.position[1] + 2.2,
            def.sanctuaryLightstone.position[2],
          ],
          kind: "destination",
          maxDistance: 52,
          priority: 8,
        });
      }
      if (!f.fragmentSanctuaryFound) {
        // Section 2: Only show central pedestal marker AFTER Kiro has discovered the pedestal!
        if (f.sanctuaryPedestalDiscovered) {
          if (f.sanctuaryAwakened) {
            out.push({
              id: "mk_sanc_final_frag",
              label: "Final Light Fragment",
              position: [
                def.hiddenSanctuary.mechanismPos[0],
                def.hiddenSanctuary.mechanismPos[1] + 2.6,
                def.hiddenSanctuary.mechanismPos[2],
              ],
              kind: "magic",
              maxDistance: 68,
              priority: 10,
            });
          } else if (!f.sanctuaryMechanismExamined) {
            out.push({
              id: "mk_sanc_pedestal",
              label: "Ancient Pedestal",
              position: [
                def.hiddenSanctuary.mechanismPos[0],
                def.hiddenSanctuary.mechanismPos[1] + 2.6,
                def.hiddenSanctuary.mechanismPos[2],
              ],
              kind: "objective",
              maxDistance: 64,
              priority: 10,
            });
          } else if (sanc) {
            if (!f.sanctuaryConduit1Active) {
              out.push({
                id: "mk_sanc_c1",
                label: "Stream Conduit (I)",
                position: [sanc.conduit1Pos.x, sanc.conduit1Pos.y + 2.8, sanc.conduit1Pos.z],
                kind: "objective",
                maxDistance: 60,
                priority: 9,
              });
            }
            if (!f.sanctuaryConduit2Active) {
              out.push({
                id: "mk_sanc_c2",
                label: "Forgotten Symbols (II)",
                position: [sanc.conduit2Pos.x, sanc.conduit2Pos.y + 2.8, sanc.conduit2Pos.z],
                kind: "puzzle",
                maxDistance: 60,
                priority: 9,
              });
            }
            if (!f.sanctuaryConduit3Active) {
              out.push({
                id: "mk_sanc_c3",
                label: this.mission.hasSurfaceFragments()
                  ? "Reconnect Altar (III)"
                  : "Altar (Needs 2 Fragments)",
                position: [sanc.conduit3Pos.x, sanc.conduit3Pos.y + 2.8, sanc.conduit3Pos.z],
                kind: this.mission.hasSurfaceFragments() ? "magic" : "locked",
                maxDistance: 60,
                priority: 9,
              });
            }
          }
        }
      } else {
        out.push({
          id: "mk_sanc_return",
          label: "Stone Passage Exit",
          position: [
            def.hiddenSanctuary.returnSpringPos[0],
            def.hiddenSanctuary.returnSpringPos[1] + 2.6,
            def.hiddenSanctuary.returnSpringPos[2],
          ],
          kind: "destination",
          maxDistance: 68,
          priority: 10,
        });
      }
      return out;
    }

    // Exterior Willowbrook + Woodland + Pond + Grove + Shrine markers (max 2–3 relevant!)
    if (!f.rowanMorningSpoken) {
      out.push({
        id: "mk_rowan_morning",
        label: "Elder Rowan",
        position: [def.elderRowan.position[0], def.elderRowan.position[1] + 2.1, def.elderRowan.position[2]],
        kind: "dialogue",
        maxDistance: 48,
        priority: 10,
      });
    } else if (!f.villageLanternRestored) {
      const targetPos = f.villageLanternInvestigated && !f.villageReflectorFound
        ? [-1.6, 1.2, 4.4]
        : [-5.8, 2.5, 2.2];
      out.push({
        id: "mk_v_lantern",
        label: f.villageLanternInvestigated && !f.villageReflectorFound ? "Brass Reflector" : "Darkened Lantern",
        position: targetPos as [number, number, number],
        kind: f.villageLanternInvestigated && !f.villageReflectorFound ? "clue" : "objective",
        maxDistance: 36,
        priority: 10,
      });
    } else if (!f.glimmerInspected) {
      out.push({
        id: "mk_first_glimmer",
        label: "Mysterious Light",
        position: [def.firstGlimmer.position[0], def.firstGlimmer.position[1] + 1.8, def.firstGlimmer.position[2]],
        kind: "magic",
        maxDistance: 48,
        priority: 10,
      });
    } else if (!f.lumiRescueRequested) {
      out.push({
        id: "mk_ancient_lantern",
        label: "Ancient Lantern",
        position: [def.ancientTree.lanternPosition[0], def.ancientTree.lanternPosition[1] + 1.8, def.ancientTree.lanternPosition[2]],
        kind: "magic",
        maxDistance: 72,
        priority: 10,
      });
    } else if (!f.lumiAwakened) {
      if (this.mission.getFragmentsFoundCount() >= 3) {
        out.push({
          id: "mk_free_lumi",
          label: "Free Lumi",
          position: [def.ancientTree.lanternPosition[0], def.ancientTree.lanternPosition[1] + 2.0, def.ancientTree.lanternPosition[2]],
          kind: "objective",
          maxDistance: 95,
          priority: 10,
        });
      } else {
        if (!f.fragmentGroveFound) {
          out.push({
            id: "mk_grove",
            label: "Whispering Grove",
            position: [def.whisperingGrove.sanctuaryPos[0], def.whisperingGrove.sanctuaryPos[1] + 2.4, def.whisperingGrove.sanctuaryPos[2]],
            kind: "objective",
            maxDistance: 74,
            priority: 8,
            directOnly: false,
          });
        }
        if (!f.fragmentShrineFound) {
          out.push({
            id: "mk_shrine",
            label: "Forgotten Shrine",
            position: [def.forgottenShrine.centerPos[0], def.forgottenShrine.centerPos[1] + 2.8, def.forgottenShrine.centerPos[2]],
            kind: "puzzle",
            maxDistance: 74,
            priority: 8,
            directOnly: false,
          });
        }
        if (!f.fragmentSanctuaryFound) {
          if (!f.moonbreathStoneActivated) {
            out.push({
              id: "mk_mb_stone",
              label: "Moonbreath Stone",
              position: [
                def.silentPond.activationStonePos[0],
                def.silentPond.activationStonePos[1] + 2.2,
                def.silentPond.activationStonePos[2],
              ],
              kind: "clue",
              maxDistance: 64,
              priority: f.fragmentGroveFound && f.fragmentShrineFound ? 10 : 7,
            });
          } else {
            out.push({
              id: "mk_cave_entry",
              label: f.sanctuaryPassageDiscovered ? "Underwater Passage" : "Deep Pond Mystery",
              position: [
                def.silentPond.caveEntrancePos[0],
                def.silentPond.caveEntrancePos[1] + 1.4,
                def.silentPond.caveEntrancePos[2],
              ],
              kind: "magic",
              maxDistance: 46,
              priority: 10,
              directOnly: !f.sanctuaryPassageDiscovered,
            });
          }
        }
      }
    } else if (!f.rowanSpoken) {
      out.push({
        id: "mk_rowan_p5",
        label: "Elder Rowan",
        position: [def.elderRowan.position[0], def.elderRowan.position[1] + 2.1, def.elderRowan.position[2]],
        kind: "dialogue",
        maxDistance: 85,
        priority: 10,
      });
    } else if (!f.mapExamined) {
      out.push({
        id: "mk_map_table",
        label: "Regional Map",
        position: [def.elderRowan.tablePosition[0], def.elderRowan.tablePosition[1] + 1.5, def.elderRowan.tablePosition[2]],
        kind: "clue",
        maxDistance: 35,
        priority: 10,
      });
    } else if (!f.officialCheckpointActivated) {
      out.push({
        id: "mk_square_cp",
        label: "Village Lightstone",
        position: [def.officialLightstone.position[0], def.officialLightstone.position[1] + 2.2, def.officialLightstone.position[2]],
        kind: "destination",
        maxDistance: 50,
        priority: 10,
      });
    }

    return out;
  }

  private handleBeforeQuestFragmentHint(areaName: string): void {
    this.player?.triggerInteractAnimation();
    this.ui.showToast(
      `A strange blue crystal glows inside ${areaName} — speak with the voice inside the Ancient Tree lantern first.`,
    );
  }

  private handleClearGroveObstruction(): void {
    if (!this.mission || !this.willowbrook || !this.player) return;
    this.player.triggerInteractAnimation();
    this.audio.playGroveClear();
    const res = this.mission.clearGroveObstruction();
    if (res.changed) {
      this.willowbrook.whisperingGrove.triggerClearBranches();
      this.persistSafeMissionProgress();
      if (res.toast) this.ui.showToast(res.toast);
    }
  }

  private handleCollectGroveFragment(): void {
    if (!this.mission || !this.player) return;
    this.player.triggerInteractAnimation();
    this.audio.playFragmentCollected();
    const res = this.mission.collectGroveFragment();
    if (res.changed) {
      this.syncWillowbrookWorldToMission(false);
      this.persistSafeMissionProgress();
      this.refreshMissionTitleAndHud();
      if (res.toast) this.ui.showToast(res.toast);
    }
  }

  private handleRotateShrineMechanism(
    _dialIndex: number,
    symbolName: string,
    aligned: boolean,
    allAligned: boolean,
  ): void {
    if (!this.mission || !this.player) return;
    this.player.triggerInteractAnimation();
    if (allAligned) {
      this.audio.playShrineSolved();
      const res = this.mission.markShrineSolved();
      this.syncWillowbrookWorldToMission(false);
      this.persistSafeMissionProgress();
      if (res.toast) this.ui.showToast(res.toast);
    } else {
      this.audio.playShrineRingTurn(aligned);
      this.ui.showToast(
        aligned
          ? `Stone ring turned to ${symbolName} — it clicks softly into glowing alignment!`
          : `Stone ring turned to ${symbolName}. Check the carved courtyard clue stones.`,
      );
    }
  }

  private handleCollectMalibanProduct(def: MalibanCollectibleDefinition): void {
    if (!this.player || !this.willowbrook || !this.mission) return;
    const res = this.save.recordMalibanCollected(def.id, def.productId);
    if (!res.added) return;
    this.player.triggerInteractAnimation();
    this.audio.playMalibanDiscovery(def.rarity === "rare");
    const f = this.mission.getFlags();
    const snap = this.willowbrook.malibanCollectibles.getCollectionSnapshot(
      res.state,
      f.glimmerInspected,
      f.lumiAwakened,
    );
    this.ui.setMalibanProgress(snap.totalCollected, snap.totalCollectibles);
    const labelPrefix = res.newlyDiscoveredProduct ? "New Discovery · " : "Collected · ";
    const rareTag = def.rarity === "rare" ? " (Rare)" : "";
    this.ui.showToast(
      `${labelPrefix}Maliban ${def.productName}${rareTag} (${snap.totalCollected}/${snap.totalCollectibles} in Collection Book)`,
    );
  }

  private handleCollectShrineFragment(): void {
    if (!this.mission || !this.player) return;
    this.player.triggerInteractAnimation();
    this.audio.playFragmentCollected();
    const res = this.mission.collectShrineFragment();
    if (res.changed) {
      this.syncWillowbrookWorldToMission(false);
      this.persistSafeMissionProgress();
      this.refreshMissionTitleAndHud();
      if (res.toast) this.ui.showToast(res.toast);
    }
  }

  private handleInteractElderRowan(): void {
    if (!this.mission || !this.willowbrook) return;
    const f = this.mission.getFlags();
    const isMorningIntro = this.mission.canCompleteRowanMorning();
    const isStoryDialogue = this.mission.canCompleteRowanStory();
    const lines = isMorningIntro
      ? ROWAN_MORNING_DIALOGUE
      : isStoryDialogue
        ? ELDER_ROWAN_DIALOGUE
        : !f.villageLanternInvestigated && !f.lumiAwakened
          ? ROWAN_LANTERN_REMINDER_BARK
          : !f.villageLanternRestored && !f.lumiAwakened
            ? ROWAN_REFLECTOR_HINT_BARK
            : !f.lumiAwakened
              ? ROWAN_EARLY_BARK
              : !f.mapExamined
                ? ROWAN_AFTER_DIALOGUE_MAP_REMINDER
                : !f.officialCheckpointActivated
                  ? ROWAN_AFTER_MAP_CHECKPOINT_REMINDER
                  : ROWAN_POST_MISSION_BARK;

    this.willowbrook.elderRowan.setDialogueState(true, "Talk");
    if (this.willowbrook.lumi.isActive()) {
      this.willowbrook.lumi.setDialogueMode("Hover");
    }
    this.setMode("dialogue");

    this.ui.openDialogue(
      lines,
      (line) => {
        this.audio.playDialogueAdvance(line.speaker);
        if (line.rowanAnim) {
          this.willowbrook?.elderRowan.setDialogueState(true, line.rowanAnim);
        }
        if (line.lumiAnim && this.willowbrook?.lumi.isActive()) {
          this.willowbrook.lumi.setDialogueMode(line.lumiAnim);
        }
      },
      () => {
        if (!this.mission || !this.willowbrook) return;
        this.willowbrook.elderRowan.setDialogueState(false, "Idle");
        if (this.willowbrook.lumi.isActive()) {
          this.willowbrook.lumi.resumeFollow();
        }
        if (isMorningIntro) {
          const res = this.mission.completeRowanMorningConversation();
          this.syncWillowbrookWorldToMission(false);
          this.persistSafeMissionProgress();
          this.refreshMissionTitleAndHud();
          if (res.toast) this.ui.showToast(res.toast);
        } else if (isStoryDialogue) {
          const res = this.mission.completeRowanConversation();
          this.syncWillowbrookWorldToMission(false);
          this.persistSafeMissionProgress();
          this.refreshMissionTitleAndHud();
          if (res.toast) this.ui.showToast(res.toast);
        }
        this.resumePlaying();
      },
    );
  }

  private handleVillageLanternBeforeRowan(): void {
    if (!this.player) return;
    this.player.triggerInteractAnimation();
    this.setMode("dialogue");
    this.ui.openDialogue(
      [
        {
          speaker: "Kiro",
          portrait: "kiro",
          text: "This village lantern went out in last night's storm... Elder Rowan by the northern cottage might know what happened.",
        },
      ],
      (line) => this.audio.playDialogueAdvance(line.speaker),
      () => this.resumePlaying(),
    );
  }

  private handleVillageLanternInvestigate(): void {
    if (!this.mission || !this.player) return;
    this.player.triggerInteractAnimation();
    const res = this.mission.completeVillageLanternInvestigation();
    this.persistSafeMissionProgress();
    this.refreshMissionTitleAndHud();
    this.setMode("dialogue");
    this.ui.openDialogue(
      [
        {
          speaker: "Kiro",
          portrait: "kiro",
          text: "Storm twigs are wedged inside the lantern hood—and its brass reflector cap has been blown loose!",
        },
        {
          speaker: "Kiro",
          portrait: "kiro",
          text: "Look over by the village well and that tipped crate... maybe the wind carried the reflector cap over there.",
        },
      ],
      (line) => this.audio.playDialogueAdvance(line.speaker),
      () => {
        if (res.toast) this.ui.showToast(res.toast);
        this.resumePlaying();
      },
    );
  }

  private handleCollectVillageReflector(): void {
    if (!this.mission || !this.player) return;
    this.player.triggerInteractAnimation();
    this.audio.playReflectorPickup();
    const res = this.mission.collectVillageReflector();
    if (res.changed) {
      this.syncWillowbrookWorldToMission(false);
      this.persistSafeMissionProgress();
      this.refreshMissionTitleAndHud();
      if (res.toast) this.ui.showToast(res.toast);
    }
  }

  private handleRestoreVillageLantern(): void {
    if (!this.mission || !this.willowbrook || !this.player) return;
    this.player.triggerInteractAnimation();
    const res = this.mission.completeVillageLanternRestoration();
    if (!res.changed) return;

    this.willowbrook.villageLantern?.triggerRestoreCelebration();
    this.audio.playVillageLanternRestored();
    this.syncWillowbrookWorldToMission(false);
    this.persistSafeMissionProgress();
    this.refreshMissionTitleAndHud();

    this.setMode("dialogue");
    this.ui.openDialogue(
      ROWAN_LANTERN_RESTORED_DIALOGUE,
      (line) => {
        this.audio.playDialogueAdvance(line.speaker);
        if (line.speaker === "Kiro") {
          this.audio.playWoodlandCallMotif(0.42, 0);
        }
      },
      () => {
        this.audio.playWoodlandCallMotif(0.48, 0);
        this.ui.showToast("A faint chime and soft blue glow beckon beyond the northernmost cottage...");
        this.resumePlaying();
      },
    );
  }

  private handleOpenMapJournal(
    initialTab: MapJournalTab = "map",
    fromRowanTable = false,
  ): void {
    if (!this.mission || !this.willowbrook || !this.player) return;
    const f = this.mission.getFlags();

    if (fromRowanTable) {
      if (!f.rowanSpoken && !f.journalUnlocked) {
        this.ui.showToast("Speak with Elder Rowan first to examine his regional map.");
        return;
      }
      if (!f.mapExamined) {
        const res = this.mission.completeMapExamination();
        this.syncWillowbrookWorldToMission(false);
        this.persistSafeMissionProgress();
        this.refreshMissionTitleAndHud();
        if (res.toast) this.ui.showToast(res.toast);
      }
    }

    this.audio.playMapOpen();
    this.setMode("map");
    const activeRegion = this.willowbrook.getActiveRegion();
    const playerPos: [number, number, number] = [
      this.player.position.x,
      this.player.position.y,
      this.player.position.z,
    ];
    const lumiActive = this.willowbrook.lumi.isActive();
    const lp = this.willowbrook.lumi.getPosition();
    const malibanSnap = this.willowbrook.malibanCollectibles.getCollectionSnapshot(
      this.save.getMalibanCollection(),
      f.glimmerInspected,
      f.lumiAwakened,
    );
    this.ui.openMapJournal(
      {
        landmarks: this.willowbrook.definition.mapLandmarks,
        bounds: this.willowbrook.definition.mapBounds,
        playerPos,
        playerYaw: this.player.getFacingYaw(),
        lumiPos: lumiActive ? [lp.x, lp.y, lp.z] : null,
        flags: this.mission.getFlags(),
        activeRegion,
        activeObjectives: this.buildActiveWorldMarkers(),
        customMarker: this.customMapMarker,
      },
      this.mission.getTaskBoard(activeRegion, playerPos),
      this.mission.getJournalEntries(),
      initialTab,
      malibanSnap,
    );
  }

  private ensureCustomMarkerBeam(): THREE.Group {
    if (this.customMarkerBeamGroup) return this.customMarkerBeamGroup;
    const group = new THREE.Group();
    group.name = "CustomMapMarkerBeam";

    const beamGeo = new THREE.CylinderGeometry(0.14, 0.44, 28, 12, 1, true);
    beamGeo.translate(0, 14, 0);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xe879ff,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.frustumCulled = false;

    const ringGeo = new THREE.RingGeometry(0.62, 1.04, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf49dff,
      transparent: true,
      opacity: 0.66,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.y = 0.14;

    group.add(beamMesh, ringMesh);
    group.visible = false;
    this.scene.add(group);
    this.customMarkerBeamGroup = group;
    this.customMarkerRingMesh = ringMesh;
    this.customMarkerBeamMat = beamMat;
    this.customMarkerRingMat = ringMat;
    return group;
  }

  private disposeCustomMarkerBeam(): void {
    if (!this.customMarkerBeamGroup) return;
    this.customMarkerBeamGroup.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    });
    this.scene.remove(this.customMarkerBeamGroup);
    this.customMarkerBeamGroup = null;
    this.customMarkerRingMesh = null;
    this.customMarkerBeamMat = null;
    this.customMarkerRingMat = null;
  }

  private handleSetCustomMapMarker(
    req: { mapX: number; mapZ: number; label: string; landmarkId?: string } | null,
  ): CustomMapMarker | null {
    if (!req) {
      this.customMapMarker = null;
      if (this.customMarkerBeamGroup) this.customMarkerBeamGroup.visible = false;
      return null;
    }

    const region = this.willowbrook?.getActiveRegion() ?? "exterior";
    let wx = req.mapX;
    let wz = req.mapZ;
    let wy = getWillowbrookHeight(wx, wz);
    let label = req.label;

    if (req.landmarkId === "lm_hidden_sanctuary" && region === "exterior") {
      wx = SILENT_POND_CAVE_MOUTH[0];
      wz = SILENT_POND_CAVE_MOUTH[2];
      wy = SILENT_POND_SURFACE_Y + 0.15;
      label = "Pin: Dive to Sanctuary";
    } else if (sampleSilentPondInfo(wx, wz).rNorm < 1.0) {
      wy = Math.max(wy, SILENT_POND_SURFACE_Y + 0.08);
    }

    const marker: CustomMapMarker = {
      mapX: req.mapX,
      mapZ: req.mapZ,
      worldPos: [wx, wy, wz],
      label,
      landmarkId: req.landmarkId,
    };
    this.customMapMarker = marker;

    const beam = this.ensureCustomMarkerBeam();
    beam.position.set(wx, wy, wz);
    beam.visible = region === "exterior";
    return marker;
  }

  private configurePostProcessing(profile: QualityProfile): void {
    if (!this.renderer) return;

    const needsComposer =
      profile.bloomEnabled ||
      profile.dofEnabled ||
      profile.motionBlurEnabled ||
      profile.colorGradeStrength > 0.001;
    if (!needsComposer) {
      this.useComposer = false;
      return;
    }

    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const desiredSamples = profile.tier === "high" || profile.tier === "ultra" ? 2 : 0;

    if (this.composer && this.composerTargetSamples !== desiredSamples) {
      this.composer.dispose();
      this.composerTarget?.dispose();
      this.composer = null;
      this.composerTarget = null;
      this.bloomPass = null;
      this.cinematicPass = null;
      this.composerTargetSamples = -1;
    }

    if (!this.composer) {
      this.composerTarget = new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType,
        samples: desiredSamples,
      });
      this.composerTargetSamples = desiredSamples;
      this.composer = new EffectComposer(this.renderer, this.composerTarget);
      this.composer.addPass(new RenderPass(this.scene, this.cameraController.camera));

      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        profile.bloomStrength,
        profile.bloomRadius,
        profile.bloomThreshold,
      );
      this.composer.addPass(this.bloomPass);

      this.cinematicPass = createCinematicPass();
      this.composer.addPass(this.cinematicPass);

      this.composer.addPass(new OutputPass());
    }

    if (this.bloomPass) {
      this.bloomPass.enabled = profile.bloomEnabled;
      this.bloomPass.strength = profile.bloomStrength;
      this.bloomPass.radius = profile.bloomRadius;
      this.bloomPass.threshold = profile.bloomThreshold;
    }

    if (this.cinematicPass) {
      const cineEnabled =
        profile.dofEnabled ||
        profile.motionBlurEnabled ||
        profile.colorGradeStrength > 0.001 ||
        profile.vignetteStrength > 0.001;
      this.cinematicPass.enabled = cineEnabled;
      this.cinematicPass.uniforms.uDofStrength.value = profile.dofEnabled ? profile.dofStrength : 0;
      this.cinematicPass.uniforms.uColorGrade.value = profile.colorGradeStrength;
      this.cinematicPass.uniforms.uVignette.value = profile.vignetteStrength;
      this.cinematicPass.uniforms.uResolution.value.set(width, height);
      if (!profile.motionBlurEnabled) {
        this.cinematicPass.uniforms.uMotionBlurVec.value.set(0, 0);
      }
    }

    this.composer.setPixelRatio(this.quality.getPixelRatio());
    this.composer.setSize(width, height);
    this.useComposer = true;
  }

  private detectWebGL2Support(): {
    supported: boolean;
    renderer: string;
    maxTextureSize: number;
  } {
    try {
      const testCanvas = document.createElement("canvas");
      const gl = testCanvas.getContext("webgl2");
      if (!gl) return { supported: false, renderer: "", maxTextureSize: 0 };
      let renderer = String(gl.getParameter(gl.RENDERER) ?? "");
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      if (dbg) {
        const unmasked = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
        if (typeof unmasked === "string" && unmasked.length > 0) {
          renderer = unmasked;
        }
      }
      const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE) ?? 4096);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return { supported: true, renderer, maxTextureSize };
    } catch {
      return { supported: false, renderer: "", maxTextureSize: 0 };
    }
  }

  private readonly handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.setMode("unsupported");
    this.ui.showUnsupported(
      "Graphics context was interrupted by your device. Tap Reload Page to resume safely.",
    );
  };

  private readonly handleContextRestored = (): void => {
    window.location.reload();
  };

  private loadSkywayLevel(levelId: number): void {
    if (!this.player || !this.renderer) return;
    const def = getLevelById(levelId);
    this.currentLevelId = def.id;
    this.levelElapsed = 0;

    this.physics.resetWorld();
    const loaded = this.levelManager.buildLevel(def, this.quality.getProfile(), this.renderer);
    this.player.configureSpawn(def.spawn.position, def.spawn.facingY, def.fallResetY, true);
    this.cameraController.snapBehind(this.player.getCameraFocusTarget(), def.spawn.facingY);

    const progress = this.save.getLevelProgress(def.id);
    this.ui.configureLevelInfo(def, progress);
    this.ui.setCoins(0, loaded.collectibles.getTotalCount(), false);
  }

  private startSkywayPlaying(): void {
    this.audio.unlock();
    if (this.player) {
      const def = getLevelById(this.currentLevelId);
      this.cameraController.snapBehind(this.player.getCameraFocusTarget(), def.spawn.facingY);
    }
    this.setMode("playing");
    this.input.requestPointerLock();
    this.ui.showToast("Skyway Prototype — collect coins & reach the Portal!");
  }

  private resumePlaying(): void {
    this.audio.unlock();
    this.setMode("playing");
    this.input.requestPointerLock();
  }

  private restartSkywayLevel(): void {
    this.audio.unlock();
    const level = this.levelManager.getCurrent();
    if (!level || !this.player) return;

    this.levelElapsed = 0;
    level.collectibles.resetAll();
    level.checkpoints.resetAll();
    level.portal.reset();
    this.player.configureSpawn(
      level.definition.spawn.position,
      level.definition.spawn.facingY,
      level.definition.fallResetY,
      false,
    );
    this.cameraController.snapBehind(
      this.player.getCameraFocusTarget(),
      level.definition.spawn.facingY,
    );
    this.ui.setCoins(0, level.collectibles.getTotalCount(), false);
    this.setMode("playing");
    this.input.requestPointerLock();
    this.ui.showToast("Skyway level restarted!");
  }

  private setMode(next: GameMode): void {
    this.mode = next;
    this.input.setGameplayActive(next === "playing");
    this.audio.setAmbienceActive((next === "playing" || next === "dialogue") && !this.tabHidden);
    const touchUi = this.input.isTouchDevice();
    this.ui.setMode(next, touchUi);
    this.ui.setPointerLockActive(this.input.isPointerLocked(), next === "playing" && !touchUi);
  }

  private applySettingsPatch(patch: Partial<UserSettings>): void {
    const next = this.save.updateSettings(patch);
    this.applyResolvedSettings(next, patch.quality !== undefined, patch.graphics !== undefined);
  }

  private resetControls(): void {
    const next = this.save.resetControlsToDefaults();
    this.applyResolvedSettings(next, false, false);
    this.ui.showToast("Controls reset to defaults");
  }

  private applyResolvedSettings(
    next: UserSettings,
    qualityChanged: boolean,
    graphicsChanged: boolean,
  ): void {
    this.currentSettings = next;
    this.ui.syncSettings(next);
    this.input.setKeyBindings(next.keyBindings);
    this.input.setShowTouchOnDesktop(next.mobile.showOnDesktop);
    this.cameraController.setSettings({
      sensitivityX: next.cameraSensitivityX,
      sensitivityY: next.cameraSensitivityY,
      touchSensitivity: next.mobile.touchSensitivity,
      invertY: next.invertY,
    });
    this.audio.setMuted(next.muted);
    this.audio.setVolume(next.volume);
    this.player?.setBreathAccessibility(next.breathAccessibility);
    if (this.mode === "playing" || this.mode === "paused") {
      this.ui.setMode(this.mode, this.input.isTouchDevice());
    }
    if (qualityChanged) {
      this.quality.setPreset(next.quality, next.graphics);
    } else if (graphicsChanged) {
      this.quality.setOverrides(next.graphics);
    }
  }

  private applyQuality(profile: QualityProfile, pixelRatio: number): void {
    if (!this.renderer) return;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.shadowMap.enabled = profile.shadowsEnabled;
    this.renderer.shadowMap.needsUpdate = true;

    this.cameraController.camera.far = Math.max(240, Math.round(280 * profile.viewDistanceScale));
    this.cameraController.camera.updateProjectionMatrix();

    this.configurePostProcessing(profile);
    this.willowbrook?.applyQuality(profile, this.renderer);
    this.levelManager.applyQuality(profile, this.renderer);

    // If user upgraded from Low -> Med/High/Ultra after launch, preload wildlife smoothly without mid-walk hitch
    if (this.worldMode === "willowbrook" && this.willowbrook && profile.tier !== "low") {
      const missingWildlife =
        !this.assets.getWildlifeAsset("Bluebird") ||
        (profile.wildlifeUseNearLod && !this.assets.getWildlifeAsset("Bluebird")?.nearScene);
      if (missingWildlife && this.mode !== "loading") {
        const returnMode = this.mode;
        const renderer = this.renderer;
        void this.runWithLoadingTransition(
          `Applying ${profile.tier.toUpperCase()} Graphics`,
          "Preparing woodland wildlife & shaders...",
          async (setProgress) => {
            await this.assets.preloadMission01RuntimeExtras(
              true,
              profile.wildlifeUseNearLod,
              (ratio, label) => setProgress(0.15 + ratio * 0.65, label),
            );
            setProgress(0.86, "Warming graphics shaders...");
            await this.yieldPaintFrames(1);
            this.willowbrook?.applyQuality(this.quality.getProfile(), renderer);
            this.willowbrook?.prewarmShaders(renderer, this.cameraController.camera);
          },
        ).then(() => {
          this.setMode(returnMode);
        });
      }
    }
  }

  private toggleFullscreen(): void {
    const root = document.getElementById("game-root") ?? document.documentElement;
    if (!document.fullscreenElement) {
      void root.requestFullscreen?.().catch(() => {
        this.ui.showToast("Fullscreen is unavailable in this browser context.");
      });
    } else {
      void document.exitFullscreen?.().catch(() => undefined);
    }
  }

  private handleSkywayComplete(): void {
    const level = this.levelManager.getCurrent();
    if (!level || !this.player || this.mode === "completed") return;

    const coins = level.collectibles.getCollectedCount();
    const total = level.collectibles.getTotalCount();
    const [t1, t2, t3] = level.definition.starThresholds;
    const stars = coins >= t3 ? 3 : coins >= t2 ? 2 : coins >= t1 ? 1 : 1;

    const { isNewBest, progress } = this.save.recordCompletion(
      level.definition.id,
      coins,
      total,
      stars,
      this.levelElapsed,
    );

    this.player.triggerVictory();
    this.audio.playPortalComplete();
    this.setMode("completed");
    this.ui.configureLevelInfo(level.definition, progress);
    this.ui.showCompletion({
      levelId: level.definition.id,
      levelName: level.definition.name,
      coinsCollected: coins,
      totalCoins: total,
      stars,
      elapsedSeconds: this.levelElapsed,
      isNewBest,
      storyComplete: level.definition.storyComplete,
    });
  }

  private recordFrameTiming(rawDtMs: number): void {
    this.frameHistory[this.frameHistoryIndex] = rawDtMs;
    this.frameHistoryIndex = (this.frameHistoryIndex + 1) % this.frameHistory.length;
    if (this.frameHistoryCount < this.frameHistory.length) {
      this.frameHistoryCount += 1;
    }
  }

  private computeFramePercentiles(): { p50: number; p95: number } {
    const n = this.frameHistoryCount;
    if (n === 0) return { p50: 16.6, p95: 16.6 };
    const sorted = Array.from(this.frameHistory.subarray(0, n)).sort((a, b) => a - b);
    const p50 = sorted[Math.floor(n * 0.5)] ?? 16.6;
    const p95 = sorted[Math.min(n - 1, Math.floor(n * 0.95))] ?? 16.6;
    return { p50, p95 };
  }

  private readonly loop = (timestamp: number): void => {
    this.rafId = window.requestAnimationFrame(this.loop);
    if (this.tabHidden || this.mode === "loading" || !this.renderer || !this.player) {
      this.lastTimestamp = timestamp;
      return;
    }

    const rawDt = Math.max(0.0001, (timestamp - this.lastTimestamp) / 1000);
    this.lastTimestamp = timestamp;
    const dt = Math.min(rawDt, 0.05);

    const rawMs = rawDt * 1000;
    this.recordFrameTiming(rawMs);
    const instFps = 1 / Math.max(0.001, rawDt);
    this.smoothFps += (instFps - this.smoothFps) * 0.08;
    this.smoothFrameMs += (rawMs - this.smoothFrameMs) * 0.08;

    const input = this.input.sample();
    if (input.pausePressed && this.mode === "playing") {
      this.setMode("paused");
    }

    if (import.meta.env.DEV && input.freeCamTogglePressed && this.mode === "playing") {
      const enabled = this.cameraController.toggleFreeCam();
      this.ui.setFreeCamBanner(enabled);
      this.ui.showToast(
        enabled
          ? "Free Camera ON (P to exit) — WASD fly · Space/E up · Ctrl/Q down · Scroll speed"
          : "Free Camera OFF — Back to Kiro",
      );
    }

    if (this.worldMode === "willowbrook" && this.willowbrook && this.mission) {
      this.updateWillowbrookFrame(dt, rawDt, input);
    } else {
      this.updateSkywayFrame(dt, rawDt, input);
    }

    const profile = this.quality.getProfile();
    if (this.cinematicPass && this.cinematicPass.enabled) {
      this.cinematicPass.uniforms.uTime.value = this.levelElapsed;
      this.cinematicPass.uniforms.uUnderwaterFactor.value = this.cameraUnderwaterMix;
      this.cinematicPass.uniforms.uUnderwaterDepth.value = this.camUnderwaterBuf.depthBelowSurface;
      if (profile.motionBlurEnabled && this.mode === "playing") {
        const dYaw = this.cameraController.getYaw() - this.prevCameraYaw;
        const dPitch = this.cameraController.getPitch() - this.prevCameraPitch;
        const vx = THREE.MathUtils.clamp(dYaw * 0.65, -0.024, 0.024);
        const vy = THREE.MathUtils.clamp(dPitch * 0.45, -0.018, 0.018);
        this.cinematicPass.uniforms.uMotionBlurVec.value.set(vx, vy);
      } else {
        this.cinematicPass.uniforms.uMotionBlurVec.value.set(0, 0);
      }
    }
    this.prevCameraYaw = this.cameraController.getYaw();
    this.prevCameraPitch = this.cameraController.getPitch();

    this.renderer.info.reset();
    if (this.useComposer && this.composer) {
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.cameraController.camera);
    }
    this.lastFrameDrawCalls = this.renderer.info.render.calls;
    this.lastFrameTriangles = this.renderer.info.render.triangles;

    if (import.meta.env.DEV && this.ui.isDebugVisible()) {
      this.debugUpdateAccum += rawDt;
      if (this.debugUpdateAccum >= 0.25) {
        this.debugUpdateAccum = 0;
        this.refreshDebugMetrics();
        this.ui.updateDebug(this.debugMetrics);
      }
    }
  };

  private updateWillowbrookFrame(dt: number, rawDt: number, input: ReturnType<InputManager["sample"]>): void {
    const wb = this.willowbrook!;
    const mission = this.mission!;
    const player = this.player!;
    const f = mission.getFlags();

    if (this.mode === "playing") {
      this.levelElapsed += dt;
      mission.addPlayTime(dt);
      this.quality.recordFrame(rawDt);

      // Dev Free Camera Mode ('P' key): fly freely to inspect LOD0/LOD1, underwater Silent Pond, Grove & Shrine!
      if (this.cameraController.isFreeCamActive()) {
        this.cameraController.updateFreeCam(dt, input);
        player.visualUpdate(dt);
        wb.waterVolumes.sampleForCamera(this.cameraController.camera.position, this.camUnderwaterBuf);
        const targetUw = this.camUnderwaterBuf.underwater ? 1 : 0;
        this.cameraUnderwaterMix += (targetUw - this.cameraUnderwaterMix) * (1 - Math.exp(-10 * dt));
        wb.setCameraUnderwaterFog(this.camUnderwaterBuf.underwater, this.camUnderwaterBuf.depthBelowSurface);
        this.audio.setUnderwaterMode(this.camUnderwaterBuf.underwater, this.camUnderwaterBuf.depthBelowSurface);
        wb.starterLightstone.update(dt, player.position, this.cameraController.camera.position, false, "", () => undefined);
        wb.officialLightstone.update(dt, player.position, this.cameraController.camera.position, false, "", () => undefined);
        wb.pondLightstone.update(dt, player.position, this.cameraController.camera.position, false, "", () => undefined);
        wb.ancientSite.update(
          dt,
          player.position,
          this.cameraController.camera.position,
          f.clearingEntered,
          f.lumiRescueRequested,
          mission.getFragmentsFoundCount(),
          f.fragmentsPlacedCount,
          f.lumiAwakened,
          false,
          "",
          () => undefined,
          () => undefined,
        );
        wb.update(
          dt,
          player.position,
          player.getFacingYaw(),
          this.cameraController.camera.position,
          true,
          0,
          true,
          undefined,
          false,
          this.camUnderwaterBuf.underwater,
          this.camUnderwaterBuf.depthBelowSurface,
          { pond: f.fragmentPondFound, grove: f.fragmentGroveFound, shrine: f.fragmentShrineFound },
        );
        return;
      }

      // Sample reusable WaterVolumeSystem for Kiro's physics/breath AND sync context-sensitive swim inputs
      wb.waterVolumes.sampleForCharacter(
        player.position.x,
        player.position.y,
        player.position.z,
        player.getHeadHeightOffset(),
        this.waterSampleBuf,
      );
      player.setWaterVolumeSample(this.waterSampleBuf);
      this.input.setSwimWaterContext(player.isInSwimMode());

      // Feed real-world surface material, brook/waterfall proximity, woodland depth & spatial glimmer chime cues
      const audioCtx = wb.getSurfaceAndAudioContext(player.position);
      let glimmerCallProx = 0;
      let glimmerPan = 0;
      if (f.villageLanternRestored && !f.glimmerDiscovered) {
        const gPos = wb.firstGlimmer.worldPosition;
        const gDist = Math.hypot(gPos.x - player.position.x, gPos.z - player.position.z);
        glimmerCallProx = Math.max(0.18, 1 - gDist / 58);
        this.tmpToGlimmer.set(gPos.x - player.position.x, 0, gPos.z - player.position.z).normalize();
        this.tmpCamRight.set(1, 0, 0).applyQuaternion(this.cameraController.camera.quaternion);
        this.tmpCamRight.y = 0;
        if (this.tmpCamRight.lengthSq() > 1e-4) this.tmpCamRight.normalize();
        glimmerPan = this.tmpToGlimmer.dot(this.tmpCamRight) * 0.85;
      }
      this.audio.setEnvironmentContext(
        audioCtx.surface,
        audioCtx.brookProximity,
        audioCtx.woodlandDepth,
        audioCtx.nearAncientTree,
        glimmerCallProx,
        glimmerPan,
      );
      this.audio.updateAmbience(dt, true);

      if (Math.abs(input.moveX) > 0.1 || Math.abs(input.moveY) > 0.1) this.hasMoved = true;
      if (Math.abs(input.lookDeltaX) > 1.5 || Math.abs(input.lookDeltaY) > 1.5) this.hasLooked = true;

      const cameraYaw = this.cameraController.getYaw();
      const cameraPitch = this.cameraController.getPitch();
      player.queueEdgeInputs(input);
      this.physics.step(dt, (fixedDt) => {
        wb.waterVolumes.sampleForCharacter(
          player.position.x,
          player.position.y,
          player.position.z,
          player.getHeadHeightOffset(),
          this.waterSampleBuf,
        );
        player.setWaterVolumeSample(this.waterSampleBuf);
        player.fixedUpdate(fixedDt, input, cameraYaw, [], cameraPitch);
      });
      player.visualUpdate(dt);
      this.input.setSwimWaterContext(player.isInSwimMode());
      this.ui.setBreathHud(player.getBreathHudSnapshot(), true);

      // Automatically open Lumi's awakening dialogue as soon as her rise-from-lantern arc finishes!
      if (this.pendingAutoLumiDialogue && wb.lumi.getMode() === "dialogue") {
        this.startLumiAwakeningDialogue();
        return;
      }

      const interactHint = formatKeyCodeLabel(this.currentSettings.keyBindings.interact.primary);
      let activePrompt: InteractionPrompt | null = null;
      const exteriorActive = !wb.isExteriorCulled();

      if (exteriorActive) {
      // 1. Outskirts Starter A Plus TV Lightstone
      const starterPrompt = wb.starterLightstone.update(
        dt,
        player.position,
        this.cameraController.camera.position,
        input.interactPressed,
        interactHint,
        (cp) => {
          player.setCheckpoint(cp.spawnPosition, cp.facingY);
          player.triggerInteractAnimation();
          mission.updateLastValidSpawn(
            [cp.spawnPosition.x, cp.spawnPosition.y, cp.spawnPosition.z],
            cp.facingY,
            cp.id,
          );
          const result = this.save.saveMission01State(mission.toSaveState());
          if (result.ok) {
            cp.triggerActivationFeedback();
            this.audio.playCheckpoint();
            this.ui.showToast("Checkpoint saved at Willowbrook Outskirts Lightstone");
          } else {
            this.ui.showToast(`Checkpoint save failed: ${result.error ?? "storage blocked"}`, true);
          }
        },
      );
      if (starterPrompt) activePrompt = starterPrompt;

      // 2. Central Village Square Official A Plus TV Lightstone (Part 06 climax!)
      const officialPrompt = wb.officialLightstone.update(
        dt,
        player.position,
        this.cameraController.camera.position,
        input.interactPressed,
        interactHint,
        (cp) => {
          if (!mission.canActivateOfficialCheckpoint()) return;
          player.setCheckpoint(cp.spawnPosition, cp.facingY);
          player.triggerInteractAnimation();
          mission.updateLastValidSpawn(
            [cp.spawnPosition.x, cp.spawnPosition.y, cp.spawnPosition.z],
            cp.facingY,
            cp.id,
          );
          const ev = mission.completeOfficialCheckpointActivation();
          const result = this.save.saveMission01State(mission.toSaveState());
          if (!result.ok) {
            this.ui.showToast(`Checkpoint save failed: ${result.error ?? "storage blocked"}`, true);
            return;
          }
          cp.triggerActivationFeedback();
          this.refreshMissionTitleAndHud();
          if (ev.missionJustCompleted) {
            this.audio.playMissionComplete();
            this.ui.showMission01Complete();
            this.setMode("paused");
          } else {
            this.audio.playCheckpoint();
            if (ev.toast) this.ui.showToast(ev.toast);
          }
        },
      );
      if (officialPrompt) activePrompt = officialPrompt;

      // 2b. Silent Pond Safe-Shore A Plus TV Lightstone Checkpoint (always usable for underwater retries!)
      const pondCpPrompt = wb.pondLightstone.update(
        dt,
        player.position,
        this.cameraController.camera.position,
        input.interactPressed,
        interactHint,
        (cp) => {
          player.setCheckpoint(cp.spawnPosition, cp.facingY);
          player.triggerInteractAnimation();
          mission.updateLastValidSpawn(
            [cp.spawnPosition.x, cp.spawnPosition.y, cp.spawnPosition.z],
            cp.facingY,
            cp.id,
          );
          mission.markPondLightstoneActivated();
          const result = this.save.saveMission01State(mission.toSaveState());
          if (result.ok) {
            cp.triggerActivationFeedback();
            this.audio.playCheckpoint();
            this.ui.showToast("Checkpoint saved at Silent Pond A Plus TV Lightstone!");
          } else {
            this.ui.showToast(`Checkpoint save failed: ${result.error ?? "storage blocked"}`, true);
          }
        },
      );
      if (pondCpPrompt) activePrompt = pondCpPrompt;

      // 3. Village exploration, Woodland Trail, Clearing & Return-to-Village Zone Triggers
      const sq = wb.definition.villageSquareZone;
      if (Math.hypot(player.position.x - sq.x, player.position.z - sq.z) <= sq.radius) {
        const res = mission.markEnteredVillageSquare();
        if (res.changed) {
          this.refreshMissionTitleAndHud();
          this.save.saveMission01State(mission.toSaveState());
          if (res.toast) this.ui.showToast(res.toast);
        }
      }
      const ov = wb.definition.overlookZone;
      if (Math.hypot(player.position.x - ov.x, player.position.z - ov.z) <= ov.radius) {
        const res = mission.markVisitedOverlook();
        if (res.changed) {
          this.save.saveMission01State(mission.toSaveState());
          if (res.toast) this.ui.showToast(res.toast);
        }
      }

      // Part 02 Woodland Trail Milestones
      if (f.glimmerInspected) {
        const tg1 = wb.definition.trailGlimmers[0];
        if (!f.trailLandmark1Reached && Math.hypot(player.position.x - tg1[0], player.position.z - tg1[2]) <= 6.5) {
          const res = mission.markTrailLandmark1();
          if (res.changed) {
            if (res.toast) this.ui.showToast(res.toast);
            this.persistSafeMissionProgress();
          }
        }
        const obs = wb.definition.trailObstacleZone;
        if (!f.trailObstaclePassed && player.position.z < obs.z - 2.0) {
          const res = mission.markTrailObstaclePassed();
          if (res.changed) this.persistSafeMissionProgress();
        }
        const clr = wb.definition.clearingZone;
        if (!f.clearingEntered && Math.hypot(player.position.x - clr.x, player.position.z - clr.z) <= clr.radius) {
          const res = mission.markClearingEntered();
          if (res.changed) {
            this.audio.playGlimmerDiscovery();
            this.refreshMissionTitleAndHud();
            if (res.toast) this.ui.showToast(res.toast);
            this.persistSafeMissionProgress();
          }
        }
      }

      // Part 04 Return to Village with Lumi — optional curious moments remembering "Lumora"!
      if (f.lumiAwakened && !f.returnedToVillage) {
        if (player.position.z > -72 && player.position.z < -62 && mission.markReturnBarkSeen("bark_trees")) {
          this.audio.playLumiChime();
          this.ui.showToast(LUMI_RETURN_CURIOSITY_BARKS.bark_trees);
        } else if (player.position.z > -56 && player.position.z < -47 && mission.markReturnBarkSeen("bark_creek")) {
          this.audio.playLumiChime();
          this.ui.showToast(LUMI_RETURN_CURIOSITY_BARKS.bark_creek);
        } else if (player.position.z > -42 && player.position.z < -33 && mission.markReturnBarkSeen("bark_butterflies")) {
          this.audio.playLumiChime();
          this.ui.showToast(LUMI_RETURN_CURIOSITY_BARKS.bark_butterflies);
        } else if (player.position.z > -32 && player.position.z < -26.5 && mission.markReturnBarkSeen("bark_lumora")) {
          this.audio.playLumiChime();
          this.ui.showToast(LUMI_RETURN_CURIOSITY_BARKS.bark_lumora);
        }

        const rv = wb.definition.villageReturnZone;
        if (
          player.position.z >= -25.5 ||
          (player.position.z >= -26.2 && Math.hypot(player.position.x - rv.x, player.position.z - rv.z) <= rv.radius)
        ) {
          const res = mission.markReturnedToVillage();
          if (res.changed) {
            this.audio.playLumiChime();
            this.refreshMissionTitleAndHud();
            if (res.toast) this.ui.showToast(res.toast);
            this.persistSafeMissionProgress();
          }
        }
      }

      // 3.5. Opening Objectives 03–04: Extinguished Square Village Lantern & Brass Reflector Cap Puzzle
      if (wb.villageLantern) {
        const vPrompt = wb.villageLantern.update(
          dt,
          player.position,
          f.rowanMorningSpoken,
          f.villageLanternInvestigated,
          f.villageReflectorFound,
          f.villageLanternRestored,
          input.interactPressed,
          interactHint,
          {
            onBeforeRowanExamine: () => this.handleVillageLanternBeforeRowan(),
            onInvestigateExtinguished: () => this.handleVillageLanternInvestigate(),
            onCollectReflector: () => this.handleCollectVillageReflector(),
            onRestoreLantern: () => this.handleRestoreVillageLantern(),
          },
        );
        if (vPrompt && !activePrompt) activePrompt = vPrompt;
      }

      // 4. Opening Objectives 05–06: Gated First Woodland Edge Blue Glimmer -> opens Part 02 Woodland Trail!
      if (f.villageLanternRestored) {
        if (wb.firstGlimmer.isPlayerInDiscoveryRange(player.position)) {
          const disc = mission.markGlimmerDiscovered();
          if (disc.changed) {
            this.audio.playGlimmerDiscovery();
            this.refreshMissionTitleAndHud();
            if (disc.toast) this.ui.showToast(disc.toast);
            this.persistSafeMissionProgress();
          }
        }
        const glimmerPrompt = wb.firstGlimmer.update(
          dt,
          player.position,
          mission.getFlags().glimmerDiscovered,
          interactHint,
        );
        if (glimmerPrompt) {
          activePrompt = glimmerPrompt;
          if (input.interactPressed) {
            const insp = mission.tryInspectFirstGlimmer(wb.firstGlimmer.isPlayerInInteractRange(player.position));
            player.triggerInteractAnimation();
            wb.firstGlimmer.triggerInspectPulse();
            if (insp.changed) {
              this.audio.playGlimmerInspect();
              wb.setTrailOpen(true);
              wb.malibanCollectibles.syncState(
                this.save.getMalibanCollection(),
                true,
                mission.getFlags().lumiAwakened,
              );
              this.refreshMissionTitleAndHud();
              this.persistSafeMissionProgress();
              this.setMode("dialogue");
              this.ui.openDialogue(
                KIRO_GLIMMER_DISCOVERY_DIALOGUE,
                (line) => this.audio.playDialogueAdvance(line.speaker),
                () => {
                  if (insp.toast) this.ui.showToast(insp.toast);
                  this.resumePlaying();
                },
              );
            } else if (insp.toast) {
              this.audio.playGlimmerDiscovery();
              this.ui.showToast(insp.toast);
            }
          }
        }
      }

      // 5. Part 03–04 Ancient Tree & Damaged Lantern Site (Trapped Lumi + Check-ins + 3-Piece Finale!)
      const curFlags = mission.getFlags();
      const lanternPrompt = wb.ancientSite.update(
        dt,
        player.position,
        this.cameraController.camera.position,
        curFlags.clearingEntered,
        curFlags.lumiRescueRequested,
        mission.getFragmentsFoundCount(),
        curFlags.fragmentsPlacedCount,
        curFlags.lumiAwakened,
        input.interactPressed,
        interactHint,
        () => this.handleOpenLanternInspect(),
        () => this.handleLanternCheckInOrPlaceFragments(),
      );
      if (lanternPrompt) activePrompt = lanternPrompt;

      // 5b. Area 1 — The Silent Pond (Moonbreath Activation Stone, 3 Moonbreath Mushrooms & Deep Underwater Cave Discovery)
      const pondPrompt = wb.pondQuest.update(
        dt,
        player.position,
        curFlags.lumiRescueRequested,
        curFlags.moonbreathMushroomsFound,
        curFlags.moonbreathStoneActivated,
        player.hasMoonbreathActive(),
        curFlags.sanctuaryPassageDiscovered,
        input.interactPressed,
        interactHint,
        {
          onInspectStone: () => this.handleInspectMoonbreathStone(),
          onActivateStone: () => this.handleActivateMoonbreathStone(),
          onRechargeMoonbreath: () => this.handleRechargeMoonbreath(),
          onCollectMushroom: (id, label) => this.handleCollectMoonbreathMushroom(id, label),
          onDiscoverPassage: () => this.handleDiscoverSanctuaryPassage(),
          onExamineDeepSeal: () => this.handleExaminePondDeepSeal(),
        },
      );
      if (pondPrompt && !activePrompt) activePrompt = pondPrompt;
      }

      // 5b2. Streamed Hidden Sanctuary Cavern (runs seamlessly as Kiro rises toward the luminous skylight opening!)
      const curFlags = mission.getFlags();
      const activeReg = wb.getActiveRegion();
      if (activeReg !== this.lastHudRegion) {
        this.lastHudRegion = activeReg;
        this.refreshMissionTitleAndHud();
      }
      if (activeReg === "exterior") {
        const extShortcutPrompt = wb.updateExteriorShortcut(
          player.position,
          input.interactPressed,
          interactHint,
          () => this.handleEnterSanctuaryShortcutIn(),
          () =>
            this.ui.showToast(
              "A mossy carved stone archway sealed tightly into the pond hillside — ancient energy inside the cavern may open it.",
            ),
        );
        if (extShortcutPrompt && !activePrompt) activePrompt = extShortcutPrompt;
      }
      if (activeReg === "tunnel") {
        if (!curFlags.sanctuaryPassageDiscovered) {
          this.handleDiscoverSanctuaryPassage();
        }
        const prog = wb.tunnel.getTunnelProgress(player.position);
        if (this.tunnelLastProgress < 0 || Math.abs(prog - this.tunnelLastProgress) > 0.08) {
          this.tunnelLastProgress = prog;
          this.tunnelStallTimer = 0;
        } else {
          this.tunnelStallTimer += dt;
          if (!this.tunnelLostHintShown && this.tunnelStallTimer >= 13.5) {
            this.tunnelLostHintShown = true;
            this.ui.showToast("Follow the glowing crystals.");
            this.ui.triggerWorldMarkerPulse(7.5);
          }
        }
      } else {
        this.tunnelStallTimer = 0;
        this.tunnelLastProgress = -1;
        this.tunnelLostHintShown = false;
      }

      if (wb.sanctuary && wb.sanctuary.group.visible) {
        // Allow player to skip the brief Sanctuary Awakening camera beat cleanly via Space or Pause key
        if (wb.sanctuary.isAwakeningActive() && (input.jumpPressed || input.pausePressed)) {
          wb.sanctuary.finishAwakeningImmediate();
        }
        const sancPrompt = wb.sanctuary.update(
          dt,
          player.position,
          this.cameraController.camera.position,
          curFlags.sanctuaryDiscovered,
          curFlags.sanctuaryLightstoneActivated,
          curFlags.fragmentGroveFound,
          curFlags.fragmentShrineFound,
          input.interactPressed,
          interactHint,
          {
            onDiscoverSanctuary: () => this.handleDiscoverHiddenSanctuary(),
            onDiscoverPedestal: () => this.handleDiscoverSanctuaryPedestal(),
            onActivateSanctuaryLightstone: () => this.handleActivateSanctuaryLightstone(),
            onRechargeMoonbreath: () => this.handleRechargeMoonbreath(),
            onExaminePedestalLocked: (count) => this.handleExaminePedestalLocked(count),
            onActivateConduit1: () => this.handleActivateSanctuaryConduit1(),
            onReadClue: (id, text) => this.handleReadSanctuaryClue(id, text),
            onRotatePillar: (ring, sym, aligned) => this.handleRotateSanctuaryPillar(ring, sym, aligned),
            onActivateConduit2: () => this.handleActivateSanctuaryConduit2(),
            onExamineConduit3Missing: (mGrove, mShrine) =>
              this.handleExamineConduit3Missing(mGrove, mShrine),
            onActivateConduit3: () => this.handleActivateSanctuaryConduit3(),
            onAwakeningComplete: () => this.handleSanctuaryAwakeningComplete(),
            onCollectFinalFragment: () => this.handleCollectSanctuaryFragment(),
            onUseShortcutPassage: () => this.handleUseSanctuaryShortcutOut(),
          },
        );
        if (sancPrompt && !activePrompt) activePrompt = sancPrompt;
      }

      if (exteriorActive) {
      // 5c. Area 2 — The Whispering Grove (Fallen Storm Branches & Fragment 02)
      const grovePrompt = wb.whisperingGrove.update(
        dt,
        player.position,
        curFlags.lumiRescueRequested,
        input.interactPressed,
        interactHint,
        {
          onExamineBeforeQuest: () => this.handleBeforeQuestFragmentHint("The Whispering Grove"),
          onClearObstruction: () => this.handleClearGroveObstruction(),
          onCollectGroveFragment: () => this.handleCollectGroveFragment(),
        },
      );
      if (grovePrompt && !activePrompt) activePrompt = grovePrompt;

      // 5d. Area 3 — The Forgotten Shrine (3 Rotating Carved Stone Rings, Clue Stones & Fragment 03)
      const shrinePrompt = wb.forgottenShrine.update(
        dt,
        player.position,
        curFlags.lumiRescueRequested,
        input.interactPressed,
        interactHint,
        {
          onExamineBeforeQuest: () => this.handleBeforeQuestFragmentHint("The Forgotten Shrine"),
          onInspectClueTablet: (title, text) => this.ui.showToast(`${title}: ${text}`),
          onRotateMechanism: (idx, sym, aligned, allAligned) =>
            this.handleRotateShrineMechanism(idx, sym, aligned, allAligned),
          onCollectShrineFragment: () => this.handleCollectShrineFragment(),
        },
      );
      if (shrinePrompt && !activePrompt) activePrompt = shrinePrompt;

      // 6. Part 01 Morning & Part 05–06 Elder Rowan & Porch Map Table (`Ancient_Map.glb`)
      const rowanPrompt = wb.elderRowan.update(
        dt,
        player.position,
        curFlags.lumiAwakened,
        curFlags.rowanSpoken,
        curFlags.mapExamined,
        input.interactPressed,
        interactHint,
        () => this.handleInteractElderRowan(),
        () => this.handleOpenMapJournal("map", true),
        curFlags.enteredVillageSquare && !curFlags.rowanMorningSpoken,
      );
      if (rowanPrompt) activePrompt = rowanPrompt;

      // 6b. Maliban Branded Product Collectibles (E / F on desktop, existing mobile COLLECT button)
      const malibanInteractHint =
        this.currentSettings.keyBindings.interact.primary === "KeyF" ? "E" : interactHint;
      const malibanPrompt = wb.malibanCollectibles.update(
        dt,
        player.position,
        this.cameraController.camera.position,
        !activePrompt && input.interactPressed,
        malibanInteractHint,
        (def) => this.handleCollectMalibanProduct(def),
      );
      if (!activePrompt && malibanPrompt) activePrompt = malibanPrompt;

      // 7. Trail Gate & Part 06 Broken River Bridge Prompts
      const landmark = wb.getWorldLandmarkPrompt(
        player.position,
        curFlags.glimmerInspected,
        curFlags.villageLanternRestored,
      );
      if (landmark.nearBrokenBridge) {
        const bRes = mission.markBridgeVisited();
        if (bRes.changed) {
          if (bRes.toast) this.ui.showToast(bRes.toast);
          this.persistSafeMissionProgress();
        }
      }
      if (!activePrompt && landmark.prompt) {
        activePrompt = landmark.prompt;
      }
      }

      this.ui.setInteractionPrompt(activePrompt, input.usingTouch);

      // Custom map waypoint 3D beam animation & auto-arrival check
      if (this.customMapMarker) {
        const reg = wb.getActiveRegion();
        const beamVisible = reg === "exterior";
        if (this.customMarkerBeamGroup) {
          this.customMarkerBeamGroup.visible = beamVisible;
          if (beamVisible && this.customMarkerRingMesh && this.customMarkerBeamMat && this.customMarkerRingMat) {
            const pulse = 0.5 + 0.5 * Math.sin(this.levelElapsed * 3.4);
            this.customMarkerRingMesh.rotation.y += dt * 0.9;
            const rs = 0.92 + pulse * 0.24;
            this.customMarkerRingMesh.scale.set(rs, rs, rs);
            this.customMarkerBeamMat.opacity = 0.22 + pulse * 0.12;
            this.customMarkerRingMat.opacity = 0.5 + pulse * 0.28;
          }
        }
        if (beamVisible) {
          const distPin = Math.hypot(
            player.position.x - this.customMapMarker.worldPos[0],
            player.position.z - this.customMapMarker.worldPos[2],
          );
          if (distPin < 4.8) {
            const arrivedLabel = this.customMapMarker.label;
            this.handleSetCustomMapMarker(null);
            this.audio.playLumiChime();
            this.ui.showToast(`Reached map marker: ${arrivedLabel}`);
          }
        }
      }

      this.ui.updateWorldMarkers(
        dt,
        this.cameraController.camera,
        player.position,
        this.buildActiveWorldMarkers(),
        this.mode === "playing" && !this.cameraController.isFreeCamActive(),
      );

      // 8. Contextual dismissible tutorial / Lumi companion hint
      const hint = mission.getActiveTutorialHint(
        this.currentSettings.keyBindings,
        input.usingTouch,
        this.hasMoved,
        this.hasLooked,
        activePrompt !== null && activePrompt.kind !== "boundary",
        this.currentSettings.companionHints,
      );
      this.ui.setTutorialHint(hint);

      // 9. Periodic safe ground position autosave
      this.safePosPersistAccum += dt;
      if (this.safePosPersistAccum >= 6.0 && player.isGrounded()) {
        this.safePosPersistAccum = 0;
        this.persistSafeMissionProgress();
      }

      if (this.cameraController.isCinematicFocusActive()) {
        this.cameraController.updateCinematicFocus(dt);
      } else {
        this.cameraController.update(
          dt,
          player.getCameraFocusTarget(),
          input,
          this.physics,
          false,
          {
            inSwimMode: player.isInSwimMode(),
            inTunnel: wb.getActiveRegion() === "tunnel",
          },
        );
      }

      // Evaluate camera-driven underwater visuals & audio strictly from active camera 3D position!
      wb.waterVolumes.sampleForCamera(this.cameraController.camera.position, this.camUnderwaterBuf);
      const targetUwMix = this.camUnderwaterBuf.underwater ? 1 : 0;
      this.cameraUnderwaterMix += (targetUwMix - this.cameraUnderwaterMix) * (1 - Math.exp(-12 * dt));
      wb.setCameraUnderwaterFog(this.camUnderwaterBuf.underwater, this.camUnderwaterBuf.depthBelowSurface);
      this.audio.setUnderwaterMode(this.camUnderwaterBuf.underwater, this.camUnderwaterBuf.depthBelowSurface);
    } else if (this.mode === "dialogue" || this.mode === "inspect" || this.mode === "map") {
      // Keep world & character gently alive while reading story dialogue or studying the map!
      this.ui.setBreathHud(player.getBreathHudSnapshot(), false);
      player.visualUpdate(dt);
      this.audio.updateAmbience(dt, this.mode === "dialogue");
      wb.elderRowan.update(dt, player.position, f.lumiAwakened, f.rowanSpoken, f.mapExamined, false, "", () => undefined, () => undefined);
      wb.ancientSite.update(
        dt,
        player.position,
        this.cameraController.camera.position,
        f.clearingEntered,
        f.lumiRescueRequested,
        mission.getFragmentsFoundCount(),
        f.fragmentsPlacedCount,
        f.lumiAwakened,
        false,
        "",
        () => undefined,
        () => undefined,
      );
      wb.starterLightstone.update(dt, player.position, this.cameraController.camera.position, false, "", () => undefined);
      wb.officialLightstone.update(dt, player.position, this.cameraController.camera.position, false, "", () => undefined);
      wb.pondLightstone.update(dt, player.position, this.cameraController.camera.position, false, "", () => undefined);
      wb.villageLantern?.update(
        dt,
        player.position,
        f.rowanMorningSpoken,
        f.villageLanternInvestigated,
        f.villageReflectorFound,
        f.villageLanternRestored,
        false,
        "",
        {
          onBeforeRowanExamine: () => undefined,
          onInvestigateExtinguished: () => undefined,
          onCollectReflector: () => undefined,
          onRestoreLantern: () => undefined,
        },
      );
      if (wb.firstGlimmer.group.visible) {
        wb.firstGlimmer.update(dt, player.position, false, "");
      }
      if (this.cameraController.isCinematicFocusActive()) {
        this.cameraController.updateCinematicFocus(dt);
      }
    } else if (this.mode === "title") {
      this.ui.setBreathHud(player.getBreathHudSnapshot(), false);
      player.visualUpdate(dt);
      wb.starterLightstone.update(dt, player.position, this.cameraController.camera.position, false, "E", () => undefined);
      wb.officialLightstone.update(dt, player.position, this.cameraController.camera.position, false, "E", () => undefined);
      wb.pondLightstone.update(dt, player.position, this.cameraController.camera.position, false, "E", () => undefined);
      wb.firstGlimmer.update(dt, player.position, false, "E");
      this.cameraController.update(dt, player.getCameraFocusTarget(), input, this.physics, true);
    } else if (this.mode === "paused") {
      this.ui.setBreathHud(player.getBreathHudSnapshot(), false);
    }

    if (this.mode !== "paused") {
      const liveFlags = mission.getFlags();
      wb.update(
        dt,
        player.position,
        player.getFacingYaw(),
        this.cameraController.camera.position,
        false,
        player.getAchievedSpeed(),
        player.isGrounded(),
        this.mode === "playing" ? (intensity) => this.audio.playWaterSplash(intensity) : undefined,
        this.waterSampleBuf.volumeId === "silent_pond" && this.waterSampleBuf.inWater,
        this.camUnderwaterBuf.underwater,
        this.camUnderwaterBuf.depthBelowSurface,
        {
          pond: liveFlags.fragmentPondFound,
          grove: liveFlags.fragmentGroveFound,
          shrine: liveFlags.fragmentShrineFound,
        },
      );
    }
  }

  private updateSkywayFrame(dt: number, rawDt: number, input: ReturnType<InputManager["sample"]>): void {
    const level = this.levelManager.getCurrent();
    const player = this.player!;
    if (!level) return;

    if (this.mode === "playing") {
      this.levelElapsed += dt;
      this.quality.recordFrame(rawDt);

      if (this.cameraController.isFreeCamActive()) {
        this.cameraController.updateFreeCam(dt, input);
        player.visualUpdate(dt);
        const reduced = this.quality.getProfile().reducedMotion;
        level.sky.update(dt, this.cameraController.camera.position, this.cameraController.camera.position);
        level.vegetation.update(dt, this.cameraController.camera.position, player.position);
        level.grass.update(dt, player.position, reduced);
        level.water.update(dt);
        level.ambientLife.update(dt);
        return;
      }

      const cameraYaw = this.cameraController.getYaw();
      player.queueEdgeInputs(input);
      this.physics.step(dt, (fixedDt) => {
        player.fixedUpdate(fixedDt, input, cameraYaw, level.definition.climbVolumes);
      });
      player.visualUpdate(dt);

      level.collectibles.update(dt, player.position, (collected, total) => {
        this.audio.playCoin();
        this.ui.setCoins(collected, total, true);
      });

      const interactHint = formatKeyCodeLabel(this.currentSettings.keyBindings.interact.primary);
      let activePrompt: InteractionPrompt | null = null;
      const cpPrompt = level.checkpoints.update(
        dt,
        player.position,
        input.interactPressed,
        (name, spawnPos, facingY) => {
          player.setCheckpoint(spawnPos, facingY);
          player.triggerInteractAnimation();
          this.audio.playCheckpoint();
          this.ui.showToast(`${name} lit! Checkpoint saved`);
        },
        interactHint,
      );
      if (cpPrompt) activePrompt = cpPrompt;

      const portalPrompt = level.portal.update(
        dt,
        player.position,
        input.interactPressed,
        () => this.handleSkywayComplete(),
        interactHint,
      );
      if (portalPrompt) activePrompt = portalPrompt;

      if (!activePrompt && player.getNearbyClimbVolume()) {
        activePrompt = {
          label: "Climbing Cliff (Future Chapter)",
          actionHint: "!",
          kind: "climb",
        };
      }
      this.ui.setInteractionPrompt(activePrompt, input.usingTouch);
      this.ui.updateWorldMarkers(
        dt,
        this.cameraController.camera,
        player.position,
        this.buildActiveWorldMarkers(),
        this.mode === "playing" && !this.cameraController.isFreeCamActive(),
      );

      this.cameraController.update(
        dt,
        player.getCameraFocusTarget(),
        input,
        this.physics,
        false,
        {
          inSwimMode: player.isInSwimMode(),
          inTunnel: false,
        },
      );
    } else if (this.mode === "title" || this.mode === "completed") {
      player.visualUpdate(dt);
      level.portal.update(dt, player.position, false, () => undefined);
      this.cameraController.update(dt, player.getCameraFocusTarget(), input, this.physics, true);
    }

    if (this.mode !== "paused") {
      const reduced = this.quality.getProfile().reducedMotion;
      level.sky.update(dt, player.position, this.cameraController.camera.position);
      level.vegetation.update(dt, this.cameraController.camera.position, player.position);
      level.grass.update(dt, player.position, reduced);
      level.water.update(dt);
      level.ambientLife.update(dt);
    }
  }

  private refreshDebugMetrics(): void {
    if (!this.renderer || !this.player) return;
    const info = this.renderer.info;
    const profile = this.quality.getProfile();
    const { p50, p95 } = this.computeFramePercentiles();

    const veg = this.willowbrook?.vegetation ?? this.levelManager.getCurrent()?.vegetation;
    const grass = this.willowbrook?.grass ?? this.levelManager.getCurrent()?.grass;
    const treeLod = veg?.getTreeLodCounts() ?? { instanced: 0, billboarded: 0 };
    const floraCounts = veg?.getFloraCounts() ?? { flowers: 0, floraTotal: 0, vines: 0 };
    const grassCounts = grass?.getActiveCounts() ?? { grass: 0, flowers: 0 };

    this.debugMetrics.worldMode = this.worldMode;
    this.debugMetrics.fps = this.smoothFps;
    this.debugMetrics.frameTimeMs = this.smoothFrameMs;
    this.debugMetrics.p50FrameMs = p50;
    this.debugMetrics.p95FrameMs = p95;
    this.debugMetrics.drawCalls = this.lastFrameDrawCalls;
    this.debugMetrics.triangles = this.lastFrameTriangles;
    this.debugMetrics.geometries = info.memory.geometries;
    this.debugMetrics.textures = info.memory.textures;
    this.debugMetrics.loadedBytes = this.assets.getTotalBytesLoaded();
    this.debugMetrics.qualityPreset = this.quality.getPreset();
    this.debugMetrics.resolvedQuality = profile.tier;
    this.debugMetrics.pixelRatio = this.renderer.getPixelRatio();
    this.debugMetrics.bloomEnabled = this.useComposer && profile.bloomEnabled;
    this.debugMetrics.dofEnabled = this.useComposer && profile.dofEnabled;
    this.debugMetrics.motionBlurEnabled = this.useComposer && profile.motionBlurEnabled;
    this.debugMetrics.playerState = this.player.getState();
    this.debugMetrics.activeClip = this.player.getActiveClip();
    this.debugMetrics.locomotionPlaybackRate = this.player.getLocomotionPlaybackRate();
    this.debugMetrics.achievedSpeed = this.player.getAchievedSpeed();
    this.debugMetrics.requestedSpeed = this.player.getRequestedSpeed();
    this.debugMetrics.footGroundOffset = this.player.getFootGroundOffset();
    this.debugMetrics.grounded = this.player.isGrounded();
    this.debugMetrics.coyoteTimer = this.player.getCoyoteTimer();
    this.debugMetrics.position[0] = this.player.position.x;
    this.debugMetrics.position[1] = this.player.position.y;
    this.debugMetrics.position[2] = this.player.position.z;
    this.debugMetrics.velocity[0] = this.player.velocity.x;
    this.debugMetrics.velocity[1] = this.player.velocity.y;
    this.debugMetrics.velocity[2] = this.player.velocity.z;
    this.debugMetrics.colliderCount = this.physics.getColliderCount();
    const bldgLod = this.willowbrook?.getBuildingLodCounts() ?? { lod0: 0, lod1: 0 };
    const wildLod = this.willowbrook?.getWildlifeLodCounts() ?? { near: 0, far: 0 };
    const camP = this.cameraController.camera.position;

    this.debugMetrics.instancedTrees = treeLod.instanced;
    this.debugMetrics.billboardedTrees = treeLod.billboarded;
    this.debugMetrics.buildingsLod0 = bldgLod.lod0;
    this.debugMetrics.buildingsLod1 = bldgLod.lod1;
    this.debugMetrics.wildlifeNearLod = wildLod.near;
    this.debugMetrics.wildlifeFarLod = wildLod.far;
    this.debugMetrics.freeCamActive = this.cameraController.isFreeCamActive();
    this.debugMetrics.freeCamSpeed = this.cameraController.getFreeCamSpeed();
    this.debugMetrics.cameraPos[0] = camP.x;
    this.debugMetrics.cameraPos[1] = camP.y;
    this.debugMetrics.cameraPos[2] = camP.z;
    this.debugMetrics.activeGrassInstances = grassCounts.grass;
    this.debugMetrics.activeFlowerInstances = floraCounts.flowers + grassCounts.flowers;
    this.debugMetrics.activeFloraInstances = floraCounts.floraTotal;
    this.debugMetrics.activeVines = floraCounts.vines;
    this.debugMetrics.activeWildlife = this.willowbrook?.getActiveWildlifeCount() ?? 0;
    this.debugMetrics.activeParticles =
      this.willowbrook?.getActiveParticleCount() ??
      this.levelManager.getCurrent()?.getActiveParticleCount() ??
      0;
    this.debugMetrics.activeShadowCasters =
      this.willowbrook?.getActiveShadowCasters() ??
      this.levelManager.getCurrent()?.getActiveShadowCasters() ??
      0;
    this.debugMetrics.pointerLocked = this.input.isPointerLocked();
    this.debugMetrics.physicsSteps = this.physics.getLastSteps();
    this.debugMetrics.objectiveId = this.mission?.getActiveObjective().id ?? "skyway_dev";
    this.debugMetrics.inWater = this.player.isInWater();
    this.debugMetrics.headSubmerged = this.player.isHeadSubmerged();
    this.debugMetrics.cameraUnderwater = this.camUnderwaterBuf.underwater;
    this.debugMetrics.breathSeconds = this.player.getBreathSeconds();
    this.debugMetrics.moonbreathSeconds = this.player.getMoonbreathSeconds();
    this.debugMetrics.activeFish = this.willowbrook?.getActiveFishCount() ?? 0;
    this.debugMetrics.activeRegion = this.willowbrook?.getActiveRegion() ?? "exterior";
    this.debugMetrics.sanctuaryLoaded = this.willowbrook?.isSanctuaryLoaded() ?? false;
  }

  private readonly handleResize = (): void => {
    if (!this.renderer) return;
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const dpr = this.quality.getPixelRatio();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.cameraController.resize(width, height);
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(width, height);
    }
    if (this.cinematicPass) {
      this.cinematicPass.uniforms.uResolution.value.set(width, height);
    }
    this.levelManager.getCurrent()?.ambientLife.applyQuality(this.quality.getProfile(), dpr);
  };

  private readonly handleVisibilityChange = (): void => {
    this.tabHidden = document.hidden;
    if (document.hidden) {
      this.audio.setAmbienceActive(false);
      if (this.mode === "playing") {
        if (this.worldMode === "willowbrook") {
          this.persistSafeMissionProgress();
        }
        this.setMode("paused");
      }
    } else {
      this.lastTimestamp = performance.now();
      this.audio.setAmbienceActive(this.mode === "playing" || this.mode === "dialogue");
    }
  };

  private exposeDevHandle(): void {
    const win = window as unknown as { __LUMORA__?: unknown };
    win.__LUMORA__ = {
      getState: () => {
        this.refreshDebugMetrics();
        const level = this.levelManager.getCurrent();
        return {
          worldMode: this.worldMode,
          mode: this.mode,
          validatedClips: this.player?.getValidatedClipCount() ?? 0,
          missingClips: this.player?.getMissingClips() ?? [],
          mission: this.mission
            ? {
                activePart: this.mission.getActivePart(),
                activeObjective: this.mission.getActiveObjective(),
                objectives: this.mission.getObjectives(),
                flags: this.mission.getFlags(),
                lumiMode: this.willowbrook?.lumi.getMode() ?? "hidden",
              }
            : null,
          hasSavedMission: this.save.hasValidMission01Save(),
          coinsCollected: level?.collectibles.getCollectedCount() ?? 0,
          coinsTotal: level?.collectibles.getTotalCount() ?? 0,
          checkpointsLit: level?.checkpoints.getActivatedCount() ?? 0,
          totalAssetBytes: this.assets.getTotalBytesLoaded(),
          cameraYaw: this.cameraController.getYaw(),
          cameraPitch: this.cameraController.getPitch(),
          settings: this.save.getSettings(),
          metrics: { ...this.debugMetrics },
        };
      },
      teleportForTest: (x: number, y: number, z: number, facingY?: number) => {
        if (!this.player) return;
        if (x < -64 && this.willowbrook) {
          this.willowbrook.ensureSanctuaryBuilt();
        }
        const cap = this.player.getCapsuleParams();
        this.player.position.set(x, y, z);
        this.player.velocity.set(0, 0, 0);
        this.physics.teleportPlayer(this.player.position, cap.radius, cap.halfHeight);
        this.willowbrook?.updateRegionStreaming(this.player.position);
        if (facingY !== undefined) {
          this.cameraController.snapBehind(this.player.getCameraFocusTarget(), facingY);
        }
      },
      getRescueDebugInfo: () => ({
        inSwimMode: this.player?.isInSwimMode() ?? false,
        headSubmerged: this.player?.isHeadSubmerged() ?? false,
        cameraUnderwater: this.camUnderwaterBuf.underwater,
        breathSeconds: this.player?.getBreathSeconds() ?? 30,
        moonbreathSeconds: this.player?.getMoonbreathSeconds() ?? 0,
        activeFish: this.willowbrook?.getActiveFishCount() ?? 0,
        activeRegion: this.willowbrook?.getActiveRegion() ?? "exterior",
        sanctuaryLoaded: this.willowbrook?.isSanctuaryLoaded() ?? false,
        sanctuaryPillars: this.willowbrook?.sanctuary?.getPillarStates() ?? [],
        sanctuaryPillarPositions: this.willowbrook?.sanctuary?.getPillarPositions() ?? [],
        sanctuaryCoords: this.willowbrook?.definition.hiddenSanctuary ?? null,
        shrineDials: this.willowbrook?.forgottenShrine.getDialStates() ?? [],
        shrineDialPositions: this.willowbrook?.forgottenShrine.getDialPositions() ?? [],
        pondCoords: this.willowbrook?.definition.silentPond ?? null,
        groveCoords: this.willowbrook?.definition.whisperingGrove ?? null,
        shrineCoords: this.willowbrook?.definition.forgottenShrine ?? null,
      }),
      setCameraAnglesForTest: (yaw: number, pitch: number) => {
        this.cameraController.setAnglesImmediate(yaw, pitch);
      },
      getTunnelDebugInfo: () => {
        const wb = this.willowbrook;
        const pos = this.player?.position ?? new THREE.Vector3();
        return {
          tunnelLengthMeters: wb ? Number(wb.tunnel.tunnelLengthMeters.toFixed(1)) : 0,
          tunnelProgress: wb ? Number(wb.tunnel.getTunnelProgress(pos).toFixed(3)) : -1,
          nextWaypoint: wb ? wb.tunnel.getNextWaypoint(pos, false) : null,
          activeRegion: wb?.getActiveRegion() ?? "exterior",
          exteriorCulled: wb?.isExteriorCulled() ?? false,
          sanctuaryVisible: wb?.sanctuary?.group.visible ?? false,
          cameraDistance: Number(this.cameraController.getCurrentDistance().toFixed(2)),
          cameraPitch: Number(this.cameraController.getPitch().toFixed(3)),
          cameraPos: [
            Number(this.cameraController.camera.position.x.toFixed(2)),
            Number(this.cameraController.camera.position.y.toFixed(2)),
            Number(this.cameraController.camera.position.z.toFixed(2)),
          ],
          samplePoints: wb
            ? wb.tunnel.curve.getSpacedPoints(18).map((p) => [
                Number(p.x.toFixed(2)),
                Number(p.y.toFixed(2)),
                Number(p.z.toFixed(2)),
              ])
            : [],
        };
      },
      requestHintForTest: () => this.handleRequestProgressiveHint(),
      forceBreathForTest: (seconds: number) => {
        if (!this.player) return;
        if (seconds <= 0) {
          this.handleBreathDepleted();
        } else {
          this.player.activateMoonbreath(0);
        }
      },
      setQuality: (preset: UserSettings["quality"]) => {
        const nextGraphics = presetDefaultsForGraphics(
          preset,
          this.currentSettings.graphics.reducedMotion,
        );
        this.applySettingsPatch({
          quality: preset,
          graphics: nextGraphics,
        });
      },
      updateSettings: (patch: Partial<UserSettings>) => this.applySettingsPatch(patch),
      triggerInteractForTest: () => this.input.triggerInteractNeutral(),
      openMapForTest: (tab?: MapJournalTab, fromRowanTable = false) =>
        this.handleOpenMapJournal(tab ?? "map", fromRowanTable),
      inspectMalibanProductForTest: (productId: MalibanProductId) => {
        this.handleOpenMapJournal("collection", false);
        this.ui.openMalibanProductInspector(productId);
      },
      setCustomMapMarkerForTest: (
        req: { mapX: number; mapZ: number; label: string; landmarkId?: string } | null,
      ) => this.handleSetCustomMapMarker(req),
      getCustomMapMarker: () => this.customMapMarker,
      getMalibanDebugInfo: () => ({
        saved: this.save.getMalibanCollection(),
        runtime: this.willowbrook?.malibanCollectibles.getDebugInfo() ?? null,
      }),
      getSanctuaryConduitInfo: () => {
        const s = this.willowbrook?.sanctuary;
        return {
          conduits: s?.getConduitPositions() ?? [],
          clues: s?.getCluePositions() ?? [],
          pillars: s?.getPillarStates() ?? [],
          pillarPositions: s?.getPillarPositions() ?? [],
          pedestalPos: s ? [s.mechanismPos.x, s.mechanismPos.y, s.mechanismPos.z] : null,
          shortcutPos: s ? [s.returnSpringPos.x, s.returnSpringPos.y, s.returnSpringPos.z] : null,
          exteriorShortcutPos: this.willowbrook
            ? [
                this.willowbrook.exteriorShortcutPos.x,
                this.willowbrook.exteriorShortcutPos.y,
                this.willowbrook.exteriorShortcutPos.z,
              ]
            : null,
          awakeningActive: s?.isAwakeningActive() ?? false,
        };
      },
      finishAwakeningForTest: () => this.willowbrook?.sanctuary?.finishAwakeningImmediate(),
      jumpToSanctuaryReview: () => {
        if (!this.willowbrook || !this.mission || !this.player) return;
        const s = this.willowbrook.ensureSanctuaryBuilt();
        const cap = this.player.getCapsuleParams();
        this.player.position.set(s.overlookPos.x, s.overlookPos.y + 0.35, s.overlookPos.z);
        this.player.velocity.set(0, 0, 0);
        this.physics.teleportPlayer(this.player.position, cap.radius, cap.halfHeight);
        this.willowbrook.updateRegionStreaming(this.player.position);
        this.cameraController.snapBehind(this.player.getCameraFocusTarget(), -Math.PI * 0.5);
        this.refreshMissionTitleAndHud();
      },
      toggleColliders: () => this.physics.setDebugVisible(!this.physics.isDebugVisible()),
      setFreeCamPose: (x: number, y: number, z: number, yaw: number, pitch: number) => {
        this.cameraController.setFreeCamPose(x, y, z, yaw, pitch);
        this.ui.setFreeCamBanner(true);
      },
      exitFreeCam: () => {
        this.cameraController.setFreeCam(false);
        this.ui.setFreeCamBanner(false);
      },
      reloadWorldForLeakTest: () => {
        if (this.worldMode === "willowbrook") {
          this.buildWillowbrookWorld();
        } else {
          this.loadSkywayLevel(this.currentLevelId);
        }
      },
      restartLevel: () =>
        this.worldMode === "willowbrook" ? this.handleStartNewGame() : this.restartSkywayLevel(),
    };
  }

  dispose(): void {
    if (this.rafId !== null) window.cancelAnimationFrame(this.rafId);
    window.removeEventListener("resize", this.handleResize);
    window.removeEventListener("orientationchange", this.handleResize);
    document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    this.canvas.removeEventListener("webglcontextlost", this.handleContextLost);
    this.canvas.removeEventListener("webglcontextrestored", this.handleContextRestored);
    this.willowbrook?.dispose();
    this.disposeCustomMarkerBeam();
    this.levelManager.unload();
    this.player?.dispose();
    this.physics.dispose();
    this.assets.dispose();
    this.input.dispose();
    this.audio.dispose();
    this.ui.dispose();
    this.composer?.dispose();
    this.composerTarget?.dispose();
    this.renderer?.dispose();
  }
}
