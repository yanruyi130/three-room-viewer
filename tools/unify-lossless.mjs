/**
 * 最终方案：统一纹理格式为「无损」
 *
 * 策略：
 *   - 所有纹理统一转成 WebP 无损（lossless: true）
 *     · 对已经是 WebP 的：解码→重新无损编码（保持质量）
 *     · 对 PNG/JPEG 的：原生数据转无损 WebP
 *   - 这样格式统一，EXT_texture_webp 声明完全正确
 *   - 无损 = 像素级完全一致，不损伤法线贴图
 *
 * 例外处理：
 *   - 已经是 JPEG 的照片级贴图（baseColor），转无损 WebP 会更小或接近，
 *     但如果原 JPEG 本身有损，转无损 WebP 只是"不再增加损失"，不会恢复已丢失信息
 *     → 这类保持原 JPEG 数据不变（避免二次编码损失）
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
  });

const doc = await io.read(process.argv[2]);
const root = doc.getRoot();

function detectFormat(buf) {
  if (!buf || buf.length < 12) return 'unknown';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  ) return 'image/webp';
  return 'unknown';
}

console.log('\n=== 统一纹理为无损 WebP ===\n');

let converted = 0;
let kept = 0;
let totalBefore = 0;
let totalAfter = 0;

for (const tex of root.listTextures()) {
  const img = tex.getImage();
  if (!img) continue;
  const buf = Buffer.from(img);
  const real = detectFormat(buf);
  totalBefore += buf.length;

  // 找出这张纹理是否用于 baseColor（照片级贴图，保持原 JPEG）
  let isBaseColor = false;
  for (const mat of root.listMaterials()) {
    if (mat.getBaseColorTexture() === tex) { isBaseColor = true; break; }
  }

  try {
    // JPEG 基础色贴图：保留原数据（避免二次编码损失）
    if (real === 'image/jpeg' && isBaseColor) {
      tex.setMimeType('image/jpeg');
      kept++;
      totalAfter += buf.length;
      continue;
    }

    // 其他（PNG / WebP / JPEG 非baseColor）：转无损 WebP
    const out = await sharp(buf).webp({ lossless: true, effort: 6 }).toBuffer();

    // 如果无损 WebP 反而更大，保留原数据
    if (out.length >= buf.length) {
      tex.setMimeType(real === 'unknown' ? 'image/png' : real);
      kept++;
      totalAfter += buf.length;
      continue;
    }

    tex.setImage(new Uint8Array(out));
    tex.setMimeType('image/webp');
    converted++;
    totalAfter += out.length;
  } catch (e) {
    console.log(`  ⚠ 处理失败 ${tex.getName() || '?'}: ${e.message}`);
    tex.setMimeType(real === 'unknown' ? 'image/png' : real);
    totalAfter += buf.length;
  }
}

console.log(`转换: ${converted} 张，保留原格式: ${kept} 张`);
console.log(`纹理总计: ${(totalBefore / 1024 / 1024).toFixed(2)} MB → ${(totalAfter / 1024 / 1024).toFixed(2)} MB`);

// 格式统计
const byMime = {};
for (const t of root.listTextures()) {
  const m = t.getMimeType() || 'unknown';
  byMime[m] = (byMime[m] || 0) + 1;
}
console.log('格式分布:', JSON.stringify(byMime));

console.log(`\n写出: ${process.argv[3]}`);
await io.write(process.argv[3], doc);
console.log('✓ 完成');
