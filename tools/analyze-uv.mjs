/**
 * 分析 GLB 中每个 Mesh 的 UV 使用情况
 * 判断哪些 TEXCOORD_n 是"真正被材质纹理引用的"，哪些是冗余的
 *
 * 判断依据：glTF 材质的纹理引用带有 texCoord 字段（默认 0）
 *   - texCoord = 0  → 用 TEXCOORD_0
 *   - texCoord = 1  → 用 TEXCOORD_1
 *   ...
 * 未被任何纹理引用的 TEXCOORD_n 就是可以安全删除的冗余数据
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

const doc = await io.read(process.argv[2]);
const root = doc.getRoot();

// ── 第 1 步：收集所有材质纹理引用中声明的 texCoord ──
const usedTexCoords = new Set();
const texCoordDetail = [];

for (const material of root.listMaterials()) {
  const slots = [
    ['baseColor', material.getBaseColorTexture(), material.getBaseColorTextureInfo()],
    ['metallicRoughness', material.getMetallicRoughnessTexture(), material.getMetallicRoughnessTextureInfo()],
    ['normal', material.getNormalTexture(), material.getNormalTextureInfo()],
    ['occlusion', material.getOcclusionTexture(), material.getOcclusionTextureInfo()],
    ['emissive', material.getEmissiveTexture(), material.getEmissiveTextureInfo()],
  ];
  for (const [slot, tex, info] of slots) {
    if (!tex) continue;
    const tc = info ? info.getTexCoord() : 0;
    usedTexCoords.add(tc);
    texCoordDetail.push(`${material.getName()}.${slot} -> TEXCOORD_${tc}`);
  }
  // clearcoat 扩展的 normal texture
  for (const ext of material.listExtensions()) {
    if (ext.extensionName === 'KHR_materials_clearcoat') {
      const ct = ext.getClearcoatNormalTexture?.();
      const ci = ext.getClearcoatNormalTextureInfo?.();
      if (ct) {
        const tc = ci ? ci.getTexCoord() : 0;
        usedTexCoords.add(tc);
        texCoordDetail.push(`${material.getName()}.clearcoatNormal -> TEXCOORD_${tc}`);
      }
    }
  }
}

console.log('=== 材质实际引用的 TEXCOORD 索引 ===');
console.log([...usedTexCoords].sort((a, b) => a - b).join(', '));
console.log('\n=== 详细映射 ===');
texCoordDetail.forEach((d) => console.log('  ' + d));

// ── 第 2 步：统计每个 Mesh 拥有的 UV 属性 ──
console.log('\n=== 各 Mesh 的 UV 属性情况 ===');
let totalUvAttrs = 0;
const redundantList = [];

for (const mesh of root.listMeshes()) {
  for (let pi = 0; pi < mesh.listPrimitives().length; pi++) {
    const prim = mesh.listPrimitives()[pi];
    const names = prim.listSemantics().filter((s) => s.startsWith('TEXCOORD_'));
    totalUvAttrs += names.length;
    if (names.length > 1) {
      const redundant = names.filter((n) => !usedTexCoords.has(parseInt(n.split('_')[1], 10)));
      if (redundant.length) {
        redundantList.push({
          mesh: mesh.getName(),
          prim: pi,
          all: names.join(','),
          redundant: redundant.join(','),
        });
      }
    }
  }
}

console.log(`UV 属性总数: ${totalUvAttrs}`);
console.log(`存在多余 UV 的 primitive 数量: ${redundantList.length}`);
redundantList.forEach((r) =>
  console.log(`  [${r.mesh}] prim#${r.prim}  有:[${r.all}]  可删:[${r.redundant}]`)
);

// ── 第 3 步：统计纹理 ──
console.log('\n=== 纹理清单 ===');
let totalTexBytes = 0;
for (const tex of root.listTextures()) {
  const size = tex.getImage()?.byteLength || 0;
  totalTexBytes += size;
  const mime = tex.getMimeType();
  // 从图片数据读取宽高
  console.log(`  ${tex.getName() || '(未命名)'} | ${mime} | ${(size / 1024).toFixed(1)} KB`);
}
console.log(`纹理总大小: ${(totalTexBytes / 1024 / 1024).toFixed(2)} MB`);
