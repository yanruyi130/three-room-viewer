import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

for (const [p, l] of [['E:/room/public/room_slim.glb','room_slim'],['E:/room/public/room_draco.glb','room_draco']]) {
  const doc = await io.read(p);
  const r = doc.getRoot();
  console.log(`\n【${l}】${(fs.statSync(p).size/1024/1024).toFixed(2)}MB`);
  console.log(`  扩展: ${r.listExtensionsUsed().map(e=>e.extensionName).join(', ')||'无'}`);
  
  // 按语义分组统计 accessor
  const groups = { POSITION:0, NORMAL:0, TEXCOORD:0, TANGENT:0, COLOR:0, indices:0, other:0 };
  let total = 0;
  for (const mesh of r.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const idx = prim.getIndices();
      if (idx) { const b = idx.getArray()?.byteLength||0; groups.indices+=b; total+=b; }
      for (const sem of prim.listSemantics()) {
        const acc = prim.getAttribute(sem);
        const b = acc.getArray()?.byteLength||0;
        total += b;
        if (sem === 'POSITION') groups.POSITION+=b;
        else if (sem === 'NORMAL') groups.NORMAL+=b;
        else if (sem.startsWith('TEXCOORD')) groups.TEXCOORD+=b;
        else if (sem === 'TANGENT') groups.TANGENT+=b;
        else if (sem.startsWith('COLOR')) groups.COLOR+=b;
        else groups.other+=b;
      }
    }
  }
  console.log(`  几何总字节 ${(total/1024/1024).toFixed(2)}MB`);
  for (const [k,v] of Object.entries(groups)) if (v) console.log(`     ${k.padEnd(10)} ${(v/1024/1024).toFixed(2)} MB  (${(v/total*100).toFixed(0)}%)`);
  
  // 顶点属性格式
  const comp = {};
  for (const mesh of r.listMeshes()) for (const prim of mesh.listPrimitives()) {
    for (const sem of prim.listSemantics()) {
      const a = prim.getAttribute(sem);
      const key = `${sem}:${a.getComponentType()}`;
      comp[key] = (comp[key]||0)+1;
    }
  }
  console.log(`  属性格式: ${Object.entries(comp).map(([k,v])=>`${k}×${v}`).join(', ')}`);
  
  let texTotal=0; for(const t of r.listTextures()) texTotal += t.getImage()?.byteLength||0;
  console.log(`  纹理总字节 ${(texTotal/1024/1024).toFixed(2)}MB (${r.listTextures().length} 张)`);
}
