/**
 * 逐材质对比贴图槽位完整性（名称变化也追踪）
 * 用 texCoord + 分辨率 作为身份验证，而非字节数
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

async function snapshot(path) {
  const doc = await io.read(path);
  const root = doc.getRoot();
  const result = new Map();

  for (const mesh of root.listMeshes()) {
    for (let pi = 0; pi < mesh.listPrimitives().length; pi++) {
      const prim = mesh.listPrimitives()[pi];
      const mat = prim.getMaterial();
      if (!mat) continue;
      const key = `${mesh.getName()}#${pi}`;
      const slots = {};
      const pairs = [
        ['baseColor', mat.getBaseColorTexture(), mat.getBaseColorTextureInfo()],
        ['metallicRoughness', mat.getMetallicRoughnessTexture(), mat.getMetallicRoughnessTextureInfo()],
        ['normal', mat.getNormalTexture(), mat.getNormalTextureInfo()],
        ['occlusion', mat.getOcclusionTexture(), mat.getOcclusionTextureInfo()],
        ['emissive', mat.getEmissiveTexture(), mat.getEmissiveTextureInfo()],
      ];
      for (const [slot, tex, info] of pairs) {
        if (!tex) continue;
        let w = 0, h = 0;
        try {
          const meta = await sharp(Buffer.from(tex.getImage())).metadata();
          w = meta.width; h = meta.height;
        } catch {}
        slots[slot] = { tc: info ? info.getTexCoord() : 0, w, h };
      }
      result.set(key, { matName: mat.getName(), slots });
    }
  }
  return result;
}

const a = await snapshot(process.argv[2]);
const b = await snapshot(process.argv[3]);

console.log('\n═══════════════════════════════════════════════════════════');
console.log('  贴图槽位 + 分辨率对比（分辨率变=图案信息丢失）');
console.log('═══════════════════════════════════════════════════════════\n');

let issues = 0, degraded = 0, ok = 0;

for (const [key, aData] of a) {
  const bData = b.get(key);
  if (!bData) { issues++; console.log(`❌ ${key} 在压缩版中缺失`); continue; }

  const problems = [];
  const downgrades = [];
  for (const [slot, aInfo] of Object.entries(aData.slots)) {
    const bInfo = bData.slots[slot];
    if (!bInfo) { problems.push(`${slot} 贴图丢失`); continue; }
    if (aInfo.tc !== bInfo.tc) problems.push(`${slot} texCoord ${aInfo.tc}→${bInfo.tc}`);
    if (aInfo.w !== bInfo.w || aInfo.h !== bInfo.h) {
      downgrades.push(`${slot} 分辨率 ${aInfo.w}x${aInfo.h} → ${bInfo.w}x${bInfo.h}`);
    }
  }
  if (problems.length) {
    issues++;
    console.log(`❌ ${key} (${aData.matName}→${bData.matName})`);
    problems.forEach((p) => console.log(`     ${p}`));
  } else if (downgrades.length) {
    degraded++;
    console.log(`⚠️ ${key} (${aData.matName}→${bData.matName})`);
    downgrades.forEach((d) => console.log(`     ${d}`));
  } else {
    ok++;
  }
}

console.log('\n═══════════════════════════════════════════════════════════');
console.log(`  ✅ 完全一致: ${ok} 处`);
console.log(`  ⚠️ 分辨率降低: ${degraded} 处`);
console.log(`  ❌ 贴图丢失/UV错位: ${issues} 处`);
console.log('═══════════════════════════════════════════════════════════\n');
