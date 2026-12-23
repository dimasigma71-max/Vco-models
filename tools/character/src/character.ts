import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { addBody, makeWeights } from "./body";
import { buildHeadParts } from "./head";
import { buildHair } from "./hair";
import { MeshBuilder } from "./mesh";
import { Rig } from "./rig";
import { addUnderwear } from "./underwear";
import { AnimSet, buildAnimations } from "./animation";

export const SKIN_TONES: Array<{ name: string; hex: string }> = [
  { name: "Светлая", hex: "#f0c2a2" },
  { name: "Средняя", hex: "#e2a885" },
  { name: "Смуглая", hex: "#c68863" },
  { name: "Тёмная", hex: "#94603f" },
  { name: "Очень тёмная", hex: "#654229" },
];
export const HAIR_COLORS: Array<{ name: string; hex: string }> = [
  { name: "Чёрные", hex: "#1c1613" },
  { name: "Тёмно-русые", hex: "#3a281c" },
  { name: "Каштановые", hex: "#5b3a24" },
  { name: "Русые", hex: "#8a6a40" },
  { name: "Рыжие", hex: "#8e4a26" },
  { name: "Седые", hex: "#9b9b9b" },
];
export const EYE_COLORS: Array<{ name: string; hex: string }> = [
  { name: "Карие", hex: "#6b4224" },
  { name: "Зелёные", hex: "#4f7a4a" },
  { name: "Голубые", hex: "#4d7ea8" },
  { name: "Серые", hex: "#7b8790" },
];

function makeEyeTexture(iris: string) {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const rnd = (() => {
    let a = 7;
    return () => {
      a = (a * 16807) % 2147483647;
      return a / 2147483647;
    };
  })();
  const sc = g.createRadialGradient(S / 2, S / 2, 20, S / 2, S / 2, S * 0.7);
  sc.addColorStop(0, "#f4f2ee");
  sc.addColorStop(0.5, "#ece8e3");
  sc.addColorStop(1, "#cfc4bd");
  g.fillStyle = sc;
  g.fillRect(0, 0, S, S);
  // veins
  g.lineWidth = 1;
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2;
    const r0 = S * (0.34 + rnd() * 0.12);
    g.strokeStyle = `rgba(170,70,70,${0.1 + rnd() * 0.16})`;
    g.beginPath();
    let x = S / 2 + Math.cos(a) * r0;
    let y = S / 2 + Math.sin(a) * r0;
    g.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      x += Math.cos(a + (rnd() - 0.5) * 0.9) * 12;
      y += Math.sin(a + (rnd() - 0.5) * 0.9) * 12;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  const R = S * 0.27;
  const col = new THREE.Color(iris);
  const dark = col.clone().multiplyScalar(0.45).getStyle();
  const mid = col.getStyle();
  const light = col.clone().lerp(new THREE.Color("#d9c28a"), 0.35).getStyle();
  const ig = g.createRadialGradient(S / 2, S / 2, R * 0.2, S / 2, S / 2, R);
  ig.addColorStop(0, dark);
  ig.addColorStop(0.35, mid);
  ig.addColorStop(0.8, light);
  ig.addColorStop(0.93, mid);
  ig.addColorStop(1, "#15100c");
  g.fillStyle = ig;
  g.beginPath();
  g.arc(S / 2, S / 2, R, 0, Math.PI * 2);
  g.fill();
  // fibres
  for (let i = 0; i < 160; i++) {
    const a = rnd() * Math.PI * 2;
    g.strokeStyle = rnd() > 0.5 ? "rgba(255,240,200,0.16)" : "rgba(20,10,0,0.22)";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(S / 2 + Math.cos(a) * R * 0.3, S / 2 + Math.sin(a) * R * 0.3);
    g.lineTo(S / 2 + Math.cos(a) * R * 0.92, S / 2 + Math.sin(a) * R * 0.92);
    g.stroke();
  }
  g.fillStyle = "#050404";
  g.beginPath();
  g.arc(S / 2, S / 2, R * 0.4, 0, Math.PI * 2);
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeHairTexture() {
  const W = 256;
  const H = 512;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  let seed = 11;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  g.fillStyle = "#b5b5b5";
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * W;
    const v = Math.floor(90 + rnd() * 165);
    g.strokeStyle = `rgba(${v},${v},${v},${0.25 + rnd() * 0.5})`;
    g.lineWidth = 0.5 + rnd() * 1.4;
    g.beginPath();
    g.moveTo(x, rnd() * H * 0.3);
    g.bezierCurveTo(x + (rnd() - 0.5) * 8, H * 0.35, x + (rnd() - 0.5) * 8, H * 0.65, x + (rnd() - 0.5) * 10, H * (0.7 + rnd() * 0.3));
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export interface Character {
  group: THREE.Group;
  rig: Rig;
  anim: AnimSet;
  meshes: {
    body: THREE.SkinnedMesh;
    underwear: THREE.SkinnedMesh;
    hair: THREE.SkinnedMesh;
    eyes: THREE.SkinnedMesh;
    brows: THREE.SkinnedMesh;
  };
  mats: Record<string, THREE.Material>;
  setSkin(hex: string): void;
  setHair(hex: string): void;
  setEyes(hex: string): void;
  stats(): { vertices: number; triangles: number; bones: number };
}

export function createCharacter(): Character {
  const rig = new Rig();
  const W = makeWeights(rig);

  // --- geometry
  const bodyB = new MeshBuilder();
  addBody(bodyB, W);
  const head = buildHeadParts(W);
  const headGeo = head.skin.finish();
  head.buildBrows(new THREE.Mesh(headGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
  const bodyGeo = mergeGeometries([bodyB.finish(), headGeo], false)!;
  const eyeGeo = head.eyes.finish();
  const browGeo = head.brows.finish();
  const uw = new MeshBuilder();
  addUnderwear(uw, W);
  const uwGeo = uw.finish();
  const hair = buildHair(rig.idx);
  const hairGeo = mergeGeometries([hair.shell.finish(), hair.locks.finish()], false)!;

  // --- materials
  const skin = new THREE.MeshPhysicalMaterial({
    name: "Skin",
    vertexColors: true,
    color: new THREE.Color(SKIN_TONES[1].hex),
    roughness: 0.6,
    metalness: 0,
    sheen: 0.35,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color("#ffb59a"),
  });
  const under = new THREE.MeshStandardMaterial({ name: "Underwear", vertexColors: true, roughness: 0.9, metalness: 0 });
  const hairTex = makeHairTexture();
  const hairMat = new THREE.MeshStandardMaterial({
    name: "Hair",
    color: new THREE.Color(HAIR_COLORS[1].hex),
    map: hairTex,
    vertexColors: true,
    roughness: 0.62,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const browMat = new THREE.MeshStandardMaterial({ name: "Eyebrows", color: new THREE.Color(HAIR_COLORS[1].hex).multiplyScalar(0.8), roughness: 0.8 });
  let eyeTex = makeEyeTexture(EYE_COLORS[0].hex);
  const eyeMat = new THREE.MeshPhysicalMaterial({
    name: "Eyes",
    map: eyeTex,
    roughness: 0.12,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
  });

  // --- scene graph
  const group = new THREE.Group();
  group.name = "Character";
  group.add(rig.root);
  const mk = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material) => {
    const m = new THREE.SkinnedMesh(geo, mat);
    m.name = name;
    m.frustumCulled = false;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const meshes = {
    body: mk("Body", bodyGeo, skin),
    underwear: mk("Underwear", uwGeo, under),
    hair: mk("Hair", hairGeo, hairMat),
    eyes: mk("Eyes", eyeGeo, eyeMat),
    brows: mk("Eyebrows", browGeo, browMat),
  };
  meshes.eyes.castShadow = false;
  group.updateMatrixWorld(true);
  for (const m of Object.values(meshes)) m.bind(rig.skeleton);

  const anim = buildAnimations(rig);
  rig.reset();
  rig.update();

  return {
    group,
    rig,
    anim,
    meshes,
    mats: { skin, under, hairMat, browMat, eyeMat },
    setSkin(hex) {
      skin.color.set(hex);
    },
    setHair(hex) {
      hairMat.color.set(hex);
      browMat.color.set(hex).multiplyScalar(0.8);
    },
    setEyes(hex) {
      eyeTex.dispose();
      eyeTex = makeEyeTexture(hex);
      eyeMat.map = eyeTex;
      eyeMat.needsUpdate = true;
    },
    stats() {
      let v = 0;
      let t = 0;
      for (const m of Object.values(meshes)) {
        v += m.geometry.attributes.position.count;
        t += (m.geometry.index?.count ?? 0) / 3;
      }
      return { vertices: v, triangles: t, bones: rig.list.length };
    },
  };
}
