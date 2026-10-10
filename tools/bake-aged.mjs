// 把轻做旧贴图烘进 room.glb：只替换「用户 PNG 同源」的 baseColor 贴图
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import fs from 'fs';
import crypto from 'crypto';

const USER_TEX_SHA = 'b398e3bcc8de711c'; // 用户 PNG（校验用，防止误伤其他贴图）
const sha16 = (b) => crypto.createHash('sha1').update(b).digest('hex').slice(0, 16);

const aged = fs.readFileSync('E:/room/textures/aged/aged_light.png');
console.log('做旧贴图:', aged.length, 'bytes  sha1=' + sha16(aged));

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const doc = await io.read('E:/room/public/room.glb');

const done = new Set();
for (const m of doc.getRoot().listMaterials()) {
  if (!['Metal_Textured_blue.001', 'Metal_Textured_white.001'].includes(m.getName())) continue;
  const t = m.getBaseColorTexture();
  if (!t) { console.log(m.getName() + ': 无 baseColor，跳过'); continue; }
  const cur = sha16(t.getImage());
  if (cur !== USER_TEX_SHA) {
    console.log(m.getName() + ': 当前贴图 sha=' + cur + ' 与用户 PNG 不符，跳过（防误伤）');
    continue;
  }
  if (done.has(t)) continue;
  done.add(t);
  t.setImage(aged);
  t.setMimeType('image/png');
  console.log('✓ 已替换 ' + m.getName() + ' 的 baseColor（' + t.getSize().join('x') + '）');
}
if (done.size === 0) { console.error('没有任何贴图被替换，中止，不写文件'); process.exit(1); }

await io.write('E:/room/public/room.glb', doc);
const st = fs.statSync('E:/room/public/room.glb');
console.log('已写回 room.glb:', (st.size / 1024 / 1024).toFixed(2) + 'MB');
