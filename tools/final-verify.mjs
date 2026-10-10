import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const doc = await io.read('E:/room/public/room_opt.glb');
const r = doc.getRoot();

console.log('══════ 最终文件体检 ══════');
console.log(`文件: room_opt.glb`);
console.log(`节点 ${r.listNodes().length}  网格 ${r.listMeshes().length}  材质 ${r.listMaterials().length}  纹理 ${r.listTextures().length}`);
console.log(`扩展: ${r.listExtensionsUsed().map(e=>e.extensionName).join(', ')}`);

// 图片格式 + 空白图检查
const fmt={}; const tiny=[];
for (const t of r.listTextures()) {
  const img=t.getImage(); if(!img)continue;
  const h=Buffer.from(img.slice(0,4)).toString('hex');
  const f = h.startsWith('ffd8ff')?'JPEG': h.startsWith('89504e47')?'PNG': Buffer.from(img.slice(0,4)).toString('ascii')==='RIFF'?'WebP':'?';
  fmt[f]=(fmt[f]||0)+1;
  if (img.byteLength < 2048) {
    const md = await sharp(Buffer.from(img)).metadata().catch(()=>({}));
    tiny.push(`${(img.byteLength/1024).toFixed(1)}KB ${md.width}x${md.height} ${f}`);
  }
}
console.log(`图片格式: ${JSON.stringify(fmt)}`);
console.log(`异常小图(<2KB): ${tiny.length} 张 ${tiny.length?'— '+tiny.join(' | '):'✓'}`);

// UV 套数
const tc=new Set();
for(const m of r.listMeshes()) for(const p of m.listPrimitives()) for(const s of p.listSemantics()) if(s.startsWith('TEXCOORD')) tc.add(s);
console.log(`UV 套数: ${[...tc].sort().join(', ')} (原有 8 套已清理)`);

// 交互对象（用真实节点名）
const realNames = r.listNodes().map(n=>n.getName());
console.log(`\n交互对象节点 (前 30):`);
realNames.slice(0,30).forEach(n=>console.log(`   ${n}`));

// 关键贴图状态
console.log(`\n关键材质贴图状态:`);
const KEYS=['Metal_Textured_blue.001','Metal_Textured_white','BASE','Material.001','Material.002','DefaultMaterial.001','Material_0'];
for(const m of r.listMaterials()){
  if(!KEYS.some(k=>m.getName().startsWith(k)))continue;
  const parts=[];
  for(const [n,fn] of [['base',m.getBaseColorTexture],['mr',m.getMetallicRoughnessTexture],['nor',m.getNormalTexture],['ao',m.getOcclusionTexture]]){
    const t=fn.call(m); if(!t)continue;
    const img=t.getImage(); const md=img?await sharp(Buffer.from(img)).metadata().catch(()=>({})):{};
    parts.push(`${n}:${img?(img.byteLength/1024).toFixed(0)+'KB/'+(md.width||'?')+'x'+(md.height||'?'):'—'}`);
  }
  console.log(`   ${m.getName().padEnd(24)} ${parts.join('  ')}`);
}
