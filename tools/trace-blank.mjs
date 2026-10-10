import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

// 逐阶段追踪 BASE.normal 这张图的字节数
const stages = [
  ['room_fixed.glb','移植后'],
  ['room_slim.glb','去重+降采样后'],
  ['room_uvclean.glb','UV清理后'],
  ['room_opt.glb','最终'],
];

for (const [f, label] of stages) {
  try {
    const doc = await io.read(`E:/room/public/${f}`);
    const r = doc.getRoot();
    const parts = [];
    for (const m of r.listMaterials()) {
      if (!['BASE','Metal_Textured_blue.001','Metal_Textured_white'].includes(m.getName())) continue;
      const n = m.getNormalTexture();
      const bc = m.getBaseColorTexture();
      const nb = n?.getImage()?.byteLength ?? -1;
      const bb = bc?.getImage()?.byteLength ?? -1;
      parts.push(`${m.getName()}(nor=${nb<0?'无':(nb/1024).toFixed(1)+'KB'}, base=${bb<0?'无':(bb/1024).toFixed(1)+'KB'})`);
    }
    console.log(`【${label}】${f}`);
    parts.forEach(p=>console.log(`   ${p}`));
  } catch(e) { console.log(`【${label}】读取失败: ${e.message}`); }
}

// 检查最终文件里所有 <2KB 的图，看它们指向哪个材质
console.log('\n最终文件中所有 <2KB 的图及其归属:');
const doc = await io.read('E:/room/public/room_opt.glb');
const r = doc.getRoot();
const map = new Map();
for (const m of r.listMaterials()) {
  for (const [slot, fn] of [['baseColor',x=>x.getBaseColorTexture()],['mr',x=>x.getMetallicRoughnessTexture()],['normal',x=>x.getNormalTexture()],['ao',x=>x.getOcclusionTexture()]]) {
    const t = fn(m); if(!t)continue;
    if(!map.has(t)) map.set(t,[]);
    map.get(t).push(`${m.getName()}.${slot}`);
  }
}
for (const t of r.listTextures()) {
  const img = t.getImage(); if(!img || img.byteLength >= 2048) continue;
  const md = await sharp(Buffer.from(img)).metadata().catch(()=>({}));
  console.log(`  ${(img.byteLength/1024).toFixed(1)}KB ${md.width}x${md.height} ${md.format} → ${(map.get(t)||['(未引用)']).join(', ')}`);
}
