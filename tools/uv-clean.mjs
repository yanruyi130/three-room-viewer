import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

console.log('读取 room_slim.glb ...');
const doc = await io.read('E:/room/public/room_slim.glb');
const root = doc.getRoot();

const beforeNames = {
  nodes: root.listNodes().map(n=>n.getName()),
  meshes: root.listMeshes().map(m=>m.getName()),
  mats: root.listMaterials().map(m=>m.getName()),
};

// ===== 1. 找出被材质引用的 texCoord 索引 =====
const usedTC = new Set([0]); // TEXCOORD_0 永远是基准
const INFOS = [
  m=>m.getBaseColorTextureInfo(), m=>m.getMetallicRoughnessTextureInfo(),
  m=>m.getNormalTextureInfo(), m=>m.getOcclusionTextureInfo(), m=>m.getEmissiveTextureInfo(),
];
for (const mat of root.listMaterials())
  for (const fn of INFOS) { const i = fn(mat); if (i?.getTexCoord) usedTC.add(i.getTexCoord()); }
console.log(`被引用的 UV 套数: ${[...usedTC].sort().join(', ')}`);

// ===== 2. 删除未被引用的 TEXCOORD =====
let removedBytes = 0, removedCount = 0;
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    for (const sem of prim.listSemantics()) {
      if (!sem.startsWith('TEXCOORD')) continue;
      const n = parseInt(sem.replace('TEXCOORD_',''));
      if (usedTC.has(n)) continue;
      const acc = prim.getAttribute(sem);
      removedBytes += acc?.getArray()?.byteLength || 0;
      prim.setAttribute(sem, null);
      acc?.dispose();
      removedCount++;
    }
  }
}
console.log(`删除 ${removedCount} 个冗余 UV 属性，省 ${(removedBytes/1024/1024).toFixed(2)} MB`);

// ===== 3. 检查 texCoord 索引是否有空洞（如只剩 0 和 1，无需重映射；若有空洞需重映射） =====
const maxTC = Math.max(...usedTC);
const holes = [];
for (let i = 0; i <= maxTC; i++) if (!usedTC.has(i)) holes.push(i);
console.log(`texCoord 索引空洞: ${holes.length ? holes.join(', ') : '无'}`);
if (holes.length) {
  // 建立 old → new 映射
  const sorted = [...usedTC].sort((a,b)=>a-b);
  const map = new Map(sorted.map((old, i) => [old, i]));
  console.log(`重映射: ${[...map].map(([o,n])=>`${o}→${n}`).join(', ')}`);
  // 重映射材质
  for (const mat of root.listMaterials()) {
    for (const [getI, setI] of [
      [m=>m.getBaseColorTextureInfo(), (m,v)=>m.getBaseColorTextureInfo().setTexCoord(v)],
      [m=>m.getMetallicRoughnessTextureInfo(), (m,v)=>m.getMetallicRoughnessTextureInfo().setTexCoord(v)],
      [m=>m.getNormalTextureInfo(), (m,v)=>m.getNormalTextureInfo().setTexCoord(v)],
      [m=>m.getOcclusionTextureInfo(), (m,v)=>m.getOcclusionTextureInfo().setTexCoord(v)],
      [m=>m.getEmissiveTextureInfo(), (m,v)=>m.getEmissiveTextureInfo().setTexCoord(v)],
    ]) {
      const info = getI(mat);
      if (!info) continue;
      const old = info.getTexCoord();
      if (map.has(old) && map.get(old) !== old) setI(mat, map.get(old));
    }
  }
  // 重映射图元属性名
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const plan = [];
      for (const sem of prim.listSemantics()) {
        if (!sem.startsWith('TEXCOORD')) continue;
        const old = parseInt(sem.replace('TEXCOORD_',''));
        if (!usedTC.has(old)) continue;
        plan.push([sem, `TEXCOORD_${map.get(old)}`]);
      }
      for (const [oldSem, newSem] of plan) {
        if (oldSem === newSem) continue;
        const acc = prim.getAttribute(oldSem);
        prim.setAttribute(newSem, acc);
        prim.setAttribute(oldSem, null);
      }
    }
  }
}

const out = 'E:/room/public/room_uvclean.glb';
await io.write(out, doc);
console.log(`\n✅ 输出: ${out}  ${(fs.statSync(out).size/1024/1024).toFixed(2)} MB`);

// ===== 4. 校验 =====
const d2 = await io.read(out);
const r2 = d2.getRoot();
console.log('\n===== 名称完整性 =====');
for (const [k, list] of [['nodes', beforeNames.nodes],['meshes', beforeNames.meshes],['mats', beforeNames.mats]]) {
  const now = k==='nodes'?r2.listNodes().map(n=>n.getName()) : k==='meshes'?r2.listMeshes().map(m=>m.getName()) : r2.listMaterials().map(m=>m.getName());
  const miss = list.filter(x=>!now.includes(x));
  console.log(`  ${k}: ${list.length} → ${now.length}  丢失: ${miss.length?miss.join(', '):'无 ✓'}`);
}
const tcNow = new Set();
for (const mesh of r2.listMeshes()) for (const prim of mesh.listPrimitives())
  for (const sem of prim.listSemantics()) if (sem.startsWith('TEXCOORD')) tcNow.add(sem);
console.log(`  剩余 UV 套数: ${[...tcNow].sort().join(', ')}`);
const usedNow = new Set();
for (const mat of r2.listMaterials()) for (const fn of INFOS) { const i=fn(mat); if(i?.getTexCoord) usedNow.add(i.getTexCoord()); }
console.log(`  材质引用: ${[...usedNow].sort().join(', ')}`);
let geo=0; for(const m of r2.listMeshes()) for(const p of m.listPrimitives()){ if(p.getIndices()) geo+=p.getIndices().getArray()?.byteLength||0; for(const s of p.listSemantics()) geo+=p.getAttribute(s).getArray()?.byteLength||0; }
console.log(`  几何总字节: ${(geo/1024/1024).toFixed(2)} MB`);
