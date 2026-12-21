import * as THREE from "three";
import type { AssetManager } from "../engine/AssetManager";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { QualityProfile } from "../engine/QualityManager";
import type { ExclusionZone, LevelDefinition } from "../types/game";
import { AmbientLifeSystem } from "./AmbientLifeSystem";
import { CheckpointSystem } from "./CheckpointSystem";
import { CollectibleSystem } from "./CollectibleSystem";
import { GrassSystem } from "./GrassSystem";
import { PortalSystem } from "./PortalSystem";
import { SkyAndAtmosphere } from "./SkyAndAtmosphere";
import { enhanceTerrainMaterial, type TerrainShaderUniforms } from "./TerrainShader";
import { VegetationSystem } from "./VegetationSystem";
import { WaterSystem } from "./WaterSystem";

export interface LoadedLevelRuntime {
  definition: LevelDefinition;
  rootGroup: THREE.Group;
  sky: SkyAndAtmosphere;
  vegetation: VegetationSystem;
  grass: GrassSystem;
  water: WaterSystem;
  ambientLife: AmbientLifeSystem;
  collectibles: CollectibleSystem;
  checkpoints: CheckpointSystem;
  portal: PortalSystem;
  colliderTriangles: number;
  getActiveShadowCasters: () => number;
  getActiveParticleCount: () => number;
}

const GRASS_HOST_ASSETS = new Set(["01_Island_Large", "02_Island_Medium", "03_Island_Small"]);

export class LevelManager {
  private current: LoadedLevelRuntime | null = null;
  private readonly scene: THREE.Scene;
  private readonly assets: AssetManager;
  private readonly physics: PhysicsWorld;
  private clonedTerrainMaterials: THREE.Material[] = [];
  private terrainUniforms: TerrainShaderUniforms = {
    uDetailStrength: { value: 1.0 },
    uAoStrength: { value: 1.0 },
  };

  constructor(scene: THREE.Scene, assets: AssetManager, physics: PhysicsWorld) {
    this.scene = scene;
    this.assets = assets;
    this.physics = physics;
  }

  getCurrent(): LoadedLevelRuntime | null {
    return this.current;
  }

  buildLevel(
    definition: LevelDefinition,
    quality: QualityProfile,
    renderer: THREE.WebGLRenderer,
  ): LoadedLevelRuntime {
    this.unload();

    const rootGroup = new THREE.Group();
    rootGroup.name = `Level_${definition.id}_${definition.slug}`;

    this.terrainUniforms.uDetailStrength.value = quality.terrainDetailStrength;
    this.terrainUniforms.uAoStrength.value = quality.ambientOcclusionStrength;

    const sky = new SkyAndAtmosphere(this.scene, definition.sky);
    sky.applyQuality(quality, this.scene, definition.sky);
    sky.syncEnvironmentReflections(renderer, this.scene, quality.envReflections);

    // Build shared enhanced painterly materials per terrain asset type (1 cloned mat per asset, zero leaks!)
    const enhancedMatCache = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    const getEnhancedMat = (mat: THREE.Material): THREE.Material => {
      if (!(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) return mat;
      const existing = enhancedMatCache.get(mat);
      if (existing) return existing;
      const enhanced = enhanceTerrainMaterial(
        mat as THREE.MeshStandardMaterial,
        this.terrainUniforms,
      );
      enhancedMatCache.set(mat, enhanced);
      this.clonedTerrainMaterials.push(enhanced);
      return enhanced;
    };

    let colliderTriangles = 0;
    const grassSurfaces: THREE.Object3D[] = [];
    const exclusions: ExclusionZone[] = [...(definition.grassExclusions ?? [])];

    for (const item of definition.terrain) {
      const env = this.assets.getEnvironmentAsset(item.asset);
      const visual = env.scene.clone(true);
      const scale: [number, number, number] = item.scale ?? [1, 1, 1];
      const rotY = item.rotationY ?? 0;

      visual.name = item.id;
      visual.position.set(...item.position);
      visual.rotation.y = rotY;
      visual.scale.set(...scale);

      visual.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.castShadow = !item.decorativeOnly && quality.shadowsEnabled;
          mesh.receiveShadow = !item.decorativeOnly;
          if (item.asset !== "08_Rope_Bridge") {
            if (Array.isArray(mesh.material)) {
              mesh.material = mesh.material.map((m) => getEnhancedMat(m));
            } else if (mesh.material) {
              mesh.material = getEnhancedMat(mesh.material);
            }
          }
        }
      });

      rootGroup.add(visual);

      // Register valid playable island tops for GPU-instanced procedural grass
      if (!item.decorativeOnly && GRASS_HOST_ASSETS.has(item.asset)) {
        grassSurfaces.push(visual);
      }

      // Auto-exclude bridges, ramps, and cliffs from procedural grass placement
      if (!item.decorativeOnly && item.asset === "08_Rope_Bridge") {
        exclusions.push({ x: item.position[0], z: item.position[2], halfX: 1.5, halfZ: 4.1 });
      } else if (!item.decorativeOnly && item.asset === "04_Ramp") {
        exclusions.push({ x: item.position[0], z: item.position[2], halfX: 1.85, halfZ: 2.9 });
      } else if (!item.decorativeOnly && item.asset === "05_Cliff") {
        exclusions.push({ x: item.position[0], z: item.position[2], radius: 2.3 });
      }

      // Build matching simplified physics collider ONLY (never rendered in normal gameplay)
      if (!item.decorativeOnly && env.colliderScene) {
        colliderTriangles += this.physics.addStaticTrimeshFromGroup(
          env.colliderScene,
          item.position,
          rotY,
          scale,
        );
      }

      // Subtle side guardrails along rope bridges so kids don't slip through ropes
      if (!item.decorativeOnly && item.bridgeGuards && item.asset === "08_Rope_Bridge") {
        const spanHalfX = 1.96 * scale[0];
        const railOffsetZ = 0.66 * scale[2];
        const railY = item.position[1] + 0.65 * scale[1];
        const cosR = Math.cos(rotY);
        const sinR = Math.sin(rotY);
        for (const side of [-1, 1]) {
          const lx = 0;
          const lz = side * railOffsetZ;
          const wx = item.position[0] + lx * cosR + lz * sinR;
          const wz = item.position[2] - lx * sinR + lz * cosR;
          this.physics.addStaticBox(
            [wx, railY, wz],
            [spanHalfX, 0.48 * scale[1], 0.08],
            rotY,
          );
        }
      }
    }

    // Add interactive, collectible & scenic clearings to flora/grass exclusions
    for (const cp of definition.checkpoints) {
      exclusions.push({ x: cp.position[0], z: cp.position[2], radius: 1.28 });
    }
    for (const coin of definition.coins) {
      exclusions.push({ x: coin.position[0], z: coin.position[2], radius: 0.68 });
    }
    for (const tr of definition.trees) {
      if (Math.abs(tr.position[0]) < 12) {
        exclusions.push({ x: tr.position[0], z: tr.position[2], radius: 0.68 * (tr.scale ?? 1) });
      }
    }
    for (const wf of definition.waterfalls ?? []) {
      exclusions.push({ x: wf.position[0], z: wf.position[2], radius: (wf.poolRadius ?? 0.8) + 0.45 });
    }
    exclusions.push({
      x: definition.portal.position[0],
      z: definition.portal.position[2],
      radius: 2.35 * (definition.portal.scale ?? 1),
    });

    const vegetation = new VegetationSystem(
      this.assets.getAllVegetationAssets(),
      this.assets.getEnvironmentAsset("06_Tree_Amber"),
      definition.trees,
      definition.bushes,
      definition.hangingVines ?? [],
      grassSurfaces,
      exclusions,
      definition.portal.position,
      this.physics,
    );
    vegetation.applyQuality(quality);
    rootGroup.add(vegetation.group);

    const grass = new GrassSystem(grassSurfaces, exclusions, definition.sky.sunDirection);
    grass.applyQuality(
      quality,
      definition.sky.fogColor,
      definition.sky.fogNear,
      definition.sky.fogFar,
    );
    rootGroup.add(grass.group);

    const water = new WaterSystem(definition.waterfalls ?? []);
    water.applyQuality(quality);
    rootGroup.add(water.group);

    const ambientLife = new AmbientLifeSystem(definition.trees);
    ambientLife.applyQuality(quality, renderer.getPixelRatio());
    rootGroup.add(ambientLife.group);

    const collectibles = new CollectibleSystem(
      this.assets.getEnvironmentAsset("09_Coin"),
      definition.coins,
    );
    rootGroup.add(collectibles.group);

    const checkpoints = new CheckpointSystem(definition.checkpoints);
    rootGroup.add(checkpoints.group);

    const portal = new PortalSystem(
      this.assets.getEnvironmentAsset("10_Exit_Portal"),
      definition.portal,
      this.physics,
    );
    portal.setSparkleCount(quality.portalSparkles);
    rootGroup.add(portal.group);

    this.scene.add(rootGroup);

    const getActiveShadowCasters = (): number => {
      if (!sky.sunLight.castShadow) return 0;
      let count = 0;
      this.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh && obj.visible && obj.castShadow) {
          count += 1;
        }
      });
      return count;
    };

    const getActiveParticleCount = (): number =>
      ambientLife.getActiveParticleCount() +
      water.getActiveMistCount() +
      portal.getSparkleCount();

    this.current = {
      definition,
      rootGroup,
      sky,
      vegetation,
      grass,
      water,
      ambientLife,
      collectibles,
      checkpoints,
      portal,
      colliderTriangles,
      getActiveShadowCasters,
      getActiveParticleCount,
    };
    return this.current;
  }

  applyQuality(profile: QualityProfile, renderer: THREE.WebGLRenderer): void {
    if (!this.current) return;
    this.terrainUniforms.uDetailStrength.value = profile.terrainDetailStrength;
    this.terrainUniforms.uAoStrength.value = profile.ambientOcclusionStrength;

    this.current.sky.applyQuality(profile, this.scene, this.current.definition.sky);
    this.current.sky.syncEnvironmentReflections(renderer, this.scene, profile.envReflections);
    this.current.vegetation.applyQuality(profile);
    this.current.grass.applyQuality(
      profile,
      this.current.definition.sky.fogColor,
      this.current.definition.sky.fogNear,
      this.current.definition.sky.fogFar,
    );
    this.current.water.applyQuality(profile);
    this.current.ambientLife.applyQuality(profile, renderer.getPixelRatio());
    this.current.portal.setSparkleCount(profile.portalSparkles);

    for (const child of this.current.rootGroup.children) {
      const def = this.current.definition.terrain.find((t) => t.id === child.name);
      if (!def) continue;
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).castShadow = !def.decorativeOnly && profile.shadowsEnabled;
        }
      });
    }
  }

  unload(): void {
    if (!this.current) return;
    this.scene.remove(this.current.rootGroup);
    this.current.sky.dispose(this.scene);
    this.current.vegetation.dispose();
    this.current.grass.dispose();
    this.current.water.dispose();
    this.current.ambientLife.dispose();
    this.current.collectibles.dispose();
    this.current.checkpoints.dispose();
    this.current.portal.dispose();
    for (const mat of this.clonedTerrainMaterials) {
      mat.dispose();
    }
    this.clonedTerrainMaterials = [];
    this.current = null;
  }
}
