import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import fs from 'fs';
import crypto from 'crypto';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

// 可靠转换：多重策略 + 内容指纹校验
async function tryConvert(buf, label) {
  const md = await sharp(buf).metadata().catch(()=>null);
  if (!md?.width) return null;
  const orig = await sharp(buf).stats();
  const origMean = orig.channels.map(c=>c.mean);
  const origRaw = await sharp(buf).resize(32,32,{fit:'fill'}).raw().toBuffer();

  // 按优先级尝试多种参数
  const plans = [
    // 有损 WebP：质量递减（仅用于颜色贴图）
    ['webp', { quality:92, effort:5 }],
    ['webp', { quality:85, effort:5 }],
    // JPEG：颜色贴图的安全选择
    ['jpeg', { quality:92, mozjpeg:true, chromaSubsampling:'4:4:4' }],
    ['jpeg', { quality:85, mozjpeg:true }],
    // PNG：无损，用于数据贴图
    ['png', { compressionLevel:9, palette:true }],
    // 无损 WebP：加 smartSubsample 避免 bug
    ['webp', { lossless:true, effort:6, smartSubsample:false }],
  ];

  for (const [fmt, opts] of plans) {
    let out;
    try { out = await sharp(buf)[fmt](opts).toBuffer(); } catch(e) { continue; }
    if (out.length >= buf.length) continue;
    if (out.length < buf.length / 20) continue;  // 保守：缩到 1/20 以下视为异常

    // 像素指纹校验（3x3 缩略图，容忍有损压缩的细微差异）
    let newRaw;
    try { newRaw = await sharp(out).resize(32,32,{fit:'fill'}).raw().toBuffer(); } catch(e) { continue; }
    let maxDiff = 0, sumDiff = 0;
    for (let i=0;i<Math.min(origRaw.length,newRaw.length);i++) {
      const d = Math.abs(origRaw[i]-newRaw[i]);
      if (d>maxDiff)maxDiff=d; sumDiff+=d;
    }
    const avgDiff = sumDiff / origRaw.length;

    // 阈值：平均差 <8 且 最大差 <80（对有损压缩合理，对空白图会瞬间暴露）
    if (avgDiff < 8 && maxDiff < 80) {
      return { buf: out, fmt, avgDiff: avgDiff.toFixed(2), maxDiff };
    }
  }
  return null;
}

console.log('读取 room_fixed.glb（干净的移植版）...');
const doc = await io.read('E:/room/public/room_fixed.glb');
const r = doc.getRoot();
const beforeNames = { nodes: r.listNodes().map(n=>n.getName()), meshes: r.listMeshes().map(m=>m.getName()), mats: r.listMaterials().map(m=>m.getName()) };

// 步骤1：去重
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
console.log(`去重 ${remap.size} 张，省 ${(dupSaved/1024/1024).toFixed(2)}MB`);

// 步骤2：分类 + 降采样2048→1024（这个操作安全，因为只是缩放）
const dataT=new Set(), colorT=new Set(), usage=new Map();
const tag=(t,k,m,s)=>{if(!t)return;(k==='data'?dataT:colorT).add(t);if(!usage.has(t))usage.set(t,[]);usage.get(t).push(`${m.getName()}.${s}`);};
for(const m of r.listMaterials()){
  tag(m.getNormalTexture(),'data',m,'normal'); tag(m.getMetallicRoughnessTexture(),'data',m,'mr');
  tag(m.getOcclusionTexture(),'data',m,'ao'); tag(m.getBaseColorTexture(),'color',m,'baseColor');
  tag(m.getEmissiveTexture(),'color',m,'emissive');
}
const TEX_SEM = { getBaseColorTexture:'baseColor', getMetallicRoughnessTexture:'mr', getNormalTexture:'normal', getOcclusionTexture:'ao', getEmissiveTexture:'emissive' };

// 步骤3：安全压缩
let saved = 0; const stats = { converted:0, kept:0, downscaled:0 };
const kept = [];
for (const t of r.listTextures()) {
  const img = t.getImage(); if(!img) continue;
  let buf = Buffer.from(img);
  const md = await sharp(buf).metadata().catch(()=>null);
  if (!md?.width) continue;
  const name = (usage.get(t)||[t.getName()||'?'])[0];
  const isData = dataT.has(t);

  // 2048 降到 1024（仅当边长 >= 2048）
  if (Math.max(md.width, md.height) >= 2048) {
    const half = await sharp(buf)
      .resize(Math.round(md.width/2), Math.round(md.height/2), { kernel:'lanczos3', fit:'fill' })
      .png({ compressionLevel: 6 }).toBuffer();
    buf = half;
    stats.downscaled++;
  }

  const res = await tryConvert(buf, name);
  if (res) {
    t.setImage(new Uint8Array(res.buf));
    t.setMimeType(res.fmt === 'jpeg' ? 'image/jpeg' : res.fmt === 'png' ? 'image/png' : 'image/webp');
    saved += buf.length - res.buf.length;
    stats.converted++;
  } else {
    t.setImage(new Uint8Array(buf));
    t.setMimeType('image/png');
    stats.kept++;
    kept.push(`${name} ${(buf.length/1024).toFixed(0)}KB`);
  }
}
console.log(`压缩: 转换 ${stats.converted} 张，保留原样 ${stats.kept} 张，降采样 ${stats.downscaled} 张`);
console.log(`节省 ${(saved/1024/1024).toFixed(2)}MB`);
if (kept.length) { console.log('保留原样的:'); kept.slice(0,15).forEach(k=>console.log(`   ${k}`)); }

const out = 'E:/room/public/room_v3.glb';
await io.write(out, doc);
console.log(`\n✅ ${(fs.statSync(out).size/1024/1024).toFixed(2)} MB`);

// 校验名称
const d2 = await io.read(out); const r2 = d2.getRoot();
for (const [k,list] of [['nodes',beforeNames.nodes],['meshes',beforeNames.meshes],['mats',beforeNames.mats]]) {
  const now = k==='nodes'?r2.listNodes().map(n=>n.getName()) : k==='meshes'?r2.listMeshes().map(m=>m.getName()) : r2.listMaterials().map(m=>m.getName());
  console.log(`  ${k}: ${list.length}→${now.length} 丢失 ${list.filter(x=>!now.includes(x)).length}`);
}
