import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import crypto from 'crypto';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

console.log('读取 room_fixed.glb ...');
const doc = await io.read('E:/room/public/room_fixed.glb');
const root = doc.getRoot();

// ---------- 步骤1：按内容哈希去重 ----------
const hashMap = new Map(); // hash -> 保留的 texture
const remap = new Map();   // 重复 texture -> 保留的 texture
let dupSaved = 0;
for (const tex of root.listTextures()) {
  const img = tex.getImage();
  if (!img) continue;
  const h = crypto.createHash('sha1').update(Buffer.from(img)).digest('hex');
  if (hashMap.has(h)) {
    remap.set(tex, hashMap.get(h));
    dupSaved += img.byteLength;
  } else {
    hashMap.set(h, tex);
  }
}

// 把引用重定向到保留的那张
const SLOTSET = [
  ['getBaseColorTexture','setBaseColorTexture'],
  ['getMetallicRoughnessTexture','setMetallicRoughnessTexture'],
  ['getNormalTexture','setNormalTexture'],
  ['getOcclusionTexture','setOcclusionTexture'],
  ['getEmissiveTexture','setEmissiveTexture'],
];
let redirected = 0;
for (const mat of root.listMaterials()) {
  for (const [get, set] of SLOTSET) {
    const t = mat[get]();
    if (t && remap.has(t)) { mat[set](remap.get(t)); redirected++; }
  }
}
// 删除已无引用的重复纹理
for (const [dup] of remap) dup.dispose();
console.log(`去重: ${remap.size} 张重复纹理，重定向 ${redirected} 处引用，省 ${(dupSaved/1024/1024).toFixed(2)} MB`);

// ---------- 步骤2：收集使用类型 ----------
const dataT = new Set(), colorT = new Set();
for (const mat of root.listMaterials()) {
  const n=mat.getNormalTexture(); if(n) dataT.add(n);
  const mr=mat.getMetallicRoughnessTexture(); if(mr) dataT.add(mr);
  const ao=mat.getOcclusionTexture(); if(ao) dataT.add(ao);
  const bc=mat.getBaseColorTexture(); if(bc) colorT.add(bc);
  const em=mat.getEmissiveTexture(); if(em) colorT.add(em);
}

// ---------- 步骤3：逐张处理 ----------
// 规则：
//  2048x2048 → 缩到 1024x1024（数据贴图用无损，颜色贴图用 q92）
//  法线贴图 : 无损 WebP
//  其他数据 : 无损 WebP
//  颜色贴图 : q90 WebP
const stats = { downscaled: 0, dataLossless: 0, colorQ: 0, skipped: 0, noGain: 0 };
let saved = 0;

for (const tex of root.listTextures()) {
  const img = tex.getImage();
  if (!img) continue;
  const buf = Buffer.from(img);
  const md = await sharp(buf).metadata().catch(()=>null);
  if (!md || !md.width) continue;

  const isData = dataT.has(tex);
  const isColor = colorT.has(tex) && !dataT.has(tex);

  try {
    let pipe = sharp(buf);
    let resized = false;
    // 2048 长的边缩到 1024
    if (Math.max(md.width, md.height) >= 2048) {
      const nw = Math.round(md.width/2), nh = Math.round(md.height/2);
      pipe = pipe.resize(nw, nh, { kernel: 'lanczos3', fit: 'fill' });
      resized = true;
    }

    let out;
    if (isData) {
      out = await pipe.webp({ lossless: true, effort: 5 }).toBuffer();
    } else if (isColor) {
      out = await pipe.webp({ quality: 90, effort: 5, smartSubsample: true }).toBuffer();
    } else {
      out = await pipe.webp({ lossless: true, effort: 4 }).toBuffer();
    }

    if (out.length < buf.length) {
      tex.setImage(new Uint8Array(out));
      tex.setMimeType('image/webp');
      saved += buf.length - out.length;
      if (resized) stats.downscaled++;
      if (isData) stats.dataLossless++;
      else if (isColor) stats.colorQ++;
      else stats.skipped++;
    } else {
      stats.noGain++;
    }
  } catch (e) {
    console.log(`  ⚠ ${tex.getName()}: ${e.message}`);
  }
}

console.log('\n处理统计:', stats);
console.log(`本轮节省: ${(saved/1024/1024).toFixed(2)} MB`);

const out = 'E:/room/public/room_slim.glb';
await io.write(out, doc);
const st = fs.statSync(out);
console.log(`\n✅ 输出: ${out}  ${(st.size/1024/1024).toFixed(2)} MB`);
console.log(`   纹理数: ${root.listTextures().length}`);
