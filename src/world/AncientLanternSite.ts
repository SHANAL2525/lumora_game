import * as THREE from "three";
import type { AssetManager } from "../engine/AssetManager";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { QualityProfile } from "../engine/QualityManager";
import type { InteractionPrompt, Vec3Tuple } from "../types/game";
import { createSoftOrbTexture } from "./ParticleTexture";
import { getWillowbrookHeight } from "./WillowbrookTerrain";

const PULSE_MOTE_COUNT = 34;

/**
 * Part 03–04 Focal Landmark: The Monumental Ancient Tree & Forgotten Damaged Lantern.
 * - Sculpted multi-root ancient tree with buttress roots sheltering the mossy clearing hollow
 * - Streams canonical `Ancient_Magical_Lantern.glb` + `Ancient_Magical_Lantern_LOD1.glb` (never mixed with interactive variant)
 * - Places 3 non-collectible `Lantern_Fragment_01..03.glb` decorative debris pieces nearby
 * - Supports readable low-tier turquoise glow, expanding magical pulse wave, and clean handover when Lumi awakens
 */
export class AncientLanternSite {
  readonly group = new THREE.Group();
  readonly lanternWorldPos: THREE.Vector3;
  readonly interactRadius: number;

  private readonly assets: AssetManager;
  private readonly lanternPivot = new THREE.Group();
  private readonly fragmentGroup = new THREE.Group();
  private readonly installedFragments: THREE.Object3D[] = [];
  private readonly trappedSpiritOrb: THREE.Sprite;
  private readonly trappedSpiritMat: THREE.SpriteMaterial;
  private readonly coreGlowSprite: THREE.Sprite;
  private readonly coreGlowMat: THREE.SpriteMaterial;
  private readonly pulseRing: THREE.Mesh;
  private readonly pulseRingMat: THREE.MeshBasicMaterial;
  private readonly finaleGoldenRing: THREE.Mesh;
  private readonly finaleGoldenRingMat: THREE.MeshBasicMaterial;
  private readonly motesPoints: THREE.Points;
  private readonly motesMat: THREE.PointsMaterial;
  private readonly motesBase: Float32Array;
  private desiredLightIntensity = 0;

  private lanternLod0: THREE.Object3D | null = null;
  private lanternLod1: THREE.Object3D | null = null;
  private usingLod1 = false;
  private assetsRequested = false;
  private disposed = false;

  private pulseActive = false;
  private pulseTriggered = false;
  private fragmentsPlacedCount = 0;
  private lumiAwakened = false;
  private pulseWaveTime = -1;
  private finaleBurstTime = -1;
  private elapsed = 0;
  private reducedMotion = false;
  private lowQuality = false;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  constructor(
    trunkPosition: Vec3Tuple,
    lanternPosition: Vec3Tuple,
    interactRadius: number,
    assets: AssetManager,
    physics: PhysicsWorld,
  ) {
    this.group.name = "AncientLanternClearingSite";
    this.assets = assets;
    this.lanternWorldPos = new THREE.Vector3(...lanternPosition);
    this.interactRadius = interactRadius;

    // 1. Build sculpted monumental Ancient Tree + mossy root hollow + Owl perch boulder
    this.buildAncientTree(trunkPosition, physics);

    // 2. Mount lantern pivot nestled gently in the front roots hollow
    this.lanternPivot.name = "ForgottenLanternPivot";
    this.lanternPivot.position.copy(this.lanternWorldPos);
    this.lanternPivot.position.y += 0.1;
    // Slight weathered tilt as if resting in moss for many seasons
    this.lanternPivot.rotation.set(0.14, 0.42, -0.18);
    this.group.add(this.lanternPivot);

    this.fragmentGroup.name = "LanternVisualDebris";
    this.fragmentGroup.position.copy(this.lanternWorldPos);
    this.group.add(this.fragmentGroup);

    // 3. Always-readable soft turquoise glow aura (clear even on Low without bloom!)
    const glowTex = this.createRadialGlowTexture();
    this.ownedTextures.push(glowTex);
    this.coreGlowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: "#63f2ff",
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.coreGlowSprite = new THREE.Sprite(this.coreGlowMat);
    this.coreGlowSprite.position.set(
      this.lanternWorldPos.x,
      this.lanternWorldPos.y + 0.48,
      this.lanternWorldPos.z,
    );
    this.coreGlowSprite.scale.set(1.5, 1.5, 1);
    this.group.add(this.coreGlowSprite);
    this.ownedMaterials.push(this.coreGlowMat);

    // Tiny trapped blue spirit spark fluttering softly inside the broken ancient lantern until freed!
    this.trappedSpiritMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: "#a8fbff",
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.trappedSpiritOrb = new THREE.Sprite(this.trappedSpiritMat);
    this.trappedSpiritOrb.position.set(
      this.lanternWorldPos.x,
      this.lanternWorldPos.y + 0.52,
      this.lanternWorldPos.z,
    );
    this.trappedSpiritOrb.scale.set(0.42, 0.42, 1);
    this.group.add(this.trappedSpiritOrb);
    this.ownedMaterials.push(this.trappedSpiritMat);

    // 4. Dramatic expanding magical pulse ring when Kiro touches the crystal
    const ringGeo = new THREE.RingGeometry(0.42, 0.72, 36);
    ringGeo.rotateX(-Math.PI / 2);
    this.pulseRingMat = new THREE.MeshBasicMaterial({
      color: "#7bf6ff",
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.pulseRing = new THREE.Mesh(ringGeo, this.pulseRingMat);
    this.pulseRing.position.set(
      this.lanternWorldPos.x,
      this.lanternWorldPos.y + 0.14,
      this.lanternWorldPos.z,
    );
    this.pulseRing.visible = false;
    this.group.add(this.pulseRing);

    // 4b. Golden-turquoise finale bloom ring when Lumi emerges!
    const goldRingGeo = new THREE.RingGeometry(0.45, 1.05, 40);
    goldRingGeo.rotateX(-Math.PI / 2);
    this.finaleGoldenRingMat = new THREE.MeshBasicMaterial({
      color: "#ffd878",
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.finaleGoldenRing = new THREE.Mesh(goldRingGeo, this.finaleGoldenRingMat);
    this.finaleGoldenRing.position.set(
      this.lanternWorldPos.x,
      this.lanternWorldPos.y + 0.16,
      this.lanternWorldPos.z,
    );
    this.finaleGoldenRing.visible = false;
    this.group.add(this.finaleGoldenRing);
    this.ownedGeometries.push(ringGeo, goldRingGeo);
    this.ownedMaterials.push(this.pulseRingMat, this.finaleGoldenRingMat);

    // 5. Rising magical turquoise motes around the lantern
    const mPos = new Float32Array(PULSE_MOTE_COUNT * 3);
    this.motesBase = new Float32Array(PULSE_MOTE_COUNT * 3);
    for (let i = 0; i < PULSE_MOTE_COUNT; i++) {
      const a = (i / PULSE_MOTE_COUNT) * Math.PI * 2;
      const r = 0.25 + (i % 5) * 0.22;
      const y = 0.15 + (i / PULSE_MOTE_COUNT) * 2.1;
      this.motesBase[i * 3] = Math.cos(a) * r;
      this.motesBase[i * 3 + 1] = y;
      this.motesBase[i * 3 + 2] = Math.sin(a) * r;
      mPos[i * 3] = this.lanternWorldPos.x + this.motesBase[i * 3];
      mPos[i * 3 + 1] = this.lanternWorldPos.y + y;
      mPos[i * 3 + 2] = this.lanternWorldPos.z + this.motesBase[i * 3 + 2];
    }
    const motesGeo = new THREE.BufferGeometry();
    motesGeo.setAttribute("position", new THREE.BufferAttribute(mPos, 3));
    this.motesMat = new THREE.PointsMaterial({
      map: createSoftOrbTexture("rgba(230,255,255,1)", "rgba(100,240,255,0.55)", "rgba(50,190,220,0)"),
      color: "#80f6ff",
      size: 0.24,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.motesPoints = new THREE.Points(motesGeo, this.motesMat);
    this.motesPoints.frustumCulled = false;
    this.group.add(this.motesPoints);
    this.ownedGeometries.push(motesGeo);
    this.ownedMaterials.push(this.motesMat);

    // Mount preloaded lantern GLBs immediately (or stream asynchronously if not yet cached)
    this.ensureAssetsLoaded();
  }

  private buildAncientTree(trunkPos: Vec3Tuple, physics: PhysicsWorld): void {
    const [tx, ty, tz] = trunkPos;
    const tree = new THREE.Group();
    tree.name = "AncientLanternTree";
    tree.position.set(tx, ty, tz);

    const barkMat = new THREE.MeshStandardMaterial({
      color: "#4a382b",
      roughness: 0.94,
      metalness: 0.02,
      flatShading: true,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: "#3d6642",
      roughness: 0.92,
      metalness: 0.0,
      flatShading: true,
    });
    const canopyDeepMat = new THREE.MeshStandardMaterial({
      color: "#2b5b3c",
      roughness: 0.86,
      metalness: 0.02,
      flatShading: true,
    });
    const canopyLitMat = new THREE.MeshStandardMaterial({
      color: "#467d4c",
      roughness: 0.84,
      metalness: 0.02,
      flatShading: true,
    });
    const rockMat = new THREE.MeshStandardMaterial({
      color: "#5f696b",
      roughness: 0.92,
      flatShading: true,
    });
    this.ownedMaterials.push(barkMat, mossMat, canopyDeepMat, canopyLitMat, rockMat);

    // Monumental gnarled trunk
    const trunkGeo = new THREE.CylinderGeometry(1.55, 2.75, 11.5, 9);
    const trunk = new THREE.Mesh(trunkGeo, barkMat);
    trunk.position.y = 5.4;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    tree.add(trunk);

    // Sculpted arching buttress roots framing the lantern hollow at +Z
    const rootGeo = new THREE.CylinderGeometry(0.36, 0.72, 4.8, 7);
    const rootSpecs: [number, number, number, number, number, number][] = [
      [-1.75, 1.05, 2.35, 0.62, -0.35, 0.42],
      [1.75, 1.05, 2.35, 0.62, 0.35, -0.42],
      [-2.85, 0.95, 0.3, 0.15, -1.25, 0.68],
      [2.85, 0.95, 0.4, 0.15, 1.25, -0.68],
      [-1.6, 1.0, -2.3, -0.6, 0.3, 0.35],
      [1.6, 1.0, -2.2, -0.58, -0.3, -0.35],
    ];
    for (const [rx, ry, rz, rotX, rotY, rotZ] of rootSpecs) {
      const root = new THREE.Mesh(rootGeo, barkMat);
      root.position.set(rx, ry, rz);
      root.rotation.set(rotX, rotY, rotZ);
      root.castShadow = true;
      root.receiveShadow = true;
      tree.add(root);
    }

    // Thick primary boughs reaching out over the clearing
    const boughGeo = new THREE.CylinderGeometry(0.45, 0.9, 6.2, 7);
    const boughs: [number, number, number, number, number][] = [
      [-2.2, 9.6, 1.6, 0.55, 0.65],
      [2.4, 9.8, 1.4, 0.52, -0.62],
      [0.2, 10.6, -2.2, -0.58, 0.08],
      [-2.6, 9.2, -1.5, -0.42, 0.78],
      [2.6, 9.4, -1.4, -0.44, -0.75],
    ];
    for (const [bx, by, bz, rx, rz] of boughs) {
      const bough = new THREE.Mesh(boughGeo, barkMat);
      bough.position.set(bx, by, bz);
      bough.rotation.set(rx, 0, rz);
      bough.castShadow = true;
      bough.receiveShadow = true;
      tree.add(bough);
    }

    // Lush layered monumental canopy clusters (allows golden dawn sunbeam through onto the lantern!)
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);
    const canopyPuffs: [number, number, number, number, number, number, boolean][] = [
      [0, 14.2, -0.6, 5.2, 3.0, 4.8, false],
      [-4.2, 12.2, 2.2, 3.8, 2.3, 3.6, true],
      [4.4, 12.4, 2.0, 3.9, 2.4, 3.7, true],
      [-4.6, 11.8, -2.5, 4.1, 2.5, 3.8, false],
      [4.5, 11.9, -2.4, 4.0, 2.5, 3.9, false],
      [0.2, 13.0, 3.4, 3.5, 2.0, 3.1, true],
      [-0.4, 12.6, -4.2, 4.4, 2.6, 3.8, false],
    ];
    for (const [cx, cy, cz, sx, sy, sz, lit] of canopyPuffs) {
      const puff = new THREE.Mesh(puffGeo, lit ? canopyLitMat : canopyDeepMat);
      puff.position.set(cx, cy, cz);
      puff.scale.set(sx, sy, sz);
      puff.castShadow = true;
      puff.receiveShadow = true;
      tree.add(puff);
    }

    // Soft mossy stone cradle right beneath the lantern hollow
    const cradleGeo = new THREE.CylinderGeometry(1.1, 1.38, 0.24, 9);
    const cradle = new THREE.Mesh(cradleGeo, mossMat);
    cradle.position.set(0, 0.08, 3.8);
    cradle.receiveShadow = true;
    tree.add(cradle);

    // Mossy woodland root boulder at (4.5, y, -83.4) giving the perched Woodland Owl a natural grounded spot!
    const owlRockX = 4.5 - tx;
    const owlRockZ = -83.4 - tz;
    const owlRockY = getWillowbrookHeight(4.5, -83.4) - ty;
    const owlRockGeo = new THREE.DodecahedronGeometry(1.15, 0);
    const owlRock = new THREE.Mesh(owlRockGeo, rockMat);
    owlRock.position.set(owlRockX, owlRockY + 0.56, owlRockZ);
    owlRock.scale.set(1.15, 0.92, 1.05);
    owlRock.castShadow = true;
    owlRock.receiveShadow = true;
    tree.add(owlRock);

    const owlMoss = new THREE.Mesh(owlRockGeo, mossMat);
    owlMoss.position.set(owlRockX, owlRockY + 1.02, owlRockZ);
    owlMoss.scale.set(0.88, 0.24, 0.84);
    tree.add(owlMoss);

    this.ownedGeometries.push(trunkGeo, rootGeo, boughGeo, puffGeo, cradleGeo, owlRockGeo);
    this.group.add(tree);

    // Solid colliders for trunk + owl boulder (keeps hollow approach cleanly walkable!)
    physics.addStaticCapsule([tx, ty + 3.0, tz], 2.25, 3.0);
    physics.addStaticCapsule([tx - 2.3, ty + 0.9, tz + 2.0], 0.85, 0.8);
    physics.addStaticCapsule([tx + 2.3, ty + 0.9, tz + 2.0], 0.85, 0.8);
    physics.addStaticCapsule([4.5, getWillowbrookHeight(4.5, -83.4) + 0.65, -83.4], 1.15, 0.6);
  }

  private mountLanternModels(
    lod0Scene: THREE.Group,
    lod1Scene: THREE.Group,
    f1Scene: THREE.Group,
    f2Scene: THREE.Group,
    f3Scene: THREE.Group,
  ): void {
    if (this.disposed || this.lanternLod0) return;

    const m0 = lod0Scene.clone(true);
    m0.scale.setScalar(1.18);
    this.lanternPivot.add(m0);
    this.lanternLod0 = m0;

    const m1 = lod1Scene.clone(true);
    m1.scale.setScalar(1.18);
    m1.visible = false;
    this.lanternPivot.add(m1);
    this.lanternLod1 = m1;

    // 3 recovered Light Fragments visibly mount into the broken lantern housing one by one!
    const fragSlots: [THREE.Group, number, number, number, number][] = [
      [f1Scene, -0.22, 0.44, 0.14, 0.35],
      [f2Scene, 0.22, 0.46, 0.14, -0.45],
      [f3Scene, 0.0, 0.56, -0.18, 1.55],
    ];
    this.installedFragments.length = 0;
    for (const [src, fx, fy, fz, rot] of fragSlots) {
      const clone = src.clone(true);
      clone.position.set(fx, fy, fz);
      clone.rotation.set(0.18, rot, 0.12);
      clone.scale.setScalar(1.08);
      clone.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
          if (mat && mat.isMeshStandardMaterial) {
            const cm = mat.clone();
            cm.emissive.set("#6af4ff");
            cm.emissiveIntensity = 1.65;
            (o as THREE.Mesh).material = cm;
            this.ownedMaterials.push(cm);
          }
        }
      });
      clone.visible = false;
      this.fragmentGroup.add(clone);
      this.installedFragments.push(clone);
    }

    this.syncLanternVisibility();
  }

  private ensureAssetsLoaded(): void {
    if (this.assetsRequested) return;
    this.assetsRequested = true;

    const c0 = this.assets.getQuestAsset("Ancient_Magical_Lantern");
    const c1 = this.assets.getQuestAsset("Ancient_Magical_Lantern_LOD1");
    const cf1 = this.assets.getQuestAsset("Lantern_Fragment_01");
    const cf2 = this.assets.getQuestAsset("Lantern_Fragment_02");
    const cf3 = this.assets.getQuestAsset("Lantern_Fragment_03");
    if (c0 && c1 && cf1 && cf2 && cf3) {
      this.mountLanternModels(c0.scene, c1.scene, cf1.scene, cf2.scene, cf3.scene);
      return;
    }

    void Promise.all([
      this.assets.ensureQuestAsset("Ancient_Magical_Lantern"),
      this.assets.ensureQuestAsset("Ancient_Magical_Lantern_LOD1"),
      this.assets.ensureQuestAsset("Lantern_Fragment_01"),
      this.assets.ensureQuestAsset("Lantern_Fragment_02"),
      this.assets.ensureQuestAsset("Lantern_Fragment_03"),
    ])
      .then(([lod0, lod1, f1, f2, f3]) => {
        this.mountLanternModels(lod0.scene, lod1.scene, f1.scene, f2.scene, f3.scene);
      })
      .catch(() => {
        // Non-fatal; glow aura remains visible
      });
  }

  private createRadialGlowTexture(): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext("2d");
    if (ctx) {
      const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
      g.addColorStop(0, "rgba(220,255,255,0.95)");
      g.addColorStop(0.35, "rgba(92,238,255,0.58)");
      g.addColorStop(1, "rgba(40,180,220,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  syncStoryState(
    pulseTriggered: boolean,
    lumiAwakened: boolean,
    _lumiRescueRequested = false,
    fragmentsPlacedCount = 0,
  ): void {
    this.pulseTriggered = pulseTriggered;
    this.fragmentsPlacedCount = fragmentsPlacedCount;
    this.lumiAwakened = lumiAwakened;
    this.syncLanternVisibility();
  }

  private syncLanternVisibility(): void {
    // Physical damaged lantern frame remains damaged for Mara in Mission 02 (carried to Rowan's table once freed);
    // recovered crystal pieces illuminate inside it as Kiro installs them 1 -> 2 -> 3!
    const stillAtTree = !this.lumiAwakened;
    const showResidue = stillAtTree || this.finaleBurstTime >= 0;
    this.lanternPivot.visible = stillAtTree;
    this.trappedSpiritOrb.visible = stillAtTree;
    this.coreGlowSprite.visible = showResidue;
    this.motesPoints.visible = !this.lowQuality && showResidue;
    for (let i = 0; i < this.installedFragments.length; i++) {
      this.installedFragments[i].visible = stillAtTree && i < this.fragmentsPlacedCount;
    }
    this.coreGlowMat.opacity = this.lumiAwakened
      ? 0.24
      : this.fragmentsPlacedCount > 0
        ? 0.62 + this.fragmentsPlacedCount * 0.12
        : this.pulseTriggered
          ? 0.72
          : 0.48;
  }

  triggerPulse(): void {
    this.pulseTriggered = true;
    this.pulseActive = true;
    this.pulseWaveTime = 0;
    this.pulseRing.visible = !this.reducedMotion;
    this.syncLanternVisibility();
  }

  /** Dramatic turquoise + golden restoration burst illuminating nearby grass & flowers when Lumi emerges! */
  triggerFinaleReleaseBurst(): void {
    this.pulseActive = true;
    this.pulseWaveTime = 0;
    this.finaleBurstTime = 0;
    this.pulseRing.visible = !this.reducedMotion;
    this.finaleGoldenRing.visible = !this.reducedMotion;
    this.motesMat.color.set("#ffe69a");
    this.syncLanternVisibility();
  }

  applyQuality(profile: QualityProfile): void {
    this.lowQuality = profile.tier === "low";
    this.reducedMotion = profile.reducedMotion;
    this.motesPoints.visible = !this.lowQuality && (!this.lumiAwakened || this.finaleBurstTime >= 0);
    this.updateLightIntensity();
  }

  private updateLightIntensity(): void {
    if (this.lowQuality) {
      this.desiredLightIntensity = 0;
      return;
    }
    if (this.finaleBurstTime >= 0 && this.finaleBurstTime < 3.0) {
      this.desiredLightIntensity = 3.6;
      return;
    }
    this.desiredLightIntensity = this.lumiAwakened
      ? 0.45
      : this.fragmentsPlacedCount > 0
        ? 1.65 + this.fragmentsPlacedCount * 0.55
        : this.pulseTriggered
          ? 1.9
          : 1.15;
  }

  getDesiredLightIntensity(): number {
    return this.desiredLightIntensity;
  }

  getActiveParticleCount(): number {
    return this.motesPoints.visible ? PULSE_MOTE_COUNT : 0;
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    clearingEntered: boolean,
    lumiRescueRequested: boolean,
    fragmentsFoundCount: number,
    fragmentsPlacedCount: number,
    lumiAwakened: boolean,
    interactPressed: boolean,
    interactKeyLabel: string,
    onInteractTrappedLumi: () => void,
    onCheckInOrPlaceFragments: () => void,
  ): InteractionPrompt | null {
    this.elapsed += this.reducedMotion ? dt * 0.2 : dt;
    this.fragmentsPlacedCount = fragmentsPlacedCount;

    // LOD0 <-> LOD1 swap on canonical lantern with hysteresis
    if (this.lanternLod0 && this.lanternLod1 && this.lanternPivot.visible) {
      const distSq = cameraPos.distanceToSquared(this.lanternWorldPos);
      if (!this.usingLod1 && distSq > 10.5 * 10.5) {
        this.usingLod1 = true;
        this.lanternLod0.visible = false;
        this.lanternLod1.visible = true;
      } else if (this.usingLod1 && distSq < 7.5 * 7.5) {
        this.usingLod1 = false;
        this.lanternLod0.visible = true;
        this.lanternLod1.visible = false;
      }
    }

    // Gentle breathing crystal glow + anxious fluttering trapped Lumi spark inside the broken lantern!
    const baseScale = lumiAwakened
      ? 0.95
      : 1.38 + fragmentsPlacedCount * 0.38 + (lumiRescueRequested ? 0.16 : 0);
    const pulseOsc = this.reducedMotion ? 0 : Math.sin(this.elapsed * 2.6) * 0.16;
    this.coreGlowSprite.scale.set(baseScale + pulseOsc, baseScale + pulseOsc, 1);

    if (this.trappedSpiritOrb.visible) {
      const flutterX = Math.sin(this.elapsed * 3.1) * 0.08;
      const flutterY = Math.sin(this.elapsed * 4.4) * 0.07;
      const flutterZ = Math.cos(this.elapsed * 2.7) * 0.07;
      this.trappedSpiritOrb.position.set(
        this.lanternWorldPos.x + flutterX,
        this.lanternWorldPos.y + 0.54 + flutterY,
        this.lanternWorldPos.z + flutterZ,
      );
      const orbS = 0.36 + fragmentsPlacedCount * 0.07 + Math.sin(this.elapsed * 5.2) * 0.05;
      this.trappedSpiritOrb.scale.set(orbS, orbS, 1);
    }

    // Expanding magical ring pulse animation
    if (this.pulseActive && this.pulseWaveTime >= 0) {
      this.pulseWaveTime += dt;
      const t = this.pulseWaveTime / 1.45;
      if (t >= 1) {
        this.pulseActive = false;
        this.pulseWaveTime = -1;
        this.pulseRing.visible = false;
      } else {
        const s = 1 + t * 11.5;
        this.pulseRing.scale.set(s, 1, s);
        this.pulseRingMat.opacity = (1 - t) * 0.78;
      }
    }

    // Golden-turquoise finale light wave illuminating the clearing when Lumi is freed!
    if (this.finaleBurstTime >= 0) {
      this.finaleBurstTime += dt;
      const ft = this.finaleBurstTime / 2.6;
      if (ft >= 1) {
        this.finaleBurstTime = -1;
        this.finaleGoldenRing.visible = false;
        this.motesMat.color.set("#8cf5ff");
        this.syncLanternVisibility();
      } else {
        const s = 1 + ft * 18.0;
        this.finaleGoldenRing.scale.set(s, 1, s);
        this.finaleGoldenRingMat.opacity = (1 - ft) * 0.85;
      }
    }

    // Rising lantern motes
    if (this.motesPoints.visible) {
      const posAttr = this.motesPoints.geometry.getAttribute("position") as THREE.BufferAttribute;
      const speed = this.finaleBurstTime >= 0 ? 1.1 : lumiRescueRequested && !lumiAwakened ? 0.58 : 0.35;
      for (let i = 0; i < PULSE_MOTE_COUNT; i++) {
        const bx = this.motesBase[i * 3];
        const by = this.motesBase[i * 3 + 1];
        const bz = this.motesBase[i * 3 + 2];
        const rot = this.elapsed * 0.5 + i * 0.3;
        const c = Math.cos(rot);
        const s = Math.sin(rot);
        const yLoop = 0.2 + ((by + this.elapsed * speed) % 2.4);
        posAttr.setXYZ(
          i,
          this.lanternWorldPos.x + (bx * c - bz * s),
          this.lanternWorldPos.y + yLoop,
          this.lanternWorldPos.z + (bx * s + bz * c),
        );
      }
      posAttr.needsUpdate = true;
    }

    this.updateLightIntensity();

    // Context-sensitive interaction prompt (strictly gated by story prerequisites!)
    if (!clearingEntered || lumiAwakened) return null;

    const dx = playerPos.x - this.lanternWorldPos.x;
    const dz = playerPos.z - this.lanternWorldPos.z;
    if (dx * dx + dz * dz <= this.interactRadius * this.interactRadius) {
      if (!lumiRescueRequested) {
        if (interactPressed) onInteractTrappedLumi();
        return {
          label: "Examine Damaged Lantern",
          actionHint: interactKeyLabel,
          kind: "lantern",
        };
      }
      const readyToPlace = fragmentsFoundCount > fragmentsPlacedCount;
      if (interactPressed) onCheckInOrPlaceFragments();
      if (readyToPlace && fragmentsPlacedCount === 2 && fragmentsFoundCount >= 3) {
        return {
          label: "Place Final Light Fragment & Free Lumi",
          actionHint: interactKeyLabel,
          kind: "lumi",
        };
      }
      if (readyToPlace) {
        return {
          label: `Place Light Fragment into Lantern (${fragmentsPlacedCount + 1}/3)`,
          actionHint: interactKeyLabel,
          kind: "lantern",
        };
      }
      return {
        label: `Speak with Trapped Lumi (${fragmentsFoundCount}/3 Fragments)`,
        actionHint: interactKeyLabel,
        kind: "lumi",
      };
    }

    return null;
  }

  dispose(): void {
    this.disposed = true;
    this.motesMat.map?.dispose();
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
    this.ownedTextures.length = 0;
  }
}
