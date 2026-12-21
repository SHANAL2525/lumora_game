import * as THREE from "three";
import type { QualityProfile } from "../engine/QualityManager";
import type { RegionAtmospherePreset } from "./AtmospherePresets";

interface RidgeLayerConfig {
  name: string;
  radius: number;
  baseY: number;
  minHeight: number;
  maxHeight: number;
  segments: number;
  seed: number;
  coniferTreeline: boolean;
  ridgeColor: string;
  mistColor: string;
  sunriseTintStrength: number;
  baseMistFactor: number;
  renderOrder: number;
}

/**
 * Reusable Multi-Layer Distant Mountain & Conifer Ridge Silhouette System (3 draw calls total).
 * - Wraps 360° around the playable valley outside the gameplay terrain rim, inside the sky dome.
 * - Creates authentic twilight atmospheric perspective:
 *   Layer 2 (Far): Sweeping alpine peaks in hazy periwinkle-indigo catching a delicate rose sunrise rim
 *   Layer 1 (Mid): Cool misty twilight slate-blue mountain ridges framing the valley
 *   Layer 0 (Near): Deep evergreen foothill ridge topped with a crisp procedural shader pine treeline
 * - Cool blue-silver valley mist pools along the base between mountain ranges for true depth separation.
 * - Quality-scaled cleanly (3 layers on High/Ultra, 2 on Medium, 1 lightweight silhouette on Low).
 */
export class DistantHorizonSystem {
  readonly group = new THREE.Group();

  private readonly meshes: THREE.Mesh[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.ShaderMaterial[] = [];

  constructor(preset: RegionAtmospherePreset) {
    this.group.name = "DistantMountainHorizon";

    const sunDir = new THREE.Vector3(...preset.sunDirection).normalize();
    const layers: RidgeLayerConfig[] = [
      // Layer 0 (Closest): Dark conifer foothills with high-res fragment-shader evergreen pine treeline
      {
        name: "HorizonNearConiferFoothills",
        radius: 112,
        baseY: -10,
        minHeight: 15.0,
        maxHeight: 24.5,
        segments: 192,
        seed: 1.7,
        coniferTreeline: true,
        ridgeColor: preset.horizonNearRidgeColor,
        mistColor: preset.horizonMistColor,
        sunriseTintStrength: 0.05,
        baseMistFactor: 0.52,
        renderOrder: -45,
      },
      // Layer 1 (Mid): Sweeping cool misty twilight mountain range
      {
        name: "HorizonMidMountainRange",
        radius: 138,
        baseY: -12,
        minHeight: 21.5,
        maxHeight: 35.0,
        segments: 180,
        seed: 4.3,
        coniferTreeline: false,
        ridgeColor: preset.horizonMidRidgeColor,
        mistColor: preset.horizonMistColor,
        sunriseTintStrength: 0.14,
        baseMistFactor: 0.62,
        renderOrder: -52,
      },
      // Layer 2 (Far): Tall layered alpine mountain range with subtle rose-lavender sunrise atmosphere
      {
        name: "HorizonFarPeaks",
        radius: 164,
        baseY: -14,
        minHeight: 29.0,
        maxHeight: 49.0,
        segments: 180,
        seed: 8.9,
        coniferTreeline: false,
        ridgeColor: preset.horizonFarRidgeColor,
        mistColor: preset.horizonColor,
        sunriseTintStrength: 0.28,
        baseMistFactor: 0.68,
        renderOrder: -60,
      },
    ];

    for (const cfg of layers) {
      const geo = this.buildRidgeRingGeometry(cfg);
      const mat = new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        depthWrite: false,
        transparent: true,
        fog: false,
        uniforms: {
          uRidgeColor: { value: new THREE.Color(cfg.ridgeColor) },
          uMistColor: { value: new THREE.Color(cfg.mistColor) },
          uSunriseColor: { value: new THREE.Color(preset.sunriseGlowColor) },
          uSunDir: { value: sunDir.clone() },
          uSunriseStrength: { value: cfg.sunriseTintStrength * preset.sunriseGlowStrength },
          uBaseMist: { value: cfg.baseMistFactor },
          uFogEnabled: { value: 1.0 },
          uConiferMode: { value: cfg.coniferTreeline ? 1.0 : 0.0 },
        },
        vertexShader: `
          varying vec3 vWorldDir;
          varying float vHeightNorm;
          varying float vTheta;
          void main() {
            vHeightNorm = uv.y;
            vTheta = uv.x * 6.28318530718;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldDir = normalize(position);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform vec3 uRidgeColor;
          uniform vec3 uMistColor;
          uniform vec3 uSunriseColor;
          uniform vec3 uSunDir;
          uniform float uSunriseStrength;
          uniform float uBaseMist;
          uniform float uFogEnabled;
          uniform float uConiferMode;
          varying vec3 vWorldDir;
          varying float vHeightNorm;
          varying float vTheta;

          void main() {
            // Optional crisp multi-scale procedural conifer forest silhouette along nearest foothills
            float alpha = smoothstep(0.0, 0.06, vHeightNorm);
            if (uConiferMode > 0.5) {
              // Layered overlapping triangular pine spires (zero blocky vertex sawteeth!)
              float s1 = 1.0 - abs(fract(vTheta * 56.0) - 0.5) * 2.0;
              float s2 = 1.0 - abs(fract(vTheta * 89.0 + 0.37) - 0.5) * 2.0;
              float s3 = 1.0 - abs(fract(vTheta * 137.0 + 0.61) - 0.5) * 2.0;
              float pineCrown = max(max(pow(s1, 1.25), pow(s2, 1.35) * 0.88), pow(s3, 1.45) * 0.74);
              float groveWave = 0.62 + 0.38 * sin(vTheta * 19.0 + 0.8) * cos(vTheta * 7.0 - 0.5);
              float treeTop = 0.72 + pineCrown * 0.26 * groveWave;
              float crestAlpha = 1.0 - smoothstep(treeTop - 0.016, treeTop + 0.012, vHeightNorm);
              alpha *= crestAlpha;
              if (alpha < 0.01) discard;
            }

            vec3 dirXZ = normalize(vec3(vWorldDir.x, 0.0, vWorldDir.z));
            vec3 sunXZ = normalize(vec3(uSunDir.x, 0.0, uSunDir.z));
            float sunAlign = clamp(dot(dirXZ, sunXZ) * 0.5 + 0.5, 0.0, 1.0);
            float sunSide = pow(sunAlign, 2.8);

            // Subtle faceted ridge shading along height: rich deep twilight silhouette near crest, airy mist at base
            vec3 col = mix(uRidgeColor * 0.85, uRidgeColor * 1.15, smoothstep(0.32, 0.96, vHeightNorm));

            // Delicate rose-lavender sunrise atmospheric tint ONLY on far sunward flanks (never muddy brown!)
            vec3 roseMistTint = mix(uMistColor, uSunriseColor, 0.42);
            float peakRim = smoothstep(0.55, 1.0, vHeightNorm);
            col = mix(col, roseMistTint, sunSide * uSunriseStrength * (0.45 + peakRim * 0.55));

            // Cool silver-blue valley mist rising along the base separating overlapping mountain ranges
            float mistBand = (1.0 - smoothstep(0.06, 0.66, vHeightNorm)) * uBaseMist * uFogEnabled;
            vec3 valleyMistCol = mix(uMistColor, roseMistTint, sunSide * 0.25);
            col = mix(col, valleyMistCol, mistBand);

            gl_FragColor = vec4(col, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = cfg.name;
      mesh.frustumCulled = false;
      mesh.renderOrder = cfg.renderOrder;
      this.group.add(mesh);

      this.meshes.push(mesh);
      this.geometries.push(geo);
      this.materials.push(mat);
    }
  }

  private buildRidgeRingGeometry(cfg: RidgeLayerConfig): THREE.BufferGeometry {
    const segs = cfg.segments;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Multi-octave alpine ridge profile (peaks + passes wrapping seamlessly around 2*PI)
      const w1 = Math.sin(theta * 3.0 + cfg.seed) * 0.45 + 0.5;
      const w2 = Math.sin(theta * 6.0 - cfg.seed * 1.5) * 0.3 + 0.5;
      const w3 = Math.cos(theta * 11.0 + cfg.seed * 2.1) * 0.16 + 0.5;
      const ridged = 1.0 - Math.abs(Math.sin(theta * 5.0 + cfg.seed * 0.65));
      let hNorm = w1 * 0.34 + w2 * 0.24 + w3 * 0.14 + ridged * 0.28;

      // Subtle valley framing: majestic flanking shoulders on left & right, slight open pass dead-center north (-Z)
      const northFocus = Math.max(0, -sinT);
      const centerDip = Math.exp(-cosT * cosT * 9.0) * northFocus * 0.24;
      const flankLift = Math.exp(-Math.pow(Math.abs(cosT) - 0.58, 2.0) * 7.0) * northFocus * 0.22;
      hNorm = Math.max(0.08, Math.min(1.0, hNorm - centerDip + flankLift));

      const topY = cfg.baseY + cfg.minHeight + hNorm * (cfg.maxHeight - cfg.minHeight);

      const x = cosT * cfg.radius;
      const z = sinT * cfg.radius;

      // Bottom vertex (uv.y = 0) & Top crest vertex (uv.y = 1)
      positions.push(x, cfg.baseY, z);
      uvs.push(u, 0);
      positions.push(x, topY, z);
      uvs.push(u, 1);

      if (i < segs) {
        const base = i * 2;
        indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  applyQuality(profile: QualityProfile): void {
    // High/Ultra: all 3 atmospheric mountain layers; Medium: 2 layers; Low: 1 lightweight horizon silhouette
    const visibleCount =
      profile.tier === "low" ? 1 : profile.tier === "medium" ? 2 : this.meshes.length;
    for (let i = 0; i < this.meshes.length; i++) {
      this.meshes[i].visible = i < visibleCount;
      this.materials[i].uniforms.uFogEnabled.value = profile.fogEnabled ? 1.0 : 0.35;
    }
  }

  /** Keeps mountain horizon centered gently around the viewer X/Z (anchored vertically in world space!). */
  update(cameraPos: THREE.Vector3): void {
    this.group.position.set(cameraPos.x, 0, cameraPos.z);
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.meshes.length = 0;
  }
}
