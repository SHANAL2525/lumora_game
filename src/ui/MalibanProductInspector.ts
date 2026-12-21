import * as THREE from "three";
import { MALIBAN_PRODUCTS } from "../config/malibanCatalog";
import type { AssetManager } from "../engine/AssetManager";
import type { MalibanProductId } from "../types/game";

/**
 * Lightweight, lazy-initialized 360-degree Three.js GLB Product Inspector
 * for the Maliban Collection Book.
 *
 * - Renders the ACTUAL full-detail textured Maliban GLB from `AssetManager` (preserving all
 *   embedded packaging textures, PBR materials & logos)
 * - Supports mouse drag rotation, touch drag rotation, scroll zoom, pinch zoom & toolbar controls
 * - Consumes ZERO GPU/CPU while closed (renders only while open)
 */
export class MalibanProductInspector {
  private readonly canvas: HTMLCanvasElement;
  private readonly assets: AssetManager;
  private readonly onLoadingState?: (loading: boolean, error?: string) => void;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private turntable: THREE.Group | null = null;
  private activeModel: THREE.Object3D | null = null;

  private rafId: number | null = null;
  private active = false;
  private loadSeq = 0;

  // Smooth orbital inspection angles & zoom
  private yaw = 0.35;
  private pitch = 0.22;
  private targetYaw = 0.35;
  private targetPitch = 0.22;
  private zoom = 1.0;
  private targetZoom = 1.0;
  private baseDistance = 0.72;
  private autoRotate = true;
  private lastTime = 0;

  // Multi-touch / mouse drag state
  private readonly activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  constructor(
    canvas: HTMLCanvasElement,
    assets: AssetManager,
    onLoadingState?: (loading: boolean, error?: string) => void,
  ) {
    this.canvas = canvas;
    this.assets = assets;
    this.onLoadingState = onLoadingState;
    this.bindInput();
  }

  private ensureRenderer(): void {
    if (this.renderer && this.scene && this.camera && this.turntable) return;

    const renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1.4, 0.02, 20);

    // Balanced warm-studio + cool twilight rim lighting so packaging artwork & logos pop crisply
    const hemi = new THREE.HemisphereLight("#eef6ff", "#253447", 1.35);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight("#fff5e2", 1.85);
    keyLight.position.set(2.4, 3.2, 2.8);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight("#c6e6ff", 0.95);
    fillLight.position.set(-2.6, 1.4, 1.8);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight("#ffd98a", 0.85);
    rimLight.position.set(0.2, 2.1, -3.0);
    scene.add(rimLight);

    // Subtle circular museum turntable pedestal underneath the product
    const pedGeo = new THREE.CylinderGeometry(0.18, 0.21, 0.016, 40);
    const pedMat = new THREE.MeshStandardMaterial({
      color: "#1b2e3d",
      roughness: 0.42,
      metalness: 0.35,
    });
    const pedRingGeo = new THREE.RingGeometry(0.175, 0.19, 40);
    pedRingGeo.rotateX(-Math.PI / 2);
    const pedRingMat = new THREE.MeshBasicMaterial({
      color: "#e9c478",
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    });
    const turntable = new THREE.Group();
    const pedestal = new THREE.Mesh(pedGeo, pedMat);
    pedestal.position.y = -0.01;
    const pedRing = new THREE.Mesh(pedRingGeo, pedRingMat);
    pedRing.position.y = -0.001;
    turntable.add(pedestal, pedRing);
    scene.add(turntable);

    this.ownedGeometries.push(pedGeo, pedRingGeo);
    this.ownedMaterials.push(pedMat, pedRingMat);

    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.turntable = turntable;
  }

  async openProduct(productId: MalibanProductId, reducedMotion = false): Promise<void> {
    this.ensureRenderer();
    this.active = true;
    this.autoRotate = !reducedMotion;
    const seq = ++this.loadSeq;

    // Clear previous model cleanly without disposing shared cached AssetManager geometries/textures
    if (this.activeModel && this.turntable) {
      this.turntable.remove(this.activeModel);
      this.activeModel = null;
    }

    // Default comfortable viewing angle (elevated pitch for Classique Tin so circular lid reads immediately)
    this.targetYaw = productId === "classique_tin" ? 0.2 : 0.32;
    this.targetPitch = productId === "classique_tin" ? 0.68 : 0.2;
    this.yaw = this.targetYaw;
    this.pitch = this.targetPitch;
    this.zoom = 1.0;
    this.targetZoom = 1.0;

    this.resizeToContainer();
    this.onLoadingState?.(true);

    try {
      const source = await this.assets.ensureMalibanProduct(productId, "high");
      if (!this.active || seq !== this.loadSeq || !this.turntable) return;

      const clone = source.clone(true);
      clone.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).frustumCulled = false;
        }
      });

      // Normalize bounding center horizontally and rest base flush on y = 0 turntable surface
      const box = new THREE.Box3().setFromObject(clone);
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);

      const wrapper = new THREE.Group();
      clone.position.set(-center.x, -box.min.y, -center.z);
      wrapper.add(clone);

      // Center vertically around origin for natural 360-degree orbital rotation
      const halfH = size.y * 0.5;
      wrapper.position.y = -halfH;
      this.turntable.children[0].position.y = -halfH - 0.01;
      this.turntable.children[1].position.y = -halfH - 0.001;

      const sphereRadius = Math.max(0.06, Math.hypot(size.x, size.y, size.z) * 0.5);
      const fovRad = THREE.MathUtils.degToRad(this.camera!.fov * 0.5);
      this.baseDistance = (sphereRadius / Math.sin(fovRad)) * 1.18;

      this.turntable.add(wrapper);
      this.activeModel = wrapper;
      this.onLoadingState?.(false);

      this.startLoop();
    } catch (err) {
      if (seq !== this.loadSeq) return;
      const msg =
        err instanceof Error
          ? err.message
          : `Could not load 3D model for ${MALIBAN_PRODUCTS[productId].displayName}.`;
      this.onLoadingState?.(false, msg);
    }
  }

  setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
  }

  isAutoRotating(): boolean {
    return this.autoRotate;
  }

  zoomBy(delta: number): void {
    this.targetZoom = THREE.MathUtils.clamp(this.targetZoom + delta, 0.58, 1.9);
  }

  resetView(productId: MalibanProductId): void {
    this.targetYaw = productId === "classique_tin" ? 0.2 : 0.32;
    this.targetPitch = productId === "classique_tin" ? 0.68 : 0.2;
    this.targetZoom = 1.0;
  }

  close(): void {
    this.active = false;
    this.loadSeq += 1;
    this.activePointers.clear();
    this.lastPinchDist = 0;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  resizeToContainer(): void {
    if (!this.renderer || !this.camera) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(240, Math.round(rect.width || this.canvas.clientWidth || 460));
    const h = Math.max(200, Math.round(rect.height || this.canvas.clientHeight || 300));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    const tick = (now: number) => {
      if (!this.active) {
        this.rafId = null;
        return;
      }
      this.rafId = window.requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;

      if (this.autoRotate && this.activePointers.size === 0) {
        this.targetYaw += dt * 0.42;
      }

      const damp = 1 - Math.exp(-10 * dt);
      this.yaw += (this.targetYaw - this.yaw) * damp;
      this.pitch += (this.targetPitch - this.pitch) * damp;
      this.zoom += (this.targetZoom - this.zoom) * damp;

      if (this.camera && this.renderer && this.scene) {
        const dist = this.baseDistance / this.zoom;
        const cosP = Math.cos(this.pitch);
        this.camera.position.set(
          Math.sin(this.yaw) * cosP * dist,
          Math.sin(this.pitch) * dist,
          Math.cos(this.yaw) * cosP * dist,
        );
        this.camera.lookAt(0, 0, 0);
        this.renderer.render(this.scene, this.camera);
      }
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private bindInput(): void {
    this.canvas.addEventListener("pointerdown", this.onPointerDown);
    this.canvas.addEventListener("pointermove", this.onPointerMove);
    this.canvas.addEventListener("pointerup", this.onPointerUp);
    this.canvas.addEventListener("pointercancel", this.onPointerUp);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (!this.active) return;
    e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (!this.active) return;
    const prev = this.activePointers.get(e.pointerId);
    if (!prev) return;
    e.preventDefault();

    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    prev.x = e.clientX;
    prev.y = e.clientY;

    if (this.activePointers.size === 1) {
      this.autoRotate = false;
      this.targetYaw -= dx * 0.011;
      this.targetPitch = THREE.MathUtils.clamp(this.targetPitch + dy * 0.009, -1.15, 1.32);
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (this.lastPinchDist > 1) {
        const delta = (dist - this.lastPinchDist) * 0.0045;
        this.targetZoom = THREE.MathUtils.clamp(this.targetZoom + delta, 0.58, 1.9);
      }
      this.lastPinchDist = dist;
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) {
      this.lastPinchDist = 0;
    }
  };

  private readonly onWheel = (e: WheelEvent): void => {
    if (!this.active) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.14 : -0.14;
    this.targetZoom = THREE.MathUtils.clamp(this.targetZoom + delta, 0.58, 1.9);
  };

  dispose(): void {
    this.close();
    this.canvas.removeEventListener("pointerdown", this.onPointerDown);
    this.canvas.removeEventListener("pointermove", this.onPointerMove);
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
    this.canvas.removeEventListener("pointercancel", this.onPointerUp);
    this.canvas.removeEventListener("wheel", this.onWheel);
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
    this.renderer?.dispose();
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.turntable = null;
    this.activeModel = null;
  }
}
