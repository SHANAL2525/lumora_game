import * as THREE from "three";
import { KIRO_EXPECTED_ANIMATIONS, KIRO_ROOT_MOTION_CLIPS } from "../config/assets";
import type { KiroClipName } from "../types/game";

interface ClipPlayOptions {
  loop?: THREE.AnimationActionLoopStyles;
  fadeDuration?: number;
  timeScale?: number;
  startTime?: number;
  forceRestart?: boolean;
}

/**
 * Calibrated locomotion parameters derived from Kiro.glb forward-kinematics foot stance
 * analysis (at 1.0x model scale: Walk = 0.605–0.701 m/s, Run = 1.805–1.991 m/s,
 * CrouchWalk = 0.473–0.540 m/s; all three share Left-Foot-Forward peak at phase ~0.20).
 */
export interface LocomotionCalibration {
  walkRefSpeed: number;
  runRefSpeed: number;
  crouchRefSpeed: number;
}

export class AnimationController {
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<KiroClipName, THREE.AnimationAction>();
  private readonly missingClips: string[] = [];
  private activeClip: KiroClipName = "Idle";
  private activeAction: THREE.AnimationAction | null = null;
  private hipsNode: THREE.Object3D | null = null;
  private readonly hipsRestLocal = new THREE.Vector3(0, 0, -0.43);

  // Locomotion blend-tree state (smooth phase-locked Idle <-> Walk <-> Run & CrouchIdle <-> CrouchWalk)
  private inLocomotionBlend = false;
  private locomotionMode: "standing" | "crouch" = "standing";
  private smoothedPlaybackRate = 1.0;
  private walkWeight = 0;
  private runWeight = 0;
  private idleWeight = 1;
  private crouchIdleWeight = 0;
  private crouchWalkWeight = 0;

  constructor(root: THREE.Object3D, sourceClips: THREE.AnimationClip[]) {
    this.mixer = new THREE.AnimationMixer(root);

    root.traverse((obj) => {
      if (obj.name === "mixamorig:Hips") {
        this.hipsNode = obj;
        this.hipsRestLocal.copy(obj.position);
      }
    });

    const byName = new Map<string, THREE.AnimationClip>();
    for (const clip of sourceClips) {
      byName.set(clip.name, clip);
    }

    for (const expectedName of KIRO_EXPECTED_ANIMATIONS) {
      const raw = byName.get(expectedName);
      if (!raw) {
        this.missingClips.push(expectedName);
        continue;
      }
      const processed = this.sanitizeRootMotion(raw, expectedName);
      const action = this.mixer.clipAction(processed);
      this.actions.set(expectedName, action);
    }

    const idle = this.actions.get("Idle");
    if (idle) {
      idle.reset().setEffectiveWeight(1).play();
      this.activeAction = idle;
      this.activeClip = "Idle";
    }
  }

  /**
   * Keeps physics authoritative by removing horizontal root-motion drift on Mixamo Hips
   * while preserving natural vertical bounce on Idle/Walk/Run and stripping baked arcs on Jump/Climb.
   */
  private sanitizeRootMotion(clip: THREE.AnimationClip, name: KiroClipName): THREE.AnimationClip {
    if (!KIRO_ROOT_MOTION_CLIPS.has(name)) {
      return clip;
    }

    const cloned = clip.clone();
    const lockAllAxes =
      name === "Jump" || name === "Climb" || name === "RopeClimb" || name === "FreehangClimb";
    const lockHorizontalOnly = !lockAllAxes;

    for (const track of cloned.tracks) {
      if (!track.name.includes("Hips") || !track.name.endsWith(".position")) continue;
      const values = track.values;
      if (values.length < 3) continue;
      const baseX = values[0];
      const baseY = values[1];
      const baseZ = values[2];
      // Armature has +90 deg X rotation: local X = left/right, local Y = forward/back, local -Z = up/down.
      for (let i = 0; i < values.length; i += 3) {
        values[i] = baseX;
        values[i + 1] = baseY;
        if (lockAllAxes) {
          values[i + 2] = baseZ;
        } else if (lockHorizontalOnly) {
          values[i + 2] = THREE.MathUtils.clamp(values[i + 2], baseZ - 0.35, baseZ + 0.35);
        }
      }
    }
    return cloned;
  }

  getValidatedClipCount(): number {
    return this.actions.size;
  }

  getMissingClips(): readonly string[] {
    return this.missingClips;
  }

  getActiveClip(): KiroClipName {
    return this.activeClip;
  }

  getPlaybackRate(): number {
    return this.smoothedPlaybackRate;
  }

  /**
   * Drives a continuous phase-locked locomotion blend space calibrated directly against
   * achieved post-collision horizontal speed so Kiro's feet match ground travel without sliding.
   */
  updateLocomotionBlend(
    dt: number,
    achievedSpeed: number,
    crouched: boolean,
    cal: LocomotionCalibration,
  ): void {
    const idleAct = this.actions.get("Idle");
    const walkAct = this.actions.get("Walk");
    const runAct = this.actions.get("Run");
    const cIdleAct = this.actions.get("CrouchIdle");
    const cWalkAct = this.actions.get("CrouchWalk");
    if (!idleAct || !walkAct || !runAct || !cIdleAct || !cWalkAct) return;

    const targetMode: "standing" | "crouch" = crouched ? "crouch" : "standing";

    // Enter locomotion blend cleanly from any one-shot/airborne action
    if (!this.inLocomotionBlend) {
      const prevAct = this.activeAction;
      if (prevAct && prevAct !== idleAct && prevAct !== walkAct && prevAct !== runAct && prevAct !== cIdleAct && prevAct !== cWalkAct) {
        prevAct.fadeOut(0.14);
      }

      for (const act of [idleAct, walkAct, runAct, cIdleAct, cWalkAct]) {
        act.enabled = true;
        act.setLoop(THREE.LoopRepeat, Infinity);
        act.clampWhenFinished = false;
        if (!act.isRunning()) {
          act.reset().play();
        }
      }

      // Snap initial weights smoothly based on current state
      if (targetMode === "standing") {
        this.idleWeight = achievedSpeed < 0.25 ? 1 : 0.2;
        this.walkWeight = achievedSpeed >= 0.25 && achievedSpeed < 2.6 ? 0.8 : 0;
        this.runWeight = achievedSpeed >= 2.6 ? 0.8 : 0;
        this.crouchIdleWeight = 0;
        this.crouchWalkWeight = 0;
      } else {
        this.idleWeight = 0;
        this.walkWeight = 0;
        this.runWeight = 0;
        this.crouchIdleWeight = achievedSpeed < 0.2 ? 1 : 0.2;
        this.crouchWalkWeight = achievedSpeed >= 0.2 ? 0.8 : 0;
      }
      this.inLocomotionBlend = true;
      this.locomotionMode = targetMode;
    }

    const blendRate = 1 - Math.exp(-11.5 * dt);
    let targetIdle = 0;
    let targetWalk = 0;
    let targetRun = 0;
    let targetCrouchIdle = 0;
    let targetCrouchWalk = 0;
    let targetRate = 1.0;

    if (targetMode === "crouch") {
      if (achievedSpeed < 0.14) {
        targetCrouchIdle = 1;
        targetRate = 1.0;
      } else {
        const moveBlend = THREE.MathUtils.clamp((achievedSpeed - 0.12) / 0.35, 0, 1);
        targetCrouchIdle = 1 - moveBlend;
        targetCrouchWalk = moveBlend;
        targetRate = THREE.MathUtils.clamp(achievedSpeed / cal.crouchRefSpeed, 0.45, 2.25);
      }
    } else {
      if (achievedSpeed < 0.16) {
        targetIdle = 1;
        targetRate = 1.0;
      } else if (achievedSpeed < 1.55) {
        // Pure Idle -> Walk ramp (exact 1:1 foot contact)
        const walkAlpha = THREE.MathUtils.clamp((achievedSpeed - 0.14) / 0.42, 0, 1);
        targetIdle = 1 - walkAlpha;
        targetWalk = walkAlpha;
        targetRate = THREE.MathUtils.clamp(achievedSpeed / cal.walkRefSpeed, 0.4, 2.05);
      } else if (achievedSpeed < 3.15) {
        // Phase-locked Walk <-> Run blend space for silky natural stride across brisk walk & jog
        const runAlpha = THREE.MathUtils.smoothstep(achievedSpeed, 1.55, 3.15);
        targetWalk = 1 - runAlpha;
        targetRun = runAlpha;
        const blendedRef = THREE.MathUtils.lerp(cal.walkRefSpeed, cal.runRefSpeed, runAlpha);
        targetRate = THREE.MathUtils.clamp(achievedSpeed / blendedRef, 0.85, 2.15);
      } else {
        // Pure calibrated Run sprint
        targetRun = 1;
        targetRate = THREE.MathUtils.clamp(achievedSpeed / cal.runRefSpeed, 0.9, 2.25);
      }
    }

    // Smooth weights & normalize sum to 1.0
    this.idleWeight += (targetIdle - this.idleWeight) * blendRate;
    this.walkWeight += (targetWalk - this.walkWeight) * blendRate;
    this.runWeight += (targetRun - this.runWeight) * blendRate;
    this.crouchIdleWeight += (targetCrouchIdle - this.crouchIdleWeight) * blendRate;
    this.crouchWalkWeight += (targetCrouchWalk - this.crouchWalkWeight) * blendRate;

    const sum =
      this.idleWeight +
      this.walkWeight +
      this.runWeight +
      this.crouchIdleWeight +
      this.crouchWalkWeight;
    const invSum = sum > 1e-4 ? 1 / sum : 1;

    const wIdle = this.idleWeight * invSum;
    const wWalk = this.walkWeight * invSum;
    const wRun = this.runWeight * invSum;
    const wCIdle = this.crouchIdleWeight * invSum;
    const wCWalk = this.crouchWalkWeight * invSum;

    // Smooth playback rate so small velocity ripples never cause leg jitter
    const rateAlpha = 1 - Math.exp(-12 * dt);
    this.smoothedPlaybackRate += (targetRate - this.smoothedPlaybackRate) * rateAlpha;

    // Synchronize normalized gait phase across Walk, Run, and CrouchWalk!
    // All three Kiro Mixamo clips align Left-Foot-Forward at ~0.20 cycle phase.
    const walkDur = walkAct.getClip().duration;
    const runDur = runAct.getClip().duration;
    const cWalkDur = cWalkAct.getClip().duration;

    if (wWalk > 0.01 && wRun > 0.01) {
      // Master phase from dominant clip; lock slave cycle time & scale slave timeScale so phases never drift!
      const walkPhase = (walkAct.time % walkDur) / walkDur;
      const runPhase = (runAct.time % runDur) / runDur;
      if (wWalk >= wRun) {
        const syncedPhase = this.blendPhase(runPhase, walkPhase, 0.55);
        runAct.time = syncedPhase * runDur;
        // Blended cycle duration between walkDur and runDur for exact foot stride sync
        const blendedDur = THREE.MathUtils.lerp(walkDur, runDur, wRun / (wWalk + wRun));
        walkAct.timeScale = (walkDur / blendedDur) * this.smoothedPlaybackRate;
        runAct.timeScale = (runDur / blendedDur) * this.smoothedPlaybackRate;
      } else {
        const syncedPhase = this.blendPhase(walkPhase, runPhase, 0.55);
        walkAct.time = syncedPhase * walkDur;
        const blendedDur = THREE.MathUtils.lerp(walkDur, runDur, wRun / (wWalk + wRun));
        walkAct.timeScale = (walkDur / blendedDur) * this.smoothedPlaybackRate;
        runAct.timeScale = (runDur / blendedDur) * this.smoothedPlaybackRate;
      }
    } else {
      walkAct.timeScale = wWalk > 0.01 ? this.smoothedPlaybackRate : 1.0;
      runAct.timeScale = wRun > 0.01 ? this.smoothedPlaybackRate : 1.0;
      if (wWalk > 0.05 && wRun <= 0.01) {
        runAct.time = ((walkAct.time % walkDur) / walkDur) * runDur;
      } else if (wRun > 0.05 && wWalk <= 0.01) {
        walkAct.time = ((runAct.time % runDur) / runDur) * walkDur;
      }
    }

    if (wCWalk > 0.01) {
      cWalkAct.timeScale = this.smoothedPlaybackRate;
      if (this.locomotionMode !== targetMode) {
        const refPhase = (walkAct.time % walkDur) / walkDur;
        cWalkAct.time = refPhase * cWalkDur;
      }
    } else {
      cWalkAct.timeScale = 1.0;
    }

    idleAct.timeScale = 1.0;
    cIdleAct.timeScale = 1.0;

    idleAct.setEffectiveWeight(wIdle);
    walkAct.setEffectiveWeight(wWalk);
    runAct.setEffectiveWeight(wRun);
    cIdleAct.setEffectiveWeight(wCIdle);
    cWalkAct.setEffectiveWeight(wCWalk);

    this.locomotionMode = targetMode;

    // Report dominant clip cleanly for HUD/debug/tests
    const weights: [KiroClipName, number, THREE.AnimationAction][] = [
      ["Idle", wIdle, idleAct],
      ["Walk", wWalk, walkAct],
      ["Run", wRun, runAct],
      ["CrouchIdle", wCIdle, cIdleAct],
      ["CrouchWalk", wCWalk, cWalkAct],
    ];
    let best = weights[0];
    for (let i = 1; i < weights.length; i++) {
      if (weights[i][1] > best[1]) best = weights[i];
    }
    this.activeClip = best[0];
    this.activeAction = best[2];
  }

  private blendPhase(current: number, target: number, alpha: number): number {
    let diff = target - current;
    if (diff > 0.5) diff -= 1;
    if (diff < -0.5) diff += 1;
    let res = current + diff * alpha;
    if (res < 0) res += 1;
    if (res >= 1) res -= 1;
    return res;
  }

  play(name: KiroClipName, options: ClipPlayOptions = {}): void {
    const nextAction = this.actions.get(name);
    if (!nextAction) return;

    const {
      loop = THREE.LoopRepeat,
      fadeDuration = 0.16,
      timeScale = 1.0,
      startTime = 0,
      forceRestart = false,
    } = options;

    if (!this.inLocomotionBlend && this.activeClip === name && !forceRestart) {
      nextAction.timeScale = timeScale;
      this.smoothedPlaybackRate = timeScale;
      return;
    }

    // Fade out any active locomotion blend tracks cleanly when entering jump/fall/land/slide/victory
    if (this.inLocomotionBlend) {
      for (const locoName of ["Idle", "Walk", "Run", "CrouchIdle", "CrouchWalk"] as KiroClipName[]) {
        const act = this.actions.get(locoName);
        if (act && act !== nextAction) {
          act.fadeOut(fadeDuration);
        }
      }
      this.inLocomotionBlend = false;
    }

    nextAction.enabled = true;
    nextAction.setLoop(loop, loop === THREE.LoopOnce ? 1 : Infinity);
    nextAction.clampWhenFinished = loop === THREE.LoopOnce;
    nextAction.timeScale = timeScale;
    nextAction.reset();
    if (startTime > 0) {
      nextAction.time = Math.min(startTime, Math.max(0, nextAction.getClip().duration - 0.05));
    }
    nextAction.setEffectiveWeight(1);
    nextAction.play();

    if (this.activeAction && this.activeAction !== nextAction) {
      this.activeAction.crossFadeTo(nextAction, fadeDuration, false);
    }

    this.activeAction = nextAction;
    this.activeClip = name;
    this.smoothedPlaybackRate = timeScale;
  }

  update(dt: number): void {
    this.mixer.update(dt);
    // Safety belt: guarantee Mixamo Hips horizontal offset never drifts from physics capsule center.
    if (this.hipsNode && KIRO_ROOT_MOTION_CLIPS.has(this.activeClip)) {
      this.hipsNode.position.x = this.hipsRestLocal.x;
      this.hipsNode.position.y = this.hipsRestLocal.y;
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.actions.clear();
    this.activeAction = null;
  }
}
