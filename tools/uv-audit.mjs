import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const doc = await io.read('E:/room/public/room_slim.glb');
const root = doc.getRoot();

// 1. 收集所有材质引用的 texCoord 索引
const usedTC = new Set();
const detail = [];
const INFO = [
  ['baseColor', m=>m.getBaseColorTexture(), m=>m.getBaseColorTextureInfo()],
  ['metallicRoughness', m=>m.getMetallicRoughnessTexture(), m=>m.getMetallicRoughnessTextureInfo()],
  ['normal', m=>m.getNormalTexture(), m=>m.getNormalTextureInfo()],
  ['occlusion', m=>m.getOcclusionTexture(), m=>m.getOcclusionTextureInfo()],
  ['emissive', m=>m.getEmissiveTexture(), m=>m.getEmissiveTextureInfo()],
];
for (const mat of root.listMaterials()) {
  for (const [slot, getTex, getInfo] of INFO) {
    const t = getTex(mat); if (!t) continue;
    const info = getInfo(mat);
    const tc = info?.getTexCoord ? info.getTexCoord() : 0;
    usedTC.add(tc);
    if (tc !== 0) detail.push(`${mat.getName()}.${slot} → TEXCOORD_${tc}`);
  }
}
console.log(`被材质引用的 UV 套数: ${[...usedTC].sort().join(', ')}`);
console.log(`非 0 引用 (${detail.length} 个):`);
detail.forEach(d => console.log(`   ${d}`));

// 2. 统计每套 UV 的占用
console.log(`\n各 UV 套数占用（仅被 3 个以上网格使用的套数才值得保留）:`);
const tcCount = {};
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    for (const sem of prim.listSemantics()) {
      if (!sem.startsWith('TEXCOORD')) continue;
      const n = parseInt(sem.replace('TEXCOORD_',''));
      const b = prim.getAttribute(sem).getArray()?.byteLength || 0;
      tcCount[n] = tcCount[n] || { meshes:0, bytes:0 };
      tcCount[n].meshes++; tcCount[n].bytes += b;
    }
  }
}
for (const n of Object.keys(tcCount).sort((a,b)=>a-b)) {
  const c = tcCount[n];
  const used = usedTC.has(+n);
  console.log(`   TEXCOORD_${n}: ${String(c.meshes).padStart(3)} 个网格  ${(c.bytes/1024).toFixed(0).padStart(5)}KB  ${used?'★被材质引用':'← 冗余，可删'}`);
}

// 3. 未被任何材质引用的网格（无材质引用）
console.log(`\n未引用任何 UV 的图元:`);
let orphan = 0;
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const sem = prim.listSemantics().filter(s=>s.startsWith('TEXCOORD'));
    if (sem.length === 0) { orphan++; }
  }
}
console.log(`   ${orphan} 个图元完全没有 UV`);
