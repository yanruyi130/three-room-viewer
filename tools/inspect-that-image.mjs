import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

// 从 room_fixed.glb（移植后，还没被破坏）取出 BASE.normal
const doc = await io.read('E:/room/public/room_fixed.glb');
const r = doc.getRoot();
let target = null;
for (const m of r.listMaterials()) {
  if (m.getName() === 'BASE') { target = m.getNormalTexture(); break; }
}
const img = target.getImage();
console.log(`原始 BASE.normal: ${img.byteLength} 字节 (${(img.byteLength/1024).toFixed(1)}KB)`);
console.log(`MIME: ${target.getMimeType()}`);
const head = Buffer.from(img.slice(0, 16));
console.log(`文件头: ${head.toString('hex')}`);
console.log(`前4字节 ASCII: ${head.slice(0,4).toString('ascii')}`);

const md = await sharp(Buffer.from(img)).metadata();
console.log(`\n元数据: ${md.width}x${md.height} format=${md.format} channels=${md.channels} space=${md.space} depth=${md.depth}`);

// 保存出来看看
fs.mkdirSync('E:/room/debug', { recursive: true });
fs.writeFileSync('E:/room/debug/BASE_normal_original.png', Buffer.from(img));
console.log(`已保存到 E:/room/debug/BASE_normal_original.png`);

// 分析像素内容
const { data, info } = await sharp(Buffer.from(img)).raw().toBuffer({ resolveWithObject: true });
let min=255,max=0,sum=0;
for (let i=0;i<data.length;i++){ const v=data[i]; if(v<min)min=v; if(v>max)max=v; sum+=v; }
console.log(`\n像素值: min=${min} max=${max} avg=${(sum/data.length).toFixed(1)} 通道数=${info.channels}`);
console.log(`→ ${max-min < 10 ? '这是纯色/接近空白的图！' : '这是有内容的图，max-min=' + (max-min)}`);

// 模拟我的无损 WebP 处理
const wp = await sharp(Buffer.from(img)).webp({ lossless: true, effort: 5 }).toBuffer();
console.log(`\n无损 WebP 结果: ${wp.length} 字节 (${(wp.length/1024).toFixed(1)}KB)`);
console.log(`→ ${wp.length < img.byteLength ? '更小 ✓' : '更大，会被跳过'}`);
fs.writeFileSync('E:/room/debug/BASE_normal_webp_lossless.png', wp);
