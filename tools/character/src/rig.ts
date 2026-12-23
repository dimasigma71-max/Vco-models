import * as THREE from "three";
import { DEG, V3, v3 } from "./math";

/**
 * Skeleton description (metres, Y up, character faces +Z, character's LEFT side is +X).
 * Rest pose is a relaxed A-pose. All bones have identity rest rotation, so the
 * local axes of every bone are aligned with the world axes (easy to retarget).
 */

export interface BoneDef {
  name: string;
  parent: string | null;
  pos: V3; // world rest position
}

export const mirrorX = (p: V3): V3 => [-p[0], p[1], p[2]];

// ---------- arm ----------
const SHOULDER_L: V3 = [0.185, 1.44, 0.0];
export const ARM_DIR: V3 = [Math.sin(25 * DEG), -Math.cos(25 * DEG), 0];
const ELBOW_L = v3.add(SHOULDER_L, v3.mul(ARM_DIR, 0.31));
export const FORE_DIR: V3 = v3.norm(v3.add(ARM_DIR, [0, 0, 0.14]));
const WRIST_L = v3.add(ELBOW_L, v3.mul(FORE_DIR, 0.27));

// hand frame (left hand): a = along the hand, t = thumb side (+Z), n = palm normal
export const HAND_A: V3 = FORE_DIR;
export const HAND_T: V3 = [0, 0, 1];
export const HAND_N: V3 = v3.norm([FORE_DIR[1], -FORE_DIR[0], 0]);

const lin = (o: V3, ...terms: Array<[V3, number]>): V3 => {
  let r: V3 = [...o];
  for (const [d, s] of terms) r = v3.add(r, v3.mul(d, s));
  return r;
};

export interface FingerDef {
  key: string; // Thumb | Index | Middle | Ring | Pinky
  joints: V3[]; // base, j1, j2, tip  (left hand, world rest)
  radii: number[]; // radius at base, j1, j2, tip
}

function fingerChain(base: V3, lens: number[], dirs: V3[]): V3[] {
  const pts: V3[] = [base];
  for (let i = 0; i < lens.length; i++) pts.push(v3.add(pts[i], v3.mul(dirs[i], lens[i])));
  return pts;
}

function buildFingersLeft(): FingerDef[] {
  const out: FingerDef[] = [];
  const specs: Array<[string, number, number[], number[], number[]]> = [
    // key, z offset across the palm, lengths, cumulative curl (deg), radii
    ["Index", 0.032, [0.04, 0.025, 0.021], [10, 28, 42], [0.0092, 0.0084, 0.0074, 0.0058]],
    ["Middle", 0.011, [0.044, 0.028, 0.022], [14, 34, 48], [0.0094, 0.0086, 0.0076, 0.006]],
    ["Ring", -0.01, [0.04, 0.026, 0.02], [18, 40, 54], [0.0088, 0.008, 0.007, 0.0056]],
    ["Pinky", -0.03, [0.032, 0.02, 0.018], [22, 44, 58], [0.0078, 0.0070, 0.0062, 0.005]],
  ];
  for (const [key, z, lens, curls, radii] of specs) {
    const base = lin(WRIST_L, [HAND_A, 0.088], [HAND_T, z], [HAND_N, 0.0]);
    const dirs = curls.map((c) => v3.add(v3.mul(HAND_A, Math.cos(c * DEG)), v3.mul(HAND_N, Math.sin(c * DEG))));
    out.push({ key, joints: fingerChain(base, lens, dirs), radii });
  }
  // thumb
  const tb = lin(WRIST_L, [HAND_A, 0.03], [HAND_T, 0.03], [HAND_N, 0.012]);
  const td: V3[] = [
    v3.norm(lin([0, 0, 0], [HAND_A, 0.8], [HAND_T, 0.5], [HAND_N, 0.3])),
    v3.norm(lin([0, 0, 0], [HAND_A, 0.76], [HAND_T, 0.34], [HAND_N, 0.55])),
    v3.norm(lin([0, 0, 0], [HAND_A, 0.62], [HAND_T, 0.2], [HAND_N, 0.78])),
  ];
  out.unshift({ key: "Thumb", joints: fingerChain(tb, [0.04, 0.032, 0.027], td), radii: [0.0135, 0.0115, 0.0098, 0.0078] });
  return out;
}
export const FINGERS_L = buildFingersLeft();
export const FINGERS_R: FingerDef[] = FINGERS_L.map((f) => ({ ...f, joints: f.joints.map(mirrorX) }));
export const FINGER_KEYS = FINGERS_L.map((f) => f.key);

// ---------- legs ----------
export const HIP_L: V3 = [0.09, 0.925, 0.0];
export const KNEE_L: V3 = [0.088, 0.505, 0.012];
export const ANKLE_L: V3 = [0.082, 0.082, -0.002];
export const BALL_L: V3 = [0.088, 0.03, 0.145];

// ---------- weapon mount on the back ----------
export const WEAPON_MOUNT_POS: V3 = [0.0, 1.3, -0.153];
export const WEAPON_MOUNT_Z: V3 = v3.norm([0.42, 0.9, -0.05]);
export const WEAPON_MOUNT_Y: V3 = v3.norm([0.9, -0.4, 0]);

export function basisQuat(z: V3, yHint: V3): THREE.Quaternion {
  const Z = new THREE.Vector3(...z).normalize();
  const X = new THREE.Vector3(...yHint).cross(Z).normalize();
  const Y = new THREE.Vector3().crossVectors(Z, X).normalize();
  const m = new THREE.Matrix4().makeBasis(X, Y, Z);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}
export const WEAPON_MOUNT_QUAT = basisQuat(WEAPON_MOUNT_Z, WEAPON_MOUNT_Y);

function buildDefs(): BoneDef[] {
  const defs: BoneDef[] = [];
  const add = (name: string, parent: string | null, pos: V3) => defs.push({ name, parent, pos });
  add("Root", null, [0, 0, 0]);
  add("Hips", "Root", [0, 0.96, 0]);
  add("Spine", "Hips", [0, 1.06, -0.005]);
  add("Spine1", "Spine", [0, 1.19, -0.003]);
  add("Spine2", "Spine1", [0, 1.33, 0.0]);
  add("Neck", "Spine2", [0, 1.5, -0.015]);
  add("Head", "Neck", [0, 1.615, -0.01]);
  add("Jaw", "Head", [0, 1.655, 0.0]);
  add("LeftEye", "Head", [0.0315, 1.686, 0.0705]);
  add("RightEye", "Head", [-0.0315, 1.686, 0.0705]);
  for (const side of ["Left", "Right"] as const) {
    const m = (p: V3): V3 => (side === "Left" ? p : mirrorX(p));
    add(`${side}Shoulder`, "Spine2", m([0.025, 1.465, 0.035]));
    add(`${side}Arm`, `${side}Shoulder`, m(SHOULDER_L));
    add(`${side}ForeArm`, `${side}Arm`, m(ELBOW_L));
    add(`${side}Hand`, `${side}ForeArm`, m(WRIST_L));
    const fingers = side === "Left" ? FINGERS_L : FINGERS_R;
    for (const f of fingers) {
      for (let i = 0; i < 3; i++) {
        add(`${side}Hand${f.key}${i + 1}`, i === 0 ? `${side}Hand` : `${side}Hand${f.key}${i}`, f.joints[i]);
      }
    }
    add(`${side}UpLeg`, "Hips", m(HIP_L));
    add(`${side}Leg`, `${side}UpLeg`, m(KNEE_L));
    add(`${side}Foot`, `${side}Leg`, m(ANKLE_L));
    add(`${side}ToeBase`, `${side}Foot`, m(BALL_L));
  }
  // VCO: the weapon bone hangs on the chest (Spine2), so it stays glued to the back / hands
  // when the game mixes the upper body of one clip with the legs of another.
  add("Weapon", "Spine2", WEAPON_MOUNT_POS);
  return defs;
}
export const BONE_DEFS = buildDefs();

export class Rig {
  root: THREE.Bone;
  bones: Record<string, THREE.Bone> = {};
  list: THREE.Bone[] = [];
  idx: Record<string, number> = {};
  restWorld: Record<string, V3> = {};
  restLocalPos: Record<string, THREE.Vector3> = {};
  restLocalQuat: Record<string, THREE.Quaternion> = {};
  skeleton: THREE.Skeleton;

  constructor() {
    const parentPos: Record<string, V3> = {};
    for (const d of BONE_DEFS) {
      const b = new THREE.Bone();
      b.name = d.name;
      const pp = d.parent ? parentPos[d.parent] : ([0, 0, 0] as V3);
      const lp = v3.sub(d.pos, pp);
      b.position.set(lp[0], lp[1], lp[2]);
      if (d.name === "Weapon") b.quaternion.copy(WEAPON_MOUNT_QUAT);
      this.restLocalPos[d.name] = b.position.clone();
      this.restLocalQuat[d.name] = b.quaternion.clone();
      this.restWorld[d.name] = d.pos;
      parentPos[d.name] = d.pos;
      this.bones[d.name] = b;
      this.idx[d.name] = this.list.length;
      this.list.push(b);
      if (d.parent) this.bones[d.parent].add(b);
    }
    this.root = this.bones["Root"];
    this.root.updateMatrixWorld(true);
    this.skeleton = new THREE.Skeleton(this.list);
  }

  reset() {
    for (const b of this.list) {
      b.position.copy(this.restLocalPos[b.name]);
      b.quaternion.copy(this.restLocalQuat[b.name]);
    }
  }
  update() {
    this.root.updateMatrixWorld(true);
  }
  wp(name: string, out = new THREE.Vector3()) {
    return out.setFromMatrixPosition(this.bones[name].matrixWorld);
  }
  wq(name: string, out = new THREE.Quaternion()) {
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    this.bones[name].matrixWorld.decompose(p, out, s);
    return out;
  }
}
