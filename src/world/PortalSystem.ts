import * as THREE from "three";
import type { LoadedEnvironmentAsset } from "../engine/AssetManager";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { InteractionPrompt, PortalPlacement } from "../types/game";

export class PortalSystem {
  readonly group = new THREE.Group();

  private readonly centerPos: THREE.Vector3;
  private readonly scale: number;
  private readonly vortexMesh: THREE.Mesh;
  private readonly vortexMat: THREE.ShaderMaterial;
  private readonly haloMesh: THREE.Mesh;
  private readonly haloMat: THREE.MeshBasicMaterial;
  private readonly pointLight: THREE.PointLight;
  private readonly sparklePoints: THREE.Points;
  private readonly sparkleGeo: THREE.BufferGeometry;
  private readonly sparkleMat: THREE.PointsMaterial;
  private readonly sparkleAngles: Float32Array;
  private readonly maxSparkles = 46;
  private elapsed = 0;
  private triggered = false;

  constructor(
    portalAsset: LoadedEnvironmentAsset,
    placement: PortalPlacement,
    physics: PhysicsWorld,
  ) {
    this.group.name = "ExitPortalSystem";
    this.scale = placement.scale ?? 1.25;
    const rotY = placement.rotationY ?? 0;
    this.centerPos = new THREE.Vector3(
      placement.position[0],
      placement.position[1] + 1.25 * this.scale,
      placement.position[2],
    );

    const root = new THREE.Group();
    root.position.set(...placement.position);
    root.rotation.y = rotY;
    root.scale.setScalar(this.scale);

    // Clone the loaded GLB scene so shared geometry/materials stay intact
    const archVisual = portalAsset.scene.clone(true);
    archVisual.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    root.add(archVisual);

    // Custom animated swirling Lumora light vortex inside the open portal arch
    const vortexGeo = new THREE.CircleGeometry(0.76, 32);
    this.vortexMat = new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.NormalBlending,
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
          float angle = atan(vUv.y, vUv.x);
          float swirl = sin(angle * 4.0 - uTime * 3.4 + r * 7.5) * 0.5 + 0.5;
          float rings = sin(r * 16.0 - uTime * 4.5) * 0.5 + 0.5;
          vec3 cyan = vec3(0.02, 0.66, 0.96);
          vec3 violet = vec3(0.26, 0.12, 0.88);
          vec3 gold = vec3(1.0, 0.78, 0.16);
          vec3 col = mix(violet, cyan, swirl * 0.65 + 0.35);
          col = mix(col, gold, smoothstep(0.46, 0.0, r) * (0.5 + rings * 0.5));
          float edgeGlow = smoothstep(1.0, 0.72, r);
          float core = 0.58 + 0.42 * rings;
          gl_FragColor = vec4(col * 1.38, edgeGlow * core * 0.96);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.vortexMesh = new THREE.Mesh(vortexGeo, this.vortexMat);
    this.vortexMesh.position.set(0, 1.24, 0.04);
    this.vortexMesh.scale.set(0.95, 1.22, 1);
    root.add(this.vortexMesh);

    const haloGeo = new THREE.RingGeometry(0.78, 0.92, 32);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: "#6fffe9",
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.haloMesh = new THREE.Mesh(haloGeo, this.haloMat);
    this.haloMesh.position.set(0, 1.24, 0.06);
    this.haloMesh.scale.set(0.95, 1.22, 1);
    root.add(this.haloMesh);

    // Orbiting magical sparkles around the portal
    const positions = new Float32Array(this.maxSparkles * 3);
    this.sparkleAngles = new Float32Array(this.maxSparkles);
    for (let i = 0; i < this.maxSparkles; i++) {
      this.sparkleAngles[i] = (i / this.maxSparkles) * Math.PI * 2;
    }
    this.sparkleGeo = new THREE.BufferGeometry();
    this.sparkleGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const sparkTex = this.createSparkleTexture();
    this.sparkleMat = new THREE.PointsMaterial({
      color: "#b8fbff",
      map: sparkTex,
      size: 0.28,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sparklePoints = new THREE.Points(this.sparkleGeo, this.sparkleMat);
    this.sparklePoints.frustumCulled = false;
    root.add(this.sparklePoints);

    this.pointLight = new THREE.PointLight("#58ecff", 3.5, 11, 1.8);
    this.pointLight.position.set(0, 1.4, 0.7);
    root.add(this.pointLight);

    this.group.add(root);

    // Physical colliders for the left & right stone pillars (leaving open arch walkthrough clear!)
    const pillarOffset = 0.92 * this.scale;
    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);
    physics.addStaticBox(
      [
        placement.position[0] - pillarOffset * cosR,
        placement.position[1] + 1.15 * this.scale,
        placement.position[2] + pillarOffset * sinR,
      ],
      [0.24 * this.scale, 1.15 * this.scale, 0.34 * this.scale],
      rotY,
    );
    physics.addStaticBox(
      [
        placement.position[0] + pillarOffset * cosR,
        placement.position[1] + 1.15 * this.scale,
        placement.position[2] - pillarOffset * sinR,
      ],
      [0.24 * this.scale, 1.15 * this.scale, 0.34 * this.scale],
      rotY,
    );
  }

  setSparkleCount(count: number): void {
    this.sparkleGeo.setDrawRange(0, Math.min(this.maxSparkles, count));
  }

  reset(): void {
    this.triggered = false;
  }

  getCenter(): THREE.Vector3 {
    return this.centerPos;
  }

  getSparkleCount(): number {
    return this.sparkleGeo.drawRange.count;
  }

  update(
    dt: number,
    playerFeetPos: THREE.Vector3,
    interactPressed: boolean,
    onEnterPortal: () => void,
    interactHint = "E",
  ): InteractionPrompt | null {
    this.elapsed += dt;
    this.vortexMat.uniforms.uTime.value = this.elapsed;
    this.haloMat.opacity = 0.42 + Math.sin(this.elapsed * 3.2) * 0.18;
    this.pointLight.intensity = 3.2 + Math.sin(this.elapsed * 3.8) * 0.7;

    const posAttr = this.sparkleGeo.getAttribute("position") as THREE.BufferAttribute;
    const count = this.sparkleGeo.drawRange.count;
    for (let i = 0; i < count; i++) {
      const a = this.sparkleAngles[i] + this.elapsed * (0.9 + (i % 3) * 0.35);
      const radius = 0.85 + Math.sin(this.elapsed * 2 + i) * 0.22;
      posAttr.setXYZ(
        i,
        Math.cos(a) * radius,
        1.25 + Math.sin(a) * radius * 1.18,
        Math.sin(a * 2 + this.elapsed) * 0.36,
      );
    }
    posAttr.needsUpdate = true;

    if (this.triggered) return null;

    const dx = playerFeetPos.x - this.centerPos.x;
    const dy = playerFeetPos.y + 0.6 - this.centerPos.y;
    const dz = playerFeetPos.z - this.centerPos.z;
    const distSq = dx * dx + dy * dy + dz * dz;

    if (distSq <= (1.28 * this.scale) ** 2 || (interactPressed && distSq <= (2.4 * this.scale) ** 2)) {
      this.triggered = true;
      onEnterPortal();
      return null;
    }

    if (distSq <= (2.7 * this.scale) ** 2) {
      return {
        label: "Enter Portal of Light",
        actionHint: interactHint,
        kind: "portal",
      };
    }
    return null;
  }

  dispose(): void {
    this.vortexMesh.geometry.dispose();
    this.vortexMat.dispose();
    this.haloMesh.geometry.dispose();
    this.haloMat.dispose();
    this.sparkleGeo.dispose();
    this.sparkleMat.map?.dispose();
    this.sparkleMat.dispose();
  }

  private createSparkleTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const grad = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
      grad.addColorStop(0, "rgba(255, 255, 255, 1)");
      grad.addColorStop(0.4, "rgba(155, 245, 255, 0.78)");
      grad.addColorStop(1, "rgba(95, 220, 255, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 32, 32);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
}
