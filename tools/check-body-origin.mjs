import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

for (const [p, label] of [
  ['E:/blender材料/room_原版.glb','原版 62MB'],
  ['E:/room/public/room.glb','当前 8.79MB'],
]) {
  const doc = await io.read(p);
  const r = doc.getRoot();
  console.log(`\n【${label}】`);
  // body 节点用的所有材质的完整参数
  for (const node of r.listNodes()) {
    if (!/^body$/i.test(node.getName())) continue;
    const mesh = node.getMesh();
    console.log(`body 节点 → mesh "${mesh.getName()}"`);
    for (const prim of mesh.listPrimitives()) {
      const m = prim.getMaterial();
      const bc = m.getBaseColorFactor();
      console.log(`  材质 "${m.getName()}"`);
      console.log(`    baseColorFactor=[${bc.map(v=>v.toFixed(3))}]  metal=${m.getMetallicFactor().toFixed(4)}  rough=${m.getRoughnessFactor().toFixed(4)}`);
      const exts = m.listExtensions().map(e=>e.extensionName);
      if (exts.length) console.log(`    扩展: ${exts.join(', ')}`);
      for (const e of m.listExtensions()) {
        const n = e.extensionName;
        if (n==='KHR_materials_clearcoat') console.log(`      clearcoat=${e.getClearcoatFactor?.()}`);
        if (n==='KHR_materials_specular') console.log(`      specular=${e.getSpecularFactor?.()}`);
        if (n==='KHR_materials_ior') console.log(`      ior=${e.getIor?.()}`);
      }
      // 每个槽的贴图
      for (const [slot,g] of [['base','getBaseColorTexture'],['mr','getMetallicRoughnessTexture'],['nor','getNormalTexture'],['ao','getOcclusionTexture']]) {
        const t = m[g](); if(!t)continue;
        const img=t.getImage();
        console.log(`    ${slot}: ${(img.byteLength/1024).toFixed(1)}KB ${t.getMimeType()}`);
      }
    }
  }
}
