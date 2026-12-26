// Сборка моделей персонажа для VCO:
//   gco_male_ped.glb         — игрок из gta-online-character-modeling.zip (меш, скелет, все анимации)
//   humon.police.rigged.glb  — полицейский на том же скелете
// Запуск: npm i && npm run build   (Node 18+). Готовые модели сразу вшиваются в index.html.
import { build } from 'esbuild';
import { createCanvas, Canvas } from '@napi-rs/canvas';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { compactPrimitive, dedup, prune, quantize, resample, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3d';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { buildPolice } from './police.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.resolve(HERE, '../..');

// --- минимальные браузерные заглушки для three.js GLTFExporter
Canvas.prototype.toBlob = function (cb, type) { cb(new Blob([type === 'image/jpeg' ? this.toBuffer('image/jpeg', 88) : this.toBuffer('image/png')], { type })); };
globalThis.HTMLCanvasElement = Canvas;
Object.defineProperty(Object.getPrototypeOf(createCanvas(1, 1)), 'data', { value: undefined, configurable: true }); // иначе exporter примет canvas за DataTexture
globalThis.document = { createElement: () => createCanvas(1, 1) };
globalThis.FileReader = class {
  async readAsArrayBuffer(b) { this.result = await b.arrayBuffer(); this.onloadend(); }
  async readAsDataURL(b) { this.result = `data:${b.type};base64,` + Buffer.from(await b.arrayBuffer()).toString('base64'); this.onloadend(); }
};

const bundle = path.join(HERE, 'node_modules/.vco-character.mjs');
await build({ entryPoints: [path.join(HERE, 'entry.ts')], bundle: true, format: 'esm', platform: 'node', outfile: bundle, logLevel: 'error' });
const { THREE, GLTFExporter, createCharacter, BONE_DEFS } = await import(pathToFileURL(bundle));

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
await MeshoptSimplifier.ready;

/** Упрощение с учётом нормалей и цвета вершин: рисунок кожи и белья не «плывёт». */
function simplify(doc, prim, ratio) {
  const pos = prim.getAttribute('POSITION'), nor = prim.getAttribute('NORMAL'), col = prim.getAttribute('COLOR_0');
  const n = pos.getCount(), attr = new Float32Array(n * 6), e = [];
  for (let i = 0; i < n; i++) { nor.getElement(i, e); attr.set(e.slice(0, 3), i * 6); if (col) { col.getElement(i, e); attr.set(e.slice(0, 3), i * 6 + 3); } }
  const idx = new Uint32Array(prim.getIndices().getArray());
  const [out] = MeshoptSimplifier.simplifyWithAttributes(idx, new Float32Array(pos.getArray()), 3, attr, 6, [0.25, 0.25, 0.25, 1.5, 1.5, 1.5], null, Math.floor(idx.length * ratio / 3) * 3, 0.01, ['LockBorder']);
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(out));
  compactPrimitive(prim);
}

async function exportGLB(root, animations, { ratios = {}, baseColor } = {}) {
  const raw = await new GLTFExporter().parseAsync(root, { binary: true, animations });
  const doc = await io.readBinary(new Uint8Array(raw));
  if (baseColor) {
    const t = doc.createTexture().setImage(baseColor.image).setMimeType(baseColor.mimeType);
    doc.getRoot().listMaterials().find((m) => m.getName() === baseColor.material).setBaseColorTexture(t);
  }
  doc.setLogger(new Logger(Logger.Verbosity.ERROR));
  await doc.transform(dedup(), weld());
  for (const node of doc.getRoot().listNodes()) {
    const ratio = node.getMesh() && ratios[node.getName()];
    if (ratio) for (const p of node.getMesh().listPrimitives()) simplify(doc, p, ratio);
  }
  await doc.transform(resample({ tolerance: 2e-4 }), prune({ keepLeaves: true, keepAttributes: false }), quantize({ quantizeWeight: 8, pattern: /^(NORMAL|TEXCOORD|COLOR|JOINTS|WEIGHTS)/ }));
  const tris = doc.getRoot().listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((a, p) => a + p.getIndices().getCount() / 3, 0), 0);
  return { bytes: await io.writeBinary(doc), tris, clips: doc.getRoot().listAnimations().length };
}

// --- игрок
const ch = createCharacter();
const mount = new THREE.Object3D(); // сюда игра вставляет пистолет
mount.name = 'PistolMount'; mount.position.copy(ch.anim.pistolMount.p); mount.quaternion.copy(ch.anim.pistolMount.q);
ch.rig.bones.RightHand.add(mount);
for (const m of Object.values(ch.mats)) if (m.map) m.map.userData.mimeType = 'image/jpeg';
ch.group.updateMatrixWorld(true);
const player = await exportGLB(ch.group, ch.anim.clips, { ratios: process.argv.includes('--full') ? {} : { Body: 0.35, Underwear: 0.35, Hair: 0.35, Eyes: 0.4 } });

// --- полицейский
const police = await buildPolice({ THREE, BONE_DEFS, pistolMount: ch.anim.pistolMount, exportGLB, readGLB: (f) => io.read(path.join(REPO, f)) });

for (const [name, r] of [['gco_male_ped', player], ['humon.police.rigged', police]]) {
  fs.writeFileSync(path.join(REPO, name + '.glb'), r.bytes);
  console.log(`${name}.glb  ${(r.bytes.length / 1024).toFixed(0)} КБ, треугольников ${r.tris}, клипов ${r.clips}`);
}
console.log('Скорость клипов (м/с):', JSON.stringify({ walk: +ch.anim.speeds.Walk.toFixed(3), run: +ch.anim.speeds.Run.toFixed(3) }));

// --- вшиваем в index.html (window.VCO_EMBED)
if (!process.argv.includes('--no-embed')) {
  const file = path.join(REPO, 'index.html'); let html = fs.readFileSync(file, 'utf8');
  for (const [key, r] of [['gco_male_ped', player], ['humon.police.rigged', police]]) {
    const re = new RegExp(`("${key.replace(/\./g, '\\.')}":")[^"]*(")`);
    if (!re.test(html)) throw new Error('в VCO_EMBED нет ключа ' + key);
    html = html.replace(re, (_, a, b) => a + 'data:model/gltf-binary;base64,' + Buffer.from(r.bytes).toString('base64') + b);
  }
  fs.writeFileSync(file, html); console.log('index.html обновлён');
}
