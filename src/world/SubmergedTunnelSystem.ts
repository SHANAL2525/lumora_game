import * as THREE from "three";
import type { AssetManager } from "../engine/AssetManager";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { QualityProfile } from "../engine/QualityManager";
import type { Vec3Tuple } from "../types/game";
import { createSoftOrbTexture } from "./ParticleTexture";
import type { WaterVolumeProvider } from "./WaterVolumeSystem";
import {
  SANCTUARY_WATER_Y,
  SILENT_POND_CAVE_MOUTH,
  SILENT_POND_SURFACE_Y,
} from "./WillowbrookTerrain";

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

interface TubeFrame {
  t: number;
  point: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
}

interface TunnelWaypointSpec {
  t: number;
  label: string;
  reverseLabel: string;
}

const ACTIVE_CRYSTAL_LIGHTS = 4;

const WAYPOINTS: TunnelWaypointSpec[] = [
  { t: 0.14, label: "Underwater Cave Arch", reverseLabel: "Silent Pond Exit" },
  { t: 0.34, label: "Crystal Bend", reverseLabel: "Crystal Bend" },
  { t: 0.54, label: "Crystal Grotto", reverseLabel: "Crystal Grotto" },
  { t: 0.74, label: "Rising Passage", reverseLabel: "Ancient Archway" },
  { t: 0.92, label: "Glowing Sanctuary Opening", reverseLabel: "Rising Passage" },
];

/**
 * Physical ~72m Sculpted Underwater Cave Tunnel connecting The Silent Pond's deep
 * northwest cave mouth directly into the Hidden Sanctuary arrival lagoon.
 *
 * - Twist-free world-up parallel transport cross-sections (flat rocky floor, vaulted ceiling, organic walls)
 * - Navigable ~5.4m wide x ~4.6m tall interior collision channel (4-6 Kiro widths + smooth camera room)
 * - Simplified airtight Rapier trimesh collision tube + entrance/exit collars (0 per-crystal colliders!)
 * - Dark underwater shader with animated caustics, analytical turquoise glow from 14 crystal beacons,
 *   and gradual luminous skylight reveal approaching the Sanctuary water opening
 * - 100% GPU-instanced Blender Crystal Clusters, Ruin Arches, Ancient Stone Waymarkers,
 *   bioluminescent swaying cave plants, flowing current bubble trails & 18 guided Moonfish
 */
export class SubmergedTunnelSystem implements WaterVolumeProvider {
  readonly id = "submerged_tunnel";
  readonly swimmable = true;
  readonly group = new THREE.Group();
  readonly curve: THREE.CatmullRomCurve3;
  readonly caveMouthPos: THREE.Vector3;
  readonly sanctuaryExitPos: THREE.Vector3;
  readonly tunnelLengthMeters: number;

  private readonly samplePoints: THREE.Vector3[];
  private readonly sampleFrames: TubeFrame[];
  private readonly crystalLightPositions: THREE.Vector3[] = [];
  private readonly activeCrystalLights: THREE.Vector3[] = Array.from(
    { length: ACTIVE_CRYSTAL_LIGHTS },
    () => new THREE.Vector3(0, -100, 0),
  );
  private readonly nearestLightDists = new Float32Array(ACTIVE_CRYSTAL_LIGHTS);
  private readonly nearestLightIdx = new Int32Array(ACTIVE_CRYSTAL_LIGHTS);
  private readonly crystalTransforms: {
    pos: Vec3Tuple;
    rot: Vec3Tuple;
    scale: Vec3Tuple;
  }[] = [];
  private readonly archTransforms: {
    pos: Vec3Tuple;
    rot: Vec3Tuple;
    scale: Vec3Tuple;
  }[] = [];

  private readonly tubeMat: THREE.ShaderMaterial;
  private readonly plantMat: THREE.ShaderMaterial;
  private readonly skylightMat: THREE.ShaderMaterial;
  private readonly bubblePoints: THREE.Points;
  private readonly bubbleMeta: Float32Array; // [t0, speed, offRight, offUp]
  private readonly sporePoints: THREE.Points;
  private readonly sporeMat: THREE.ShaderMaterial;
  private readonly tunnelFishMesh: THREE.InstancedMesh;
  private readonly tunnelFishMat: THREE.ShaderMaterial;
  private readonly tunnelFishPhases: number[] = [];
  private readonly tunnelFishSpeeds: number[] = [];
  private readonly tunnelFishOffsets: THREE.Vector2[] = [];
  private readonly fallbackCrystalGroup = new THREE.Group();
  private readonly skylightGroup = new THREE.Group();
  private readonly caveRockMount = new THREE.Group();

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpTan = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpLookTarget = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpLookMat = new THREE.Matrix4();
  private readonly worldUp = new THREE.Vector3(0, 1, 0);

  private elapsed = 0;
  private reducedMotion = false;
  private disposed = false;

  constructor(assets: AssetManager, physics: PhysicsWorld) {
    this.group.name = "SubmergedSanctuaryTunnel";
    const rng = mulberry32(884219);

    // Smooth, organic ~64m winding underwater cave spline from Silent Pond deep trench
    // through gently curved crystal chambers and sweeping smoothly UPWARD directly into the Sanctuary lagoon!
    this.curve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(SILENT_POND_CAVE_MOUTH[0] + 2.6, -9.5, SILENT_POND_CAVE_MOUTH[2] + 1.0), // Wide open Silent Pond deep trench overlap!
        new THREE.Vector3(-47.4, -10.2, -93.4), // Natural cave entrance vestibule
        new THREE.Vector3(-56.6, -10.7, -98.8), // First smooth bend northwest
        new THREE.Vector3(-63.2, -10.9, -109.6), // Scenic Crystal Grotto widening (mid-tunnel cull boundary!)
        new THREE.Vector3(-73.2, -9.8, -116.4), // Ancient marked archway curve
        new THREE.Vector3(-81.6, -6.9, -118.2), // Gradually ascending luminous passage
        new THREE.Vector3(-85.4, -3.9, -118.0), // Rising skylight chimney curve (twist-free!)
        new THREE.Vector3(-86.2, -1.65, -118.0), // Flush directly into Hidden Sanctuary arrival lagoon water opening!
      ],
      false,
      "catmullrom",
      0.5,
    );
    this.caveMouthPos = new THREE.Vector3(...SILENT_POND_CAVE_MOUTH);
    this.sanctuaryExitPos = new THREE.Vector3(-86.2, -1.65, -118.0);
    this.tunnelLengthMeters = this.curve.getLength();

    // Compute twist-free world-up parallel transport frames along the entire cave spine!
    this.sampleFrames = this.computeUpAlignedFrames(64);
    this.samplePoints = this.sampleFrames.map((f) => f.point);

    // 1. Pre-plan 14 luminous crystal cluster locations along alternating cave walls + scenic grotto alcove
    this.planCrystalAndArchTransforms(rng);

    // 2. Build Continuous Twist-Free Visual Cave Tube + Simplified Airtight Rapier Collision Tube
    const { visualGeo, colGeo } = this.buildTunnelTubeGeometries(rng);
    this.tubeMat = this.createDarkCaveWallMaterial();
    const tubeMesh = new THREE.Mesh(visualGeo, this.tubeMat);
    tubeMesh.name = "SubmergedTunnelRockTube";
    tubeMesh.receiveShadow = false;
    tubeMesh.castShadow = false;
    this.group.add(tubeMesh);
    this.ownedGeometries.push(visualGeo);
    this.ownedMaterials.push(this.tubeMat);

    // Authoritative simplified smooth Rapier collision tube (walls, floor, ceiling & skylight exit rim!)
    const colGroup = new THREE.Group();
    colGroup.add(new THREE.Mesh(colGeo));
    physics.addStaticTrimeshFromGroup(colGroup, [0, 0, 0], 0, [1, 1, 1]);
    colGeo.dispose();

    // 3. Natural Irregular Underwater Cave Entrance Framing (boulders, rock brow & dry-shore roof seal!)
    this.buildNaturalCaveEntranceFrame(physics, rng);

    // 4. Fallback crystal spires (hidden once Blender GLB loads) + Carved Ancient Stone Waymarkers
    this.buildFallbackCrystalsAndWaymarkers(rng);

    // 5. GPU-Instanced Bioluminescent Underwater Cave Plants & Swaying Kelp Fronds
    this.plantMat = this.buildCaveAquaticPlants(rng);

    // 6. Visible Luminous Sanctuary Skylight Reveal Shafts inside the final upward chimney!
    this.skylightMat = this.buildSanctuarySkylightShafts();

    // 7. Flowing Current Bubble Trails (stream forward along the passage & rise into the Sanctuary!)
    const bubbleCount = 116;
    this.bubbleMeta = new Float32Array(bubbleCount * 4);
    const bPos = new Float32Array(bubbleCount * 3);
    for (let i = 0; i < bubbleCount; i++) {
      const t0 = i < 24 ? rng() * 0.09 : i < 88 ? 0.04 + rng() * 0.86 : 0.84 + rng() * 0.16;
      const spd = i < 88 ? 0.022 + rng() * 0.016 : 0.036 + rng() * 0.018;
      const offR = (rng() - 0.5) * 3.1;
      const offU = -1.6 + rng() * 2.5;
      this.bubbleMeta[i * 4] = t0;
      this.bubbleMeta[i * 4 + 1] = spd;
      this.bubbleMeta[i * 4 + 2] = offR;
      this.bubbleMeta[i * 4 + 3] = offU;
      const fr = this.sampleFrameAt(t0);
      bPos[i * 3] = fr.point.x + fr.right.x * offR + fr.up.x * offU;
      bPos[i * 3 + 1] = fr.point.y + fr.right.y * offR + fr.up.y * offU;
      bPos[i * 3 + 2] = fr.point.z + fr.right.z * offR + fr.up.z * offU;
    }
    const bubbleGeo = new THREE.BufferGeometry();
    bubbleGeo.setAttribute("position", new THREE.BufferAttribute(bPos, 3));
    const bubbleTex = createSoftOrbTexture(
      "rgba(225,255,255,0.92)",
      "rgba(104,228,246,0.48)",
      "rgba(16,96,142,0)",
    );
    const bubbleMat = new THREE.PointsMaterial({
      map: bubbleTex,
      color: "#baf6ff",
      size: 0.19,
      transparent: true,
      opacity: 0.66,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.bubblePoints = new THREE.Points(bubbleGeo, bubbleMat);
    this.bubblePoints.name = "SubmergedTunnelFlowBubbles";
    this.bubblePoints.frustumCulled = false;
    this.group.add(this.bubblePoints);
    this.ownedGeometries.push(bubbleGeo);
    this.ownedMaterials.push(bubbleMat);
    this.ownedTextures.push(bubbleTex);

    // 8. Subtle Suspended Underwater Magical Motes animated 100% on GPU (0 CPU loops / 0 buffer uploads!)
    const sporeCount = 68;
    const sPos = new Float32Array(sporeCount * 3);
    const sPhase = new Float32Array(sporeCount);
    for (let i = 0; i < sporeCount; i++) {
      const t = 0.05 + rng() * 0.93;
      const fr = this.sampleFrameAt(t);
      const offR = (rng() - 0.5) * 4.4;
      const offU = (rng() - 0.5) * 3.0;
      sPos[i * 3] = fr.point.x + fr.right.x * offR + fr.up.x * offU;
      sPos[i * 3 + 1] = fr.point.y + fr.right.y * offR + fr.up.y * offU;
      sPos[i * 3 + 2] = fr.point.z + fr.right.z * offR + fr.up.z * offU;
      sPhase[i] = i;
    }
    const sporeGeo = new THREE.BufferGeometry();
    sporeGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
    sporeGeo.setAttribute("aPhase", new THREE.BufferAttribute(sPhase, 1));
    this.sporeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uMap: { value: bubbleTex },
      },
      vertexShader: `
        attribute float aPhase;
        uniform float uTime;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          p.x += sin(uTime * 0.55 + aPhase * 0.8) * 0.26;
          p.y += sin(uTime * 0.72 + aPhase * 1.1) * 0.22;
          p.z += cos(uTime * 0.60 + aPhase * 0.7) * 0.26;
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          float dist = max(1.0, -mvPosition.z);
          gl_PointSize = clamp(92.0 / dist, 2.0, 14.0);
          vAlpha = 0.52 * smoothstep(20.0, 5.0, dist);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          if (tex.a < 0.04) discard;
          gl_FragColor = vec4(vec3(0.43, 0.94, 0.91) * tex.rgb, tex.a * vAlpha);
        }
      `,
    });
    this.sporePoints = new THREE.Points(sporeGeo, this.sporeMat);
    this.sporePoints.name = "SubmergedTunnelMotes";
    this.sporePoints.frustumCulled = false;
    this.group.add(this.sporePoints);
    this.ownedGeometries.push(sporeGeo);
    this.ownedMaterials.push(this.sporeMat);

    // 9. 18 Guided Tunnel Moonfish swimming steadily FORWARD toward the Hidden Sanctuary (1 InstancedMesh!)
    const fishCount = 18;
    const fGeo = new THREE.ConeGeometry(0.11, 0.46, 5);
    fGeo.rotateX(Math.PI * 0.5);
    this.tunnelFishMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        uniform float uTime;
        varying float vShade;
        void main() {
          vec3 p = position;
          float tail = clamp((-p.z + 0.05) * 2.2, 0.0, 1.0);
          p.x += sin(uTime * 9.5 + float(gl_InstanceID) * 1.4 - tail * 3.6) * 0.06 * tail;
          vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
          vShade = 0.72 + 0.28 * normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal).y;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying float vShade;
        void main() {
          vec3 col = mix(vec3(0.20, 0.76, 0.92), vec3(0.74, 0.98, 1.0), vShade);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.tunnelFishMesh = new THREE.InstancedMesh(fGeo, this.tunnelFishMat, fishCount);
    this.tunnelFishMesh.name = "SubmergedTunnelMoonfish";
    this.tunnelFishMesh.frustumCulled = false;
    // Group into 4 coordinated leading pods swimming steadily from pond mouth -> Sanctuary!
    for (let i = 0; i < fishCount; i++) {
      const podIdx = i % 4;
      const memberIdx = Math.floor(i / 4);
      this.tunnelFishPhases.push((podIdx * 0.24 + memberIdx * 0.016 + rng() * 0.01) % 1.0);
      this.tunnelFishSpeeds.push(0.022 + (podIdx % 2) * 0.004 + rng() * 0.003);
      this.tunnelFishOffsets.push(
        new THREE.Vector2((memberIdx - 2) * 0.42 + (rng() - 0.5) * 0.4, (rng() - 0.5) * 1.15),
      );
    }
    this.group.add(this.tunnelFishMesh);
    this.ownedGeometries.push(fGeo);
    this.ownedMaterials.push(this.tunnelFishMat);

    // 10. Stream & GPU-Instance Blender 5.0 Crystal Clusters, Ruin Arches & Stylized Fish!
    this.hydrateBlenderProps(assets);
  }

  /**
   * Computes twist-free world-up aligned frames along the 3D cave spline so the rocky floor
   * stays cleanly downward and vaulted ceiling stays overhead across every S-curve bend!
   */
  private computeUpAlignedFrames(segments: number): TubeFrame[] {
    const frames: TubeFrame[] = [];
    const prevRight = new THREE.Vector3(0, 0, -1);

    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const point = this.curve.getPointAt(t);
      const tangent = this.curve.getTangentAt(t).normalize();

      const right = new THREE.Vector3().crossVectors(tangent, this.worldUp);
      if (right.lengthSq() < 0.015) {
        // Near-vertical ascent chimney: project previous right cleanly orthogonal to tangent
        right.copy(prevRight).addScaledVector(tangent, -prevRight.dot(tangent)).normalize();
      } else {
        right.normalize();
        if (i > 0 && right.dot(prevRight) < 0) right.negate();
      }
      prevRight.copy(right);
      const up = new THREE.Vector3().crossVectors(right, tangent).normalize();
      frames.push({ t, point, tangent, right, up });
    }
    return frames;
  }

  private sampleFrameAt(t: number): TubeFrame {
    const clamped = THREE.MathUtils.clamp(t, 0, 1);
    const idx = Math.min(
      this.sampleFrames.length - 1,
      Math.round(clamped * (this.sampleFrames.length - 1)),
    );
    return this.sampleFrames[idx];
  }

  /** Zero-allocation O(1) interpolated frame lookup along precomputed spline (~50x faster than CatmullRomCurve3.getPointAt). */
  private sampleFrameLerped(
    t: number,
    outPos: THREE.Vector3,
    outTan: THREE.Vector3,
    outRight: THREE.Vector3,
    outUp: THREE.Vector3,
  ): void {
    const maxIdx = this.sampleFrames.length - 1;
    const f = THREE.MathUtils.clamp(t, 0, 1) * maxIdx;
    const i0 = Math.min(maxIdx, Math.floor(f));
    const i1 = Math.min(maxIdx, i0 + 1);
    const a = f - i0;
    const f0 = this.sampleFrames[i0];
    const f1 = this.sampleFrames[i1];
    outPos.lerpVectors(f0.point, f1.point, a);
    outTan.lerpVectors(f0.tangent, f1.tangent, a).normalize();
    outRight.lerpVectors(f0.right, f1.right, a).normalize();
    outUp.lerpVectors(f0.up, f1.up, a).normalize();
  }

  /** Selects the 4 closest tunnel crystal beacons to the camera (0 allocations, cuts per-pixel wall shader loop by 71%!). */
  private updateNearestCrystalLights(cameraPos: THREE.Vector3): void {
    const k = ACTIVE_CRYSTAL_LIGHTS;
    for (let j = 0; j < k; j++) {
      this.nearestLightDists[j] = Infinity;
      this.nearestLightIdx[j] = -1;
    }
    for (let i = 0; i < this.crystalLightPositions.length; i++) {
      const d2 = this.crystalLightPositions[i].distanceToSquared(cameraPos);
      if (d2 >= this.nearestLightDists[k - 1]) continue;
      let pos = k - 1;
      while (pos > 0 && d2 < this.nearestLightDists[pos - 1]) {
        this.nearestLightDists[pos] = this.nearestLightDists[pos - 1];
        this.nearestLightIdx[pos] = this.nearestLightIdx[pos - 1];
        pos -= 1;
      }
      this.nearestLightDists[pos] = d2;
      this.nearestLightIdx[pos] = i;
    }
    for (let j = 0; j < k; j++) {
      const idx = this.nearestLightIdx[j];
      if (idx >= 0) {
        this.activeCrystalLights[j].copy(this.crystalLightPositions[idx]);
      } else {
        this.activeCrystalLights[j].set(0, -100, 0);
      }
    }
  }

  private planCrystalAndArchTransforms(rng: () => number): void {
    // 12 evenly spaced route crystals (every ~5.5m!) + 2 scenic Crystal Grotto alcove clusters = 14 beacons!
    const stops: { t: number; side: number; alcove?: boolean }[] = [
      { t: 0.02, side: 1 },
      { t: 0.04, side: -1 },
      { t: 0.13, side: 1 },
      { t: 0.22, side: -1 },
      { t: 0.31, side: 1 },
      { t: 0.40, side: -1 },
      { t: 0.47, side: -1, alcove: true }, // Optional scenic outer alcove crystal pocket!
      { t: 0.51, side: 1 },
      { t: 0.59, side: -1 },
      { t: 0.68, side: 1 },
      { t: 0.77, side: -1 },
      { t: 0.85, side: 1 },
      { t: 0.91, side: -1 },
      { t: 0.96, side: 1 },
    ];

    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      const fr = this.sampleFrameAt(s.t);
      const latDist = s.alcove ? 3.85 : 2.48 + (i === 0 || i === 1 ? 0.95 : 0);
      const upOff = s.alcove ? -1.45 : -1.55 + (i % 3) * 0.35;
      const px = fr.point.x + fr.right.x * s.side * latDist + fr.up.x * upOff;
      const py = fr.point.y + fr.right.y * s.side * latDist + fr.up.y * upOff;
      const pz = fr.point.z + fr.right.z * s.side * latDist + fr.up.z * upOff;

      const sc = s.alcove ? 1.18 : 0.78 + (i % 3) * 0.16;
      const inwardYaw = Math.atan2(-fr.right.x * s.side, -fr.right.z * s.side);
      this.crystalTransforms.push({
        pos: [px, py, pz],
        rot: [(rng() - 0.5) * 0.25, inwardYaw, s.side * -0.32],
        scale: [sc, sc, sc],
      });
      this.crystalLightPositions.push(new THREE.Vector3(px, py + 0.75 * sc, pz));
    }

    // 4 weathered carved ancient stone arches seated cleanly INSIDE the vaulted cave roof!
    for (const t of [0.09, 0.35, 0.62, 0.79]) {
      const fr = this.sampleFrameAt(t);
      const yaw = Math.atan2(fr.tangent.x, fr.tangent.z);
      const sc = t < 0.12 ? 0.96 : 0.84;
      this.archTransforms.push({
        pos: [fr.point.x, fr.point.y - 2.42, fr.point.z],
        rot: [0, yaw, 0],
        scale: [sc, sc, sc],
      });
    }
  }

  private buildTunnelTubeGeometries(rng: () => number): {
    visualGeo: THREE.BufferGeometry;
    colGeo: THREE.BufferGeometry;
  } {
    const buildMesh = (
      lengthSegs: number,
      radialSegs: number,
      radiusScale: number,
      noiseAmp: number,
      includeColors: boolean,
      maxT = 1.0,
    ): THREE.BufferGeometry => {
      const frames = this.computeUpAlignedFrames(lengthSegs);
      const activeSegs = Math.max(4, Math.round(lengthSegs * maxT));
      const positions: number[] = [];
      const uvs: number[] = [];
      const colors: number[] = [];
      const indices: number[] = [];

      const cDeepRock = new THREE.Color("#0e1c2b");
      const cMossFloor = new THREE.Color("#143339");
      const cVaultSlate = new THREE.Color("#0b1524");
      const cSkylightTeal = new THREE.Color("#1f5e74");
      const cTmp = new THREE.Color();

      for (let i = 0; i <= activeSegs; i++) {
        const fr = frames[i];
        const t = fr.t;

        // Generous 4-6 Kiro widths (~6.2m visual / ~5.6m collision) with smooth entrance & skylight flares
        const entranceFlare = (1 - THREE.MathUtils.smoothstep(t, 0.0, 0.14)) * 1.1;
        const exitFlare = THREE.MathUtils.smoothstep(t, 0.82, 1.0) * 1.02;
        const grottoSwell = Math.exp(-Math.pow((t - 0.47) / 0.075, 2));

        const baseRx = (3.08 + entranceFlare + exitFlare) * radiusScale;
        const baseRy = (2.68 + entranceFlare * 0.72 + exitFlare * 1.18) * radiusScale;

        for (let j = 0; j < radialSegs; j++) {
          const a = (j / radialSegs) * Math.PI * 2;
          const ca = Math.cos(a); // +1 = right wall, -1 = left wall
          const sa = Math.sin(a); // +1 = vaulted ceiling, -1 = rocky floor

          // Optional small scenic Crystal Grotto pocket on the left/south wall around t = 0.47
          const alcovePush =
            grottoSwell * Math.max(0, -ca) * (1 - Math.abs(sa) * 0.5) * 1.75 * radiusScale;

          const organic =
            1.0 +
            noiseAmp *
              (0.11 * Math.sin(t * 36.0 + a * 3.0) +
                0.07 * Math.cos(t * 58.0 - a * 5.0) +
                (rng() - 0.5) * 0.035);

          // Natural flattened rocky cave floor (fades back to circular chimney right at vertical skylight mouth!)
          const floorFlat = sa < -0.35 ? THREE.MathUtils.lerp(0.84, 1.0, THREE.MathUtils.smoothstep(t, 0.84, 0.98)) : 1.0;
          const ox = (ca * baseRx - alcovePush) * organic;
          const oy = sa * baseRy * organic * floorFlat;

          const px = fr.point.x + fr.right.x * ox + fr.up.x * oy;
          const py = fr.point.y + fr.right.y * ox + fr.up.y * oy;
          const pz = fr.point.z + fr.right.z * ox + fr.up.z * oy;
          positions.push(px, py, pz);
          uvs.push(t, j / radialSegs);

          if (includeColors) {
            const floorFactor = THREE.MathUtils.smoothstep(-sa, 0.1, 0.9);
            const roofFactor = THREE.MathUtils.smoothstep(sa, 0.25, 1.0);
            cTmp
              .copy(cDeepRock)
              .lerp(cMossFloor, floorFactor * 0.72)
              .lerp(cVaultSlate, roofFactor * 0.55);
            const exitGlow = THREE.MathUtils.smoothstep(t, 0.76, 1.0);
            cTmp.lerp(cSkylightTeal, exitGlow * 0.35);
            colors.push(cTmp.r, cTmp.g, cTmp.b);
          }
        }
      }

      // Strictly inward-facing winding (ZERO twisted collar seam — P6->P7 smoothly merges with Sanctuary lagoon!)
      for (let i = 0; i < activeSegs; i++) {
        const row0 = i * radialSegs;
        const row1 = (i + 1) * radialSegs;
        for (let j = 0; j < radialSegs; j++) {
          const jn = (j + 1) % radialSegs;
          indices.push(row0 + j, row0 + jn, row1 + jn);
          indices.push(row0 + j, row1 + jn, row1 + j);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      if (includeColors) {
        geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      }
      geo.setIndex(indices);
      geo.computeVertexNormals();
      return geo;
    };

    return {
      // Rich sculpted visual rock cave
      visualGeo: buildMesh(68, 18, 1.0, 1.0, true, 1.0),
      // Simplified smooth airtight collision tube stopping cleanly below the open Sanctuary lagoon rim (t=0.90)
      // so Kiro swims smoothly up & straight onto the sloping Arrival Beach with ZERO underwater rim snag!
      colGeo: buildMesh(42, 12, 0.94, 0.16, false, 0.90),
    };
  }

  private createDarkCaveWallMaterial(): THREE.ShaderMaterial {
    for (let i = 0; i < ACTIVE_CRYSTAL_LIGHTS; i++) {
      const src = this.crystalLightPositions[i];
      if (src) this.activeCrystalLights[i].copy(src);
    }

    return new THREE.ShaderMaterial({
      fog: true,
      side: THREE.FrontSide,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uTime: { value: 0 },
          uCrystalPos: { value: this.activeCrystalLights },
          uCausticsEnabled: { value: 1.0 },
        },
      ]),
      vertexShader: `
        attribute vec3 color;
        varying vec3 vColor;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vTunnelT;
        #include <fog_pars_vertex>
        void main() {
          vColor = color;
          vTunnelT = uv.x;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uCrystalPos[${ACTIVE_CRYSTAL_LIGHTS}];
        uniform float uCausticsEnabled;
        varying vec3 vColor;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        varying float vTunnelT;
        #include <fog_pars_fragment>

        float causticPattern(vec2 p, float t) {
          float a = sin(p.x * 1.45 + t * 0.95) * cos(p.y * 1.35 - t * 0.8);
          float b = sin((p.x + p.y) * 1.1 - t * 0.72) * cos((p.x - p.y) * 1.25 + t * 0.65);
          return pow(clamp(0.5 + 0.5 * (a * 0.55 + b * 0.45), 0.0, 1.0), 3.4);
        }

        void main() {
          vec3 N = normalize(vWorldNormal);

          // Linear-calibrated dark underwater slate & mossy cavern walls (readable rock facets, NEVER pitch-black or neon!)
          float hemi = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
          float facetLight = 0.72 + 0.28 * clamp(dot(N, normalize(vec3(0.35, 0.85, 0.35))) * 0.5 + 0.5, 0.0, 1.0);
          float rockGrain = 0.86 + 0.14 * sin(vWorldPos.x * 2.2 + vWorldPos.z * 1.9) * cos(vWorldPos.y * 2.3);
          vec3 baseRock = mix(vec3(0.015, 0.036, 0.068), vec3(0.032, 0.092, 0.118), hemi);
          vec3 col = (baseRock + vColor * 0.68) * facetLight * rockGrain;

          // Restrained localized turquoise pools from the 4 nearest glowing crystal clusters (0 dynamic WebGL lights!)
          vec3 crystalAccum = vec3(0.0);
          for (int i = 0; i < ${ACTIVE_CRYSTAL_LIGHTS}; i++) {
            vec3 toLight = uCrystalPos[i] - vWorldPos;
            float d2 = dot(toLight, toLight);
            if (d2 < 64.0) {
              float invD = inversesqrt(max(d2, 0.0001));
              float atten = 1.0 / (1.0 + d2 * 0.15);
              float ndl = max(0.32, dot(N, toLight * invD));
              crystalAccum += vec3(0.045, 0.26, 0.33) * atten * ndl;
            }
          }
          col += crystalAccum;

          // Subtle animated underwater caustics on floor & rock shelves (stronger near entrance & skylight reveal!)
          float skylightZone = smoothstep(0.70, 1.0, vTunnelT);
          float entranceZone = 1.0 - smoothstep(0.0, 0.22, vTunnelT);
          float causticMask = max(0.24, max(entranceZone * 0.78, skylightZone * 1.0));
          float cVal = causticPattern(vWorldPos.xz * 0.55 + vWorldPos.y * 0.12, uTime) * uCausticsEnabled;
          col += vec3(0.055, 0.22, 0.27) * cVal * max(0.0, N.y + 0.4) * causticMask;

          // Gradual moody emerald-turquoise illumination rising toward the Sanctuary skylight opening
          col += vec3(0.024, 0.125, 0.165) * skylightZone * (0.45 + 0.55 * hemi);

          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }
      `,
    });
  }

  private buildNaturalCaveEntranceFrame(physics: PhysicsWorld, rng: () => number): void {
    this.group.add(this.caveRockMount);
    const rockGeo = new THREE.DodecahedronGeometry(1.4, 1);
    const rockMat = new THREE.MeshStandardMaterial({
      color: "#152936",
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
    });
    this.ownedGeometries.push(rockGeo);
    this.ownedMaterials.push(rockMat);

    // Organic layered mossy rock archway framing the Silent Pond deep cave entrance (never boxy!)
    const mouth = this.caveMouthPos;
    const ringSpecs: [number, number, number, number, number, number][] = [
      // Heavy overhanging rock brow & bluff ceiling sealing dry shore overhead
      [-1.4, 3.6, -0.4, 3.3, 2.2, 3.6],
      [-2.2, 6.4, -0.8, 4.3, 3.2, 4.4],
      [-3.0, 9.6, -0.8, 4.8, 2.8, 4.6],
      // Left & right craggy natural rock jambs funneling into the cave
      [0.6, -0.5, 4.1, 2.3, 2.9, 2.1],
      [-1.0, 1.8, 3.6, 2.1, 2.4, 2.2],
      [0.6, -0.4, -3.9, 2.2, 2.8, 2.2],
      [-1.2, 2.0, -3.5, 2.1, 2.4, 2.1],
      // Low natural corner sill boulders leaving the entire center wide open for easy entry
      [1.0, -2.5, 2.7, 1.5, 1.1, 1.4],
      [0.9, -2.6, -2.6, 1.4, 1.0, 1.4],
    ];
    for (const [ox, oy, oz, sx, sy, sz] of ringSpecs) {
      const m = new THREE.Mesh(rockGeo, rockMat);
      m.position.set(mouth.x + ox, mouth.y + oy, mouth.z + oz);
      m.rotation.set((rng() - 0.5) * 0.5, rng() * Math.PI * 2, (rng() - 0.5) * 0.5);
      m.scale.set(sx, sy, sz);
      this.caveRockMount.add(m);
    }

    // Solid roof slab collider above the underwater cave cutout (y = -4.2 .. +1.5) so walking on shore above is 100% solid!
    physics.addStaticBox([mouth.x - 2.2, -1.8, mouth.z - 0.6], [4.4, 2.6, 4.2], 0.35);
    // Flanking deep side jamb colliders sealing the pond trench to the cave mouth with zero escape cracks!
    physics.addStaticCapsule([mouth.x + 0.2, mouth.y + 0.2, mouth.z + 4.3], 1.65, 2.8);
    physics.addStaticCapsule([mouth.x + 0.2, mouth.y + 0.2, mouth.z - 4.1], 1.65, 2.8);
  }

  private buildFallbackCrystalsAndWaymarkers(rng: () => number): void {
    // 1. Lightweight placeholder crystal cones shown briefly until Blender GLB finishes streaming
    const fbGeo = new THREE.ConeGeometry(0.28, 1.35, 5);
    const fbMat = new THREE.MeshStandardMaterial({
      color: "#2bc8e2",
      emissive: new THREE.Color("#149cb8"),
      emissiveIntensity: 0.9,
      roughness: 0.28,
      flatShading: true,
    });
    this.ownedGeometries.push(fbGeo);
    this.ownedMaterials.push(fbMat);

    for (const tr of this.crystalTransforms) {
      const m = new THREE.Mesh(fbGeo, fbMat);
      m.position.set(tr.pos[0], tr.pos[1] + 0.65 * tr.scale[1], tr.pos[2]);
      m.rotation.set(tr.rot[0], tr.rot[1], tr.rot[2]);
      m.scale.set(tr.scale[0], tr.scale[1], tr.scale[2]);
      this.fallbackCrystalGroup.add(m);
    }
    this.group.add(this.fallbackCrystalGroup);

    // 2. Distinctive Carved Ancient Stone Waymarkers (10 InstancedMesh mossy rune slabs guiding bends!)
    const markerTs = [0.06, 0.16, 0.26, 0.37, 0.48, 0.58, 0.67, 0.76, 0.84, 0.92];
    const slabGeo = new THREE.BoxGeometry(0.68, 1.15, 0.22);
    const slabMat = new THREE.MeshStandardMaterial({
      color: "#1b2e3c",
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    });
    const runeTex = this.createCarvedRuneTexture();
    const runeGeo = new THREE.PlaneGeometry(0.54, 0.86);
    const runeMat = new THREE.MeshBasicMaterial({
      map: runeTex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    const slabs = new THREE.InstancedMesh(slabGeo, slabMat, markerTs.length);
    const runes = new THREE.InstancedMesh(runeGeo, runeMat, markerTs.length);
    slabs.name = "TunnelAncientWaymarkers";
    runes.name = "TunnelAncientWaymarkerRunes";
    slabs.frustumCulled = false;
    runes.frustumCulled = false;

    const m4 = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3(1, 1, 1);

    markerTs.forEach((t, idx) => {
      const fr = this.sampleFrameAt(t);
      const side = idx % 2 === 0 ? -1 : 1;
      const lat = 2.42;
      const upOff = -1.35 + (rng() - 0.5) * 0.25;
      p.set(
        fr.point.x + fr.right.x * side * lat + fr.up.x * upOff,
        fr.point.y + fr.right.y * side * lat + fr.up.y * upOff,
        fr.point.z + fr.right.z * side * lat + fr.up.z * upOff,
      );
      // Angle stone tablet inward & slightly backward so oncoming swimmers see the glowing chevron clearly!
      const faceYaw = Math.atan2(-fr.tangent.x * 0.65 - fr.right.x * side * 0.75, -fr.tangent.z * 0.65 - fr.right.z * side * 0.75);
      q.setFromAxisAngle(this.worldUp, faceYaw);
      m4.compose(p, q, s);
      slabs.setMatrixAt(idx, m4);

      // Offset rune plane cleanly 0.125m in front of the carved stone face
      p.x += Math.sin(faceYaw) * 0.13;
      p.z += Math.cos(faceYaw) * 0.13;
      m4.compose(p, q, s);
      runes.setMatrixAt(idx, m4);
    });
    slabs.instanceMatrix.needsUpdate = true;
    runes.instanceMatrix.needsUpdate = true;
    this.group.add(slabs, runes);
    this.ownedGeometries.push(slabGeo, runeGeo);
    this.ownedMaterials.push(slabMat, runeMat);
    this.ownedTextures.push(runeTex);
  }

  private createCarvedRuneTexture(): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 192;
    const ctx = c.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, 128, 192);
      // Restrained ancient turquoise water-wave & forward chevron guidance glyph
      ctx.strokeStyle = "#4ce8f5";
      ctx.shadowColor = "#20b8d4";
      ctx.shadowBlur = 10;
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // Top crescent moon mark
      ctx.beginPath();
      ctx.arc(64, 46, 20, 0.35, Math.PI * 1.65);
      ctx.stroke();

      // Forward guiding double chevron
      for (const y of [96, 124]) {
        ctx.beginPath();
        ctx.moveTo(36, y + 12);
        ctx.lineTo(64, y - 10);
        ctx.lineTo(92, y + 12);
        ctx.stroke();
      }

      // Bottom water ripple line
      ctx.beginPath();
      ctx.moveTo(28, 160);
      ctx.quadraticCurveTo(46, 148, 64, 160);
      ctx.quadraticCurveTo(82, 172, 100, 160);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildCaveAquaticPlants(rng: () => number): THREE.ShaderMaterial {
    // 3-blade glowing tip aquatic fern / kelp tuft geometry (1 InstancedMesh draw call!)
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vOff = 0;

    for (let b = 0; b < 3; b++) {
      const ang = (b / 3) * Math.PI * 2 + 0.3;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const h = 0.85 + (b % 2) * 0.32;
      const w = 0.14;
      const segs = 4;
      for (let s = 0; s <= segs; s++) {
        const v = s / segs;
        const taper = 1 - v * 0.82;
        const lean = v * v * 0.22;
        const y = v * h;
        positions.push(
          ca * lean - sa * w * taper, y, sa * lean + ca * w * taper,
          ca * lean + sa * w * taper, y, sa * lean - ca * w * taper,
        );
        uvs.push(0, v, 1, v);
      }
      for (let s = 0; s < segs; s++) {
        const r0 = vOff + s * 2;
        const r1 = r0 + 2;
        indices.push(r0, r0 + 1, r1 + 1, r0, r1 + 1, r1);
      }
      vOff += (segs + 1) * 2;
    }

    const plantGeo = new THREE.BufferGeometry();
    plantGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    plantGeo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    plantGeo.setIndex(indices);
    plantGeo.computeVertexNormals();

    const plantMat = new THREE.ShaderMaterial({
      fog: true,
      side: THREE.DoubleSide,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { uTime: { value: 0 } },
      ]),
      vertexShader: `
        uniform float uTime;
        varying float vTip;
        #include <fog_pars_vertex>
        void main() {
          vTip = uv.y;
          vec3 p = position;
          float phase = float(gl_InstanceID) * 1.17;
          float sway = sin(uTime * 1.85 + phase + p.y * 2.1) * 0.14 * uv.y * uv.y;
          p.x += sway;
          p.z += cos(uTime * 1.45 + phase) * 0.08 * uv.y * uv.y;
          vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: `
        varying float vTip;
        #include <fog_pars_fragment>
        void main() {
          vec3 baseCol = vec3(0.06, 0.24, 0.24);
          vec3 tipGlow = vec3(0.18, 0.78, 0.74);
          vec3 col = mix(baseCol, tipGlow, smoothstep(0.32, 1.0, vTip));
          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }
      `,
    });

    const count = 38;
    const im = new THREE.InstancedMesh(plantGeo, plantMat, count);
    im.name = "SubmergedTunnelBiolumPlants";
    im.frustumCulled = false;

    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const t = 0.03 + (i / (count - 1)) * 0.92;
      const fr = this.sampleFrameAt(t);
      const side = i % 2 === 0 ? 1 : -1;
      const lat = 1.65 + rng() * 1.15;
      pos.set(
        fr.point.x + fr.right.x * side * lat + fr.up.x * -2.02,
        fr.point.y + fr.right.y * side * lat + fr.up.y * -2.02,
        fr.point.z + fr.right.z * side * lat + fr.up.z * -2.02,
      );
      quat.setFromAxisAngle(this.worldUp, rng() * Math.PI * 2);
      const sc = 0.85 + rng() * 0.65;
      scl.set(sc, sc * (0.9 + rng() * 0.45), sc);
      m4.compose(pos, quat, scl);
      im.setMatrixAt(i, m4);
    }
    im.instanceMatrix.needsUpdate = true;
    this.group.add(im);
    this.ownedGeometries.push(plantGeo);
    this.ownedMaterials.push(plantMat);
    return plantMat;
  }

  private buildSanctuarySkylightShafts(): THREE.ShaderMaterial {
    // Visible luminous underwater opening beams pouring down from the air-filled Hidden Sanctuary cavern!
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.16 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying float vViewDist;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewDist = length(mv.xyz);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying float vViewDist;
        void main() {
          float vert = smoothstep(0.0, 0.34, vUv.y) * smoothstep(1.0, 0.68, vUv.y);
          float edge = pow(max(0.0, dot(normalize(vNormalV), normalize(vViewDir))), 2.1);
          float camFade = smoothstep(2.4, 5.4, vViewDist);
          float shimmer = 0.78 + 0.22 * sin(vUv.x * 12.0 + uTime * 1.05);
          vec3 col = mix(vec3(0.18, 0.76, 0.88), vec3(0.42, 0.95, 0.92), vUv.y);
          gl_FragColor = vec4(col, vert * edge * camFade * shimmer * uOpacity);
        }
      `,
    });

    const geo = new THREE.CylinderGeometry(1.15, 2.65, 7.6, 16, 1, true);
    const placements: [number, number, number, number][] = [
      [-86.2, -5.0, -118.0, 1.05],
      [-84.5, -5.8, -117.4, 0.82],
      [-87.3, -4.6, -118.8, 0.78],
    ];
    for (const [x, y, z, sc] of placements) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(0.12, x * 0.2, -0.18);
      m.scale.set(sc, 1, sc);
      m.renderOrder = 8;
      this.skylightGroup.add(m);
    }
    this.group.add(this.skylightGroup);
    this.ownedGeometries.push(geo);
    this.ownedMaterials.push(mat);
    return mat;
  }

  private addInstancedGlb(
    glb: THREE.Group,
    transforms: { pos: Vec3Tuple; rot: Vec3Tuple; scale: Vec3Tuple }[],
  ): void {
    if (transforms.length === 0) return;
    glb.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    glb.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh);
    });
    const mInst = new THREE.Matrix4();
    const mFinal = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const euler = new THREE.Euler();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();

    for (const src of meshes) {
      const im = new THREE.InstancedMesh(src.geometry, src.material, transforms.length);
      im.castShadow = false;
      im.receiveShadow = false;
      im.frustumCulled = false;
      for (let i = 0; i < transforms.length; i++) {
        const t = transforms[i];
        pos.set(t.pos[0], t.pos[1], t.pos[2]);
        euler.set(t.rot[0], t.rot[1], t.rot[2]);
        quat.setFromEuler(euler);
        scl.set(t.scale[0], t.scale[1], t.scale[2]);
        mInst.compose(pos, quat, scl);
        mFinal.multiplyMatrices(mInst, src.matrixWorld);
        im.setMatrixAt(i, mFinal);
      }
      im.instanceMatrix.needsUpdate = true;
      this.group.add(im);
    }
  }

  private hydrateBlenderProps(assets: AssetManager): void {
    void assets
      .ensureSanctuaryAsset("Sanctuary_Crystal_Cluster")
      .then((glb) => {
        if (this.disposed) return;
        this.fallbackCrystalGroup.visible = false;
        this.addInstancedGlb(glb, this.crystalTransforms);
      })
      .catch(() => undefined);

    void assets
      .ensureSanctuaryAsset("Sanctuary_Ruin_Arch")
      .then((glb) => {
        if (this.disposed) return;
        this.addInstancedGlb(glb, this.archTransforms);
      })
      .catch(() => undefined);

    void assets
      .ensureSanctuaryAsset("Sanctuary_Fish")
      .then((glb) => {
        if (this.disposed) return;
        let fishGeo: THREE.BufferGeometry | null = null;
        glb.traverse((o) => {
          if (!fishGeo && (o as THREE.Mesh).isMesh) {
            fishGeo = (o as THREE.Mesh).geometry.clone();
          }
        });
        if (!fishGeo) return;
        const old = this.tunnelFishMesh.geometry;
        this.tunnelFishMesh.geometry = fishGeo;
        old.dispose();
      })
      .catch(() => undefined);
  }

  /**
   * Returns 0..1 progress from Silent Pond deep cave entrance (0) to Hidden Sanctuary arrival lagoon (1),
   * or -1 if outside the tunnel/sanctuary corridor.
   */
  getTunnelProgress(pos: THREE.Vector3): number {
    if (pos.x < -86.5) return 1.0;
    if (pos.x > -37.0 || pos.y > -1.0) return -1;
    let bestIdx = -1;
    let bestDistSq = 7.4 * 7.4;
    for (let i = 0; i < this.samplePoints.length; i++) {
      const p = this.samplePoints[i];
      const dx = pos.x - p.x;
      const dy = pos.y - p.y;
      const dz = pos.z - p.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) return -1;
    return bestIdx / (this.samplePoints.length - 1);
  }

  /**
   * Returns the single next meaningful tunnel waypoint ahead of Kiro for subtle guidance
   * (never spams multiple markers along the tunnel!).
   */
  getNextWaypoint(
    pos: THREE.Vector3,
    reverse = false,
  ): { position: Vec3Tuple; label: string; progress: number } | null {
    const progress = this.getTunnelProgress(pos);
    if (progress < 0) return null;

    if (!reverse) {
      for (const wp of WAYPOINTS) {
        if (wp.t > progress + 0.06) {
          const fr = this.sampleFrameAt(wp.t);
          return {
            position: [fr.point.x, fr.point.y + 0.5, fr.point.z],
            label: wp.label,
            progress,
          };
        }
      }
      return {
        position: [-86.2, SANCTUARY_WATER_Y + 0.35, -118.0],
        label: "Surface into Sanctuary",
        progress,
      };
    }

    for (let i = WAYPOINTS.length - 1; i >= 0; i--) {
      const wp = WAYPOINTS[i];
      if (wp.t < progress - 0.06) {
        const fr = this.sampleFrameAt(wp.t);
        return {
          position: [fr.point.x, fr.point.y + 0.5, fr.point.z],
          label: wp.reverseLabel,
          progress,
        };
      }
    }
    return {
      position: [this.caveMouthPos.x + 1.5, this.caveMouthPos.y + 0.8, this.caveMouthPos.z],
      label: "Silent Pond Exit",
      progress,
    };
  }

  /** Continuous 3D swimmable water volume inside the cave tunnel & rising skylight chimney! */
  sampleAt(
    x: number,
    z: number,
    y?: number,
  ): {
    surfaceY: number;
    bedY: number;
    shoreDirX: number;
    shoreDirZ: number;
  } | null {
    if (x > -37.0 || x < -92.0 || z > -85.5 || z < -125.0) return null;

    // Vertical arrival chimney cylinder directly beneath Hidden Sanctuary Arrival Lagoon
    const exitDistSq = (x + 86.2) * (x + 86.2) + (z + 118.0) * (z + 118.0);
    if (exitDistSq <= 5.4 * 5.4 && (y === undefined || y <= SANCTUARY_WATER_Y + 0.6)) {
      return {
        surfaceY: SANCTUARY_WATER_Y,
        bedY: -8.6,
        shoreDirX: -1,
        shoreDirZ: 0,
      };
    }

    let bestIdx = -1;
    let bestDistSq = 6.8 * 6.8;
    for (let i = 0; i < this.samplePoints.length; i++) {
      const p = this.samplePoints[i];
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) return null;

    const t = bestIdx / (this.samplePoints.length - 1);
    const pt = this.samplePoints[bestIdx];
    // Never count dry surface forest terrain walking ABOVE the sealed cave roof as underwater!
    if (y !== undefined && t < 0.84 && y > pt.y + 4.3) {
      return null;
    }
    const surfaceY = t > 0.72 ? SANCTUARY_WATER_Y : SILENT_POND_SURFACE_Y;
    return {
      surfaceY,
      bedY: pt.y - 3.0,
      shoreDirX: 0,
      shoreDirZ: 0,
    };
  }

  applyQuality(profile: QualityProfile): void {
    this.reducedMotion = profile.reducedMotion;
    this.tubeMat.uniforms.uCausticsEnabled.value = profile.tier === "low" ? 0.0 : 1.0;
    this.bubblePoints.visible = profile.tier !== "low";
    this.sporePoints.visible = profile.tier === "high" || profile.tier === "ultra";
    this.skylightGroup.visible = profile.tier !== "low";
    this.tunnelFishMesh.count =
      profile.tier === "low" ? 6 : profile.tier === "medium" ? 12 : 18;
  }

  getActiveFishCount(): number {
    return this.group.visible ? this.tunnelFishMesh.count : 0;
  }

  getActiveParticleCount(): number {
    if (!this.group.visible) return 0;
    return (this.bubblePoints.visible ? 116 : 0) + (this.sporePoints.visible ? 68 : 0);
  }

  update(dt: number, cameraPos: THREE.Vector3): void {
    // Sleep cave animation when camera is far away in Willowbrook Village or Forgotten Shrine
    if (cameraPos.x > -20 || cameraPos.z > -62) {
      return;
    }

    const step = this.reducedMotion ? dt * 0.25 : dt;
    this.elapsed += step;
    this.tubeMat.uniforms.uTime.value = this.elapsed;
    this.plantMat.uniforms.uTime.value = this.elapsed;
    this.skylightMat.uniforms.uTime.value = this.elapsed;
    this.tunnelFishMat.uniforms.uTime.value = this.elapsed;
    this.sporeMat.uniforms.uTime.value = this.elapsed;
    this.updateNearestCrystalLights(cameraPos);

    // 1. Animate forward-flowing current bubbles streaming along the spline & rising up the skylight chimney!
    if (this.bubblePoints.visible) {
      const posAttr = this.bubblePoints.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        const t0 = this.bubbleMeta[i * 4];
        const spd = this.bubbleMeta[i * 4 + 1];
        const offR = this.bubbleMeta[i * 4 + 2];
        const offU = this.bubbleMeta[i * 4 + 3];

        const t = (t0 + this.elapsed * spd) % 1.0;
        const fr = this.sampleFrameAt(t);
        const riseExtra = t > 0.82 ? ((t - 0.82) / 0.18) * 1.9 : 0;
        const wobbleR = Math.sin(this.elapsed * 1.4 + i * 0.9) * 0.16;
        const wobbleU = Math.cos(this.elapsed * 1.1 + i * 1.2) * 0.12;
        posAttr.setXYZ(
          i,
          fr.point.x + fr.right.x * (offR + wobbleR) + fr.up.x * (offU + wobbleU),
          fr.point.y + fr.right.y * (offR + wobbleR) + fr.up.y * (offU + wobbleU) + riseExtra,
          fr.point.z + fr.right.z * (offR + wobbleR) + fr.up.z * (offU + wobbleU),
        );
      }
      posAttr.needsUpdate = true;
    }

    // 2. Animate 18 guided Moonfish using O(1) precomputed spline frame lerp (zero CatmullRomCurve3 binary searches!)
    const count = this.tunnelFishMesh.count;
    for (let i = 0; i < count; i++) {
      const t = (this.tunnelFishPhases[i] + this.elapsed * this.tunnelFishSpeeds[i]) % 1.0;
      const clampedT = 0.02 + t * 0.93;
      this.sampleFrameLerped(clampedT, this.tmpPos, this.tmpTan, this.tmpRight, this.tmpUp);

      const off = this.tunnelFishOffsets[i];
      const lat = off.x + Math.sin(this.elapsed * 1.5 + i) * 0.24;
      const vert = off.y + Math.cos(this.elapsed * 1.2 + i * 0.7) * 0.18;
      this.tmpPos.addScaledVector(this.tmpRight, lat).addScaledVector(this.tmpUp, vert);

      this.tmpLookTarget.copy(this.tmpPos).add(this.tmpTan);
      this.tmpLookMat.lookAt(this.tmpPos, this.tmpLookTarget, this.worldUp);
      this.tmpQuat.setFromRotationMatrix(this.tmpLookMat);
      this.tmpScale.setScalar(1.05 + (i % 3) * 0.16);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.tunnelFishMesh.setMatrixAt(i, this.tmpMat);
    }
    this.tunnelFishMesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.disposed = true;
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
  }
}
