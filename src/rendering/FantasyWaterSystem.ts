import * as THREE from "three";
import type { QualityProfile } from "../engine/QualityManager";
import type { RegionAtmospherePreset } from "./AtmospherePresets";

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export interface WaterReflectLight {
  position: [number, number, number];
  color: string;
  strength: number;
}

export interface FantasyWaterConfig {
  centerline: [number, number][];
  sampleHeight: (x: number, z: number) => number;
  getHalfWidth: (x: number, z: number) => number;
  getWaterY: (x: number, z: number, bankMinH: number, bedH: number) => number;
  atmosphere: RegionAtmospherePreset;
  deepColor?: string;
  midColor?: string;
  shallowColor?: string;
  foamColor?: string;
  reflectLights?: WaterReflectLight[];
  crossingKeepoutPoints?: { x: number; z: number; radius: number }[];
  seed?: number;
}

const MAX_REFLECT_LIGHTS = 8;
const MAX_INTERACTIVE_RIPPLES = 8;
const SPLASH_POOL_SIZE = 48;

export interface WaterSample {
  inWater: boolean;
  waterY: number;
  depth: number;
  edgeFactor: number;
}

interface WaterSpineNode {
  x: number;
  z: number;
  waterY: number;
  halfWidth: number;
}

interface ActiveRipple {
  x: number;
  z: number;
  age: number;
  strength: number;
  active: boolean;
}

interface SplashDroplet {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  waterY: number;
}

/**
 * Reusable Premium Stylized Fantasy Water & Riverbank System (3 draw calls total!):
 * 1. Twilight-teal animated water ribbon shader with:
 *    - Deep twilight teal & blue depth gradient + soft feathered shoreline blending
 *    - 3-octave animated ripple normal perturbation
 *    - Fresnel shading + analytic twilight sky/sunrise/moon reflection (zero RTT overhead!)
 *    - Shimmering broken-up warm lantern, cottage window & cyan magic reflections along ripples
 *    - Subtle translucent eddy foam near banks & stepping-stone crossings
 * 2. Instanced moss-capped faceted riverbank boulders & wet stones lining both shores (1 draw call)
 * 3. Instanced GPU wind-swaying riverbank reeds & sedge clusters (1 draw call)
 *
 * Designed to drop directly into any future LUMORA river, stream, lake, or floating island pond.
 */
export class FantasyWaterSystem {
  readonly group = new THREE.Group();

  private readonly waterMesh: THREE.Mesh;
  private readonly waterMat: THREE.ShaderMaterial;
  private readonly rockMesh: THREE.InstancedMesh;
  private readonly reedMesh: THREE.InstancedMesh;
  private readonly reedMat: THREE.ShaderMaterial;

  private readonly waterSpine: WaterSpineNode[] = [];
  private readonly ripples: ActiveRipple[] = [];
  private readonly rippleUniformArray: THREE.Vector4[] = [];
  private readonly playerWakeUniform = new THREE.Vector4(0, -100, 0, 0);
  private rippleCursor = 0;

  private readonly splashPoints: THREE.Points;
  private readonly splashPosAttr: THREE.BufferAttribute;
  private readonly splashAlphaAttr: THREE.BufferAttribute;
  private readonly splashPool: SplashDroplet[] = [];
  private splashCursor = 0;
  private splashEnabled = true;

  private wasInWater = false;
  private wasGroundedInWater = true;
  private strideRippleTimer = 0;
  private idleRippleTimer = 0;
  private readonly sampleResult: WaterSample = {
    inWater: false,
    waterY: 0,
    depth: 0,
    edgeFactor: 1,
  };

  private readonly rockTotal: number;
  private readonly reedTotal: number;
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private elapsed = 0;
  private reducedMotion = false;

  constructor(config: FantasyWaterConfig) {
    this.group.name = "FantasyWaterAndRiverbanks";
    const curvePts = config.centerline.map(([x, z]) => new THREE.Vector3(x, 0, z));
    const curve = new THREE.CatmullRomCurve3(curvePts);

    const sunDir = new THREE.Vector3(...config.atmosphere.sunDirection).normalize();
    const moonDir = new THREE.Vector3(...config.atmosphere.moonDirection).normalize();

    // Prepare fixed-size uniform arrays for up to 8 warm lantern / window / glimmer reflection emitters
    const reflectPosArray: THREE.Vector4[] = [];
    const reflectColArray: THREE.Color[] = [];
    const lights = config.reflectLights ?? [];
    for (let i = 0; i < MAX_REFLECT_LIGHTS; i++) {
      const l = lights[i];
      if (l) {
        reflectPosArray.push(new THREE.Vector4(l.position[0], l.position[1], l.position[2], l.strength));
        reflectColArray.push(new THREE.Color(l.color));
      } else {
        reflectPosArray.push(new THREE.Vector4(0, -100, 0, 0));
        reflectColArray.push(new THREE.Color("#000000"));
      }
    }

    // Initialize 8 interactive shader ripple slots (x, z, ageSeconds, strength)
    for (let i = 0; i < MAX_INTERACTIVE_RIPPLES; i++) {
      this.ripples.push({ x: 0, z: -999, age: 99, strength: 0, active: false });
      this.rippleUniformArray.push(new THREE.Vector4(0, -999, 99, 0));
    }

    // 1. Water Ribbon Mesh + Twilight Reflective Shader (1 draw call)
    const waterGeo = this.buildWaterRibbonGeometry(curve, config);
    this.waterMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: sunDir },
        uMoonDir: { value: moonDir },
        uDeepColor: { value: new THREE.Color(config.deepColor ?? "#072030") },
        uMidColor: { value: new THREE.Color(config.midColor ?? "#104356") },
        uShallowColor: { value: new THREE.Color(config.shallowColor ?? "#1d5d6b") },
        uFoamColor: { value: new THREE.Color(config.foamColor ?? "#76b2c2") },
        uSkyZenith: { value: new THREE.Color(config.atmosphere.zenithColor) },
        uSkyMid: { value: new THREE.Color(config.atmosphere.midSkyColor) },
        uSkyHorizon: { value: new THREE.Color(config.atmosphere.horizonColor) },
        uSunriseGlow: { value: new THREE.Color(config.atmosphere.sunriseGlowColor) },
        uMoonColor: { value: new THREE.Color(config.atmosphere.moonColor) },
        uFogColor: { value: new THREE.Color(config.atmosphere.fogColor) },
        uFogNear: { value: config.atmosphere.fogNear },
        uFogFar: { value: config.atmosphere.fogFar },
        uRichness: { value: 1.0 },
        uReflectPos: { value: reflectPosArray },
        uReflectCol: { value: reflectColArray },
        uRipples: { value: this.rippleUniformArray },
        uPlayerWake: { value: this.playerWakeUniform },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vFogDepth;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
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
        uniform vec3 uSkyMid;
        uniform vec3 uSkyHorizon;
        uniform vec3 uSunriseGlow;
        uniform vec3 uMoonColor;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        uniform float uRichness;
        uniform vec4 uReflectPos[${MAX_REFLECT_LIGHTS}];
        uniform vec3 uReflectCol[${MAX_REFLECT_LIGHTS}];
        uniform vec4 uRipples[${MAX_INTERACTIVE_RIPPLES}];
        uniform vec4 uPlayerWake;

        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vFogDepth;

        float wHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float wNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x),
            mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          // 1. Domain-warped organic twilight water ripples (zero uniform horizontal striping!)
          vec2 pA = vec2(vWorldPos.x * 1.45, vWorldPos.z * 0.92 - uTime * 0.62);
          vec2 pB = vec2(vWorldPos.x * 0.85 + vWorldPos.z * 1.35, vWorldPos.z * 1.65 - vWorldPos.x * 0.65 - uTime * 0.88);
          float wA = wNoise(pA) - 0.5;
          float wB = wNoise(pB * 1.6 + vec2(wA * 1.1, -wA * 0.8)) - 0.5;
          float wC = wNoise(pA * 3.1 - vec2(uTime * 0.35, uTime * 1.1)) - 0.5;
          float amp = 0.22 * (0.45 + 0.55 * uRichness);
          vec2 rippleGrad = vec2(0.0);
          float rippleFoam = 0.0;

          // Interactive expanding water ripple rings from wading/jumping/splashing player!
          for (int i = 0; i < ${MAX_INTERACTIVE_RIPPLES}; i++) {
            vec4 rp = uRipples[i];
            if (rp.w <= 0.005 || rp.z > 1.75) continue;
            vec2 delta = vWorldPos.xz - rp.xy;
            float d = length(delta) + wB * 0.085;
            float radius = 0.20 + rp.z * 1.42;
            float band = abs(d - radius);
            if (band < 0.62) {
              float fade = pow(max(0.0, 1.0 - rp.z / 1.7), 1.6) * rp.w;
              float env = exp(-band * band * 13.5) * fade;
              float wave = sin((d - radius) * 16.5);
              float dWave = cos((d - radius) * 16.5) * env;
              vec2 rDir = delta / max(length(delta), 0.001);
              rippleGrad += rDir * dWave * 0.48;
              // Silky organic translucent twilight water crest (never harsh neon lines!)
              float crest = smoothstep(0.32, 0.96, wave) * env;
              rippleFoam += crest * 0.44;
            }
          }

          // Subtle live water-contact collar & wake around Kiro's ankles while wading
          if (uPlayerWake.w > 0.01) {
            vec2 pDelta = vWorldPos.xz - uPlayerWake.xy;
            float pd = length(pDelta) + wC * 0.04;
            float collarRing = exp(-pow((pd - 0.30) / 0.13, 2.0)) * uPlayerWake.w;
            float innerSplash = exp(-pd * pd * 11.0) * uPlayerWake.w * (0.18 + 0.32 * uPlayerWake.z);
            float pulse = 0.8 + 0.2 * sin(uTime * 6.0 - pd * 14.0);
            rippleFoam += (collarRing * 0.36 * pulse + innerSplash * 0.28);
            if (pd > 0.02 && pd < 1.0) {
              rippleGrad += (pDelta / max(length(pDelta), 0.001)) * exp(-pd * 2.8) * uPlayerWake.w * (0.16 + 0.26 * uPlayerWake.z);
            }
          }

          vec3 N = normalize(vec3(
            (wA * 0.55 + wB * 0.7 + wC * 0.35) * amp + rippleGrad.x,
            1.0,
            (wB * 0.65 - wA * 0.45 + wC * 0.4) * amp + rippleGrad.y
          ));
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndv = clamp(dot(N, V), 0.0, 1.0);
          float fresnel = pow(1.0 - ndv, 3.3);

          // 2. Deep midnight-teal center blending smoothly into translucent shallows
          float bankEdge = abs(vUv.x - 0.5) * 2.0; // 0 = center, 1 = shore
          float shoreWave = wB * 0.14;
          float edgeSoft = clamp(bankEdge + shoreWave, 0.0, 1.0);
          vec3 waterCol = mix(uDeepColor, uMidColor, smoothstep(0.10, 0.62, edgeSoft));
          waterCol = mix(waterCol, uShallowColor, smoothstep(0.60, 0.94, edgeSoft));

          // Subtle dark undulating depth currents in the river center
          float currentVar = 0.84 + 0.28 * wNoise(vec2(vWorldPos.x * 0.55, vWorldPos.z * 0.55 - uTime * 0.28));
          waterCol *= currentVar;

          // 3. Analytic twilight sky + restrained sunrise & moonlit reflection along R = reflect(-V, N)
          vec3 R = reflect(-V, N);
          float rh = clamp(R.y, 0.0, 1.0);
          vec3 skyRefl = mix(uSkyHorizon * 0.72, uSkyMid, smoothstep(0.0, 0.24, rh));
          skyRefl = mix(skyRefl, uSkyZenith, smoothstep(0.18, 0.68, rh));
          float sunReflAz = pow(max(dot(normalize(vec3(R.x, 0.0, R.z) + vec3(1e-5, 0.0, 0.0)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + vec3(1e-5, 0.0, 0.0))), 0.0), 2.8);
          skyRefl = mix(skyRefl, uSunriseGlow * 0.78, sunReflAz * exp(-rh * 6.0) * 0.24);

          // Soft moon shimmer across ripples
          vec3 Hm = normalize(normalize(uMoonDir) + V);
          float moonSpec = pow(max(dot(N, Hm), 0.0), 68.0) * 0.36 * uRichness;
          skyRefl += uMoonColor * moonSpec;

          // Keep water rich twilight-teal with silky reflections (never pale salmon or silver!)
          float reflMix = clamp(fresnel * (0.44 + 0.22 * uRichness) + 0.06, 0.0, 0.58);
          vec3 col = mix(waterCol, skyRefl * 0.78, reflMix);

          // 4. Shimmering broken-up warm golden lantern, cottage window & cyan glimmer reflections on ripples!
          if (uRichness > 0.2) {
            vec3 lightReflAccum = vec3(0.0);
            for (int i = 0; i < ${MAX_REFLECT_LIGHTS}; i++) {
              vec4 lp = uReflectPos[i];
              if (lp.w <= 0.001) continue;
              vec3 toLight = lp.xyz - vWorldPos;
              float dist = length(toLight);
              float atten = 1.0 / (1.0 + dist * dist * 0.0085);
              vec3 L = toLight / max(dist, 0.001);
              vec3 H = normalize(L + V);
              float streak = pow(max(dot(N, H), 0.0), 22.0);
              float organicBreak = smoothstep(-0.18, 0.32, wB + wC * 0.65);
              float broadPool = pow(max(dot(N, H), 0.0), 6.2) * 0.2;
              lightReflAccum += uReflectCol[i] * lp.w * atten * (streak * 1.75 * organicBreak + broadPool);
            }
            col += lightReflAccum * (0.5 + 0.5 * uRichness) * (1.0 - smoothstep(0.68, 0.96, edgeSoft));
          }

          // 5. Restrained organic shoreline & eddy foam + silky interactive player ripple crests!
          float shoreAlpha = smoothstep(1.0, 0.72, edgeSoft);
          float foamRipple = smoothstep(0.12, 0.44, wB + wC * 0.55);
          float bankFoam = smoothstep(0.74, 0.95, edgeSoft) * foamRipple * 0.26 * (0.4 + 0.6 * uRichness);
          float softRipple = clamp(rippleFoam, 0.0, 0.85) * shoreAlpha;
          float totalFoam = clamp(bankFoam + softRipple * 0.62, 0.0, 0.58);
          vec3 interactiveFoamCol = mix(uFoamColor, vec3(0.58, 0.84, 0.92), clamp(softRipple * 1.15, 0.0, 1.0));
          col = mix(col, interactiveFoamCol, totalFoam);

          // Soft feathered shoreline alpha so water melts organically into damp mossy banks
          float alpha = clamp(shoreAlpha * mix(0.84, 0.94, 1.0 - edgeSoft * 0.35) + softRipple * 0.08, 0.0, 0.96);

          float fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
          col = mix(col, uFogColor, fogFactor * 0.88);

          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    this.waterMesh.name = "FantasyTwilightRiver";
    this.waterMesh.renderOrder = 2;
    this.waterMesh.frustumCulled = false;
    this.group.add(this.waterMesh);
    this.ownedGeometries.push(waterGeo);
    this.ownedMaterials.push(this.waterMat);

    // 2. Instanced Moss-Capped Riverbank Boulders & Wet Shore Stones (1 draw call)
    const { rockMesh, rockTotal, reedMesh, reedMat, reedTotal } = this.buildRiverbankDecor(
      curve,
      config,
    );
    this.rockMesh = rockMesh;
    this.rockTotal = rockTotal;
    this.reedMesh = reedMesh;
    this.reedMat = reedMat;
    this.reedTotal = reedTotal;

    // 3. Pooled Interactive Water Splash Droplet Emitter (1 draw call when splashing, 0 when dry!)
    const splashPositions = new Float32Array(SPLASH_POOL_SIZE * 3);
    const splashAlphas = new Float32Array(SPLASH_POOL_SIZE);
    for (let i = 0; i < SPLASH_POOL_SIZE; i++) {
      splashPositions[i * 3 + 1] = -999;
      this.splashPool.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 0.5,
        waterY: 0,
      });
    }
    const splashGeo = new THREE.BufferGeometry();
    this.splashPosAttr = new THREE.BufferAttribute(splashPositions, 3);
    this.splashAlphaAttr = new THREE.BufferAttribute(splashAlphas, 1);
    splashGeo.setAttribute("position", this.splashPosAttr);
    splashGeo.setAttribute("aAlpha", this.splashAlphaAttr);

    const splashMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uColor: { value: new THREE.Color("#c8f1fb") },
      },
      vertexShader: `
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float sz = (26.0 / max(1.0, -mv.z)) * (0.55 + 0.65 * aAlpha);
          gl_PointSize = aAlpha > 0.01 ? clamp(sz, 2.0, 14.0) : 0.0;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.01) discard;
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c) * 2.0;
          if (d > 1.0) discard;
          float soft = pow(1.0 - d, 1.65);
          gl_FragColor = vec4(uColor, soft * vAlpha * 0.85);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.splashPoints = new THREE.Points(splashGeo, splashMat);
    this.splashPoints.name = "FantasyWaterSplashes";
    this.splashPoints.renderOrder = 4;
    this.splashPoints.frustumCulled = false;
    this.splashPoints.visible = false;
    this.group.add(this.splashPoints);
    this.ownedGeometries.push(splashGeo);
    this.ownedMaterials.push(splashMat);
  }

  private buildWaterRibbonGeometry(
    curve: THREE.CatmullRomCurve3,
    config: FantasyWaterConfig,
  ): THREE.BufferGeometry {
    const steps = 112;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = curve.getPoint(t);
      const tan = curve.getTangent(t);
      const perpX = -tan.z;
      const perpZ = tan.x;
      const pLen = Math.hypot(perpX, perpZ) || 1;
      const nx = perpX / pLen;
      const nz = perpZ / pLen;

      const halfWidth = config.getHalfWidth(p.x, p.z);
      const bankMinH = Math.min(
        config.sampleHeight(p.x + nx * (halfWidth + 1.0), p.z + nz * (halfWidth + 1.0)),
        config.sampleHeight(p.x - nx * (halfWidth + 1.0), p.z - nz * (halfWidth + 1.0)),
      );
      const bedH = config.sampleHeight(p.x, p.z);
      const waterY = config.getWaterY(p.x, p.z, bankMinH, bedH);
      this.waterSpine.push({ x: p.x, z: p.z, waterY, halfWidth });

      positions.push(
        p.x - nx * halfWidth,
        waterY,
        p.z - nz * halfWidth,
        p.x + nx * halfWidth,
        waterY,
        p.z + nz * halfWidth,
      );
      uvs.push(0, t, 1, t);

      if (i < steps) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private buildRiverbankDecor(
    curve: THREE.CatmullRomCurve3,
    config: FantasyWaterConfig,
  ): {
    rockMesh: THREE.InstancedMesh;
    rockTotal: number;
    reedMesh: THREE.InstancedMesh;
    reedMat: THREE.ShaderMaterial;
    reedTotal: number;
  } {
    const rng = mulberry32(config.seed ?? 773109);
    const keepouts = config.crossingKeepoutPoints ?? [];
    const inKeepout = (x: number, z: number): boolean => {
      for (let i = 0; i < keepouts.length; i++) {
        const k = keepouts[i];
        const dx = x - k.x;
        const dz = z - k.z;
        if (dx * dx + dz * dz < k.radius * k.radius) return true;
      }
      return false;
    };

    const rockMats: THREE.Matrix4[] = [];
    const reedMats: THREE.Matrix4[] = [];
    const tmpPos = new THREE.Vector3();
    const tmpQuat = new THREE.Quaternion();
    const tmpEuler = new THREE.Euler();
    const tmpScale = new THREE.Vector3();
    const tmpMat = new THREE.Matrix4();

    // Sample evenly along both shorelines with organic clustering
    const samples = 88;
    for (let i = 1; i < samples; i++) {
      const t = i / samples;
      const p = curve.getPoint(t);
      const tan = curve.getTangent(t);
      const pLen = Math.hypot(tan.x, tan.z) || 1;
      const nx = -tan.z / pLen;
      const nz = tan.x / pLen;
      const halfW = config.getHalfWidth(p.x, p.z);

      for (const side of [-1, 1]) {
        // Riverbank mossy boulders & shore cobbles
        if (rng() < 0.72) {
          const offset = halfW * (0.86 + rng() * 0.42);
          const rx = p.x + nx * side * offset + (rng() - 0.5) * 0.5;
          const rz = p.z + nz * side * offset + (rng() - 0.5) * 0.5;
          if (!inKeepout(rx, rz)) {
            const ry = config.sampleHeight(rx, rz);
            const s = 0.26 + rng() * 0.48;
            tmpPos.set(rx, ry + s * 0.16, rz);
            tmpEuler.set((rng() - 0.5) * 0.28, rng() * Math.PI * 2, (rng() - 0.5) * 0.28);
            tmpQuat.setFromEuler(tmpEuler);
            tmpScale.set(s * (0.95 + rng() * 0.55), s * (0.55 + rng() * 0.36), s * (0.85 + rng() * 0.5));
            tmpMat.compose(tmpPos, tmpQuat, tmpScale);
            rockMats.push(tmpMat.clone());
          }
        }

        // Swaying riverbank reed / sedge clusters
        if (rng() < 0.68) {
          const clusterCount = 1 + Math.floor(rng() * 3);
          const baseOff = halfW * (0.92 + rng() * 0.36);
          const cx = p.x + nx * side * baseOff;
          const cz = p.z + nz * side * baseOff;
          for (let c = 0; c < clusterCount; c++) {
            const fx = cx + (rng() - 0.5) * 1.1;
            const fz = cz + (rng() - 0.5) * 1.1;
            if (inKeepout(fx, fz)) continue;
            const fy = config.sampleHeight(fx, fz);
            const s = 0.72 + rng() * 0.68;
            tmpPos.set(fx, fy - 0.03, fz);
            tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * Math.PI * 2);
            tmpScale.set(s * 0.95, s * (0.9 + rng() * 0.38), s * 0.95);
            tmpMat.compose(tmpPos, tmpQuat, tmpScale);
            reedMats.push(tmpMat.clone());
          }
        }
      }
    }

    // Build vertex-colored wet mossy riverbank boulder geometry
    const rockGeo = this.createMossyRiverRockGeometry();
    const rockMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.04,
      flatShading: true,
    });
    const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, Math.max(1, rockMats.length));
    for (let i = 0; i < rockMats.length; i++) {
      rockMesh.setMatrixAt(i, rockMats[i]);
    }
    rockMesh.instanceMatrix.needsUpdate = true;
    rockMesh.receiveShadow = true;
    rockMesh.castShadow = false;
    rockMesh.frustumCulled = false;
    this.group.add(rockMesh);
    this.ownedGeometries.push(rockGeo);
    this.ownedMaterials.push(rockMat);

    // Build swaying slender riverbank reed tuft geometry + twilight shader
    const reedGeo = this.createReedTuftGeometry();
    const reedMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uRootCol: { value: new THREE.Color("#143129") },
        uTipCol: { value: new THREE.Color("#426d48") },
        uFogColor: { value: new THREE.Color(config.atmosphere.fogColor) },
        uFogNear: { value: config.atmosphere.fogNear },
        uFogFar: { value: config.atmosphere.fogFar },
      },
      vertexShader: `
        uniform float uTime;
        varying float vH;
        varying float vFogDepth;
        void main() {
          vH = uv.y;
          vec4 instOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float phase = instOrigin.x * 0.6 + instOrigin.z * 0.5;
          float bend = vH * vH;
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          wp.x += sin(uTime * 1.9 + phase) * 0.14 * bend;
          wp.z += cos(uTime * 1.55 + phase * 1.3) * 0.09 * bend;
          vec4 mv = viewMatrix * wp;
          vFogDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uRootCol;
        uniform vec3 uTipCol;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        varying float vH;
        varying float vFogDepth;
        void main() {
          vec3 col = mix(uRootCol, uTipCol, smoothstep(0.08, 0.95, vH));
          // Subtle golden-olive reed tip highlight
          col += vec3(0.09, 0.08, 0.03) * smoothstep(0.75, 1.0, vH);
          float fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
          col = mix(col, uFogColor, fogFactor * 0.88);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const reedMesh = new THREE.InstancedMesh(reedGeo, reedMat, Math.max(1, reedMats.length));
    for (let i = 0; i < reedMats.length; i++) {
      reedMesh.setMatrixAt(i, reedMats[i]);
    }
    reedMesh.instanceMatrix.needsUpdate = true;
    reedMesh.frustumCulled = false;
    this.group.add(reedMesh);
    this.ownedGeometries.push(reedGeo);
    this.ownedMaterials.push(reedMat);

    return {
      rockMesh,
      rockTotal: rockMats.length,
      reedMesh,
      reedMat,
      reedTotal: reedMats.length,
    };
  }

  private createMossyRiverRockGeometry(): THREE.BufferGeometry {
    const raw = new THREE.IcosahedronGeometry(0.9, 1);
    const geo = raw.index ? raw.toNonIndexed() : raw;
    if (geo !== raw) raw.dispose();

    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const wetBase = new THREE.Color("#253642");
    const stoneMid = new THREE.Color("#4c5d6b");
    const mossDeep = new THREE.Color("#244c34");
    const mossTop = new THREE.Color("#456f42");
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      let y = pos.getY(i);
      let z = pos.getZ(i);
      const j = 1.0 + 0.12 * Math.sin(x * 4.8 + z * 3.7);
      x *= j;
      y *= j * 0.72;
      z *= j;
      if (y < -0.32) y = -0.32 + (y + 0.32) * 0.3;
      pos.setXYZ(i, x, y, z);

      const hNorm = Math.max(0, Math.min(1, (y + 0.35) / 1.0));
      tmp.copy(wetBase).lerp(stoneMid, Math.min(1, hNorm * 1.15));
      const mossT = Math.max(0, Math.min(1, (hNorm - 0.56) / 0.32));
      if (mossT > 0.01) {
        tmp.lerp(mossDeep.clone().lerp(mossTop, hNorm), mossT * 0.85);
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }

  private createReedTuftGeometry(): THREE.BufferGeometry {
    // 5 slender tapered grass/reed stalks fanning out naturally (10 triangles per tuft)
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const blades = 5;
    for (let b = 0; b < blades; b++) {
      const ang = (b / blades) * Math.PI * 2 + 0.25;
      const lean = 0.14 + (b % 3) * 0.06;
      const height = 0.58 + (b % 3) * 0.18;
      const halfW = 0.032;
      const ox = Math.cos(ang) * 0.07;
      const oz = Math.sin(ang) * 0.07;
      const px = -Math.sin(ang) * halfW;
      const pz = Math.cos(ang) * halfW;
      const tx = ox + Math.cos(ang) * lean;
      const tz = oz + Math.sin(ang) * lean;

      const base = b * 3;
      positions.push(
        ox - px, 0, oz - pz,
        ox + px, 0, oz + pz,
        tx, height, tz,
      );
      uvs.push(0, 0, 1, 0, 0.5, 1);
      indices.push(base, base + 1, base + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  applyQuality(profile: QualityProfile, fogColor: string, fogNear: number, fogFar: number): void {
    this.reducedMotion = profile.reducedMotion;
    const fNear = profile.fogEnabled ? fogNear * profile.fogScale : 9999;
    const fFar = profile.fogEnabled ? fogFar * profile.fogScale : 10000;

    this.waterMat.uniforms.uFogColor.value.set(fogColor);
    this.waterMat.uniforms.uFogNear.value = fNear;
    this.waterMat.uniforms.uFogFar.value = fFar;
    this.waterMat.uniforms.uRichness.value =
      profile.waterQuality === "rich" ? 1.0 : profile.waterQuality === "stylized" ? 0.65 : 0.25;

    this.reedMat.uniforms.uFogColor.value.set(fogColor);
    this.reedMat.uniforms.uFogNear.value = fNear;
    this.reedMat.uniforms.uFogFar.value = fFar;

    const decorScale =
      profile.tier === "ultra"
        ? 1.0
        : profile.tier === "high"
          ? 0.92
          : profile.tier === "medium"
            ? 0.65
            : 0.3;
    this.rockMesh.count = Math.min(this.rockTotal, Math.round(this.rockTotal * decorScale));
    this.reedMesh.count = Math.min(this.reedTotal, Math.round(this.reedTotal * decorScale));
    this.rockMesh.visible = this.rockMesh.count > 0;
    this.reedMesh.visible = this.reedMesh.count > 0;
    this.splashEnabled = profile.tier !== "low" || !profile.reducedMotion;
  }

  /** Fast zero-allocation water immersion query along the entire river & woodland creek spine. */
  sampleWaterAt(x: number, y: number, z: number): WaterSample {
    let bestDistSq = Infinity;
    let bestWaterY = 0;
    let bestHalfW = 2.0;

    for (let i = 0; i < this.waterSpine.length - 1; i++) {
      const a = this.waterSpine[i];
      const b = this.waterSpine[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz || 1e-6;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestWaterY = a.waterY + (b.waterY - a.waterY) * t;
        bestHalfW = a.halfWidth + (b.halfWidth - a.halfWidth) * t;
      }
    }

    const dist = Math.sqrt(bestDistSq);
    const edgeFactor = Math.min(1, dist / Math.max(0.25, bestHalfW));
    const depth = bestWaterY - y;
    // Standing on top of a stepping stone leaves y > waterY (depth <= 0), so only wading/swimming triggers water!
    const inWater = dist <= bestHalfW * 0.98 && depth > 0.03;

    this.sampleResult.inWater = inWater;
    this.sampleResult.waterY = bestWaterY;
    this.sampleResult.depth = inWater ? depth : 0;
    this.sampleResult.edgeFactor = edgeFactor;
    return this.sampleResult;
  }

  triggerRipple(x: number, z: number, strength = 0.85): void {
    const slot = this.ripples[this.rippleCursor];
    this.rippleCursor = (this.rippleCursor + 1) % MAX_INTERACTIVE_RIPPLES;
    slot.x = x;
    slot.z = z;
    slot.age = 0;
    slot.strength = Math.min(1.25, Math.max(0.15, strength));
    slot.active = true;
  }

  private spawnSplashDroplets(
    x: number,
    waterY: number,
    z: number,
    intensity: number,
    count: number,
  ): void {
    if (!this.splashEnabled) return;
    const n = this.reducedMotion ? Math.max(2, Math.floor(count * 0.4)) : count;
    for (let i = 0; i < n; i++) {
      const p = this.splashPool[this.splashCursor];
      this.splashCursor = (this.splashCursor + 1) % SPLASH_POOL_SIZE;
      const ang = (i / n) * Math.PI * 2 + Math.random() * 0.9;
      const radialSpeed = (0.55 + Math.random() * 1.15) * (0.65 + intensity * 0.65);
      p.active = true;
      p.x = x + Math.cos(ang) * (0.12 + Math.random() * 0.16);
      p.y = waterY + 0.04;
      p.z = z + Math.sin(ang) * (0.12 + Math.random() * 0.16);
      p.vx = Math.cos(ang) * radialSpeed;
      p.vy = (1.35 + Math.random() * 1.65) * (0.65 + intensity * 0.6);
      p.vz = Math.sin(ang) * radialSpeed;
      p.age = 0;
      p.life = 0.36 + Math.random() * 0.28;
      p.waterY = waterY;
    }
  }

  update(
    dt: number,
    playerPos?: THREE.Vector3,
    playerSpeed = 0,
    playerGrounded = true,
    onWaterSplash?: (intensity: number) => void,
  ): WaterSample {
    this.elapsed += this.reducedMotion ? dt * 0.18 : dt;
    this.waterMat.uniforms.uTime.value = this.elapsed;
    this.reedMat.uniforms.uTime.value = this.elapsed;

    // 1. Track interactive player immersion, ripples & splash droplets
    let sample = this.sampleResult;
    if (playerPos) {
      sample = this.sampleWaterAt(playerPos.x, playerPos.y, playerPos.z);
      const speed01 = Math.min(1, playerSpeed / 5.2);

      if (sample.inWater) {
        this.playerWakeUniform.set(
          playerPos.x,
          playerPos.z,
          speed01,
          Math.min(1, 0.45 + sample.depth * 2.2),
        );

        const justEntered = !this.wasInWater;
        const justLandedInWater = !this.wasGroundedInWater && playerGrounded;

        if (justEntered || justLandedInWater) {
          const impact = justLandedInWater ? 1.12 : Math.min(1.0, 0.72 + speed01 * 0.35);
          this.triggerRipple(playerPos.x, playerPos.z, impact);
          this.spawnSplashDroplets(
            playerPos.x,
            sample.waterY,
            playerPos.z,
            impact,
            justLandedInWater ? 18 : 12,
          );
          onWaterSplash?.(impact);
          this.strideRippleTimer = 0.16;
          this.idleRippleTimer = 0.75;
        } else if (playerSpeed > 0.35) {
          this.strideRippleTimer -= dt;
          if (this.strideRippleTimer <= 0) {
            const strideStrength = 0.56 + speed01 * 0.42;
            this.triggerRipple(playerPos.x, playerPos.z, strideStrength);
            this.spawnSplashDroplets(
              playerPos.x,
              sample.waterY,
              playerPos.z,
              0.42 + speed01 * 0.4,
              playerSpeed > 3.2 ? 6 : 3,
            );
            this.strideRippleTimer = playerSpeed > 3.2 ? 0.2 : 0.34;
          }
          this.idleRippleTimer = 0.7;
        } else {
          // Gentle circular ripples around ankles even while standing still in water
          this.idleRippleTimer -= dt;
          if (this.idleRippleTimer <= 0) {
            this.triggerRipple(playerPos.x, playerPos.z, 0.36);
            this.idleRippleTimer = 1.05;
          }
        }
      } else {
        // Jumping straight up out of water spawns a lively splash behind Kiro!
        if (this.wasInWater && !playerGrounded) {
          this.triggerRipple(playerPos.x, playerPos.z, 0.9);
          this.spawnSplashDroplets(playerPos.x, sample.waterY, playerPos.z, 0.75, 10);
          onWaterSplash?.(0.68);
        }
        // Smoothly fade wake collar when stepping back onto land or stepping stones
        this.playerWakeUniform.w *= Math.max(0, 1 - dt * 8.0);
      }

      this.wasInWater = sample.inWater;
      this.wasGroundedInWater = playerGrounded;
    } else {
      this.playerWakeUniform.w = 0;
    }

    // 2. Advance active shader ripple rings
    for (let i = 0; i < MAX_INTERACTIVE_RIPPLES; i++) {
      const r = this.ripples[i];
      if (r.active) {
        r.age += dt;
        if (r.age >= 2.2) {
          r.active = false;
          r.strength = 0;
        }
      }
      this.rippleUniformArray[i].set(r.x, r.z, r.age, r.active ? r.strength : 0);
    }

    // 3. Advance pooled 3D splash droplets (zero draw calls when none active!)
    let activeSplashCount = 0;
    for (let i = 0; i < SPLASH_POOL_SIZE; i++) {
      const p = this.splashPool[i];
      if (!p.active) {
        this.splashAlphaAttr.setX(i, 0);
        continue;
      }
      p.age += dt;
      p.vy -= 9.8 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      if (p.age >= p.life || p.y < p.waterY - 0.04) {
        p.active = false;
        this.splashPosAttr.setXYZ(i, 0, -999, 0);
        this.splashAlphaAttr.setX(i, 0);
        continue;
      }

      const lifeT = p.age / p.life;
      const alpha = Math.sin(Math.min(1, lifeT) * Math.PI);
      this.splashPosAttr.setXYZ(i, p.x, p.y, p.z);
      this.splashAlphaAttr.setX(i, alpha);
      activeSplashCount += 1;
    }
    this.splashPoints.visible = activeSplashCount > 0;
    if (activeSplashCount > 0) {
      this.splashPosAttr.needsUpdate = true;
      this.splashAlphaAttr.needsUpdate = true;
    }

    return sample;
  }

  dispose(): void {
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
    this.ownedTextures.length = 0;
  }
}
