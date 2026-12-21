import * as THREE from "three";

export interface DynamicLightSource {
  id: string;
  position: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  distance: number;
  decay: number;
  enabled: boolean;
  /** Optional priority bonus (in meters subtracted from effective distance) for nearby hero effects like Lumi. */
  priorityBias: number;
}

interface PoolSlot {
  light: THREE.PointLight;
  assignedId: string | null;
  targetIntensity: number;
  targetColor: THREE.Color;
  targetPos: THREE.Vector3;
  targetDistance: number;
  targetDecay: number;
}

/**
 * Reusable Fixed-Size Dynamic PointLight Pool (4 fixed lights — ZERO mid-gameplay shader recompiles!).
 *
 * Why this matters in WebGL 2 / Three.js:
 * - Changing the number of visible PointLights in a Scene forces Three.js to synchronously recompile
 *   every PBR MeshStandardMaterial shader in the world on that single frame, causing harsh hitches
 *   right when pressing E on glimmers, lanterns, or companion awakenings.
 * - Having 15+ simultaneous PointLights forces every terrain, cottage, and tree pixel to run a 15-light loop.
 * - This pool keeps a constant count of 4 always-visible PointLights and smoothly assigns them to the
 *   closest active emitters around Kiro / the camera (street lanterns, Lightstones, glimmers, Lumi, etc.).
 * - Designed to be shared across all 20 LUMORA missions and regions.
 */
export class DynamicLightPool {
  readonly group = new THREE.Group();

  private readonly slots: PoolSlot[] = [];
  private readonly sources: DynamicLightSource[] = [];
  private readonly ranked: { source: DynamicLightSource; scoreSq: number }[] = [];
  private maxActive = 4;
  private updateAccum = 1.0;

  constructor(poolSize = 4) {
    this.group.name = "DynamicLightPool";
    for (let i = 0; i < poolSize; i++) {
      const light = new THREE.PointLight("#ffa448", 0, 12.0, 1.65);
      light.castShadow = false;
      light.visible = true; // ALWAYS true so NUM_POINT_LIGHTS never changes!
      light.position.set(0, -100, 0);
      this.group.add(light);
      this.slots.push({
        light,
        assignedId: null,
        targetIntensity: 0,
        targetColor: new THREE.Color("#ffa448"),
        targetPos: new THREE.Vector3(0, -100, 0),
        targetDistance: 12.0,
        targetDecay: 1.65,
      });
    }
  }

  registerSource(
    id: string,
    x: number,
    y: number,
    z: number,
    colorHex: string,
    intensity: number,
    distance: number,
    decay = 1.65,
    priorityBias = 0,
  ): DynamicLightSource {
    const src: DynamicLightSource = {
      id,
      position: new THREE.Vector3(x, y, z),
      color: new THREE.Color(colorHex),
      intensity,
      distance,
      decay,
      enabled: true,
      priorityBias,
    };
    this.sources.push(src);
    this.ranked.push({ source: src, scoreSq: 0 });
    return src;
  }

  setMaxActive(count: number): void {
    this.maxActive = Math.max(0, Math.min(this.slots.length, count));
    this.updateAccum = 1.0; // Force immediate refresh
  }

  getActiveLightCount(): number {
    let n = 0;
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].light.intensity > 0.02) n += 1;
    }
    return n;
  }

  update(dt: number, focusPos: THREE.Vector3): void {
    this.updateAccum += dt;
    if (this.updateAccum >= 0.075) {
      this.updateAccum = 0;
      this.assignNearestSources(focusPos);
    }

    // Smooth intensity & position tracking (zero popping when walking between lanterns!)
    const blend = Math.min(1, dt * 10.0);
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.assignedId !== null) {
        // Keep moving sources (like Lumi) glued cleanly to their current world position
        const src = this.findSourceById(slot.assignedId);
        if (src && src.enabled && this.maxActive > 0) {
          slot.targetPos.copy(src.position);
          slot.targetIntensity = src.intensity;
          slot.targetColor.copy(src.color);
          slot.targetDistance = src.distance;
          slot.targetDecay = src.decay;
        } else {
          slot.targetIntensity = 0;
        }
      }

      if (slot.light.intensity < 0.01 && slot.targetIntensity > 0.01) {
        // Snap dark slot cleanly to new target position before fading in
        slot.light.position.copy(slot.targetPos);
        slot.light.color.copy(slot.targetColor);
        slot.light.distance = slot.targetDistance;
        slot.light.decay = slot.targetDecay;
      } else {
        slot.light.position.lerp(slot.targetPos, blend);
        slot.light.color.lerp(slot.targetColor, blend);
        slot.light.distance += (slot.targetDistance - slot.light.distance) * blend;
        slot.light.decay += (slot.targetDecay - slot.light.decay) * blend;
      }

      slot.light.intensity += (slot.targetIntensity - slot.light.intensity) * blend;
      if (slot.light.intensity < 0.005 && slot.targetIntensity === 0) {
        slot.light.intensity = 0;
      }
    }
  }

  private findSourceById(id: string): DynamicLightSource | null {
    for (let i = 0; i < this.sources.length; i++) {
      if (this.sources[i].id === id) return this.sources[i];
    }
    return null;
  }

  private assignNearestSources(focusPos: THREE.Vector3): void {
    const budget = this.maxActive;
    if (budget <= 0) {
      for (let i = 0; i < this.slots.length; i++) {
        this.slots[i].assignedId = null;
        this.slots[i].targetIntensity = 0;
      }
      return;
    }

    // Rank enabled sources within effective reach
    let validCount = 0;
    const maxConsiderDist = 34;
    for (let i = 0; i < this.sources.length; i++) {
      const s = this.sources[i];
      if (!s.enabled || s.intensity <= 0.01) continue;
      const dist = focusPos.distanceTo(s.position);
      if (dist > maxConsiderDist + s.distance) continue;
      const effDist = Math.max(0, dist - s.priorityBias);
      this.ranked[validCount].source = s;
      this.ranked[validCount].scoreSq = effDist * effDist;
      validCount += 1;
    }

    // Partial selection sort for top `budget` (at most 4 items — tiny & zero allocations!)
    const pickCount = Math.min(budget, validCount);
    for (let i = 0; i < pickCount; i++) {
      let bestIdx = i;
      for (let j = i + 1; j < validCount; j++) {
        if (this.ranked[j].scoreSq < this.ranked[bestIdx].scoreSq) {
          bestIdx = j;
        }
      }
      if (bestIdx !== i) {
        const tmpS = this.ranked[i].source;
        const tmpD = this.ranked[i].scoreSq;
        this.ranked[i].source = this.ranked[bestIdx].source;
        this.ranked[i].scoreSq = this.ranked[bestIdx].scoreSq;
        this.ranked[bestIdx].source = tmpS;
        this.ranked[bestIdx].scoreSq = tmpD;
      }
    }

    // Keep existing slot assignments stable when a source remains in the top `pickCount`
    const keptSlot = [false, false, false, false];
    const assignedSource = [false, false, false, false];
    for (let i = 0; i < pickCount; i++) {
      const src = this.ranked[i].source;
      for (let s = 0; s < this.slots.length; s++) {
        if (!keptSlot[s] && this.slots[s].assignedId === src.id) {
          keptSlot[s] = true;
          assignedSource[i] = true;
          break;
        }
      }
    }

    // Assign newly entering sources into free slots
    for (let i = 0; i < pickCount; i++) {
      if (assignedSource[i]) continue;
      const src = this.ranked[i].source;
      for (let s = 0; s < this.slots.length; s++) {
        if (!keptSlot[s]) {
          keptSlot[s] = true;
          const slot = this.slots[s];
          slot.assignedId = src.id;
          slot.targetPos.copy(src.position);
          slot.targetColor.copy(src.color);
          slot.targetIntensity = src.intensity;
          slot.targetDistance = src.distance;
          slot.targetDecay = src.decay;
          break;
        }
      }
    }

    // Fade out any remaining unassigned slots cleanly
    for (let s = 0; s < this.slots.length; s++) {
      if (!keptSlot[s]) {
        this.slots[s].assignedId = null;
        this.slots[s].targetIntensity = 0;
      }
    }
  }

  dispose(): void {
    this.sources.length = 0;
    this.ranked.length = 0;
    this.slots.length = 0;
  }
}
