import * as THREE from "three";
import type { QualityProfile } from "../engine/QualityManager";
import type { WaterfallPlacement } from "../types/game";

interface MistPuff {
  originX: number;
  originY: number;
  originZ: number;
  age: number;
  maxAge: number;
  driftX: number;
  driftZ: number;
  baseScale: number;
}

/**
 * Stylized fantasy floating-island waterfalls, sparkling spring pools, and soft cascading mist.
 * Uses lightweight scrolling GLSL shaders and a single InstancedMesh for all mist puffs.
 */
export class WaterSystem {
  readonly group = new THREE.Group();

  private readonly waterfallMat: THREE.ShaderMaterial;
  private readonly poolMat: THREE.ShaderMaterial;
  private readonly waterfallGeos: THREE.BufferGeometry[] = [];
  private readonly poolGeos: THREE.BufferGeometry[] = [];

  private readonly mistMesh: THREE.InstancedMesh | null = null;
  private readonly mistMat: THREE.MeshBasicMaterial | null = null;
  private readonly mistPuffs: MistPuff[] = [];
  private activeMistCount = 0;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();

  constructor(waterfalls: WaterfallPlacement[]) {
    this.group.name = "WaterSystem";

    this.waterfallMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uRichMode: { value: 1.0 },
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
        uniform float uRichMode;
        varying vec2 vUv;

        void main() {
          // Scroll downwards along the waterfall cascade
          float flow = vUv.y * 3.8 + uTime * 2.25;
          float streakA = sin(vUv.x * 16.0 + sin(flow * 1.4) * 1.2) * 0.5 + 0.5;
          float streakB = sin(vUv.x * 28.0 - flow * 2.6) * 0.5 + 0.5;
          float foamBands = smoothstep(0.62, 0.92, streakA * 0.55 + streakB * 0.45);

          // Top crest foam + sparkling turquoise body + misty fade into clouds below
          float crestFoam = smoothstep(0.84, 0.99, vUv.y);
          float edgeFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
          float bottomFade = smoothstep(0.0, 0.36, vUv.y);

          vec3 deepAqua = vec3(0.025, 0.36, 0.76);
          vec3 brightCyan = vec3(0.11, 0.72, 0.88);
          vec3 foamWhite = vec3(0.86, 0.96, 1.0);

          vec3 col = mix(deepAqua, brightCyan, 0.35 + streakA * 0.45);
          float foamMask = clamp(foamBands * (0.45 + 0.35 * uRichMode) + crestFoam * 0.82, 0.0, 1.0);
          col = mix(col, foamWhite, foamMask);

          // Subtle shimmering specular glints on High
          float glint = smoothstep(0.94, 0.995, sin(vUv.y * 24.0 + uTime * 5.2 + vUv.x * 19.0)) * uRichMode;
          col += vec3(0.28, 0.38, 0.44) * glint;

          float alpha = edgeFade * bottomFade * mix(0.76, 0.94, foamMask);
          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.poolMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          float ripple = sin(r * 16.0 - uTime * 3.0) * 0.5 + 0.5;
          float edgeFoam = smoothstep(0.72, 0.98, r);
          vec3 water = mix(vec3(0.03, 0.42, 0.80), vec3(0.14, 0.76, 0.92), ripple * 0.45);
          water = mix(water, vec3(0.84, 0.96, 1.0), edgeFoam * 0.62);
          float alpha = smoothstep(1.0, 0.82, r) * 0.82;
          gl_FragColor = vec4(water, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    for (const wf of waterfalls) {
      const wfGroup = new THREE.Group();
      wfGroup.position.set(...wf.position);
      wfGroup.rotation.y = wf.rotationY ?? 0;

      // Gently arched waterfall sheet spilling outward (+Z local) and down (-Y)
      const ribbonGeo = new THREE.PlaneGeometry(wf.width, wf.height, 6, 12);
      const pos = ribbonGeo.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        // Normalized 0 at top lip, 1 at bottom cloud fade
        const t = 0.5 - y / wf.height;
        // Parabolic spill arc outward from cliff lip
        const forwardArc = Math.sin(Math.min(1, t * 2.2) * (Math.PI * 0.5)) * 0.72;
        pos.setY(i, -t * wf.height);
        pos.setZ(i, forwardArc);
      }
      ribbonGeo.computeVertexNormals();
      this.waterfallGeos.push(ribbonGeo);

      const ribbonMesh = new THREE.Mesh(ribbonGeo, this.waterfallMat);
      ribbonMesh.renderOrder = 2;
      wfGroup.add(ribbonMesh);

      if (wf.poolRadius && wf.poolRadius > 0) {
        const poolGeo = new THREE.CircleGeometry(wf.poolRadius, 20);
        poolGeo.rotateX(-Math.PI / 2);
        this.poolGeos.push(poolGeo);
        const poolMesh = new THREE.Mesh(poolGeo, this.poolMat);
        poolMesh.position.set(0, 0.025, -wf.poolRadius * 0.45);
        poolMesh.renderOrder = 1;
        wfGroup.add(poolMesh);
      }

      this.group.add(wfGroup);

      // Seed mist puffs cascading near the lip & lower drop
      const rot = wf.rotationY ?? 0;
      const outX = Math.sin(rot);
      const outZ = Math.cos(rot);
      for (let m = 0; m < 8; m++) {
        const dropFrac = m < 3 ? 0.08 : 0.45 + (m % 4) * 0.12;
        const spread = (m % 3 - 1) * wf.width * 0.34;
        this.mistPuffs.push({
          originX: wf.position[0] + outX * 0.65 + outZ * spread,
          originY: wf.position[1] - wf.height * dropFrac,
          originZ: wf.position[2] + outZ * 0.65 - outX * spread,
          age: (m / 8) * 2.2,
          maxAge: 1.8 + (m % 3) * 0.4,
          driftX: outX * 0.35 + (m % 2 === 0 ? 0.12 : -0.12),
          driftZ: outZ * 0.35,
          baseScale: 0.38 + (m % 3) * 0.16,
        });
      }
    }

    if (this.mistPuffs.length > 0) {
      const mistGeo = new THREE.IcosahedronGeometry(0.42, 1);
      this.mistMat = new THREE.MeshBasicMaterial({
        color: "#e6faff",
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      });
      this.mistMesh = new THREE.InstancedMesh(mistGeo, this.mistMat, this.mistPuffs.length);
      this.mistMesh.frustumCulled = false;
      this.mistMesh.renderOrder = 3;
      this.group.add(this.mistMesh);
    }
  }

  applyQuality(profile: QualityProfile): void {
    this.waterfallMat.uniforms.uRichMode.value =
      profile.waterQuality === "rich" ? 1.0 : profile.waterQuality === "stylized" ? 0.6 : 0.15;

    if (this.mistMesh) {
      const ratio =
        profile.waterQuality === "rich" ? 1.0 : profile.waterQuality === "stylized" ? 0.55 : 0.0;
      this.activeMistCount = Math.floor(this.mistPuffs.length * ratio);
      this.mistMesh.count = this.activeMistCount;
      this.mistMesh.visible = this.activeMistCount > 0;
    }
  }

  getActiveMistCount(): number {
    return this.activeMistCount;
  }

  update(dt: number): void {
    this.waterfallMat.uniforms.uTime.value += dt;
    this.poolMat.uniforms.uTime.value += dt;

    if (this.mistMesh && this.activeMistCount > 0) {
      for (let i = 0; i < this.activeMistCount; i++) {
        const p = this.mistPuffs[i];
        p.age += dt;
        if (p.age >= p.maxAge) p.age -= p.maxAge;
        const t = p.age / p.maxAge;
        const sizeEnv = Math.sin(t * Math.PI);
        const s = p.baseScale * (0.45 + 0.95 * sizeEnv);

        this.tmpPos.set(
          p.originX + p.driftX * t * 1.4,
          p.originY + t * 0.95,
          p.originZ + p.driftZ * t * 1.4,
        );
        this.tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t * 1.4 + i);
        this.tmpScale.setScalar(Math.max(0.01, s));
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.mistMesh.setMatrixAt(i, this.tmpMat);
      }
      this.mistMesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.waterfallMat.dispose();
    this.poolMat.dispose();
    for (const g of this.waterfallGeos) g.dispose();
    for (const g of this.poolGeos) g.dispose();
    if (this.mistMesh) {
      this.mistMesh.geometry.dispose();
      this.mistMat?.dispose();
    }
  }
}
