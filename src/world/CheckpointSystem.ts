import * as THREE from "three";
import type { CheckpointPlacement, InteractionPrompt } from "../types/game";

interface CheckpointNode {
  def: CheckpointPlacement;
  worldPos: THREE.Vector3;
  spawnPos: THREE.Vector3;
  crystal: THREE.Mesh;
  crystalMat: THREE.MeshStandardMaterial;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  beam: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  activated: boolean;
  pulseTimer: number;
}

export class CheckpointSystem {
  readonly group = new THREE.Group();
  private readonly nodes: CheckpointNode[] = [];
  private readonly sharedPedestalGeo: THREE.CylinderGeometry;
  private readonly sharedPedestalMat: THREE.MeshStandardMaterial;
  private readonly sharedCrystalGeo: THREE.OctahedronGeometry;
  private readonly sharedRingGeo: THREE.TorusGeometry;
  private readonly sharedBeamGeo: THREE.CylinderGeometry;
  private elapsed = 0;

  constructor(placements: CheckpointPlacement[]) {
    this.group.name = "CheckpointSystem";

    this.sharedPedestalGeo = new THREE.CylinderGeometry(0.42, 0.56, 0.36, 7);
    this.sharedPedestalMat = new THREE.MeshStandardMaterial({
      color: "#9aa8be",
      roughness: 0.85,
      metalness: 0.05,
      flatShading: true,
    });
    this.sharedCrystalGeo = new THREE.OctahedronGeometry(0.32, 0);
    this.sharedRingGeo = new THREE.TorusGeometry(0.54, 0.045, 8, 24);
    this.sharedBeamGeo = new THREE.CylinderGeometry(0.28, 0.44, 3.6, 12, 1, true);

    for (const def of placements) {
      const worldPos = new THREE.Vector3(...def.position);
      const offset = def.spawnOffset ?? [0, 0.05, 1.0];
      const spawnPos = new THREE.Vector3(
        worldPos.x + offset[0],
        worldPos.y + offset[1],
        worldPos.z + offset[2],
      );

      const container = new THREE.Group();
      container.position.copy(worldPos);

      const pedestal = new THREE.Mesh(this.sharedPedestalGeo, this.sharedPedestalMat);
      pedestal.position.y = 0.18;
      pedestal.castShadow = true;
      pedestal.receiveShadow = true;
      container.add(pedestal);

      const crystalMat = new THREE.MeshStandardMaterial({
        color: "#8ab8e6",
        emissive: "#2f6fb5",
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.2,
        flatShading: true,
      });
      const crystal = new THREE.Mesh(this.sharedCrystalGeo, crystalMat);
      crystal.position.y = 1.05;
      container.add(crystal);

      const ringMat = new THREE.MeshBasicMaterial({
        color: "#60c5ff",
        transparent: true,
        opacity: 0.45,
      });
      const ring = new THREE.Mesh(this.sharedRingGeo, ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.4;
      container.add(ring);

      const beamMat = new THREE.MeshBasicMaterial({
        color: "#6fffe9",
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const beam = new THREE.Mesh(this.sharedBeamGeo, beamMat);
      beam.position.y = 2.0;
      container.add(beam);

      this.group.add(container);
      this.nodes.push({
        def,
        worldPos,
        spawnPos,
        crystal,
        crystalMat,
        ring,
        ringMat,
        beam,
        beamMat,
        activated: false,
        pulseTimer: 0,
      });
    }
  }

  resetAll(): void {
    for (const n of this.nodes) {
      n.activated = false;
      n.pulseTimer = 0;
      n.crystalMat.color.set("#8ab8e6");
      n.crystalMat.emissive.set("#2f6fb5");
      n.crystalMat.emissiveIntensity = 0.45;
      n.ringMat.color.set("#60c5ff");
      n.ringMat.opacity = 0.45;
      n.beamMat.opacity = 0;
    }
  }

  getActivatedCount(): number {
    let count = 0;
    for (const n of this.nodes) if (n.activated) count += 1;
    return count;
  }

  update(
    dt: number,
    playerFeetPos: THREE.Vector3,
    interactPressed: boolean,
    onActivate: (checkpointName: string, spawnPos: THREE.Vector3, facingY?: number) => void,
    interactHint = "E",
  ): InteractionPrompt | null {
    this.elapsed += dt;
    let prompt: InteractionPrompt | null = null;

    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      n.crystal.rotation.y = this.elapsed * (n.activated ? 2.1 : 0.9) + i;
      n.crystal.position.y = 1.06 + Math.sin(this.elapsed * 2.4 + i) * 0.12;
      n.ring.scale.setScalar(1 + Math.sin(this.elapsed * 3.0 + i) * 0.06);

      if (n.pulseTimer > 0) {
        n.pulseTimer = Math.max(0, n.pulseTimer - dt);
        n.beamMat.opacity = 0.12 + (n.pulseTimer / 1.4) * 0.36;
      } else if (n.activated) {
        n.beamMat.opacity = 0.1 + Math.sin(this.elapsed * 2.6) * 0.04;
      }

      const dx = playerFeetPos.x - n.worldPos.x;
      const dy = playerFeetPos.y - n.worldPos.y;
      const dz = playerFeetPos.z - n.worldPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      // Auto-activate when walking close (or immediately on E / Interact within 3.2m)
      if (!n.activated && (distSq < 2.2 * 2.2 || (interactPressed && distSq < 3.4 * 3.4))) {
        n.activated = true;
        n.pulseTimer = 1.4;
        n.crystalMat.color.set("#fff08a");
        n.crystalMat.emissive.set("#44ffe0");
        n.crystalMat.emissiveIntensity = 1.65;
        n.ringMat.color.set("#ffe159");
        n.ringMat.opacity = 0.88;
        onActivate(n.def.name, n.spawnPos, n.def.facingY);
      } else if (!n.activated && distSq < 3.4 * 3.4) {
        prompt = {
          label: `Light ${n.def.name}`,
          actionHint: interactHint,
          kind: "checkpoint",
        };
      }
    }

    return prompt;
  }

  dispose(): void {
    this.sharedPedestalGeo.dispose();
    this.sharedPedestalMat.dispose();
    this.sharedCrystalGeo.dispose();
    this.sharedRingGeo.dispose();
    this.sharedBeamGeo.dispose();
    for (const n of this.nodes) {
      n.crystalMat.dispose();
      n.ringMat.dispose();
      n.beamMat.dispose();
    }
    this.nodes.length = 0;
  }
}
