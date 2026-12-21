import * as THREE from "three";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { InputSnapshot } from "../types/game";

const MIN_PITCH_LAND = -0.26;
const MAX_PITCH_LAND = 1.04;
const MIN_PITCH_SWIM = -0.96; // Allows looking comfortably upward (~55 deg) for mouse-directed ascent & skylight reveal!
const MAX_PITCH_SWIM = 1.08;
const MIN_DISTANCE = 2.6;
const MAX_DISTANCE = 9.0;
const DEFAULT_DISTANCE = 5.6;
const TUNNEL_IDEAL_DISTANCE = 3.95;

export interface CameraControlSettings {
  sensitivityX: number;
  sensitivityY: number;
  touchSensitivity: number;
  invertY: boolean;
}

export interface CameraEnvironmentContext {
  inSwimMode?: boolean;
  inTunnel?: boolean;
}

export class CameraController {
  readonly camera: THREE.PerspectiveCamera;
  private yaw = 0;
  private pitch = 0.24;
  private targetYaw = 0;
  private targetPitch = 0.24;
  private targetDistance = DEFAULT_DISTANCE;
  private currentDistance = DEFAULT_DISTANCE;
  private smoothTargetDistance = DEFAULT_DISTANCE;

  private sensitivityX = 1.0;
  private sensitivityY = 0.85;
  private touchSensitivity = 1.0;
  private invertY = false;

  private readonly smoothFocus = new THREE.Vector3();
  private readonly desiredDir = new THREE.Vector3();
  private readonly desiredPos = new THREE.Vector3();
  private initialized = false;

  // Lightweight cinematic focus glide (Sanctuary Awakening & Lumi Emergence; zero jump on release!)
  private cinematicActive = false;
  private readonly cinematicCamPos = new THREE.Vector3();
  private readonly cinematicLookAt = new THREE.Vector3();
  private readonly cinematicCurLook = new THREE.Vector3();

  // Dev Free-Fly Camera state (toggled via 'P' key for LOD & environment inspection)
  private freeCamActive = false;
  private readonly freePos = new THREE.Vector3();
  private freeYaw = 0;
  private freePitch = 0;
  private freeSpeed = 12.0;
  private readonly freeForward = new THREE.Vector3();
  private readonly freeRight = new THREE.Vector3();
  private readonly freeEuler = new THREE.Euler(0, 0, 0, "YXZ");
  private readonly freeLookDir = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(56, aspect, 0.15, 280);
  }

  setSettings(settings: CameraControlSettings): void {
    this.sensitivityX = settings.sensitivityX;
    this.sensitivityY = settings.sensitivityY;
    this.touchSensitivity = settings.touchSensitivity;
    this.invertY = settings.invertY;
  }

  getYaw(): number {
    return this.yaw;
  }

  getPitch(): number {
    return this.freeCamActive ? this.freePitch : this.pitch;
  }

  getCurrentDistance(): number {
    return this.currentDistance;
  }

  /** Test helper to set exact third-person yaw & pitch cleanly without fighting damping. */
  setAnglesImmediate(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.targetYaw = yaw;
    this.pitch = THREE.MathUtils.clamp(pitch, MIN_PITCH_SWIM, MAX_PITCH_SWIM);
    this.targetPitch = this.pitch;
  }

  isFreeCamActive(): boolean {
    return this.freeCamActive;
  }

  getFreeCamSpeed(): number {
    return this.freeSpeed;
  }

  setFreeCam(enabled: boolean): boolean {
    if (enabled === this.freeCamActive) return this.freeCamActive;
    this.freeCamActive = enabled;
    if (enabled) {
      // Seed seamlessly from exact current camera position & orientation (zero jump!)
      this.freePos.copy(this.camera.position);
      this.camera.getWorldDirection(this.freeLookDir);
      this.freeYaw = Math.atan2(-this.freeLookDir.x, -this.freeLookDir.z);
      this.freePitch = Math.asin(THREE.MathUtils.clamp(this.freeLookDir.y, -0.98, 0.98));
    }
    return this.freeCamActive;
  }

  toggleFreeCam(): boolean {
    return this.setFreeCam(!this.freeCamActive);
  }

  /** Dev helper to jump free camera to a deterministic inspection pose (used for stage visual review). */
  setFreeCamPose(x: number, y: number, z: number, yaw: number, pitch: number): void {
    this.freeCamActive = true;
    this.freePos.set(x, y, z);
    this.freeYaw = yaw;
    this.freePitch = THREE.MathUtils.clamp(pitch, -1.48, 1.48);
    this.freeEuler.set(this.freePitch, this.freeYaw, 0, "YXZ");
    this.camera.position.copy(this.freePos);
    this.camera.quaternion.setFromEuler(this.freeEuler);
  }

  /**
   * 6-DOF Developer Free-Fly Camera for inspecting LOD0/LOD1 switches, tree billboards,
   * grass distance fades, shadow frustums, and valley framing.
   */
  updateFreeCam(dt: number, input: InputSnapshot): void {
    if (input.lookDeltaX !== 0 || input.lookDeltaY !== 0) {
      const baseScaleX =
        input.lookSource === "pointerLock"
          ? 0.0024 * this.sensitivityX
          : 0.0044 * this.sensitivityX;
      const baseScaleY =
        input.lookSource === "pointerLock"
          ? 0.0024 * this.sensitivityY
          : 0.0044 * this.sensitivityY;
      const ySign = this.invertY ? 1 : -1;
      this.freeYaw -= input.lookDeltaX * baseScaleX;
      this.freePitch = THREE.MathUtils.clamp(
        this.freePitch + input.lookDeltaY * baseScaleY * ySign,
        -1.48,
        1.48,
      );
    }

    if (input.zoomDelta !== 0) {
      // Scroll up = faster fly speed, scroll down = slower precision inspection speed
      this.freeSpeed = THREE.MathUtils.clamp(this.freeSpeed - input.zoomDelta * 4.0, 3.0, 48.0);
    }

    this.freeEuler.set(this.freePitch, this.freeYaw, 0, "YXZ");
    this.camera.quaternion.setFromEuler(this.freeEuler);

    // Compute full 3D forward & horizontal right vectors from free camera orientation
    this.freeForward.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    this.freeRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();

    const speed = this.freeSpeed * (input.run ? 2.6 : 1.0);
    const step = speed * dt;

    if (Math.abs(input.moveY) > 0.01) {
      this.freePos.addScaledVector(this.freeForward, input.moveY * step);
    }
    if (Math.abs(input.moveX) > 0.01) {
      this.freePos.addScaledVector(this.freeRight, input.moveX * step);
    }
    if (input.freeCamUp) {
      this.freePos.y += step;
    }
    if (input.freeCamDown) {
      this.freePos.y -= step;
    }

    this.camera.position.copy(this.freePos);
  }

  snapBehind(focus: THREE.Vector3, facingYaw: number): void {
    // Character faces (sin(facingYaw), 0, cos(facingYaw)); place camera behind it.
    this.yaw = facingYaw - Math.PI;
    this.targetYaw = this.yaw;
    this.pitch = 0.24;
    this.targetPitch = 0.24;
    this.currentDistance = this.targetDistance;
    this.smoothFocus.copy(focus);
    this.initialized = true;
    this.applyCameraTransform(focus, this.currentDistance);
  }

  resize(width: number, height: number): void {
    const aspect = width / Math.max(1, height);
    this.camera.aspect = aspect;
    // Slightly wider FOV on tall portrait phones so kids see islands and platforms clearly.
    this.camera.fov = aspect < 0.85 ? 64 : 56;
    this.camera.updateProjectionMatrix();
  }

  /** Smoothly guides camera to a focal shot (Sanctuary Awakening / Lumi Rescue), respecting reduced motion. */
  setCinematicFocus(camPos: THREE.Vector3, lookAt: THREE.Vector3, instant = false): void {
    if (!this.cinematicActive) {
      this.cinematicCurLook.copy(this.smoothFocus);
    }
    this.cinematicActive = true;
    this.cinematicCamPos.copy(camPos);
    this.cinematicLookAt.copy(lookAt);
    if (instant) {
      this.camera.position.copy(camPos);
      this.cinematicCurLook.copy(lookAt);
      this.camera.lookAt(lookAt);
    }
  }

  clearCinematicFocus(): void {
    if (!this.cinematicActive) return;
    this.cinematicActive = false;
  }

  isCinematicFocusActive(): boolean {
    return this.cinematicActive;
  }

  updateCinematicFocus(dt: number): void {
    if (!this.cinematicActive) return;
    const alpha = 1 - Math.exp(-3.4 * dt);
    this.camera.position.lerp(this.cinematicCamPos, alpha);
    this.cinematicCurLook.lerp(this.cinematicLookAt, alpha);
    this.camera.lookAt(this.cinematicCurLook);
  }

  update(
    dt: number,
    focus: THREE.Vector3,
    input: InputSnapshot,
    physics: PhysicsWorld,
    orbitShowcase = false,
    context?: CameraEnvironmentContext,
  ): void {
    if (!this.initialized) {
      this.smoothFocus.copy(focus);
      this.initialized = true;
    }

    const inSwim = Boolean(context?.inSwimMode);
    const inTunnel = Boolean(context?.inTunnel);
    const minPitch = inSwim ? MIN_PITCH_SWIM : MIN_PITCH_LAND;
    const maxPitch = inSwim ? MAX_PITCH_SWIM : MAX_PITCH_LAND;

    if (orbitShowcase) {
      this.targetYaw += dt * 0.22;
      this.targetPitch = 0.32;
    } else {
      if (input.lookDeltaX !== 0 || input.lookDeltaY !== 0) {
        let baseScaleX = 0.0044 * this.sensitivityX;
        let baseScaleY = 0.0044 * this.sensitivityY;

        if (input.lookSource === "pointerLock") {
          baseScaleX = 0.0024 * this.sensitivityX;
          baseScaleY = 0.0024 * this.sensitivityY;
        } else if (input.lookSource === "touch") {
          baseScaleX = 0.0052 * this.touchSensitivity;
          baseScaleY = 0.0044 * this.touchSensitivity;
        }

        this.targetYaw -= input.lookDeltaX * baseScaleX;
        const ySign = this.invertY ? -1 : 1;
        this.targetPitch = THREE.MathUtils.clamp(
          this.targetPitch + input.lookDeltaY * baseScaleY * ySign,
          minPitch,
          maxPitch,
        );
      } else {
        // Gently clamp pitch back into comfortable land bounds upon leaving water
        this.targetPitch = THREE.MathUtils.clamp(this.targetPitch, minPitch, maxPitch);
      }

      if (input.zoomDelta !== 0) {
        this.targetDistance = THREE.MathUtils.clamp(
          this.targetDistance + input.zoomDelta,
          MIN_DISTANCE,
          MAX_DISTANCE,
        );
      }
    }

    // Smooth angular damping eliminates mouse/touch micro-jitter while staying responsive
    const rotAlpha = 1 - Math.exp(-26 * dt);
    this.yaw += (this.targetYaw - this.yaw) * rotAlpha;
    this.pitch += (this.targetPitch - this.pitch) * rotAlpha;

    const followAlpha = 1 - Math.exp(-(inTunnel ? 15 : 13) * dt);
    this.smoothFocus.lerp(focus, followAlpha);

    // Direction from focus to camera
    const cosPitch = Math.cos(this.pitch);
    this.desiredDir.set(
      Math.sin(this.yaw) * cosPitch,
      Math.sin(this.pitch),
      Math.cos(this.yaw) * cosPitch,
    );

    // Naturally tuck camera closer in enclosed underwater cave tunnels so walls/ceilings never feel cramped
    const desiredBaseDist = inTunnel
      ? Math.min(this.targetDistance, TUNNEL_IDEAL_DISTANCE)
      : this.targetDistance;
    this.smoothTargetDistance +=
      (desiredBaseDist - this.smoothTargetDistance) * (1 - Math.exp(-4.8 * dt));

    const safeDist = physics.castCameraRay(
      this.smoothFocus,
      this.desiredDir,
      this.smoothTargetDistance,
      inTunnel ? 0.48 : 0.42,
    );
    const distRate = safeDist < this.currentDistance ? 18.0 : 5.5;
    this.currentDistance += (safeDist - this.currentDistance) * (1 - Math.exp(-distRate * dt));

    this.applyCameraTransform(this.smoothFocus, this.currentDistance);
  }

  private applyCameraTransform(focus: THREE.Vector3, dist: number): void {
    const cosPitch = Math.cos(this.pitch);
    this.desiredPos.set(
      focus.x + Math.sin(this.yaw) * cosPitch * dist,
      focus.y + Math.sin(this.pitch) * dist,
      focus.z + Math.cos(this.yaw) * cosPitch * dist,
    );
    this.camera.position.copy(this.desiredPos);
    this.camera.lookAt(focus.x, focus.y + 0.14, focus.z);
  }
}
