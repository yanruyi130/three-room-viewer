/**
 * 精确提取指定对象使用的纹理，并输出对应的原始图片文件
 *
 * 用途：把 bed sheet / record table / record body / Object_35 用到的纹理，
 *       从原始未压缩 GLB 中导出来（保留原始 PNG/JPEG 数据）
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
  });

const doc = await io.read(process.argv[2]);
const root = doc.getRoot();

// 目标对象 → 对应网格名（来自前面的诊断）
const TARGETS = {
  'bed sheet': ['Plane.001_Material_0.001'],
  'record table': ['record_5_low_Record_0'],
  'record body': ['record_3_low_Record_0', 'defaultMaterial.003'],
  'Object_35 (cabinet)': ['Object_19.001'],
};

// 建立 mesh → primitives 映射
const meshMap = new Map();
for (const mesh of root.listMeshes()) {
  meshMap.set(mesh.getName(), mesh);
}

const outDir = process.argv[3] || 'E:/room/restored-textures';
mkdirSync(outDir, { recursive: true });

// 记录已导出的纹理（去重）
const exported = new Map(); // tex对象 → 文件名
let fileIdx = 0;

function exportTexture(tex, hint) {
  if (exported.has(tex)) return exported.get(tex);
  const img = tex.getImage();
  if (!img) return null;
  const mime = tex.getMimeType() || 'image/png';
  const ext = mime.includes('jpeg') ? 'jpg' : mime.includes('webp') ? 'webp' : 'png';
  const fname = `tex${String(fileIdx++).padStart(3, '0')}_${hint}.${ext}`;
  writeFileSync(join(outDir, fname), Buffer.from(img));
  exported.set(tex, fname);
  return fname;
}

console.log('\n══════════════════════════════════════════════════════');
console.log('  目标对象 → 材质 → 纹理 完整链路');
console.log('══════════════════════════════════════════════════════');
console.log(`导出目录: ${outDir}\n`);

for (const [label, meshNames] of Object.entries(TARGETS)) {
  console.log(`\n■ ${label}`);
  for (const mn of meshNames) {
    const mesh = meshMap.get(mn);
    if (!mesh) {
      // 模糊匹配
      const fuzzy = [...meshMap.keys()].find((k) => k.toLowerCase().includes(mn.toLowerCase()));
      if (!fuzzy) {
        console.log(`   ✗ 网格 "${mn}" 不存在`);
        continue;
      }
      console.log(`   （模糊匹配到 "${fuzzy}"）`);
    }
    const target = mesh || meshMap.get([...meshMap.keys()].find((k) => k.toLowerCase().includes(mn.toLowerCase())));
    if (!target) continue;

    for (let pi = 0; pi < target.listPrimitives().length; pi++) {
      const prim = target.listPrimitives()[pi];
      const mat = prim.getMaterial();
      if (!mat) continue;
      console.log(`   prim#${pi}  材质="${mat.getName()}"`);

      const slots = [
        ['baseColor', mat.getBaseColorTexture(), mat.getBaseColorTextureInfo()],
        ['metallicRoughness', mat.getMetallicRoughnessTexture(), mat.getMetallicRoughnessTextureInfo()],
        ['normal', mat.getNormalTexture(), mat.getNormalTextureInfo()],
        ['occlusion', mat.getOcclusionTexture(), mat.getOcclusionTextureInfo()],
        ['emissive', mat.getEmissiveTexture(), mat.getEmissiveTextureInfo()],
      ];
      for (const [slot, tex, info] of slots) {
        if (!tex) continue;
        const tc = info ? info.getTexCoord() : 0;
        const bytes = tex.getImage()?.byteLength || 0;
        const hint = `${target.getName()}_${mat.getName()}_${slot}`.replace(/[^\w-]/g, '_');
        const fname = exportTexture(tex, hint);
        console.log(
          `      ${slot}: texCoord=${tc}  ${tex.getMimeType()}  ${(bytes / 1024).toFixed(1)}KB  → ${fname}`
        );
      }
    }
  }
}

console.log(`\n共导出 ${exported.size} 张纹理到 ${outDir}`);
