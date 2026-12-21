import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { AssetManager } from "../engine/AssetManager";
import type { QualityProfile } from "../engine/QualityManager";
import type { Vec3Tuple } from "../types/game";
import { createSoftOrbTexture } from "./ParticleTexture";

export type LumiMode = "hidden" | "awakening" | "dialogue" | "follow";
export type LumiClipName = "Hover" | "Fly" | "Talk" | "Excited";

const TRAIL_MOTE_COUNT = 16;

/**
 * Companion Lumi Runtime (updated `Lumi.glb` — verified clips: Hover, Fly, Talk, Excited).
 * - Emerges gracefully from the Ancient Lantern on a glowing arc during Part 04
 * - Follows smoothly near Kiro's right shoulder avoiding camera occlusion & clipping
 * - Switches Hover <-> Fly smoothly based on velocity, plays Talk/Excited during dialogues
 * - Respects Low quality (0 point light, minimal motes) & Reduced Motion
 * - Properly disposes cloned SkinnedMesh skeletons on unload (0 GPU texture leak)
 */
export class LumiCompanion {
  readonly group = new THREE.Group();

  private readonly assets: AssetManager;
  private model: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private currentClip: LumiClipName = "Hover";

  private readonly auraSprite: THREE.Sprite;
  private readonly auraMat: THREE.SpriteMaterial;
  private readonly trailPoints: THREE.Points;
  private readonly trailMat: THREE.PointsMaterial;
  private readonly trailPositions: Float32Array;
  private desiredLightIntensity = 0;
  private trailWriteIdx = 0;
  private trailTimer = 0;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private mode: LumiMode = "hidden";
  private awakeningTime = 0;
  private readonly awakenStart = new THREE.Vector3();
  private readonly awakenEnd = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private readonly desiredPos = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  private elapsed = 0;
  private reducedMotion = false;
  private lowQuality = false;
  private loadStarted = false;
  private disposed = false;

  constructor(assets: AssetManager) {
    this.group.name = "LumiCompanionRoot";
    this.group.visible = false;
    this.assets = assets;

    // Soft glowing turquoise aura behind Lumi (clear & lovable even on Low without bloom)
    const auraTex = this.createAuraTexture();
    this.ownedTextures.push(auraTex);
    this.auraMat = new THREE.SpriteMaterial({
      map: auraTex,
      color: "#7ff4ff",
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.auraSprite = new THREE.Sprite(this.auraMat);
    this.auraSprite.position.y = 0.28;
    this.auraSprite.scale.set(1.15, 1.15, 1);
    this.group.add(this.auraSprite);
    this.ownedMaterials.push(this.auraMat);

    // Soft floating trail motes in world space (light routed via DynamicLightPool — zero shader recompiles!)
    this.trailPositions = new Float32Array(TRAIL_MOTE_COUNT * 3);
    for (let i = 0; i < TRAIL_MOTE_COUNT; i++) {
      const a = (i / TRAIL_MOTE_COUNT) * Math.PI * 2;
      this.trailPositions[i * 3] = Math.cos(a) * 0.28;
      this.trailPositions[i * 3 + 1] = 0.1 + (i % 4) * 0.12;
      this.trailPositions[i * 3 + 2] = Math.sin(a) * 0.28;
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute("position", new THREE.BufferAttribute(this.trailPositions, 3));
    this.trailMat = new THREE.PointsMaterial({
      map: createSoftOrbTexture("rgba(240,255,255,1)", "rgba(130,245,255,0.55)", "rgba(80,210,240,0)"),
      color: "#9ff8ff",
      size: 0.18,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.trailPoints = new THREE.Points(trailGeo, this.trailMat);
    this.trailPoints.frustumCulled = false;
    this.group.add(this.trailPoints);
    this.ownedGeometries.push(trailGeo);
    this.ownedMaterials.push(this.trailMat);

    // Mount preloaded Lumi immediately if cached so touching the crystal has ZERO load hitch!
    this.prefetch();
  }

  private createAuraTexture(): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext("2d");
    if (ctx) {
      const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
      g.addColorStop(0, "rgba(215,255,255,0.92)");
      g.addColorStop(0.42, "rgba(95,235,255,0.45)");
      g.addColorStop(1, "rgba(50,180,220,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private mountLoadedModel(loaded: { scene: THREE.Group; animations: THREE.AnimationClip[] }): void {
    if (this.disposed || this.model) return;
    const clone = cloneSkinned(loaded.scene);
    clone.scale.setScalar(1.0);
    this.mixer = new THREE.AnimationMixer(clone);
    for (const clip of loaded.animations) {
      this.actions.set(clip.name, this.mixer.clipAction(clip));
    }
    this.model = clone;
    this.group.add(clone);
    this.playClip(this.currentClip, 0);
  }

  prefetch(): void {
    if (this.loadStarted) return;
    this.loadStarted = true;
    const cached = this.assets.getNpcAsset("Lumi");
    if (cached) {
      this.mountLoadedModel(cached);
      return;
    }
    void this.assets
      .ensureNpc("Lumi")
      .then((loaded) => this.mountLoadedModel(loaded))
      .catch(() => {
        // Glow aura remains visible if GLB fails
      });
  }

  getMode(): LumiMode {
    return this.mode;
  }

  isActive(): boolean {
    return this.mode !== "hidden";
  }

  getPosition(): THREE.Vector3 {
    return this.group.position;
  }

  startAwakening(lanternPos: Vec3Tuple, playerPos: THREE.Vector3): void {
    this.prefetch();
    this.mode = "awakening";
    this.awakeningTime = 0;
    this.awakenStart.set(lanternPos[0], lanternPos[1] + 0.35, lanternPos[2]);
    // Rise gently toward Kiro at friendly eye height
    this.tmpDir.subVectors(playerPos, this.awakenStart);
    this.tmpDir.y = 0;
    if (this.tmpDir.lengthSq() > 0.01) {
      this.tmpDir.normalize();
    } else {
      this.tmpDir.set(0, 0, 1);
    }
    this.awakenEnd.set(
      lanternPos[0] + this.tmpDir.x * 1.15,
      lanternPos[1] + 1.48,
      lanternPos[2] + this.tmpDir.z * 1.15,
    );
    this.group.position.copy(this.awakenStart);
    this.group.scale.setScalar(0.82);
    this.auraMat.opacity = 0.28;
    this.group.visible = true;
    this.playClip("Hover", 0.15);
  }

  activateFollowNear(playerPos: THREE.Vector3, playerFacingY: number): void {
    this.prefetch();
    this.mode = "follow";
    this.computeShoulderTarget(playerPos, playerFacingY, this.desiredPos);
    this.group.position.copy(this.desiredPos);
    this.velocity.set(0, 0, 0);
    this.group.visible = true;
    this.playClip("Hover", 0.2);
  }

  setDialogueMode(clip: LumiClipName = "Talk"): void {
    if (this.mode === "hidden") return;
    this.mode = "dialogue";
    this.group.visible = true;
    this.playClip(clip, 0.2);
  }

  resumeFollow(): void {
    if (this.mode === "hidden") return;
    this.mode = "follow";
    this.group.visible = true;
    this.playClip("Hover", 0.25);
  }

  hide(): void {
    this.mode = "hidden";
    this.group.visible = false;
  }

  playClip(clipName: LumiClipName, fadeSeconds = 0.22): void {
    this.currentClip = clipName;
    if (!this.mixer) return;
    const next = this.actions.get(clipName) ?? this.actions.get("Hover") ?? this.actions.values().next().value;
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
    this.lowQuality = profile.tier === "low";
    this.reducedMotion = profile.reducedMotion;
    this.trailPoints.visible = !this.lowQuality && !this.reducedMotion;
    this.desiredLightIntensity =
      profile.tier === "ultra" ? 1.3 : profile.tier === "high" ? 1.0 : 0;
  }

  getDesiredLightIntensity(): number {
    return this.group.visible ? this.desiredLightIntensity : 0;
  }

  getActiveParticleCount(): number {
    return this.group.visible && this.trailPoints.visible ? TRAIL_MOTE_COUNT : 0;
  }

  private computeShoulderTarget(
    playerPos: THREE.Vector3,
    playerFacingY: number,
    out: THREE.Vector3,
  ): void {
    const fwdX = Math.sin(playerFacingY);
    const fwdZ = Math.cos(playerFacingY);
    // Right of Kiro's shoulder, slightly behind so camera view stays unobstructed
    const rightX = -fwdZ;
    const rightZ = fwdX;
    out.set(
      playerPos.x + rightX * 0.92 - fwdX * 0.35,
      playerPos.y + 1.56,
      playerPos.z + rightZ * 0.92 - fwdZ * 0.35,
    );
  }

  update(dt: number, playerPos: THREE.Vector3, playerFacingY: number): void {
    if (this.mode === "hidden") return;

    this.elapsed += this.reducedMotion ? dt * 0.25 : dt;
    const bobY = this.reducedMotion ? 0 : Math.sin(this.elapsed * 2.8) * 0.085;

    if (this.mode === "awakening") {
      // Section 9: Lumi rises slowly from the unsealed lantern, floats unsteadily at first,
      // then brightens warmly and approaches Kiro with relief!
      this.awakeningTime += dt;
      const dur = this.reducedMotion ? 1.15 : 2.35;
      const t = Math.min(1, this.awakeningTime / dur);
      const ease = 1 - Math.pow(1 - t, 3);
      const unsteady = !this.reducedMotion ? (1 - ease) * Math.sin(t * Math.PI * 5.2) * 0.24 : 0;
      const spiral = !this.reducedMotion ? (1 - ease) * 0.36 : 0;
      this.group.position.lerpVectors(this.awakenStart, this.awakenEnd, ease);
      this.group.position.x += Math.cos(t * Math.PI * 2.2) * spiral + unsteady;
      this.group.position.z += Math.sin(t * Math.PI * 2.2) * spiral;
      this.group.position.y += bobY + (t < 0.48 ? Math.sin(t * Math.PI * 6) * 0.06 : 0);

      // Gradually brighten and grow to full radiant strength as Lumi steadies!
      const brighten = Math.max(0, Math.min(1, (t - 0.32) / 0.52));
      this.group.scale.setScalar(0.82 + brighten * 0.18);
      this.auraMat.opacity = 0.28 + brighten * 0.44;
      if (t >= 0.56 && this.currentClip !== "Excited") {
        this.playClip("Excited", 0.24);
      }

      // Face Kiro warmly
      const dx = playerPos.x - this.group.position.x;
      const dz = playerPos.z - this.group.position.z;
      if (dx * dx + dz * dz > 0.001) {
        this.group.rotation.y = Math.atan2(dx, dz);
      }

      if (t >= 1) {
        this.group.scale.setScalar(1.0);
        this.auraMat.opacity = 0.62;
        this.mode = "dialogue";
        this.playClip("Hover", 0.28);
      }
    } else if (this.mode === "dialogue") {
      // Hover smoothly facing Kiro
      const dx = playerPos.x - this.group.position.x;
      const dz = playerPos.z - this.group.position.z;
      if (dx * dx + dz * dz > 0.001) {
        this.group.rotation.y = Math.atan2(dx, dz);
      }
      this.group.position.y += Math.sin(this.elapsed * 2.6) * 0.002;
    } else if (this.mode === "follow") {
      this.computeShoulderTarget(playerPos, playerFacingY, this.desiredPos);
      this.desiredPos.y += bobY;

      const dist = this.group.position.distanceTo(this.desiredPos);
      if (dist > 18) {
        // Safe companion recovery after checkpoint teleport / respawn
        this.group.position.copy(this.desiredPos);
        this.velocity.set(0, 0, 0);
      } else {
        const followRate = 1 - Math.exp(-5.4 * dt);
        const prevX = this.group.position.x;
        const prevZ = this.group.position.z;
        this.group.position.lerp(this.desiredPos, followRate);
        const speed = dt > 0.001 ? Math.hypot(this.group.position.x - prevX, this.group.position.z - prevZ) / dt : 0;

        // Smooth Hover <-> Fly clip selection based on travel speed
        if (speed > 2.1 && this.currentClip !== "Fly") {
          this.playClip("Fly", 0.22);
        } else if (speed < 1.35 && this.currentClip !== "Hover") {
          this.playClip("Hover", 0.28);
        }

        // Face direction of travel when flying, otherwise gently align with Kiro's gaze
        const moveDx = this.desiredPos.x - this.group.position.x;
        const moveDz = this.desiredPos.z - this.group.position.z;
        const targetYaw =
          moveDx * moveDx + moveDz * moveDz > 0.16 ? Math.atan2(moveDx, moveDz) : playerFacingY;
        let diff = targetYaw - this.group.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.group.rotation.y += diff * Math.min(1, dt * 6.5);
      }
    }

    // Pulse gentle aura & orbiting sparkle motes
    const auraScale = 1.08 + (this.reducedMotion ? 0 : Math.sin(this.elapsed * 3.1) * 0.1);
    this.auraSprite.scale.set(auraScale, auraScale, 1);

    if (this.trailPoints.visible) {
      this.trailTimer += dt;
      if (this.trailTimer >= 0.05) {
        this.trailTimer = 0;
        const idx = this.trailWriteIdx % TRAIL_MOTE_COUNT;
        const a = this.elapsed * 2.4 + idx * 0.7;
        const r = 0.22 + (idx % 3) * 0.09;
        this.trailPositions[idx * 3] = Math.cos(a) * r;
        this.trailPositions[idx * 3 + 1] = 0.18 + Math.sin(a * 1.4) * 0.18;
        this.trailPositions[idx * 3 + 2] = Math.sin(a) * r;
        this.trailWriteIdx += 1;
        (this.trailPoints.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
      }
    }

    this.mixer?.update(this.reducedMotion ? dt * 0.35 : dt);
  }

  dispose(): void {
    this.disposed = true;
    this.trailMat.map?.dispose();
    this.mixer?.stopAllAction();
    if (this.model) {
      this.model.traverse((obj) => {
        if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
          (obj as THREE.SkinnedMesh).skeleton?.dispose();
        }
      });
      this.group.remove(this.model);
      this.model = null;
    }
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
    this.ownedTextures.length = 0;
  }
}
