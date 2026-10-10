import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

// 带内容校验的安全转换
async function safeConvert(buf, opts, label) {
  const md = await sharp(buf).metadata().catch(()=>null);
  if (!md?.width) return null;
  const origStats = await sharp(buf).stats().catch(()=>null);
  const origMean = origStats?.channels?.map(c=>c.mean) || [];

  const out = await sharp(buf).webp(opts).toBuffer();
  if (out.length >= buf.length) return null;

  if (out.length < buf.length / 8) {
    console.log(`   ⛔ 拒绝: ${label} 体积骤降 ${(buf.length/1024).toFixed(1)}KB→${(out.length/1024).toFixed(2)}KB`);
    return null;
  }
  const newStats = await sharp(out).stats().catch(()=>null);
  const newMean = newStats?.channels?.map(c=>c.mean) || [];
  for (let i=0;i<Math.min(origMean.length,newMean.length);i++) {
    if (Math.abs(origMean[i]-newMean[i]) > 2) {
      console.log(`   ⛔ 拒绝: ${label} 通道${i}均值偏移 ${Math.abs(origMean[i]-newMean[i]).toFixed(1)}`);
      return null;
    }
  }
  return out;
}

console.log('从 room_fixed.glb 重新开始（跳过有问题的降采样步骤）...');
const doc = await io.read('E:/room/public/room_fixed.glb');
const r = doc.getRoot();

// 记录名称
const beforeNames = { nodes: r.listNodes().map(n=>n.getName()), meshes: r.listMeshes().map(m=>m.getName()), mats: r.listMaterials().map(m=>m.getName()) };

// --- 步骤1：按内容去重 ---
const crypto = await import('crypto');
const hashMap = new Map(), remap = new Map();
let dupSaved = 0;
for (const t of r.listTextures()) {
  const img = t.getImage(); if(!img)continue;
  const h = crypto.createHash('sha1').update(Buffer.from(img)).digest('hex');
  if (hashMap.has(h)) { remap.set(t, hashMap.get(h)); dupSaved += img.byteLength; }
  else hashMap.set(h, t);
}
const SLOTS = [['getBaseColorTexture','setBaseColorTexture'],['getMetallicRoughnessTexture','setMetallicRoughnessTexture'],['getNormalTexture','setNormalTexture'],['getOcclusionTexture','setOcclusionTexture'],['getEmissiveTexture','setEmissiveTexture']];
for (const m of r.listMaterials()) for (const [g,s] of SLOTS) { const t=m[g](); if(t&&remap.has(t)) m[s](remap.get(t)); }
for (const [d] of remap) d.dispose();
console.log(`去重: ${remap.size} 张，省 ${(dupSaved/1024/1024).toFixed(2)}MB`);

// --- 步骤2：分类 ---
const dataT=new Set(), colorT=new Set(), usage=new Map();
const tag=(t,k,m,s)=>{if(!t)return;(k==='data'?dataT:colorT).add(t);if(!usage.has(t))usage.set(t,[]);usage.get(t).push(`${m.getName()}.${s}`);};
for(const m of r.listMaterials()){
  tag(m.getNormalTexture(),'data',m,'normal'); tag(m.getMetallicRoughnessTexture(),'data',m,'mr');
  tag(m.getOcclusionTexture(),'data',m,'ao'); tag(m.getBaseColorTexture(),'color',m,'baseColor');
  tag(m.getEmissiveTexture(),'color',m,'emissive');
}

// --- 步骤3：安全压缩（数据贴图优先保持原始格式）---
let saved = 0; const stats = { dataOriginal:0, dataWebp:0, colorWebp:0, rejected:0, noGain:0 };
for (const t of r.listTextures()) {
  const img = t.getImage(); if(!img) continue;
  const buf = Buffer.from(img);
  const md = await sharp(buf).metadata().catch(()=>null);
  if (!md?.width) continue;
  const isData = dataT.has(t);
  const isColor = colorT.has(t) && !dataT.has(t);
  const name = (usage.get(t)||[t.getName()||'?'])[0];

  let out = null;
  if (isData) {
    // 数据贴图：先试无损 WebP（带校验），失败则保留原样
    out = await safeConvert(buf, { lossless:true, effort:5 }, `[DATA] ${name}`);
    if (out) { stats.dataWebp++; }
    else { stats.dataOriginal++; continue; }  // 保留原始格式，不做任何处理
  } else if (isColor) {
    out = await safeConvert(buf, { quality:90, effort:5, smartSubsample:true }, `[COLOR] ${name}`);
    if (!out) out = await safeConvert(buf, { lossless:true, effort:4 }, `[COLOR-LL] ${name}`);
    if (out) stats.colorWebp++; else { stats.noGain++; continue; }
  } else {
    out = await safeConvert(buf, { lossless:true, effort:4 }, `[UNUSED] ${name}`);
    if (!out) { stats.noGain++; continue; }
  }

  t.setImage(new Uint8Array(out));
  t.setMimeType('image/webp');
  saved += buf.length - out.length;
}
console.log(`压缩统计:`, stats);
console.log(`节省 ${(saved/1024/1024).toFixed(2)}MB`);

const out1 = 'E:/room/public/room_v2.glb';
await io.write(out1, doc);
console.log(`\n步骤1-3 输出: ${(fs.statSync(out1).size/1024/1024).toFixed(2)} MB`);
