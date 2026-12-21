import * as THREE from "three";
import type { QualityProfile } from "../engine/QualityManager";
import type { ExclusionZone } from "../types/game";

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GroundScatterSampler {
  sampleHeight: (x: number, z: number) => number;
  samplePathFactor: (x: number, z: number) => number;
  sampleRiverFactor: (x: number, z: number) => number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  exclusions: ExclusionZone[];
}

/**
 * Reusable Ground Micro-Detail Scatter System (3 lightweight GPU-instanced draw calls total!):
 * 1. Small flat road-edge stones & weathered flagstones nestled into the dirt shoulder
 * 2. Moss-topped faceted decorative rocks tucked along lanes, fences, and woodland banks
 * 3. Scattered fallen golden-amber & russet autumn leaves along lanes and beneath trees
 * Zero physics colliders (small decorative ground details never snag Kiro's footsteps!).
 */
export class GroundDetailScatter {
  readonly group = new THREE.Group();

  private readonly pebbleMesh: THREE.InstancedMesh;
  private readonly mossRockMesh: THREE.InstancedMesh;
  private readonly leafMesh: THREE.InstancedMesh;

  private readonly pebbleTotal: number;
  private readonly mossRockTotal: number;
  private readonly leafTotal: number;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  constructor(sampler: GroundScatterSampler, seed = 20261216) {
    this.group.name = "GroundMicroDetailScatter";
    const rng = mulberry32(seed);
    const tmpPos = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();
    const tmpEuler = new THREE.Euler();
    const tmpScale = new THREE.Vector3();
    const tmpMat = new THREE.Matrix4();

    const isExcluded = (x: number, z: number, pad = 0): boolean => {
      for (let i = 0; i < sampler.exclusions.length; i++) {
        const e = sampler.exclusions[i];
        const dx = x - e.x;
        const dz = z - e.z;
        if (e.radius !== undefined) {
          const r = e.radius + pad;
          if (dx * dx + dz * dz < r * r) return true;
        } else if (e.halfX !== undefined && e.halfZ !== undefined) {
          if (Math.abs(dx) < e.halfX + pad && Math.abs(dz) < e.halfZ + pad) return true;
        }
      }
      return false;
    };

    // 1. Small flat road-edge stones & cobble pebbles (1 draw call)
    const pebbleMatrices: THREE.Matrix4[] = [];
    const pebbleColors: THREE.Color[] = [];
    const pebblePalette = [
      new THREE.Color("#5a6672"),
      new THREE.Color("#4f5d66"),
      new THREE.Color("#6b6f72"),
      new THREE.Color("#4b5856"),
    ];
    for (let attempt = 0; attempt < 1100 && pebbleMatrices.length < 150; attempt++) {
      const x = sampler.bounds.minX + rng() * (sampler.bounds.maxX - sampler.bounds.minX);
      const z = sampler.bounds.minZ + rng() * (sampler.bounds.maxZ - sampler.bounds.minZ);
      const pf = sampler.samplePathFactor(x, z);
      const rf = sampler.sampleRiverFactor(x, z);
      // Place mainly along dirt road shoulders (0.08..0.62) and occasional worn flat road stepping stones
      const onShoulder = pf > 0.08 && pf < 0.62;
      const rareRoadFlat = pf >= 0.62 && rng() < 0.06;
      if (!onShoulder && !rareRoadFlat) continue;
      if (rf > 0.35 || isExcluded(x, z, -0.4)) continue;

      const y = sampler.sampleHeight(x, z);
      if (y > 4.0) continue;

      const sx = rareRoadFlat ? 0.34 + rng() * 0.24 : 0.14 + rng() * 0.22;
      const sz = sx * (0.72 + rng() * 0.48);
      const sy = rareRoadFlat ? 0.055 + rng() * 0.03 : 0.07 + rng() * 0.09;
      tmpPos.set(x, y + sy * 0.25, z);
      tmpEuler.set((rng() - 0.5) * 0.16, rng() * Math.PI * 2, (rng() - 0.5) * 0.16);
      tmpQuat.setFromEuler(tmpEuler);
      tmpScale.set(sx, sy, sz);
      tmpMat.compose(tmpPos, tmpQuat, tmpScale);
      pebbleMatrices.push(tmpMat.clone());
      pebbleColors.push(pebblePalette[Math.floor(rng() * pebblePalette.length)]);
    }

    const pebbleGeo = new THREE.DodecahedronGeometry(0.5, 0);
    const pebbleMat = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.9,
      metalness: 0.04,
      flatShading: true,
    });
    this.pebbleTotal = pebbleMatrices.length;
    this.pebbleMesh = new THREE.InstancedMesh(pebbleGeo, pebbleMat, Math.max(1, this.pebbleTotal));
    for (let i = 0; i < this.pebbleTotal; i++) {
      this.pebbleMesh.setMatrixAt(i, pebbleMatrices[i]);
      this.pebbleMesh.setColorAt(i, pebbleColors[i]);
    }
    this.pebbleMesh.instanceMatrix.needsUpdate = true;
    if (this.pebbleMesh.instanceColor) this.pebbleMesh.instanceColor.needsUpdate = true;
    this.pebbleMesh.receiveShadow = true;
    this.pebbleMesh.castShadow = false;
    this.pebbleMesh.frustumCulled = false;
    this.group.add(this.pebbleMesh);
    this.ownedGeometries.push(pebbleGeo);
    this.ownedMaterials.push(pebbleMat);

    // 2. Moss-covered faceted roadside & meadow boulders (vertex-colored moss top + twilight granite base = 1 draw call!)
    const mossRockGeo = this.createMossyBoulderGeometry();
    const mossRockMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.03,
      flatShading: true,
    });
    const rockMatrices: THREE.Matrix4[] = [];
    for (let attempt = 0; attempt < 950 && rockMatrices.length < 58; attempt++) {
      const x = sampler.bounds.minX + rng() * (sampler.bounds.maxX - sampler.bounds.minX);
      const z = sampler.bounds.minZ + rng() * (sampler.bounds.maxZ - sampler.bounds.minZ);
      const pf = sampler.samplePathFactor(x, z);
      const rf = sampler.sampleRiverFactor(x, z);
      // Tuck cleanly along grassy road edges & meadows (never blocking the road center!)
      if (pf > 0.24 || rf > 0.4 || isExcluded(x, z, 0.35)) continue;
      // Favor near-road scenic framing (~1.5..6m off paths)
      const nearRoad = pf > 0.01 || rng() < 0.35;
      if (!nearRoad) continue;

      const y = sampler.sampleHeight(x, z);
      if (y > 4.2 || y < 0.08) continue;

      const s = 0.28 + rng() * 0.42;
      tmpPos.set(x, y + s * 0.22, z);
      tmpEuler.set((rng() - 0.5) * 0.24, rng() * Math.PI * 2, (rng() - 0.5) * 0.24);
      tmpQuat.setFromEuler(tmpEuler);
      tmpScale.set(s * (0.9 + rng() * 0.45), s * (0.58 + rng() * 0.34), s * (0.85 + rng() * 0.45));
      tmpMat.compose(tmpPos, tmpQuat, tmpScale);
      rockMatrices.push(tmpMat.clone());
    }
    this.mossRockTotal = rockMatrices.length;
    this.mossRockMesh = new THREE.InstancedMesh(
      mossRockGeo,
      mossRockMat,
      Math.max(1, this.mossRockTotal),
    );
    for (let i = 0; i < this.mossRockTotal; i++) {
      this.mossRockMesh.setMatrixAt(i, rockMatrices[i]);
    }
    this.mossRockMesh.instanceMatrix.needsUpdate = true;
    this.mossRockMesh.receiveShadow = true;
    this.mossRockMesh.castShadow = false;
    this.mossRockMesh.frustumCulled = false;
    this.group.add(this.mossRockMesh);
    this.ownedGeometries.push(mossRockGeo);
    this.ownedMaterials.push(mossRockMat);

    // 3. Fallen autumn leaves resting naturally along village lanes, grass borders & woodland floor (1 draw call!)
    const leafGeo = new THREE.CircleGeometry(0.085, 5);
    leafGeo.rotateX(-Math.PI / 2);
    leafGeo.scale(1.35, 1, 0.72);
    const leafMat = new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.86,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const leafPalette = [
      new THREE.Color("#c98a42"),
      new THREE.Color("#b46b38"),
      new THREE.Color("#d9a954"),
      new THREE.Color("#886238"),
      new THREE.Color("#738b48"),
    ];
    const leafMatrices: THREE.Matrix4[] = [];
    const leafColors: THREE.Color[] = [];
    for (let attempt = 0; attempt < 1500 && leafMatrices.length < 340; attempt++) {
      const x = sampler.bounds.minX + rng() * (sampler.bounds.maxX - sampler.bounds.minX);
      const z = sampler.bounds.minZ + rng() * (sampler.bounds.maxZ - sampler.bounds.minZ);
      const pf = sampler.samplePathFactor(x, z);
      const rf = sampler.sampleRiverFactor(x, z);
      if (rf > 0.3) continue;
      // Cluster naturally along road shoulders and woodland paths
      if (pf < 0.04 && z > -26 && rng() > 0.25) continue;
      const y = sampler.sampleHeight(x, z);
      if (y > 4.2 || y < 0.06) continue;

      const s = 0.75 + rng() * 0.85;
      tmpPos.set(x, y + 0.024, z);
      tmpEuler.set((rng() - 0.5) * 0.12, rng() * Math.PI * 2, (rng() - 0.5) * 0.12);
      tmpQuat.setFromEuler(tmpEuler);
      tmpScale.setScalar(s);
      tmpMat.compose(tmpPos, tmpQuat, tmpScale);
      leafMatrices.push(tmpMat.clone());
      leafColors.push(leafPalette[Math.floor(rng() * leafPalette.length)]);
    }
    this.leafTotal = leafMatrices.length;
    this.leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, Math.max(1, this.leafTotal));
    for (let i = 0; i < this.leafTotal; i++) {
      this.leafMesh.setMatrixAt(i, leafMatrices[i]);
      this.leafMesh.setColorAt(i, leafColors[i]);
    }
    this.leafMesh.instanceMatrix.needsUpdate = true;
    if (this.leafMesh.instanceColor) this.leafMesh.instanceColor.needsUpdate = true;
    this.leafMesh.receiveShadow = true;
    this.leafMesh.castShadow = false;
    this.leafMesh.frustumCulled = false;
    this.group.add(this.leafMesh);
    this.ownedGeometries.push(leafGeo);
    this.ownedMaterials.push(leafMat);
  }

  /** Builds a stylized low-poly boulder with vertex-colored lush twilight moss across its upper facets. */
  private createMossyBoulderGeometry(): THREE.BufferGeometry {
    const raw = new THREE.IcosahedronGeometry(0.85, 1);
    const geo = raw.index ? raw.toNonIndexed() : raw;
    if (geo !== raw) raw.dispose();

    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const stoneDark = new THREE.Color("#3b4958");
    const stoneMid = new THREE.Color("#576574");
    const mossDeep = new THREE.Color("#2a5436");
    const mossLit = new THREE.Color("#4b7843");
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      // Slight organic rock bevel irregularity
      const j = 1.0 + 0.14 * Math.sin(x * 5.2 + z * 4.1) + 0.08 * Math.cos(y * 6.0 - x * 3.0);
      x *= j;
      y *= j * 0.78;
      z *= j;
      if (y < -0.35) y = -0.35 + (y + 0.35) * 0.35;
      pos.setXYZ(i, x, y, z);

      const hNorm = Math.max(0, Math.min(1, (y + 0.35) / 1.05));
      const mossMask = Math.max(0, Math.min(1, (hNorm - 0.52) / 0.34));
      tmp.copy(stoneDark).lerp(stoneMid, Math.min(1, hNorm * 1.1));
      if (mossMask > 0.01) {
        const mCol = mossDeep.clone().lerp(mossLit, hNorm);
        tmp.lerp(mCol, mossMask * 0.88);
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }

  applyQuality(profile: QualityProfile): void {
    const scale =
      profile.tier === "ultra"
        ? 1.0
        : profile.tier === "high"
          ? 0.92
          : profile.tier === "medium"
            ? 0.62
            : 0.25;
    this.pebbleMesh.count = Math.min(this.pebbleTotal, Math.round(this.pebbleTotal * scale));
    this.mossRockMesh.count = Math.min(this.mossRockTotal, Math.round(this.mossRockTotal * scale));
    this.leafMesh.count = Math.min(this.leafTotal, Math.round(this.leafTotal * scale));
    this.pebbleMesh.visible = this.pebbleMesh.count > 0;
    this.mossRockMesh.visible = this.mossRockMesh.count > 0;
    this.leafMesh.visible = this.leafMesh.count > 0;
  }

  dispose(): void {
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
  }
}
