import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import fs from 'fs';

const SRC = 'E:/room/public/room.glb';
const TEX = 'E:/room/textures/纹理.png';

// 用户贴图应用计划：
// - 柜子外壁 Metal_Textured_blue.001 + 柜顶 Metal_Textured_white.001 都换上
// - baseColorFactor 复位为白色（贴图原样显示）
// - 质感由我定：贴图是均匀浅灰 → 非金属哑光。metallic=0（否则发灰发暗），roughness 保持 1.0 由 mr 图控制
// - alphaMode 先按 OPAQUE 烘（镂空区域 RGB=0 会显示为黑），渲染预览时再对比 MASK 镂空效果
const TARGETS = ['Metal_Textured_blue.001', 'Metal_Textured_white.001'];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const doc = await io.read(SRC);
const r = doc.getRoot();

const img = fs.readFileSync(TEX);
let applied = 0;
for (const m of r.listMaterials()) {
  if (!TARGETS.includes(m.getName())) continue;
  const tex = doc.createTexture('user_grey_' + m.getName().replace(/\W/g, '_'));
  tex.setImage(img).setMimeType('image/png');
  m.setBaseColorTexture(tex);
  m.setBaseColorFactor([1, 1, 1, 1]);
  m.setMetallicFactor(0.0);
  m.setRoughnessFactor(1.0);
  m.setAlphaMode('OPAQUE');
  console.log(`✓ ${m.getName()}：已挂贴图，metallic→0（哑光非金属）`);
  applied++;
}
console.log(`共应用 ${applied} 个材质`);

const out = await io.writeBinary(doc);
fs.writeFileSync(SRC, out);
console.log(`已写回 ${SRC}，大小 ${(out.length / 1024 / 1024).toFixed(2)}MB`);
