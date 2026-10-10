/**
 * 检查指定材质是否被任何网格的 primitive 实际使用
 * 用于判断 prune 删掉的材质是冗余还是真丢失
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

const usage = new Map();
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const m = prim.getMaterial();
    if (m) usage.set(m.getName(), (usage.get(m.getName()) || 0) + 1);
  }
}

const suspects = process.argv.slice(3);
console.log('\n材质名'.padEnd(50) + '被使用次数');
console.log('-'.repeat(70));
for (const name of suspects) {
  const cnt = usage.get(name) || 0;
  console.log(name.padEnd(48) + (cnt === 0 ? '0  ← 未被任何网格使用（冗余）' : cnt));
}

// 顺便列出全部材质的使用情况
console.log('\n\n全部材质使用情况：');
console.log('-'.repeat(70));
const sorted = [...usage.entries()].sort((a, b) => b[1] - a[1]);
for (const [name, cnt] of sorted) {
  console.log(`${name.padEnd(48)}${cnt}`);
}
const total = root.listMaterials().length;
console.log(`\n材质总数: ${total}，被使用的: ${usage.size}`);
