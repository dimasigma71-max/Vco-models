import { V3, fbm3, noise3, smooth } from "./math";
import { MeshBuilder } from "./mesh";
import { Weights, legPoint, torsoPoint } from "./body";
import { profile } from "./math";

/** Boxer briefs that follow the body surface (pelvis + upper thighs). */
const TORSO_C = (y: number) => profile([[0.8, -0.004], [0.9, -0.012], [1.0, -0.01], [1.1, -0.004]], y)[0];

function fabric(p: V3, band: number, stripe: number): V3 {
  const n = noise3(p[0] * 420, p[1] * 420, p[2] * 420);
  const base = 0.045 + 0.02 * fbm3(p[0] * 9, p[1] * 9, p[2] * 9) + 0.008 * n;
  let c: V3 = [base * 0.95, base * 1.0, base * 1.15];
  if (band > 0) {
    const w = 0.62 + 0.04 * n;
    c = [w, w, w * 1.02];
    if (stripe > 0) c = [0.1, 0.1, 0.13];
  }
  return c;
}

export function addUnderwear(b: MeshBuilder, W: Weights) {
  const E = 0.0046;
  // pelvis / waist
  const Y0 = 0.792;
  const Y1 = 1.02;
  const N = 30;
  b.grid(
    76,
    N + 1,
    (u, _v, i) => {
      const k = Math.min(N - 1, Math.max(0, i - 1));
      const y = Y0 + ((Y1 - Y0) * k) / (N - 1);
      if (i === 0 || i === N + 1) return [0, y, TORSO_C(y)];
      const band = smooth(0.985, 0.995, y);
      const extra = E + 0.0022 * band;
      const th = 2 * Math.PI * u - 0.32 * Math.sin(2 * Math.PI * u);
      const p = torsoPoint(y, th, extra, 1, true);
      return p;
    },
    {
      closed: true,
      weights: W.torso,
      color: (p) => fabric(p, p[1] > 0.985 ? 1 : 0, Math.abs(p[1] - 0.9895) < 0.0013 ? 1 : 0),
    }
  );
  // legs of the briefs
  for (const side of [1, -1] as const) {
    const topY = 0.98;
    const botY = 0.742;
    const M = 24;
    b.grid(
      30,
      M + 1,
      (u, _v, i) => {
        const k = Math.min(M - 1, Math.max(0, i - 1));
        const y = topY - ((topY - botY) * k) / (M - 1);
        const cx = side * 0.089;
        if (i === 0 || i === M + 1) return [cx, y, -0.004];
        const ex = E + 0.0024 * smooth(botY + 0.014, botY, y);
        return legPoint(side, y, u * Math.PI * 2, ex, 1);
      },
      {
        closed: true,
        weights: W.leg(side === 1 ? "Left" : "Right"),
        color: (p) => fabric(p, p[1] < 0.756 ? 1 : 0, Math.abs(p[1] - 0.7495) < 0.0013 ? 1 : 0),
      }
    );
  }
}
