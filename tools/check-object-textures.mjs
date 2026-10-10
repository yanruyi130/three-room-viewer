/**
 * 检查指定对象的贴图详情（材质、UV、贴图格式与分辨率）
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
  });

const doc = await io.read(process.argv[2]);
const root = doc.getRoot();

const TARGETS = process.argv.slice(3);
console.log('\n目标关键词:', TARGETS.join(', '), '\n');

const seen = new Set();

async function analyzeMesh(mesh, sourceDesc) {
  for (let pi = 0; pi < mesh.listPrimitives().length; pi++) {
    const prim = mesh.listPrimitives()[pi];
    const mat = prim.getMaterial();
    if (!mat) continue;
    const matName = mat.getName();
    const key = matName + '#' + pi;
    if (seen.has(key)) continue;
    seen.add(key);

    const uvs = prim.listSemantics().filter((s) => s.startsWith('TEXCOORD_'));
    console.log(`■ ${sourceDesc} prim#${pi}`);
    console.log(`   材质: ${matName}`);
    console.log(`   UV套数: [${uvs.join(', ')}]`);

    const slots = [
      ['baseColor', mat.getBaseColorTexture(), mat.getBaseColorTextureInfo()],
      ['metallicRoughness', mat.getMetallicRoughnessTexture(), mat.getMetallicRoughnessTextureInfo()],
      ['normal', mat.getNormalTexture(), mat.getNormalTextureInfo()],
      ['occlusion', mat.getOcclusionTexture(), mat.getOcclusionTextureInfo()],
      ['emissive', mat.getEmissiveTexture(), mat.getEmissiveTextureInfo()],
    ];
    for (const [slot, tex, info] of slots) {
      if (!tex) continue;
      const img = tex.getImage();
      const bytes = img ? (img.byteLength / 1024).toFixed(1) : '?';
      let dim = '?';
      try {
        const meta = await sharp(Buffer.from(img)).metadata();
        dim = `${meta.width}x${meta.height} ${meta.format}`;
      } catch {}
      console.log(`      ${slot}: texCoord=${info ? info.getTexCoord() : 0}  ${bytes}KB  ${dim}`);
    }
    const bcf = mat.getBaseColorFactor();
    console.log(`   基础色因子: [${bcf.map((v) => v.toFixed(3)).join(', ')}]`);
    console.log(`   金属度: ${mat.getMetallicFactor()}  粗糙度: ${mat.getRoughnessFactor()}`);
    console.log('');
  }
}

for (const node of root.listNodes()) {
  const name = node.getName() || '';
  if (!TARGETS.some((t) => name.toLowerCase().includes(t.toLowerCase()))) continue;
  const mesh = node.getMesh();
  if (mesh) await analyzeMesh(mesh, `节点"${name}" → 网格"${mesh.getName()}"`);
}

for (const mesh of root.listMeshes()) {
  const name = mesh.getName() || '';
  if (!TARGETS.some((t) => name.toLowerCase().includes(t.toLowerCase()))) continue;
  await analyzeMesh(mesh, `网格"${name}"`);
}
