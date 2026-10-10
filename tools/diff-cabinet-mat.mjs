import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const FILES = [
  ['E:/blender材料/room_原版.glb','原版 9/27'],
  ['E:/blender加工/room.glb','我的安全压缩 5.6MB'],
  ['E:/room/public/room.glb','你导出的 24.95MB'],
  ['E:/room/public/room_v3.glb','v3 新做的 10.17MB'],
];

for (const name of ['Metal_Textured_white','Metal_Textured_blue.001']) {
  console.log(`\n${'='.repeat(74)}\n材质: ${name}\n${'='.repeat(74)}`);
  for (const [path, label] of FILES) {
    const doc = await io.read(path);
    for (const m of doc.getRoot().listMaterials()) {
      if (m.getName() !== name) continue;
      const bc = m.getBaseColorFactor();
      const parts = [];
      for (const [slot, g] of [['base','getBaseColorTexture'],['mr','getMetallicRoughnessTexture'],['nor','getNormalTexture'],['ao','getOcclusionTexture'],['emi','getEmissiveTexture']]) {
        const t = m[g](); if (!t) { parts.push(`${slot}:无`); continue; }
        const img = t.getImage();
        const md = await sharp(Buffer.from(img)).metadata().catch(()=>({}));
        parts.push(`${slot}:${(img.byteLength/1024).toFixed(1)}KB/${md.width||'?'}x${md.height||'?'}/${md.format||'?'}`);
      }
      console.log(`【${label.padEnd(22)}】`);
      console.log(`   baseColorFactor=[${bc.map(v=>v.toFixed(3)).join(', ')}] metal=${m.getMetallicFactor().toFixed(3)} rough=${m.getRoughnessFactor().toFixed(3)}`);
      console.log(`   ${parts.join('  ')}`);
    }
  }
}

// 检查 Object_35 节点是否在两个文件里都存在
console.log(`\n${'='.repeat(74)}\nObject_35 / Object_19.001 存在性\n${'='.repeat(74)}`);
for (const [path, label] of FILES) {
  const doc = await io.read(path);
  const r = doc.getRoot();
  const nodes = r.listNodes().map(n=>n.getName()).filter(n=>/Object_35|Object_19/i.test(n));
  const meshes = r.listMeshes().map(m=>m.getName()).filter(n=>/Object_19/i.test(n));
  console.log(`【${label.padEnd(22)}】节点: ${nodes.join(', ')||'无'}   网格: ${meshes.join(', ')||'无'}`);
}
