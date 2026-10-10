import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const doc = await io.read('E:/room/public/room.glb');
const r = doc.getRoot();

// 找柜子相关节点（Metal_Textured_white / Drawer / cabinet）
console.log('══ 含柜子关键词的节点 ══');
for (const node of r.listNodes()) {
  const nm = node.getName() || '';
  if (!/white|drawer|cabinet|metal/i.test(nm)) continue;
  const mesh = node.getMesh();
  const p = node.getTranslation();
  const s = node.getScale();
  console.log(`\n[${nm}] 位置=[${p.map(v=>v.toFixed(2)).join(',')}] 缩放=[${s.map(v=>v.toFixed(2)).join(',')}]`);
  if (!mesh) { console.log('  (无网格)'); continue; }
  for (const prim of mesh.listPrimitives()) {
    const mat = prim.getMaterial();
    const vc = prim.getAttribute('POSITION')?.getCount() ?? 0;
    console.log(`  图元 ${vc}顶点 材质=${mat?mat.getName():'—'}`);
  }
}

console.log('\n══ 全部材质中 metallic 接近 1 的（可能渲染为黑）══');
for (const m of r.listMaterials()) {
  const mf = m.getMetallicFactor();
  if (mf >= 0.9) {
    console.log(`  ${m.getName()}: metal=${mf.toFixed(3)} rough=${m.getRoughnessFactor().toFixed(3)} base=[${m.getBaseColorFactor().map(v=>v.toFixed(2)).join(',')}]`);
  }
}
