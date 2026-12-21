import type {
  BreathAccessibilityMode,
  ControlAction,
  GraphicsAdvancedSettings,
  HintAssistanceMode,
  HintTextSize,
  KeyBindings,
  LevelProgress,
  MalibanCollectionSaveState,
  MalibanProductId,
  Mission01Flags,
  Mission01SaveState,
  MobileControlSettings,
  ObjectiveStatus,
  QualityPreset,
  SaveData,
  ShadowQualityOption,
  StorageWriteResult,
  UserSettings,
  Vec3Tuple,
} from "../types/game";
import { DEFAULT_GRAPHICS_SETTINGS } from "./QualityManager";

const STORAGE_KEY = "lumora_save_v3";
const LEGACY_KEYS = ["lumora_save_v2", "lumora_save_v1"] as const;

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  moveForward: { primary: "KeyW", secondary: "ArrowUp" },
  moveBackward: { primary: "KeyS", secondary: "ArrowDown" },
  moveLeft: { primary: "KeyA", secondary: "ArrowLeft" },
  moveRight: { primary: "KeyD", secondary: "ArrowRight" },
  jump: { primary: "Space" },
  run: { primary: "ShiftLeft", secondary: "ShiftRight" },
  crouch: { primary: "ControlLeft", secondary: "KeyC" },
  interact: { primary: "KeyF" },
  dive: { primary: "KeyQ", secondary: "ArrowDown" },
  ascend: { primary: "KeyE", secondary: "ArrowUp" },
  pause: { primary: "Escape" },
};

export const DEFAULT_MOBILE_SETTINGS: MobileControlSettings = {
  joystickSize: 1.0,
  joystickOpacity: 0.85,
  touchSensitivity: 1.0,
  leftHanded: false,
  showOnDesktop: false,
};

function detectSystemReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
  );
}

export const DEFAULT_SETTINGS: UserSettings = {
  quality: "auto",
  graphics: {
    ...DEFAULT_GRAPHICS_SETTINGS,
    reducedMotion: false,
  },
  cameraSensitivity: 1.0,
  cameraSensitivityX: 1.0,
  cameraSensitivityY: 0.85,
  invertY: false,
  muted: false,
  volume: 0.72,
  hintTextSize: "normal",
  hintAssistance: "guided",
  companionHints: true,
  breathAccessibility: "standard",
  keyBindings: cloneBindings(DEFAULT_KEY_BINDINGS),
  mobile: { ...DEFAULT_MOBILE_SETTINGS },
};

export function cloneBindings(src: KeyBindings): KeyBindings {
  const out = {} as KeyBindings;
  for (const key of Object.keys(DEFAULT_KEY_BINDINGS) as ControlAction[]) {
    const slot = src[key] ?? DEFAULT_KEY_BINDINGS[key];
    out[key] = slot.secondary
      ? { primary: slot.primary, secondary: slot.secondary }
      : { primary: slot.primary };
  }
  return out;
}

export function formatKeyCodeLabel(code: string | undefined): string {
  if (!code) return "—";
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  switch (code) {
    case "Space":
      return "Space";
    case "ShiftLeft":
    case "ShiftRight":
      return "Shift";
    case "ControlLeft":
    case "ControlRight":
      return "Ctrl";
    case "AltLeft":
    case "AltRight":
      return "Alt";
    case "ArrowUp":
      return "↑";
    case "ArrowDown":
      return "↓";
    case "ArrowLeft":
      return "←";
    case "ArrowRight":
      return "→";
    case "Escape":
      return "Esc";
    case "Tab":
      return "Tab";
    case "Enter":
      return "Enter";
    case "Backspace":
      return "Bksp";
    default:
      return code;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isQualityPreset(value: unknown): value is QualityPreset {
  return (
    value === "auto" ||
    value === "low" ||
    value === "medium" ||
    value === "high" ||
    value === "ultra"
  );
}

function isShadowOption(value: unknown): value is ShadowQualityOption {
  return (
    value === "auto" ||
    value === "off" ||
    value === "low" ||
    value === "medium" ||
    value === "high"
  );
}

function isHintSize(value: unknown): value is HintTextSize {
  return value === "normal" || value === "large";
}

function isHintAssistance(value: unknown): value is HintAssistanceMode {
  return value === "minimal" || value === "guided" || value === "direct";
}

function isBreathAccessibility(value: unknown): value is BreathAccessibilityMode {
  return value === "standard" || value === "extended" || value === "unlimited";
}

function isObjectiveStatus(value: unknown): value is ObjectiveStatus {
  return (
    value === "available" ||
    value === "active" ||
    value === "objective_complete" ||
    value === "ready_to_resolve" ||
    value === "complete"
  );
}

function sanitizeKeyBindings(raw: unknown): KeyBindings {
  const result = cloneBindings(DEFAULT_KEY_BINDINGS);
  if (!raw || typeof raw !== "object") return result;
  const obj = raw as Partial<Record<ControlAction, { primary?: unknown; secondary?: unknown }>>;
  for (const action of Object.keys(DEFAULT_KEY_BINDINGS) as ControlAction[]) {
    const slot = obj[action];
    if (!slot || typeof slot !== "object") continue;
    if (typeof slot.primary === "string" && slot.primary.length > 0 && slot.primary.length <= 24) {
      result[action] = {
        primary: slot.primary,
        ...(typeof slot.secondary === "string" &&
        slot.secondary.length > 0 &&
        slot.secondary.length <= 24
          ? { secondary: slot.secondary }
          : {}),
      };
    }
  }
  if (result.pause.secondary === "KeyP") {
    delete result.pause.secondary;
  }
  // Automatically migrate unmodified legacy defaults (E=Interact, ArrowDown/Up=Dive/Ascend)
  // to the upgraded ergonomic layout (F=Interact, E=Up in Water, Q=Down in Water) while keeping saves intact!
  if (
    result.interact.primary === "KeyE" &&
    result.dive.primary === "ArrowDown" &&
    result.ascend.primary === "ArrowUp"
  ) {
    result.interact = { primary: "KeyF" };
    result.dive = { primary: "KeyQ", secondary: "ArrowDown" };
    result.ascend = { primary: "KeyE", secondary: "ArrowUp" };
  }
  return result;
}

function sanitizeMobile(raw: unknown): MobileControlSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_MOBILE_SETTINGS };
  const m = raw as Partial<MobileControlSettings>;
  return {
    joystickSize:
      typeof m.joystickSize === "number" && Number.isFinite(m.joystickSize)
        ? clamp(m.joystickSize, 0.75, 1.35)
        : DEFAULT_MOBILE_SETTINGS.joystickSize,
    joystickOpacity:
      typeof m.joystickOpacity === "number" && Number.isFinite(m.joystickOpacity)
        ? clamp(m.joystickOpacity, 0.35, 1.0)
        : DEFAULT_MOBILE_SETTINGS.joystickOpacity,
    touchSensitivity:
      typeof m.touchSensitivity === "number" && Number.isFinite(m.touchSensitivity)
        ? clamp(m.touchSensitivity, 0.4, 2.2)
        : DEFAULT_MOBILE_SETTINGS.touchSensitivity,
    leftHanded: typeof m.leftHanded === "boolean" ? m.leftHanded : DEFAULT_MOBILE_SETTINGS.leftHanded,
    showOnDesktop:
      typeof m.showOnDesktop === "boolean" ? m.showOnDesktop : DEFAULT_MOBILE_SETTINGS.showOnDesktop,
  };
}

function sanitizeGraphics(raw: unknown): GraphicsAdvancedSettings {
  const sysReduced = detectSystemReducedMotion();
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_GRAPHICS_SETTINGS, reducedMotion: sysReduced };
  }
  const g = raw as Partial<GraphicsAdvancedSettings>;
  return {
    renderScale:
      typeof g.renderScale === "number" && Number.isFinite(g.renderScale)
        ? clamp(g.renderScale, 0.65, 1.25)
        : DEFAULT_GRAPHICS_SETTINGS.renderScale,
    shadowQuality: isShadowOption(g.shadowQuality)
      ? g.shadowQuality
      : DEFAULT_GRAPHICS_SETTINGS.shadowQuality,
    vegetationDensity:
      typeof g.vegetationDensity === "number" && Number.isFinite(g.vegetationDensity)
        ? clamp(g.vegetationDensity, 0.25, 1.35)
        : DEFAULT_GRAPHICS_SETTINGS.vegetationDensity,
    viewDistance:
      typeof g.viewDistance === "number" && Number.isFinite(g.viewDistance)
        ? clamp(g.viewDistance, 0.65, 1.35)
        : DEFAULT_GRAPHICS_SETTINGS.viewDistance,
    fogEnabled: typeof g.fogEnabled === "boolean" ? g.fogEnabled : DEFAULT_GRAPHICS_SETTINGS.fogEnabled,
    bloomEnabled:
      typeof g.bloomEnabled === "boolean" ? g.bloomEnabled : DEFAULT_GRAPHICS_SETTINGS.bloomEnabled,
    dofEnabled: typeof g.dofEnabled === "boolean" ? g.dofEnabled : DEFAULT_GRAPHICS_SETTINGS.dofEnabled,
    motionBlurEnabled:
      typeof g.motionBlurEnabled === "boolean" ? g.motionBlurEnabled : false,
    reducedMotion: typeof g.reducedMotion === "boolean" ? g.reducedMotion : sysReduced,
  };
}

function sanitizeMission01(raw: unknown): Mission01SaveState | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Partial<Mission01SaveState>;
  if (m.missionId !== "mission_01_a_new_beginning") return null;

  const rawPos = m.lastValidSpawn?.position;
  const validPos =
    Array.isArray(rawPos) &&
    rawPos.length === 3 &&
    rawPos.every((v) => typeof v === "number" && Number.isFinite(v)) &&
    rawPos[0] >= -162 &&
    rawPos[0] <= 78 &&
    rawPos[2] >= -158 &&
    rawPos[2] <= 55 &&
    rawPos[1] >= -18 &&
    rawPos[1] <= 36;

  const spawnPos: Vec3Tuple = validPos
    ? [rawPos[0], rawPos[1], rawPos[2]]
    : [0, 0.3, 24.0];
  const facingY =
    typeof m.lastValidSpawn?.facingY === "number" && Number.isFinite(m.lastValidSpawn.facingY)
      ? m.lastValidSpawn.facingY
      : Math.PI;

  const rawFlags = (m.flags ?? {}) as Partial<Mission01Flags>;
  const rawMushrooms = Array.isArray(rawFlags.moonbreathMushroomsFound)
    ? Array.from(
        new Set(
          rawFlags.moonbreathMushroomsFound.filter(
            (id): id is string => typeof id === "string" && id.length > 0 && id.length <= 40,
          ),
        ),
      )
    : [];
  const rawSanctuaryClues = Array.isArray(rawFlags.sanctuaryCluesFound)
    ? Array.from(
        new Set(
          rawFlags.sanctuaryCluesFound.filter(
            (id): id is string => typeof id === "string" && id.length > 0 && id.length <= 40,
          ),
        ),
      )
    : [];
  const rawReturnBarks = Array.isArray(rawFlags.lumiReturnBarksSeen)
    ? Array.from(
        new Set(
          rawFlags.lumiReturnBarksSeen.filter(
            (id): id is string => typeof id === "string" && id.length > 0 && id.length <= 40,
          ),
        ),
      )
    : [];
  const rawPlacedCount =
    typeof rawFlags.fragmentsPlacedCount === "number" && Number.isFinite(rawFlags.fragmentsPlacedCount)
      ? clamp(Math.floor(rawFlags.fragmentsPlacedCount), 0, 3)
      : 0;

  const flags: Mission01Flags = {
    openingCinematicSeen: Boolean(rawFlags.openingCinematicSeen),
    enteredVillageSquare: Boolean(rawFlags.enteredVillageSquare),
    visitedOverlook: Boolean(rawFlags.visitedOverlook),
    rowanMorningSpoken: Boolean(rawFlags.rowanMorningSpoken),
    villageLanternInvestigated: Boolean(rawFlags.villageLanternInvestigated),
    villageReflectorFound: Boolean(rawFlags.villageReflectorFound),
    villageLanternRestored: Boolean(rawFlags.villageLanternRestored),
    glimmerDiscovered: Boolean(rawFlags.glimmerDiscovered),
    glimmerInspected: Boolean(rawFlags.glimmerInspected),
    part01Complete: Boolean(rawFlags.part01Complete),
    trailLandmark1Reached: Boolean(rawFlags.trailLandmark1Reached),
    trailObstaclePassed: Boolean(rawFlags.trailObstaclePassed),
    clearingEntered: Boolean(rawFlags.clearingEntered),
    lanternShellExamined: Boolean(rawFlags.lanternShellExamined),
    lanternPulseTriggered: Boolean(rawFlags.lanternPulseTriggered),
    lumiRescueRequested: Boolean(rawFlags.lumiRescueRequested),
    pondLightstoneActivated: Boolean(rawFlags.pondLightstoneActivated),
    moonbreathStoneInspected: Boolean(rawFlags.moonbreathStoneInspected),
    moonbreathMushroomsFound: rawMushrooms,
    moonbreathStoneActivated: Boolean(rawFlags.moonbreathStoneActivated),
    sanctuaryPassageDiscovered: Boolean(rawFlags.sanctuaryPassageDiscovered),
    sanctuaryDiscovered: Boolean(rawFlags.sanctuaryDiscovered),
    sanctuaryLightstoneActivated: Boolean(rawFlags.sanctuaryLightstoneActivated),
    sanctuaryPedestalDiscovered: Boolean(
      rawFlags.sanctuaryPedestalDiscovered || rawFlags.sanctuaryMechanismExamined,
    ),
    sanctuaryMechanismExamined: Boolean(rawFlags.sanctuaryMechanismExamined),
    sanctuaryConduit1Active: Boolean(rawFlags.sanctuaryConduit1Active),
    sanctuaryCluesFound: rawSanctuaryClues,
    sanctuaryConduit2Active: Boolean(rawFlags.sanctuaryConduit2Active || rawFlags.sanctuaryPuzzleSolved),
    sanctuaryConduit3Active: Boolean(rawFlags.sanctuaryConduit3Active),
    sanctuaryAwakened: Boolean(rawFlags.sanctuaryAwakened),
    sanctuaryPuzzleSolved: Boolean(rawFlags.sanctuaryPuzzleSolved || rawFlags.sanctuaryConduit2Active),
    sanctuaryShortcutUnlocked: Boolean(
      rawFlags.sanctuaryShortcutUnlocked || rawFlags.fragmentSanctuaryFound || rawFlags.fragmentPondFound,
    ),
    fragmentSanctuaryFound: Boolean(rawFlags.fragmentSanctuaryFound || rawFlags.fragmentPondFound),
    fragmentPondFound: Boolean(rawFlags.fragmentSanctuaryFound || rawFlags.fragmentPondFound),
    groveObstructionCleared: Boolean(rawFlags.groveObstructionCleared),
    fragmentGroveFound: Boolean(rawFlags.fragmentGroveFound),
    shrineSolved: Boolean(rawFlags.shrineSolved),
    fragmentShrineFound: Boolean(rawFlags.fragmentShrineFound),
    lumiCheckIn1Seen: Boolean(rawFlags.lumiCheckIn1Seen),
    lumiCheckIn2Seen: Boolean(rawFlags.lumiCheckIn2Seen),
    lumiReturnAllThreeDialogueSeen: Boolean(
      rawFlags.lumiReturnAllThreeDialogueSeen || rawFlags.lumiAwakened,
    ),
    fragmentsPlacedCount: rawPlacedCount,
    lumiAwakened: Boolean(rawFlags.lumiAwakened),
    lumiCompanionActive: Boolean(rawFlags.lumiCompanionActive),
    lumiReturnBarksSeen: rawReturnBarks,
    returnedToVillage: Boolean(rawFlags.returnedToVillage),
    rowanSpoken: Boolean(rawFlags.rowanSpoken),
    mapExamined: Boolean(rawFlags.mapExamined),
    journalUnlocked: Boolean(rawFlags.journalUnlocked),
    officialCheckpointActivated: Boolean(rawFlags.officialCheckpointActivated),
    mission01Complete: Boolean(rawFlags.mission01Complete),
    bridgeVisited: Boolean(rawFlags.bridgeVisited),
    tutorialDismissed: Boolean(rawFlags.tutorialDismissed),
  };

  // Enforce strict causal consistency & full backward compatibility for existing saves!
  if (flags.mission01Complete) flags.officialCheckpointActivated = true;
  if (flags.officialCheckpointActivated) flags.mapExamined = true;
  if (flags.mapExamined) {
    flags.journalUnlocked = true;
    flags.rowanSpoken = true;
  }
  if (flags.rowanSpoken) flags.returnedToVillage = true;
  if (flags.returnedToVillage) flags.lumiAwakened = true;
  if (flags.lumiAwakened) {
    // Legacy saves that already awakened Lumi auto-satisfy the rescue quest so returning players stay valid!
    flags.lumiCompanionActive = true;
    flags.lumiRescueRequested = true;
    flags.lanternPulseTriggered = true;
    flags.fragmentSanctuaryFound = true;
    flags.fragmentPondFound = true;
    flags.sanctuaryPassageDiscovered = true;
    flags.sanctuaryDiscovered = true;
    flags.sanctuaryLightstoneActivated = true;
    flags.sanctuaryPedestalDiscovered = true;
    flags.sanctuaryMechanismExamined = true;
    flags.sanctuaryConduit1Active = true;
    flags.sanctuaryCluesFound = ["sanc_clue_1", "sanc_clue_2", "sanc_clue_3"];
    flags.sanctuaryConduit2Active = true;
    flags.sanctuaryConduit3Active = true;
    flags.sanctuaryAwakened = true;
    flags.sanctuaryPuzzleSolved = true;
    flags.sanctuaryShortcutUnlocked = true;
    flags.lumiReturnAllThreeDialogueSeen = true;
    flags.fragmentGroveFound = true;
    flags.fragmentShrineFound = true;
    flags.groveObstructionCleared = true;
    flags.shrineSolved = true;
    flags.moonbreathStoneActivated = true;
    flags.moonbreathStoneInspected = true;
    flags.moonbreathMushroomsFound = ["mb_tree", "mb_waterfall", "mb_alcove"];
    flags.fragmentsPlacedCount = 3;
  }
  if (flags.fragmentSanctuaryFound) {
    flags.fragmentPondFound = true;
    flags.sanctuaryPuzzleSolved = true;
    flags.sanctuaryDiscovered = true;
    flags.sanctuaryPassageDiscovered = true;
    flags.moonbreathStoneActivated = true;
  }
  if (flags.sanctuaryPuzzleSolved) {
    flags.sanctuaryMechanismExamined = true;
    flags.sanctuaryDiscovered = true;
    flags.sanctuaryPassageDiscovered = true;
    flags.moonbreathStoneActivated = true;
  }
  if (flags.sanctuaryDiscovered) {
    flags.sanctuaryPassageDiscovered = true;
  }
  if (flags.fragmentPondFound) {
    flags.moonbreathStoneActivated = true;
    flags.lumiRescueRequested = true;
  }
  if (flags.fragmentGroveFound) {
    flags.groveObstructionCleared = true;
    flags.lumiRescueRequested = true;
  }
  if (flags.fragmentShrineFound) {
    flags.shrineSolved = true;
    flags.lumiRescueRequested = true;
  }
  if (flags.moonbreathStoneActivated) {
    flags.moonbreathStoneInspected = true;
    flags.moonbreathMushroomsFound = ["mb_tree", "mb_waterfall", "mb_alcove"];
  }
  if (flags.lumiRescueRequested) flags.lanternPulseTriggered = true;
  if (flags.lanternPulseTriggered) flags.lanternShellExamined = true;
  if (flags.lanternShellExamined) flags.clearingEntered = true;
  if (flags.clearingEntered) flags.glimmerInspected = true;
  if (flags.glimmerInspected) {
    flags.glimmerDiscovered = true;
    flags.part01Complete = true;
  }
  // Any legacy save that already progressed to the woodland glimmer or beyond auto-completes the new opening!
  if (flags.glimmerDiscovered) {
    flags.villageLanternRestored = true;
  }
  if (flags.villageLanternRestored) {
    flags.villageReflectorFound = true;
    flags.villageLanternInvestigated = true;
    flags.rowanMorningSpoken = true;
    flags.enteredVillageSquare = true;
    flags.openingCinematicSeen = true;
  }
  if (flags.villageReflectorFound) {
    flags.villageLanternInvestigated = true;
    flags.rowanMorningSpoken = true;
    flags.enteredVillageSquare = true;
    flags.openingCinematicSeen = true;
  }
  if (flags.villageLanternInvestigated) {
    flags.rowanMorningSpoken = true;
    flags.enteredVillageSquare = true;
    flags.openingCinematicSeen = true;
  }
  if (flags.rowanMorningSpoken) {
    flags.enteredVillageSquare = true;
    flags.openingCinematicSeen = true;
  }
  // Returning players who already saved inside Willowbrook do not get forced back into the intro cinematic
  if (flags.enteredVillageSquare || flags.visitedOverlook) {
    flags.openingCinematicSeen = true;
  }

  const objectives: Record<string, ObjectiveStatus> = {};
  if (m.objectives && typeof m.objectives === "object") {
    for (const [id, st] of Object.entries(m.objectives)) {
      if (typeof id === "string" && isObjectiveStatus(st)) {
        objectives[id] = st;
      }
    }
  }

  return {
    missionId: "mission_01_a_new_beginning",
    activePart:
      typeof m.activePart === "number" && Number.isInteger(m.activePart)
        ? clamp(m.activePart, 1, 6)
        : 1,
    currentObjectiveId:
      typeof m.currentObjectiveId === "string" && m.currentObjectiveId.length > 0
        ? m.currentObjectiveId
        : flags.glimmerDiscovered
          ? "m01_p01_inspect_glimmer"
          : "m01_p01_explore_village",
    objectives,
    flags,
    activeLightstoneId:
      typeof m.activeLightstoneId === "string" && m.activeLightstoneId.length > 0
        ? m.activeLightstoneId
        : "ls_willowbrook_outskirts",
    lastValidSpawn: {
      position: spawnPos,
      facingY,
    },
    playTimeSeconds:
      typeof m.playTimeSeconds === "number" && Number.isFinite(m.playTimeSeconds)
        ? Math.max(0, m.playTimeSeconds)
        : 0,
    updatedAtIso:
      typeof m.updatedAtIso === "string" ? m.updatedAtIso : new Date().toISOString(),
  };
}

function isMalibanProductId(value: unknown): value is MalibanProductId {
  return (
    value === "gold_marie" ||
    value === "real_chocolate_cream" ||
    value === "fresh_milk" ||
    value === "gift_selection" ||
    value === "classique_tin"
  );
}

export function createDefaultMalibanCollection(): MalibanCollectionSaveState {
  return {
    collectedIds: [],
    discoveredProducts: [],
    lastCollectedId: null,
    updatedAtIso: new Date().toISOString(),
  };
}

function sanitizeMalibanCollection(raw: unknown): MalibanCollectionSaveState {
  if (!raw || typeof raw !== "object") return createDefaultMalibanCollection();
  const c = raw as Partial<MalibanCollectionSaveState>;
  const collectedIds = Array.isArray(c.collectedIds)
    ? Array.from(
        new Set(
          c.collectedIds.filter(
            (id): id is string => typeof id === "string" && id.length > 0 && id.length <= 64,
          ),
        ),
      )
    : [];
  const discoveredProducts = Array.isArray(c.discoveredProducts)
    ? Array.from(new Set(c.discoveredProducts.filter(isMalibanProductId)))
    : [];
  const lastCollectedId =
    typeof c.lastCollectedId === "string" && collectedIds.includes(c.lastCollectedId)
      ? c.lastCollectedId
      : collectedIds[collectedIds.length - 1] ?? null;

  return {
    collectedIds,
    discoveredProducts,
    lastCollectedId,
    updatedAtIso: typeof c.updatedAtIso === "string" ? c.updatedAtIso : new Date().toISOString(),
  };
}

function createDefaultSave(): SaveData {
  return {
    version: 3,
    unlockedLevel: 1,
    settings: {
      ...DEFAULT_SETTINGS,
      graphics: {
        ...DEFAULT_GRAPHICS_SETTINGS,
        reducedMotion: detectSystemReducedMotion(),
      },
      keyBindings: cloneBindings(DEFAULT_KEY_BINDINGS),
      mobile: { ...DEFAULT_MOBILE_SETTINGS },
    },
    levels: {},
    mission01: null,
    malibanCollection: createDefaultMalibanCollection(),
  };
}

export class SaveManager {
  private data: SaveData;
  private corruptRecovered = false;

  constructor() {
    this.data = this.load();
  }

  wasCorruptSaveRecovered(): boolean {
    return this.corruptRecovered;
  }

  private load(): SaveData {
    try {
      let raw: string | null = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        for (const legacyKey of LEGACY_KEYS) {
          raw = window.localStorage.getItem(legacyKey);
          if (raw) break;
        }
      }
      if (!raw) return createDefaultSave();

      const parsed = JSON.parse(raw) as Partial<SaveData>;
      if (!parsed || typeof parsed !== "object") {
        this.corruptRecovered = true;
        return createDefaultSave();
      }

      const s = parsed.settings as Partial<UserSettings> | undefined;
      const baseSens =
        typeof s?.cameraSensitivity === "number" && Number.isFinite(s.cameraSensitivity)
          ? clamp(s.cameraSensitivity, 0.35, 2.2)
          : DEFAULT_SETTINGS.cameraSensitivity;

      const settings: UserSettings = {
        quality: isQualityPreset(s?.quality) ? s.quality : DEFAULT_SETTINGS.quality,
        graphics: sanitizeGraphics(s?.graphics),
        cameraSensitivity: baseSens,
        cameraSensitivityX:
          typeof s?.cameraSensitivityX === "number" && Number.isFinite(s.cameraSensitivityX)
            ? clamp(s.cameraSensitivityX, 0.35, 2.4)
            : baseSens,
        cameraSensitivityY:
          typeof s?.cameraSensitivityY === "number" && Number.isFinite(s.cameraSensitivityY)
            ? clamp(s.cameraSensitivityY, 0.35, 2.4)
            : clamp(baseSens * 0.85, 0.35, 2.4),
        invertY: typeof s?.invertY === "boolean" ? s.invertY : DEFAULT_SETTINGS.invertY,
        muted: typeof s?.muted === "boolean" ? s.muted : DEFAULT_SETTINGS.muted,
        volume:
          typeof s?.volume === "number" && Number.isFinite(s.volume)
            ? clamp(s.volume, 0, 1)
            : DEFAULT_SETTINGS.volume,
        hintTextSize: isHintSize(s?.hintTextSize) ? s.hintTextSize : DEFAULT_SETTINGS.hintTextSize,
        hintAssistance: isHintAssistance(s?.hintAssistance)
          ? s.hintAssistance
          : DEFAULT_SETTINGS.hintAssistance,
        companionHints: typeof s?.companionHints === "boolean" ? s.companionHints : true,
        breathAccessibility: isBreathAccessibility(s?.breathAccessibility)
          ? s.breathAccessibility
          : DEFAULT_SETTINGS.breathAccessibility,
        keyBindings: sanitizeKeyBindings(s?.keyBindings),
        mobile: sanitizeMobile(s?.mobile),
      };

      const levels: Record<number, LevelProgress> = {};
      if (parsed.levels && typeof parsed.levels === "object") {
        for (const [k, v] of Object.entries(parsed.levels)) {
          const id = Number(k);
          if (!Number.isInteger(id) || id < 1 || id > 20 || !v || typeof v !== "object") continue;
          const lp = v as Partial<LevelProgress>;
          levels[id] = {
            completed: Boolean(lp.completed),
            bestCoins: typeof lp.bestCoins === "number" ? Math.max(0, Math.floor(lp.bestCoins)) : 0,
            totalCoins: typeof lp.totalCoins === "number" ? Math.max(0, Math.floor(lp.totalCoins)) : 0,
            bestStars: typeof lp.bestStars === "number" ? clamp(Math.floor(lp.bestStars), 0, 3) : 0,
            bestTimeSeconds:
              typeof lp.bestTimeSeconds === "number" && Number.isFinite(lp.bestTimeSeconds)
                ? Math.max(0, lp.bestTimeSeconds)
                : null,
          };
        }
      }

      const unlockedLevel =
        typeof parsed.unlockedLevel === "number" && Number.isInteger(parsed.unlockedLevel)
          ? clamp(parsed.unlockedLevel, 1, 20)
          : 1;

      const mission01 = sanitizeMission01(parsed.mission01);
      const malibanCollection = sanitizeMalibanCollection(parsed.malibanCollection);
      return { version: 3, unlockedLevel, settings, levels, mission01, malibanCollection };
    } catch {
      this.corruptRecovered = true;
      return createDefaultSave();
    }
  }

  private persist(): StorageWriteResult {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      return { ok: true };
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : "Browser storage unavailable or quota exceeded.";
      return { ok: false, error: reason };
    }
  }

  getSettings(): UserSettings {
    return {
      ...this.data.settings,
      graphics: { ...this.data.settings.graphics },
      keyBindings: cloneBindings(this.data.settings.keyBindings),
      mobile: { ...this.data.settings.mobile },
    };
  }

  updateSettings(patch: Partial<UserSettings>): UserSettings {
    this.data.settings = {
      ...this.data.settings,
      ...patch,
      graphics: patch.graphics
        ? { ...this.data.settings.graphics, ...patch.graphics }
        : { ...this.data.settings.graphics },
      keyBindings: patch.keyBindings
        ? cloneBindings(patch.keyBindings)
        : cloneBindings(this.data.settings.keyBindings),
      mobile: patch.mobile
        ? { ...this.data.settings.mobile, ...patch.mobile }
        : { ...this.data.settings.mobile },
    };
    this.persist();
    return this.getSettings();
  }

  resetControlsToDefaults(): UserSettings {
    return this.updateSettings({
      keyBindings: cloneBindings(DEFAULT_KEY_BINDINGS),
      mobile: { ...DEFAULT_MOBILE_SETTINGS },
    });
  }

  hasValidMission01Save(): boolean {
    return this.data.mission01 !== null;
  }

  getMission01Save(): Mission01SaveState | null {
    if (!this.data.mission01) return null;
    return {
      ...this.data.mission01,
      objectives: { ...this.data.mission01.objectives },
      flags: {
        ...this.data.mission01.flags,
        moonbreathMushroomsFound: [...this.data.mission01.flags.moonbreathMushroomsFound],
        lumiReturnBarksSeen: [...this.data.mission01.flags.lumiReturnBarksSeen],
      },
      lastValidSpawn: {
        position: [...this.data.mission01.lastValidSpawn.position] as Vec3Tuple,
        facingY: this.data.mission01.lastValidSpawn.facingY,
      },
    };
  }

  saveMission01State(state: Mission01SaveState): StorageWriteResult {
    this.data.mission01 = {
      ...state,
      objectives: { ...state.objectives },
      flags: {
        ...state.flags,
        moonbreathMushroomsFound: [...state.flags.moonbreathMushroomsFound],
        lumiReturnBarksSeen: [...state.flags.lumiReturnBarksSeen],
      },
      lastValidSpawn: {
        position: [...state.lastValidSpawn.position] as Vec3Tuple,
        facingY: state.lastValidSpawn.facingY,
      },
      updatedAtIso: new Date().toISOString(),
    };
    return this.persist();
  }

  clearMission01Save(): StorageWriteResult {
    this.data.mission01 = null;
    this.data.malibanCollection = createDefaultMalibanCollection();
    return this.persist();
  }

  getMalibanCollection(): MalibanCollectionSaveState {
    const c = this.data.malibanCollection;
    return {
      collectedIds: [...c.collectedIds],
      discoveredProducts: [...c.discoveredProducts],
      lastCollectedId: c.lastCollectedId,
      updatedAtIso: c.updatedAtIso,
    };
  }

  recordMalibanCollected(
    collectibleId: string,
    productId: MalibanProductId,
  ): { added: boolean; newlyDiscoveredProduct: boolean; write: StorageWriteResult; state: MalibanCollectionSaveState } {
    const c = this.data.malibanCollection;
    if (c.collectedIds.includes(collectibleId)) {
      return {
        added: false,
        newlyDiscoveredProduct: false,
        write: { ok: true },
        state: this.getMalibanCollection(),
      };
    }
    c.collectedIds.push(collectibleId);
    const newlyDiscoveredProduct = !c.discoveredProducts.includes(productId);
    if (newlyDiscoveredProduct) {
      c.discoveredProducts.push(productId);
    }
    c.lastCollectedId = collectibleId;
    c.updatedAtIso = new Date().toISOString();
    const write = this.persist();
    return {
      added: true,
      newlyDiscoveredProduct,
      write,
      state: this.getMalibanCollection(),
    };
  }

  clearMalibanCollection(): StorageWriteResult {
    this.data.malibanCollection = createDefaultMalibanCollection();
    return this.persist();
  }

  getLevelProgress(levelId: number): LevelProgress | null {
    return this.data.levels[levelId] ? { ...this.data.levels[levelId] } : null;
  }

  recordCompletion(
    levelId: number,
    coinsCollected: number,
    totalCoins: number,
    stars: number,
    elapsedSeconds: number,
  ): { isNewBest: boolean; progress: LevelProgress } {
    const existing = this.data.levels[levelId];
    const isNewBest =
      !existing ||
      !existing.completed ||
      stars > existing.bestStars ||
      coinsCollected > existing.bestCoins ||
      (existing.bestTimeSeconds !== null && elapsedSeconds < existing.bestTimeSeconds);

    const next: LevelProgress = {
      completed: true,
      bestCoins: Math.max(existing?.bestCoins ?? 0, coinsCollected),
      totalCoins,
      bestStars: Math.max(existing?.bestStars ?? 0, stars),
      bestTimeSeconds:
        existing?.bestTimeSeconds != null
          ? Math.min(existing.bestTimeSeconds, elapsedSeconds)
          : elapsedSeconds,
    };
    this.data.levels[levelId] = next;
    if (levelId >= this.data.unlockedLevel && levelId < 20) {
      this.data.unlockedLevel = levelId + 1;
    }
    this.persist();
    return { isNewBest, progress: { ...next } };
  }
}
