import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

// 所有历史文件里 material.001 的状态
const FILES = [
  ['E:/blender材料/room_原版.glb','原版 9/27 (62MB)'],
  ['E:/blender材料/room.glb','blender材料/room.glb 9/28 (39MB)'],
  ['E:/blender加工/room.glb','我的安全压缩 5.6MB'],
  ['E:/room/public/room_备份_你导出的版本.glb','你导出的 26MB'],
  ['E:/room/public/room_fix.glb','最新修复版'],
];

console.log('══ material.001（cover 主体）在各版本的状态 ══');
for (const [p, label] of FILES) {
  try {
    const doc = await io.read(p);
    let found = false;
    for (const m of doc.getRoot().listMaterials()) {
      const n = m.getName();
      if (n !== 'material.001' && n !== 'Material.001' && n !== 'material') continue;
      const bc = m.getBaseColorFactor();
      const bcTex = m.getBaseColorTexture();
      console.log(`\n【${label}】材质 "${n}"`);
      console.log(`   baseColorFactor=[${bc.map(v=>v.toFixed(3)).join(', ')}]  metal=${m.getMetallicFactor().toFixed(3)} rough=${m.getRoughnessFactor().toFixed(3)}`);
      console.log(`   baseColor贴图: ${bcTex ? '有' : '无'}`);
      for (const [slot, g] of [['base','getBaseColorTexture'],['mr','getMetallicRoughnessTexture'],['nor','getNormalTexture'],['ao','getOcclusionTexture']]) {
        const t = m[g](); if (!t) continue;
        const img = t.getImage();
        console.log(`     ${slot}: ${(img.byteLength/1024).toFixed(1)}KB`);
      }
      found = true;
    }
    if (!found) console.log(`\n【${label}】无 material.001 / Material.001 / material`);
  } catch(e) { console.log(`\n【${label}】读取失败: ${e.message}`); }
}

// 各版本里 cover 节点用的材质
console.log('\n\n══ "cover" 节点在各版本用的材质 ══');
for (const [p, label] of FILES) {
  try {
    const doc = await io.read(p);
    for (const node of doc.getRoot().listNodes()) {
      if (!/^cover$/i.test(node.getName())) continue;
      const mesh = node.getMesh();
      const mats = mesh ? mesh.listPrimitives().map(pr=>pr.getMaterial()?.getName()||'(无)') : [];
      console.log(`【${label.padEnd(30)}】mesh="${mesh?.getName()}"  材质=[${mats.join(', ')}]  图元数=${mesh?.listPrimitives().length}`);
    }
  } catch(e) {}
}
