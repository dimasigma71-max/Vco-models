import * as THREE from "three";
import { V3, v3 } from "./math";

export type ColorFn = (p: V3, u: number, v: number) => V3;
export type WeightFn = (p: V3, u: number, v: number) => Array<[number, number]>;
export type UVFn = (p: V3, u: number, v: number) => [number, number];

export interface GridOpts {
  closed?: boolean; // closed surface -> orientation fixed automatically (outward)
  flip?: boolean;
  hard?: boolean; // do not weld normals (flat shading)
  color?: ColorFn;
  weights?: WeightFn;
  uv?: UVFn;
}

/** Accumulates skinned geometry with vertex colours, welded smooth normals and bone weights. */
export class MeshBuilder {
  pos: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  si: number[] = [];
  sw: number[] = [];
  idx: number[] = [];
  hard: boolean[] = [];

  get count() {
    return this.pos.length / 3;
  }

  grid(nu: number, nv: number, fn: (u: number, v: number, i: number, j: number) => V3, o: GridOpts = {}) {
    const base = this.count;
    const cols = nu + 1;
    const P: V3[] = [];
    for (let i = 0; i <= nv; i++) for (let j = 0; j <= nu; j++) P.push(fn(j / nu, i / nv, i, j));
    for (let i = 0; i <= nv; i++) {
      for (let j = 0; j <= nu; j++) {
        const p = P[i * cols + j];
        const u = j / nu;
        const v = i / nv;
        this.pos.push(p[0], p[1], p[2]);
        const c = o.color ? o.color(p, u, v) : ([1, 1, 1] as V3);
        this.col.push(c[0], c[1], c[2]);
        const t = o.uv ? o.uv(p, u, v) : ([u, v] as [number, number]);
        this.uv.push(t[0], t[1]);
        let w = o.weights ? o.weights(p, u, v) : ([[0, 1]] as Array<[number, number]>);
        w = w.filter((x) => x[1] > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
        let sum = 0;
        for (const x of w) sum += x[1];
        if (sum <= 0) {
          w = [[0, 1]];
          sum = 1;
        }
        for (let k = 0; k < 4; k++) {
          if (k < w.length) {
            this.si.push(w[k][0]);
            this.sw.push(w[k][1] / sum);
          } else {
            this.si.push(0);
            this.sw.push(0);
          }
          
        }
        this.hard.push(!!o.hard);
      }
    }
    const tris: number[] = [];
    const same = (a: V3, b: V3) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-9;
    const addTri = (a: number, b: number, c: number) => {
      const pa = P[a], pb = P[b], pc = P[c];
      if (same(pa, pb) || same(pb, pc) || same(pa, pc)) return;
      tris.push(a, b, c);
    };
    for (let i = 0; i < nv; i++) {
      for (let j = 0; j < nu; j++) {
        const a = i * cols + j;
        const b = a + 1;
        const c = a + cols + 1;
        const d = a + cols;
        addTri(a, b, c);
        addTri(a, c, d);
      }
    }
    let flip = !!o.flip;
    if (o.closed) {
      let vol = 0;
      for (let t = 0; t < tris.length; t += 3) {
        const A = P[tris[t]], B = P[tris[t + 1]], C = P[tris[t + 2]];
        vol += v3.dot(A, v3.cross(B, C));
      }
      flip = vol < 0;
    }
    for (let t = 0; t < tris.length; t += 3) {
      if (flip) this.idx.push(base + tris[t], base + tris[t + 2], base + tris[t + 1]);
      else this.idx.push(base + tris[t], base + tris[t + 1], base + tris[t + 2]);
    }
    return base;
  }

  finish(): THREE.BufferGeometry {
    const n = this.count;
    const keyOf: number[] = new Array(n);
    const map = new Map<string, number>();
    let groups = 0;
    for (let i = 0; i < n; i++) {
      let key: string;
      if (this.hard[i]) key = "h" + i;
      else
        key = `${Math.round(this.pos[i * 3] * 2e4)}_${Math.round(this.pos[i * 3 + 1] * 2e4)}_${Math.round(this.pos[i * 3 + 2] * 2e4)}`;
      let g = map.get(key);
      if (g === undefined) {
        g = groups++;
        map.set(key, g);
      }
      keyOf[i] = g;
    }
    const acc = new Float32Array(groups * 3);
    for (let t = 0; t < this.idx.length; t += 3) {
      const a = this.idx[t], b = this.idx[t + 1], c = this.idx[t + 2];
      const ax = this.pos[a * 3], ay = this.pos[a * 3 + 1], az = this.pos[a * 3 + 2];
      const e1x = this.pos[b * 3] - ax, e1y = this.pos[b * 3 + 1] - ay, e1z = this.pos[b * 3 + 2] - az;
      const e2x = this.pos[c * 3] - ax, e2y = this.pos[c * 3 + 1] - ay, e2z = this.pos[c * 3 + 2] - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      for (const k of [a, b, c]) {
        const g = keyOf[k] * 3;
        acc[g] += nx;
        acc[g + 1] += ny;
        acc[g + 2] += nz;
      }
    }
    const normals = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const g = keyOf[i] * 3;
      const l = Math.hypot(acc[g], acc[g + 1], acc[g + 2]) || 1;
      normals[i * 3] = acc[g] / l;
      normals[i * 3 + 1] = acc[g + 1] / l;
      normals[i * 3 + 2] = acc[g + 2] / l;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.col), 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    geo.setAttribute("skinIndex", new THREE.BufferAttribute(new Uint16Array(this.si), 4));
    geo.setAttribute("skinWeight", new THREE.BufferAttribute(new Float32Array(this.sw), 4));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(this.idx), 1));
    return geo;
  }
}

export interface TubeOpts {
  m?: number;
  samples?: number;
  flat?: number; // thickness (along hint) relative to width
  hint?: V3;
  capStart?: boolean;
  capEnd?: boolean;
  color?: ColorFn;
  weights?: WeightFn;
  uv?: UVFn;
  hard?: boolean;
}

/** Tube along a smooth (Catmull-Rom) path with per-control-point radii and optional round caps. */
export function pathTube(b: MeshBuilder, pts: V3[], radii: number[], o: TubeOpts = {}) {
  const m = o.m ?? 8;
  const samples = o.samples ?? 10;
  const flat = o.flat ?? 1;
  const curve = new THREE.CatmullRomCurve3(
    pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
    false,
    "centripetal"
  );
  const rings: { c: THREE.Vector3; r: number; N: THREE.Vector3; B: THREE.Vector3 }[] = [];
  const radiusAt = (t: number) => {
    const f = t * (radii.length - 1);
    const i = Math.min(radii.length - 2, Math.floor(f));
    const s = f - i;
    const s2 = s * s * (3 - 2 * s);
    return radii[i] * (1 - s2) + radii[i + 1] * s2;
  };
  let N = new THREE.Vector3();
  const hint = o.hint ? new THREE.Vector3(...o.hint) : new THREE.Vector3(0, 0, 1);
  for (let k = 0; k <= samples; k++) {
    const t = k / samples;
    const c = curve.getPoint(t);
    const T = curve.getTangent(t).normalize();
    if (k === 0) {
      N = hint.clone().sub(T.clone().multiplyScalar(hint.dot(T)));
      if (N.lengthSq() < 1e-8) N = new THREE.Vector3(1, 0, 0).sub(T.clone().multiplyScalar(T.x));
      N.normalize();
    } else {
      N = N.clone().sub(T.clone().multiplyScalar(N.dot(T))).normalize();
    }
    const B = new THREE.Vector3().crossVectors(T, N).normalize();
    rings.push({ c, r: radiusAt(t), N: N.clone(), B });
  }
  const list: { c: THREE.Vector3; r: number; N: THREE.Vector3; B: THREE.Vector3 }[] = [];
  const capRows = 3;
  if (o.capStart) {
    const first = rings[0];
    const T = curve.getTangent(0).normalize();
    for (let j = capRows; j >= 1; j--) {
      const a = (j / capRows) * (Math.PI / 2);
      list.push({
        c: first.c.clone().addScaledVector(T, -first.r * Math.sin(a) * 0.9),
        r: first.r * Math.cos(a),
        N: first.N,
        B: first.B,
      });
    }
  }
  list.push(...rings);
  if (o.capEnd) {
    const last = rings[rings.length - 1];
    const T = curve.getTangent(1).normalize();
    for (let j = 1; j <= capRows; j++) {
      const a = (j / capRows) * (Math.PI / 2);
      list.push({
        c: last.c.clone().addScaledVector(T, last.r * Math.sin(a) * 0.9),
        r: last.r * Math.cos(a),
        N: last.N,
        B: last.B,
      });
    }
  }
  const nv = list.length - 1;
  return b.grid(
    m,
    nv,
    (u, _v, i) => {
      const ring = list[i];
      const a = u * Math.PI * 2;
      const ca = Math.cos(a) * flat * ring.r;
      const sa = Math.sin(a) * ring.r;
      return [
        ring.c.x + ring.N.x * ca + ring.B.x * sa,
        ring.c.y + ring.N.y * ca + ring.B.y * sa,
        ring.c.z + ring.N.z * ca + ring.B.z * sa,
      ];
    },
    { closed: !!(o.capStart && o.capEnd), color: o.color, weights: o.weights, uv: o.uv, hard: o.hard }
  );
}

export function xfPoint(m: THREE.Matrix4, p: V3): V3 {
  const v = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(m);
  return [v.x, v.y, v.z];
}
