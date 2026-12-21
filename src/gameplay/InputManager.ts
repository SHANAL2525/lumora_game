import { DEFAULT_KEY_BINDINGS, cloneBindings } from "../engine/SaveManager";
import type { ControlAction, InputSnapshot, KeyBindings } from "../types/game";

export class InputManager {
  private readonly keys = new Set<string>();
  private bindings: KeyBindings = cloneBindings(DEFAULT_KEY_BINDINGS);
  private rebindingActive = false;

  private jumpQueued = false;
  private interactQueued = false;
  private crouchToggleQueued = false;
  private slideQueued = false;
  private pauseQueued = false;
  private freeCamToggleQueued = false;

  private lookDeltaX = 0;
  private lookDeltaY = 0;
  private lookSource: InputSnapshot["lookSource"] = "none";
  private zoomDelta = 0;

  // Desktop Pointer Lock + drag fallback state
  private pointerLocked = false;
  private intentionalUnlock = false;
  private pointerLockFailed = false;
  private lockWarmupFrames = 0;
  private pointerLockChangeCb: ((locked: boolean, unexpectedExit: boolean) => void) | null = null;

  private pointerDragging = false;
  private dragPointerId: number | null = null;
  private lastDragX = 0;
  private lastDragY = 0;

  // Touch virtual joystick & touch look (multi-touch safe via separate pointer IDs)
  private joyX = 0;
  private joyY = 0;
  private joySprint = false;
  private touchJumpHeld = false;
  private touchDiveHeld = false;
  private touchAscendHeld = false;
  private inSwimWater = false;
  private touchLookPointerId: number | null = null;
  private touchLookLastX = 0;
  private touchLookLastY = 0;

  private isCoarseDevice = false;
  private usingTouch = false;
  private forceDesktopTouch = false;
  private gameplayActive = false;
  private readonly canvas: HTMLCanvasElement;

  private readonly snapshot: InputSnapshot = {
    moveX: 0,
    moveY: 0,
    run: false,
    jumpHeld: false,
    jumpPressed: false,
    diveHeld: false,
    ascendHeld: false,
    interactPressed: false,
    crouchTogglePressed: false,
    slidePressed: false,
    pausePressed: false,
    freeCamTogglePressed: false,
    freeCamUp: false,
    freeCamDown: false,
    lookDeltaX: 0,
    lookDeltaY: 0,
    lookSource: "none",
    zoomDelta: 0,
    usingTouch: false,
    pointerLocked: false,
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.isCoarseDevice =
      typeof window !== "undefined" &&
      (window.matchMedia?.("(pointer: coarse)").matches || "ontouchstart" in window);
    this.usingTouch = this.isCoarseDevice;

    window.addEventListener("keydown", this.onKeyDown, { passive: false });
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    document.addEventListener("pointerlockchange", this.onPointerLockChange);
    document.addEventListener("pointerlockerror", this.onPointerLockError);

    this.canvas.addEventListener("pointerdown", this.onCanvasPointerDown);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("pointermove", this.onWindowPointerMove);
    window.addEventListener("pointerup", this.onWindowPointerUp);
    window.addEventListener("pointercancel", this.onWindowPointerUp);
    this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
    this.canvas.addEventListener("contextmenu", this.onContextMenu);
  }

  onPointerLockStateChange(cb: (locked: boolean, unexpectedExit: boolean) => void): void {
    this.pointerLockChangeCb = cb;
  }

  setKeyBindings(bindings: KeyBindings): void {
    this.bindings = cloneBindings(bindings);
  }

  setRebindingActive(active: boolean): void {
    this.rebindingActive = active;
    if (active) {
      this.clearTransient();
    }
  }

  setShowTouchOnDesktop(enabled: boolean): void {
    this.forceDesktopTouch = enabled;
    if (!this.isCoarseDevice) {
      this.usingTouch = enabled;
    }
  }

  setGameplayActive(active: boolean): void {
    const changed = this.gameplayActive !== active;
    this.gameplayActive = active;
    if (changed) {
      this.clearTransient();
    }
    if (!active) {
      this.releasePointerLock();
    }
  }

  isTouchDevice(): boolean {
    return this.usingTouch || this.forceDesktopTouch;
  }

  isCoarsePointerDevice(): boolean {
    return this.isCoarseDevice;
  }

  isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  /**
   * Requests browser Pointer Lock cleanly from a user gesture on desktop.
   * Never invoked on mobile/touch devices; falls back gracefully to mouse drag if unsupported.
   */
  requestPointerLock(): void {
    if (this.isCoarseDevice || this.usingTouch || !this.gameplayActive) return;
    if (document.pointerLockElement === this.canvas) return;
    const req = this.canvas.requestPointerLock as (() => Promise<void> | void) | undefined;
    if (!req) {
      this.pointerLockFailed = true;
      return;
    }
    try {
      const result = req.call(this.canvas);
      if (result && typeof (result as Promise<void>).catch === "function") {
        (result as Promise<void>).catch(() => {
          this.pointerLockFailed = true;
        });
      }
    } catch {
      this.pointerLockFailed = true;
    }
  }

  releasePointerLock(): void {
    if (document.pointerLockElement === this.canvas) {
      this.intentionalUnlock = true;
      try {
        document.exitPointerLock?.();
      } catch {
        this.intentionalUnlock = false;
      }
    }
    this.pointerLocked = false;
  }

  setVirtualJoystick(x: number, y: number, sprint: boolean): void {
    this.usingTouch = true;
    this.joyX = Math.max(-1, Math.min(1, x));
    this.joyY = Math.max(-1, Math.min(1, y));
    this.joySprint = sprint;
  }

  triggerVirtualJumpDown(): void {
    this.usingTouch = true;
    this.touchJumpHeld = true;
    this.jumpQueued = true;
  }

  triggerVirtualJumpUp(): void {
    this.touchJumpHeld = false;
  }

  triggerVirtualDive(held: boolean): void {
    if (held) this.usingTouch = true;
    this.touchDiveHeld = held;
  }

  triggerVirtualAscend(held: boolean): void {
    if (held) this.usingTouch = true;
    this.touchAscendHeld = held;
  }

  /** Context flag: while Kiro is in swimmable water, ArrowDown/ArrowUp act strictly as dive/ascend without moving forward/back. */
  setSwimWaterContext(inSwimWater: boolean): void {
    this.inSwimWater = inSwimWater;
  }

  triggerVirtualInteract(): void {
    this.usingTouch = true;
    this.interactQueued = true;
  }

  /** Triggers interact without switching desktop UI prompts to touch mode (used by dev test harness). */
  triggerInteractNeutral(): void {
    this.interactQueued = true;
  }

  triggerVirtualCrouchOrSlide(): void {
    this.usingTouch = true;
    if (this.joySprint || Math.hypot(this.joyX, this.joyY) > 0.72) {
      this.slideQueued = true;
    } else {
      this.crouchToggleQueued = true;
    }
  }

  private matchesAction(code: string, action: ControlAction): boolean {
    const slot = this.bindings[action];
    return slot.primary === code || (Boolean(slot.secondary) && slot.secondary === code);
  }

  private isActionHeld(action: ControlAction): boolean {
    const slot = this.bindings[action];
    return this.keys.has(slot.primary) || (Boolean(slot.secondary) && this.keys.has(slot.secondary!));
  }

  private isBoundMovementOrJumpCode(code: string): boolean {
    return (
      this.matchesAction(code, "moveForward") ||
      this.matchesAction(code, "moveBackward") ||
      this.matchesAction(code, "moveLeft") ||
      this.matchesAction(code, "moveRight") ||
      this.matchesAction(code, "jump") ||
      this.matchesAction(code, "dive") ||
      this.matchesAction(code, "ascend") ||
      code === "Space" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "ArrowLeft" ||
      code === "ArrowRight"
    );
  }

  private isActionHeldExcludingSwimVertical(action: "moveForward" | "moveBackward"): boolean {
    const slot = this.bindings[action];
    const check = (code: string | undefined): boolean => {
      if (!code || !this.keys.has(code)) return false;
      if (this.inSwimWater && (this.matchesAction(code, "dive") || this.matchesAction(code, "ascend"))) {
        return false;
      }
      return true;
    };
    return check(slot.primary) || check(slot.secondary);
  }

  /** Consumes frame-scoped deltas & edge triggers into a reusable snapshot object (zero allocations). */
  sample(): InputSnapshot {
    let kbX = 0;
    let kbY = 0;
    if (this.isActionHeld("moveLeft")) kbX -= 1;
    if (this.isActionHeld("moveRight")) kbX += 1;
    if (this.isActionHeldExcludingSwimVertical("moveForward")) kbY += 1;
    if (this.isActionHeldExcludingSwimVertical("moveBackward")) kbY -= 1;

    const kbLen = Math.hypot(kbX, kbY);
    if (kbLen > 1) {
      kbX /= kbLen;
      kbY /= kbLen;
    }

    const useJoy = Math.hypot(this.joyX, this.joyY) > 0.04;
    this.snapshot.moveX = useJoy ? this.joyX : kbX;
    this.snapshot.moveY = useJoy ? this.joyY : kbY;
    this.snapshot.run = this.isActionHeld("run") || (useJoy && this.joySprint);
    this.snapshot.jumpHeld = this.isActionHeld("jump") || this.touchJumpHeld;
    this.snapshot.jumpPressed = this.jumpQueued;
    this.snapshot.diveHeld = this.inSwimWater && (this.isActionHeld("dive") || this.touchDiveHeld);
    this.snapshot.ascendHeld =
      this.inSwimWater && (this.isActionHeld("ascend") || this.touchAscendHeld);
    this.snapshot.interactPressed = this.interactQueued;
    this.snapshot.crouchTogglePressed = this.crouchToggleQueued;
    this.snapshot.slidePressed = this.slideQueued;
    this.snapshot.pausePressed = this.pauseQueued;
    this.snapshot.freeCamTogglePressed = this.freeCamToggleQueued;
    this.snapshot.freeCamUp = this.keys.has("Space") || this.keys.has("KeyE");
    this.snapshot.freeCamDown =
      this.keys.has("ControlLeft") ||
      this.keys.has("ControlRight") ||
      this.keys.has("KeyC") ||
      this.keys.has("KeyQ");

    if (this.lockWarmupFrames > 0) {
      this.lockWarmupFrames -= 1;
      this.snapshot.lookDeltaX = 0;
      this.snapshot.lookDeltaY = 0;
      this.snapshot.lookSource = "none";
    } else {
      this.snapshot.lookDeltaX = this.lookDeltaX;
      this.snapshot.lookDeltaY = this.lookDeltaY;
      this.snapshot.lookSource = this.lookSource;
    }

    this.snapshot.zoomDelta = this.zoomDelta;
    this.snapshot.usingTouch = this.usingTouch || this.forceDesktopTouch;
    this.snapshot.pointerLocked = this.pointerLocked;

    this.jumpQueued = false;
    this.interactQueued = false;
    this.crouchToggleQueued = false;
    this.slideQueued = false;
    this.pauseQueued = false;
    this.freeCamToggleQueued = false;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.lookSource = "none";
    this.zoomDelta = 0;

    return this.snapshot;
  }

  clearTransient(): void {
    this.keys.clear();
    this.joyX = 0;
    this.joyY = 0;
    this.joySprint = false;
    this.touchJumpHeld = false;
    this.touchDiveHeld = false;
    this.touchAscendHeld = false;
    this.pointerDragging = false;
    this.dragPointerId = null;
    this.touchLookPointerId = null;
    this.jumpQueued = false;
    this.interactQueued = false;
    this.crouchToggleQueued = false;
    this.slideQueued = false;
    this.freeCamToggleQueued = false;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.lookSource = "none";
    this.zoomDelta = 0;
  }

  private readonly onPointerLockChange = (): void => {
    const nowLocked = document.pointerLockElement === this.canvas;
    const wasLocked = this.pointerLocked;
    this.pointerLocked = nowLocked;

    // Discard buffered motion on lock transition to prevent any sudden camera jump
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.lookSource = "none";
    this.pointerDragging = false;
    this.dragPointerId = null;
    this.lockWarmupFrames = 2;

    const unexpectedExit = wasLocked && !nowLocked && !this.intentionalUnlock && this.gameplayActive;
    this.intentionalUnlock = false;
    if (nowLocked) {
      this.pointerLockFailed = false;
    }
    this.pointerLockChangeCb?.(nowLocked, unexpectedExit);
  };

  private readonly onPointerLockError = (): void => {
    this.pointerLockFailed = true;
    this.pointerLocked = false;
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (this.rebindingActive || event.defaultPrevented) return;

    if (event.code === "Escape" || this.matchesAction(event.code, "pause")) {
      if (this.gameplayActive && !event.repeat) {
        event.preventDefault();
        this.pauseQueued = true;
      }
      return;
    }

    if (import.meta.env.DEV && event.code === "KeyP" && this.gameplayActive && !event.repeat) {
      event.preventDefault();
      this.freeCamToggleQueued = true;
      return;
    }

    if (!this.gameplayActive) return;

    // Switch seamlessly back to desktop keyboard/mouse if user isn't forcing desktop touch
    if (!this.isCoarseDevice && !this.forceDesktopTouch) {
      this.usingTouch = false;
    }

    if (this.isBoundMovementOrJumpCode(event.code)) {
      event.preventDefault();
    }

    if (!event.repeat) {
      if (this.matchesAction(event.code, "jump")) this.jumpQueued = true;
      if (
        this.matchesAction(event.code, "interact") ||
        (!this.inSwimWater &&
          event.code === "KeyE" &&
          !this.matchesAction(event.code, "moveForward") &&
          !this.matchesAction(event.code, "moveBackward") &&
          !this.matchesAction(event.code, "moveLeft") &&
          !this.matchesAction(event.code, "moveRight") &&
          !this.matchesAction(event.code, "jump") &&
          !this.matchesAction(event.code, "crouch"))
      ) {
        this.interactQueued = true;
      }
      if (this.matchesAction(event.code, "crouch")) {
        if (this.isActionHeld("run")) {
          this.slideQueued = true;
        } else {
          this.crouchToggleQueued = true;
        }
      }
    }
    this.keys.add(event.code);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  private readonly onBlur = (): void => {
    this.clearTransient();
  };

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearTransient();
    }
  };

  private readonly onMouseMove = (event: MouseEvent): void => {
    if (!this.gameplayActive || !this.pointerLocked) return;
    const dx = event.movementX;
    const dy = event.movementY;
    // Reject pathological browser spikes right on pointer lock engagement/re-centering
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    if (Math.abs(dx) > 220 || Math.abs(dy) > 220) return;
    this.lookDeltaX += dx;
    this.lookDeltaY += dy;
    this.lookSource = "pointerLock";
  };

  private readonly onCanvasPointerDown = (event: PointerEvent): void => {
    if (!this.gameplayActive) return;

    if (event.pointerType === "touch") {
      this.usingTouch = true;
      if (this.touchLookPointerId === null) {
        this.touchLookPointerId = event.pointerId;
        this.touchLookLastX = event.clientX;
        this.touchLookLastY = event.clientY;
      }
      return;
    }

    // Desktop mouse click on gameplay canvas
    if (!this.forceDesktopTouch) {
      this.usingTouch = false;
    }

    if (!this.pointerLocked && event.button === 0 && !this.pointerLockFailed) {
      this.requestPointerLock();
    }

    // Also arm drag-to-rotate fallback if pointer lock is unavailable/rejected
    if (!this.pointerLocked && (event.button === 0 || event.button === 2)) {
      this.pointerDragging = true;
      this.dragPointerId = event.pointerId;
      this.lastDragX = event.clientX;
      this.lastDragY = event.clientY;
    }
  };

  private readonly onWindowPointerMove = (event: PointerEvent): void => {
    if (!this.gameplayActive) return;

    if (event.pointerType === "touch" && event.pointerId === this.touchLookPointerId) {
      const dx = event.clientX - this.touchLookLastX;
      const dy = event.clientY - this.touchLookLastY;
      this.touchLookLastX = event.clientX;
      this.touchLookLastY = event.clientY;
      this.lookDeltaX += dx;
      this.lookDeltaY += dy;
      this.lookSource = "touch";
      return;
    }

    // Drag fallback when pointer lock is inactive
    if (!this.pointerLocked && this.pointerDragging && event.pointerId === this.dragPointerId) {
      const dx = event.clientX - this.lastDragX;
      const dy = event.clientY - this.lastDragY;
      this.lastDragX = event.clientX;
      this.lastDragY = event.clientY;
      this.lookDeltaX += dx;
      this.lookDeltaY += dy;
      this.lookSource = "drag";
    }
  };

  private readonly onWindowPointerUp = (event: PointerEvent): void => {
    if (event.pointerId === this.touchLookPointerId) {
      this.touchLookPointerId = null;
    }
    if (event.pointerId === this.dragPointerId) {
      this.pointerDragging = false;
      this.dragPointerId = null;
    }
  };

  private readonly onWheel = (event: WheelEvent): void => {
    if (!this.gameplayActive) return;
    event.preventDefault();
    this.zoomDelta += Math.sign(event.deltaY) * 0.45;
  };

  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  dispose(): void {
    this.releasePointerLock();
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    document.removeEventListener("pointerlockchange", this.onPointerLockChange);
    document.removeEventListener("pointerlockerror", this.onPointerLockError);
    this.canvas.removeEventListener("pointerdown", this.onCanvasPointerDown);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("pointermove", this.onWindowPointerMove);
    window.removeEventListener("pointerup", this.onWindowPointerUp);
    window.removeEventListener("pointercancel", this.onWindowPointerUp);
    this.canvas.removeEventListener("wheel", this.onWheel);
    this.canvas.removeEventListener("contextmenu", this.onContextMenu);
  }
}
