/**
 * 全量对比：原始文件 vs 压缩文件
 * 逐材质逐槽位对比，任何贴图丢失都报出来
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

async function snapshot(path) {
  const doc = await io.read(path);
  const root = doc.getRoot();
  const map = new Map();

  for (const mat of root.listMaterials()) {
    const slots = {
      baseColor: [mat.getBaseColorTexture(), mat.getBaseColorTextureInfo()],
      metallicRoughness: [mat.getMetallicRoughnessTexture(), mat.getMetallicRoughnessTextureInfo()],
      normal: [mat.getNormalTexture(), mat.getNormalTextureInfo()],
      occlusion: [mat.getOcclusionTexture(), mat.getOcclusionTextureInfo()],
      emissive: [mat.getEmissiveTexture(), mat.getEmissiveTextureInfo()],
    };
    const entry = {};
    for (const [slot, [tex, info]] of Object.entries(slots)) {
      if (tex) {
        entry[slot] = {
          texCoord: info ? info.getTexCoord() : 0,
          bytes: tex.getImage()?.byteLength || 0,
        };
      }
    }
    // 网格 UV 套数
    map.set(mat.getName(), entry);
  }

  // 网格 UV 套数快照
  const meshMap = new Map();
  for (const mesh of root.listMeshes()) {
    const prims = [];
    for (const prim of mesh.listPrimitives()) {
      prims.push({
        uv: prim.listSemantics().filter((s) => s.startsWith('TEXCOORD_')).length,
        mat: prim.getMaterial()?.getName() || '无',
      });
    }
    meshMap.set(mesh.getName(), prims);
  }

  return { map, meshMap };
}

const a = await snapshot(process.argv[2]);
const b = await snapshot(process.argv[3]);

console.log('\n══════════════════════════════════════════════════════');
console.log('  全量对比：贴图槽位 + UV 套数');
console.log('══════════════════════════════════════════════════════\n');

let problems = 0;

// ── 材质贴图对比 ──
console.log('【材质贴图槽位】');
for (const [matName, aSlots] of a.map) {
  const bSlots = b.map.get(matName);
  if (!bSlots) {
    console.log(`  ❌ 材质 "${matName}" 在压缩版中不存在！`);
    problems++;
    continue;
  }

  const issues = [];
  for (const [slot, aInfo] of Object.entries(aSlots)) {
    const bInfo = bSlots[slot];
    if (!bInfo) {
      issues.push(`${slot} 贴图丢失`);
    } else if (aInfo.texCoord !== bInfo.texCoord) {
      issues.push(`${slot} texCoord ${aInfo.texCoord}→${bInfo.texCoord}`);
    }
  }
  if (issues.length) {
    console.log(`  ❌ ${matName}: ${issues.join('; ')}`);
    problems++;
  }
}

// ── UV 套数对比（只打印套数减少的）──
console.log('\n【网格 UV 套数变化（仅显示减少的）】');
let uvChanges = 0;
for (const [meshName, aPrims] of a.meshMap) {
  const bPrims = b.meshMap.get(meshName);
  if (!bPrims) continue;
  for (let i = 0; i < aPrims.length; i++) {
    const ap = aPrims[i];
    const bp = bPrims[i];
    if (!bp) continue;
    if (ap.uv > bp.uv) {
      console.log(`  ⚠ ${meshName} prim#${i}  材质=${ap.mat}  UV ${ap.uv} → ${bp.uv}`);
      uvChanges++;
    }
  }
}

if (!uvChanges) console.log('  ✅ 无 UV 套数减少');

console.log('\n══════════════════════════════════════════════════════');
console.log(problems === 0 ? `  ✅ 贴图槽位完全一致，无丢失` : `  ❌ 发现 ${problems} 处贴图问题`);
console.log(`  UV 套数减少的网格：${uvChanges} 个`);
console.log('══════════════════════════════════════════════════════\n');
