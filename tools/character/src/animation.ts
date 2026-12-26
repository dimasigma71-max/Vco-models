import * as THREE from "three";
import { DEG, V3, clamp, cyc, lerp, profile, smooth } from "./math";
import { HAND_A, Rig, WEAPON_MOUNT_POS, WEAPON_MOUNT_QUAT, basisQuat } from "./rig";

const FPS = 30;
const D = DEG;
type Side = "Left" | "Right";
const SIDES: Side[] = ["Left", "Right"];
const sgn = (s: Side) => (s === "Left" ? 1 : -1);

export interface LegP {
  hip: number; // flexion, + forward (deg)
  abd: number; // + outward
  rot: number; // + toes outward
  knee: number; // flexion
  foot: number; // WORLD pitch of the foot, + toes down
  toe: number; // + toes up
}
export interface ArmP {
  fwd: number; // swing, + forward
  add: number; // adduction towards the body (A-pose -> hanging)
  elbow: number;
  wrist: number;
  curl: number;
  thumb: number;
}
export interface Pose {
  x: number;
  z: number;
  lift: number;
  pelvis: V3; // pitch, yaw(+left), roll(+lean right)
  trunk: V3;
  head: V3; // absolute orientation
  L: LegP;
  R: LegP;
  aL: ArmP;
  aR: ArmP;
  shrug: number;
}

const leg0 = (): LegP => ({ hip: 1, abd: 0, rot: 3, knee: 3, foot: 0, toe: 0 });
const arm0 = (): ArmP => ({ fwd: 0, add: 14, elbow: 12, wrist: 0, curl: 0.2, thumb: 0.2 });
export const pose0 = (): Pose => ({
  x: 0,
  z: 0,
  lift: 0,
  pelvis: [0, 0, 0],
  trunk: [0, 0, 0],
  head: [0, 0, 0],
  L: leg0(),
  R: leg0(),
  aL: arm0(),
  aR: arm0(),
  shrug: 0,
});

export interface AnimSet {
  clips: THREE.AnimationClip[];
  speeds: Record<string, number>;
  loops: Record<string, boolean>;
  durations: Record<string, number>;
  pistolMount: { p: THREE.Vector3; q: THREE.Quaternion };
}

const v = (a: V3) => new THREE.Vector3(a[0], a[1], a[2]);

export function buildAnimations(rig: Rig): AnimSet {
  const bn = rig.bones;
  const E = new THREE.Euler();
  const setRot = (name: string, x: number, y: number, z: number, order: THREE.EulerOrder = "XYZ") => {
    E.set(x * D, y * D, z * D, order);
    bn[name].quaternion.setFromEuler(E);
  };
  const hipsRest = rig.restLocalPos["Hips"];
  const S2 = rig.restWorld["Spine2"];
  const toS2 = (w: V3): V3 => [w[0] - S2[0], w[1] - S2[1], w[2] - S2[2]];

  // ----------------------------------------------------------------------------------------
  //  FK pose application
  // ----------------------------------------------------------------------------------------
  const setFingers = (S: Side, curl: number, thumb: number) => {
    const sign = S === "Right" ? 1 : -1;
    const mult: Record<string, number> = { Index: 0.9, Middle: 1.0, Ring: 1.08, Pinky: 1.18 };
    for (const k of Object.keys(mult)) {
      const c = curl * mult[k];
      setRot(`${S}Hand${k}1`, 0, 0, sign * c * 58);
      setRot(`${S}Hand${k}2`, 0, 0, sign * c * 80);
      setRot(`${S}Hand${k}3`, 0, 0, sign * c * 55);
    }
    setRot(`${S}HandThumb1`, 0, sign * thumb * 22, sign * thumb * 8);
    setRot(`${S}HandThumb2`, 0, sign * thumb * 28, 0);
    setRot(`${S}HandThumb3`, 0, sign * thumb * 36, 0);
  };

  const applyBody = (P: Pose, fkArms = true) => {
    rig.reset();
    bn.Hips.position.set(hipsRest.x + P.x, hipsRest.y, hipsRest.z + P.z);
    setRot("Hips", P.pelvis[0], P.pelvis[1], P.pelvis[2], "YXZ");
    for (const n of ["Spine", "Spine1", "Spine2"]) setRot(n, P.trunk[0] / 3, P.trunk[1] / 3, P.trunk[2] / 3, "YXZ");
    const rel: V3 = [
      P.head[0] - (P.pelvis[0] + P.trunk[0]),
      P.head[1] - (P.pelvis[1] + P.trunk[1]),
      P.head[2] - (P.pelvis[2] + P.trunk[2]),
    ];
    setRot("Neck", rel[0] * 0.4, rel[1] * 0.4, rel[2] * 0.4, "YXZ");
    setRot("Head", rel[0] * 0.6, rel[1] * 0.6, rel[2] * 0.6, "YXZ");
    for (const S of SIDES) {
      const s = sgn(S);
      const L = S === "Left" ? P.L : P.R;
      setRot(`${S}UpLeg`, -L.hip, s * L.rot, s * L.abd);
      setRot(`${S}Leg`, L.knee, 0, 0);
      setRot(`${S}Foot`, L.foot - P.pelvis[0] + L.hip - L.knee, 0, 0);
      setRot(`${S}ToeBase`, -L.toe, 0, 0);
      const A = S === "Left" ? P.aL : P.aR;
      setRot(`${S}Shoulder`, 0, 0, s * P.shrug);
      if (fkArms) {
        setRot(`${S}Arm`, -A.fwd, 0, -s * A.add);
        setRot(`${S}ForeArm`, -A.elbow, 0, 0);
        setRot(`${S}Hand`, A.wrist, 0, 0);
      }
      setFingers(S, A.curl, A.thumb);
    }
    rig.update();
  };

  // ----------------------------------------------------------------------------------------
  //  Ground contact
  // ----------------------------------------------------------------------------------------
  const sole = {
    heel: new THREE.Vector3(0, -0.08, -0.058),
    ball: new THREE.Vector3(0, -0.03, 0),
    toe: new THREE.Vector3(0, -0.022, 0.078),
  };
  const tmp = new THREE.Vector3();
  const lowest = () => {
    let best = { y: 1e9, z: 0, side: "Left" as Side };
    for (const S of SIDES) {
      const foot = bn[`${S}Foot`].matrixWorld;
      const toe = bn[`${S}ToeBase`].matrixWorld;
      const pts: Array<[THREE.Vector3, THREE.Matrix4]> = [
        [sole.heel, foot],
        [sole.ball, toe],
        [sole.toe, toe],
      ];
      for (const [p, m] of pts) {
        tmp.copy(p).applyMatrix4(m);
        if (tmp.y < best.y) best = { y: tmp.y, z: tmp.z, side: S };
      }
    }
    return best;
  };
  const groundSolve = (lift: number) => {
    const lo = lowest();
    bn.Hips.position.y += lift - lo.y;
    rig.update();
    return { z: lo.z, side: lo.side, y: bn.Hips.position.y };
  };

  // ----------------------------------------------------------------------------------------
  //  Arm IK + weapon
  // ----------------------------------------------------------------------------------------
  const names = (S: Side) => ({ sh: `${S}Shoulder`, arm: `${S}Arm`, fore: `${S}ForeArm`, hand: `${S}Hand` });
  const tq = new THREE.Quaternion();
  const solveArm = (S: Side, target: THREE.Vector3, handQ: THREE.Quaternion, poleIn: THREE.Vector3) => {
    const n = names(S);
    const rw = rig.restWorld;
    const restUp = v(rw[n.fore]).sub(v(rw[n.arm]));
    const restFore = v(rw[n.hand]).sub(v(rw[n.fore]));
    const L1 = restUp.length();
    const L2 = restFore.length();
    restUp.normalize();
    restFore.normalize();
    const Sp = rig.wp(n.arm);
    const dirT = target.clone().sub(Sp);
    const dist = clamp(dirT.length(), 0.08, (L1 + L2) * 0.998);
    dirT.normalize();
    const T = Sp.clone().addScaledVector(dirT, dist);
    const cosA = clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1);
    const A = Math.acos(cosA);
    const pole = poleIn.clone().normalize();
    const perp = pole.clone().sub(dirT.clone().multiplyScalar(pole.dot(dirT)));
    if (perp.lengthSq() < 1e-6) perp.set(0, -1, 0);
    perp.normalize();
    const Epos = Sp.clone().addScaledVector(dirT, L1 * Math.cos(A)).addScaledVector(perp, L1 * Math.sin(A));
    const uDir = Epos.clone().sub(Sp).normalize();
    const fDir = T.clone().sub(Epos).normalize();
    const qUpper = new THREE.Quaternion().setFromUnitVectors(restUp, uDir);
    const parentQ = rig.wq(n.sh);
    bn[n.arm].quaternion.copy(parentQ.clone().invert().multiply(qUpper));
    bn[n.arm].updateMatrixWorld(true);
    const a = restFore.clone().applyQuaternion(qUpper);
    const qSwing = new THREE.Quaternion().setFromUnitVectors(a, fDir);
    const qForeW = qSwing.multiply(qUpper.clone());
    bn[n.fore].quaternion.copy(qUpper.clone().invert().multiply(qForeW));
    bn[n.fore].updateMatrixWorld(true);
    bn[n.hand].quaternion.copy(qForeW.clone().invert().multiply(handQ));
    bn[n.hand].updateMatrixWorld(true);
    return tq;
  };

  const frameQuat = (a: THREE.Vector3, t: THREE.Vector3) => {
    const A = a.clone().normalize();
    const T = t.clone().sub(A.clone().multiplyScalar(t.dot(A))).normalize();
    const C = new THREE.Vector3().crossVectors(A, T);
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(A, T, C));
  };
  const restA: Record<Side, THREE.Vector3> = {
    Left: new THREE.Vector3(HAND_A[0], HAND_A[1], HAND_A[2]),
    Right: new THREE.Vector3(-HAND_A[0], HAND_A[1], HAND_A[2]),
  };
  const restN: Record<Side, THREE.Vector3> = {
    Left: new THREE.Vector3(HAND_A[1], -HAND_A[0], 0).normalize(),
    Right: new THREE.Vector3(-HAND_A[1], -HAND_A[0], 0).normalize(),
  };
  const handQuatFor = (S: Side, aW: THREE.Vector3, tW: THREE.Vector3) => {
    const qr = frameQuat(restA[S], new THREE.Vector3(0, 0, 1));
    const qt = frameQuat(aW, tW);
    return qt.multiply(qr.invert());
  };

  // grips in weapon-local space
  const grips = (() => {
    const mk = (S: Side, a: V3, t: V3, obj: V3) => {
      const q = handQuatFor(S, v(a), v(t));
      const n = restN[S].clone().applyQuaternion(q);
      const aL = v(a).normalize();
      const wrist = v(obj).addScaledVector(n, -0.03).addScaledVector(aL, -0.055);
      return { q, wrist };
    };
    return {
      Right: mk("Right", [0, 0.12, 0.99], [0, 0.99, -0.12], [0, 0, 0]),
      // VCO: hand moved to the handguard of ak47.glb
      Left: mk("Left", [-0.2, 0.05, 0.97], [0.5, 0.86, 0.1], [0, 0.088, 0.3]),
      // VCO: support hand for the pistol (wraps the shooting hand)
      LeftPistol: mk("Left", [-0.42, 0.02, 0.9], [0.25, 0.95, 0.12], [0.02, -0.012, 0.03]),
    };
  })();

  const quatFrom = (z: V3, y: V3) => basisQuat(z, y);
  const KEYS = [
    { p: toS2(WEAPON_MOUNT_POS), q: WEAPON_MOUNT_QUAT.clone() },
    { p: toS2([-0.2, 1.6, -0.1]), q: quatFrom([0.0, 0.8, 0.6], [0, 0.6, -0.8]) },
    { p: toS2([-0.17, 1.46, 0.1]), q: quatFrom([0.05, 0.2, 1], [0, 1, -0.2]) },
    { p: toS2([-0.11, 1.4, 0.215]), q: quatFrom([0.02, 0.04, 1], [0, 1, 0]) },
  ];
  const posTable = KEYS.map((k, i) => [i, k.p[0], k.p[1], k.p[2]]);
  const weaponLocal = (s: number) => {
    const p = profile(posTable, s);
    const i = Math.min(2, Math.floor(s));
    const f = smooth(0, 1, s - i);
    const q = KEYS[i].q.clone().slerp(KEYS[i + 1].q, f);
    return { p: new THREE.Vector3(p[0], p[1], p[2]), q };
  };
  const toWorld = (lp: THREE.Vector3, lq: THREE.Quaternion) => {
    const m = bn.Spine2.matrixWorld;
    const wq = rig.wq("Spine2");
    return { p: lp.clone().applyMatrix4(m), q: wq.multiply(lq.clone()) };
  };

  type WPose = { p: THREE.Vector3; q: THREE.Quaternion };
  const toSpine2 = (w: WPose): WPose => ({
    p: w.p.clone().applyMatrix4(bn.Spine2.matrixWorld.clone().invert()),
    q: rig.wq("Spine2").invert().multiply(w.q),
  });
  /** Put both hands on the weapon given its world pose */
  const gripHands = (W: WPose, opts: { rBlend?: number; lBlend?: number; rPole: V3; lPole: V3; rCurl?: number; lCurl?: number; idleR?: WPose; idleL?: WPose; pistol?: boolean }) => {
    for (const S of SIDES) {
      const g = opts.pistol && S === "Left" ? grips.LeftPistol : grips[S];
      const bl = S === "Right" ? opts.rBlend ?? 1 : opts.lBlend ?? 1;
      const idle = S === "Right" ? opts.idleR : opts.idleL;
      let wp = W.p.clone().add(g.wrist.clone().applyQuaternion(W.q));
      let wq = W.q.clone().multiply(g.q);
      if (idle && bl < 1) {
        wp = idle.p.clone().lerp(wp, bl);
        wq = idle.q.clone().slerp(wq, bl);
      }
      if (bl > 0.0001 || !idle) solveArm(S, wp, wq, v(S === "Right" ? opts.rPole : opts.lPole));
    }
    setFingers("Right", opts.rCurl ?? 0.85, 0.8);
    setFingers("Left", opts.lCurl ?? 0.7, 0.35);
  };

  const POLE_R_READY: V3 = [-0.55, -0.8, -0.25];
  const POLE_L_READY: V3 = [0.35, -0.9, 0.0];

  const readyWeapon = (u: number, amp = 1): WPose => {
    const k = KEYS[3];
    const p = new THREE.Vector3(k.p[0], k.p[1], k.p[2]);
    p.y += 0.0018 * Math.sin(u * Math.PI * 2) * amp;
    p.z += 0.0025 * Math.sin(u * Math.PI * 2 + 0.6) * amp;
    return toWorld(p, k.q);
  };
  const backWeapon = (): WPose => toWorld(new THREE.Vector3(...KEYS[0].p), KEYS[0].q);

  // ----------------------------------------------------------------------------------------
  //  Baking
  // ----------------------------------------------------------------------------------------
  const boneNames = rig.list.map((b) => b.name).filter((n) => n !== "Root" && n !== "Weapon");
  interface FrameOut {
    weapon: WPose;
    contact?: { z: number; side: Side; grounded: boolean };
  }
  const clips: THREE.AnimationClip[] = [];
  const speeds: Record<string, number> = {};
  const loops: Record<string, boolean> = {};
  const durations: Record<string, number> = {};

  const bake = (name: string, duration: number, loop: boolean, fn: (t: number, u: number) => FrameOut) => {
    const N = Math.max(2, Math.round(duration * FPS));
    const times: number[] = [];
    const qv: Record<string, number[]> = {};
    for (const b of boneNames) qv[b] = [];
    const hipsPos: number[] = [];
    const wPos: number[] = [];
    const wQuat: number[] = [];
    const prevQ: Record<string, THREE.Quaternion> = {};
    const soles: Array<{ t: number; p: Array<[number, number]> }> = [];
    for (let f = 0; f <= N; f++) {
      const t = (f / N) * duration;
      const u = loop ? (f === N ? 0 : f / N) : f / N;
      const out = fn(t, u);
      // VCO: weapon keys are stored relative to its parent bone (Spine2)
      const wLocal = toSpine2(out.weapon);
      bn.Weapon.position.copy(wLocal.p);
      bn.Weapon.quaternion.copy(wLocal.q);
      rig.update();
      times.push(t);
      for (const b of boneNames) {
        const q = bn[b].quaternion.clone();
        const pq = prevQ[b];
        if (pq && pq.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        prevQ[b] = q;
        qv[b].push(q.x, q.y, q.z, q.w);
      }
      hipsPos.push(bn.Hips.position.x, bn.Hips.position.y, bn.Hips.position.z);
      wPos.push(wLocal.p.x, wLocal.p.y, wLocal.p.z);
      const wq = wLocal.q.clone();
      const pw = prevQ["__w"];
      if (pw && pw.dot(wq) < 0) wq.set(-wq.x, -wq.y, -wq.z, -wq.w);
      prevQ["__w"] = wq;
      wQuat.push(wq.x, wq.y, wq.z, wq.w);
      const sp: Array<[number, number]> = [];
      for (const S of SIDES) {
        const fm = bn[`${S}Foot`].matrixWorld;
        const tm = bn[`${S}ToeBase`].matrixWorld;
        for (const [pt, m] of [[sole.heel, fm], [sole.ball, tm], [sole.toe, tm]] as Array<[THREE.Vector3, THREE.Matrix4]>) {
          tmp.copy(pt).applyMatrix4(m);
          sp.push([tmp.y, tmp.z]);
        }
      }
      soles.push({ t, p: sp });
    }
    const tracks: THREE.KeyframeTrack[] = [];
    for (const b of boneNames) {
      const rq = rig.restLocalQuat[b];
      let moving = false;
      const arr = qv[b];
      for (let i = 0; i < arr.length; i += 4) {
        const d = Math.abs(arr[i] * rq.x + arr[i + 1] * rq.y + arr[i + 2] * rq.z + arr[i + 3] * rq.w);
        if (d < 0.999999) {
          moving = true;
          break;
        }
      }
      if (moving) tracks.push(new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, times, arr));
    }
    tracks.push(new THREE.VectorKeyframeTrack("Hips.position", times, hipsPos));
    tracks.push(new THREE.VectorKeyframeTrack("Weapon.position", times, wPos));
    tracks.push(new THREE.QuaternionKeyframeTrack("Weapon.quaternion", times, wQuat));
    clips.push(new THREE.AnimationClip(name, duration, tracks));
    loops[name] = loop;
    durations[name] = duration;
    // speed estimation (locomotion): every sole point that is planted on the ground is stationary
    // in the world, so its backwards slope (least squares over a contact run) equals the travel speed.
    if (/(^|_)(Walk|Run)/.test(name)) {
      let sum = 0;
      let wsum = 0;
      for (let k = 0; k < 6; k++) {
        let run: Array<[number, number]> = [];
        const flush = () => {
          if (run.length >= 4) {
            const n = run.length;
            const mt = run.reduce((acc, r) => acc + r[0], 0) / n;
            const mz = run.reduce((acc, r) => acc + r[1], 0) / n;
            let num = 0;
            let den = 0;
            for (const [t, z] of run) {
              num += (t - mt) * (z - mz);
              den += (t - mt) * (t - mt);
            }
            sum += (-num / den) * n;
            wsum += n;
          }
          run = [];
        };
        for (const f of soles) {
          if (f.p[k][0] < 0.012) run.push([f.t, f.p[k][1]]);
          else flush();
        }
        flush();
      }
      if (wsum > 0) speeds[name] = Math.max(0, sum / wsum);
    }
    rig.reset();
    rig.update();
  };

  // ----------------------------------------------------------------------------------------
  //  Locomotion poses
  // ----------------------------------------------------------------------------------------
  const wrap = (x: number) => x - Math.floor(x);

  const walkLeg = (u: number): LegP => {
    const l = leg0();
    l.hip = 6 + 28 * Math.cos(2 * Math.PI * u);
    l.knee = cyc([[0, 6], [0.08, 16], [0.18, 14], [0.35, 5], [0.5, 8], [0.62, 30], [0.72, 62], [0.82, 48], [0.92, 16], [1, 6]], u)[0];
    l.foot = cyc([[0, -14], [0.07, -4], [0.14, 0], [0.4, 0], [0.5, 12], [0.6, 32], [0.68, 26], [0.78, 6], [0.9, -8], [1, -14]], u)[0];
    const cw = smooth(0.4, 0.5, u) * (1 - smooth(0.6, 0.68, u));
    l.toe = clamp(l.foot, 0, 36) * cw;
    return l;
  };
  const runLeg = (u: number): LegP => {
    const l = leg0();
    l.hip = cyc([[0, 35], [0.15, 15], [0.3, -12], [0.4, -18], [0.55, 5], [0.7, 35], [0.85, 50], [0.95, 42], [1, 35]], u)[0];
    l.knee = cyc([[0, 18], [0.12, 42], [0.28, 14], [0.4, 45], [0.52, 85], [0.66, 108], [0.8, 78], [0.92, 35], [1, 18]], u)[0];
    l.foot = cyc([[0, -3], [0.08, 0], [0.22, 0], [0.3, 30], [0.38, 38], [0.5, 25], [0.7, 5], [0.9, -5], [1, -3]], u)[0];
    const cw = smooth(0.18, 0.26, u) * (1 - smooth(0.32, 0.4, u));
    l.toe = clamp(l.foot, 0, 40) * cw;
    return l;
  };

  const locomotion = (kind: "walk" | "run", turn: number, armed: boolean) => {
    const run = kind === "run";
    return (_t: number, u: number): FrameOut => {
      const P = pose0();
      const uL = u;
      const uR = wrap(u + 0.5);
      const leg = run ? runLeg : walkLeg;
      P.L = leg(uL);
      P.R = leg(uR);
      const c = Math.cos(2 * Math.PI * u);
      const s = Math.sin(2 * Math.PI * u);
      // pelvis / trunk
      P.pelvis = run ? [7 + 1.5 * Math.cos(4 * Math.PI * u), -7 * c, 4 * s] : [1.5 + 0.6 * Math.cos(4 * Math.PI * u), -5 * c, 3 * s];
      P.trunk = run ? [8 + 1.5 * Math.cos(4 * Math.PI * u + 0.5), 13 * c, -1.5 * s] : [1.5, 9 * c, -1.2 * s];
      P.x = (run ? 0.018 : 0.013) * s;
      // head stays level with a little anticipation
      P.head = [run ? -1 : 0, -0.25 * (P.pelvis[1] + P.trunk[1]), 0];
      // arms
      const A = run ? 38 : 22;
      const hipsLean = turn;
      const inner = (S: Side) => (turn > 0 ? S === "Left" : turn < 0 ? S === "Right" : false);
      for (const S of SIDES) {
        const a = arm0();
        const ph = S === "Left" ? Math.cos(2 * Math.PI * u + Math.PI) : Math.cos(2 * Math.PI * u);
        let amp = A;
        if (turn !== 0) amp *= inner(S) ? 0.7 : 1.18;
        a.fwd = amp * ph + (run ? 6 : 0);
        a.add = run ? 8 : 12;
        a.elbow = run ? 88 + 10 * ph : 12 + 8 * Math.max(0, ph);
        a.curl = run ? 0.55 : 0.2;
        a.thumb = run ? 0.4 : 0.2;
        if (S === "Left") P.aL = a;
        else P.aR = a;
      }
      // turning (positive = left): lean into the curve, lead with hips/shoulders/head
      if (turn !== 0) {
        const tt = turn;
        if (run) {
          P.pelvis[2] += -tt * 4;
          P.pelvis[1] += tt * 8;
          P.trunk[2] += -tt * 7;
          P.trunk[1] += tt * 11;
          P.head[1] += tt * 24;
          P.head[2] += -tt * 3;
          P.x += -tt * 0.01;
        } else {
          P.pelvis[2] += -tt * 1.8;
          P.pelvis[1] += tt * 5;
          P.trunk[2] += -tt * 3;
          P.trunk[1] += tt * 8;
          P.head[1] += tt * 20;
          P.head[2] += -tt * 2;
        }
        P.L.rot += tt * 4;
        P.R.rot += tt * 4;
        P.L.abd += -tt * 1.5;
        P.R.abd += tt * 1.5;
      }
      void hipsLean;
      applyBody(P, !armed);
      const cs = groundSolve(0);
      let lift = 0;
      if (run) {
        const w1 = (u - 0.32) / 0.18;
        const w2 = (u - 0.82) / 0.18;
        const fl = w1 >= 0 && w1 <= 1 ? w1 : w2 >= 0 && w2 <= 1 ? w2 : -1;
        if (fl >= 0) lift = 0.05 * Math.sin(Math.PI * fl);
      }
      if (lift > 0) {
        bn.Hips.position.y += lift;
        rig.update();
      }
      let weapon: WPose;
      if (armed) {
        weapon = readyWeapon(u, 0.6);
        gripHands(weapon, { rPole: POLE_R_READY, lPole: POLE_L_READY });
      } else weapon = backWeapon();
      return { weapon, contact: { z: cs.z, side: cs.side, grounded: lift === 0 } };
    };
  };

  const idle = (armed: boolean) => (_t: number, u: number): FrameOut => {
    const P = pose0();
    const s = Math.sin(2 * Math.PI * u);
    const s2 = Math.sin(4 * Math.PI * u + 0.7);
    P.x = 0.006 * s;
    P.pelvis = [0.4, 1.2 * Math.sin(2 * Math.PI * u + 1.0), 0.9 * s];
    P.trunk = [-0.5 * s2, -1.2 * Math.sin(2 * Math.PI * u + 1.0), -0.5 * s];
    P.head = [1.2 * Math.sin(4 * Math.PI * u + 0.3), 3.5 * Math.sin(2 * Math.PI * u + 0.4), 0.8 * s];
    P.shrug = 0.8 * Math.sin(2 * Math.PI * 2 * u);
    P.L.knee = 3 + 4 * Math.max(0, -s);
    P.R.knee = 3 + 4 * Math.max(0, s);
    P.L.hip = 1 + 2 * Math.max(0, -s);
    P.R.hip = 1 + 2 * Math.max(0, s);
    P.L.abd = 1.5;
    P.R.abd = 1.5;
    P.aL = { ...arm0(), fwd: 1.2 * s2, elbow: 13 + 1.5 * s2 };
    P.aR = { ...arm0(), fwd: -1.2 * s2, elbow: 13 - 1.5 * s2 };
    applyBody(P, !armed);
    const cs = groundSolve(0);
    let weapon: WPose;
    if (armed) {
      weapon = readyWeapon(u, 1);
      gripHands(weapon, { rPole: POLE_R_READY, lPole: POLE_L_READY });
    } else weapon = backWeapon();
    return { weapon, contact: { z: cs.z, side: cs.side, grounded: true } };
  };

  // ----------------------------------------------------------------------------------------
  //  Jump
  // ----------------------------------------------------------------------------------------
  // t, hip, knee, foot, pelvisPitch, trunkPitch, armFwd, armAdd, elbow, headPitch
  const JUMP: number[][] = [
    [0.0, 1, 3, 0, 0, 0, 0, 14, 12, 0],
    [0.16, 30, 55, 0, 10, 12, -18, 10, 15, -6],
    [0.34, 64, 102, 0, 22, 12, -42, 8, 18, -14],
    [0.44, 20, 30, 22, 8, 6, 40, 12, 30, -6],
    [0.5, 4, 8, 50, 2, 3, 105, 5, 25, -10],
    [0.6, 26, 52, 38, 6, 6, 118, 2, 22, -8],
    [0.78, 34, 62, 26, 8, 8, 92, 6, 28, -4],
    [0.98, 22, 34, 20, 6, 6, 62, 10, 28, 0],
    [1.1, 26, 30, 0, 8, 10, 50, 12, 28, -3],
    [1.22, 58, 96, 0, 20, 14, 22, 10, 20, -8],
    [1.4, 30, 52, 0, 10, 6, 5, 12, 14, -2],
    [1.6, 2, 4, 0, 0, 0, 0, 14, 12, 0],
  ];
  const JT0 = 0.5;
  const JT1 = 1.1;
  const jumpPose = (t: number): Pose => {
    const r = profile(JUMP, t);
    const P = pose0();
    const [hip, knee, foot, pp, tp, af, add, el, hp] = r;
    for (const L of [P.L, P.R]) {
      L.hip = hip;
      L.knee = knee;
      L.foot = foot;
      L.abd = 2;
      L.toe = clamp(foot, 0, 40) * smooth(0.38, 0.46, t) * (1 - smooth(0.5, 0.56, t));
    }
    P.pelvis = [pp, 0, 0];
    P.trunk = [tp, 0, 0];
    P.head = [hp + tp * 0.4, 0, 0];
    P.aL = { ...arm0(), fwd: af, add, elbow: el, curl: 0.3 };
    P.aR = { ...arm0(), fwd: af, add, elbow: el, curl: 0.3 };
    return P;
  };
  const jumpFrame = (armed: boolean) => {
    // reference pelvis heights for take-off and landing
    applyBody(jumpPose(JT0), true);
    const yTO = groundSolve(0).y;
    applyBody(jumpPose(JT1), true);
    const yL = groundSolve(0).y;
    return (t: number): FrameOut => {
      const P = jumpPose(t);
      applyBody(P, !armed);
      let grounded = true;
      if (t > JT0 && t < JT1) {
        const s = (t - JT0) / (JT1 - JT0);
        // VCO: jump clip is "in place" - the game physics lifts the whole player
        bn.Hips.position.y = lerp(yTO, yL, s);
        rig.update();
        grounded = false;
      } else groundSolve(0);
      let weapon: WPose;
      if (armed) {
        weapon = readyWeapon(0, 0);
        gripHands(weapon, { rPole: POLE_R_READY, lPole: POLE_L_READY });
      } else weapon = backWeapon();
      return { weapon, contact: { z: 0, side: "Left", grounded } };
    };
  };

  // ----------------------------------------------------------------------------------------
  //  Weapon draw / holster (from the back)
  // ----------------------------------------------------------------------------------------
  const DRAW_T = 1.45;
  const T_GRAB = 0.4;
  const ease = (x: number) => {
    const t = clamp(x, 0, 1);
    return t * t * t * (t * (t * 6 - 15) + 10);
  };
  const drawFrame = (tau: number): FrameOut => {
    const P = pose0();
    const reach = smooth(0.0, 0.36, tau) * (1 - smooth(0.5, 1.1, tau));
    P.pelvis = [2 * reach, 0, 0];
    P.trunk = [5 * reach, -13 * reach, 0.5 * reach];
    P.head = [0, -8 * reach, 0];
    P.L.knee = 3 + 8 * reach;
    P.R.knee = 3 + 8 * reach;
    P.L.hip = 1 + 6 * reach;
    P.R.hip = 1 + 6 * reach;
    P.L.abd = 2;
    P.R.abd = 2;
    P.aL = { ...arm0(), fwd: 2, elbow: 14 };
    P.aR = { ...arm0() };
    applyBody(P, true);
    const cs = groundSolve(0);
    // idle arm poses (FK) used as the start of the hand blends
    const idleOf = (S: Side): WPose => ({ p: rig.wp(`${S}Hand`), q: rig.wq(`${S}Hand`) });
    const idleR = idleOf("Right");
    const idleL = idleOf("Left");
    // weapon path
    const sp = 3 * ease((tau - T_GRAB) / 0.72);
    const wl = weaponLocal(sp);
    const W = toWorld(wl.p, wl.q);
    const rBlend = ease(tau / T_GRAB);
    const lBlend = ease((tau - 0.55) / 0.5);
    const poleRReach: V3 = [-0.45, 0.85, -0.3];
    const poleRIdle: V3 = [-0.3, -1, -0.2];
    const mixPole = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
    const rPole = tau < T_GRAB ? mixPole(poleRIdle, poleRReach, ease(tau / T_GRAB)) : mixPole(poleRReach, POLE_R_READY, smooth(0.5, 1.15, tau));
    const lPole = mixPole([0.3, -1, 0], POLE_L_READY, lBlend);
    gripHands(W, {
      rBlend,
      lBlend,
      rPole,
      lPole,
      idleR,
      idleL,
      rCurl: 0.2 + 0.65 * smooth(0.3, 0.42, tau),
      lCurl: 0.2 + 0.5 * lBlend,
    });
    // the weapon is only "in the hand" after the grab; before it stays on the back
    return { weapon: W, contact: { z: cs.z, side: cs.side, grounded: true } };
  };

  // ----------------------------------------------------------------------------------------
  //  Build all clips
  // ----------------------------------------------------------------------------------------
  const turnName = (t: number) => (t > 0 ? "_TurnLeft" : t < 0 ? "_TurnRight" : "");
  for (const armed of [false, true]) {
    const pre = armed ? "Weapon_" : "";
    bake(`${pre}Idle`, 4, true, idle(armed));
    for (const t of [0, 1, -1]) {
      bake(`${pre}Walk${turnName(t)}`, 0.95, true, locomotion("walk", t, armed));
      bake(`${pre}Run${turnName(t)}`, 0.68, true, locomotion("run", t, armed));
    }
    bake(`${pre}Jump`, 1.6, false, jumpFrame(armed));
  }
  bake("Weapon_Draw", DRAW_T, false, (t) => drawFrame(t));
  bake("Weapon_Holster", DRAW_T, false, (t) => drawFrame(DRAW_T - t));

  // ----------------------------------------------------------------------------------------
  //  VCO additions: pistol stance and punches (not present in the original archive)
  // ----------------------------------------------------------------------------------------
  // Where the pistol sits inside the right hand bone (constant: the hand is IK-locked to the grip).
  const pistolMount = {
    q: grips.Right.q.clone().invert(),
    p: grips.Right.wrist.clone().negate().applyQuaternion(grips.Right.q.clone().invert()),
  };
  const PISTOL_READY = { p: toS2([-0.03, 1.43, 0.43]), q: quatFrom([0.0, 0.0, 1], [0, 1, 0]) };
  const PISTOL_HIP = { p: toS2([-0.245, 0.95, -0.02]), q: quatFrom([0, -1, 0.12], [0, 0.12, 1]) };
  const PISTOL_MID = { p: toS2([-0.2, 1.2, 0.24]), q: quatFrom([0.05, -0.35, 0.94], [0, 0.94, 0.35]) };
  const POLE_R_PISTOL: V3 = [-0.7, -0.75, -0.1];
  const POLE_L_PISTOL: V3 = [0.7, -0.75, -0.1];
  const pistolAt = (k: { p: V3; q: THREE.Quaternion }, dy = 0) => toWorld(v(k.p).add(new THREE.Vector3(0, dy, 0)), k.q);
  const holdPistol = (dy = 0) =>
    gripHands(pistolAt(PISTOL_READY, dy), { rPole: POLE_R_PISTOL, lPole: POLE_L_PISTOL, rCurl: 0.95, lCurl: 0.85, pistol: true });
  /** Any unarmed clip + both hands on the pistol; the rifle stays on the back. */
  const withPistol = (base: (t: number, u: number) => FrameOut) => (t: number, u: number): FrameOut => {
    const out = base(t, u);
    holdPistol(0.002 * Math.sin(u * Math.PI * 2));
    return { ...out, weapon: backWeapon() };
  };
  const PDRAW_T = 0.75;
  const P_GRAB = 0.26;
  const pistolDraw = (tau: number): FrameOut => {
    const P = pose0();
    const reach = smooth(0, 0.2, tau) * (1 - smooth(0.3, 0.6, tau));
    P.trunk = [3 * reach, -6 * reach, 0];
    P.head = [2 * reach, 0, 0];
    applyBody(P, true);
    const cs = groundSolve(0);
    const idleOf = (S: Side): WPose => ({ p: rig.wp(`${S}Hand`), q: rig.wq(`${S}Hand`) });
    const idleR = idleOf("Right");
    const idleL = idleOf("Left");
    const s = clamp((tau - P_GRAB) / 0.42, 0, 1) * 2;
    const [A, B] = s < 1 ? [PISTOL_HIP, PISTOL_MID] : [PISTOL_MID, PISTOL_READY];
    const f = smooth(0, 1, s < 1 ? s : s - 1);
    const W = toWorld(v(A.p).lerp(v(B.p), f), A.q.clone().slerp(B.q, f));
    const lBlend = ease((tau - 0.34) / 0.34);
    gripHands(W, {
      rBlend: ease(tau / P_GRAB),
      lBlend,
      rPole: [lerp(-0.35, POLE_R_PISTOL[0], f), -0.5, lerp(-0.8, -0.1, clamp(s, 0, 1))],
      lPole: POLE_L_PISTOL,
      idleR,
      idleL,
      rCurl: 0.2 + 0.75 * smooth(0.18, 0.28, tau),
      lCurl: 0.2 + 0.65 * lBlend,
      pistol: true,
    });
    return { weapon: backWeapon(), contact: { z: cs.z, side: cs.side, grounded: true } };
  };

  const PUNCH_T = 0.42;
  const punch = (S: Side) => (tau: number): FrameOut => {
    const s = sgn(S);
    const O: Side = S === "Left" ? "Right" : "Left";
    const wind = smooth(0, 0.05, tau) * (1 - smooth(0.05, 0.12, tau));
    const ext = smooth(0.04, 0.15, tau) * (1 - smooth(0.2, 0.42, tau));
    const P = pose0();
    P.pelvis = [2, -s * 8 * ext, 0];
    P.trunk = [6 * ext, s * (10 * wind - 24 * ext), 0];
    P.head = [2, -s * 4 * ext, 0];
    P.L.knee = P.R.knee = 10;
    P.L.hip = P.R.hip = 8;
    P.L.abd = P.R.abd = 4;
    applyBody(P, true);
    const cs = groundSolve(0);
    const fist = (side: Side) => handQuatFor(side, new THREE.Vector3(0, 0.05, 1), new THREE.Vector3(-sgn(side) * 0.55, 0.83, 0));
    const g0 = new THREE.Vector3(s * 0.15, 1.36, 0.27);
    const g1 = new THREE.Vector3(s * 0.02, 1.45, 0.62);
    solveArm(S, g0.lerp(g1, ext), fist(S), new THREE.Vector3(s * 0.55, -0.8, -0.2));
    solveArm(O, new THREE.Vector3(-s * 0.14, 1.38, 0.25), fist(O), new THREE.Vector3(-s * 0.45, -0.85, -0.2));
    setFingers("Right", 1.12, 0.9);
    setFingers("Left", 1.12, 0.9);
    return { weapon: backWeapon(), contact: { z: cs.z, side: cs.side, grounded: true } };
  };
  bake("Pistol_Idle", 4, true, withPistol(idle(false)));
  for (const t of [0, 1, -1]) {
    bake(`Pistol_Walk${turnName(t)}`, 0.95, true, withPistol(locomotion("walk", t, false)));
    bake(`Pistol_Run${turnName(t)}`, 0.68, true, withPistol(locomotion("run", t, false)));
  }
  {
    const base = jumpFrame(false);
    bake("Pistol_Jump", 1.6, false, withPistol((t) => base(t)));
  }
  bake("Pistol_Draw", PDRAW_T, false, (t) => pistolDraw(t));
  bake("Pistol_Holster", PDRAW_T, false, (t) => pistolDraw(PDRAW_T - t));
  bake("Punch_Right", PUNCH_T, false, punch("Right"));
  bake("Punch_Left", PUNCH_T, false, punch("Left"));

  // idle clip names with the (shared) locomotion speeds for turn variants
  for (const n of ["Walk", "Run", "Weapon_Walk", "Weapon_Run"]) {
    for (const suf of ["_TurnLeft", "_TurnRight"]) speeds[n + suf] = speeds[n];
  }
  return { clips, speeds, loops, durations, pistolMount };
}
