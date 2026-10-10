import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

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

async function collect(path) {
  const doc = await io.read(path);
  const root = doc.getRoot();
  const map = new Map(); // "matName.slot" -> {bytes, w, h, fmt}
  for (const mat of root.listMaterials()) {
    for (const slot of SLOTS) {
      const tex = GET[slot](mat);
      if (!tex) continue;
      const img = tex.getImage();
      if (!img) continue;
      let w=0,h=0,fmt='?';
      try { const md = await sharp(Buffer.from(img)).metadata(); w=md.width; h=md.height; fmt=md.format; } catch(e){ fmt='ERR'; }
      map.set(`${mat.getName()}.${slot}`, { bytes: img.byteLength, w, h, fmt });
    }
  }
  return map;
}

const cur = await collect('E:/room/public/room.glb');
const org = await collect('E:/blender材料/room_原版.glb');

console.log(`当前文件贴图槽: ${cur.size}   原始文件贴图槽: ${org.size}\n`);

const matched = [], missing = [], added = [];
for (const [k, c] of cur) {
  const o = org.get(k);
  if (!o) { missing.push({ k, c }); continue; }
  matched.push({ k, c, o, ratio: o.bytes / c.bytes });
}
for (const [k, o] of org) if (!cur.has(k)) added.push({ k, o });

console.log(`✅ 能按【材质名.槽位】精确匹配: ${matched.length} 个`);
console.log(`❌ 当前文件有、原始文件没有: ${missing.length} 个`);
console.log(`➕ 原始文件有、当前文件没有: ${added.length} 个`);

console.log('\n【严重损坏的槽（当前 < 1KB 而原始正常）】');
matched.filter(m=>m.c.bytes < 1024 && m.o.bytes > 1024)
  .sort((a,b)=>b.ratio-a.ratio)
  .forEach(m => console.log(`   ${m.k.padEnd(46)} ${(m.c.bytes/1024).toFixed(1)}KB → ${(m.o.bytes/1024).toFixed(0)}KB  需还原`));

console.log('\n【尺寸被改变的槽】');
matched.filter(m=>m.c.w && m.o.w && (m.c.w!==m.o.w || m.c.h!==m.o.h))
  .forEach(m => console.log(`   ${m.k.padEnd(46)} ${m.c.w}x${m.c.h} → ${m.o.w}x${m.o.h}`));

console.log('\n【当前有但原始没有（无法还原）】');
missing.forEach(m => console.log(`   ${m.k.padEnd(46)} ${(m.c.bytes/1024).toFixed(1)}KB ${m.c.w}x${m.c.h} ${m.c.fmt}`));

console.log('\n【原始有但当前没有（当前缺失的贴图）】');
added.forEach(m => console.log(`   ${m.k.padEnd(46)} ${(m.o.bytes/1024).toFixed(1)}KB ${m.o.w}x${m.o.h} ${m.o.fmt}`));
