import * as THREE from "three";
import type { AssetManager } from "../engine/AssetManager";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { QualityProfile } from "../engine/QualityManager";
import type { InteractionPrompt, Vec3Tuple } from "../types/game";
import { createSoftOrbTexture } from "./ParticleTexture";

export interface ForgottenShrineCallbacks {
  onExamineBeforeQuest: () => void;
  onInspectClueTablet: (ringLabel: string, clueText: string) => void;
  onRotateMechanism: (dialIndex: number, symbolName: string, aligned: boolean, allAligned: boolean) => void;
  onCollectShrineFragment: () => void;
}

const SYMBOL_NAMES = ["Leaf", "Crescent Moon", "Dawn Sun", "Stream Wave"] as const;
type SymbolIndex = 0 | 1 | 2 | 3;

interface DialRuntime {
  index: number;
  ringName: "Outer Ring" | "Middle Ring" | "Inner Ring";
  targetSymbol: SymbolIndex;
  currentSymbol: SymbolIndex;
  currentAngle: number;
  targetAngle: number;
  worldPos: THREE.Vector3;
  cluePos: THREE.Vector3;
  clueText: string;
  rotorGroup: THREE.Group;
  ringGlowMat: THREE.MeshStandardMaterial;
  linkedGlbRing: THREE.Object3D | null;
}

const SHRINE_MOTE_COUNT = 26;

/**
 * Area 3 — The Forgotten Shrine (Fragment 03):
 * - Elevated hillside weathered stone ruin overlooking Willowbrook Valley & distant mountains
 * - Reuses `Shrine_Puzzle_Mechanism.glb` (with its live rotating `Ring_Outer`, `Ring_Middle`,
 *   `Ring_Inner` & rising `Socket_Crystal`!)
 * - Logical, reversible, untimed 3-pedestal stone alignment puzzle with 3 carved symbol clue tablets
 * - Releases `Lantern_Fragment_03.glb` upon alignment (minor ancient mechanism — NO Guardian powers!)
 */
export class ForgottenShrineSite {
  readonly group = new THREE.Group();
  readonly centerPos: THREE.Vector3;

  private readonly dials: DialRuntime[] = [];
  private readonly mechanismMount = new THREE.Group();
  private readonly fragmentVisual = new THREE.Group();
  private readonly fragmentSeal: THREE.Mesh;
  private readonly fragmentSealMat: THREE.ShaderMaterial;
  private readonly fragmentGlow: THREE.Sprite;
  private readonly motes: THREE.Points;
  private readonly moteBase: Float32Array;

  private socketCrystal: THREE.Object3D | null = null;
  private mechanismMounted = false;
  private fragmentMounted = false;

  private solved = false;
  private fragmentCollected = false;
  private solvedRiseT = 0;
  private elapsed = 0;
  private reducedMotion = false;
  private lowQuality = false;
  private disposed = false;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  constructor(centerPos: Vec3Tuple, assets: AssetManager, physics: PhysicsWorld) {
    this.group.name = "ForgottenShrineRuin";
    this.centerPos = new THREE.Vector3(...centerPos);

    const cx = centerPos[0];
    const cy = centerPos[1];
    const cz = centerPos[2];

    const stoneMat = new THREE.MeshStandardMaterial({
      color: "#4a565e",
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    });
    const stoneLightMat = new THREE.MeshStandardMaterial({
      color: "#616e75",
      roughness: 0.86,
      flatShading: true,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: "#294c3d",
      roughness: 0.92,
      flatShading: true,
    });
    const vineMat = new THREE.MeshStandardMaterial({
      color: "#224d36",
      roughness: 0.88,
      flatShading: true,
    });
    this.ownedMaterials.push(stoneMat, stoneLightMat, mossMat, vineMat);

    // 1. Weathered Circular Stepped Courtyard Floor & Ruined Stone Pillars
    const floorGeo = new THREE.CylinderGeometry(6.6, 7.2, 0.28, 16);
    const floor = new THREE.Mesh(floorGeo, stoneMat);
    floor.position.set(cx, cy + 0.04, cz);
    floor.receiveShadow = true;
    this.group.add(floor);

    const innerRingGeo = new THREE.CylinderGeometry(2.15, 2.45, 0.18, 12);
    const innerRing = new THREE.Mesh(innerRingGeo, stoneLightMat);
    innerRing.position.set(cx, cy + 0.22, cz);
    innerRing.receiveShadow = true;
    this.group.add(innerRing);

    // 4 Ruined ancient pillars around north/west/east perimeter (keeps south valley vista WIDE OPEN!)
    const pillarGeo = new THREE.CylinderGeometry(0.42, 0.5, 3.6, 8);
    const pillarCapGeo = new THREE.BoxGeometry(1.12, 0.28, 1.12);
    const vineGeo = new THREE.TorusGeometry(0.47, 0.06, 5, 10, Math.PI * 1.4);
    const pillarSpecs: [number, number, number, number][] = [
      [-5.6, -2.8, 3.8, 0.0],
      [-4.2, -5.2, 2.6, 0.4],
      [4.2, -5.2, 3.4, 1.1],
      [5.6, -2.8, 2.4, 2.2],
    ];
    for (const [px, pz, h, rot] of pillarSpecs) {
      const pGroup = new THREE.Group();
      pGroup.position.set(cx + px, cy + 0.14, cz + pz);
      const col = new THREE.Mesh(pillarGeo, stoneMat);
      col.scale.y = h / 3.6;
      col.position.y = h * 0.5;
      col.castShadow = true;
      col.receiveShadow = true;
      pGroup.add(col);

      const cap = new THREE.Mesh(pillarCapGeo, mossMat);
      cap.position.y = h + 0.08;
      cap.rotation.y = rot;
      pGroup.add(cap);

      // Climbing moss vines spiraling gently around weathered stone columns
      for (let v = 0; v < 3; v++) {
        const vine = new THREE.Mesh(vineGeo, vineMat);
        vine.position.y = 0.7 + v * 0.75;
        vine.rotation.set(Math.PI * 0.44, v * 1.4 + rot, 0.18);
        pGroup.add(vine);
      }
      this.group.add(pGroup);
      physics.addStaticCapsule([cx + px, cy + h * 0.5, cz + pz], 0.58, h * 0.5);
    }

    // Broken lintel arch stone resting mossy on the northern terrace rim
    const lintelGeo = new THREE.BoxGeometry(3.8, 0.52, 0.72);
    const lintel = new THREE.Mesh(lintelGeo, stoneLightMat);
    lintel.position.set(cx, cy + 0.34, cz - 5.9);
    lintel.rotation.set(0.08, 0.12, -0.05);
    lintel.receiveShadow = true;
    lintel.castShadow = true;
    this.group.add(lintel);

    this.ownedGeometries.push(floorGeo, innerRingGeo, pillarGeo, pillarCapGeo, vineGeo, lintelGeo);

    // 2. Central `Shrine_Puzzle_Mechanism.glb` Mount
    this.mechanismMount.position.set(cx, cy + 0.3, cz);
    this.mechanismMount.scale.setScalar(1.22);
    this.group.add(this.mechanismMount);
    physics.addStaticCapsule([cx, cy + 0.9, cz], 0.95, 0.85);

    void assets
      .ensureQuestAsset("Shrine_Puzzle_Mechanism")
      .then((loaded) => {
        if (this.disposed || this.mechanismMounted) return;
        this.mechanismMounted = true;
        const clone = loaded.scene.clone(true);
        clone.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
          }
        });
        this.mechanismMount.add(clone);
        const rOuter = clone.getObjectByName("Ring_Outer") ?? null;
        const rMid = clone.getObjectByName("Ring_Middle") ?? null;
        const rInner = clone.getObjectByName("Ring_Inner") ?? null;
        this.socketCrystal = clone.getObjectByName("Socket_Crystal") ?? null;

        if (this.dials[0]) this.dials[0].linkedGlbRing = rOuter;
        if (this.dials[1]) this.dials[1].linkedGlbRing = rMid;
        if (this.dials[2]) this.dials[2].linkedGlbRing = rInner;
        this.syncRingOrientationsImmediate();
        this.syncFragmentVisibility();
      })
      .catch(() => undefined);

    // 3. Build 3 Interactive Rotating Carved Stone Dial Mechanisms + 3 Carved Symbol Clue Tablets
    const symbolTextures = [0, 1, 2, 3].map((sym) => this.createSymbolTexture(sym as SymbolIndex));
    this.ownedTextures.push(...symbolTextures);

    const dialConfigs: {
      ringName: "Outer Ring" | "Middle Ring" | "Inner Ring";
      dialOffset: [number, number];
      clueOffset: [number, number];
      initialSymbol: SymbolIndex;
      targetSymbol: SymbolIndex;
      clueText: string;
    }[] = [
      {
        ringName: "Outer Ring",
        dialOffset: [-3.85, 1.55],
        clueOffset: [-5.35, -0.35],
        initialSymbol: 0, // Starts on Leaf
        targetSymbol: 1, // Target: Crescent Moon
        clueText: "Outer Ring Carving: \"When night softens the valley, align the Outer Ring to the Crescent Moon.\"",
      },
      {
        ringName: "Middle Ring",
        dialOffset: [0.0, -4.05],
        clueOffset: [0.0, -5.55],
        initialSymbol: 0, // Starts on Leaf
        targetSymbol: 2, // Target: Dawn Sun
        clueText: "Middle Ring Carving: \"Warmth wakes the hilltops — align the Middle Ring to the Dawn Sun.\"",
      },
      {
        ringName: "Inner Ring",
        dialOffset: [3.85, 1.55],
        clueOffset: [5.35, -0.35],
        initialSymbol: 1, // Starts on Crescent Moon
        targetSymbol: 3, // Target: Stream Wave
        clueText: "Inner Ring Carving: \"Clear waters carry forgotten light — align the Inner Ring to the Stream Wave.\"",
      },
    ];

    const pedBaseGeo = new THREE.CylinderGeometry(0.58, 0.72, 0.92, 8);
    const dialDrumGeo = new THREE.BoxGeometry(0.74, 0.62, 0.74);
    const ringIndicatorGeo = new THREE.TorusGeometry(0.62, 0.05, 6, 16);
    const clueSlabGeo = new THREE.BoxGeometry(0.95, 1.15, 0.26);
    const facePlaneGeo = new THREE.PlaneGeometry(0.62, 0.56);
    this.ownedGeometries.push(pedBaseGeo, dialDrumGeo, ringIndicatorGeo, clueSlabGeo, facePlaneGeo);

    for (let i = 0; i < dialConfigs.length; i++) {
      const cfg = dialConfigs[i];
      const dx = cx + cfg.dialOffset[0];
      const dz = cz + cfg.dialOffset[1];
      const dialPos = new THREE.Vector3(dx, cy + 0.16, dz);

      const dialBaseGroup = new THREE.Group();
      dialBaseGroup.position.copy(dialPos);
      // Face inward toward the central Shrine Mechanism!
      const faceYaw = Math.atan2(cx - dx, cz - dz);
      dialBaseGroup.rotation.y = faceYaw;

      const pedMesh = new THREE.Mesh(pedBaseGeo, stoneMat);
      pedMesh.position.y = 0.46;
      pedMesh.castShadow = true;
      pedMesh.receiveShadow = true;
      dialBaseGroup.add(pedMesh);

      const ringGlowMat = new THREE.MeshStandardMaterial({
        color: "#3f6a75",
        emissive: new THREE.Color("#36b4cc"),
        emissiveIntensity: 0.35,
        roughness: 0.4,
      });
      this.ownedMaterials.push(ringGlowMat);
      const indicator = new THREE.Mesh(ringIndicatorGeo, ringGlowMat);
      indicator.rotation.x = Math.PI / 2;
      indicator.position.y = 0.94;
      dialBaseGroup.add(indicator);

      // Rotating 4-sided stone symbol block (front face toward mechanism shows active symbol!)
      const rotorGroup = new THREE.Group();
      rotorGroup.position.y = 1.28;
      const drum = new THREE.Mesh(dialDrumGeo, stoneLightMat);
      drum.castShadow = true;
      rotorGroup.add(drum);

      // Map 4 symbols onto the 4 sides around Y so rotating by -sym * PI/2 brings symbol `sym` to the front (+Z)
      const faceConfigs: [SymbolIndex, number, number, number][] = [
        [0, 0, 0, 0.38],
        [1, 0.38, Math.PI / 2, 0],
        [2, 0, Math.PI, -0.38],
        [3, -0.38, -Math.PI / 2, 0],
      ];
      for (const [symIdx, fx, ry, fz] of faceConfigs) {
        const fMat = new THREE.MeshStandardMaterial({
          map: symbolTextures[symIdx],
          emissiveMap: symbolTextures[symIdx],
          emissive: new THREE.Color("#66f2ff"),
          emissiveIntensity: 0.82,
          transparent: true,
          roughness: 0.5,
        });
        this.ownedMaterials.push(fMat);
        const fMesh = new THREE.Mesh(facePlaneGeo, fMat);
        fMesh.position.set(fx, 0, fz);
        fMesh.rotation.y = ry;
        rotorGroup.add(fMesh);
      }

      dialBaseGroup.add(rotorGroup);
      this.group.add(dialBaseGroup);
      physics.addStaticCapsule([dx, cy + 0.9, dz], 0.68, 0.85);

      // Matching Carved Clue Stone Tablet on courtyard rim displaying the target symbol clearly!
      const tx = cx + cfg.clueOffset[0];
      const tz = cz + cfg.clueOffset[1];
      const cluePos = new THREE.Vector3(tx, cy + 0.16, tz);
      const clueGroup = new THREE.Group();
      clueGroup.position.copy(cluePos);
      clueGroup.rotation.y = Math.atan2(cx - tx, cz - tz);

      const slab = new THREE.Mesh(clueSlabGeo, stoneMat);
      slab.position.y = 0.58;
      slab.castShadow = true;
      slab.receiveShadow = true;
      clueGroup.add(slab);

      const clueIconMat = new THREE.MeshStandardMaterial({
        map: symbolTextures[cfg.targetSymbol],
        emissiveMap: symbolTextures[cfg.targetSymbol],
        emissive: new THREE.Color("#ffd478"),
        emissiveIntensity: 0.9,
        transparent: true,
        roughness: 0.45,
      });
      this.ownedMaterials.push(clueIconMat);
      const clueIcon = new THREE.Mesh(facePlaneGeo, clueIconMat);
      clueIcon.position.set(0, 0.64, 0.145);
      clueGroup.add(clueIcon);
      this.group.add(clueGroup);
      physics.addStaticCapsule([tx, cy + 0.6, tz], 0.55, 0.6);

      const initAngle = -cfg.initialSymbol * (Math.PI / 2);
      rotorGroup.rotation.y = initAngle;

      this.dials.push({
        index: i,
        ringName: cfg.ringName,
        targetSymbol: cfg.targetSymbol,
        currentSymbol: cfg.initialSymbol,
        currentAngle: initAngle,
        targetAngle: initAngle,
        worldPos: dialPos,
        cluePos,
        clueText: cfg.clueText,
        rotorGroup,
        ringGlowMat,
        linkedGlbRing: null,
      });
    }

    // 4. Light Fragment 03 (`Lantern_Fragment_03.glb`) trapped inside the central crystal seal
    this.fragmentVisual.position.set(cx, cy + 1.88, cz);
    const fbGeo = new THREE.OctahedronGeometry(0.26, 0);
    const fbMat = new THREE.MeshStandardMaterial({
      color: "#82f6ff",
      emissive: new THREE.Color("#4ae8ff"),
      emissiveIntensity: 1.75,
      roughness: 0.2,
    });
    const fbMesh = new THREE.Mesh(fbGeo, fbMat);
    this.fragmentVisual.add(fbMesh);
    this.group.add(this.fragmentVisual);
    this.ownedGeometries.push(fbGeo);
    this.ownedMaterials.push(fbMat);

    void assets
      .ensureQuestAsset("Lantern_Fragment_03")
      .then((loaded) => {
        if (this.disposed || this.fragmentMounted) return;
        this.fragmentMounted = true;
        fbMesh.visible = false;
        const clone = loaded.scene.clone(true);
        clone.scale.setScalar(1.8);
        clone.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
            if (mat && mat.isMeshStandardMaterial) {
              const cm = mat.clone();
              cm.emissive.set("#52f0ff");
              cm.emissiveIntensity = 1.55;
              (o as THREE.Mesh).material = cm;
              this.ownedMaterials.push(cm);
            }
          }
        });
        this.fragmentVisual.add(clone);
        this.syncFragmentVisibility();
      })
      .catch(() => undefined);

    // Glowing stone-rune containment barrier around Fragment 03 (dissolves once all 3 dials align!)
    const sealGeo = new THREE.OctahedronGeometry(0.72, 1);
    this.fragmentSealMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      wireframe: false,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.56 },
      },
      vertexShader: `
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uOpacity;
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        void main() {
          float ndv = clamp(abs(dot(normalize(vNormalW), normalize(vViewDir))), 0.0, 1.0);
          float rim = pow(1.0 - ndv, 1.9);
          float pulse = 0.8 + 0.2 * sin(uTime * 3.2);
          vec3 col = mix(vec3(0.32, 0.66, 0.86), vec3(1.0, 0.84, 0.45), rim * 0.45);
          gl_FragColor = vec4(col, (0.08 + rim * 0.5) * pulse * uOpacity);
        }
      `,
    });
    this.fragmentSeal = new THREE.Mesh(sealGeo, this.fragmentSealMat);
    this.fragmentSeal.position.set(cx, cy + 1.88, cz);
    this.fragmentSeal.renderOrder = 10;
    this.group.add(this.fragmentSeal);

    const glowTex = createSoftOrbTexture(
      "rgba(220,255,255,0.95)",
      "rgba(88,232,248,0.52)",
      "rgba(25,130,175,0)",
    );
    const glowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: "#72f2ff",
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.fragmentGlow = new THREE.Sprite(glowMat);
    this.fragmentGlow.position.set(cx, cy + 1.92, cz);
    this.fragmentGlow.scale.set(2.2, 2.2, 1);
    this.group.add(this.fragmentGlow);

    // 5. Restrained Shrine Courtyard Magical Dust Motes
    this.moteBase = new Float32Array(SHRINE_MOTE_COUNT * 3);
    const mPos = new Float32Array(SHRINE_MOTE_COUNT * 3);
    for (let i = 0; i < SHRINE_MOTE_COUNT; i++) {
      const a = (i / SHRINE_MOTE_COUNT) * Math.PI * 2;
      const r = 1.2 + (i % 5) * 1.1;
      this.moteBase[i * 3] = cx + Math.cos(a) * r;
      this.moteBase[i * 3 + 1] = cy + 0.6 + (i % 4) * 0.65;
      this.moteBase[i * 3 + 2] = cz + Math.sin(a) * r;
      mPos[i * 3] = this.moteBase[i * 3];
      mPos[i * 3 + 1] = this.moteBase[i * 3 + 1];
      mPos[i * 3 + 2] = this.moteBase[i * 3 + 2];
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute("position", new THREE.BufferAttribute(mPos, 3));
    const mMat = new THREE.PointsMaterial({
      map: glowTex,
      color: "#a8f4ff",
      size: 0.16,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.motes = new THREE.Points(mGeo, mMat);
    this.motes.frustumCulled = false;
    this.group.add(this.motes);

    this.ownedGeometries.push(sealGeo, mGeo);
    this.ownedMaterials.push(this.fragmentSealMat, glowMat, mMat);
    this.ownedTextures.push(glowTex);
  }

  private createSymbolTexture(symbol: SymbolIndex): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 192;
    c.height = 192;
    const ctx = c.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "rgba(18, 30, 38, 0.84)";
      ctx.fillRect(0, 0, 192, 192);
      ctx.strokeStyle = "rgba(128, 224, 240, 0.55)";
      ctx.lineWidth = 5;
      ctx.strokeRect(12, 12, 168, 168);

      ctx.strokeStyle = "#b8fbff";
      ctx.fillStyle = "#88f4ff";
      ctx.lineWidth = 7;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      if (symbol === 0) {
        // Leaf
        ctx.beginPath();
        ctx.moveTo(96, 152);
        ctx.quadraticCurveTo(36, 110, 96, 36);
        ctx.quadraticCurveTo(156, 110, 96, 152);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(96, 152);
        ctx.lineTo(96, 54);
        ctx.stroke();
      } else if (symbol === 1) {
        // Crescent Moon
        ctx.beginPath();
        ctx.arc(102, 96, 48, 0.55, Math.PI * 2 - 0.55, false);
        ctx.arc(122, 96, 36, Math.PI * 2 - 0.82, 0.82, true);
        ctx.closePath();
        ctx.fill();
      } else if (symbol === 2) {
        // Dawn Sun
        ctx.beginPath();
        ctx.arc(96, 96, 28, 0, Math.PI * 2);
        ctx.fill();
        for (let r = 0; r < 8; r++) {
          const a = (r / 8) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(96 + Math.cos(a) * 40, 96 + Math.sin(a) * 40);
          ctx.lineTo(96 + Math.cos(a) * 58, 96 + Math.sin(a) * 58);
          ctx.stroke();
        }
      } else {
        // Stream Wave
        for (let row = 0; row < 3; row++) {
          const y = 64 + row * 32;
          ctx.beginPath();
          ctx.moveTo(36, y);
          ctx.quadraticCurveTo(66, y - 22, 96, y);
          ctx.quadraticCurveTo(126, y + 22, 156, y);
          ctx.stroke();
        }
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private syncRingOrientationsImmediate(): void {
    for (const d of this.dials) {
      d.rotorGroup.rotation.y = d.currentAngle;
      if (d.linkedGlbRing) {
        d.linkedGlbRing.rotation.y = d.currentAngle;
      }
      const aligned = d.currentSymbol === d.targetSymbol;
      d.ringGlowMat.emissive.set(aligned ? "#ffd468" : "#36b4cc");
      d.ringGlowMat.emissiveIntensity = aligned ? 1.45 : 0.38;
    }
  }

  getDialPositions(): Vec3Tuple[] {
    return this.dials.map((d) => [d.worldPos.x, d.worldPos.y, d.worldPos.z]);
  }

  getDialStates(): { ringName: string; current: string; target: string; aligned: boolean }[] {
    return this.dials.map((d) => ({
      ringName: d.ringName,
      current: SYMBOL_NAMES[d.currentSymbol],
      target: SYMBOL_NAMES[d.targetSymbol],
      aligned: d.currentSymbol === d.targetSymbol,
    }));
  }

  private syncFragmentVisibility(): void {
    const showFragment = !this.fragmentCollected;
    this.fragmentSeal.visible = !this.solved && showFragment;
    this.fragmentVisual.visible = showFragment;
    this.fragmentGlow.visible = showFragment;
    if (this.socketCrystal) {
      this.socketCrystal.visible = showFragment;
    }
    this.motes.visible = !this.lowQuality && showFragment;
  }

  syncState(shrineSolved: boolean, fragmentShrineFound: boolean): void {
    this.solved = shrineSolved;
    this.fragmentCollected = fragmentShrineFound;
    if (shrineSolved) {
      for (const d of this.dials) {
        d.currentSymbol = d.targetSymbol;
        d.targetAngle = -d.targetSymbol * (Math.PI / 2);
        d.currentAngle = d.targetAngle;
      }
      this.solvedRiseT = 1;
      this.syncRingOrientationsImmediate();
    }
    this.syncFragmentVisibility();
  }

  applyQuality(profile: QualityProfile): void {
    this.reducedMotion = profile.reducedMotion;
    this.lowQuality = profile.tier === "low";
    this.motes.visible = !this.lowQuality && !this.fragmentCollected;
  }

  getActiveParticleCount(): number {
    return this.motes.visible ? SHRINE_MOTE_COUNT : 0;
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    lumiRescueRequested: boolean,
    interactPressed: boolean,
    interactHint: string,
    callbacks: ForgottenShrineCallbacks,
  ): InteractionPrompt | null {
    this.elapsed += this.reducedMotion ? dt * 0.25 : dt;

    // Smoothly interpolate all 3 stone dial rotors + central GLB bronze rings
    for (const d of this.dials) {
      const diff = d.targetAngle - d.currentAngle;
      if (Math.abs(diff) > 0.002) {
        d.currentAngle += diff * (1 - Math.exp(-9.5 * dt));
        d.rotorGroup.rotation.y = d.currentAngle;
        if (d.linkedGlbRing) {
          d.linkedGlbRing.rotation.y = d.currentAngle;
        }
      }
      const aligned = d.currentSymbol === d.targetSymbol;
      d.ringGlowMat.emissive.set(aligned ? "#ffd468" : "#36b4cc");
      d.ringGlowMat.emissiveIntensity = aligned ? 1.45 : 0.38;
    }

    if (this.solved && this.solvedRiseT < 1) {
      this.solvedRiseT = Math.min(1, this.solvedRiseT + dt * 1.1);
    }
    if (this.socketCrystal && !this.fragmentCollected) {
      this.socketCrystal.visible = true;
      this.socketCrystal.position.y = 1.01 + this.solvedRiseT * 0.26;
      this.socketCrystal.rotation.y += dt * (this.solved ? 1.1 : 0.25);
    }

    if (!this.fragmentCollected) {
      this.fragmentVisual.rotation.y += dt * 0.9;
      const baseH = this.solved ? 2.15 : 1.88;
      this.fragmentVisual.position.y = this.centerPos.y + baseH + Math.sin(this.elapsed * 2.2) * 0.1;
      this.fragmentGlow.position.y = this.fragmentVisual.position.y;
      const gs = (this.solved ? 2.6 : 1.9) + Math.sin(this.elapsed * 2.5) * 0.2;
      this.fragmentGlow.scale.set(gs, gs, 1);

      this.fragmentSeal.visible = !this.solved;
      if (this.fragmentSeal.visible) {
        this.fragmentSeal.rotation.y -= dt * 0.55;
        this.fragmentSealMat.uniforms.uTime.value = this.elapsed;
      }
    }

    if (this.motes.visible) {
      const attr = this.motes.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < SHRINE_MOTE_COUNT; i++) {
        const bx = this.moteBase[i * 3];
        const by = this.moteBase[i * 3 + 1];
        const bz = this.moteBase[i * 3 + 2];
        attr.setXYZ(
          i,
          bx + Math.sin(this.elapsed * 0.55 + i) * 0.28,
          by + Math.sin(this.elapsed * 0.72 + i * 0.9) * 0.22,
          bz + Math.cos(this.elapsed * 0.5 + i) * 0.28,
        );
      }
      attr.needsUpdate = true;
    }

    if (this.fragmentCollected) return null;

    // 1. Check the 3 Rotating Carved Stone Dial Pedestals FIRST while puzzle is active (closest wins cleanly!)
    if (!this.solved) {
      let bestDial: DialRuntime | null = null;
      let bestDialDist = 2.35;
      for (const d of this.dials) {
        const dist = Math.hypot(playerPos.x - d.worldPos.x, playerPos.z - d.worldPos.z);
        if (dist <= bestDialDist) {
          bestDialDist = dist;
          bestDial = d;
        }
      }
      if (bestDial) {
        if (!lumiRescueRequested) {
          if (interactPressed) callbacks.onExamineBeforeQuest();
          return {
            label: `Examine ${bestDial.ringName} Stone Dial`,
            actionHint: interactHint,
            kind: "shrine",
          };
        }
        if (interactPressed) {
          bestDial.currentSymbol = ((bestDial.currentSymbol + 1) % 4) as SymbolIndex;
          bestDial.targetAngle -= Math.PI / 2;
          const aligned = bestDial.currentSymbol === bestDial.targetSymbol;
          const allAligned = this.dials.every((item) => item.currentSymbol === item.targetSymbol);
          if (allAligned) {
            this.solved = true;
          }
          callbacks.onRotateMechanism(bestDial.index, SYMBOL_NAMES[bestDial.currentSymbol], aligned, allAligned);
        }
        const alignedTag = bestDial.currentSymbol === bestDial.targetSymbol ? " · Aligned!" : "";
        return {
          label: `Rotate ${bestDial.ringName} (${SYMBOL_NAMES[bestDial.currentSymbol]}${alignedTag})`,
          actionHint: interactHint,
          kind: "shrine",
        };
      }
    }

    // 2. Central Mechanism Inspection / Fragment Retrieval
    const centerDist = Math.hypot(playerPos.x - this.centerPos.x, playerPos.z - this.centerPos.z);
    if (centerDist <= 2.4) {
      if (!lumiRescueRequested) {
        if (interactPressed) callbacks.onExamineBeforeQuest();
        return {
          label: "Examine Ancient Shrine Mechanism",
          actionHint: interactHint,
          kind: "shrine",
        };
      }
      if (this.solved) {
        if (interactPressed) {
          this.fragmentCollected = true;
          this.syncFragmentVisibility();
          callbacks.onCollectShrineFragment();
        }
        return {
          label: "Retrieve Forgotten Shrine Light Fragment",
          actionHint: interactHint,
          kind: "fragment",
        };
      }
      if (interactPressed) {
        const alignedCount = this.dials.filter((d) => d.currentSymbol === d.targetSymbol).length;
        callbacks.onInspectClueTablet(
          "Ancient Shrine Mechanism",
          `${alignedCount}/3 stone rings aligned. Match each rotating pedestal to its carved courtyard clue tablet (Outer: Moon, Middle: Dawn Sun, Inner: Stream Wave).`,
        );
      }
      return {
        label: "Inspect Locked Shrine Mechanism",
        actionHint: interactHint,
        kind: "shrine",
      };
    }

    // 3. Carved Symbol Clue Stone Tablets along courtyard rim
    for (const d of this.dials) {
      const dist = Math.hypot(playerPos.x - d.cluePos.x, playerPos.z - d.cluePos.z);
      if (dist <= 2.15) {
        if (interactPressed) {
          callbacks.onInspectClueTablet(`${d.ringName} Clue Stone`, d.clueText);
        }
        return {
          label: `Read ${d.ringName} Clue Stone`,
          actionHint: interactHint,
          kind: "shrine",
        };
      }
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
