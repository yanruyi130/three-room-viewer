/**
 * 深挖脚本：针对用户反馈出问题的对象，逐个检查
 *   bed 的 sheet / record table / record 的 body / box(cabinet)的 Object_35
 *
 * 检查内容：
 *   1. 该网格的每个 primitive 拥有哪些 UV 套数
 *   2. 它用的材质，各纹理槽引用的 texCoord 是第几套
 *   3. 判断哪套 UV 真正被用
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

// 目标关键词（大小写不敏感的子串匹配）
const TARGETS = ['sheet', 'record table', 'record_table', 'body', 'Object_35', 'Object_35000', 'cabinet'];

console.log('\n══════════════════════════════════════════════');
console.log('  问题对象深挖报告');
console.log('══════════════════════════════════════════════\n');

// ── 1. 遍历场景节点，建立 node → mesh 映射 ──
console.log('【第一层】场景节点与其网格的 UV 情况\n');

function describeMesh(mesh, indent = '  ') {
  for (let pi = 0; pi < mesh.listPrimitives().length; pi++) {
    const prim = mesh.listPrimitives()[pi];
    const uvs = prim.listSemantics().filter((s) => s.startsWith('TEXCOORD_'));
    const mat = prim.getMaterial();
    const matName = mat ? mat.getName() : '(无材质)';

    console.log(`${indent}prim#${pi}  UV套数=[${uvs.join(', ') || '无'}]  材质=${matName}`);

    if (mat) {
      const slots = [
        ['baseColor', mat.getBaseColorTexture(), mat.getBaseColorTextureInfo()],
        ['metallicRoughness', mat.getMetallicRoughnessTexture(), mat.getMetallicRoughnessTextureInfo()],
        ['normal', mat.getNormalTexture(), mat.getNormalTextureInfo()],
        ['occlusion', mat.getOcclusionTexture(), mat.getOcclusionTextureInfo()],
        ['emissive', mat.getEmissiveTexture(), mat.getEmissiveTextureInfo()],
      ];
      for (const [slot, tex, info] of slots) {
        if (tex) {
          const tc = info ? info.getTexCoord() : 0;
          console.log(`${indent}    └ ${slot} → TEXCOORD_${tc}`);
        }
      }
      for (const ext of mat.listExtensions()) {
        const ct = ext.getClearcoatNormalTexture?.();
        const ci = ext.getClearcoatNormalTextureInfo?.();
        if (ct) console.log(`${indent}    └ clearcoatNormal → TEXCOORD_${ci ? ci.getTexCoord() : 0}`);
      }
    }
  }
}

let foundAny = false;
for (const node of root.listNodes()) {
  const name = node.getName() || '';
  const lower = name.toLowerCase();
  const isTarget = TARGETS.some((t) => lower.includes(t.toLowerCase()));
  if (!isTarget) continue;

  const mesh = node.getMesh();
  if (!mesh) continue;
  foundAny = true;
  console.log(`■ 节点 "${name}"  →  网格 "${mesh.getName()}"`);
  describeMesh(mesh);
  console.log('');
}

// ── 2. 也扫描没有节点挂载的孤立 mesh ──
console.log('\n【第二层】按网格名直接搜索（含未挂节点的）\n');
for (const mesh of root.listMeshes()) {
  const name = mesh.getName() || '';
  const lower = name.toLowerCase();
  const isTarget = TARGETS.some((t) => lower.includes(t.toLowerCase()));
  if (!isTarget) continue;
  console.log(`■ 网格 "${name}"`);
  describeMesh(mesh);
  console.log('');
}

if (!foundAny) console.log('（未找到匹配的节点，请检查关键词）');

// ── 3. 全局材质 texCoord 分布 ──
console.log('\n【第三层】全部材质的 texCoord 使用分布\n');
const tcCount = new Map();
for (const mat of root.listMaterials()) {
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
    if (!tcCount.has(tc)) tcCount.set(tc, []);
    tcCount.get(tc).push(`${mat.getName()}.${slot}`);
  }
  for (const ext of mat.listExtensions()) {
    const ct = ext.getClearcoatNormalTexture?.();
    const ci = ext.getClearcoatNormalTextureInfo?.();
    if (ct) {
      const tc = ci ? ci.getTexCoord() : 0;
      if (!tcCount.has(tc)) tcCount.set(tc, []);
      tcCount.get(tc).push(`${mat.getName()}.clearcoatNormal`);
    }
  }
}

for (const [tc, users] of [...tcCount.entries()].sort((a, b) => a[0] - b[0])) {
  console.log(`TEXCOORD_${tc}  被 ${users.length} 处使用:`);
  users.forEach((u) => console.log(`    ${u}`));
  console.log('');
}
