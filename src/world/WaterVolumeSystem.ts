import * as THREE from "three";

export interface WaterVolumeQueryResult {
  inWater: boolean;
  volumeId: string | null;
  surfaceY: number;
  bedY: number;
  /** Depth of water column at (x, z): surfaceY - bedY */
  columnDepth: number;
  /** Depth of Kiro's feet below water surface: surfaceY - playerY (<= 0 when dry) */
  waterDepthAtFeet: number;
  /** True when Kiro's head (playerY + headOffset) is beneath the water surface */
  headSubmerged: boolean;
  /** True when the volume is deep enough for full swimming/diving (vs shallow brook wading) */
  swimmable: boolean;
  /** Unit vector pointing roughly back toward nearest dry shore (for gentle water exit cues) */
  shoreDirX: number;
  shoreDirZ: number;
}

export interface CameraUnderwaterResult {
  underwater: boolean;
  volumeId: string | null;
  surfaceY: number;
  depthBelowSurface: number;
}

export interface WaterVolumeProvider {
  id: string;
  swimmable: boolean;
  /** Fast 2D/3D sample: return null if (x, z, y?) is outside this water volume. */
  sampleAt(
    x: number,
    z: number,
    y?: number,
  ): {
    surfaceY: number;
    bedY: number;
    shoreDirX: number;
    shoreDirZ: number;
  } | null;
}

/**
 * Reusable Water-Volume System for all current & future LUMORA regions
 * (brooks, rivers, woodland ponds, lagoons, flooded caves).
 *
 * Strictly separates:
 * - Kiro's foot depth & head submersion (drives swimming states & breath depletion)
 * - Camera position submersion (drives underwater fog, color grading, light rays & muffled audio)
 */
export class WaterVolumeSystem {
  private readonly volumes: WaterVolumeProvider[] = [];

  registerVolume(volume: WaterVolumeProvider): void {
    const idx = this.volumes.findIndex((v) => v.id === volume.id);
    if (idx >= 0) {
      this.volumes[idx] = volume;
    } else {
      this.volumes.push(volume);
    }
  }

  clear(): void {
    this.volumes.length = 0;
  }

  sampleForCharacter(
    x: number,
    feetY: number,
    z: number,
    headHeightAboveFeet: number,
    out: WaterVolumeQueryResult,
  ): WaterVolumeQueryResult {
    out.inWater = false;
    out.volumeId = null;
    out.surfaceY = -999;
    out.bedY = -999;
    out.columnDepth = 0;
    out.waterDepthAtFeet = 0;
    out.headSubmerged = false;
    out.swimmable = false;
    out.shoreDirX = 0;
    out.shoreDirZ = 1;

    let bestDepth = -Infinity;
    for (let i = 0; i < this.volumes.length; i++) {
      const vol = this.volumes[i];
      const hit = vol.sampleAt(x, z, feetY);
      if (!hit) continue;
      const columnDepth = Math.max(0, hit.surfaceY - hit.bedY);
      if (columnDepth < 0.03) continue;
      const feetDepth = hit.surfaceY - feetY;
      // Pick the deepest / highest-surface volume overlapping this point
      if (feetDepth > bestDepth) {
        bestDepth = feetDepth;
        out.inWater = feetDepth > 0.02;
        out.volumeId = vol.id;
        out.surfaceY = hit.surfaceY;
        out.bedY = hit.bedY;
        out.columnDepth = columnDepth;
        out.waterDepthAtFeet = Math.max(0, feetDepth);
        out.headSubmerged = feetY + headHeightAboveFeet < hit.surfaceY - 0.05;
        out.swimmable = vol.swimmable && columnDepth >= 0.72;
        out.shoreDirX = hit.shoreDirX;
        out.shoreDirZ = hit.shoreDirZ;
      }
    }
    return out;
  }

  /** Evaluates strictly from the active 3D camera world position (never Kiro's head). */
  sampleForCamera(cameraPos: THREE.Vector3, out: CameraUnderwaterResult): CameraUnderwaterResult {
    out.underwater = false;
    out.volumeId = null;
    out.surfaceY = -999;
    out.depthBelowSurface = 0;

    for (let i = 0; i < this.volumes.length; i++) {
      const vol = this.volumes[i];
      if (!vol.swimmable) continue;
      const hit = vol.sampleAt(cameraPos.x, cameraPos.z, cameraPos.y);
      if (!hit) continue;
      const below = hit.surfaceY - cameraPos.y;
      if (below > 0.04 && hit.surfaceY - hit.bedY >= 0.35) {
        out.underwater = true;
        out.volumeId = vol.id;
        out.surfaceY = hit.surfaceY;
        out.depthBelowSurface = below;
        return out;
      }
    }
    return out;
  }
}
