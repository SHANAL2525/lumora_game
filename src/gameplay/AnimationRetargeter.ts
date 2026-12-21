import * as THREE from "three";
import type { KiroClipName } from "../types/game";

export interface FbxRetargetOptions {
  targetClipName: KiroClipName;
  /** Strips horizontal (X/Z) Hips displacement so Rapier capsule physics remains authoritative. */
  stripHorizontalRootMotion?: boolean;
  /** Optional vertical Hips offset adjustment (meters, world Y up) applied after scale/axis conversion. */
  hipsVerticalBiasM?: number;
  /** Clamps vertical hip swing relative to rest pose so dive/swim clips stay aligned with capsule. */
  clampVerticalDeltaM?: [number, number];
}

interface BoneRestInfo {
  bone: THREE.Bone;
  normName: string;
  worldQuat: THREE.Quaternion;
  parentWorldQuat: THREE.Quaternion;
  localPos: THREE.Vector3;
}

function normalizeBoneName(name: string): string {
  return name.replace(/^mixamorig:?/i, "").toLowerCase();
}

function collectBoneRestMap(root: THREE.Object3D): {
  byNorm: Map<string, BoneRestInfo>;
  armatureQuat: THREE.Quaternion;
} {
  root.updateMatrixWorld(true);
  const byNorm = new Map<string, BoneRestInfo>();
  const armatureQuat = new THREE.Quaternion();

  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      const bone = obj as THREE.Bone;
      const worldQuat = bone.getWorldQuaternion(new THREE.Quaternion());
      const parentWorldQuat = bone.parent
        ? bone.parent.getWorldQuaternion(new THREE.Quaternion())
        : new THREE.Quaternion();
      const normName = normalizeBoneName(bone.name);
      if (normName === "hips" && bone.parent) {
        armatureQuat.copy(parentWorldQuat);
      }
      byNorm.set(normName, {
        bone,
        normName,
        worldQuat,
        parentWorldQuat,
        localPos: bone.position.clone(),
      });
    }
  });

  return { byNorm, armatureQuat };
}

/**
 * Exact rest-pose-preserving FBX-to-Kiro GLB animation retargeter.
 *
 * Verified against Kiro.glb (33 Mixamo bones under Armature Rx(+90deg), meters)
 * and Mixamo animation-only FBX files (33 matching bones, Y-up root, centimeters,
 * slight hand/leg rest-pose deltas up to 18.1deg):
 *
 * For every bone b with parent p:
 *   Pre[b]  = inv(W_kiro[p]) * W_fbx[p]
 *   Post[b] = inv(W_fbx[b]) * W_kiro[b]
 *   q_kiro(t) = Pre[b] * q_fbx(t) * Post[b]
 *
 * At rest pose (q_fbx = inv(W_fbx[p]) * W_fbx[b]), q_kiro simplifies algebraically
 * to inv(W_kiro[p]) * W_kiro[b] = L_kiro[b] — guaranteeing 0deg bind-pose distortion!
 */
export function retargetFbxClipToKiro(
  kiroRoot: THREE.Object3D,
  fbxRoot: THREE.Object3D,
  sourceClip: THREE.AnimationClip,
  options: FbxRetargetOptions,
): THREE.AnimationClip {
  const kiroInfo = collectBoneRestMap(kiroRoot);
  const fbxInfo = collectBoneRestMap(fbxRoot);

  // Measure cm-vs-m ratio directly from Hips bone rest height (verified ~0.01 for Mixamo FBX -> GLB)
  const kiroHips = kiroInfo.byNorm.get("hips");
  const fbxHips = fbxInfo.byNorm.get("hips");
  let posScale = 0.01;
  if (kiroHips && fbxHips) {
    const kLen = kiroHips.localPos.length();
    const fLen = fbxHips.localPos.length();
    if (fLen > 1e-4 && kLen > 1e-4) {
      posScale = kLen / fLen;
    }
  }

  const armInvQuat = kiroInfo.armatureQuat.clone().invert();
  const retargetedTracks: THREE.KeyframeTrack[] = [];

  const qPre = new THREE.Quaternion();
  const qPost = new THREE.Quaternion();
  const qSrc = new THREE.Quaternion();
  const qDst = new THREE.Quaternion();
  const qPrev = new THREE.Quaternion();
  const vTmp = new THREE.Vector3();

  for (const track of sourceClip.tracks) {
    const dotIdx = track.name.lastIndexOf(".");
    if (dotIdx <= 0) continue;

    const rawBoneName = track.name.slice(0, dotIdx);
    const property = track.name.slice(dotIdx + 1);
    const normName = normalizeBoneName(rawBoneName);

    const kBone = kiroInfo.byNorm.get(normName);
    const fBone = fbxInfo.byNorm.get(normName);
    if (!kBone || !fBone) continue;

    const targetTrackName = `${kBone.bone.name}.${property}`;

    if (property === "quaternion" && track instanceof THREE.QuaternionKeyframeTrack) {
      // Pre[b] = inv(W_kiro[parent]) * W_fbx[parent]
      qPre.copy(kBone.parentWorldQuat).invert().multiply(fBone.parentWorldQuat);
      // Post[b] = inv(W_fbx[b]) * W_kiro[b]
      qPost.copy(fBone.worldQuat).invert().multiply(kBone.worldQuat);

      const srcVals = track.values;
      const dstVals = new Float32Array(srcVals.length);
      const keyCount = srcVals.length / 4;

      for (let i = 0; i < keyCount; i++) {
        const idx = i * 4;
        qSrc.set(srcVals[idx], srcVals[idx + 1], srcVals[idx + 2], srcVals[idx + 3]).normalize();
        qDst.copy(qPre).multiply(qSrc).multiply(qPost).normalize();

        // Enforce shortest-arc hemisphere continuity so SLERP never flips 360deg between keys
        if (i > 0 && qDst.dot(qPrev) < 0) {
          qDst.x = -qDst.x;
          qDst.y = -qDst.y;
          qDst.z = -qDst.z;
          qDst.w = -qDst.w;
        }
        qPrev.copy(qDst);

        dstVals[idx] = qDst.x;
        dstVals[idx + 1] = qDst.y;
        dstVals[idx + 2] = qDst.z;
        dstVals[idx + 3] = qDst.w;
      }

      retargetedTracks.push(
        new THREE.QuaternionKeyframeTrack(targetTrackName, Float32Array.from(track.times), dstVals),
      );
    } else if (
      property === "position" &&
      normName === "hips" &&
      track instanceof THREE.VectorKeyframeTrack
    ) {
      // Only translate Hips (child bones keep Kiro's exact rest bone lengths!)
      const srcVals = track.values;
      const dstVals = new Float32Array(srcVals.length);
      const keyCount = srcVals.length / 3;
      const restHipsZ = kBone.localPos.z; // Under Rx(+90deg) Armature, local -Z is world +Y up!
      const stripHoriz = options.stripHorizontalRootMotion ?? true;
      const verticalBias = options.hipsVerticalBiasM ?? 0;

      // Baseline horizontal position at frame 0 so non-stripped clips don't jump
      const baseX = srcVals[0];
      const baseZ = srcVals[2];

      for (let i = 0; i < keyCount; i++) {
        const idx = i * 3;
        const fx = (stripHoriz ? 0 : srcVals[idx] - baseX) * posScale;
        const fy = srcVals[idx + 1] * posScale + verticalBias;
        const fz = (stripHoriz ? 0 : srcVals[idx + 2] - baseZ) * posScale;

        // Convert FBX world-up Y vector into Kiro Armature local frame via inv(Q_armature)
        vTmp.set(fx, fy, fz).applyQuaternion(armInvQuat);

        if (stripHoriz) {
          vTmp.x = kBone.localPos.x;
          vTmp.y = kBone.localPos.y;
        }
        if (options.clampVerticalDeltaM) {
          // Remember: local Z = -worldY, so higher worldY = more negative local Z
          const worldDeltaY = -(vTmp.z - restHipsZ);
          const clampedDelta = THREE.MathUtils.clamp(
            worldDeltaY,
            options.clampVerticalDeltaM[0],
            options.clampVerticalDeltaM[1],
          );
          vTmp.z = restHipsZ - clampedDelta;
        }

        dstVals[idx] = vTmp.x;
        dstVals[idx + 1] = vTmp.y;
        dstVals[idx + 2] = vTmp.z;
      }

      retargetedTracks.push(
        new THREE.VectorKeyframeTrack(targetTrackName, Float32Array.from(track.times), dstVals),
      );
    }
    // Scale tracks are intentionally omitted so Kiro's proportions stay 100% original.
  }

  return new THREE.AnimationClip(options.targetClipName, sourceClip.duration, retargetedTracks);
}
