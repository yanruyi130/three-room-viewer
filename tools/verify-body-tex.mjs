import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const OUT = 'E:/room/debug/body';
fs.mkdirSync(OUT, { recursive: true });

const PAIRS = [
  ['E:/blender材料/room_原版.glb','BASE.001','原版'],
  ['E:/room/public/room.glb','BASE.002','当前'],
];

for (const [path, matName, tag] of PAIRS) {
  const doc = await io.read(path);
  for (const m of doc.getRoot().listMaterials()) {
    if (m.getName() !== matName) continue;
    for (const [slot, g] of [['baseColor','getBaseColorTexture'],['mr','getMetallicRoughnessTexture'],['normal','getNormalTexture'],['ao','getOcclusionTexture']]) {
      const t = m[g](); if (!t) continue;
      const img = t.getImage();
      const st = await sharp(Buffer.from(img)).stats();
      const px = await sharp(Buffer.from(img)).resize(4,4,{fit:'fill'}).raw().toBuffer();
      fs.writeFileSync(`${OUT}/${tag}__${matName}__${slot}.png`, await sharp(Buffer.from(img)).png().toBuffer());
      console.log(`【${tag}】${matName}.${slot}  ${(img.byteLength/1024).toFixed(1)}KB`);
      st.channels.forEach((c,i)=>console.log(`    通道${i}: min=${c.min} max=${c.max} mean=${c.mean.toFixed(1)}`));
      console.log(`    4x4采样: ${[...px].slice(0,12).join(',')}`);
    }
  }
}

// 生成对比图
console.log('\n生成对比图...');
for (const slot of ['baseColor','mr','normal','ao']) {
  const a = `${OUT}/原版__BASE.001__${slot}.png`;
  const b = `${OUT}/当前__BASE.002__${slot}.png`;
  if (!fs.existsSync(a) || !fs.existsSync(b)) continue;
  const W=300,H=300;
  const la = await sharp(a).resize(W,H,{fit:'fill'}).toBuffer();
  const lb = await sharp(b).resize(W,H,{fit:'fill'}).toBuffer();
  await sharp({ create: { width: W*2+16, height: H, channels:3, background:{r:255,g:255,b:255} } })
    .composite([{input:la,left:0,top:0},{input:lb,left:W+16,top:0}])
    .png().toFile(`${OUT}/对比_${slot}.png`);
  console.log(`  对比_${slot}.png (左=原版 右=当前)`);
}
