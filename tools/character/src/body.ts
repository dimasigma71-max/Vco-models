import { V3, bump2, clamp, fbm3, gauss, profile, sgnpow, smooth, v3 } from "./math";
import { MeshBuilder, WeightFn, pathTube } from "./mesh";
import {
  ARM_DIR,
  FINGERS_L,
  FINGERS_R,
  FORE_DIR,
  FingerDef,
  HAND_A,
  HAND_N,
  Rig,
  mirrorX,
} from "./rig";

type W = Array<[number, number]>;

// -------------------------------------------------------------------------------------------
//  Skin weights
// -------------------------------------------------------------------------------------------
export function makeWeights(rig: Rig) {
  const ix = rig.idx;
  const tent = (joints: Array<[string, number]>, y: number): W => {
    if (y <= joints[0][1]) return [[ix[joints[0][0]], 1]];
    const last = joints[joints.length - 1];
    if (y >= last[1]) return [[ix[last[0]], 1]];
    for (let i = 0; i < joints.length - 1; i++) {
      const [n0, y0] = joints[i];
      const [n1, y1] = joints[i + 1];
      if (y >= y0 && y <= y1) {
        const t = (y - y0) / (y1 - y0);
        return [
          [ix[n0], 1 - t],
          [ix[n1], t],
        ];
      }
    }
    return [[ix[joints[0][0]], 1]];
  };
  const spineJoints: Array<[string, number]> = [
    ["Hips", 0.93],
    ["Spine", 1.06],
    ["Spine1", 1.2],
    ["Spine2", 1.34],
    ["Neck", 1.5],
    ["Head", 1.62],
  ];
  const scale = (w: W, k: number): W => w.map(([i, x]) => [i, x * k]);

  const torso: WeightFn = (p) => {
    const [x, y] = p;
    const ax = Math.abs(x);
    const side = x >= 0 ? "Left" : "Right";
    const wLeg = smooth(0.98, 0.86, y) * smooth(0.025, 0.1, ax) * 0.92;
    const wArm = smooth(0.12, 0.19, ax) * smooth(1.36, 1.43, y) * 0.55;
    const wSh = smooth(0.06, 0.15, ax) * smooth(1.38, 1.44, y) * 0.3;
    const rest = Math.max(0, 1 - wLeg - wArm - wSh);
    return [
      ...scale(tent(spineJoints, y), rest),
      [ix[`${side}UpLeg`], wLeg],
      [ix[`${side}Arm`], wArm],
      [ix[`${side}Shoulder`], wSh],
    ];
  };

  const neck: WeightFn = (p) =>
    tent(
      [
        ["Spine2", 1.4],
        ["Neck", 1.5],
        ["Head", 1.615],
      ],
      p[1]
    );

  const head: WeightFn = (p) => {
    const t = smooth(1.57, 1.625, p[1]);
    return [
      [ix["Head"], t],
      [ix["Neck"], 1 - t],
    ];
  };

  const leg = (side: "Left" | "Right"): WeightFn => (p) => {
    const y = p[1];
    const wHips = smooth(0.88, 0.99, y);
    const tk = smooth(0.565, 0.445, y);
    const ta = smooth(0.125, 0.065, y);
    const k = 1 - wHips;
    return [
      [ix["Hips"], wHips],
      [ix[`${side}UpLeg`], k * (1 - tk)],
      [ix[`${side}Leg`], k * tk * (1 - ta)],
      [ix[`${side}Foot`], k * tk * ta],
    ];
  };

  const foot = (side: "Left" | "Right"): WeightFn => (p) => {
    const toe = smooth(0.128, 0.162, p[2]);
    const wLeg = smooth(0.095, 0.125, p[1]) * smooth(0.06, 0.0, p[2]);
    return [
      [ix[`${side}ToeBase`], toe],
      [ix[`${side}Foot`], (1 - toe) * (1 - wLeg)],
      [ix[`${side}Leg`], (1 - toe) * wLeg],
    ];
  };

  const toes = (side: "Left" | "Right"): WeightFn => () => [[ix[`${side}ToeBase`], 1]];

  const SH: V3 = [0.185, 1.44, 0];
  const ELB: V3 = v3.add(SH, v3.mul(ARM_DIR, 0.31));
  const arm = (side: "Left" | "Right"): WeightFn => (p) => {
    const q: V3 = side === "Left" ? p : mirrorX(p);
    const fs = v3.dot(v3.sub(q, ELB), FORE_DIR);
    const S = fs > 0 ? 0.31 + fs : v3.dot(v3.sub(q, SH), ARM_DIR);
    const wArm = smooth(-0.05, 0.03, S);
    const te = smooth(0.265, 0.355, S);
    const tw = smooth(0.55, 0.61, S);
    return [
      [ix["Spine2"], (1 - wArm) * 0.4],
      [ix[`${side}Shoulder`], (1 - wArm) * 0.6],
      [ix[`${side}Arm`], wArm * (1 - te)],
      [ix[`${side}ForeArm`], wArm * te * (1 - tw)],
      [ix[`${side}Hand`], wArm * te * tw],
    ];
  };

  const palm = (side: "Left" | "Right", wrist: V3): WeightFn => (p) => {
    const s = v3.dot(v3.sub(p, wrist), HAND_A);
    const t = smooth(-0.012, 0.022, s);
    return [
      [ix[`${side}Hand`], t],
      [ix[`${side}ForeArm`], 1 - t],
    ];
  };

  const finger = (side: "Left" | "Right", f: FingerDef): WeightFn => {
    const J = f.joints;
    const segLen = [v3.len(v3.sub(J[1], J[0])), v3.len(v3.sub(J[2], J[1])), v3.len(v3.sub(J[3], J[2]))];
    const L0 = segLen[0];
    const L1 = segLen[0] + segLen[1];
    const thumb = f.key === "Thumb";
    return (p) => {
      let best = 1e9;
      let S = 0;
      let acc = 0;
      for (let i = 0; i < 3; i++) {
        const a = J[i];
        const d = v3.sub(J[i + 1], a);
        const l2 = v3.dot(d, d);
        const t = clamp(v3.dot(v3.sub(p, a), d) / l2, 0, 1);
        const c = v3.add(a, v3.mul(d, t));
        const dist = v3.len(v3.sub(p, c));
        if (dist < best) {
          best = dist;
          S = acc + t * segLen[i];
        }
        acc += segLen[i];
      }
      const bw = 0.007;
      const tp = thumb ? smooth(-0.012, 0.02, S) : smooth(-0.004, 0.014, S);
      const t0 = smooth(L0 - bw, L0 + bw, S);
      const t1 = smooth(L1 - bw, L1 + bw, S);
      const nm = (n: number) => ix[`${side}Hand${f.key}${n}`];
      return [
        [ix[`${side}Hand`], 1 - tp],
        [nm(1), tp * (1 - t0)],
        [nm(2), tp * t0 * (1 - t1)],
        [nm(3), tp * t0 * t1],
      ];
    };
  };

  return { torso, neck, head, leg, foot, toes, arm, palm, finger, ix };
}
export type Weights = ReturnType<typeof makeWeights>;

// -------------------------------------------------------------------------------------------
//  Skin colour (relative multipliers, material colour supplies the skin tone)
// -------------------------------------------------------------------------------------------
export function skinTone(p: V3): V3 {
  const [x, y, z] = p;
  const n = fbm3(x * 34, y * 34, z * 34) - 0.5;
  const n2 = fbm3(x * 6 + 11, y * 6, z * 6 + 5) - 0.5;
  let r = 0.965 + n * 0.03 + n2 * 0.03;
  let g = 0.965 + n * 0.045 + n2 * 0.045;
  let b = 0.965 + n * 0.05 + n2 * 0.05;
  const ax = Math.abs(x);
  const mul = (f: number, kr: number, kg: number, kb: number) => {
    r *= 1 + (kr - 1) * f;
    g *= 1 + (kg - 1) * f;
    b *= 1 + (kb - 1) * f;
  };
  // nipples + navel
  if (z > 0.03) {
    const dn = Math.hypot(ax - 0.093, y - 1.327);
    mul(1 - smooth(0.0055, 0.0125, dn), 0.74, 0.58, 0.56);
    const dv = Math.hypot(x, y - 1.077);
    mul(1 - smooth(0.004, 0.011, dv), 0.88, 0.78, 0.76);
  }
  // knees, elbows, knuckles slightly redder
  mul(1 - smooth(0.02, 0.05, Math.hypot(ax - 0.088, y - 0.51, z - 0.06)), 0.985, 0.93, 0.93);
  // soles / feet bottoms lighter
  if (y < 0.012) mul(1, 1.0, 0.96, 0.93);
  return [clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1)];
}

// -------------------------------------------------------------------------------------------
//  Torso
// -------------------------------------------------------------------------------------------
// [y, halfWidth, halfDepth, zCentre, superellipse exponent]
const TORSO: number[][] = [
  [0.8, 0.128, 0.09, -0.004, 2.4],
  [0.84, 0.15, 0.1, -0.006, 2.4],
  [0.9, 0.168, 0.112, -0.012, 2.4],
  [0.95, 0.172, 0.115, -0.014, 2.4],
  [1.0, 0.164, 0.108, -0.01, 2.3],
  [1.06, 0.152, 0.098, -0.006, 2.2],
  [1.12, 0.148, 0.095, -0.003, 2.2],
  [1.2, 0.153, 0.098, -0.002, 2.3],
  [1.27, 0.163, 0.104, -0.002, 2.4],
  [1.33, 0.174, 0.11, 0.0, 2.5],
  [1.39, 0.183, 0.108, -0.002, 2.7],
  [1.44, 0.192, 0.098, -0.008, 3.0],
  [1.47, 0.166, 0.078, -0.014, 3.0],
  [1.5, 0.11, 0.058, -0.016, 2.6],
  [1.52, 0.074, 0.05, -0.016, 2.3],
  [1.54, 0.04, 0.04, -0.016, 2.1],
];
export const TORSO_Y0 = 0.8;
export const TORSO_Y1 = 1.54;

const angleMap = (u: number, k: number) => 2 * Math.PI * u - k * Math.sin(2 * Math.PI * u);

function torsoDetail(x: number, y: number, cf: number, under = false): number {
  const ax = Math.abs(x);
  const wf = smooth(0.05, 0.5, cf);
  const wb = smooth(0.05, 0.5, -cf);
  let d = 0;
  if (wf > 0) {
    let f = 0;
    f += 0.017 * bump2(ax - 0.088, y - 1.335, 0.062, 0.05);
    f -= 0.0035 * gauss(y - 1.283, 0.009) * smooth(0.03, 0.07, ax) * smooth(0.17, 0.12, ax);
    f -= 0.004 * gauss(ax, 0.009) * gauss(y - 1.35, 0.06);
    const yc = 1.472 - 0.1 * (ax - 0.03);
    const cm = smooth(0.02, 0.05, ax) * smooth(0.18, 0.13, ax);
    f += 0.0055 * gauss(y - yc, 0.009) * cm;
    f -= 0.004 * gauss(y - (yc - 0.022), 0.012) * cm;
    // abdominals
    const absMask = smooth(1.03, 1.08, y) * smooth(1.33, 1.27, y);
    f += 0.005 * smooth(0.078, 0.05, ax) * absMask;
    for (const yk of [1.1, 1.162, 1.224]) f -= 0.0028 * gauss(y - yk, 0.0055) * smooth(0.072, 0.055, ax) * smooth(0.003, 0.012, ax);
    f -= 0.0034 * gauss(ax, 0.0055) * absMask;
    f -= 0.003 * gauss(ax - 0.074, 0.008) * smooth(1.03, 1.08, y) * smooth(1.28, 1.2, y);
    f -= 0.0075 * Math.exp(-(x * x + (y - 1.077) ** 2) / (0.0065 * 0.0065));
    // iliac "V" lines
    const lx0 = 0.105, ly0 = 1.04, lx1 = 0.035, ly1 = 0.92;
    const dx = lx1 - lx0, dy = ly1 - ly0;
    const tt = clamp(((ax - lx0) * dx + (y - ly0) * dy) / (dx * dx + dy * dy), 0, 1);
    const dl = Math.hypot(ax - (lx0 + dx * tt), y - (ly0 + dy * tt));
    f -= 0.0028 * gauss(dl, 0.007);
    f += 0.012 * bump2(x, y - 0.865, 0.04, 0.05);
    d += wf * (under ? Math.max(0, f) : f);
  }
  if (wb > 0) {
    let f = 0;
    f -= 0.0045 * gauss(x, 0.009) * smooth(0.98, 1.05, y) * smooth(1.45, 1.4, y);
    f += 0.007 * bump2(ax - 0.095, y - 1.385, 0.055, 0.05);
    f += 0.006 * bump2(ax - 0.04, y - 1.46, 0.06, 0.04);
    f += 0.018 * bump2(ax - 0.085, y - 0.9, 0.065, 0.06);
    f -= 0.012 * gauss(x, 0.008) * smooth(0.8, 0.86, y) * smooth(0.96, 0.92, y);
    d += wb * (under ? Math.max(0, f) : f);
  }
  return d;
}

export function torsoPoint(y: number, theta: number, extra = 0, detail = 1, under = false): V3 {
  const [a, b, zc, p] = profile(TORSO, y);
  const s = Math.sin(theta);
  const c = Math.cos(theta);
  const x0 = (a + extra) * sgnpow(s, 2 / p);
  const zr = (b + extra) * sgnpow(c, 2 / p);
  const d = detail * torsoDetail(x0, y, c, under);
  const nx = x0 / (a * a);
  const nz = zr / (b * b);
  const nl = Math.hypot(nx, nz) || 1;
  return [x0 + (nx / nl) * d, y, zc + zr + (nz / nl) * d];
}

export function addTorso(b: MeshBuilder, W: Weights) {
  const N = 84;
  const ys: number[] = [];
  for (let i = 0; i < N; i++) ys.push(TORSO_Y0 + ((TORSO_Y1 - TORSO_Y0) * i) / (N - 1));
  b.grid(
    84,
    N + 1,
    (u, _v, i) => {
      const k = Math.min(N - 1, Math.max(0, i - 1));
      const y = ys[k];
      if (i === 0 || i === N + 1) {
        const [, , zc] = profile(TORSO, y);
        return [0, y, zc];
      }
      return torsoPoint(y, angleMap(u, 0.32));
    },
    { closed: true, weights: W.torso, color: skinTone }
  );
}

// -------------------------------------------------------------------------------------------
//  Neck
// -------------------------------------------------------------------------------------------
const NECK: number[][] = [
  [1.4, 0.105, 0.094, -0.017],
  [1.45, 0.082, 0.082, -0.017],
  [1.5, 0.064, 0.066, -0.016],
  [1.55, 0.056, 0.058, -0.014],
  [1.6, 0.054, 0.056, -0.009],
  [1.64, 0.054, 0.057, -0.005],
  [1.67, 0.052, 0.055, -0.003],
];
export function addNeck(b: MeshBuilder, W: Weights) {
  const N = 22;
  b.grid(
    32,
    N + 1,
    (u, _v, i) => {
      const k = Math.min(N - 1, Math.max(0, i - 1));
      const y = 1.4 + ((1.67 - 1.4) * k) / (N - 1);
      const [a, d, zc] = profile(NECK, y);
      if (i === 0 || i === N + 1) return [0, y, zc];
      const th = u * Math.PI * 2;
      let r = 1;
      const front = Math.cos(th);
      // adam's apple + sterno-cleidomastoid ridges
      let z = d * sgnpow(Math.cos(th), 2 / 2.2);
      const x = a * sgnpow(Math.sin(th), 2 / 2.2);
      z += 0.006 * gauss(y - 1.555, 0.014) * gauss(x, 0.012) * smooth(0.4, 0.9, front);
      z += 0.003 * gauss(Math.abs(x) - 0.03, 0.01) * gauss(y - 1.53, 0.03) * smooth(0.2, 0.8, front);
      r = 1;
      return [x * r, y, zc + z];
    },
    { closed: true, weights: W.neck, color: skinTone }
  );
}

// -------------------------------------------------------------------------------------------
//  Legs
// -------------------------------------------------------------------------------------------
// [y, rx, rz, z-offset]
const LEG: number[][] = [
  [0.085, 0.031, 0.034, 0.0],
  [0.12, 0.034, 0.038, -0.002],
  [0.18, 0.039, 0.045, -0.006],
  [0.25, 0.048, 0.056, -0.011],
  [0.32, 0.056, 0.064, -0.014],
  [0.38, 0.056, 0.063, -0.012],
  [0.44, 0.05, 0.056, -0.004],
  [0.5, 0.051, 0.058, 0.002],
  [0.56, 0.059, 0.064, 0.0],
  [0.64, 0.07, 0.074, -0.001],
  [0.72, 0.077, 0.082, -0.002],
  [0.8, 0.082, 0.09, -0.003],
  [0.88, 0.085, 0.094, -0.005],
  [0.96, 0.077, 0.092, -0.006],
];
export const LEG_Y0 = 0.085;
export const LEG_Y1 = 0.96;
const legCenter = (y: number): [number, number] => {
  // x and z of the leg centre line (hip -> knee -> ankle)
  const x = profile(
    [
      [0.085, 0.082],
      [0.505, 0.088],
      [0.925, 0.09],
      [1.2, 0.09],
    ],
    y
  )[0];
  const z = profile(
    [
      [0.085, -0.002],
      [0.505, 0.012],
      [0.925, 0.0],
      [1.2, 0.0],
    ],
    y
  )[0];
  return [x, z];
};

export function legPoint(side: number, y: number, theta: number, extra = 0, detail = 1): V3 {
  const [rx, rz, zo] = profile(LEG, y);
  const [cx, cz] = legCenter(y);
  const s = Math.sin(theta);
  const c = Math.cos(theta);
  const px = (rx + extra) * sgnpow(s, 2 / 2.1);
  let pz = (rz + extra) * sgnpow(c, 2 / 2.1);
  let dx = 0;
  if (detail > 0) {
    // patella, quadriceps, calf muscle bellies, malleoli
    pz += detail * 0.0065 * bump2(px, y - 0.515, 0.028, 0.03) * smooth(0.2, 0.9, c);
    pz += detail * 0.005 * bump2(px + side * 0.01, y - 0.66, 0.035, 0.09) * smooth(0.2, 0.9, c);
    pz -= detail * 0.006 * bump2(px - side * 0.012, y - 0.34, 0.03, 0.07) * smooth(0.2, 0.9, -c);
    pz -= detail * 0.012 * bump2(px, y - 0.93, 0.07, 0.04) * smooth(0.2, 0.9, -c);
    dx += detail * 0.006 * gauss(y - 0.098, 0.012) * Math.abs(s) * Math.abs(s) * Math.sign(s);
  }
  return [side * cx + px + dx, y, cz + zo + pz];
}

export function addLeg(b: MeshBuilder, side: 1 | -1, W: Weights) {
  const N = 52;
  const ys: number[] = [];
  for (let i = 0; i < N; i++) ys.push(LEG_Y0 + ((LEG_Y1 - LEG_Y0) * i) / (N - 1));
  b.grid(
    34,
    N + 1,
    (u, _v, i) => {
      const k = Math.min(N - 1, Math.max(0, i - 1));
      const y = ys[k];
      if (i === 0 || i === N + 1) {
        const [cx, cz] = legCenter(y);
        return [side * cx, y, cz];
      }
      return legPoint(side, y, u * Math.PI * 2);
    },
    { closed: true, weights: W.leg(side === 1 ? "Left" : "Right"), color: skinTone }
  );
}

// -------------------------------------------------------------------------------------------
//  Feet + toes
// -------------------------------------------------------------------------------------------
// [z, halfWidth, top, bottom]
const FOOT: number[][] = [
  [-0.074, 0.016, 0.05, 0.012],
  [-0.066, 0.025, 0.066, 0.004],
  [-0.05, 0.033, 0.083, 0.0],
  [-0.025, 0.037, 0.099, 0.0],
  [0.0, 0.038, 0.102, 0.0],
  [0.03, 0.039, 0.088, 0.0],
  [0.07, 0.043, 0.067, 0.0],
  [0.11, 0.0485, 0.05, 0.0],
  [0.145, 0.0505, 0.04, 0.0],
  [0.17, 0.049, 0.032, 0.0],
  [0.186, 0.042, 0.026, 0.003],
];
const FOOT_X = 0.083;
export function addFoot(b: MeshBuilder, side: 1 | -1, W: Weights) {
  const z0 = -0.074;
  const z1 = 0.186;
  const N = 30;
  const wf = W.foot(side === 1 ? "Left" : "Right");
  b.grid(
    22,
    N + 1,
    (u, _v, i) => {
      const k = Math.min(N - 1, Math.max(0, i - 1));
      const z = z0 + ((z1 - z0) * k) / (N - 1);
      const [hw, top, bot] = profile(FOOT, z);
      const yc = (top + bot) / 2;
      const hh = (top - bot) / 2;
      if (i === 0 || i === N + 1) return [side * FOOT_X, yc, z];
      const th = u * Math.PI * 2;
      const sx = sgnpow(Math.sin(th), 2 / 2.6);
      const sy = sgnpow(Math.cos(th), 2 / 2.6);
      let y = yc + hh * sy;
      const x = side * FOOT_X + hw * sx;
      // medial arch
      const medial = smooth(-0.1, 0.9, -sx * 1);
      if (sy < 0) y += 0.014 * gauss(z - 0.035, 0.05) * medial * Math.abs(sy);
      return [x, y, z];
    },
    { closed: true, weights: wf, color: skinTone }
  );
  // toes
  const toeSpecs: Array<[number, number, number, number]> = [
    // x offset from foot centre (medial negative), length, radius, curl
    [-0.027, 0.05, 0.0125, 0.003],
    [-0.01, 0.036, 0.0092, 0.004],
    [0.005, 0.033, 0.0087, 0.005],
    [0.019, 0.03, 0.0082, 0.006],
    [0.032, 0.025, 0.0074, 0.007],
  ];
  const wt = W.toes(side === 1 ? "Left" : "Right");
  toeSpecs.forEach(([xo, len, r, curl], k) => {
    const x = side * (FOOT_X + xo * 1);
    const x2 = x + side * 0.0025 * k;
    const y = 0.017 + (k === 0 ? 0.004 : 0) - k * 0.0006;
    const pts: V3[] = [
      [x, y + 0.002, 0.156],
      [x + (x2 - x) * 0.4, y + 0.001, 0.156 + len * 0.45],
      [x2, y + curl * 0.2, 0.156 + len * 0.82],
      [x2, y - curl * 0.1, 0.158 + len],
    ];
    pathTube(b, pts, [r * 1.05, r, r * 0.95, r * 0.8], {
      m: 8,
      samples: 6,
      flat: 0.85,
      hint: [0, 1, 0],
      capEnd: true,
      weights: wt,
      color: (p) => {
        const c = skinTone(p);
        // toe nails: slightly lighter patch on top near the tip
        const f = smooth(0.154 + len * 0.45, 0.156 + len * 0.8, p[2]) * smooth(y + r * 0.35, y + r * 0.75, p[1]);
        return [c[0], c[1] * (1 - 0.0 * f) + 0.012 * f, c[2] * (1 + 0.03 * f)];
      },
    });
  });
}

// -------------------------------------------------------------------------------------------
//  Arms, hands
// -------------------------------------------------------------------------------------------
// [s along the arm from shoulder joint, r along palm normal, r along z]
const ARM: number[][] = [
  [-0.045, 0.0, 0.0],
  [-0.037, 0.03, 0.032],
  [-0.022, 0.047, 0.05],
  [-0.004, 0.056, 0.059],
  [0.03, 0.06, 0.062],
  [0.07, 0.057, 0.059],
  [0.11, 0.053, 0.055],
  [0.17, 0.048, 0.052],
  [0.24, 0.043, 0.047],
  [0.3, 0.039, 0.042],
  [0.34, 0.04, 0.044],
  [0.4, 0.043, 0.047],
  [0.47, 0.036, 0.041],
  [0.54, 0.028, 0.033],
  [0.58, 0.022, 0.029],
  [0.602, 0.021, 0.028],
];
const SH_L: V3 = [0.185, 1.44, 0];
const EL_L: V3 = v3.add(SH_L, v3.mul(ARM_DIR, 0.31));
const WR_L: V3 = v3.add(EL_L, v3.mul(FORE_DIR, 0.27));

function armFrame(s: number) {
  const tb = smooth(0.27, 0.35, s);
  const T = v3.norm(v3.lerp(ARM_DIR, FORE_DIR, tb));
  const C: V3 = s <= 0.31 ? v3.add(SH_L, v3.mul(ARM_DIR, s)) : v3.add(EL_L, v3.mul(FORE_DIR, s - 0.31));
  const u = v3.norm([T[1], -T[0], 0]);
  const w = v3.cross(u, T);
  return { C, T, u, w };
}

export function addArm(b: MeshBuilder, side: 1 | -1, W: Weights) {
  const S0 = -0.045;
  const S1 = 0.602;
  const N = 46;
  const m = (p: V3): V3 => (side === 1 ? p : mirrorX(p));
  b.grid(
    32,
    N + 1,
    (u, _v, i) => {
      const k = Math.min(N - 1, Math.max(0, i - 1));
      const s = S0 + ((S1 - S0) * k) / (N - 1);
      const f = armFrame(s);
      if (i === 0) return m(f.C);
      if (i === N + 1) return m(f.C);
      let [ru, rz] = profile(ARM, s);
      const th = u * Math.PI * 2;
      const cu = Math.cos(th);
      const sw = Math.sin(th);
      // muscle detail: biceps/brachialis (front), triceps (back), elbow, forearm bulk
      let dw = 0;
      dw += 0.0045 * gauss(s - 0.17, 0.06) * smooth(0.1, 0.9, sw);
      dw -= 0.003 * gauss(s - 0.15, 0.06) * smooth(0.1, 0.9, -sw);
      dw -= 0.004 * gauss(s - 0.31, 0.025) * smooth(0.1, 0.9, -sw);
      ru += 0.003 * gauss(s - 0.4, 0.06) * smooth(0.0, 1, cu);
      const rpu = (ru + 0) * sgnpow(cu, 2 / 2.1);
      const rpw = (rz + dw) * sgnpow(sw, 2 / 2.1);
      const p: V3 = [
        f.C[0] + f.u[0] * rpu + f.w[0] * rpw,
        f.C[1] + f.u[1] * rpu + f.w[1] * rpw,
        f.C[2] + f.u[2] * rpu + f.w[2] * rpw,
      ];
      return m(p);
    },
    { closed: true, weights: W.arm(side === 1 ? "Left" : "Right"), color: skinTone }
  );
}

const PALM: number[][] = [
  [-0.012, 0.0195, 0.0285],
  [0.0, 0.0188, 0.0298],
  [0.025, 0.0178, 0.0375],
  [0.05, 0.0165, 0.0425],
  [0.075, 0.015, 0.0442],
  [0.092, 0.0128, 0.0432],
  [0.1, 0.009, 0.036],
];

export function addHand(b: MeshBuilder, side: 1 | -1, W: Weights) {
  const m = (p: V3): V3 => (side === 1 ? p : mirrorX(p));
  const sideName = side === 1 ? "Left" : "Right";
  const a = HAND_A;
  const n = HAND_N;
  const w = v3.norm(v3.cross(n, a));
  const N = 15;
  const s0 = -0.012;
  const s1 = 0.1;
  b.grid(
    20,
    N + 1,
    (u, _v, i) => {
      const k = Math.min(N - 1, Math.max(0, i - 1));
      const s = s0 + ((s1 - s0) * k) / (N - 1);
      const [rn, rt] = profile(PALM, s);
      const shift = 0.004 * smooth(0.06, 0.0, s);
      const base = v3.add(WR_L, v3.mul(a, s));
      const C = v3.add(base, v3.mul(w, shift));
      if (i === 0 || i === N + 1) return m(C);
      const th = u * Math.PI * 2;
      const pn = rn * sgnpow(Math.cos(th), 2 / 2.4);
      const pw = rt * sgnpow(Math.sin(th), 2 / 2.4);
      // thenar pad
      const thenar = 0.006 * bump2(s - 0.025, pw - 0.02, 0.025, 0.02) * smooth(0.2, 0.9, Math.cos(th));
      const p: V3 = [
        C[0] + n[0] * (pn + thenar) + w[0] * pw,
        C[1] + n[1] * (pn + thenar) + w[1] * pw,
        C[2] + n[2] * (pn + thenar) + w[2] * pw,
      ];
      return m(p);
    },
    { closed: true, weights: W.palm(sideName, m(WR_L)), color: skinTone }
  );
  const fingers = side === 1 ? FINGERS_L : FINGERS_R;
  for (const f of fingers) {
    const J = f.joints;
    const dir0 = v3.norm(v3.sub(J[1], J[0]));
    const start = v3.sub(J[0], v3.mul(dir0, f.key === "Thumb" ? 0.022 : 0.008));
    const pts: V3[] = [start, J[0], J[1], J[2], J[3]];
    const nn = side === 1 ? n : mirrorX(n);
    pathTube(b, pts, [f.radii[0] * 1.05, f.radii[0], f.radii[1], f.radii[2], f.radii[3]], {
      m: 7,
      samples: 9,
      flat: 0.88,
      hint: nn,
      capEnd: true,
      weights: W.finger(sideName, f),
      color: skinTone,
    });
  }
}

export function addBody(b: MeshBuilder, W: Weights) {
  addTorso(b, W);
  addNeck(b, W);
  for (const s of [1, -1] as const) {
    addLeg(b, s, W);
    addFoot(b, s, W);
    addArm(b, s, W);
    addHand(b, s, W);
  }
}

