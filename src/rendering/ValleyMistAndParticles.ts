import * as THREE from "three";
import type { QualityProfile } from "../engine/QualityManager";
import type { Vec3Tuple } from "../types/game";
import type { RegionAtmospherePreset } from "./AtmospherePresets";

export interface ValleyMistSpot {
  x: number;
  z: number;
  scaleX: number;
  scaleZ: number;
  yOffset?: number;
}

export interface ValleyAtmosphereConfig {
  atmosphere: RegionAtmospherePreset;
  sampleHeight: (x: number, z: number) => number;
  chimneyOrigins: Vec3Tuple[];
  mistSpots: ValleyMistSpot[];
  foothillMistRadius?: number;
  foothillMistEnabled?: boolean;
  fireflyBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  leafBounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  magicCyanZThreshold?: number;
}

const SMOKE_WISPS_PER_CHIMNEY = 24;
const MAX_FIREFLIES = 96;
const MAX_LEAVES = 64;

/**
 * Reusable Layered Cinematic Valley Mist, Hearth Smoke, Fireflies & Falling Leaves System (5 draw calls total!):
 * 1. Foothill Horizon Mist Ring: billowing 360° twilight blue-silver mist bank weaving into the distant mountain layers
 * 2. Localized Drifting Ground-Mist Veils: FBM wispy mist ribbons rolling gently across river bends, meadows & hollows
 * 3. Silky Curling Chimney Smoke: GPU-animated continuous tapering hearth plumes rising from village cottages
 * 4. Twinkling Fireflies & Magic Pollen: per-firefly organic blink-cycle shader (warm lantern-gold + cyan magic sparks)
 * 5. Gently Falling Autumn & Woodland Leaves: GPU-instanced tumbling foliage petals
 *
 * Fully data-driven and reusable across all future LUMORA regions.
 */
export class ValleyMistAndParticles {
  readonly group = new THREE.Group();

  private readonly foothillMistMesh: THREE.Mesh | null;
  private readonly foothillMistMat: THREE.ShaderMaterial | null;
  private readonly groundMistMesh: THREE.InstancedMesh;
  private readonly groundMistMat: THREE.ShaderMaterial;
  private readonly mistSeeds: { x: number; y: number; z: number; sx: number; sz: number; speed: number; phase: number }[] = [];

  private readonly smokePoints: THREE.Points | null;
  private readonly smokeMat: THREE.ShaderMaterial | null;
  private readonly smokeCount: number;

  private readonly fireflies: THREE.Points;
  private readonly fireflyMat: THREE.ShaderMaterial;
  private readonly leaves: THREE.InstancedMesh;
  private readonly leafSeeds: { x: number; y: number; z: number; speed: number; drift: number; phase: number }[] = [];

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  private activeFireflies = 0;
  private activeLeaves = 0;
  private reducedMotion = false;
  private elapsed = 0;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3();

  constructor(config: ValleyAtmosphereConfig) {
    this.group.name = "ValleyMistAndAtmosphericParticles";
    const sunDir = new THREE.Vector3(...config.atmosphere.sunDirection).normalize();

    // 1. Billowing 360° Foothill Horizon Mist Ring weaving between playable valley & distant conifer mountains
    if (config.foothillMistEnabled !== false) {
      const radius = config.foothillMistRadius ?? 74;
      const ringGeo = this.buildFoothillMistRingGeometry(radius, 96);
      this.foothillMistMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
        uniforms: {
          uTime: { value: 0 },
          uMistColor: { value: new THREE.Color("#527099") },
          uSunriseColor: { value: new THREE.Color(config.atmosphere.sunriseGlowColor) },
          uSunDir: { value: sunDir.clone() },
          uOpacity: { value: 0.44 },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vWorldDir;
          void main() {
            vUv = uv;
            vWorldDir = normalize(position);
            vec4 wp = modelMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uMistColor;
          uniform vec3 uSunriseColor;
          uniform vec3 uSunDir;
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vWorldDir;

          float mHash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          float mNoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(mHash(i), mHash(i + vec2(1.0, 0.0)), f.x),
              mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), f.x),
              f.y
            );
          }

          void main() {
            float angle = vUv.x * 6.28318530718;
            // Seamlessly wrapping 2-octave drifting mist billows
            vec2 p1 = vec2(cos(angle) * 3.5 + uTime * 0.045, sin(angle) * 3.5 + vUv.y * 2.2);
            vec2 p2 = vec2(cos(angle * 2.0) * 4.5 - uTime * 0.03, sin(angle * 2.0) * 4.5 + vUv.y * 3.4);
            float billow = mNoise(p1) * 0.62 + mNoise(p2) * 0.38;

            // Soft bottom feather + undulating wispy top crest dissolving into foothills
            float bottomFade = smoothstep(0.0, 0.24, vUv.y);
            float topCrest = 0.56 + billow * 0.44;
            float topFade = 1.0 - smoothstep(topCrest - 0.36, topCrest, vUv.y);
            float alpha = bottomFade * topFade * (0.48 + billow * 0.52) * uOpacity;
            if (alpha < 0.004) discard;

            vec3 dirXZ = normalize(vec3(vWorldDir.x, 0.0, vWorldDir.z));
            vec3 sunXZ = normalize(vec3(uSunDir.x, 0.0, uSunDir.z));
            float sunSide = pow(max(dot(dirXZ, sunXZ), 0.0), 2.4);
            vec3 col = mix(uMistColor, mix(uMistColor, uSunriseColor, 0.34), sunSide * 0.52);

            gl_FragColor = vec4(col, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      });
      this.foothillMistMesh = new THREE.Mesh(ringGeo, this.foothillMistMat);
      this.foothillMistMesh.name = "FoothillValleyMistRing";
      this.foothillMistMesh.frustumCulled = false;
      this.foothillMistMesh.renderOrder = -30;
      this.group.add(this.foothillMistMesh);
      this.ownedGeometries.push(ringGeo);
      this.ownedMaterials.push(this.foothillMistMat);
    } else {
      this.foothillMistMesh = null;
      this.foothillMistMat = null;
    }

    // 2. Localized Drifting Wispy FBM Ground-Mist Veils across meadows, river bends & clearing (1 draw call)
    const mistGeo = new THREE.PlaneGeometry(1, 1);
    mistGeo.rotateX(-Math.PI / 2);
    this.groundMistMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color("#6788b2") },
        uOpacity: { value: 0.22 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying float vCamDist;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vCamDist = distance(cameraPosition, wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying float vCamDist;
        varying vec3 vWorldPos;

        float gHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float gNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x),
            mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          vec2 p = vUv - 0.5;
          float r = length(p) * 2.0;
          if (r >= 1.0) discard;
          float radial = pow(1.0 - smoothstep(0.1, 1.0, r), 1.65);

          // World-space billowing multi-octave mist wisps (zero repetitive geometric ovals!)
          vec2 wp = vWorldPos.xz * 0.22;
          float n1 = gNoise(wp + vec2(uTime * 0.14, -uTime * 0.08));
          float n2 = gNoise(wp * 2.15 - vec2(uTime * 0.11, uTime * 0.09));
          float wisp = smoothstep(0.22, 0.85, n1 * 0.62 + n2 * 0.38);

          // Stay crystal clear right at Kiro's feet, swell softly across mid-to-far valley!
          float nearFade = smoothstep(3.5, 11.0, vCamDist);
          float farFade = smoothstep(98.0, 52.0, vCamDist);
          float a = radial * wisp * nearFade * farFade * uOpacity;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const mistCount = config.mistSpots.length;
    this.groundMistMesh = new THREE.InstancedMesh(mistGeo, this.groundMistMat, Math.max(1, mistCount));
    this.groundMistMesh.name = "ValleyGroundMistVeils";
    this.groundMistMesh.frustumCulled = false;
    this.groundMistMesh.renderOrder = 3;
    for (let i = 0; i < mistCount; i++) {
      const sp = config.mistSpots[i];
      const y = config.sampleHeight(sp.x, sp.z) + (sp.yOffset ?? 0.52) + (i % 3) * 0.26;
      this.mistSeeds.push({
        x: sp.x,
        y,
        z: sp.z,
        sx: sp.scaleX,
        sz: sp.scaleZ,
        speed: 0.16 + (i % 5) * 0.04,
        phase: i * 1.17,
      });
    }
    this.group.add(this.groundMistMesh);
    this.ownedGeometries.push(mistGeo);
    this.ownedMaterials.push(this.groundMistMat);

    // 3. Silky Curling Cottage Hearth Smoke Plumes (1 custom GPU Points draw call!)
    const chimneyCount = config.chimneyOrigins.length;
    this.smokeCount = chimneyCount * SMOKE_WISPS_PER_CHIMNEY;
    if (this.smokeCount > 0) {
      const originPositions = new Float32Array(this.smokeCount * 3);
      const smokeParams = new Float32Array(this.smokeCount * 3); // x = phase 0..1, y = swirlSeed, z = sizeMul
      for (let c = 0; c < chimneyCount; c++) {
        const origin = config.chimneyOrigins[c];
        for (let w = 0; w < SMOKE_WISPS_PER_CHIMNEY; w++) {
          const idx = c * SMOKE_WISPS_PER_CHIMNEY + w;
          originPositions[idx * 3] = origin[0];
          originPositions[idx * 3 + 1] = origin[1];
          originPositions[idx * 3 + 2] = origin[2];
          smokeParams[idx * 3] = w / SMOKE_WISPS_PER_CHIMNEY + (c * 0.17) % 1;
          smokeParams[idx * 3 + 1] = c * 2.3 + w * 0.65;
          smokeParams[idx * 3 + 2] = 0.85 + ((w * 37) % 10) * 0.035;
        }
      }
      const smokeGeo = new THREE.BufferGeometry();
      smokeGeo.setAttribute("position", new THREE.BufferAttribute(originPositions, 3));
      smokeGeo.setAttribute("aSmokeParams", new THREE.BufferAttribute(smokeParams, 3));
      this.smokeMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: 1.0 },
          uBaseColor: { value: new THREE.Color("#b4c0d8") },
          uWarmColor: { value: new THREE.Color("#e8c8a8") },
          uOpacity: { value: 0.24 },
        },
        vertexShader: `
          attribute vec3 aSmokeParams;
          uniform float uTime;
          uniform float uPixelRatio;
          varying float vLife;
          varying float vSwirl;
          void main() {
            float life = fract(aSmokeParams.x + uTime * 0.085);
            vLife = life;
            vSwirl = aSmokeParams.y;

            // Smooth rising chimney curl drifting gently with twilight breeze
            float sway = sin(life * 5.2 + aSmokeParams.y) * (0.12 + life * 0.58);
            float driftZ = cos(life * 3.8 + aSmokeParams.y * 0.7) * (0.08 + life * 0.34);
            vec3 pos = position + vec3(sway + life * 1.35, life * 6.2, driftZ - life * 0.45);

            vec4 mv = modelViewMatrix * vec4(pos, 1.0);
            gl_Position = projectionMatrix * mv;
            // Start slender right at chimney pot, bloom gently into soft wisps as it rises
            float worldSize = mix(0.62, 2.55, pow(life, 0.72)) * aSmokeParams.z;
            gl_PointSize = clamp((worldSize * 290.0 * uPixelRatio) / max(1.0, -mv.z), 4.0, 96.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uBaseColor;
          uniform vec3 uWarmColor;
          uniform float uOpacity;
          varying float vLife;
          varying float vSwirl;
          void main() {
            vec2 p = gl_PointCoord * 2.0 - 1.0;
            float r2 = dot(p, p);
            if (r2 >= 1.0) discard;
            // Ultra-soft Gaussian puff so adjacent wisps merge into a continuous silky plume!
            float puff = exp(-r2 * 3.4) * (1.0 - smoothstep(0.55, 1.0, sqrt(r2)));
            float fadeIn = smoothstep(0.0, 0.14, vLife);
            float fadeOut = pow(1.0 - smoothstep(0.28, 1.0, vLife), 1.4);
            float alpha = puff * fadeIn * fadeOut * uOpacity;
            if (alpha < 0.003) discard;
            // Faint warm hearth glow right as smoke leaves the chimney, cooling into twilight mist
            vec3 col = mix(uWarmColor, uBaseColor, smoothstep(0.0, 0.32, vLife));
            gl_FragColor = vec4(col, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      });
      this.smokePoints = new THREE.Points(smokeGeo, this.smokeMat);
      this.smokePoints.name = "SilkyCottageChimneySmoke";
      this.smokePoints.frustumCulled = false;
      this.smokePoints.renderOrder = 4;
      this.group.add(this.smokePoints);
      this.ownedGeometries.push(smokeGeo);
      this.ownedMaterials.push(this.smokeMat);
    } else {
      this.smokePoints = null;
      this.smokeMat = null;
    }

    // 4. Twinkling Magical Fireflies & Floating Twilight Pollen (1 GPU shader Points draw call!)
    const ffBase = new Float32Array(MAX_FIREFLIES * 3);
    const ffParams = new Float32Array(MAX_FIREFLIES * 4); // x = phase, y = blinkSpd, z = size, w = isCyanMagic
    const cyanThreshold = config.magicCyanZThreshold ?? -28;
    for (let i = 0; i < MAX_FIREFLIES; i++) {
      const rx = ((Math.sin(i * 19.31 + 0.7) * 43758.5453) % 1 + 1) % 1;
      const rz = ((Math.sin(i * 71.17 + 2.3) * 43758.5453) % 1 + 1) % 1;
      const x = config.fireflyBounds.minX + rx * (config.fireflyBounds.maxX - config.fireflyBounds.minX);
      const z = config.fireflyBounds.minZ + rz * (config.fireflyBounds.maxZ - config.fireflyBounds.minZ);
      const y = Math.max(0.35, config.sampleHeight(x, z)) + 0.55 + (i % 7) * 0.42;
      ffBase[i * 3] = x;
      ffBase[i * 3 + 1] = y;
      ffBase[i * 3 + 2] = z;

      const isCyan = z < cyanThreshold && i % 3 === 0 ? 1.0 : 0.0;
      ffParams[i * 4] = i * 1.73;
      ffParams[i * 4 + 1] = 1.15 + (i % 5) * 0.34;
      ffParams[i * 4 + 2] = 0.22 + (i % 4) * 0.055;
      ffParams[i * 4 + 3] = isCyan;
    }
    const ffGeo = new THREE.BufferGeometry();
    ffGeo.setAttribute("position", new THREE.BufferAttribute(ffBase, 3));
    ffGeo.setAttribute("aFlyParams", new THREE.BufferAttribute(ffParams, 4));
    this.fireflyMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1.0 },
        uWarmColor: { value: new THREE.Color("#ffe594") },
        uMagicColor: { value: new THREE.Color("#7ef4ff") },
        uOpacity: { value: 0.92 },
      },
      vertexShader: `
        attribute vec4 aFlyParams;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vBlink;
        varying float vMagic;
        void main() {
          float ph = aFlyParams.x;
          float spd = aFlyParams.y;
          vec3 drift = vec3(
            sin(uTime * 0.55 + ph) * 0.85,
            sin(uTime * 0.85 + ph * 1.4) * 0.34,
            cos(uTime * 0.48 + ph * 0.8) * 0.85
          );
          vec4 mv = modelViewMatrix * vec4(position + drift, 1.0);
          gl_Position = projectionMatrix * mv;

          // Organic firefly wink cycle (soft continuous glow + periodic bright twinkle)
          float pulse = pow(0.5 + 0.5 * sin(uTime * spd + ph * 2.1), 2.4);
          vBlink = 0.24 + pulse * 0.96;
          vMagic = aFlyParams.w;

          float distFade = smoothstep(78.0, 22.0, -mv.z);
          float sz = aFlyParams.z * (0.75 + pulse * 0.5) * distFade;
          gl_PointSize = clamp((sz * 260.0 * uPixelRatio) / max(1.0, -mv.z), 2.0, 28.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uWarmColor;
        uniform vec3 uMagicColor;
        uniform float uOpacity;
        varying float vBlink;
        varying float vMagic;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r2 = dot(p, p);
          if (r2 >= 1.0) discard;
          float core = exp(-r2 * 10.0);
          float halo = exp(-r2 * 3.0) * 0.55;
          vec3 col = mix(uWarmColor, uMagicColor, vMagic);
          col = mix(col, vec3(1.0, 0.99, 0.95), core * 0.65);
          gl_FragColor = vec4(col * (core + halo) * vBlink * uOpacity, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.fireflies = new THREE.Points(ffGeo, this.fireflyMat);
    this.fireflies.name = "TwilightFirefliesAndPollen";
    this.fireflies.frustumCulled = false;
    this.fireflies.renderOrder = 5;
    this.group.add(this.fireflies);
    this.ownedGeometries.push(ffGeo);
    this.ownedMaterials.push(this.fireflyMat);

    // 5. Gently Falling Autumn & Woodland Leaves (1 instanced draw call)
    const leafGeo = new THREE.PlaneGeometry(0.14, 0.085);
    const leafMat = new THREE.MeshStandardMaterial({
      color: "#d4c4a2",
      roughness: 0.85,
      side: THREE.DoubleSide,
    });
    this.leaves = new THREE.InstancedMesh(leafGeo, leafMat, MAX_LEAVES);
    this.leaves.name = "FallingTwilightLeaves";
    this.leaves.frustumCulled = false;
    const leafColors = [
      new THREE.Color("#c28e48"),
      new THREE.Color("#b87544"),
      new THREE.Color("#6e8e4f"),
      new THREE.Color("#c88ea0"),
    ];
    for (let i = 0; i < MAX_LEAVES; i++) {
      const rx = ((Math.sin(i * 41.2) * 43758.5) % 1 + 1) % 1;
      const rz = ((Math.sin(i * 89.7) * 43758.5) % 1 + 1) % 1;
      const x = config.leafBounds.minX + rx * (config.leafBounds.maxX - config.leafBounds.minX);
      const z = config.leafBounds.minZ + rz * (config.leafBounds.maxZ - config.leafBounds.minZ);
      const baseH = Math.max(0.5, config.sampleHeight(x, z));
      this.leafSeeds.push({
        x,
        y: baseH + 1.5 + (i % 7) * 0.9,
        z,
        speed: 0.36 + (i % 5) * 0.08,
        drift: 0.62 + (i % 4) * 0.2,
        phase: i * 1.47,
      });
      this.leaves.setColorAt(i, leafColors[i % leafColors.length]);
    }
    if (this.leaves.instanceColor) this.leaves.instanceColor.needsUpdate = true;
    this.group.add(this.leaves);
    this.ownedGeometries.push(leafGeo);
    this.ownedMaterials.push(leafMat);
  }

  private buildFoothillMistRingGeometry(radius: number, segs: number): THREE.BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const baseY = -1.5;
    const topY = 12.5;

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const theta = u * Math.PI * 2;
      const x = Math.cos(theta) * radius;
      const z = Math.sin(theta) * radius;
      positions.push(x, baseY, z, x, topY, z);
      uvs.push(u, 0, u, 1);
      if (i < segs) {
        const b = i * 2;
        indices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  applyQuality(profile: QualityProfile, pixelRatio = 1.0): void {
    this.reducedMotion = profile.reducedMotion;

    if (this.foothillMistMesh && this.foothillMistMat) {
      this.foothillMistMesh.visible = profile.fogEnabled && profile.tier !== "low";
      this.foothillMistMat.uniforms.uOpacity.value =
        profile.tier === "ultra" ? 0.52 : profile.tier === "high" ? 0.44 : 0.3;
    }

    this.groundMistMesh.visible = profile.mistSheetsEnabled && profile.fogEnabled;
    this.groundMistMat.uniforms.uOpacity.value =
      profile.tier === "ultra" ? 0.25 : profile.tier === "high" ? 0.2 : 0.13;

    if (this.smokePoints && this.smokeMat) {
      this.smokePoints.visible = profile.chimneySmokeEnabled;
      this.smokeMat.uniforms.uPixelRatio.value = pixelRatio;
      this.smokeMat.uniforms.uOpacity.value = profile.tier === "ultra" ? 0.26 : 0.22;
    }

    this.activeFireflies = Math.min(MAX_FIREFLIES, profile.fireflies);
    this.fireflies.visible = this.activeFireflies > 0;
    this.fireflies.geometry.setDrawRange(0, this.activeFireflies);
    this.fireflyMat.uniforms.uPixelRatio.value = pixelRatio;

    this.activeLeaves = Math.min(MAX_LEAVES, profile.fallingLeaves);
    this.leaves.count = this.activeLeaves;
    this.leaves.visible = this.activeLeaves > 0;
  }

  getActiveParticleCount(): number {
    return (
      this.activeFireflies +
      this.activeLeaves +
      (this.smokePoints?.visible ? this.smokeCount : 0)
    );
  }

  update(dt: number, cameraPos: THREE.Vector3): void {
    const step = this.reducedMotion ? dt * 0.14 : dt;
    this.elapsed += step;

    if (this.foothillMistMesh && this.foothillMistMat) {
      this.foothillMistMesh.position.set(cameraPos.x, 0, cameraPos.z);
      this.foothillMistMat.uniforms.uTime.value = this.elapsed;
    }

    if (this.groundMistMesh.visible) {
      this.groundMistMat.uniforms.uTime.value = this.elapsed;
      for (let i = 0; i < this.mistSeeds.length; i++) {
        const m = this.mistSeeds[i];
        const driftX = Math.sin(this.elapsed * m.speed + m.phase) * 2.4;
        const driftZ = Math.cos(this.elapsed * m.speed * 0.72 + m.phase) * 1.5;
        this.tmpPos.set(
          m.x + driftX,
          m.y + Math.sin(this.elapsed * 0.35 + m.phase) * 0.14,
          m.z + driftZ,
        );
        this.tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, m.phase + this.elapsed * 0.025);
        this.tmpScale.set(m.sx, 1, m.sz);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.groundMistMesh.setMatrixAt(i, this.tmpMat);
      }
      this.groundMistMesh.instanceMatrix.needsUpdate = true;
    }

    if (this.smokeMat) {
      this.smokeMat.uniforms.uTime.value = this.elapsed;
    }

    this.fireflyMat.uniforms.uTime.value = this.elapsed;

    if (this.leaves.visible && this.activeLeaves > 0) {
      for (let i = 0; i < this.activeLeaves; i++) {
        const lf = this.leafSeeds[i];
        const fallSpan = 5.4;
        const cycle = (this.elapsed * lf.speed + lf.phase) % fallSpan;
        const y = lf.y - cycle + 2.4;
        const x = lf.x + Math.sin(this.elapsed * 1.2 + lf.phase) * lf.drift;
        const z = lf.z + Math.cos(this.elapsed * 0.95 + lf.phase) * (lf.drift * 0.7);
        this.tmpPos.set(x, Math.max(0.35, y), z);
        this.tmpEuler.set(
          this.elapsed * 1.4 + lf.phase,
          this.elapsed * 0.9 + lf.phase * 0.7,
          Math.sin(this.elapsed * 1.8 + lf.phase) * 0.8,
        );
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpScale.setScalar(1.0);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.leaves.setMatrixAt(i, this.tmpMat);
      }
      this.leaves.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
  }
}
