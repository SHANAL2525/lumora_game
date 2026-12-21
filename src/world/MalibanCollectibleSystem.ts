import * as THREE from "three";
import { MALIBAN_PRODUCTS, MALIBAN_PRODUCT_ORDER } from "../config/malibanCatalog";
import type { AssetManager } from "../engine/AssetManager";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { QualityProfile } from "../engine/QualityManager";
import type {
  InteractionPrompt,
  MalibanCollectibleAvailability,
  MalibanCollectibleDefinition,
  MalibanCollectionSaveState,
  MalibanCollectionSnapshot,
  MalibanProductId,
  Vec3Tuple,
} from "../types/game";
import { createSoftOrbTexture } from "./ParticleTexture";

export interface MalibanShopDisplayPlacement {
  id: string;
  position: Vec3Tuple;
  rotationY: number;
  scale?: number;
  /** Decorative stocked shelf products (non-collectible merchandising display). */
  stockedShelves?: boolean;
}

export interface MalibanCratePropPlacement {
  id: string;
  position: Vec3Tuple;
  rotationY: number;
  scale?: number;
  withCollider?: boolean;
  /** Places a fitted oak top plank flush on the crate rim when displaying a collectible on top. */
  withLid?: boolean;
}

export interface MalibanShopStallConfig {
  id: string;
  center: Vec3Tuple;
  rotationY: number;
  displays: MalibanShopDisplayPlacement[];
  crates: MalibanCratePropPlacement[];
}

export interface MalibanWorldConfig {
  collectibles: MalibanCollectibleDefinition[];
  shopStall?: MalibanShopStallConfig;
  ambientCrates: MalibanCratePropPlacement[];
}

interface CollectibleRuntime {
  def: MalibanCollectibleDefinition;
  root: THREE.Group;
  modelPivot: THREE.Group;
  lod0Holder: THREE.Group;
  lod1Holder: THREE.Group;
  hasLod0Mesh: boolean;
  hasLod1Mesh: boolean;
  usingLod0: boolean;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  haloSprite: THREE.Sprite;
  haloMat: THREE.SpriteMaterial;
  contactShadow: THREE.Mesh;
  rareSparkles: THREE.Points | null;
  rareSparkleBase: Float32Array | null;
  worldPos: THREE.Vector3;
  baseLocalY: number;
  baseScale: number;
  baseTiltX: number;
  available: boolean;
  collected: boolean;
  collecting: boolean;
  collectProgress: number;
  phaseOffset: number;
}

interface ShelfStockRuntime {
  productId: MalibanProductId;
  holder: THREE.Group;
  lod0: THREE.Group;
  lod1: THREE.Group;
  hasLod0: boolean;
  hasLod1: boolean;
  usingLod0: boolean;
  worldPos: THREE.Vector3;
}

const INTERACT_RADIUS_SQ = 2.65 * 2.65;
const HIGHLIGHT_RADIUS_SQ = 7.2 * 7.2;
const ANIM_ACTIVE_RADIUS_SQ = 24.0 * 24.0;
const LOD_HIGH_ENTER_SQ = 14.0 * 14.0;
const LOD_HIGH_EXIT_SQ = 16.5 * 16.5;
const COLLECT_ANIM_DURATION = 0.56;
const RARE_SPARKLE_COUNT = 6;

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, "rgba(10, 14, 18, 0.58)");
    grad.addColorStop(0.55, "rgba(10, 14, 18, 0.26)");
    grad.addColorStop(1, "rgba(10, 14, 18, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Reusable, performance-optimized Maliban Product Collectible & Branded World Prop System.
 *
 * - Uses genuine cached Maliban GLB & LOD1 models with 100% preserved embedded packaging textures
 * - Automatically switches LOD0 <-> LOD1 by quality tier, device class, and camera distance
 * - Shared textures & geometries across collectibles, realistic contact shadows, frustum culling
 * - Subtle warm-gold approach highlight + restrained golden sparkle for rare Classique Tins
 * - Smooth rise-and-fade collection animation, duplicate-collection lock, and save persistence
 */
export class MalibanCollectibleSystem {
  readonly group = new THREE.Group();

  private readonly assets: AssetManager;
  private readonly config: MalibanWorldConfig;
  private readonly items: CollectibleRuntime[] = [];
  private readonly shelfStocks: ShelfStockRuntime[] = [];
  private readonly propsRoot = new THREE.Group();
  private readonly collectiblesRoot = new THREE.Group();

  private readonly shadowTex: THREE.CanvasTexture;
  private readonly shadowGeo: THREE.PlaneGeometry;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly ringGeo: THREE.RingGeometry;
  private readonly haloTex: THREE.CanvasTexture;
  private readonly rareSparkleTex: THREE.CanvasTexture;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  private useHighDetailModels = false;
  private shadowsEnabled = true;
  private reducedMotion = false;
  private lowQuality = false;
  private isTouchDevice = false;
  private elapsed = 0;
  private lodCheckAccum = 0.25;
  private disposed = false;

  constructor(
    config: MalibanWorldConfig,
    assets: AssetManager,
    physics: PhysicsWorld,
    initialSaved: MalibanCollectionSaveState,
    isTouchDevice: boolean,
  ) {
    this.group.name = "MalibanCollectiblesAndBrandWorld";
    this.propsRoot.name = "MalibanBrandedProps";
    this.collectiblesRoot.name = "MalibanCollectibleItems";
    this.group.add(this.propsRoot, this.collectiblesRoot);

    this.assets = assets;
    this.config = config;
    this.isTouchDevice = isTouchDevice;

    // Shared lightweight decals & geometries (single GPU allocation across all collectibles!)
    this.shadowTex = createContactShadowTexture();
    this.shadowGeo = new THREE.PlaneGeometry(1, 1);
    this.shadowGeo.rotateX(-Math.PI / 2);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    this.ringGeo = new THREE.RingGeometry(0.26, 0.34, 24);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.haloTex = createSoftOrbTexture(
      "rgba(255, 240, 195, 0.85)",
      "rgba(233, 196, 120, 0.36)",
      "rgba(233, 196, 120, 0)",
    );
    this.rareSparkleTex = createSoftOrbTexture(
      "rgba(255, 248, 210, 0.95)",
      "rgba(244, 198, 102, 0.55)",
      "rgba(233, 174, 72, 0)",
    );
    this.ownedGeometries.push(this.shadowGeo, this.ringGeo);
    this.ownedMaterials.push(this.shadowMat);

    // 1. Build branded wooden shop stall & ambient delivery crates
    if (config.shopStall) {
      this.buildShopStall(config.shopStall, physics);
    }
    for (const crate of config.ambientCrates) {
      this.mountDeliveryCrate(crate, physics);
    }

    // 2. Build all configured Maliban collectibles (skipping already-collected IDs cleanly!)
    const collectedSet = new Set(initialSaved.collectedIds);
    for (let i = 0; i < config.collectibles.length; i++) {
      const def = config.collectibles[i];
      if (def.supportCrate) {
        this.mountDeliveryCrate(
          {
            id: `${def.id}_crate`,
            position: def.supportCrate.position,
            rotationY: def.supportCrate.rotationY,
            scale: def.supportCrate.scale ?? 2.05,
            withCollider: true,
            withLid: true,
          },
          physics,
        );
      }
      this.buildCollectibleItem(def, i, collectedSet.has(def.id));
    }
  }

  private buildShopStall(stall: MalibanShopStallConfig, physics: PhysicsWorld): void {
    // Rustic warm-oak village awning canopy framing the Maliban product displays organically into Willowbrook
    const stallGroup = new THREE.Group();
    stallGroup.name = stall.id;
    stallGroup.position.set(stall.center[0], stall.center[1], stall.center[2]);
    stallGroup.rotation.y = stall.rotationY;

    const timberMat = new THREE.MeshStandardMaterial({
      color: "#5b3f29",
      roughness: 0.9,
      metalness: 0.03,
      flatShading: true,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: "#7f2d28",
      roughness: 0.86,
      metalness: 0.02,
      flatShading: true,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: "#d4a657",
      roughness: 0.72,
      metalness: 0.14,
      flatShading: true,
    });
    this.ownedMaterials.push(timberMat, canopyMat, trimMat);

    // Four timber corner posts supporting a pitched wooden/canvas village awning
    const postGeo = new THREE.BoxGeometry(0.14, 2.38, 0.14);
    const postOffsets: [number, number][] = [
      [-1.38, -0.78],
      [1.38, -0.78],
      [-1.38, 0.78],
      [1.38, 0.78],
    ];
    for (const [px, pz] of postOffsets) {
      const post = new THREE.Mesh(postGeo, timberMat);
      post.position.set(px, 1.19, pz);
      post.castShadow = true;
      post.receiveShadow = true;
      stallGroup.add(post);
    }

    // Crossbeams & pitched village stall awning (subtle crimson & gold trim matching Maliban heritage & Willowbrook roofs)
    const beamGeo = new THREE.BoxGeometry(2.96, 0.12, 0.12);
    for (const bz of [-0.78, 0.78]) {
      const beam = new THREE.Mesh(beamGeo, timberMat);
      beam.position.set(0, 2.32, bz);
      beam.castShadow = true;
      stallGroup.add(beam);
    }

    const roofGeo = new THREE.BoxGeometry(3.16, 0.1, 1.98);
    const roof = new THREE.Mesh(roofGeo, canopyMat);
    roof.position.set(0, 2.48, 0.06);
    roof.rotation.x = 0.16;
    roof.castShadow = true;
    roof.receiveShadow = true;
    stallGroup.add(roof);

    const valenceGeo = new THREE.BoxGeometry(3.12, 0.14, 0.08);
    const valence = new THREE.Mesh(valenceGeo, trimMat);
    valence.position.set(0, 2.26, 0.96);
    stallGroup.add(valence);

    // Subtle rustic warm hanging village lamp under the wooden stall eaves (fits Willowbrook dawn aesthetic)
    const lampFrameGeo = new THREE.CylinderGeometry(0.08, 0.1, 0.22, 6);
    const lampGlassMat = new THREE.MeshStandardMaterial({
      color: "#ffdda0",
      emissive: new THREE.Color("#ffaa48"),
      emissiveIntensity: 1.65,
      roughness: 0.3,
    });
    const lampMesh = new THREE.Mesh(lampFrameGeo, lampGlassMat);
    lampMesh.position.set(0, 2.08, 0.72);
    stallGroup.add(lampMesh);

    const lampHaloMat = new THREE.SpriteMaterial({
      map: this.haloTex,
      color: "#ffbe68",
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const lampHalo = new THREE.Sprite(lampHaloMat);
    lampHalo.position.set(0, 2.08, 0.72);
    lampHalo.scale.set(1.25, 1.25, 1);
    stallGroup.add(lampHalo);

    // Grounded contact shadow beneath the shop apron
    const stallShadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    stallShadow.position.set(0, 0.025, 0);
    stallShadow.scale.set(3.6, 1, 2.3);
    stallGroup.add(stallShadow);

    this.ownedGeometries.push(postGeo, beamGeo, roofGeo, valenceGeo, lampFrameGeo);
    this.ownedMaterials.push(lampGlassMat, lampHaloMat);
    this.propsRoot.add(stallGroup);

    // Mount supplied Maliban_Product_Display.glb shelves inside the stall
    for (const disp of stall.displays) {
      this.mountProductDisplay(disp, physics);
    }
    for (const crate of stall.crates) {
      this.mountDeliveryCrate(crate, physics);
    }
  }

  private mountProductDisplay(spec: MalibanShopDisplayPlacement, physics: PhysicsWorld): void {
    const scale = spec.scale ?? 1.92;
    const wrapper = new THREE.Group();
    wrapper.name = spec.id;
    wrapper.position.set(spec.position[0], spec.position[1], spec.position[2]);
    wrapper.rotation.y = spec.rotationY;

    const propHolder = new THREE.Group();
    propHolder.scale.setScalar(scale);
    wrapper.add(propHolder);

    // Grounded contact shadow right under the wooden display footprint
    const shadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    shadow.position.set(0, 0.02, 0);
    shadow.scale.set(0.62 * scale, 1, 0.42 * scale);
    wrapper.add(shadow);

    this.propsRoot.add(wrapper);

    // Simple box collider matching 0.50 x 0.90 x 0.27 * scale
    physics.addStaticBox(
      [spec.position[0], spec.position[1] + 0.45 * scale, spec.position[2]],
      [0.26 * scale, 0.45 * scale, 0.15 * scale],
      spec.rotationY,
    );

    const cachedProp = this.assets.getMalibanPropAsset("product_display");
    if (cachedProp) {
      propHolder.add(this.clonePropForWorld(cachedProp));
    } else {
      void this.assets
        .ensureMalibanProp("product_display")
        .then((loaded) => {
          if (this.disposed) return;
          propHolder.add(this.clonePropForWorld(loaded));
        })
        .catch(() => undefined);
    }

    // Stock the 4 wooden shelves flush at exact measured local Y heights (0.064, 0.284, 0.514, 0.734)
    // Keep low-profile horizontal packets on top shelf so the red Maliban header logo stays 100% unobstructed!
    if (spec.stockedShelves) {
      const shelfLayout: {
        y: number;
        items: { id: MalibanProductId; x: number; z?: number; rotY?: number; tiltX?: number; scaleMul?: number }[];
      }[] = [
        {
          y: 0.734, // Top shelf: low-profile Real Chocolate Cream & Classique Tin (clears header logo!)
          items: [
            { id: "real_chocolate_cream", x: -0.105, z: 0.04, rotY: 0.05, scaleMul: 0.88 },
            { id: "classique_tin", x: 0.1, z: 0.035, rotY: -0.1, tiltX: 0.12, scaleMul: 0.85 },
          ],
        },
        {
          y: 0.514, // Upper-mid shelf: Gift Selection & Fresh Milk cartons
          items: [
            { id: "gift_selection", x: -0.105, z: 0.02, rotY: 0.06 },
            { id: "fresh_milk", x: 0.05, z: 0.02, rotY: -0.04 },
            { id: "fresh_milk", x: 0.145, z: 0.02, rotY: 0.05 },
          ],
        },
        {
          y: 0.284, // Lower-mid shelf: Gold Marie & Real Chocolate Cream
          items: [
            { id: "gold_marie", x: -0.1, z: 0.02, rotY: 0.04 },
            { id: "real_chocolate_cream", x: 0.11, z: 0.03, rotY: -0.08 },
          ],
        },
        {
          y: 0.064, // Bottom shelf: Classique Tin (tilted so lid reads clearly) & Gift Selection
          items: [
            { id: "classique_tin", x: -0.1, z: 0.02, rotY: 0.12, tiltX: 0.34 },
            { id: "gift_selection", x: 0.11, z: 0.02, rotY: -0.08 },
          ],
        },
      ];

      wrapper.updateMatrixWorld(true);
      for (const shelf of shelfLayout) {
        for (const item of shelf.items) {
          const prodSpec = MALIBAN_PRODUCTS[item.id];
          const holder = new THREE.Group();
          holder.position.set(item.x, shelf.y + (item.tiltX ? 0.018 : 0.0), item.z ?? 0.02);
          holder.rotation.set(item.tiltX ?? 0, item.rotY ?? 0, 0);
          holder.scale.setScalar(prodSpec.shelfScale * (item.scaleMul ?? 1.0));

          const lod0 = new THREE.Group();
          const lod1 = new THREE.Group();
          lod0.visible = false;
          lod1.visible = true;
          holder.add(lod0, lod1);
          propHolder.add(holder);

          const worldPos = new THREE.Vector3();
          holder.getWorldPosition(worldPos);

          const stock: ShelfStockRuntime = {
            productId: item.id,
            holder,
            lod0,
            lod1,
            hasLod0: false,
            hasLod1: false,
            usingLod0: false,
            worldPos,
          };
          this.shelfStocks.push(stock);
          this.attachProductMeshesToStock(stock);
        }
      }
    }
  }

  private mountDeliveryCrate(spec: MalibanCratePropPlacement, physics: PhysicsWorld): void {
    const scale = spec.scale ?? 2.05;
    const wrapper = new THREE.Group();
    wrapper.name = spec.id;
    wrapper.position.set(spec.position[0], spec.position[1], spec.position[2]);
    wrapper.rotation.y = spec.rotationY;

    const holder = new THREE.Group();
    holder.scale.setScalar(scale);
    wrapper.add(holder);

    if (spec.withLid) {
      const lidGeo = new THREE.BoxGeometry(0.39, 0.014, 0.275);
      const lidMat = new THREE.MeshStandardMaterial({
        color: "#805c3d",
        roughness: 0.88,
        metalness: 0.03,
        flatShading: true,
      });
      const lidMesh = new THREE.Mesh(lidGeo, lidMat);
      lidMesh.position.set(0, 0.193, 0);
      lidMesh.castShadow = this.shadowsEnabled;
      lidMesh.receiveShadow = true;
      holder.add(lidMesh);
      this.ownedGeometries.push(lidGeo);
      this.ownedMaterials.push(lidMat);
    }

    // Subtle grounded contact shadow beneath wooden crate
    const shadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    shadow.position.set(0, 0.02, 0);
    shadow.scale.set(0.52 * scale, 1, 0.42 * scale);
    wrapper.add(shadow);

    this.propsRoot.add(wrapper);

    if (spec.withCollider !== false) {
      // Exact box collider matching crate outer dims (0.402 x 0.19 x 0.289 * scale)
      physics.addStaticBox(
        [spec.position[0], spec.position[1] + 0.095 * scale, spec.position[2]],
        [0.205 * scale, 0.095 * scale, 0.148 * scale],
        spec.rotationY,
      );
    }

    const cachedProp = this.assets.getMalibanPropAsset("delivery_crate");
    if (cachedProp) {
      holder.add(this.clonePropForWorld(cachedProp));
    } else {
      void this.assets
        .ensureMalibanProp("delivery_crate")
        .then((loaded) => {
          if (this.disposed) return;
          holder.add(this.clonePropForWorld(loaded));
        })
        .catch(() => undefined);
    }
  }

  private clonePropForWorld(src: THREE.Group): THREE.Group {
    const clone = src.clone(true);
    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = this.shadowsEnabled;
        m.receiveShadow = true;
        m.frustumCulled = true;
      }
    });
    return clone;
  }

  private buildCollectibleItem(
    def: MalibanCollectibleDefinition,
    index: number,
    alreadyCollected: boolean,
  ): void {
    const spec = MALIBAN_PRODUCTS[def.productId];
    const baseScale = def.scale ?? spec.worldScale;
    const baseTiltX = def.tiltX ?? spec.tiltX;
    const isRare = def.rarity === "rare" || spec.rarity === "rare";

    const root = new THREE.Group();
    root.name = `MalibanCollectible_${def.id}`;
    root.position.set(def.position[0], def.position[1], def.position[2]);
    root.rotation.y = def.rotationY;

    // Grounded contact shadow right beneath product footprint
    const contactShadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    contactShadow.position.set(0, 0.012, 0);
    contactShadow.scale.set(0.56, 1, 0.44);
    root.add(contactShadow);

    // Subtle warm-gold base discovery ring (only softly glows as Kiro nears; never an intrusive ad sign!)
    const ringMat = new THREE.MeshBasicMaterial({
      color: isRare ? "#ffd86b" : "#e9c478",
      transparent: true,
      opacity: isRare ? 0.24 : 0.12,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const ringMesh = new THREE.Mesh(this.ringGeo, ringMat);
    ringMesh.position.set(0, 0.018, 0);
    ringMesh.scale.setScalar(isRare ? 1.18 : 0.95);
    root.add(ringMesh);
    this.ownedMaterials.push(ringMat);

    // Soft subtle warm-gold halo behind product when approaching
    const haloMat = new THREE.SpriteMaterial({
      map: this.haloTex,
      color: isRare ? "#ffdf82" : "#f2cf88",
      transparent: true,
      opacity: isRare ? 0.26 : 0.08,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const haloSprite = new THREE.Sprite(haloMat);
    haloSprite.position.set(0, 0.24, 0);
    haloSprite.scale.setScalar(isRare ? 0.95 : 0.68);
    root.add(haloSprite);
    this.ownedMaterials.push(haloMat);

    // Optional restrained golden sparkle motes strictly for rare Classique Tins
    let rareSparkles: THREE.Points | null = null;
    let rareSparkleBase: Float32Array | null = null;
    if (isRare) {
      rareSparkleBase = new Float32Array(RARE_SPARKLE_COUNT * 3);
      const posArr = new Float32Array(RARE_SPARKLE_COUNT * 3);
      for (let s = 0; s < RARE_SPARKLE_COUNT; s++) {
        const a = (s / RARE_SPARKLE_COUNT) * Math.PI * 2;
        const r = 0.2 + (s % 3) * 0.09;
        const y = 0.08 + (s % 4) * 0.12;
        rareSparkleBase[s * 3] = Math.cos(a) * r;
        rareSparkleBase[s * 3 + 1] = y;
        rareSparkleBase[s * 3 + 2] = Math.sin(a) * r;
        posArr[s * 3] = rareSparkleBase[s * 3];
        posArr[s * 3 + 1] = y;
        posArr[s * 3 + 2] = rareSparkleBase[s * 3 + 2];
      }
      const spGeo = new THREE.BufferGeometry();
      spGeo.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
      const spMat = new THREE.PointsMaterial({
        map: this.rareSparkleTex,
        color: "#ffe394",
        size: 0.11,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      rareSparkles = new THREE.Points(spGeo, spMat);
      rareSparkles.frustumCulled = true;
      root.add(rareSparkles);
      this.ownedGeometries.push(spGeo);
      this.ownedMaterials.push(spMat);
    }

    // Product model pivot (tilted slightly on Classique Tin so circular lid artwork faces player cleanly!)
    const modelPivot = new THREE.Group();
    const baseLocalY = baseTiltX > 0.05 ? Math.sin(baseTiltX) * 0.11 * baseScale + 0.01 : 0.006;
    modelPivot.position.set(0, baseLocalY, 0);
    modelPivot.rotation.x = baseTiltX;
    modelPivot.scale.setScalar(baseScale);

    const lod0Holder = new THREE.Group();
    const lod1Holder = new THREE.Group();
    lod0Holder.visible = false;
    lod1Holder.visible = true;
    modelPivot.add(lod0Holder, lod1Holder);
    root.add(modelPivot);

    root.visible = !alreadyCollected && def.availability === "always";
    this.collectiblesRoot.add(root);

    const runtime: CollectibleRuntime = {
      def,
      root,
      modelPivot,
      lod0Holder,
      lod1Holder,
      hasLod0Mesh: false,
      hasLod1Mesh: false,
      usingLod0: false,
      ringMesh,
      ringMat,
      haloSprite,
      haloMat,
      contactShadow,
      rareSparkles,
      rareSparkleBase,
      worldPos: new THREE.Vector3(...def.position),
      baseLocalY,
      baseScale,
      baseTiltX,
      available: def.availability === "always",
      collected: alreadyCollected,
      collecting: false,
      collectProgress: 0,
      phaseOffset: index * 1.37,
    };
    this.items.push(runtime);

    // Mount cached LOD1 immediately (or stream asynchronously if not preloaded yet)
    if (!alreadyCollected) {
      this.attachProductMeshesToItem(runtime);
    }
  }

  private attachProductMeshesToItem(item: CollectibleRuntime): void {
    const cached = this.assets.getMalibanProductAsset(item.def.productId);
    if (cached?.lodScene && !item.hasLod1Mesh) {
      item.lod1Holder.add(this.cloneProductModel(cached.lodScene, false));
      item.hasLod1Mesh = true;
    } else if (!item.hasLod1Mesh) {
      void this.assets
        .ensureMalibanProduct(item.def.productId, "lod")
        .then((loaded) => {
          if (this.disposed || item.collected || item.hasLod1Mesh) return;
          item.lod1Holder.add(this.cloneProductModel(loaded, false));
          item.hasLod1Mesh = true;
          this.syncItemLodVisibility(item);
        })
        .catch(() => undefined);
    }

    if (this.useHighDetailModels) {
      this.ensureHighMeshForItem(item);
    }
    this.syncItemLodVisibility(item);
  }

  private ensureHighMeshForItem(item: CollectibleRuntime): void {
    if (item.hasLod0Mesh || item.collected) return;
    const cached = this.assets.getMalibanProductAsset(item.def.productId);
    if (cached?.highScene) {
      item.lod0Holder.add(this.cloneProductModel(cached.highScene, true));
      item.hasLod0Mesh = true;
      this.syncItemLodVisibility(item);
      return;
    }
    void this.assets
      .ensureMalibanProduct(item.def.productId, "high")
      .then((loaded) => {
        if (this.disposed || item.collected || item.hasLod0Mesh) return;
        item.lod0Holder.add(this.cloneProductModel(loaded, true));
        item.hasLod0Mesh = true;
        this.syncItemLodVisibility(item);
      })
      .catch(() => undefined);
  }

  private attachProductMeshesToStock(stock: ShelfStockRuntime): void {
    const cached = this.assets.getMalibanProductAsset(stock.productId);
    if (cached?.lodScene && !stock.hasLod1) {
      stock.lod1.add(this.cloneProductModel(cached.lodScene, false));
      stock.hasLod1 = true;
    } else if (!stock.hasLod1) {
      void this.assets
        .ensureMalibanProduct(stock.productId, "lod")
        .then((loaded) => {
          if (this.disposed || stock.hasLod1) return;
          stock.lod1.add(this.cloneProductModel(loaded, false));
          stock.hasLod1 = true;
        })
        .catch(() => undefined);
    }

    if (this.useHighDetailModels) {
      this.ensureHighMeshForStock(stock);
    }
  }

  private ensureHighMeshForStock(stock: ShelfStockRuntime): void {
    if (stock.hasLod0) return;
    const cached = this.assets.getMalibanProductAsset(stock.productId);
    if (cached?.highScene) {
      stock.lod0.add(this.cloneProductModel(cached.highScene, false));
      stock.hasLod0 = true;
      return;
    }
    void this.assets
      .ensureMalibanProduct(stock.productId, "high")
      .then((loaded) => {
        if (this.disposed || stock.hasLod0) return;
        stock.lod0.add(this.cloneProductModel(loaded, false));
        stock.hasLod0 = true;
      })
      .catch(() => undefined);
  }

  /**
   * Clones scene hierarchy cleanly while sharing geometries, materials, and original embedded textures.
   */
  private cloneProductModel(src: THREE.Group, castShadow: boolean): THREE.Group {
    const clone = src.clone(true);
    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = castShadow && this.shadowsEnabled;
        m.receiveShadow = true;
        m.frustumCulled = true;
      }
    });
    return clone;
  }

  private syncItemLodVisibility(item: CollectibleRuntime): void {
    const showHigh = this.useHighDetailModels && item.usingLod0 && item.hasLod0Mesh;
    item.lod0Holder.visible = showHigh;
    item.lod1Holder.visible = !showHigh;
  }

  applyQuality(profile: QualityProfile, isTouchDevice = this.isTouchDevice): void {
    this.isTouchDevice = isTouchDevice;
    this.lowQuality = profile.tier === "low";
    this.reducedMotion = profile.reducedMotion;
    this.shadowsEnabled = profile.shadowsEnabled;
    // Main high-detail GLBs on High/Ultra desktop; lightweight LOD1 on Mobile / Low / Medium!
    this.useHighDetailModels =
      !isTouchDevice && (profile.tier === "high" || profile.tier === "ultra");

    for (const item of this.items) {
      if (this.useHighDetailModels && !item.collected) {
        this.ensureHighMeshForItem(item);
      } else {
        item.usingLod0 = false;
      }
      this.syncItemLodVisibility(item);
      if (item.rareSparkles) {
        item.rareSparkles.visible = !this.lowQuality && !item.collected && item.available;
      }
      item.lod0Holder.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).castShadow = this.shadowsEnabled;
        }
      });
    }

    for (const stock of this.shelfStocks) {
      if (this.useHighDetailModels) {
        this.ensureHighMeshForStock(stock);
      } else {
        stock.usingLod0 = false;
        stock.lod0.visible = false;
        stock.lod1.visible = true;
      }
    }

    this.propsRoot.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        if (m.material !== this.shadowMat) {
          m.castShadow = this.shadowsEnabled;
        }
      }
    });
    this.lodCheckAccum = 0.25;
  }

  /** Syncs story availability ("always", "trail_open", "after_lumi_awakened") and persisted collected IDs. */
  syncState(
    saved: MalibanCollectionSaveState,
    trailOpen: boolean,
    lumiAwakened: boolean,
  ): void {
    const collectedSet = new Set(saved.collectedIds);
    for (const item of this.items) {
      const avail = this.isAvailabilityMet(item.def.availability, trailOpen, lumiAwakened);
      item.available = avail;
      if (collectedSet.has(item.def.id)) {
        item.collected = true;
        if (!item.collecting) {
          item.root.visible = false;
        }
      } else {
        item.collected = false;
        item.collecting = false;
        item.collectProgress = 0;
        item.root.visible = avail;
        item.modelPivot.position.y = item.baseLocalY;
        item.modelPivot.rotation.set(item.baseTiltX, 0, 0);
        item.modelPivot.scale.setScalar(item.baseScale);
        if (avail && !item.hasLod1Mesh) {
          this.attachProductMeshesToItem(item);
        }
      }
      if (item.rareSparkles) {
        item.rareSparkles.visible = !this.lowQuality && avail && !item.collected;
      }
    }
  }

  private isAvailabilityMet(
    availability: MalibanCollectibleAvailability,
    trailOpen: boolean,
    lumiAwakened: boolean,
  ): boolean {
    if (availability === "always") return true;
    if (availability === "trail_open") return trailOpen;
    return lumiAwakened;
  }

  /**
   * Frame update: checks proximity interactions, animates nearby collectibles & active pickup arcs,
   * and performs throttled LOD0 <-> LOD1 distance switching.
   */
  update(
    dt: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    interactPressed: boolean,
    interactHint: string,
    onCollect: (def: MalibanCollectibleDefinition) => void,
  ): InteractionPrompt | null {
    this.elapsed += dt;
    this.lodCheckAccum += dt;
    const doLodCheck = this.lodCheckAccum >= 0.2;
    if (doLodCheck) this.lodCheckAccum = 0;

    let closestItem: CollectibleRuntime | null = null;
    let closestDistSq = INTERACT_RADIUS_SQ;

    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];

      // 1. Animate active smooth collection pickup arc (rise + gentle spin + golden fade)
      if (item.collecting) {
        item.collectProgress += dt / COLLECT_ANIM_DURATION;
        const t = Math.min(1, item.collectProgress);
        const easeOut = 1 - Math.pow(1 - t, 3);
        const shrink = t < 0.35 ? 1 + t * 0.24 : Math.max(0.01, 1.084 * (1 - (t - 0.35) / 0.65));

        item.modelPivot.position.y = item.baseLocalY + easeOut * 0.92;
        item.modelPivot.rotation.y = easeOut * Math.PI * 2.1;
        item.modelPivot.scale.setScalar(item.baseScale * shrink);
        item.ringMat.opacity = Math.max(0, (1 - t) * 0.55);
        item.ringMesh.scale.setScalar(1.0 + easeOut * 0.9);
        item.haloMat.opacity = Math.max(0, (1 - t) * 0.65);
        item.haloSprite.scale.setScalar(0.85 + easeOut * 0.65);
        item.contactShadow.visible = t < 0.4;

        if (t >= 1) {
          item.collecting = false;
          item.root.visible = false;
        }
        continue;
      }

      if (item.collected || !item.available || !item.root.visible) continue;

      // 2. Throttled LOD0 <-> LOD1 switching based on camera distance (only on High/Ultra desktop)
      const camDx = cameraPos.x - item.worldPos.x;
      const camDy = cameraPos.y - item.worldPos.y;
      const camDz = cameraPos.z - item.worldPos.z;
      const camDistSq = camDx * camDx + camDy * camDy + camDz * camDz;

      if (doLodCheck && this.useHighDetailModels && item.hasLod0Mesh) {
        if (!item.usingLod0 && camDistSq <= LOD_HIGH_ENTER_SQ) {
          item.usingLod0 = true;
          this.syncItemLodVisibility(item);
        } else if (item.usingLod0 && camDistSq >= LOD_HIGH_EXIT_SQ) {
          item.usingLod0 = false;
          this.syncItemLodVisibility(item);
        }
      }

      // 3. Squared-distance player proximity check (zero allocations / no sqrt)
      const pdx = playerPos.x - item.worldPos.x;
      const pdy = playerPos.y - item.worldPos.y;
      const pdz = playerPos.z - item.worldPos.z;
      const playerDistSq = pdx * pdx + pdz * pdz;
      if (playerDistSq < closestDistSq && Math.abs(pdy) <= 2.2) {
        closestDistSq = playerDistSq;
        closestItem = item;
      }

      // 4. Distance-culled subtle discovery highlight & rare golden shimmer
      if (camDistSq > ANIM_ACTIVE_RADIUS_SQ) continue;

      const isRare = item.def.rarity === "rare";
      const nearFactor =
        playerDistSq < HIGHLIGHT_RADIUS_SQ
          ? 1 - Math.min(1, playerDistSq / HIGHLIGHT_RADIUS_SQ)
          : 0;
      const pulse = this.reducedMotion
        ? 0.5
        : 0.5 + 0.5 * Math.sin(this.elapsed * 2.4 + item.phaseOffset);

      // Keep products grounded flush; subtle gentle breath-glow on approach (zero bouncy cartoon float!)
      item.ringMat.opacity = (isRare ? 0.22 : 0.08) + nearFactor * 0.32 + pulse * 0.06;
      const ringScale = (isRare ? 1.16 : 0.96) + nearFactor * 0.14 + pulse * 0.04;
      item.ringMesh.scale.setScalar(ringScale);
      item.haloMat.opacity = (isRare ? 0.2 : 0.05) + nearFactor * 0.26 + pulse * 0.05;

      if (item.rareSparkles && item.rareSparkleBase && item.rareSparkles.visible && !this.reducedMotion) {
        const attr = item.rareSparkles.geometry.getAttribute("position") as THREE.BufferAttribute;
        for (let s = 0; s < RARE_SPARKLE_COUNT; s++) {
          const bx = item.rareSparkleBase[s * 3];
          const by = item.rareSparkleBase[s * 3 + 1];
          const bz = item.rareSparkleBase[s * 3 + 2];
          const lift = ((this.elapsed * 0.24 + s * 0.19) % 1) * 0.42;
          const sway = Math.sin(this.elapsed * 1.4 + s * 1.7) * 0.04;
          attr.setXYZ(s, bx + sway, by + lift, bz - sway);
        }
        attr.needsUpdate = true;
      }
    }

    // Throttled LOD switching for stocked shop display items
    if (doLodCheck && this.useHighDetailModels) {
      for (let i = 0; i < this.shelfStocks.length; i++) {
        const st = this.shelfStocks[i];
        if (!st.hasLod0) continue;
        const dSq = st.worldPos.distanceToSquared(cameraPos);
        if (!st.usingLod0 && dSq <= LOD_HIGH_ENTER_SQ) {
          st.usingLod0 = true;
          st.lod0.visible = true;
          st.lod1.visible = false;
        } else if (st.usingLod0 && dSq >= LOD_HIGH_EXIT_SQ) {
          st.usingLod0 = false;
          st.lod0.visible = false;
          st.lod1.visible = true;
        }
      }
    }

    if (!closestItem) return null;

    if (interactPressed) {
      // Lock immediately to guarantee zero duplicate collections!
      closestItem.collected = true;
      closestItem.collecting = true;
      closestItem.collectProgress = 0;
      if (closestItem.rareSparkles) closestItem.rareSparkles.visible = false;
      onCollect(closestItem.def);
      return null;
    }

    return {
      label: `Collect Maliban ${closestItem.def.productName}`,
      actionHint: interactHint,
      kind: "maliban",
    };
  }

  /** Builds a UI-ready summary of all 5 product categories, counts, and discovery hints. */
  getCollectionSnapshot(
    saved: MalibanCollectionSaveState,
    trailOpen: boolean,
    lumiAwakened: boolean,
  ): MalibanCollectionSnapshot {
    const collectedSet = new Set(saved.collectedIds);
    const discoveredSet = new Set(saved.discoveredProducts);

    const products = MALIBAN_PRODUCT_ORDER.map((productId) => {
      const product = MALIBAN_PRODUCTS[productId];
      const defs = this.config.collectibles.filter((c) => c.productId === productId);
      const collectedCount = defs.filter((c) => collectedSet.has(c.id)).length;
      const discovered = collectedCount > 0 || discoveredSet.has(productId);
      return {
        product,
        collectedCount,
        totalInWorld: defs.length,
        discovered,
        locations: defs.map((c) => ({
          id: c.id,
          area: c.area,
          hint: c.discoveryHint,
          collected: collectedSet.has(c.id),
          available: this.isAvailabilityMet(c.availability, trailOpen, lumiAwakened),
        })),
      };
    });

    const totalCollected = this.config.collectibles.filter((c) => collectedSet.has(c.id)).length;
    const discoveredProductCount = products.filter((p) => p.discovered).length;

    return {
      totalCollected,
      totalCollectibles: this.config.collectibles.length,
      discoveredProductCount,
      totalProductCategories: products.length,
      products,
    };
  }

  getActiveParticleCount(): number {
    if (this.lowQuality) return 0;
    let count = 0;
    for (const item of this.items) {
      if (item.rareSparkles?.visible) count += RARE_SPARKLE_COUNT;
    }
    return count;
  }

  getDebugInfo(): {
    total: number;
    collected: number;
    lod0Active: number;
    lod1Active: number;
    items: {
      id: string;
      productId: MalibanProductId;
      productName: string;
      area: string;
      position: Vec3Tuple;
      available: boolean;
      collected: boolean;
      usingLod0: boolean;
      hasLod0: boolean;
      hasLod1: boolean;
    }[];
  } {
    let collected = 0;
    let lod0Active = 0;
    let lod1Active = 0;
    const items = this.items.map((it) => {
      if (it.collected) collected += 1;
      if (it.root.visible && !it.collected) {
        if (it.lod0Holder.visible) lod0Active += 1;
        else lod1Active += 1;
      }
      return {
        id: it.def.id,
        productId: it.def.productId,
        productName: it.def.productName,
        area: it.def.area,
        position: [...it.def.position] as Vec3Tuple,
        available: it.available,
        collected: it.collected,
        usingLod0: it.lod0Holder.visible,
        hasLod0: it.hasLod0Mesh,
        hasLod1: it.hasLod1Mesh,
      };
    });
    return {
      total: this.items.length,
      collected,
      lod0Active,
      lod1Active,
      items,
    };
  }

  dispose(): void {
    this.disposed = true;
    this.shadowTex.dispose();
    this.haloTex.dispose();
    this.rareSparkleTex.dispose();
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
    this.items.length = 0;
    this.shelfStocks.length = 0;
  }
}
