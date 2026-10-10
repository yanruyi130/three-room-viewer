import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const TEX = [['baseColor','getBaseColorTexture','getBaseColorTextureInfo'],['metallicRoughness','getMetallicRoughnessTexture','getMetallicRoughnessTextureInfo'],['normal','getNormalTexture','getNormalTextureInfo'],['occlusion','getOcclusionTexture','getOcclusionTextureInfo'],['emissive','getEmissiveTexture','getEmissiveTextureInfo']];

const doc = await io.read('E:/room/public/room.glb');
const r = doc.getRoot();

console.log('══ 所有材质引用的 texCoord ≠ 0 的槽 ══');
const refs = [];
for (const m of r.listMaterials()) {
  for (const [slot, g, gi] of TEX) {
    const t = m[g](); if (!t) continue;
    const info = m[gi]();
    const tc = info?.getTexCoord?.() ?? 0;
    if (tc !== 0) refs.push({ mat: m.getName(), slot, tc });
  }
}
refs.forEach(r => console.log(`  ${r.mat}.${r.slot} → TEXCOORD_${r.tc}`));
console.log(`共 ${refs.length} 处非 0 引用`);

// 逐个材质检查：它引用的 texCoord 是否在其使用它的图元里存在
console.log('\n══ 材质→图元 可达性检查（找出错配）══');
const meshOfMat = new Map(); // matName -> Set(可用语义)
for (const mesh of r.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const m = prim.getMaterial(); if (!m) continue;
    if (!meshOfMat.has(m.getName())) meshOfMat.set(m.getName(), new Set());
    for (const s of prim.listSemantics()) meshOfMat.get(m.getName()).add(s);
  }
}
let bad = 0;
for (const { mat, slot, tc } of refs) {
  const sem = `TEXCOORD_${tc}`;
  const avail = meshOfMat.get(mat);
  const ok = avail?.has(sem);
  console.log(`  ${ok?'✓':'✗ 错配'}  ${mat}.${slot} 需要 ${sem}  可用=[${[...(avail||[])].join(',')}]`);
  if (!ok) bad++;
}
console.log(`\n${bad ? `✗ 发现 ${bad} 处错配（会导致贴图拉伸）` : '✓ 无错配'}`);

// 同时检查：有多少材质引用了 0，但图元里有 TEXCOORD_1 却没被用
console.log('\n══ 各图元的 UV 套数分布 ══');
const dist = {};
for (const mesh of r.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const uvs = prim.listSemantics().filter(s=>s.startsWith('TEXCOORD'));
    const key = uvs.length + '套';
    dist[key] = (dist[key]||0)+1;
  }
}
console.log(JSON.stringify(dist));
