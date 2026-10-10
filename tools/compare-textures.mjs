/**
 * 对比检查：原始文件 vs 我压缩的文件
 * 重点看问题对象的纹理是否还在、UV 是否完整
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

async function analyze(path, label) {
  const doc = await io.read(path);
  const root = doc.getRoot();

  console.log(`\n${'='.repeat(60)}`);
  console.log(`  ${label}  →  ${path}`);
  console.log('='.repeat(60));

  // 目标材质
  const targets = ['Material.001', 'Record', 'table', 'Metal_Textured_white', 'Stikers_2.001', 'body'];

  for (const matName of targets) {
    const mat = root.listMaterials().find((m) => m.getName() === matName);
    if (!mat) {
      console.log(`\n✗ 材质 "${matName}" 不存在！`);
      continue;
    }
    console.log(`\n■ 材质 "${matName}"`);
    const slots = [
      ['baseColor', mat.getBaseColorTexture(), mat.getBaseColorTextureInfo()],
      ['metallicRoughness', mat.getMetallicRoughnessTexture(), mat.getMetallicRoughnessTextureInfo()],
      ['normal', mat.getNormalTexture(), mat.getNormalTextureInfo()],
      ['occlusion', mat.getOcclusionTexture(), mat.getOcclusionTextureInfo()],
      ['emissive', mat.getEmissiveTexture(), mat.getEmissiveTextureInfo()],
    ];
    for (const [slot, tex, info] of slots) {
      if (!tex) {
        console.log(`   ${slot}: (无)`);
        continue;
      }
      const img = tex.getImage();
      const size = img ? (img.byteLength / 1024).toFixed(1) : '?';
      console.log(
        `   ${slot}: texCoord=${info ? info.getTexCoord() : 0}  mime=${tex.getMimeType()}  ${size}KB  名称=${tex.getName() || '(无名)'}`
      );
    }
  }

  // 目标网格的 UV 情况
  console.log(`\n--- 问题网格的 UV 套数 ---`);
  const meshTargets = ['Plane.001_Material_0.001', 'record_5_low_Record_0', 'record_3_low_Record_0', 'Object_19.001', 'defaultMaterial.003'];
  for (const meshName of meshTargets) {
    const mesh = root.listMeshes().find((m) => m.getName() === meshName);
    if (!mesh) {
      console.log(`✗ 网格 "${meshName}" 不存在`);
      continue;
    }
    console.log(`■ ${meshName}`);
    for (let i = 0; i < mesh.listPrimitives().length; i++) {
      const prim = mesh.listPrimitives()[i];
      const uvs = prim.listSemantics().filter((s) => s.startsWith('TEXCOORD_'));
      const mat = prim.getMaterial();
      console.log(`   prim#${i}  UV=[${uvs.join(', ')}]  材质=${mat ? mat.getName() : '无'}`);
    }
  }

  // 纹理总览
  console.log(`\n--- 纹理总数 ---`);
  const textures = root.listTextures();
  console.log(`共 ${textures.length} 张纹理`);
  let total = 0;
  const byMime = {};
  for (const t of textures) {
    const b = t.getImage()?.byteLength || 0;
    total += b;
    const m = t.getMimeType() || 'unknown';
    byMime[m] = (byMime[m] || 0) + b;
  }
  console.log(`总计 ${(total / 1024 / 1024).toFixed(2)} MB`);
  for (const [m, b] of Object.entries(byMime)) {
    console.log(`   ${m}: ${(b / 1024 / 1024).toFixed(2)} MB`);
  }
}

await analyze(process.argv[2], process.argv[3] || 'A');
if (process.argv[4]) await analyze(process.argv[4], process.argv[5] || 'B');
