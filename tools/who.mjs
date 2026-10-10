import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const P = 'E:/room/public/room.glb';
const st = fs.statSync(P);
console.log(`room.glb: ${(st.size/1024/1024).toFixed(2)}MB  修改 ${st.mtime.toLocaleString('zh-CN')}`);

const doc = await io.read(P);
const r = doc.getRoot();
console.log(`生成器: ${r.getAsset().generator}`);
console.log(`节点 ${r.listNodes().length} 网格 ${r.listMeshes().length} 材质 ${r.listMaterials().length} 纹理 ${r.listTextures().length}`);
console.log(`扩展: ${r.listExtensionsUsed().map(e=>e.extensionName).join(', ')}`);

const fmt={}; const tiny=[];
for (const t of r.listTextures()) {
  const img=t.getImage(); if(!img)continue;
  const h=Buffer.from(img.slice(0,4)).toString('hex');
  const f = h.startsWith('ffd8ff')?'JPEG': h.startsWith('89504e47')?'PNG': Buffer.from(img.slice(0,4)).toString('ascii')==='RIFF'?'WebP':'?';
  fmt[f]=(fmt[f]||0)+1;
  if (img.byteLength < 2048) {
    const md = await sharp(Buffer.from(img)).metadata().catch(()=>({}));
    tiny.push(`${(img.byteLength/1024).toFixed(1)}KB ${md.width}x${md.height}`);
  }
}
console.log(`图片格式: ${JSON.stringify(fmt)}`);
console.log(`<2KB 小图: ${tiny.length} 张 — ${tiny.join(' | ')}`);

const tc={};
for(const m of r.listMeshes()) for(const p of m.listPrimitives()){ const u=p.listSemantics().filter(s=>s.startsWith('TEXCOORD')); tc[u.length+'套']=(tc[u.length+'套']||0)+1; }
console.log(`UV 分布: ${JSON.stringify(tc)}`);

console.log('\n── 柜子与 body 相关材质 ──');
const TEX=[['base','getBaseColorTexture','getBaseColorTextureInfo'],['mr','getMetallicRoughnessTexture','getMetallicRoughnessTextureInfo'],['nor','getNormalTexture','getNormalTextureInfo'],['ao','getOcclusionTexture','getOcclusionTextureInfo']];
for (const m of r.listMaterials()) {
  if (!/Metal_Textured|BASE|DefaultMaterial|material\.001/i.test(m.getName())) continue;
  const bc=m.getBaseColorFactor();
  const parts=[];
  for(const [s,g,gi] of TEX){ const t=m[g](); if(!t)continue; const img=t.getImage(); const md=await sharp(Buffer.from(img)).metadata().catch(()=>({})); parts.push(`${s}:${(img.byteLength/1024).toFixed(1)}KB/${md.width}x${md.height}/tc${m[gi]()?.getTexCoord?.()??0}`); }
  console.log(`  ${m.getName().padEnd(24)} bcFactor=[${bc.map(v=>v.toFixed(2)).join(',')}] m=${m.getMetallicFactor().toFixed(3)} r=${m.getRoughnessFactor().toFixed(3)}`);
  if(parts.length) console.log(`      ${parts.join('  ')}`);
}
