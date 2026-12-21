import * as THREE from "three";
import type { QualityProfile } from "../engine/QualityManager";
import {
  SKYWAY_SUNLIT,
  WILLOWBROOK_TWILIGHT_DAWN,
  type RegionAtmospherePreset,
} from "../rendering/AtmospherePresets";
import { DistantHorizonSystem } from "../rendering/DistantHorizonSystem";
import type { LevelDefinition } from "../types/game";

interface CloudData {
  baseX: number;
  baseY: number;
  baseZ: number;
  speed: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotY: number;
  wrapSpan: number;
}

interface SunbeamPlacement {
  position: [number, number, number];
  scale: [number, number, number];
  phase: number;
}

export class SkyAndAtmosphere {
  readonly group = new THREE.Group();
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly rimLight: THREE.DirectionalLight;
  readonly characterFillLight: THREE.DirectionalLight;

  private readonly preset: RegionAtmospherePreset;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly cloudMesh: THREE.InstancedMesh;
  private readonly cloudMaterial: THREE.ShaderMaterial;
  private readonly cloudData: CloudData[] = [];
  private readonly distantHorizon: DistantHorizonSystem | null;
  private readonly sunbeamMeshes: THREE.Mesh[] = [];
  private readonly sunbeamGeo: THREE.CylinderGeometry;
  private readonly sunbeamMat: THREE.ShaderMaterial;
  private readonly maxClouds = 20;
  private activeCloudCount = 16;
  private sunOffset = new THREE.Vector3(-24, 18, -28);
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private elapsed = 0;
  private mood: "skyway" | "dawn";
  private reducedMotion = false;
  private shadowsAllowed = true;
  private shadowsSuppressed = false;

  constructor(
    scene: THREE.Scene,
    skyConfig: LevelDefinition["sky"],
    mood: "skyway" | "dawn" = "skyway",
    atmospherePreset?: RegionAtmospherePreset,
  ) {
    this.mood = mood;
    this.preset =
      atmospherePreset ?? (mood === "dawn" ? WILLOWBROOK_TWILIGHT_DAWN : SKYWAY_SUNLIT);
    this.group.name = "SkyAndAtmosphere";

    // Visual sunrise direction for sky dome, clouds & horizon scatter
    const sunDir = new THREE.Vector3(...this.preset.sunDirection).normalize();
    const moonDir = new THREE.Vector3(...this.preset.moonDirection).normalize();

    // Keep shadow-casting directional sun slightly elevated (~21° min) to prevent low-angle shadow acne
    const shadowSunDir = sunDir.clone();
    if (shadowSunDir.y < 0.36) {
      shadowSunDir.y = 0.36;
      shadowSunDir.normalize();
    }
    this.sunOffset.copy(shadowSunDir).multiplyScalar(38);

    // 1. Multi-Stop Atmospheric Sky Dome (twilight stars + crescent moon + coral-peach sunrise)
    const skyGeo = new THREE.SphereGeometry(190, 36, 22);
    this.skyMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color(this.preset.zenithColor) },
        uMidSky: { value: new THREE.Color(this.preset.midSkyColor) },
        uHorizon: { value: new THREE.Color(this.preset.horizonColor) },
        uBottom: { value: new THREE.Color(this.preset.bottomColor) },
        uSunriseGlow: { value: new THREE.Color(this.preset.sunriseGlowColor) },
        uSunriseStrength: { value: this.preset.sunriseGlowStrength },
        uSunDir: { value: sunDir.clone() },
        uStarsEnabled: { value: this.preset.starsEnabled ? 1.0 : 0.0 },
        uStarIntensity: { value: this.preset.starIntensity },
        uMoonEnabled: { value: this.preset.moonEnabled ? 1.0 : 0.0 },
        uMoonDir: { value: moonDir.clone() },
        uMoonColor: { value: new THREE.Color(this.preset.moonColor) },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uMidSky;
        uniform vec3 uHorizon;
        uniform vec3 uBottom;
        uniform vec3 uSunriseGlow;
        uniform float uSunriseStrength;
        uniform vec3 uSunDir;
        uniform float uStarsEnabled;
        uniform float uStarIntensity;
        uniform float uMoonEnabled;
        uniform vec3 uMoonDir;
        uniform vec3 uMoonColor;
        uniform float uTime;
        varying vec3 vWorldDir;

        vec3 hash33(vec3 p) {
          p = fract(p * vec3(0.1031, 0.1030, 0.0973));
          p += dot(p, p.yxz + 33.33);
          return fract((p.xxy + p.yxx) * p.zyx);
        }

        float starLayer(vec3 dir, float scale, float threshold, float time) {
          vec3 p = dir * scale;
          vec3 cell = floor(p);
          vec3 rnd = hash33(cell);
          if (rnd.x < threshold) return 0.0;
          vec3 starCenter = normalize(cell + 0.5 + (rnd - 0.5) * 0.56);
          float angDist = length(cross(dir, starCenter)) * scale;
          float core = smoothstep(0.085, 0.015, angDist);
          float twinkle = 0.68 + 0.32 * sin(time * (1.3 + rnd.y * 2.5) + rnd.z * 42.0);
          float brightness = mix(0.45, 1.0, (rnd.x - threshold) / max(0.001, 1.0 - threshold));
          return core * twinkle * brightness;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;

          // Rich 4-stop vertical sky gradient: tight twilight horizon band rising rapidly into deep royal navy zenith
          vec3 col;
          if (h >= 0.0) {
            float lowMix = smoothstep(0.0, 0.135, h);
            float highMix = smoothstep(0.09, 0.52, h);
            vec3 lower = mix(uHorizon, uMidSky, lowMix);
            col = mix(lower, uZenith, highMix);
          } else {
            col = mix(uHorizon, uBottom, pow(clamp(-h * 1.6, 0.0, 1.0), 0.72));
          }

          // Directional coral-peach sunrise bloom tightly hugging the left-ahead lower horizon behind the mountains
          vec3 dirXZ = normalize(vec3(dir.x, 0.0, dir.z) + vec3(1e-5, 0.0, 0.0));
          vec3 sunXZ = normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + vec3(1e-5, 0.0, 0.0));
          float sunAz = max(dot(dirXZ, sunXZ), 0.0);
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);

          float horizonRibbon = exp(-abs(h - 0.028) * 14.5);
          float lowHorizonRibbon = exp(-abs(h - 0.012) * 24.0);
          float sunriseBand = horizonRibbon * pow(sunAz, 2.3) * uSunriseStrength;
          float sunriseCore = lowHorizonRibbon * pow(sunAz, 4.5) * uSunriseStrength;

          // Warm coral-peach sunrise ribbon + golden lip without washing out the upper navy sky!
          col = mix(col, uSunriseGlow, clamp(sunriseBand * 0.84, 0.0, 0.9));
          col += vec3(1.0, 0.76, 0.48) * sunriseCore * 0.56;
          col += uSunriseGlow * pow(sunDot, 7.5) * 0.16 * uSunriseStrength;

          // Sunlit daytime sun disc (only for bright skyway preset where stars are off)
          if (uStarsEnabled < 0.5) {
            col += vec3(1.08, 0.96, 0.78) * smoothstep(0.995, 0.9988, sunDot) * 0.78;
          }

          // Twinkling pinpoint starfield across the deep upper twilight sky
          float moonMask = 1.0;
          if (uMoonEnabled > 0.5) {
            vec3 mDir = normalize(uMoonDir);
            vec3 mRight = normalize(cross(mDir, vec3(0.0, 1.0, 0.0)));
            vec3 mUp = cross(mRight, mDir);
            float inFront = step(0.0, dot(dir, mDir));
            vec2 mp = vec2(dot(dir, mRight), dot(dir, mUp));
            float mDist = length(mp);

            // Crescent moon silhouette: crisp glowing ivory bottom-right arc, clean dark cutout upper-left
            float outerR = 0.0245;
            float cutR = 0.022;
            vec2 cutOffset = vec2(-0.0098, 0.0082);
            float outerDisc = smoothstep(outerR + 0.0014, outerR - 0.001, mDist);
            float cutDisc = smoothstep(cutR + 0.0014, cutR - 0.001, length(mp - cutOffset));
            float crescent = clamp(outerDisc - cutDisc, 0.0, 1.0) * inFront;

            // Soft pearlescent atmospheric glow halo around the crescent
            float innerHalo = exp(-mDist * 26.0) * 0.24 * inFront;
            float outerHalo = exp(-mDist * 8.5) * 0.07 * inFront;
            col += uMoonColor * (innerHalo + outerHalo);
            col = mix(col, uMoonColor * 1.45, crescent);

            moonMask = smoothstep(0.03, 0.068, mDist);
          }

          if (uStarsEnabled > 0.5 && h > 0.10) {
            float starFade = smoothstep(0.11, 0.26, h) * (1.0 - clamp(sunriseBand * 0.92, 0.0, 0.94)) * moonMask;
            float s1 = starLayer(dir, 142.0, 0.962, uTime);
            float s2 = starLayer(dir, 218.0, 0.968, uTime + 11.3) * 0.65;
            vec3 starCol = mix(vec3(0.84, 0.92, 1.0), vec3(1.0, 0.96, 0.88), fract(dir.x * 19.7 + dir.z * 13.1));
            col += starCol * (s1 + s2) * starFade * uStarIntensity;
          }

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, this.skyMaterial);
    this.skyMesh.name = "AtmosphericSkyDome";
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -100;
    this.group.add(this.skyMesh);

    // 2. Reusable 3-Layer Distant Mountain & Conifer Ridge Horizon (3 draw calls total)
    this.distantHorizon = this.preset.distantHorizonEnabled
      ? new DistantHorizonSystem(this.preset)
      : null;
    if (this.distantHorizon) {
      this.group.add(this.distantHorizon.group);
    }

    // 3. Warm-vs-Cool Atmospheric Lighting Rig driven by RegionAtmospherePreset
    this.hemiLight = new THREE.HemisphereLight(
      this.preset.hemiSkyColor,
      this.preset.hemiGroundColor,
      this.preset.hemiIntensity,
    );
    this.group.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(
      this.preset.sunLightColor,
      this.preset.sunLightIntensity,
    );
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 96;
    const d = 17;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.028;
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    // Cool moonlight / sky rim light from upper-right for cinematic silhouette separation
    this.rimLight = new THREE.DirectionalLight(
      this.preset.rimLightColor,
      this.preset.rimLightIntensity,
    );
    this.rimLight.position.set(...this.preset.rimLightDirection);
    this.group.add(this.rimLight);

    // Subtle warm bounce fill so Kiro & village details stay clear & readable inside twilight shadows
    this.characterFillLight = new THREE.DirectionalLight(
      this.preset.characterFillColor,
      this.preset.characterFillIntensity,
    );
    this.characterFillLight.position.set(10, 8, 22);
    this.group.add(this.characterFillLight);

    // 4. Instanced Faceted Low-Poly Sunrise-Lit Clouds (1 draw call!)
    const cloudGeo = this.createCloudGeometry();
    this.cloudMaterial = new THREE.ShaderMaterial({
      fog: false,
      uniforms: {
        uSunDir: { value: sunDir.clone() },
        uCloudLit: { value: new THREE.Color(this.preset.cloudLitColor) },
        uCloudShadow: { value: new THREE.Color(this.preset.cloudShadowColor) },
        uCloudRim: { value: new THREE.Color(this.preset.cloudRimColor) },
        uHorizonColor: { value: new THREE.Color(this.preset.horizonColor) },
        uSunriseColor: { value: new THREE.Color(this.preset.sunriseGlowColor) },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uCloudLit;
        uniform vec3 uCloudShadow;
        uniform vec3 uCloudRim;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunriseColor;
        varying vec3 vWorldPos;
        varying vec3 vLocalPos;

        void main() {
          // Razor-sharp faceted low-poly normal computed per polygon face
          vec3 N = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
          if (!gl_FrontFacing) N = -N;

          // Bias light slightly forward-left so front-left polyhedral facets glow warm coral-peach
          // while right/shadowed facets step cleanly into luminous twilight periwinkle-lavender!
          vec3 L = normalize(vec3(uSunDir.x * 1.25, max(0.18, uSunDir.y * 1.4), uSunDir.z * 0.25 + 0.32));
          float ndl = dot(N, L);

          // Crisp stylized facet shading across polyhedral cloud faces
          float sunFace = smoothstep(-0.22, 0.78, ndl);
          float rimFace = pow(clamp(ndl, 0.0, 1.0), 1.9);

          // Luminous apricot-peach sunrise underbelly bounce + airy lavender top bevel
          float underLift = clamp(-N.y * 0.5 + 0.32, 0.0, 1.0) * smoothstep(-0.35, 0.65, ndl);
          float topHighlight = clamp(N.y * 0.45 + 0.55, 0.0, 1.0);

          vec3 shadowSide = mix(uCloudShadow * 0.76, uCloudShadow * 1.18, topHighlight);
          vec3 col = mix(shadowSide, uCloudLit, sunFace * 0.92);
          col = mix(col, uCloudRim, clamp(rimFace * 0.55 + underLift * 0.35, 0.0, 0.82));

          // Subtle atmospheric blend for lower accent clouds near horizon glow
          vec3 viewDir = normalize(vWorldPos - cameraPosition);
          float lowBlend = 1.0 - smoothstep(0.08, 0.18, viewDir.y);
          vec3 rawSunXZ = normalize(vec3(uSunDir.x, 0.0, uSunDir.z));
          float sunSide = pow(max(dot(normalize(vec3(viewDir.x, 0.0, viewDir.z)), rawSunXZ), 0.0), 2.0);
          vec3 hazeCol = mix(uHorizonColor, uSunriseColor, sunSide * 0.58);
          col = mix(col, hazeCol, lowBlend * 0.26);

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.cloudMesh = new THREE.InstancedMesh(cloudGeo, this.cloudMaterial, this.maxClouds);
    this.cloudMesh.name = "FacetedTwilightClouds";
    this.cloudMesh.castShadow = false;
    this.cloudMesh.receiveShadow = false;
    this.cloudMesh.frustumCulled = false;

    // Carefully composed sculptural low-poly clouds framing the left sunrise & right crescent moon
    const presets: [number, number, number, number, number, number, number][] =
      mood === "dawn"
        ? [
            // Hero northern sky clouds (floating cleanly above the layered mountain peaks & framing the moon!)
            [-21, 25.5, -80, 6.4, 4.1, 4.6, 0.12], // Left-center hero cloud catching peach sunrise!
            [14, 26.8, -86, 6.2, 4.0, 4.6, 0.11], // Right-center hero cloud (left of crescent moon)
            [-56, 20.5, -84, 4.6, 2.4, 3.2, 0.14], // Low sunrise accent cloud on far left
            [-40, 18.8, -78, 3.4, 1.9, 2.5, 0.13], // Small lower puff beneath left hero cloud
            [62, 22.0, -88, 4.8, 2.6, 3.4, 0.12], // Right horizon accent cloud below moon
            [-5, 21.0, -94, 3.4, 1.9, 2.6, 0.11], // Mid-distance puff between heroes
            [38, 19.5, -96, 3.8, 2.1, 2.8, 0.12], // Far right low puff
            [-74, 27.0, -52, 5.2, 3.2, 4.0, 0.14], // Western twilight flank
            [74, 28.0, -54, 5.0, 3.1, 3.8, 0.12], // Eastern twilight flank
            [-68, 25.5, -14, 4.8, 3.0, 3.8, 0.14], // West valley cloud
            [70, 25.0, -16, 4.8, 3.0, 3.8, 0.14], // East valley cloud
            [-42, 26.5, 42, 5.0, 3.1, 4.0, 0.12], // South-west sky
            [40, 27.0, 46, 5.2, 3.2, 4.0, 0.12], // South-east sky
            [0, 28.5, 64, 5.6, 3.4, 4.2, 0.11], // South backdrop
            [-32, 27.5, -112, 6.0, 3.6, 4.5, 0.1], // High far-north cloud
            [28, 28.0, -116, 5.8, 3.5, 4.4, 0.1], // High far-north east cloud
            [-80, 21.0, 18, 4.5, 2.7, 3.5, 0.14], // West-south accent
            [82, 21.5, 20, 4.5, 2.7, 3.5, 0.14], // East-south accent
            [-14, 31.0, -58, 4.0, 2.4, 3.2, 0.13], // High drifting puff
            [46, 29.0, -34, 4.2, 2.6, 3.3, 0.13], // High east puff
          ]
        : [
            [-32, 12, -10, 2.4, 2.0, 2.2, 0.45],
            [34, 15, -18, 2.7, 2.2, 2.4, 0.35],
            [-40, 17, -42, 3.1, 2.4, 2.7, 0.38],
            [38, 19, -46, 2.5, 2.0, 2.2, 0.48],
            [-18, 22, -74, 3.5, 2.8, 3.0, 0.3],
            [22, 20, -80, 3.2, 2.6, 2.8, 0.34],
            [-48, 8, -28, 2.3, 1.9, 2.0, 0.42],
            [46, 9, -32, 2.6, 2.1, 2.3, 0.32],
            [0, 25, -94, 3.8, 3.0, 3.2, 0.25],
            [-28, -8, -24, 2.8, 2.2, 2.5, 0.36],
            [28, -7, -38, 2.9, 2.3, 2.6, 0.4],
            [-20, -9, -56, 3.2, 2.5, 2.8, 0.3],
            [26, -6, -64, 2.7, 2.2, 2.4, 0.33],
            [-14, 16, 14, 2.4, 1.9, 2.2, 0.44],
            [18, 14, 16, 2.2, 1.8, 2.0, 0.38],
            [-44, 15, -66, 3.1, 2.5, 2.8, 0.28],
            [44, 16, -70, 2.9, 2.3, 2.6, 0.36],
            [0, -12, -32, 3.6, 2.8, 3.1, 0.26],
            [-12, 19, -48, 2.6, 2.1, 2.3, 0.31],
            [14, 18, -32, 2.4, 1.9, 2.1, 0.39],
          ];
    for (let i = 0; i < this.maxClouds; i++) {
      const [x, y, z, sx, sy, sz, speed] = presets[i % presets.length];
      this.cloudData.push({
        baseX: x,
        baseY: y,
        baseZ: z,
        scaleX: sx,
        scaleY: sy,
        scaleZ: sz,
        speed,
        rotY: (i * 0.94) % (Math.PI * 2),
        wrapSpan: mood === "dawn" ? 180 : 136,
      });
    }
    this.group.add(this.cloudMesh);

    // 5. Lightweight Stylized Diagonal Volumetric Sunbeams (soft additive light cones)
    this.sunbeamGeo = new THREE.CylinderGeometry(0.55, 2.45, 16, 12, 1, true);
    this.sunbeamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(this.preset.sunbeamColor) },
        uOpacity: { value: this.preset.sunbeamOpacity },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          float vertFade = smoothstep(0.0, 0.32, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
          float edgeSoft = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.65);
          float shimmer = 0.82 + 0.18 * sin(uTime * 0.7 + vUv.x * 6.2831);
          float alpha = vertFade * edgeSoft * shimmer * uOpacity;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });

    const beamSpecs: SunbeamPlacement[] =
      mood === "dawn"
        ? [
            { position: [2.5, 7.5, 18.0], scale: [1.3, 1.1, 1.3], phase: 0.0 },
            { position: [-1.5, 8.2, 2.0], scale: [1.4, 1.15, 1.4], phase: 1.3 },
            { position: [14.0, 9.2, -5.0], scale: [1.35, 1.1, 1.35], phase: 2.5 },
            { position: [1.0, 8.0, -14.0], scale: [1.25, 1.05, 1.25], phase: 3.7 },
            { position: [-0.4, 8.5, -28.0], scale: [1.4, 1.1, 1.4], phase: 4.8 },
            { position: [8.0, 8.8, -20.0], scale: [1.15, 1.0, 1.15], phase: 5.9 },
            { position: [0.2, 9.8, -81.5], scale: [1.7, 1.25, 1.7], phase: 6.4 },
            { position: [-21.5, 8.6, 24.8], scale: [1.5, 1.15, 1.5], phase: 7.2 },
          ]
        : [
            { position: [1.6, 5.5, -0.5], scale: [1.15, 1.0, 1.15], phase: 0.0 },
            { position: [-1.4, 5.8, -12.5], scale: [1.2, 1.05, 1.2], phase: 1.3 },
            { position: [0.2, 8.6, -55.4], scale: [1.55, 1.15, 1.55], phase: 2.5 },
            { position: [1.0, 7.2, -22.0], scale: [1.1, 1.0, 1.1], phase: 3.7 },
            { position: [0.0, 8.2, -41.5], scale: [1.25, 1.05, 1.25], phase: 4.8 },
            { position: [5.9, 8.4, -41.7], scale: [0.95, 0.95, 0.95], phase: 5.9 },
          ];
    const beamQuat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      shadowSunDir.clone(),
    );
    for (const spec of beamSpecs) {
      const m = new THREE.Mesh(this.sunbeamGeo, this.sunbeamMat);
      m.position.set(...spec.position);
      m.quaternion.copy(beamQuat);
      m.scale.set(...spec.scale);
      m.frustumCulled = false;
      m.renderOrder = 2;
      this.sunbeamMeshes.push(m);
      this.group.add(m);
    }

    scene.fog = new THREE.Fog(
      this.preset.fogColor || skyConfig.fogColor,
      this.preset.fogNear || skyConfig.fogNear,
      this.preset.fogFar || skyConfig.fogFar,
    );
    scene.add(this.group);
  }

  /**
   * Builds a lightweight procedural sky-dome PMREM environment reflection texture on High/Ultra
   * (zero external HDR downloads) so cottages, water, lanterns, and Kiro catch true twilight sky IBL.
   */
  syncEnvironmentReflections(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    enabled: boolean,
    envIntensity = 0.34,
  ): void {
    if (!enabled) {
      scene.environment = null;
      return;
    }
    if (!this.envRenderTarget) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(20, 18, 12),
        this.skyMaterial,
      );
      envScene.add(dome);
      this.envRenderTarget = pmrem.fromScene(envScene, 0.04);
      dome.geometry.dispose();
      pmrem.dispose();
    }
    scene.environment = this.envRenderTarget.texture;
    scene.environmentIntensity = envIntensity;
  }

  private createCloudGeometry(): THREE.BufferGeometry {
    // Sculptural faceted low-poly cloud silhouette: wide flat-ish base + billowing peaked crown
    const puffs: [number, number, number, number, number][] = [
      [0.0, 0.24, 0.0, 1.24, 0.92],
      [-1.12, -0.04, 0.14, 0.94, 0.68],
      [1.14, -0.06, -0.1, 0.9, 0.64],
      [-0.46, 0.14, 0.62, 0.78, 0.74],
      [0.54, 0.12, -0.58, 0.76, 0.72],
      [-1.85, -0.22, -0.06, 0.58, 0.48],
      [1.82, -0.24, 0.12, 0.56, 0.46],
    ];
    const positions: number[] = [];
    const normals: number[] = [];
    const tmpGeo = new THREE.IcosahedronGeometry(1, 1);
    const nonIndexed = tmpGeo.index ? tmpGeo.toNonIndexed() : tmpGeo;
    const posAttr = nonIndexed.getAttribute("position");
    const normAttr = nonIndexed.getAttribute("normal");

    for (const [ox, oy, oz, rx, ry] of puffs) {
      for (let i = 0; i < posAttr.count; i++) {
        const px = posAttr.getX(i) * rx + ox;
        let py = posAttr.getY(i) * ry + oy;
        // Gently flatten cloud bottom plane just like stylized storybook clouds
        if (py < -0.36) {
          py = -0.36 + (py + 0.36) * 0.28;
        }
        const pz = posAttr.getZ(i) * rx * 0.72 + oz;
        positions.push(px, py, pz);
        normals.push(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
      }
    }
    tmpGeo.dispose();
    if (nonIndexed !== tmpGeo) nonIndexed.dispose();

    const merged = new THREE.BufferGeometry();
    merged.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    merged.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    return merged;
  }

  applyQuality(
    profile: QualityProfile,
    scene: THREE.Scene,
    skyConfig: LevelDefinition["sky"],
  ): void {
    this.shadowsAllowed = profile.shadowsEnabled;
    this.sunLight.castShadow = this.shadowsAllowed && !this.shadowsSuppressed;
    if (profile.shadowsEnabled) {
      const size = profile.shadowMapSize;
      if (this.sunLight.shadow.mapSize.x !== size) {
        this.sunLight.shadow.mapSize.set(size, size);
        this.sunLight.shadow.map?.dispose();
        this.sunLight.shadow.map = null;
      }
      const d = profile.shadowFrustumHalf;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.camera.updateProjectionMatrix();
    }

    this.reducedMotion = profile.reducedMotion;
    const isHighOrUltra = profile.tier === "high" || profile.tier === "ultra";
    const baseHemi = this.preset.hemiIntensity;
    const baseSun = this.preset.sunLightIntensity;
    const baseFill = this.preset.characterFillIntensity;

    if (this.mood === "dawn") {
      // Richer twilight warm-vs-cool contrast on High/Ultra; slightly brighter fill on Low where shadows are off
      this.hemiLight.intensity =
        profile.tier === "ultra"
          ? baseHemi * 0.96
          : isHighOrUltra
            ? baseHemi
            : profile.tier === "medium"
              ? baseHemi * 1.08
              : baseHemi * 1.24;
      this.sunLight.intensity =
        profile.tier === "ultra" ? baseSun * 1.08 : isHighOrUltra ? baseSun : baseSun * 0.94;
      this.characterFillLight.intensity =
        profile.tier === "ultra" ? baseFill * 1.08 : isHighOrUltra ? baseFill : baseFill * 0.92;
      this.rimLight.intensity = isHighOrUltra
        ? this.preset.rimLightIntensity
        : this.preset.rimLightIntensity * 0.72;
    } else {
      this.hemiLight.intensity = isHighOrUltra ? 1.08 : profile.tier === "medium" ? 1.15 : 1.25;
      this.sunLight.intensity = profile.tier === "ultra" ? 2.38 : 2.25;
      this.characterFillLight.intensity = isHighOrUltra ? 0.42 : 0.32;
    }

    this.activeCloudCount = Math.min(this.maxClouds, profile.cloudClusters);
    this.cloudMesh.count = this.activeCloudCount;

    this.distantHorizon?.applyQuality(profile);

    for (let i = 0; i < this.sunbeamMeshes.length; i++) {
      this.sunbeamMeshes[i].visible = i < profile.sunbeams;
    }
    this.sunbeamMat.uniforms.uOpacity.value = isHighOrUltra
      ? this.preset.sunbeamOpacity
      : this.preset.sunbeamOpacity * 0.65;

    const fogColor = this.preset.fogColor || skyConfig.fogColor;
    const fogNear = this.preset.fogNear || skyConfig.fogNear;
    const fogFar = this.preset.fogFar || skyConfig.fogFar;
    if (profile.fogEnabled) {
      if (!(scene.fog instanceof THREE.Fog)) {
        scene.fog = new THREE.Fog(fogColor, fogNear, fogFar);
      }
      scene.fog.color.set(fogColor);
      scene.fog.near = fogNear * profile.fogScale;
      scene.fog.far = fogFar * profile.fogScale;
    } else {
      scene.fog = null;
    }
  }

  update(dt: number, focusPos: THREE.Vector3, cameraPos: THREE.Vector3): void {
    this.elapsed += this.reducedMotion ? dt * 0.12 : dt;

    // Move directional shadow camera smoothly with Kiro only when shadows are actively rendering
    if (this.sunLight.castShadow) {
      const snap = 0.25;
      const sx = Math.round(focusPos.x / snap) * snap;
      const sy = Math.round(focusPos.y / snap) * snap;
      const sz = Math.round(focusPos.z / snap) * snap;
      this.sunLight.target.position.set(sx, sy, sz);
      this.sunLight.position.set(
        sx + this.sunOffset.x,
        sy + this.sunOffset.y,
        sz + this.sunOffset.z,
      );
    }

    // Skip exterior sky/sunbeam/cloud uploads entirely while underground in cave or Sanctuary!
    if (!this.skyMesh.visible) return;

    this.skyMaterial.uniforms.uTime.value = this.elapsed;
    this.sunbeamMat.uniforms.uTime.value = this.elapsed;

    // Keep sky dome & distant mountain horizon cleanly anchored around camera
    this.skyMesh.position.copy(cameraPos);
    this.distantHorizon?.update(cameraPos);

    // Drift faceted clouds gently across the twilight sky
    if (this.cloudMesh.visible) {
      for (let i = 0; i < this.activeCloudCount; i++) {
        const c = this.cloudData[i];
        const halfSpan = c.wrapSpan * 0.5;
        const driftX = ((((c.baseX + this.elapsed * c.speed + halfSpan) % c.wrapSpan) + c.wrapSpan) % c.wrapSpan) - halfSpan;
        const bobY = c.baseY + Math.sin(this.elapsed * 0.28 + i) * 0.28;
        this.tmpPos.set(driftX, bobY, c.baseZ);
        this.tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, c.rotY);
        this.tmpScale.set(c.scaleX, c.scaleY, c.scaleZ);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.cloudMesh.setMatrixAt(i, this.tmpMat);
      }
      this.cloudMesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Suppresses directional shadow-map rendering while inside enclosed underground tunnels (0 shadow pass cost!). */
  setShadowsSuppressed(suppressed: boolean): void {
    if (this.shadowsSuppressed === suppressed) return;
    this.shadowsSuppressed = suppressed;
    this.sunLight.castShadow = this.shadowsAllowed && !this.shadowsSuppressed;
  }

  /** Toggles exterior sky dome, clouds, distant mountains & sunbeams (culling them inside enclosed underground caverns while preserving lights!). */
  setExteriorVisualsVisible(visible: boolean): void {
    this.skyMesh.visible = visible;
    this.cloudMesh.visible = visible;
    if (this.distantHorizon) {
      this.distantHorizon.group.visible = visible;
    }
    for (const beam of this.sunbeamMeshes) {
      beam.visible = visible;
    }
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.group);
    scene.environment = null;
    if (this.envRenderTarget) {
      this.envRenderTarget.texture.dispose();
      this.envRenderTarget.dispose();
      this.envRenderTarget = null;
    }
    this.distantHorizon?.dispose();
    this.skyMesh.geometry.dispose();
    this.skyMaterial.dispose();
    this.cloudMesh.geometry.dispose();
    this.cloudMaterial.dispose();
    this.sunbeamGeo.dispose();
    this.sunbeamMat.dispose();
    this.sunLight.shadow.map?.texture.dispose();
    this.sunLight.shadow.dispose();
  }
}
