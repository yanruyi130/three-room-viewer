import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { KHRDracoMeshCompression } from '@gltf-transform/extensions';
import { textureCompress } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const SLOTS = ['getBaseColorTexture','getMetallicRoughnessTexture','getNormalTexture','getOcclusionTexture','getEmissiveTexture'];

console.log('读取移植后文件...');
const doc = await io.read('E:/room/public/room_fixed.glb');
const root = doc.getRoot();

// ★ 核心：给每张纹理打标记 —— 是否作为法线/数据贴图使用（必须无损）
const dataTextures = new Set(); // 法线+金属度+粗糙度+AO = 数据贴图，必须无损
const colorTextures = new Set();

for (const mat of root.listMaterials()) {
  const n = mat.getNormalTexture(); if (n) dataTextures.add(n);
  const mr = mat.getMetallicRoughnessTexture(); if (mr) dataTextures.add(mr);
  const ao = mat.getOcclusionTexture(); if (ao) dataTextures.add(ao);
  const bc = mat.getBaseColorTexture(); if (bc) colorTextures.add(bc);
  const em = mat.getEmissiveTexture(); if (em) colorTextures.add(em);
}

// 同时出现在两边的（如 Screen 的 baseColor 兼 emissive）→ 优先无损
const both = new Set([...colorTextures].filter(t => dataTextures.has(t)));
console.log(`数据贴图(需无损): ${dataTextures.size}   颜色贴图: ${colorTextures.size}   重叠: ${both.size}`);

// 先算一遍体积
let beforeData = 0, beforeColor = 0;
for (const t of dataTextures) beforeData += t.getImage()?.byteLength || 0;
for (const t of colorTextures) if (!dataTextures.has(t)) beforeColor += t.getImage()?.byteLength || 0;
console.log(`移植后体积: 数据贴图 ${(beforeData/1024/1024).toFixed(2)}MB + 颜色贴图 ${(beforeColor/1024/1024).toFixed(2)}MB`);

// 用 sharp 逐张处理（更可控）
// sharp 已在顶部 import
let saved = 0;
const stats = { losslessData: 0, colorJPEG: 0, colorWebP: 0, untouched: 0 };

for (const tex of root.listTextures()) {
  const img = tex.getImage();
  if (!img) continue;
  const buf = Buffer.from(img);
  const md = await sharp(buf).metadata().catch(()=>null);
  if (!md || !md.width) continue;

  const isData = dataTextures.has(tex);
  const isColorOnly = colorTextures.has(tex) && !dataTextures.has(tex);

  try {
    if (isData) {
      // 数据贴图：无损 WebP，保持 8bit 灰度/RGB 不丢失数值
      const out = await sharp(buf)
        .webp({ lossless: true, effort: 4, nearLossless: false })
        .toBuffer();
      if (out.length < buf.length) { tex.setImage(new Uint8Array(out)); tex.setMimeType('image/webp'); saved += buf.length - out.length; }
      stats.losslessData++;
    } else if (isColorOnly) {
      // 颜色贴图：优先用原始 JPEG（如果本来是小体积），否则高质量 WebP
      let out;
      if (buf.length < 120*1024 && (md.format === 'jpeg' || md.format === 'png')) {
        // 小图：转无损 WebP 反而更省
        out = await sharp(buf).webp({ lossless: true, effort: 4 }).toBuffer();
        if (out.length >= buf.length) {
          out = await sharp(buf).webp({ quality: 92, effort: 5, smartSubsample: true }).toBuffer();
        }
      } else {
        out = await sharp(buf).webp({ quality: 90, effort: 5, smartSubsample: true }).toBuffer();
      }
      if (out.length < buf.length) { tex.setImage(new Uint8Array(out)); tex.setMimeType('image/webp'); saved += buf.length - out.length; }
      stats.colorWebP++;
    } else {
      // 未引用：无损 WebP
      const out = await sharp(buf).webp({ lossless: true, effort: 4 }).toBuffer();
      if (out.length < buf.length) { tex.setImage(new Uint8Array(out)); tex.setMimeType('image/webp'); saved += buf.length - out.length; }
      stats.untouched++;
    }
  } catch (e) {
    console.log(`  ⚠ ${tex.getName()}: ${e.message}`);
  }
}

console.log(`\n纹理压缩统计:`, stats);
console.log(`节省: ${(saved/1024/1024).toFixed(2)} MB`);

const out = 'E:/room/public/room_step1.glb';
await io.write(out, doc);
console.log(`\n✅ 阶段1输出: ${out}  ${(fs.statSync(out).size/1024/1024).toFixed(2)} MB`);
