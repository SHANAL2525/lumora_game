import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { AssetManager } from "../engine/AssetManager";
import type { PhysicsWorld } from "../engine/PhysicsWorld";
import type { QualityProfile } from "../engine/QualityManager";
import type { InteractionPrompt, Vec3Tuple } from "../types/game";
import { createSoftOrbTexture } from "./ParticleTexture";
import { getWillowbrookHeight } from "./WillowbrookTerrain";

export interface WhisperingGroveCallbacks {
  onExamineBeforeQuest: () => void;
  onClearObstruction: () => void;
  onCollectGroveFragment: () => void;
}

const GROVE_MOTE_COUNT = 28;

/**
 * Area 2 — The Whispering Grove (Fragment 02):
 * - Dense atmospheric woodland sanctuary tucked at the end of branching forest trails
 * - Subtle glowing turquoise spore traces along the trails leading toward the sanctuary
 * - Sculpted overarching ancient roots & fallen storm branches trapping Fragment 02
 * - Atmospheric angled canopy light shafts & drifting magical pollen/fireflies
 * - Interactive branch-clearing obstruction revealing `Lantern_Fragment_02.glb`
 */
export class WhisperingGroveSite {
  readonly group = new THREE.Group();
  readonly sanctuaryPos: THREE.Vector3;
  readonly fragmentPos: THREE.Vector3;

  private readonly physics: PhysicsWorld;
  private readonly obstructionGroup = new THREE.Group();
  private obstructionBody: RAPIER.RigidBody | null = null;
  private readonly fragmentVisual = new THREE.Group();
  private readonly fragmentGlow: THREE.Sprite;
  private readonly traceSprites: THREE.Sprite[] = [];
  private readonly lightShafts = new THREE.Group();
  private readonly lightShaftMat: THREE.ShaderMaterial;
  private readonly motes: THREE.Points;
  private readonly moteBase: Float32Array;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private obstructionCleared = false;
  private clearAnimProgress = 0; // 0 = blocking, 1 = slid cleanly aside
  private fragmentCollected = false;
  private fragmentMounted = false;
  private elapsed = 0;
  private reducedMotion = false;
  private lowQuality = false;
  private disposed = false;

  constructor(
    sanctuaryPos: Vec3Tuple,
    fragmentPos: Vec3Tuple,
    tracePoints: Vec3Tuple[],
    assets: AssetManager,
    physics: PhysicsWorld,
  ) {
    this.group.name = "WhisperingGroveSanctuary";
    this.physics = physics;
    this.sanctuaryPos = new THREE.Vector3(...sanctuaryPos);
    this.fragmentPos = new THREE.Vector3(...fragmentPos);

    const sx = sanctuaryPos[0];
    const sy = sanctuaryPos[1];
    const sz = sanctuaryPos[2];

    const barkMat = new THREE.MeshStandardMaterial({
      color: "#3b2c22",
      roughness: 0.93,
      flatShading: true,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: "#224a38",
      roughness: 0.9,
      flatShading: true,
    });
    const rockMat = new THREE.MeshStandardMaterial({
      color: "#37454d",
      roughness: 0.9,
      flatShading: true,
    });
    const branchMat = new THREE.MeshStandardMaterial({
      color: "#4a3728",
      roughness: 0.92,
      flatShading: true,
    });
    this.ownedMaterials.push(barkMat, mossMat, rockMat, branchMat);

    // 1. Towering Gnarled Mother Tree + Arching Ancient Root Cradle behind Fragment 02
    const rootArch = new THREE.Group();
    rootArch.position.set(sx, sy, sz);

    const trunkGeo = new THREE.CylinderGeometry(1.15, 1.85, 9.2, 8);
    const trunk = new THREE.Mesh(trunkGeo, barkMat);
    trunk.position.set(2.4, 4.4, -1.6);
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    rootArch.add(trunk);

    const canopyGeo = new THREE.IcosahedronGeometry(3.4, 1);
    const canopyCoords: [number, number, number, number][] = [
      [2.2, 8.8, -1.5, 1.25],
      [0.2, 8.2, -0.4, 1.05],
      [3.6, 8.1, -0.2, 1.0],
      [1.8, 9.8, -2.6, 1.15],
    ];
    for (const [cx, cy, cz, cs] of canopyCoords) {
      const p = new THREE.Mesh(canopyGeo, mossMat);
      p.position.set(cx, cy, cz);
      p.scale.set(cs * 1.18, cs * 0.72, cs * 1.12);
      p.castShadow = true;
      p.receiveShadow = true;
      rootArch.add(p);
    }

    // Arching sculpted roots forming a natural cathedral cage around the glowing fragment
    const rootSegGeo = new THREE.CylinderGeometry(0.24, 0.44, 3.6, 7);
    const rootSpecs: [number, number, number, number, number, number][] = [
      [1.2, 1.3, -1.2, 0.55, 0.25, 0.62],
      [1.4, 1.2, 0.65, -0.42, -0.3, 0.58],
      [-0.85, 0.95, -1.1, 0.5, -0.5, -0.48],
      [-0.75, 0.85, 0.95, -0.48, 0.45, -0.45],
      [0.35, 1.85, -0.25, 0.15, 0.2, 1.28], // Overarching root bridge above fragment
    ];
    for (const [rx, ry, rz, rotX, rotY, rotZ] of rootSpecs) {
      const m = new THREE.Mesh(rootSegGeo, barkMat);
      m.position.set(rx, ry, rz);
      m.rotation.set(rotX, rotY, rotZ);
      m.castShadow = true;
      m.receiveShadow = true;
      rootArch.add(m);
    }

    // Moss-covered sanctuary rocks framing the root hollow
    const boulderGeo = new THREE.DodecahedronGeometry(0.95, 0);
    const rockSpots: [number, number, number, number][] = [
      [-1.85, 0.45, -1.55, 1.15],
      [-1.95, 0.4, 1.45, 1.05],
      [1.15, 0.5, 1.95, 1.1],
      [2.6, 0.55, 0.85, 1.25],
    ];
    for (const [bx, by, bz, bs] of rockSpots) {
      const r = new THREE.Mesh(boulderGeo, rockMat);
      r.position.set(bx, by, bz);
      r.scale.set(bs, bs * 0.72, bs * 0.92);
      r.receiveShadow = true;
      rootArch.add(r);
    }

    // Moss bed cradling the fragment
    const bedGeo = new THREE.CylinderGeometry(0.95, 1.25, 0.24, 9);
    const bed = new THREE.Mesh(bedGeo, mossMat);
    bed.position.set(0, 0.1, 0);
    bed.receiveShadow = true;
    rootArch.add(bed);

    this.group.add(rootArch);
    this.ownedGeometries.push(trunkGeo, canopyGeo, rootSegGeo, boulderGeo, bedGeo);

    // Solid colliders for Mother Tree trunk (leaves west approach to branches/fragment wide open!)
    physics.addStaticCapsule([sx + 2.4, sy + 3.0, sz - 1.6], 1.55, 3.0);

    // 2. Removable Fallen Storm-Branch Obstruction blocking Fragment 02 from the west entry
    this.obstructionGroup.position.set(sx - 1.15, sy, sz);
    const branchGeo = new THREE.CylinderGeometry(0.14, 0.22, 2.9, 6);
    const twigSpecs: [number, number, number, number, number, number][] = [
      [0, 0.45, 0, 0.15, 0.2, 1.28],
      [-0.18, 0.75, 0.25, -0.35, 0.5, 1.1],
      [0.2, 0.62, -0.32, 0.42, -0.3, 1.22],
      [-0.08, 0.26, -0.15, 0.25, 0.85, 1.48],
    ];
    for (const [tx, ty, tz, rx, ry, rz] of twigSpecs) {
      const b = new THREE.Mesh(branchGeo, branchMat);
      b.position.set(tx, ty, tz);
      b.rotation.set(rx, ry, rz);
      b.castShadow = true;
      b.receiveShadow = true;
      this.obstructionGroup.add(b);
    }
    this.group.add(this.obstructionGroup);
    this.ownedGeometries.push(branchGeo);
    this.obstructionBody = physics.addStaticBox(
      [sx - 1.15, sy + 0.65, sz],
      [0.65, 0.75, 1.35],
    );

    // 3. Light Fragment 02 (`Lantern_Fragment_02.glb`) glowing inside the ancient root hollow
    this.fragmentVisual.position.set(sx, sy + 0.75, sz);
    const fbGeo = new THREE.OctahedronGeometry(0.26, 0);
    const fbMat = new THREE.MeshStandardMaterial({
      color: "#80f6ff",
      emissive: new THREE.Color("#48ebff"),
      emissiveIntensity: 1.75,
      roughness: 0.2,
    });
    const fbMesh = new THREE.Mesh(fbGeo, fbMat);
    this.fragmentVisual.add(fbMesh);
    this.group.add(this.fragmentVisual);
    this.ownedGeometries.push(fbGeo);
    this.ownedMaterials.push(fbMat);

    void assets
      .ensureQuestAsset("Lantern_Fragment_02")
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
              cm.emissive.set("#4ef0ff");
              cm.emissiveIntensity = 1.5;
              (o as THREE.Mesh).material = cm;
              this.ownedMaterials.push(cm);
            }
          }
        });
        this.fragmentVisual.add(clone);
        this.syncFragmentVisibility();
      })
      .catch(() => undefined);

    const glowTex = createSoftOrbTexture(
      "rgba(205,255,255,0.95)",
      "rgba(75,230,248,0.52)",
      "rgba(20,120,165,0)",
    );
    const fragGlowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: "#6af2ff",
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.fragmentGlow = new THREE.Sprite(fragGlowMat);
    this.fragmentGlow.position.set(sx, sy + 0.82, sz);
    this.fragmentGlow.scale.set(2.1, 2.1, 1);
    this.group.add(this.fragmentGlow);
    this.ownedMaterials.push(fragGlowMat);
    this.ownedTextures.push(glowTex);

    // 4. Faint Magical Spore Clues along the branching Whispering Grove trails (subtle exploration breadcrumbs!)
    const traceMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: "#5ce6f4",
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ownedMaterials.push(traceMat);
    for (const tp of tracePoints) {
      const sp = new THREE.Sprite(traceMat);
      sp.position.set(tp[0], getWillowbrookHeight(tp[0], tp[2]) + 0.42, tp[2]);
      sp.scale.set(0.75, 0.75, 1);
      this.traceSprites.push(sp);
      this.group.add(sp);
    }

    // 5. Soft Atmospheric Woodland Light Shafts filtering down into the Whispering Grove
    this.lightShaftMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.1 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormalV = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewDir;
        void main() {
          float fade = smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.65, vUv.y);
          float edge = pow(abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.55);
          float shimmer = 0.82 + 0.18 * sin(uTime * 0.7 + vUv.x * 10.0);
          gl_FragColor = vec4(vec3(0.55, 0.85, 0.92), fade * edge * shimmer * uOpacity);
        }
      `,
    });
    const shaftGeo = new THREE.CylinderGeometry(0.55, 2.2, 8.5, 10, 1, true);
    const shaftSpots: [number, number][] = [
      [sx - 1.2, sz + 0.4],
      [sx - 8.5, sz - 5.2],
      [sx - 11.2, sz + 4.8],
      [sx - 18.0, sz - 1.5],
    ];
    for (const [gx, gz] of shaftSpots) {
      const m = new THREE.Mesh(shaftGeo, this.lightShaftMat);
      m.position.set(gx, getWillowbrookHeight(gx, gz) + 4.0, gz);
      m.rotation.set(0.18, 0.35, -0.22);
      m.renderOrder = 8;
      this.lightShafts.add(m);
    }
    this.group.add(this.lightShafts);
    this.ownedGeometries.push(shaftGeo);
    this.ownedMaterials.push(this.lightShaftMat);

    // 6. Subtle Magical Forest Motes around the Sanctuary
    this.moteBase = new Float32Array(GROVE_MOTE_COUNT * 3);
    const mPos = new Float32Array(GROVE_MOTE_COUNT * 3);
    for (let i = 0; i < GROVE_MOTE_COUNT; i++) {
      const a = (i / GROVE_MOTE_COUNT) * Math.PI * 2;
      const r = 0.9 + (i % 6) * 0.85;
      this.moteBase[i * 3] = sx + Math.cos(a) * r;
      this.moteBase[i * 3 + 1] = sy + 0.4 + (i % 5) * 0.48;
      this.moteBase[i * 3 + 2] = sz + Math.sin(a) * r;
      mPos[i * 3] = this.moteBase[i * 3];
      mPos[i * 3 + 1] = this.moteBase[i * 3 + 1];
      mPos[i * 3 + 2] = this.moteBase[i * 3 + 2];
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute("position", new THREE.BufferAttribute(mPos, 3));
    const mMat = new THREE.PointsMaterial({
      map: glowTex,
      color: "#9ef6e8",
      size: 0.16,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.motes = new THREE.Points(mGeo, mMat);
    this.motes.frustumCulled = false;
    this.group.add(this.motes);
    this.ownedGeometries.push(mGeo);
    this.ownedMaterials.push(mMat);
  }

  private syncFragmentVisibility(): void {
    const show = !this.fragmentCollected;
    this.fragmentVisual.visible = show;
    this.fragmentGlow.visible = show;
    for (const sp of this.traceSprites) {
      sp.visible = show;
    }
    this.motes.visible = !this.lowQuality && show;
  }

  syncState(obstructionCleared: boolean, fragmentGroveFound: boolean): void {
    this.obstructionCleared = obstructionCleared;
    this.fragmentCollected = fragmentGroveFound;

    if (obstructionCleared && this.obstructionBody) {
      this.physics.removeStaticBody(this.obstructionBody);
      this.obstructionBody = null;
    }
    if (obstructionCleared && this.clearAnimProgress < 0.01) {
      // Snap cleared branches neatly to the side when hydrating from a save
      this.clearAnimProgress = 1;
      this.applyBranchSlidePose();
    }

    this.syncFragmentVisibility();
  }

  triggerClearBranches(): void {
    this.obstructionCleared = true;
    if (this.obstructionBody) {
      this.physics.removeStaticBody(this.obstructionBody);
      this.obstructionBody = null;
    }
  }

  private applyBranchSlidePose(): void {
    const t = this.clearAnimProgress;
    const ease = t * t * (3 - 2 * t);
    this.obstructionGroup.position.set(
      this.sanctuaryPos.x - 1.15 - ease * 0.9,
      this.sanctuaryPos.y - ease * 0.12,
      this.sanctuaryPos.z + ease * 2.45,
    );
    this.obstructionGroup.rotation.y = ease * 0.95;
  }

  applyQuality(profile: QualityProfile): void {
    this.reducedMotion = profile.reducedMotion;
    this.lowQuality = profile.tier === "low";
    this.lightShafts.visible = !this.lowQuality;
    this.lightShaftMat.uniforms.uOpacity.value =
      profile.tier === "ultra" ? 0.12 : profile.tier === "high" ? 0.1 : 0.06;
    this.motes.visible = !this.lowQuality && !this.fragmentCollected;
  }

  getActiveParticleCount(): number {
    return this.motes.visible ? GROVE_MOTE_COUNT : 0;
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    lumiRescueRequested: boolean,
    interactPressed: boolean,
    interactHint: string,
    callbacks: WhisperingGroveCallbacks,
  ): InteractionPrompt | null {
    this.elapsed += this.reducedMotion ? dt * 0.25 : dt;
    this.lightShaftMat.uniforms.uTime.value = this.elapsed;

    // Smoothly slide cleared fallen branches aside
    if (this.obstructionCleared && this.clearAnimProgress < 1) {
      this.clearAnimProgress = Math.min(1, this.clearAnimProgress + dt * 1.6);
      this.applyBranchSlidePose();
    }

    // Gentle floating fragment & subtle trail spores
    if (!this.fragmentCollected) {
      this.fragmentVisual.rotation.y += dt * 0.85;
      this.fragmentVisual.position.y = this.sanctuaryPos.y + 0.78 + Math.sin(this.elapsed * 2.2) * 0.1;
      const gs = 2.0 + Math.sin(this.elapsed * 2.5) * 0.2;
      this.fragmentGlow.scale.set(gs, gs, 1);

      for (let i = 0; i < this.traceSprites.length; i++) {
        const sp = this.traceSprites[i];
        const s = 0.65 + Math.sin(this.elapsed * 2.1 + i * 1.1) * 0.16;
        sp.scale.set(s, s, 1);
      }
    }

    if (this.motes.visible) {
      const attr = this.motes.geometry.getAttribute("position") as THREE.BufferAttribute;
      for (let i = 0; i < GROVE_MOTE_COUNT; i++) {
        const bx = this.moteBase[i * 3];
        const by = this.moteBase[i * 3 + 1];
        const bz = this.moteBase[i * 3 + 2];
        attr.setXYZ(
          i,
          bx + Math.sin(this.elapsed * 0.6 + i) * 0.35,
          by + Math.sin(this.elapsed * 0.8 + i * 0.7) * 0.24,
          bz + Math.cos(this.elapsed * 0.55 + i) * 0.35,
        );
      }
      attr.needsUpdate = true;
    }

    if (this.fragmentCollected) return null;

    // Distance check to branch obstruction or Fragment 02
    const distToObstruction = Math.hypot(
      playerPos.x - (this.sanctuaryPos.x - 1.45),
      playerPos.z - this.sanctuaryPos.z,
    );
    const distToFragment = Math.hypot(
      playerPos.x - this.sanctuaryPos.x,
      playerPos.z - this.sanctuaryPos.z,
    );

    if (!this.obstructionCleared && (distToObstruction <= 2.9 || distToFragment <= 3.1)) {
      if (!lumiRescueRequested) {
        if (interactPressed) callbacks.onExamineBeforeQuest();
        return {
          label: "Examine Glowing Roots",
          actionHint: interactHint,
          kind: "grove",
        };
      }
      if (interactPressed) callbacks.onClearObstruction();
      return {
        label: "Clear Fallen Storm Branches",
        actionHint: interactHint,
        kind: "grove",
      };
    }

    if (this.obstructionCleared && distToFragment <= 2.85) {
      if (!lumiRescueRequested) {
        if (interactPressed) callbacks.onExamineBeforeQuest();
        return {
          label: "Examine Glowing Crystal",
          actionHint: interactHint,
          kind: "fragment",
        };
      }
      if (interactPressed) {
        this.fragmentCollected = true;
        this.syncFragmentVisibility();
        callbacks.onCollectGroveFragment();
      }
      return {
        label: "Retrieve Whispering Grove Light Fragment",
        actionHint: interactHint,
        kind: "fragment",
      };
    }

    return null;
  }

  dispose(): void {
    this.disposed = true;
    if (this.obstructionBody) {
      this.physics.removeStaticBody(this.obstructionBody);
      this.obstructionBody = null;
    }
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
  }
}
