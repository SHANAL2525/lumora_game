import * as THREE from "three";
import type { AssetManager } from "../engine/AssetManager";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { QualityProfile } from "../engine/QualityManager";
import type { InteractionPrompt, Vec3Tuple } from "../types/game";
import { LightstoneCheckpoint, type LightstoneConfig } from "./LightstoneCheckpoint";
import { createSoftOrbTexture } from "./ParticleTexture";
import type { WaterVolumeProvider } from "./WaterVolumeSystem";
import { SANCTUARY_CENTER, SANCTUARY_WATER_Y } from "./WillowbrookTerrain";

type SymbolIndex = 0 | 1 | 2 | 3; // 0 = Leaf, 1 = Crescent Moon, 2 = Dawn Sun, 3 = Stream Wave
const SYMBOL_NAMES: Record<SymbolIndex, string> = {
  0: "Whispering Leaf",
  1: "Crescent Moon",
  2: "Dawn Sun",
  3: "Stream Wave",
};

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/**
 * Analytical continuous terrain elevation for The Hidden Sanctuary underground cavern
 * (centered at [-114, 0, -118], spanning x = -154..-76, z = -152..-84).
 */
export function getSanctuaryFloorHeight(x: number, z: number): number {
  const cx = SANCTUARY_CENTER[0];
  const cz = SANCTUARY_CENTER[2];
  const rx = (x - cx) / 37.5;
  const rz = (z - cz) / 33.5;
  const radial = Math.hypot(rx, rz);

  // Base mossy undulating cavern floor (~ +0.6m)
  let h =
    0.72 +
    Math.sin(x * 0.14 + z * 0.11) * 0.32 +
    Math.cos(x * 0.08 - z * 0.13) * 0.24;

  // 1. East Arrival Lagoon around (-86.8, -118.0) connecting seamlessly to Submerged Tunnel!
  const lagDist = Math.hypot((x - -86.8) * 0.88, (z - -118.0) * 0.84);
  if (lagDist < 11.2) {
    const t = 1 - smoothstep(3.6, 11.0, lagDist);
    h = h * (1 - t) + (-3.45) * t;
  }

  // 2. Gentle dry mossy Arrival Ramp & Overlook Terrace (-95..-101, z = -125..-106)
  const overDist = Math.hypot((x - -98.2) / 5.2, (z - -115.5) / 10.6);
  if (overDist < 1.35) {
    const t = 1 - smoothstep(0.68, 1.32, overDist);
    h = h * (1 - t) + 1.85 * t;
  }
  // Smooth walk-out beach slope from lagoon rim (-89.8 at y=-3.25) gently rising up onto dry ground (-96.4 at y=+1.45)!
  const shoreDist = Math.hypot((x - -92.8) / 5.0, (z - -118.0) / 5.6);
  if (shoreDist < 1.25) {
    const t = 1 - smoothstep(0.55, 1.22, shoreDist);
    const rampY = THREE.MathUtils.lerp(-3.25, 1.48, clamp01((-89.6 - x) / 6.8));
    h = h * (1 - t) + rampY * t;
  }
  // Recharge Basin alcove terrace (-95.5, -123.8)
  const basinDist = Math.hypot(x - -95.5, z - -123.8);
  if (basinDist < 5.2) {
    const t = 1 - smoothstep(2.2, 5.0, basinDist);
    h = h * (1 - t) + 0.35 * t;
  }

  // 3. Underground Glowing River Channel flowing north-south between Overlook & Central Ruin Island (x ~ -107.5)
  const riverCurveX = -107.2 + Math.sin((z + 118.0) * 0.085) * 2.4;
  const riverDist = Math.abs(x - riverCurveX);
  if (riverDist < 6.4) {
    const t = 1 - smoothstep(1.8, 6.2, riverDist);
    h = h * (1 - t) + (-3.45) * t;
  }

  // 4. Central Sanctuary Ruin Island & Ancient Mechanism Courtyard (-122.0, -118.0)
  const islandDist = Math.hypot((x - -122.0) / 11.4, (z - -118.0) / 11.8);
  if (islandDist < 1.32) {
    const t = 1 - smoothstep(0.72, 1.3, islandDist);
    h = h * (1 - t) + 2.55 * t;
  }

  // 4b. Southern Crystal Stream Conduit Outcrop (-114.2, -129.0) + gentle mossy rock path from south island rim!
  const c1Dist = Math.hypot((x - -114.2) / 4.2, (z - -129.0) / 3.8);
  if (c1Dist < 1.35) {
    const t = 1 - smoothstep(0.62, 1.32, c1Dist);
    h = h * (1 - t) + 2.05 * t;
  }
  // Safe alternative mossy ledge connecting southern island arch (-120.4, -126.4) to Conduit 01 bank (-114.2, -129.0)
  const segAx = -120.2;
  const segAz = -126.4;
  const segBx = -114.4;
  const segBz = -128.9;
  const segDx = segBx - segAx;
  const segDz = segBz - segAz;
  const segT = clamp01(((x - segAx) * segDx + (z - segAz) * segDz) / (segDx * segDx + segDz * segDz));
  const altDist = Math.hypot(x - (segAx + segDx * segT), z - (segAz + segDz * segT));
  if (altDist < 2.6) {
    const t = 1 - smoothstep(0.95, 2.55, altDist);
    const targetY = THREE.MathUtils.lerp(2.25, 2.05, segT);
    h = Math.max(h, h * (1 - t) + targetY * t);
  }

  // 5. Deep reflective pools at the base of the towering western & northern waterfalls
  for (const [px, pz, pr] of [
    [-136.5, -106.0, 6.8],
    [-137.5, -124.5, 7.2],
    [-121.0, -140.5, 6.8],
  ]) {
    const d = Math.hypot(x - px, z - pz);
    if (d < pr) {
      const t = 1 - smoothstep(pr * 0.35, pr, d);
      h = h * (1 - t) + (-3.2) * t;
    }
  }

  // 6. Towering enclosing cavern cliff walls rising cleanly to meet the cathedral dome!
  if (radial > 0.84) {
    const wallT = smoothstep(0.84, 1.18, radial);
    h += wallT * wallT * 19.5;
  }

  return h;
}

interface SanctuaryPillar {
  index: number;
  clueId: string;
  ringName: "Outer Seal" | "Middle Seal" | "Inner Seal";
  targetSymbol: SymbolIndex;
  currentSymbol: SymbolIndex;
  currentAngle: number;
  targetAngle: number;
  worldPos: THREE.Vector3;
  cluePos: THREE.Vector3;
  clueText: string;
  rotorGroup: THREE.Group;
  ringGlowMat: THREE.MeshStandardMaterial;
  clueHintHalo: THREE.Sprite;
  clueGlowMat: THREE.MeshStandardMaterial;
  linkedGlbRing: THREE.Object3D | null;
}

interface ConduitVisual {
  index: 1 | 2 | 3;
  pos: THREE.Vector3;
  curve: THREE.CatmullRomCurve3;
  runeMat: THREE.MeshStandardMaterial;
  crystalMat: THREE.MeshStandardMaterial;
  channelMat: THREE.MeshStandardMaterial;
  pulseOrb: THREE.Sprite;
  active: boolean;
  glowLerp: number;
  pulseProgress: number; // -1 = idle, 0..1 = racing toward central pedestal
}

export interface SanctuarySyncState {
  lightstoneActivated: boolean;
  pedestalDiscovered: boolean;
  mechanismExamined: boolean;
  conduit1Active: boolean;
  cluesFound: readonly string[];
  conduit2Active: boolean;
  conduit3Active: boolean;
  awakened: boolean;
  fragmentFound: boolean;
  shortcutUnlocked: boolean;
}

export interface SanctuaryCallbacks {
  onDiscoverSanctuary: () => void;
  onDiscoverPedestal: () => void;
  onActivateSanctuaryLightstone: () => void;
  onRechargeMoonbreath: () => void;
  onExaminePedestalLocked: (conduitsDone: number) => void;
  onActivateConduit1: () => void;
  onReadClue: (clueId: string, text: string) => void;
  onRotatePillar: (ringName: string, symbolName: string, aligned: boolean) => void;
  onActivateConduit2: () => void;
  onExamineConduit3Missing: (missingGrove: boolean, missingShrine: boolean) => void;
  onActivateConduit3: () => void;
  onAwakeningComplete: () => void;
  onCollectFinalFragment: () => void;
  onUseShortcutPassage: () => void;
}

/**
 * The Hidden Sanctuary — Breathtaking Air-Filled Underground Fantasy Cavern
 * reached seamlessly through the deep Submerged Tunnel beneath The Silent Pond.
 *
 * Features:
 * - Cathedral domed cavern with natural skylight fissures & volumetric light shafts
 * - 3 animated underground waterfalls cascading into deep reflective midnight-blue pools
 * - Blender 5.0 Crystal Clusters, Giant Luminous Mushrooms, Glowing Cave Flowers, Stalactites,
 *   Ancient Stone Bridge (with walkable collider), Ruin Arches & Cave Rocks
 * - GPU-instanced underground bioluminescent grass & floating spore motes
 * - Authentic A Plus TV Hidden Sanctuary Lightstone & Moonbreath Recharge Basin
 * - Underground stream stepping-stone route & reversible 3-pillar Sanctuary Mechanism Puzzle
 *   explicitly gated on Grove + Shrine Fragments + Moonbreath activation
 * - Restrained cinematic golden-turquoise cavern pulse upon claiming Final Light Fragment (3/3)
 */
export class HiddenSanctuarySystem implements WaterVolumeProvider {
  readonly id = "hidden_sanctuary_water";
  readonly swimmable = true;
  readonly group = new THREE.Group();
  readonly lightstone: LightstoneCheckpoint;
  readonly mechanismPos: THREE.Vector3;
  readonly conduit1Pos: THREE.Vector3;
  readonly conduit2Pos: THREE.Vector3;
  readonly conduit3Pos: THREE.Vector3;
  readonly rechargeBasinPos: THREE.Vector3;
  readonly returnSpringPos: THREE.Vector3;
  readonly arrivalShorePos: THREE.Vector3;
  readonly overlookPos: THREE.Vector3;

  private readonly waterMat: THREE.ShaderMaterial;
  private readonly waterfallMat: THREE.ShaderMaterial;
  private readonly shaftMat: THREE.ShaderMaterial;
  private readonly mistMat: THREE.PointsMaterial;
  private readonly sporePoints: THREE.Points;
  private readonly sporeBase: Float32Array;
  private readonly grassMesh: THREE.InstancedMesh;
  private readonly grassMat: THREE.ShaderMaterial;

  private readonly pillars: SanctuaryPillar[] = [];
  private readonly conduits: ConduitVisual[] = [];
  private readonly mechanismMount = new THREE.Group();
  private readonly fragmentVisual = new THREE.Group();
  private readonly barrierMesh: THREE.Mesh;
  private readonly barrierMat: THREE.ShaderMaterial;
  private readonly pedestalRunesMat: THREE.MeshStandardMaterial;
  private readonly returnSpringGroup = new THREE.Group();
  private shortcutDoorLeft!: THREE.Mesh;
  private shortcutDoorRight!: THREE.Mesh;
  private shortcutArchRuneMat!: THREE.MeshStandardMaterial;
  private shortcutPortalGlowMat!: THREE.MeshBasicMaterial;
  private shortcutOpenLerp = 0;

  // Challenge 03 animated temporary insertion orbs (Grove + Shrine fragments settle into recesses then return!)
  private readonly tempFragLeft: THREE.Mesh;
  private readonly tempFragRight: THREE.Mesh;
  private conduit3AnimTime = -1;
  private readonly conduit3StartPos = new THREE.Vector3();
  private readonly conduit3RecessL = new THREE.Vector3();
  private readonly conduit3RecessR = new THREE.Vector3();
  private conduit3RecessMatL!: THREE.MeshStandardMaterial;
  private conduit3RecessMatR!: THREE.MeshStandardMaterial;
  private conduit1CrystalMats: THREE.MeshStandardMaterial[] = [];

  private readonly pulseLight: THREE.PointLight;
  private readonly warmCentralLight: THREE.PointLight;
  private readonly lagoonLight: THREE.PointLight;

  private socketCrystal: THREE.Object3D | null = null;
  private mechanismMounted = false;
  private fragmentMounted = false;
  private pedestalDiscovered = false;
  private conduit1Active = false;
  private conduit2Active = false;
  private conduit3Active = false;
  private awakened = false;
  private awakeningTime = -1;
  private awakeningCallbackFired = false;
  private fragmentCollected = false;
  private shortcutUnlocked = false;
  private clueHighlightTimer = 0;
  private cluesFoundSet = new Set<string>();
  private pulseTimer = 0;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private elapsed = 0;
  private reducedMotion = false;
  private disposed = false;

  constructor(
    lightstoneConfig: LightstoneConfig,
    brandTex: THREE.Texture,
    assets: AssetManager,
    physics: PhysicsWorld,
  ) {
    this.group.name = "HiddenSanctuaryCavern";
    const rng = mulberry32(20261224);

    this.arrivalShorePos = new THREE.Vector3(-92.5, -0.6, -118.0);
    this.overlookPos = new THREE.Vector3(-98.0, 1.85, -118.0);
    this.rechargeBasinPos = new THREE.Vector3(-95.5, 0.35, -123.8);
    this.mechanismPos = new THREE.Vector3(-122.0, 2.55, -118.0);
    this.conduit1Pos = new THREE.Vector3(-114.2, 2.05, -129.0);
    this.conduit2Pos = new THREE.Vector3(-122.0, 2.55, -109.0);
    this.conduit3Pos = new THREE.Vector3(-130.4, 2.55, -118.0);
    this.returnSpringPos = new THREE.Vector3(-97.2, 1.85, -105.6);

    // 1. Sculpted Underground Cavern Floor Terrain + Rapier Trimesh Collider
    this.buildCavernFloorAndDome(physics, rng);

    // 2. Deep Midnight-Blue Reflective Underground Pools & River Surface (y = -1.5m)
    this.waterMat = this.buildCavernWaterSurface();

    // 3. Three Towering Animated Underground Waterfalls + Crystal Stream Cascade + Mist
    this.waterfallMat = this.buildUndergroundWaterfalls(rng);

    // 4. Soft Volumetric Skylight Shafts + Layered Cavern Ground Mist + Floating Spores
    this.shaftMat = this.buildSkylightShafts();
    this.mistMat = this.buildCavernMistLayer(rng);
    const sp = this.buildFloatingSpores(rng);
    this.sporePoints = sp.points;
    this.sporeBase = sp.base;

    // 5. GPU-Instanced Underground Bioluminescent Grass (1 draw call!)
    const gr = this.buildCavernGrass(rng);
    this.grassMesh = gr.mesh;
    this.grassMat = gr.mat;

    // 6. Challenge 01 — Crystal Stream Mossy Stepping Stones & Mini Cascade
    this.buildSteppingStones(physics);

    // 7. Authentic A Plus TV Hidden Sanctuary Lightstone Checkpoint on Overlook Terrace
    this.lightstone = new LightstoneCheckpoint(lightstoneConfig, brandTex, physics);
    this.lightstone.setDormant(false);
    this.group.add(this.lightstone.group);

    // 8. Moonbreath Recharge Basin beside Arrival Shore (safe return swim guarantee!)
    this.buildMoonbreathRechargeBasin(physics);

    // 9. Natural Ancient Stone Doorway Return Shortcut (visibly opens once Final Light Fragment is claimed!)
    this.buildReturnShortcutArchway(physics);

    // 10. Central Sanctuary Pedestal, Ancient Runes, 3 Conduits, Ground Energy Channels,
    //     Forgotten Symbols Rings/Clues, and Fragment Reconnect Altar!
    const mechRes = this.buildSanctuaryMechanismAndPuzzle(assets, physics);
    this.barrierMesh = mechRes.barrierMesh;
    this.barrierMat = mechRes.barrierMat;
    this.pedestalRunesMat = mechRes.pedestalRunesMat;
    this.tempFragLeft = mechRes.tempFragLeft;
    this.tempFragRight = mechRes.tempFragRight;

    // 11. Three Restrained Atmospheric Cavern Point Lights (capped for smooth desktop + mobile frame pacing)
    this.warmCentralLight = new THREE.PointLight("#ffd68c", 2.8, 34, 1.5);
    this.warmCentralLight.position.set(-122.0, 7.2, -118.0);
    this.group.add(this.warmCentralLight);

    this.lagoonLight = new THREE.PointLight("#3dd8ea", 2.4, 28, 1.6);
    this.lagoonLight.position.set(-88.0, 2.8, -118.0);
    this.group.add(this.lagoonLight);

    this.pulseLight = new THREE.PointLight("#76f8ff", 0.0, 62, 1.2);
    this.pulseLight.position.set(-116.0, 10.5, -118.0);
    this.group.add(this.pulseLight);

    // 12. Stream & Mount Blender 5.0 Sanctuary Assets (Stone Bridge + Collider, Giant Mushrooms, Crystals,
    //     Glowing Flowers, Stalactites, Ruin Arches, Cave Rocks!)
    this.hydrateBlenderSanctuaryEnvironment(assets, physics, rng);
  }

  private buildCavernFloorAndDome(physics: PhysicsWorld, rng: () => number): void {
    const cx = SANCTUARY_CENTER[0];
    const cz = SANCTUARY_CENTER[2];
    const sizeX = 82;
    const sizeZ = 74;
    const segX = 72;
    const segZ = 64;

    const floorGeo = new THREE.PlaneGeometry(sizeX, sizeZ, segX, segZ);
    floorGeo.rotateX(-Math.PI / 2);
    const pos = floorGeo.getAttribute("position") as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    const cDeepRock = new THREE.Color("#101b2e");
    const cSlate = new THREE.Color("#1a2c40");
    const cEmeraldMoss = new THREE.Color("#17463e");
    const cFlagstone = new THREE.Color("#2c414d");
    const cPoolSilt = new THREE.Color("#0b1d2e");
    const cTmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + cx;
      const z = pos.getZ(i) + cz;
      const y = getSanctuaryFloorHeight(x, z);
      pos.setXYZ(i, x, y, z);

      const n = Math.sin(x * 0.28 + z * 0.22) * 0.5 + 0.5;
      cTmp.copy(cDeepRock).lerp(cSlate, n * 0.65);
      if (y > -0.8 && y < 4.2) {
        cTmp.lerp(cEmeraldMoss, smoothstep(-0.8, 1.4, y) * (0.45 + n * 0.35));
      }
      if (y < -1.55) {
        cTmp.lerp(cPoolSilt, 0.85);
      }
      const islandD = Math.hypot(x - -122.0, z - -118.0);
      if (islandD < 10.2) {
        const st = 1 - smoothstep(5.5, 10.2, islandD);
        cTmp.lerp(cFlagstone, st * 0.72);
      }
      colors[i * 3] = cTmp.r;
      colors[i * 3 + 1] = cTmp.g;
      colors[i * 3 + 2] = cTmp.b;
    }
    floorGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    // Punch clean arrival lagoon floor opening at (-86.2, -118.0) so Kiro swims straight UP out of Submerged Tunnel!
    const index = floorGeo.getIndex();
    if (index) {
      const arr = index.array;
      const kept: number[] = [];
      for (let i = 0; i < arr.length; i += 3) {
        const a = arr[i];
        const b = arr[i + 1];
        const c = arr[i + 2];
        const tx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3;
        const tz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
        if (Math.hypot(tx - -86.2, tz - -118.0) < 4.1) continue;
        kept.push(a, b, c);
      }
      floorGeo.setIndex(kept);
    }
    floorGeo.computeVertexNormals();

    const floorMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.05,
      flatShading: true,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.name = "HiddenSanctuaryFloor";
    floorMesh.receiveShadow = true;
    this.group.add(floorMesh);
    this.ownedGeometries.push(floorGeo);
    this.ownedMaterials.push(floorMat);

    // Authoritative Rapier floor & enclosing cliff trimesh collider!
    const colGroup = new THREE.Group();
    colGroup.add(new THREE.Mesh(floorGeo));
    physics.addStaticTrimeshFromGroup(colGroup, [0, 0, 0], 0, [1, 1, 1]);

    // Enormous faceted Cathedral Cavern Dome Ceiling (enclosing the entire sky smoothly!)
    const domeGeo = new THREE.SphereGeometry(48, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.6);
    const dPos = domeGeo.getAttribute("position") as THREE.BufferAttribute;
    const dCol = new Float32Array(dPos.count * 3);
    const cWall = new THREE.Color("#0d172b");
    const cVault = new THREE.Color("#142442");
    const cVein = new THREE.Color("#224f68");
    for (let i = 0; i < dPos.count; i++) {
      let vx = dPos.getX(i);
      let vy = dPos.getY(i);
      let vz = dPos.getZ(i);
      const rough =
        1.0 +
        0.08 * Math.sin(vx * 0.19 + vz * 0.17) +
        0.05 * Math.cos(vy * 0.28 - vx * 0.14) +
        (rng() - 0.5) * 0.03;
      vx *= 0.96 * rough;
      vy = vy * 0.58 * rough - 2.0;
      vz *= 0.84 * rough;
      dPos.setXYZ(i, vx + cx, vy, vz + cz);

      const hT = clamp01((vy + 2.0) / 26.0);
      const glowVein = Math.pow(Math.max(0, Math.sin(vx * 0.14 - vz * 0.18)), 6.0);
      cTmp.copy(cWall).lerp(cVault, hT * 0.78).lerp(cVein, glowVein * 0.5);
      dCol[i * 3] = cTmp.r;
      dCol[i * 3 + 1] = cTmp.g;
      dCol[i * 3 + 2] = cTmp.b;
    }
    domeGeo.setAttribute("color", new THREE.BufferAttribute(dCol, 3));
    domeGeo.computeVertexNormals();
    const domeMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
      flatShading: true,
      side: THREE.BackSide,
    });
    const domeMesh = new THREE.Mesh(domeGeo, domeMat);
    domeMesh.name = "HiddenSanctuaryCathedralDome";
    this.group.add(domeMesh);
    this.ownedGeometries.push(domeGeo);
    this.ownedMaterials.push(domeMat);

    // Subtle glowing skylight fissure patches overhead (source of volumetric light shafts!)
    const crackGeo = new THREE.CircleGeometry(3.6, 8);
    crackGeo.rotateX(Math.PI * 0.5);
    const crackMat = new THREE.MeshBasicMaterial({
      color: "#7ae6ff",
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (const [fx, fy, fz, sc] of [
      [-122.0, 23.6, -118.0, 1.35],
      [-107.0, 23.2, -118.0, 1.15],
      [-92.0, 21.8, -118.0, 0.95],
      [-132.0, 21.0, -110.0, 0.9],
    ]) {
      const m = new THREE.Mesh(crackGeo, crackMat);
      m.position.set(fx, fy, fz);
      m.scale.set(sc, 1, sc * 0.65);
      this.group.add(m);
    }
    this.ownedGeometries.push(crackGeo);
    this.ownedMaterials.push(crackMat);
  }

  private buildCavernWaterSurface(): THREE.ShaderMaterial {
    const cx = SANCTUARY_CENTER[0];
    const cz = SANCTUARY_CENTER[2];
    const geo = new THREE.PlaneGeometry(76, 68, 52, 46);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const depths = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + cx;
      const z = pos.getZ(i) + cz;
      pos.setXYZ(i, x, SANCTUARY_WATER_Y, z);
      const bedY = getSanctuaryFloorHeight(x, z);
      depths[i] = Math.max(0, SANCTUARY_WATER_Y - bedY);
    }
    geo.setAttribute("aDepth", new THREE.BufferAttribute(depths, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uPulse: { value: 0 },
      },
      vertexShader: `
        attribute float aDepth;
        uniform float uTime;
        varying vec3 vWorldPos;
        varying float vDepth;
        void main() {
          vec3 p = position;
          p.y += sin(p.x * 0.75 + uTime * 1.1) * cos(p.z * 0.68 - uTime * 0.85) * 0.025 * smoothstep(0.05, 0.9, aDepth);
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          vDepth = aDepth;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uPulse;
        varying vec3 vWorldPos;
        varying float vDepth;

        float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vn(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y);
        }
        void main() {
          if (vDepth < 0.02) discard;
          vec2 p1 = vWorldPos.xz * 0.72 + vec2(uTime * 0.14, uTime * 0.24);
          vec2 p2 = vWorldPos.xz * 1.48 - vec2(uTime * 0.18, uTime * 0.12);
          float n1 = vn(p1) - 0.5;
          float n2 = vn(p2) - 0.5;
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          vec3 N = normalize(vec3((n1 + n2 * 0.6) * 0.24, 1.0, (n2 - n1 * 0.6) * 0.24));

          if (!gl_FrontFacing) {
            // Luminous underwater Snell's window looking UP from the rising tunnel chimney into the air-filled Sanctuary!
            float ndv = clamp(dot(-N, viewDir), 0.0, 1.0);
            float lagoonHalo = 1.0 - smoothstep(1.2, 5.2, length(vWorldPos.xz - vec2(-86.2, -118.0)));
            vec3 under = mix(vec3(0.03, 0.12, 0.22), vec3(0.24, 0.72, 0.80), smoothstep(0.18, 0.78, ndv));
            under += vec3(0.12, 0.42, 0.48) * lagoonHalo * (0.65 + 0.35 * sin(uTime * 1.6 + n1 * 6.0));
            float underAlpha = mix(0.76, 0.16, smoothstep(0.18, 0.78, ndv));
            gl_FragColor = vec4(under, underAlpha);
            return;
          }

          float dt = smoothstep(0.1, 2.8, vDepth);
          vec3 shallowCol = vec3(0.06, 0.28, 0.34);
          vec3 deepCol = vec3(0.02, 0.09, 0.20);
          vec3 col = mix(shallowCol, deepCol, dt);

          float ndv = clamp(dot(N, viewDir), 0.0, 1.0);
          float fresnel = pow(1.0 - ndv, 3.2);
          // Subtle glowing crystal & gold cavern ceiling reflection on water surface!
          vec3 cavRefl = mix(vec3(0.08, 0.26, 0.44), vec3(0.24, 0.64, 0.74), fresnel);
          col = mix(col, cavRefl, clamp(fresnel * 0.62, 0.08, 0.65));

          // Subtle turquoise crystal shimmer & warm gold central island reflection
          float cDist = length(vWorldPos.xz - vec2(-122.0, -118.0));
          float goldRefl = exp(-cDist * 0.075) * (0.14 + uPulse * 0.38) * (0.7 + 0.3 * sin(vWorldPos.x * 3.0 + uTime * 2.1));
          col += vec3(0.85, 0.66, 0.32) * goldRefl;

          float foam = smoothstep(0.32, 0.04, vDepth) * (0.16 + 0.12 * n2);
          col = mix(col, vec3(0.38, 0.72, 0.82), clamp(foam, 0.0, 0.34));
          float alpha = mix(0.58, 0.90, dt) * smoothstep(0.02, 0.15, vDepth);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = "HiddenSanctuaryWater";
    mesh.renderOrder = 4;
    this.group.add(mesh);
    this.ownedGeometries.push(geo);
    this.ownedMaterials.push(mat);
    return mat;
  }

  private buildUndergroundWaterfalls(rng: () => number): THREE.ShaderMaterial {
    const wfMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uPulse: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uPulse;
        varying vec2 vUv;
        float h(vec2 p) { return fract(sin(dot(p, vec2(41.2, 289.1))) * 43758.5453); }
        float n(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1,0)), f.x), mix(h(i + vec2(0,1)), h(i + vec2(1,1)), f.x), f.y);
        }
        void main() {
          float s1 = n(vec2(vUv.x * 7.0, vUv.y * 8.0 + uTime * 2.6));
          float s2 = n(vec2(vUv.x * 15.0, vUv.y * 14.0 + uTime * 3.8));
          float foam = smoothstep(0.42, 0.84, s1 * 0.65 + s2 * 0.35);
          float splash = smoothstep(0.18, 0.0, vUv.y) * 0.72;
          float edge = smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x);
          float top = smoothstep(1.0, 0.86, vUv.y);
          vec3 body = mix(vec3(0.10, 0.40, 0.56), vec3(0.56, 0.90, 0.98), clamp(foam * 0.65 + splash, 0.0, 1.0));
          body += vec3(0.28, 0.68, 0.72) * uPulse * 0.45;
          float alpha = (0.45 + foam * 0.34 + splash * 0.25) * edge * top;
          gl_FragColor = vec4(body, clamp(alpha, 0.0, 0.82));
        }
      `,
    });

    const wfGeo = new THREE.PlaneGeometry(4.6, 17.5, 6, 16);
    const wPos = wfGeo.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < wPos.count; i++) {
      const yT = (wPos.getY(i) + 8.75) / 17.5;
      wPos.setZ(i, Math.sin(yT * Math.PI * 0.5) * -1.1);
    }
    wfGeo.computeVertexNormals();

    // 3 monumental underground waterfalls feeding the sanctuary's reflective pools!
    const wfSpecs: [number, number, number, number, number][] = [
      [-138.0, 6.8, -104.5, 0.95, 1.05],
      [-139.5, 7.2, -125.0, 1.9, 1.18],
      [-121.0, 7.0, -142.5, 0.0, 0.95],
    ];
    for (const [x, y, z, ry, sc] of wfSpecs) {
      const m = new THREE.Mesh(wfGeo, wfMat);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      m.scale.set(sc, 1, 1);
      m.renderOrder = 6;
      this.group.add(m);
    }

    // Soft plunge-pool mist clusters beneath all 3 waterfalls
    const mistCount = 36;
    const mPos = new Float32Array(mistCount * 3);
    for (let i = 0; i < mistCount; i++) {
      const wf = wfSpecs[i % wfSpecs.length];
      mPos[i * 3] = wf[0] + (rng() - 0.5) * 5.2;
      mPos[i * 3 + 1] = SANCTUARY_WATER_Y + 0.4 + rng() * 2.2;
      mPos[i * 3 + 2] = wf[2] + (rng() - 0.5) * 5.2;
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute("position", new THREE.BufferAttribute(mPos, 3));
    const mTex = createSoftOrbTexture("rgba(180,232,245,0.44)", "rgba(80,165,195,0.18)", "rgba(20,60,90,0)");
    const mMat = new THREE.PointsMaterial({
      map: mTex,
      color: "#8cd6e8",
      size: 4.4,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const mPts = new THREE.Points(mGeo, mMat);
    mPts.name = "SanctuaryWaterfallMist";
    this.group.add(mPts);

    this.ownedGeometries.push(wfGeo, mGeo);
    this.ownedMaterials.push(wfMat, mMat);
    this.ownedTextures.push(mTex);
    return wfMat;
  }

  private buildSkylightShafts(): THREE.ShaderMaterial {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.14 },
        uColorA: { value: new THREE.Color("#4ecce0") },
        uColorB: { value: new THREE.Color("#f0c975") },
        uPulse: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uOpacity;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        uniform float uPulse;
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.7);
          float vert = smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
          float shimmer = 0.85 + 0.15 * sin(uTime * 0.9 + vUv.x * 6.0);
          vec3 col = mix(uColorA, uColorB, 0.28 + uPulse * 0.45);
          gl_FragColor = vec4(col, edge * vert * shimmer * (uOpacity + uPulse * 0.12));
        }
      `,
    });

    const geo = new THREE.CylinderGeometry(1.4, 4.6, 22.0, 10, 1, true);
    const shafts: [number, number, number, number][] = [
      [-122.0, 12.2, -118.0, 1.25], // Hero shaft over Central Sanctuary Mechanism!
      [-107.5, 11.8, -118.0, 1.0],  // Illuminates Ancient Stone Bridge & glowing river
      [-90.5, 10.6, -118.0, 0.95],  // Arrival lagoon beacon shaft
      [-132.5, 11.2, -110.0, 0.9],  // Northwest waterfall & giant mushrooms
      [-129.0, 11.0, -128.0, 0.85], // Southwest crystal grotto
    ];
    for (const [x, y, z, sc] of shafts) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(0.12, x * 0.2, -0.1);
      m.scale.set(sc, 1, sc);
      m.renderOrder = 10;
      this.group.add(m);
    }
    this.ownedGeometries.push(geo);
    this.ownedMaterials.push(mat);
    return mat;
  }

  private buildCavernMistLayer(rng: () => number): THREE.PointsMaterial {
    const count = 44;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = 4.0 + Math.sqrt(rng()) * 28.0;
      const x = SANCTUARY_CENTER[0] + Math.cos(a) * r;
      const z = SANCTUARY_CENTER[2] + Math.sin(a) * r * 0.85;
      const y = Math.max(SANCTUARY_WATER_Y + 0.55, getSanctuaryFloorHeight(x, z) + 0.45);
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const tex = createSoftOrbTexture("rgba(116,184,214,0.28)", "rgba(48,108,148,0.12)", "rgba(12,28,50,0)");
    const mat = new THREE.PointsMaterial({
      map: tex,
      color: "#6fb6d4",
      size: 9.2,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.name = "HiddenSanctuaryGroundMist";
    this.group.add(pts);
    this.ownedGeometries.push(geo);
    this.ownedMaterials.push(mat);
    this.ownedTextures.push(tex);
    return mat;
  }

  private buildFloatingSpores(rng: () => number): { points: THREE.Points; base: Float32Array } {
    const count = 135;
    const base = new Float32Array(count * 3);
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const cTurq = new THREE.Color("#68f4ff");
    const cGold = new THREE.Color("#ffd782");
    const cVio = new THREE.Color("#a88eff");
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * 31.0;
      const x = SANCTUARY_CENTER[0] + Math.cos(a) * r;
      const z = SANCTUARY_CENTER[2] + Math.sin(a) * r * 0.86;
      const y = Math.max(SANCTUARY_WATER_Y + 0.4, getSanctuaryFloorHeight(x, z)) + 0.4 + rng() * 11.5;
      base[i * 3] = x;
      base[i * 3 + 1] = y;
      base[i * 3 + 2] = z;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      const pick = i % 5 === 0 ? cGold : i % 4 === 0 ? cVio : cTurq;
      col[i * 3] = pick.r;
      col[i * 3 + 1] = pick.g;
      col[i * 3 + 2] = pick.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const tex = createSoftOrbTexture("rgba(255,255,255,0.95)", "rgba(140,240,255,0.45)", "rgba(20,90,130,0)");
    const mat = new THREE.PointsMaterial({
      map: tex,
      vertexColors: true,
      size: 0.28,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.name = "HiddenSanctuarySpores";
    points.frustumCulled = false;
    this.group.add(points);
    this.ownedGeometries.push(geo);
    this.ownedMaterials.push(mat);
    this.ownedTextures.push(tex);
    return { points, base };
  }

  private buildCavernGrass(rng: () => number): {
    mesh: THREE.InstancedMesh;
    mat: THREE.ShaderMaterial;
  } {
    // Stylized 3-blade bioluminescent-tipped underground grass tuft (1 GPU-instanced draw call!)
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let vo = 0;
    for (let b = 0; b < 3; b++) {
      const a = (b / 3) * Math.PI * 2 + 0.35;
      const w = 0.08;
      const h = 0.44 + (b % 2) * 0.14;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const px = -dz * w;
      const pz = dx * w;
      positions.push(
        dx * 0.04 - px, 0, dz * 0.04 - pz,
        dx * 0.04 + px, 0, dz * 0.04 + pz,
        dx * 0.18, h, dz * 0.18,
      );
      uvs.push(0, 0, 1, 0, 0.5, 1);
      indices.push(vo, vo + 1, vo + 2);
      vo += 3;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uPulse: { value: 0 },
      },
      vertexShader: `
        uniform float uTime;
        varying float vH;
        void main() {
          vH = uv.y;
          vec3 p = position;
          vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
          float sway = sin(uTime * 1.45 + wp.x * 0.4 + wp.z * 0.35) * 0.07 * uv.y * uv.y;
          wp.x += sway;
          wp.z += sway * 0.6;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uPulse;
        varying float vH;
        void main() {
          vec3 rootCol = vec3(0.05, 0.18, 0.19);
          vec3 tipCol = mix(vec3(0.12, 0.52, 0.48), vec3(0.36, 0.88, 0.86), vH * vH + uPulse * 0.4);
          gl_FragColor = vec4(mix(rootCol, tipCol, vH), 1.0);
        }
      `,
    });

    const transforms: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 680; i++) {
      const a = rng() * Math.PI * 2;
      const r = 2.0 + Math.sqrt(rng()) * 27.5;
      const gx = SANCTUARY_CENTER[0] + Math.cos(a) * r;
      const gz = SANCTUARY_CENTER[2] + Math.sin(a) * r * 0.84;
      const gy = getSanctuaryFloorHeight(gx, gz);
      if (gy < SANCTUARY_WATER_Y + 0.35 || gy > 4.2) continue;
      // Keep central stone sanctuary flagstone circle & bridge ramp clean
      if (Math.hypot(gx - -122.0, gz - -118.0) < 6.2) continue;
      if (Math.hypot(gx - -97.2, gz - -113.4) < 2.2) continue;
      dummy.position.set(gx, gy - 0.03, gz);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      const sc = 0.78 + rng() * 0.65;
      dummy.scale.set(sc, sc * (0.85 + rng() * 0.45), sc);
      dummy.updateMatrix();
      transforms.push(dummy.matrix.clone());
    }
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, transforms.length));
    mesh.name = "HiddenSanctuaryGrass";
    for (let i = 0; i < transforms.length; i++) {
      mesh.setMatrixAt(i, transforms[i]);
    }
    mesh.instanceMatrix.needsUpdate = true;
    this.group.add(mesh);
    this.ownedGeometries.push(geo);
    this.ownedMaterials.push(mat);
    return { mesh, mat };
  }

  private buildSteppingStones(physics: PhysicsWorld): void {
    // Challenge 01 — Cross the Crystal Stream: 6 generous mossy stone platforms curving from
    // the Arrival Overlook south edge across the glowing shallow stream straight to Conduit 01!
    const baseGeo = new THREE.CylinderGeometry(1.16, 1.38, 1.5, 8);
    const mossCapGeo = new THREE.CylinderGeometry(1.12, 1.18, 0.14, 8);
    const crystalGeo = new THREE.ConeGeometry(0.18, 0.72, 5);
    const stoneMat = new THREE.MeshStandardMaterial({
      color: "#2b424c",
      roughness: 0.84,
      flatShading: true,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: "#225a48",
      roughness: 0.9,
      flatShading: true,
    });
    const bankCrystalMat = new THREE.MeshStandardMaterial({
      color: "#5ceeff",
      emissive: new THREE.Color("#29b8cc"),
      emissiveIntensity: 0.45,
      roughness: 0.28,
      flatShading: true,
    });
    this.conduit1CrystalMats.push(bankCrystalMat);

    // Accessible spacing (~2.15m) & forgiving top height gradient for desktop + mobile players!
    const stones: [number, number, number][] = [
      [-100.6, -125.6, SANCTUARY_WATER_Y + 0.52],
      [-102.7, -126.2, SANCTUARY_WATER_Y + 0.62],
      [-104.9, -126.8, SANCTUARY_WATER_Y + 0.74],
      [-107.1, -127.4, SANCTUARY_WATER_Y + 0.92],
      [-109.3, -127.9, SANCTUARY_WATER_Y + 1.28],
      [-111.5, -128.4, SANCTUARY_WATER_Y + 1.82],
    ];
    for (let i = 0; i < stones.length; i++) {
      const [sx, sz, topY] = stones[i];
      const ry = sx * 1.3;
      const base = new THREE.Mesh(baseGeo, stoneMat);
      base.position.set(sx, topY - 0.75, sz);
      base.rotation.y = ry;
      base.receiveShadow = true;
      this.group.add(base);

      const cap = new THREE.Mesh(mossCapGeo, mossMat);
      cap.position.set(sx, topY - 0.04, sz);
      cap.rotation.y = ry + 0.3;
      cap.receiveShadow = true;
      this.group.add(cap);

      // Wide forgiving top collider box so players never slip off stones
      physics.addStaticBox([sx, topY - 0.42, sz], [1.14, 0.42, 1.14], ry);

      // Decorative glowing crystal sprig perched on alternating stone edges
      if (i % 2 === 1) {
        const cr = new THREE.Mesh(crystalGeo, bankCrystalMat);
        cr.position.set(sx + 0.78, topY + 0.28, sz - 0.65);
        cr.rotation.set(0.18, ry, -0.22);
        this.group.add(cr);
      }
    }

    // Small glowing crystal stream cascade spilling off the southern rock wall into the stream
    const miniWfGeo = new THREE.PlaneGeometry(2.2, 6.2, 4, 8);
    const miniWf = new THREE.Mesh(miniWfGeo, this.waterfallMat);
    miniWf.position.set(-108.4, 1.35, -133.4);
    miniWf.rotation.y = 0.25;
    miniWf.renderOrder = 6;
    this.group.add(miniWf);

    // Extra glowing crystal cluster flanking Conduit 01's mossy outcrop (illuminates when Conduit 01 activates!)
    const outcropCrystals: [number, number, number, number][] = [
      [-115.6, -130.6, 1.35, 0.3],
      [-112.8, -130.4, 1.15, 1.9],
      [-116.1, -128.4, 1.05, 4.1],
      [-113.2, -127.1, 0.95, 2.7],
    ];
    for (const [cx, cz, sc, ry] of outcropCrystals) {
      const m = new THREE.Mesh(crystalGeo, bankCrystalMat);
      const y = getSanctuaryFloorHeight(cx, cz);
      m.position.set(cx, y + sc * 0.3, cz);
      m.scale.set(sc * 1.15, sc * 1.45, sc * 1.15);
      m.rotation.set(0.12, ry, -0.14);
      this.group.add(m);
    }

    this.ownedGeometries.push(baseGeo, mossCapGeo, crystalGeo, miniWfGeo);
    this.ownedMaterials.push(stoneMat, mossMat, bankCrystalMat);
  }

  private buildMoonbreathRechargeBasin(physics: PhysicsWorld): void {
    const g = new THREE.Group();
    g.position.copy(this.rechargeBasinPos);

    const bowlGeo = new THREE.CylinderGeometry(1.05, 0.82, 0.78, 8);
    const bowlMat = new THREE.MeshStandardMaterial({
      color: "#28404d",
      roughness: 0.85,
      flatShading: true,
    });
    const bowl = new THREE.Mesh(bowlGeo, bowlMat);
    bowl.position.y = 0.39;
    g.add(bowl);

    const poolGeo = new THREE.CircleGeometry(0.84, 12);
    poolGeo.rotateX(-Math.PI / 2);
    const poolMat = new THREE.MeshStandardMaterial({
      color: "#4bf0f8",
      emissive: new THREE.Color("#2dd8e8"),
      emissiveIntensity: 1.55,
      roughness: 0.2,
    });
    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.position.y = 0.79;
    g.add(pool);

    const glowTex = createSoftOrbTexture("rgba(160,252,255,0.92)", "rgba(42,216,232,0.4)", "rgba(10,60,90,0)");
    const glowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: "#72f5ff",
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.position.y = 1.2;
    glow.scale.set(2.2, 2.2, 1);
    g.add(glow);

    this.group.add(g);
    this.ownedGeometries.push(bowlGeo, poolGeo);
    this.ownedMaterials.push(bowlMat, poolMat, glowMat);
    this.ownedTextures.push(glowTex);
    physics.addStaticCapsule([this.rechargeBasinPos.x, this.rechargeBasinPos.y + 0.55, this.rechargeBasinPos.z], 1.0, 0.5);
  }

  private buildReturnShortcutArchway(physics: PhysicsWorld): void {
    // Section 7: Natural Ancient Stone Doorway & Recessed Mossy Passage built into the northeast cavern cliff!
    // Remains visibly sealed by carved rune doors until the Final Light Fragment is claimed, then smoothly opens!
    this.returnSpringGroup.position.copy(this.returnSpringPos);
    this.returnSpringGroup.rotation.y = -0.35;

    const stoneMat = new THREE.MeshStandardMaterial({
      color: "#2a3c48",
      roughness: 0.88,
      flatShading: true,
    });
    const doorMat = new THREE.MeshStandardMaterial({
      color: "#334b57",
      roughness: 0.84,
      flatShading: true,
    });
    this.shortcutArchRuneMat = new THREE.MeshStandardMaterial({
      color: "#43707d",
      emissive: new THREE.Color("#4ee8f8"),
      emissiveIntensity: 0.14,
      roughness: 0.35,
    });
    this.shortcutPortalGlowMat = new THREE.MeshBasicMaterial({
      color: "#88f2ff",
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const pillarGeo = new THREE.BoxGeometry(0.95, 3.8, 1.25);
    const lintelGeo = new THREE.BoxGeometry(4.4, 0.92, 1.48);
    const runeGeo = new THREE.BoxGeometry(2.8, 0.22, 0.14);
    const doorGeo = new THREE.BoxGeometry(1.18, 3.25, 0.44);
    const tunnelGeo = new THREE.CylinderGeometry(1.45, 1.65, 5.2, 10, 1, true);
    tunnelGeo.rotateX(Math.PI / 2);
    const portalGlowGeo = new THREE.PlaneGeometry(2.3, 3.2);

    const leftPillar = new THREE.Mesh(pillarGeo, stoneMat);
    leftPillar.position.set(-1.62, 1.9, 0);
    const rightPillar = new THREE.Mesh(pillarGeo, stoneMat);
    rightPillar.position.set(1.62, 1.9, 0);
    const lintel = new THREE.Mesh(lintelGeo, stoneMat);
    lintel.position.set(0, 3.95, 0);
    const archRune = new THREE.Mesh(runeGeo, this.shortcutArchRuneMat);
    archRune.position.set(0, 3.92, 0.76);

    // Recessed rocky cave passage behind the stone doors
    const tunnelMat = new THREE.MeshStandardMaterial({
      color: "#142636",
      roughness: 0.92,
      side: THREE.BackSide,
      flatShading: true,
    });
    const tunnel = new THREE.Mesh(tunnelGeo, tunnelMat);
    tunnel.position.set(0, 1.75, -2.5);

    const portalGlow = new THREE.Mesh(portalGlowGeo, this.shortcutPortalGlowMat);
    portalGlow.position.set(0, 1.75, -1.6);

    // Twin carved stone seal doors (part cleanly outward to x = ±1.42 when unlocked!)
    this.shortcutDoorLeft = new THREE.Mesh(doorGeo, doorMat);
    this.shortcutDoorLeft.position.set(-0.6, 1.65, 0.12);
    this.shortcutDoorRight = new THREE.Mesh(doorGeo, doorMat);
    this.shortcutDoorRight.position.set(0.6, 1.65, 0.12);

    const doorRuneGeo = new THREE.BoxGeometry(0.18, 1.65, 0.48);
    const runeL = new THREE.Mesh(doorRuneGeo, this.shortcutArchRuneMat);
    runeL.position.set(0.32, 0.1, 0);
    this.shortcutDoorLeft.add(runeL);
    const runeR = new THREE.Mesh(doorRuneGeo, this.shortcutArchRuneMat);
    runeR.position.set(-0.32, 0.1, 0);
    this.shortcutDoorRight.add(runeR);

    this.returnSpringGroup.add(
      leftPillar,
      rightPillar,
      lintel,
      archRune,
      tunnel,
      portalGlow,
      this.shortcutDoorLeft,
      this.shortcutDoorRight,
    );
    this.group.add(this.returnSpringGroup);

    // Side pillar colliders (passage center stays walkable once doors open)
    physics.addStaticCapsule(
      [this.returnSpringPos.x - 1.55, this.returnSpringPos.y + 1.7, this.returnSpringPos.z + 0.55],
      0.55,
      1.6,
    );
    physics.addStaticCapsule(
      [this.returnSpringPos.x + 1.55, this.returnSpringPos.y + 1.7, this.returnSpringPos.z - 0.55],
      0.55,
      1.6,
    );

    this.ownedGeometries.push(pillarGeo, lintelGeo, runeGeo, doorGeo, tunnelGeo, portalGlowGeo, doorRuneGeo);
    this.ownedMaterials.push(stoneMat, doorMat, tunnelMat, this.shortcutArchRuneMat, this.shortcutPortalGlowMat);
  }

  private buildSanctuaryMechanismAndPuzzle(
    assets: AssetManager,
    physics: PhysicsWorld,
  ): {
    barrierMesh: THREE.Mesh;
    barrierMat: THREE.ShaderMaterial;
    pedestalRunesMat: THREE.MeshStandardMaterial;
    tempFragLeft: THREE.Mesh;
    tempFragRight: THREE.Mesh;
  } {
    const cx = this.mechanismPos.x;
    const cy = this.mechanismPos.y;
    const cz = this.mechanismPos.z;

    // Circular ancient carved stone sanctuary platform + carved glowing rune ring
    const daisGeo = new THREE.CylinderGeometry(6.8, 7.6, 0.36, 16);
    const stoneMat = new THREE.MeshStandardMaterial({
      color: "#2b3d4a",
      roughness: 0.86,
      flatShading: true,
    });
    const stoneLightMat = new THREE.MeshStandardMaterial({
      color: "#3f5766",
      roughness: 0.82,
      flatShading: true,
    });
    const dais = new THREE.Mesh(daisGeo, stoneMat);
    dais.position.set(cx, cy - 0.04, cz);
    dais.receiveShadow = true;
    this.group.add(dais);

    const runeRingGeo = new THREE.RingGeometry(4.6, 5.45, 32);
    runeRingGeo.rotateX(-Math.PI / 2);
    const pedestalRunesMat = new THREE.MeshStandardMaterial({
      color: "#386878",
      emissive: new THREE.Color("#48e8ff"),
      emissiveIntensity: 0.16,
      roughness: 0.35,
      transparent: true,
      opacity: 0.82,
    });
    const daisRunes = new THREE.Mesh(runeRingGeo, pedestalRunesMat);
    daisRunes.position.set(cx, cy + 0.16, cz);
    this.group.add(daisRunes);

    this.mechanismMount.position.set(cx, cy + 0.12, cz);
    this.group.add(this.mechanismMount);
    physics.addStaticCapsule([cx, cy + 0.9, cz], 0.95, 0.85);

    // Final Light Fragment (`Lantern_Fragment_01.glb`) floating above the Central Pedestal!
    this.fragmentVisual.position.set(cx, cy + 1.6, cz);
    const fbGeo = new THREE.OctahedronGeometry(0.34, 0);
    const fbMat = new THREE.MeshStandardMaterial({
      color: "#98fbff",
      emissive: new THREE.Color("#56f0ff"),
      emissiveIntensity: 1.9,
      roughness: 0.18,
    });
    const fbMesh = new THREE.Mesh(fbGeo, fbMat);
    this.fragmentVisual.add(fbMesh);
    this.group.add(this.fragmentVisual);

    // Mount canonical Shrine_Puzzle_Mechanism.glb & Lantern_Fragment_01.glb asynchronously
    void assets
      .ensureQuestAsset("Shrine_Puzzle_Mechanism")
      .then((loaded) => {
        if (this.disposed || this.mechanismMounted) return;
        this.mechanismMounted = true;
        const clone = loaded.scene.clone(true);
        this.mechanismMount.add(clone);
        const rOuter = clone.getObjectByName("Ring_Outer") ?? null;
        const rMid = clone.getObjectByName("Ring_Middle") ?? null;
        const rInner = clone.getObjectByName("Ring_Inner") ?? null;
        this.socketCrystal = clone.getObjectByName("Socket_Crystal") ?? null;
        if (this.pillars[0]) this.pillars[0].linkedGlbRing = rOuter;
        if (this.pillars[1]) this.pillars[1].linkedGlbRing = rMid;
        if (this.pillars[2]) this.pillars[2].linkedGlbRing = rInner;
        this.syncRingsImmediate();
        this.syncFragmentVisibility();
      })
      .catch(() => undefined);

    void assets
      .ensureQuestAsset("Lantern_Fragment_01")
      .then((loaded) => {
        if (this.disposed || this.fragmentMounted) return;
        this.fragmentMounted = true;
        fbMesh.visible = false;
        const clone = loaded.scene.clone(true);
        clone.scale.setScalar(2.05);
        this.fragmentVisual.add(clone);
        this.syncFragmentVisibility();
      })
      .catch(() => undefined);

    // Transparent Magical Barrier with smooth uDissolve (0 -> 1) awakening dissolution shader!
    const barrierGeo = new THREE.IcosahedronGeometry(1.26, 2);
    const barrierMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uDissolve: { value: 0 },
      },
      vertexShader: `
        varying vec3 vN;
        varying vec3 vV;
        varying float vLocalY;
        void main() {
          vLocalY = position.y / 1.26;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * normal);
          vV = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uDissolve;
        varying vec3 vN;
        varying vec3 vV;
        varying float vLocalY;
        void main() {
          float cut = mix(-1.25, 1.35, uDissolve);
          float noise = sin(vN.x * 11.0 + uTime * 3.5) * cos(vN.z * 11.0 - uTime * 2.8) * 0.16;
          float d = vLocalY + noise - cut;
          if (d < 0.0) discard;
          float edgeBand = smoothstep(0.28, 0.0, d) * smoothstep(0.01, 0.12, uDissolve);
          float ndv = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0);
          float rim = pow(1.0 - ndv, 2.0);
          float pulse = 0.82 + 0.18 * sin(uTime * 3.1 + vN.y * 5.0);
          vec3 col = mix(vec3(0.24, 0.44, 0.92), vec3(0.45, 0.95, 1.0), rim);
          col = mix(col, vec3(1.0, 0.88, 0.56), edgeBand);
          float alpha = ((0.1 + rim * 0.56) * pulse + edgeBand * 0.72) * (1.0 - smoothstep(0.88, 1.0, uDissolve));
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const barrierMesh = new THREE.Mesh(barrierGeo, barrierMat);
    barrierMesh.position.set(cx, cy + 1.6, cz);
    barrierMesh.renderOrder = 11;
    this.group.add(barrierMesh);

    // --- THREE ANCIENT CONDUITS + THREE GROUND ENERGY CHANNELS ---
    const orbTex = createSoftOrbTexture("rgba(255,255,255,1)", "rgba(92,244,255,0.65)", "rgba(20,120,160,0)");
    this.ownedTextures.push(orbTex);
    const conduitBaseGeo = new THREE.CylinderGeometry(0.72, 0.98, 0.62, 8);
    const conduitColGeo = new THREE.CylinderGeometry(0.36, 0.52, 1.75, 8);
    const conduitCollarGeo = new THREE.TorusGeometry(0.46, 0.08, 6, 16);
    conduitCollarGeo.rotateX(Math.PI / 2);
    const conduitCrownGeo = new THREE.OctahedronGeometry(0.34, 0);

    const buildConduit = (
      index: 1 | 2 | 3,
      pos: THREE.Vector3,
      midWaypoint: THREE.Vector3,
    ): ConduitVisual => {
      const g = new THREE.Group();
      g.position.copy(pos);

      const base = new THREE.Mesh(conduitBaseGeo, stoneMat);
      base.position.y = 0.31;
      const col = new THREE.Mesh(conduitColGeo, stoneLightMat);
      col.position.y = 1.38;

      const runeMat = new THREE.MeshStandardMaterial({
        color: "#355e6b",
        emissive: new THREE.Color("#3de6fa"),
        emissiveIntensity: 0.14,
        roughness: 0.32,
      });
      const crystalMat = new THREE.MeshStandardMaterial({
        color: "#4d7d8c",
        emissive: new THREE.Color("#56f2ff"),
        emissiveIntensity: 0.18,
        roughness: 0.22,
      });
      const channelMat = new THREE.MeshStandardMaterial({
        color: "#223c4a",
        emissive: new THREE.Color("#3be8fc"),
        emissiveIntensity: 0.1,
        roughness: 0.42,
      });
      this.ownedMaterials.push(runeMat, crystalMat, channelMat);

      const collar = new THREE.Mesh(conduitCollarGeo, runeMat);
      collar.position.y = 1.68;
      const crown = new THREE.Mesh(conduitCrownGeo, crystalMat);
      crown.position.y = 2.68;
      g.add(base, col, collar, crown);
      this.group.add(g);
      physics.addStaticCapsule([pos.x, pos.y + 1.2, pos.z], 0.72, 1.0);

      // Ground energy channel curve running smoothly along the cavern floor into the central pedestal!
      const p0 = new THREE.Vector3(pos.x, pos.y + 0.14, pos.z);
      const p1 = new THREE.Vector3(midWaypoint.x, Math.max(getSanctuaryFloorHeight(midWaypoint.x, midWaypoint.z) + 0.12, 2.05), midWaypoint.z);
      const p2 = new THREE.Vector3(cx, cy + 0.2, cz);
      const curve = new THREE.CatmullRomCurve3([p0, p1, p2]);
      const tubeGeo = new THREE.TubeGeometry(curve, 22, 0.12, 6, false);
      const tubeMesh = new THREE.Mesh(tubeGeo, channelMat);
      this.group.add(tubeMesh);
      this.ownedGeometries.push(tubeGeo);

      const pulseMat = new THREE.SpriteMaterial({
        map: orbTex,
        color: "#9cfcff",
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.ownedMaterials.push(pulseMat);
      const pulseOrb = new THREE.Sprite(pulseMat);
      pulseOrb.scale.set(1.65, 1.65, 1);
      pulseOrb.visible = false;
      this.group.add(pulseOrb);

      const vis: ConduitVisual = {
        index,
        pos: pos.clone(),
        curve,
        runeMat,
        crystalMat,
        channelMat,
        pulseOrb,
        active: false,
        glowLerp: 0,
        pulseProgress: -1,
      };
      this.conduits.push(vis);
      return vis;
    };

    // Conduit 01 (South Crystal Stream Crossing), Conduit 02 (North Forgotten Symbols), Conduit 03 (West Fragment Altar)
    buildConduit(1, this.conduit1Pos, new THREE.Vector3(-118.4, 2.38, -124.2));
    buildConduit(2, this.conduit2Pos, new THREE.Vector3(-122.0, 2.68, -113.5));
    buildConduit(3, this.conduit3Pos, new THREE.Vector3(-126.2, 2.68, -118.0));

    // --- Challenge 03 Visuals: Two Carved Glowing Fragment Recesses beside Conduit 03! ---
    const recessBaseGeo = new THREE.CylinderGeometry(0.44, 0.56, 1.05, 8);
    const recessBowlGeo = new THREE.TorusGeometry(0.32, 0.07, 6, 14);
    recessBowlGeo.rotateX(Math.PI / 2);

    this.conduit3RecessMatL = new THREE.MeshStandardMaterial({
      color: "#2b6e64",
      emissive: new THREE.Color("#48f2b8"),
      emissiveIntensity: 0.48,
      roughness: 0.3,
    });
    this.conduit3RecessMatR = new THREE.MeshStandardMaterial({
      color: "#735a2b",
      emissive: new THREE.Color("#ffd06b"),
      emissiveIntensity: 0.48,
      roughness: 0.3,
    });
    this.ownedMaterials.push(this.conduit3RecessMatL, this.conduit3RecessMatR);

    this.conduit3RecessL.set(this.conduit3Pos.x + 1.05, this.conduit3Pos.y + 1.24, this.conduit3Pos.z - 1.35);
    this.conduit3RecessR.set(this.conduit3Pos.x + 1.05, this.conduit3Pos.y + 1.24, this.conduit3Pos.z + 1.35);

    const pedL = new THREE.Mesh(recessBaseGeo, stoneMat);
    pedL.position.set(this.conduit3RecessL.x, this.conduit3Pos.y + 0.52, this.conduit3RecessL.z);
    const ringL = new THREE.Mesh(recessBowlGeo, this.conduit3RecessMatL);
    ringL.position.set(this.conduit3RecessL.x, this.conduit3Pos.y + 1.08, this.conduit3RecessL.z);

    const pedR = new THREE.Mesh(recessBaseGeo, stoneMat);
    pedR.position.set(this.conduit3RecessR.x, this.conduit3Pos.y + 0.52, this.conduit3RecessR.z);
    const ringR = new THREE.Mesh(recessBowlGeo, this.conduit3RecessMatR);
    ringR.position.set(this.conduit3RecessR.x, this.conduit3Pos.y + 1.08, this.conduit3RecessR.z);
    this.group.add(pedL, ringL, pedR, ringR);

    // Animated temporary crystal orbs that float into the two recesses and return safely to Kiro!
    const tempFragGeo = new THREE.OctahedronGeometry(0.24, 0);
    const tempMatL = new THREE.MeshStandardMaterial({
      color: "#80ffd4",
      emissive: new THREE.Color("#42f5bc"),
      emissiveIntensity: 2.0,
      roughness: 0.15,
    });
    const tempMatR = new THREE.MeshStandardMaterial({
      color: "#ffe494",
      emissive: new THREE.Color("#ffcf56"),
      emissiveIntensity: 2.0,
      roughness: 0.15,
    });
    const tempFragLeft = new THREE.Mesh(tempFragGeo, tempMatL);
    const tempFragRight = new THREE.Mesh(tempFragGeo, tempMatR);
    tempFragLeft.visible = false;
    tempFragRight.visible = false;
    this.group.add(tempFragLeft, tempFragRight);

    // --- Challenge 02: Three Independent Rotating Symbol Pillars (North Conduit 02) & 3 Exploratory Carved Clues! ---
    const symbolTextures = [0, 1, 2, 3].map((s) => this.createSymbolTexture(s as SymbolIndex));
    this.ownedTextures.push(...symbolTextures);

    const configs: {
      clueId: string;
      ringName: "Outer Seal" | "Middle Seal" | "Inner Seal";
      pillarPos: [number, number];
      clueWorldXZ: [number, number];
      initial: SymbolIndex;
      target: SymbolIndex;
      clueText: string;
    }[] = [
      {
        clueId: "sanc_clue_1",
        ringName: "Outer Seal",
        pillarPos: [-125.4, -111.0],
        clueWorldXZ: [-100.4, -116.2], // Overlook Terrace rim (cleanly separated from Sanctuary Lightstone!)
        initial: 3, // Starts Stream Wave -> 1 turn to Whispering Leaf (0)
        target: 0,
        clueText: "Sanctuary Carving I (Overlook Terrace): \"First, life stirs in the Whispering Grove — turn the Outer Seal to the Whispering Leaf.\"",
      },
      {
        clueId: "sanc_clue_2",
        ringName: "Middle Seal",
        pillarPos: [-122.0, -111.8],
        clueWorldXZ: [-131.0, -112.4], // Northwest Waterfall Grotto!
        initial: 1, // Starts Crescent Moon -> 1 turn to Dawn Sun (2)
        target: 2,
        clueText: "Sanctuary Carving II (Waterfall Grotto): \"Second, dawn warms the Forgotten Shrine — turn the Middle Seal to the Dawn Sun.\"",
      },
      {
        clueId: "sanc_clue_3",
        ringName: "Inner Seal",
        pillarPos: [-118.6, -111.0],
        clueWorldXZ: [-118.4, -127.2], // Southern Crystal Stream Bank (cleanly separated from Conduit I!)
        initial: 0, // Starts Whispering Leaf -> 1 turn to Crescent Moon (1)
        target: 1,
        clueText: "Sanctuary Carving III (Crystal Stream Bank): \"Third, Moonbreath calms the Silent Pond — turn the Inner Seal to the Crescent Moon.\"",
      },
    ];

    const pedGeo = new THREE.CylinderGeometry(0.54, 0.68, 0.92, 8);
    const drumGeo = new THREE.BoxGeometry(0.74, 0.62, 0.74);
    const ringGeo = new THREE.TorusGeometry(0.6, 0.05, 6, 16);
    const slabGeo = new THREE.BoxGeometry(1.02, 1.24, 0.28);
    const faceGeo = new THREE.PlaneGeometry(0.64, 0.58);
    const hintHaloTex = createSoftOrbTexture("rgba(255,232,140,0.95)", "rgba(255,200,82,0.45)", "rgba(255,170,40,0)");
    this.ownedTextures.push(hintHaloTex);

    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      const [px, pz] = cfg.pillarPos;
      const py = getSanctuaryFloorHeight(px, pz);
      const pPos = new THREE.Vector3(px, py + 0.06, pz);

      const g = new THREE.Group();
      g.position.copy(pPos);
      g.rotation.y = Math.atan2(cx - px, cz - pz);

      const ped = new THREE.Mesh(pedGeo, stoneMat);
      ped.position.y = 0.46;
      g.add(ped);

      const ringGlowMat = new THREE.MeshStandardMaterial({
        color: "#3f6a75",
        emissive: new THREE.Color("#36b4cc"),
        emissiveIntensity: 0.42,
        roughness: 0.35,
      });
      this.ownedMaterials.push(ringGlowMat);
      const ind = new THREE.Mesh(ringGeo, ringGlowMat);
      ind.rotation.x = Math.PI / 2;
      ind.position.y = 0.94;
      g.add(ind);

      const rotor = new THREE.Group();
      rotor.position.y = 1.28;
      rotor.add(new THREE.Mesh(drumGeo, stoneLightMat));

      const faces: [SymbolIndex, number, number, number][] = [
        [0, 0, 0, 0.38],
        [1, 0.38, Math.PI / 2, 0],
        [2, 0, Math.PI, -0.38],
        [3, -0.38, -Math.PI / 2, 0],
      ];
      for (const [sym, fx, ry, fz] of faces) {
        const fm = new THREE.MeshStandardMaterial({
          map: symbolTextures[sym],
          emissiveMap: symbolTextures[sym],
          emissive: new THREE.Color("#68eeff"),
          emissiveIntensity: 0.85,
          transparent: true,
          roughness: 0.4,
        });
        this.ownedMaterials.push(fm);
        const fMesh = new THREE.Mesh(faceGeo, fm);
        fMesh.position.set(fx, 0, fz);
        fMesh.rotation.y = ry;
        rotor.add(fMesh);
      }
      g.add(rotor);
      this.group.add(g);
      physics.addStaticCapsule([px, py + 0.9, pz], 0.65, 0.85);

      // Exploratory Carved Symbol Clue Tablet (placed across sanctuary landmarks!)
      const [tx, tz] = cfg.clueWorldXZ;
      const ty = getSanctuaryFloorHeight(tx, tz);
      const cluePos = new THREE.Vector3(tx, ty + 0.06, tz);
      const cg = new THREE.Group();
      cg.position.copy(cluePos);
      cg.rotation.y = Math.atan2(cx - tx, cz - tz);
      const slab = new THREE.Mesh(slabGeo, stoneMat);
      slab.position.y = 0.62;
      cg.add(slab);
      const cMat = new THREE.MeshStandardMaterial({
        map: symbolTextures[cfg.target],
        emissiveMap: symbolTextures[cfg.target],
        emissive: new THREE.Color("#ffd97d"),
        emissiveIntensity: 0.88,
        transparent: true,
        roughness: 0.4,
      });
      this.ownedMaterials.push(cMat);
      const cIcon = new THREE.Mesh(faceGeo, cMat);
      cIcon.position.set(0, 0.68, 0.15);
      cg.add(cIcon);

      // Optional golden highlight beacon shown when Hint 3 highlights undiscovered clues!
      const haloMat = new THREE.SpriteMaterial({
        map: hintHaloTex,
        color: "#ffe07d",
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.ownedMaterials.push(haloMat);
      const clueHintHalo = new THREE.Sprite(haloMat);
      clueHintHalo.position.set(0, 1.55, 0);
      clueHintHalo.scale.set(2.3, 2.3, 1);
      clueHintHalo.visible = false;
      cg.add(clueHintHalo);

      this.group.add(cg);
      physics.addStaticCapsule([tx, ty + 0.62, tz], 0.52, 0.6);

      const initAng = -cfg.initial * (Math.PI / 2);
      rotor.rotation.y = initAng;

      this.pillars.push({
        index: i,
        clueId: cfg.clueId,
        ringName: cfg.ringName,
        targetSymbol: cfg.target,
        currentSymbol: cfg.initial,
        currentAngle: initAng,
        targetAngle: initAng,
        worldPos: pPos,
        cluePos,
        clueText: cfg.clueText,
        rotorGroup: rotor,
        ringGlowMat,
        clueHintHalo,
        clueGlowMat: cMat,
        linkedGlbRing: null,
      });
    }

    this.ownedGeometries.push(
      daisGeo,
      runeRingGeo,
      fbGeo,
      barrierGeo,
      conduitBaseGeo,
      conduitColGeo,
      conduitCollarGeo,
      conduitCrownGeo,
      recessBaseGeo,
      recessBowlGeo,
      tempFragGeo,
      pedGeo,
      drumGeo,
      ringGeo,
      slabGeo,
      faceGeo,
    );
    this.ownedMaterials.push(stoneMat, stoneLightMat, pedestalRunesMat, fbMat, barrierMat, tempMatL, tempMatR);
    return { barrierMesh, barrierMat, pedestalRunesMat, tempFragLeft, tempFragRight };
  }

  private addInstancedGlb(
    glb: THREE.Group,
    transforms: {
      pos: [number, number, number];
      rot: [number, number, number];
      scale: [number, number, number];
    }[],
    castShadow: boolean,
  ): void {
    if (transforms.length === 0) return;
    glb.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    glb.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh);
    });
    const mInst = new THREE.Matrix4();
    const mFinal = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const euler = new THREE.Euler();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();

    for (const src of meshes) {
      const im = new THREE.InstancedMesh(src.geometry, src.material, transforms.length);
      im.castShadow = castShadow;
      im.receiveShadow = true;
      im.frustumCulled = false;
      for (let i = 0; i < transforms.length; i++) {
        const t = transforms[i];
        pos.set(t.pos[0], t.pos[1], t.pos[2]);
        euler.set(t.rot[0], t.rot[1], t.rot[2]);
        quat.setFromEuler(euler);
        scl.set(t.scale[0], t.scale[1], t.scale[2]);
        mInst.compose(pos, quat, scl);
        mFinal.multiplyMatrices(mInst, src.matrixWorld);
        im.setMatrixAt(i, mFinal);
      }
      im.instanceMatrix.needsUpdate = true;
      this.group.add(im);
    }
  }

  private hydrateBlenderSanctuaryEnvironment(
    assets: AssetManager,
    physics: PhysicsWorld,
    rng: () => number,
  ): void {
    // 1. Ancient Stone Bridge + Walkable Collider spanning the underground glowing river!
    const bridgePos: [number, number, number] = [-107.2, 2.05, -118.0];
    void Promise.all([
      assets.ensureSanctuaryAsset("Sanctuary_Stone_Bridge"),
      assets.ensureSanctuaryAsset("Sanctuary_Stone_Bridge_COL"),
    ])
      .then(([vis, col]) => {
        if (this.disposed) return;
        const bVis = vis.clone(true);
        bVis.position.set(...bridgePos);
        bVis.scale.set(1.18, 1.0, 1.05);
        this.group.add(bVis);
        physics.addStaticTrimeshFromGroup(col, bridgePos, 0, [1.18, 1.0, 1.05]);
      })
      .catch(() => {
        // Fallback walkable stone slab bridge if GLB ever unavailable
        physics.addStaticBox(bridgePos, [5.8, 0.35, 1.8], 0);
      });

    // 2. Enormous Glowing Crystal Clusters (GPU InstancedMesh!) framing waterfalls, overlook, cliffs & sanctuary!
    void assets
      .ensureSanctuaryAsset("Sanctuary_Crystal_Cluster")
      .then((glb) => {
        if (this.disposed) return;
        const spots: [number, number, number, number][] = [
          [-133.5, -108.5, 2.35, 0.4],
          [-134.8, -128.0, 2.55, 1.8],
          [-126.5, -138.0, 2.25, 2.9],
          [-112.0, -134.5, 1.85, 0.9],
          [-101.5, -104.5, 1.75, 2.2],
          [-93.2, -108.5, 1.6, 3.8],
          [-92.5, -127.5, 1.8, 4.7],
          [-114.0, -103.5, 2.05, 5.4],
          [-129.5, -118.0, 2.1, 1.2],
          [-122.0, -106.2, 1.65, 3.1],
          [-122.0, -130.0, 1.65, 0.2],
          [-84.5, -112.5, 1.45, 2.5],
        ];
        this.addInstancedGlb(
          glb,
          spots.map(([x, z, sc, ry]) => ({
            pos: [x, getSanctuaryFloorHeight(x, z) - 0.15, z],
            rot: [0, ry, 0],
            scale: [sc, sc, sc],
          })),
          false,
        );
      })
      .catch(() => undefined);

    // 3. Giant Bioluminescent Cavern Mushrooms (GPU InstancedMesh!) clustered around Overlook, Riverbanks & Ruin Island!
    void assets
      .ensureSanctuaryAsset("Sanctuary_Giant_Mushroom")
      .then((glb) => {
        if (this.disposed) return;
        const mushSpots: [number, number, number, number][] = [
          [-99.5, -110.5, 1.15, 0.5],
          [-96.2, -109.2, 0.78, 2.2],
          [-99.2, -124.2, 1.25, 1.4],
          [-102.0, -126.8, 0.85, 4.1],
          [-114.6, -106.2, 1.25, 0.8],
          [-112.8, -105.0, 0.78, 3.4],
          [-115.5, -125.0, 1.28, 2.6],
          [-128.5, -109.5, 1.48, 1.1],
          [-129.2, -125.5, 1.42, 4.8],
          [-120.5, -131.5, 1.18, 5.2],
          [-127.6, -104.2, 1.18, 0.3],
          [-132.0, -118.5, 1.55, 2.0],
        ];
        const valid: { pos: [number, number, number]; rot: [number, number, number]; scale: [number, number, number] }[] = [];
        for (const [x, z, sc, ry] of mushSpots) {
          const y = getSanctuaryFloorHeight(x, z);
          if (y < SANCTUARY_WATER_Y + 0.15) continue;
          valid.push({ pos: [x, y - 0.1, z], rot: [0, ry, 0], scale: [sc, sc, sc] });
          physics.addStaticCapsule([x, y + sc * 1.4, z], sc * 0.42, sc * 1.3);
        }
        this.addInstancedGlb(glb, valid, false);
      })
      .catch(() => undefined);

    // 4. Luminous Cave Flowers (GPU InstancedMesh!) scattered across mossy sanctuary ledges!
    void assets
      .ensureSanctuaryAsset("Sanctuary_Glowing_Flower")
      .then((glb) => {
        if (this.disposed) return;
        const flowers: { pos: [number, number, number]; rot: [number, number, number]; scale: [number, number, number] }[] = [];
        for (let i = 0; i < 48; i++) {
          const a = rng() * Math.PI * 2;
          const r = 4.0 + Math.sqrt(rng()) * 25.0;
          const x = SANCTUARY_CENTER[0] + Math.cos(a) * r;
          const z = SANCTUARY_CENTER[2] + Math.sin(a) * r * 0.82;
          const y = getSanctuaryFloorHeight(x, z);
          if (y < SANCTUARY_WATER_Y + 0.4 || y > 3.6) continue;
          if (Math.hypot(x - -122.0, z - -118.0) < 5.6) continue;
          const sc = 0.95 + rng() * 0.75;
          flowers.push({ pos: [x, y - 0.02, z], rot: [0, rng() * Math.PI * 2, 0], scale: [sc, sc, sc] });
        }
        this.addInstancedGlb(glb, flowers, false);
      })
      .catch(() => undefined);

    // 5. Monumental Hanging Stalactites & Rising Stalagmites (single GPU InstancedMesh!)
    void assets
      .ensureSanctuaryAsset("Sanctuary_Stalactite")
      .then((glb) => {
        if (this.disposed) return;
        const rocks: { pos: [number, number, number]; rot: [number, number, number]; scale: [number, number, number] }[] = [];
        for (let i = 0; i < 26; i++) {
          const a = (i / 26) * Math.PI * 2 + rng() * 0.25;
          const r = 8.0 + rng() * 24.0;
          const x = SANCTUARY_CENTER[0] + Math.cos(a) * r;
          const z = SANCTUARY_CENTER[2] + Math.sin(a) * r * 0.82;
          const domeH = 23.5 - (r / 34.0) * 6.5;
          const sc = 1.05 + rng() * 1.45;
          rocks.push({
            pos: [x, domeH, z],
            rot: [Math.PI, rng() * Math.PI * 2, (rng() - 0.5) * 0.12],
            scale: [sc * 0.85, sc * 1.25, sc * 0.85],
          });
        }
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2 + 0.15;
          const r = 24.0 + rng() * 7.5;
          const x = SANCTUARY_CENTER[0] + Math.cos(a) * r;
          const z = SANCTUARY_CENTER[2] + Math.sin(a) * r * 0.82;
          const y = getSanctuaryFloorHeight(x, z);
          const sc = 0.95 + rng() * 1.25;
          rocks.push({
            pos: [x, y - 0.3, z],
            rot: [0, rng() * Math.PI * 2, 0],
            scale: [sc, sc * 1.15, sc],
          });
        }
        this.addInstancedGlb(glb, rocks, false);
      })
      .catch(() => undefined);

    // 6. Ancient Weathered Ruin Arches (GPU InstancedMesh!) framing Overlook & Central Sanctuary Island!
    void assets
      .ensureSanctuaryAsset("Sanctuary_Ruin_Arch")
      .then((glb) => {
        if (this.disposed) return;
        const archSpots: [number, number, number, number][] = [
          [-101.2, -118.0, Math.PI * 0.5, 1.15],
          [-113.5, -118.0, Math.PI * 0.5, 1.22],
          [-122.0, -108.5, 0.0, 1.18],
          [-122.0, -127.5, Math.PI, 1.18],
        ];
        this.addInstancedGlb(
          glb,
          archSpots.map(([x, z, ry, sc]) => ({
            pos: [x, getSanctuaryFloorHeight(x, z) - 0.15, z],
            rot: [0, ry, 0],
            scale: [sc, sc, sc],
          })),
          false,
        );
      })
      .catch(() => undefined);
  }

  private createSymbolTexture(sym: SymbolIndex): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#162632";
      ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = "#5eeef8";
      ctx.fillStyle = "#88f6ff";
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeRect(8, 8, 112, 112);

      if (sym === 0) {
        ctx.beginPath();
        ctx.moveTo(64, 24);
        ctx.quadraticCurveTo(100, 54, 64, 102);
        ctx.quadraticCurveTo(28, 54, 64, 24);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(64, 34);
        ctx.lineTo(64, 104);
        ctx.stroke();
      } else if (sym === 1) {
        ctx.beginPath();
        ctx.arc(64, 64, 32, 0.35, Math.PI * 1.65);
        ctx.quadraticCurveTo(54, 64, 64 + Math.cos(0.35) * 32, 64 + Math.sin(0.35) * 32);
        ctx.fill();
      } else if (sym === 2) {
        ctx.beginPath();
        ctx.arc(64, 64, 18, 0, Math.PI * 2);
        ctx.fill();
        for (let r = 0; r < 8; r++) {
          const a = (r / 8) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(64 + Math.cos(a) * 25, 64 + Math.sin(a) * 25);
          ctx.lineTo(64 + Math.cos(a) * 38, 64 + Math.sin(a) * 38);
          ctx.stroke();
        }
      } else {
        for (const y of [44, 64, 84]) {
          ctx.beginPath();
          ctx.moveTo(26, y);
          ctx.quadraticCurveTo(45, y - 12, 64, y);
          ctx.quadraticCurveTo(83, y + 12, 102, y);
          ctx.stroke();
        }
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private syncRingsImmediate(): void {
    for (const p of this.pillars) {
      if (this.conduit2Active) {
        p.currentSymbol = p.targetSymbol;
      }
      const ang = -p.currentSymbol * (Math.PI / 2);
      p.currentAngle = ang;
      p.targetAngle = ang;
      p.rotorGroup.rotation.y = ang;
      if (p.linkedGlbRing) p.linkedGlbRing.rotation.y = ang;
      const aligned = p.currentSymbol === p.targetSymbol;
      p.ringGlowMat.emissive.set(aligned ? "#ffd468" : "#36b4cc");
      p.ringGlowMat.emissiveIntensity = aligned ? 1.55 : 0.42;
    }
    if (this.socketCrystal) {
      this.socketCrystal.visible = !this.fragmentCollected;
      this.socketCrystal.position.y = this.awakened ? 0.72 : 0.0;
    }
  }

  private syncFragmentVisibility(): void {
    const show = !this.fragmentCollected;
    this.fragmentVisual.visible = show;
    if (this.socketCrystal) {
      this.socketCrystal.visible = show;
    }
  }

  private fireConduitPulse(conduitIndex: 1 | 2 | 3): void {
    const c = this.conduits.find((item) => item.index === conduitIndex);
    if (!c) return;
    c.active = true;
    c.pulseProgress = 0;
    c.pulseOrb.visible = true;
  }

  triggerAwakeningSequence(): void {
    if (this.awakeningTime >= 0) return;
    this.awakeningTime = 0;
    this.awakeningCallbackFired = false;
    this.pulseTimer = 3.8;
    for (const c of this.conduits) {
      c.active = true;
      c.pulseProgress = 0;
      c.pulseOrb.visible = true;
    }
  }

  isAwakeningActive(): boolean {
    return this.awakeningTime >= 0 && !this.awakeningCallbackFired;
  }

  finishAwakeningImmediate(): void {
    if (this.awakeningTime < 0) return;
    this.awakeningTime = 3.6;
    this.awakened = true;
    this.barrierMat.uniforms.uDissolve.value = 1.0;
    this.barrierMesh.visible = false;
  }

  highlightUndiscoveredClues(seconds = 14): void {
    this.clueHighlightTimer = Math.max(this.clueHighlightTimer, seconds);
  }

  syncState(state: SanctuarySyncState): void {
    this.pedestalDiscovered = state.pedestalDiscovered;
    this.conduit1Active = state.conduit1Active;
    this.conduit2Active = state.conduit2Active;
    this.conduit3Active = state.conduit3Active;
    this.awakened = state.awakened;
    this.fragmentCollected = state.fragmentFound;
    this.shortcutUnlocked = state.shortcutUnlocked;
    this.cluesFoundSet = new Set(state.cluesFound);

    if (state.lightstoneActivated) {
      this.lightstone.triggerActivationFeedback();
    }

    const activeFlags = [state.conduit1Active, state.conduit2Active, state.conduit3Active];
    for (let i = 0; i < this.conduits.length; i++) {
      const c = this.conduits[i];
      const wasActive = c.active;
      c.active = activeFlags[i] ?? false;
      if (c.active && !wasActive) {
        c.glowLerp = 1;
      } else if (!c.active) {
        c.glowLerp = 0;
        c.pulseProgress = -1;
        c.pulseOrb.visible = false;
      }
    }

    this.syncRingsImmediate();
    if (this.awakened && this.awakeningTime < 0) {
      this.barrierMat.uniforms.uDissolve.value = 1.0;
      this.barrierMesh.visible = false;
    } else if (!this.awakened) {
      this.barrierMat.uniforms.uDissolve.value = 0.0;
      this.barrierMesh.visible = true;
    }
    this.syncFragmentVisibility();
    if (state.shortcutUnlocked && this.shortcutOpenLerp < 0.01) {
      this.shortcutOpenLerp = 1.0;
      this.applyShortcutDoorVisuals(1.0);
    } else if (!state.shortcutUnlocked) {
      this.shortcutOpenLerp = 0.0;
      this.applyShortcutDoorVisuals(0.0);
    }
  }

  private applyShortcutDoorVisuals(open01: number): void {
    const ease = open01 * open01 * (3 - 2 * open01);
    this.shortcutDoorLeft.position.x = -0.6 - ease * 0.92;
    this.shortcutDoorRight.position.x = 0.6 + ease * 0.92;
    this.shortcutArchRuneMat.emissiveIntensity = 0.14 + ease * 1.55;
    this.shortcutPortalGlowMat.opacity = ease * 0.34;
  }

  triggerSanctuaryPulse(): void {
    this.pulseTimer = 3.2;
  }

  getPillarPositions(): Vec3Tuple[] {
    return this.pillars.map((p) => [p.worldPos.x, p.worldPos.y, p.worldPos.z]);
  }

  getCluePositions(): { id: string; ringName: string; position: Vec3Tuple; found: boolean }[] {
    return this.pillars.map((p) => ({
      id: p.clueId,
      ringName: p.ringName,
      position: [p.cluePos.x, p.cluePos.y, p.cluePos.z],
      found: this.cluesFoundSet.has(p.clueId),
    }));
  }

  getConduitPositions(): { index: 1 | 2 | 3; pos: Vec3Tuple; active: boolean }[] {
    return this.conduits.map((c) => ({
      index: c.index,
      pos: [c.pos.x, c.pos.y, c.pos.z],
      active: c.active,
    }));
  }

  getPillarStates(): { ring: string; current: number; target: number; aligned: boolean }[] {
    return this.pillars.map((p) => ({
      ring: p.ringName,
      current: p.currentSymbol,
      target: p.targetSymbol,
      aligned: p.currentSymbol === p.targetSymbol,
    }));
  }

  /** WaterVolumeProvider for Arrival Lagoon, Underground River & Waterfall Pools inside the Hidden Sanctuary. */
  sampleAt(x: number, z: number): {
    surfaceY: number;
    bedY: number;
    shoreDirX: number;
    shoreDirZ: number;
  } | null {
    if (x > -76.0 || x < -154.0 || z > -84.0 || z < -152.0) return null;
    const bedY = getSanctuaryFloorHeight(x, z);
    if (bedY >= SANCTUARY_WATER_Y - 0.04) return null;
    return {
      surfaceY: SANCTUARY_WATER_Y,
      bedY,
      shoreDirX: -1,
      shoreDirZ: 0,
    };
  }

  applyQuality(profile: QualityProfile): void {
    this.reducedMotion = profile.reducedMotion;
    const low = profile.tier === "low";
    const med = profile.tier === "medium";
    this.lightstone.applyQuality(profile);
    this.sporePoints.visible = !low;
    this.mistMat.opacity = low ? 0.14 : 0.28;
    this.shaftMat.uniforms.uOpacity.value = low ? 0.08 : med ? 0.12 : 0.15;
    this.grassMesh.count = low ? 180 : med ? 380 : this.grassMesh.count;
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    sanctuaryDiscovered: boolean,
    sanctuaryLightstoneActivated: boolean,
    hasGroveFragment: boolean,
    hasShrineFragment: boolean,
    interactPressed: boolean,
    interactHint: string,
    callbacks: SanctuaryCallbacks,
  ): InteractionPrompt | null {
    if (!this.group.visible) return null;

    const step = this.reducedMotion ? dt * 0.25 : dt;
    this.elapsed += step;

    if (this.pulseTimer > 0) {
      this.pulseTimer = Math.max(0, this.pulseTimer - dt);
    }
    if (this.clueHighlightTimer > 0) {
      this.clueHighlightTimer = Math.max(0, this.clueHighlightTimer - dt);
    }

    // --- Section 6: Sanctuary Awakening Sequence (3.4s energy surge -> runes glow -> barrier dissolves!) ---
    let awakenBoost = this.awakened ? 0.35 : 0.0;
    if (this.awakeningTime >= 0) {
      const speedMult = this.reducedMotion ? 2.2 : 1.0;
      this.awakeningTime += dt * speedMult;
      const t = clamp01(this.awakeningTime / 3.4);
      awakenBoost = Math.sin(t * Math.PI) * 0.95 + t * 0.35;
      // Dissolve barrier cleanly from t=0.45..0.95
      const dissolve = smoothstep(0.42, 0.95, t);
      this.barrierMat.uniforms.uDissolve.value = dissolve;
      this.barrierMesh.visible = dissolve < 0.99;

      if (t >= 1.0 && !this.awakeningCallbackFired) {
        this.awakeningCallbackFired = true;
        this.awakeningTime = -1;
        this.awakened = true;
        this.barrierMesh.visible = false;
        callbacks.onAwakeningComplete();
      }
    }

    const pulseAmt =
      (this.pulseTimer > 0 ? Math.sin((this.pulseTimer / 3.2) * Math.PI) : 0) + awakenBoost;

    this.waterMat.uniforms.uTime.value = this.elapsed;
    this.waterMat.uniforms.uPulse.value = clamp01(pulseAmt);
    this.waterfallMat.uniforms.uTime.value = this.elapsed;
    this.waterfallMat.uniforms.uPulse.value = clamp01(pulseAmt);
    this.shaftMat.uniforms.uTime.value = this.elapsed;
    this.shaftMat.uniforms.uPulse.value = clamp01(pulseAmt);
    this.grassMat.uniforms.uTime.value = this.elapsed;
    this.grassMat.uniforms.uPulse.value = clamp01(pulseAmt);
    this.barrierMat.uniforms.uTime.value = this.elapsed;
    this.pulseLight.intensity = clamp01(pulseAmt) * 6.8;

    // Animate all 3 Conduits, Ground Energy Channels, Traveling Pulse Orbs & Pedestal Runes!
    let activeCount = 0;
    for (const c of this.conduits) {
      if (c.active) activeCount += 1;
      const targetGlow = c.active ? 1.0 : 0.0;
      c.glowLerp += (targetGlow - c.glowLerp) * Math.min(1, dt * 2.6);
      const shimmer = c.active ? 0.14 * Math.sin(this.elapsed * 3.1 + c.index * 1.4) : 0;
      c.runeMat.emissiveIntensity = 0.14 + c.glowLerp * (1.75 + awakenBoost * 0.6) + shimmer;
      c.crystalMat.emissiveIntensity = 0.18 + c.glowLerp * (2.05 + awakenBoost * 0.7) + shimmer;
      c.channelMat.emissiveIntensity = 0.1 + c.glowLerp * (1.45 + awakenBoost * 0.85) + shimmer;

      if (c.pulseProgress >= 0) {
        c.pulseProgress += dt * 0.72;
        if (c.pulseProgress >= 1.0) {
          c.pulseProgress = -1;
          c.pulseOrb.visible = false;
        } else {
          c.curve.getPoint(c.pulseProgress, c.pulseOrb.position);
          c.pulseOrb.position.y += 0.25;
          const s = 1.4 + Math.sin(c.pulseProgress * Math.PI) * 0.9;
          c.pulseOrb.scale.set(s, s, 1);
          c.pulseOrb.visible = true;
        }
      }
    }

    // Illuminate surrounding Crystal Stream crystals softly when Conduit 01 is active!
    const c1Glow = this.conduits[0]?.glowLerp ?? 0;
    for (const cm of this.conduit1CrystalMats) {
      cm.emissiveIntensity = 0.42 + c1Glow * 1.35 + awakenBoost * 0.45;
    }

    // Central Pedestal carved rune ring grows brighter with each restored conduit (0/3 -> 3/3)!
    this.pedestalRunesMat.emissive.set(this.awakened || this.awakeningTime >= 0 ? "#ffd97d" : "#48e8ff");
    this.pedestalRunesMat.emissiveIntensity =
      0.16 + (activeCount / 3) * 1.25 + awakenBoost * 1.1;

    // Challenge 03 Temporary Fragment Insertion & Return Animation (2.4s)
    if (this.conduit3AnimTime >= 0) {
      this.conduit3AnimTime += dt;
      const t = this.conduit3AnimTime / 2.4;
      if (t >= 1.0) {
        this.conduit3AnimTime = -1;
        this.tempFragLeft.visible = false;
        this.tempFragRight.visible = false;
      } else {
        this.tempFragLeft.visible = true;
        this.tempFragRight.visible = true;
        // Phase 1 (0..0.35): float from Kiro into recesses; Phase 2 (0.35..0.72): spin & energize; Phase 3 (0.72..1): glide back to Kiro!
        const ease = (v: number) => v * v * (3 - 2 * v);
        if (t < 0.35) {
          const u = ease(t / 0.35);
          this.tempFragLeft.position.lerpVectors(this.conduit3StartPos, this.conduit3RecessL, u);
          this.tempFragRight.position.lerpVectors(this.conduit3StartPos, this.conduit3RecessR, u);
          const arc = Math.sin(u * Math.PI) * 0.65;
          this.tempFragLeft.position.y += arc;
          this.tempFragRight.position.y += arc;
        } else if (t < 0.72) {
          const bob = Math.sin(t * 26) * 0.06;
          this.tempFragLeft.position.set(this.conduit3RecessL.x, this.conduit3RecessL.y + bob, this.conduit3RecessL.z);
          this.tempFragRight.position.set(this.conduit3RecessR.x, this.conduit3RecessR.y + bob, this.conduit3RecessR.z);
        } else {
          const u = ease((t - 0.72) / 0.28);
          const backTarget = new THREE.Vector3(playerPos.x, playerPos.y + 1.2, playerPos.z);
          this.tempFragLeft.position.lerpVectors(this.conduit3RecessL, backTarget, u);
          this.tempFragRight.position.lerpVectors(this.conduit3RecessR, backTarget, u);
          const arc = Math.sin(u * Math.PI) * 0.55;
          this.tempFragLeft.position.y += arc;
          this.tempFragRight.position.y += arc;
        }
        this.tempFragLeft.rotation.y += dt * 4.5;
        this.tempFragRight.rotation.y -= dt * 4.5;
      }
    }
    this.conduit3RecessMatL.emissiveIntensity = this.conduit3Active ? 1.85 : hasGroveFragment ? 0.92 : 0.35;
    this.conduit3RecessMatR.emissiveIntensity = this.conduit3Active ? 1.85 : hasShrineFragment ? 0.92 : 0.35;

    // Smoothly slide open the Northeast Carved Stone Doorway Shortcut once Final Fragment is claimed!
    if (this.shortcutUnlocked && this.shortcutOpenLerp < 1.0) {
      this.shortcutOpenLerp = Math.min(1.0, this.shortcutOpenLerp + dt * 0.65);
      this.applyShortcutDoorVisuals(this.shortcutOpenLerp);
    }

    // Animate drifting cavern spores (rise gently upward across the cavern during Sanctuary Awakening!)
    if (this.sporePoints.visible) {
      const attr = this.sporePoints.geometry.getAttribute("position") as THREE.BufferAttribute;
      const liftY = this.awakeningTime >= 0 ? Math.sin(clamp01(this.awakeningTime / 3.4) * Math.PI) * 3.2 : 0;
      for (let i = 0; i < attr.count; i++) {
        const bx = this.sporeBase[i * 3];
        const by = this.sporeBase[i * 3 + 1];
        const bz = this.sporeBase[i * 3 + 2];
        attr.setXYZ(
          i,
          bx + Math.sin(this.elapsed * 0.45 + i * 0.9) * 0.65,
          by + liftY + Math.sin(this.elapsed * 0.62 + i * 1.1) * 0.42,
          bz + Math.cos(this.elapsed * 0.48 + i * 0.7) * 0.65,
        );
      }
      attr.needsUpdate = true;
    }

    // Smoothly rotate sanctuary pillars & GLB rings + update Clue Highlight Halos (Hint 3!)
    for (const p of this.pillars) {
      const diff = p.targetAngle - p.currentAngle;
      if (Math.abs(diff) > 0.002) {
        p.currentAngle += diff * Math.min(1, dt * 8.5);
        p.rotorGroup.rotation.y = p.currentAngle;
        if (p.linkedGlbRing) p.linkedGlbRing.rotation.y = p.currentAngle;
      }
      const showHalo = this.clueHighlightTimer > 0 && !this.conduit2Active && !this.cluesFoundSet.has(p.clueId);
      p.clueHintHalo.visible = showHalo;
      if (showHalo) {
        const hs = 2.1 + Math.sin(this.elapsed * 4.5 + p.index) * 0.35;
        p.clueHintHalo.scale.set(hs, hs, 1);
      }
      p.clueGlowMat.emissiveIntensity = showHalo ? 1.85 : 0.88;
    }
    if (this.socketCrystal && !this.fragmentCollected) {
      this.socketCrystal.visible = true;
      const ty = this.awakened || this.awakeningTime >= 0 ? 0.72 : (activeCount / 3) * 0.35;
      this.socketCrystal.position.y += (ty - this.socketCrystal.position.y) * Math.min(1, dt * 3.2);
    }
    if (!this.fragmentCollected) {
      this.fragmentVisual.rotation.y += dt * (this.awakened ? 1.45 : 0.95);
      this.fragmentVisual.position.y =
        this.mechanismPos.y + (this.awakened ? 2.05 : 1.6) + Math.sin(this.elapsed * 2.2) * 0.12;
    }

    // 1. Trigger First Sanctuary Discovery Line upon surfacing inside the cavern!
    if (!sanctuaryDiscovered && playerPos.x < -86.4 && playerPos.y > SANCTUARY_WATER_Y - 1.1) {
      callbacks.onDiscoverSanctuary();
    }

    // 1b. Discover Central Stone Pedestal as Kiro crosses into view of the central island!
    const mechDist = Math.hypot(playerPos.x - this.mechanismPos.x, playerPos.z - this.mechanismPos.z);
    if (sanctuaryDiscovered && !this.pedestalDiscovered && mechDist <= 13.5) {
      this.pedestalDiscovered = true;
      callbacks.onDiscoverPedestal();
    }

    // Suppress new interactions during the brief Sanctuary Awakening climax
    if (this.isAwakeningActive()) return null;

    // 2. Hidden Sanctuary A Plus TV Lightstone Checkpoint
    const lsPrompt = this.lightstone.update(
      dt,
      playerPos,
      cameraPos,
      interactPressed,
      interactHint,
      () => {
        callbacks.onActivateSanctuaryLightstone();
      },
    );
    if (lsPrompt) {
      return {
        ...lsPrompt,
        label: sanctuaryLightstoneActivated
          ? "Hidden Sanctuary Lightstone · Save Here"
          : "Activate Hidden Sanctuary Lightstone",
      };
    }

    // 3. Sanctuary Moonbreath Recharge Basin (safe return through underwater tunnel!)
    const basinDist = Math.hypot(
      playerPos.x - this.rechargeBasinPos.x,
      playerPos.z - this.rechargeBasinPos.z,
    );
    if (basinDist <= 2.9) {
      if (interactPressed) callbacks.onRechargeMoonbreath();
      return {
        label: "Recharge Moonbreath Aura (120s)",
        actionHint: interactHint,
        kind: "stone",
      };
    }

    // 4. Natural Ancient Stone Doorway Return Shortcut (northeast cavern wall!)
    const shortcutDist = Math.hypot(
      playerPos.x - this.returnSpringPos.x,
      playerPos.z - this.returnSpringPos.z,
    );
    if (shortcutDist <= 3.1) {
      if (this.shortcutUnlocked) {
        if (interactPressed) callbacks.onUseShortcutPassage();
        return {
          label: "Enter Stone Passage → Silent Pond Woodland",
          actionHint: interactHint,
          kind: "stone",
        };
      }
      if (interactPressed) {
        callbacks.onExaminePedestalLocked(activeCount);
      }
      return {
        label: "Ancient Sealed Stone Doorway (Dormant)",
        actionHint: interactHint,
        kind: "boundary",
      };
    }

    // 5. Challenge 01 — Conduit 01 across the Crystal Stream!
    if (!this.conduit1Active) {
      const c1Dist = Math.hypot(playerPos.x - this.conduit1Pos.x, playerPos.z - this.conduit1Pos.z);
      if (c1Dist <= 2.85) {
        if (interactPressed) {
          this.conduit1Active = true;
          this.fireConduitPulse(1);
          this.triggerSanctuaryPulse();
          callbacks.onActivateConduit1();
        }
        return {
          label: "Activate Crystal Stream Conduit (I)",
          actionHint: interactHint,
          kind: "shrine",
        };
      }
    }

    // 6. Challenge 03 — Conduit 03 ("Reconnect the Light" — Two Fragment Recesses facing western waterfalls!)
    if (!this.conduit3Active) {
      const c3Dist = Math.hypot(playerPos.x - this.conduit3Pos.x, playerPos.z - this.conduit3Pos.z);
      if (c3Dist <= 3.2) {
        const ready = hasGroveFragment && hasShrineFragment;
        if (interactPressed) {
          if (!ready) {
            callbacks.onExamineConduit3Missing(!hasGroveFragment, !hasShrineFragment);
          } else {
            this.conduit3Active = true;
            this.conduit3StartPos.set(playerPos.x, playerPos.y + 1.2, playerPos.z);
            this.conduit3AnimTime = 0;
            this.fireConduitPulse(3);
            this.triggerSanctuaryPulse();
            callbacks.onActivateConduit3();
          }
        }
        return {
          label: ready
            ? "Reconnect the Two Light Fragments (Conduit III)"
            : "Examine Resonance Altar (Requires Woodland Fragments)",
          actionHint: interactHint,
          kind: "shrine",
        };
      }
    }

    // 7. Challenge 02 — Three Independently Rotatable Forgotten Symbols Stone Rings (North Conduit II)
    if (!this.conduit2Active) {
      let closestPillar: SanctuaryPillar | null = null;
      let closestDist = 2.6;
      for (const p of this.pillars) {
        const d = Math.hypot(playerPos.x - p.worldPos.x, playerPos.z - p.worldPos.z);
        if (d <= closestDist) {
          closestDist = d;
          closestPillar = p;
        }
      }
      if (closestPillar) {
        if (interactPressed) {
          closestPillar.currentSymbol = ((closestPillar.currentSymbol + 1) % 4) as SymbolIndex;
          closestPillar.targetAngle -= Math.PI / 2;
          const aligned = closestPillar.currentSymbol === closestPillar.targetSymbol;
          closestPillar.ringGlowMat.emissive.set(aligned ? "#ffd468" : "#36b4cc");
          closestPillar.ringGlowMat.emissiveIntensity = aligned ? 1.55 : 0.42;
          callbacks.onRotatePillar(closestPillar.ringName, SYMBOL_NAMES[closestPillar.currentSymbol], aligned);

          if (this.pillars.every((q) => q.currentSymbol === q.targetSymbol)) {
            this.conduit2Active = true;
            this.fireConduitPulse(2);
            this.triggerSanctuaryPulse();
            callbacks.onActivateConduit2();
          }
        }
        return {
          label: `Rotate ${closestPillar.ringName} · ${SYMBOL_NAMES[closestPillar.currentSymbol]}`,
          actionHint: interactHint,
          kind: "shrine",
        };
      }
    }

    // 8. Central Stone Pedestal & Final Light Fragment (3/3)!
    if (mechDist <= 2.95 && !this.fragmentCollected) {
      if (this.awakened) {
        if (interactPressed) {
          this.fragmentCollected = true;
          this.shortcutUnlocked = true;
          this.syncFragmentVisibility();
          this.triggerSanctuaryPulse();
          callbacks.onCollectFinalFragment();
        }
        return {
          label: "Retrieve Final Light Fragment (3/3)",
          actionHint: interactHint,
          kind: "fragment",
        };
      }
      if (interactPressed) {
        callbacks.onExaminePedestalLocked(activeCount);
      }
      return {
        label: `Examine Ancient Pedestal (${activeCount}/3 Connections Restored)`,
        actionHint: interactHint,
        kind: "shrine",
      };
    }

    // 9. Three Exploratory Carved Symbol Clue Tablets (Overlook, Waterfall Grotto, Crystal Stream Bank)
    for (const p of this.pillars) {
      const cd = Math.hypot(playerPos.x - p.cluePos.x, playerPos.z - p.cluePos.z);
      if (cd <= 2.45) {
        if (interactPressed) {
          this.cluesFoundSet.add(p.clueId);
          callbacks.onReadClue(p.clueId, p.clueText);
        }
        return {
          label: `Read ${p.ringName} Carved Clue`,
          actionHint: interactHint,
          kind: "stone",
        };
      }
    }

    return null;
  }

  getActiveParticleCount(): number {
    return (
      (this.sporePoints.visible ? 135 : 0) +
      this.lightstone.getActiveParticleCount()
    );
  }

  dispose(): void {
    this.disposed = true;
    this.lightstone.dispose();
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
  }
}
