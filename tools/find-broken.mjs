import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

async function scan(path, label) {
  console.log(`\n${'='.repeat(76)}\n【${label}】\n${'='.repeat(76)}`);
  const doc = await io.read(path);
  const root = doc.getRoot();

  // 建立 texture -> 使用它的 material.slot 映射
  const usage = new Map(); // texture -> [{mat, slot}]
  const add = (tex, mat, slot) => {
    if (!tex) return;
    if (!usage.has(tex)) usage.set(tex, []);
    usage.get(tex).push({ mat: mat.getName(), slot });
  };
  for (const mat of root.listMaterials()) {
    add(mat.getBaseColorTexture(), mat, 'baseColor');
    add(mat.getMetallicRoughnessTexture(), mat, 'metallicRoughness');
    add(mat.getNormalTexture(), mat, 'normal');
    add(mat.getOcclusionTexture(), mat, 'occlusion');
    add(mat.getEmissiveTexture(), mat, 'emissive');
  }

  const rows = [];
  for (const tex of root.listTextures()) {
    const img = tex.getImage();
    if (!img) continue;
    let w = 0, h = 0, fmt = '?';
    try {
      const meta = await sharp(Buffer.from(img)).metadata();
      w = meta.width; h = meta.height; fmt = meta.format;
    } catch (e) { fmt = 'ERR'; }
    const uses = usage.get(tex) || [];
    rows.push({
      bytes: img.byteLength, w, h, fmt,
      uses: uses.map(u => `${u.mat}.${u.slot}`).join(' | ') || '(未被引用)',
      name: tex.getName(),
    });
  }

  // 只显示可疑：小图 或 分辨率 < 512 或 完全没被引用
  const broken = rows.filter(r => r.bytes < 3072 || (r.w && r.w < 512) || r.uses === '(未被引用)');
  console.log(`总纹理 ${rows.length} 张，可疑 ${broken.length} 张：`);
  broken.sort((a,b)=>a.bytes-b.bytes).forEach(r => {
    console.log(`  ${(r.bytes/1024).toFixed(1).padStart(8)}KB  ${String(r.w)+'x'+r.h}`.padEnd(22) + `${r.fmt.padEnd(5)}  ${r.uses}`);
  });

  // 重复检测：多个材质共用同一张纹理（可能是被合并坏了）
  const dup = new Map();
  for (const r of rows) if (r.uses !== '(未被引用)' && r.uses.includes('|')) dup.set(r.uses, r);
  if (dup.size) {
    console.log(`\n⚠ 同一张纹理被多个材质槽共用（可能被错误合并）：${dup.size} 组`);
    for (const [k, r] of dup) console.log(`   ${(r.bytes/1024).toFixed(1)}KB ${r.w}x${r.h} → ${k}`);
  }
}

await scan('E:/room/public/room.glb', '当前网页用的（24.95MB）');
await scan('E:/blender材料/room_原版.glb', '原始文件（62.31MB）');
