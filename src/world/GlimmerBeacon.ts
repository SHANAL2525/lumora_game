import * as THREE from "three";
import type { QualityProfile } from "../engine/QualityManager";
import type { InteractionPrompt, Vec3Tuple } from "../types/game";
import { createSoftOrbTexture } from "./ParticleTexture";

const WISP_COUNT = 22;

/**
 * First Mysterious Blue Glimmer at the northern woodland edge of Willowbrook.
 * Guiding magic beacon — NEVER a coin, collectible, or currency pickup.
 * Readable on Low quality without bloom via crisp luminous core & ground ring.
 */
export class GlimmerBeacon {
  readonly group = new THREE.Group();
  readonly worldPosition: THREE.Vector3;

  private readonly coreMesh: THREE.Mesh;
  private readonly coreMat: THREE.MeshBasicMaterial;
  private readonly haloMesh: THREE.Mesh;
  private readonly haloMat: THREE.MeshBasicMaterial;
  private readonly groundRingMesh: THREE.Mesh;
  private readonly groundRingMat: THREE.MeshBasicMaterial;
  private readonly wisps: THREE.Points;
  private readonly wispsMat: THREE.PointsMaterial;
  private readonly wispSeeds: Float32Array;
  private desiredLightIntensity = 0;

  private readonly discoveryRadiusSq: number;
  private readonly interactRadiusSq: number;

  private elapsed = 0;
  private reducedMotion = false;
  private inspected = false;
  private inspectPulseTimer = -1;
  private lowQuality = false;

  constructor(
    position: Vec3Tuple,
    discoveryRadius: number,
    interactRadius: number,
  ) {
    this.worldPosition = new THREE.Vector3(...position);
    this.discoveryRadiusSq = discoveryRadius * discoveryRadius;
    this.interactRadiusSq = interactRadius * interactRadius;

    this.group.name = "WoodlandEdgeBlueGlimmer";
    this.group.position.copy(this.worldPosition);

    // Subtle mossy stone marker nestled under the floating glimmer
    const stoneMat = new THREE.MeshStandardMaterial({
      color: "#525e60",
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    });
    const stoneGeo = new THREE.DodecahedronGeometry(0.46, 0);
    const stone = new THREE.Mesh(stoneGeo, stoneMat);
    stone.scale.set(1.35, 0.42, 1.2);
    stone.position.y = 0.12;
    stone.receiveShadow = true;
    this.group.add(stone);

    // Inner bright pale-blue guiding spark (readable even on Low without bloom)
    const coreGeo = new THREE.OctahedronGeometry(0.18, 1);
    this.coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color("#b4f6ff"),
      transparent: true,
      opacity: 0.95,
      toneMapped: false,
    });
    this.coreMesh = new THREE.Mesh(coreGeo, this.coreMat);
    this.coreMesh.position.y = 1.18;
    this.group.add(this.coreMesh);

    // Soft translucent azure aura sphere
    const haloGeo = new THREE.SphereGeometry(0.42, 16, 12);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color("#56d6ff"),
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.haloMesh = new THREE.Mesh(haloGeo, this.haloMat);
    this.haloMesh.position.y = 1.18;
    this.group.add(this.haloMesh);

    // Subtle ground guidance glow ring
    const ringGeo = new THREE.RingGeometry(0.56, 0.88, 28);
    ringGeo.rotateX(-Math.PI / 2);
    this.groundRingMat = new THREE.MeshBasicMaterial({
      color: "#6ce0ff",
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    this.groundRingMesh = new THREE.Mesh(ringGeo, this.groundRingMat);
    this.groundRingMesh.position.y = 0.06;
    this.group.add(this.groundRingMesh);

    // Drifting pale-blue guiding magic wisps (1 Points draw call)
    const wispPos = new Float32Array(WISP_COUNT * 3);
    this.wispSeeds = new Float32Array(WISP_COUNT * 3);
    for (let i = 0; i < WISP_COUNT; i++) {
      const a = (i / WISP_COUNT) * Math.PI * 2;
      const r = 0.25 + (i % 5) * 0.14;
      const y = 0.4 + (i / WISP_COUNT) * 1.45;
      this.wispSeeds[i * 3] = a;
      this.wispSeeds[i * 3 + 1] = r;
      this.wispSeeds[i * 3 + 2] = y;
      wispPos[i * 3] = Math.cos(a) * r;
      wispPos[i * 3 + 1] = y;
      wispPos[i * 3 + 2] = Math.sin(a) * r;
    }
    const wispGeo = new THREE.BufferGeometry();
    wispGeo.setAttribute("position", new THREE.BufferAttribute(wispPos, 3));
    this.wispsMat = new THREE.PointsMaterial({
      map: createSoftOrbTexture("rgba(230,255,255,1)", "rgba(120,235,255,0.55)", "rgba(80,200,255,0)"),
      color: "#9ef0ff",
      size: 0.24,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.wisps = new THREE.Points(wispGeo, this.wispsMat);
    this.group.add(this.wisps);
  }

  setInspected(inspected: boolean): void {
    this.inspected = inspected;
  }

  triggerInspectPulse(): void {
    this.inspected = true;
    this.inspectPulseTimer = 0;
  }

  applyQuality(profile: QualityProfile): void {
    this.lowQuality = profile.tier === "low";
    this.reducedMotion = profile.reducedMotion;
    this.wisps.visible = !this.lowQuality;
    this.desiredLightIntensity =
      profile.tier === "low" ? 0 : profile.tier === "medium" ? 0.9 : 1.5;
  }

  getDesiredLightIntensity(): number {
    return this.group.visible ? this.desiredLightIntensity : 0;
  }

  getActiveParticleCount(): number {
    return this.wisps.visible ? WISP_COUNT : 0;
  }

  isPlayerInDiscoveryRange(playerPos: THREE.Vector3): boolean {
    const dx = playerPos.x - this.worldPosition.x;
    const dz = playerPos.z - this.worldPosition.z;
    return dx * dx + dz * dz <= this.discoveryRadiusSq;
  }

  isPlayerInInteractRange(playerPos: THREE.Vector3): boolean {
    const dx = playerPos.x - this.worldPosition.x;
    const dz = playerPos.z - this.worldPosition.z;
    return dx * dx + dz * dz <= this.interactRadiusSq;
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    glimmerDiscovered: boolean,
    interactKeyLabel: string,
  ): InteractionPrompt | null {
    this.elapsed += dt;

    // Intermittent calm guiding glimmer pulse (steady gentle glow in reduced motion)
    const breathe = this.reducedMotion
      ? 0.85
      : 0.42 + 0.58 * Math.pow(0.5 + 0.5 * Math.sin(this.elapsed * 1.65), 1.4);

    let extraBurst = 0;
    if (this.inspectPulseTimer >= 0) {
      this.inspectPulseTimer += dt;
      const t = this.inspectPulseTimer / 1.15;
      if (t >= 1) {
        this.inspectPulseTimer = -1;
      } else {
        extraBurst = Math.sin(t * Math.PI) * 1.1;
      }
    }

    const baseY = this.reducedMotion ? 1.18 : 1.18 + Math.sin(this.elapsed * 2.1) * 0.14;
    this.coreMesh.position.y = baseY;
    this.haloMesh.position.y = baseY;
    if (!this.reducedMotion) {
      this.coreMesh.rotation.y += dt * 1.1;
      this.coreMesh.rotation.x = Math.sin(this.elapsed * 0.9) * 0.25;
    }

    const coreScale = (this.inspected ? 0.92 : 0.78 + breathe * 0.36) + extraBurst * 0.45;
    this.coreMesh.scale.setScalar(coreScale);
    this.coreMat.opacity = Math.min(1, 0.55 + breathe * 0.45 + extraBurst * 0.3);

    const haloScale = (0.85 + breathe * 0.55) + extraBurst * 1.4;
    this.haloMesh.scale.setScalar(haloScale);
    this.haloMat.opacity = Math.min(0.65, (0.16 + breathe * 0.24) + extraBurst * 0.3);

    this.groundRingMesh.scale.setScalar(0.92 + breathe * 0.16 + extraBurst * 1.25);
    this.groundRingMat.opacity = Math.min(0.7, 0.2 + breathe * 0.24 + extraBurst * 0.35);

    if (!this.lowQuality) {
      const baseLight = this.inspected ? 1.05 : 1.35;
      this.desiredLightIntensity = baseLight * (0.55 + breathe * 0.65 + extraBurst);
    } else {
      this.desiredLightIntensity = 0;
    }

    if (this.wisps.visible) {
      const posAttr = this.wisps.geometry.getAttribute("position") as THREE.BufferAttribute;
      const speed = this.reducedMotion ? 0.12 : 0.55;
      for (let i = 0; i < WISP_COUNT; i++) {
        const angle = this.wispSeeds[i * 3] + this.elapsed * speed * (i % 2 === 0 ? 1 : -0.75);
        const radius = this.wispSeeds[i * 3 + 1] + Math.sin(this.elapsed * 1.4 + i) * 0.08;
        const y = 0.42 + ((this.wispSeeds[i * 3 + 2] + this.elapsed * speed * 0.6) % 1.65);
        posAttr.setXYZ(i, Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      }
      posAttr.needsUpdate = true;
      this.wispsMat.opacity = 0.38 + breathe * 0.48;
    }

    if (glimmerDiscovered && this.isPlayerInInteractRange(playerPos)) {
      return {
        label: this.inspected ? "Mysterious Blue Glimmer" : "Inspect Mysterious Light",
        actionHint: interactKeyLabel,
        kind: "glimmer",
      };
    }

    return null;
  }

  dispose(): void {
    this.wispsMat.map?.dispose();
    this.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints) {
        const m = obj as THREE.Mesh;
        m.geometry.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) mat.dispose();
      }
    });
  }
}
