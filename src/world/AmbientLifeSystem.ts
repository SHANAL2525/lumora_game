import * as THREE from "three";
import type { QualityProfile } from "../engine/QualityManager";
import type { PropInstancePlacement } from "../types/game";

interface ButterflySlot {
  homeX: number;
  homeY: number;
  homeZ: number;
  radiusX: number;
  radiusZ: number;
  speed: number;
  phase: number;
  scale: number;
}

interface LeafSlot {
  originX: number;
  originY: number;
  originZ: number;
  y: number;
  fallSpeed: number;
  swayRadius: number;
  phase: number;
  scale: number;
}

interface BirdSlot {
  centerX: number;
  centerY: number;
  centerZ: number;
  radius: number;
  speed: number;
  phase: number;
  scale: number;
}

const MAX_BUTTERFLIES = 22;
const MAX_FIREFLIES = 64;
const MAX_POLLEN = 72;
const MAX_LEAVES = 54;
const MAX_BIRDS = 9;

/**
 * Pooled, GPU-instanced ambient fantasy ecosystem (0 physics bodies, 5 lightweight draw calls total):
 * - Animated-wing colorful butterflies cruising meadows
 * - HDR-emissive glowing fireflies (soft selective bloom on Medium/High)
 * - Drifting golden sunlit pollen motes
 * - Gently spiraling falling amber leaves beneath tree canopies
 * - Distant soaring V-winged sky birds
 */
export class AmbientLifeSystem {
  readonly group = new THREE.Group();

  private readonly butterflyMesh: THREE.InstancedMesh;
  private readonly butterflyMat: THREE.ShaderMaterial;
  private readonly butterflies: ButterflySlot[] = [];

  private readonly fireflyPoints: THREE.Points;
  private readonly fireflyGeo: THREE.BufferGeometry;
  private readonly fireflyMat: THREE.ShaderMaterial;
  private readonly fireflyBase: Float32Array;

  private readonly pollenPoints: THREE.Points;
  private readonly pollenGeo: THREE.BufferGeometry;
  private readonly pollenMat: THREE.PointsMaterial;
  private readonly pollenBase: Float32Array;
  private readonly sparkTex: THREE.CanvasTexture;

  private readonly leafMesh: THREE.InstancedMesh;
  private readonly leafMat: THREE.MeshBasicMaterial;
  private readonly leaves: LeafSlot[] = [];

  private readonly birdMesh: THREE.InstancedMesh;
  private readonly birdMat: THREE.ShaderMaterial;
  private readonly birds: BirdSlot[] = [];

  private activeButterflies = 0;
  private activeFireflies = 0;
  private activePollen = 0;
  private activeLeaves = 0;
  private activeBirds = 0;
  private elapsed = 0;

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();

  constructor(playableTrees: PropInstancePlacement[]) {
    this.group.name = "AmbientLifeSystem";
    this.sparkTex = this.createSoftOrbTexture();

    // 1. Animated-wing instanced butterflies
    const bGeo = this.createButterflyGeometry();
    const bColors = new Float32Array(MAX_BUTTERFLIES * 3);
    const bPhases = new Float32Array(MAX_BUTTERFLIES);
    const wingPalette = ["#ffd22e", "#2de0ff", "#ff68a8", "#b97bff", "#ff9e36"].map(
      (hex) => new THREE.Color(hex),
    );
    const meadowAnchors: [number, number, number][] = [
      [-1.8, 1.1, 0.6],
      [1.9, 1.0, -0.8],
      [-2.1, 1.0, -11.5],
      [2.0, 1.1, -13.2],
      [0.6, 2.7, -21.8],
      [-1.4, 3.8, -41.6],
      [5.8, 4.1, -41.7],
      [-2.4, 4.1, -53.2],
      [2.5, 4.0, -54.0],
      [0.0, 4.3, -55.0],
    ];
    for (let i = 0; i < MAX_BUTTERFLIES; i++) {
      const anchor = meadowAnchors[i % meadowAnchors.length];
      this.butterflies.push({
        homeX: anchor[0] + Math.sin(i * 4.3) * 1.1,
        homeY: anchor[1] + (i % 3) * 0.28,
        homeZ: anchor[2] + Math.cos(i * 3.1) * 1.1,
        radiusX: 1.1 + (i % 4) * 0.35,
        radiusZ: 0.95 + (i % 3) * 0.42,
        speed: 0.62 + (i % 5) * 0.11,
        phase: i * 1.37,
        scale: 0.75 + (i % 3) * 0.18,
      });
      const col = wingPalette[i % wingPalette.length];
      bColors[i * 3] = col.r;
      bColors[i * 3 + 1] = col.g;
      bColors[i * 3 + 2] = col.b;
      bPhases[i] = i * 2.13;
    }
    bGeo.setAttribute("instanceColorAttr", new THREE.InstancedBufferAttribute(bColors, 3));
    bGeo.setAttribute("instancePhase", new THREE.InstancedBufferAttribute(bPhases, 1));

    this.butterflyMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        attribute vec3 instanceColorAttr;
        attribute float instancePhase;
        uniform float uTime;
        varying vec3 vColor;
        varying float vEdge;
        void main() {
          vColor = instanceColorAttr;
          vEdge = abs(position.x) / 0.14;
          vec3 p = position;
          // GPU wing flap around body spine (X=0)
          float flap = sin(uTime * 13.5 + instancePhase) * 0.92;
          float side = sign(p.x);
          float r = abs(p.x);
          p.x = side * cos(flap) * r;
          p.y += sin(flap) * r;
          vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vEdge;
        void main() {
          vec3 col = mix(vec3(0.85, 0.82, 0.72), vColor, smoothstep(0.1, 0.85, vEdge));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.butterflyMesh = new THREE.InstancedMesh(bGeo, this.butterflyMat, MAX_BUTTERFLIES);
    this.butterflyMesh.frustumCulled = false;
    this.group.add(this.butterflyMesh);

    // 2. HDR Glowing Fireflies (soft selective bloom triggers on Medium/High!)
    this.fireflyBase = new Float32Array(MAX_FIREFLIES * 3);
    const ffPos = new Float32Array(MAX_FIREFLIES * 3);
    const ffPhase = new Float32Array(MAX_FIREFLIES);
    for (let i = 0; i < MAX_FIREFLIES; i++) {
      const anchor = meadowAnchors[i % meadowAnchors.length];
      const fx = anchor[0] + Math.sin(i * 9.7) * 3.4;
      const fy = anchor[1] + 0.3 + ((i * 1.73) % 2.4);
      const fz = anchor[2] + Math.cos(i * 7.3) * 3.4;
      this.fireflyBase[i * 3] = fx;
      this.fireflyBase[i * 3 + 1] = fy;
      this.fireflyBase[i * 3 + 2] = fz;
      ffPos[i * 3] = fx;
      ffPos[i * 3 + 1] = fy;
      ffPos[i * 3 + 2] = fz;
      ffPhase[i] = i * 1.91;
    }
    this.fireflyGeo = new THREE.BufferGeometry();
    this.fireflyGeo.setAttribute("position", new THREE.BufferAttribute(ffPos, 3));
    this.fireflyGeo.setAttribute("aPhase", new THREE.BufferAttribute(ffPhase, 1));
    this.fireflyMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uGlowBoost: { value: 1.55 },
        uPixelRatio: { value: 1.0 },
      },
      vertexShader: `
        attribute float aPhase;
        uniform float uTime;
        uniform float uPixelRatio;
        varying float vPulse;
        void main() {
          vPulse = 0.55 + 0.45 * sin(uTime * 2.8 + aPhase);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          gl_PointSize = clamp((19.0 + 7.0 * vPulse) * uPixelRatio / max(1.0, -mvPos.z * 0.22), 4.0, 26.0);
        }
      `,
      fragmentShader: `
        uniform float uGlowBoost;
        varying float vPulse;
        void main() {
          vec2 uv = gl_PointCoord * 2.0 - 1.0;
          float d = length(uv);
          if (d > 1.0) discard;
          float core = exp(-d * d * 4.5);
          vec3 col = mix(vec3(0.58, 1.0, 0.78), vec3(1.0, 0.95, 0.55), vPulse) * uGlowBoost;
          gl_FragColor = vec4(col, core * (0.45 + 0.55 * vPulse));
        }
      `,
    });
    this.fireflyPoints = new THREE.Points(this.fireflyGeo, this.fireflyMat);
    this.fireflyPoints.frustumCulled = false;
    this.group.add(this.fireflyPoints);

    // 3. Subtle floating golden sunlit pollen
    this.pollenBase = new Float32Array(MAX_POLLEN * 3);
    const polPos = new Float32Array(MAX_POLLEN * 3);
    for (let i = 0; i < MAX_POLLEN; i++) {
      const px = Math.sin(i * 19.31) * 12;
      const py = 0.6 + ((i * 7.13) % 7.5);
      const pz = 4 - ((i * 11.71) % 64);
      this.pollenBase[i * 3] = px;
      this.pollenBase[i * 3 + 1] = py;
      this.pollenBase[i * 3 + 2] = pz;
      polPos[i * 3] = px;
      polPos[i * 3 + 1] = py;
      polPos[i * 3 + 2] = pz;
    }
    this.pollenGeo = new THREE.BufferGeometry();
    this.pollenGeo.setAttribute("position", new THREE.BufferAttribute(polPos, 3));
    this.pollenMat = new THREE.PointsMaterial({
      color: "#fff4b8",
      map: this.sparkTex,
      size: 0.24,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.pollenPoints = new THREE.Points(this.pollenGeo, this.pollenMat);
    this.pollenPoints.frustumCulled = false;
    this.group.add(this.pollenPoints);

    // 4. Falling amber leaves gently drifting beneath playable tree canopies
    const leafGeo = this.createLeafGeometry();
    this.leafMat = new THREE.MeshBasicMaterial({
      color: "#ffbd42",
      side: THREE.DoubleSide,
    });
    const nearTrees = playableTrees.filter((t) => Math.abs(t.position[0]) < 12);
    const leafAnchors = nearTrees.length > 0 ? nearTrees : [{ position: [0, 0, 0] as [number, number, number], scale: 1 }];
    for (let i = 0; i < MAX_LEAVES; i++) {
      const tree = leafAnchors[i % leafAnchors.length];
      const s = tree.scale ?? 1;
      const ox = tree.position[0] + Math.sin(i * 5.7) * 1.35 * s;
      const oy = tree.position[1] + 2.75 * s;
      const oz = tree.position[2] + Math.cos(i * 4.9) * 1.35 * s;
      this.leaves.push({
        originX: ox,
        originY: oy,
        originZ: oz,
        y: oy - ((i * 0.43) % 3.2),
        fallSpeed: 0.36 + (i % 4) * 0.08,
        swayRadius: 0.35 + (i % 3) * 0.16,
        phase: i * 1.7,
        scale: 0.65 + (i % 3) * 0.22,
      });
    }
    this.leafMesh = new THREE.InstancedMesh(leafGeo, this.leafMat, MAX_LEAVES);
    this.leafMesh.frustumCulled = false;
    this.group.add(this.leafMesh);

    // 5. Distant soaring sky birds (gentle atmospheric life overhead)
    const birdGeo = this.createBirdGeometry();
    const birdPhases = new Float32Array(MAX_BIRDS);
    for (let i = 0; i < MAX_BIRDS; i++) {
      birdPhases[i] = i * 1.65;
      this.birds.push({
        centerX: (i % 2 === 0 ? -10 : 12) + Math.sin(i * 2.1) * 12,
        centerY: 14.5 + (i % 4) * 2.6,
        centerZ: -28 - (i % 5) * 10,
        radius: 16 + (i % 3) * 6,
        speed: 0.22 + (i % 4) * 0.045,
        phase: i * 1.2,
        scale: 0.85 + (i % 3) * 0.2,
      });
    }
    birdGeo.setAttribute("instancePhase", new THREE.InstancedBufferAttribute(birdPhases, 1));
    this.birdMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        attribute float instancePhase;
        uniform float uTime;
        void main() {
          vec3 p = position;
          float flap = sin(uTime * 4.6 + instancePhase) * 0.42;
          p.y += abs(p.x) * flap;
          vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        void main() {
          gl_FragColor = vec4(0.88, 0.92, 0.96, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.birdMesh = new THREE.InstancedMesh(birdGeo, this.birdMat, MAX_BIRDS);
    this.birdMesh.frustumCulled = false;
    this.group.add(this.birdMesh);
  }

  private createSoftOrbTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const grad = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
      grad.addColorStop(0, "rgba(255, 255, 255, 1)");
      grad.addColorStop(0.45, "rgba(255, 240, 160, 0.72)");
      grad.addColorStop(1, "rgba(255, 210, 90, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 32, 32);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createButterflyGeometry(): THREE.BufferGeometry {
    // Stylized double-wing silhouette (4 triangles, flapping around X = 0 spine)
    const positions = new Float32Array([
      // Right forewing + hindwing
      0, 0, 0.04, 0.14, 0.02, 0.09, 0.11, 0, -0.02,
      0, 0, -0.01, 0.10, 0, -0.02, 0.07, -0.01, -0.09,
      // Left forewing + hindwing
      0, 0, 0.04, -0.11, 0, -0.02, -0.14, 0.02, 0.09,
      0, 0, -0.01, -0.07, -0.01, -0.09, -0.10, 0, -0.02,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return geo;
  }

  private createLeafGeometry(): THREE.BufferGeometry {
    const positions = new Float32Array([
      0, 0, 0.08, 0.045, 0.01, 0, 0, 0, -0.08,
      0, 0, 0.08, 0, 0, -0.08, -0.045, 0.01, 0,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return geo;
  }

  private createBirdGeometry(): THREE.BufferGeometry {
    // Graceful V-wing sky glider (4 triangles)
    const positions = new Float32Array([
      0, 0, 0.25, 0.55, 0.06, -0.08, 0, -0.02, -0.22,
      0, 0, 0.25, 0, -0.02, -0.22, -0.55, 0.06, -0.08,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return geo;
  }

  applyQuality(profile: QualityProfile, pixelRatio: number): void {
    this.activeButterflies = Math.min(MAX_BUTTERFLIES, profile.butterflies);
    this.activeFireflies = Math.min(MAX_FIREFLIES, profile.fireflies);
    this.activePollen = Math.min(MAX_POLLEN, profile.pollenCount);
    this.activeLeaves = Math.min(MAX_LEAVES, profile.fallingLeaves);
    this.activeBirds = Math.min(MAX_BIRDS, profile.birds);

    this.butterflyMesh.count = this.activeButterflies;
    this.butterflyMesh.visible = this.activeButterflies > 0;

    this.fireflyGeo.setDrawRange(0, this.activeFireflies);
    this.fireflyPoints.visible = this.activeFireflies > 0;
    this.fireflyMat.uniforms.uPixelRatio.value = pixelRatio;
    this.fireflyMat.uniforms.uGlowBoost.value = profile.bloomEnabled ? 1.65 : 1.1;

    this.pollenGeo.setDrawRange(0, this.activePollen);
    this.pollenPoints.visible = this.activePollen > 0;

    this.leafMesh.count = this.activeLeaves;
    this.leafMesh.visible = this.activeLeaves > 0;

    this.birdMesh.count = this.activeBirds;
    this.birdMesh.visible = this.activeBirds > 0;
  }

  getActiveParticleCount(): number {
    return (
      this.activeButterflies +
      this.activeFireflies +
      this.activePollen +
      this.activeLeaves +
      this.activeBirds
    );
  }

  update(dt: number): void {
    this.elapsed += dt;
    this.butterflyMat.uniforms.uTime.value = this.elapsed;
    this.fireflyMat.uniforms.uTime.value = this.elapsed;
    this.birdMat.uniforms.uTime.value = this.elapsed;

    // 1. Update butterflies on natural figure-8 meadow flight paths
    if (this.activeButterflies > 0) {
      for (let i = 0; i < this.activeButterflies; i++) {
        const b = this.butterflies[i];
        const t = this.elapsed * b.speed + b.phase;
        const x = b.homeX + Math.sin(t) * b.radiusX;
        const z = b.homeZ + Math.sin(t * 2.0) * 0.5 * b.radiusZ;
        const y = b.homeY + Math.sin(t * 2.6 + 0.7) * 0.28;
        const vx = Math.cos(t) * b.radiusX * b.speed;
        const vz = Math.cos(t * 2.0) * b.radiusZ * b.speed;
        const yaw = Math.atan2(vx, vz);

        this.tmpPos.set(x, y, z);
        this.tmpEuler.set(Math.sin(t * 3.1) * 0.14, yaw, 0);
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpScale.setScalar(b.scale);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.butterflyMesh.setMatrixAt(i, this.tmpMat);
      }
      this.butterflyMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Update glowing fireflies
    if (this.activeFireflies > 0) {
      const posAttr = this.fireflyGeo.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < this.activeFireflies; i++) {
        const bx = this.fireflyBase[i * 3];
        const by = this.fireflyBase[i * 3 + 1];
        const bz = this.fireflyBase[i * 3 + 2];
        posAttr.setXYZ(
          i,
          bx + Math.sin(this.elapsed * 0.95 + i * 1.4) * 0.65,
          by + Math.sin(this.elapsed * 1.25 + i * 0.9) * 0.45,
          bz + Math.cos(this.elapsed * 0.8 + i * 1.1) * 0.65,
        );
      }
      posAttr.needsUpdate = true;
    }

    // 3. Update sunlit floating pollen
    if (this.activePollen > 0) {
      const posAttr = this.pollenGeo.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < this.activePollen; i++) {
        const bx = this.pollenBase[i * 3];
        const by = this.pollenBase[i * 3 + 1];
        const bz = this.pollenBase[i * 3 + 2];
        posAttr.setXYZ(
          i,
          bx + Math.sin(this.elapsed * 0.45 + i * 1.3) * 0.55,
          by + Math.sin(this.elapsed * 0.72 + i * 0.7) * 0.35,
          bz + Math.cos(this.elapsed * 0.42 + i * 1.1) * 0.55,
        );
      }
      posAttr.needsUpdate = true;
    }

    // 4. Update falling amber leaves
    if (this.activeLeaves > 0) {
      for (let i = 0; i < this.activeLeaves; i++) {
        const lf = this.leaves[i];
        lf.y -= lf.fallSpeed * dt;
        if (lf.y < lf.originY - 3.3) {
          lf.y = lf.originY;
        }
        const fallT = (lf.originY - lf.y) * 1.8 + lf.phase;
        const x = lf.originX + Math.sin(fallT) * lf.swayRadius;
        const z = lf.originZ + Math.cos(fallT * 0.82) * lf.swayRadius;
        this.tmpPos.set(x, lf.y, z);
        this.tmpEuler.set(fallT * 1.4, fallT * 1.1, Math.sin(fallT) * 0.9);
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpScale.setScalar(lf.scale);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.leafMesh.setMatrixAt(i, this.tmpMat);
      }
      this.leafMesh.instanceMatrix.needsUpdate = true;
    }

    // 5. Update distant soaring sky birds
    if (this.activeBirds > 0) {
      for (let i = 0; i < this.activeBirds; i++) {
        const bd = this.birds[i];
        const ang = this.elapsed * bd.speed + bd.phase;
        const x = bd.centerX + Math.cos(ang) * bd.radius;
        const z = bd.centerZ + Math.sin(ang) * bd.radius;
        const y = bd.centerY + Math.sin(ang * 2.0) * 1.1;
        const vx = -Math.sin(ang) * bd.radius;
        const vz = Math.cos(ang) * bd.radius;
        const yaw = Math.atan2(vx, vz);

        this.tmpPos.set(x, y, z);
        this.tmpEuler.set(0, yaw, -0.18);
        this.tmpQuat.setFromEuler(this.tmpEuler);
        this.tmpScale.setScalar(bd.scale);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.birdMesh.setMatrixAt(i, this.tmpMat);
      }
      this.birdMesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.butterflyMesh.geometry.dispose();
    this.butterflyMat.dispose();
    this.fireflyGeo.dispose();
    this.fireflyMat.dispose();
    this.pollenGeo.dispose();
    this.pollenMat.dispose();
    this.sparkTex.dispose();
    this.leafMesh.geometry.dispose();
    this.leafMat.dispose();
    this.birdMesh.geometry.dispose();
    this.birdMat.dispose();
  }
}
