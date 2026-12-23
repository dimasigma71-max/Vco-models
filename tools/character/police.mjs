// Сажает статичную модель humon.police.glb (T-поза, без костей) на скелет игрока,
// чтобы полицейские пользовались теми же анимациями, что и персонаж.
// Веса считаются по положению вершины, затем меш один раз «перегибается» из T-позы в A-позу рига.

const SCALE = 0.72; // 2.5 ед. исходника -> 1.8 м
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// суставы исходной модели (T-поза, лицо +Z, левая сторона +X)
const COP = {
  arm: [0.3, 2.0, -0.055], elbow: [0.63, 1.985, -0.055], wrist: [0.93, 1.975, -0.045],
  hip: [0.125, 1.285, -0.02], knee: [0.135, 0.7, -0.02], ankle: [0.135, 0.125, -0.04], ball: [0.14, 0.04, 0.16],
};

/** weights: { boneName: w } for a T-pose vertex */
function weigh(x, y, z) {
  const S = x >= 0 ? 'Left' : 'Right', ax = Math.abs(x), w = {};
  const add = (n, v) => { if (v > 1e-4) w[n] = (w[n] || 0) + v; };
  const arm = ss(0.24, 0.36, ax) * ss(1.7, 1.82, y);
  const gear = ss(0.265, 0.285, ax) * ss(1.05, 1.15, y); // дубинка и рация на поясе
  const leg = (1 - ss(1.17, 1.4, y)) * (1 - gear);
  if (arm > 0) {
    const e = ss(COP.elbow[0] - 0.06, COP.elbow[0] + 0.06, ax), h = ss(COP.wrist[0] - 0.03, COP.wrist[0] + 0.03, ax);
    add(S + 'Arm', arm * (1 - e)); add(S + 'ForeArm', arm * e * (1 - h)); add(S + 'Hand', arm * h);
  }
  const r1 = 1 - arm, legW = r1 * leg;
  if (legW > 0) {
    const k = 1 - ss(COP.knee[1] - 0.07, COP.knee[1] + 0.07, y), a = 1 - ss(0.13, 0.2, y), t = a * ss(0.1, 0.2, z);
    // внутренняя сторона бёдер: плавный переход между ногами возле паха
    const side = 0.5 + 0.5 * ss(0, 0.05, ax) , O = S === 'Left' ? 'Right' : 'Left';
    const up = legW * (1 - k), nearCrotch = ss(1.0, 1.2, y), sm = 1 - (1 - side) * nearCrotch;
    add(S + 'UpLeg', up * sm); add(O + 'UpLeg', up * (1 - sm));
    add(S + 'Leg', legW * k * (1 - a)); add(S + 'Foot', legW * k * a * (1 - t)); add(S + 'ToeBase', legW * k * a * t);
  }
  const tor = r1 - legW;
  if (tor > 0) {
    const g = (b, d = 0.07) => ss(b - d, b + d, y);
    const sp = g(1.5), s1 = g(1.66), s2 = g(1.82), nk = g(2.12, 0.035), hd = g(2.19, 0.035);
    add('Hips', tor * (1 - sp)); add('Spine', tor * (sp - sp * s1)); add('Spine1', tor * sp * s1 * (1 - s2));
    const up = tor * sp * s1 * s2, sh = ss(0.1, 0.26, ax) * (1 - nk) * 0.7;
    add('Spine2', up * (1 - nk) * (1 - sh)); add(S + 'Shoulder', up * (1 - nk) * sh);
    add('Neck', up * nk * (1 - hd)); add('Head', up * nk * hd);
  }
  return w;
}

export async function buildPolice({ THREE, BONE_DEFS, readGLB, exportGLB, pistolMount }) {
  const doc = await readGLB('humon.police.glb');
  const node = doc.getRoot().listNodes().find((n) => n.getMesh());
  const prim = node.getMesh().listPrimitives()[0], wm = new THREE.Matrix4().fromArray(node.getWorldMatrix());
  const nm = new THREE.Matrix3().getNormalMatrix(wm);
  const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), T = prim.getAttribute('TEXCOORD_0');
  const count = P.getCount();

  // --- скелет: те же имена и та же поза покоя, что у игрока, но без пальцев/глаз
  const defs = BONE_DEFS.filter((d) => !/Thumb|Index|Middle|Ring|Pinky|Eye|Jaw|Weapon/.test(d.name));
  const pos = Object.fromEntries(defs.map((d) => [d.name, new THREE.Vector3(...d.pos)]));
  const bones = [], byName = {}, idx = {};
  for (const d of defs) {
    const b = new THREE.Bone(); b.name = d.name;
    b.position.copy(pos[d.name]).sub(d.parent ? pos[d.parent] : new THREE.Vector3());
    idx[d.name] = bones.length; bones.push(b); byName[d.name] = b;
    if (d.parent) byName[d.parent].add(b);
  }
  // --- матрицы «сустав исходника -> сустав рига»
  const M = {}, scaleM = new THREE.Matrix4().makeScale(SCALE, SCALE, SCALE);
  const seg = (a, b, A, B) => { // поворот направления + растяжение вдоль кости
    const d0 = b.clone().sub(a), d1 = B.clone().sub(A), len = d1.length() / d0.length();
    const u0 = d0.clone().normalize(), q = new THREE.Quaternion().setFromUnitVectors(u0, d1.clone().normalize());
    const al = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), u0);
    const S = new THREE.Matrix4().makeRotationFromQuaternion(al).multiply(new THREE.Matrix4().makeScale(len, SCALE, SCALE)).multiply(new THREE.Matrix4().makeRotationFromQuaternion(al.clone().invert()));
    return new THREE.Matrix4().makeTranslation(A.x, A.y, A.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(S).multiply(new THREE.Matrix4().makeTranslation(-a.x, -a.y, -a.z));
  };
  for (const n of ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'RightShoulder']) M[n] = scaleM;
  for (const [S, s] of [['Left', 1], ['Right', -1]]) {
    const c = (k) => new THREE.Vector3(COP[k][0] * s, COP[k][1], COP[k][2]);
    M[S + 'Arm'] = seg(c('arm'), c('elbow'), pos[S + 'Arm'], pos[S + 'ForeArm']);
    M[S + 'ForeArm'] = seg(c('elbow'), c('wrist'), pos[S + 'ForeArm'], pos[S + 'Hand']);
    const fd = pos[S + 'Hand'].clone().sub(pos[S + 'ForeArm']).normalize();
    M[S + 'Hand'] = seg(c('wrist'), c('wrist').add(new THREE.Vector3(s, 0, 0)), pos[S + 'Hand'], pos[S + 'Hand'].clone().addScaledVector(fd, SCALE));
    M[S + 'UpLeg'] = seg(c('hip'), c('knee'), pos[S + 'UpLeg'], pos[S + 'Leg']);
    M[S + 'Leg'] = seg(c('knee'), c('ankle'), pos[S + 'Leg'], pos[S + 'Foot']);
    const off = pos[S + 'Foot'].clone().sub(c('ankle').multiplyScalar(SCALE)); off.y = 0;
    M[S + 'Foot'] = M[S + 'ToeBase'] = new THREE.Matrix4().makeTranslation(off.x, off.y, off.z).multiply(scaleM);
  }
  // --- запекание
  const op = new Float32Array(count * 3), on = new Float32Array(count * 3), uv = new Float32Array(count * 2);
  const si = new Uint16Array(count * 4), sw = new Float32Array(count * 4);
  const v = new THREE.Vector3(), t = new THREE.Vector3(), n = new THREE.Vector3(), e = [];
  for (let i = 0; i < count; i++) {
    v.fromArray(P.getElement(i, e)).applyMatrix4(wm); n.fromArray(N.getElement(i, e)).applyMatrix3(nm).normalize();
    const w = Object.entries(weigh(v.x, v.y, v.z)).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = w.reduce((a, b) => a + b[1], 0);
    const rp = new THREE.Vector3(), rn = new THREE.Vector3();
    w.forEach(([b, k], j) => {
      k /= sum; si[i * 4 + j] = idx[b]; sw[i * 4 + j] = k;
      rp.addScaledVector(t.copy(v).applyMatrix4(M[b]), k); rn.addScaledVector(t.copy(n).transformDirection(M[b]), k);
    });
    rp.toArray(op, i * 3); rn.normalize().toArray(on, i * 3);
    if (T) { T.getElement(i, e); uv[i * 2] = e[0]; uv[i * 2 + 1] = e[1]; }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(op, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(on, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  if (prim.getIndices()) geo.setIndex([...prim.getIndices().getArray()]);

  const group = new THREE.Group(); group.name = 'Police'; group.add(byName.Root);
  const mount = new THREE.Object3D(); mount.name = 'PistolMount'; mount.position.copy(pistolMount.p); mount.quaternion.copy(pistolMount.q); byName.RightHand.add(mount);
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial({ name: 'Police', roughness: 0.8, metalness: 0 })); mesh.name = 'PoliceBody'; group.add(mesh);
  group.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones));
  const tex = prim.getMaterial().getBaseColorTexture();
  return exportGLB(group, [], { baseColor: { image: tex.getImage(), mimeType: tex.getMimeType(), material: 'Police' } });
}
