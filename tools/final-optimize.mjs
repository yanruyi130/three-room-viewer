import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRDracoMeshCompression } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import crypto from 'crypto';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

console.log('读取 room_slim.glb ...');
const doc = await io.read('E:/room/public/room_slim.glb');
const root = doc.getRoot();

// ====== 记录所有名称，用于最后比对 ======
const before = {
  nodes: root.listNodes().map(n=>n.getName()),
  meshes: root.listMeshes().map(m=>m.getName()),
  materials: root.listMaterials().map(m=>m.getName()),
};

// ====== lambert1.normal 单独降级（2677KB 异常大）======
const dataT=new Set(), colorT=new Set();
for (const mat of root.listMaterials()) {
  const n=mat.getNormalTexture(); if(n)dataT.add(n);
  const mr=mat.getMetallicRoughnessTexture(); if(mr)dataT.add(mr);
  const ao=mat.getOcclusionTexture(); if(ao)dataT.add(ao);
  const bc=mat.getBaseColorTexture(); if(bc)colorT.add(bc);
  const em=mat.getEmissiveTexture(); if(em)colorT.add(em);
}
// 找 lambert1.normal 对应的纹理（最大那张 DATA）
let biggest=null;
for (const t of dataT) { const s=t.getImage()?.byteLength||0; if(!biggest||s>biggest.s) biggest={t,s}; }
if (biggest && biggest.s > 2*1024*1024) {
  const buf = Buffer.from(biggest.t.getImage());
  const md = await sharp(buf).metadata();
  console.log(`最大数据贴图: ${(biggest.s/1024).toFixed(0)}KB ${md.width}x${md.height}`);
  // 尝试近无损（nearLossless）—— 视觉几乎无差异，体积大幅下降
  const nl = await sharp(buf).webp({ nearLossless: true, quality: 85, effort: 5 }).toBuffer();
  console.log(`  近无损: ${(nl.length/1024).toFixed(0)}KB`);
  if (nl.length < biggest.s * 0.8) {
    biggest.t.setImage(new Uint8Array(nl));
    biggest.t.setMimeType('image/webp');
    console.log(`  ✓ 采用近无损，省 ${((biggest.s-nl.length)/1024/1024).toFixed(2)} MB`);
  }
}

// ====== Draco 压缩几何（保留所有名称与结构）======
const dracoExt = doc.createExtension(KHRDracoMeshCompression)
  .setRequired(true)
  .setEncoderOptions({
    method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER,
    encodeSpeed: 0,     // 0 = 最慢 = 最小体积
    decodeSpeed: 5,
  });

for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    dracoExt.createPrimitive(prim);
  }
}
console.log('Draco 编码完成');

const out = 'E:/room/public/room_final.glb';
await io.write(out, doc);
const st = fs.statSync(out);
console.log(`\n✅ 输出: ${out}  ${(st.size/1024/1024).toFixed(2)} MB`);

// ====== 名称完整性校验 ======
const doc2 = await io.read(out);
const r2 = doc2.getRoot();
const after = {
  nodes: r2.listNodes().map(n=>n.getName()),
  meshes: r2.listMeshes().map(m=>m.getName()),
  materials: r2.listMaterials().map(m=>m.getName()),
};
console.log('\n===== 名称完整性 =====');
for (const k of ['nodes','meshes','materials']) {
  const b = before[k], a = after[k];
  const miss = b.filter(x => !a.includes(x));
  console.log(`  ${k}: ${b.length} → ${a.length}   丢失: ${miss.length ? miss.join(', ') : '无 ✓'}`);
}
console.log(`  扩展: ${r2.listExtensionsUsed().map(e=>e.extensionName).join(', ')}`);
console.log(`  几何 accessor 总字节: ${(r2.listAccessors().reduce((s,a)=>s+(a.getArray()?.byteLength||0),0)/1024/1024).toFixed(2)} MB`);
