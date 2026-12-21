import * as THREE from "three";
import type { LoadedEnvironmentAsset } from "../engine/AssetManager";
import type { CoinPlacement } from "../types/game";

interface CoinSlot {
  id: string;
  basePos: THREE.Vector3;
  phase: number;
  collected: boolean;
}

interface BurstParticle {
  active: boolean;
  life: number;
  maxLife: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
}

export class CollectibleSystem {
  readonly group = new THREE.Group();

  private readonly mesh: THREE.InstancedMesh | null = null;
  private readonly slots: CoinSlot[] = [];
  private collectedCount = 0;
  private elapsed = 0;

  // Pre-allocated golden burst particle pool (zero per-frame allocations)
  private readonly burstMesh: THREE.InstancedMesh;
  private readonly burstPool: BurstParticle[] = [];
  private readonly maxBurstParticles = 48;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly hiddenMat = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(coinAsset: LoadedEnvironmentAsset, placements: CoinPlacement[]) {
    this.group.name = "CollectibleSystem";

    if (placements.length && coinAsset.primaryGeometry && coinAsset.primaryMaterial) {
      const mat = Array.isArray(coinAsset.primaryMaterial)
        ? coinAsset.primaryMaterial[0]
        : coinAsset.primaryMaterial;
      this.mesh = new THREE.InstancedMesh(coinAsset.primaryGeometry, mat, placements.length);
      this.mesh.castShadow = false;
      this.mesh.receiveShadow = false;
      this.mesh.frustumCulled = false;

      placements.forEach((p, idx) => {
        this.slots.push({
          id: p.id,
          basePos: new THREE.Vector3(...p.position),
          phase: idx * 0.55,
          collected: false,
        });
      });
      this.group.add(this.mesh);
    }

    const sparkGeo = new THREE.OctahedronGeometry(0.09, 0);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: "#ffe159",
      transparent: true,
      opacity: 0.95,
    });
    this.burstMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, this.maxBurstParticles);
    this.burstMesh.frustumCulled = false;
    for (let i = 0; i < this.maxBurstParticles; i++) {
      this.burstPool.push({
        active: false,
        life: 0,
        maxLife: 0.45,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
      });
      this.burstMesh.setMatrixAt(i, this.hiddenMat);
    }
    this.burstMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.burstMesh);
  }

  getTotalCount(): number {
    return this.slots.length;
  }

  getCollectedCount(): number {
    return this.collectedCount;
  }

  resetAll(): void {
    this.collectedCount = 0;
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].collected = false;
    }
    for (let i = 0; i < this.burstPool.length; i++) {
      this.burstPool[i].active = false;
      this.burstMesh.setMatrixAt(i, this.hiddenMat);
    }
    this.burstMesh.instanceMatrix.needsUpdate = true;
  }

  private spawnBurst(origin: THREE.Vector3): void {
    let spawned = 0;
    for (let i = 0; i < this.burstPool.length && spawned < 10; i++) {
      const p = this.burstPool[i];
      if (p.active) continue;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.35 + (spawned % 3) * 0.08;
      p.pos.copy(origin);
      const angle = (spawned / 10) * Math.PI * 2;
      const spd = 1.6 + (spawned % 3) * 0.65;
      p.vel.set(Math.cos(angle) * spd, 2.2 + (spawned % 2) * 1.1, Math.sin(angle) * spd);
      spawned += 1;
    }
  }

  update(dt: number, playerFeetPos: THREE.Vector3, onCollect: (count: number, total: number) => void): void {
    this.elapsed += dt;

    // Player body center (around chest height) for generous child-friendly coin pickup
    const px = playerFeetPos.x;
    const py = playerFeetPos.y + 0.65;
    const pz = playerFeetPos.z;
    const pickupRadiusSq = 1.05 * 1.05;

    if (this.mesh) {
      for (let i = 0; i < this.slots.length; i++) {
        const slot = this.slots[i];
        if (slot.collected) {
          this.mesh.setMatrixAt(i, this.hiddenMat);
          continue;
        }

        const bobY = slot.basePos.y + Math.sin(this.elapsed * 2.8 + slot.phase) * 0.14;
        const dx = px - slot.basePos.x;
        const dy = py - (bobY + 0.32);
        const dz = pz - slot.basePos.z;
        const distSq = dx * dx + dy * dy + dz * dz;

        if (distSq <= pickupRadiusSq) {
          slot.collected = true;
          this.collectedCount += 1;
          this.mesh.setMatrixAt(i, this.hiddenMat);
          this.tmpPos.set(slot.basePos.x, bobY + 0.32, slot.basePos.z);
          this.spawnBurst(this.tmpPos);
          onCollect(this.collectedCount, this.slots.length);
          continue;
        }

        this.tmpPos.set(slot.basePos.x, bobY, slot.basePos.z);
        this.tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, this.elapsed * 2.2 + slot.phase);
        this.tmpScale.setScalar(0.56);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.mesh.setMatrixAt(i, this.tmpMat);
      }
      this.mesh.instanceMatrix.needsUpdate = true;
    }

    let burstDirty = false;
    for (let i = 0; i < this.burstPool.length; i++) {
      const p = this.burstPool[i];
      if (!p.active) continue;
      burstDirty = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.burstMesh.setMatrixAt(i, this.hiddenMat);
        continue;
      }
      p.vel.y -= 7.5 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const s = Math.max(0.01, 1 - p.life / p.maxLife);
      this.tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.life * 10);
      this.tmpScale.setScalar(s);
      this.tmpMat.compose(p.pos, this.tmpQuat, this.tmpScale);
      this.burstMesh.setMatrixAt(i, this.tmpMat);
    }
    if (burstDirty) {
      this.burstMesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.burstMesh.geometry.dispose();
    (this.burstMesh.material as THREE.Material).dispose();
  }
}
