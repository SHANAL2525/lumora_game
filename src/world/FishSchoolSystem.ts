import * as THREE from "three";
import type { AssetManager } from "../engine/AssetManager";
import type { QualityProfile } from "../engine/QualityManager";
import {
  SILENT_POND_CENTER,
  SILENT_POND_SURFACE_Y,
  getWillowbrookHeight,
  sampleSilentPondInfo,
} from "./WillowbrookTerrain";

const MAX_FISH_POOL = 96;

interface FishSchoolLeader {
  species: "golden" | "silver" | "teal" | "moonfish";
  center: THREE.Vector3;
  orbitCenter: THREE.Vector3;
  orbitRadius: number;
  orbitAngle: number;
  orbitSpeed: number;
  targetDepthOffset: number;
  preferredScale: number;
}

interface FishAgent {
  schoolIdx: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scale: number;
  phase: number;
  maxSpeed: number;
  scatterTimer: number;
  offsetDir: THREE.Vector3;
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

/**
 * Optimized GPU-Instanced Boids-Inspired Fish Schooling System (1 draw call for all fish!).
 *
 * Varieties:
 * - Small Golden fish
 * - Silver freshwater fish
 * - Blue/Teal fish
 * - Rare subtly glowing magical Moonfish (drifts near submerged Fragment 01 as a natural clue!)
 *
 * Uses school-level flocking + lightweight same-school spacing (O(N), zero O(N^2) blowups!),
 * vertex-shader sinuous body & tail swimming animation, terrain/shoreline/surface avoidance,
 * gentle player proximity scattering + regrouping, and automatic distance sleep when far.
 */
export class FishSchoolSystem {
  readonly group = new THREE.Group();

  private readonly mesh: THREE.InstancedMesh;
  private readonly mat: THREE.ShaderMaterial;
  private readonly schools: FishSchoolLeader[] = [];
  private readonly agents: FishAgent[] = [];
  private readonly instanceGlowAttr: THREE.InstancedBufferAttribute;
  private readonly instancePhaseAttr: THREE.InstancedBufferAttribute;

  private activeFishCount = 48;
  private elapsed = 0;
  private reducedMotion = false;
  private updateAccum = 0;

  // Reusable scratch math (zero per-frame heap allocations!)
  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpForward = new THREE.Vector3(0, 0, 1);
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpSteer = new THREE.Vector3();
  private readonly tmpDiff = new THREE.Vector3();
  private readonly pondCenterVec = new THREE.Vector3(
    SILENT_POND_CENTER[0],
    SILENT_POND_SURFACE_Y - 1.5,
    SILENT_POND_CENTER[1],
  );

  private readonly caveGuidePos: THREE.Vector3;

  constructor(caveEntrancePos: [number, number, number], assets?: AssetManager) {
    this.group.name = "SilentPondFishSchools";
    this.caveGuidePos = new THREE.Vector3(...caveEntrancePos);
    const rng = mulberry32(991188);

    const geo = this.buildStylizedFishGeometry();
    const glowArray = new Float32Array(MAX_FISH_POOL);
    const phaseArray = new Float32Array(MAX_FISH_POOL);
    this.instanceGlowAttr = new THREE.InstancedBufferAttribute(glowArray, 1);
    this.instancePhaseAttr = new THREE.InstancedBufferAttribute(phaseArray, 1);
    geo.setAttribute("aGlow", this.instanceGlowAttr);
    geo.setAttribute("aPhase", this.instancePhaseAttr);

    this.mat = new THREE.ShaderMaterial({
      vertexColors: true,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(-0.6, 0.75, -0.3).normalize() },
      },
      vertexShader: `
        attribute float aGlow;
        attribute float aPhase;
        uniform float uTime;
        varying vec3 vColor;
        varying vec3 vNormalW;
        varying float vGlow;

        void main() {
          vec3 p = position;
          // Sinuous body & forked-tail undulation along local -Z tail length (head at +Z stays steady!)
          float tailFactor = clamp((-p.z + 0.08) / 0.45, 0.0, 1.0);
          float wag = sin(uTime * 8.6 + aPhase - tailFactor * 3.8) * 0.09 * tailFactor * tailFactor;
          p.x += wag;

          vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
          #ifdef USE_INSTANCING_COLOR
            vColor = instanceColor * color;
          #else
            vColor = color;
          #endif
          vGlow = aGlow;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        varying vec3 vColor;
        varying vec3 vNormalW;
        varying float vGlow;

        void main() {
          vec3 N = normalize(vNormalW);
          float ndl = dot(N, uSunDir) * 0.5 + 0.5;
          // Readable luminous fish scales underwater (golden, silver, teal & glowing Moonfish!)
          vec3 lit = vColor * (0.72 + ndl * 0.68);
          if (vGlow > 0.05) {
            lit += vec3(0.32, 0.85, 0.96) * vGlow * (0.72 + ndl * 0.48);
          }
          gl_FragColor = vec4(lit, 1.0);
        }
      `,
    });

    this.mesh = new THREE.InstancedMesh(geo, this.mat, MAX_FISH_POOL);
    this.mesh.name = "SilentPondInstancedFish";
    this.mesh.frustumCulled = false;

    // 5 coordinated schools spanning Shallow (2m), Intermediate (4–7m), and Deep Cave Entrance (9–11m) zones!
    this.schools.push(
      {
        // Rare Moonfish glide between deep center & the Hidden Underwater Cave Entrance as a natural clue!
        species: "moonfish",
        center: new THREE.Vector3(caveEntrancePos[0] + 4.5, caveEntrancePos[1] + 0.9, caveEntrancePos[2] + 1.5),
        orbitCenter: new THREE.Vector3(caveEntrancePos[0] + 5.2, caveEntrancePos[1] + 0.9, caveEntrancePos[2] + 1.8),
        orbitRadius: 4.8,
        orbitAngle: 0.4,
        orbitSpeed: 0.22,
        targetDepthOffset: 9.8,
        preferredScale: 1.48,
      },
      {
        species: "golden",
        center: new THREE.Vector3(SILENT_POND_CENTER[0] + 6.5, SILENT_POND_SURFACE_Y - 1.8, SILENT_POND_CENTER[1] + 3.2),
        orbitCenter: new THREE.Vector3(SILENT_POND_CENTER[0] + 5.8, SILENT_POND_SURFACE_Y - 1.7, SILENT_POND_CENTER[1] + 2.8),
        orbitRadius: 4.4,
        orbitAngle: 1.6,
        orbitSpeed: 0.34,
        targetDepthOffset: 1.85,
        preferredScale: 1.08,
      },
      {
        species: "silver",
        center: new THREE.Vector3(SILENT_POND_CENTER[0] - 4.8, SILENT_POND_SURFACE_Y - 3.6, SILENT_POND_CENTER[1] + 5.2),
        orbitCenter: new THREE.Vector3(SILENT_POND_CENTER[0] - 4.4, SILENT_POND_SURFACE_Y - 3.5, SILENT_POND_CENTER[1] + 4.8),
        orbitRadius: 4.8,
        orbitAngle: 3.1,
        orbitSpeed: -0.29,
        targetDepthOffset: 3.6,
        preferredScale: 1.18,
      },
      {
        species: "teal",
        center: new THREE.Vector3(SILENT_POND_CENTER[0] - 5.2, SILENT_POND_SURFACE_Y - 6.8, SILENT_POND_CENTER[1] - 4.8),
        orbitCenter: new THREE.Vector3(SILENT_POND_CENTER[0] - 4.6, SILENT_POND_SURFACE_Y - 6.6, SILENT_POND_CENTER[1] - 4.2),
        orbitRadius: 4.6,
        orbitAngle: 4.7,
        orbitSpeed: 0.27,
        targetDepthOffset: 6.8,
        preferredScale: 1.28,
      },
      {
        species: "silver",
        center: new THREE.Vector3(SILENT_POND_CENTER[0] + 4.2, SILENT_POND_SURFACE_Y - 4.8, SILENT_POND_CENTER[1] - 6.0),
        orbitCenter: new THREE.Vector3(SILENT_POND_CENTER[0] + 3.8, SILENT_POND_SURFACE_Y - 4.6, SILENT_POND_CENTER[1] - 5.4),
        orbitRadius: 4.2,
        orbitAngle: 2.4,
        orbitSpeed: -0.32,
        targetDepthOffset: 4.7,
        preferredScale: 1.12,
      },
    );

    const palette: Record<FishSchoolLeader["species"], string[]> = {
      golden: ["#e2a83e", "#f0bf56", "#cc8a2e"],
      silver: ["#a8c0cf", "#c4d8e4", "#89a5b8"],
      teal: ["#2f8aa8", "#3ea7ba", "#246e8e"],
      moonfish: ["#74eefc", "#9af6ff", "#5cdcf0"],
    };

    const col = new THREE.Color();
    // Interleave school assignment so even Low (10 fish) includes Golden, Silver, Teal AND rare Moonfish!
    const schoolPattern = [0, 1, 2, 3, 4, 1, 2, 3, 1, 0, 2, 3, 4, 1, 2, 3];

    for (let i = 0; i < MAX_FISH_POOL; i++) {
      const schoolIdx = schoolPattern[i % schoolPattern.length];
      const school = this.schools[schoolIdx];
      const a = rng() * Math.PI * 2;
      const r = 0.4 + rng() * 1.6;
      const startPos = new THREE.Vector3(
        school.center.x + Math.cos(a) * r,
        school.center.y + (rng() - 0.5) * 0.5,
        school.center.z + Math.sin(a) * r,
      );
      const bedY = getWillowbrookHeight(startPos.x, startPos.z);
      startPos.y = THREE.MathUtils.clamp(startPos.y, bedY + 0.42, SILENT_POND_SURFACE_Y - 0.35);

      const heading = a + Math.PI * 0.5;
      const speed = 0.85 + rng() * 0.45;
      this.agents.push({
        schoolIdx,
        pos: startPos,
        vel: new THREE.Vector3(Math.cos(heading) * speed, 0, Math.sin(heading) * speed),
        scale: school.preferredScale * (0.82 + rng() * 0.36),
        phase: rng() * Math.PI * 2,
        maxSpeed: school.species === "moonfish" ? 1.15 : 1.35 + rng() * 0.35,
        scatterTimer: 0,
        offsetDir: new THREE.Vector3((rng() - 0.5) * 1.4, (rng() - 0.5) * 0.35, (rng() - 0.5) * 1.4),
      });

      const colors = palette[school.species];
      col.set(colors[i % colors.length]);
      this.mesh.setColorAt(i, col);
      glowArray[i] = school.species === "moonfish" ? 1.0 : 0.0;
      phaseArray[i] = this.agents[i].phase;
    }

    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.instanceGlowAttr.needsUpdate = true;
    this.instancePhaseAttr.needsUpdate = true;
    this.group.add(this.mesh);

    // Upgrade seamlessly to our Blender 5.0 sculpted Sanctuary_Fish.glb geometry once streamed in!
    if (assets) {
      void assets
        .ensureSanctuaryAsset("Sanctuary_Fish")
        .then((scene) => {
          let fishGeo: THREE.BufferGeometry | null = null;
          scene.traverse((o) => {
            if (!fishGeo && (o as THREE.Mesh).isMesh) {
              fishGeo = (o as THREE.Mesh).geometry.clone();
            }
          });
          if (!fishGeo) return;
          const g = fishGeo as THREE.BufferGeometry;
          if (!g.getAttribute("color")) {
            const count = g.getAttribute("position").count;
            const c = new Float32Array(count * 3).fill(1);
            g.setAttribute("color", new THREE.BufferAttribute(c, 3));
          }
          g.setAttribute("aGlow", this.instanceGlowAttr);
          g.setAttribute("aPhase", this.instancePhaseAttr);
          const oldGeo = this.mesh.geometry;
          this.mesh.geometry = g;
          oldGeo.dispose();
        })
        .catch(() => undefined);
    }
  }

  /** Stylized lightweight faceted 3D fish geometry (head at +Z, forked tail at -Z, ~64 tris). */
  private buildStylizedFishGeometry(): THREE.BufferGeometry {
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    // Body cross-section rings from nose (+Z) to tail peduncle (-Z)
    const rings: { z: number; rx: number; ry: number; shade: number }[] = [
      { z: 0.24, rx: 0.008, ry: 0.012, shade: 1.05 }, // Nose tip
      { z: 0.14, rx: 0.068, ry: 0.095, shade: 1.02 }, // Head
      { z: 0.02, rx: 0.078, ry: 0.118, shade: 1.0 },  // Mid body
      { z: -0.11, rx: 0.044, ry: 0.072, shade: 0.92 }, // Taper
      { z: -0.22, rx: 0.014, ry: 0.026, shade: 0.85 }, // Peduncle
    ];
    const sides = 6;
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        const x = Math.cos(a) * ring.rx;
        const y = Math.sin(a) * ring.ry;
        positions.push(x, y, ring.z);
        // Lighter belly, richer dorsal tone
        const bellyTint = y < 0 ? 1.1 : 0.86;
        const sh = ring.shade * bellyTint;
        colors.push(sh, sh, sh);
      }
    }

    for (let r = 0; r < rings.length - 1; r++) {
      const a0 = r * sides;
      const b0 = (r + 1) * sides;
      for (let s = 0; s < sides; s++) {
        const sn = (s + 1) % sides;
        indices.push(a0 + s, b0 + s, b0 + sn);
        indices.push(a0 + s, b0 + sn, a0 + sn);
      }
    }

    // Forked caudal tail fin (double-sided)
    const tBase = positions.length / 3;
    positions.push(
      0, 0.015, -0.21,
      0, -0.015, -0.21,
      0, 0.135, -0.37,
      0, 0.0, -0.3,
      0, -0.125, -0.37,
    );
    for (let i = 0; i < 5; i++) colors.push(0.95, 0.98, 1.02);
    indices.push(
      tBase, tBase + 2, tBase + 3, tBase, tBase + 3, tBase + 2,
      tBase + 1, tBase + 3, tBase + 4, tBase + 1, tBase + 4, tBase + 3,
      tBase, tBase + 3, tBase + 1, tBase, tBase + 1, tBase + 3,
    );

    // Dorsal fin
    const dBase = positions.length / 3;
    positions.push(
      0, 0.095, 0.07,
      0, 0.175, -0.05,
      0, 0.068, -0.1,
    );
    for (let i = 0; i < 3; i++) colors.push(0.9, 0.96, 1.02);
    indices.push(dBase, dBase + 1, dBase + 2, dBase, dBase + 2, dBase + 1);

    // Left & right pectoral fins
    const pBase = positions.length / 3;
    positions.push(
      0.06, -0.02, 0.06, 0.155, -0.065, -0.04, 0.04, -0.03, -0.04,
      -0.06, -0.02, 0.06, -0.155, -0.065, -0.04, -0.04, -0.03, -0.04,
    );
    for (let i = 0; i < 6; i++) colors.push(0.94, 0.98, 1.04);
    indices.push(
      pBase, pBase + 1, pBase + 2, pBase, pBase + 2, pBase + 1,
      pBase + 3, pBase + 5, pBase + 4, pBase + 3, pBase + 4, pBase + 5,
    );

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  applyQuality(profile: QualityProfile): void {
    this.reducedMotion = profile.reducedMotion;
    // Profiled budgets matching Section 10: Low 10, Medium 24, High 48, Ultra 84
    if (profile.tier === "low") this.activeFishCount = 10;
    else if (profile.tier === "medium") this.activeFishCount = 24;
    else if (profile.tier === "high") this.activeFishCount = 48;
    else this.activeFishCount = 84;
    this.mesh.count = this.activeFishCount;
  }

  getActiveFishCount(): number {
    return this.mesh.visible ? this.activeFishCount : 0;
  }

  update(dt: number, playerPos: THREE.Vector3, cameraPos: THREE.Vector3): void {
    const camDistSq = cameraPos.distanceToSquared(this.pondCenterVec);
    // Distance sleep: keep distant fish inactive when exploring Willowbrook Village or Shrine!
    if (camDistSq > 58 * 58) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;

    const stepDt = this.reducedMotion ? dt * 0.3 : dt;
    this.elapsed += stepDt;
    this.mat.uniforms.uTime.value = this.elapsed;

    // Throttle simulation updates gently when mid-distance (> 28m) to preserve frame pacing
    if (camDistSq > 28 * 28) {
      this.updateAccum += dt;
      if (this.updateAccum < 0.05) return;
      dt = Math.min(0.08, this.updateAccum);
      this.updateAccum = 0;
    }

    // 1. Advance smooth wandering school centers inside the safe Silent Pond bounds
    for (let s = 0; s < this.schools.length; s++) {
      const sc = this.schools[s];
      sc.orbitAngle += sc.orbitSpeed * stepDt;
      if (sc.species === "moonfish") {
        // Rare Moonfish glide gracefully back and forth from deep center toward the hidden underwater cave entrance!
        const guideT = Math.sin(this.elapsed * 0.24) * 0.5 + 0.5;
        const tx = THREE.MathUtils.lerp(SILENT_POND_CENTER[0] - 2.5, this.caveGuidePos.x + 2.4, guideT) + Math.cos(sc.orbitAngle) * 1.8;
        const tz = THREE.MathUtils.lerp(SILENT_POND_CENTER[1] - 0.5, this.caveGuidePos.z + 0.8, guideT) + Math.sin(sc.orbitAngle) * 1.8;
        const bedY = getWillowbrookHeight(tx, tz);
        const targetY = THREE.MathUtils.clamp(
          THREE.MathUtils.lerp(SILENT_POND_SURFACE_Y - 7.8, this.caveGuidePos.y + 0.75, guideT) + Math.sin(this.elapsed * 0.7) * 0.45,
          bedY + 0.65,
          SILENT_POND_SURFACE_Y - 1.4,
        );
        sc.center.set(tx, targetY, tz);
        continue;
      }
      const wobble = 1.0 + Math.sin(sc.orbitAngle * 1.7 + s) * 0.24;
      const tx = sc.orbitCenter.x + Math.cos(sc.orbitAngle) * sc.orbitRadius * wobble;
      const tz = sc.orbitCenter.z + Math.sin(sc.orbitAngle) * sc.orbitRadius * (1.0 - (wobble - 1.0) * 0.4);
      const bedY = getWillowbrookHeight(tx, tz);
      const targetY = THREE.MathUtils.clamp(
        SILENT_POND_SURFACE_Y - sc.targetDepthOffset + Math.sin(this.elapsed * 0.65 + s * 1.4) * 0.28,
        bedY + 0.55,
        SILENT_POND_SURFACE_Y - 0.42,
      );
      sc.center.set(tx, targetY, tz);
    }

    // 2. O(N) school-level Boids update for active fish only
    const n = this.activeFishCount;
    const playerInPondArea =
      Math.hypot(playerPos.x - SILENT_POND_CENTER[0], playerPos.z - SILENT_POND_CENTER[1]) < 18.5 &&
      playerPos.y < SILENT_POND_SURFACE_Y + 0.4;

    for (let i = 0; i < n; i++) {
      const fish = this.agents[i];
      const school = this.schools[fish.schoolIdx];

      if (fish.scatterTimer > 0) {
        fish.scatterTimer = Math.max(0, fish.scatterTimer - dt);
      }

      // Cohesion toward moving school target (+ gentle individual personal offset)
      this.tmpSteer.set(
        school.center.x + fish.offsetDir.x - fish.pos.x,
        school.center.y + fish.offsetDir.y - fish.pos.y,
        school.center.z + fish.offsetDir.z - fish.pos.z,
      );
      const cohesionWeight = fish.scatterTimer > 0 ? 0.55 : 1.75;
      this.tmpSteer.multiplyScalar(cohesionWeight);

      // Lightweight local separation against 2 neighboring indices in the same ring (O(1) per fish!)
      for (let k = 1; k <= 2; k++) {
        const peer = this.agents[(i + k * 3) % n];
        this.tmpDiff.subVectors(fish.pos, peer.pos);
        const dSq = this.tmpDiff.lengthSq();
        if (dSq > 1e-4 && dSq < 0.72 * 0.72) {
          const inv = (0.72 - Math.sqrt(dSq)) / Math.sqrt(dSq);
          this.tmpSteer.addScaledVector(this.tmpDiff, inv * 2.8);
        }
      }

      // Gentle scatter when Kiro swims close, regrouping smoothly once Kiro passes!
      if (playerInPondArea) {
        this.tmpDiff.set(
          fish.pos.x - playerPos.x,
          fish.pos.y - (playerPos.y + 0.7),
          fish.pos.z - playerPos.z,
        );
        const pDistSq = this.tmpDiff.lengthSq();
        if (pDistSq < 3.4 * 3.4 && pDistSq > 1e-4) {
          const pDist = Math.sqrt(pDistSq);
          const panic = (1.0 - pDist / 3.4) * 5.6;
          this.tmpSteer.addScaledVector(this.tmpDiff, panic / pDist);
          fish.scatterTimer = 1.4;
        }
      }

      // Soft shoreline & underwater terrain / surface containment
      const pond = sampleSilentPondInfo(fish.pos.x, fish.pos.z);
      if (pond.rNorm > 0.74) {
        const pull = (pond.rNorm - 0.74) * 8.5;
        this.tmpSteer.x -= pond.shoreDirX * pull;
        this.tmpSteer.z -= pond.shoreDirZ * pull;
      }
      const bedY = getWillowbrookHeight(fish.pos.x, fish.pos.z);
      if (fish.pos.y < bedY + 0.48) {
        this.tmpSteer.y += (bedY + 0.48 - fish.pos.y) * 7.5;
      }
      if (fish.pos.y > SILENT_POND_SURFACE_Y - 0.38) {
        this.tmpSteer.y -= (fish.pos.y - (SILENT_POND_SURFACE_Y - 0.38)) * 8.0;
      }

      // Integrate velocity with smooth turning & speed clamping
      fish.vel.addScaledVector(this.tmpSteer, stepDt);
      const speed = fish.vel.length();
      const targetMax = fish.scatterTimer > 0 ? fish.maxSpeed * 1.75 : fish.maxSpeed;
      const minSpeed = fish.maxSpeed * 0.42;
      if (speed > targetMax) {
        fish.vel.multiplyScalar(targetMax / speed);
      } else if (speed < minSpeed && speed > 1e-4) {
        fish.vel.multiplyScalar(minSpeed / speed);
      }

      fish.pos.addScaledVector(fish.vel, stepDt);
      // Hard clamp safely inside water column so fish NEVER poke above surface or clip floor
      const clampedBed = getWillowbrookHeight(fish.pos.x, fish.pos.z);
      fish.pos.y = THREE.MathUtils.clamp(
        fish.pos.y,
        clampedBed + 0.28,
        SILENT_POND_SURFACE_Y - 0.28,
      );

      // Build instance transform facing travel direction
      this.tmpDir.copy(fish.vel);
      if (this.tmpDir.lengthSq() > 1e-4) {
        this.tmpDir.normalize();
        this.tmpQuat.setFromUnitVectors(this.tmpForward, this.tmpDir);
      }
      this.tmpScale.setScalar(fish.scale);
      this.tmpMatrix.compose(fish.pos, this.tmpQuat, this.tmpScale);
      this.mesh.setMatrixAt(i, this.tmpMatrix);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
