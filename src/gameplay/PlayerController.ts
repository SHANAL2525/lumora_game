import * as THREE from "three";
import type { AudioManager } from "../engine/AudioManager";
import type { GroundSample, PhysicsWorld } from "../engine/PhysicsWorld";
import type {
  BreathAccessibilityMode,
  BreathHudSnapshot,
  ClimbVolumeDefinition,
  InputSnapshot,
  KiroClipName,
} from "../types/game";
import { createSoftOrbTexture } from "../world/ParticleTexture";
import type { WaterVolumeQueryResult } from "../world/WaterVolumeSystem";
import { AnimationController, type LocomotionCalibration } from "./AnimationController";

export type PlayerState =
  | "idle"
  | "walk"
  | "run"
  | "jump"
  | "fall"
  | "land"
  | "crouchIdle"
  | "crouchWalk"
  | "slide"
  | "interact"
  | "victory"
  | "wading"
  | "waterEntry"
  | "floating"
  | "surfaceSwim"
  | "diving"
  | "underwaterSwim"
  | "ascending"
  | "surfacing"
  | "waterExit";

const CAPSULE_RADIUS = 0.28;
const CAPSULE_HALF_HEIGHT = 0.34;
const MODEL_SCALE = 1.26;
/** Rapier character controller skin offset is 0.025m; visual offset plants Kiro's soles flush on terrain. */
const CONTROLLER_SKIN_OFFSET = 0.024;

// Calibrated physical reference speeds measured from Kiro.glb foot-stance kinematics * MODEL_SCALE
const LOCOMOTION_CAL: LocomotionCalibration = {
  walkRefSpeed: 0.92,
  runRefSpeed: 2.42,
  crouchRefSpeed: 0.68,
};

// Responsive, kid-friendly platformer speeds aligned with calibrated gait cadence & Level 1 gaps
const WALK_SPEED = 2.35;
const RUN_SPEED = 4.65;
const CROUCH_SPEED = 1.32;
const SLIDE_SPEED = 5.8;
const GRAVITY = -23.5;
const MAX_FALL_SPEED = -22.0;
const JUMP_VELOCITY = 9.65;
const COYOTE_TIME = 0.14;
const JUMP_BUFFER_TIME = 0.15;
const GROUND_ACCEL = 14.5;
const GROUND_DECEL = 18.5;
const AIR_ACCEL = 9.5;
const TURN_SPEED = 11.0;

// Swimming, diving, buoyancy & breath tuning
const SWIM_ENTER_DEPTH = 0.72;
const SWIM_EXIT_DEPTH = 0.52;
const WADE_ENTER_DEPTH = 0.14;
const WADE_EXIT_DEPTH = 0.08;
const FLOAT_DRAFT_DEPTH = 0.74; // capsule base floats ~0.74m below surface so Kiro's shoulders & head stay cleanly above water!
const SURFACE_SWIM_SPEED = 3.25;
const UNDERWATER_SWIM_SPEED = 3.7;
const SWIM_DIVE_SPEED = 3.15;
const SWIM_ASCEND_SPEED = 3.5;
const SWIM_ACCEL = 6.4;
const SWIM_DRAG = 4.8;
const SWIM_TURN_SPEED = 6.2;
const STANDARD_BREATH_SECONDS = 30.0;
const EXTENDED_BREATH_SECONDS = 60.0;
const MAX_MOONBREATH_SECONDS = 120.0;
const AIR_BUBBLE_COUNT = 18;

export class PlayerController {
  readonly root = new THREE.Group();
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();

  private readonly modelPivot = new THREE.Group();
  private readonly anim: AnimationController;
  private readonly physics: PhysicsWorld;
  private readonly audio: AudioManager;

  // Grounded blob contact shadow (works on all quality tiers including Low)
  private readonly contactShadow: THREE.Mesh;
  private readonly contactShadowMat: THREE.MeshBasicMaterial;
  private readonly contactShadowTex: THREE.CanvasTexture;

  private facingYaw = Math.PI;
  private smoothTurnRate = 0;
  private state: PlayerState = "idle";
  private grounded = true;
  private wasGrounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private queuedCrouchToggle = false;
  private queuedSlide = false;
  private airTime = 0;
  private landTimer = 0;
  private slideTimer = 0;
  private interactTimer = 0;
  private crouched = false;
  private celebrationLocked = false;
  private fallResetY = -12;
  private spawnPosition = new THREE.Vector3(0, 0.05, 1.5);
  private spawnFacingY = Math.PI;
  private respawnCallback: (() => void) | null = null;
  private breathDepletedCallback: (() => void) | null = null;
  private splashCallback: ((intensity: number) => void) | null = null;
  private nearbyClimbVolume: ClimbVolumeDefinition | null = null;

  // Authoritative achieved post-collision speed & foot grounding state
  private achievedHorizSpeed = 0;
  private requestedHorizSpeed = 0;
  private waterDepth = 0;
  private visualFootOffsetY = -CONTROLLER_SKIN_OFFSET;
  private readonly groundSample: GroundSample = {
    hit: false,
    groundY: 0,
    distance: 0,
    normal: new THREE.Vector3(0, 1, 0),
  };

  // Water volume, swimming, diving & breath / Moonbreath state
  private readonly waterQuery: WaterVolumeQueryResult = {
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
  private inSwimMode = false;
  private isWading = false;
  private headSubmerged = false;
  private wasHeadSubmerged = false;
  private waterEntryTimer = 0;
  private waterExitTimer = 0;
  private diveAnimTimer = 0;
  private surfacingTimer = 0;
  private autoSurfaceTimer = 0;
  private swimPitch = 0;
  private swimBobPhase = 0;
  private swimStrokeSfxTimer = 0;

  private breathAccessibility: BreathAccessibilityMode = "standard";
  private breathSeconds = STANDARD_BREATH_SECONDS;
  private moonbreathSeconds = 0;
  private breathDepletedTriggered = false;

  // Visual Moonbreath protective turquoise bubble + rising underwater air bubbles
  private readonly moonbreathBubble: THREE.Mesh;
  private readonly moonbreathMat: THREE.ShaderMaterial;
  private readonly airBubbles: THREE.Points;
  private readonly airBubblesMat: THREE.PointsMaterial;
  private readonly airBubblePos: Float32Array;
  private readonly airBubbleLife: Float32Array;
  private readonly airBubbleSpeed: Float32Array;
  private readonly airBubbleSeed: Float32Array;
  private readonly breathHudSnapshot: BreathHudSnapshot = {
    visible: false,
    breathRatio: 1,
    breathSeconds: STANDARD_BREATH_SECONDS,
    maxBreathSeconds: STANDARD_BREATH_SECONDS,
    unlimitedNormalBreath: false,
    moonbreathActive: false,
    moonbreathSeconds: 0,
    maxMoonbreathSeconds: MAX_MOONBREATH_SECONDS,
    headSubmerged: false,
    inSwimWater: false,
    warningLevel: "none",
  };

  // Reusable scratch vectors (zero per-frame allocations)
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly wishDir = new THREE.Vector3();
  private readonly slideDir = new THREE.Vector3();
  private readonly moveDelta = new THREE.Vector3();
  private readonly prevPos = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly shadowQuat = new THREE.Quaternion();
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  constructor(
    characterScene: THREE.Group,
    clips: THREE.AnimationClip[],
    physics: PhysicsWorld,
    audio: AudioManager,
  ) {
    this.physics = physics;
    this.audio = audio;

    this.root.name = "KiroPlayerRoot";
    this.modelPivot.name = "KiroModelPivot";
    characterScene.scale.setScalar(MODEL_SCALE);
    characterScene.position.set(0, 0, 0);
    this.modelPivot.add(characterScene);
    this.root.add(this.modelPivot);

    // Subtle grounded contact shadow (decoupled from root rotation/tilt)
    this.contactShadowTex = this.createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(1, 1);
    shadowGeo.rotateX(-Math.PI / 2);
    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: this.contactShadowTex,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.contactShadow = new THREE.Mesh(shadowGeo, this.contactShadowMat);
    this.contactShadow.name = "KiroContactShadow";
    this.contactShadow.renderOrder = 1;
    this.root.add(this.contactShadow);

    // Translucent magical Moonbreath protective turquoise aura sphere around Kiro
    const bubbleGeo = new THREE.IcosahedronGeometry(0.86, 2);
    this.moonbreathMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0.85 },
        uColorInner: { value: new THREE.Color("#2dd4d8") },
        uColorRim: { value: new THREE.Color("#9cf8ff") },
      },
      vertexShader: `
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        uniform float uTime;
        void main() {
          vec3 p = position * (1.0 + sin(uTime * 2.6 + position.y * 4.0) * 0.024);
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        uniform float uTime;
        uniform float uIntensity;
        uniform vec3 uColorInner;
        uniform vec3 uColorRim;
        void main() {
          float ndv = clamp(abs(dot(normalize(vNormalW), normalize(vViewDir))), 0.0, 1.0);
          float fresnel = pow(1.0 - ndv, 2.35);
          float shimmer = 0.86 + 0.14 * sin(uTime * 3.8 + vNormalW.y * 5.0);
          vec3 col = mix(uColorInner, uColorRim, fresnel);
          float alpha = (0.045 + fresnel * 0.44) * shimmer * uIntensity;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.moonbreathBubble = new THREE.Mesh(bubbleGeo, this.moonbreathMat);
    this.moonbreathBubble.name = "MoonbreathAuraBubble";
    this.moonbreathBubble.position.set(0, 0.86, 0);
    this.moonbreathBubble.visible = false;
    this.moonbreathBubble.renderOrder = 14;
    this.root.add(this.moonbreathBubble);

    // Pooled underwater exhaled air bubbles around Kiro's head
    this.airBubblePos = new Float32Array(AIR_BUBBLE_COUNT * 3);
    this.airBubbleLife = new Float32Array(AIR_BUBBLE_COUNT);
    this.airBubbleSpeed = new Float32Array(AIR_BUBBLE_COUNT);
    this.airBubbleSeed = new Float32Array(AIR_BUBBLE_COUNT);
    for (let i = 0; i < AIR_BUBBLE_COUNT; i++) {
      this.airBubbleLife[i] = i / AIR_BUBBLE_COUNT;
      this.airBubbleSpeed[i] = 0.55 + (i % 5) * 0.14;
      this.airBubbleSeed[i] = i * 1.73 + 0.4;
      this.airBubblePos[i * 3 + 1] = -999;
    }
    const airGeo = new THREE.BufferGeometry();
    airGeo.setAttribute("position", new THREE.BufferAttribute(this.airBubblePos, 3));
    this.airBubblesMat = new THREE.PointsMaterial({
      map: createSoftOrbTexture("rgba(230,255,255,0.95)", "rgba(130,232,245,0.52)", "rgba(70,190,220,0)"),
      color: "#c8f6ff",
      size: 0.14,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.airBubbles = new THREE.Points(airGeo, this.airBubblesMat);
    this.airBubbles.name = "KiroUnderwaterBubbles";
    this.airBubbles.frustumCulled = false;
    this.airBubbles.visible = false;
    this.airBubbles.renderOrder = 15;
    this.root.add(this.airBubbles);

    this.anim = new AnimationController(characterScene, clips);
  }

  private createContactShadowTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
      grad.addColorStop(0, "rgba(12, 26, 22, 0.72)");
      grad.addColorStop(0.55, "rgba(12, 26, 22, 0.34)");
      grad.addColorStop(1, "rgba(12, 26, 22, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  getCapsuleParams(): { radius: number; halfHeight: number } {
    return { radius: CAPSULE_RADIUS, halfHeight: CAPSULE_HALF_HEIGHT };
  }

  getValidatedClipCount(): number {
    return this.anim.getValidatedClipCount();
  }

  getMissingClips(): readonly string[] {
    return this.anim.getMissingClips();
  }

  getState(): PlayerState {
    return this.state;
  }

  getActiveClip(): KiroClipName {
    return this.anim.getActiveClip();
  }

  getLocomotionPlaybackRate(): number {
    return this.anim.getPlaybackRate();
  }

  getAchievedSpeed(): number {
    return this.achievedHorizSpeed;
  }

  getRequestedSpeed(): number {
    return this.requestedHorizSpeed;
  }

  getFootGroundOffset(): number {
    return this.visualFootOffsetY;
  }

  getFacingYaw(): number {
    return this.facingYaw;
  }

  isGrounded(): boolean {
    return this.grounded;
  }

  getCoyoteTimer(): number {
    return this.coyoteTimer;
  }

  getNearbyClimbVolume(): ClimbVolumeDefinition | null {
    return this.nearbyClimbVolume;
  }

  onRespawn(cb: () => void): void {
    this.respawnCallback = cb;
  }

  onBreathDepleted(cb: () => void): void {
    this.breathDepletedCallback = cb;
  }

  onWaterSplash(cb: (intensity: number) => void): void {
    this.splashCallback = cb;
  }

  setBreathAccessibility(mode: BreathAccessibilityMode): void {
    this.breathAccessibility = mode;
    const maxB = this.getMaxNormalBreath();
    if (mode === "unlimited") {
      this.breathSeconds = maxB;
    } else {
      this.breathSeconds = Math.min(this.breathSeconds, maxB);
    }
  }

  getMaxNormalBreath(): number {
    return this.breathAccessibility === "extended"
      ? EXTENDED_BREATH_SECONDS
      : STANDARD_BREATH_SECONDS;
  }

  activateMoonbreath(seconds = MAX_MOONBREATH_SECONDS): void {
    this.moonbreathSeconds = Math.max(0, Math.min(MAX_MOONBREATH_SECONDS, seconds));
    this.breathSeconds = this.getMaxNormalBreath();
    this.breathDepletedTriggered = false;
  }

  hasMoonbreathActive(): boolean {
    return this.moonbreathSeconds > 0.05;
  }

  getMoonbreathSeconds(): number {
    return this.moonbreathSeconds;
  }

  getBreathSeconds(): number {
    return this.breathSeconds;
  }

  isInSwimMode(): boolean {
    return this.inSwimMode;
  }

  isHeadSubmerged(): boolean {
    return this.headSubmerged;
  }

  isInWater(): boolean {
    return this.waterQuery.inWater;
  }

  getHeadHeightOffset(): number {
    return this.inSwimMode ? 0.92 : 1.22;
  }

  getBreathHudSnapshot(): BreathHudSnapshot {
    const maxB = this.getMaxNormalBreath();
    const ratio = maxB > 0 ? THREE.MathUtils.clamp(this.breathSeconds / maxB, 0, 1) : 1;
    const moonActive = this.moonbreathSeconds > 0.05;
    const warningLevel: BreathHudSnapshot["warningLevel"] =
      moonActive || this.breathAccessibility === "unlimited"
        ? "none"
        : ratio <= 0.22
          ? "critical"
          : ratio <= 0.44
            ? "low"
            : "none";

    this.breathHudSnapshot.visible =
      this.inSwimMode || this.headSubmerged || moonActive || ratio < 0.99;
    this.breathHudSnapshot.breathRatio = ratio;
    this.breathHudSnapshot.breathSeconds = this.breathSeconds;
    this.breathHudSnapshot.maxBreathSeconds = maxB;
    this.breathHudSnapshot.unlimitedNormalBreath = this.breathAccessibility === "unlimited";
    this.breathHudSnapshot.moonbreathActive = moonActive;
    this.breathHudSnapshot.moonbreathSeconds = this.moonbreathSeconds;
    this.breathHudSnapshot.maxMoonbreathSeconds = MAX_MOONBREATH_SECONDS;
    this.breathHudSnapshot.headSubmerged = this.headSubmerged;
    this.breathHudSnapshot.inSwimWater = this.inSwimMode;
    this.breathHudSnapshot.warningLevel = warningLevel;
    return this.breathHudSnapshot;
  }

  /** Feeds current frame's WaterVolumeSystem sample before physics step. */
  setWaterVolumeSample(sample: WaterVolumeQueryResult): void {
    this.waterQuery.inWater = sample.inWater;
    this.waterQuery.volumeId = sample.volumeId;
    this.waterQuery.surfaceY = sample.surfaceY;
    this.waterQuery.bedY = sample.bedY;
    this.waterQuery.columnDepth = sample.columnDepth;
    this.waterQuery.waterDepthAtFeet = sample.waterDepthAtFeet;
    this.waterQuery.headSubmerged = sample.headSubmerged;
    this.waterQuery.swimmable = sample.swimmable;
    this.waterQuery.shoreDirX = sample.shoreDirX;
    this.waterQuery.shoreDirZ = sample.shoreDirZ;
    this.waterDepth = sample.waterDepthAtFeet;
  }

  restoreFullBreathAndClearWaterState(): void {
    this.breathSeconds = this.getMaxNormalBreath();
    this.breathDepletedTriggered = false;
    this.inSwimMode = false;
    this.isWading = false;
    this.headSubmerged = false;
    this.wasHeadSubmerged = false;
    this.diveAnimTimer = 0;
    this.waterEntryTimer = 0;
    this.waterExitTimer = 0;
    this.surfacingTimer = 0;
    this.swimPitch = 0;
  }

  configureSpawn(
    spawnPos: [number, number, number],
    facingY: number,
    fallResetY: number,
    createCapsule: boolean,
  ): void {
    this.spawnPosition.set(spawnPos[0], spawnPos[1], spawnPos[2]);
    this.spawnFacingY = facingY;
    this.fallResetY = fallResetY;
    this.celebrationLocked = false;
    this.crouched = false;
    this.slideTimer = 0;
    this.landTimer = 0;
    this.interactTimer = 0;
    this.coyoteTimer = COYOTE_TIME;
    this.jumpBufferTimer = 0;
    this.queuedCrouchToggle = false;
    this.queuedSlide = false;
    this.airTime = 0;
    this.achievedHorizSpeed = 0;
    this.requestedHorizSpeed = 0;
    this.smoothTurnRate = 0;
    this.restoreFullBreathAndClearWaterState();
    this.moonbreathSeconds = 0;
    this.visualFootOffsetY = -CONTROLLER_SKIN_OFFSET;
    this.velocity.set(0, 0, 0);
    this.position.copy(this.spawnPosition);
    this.facingYaw = facingY;

    if (createCapsule) {
      this.physics.createPlayerCapsule(this.position, CAPSULE_RADIUS, CAPSULE_HALF_HEIGHT);
    } else {
      this.physics.teleportPlayer(this.position, CAPSULE_RADIUS, CAPSULE_HALF_HEIGHT);
    }
    this.syncVisual(1 / 60);
    this.state = "idle";
    this.anim.play("Idle", { fadeDuration: 0.05, forceRestart: true });
  }

  setWaterImmersion(depth: number): void {
    this.waterDepth = Math.max(0, depth);
  }

  setCheckpoint(pos: THREE.Vector3, facingY?: number): void {
    this.spawnPosition.copy(pos);
    if (facingY !== undefined) this.spawnFacingY = facingY;
  }

  respawn(): void {
    this.velocity.set(0, 0, 0);
    this.position.copy(this.spawnPosition);
    this.facingYaw = this.spawnFacingY;
    this.crouched = false;
    this.slideTimer = 0;
    this.landTimer = 0;
    this.airTime = 0;
    this.achievedHorizSpeed = 0;
    this.requestedHorizSpeed = 0;
    this.smoothTurnRate = 0;
    this.coyoteTimer = COYOTE_TIME;
    this.jumpBufferTimer = 0;
    this.queuedCrouchToggle = false;
    this.queuedSlide = false;
    this.restoreFullBreathAndClearWaterState();
    this.physics.teleportPlayer(this.position, CAPSULE_RADIUS, CAPSULE_HALF_HEIGHT);
    this.syncVisual(1 / 60);
    this.state = "idle";
    this.anim.play("Idle", { fadeDuration: 0.1, forceRestart: true });
    this.audio.playRespawn();
    this.respawnCallback?.();
  }

  triggerInteractAnimation(): void {
    if (this.celebrationLocked) return;
    this.interactTimer = 0.52;
    this.state = "interact";
    this.anim.play("Interact", {
      loop: THREE.LoopOnce,
      fadeDuration: 0.12,
      timeScale: 2.0,
      forceRestart: true,
    });
  }

  /** Brief non-locking warm relief reaction when Lumi emerges from the lantern (uses verified Victory clip). */
  triggerReliefEmote(): void {
    if (this.celebrationLocked) return;
    this.interactTimer = 1.65;
    this.state = "interact";
    this.anim.play("Victory", {
      loop: THREE.LoopOnce,
      fadeDuration: 0.22,
      timeScale: 0.92,
      forceRestart: true,
    });
  }

  triggerVictory(): void {
    this.celebrationLocked = true;
    this.velocity.set(0, 0, 0);
    this.achievedHorizSpeed = 0;
    this.requestedHorizSpeed = 0;
    this.state = "victory";
    this.anim.play("Victory", {
      loop: THREE.LoopRepeat,
      fadeDuration: 0.2,
      forceRestart: true,
    });
  }

  /** Returns reusable world-space camera focus point at Kiro's chest/shoulder height. */
  getCameraFocusTarget(): THREE.Vector3 {
    const heightOffset = this.inSwimMode
      ? 0.86
      : this.crouched || this.slideTimer > 0
        ? 0.78
        : 1.08;
    this.lookTarget.set(this.position.x, this.position.y + heightOffset, this.position.z);
    return this.lookTarget;
  }

  /**
   * Latches single-frame edge triggers once per render frame so high-refresh displays (0 physics
   * substeps on a frame) never drop inputs and 30 FPS devices (2+ substeps) never double-toggle.
   */
  queueEdgeInputs(input: InputSnapshot): void {
    if (this.celebrationLocked) return;
    if (input.jumpPressed) {
      this.jumpBufferTimer = JUMP_BUFFER_TIME;
    }
    if (input.crouchTogglePressed) {
      this.queuedCrouchToggle = true;
    }
    if (input.slidePressed) {
      this.queuedSlide = true;
    }
  }

  fixedUpdate(
    fixedDt: number,
    input: InputSnapshot,
    cameraYaw: number,
    climbVolumes: ClimbVolumeDefinition[],
    cameraPitch = 0.24,
  ): void {
    if (this.celebrationLocked) {
      return;
    }

    // Track climbable cliff foundation proximity (non-intrusive for Level 1).
    this.nearbyClimbVolume = null;
    for (let i = 0; i < climbVolumes.length; i++) {
      const vol = climbVolumes[i];
      if (
        Math.abs(this.position.x - vol.position[0]) <= vol.halfExtents[0] + 0.55 &&
        Math.abs(this.position.y - vol.position[1]) <= vol.halfExtents[1] + 0.6 &&
        Math.abs(this.position.z - vol.position[2]) <= vol.halfExtents[2] + 0.55
      ) {
        this.nearbyClimbVolume = vol;
        break;
      }
    }

    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - fixedDt);
    }

    if (this.grounded) {
      this.coyoteTimer = COYOTE_TIME;
    } else if (this.coyoteTimer > 0) {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - fixedDt);
    }

    if (this.landTimer > 0) this.landTimer = Math.max(0, this.landTimer - fixedDt);
    if (this.interactTimer > 0) this.interactTimer = Math.max(0, this.interactTimer - fixedDt);
    if (this.waterEntryTimer > 0) this.waterEntryTimer = Math.max(0, this.waterEntryTimer - fixedDt);
    if (this.waterExitTimer > 0) this.waterExitTimer = Math.max(0, this.waterExitTimer - fixedDt);
    if (this.diveAnimTimer > 0) this.diveAnimTimer = Math.max(0, this.diveAnimTimer - fixedDt);
    if (this.surfacingTimer > 0) this.surfacingTimer = Math.max(0, this.surfacingTimer - fixedDt);
    if (this.autoSurfaceTimer > 0) this.autoSurfaceTimer = Math.max(0, this.autoSurfaceTimer - fixedDt);

    // Update water wading & swim hysteresis based on live water volume depth
    const liveFeetDepth = this.waterQuery.inWater
      ? Math.max(0, this.waterQuery.surfaceY - this.position.y)
      : 0;
    this.waterDepth = liveFeetDepth;

    if (!this.isWading && liveFeetDepth >= WADE_ENTER_DEPTH) {
      this.isWading = true;
    } else if (this.isWading && liveFeetDepth <= WADE_EXIT_DEPTH) {
      this.isWading = false;
    }

    if (!this.inSwimMode && this.waterQuery.swimmable && liveFeetDepth >= SWIM_ENTER_DEPTH) {
      this.inSwimMode = true;
      this.crouched = false;
      this.slideTimer = 0;
      this.landTimer = 0;
      this.airTime = 0;
      this.grounded = false;
      this.interactTimer = 0;
      // Trigger intentional RunToDive when sprinting or jumping off a shoreline into swimmable pond water!
      const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      if (
        (this.waterQuery.columnDepth >= 0.76 && horizSpeed >= 2.55) ||
        (!this.wasGrounded && this.waterQuery.columnDepth >= 0.82 && horizSpeed >= 1.25)
      ) {
        this.diveAnimTimer = 0.86;
        this.waterEntryTimer = 0;
        this.velocity.y = Math.min(this.velocity.y, -1.85);
        this.splashCallback?.(1.0);
      } else {
        this.waterEntryTimer = 0.24;
        this.autoSurfaceTimer = input.diveHeld ? 0 : 1.15;
        this.velocity.y *= 0.25;
        this.splashCallback?.(0.55);
      }
    } else if (
      this.inSwimMode &&
      (!this.waterQuery.swimmable || liveFeetDepth <= SWIM_EXIT_DEPTH)
    ) {
      this.inSwimMode = false;
      this.diveAnimTimer = 0;
      this.surfacingTimer = 0;
      this.autoSurfaceTimer = 0;
      this.waterExitTimer = 0.22;
      this.splashCallback?.(0.4);
    }

    // Track head submersion independently of camera position for authoritative breath simulation
    this.wasHeadSubmerged = this.headSubmerged;
    this.headSubmerged =
      this.waterQuery.inWater &&
      this.position.y + this.getHeadHeightOffset() < this.waterQuery.surfaceY - 0.04;
    if (this.wasHeadSubmerged && !this.headSubmerged && this.inSwimMode) {
      this.surfacingTimer = 0.28;
      this.splashCallback?.(0.45);
    }

    // Breath & Moonbreath updates (drains ONLY while Kiro's head is submerged!)
    const maxNormalBreath = this.getMaxNormalBreath();
    if (this.headSubmerged) {
      if (this.moonbreathSeconds > 0) {
        this.moonbreathSeconds = Math.max(0, this.moonbreathSeconds - fixedDt);
        this.breathSeconds = Math.min(maxNormalBreath, this.breathSeconds + fixedDt * 8.0);
      } else if (this.breathAccessibility !== "unlimited") {
        this.breathSeconds = Math.max(0, this.breathSeconds - fixedDt);
        if (this.breathSeconds <= 0 && !this.breathDepletedTriggered) {
          this.breathDepletedTriggered = true;
          this.breathDepletedCallback?.();
          return;
        }
      }
    } else {
      this.breathSeconds = Math.min(maxNormalBreath, this.breathSeconds + fixedDt * 12.0);
      if (this.breathSeconds > 1.0) {
        this.breathDepletedTriggered = false;
      }
    }

    // Branch cleanly into Swimming/Diving physics when Kiro is inside swimmable water!
    if (this.inSwimMode) {
      this.fixedUpdateSwimming(fixedDt, input, cameraYaw, cameraPitch, liveFeetDepth);
      return;
    }

    // Crouch / Slide foundation (smart slide when sprinting)
    if (this.queuedCrouchToggle) {
      this.queuedCrouchToggle = false;
      if (this.grounded && this.slideTimer <= 0) {
        if (this.achievedHorizSpeed > 3.1 && input.run) {
          this.slideTimer = 0.5;
          this.crouched = false;
          this.slideDir.set(this.velocity.x, 0, this.velocity.z).normalize();
        } else {
          this.crouched = !this.crouched;
        }
      }
    }
    if (this.queuedSlide) {
      this.queuedSlide = false;
      if (this.grounded && this.slideTimer <= 0) {
        if (this.achievedHorizSpeed > 2.4) {
          this.slideTimer = 0.5;
          this.crouched = false;
          this.slideDir.set(this.velocity.x, 0, this.velocity.z).normalize();
        } else {
          this.crouched = !this.crouched;
        }
      }
    }

    // Camera-relative horizontal wish direction
    this.forwardVec.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
    this.rightVec.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
    this.wishDir
      .set(0, 0, 0)
      .addScaledVector(this.rightVec, input.moveX)
      .addScaledVector(this.forwardVec, input.moveY);

    const inputMag = Math.min(1, this.wishDir.length());
    if (inputMag > 0.001) {
      this.wishDir.multiplyScalar(1 / this.wishDir.length());
    }

    if (this.slideTimer > 0) {
      this.slideTimer = Math.max(0, this.slideTimer - fixedDt);
      const slideFactor = 0.45 + 0.55 * (this.slideTimer / 0.5);
      this.velocity.x = this.slideDir.x * SLIDE_SPEED * slideFactor;
      this.velocity.z = this.slideDir.z * SLIDE_SPEED * slideFactor;
      this.requestedHorizSpeed = SLIDE_SPEED * slideFactor;
    } else {
      if (input.run && inputMag > 0.1) {
        this.crouched = false;
      }
      const baseSpeed = this.crouched
        ? CROUCH_SPEED
        : input.run
          ? RUN_SPEED
          : WALK_SPEED;
      // Gentle physical water wading resistance (keeps jumping effortless onto stepping stones)
      const waterDrag = this.waterDepth > 0.04 ? 1 - Math.min(0.24, this.waterDepth * 0.45) : 1.0;
      const targetSpeed = baseSpeed * waterDrag;
      const targetVx = this.wishDir.x * targetSpeed * inputMag;
      const targetVz = this.wishDir.z * targetSpeed * inputMag;
      this.requestedHorizSpeed = targetSpeed * inputMag;

      const accelerating = inputMag > 0.05;
      const rate = this.grounded ? (accelerating ? GROUND_ACCEL : GROUND_DECEL) : AIR_ACCEL;
      const blend = 1 - Math.exp(-rate * fixedDt);
      this.velocity.x += (targetVx - this.velocity.x) * blend;
      this.velocity.z += (targetVz - this.velocity.z) * blend;
      if (!accelerating && Math.hypot(this.velocity.x, this.velocity.z) < 0.04) {
        this.velocity.x = 0;
        this.velocity.z = 0;
      }
    }

    // Jump execution (with coyote time + jump buffer)
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.crouched = false;
      this.velocity.y = JUMP_VELOCITY;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.slideTimer = 0;
      this.landTimer = 0;
      this.airTime = 0;
      this.audio.playJump();
    }

    // Variable jump height for gentle kid-friendly short hops
    if (!input.jumpHeld && this.velocity.y > 4.2) {
      this.velocity.y += GRAVITY * 1.15 * fixedDt;
    }

    // Gravity
    if (this.grounded && this.velocity.y <= 0) {
      this.velocity.y = -1.8; // Keeps capsule softly seated on ramps & curved bridges
    } else {
      this.velocity.y = Math.max(MAX_FALL_SPEED, this.velocity.y + GRAVITY * fixedDt);
    }

    // Measure authoritative position BEFORE and AFTER Rapier collision resolution!
    this.prevPos.copy(this.position);
    this.moveDelta.set(
      this.velocity.x * fixedDt,
      this.velocity.y * fixedDt,
      this.velocity.z * fixedDt,
    );
    this.wasGrounded = this.grounded;
    this.grounded = this.physics.moveCharacter(
      this.moveDelta,
      CAPSULE_RADIUS,
      CAPSULE_HALF_HEIGHT,
      this.position,
    );

    // Compute ACTUAL achieved world-space horizontal velocity after collision resolution!
    const actualDx = this.position.x - this.prevPos.x;
    const actualDz = this.position.z - this.prevPos.z;
    let instantAchievedSpeed = Math.hypot(actualDx, actualDz) / fixedDt;

    // Prevent walk-in-place skating ONLY once velocity has accelerated (>0.85 m/s) yet collision blocks progress
    const desiredVelMag = Math.hypot(this.velocity.x, this.velocity.z);
    const intendedProgress =
      inputMag > 0.1
        ? (actualDx * this.wishDir.x + actualDz * this.wishDir.z) / fixedDt
        : instantAchievedSpeed;
    const isWallBlocked =
      this.grounded &&
      desiredVelMag > 0.85 &&
      instantAchievedSpeed < desiredVelMag * 0.35 &&
      intendedProgress < 0.3;
    if (isWallBlocked) {
      instantAchievedSpeed = 0;
    }

    // Fast drop when blocked against a wall; smooth rise during natural acceleration
    const speedSmoothRate = instantAchievedSpeed < this.achievedHorizSpeed ? 24.0 : 14.0;
    this.achievedHorizSpeed +=
      (instantAchievedSpeed - this.achievedHorizSpeed) * (1 - Math.exp(-speedSmoothRate * fixedDt));
    if (instantAchievedSpeed < 0.05 && this.achievedHorizSpeed < 0.14) {
      this.achievedHorizSpeed = 0;
    }

    // Damp horizontal velocity component when pushed flat against an obstacle so there's zero energy buildup
    if (isWallBlocked) {
      this.velocity.x = 0;
      this.velocity.z = 0;
    }

    // Natural character rotation toward actual travel (or intended wish direction when turning in place)
    const dirX = instantAchievedSpeed > 0.3 ? actualDx : inputMag > 0.1 ? this.wishDir.x : 0;
    const dirZ = instantAchievedSpeed > 0.3 ? actualDz : inputMag > 0.1 ? this.wishDir.z : 0;
    if (dirX * dirX + dirZ * dirZ > 1e-5) {
      const targetYaw = Math.atan2(dirX, dirZ);
      let deltaAngle = targetYaw - this.facingYaw;
      while (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
      while (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
      const turnStep = deltaAngle * Math.min(1, TURN_SPEED * fixedDt);
      this.facingYaw += turnStep;
      const instantTurnRate = turnStep / fixedDt;
      this.smoothTurnRate += (instantTurnRate - this.smoothTurnRate) * (1 - Math.exp(-10 * fixedDt));
    } else {
      this.smoothTurnRate += (0 - this.smoothTurnRate) * (1 - Math.exp(-10 * fixedDt));
    }

    // Landing detection
    if (this.grounded) {
      if (!this.wasGrounded) {
        if (this.airTime > 0.16) {
          this.landTimer = 0.2;
          this.audio.playLand(Math.min(1, this.airTime / 0.65));
        }
        this.airTime = 0;
      }
      if (this.velocity.y < 0) {
        this.velocity.y = -1.8;
      }
    } else {
      this.airTime += fixedDt;
    }

    // Synchronized footstep SFX tied to actual achieved movement (silent when blocked against walls!)
    if (this.grounded && this.achievedHorizSpeed > 0.45 && this.slideTimer <= 0) {
      this.audio.playFootstep(this.achievedHorizSpeed > WALK_SPEED + 0.7);
    }

    // Fall-out-of-world respawn
    if (this.position.y < this.fallResetY) {
      this.respawn();
      return;
    }

    this.updateAnimationState(fixedDt);
  }

  private fixedUpdateSwimming(
    fixedDt: number,
    input: InputSnapshot,
    cameraYaw: number,
    cameraPitch: number,
    feetDepth: number,
  ): void {
    this.swimBobPhase += fixedDt * 2.4;

    // Camera-relative horizontal swim direction (WASD / virtual joystick)
    this.forwardVec.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
    this.rightVec.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
    this.wishDir
      .set(0, 0, 0)
      .addScaledVector(this.rightVec, input.moveX)
      .addScaledVector(this.forwardVec, input.moveY);

    const inputMag = Math.min(1, this.wishDir.length());
    if (inputMag > 0.001) {
      this.wishDir.multiplyScalar(1 / this.wishDir.length());
    }

    // Mouse-directed / camera-relative 3D swimming:
    // CameraController pitch convention:
    //   cameraPitch < -0.06 -> camera below Kiro -> LOOKING UPWARD   -> +W ascends smoothly
    //   cameraPitch > +0.26 -> camera above Kiro -> LOOKING DOWNWARD -> +W descends smoothly
    //   -0.06 .. +0.26      -> neutral level third-person look       -> +W swims horizontally
    // CRITICAL: multiplied by input.moveY so changing camera look direction ALONE NEVER moves Kiro!
    let lookPitchFactor = 0;
    if (cameraPitch < -0.06) {
      lookPitchFactor = THREE.MathUtils.smoothstep(-cameraPitch, 0.06, 0.78);
    } else if (cameraPitch > 0.26) {
      lookPitchFactor = -THREE.MathUtils.smoothstep(cameraPitch, 0.26, 0.92);
    }
    const moveForwardActive = Math.abs(input.moveY) > 0.05;
    const cameraDriveVertical = moveForwardActive ? lookPitchFactor * input.moveY : 0;

    const isDeep = feetDepth > FLOAT_DRAFT_DEPTH + 0.34;
    const baseSwimSpeed = isDeep ? UNDERWATER_SWIM_SPEED : SURFACE_SWIM_SPEED;
    const sprintBoost = input.run ? 1.18 : 1.0;
    const targetSpeed =
      this.diveAnimTimer > 0.25
        ? Math.max(baseSwimSpeed * sprintBoost, 4.2)
        : baseSwimSpeed * sprintBoost;

    // Preserve natural 3D swim speed: steeply climbing/diving redirects part of forward speed vertically
    const horizScale = Math.sqrt(Math.max(0.28, 1 - cameraDriveVertical * cameraDriveVertical * 0.62));
    const targetVx = this.wishDir.x * targetSpeed * inputMag * horizScale;
    const targetVz = this.wishDir.z * targetSpeed * inputMag * horizScale;
    this.requestedHorizSpeed = targetSpeed * inputMag * horizScale;

    const rate = inputMag > 0.05 ? SWIM_ACCEL : SWIM_DRAG;
    const blend = 1 - Math.exp(-rate * fixedDt);
    this.velocity.x += (targetVx - this.velocity.x) * blend;
    this.velocity.z += (targetVz - this.velocity.z) * blend;

    // Vertical swim control: combines Mouse-Directed 3D Swimming (Look Up/Down + W) with
    // explicit Dive/Ascend overrides (ArrowDown/ArrowUp, mobile DIVE/ASCEND, Space underwater)
    const floatTargetY = this.waterQuery.surfaceY - FLOAT_DRAFT_DEPTH;
    const wantsKeyDive = input.diveHeld;
    const wantsKeyAscend = input.ascendHeld || (isDeep && input.jumpHeld);
    const wantsMouseDive = cameraDriveVertical < -0.06;
    const wantsMouseAscend = cameraDriveVertical > 0.06;
    const wantsDive = wantsKeyDive || wantsMouseDive;
    const wantsAscend = wantsKeyAscend || wantsMouseAscend;
    if (wantsDive) {
      this.autoSurfaceTimer = 0;
    }

    let targetVy = 0;
    if (this.diveAnimTimer > 0.35) {
      // Smooth forward-downward plunge during RunToDive
      targetVy = -2.15;
    } else if (wantsKeyDive) {
      targetVy = -SWIM_DIVE_SPEED;
    } else if (wantsKeyAscend) {
      if (this.position.y < floatTargetY - 0.04) {
        targetVy = SWIM_ASCEND_SPEED;
      } else {
        targetVy = (floatTargetY - this.position.y) * 5.0;
      }
    } else if (wantsMouseDive) {
      // Looking downward + W smoothly dives underwater (even from the water surface!)
      targetVy = cameraDriveVertical * SWIM_DIVE_SPEED * sprintBoost;
    } else if (wantsMouseAscend) {
      // Looking upward + W smoothly ascends toward the surface / sanctuary opening!
      if (this.position.y < floatTargetY - 0.04) {
        targetVy = cameraDriveVertical * SWIM_ASCEND_SPEED * sprintBoost;
      } else {
        targetVy = (floatTargetY - this.position.y) * 5.0;
      }
    } else if (this.position.y > floatTargetY - 0.28 || this.autoSurfaceTimer > 0) {
      // Gentle surface buoyancy keeping Kiro naturally bobbing right at the surface (and rising up after jumping in!)
      const bobOffset = Math.sin(this.swimBobPhase) * 0.045;
      targetVy = THREE.MathUtils.clamp((floatTargetY + bobOffset - this.position.y) * 5.2, -2.4, 3.0);
    } else {
      // Calm neutral underwater hover when no movement key is pressed (looking around alone causes zero drift!)
      targetVy = 0.0;
    }

    // Allow a gentle shore hop if Kiro presses Jump right near a shallow bank edge
    if (
      input.jumpPressed &&
      !wantsDive &&
      this.position.y >= floatTargetY - 0.22 &&
      this.waterQuery.columnDepth < 1.32
    ) {
      this.velocity.y = 5.4;
    } else {
      const vBlend = 1 - Math.exp(-7.8 * fixedDt);
      this.velocity.y += (targetVy - this.velocity.y) * vBlend;
    }

    // Clamp top height strictly at surface buoyancy cap (never pop into mid-air while swimming!)
    const maxSwimY = floatTargetY + 0.14;
    if (
      this.position.y + this.velocity.y * fixedDt > maxSwimY &&
      this.velocity.y > 0 &&
      this.waterQuery.columnDepth >= 1.25
    ) {
      this.velocity.y = Math.max(0, (maxSwimY - this.position.y) / fixedDt);
    }

    // Authoritative Rapier collision move so Kiro NEVER swims through underwater terrain, cave walls, floor, or ceiling!
    this.prevPos.copy(this.position);
    this.moveDelta.set(
      this.velocity.x * fixedDt,
      this.velocity.y * fixedDt,
      this.velocity.z * fixedDt,
    );
    this.wasGrounded = this.grounded;
    this.grounded = this.physics.moveCharacter(
      this.moveDelta,
      CAPSULE_RADIUS,
      CAPSULE_HALF_HEIGHT,
      this.position,
    );

    // Measure actual post-collision 3D velocity
    const actualDx = this.position.x - this.prevPos.x;
    const actualDz = this.position.z - this.prevPos.z;
    const actualDy = this.position.y - this.prevPos.y;
    const instSpeed = Math.hypot(actualDx, actualDz) / fixedDt;
    this.achievedHorizSpeed += (instSpeed - this.achievedHorizSpeed) * (1 - Math.exp(-10 * fixedDt));

    // Smooth yaw turn toward swim direction (never spins when only orbiting camera!)
    if (inputMag > 0.08) {
      const targetYaw = Math.atan2(this.wishDir.x, this.wishDir.z);
      let deltaAngle = targetYaw - this.facingYaw;
      while (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
      while (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
      const turnStep = deltaAngle * Math.min(1, SWIM_TURN_SPEED * fixedDt);
      this.facingYaw += turnStep;
      const instTurn = turnStep / fixedDt;
      this.smoothTurnRate += (instTurn - this.smoothTurnRate) * (1 - Math.exp(-8 * fixedDt));
    } else {
      this.smoothTurnRate += (0 - this.smoothTurnRate) * (1 - Math.exp(-8 * fixedDt));
    }

    // Procedural body pitch tilting naturally downward when diving (+X) & upward when ascending (-X)
    const verticalRate = actualDy / fixedDt;
    let targetPitch = 0;
    if (this.diveAnimTimer > 0) {
      targetPitch = 0.28;
    } else if (wantsDive && verticalRate < -0.22) {
      targetPitch = THREE.MathUtils.clamp(-verticalRate * 0.22, 0.14, 0.56);
    } else if (wantsAscend && verticalRate > 0.22) {
      targetPitch = THREE.MathUtils.clamp(-verticalRate * 0.2, -0.52, -0.14);
    } else if (isDeep && this.achievedHorizSpeed > 0.35) {
      targetPitch = 0.06;
    }
    this.swimPitch += (targetPitch - this.swimPitch) * (1 - Math.exp(-7.5 * fixedDt));

    // Gentle periodic swim stroke audio
    if (this.achievedHorizSpeed > 0.65 || Math.abs(verticalRate) > 0.55) {
      this.swimStrokeSfxTimer -= fixedDt;
      if (this.swimStrokeSfxTimer <= 0) {
        this.swimStrokeSfxTimer = 0.68;
        this.splashCallback?.(this.headSubmerged ? 0.22 : 0.36);
      }
    }

    this.updateSwimmingAnimationState(inputMag, wantsDive, wantsAscend, isDeep);
  }

  private updateSwimmingAnimationState(
    inputMag: number,
    wantsDive: boolean,
    wantsAscend: boolean,
    isDeep: boolean,
  ): void {
    if (this.celebrationLocked) return;

    if (this.interactTimer > 0) {
      this.state = "interact";
      return;
    }

    if (this.diveAnimTimer > 0) {
      this.state = "diving";
      this.anim.play("RunToDive", {
        loop: THREE.LoopOnce,
        fadeDuration: 0.12,
        timeScale: 1.25,
      });
      return;
    }

    const moving = inputMag > 0.12 || this.achievedHorizSpeed > 0.45;

    if (wantsDive) {
      this.state = "diving";
      this.anim.play("Swimming", {
        loop: THREE.LoopRepeat,
        fadeDuration: 0.22,
        timeScale: 1.15,
      });
      return;
    }

    if (wantsAscend && isDeep) {
      this.state = "ascending";
      this.anim.play("Swimming", {
        loop: THREE.LoopRepeat,
        fadeDuration: 0.22,
        timeScale: 1.18,
      });
      return;
    }

    if (this.surfacingTimer > 0) {
      this.state = "surfacing";
      this.anim.play(moving ? "Swimming" : "TreadingWater", {
        loop: THREE.LoopRepeat,
        fadeDuration: 0.2,
        timeScale: 1.0,
      });
      return;
    }

    if (this.waterEntryTimer > 0) {
      this.state = "waterEntry";
      this.anim.play(moving ? "Swimming" : "TreadingWater", {
        loop: THREE.LoopRepeat,
        fadeDuration: 0.2,
        timeScale: 1.0,
      });
      return;
    }

    if (isDeep || this.headSubmerged) {
      this.state = "underwaterSwim";
      this.anim.play(moving ? "Swimming" : "TreadingWater", {
        loop: THREE.LoopRepeat,
        fadeDuration: 0.25,
        timeScale: moving ? 0.85 + Math.min(0.45, this.achievedHorizSpeed * 0.14) : 0.9,
      });
      return;
    }

    if (moving) {
      this.state = "surfaceSwim";
      this.anim.play("Swimming", {
        loop: THREE.LoopRepeat,
        fadeDuration: 0.24,
        timeScale: 0.85 + Math.min(0.5, this.achievedHorizSpeed * 0.15),
      });
    } else {
      this.state = "floating";
      this.anim.play("TreadingWater", {
        loop: THREE.LoopRepeat,
        fadeDuration: 0.28,
        timeScale: 1.0,
      });
    }
  }

  private updateAnimationState(dt: number): void {
    if (this.celebrationLocked) return;

    if (this.interactTimer > 0 && this.grounded && this.achievedHorizSpeed < 0.75) {
      return;
    }

    if (!this.grounded) {
      if (this.velocity.y > 1.35) {
        this.state = "jump";
        this.anim.play("Jump", {
          loop: THREE.LoopOnce,
          fadeDuration: 0.08,
          timeScale: 1.55,
          startTime: 0.2,
        });
      } else {
        this.state = "fall";
        this.anim.play("Fall", {
          loop: THREE.LoopRepeat,
          fadeDuration: 0.15,
          timeScale: 1.15,
        });
      }
      return;
    }

    if (this.slideTimer > 0) {
      this.state = "slide";
      this.anim.play("Slide", {
        loop: THREE.LoopOnce,
        fadeDuration: 0.1,
        timeScale: 1.45,
      });
      return;
    }

    if (this.landTimer > 0 && this.achievedHorizSpeed < 1.2) {
      this.state = "land";
      this.anim.play("Land", {
        loop: THREE.LoopOnce,
        fadeDuration: 0.07,
        timeScale: 1.75,
      });
      return;
    }

    // Calibrated phase-locked locomotion blend space!
    this.anim.updateLocomotionBlend(dt, this.achievedHorizSpeed, this.crouched, LOCOMOTION_CAL);

    const clip = this.anim.getActiveClip();
    if (this.waterExitTimer > 0 && this.achievedHorizSpeed > 0.2) {
      this.state = "waterExit";
    } else if (this.isWading && !this.crouched && this.achievedHorizSpeed > 0.22) {
      this.state = "wading";
    } else if (clip === "CrouchIdle") this.state = "crouchIdle";
    else if (clip === "CrouchWalk") this.state = "crouchWalk";
    else if (clip === "Run") this.state = "run";
    else if (clip === "Walk") this.state = "walk";
    else this.state = "idle";
  }

  visualUpdate(dt: number): void {
    this.anim.update(dt);
    this.syncVisual(dt);
  }

  private syncVisual(dt: number): void {
    // Sample ground surface under Kiro for flush sneaker contact & dynamic contact shadow
    const sample = this.physics.sampleGround(
      this.position.x,
      this.position.y,
      this.position.z,
      6.0,
      this.groundSample,
    );

    const targetOffsetY = this.inSwimMode
      ? 0.08
      : this.grounded && sample.hit && sample.distance < 0.22
        ? THREE.MathUtils.clamp(sample.groundY - this.position.y - 0.004, -0.09, 0.04)
        : -CONTROLLER_SKIN_OFFSET;
    const footAlpha = 1 - Math.exp(-24 * dt);
    this.visualFootOffsetY += (targetOffsetY - this.visualFootOffsetY) * footAlpha;

    this.root.position.set(this.position.x, this.position.y, this.position.z);
    this.modelPivot.position.y = this.visualFootOffsetY;
    this.modelPivot.rotation.order = "YXZ";
    this.modelPivot.rotation.y = this.facingYaw;

    // Smooth underwater dive/ascend pitch (returns cleanly to 0 on land!)
    if (!this.inSwimMode) {
      this.swimPitch += (0 - this.swimPitch) * (1 - Math.exp(-12 * dt));
    }
    this.modelPivot.rotation.x = this.swimPitch;

    // Subtle natural lean into sharp running turns (and graceful bank while swimming)
    const leanFactor = THREE.MathUtils.clamp(this.achievedHorizSpeed / RUN_SPEED, 0, 1);
    const targetBank = THREE.MathUtils.clamp(-this.smoothTurnRate * 0.024 * leanFactor, -0.14, 0.14);
    this.modelPivot.rotation.z += (targetBank - this.modelPivot.rotation.z) * (1 - Math.exp(-12 * dt));

    // Moonbreath protective turquoise bubble animation (subtle airy aura on dry land, richer underwater!)
    if (this.moonbreathSeconds > 0.05) {
      this.moonbreathBubble.visible = true;
      this.moonbreathMat.uniforms.uTime.value += dt;
      const lowFade = this.moonbreathSeconds < 12 ? 0.55 + Math.sin(this.moonbreathMat.uniforms.uTime.value * 7.0) * 0.25 : 1.0;
      const envStrength = this.headSubmerged ? 0.92 : this.inSwimMode ? 0.62 : 0.34;
      this.moonbreathMat.uniforms.uIntensity.value = envStrength * lowFade;
      this.moonbreathBubble.position.y = this.inSwimMode ? 0.72 : 0.88;
    } else {
      this.moonbreathBubble.visible = false;
    }

    // Rising underwater exhaled air bubbles around Kiro's head
    if (this.headSubmerged && this.waterQuery.inWater) {
      this.airBubbles.visible = true;
      const posAttr = this.airBubbles.geometry.getAttribute("position") as THREE.BufferAttribute;
      const headLocalY = this.getHeadHeightOffset();
      const maxLocalY = Math.max(0.4, this.waterQuery.surfaceY - this.position.y - 0.05);
      for (let i = 0; i < AIR_BUBBLE_COUNT; i++) {
        this.airBubbleLife[i] += dt * (0.48 + (i % 4) * 0.1);
        if (this.airBubbleLife[i] >= 1) {
          this.airBubbleLife[i] -= 1;
        }
        const t = this.airBubbleLife[i];
        const s = this.airBubbleSeed[i];
        const riseY = headLocalY + t * Math.min(2.2, Math.max(0.35, maxLocalY - headLocalY));
        const swayX = Math.sin(t * 7.2 + s) * (0.14 + t * 0.18);
        const swayZ = Math.cos(t * 6.4 + s * 1.3) * (0.14 + t * 0.18);
        posAttr.setXYZ(i, swayX, Math.min(riseY, maxLocalY), swayZ);
      }
      posAttr.needsUpdate = true;
    } else {
      this.airBubbles.visible = false;
    }

    // Update contact shadow directly on the surface below Kiro (hidden when swimming in deep water)
    if (!this.inSwimMode && sample.hit && sample.distance < 5.5) {
      this.contactShadow.visible = true;
      const heightRatio = THREE.MathUtils.clamp(sample.distance / 4.2, 0, 1);
      const scale = THREE.MathUtils.lerp(0.84, 0.36, heightRatio);
      this.contactShadow.position.set(0, sample.groundY - this.position.y + 0.018, 0);
      this.contactShadow.scale.setScalar(scale);
      this.shadowQuat.setFromUnitVectors(this.upVec, sample.normal);
      this.contactShadow.quaternion.copy(this.shadowQuat);
      this.contactShadowMat.opacity = THREE.MathUtils.lerp(0.46, 0.1, heightRatio);
    } else {
      this.contactShadow.visible = false;
    }
  }

  dispose(): void {
    this.anim.dispose();
    this.contactShadow.geometry.dispose();
    this.contactShadowMat.dispose();
    this.contactShadowTex.dispose();
    this.moonbreathBubble.geometry.dispose();
    this.moonbreathMat.dispose();
    this.airBubbles.geometry.dispose();
    this.airBubblesMat.dispose();
  }
}
