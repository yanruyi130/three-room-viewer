import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const doc = await io.read('E:/room/public/room_uvclean.glb');
const r = doc.getRoot();

const beforeNames = {
  nodes: r.listNodes().map(n=>n.getName()),
  meshes: r.listMeshes().map(m=>m.getName()),
  mats: r.listMaterials().map(m=>m.getName()),
};

const dataT=new Set(),colorT=new Set(),usage=new Map();
const tag=(t,k,m,s)=>{if(!t)return;(k==='data'?dataT:colorT).add(t);if(!usage.has(t))usage.set(t,[]);usage.get(t).push(`${m.getName()}.${s}`);};
for(const m of r.listMaterials()){
  tag(m.getNormalTexture(),'data',m,'normal'); tag(m.getMetallicRoughnessTexture(),'data',m,'mr');
  tag(m.getOcclusionTexture(),'data',m,'ao'); tag(m.getBaseColorTexture(),'color',m,'baseColor');
  tag(m.getEmissiveTexture(),'color',m,'emissive');
}

let saved = 0;
const acts = [];

for (const t of r.listTextures()) {
  const img = t.getImage(); if (!img) continue;
  const buf = Buffer.from(img);
  const md = await sharp(buf).metadata().catch(()=>null);
  if (!md?.width) continue;
  const isData = dataT.has(t);

  // 规则：法线/数据贴图中，>800KB 的 1024 图 → 降到 512 并近无损
  //      颜色贴图中，>400KB 的 → 降到 768 或 q88
  let out = null, note = '';
  const longEdge = Math.max(md.width, md.height);

  if (isData && buf.length > 700*1024 && longEdge >= 1024) {
    // 数据贴图降分辨率（法线在 512 视觉几乎无损）
    out = await sharp(buf)
      .resize(Math.round(md.width/2), Math.round(md.height/2), { kernel:'lanczos3', fit:'fill' })
      .webp({ nearLossless:true, quality:80, effort:5 })
      .toBuffer();
    note = `${md.width}x${md.height}→${Math.round(md.width/2)}x${Math.round(md.height/2)} 近无损`;
    acts.push(`${(buf.length/1024).toFixed(0)}KB→${(out.length/1024).toFixed(0)}KB  ${t.getName()||usage.get(t)?.[0]}  ${note}`);
  } else if (!isData && buf.length > 380*1024 && longEdge >= 1024) {
    out = await sharp(buf)
      .webp({ quality: 88, effort: 5, smartSubsample: true })
      .toBuffer();
    note = 'q88';
  }

  if (out && out.length < buf.length) {
    t.setImage(new Uint8Array(out));
    t.setMimeType('image/webp');
    saved += buf.length - out.length;
  }
}
console.log(`本轮节省: ${(saved/1024/1024).toFixed(2)} MB`);
acts.forEach(a=>console.log(`  ${a}`));

const out = 'E:/room/public/room_opt.glb';
await io.write(out, doc);
console.log(`\n✅ ${out}  ${(fs.statSync(out).size/1024/1024).toFixed(2)} MB`);

const d2 = await io.read(out); const r2 = d2.getRoot();
console.log('\n===== 名称完整性 =====');
for (const [k, list] of [['nodes',beforeNames.nodes],['meshes',beforeNames.meshes],['mats',beforeNames.mats]]) {
  const now = k==='nodes'?r2.listNodes().map(n=>n.getName()) : k==='meshes'?r2.listMeshes().map(m=>m.getName()) : r2.listMaterials().map(m=>m.getName());
  const miss = list.filter(x=>!now.includes(x));
  console.log(`  ${k}: ${list.length} → ${now.length}  丢失: ${miss.length?miss.join(', '):'无 ✓'}`);
}
