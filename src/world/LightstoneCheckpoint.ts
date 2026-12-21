import * as THREE from "three";
import { APLUS_CHECKPOINT_LOGO } from "../config/assetRegistry";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { QualityProfile } from "../engine/QualityManager";
import type { InteractionPrompt, Vec3Tuple } from "../types/game";
import { createSoftOrbTexture } from "./ParticleTexture";

export interface LightstoneConfig {
  id: string;
  name: string;
  position: Vec3Tuple;
  spawnOffset: Vec3Tuple;
  facingY: number;
  /** True for Part 01's established village outskirts recovery anchor (not a newly earned story reward). */
  isStarterAnchor: boolean;
  /** Optional: true for the Village Square Lightstone before Part 06 unlocks activation. */
  startsDormant?: boolean;
}

const PARTICLE_COUNT = 18;

/**
 * Reusable A Plus TV Branded Lightstone Checkpoint Prefab.
 *
 * Strictly preserves the supplied AplusIcon artwork:
 * - Exact silhouette, crisp white outline, blue/orange/yellow colors, aspect ratio & real alpha
 * - Upright Y-axis camera-facing billboard (never mirrored from reverse side, never upside down)
 * - Un-tonemapped color-calibrated plane (< bloom threshold) so brand colors stay authentic
 * - Sits gracefully above a low-poly weathered mossy stone pedestal with restrained carved runes
 * - Respects Low tier (no dynamic light / no particles) and Reduced Motion (static emblem)
 */
export class LightstoneCheckpoint {
  readonly id: string;
  readonly name: string;
  readonly isStarterAnchor: boolean;
  readonly group = new THREE.Group();
  readonly worldPosition: THREE.Vector3;
  readonly spawnPosition: THREE.Vector3;
  readonly facingY: number;

  private readonly logoMesh: THREE.Mesh;
  private readonly logoMaterial: THREE.MeshBasicMaterial;
  private readonly runeRingMat: THREE.MeshBasicMaterial;
  private readonly pulseRingMesh: THREE.Mesh;
  private readonly pulseRingMat: THREE.MeshBasicMaterial;
  private readonly runeBandMat: THREE.MeshStandardMaterial;
  private readonly motesPoints: THREE.Points;
  private readonly motesMat: THREE.PointsMaterial;
  private readonly motesBase: Float32Array;
  private desiredLightIntensity = 0;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  private activated: boolean;
  private dormant: boolean;
  private elapsed = 0;
  private pulseTime = -1;
  private interactCooldown = 0;
  private reducedMotion = false;
  private lowQuality = false;

  private readonly baseLogoY = 1.9;
  private readonly tmpDir = new THREE.Vector3();

  constructor(
    config: LightstoneConfig,
    brandLogoTexture: THREE.Texture,
    physics: PhysicsWorld,
  ) {
    this.id = config.id;
    this.name = config.name;
    this.isStarterAnchor = config.isStarterAnchor;
    this.activated = config.isStarterAnchor;
    this.dormant = Boolean(config.startsDormant);
    this.facingY = config.facingY;

    this.worldPosition = new THREE.Vector3(...config.position);
    this.spawnPosition = new THREE.Vector3(
      config.position[0] + config.spawnOffset[0],
      config.position[1] + config.spawnOffset[1],
      config.position[2] + config.spawnOffset[2],
    );

    this.group.name = `Lightstone_${config.id}`;
    this.group.position.copy(this.worldPosition);

    // 1. Weathered mossy granite pedestal (low-poly faceted stone tiers, clean grounding)
    const stoneMat = new THREE.MeshStandardMaterial({
      color: "#6b7376",
      roughness: 0.9,
      metalness: 0.04,
      flatShading: true,
    });
    const darkStoneMat = new THREE.MeshStandardMaterial({
      color: "#4a5358",
      roughness: 0.92,
      metalness: 0.05,
      flatShading: true,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: "#426345",
      roughness: 0.94,
      metalness: 0.0,
      flatShading: true,
    });
    this.runeBandMat = new THREE.MeshStandardMaterial({
      color: "#57c8c4",
      emissive: "#48c9c7",
      emissiveIntensity: this.activated ? 0.85 : 0.35,
      roughness: 0.38,
      metalness: 0.15,
    });
    this.ownedMaterials.push(stoneMat, darkStoneMat, mossMat, this.runeBandMat);

    // Flagstone ground plinth
    const basePlinthGeo = new THREE.CylinderGeometry(1.08, 1.24, 0.2, 8);
    const basePlinth = new THREE.Mesh(basePlinthGeo, darkStoneMat);
    basePlinth.position.y = 0.09;
    basePlinth.receiveShadow = true;
    this.group.add(basePlinth);
    this.ownedGeometries.push(basePlinthGeo);

    // Mid stepped altar block
    const midStepGeo = new THREE.CylinderGeometry(0.68, 0.82, 0.24, 8);
    const midStep = new THREE.Mesh(midStepGeo, stoneMat);
    midStep.position.y = 0.29;
    midStep.castShadow = true;
    midStep.receiveShadow = true;
    this.group.add(midStep);
    this.ownedGeometries.push(midStepGeo);

    // Carved tapered stone pillar
    const pillarGeo = new THREE.CylinderGeometry(0.38, 0.5, 0.72, 6);
    const pillar = new THREE.Mesh(pillarGeo, stoneMat);
    pillar.position.y = 0.74;
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    this.group.add(pillar);
    this.ownedGeometries.push(pillarGeo);

    // Restrained ancient rune band inlaid around upper pillar
    const runeBandGeo = new THREE.CylinderGeometry(0.415, 0.435, 0.12, 6);
    const runeBand = new THREE.Mesh(runeBandGeo, this.runeBandMat);
    runeBand.position.y = 0.88;
    this.group.add(runeBand);
    this.ownedGeometries.push(runeBandGeo);

    // Stone cap & mossy shoulders
    const capGeo = new THREE.CylinderGeometry(0.48, 0.4, 0.16, 6);
    const cap = new THREE.Mesh(capGeo, darkStoneMat);
    cap.position.y = 1.12;
    cap.castShadow = true;
    cap.receiveShadow = true;
    this.group.add(cap);
    this.ownedGeometries.push(capGeo);

    const mossGeo = new THREE.DodecahedronGeometry(0.24, 0);
    const mossOffsets: [number, number, number, number][] = [
      [0.44, 0.24, 0.36, 1.0],
      [-0.48, 0.22, -0.28, 0.88],
      [-0.24, 1.15, 0.28, 0.55],
      [0.32, 0.46, -0.34, 0.72],
    ];
    for (const [mx, my, mz, ms] of mossOffsets) {
      const m = new THREE.Mesh(mossGeo, mossMat);
      m.position.set(mx, my, mz);
      m.scale.set(ms * 1.1, ms * 0.48, ms * 0.95);
      m.rotation.y = mx * 3.1;
      m.receiveShadow = true;
      this.group.add(m);
    }
    this.ownedGeometries.push(mossGeo);

    // Soft etched ground ring around the stone
    const ringGeo = new THREE.RingGeometry(1.18, 1.32, 32);
    ringGeo.rotateX(-Math.PI / 2);
    this.runeRingMat = new THREE.MeshBasicMaterial({
      color: "#6ad9d4",
      transparent: true,
      opacity: this.activated ? 0.45 : 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ringMesh = new THREE.Mesh(ringGeo, this.runeRingMat);
    ringMesh.position.y = 0.04;
    this.group.add(ringMesh);
    this.ownedGeometries.push(ringGeo);
    this.ownedMaterials.push(this.runeRingMat);

    // Expanding activation feedback ring (hidden until triggered)
    const pulseGeo = new THREE.RingGeometry(0.92, 1.12, 32);
    pulseGeo.rotateX(-Math.PI / 2);
    this.pulseRingMat = new THREE.MeshBasicMaterial({
      color: "#8ff2eb",
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.pulseRingMesh = new THREE.Mesh(pulseGeo, this.pulseRingMat);
    this.pulseRingMesh.position.y = 0.08;
    this.pulseRingMesh.visible = false;
    this.group.add(this.pulseRingMesh);
    this.ownedGeometries.push(pulseGeo);
    this.ownedMaterials.push(this.pulseRingMat);

    // 2. Exact A Plus TV Brand Emblem — upright camera-facing billboard plane
    // Aspect matches 940x1024 exact supplied file. toneMapped: false keeps true brand colors crisp & legible.
    const logoHeight = 0.94;
    const logoWidth = logoHeight * APLUS_CHECKPOINT_LOGO.aspect;
    const logoGeo = new THREE.PlaneGeometry(logoWidth, logoHeight);
    this.logoMaterial = new THREE.MeshBasicMaterial({
      map: brandLogoTexture,
      color: new THREE.Color(0.95, 0.95, 0.95), // stays below bloom threshold so outline never blurs
      transparent: true,
      alphaTest: 0.04,
      side: THREE.FrontSide, // always rotated upright toward camera -> never mirrored!
      toneMapped: false,
      fog: true,
    });
    this.logoMesh = new THREE.Mesh(logoGeo, this.logoMaterial);
    this.logoMesh.name = "APlusLightstoneEmblem";
    this.logoMesh.position.y = this.baseLogoY;
    this.logoMesh.castShadow = false;
    this.logoMesh.receiveShadow = false;
    this.logoMesh.renderOrder = 3;
    this.group.add(this.logoMesh);
    this.ownedGeometries.push(logoGeo);
    this.ownedMaterials.push(this.logoMaterial);

    // 3. Restrained rising ambient motes (hidden on Low & dampened on Reduced Motion)
    const motePositions = new Float32Array(PARTICLE_COUNT * 3);
    this.motesBase = new Float32Array(PARTICLE_COUNT * 3);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const angle = (i / PARTICLE_COUNT) * Math.PI * 2;
      const radius = 0.45 + (i % 4) * 0.14;
      const y = 0.65 + (i / PARTICLE_COUNT) * 1.65;
      this.motesBase[i * 3] = Math.cos(angle) * radius;
      this.motesBase[i * 3 + 1] = y;
      this.motesBase[i * 3 + 2] = Math.sin(angle) * radius;
      motePositions[i * 3] = this.motesBase[i * 3];
      motePositions[i * 3 + 1] = y;
      motePositions[i * 3 + 2] = this.motesBase[i * 3 + 2];
    }
    const motesGeo = new THREE.BufferGeometry();
    motesGeo.setAttribute("position", new THREE.BufferAttribute(motePositions, 3));
    this.motesMat = new THREE.PointsMaterial({
      map: createSoftOrbTexture("rgba(230,255,255,1)", "rgba(130,238,235,0.55)", "rgba(80,210,210,0)"),
      color: "#8cebe6",
      size: 0.2,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.motesPoints = new THREE.Points(motesGeo, this.motesMat);
    this.motesPoints.frustumCulled = true;
    this.group.add(this.motesPoints);
    this.ownedGeometries.push(motesGeo);
    this.ownedMaterials.push(this.motesMat);

    // 4. Simple static physics cylinder around the stone pedestal base
    physics.addStaticCapsule(
      [config.position[0], config.position[1] + 0.55, config.position[2]],
      0.56,
      0.32,
    );
  }

  setDormant(dormant: boolean): void {
    this.dormant = dormant;
    this.syncVisualState();
  }

  private syncVisualState(): void {
    if (this.dormant) {
      this.runeBandMat.emissiveIntensity = 0.08;
      this.runeRingMat.opacity = 0.1;
      this.logoMaterial.opacity = 0.52;
      this.motesPoints.visible = false;
      this.desiredLightIntensity = 0;
    } else {
      this.runeBandMat.emissiveIntensity = this.activated ? 1.05 : 0.45;
      this.runeRingMat.opacity = this.activated ? 0.56 : 0.3;
      this.logoMaterial.opacity = 1.0;
      this.motesPoints.visible = !this.lowQuality && !this.reducedMotion;
    }
  }

  applyQuality(profile: QualityProfile): void {
    this.lowQuality = profile.tier === "low";
    this.reducedMotion = profile.reducedMotion;
    this.syncVisualState();
    this.desiredLightIntensity =
      !this.dormant && (profile.tier === "high" || profile.tier === "ultra")
        ? this.activated
          ? 0.95
          : 0.48
        : 0;
  }

  getDesiredLightIntensity(): number {
    return this.dormant ? 0 : this.desiredLightIntensity;
  }

  triggerActivationFeedback(): void {
    this.dormant = false;
    this.activated = true;
    this.syncVisualState();
    if (!this.reducedMotion) {
      this.pulseTime = 0;
      this.pulseRingMesh.visible = true;
    }
  }

  getActiveParticleCount(): number {
    return this.motesPoints.visible ? PARTICLE_COUNT : 0;
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    interactPressed: boolean,
    interactKeyLabel: string,
    onInteractSave: (cp: LightstoneCheckpoint) => void,
  ): InteractionPrompt | null {
    this.elapsed += dt;
    if (this.interactCooldown > 0) {
      this.interactCooldown = Math.max(0, this.interactCooldown - dt);
    }

    // Upright Y-axis camera-facing rotation — always shows front, never mirrors or tilts awkwardly
    this.tmpDir.set(
      cameraPos.x - this.worldPosition.x,
      0,
      cameraPos.z - this.worldPosition.z,
    );
    if (this.tmpDir.lengthSq() > 0.0001) {
      this.logoMesh.rotation.y = Math.atan2(this.tmpDir.x, this.tmpDir.z);
    }

    if (this.reducedMotion) {
      this.logoMesh.position.y = this.baseLogoY;
    } else {
      this.logoMesh.position.y = this.baseLogoY + Math.sin(this.elapsed * 1.9) * 0.055;
    }

    // Update ambient rising motes (orbit pedestal gently; never distort logo)
    if (this.motesPoints.visible) {
      const posAttr = this.motesPoints.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const bx = this.motesBase[i * 3];
        const by = this.motesBase[i * 3 + 1];
        const bz = this.motesBase[i * 3 + 2];
        const rot = this.elapsed * 0.42 + i * 0.25;
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        const yLoop = 0.55 + ((by + this.elapsed * 0.36) % 1.85);
        posAttr.setXYZ(i, bx * cosR - bz * sinR, yLoop, bx * sinR + bz * cosR);
      }
      posAttr.needsUpdate = true;
    }

    // Expanding confirmation ring animation
    if (this.pulseTime >= 0) {
      this.pulseTime += dt;
      const t = this.pulseTime / 0.95;
      if (t >= 1) {
        this.pulseTime = -1;
        this.pulseRingMesh.visible = false;
      } else {
        const s = 1 + t * 2.1;
        this.pulseRingMesh.scale.set(s, 1, s);
        this.pulseRingMat.opacity = (1 - t) * 0.62;
      }
    }

    const dx = playerPos.x - this.worldPosition.x;
    const dz = playerPos.z - this.worldPosition.z;
    const distSq = dx * dx + dz * dz;

    if (distSq <= 2.9 * 2.9) {
      if (this.dormant) {
        return {
          label: `${this.name} · Dormant (Speak with Elder Rowan & study the map first)`,
          actionHint: "•",
          kind: "boundary",
        };
      }
      if (interactPressed && this.interactCooldown <= 0) {
        this.interactCooldown = 1.6;
        onInteractSave(this);
      }
      return {
        label: this.isStarterAnchor
          ? `${this.name} · Save Here`
          : this.activated
            ? `${this.name} · Save Here`
            : `Activate ${this.name}`,
        actionHint: interactKeyLabel,
        kind: "checkpoint",
      };
    }

    return null;
  }

  dispose(): void {
    this.motesMat.map?.dispose();
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
  }
}
