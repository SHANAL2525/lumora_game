import * as THREE from "three";
import type { HintAssistanceMode } from "../types/game";

export type WorldMarkerKind =
  | "objective"
  | "magic"
  | "dialogue"
  | "clue"
  | "puzzle"
  | "destination"
  | "locked"
  | "custom";

export interface WorldMarkerSpec {
  id: string;
  label: string;
  position: [number, number, number];
  kind: WorldMarkerKind;
  /** Maximum distance (m) at which the marker stays visible (fades smoothly near maxDist). */
  maxDistance: number;
  /** Minimum distance (m) below which marker fades away so it never blocks close-up interaction prompts. */
  minDistance?: number;
  /** Higher priority wins when capping total concurrent markers (max 3). */
  priority: number;
  /** True for search-area or direct guidance markers revealed cleanly under Guided/Direct/Hint pulse. */
  directOnly?: boolean;
  /** Always visible & clamped to screen edge with directional arrow (used for player-placed map pins). */
  alwaysTrackEdge?: boolean;
}

const MARKER_ICONS: Record<WorldMarkerKind, string> = {
  objective: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5L21.5 12L12 21.5L2.5 12Z" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/></svg>`,
  magic: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2L14.8 9.2L22 12L14.8 14.8L12 22L9.2 14.8L2 12L9.2 9.2Z" fill="currentColor"/></svg>`,
  dialogue: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H9.5L5 21v-3.5H4A1.5 1.5 0 0 1 2.5 16V7A1.5 1.5 0 0 1 4 5.5Z" fill="none" stroke="currentColor" stroke-width="2.1"/></svg>`,
  clue: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6.2 6 12 6s9.5 6 9.5 6-3.7 6-9.5 6S2.5 12 2.5 12Z" fill="none" stroke="currentColor" stroke-width="2.1"/><circle cx="12" cy="12" r="2.8" fill="currentColor"/></svg>`,
  puzzle: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2.1"/><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="2.1"/></svg>`,
  destination: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c4.2 0 7.5 3.3 7.5 7.4 0 5.1-7.5 11.1-7.5 11.1S4.5 15.5 4.5 10.4C4.5 6.3 7.8 3 12 3Z" fill="none" stroke="currentColor" stroke-width="2.1"/><circle cx="12" cy="10.2" r="2.4" fill="currentColor"/></svg>`,
  locked: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2.1"/><path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7" fill="none" stroke="currentColor" stroke-width="2.1"/></svg>`,
  custom: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5c4.1 0 7.4 3.2 7.4 7.3 0 5.1-7.4 11.7-7.4 11.7S4.6 14.9 4.6 9.8C4.6 5.7 7.9 2.5 12 2.5Z" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="2.1"/><circle cx="12" cy="9.7" r="2.7" fill="currentColor"/></svg>`,
};

interface MarkerNode {
  el: HTMLDivElement;
  iconEl: HTMLSpanElement;
  labelEl: HTMLSpanElement;
  distEl: HTMLSpanElement;
  lastKind: WorldMarkerKind | null;
}

const MAX_POOLED_MARKERS = 4;

/**
 * Reusable accessible 3D-to-screen World-Space Marker & Progressive Guidance System (Section 15).
 * - Distinct recognizable SVG icon shapes + color coding per marker kind
 * - Distance-based opacity fade and close-range fade-out (never overlaps interact prompt)
 * - Strict anti-clutter cap (max 3 concurrent markers; pooled DOM elements, zero allocations in render loop!)
 */
export class WorldMarkerSystem {
  private readonly layer: HTMLDivElement;
  private readonly pool: MarkerNode[] = [];
  private readonly tmpProj = new THREE.Vector3();
  private pulseSeconds = 0;

  constructor(host: HTMLElement) {
    this.layer = document.createElement("div");
    this.layer.className = "world-marker-layer";
    this.layer.setAttribute("aria-hidden", "true");
    host.appendChild(this.layer);

    for (let i = 0; i < MAX_POOLED_MARKERS; i++) {
      const el = document.createElement("div");
      el.className = "world-marker is-hidden";
      const iconEl = document.createElement("span");
      iconEl.className = "world-marker-icon";
      const labelEl = document.createElement("span");
      labelEl.className = "world-marker-label";
      const distEl = document.createElement("span");
      distEl.className = "world-marker-dist";
      el.append(iconEl, labelEl, distEl);
      this.layer.appendChild(el);
      this.pool.push({ el, iconEl, labelEl, distEl, lastKind: null });
    }
  }

  triggerHintPulse(seconds = 6.5): void {
    this.pulseSeconds = Math.max(this.pulseSeconds, seconds);
  }

  hideAll(): void {
    for (const node of this.pool) {
      node.el.classList.add("is-hidden");
    }
  }

  update(
    dt: number,
    camera: THREE.Camera,
    playerPos: THREE.Vector3,
    viewportWidth: number,
    viewportHeight: number,
    markers: readonly WorldMarkerSpec[],
    assistance: HintAssistanceMode,
  ): void {
    if (this.pulseSeconds > 0) {
      this.pulseSeconds = Math.max(0, this.pulseSeconds - dt);
    }
    const pulseActive = this.pulseSeconds > 0;

    // Filter by assistance level (player-placed alwaysTrackEdge pins ALWAYS stay visible!)
    const showDirect = assistance === "direct" || pulseActive;
    const eligible: { spec: WorldMarkerSpec; dist: number }[] = [];
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      const alwaysOn = Boolean(m.alwaysTrackEdge || m.kind === "custom");
      if (!alwaysOn) {
        if (assistance === "minimal" && !pulseActive) continue;
        if (m.directOnly && !showDirect) continue;
      }
      const dist = Math.hypot(
        m.position[0] - playerPos.x,
        m.position[1] - playerPos.y,
        m.position[2] - playerPos.z,
      );
      const maxD = alwaysOn
        ? Math.max(m.maxDistance, 320)
        : pulseActive
          ? Math.max(m.maxDistance, 95)
          : m.maxDistance;
      if (dist > maxD) continue;
      eligible.push({ spec: m, dist });
    }

    if (eligible.length === 0) {
      this.hideAll();
      return;
    }

    eligible.sort((a, b) => b.spec.priority - a.spec.priority || a.dist - b.dist);
    const hasCustom = eligible.some((e) => e.spec.alwaysTrackEdge || e.spec.kind === "custom");
    const baseMax = pulseActive ? 3 : assistance === "direct" ? 3 : 2;
    const maxVisible = hasCustom ? Math.min(this.pool.length, baseMax + 1) : baseMax;
    const count = Math.min(maxVisible, eligible.length, this.pool.length);

    const padX = 66;
    const padTop = 78;
    const padBottom = 114;
    const halfW = viewportWidth * 0.5;
    const halfH = viewportHeight * 0.5;
    const boxHalfW = Math.max(40, halfW - padX);
    const boxHalfH = Math.max(40, Math.min(halfH - padTop, halfH - padBottom));

    const placedX: number[] = [];
    const placedY: number[] = [];

    for (let i = 0; i < this.pool.length; i++) {
      const node = this.pool[i];
      if (i >= count) {
        node.el.classList.add("is-hidden");
        continue;
      }

      const { spec, dist } = eligible[i];
      const alwaysOn = Boolean(spec.alwaysTrackEdge || spec.kind === "custom");
      const minD = spec.minDistance ?? 2.8;
      if (dist < minD) {
        node.el.classList.add("is-hidden");
        continue;
      }

      this.tmpProj.set(spec.position[0], spec.position[1], spec.position[2]).project(camera);
      const behind = this.tmpProj.z > 1.0;

      // Hide behind-camera markers unless AlwaysTrackEdge (map pin), Hint Pulse, or Direct mode is active
      if (behind && !alwaysOn && !pulseActive && assistance !== "direct") {
        node.el.classList.add("is-hidden");
        continue;
      }

      let sx = (this.tmpProj.x * 0.5 + 0.5) * viewportWidth;
      let sy = (-this.tmpProj.y * 0.5 + 0.5) * viewportHeight;
      let offScreen = false;

      if (behind) {
        // Project true direction vector from screen center onto the viewport border box
        let dirX = -this.tmpProj.x;
        let dirY = this.tmpProj.y;
        const len = Math.hypot(dirX, dirY);
        if (len < 1e-4) {
          dirX = 0;
          dirY = 1;
        } else {
          dirX /= len;
          dirY /= len;
        }
        const scale = Math.min(
          Math.abs(dirX) > 1e-4 ? boxHalfW / Math.abs(dirX) : 1e6,
          Math.abs(dirY) > 1e-4 ? boxHalfH / Math.abs(dirY) : 1e6,
        );
        sx = halfW + dirX * scale;
        sy = halfH + dirY * scale;
        offScreen = true;
      } else if (
        sx < padX ||
        sx > viewportWidth - padX ||
        sy < padTop ||
        sy > viewportHeight - padBottom
      ) {
        offScreen = true;
      }

      const clampedX = Math.max(padX, Math.min(viewportWidth - padX, sx));
      let clampedY = Math.max(padTop, Math.min(viewportHeight - padBottom, sy));

      // Prevent overlapping pills when a custom map pin and a quest marker sit near the same target!
      for (let p = 0; p < placedX.length; p++) {
        if (Math.abs(clampedX - placedX[p]) < 135 && Math.abs(clampedY - placedY[p]) < 32) {
          clampedY = Math.max(padTop, placedY[p] - 34);
        }
      }
      placedX.push(clampedX);
      placedY.push(clampedY);

      const maxD = alwaysOn
        ? Math.max(spec.maxDistance, 320)
        : pulseActive
          ? Math.max(spec.maxDistance, 95)
          : spec.maxDistance;
      const nearFade = Math.min(1, (dist - minD) / 2.2);
      const farFade = alwaysOn
        ? 1.0
        : Math.min(1, Math.max(0.28, 1 - (dist - maxD * 0.65) / (maxD * 0.45)));
      const opacity = alwaysOn
        ? Math.max(0.75, Math.min(1, nearFade))
        : Math.max(0.25, Math.min(1, nearFade * farFade * (pulseActive ? 1.0 : 0.92)));

      if (node.lastKind !== spec.kind) {
        node.el.className = `world-marker marker-${spec.kind}${pulseActive || alwaysOn ? " is-pulsing" : ""}`;
        node.iconEl.innerHTML = MARKER_ICONS[spec.kind];
        node.lastKind = spec.kind;
      } else {
        node.el.classList.remove("is-hidden");
        node.el.classList.toggle("is-pulsing", pulseActive || alwaysOn);
      }

      let displayLabel = spec.label;
      if (offScreen && (alwaysOn || assistance === "direct" || pulseActive)) {
        if (clampedX <= padX + 2) displayLabel = `◀ ${spec.label}`;
        else if (clampedX >= viewportWidth - padX - 2) displayLabel = `${spec.label} ▶`;
        else if (clampedY <= padTop + 2) displayLabel = `▲ ${spec.label}`;
        else if (clampedY >= viewportHeight - padBottom - 2) displayLabel = `▼ ${spec.label}`;
      }

      node.labelEl.textContent = displayLabel;
      node.distEl.textContent = `${Math.round(dist)}m`;
      node.el.style.transform = `translate3d(${clampedX.toFixed(1)}px, ${clampedY.toFixed(1)}px, 0) translate(-50%, -100%)`;
      node.el.style.opacity = opacity.toFixed(2);
    }
  }

  dispose(): void {
    this.layer.remove();
  }
}
