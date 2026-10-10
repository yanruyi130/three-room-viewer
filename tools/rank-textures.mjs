import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const doc = await io.read('E:/room/public/room_step1.glb');
const root = doc.getRoot();

const dataT = new Set(), colorT = new Set();
const usage = new Map();
const tag = (t, kind, mat, slot) => {
  if (!t) return;
  (kind==='data'?dataT:colorT).add(t);
  if (!usage.has(t)) usage.set(t, []);
  usage.get(t).push(`${mat.getName()}.${slot}`);
};
for (const mat of root.listMaterials()) {
  tag(mat.getNormalTexture(),'data',mat,'normal');
  tag(mat.getMetallicRoughnessTexture(),'data',mat,'mr');
  tag(mat.getOcclusionTexture(),'data',mat,'ao');
  tag(mat.getBaseColorTexture(),'color',mat,'baseColor');
  tag(mat.getEmissiveTexture(),'color',mat,'emissive');
}

const rows = [];
for (const tex of root.listTextures()) {
  const img = tex.getImage();
  if (!img) continue;
  const md = await sharp(Buffer.from(img)).metadata().catch(()=>({}));
  rows.push({
    bytes: img.byteLength,
    w: md.width, h: md.height, fmt: md.format,
    kind: dataT.has(tex) ? 'DATA' : colorT.has(tex) ? 'COLOR' : 'UNUSED',
    uses: (usage.get(tex)||[]).join(', ') || '(未引用)',
    name: tex.getName(),
  });
}
rows.sort((a,b)=>b.bytes-a.bytes);
console.log(`总 ${rows.length} 张`);
console.log(`\n${'大小'.padStart(9)}  ${'分辨率'.padEnd(11)} ${'类型'.padEnd(7)} 用途`);
rows.slice(0, 32).forEach(r => {
  console.log(`${(r.bytes/1024).toFixed(0).padStart(8)}KB  ${(r.w+'x'+r.h).padEnd(11)} ${r.kind.padEnd(7)} ${r.uses.slice(0,58)}`);
});

const byKind = {};
for (const r of rows) { byKind[r.kind] = byKind[r.kind] || {n:0,b:0}; byKind[r.kind].n++; byKind[r.kind].b += r.bytes; }
console.log('\n分类合计:');
for (const [k,v] of Object.entries(byKind)) console.log(`  ${k.padEnd(8)} ${String(v.n).padStart(3)} 张  ${(v.b/1024/1024).toFixed(2)} MB`);

// 大尺寸统计
const bySize = {};
for (const r of rows) { const k = `${r.w}x${r.h}`; bySize[k] = bySize[k] || {n:0,b:0}; bySize[k].n++; bySize[k].b += r.bytes; }
console.log('\n按分辨率合计:');
Object.entries(bySize).sort((a,b)=>b[1].b-a[1].b).forEach(([k,v]) => console.log(`  ${k.padEnd(11)} ${String(v.n).padStart(3)} 张  ${(v.b/1024/1024).toFixed(2)} MB`));
