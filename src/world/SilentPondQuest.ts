import * as THREE from "three";
import type { AssetManager } from "../engine/AssetManager";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { QualityProfile } from "../engine/QualityManager";
import type { InteractionPrompt, Vec3Tuple } from "../types/game";
import { createSoftOrbTexture } from "./ParticleTexture";

export interface MoonbreathMushroomSpec {
  id: string;
  label: string;
  hint: string;
  position: Vec3Tuple;
}

interface MushroomRuntime {
  spec: MoonbreathMushroomSpec;
  worldPos: THREE.Vector3;
  root: THREE.Group;
  glowSprite: THREE.Sprite;
  particles: THREE.Points;
  particleBase: Float32Array;
  collected: boolean;
}

export interface SilentPondQuestCallbacks {
  onInspectStone: () => void;
  onActivateStone: () => void;
  onRechargeMoonbreath: () => void;
  onCollectMushroom: (id: string, label: string) => void;
  onDiscoverPassage: () => void;
  onExamineDeepSeal: () => void;
}

/**
 * Area 1 — The Silent Pond Quest Elements:
 * 1. Ancient Moonbreath Activation Stone (carved mushroom + water rune tablet, 3 recesses)
 * 2. Three glowing turquoise-cap & violet-stem Moonbreath Mushrooms (Blender Sanctuary_Moonbreath_Mushroom.glb):
 *    - Beneath a large ancient mossy tree (south of pond)
 *    - Near the mist-wet waterfall rocky cascade (northwest of pond)
 *    - Inside a shaded woodland stone alcove (west of pond)
 * 3. Deep Hidden Underwater Cave Entrance Discovery & Carved Lore Stone (at ~11.5m depth):
 *    - Discovers the hidden underwater passage leading to The Hidden Sanctuary (NO fragment on pond floor!)
 */
export class SilentPondQuest {
  readonly group = new THREE.Group();
  readonly stoneWorldPos: THREE.Vector3;
  readonly caveEntrancePos: THREE.Vector3;

  private readonly stoneRoot = new THREE.Group();
  private readonly stoneRuneMat: THREE.MeshStandardMaterial;
  private readonly stoneAuraSprite: THREE.Sprite;
  private readonly stoneAuraMat: THREE.SpriteMaterial;
  private readonly recessMushrooms: THREE.Group[] = [];

  private readonly mushrooms: MushroomRuntime[] = [];

  private readonly caveRuneRoot = new THREE.Group();
  private readonly caveBeaconSprite: THREE.Sprite;
  private readonly caveBeaconMat: THREE.SpriteMaterial;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private elapsed = 0;
  private reducedMotion = false;
  private lowQuality = false;
  private disposed = false;

  constructor(
    stonePos: Vec3Tuple,
    caveEntrancePos: Vec3Tuple,
    mushroomSpecs: MoonbreathMushroomSpec[],
    assets: AssetManager,
    physics: PhysicsWorld,
  ) {
    this.group.name = "SilentPondQuestElements";
    this.stoneWorldPos = new THREE.Vector3(...stonePos);
    this.caveEntrancePos = new THREE.Vector3(...caveEntrancePos);

    // 1. Build Ancient Moonbreath Activation Stone with carved Mushroom + Water symbols & 3 recesses
    const stoneRes = this.buildActivationStone(physics);
    this.stoneRuneMat = stoneRes.runeMat;
    this.stoneAuraSprite = stoneRes.auraSprite;
    this.stoneAuraMat = stoneRes.auraMat;
    this.group.add(this.stoneRoot);

    // 2. Build 3 distinct Moonbreath Mushroom sites (Ancient Tree Hollow, Waterfall Wet Rocks, Shaded Alcove)
    for (const spec of mushroomSpecs) {
      this.buildMoonbreathMushroomSite(spec, assets, physics);
    }

    // 3. Build Deep Underwater Cave Entrance Carved Clue Marker (NO fragment on pond floor — fragment lies inside Hidden Sanctuary!)
    const caveRes = this.buildCavePassageMarker();
    this.caveBeaconSprite = caveRes.beaconSprite;
    this.caveBeaconMat = caveRes.beaconMat;
    this.group.add(this.caveRuneRoot);

    // Upgrade Moonbreath Mushrooms asynchronously to sculpted Blender 5.0 Sanctuary_Moonbreath_Mushroom.glb!
    void assets
      .ensureSanctuaryAsset("Sanctuary_Moonbreath_Mushroom")
      .then((glb) => {
        if (this.disposed) return;
        for (const m of this.mushrooms) {
          const cluster = new THREE.Group();
          for (const [ox, oz, sc, ry] of [
            [0, 0, 1.15, 0.2],
            [-0.24, 0.14, 0.78, 1.8],
            [0.22, -0.1, 0.68, 3.6],
          ]) {
            const inst = glb.clone(true);
            inst.position.set(ox, 0, oz);
            inst.scale.setScalar(sc);
            inst.rotation.y = ry;
            cluster.add(inst);
          }
          // Replace placeholder procedural mushroom child cleanly (keep glowSprite & particles)
          if (m.root.children.length > 0) {
            m.root.children[0].visible = false;
          }
          m.root.add(cluster);
          m.root.visible = !m.collected;
          m.glowSprite.visible = !m.collected;
          m.particles.visible = !this.lowQuality && !m.collected;
        }
        for (const rm of this.recessMushrooms) {
          rm.children.forEach((c) => {
            c.visible = false;
          });
          const inst = glb.clone(true);
          inst.scale.setScalar(0.56);
          rm.add(inst);
        }
      })
      .catch(() => undefined);
  }

  private buildActivationStone(physics: PhysicsWorld): {
    runeMat: THREE.MeshStandardMaterial;
    auraSprite: THREE.Sprite;
    auraMat: THREE.SpriteMaterial;
  } {
    const pos = this.stoneWorldPos;
    this.stoneRoot.position.copy(pos);
    // Face southeast toward Kiro arriving from the Pond Lightstone
    this.stoneRoot.rotation.y = 0.58;

    const stoneMat = new THREE.MeshStandardMaterial({
      color: "#3f4d54",
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: "#284b3c",
      roughness: 0.92,
      flatShading: true,
    });
    this.ownedMaterials.push(stoneMat, mossMat);

    // Stepped ancient plinth
    const baseGeo = new THREE.CylinderGeometry(1.15, 1.38, 0.36, 7);
    const baseMesh = new THREE.Mesh(baseGeo, stoneMat);
    baseMesh.position.y = 0.16;
    baseMesh.receiveShadow = true;
    baseMesh.castShadow = true;
    this.stoneRoot.add(baseMesh);

    // Standing monolith stele
    const steleGeo = new THREE.BoxGeometry(1.28, 2.05, 0.52);
    const stele = new THREE.Mesh(steleGeo, stoneMat);
    stele.position.set(0, 1.28, -0.18);
    stele.castShadow = true;
    stele.receiveShadow = true;
    this.stoneRoot.add(stele);

    // Mossy stone cap
    const capGeo = new THREE.DodecahedronGeometry(0.68, 0);
    const cap = new THREE.Mesh(capGeo, mossMat);
    cap.position.set(0.06, 2.34, -0.18);
    cap.scale.set(1.18, 0.32, 0.72);
    this.stoneRoot.add(cap);

    // Carved Mushroom + Water Bubble Rune Tablet on front face
    const runeTex = this.createCarvedMoonbreathRuneTexture();
    const runeGeo = new THREE.PlaneGeometry(0.96, 1.32);
    const runeMat = new THREE.MeshStandardMaterial({
      map: runeTex,
      emissiveMap: runeTex,
      emissive: new THREE.Color("#45e6f2"),
      emissiveIntensity: 0.45,
      roughness: 0.7,
      transparent: true,
    });
    const runePlane = new THREE.Mesh(runeGeo, runeMat);
    runePlane.position.set(0, 1.34, 0.095);
    this.stoneRoot.add(runePlane);

    // Front altar shelf with 3 carved circular recesses for the 3 Moonbreath Mushrooms
    const shelfGeo = new THREE.BoxGeometry(1.18, 0.24, 0.52);
    const shelf = new THREE.Mesh(shelfGeo, stoneMat);
    shelf.position.set(0, 0.62, 0.26);
    shelf.receiveShadow = true;
    this.stoneRoot.add(shelf);

    const recessGeo = new THREE.CylinderGeometry(0.14, 0.12, 0.06, 10);
    const recessMat = new THREE.MeshStandardMaterial({
      color: "#1b2b34",
      emissive: new THREE.Color("#258a99"),
      emissiveIntensity: 0.3,
      roughness: 0.75,
    });
    this.ownedGeometries.push(baseGeo, steleGeo, capGeo, runeGeo, shelfGeo, recessGeo);
    this.ownedMaterials.push(runeMat, recessMat);
    this.ownedTextures.push(runeTex);

    const recessOffsets = [-0.36, 0, 0.36];
    for (let i = 0; i < 3; i++) {
      const recess = new THREE.Mesh(recessGeo, recessMat);
      recess.position.set(recessOffsets[i], 0.74, 0.3);
      this.stoneRoot.add(recess);

      // Seated miniature glowing Moonbreath Mushroom revealed once stone is activated!
      const seated = this.createGlowingMoonbreathMesh(0.42);
      seated.position.set(recessOffsets[i], 0.76, 0.3);
      seated.visible = false;
      this.stoneRoot.add(seated);
      this.recessMushrooms.push(seated);
    }

    // Soft turquoise magical aura behind the monolith
    const auraTex = createSoftOrbTexture(
      "rgba(166,250,255,0.92)",
      "rgba(58,218,232,0.44)",
      "rgba(24,132,160,0)",
    );
    const auraMat = new THREE.SpriteMaterial({
      map: auraTex,
      color: "#60eef6",
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const auraSprite = new THREE.Sprite(auraMat);
    auraSprite.position.set(0, 1.48, 0.2);
    auraSprite.scale.set(1.9, 1.9, 1);
    this.stoneRoot.add(auraSprite);
    this.ownedMaterials.push(auraMat);
    this.ownedTextures.push(auraTex);

    physics.addStaticCapsule([pos.x, pos.y + 1.0, pos.z], 0.85, 1.0);
    return { runeMat, auraSprite, auraMat };
  }

  private createCarvedMoonbreathRuneTexture(): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 340;
    const ctx = c.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, c.width, c.height);
      // Recessed stone slab border
      ctx.strokeStyle = "rgba(116, 232, 245, 0.72)";
      ctx.lineWidth = 4;
      ctx.strokeRect(18, 18, 220, 304);

      // Upper symbol: protective air bubble dome over gentle waves
      ctx.strokeStyle = "#8ef7ff";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(128, 102, 46, 0, Math.PI * 2);
      ctx.stroke();

      // Inner water wave lines
      ctx.beginPath();
      ctx.moveTo(74, 158);
      ctx.quadraticCurveTo(100, 144, 128, 158);
      ctx.quadraticCurveTo(156, 172, 182, 158);
      ctx.moveTo(82, 178);
      ctx.quadraticCurveTo(106, 166, 128, 178);
      ctx.quadraticCurveTo(150, 190, 174, 178);
      ctx.stroke();

      // Lower trio of stylized carved Moonbreath Mushroom glyphs
      const mCoords = [
        [78, 250, 0.85],
        [128, 236, 1.08],
        [178, 250, 0.85],
      ];
      for (const [mx, my, sc] of mCoords) {
        ctx.save();
        ctx.translate(mx, my);
        ctx.scale(sc, sc);
        ctx.fillStyle = "#5eeef8";
        ctx.beginPath();
        ctx.arc(0, -10, 18, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#b0f8ff";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.lineTo(0, 18);
        ctx.stroke();
        ctx.restore();
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** Creates a signature Moonbreath Mushroom with turquoise glowing cap + violet/deep-blue stem. */
  private createGlowingMoonbreathMesh(scale = 1.0): THREE.Group {
    const g = new THREE.Group();
    const stemMat = new THREE.MeshStandardMaterial({
      color: "#3d2f78",
      emissive: new THREE.Color("#261c5c"),
      emissiveIntensity: 0.45,
      roughness: 0.65,
      flatShading: true,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: "#35d9df",
      emissive: new THREE.Color("#42f5ec"),
      emissiveIntensity: 1.35,
      roughness: 0.32,
      flatShading: true,
    });
    const spotMat = new THREE.MeshBasicMaterial({ color: "#c4ffff" });
    this.ownedMaterials.push(stemMat, capMat, spotMat);

    // Main curved violet stem + domed luminescent turquoise cap
    const stemGeo = new THREE.CylinderGeometry(0.065, 0.105, 0.42, 7);
    const capGeo = new THREE.SphereGeometry(0.24, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.62);
    const spotGeo = new THREE.SphereGeometry(0.032, 6, 5);
    this.ownedGeometries.push(stemGeo, capGeo, spotGeo);

    const buildOne = (ox: number, oz: number, s: number, leanZ: number) => {
      const sub = new THREE.Group();
      sub.position.set(ox, 0, oz);
      sub.scale.setScalar(s);
      sub.rotation.z = leanZ;
      const stem = new THREE.Mesh(stemGeo, stemMat);
      stem.position.y = 0.2;
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.y = 0.36;
      cap.scale.set(1.08, 0.78, 1.08);
      sub.add(stem, cap);

      for (let i = 0; i < 4; i++) {
        const a = i * 1.55 + 0.4;
        const spot = new THREE.Mesh(spotGeo, spotMat);
        spot.position.set(Math.cos(a) * 0.14, 0.47, Math.sin(a) * 0.14);
        sub.add(spot);
      }
      g.add(sub);
    };

    buildOne(0, 0, 1.05, 0.08);
    buildOne(-0.18, 0.12, 0.68, -0.18);
    buildOne(0.17, -0.09, 0.58, 0.2);
    g.scale.setScalar(scale);
    return g;
  }

  private buildMoonbreathMushroomSite(
    spec: MoonbreathMushroomSpec,
    _assets: AssetManager,
    physics: PhysicsWorld,
  ): void {
    const pos = new THREE.Vector3(...spec.position);
    const siteGroup = new THREE.Group();
    siteGroup.position.copy(pos);

    // Distinct environmental landmark framing each Moonbreath Mushroom location!
    const barkMat = new THREE.MeshStandardMaterial({
      color: "#3d2f24",
      roughness: 0.92,
      flatShading: true,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: "#224637",
      roughness: 0.92,
      flatShading: true,
    });
    const rockMat = new THREE.MeshStandardMaterial({
      color: "#36444c",
      roughness: 0.9,
      flatShading: true,
    });
    this.ownedMaterials.push(barkMat, mossMat, rockMat);

    if (spec.id === "mb_tree") {
      // Sculpted gnarled ancient tree trunk & overhanging root hollow right behind the mushroom
      const trunkGeo = new THREE.CylinderGeometry(0.92, 1.55, 6.2, 8);
      const trunk = new THREE.Mesh(trunkGeo, barkMat);
      trunk.position.set(-1.35, 2.9, -1.25);
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      siteGroup.add(trunk);

      const canopyGeo = new THREE.IcosahedronGeometry(2.6, 1);
      const canopy = new THREE.Mesh(canopyGeo, mossMat);
      canopy.position.set(-1.1, 6.2, -1.0);
      canopy.scale.set(1.25, 0.82, 1.2);
      siteGroup.add(canopy);

      const rootGeo = new THREE.CylinderGeometry(0.24, 0.42, 2.6, 6);
      for (const side of [-1, 1]) {
        const root = new THREE.Mesh(rootGeo, barkMat);
        root.position.set(-0.45 + side * 0.72, 0.55, -0.35);
        root.rotation.set(0.68, side * 0.4, side * 0.38);
        siteGroup.add(root);
      }
      this.ownedGeometries.push(trunkGeo, canopyGeo, rootGeo);
      physics.addStaticCapsule([pos.x - 1.35, pos.y + 2.4, pos.z - 1.25], 1.28, 2.4);
    } else if (spec.id === "mb_alcove") {
      // Shaded rocky woodland alcove arch sheltering the third Moonbreath Mushroom
      const rockGeo = new THREE.DodecahedronGeometry(1.45, 0);
      const leftWall = new THREE.Mesh(rockGeo, rockMat);
      leftWall.position.set(-1.45, 1.25, -0.8);
      leftWall.scale.set(1.15, 1.4, 1.25);
      const rightWall = new THREE.Mesh(rockGeo, rockMat);
      rightWall.position.set(1.45, 1.2, -0.95);
      rightWall.scale.set(1.1, 1.35, 1.2);
      const roof = new THREE.Mesh(rockGeo, mossMat);
      roof.position.set(0, 2.55, -1.1);
      roof.scale.set(1.85, 0.65, 1.35);
      siteGroup.add(leftWall, rightWall, roof);
      this.ownedGeometries.push(rockGeo);
      physics.addStaticCapsule([pos.x - 1.45, pos.y + 1.2, pos.z - 0.8], 1.2, 1.2);
      physics.addStaticCapsule([pos.x + 1.45, pos.y + 1.2, pos.z - 0.95], 1.15, 1.2);
    } else {
      // Waterfall wet mossy rock cradle framing Mushroom #2
      const wetRockGeo = new THREE.DodecahedronGeometry(0.92, 0);
      const r1 = new THREE.Mesh(wetRockGeo, rockMat);
      r1.position.set(-0.95, 0.45, -0.75);
      r1.scale.set(1.2, 0.82, 1.1);
      const r2 = new THREE.Mesh(wetRockGeo, mossMat);
      r2.position.set(0.88, 0.35, -0.68);
      r2.scale.set(1.0, 0.62, 0.95);
      siteGroup.add(r1, r2);
      this.ownedGeometries.push(wetRockGeo);
    }

    // The collectible glowing Moonbreath Mushroom cluster itself
    const mushRoot = new THREE.Group();
    const mushMesh = this.createGlowingMoonbreathMesh(1.18);
    mushRoot.add(mushMesh);

    const glowTex = createSoftOrbTexture(
      "rgba(155,252,255,0.92)",
      "rgba(52,226,232,0.44)",
      "rgba(20,120,150,0)",
    );
    const glowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: "#5ff2f0",
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const glowSprite = new THREE.Sprite(glowMat);
    glowSprite.position.set(0, 0.48, 0);
    glowSprite.scale.set(1.45, 1.45, 1);
    mushRoot.add(glowSprite);

    const pCount = 12;
    const pBase = new Float32Array(pCount * 3);
    const pPos = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      const a = (i / pCount) * Math.PI * 2;
      const r = 0.25 + (i % 3) * 0.16;
      pBase[i * 3] = Math.cos(a) * r;
      pBase[i * 3 + 1] = (i / pCount) * 0.95;
      pBase[i * 3 + 2] = Math.sin(a) * r;
      pPos[i * 3] = pBase[i * 3];
      pPos[i * 3 + 1] = pBase[i * 3 + 1];
      pPos[i * 3 + 2] = pBase[i * 3 + 2];
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
    const pMat = new THREE.PointsMaterial({
      map: glowTex,
      color: "#88f8ff",
      size: 0.14,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const particles = new THREE.Points(pGeo, pMat);
    mushRoot.add(particles);

    siteGroup.add(mushRoot);
    this.group.add(siteGroup);
    this.ownedGeometries.push(pGeo);
    this.ownedMaterials.push(glowMat, pMat);
    this.ownedTextures.push(glowTex);

    this.mushrooms.push({
      spec,
      worldPos: pos,
      root: mushRoot,
      glowSprite,
      particles,
      particleBase: pBase,
      collected: false,
    });
  }

  private buildCavePassageMarker(): {
    beaconSprite: THREE.Sprite;
    beaconMat: THREE.SpriteMaterial;
  } {
    // Ancient submerged carved marker flanking the deep hidden underwater cave entrance
    this.caveRuneRoot.position.set(
      this.caveEntrancePos.x + 2.4,
      this.caveEntrancePos.y - 1.35,
      this.caveEntrancePos.z + 2.1,
    );

    const stoneGeo = new THREE.CylinderGeometry(0.42, 0.56, 1.35, 6);
    const stoneMat = new THREE.MeshStandardMaterial({
      color: "#1f3442",
      roughness: 0.88,
      flatShading: true,
    });
    const stone = new THREE.Mesh(stoneGeo, stoneMat);
    stone.position.y = 0.65;
    this.caveRuneRoot.add(stone);

    const runeGeo = new THREE.OctahedronGeometry(0.24, 0);
    const runeMat = new THREE.MeshStandardMaterial({
      color: "#6cf2ff",
      emissive: new THREE.Color("#36d6e8"),
      emissiveIntensity: 1.45,
      roughness: 0.22,
    });
    const rune = new THREE.Mesh(runeGeo, runeMat);
    rune.position.y = 1.48;
    this.caveRuneRoot.add(rune);

    const beaconTex = createSoftOrbTexture(
      "rgba(180,250,255,0.88)",
      "rgba(52,198,220,0.44)",
      "rgba(15,80,120,0)",
    );
    const beaconMat = new THREE.SpriteMaterial({
      map: beaconTex,
      color: "#5ae8f8",
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beaconSprite = new THREE.Sprite(beaconMat);
    beaconSprite.position.set(0, 1.5, 0);
    beaconSprite.scale.set(2.1, 2.1, 1);
    this.caveRuneRoot.add(beaconSprite);

    this.ownedGeometries.push(stoneGeo, runeGeo);
    this.ownedMaterials.push(stoneMat, runeMat, beaconMat);
    this.ownedTextures.push(beaconTex);
    return { beaconSprite, beaconMat };
  }

  syncState(
    collectedMushroomIds: readonly string[],
    stoneActivated: boolean,
  ): void {
    const collectedSet = new Set(collectedMushroomIds);
    for (const m of this.mushrooms) {
      m.collected = collectedSet.has(m.spec.id);
      m.root.visible = !m.collected;
      m.glowSprite.visible = !m.collected;
      m.particles.visible = !this.lowQuality && !m.collected;
    }

    for (let i = 0; i < this.recessMushrooms.length; i++) {
      this.recessMushrooms[i].visible = stoneActivated;
    }
    this.stoneRuneMat.emissiveIntensity = stoneActivated ? 1.45 : 0.48;
    this.stoneAuraMat.opacity = stoneActivated ? 0.72 : 0.34;
    this.caveBeaconMat.opacity = stoneActivated ? 0.72 : 0.5;
  }

  applyQuality(profile: QualityProfile): void {
    this.reducedMotion = profile.reducedMotion;
    this.lowQuality = profile.tier === "low";
    for (const m of this.mushrooms) {
      m.particles.visible = !this.lowQuality && !m.collected;
    }
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    _lumiRescueRequested: boolean,
    collectedMushroomIds: readonly string[],
    stoneActivated: boolean,
    moonbreathActive: boolean,
    passageDiscovered: boolean,
    interactPressed: boolean,
    interactHint: string,
    callbacks: SilentPondQuestCallbacks,
  ): InteractionPrompt | null {
    this.elapsed += this.reducedMotion ? dt * 0.25 : dt;

    // Animate stone aura
    const stonePulse = 1.0 + Math.sin(this.elapsed * 2.2) * 0.08;
    this.stoneAuraSprite.scale.set(1.9 * stonePulse, 1.9 * stonePulse, 1);

    // Animate uncollected Moonbreath Mushrooms & floating spores
    for (let i = 0; i < this.mushrooms.length; i++) {
      const m = this.mushrooms[i];
      if (m.collected) continue;
      const gScale = 1.4 + Math.sin(this.elapsed * 2.6 + i) * 0.14;
      m.glowSprite.scale.set(gScale, gScale, 1);
      if (m.particles.visible) {
        const attr = m.particles.geometry.getAttribute("position") as THREE.BufferAttribute;
        for (let k = 0; k < attr.count; k++) {
          const bx = m.particleBase[k * 3];
          const by = m.particleBase[k * 3 + 1];
          const bz = m.particleBase[k * 3 + 2];
          const yLoop = 0.25 + ((by + this.elapsed * 0.32) % 1.05);
          attr.setXYZ(
            k,
            bx + Math.sin(this.elapsed * 1.4 + k) * 0.08,
            yLoop,
            bz + Math.cos(this.elapsed * 1.2 + k) * 0.08,
          );
        }
        attr.needsUpdate = true;
      }
    }

    // Pulse deep underwater cave entrance marker
    const bScale = 1.95 + Math.sin(this.elapsed * 2.2) * 0.22;
    this.caveBeaconSprite.scale.set(bScale, bScale, 1);

    // Automatic discovery when Kiro dives near the hidden underwater cave entrance (~10.5m)
    const caveDist3D = Math.hypot(
      playerPos.x - this.caveEntrancePos.x,
      playerPos.y + 0.65 - this.caveEntrancePos.y,
      playerPos.z - this.caveEntrancePos.z,
    );
    if (!passageDiscovered && caveDist3D <= 10.5 && playerPos.y < -4.2) {
      callbacks.onDiscoverPassage();
    }

    // --- Interaction Checks ---
    // 1. Ancient Moonbreath Activation Stone
    const stoneDist = Math.hypot(
      playerPos.x - this.stoneWorldPos.x,
      playerPos.z - this.stoneWorldPos.z,
    );
    if (stoneDist <= 3.1) {
      if (stoneActivated) {
        if (interactPressed) callbacks.onRechargeMoonbreath();
        return {
          label: moonbreathActive ? "Refresh Moonbreath Protection" : "Draw Moonbreath Protection",
          actionHint: interactHint,
          kind: "stone",
        };
      }
      if (collectedMushroomIds.length >= 3) {
        if (interactPressed) callbacks.onActivateStone();
        return {
          label: "Place 3 Moonbreath Mushrooms & Activate Stone",
          actionHint: interactHint,
          kind: "stone",
        };
      }
      if (interactPressed) callbacks.onInspectStone();
      return {
        label:
          collectedMushroomIds.length > 0
            ? `Examine Moonbreath Stone (${collectedMushroomIds.length}/3 Mushrooms)`
            : "Examine Carved Moonbreath Stone",
        actionHint: interactHint,
        kind: "stone",
      };
    }

    // 2. Three Moonbreath Mushrooms (collectible anytime once near Silent Pond!)
    for (const m of this.mushrooms) {
      if (m.collected) continue;
      const d = Math.hypot(playerPos.x - m.worldPos.x, playerPos.z - m.worldPos.z);
      if (d <= 2.65) {
        if (interactPressed) {
          m.collected = true;
          m.root.visible = false;
          m.glowSprite.visible = false;
          m.particles.visible = false;
          callbacks.onCollectMushroom(m.spec.id, m.spec.label);
        }
        return {
          label: `Gather ${m.spec.label}`,
          actionHint: interactHint,
          kind: "mushroom",
        };
      }
    }

    // 3. Underwater Carved Stone beside the Hidden Cave Entrance (clear Moonbreath hint before diving through!)
    const runeDist3D = Math.hypot(
      playerPos.x - this.caveRuneRoot.position.x,
      playerPos.y + 0.65 - (this.caveRuneRoot.position.y + 1.0),
      playerPos.z - this.caveRuneRoot.position.z,
    );
    if (runeDist3D <= 3.6) {
      if (interactPressed) callbacks.onExamineDeepSeal();
      return {
        label: moonbreathActive
          ? "Hidden Underwater Passage · Swim West Into Tunnel"
          : "Examine Underwater Passage Carving (Needs Moonbreath)",
        actionHint: interactHint,
        kind: "stone",
      };
    }

    return null;
  }

  dispose(): void {
    this.disposed = true;
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
  }
}
