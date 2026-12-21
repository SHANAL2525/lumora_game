import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { AssetManager } from "../engine/AssetManager";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { QualityProfile } from "../engine/QualityManager";
import type { InteractionPrompt, Vec3Tuple } from "../types/game";

export type RowanClipName = "Idle" | "Walk" | "Talk" | "Wave" | "Interact";

/**
 * Elder Rowan & His Porch Study Table (Parts 05–06):
 * - Streams updated `Elder_Rowan.glb` (`1.72m` tall, verified clips: Idle, Walk, Talk, Wave, Interact)
 * - Stages rustic timber porch table holding canonical `Ancient_Map.glb`
 * - Displays the recovered `Ancient_Magical_Lantern.glb` resting on the table once Lumi awakens
 * - Soft interaction aura guides the player clearly to Rowan (Part 05) and then to the Map (Part 06)
 * - Disposes cloned SkinnedMesh skeleton on unload (0 GPU texture leak)
 */
export class ElderRowanNpc {
  readonly group = new THREE.Group();
  readonly rowanPos: THREE.Vector3;
  readonly tablePos: THREE.Vector3;
  readonly interactRadius: number;
  readonly mapInteractRadius: number;

  private readonly assets: AssetManager;
  private readonly rowanRoot = new THREE.Group();
  private readonly tableGroup = new THREE.Group();
  private readonly lanternTableSlot = new THREE.Group();
  private readonly mapHighlightRing: THREE.Mesh;
  private readonly mapHighlightMat: THREE.MeshBasicMaterial;
  private readonly rowanHighlightRing: THREE.Mesh;
  private readonly rowanHighlightMat: THREE.MeshBasicMaterial;

  private rowanModel: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private currentClip: RowanClipName = "Idle";
  private baseFacingY: number;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  private lanternMounted = false;
  private inDialogue = false;
  private reducedMotion = false;
  private elapsed = 0;
  private disposed = false;

  constructor(
    position: Vec3Tuple,
    facingY: number,
    interactRadius: number,
    tablePosition: Vec3Tuple,
    tableFacingY: number,
    mapInteractRadius: number,
    assets: AssetManager,
    physics: PhysicsWorld,
  ) {
    this.group.name = "ElderRowanAndPorchTable";
    this.assets = assets;
    this.rowanPos = new THREE.Vector3(...position);
    this.tablePos = new THREE.Vector3(...tablePosition);
    this.baseFacingY = facingY;
    this.interactRadius = interactRadius;
    this.mapInteractRadius = mapInteractRadius;

    // 1. Elder Rowan root + subtle contact shadow + quest indicator ring
    this.rowanRoot.name = "ElderRowanRoot";
    this.rowanRoot.position.copy(this.rowanPos);
    this.rowanRoot.rotation.y = facingY;
    this.group.add(this.rowanRoot);

    const shadowGeo = new THREE.CircleGeometry(0.54, 18);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: "#111b1e",
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.position.y = 0.03;
    this.rowanRoot.add(contactShadow);
    this.ownedGeometries.push(shadowGeo);
    this.ownedMaterials.push(shadowMat);

    const ringGeo = new THREE.RingGeometry(0.68, 0.84, 28);
    ringGeo.rotateX(-Math.PI / 2);
    this.rowanHighlightMat = new THREE.MeshBasicMaterial({
      color: "#ffda7b",
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.rowanHighlightRing = new THREE.Mesh(ringGeo, this.rowanHighlightMat);
    this.rowanHighlightRing.position.set(this.rowanPos.x, this.rowanPos.y + 0.04, this.rowanPos.z);
    this.rowanHighlightRing.visible = false;
    this.group.add(this.rowanHighlightRing);
    this.ownedGeometries.push(ringGeo);
    this.ownedMaterials.push(this.rowanHighlightMat);

    // Solid capsule collider around Elder Rowan so Kiro never clips inside him
    physics.addStaticCapsule([position[0], position[1] + 0.85, position[2]], 0.44, 0.52);

    // 2. Rustic Porch Study Table holding canonical Ancient_Map.glb (+ recovered lantern once Lumi awakens)
    this.tableGroup.name = "RowanPorchMapTable";
    this.tableGroup.position.copy(this.tablePos);
    this.tableGroup.rotation.y = tableFacingY;
    this.group.add(this.tableGroup);

    const woodMat = new THREE.MeshStandardMaterial({
      color: "#69482e",
      roughness: 0.88,
      flatShading: true,
    });
    const darkWoodMat = new THREE.MeshStandardMaterial({
      color: "#4a3220",
      roughness: 0.9,
      flatShading: true,
    });
    this.ownedMaterials.push(woodMat, darkWoodMat);

    const topGeo = new THREE.BoxGeometry(1.52, 0.1, 0.96);
    const top = new THREE.Mesh(topGeo, woodMat);
    top.position.y = 0.86;
    top.castShadow = true;
    top.receiveShadow = true;
    this.tableGroup.add(top);

    const legGeo = new THREE.BoxGeometry(0.11, 0.84, 0.11);
    for (const [lx, lz] of [
      [-0.64, -0.36],
      [0.64, -0.36],
      [-0.64, 0.36],
      [0.64, 0.36],
    ]) {
      const leg = new THREE.Mesh(legGeo, darkWoodMat);
      leg.position.set(lx, 0.42, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      this.tableGroup.add(leg);
    }
    this.ownedGeometries.push(topGeo, legGeo);

    // Mount canonical Ancient_Map.glb directly from core loaded quest cache (already loaded on startup)
    const loadedMap = this.assets.getQuestAsset("Ancient_Map");
    if (loadedMap) {
      const mapClone = loadedMap.scene.clone(true);
      mapClone.position.set(-0.18, 0.92, 0.02);
      mapClone.scale.setScalar(1.52);
      mapClone.rotation.y = 0.12;
      this.tableGroup.add(mapClone);
    }

    // Slot for the recovered Ancient Magical Lantern resting gently beside the map once Lumi awakens
    this.lanternTableSlot.position.set(0.46, 0.92, -0.08);
    this.lanternTableSlot.visible = false;
    this.tableGroup.add(this.lanternTableSlot);

    // Soft golden highlight beacon ring around the table when Map objective is active
    const mapRingGeo = new THREE.RingGeometry(0.95, 1.12, 32);
    mapRingGeo.rotateX(-Math.PI / 2);
    this.mapHighlightMat = new THREE.MeshBasicMaterial({
      color: "#7beeff",
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mapHighlightRing = new THREE.Mesh(mapRingGeo, this.mapHighlightMat);
    this.mapHighlightRing.position.set(this.tablePos.x, this.tablePos.y + 0.04, this.tablePos.z);
    this.mapHighlightRing.visible = false;
    this.group.add(this.mapHighlightRing);
    this.ownedGeometries.push(mapRingGeo);
    this.ownedMaterials.push(this.mapHighlightMat);

    // Table physics collider
    physics.addStaticBox([tablePosition[0], tablePosition[1] + 0.46, tablePosition[2]], [0.82, 0.48, 0.54], tableFacingY);

    // Stream Elder_Rowan.glb asynchronously right away
    this.loadRowanAsync();
  }

  private mountRowanModel(loaded: { scene: THREE.Group; animations: THREE.AnimationClip[] }): void {
    if (this.disposed || this.rowanModel) return;
    const clone = cloneSkinned(loaded.scene);
    clone.scale.setScalar(1.0);
    this.mixer = new THREE.AnimationMixer(clone);
    for (const clip of loaded.animations) {
      this.actions.set(clip.name, this.mixer.clipAction(clip));
    }
    this.rowanModel = clone;
    this.rowanRoot.add(clone);
    this.playClip(this.currentClip, 0);
  }

  private loadRowanAsync(): void {
    const cached = this.assets.getNpcAsset("Elder_Rowan");
    if (cached) {
      this.mountRowanModel(cached);
      return;
    }
    void this.assets
      .ensureNpc("Elder_Rowan")
      .then((loaded) => this.mountRowanModel(loaded))
      .catch(() => {
        // Non-fatal fallback
      });
  }

  syncLanternOnTable(lumiAwakened: boolean): void {
    this.lanternTableSlot.visible = lumiAwakened;
    if (lumiAwakened && !this.lanternMounted) {
      this.lanternMounted = true;
      const cached = this.assets.getQuestAsset("Ancient_Magical_Lantern");
      if (cached) {
        const clone = cached.scene.clone(true);
        clone.scale.setScalar(0.85);
        clone.rotation.y = -0.6;
        this.lanternTableSlot.add(clone);
        return;
      }
      void this.assets
        .ensureQuestAsset("Ancient_Magical_Lantern")
        .then((loaded) => {
          if (this.disposed) return;
          const clone = loaded.scene.clone(true);
          clone.scale.setScalar(0.85);
          clone.rotation.y = -0.6;
          this.lanternTableSlot.add(clone);
        })
        .catch(() => undefined);
    }
  }

  setDialogueState(active: boolean, anim: RowanClipName = "Talk"): void {
    this.inDialogue = active;
    this.playClip(active ? anim : "Idle", 0.25);
  }

  playClip(clipName: RowanClipName, fadeSeconds = 0.28): void {
    this.currentClip = clipName;
    if (!this.mixer) return;
    const next = this.actions.get(clipName) ?? this.actions.get("Idle") ?? this.actions.values().next().value;
    if (!next) return;
    for (const [name, act] of this.actions) {
      if (act === next) continue;
      if (act.isRunning()) {
        if (fadeSeconds > 0 && name !== clipName) {
          next.reset().setEffectiveWeight(1).play();
          act.crossFadeTo(next, fadeSeconds, false);
          return;
        }
        act.stop();
      }
    }
    next.setLoop(THREE.LoopRepeat, Infinity);
    if (!next.isRunning()) {
      next.reset().setEffectiveWeight(1).play();
    }
  }

  applyQuality(profile: QualityProfile): void {
    this.reducedMotion = profile.reducedMotion;
    if (this.rowanModel) {
      this.rowanModel.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).castShadow = profile.shadowsEnabled;
        }
      });
    }
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    lumiAwakened: boolean,
    rowanSpoken: boolean,
    mapExamined: boolean,
    interactPressed: boolean,
    interactKeyLabel: string,
    onInteractRowan: () => void,
    onInteractMap: () => void,
    wantMorningTalk = false,
  ): InteractionPrompt | null {
    this.elapsed += this.reducedMotion ? dt * 0.2 : dt;
    this.syncLanternOnTable(lumiAwakened);

    // Highlight rings softly show next story step
    const wantRowanRing = wantMorningTalk || (lumiAwakened && !rowanSpoken);
    this.rowanHighlightRing.visible = wantRowanRing;
    if (wantRowanRing) {
      this.rowanHighlightMat.opacity = 0.36 + Math.sin(this.elapsed * 2.4) * 0.14;
    }

    const wantMapRing = rowanSpoken && !mapExamined;
    this.mapHighlightRing.visible = wantMapRing;
    if (wantMapRing) {
      this.mapHighlightMat.opacity = 0.42 + Math.sin(this.elapsed * 2.8) * 0.18;
    }

    // Smoothly turn Rowan toward Kiro when Kiro stands nearby, wave warmly when returning with Lumi!
    const dxR = playerPos.x - this.rowanPos.x;
    const dzR = playerPos.z - this.rowanPos.z;
    const distR = Math.hypot(dxR, dzR);

    const targetYaw = distR < 7.2 ? Math.atan2(dxR, dzR) : this.baseFacingY;
    let diff = targetYaw - this.rowanRoot.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.rowanRoot.rotation.y += diff * Math.min(1, dt * 4.5);

    if (!this.inDialogue) {
      if (wantRowanRing && distR < 7.5 && distR > 2.2) {
        if (this.currentClip !== "Wave") this.playClip("Wave", 0.3);
      } else if (this.currentClip !== "Idle") {
        this.playClip("Idle", 0.35);
      }
    }

    this.mixer?.update(this.reducedMotion ? dt * 0.35 : dt);

    // Determine closest active interaction: Map Table (when unlocked & closest) or Elder Rowan
    const dxM = playerPos.x - this.tablePos.x;
    const dzM = playerPos.z - this.tablePos.z;
    const distM = Math.hypot(dxM, dzM);

    const canUseMap = rowanSpoken && distM <= this.mapInteractRadius;
    const canTalkRowan = distR <= this.interactRadius;

    if (canUseMap && (!canTalkRowan || !wantRowanRing || distM < distR)) {
      if (interactPressed) onInteractMap();
      return {
        label: mapExamined ? "Open Regional Map & Journal" : "Examine Old Regional Map",
        actionHint: interactKeyLabel,
        kind: "map",
      };
    }

    if (canTalkRowan) {
      if (interactPressed) onInteractRowan();
      return {
        label: wantRowanRing ? "Speak with Elder Rowan" : "Talk to Elder Rowan",
        actionHint: interactKeyLabel,
        kind: "rowan",
      };
    }

    return null;
  }

  dispose(): void {
    this.disposed = true;
    this.mixer?.stopAllAction();
    if (this.rowanModel) {
      this.rowanModel.traverse((obj) => {
        if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
          (obj as THREE.SkinnedMesh).skeleton?.dispose();
        }
      });
      this.rowanRoot.remove(this.rowanModel);
      this.rowanModel = null;
    }
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
  }
}
