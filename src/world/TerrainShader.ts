import * as THREE from "three";

export interface TerrainShaderUniforms {
  uDetailStrength: { value: number };
  uAoStrength: { value: number };
}

export interface FoliageTwilightOptions {
  sunDirection?: [number, number, number];
  sunriseRimColor?: string;
  moonRimColor?: string;
  rimStrength?: number;
  baseDarken?: number;
  instanceColorVariation?: number;
}

export interface FoliageWindUniforms {
  uTime: { value: number };
  uWindStrength: { value: number };
  uMinSwayY: { value: number };
  uMaxSwayY: { value: number };
  uSwayAmp: { value: number };
  uFadeStart: { value: number };
  uFadeEnd: { value: number };
  uPlayerPos: { value: THREE.Vector3 };
  uPlayerBend: { value: number };
}

export function createFoliageWindUniforms(
  minSwayY: number,
  maxSwayY: number,
  swayAmp: number,
  fadeStart = 120,
  fadeEnd = 160,
): FoliageWindUniforms {
  return {
    uTime: { value: 0 },
    uWindStrength: { value: 1.0 },
    uMinSwayY: { value: minSwayY },
    uMaxSwayY: { value: maxSwayY },
    uSwayAmp: { value: swayAmp },
    uFadeStart: { value: fadeStart },
    uFadeEnd: { value: fadeEnd },
    uPlayerPos: { value: new THREE.Vector3(0, -100, 0) },
    uPlayerBend: { value: 0.0 },
  };
}

/**
 * Enhances vertex-colored terrain PBR materials with:
 * - Organic non-repeating multi-octave dirt-road mottling, pebble grit, mossy shoulders & leaf flecks
 * - Velvety mossy twilight meadow & woodland floor variations
 * - Weathered cobblestone mortar detail & wet riverbank darkening
 * - Subtle worn-road roughness modulation so lantern pools & sunrise glow softly across packed earth
 * - Crevice & slope ambient occlusion
 * Keeps original COLOR_0 vertex colors intact with zero extra texture downloads.
 */
export function enhanceTerrainMaterial(
  baseMaterial: THREE.MeshStandardMaterial,
  uniforms: TerrainShaderUniforms,
  hasSurfaceWeights = false,
): THREE.MeshStandardMaterial {
  const mat = baseMaterial.clone();
  mat.vertexColors = true;
  mat.roughness = 0.88;
  mat.metalness = 0.02;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetailStrength = uniforms.uDetailStrength;
    shader.uniforms.uAoStrength = uniforms.uAoStrength;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        ${hasSurfaceWeights ? "attribute vec4 aSurfaceWeights;" : ""}
        varying vec3 vLumWorldPos;
        varying vec3 vLumWorldNormal;
        varying vec4 vSurfaceWeights;`,
      )
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        vSurfaceWeights = ${hasSurfaceWeights ? "aSurfaceWeights" : "vec4(0.0)"};
        vec4 lumWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          lumWp = instanceMatrix * lumWp;
        #endif
        lumWp = modelMatrix * lumWp;
        vLumWorldPos = lumWp.xyz;
        mat3 lumNormMat = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          lumNormMat = lumNormMat * mat3(instanceMatrix);
        #endif
        vLumWorldNormal = normalize(lumNormMat * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uDetailStrength;
        uniform float uAoStrength;
        varying vec3 vLumWorldPos;
        varying vec3 vLumWorldNormal;
        varying vec4 vSurfaceWeights;

        float lumHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float lumNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = lumHash(i);
          float b = lumHash(i + vec2(1.0, 0.0));
          float c = lumHash(i + vec2(0.0, 1.0));
          float d = lumHash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        float lumFbm(vec2 p) {
          float v = 0.0;
          v += lumNoise(p) * 0.56;
          v += lumNoise(p * 2.13 + vec2(13.7, 5.2)) * 0.28;
          v += lumNoise(p * 4.47 + vec2(3.1, 19.4)) * 0.16;
          return v;
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 wn = normalize(vLumWorldNormal);
        float topMask = smoothstep(0.45, 0.85, wn.y);
        float sideMask = 1.0 - topMask;
        float undersideMask = smoothstep(-0.05, -0.75, wn.y);

        vec2 wp = vLumWorldPos.xz;
        float fbmMacro = lumFbm(wp * 0.22);
        float fbmMed = lumFbm(wp * 0.88 + vec2(4.2, 7.1));
        float microGrain = lumNoise(wp * 4.8 + vec2(11.4, 2.7));
        float finePebble = lumNoise(wp * 11.5 - vec2(6.3, 9.1));

        float pathW = clamp(vSurfaceWeights.x, 0.0, 1.0);
        float plazaW = clamp(vSurfaceWeights.y, 0.0, 1.0);
        float riverW = clamp(vSurfaceWeights.z, 0.0, 1.0);
        float woodW = clamp(vSurfaceWeights.w, 0.0, 1.0);
        float grassW = clamp(1.0 - max(max(pathW, plazaW), riverW * 0.85), 0.0, 1.0);

        // 1. Lush twilight meadow & woodland mossy turf (never repetitive flat green)
        vec3 meadowMoss = vec3(0.76, 0.96, 0.88);
        vec3 meadowWarm = vec3(1.12, 1.09, 0.82);
        vec3 grassTint = mix(meadowMoss, meadowWarm, fbmMacro * 0.68 + fbmMed * 0.32);
        // Subtle clover/turf texture speckle
        grassTint *= 0.92 + microGrain * 0.16;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * grassTint, topMask * grassW * uDetailStrength * 0.72);

        // 2. Natural mottled village dirt road (warm center ruts + fine pebbles + mossy shoulder blend + fallen leaf flecks)
        if (pathW > 0.01) {
          // Organic shoulder feathering breaks straight lane lines naturally!
          float shoulderNoise = (fbmMed - 0.5) * 0.36;
          float organicPath = clamp(pathW + shoulderNoise * (1.0 - abs(pathW * 2.0 - 1.0)), 0.0, 1.0);
          float shoulderBand = smoothstep(0.06, 0.42, organicPath) * (1.0 - smoothstep(0.45, 0.82, organicPath));

          vec3 dirtShadow = vec3(0.76, 0.72, 0.70);
          vec3 dirtOchre = vec3(1.18, 1.06, 0.90);
          vec3 dirtMod = mix(dirtShadow, dirtOchre, fbmMacro * 0.55 + fbmMed * 0.45);
          // Fine sandy gravel & small pebble speckles embedded in packed earth
          float pebbleSpec = smoothstep(0.74, 0.93, finePebble);
          dirtMod = mix(dirtMod, vec3(1.18, 1.14, 1.08), pebbleSpec * 0.32);
          dirtMod *= 0.90 + microGrain * 0.18;

          // Subtle mossy damp soil edging right where grass meets the lane
          vec3 shoulderMoss = vec3(0.72, 0.90, 0.76);
          dirtMod = mix(dirtMod, dirtMod * shoulderMoss, shoulderBand * 0.46);

          // Tiny scattered golden-ochre fallen leaf flecks along road borders & woodland paths
          float leafMask = smoothstep(0.84, 0.95, lumNoise(wp * 5.8 + vec2(21.3, 9.7))) * (shoulderBand * 0.85 + woodW * 0.5);
          vec3 leafCol = vec3(0.32, 0.21, 0.09);

          vec3 roadCol = diffuseColor.rgb * dirtMod;
          roadCol = mix(roadCol, leafCol, leafMask * 0.55);
          diffuseColor.rgb = mix(diffuseColor.rgb, roadCol, organicPath * uDetailStrength * 0.88);
        }

        // 3. Weathered cobblestone plaza with mossy crevices
        if (plazaW > 0.01) {
          vec2 cobUv = wp * 1.45 + vec2(fbmMed * 0.35);
          vec2 cell = abs(fract(cobUv) - 0.5);
          float mortar = smoothstep(0.41, 0.49, max(cell.x, cell.y));
          float stoneVar = 0.88 + lumHash(floor(cobUv)) * 0.24;
          vec3 cobCol = diffuseColor.rgb * stoneVar;
          cobCol = mix(cobCol, vec3(0.10, 0.16, 0.12), mortar * 0.46);
          diffuseColor.rgb = mix(diffuseColor.rgb, cobCol, plazaW * uDetailStrength * 0.75);
        }

        // 4. Damp dark mossy riverbank soil transition
        if (riverW > 0.01) {
          float wetDark = mix(1.0, 0.62, smoothstep(0.22, 0.85, riverW));
          vec3 wetMoss = mix(vec3(1.0), vec3(0.76, 0.94, 0.86), smoothstep(0.08, 0.55, riverW) * fbmMed);
          diffuseColor.rgb *= wetDark * wetMoss;
        }

        // 5. Rocky slope / cliff striation & crevice AO
        float strata = sin(vLumWorldPos.y * 5.2 + lumNoise(wp * 0.9) * 2.5) * 0.5 + 0.5;
        vec3 rockTint = mix(vec3(0.84, 0.87, 0.95), vec3(1.06, 1.01, 0.92), strata);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * rockTint, sideMask * uDetailStrength * 0.44);

        float lipCrevice = smoothstep(0.18, 0.55, wn.y) * (1.0 - smoothstep(0.55, 0.82, wn.y));
        float microHollow = (1.0 - fbmMed) * 0.14;
        float aoFactor = 1.0 - (undersideMask * 0.36 + lipCrevice * 0.18 + microHollow) * uAoStrength;
        diffuseColor.rgb *= aoFactor;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        // Subtle worn earth & damp riverbank roughness variation so lantern light kisses the lane gently
        float rPath = clamp(vSurfaceWeights.x, 0.0, 1.0);
        float rRiver = clamp(vSurfaceWeights.z, 0.0, 1.0);
        float rNoise = lumNoise(vLumWorldPos.xz * 1.1);
        roughnessFactor = mix(roughnessFactor, 0.72 + rNoise * 0.14, rPath * uDetailStrength * 0.68);
        roughnessFactor = mix(roughnessFactor, 0.46 + rNoise * 0.16, smoothstep(0.35, 0.9, rRiver) * uDetailStrength);`,
      );
  };
  mat.customProgramCacheKey = () =>
    hasSurfaceWeights ? "lumora-terrain-painterly-weighted-v2" : "lumora-terrain-painterly-v1";
  mat.needsUpdate = true;
  return mat;
}

/**
 * Adds continuous GPU world-space wind sway, smooth distance culling, optional player foot bending,
 * natural per-instance color variation, and soft twilight sunrise/moonlight rim shading to instanced
 * vegetation while keeping roots (bottom or top) stationary.
 */
export function createWindFoliageMaterial(
  baseMaterial: THREE.MeshStandardMaterial,
  uniforms: FoliageWindUniforms,
  cacheTag: string,
  anchorMode: "bottom" | "top" = "bottom",
  canopyLiftMaxY = 2.8,
  twilight?: FoliageTwilightOptions,
): THREE.MeshStandardMaterial {
  const mat = baseMaterial.clone();
  mat.vertexColors = true;
  mat.roughness = 0.8;
  mat.metalness = 0.0;

  const maskExpr =
    anchorMode === "top"
      ? "smoothstep(uMinSwayY, uMaxSwayY, -position.y)"
      : "smoothstep(uMinSwayY, uMaxSwayY, position.y)";

  const sunDirVec = new THREE.Vector3(...(twilight?.sunDirection ?? [-0.66, 0.16, -0.74])).normalize();
  const sunriseRim = new THREE.Color(twilight?.sunriseRimColor ?? "#f5a373");
  const moonRim = new THREE.Color(twilight?.moonRimColor ?? "#6d9ee8");
  const rimStrength = twilight?.rimStrength ?? 0.0;
  const baseDarken = twilight?.baseDarken ?? 0.92;
  const colorVar = twilight?.instanceColorVariation ?? 0.08;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWindStrength = uniforms.uWindStrength;
    shader.uniforms.uMinSwayY = uniforms.uMinSwayY;
    shader.uniforms.uMaxSwayY = uniforms.uMaxSwayY;
    shader.uniforms.uSwayAmp = uniforms.uSwayAmp;
    shader.uniforms.uFadeStart = uniforms.uFadeStart;
    shader.uniforms.uFadeEnd = uniforms.uFadeEnd;
    shader.uniforms.uPlayerPos = uniforms.uPlayerPos;
    shader.uniforms.uPlayerBend = uniforms.uPlayerBend;
    shader.uniforms.uFolSunDir = { value: sunDirVec };
    shader.uniforms.uSunriseRimCol = { value: sunriseRim };
    shader.uniforms.uMoonRimCol = { value: moonRim };
    shader.uniforms.uRimStrength = { value: rimStrength };

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uTime;
        uniform float uWindStrength;
        uniform float uMinSwayY;
        uniform float uMaxSwayY;
        uniform float uSwayAmp;
        uniform float uFadeStart;
        uniform float uFadeEnd;
        uniform vec3 uPlayerPos;
        uniform float uPlayerBend;
        varying float vFoliageHeight;
        varying float vFoliageCull;
        varying vec3 vFolWorldPos;
        varying vec3 vFolWorldNormal;
        varying float vInstSeed;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vFoliageHeight = position.y;
        vec3 instOrigin = vec3(0.0);
        #ifdef USE_INSTANCING
          instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #endif
        vInstSeed = fract(sin(dot(instOrigin.xz, vec2(12.9898, 78.233))) * 43758.5453);

        // Smooth GPU distance scaling/culling for ground foliage
        float camDist = distance(cameraPosition, instOrigin);
        float distScale = 1.0 - smoothstep(uFadeStart, uFadeEnd, camDist);
        vFoliageCull = distScale;
        transformed *= max(0.0001, distScale);

        float swayMask = ${maskExpr};
        float phase = instOrigin.x * 0.45 + instOrigin.z * 0.38;
        float gust = sin(uTime * 1.65 + phase) * 0.72 + sin(uTime * 3.1 + phase * 1.7 + position.x * 2.2) * 0.28;
        float flutter = cos(uTime * 3.6 + position.z * 3.1 + phase) * 0.35;
        transformed.x += gust * uSwayAmp * swayMask * uWindStrength;
        transformed.z += (gust * 0.55 + flutter * 0.45) * uSwayAmp * swayMask * uWindStrength;
        transformed.y += sin(uTime * 2.3 + phase + position.x) * (uSwayAmp * 0.2) * swayMask * uWindStrength;

        // Subtle player ankle bend on High/Ultra quality for low ground flora
        if (uPlayerBend > 0.5 && distScale > 0.1) {
          vec3 toPlant = instOrigin - uPlayerPos;
          float dXZ = length(toPlant.xz);
          if (dXZ < 0.95 && abs(toPlant.y) < 0.9) {
            float push = (1.0 - dXZ / 0.95) * swayMask;
            vec2 dirXZ = dXZ > 0.001 ? normalize(toPlant.xz) : vec2(1.0, 0.0);
            transformed.x += dirXZ.x * push * 0.24;
            transformed.z += dirXZ.y * push * 0.24;
          }
        }`,
      )
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        vec4 folWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          folWp = instanceMatrix * folWp;
        #endif
        folWp = modelMatrix * folWp;
        vFolWorldPos = folWp.xyz;
        mat3 folNMat = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          folNMat = folNMat * mat3(instanceMatrix);
        #endif
        vFolWorldNormal = normalize(folNMat * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uFolSunDir;
        uniform vec3 uSunriseRimCol;
        uniform vec3 uMoonRimCol;
        uniform float uRimStrength;
        varying float vFoliageHeight;
        varying float vFoliageCull;
        varying vec3 vFolWorldPos;
        varying vec3 vFolWorldNormal;
        varying float vInstSeed;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        if (vFoliageCull < 0.04) discard;
        // Organic per-instance foliage tone diversity (warmer autumn/sage vs cooler pine-emerald)
        vec3 instTint = mix(
          vec3(${(1.0 - colorVar).toFixed(3)}, ${(1.0 - colorVar * 0.4).toFixed(3)}, ${(1.0 + colorVar * 0.6).toFixed(3)}),
          vec3(${(1.0 + colorVar * 0.9).toFixed(3)}, ${(1.0 + colorVar * 0.5).toFixed(3)}, ${(1.0 - colorVar * 0.65).toFixed(3)}),
          vInstSeed
        );
        float canopyLift = smoothstep(0.12, ${canopyLiftMaxY.toFixed(2)}, abs(vFoliageHeight));
        diffuseColor.rgb *= instTint * mix(vec3(${baseDarken.toFixed(3)}, ${(baseDarken * 0.98).toFixed(3)}, ${(baseDarken * 1.04).toFixed(3)}), vec3(1.08, 1.04, 0.97), canopyLift);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        if (uRimStrength > 0.001) {
          vec3 fN = normalize(vFolWorldNormal);
          vec3 fV = normalize(cameraPosition - vFolWorldPos);
          float fres = pow(1.0 - clamp(dot(fN, fV), 0.0, 1.0), 2.35);
          float sunAlign = clamp(dot(fN, normalize(uFolSunDir)) * 0.6 + 0.4, 0.0, 1.0);
          float moonAlign = clamp(dot(fN, normalize(vec3(0.45, 0.55, -0.70))) * 0.6 + 0.4, 0.0, 1.0);
          float crownMask = smoothstep(0.22, ${canopyLiftMaxY.toFixed(2)}, abs(vFoliageHeight));
          vec3 rimTint = uSunriseRimCol * sunAlign * 0.68 + uMoonRimCol * moonAlign * 0.46;
          totalEmissiveRadiance += rimTint * fres * crownMask * uRimStrength * 0.34;
        }`,
      );
  };
  mat.customProgramCacheKey = () =>
    `lumora-wind-foliage-v2-${cacheTag}-${anchorMode}-${rimStrength > 0 ? "twilight" : "day"}`;
  mat.needsUpdate = true;
  return mat;
}
