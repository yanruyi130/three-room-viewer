import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const doc = await io.read('E:/room/public/room.glb');
const r = doc.getRoot();

const SLOTS = [
  ['baseColor', 'getBaseColorTexture', 'getBaseColorTextureInfo'],
  ['metallicRoughness', 'getMetallicRoughnessTexture', 'getMetallicRoughnessTextureInfo'],
  ['normal', 'getNormalTexture', 'getNormalTextureInfo'],
  ['occlusion', 'getOcclusionTexture', 'getOcclusionTextureInfo'],
  ['emissive', 'getEmissiveTexture', 'getEmissiveTextureInfo'],
];

const CAB_MATS = ['Metal_Textured_white.001', 'Metal_Drawer_interior.001', 'Metal_Textured_blue.001', 'Rubber.001', 'Paper.001', 'Stikers.001'];

for (const m of r.listMaterials()) {
  if (!CAB_MATS.includes(m.getName())) continue;
  const bc = m.getBaseColorFactor();
  console.log(`\n【材质 ${m.getName()}】`);
  console.log(`  baseColorFactor=[${bc.map(v=>v.toFixed(3)).join(',')}]  metal=${m.getMetallicFactor().toFixed(4)}  rough=${m.getRoughnessFactor().toFixed(4)}  双面=${m.getDoubleSided()}`);
  const ext = m.listExtensions().map(e => e.extensionName);
  if (ext.length) console.log(`  材质扩展: ${ext.join(', ')}`);
  for (const [label, g, gi] of SLOTS) {
    const t = m[g]();
    if (!t) { console.log(`    ${label}: —`); continue; }
    const sz = t.getSize();
    let tc = 0;
    try { tc = m[gi]().getTexCoord(); } catch (e) {}
    console.log(`    ${label}: ${(t.getImage().length/1024).toFixed(1)}KB ${t.getMimeType()} ${sz[0]}x${sz[1]} texCoord=${tc}`);
  }
}

// 哪些图元用这些材质
console.log('\n══ 用这些材质的图元 ══');
for (const node of r.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  for (const prim of mesh.listPrimitives()) {
    const mat = prim.getMaterial();
    if (!mat || !CAB_MATS.includes(mat.getName())) continue;
    const vc = prim.getAttribute('POSITION')?.getCount() ?? 0;
    console.log(`  节点[${node.getName()}] ${vc}顶点 → ${mat.getName()}  属性=[${prim.listSemantics().join(',')}]`);
  }
}
