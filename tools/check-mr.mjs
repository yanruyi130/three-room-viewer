import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const TEX_SEM = [['baseColor','getBaseColorTexture'],['mr','getMetallicRoughnessTexture'],['normal','getNormalTexture'],['ao','getOcclusionTexture']];

async function dump(path, label, matName) {
  const doc = await io.read(path);
  for (const m of doc.getRoot().listMaterials()) {
    if (m.getName() !== matName) continue;
    console.log(`\n【${label}】${matName}`);
    console.log(`  baseColorFactor: [${m.getBaseColorFactor().map(v=>v.toFixed(3)).join(', ')}]`);
    console.log(`  metallic=${m.getMetallicFactor()}  roughness=${m.getRoughnessFactor()}`);
    for (const [slot, get] of TEX_SEM) {
      const t = m[get]();
      if (!t) continue;
      const img = t.getImage();
      const md = await sharp(Buffer.from(img)).metadata();
      const st = await sharp(Buffer.from(img)).stats();
      const flat = st.channels.every(c=>c.max-c.min<3);
      const info = slot==='normal'?m.getNormalTextureInfo():slot==='ao'?m.getOcclusionTextureInfo():slot==='baseColor'?m.getBaseColorTextureInfo():m.getMetallicRoughnessTextureInfo();
      console.log(`  ${slot.padEnd(8)} ${(img.byteLength/1024).toFixed(1).padStart(7)}KB ${md.width}x${md.height} ${md.format.padEnd(5)} texCoord=${info?.getTexCoord?.() ?? 0} ${flat?'[纯色'+' '+st.channels.map(c=>c.min+'~'+c.max).join('/')+']':'[有内容]'}`);
      if (flat) {
        // 采样几个像素看颜色
        const px = await sharp(Buffer.from(img)).resize(1,1).raw().toBuffer();
        console.log(`           平均色 RGB(${px[0]},${px[1]},${px[2]})`);
      }
    }
  }
}

await dump('E:/blender材料/room_原版.glb','原版', 'Metal_Textured_blue.001');
await dump('E:/room/public/room_v3.glb','v3', 'Metal_Textured_blue.001');
await dump('E:/room/public/room.glb','你导出的坏版本', 'Metal_Textured_blue.001');
