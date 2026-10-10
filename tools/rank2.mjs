import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const doc = await io.read('E:/room/public/room_slim.glb');
const root = doc.getRoot();
const dataT=new Set(),colorT=new Set(),usage=new Map();
const tag=(t,k,m,s)=>{if(!t)return;(k==='data'?dataT:colorT).add(t);if(!usage.has(t))usage.set(t,[]);usage.get(t).push(`${m.getName()}.${s}`);};
for(const mat of root.listMaterials()){
  tag(mat.getNormalTexture(),'data',mat,'normal');
  tag(mat.getMetallicRoughnessTexture(),'data',mat,'mr');
  tag(mat.getOcclusionTexture(),'data',mat,'ao');
  tag(mat.getBaseColorTexture(),'color',mat,'baseColor');
  tag(mat.getEmissiveTexture(),'color',mat,'emissive');
}
const rows=[];
for(const tex of root.listTextures()){
  const img=tex.getImage(); if(!img)continue;
  const md=await sharp(Buffer.from(img)).metadata().catch(()=>({}));
  rows.push({b:img.byteLength,w:md.width,h:md.height,k:dataT.has(tex)?'DATA':colorT.has(tex)?'COLOR':'UNUSED',
    u:(usage.get(tex)||[]).join(', ')||'(未引用)'});
}
rows.sort((a,b)=>b.b-a.b);
console.log(`${'大小'.padStart(9)}  ${'分辨率'.padEnd(11)} 类型    用途`);
rows.slice(0,28).forEach(r=>console.log(`${(r.b/1024).toFixed(0).padStart(8)}KB  ${(r.w+'x'+r.h).padEnd(11)} ${r.k.padEnd(7)} ${r.u.slice(0,52)}`));

const by=()=>{const o={};for(const r of rows){o[r.k]=o[r.k]||{n:0,b:0};o[r.k].n++;o[r.k].b+=r.b;}return o;};
console.log('\n分类:');
for(const[k,v]of Object.entries(by()))console.log(`  ${k.padEnd(8)} ${String(v.n).padStart(3)} 张  ${(v.b/1024/1024).toFixed(2)} MB`);

// 几何数据大小
let geo=0;
for(const acc of root.listAccessors()) geo += acc.getArray()?.byteLength || 0;
console.log(`\n几何数据(accessor): ${(geo/1024/1024).toFixed(2)} MB`);
let texTotal=0; for(const t of root.listTextures()) texTotal += t.getImage()?.byteLength||0;
console.log(`纹理数据: ${(texTotal/1024/1024).toFixed(2)} MB`);
