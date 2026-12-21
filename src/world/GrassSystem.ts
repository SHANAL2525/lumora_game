import * as THREE from "three";
import type { QualityProfile } from "../engine/QualityManager";
import type { ExclusionZone } from "../types/game";

interface SurfaceTriangle {
  a: THREE.Vector3;
  b: THREE.Vector3;
  c: THREE.Vector3;
  area: number;
}

interface GrassChunk {
  mesh: THREE.InstancedMesh;
  totalCount: number;
  activeCount: number;
  center: THREE.Vector3;
  radius: number;
}

const DEFAULT_MAX_GRASS_INSTANCES = 8400;
const DEFAULT_MAX_FLOWER_INSTANCES = 480;

export interface GrassSystemOptions {
  maxGrass?: number;
  maxFlowers?: number;
  rootColor?: string;
  tipColor?: string;
  warmTipColor?: string;
  flowerPalette?: string[];
  flowerAmbient?: number;
  /** Optional 0..1 ecological clustering bias (e.g. richer along road shoulders & yards). */
  densityBias?: (x: number, z: number) => number;
}

/** Deterministic seeded PRNG so meadow grass & flower layouts are reproducible across loads. */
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
 * Spatially Chunked GPU-Instanced Procedural Grass & Wildflower Renderer.
 * - Samples valid flat/gently sloped grassy surfaces ONLY (never roads, cliffs, bridges, or water).
 * - Partitions grass into 2x4 spatial chunks and flowers into 1x3 spatial zones with tight
 *   world bounding spheres (`frustumCulled = true` + camera-distance culling) so offscreen &
 *   out-of-range tufts submit ZERO vertices to the GPU!
 * - Continuous world-space GPU wind shader, twilight color harmony, and High/Ultra player bend.
 */
export class GrassSystem {
  readonly group = new THREE.Group();

  private readonly grassGeo: THREE.BufferGeometry;
  private readonly grassMaterial: THREE.ShaderMaterial;
  private readonly flowerGeo: THREE.BufferGeometry;
  private readonly flowerMaterial: THREE.ShaderMaterial;

  private readonly grassChunks: GrassChunk[] = [];
  private readonly flowerChunks: GrassChunk[] = [];

  private activeGrassCount = 0;
  private activeFlowerCount = 0;
  private currentFadeEnd = 52;
  private cullAccum = 1.0;

  constructor(
    grassSurfaces: THREE.Object3D[],
    exclusions: ExclusionZone[],
    sunDirection: [number, number, number],
    options?: GrassSystemOptions,
  ) {
    this.group.name = "GrassSystem";

    const maxGrass = options?.maxGrass ?? DEFAULT_MAX_GRASS_INSTANCES;
    const maxFlowers = options?.maxFlowers ?? DEFAULT_MAX_FLOWER_INSTANCES;
    const densityBias = options?.densityBias;

    const triangles = this.extractGrassTriangles(grassSurfaces);
    const rng = mulberry32(20261214);
    const sunDir = new THREE.Vector3(...sunDirection).normalize();

    // 1. Crossed 3-blade stylized grass tuft geometry (lightweight: 9 triangles per tuft)
    this.grassGeo = this.createGrassTuftGeometry();
    this.grassMaterial = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: sunDir.clone() },
        uRootCol: { value: new THREE.Color(options?.rootColor ?? "#1f5a22") },
        uTipCol: { value: new THREE.Color(options?.tipColor ?? "#7acc36") },
        uWarmTipCol: { value: new THREE.Color(options?.warmTipColor ?? "#a8c760") },
        uPlayerPos: { value: new THREE.Vector3(0, -100, 0) },
        uPlayerBend: { value: 0.0 },
        uFadeStart: { value: 26.0 },
        uFadeEnd: { value: 52.0 },
        uFogColor: { value: new THREE.Color("#bcecff") },
        uFogNear: { value: 46.0 },
        uFogFar: { value: 145.0 },
      },
      vertexShader: `
        attribute vec3 instanceTint;
        uniform float uTime;
        uniform vec3 uPlayerPos;
        uniform float uPlayerBend;
        uniform float uFadeStart;
        uniform float uFadeEnd;

        varying float vHeight;
        varying vec3 vTint;
        varying float vFogDepth;
        varying float vDistFade;
        varying vec3 vWorldNormal;

        void main() {
          vHeight = uv.y;
          vTint = instanceTint;

          vec4 instOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vec3 worldOrigin = (modelMatrix * instOrigin).xyz;

          // Distance-based smooth shrink & culling without CPU loops
          float camDist = distance(cameraPosition, worldOrigin);
          float distScale = 1.0 - smoothstep(uFadeStart, uFadeEnd, camDist);
          vDistFade = distScale;

          vec3 localPos = position;
          localPos.y *= max(0.001, distScale);
          localPos.xz *= mix(0.65, 1.0, distScale);

          // Layered world-space procedural wind wave
          float bendMask = vHeight * vHeight;
          float wavePhase = worldOrigin.x * 0.48 + worldOrigin.z * 0.36;
          float mainWind = sin(uTime * 2.15 + wavePhase) * 0.13 + sin(uTime * 3.7 + wavePhase * 1.9) * 0.045;
          float crossWind = cos(uTime * 1.85 + worldOrigin.z * 0.52) * 0.065;

          vec4 wp = modelMatrix * instanceMatrix * vec4(localPos, 1.0);
          wp.x += mainWind * bendMask;
          wp.z += crossWind * bendMask;
          wp.y -= abs(mainWind) * 0.16 * bendMask;

          // Optional subtle player ankle bending on High/Ultra quality
          if (uPlayerBend > 0.5) {
            vec3 toBlade = wp.xyz - uPlayerPos;
            float dy = abs(toBlade.y);
            float distXZ = length(toBlade.xz);
            if (distXZ < 0.95 && dy < 0.9) {
              float push = (1.0 - distXZ / 0.95) * bendMask;
              vec2 pushDir = distXZ > 0.001 ? normalize(toBlade.xz) : vec2(1.0, 0.0);
              wp.xz += pushDir * push * 0.36;
              wp.y -= push * 0.14;
            }
          }

          vec4 mvPosition = viewMatrix * wp;
          vFogDepth = -mvPosition.z;
          vWorldNormal = normalize(vec3(mainWind * 1.4, 1.0, crossWind * 1.4));
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uRootCol;
        uniform vec3 uTipCol;
        uniform vec3 uWarmTipCol;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;

        varying float vHeight;
        varying vec3 vTint;
        varying float vFogDepth;
        varying float vDistFade;
        varying vec3 vWorldNormal;

        void main() {
          if (vDistFade < 0.03) discard;

          vec3 rootCol = uRootCol * vTint;
          vec3 tipCol = mix(uTipCol, uWarmTipCol, smoothstep(0.58, 1.0, vHeight) * 0.38) * vTint;
          vec3 col = mix(rootCol, tipCol, smoothstep(0.06, 0.96, vHeight));

          float ndotl = dot(normalize(vWorldNormal), normalize(uSunDir)) * 0.5 + 0.5;
          float lighting = mix(0.60, 1.06, ndotl) * mix(0.48, 1.06, smoothstep(0.0, 0.85, vHeight));
          col *= lighting;

          float fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
          col = mix(col, uFogColor, fogFactor * 0.88);

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    // 2. Stylized wildflower blossom clusters
    this.flowerGeo = this.createFlowerGeometry();
    this.flowerMaterial = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uFadeStart: { value: 24.0 },
        uFadeEnd: { value: 46.0 },
        uFlowerAmbient: { value: options?.flowerAmbient ?? 0.92 },
        uFogColor: { value: new THREE.Color("#bcecff") },
        uFogNear: { value: 46.0 },
        uFogFar: { value: 145.0 },
      },
      vertexShader: `
        attribute vec3 instancePetalColor;
        uniform float uTime;
        uniform float uFadeStart;
        uniform float uFadeEnd;

        varying vec3 vPetalColor;
        varying float vIsPetal;
        varying float vFogDepth;
        varying float vDistFade;

        void main() {
          vPetalColor = instancePetalColor;
          vIsPetal = uv.x;

          vec4 instOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vec3 worldOrigin = (modelMatrix * instOrigin).xyz;
          float camDist = distance(cameraPosition, worldOrigin);
          float distScale = 1.0 - smoothstep(uFadeStart, uFadeEnd, camDist);
          vDistFade = distScale;

          vec3 localPos = position * max(0.001, distScale);
          float sway = smoothstep(0.02, 0.25, position.y);
          float phase = worldOrigin.x * 0.55 + worldOrigin.z * 0.45;

          vec4 wp = modelMatrix * instanceMatrix * vec4(localPos, 1.0);
          wp.x += sin(uTime * 2.3 + phase) * 0.075 * sway;
          wp.z += cos(uTime * 2.0 + phase * 1.3) * 0.055 * sway;

          vec4 mvPos = viewMatrix * wp;
          vFogDepth = -mvPos.z;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uFlowerAmbient;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;

        varying vec3 vPetalColor;
        varying float vIsPetal;
        varying float vFogDepth;
        varying float vDistFade;

        void main() {
          if (vDistFade < 0.04) discard;
          vec3 stemCol = vec3(0.03, 0.14, 0.05);
          vec3 col = mix(stemCol, vPetalColor * uFlowerAmbient, vIsPetal);
          float fogFactor = smoothstep(uFogNear, uFogFar, vFogDepth);
          col = mix(col, uFogColor, fogFactor * 0.88);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    interface PlacedGrass {
      mat: THREE.Matrix4;
      pos: THREE.Vector3;
      tint: [number, number, number];
    }
    interface PlacedFlower {
      mat: THREE.Matrix4;
      pos: THREE.Vector3;
      col: [number, number, number];
    }

    const grassItems: PlacedGrass[] = [];
    const flowerItems: PlacedFlower[] = [];

    const totalArea = triangles.reduce((sum, t) => sum + t.area, 0);
    if (triangles.length > 0 && totalArea > 0) {
      const cdf = new Float32Array(triangles.length);
      let running = 0;
      for (let i = 0; i < triangles.length; i++) {
        running += triangles[i].area / totalArea;
        cdf[i] = running;
      }

      const samplePoint = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const scale = new THREE.Vector3();
      const mat = new THREE.Matrix4();

      const pickTriangle = (): SurfaceTriangle => {
        const u = rng();
        let lo = 0;
        let hi = cdf.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (cdf[mid] < u) lo = mid + 1;
          else hi = mid;
        }
        return triangles[lo];
      };

      const sampleTriPoint = (tri: SurfaceTriangle, out: THREE.Vector3) => {
        let r1 = rng();
        let r2 = rng();
        if (r1 + r2 > 1) {
          r1 = 1 - r1;
          r2 = 1 - r2;
        }
        const b0 = 0.08 + (1 - r1 - r2) * 0.84;
        const b1 = 0.08 + r1 * 0.84;
        const b2 = 1 - b0 - b1;
        out.set(
          tri.a.x * b0 + tri.b.x * b1 + tri.c.x * b2,
          tri.a.y * b0 + tri.b.y * b1 + tri.c.y * b2,
          tri.a.z * b0 + tri.b.z * b1 + tri.c.z * b2,
        );
      };

      // Populate grass instances with ecological road-edge & meadow clustering
      let attempts = 0;
      const maxAttempts = maxGrass * 6;
      while (grassItems.length < maxGrass && attempts < maxAttempts) {
        attempts += 1;
        const tri = pickTriangle();
        sampleTriPoint(tri, samplePoint);
        if (this.isExcluded(samplePoint.x, samplePoint.z, exclusions)) continue;

        const clump =
          Math.sin(samplePoint.x * 0.85 + 1.2) * Math.cos(samplePoint.z * 0.8 - 0.7) * 0.5 + 0.5;
        const regionBias = densityBias ? densityBias(samplePoint.x, samplePoint.z) : 1.0;
        if (rng() > (0.34 + clump * 0.66) * regionBias) continue;

        const yaw = rng() * Math.PI * 2;
        const hScale = 0.62 + rng() * 0.84 + clump * 0.24;
        const wScale = 0.88 + rng() * 0.62;
        quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
        scale.set(wScale, hScale, wScale);
        samplePoint.y -= 0.015;
        mat.compose(samplePoint, quat, scale);

        const warmth = rng();
        grassItems.push({
          mat: mat.clone(),
          pos: samplePoint.clone(),
          tint: [0.86 + warmth * 0.26, 0.9 + rng() * 0.18, 0.82 + (1 - warmth) * 0.22],
        });
      }

      // Populate natural clustered wildflower patches along road edges & meadows
      const paletteHex = options?.flowerPalette ?? [
        "#ffdc36",
        "#3bc8ff",
        "#ff6699",
        "#b87dff",
        "#fff2cc",
      ];
      const palette = paletteHex.map((h) => new THREE.Color(h));
      let fAttempts = 0;
      const maxFAttempts = maxFlowers * 7;
      while (flowerItems.length < maxFlowers && fAttempts < maxFAttempts) {
        fAttempts += 1;
        const tri = pickTriangle();
        sampleTriPoint(tri, samplePoint);
        if (this.isExcluded(samplePoint.x, samplePoint.z, exclusions)) continue;
        const regionBias = densityBias ? densityBias(samplePoint.x, samplePoint.z) : 1.0;
        if (rng() > regionBias) continue;

        const col = palette[Math.floor(rng() * palette.length)];
        const clusterSize = Math.min(3, maxFlowers - flowerItems.length);
        for (let c = 0; c < clusterSize; c++) {
          const ang = rng() * Math.PI * 2;
          const r = c === 0 ? 0 : 0.16 + rng() * 0.34;
          const fx = samplePoint.x + Math.cos(ang) * r;
          const fz = samplePoint.z + Math.sin(ang) * r;
          if (c > 0 && this.isExcluded(fx, fz, exclusions)) continue;

          const yaw = rng() * Math.PI * 2;
          const s = 0.72 + rng() * 0.56;
          quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
          scale.set(s, s, s);
          const pos = new THREE.Vector3(fx, samplePoint.y - 0.01, fz);
          mat.compose(pos, quat, scale);
          flowerItems.push({ mat: mat.clone(), pos, col: [col.r, col.g, col.b] });
        }
      }
    }

    // Build spatially chunked Grass meshes (2 X columns x 4 Z bands) with exact bounding spheres!
    this.buildSpatialChunks(grassItems, 2, 4, (items) => {
      const geo = this.grassGeo.clone();
      const tints = new Float32Array(items.length * 3);
      for (let i = 0; i < items.length; i++) {
        tints[i * 3] = items[i].tint[0];
        tints[i * 3 + 1] = items[i].tint[1];
        tints[i * 3 + 2] = items[i].tint[2];
      }
      geo.setAttribute("instanceTint", new THREE.InstancedBufferAttribute(tints, 3));
      const mesh = new THREE.InstancedMesh(geo, this.grassMaterial, items.length);
      for (let i = 0; i < items.length; i++) mesh.setMatrixAt(i, items[i].mat);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return mesh;
    }, this.grassChunks);

    // Build spatially chunked Flower meshes (1 X column x 3 Z bands) with exact bounding spheres!
    this.buildSpatialChunks(flowerItems, 1, 3, (items) => {
      const geo = this.flowerGeo.clone();
      const cols = new Float32Array(items.length * 3);
      for (let i = 0; i < items.length; i++) {
        cols[i * 3] = items[i].col[0];
        cols[i * 3 + 1] = items[i].col[1];
        cols[i * 3 + 2] = items[i].col[2];
      }
      geo.setAttribute("instancePetalColor", new THREE.InstancedBufferAttribute(cols, 3));
      const mesh = new THREE.InstancedMesh(geo, this.flowerMaterial, items.length);
      for (let i = 0; i < items.length; i++) mesh.setMatrixAt(i, items[i].mat);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return mesh;
    }, this.flowerChunks);
  }

  private buildSpatialChunks<T extends { pos: THREE.Vector3 }>(
    items: T[],
    colsX: number,
    rowsZ: number,
    makeMesh: (bucket: T[]) => THREE.InstancedMesh,
    outChunks: GrassChunk[],
  ): void {
    if (items.length === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < items.length; i++) {
      const p = items[i].pos;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const buckets: T[][] = Array.from({ length: colsX * rowsZ }, () => []);

    for (let i = 0; i < items.length; i++) {
      const p = items[i].pos;
      const cx = Math.min(colsX - 1, Math.floor(((p.x - minX) / spanX) * colsX));
      const cz = Math.min(rowsZ - 1, Math.floor(((p.z - minZ) / spanZ) * rowsZ));
      buckets[cz * colsX + cx].push(items[i]);
    }

    const box = new THREE.Box3();
    for (const bucket of buckets) {
      if (bucket.length === 0) continue;
      box.makeEmpty();
      for (let i = 0; i < bucket.length; i++) box.expandByPoint(bucket[i].pos);
      box.min.y -= 0.2;
      box.max.y += 0.85;
      const sphere = new THREE.Sphere();
      box.getBoundingSphere(sphere);

      const mesh = makeMesh(bucket);
      mesh.boundingSphere = sphere.clone();
      mesh.boundingBox = box.clone();
      mesh.frustumCulled = true;
      this.group.add(mesh);
      outChunks.push({
        mesh,
        totalCount: bucket.length,
        activeCount: bucket.length,
        center: sphere.center.clone(),
        radius: sphere.radius,
      });
    }
  }

  private extractGrassTriangles(surfaces: THREE.Object3D[]): SurfaceTriangle[] {
    const out: SurfaceTriangle[] = [];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    const normal = new THREE.Vector3();

    for (const root of surfaces) {
      root.updateMatrixWorld(true);
      root.traverse((obj) => {
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        const pos = mesh.geometry.getAttribute("position");
        if (!pos) return;
        const idx = mesh.geometry.getIndex();
        const triCount = idx ? idx.count / 3 : pos.count / 3;

        for (let t = 0; t < triCount; t++) {
          const i0 = idx ? idx.getX(t * 3) : t * 3;
          const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
          const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

          a.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
          b.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
          c.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);

          ab.subVectors(b, a);
          ac.subVectors(c, a);
          normal.crossVectors(ab, ac);
          const doubleArea = normal.length();
          if (doubleArea < 1e-4) continue;
          normal.divideScalar(doubleArea);

          if (normal.y < 0.84) continue;

          out.push({
            a: a.clone(),
            b: b.clone(),
            c: c.clone(),
            area: doubleArea * 0.5,
          });
        }
      });
    }
    return out;
  }

  private isExcluded(x: number, z: number, exclusions: ExclusionZone[]): boolean {
    for (let i = 0; i < exclusions.length; i++) {
      const ex = exclusions[i];
      if (ex.radius !== undefined) {
        const dx = x - ex.x;
        const dz = z - ex.z;
        if (dx * dx + dz * dz <= ex.radius * ex.radius) return true;
      } else if (ex.halfX !== undefined && ex.halfZ !== undefined) {
        if (Math.abs(x - ex.x) <= ex.halfX && Math.abs(z - ex.z) <= ex.halfZ) return true;
      }
    }
    return false;
  }

  /** Creates a lush 3-blade crossed stylized grass tuft geometry (9 triangles total). */
  private createGrassTuftGeometry(): THREE.BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];

    const blades: [number, number, number, number, number][] = [
      [0.0, 0.0, 0.0, 0.075, 0.34],
      [2.05, 0.04, -0.025, 0.068, 0.29],
      [4.15, -0.035, 0.03, 0.065, 0.26],
    ];

    for (const [ang, ox, oz, w, h] of blades) {
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const hw = w * 0.5;
      const lean = 0.045;

      const p0 = [ox - ca * hw, 0, oz - sa * hw];
      const p1 = [ox + ca * hw, 0, oz + sa * hw];
      const m0 = [ox - ca * hw * 0.55 + sa * lean * 0.4, h * 0.55, oz - sa * hw * 0.55 - ca * lean * 0.4];
      const m1 = [ox + ca * hw * 0.55 + sa * lean * 0.4, h * 0.55, oz + sa * hw * 0.55 - ca * lean * 0.4];
      const tip = [ox + sa * lean, h, oz - ca * lean];

      positions.push(...p0, ...p1, ...m1);
      uvs.push(0, 0, 1, 0, 1, 0.55);
      positions.push(...p0, ...m1, ...m0);
      uvs.push(0, 0, 1, 0.55, 0, 0.55);
      positions.push(...m0, ...m1, ...tip);
      uvs.push(0, 0.55, 1, 0.55, 0.5, 1.0);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    return geo;
  }

  /** Creates a cute stylized 2-blossom wildflower cluster (stem + crossed petals). */
  private createFlowerGeometry(): THREE.BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];

    const stems: [number, number, number][] = [
      [0, 0, 0.25],
      [0.06, 0.04, 0.19],
    ];

    for (const [ox, oz, h] of stems) {
      const sw = 0.016;
      positions.push(
        ox - sw, 0, oz, ox + sw, 0, oz, ox, h, oz,
        ox, 0, oz - sw, ox, 0, oz + sw, ox, h, oz,
      );
      uvs.push(0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1);

      const petalLen = 0.068;
      const petalW = 0.036;
      for (let p = 0; p < 4; p++) {
        const a = (p / 4) * Math.PI * 2 + 0.3;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const px = -sa * petalW;
        const pz = ca * petalW;
        const tipX = ox + ca * petalLen;
        const tipZ = oz + sa * petalLen;
        const tipY = h + 0.022;
        positions.push(
          ox, h, oz,
          ox + ca * petalLen * 0.45 + px, h + 0.015, oz + sa * petalLen * 0.45 + pz,
          tipX, tipY, tipZ,
          ox, h, oz,
          tipX, tipY, tipZ,
          ox + ca * petalLen * 0.45 - px, h + 0.015, oz + sa * petalLen * 0.45 - pz,
        );
        uvs.push(1, 0, 1, 0.5, 1, 1, 1, 0, 1, 1, 1, 0.5);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    return geo;
  }

  applyQuality(profile: QualityProfile, fogColor: string, fogNear: number, fogFar: number): void {
    let totalG = 0;
    for (const ch of this.grassChunks) {
      ch.activeCount = Math.min(ch.totalCount, Math.floor(ch.totalCount * profile.grassDensity));
      ch.mesh.count = ch.activeCount;
      ch.mesh.visible = ch.activeCount > 0;
      totalG += ch.activeCount;
    }
    let totalF = 0;
    for (const ch of this.flowerChunks) {
      ch.activeCount = Math.min(ch.totalCount, Math.floor(ch.totalCount * profile.flowerDensity));
      ch.mesh.count = ch.activeCount;
      ch.mesh.visible = ch.activeCount > 0;
      totalF += ch.activeCount;
    }
    this.activeGrassCount = totalG;
    this.activeFlowerCount = totalF;
    this.currentFadeEnd = profile.grassFadeEnd;
    this.cullAccum = 1.0;

    this.grassMaterial.uniforms.uPlayerBend.value =
      profile.grassPlayerBend && !profile.reducedMotion ? 1.0 : 0.0;
    this.grassMaterial.uniforms.uFadeStart.value = profile.grassFadeStart;
    this.grassMaterial.uniforms.uFadeEnd.value = profile.grassFadeEnd;
    this.grassMaterial.uniforms.uFogColor.value.set(fogColor);
    this.grassMaterial.uniforms.uFogNear.value = profile.fogEnabled ? fogNear * profile.fogScale : 9999;
    this.grassMaterial.uniforms.uFogFar.value = profile.fogEnabled ? fogFar * profile.fogScale : 10000;

    this.flowerMaterial.uniforms.uFadeStart.value = profile.grassFadeStart * 0.9;
    this.flowerMaterial.uniforms.uFadeEnd.value = profile.grassFadeEnd * 0.88;
    this.flowerMaterial.uniforms.uFogColor.value.set(fogColor);
    this.flowerMaterial.uniforms.uFogNear.value = profile.fogEnabled ? fogNear * profile.fogScale : 9999;
    this.flowerMaterial.uniforms.uFogFar.value = profile.fogEnabled ? fogFar * profile.fogScale : 10000;
  }

  /** Tunes grass root/tip palette for misty twilight Willowbrook vs bright Skyway. */
  setPalette(rootHex: string, tipHex: string, warmTipHex?: string): void {
    this.grassMaterial.uniforms.uRootCol.value.set(rootHex);
    this.grassMaterial.uniforms.uTipCol.value.set(tipHex);
    if (warmTipHex) {
      this.grassMaterial.uniforms.uWarmTipCol.value.set(warmTipHex);
    }
  }

  getActiveCounts(): { grass: number; flowers: number } {
    return { grass: this.activeGrassCount, flowers: this.activeFlowerCount };
  }

  update(
    dt: number,
    playerFeetPos: THREE.Vector3,
    reducedMotion = false,
    cameraPos?: THREE.Vector3,
  ): void {
    const timeStep = reducedMotion ? dt * 0.15 : dt;
    this.grassMaterial.uniforms.uTime.value += timeStep;
    this.flowerMaterial.uniforms.uTime.value += timeStep;
    this.grassMaterial.uniforms.uPlayerPos.value.set(
      playerFeetPos.x,
      playerFeetPos.y + 0.25,
      playerFeetPos.z,
    );

    // Distance-cull out-of-range spatial chunks (zero GPU vertex submission beyond grassFadeEnd!)
    const refPos = cameraPos ?? playerFeetPos;
    this.cullAccum += dt;
    if (this.cullAccum >= 0.12) {
      this.cullAccum = 0;
      const gPad = this.currentFadeEnd + 3.0;
      for (let i = 0; i < this.grassChunks.length; i++) {
        const ch = this.grassChunks[i];
        if (ch.activeCount <= 0) {
          ch.mesh.visible = false;
          continue;
        }
        const maxD = ch.radius + gPad;
        ch.mesh.visible = ch.center.distanceToSquared(refPos) <= maxD * maxD;
      }
      const fPad = this.currentFadeEnd * 0.88 + 3.0;
      for (let i = 0; i < this.flowerChunks.length; i++) {
        const ch = this.flowerChunks[i];
        if (ch.activeCount <= 0) {
          ch.mesh.visible = false;
          continue;
        }
        const maxD = ch.radius + fPad;
        ch.mesh.visible = ch.center.distanceToSquared(refPos) <= maxD * maxD;
      }
    }
  }

  dispose(): void {
    for (const ch of this.grassChunks) ch.mesh.geometry.dispose();
    for (const ch of this.flowerChunks) ch.mesh.geometry.dispose();
    this.grassChunks.length = 0;
    this.flowerChunks.length = 0;
    this.grassGeo.dispose();
    this.grassMaterial.dispose();
    this.flowerGeo.dispose();
    this.flowerMaterial.dispose();
  }
}
