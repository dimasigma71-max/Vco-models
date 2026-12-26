export type V3 = [number, number, number];

export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const DEG = Math.PI / 180;

/** smoothstep, works with reversed edges too */
export function smooth(e0: number, e1: number, x: number) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
export const gauss = (x: number, s: number) => Math.exp(-(x * x) / (s * s));
export const bump2 = (dx: number, dy: number, sx: number, sy: number) =>
  Math.exp(-(dx * dx) / (sx * sx) - (dy * dy) / (sy * sy));
export const sgnpow = (v: number, p: number) => Math.sign(v) * Math.pow(Math.abs(v), p);

/**
 * Piecewise cubic Hermite (Catmull-Rom style) interpolation of a table.
 * table rows: [t, v1, v2, ...] sorted by t ascending. Returns [v1, v2, ...].
 */
export function profile(table: number[][], t: number): number[] {
  const n = table.length;
  const w = table[0].length - 1;
  if (t <= table[0][0]) return table[0].slice(1);
  if (t >= table[n - 1][0]) return table[n - 1].slice(1);
  let i = 0;
  while (i < n - 2 && t > table[i + 1][0]) i++;
  const r0 = table[i];
  const r1 = table[i + 1];
  const dt = r1[0] - r0[0];
  const s = (t - r0[0]) / dt;
  const s2 = s * s;
  const s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;
  const out: number[] = [];
  for (let k = 1; k <= w; k++) {
    const pPrev = i > 0 ? table[i - 1] : null;
    const pNext = i + 2 < n ? table[i + 2] : null;
    const m0 = pPrev ? (r1[k] - pPrev[k]) / (r1[0] - pPrev[0]) : (r1[k] - r0[k]) / dt;
    const m1 = pNext ? (pNext[k] - r0[k]) / (pNext[0] - r0[0]) : (r1[k] - r0[k]) / dt;
    out.push(h00 * r0[k] + h10 * dt * m0 + h01 * r1[k] + h11 * dt * m1);
  }
  return out;
}

/** Periodic version of profile for table covering t in [0,1] (first and last rows are the same value). */
export function cyc(table: number[][], t: number): number[] {
  const u = ((t % 1) + 1) % 1;
  const ext: number[][] = [];
  for (const k of [-1, 0, 1]) for (const r of table) ext.push([r[0] + k, ...r.slice(1)]);
  return profile(ext, u);
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(ix: number, iy: number, iz: number) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
export function noise3(x: number, y: number, z: number) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
  const c = (a: number, b: number, d: number) => hash3(ix + a, iy + b, iz + d);
  const x00 = lerp(c(0, 0, 0), c(1, 0, 0), sx);
  const x10 = lerp(c(0, 1, 0), c(1, 1, 0), sx);
  const x01 = lerp(c(0, 0, 1), c(1, 0, 1), sx);
  const x11 = lerp(c(0, 1, 1), c(1, 1, 1), sx);
  return lerp(lerp(x00, x10, sy), lerp(x01, x11, sy), sz);
}
export function fbm3(x: number, y: number, z: number) {
  return (
    noise3(x, y, z) * 0.55 + noise3(x * 2.1, y * 2.1, z * 2.1) * 0.3 + noise3(x * 4.3, y * 4.3, z * 4.3) * 0.15
  );
}

export const v3 = {
  add: (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a: V3, b: V3): V3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ],
  len: (a: V3) => Math.hypot(a[0], a[1], a[2]),
  norm: (a: V3): V3 => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
  lerp: (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)],
  mix: (a: V3, b: V3, c: V3, d?: V3): V3 => (d ? [a[0] + b[0] + c[0] + d[0], a[1] + b[1] + c[1] + d[1], a[2] + b[2] + c[2] + d[2]] : a),
};
