import * as THREE from "three";
import type { LoadedEnvironmentAsset, LoadedVegetationAsset } from "../engine/AssetManager";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { QualityProfile } from "../engine/QualityManager";
import type {
  BushVarietyKey,
  ExclusionZone,
  FlowerVarietyKey,
  GroundPlantVarietyKey,
  MushroomVarietyKey,
  PropInstancePlacement,
  TreeVarietyKey,
  VegetationAssetKey,
  VinePlacement,
} from "../types/game";
import {
  createFoliageWindUniforms,
  createWindFoliageMaterial,
  type FoliageTwilightOptions,
  type FoliageWindUniforms,
} from "./TerrainShader";

export interface VegetationSystemOptions {
  twilight?: FoliageTwilightOptions;
  billboardTint?: string;
  speciesTints?: Partial<Record<VegetationAssetKey, string>>;
  playableBounds?: { maxAbsX: number; minZ: number };
  /** Optional 0..1 ecological clustering bias (favors village road shoulders, fences & cottage yards). */
  roadEdgeBias?: (x: number, z: number) => number;
}

interface TreeSlot {
  position: THREE.Vector3;
  rotationY: number;
  scale: number;
  nearMatrix: THREE.Matrix4;
  isBillboard: boolean;
}

interface TreeSpeciesBatch {
  variety: TreeVarietyKey;
  nearMesh: THREE.InstancedMesh;
  nearMat: THREE.MeshStandardMaterial;
  billboardMesh: THREE.InstancedMesh;
  billboardMat: THREE.MeshBasicMaterial;
  billboardOwnedTex: THREE.CanvasTexture | null;
  slots: TreeSlot[];
}

interface FloraSpeciesBatch {
  key: VegetationAssetKey;
  category: "bush" | "flower" | "mushroom" | "plant" | "vine";
  mesh: THREE.InstancedMesh;
  material: THREE.MeshStandardMaterial;
  uniforms: FoliageWindUniforms;
  ownsMaterial: boolean;
  center: THREE.Vector3;
  radius: number;
  fadeEnd: number;
  totalCount: number;
  activeCount: number;
}

interface SurfaceTriangle {
  a: THREE.Vector3;
  b: THREE.Vector3;
  c: THREE.Vector3;
  area: number;
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const FLOWER_KEYS: FlowerVarietyKey[] = [
  "Flower_Daisy",
  "Flower_Sunburst",
  "Flower_Lavender",
  "Flower_Azure",
];
const MUSHROOM_KEYS: MushroomVarietyKey[] = [
  "Mushroom_Red",
  "Mushroom_Golden",
  "Mushroom_Amethyst",
  "Mushroom_Cluster",
];
const GROUND_PLANT_KEYS: GroundPlantVarietyKey[] = [
  "Plant_Fern",
  "Plant_Broadleaf",
  "Plant_Grass_Tuft",
];
const BUSH_KEYS: BushVarietyKey[] = ["Bush_Emerald", "Bush_Berry", "Bush_Blossom"];

/**
 * Complete GPU-instanced Vegetation Pack manager for LUMORA.
 * Integrates all 20 GLB models + 5 transparent tree billboard impostors from Lumora_Vegetation_Pack:
 * - 5 distinct tree varieties (+ legacy Amber Tree fallback) with yaw-only billboard LOD & hysteresis
 * - 3 bush varieties with root-anchored wind sway
 * - 4 colorful 3D flower varieties, 4 mushroom varieties, ferns, broadleaf & 3D grass tufts spawned
 *   in natural ecological clusters strictly on valid island crowns away from paths/bridges/coins
 * - Top-anchored hanging vines draping off floating island cliff rims
 * - Quality-dependent density slicing (High = rich, Medium = reduced, Low = minimal + billboards)
 */
export class VegetationSystem {
  readonly group = new THREE.Group();

  private readonly treeBatches: TreeSpeciesBatch[] = [];
  private readonly floraBatches: FloraSpeciesBatch[] = [];
  private readonly treeWindUniforms: FoliageWindUniforms;
  private readonly options?: VegetationSystemOptions;
  private treeShadowMesh: THREE.InstancedMesh | null = null;
  private treeShadowTex: THREE.CanvasTexture | null = null;

  private treeLodDist = 36;
  private reducedMotion = false;
  private lodRefreshAccum = 1;
  private treeLodInitialized = false;
  private lastLodCamX = Number.NaN;
  private lastLodCamY = Number.NaN;
  private lastLodCamZ = Number.NaN;
  private lastInstancedTrees = 0;
  private lastBillboardTrees = 0;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly hiddenMat = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(
    vegAssets: Map<VegetationAssetKey, LoadedVegetationAsset>,
    legacyTreeAsset: LoadedEnvironmentAsset | null,
    trees: PropInstancePlacement[],
    bushes: PropInstancePlacement[],
    vines: VinePlacement[],
    grassSurfaces: THREE.Object3D[],
    exclusions: ExclusionZone[],
    portalPos: [number, number, number],
    physics: PhysicsWorld,
    shadowBoundsRadius = 12,
    options?: VegetationSystemOptions,
  ) {
    this.group.name = "VegetationSystem";
    this.options = options;
    this.treeWindUniforms = createFoliageWindUniforms(0.7, 2.6, 0.11, 140, 180);

    this.buildTrees(vegAssets, legacyTreeAsset, trees, physics, shadowBoundsRadius);
    this.buildBushes(vegAssets, bushes);
    this.buildNaturalFloraClusters(vegAssets, grassSurfaces, exclusions, trees, portalPos);
    this.buildHangingVines(vegAssets, vines);
  }

  private buildTrees(
    vegAssets: Map<VegetationAssetKey, LoadedVegetationAsset>,
    legacyTreeAsset: LoadedEnvironmentAsset | null,
    placements: PropInstancePlacement[],
    physics: PhysicsWorld,
    shadowBoundsRadius: number,
  ): void {
    const byVariety = new Map<TreeVarietyKey, PropInstancePlacement[]>();
    const defaultCycle: TreeVarietyKey[] = [
      "Tree_Emerald",
      "Tree_Blossom",
      "Tree_Golden_Umbrella",
      "Tree_Cloudpine",
      "Tree_Moonwillow",
    ];

    placements.forEach((p, idx) => {
      const v = (p.variety as TreeVarietyKey | undefined) ?? defaultCycle[idx % defaultCycle.length];
      const list = byVariety.get(v) ?? [];
      list.push(p);
      byVariety.set(v, list);
    });

    // Grounded contact shadow discs under playable-zone trees (1 shared draw call)
    const minPlayZ = this.options?.playableBounds?.minZ ?? -65;
    const playableTrees = placements.filter(
      (p) => Math.abs(p.position[0]) < shadowBoundsRadius && p.position[2] > minPlayZ,
    );
    if (playableTrees.length > 0) {
      this.treeShadowTex = this.createSoftShadowDiscTexture();
      const sGeo = new THREE.PlaneGeometry(2.35, 2.35);
      sGeo.rotateX(-Math.PI / 2);
      const sMat = new THREE.MeshBasicMaterial({
        map: this.treeShadowTex,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      this.treeShadowMesh = new THREE.InstancedMesh(sGeo, sMat, playableTrees.length);
      playableTrees.forEach((p, idx) => {
        const sc = p.scale ?? 1;
        this.tmpPos.set(p.position[0], p.position[1] + 0.065, p.position[2]);
        this.tmpQuat.identity();
        this.tmpScale.setScalar(sc);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.treeShadowMesh!.setMatrixAt(idx, this.tmpMat);
      });
      this.treeShadowMesh.instanceMatrix.needsUpdate = true;
      this.group.add(this.treeShadowMesh);
    }

    for (const [variety, list] of byVariety.entries()) {
      let geometry: THREE.BufferGeometry | null = null;
      let baseMat: THREE.MeshStandardMaterial | null = null;
      let bbTex: THREE.Texture | null = null;
      let bbOwnedTex: THREE.CanvasTexture | null = null;
      let bbWidth = 2.64;
      let bbHeight = 3.5;
      let bbCenterY = 1.62;

      if (variety === "06_Tree_Amber") {
        if (!legacyTreeAsset) continue;
        geometry = legacyTreeAsset.primaryGeometry;
        baseMat = (
          Array.isArray(legacyTreeAsset.primaryMaterial)
            ? legacyTreeAsset.primaryMaterial[0]
            : legacyTreeAsset.primaryMaterial
        ) as THREE.MeshStandardMaterial | null;
        bbOwnedTex = this.createFallbackTreeBillboardTexture();
        bbTex = bbOwnedTex;
      } else {
        const asset = vegAssets.get(variety);
        if (!asset?.primaryGeometry || !asset.primaryMaterial) continue;
        geometry = asset.primaryGeometry;
        baseMat = asset.primaryMaterial;
        if (asset.billboardTexture && asset.billboardSpec) {
          bbTex = asset.billboardTexture;
          bbWidth = asset.billboardSpec.width;
          bbHeight = asset.billboardSpec.height;
          bbCenterY = asset.billboardSpec.centerY;
        } else {
          bbOwnedTex = this.createFallbackTreeBillboardTexture();
          bbTex = bbOwnedTex;
        }
      }

      if (!geometry || !baseMat) continue;

      const nearMat = createWindFoliageMaterial(
        baseMat,
        this.treeWindUniforms,
        `tree-${variety}`,
        "bottom",
        3.1,
        this.options?.twilight,
      );
      const spTint = this.options?.speciesTints?.[variety as VegetationAssetKey];
      if (spTint) {
        nearMat.color.multiply(new THREE.Color(spTint));
      }
      const nearMesh = new THREE.InstancedMesh(geometry, nearMat, list.length);
      nearMesh.castShadow = true;
      nearMesh.receiveShadow = true;
      nearMesh.frustumCulled = false;

      const bbGeo = new THREE.PlaneGeometry(bbWidth, bbHeight);
      bbGeo.translate(0, bbCenterY, 0);
      const bbMat = new THREE.MeshBasicMaterial({
        map: bbTex,
        color: this.options?.billboardTint ?? "#ffffff",
        alphaTest: 0.45,
        side: THREE.DoubleSide,
      });
      const billboardMesh = new THREE.InstancedMesh(bbGeo, bbMat, list.length);
      billboardMesh.castShadow = false;
      billboardMesh.receiveShadow = false;
      billboardMesh.frustumCulled = false;

      const slots: TreeSlot[] = [];
      list.forEach((p, idx) => {
        const scale = p.scale ?? 1;
        const rotY = p.rotationY ?? 0;
        const pos = new THREE.Vector3(...p.position);
        const nearMatrix = new THREE.Matrix4();
        this.tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rotY);
        this.tmpScale.setScalar(scale);
        nearMatrix.compose(pos, this.tmpQuat, this.tmpScale);

        slots.push({ position: pos, rotationY: rotY, scale, nearMatrix, isBillboard: false });
        nearMesh.setMatrixAt(idx, nearMatrix);
        billboardMesh.setMatrixAt(idx, this.hiddenMat);

        // Simple trunk capsule collider ONLY for reachable playable-zone trees
        if (Math.abs(pos.x) < 12 && pos.z > -65) {
          physics.addStaticCapsule(
            [pos.x, pos.y + 0.9 * scale, pos.z],
            0.24 * scale,
            0.72 * scale,
          );
        }
      });

      nearMesh.instanceMatrix.needsUpdate = true;
      billboardMesh.instanceMatrix.needsUpdate = true;
      this.group.add(nearMesh, billboardMesh);

      this.treeBatches.push({
        variety,
        nearMesh,
        nearMat,
        billboardMesh,
        billboardMat: bbMat,
        billboardOwnedTex: bbOwnedTex,
        slots,
      });
    }
  }

  private buildBushes(
    vegAssets: Map<VegetationAssetKey, LoadedVegetationAsset>,
    placements: PropInstancePlacement[],
  ): void {
    const byVariety = new Map<BushVarietyKey, PropInstancePlacement[]>();
    placements.forEach((p, idx) => {
      const v = (p.variety as BushVarietyKey | undefined) ?? BUSH_KEYS[idx % BUSH_KEYS.length];
      const list = byVariety.get(v) ?? [];
      list.push(p);
      byVariety.set(v, list);
    });

    for (const [variety, list] of byVariety.entries()) {
      const asset = vegAssets.get(variety);
      if (!asset?.primaryGeometry || !asset.primaryMaterial || list.length === 0) continue;

      const uniforms = createFoliageWindUniforms(0.06, 0.72, 0.06, 48, 76);
      const mat = createWindFoliageMaterial(
        asset.primaryMaterial,
        uniforms,
        `bush-${variety}`,
        "bottom",
        0.82,
        this.options?.twilight
          ? {
              ...this.options.twilight,
              rimStrength: (this.options.twilight.rimStrength ?? 0.65) * 0.72,
              baseDarken: 0.78,
              instanceColorVariation: 0.1,
            }
          : undefined,
      );
      const spTint = this.options?.speciesTints?.[variety];
      if (spTint) {
        mat.color.multiply(new THREE.Color(spTint));
      }
      const mesh = new THREE.InstancedMesh(asset.primaryGeometry, mat, list.length);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      const bBox = new THREE.Box3();
      list.forEach((p, idx) => {
        const scale = p.scale ?? 1;
        const rotY = p.rotationY ?? 0;
        this.tmpPos.set(...p.position);
        bBox.expandByPoint(this.tmpPos);
        this.tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rotY);
        this.tmpScale.setScalar(scale);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        mesh.setMatrixAt(idx, this.tmpMat);
      });
      bBox.expandByScalar(1.8);
      const bSphere = new THREE.Sphere();
      bBox.getBoundingSphere(bSphere);
      mesh.boundingSphere = bSphere;
      mesh.boundingBox = bBox;
      mesh.frustumCulled = true;
      mesh.instanceMatrix.needsUpdate = true;
      this.group.add(mesh);

      this.floraBatches.push({
        key: variety,
        category: "bush",
        mesh,
        material: mat,
        uniforms,
        ownsMaterial: true,
        center: bSphere.center.clone(),
        radius: bSphere.radius,
        fadeEnd: 76,
        totalCount: list.length,
        activeCount: list.length,
      });
    }
  }

  /**
   * Procedurally populates natural, non-blocking ecological clusters across valid island crowns:
   * - Colorful wildflower patches (Daisy, Sunburst, Lavender, Azure)
   * - Forest mushroom groves near tree roots & shaded meadow edges (Red, Golden, Amethyst, Cluster)
   * - Lush Fern, Broadleaf, and 3D Grass Tuft clusters
   */
  private buildNaturalFloraClusters(
    vegAssets: Map<VegetationAssetKey, LoadedVegetationAsset>,
    surfaces: THREE.Object3D[],
    exclusions: ExclusionZone[],
    trees: PropInstancePlacement[],
    portalPos: [number, number, number],
  ): void {
    const triangles = this.extractTopTriangles(surfaces);
    if (triangles.length === 0) return;

    const totalArea = triangles.reduce((sum, t) => sum + t.area, 0);
    if (totalArea <= 0) return;

    const cdf = new Float32Array(triangles.length);
    let acc = 0;
    for (let i = 0; i < triangles.length; i++) {
      acc += triangles[i].area / totalArea;
      cdf[i] = acc;
    }

    const rng = mulberry32(8842107);
    const pickTri = (): SurfaceTriangle => {
      const u = rng();
      let lo = 0;
      let hi = cdf.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cdf[mid] < u) lo = mid + 1;
        else hi = mid;
      }
      return triangles[lo];
    };

    const samplePointOnTri = (tri: SurfaceTriangle, out: THREE.Vector3) => {
      let r1 = rng();
      let r2 = rng();
      if (r1 + r2 > 1) {
        r1 = 1 - r1;
        r2 = 1 - r2;
      }
      // Inset from cliff edges so flora never hangs awkwardly over rock drops
      const b0 = 0.1 + (1 - r1 - r2) * 0.8;
      const b1 = 0.1 + r1 * 0.8;
      const b2 = 1 - b0 - b1;
      out.set(
        tri.a.x * b0 + tri.b.x * b1 + tri.c.x * b2,
        tri.a.y * b0 + tri.b.y * b1 + tri.c.y * b2,
        tri.a.z * b0 + tri.b.z * b1 + tri.c.z * b2,
      );
    };

    const findSurfaceAtXZ = (x: number, z: number, out: THREE.Vector3): boolean => {
      let bestDistSq = 1.6 * 1.6;
      let found = false;
      for (let i = 0; i < triangles.length; i++) {
        const t = triangles[i];
        const cx = (t.a.x + t.b.x + t.c.x) / 3;
        const cz = (t.a.z + t.b.z + t.c.z) / 3;
        const dSq = (cx - x) * (cx - x) + (cz - z) * (cz - z);
        if (dSq < bestDistSq) {
          // Check barycentric containment in XZ
          const v0x = t.c.x - t.a.x;
          const v0z = t.c.z - t.a.z;
          const v1x = t.b.x - t.a.x;
          const v1z = t.b.z - t.a.z;
          const v2x = x - t.a.x;
          const v2z = z - t.a.z;
          const dot00 = v0x * v0x + v0z * v0z;
          const dot01 = v0x * v1x + v0z * v1z;
          const dot02 = v0x * v2x + v0z * v2z;
          const dot11 = v1x * v1x + v1z * v1z;
          const dot12 = v1x * v2x + v1z * v2z;
          const denom = dot00 * dot11 - dot01 * dot01;
          if (Math.abs(denom) > 1e-6) {
            const u = (dot11 * dot02 - dot01 * dot12) / denom;
            const v = (dot00 * dot12 - dot01 * dot02) / denom;
            if (u >= 0.04 && v >= 0.04 && u + v <= 0.96) {
              const y = t.a.y + u * (t.c.y - t.a.y) + v * (t.b.y - t.a.y);
              out.set(x, y, z);
              bestDistSq = dSq;
              found = true;
            }
          }
        }
      }
      return found;
    };

    const buckets = new Map<VegetationAssetKey, THREE.Matrix4[]>();
    const pushInstance = (
      key: VegetationAssetKey,
      pos: THREE.Vector3,
      scale: number,
      yaw: number,
      sinkY = -0.012,
    ) => {
      const list = buckets.get(key) ?? [];
      this.tmpPos.set(pos.x, pos.y + sinkY, pos.z);
      this.tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
      this.tmpScale.setScalar(scale);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      list.push(this.tmpMat.clone());
      buckets.set(key, list);
    };

    const pt = new THREE.Vector3();
    const subPt = new THREE.Vector3();

    // 1. Cohesive sunlit/twilight wildflower patches (4 species: Daisy, Sunburst, Lavender, Azure)
    const roadBias = this.options?.roadEdgeBias;
    const flowerPatchTargets = roadBias ? 58 : 28;
    let patchesBuilt = 0;
    for (let attempt = 0; attempt < flowerPatchTargets * 14 && patchesBuilt < flowerPatchTargets; attempt++) {
      const tri = pickTri();
      samplePointOnTri(tri, pt);
      if (this.isExcluded(pt.x, pt.z, exclusions)) continue;
      if (roadBias && rng() > roadBias(pt.x, pt.z)) continue;

      const species = FLOWER_KEYS[patchesBuilt % FLOWER_KEYS.length];
      patchesBuilt += 1;

      const bloomsInPatch = 3 + Math.floor(rng() * 3); // 3–5 clustered blooms
      for (let b = 0; b < bloomsInPatch; b++) {
        const ang = rng() * Math.PI * 2;
        const rad = b === 0 ? 0 : 0.22 + rng() * 0.65;
        const fx = pt.x + Math.cos(ang) * rad;
        const fz = pt.z + Math.sin(ang) * rad;
        if (this.isExcluded(fx, fz, exclusions)) continue;
        if (!findSurfaceAtXZ(fx, fz, subPt)) continue;
        pushInstance(species, subPt, 0.44 + rng() * 0.26, rng() * Math.PI * 2);
      }
    }

    // 1.5. Road-shoulder & cottage-yard storybook Mushroom + Fern ecological groupings
    if (roadBias) {
      let roadGroves = 0;
      for (let attempt = 0; attempt < 620 && roadGroves < 28; attempt++) {
        const tri = pickTri();
        samplePointOnTri(tri, pt);
        if (this.isExcluded(pt.x, pt.z, exclusions)) continue;
        // Prioritize cozy near-road shoulders and yard corners!
        if (roadBias(pt.x, pt.z) < 0.78) continue;
        roadGroves += 1;

        // 1–2 lush ferns framing the mushroom clump
        const fernN = 1 + (roadGroves % 2);
        for (let f = 0; f < fernN; f++) {
          const ang = rng() * Math.PI * 2;
          const r = 0.25 + rng() * 0.55;
          const fx = pt.x + Math.cos(ang) * r;
          const fz = pt.z + Math.sin(ang) * r;
          if (this.isExcluded(fx, fz, exclusions)) continue;
          if (!findSurfaceAtXZ(fx, fz, subPt)) continue;
          pushInstance(f === 0 ? "Plant_Fern" : "Plant_Broadleaf", subPt, 0.56 + rng() * 0.32, rng() * Math.PI * 2, -0.02);
        }

        // 2–3 storybook mushrooms (favoring iconic red & cluster mushrooms along lane shoulders!)
        const mushN = 2 + Math.floor(rng() * 2);
        const mSpecies: MushroomVarietyKey =
          roadGroves % 3 === 0
            ? "Mushroom_Red"
            : MUSHROOM_KEYS[roadGroves % MUSHROOM_KEYS.length];
        for (let m = 0; m < mushN; m++) {
          const ang = rng() * Math.PI * 2;
          const r = m === 0 ? 0.08 : 0.24 + rng() * 0.44;
          const mx = pt.x + Math.cos(ang) * r;
          const mz = pt.z + Math.sin(ang) * r;
          if (this.isExcluded(mx, mz, exclusions)) continue;
          if (!findSurfaceAtXZ(mx, mz, subPt)) continue;
          pushInstance(mSpecies, subPt, 0.4 + rng() * 0.24, rng() * Math.PI * 2);
        }
      }
    }

    // 2. Tree-root ecological shade clusters (Mushrooms + Ferns + Broadleaf around playable trees!)
    const maxPlayX = this.options?.playableBounds?.maxAbsX ?? 12;
    const minPlayZ = this.options?.playableBounds?.minZ ?? -65;
    const playableTrees = trees.filter(
      (t) => Math.abs(t.position[0]) < maxPlayX && t.position[2] > minPlayZ,
    );
    playableTrees.forEach((tree, tIdx) => {
      const tx = tree.position[0];
      const tz = tree.position[2];
      const nearPortal = Math.hypot(tx - portalPos[0], tz - portalPos[2]) < 7.0;

      // 2–3 Ferns & Broadleaf fronds around base
      const fernCount = 2 + (tIdx % 2);
      for (let f = 0; f < fernCount; f++) {
        const ang = (f / fernCount) * Math.PI * 2 + rng() * 0.9;
        const rad = 0.82 + rng() * 0.68;
        const fx = tx + Math.cos(ang) * rad;
        const fz = tz + Math.sin(ang) * rad;
        if (this.isExcluded(fx, fz, exclusions)) continue;
        if (!findSurfaceAtXZ(fx, fz, subPt)) continue;
        const plantKey: GroundPlantVarietyKey = f % 2 === 0 ? "Plant_Fern" : "Plant_Broadleaf";
        const sc = plantKey === "Plant_Fern" ? 0.52 + rng() * 0.3 : 0.48 + rng() * 0.28;
        pushInstance(plantKey, subPt, sc, rng() * Math.PI * 2, -0.02);
      }

      // 2–3 Storybook mushrooms tucked near roots (mystical Amethyst/Golden near Portal!)
      const mushCount = 2 + (tIdx % 2);
      for (let m = 0; m < mushCount; m++) {
        const ang = rng() * Math.PI * 2;
        const rad = 0.78 + rng() * 0.75;
        const mx = tx + Math.cos(ang) * rad;
        const mz = tz + Math.sin(ang) * rad;
        if (this.isExcluded(mx, mz, exclusions)) continue;
        if (!findSurfaceAtXZ(mx, mz, subPt)) continue;
        const mKey: MushroomVarietyKey = nearPortal
          ? m % 2 === 0
            ? "Mushroom_Amethyst"
            : "Mushroom_Golden"
          : MUSHROOM_KEYS[(tIdx + m) % MUSHROOM_KEYS.length];
        pushInstance(mKey, subPt, 0.36 + rng() * 0.24, rng() * Math.PI * 2);
      }
    });

    // 3. Additional scattered meadow Ferns, Broadleaf, Mushrooms, and 3D Grass Tufts
    const extraScatterSpecs: {
      key: VegetationAssetKey;
      target: number;
      minS: number;
      maxS: number;
    }[] = [
      { key: "Plant_Grass_Tuft", target: roadBias ? 185 : 120, minS: 0.72, maxS: 1.28 },
      { key: "Plant_Fern", target: roadBias ? 48 : 28, minS: 0.5, maxS: 0.86 },
      { key: "Plant_Broadleaf", target: roadBias ? 52 : 36, minS: 0.46, maxS: 0.78 },
      { key: "Mushroom_Red", target: roadBias ? 16 : 8, minS: 0.36, maxS: 0.58 },
      { key: "Mushroom_Golden", target: roadBias ? 12 : 8, minS: 0.36, maxS: 0.56 },
      { key: "Mushroom_Amethyst", target: roadBias ? 12 : 8, minS: 0.36, maxS: 0.56 },
      { key: "Mushroom_Cluster", target: roadBias ? 14 : 10, minS: 0.42, maxS: 0.66 },
    ];

    for (const spec of extraScatterSpecs) {
      let placed = 0;
      for (let a = 0; a < spec.target * 8 && placed < spec.target; a++) {
        const tri = pickTri();
        samplePointOnTri(tri, pt);
        if (this.isExcluded(pt.x, pt.z, exclusions)) continue;
        if (roadBias && rng() > roadBias(pt.x, pt.z)) continue;
        const s = spec.minS + rng() * (spec.maxS - spec.minS);
        pushInstance(spec.key, pt, s, rng() * Math.PI * 2);
        placed += 1;
      }
    }

    // Build 1 GPU InstancedMesh per populated ground species with anchored wind & distance culling
    const orderedKeys: VegetationAssetKey[] = [
      ...FLOWER_KEYS,
      ...MUSHROOM_KEYS,
      ...GROUND_PLANT_KEYS,
    ];
    for (const key of orderedKeys) {
      const matrices = buckets.get(key);
      const asset = vegAssets.get(key);
      if (!matrices || matrices.length === 0 || !asset?.primaryGeometry || !asset.primaryMaterial) {
        continue;
      }

      // Shuffle deterministically so quality-tier count slicing stays evenly distributed across islands!
      for (let i = matrices.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = matrices[i];
        matrices[i] = matrices[j];
        matrices[j] = tmp;
      }

      const isMushroom = asset.category === "mushroom";
      const isGrass = key === "Plant_Grass_Tuft";
      const uniforms = createFoliageWindUniforms(
        0.04,
        isGrass ? 0.42 : 0.62,
        isMushroom ? 0.018 : isGrass ? 0.085 : 0.065,
        24,
        46,
      );
      const mat = createWindFoliageMaterial(
        asset.primaryMaterial,
        uniforms,
        `flora-${key}`,
        "bottom",
        0.65,
        this.options?.twilight
          ? {
              ...this.options.twilight,
              rimStrength: (this.options.twilight.rimStrength ?? 0.6) * 0.55,
              baseDarken: 0.84,
              instanceColorVariation: 0.1,
            }
          : undefined,
      );
      const spTint = this.options?.speciesTints?.[key];
      if (spTint) {
        mat.color.multiply(new THREE.Color(spTint));
      }
      // Partition each 3D ground flora species into 3 spatial Z-zones sharing 1 material & geometry!
      // Offscreen / distant zones skip GPU vertex submission completely (frustum + distance culled!).
      const zoneBuckets: THREE.Matrix4[][] = [[], [], []];
      for (let i = 0; i < matrices.length; i++) {
        const z = matrices[i].elements[14];
        const zi = z > -16 ? 0 : z > -54 ? 1 : 2;
        zoneBuckets[zi].push(matrices[i]);
      }

      let materialOwnerAssigned = false;
      const zBox = new THREE.Box3();
      const zPt = new THREE.Vector3();
      for (const zList of zoneBuckets) {
        if (zList.length === 0) continue;
        zBox.makeEmpty();
        const mesh = new THREE.InstancedMesh(asset.primaryGeometry, mat, zList.length);
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        for (let i = 0; i < zList.length; i++) {
          mesh.setMatrixAt(i, zList[i]);
          zPt.set(zList[i].elements[12], zList[i].elements[13], zList[i].elements[14]);
          zBox.expandByPoint(zPt);
        }
        zBox.expandByScalar(1.2);
        const zSphere = new THREE.Sphere();
        zBox.getBoundingSphere(zSphere);
        mesh.boundingSphere = zSphere;
        mesh.boundingBox = zBox.clone();
        mesh.frustumCulled = true;
        mesh.instanceMatrix.needsUpdate = true;
        this.group.add(mesh);

        this.floraBatches.push({
          key,
          category: asset.category as FloraSpeciesBatch["category"],
          mesh,
          material: mat,
          uniforms,
          ownsMaterial: !materialOwnerAssigned,
          center: zSphere.center.clone(),
          radius: zSphere.radius,
          fadeEnd: 46,
          totalCount: zList.length,
          activeCount: zList.length,
        });
        materialOwnerAssigned = true;
      }
    }
  }

  /**
   * Instanced top-anchored hanging vines draped off floating island cliff rims & overhangs.
   * Anchor at Y = 0 stays locked into the island edge while lower tendrils sway continuously.
   */
  private buildHangingVines(
    vegAssets: Map<VegetationAssetKey, LoadedVegetationAsset>,
    placements: VinePlacement[],
  ): void {
    const asset = vegAssets.get("Plant_Hanging_Vine");
    if (!asset?.primaryGeometry || !asset.primaryMaterial || placements.length === 0) return;

    const uniforms = createFoliageWindUniforms(0.05, 1.48, 0.14, 34, 64);
    const mat = createWindFoliageMaterial(
      asset.primaryMaterial,
      uniforms,
      "hanging-vine",
      "top",
      1.5,
    );
    const mesh = new THREE.InstancedMesh(asset.primaryGeometry, mat, placements.length);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;

    const vBox = new THREE.Box3();
    placements.forEach((v, idx) => {
      this.tmpPos.set(...v.position);
      vBox.expandByPoint(this.tmpPos);
      this.tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, v.rotationY ?? 0);
      this.tmpScale.setScalar(v.scale ?? 1.0);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      mesh.setMatrixAt(idx, this.tmpMat);
    });
    vBox.expandByScalar(2.2);
    const vSphere = new THREE.Sphere();
    vBox.getBoundingSphere(vSphere);
    mesh.boundingSphere = vSphere;
    mesh.boundingBox = vBox;
    mesh.frustumCulled = true;
    mesh.instanceMatrix.needsUpdate = true;
    this.group.add(mesh);

    this.floraBatches.push({
      key: "Plant_Hanging_Vine",
      category: "vine",
      mesh,
      material: mat,
      uniforms,
      ownsMaterial: true,
      center: vSphere.center.clone(),
      radius: vSphere.radius,
      fadeEnd: 64,
      totalCount: placements.length,
      activeCount: placements.length,
    });
  }

  private extractTopTriangles(surfaces: THREE.Object3D[]): SurfaceTriangle[] {
    const out: SurfaceTriangle[] = [];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    const normal = new THREE.Vector3();

    for (const root of surfaces) {
      root.updateMatrixWorld(true);
      root.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        const pos = mesh.geometry.getAttribute("position");
        if (!pos) return;
        const idx = mesh.geometry.getIndex();
        const triCount = idx ? idx.count / 3 : pos.count / 3;
        for (let t = 0; t < triCount; t++) {
          const i0 = idx ? idx.getX(t * 3) : t * 3;
          const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
          const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
          a.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
          b.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
          c.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);
          ab.subVectors(b, a);
          ac.subVectors(c, a);
          normal.crossVectors(ab, ac);
          const doubleArea = normal.length();
          if (doubleArea < 1e-4) continue;
          normal.divideScalar(doubleArea);
          if (normal.y < 0.85) continue;
          out.push({ a: a.clone(), b: b.clone(), c: c.clone(), area: doubleArea * 0.5 });
        }
      });
    }
    return out;
  }

  private isExcluded(x: number, z: number, exclusions: ExclusionZone[]): boolean {
    for (let i = 0; i < exclusions.length; i++) {
      const ex = exclusions[i];
      if (ex.radius !== undefined) {
        const dx = x - ex.x;
        const dz = z - ex.z;
        if (dx * dx + dz * dz <= ex.radius * ex.radius) return true;
      } else if (ex.halfX !== undefined && ex.halfZ !== undefined) {
        if (Math.abs(x - ex.x) <= ex.halfX && Math.abs(z - ex.z) <= ex.halfZ) return true;
      }
    }
    return false;
  }

  private createSoftShadowDiscTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
      grad.addColorStop(0, "rgba(18, 42, 24, 0.72)");
      grad.addColorStop(0.55, "rgba(18, 42, 24, 0.32)");
      grad.addColorStop(1, "rgba(18, 42, 24, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createFallbackTreeBillboardTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 160;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, 128, 160);
      ctx.fillStyle = "#8a5a3c";
      ctx.beginPath();
      ctx.moveTo(55, 154);
      ctx.lineTo(59, 86);
      ctx.lineTo(70, 86);
      ctx.lineTo(75, 154);
      ctx.closePath();
      ctx.fill();
      const blobs: [number, number, number, string][] = [
        [64, 62, 34, "#d48b2c"],
        [44, 68, 25, "#c57c25"],
        [86, 66, 24, "#df9a38"],
        [64, 42, 27, "#f5be52"],
      ];
      for (const [cx, cy, r, color] of blobs) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  applyQuality(profile: QualityProfile): void {
    this.treeLodDist = profile.treeLodDistance;
    this.reducedMotion = profile.reducedMotion;
    const windAmt = profile.reducedMotion ? 0.12 : profile.tier === "low" ? 0.5 : 1.0;
    this.treeWindUniforms.uWindStrength.value = windAmt;

    for (const tb of this.treeBatches) {
      tb.nearMesh.castShadow = profile.shadowsEnabled;
    }

    const isRich = profile.tier === "high" || profile.tier === "ultra";
    const vegMul = Math.max(0.25, Math.min(1.35, profile.vegetationScale));

    for (const fb of this.floraBatches) {
      let baseDensity = 1.0;
      let fadeStart = profile.grassFadeStart;
      let fadeEnd = profile.grassFadeEnd;

      if (fb.category === "bush") {
        baseDensity = isRich ? 1.0 : profile.tier === "medium" ? 0.78 : 0.48;
        fadeStart = profile.bushLodDistance + 12;
        fadeEnd = profile.bushLodDistance + 30;
      } else if (fb.category === "flower") {
        baseDensity = isRich ? 1.0 : profile.tier === "medium" ? 0.45 : 0.0;
      } else if (fb.category === "mushroom") {
        baseDensity = isRich ? 1.0 : profile.tier === "medium" ? 0.48 : 0.0;
      } else if (fb.category === "plant") {
        const isLight = fb.key === "Plant_Grass_Tuft" || fb.key === "Plant_Broadleaf";
        baseDensity = isRich ? 1.0 : profile.tier === "medium" ? 0.52 : isLight ? 0.25 : 0.0;
      } else if (fb.category === "vine") {
        baseDensity = isRich ? 1.0 : profile.tier === "medium" ? 0.65 : 0.3;
        fadeStart = isRich ? 42 : profile.tier === "medium" ? 28 : 18;
        fadeEnd = isRich ? 70 : profile.tier === "medium" ? 48 : 30;
      }

      const density = Math.min(1.0, baseDensity * (fb.category === "bush" ? Math.min(1.0, vegMul + 0.15) : vegMul));
      fb.activeCount = Math.min(fb.totalCount, Math.floor(fb.totalCount * density));
      fb.mesh.count = fb.activeCount;
      fb.mesh.visible = fb.activeCount > 0;
      fb.fadeEnd = fadeEnd;
      fb.uniforms.uWindStrength.value = windAmt;
      fb.uniforms.uFadeStart.value = fadeStart;
      fb.uniforms.uFadeEnd.value = fadeEnd;
      fb.uniforms.uPlayerBend.value =
        profile.grassPlayerBend && !profile.reducedMotion && (fb.category === "flower" || fb.category === "plant")
          ? 1.0
          : 0.0;
    }

    this.lodRefreshAccum = 1;
    this.treeLodInitialized = false;
  }

  getTreeLodCounts(): { instanced: number; billboarded: number } {
    return {
      instanced: this.lastInstancedTrees,
      billboarded: this.lastBillboardTrees,
    };
  }

  getFloraCounts(): { flowers: number; floraTotal: number; vines: number } {
    let flowers = 0;
    let floraTotal = 0;
    let vines = 0;
    for (const fb of this.floraBatches) {
      if (fb.category === "flower") flowers += fb.activeCount;
      if (fb.category === "vine") vines += fb.activeCount;
      if (fb.category !== "vine") floraTotal += fb.activeCount;
    }
    return { flowers, floraTotal, vines };
  }

  update(dt: number, cameraPos: THREE.Vector3, playerFeetPos: THREE.Vector3): void {
    const timeStep = this.reducedMotion ? dt * 0.14 : dt;
    this.treeWindUniforms.uTime.value += timeStep;
    for (let i = 0; i < this.floraBatches.length; i++) {
      const u = this.floraBatches[i].uniforms;
      u.uTime.value += timeStep;
      u.uPlayerPos.value.set(playerFeetPos.x, playerFeetPos.y + 0.22, playerFeetPos.z);
    }

    this.lodRefreshAccum += dt;
    if (this.lodRefreshAccum < 0.08) return;
    this.lodRefreshAccum = 0;

    // Distance-cull spatial flora chunks beyond their fadeEnd radius (zero wasted distant vertex work!)
    for (let i = 0; i < this.floraBatches.length; i++) {
      const fb = this.floraBatches[i];
      if (fb.activeCount <= 0) {
        fb.mesh.visible = false;
        continue;
      }
      const maxD = fb.radius + fb.fadeEnd + 4.0;
      fb.mesh.visible = fb.center.distanceToSquared(cameraPos) <= maxD * maxD;
    }

    // Skip expensive tree matrix recomposition & GPU uploads when camera hasn't moved
    const camMovedSq =
      (cameraPos.x - this.lastLodCamX) ** 2 +
      (cameraPos.y - this.lastLodCamY) ** 2 +
      (cameraPos.z - this.lastLodCamZ) ** 2;
    if (this.treeLodInitialized && camMovedSq < 0.0025) {
      return;
    }
    this.lastLodCamX = cameraPos.x;
    this.lastLodCamY = cameraPos.y;
    this.lastLodCamZ = cameraPos.z;

    // Hysteresis prevents LOD pop-in/pop-out flickering right on distance boundaries
    const enterBbSq = (this.treeLodDist + 2.8) ** 2;
    const exitBbSq = Math.max(4, this.treeLodDist - 2.8) ** 2;

    let nearTrees = 0;
    let farTrees = 0;

    for (let b = 0; b < this.treeBatches.length; b++) {
      const batch = this.treeBatches[b];
      let nearDirty = !this.treeLodInitialized;
      let bbDirty = !this.treeLodInitialized;

      for (let i = 0; i < batch.slots.length; i++) {
        const slot = batch.slots[i];
        const distSq = slot.position.distanceToSquared(cameraPos);
        const prevBb = slot.isBillboard;
        if (!slot.isBillboard && distSq > enterBbSq) {
          slot.isBillboard = true;
        } else if (slot.isBillboard && distSq < exitBbSq) {
          slot.isBillboard = false;
        }
        const swapped = !this.treeLodInitialized || slot.isBillboard !== prevBb;

        if (slot.isBillboard) {
          farTrees += 1;
          if (swapped) {
            batch.nearMesh.setMatrixAt(i, this.hiddenMat);
            nearDirty = true;
          }
          // Yaw-only upright camera-facing billboard impostor
          const yaw = Math.atan2(cameraPos.x - slot.position.x, cameraPos.z - slot.position.z);
          this.tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
          this.tmpScale.setScalar(slot.scale);
          this.tmpPos.copy(slot.position);
          this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
          batch.billboardMesh.setMatrixAt(i, this.tmpMat);
          bbDirty = true;
        } else {
          nearTrees += 1;
          if (swapped) {
            batch.nearMesh.setMatrixAt(i, slot.nearMatrix);
            batch.billboardMesh.setMatrixAt(i, this.hiddenMat);
            nearDirty = true;
            bbDirty = true;
          }
        }
      }
      if (nearDirty) batch.nearMesh.instanceMatrix.needsUpdate = true;
      if (bbDirty) batch.billboardMesh.instanceMatrix.needsUpdate = true;
    }

    this.treeLodInitialized = true;
    this.lastInstancedTrees = nearTrees;
    this.lastBillboardTrees = farTrees;
  }

  dispose(): void {
    for (const tb of this.treeBatches) {
      tb.nearMat.dispose();
      tb.billboardMesh.geometry.dispose();
      tb.billboardMat.dispose();
      tb.billboardOwnedTex?.dispose();
    }
    this.treeBatches.length = 0;

    for (const fb of this.floraBatches) {
      if (fb.ownsMaterial) fb.material.dispose();
    }
    this.floraBatches.length = 0;

    if (this.treeShadowMesh) {
      this.treeShadowMesh.geometry.dispose();
      (this.treeShadowMesh.material as THREE.Material).dispose();
    }
    this.treeShadowTex?.dispose();
  }
}
