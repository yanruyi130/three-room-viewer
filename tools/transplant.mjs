import { NodeIO, Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const SLOTS = ['baseColor','metallicRoughness','normal','occlusion','emissive'];
const GET = {
  baseColor: m => m.getBaseColorTexture(),
  metallicRoughness: m => m.getMetallicRoughnessTexture(),
  normal: m => m.getNormalTexture(),
  occlusion: m => m.getOcclusionTexture(),
  emissive: m => m.getEmissiveTexture(),
};
const SET = {
  baseColor: (m,t) => m.setBaseColorTexture(t),
  metallicRoughness: (m,t) => m.setMetallicRoughnessTexture(t),
  normal: (m,t) => m.setNormalTexture(t),
  occlusion: (m,t) => m.setOcclusionTexture(t),
  emissive: (m,t) => m.setEmissiveTexture(t),
};

// 材质名映射：当前文件 → 原始文件（Blender 重命名规则）
const NAME_MAP = {
  'DefaultMaterial.001': 'DefaultMaterial',
  'DefaultMaterial.002': 'DefaultMaterial',
  'Material.001': 'Material.001',
  'Material.002': 'Material.001',
  'material.001': 'material.001',
  'BASE.002': 'BASE',
  'BASE.001': 'BASE',
  'Metal_Textured_blue.001': 'Metal_Textured_blue.001',
  'Metal_Textured_white': 'Metal_Textured_white',
  'lambert1': 'lambert1',
  'phong1': 'phong1',
  'phong1.001': 'phong1',
  '20_-_Default': '10_-_Default',
};

const srcPath = 'E:/blender材料/room_原版.glb';
console.log('读取原始贴图...');
const srcDoc = await io.read(srcPath);
const srcRoot = srcDoc.getRoot();

// 建立 原版材质名 → {slot → image bytes + mime}
const srcBank = new Map();
for (const mat of srcRoot.listMaterials()) {
  const rec = {};
  for (const slot of SLOTS) {
    const tex = GET[slot](mat);
    if (!tex) continue;
    const img = tex.getImage();
    if (!img) continue;
    rec[slot] = { bytes: Buffer.from(img), mime: tex.getMimeType(),
                  texCoord: tex.getExtras() ? 0 : undefined };
    // 取 texCoord
    let tc = 0;
    const info = slot==='normal' ? mat.getNormalTextureInfo()
               : slot==='occlusion' ? mat.getOcclusionTextureInfo()
               : mat.getBaseColorTextureInfo && slot==='baseColor' ? mat.getBaseColorTextureInfo()
               : mat.getMetallicRoughnessTextureInfo && slot==='metallicRoughness' ? mat.getMetallicRoughnessTextureInfo()
               : null;
    if (info && info.getTexCoord) rec[slot].texCoord = info.getTexCoord();
  }
  if (Object.keys(rec).length) srcBank.set(mat.getName(), rec);
}
console.log(`原版材质库: ${srcBank.size} 个材质`);

// 加载当前文件
console.log('读取当前文件...');
const doc = await io.read('E:/room/public/room.glb');
const root = doc.getRoot();
const buffer = root.listBuffers()[0];

let replaced = 0, skipped = 0, notFound = [];
const report = [];

for (const mat of root.listMaterials()) {
  const curName = mat.getName();
  const srcName = NAME_MAP[curName] ?? curName;
  const bank = srcBank.get(srcName);
  if (!bank) { notFound.push(curName); continue; }

  for (const slot of SLOTS) {
    const curTex = GET[slot](mat);
    if (!curTex) continue;
    const src = bank[slot];
    if (!src) { skipped++; continue; }

    const curImg = curTex.getImage();
    const curBytes = curImg ? curImg.byteLength : 0;
    const curMeta = curImg ? await sharp(Buffer.from(curImg)).metadata().catch(()=>({})) : {};
    const srcMeta = await sharp(src.bytes).metadata().catch(()=>({}));

    // 替换图像数据
    const before = curBytes;
    curTex.setImage(new Uint8Array(src.bytes));
    curTex.setMimeType(src.mime);
    if (src.texCoord !== undefined) {
      const info = slot==='normal' ? mat.getNormalTextureInfo()
                 : slot==='occlusion' ? mat.getOcclusionTextureInfo()
                 : slot==='baseColor' ? mat.getBaseColorTextureInfo()
                 : mat.getMetallicRoughnessTextureInfo();
      if (info && info.setTexCoord) info.setTexCoord(src.texCoord);
    }
    replaced++;
    if (before !== src.bytes.byteLength) {
      report.push(`  ${curName}.${slot}: ${(before/1024).toFixed(1)}KB → ${(src.bytes.byteLength/1024).toFixed(1)}KB`);
    }
  }
}

console.log(`\n替换完成: ${replaced} 个槽`);
console.log(`原版缺该槽位(跳过): ${skipped}`);
console.log(`原版找不到同名材质: ${notFound.length} — ${[...new Set(notFound)].join(', ')}`);
if (report.length) {
  console.log(`\n尺寸有变化的槽 (${report.length}):`);
  report.slice(0,40).forEach(r => console.log(r));
}

const out = 'E:/room/public/room_fixed.glb';
await io.write(out, doc);
const st = fs.statSync(out);
console.log(`\n✅ 输出: ${out}  ${(st.size/1024/1024).toFixed(2)} MB`);
