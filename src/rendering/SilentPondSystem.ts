import * as THREE from "three";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { QualityProfile } from "../engine/QualityManager";
import type { RegionAtmospherePreset } from "./AtmospherePresets";
import { createSoftOrbTexture } from "../world/ParticleTexture";
import type { WaterVolumeProvider } from "../world/WaterVolumeSystem";
import {
  SILENT_POND_CENTER,
  SILENT_POND_SURFACE_Y,
  getWillowbrookHeight,
  sampleSilentPondInfo,
} from "../world/WillowbrookTerrain";

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const MAX_RIPPLES = 8;
const UNDERWATER_MOTE_COUNT = 110;
const WATERFALL_MIST_COUNT = 24;

interface PondRipple {
  x: number;
  z: number;
  age: number;
  strength: number;
  active: boolean;
}

export interface SilentPondConfig {
  atmosphere: RegionAtmospherePreset;
  fragmentPos: [number, number, number];
  activationStonePos: [number, number, number];
  lightstonePos: [number, number, number];
  waterfallPos: [number, number, number];
}

/**
 * Reusable Cinematic Fantasy Pond & Underwater Environment System:
 * - Deep midnight-blue / dark-teal / emerald-shallow atmospheric surface water shader
 *   (NEVER white or pale bright cyan; DoubleSide with Snell's-window underwater ceiling)
 * - Depth-based absorption, Fresnel response, animated ripples, soft shoreline fade,
 *   warm lantern/stone reflections & interactive player swim/dive ripples
 * - Instanced moss-covered shore boulders & submerged rock formations with restrained
 *   depth-attenuated animated underwater caustics
 * - Instanced shoreline reeds, floating lily pads, swaying underwater kelp/seagrass
 * - Camera-driven underwater light shafts & suspended water motes
 * - Small mossy northwest waterfall cascade & mist feeding the pond
 */
export class SilentPondSystem implements WaterVolumeProvider {
  readonly id = "silent_pond";
  readonly swimmable = true;
  readonly group = new THREE.Group();

  private readonly waterMesh: THREE.Mesh;
  private readonly waterMat: THREE.ShaderMaterial;
  private readonly rockMesh: THREE.InstancedMesh;
  private readonly rockMat: THREE.MeshStandardMaterial;
  private readonly reedMesh: THREE.InstancedMesh;
  private readonly reedMat: THREE.ShaderMaterial;
  private readonly lilyMesh: THREE.InstancedMesh;
  private readonly kelpMesh: THREE.InstancedMesh;
  private readonly kelpMat: THREE.ShaderMaterial;
  private readonly lightShaftsGroup = new THREE.Group();
  private readonly lightShaftMat: THREE.ShaderMaterial;
  private readonly underwaterMotes: THREE.Points;
  private readonly underwaterMotesMat: THREE.PointsMaterial;
  private readonly underwaterMoteBase: Float32Array;
  private readonly waterfallMat: THREE.ShaderMaterial;
  private readonly waterfallMist: THREE.Points;
  private readonly waterfallMistMat: THREE.PointsMaterial;
  private readonly waterfallMistBase: Float32Array;
  private readonly waterfallPos: THREE.Vector3;

  private readonly causticsUniform = {
    uTime: { value: 0 },
    uSurfaceY: { value: SILENT_POND_SURFACE_Y },
    uCausticsStrength: { value: 0.42 },
  };

  private readonly ripples: PondRipple[] = [];
  private readonly rippleUniforms: THREE.Vector4[] = [];
  private readonly playerWake = new THREE.Vector4(0, -100, 0, 0);
  private rippleCursor = 0;
  private rippleTimer = 0;

  private readonly rockCount: number;
  private readonly reedCount: number;
  private readonly lilyCount: number;
  private readonly kelpCount: number;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private elapsed = 0;
  private reducedMotion = false;
  private underwaterVisualsAllowed = true;
  private qualityTier: QualityProfile["tier"] = "high";

  constructor(config: SilentPondConfig, physics: PhysicsWorld) {
    this.group.name = "SilentPondEnvironment";
    this.waterfallPos = new THREE.Vector3(...config.waterfallPos);
    const rng = mulberry32(20261217);

    for (let i = 0; i < MAX_RIPPLES; i++) {
      this.ripples.push({ x: 0, z: -999, age: 99, strength: 0, active: false });
      this.rippleUniforms.push(new THREE.Vector4(0, -999, 99, 0));
    }

    // 1. Irregular Pond Water Surface Mesh with baked bed-depth attribute (1 draw call!)
    const waterGeo = this.buildPondSurfaceGeometry();
    const sunDir = new THREE.Vector3(...config.atmosphere.sunDirection).normalize();
    const moonDir = new THREE.Vector3(...config.atmosphere.moonDirection).normalize();

    this.waterMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: sunDir },
        uMoonDir: { value: moonDir },
        uDeepColor: { value: new THREE.Color("#041321") },
        uMidColor: { value: new THREE.Color("#092938") },
        uShallowColor: { value: new THREE.Color("#113c42") },
        uFoamColor: { value: new THREE.Color("#528596") },
        uSkyZenith: { value: new THREE.Color(config.atmosphere.zenithColor) },
        uSkyHorizon: { value: new THREE.Color(config.atmosphere.horizonColor) },
        uMoonColor: { value: new THREE.Color(config.atmosphere.moonColor) },
        uFogColor: { value: new THREE.Color(config.atmosphere.fogColor) },
        uFogNear: { value: config.atmosphere.fogNear },
        uFogFar: { value: config.atmosphere.fogFar },
        uRichness: { value: 1.0 },
        uFragmentPos: { value: new THREE.Vector3(...config.fragmentPos) },
        uFragmentGlow: { value: 1.0 },
        uStonePos: { value: new THREE.Vector3(...config.activationStonePos) },
        uLightstonePos: { value: new THREE.Vector3(...config.lightstonePos) },
        uRipples: { value: this.rippleUniforms },
        uPlayerWake: { value: this.playerWake },
      },
      vertexShader: `
        attribute float aWaterDepth;
        attribute float aShoreMask;
        uniform float uTime;
        varying vec3 vWorldPos;
        varying float vDepth;
        varying float vShore;
        varying float vFogDepth;

        void main() {
          vec3 p = position;
          // Gentle micro surface swell in deeper water (shore edges stay pinned flush!)
          float wave = (sin(p.x * 0.72 + uTime * 1.15) * cos(p.z * 0.66 - uTime * 0.92)) * 0.022;
          p.y += wave * smoothstep(0.05, 0.9, aWaterDepth);

          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          vDepth = aWaterDepth;
          vShore = aShoreMask;
          vec4 mv = viewMatrix * wp;
          vFogDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uMoonDir;
        uniform vec3 uDeepColor;
        uniform vec3 uMidColor;
        uniform vec3 uShallowColor;
        uniform vec3 uFoamColor;
        uniform vec3 uSkyZenith;
        uniform vec3 uSkyHorizon;
        uniform vec3 uMoonColor;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        uniform float uRichness;
        uniform vec3 uFragmentPos;
        uniform float uFragmentGlow;
        uniform vec3 uStonePos;
        uniform vec3 uLightstonePos;
        uniform vec4 uRipples[${MAX_RIPPLES}];
        uniform vec4 uPlayerWake;

        varying vec3 vWorldPos;
        varying float vDepth;
        varying float vShore;
        varying float vFogDepth;

        float hash21(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float vNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          if (vShore < 0.01) discard;

          // Organic multi-octave twilight pond ripples
          vec2 p1 = vWorldPos.xz * 0.85 + vec2(uTime * 0.14, -uTime * 0.11);
          vec2 p2 = vWorldPos.xz * 1.65 + vec2(-uTime * 0.19, uTime * 0.16);
          float n1 = vNoise(p1) - 0.5;
          float n2 = vNoise(p2 + vec2(n1 * 0.9, -n1 * 0.7)) - 0.5;
          float n3 = vNoise(vWorldPos.xz * 3.1 - vec2(uTime * 0.25, uTime * 0.22)) - 0.5;

          // Interactive concentric player swim & dive ripples
          vec2 rippleGrad = vec2(0.0);
          float rippleFoam = 0.0;
          for (int i = 0; i < ${MAX_RIPPLES}; i++) {
            vec4 rp = uRipples[i];
            if (rp.w > 0.01) {
              vec2 dVec = vWorldPos.xz - rp.xy;
              float dist = length(dVec);
              float radius = 0.26 + rp.z * 2.15;
              float delta = dist - radius;
              float env = exp(-delta * delta * 7.5) * exp(-rp.z * 1.45) * rp.w;
              if (env > 0.004 && dist > 0.001) {
                float wave = sin(delta * 12.0);
                rippleGrad += (dVec / dist) * wave * env * 0.36;
                rippleFoam += smoothstep(0.35, 1.0, wave) * env * 0.24;
              }
            }
          }

          if (uPlayerWake.w > 0.01) {
            float pd = length(vWorldPos.xz - uPlayerWake.xy);
            float collar = exp(-pow((pd - 0.42) * 3.8, 2.0)) * uPlayerWake.w;
            rippleFoam += collar * 0.26;
          }

          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          vec3 N = normalize(vec3(
            (n1 * 0.45 + n2 * 0.35 + n3 * 0.16) * 0.26 + rippleGrad.x,
            1.0,
            (n2 * 0.45 - n1 * 0.35 + n3 * 0.16) * 0.26 + rippleGrad.y
          ));

          // Looking UP from underwater -> Snell's window twilight ceiling!
          if (!gl_FrontFacing) {
            float upNdv = clamp(dot(-N, viewDir), 0.0, 1.0);
            float snellWindow = smoothstep(0.26, 0.78, upNdv);
            vec3 innerDark = vec3(0.02, 0.095, 0.145);
            vec3 skyPeek = mix(uSkyHorizon * 0.42, vec3(0.14, 0.34, 0.44), snellWindow);
            vec3 underCol = mix(innerDark, skyPeek, snellWindow * 0.75) + uFoamColor * rippleFoam * 0.25;
            float underAlpha = mix(0.84, 0.36, snellWindow) * vShore;
            gl_FragColor = vec4(underCol, underAlpha);
            return;
          }

          // Above-water atmospheric dark depth absorption (deep midnight blue -> dark emerald shallows across 13.5m!)
          float depthT = smoothstep(0.15, 10.2, vDepth);
          vec3 waterBody = mix(uShallowColor, uMidColor, smoothstep(0.06, 3.2, vDepth));
          waterBody = mix(waterBody, uDeepColor, depthT);

          // Restrained Fresnel sky reflection (never blows out to white!)
          float ndv = clamp(dot(N, viewDir), 0.0, 1.0);
          float fresnel = pow(1.0 - ndv, 3.6);
          vec3 reflDir = reflect(-viewDir, N);
          float reflElev = clamp(reflDir.y, 0.0, 1.0);
          vec3 skyRefl = mix(uSkyHorizon * 0.48, uSkyZenith * 0.78, pow(reflElev, 0.65));

          // Restrained twilight moonlight sparkle (kept subtle & moody)
          vec3 Hmoon = normalize(uMoonDir + viewDir);
          float moonSpec = pow(max(dot(N, Hmoon), 0.0), 82.0) * 0.28 * uRichness;
          vec3 Hsun = normalize(uSunDir + viewDir);
          float duskSpec = pow(max(dot(N, Hsun), 0.0), 58.0) * 0.12 * uRichness;

          // Very faint mysterious turquoise shimmer rising from the deep hidden cave entrance (never spoils the cavern!)
          float fragDist = length(vWorldPos.xz - uFragmentPos.xz);
          float fragPulse = 0.85 + 0.15 * sin(uTime * 1.9);
          float fragHalo = exp(-fragDist * fragDist * 0.032) * 0.11 * uFragmentGlow * fragPulse;
          vec3 fragGlow = vec3(0.08, 0.48, 0.58) * fragHalo;

          // Soft warm amber shimmer near shoreline Lightstone & Activation Stone
          float lsDist = length(vWorldPos.xz - uLightstonePos.xz);
          float stDist = length(vWorldPos.xz - uStonePos.xz);
          float rippleBreak = 0.65 + 0.35 * sin(vWorldPos.x * 3.8 + vWorldPos.z * 3.1 + uTime * 2.4);
          vec3 localRefl =
            vec3(0.32, 0.74, 0.82) * exp(-stDist * 0.24) * 0.16 * rippleBreak +
            vec3(0.86, 0.56, 0.28) * exp(-lsDist * 0.22) * 0.14 * rippleBreak;

          // Soft feathered shoreline foam & subtle ripple rings
          float bankFoam = smoothstep(0.45, 0.05, vDepth) * (0.14 + 0.1 * n2) * smoothstep(0.02, 0.16, vDepth);
          float totalFoam = clamp(bankFoam + rippleFoam * 0.65, 0.0, 0.36);

          vec3 col = mix(waterBody, skyRefl, clamp(fresnel * 0.54, 0.06, 0.58));
          col += uMoonColor * moonSpec + vec3(0.92, 0.56, 0.38) * duskSpec;
          col += fragGlow + localRefl;
          col = mix(col, uFoamColor, totalFoam);

          // Blend seamlessly into valley distance fog
          float fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
          col = mix(col, uFogColor, fogFactor * 0.88);

          // Atmospheric readable transparency: clearer in shallows, rich dark absorption in deep water
          float alpha = mix(0.58, 0.9, depthT) * smoothstep(0.0, 0.24, vShore);
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.93));
        }
      `,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    this.waterMesh.name = "SilentPondSurface";
    this.waterMesh.renderOrder = 4;
    this.group.add(this.waterMesh);
    this.ownedGeometries.push(waterGeo);
    this.ownedMaterials.push(this.waterMat);

    // 2. Moss-covered Shoreline Boulders & Submerged Rocky Formations (with restrained underwater caustics!)
    const rockGeo = new THREE.DodecahedronGeometry(0.85, 1);
    const rPos = rockGeo.getAttribute("position") as THREE.BufferAttribute;
    const rCol = new Float32Array(rPos.count * 3);
    const cBase = new THREE.Color("#26343c");
    const cMoss = new THREE.Color("#224234");
    const cTmp = new THREE.Color();
    for (let i = 0; i < rPos.count; i++) {
      const vx = rPos.getX(i);
      const vy = rPos.getY(i);
      const vz = rPos.getZ(i);
      const j = 0.82 + 0.24 * Math.sin(vx * 5.2 + vy * 3.7 + vz * 4.4);
      rPos.setXYZ(i, vx * j, vy * (vy > 0 ? 0.78 : 0.62) * j, vz * j);
      const mossT = THREE.MathUtils.clamp((vy + 0.15) * 1.15, 0, 1);
      cTmp.copy(cBase).lerp(cMoss, mossT * 0.78);
      rCol[i * 3] = cTmp.r;
      rCol[i * 3 + 1] = cTmp.g;
      rCol[i * 3 + 2] = cTmp.b;
    }
    rockGeo.setAttribute("color", new THREE.BufferAttribute(rCol, 3));
    rockGeo.computeVertexNormals();

    this.rockMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.04,
      flatShading: true,
    });
    this.injectSubmergedCaustics(this.rockMat);
    this.ownedGeometries.push(rockGeo);
    this.ownedMaterials.push(this.rockMat);

    const rockTransforms: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    // Ring of shoreline boulders around expanded 15.4m deep pond (leaving east wade-in beach & Moonbreath stone clear!)
    const pondRad = (ang: number) =>
      15.4 +
      Math.exp(-Math.pow(ang - -2.75, 2) * 3.2) * 1.45 +
      1.95 * Math.sin(ang * 2.0 + 0.45) +
      1.35 * Math.cos(ang * 3.0 - 0.85) +
      0.72 * Math.sin(ang * 4.0 + 1.3);

    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2 + (rng() - 0.5) * 0.1;
      // Leave east wading beach (-0.38..0.35 rad) mostly open so Kiro can walk/dive right in smoothly
      if (a < 0.35 || a > Math.PI * 2 - 0.38) continue;
      const baseR = pondRad(a);
      const r = baseR * (0.96 + rng() * 0.14);
      const rx = SILENT_POND_CENTER[0] + Math.cos(a) * r;
      const rz = SILENT_POND_CENTER[1] + Math.sin(a) * r;
      if (Math.hypot(rx - config.activationStonePos[0], rz - config.activationStonePos[2]) < 3.2) continue;
      if (Math.hypot(rx - config.lightstonePos[0], rz - config.lightstonePos[2]) < 3.2) continue;
      const ry = getWillowbrookHeight(rx, rz);
      const sx = 0.9 + rng() * 1.25;
      const sy = 0.7 + rng() * 0.9;
      const sz = 0.9 + rng() * 1.25;
      dummy.position.set(rx, ry + sy * 0.2, rz);
      dummy.rotation.set((rng() - 0.5) * 0.3, rng() * Math.PI * 2, (rng() - 0.5) * 0.3);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      rockTransforms.push(dummy.matrix.clone());
    }

    // Submerged underwater rocky formations across shallow (2–4m), intermediate (4–8m), and deep (8–12m) terraces
    for (let i = 0; i < 38; i++) {
      const a = rng() * Math.PI * 2;
      const dist = 2.6 + rng() * 11.4;
      const rx = SILENT_POND_CENTER[0] + Math.cos(a) * dist;
      const rz = SILENT_POND_CENTER[1] + Math.sin(a) * dist;
      // Keep direct swim lane into the deep west hidden cave entrance clear!
      if (Math.hypot(rx - config.fragmentPos[0], rz - config.fragmentPos[2]) < 5.2) continue;
      const ry = getWillowbrookHeight(rx, rz);
      if (ry > SILENT_POND_SURFACE_Y - 0.65) continue;
      const sx = 1.0 + rng() * 1.65;
      const sy = 0.8 + rng() * 1.45;
      const sz = 1.0 + rng() * 1.6;
      dummy.position.set(rx, ry + sy * 0.26, rz);
      dummy.rotation.set((rng() - 0.5) * 0.35, rng() * Math.PI * 2, (rng() - 0.5) * 0.35);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      rockTransforms.push(dummy.matrix.clone());
      // Add simple capsule colliders for larger submerged rocks so Kiro slides cleanly around them
      if (sx > 1.75) {
        physics.addStaticCapsule([rx, ry + sy * 0.35, rz], sx * 0.55, sy * 0.45);
      }
    }

    // Wet waterfall cliff boulders framing the northwest cascade
    const wfOffsets: [number, number, number, number, number][] = [
      [-1.8, 1.1, -1.2, 1.9, 2.2],
      [1.8, 0.9, -1.1, 1.7, 1.9],
      [0.0, 1.8, -2.0, 2.5, 2.7],
      [-2.4, 0.4, 0.8, 1.3, 1.1],
      [2.2, 0.3, 0.9, 1.2, 1.0],
    ];
    for (const [ox, oy, oz, sx, sy] of wfOffsets) {
      const wx = config.waterfallPos[0] + ox;
      const wz = config.waterfallPos[2] + oz;
      const wy = getWillowbrookHeight(wx, wz) + oy;
      dummy.position.set(wx, wy, wz);
      dummy.rotation.set(0.15, ox + oz, -0.1);
      dummy.scale.set(sx, sy, sx * 0.92);
      dummy.updateMatrix();
      rockTransforms.push(dummy.matrix.clone());
    }

    this.rockCount = rockTransforms.length;
    this.rockMesh = new THREE.InstancedMesh(rockGeo, this.rockMat, this.rockCount);
    this.rockMesh.name = "SilentPondRocks";
    this.rockMesh.receiveShadow = true;
    this.rockMesh.castShadow = false;
    for (let i = 0; i < this.rockCount; i++) {
      this.rockMesh.setMatrixAt(i, rockTransforms[i]);
    }
    this.rockMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.rockMesh);

    // 3. Shoreline Reeds & Cattails (1 InstancedMesh draw call, GPU wind sway)
    const reedGeo = this.buildReedClusterGeometry();
    this.reedMat = this.buildSwayPlantMaterial("#16362d", "#2d6044", 0.14, 1.45);
    const reedTransforms: THREE.Matrix4[] = [];
    for (let i = 0; i < 78; i++) {
      const a = (i / 78) * Math.PI * 2 + (rng() - 0.5) * 0.08;
      if (a > -0.25 && a < 0.28) continue; // Keep east beach walk-in tidy
      const baseR = pondRad(a);
      const r = baseR * (0.92 + rng() * 0.12);
      const rx = SILENT_POND_CENTER[0] + Math.cos(a) * r;
      const rz = SILENT_POND_CENTER[1] + Math.sin(a) * r;
      const ry = getWillowbrookHeight(rx, rz);
      if (ry < SILENT_POND_SURFACE_Y - 0.6 || ry > SILENT_POND_SURFACE_Y + 0.72) continue;
      const sc = 0.85 + rng() * 0.65;
      dummy.position.set(rx, Math.min(ry, SILENT_POND_SURFACE_Y - 0.05), rz);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(sc, sc * (0.85 + rng() * 0.4), sc);
      dummy.updateMatrix();
      reedTransforms.push(dummy.matrix.clone());
    }
    this.reedCount = reedTransforms.length;
    this.reedMesh = new THREE.InstancedMesh(reedGeo, this.reedMat, Math.max(1, this.reedCount));
    this.reedMesh.name = "SilentPondReeds";
    for (let i = 0; i < this.reedCount; i++) {
      this.reedMesh.setMatrixAt(i, reedTransforms[i]);
    }
    this.reedMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.reedMesh);
    this.ownedGeometries.push(reedGeo);
    this.ownedMaterials.push(this.reedMat);

    // 4. Floating Lily Pads along calm shallow coves (1 InstancedMesh draw call)
    const lilyGeo = this.buildLilyPadGeometry();
    const lilyMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const lilyTransforms: THREE.Matrix4[] = [];
    for (let i = 0; i < 44; i++) {
      const a = rng() * Math.PI * 2;
      const baseR = pondRad(a);
      const r = baseR * (0.64 + rng() * 0.28);
      const lx = SILENT_POND_CENTER[0] + Math.cos(a) * r;
      const lz = SILENT_POND_CENTER[1] + Math.sin(a) * r;
      if (getWillowbrookHeight(lx, lz) > SILENT_POND_SURFACE_Y - 0.22) continue;
      const sc = 0.68 + rng() * 0.68;
      dummy.position.set(lx, SILENT_POND_SURFACE_Y + 0.025, lz);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(sc, 1, sc);
      dummy.updateMatrix();
      lilyTransforms.push(dummy.matrix.clone());
    }
    this.lilyCount = lilyTransforms.length;
    this.lilyMesh = new THREE.InstancedMesh(lilyGeo, lilyMat, Math.max(1, this.lilyCount));
    this.lilyMesh.name = "SilentPondLilyPads";
    this.lilyMesh.receiveShadow = true;
    for (let i = 0; i < this.lilyCount; i++) {
      this.lilyMesh.setMatrixAt(i, lilyTransforms[i]);
    }
    this.lilyMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.lilyMesh);
    this.ownedGeometries.push(lilyGeo);
    this.ownedMaterials.push(lilyMat);

    // 5. Swaying Underwater Aquatic Plants / Kelp on pond bed (1 InstancedMesh draw call)
    const kelpGeo = this.buildKelpTuftGeometry();
    this.kelpMat = this.buildSwayPlantMaterial("#0c2c2c", "#1b5856", 0.22, 0.95);
    const kelpTransforms: THREE.Matrix4[] = [];
    for (let i = 0; i < 110; i++) {
      const a = rng() * Math.PI * 2;
      const r = 1.6 + Math.sqrt(rng()) * 12.8;
      const kx = SILENT_POND_CENTER[0] + Math.cos(a) * r;
      const kz = SILENT_POND_CENTER[1] + Math.sin(a) * r;
      if (Math.hypot(kx - config.fragmentPos[0], kz - config.fragmentPos[2]) < 3.4) continue;
      const ky = getWillowbrookHeight(kx, kz);
      const colDepth = SILENT_POND_SURFACE_Y - ky;
      if (colDepth < 0.75) continue;
      const hScale = Math.min(colDepth * 0.45, 0.85 + rng() * 1.95);
      const wScale = 0.82 + rng() * 0.72;
      dummy.position.set(kx, ky - 0.04, kz);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(wScale, hScale, wScale);
      dummy.updateMatrix();
      kelpTransforms.push(dummy.matrix.clone());
    }
    this.kelpCount = kelpTransforms.length;
    this.kelpMesh = new THREE.InstancedMesh(kelpGeo, this.kelpMat, Math.max(1, this.kelpCount));
    this.kelpMesh.name = "SilentPondAquaticPlants";
    for (let i = 0; i < this.kelpCount; i++) {
      this.kelpMesh.setMatrixAt(i, kelpTransforms[i]);
    }
    this.kelpMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.kelpMesh);
    this.ownedGeometries.push(kelpGeo);
    this.ownedMaterials.push(this.kelpMat);

    // 6. Soft Underwater Volumetric-Style Light Rays (shown ONLY when camera is underwater!)
    this.lightShaftMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.105 },
        uColor: { value: new THREE.Color("#48b9cc") },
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
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        varying float vViewDist;
        void main() {
          float vertFade = smoothstep(0.0, 0.36, vUv.y) * smoothstep(1.0, 0.68, vUv.y);
          float edgeSoft = pow(max(0.0, dot(normalize(vNormalV), normalize(vViewDir))), 2.35);
          // Smoothly dissolve rays close to the camera so near-plane clipping NEVER creates a hard polygon slice!
          float camFade = smoothstep(2.8, 6.2, vViewDist);
          float shimmer = 0.74 + 0.26 * sin(vUv.x * 16.0 + uTime * 0.85);
          float alpha = vertFade * edgeSoft * camFade * shimmer * uOpacity;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
    this.ownedMaterials.push(this.lightShaftMat);

    const shaftGeo = new THREE.CylinderGeometry(0.65, 2.35, 11.8, 16, 1, true);
    this.ownedGeometries.push(shaftGeo);
    const shaftOffsets: [number, number, number][] = [
      [-30.5, -87.2, 1.25],
      [-24.8, -85.0, 1.05],
      [-36.5, -84.2, 1.0],
      [-28.8, -93.0, 1.0],
      [-22.5, -90.5, 0.9],
      [-37.8, -90.8, 1.15],
      [-33.2, -81.5, 0.95],
    ];
    for (const [sx, sz, scale] of shaftOffsets) {
      const m = new THREE.Mesh(shaftGeo, this.lightShaftMat);
      m.position.set(sx, SILENT_POND_SURFACE_Y - 5.8, sz);
      m.rotation.set(0.18, sx * 0.3, -0.14);
      m.scale.set(scale, 1.0, scale);
      m.renderOrder = 10;
      this.lightShaftsGroup.add(m);
    }
    this.lightShaftsGroup.visible = false;
    this.group.add(this.lightShaftsGroup);

    // 7. Suspended Underwater Water Motes / Plankton (shown ONLY when camera is underwater!)
    this.underwaterMoteBase = new Float32Array(UNDERWATER_MOTE_COUNT * 3);
    const uwMotePos = new Float32Array(UNDERWATER_MOTE_COUNT * 3);
    for (let i = 0; i < UNDERWATER_MOTE_COUNT; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * 14.2;
      const mx = SILENT_POND_CENTER[0] + Math.cos(a) * r;
      const mz = SILENT_POND_CENTER[1] + Math.sin(a) * r;
      const bed = getWillowbrookHeight(mx, mz);
      const my = THREE.MathUtils.lerp(Math.max(bed + 0.4, -12.0), SILENT_POND_SURFACE_Y - 0.3, rng());
      this.underwaterMoteBase[i * 3] = mx;
      this.underwaterMoteBase[i * 3 + 1] = my;
      this.underwaterMoteBase[i * 3 + 2] = mz;
      uwMotePos[i * 3] = mx;
      uwMotePos[i * 3 + 1] = my;
      uwMotePos[i * 3 + 2] = mz;
    }
    const uwGeo = new THREE.BufferGeometry();
    uwGeo.setAttribute("position", new THREE.BufferAttribute(uwMotePos, 3));
    const uwTex = createSoftOrbTexture(
      "rgba(186,246,255,0.85)",
      "rgba(72,188,206,0.36)",
      "rgba(20,90,115,0)",
    );
    this.underwaterMotesMat = new THREE.PointsMaterial({
      map: uwTex,
      color: "#8ce2ef",
      size: 0.14,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.underwaterMotes = new THREE.Points(uwGeo, this.underwaterMotesMat);
    this.underwaterMotes.name = "SilentPondUnderwaterMotes";
    this.underwaterMotes.visible = false;
    this.underwaterMotes.frustumCulled = false;
    this.group.add(this.underwaterMotes);
    this.ownedGeometries.push(uwGeo);
    this.ownedMaterials.push(this.underwaterMotesMat);
    this.ownedTextures.push(uwTex);

    // 8. Small Mossy Northwest Waterfall Cascade & Mist feeding the Silent Pond
    const wfGeo = new THREE.PlaneGeometry(2.35, 3.6, 6, 12);
    const wfPos = wfGeo.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < wfPos.count; i++) {
      const yNorm = (wfPos.getY(i) + 1.8) / 3.6; // 0 bottom .. 1 top
      const curveZ = Math.sin(yNorm * Math.PI * 0.5) * -0.55;
      wfPos.setZ(i, curveZ);
    }
    wfGeo.computeVertexNormals();
    this.waterfallMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uWaterCol: { value: new THREE.Color("#1f6478") },
        uFoamCol: { value: new THREE.Color("#88cad8") },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uWaterCol;
        uniform vec3 uFoamCol;
        varying vec2 vUv;
        float wHash(vec2 p) { return fract(sin(dot(p, vec2(41.2, 289.1))) * 43758.5453); }
        float wN(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(wHash(i), wHash(i + vec2(1,0)), f.x), mix(wHash(i + vec2(0,1)), wHash(i + vec2(1,1)), f.x), f.y);
        }
        void main() {
          float streak1 = wN(vec2(vUv.x * 7.5, vUv.y * 5.0 + uTime * 2.2));
          float streak2 = wN(vec2(vUv.x * 14.0, vUv.y * 9.0 + uTime * 3.4));
          float foam = smoothstep(0.45, 0.85, streak1 * 0.65 + streak2 * 0.35);
          float bottomSplash = smoothstep(0.24, 0.0, vUv.y) * 0.65;
          float edgeMask = smoothstep(0.0, 0.22, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
          float topFade = smoothstep(1.0, 0.82, vUv.y);
          vec3 col = mix(uWaterCol, uFoamCol, clamp(foam * 0.7 + bottomSplash, 0.0, 1.0));
          float alpha = (0.48 + foam * 0.34 + bottomSplash * 0.22) * edgeMask * topFade;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.82));
        }
      `,
    });
    const wfMesh = new THREE.Mesh(wfGeo, this.waterfallMat);
    wfMesh.name = "SilentPondWaterfall";
    const wfBaseY = SILENT_POND_SURFACE_Y + 1.55;
    wfMesh.position.set(config.waterfallPos[0], wfBaseY, config.waterfallPos[2]);
    // Face southeast toward the pond center
    wfMesh.rotation.y = Math.atan2(
      SILENT_POND_CENTER[0] - config.waterfallPos[0],
      SILENT_POND_CENTER[1] - config.waterfallPos[2],
    );
    wfMesh.renderOrder = 6;
    this.group.add(wfMesh);
    this.ownedGeometries.push(wfGeo);
    this.ownedMaterials.push(this.waterfallMat);

    // Rising waterfall mist sprites at cascade base
    this.waterfallMistBase = new Float32Array(WATERFALL_MIST_COUNT * 3);
    const mistPos = new Float32Array(WATERFALL_MIST_COUNT * 3);
    for (let i = 0; i < WATERFALL_MIST_COUNT; i++) {
      const ox = (rng() - 0.5) * 2.6;
      const oz = (rng() - 0.5) * 2.2;
      const oy = rng() * 1.4;
      this.waterfallMistBase[i * 3] = config.waterfallPos[0] + ox;
      this.waterfallMistBase[i * 3 + 1] = SILENT_POND_SURFACE_Y + 0.12 + oy;
      this.waterfallMistBase[i * 3 + 2] = config.waterfallPos[2] + oz + 0.65;
      mistPos[i * 3] = this.waterfallMistBase[i * 3];
      mistPos[i * 3 + 1] = this.waterfallMistBase[i * 3 + 1];
      mistPos[i * 3 + 2] = this.waterfallMistBase[i * 3 + 2];
    }
    const mistGeo = new THREE.BufferGeometry();
    mistGeo.setAttribute("position", new THREE.BufferAttribute(mistPos, 3));
    const mistTex = createSoftOrbTexture(
      "rgba(202,234,244,0.55)",
      "rgba(116,178,200,0.22)",
      "rgba(60,120,150,0)",
    );
    this.waterfallMistMat = new THREE.PointsMaterial({
      map: mistTex,
      color: "#a8d8e6",
      size: 1.55,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.waterfallMist = new THREE.Points(mistGeo, this.waterfallMistMat);
    this.waterfallMist.name = "SilentPondWaterfallMist";
    this.waterfallMist.frustumCulled = false;
    this.group.add(this.waterfallMist);
    this.ownedGeometries.push(mistGeo);
    this.ownedMaterials.push(this.waterfallMistMat);
    this.ownedTextures.push(mistTex);
  }

  sampleAt(x: number, z: number): {
    surfaceY: number;
    bedY: number;
    shoreDirX: number;
    shoreDirZ: number;
  } | null {
    const pond = sampleSilentPondInfo(x, z);
    if (pond.rNorm > 1.04) return null;
    const bedY = getWillowbrookHeight(x, z);
    if (bedY >= SILENT_POND_SURFACE_Y - 0.02) return null;
    return {
      surfaceY: SILENT_POND_SURFACE_Y,
      bedY,
      shoreDirX: pond.shoreDirX,
      shoreDirZ: pond.shoreDirZ,
    };
  }

  private buildPondSurfaceGeometry(): THREE.BufferGeometry {
    const radialSegs = 28;
    const angularSegs = 64;
    const positions: number[] = [];
    const depths: number[] = [];
    const shoreMasks: number[] = [];
    const indices: number[] = [];

    // Center vertex
    const cBed = getWillowbrookHeight(SILENT_POND_CENTER[0], SILENT_POND_CENTER[1]);
    positions.push(SILENT_POND_CENTER[0], SILENT_POND_SURFACE_Y, SILENT_POND_CENTER[1]);
    depths.push(Math.max(0, SILENT_POND_SURFACE_Y - cBed));
    shoreMasks.push(1.0);

    for (let r = 1; r <= radialSegs; r++) {
      const rFrac = (r / radialSegs) * 1.07; // slight overlap tucked neatly into bank
      for (let a = 0; a < angularSegs; a++) {
        const theta = (a / angularSegs) * Math.PI * 2;
        const baseR =
          15.4 +
          Math.exp(-Math.pow(theta - -2.75, 2) * 3.2) * 1.45 +
          1.95 * Math.sin(theta * 2.0 + 0.45) +
          1.35 * Math.cos(theta * 3.0 - 0.85) +
          0.72 * Math.sin(theta * 4.0 + 1.3);
        const rad = baseR * rFrac;
        const x = SILENT_POND_CENTER[0] + Math.cos(theta) * rad;
        const z = SILENT_POND_CENTER[1] + Math.sin(theta) * rad;
        const bedY = getWillowbrookHeight(x, z);
        const depth = Math.max(0, SILENT_POND_SURFACE_Y - bedY);
        const shoreMask = THREE.MathUtils.clamp(depth / 0.32, 0, 1);
        positions.push(x, SILENT_POND_SURFACE_Y, z);
        depths.push(depth);
        shoreMasks.push(shoreMask);
      }
    }

    // Center fan triangles
    for (let a = 0; a < angularSegs; a++) {
      const next = (a + 1) % angularSegs;
      indices.push(0, 1 + next, 1 + a);
    }
    // Concentric rings
    for (let r = 1; r < radialSegs; r++) {
      const ringStart = 1 + (r - 1) * angularSegs;
      const nextRingStart = 1 + r * angularSegs;
      for (let a = 0; a < angularSegs; a++) {
        const next = (a + 1) % angularSegs;
        const i0 = ringStart + a;
        const i1 = ringStart + next;
        const i2 = nextRingStart + a;
        const i3 = nextRingStart + next;
        indices.push(i0, i1, i3);
        indices.push(i0, i3, i2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("aWaterDepth", new THREE.Float32BufferAttribute(depths, 1));
    geo.setAttribute("aShoreMask", new THREE.Float32BufferAttribute(shoreMasks, 1));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private injectSubmergedCaustics(mat: THREE.MeshStandardMaterial): void {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCausticTime = this.causticsUniform.uTime;
      shader.uniforms.uPondSurfaceY = this.causticsUniform.uSurfaceY;
      shader.uniforms.uCausticsStrength = this.causticsUniform.uCausticsStrength;

      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
           varying vec3 vPondWorldPos;
           varying vec3 vPondWorldNormal;`,
        )
        .replace(
          "#include <worldpos_vertex>",
          `#include <worldpos_vertex>
           vec4 pondWp = vec4(transformed, 1.0);
           #ifdef USE_INSTANCING
             pondWp = instanceMatrix * pondWp;
           #endif
           pondWp = modelMatrix * pondWp;
           vPondWorldPos = pondWp.xyz;
           vec3 pondWn = objectNormal;
           #ifdef USE_INSTANCING
             pondWn = mat3(instanceMatrix) * pondWn;
           #endif
           vPondWorldNormal = normalize(mat3(modelMatrix) * pondWn);`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
           uniform float uCausticTime;
           uniform float uPondSurfaceY;
           uniform float uCausticsStrength;
           varying vec3 vPondWorldPos;
           varying vec3 vPondWorldNormal;`,
        )
        .replace(
          "#include <dithering_fragment>",
          `float subDepth = uPondSurfaceY - vPondWorldPos.y;
           if (subDepth > 0.08 && uCausticsStrength > 0.01) {
             float upFacing = clamp(vPondWorldNormal.y, 0.0, 1.0);
             float depthEnv = smoothstep(0.08, 0.65, subDepth) * smoothstep(11.8, 1.4, subDepth);
             vec2 cp = vPondWorldPos.xz * 1.15;
             float c1 = sin(cp.x * 2.1 + uCausticTime * 1.35 + sin(cp.y * 1.7 - uCausticTime * 0.9));
             float c2 = cos(cp.y * 2.3 - uCausticTime * 1.15 + cos(cp.x * 1.9 + uCausticTime * 1.05));
             float web = pow(clamp(1.0 - abs(c1 + c2) * 0.52, 0.0, 1.0), 4.0);
             // Restrained moody teal caustics ONLY on upward-facing submerged rock faces
             gl_FragColor.rgb += vec3(0.08, 0.34, 0.38) * web * upFacing * depthEnv * uCausticsStrength;
           }
           #include <dithering_fragment>`,
        );
    };
    mat.customProgramCacheKey = () => "lumora_pond_rock_caustics_v1";
  }

  private buildReedClusterGeometry(): THREE.BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vertOffset = 0;

    for (let b = 0; b < 5; b++) {
      const ang = (b / 5) * Math.PI * 2 + 0.3;
      const ox = Math.cos(ang) * 0.14;
      const oz = Math.sin(ang) * 0.14;
      const h = 0.78 + (b % 3) * 0.24;
      const w = 0.05;
      const lean = 0.1 + (b % 2) * 0.08;
      const ca = Math.cos(ang + Math.PI * 0.5);
      const sa = Math.sin(ang + Math.PI * 0.5);

      positions.push(
        ox - ca * w, 0, oz - sa * w,
        ox + ca * w, 0, oz + sa * w,
        ox + Math.cos(ang) * lean * 0.5 - ca * w * 0.65, h * 0.55, oz + Math.sin(ang) * lean * 0.5 - sa * w * 0.65,
        ox + Math.cos(ang) * lean * 0.5 + ca * w * 0.65, h * 0.55, oz + Math.sin(ang) * lean * 0.5 + sa * w * 0.65,
        ox + Math.cos(ang) * lean, h, oz + Math.sin(ang) * lean,
      );
      uvs.push(0, 0, 1, 0, 0, 0.55, 1, 0.55, 0.5, 1);
      indices.push(
        vertOffset, vertOffset + 1, vertOffset + 3,
        vertOffset, vertOffset + 3, vertOffset + 2,
        vertOffset + 2, vertOffset + 3, vertOffset + 4,
      );
      vertOffset += 5;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private buildKelpTuftGeometry(): THREE.BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vOff = 0;

    for (let s = 0; s < 4; s++) {
      const a = (s / 4) * Math.PI * 2 + 0.4;
      const ox = Math.cos(a) * 0.16;
      const oz = Math.sin(a) * 0.16;
      const h = 0.85 + (s % 3) * 0.28;
      const w = 0.085;
      const ca = Math.cos(a + Math.PI * 0.5);
      const sa = Math.sin(a + Math.PI * 0.5);

      const segs = 4;
      for (let k = 0; k <= segs; k++) {
        const t = k / segs;
        const taper = 1 - t * 0.72;
        const waveX = Math.sin(t * 3.1 + s) * 0.12;
        const y = t * h;
        positions.push(
          ox + waveX - ca * w * taper, y, oz - sa * w * taper,
          ox + waveX + ca * w * taper, y, oz + sa * w * taper,
        );
        uvs.push(0, t, 1, t);
        if (k < segs) {
          const row = vOff + k * 2;
          indices.push(row, row + 1, row + 3, row, row + 3, row + 2);
        }
      }
      vOff += (segs + 1) * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private buildLilyPadGeometry(): THREE.BufferGeometry {
    const segs = 10;
    const radius = 0.42;
    const positions: number[] = [0, 0, 0];
    const colors: number[] = [0.16, 0.38, 0.24];
    const indices: number[] = [];

    // Leave classic lily-pad V-notch between angle 0.15 and 2*PI - 0.15
    const startA = 0.18;
    const span = Math.PI * 2 - 0.36;
    for (let i = 0; i <= segs; i++) {
      const a = startA + (i / segs) * span;
      const r = radius * (0.94 + Math.sin(i * 1.9) * 0.06);
      positions.push(Math.cos(a) * r, 0.008, Math.sin(a) * r);
      colors.push(0.11, 0.31, 0.2);
      if (i < segs) {
        indices.push(0, i + 2, i + 1);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private buildSwayPlantMaterial(
    baseHex: string,
    tipHex: string,
    swayAmp: number,
    swaySpeed: number,
  ): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uBaseColor: { value: new THREE.Color(baseHex) },
        uTipColor: { value: new THREE.Color(tipHex) },
        uSwayAmp: { value: swayAmp },
        uSwaySpeed: { value: swaySpeed },
      },
      vertexShader: `
        uniform float uTime;
        uniform float uSwayAmp;
        uniform float uSwaySpeed;
        varying float vH;
        void main() {
          vH = uv.y;
          vec3 p = position;
          vec4 instWorld = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float phase = instWorld.x * 0.45 + instWorld.z * 0.35;
          float sway = sin(uTime * uSwaySpeed + phase) * uSwayAmp * uv.y * uv.y;
          p.x += sway;
          p.z += cos(uTime * uSwaySpeed * 0.8 + phase) * uSwayAmp * 0.6 * uv.y * uv.y;
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uBaseColor;
        uniform vec3 uTipColor;
        varying float vH;
        void main() {
          vec3 col = mix(uBaseColor, uTipColor, smoothstep(0.0, 1.0, vH));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  }

  spawnRipple(x: number, z: number, strength = 0.85): void {
    const slot = this.ripples[this.rippleCursor];
    slot.x = x;
    slot.z = z;
    slot.age = 0;
    slot.strength = Math.min(1.4, Math.max(0.2, strength));
    slot.active = true;
    this.rippleCursor = (this.rippleCursor + 1) % MAX_RIPPLES;
  }

  setFragmentGlowEnabled(enabled: boolean): void {
    this.waterMat.uniforms.uFragmentGlow.value = enabled ? 1.0 : 0.0;
  }

  applyQuality(profile: QualityProfile): void {
    this.qualityTier = profile.tier;
    this.reducedMotion = profile.reducedMotion;
    this.underwaterVisualsAllowed = profile.tier !== "low";

    const rich = profile.tier === "ultra" ? 1.15 : profile.tier === "high" ? 1.0 : profile.tier === "medium" ? 0.68 : 0.35;
    this.waterMat.uniforms.uRichness.value = rich;
    this.causticsUniform.uCausticsStrength.value =
      profile.tier === "ultra" ? 0.52 : profile.tier === "high" ? 0.42 : profile.tier === "medium" ? 0.24 : 0.0;

    const densityRatio =
      profile.tier === "low" ? 0.42 : profile.tier === "medium" ? 0.72 : 1.0;
    this.reedMesh.count = Math.max(1, Math.floor(this.reedCount * densityRatio));
    this.lilyMesh.count = Math.max(1, Math.floor(this.lilyCount * densityRatio));
    this.kelpMesh.count = Math.max(1, Math.floor(this.kelpCount * densityRatio));
    this.waterfallMist.visible = profile.tier !== "low";
  }

  getActiveParticleCount(): number {
    let n = 0;
    if (this.underwaterMotes.visible) n += UNDERWATER_MOTE_COUNT;
    if (this.waterfallMist.visible) n += WATERFALL_MIST_COUNT;
    return n;
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    playerInPond: boolean,
    playerHorizSpeed: number,
    cameraUnderwater: boolean,
    cameraDepthBelowSurface: number,
  ): void {
    const tStep = this.reducedMotion ? dt * 0.25 : dt;
    this.elapsed += tStep;

    this.waterMat.uniforms.uTime.value = this.elapsed;
    this.causticsUniform.uTime.value = this.elapsed;
    this.reedMat.uniforms.uTime.value = this.elapsed;
    this.kelpMat.uniforms.uTime.value = this.elapsed;
    this.lightShaftMat.uniforms.uTime.value = this.elapsed;
    this.waterfallMat.uniforms.uTime.value = this.elapsed;

    // Interactive player swim ripples on pond surface
    if (playerInPond && Math.abs(playerPos.y - (SILENT_POND_SURFACE_Y - 1.0)) < 1.3) {
      this.playerWake.set(playerPos.x, playerPos.z, 0, Math.min(1, 0.45 + playerHorizSpeed * 0.28));
      this.rippleTimer -= dt;
      if (this.rippleTimer <= 0) {
        this.rippleTimer = playerHorizSpeed > 0.6 ? 0.34 : 0.85;
        this.spawnRipple(playerPos.x, playerPos.z, playerHorizSpeed > 0.6 ? 0.85 : 0.42);
      }
    } else {
      this.playerWake.w = Math.max(0, this.playerWake.w - dt * 2.4);
    }

    for (let i = 0; i < MAX_RIPPLES; i++) {
      const r = this.ripples[i];
      if (r.active) {
        r.age += dt;
        if (r.age > 2.4) {
          r.active = false;
          r.strength = 0;
        }
        this.rippleUniforms[i].set(r.x, r.z, r.age, r.active ? r.strength : 0);
      } else {
        this.rippleUniforms[i].w = 0;
      }
    }

    // Camera-driven underwater light shafts & suspended water motes (strictly OFF above surface!)
    const showUnderwaterFx = cameraUnderwater && this.underwaterVisualsAllowed;
    this.lightShaftsGroup.visible = showUnderwaterFx;
    if (showUnderwaterFx) {
      const depthFade = THREE.MathUtils.clamp(1.0 - cameraDepthBelowSurface * 0.14, 0.28, 1.0);
      const baseOp = this.qualityTier === "ultra" ? 0.18 : this.qualityTier === "high" ? 0.15 : 0.1;
      this.lightShaftMat.uniforms.uOpacity.value = baseOp * depthFade;
    }

    this.underwaterMotes.visible = showUnderwaterFx;
    if (showUnderwaterFx) {
      const attr = this.underwaterMotes.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < UNDERWATER_MOTE_COUNT; i++) {
        const bx = this.underwaterMoteBase[i * 3];
        const by = this.underwaterMoteBase[i * 3 + 1];
        const bz = this.underwaterMoteBase[i * 3 + 2];
        attr.setXYZ(
          i,
          bx + Math.sin(this.elapsed * 0.42 + i * 0.7) * 0.32,
          by + Math.cos(this.elapsed * 0.35 + i * 1.1) * 0.18,
          bz + Math.cos(this.elapsed * 0.38 + i * 0.9) * 0.32,
        );
      }
      attr.needsUpdate = true;
    }

    // Gentle rising mist at the base of the northwest waterfall
    if (this.waterfallMist.visible) {
      const mAttr = this.waterfallMist.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < WATERFALL_MIST_COUNT; i++) {
        const phase = (this.elapsed * 0.28 + i / WATERFALL_MIST_COUNT) % 1.0;
        const bx = this.waterfallMistBase[i * 3];
        const bz = this.waterfallMistBase[i * 3 + 2];
        mAttr.setXYZ(
          i,
          bx + Math.sin(phase * 4.0 + i) * 0.35,
          SILENT_POND_SURFACE_Y + 0.15 + phase * 1.65,
          bz + phase * 0.55,
        );
      }
      mAttr.needsUpdate = true;
    }
  }

  getWaterfallPosition(): THREE.Vector3 {
    return this.waterfallPos;
  }

  dispose(): void {
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
  }
}
