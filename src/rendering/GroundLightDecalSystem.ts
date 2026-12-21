import * as THREE from "three";
import type { QualityProfile } from "../engine/QualityManager";

export type GroundLightGroup =
  | "static"
  | "trail_glimmer"
  | "official_cp"
  | "ancient_lantern"
  | "village_lantern"
  | "first_glimmer";

export interface GroundLightPoolSpec {
  x: number;
  z: number;
  radius: number;
  color: string;
  intensity: number;
  pulseSpeed?: number;
  pulseAmp?: number;
  group?: GroundLightGroup;
}

export interface ContactShadowSpec {
  x: number;
  z: number;
  radiusX: number;
  radiusZ: number;
  rotationY?: number;
  opacity?: number;
}

const GROUP_INDEX: Record<GroundLightGroup, number> = {
  static: 0,
  trail_glimmer: 1,
  official_cp: 2,
  ancient_lantern: 3,
  village_lantern: 4,
  first_glimmer: 5,
};

/**
 * Reusable Terrain-Conforming Ground Light-Pool & Contact-AO Decal System (2 draw calls total!).
 *
 * - Renders ALL warm street-lantern ground puddles, warm cottage window spills, and cool cyan
 *   magical glimmer pools in ONE merged terrain-hugging additive mesh (zero extra dynamic PointLights!).
 * - Renders ALL building, windmill, tree, well, and prop contact AO shadows in ONE merged
 *   terrain-hugging soft shadow mesh.
 * - Every vertex conforms precisely to `sampleHeight(x, z)` so decals NEVER float on hills or
 *   show hard square/circle edges.
 * - Story-state visibility (`trail_glimmer`, `official_cp`, `ancient_lantern`) animates via a single
 *   vec4 uniform — zero geometry rebuilds and zero WebGL shader recompilations!
 * - Reusable across every future LUMORA region (villages, forests, caverns, floating islands, ruins).
 */
export class GroundLightDecalSystem {
  readonly group = new THREE.Group();

  private readonly lightMesh: THREE.Mesh | null;
  private readonly lightMat: THREE.ShaderMaterial | null;
  private readonly shadowMesh: THREE.Mesh | null;
  private readonly shadowMat: THREE.ShaderMaterial | null;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  private elapsed = 0;
  private reducedMotion = false;

  constructor(
    sampleHeight: (x: number, z: number) => number,
    lightPools: GroundLightPoolSpec[],
    contactShadows: ContactShadowSpec[],
  ) {
    this.group.name = "GroundLightAndContactAoDecals";

    // 1. Merged terrain-conforming additive ground light pools (1 draw call!)
    if (lightPools.length > 0) {
      const lightGeo = this.buildLightPoolGeometry(sampleHeight, lightPools);
      this.lightMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        uniforms: {
          uTime: { value: 0 },
          uGlobalIntensity: { value: 1.0 },
          uGroupVis: { value: new THREE.Vector4(1.0, 0.0, 0.25, 1.0) },
          uExtraVis: { value: new THREE.Vector2(0.0, 0.0) },
          uFogColor: { value: new THREE.Color("#35496d") },
          uFogNear: { value: 38.0 },
          uFogFar: { value: 146.0 },
        },
        vertexShader: `
          attribute vec3 aColor;
          attribute vec4 aParams; // x = intensity, y = pulseSpeed, z = pulseAmp, w = groupId
          varying vec2 vLocalUv;
          varying vec3 vColor;
          varying vec4 vParams;
          varying float vFogDepth;
          void main() {
            vLocalUv = uv;
            vColor = aColor;
            vParams = aParams;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vec4 mv = viewMatrix * wp;
            vFogDepth = -mv.z;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uGlobalIntensity;
          uniform vec4 uGroupVis;
          uniform vec2 uExtraVis;
          uniform vec3 uFogColor;
          uniform float uFogNear;
          uniform float uFogFar;
          varying vec2 vLocalUv;
          varying vec3 vColor;
          varying vec4 vParams;
          varying float vFogDepth;

          void main() {
            // Select per-story-group visibility cleanly with zero branches/recompiles
            float gid = vParams.w;
            float gVis = gid < 0.5
              ? uGroupVis.x
              : (gid < 1.5
                ? uGroupVis.y
                : (gid < 2.5
                  ? uGroupVis.z
                  : (gid < 3.5
                    ? uGroupVis.w
                    : (gid < 4.5 ? uExtraVis.x : uExtraVis.y))));
            if (gVis <= 0.002) discard;

            vec2 d = vLocalUv * 2.0 - 1.0;
            float r2 = dot(d, d);
            if (r2 >= 1.0) discard;
            float r = sqrt(r2);

            // Smooth multi-stop Gaussian falloff with zero visible outer edge boundary!
            float core = exp(-r2 * 6.8);
            float halo = exp(-r2 * 2.65) * 0.62;
            float outerFeather = 1.0 - smoothstep(0.56, 1.0, r);
            float glow = (core * 0.58 + halo * 0.56) * outerFeather;

            // Gentle cozy lantern flame / magic glimmer flicker
            float wave = 1.0 + sin(uTime * vParams.y + vParams.x * 13.7 + vColor.r * 9.0) * vParams.z;
            float fogFade = 1.0 - smoothstep(uFogNear, uFogFar, vFogDepth) * 0.78;
            float strength = glow * vParams.x * wave * gVis * uGlobalIntensity * fogFade;
            if (strength < 0.003) discard;

            // Warm bright center gently shifts lighter like real scattered light on earth/grass
            vec3 col = mix(vColor, vColor * 1.28 + vec3(0.08, 0.05, 0.01), core * 0.48);
            gl_FragColor = vec4(col * strength, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      });
      this.lightMesh = new THREE.Mesh(lightGeo, this.lightMat);
      this.lightMesh.name = "GroundLightPoolsMerged";
      this.lightMesh.renderOrder = 1;
      this.lightMesh.frustumCulled = false;
      this.group.add(this.lightMesh);
      this.ownedGeometries.push(lightGeo);
      this.ownedMaterials.push(this.lightMat);
    } else {
      this.lightMesh = null;
      this.lightMat = null;
    }

    // 2. Merged terrain-conforming soft Contact AO shadows (1 draw call!)
    if (contactShadows.length > 0) {
      const shadowGeo = this.buildContactShadowGeometry(sampleHeight, contactShadows);
      this.shadowMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        uniforms: {
          uAoStrength: { value: 1.0 },
          uShadowColor: { value: new THREE.Color("#07101e") },
          uFogNear: { value: 38.0 },
          uFogFar: { value: 146.0 },
        },
        vertexShader: `
          attribute float aOpacity;
          varying vec2 vLocalUv;
          varying float vOpacity;
          varying float vFogDepth;
          void main() {
            vLocalUv = uv;
            vOpacity = aOpacity;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vec4 mv = viewMatrix * wp;
            vFogDepth = -mv.z;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform float uAoStrength;
          uniform vec3 uShadowColor;
          uniform float uFogNear;
          uniform float uFogFar;
          varying vec2 vLocalUv;
          varying float vOpacity;
          varying float vFogDepth;

          void main() {
            vec2 d = vLocalUv * 2.0 - 1.0;
            float r2 = dot(d, d);
            if (r2 >= 1.0) discard;
            float r = sqrt(r2);
            // Soft smoothstepped ellipse AO with zero crisp outer rim
            float soft = pow(1.0 - smoothstep(0.18, 1.0, r), 1.65);
            float fogFade = 1.0 - smoothstep(uFogNear, uFogFar, vFogDepth) * 0.7;
            float alpha = soft * vOpacity * uAoStrength * fogFade;
            if (alpha < 0.004) discard;
            gl_FragColor = vec4(uShadowColor, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      });
      this.shadowMesh = new THREE.Mesh(shadowGeo, this.shadowMat);
      this.shadowMesh.name = "GroundContactShadowsMerged";
      this.shadowMesh.renderOrder = 0;
      this.shadowMesh.frustumCulled = false;
      this.group.add(this.shadowMesh);
      this.ownedGeometries.push(shadowGeo);
      this.ownedMaterials.push(this.shadowMat);
    } else {
      this.shadowMesh = null;
      this.shadowMat = null;
    }
  }

  private buildLightPoolGeometry(
    sampleHeight: (x: number, z: number) => number,
    specs: GroundLightPoolSpec[],
  ): THREE.BufferGeometry {
    const segs = 5; // 5x5 subdivided patch per decal hugs terrain slopes smoothly
    const vertsPerQuad = (segs + 1) * (segs + 1);
    const trisPerQuad = segs * segs * 2;
    const positions = new Float32Array(specs.length * vertsPerQuad * 3);
    const uvs = new Float32Array(specs.length * vertsPerQuad * 2);
    const colors = new Float32Array(specs.length * vertsPerQuad * 3);
    const params = new Float32Array(specs.length * vertsPerQuad * 4);
    const indices = new Uint32Array(specs.length * trisPerQuad * 3);

    const tmpCol = new THREE.Color();
    let vCursor = 0;
    let iCursor = 0;

    for (let s = 0; s < specs.length; s++) {
      const spec = specs[s];
      tmpCol.set(spec.color);
      const pulseSpeed = spec.pulseSpeed ?? 2.1;
      const pulseAmp = spec.pulseAmp ?? 0.055;
      const gid = GROUP_INDEX[spec.group ?? "static"];
      const baseVertex = vCursor;

      for (let gz = 0; gz <= segs; gz++) {
        const v = gz / segs;
        const oz = (v * 2 - 1) * spec.radius;
        for (let gx = 0; gx <= segs; gx++) {
          const u = gx / segs;
          const ox = (u * 2 - 1) * spec.radius;
          const wx = spec.x + ox;
          const wz = spec.z + oz;
          const wy = sampleHeight(wx, wz) + 0.048;

          positions[vCursor * 3] = wx;
          positions[vCursor * 3 + 1] = wy;
          positions[vCursor * 3 + 2] = wz;

          uvs[vCursor * 2] = u;
          uvs[vCursor * 2 + 1] = v;

          colors[vCursor * 3] = tmpCol.r;
          colors[vCursor * 3 + 1] = tmpCol.g;
          colors[vCursor * 3 + 2] = tmpCol.b;

          params[vCursor * 4] = spec.intensity;
          params[vCursor * 4 + 1] = pulseSpeed;
          params[vCursor * 4 + 2] = pulseAmp;
          params[vCursor * 4 + 3] = gid;
          vCursor += 1;
        }
      }

      const stride = segs + 1;
      for (let gz = 0; gz < segs; gz++) {
        for (let gx = 0; gx < segs; gx++) {
          const a = baseVertex + gz * stride + gx;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          indices[iCursor++] = a;
          indices[iCursor++] = c;
          indices[iCursor++] = b;
          indices[iCursor++] = b;
          indices[iCursor++] = c;
          indices[iCursor++] = d;
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geo.setAttribute("aParams", new THREE.BufferAttribute(params, 4));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    return geo;
  }

  private buildContactShadowGeometry(
    sampleHeight: (x: number, z: number) => number,
    specs: ContactShadowSpec[],
  ): THREE.BufferGeometry {
    const segs = 4;
    const vertsPerQuad = (segs + 1) * (segs + 1);
    const trisPerQuad = segs * segs * 2;
    const positions = new Float32Array(specs.length * vertsPerQuad * 3);
    const uvs = new Float32Array(specs.length * vertsPerQuad * 2);
    const opacities = new Float32Array(specs.length * vertsPerQuad);
    const indices = new Uint32Array(specs.length * trisPerQuad * 3);

    let vCursor = 0;
    let iCursor = 0;

    for (let s = 0; s < specs.length; s++) {
      const spec = specs[s];
      const rot = spec.rotationY ?? 0;
      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);
      const opacity = spec.opacity ?? 0.44;
      const baseVertex = vCursor;

      for (let gz = 0; gz <= segs; gz++) {
        const v = gz / segs;
        const lz = (v * 2 - 1) * spec.radiusZ;
        for (let gx = 0; gx <= segs; gx++) {
          const u = gx / segs;
          const lx = (u * 2 - 1) * spec.radiusX;
          const wx = spec.x + lx * cosR + lz * sinR;
          const wz = spec.z - lx * sinR + lz * cosR;
          const wy = sampleHeight(wx, wz) + 0.028;

          positions[vCursor * 3] = wx;
          positions[vCursor * 3 + 1] = wy;
          positions[vCursor * 3 + 2] = wz;

          uvs[vCursor * 2] = u;
          uvs[vCursor * 2 + 1] = v;
          opacities[vCursor] = opacity;
          vCursor += 1;
        }
      }

      const stride = segs + 1;
      for (let gz = 0; gz < segs; gz++) {
        for (let gx = 0; gx < segs; gx++) {
          const a = baseVertex + gz * stride + gx;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          indices[iCursor++] = a;
          indices[iCursor++] = c;
          indices[iCursor++] = b;
          indices[iCursor++] = b;
          indices[iCursor++] = c;
          indices[iCursor++] = d;
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geo.setAttribute("aOpacity", new THREE.BufferAttribute(opacities, 1));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    return geo;
  }

  /** Updates dynamic visibility of story-driven ground light pools without any geometry/shader work. */
  setStoryVisibility(
    trailGlimmersOpen: boolean,
    officialCpActive: boolean,
    ancientLanternStrength: number,
  ): void {
    if (!this.lightMat) return;
    const v = this.lightMat.uniforms.uGroupVis.value as THREE.Vector4;
    v.set(1.0, trailGlimmersOpen ? 1.0 : 0.0, officialCpActive ? 1.0 : 0.22, ancientLanternStrength);
  }

  /** Updates visibility of the Mission 01 opening village lantern pool & gated first woodland glimmer pool. */
  setOpeningLightVisibility(villageLanternStrength: number, firstGlimmerStrength: number): void {
    if (!this.lightMat) return;
    const extra = this.lightMat.uniforms.uExtraVis.value as THREE.Vector2;
    extra.set(
      Math.max(0, Math.min(1.2, villageLanternStrength)),
      Math.max(0, Math.min(1.2, firstGlimmerStrength)),
    );
  }

  applyQuality(profile: QualityProfile, fogColor: string, fogNear: number, fogFar: number): void {
    this.reducedMotion = profile.reducedMotion;
    if (this.lightMat) {
      // Even Low gets warm subtle lantern pools so the cinematic twilight identity stays unified!
      this.lightMat.uniforms.uGlobalIntensity.value =
        profile.tier === "ultra"
          ? 1.12
          : profile.tier === "high"
            ? 1.02
            : profile.tier === "medium"
              ? 0.88
              : 0.72;
      this.lightMat.uniforms.uFogColor.value.set(fogColor);
      this.lightMat.uniforms.uFogNear.value = profile.fogEnabled ? fogNear * profile.fogScale : 9999;
      this.lightMat.uniforms.uFogFar.value = profile.fogEnabled ? fogFar * profile.fogScale : 10000;
    }
    if (this.shadowMat && this.shadowMesh) {
      this.shadowMesh.visible = true;
      // Stronger grounding AO on Low where real-time directional shadows are disabled!
      this.shadowMat.uniforms.uAoStrength.value =
        profile.tier === "low" ? 0.92 : Math.max(0.65, profile.ambientOcclusionStrength);
      this.shadowMat.uniforms.uFogNear.value = profile.fogEnabled ? fogNear * profile.fogScale : 9999;
      this.shadowMat.uniforms.uFogFar.value = profile.fogEnabled ? fogFar * profile.fogScale : 10000;
    }
  }

  update(dt: number): void {
    if (!this.lightMat) return;
    this.elapsed += this.reducedMotion ? dt * 0.1 : dt;
    this.lightMat.uniforms.uTime.value = this.elapsed;
  }

  dispose(): void {
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
  }
}
