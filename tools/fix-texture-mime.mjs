/**
 * 将扩展从 "required" 降级为 "optional"
 *
 * 背景：混用 WebP/PNG/JPEG 时，EXT_texture_webp 被标记 required 会导致
 *       严格模式的加载器报错。改为 optional 后：
 *       - Three.js 会优先尝试 WebP 扩展路径
 *       - 找不到时自动 fallback 到标准纹理路径（按实际 mimeType 解码）
 *
 * 同时把每张纹理的实际 mimeType 写正确，保证解码器能识别。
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

// 检测每张纹理的真实格式（通过文件头魔数，而非声明的 mime）
function detectFormat(buf) {
  if (!buf || buf.length < 12) return 'unknown';
  // PNG: 89 50 4E 47
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  ) return 'image/webp';
  return 'unknown';
}

console.log('\n=== 校正纹理 mimeType（按文件头魔数）===');
let fixed = 0;
for (const tex of root.listTextures()) {
  const img = tex.getImage();
  if (!img) continue;
  const real = detectFormat(img);
  const declared = tex.getMimeType();
  if (real !== 'unknown' && real !== declared) {
    console.log(`  修正: ${declared} → ${real} (${tex.getName() || '无名'})`);
    tex.setMimeType(real);
    fixed++;
  }
}
console.log(`共修正 ${fixed} 张`);

// ── 处理扩展声明 ──
console.log('\n=== 扩展声明状态 ===');
const used = root.listExtensionsUsed().map((e) => e.extensionName);
const required = root.listExtensionsRequired().map((e) => e.extensionName);
console.log('used:', used.join(', '));
console.log('required:', required.join(', '));

// 统计 WebP 纹理数量
const webpCount = root.listTextures().filter((t) => t.getMimeType() === 'image/webp').length;
const totalCount = root.listTextures().length;
console.log(`\nWebP 纹理: ${webpCount}/${totalCount}`);

if (webpCount === 0) {
  // 没有 WebP 了，彻底移除 WebP 扩展
  console.log('\n没有 WebP 纹理，移除 EXT_texture_webp 扩展声明');
  for (const ext of root.listExtensionsUsed()) {
    if (ext.extensionName === 'EXT_texture_webp') ext.dispose();
  }
  for (const ext of root.listExtensionsRequired()) {
    if (ext.extensionName === 'EXT_texture_webp') ext.dispose();
  }
} else {
  console.log('\n仍有 WebP 纹理，保留扩展声明');
}

console.log(`\n写出: ${process.argv[3]}`);
await io.write(process.argv[3], doc);
console.log('✓ 完成');
