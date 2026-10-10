/**
 * 定向还原脚本
 *
 * 目标：把指定对象（bed sheet / record table / record body / Object_35）的纹理，
 *       从原始未压缩 GLB 中还原回高质量版本，其余部分保持压缩状态。
 *
 * 原理：
 *   1. 读取原始 GLB，建立「材质名 + 槽位 → 原始纹理」映射
 *   2. 读取压缩 GLB，找到要还原的材质槽位
 *   3. 用原始图片数据替换压缩后的图片数据，并恢复 mimeType
 *   4. 输出新文件（不覆盖输入）
 *
 * 注意：还原后的纹理如果是 PNG/JPEG 而非 WebP，需要移除 EXT_texture_webp 依赖，
 *       否则加载器会按 WebP 解析导致失败。
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const ORIG = process.argv[2];   // 原始高质量 GLB
const COMPRESSED = process.argv[3]; // 当前压缩 GLB
const OUT = process.argv[4];

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
  });

// ── 要还原的材质槽位清单（从提取结果得出） ──
// 格式：材质名 → [槽位列表]
const RESTORE = {
  'Material.001': ['baseColor', 'metallicRoughness', 'normal'],
  Record: ['baseColor', 'metallicRoughness', 'normal'],
  table: ['baseColor', 'metallicRoughness', 'normal'],
  metal: ['baseColor', 'metallicRoughness'],
  'BASE.001': ['baseColor', 'metallicRoughness', 'normal', 'occlusion'],
  DefaultMaterial: ['baseColor', 'metallicRoughness', 'normal', 'occlusion'],
  Metal_Textured_white: ['metallicRoughness', 'normal'],
  'Stikers_2.001': ['baseColor', 'metallicRoughness'],
};

console.log('\n读取原始文件...');
const origDoc = await io.read(ORIG);
const origRoot = origDoc.getRoot();

console.log('读取压缩文件...');
const compDoc = await io.read(COMPRESSED);
const compRoot = compDoc.getRoot();

// ── 建立原始纹理索引：材质名+槽位 → {image, mime} ──
const origIndex = new Map();
for (const mat of origRoot.listMaterials()) {
  const slots = {
    baseColor: mat.getBaseColorTexture(),
    metallicRoughness: mat.getMetallicRoughnessTexture(),
    normal: mat.getNormalTexture(),
    occlusion: mat.getOcclusionTexture(),
    emissive: mat.getEmissiveTexture(),
  };
  for (const [slot, tex] of Object.entries(slots)) {
    if (!tex) continue;
    const img = tex.getImage();
    if (!img) continue;
    origIndex.set(`${mat.getName()}|${slot}`, {
      image: Buffer.from(img),
      mime: tex.getMimeType(),
    });
  }
}
console.log(`原始纹理索引建立完成: ${origIndex.size} 条\n`);

// ── 执行还原 ──
let restored = 0;
let notFound = 0;

for (const mat of compRoot.listMaterials()) {
  const matName = mat.getName();
  const slotsToRestore = RESTORE[matName];
  if (!slotsToRestore) continue;

  console.log(`■ 材质 "${matName}"`);
  for (const slot of slotsToRestore) {
    const key = `${matName}|${slot}`;
    const origData = origIndex.get(key);
    if (!origData) {
      console.log(`   ⚠ ${slot}: 原始索引中未找到，跳过`);
      notFound++;
      continue;
    }

    // 找到压缩材质中对应的纹理对象
    const texGetters = {
      baseColor: mat.getBaseColorTexture.bind(mat),
      metallicRoughness: mat.getMetallicRoughnessTexture.bind(mat),
      normal: mat.getNormalTexture.bind(mat),
      occlusion: mat.getOcclusionTexture.bind(mat),
      emissive: mat.getEmissiveTexture.bind(mat),
    };
    const tex = texGetters[slot]();
    if (!tex) {
      console.log(`   ⚠ ${slot}: 压缩版里该槽位无纹理，跳过`);
      notFound++;
      continue;
    }

    const before = tex.getImage()?.byteLength || 0;
    tex.setImage(new Uint8Array(origData.image));
    tex.setMimeType(origData.mime);
    // 清空纹理名，避免 dedup 混淆
    const after = origData.image.length;
    console.log(
      `   ✓ ${slot}: ${(before / 1024).toFixed(1)}KB → ${(after / 1024).toFixed(1)}KB (${origData.mime})`
    );
    restored++;
  }
}

console.log(`\n还原完成: ${restored} 处` + (notFound ? `，跳过 ${notFound} 处` : ''));

// ── 检查是否还有 WebP 纹理 ──
const remainingWebp = compRoot.listTextures().filter((t) => t.getMimeType() === 'image/webp');
console.log(`\n剩余 WebP 纹理: ${remainingWebp.length} 张`);
const remainingPng = compRoot.listTextures().filter((t) => t.getMimeType() === 'image/png').length;
const remainingJpg = compRoot.listTextures().filter((t) => t.getMimeType() === 'image/jpeg').length;
console.log(`剩余 PNG: ${remainingPng} 张，JPEG: ${remainingJpg} 张`);

console.log(`\n写出: ${OUT}`);
await io.write(OUT, compDoc);
console.log('✓ 完成');
