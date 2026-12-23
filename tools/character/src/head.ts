import * as THREE from "three";
import { V3, bump2, fbm3, gauss, noise3, profile, sgnpow, smooth, v3 } from "./math";
import { MeshBuilder, pathTube } from "./mesh";
import { Weights, skinTone } from "./body";

// -------------------------------------------------------------------------------------------
//  Base head shape (skull + jaw), star-shaped loft along Y
// -------------------------------------------------------------------------------------------
// [y, halfWidth, frontZ, backZ]
const HEAD_LOW: number[][] = [
  [1.563, 0.0, 0.03, -0.03],
  [1.57, 0.028, 0.078, -0.038],
  [1.585, 0.049, 0.092, -0.055],
  [1.605, 0.061, 0.094, -0.064],
  [1.625, 0.067, 0.092, -0.073],
  [1.645, 0.072, 0.093, -0.085],
  [1.665, 0.0765, 0.087, -0.098],
  [1.685, 0.0775, 0.084, -0.108],
  [1.7, 0.078, 0.088, -0.11],
];
const CR_Y = 1.7;
const CR_RY = 0.1;
const CR_A = 0.078;
const CR_ZC = -0.011;
const CR_RZ = 0.099;
export const HEAD_Y0 = 1.563;
export const HEAD_Y1 = CR_Y + CR_RY;
const HEAD_P = 2.3;

function headProfile(y: number): [number, number, number] {
  if (y <= CR_Y) {
    const [a, zf, zb] = profile(HEAD_LOW, y);
    return [a, zf, zb];
  }
  const s = Math.min(1, (y - CR_Y) / CR_RY);
  const c = Math.sqrt(Math.max(0, 1 - s * s));
  return [CR_A * c, CR_ZC + CR_RZ * c, CR_ZC - CR_RZ * c];
}

/** Undisplaced head surface point. theta = 0 faces forward (+Z). */
export function headBase(y: number, theta: number): V3 {
  const [a, zf, zb] = headProfile(y);
  const sx = sgnpow(Math.sin(theta), 2 / HEAD_P);
  const cp = sgnpow(Math.cos(theta), 2 / HEAD_P);
  const z = cp >= 0 ? zf * cp : -zb * cp;
  return [a * sx, y, z];
}

export function headOutwardNormal(y: number, theta: number): V3 {
  const e = 0.0015;
  const p0 = headBase(y - e, theta);
  const p1 = headBase(y + e, theta);
  const q0 = headBase(y, theta - 0.01);
  const q1 = headBase(y, theta + 0.01);
  const dy = v3.sub(p1, p0);
  const dt = v3.sub(q1, q0);
  let n = v3.norm(v3.cross(dt, dy));
  const c = headBase(y, theta);
  // make it point away from the head axis
  if (v3.dot(n, v3.sub(c, [0, Math.min(1.72, Math.max(1.6, y)), -0.011])) < 0) n = v3.mul(n, -1);
  return n;
}

// face landmarks
const EYE_X = 0.0315;
const EYE_Y = 1.686;
const EYE_Z = 0.0668;
export const EYE_R = 0.0118;
export const EYE_POS: V3 = [EYE_X, EYE_Y, EYE_Z];

const NOSE_H: number[][] = [
  [1.626, 0.0],
  [1.633, 0.008],
  [1.64, 0.02],
  [1.648, 0.021],
  [1.656, 0.02],
  [1.666, 0.0135],
  [1.678, 0.0082],
  [1.69, 0.0035],
  [1.702, 0.001],
];
const NOSE_W: number[][] = [
  [1.626, 0.016],
  [1.64, 0.0165],
  [1.648, 0.013],
  [1.656, 0.0095],
  [1.668, 0.0082],
  [1.68, 0.0088],
  [1.692, 0.011],
  [1.702, 0.014],
];

const eyeDent = (ax: number, y: number) => bump2(ax - 0.0325, y - EYE_Y, 0.0148, 0.0055);

function faceDisplace(p: V3): V3 {
  const [x, y, z] = p;
  if (z < 0.01) return p;
  const ax = Math.abs(x);
  const sx = x >= 0 ? 1 : -1;
  let dz = 0;
  let dx = 0;
  let dy = 0;
  // brow ridge + glabella + forehead
  dz += 0.0085 * bump2(ax - 0.03, y - 1.705, 0.032, 0.0085);
  dz += 0.006 * bump2(x, y - 1.703, 0.012, 0.012);
  dz += 0.004 * bump2(ax - 0.02, y - 1.73, 0.04, 0.025);
  // eye sockets
  dz -= 0.0035 * eyeDent(ax, y);
  // raised eyelids above/below the opening
  {
    const ex = smooth(0.0135, 0.006, Math.abs(ax - 0.0325));
    dz += 0.0042 * ex * (gauss(y - (EYE_Y + 0.0062), 0.0032) + gauss(y - (EYE_Y - 0.0055), 0.003));
  }
  dz -= 0.004 * bump2(ax - 0.034, y - 1.687, 0.028, 0.019);
  dz += 0.003 * bump2(ax - 0.033, y - 1.671, 0.02, 0.005);
  // cheekbones / cheeks / masseter
  dz += 0.0055 * bump2(ax - 0.055, y - 1.662, 0.025, 0.018);
  dz -= 0.003 * bump2(ax - 0.048, y - 1.628, 0.02, 0.02);
  dx += sx * 0.003 * bump2(ax - 0.064, y - 1.612, 0.018, 0.02);
  // nose
  const [nh] = profile(NOSE_H, y);
  const [nw] = profile(NOSE_W, y);
  if (y > 1.62 && y < 1.71) {
    dz += nh * Math.exp(-Math.pow(ax / nw, 3));
    // nose narrows towards the bridge: pull x inwards a little
  }
  dz += 0.004 * bump2(x, y - 1.646, 0.007, 0.006);
  dz += 0.003 * bump2(ax - 0.014, y - 1.64, 0.006, 0.007);
  dz -= 0.0045 * bump2(ax - 0.0085, y - 1.6345, 0.0048, 0.003);
  dz -= 0.0025 * gauss(ax, 0.0035) * gauss(y - 1.62, 0.0045);
  dz -= 0.0012 * bump2(ax - 0.0185, y - 1.64, 0.003, 0.012);
  // lips + chin
  dz += 0.0075 * bump2(x, y - 1.616, 0.022, 0.0055);
  dz += 0.0075 * bump2(x, y - 1.5985, 0.02, 0.0065);
  dz -= 0.0042 * bump2(x, y - 1.6075, 0.0255, 0.0018);
  dz -= 0.003 * bump2(ax - 0.024, y - 1.607, 0.006, 0.006);
  dz -= 0.0035 * bump2(x, y - 1.5875, 0.02, 0.0035);
  dz += 0.0085 * bump2(x, y - 1.578, 0.022, 0.0125);
  dz += 0.004 * bump2(x, y - 1.625, 0.025, 0.01);
  // lift the mouth corners slightly
  dy += 0.0012 * bump2(ax - 0.022, y - 1.607, 0.01, 0.006);
  return [x + dx, y + dy, z + dz];
}

function faceColor(p: V3): V3 {
  const [x, y, z] = p;
  const c = skinTone(p);
  let [r, g, b] = c;
  if (z < 0.0) return c;
  const ax = Math.abs(x);
  const mul = (f: number, kr: number, kg: number, kb: number) => {
    r *= 1 + (kr - 1) * f;
    g *= 1 + (kg - 1) * f;
    b *= 1 + (kb - 1) * f;
  };
  // lips
  const e = (x / 0.0255) ** 2 + ((y - 1.6075) / 0.0125) ** 2;
  const lips = (1 - smooth(0.62, 0.95, e)) * smooth(0.07, 0.09, z);
  mul(lips, 0.86, 0.6, 0.6);
  mul(gauss(y - 1.6075, 0.0012) * smooth(0.028, 0.02, ax) * smooth(0.07, 0.09, z), 0.55, 0.5, 0.5);
  // nostrils
  mul(bump2(ax - 0.0085, y - 1.6345, 0.0042, 0.0026), 0.5, 0.42, 0.42);
  // eyelids / lid margins
  const D = eyeDent(ax, y);
  const upper = y > EYE_Y ? 1.35 : 1;
  const margin = smooth(0.12, 0.3, D * upper) * (1 - smooth(0.36, 0.75, D * upper));
  mul(margin, 0.38, 0.32, 0.3);
  mul(bump2(ax - 0.033, y - 1.684, 0.026, 0.015), 0.95, 0.9, 0.92);
  mul(bump2(ax - 0.0165, y - 1.684, 0.004, 0.003), 1.0, 0.7, 0.7);
  // cheeks, nose tip
  mul(bump2(ax - 0.052, y - 1.645, 0.025, 0.02), 1.0, 0.93, 0.93);
  mul(bump2(x, y - 1.648, 0.012, 0.01), 1.0, 0.9, 0.9);
  // light stubble
  const beard = smooth(0.078, 0.05, ax) * smooth(1.641, 1.626, y) * smooth(1.548, 1.578, y) * smooth(0.0, 0.04, z + 0.05);
  const notLip = 1 - lips;
  const st = 0.085 * beard * notLip * (0.5 + 0.9 * noise3(x * 300, y * 300, z * 300)) * (0.8 + 0.4 * fbm3(x * 20, y * 20, z * 20));
  r *= 1 - st;
  g *= 1 - st * 1.08;
  b *= 1 - st * 1.08;
  return [Math.min(1, r), Math.min(1, g), Math.min(1, b)];
}

// -------------------------------------------------------------------------------------------
//  Build head skin (head + ears), eyes, eyebrows
// -------------------------------------------------------------------------------------------
export function buildHeadParts(W: Weights) {
  const skin = new MeshBuilder();
  const eyes = new MeshBuilder();
  const brows = new MeshBuilder();
  const ix = W.ix;

  // --- head rows
  const ys: number[] = [];
  const nLow = 46;
  for (let i = 0; i < nLow; i++) {
    const t = i / nLow;
    ys.push(HEAD_Y0 + (CR_Y - HEAD_Y0) * (t * 0.9 + 0.1 * t * t * 1));
  }
  const nUp = 14;
  for (let i = 0; i <= nUp; i++) {
    const phi = (i / nUp) * (Math.PI / 2);
    ys.push(CR_Y + CR_RY * Math.sin(phi));
  }
  const N = ys.length;
  const angleMap = (u: number) => 2 * Math.PI * u - 0.42 * Math.sin(2 * Math.PI * u);
  skin.grid(
    96,
    N + 1,
    (u, _v, i) => {
      const k = Math.min(N - 1, Math.max(0, i - 1));
      const y = ys[k];
      if (i === 0) {
        const [, zf, zb] = headProfile(y);
        return [0, y, (zf + zb) / 2];
      }
      if (i === N + 1) {
        return [0, y, CR_ZC];
      }
      const th = angleMap(u);
      return faceDisplace(headBase(y, th));
    },
    { closed: true, weights: W.head, color: faceColor }
  );

  // --- ears
  for (const side of [1, -1] as const) {
    const Lat = v3.norm([side * 0.95, 0, -0.26]);
    const Up = v3.norm([side * 0.12, 1, -0.2]);
    let Fr = v3.norm(v3.cross(Up, Lat));
    if (Fr[2] < 0) Fr = v3.mul(Fr, -1);
    const Cn: V3 = [side * 0.0715, 1.668, -0.011];
    const rx = 0.0175;
    const ry = 0.0335;
    const NR = 9;
    skin.grid(
      28,
      NR * 2,
      (u, _v, i) => {
        const top = i <= NR;
        const r = top ? i / NR : (2 * NR - i) / NR;
        const phi = u * Math.PI * 2;
        const cp = Math.cos(phi);
        const sp = Math.sin(phi);
        const back = smooth(0.25, -0.85, cp);
        const egg = 1 + 0.16 * sp;
        const fx = r * rx * egg * cp - 0.002;
        const fy = r * ry * sp + 0.0;
        let lt =
          0.004 +
          (0.006 + 0.011 * back) * smooth(0.3, 0.76, r) -
          0.0045 * gauss(r, 0.24) +
          0.0032 * gauss(r - 0.84, 0.09) +
          0.003 * bump2(cp - 0.7, sp - 0.1, 0.3, 0.3) * gauss(r - 0.55, 0.12);
        // anti-helix ridge
        lt += 0.003 * gauss(r - 0.55, 0.08) * smooth(-0.5, 0.5, sp);
        const thick = (0.0055 + 0.004 * back) * (1 - smooth(0.66, 1.0, r));
        const l = top ? lt : lt - thick - 0.003 * (1 - smooth(0.0, 0.5, r));
        return [
          Cn[0] + Fr[0] * fx + Up[0] * fy + Lat[0] * l,
          Cn[1] + Fr[1] * fx + Up[1] * fy + Lat[1] * l,
          Cn[2] + Fr[2] * fx + Up[2] * fy + Lat[2] * l,
        ];
      },
      {
        closed: true,
        weights: () => [[ix["Head"], 1]],
        color: (p, _u, v) => {
          const c = skinTone(p);
          // slightly redder, inner ear darker
          const f = 0.5 + 0.5 * Math.cos(v * Math.PI * 2);
          return [c[0], c[1] * (0.96 - 0.04 * f), c[2] * (0.95 - 0.05 * f)];
        },
      }
    );
  }

  // --- eyes (sphere, pole faces +Z, planar uv so the iris sits in the middle)
  for (const side of [1, -1] as const) {
    const bone = side === 1 ? "LeftEye" : "RightEye";
    const cx = side * EYE_X;
    eyes.grid(
      26,
      18,
      (u, v) => {
        const al = v * Math.PI;
        const be = u * Math.PI * 2;
        return [
          cx + EYE_R * 1.2 * Math.sin(al) * Math.cos(be),
          EYE_Y + EYE_R * Math.sin(al) * Math.sin(be),
          EYE_Z + EYE_R * Math.cos(al) * 1.0,
        ];
      },
      {
        closed: true,
        weights: () => [[ix[bone], 1]],
        uv: (p) => {
          const du = (p[0] - cx) / (2 * EYE_R);
          const dv = (p[1] - EYE_Y) / (2 * EYE_R);
          return [0.5 + du * (side === 1 ? 1 : 1), 0.5 + dv];
        },
      }
    );
  }

  return { skin, eyes, brows, ix, buildBrows: (surface: THREE.Mesh) => addBrows(brows, surface, ix) };
}

function addBrows(b: MeshBuilder, surface: THREE.Mesh, ix: Record<string, number>) {
  surface.updateMatrixWorld(true);
  const rc = new THREE.Raycaster();
  const hit = (x: number, y: number): { p: V3; n: V3 } | null => {
    rc.set(new THREE.Vector3(x, y, 0.4), new THREE.Vector3(0, 0, -1));
    const r = rc.intersectObject(surface, false);
    if (!r.length) return null;
    const n = r[0].face ? r[0].face.normal : new THREE.Vector3(0, 0, 1);
    return { p: [r[0].point.x, r[0].point.y, r[0].point.z], n: [n.x, n.y, n.z] };
  };
  const ctrl: Array<[number, number, number]> = [
    [0.011, 1.7025, 0.0036],
    [0.022, 1.7068, 0.0042],
    [0.034, 1.7098, 0.0043],
    [0.046, 1.7088, 0.0038],
    [0.057, 1.7035, 0.0028],
    [0.064, 1.6985, 0.0014],
  ];
  for (const side of [1, -1] as const) {
    const pts: V3[] = [];
    const rad: number[] = [];
    for (const [x, y, r] of ctrl) {
      const h = hit(x, y);
      if (!h) continue;
      pts.push([side * h.p[0], h.p[1], h.p[2] + 0.0013]);
      rad.push(r);
    }
    if (pts.length < 3) continue;
    pathTube(b, pts, rad, {
      m: 8,
      samples: 14,
      flat: 0.38,
      hint: [0, 0.25, 1],
      capStart: true,
      capEnd: true,
      weights: () => [[ix["Head"], 1]],
    });
  }
}
