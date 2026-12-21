import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";

export interface CharacterMoveResult {
  position: THREE.Vector3;
  grounded: boolean;
}

export interface GroundSample {
  hit: boolean;
  groundY: number;
  distance: number;
  normal: THREE.Vector3;
}

const FIXED_DT = 1 / 60;
const MAX_SUBSTEPS = 4;

export class PhysicsWorld {
  private world: RAPIER.World | null = null;
  private characterController: RAPIER.KinematicCharacterController | null = null;
  private playerBody: RAPIER.RigidBody | null = null;
  private playerCollider: RAPIER.Collider | null = null;
  private staticBodies: RAPIER.RigidBody[] = [];
  private bodyDebugMeshes = new Map<RAPIER.RigidBody, THREE.Mesh>();
  private debugGroup: THREE.Group | null = null;
  private accumulator = 0;
  private lastSteps = 0;

  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpPos = new THREE.Vector3();

  async init(): Promise<void> {
    await RAPIER.init();
    this.createWorld();
  }

  private createWorld(): void {
    this.world = new RAPIER.World({ x: 0, y: -24.0, z: 0 });
    this.world.timestep = FIXED_DT;

    const controller = this.world.createCharacterController(0.025);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.setMaxSlopeClimbAngle((52 * Math.PI) / 180);
    controller.setMinSlopeSlideAngle((58 * Math.PI) / 180);
    controller.enableAutostep(0.32, 0.14, true);
    controller.enableSnapToGround(0.28);
    controller.setApplyImpulsesToDynamicBodies(false);
    this.characterController = controller;
  }

  resetWorld(): void {
    if (this.world) {
      if (this.characterController) {
        this.world.removeCharacterController(this.characterController);
        this.characterController = null;
      }
      this.world.free();
      this.world = null;
    }
    this.playerBody = null;
    this.playerCollider = null;
    this.staticBodies = [];
    this.accumulator = 0;
    this.clearDebugMeshes();
    this.createWorld();
  }

  createPlayerCapsule(
    spawnPos: THREE.Vector3,
    radius: number,
    halfHeight: number,
  ): void {
    if (!this.world) throw new Error("Physics world not initialized");
    const centerY = spawnPos.y + halfHeight + radius + 0.04;
    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      spawnPos.x,
      centerY,
      spawnPos.z,
    );
    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.capsule(halfHeight, radius).setFriction(0.0);
    const collider = this.world.createCollider(colDesc, body);
    this.playerBody = body;
    this.playerCollider = collider;
  }

  teleportPlayer(feetPos: THREE.Vector3, radius: number, halfHeight: number): void {
    if (!this.playerBody) return;
    const centerY = feetPos.y + halfHeight + radius + 0.04;
    this.playerBody.setNextKinematicTranslation({ x: feetPos.x, y: centerY, z: feetPos.z });
    this.playerBody.setTranslation({ x: feetPos.x, y: centerY, z: feetPos.z }, true);
  }

  /**
   * Builds a Rapier trimesh collider directly from a simplified *_COL.glb scene,
   * never rendering the collider geometry in normal gameplay.
   */
  addStaticTrimeshFromGroup(
    colliderGroup: THREE.Group,
    position: [number, number, number],
    rotationY: number,
    scale: [number, number, number],
  ): number {
    if (!this.world) return 0;

    this.tmpPos.set(position[0], position[1], position[2]);
    this.tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rotationY);
    this.tmpScale.set(scale[0], scale[1], scale[2]);
    this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);

    colliderGroup.updateMatrixWorld(true);
    const verticesList: number[] = [];
    const indicesList: number[] = [];
    let vertexOffset = 0;
    const combinedMat = new THREE.Matrix4();

    colliderGroup.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      const posAttr = mesh.geometry.getAttribute("position");
      if (!posAttr) return;

      combinedMat.multiplyMatrices(this.tmpMat, mesh.matrixWorld);
      for (let i = 0; i < posAttr.count; i++) {
        this.tmpVec.fromBufferAttribute(posAttr, i).applyMatrix4(combinedMat);
        verticesList.push(this.tmpVec.x, this.tmpVec.y, this.tmpVec.z);
      }

      const indexAttr = mesh.geometry.getIndex();
      if (indexAttr) {
        for (let i = 0; i < indexAttr.count; i++) {
          indicesList.push(indexAttr.getX(i) + vertexOffset);
        }
      } else {
        for (let i = 0; i < posAttr.count; i++) {
          indicesList.push(i + vertexOffset);
        }
      }
      vertexOffset += posAttr.count;
    });

    if (verticesList.length < 9 || indicesList.length < 3) return 0;

    const vertices = new Float32Array(verticesList);
    const indices = new Uint32Array(indicesList);
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices), body);
    this.staticBodies.push(body);

    if (this.debugGroup) {
      this.addDebugTrimesh(vertices, indices);
    }
    return Math.round(indices.length / 3);
  }

  addStaticCapsule(
    position: [number, number, number],
    radius: number,
    halfHeight: number,
  ): void {
    if (!this.world) return;
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(position[0], position[1], position[2]),
    );
    this.world.createCollider(RAPIER.ColliderDesc.capsule(halfHeight, radius), body);
    this.staticBodies.push(body);
    if (this.debugGroup) {
      const geo = new THREE.CapsuleGeometry(radius, halfHeight * 2, 4, 8);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38d8ff,
        wireframe: true,
        transparent: true,
        opacity: 0.55,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(position[0], position[1], position[2]);
      this.debugGroup.add(mesh);
      this.bodyDebugMeshes.set(body, mesh);
    }
  }

  addStaticBox(
    position: [number, number, number],
    halfExtents: [number, number, number],
    rotationY = 0,
  ): RAPIER.RigidBody | null {
    if (!this.world) return null;
    this.tmpQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rotationY);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(position[0], position[1], position[2])
        .setRotation({ x: this.tmpQuat.x, y: this.tmpQuat.y, z: this.tmpQuat.z, w: this.tmpQuat.w }),
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(halfExtents[0], halfExtents[1], halfExtents[2]),
      body,
    );
    this.staticBodies.push(body);
    if (this.debugGroup) {
      const geo = new THREE.BoxGeometry(halfExtents[0] * 2, halfExtents[1] * 2, halfExtents[2] * 2);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff8833,
        wireframe: true,
        transparent: true,
        opacity: 0.72,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(position[0], position[1], position[2]);
      mesh.rotation.y = rotationY;
      this.debugGroup.add(mesh);
      this.bodyDebugMeshes.set(body, mesh);
    }
    return body;
  }

  removeStaticBody(body: RAPIER.RigidBody | null): void {
    if (!this.world || !body) return;
    const idx = this.staticBodies.indexOf(body);
    if (idx !== -1) {
      this.staticBodies.splice(idx, 1);
    }
    const debugMesh = this.bodyDebugMeshes.get(body);
    if (debugMesh) {
      this.debugGroup?.remove(debugMesh);
      debugMesh.geometry.dispose();
      (debugMesh.material as THREE.Material).dispose();
      this.bodyDebugMeshes.delete(body);
    }
    this.world.removeRigidBody(body);
  }

  moveCharacter(
    desiredDelta: THREE.Vector3,
    capsuleRadius: number,
    capsuleHalfHeight: number,
    outFeetPos: THREE.Vector3,
  ): boolean {
    if (!this.world || !this.characterController || !this.playerBody || !this.playerCollider) {
      return false;
    }

    this.characterController.computeColliderMovement(
      this.playerCollider,
      { x: desiredDelta.x, y: desiredDelta.y, z: desiredDelta.z },
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
    );

    const corrected = this.characterController.computedMovement();
    const cur = this.playerBody.translation();
    const nextX = cur.x + corrected.x;
    const nextY = cur.y + corrected.y;
    const nextZ = cur.z + corrected.z;

    this.playerBody.setNextKinematicTranslation({ x: nextX, y: nextY, z: nextZ });
    this.playerBody.setTranslation({ x: nextX, y: nextY, z: nextZ }, true);

    outFeetPos.set(nextX, nextY - capsuleHalfHeight - capsuleRadius, nextZ);
    return this.characterController.computedGrounded();
  }

  /** Samples the exact walkable surface elevation and normal directly below a world point. */
  sampleGround(x: number, feetY: number, z: number, maxDrop: number, out: GroundSample): GroundSample {
    out.hit = false;
    out.groundY = feetY;
    out.distance = maxDrop;
    out.normal.set(0, 1, 0);
    if (!this.world) return out;

    const originOffset = 0.6;
    const ray = new RAPIER.Ray({ x, y: feetY + originOffset, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRayAndGetNormal(
      ray,
      originOffset + maxDrop,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      this.playerCollider ?? undefined,
    );
    if (!hit) return out;

    const hitY = feetY + originOffset - hit.timeOfImpact;
    out.hit = true;
    out.groundY = hitY;
    out.distance = Math.max(0, feetY - hitY);
    out.normal.set(hit.normal.x, hit.normal.y, hit.normal.z).normalize();
    return out;
  }

  /**
   * Casts a padded 5-ray probe from camera target toward desired camera position so the camera
   * smoothly pulls forward before its near-plane corners can clip into curved cave walls or ceilings.
   */
  castCameraRay(
    origin: THREE.Vector3,
    directionNormalized: THREE.Vector3,
    maxDistance: number,
    wallMargin = 0.42,
  ): number {
    if (!this.world) return maxDistance;

    // Build orthonormal lateral & vertical offsets around the camera ray
    const dx = directionNormalized.x;
    const dy = directionNormalized.y;
    const dz = directionNormalized.z;
    let rx = -dz;
    let rz = dx;
    const rLen = Math.hypot(rx, rz);
    if (rLen > 0.001) {
      rx /= rLen;
      rz /= rLen;
    } else {
      rx = 1;
      rz = 0;
    }
    const ux = -dy * rz;
    const uy = rx * dz - rz * dx;
    const uz = dy * rx;
    const uLen = Math.hypot(ux, uy, uz) || 1;
    const nux = ux / uLen;
    const nuy = uy / uLen;
    const nuz = uz / uLen;

    const pad = 0.22;
    const offsets: [number, number, number][] = [
      [0, 0, 0],
      [rx * pad, 0, rz * pad],
      [-rx * pad, 0, -rz * pad],
      [nux * pad, nuy * pad, nuz * pad],
      [-nux * pad, -nuy * pad, -nuz * pad],
    ];

    let minDist = maxDistance;
    for (let i = 0; i < offsets.length; i++) {
      const [ox, oy, oz] = offsets[i];
      const ray = new RAPIER.Ray(
        { x: origin.x + ox, y: origin.y + oy, z: origin.z + oz },
        { x: dx, y: dy, z: dz },
      );
      const hit = this.world.castRay(
        ray,
        minDist,
        true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        undefined,
        this.playerCollider ?? undefined,
      );
      if (hit) {
        const safe = Math.max(1.15, hit.timeOfImpact - wallMargin);
        if (safe < minDist) minDist = safe;
      }
    }
    return minDist;
  }

  step(dt: number, onFixedStep: (fixedDt: number) => void): number {
    if (!this.world) return 0;
    this.accumulator += Math.min(dt, 0.1);
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) {
      onFixedStep(FIXED_DT);
      this.world.step();
      this.accumulator -= FIXED_DT;
      steps += 1;
    }
    if (steps === MAX_SUBSTEPS && this.accumulator > FIXED_DT) {
      // Drop excess backlog to prevent spiral of death on slow frames.
      this.accumulator = 0;
    }
    this.lastSteps = steps;
    return steps;
  }

  getLastSteps(): number {
    return this.lastSteps;
  }

  getColliderCount(): number {
    return this.world ? this.world.colliders.len() : 0;
  }

  attachDebugScene(scene: THREE.Scene): THREE.Group {
    if (!this.debugGroup) {
      this.debugGroup = new THREE.Group();
      this.debugGroup.name = "PhysicsDebugColliders";
      this.debugGroup.visible = false;
      scene.add(this.debugGroup);
    }
    return this.debugGroup;
  }

  setDebugVisible(visible: boolean): void {
    if (this.debugGroup) {
      this.debugGroup.visible = visible;
    }
  }

  isDebugVisible(): boolean {
    return Boolean(this.debugGroup?.visible);
  }

  private addDebugTrimesh(vertices: Float32Array, indices: Uint32Array): void {
    if (!this.debugGroup) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(vertices, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    const mat = new THREE.MeshBasicMaterial({
      color: 0x00ffaa,
      wireframe: true,
      transparent: true,
      opacity: 0.45,
    });
    this.debugGroup.add(new THREE.Mesh(geo, mat));
  }

  private clearDebugMeshes(): void {
    this.bodyDebugMeshes.clear();
    if (!this.debugGroup) return;
    for (const child of [...this.debugGroup.children]) {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
      this.debugGroup.remove(child);
    }
  }

  dispose(): void {
    this.clearDebugMeshes();
    this.debugGroup = null;
    if (this.world) {
      if (this.characterController) {
        this.world.removeCharacterController(this.characterController);
        this.characterController = null;
      }
      this.world.free();
      this.world = null;
    }
    this.playerBody = null;
    this.playerCollider = null;
    this.staticBodies = [];
  }
}
