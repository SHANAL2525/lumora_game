import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { WILDLIFE_ASSETS } from "../config/assetRegistry";
import type { AssetManager, LoadedWildlifeAsset } from "../engine/AssetManager";
import type { QualityProfile } from "../engine/QualityManager";
import type { Vec3Tuple, WildlifeSpeciesKey } from "../types/game";
import { getWillowbrookHeight } from "./WillowbrookTerrain";

export interface WildlifeHabitatConfig {
  bluebirdPerches: Vec3Tuple[];
  butterflyZones: Vec3Tuple[];
  deerZones: Vec3Tuple[];
  rabbitZones: Vec3Tuple[];
  squirrelZones: Vec3Tuple[];
  owlPerches: Vec3Tuple[];
}

interface WildlifeAgent {
  species: WildlifeSpeciesKey;
  root: THREE.Group;
  nearModel: THREE.Object3D | null;
  farModel: THREE.Object3D | null;
  nearMixer: THREE.AnimationMixer | null;
  farMixer: THREE.AnimationMixer | null;
  nearActions: Map<string, THREE.AnimationAction>;
  farActions: Map<string, THREE.AnimationAction>;
  usingNear: boolean;
  currentClip: string;
  active: boolean;
  sleeping: boolean;
  homePos: THREE.Vector3;
  targetPos: THREE.Vector3;
  perchList?: THREE.Vector3[];
  perchIndex: number;
  state: "idle" | "move";
  stateTimer: number;
  phase: number;
  flightProgress: number;
  flightDuration: number;
  flightStart: THREE.Vector3;
  wanderRadius: number;
  moveSpeed: number;
}

const ALL_SPECIES: WildlifeSpeciesKey[] = [
  "Bluebird",
  "Butterfly",
  "Deer",
  "Rabbit",
  "Squirrel",
  "Owl",
];

/**
 * Full 6-Species Verified Ambient Wildlife System (`Lumora_Wildlife_Pack`):
 * - Bluebird (perch/fly), Butterfly (floral figure-8), Deer (woodland glade graze/walk),
 *   Rabbit (meadow forage/hop), Squirrel (trail nibble/bound), Owl (Ancient Tree perch/hoot ONLY — never flies!)
 * - Uses SkeletonUtils.clone per agent with independent AnimationMixers & verified clip names ONLY
 * - Hysteresis LOD0 <-> LOD1 switching preserving normalized clip phase (never renders both!)
 * - Sleeps distant agents, streams GLBs lazily on Medium/High/Ultra, loads ZERO wildlife on Low
 * - Properly disposes cloned SkinnedMesh skeletons on unload (0 GPU texture leak)
 */
export class WildlifeSystem {
  readonly group = new THREE.Group();

  private readonly assets: AssetManager;
  private readonly habitats: Record<WildlifeSpeciesKey, THREE.Vector3[]>;
  private readonly agents: WildlifeAgent[] = [];

  private desiredCounts: Record<WildlifeSpeciesKey, number> = {
    Bluebird: 0,
    Butterfly: 0,
    Deer: 0,
    Rabbit: 0,
    Squirrel: 0,
    Owl: 0,
  };
  private useNearLod = false;
  private reducedMotion = false;
  private maxSleepDist = 44;
  private loadingPromise: Promise<void> | null = null;
  private disposed = false;

  private readonly tmpDir = new THREE.Vector3();

  constructor(assets: AssetManager, config: WildlifeHabitatConfig) {
    this.group.name = "WillowbrookSixSpeciesWildlife";
    this.assets = assets;
    this.habitats = {
      Bluebird: config.bluebirdPerches.map((p) => new THREE.Vector3(...p)),
      Butterfly: config.butterflyZones.map((p) => new THREE.Vector3(...p)),
      Deer: config.deerZones.map((p) => new THREE.Vector3(...p)),
      Rabbit: config.rabbitZones.map((p) => new THREE.Vector3(...p)),
      Squirrel: config.squirrelZones.map((p) => new THREE.Vector3(...p)),
      Owl: config.owlPerches.map((p) => new THREE.Vector3(...p)),
    };
  }

  applyQuality(profile: QualityProfile): void {
    const cap = (n: number, rmCap: number) => (profile.reducedMotion ? Math.min(rmCap, n) : n);
    this.desiredCounts = {
      Bluebird: cap(profile.wildlifeBluebirds, 2),
      Butterfly: cap(profile.wildlifeButterflies, 2),
      Deer: cap(profile.wildlifeDeer, 1),
      Rabbit: cap(profile.wildlifeRabbits, 1),
      Squirrel: cap(profile.wildlifeSquirrels, 1),
      Owl: cap(profile.wildlifeOwl, 1),
    };
    this.useNearLod = profile.wildlifeUseNearLod;
    this.reducedMotion = profile.reducedMotion;
    this.maxSleepDist = 42 * profile.viewDistanceScale;

    const totalWanted = ALL_SPECIES.reduce((sum, s) => sum + this.desiredCounts[s], 0);
    if (totalWanted === 0) {
      this.syncActiveCounts();
      return;
    }

    // Mount preloaded wildlife synchronously immediately so renderer.compile() pre-warms all skinned shaders!
    let allCached = true;
    for (const species of ALL_SPECIES) {
      if (this.desiredCounts[species] <= 0 || this.habitats[species].length === 0) continue;
      const cached = this.assets.getWildlifeAsset(species);
      if (!cached || !cached.farScene || (this.useNearLod && !cached.nearScene)) {
        allCached = false;
        break;
      }
    }

    if (allCached) {
      for (const species of ALL_SPECIES) {
        if (this.desiredCounts[species] <= 0 || this.habitats[species].length === 0) continue;
        const asset = this.assets.getWildlifeAsset(species);
        if (!asset) continue;
        const existing = this.agents.filter((a) => a.species === species);
        const maxSlots = Math.min(
          Math.max(this.desiredCounts[species], existing.length),
          this.habitats[species].length,
        );
        for (let i = existing.length; i < maxSlots; i++) {
          this.agents.push(this.spawnSpeciesAgent(species, asset, i));
        }
        if (this.useNearLod) {
          for (const a of existing) {
            this.attachNearLodIfMissing(a, asset);
          }
        }
      }
      this.syncActiveCounts();
      return;
    }

    if (!this.loadingPromise) {
      this.loadingPromise = this.ensureAgentsLoaded().finally(() => {
        this.loadingPromise = null;
      });
    } else {
      this.syncActiveCounts();
    }
  }

  private async ensureAgentsLoaded(): Promise<void> {
    const loadedMap = new Map<WildlifeSpeciesKey, LoadedWildlifeAsset>();
    const tasks: Promise<void>[] = [];

    for (const species of ALL_SPECIES) {
      if (this.desiredCounts[species] <= 0 || this.habitats[species].length === 0) continue;
      tasks.push(
        this.assets
          .ensureWildlifeSpecies(species, this.useNearLod)
          .then((res) => {
            loadedMap.set(species, res);
          })
          .catch(() => undefined),
      );
    }

    await Promise.all(tasks);
    if (this.disposed) return;

    for (const species of ALL_SPECIES) {
      const asset = loadedMap.get(species);
      if (!asset) continue;
      const existing = this.agents.filter((a) => a.species === species);
      const maxSlots = Math.min(
        Math.max(this.desiredCounts[species], existing.length),
        this.habitats[species].length,
      );
      for (let i = existing.length; i < maxSlots; i++) {
        this.agents.push(this.spawnSpeciesAgent(species, asset, i));
      }
      if (this.useNearLod) {
        for (const a of existing) {
          this.attachNearLodIfMissing(a, asset);
        }
      }
    }

    this.syncActiveCounts();
  }

  private attachNearLodIfMissing(agent: WildlifeAgent, asset: LoadedWildlifeAsset): void {
    if (agent.nearModel || !asset.nearScene) return;
    const nearModel = cloneSkinned(asset.nearScene);
    nearModel.visible = false;
    const nearMixer = new THREE.AnimationMixer(nearModel);
    const nearActions = new Map<string, THREE.AnimationAction>();
    for (const clip of asset.nearAnimations) {
      nearActions.set(clip.name, nearMixer.clipAction(clip));
    }
    agent.root.add(nearModel);
    agent.nearModel = nearModel;
    agent.nearMixer = nearMixer;
    agent.nearActions = nearActions;
  }

  private createAgentBase(
    species: WildlifeSpeciesKey,
    asset: LoadedWildlifeAsset,
    home: THREE.Vector3,
    defaultClip: string,
  ): WildlifeAgent {
    const root = new THREE.Group();
    root.name = `Wildlife_${species}`;
    root.position.copy(home);
    this.group.add(root);

    let farModel: THREE.Object3D | null = null;
    let farMixer: THREE.AnimationMixer | null = null;
    const farActions = new Map<string, THREE.AnimationAction>();
    if (asset.farScene) {
      farModel = cloneSkinned(asset.farScene);
      farMixer = new THREE.AnimationMixer(farModel);
      for (const clip of asset.farAnimations) {
        farActions.set(clip.name, farMixer.clipAction(clip));
      }
      root.add(farModel);
    }

    let nearModel: THREE.Object3D | null = null;
    let nearMixer: THREE.AnimationMixer | null = null;
    const nearActions = new Map<string, THREE.AnimationAction>();
    if (this.useNearLod && asset.nearScene) {
      nearModel = cloneSkinned(asset.nearScene);
      nearModel.visible = false;
      nearMixer = new THREE.AnimationMixer(nearModel);
      for (const clip of asset.nearAnimations) {
        nearActions.set(clip.name, nearMixer.clipAction(clip));
      }
      root.add(nearModel);
    }

    const agent: WildlifeAgent = {
      species,
      root,
      nearModel,
      farModel,
      nearMixer,
      farMixer,
      nearActions,
      farActions,
      usingNear: false,
      currentClip: defaultClip,
      active: false,
      sleeping: false,
      homePos: home.clone(),
      targetPos: home.clone(),
      perchIndex: 0,
      state: "idle",
      stateTimer: 2.0,
      phase: 0,
      flightProgress: 0,
      flightDuration: 3.5,
      flightStart: home.clone(),
      wanderRadius: 2.5,
      moveSpeed: 1.0,
    };

    this.playAgentClip(agent, defaultClip, true, 0);
    return agent;
  }

  private spawnSpeciesAgent(
    species: WildlifeSpeciesKey,
    asset: LoadedWildlifeAsset,
    idx: number,
  ): WildlifeAgent {
    const spots = this.habitats[species];
    const home = spots[idx % spots.length];
    const spec = WILDLIFE_ASSETS[species];
    const initialClip = species === "Butterfly" ? "Fly" : spec.idleClip;
    const agent = this.createAgentBase(species, asset, home, initialClip);
    agent.phase = idx * 1.63 + species.length * 0.41;

    switch (species) {
      case "Bluebird":
        agent.perchList = spots;
        agent.perchIndex = idx % spots.length;
        agent.stateTimer = 3.2 + (idx % 3) * 2.0;
        agent.root.rotation.y = idx * 1.4;
        break;
      case "Butterfly":
        agent.state = "move";
        agent.stateTimer = 3.6 + (idx % 3) * 1.4;
        agent.root.scale.setScalar(0.96);
        this.playAgentClip(agent, "Fly", true, 0);
        break;
      case "Deer":
        agent.wanderRadius = 3.8;
        agent.moveSpeed = 1.15;
        agent.stateTimer = 3.5 + idx * 1.8;
        agent.root.rotation.y = idx * 2.1 + 0.5;
        break;
      case "Rabbit":
        agent.wanderRadius = 2.6;
        agent.moveSpeed = 1.45;
        agent.stateTimer = 2.6 + idx * 1.3;
        agent.root.scale.setScalar(1.12);
        agent.root.rotation.y = idx * 1.9;
        break;
      case "Squirrel":
        agent.wanderRadius = 2.2;
        agent.moveSpeed = 1.75;
        agent.stateTimer = 2.2 + idx * 1.1;
        agent.root.scale.setScalar(1.18);
        agent.root.rotation.y = idx * 2.4;
        break;
      case "Owl":
        // Perched calmly facing the Ancient Tree Clearing (folded-wing mesh — NEVER flies!)
        agent.stateTimer = 3.8;
        agent.root.scale.setScalar(1.12);
        agent.root.rotation.y = -0.85;
        break;
    }

    return agent;
  }

  private playAgentClip(
    agent: WildlifeAgent,
    clipName: string,
    loop: boolean,
    fadeSeconds = 0.22,
  ): void {
    const map = agent.usingNear ? agent.nearActions : agent.farActions;
    const nextAction = map.get(clipName) ?? map.values().next().value;
    if (!nextAction) return;

    const prevAction = map.get(agent.currentClip);
    nextAction.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    nextAction.clampWhenFinished = !loop;
    nextAction.reset();
    nextAction.enabled = true;
    nextAction.setEffectiveWeight(1);
    if (prevAction && prevAction !== nextAction && fadeSeconds > 0) {
      nextAction.play();
      prevAction.crossFadeTo(nextAction, fadeSeconds, false);
    } else {
      for (const a of map.values()) {
        if (a !== nextAction) a.stop();
      }
      nextAction.play();
    }
    agent.currentClip = clipName;
  }

  private switchAgentLod(agent: WildlifeAgent, wantNear: boolean): void {
    if (wantNear === agent.usingNear) return;
    if (wantNear && !agent.nearModel) return;
    if (!wantNear && !agent.farModel) return;

    const prevMap = agent.usingNear ? agent.nearActions : agent.farActions;
    const prevAction = prevMap.get(agent.currentClip);
    let normPhase = 0;
    if (prevAction && prevAction.getClip().duration > 0.001) {
      normPhase = (prevAction.time % prevAction.getClip().duration) / prevAction.getClip().duration;
    }

    agent.usingNear = wantNear;
    if (agent.nearModel) agent.nearModel.visible = wantNear;
    if (agent.farModel) agent.farModel.visible = !wantNear;

    const nextMap = wantNear ? agent.nearActions : agent.farActions;
    const nextAction = nextMap.get(agent.currentClip);
    if (nextAction) {
      for (const a of nextMap.values()) {
        if (a !== nextAction) a.stop();
      }
      nextAction.reset();
      nextAction.time = normPhase * nextAction.getClip().duration;
      nextAction.play();
    }
  }

  private syncActiveCounts(): void {
    const seen: Record<WildlifeSpeciesKey, number> = {
      Bluebird: 0,
      Butterfly: 0,
      Deer: 0,
      Rabbit: 0,
      Squirrel: 0,
      Owl: 0,
    };

    for (const a of this.agents) {
      const idx = seen[a.species];
      a.active = idx < this.desiredCounts[a.species];
      seen[a.species] = idx + 1;
      a.root.visible = a.active;
      if (a.active) {
        if (a.nearModel) a.nearModel.visible = a.usingNear;
        if (a.farModel) a.farModel.visible = !a.usingNear;
      }
    }
  }

  getActiveCount(): number {
    let count = 0;
    for (const a of this.agents) {
      if (a.active && !a.sleeping) count += 1;
    }
    return count;
  }

  getLodCounts(): { near: number; far: number } {
    let near = 0;
    let far = 0;
    for (const a of this.agents) {
      if (!a.active || a.sleeping) continue;
      if (a.usingNear) near += 1;
      else far += 1;
    }
    return { near, far };
  }

  update(dt: number, cameraPos: THREE.Vector3, playerPos?: THREE.Vector3): void {
    if (this.agents.length === 0) return;

    const sleepDistSq = this.maxSleepDist * this.maxSleepDist;
    const motionScale = this.reducedMotion ? 0.35 : 1.0;

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (!a.active) continue;

      const distSq = cameraPos.distanceToSquared(a.root.position);
      if (distSq > sleepDistSq) {
        a.sleeping = true;
        a.root.visible = false;
        continue;
      }
      a.sleeping = false;
      a.root.visible = true;

      // Hysteresis LOD selection (never draws both LODs simultaneously)
      const spec = WILDLIFE_ASSETS[a.species];
      if (this.useNearLod && a.nearModel && a.farModel) {
        const dist = Math.sqrt(distSq);
        if (!a.usingNear && dist < spec.lodNearReturnM) {
          this.switchAgentLod(a, true);
        } else if (a.usingNear && dist > spec.lodFarStartM) {
          this.switchAgentLod(a, false);
        }
      } else if (a.usingNear && a.farModel) {
        this.switchAgentLod(a, false);
      }

      const scaledDt = dt * motionScale;
      a.phase += scaledDt;

      switch (a.species) {
        case "Bluebird":
          this.updateBluebird(a, scaledDt);
          break;
        case "Butterfly":
          this.updateButterfly(a, scaledDt, playerPos);
          break;
        case "Deer":
          this.updateGroundCritter(a, scaledDt, ["Graze", "Idle", "EarTwitch"], "Walk", playerPos);
          break;
        case "Rabbit":
          this.updateGroundCritter(a, scaledDt, ["Forage", "Idle", "EarTwitch"], "Hop", playerPos);
          break;
        case "Squirrel":
          this.updateGroundCritter(a, scaledDt, ["Nibble", "Sniff", "Idle"], "Bound", playerPos);
          break;
        case "Owl":
          this.updateOwl(a, scaledDt);
          break;
      }

      const activeMixer = a.usingNear ? a.nearMixer : a.farMixer;
      activeMixer?.update(scaledDt);
    }
  }

  private updateBluebird(a: WildlifeAgent, dt: number): void {
    if (a.state === "idle") {
      a.stateTimer -= dt;
      if (a.stateTimer <= 0) {
        if (!this.reducedMotion && a.perchList && a.perchList.length > 1 && Math.sin(a.phase * 3.1) > 0.15) {
          const nextIdx = (a.perchIndex + 1 + (Math.floor(a.phase) % (a.perchList.length - 1))) % a.perchList.length;
          a.perchIndex = nextIdx;
          a.flightStart.copy(a.root.position);
          a.targetPos.copy(a.perchList[nextIdx]);
          a.flightProgress = 0;
          a.flightDuration = Math.max(2.6, a.flightStart.distanceTo(a.targetPos) / 4.2);
          a.state = "move";
          this.playAgentClip(a, "Fly", true, 0.2);
        } else {
          const nextIdle = a.currentClip === "PerchIdle" ? "LookAround" : "PerchIdle";
          this.playAgentClip(a, nextIdle, true, 0.28);
          a.stateTimer = 2.6 + (a.phase % 2.4);
        }
      }
    } else {
      a.flightProgress += dt / a.flightDuration;
      if (a.flightProgress >= 1) {
        a.root.position.copy(a.targetPos);
        a.state = "idle";
        a.stateTimer = 3.5 + (a.phase % 3.0);
        this.playAgentClip(a, "PerchIdle", true, 0.24);
      } else {
        const t = a.flightProgress;
        const smooth = t * t * (3 - 2 * t);
        a.root.position.lerpVectors(a.flightStart, a.targetPos, smooth);
        a.root.position.y += Math.sin(t * Math.PI) * 2.4;
        this.tmpDir.subVectors(a.targetPos, a.flightStart);
        if (this.tmpDir.lengthSq() > 0.01) {
          a.root.rotation.y = Math.atan2(this.tmpDir.x, this.tmpDir.z);
        }
      }
    }
  }

  private updateButterfly(a: WildlifeAgent, dt: number, playerPos?: THREE.Vector3): void {
    // Butterflies stay continuously airborne with lively wingbeats (never freeze mid-air in "Rest"!)
    a.stateTimer -= dt;
    if (a.stateTimer <= 0) {
      const nextClip = a.currentClip === "Fly" ? "Flutter" : "Fly";
      this.playAgentClip(a, nextClip, true, 0.25);
      a.stateTimer = nextClip === "Flutter" ? 2.4 + (a.phase % 1.6) : 3.8 + (a.phase % 2.4);
    }

    // Smooth meandering figure-8 flight path (continuous phase = zero mid-air pauses or jumps)
    const speedMod = a.currentClip === "Flutter" ? 0.65 : 1.0;
    a.flightProgress += dt * 0.72 * speedMod;
    const t = a.flightProgress + a.homePos.x * 0.37;

    let tx = a.homePos.x + Math.sin(t) * 1.95 + Math.cos(t * 0.43) * 0.55;
    let tz = a.homePos.z + Math.sin(t * 2.0) * 0.85 + Math.sin(t * 0.57) * 0.42;
    let ty = a.homePos.y + 0.16 + Math.sin(t * 2.9) * 0.32 + Math.cos(t * 4.7) * 0.09;

    // Gentle playful flutter upward & aside when Kiro walks very close so it never clips into Kiro's head
    if (playerPos) {
      const ex = a.root.position.x - playerPos.x;
      const ez = a.root.position.z - playerPos.z;
      const distSq = ex * ex + ez * ez;
      if (distSq < 2.2 * 2.2) {
        const dist = Math.max(0.15, Math.sqrt(distSq));
        const repel = (2.2 - dist) / 2.2;
        tx += (ex / dist) * repel * 1.25;
        tz += (ez / dist) * repel * 1.25;
        ty += repel * 0.78;
      }
    }

    // Smooth position follow (prevents snapping when Kiro approaches or wingbeat cadence changes)
    const follow = 1 - Math.exp(-3.8 * dt);
    const prevX = a.root.position.x;
    const prevZ = a.root.position.z;
    a.root.position.x += (tx - a.root.position.x) * follow;
    a.root.position.y += (ty - a.root.position.y) * follow;
    a.root.position.z += (tz - a.root.position.z) * follow;

    // Smooth flight heading + subtle natural banking & pitch tilt
    const dx = a.root.position.x - prevX;
    const dz = a.root.position.z - prevZ;
    const horizSpeedSq = dx * dx + dz * dz;
    if (horizSpeedSq > 1e-7) {
      const targetYaw = Math.atan2(dx, dz);
      let deltaYaw = targetYaw - a.root.rotation.y;
      while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
      while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
      a.root.rotation.y += deltaYaw * Math.min(1, 7.5 * dt);

      const bankTarget = Math.max(-0.28, Math.min(0.28, -deltaYaw * 0.85));
      a.root.rotation.z += (bankTarget - a.root.rotation.z) * Math.min(1, 6.0 * dt);
    } else {
      a.root.rotation.z *= Math.max(0, 1 - 5.0 * dt);
    }
    const pitchTarget = 0.08 + Math.sin(t * 2.9) * 0.1;
    a.root.rotation.x += (pitchTarget - a.root.rotation.x) * Math.min(1, 5.0 * dt);
  }

  private updateGroundCritter(
    a: WildlifeAgent,
    dt: number,
    idleClips: string[],
    moveClip: string,
    playerPos?: THREE.Vector3,
  ): void {
    // Gentle curious Alert look if Kiro walks within 4.5m (calm & friendly, never panics aggressively)
    if (playerPos && a.state === "idle") {
      const dSq = playerPos.distanceToSquared(a.root.position);
      if (dSq < 4.5 * 4.5 && a.currentClip !== "Alert") {
        this.playAgentClip(a, "Alert", true, 0.25);
        a.stateTimer = 2.0;
        const dx = playerPos.x - a.root.position.x;
        const dz = playerPos.z - a.root.position.z;
        if (dx * dx + dz * dz > 0.01) {
          a.root.rotation.y = Math.atan2(dx, dz);
        }
        return;
      }
    }

    if (a.state === "idle") {
      a.stateTimer -= dt;
      if (a.stateTimer <= 0) {
        if (!this.reducedMotion && Math.sin(a.phase * 2.3) > -0.1) {
          const ang = (a.phase * 1.73) % (Math.PI * 2);
          const rad = a.wanderRadius * (0.45 + 0.55 * (Math.abs(Math.cos(a.phase * 1.1))));
          const tx = a.homePos.x + Math.cos(ang) * rad;
          const tz = a.homePos.z + Math.sin(ang) * rad;
          a.targetPos.set(tx, getWillowbrookHeight(tx, tz), tz);
          a.state = "move";
          this.playAgentClip(a, moveClip, true, 0.22);
        } else {
          const pick = idleClips[Math.floor(a.phase) % idleClips.length];
          this.playAgentClip(a, pick, true, 0.28);
          a.stateTimer = 3.0 + (a.phase % 2.8);
        }
      }
    } else {
      this.tmpDir.subVectors(a.targetPos, a.root.position);
      this.tmpDir.y = 0;
      const dist = this.tmpDir.length();
      if (dist < 0.22) {
        a.state = "idle";
        a.stateTimer = 3.2 + (a.phase % 3.2);
        this.playAgentClip(a, idleClips[0], true, 0.25);
      } else {
        this.tmpDir.divideScalar(dist);
        const step = Math.min(dist, a.moveSpeed * dt);
        a.root.position.x += this.tmpDir.x * step;
        a.root.position.z += this.tmpDir.z * step;
        a.root.position.y = getWillowbrookHeight(a.root.position.x, a.root.position.z);
        a.root.rotation.y = Math.atan2(this.tmpDir.x, this.tmpDir.z);
      }
    }
  }

  private updateOwl(a: WildlifeAgent, dt: number): void {
    // Strictly perched animations ONLY (Owl has a folded-wing mesh — NEVER flies!)
    a.stateTimer -= dt;
    if (a.stateTimer <= 0) {
      const owlCycle = ["PerchIdle", "LookAround", "HeadTilt", "Hoot", "WingStretch"];
      const next = owlCycle[Math.floor(a.phase * 0.7) % owlCycle.length];
      this.playAgentClip(a, next, true, 0.35);
      a.stateTimer = 3.2 + (a.phase % 3.4);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const a of this.agents) {
      a.nearMixer?.stopAllAction();
      a.farMixer?.stopAllAction();
      a.root.traverse((obj) => {
        if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
          (obj as THREE.SkinnedMesh).skeleton?.dispose();
        }
      });
      this.group.remove(a.root);
    }
    this.agents.length = 0;
  }
}
