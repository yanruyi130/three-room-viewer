import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

// 从原始文件取真值
const orig = await io.read('E:/blender材料/room_原版.glb');
for (const m of orig.getRoot().listMaterials()) {
  if (m.getName() !== 'Metal_Textured_blue.001') continue;
  const t = m.getNormalTexture();
  const img = t.getImage();
  const st = await sharp(Buffer.from(img)).stats();
  console.log(`【原版】Metal_Textured_blue.001.normal  ${img.byteLength}字节 ${t.getMimeType()}`);
  const md = await sharp(Buffer.from(img)).metadata();
  console.log(`  ${md.width}x${md.height} ${md.format}`);
  st.channels.forEach((c,i)=>console.log(`  通道${i}: min=${c.min} max=${c.max} mean=${c.mean.toFixed(1)}`));
  const flat = st.channels.every(c=>c.max-c.min<3);
  console.log(`  ${flat?'纯色':'有内容'}`);
}

// 当前 v3 的
const v3 = await io.read('E:/room/public/room_v3.glb');
for (const m of v3.getRoot().listMaterials()) {
  if (m.getName() !== 'Metal_Textured_blue.001') continue;
  const t = m.getNormalTexture();
  const img = t.getImage();
  const st = await sharp(Buffer.from(img)).stats();
  console.log(`\n【v3】Metal_Textured_blue.001.normal  ${img.byteLength}字节 ${t.getMimeType()}`);
  const md = await sharp(Buffer.from(img)).metadata();
  console.log(`  ${md.width}x${md.height} ${md.format}`);
  st.channels.forEach((c,i)=>console.log(`  通道${i}: min=${c.min} max=${c.max} mean=${c.mean.toFixed(1)}`));
}
