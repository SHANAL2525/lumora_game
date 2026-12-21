import type { LevelDefinition } from "../../types/game";
import { LEVEL_01 } from "./level01";

/**
 * Registry of all playable Lumora chapters/levels.
 * Adding Levels 2..20 requires only registering new data-driven LevelDefinition files here.
 */
export const LEVELS: readonly LevelDefinition[] = [LEVEL_01];

export const TOTAL_PLANNED_LEVELS = 20;

export function getLevelById(id: number): LevelDefinition {
  return LEVELS.find((lvl) => lvl.id === id) ?? LEVEL_01;
}
