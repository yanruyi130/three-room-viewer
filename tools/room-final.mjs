import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const doc = await io.read('E:/room/public/room_uvclean.glb');
const r = doc.getRoot();

let tex=0, geo=0;
for (const t of r.listTextures()) tex += t.getImage()?.byteLength||0;
for (const m of r.listMeshes()) for (const p of m.listPrimitives()) {
  if (p.getIndices()) geo += p.getIndices().getArray()?.byteLength||0;
  for (const s of p.listSemantics()) geo += p.getAttribute(s).getArray()?.byteLength||0;
}
console.log(`当前: 文件 ${(fs.statSync('E:/room/public/room_uvclean.glb').size/1024/1024).toFixed(2)}MB = 几何 ${(geo/1024/1024).toFixed(2)}MB + 纹理 ${(tex/1024/1024).toFixed(2)}MB`);

// 列出 DATA 类按体积排序，找出可以进一步降级的
const dataT=new Set(),colorT=new Set(),usage=new Map();
const tag=(t,k,m,s)=>{if(!t)return;(k==='data'?dataT:colorT).add(t);if(!usage.has(t))usage.set(t,[]);usage.get(t).push(`${m.getName()}.${s}`);};
for(const m of r.listMaterials()){
  tag(m.getNormalTexture(),'data',m,'normal'); tag(m.getMetallicRoughnessTexture(),'data',m,'mr');
  tag(m.getOcclusionTexture(),'data',m,'ao'); tag(m.getBaseColorTexture(),'color',m,'baseColor');
  tag(m.getEmissiveTexture(),'color',m,'emissive');
}
const rows=[];
for(const t of r.listTextures()){
  const img=t.getImage(); if(!img)continue;
  const md=await sharp(Buffer.from(img)).metadata().catch(()=>({}));
  rows.push({t,b:img.byteLength,w:md.width,h:md.height,fmt:md.format,k:dataT.has(t)?'DATA':colorT.has(t)?'COLOR':'UNUSED',
    u:(usage.get(t)||[]).join(', ')||'(未引用)'});
}
rows.sort((a,b)=>b.b-a.b);
console.log(`\n前 20 大纹理:`);
rows.slice(0,20).forEach(x=>console.log(`  ${(x.b/1024).toFixed(0).padStart(5)}KB ${(x.w+'x'+x.h).padEnd(11)} ${x.fmt.padEnd(5)} ${x.k.padEnd(6)} ${x.u.slice(0,48)}`));

// 未引用的直接删
let del=0;
for (const t of r.listTextures()) if (!usage.has(t)) { del += t.getImage()?.byteLength||0; t.dispose(); }
console.log(`\n删除未引用纹理: ${(del/1024/1024).toFixed(2)} MB`);
