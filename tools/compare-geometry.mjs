import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

async function geo(path, label) {
  const doc = await io.read(path);
  const root = doc.getRoot();
  let tris = 0, verts = 0, prims = 0, meshes = 0;
  const perMesh = [];
  for (const mesh of root.listMeshes()) {
    let mt = 0, mv = 0;
    for (const prim of mesh.listPrimitives()) {
      prims++;
      const idx = prim.getIndices();
      const pos = prim.getAttribute('POSITION');
      if (idx) mt += idx.getCount() / 3;
      else if (pos) mt += pos.getCount() / 3;
      if (pos) mv += pos.getCount();
    }
    tris += mt; verts += mv; meshes++;
    perMesh.push({ name: mesh.getName(), tris: Math.round(mt), verts: mv });
  }
  console.log(`\n【${label}】`);
  console.log(`  网格 ${meshes}  图元 ${prims}  顶点 ${verts.toLocaleString()}  三角面 ${Math.round(tris).toLocaleString()}`);
  perMesh.sort((a,b)=>b.tris-a.tris);
  console.log('  面数 TOP 12:');
  perMesh.slice(0,12).forEach(m => console.log(`     ${String(m.tris).padStart(8)} 面  ${m.name || '(未命名)'}`));
  return { tris: Math.round(tris), verts, perMesh };
}

const cur = await geo('E:/room/public/room.glb', '当前网页用的（你减面后导出的）');
const org = await geo('E:/blender材料/room_原版.glb', '原始文件 9/27');

console.log(`\n${'='.repeat(60)}`);
console.log(`三角面: 当前 ${cur.tris.toLocaleString()}  →  原始 ${org.tris.toLocaleString()}`);
console.log(`减少量: ${(org.tris - cur.tris).toLocaleString()} 面 (${((1-cur.tris/org.tris)*100).toFixed(1)}%)`);
console.log(`顶点:   当前 ${cur.verts.toLocaleString()}  →  原始 ${org.verts.toLocaleString()}`);

// 逐网格对比
const om = new Map(org.perMesh.map(m=>[m.name,m.tris]));
console.log('\n逐网格面数对比（只列有差异的）:');
for (const m of cur.perMesh) {
  const o = om.get(m.name);
  if (o !== undefined && o !== m.tris) {
    console.log(`   ${String(m.tris).padStart(7)} ← ${String(o).padStart(7)}  ${m.name}  (${((1-m.tris/o*100)).toFixed(0)}%↓)`);
  }
}
