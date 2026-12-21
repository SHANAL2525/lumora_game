import * as THREE from "three";
import type { QualityProfile } from "../engine/QualityManager";
import type { InteractionPrompt, Vec3Tuple } from "../types/game";
import { createSoftOrbTexture } from "./ParticleTexture";

const SPARK_COUNT = 20;

export interface VillageLanternCallbacks {
  onBeforeRowanExamine: () => void;
  onInvestigateExtinguished: () => void;
  onCollectReflector: () => void;
  onRestoreLantern: () => void;
}

/**
 * Mission 01 Opening Environmental Story Puzzle ("The Morning the Light Changed"):
 * - Operates directly on Willowbrook Square's ordinary `Willowbrook_Street_Lantern` beside the old well
 *   (completely distinct from Lumi's Ancient Magical Lantern in the northern woods!).
 * - Before restoration:
 *   1. Clones & dims the lantern's glass emissive material so the lantern visibly stands dark after the storm.
 *   2. Shows storm-blown twigs wedged into the lantern hood + scattered storm leaves around its base.
 *   3. Places the lantern's loose polished brass reflector cap nearby on the square cobblestones by the well.
 * - Restoration sequence:
 *   - Objective 03: Inspect the darkened lantern -> discover twigs & missing brass reflector cap.
 *   - Objective 04A: Pick up the storm-blown brass reflector cap near the village well.
 *   - Objective 04B: Return to the lantern -> clear twigs, snap the reflector cap onto the hood,
 *     and warmly ignite the lantern glass, ground light pool, pooled warm light & celebratory golden sparks!
 */
export class VillageLanternPuzzle {
  readonly group = new THREE.Group();
  readonly lanternPosition: THREE.Vector3;
  readonly reflectorPosition: THREE.Vector3;

  private readonly lanternHeadPos: THREE.Vector3;
  private readonly glassMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly twigCluster: THREE.Group;
  private readonly mountedReflector: THREE.Group;
  private readonly groundReflector: THREE.Group;
  private readonly reflectorRingMat: THREE.MeshBasicMaterial;
  private readonly lanternRingMat: THREE.MeshBasicMaterial;
  private readonly lanternRingMesh: THREE.Mesh;
  private readonly reflectorRingMesh: THREE.Mesh;

  // Celebratory warm golden sparks when restored (pooled, 0 draw calls when idle!)
  private readonly sparks: THREE.Points;
  private readonly sparkPosAttr: THREE.BufferAttribute;
  private readonly sparkMat: THREE.PointsMaterial;
  private readonly sparkSeeds: Float32Array;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  private restored = false;
  private reflectorFound = false;
  private lightLerp = 0;
  private sparkBurstAge = -1;
  private elapsed = 0;
  private reducedMotion = false;
  private lowQuality = false;

  private readonly interactRadiusSq = 3.1 * 3.1;
  private readonly reflectorRadiusSq = 2.6 * 2.6;

  constructor(
    lanternObject: THREE.Object3D,
    lanternWorldPos: Vec3Tuple,
    lanternRotationY: number,
    reflectorWorldPos: Vec3Tuple,
  ) {
    this.group.name = "VillageSquareExtinguishedLanternPuzzle";
    this.lanternPosition = new THREE.Vector3(...lanternWorldPos);
    this.reflectorPosition = new THREE.Vector3(...reflectorWorldPos);
    this.lanternHeadPos = new THREE.Vector3();

    // Compute exact world-space bounding box of the lantern's glowing glass housing (millimeter-accurate flush fit!)
    lanternObject.updateMatrixWorld(true);
    const glassBox = new THREE.Box3();
    const meshBox = new THREE.Box3();

    // 1. Clone ONLY the emissive glass material(s) on this one street lantern so other village lamps stay lit!
    lanternObject.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      let replaced = false;
      const nextMats = mats.map((m) => {
        if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const std = m as THREE.MeshStandardMaterial;
          const isGlow =
            std.name.toLowerCase().includes("emissive") ||
            std.name.toLowerCase().includes("window") ||
            std.name.toLowerCase().includes("glass") ||
            std.emissive.r + std.emissive.g + std.emissive.b > 0.35;
          if (isGlow) {
            const cloned = std.clone();
            cloned.color.set("#444c58");
            cloned.emissive.set("#28303b");
            cloned.emissiveIntensity = 0.06;
            cloned.roughness = 0.55;
            this.glassMaterials.push(cloned);
            this.ownedMaterials.push(cloned);
            replaced = true;
            return cloned;
          }
        }
        return m;
      });
      if (replaced) {
        mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
        meshBox.setFromObject(mesh);
        glassBox.union(meshBox);
      }
    });

    if (!glassBox.isEmpty()) {
      glassBox.getCenter(this.lanternHeadPos);
    } else {
      const headOffX = Math.sin(lanternRotationY) * 0.54;
      const headOffZ = Math.cos(lanternRotationY) * 0.54;
      this.lanternHeadPos.set(
        this.lanternPosition.x + headOffX,
        this.lanternPosition.y + 1.92,
        this.lanternPosition.z + headOffZ,
      );
    }
    const hoodTopY = !glassBox.isEmpty() ? glassBox.max.y + 0.14 : this.lanternHeadPos.y + 0.24;

    // 2. Storm-blown twig & leaf debris tangled directly around the darkened lantern hood
    this.twigCluster = new THREE.Group();
    this.twigCluster.position.set(this.lanternHeadPos.x, hoodTopY - 0.1, this.lanternHeadPos.z);
    const twigMat = new THREE.MeshStandardMaterial({
      color: "#4a3626",
      roughness: 0.94,
      flatShading: true,
    });
    const leafMat = new THREE.MeshStandardMaterial({
      color: "#6e4e2d",
      roughness: 0.9,
      flatShading: true,
    });
    this.ownedMaterials.push(twigMat, leafMat);

    const twigGeo = new THREE.CylinderGeometry(0.018, 0.032, 0.62, 5);
    const leafGeo = new THREE.DodecahedronGeometry(0.09, 0);
    this.ownedGeometries.push(twigGeo, leafGeo);

    const twigSpecs: [number, number, number, number, number, number][] = [
      [0.08, 0.24, 0.04, 0.45, 0.3, 1.1],
      [-0.09, 0.28, -0.05, -0.35, 0.8, -0.95],
      [0.02, 0.14, 0.14, 1.15, 0.2, 0.4],
      [-0.05, 0.05, -0.14, -1.0, 0.6, 0.55],
    ];
    for (const [tx, ty, tz, rx, ry, rz] of twigSpecs) {
      const t = new THREE.Mesh(twigGeo, twigMat);
      t.position.set(tx, ty, tz);
      t.rotation.set(rx, ry, rz);
      this.twigCluster.add(t);
    }
    for (const [lx, ly, lz, sc] of [
      [0.14, 0.3, 0.06, 1.0],
      [-0.12, 0.26, -0.04, 0.9],
      [0.04, 0.34, -0.08, 0.85],
    ]) {
      const lf = new THREE.Mesh(leafGeo, leafMat);
      lf.position.set(lx, ly, lz);
      lf.scale.set(sc * 1.25, sc * 0.55, sc);
      this.twigCluster.add(lf);
    }
    this.group.add(this.twigCluster);

    // 3. Brass Reflector Cap (shared visual design: on ground before pickup -> on lantern hood after restore!)
    const brassMat = new THREE.MeshStandardMaterial({
      color: "#e2b24e",
      emissive: "#6b4814",
      emissiveIntensity: 0.38,
      metalness: 0.62,
      roughness: 0.32,
      flatShading: true,
    });
    const lensMat = new THREE.MeshStandardMaterial({
      color: "#fff2c6",
      emissive: "#ffca6e",
      emissiveIntensity: 0.72,
      metalness: 0.25,
      roughness: 0.22,
    });
    this.ownedMaterials.push(brassMat, lensMat);

    const buildReflectorMesh = (scale: number): THREE.Group => {
      const g = new THREE.Group();
      const dishGeo = new THREE.CylinderGeometry(0.16 * scale, 0.26 * scale, 0.1 * scale, 8);
      const finialGeo = new THREE.OctahedronGeometry(0.08 * scale, 0);
      const rimGeo = new THREE.TorusGeometry(0.22 * scale, 0.025 * scale, 6, 12);
      rimGeo.rotateX(Math.PI / 2);
      this.ownedGeometries.push(dishGeo, finialGeo, rimGeo);

      const dish = new THREE.Mesh(dishGeo, brassMat);
      dish.position.y = 0.05 * scale;
      dish.castShadow = true;
      g.add(dish);

      const rim = new THREE.Mesh(rimGeo, lensMat);
      rim.position.y = 0.02 * scale;
      g.add(rim);

      const finial = new THREE.Mesh(finialGeo, lensMat);
      finial.position.y = 0.14 * scale;
      g.add(finial);
      return g;
    };

    // Mounted crown reflector sitting flush atop the lantern hood peak (hidden until restored)
    this.mountedReflector = buildReflectorMesh(0.86);
    this.mountedReflector.position.set(
      this.lanternHeadPos.x,
      hoodTopY + 0.08,
      this.lanternHeadPos.z,
    );
    this.mountedReflector.visible = false;
    this.group.add(this.mountedReflector);

    // Fallen brass reflector resting visibly on the square cobblestones near the well
    this.groundReflector = buildReflectorMesh(1.32);
    this.groundReflector.position.set(
      this.reflectorPosition.x,
      this.reflectorPosition.y + 0.04,
      this.reflectorPosition.z,
    );
    this.groundReflector.rotation.set(0.28, 0.65, -0.22);
    this.group.add(this.groundReflector);

    // 4. Subtle readable ground focus rings (only shown when the relevant objective is active!)
    const ringGeo = new THREE.RingGeometry(0.55, 0.72, 28);
    ringGeo.rotateX(-Math.PI / 2);
    this.ownedGeometries.push(ringGeo);

    this.lanternRingMat = new THREE.MeshBasicMaterial({
      color: "#ffd57a",
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.lanternRingMesh = new THREE.Mesh(ringGeo, this.lanternRingMat);
    this.lanternRingMesh.position.set(
      this.lanternPosition.x,
      this.lanternPosition.y + 0.05,
      this.lanternPosition.z,
    );
    this.lanternRingMesh.visible = false;
    this.group.add(this.lanternRingMesh);
    this.ownedMaterials.push(this.lanternRingMat);

    this.reflectorRingMat = new THREE.MeshBasicMaterial({
      color: "#ffdf88",
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.reflectorRingMesh = new THREE.Mesh(ringGeo, this.reflectorRingMat);
    this.reflectorRingMesh.position.set(
      this.reflectorPosition.x,
      this.reflectorPosition.y + 0.05,
      this.reflectorPosition.z,
    );
    this.reflectorRingMesh.visible = false;
    this.group.add(this.reflectorRingMesh);
    this.ownedMaterials.push(this.reflectorRingMat);

    // 5. Celebratory warm amber spark burst on restoration (pooled, 0 draw cost when idle)
    const sparkBuf = new Float32Array(SPARK_COUNT * 3);
    this.sparkSeeds = new Float32Array(SPARK_COUNT * 3);
    for (let i = 0; i < SPARK_COUNT; i++) {
      const ang = (i / SPARK_COUNT) * Math.PI * 2 + (i % 3) * 0.25;
      const spd = 0.45 + (i % 5) * 0.22;
      const lift = 0.65 + (i % 4) * 0.32;
      this.sparkSeeds[i * 3] = Math.cos(ang) * spd;
      this.sparkSeeds[i * 3 + 1] = lift;
      this.sparkSeeds[i * 3 + 2] = Math.sin(ang) * spd;
      sparkBuf[i * 3] = this.lanternHeadPos.x;
      sparkBuf[i * 3 + 1] = this.lanternHeadPos.y;
      sparkBuf[i * 3 + 2] = this.lanternHeadPos.z;
    }
    const sparkGeo = new THREE.BufferGeometry();
    this.sparkPosAttr = new THREE.BufferAttribute(sparkBuf, 3);
    sparkGeo.setAttribute("position", this.sparkPosAttr);
    this.sparkMat = new THREE.PointsMaterial({
      map: createSoftOrbTexture("rgba(255,248,215,1)", "rgba(255,190,85,0.62)", "rgba(255,140,40,0)"),
      color: "#ffd074",
      size: 0.28,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sparks = new THREE.Points(sparkGeo, this.sparkMat);
    this.sparks.visible = false;
    this.sparks.frustumCulled = false;
    this.group.add(this.sparks);
    this.ownedGeometries.push(sparkGeo);
    this.ownedMaterials.push(this.sparkMat);
  }

  getHeadPosition(): THREE.Vector3 {
    return this.lanternHeadPos;
  }

  /** Normalized 0..1 glow progress for syncing ground light-pool decal & pooled PointLight smoothly! */
  getLightFactor(): number {
    return this.lightLerp;
  }

  applyQuality(profile: QualityProfile): void {
    this.reducedMotion = profile.reducedMotion;
    this.lowQuality = profile.tier === "low";
  }

  syncState(reflectorFound: boolean, restored: boolean, instant = false): void {
    this.reflectorFound = reflectorFound;
    this.restored = restored;
    this.twigCluster.visible = !restored;
    this.mountedReflector.visible = restored;
    this.groundReflector.visible = !reflectorFound && !restored;
    if (instant) {
      this.lightLerp = restored ? 1 : 0;
      this.applyGlassGlow(this.lightLerp);
    }
  }

  triggerRestoreCelebration(): void {
    this.syncState(true, true, false);
    this.sparkBurstAge = 0;
    this.sparks.visible = !this.lowQuality;
  }

  private applyGlassGlow(t: number): void {
    const k = Math.max(0, Math.min(1, t));
    for (const mat of this.glassMaterials) {
      mat.color.setRGB(
        THREE.MathUtils.lerp(0.27, 1.0, k),
        THREE.MathUtils.lerp(0.3, 0.86, k),
        THREE.MathUtils.lerp(0.35, 0.58, k),
      );
      mat.emissive.setRGB(
        THREE.MathUtils.lerp(0.16, 1.0, k),
        THREE.MathUtils.lerp(0.19, 0.67, k),
        THREE.MathUtils.lerp(0.23, 0.28, k),
      );
      mat.emissiveIntensity = THREE.MathUtils.lerp(0.06, 2.2, k);
      mat.roughness = THREE.MathUtils.lerp(0.55, 0.24, k);
    }
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    rowanMorningSpoken: boolean,
    lanternInvestigated: boolean,
    reflectorFound: boolean,
    lanternRestored: boolean,
    interactPressed: boolean,
    interactKeyLabel: string,
    callbacks: VillageLanternCallbacks,
  ): InteractionPrompt | null {
    this.elapsed += dt;

    if (reflectorFound !== this.reflectorFound || lanternRestored !== this.restored) {
      this.syncState(reflectorFound, lanternRestored, false);
    }

    // Smoothly warm up lantern glass when restored (cozy golden bloom)
    const targetGlow = this.restored ? 1 : 0;
    if (Math.abs(this.lightLerp - targetGlow) > 0.002) {
      const rate = this.restored ? 2.8 : 6.0;
      this.lightLerp += (targetGlow - this.lightLerp) * Math.min(1, rate * dt);
      this.applyGlassGlow(this.lightLerp);
    }

    // Celebratory floating warmth sparks on restoration
    if (this.sparkBurstAge >= 0 && this.sparks.visible) {
      this.sparkBurstAge += dt;
      const dur = 2.1;
      if (this.sparkBurstAge >= dur) {
        this.sparkBurstAge = -1;
        this.sparks.visible = false;
      } else {
        const u = this.sparkBurstAge / dur;
        this.sparkMat.opacity = Math.sin(u * Math.PI) * 0.92;
        for (let i = 0; i < SPARK_COUNT; i++) {
          const sx = this.sparkSeeds[i * 3];
          const sy = this.sparkSeeds[i * 3 + 1];
          const sz = this.sparkSeeds[i * 3 + 2];
          const swirl = this.reducedMotion ? 0 : Math.sin(this.elapsed * 3.5 + i) * 0.12 * u;
          this.sparkPosAttr.setXYZ(
            i,
            this.lanternHeadPos.x + sx * u + swirl,
            this.lanternHeadPos.y + sy * u * 1.15 - u * u * 0.15,
            this.lanternHeadPos.z + sz * u,
          );
        }
        this.sparkPosAttr.needsUpdate = true;
      }
    }

    // Gentle subtle visual cue on the fallen brass reflector once investigated
    const showReflectorCue = lanternInvestigated && !reflectorFound && !lanternRestored;
    this.reflectorRingMesh.visible = showReflectorCue;
    if (showReflectorCue) {
      const pulse = this.reducedMotion ? 0.55 : 0.4 + 0.35 * Math.sin(this.elapsed * 3.2);
      this.reflectorRingMat.opacity = pulse;
      this.reflectorRingMesh.scale.setScalar(0.92 + pulse * 0.16);
      if (!this.reducedMotion) {
        this.groundReflector.rotation.y += dt * 0.55;
      }
    }

    // Subtle visual cue on the darkened square lantern when it's the active objective
    const showLanternCue =
      !lanternRestored &&
      ((rowanMorningSpoken && !lanternInvestigated) || reflectorFound);
    this.lanternRingMesh.visible = showLanternCue;
    if (showLanternCue) {
      const pulse = this.reducedMotion ? 0.5 : 0.32 + 0.32 * Math.sin(this.elapsed * 2.6);
      this.lanternRingMat.opacity = pulse;
      this.lanternRingMesh.scale.setScalar(0.95 + pulse * 0.14);
    }

    // Interaction check 1: Fallen Brass Reflector Cap near the well
    if (showReflectorCue) {
      const rdx = playerPos.x - this.reflectorPosition.x;
      const rdz = playerPos.z - this.reflectorPosition.z;
      if (rdx * rdx + rdz * rdz <= this.reflectorRadiusSq) {
        if (interactPressed) {
          this.reflectorFound = true;
          this.groundReflector.visible = false;
          this.reflectorRingMesh.visible = false;
          callbacks.onCollectReflector();
        }
        return {
          label: "Pick Up Brass Reflector Cap",
          actionHint: interactKeyLabel,
          kind: "village_lantern",
        };
      }
    }

    // Interaction check 2: Extinguished Square Village Lantern
    if (!lanternRestored) {
      const ldx = playerPos.x - this.lanternPosition.x;
      const ldz = playerPos.z - this.lanternPosition.z;
      if (ldx * ldx + ldz * ldz <= this.interactRadiusSq) {
        if (!rowanMorningSpoken) {
          if (interactPressed) {
            callbacks.onBeforeRowanExamine();
          }
          return {
            label: "Examine Extinguished Lantern",
            actionHint: interactKeyLabel,
            kind: "village_lantern",
          };
        }
        if (!lanternInvestigated) {
          if (interactPressed) {
            callbacks.onInvestigateExtinguished();
          }
          return {
            label: "Investigate Extinguished Lantern",
            actionHint: interactKeyLabel,
            kind: "village_lantern",
          };
        }
        if (reflectorFound) {
          if (interactPressed) {
            callbacks.onRestoreLantern();
          }
          return {
            label: "Clear Twigs & Fit Reflector",
            actionHint: interactKeyLabel,
            kind: "village_lantern",
          };
        }
        return {
          label: "Missing Brass Reflector Cap (Check near Well)",
          actionHint: "!",
          kind: "village_lantern",
        };
      }
    }

    return null;
  }

  getActiveParticleCount(): number {
    return this.sparks.visible ? SPARK_COUNT : 0;
  }

  dispose(): void {
    this.sparkMat.map?.dispose();
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
    this.glassMaterials.length = 0;
  }
}
