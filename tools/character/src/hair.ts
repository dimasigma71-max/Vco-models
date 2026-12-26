import { DEG, V3, clamp, lerp, mulberry32, profile, smooth, v3 } from "./math";
import { MeshBuilder, pathTube } from "./mesh";
import { HEAD_Y1, headBase, headOutwardNormal } from "./head";

/**
 * Medium-length men's hair: textured top (~10 cm) swept back, sides ~4-5 cm covering
 * the top of the ears, nape covered. Everything is skinned 100 % to the Head bone.
 */

// hairline height (y) as function of |theta| in degrees
const HAIRLINE: number[][] = [
  [0, 1.744],
  [18, 1.745],
  [34, 1.74],
  [46, 1.733],
  [55, 1.716],
  [62, 1.69],
  [70, 1.664],
  [78, 1.662],
  [84, 1.688],
  [92, 1.714],
  [102, 1.716],
  [112, 1.692],
  [125, 1.646],
  [140, 1.612],
  [160, 1.594],
  [180, 1.59],
];

export const hairlineY = (theta: number) => {
  const a = Math.abs((((theta * 180) / Math.PI + 540) % 360) - 180);
  return profile(HAIRLINE, a)[0];
};

function thickness(theta: number, w: number, y: number): number {
  const a = Math.abs(theta);
  const top = Math.pow(Math.sin(w * Math.PI * 0.5), 0.85);
  let t = lerp(0.004, 0.024, top);
  t += 0.006 * smooth(80 * DEG, 0, a) * Math.sin(Math.PI * Math.min(1, w * 1.2));
  t += 0.005 * smooth(100 * DEG, 160 * DEG, a);
  t -= 0.003 * smooth(1.72, 1.66, y) * smooth(50 * DEG, 100 * DEG, a);
  return Math.max(0.003, t);
}

export function buildHair(ix: Record<string, number>) {
  const head = ix["Head"];
  const shell = new MeshBuilder();
  const locks = new MeshBuilder();
  const weights = () => [[head, 1]] as Array<[number, number]>;

  // ---- scalp shell -------------------------------------------------------
  const NU = 100;
  const NV = 22;
  const thetaOf = (u: number) => u * Math.PI * 2 - Math.PI; // -pi..pi, 0 = front
  shell.grid(
    NU,
    NV,
    (u, v) => {
      const th = thetaOf(u);
      const y0 = hairlineY(th);
      const w = v;
      const y = y0 + (HEAD_Y1 - 0.0006 - y0) * Math.sin(w * Math.PI * 0.5);
      const p = headBase(y, th);
      const n = headOutwardNormal(y, th);
      const t = v === 1 ? 0.024 : thickness(th, w, y);
      const lift = 0.008 * smooth(70 * DEG, 0, Math.abs(th)) * Math.sin(Math.PI * Math.min(1, w * 0.9)) * (1 - w * 0.4);
      return [p[0] + n[0] * t, p[1] + n[1] * t + lift, p[2] + n[2] * t];
    },
    {
      weights,
      uv: (_p, u, v) => [u * 4, v],
      color: (_p, _u, v) => {
        const k = 0.78 + 0.22 * v;
        return [k, k, k];
      },
    }
  );

  // ---- locks (clumps of strands that hug the skull) ------------------------
  const rng = mulberry32(20240607);
  const HC: V3 = [0, 1.69, -0.011];
  const HR: V3 = [0.0785, 0.115, 0.1];
  const normR = (q: V3) => Math.hypot((q[0] - HC[0]) / HR[0], (q[1] - HC[1]) / HR[1], (q[2] - HC[2]) / HR[2]);
  const hug = (q: V3, offset: number): V3 => {
    const s = normR(q) || 1e-6;
    const target = 1 + offset / 0.1;
    const k = target / s;
    return [HC[0] + (q[0] - HC[0]) * k, HC[1] + (q[1] - HC[1]) * k, HC[2] + (q[2] - HC[2]) * k];
  };
  const collide = (p: V3, offset: number): V3 => {
    let q = hug(p, offset);
    // ears
    for (const s of [1, -1]) {
      const c: V3 = [s * 0.082, 1.668, -0.011];
      const d = v3.sub(q, c);
      const l = v3.len(d);
      const R = 0.031;
      if (l < R && q[1] < 1.71 && Math.abs(q[0]) > 0.05) q = v3.add(c, v3.mul(v3.norm(d), R));
    }
    // neck
    if (q[1] < 1.6) {
      const dx = q[0];
      const dz = q[2] + 0.009;
      const l = Math.hypot(dx, dz);
      const R = 0.066;
      if (l < R) q = [(dx / (l || 1)) * R, q[1], (dz / (l || 1)) * R - 0.009];
    }
    return q;
  };

  const COUNT = 215;
  for (let k = 0; k < COUNT; k++) {
    const th = (rng() * 2 - 1) * Math.PI;
    const w = Math.pow(rng(), 0.7);
    const y0 = hairlineY(th);
    const y = y0 + (HEAD_Y1 - 0.004 - y0) * Math.sin(w * Math.PI * 0.5);
    const root0 = headBase(y, th);
    const n = headOutwardNormal(y, th);
    const t = thickness(th, w, y);
    const root = v3.add(root0, v3.mul(n, t * 0.85));
    const tw = smooth(1.7, 1.765, y);
    const sx = Math.sin(th);
    const front = smooth(70 * DEG, 0, Math.abs(th));
    const backness = smooth(90 * DEG, 150 * DEG, Math.abs(th));
    // flow: top sweeps back (slightly to the sides), sides/nape fall down
    const flowTop = v3.norm([sx * 0.45, 0.12 * front, -0.9]);
    const flowSide = v3.norm([sx * 0.2, -1, -0.15 - 0.3 * backness]);
    const flow = v3.norm(v3.lerp(flowSide, flowTop, tw));
    let L = lerp(0.05, 0.118, tw) * (0.88 + rng() * 0.3);
    if (y < 1.7) L = lerp(0.07, 0.062, smooth(1.62, 1.7, y)) * (0.9 + rng() * 0.3);
    const K = 7;
    let d = v3.norm(v3.add(v3.mul(n, 0.1 + 0.25 * front * tw), v3.mul(flow, 1)));
    const pts: V3[] = [root];
    const step = L / K;
    let cur = root;
    const off0 = lerp(0.011, 0.024, tw) * (0.85 + rng() * 0.3) + 0.01 * front * tw;
    for (let s = 1; s <= K; s++) {
      const f = s / K;
      const grav = lerp(0.3, 0.12, tw) * f;
      d = v3.norm(v3.add(d, [(rng() - 0.5) * 0.1, -grav, (rng() - 0.5) * 0.1]));
      const next = collide(v3.add(cur, v3.mul(d, step)), off0 + 0.008 * f * f);
      d = v3.norm(v3.sub(next, cur));
      cur = next;
      pts.push(cur);
    }
    const r0 = (0.0105 + rng() * 0.006) * (0.55 + 0.45 * smooth(1.62, 1.7, y));
    pathTube(locks, pts, [r0 * 0.8, r0, r0 * 0.95, r0 * 0.8, r0 * 0.62, r0 * 0.42, r0 * 0.2, 0.0003], {
      m: 4,
      samples: 6,
      flat: 0.3,
      hint: n,
      weights,
      uv: (_p, u, v) => [u * 0.5 + rng() * 0.5, v * 1.5],
      color: (_p, _u, v) => {
        const sh = 0.8 + 0.2 * (1 - v) + (rng() - 0.5) * 0.14;
        return [clamp(sh, 0, 1), clamp(sh, 0, 1), clamp(sh, 0, 1)];
      },
    });
  }
  return { shell, locks };
}
