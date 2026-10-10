import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const TEX = [['baseColor','getBaseColorTexture','getBaseColorTextureInfo'],['mr','getMetallicRoughnessTexture','getMetallicRoughnessTextureInfo'],['normal','getNormalTexture','getNormalTextureInfo'],['ao','getOcclusionTexture','getOcclusionTextureInfo'],['emissive','getEmissiveTexture','getEmissiveTextureInfo']];

async function scan(path, label, nodeFilter) {
  const doc = await io.read(path);
  const r = doc.getRoot();
  console.log(`\n${'='.repeat(76)}\n【${label}】\n${'='.repeat(76)}`);
  for (const node of r.listNodes()) {
    const n = node.getName();
    if (!nodeFilter.test(n)) continue;
    const mesh = node.getMesh();
    console.log(`节点 "${n}"  mesh=${mesh?.getName()||'(无)'}`);
    if (!mesh) continue;
    for (const prim of mesh.listPrimitives()) {
      const m = prim.getMaterial();
      if (!m) continue;
      const bc = m.getBaseColorFactor();
      console.log(`  材质 "${m.getName()}"`);
      console.log(`    baseColorFactor=[${bc.map(v=>v.toFixed(3)).join(', ')}]  metal=${m.getMetallicFactor().toFixed(3)} rough=${m.getRoughnessFactor().toFixed(3)}`);
      console.log(`    双面=${m.getDoubleSided()}  alphaMode=${m.getAlphaMode()}`);
      for (const [slot, g, gi] of TEX) {
        const t = m[g](); if (!t) continue;
        const img = t.getImage();
        const md = await sharp(Buffer.from(img)).metadata();
        const info = m[gi]();
        const hasKHR = t.getExtras();
        console.log(`    ${slot.padEnd(9)} ${(img.byteLength/1024).toFixed(1).padStart(7)}KB ${md.width}x${md.height} ${md.format.padEnd(4)} texCoord=${info?.getTexCoord?.()??'?'}`);
      }
      // KHR_texture_transform
      for (const [slot, g, gi] of TEX) {
        const t = m[g](); if(!t)continue;
        const info = m[gi]();
        const tr = info?.getExtension?.('KHR_texture_transform');
        if (tr) console.log(`    ${slot} KHR_texture_transform: scale=[${tr.getScale().map(v=>v.toFixed(2))}] offset=[${tr.getOffset().map(v=>v.toFixed(2))}] rotation=${tr.getRotation()}`);
      }
      // 其他扩展
      for (const ext of m.listExtensions()) {
        if (ext.extensionName === 'KHR_texture_transform') continue;
        const extra = {};
        for (const k of ['getClearcoatFactor','getClearcoatRoughnessFactor','getTransmissionFactor','getEmissiveStrength','getSpecularFactor','getIor']) {
          if (ext[k]) { try { extra[k.replace('get','')] = ext[k](); } catch(e){} }
        }
        console.log(`    扩展 ${ext.extensionName}: ${JSON.stringify(extra)}`);
      }
      console.log('');
    }
  }
}

await scan('E:/blender材料/room_原版.glb','原版', /cabinet|Object_35|Object_6|Object_14|Object_16/i);
await scan('E:/room/public/room_v3.glb','v3', /cabinet|Object_35|Object_6|Object_14|Object_16/i);
