import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

console.log('读取 room.glb ...');
const doc = await io.read('E:/room/public/room.glb');
const r = doc.getRoot();
const before = { nodes: r.listNodes().map(n=>n.getName()), meshes: r.listMeshes().map(m=>m.getName()), mats: r.listMaterials().map(m=>m.getName()) };

const TEX = [['baseColor','getBaseColorTexture','getBaseColorTextureInfo'],['metallicRoughness','getMetallicRoughnessTexture','getMetallicRoughnessTextureInfo'],['normal','getNormalTexture','getNormalTextureInfo'],['occlusion','getOcclusionTexture','getOcclusionTextureInfo'],['emissive','getEmissiveTexture','getEmissiveTextureInfo']];

// ── 步骤 A：修复 texCoord 错配 ──
// 收集每个材质被哪些图元使用，以及这些图元有哪些 UV 语义
const matPrims = new Map(); // matName -> [{prim, semantics:Set}]
for (const mesh of r.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const m = prim.getMaterial(); if (!m) continue;
    if (!matPrims.has(m.getName())) matPrims.set(m.getName(), []);
    matPrims.get(m.getName()).push({ prim, sem: new Set(prim.listSemantics()), mesh: mesh.getName() });
  }
}

console.log('\n══ 修复 texCoord 错配 ══');
let fixed = 0;
for (const m of r.listMaterials()) {
  const prims = matPrims.get(m.getName());
  if (!prims?.length) continue;

  // 该材质所有纹理槽引用的 texCoord
  const slots = [];
  for (const [slot, g, gi] of TEX) {
    const t = m[g](); if (!t) continue;
    const info = m[gi]();
    slots.push({ slot, gi, tc: info?.getTexCoord?.() ?? 0, info });
  }

  // 所有使用该材质的图元中，可用的 TEXCOORD 集合（取交集）
  let common = null;
  for (const { sem } of prims) {
    const uvs = new Set([...sem].filter(s=>s.startsWith('TEXCOORD')));
    if (common === null) common = uvs;
    else for (const u of [...common]) if (!uvs.has(u)) common.delete(u);
  }
  if (!common) common = new Set(['TEXCOORD_0']);

  for (const { slot, tc, info } of slots) {
    const want = `TEXCOORD_${tc}`;
    if (common.has(want)) continue;
    // 错配！回退到 TEXCOORD_0
    const info2 = m[TEX.find(x=>x[0]===slot)[2]]();
    info2.setTexCoord(0);
    console.log(`  ✗→✓ ${m.getName()}.${slot}: TEXCOORD_${tc} → TEXCOORD_0（该材质图元只有 [${[...common].join(',')}]）`);
    fixed++;
  }
}
console.log(`修复 ${fixed} 处错配`);

// ── 步骤 B：清理冗余 UV（保留被引用且存在的）──
console.log('\n══ 清理冗余 UV 套数 ══');
// 重新收集引用（修复后）
const usedTC = new Set([0]);
for (const m of r.listMaterials()) for (const [, g, gi] of TEX) { const t=m[g](); if(!t)continue; const i=m[gi](); if(i?.getTexCoord) usedTC.add(i.getTexCoord()); }
console.log(`需要保留的 texCoord: ${[...usedTC].sort().join(', ')}`);

// 检查是否有空洞需重映射
const sorted = [...usedTC].sort((a,b)=>a-b);
const holes = [];
for (let i=0;i<=sorted[sorted.length-1];i++) if (!usedTC.has(i)) holes.push(i);
console.log(`空洞: ${holes.length?holes.join(', '):'无'}`);
const remap = new Map(sorted.map((o,i)=>[o,i]));
if (holes.length) console.log(`重映射: ${[...remap].map(([o,n])=>`${o}→${n}`).join(', ')}`);

let removedBytes = 0, removedCount = 0;
for (const mesh of r.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const toProcess = [];
    for (const sem of prim.listSemantics()) {
      if (!sem.startsWith('TEXCOORD')) continue;
      const n = parseInt(sem.replace('TEXCOORD_',''));
      if (!usedTC.has(n)) {
        // 删除
        const acc = prim.getAttribute(sem);
        removedBytes += acc?.getArray()?.byteLength || 0;
        prim.setAttribute(sem, null); acc?.dispose(); removedCount++;
      } else if (remap.get(n) !== n) {
        toProcess.push([sem, `TEXCOORD_${remap.get(n)}`]);
      }
    }
    for (const [oldSem, newSem] of toProcess) {
      const acc = prim.getAttribute(oldSem);
      prim.setAttribute(newSem, acc);
      prim.setAttribute(oldSem, null);
    }
  }
}
console.log(`删除 ${removedCount} 个冗余 UV，省 ${(removedBytes/1024/1024).toFixed(2)}MB`);

// 材质侧重映射
if (holes.length) {
  for (const m of r.listMaterials()) {
    for (const [, g, gi] of TEX) {
      const t = m[g](); if(!t)continue;
      const info = m[gi]();
      if (!info?.getTexCoord) continue;
      const old = info.getTexCoord();
      if (remap.has(old) && remap.get(old) !== old) info.setTexCoord(remap.get(old));
    }
  }
}

const out = 'E:/room/public/room_fix.glb';
await io.write(out, doc);
console.log(`\n✅ ${out}  ${(fs.statSync(out).size/1024/1024).toFixed(2)} MB`);

// ── 验证 ──
const d2 = await io.read(out); const r2 = d2.getRoot();
console.log('\n══ 验证 ══');
for (const [k,list] of [['节点',before.nodes],['网格',before.meshes],['材质',before.mats]]) {
  const now = k==='节点'?r2.listNodes().map(n=>n.getName()) : k==='网格'?r2.listMeshes().map(m=>m.getName()) : r2.listMaterials().map(m=>m.getName());
  console.log(`  ${k}: ${list.length}→${now.length} 丢失 ${list.filter(x=>!now.includes(x)).length}`);
}
const dist={};
for(const mesh of r2.listMeshes()) for(const p of mesh.listPrimitives()){ const u=p.listSemantics().filter(s=>s.startsWith('TEXCOORD')); const k=u.length+'套'; dist[k]=(dist[k]||0)+1; }
console.log(`  UV 分布: ${JSON.stringify(dist)}`);

// 再检查错配
const mp = new Map();
for(const mesh of r2.listMeshes()) for(const p of mesh.listPrimitives()){ const m=p.getMaterial(); if(!m)continue; if(!mp.has(m.getName()))mp.set(m.getName(),new Set()); for(const s of p.listSemantics()) mp.get(m.getName()).add(s); }
let bad=0;
for(const m of r2.listMaterials()) for(const [slot,g,gi] of TEX){ const t=m[g](); if(!t)continue; const tc=m[gi]()?.getTexCoord?.()??0; if(!mp.get(m.getName())?.has(`TEXCOORD_${tc}`)){ console.log(`  ✗ ${m.getName()}.${slot} 仍错配`); bad++; } }
console.log(`  ${bad?`✗ ${bad} 处错配`:'✓ 无错配'}`);
