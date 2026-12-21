import type {
  DialogueLine,
  JournalEntry,
  KeyBindings,
  Mission01Flags,
  Mission01SaveState,
  MissionObjectiveState,
  MissionTaskBoard,
  MissionTaskItem,
  MissionTaskSubItem,
  ObjectiveStatus,
  TutorialHint,
  Vec3Tuple,
} from "../types/game";
import { formatKeyCodeLabel } from "../engine/SaveManager";

export const M01_ID = "mission_01_a_new_beginning" as const;

export const OBJ_EXPLORE_VILLAGE = "m01_p01_explore_village";
export const OBJ_SPEAK_ROWAN_MORNING = "m01_p01_speak_rowan_morning";
export const OBJ_INVESTIGATE_VILLAGE_LANTERN = "m01_p01_investigate_village_lantern";
export const OBJ_RESTORE_VILLAGE_LANTERN = "m01_p01_restore_village_lantern";
export const OBJ_INVESTIGATE_MYSTERIOUS_LIGHT = "m01_p01_investigate_light";
export const OBJ_INSPECT_GLIMMER = "m01_p01_inspect_glimmer";
export const OBJ_FOLLOW_GLIMMERS = "m01_p02_follow_glimmers";
export const OBJ_EXAMINE_LANTERN = "m01_p03_examine_lantern";
export const OBJ_RESCUE_FIND_FRAGMENTS = "m01_p03_find_fragments";
export const OBJ_RESCUE_FREE_LUMI = "m01_p04_free_lumi";
export const OBJ_AWAKEN_LUMI = "m01_p04_awaken_lumi";
export const OBJ_RETURN_VILLAGE = "m01_p04_return_village";
export const OBJ_SPEAK_ROWAN = "m01_p05_speak_rowan";
export const OBJ_EXAMINE_MAP = "m01_p06_examine_map";
export const OBJ_ACTIVATE_CHECKPOINT = "m01_p06_activate_checkpoint";

export interface MissionEventResult {
  changed: boolean;
  objectiveUpdated: boolean;
  missionJustCompleted: boolean;
  toast?: string;
}

/** Section 2: Trapped Lumi rescue plea inside the broken ancient lantern. */
export const LUMI_TRAPPED_DIALOGUE: DialogueLine[] = [
  {
    speaker: "Lumi",
    portrait: "lumi",
    text: "Hello? Can you hear me?",
    lumiAnim: "Talk",
  },
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "There's someone inside!",
    lumiAnim: "Hover",
  },
  {
    speaker: "Lumi",
    portrait: "lumi",
    text: "I tried to get out... but the lantern broke when I fell.",
    lumiAnim: "Talk",
  },
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "How can I help you?",
    lumiAnim: "Hover",
  },
  {
    speaker: "Lumi",
    portrait: "lumi",
    text: "Three pieces of its crystal are missing. Without them, I can't open the lantern.",
    lumiAnim: "Talk",
  },
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "Don't worry. I'll find them.",
    lumiAnim: "Excited",
  },
];

/** Section 13: Optional emotional return dialogue after recovering 1st Light Fragment. */
export const LUMI_CHECKIN_1_DIALOGUE: DialogueLine[] = [
  {
    speaker: "Lumi",
    portrait: "lumi",
    text: "You came back!",
    lumiAnim: "Excited",
  },
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "Of course. I said I would.",
    lumiAnim: "Hover",
  },
];

/** Section 13: Optional emotional return dialogue after recovering 2nd Light Fragment. */
export const LUMI_CHECKIN_2_DIALOGUE: DialogueLine[] = [
  {
    speaker: "Lumi",
    portrait: "lumi",
    text: "I thought you might forget about me.",
    lumiAnim: "Talk",
  },
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "Just one more. We'll get you out soon.",
    lumiAnim: "Excited",
  },
];

/** Section 12: Kiro's awe upon surfacing inside the air-filled Hidden Sanctuary cavern. */
export const SANCTUARY_DISCOVERY_DIALOGUE: DialogueLine[] = [
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "Wow... Nobody in the village knows this is here.",
  },
];

/** Section 6: Kiro's reaction as the sanctuary barrier dissolves and the final crystal reveals itself. */
export const SANCTUARY_AWAKENED_DIALOGUE: DialogueLine[] = [
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "Finally... I've found it.",
  },
];

/** Section 8: Emotional return conversation at the Ancient Tree once Kiro brings all 3 Light Fragments. */
export const LUMI_RETURN_ALL_THREE_DIALOGUE: DialogueLine[] = [
  {
    speaker: "Lumi",
    portrait: "lumi",
    text: "I thought you weren't coming back.",
    lumiAnim: "Talk",
  },
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "I made you a promise, remember?",
    lumiAnim: "Hover",
  },
  {
    speaker: "Lumi",
    portrait: "lumi",
    text: "You found them... all three?",
    lumiAnim: "Excited",
  },
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "Let's get you out of there.",
    lumiAnim: "Hover",
  },
];

/** Section 9: Final emotional rescue dialogue when all 3 fragments are installed and Lumi emerges! */
export const LUMI_AWAKENING_DIALOGUE: DialogueLine[] = [
  {
    speaker: "Lumi",
    portrait: "lumi",
    text: "You went all that way... just for me?",
    lumiAnim: "Talk",
  },
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "I promised I'd come back.",
    lumiAnim: "Hover",
  },
  {
    speaker: "Lumi",
    portrait: "lumi",
    text: "Why?",
    lumiAnim: "Talk",
  },
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "Because nobody should be left alone in the dark.",
    lumiAnim: "Hover",
  },
  {
    speaker: "Lumi",
    portrait: "lumi",
    text: "Can I stay with you?",
    lumiAnim: "Talk",
  },
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "Of course.",
    lumiAnim: "Excited",
  },
  {
    speaker: "Lumi",
    portrait: "lumi",
    text: "The brass frame is still cracked, though... maybe someone in your village knows what this lantern is?",
    lumiAnim: "Talk",
  },
];

export const LUMI_TRAPPED_WAITING_BARK: DialogueLine[] = [
  {
    speaker: "Lumi",
    portrait: "lumi",
    text: "I can feel the missing crystal pieces humming out past the clearing — west by the deep pond, east beneath the whispering trees, and high up the northern hillside.",
    lumiAnim: "Talk",
  },
];

/** Section 10: Short optional non-interruptive conversations as Kiro & Lumi return to Willowbrook. */
export const LUMI_RETURN_CURIOSITY_BARKS: Record<string, string> = {
  bark_trees: "Lumi: \"Look how tall these woodland trees are! The leaves glow softly in the twilight mist.\"",
  bark_creek: "Lumi: \"What's that sound?\" — Kiro: \"The river.\" — Lumi: \"It's beautiful.\"",
  bark_butterflies: "Lumi: \"Are those floating petals? Oh—butterflies! Everything out here feels so alive.\"",
  bark_lumora: "Lumi: \"I remember something...\" — Kiro: \"What is it?\" — Lumi: \"Lumora.\" — Kiro: \"Let's ask Elder Rowan!\"",
};

export const ELDER_ROWAN_DIALOGUE: DialogueLine[] = [
  {
    speaker: "Elder Rowan",
    portrait: "rowan",
    text: "Morning, Kiro! Wait now—what is that gentle blue light hovering right beside your shoulder?",
    rowanAnim: "Wave",
    lumiAnim: "Excited",
  },
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "This is Lumi! We found this damaged lantern beneath the Ancient Tree in the north woods. Lumi only remembers one word: Lumora.",
    rowanAnim: "Idle",
    lumiAnim: "Hover",
  },
  {
    speaker: "Elder Rowan",
    portrait: "rowan",
    text: "Set the lantern gently on my table... ah, that carved Guardian Emblem. I have not seen its like in many quiet seasons.",
    rowanAnim: "Interact",
    lumiAnim: "Hover",
  },
  {
    speaker: "Elder Rowan",
    portrait: "rowan",
    text: "The old lights have been quiet for years. Perhaps yours is asking for help.",
    rowanAnim: "Talk",
    lumiAnim: "Talk",
  },
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "Where should we look first?",
    rowanAnim: "Idle",
    lumiAnim: "Hover",
  },
  {
    speaker: "Elder Rowan",
    portrait: "rowan",
    text: "Study my old regional map here on the porch table. The southwestern river bridge leads out toward the valley beyond—though the last flood washed out its center. And before you go, awaken the Village Square Lightstone so your journey is safely anchored.",
    rowanAnim: "Talk",
    lumiAnim: "Excited",
  },
];

export const ROWAN_MORNING_DIALOGUE: DialogueLine[] = [
  {
    speaker: "Elder Rowan",
    portrait: "rowan",
    text: "Good morning, Kiro. You're up early—did you see a strange flicker over the northern ridge just now?",
    rowanAnim: "Wave",
  },
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "I saw something blue fall behind the trees. The whole village feels different this morning.",
    rowanAnim: "Idle",
  },
  {
    speaker: "Elder Rowan",
    portrait: "rowan",
    text: "The valley has been unusually quiet since the storm, Kiro. Even some of our old lanterns have stopped burning.",
    rowanAnim: "Talk",
  },
  {
    speaker: "Elder Rowan",
    portrait: "rowan",
    text: "Our square lantern beside the old well went dark last night. Would you take a look at it for me before you wander too far?",
    rowanAnim: "Interact",
  },
];

export const ROWAN_LANTERN_REMINDER_BARK: DialogueLine[] = [
  {
    speaker: "Elder Rowan",
    portrait: "rowan",
    text: "Take a look at the darkened street lantern beside the stone well in the square, Kiro. The wind may have shaken something loose.",
    rowanAnim: "Talk",
  },
];

export const ROWAN_REFLECTOR_HINT_BARK: DialogueLine[] = [
  {
    speaker: "Elder Rowan",
    portrait: "rowan",
    text: "If the storm blew the lantern's brass reflector cap away, check near the well or the tipped crate in the square—it can't have rolled far.",
    rowanAnim: "Talk",
  },
];

export const ROWAN_LANTERN_RESTORED_DIALOGUE: DialogueLine[] = [
  {
    speaker: "Elder Rowan",
    portrait: "rowan",
    text: "There it is—warm as ever! Thank you, Kiro. Even a little light can make someone feel less alone.",
    rowanAnim: "Wave",
  },
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "Wait... did you hear that? A soft chime came from beyond the northern cottages!",
    rowanAnim: "Idle",
  },
];

export const KIRO_GLIMMER_DISCOVERY_DIALOGUE: DialogueLine[] = [
  {
    speaker: "Kiro",
    portrait: "kiro",
    text: "Is someone there?",
  },
];

export const ROWAN_EARLY_BARK: DialogueLine[] = [
  {
    speaker: "Elder Rowan",
    portrait: "rowan",
    text: "The square feels much warmer with that lantern burning again. If you hear that faint chime beyond the northern cottages, go carefully, Kiro.",
    rowanAnim: "Wave",
  },
];

export const ROWAN_AFTER_DIALOGUE_MAP_REMINDER: DialogueLine[] = [
  {
    speaker: "Elder Rowan",
    portrait: "rowan",
    text: "Go ahead and examine the old regional map right here on my porch table, Kiro. You'll want to mark the valley roads in your journal.",
    rowanAnim: "Interact",
  },
];

export const ROWAN_AFTER_MAP_CHECKPOINT_REMINDER: DialogueLine[] = [
  {
    speaker: "Elder Rowan",
    portrait: "rowan",
    text: "Step over to the Village Square Lightstone and awaken it, Kiro. Every true traveler sets a safe anchor before heading toward the damaged river bridge.",
    rowanAnim: "Talk",
  },
];

export const ROWAN_POST_MISSION_BARK: DialogueLine[] = [
  {
    speaker: "Elder Rowan",
    portrait: "rowan",
    text: "Look after Lumi, Kiro. You can open your Regional Map anytime, and visit the damaged river bridge down the southwest lane whenever you're ready to see where the road leads next.",
    rowanAnim: "Wave",
  },
];

export function createDefaultMission01Flags(): Mission01Flags {
  return {
    openingCinematicSeen: true,
    enteredVillageSquare: false,
    visitedOverlook: false,
    rowanMorningSpoken: false,
    villageLanternInvestigated: false,
    villageReflectorFound: false,
    villageLanternRestored: false,
    glimmerDiscovered: false,
    glimmerInspected: false,
    part01Complete: false,
    trailLandmark1Reached: false,
    trailObstaclePassed: false,
    clearingEntered: false,
    lanternShellExamined: false,
    lanternPulseTriggered: false,
    lumiRescueRequested: false,
    pondLightstoneActivated: false,
    moonbreathStoneInspected: false,
    moonbreathMushroomsFound: [],
    moonbreathStoneActivated: false,
    sanctuaryPassageDiscovered: false,
    sanctuaryDiscovered: false,
    sanctuaryLightstoneActivated: false,
    sanctuaryPedestalDiscovered: false,
    sanctuaryMechanismExamined: false,
    sanctuaryConduit1Active: false,
    sanctuaryCluesFound: [],
    sanctuaryConduit2Active: false,
    sanctuaryConduit3Active: false,
    sanctuaryAwakened: false,
    sanctuaryPuzzleSolved: false,
    sanctuaryShortcutUnlocked: false,
    fragmentSanctuaryFound: false,
    fragmentPondFound: false,
    groveObstructionCleared: false,
    fragmentGroveFound: false,
    shrineSolved: false,
    fragmentShrineFound: false,
    lumiCheckIn1Seen: false,
    lumiCheckIn2Seen: false,
    lumiReturnAllThreeDialogueSeen: false,
    fragmentsPlacedCount: 0,
    lumiAwakened: false,
    lumiCompanionActive: false,
    lumiReturnBarksSeen: [],
    returnedToVillage: false,
    rowanSpoken: false,
    mapExamined: false,
    journalUnlocked: false,
    officialCheckpointActivated: false,
    mission01Complete: false,
    bridgeVisited: false,
    tutorialDismissed: false,
  };
}

/**
 * Complete, strictly prerequisite-guarded, idempotent Mission 01 State Machine (Parts 01–06).
 * Enforces canonical story order from "Welcome to Willowbrook" through "The Journey Begins".
 */
export class MissionStateMachine {
  private readonly objectives: MissionObjectiveState[];
  private flags: Mission01Flags;
  private activePart = 1;
  private activeLightstoneId = "ls_willowbrook_outskirts";
  private lastValidSpawn: { position: Vec3Tuple; facingY: number };
  private playTimeSeconds = 0;

  constructor(defaultSpawn: { position: Vec3Tuple; facingY: number }, saved?: Mission01SaveState | null) {
    this.objectives = [
      {
        id: OBJ_EXPLORE_VILLAGE,
        title: "Explore Willowbrook",
        detail: "Stroll along the dawn village lane into Willowbrook Square and take in the quiet valley.",
        status: "active",
      },
      {
        id: OBJ_SPEAK_ROWAN_MORNING,
        title: "Speak with Elder Rowan",
        detail: "Visit Elder Rowan on his cottage porch past the windmill on the west side of the lane.",
        status: "available",
      },
      {
        id: OBJ_INVESTIGATE_VILLAGE_LANTERN,
        title: "Investigate the extinguished lantern",
        detail: "Examine the darkened village street lantern beside the old stone well in Willowbrook Square.",
        status: "available",
      },
      {
        id: OBJ_RESTORE_VILLAGE_LANTERN,
        title: "Restore the village lantern",
        detail: "Find the storm-blown brass reflector cap near the well and fit it back onto the darkened lantern.",
        status: "available",
      },
      {
        id: OBJ_INVESTIGATE_MYSTERIOUS_LIGHT,
        title: "Investigate the mysterious light",
        detail: "Follow the faint turquoise chime and soft blue glow beyond the northernmost cottage.",
        status: "available",
      },
      {
        id: OBJ_INSPECT_GLIMMER,
        title: "Discover the first blue glimmer",
        detail: "Approach the pulsing pale-blue light at the woodland entrance and inspect it.",
        status: "available",
      },
      {
        id: OBJ_FOLLOW_GLIMMERS,
        title: "Follow the blue glimmers",
        detail: "Follow the floating blue glimmers up the woodland trail into the Ancient Tree Clearing.",
        status: "available",
      },
      {
        id: OBJ_EXAMINE_LANTERN,
        title: "Examine the damaged lantern",
        detail: "Inspect the broken ancient lantern nestled beneath the roots of the Ancient Tree.",
        status: "available",
      },
      {
        id: OBJ_RESCUE_FIND_FRAGMENTS,
        title: "Find the three lost Light Fragments (0/3)",
        detail: "Search The Silent Pond (west), The Whispering Grove (east), and The Forgotten Shrine (north hillside) in any order.",
        status: "available",
      },
      {
        id: OBJ_RESCUE_FREE_LUMI,
        title: "Restore the lantern & free Lumi",
        detail: "Return to the Ancient Tree Clearing and place the missing crystal fragments into the damaged lantern.",
        status: "available",
      },
      {
        id: OBJ_RETURN_VILLAGE,
        title: "Return to Willowbrook with Lumi",
        detail: "Follow the woodland trail back down to Willowbrook with Lumi at your side.",
        status: "available",
      },
      {
        id: OBJ_SPEAK_ROWAN,
        title: "Speak with Elder Rowan",
        detail: "Find Elder Rowan by his cottage porch on the west side of the northern village lane.",
        status: "available",
      },
      {
        id: OBJ_EXAMINE_MAP,
        title: "Examine the old regional map",
        detail: "Inspect the unrolled regional map on Elder Rowan's porch table.",
        status: "available",
      },
      {
        id: OBJ_ACTIVATE_CHECKPOINT,
        title: "Activate the Village Lightstone",
        detail: "Awaken the A Plus TV Lightstone in Willowbrook Square to anchor your journey.",
        status: "available",
      },
    ];

    this.flags = createDefaultMission01Flags();
    this.lastValidSpawn = {
      position: [...defaultSpawn.position] as Vec3Tuple,
      facingY: defaultSpawn.facingY,
    };

    if (saved) {
      this.hydrateFromSave(saved);
    }
    this.reconcileObjectivesAndPart();
  }

  private hydrateFromSave(saved: Mission01SaveState): void {
    this.activeLightstoneId = saved.activeLightstoneId;
    this.playTimeSeconds = saved.playTimeSeconds;
    this.lastValidSpawn = {
      position: [...saved.lastValidSpawn.position] as Vec3Tuple,
      facingY: saved.lastValidSpawn.facingY,
    };
    this.flags = {
      ...createDefaultMission01Flags(),
      ...saved.flags,
      moonbreathMushroomsFound: [...(saved.flags.moonbreathMushroomsFound ?? [])],
      sanctuaryCluesFound: [...(saved.flags.sanctuaryCluesFound ?? [])],
      lumiReturnBarksSeen: [...(saved.flags.lumiReturnBarksSeen ?? [])],
    };
    this.enforceCausalFlagIntegrity();
  }

  private enforceCausalFlagIntegrity(): void {
    const f = this.flags;
    if (f.mission01Complete) f.officialCheckpointActivated = true;
    if (f.officialCheckpointActivated) f.mapExamined = true;
    if (f.mapExamined) {
      f.journalUnlocked = true;
      f.rowanSpoken = true;
    }
    if (f.rowanSpoken) f.returnedToVillage = true;
    if (f.returnedToVillage) f.lumiAwakened = true;
    if (f.lumiAwakened) {
      f.lumiCompanionActive = true;
      f.lumiRescueRequested = true;
      f.lumiReturnAllThreeDialogueSeen = true;
      f.lanternPulseTriggered = true;
      f.fragmentSanctuaryFound = true;
      f.fragmentPondFound = true;
      f.fragmentGroveFound = true;
      f.fragmentShrineFound = true;
      f.groveObstructionCleared = true;
      f.shrineSolved = true;
      f.moonbreathStoneActivated = true;
      f.moonbreathStoneInspected = true;
      f.moonbreathMushroomsFound = ["mb_tree", "mb_waterfall", "mb_alcove"];
      f.sanctuaryPassageDiscovered = true;
      f.sanctuaryDiscovered = true;
      f.sanctuaryPedestalDiscovered = true;
      f.sanctuaryMechanismExamined = true;
      f.sanctuaryConduit1Active = true;
      f.sanctuaryCluesFound = ["sanc_clue_1", "sanc_clue_2", "sanc_clue_3"];
      f.sanctuaryConduit2Active = true;
      f.sanctuaryConduit3Active = true;
      f.sanctuaryAwakened = true;
      f.sanctuaryPuzzleSolved = true;
      f.sanctuaryShortcutUnlocked = true;
      f.fragmentsPlacedCount = 3;
    }
    if (f.fragmentSanctuaryFound || f.fragmentPondFound) {
      f.fragmentSanctuaryFound = true;
      f.fragmentPondFound = true;
      f.sanctuaryAwakened = true;
      f.sanctuaryShortcutUnlocked = true;
      f.sanctuaryPuzzleSolved = true;
      f.sanctuaryConduit1Active = true;
      f.sanctuaryConduit2Active = true;
      f.sanctuaryConduit3Active = true;
      f.sanctuaryPedestalDiscovered = true;
      f.sanctuaryMechanismExamined = true;
      f.sanctuaryDiscovered = true;
      f.sanctuaryPassageDiscovered = true;
      f.moonbreathStoneActivated = true;
      f.lumiRescueRequested = true;
    }
    // Safe migration for pre-Sanctuary-Awakens saves that solved the earlier 3-seal puzzle!
    if (f.sanctuaryPuzzleSolved && !f.sanctuaryConduit2Active) {
      f.sanctuaryConduit2Active = true;
      f.sanctuaryCluesFound = ["sanc_clue_1", "sanc_clue_2", "sanc_clue_3"];
      if (!f.sanctuaryConduit1Active && !f.sanctuaryConduit3Active && f.fragmentGroveFound && f.fragmentShrineFound) {
        f.sanctuaryConduit1Active = true;
        f.sanctuaryConduit3Active = true;
        f.sanctuaryAwakened = true;
      }
    }
    if (f.sanctuaryConduit1Active && f.sanctuaryConduit2Active && f.sanctuaryConduit3Active) {
      f.sanctuaryAwakened = true;
      f.sanctuaryPuzzleSolved = true;
    }
    if (f.sanctuaryAwakened) {
      f.sanctuaryConduit1Active = true;
      f.sanctuaryConduit2Active = true;
      f.sanctuaryConduit3Active = true;
      f.sanctuaryPedestalDiscovered = true;
      f.sanctuaryMechanismExamined = true;
      f.sanctuaryDiscovered = true;
      f.sanctuaryPassageDiscovered = true;
    }
    if (f.sanctuaryConduit2Active) {
      f.sanctuaryPuzzleSolved = true;
    }
    if (f.sanctuaryMechanismExamined) {
      f.sanctuaryPedestalDiscovered = true;
    }
    if (f.fragmentGroveFound) {
      f.groveObstructionCleared = true;
      f.lumiRescueRequested = true;
    }
    if (f.fragmentShrineFound) {
      f.shrineSolved = true;
      f.lumiRescueRequested = true;
    }
    if (f.moonbreathStoneActivated) {
      f.moonbreathStoneInspected = true;
      f.moonbreathMushroomsFound = ["mb_tree", "mb_waterfall", "mb_alcove"];
    }
    if (f.lumiRescueRequested) f.lanternPulseTriggered = true;
    if (f.lanternPulseTriggered) f.lanternShellExamined = true;
    if (f.lanternShellExamined) f.clearingEntered = true;
    if (f.clearingEntered) f.glimmerInspected = true;
    if (f.glimmerInspected) {
      f.glimmerDiscovered = true;
      f.part01Complete = true;
    }
    if (f.glimmerDiscovered) {
      f.villageLanternRestored = true;
    }
    if (f.villageLanternRestored) {
      f.villageReflectorFound = true;
      f.villageLanternInvestigated = true;
      f.rowanMorningSpoken = true;
      f.enteredVillageSquare = true;
      f.openingCinematicSeen = true;
    }
    if (f.villageReflectorFound) {
      f.villageLanternInvestigated = true;
      f.rowanMorningSpoken = true;
      f.enteredVillageSquare = true;
      f.openingCinematicSeen = true;
    }
    if (f.villageLanternInvestigated) {
      f.rowanMorningSpoken = true;
      f.enteredVillageSquare = true;
      f.openingCinematicSeen = true;
    }
    if (f.rowanMorningSpoken) {
      f.enteredVillageSquare = true;
      f.openingCinematicSeen = true;
    }
  }

  private reconcileObjectivesAndPart(): void {
    const f = this.flags;
    const set = (id: string, status: ObjectiveStatus) => {
      const o = this.objectives.find((item) => item.id === id);
      if (o) o.status = status;
    };

    for (const o of this.objectives) o.status = "available";

    if (!f.enteredVillageSquare && !f.rowanMorningSpoken) {
      set(OBJ_EXPLORE_VILLAGE, "active");
      this.activePart = 1;
      return;
    }
    set(OBJ_EXPLORE_VILLAGE, "complete");

    if (!f.rowanMorningSpoken) {
      set(OBJ_SPEAK_ROWAN_MORNING, "active");
      this.activePart = 1;
      return;
    }
    set(OBJ_SPEAK_ROWAN_MORNING, "complete");

    if (!f.villageLanternInvestigated) {
      set(OBJ_INVESTIGATE_VILLAGE_LANTERN, "active");
      this.activePart = 1;
      return;
    }
    set(OBJ_INVESTIGATE_VILLAGE_LANTERN, "complete");

    if (!f.villageLanternRestored) {
      const restoreObj = this.objectives.find((item) => item.id === OBJ_RESTORE_VILLAGE_LANTERN);
      if (restoreObj) {
        restoreObj.detail = f.villageReflectorFound
          ? "Return to the darkened square lantern beside the well and fit the brass reflector cap."
          : "Find the storm-blown brass reflector cap near the well and fit it back onto the darkened lantern.";
      }
      set(OBJ_RESTORE_VILLAGE_LANTERN, "active");
      this.activePart = 1;
      return;
    }
    set(OBJ_RESTORE_VILLAGE_LANTERN, "complete");

    if (!f.glimmerDiscovered) {
      set(OBJ_INVESTIGATE_MYSTERIOUS_LIGHT, "active");
      this.activePart = 1;
      return;
    }
    set(OBJ_INVESTIGATE_MYSTERIOUS_LIGHT, "complete");

    if (!f.glimmerInspected) {
      set(OBJ_INSPECT_GLIMMER, "active");
      this.activePart = 1;
      return;
    }
    set(OBJ_INSPECT_GLIMMER, "complete");

    if (!f.clearingEntered) {
      set(OBJ_FOLLOW_GLIMMERS, "active");
      this.activePart = 2;
      return;
    }
    set(OBJ_FOLLOW_GLIMMERS, "complete");

    if (!f.lumiRescueRequested) {
      set(OBJ_EXAMINE_LANTERN, "active");
      this.activePart = 3;
      return;
    }
    set(OBJ_EXAMINE_LANTERN, "complete");

    const foundCount = this.getFragmentsFoundCount();
    const conduitCount = this.getSanctuaryConduitsCount();
    const fragObj = this.objectives.find((item) => item.id === OBJ_RESCUE_FIND_FRAGMENTS);
    if (fragObj) {
      const surfaceDone = f.fragmentGroveFound && f.fragmentShrineFound;
      if (f.fragmentSanctuaryFound && surfaceDone) {
        fragObj.title = "Return to the Ancient Tree.";
        fragObj.detail = "Bring all three glowing Light Fragments back to Lumi's broken lantern beneath the Ancient Tree.";
      } else if (f.sanctuaryAwakened && !f.fragmentSanctuaryFound) {
        fragObj.title = "Retrieve the final Light Fragment.";
        fragObj.detail = "The protective barrier has dissolved — step up to the glowing central pedestal and claim the final Light Fragment.";
      } else if (f.sanctuaryDiscovered && !f.fragmentSanctuaryFound) {
        if (!f.sanctuaryPedestalDiscovered) {
          fragObj.title = "Discover the source of the ancient light.";
          fragObj.detail = "Explore the luminous underground cavern across the stone bridge or mossy stepping stones.";
        } else if (!f.sanctuaryMechanismExamined && conduitCount === 0) {
          fragObj.title = "Examine the ancient sanctuary pedestal.";
          fragObj.detail = "Inspect the transparent magical barrier guarding the final Light Fragment at the center of the cavern.";
        } else {
          fragObj.title = `Restore the three ancient connections (${conduitCount}/3)`;
          const pending: string[] = [];
          if (!f.sanctuaryConduit1Active) pending.push("Cross the Crystal Stream (south)");
          if (!f.sanctuaryConduit2Active) pending.push("Align the Forgotten Symbols (north)");
          if (!f.sanctuaryConduit3Active) {
            pending.push(
              surfaceDone
                ? "Reconnect the Light with your 2 fragments (west)"
                : "Recover both woodland fragments for the West Conduit",
            );
          }
          fragObj.detail =
            pending.length > 0
              ? `Remaining conduits: ${pending.join(" · ")}.`
              : "All three ancient conduits are resonating!";
        }
      } else if (f.sanctuaryPassageDiscovered && !f.sanctuaryDiscovered) {
        fragObj.title = "Explore the underwater passage.";
        fragObj.detail = f.moonbreathStoneActivated
          ? "Follow the glowing turquoise crystals, ancient stone markings, and Moonfish through the curved underwater cave tunnel."
          : "Activate the Moonbreath Stone near the Silent Pond (3 glowing Moonbreath Mushrooms) to safely explore the underwater cave tunnel.";
      } else if (surfaceDone && !f.fragmentSanctuaryFound) {
        fragObj.title = f.moonbreathStoneActivated
          ? "Locate the hidden underwater passage"
          : "Awaken Moonbreath at the Silent Pond";
        fragObj.detail = f.moonbreathStoneActivated
          ? "Dive deep beneath the Silent Pond and follow the rare Moonfish and rising bubbles to the hidden cave entrance."
          : `Examine the carved Moonbreath Stone beside the Silent Pond and gather 3 Moonbreath Mushrooms (${f.moonbreathMushroomsFound.length}/3).`;
      } else {
        fragObj.title = `Recover the lost Light Fragments (${foundCount}/3)`;
        const remaining: string[] = [];
        if (!f.fragmentGroveFound) remaining.push("The Whispering Grove (east)");
        if (!f.fragmentShrineFound) remaining.push("The Forgotten Shrine (north hillside)");
        if (!f.fragmentSanctuaryFound) remaining.push("The Hidden Sanctuary beneath The Silent Pond (west)");
        fragObj.detail = `Explore ${remaining.join(" · ")}. Recover the two woodland fragments in any order, then unlock the deep sanctuary beneath the pond.`;
      }
    }

    if (foundCount < 3) {
      set(OBJ_RESCUE_FIND_FRAGMENTS, "active");
      this.activePart = 3;
      return;
    }
    set(OBJ_RESCUE_FIND_FRAGMENTS, "complete");

    if (!f.lumiAwakened) {
      const freeObj = this.objectives.find((item) => item.id === OBJ_RESCUE_FREE_LUMI);
      if (freeObj) {
        freeObj.title =
          f.fragmentsPlacedCount > 0
            ? `Restore the lantern & free Lumi (${f.fragmentsPlacedCount}/3)`
            : "Return to the Ancient Tree.";
        freeObj.detail =
          f.fragmentsPlacedCount > 0
            ? `Install the remaining crystal pieces into the broken lantern (${f.fragmentsPlacedCount}/3 installed) to free Lumi.`
            : "Return to the damaged ancient lantern beneath the Ancient Tree (via the unlocked stone passage or tunnel) to free Lumi.";
      }
      set(OBJ_RESCUE_FREE_LUMI, "active");
      this.activePart = 4;
      return;
    }
    set(OBJ_RESCUE_FREE_LUMI, "complete");

    if (!f.returnedToVillage) {
      set(OBJ_RETURN_VILLAGE, "active");
      this.activePart = 4;
      return;
    }
    set(OBJ_RETURN_VILLAGE, "complete");

    if (!f.rowanSpoken) {
      set(OBJ_SPEAK_ROWAN, "active");
      this.activePart = 5;
      return;
    }
    set(OBJ_SPEAK_ROWAN, "complete");

    if (!f.mapExamined) {
      set(OBJ_EXAMINE_MAP, "active");
      this.activePart = 6;
      return;
    }
    set(OBJ_EXAMINE_MAP, "complete");

    if (!f.officialCheckpointActivated) {
      set(OBJ_ACTIVATE_CHECKPOINT, "active");
      this.activePart = 6;
      return;
    }
    set(OBJ_ACTIVATE_CHECKPOINT, "complete");
    this.activePart = 6;
  }

  private noop(): MissionEventResult {
    return { changed: false, objectiveUpdated: false, missionJustCompleted: false };
  }

  addPlayTime(dt: number): void {
    if (dt > 0 && dt < 1) {
      this.playTimeSeconds += dt;
    }
  }

  getActivePart(): number {
    return this.activePart;
  }

  getFlags(): Mission01Flags {
    return {
      ...this.flags,
      moonbreathMushroomsFound: [...this.flags.moonbreathMushroomsFound],
      sanctuaryCluesFound: [...this.flags.sanctuaryCluesFound],
      lumiReturnBarksSeen: [...this.flags.lumiReturnBarksSeen],
    };
  }

  getSanctuaryConduitsCount(): number {
    return (
      (this.flags.sanctuaryConduit1Active ? 1 : 0) +
      (this.flags.sanctuaryConduit2Active ? 1 : 0) +
      (this.flags.sanctuaryConduit3Active ? 1 : 0)
    );
  }

  getFragmentsFoundCount(): number {
    return (
      (this.flags.fragmentSanctuaryFound || this.flags.fragmentPondFound ? 1 : 0) +
      (this.flags.fragmentGroveFound ? 1 : 0) +
      (this.flags.fragmentShrineFound ? 1 : 0)
    );
  }

  hasSurfaceFragments(): boolean {
    return this.flags.fragmentGroveFound && this.flags.fragmentShrineFound;
  }

  getObjectives(): MissionObjectiveState[] {
    return this.objectives.map((o) => ({ ...o }));
  }

  getActiveObjective(): MissionObjectiveState {
    if (this.flags.mission01Complete) {
      return {
        id: "m01_free_explore",
        title: "Mission 01 Complete · Explore Willowbrook",
        detail: "Visit the damaged southwestern river bridge or explore Willowbrook with Lumi.",
        status: "complete",
      };
    }
    const active = this.objectives.find((o) => o.status === "active");
    if (active) return { ...active };
    return { ...this.objectives[this.objectives.length - 1] };
  }

  getActiveLightstoneId(): string {
    return this.activeLightstoneId;
  }

  getLastValidSpawn(): { position: Vec3Tuple; facingY: number } {
    return {
      position: [...this.lastValidSpawn.position] as Vec3Tuple,
      facingY: this.lastValidSpawn.facingY,
    };
  }

  updateLastValidSpawn(position: Vec3Tuple, facingY: number, lightstoneId?: string): void {
    this.lastValidSpawn = {
      position: [position[0], position[1], position[2]],
      facingY,
    };
    if (lightstoneId) {
      this.activeLightstoneId = lightstoneId;
    }
  }

  // --- Part 01 ("The Morning the Light Changed") Events ---
  markOpeningCinematicSeen(): MissionEventResult {
    if (this.flags.openingCinematicSeen) return this.noop();
    this.flags.openingCinematicSeen = true;
    return { changed: true, objectiveUpdated: false, missionJustCompleted: false };
  }

  markEnteredVillageSquare(): MissionEventResult {
    if (this.flags.enteredVillageSquare) return this.noop();
    this.flags.enteredVillageSquare = true;
    const prevPartObj = this.getActiveObjective().id;
    this.reconcileObjectivesAndPart();
    const nextObj = this.getActiveObjective().id;
    return {
      changed: true,
      objectiveUpdated: prevPartObj !== nextObj,
      missionJustCompleted: false,
      toast: !this.flags.rowanMorningSpoken
        ? "Willowbrook Square is quiet after the storm — Elder Rowan is by his northern porch."
        : undefined,
    };
  }

  markVisitedOverlook(): MissionEventResult {
    if (this.flags.visitedOverlook) return this.noop();
    this.flags.visitedOverlook = true;
    return {
      changed: true,
      objectiveUpdated: false,
      missionJustCompleted: false,
      toast: "Eastern Meadow Overlook discovered",
    };
  }

  canCompleteRowanMorning(): boolean {
    return !this.flags.rowanMorningSpoken && !this.flags.lumiAwakened;
  }

  completeRowanMorningConversation(): MissionEventResult {
    if (this.flags.rowanMorningSpoken) return this.noop();
    this.flags.openingCinematicSeen = true;
    this.flags.enteredVillageSquare = true;
    this.flags.rowanMorningSpoken = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "Check the darkened village lantern beside the stone well in the square.",
    };
  }

  completeVillageLanternInvestigation(): MissionEventResult {
    if (!this.flags.rowanMorningSpoken || this.flags.villageLanternInvestigated) return this.noop();
    this.flags.villageLanternInvestigated = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "Storm twigs jam the hood, and the brass reflector cap rolled toward the well.",
    };
  }

  collectVillageReflector(): MissionEventResult {
    if (!this.flags.villageLanternInvestigated || this.flags.villageReflectorFound) return this.noop();
    this.flags.villageReflectorFound = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "Found the brass reflector cap! Return to the darkened square lantern to restore it.",
    };
  }

  completeVillageLanternRestoration(): MissionEventResult {
    if (!this.flags.villageReflectorFound || this.flags.villageLanternRestored) return this.noop();
    this.flags.villageLanternRestored = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "The village lantern glows warmly again!",
    };
  }

  markGlimmerDiscovered(): MissionEventResult {
    if (!this.flags.villageLanternRestored || this.flags.glimmerDiscovered) return this.noop();
    this.flags.glimmerDiscovered = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "A soft turquoise light hovers just beyond the northernmost cottage...",
    };
  }

  tryInspectFirstGlimmer(inRange: boolean): MissionEventResult {
    if (!inRange || !this.flags.villageLanternRestored || !this.flags.glimmerDiscovered) {
      return this.noop();
    }
    if (this.flags.glimmerInspected) {
      return {
        changed: false,
        objectiveUpdated: false,
        missionJustCompleted: false,
        toast: "The guiding blue trail winds northward into the woods.",
      };
    }
    this.flags.glimmerInspected = true;
    this.flags.part01Complete = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "The pale light pulses and drifts northward into the woodland trail!",
    };
  }

  // --- Part 02 Events ---
  markTrailLandmark1(): MissionEventResult {
    if (!this.flags.glimmerInspected || this.flags.trailLandmark1Reached) return this.noop();
    this.flags.trailLandmark1Reached = true;
    return {
      changed: true,
      objectiveUpdated: false,
      missionJustCompleted: false,
      toast: "The blue light drifts deeper across the woodland creek...",
    };
  }

  markTrailObstaclePassed(): MissionEventResult {
    if (!this.flags.glimmerInspected || this.flags.trailObstaclePassed) return this.noop();
    this.flags.trailObstaclePassed = true;
    return { changed: true, objectiveUpdated: false, missionJustCompleted: false };
  }

  markClearingEntered(): MissionEventResult {
    if (!this.flags.glimmerInspected || this.flags.clearingEntered) return this.noop();
    this.flags.clearingEntered = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "You found a quiet clearing beneath a towering Ancient Tree...",
    };
  }

  // --- Part 03 Events (Trapped Lumi Rescue Request + 3 Any-Order Fragments!) ---
  canInspectLantern(): boolean {
    return this.flags.clearingEntered && !this.flags.lumiAwakened;
  }

  tryExamineLanternShell(): MissionEventResult {
    if (!this.flags.clearingEntered) return this.noop();
    if (this.flags.lanternShellExamined) return this.noop();
    this.flags.lanternShellExamined = true;
    return {
      changed: true,
      objectiveUpdated: false,
      missionJustCompleted: false,
      toast: "An ancient Guardian Emblem is etched into the cracked brass shell — a tiny blue voice calls from inside!",
    };
  }

  tryTouchLanternCrystal(): MissionEventResult {
    if (!this.flags.clearingEntered || !this.flags.lanternShellExamined) return this.noop();
    if (this.flags.lanternPulseTriggered) return this.noop();
    this.flags.lanternPulseTriggered = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: false,
      missionJustCompleted: false,
      toast: "A trembling blue spark answers from inside the broken lantern!",
    };
  }

  completeLumiRescueRequest(): MissionEventResult {
    if (!this.flags.clearingEntered || this.flags.lumiRescueRequested) return this.noop();
    this.flags.lanternShellExamined = true;
    this.flags.lanternPulseTriggered = true;
    this.flags.lumiRescueRequested = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "Rescue Objective: Find all 3 lost Light Fragments across the Pond, Grove, and Shrine!",
    };
  }

  markPondLightstoneActivated(): MissionEventResult {
    if (this.flags.pondLightstoneActivated) return this.noop();
    this.flags.pondLightstoneActivated = true;
    return {
      changed: true,
      objectiveUpdated: false,
      missionJustCompleted: false,
      toast: "Silent Pond A Plus TV Lightstone awakened!",
    };
  }

  markMoonbreathStoneInspected(): MissionEventResult {
    if (this.flags.moonbreathStoneInspected) return this.noop();
    this.flags.moonbreathStoneInspected = true;
    return {
      changed: true,
      objectiveUpdated: false,
      missionJustCompleted: false,
      toast: "Carved clue: Gather 3 glowing Moonbreath Mushrooms around the Silent Pond to activate underwater protection.",
    };
  }

  collectMoonbreathMushroom(id: string, label: string): MissionEventResult {
    if (this.flags.moonbreathMushroomsFound.includes(id)) return this.noop();
    this.flags.moonbreathMushroomsFound = [...this.flags.moonbreathMushroomsFound, id];
    const count = this.flags.moonbreathMushroomsFound.length;
    return {
      changed: true,
      objectiveUpdated: false,
      missionJustCompleted: false,
      toast:
        count >= 3
          ? `Gathered ${label} (3/3)! Return to the carved Moonbreath Stone on the north shore.`
          : `Gathered ${label} (${count}/3 Moonbreath Mushrooms).`,
    };
  }

  activateMoonbreathStone(): MissionEventResult {
    if (this.flags.moonbreathMushroomsFound.length < 3) return this.noop();
    if (this.flags.moonbreathStoneActivated) {
      return {
        changed: false,
        objectiveUpdated: false,
        missionJustCompleted: false,
        toast: "Moonbreath protection refreshed (120 seconds underwater shield).",
      };
    }
    this.flags.moonbreathStoneInspected = true;
    this.flags.moonbreathStoneActivated = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "Moonbreath Stone awakened! You now carry 120s of underwater protection — dive deep to locate the hidden passage!",
    };
  }

  markSanctuaryPassageDiscovered(): MissionEventResult {
    if (this.flags.sanctuaryPassageDiscovered) return this.noop();
    this.flags.sanctuaryPassageDiscovered = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "Explore the underwater passage — follow the glowing turquoise crystals and Moonfish!",
    };
  }

  markSanctuaryDiscovered(): MissionEventResult {
    if (this.flags.sanctuaryDiscovered) return this.noop();
    this.flags.sanctuaryPassageDiscovered = true;
    this.flags.sanctuaryDiscovered = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "Discovered: The Hidden Sanctuary beneath Willowbrook!",
    };
  }

  markSanctuaryLightstoneActivated(): MissionEventResult {
    if (this.flags.sanctuaryLightstoneActivated) return this.noop();
    this.flags.sanctuaryLightstoneActivated = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "Hidden Sanctuary A Plus TV Lightstone awakened!",
    };
  }

  markSanctuaryPedestalDiscovered(): MissionEventResult {
    if (this.flags.sanctuaryPedestalDiscovered) return this.noop();
    this.flags.sanctuaryDiscovered = true;
    this.flags.sanctuaryPedestalDiscovered = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "An ancient stone pedestal glows ahead — examine the sealed crystal!",
    };
  }

  markSanctuaryMechanismExamined(): MissionEventResult {
    if (this.flags.sanctuaryMechanismExamined) return this.noop();
    this.flags.sanctuaryDiscovered = true;
    this.flags.sanctuaryPedestalDiscovered = true;
    this.flags.sanctuaryMechanismExamined = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "Three ancient connections must be restored.",
    };
  }

  activateSanctuaryConduit1(): MissionEventResult {
    if (this.flags.sanctuaryConduit1Active) return this.noop();
    this.flags.sanctuaryDiscovered = true;
    this.flags.sanctuaryPedestalDiscovered = true;
    this.flags.sanctuaryMechanismExamined = true;
    this.flags.sanctuaryConduit1Active = true;
    this.reconcileObjectivesAndPart();
    const n = this.getSanctuaryConduitsCount();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: `Crystal Stream Conduit restored! Ancient Connections: ${n}/3`,
    };
  }

  markSanctuaryClueFound(clueId: string): boolean {
    if (this.flags.sanctuaryCluesFound.includes(clueId)) return false;
    this.flags.sanctuaryCluesFound = [...this.flags.sanctuaryCluesFound, clueId];
    return true;
  }

  activateSanctuaryConduit2(): MissionEventResult {
    if (this.flags.sanctuaryConduit2Active) return this.noop();
    this.flags.sanctuaryDiscovered = true;
    this.flags.sanctuaryPedestalDiscovered = true;
    this.flags.sanctuaryMechanismExamined = true;
    this.flags.sanctuaryConduit2Active = true;
    this.flags.sanctuaryPuzzleSolved = true;
    this.reconcileObjectivesAndPart();
    const n = this.getSanctuaryConduitsCount();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: `Forgotten Symbols Conduit restored! Ancient Connections: ${n}/3`,
    };
  }

  /** Atomic activation of Conduit 03 using Grove + Shrine fragments without consuming or losing them. */
  activateSanctuaryConduit3(): MissionEventResult {
    if (!this.hasSurfaceFragments() || this.flags.sanctuaryConduit3Active) {
      return this.noop();
    }
    this.flags.sanctuaryDiscovered = true;
    this.flags.sanctuaryPedestalDiscovered = true;
    this.flags.sanctuaryMechanismExamined = true;
    this.flags.sanctuaryConduit3Active = true;
    this.reconcileObjectivesAndPart();
    const n = this.getSanctuaryConduitsCount();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: `Resonance Conduit restored — both Light Fragments returned safely! Ancient Connections: ${n}/3`,
    };
  }

  markSanctuaryAwakened(): MissionEventResult {
    if (this.getSanctuaryConduitsCount() < 3 || this.flags.sanctuaryAwakened) {
      return this.noop();
    }
    this.flags.sanctuaryAwakened = true;
    this.flags.sanctuaryPuzzleSolved = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "The Hidden Sanctuary awakens! The magical barrier has dissolved.",
    };
  }

  /** Legacy alias kept for compatibility with earlier tests/saves. */
  markSanctuaryPuzzleSolved(): MissionEventResult {
    return this.activateSanctuaryConduit2();
  }

  collectSanctuaryFragment(): MissionEventResult {
    if (
      !this.flags.lumiRescueRequested ||
      !this.flags.sanctuaryAwakened ||
      this.getSanctuaryConduitsCount() < 3 ||
      this.flags.fragmentSanctuaryFound
    ) {
      return this.noop();
    }
    this.flags.fragmentSanctuaryFound = true;
    this.flags.fragmentPondFound = true;
    this.flags.sanctuaryShortcutUnlocked = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "Final Light Fragment collected (3/3)! An ancient stone passage opened on the northeast cavern wall!",
    };
  }

  markLumiReturnAllThreeDialogueSeen(): boolean {
    if (this.flags.lumiReturnAllThreeDialogueSeen) return false;
    this.flags.lumiReturnAllThreeDialogueSeen = true;
    return true;
  }

  /** Progressive manual hint (level 0 = gentle clue, 1 = medium clue, 2 = direct highlight/guidance). */
  getProgressiveHint(
    level: number,
    inTunnel = false,
    inSanctuary = false,
  ): { text: string; pulseMarker: boolean; highlightSanctuaryClues?: boolean } {
    const f = this.flags;
    // Context-sensitive underwater cave hint takes priority whenever Kiro is physically inside the passage!
    if (inTunnel) {
      if (f.fragmentSanctuaryFound) {
        return {
          text: "Follow the glowing crystals back east to emerge into the Silent Pond.",
          pulseMarker: true,
        };
      }
      if (level === 0) {
        return {
          text: "Follow the glowing crystals.",
          pulseMarker: true,
        };
      }
      return {
        text: "Follow the glowing crystals and schools of Moonfish through the curved cave — look upward as the tunnel rises toward the luminous opening!",
        pulseMarker: true,
      };
    }

    // Context-sensitive Hidden Sanctuary progressive hints (Sections 3–6)!
    if (inSanctuary && !f.fragmentSanctuaryFound) {
      if (!f.sanctuaryPedestalDiscovered) {
        return {
          text: "Cross the Ancient Stone Bridge (or stepping stones) to discover the glowing pedestal at the heart of the cavern.",
          pulseMarker: level >= 1,
        };
      }
      if (!f.sanctuaryMechanismExamined) {
        return {
          text: "Step up to the central stone pedestal and inspect the magical barrier surrounding the Light Fragment.",
          pulseMarker: true,
        };
      }
      if (f.sanctuaryAwakened) {
        return {
          text: "The barrier has dissolved — step up to the central pedestal to retrieve the final Light Fragment!",
          pulseMarker: true,
        };
      }
      // Prioritize Challenge 02 Forgotten Symbols exact 3-step progressive hints when working on symbols
      if (!f.sanctuaryConduit2Active) {
        if (level === 0) {
          return {
            text: "Look for similar carvings around the sanctuary.",
            pulseMarker: false,
          };
        }
        if (level === 1) {
          return {
            text: "The markings describe the correct symbol arrangement.",
            pulseMarker: true,
          };
        }
        return {
          text: "Carved clues highlighted! Check the Overlook Terrace (Outer: Leaf), Western Waterfall Grotto (Middle: Dawn Sun), and Southern Crystal Bank (Inner: Crescent Moon).",
          pulseMarker: true,
          highlightSanctuaryClues: true,
        };
      }
      if (!f.sanctuaryConduit1Active) {
        return {
          text: "Follow the broad mossy stepping stones across the glowing southern crystal stream to activate the Stream Conduit.",
          pulseMarker: true,
        };
      }
      if (!f.sanctuaryConduit3Active) {
        return {
          text: this.hasSurfaceFragments()
            ? "Approach the western Resonance Conduit facing the waterfalls and reconnect the two recovered Light Fragments."
            : "The West Conduit needs both woodland Light Fragments (Whispering Grove & Forgotten Shrine). Use the Recharge Basin beside the lagoon to swim safely back out anytime.",
          pulseMarker: true,
        };
      }
    }
    if (!f.rowanMorningSpoken) {
      return {
        text: level === 0
          ? "Follow the dawn road north through Willowbrook Square — Elder Rowan waits on his porch."
          : "Elder Rowan stands outside his cottage past the Old Windmill on the west side of the lane.",
        pulseMarker: level >= 1,
      };
    }
    if (!f.villageLanternRestored) {
      return {
        text: !f.villageLanternInvestigated
          ? "Check the unlit village street lantern beside the old stone well in Willowbrook Square."
          : !f.villageReflectorFound
            ? "Look along the mossy ground near the storm-tipped crate beside the village well for the brass reflector cap."
            : "Bring the brass reflector cap back to the darkened street lantern beside the well.",
        pulseMarker: level >= 1,
      };
    }
    if (!f.glimmerInspected) {
      return {
        text: "Follow the faint turquoise chime beyond the northernmost cottage to inspect the blue glimmer.",
        pulseMarker: level >= 1,
      };
    }
    if (!f.clearingEntered || !f.lumiRescueRequested) {
      return {
        text: "Follow the floating blue glimmers across the woodland stepping stones into the Ancient Tree Clearing and examine the broken lantern.",
        pulseMarker: level >= 1,
      };
    }
    if (!f.fragmentGroveFound || !f.fragmentShrineFound) {
      if (level === 0) {
        return {
          text: "First recover the two woodland Light Fragments — look east toward dense ancient roots and north up the hillside ruins.",
          pulseMarker: false,
        };
      }
      const parts: string[] = [];
      if (!f.fragmentGroveFound) parts.push("The Whispering Grove (follow the glowing spore trail east of the Ancient Tree)");
      if (!f.fragmentShrineFound) parts.push("The Forgotten Shrine (climb the switchback path north of the clearing and align the 3 stone dials)");
      return {
        text: `Direct Guidance: ${parts.join(" · ")}`,
        pulseMarker: true,
      };
    }
    if (!f.moonbreathStoneActivated) {
      return {
        text: level === 0
          ? "Head west to the Silent Pond and read the carved stone near the southeast bank — three glowing turquoise mushrooms grow around the pond."
          : `Moonbreath Mushrooms (${f.moonbreathMushroomsFound.length}/3): check beneath the large southern tree, beside the northwest waterfall, and inside the shaded western rock alcove — then place all 3 at the carved Activation Stone.`,
        pulseMarker: level >= 1,
      };
    }
    if (!f.sanctuaryDiscovered) {
      if (f.sanctuaryPassageDiscovered) {
        if (level === 0) {
          return {
            text: "Follow the glowing crystals.",
            pulseMarker: true,
          };
        }
        return {
          text: "Follow the glowing crystals and schools of Moonfish through the curved tunnel — look upward as the passage rises toward the glowing opening!",
          pulseMarker: true,
        };
      }
      return {
        text: level === 0
          ? "With Moonbreath active, dive deep into the Silent Pond — follow the glowing Moonfish and rising bubbles toward the west underwater cliffs."
          : "Dive ~10m down on the west-northwest side of the Silent Pond into the crystal-framed cave opening, then follow the glowing crystals through the tunnel!",
        pulseMarker: level >= 1,
      };
    }
    if (!f.fragmentSanctuaryFound) {
      const cCount = this.getSanctuaryConduitsCount();
      if (cCount < 3) {
        return {
          text: level === 0
            ? `Inside the Hidden Sanctuary, restore all three ancient conduits (${cCount}/3): cross the crystal stream, align the forgotten symbols, and reconnect the two woodland fragments.`
            : "Restore Conduit 1 across the south crystal stream, Conduit 2 at the north symbol rings (Leaf · Dawn Sun · Crescent Moon), and Conduit 3 on the west waterfall altar using your 2 woodland fragments.",
          pulseMarker: level >= 1,
          highlightSanctuaryClues: level >= 2,
        };
      }
      return {
        text: "Step up to the unsealed central Sanctuary pedestal and retrieve the final Light Fragment!",
        pulseMarker: true,
      };
    }
    if (!f.lumiAwakened) {
      return {
        text: "Return to the Ancient Tree Clearing (through the newly opened northeast stone passage or the underwater tunnel) and install all 3 Light Fragments into Lumi's lantern!",
        pulseMarker: true,
      };
    }
    if (!f.rowanSpoken) {
      return {
        text: "Follow the woodland trail back south to Willowbrook Village and speak with Elder Rowan beside his cottage.",
        pulseMarker: level >= 1,
      };
    }
    if (!f.mapExamined) {
      return {
        text: "Examine the unrolled Regional Map resting on Elder Rowan's porch table.",
        pulseMarker: level >= 1,
      };
    }
    if (!f.officialCheckpointActivated) {
      return {
        text: "Step over to the glowing A Plus TV Lightstone in Willowbrook Square and activate it to complete Mission 01.",
        pulseMarker: level >= 1,
      };
    }
    return {
      text: "Mission 01 is complete! Freely explore Willowbrook, the Silent Pond, the Hidden Sanctuary, or inspect the Damaged River Bridge to the southwest.",
      pulseMarker: false,
    };
  }

  clearGroveObstruction(): MissionEventResult {
    if (!this.flags.lumiRescueRequested || this.flags.groveObstructionCleared) return this.noop();
    this.flags.groveObstructionCleared = true;
    return {
      changed: true,
      objectiveUpdated: false,
      missionJustCompleted: false,
      toast: "Cleared the fallen storm branches — the glowing Light Fragment is within reach!",
    };
  }

  collectGroveFragment(): MissionEventResult {
    if (!this.flags.lumiRescueRequested || !this.flags.groveObstructionCleared || this.flags.fragmentGroveFound) {
      return this.noop();
    }
    this.flags.fragmentGroveFound = true;
    this.reconcileObjectivesAndPart();
    const n = this.getFragmentsFoundCount();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast:
        n >= 3
          ? "Light Fragment recovered from The Whispering Grove (3/3)! Return to free Lumi!"
          : `Light Fragment recovered from The Whispering Grove (${n}/3)!`,
    };
  }

  markShrineSolved(): MissionEventResult {
    if (!this.flags.lumiRescueRequested || this.flags.shrineSolved) return this.noop();
    this.flags.shrineSolved = true;
    return {
      changed: true,
      objectiveUpdated: false,
      missionJustCompleted: false,
      toast: "All three stone rings aligned! The ancient shrine seal opens!",
    };
  }

  collectShrineFragment(): MissionEventResult {
    if (!this.flags.lumiRescueRequested || !this.flags.shrineSolved || this.flags.fragmentShrineFound) {
      return this.noop();
    }
    this.flags.fragmentShrineFound = true;
    this.reconcileObjectivesAndPart();
    const n = this.getFragmentsFoundCount();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast:
        n >= 3
          ? "Light Fragment recovered from The Forgotten Shrine (3/3)! Return to free Lumi!"
          : `Light Fragment recovered from The Forgotten Shrine (${n}/3)!`,
    };
  }

  markLumiCheckInSeen(stage: 1 | 2): void {
    if (stage === 1) this.flags.lumiCheckIn1Seen = true;
    else this.flags.lumiCheckIn2Seen = true;
  }

  /** Installs one collected fragment into the damaged lantern (returns new placed count & whether final piece). */
  placeNextFragmentInLantern(): { placed: number; isFinal: boolean; changed: boolean } {
    const found = this.getFragmentsFoundCount();
    if (!this.flags.lumiRescueRequested || this.flags.lumiAwakened || this.flags.fragmentsPlacedCount >= found) {
      return { placed: this.flags.fragmentsPlacedCount, isFinal: false, changed: false };
    }
    this.flags.fragmentsPlacedCount = Math.min(3, this.flags.fragmentsPlacedCount + 1);
    this.reconcileObjectivesAndPart();
    return {
      placed: this.flags.fragmentsPlacedCount,
      isFinal: this.flags.fragmentsPlacedCount >= 3,
      changed: true,
    };
  }

  markReturnBarkSeen(barkId: string): boolean {
    if (!this.flags.lumiAwakened || this.flags.lumiReturnBarksSeen.includes(barkId)) return false;
    this.flags.lumiReturnBarksSeen = [...this.flags.lumiReturnBarksSeen, barkId];
    return true;
  }

  // --- Part 04 Events (Lumi Freed & Return to Village) ---
  canAwakenLumi(): boolean {
    return (
      this.flags.lumiRescueRequested &&
      this.flags.fragmentsPlacedCount >= 3 &&
      !this.flags.lumiAwakened
    );
  }

  completeLumiAwakening(): MissionEventResult {
    if (!this.flags.lumiRescueRequested || this.getFragmentsFoundCount() < 3) return this.noop();
    if (this.flags.lumiAwakened) return this.noop();
    this.flags.fragmentsPlacedCount = 3;
    this.flags.lumiAwakened = true;
    this.flags.lumiCompanionActive = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "Lumi is free and flying beside you! Return to Willowbrook together.",
    };
  }

  markReturnedToVillage(): MissionEventResult {
    if (!this.flags.lumiAwakened || this.flags.returnedToVillage) return this.noop();
    this.flags.returnedToVillage = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "Elder Rowan is waiting by his cottage porch!",
    };
  }

  // --- Part 05 Events (Elder Rowan Conversation) ---
  canCompleteRowanStory(): boolean {
    return this.flags.lumiAwakened && !this.flags.rowanSpoken;
  }

  completeRowanConversation(): MissionEventResult {
    if (!this.flags.lumiAwakened) return this.noop();
    if (this.flags.rowanSpoken) return this.noop();
    this.flags.returnedToVillage = true;
    this.flags.rowanSpoken = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "Examine the old regional map on Elder Rowan's porch table.",
    };
  }

  // --- Part 06 Events (Regional Map, Journal, Official Village Lightstone & Bridge Vista) ---
  canExamineMap(): boolean {
    return this.flags.rowanSpoken;
  }

  completeMapExamination(): MissionEventResult {
    if (!this.flags.rowanSpoken) return this.noop();
    if (this.flags.mapExamined) return this.noop();
    this.flags.mapExamined = true;
    this.flags.journalUnlocked = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: false,
      toast: "Regional Map & Adventure Journal unlocked! Awaken the Village Square Lightstone.",
    };
  }

  canActivateOfficialCheckpoint(): boolean {
    return this.flags.mapExamined;
  }

  completeOfficialCheckpointActivation(): MissionEventResult {
    if (!this.flags.mapExamined) return this.noop();
    if (this.flags.officialCheckpointActivated && this.flags.mission01Complete) {
      return {
        changed: false,
        objectiveUpdated: false,
        missionJustCompleted: false,
        toast: "Progress saved at Willowbrook Village Lightstone",
      };
    }
    this.flags.officialCheckpointActivated = true;
    this.flags.mission01Complete = true;
    this.reconcileObjectivesAndPart();
    return {
      changed: true,
      objectiveUpdated: true,
      missionJustCompleted: true,
      toast: "Willowbrook Village Lightstone awakened · Mission 01 Complete!",
    };
  }

  markBridgeVisited(): MissionEventResult {
    if (this.flags.bridgeVisited) return this.noop();
    this.flags.bridgeVisited = true;
    return {
      changed: true,
      objectiveUpdated: false,
      missionJustCompleted: false,
      toast: "Damaged River Bridge spotted — washed out by the floods. Repair awaits in the next mission.",
    };
  }

  setTutorialDismissed(dismissed: boolean): void {
    this.flags.tutorialDismissed = dismissed;
  }

  getTaskBoard(
    activeRegion: "exterior" | "tunnel" | "sanctuary" = "exterior",
    playerPos?: Vec3Tuple,
  ): MissionTaskBoard {
    const f = this.flags;
    const foundFragments = this.getFragmentsFoundCount();
    const mushCount = f.moonbreathMushroomsFound.length;

    let activeAreaLabel = "Willowbrook Village";
    if (activeRegion === "tunnel") {
      activeAreaLabel = "Submerged Cave Tunnel";
    } else if (activeRegion === "sanctuary") {
      activeAreaLabel = "The Hidden Sanctuary";
    } else if (playerPos) {
      const [px, , pz] = playerPos;
      if (Math.hypot(px + 30, pz + 87) < 28) activeAreaLabel = "The Silent Pond";
      else if (Math.hypot(px - 40.5, pz + 73) < 26) activeAreaLabel = "The Whispering Grove";
      else if (Math.hypot(px - 16.5, pz + 119.5) < 26) activeAreaLabel = "The Forgotten Shrine";
      else if (Math.hypot(px, pz + 82.6) < 20) activeAreaLabel = "Ancient Tree Clearing";
      else if (pz < -28) activeAreaLabel = "Northern Woodland Trail";
      else if (Math.hypot(px + 21.2, pz - 24.8) < 16) activeAreaLabel = "Damaged River Bridge";
    }

    const lanternSubtasks: MissionTaskSubItem[] = [
      { label: "Examine the darkened lantern beside the well", done: f.villageLanternInvestigated },
      { label: "Find the storm-blown brass reflector cap nearby", done: f.villageReflectorFound },
      { label: "Refit the reflector cap onto the lantern", done: f.villageLanternRestored },
    ];

    const fragmentSubtasks: MissionTaskSubItem[] | undefined = f.lumiRescueRequested
      ? [
          {
            label: "The Whispering Grove (East)",
            done: f.fragmentGroveFound,
            detail: f.fragmentGroveFound
              ? "Light Fragment collected"
              : f.groveObstructionCleared
                ? "Branches cleared — collect the glowing fragment"
                : "Follow turquoise spore traces east & clear fallen storm branches",
          },
          {
            label: "The Forgotten Shrine (North Hillside)",
            done: f.fragmentShrineFound,
            detail: f.fragmentShrineFound
              ? "Light Fragment collected"
              : f.shrineSolved
                ? "Seal open — collect the glowing fragment"
                : "Align the 3 stone rings (Moon · Dawn Sun · Stream Wave)",
          },
          {
            label: `The Silent Pond — Moonbreath Stone (${mushCount}/3 Mushrooms)`,
            done: f.moonbreathStoneActivated,
            detail: f.moonbreathStoneActivated
              ? "Moonbreath underwater protection unlocked"
              : mushCount >= 3
                ? "All 3 mushrooms gathered — activate the carved stone on the pond shore"
                : `Find ${3 - mushCount} more glowing Moonbreath Mushroom${3 - mushCount === 1 ? "" : "s"} around the pond`,
          },
          {
            label: f.sanctuaryDiscovered
              ? `The Hidden Sanctuary — Ancient Connections (${this.getSanctuaryConduitsCount()}/3)`
              : "The Hidden Sanctuary — Final Light Fragment",
            done: f.fragmentSanctuaryFound,
            detail: f.fragmentSanctuaryFound
              ? "Final Light Fragment recovered & northeast stone shortcut unlocked"
              : f.sanctuaryAwakened
                ? "Sanctuary awakened! Retrieve the final Light Fragment from the central pedestal"
                : f.sanctuaryDiscovered
                  ? `Stream Conduit ${f.sanctuaryConduit1Active ? "✓" : "○"} · Symbol Rings ${f.sanctuaryConduit2Active ? "✓" : "○"} · Fragment Altar ${f.sanctuaryConduit3Active ? "✓" : "○"}`
                  : f.moonbreathStoneActivated
                    ? "Dive deep in the Silent Pond & follow glowing Moonfish into the cave tunnel"
                    : "Activate Moonbreath protection first to safely explore the deep underwater cave",
          },
        ]
      : undefined;

    const rawTasks: {
      id: string;
      title: string;
      detail: string;
      area: string;
      done: boolean;
      progressText?: string;
      subtasks?: MissionTaskSubItem[];
    }[] = [
      {
        id: "task_explore_village",
        title: "Explore Willowbrook Square",
        detail: "Walk up the village lane from the outskirts into the center of Willowbrook.",
        area: "Willowbrook Village",
        done: f.enteredVillageSquare || f.rowanMorningSpoken,
      },
      {
        id: "task_rowan_morning",
        title: "Speak with Elder Rowan",
        detail: "Visit Elder Rowan on his cottage porch past the windmill on the west side of the lane.",
        area: "Elder Rowan's Porch",
        done: f.rowanMorningSpoken,
      },
      {
        id: "task_village_lantern",
        title: "Restore the Village Square Lantern",
        detail: f.villageReflectorFound
          ? "Return to the darkened street lantern beside the stone well and fit the brass reflector cap."
          : f.villageLanternInvestigated
            ? "Look near the stone well and tipped crate for the storm-blown brass reflector cap."
            : "Inspect the darkened village lantern beside the stone well in Willowbrook Square.",
        area: "Willowbrook Square",
        done: f.villageLanternRestored,
        progressText: `${lanternSubtasks.filter((s) => s.done).length}/3`,
        subtasks: f.rowanMorningSpoken && !f.villageLanternRestored ? lanternSubtasks : undefined,
      },
      {
        id: "task_mysterious_light",
        title: "Investigate the Mysterious Blue Light",
        detail: "Follow the faint chime beyond the northernmost cottage and inspect the pulsing blue glimmer.",
        area: "Northern Woodland Edge",
        done: f.glimmerInspected,
      },
      {
        id: "task_woodland_trail",
        title: "Follow the Blue Glimmers into the Woods",
        detail: "Cross the woodland creek and follow the glowing trail up to the Ancient Tree Clearing.",
        area: "Northern Woodland Trail",
        done: f.clearingEntered,
      },
      {
        id: "task_ancient_lantern",
        title: "Examine the Damaged Ancient Lantern",
        detail: "Inspect the weathered brass lantern nestled in the mossy roots beneath the Ancient Tree.",
        area: "Ancient Tree Clearing",
        done: f.lumiRescueRequested,
      },
      {
        id: "task_recover_fragments",
        title: f.lumiRescueRequested
          ? "Recover the 3 Lost Light Fragments"
          : "Uncover the Mystery Beyond the Clearing",
        detail: f.lumiRescueRequested
          ? foundFragments >= 3
            ? "All 3 Light Fragments recovered! Head back to the Ancient Tree Clearing."
            : "Explore The Whispering Grove (east), The Forgotten Shrine (north), and The Silent Pond / Hidden Sanctuary (west)."
          : "Search the surrounding woodland realms after examining the Ancient Tree.",
        area: "Woodland Realms",
        done: foundFragments >= 3 || f.lumiAwakened,
        progressText: f.lumiRescueRequested ? `${foundFragments}/3` : undefined,
        subtasks: fragmentSubtasks,
      },
      {
        id: "task_free_lumi",
        title: f.lumiRescueRequested ? "Return & Free Lumi from the Lantern" : "Restore the Ancient Light",
        detail: f.lumiRescueRequested
          ? "Return to the Ancient Tree Clearing and place all three Light Fragments into the broken lantern."
          : "Complete the woodland discovery to restore the ancient light.",
        area: "Ancient Tree Clearing",
        done: f.lumiAwakened,
        progressText:
          f.lumiRescueRequested && !f.lumiAwakened && foundFragments > 0
            ? `${f.fragmentsPlacedCount}/3 placed`
            : undefined,
      },
      {
        id: "task_return_rowan",
        title: f.lumiAwakened
          ? "Return to Willowbrook & Speak with Elder Rowan"
          : "Return to Willowbrook Village",
        detail: f.lumiAwakened
          ? "Walk back down the woodland trail with Lumi and show Elder Rowan the ancient lantern."
          : "Bring news of your discovery back to Elder Rowan in Willowbrook.",
        area: "Elder Rowan's Porch",
        done: f.rowanSpoken,
      },
      {
        id: "task_rowan_map",
        title: "Examine Elder Rowan's Regional Map Table",
        detail: "Inspect the unrolled regional map on Elder Rowan's porch table to chart the valley roads.",
        area: "Elder Rowan's Porch",
        done: f.mapExamined,
      },
      {
        id: "task_village_lightstone",
        title: "Activate the Village Square Lightstone",
        detail: "Awaken the A Plus TV Lightstone in Willowbrook Square to complete Mission 01.",
        area: "Willowbrook Square",
        done: f.officialCheckpointActivated,
      },
    ];

    const completedTasks: MissionTaskItem[] = [];
    const remainingTasks: MissionTaskItem[] = [];
    let nextTask: MissionTaskItem | null = null;

    for (const t of rawTasks) {
      if (t.done) {
        completedTasks.push({
          id: t.id,
          title: t.title,
          detail: t.detail,
          area: t.area,
          status: "complete",
          progressText: t.progressText,
        });
      } else if (!nextTask) {
        nextTask = {
          id: t.id,
          title: t.title,
          detail: t.detail,
          area: t.area,
          status: "active",
          progressText: t.progressText,
          subtasks: t.subtasks,
        };
      } else {
        remainingTasks.push({
          id: t.id,
          title: t.title,
          detail: t.detail,
          area: t.area,
          status: "remaining",
          progressText: t.progressText,
          subtasks: t.subtasks,
        });
      }
    }

    const fallbackCompleteTask: MissionTaskItem = {
      id: "task_mission_complete",
      title: "Mission 01 Complete — Free Exploration",
      detail:
        "All main tasks in Willowbrook are complete! Explore freely with Lumi, revisit the Hidden Sanctuary, or inspect the Damaged River Bridge to the southwest.",
      area: activeAreaLabel,
      status: "complete",
    };

    const optionalDiscoveries = [
      {
        id: "opt_overlook",
        label: "Visit the Eastern Meadow Overlook",
        area: "East Willowbrook",
        done: f.visitedOverlook,
      },
      {
        id: "opt_pond_cp",
        label: "Awaken the Silent Pond Lightstone",
        area: "The Silent Pond",
        done: f.pondLightstoneActivated,
      },
      {
        id: "opt_sanc_cp",
        label: "Awaken the Hidden Sanctuary Lightstone",
        area: "The Hidden Sanctuary",
        done: f.sanctuaryLightstoneActivated,
      },
      {
        id: "opt_bridge",
        label: "Inspect the Damaged River Bridge (Next Chapter)",
        area: "Southwest Lane",
        done: f.bridgeVisited,
      },
    ];

    return {
      chapterLabel: "Mission 01 · A New Beginning",
      activePart: this.activePart,
      activeAreaLabel,
      missionComplete: f.mission01Complete,
      nextTask: nextTask ?? fallbackCompleteTask,
      remainingTasks,
      completedTasks,
      optionalDiscoveries,
      completedCount: completedTasks.length,
      totalCount: rawTasks.length,
    };
  }

  getJournalEntries(): JournalEntry[] {
    const f = this.flags;
    return [
      {
        id: "j_dawn",
        title: "The Morning the Light Changed",
        body: "At twilight-dawn, Kiro spotted a mysterious pale-blue glimmer beyond Willowbrook's northernmost cottage after the great storm.",
        unlocked: true,
      },
      {
        id: "j_village_lantern",
        title: "A Little Light in the Square",
        body: "After the storm silenced Willowbrook Square's old street lantern, Kiro cleared its hood and returned its brass reflector cap. Elder Rowan smiled: \"Even a little light can make someone feel less alone.\"",
        unlocked: f.villageLanternRestored,
      },
      {
        id: "j_lantern",
        title: "Finding Trapped Lumi",
        body: "Following the floating blue glimmers up the woodland trail led Kiro to a mossy clearing beneath an Ancient Tree. Inside a cracked brass lantern was a frightened tiny blue spirit named Lumi, sealed in until three missing crystal pieces are recovered.",
        unlocked: f.lumiRescueRequested,
      },
      {
        id: "j_grove",
        title: "The Whispering Grove",
        body: "Following faint turquoise spore traces east of the clearing, Kiro cleared fallen storm branches from an ancient root hollow to recover the woodland Light Fragment.",
        unlocked: f.fragmentGroveFound,
      },
      {
        id: "j_shrine",
        title: "The Forgotten Shrine",
        body: "High on the northern hillside ruin, Kiro studied three weathered clue stones and aligned the ancient Outer, Middle, and Inner stone rings to release the hillside Light Fragment.",
        unlocked: f.fragmentShrineFound,
      },
      {
        id: "j_moonbreath",
        title: "Moonbreath Mushrooms & The Silent Pond",
        body: "Beside the misty Silent Pond, Kiro gathered three glowing Moonbreath Mushrooms and channeled their gentle turquoise air magic through the carved activation stone, unlocking deep underwater exploration among glowing Moonfish.",
        unlocked: f.moonbreathStoneActivated || f.sanctuaryPassageDiscovered,
      },
      {
        id: "j_sanctuary",
        title: "Discovering the Hidden Sanctuary",
        body: "Following glowing crystals through the submerged underwater cave tunnel beneath the Silent Pond brought Kiro into a breathtaking air-filled underground cavern of waterfalls, giant luminous mushrooms, and ancient stone ruins.",
        unlocked: f.sanctuaryDiscovered || f.fragmentSanctuaryFound,
      },
      {
        id: "j_sanctuary_awakening",
        title: "The Sanctuary Awakens — Final Fragment",
        body: "Kiro crossed the glowing crystal stream, solved the forgotten carved symbol rings, and reconnected the two woodland fragments at the western altar. Radiant energy surged into the central pedestal, dissolving the barrier around the final Light Fragment and opening an ancient stone passage back to the woodland.",
        unlocked: f.sanctuaryAwakened || f.fragmentSanctuaryFound,
      },
      {
        id: "j_lumi",
        title: "Freeing Lumi — A New Companion",
        body: "Returning to the Ancient Tree, Kiro restored all three crystal fragments one by one. In a hush of rising turquoise light, the magical seal opened and Lumi emerged. \"Because nobody should be left alone in the dark,\" Kiro promised. Walking home beside the river, Lumi remembered one ancient word: Lumora.",
        unlocked: f.lumiAwakened,
      },
      {
        id: "j_rowan",
        title: "Returning to Elder Rowan",
        body: "Elder Rowan recognized the Guardian Emblem on the cracked lantern: \"The old lights have been quiet for years. Perhaps yours is asking for help.\" His porch regional map revealed the road southwest across the washed-out river bridge, and Willowbrook's central Lightstone now anchors the journey ahead.",
        unlocked: f.rowanSpoken,
      },
    ];
  }

  getActiveTutorialHint(
    bindings: KeyBindings,
    usingTouch: boolean,
    hasMoved: boolean,
    hasLooked: boolean,
    nearInteractable: boolean,
    companionHintsEnabled: boolean,
  ): TutorialHint | null {
    if (this.flags.tutorialDismissed) return null;

    const fwd = formatKeyCodeLabel(bindings.moveForward.primary);
    const left = formatKeyCodeLabel(bindings.moveLeft.primary);
    const back = formatKeyCodeLabel(bindings.moveBackward.primary);
    const right = formatKeyCodeLabel(bindings.moveRight.primary);
    const run = formatKeyCodeLabel(bindings.run.primary);
    const jump = formatKeyCodeLabel(bindings.jump.primary);
    const interact = formatKeyCodeLabel(bindings.interact.primary);

    if (nearInteractable && !this.flags.glimmerInspected) {
      return {
        id: "hint_interact",
        title: "Inspect & Interact",
        body: usingTouch
          ? "Tap the action button on the right to inspect or save."
          : `Press ${interact} when prompted to inspect discoveries or rest at a Lightstone.`,
      };
    }

    const earlyExploration = !this.flags.enteredVillageSquare && !this.flags.glimmerDiscovered;

    if (earlyExploration && !hasMoved) {
      return {
        id: "hint_move",
        title: "Move Through Willowbrook",
        body: usingTouch
          ? "Drag the left thumbstick to walk — push further out to sprint."
          : `Use ${fwd}${left}${back}${right} (or Arrow keys) to walk along the village lane.`,
      };
    }

    if (earlyExploration && !hasLooked) {
      return {
        id: "hint_camera",
        title: "Look Around",
        body: usingTouch
          ? "Swipe anywhere on the right side of the screen to turn the camera."
          : "Click the viewport to lock mouse look (or drag to turn). Press Esc anytime to pause.",
      };
    }

    if (earlyExploration) {
      return {
        id: "hint_sprint_jump",
        title: "Sprint & Jump",
        body: usingTouch
          ? "Tap Jump on the right to hop over low edges, or explore the side meadow overlook."
          : `Hold ${run} to run faster and press ${jump} to jump.`,
      };
    }

    if (companionHintsEnabled && this.flags.villageLanternRestored && !this.flags.glimmerDiscovered) {
      return {
        id: "hint_woodland_chime",
        title: "Faint Northern Chime",
        body: "A soft turquoise light and gentle chime beckon along the lane beyond the northernmost cottage.",
      };
    }

    if (companionHintsEnabled && this.flags.lumiRescueRequested && !this.flags.lumiAwakened) {
      const found = this.getFragmentsFoundCount();
      if (found < 3) {
        if (!this.flags.fragmentPondFound && this.flags.moonbreathStoneInspected && !this.flags.moonbreathStoneActivated) {
          return {
            id: "hint_moonbreath_mushrooms",
            title: "Moonbreath Lore",
            body: `Gather 3 glowing Moonbreath Mushrooms (${this.flags.moonbreathMushroomsFound.length}/3): under the ancient south tree, beside the northern waterfall, and inside the shaded western rock alcove.`,
          };
        }
        return {
          id: "hint_three_fragments",
          title: `Searching for Light Fragments (${found}/3)`,
          body: "Explore outward from the Ancient Tree Clearing: west to The Silent Pond, east into The Whispering Grove, and north up the hillside to The Forgotten Shrine.",
        };
      }
      return {
        id: "hint_return_lantern",
        title: "All Fragments Found!",
        body: "Bring the three glowing Light Fragments back to the Ancient Tree Clearing to free Lumi!",
      };
    }

    if (companionHintsEnabled && this.flags.lumiAwakened && !this.flags.rowanSpoken) {
      return {
        id: "hint_lumi_rowan",
        title: "Lumi's Whisper",
        body: "Elder Rowan's cottage sits on the west side of the northern village lane, just past the windmill.",
      };
    }

    if (companionHintsEnabled && this.flags.journalUnlocked && !this.flags.officialCheckpointActivated) {
      return {
        id: "hint_map_key",
        title: "Regional Map Unlocked",
        body: usingTouch
          ? "Tap Map in the top bar anytime, then awaken the Village Square Lightstone."
          : "Press M anytime to open your Regional Map & Journal, then awaken the Village Square Lightstone.",
      };
    }

    return null;
  }

  toSaveState(): Mission01SaveState {
    const objMap: Record<string, ObjectiveStatus> = {};
    for (const o of this.objectives) {
      objMap[o.id] = o.status;
    }
    return {
      missionId: M01_ID,
      activePart: this.activePart,
      currentObjectiveId: this.getActiveObjective().id,
      objectives: objMap,
      flags: {
        ...this.flags,
        moonbreathMushroomsFound: [...this.flags.moonbreathMushroomsFound],
        sanctuaryCluesFound: [...this.flags.sanctuaryCluesFound],
        lumiReturnBarksSeen: [...this.flags.lumiReturnBarksSeen],
      },
      activeLightstoneId: this.activeLightstoneId,
      lastValidSpawn: {
        position: [...this.lastValidSpawn.position] as Vec3Tuple,
        facingY: this.lastValidSpawn.facingY,
      },
      playTimeSeconds: this.playTimeSeconds,
      updatedAtIso: new Date().toISOString(),
    };
  }
}
