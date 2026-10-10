import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const OUT = 'E:/room/debug/compare';
fs.mkdirSync(OUT, { recursive: true });

const FILES = [
  ['E:/blender材料/room_原版.glb','1_原版'],
  ['E:/room/public/room.glb','2_你导出的坏版本'],
  ['E:/room/public/room_v3.glb','3_v3新做的'],
];

const MATS = ['Metal_Textured_white','Metal_Textured_blue.001','Metal_Drawer_interior.001'];
const SLOTS = [['baseColor','getBaseColorTexture'],['mr','getMetallicRoughnessTexture'],['normal','getNormalTexture']];

for (const [path, tag] of FILES) {
  const doc = await io.read(path);
  for (const m of doc.getRoot().listMaterials()) {
    if (!MATS.includes(m.getName())) continue;
    for (const [slot, get] of SLOTS) {
      const t = m[get]();
      if (!t) continue;
      const img = t.getImage();
      if (!img) continue;
      // 统一转 PNG 输出
      const md = await sharp(Buffer.from(img)).metadata();
      const png = await sharp(Buffer.from(img)).png().toBuffer();
      const fn = `${OUT}/${tag}__${m.getName()}__${slot}.png`;
      fs.writeFileSync(fn, png);
      console.log(`${fn}  ${md.width}x${md.height} (原始 ${(img.byteLength/1024).toFixed(1)}KB ${md.format})`);
    }
  }
}

// 生成对比长图：原版 vs v3
console.log('\n生成并排对比图...');
for (const mat of MATS) {
  for (const [slot] of SLOTS) {
    const a = `${OUT}/1_原版__${mat}__${slot}.png`;
    const b = `${OUT}/3_v3新做的__${mat}__${slot}.png`;
    if (!fs.existsSync(a) || !fs.existsSync(b)) continue;
    const sa = await sharp(a).metadata();
    const W = 320, H = Math.round(320 * sa.height / sa.width);
    const la = await sharp(a).resize(W,H,{fit:'fill'}).toBuffer();
    const lb = await sharp(b).resize(W,H,{fit:'fill'}).toBuffer();
    const canvas = sharp({ create: { width: W*2+20, height: H+40, channels:3, background: {r:255,g:255,b:255} } });
    await canvas.composite([
      { input: la, left: 0, top: 40 },
      { input: lb, left: W+20, top: 40 },
    ]).png().toFile(`${OUT}/对比__${mat}__${slot}.png`);
    console.log(`  对比__${mat}__${slot}.png`);
  }
}
