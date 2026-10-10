import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const doc = await io.read('E:/room/public/room_v3.glb');
const r = doc.getRoot();

// 建立 texture -> 材质槽 映射
const map = new Map();
for (const m of r.listMaterials()) {
  for (const [slot, fn] of [['baseColor',x=>x.getBaseColorTexture()],['mr',x=>x.getMetallicRoughnessTexture()],['normal',x=>x.getNormalTexture()],['ao',x=>x.getOcclusionTexture()],['emissive',x=>x.getEmissiveTexture()]]) {
    const t = fn(m); if(!t)continue;
    if(!map.has(t)) map.set(t,[]);
    map.get(t).push(`${m.getName()}.${slot}`);
  }
}

console.log('══════ room_v3.glb 完整验证 ══════');
console.log(`节点 ${r.listNodes().length}  网格 ${r.listMeshes().length}  材质 ${r.listMaterials().length}  纹理 ${r.listTextures().length}`);

// 1. 空白图检测（关键！）
let blanks = 0;
const suspicious = [];
for (const t of r.listTextures()) {
  const img = t.getImage(); if(!img) continue;
  const md = await sharp(Buffer.from(img)).metadata().catch(()=>null);
  if (!md?.width) { suspicious.push({n:(map.get(t)||['?'])[0], why:'无法解码'}); continue; }
  const st = await sharp(Buffer.from(img)).stats();
  const flat = st.channels.every(c => c.max - c.min < 3);
  if (flat && img.byteLength > 0) {
    // 纯色图：只有体积 <2KB 才合理
    if (img.byteLength > 4096) suspicious.push({ n:(map.get(t)||['?'])[0], why:`纯色但占用 ${(img.byteLength/1024).toFixed(0)}KB` });
  }
  if (img.byteLength < 2048 && md.width >= 512) {
    // 小体积 + 大尺寸 = 可疑
    if (!flat) { blanks++; suspicious.push({ n:(map.get(t)||['?'])[0], why:`${(img.byteLength/1024).toFixed(1)}KB 却有内容 ${md.width}x${md.height}` }); }
  }
}

// 2. 关键材质检查
console.log('\n关键材质贴图状态:');
const KEYS=['Metal_Textured_blue.001','Metal_Textured_white','BASE','Material.001','Material.002','DefaultMaterial.001','Clock.001','body','Stikers'];
for (const m of r.listMaterials()) {
  if (!KEYS.some(k=>m.getName().startsWith(k))) continue;
  const parts = [];
  for (const [slot, fn] of [['base',x=>x.getBaseColorTexture()],['mr',x=>x.getMetallicRoughnessTexture()],['nor',x=>x.getNormalTexture()],['ao',x=>x.getOcclusionTexture()]]) {
    const t = fn(m); if(!t) continue;
    const img = t.getImage();
    const md = img ? await sharp(Buffer.from(img)).metadata().catch(()=>({})) : {};
    const st = img ? await sharp(Buffer.from(img)).stats().catch(()=>null) : null;
    const flat = st ? st.channels.every(c=>c.max-c.min<3) : false;
    parts.push(`${slot}:${img?(img.byteLength/1024).toFixed(0)+'KB/'+(md.width||'?')+'x'+(md.height||'?')+(flat?'[纯色]':''):'—'}`);
  }
  console.log(`  ${m.getName().padEnd(24)} ${parts.join('  ')}`);
}

// 3. 全图格式
const fmt={};
for (const t of r.listTextures()) {
  const img=t.getImage(); if(!img)continue;
  const h=Buffer.from(img.slice(0,4)).toString('hex');
  const f = h.startsWith('ffd8ff')?'JPEG': h.startsWith('89504e47')?'PNG': Buffer.from(img.slice(0,4)).toString('ascii')==='RIFF'?'WebP':'?';
  fmt[f]=(fmt[f]||0)+1;
}
console.log(`\n图片格式: ${JSON.stringify(fmt)}`);

// 4. UV 套数
const tc=new Set();
for(const m of r.listMeshes()) for(const p of m.listPrimitives()) for(const s of p.listSemantics()) if(s.startsWith('TEXCOORD')) tc.add(s);
console.log(`UV 套数: ${[...tc].sort().join(', ')}`);

if (suspicious.length) {
  console.log(`\n⚠ 可疑贴图 ${suspicious.length} 张:`);
  suspicious.slice(0,20).forEach(s=>console.log(`   ${s.n} — ${s.why}`));
} else {
  console.log('\n✅ 未发现空白/损坏贴图');
}
