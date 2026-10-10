import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const TEX = [['baseColor','getBaseColorTexture','getBaseColorTextureInfo'],['mr','getMetallicRoughnessTexture','getMetallicRoughnessTextureInfo'],['normal','getNormalTexture','getNormalTextureInfo'],['ao','getOcclusionTexture','getOcclusionTextureInfo']];

async function body(path, label) {
  const doc = await io.read(path);
  const r = doc.getRoot();
  console.log(`\n${'═'.repeat(70)}\n【${label}】\n${'═'.repeat(70)}`);
  for (const node of r.listNodes()) {
    if (!/^body$/i.test(node.getName())) continue;
    const mesh = node.getMesh();
    console.log(`节点 "body" → mesh "${mesh?.getName()}"`);
    for (const prim of mesh.listPrimitives()) {
      const m = prim.getMaterial(); if(!m) continue;
      const uvs = prim.listSemantics().filter(s=>s.startsWith('TEXCOORD'));
      console.log(`\n  材质 "${m.getName()}"  图元UV=[${uvs.join(', ')}] 顶点=${prim.getAttribute('POSITION').getCount()}`);
      const bc = m.getBaseColorFactor();
      console.log(`    baseColorFactor=[${bc.map(v=>v.toFixed(3)).join(', ')}] metal=${m.getMetallicFactor().toFixed(3)} rough=${m.getRoughnessFactor().toFixed(3)}`);
      for (const [slot,g,gi] of TEX) {
        const t=m[g](); if(!t) continue;
        const img=t.getImage();
        const md=await sharp(Buffer.from(img)).metadata().catch(()=>({}));
        const tc=m[gi]()?.getTexCoord?.() ?? 0;
        const ok = uvs.includes(`TEXCOORD_${tc}`);
        console.log(`    ${slot.padEnd(10)} ${(img.byteLength/1024).toFixed(1).padStart(7)}KB ${md.width}x${md.height} ${String(md.format).padEnd(4)} texCoord=${tc} ${ok?'✓':'✗ 错配!'}`);
      }
    }
  }
}

await body('E:/blender材料/room_原版.glb','原版（基准）');
await body('E:/room/public/room.glb','当前部署版');
