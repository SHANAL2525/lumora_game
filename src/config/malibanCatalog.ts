import type {
  MalibanProductCatalogItem,
  MalibanProductId,
  MalibanPropId,
} from "../types/game";

/**
 * Authoritative Maliban product & branded prop catalog aligned with
 * `public/assets/maliban/model_catalog.json` and `public/assets/maliban/manifest.json`.
 *
 * Every path uses relative `./` URLs so deployments work under `/` or nested `/games/lumora/`.
 * Products are strictly virtual discovery collectibles — no health, nutrition, or consumption mechanics.
 */

export const MALIBAN_ASSET_BASE = "assets/maliban";
export const MALIBAN_CATALOG_JSON_PATH = `${MALIBAN_ASSET_BASE}/model_catalog.json`;
export const MALIBAN_MANIFEST_JSON_PATH = `${MALIBAN_ASSET_BASE}/manifest.json`;

export interface MalibanRawCatalogJson {
  products: {
    id: MalibanProductId;
    displayName: string;
    model: string;
    lod: string;
  }[];
  props: {
    id: MalibanPropId;
    model: string;
  }[];
}

export interface MalibanPropAssetSpec {
  id: MalibanPropId;
  displayName: string;
  modelPath: string;
  previewPath: string;
  triangles: number;
}

export const MALIBAN_PRODUCT_ORDER: readonly MalibanProductId[] = [
  "gold_marie",
  "real_chocolate_cream",
  "fresh_milk",
  "gift_selection",
  "classique_tin",
] as const;

export const MALIBAN_PRODUCTS: Record<MalibanProductId, MalibanProductCatalogItem> = {
  gold_marie: {
    id: "gold_marie",
    displayName: "Gold Marie",
    shortTitle: "GOLD MARIE",
    rarity: "standard",
    modelPath: `${MALIBAN_ASSET_BASE}/GLB/Maliban_Gold_Marie.glb`,
    lodPath: `${MALIBAN_ASSET_BASE}/LOD/Maliban_Gold_Marie_LOD1.glb`,
    previewPath: `${MALIBAN_ASSET_BASE}/Previews/Maliban_Gold_Marie.png`,
    worldScale: 1.75,
    tiltX: 0,
    shelfScale: 0.72,
    description:
      "A classic red-and-gold Maliban Gold Marie collector's pack discovered along Willowbrook's hillside trails and woodland paths.",
    undiscoveredHint:
      "Explore scenic overlooks, woodland bypass crates, and mossy pond trails.",
    trianglesMain: 1036,
    trianglesLod: 164,
  },
  real_chocolate_cream: {
    id: "real_chocolate_cream",
    displayName: "Real Chocolate Cream",
    shortTitle: "REAL CHOCOLATE",
    rarity: "standard",
    modelPath: `${MALIBAN_ASSET_BASE}/GLB/Maliban_Real_Chocolate_Cream.glb`,
    lodPath: `${MALIBAN_ASSET_BASE}/LOD/Maliban_Real_Chocolate_Cream_LOD1.glb`,
    previewPath: `${MALIBAN_ASSET_BASE}/Previews/Maliban_Real_Chocolate_Cream.png`,
    worldScale: 1.9,
    tiltX: 0,
    shelfScale: 0.76,
    description:
      "A signature cocoa-toned Maliban Real Chocolate Cream biscuit packet tucked among village supply crates and quiet forest glades.",
    undiscoveredHint:
      "Check supply crates near the Old Windmill, the western wildlife glade, and the Ancient Tree rim.",
    trianglesMain: 1036,
    trianglesLod: 164,
  },
  fresh_milk: {
    id: "fresh_milk",
    displayName: "Fresh Milk",
    shortTitle: "FRESH MILK",
    rarity: "standard",
    modelPath: `${MALIBAN_ASSET_BASE}/GLB/Maliban_Fresh_Milk.glb`,
    lodPath: `${MALIBAN_ASSET_BASE}/LOD/Maliban_Fresh_Milk_LOD1.glb`,
    previewPath: `${MALIBAN_ASSET_BASE}/Previews/Maliban_Fresh_Milk.png`,
    worldScale: 1.82,
    tiltX: 0,
    shelfScale: 0.74,
    description:
      "A crisp green-and-white Maliban Kiri Fresh Milk carton prepared for Willowbrook's village stall and river crossing deliveries.",
    undiscoveredHint:
      "Visit the small wooden Maliban shop corner in Willowbrook Square and the riverbank bridge lane.",
    trianglesMain: 1114,
    trianglesLod: 442,
  },
  gift_selection: {
    id: "gift_selection",
    displayName: "Gift Selection",
    shortTitle: "GIFT SELECTION",
    rarity: "standard",
    modelPath: `${MALIBAN_ASSET_BASE}/GLB/Maliban_Gift_Selection.glb`,
    lodPath: `${MALIBAN_ASSET_BASE}/LOD/Maliban_Gift_Selection_LOD1.glb`,
    previewPath: `${MALIBAN_ASSET_BASE}/Previews/Maliban_Gift_Selection.png`,
    worldScale: 1.72,
    tiltX: 0,
    shelfScale: 0.7,
    description:
      "An ornate crimson-and-gold Maliban Gift Selection keepsake box left beside welcoming cottages and sunlit valley lookouts.",
    undiscoveredHint:
      "Look beside Willowbrook's village cottages and along the northern hillside climb.",
    trianglesMain: 190,
    trianglesLod: 46,
  },
  classique_tin: {
    id: "classique_tin",
    displayName: "Classique Tin",
    shortTitle: "CLASSIQUE",
    rarity: "rare",
    modelPath: `${MALIBAN_ASSET_BASE}/GLB/Maliban_Classique_Tin.glb`,
    lodPath: `${MALIBAN_ASSET_BASE}/LOD/Maliban_Classique_Tin_LOD1.glb`,
    previewPath: `${MALIBAN_ASSET_BASE}/Previews/Maliban_Classique_Tin.png`,
    worldScale: 1.88,
    tiltX: 0.44, // Gently tilts the circular printed lid toward Kiro for crisp artwork visibility
    shelfScale: 0.68,
    description:
      "A rare embossed red-and-gold Maliban Classique Tin kept in hidden woodland sanctuaries and revealed as a special clearing discovery.",
    undiscoveredHint:
      "Seek hidden hollows in The Whispering Grove and return to the Ancient Tree Clearing after awakening Lumi.",
    trianglesMain: 1960,
    trianglesLod: 648,
  },
};

export const MALIBAN_PROPS: Record<MalibanPropId, MalibanPropAssetSpec> = {
  delivery_crate: {
    id: "delivery_crate",
    displayName: "Maliban Delivery Crate",
    modelPath: `${MALIBAN_ASSET_BASE}/Bonus/Maliban_Delivery_Crate.glb`,
    previewPath: `${MALIBAN_ASSET_BASE}/Previews/Maliban_Delivery_Crate.png`,
    triangles: 1034,
  },
  product_display: {
    id: "product_display",
    displayName: "Maliban Wooden Product Display",
    modelPath: `${MALIBAN_ASSET_BASE}/Bonus/Maliban_Product_Display.glb`,
    previewPath: `${MALIBAN_ASSET_BASE}/Previews/Maliban_Product_Display.png`,
    triangles: 594,
  },
};
