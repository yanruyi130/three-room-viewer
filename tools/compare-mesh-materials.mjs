/**
 * 逐网格逐 primitive 对比材质引用变化
 * 找出"材质改名/被合并"的具体情况
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
  });

async function readMeshMaterials(path) {
  const doc = await io.read(path);
  const root = doc.getRoot();
  const result = new Map();
  for (const mesh of root.listMeshes()) {
    const prims = [];
    for (const prim of mesh.listPrimitives()) {
      prims.push(prim.getMaterial()?.getName() || null);
    }
    result.set(mesh.getName(), prims);
  }
  // 同时记录每个材质的贴图槽位签名（判断是否内容相同）
  const sig = new Map();
  for (const mat of root.listMaterials()) {
    const parts = [];
    const push = (slot, tex, info) => {
      if (!tex) return;
      const b = tex.getImage()?.byteLength || 0;
      parts.push(`${slot}:${info ? info.getTexCoord() : 0}:${b}`);
    };
    push('bc', mat.getBaseColorTexture(), mat.getBaseColorTextureInfo());
    push('mr', mat.getMetallicRoughnessTexture(), mat.getMetallicRoughnessTextureInfo());
    push('n', mat.getNormalTexture(), mat.getNormalTextureInfo());
    push('oc', mat.getOcclusionTexture(), mat.getOcclusionTextureInfo());
    push('em', mat.getEmissiveTexture(), mat.getEmissiveTextureInfo());
    sig.set(mat.getName(), parts.join('|'));
  }
  return { result, sig };
}

const a = await readMeshMaterials(process.argv[2]);
const b = await readMeshMaterials(process.argv[3]);

console.log('\n════════════════════════════════════════════════════');
console.log('  逐网格材质引用对比');
console.log('════════════════════════════════════════════════════\n');

let changed = 0;
for (const [meshName, aPrims] of a.result) {
  const bPrims = b.result.get(meshName);
  if (!bPrims) continue;
  for (let i = 0; i < aPrims.length; i++) {
    const am = aPrims[i];
    const bm = bPrims[i];
    if (am !== bm) {
      changed++;
      const aSig = a.sig.get(am) || '';
      const bSig = b.sig.get(bm) || '';
      const sameContent = aSig === bSig;
      console.log(`■ ${meshName} prim#${i}`);
      console.log(`    材质名: ${am}  →  ${bm}`);
      console.log(`    内容签名: ${sameContent ? '✅ 完全相同（dedup 合并，视觉无差）' : '⚠️ 不同'}`);
      if (!sameContent) {
        console.log(`      原: ${aSig}`);
        console.log(`      新: ${bSig}`);
      }
      console.log('');
    }
  }
}
console.log(`\n共有 ${changed} 处材质引用发生变化`);
