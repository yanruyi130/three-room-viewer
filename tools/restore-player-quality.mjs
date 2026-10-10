import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import fs from 'fs';
import crypto from 'crypto';

const SRC = 'E:/blender材料/room_原版.glb';
const DST = 'E:/room/public/room.glb';

// 唱片机相关材质 → 需要恢复为原版无损的通道
// Record/table/metal 共享同一套贴图；DefaultMaterial(player) 与 BASE.001/DefaultMaterial(body)
const PLAN = {
  'Record':              ['base', 'mr', 'nor'],
  'table':               ['base', 'mr', 'nor'],
  'metal':               ['mr'],
  'DefaultMaterial':     ['base', 'mr', 'nor', 'ao'],
  'BASE.001':            ['mr', 'ao'],
};

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const GET = {
  base: m => m.getBaseColorTexture(),
  mr:   m => m.getMetallicRoughnessTexture(),
  nor:  m => m.getNormalTexture(),
  ao:   m => m.getOcclusionTexture(),
};

const srcDoc = await io.read(SRC);
const dstDoc = await io.read(DST);

// 1. 从原版收集需要的贴图（按 内容哈希 去重）
const pool = new Map(); // sha1 → {image, mimeType, size}
for (const m of srcDoc.getRoot().listMaterials()) {
  const mn = m.getName();
  if (!PLAN[mn]) continue;
  for (const slot of PLAN[mn]) {
    const t = GET[slot](m);
    if (!t) { console.log(`原版 ${mn}.${slot}: 无`); continue; }
    const img = t.getImage();
    const sha = crypto.createHash('sha1').update(img).digest('hex').slice(0, 10);
    if (!pool.has(sha)) pool.set(sha, { image: img, mimeType: t.getMimeType(), slot, mats: new Set() });
    pool.get(sha).mats.add(mn);
  }
}
console.log(`原版收集到 ${pool.size} 张待恢复贴图：`);
for (const [sha, p] of pool) console.log(`  ${sha} ${p.slot} ${(p.image.length/1024).toFixed(1)}KB [${[...p.mats].join(',')}]`);

// 2. 在目标文档创建 Texture/Image
const dstRoot = dstDoc.getRoot();
const addTexture = (p) => {
  const tex = dstDoc.createTexture(p.slot + '_orig_' + Math.random().toString(36).slice(2,6));
  tex.setImage(p.image).setMimeType(p.mimeType);
  return tex;
};

// 3. 应用到目标材质
let applied = 0, skipped = 0;
for (const m of dstRoot.listMaterials()) {
  const mn = m.getName();
  if (!PLAN[mn]) continue;
  for (const slot of PLAN[mn]) {
    const t = GET[slot](m);
    if (!t) continue;
    // 当前贴图若已与原版一致（同内容），跳过
    const cur = t.getImage();
    const curSha = crypto.createHash('sha1').update(cur).digest('hex').slice(0, 10);
    // 找原版对应内容
    let match = null;
    for (const p of pool.values()) if (p.mats.has(mn) && p.slot === slot) { match = p; break; }
    if (!match) { skipped++; continue; }
    const matchSha = crypto.createHash('sha1').update(match.image).digest('hex').slice(0, 10);
    if (curSha === matchSha) { console.log(`  ${mn}.${slot} 已与原版一致，跳过`); skipped++; continue; }
    const newTex = addTexture(match);
    if (slot === 'base') m.setBaseColorTexture(newTex);
    else if (slot === 'mr') m.setMetallicRoughnessTexture(newTex);
    else if (slot === 'nor') m.setNormalTexture(newTex);
    else if (slot === 'ao') m.setOcclusionTexture(newTex);
    console.log(`  ✓ ${mn}.${slot}: ${(cur.length/1024).toFixed(1)}KB → ${(match.image.length/1024).toFixed(1)}KB 原版无损`);
    applied++;
  }
}
console.log(`\n替换 ${applied} 处，跳过 ${skipped} 处`);

// 4. 写出
const out = await io.writeBinary(dstDoc);
fs.writeFileSync(DST, out);
console.log(`已写回 ${DST}，新大小 ${(out.length/1024/1024).toFixed(2)}MB`);
