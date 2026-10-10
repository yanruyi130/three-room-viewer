import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const TEX=[['base','getBaseColorTexture','getBaseColorTextureInfo'],['mr','getMetallicRoughnessTexture','getMetallicRoughnessTextureInfo'],['nor','getNormalTexture','getNormalTextureInfo'],['ao','getOcclusionTexture','getOcclusionTextureInfo']];

async function scan(path, label) {
  const doc = await io.read(path);
  const r = doc.getRoot();
  console.log(`\n${'═'.repeat(78)}\n【${label}】${path}\n${'═'.repeat(78)}`);

  // cabinet 节点
  for (const node of r.listNodes()) {
    const n = node.getName();
    if (!/^cabinet/i.test(n)) continue;
    const mesh = node.getMesh();
    console.log(`\n节点 "${n}" → mesh "${mesh?.getName()}"  图元数=${mesh?.listPrimitives().length}`);
    for (const prim of mesh.listPrimitives()) {
      const m = prim.getMaterial(); if(!m) continue;
      const uvs = prim.listSemantics().filter(s=>s.startsWith('TEXCOORD'));
      const bc = m.getBaseColorFactor();
      let line = `  [${m.getName()}] uv=[${uvs.join(',')}] bc=[${bc.map(v=>v.toFixed(2)).join(',')}] m=${m.getMetallicFactor().toFixed(3)} r=${m.getRoughnessFactor().toFixed(3)}`;
      console.log(line);
      for(const [s,g,gi] of TEX){
        const t=m[g](); if(!t)continue;
        const img=t.getImage(); const md=await sharp(Buffer.from(img)).metadata().catch(()=>({}));
        const tc=m[gi]()?.getTexCoord?.()??0;
        const ok=uvs.includes(`TEXCOORD_${tc}`);
        console.log(`      ${s.padEnd(5)} ${(img.byteLength/1024).toFixed(1).padStart(6)}KB ${md.width}x${md.height} tc=${tc} ${ok?'✓':'✗错配'}`);
      }
    }
  }

  // cover / body
  for (const node of r.listNodes()) {
    const n = node.getName();
    if (!/^(cover|body)$/i.test(n)) continue;
    const mesh = node.getMesh();
    console.log(`\n节点 "${n}" → mesh "${mesh?.getName()}"  顶点=${mesh?.listPrimitives().reduce((s,p)=>s+(p.getAttribute('POSITION')?.getCount()||0),0)}`);
    for (const prim of mesh.listPrimitives()) {
      const m = prim.getMaterial(); if(!m) continue;
      const uvs = prim.listSemantics().filter(s=>s.startsWith('TEXCOORD'));
      console.log(`  材质 "${m.getName()}" uv=[${uvs.join(',')}] 顶点=${prim.getAttribute('POSITION')?.getCount()}`);
    }
  }
}

await scan('E:/blender材料/room_原版.glb','原版（干净基准 62MB）');
await scan('E:/room/public/room.glb','当前（你 12:48 导出 8.79MB）');
