import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const doc = await io.read('E:/room/public/room.glb');
const r = doc.getRoot();
const json = JSON.parse(Buffer.from(doc.getGraph ? '' : '').toString() || '{}');

const buf = (await import('fs')).readFileSync('E:/room/public/room.glb');
const jsonLen = buf.readUInt32LE(12);
const g = JSON.parse(buf.slice(20, 20 + jsonLen).toString());

console.log('══ GLB 里有没有灯光 ══');
console.log('  extensionsUsed:', JSON.stringify(g.extensionsUsed || []));
console.log('  KHR_lights_punctual:', g.extensions?.KHR_lights_punctual ? JSON.stringify(g.extensions.KHR_lights_punctual) : '❌ 无（Blender 打开后场景里没有任何灯光）');

console.log('\n══ 相机 ══');
console.log('  cameras:', g.cameras ? g.cameras.length + ' 个' : '❌ 无');

console.log('\n══ 柜子两个材质的最终状态（Blender 将读到这些）══');
const SLOTS = [['baseColor','getBaseColorTexture'],['metallicRoughness','getMetallicRoughnessTexture'],['normal','getNormalTexture'],['occlusion','getOcclusionTexture']];
for (const m of r.listMaterials()) {
  if (!['Metal_Textured_blue.001','Metal_Textured_white.001'].includes(m.getName())) continue;
  const bc = m.getBaseColorFactor();
  console.log(`\n【${m.getName()}】`);
  console.log(`  baseColorFactor=[${bc.map(v=>v.toFixed(3)).join(',')}] metal=${m.getMetallicFactor().toFixed(3)} rough=${m.getRoughnessFactor().toFixed(3)}`);
  console.log(`  alphaMode=${m.getAlphaMode()}  双面=${m.getDoubleSided()}`);
  const ext = m.listExtensions().map(e => e.extensionName);
  console.log(`  材质扩展: ${ext.length ? ext.join(', ') : '无'}`);
  for (const [label, fn] of SLOTS) {
    const t = m[fn]();
    if (!t) { console.log(`    ${label}: —`); continue; }
    const sz = t.getSize();
    console.log(`    ${label}: ${(t.getImage().length/1024).toFixed(1)}KB ${t.getMimeType()} ${sz[0]}x${sz[1]}`);
  }
}

// baseColor 图的 alpha 是否被 OPAQUE 忽略 → 透明区 RGB
console.log('\n══ 贴图 transparent 区域在 OPAQUE 模式下的表现 ══');
console.log('  alphaMode=OPAQUE → alpha 通道被忽略，透明区 RGB=(0,0,0) → 渲染为纯黑');
console.log('  若 Blender 导入后设为 Blend/Alpha Hashed，则同一区域会变透明');
