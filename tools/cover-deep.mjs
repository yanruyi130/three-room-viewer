import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const TEX = [['baseColor','getBaseColorTexture','getBaseColorTextureInfo'],['mr','getMetallicRoughnessTexture','getMetallicRoughnessTextureInfo'],['normal','getNormalTexture','getNormalTextureInfo'],['ao','getOcclusionTexture','getOcclusionTextureInfo'],['emissive','getEmissiveTexture','getEmissiveTextureInfo']];

async function scan(path, label, filter) {
  const doc = await io.read(path);
  const r = doc.getRoot();
  console.log(`\n${'='.repeat(80)}\n【${label}】\n${'='.repeat(80)}`);
  const seen = new Set();
  for (const node of r.listNodes()) {
    const n = node.getName();
    if (!filter.test(n)) continue;
    const mesh = node.getMesh();
    console.log(`\n节点 "${n}"  →  mesh "${mesh?.getName()||'(无)'}"`);
    if (!mesh) continue;
    for (const prim of mesh.listPrimitives()) {
      const m = prim.getMaterial();
      if (!m) { console.log('   (无材质)'); continue; }
      console.log(`  材质 "${m.getName()}"`);
      const bc = m.getBaseColorFactor();
      console.log(`    baseColorFactor=[${bc.map(v=>v.toFixed(3)).join(', ')}]  metal=${m.getMetallicFactor().toFixed(4)} rough=${m.getRoughnessFactor().toFixed(4)}`);
      console.log(`    双面=${m.getDoubleSided()}  alphaMode=${m.getAlphaMode()}`);
      for (const [slot, g, gi] of TEX) {
        const t = m[g](); if (!t) continue;
        const img = t.getImage();
        const md = await sharp(Buffer.from(img)).metadata().catch(()=>({}));
        const info = m[gi]();
        const tc = info?.getTexCoord?.() ?? 0;
        const tr = info?.getExtension?.('KHR_texture_transform');
        let trStr = '';
        if (tr) trStr = ` TFT[scale=${tr.getScale().map(v=>v.toFixed(2))} offset=${tr.getOffset().map(v=>v.toFixed(2))}]`;
        console.log(`    ${slot.padEnd(9)} ${(img.byteLength/1024).toFixed(1).padStart(7)}KB ${String(md.width)+'x'+md.height} ${String(md.format).padEnd(5)} texCoord=${tc}${trStr}`);
      }
      // 顶点属性语义
      const sem = prim.listSemantics();
      console.log(`    图元属性: ${sem.join(', ')}`);
      console.log(`    顶点数: ${prim.getAttribute('POSITION')?.getCount()||0}`);
    }
  }
}

const F = /cover|body/i;
await scan('E:/blender材料/room_原版.glb','原版（干净源）', F);
await scan('E:/room/public/room.glb','当前部署的新版', F);
