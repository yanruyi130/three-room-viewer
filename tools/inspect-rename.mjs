import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const SLOTS = ['baseColor','metallicRoughness','normal','occlusion','emissive'];
const GET = {
  baseColor: m => m.getBaseColorTexture(),
  metallicRoughness: m => m.getMetallicRoughnessTexture(),
  normal: m => m.getNormalTexture(),
  occlusion: m => m.getOcclusionTexture(),
  emissive: m => m.getEmissiveTexture(),
};

// 打印某文件里，指定材质的贴图指纹
async function detail(path, label, wanted) {
  const doc = await io.read(path);
  const root = doc.getRoot();
  console.log(`\n${'='.repeat(74)}\n【${label}】\n${'='.repeat(74)}`);
  for (const mat of root.listMaterials()) {
    const n = mat.getName();
    if (!wanted.some(w => n === w || n.startsWith(w))) continue;
    const parts = [];
    for (const slot of SLOTS) {
      const tex = GET[slot](mat);
      if (!tex) continue;
      const img = tex.getImage();
      if (!img) continue;
      const md = await sharp(Buffer.from(img)).metadata().catch(()=>({}));
      // 用图片字节的 sha 前 8 位做指纹
      const crypto = await import('crypto');
      const h = crypto.createHash('sha1').update(Buffer.from(img)).digest('hex').slice(0,8);
      parts.push(`${slot}:${(img.byteLength/1024).toFixed(0)}KB/${md.width}x${md.height}/${h}`);
    }
    console.log(`  ${n}`);
    parts.forEach(p => console.log(`      ${p}`));
  }
}

// 找出当前文件里 DefaultMaterial.001/002, Material.002, Material.001, BASE.002 用的网格
const wanted = ['DefaultMaterial.001','DefaultMaterial.002','Material.001','Material.002','BASE.002','BASE','Metal_Textured'];
await detail('E:/room/public/room.glb', '当前文件（你导出的）', wanted);
await detail('E:/blender材料/room_原版.glb', '原始文件', ['phong1','Material','BASE','Metal_Textured','DefaultMaterial','material']);

// 网格 -> 材质 映射
console.log(`\n${'='.repeat(74)}\n【当前文件：网格 → 材质】\n${'='.repeat(74)}`);
const doc = await io.read('E:/room/public/room.glb');
for (const mesh of doc.getRoot().listMeshes()) {
  const mats = mesh.listPrimitives().map(p => p.getMaterial()?.getName() || '(无)');
  const n = mesh.getName();
  if (mats.some(m => wanted.some(w => m.startsWith(w))) || /cover|body|cabinet|Object_35|defaultMaterial/i.test(n)) {
    console.log(`  ${n.padEnd(34)} → ${mats.join(', ')}`);
  }
}
