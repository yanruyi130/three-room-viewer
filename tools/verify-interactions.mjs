/**
 * 交互对象自检脚本（只读，不修改任何文件）
 *
 * 用途：在压缩后的 room.glb 上验证所有交互目标对象是否仍能被正确查找到
 * 原理：模拟 GLTFLoader 的 sanitizeNodeName 规则，遍历场景节点树，
 *       对照 interactions.js 中的 OBJECT_NAMES 逐一验证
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

// ── 复刻 GLTFLoader 的 sanitizeNodeName ──
// three.js 源码：name.replace(/\s/g, '_').replace(/[^\w-]/g, '')
function sanitize(name) {
  return (name || '').replace(/\s/g, '_').replace(/[^\w-]/g, '');
}

// ── 建立名称索引 ──
// 三种来源都要收集：
//   1. Node 名（node.getName()）
//   2. Mesh 名（mesh.getName()，Blender 里未建父级的对象会是 mesh 直接挂场景根）
//   3. 材质名（部分对象只保留材质名，如 note 实际是 Sweep_Mat_0）
const rawNames = new Set();
const cleanNames = new Set();
const nodeList = [];

function collect(name, kind) {
  if (!name) return;
  rawNames.add(name);
  cleanNames.add(sanitize(name));
  nodeList.push({ raw: name, clean: sanitize(name), kind });
}

for (const node of root.listNodes()) collect(node.getName(), 'node');
for (const mesh of root.listMeshes()) collect(mesh.getName(), 'mesh');
for (const mat of root.listMaterials()) collect(mat.getName(), 'material');

// ── interactions.js 中的 OBJECT_NAMES 定义 ──
const OBJECT_NAMES = {
  pillow: ['pillow'],
  chair: ['chair', 'Sketchfab_model'],
  screen: ['screen'],
  clock: ['clock', 'Back_Clock_0'],
  ring: ['ring'],
  box: ['box', 'cabinet'],
  cabinet: ['cabinet'],
  fan: ['fan'],
  fanHead: ['fan_head', 'head'],
  fanBlades: ['fblades', 'fan_blades', 'blades'],
  fanBase: ['fan_base', 'base'],
  cat: ['cat'],
  note: ['note'],
  tv: ['screen001', 'screen.001', 'tv'],
  watering: ['watering top', 'watering', 'polySurface18_water_0'],
  wateringTop: ['watering top', 'top'],
  plant: ['plant.001', 'PLANT', 'plant'],
  recordPlayer: ['player'],
  recordRun: ['run'],
  recordCover: ['cover'],
  lightParts: ['light', 'lamp', 'lit', 'Object_7.001', 'Object_7001'],
  sofa: ['sofa_body', 'sofa body', 'sofa'],
};

console.log('\n═══════════════════════════════════════════════════');
console.log('  交互对象自检报告');
console.log('═══════════════════════════════════════════════════');
console.log(`模型内节点总数: ${nodeList.length}\n`);

let allPass = true;

for (const [key, candidates] of Object.entries(OBJECT_NAMES)) {
  if (key === 'lightParts') {
    // lightParts 是数组查找，逐一检查
    const found = candidates.filter((c) => rawNames.has(c) || cleanNames.has(c));
    const ok = found.length > 0;
    if (!ok) allPass = false;
    console.log(
      `${ok ? '✅' : '❌'} ${key.padEnd(14)} 命中 ${found.length}/${candidates.length}: ${found.join(', ') || '无'}`
    );
    continue;
  }

  // 普通查找：第一个命中的名字即生效（模拟 findObject 逻辑）
  let hit = null;
  for (const c of candidates) {
    if (rawNames.has(c) || cleanNames.has(c)) {
      hit = c;
      break;
    }
  }
  const ok = !!hit;
  if (!ok) allPass = false;
  console.log(`${ok ? '✅' : '❌'} ${key.padEnd(14)} → ${hit || '未找到！候选: ' + candidates.join(' / ')}`);
}

console.log('\n═══════════════════════════════════════════════════');
console.log(allPass ? '  结论：全部交互对象均存在 ✅' : '  结论：存在缺失对象，需要检查 ❌');
console.log('═══════════════════════════════════════════════════\n');

// ── 额外：列出所有节点名（便于排查） ──
console.log('场景全部节点名（原始名 → 净化名）：');
nodeList
  .filter((n) => n.raw)
  .forEach((n) => {
    const changed = n.raw !== n.clean ? `  →  ${n.clean}` : '';
    console.log(`  ${n.raw}${changed}`);
  });
