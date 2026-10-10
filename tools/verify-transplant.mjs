import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

async function check(path, label) {
  const doc = await io.read(path);
  const root = doc.getRoot();
  console.log(`\n${'='.repeat(72)}\n【${label}】\n${'='.repeat(72)}`);
  const fmt = {}; const tiny = [];
  for (const tex of root.listTextures()) {
    const img = tex.getImage();
    if (!img) continue;
    const h = Buffer.from(img.slice(0,4)).toString('hex');
    let f = h.startsWith('ffd8ff') ? 'JPEG' : h.startsWith('89504e47') ? 'PNG' : Buffer.from(img.slice(0,4)).toString('ascii')==='RIFF' ? 'WebP' : '?';
    fmt[f] = (fmt[f]||0)+1;
    if (img.byteLength < 2048) {
      const md = await sharp(Buffer.from(img)).metadata().catch(()=>({}));
      tiny.push(`${(img.byteLength/1024).toFixed(1)}KB ${md.width}x${md.height} ${f}`);
    }
  }
  console.log(`  纹理 ${root.listTextures().length}  格式 ${JSON.stringify(fmt)}`);
  console.log(`  异常小图 ${tiny.length} 张: ${tiny.join(' | ') || '无'}`);
  console.log(`  网格 ${root.listMeshes().length}  节点 ${root.listNodes().length}  材质 ${root.listMaterials().length}`);

  // 关键：柜子与 cover 的贴图状态
  const keys = ['Metal_Textured_blue.001','Metal_Textured_white','BASE','DefaultMaterial.001','Material.001','Material.002','material.001'];
  for (const mat of root.listMaterials()) {
    if (!keys.includes(mat.getName())) continue;
    const parts = [];
    const slots = [['baseColor',mat.getBaseColorTexture],['metallicRoughness',mat.getMetallicRoughnessTexture],['normal',mat.getNormalTexture],['occlusion',mat.getOcclusionTexture]];
    for (const [n, fn] of slots) {
      const t = fn.call(mat);
      if (!t) continue;
      const img = t.getImage();
      const md = img ? await sharp(Buffer.from(img)).metadata().catch(()=>({})) : {};
      parts.push(`${n}:${img?(img.byteLength/1024).toFixed(0)+'KB':'—'}/${md.width||'?'}x${md.height||'?'}`);
    }
    console.log(`    ${mat.getName().padEnd(26)} ${parts.join('  ')}`);
  }
}

await check('E:/room/public/room_fixed.glb', '移植后（刚生成的）');
